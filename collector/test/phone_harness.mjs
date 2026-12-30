/* The phone build, served hermetically: no mock server, no network, no clock.
   ─────────────────────────────────────────────────────────────────────────
   The phone redesign has to prove two things about the SAME data: that the old
   skin's DOM did not move by one byte, and that the Arkiv screens print every
   figure and every reason the old ones did. Neither can be proved against
   mockapi.mjs as it stands — it answers from Math.random() and the server's
   clock, so two renders a second apart disagree before any front-end code is
   involved — and neither can be proved against production, which moves every
   half hour.

   So every request the page makes is answered HERE, by Playwright's router:
   the static files straight off disk (the working tree, or any other tree a
   caller names — the oracle is built from the commit before the redesign),
   and every /api/ call from one recorded fixture, test/fixtures/phone_api.json
   (bin/phone-fixture.mjs records it from the mock). The page's clock is fixed
   at the instant the fixture was recorded, so windowDates(), todayLive()'s
   minute stamp and splitToday() ask for exactly the URLs that were recorded
   and read "today" the way the recording did. A request the fixture does not
   hold is answered 404 and REPORTED, never silently — a screen that quietly
   rendered its error state would pass a structure check for the wrong reason.

   No port is opened, so this cannot collide with the mock another agent's
   suite is running, and nothing here depends on the hour: the evening trap in
   docs/COVERAGE.md (the mock's today being UTC's) does not reach it. */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { launchChromium } from './browser.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GLANCE_READS = new Set(['/api/charging/driver', '/api/target/driver', '/api/driver/unauthorized', '/api/fines', '/api/accidents', '/api/hr/papers', '/api/driver-notes', '/api/desk/complaints', '/api/pay/driver']);
export const PUB = join(HERE, '..', 'api', 'public');
export const ORIGIN = 'http://phone.test';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/* Every phone screen, and the few states a thumb reaches with one tap that
   draw a different list. `tap` is a CSS selector clicked after the screen
   settles; its snapshot is taken under the same name with `+tap`. The
   desktop modules the fallback renders (a driver's or a vehicle's TAB) are
   the desktop agent's DOM, not the phone's, so they are measured for
   overflow under the skin but kept out of the old-skin oracle. */
export const SCREENS = [
  { route: 'today' },
  { route: 'money' },
  { route: 'people' },
  { route: 'people', tap: '.m-seg button[data-id="net"]', as: 'people+net' },
  { route: 'fleet' },
  { route: 'fleet', tap: '.m-seg button[data-id="gross"]', as: 'fleet+gross' },
  { route: 'more' },
  { route: 'live' },
  { route: 'safety' },
  { route: 'unauthorized' },
  { route: 'sources' },
  { route: 'corporate' },
  { route: 'analyst' },
  { route: 'credentials' },
  { route: 'optimise' },
  { route: 'optimise', tap: '.m-seg button[data-id="places"]', as: 'optimise+where' },
  { route: 'trips' },
  { route: 'online-time' },
  { route: 'online-time/all' },
  { route: 'online-time/all', tap: '.m-seg button[data-id="all"]', as: 'online-time+all' },
  { route: 'online-time/all', tap: '.m-seg button[data-id="grey"]', as: 'online-time+grey' },
  { route: 'payouts' },
  { route: 'deposits' },
  { route: 'driver/drv-0' },
  { route: 'vehicle/L45235' },
  { route: 'nonsense' },
];
export const DESKTOP_TABS = ['driver/drv-0/earnings', 'vehicle/L45235/drivers'];

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

export function loadFixture(file = join(HERE, 'fixtures', 'phone_api.json.gz')) {
  if (!existsSync(file)) return null;
  const raw = file.endsWith('.gz') ? gunzipSync(readFileSync(file)).toString('utf8') : readFileSync(file, 'utf8');
  return withAsksSince(JSON.parse(raw));
}

/* WHAT THE PHONE ASKS SINCE THE RECORDING. Recorded again, the file already
   holds these and nothing here runs. Until then each is made FROM the
   recorded answer to the question the screen used to ask, so no figure in it
   is new.
   - 2026-12-25 (Stage 4): the unauthorized list asks for each ride once
     (`once=1`), as the count above it does. The answer is the same list
     without the second record of a ride, and `seen_by` naming the sensor.
   - 2026-12-25 (Stage 7): Driving safety asks who to coach and the last
     twelve weeks. Neither was recorded: made-up people and figures, in the
     routes' own shape.
   - 2026-12-28 (RUN): Cash hand-in ends with the card payments nobody is named on:
     two lists, empty here.
   - 2026-12-30 (OPS): the car screen has Call beside its last driver, and asks
     for the numbers on file and today's calls: nobody has one here.
   - 2026-12-30 (OPS): Fleet right now asks which of its cars are Teslas one may
     lock, find or cool: none here (test/live_calls.test.mjs has them). */
