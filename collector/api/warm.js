/* Warming the cache, so the first reader is not the one who pays.
   ─────────────────────────────────────────────────────────────────────────
   The response cache made a repeated page load 0.3s. It did nothing for the
   FIRST load after a collection, which is still the full aggregate — 8.3s on
   the drivers directory — and somebody has to be the one who waits for it.
   That somebody is currently whoever opens the dashboard first each half hour,
   which is to say the person starting their shift.

   So the process asks itself, in the background, as soon as it notices the data
   has moved. By the time a person opens a page, the answers are already held.

   Deliberately over HTTP to itself rather than by calling the route functions:
   a request through the real middleware stack is the only thing guaranteed to
   populate the cache under exactly the key a browser will ask for. Calling the
   handlers directly would warm nothing, or warm the wrong key, and look like it
   worked either way.

   Sequential, with a pause between. The point is to spend idle time, not to
   replace one thundering herd with another — and the database this shares with
   the collector is small enough that eight parallel aggregates would be felt by
   anyone reading a page at that moment. */
import { log } from '../src/log.js';
import { internalHeaders } from './access/internal.js';
import { CAPACITY_WINDOW_DAYS } from './capacity_routes.js';
import { VERSION_SQL } from './cache.js';

const SRC = 'warm';

/* Dubai days, matching what the front end sends. A warmed entry keyed on a
   different window than the browser asks for is a warmed entry nobody reads. */
const dubaiDay = (d) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(d);

/* The paths a person actually lands on, in the order they will want them.
   Not every route: warming all 98 across three windows is 300 aggregates to
   save a handful of first loads, and most detail pages are keyed on an entity
   nobody has opened yet. These are the list views and the headline numbers —
   the ones every session begins with, and the slowest of them. */
const PATHS = [
  '/api/kpis', '/api/trips/daily', '/api/mix?by=product',
  '/api/drivers/leaderboard', '/api/drivers/directory', '/api/drivers/cross-platform',
  '/api/roster',
  '/api/vehicles', '/api/vehicles/directory',
  /* The landing page. Both were absent, so every window of the FIRST screen
     anybody sees was always computed live — and they are the two heaviest
     queries here. Safe to warm only since they stopped reading the trip heap:
     at production shape a cold 365-day pair is now about two seconds of
     database work between them, where before it was seven and could not be
     cached at all — a statement cancelled at the two-minute pool timeout
     returns a 500, and api/cache.js stores only 200s. */
  '/api/economics/assets', '/api/economics/drivers',
  '/api/forecast', '/api/capacity',
  '/api/playbook', '/api/revenue',
  '/api/alerts/by-driver', '/api/alerts/by-vehicle',
  /* Also in BARE_PATHS, and deliberately in both: Data sources asks for the
     whole record and Collection gaps asks about a window, so the endpoint has
     two live cache keys and warming either alone leaves a page cold. */
  '/api/coverage',
  /* Moved out of BARE_PATHS with the fix that made #platforms honour its own
     range selector. The page used to ask bare, so `windowed` came back false
     and window_bookings was the open window — identical to the all-time
     figure, which is why the per-window count could not be drawn. It now asks
     through qAll (the window, without the channel chips, so the table stays an
     inventory of every channel), and this is the key that has to be warm. */
  '/api/platforms',
];

/* Warmed WITHOUT a window, because that is how the pages ask for them.
   ─────────────────────────────────────────────────────────────────────────
   The cache keys on the full URL, so `/api/coverage?from=…&to=…` and
   `/api/coverage` are two entries. These five endpoints answer a question that
   has no window — how much data do we hold, what does the whole record look
   like — and the UI calls them bare. They sat in the windowed list, so every
   pass warmed four keys nobody would ever request and left the one key every
   reader hits permanently cold.

   That is the shape of the 504 on the Data sources page: /api/coverage is a
   twenty-second query, it had never once been warm, and a reader opening that
   page during a backfill waited on the live query until the platform's gateway
   gave up. Warm what is asked for, not what is convenient to loop over. */
