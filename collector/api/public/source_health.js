/* ══ WHAT STATE EACH SOURCE IS IN — one reading, for every page that says it ═
   Collection health, Missing days, Settings and their answer lines all talk
   about the same runs. Each used to read /api/status for itself, and the UI
   audit of 2026-12-24 found four different trouble counts on one screen: "9
   sources need attention", "2 sources have not collected recently", "47 need
   attention" and "19 failed". The counts were of runs (68 of them: a source ×
   a fleet × a kind of run), a run could sit in two of them at once, and a run
   that wrote 37,173 rows was in "19 failed".

   So this file holds the reading, and it is a pure one — no DOM, no fetch —
   so a test can hold every rule:

     ONE STATE PER SOURCE. Down: every latest regular run failed. Partly
     collected: something was refused or skipped, and other parts landed. OK.
     By hand: nothing schedules it. A source is in exactly one.

     A RUN NOBODY MAKES ANY MORE IS NOT A SOURCE THAT STOPPED. "Stalest feed
     2,606 h — Bolt" was a row from before Bolt was collected per fleet; Bolt
     itself had written twelve minutes earlier.

     THE AGE OF A SOURCE IS THE AGE OF ITS NEWEST DATA, not of its last
     attempt. CABMAN read "0 hours" for two weeks in which it answered nothing,
     because a refused run finishes too.

     AN ERROR IS SAID IN ONE PLAIN PHRASE, and the provider's own words stay
     beside it for whoever has to fix it. */
import { sourceLabel, plural } from './ui.js';
import { fmt } from './charts.js';

/* ── what is actually still owed, in days ─────────────────────────────────
   Both panels that talk about collection debt counted rows of
   `failed_windows` and called the total "windows outstanding". Measured on
   production 2026-09-02 that total was 111, and it was wrong in four
   independent ways at once:

     14 of the 111 are the same window asked again in a second mode — the
        catch-up and the incremental both fail on 2026-08-30..2026-09-02, and
        both rows were counted.
      7 are past Uber's retention horizon (uber/backfill/egari,
        2024-08-31 → 2025-04-04, "outside retention: … invalid date range").
        The provider cannot serve those days to anybody, ever; they are re-asked
        every Sunday and re-counted every time.
      8 have a `to` LATER than the run's own finished_at — 2026-08-31..2026-09-06
        against a run that finished on 2026-09-01. weekChunks widens to whole
        weeks on purpose (src/util.js:37-55) and the provider answers
        "endDate is too late". Nothing is missing from a future that has not
        happened.
     44 describe ONE cause, a dead Uber web session, over 31 distinct days, at
        1-day, 7-day and 31-day granularity — because each retry re-asks at a
        different chunk size and each attempt appends its own rows.

   Meanwhile the largest real hole on the fleet, 113 days of FMS alerts per
   fleet, is six rows. So the headline over-counted one dead session 44x and
   under-counted the worst outage 19x, and re-sorting the list could not fix it
   because the unit was wrong: a window is a RETRY, not a quantity of missing
   data. The unit here is the distinct (source, fleet, day) — 362 of them, of
   which 226 are the FMS alert hole.

   `from` and `to` are bare ISO days, and they are stepped and compared as
   such — anchored only to walk the calendar, and turned back into ISO days
   before anything is counted. Comparing them as local instants would move
   every boundary by the four hours of the Dubai offset, and the run that
   finished at 19:25 on the 31st would stop owning the 31st.

   The anchor is NOON, not midnight, which is the convention the rest of this
   codebase uses and the one test/timezone.test.mjs enforces: 16:00 in Dubai is
   far enough from both midnights that adding days and reading the UTC date
   back cannot cross one. Midnight happens to be exact here — UTC has no DST
   and the step is exactly 864e5 — but "happens to be exact" is the argument
   every off-by-one day in this product was originally shipped with. */