const SAFETY_SINCE = {
  '/api/contacts': { people: [], loose: [] }, '/api/calls': { day: null, rows: [] },
  '/api/card/review': { rows: [] },
  '/api/tesla/control': { on: false, key: { ok: true }, spent: { usd: 0 }, limit_usd: 0, cars: [] },
  /* Cash Operations took, on top of Cash hand-in (OPS, 2026-12-30): nothing waits. */
  '/api/cash/taken': { today: null, signed_in: false, mine: [], mine_waits: null, waiting: [], waiting_count: 0, waiting_total: 0, answered: [], back_days: 14 },
  '/api/card/machines': { today: null, machines: [], open: 0, net: 0, with_open: 0 },
  '/api/alerts/by-driver?period=month&grain=auto': { rows: [
    ['Test Driver One', 812, 450, 180.4], ['Test Driver Two', 240, 380, 63.2], ['Test Driver Three', 95, 410, 23.2], ['Test Driver Four', 60, 90, 66.7],
  ].map(([driver_name, n, alert_km, per_100km], i) => ({ driver_name, driver_ext_id: `test-${i + 1}`, alerts: n, driving_alerts: n, device_alerts: 0, booked_km: alert_km, alert_km, per_100km })), totals: { drivers: 4 } },
  '/api/alerts/weekly?weeks=12': { weeks: [], limits: { rate_floor_km: 200, coach_above: 100, from: '2026-01-01', starting: true } },
};
function withSafety(fx) {
  if (!fx?.answers) return fx;
  const made = Object.entries(SAFETY_SINCE).filter(([k]) => !fx.answers[k]).map(([k, v]) => [k, { status: 200, type: 'application/json', body: JSON.stringify(v) }]);
  return { ...fx, answers: { ...fx.answers, ...Object.fromEntries(made) } };
}
function withAsksSince(recorded) {
  const fx = withSafety(recorded);
  const was = '/api/unauthorized/list?period=month&grain=auto';
  const now = '/api/unauthorized/list?period=month&once=1&grain=auto';
  const a = fx?.answers?.[was];
  if (!a || fx.answers[now]) return fx;
  const d = JSON.parse(a.body);
  const once = (rows) => rows.filter((r) => r.counts_once !== false).map((r) => ({ ...r, seen_by: r.seen_by || [r.source] }));
  const body = Array.isArray(d) ? once(d) : { ...d, rows: once(d.rows || []) };
  return { ...fx, answers: { ...fx.answers, [now]: { ...a, body: JSON.stringify(body) } } };
}

/* The key a request is recorded under: path and query, exactly as the page
   asked. A pull-to-refresh or a cache-buster would change it, and none of the
   screens under test sends one. */
export const keyOf = (u) => { const x = new URL(u); return x.pathname + x.search; };

export async function launch() { return launchChromium(); }

/* Late starts opens on who is late by their own start since 2026-12-30 (OPS):
   made-up counts in the shape of api/late_own.js, with nobody late.
   test/late_own_page.test.mjs draws the list itself over the real reading. */
const lateOwn = (day) => ({ day, own: { day, now: `${day}T06:00:00.000Z`, grace_min: 30, count: 0, to_call: 0, known: 61, unknown: 14, unknown_why: { few: 2, stopped: 5, none: 7 }, no_record: false, planned: false, seen: 48, to_come: 13, waiting: 0, away: 1, cannot_see: 0, not_coming: [], rows: [] } });

/* The automated findings, one row a finding (/api/analyst/findings?view=claims).
   The recording is older than that view (2026-12-25) and its key would move
   with the clock's dates, so it is answered from here: made-up figures in the
   route's own shape. Four confirmed, one of them not comparable. */
const claim = (o) => ({ dimension: 'platform', verdict: 'confirmed', compared_with: 'bookings', not_comparable: null, unit: '%', nights_checked: 7, nights_confirmed: 7,
  first_confirmed: '2026-09-17T23:10:00Z', last_confirmed: '2026-09-23T23:10:00Z', created_at: '2026-09-23T23:10:00Z', baseline_n: 3612, action: null, ...o });