const BARE_PATHS = [
  /* Asked bare since the cohort page stopped following the reader's dates
     (2026-12-25): the windowed keys were warmed and nobody asked for them. */
  '/api/retention',
  '/api/trend/monthly', '/api/insights',
  '/api/compliance/drivers', '/api/coverage',
  /* Better or worse, at both grains. It belongs in THIS list rather than the
     windowed one because the page does not use the reader's range at all: it
     computes its own thirteen periods from the Dubai day and asks bare, so a
     windowed key would be four entries nobody requests and the one key every
     reader hits would stay cold — the exact failure this list's header
     describes about /api/coverage.

     Worth warming: measured on production 2026-09-14 the cold response is
     4.4 seconds, which is a scan of thirteen weeks of trip_norm for every
     driver. That is well inside what this pass already carries (the drivers
     directory is 8.3s) and it is the first thing a reader of the People
     section opens. The month grain is a different thirteen periods and a
     different scan, so it is its own key.

     The driver-level /api/performance/driver is deliberately NOT here: it is
     keyed on a person nobody has opened yet, which is the rule this file's
     header gives for leaving detail pages out. */
  '/api/performance/fleet?grain=week', '/api/performance/fleet?grain=month',
  /* And /api/platforms, deliberately in BOTH lists, for the same reason
     /api/coverage is: #platforms asks through qAll and needs the windowed key,
     while #settings and #sources hide the range control entirely and ask bare.
     The provenance line on those pages reads the all-time column, so the
     window was never used — it only gave the cache one entry per window for an
     identical answer, and left the key every reader of those pages hits
     permanently cold. */
  '/api/platforms',
  /* All-time by design — a reconciliation of six days of July against July's
     bank payout is the mismatch of scopes that endpoint exists to prevent — so
     it takes no window and the page asks for it bare. It is also the heaviest
     read in the product after /api/coverage: both sides fold every driver-day
     on record by person. Cold it was nine seconds, which bin/render-audit.mjs
     reported as "blank-page — no kpi, table, chart or panel", because the page
     gave up before the answer arrived. */
  '/api/reconcile',
  /* Airport's default view: today, DXB, 28 days, which api/airport_routes.js
     takes as its own defaults and api/public/airport.js therefore asks for
     bare. 45 s cold when the audit opened it on 2026-12-25; the page asks
     again by name if this answer is about another day. */
  '/api/airport',
];

// The windows the UI opens with. 30 is the default; 7 and 90 are one click away.
/* The windows the UI opens with, and the two it does not.
   30 is the default and 7 and 90 are one click away. 365 was left out and it is
   the one that hurts most: a year crosses every collection gap this fleet has,
   so its queries are the heaviest, and nobody had warmed them — the first
   person to switch a page to a year paid the full aggregate every time.
   All-time is deliberately still absent: it is reachable only by hand-editing a
   URL, and warming it would double this pass to serve a window nobody opens. */
const WINDOWS = [30, 7, 90, 365];
/* #unauthorized's own list, as the page asks for it (verdict and limit from
   api/public/segments.js): 21–31 s cold on production 2026-10-05, the slowest
   first open left once the driver route was fixed. Default window only. */
const MONTH_ONLY_UNAUTH = '/api/unauthorized/attributed?verdict=unauthorized&limit=500';
/* #low-performers' list as the page and the phone first ask for it: no period
   (the month so far, to yesterday) and hotel-only drivers hidden — listUrl()
   in api/public/lowperf.js on parseParam(null, null). 6.2-7.7 s cold on
   production 2026-10-20, and it was never cached at all until that day
   (api/cache.js SALTED). Its own constant rather than BARE_PATHS: the page
   builds the address with listUrl(), so the bare-call cross-check in
   test/warm.test.mjs cannot see it; test/lowperf.test.mjs holds this string
   to what listUrl() really sends instead. Warmed on every pass, because the
   key also turns with the Dubai day and the target, and the first reader
   after either would otherwise wait the whole aggregate. */