const dayKey = (v) => String(v ?? '').slice(0, 10);
const dayMs = (d) => new Date(`${d}T12:00:00Z`).getTime();
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
// Every calendar day a window covers, ends included. Bounded because a
// malformed window must not spin the browser on the panel whose whole job is
// to say what is broken.
const daysIn = (from, to, into, key = (d) => d) => {
  const end = dayMs(to);
  for (let t = dayMs(from); t <= end && into.size < 4000; t += 864e5) into.add(key(dayOf(t)));
  return into;
};
// A window nobody will ever be able to fetch again, whatever we do to the
// credentials. Uber's own wording for it is the retention horizon.
const UNSERVABLE = /outside retention/i;
export function collectionDebt(status) {
  /* Runs of a kind no longer made owe nothing: their windows are asked for by
     the run that replaced them (retiredRuns below). */
  const runs = liveRuns(status);
  const entries = runs.flatMap((r) => (r.failed_windows || [])
    .map((w) => ({ source: r.source, mode: r.mode, fleet: r.fleet_id, finished_at: r.finished_at,
      ...w, tooOld: refusedAsTooOld(w, r) })));
  const unservable = entries.filter((e) => UNSERVABLE.test(String(e.error || '')) || e.tooOld);
  /* Not a hole: the collector asked for days that did not exist yet. Compared
     as ISO day strings so a run that finished at 19:25 Dubai still owns its own
     last day. */
  const invented = entries.filter((e) => !UNSERVABLE.test(String(e.error || '')) && !e.tooOld
    && e.finished_at && dayKey(e.to) > dayKey(e.finished_at));
  const set = new Set([...unservable, ...invented]);
  const owed = entries.filter((e) => !set.has(e));
  let duplicates = 0;
  const seen = new Set();
  const by = new Map();
  for (const e of owed) {
    const k = `${e.source}|${e.fleet}|${e.from}|${e.to}`;
    if (seen.has(k)) duplicates++;
    seen.add(k);
    const g = by.get(`${e.source}|${e.fleet}`) || { source: e.source, fleet: e.fleet, days: new Set(), core: new Set(), why: new Map() };
    by.set(`${e.source}|${e.fleet}`, g);
    if (isTripsOrMoney(e)) daysIn(e.from, e.to, g.core);
    g.why.set(String(e.error || ''), (g.why.get(String(e.error || '')) || 0) + 1);
    daysIn(e.from, e.to, g.days);
  }
  const groups = [...by.values()].map((g) => {
    const days = [...g.days].sort();
    return { source: g.source, fleet: g.fleet, days: days.length, coreDays: g.core.size, from: days[0], to: days[days.length - 1],
      error: [...g.why.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '' };
  }).sort((a, b) => b.days - a.days);
  const lost = new Set();
  for (const e of unservable) daysIn(e.from, e.to, lost, (d) => `${e.source}|${e.fleet}|${d}`);
  return { entries: entries.length,
    days: groups.reduce((s, g) => s + g.days, 0),
    /* The two halves of that total (the audit of 2026-12-24: "2,774 days still
       owed", of which 1,462 were Uber's recommendations — advice on a screen
       of Uber's, not a trip and not a fare). */
    coreDays: groups.reduce((s, g) => s + g.coreDays, 0),
    otherDays: groups.reduce((s, g) => s + g.days - g.coreDays, 0),
    groups,
    duplicates,
    invented: invented.length,
    unservable: unservable.length,
    unservableDays: lost.size,
    unservableFrom: unservable.map((e) => e.from).sort()[0] || null,
    unservableTo: unservable.map((e) => e.to).sort().pop() || null };
}

/* ── runs that are no longer made ─────────────────────────────────────────
   Two shapes, both seen on production on 2026-12-25 and nothing else:
     · a row with no fleet, for a kind of run the same source now makes once
       per fleet (Bolt's three rows, last run 7-9 September);
     · a kind of run that stopped for every fleet while the source goes on
       under another name (Uber online hours: 'timeline' became 'roster' on 11
       September).
   A fleet that alone stopped is NOT one of these: it stays, and shows. Every
   schedule in the collector is weekly or shorter, so a fortnight behind the
   source's newest run is a kind nobody makes. */
const FORTNIGHT = 14 * 864e5;
export function retiredRuns(status) {
  const rows = (Array.isArray(status) ? status : []).filter((r) => r.finished_at);
  const at = (r) => new Date(r.finished_at).getTime();
  return rows.filter((r) => {
    if (r.cadence && r.cadence.scheduled === false) return false;
    const mine = rows.filter((x) => x.source === r.source);
    if (!r.fleet_id && mine.some((x) => x.mode === r.mode && x.fleet_id && at(x) > at(r))) return true;
    const newest = Math.max(...mine.map(at));
    return mine.filter((x) => x.mode === r.mode).every((x) => newest - at(x) > FORTNIGHT);
  });
}
export function liveRuns(status) {
  const gone = new Set(retiredRuns(status));
  return (Array.isArray(status) ? status : []).filter((r) => !gone.has(r));
}

/* ── what a refused range was asking for ──────────────────────────────────
   Trips and money are what the books stand on. Everything else — Uber's
   recommendations, safety alerts, city news — can be missing without a single
   figure on a money page changing. */
const MONEY_OR_TRIPS = new Set(['uber', 'bolt', 'yango', 'hotel', 'uber_transactions', 'network_cards', 'ni_reports', 'ledger']);
export const isTripsOrMoney = (e) => (e.source === 'fms' ? e.kind !== 'alerts'
  : e.source === 'uber_fleet' ? !/recommendation|vehicles|compliance|suggestion/i.test(String(e.error || ''))
    : MONEY_OR_TRIPS.has(e.source));

/* ── refused because the dates are too old ────────────────────────────────
   FMS answers "Authentication failed" for a safety-alert date it no longer
   serves. Measured on production's full-history run of 20 December 2026: one
   login, 131 alert ranges per fleet; the 41 before 22 September refused with
   that sentence, the 90 from 22 September on answered. The login is fine, so
   "credential refused — re-enter it" (what the sentence looks like) would send
   somebody to change a password that works. The test for it is the evidence,
   not the provider's name: a login refusal, in a run whose LATER ranges of the
   same kind all came back. */
const LOGIN = /\b40[13]\b|unauthori[sz]ed|not_authorized|forbidden|authentication|signed in|session|token|credential|cookie|log ?in|expired/i;
export function refusedAsTooOld(w, run) {
  if (!run || !LOGIN.test(String(w.error || ''))) return false;
  const same = (x) => (x.kind || null) === (w.kind || null);
  const first = (run.windows || []).filter((x) => same(x) && x.ok && +x.rows > 0).map((x) => dayKey(x.from)).sort()[0];
  return !!first && (run.failed_windows || []).filter(same).every((x) => dayKey(x.to) <= first);
}

/* ── why a range was refused, in a phrase ─────────────────────────────────
   Read from the provider's own sentence: an inference from its wording, and
   the page says so. Order matters: the first that matches is the reason. */
export const WHY = [
  ['older than the provider keeps', UNSERVABLE],
  ['not allowed to read this company', /not entitled|companies_not_allowed|not_authorized/i],
  ['the login was refused', LOGIN],
  ['no connection to the provider', /time ?out|timed out|econn|enotfound|eai_again|socket|network|\b50[234]\b|fetch failed|aborted/i],
  ['asked too often', /rate.?limit|throttl|\b429\b|concurrent_report/i],
  ['fewer rows than the provider declared', /fewer|incomplete|truncat|short of|collected \d[\d,]* of \d/i],
  ['the request itself was rejected', /\b400\b|invalid-argument|too late/i],
  ['Uber\u2019s recommendations did not load', /recommendation/i],
  ['refused, and no reason was given', /^refused:/i],
];
export const whyLost = (w, run = null) => (run && refusedAsTooOld(w, run) ? 'older than the provider serves'
  : (WHY.find(([, re]) => re.test(String(w?.error || ''))) || ['another reason'])[0]);

/* ── one phrase for a run's error ─────────────────────────────────────────
   { text, raw }: `text` for the cell, `raw` — the collector's own line — for
   the hover and the list of runs. An error nothing here recognises keeps its
   first words rather than a made-up class. */
const PHRASES = [
  [/COMPANIES_NOT_ALLOWED|not entitled/i, 'Our login may not read this company'],
  [/(\d+) of (\d+) driver\(s\) refused/i, (m) => `${m[1]} of ${m[2]} drivers refused by the provider`],
  [/no earners in any/i, 'Uber returned no driver\u2019s earnings'],
  [/ride_price agreed/i, 'Its prices did not match the portal, so they were not used'],
  [/recommendation/i, 'Uber\u2019s recommendations did not load (not trips, not money)'],
  [/outside retention/i, 'Dates older than the provider keeps'],
  [/open-meteo|daily block/i, 'Sunrise and sunset did not come with the weather'],
  [/\b429\b|rate.?limit|throttl/i, 'Asked too often: the provider paused us'],
  [/time ?out|timed out|fetch failed|econn|enotfound|socket/i, 'No connection (timeout)'],
  [LOGIN, 'The login was refused'],
  [/\b5\d\d\b/, 'The provider answered with an error'],
];
export function plainError(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  for (const [re, say] of PHRASES) {
    const m = re.exec(s);
    if (m) return { text: typeof say === 'function' ? say(m) : say, raw: s };
  }
  return { text: s.length > 60 ? `${s.slice(0, 60)}…` : s, raw: s };
}

/* ── the kinds of run, by what they do ───────────────────────────────────── */
const RUN_NAME = {
  backfill: 'Full history', catchup: 'Last 30 days', incremental: 'Latest days', realtime: 'Live',
  fares: 'Fares', profile: 'Driver profiles', roster: 'Every driver', timeline: 'Drivers on trips', import: 'Imported by hand',
  sheet: 'Sheet', mail: 'Emails', web: 'Web search', arrivals: 'Arrivals', 'users+sessions': 'Customers and sessions',
  wallets: 'Wallets', 'payout-walk': 'Payouts',
  /* On-demand runs (Settings → Run history). */
  probe: 'Check of every provider', analyst: 'Analyst', charging: 'PowerDrive charging', 'charging-wallets': 'PowerDrive wallets',
  tesla: 'Tesla', 'timeline-roster': 'Uber online hours, last 30 days', audit: 'Check against Uber\u2019s report',
};
export function runName(mode) {
  const [m, part] = String(mode || '').split(':');
  const base = RUN_NAME[m] || (m ? m.replace(/[-_+]/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '—');
  return part === 'payout' && m !== 'payout-walk' ? `${base}: payouts` : base;
}

/* ── one state per source ─────────────────────────────────────────────────── */
/* What a run was, on its own. A run whose only refusals are dates no provider
   will serve again did everything it could: calling it "partly collected"
   every week until the end of time is an alarm nobody can clear. */
export function runState(r) {
  if (r.cadence && r.cadence.scheduled === false) return 'hand';
  /* Every request refused and nothing stored is a failure, though the
     collector files it as "partial" (test/collection_debt: 44 of 44). */
  if (r.status === 'error' || (+r.chunks_total > 0 && +r.chunks_failed >= +r.chunks_total && !+r.rows_written)) return 'down';
  const bad = (r.failed_windows || []).filter((w) => !UNSERVABLE.test(String(w.error || '')) && !refusedAsTooOld(w, r)
    && !(r.finished_at && dayKey(w.to) > dayKey(r.finished_at)));
  if (r.error || bad.length) return 'part';
  if (r.status === 'partial' && !(r.failed_windows || []).length) return 'part';
  return 'ok';
}
/* The regular runs decide whether a source is down; a weekly full-history run
   that failed beside a clean hourly one is "partly collected". */
const HISTORY = /^(backfill|profile)/;
const newestOf = (rows, k) => rows.map((r) => r[k]).filter(Boolean)
  .reduce((a, b) => (!a || new Date(b) > new Date(a) ? b : a), null);
/* The newest row each source's own data carries, where a data set says it. */
export function newestData(coverage) {
  const c = coverage || {};
  const out = new Map();
  const put = (src, v, what) => { if (v && (!out.has(src) || new Date(v) > new Date(out.get(src).at))) out.set(src, { at: v, what }); };
  (c.trips || []).forEach((r) => put(r.platform, r.to_ts, 'trips'));
  (c.telemetry || []).filter((r) => r.source !== 'uber').forEach((r) => put(r.source, r.last_poll, 'positions'));
  return out;
}
/* A run that finishes is not data that arrives. The page judged a source by its
   runs alone, so a feed whose every request came back clean and empty read OK
   while its newest trip aged. Trips and positions land every day here, on every
   source that has either, so two days with nothing new is a source that has
   stopped, whatever its runs say. */
const QUIET_H = 48;
/* A run's refused date ranges in one phrase. It named the first range's reason
   as the reason of all three, beside a chart that counted two reasons (review
   of 2026-12-26): the most frequent one now, with how many it is true of. */
export function refusedWords(r) {
  const by = new Map();
  r.failed_windows.forEach((w) => { const k = whyLost(w, r); by.set(k, [...(by.get(k) || []), w]); });
  const [why, of] = [...by.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  const n = r.failed_windows.length;
  return { text: `${fmt(n)} date ${plural(n, 'range')} refused${by.size > 1 ? `, ${fmt(of.length)} of them` : ''}: ${why}`, raw: String(of[0].error || '') };
}
export function sourceStates(status, coverage = null, now = Date.now()) {
  const data = newestData(coverage);
  const by = new Map();
  liveRuns(status).forEach((r) => by.set(r.source, [...(by.get(r.source) || []), r]));
  const out = [...by.entries()].map(([source, runs]) => {
    const states = runs.map(runState);
    const regular = runs.filter((r) => !HISTORY.test(r.mode));
    const judged = regular.length ? regular : runs;
    const lastTry = newestOf(runs, 'finished_at');
    /* Where a data set names its newest row, that is the source's newest data.
       Elsewhere: the last run that stored anything. A run that stored nothing
       is not news either way — no new flight, no new email. */
    const held = data.get(source) || null;
    const wrote = newestOf(runs, 'last_wrote_at');
    const lastData = held?.at || wrote || null;
    const quiet = held && (now - new Date(held.at)) / 36e5 > QUIET_H;
    const state = states.every((s) => s === 'hand') ? 'hand'
      : quiet || judged.every((r) => runState(r) === 'down') ? 'down'
        : states.some((s) => s === 'down' || s === 'part') ? 'part' : 'ok';
    const worst = [...runs].sort((a, b) => (runState(b) === 'down') - (runState(a) === 'down')
      || (runState(b) === 'part') - (runState(a) === 'part') || new Date(b.finished_at) - new Date(a.finished_at));
    const bad = worst.filter((r) => ['down', 'part'].includes(runState(r)));
    /* What is wrong, once per different phrase, with whose it is. */
    const says = new Map();
    bad.forEach((r) => {
      const e = plainError(r.error) || (r.failed_windows?.length
        ? refusedWords(r) : { text: 'Not everything came back', raw: '' });
      const k = e.text;
      const x = says.get(k) || { text: k, raw: e.raw, fleets: new Set(), runs: [] };
      if (r.fleet_id) x.fleets.add(r.fleet_id);
      x.runs.push(r); says.set(k, x);
    });
    const fleetsOf = [...new Set(runs.map((r) => r.fleet_id).filter(Boolean))];
    const issues = [...says.values()].map((x) => ({ text: x.text, raw: x.raw,
      fleets: x.fleets.size && x.fleets.size < fleetsOf.length ? [...x.fleets] : [] }));
    if (quiet && state === 'down' && !issues.length) issues.push({ text: `Its runs finish, but no new ${held.what} arrive`, raw: '', fleets: [] });
    return { source, label: sourceLabel(source), state, runs: worst, issues, lastTry, lastData,
      dataIs: held ? held.what : wrote ? 'last run that stored something' : null,
      ageH: lastData ? (now - new Date(lastData)) / 36e5 : null,
      covers: state === 'hand' ? newestOf(runs, 'window_end') : null,
      hand: runs.find((r) => r.cadence && r.cadence.scheduled === false)?.silence?.sentence || null };
  });
  const rank = { down: 0, part: 1, hand: 2, ok: 3 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || a.label.localeCompare(b.label));
}
export const STATE_WORD = { down: 'Down', part: 'Partly collected', ok: 'OK', hand: 'By hand' };

/* The scheduled source whose newest data is oldest. A source that is written
   by hand is behind nothing, and one that legitimately has no news (no flight
   landed, no email came) is judged only when its runs fail. */
export function oldestData(states) {
  return (states || []).filter((s) => s.state !== 'hand' && s.lastData
    && (s.state === 'down' || s.dataIs !== 'last run that stored something'))
    .sort((a, b) => new Date(a.lastData) - new Date(b.lastData))[0] || null;
}

/* ── days with nothing on them, one definition ────────────────────────────
   For Collection health and Missing days alike: every day a source has no row
   on, from its first day to yesterday. `sources` is /api/coverage/calendar's
   (trips), `dataset` one entry of /api/coverage's dataset_calendar. A server
   from before the open end was measured sends no missing_to_date, and the
   inside count stands. */
export const missingDays = (c) => (c?.event_driven ? 0 : +(c?.missing_to_date ?? c?.missing_days) || 0);
export function missingTrips(calendar) {
  const list = (calendar?.sources || []).map((s) => ({ source: s.source, days: missingDays(s) }));
  return { days: list.reduce((a, s) => a + s.days, 0), by: list.filter((s) => s.days).sort((a, b) => b.days - a.days), sources: list.length };
}

/* ── every data set the record holds, one row each ────────────────────────
   For the table on Collection health and the one on Missing days: the same
   rows, the same count of days up to yesterday. */
export const heldRows = (coverage, cal) => {
  const c = coverage || {};
  const byCal = Object.fromEntries((cal?.sources || []).map((s) => [s.source, s]));
  const dc = c.dataset_calendar || {};
  return [
    ...(c.trips || []).map((r) => ({ what: `${sourceLabel(r.platform)} trips`, src: r.platform, n: r.n, from: r.from_ts, to: r.to_ts, cal: byCal[r.platform] })),
    ...(c.earnings || []).map((r) => ({ what: `${sourceLabel(r.platform)} earnings`, n: r.n, from: r.from_day,
      to: r.to_day_settled || r.to_day, day: true, accrual_days: r.accrual_days || 0, accrual_to: r.accrual_days ? r.to_day : null,
      value: r.earnings ?? null, cal: dc[`earnings:${r.platform}`] })),
    /* `collected_from`, when we began asking: a parked tracker's last position
       is from April 2024, and that is not when this feed starts. Uber's rows
       here are driver states, not positions. */
    ...(c.telemetry || []).map((r) => ({ what: r.source === 'uber' ? 'Uber driver states' : `${sourceLabel(r.source)} positions`,
      n: r.n, from: r.collected_from || r.from_ts, to: r.last_poll, cal: dc[`telemetry:${r.source}`] })),
    ...(c.alerts || []).map((r) => ({ what: 'Safety alerts', n: r.n, from: r.from_ts, to: r.latest, cal: dc.alerts })),
    ...(c.ledger || []).map((r) => ({ what: 'Yango ledger entries', n: r.n, from: r.from_ts, to: r.latest, cal: dc.ledger })),
  ].map((r) => ({ ...r, cal: r.cal || null }));
};
export const biggestGap = (c) => [...(c?.gaps || []), ...(c?.open_gap ? [{ ...c.open_gap, open: true }] : [])].sort((a, b) => b.days - a.days)[0] || null;
/* "FMS telematics · Egari" — the fleet is half the identity of a hole. The live
   sentence printed "FMS telematics 14 Aug 2026 → 31 Aug 2026" twice in a row
   and read as a rendering bug; they are two different fleets.

   `uber_fleet` is a collector /api/status reports; SOURCE_LABEL in ui.js had no
   entry for it, so sourceLabel() fell through to the database key and this
   sentence printed "uber_fleet · Ecosine" at a reader. It now sits in ui.js
   beside the other seven, so the #sources tables pick it up too. */
export const feedLabel = (source, fleet) => sourceLabel(source)
  + (fleet ? ` · ${sourceLabel(fleet)}` : '');