export const CLAIMS = {
  confirmed: 28, refuted: 0, immaterial: 4, unsupported: 0, runs: 7, nights: 7, last_run: '2026-09-23T23:10:00Z', model: 'm', findings: [], configured: true,
  distinct: { confirmed: 3, refuted: 0, immaterial: 1, unsupported: 0, not_comparable: 1 },
  claims: [
    claim({ id: 1, segment: 'hotel', metric: 'completion_pct', direction: 'higher', measured_value: 99.6, baseline_value: 88.4, effect: 11.2, segment_n: 443 }),
    claim({ id: 2, segment: 'cash', dimension: 'settlement', metric: 'cancel_pct', direction: 'higher', measured_value: 24.2, baseline_value: 8.2, effect: 16, segment_n: 430 }),
    claim({ id: 3, segment: 'bolt', metric: 'cancel_pct', direction: 'higher', measured_value: 51.1, baseline_value: 9.2, effect: 41.9, segment_n: 1068, action: 'Look at how Bolt sends its bookings.' }),
    claim({ id: 4, segment: 'uber', metric: 'avg_km', direction: 'higher', unit: 'km', measured_value: 14.2, baseline_value: 12.3, effect: 1.9, segment_n: 1600, compared_with: null, not_comparable: 'tracker_in_rest' }),
    claim({ id: 5, segment: 'night', dimension: 'daypart', metric: 'cancel_pct', direction: 'higher', verdict: 'immaterial', measured_value: 11, baseline_value: 9.8, effect: 1.2, segment_n: 880, nights_confirmed: 0, last_confirmed: null }),
  ],
};

/* One phone page. `answer(key, route)` may be passed to record instead of
   replay (bin/phone-fixture.mjs); otherwise the fixture answers. */