export const LOWPERF_DEFAULT = '/api/lowperf?hotel=hide';
/* ONE FULL PASS AT BOOT, THEN THE TWO WINDOWS PEOPLE OPEN, AT MOST TWICE AN HOUR.
   ─────────────────────────────────────────────────────────────────────────
   This warmer re-ran all 89 aggregates every time the data version moved, and
   on production the version moved every five minutes (CABMAN's realtime tick
   — see VERSION_SQL in api/cache.js). A pass took 519–1,050 s there, so each
   one ended after the next was already due and the warmer never stopped:
   passes finished at 13:24, 13:34, 13:44, 13:54 and 14:07 on 2026-09-29, one
   heavy aggregate after another, all day, on a two-vCPU database the pages
   share. Its own note above expects "a minute".

   What the warmer is FOR is the first reader: a key with no entry at all is
   computed while somebody waits. After the boot pass every key it warmed has
   an entry, and api/cache.js serves an entry that has gone stale immediately
   and refreshes it behind the reader, once. So after boot the warmer only
   needs to keep the landing windows fresh, not to refill 365-day aggregates
   nobody has asked for since:
     - boot (and a process that has never completed a pass): every window,
       exactly as before, so a deploy is not followed by cold pages;
     - afterwards: the windows in PERIODIC_WINDOWS, and at most one pass per
       minGapMs (30 minutes) — a version that moved during the gap is warmed
       when the gap ends, never dropped.
   test/warm.test.mjs "warm: it does not run itself into the ground". */
export const PERIODIC_WINDOWS = [30, 7];
export const WARM_MIN_GAP_MS = 30 * 60 * 1000;