export async function phonePage(browser, {
  skin = 'arkiv', theme = 'light', width = 390, height = 844, fixture = null,
  root = PUB, answer = null, at = null, hold = {}, frozen = true,
} = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    colorScheme: theme === 'dark' ? 'dark' : 'light', serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const misses = new Set();
  const errors = [];
  let inflight = 0;
  let lastActivity = Date.now();
  page.on('pageerror', (e) => errors.push(e.message));
  /* Anything off this origin — a driver's photograph on CloudFront, say — is
     answered at once with a one-pixel image. Left to the network it failed
     whenever the sandbox's connection gave up; refused, it failed only once
     the lazy <img> scrolled near enough to load. Either way an avatar that
     has or has not turned into "could not be loaded" by the time the DOM is
     read is a test that passes on alternate runs (measured: 1 run in 6). A
     photograph that LOADS draws the same DOM whenever it loads, and whether
     it ever does. */
  await page.route((u) => !u.href.startsWith(ORIGIN), async (route) => {
    inflight += 1; lastActivity = Date.now();
    try { await route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }); }
    finally { inflight -= 1; lastActivity = Date.now(); }
  });
  await page.route(`${ORIGIN}/**`, async (route) => {
    inflight += 1; lastActivity = Date.now();
    try {
      const url = route.request().url();
      const key = keyOf(url);
      const path = new URL(url).pathname;
      if (path.startsWith('/api/')) {
        if (answer) { await answer(key, route); return; }
        /* Who is asking. The fixtures were recorded before sign-in existed,
           from an anonymous visitor while sign-in is optional — which is
           exactly what /api/auth/me answers that visitor
           (api/access/routes.js), so it is answered here rather than
           re-recording every fixture. A fixture that recorded it wins. */
        if (path === '/api/auth/me' && !fixture?.answers?.[key]) {
          await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'cache-control': 'no-store' },
            body: JSON.stringify({ mode: 'open', signedIn: false, kind: 'anonymous', now: new Date().toISOString(),
              fleets: [{ id: 'ecosine', name: 'Ecosine' }, { id: 'egari', name: 'Egari' }] }) });
          return;
        }
        /* The driver category (FIX-STATUS DCT) did not exist when these
           answers were recorded, so it is answered as that server would have
           answered: 404. The phone draws nothing for a 404
           (public/category.js noCategories) — which is what the old skin's
           #m must still equal. test/driver_category_ui.test.mjs draws the
           badge itself, against the mock. */
        /* …and so did the per-platform money breakdown (FIX-STATUS EBD,
           2026-12-17): a 404 removes its panel (driver.js tabEarnings), as
           on any server without the route. */
        /* …and the money statement (FIX-STATUS WTM1/WTM1b, 2026-12-24),
           which the Earnings tab's At a glance reads since WTM1b: a 404 is
           said in its tiles, each absent with "the money statement could not
           be read (404 …)" (api/public/earnglance.js) — never a nought. */
        /* …and /api/coverage, which Collection health reads since 2026-12-25
           for the age of each source's data: unread, the screen judges the
           sources by their runs alone. test/phone_arkiv.test.mjs 4.9 gives it
           one. */
        /* …and the driver's page asks for every team's figures since
           2026-12-28 (driver_glance.js): no server the recording was made on
           had them, and a tile without its answer is not drawn.
           test/driver_tabs_agree.test.mjs section 6 draws them over the real
           routes. */
        if ((GLANCE_READS.has(path) || path === '/api/coverage' || path.startsWith('/api/driver-category') || path.startsWith('/api/driver/money-breakdown')
          || path.startsWith('/api/driver/money-statement')) && !fixture?.answers?.[key]) {
          await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'no such route' }) });
          return;
        }
        if (path === '/api/analyst/findings' && /view=claims/.test(key) && !fixture?.answers?.[key]) {
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CLAIMS) });
          return;
        }
        if (path === '/api/online-time' && /only=own/.test(key) && !fixture?.answers?.[key]) {
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(lateOwn(new URL(route.request().url()).searchParams.get('day'))) });
          return;
        }
        const hit = fixture?.answers?.[key];
        if (!hit) {
          misses.add(key);
          await route.fulfill({ status: 404, contentType: 'application/json',
            body: JSON.stringify({ error: 'not in the phone fixture' }) });
          return;
        }
        await route.fulfill({ status: hit.status, contentType: hit.type || 'application/json',
          body: hit.b64 ? Buffer.from(hit.b64, 'base64') : hit.body });
        return;
      }
      /* `hold` delays a static file by path — a slow stylesheet, which is
         how a boot-order defect shows itself. */
      if (hold[path]) await new Promise((ok) => setTimeout(ok, hold[path]));
      const rel = path === '/' ? '/index.html' : decodeURIComponent(path);
      const file = join(root, rel);
      if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
        await route.fulfill({ status: 404, body: 'not found' });
        return;
      }
      await route.fulfill({ status: 200, contentType: TYPES[extname(file)] || 'application/octet-stream',
        body: readFileSync(file) });
    } finally { inflight -= 1; lastActivity = Date.now(); }
  });
  /* `frozen: false` for a check that reads the paint timeline: with the
     clock fixed, Chromium records no paint entries at all (measured: an
     empty list, where the same page unfixed records first-contentful-paint). */
  const clock = at || fixture?.at;
  if (clock && frozen) await page.clock.setFixedTime(new Date(clock));
  /* The theme the reader chose, where one is asked for by name rather than by
     the OS: index.html stamps data-theme from this key before the first
     paint, on the phone as on the desktop. */
  if (theme === 'dark-chosen' || theme === 'light-chosen') {
    await ctx.addInitScript((t) => { try { localStorage.setItem('theme', t); } catch { /* none */ } },
      theme.replace('-chosen', ''));
  }
  const settle = async (quiet = 450, cap = 20000) => {
    const end = Date.now() + cap;
    while (Date.now() < end) {
      if (inflight === 0 && Date.now() - lastActivity > quiet) {
        /* …and nothing is still painting a skeleton. */
        const busy = await page.evaluate(() => !!document.querySelector('#m .m-skel'));
        if (!busy) return true;
      }
      await page.waitForTimeout(60);
    }
    return false;
  };
  const open = async (route, { ui = 'phone' } = {}) => {
    await page.goto(`${ORIGIN}/?ui=${ui}&skin=${skin}#${route}`, { waitUntil: 'domcontentloaded' });
    await settle();
  };
  return { ctx, page, misses, errors, settle, open, close: () => ctx.close() };
}

/* The phone's DOM, as a string two trees can be compared by. The desktop
   modules draw charts with Math.random() ids, and a photograph's load order
   is the browser's, so both are normalised; nothing else is. */
export const domOf = (page) => page.evaluate(() => {
  const m = document.getElementById('m');
  const sheet = [...document.body.children].filter((c) => /m-(scrim|sheet)/.test(c.className))
    .map((c) => c.outerHTML).join('');
  return (m ? m.outerHTML : '') + sheet;
}).then((h) => h
  .replace(/\b(ht|gh|g|sb)[a-z0-9]{5}\b/g, '$1#####')
  .replace(/ style="animation-delay:[^"]*"/g, ''));

/* The words on the screen, one per text node — what a reader can read. */
export const wordsOf = (page, sel = '#m .m-deck') => page.evaluate((s) => {
  const host = document.querySelector(s);
  if (!host) return [];
  const out = [];
  const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const t = n.textContent.replace(/\s+/g, ' ').trim();
    if (t) out.push(t);
  }
  return out;
}, sel);