export function startWarmer({ port, pool, everyMs = 60000, enabled = true, minGapMs = WARM_MIN_GAP_MS,
  now = () => Date.now() }) {
  if (!enabled) { log.info(SRC, 'disabled'); return { stop() {} }; }
  let lastVersion = null;
  let running = false;
  let stopped = false;
  let passes = 0;            // completed passes; 0 means the boot pass is still owed
  let lastStart = 0;         // when the last pass began
  let due = false;           // the data moved and has not been warmed yet

  /* The window the BROWSER computes, which is the only one worth warming.
     ─────────────────────────────────────────────────────────────────────
     This was `days - 1`, matching daysWindow() in api/window.js — and the
     front end does not use daysWindow(). api/public/data.js:117 sends
     `now - days * 864e5`, so for every windowed path in the list below the
     warmer has been filling a key one day narrower than the one a browser
     asks for: /api/kpis?from=2026-07-27 warmed, /api/kpis?from=2026-07-26
     requested. Seventeen paths times four windows of work per pass, and not
     one of those entries was ever read by a page.

     It is invisible from either side. The warmer logs a successful pass, the
     cache fills up, and the pages are simply never warm — which is exactly
     the failure this file's header describes and the reason the windows are
     computed here rather than assumed. Matched to the client, because the
     client is who has to be served; changing data.js instead would shift the
     window every page in the product reports on. */
  const windowQs = (days) => {
    const to = dubaiDay(new Date());
    /* (days - 1), because a window is INCLUSIVE of both ends: seven days is
       six days back plus today, which is what api/window.js:47 has always
       documented and what api/public/data.js windowDates() now sends.

       This line has been wrong in both directions within one afternoon. It
       was `days - 1` while the front end sent `days`, so every warmed key was
       one day narrow and every warm hit was a miss; the economics fix moved it
       to `days` to match. The browser audit then fixed the front end — the
       real bug, since it made every per-day rate in the product divide by N+1
       — and this became one day wide instead. test/warm.test.mjs reads BOTH
       files and fails when they disagree, which is the only reason this was
       caught on the merge rather than in production. */
    const from = dubaiDay(new Date(Date.now() - (days - 1) * 864e5));
    return `from=${from}&to=${to}`;
  };

  async function version() {
    const { rows } = await pool.query(VERSION_SQL);
    return `${rows[0]?.c || '-'}|${rows[0]?.r || '-'}`;
  }

  async function warm(windows = WINDOWS) {
    if (running || stopped) return;
    running = true;
    const t0 = Date.now();
    lastStart = now();
    let ok = 0; let failed = 0;
    try {
      const hit = async (url) => {
        try {
          const r = await fetch(url, { headers: internalHeaders() });
          r.ok ? ok++ : failed++;
          await r.arrayBuffer();      // drain, or the socket stays open
        } catch { failed++; }
        /* A breath between requests. Without it this is a burst of sixty
           aggregates against a database somebody may be reading a page
           from, which trades one slow first load for a slow minute. */
        await new Promise((res) => setTimeout(res, 150));
      };
      /* The windowless ones first: they are the whole-history aggregates, the
         slowest queries here, and the ones a cold reader waits longest on. */
      for (const path of BARE_PATHS) {
        if (stopped) return;
        await hit(`http://127.0.0.1:${port}${path}`);
      }
      if (!stopped) await hit(`http://127.0.0.1:${port}${LOWPERF_DEFAULT}`);
      /* #capacity's channel provenance, over the window its rota is fitted on
         rather than the reader's — the page has no range control, so it asks
         for CAPACITY_WINDOW_DAYS and nothing in WINDOWS below matches it. The
         constant is imported rather than repeated: a warmer guessing 84 would
         warm a key nobody requests the day that number changes. */
      if (!stopped) await hit(`http://127.0.0.1:${port}/api/platforms?${windowQs(CAPACITY_WINDOW_DAYS)}`);
      /* THE KEY THE BROWSER ACTUALLY ASKS FIRST. The window opens on "This
         month", so api/public/data.js params() sends period=month, then the
         page's own parameters, then grain=auto — and the cache keys on the
         exact address (api/access/middleware.js fmCacheKey). Every key below
         is from=/to=, so the default view of every list page was a miss:
         the timing sweep of 2026-10-05 found /api/vehicles/directory,
         /api/economics/* and the rest cold on first open after each pass.
         First, because it is the one people open. */
      for (const path of [...PATHS, MONTH_ONLY_UNAUTH]) {
        if (stopped) return;
        const [base, own] = path.split('?');
        await hit(`http://127.0.0.1:${port}${base}?period=month${own ? `&${own}` : ''}&grain=auto`);
      }
      for (const days of windows) {
        for (const path of PATHS) {
          if (stopped) return;
          const sep = path.includes('?') ? '&' : '?';
          await hit(`http://127.0.0.1:${port}${path}${sep}${windowQs(days)}`);
        }
      }
      passes++;
      log.info(SRC, 'cache warmed', { ok, failed, ms: Date.now() - t0, windows: windows.join(',') });
    } finally { running = false; }
  }

  async function tick() {
    if (stopped) return;
    try {
      const v = await version();
      if (v !== lastVersion) { lastVersion = v; due = true; }
      if (!due || running) return;
      const boot = passes === 0;
      if (!boot && now() - lastStart < minGapMs) return;   // warmed at the gap's end
      due = false;
      /* Not awaited: the tick must stay short. A second tick during a pass
         finds `running` true and returns, leaving `due` for the next. */
      warm(boot ? WINDOWS : PERIODIC_WINDOWS);
    } catch (e) {
      log.warn(SRC, 'version check failed', { err: String(e).slice(0, 120) });
    }
  }

  // A moment after boot, so it does not compete with the first real requests
  // while the process is still opening connections.
  const first = setTimeout(tick, 5000);
  const timer = setInterval(tick, everyMs);
  timer.unref?.();
  first.unref?.();
  return { stop() { stopped = true; clearInterval(timer); clearTimeout(first); }, warm, tick, busy: () => running };
}
