// Local stand-in API so the UI can be reviewed without the production database.
// Not shipped — used only to render and screenshot the dashboard during development.
import { custodyWindows, carRuns, movementSegments, movementTotals } from './api/day_movement.js';
import { whereaboutsBody } from './api/whereabouts.js';
import { parseOvernightQuery, sliceNight, carNight, overnightNight, overnightBody, addDays as ovnAdd, POPULATION_DAYS as OVN_DAYS } from './api/overnight.js';
import { driverPapers, countPapers, DRIVER_WARN_DAYS } from './api/driver_papers.js';
import { listExportRoutes, listBody } from './api/list_export_routes.js';
import express from 'express';
import { onceOnly } from './api/once_only.js';
import { mountTeslaMocks } from './mock_tesla.mjs';
import { mountGarageMocks } from './mock_garage.mjs';
import { mountSplitMocks } from './mock_split.mjs';
import { mountCompanyMocks } from './mock_company.mjs';
import { mountHotelInvoiceMocks } from './mock_hotel_invoices.mjs';
import { mountCostMocks } from './mock_costs.mjs';
import { mountAccidentMocks } from './mock_accidents.mjs';
import { mountGarageHistoryMocks } from './mock_garage_history.mjs';
import { mountCarMocks } from './mock_cars.mjs';
import { mountPayMocks } from './mock_pay.mjs';
import { mountGoliveMocks } from './mock_golive.mjs';
import { mountCashBookMocks, mockHeld, mockAdvanceBook } from './mock_cash_books.mjs';
import { overLimit } from './api/driver_accounts.js';
import { matchName } from './api/name_match.js';
import { mountUnbookedMocks } from './mock_unbooked.mjs';
import { mountPeopleMocks } from './mock_people.mjs';
import { mountTodoMocks } from './mock_todo.mjs';
import { mountShiftMocks } from './mock_shift.mjs';
import { mountCashboxMocks } from './mock_cashbox.mjs';
import { mountFleetAddMocks } from './mock_fleet_add.mjs';
import { mountLeaverMocks } from './mock_leavers.mjs';
import { mountHrMocks } from './mock_hr.mjs';
import { mountTextMocks } from './mock_texts.mjs';
import { mountUpkeepMocks } from './mock_upkeep.mjs';
import { mountDeskMocks } from './mock_desk.mjs';
import { mountCashStopMocks } from './mock_cash_stop.mjs';
import { mountReachMocks } from './mock_reach.mjs';
import { stuckRule, stuckReason } from './api/seat_sensor_sql.js';
import { retentionSettings, telemetryCutoff, alertCutoff } from './src/data_retention.js';
import { RETENTION_SCHEDULE } from './api/data_retention_routes.js';
import { foldGrain, grainOf, previousWindow, PERIODS, dubaiDay } from './api/window.js';
/* The HR roster's own parser and status rule — real, so the page's import
   panel is refused in the mock for exactly the reasons production refuses it,
   and a document's status here is the status the API would compute. */
import { readRoster, exportDateFromName, expirySummary, docStatus } from './src/hr_roster.js';
import { createHash } from 'node:crypto';
import { Workbook } from './src/xlsx_write.js';
import { deriveFleetName, platformLabel, accountLabel } from './src/fleet_names.js';
/* The period arithmetic and the percentile come from the real module, not a
   copy. A fixture that invents its own weeks drifts from the product the
   moment either changes, and the browser tests that read this would then be
   certifying a shape nothing ships. */
import { shape, windowOf, driverRecord, fleetRecord, withCollected } from './api/performance_routes.js';
/* The hero sparklines' registry and window rule — real, so /api/history's
   fixture below answers for the same pages, series and spans the route does. */
import { METRICS as H_METRICS, PAGES as H_PAGES, historyWindow, addDays as hAddDays,
  mondayOf as hMondayOf } from './api/history_routes.js';
/* The revenue target and the trips minimum are the real arithmetic over a
   made-up month, for the same reason: a fixture typed by hand would certify
   a shape the server stopped returning. */
import { computeMonth, addDays as tgAddDays, monthOf as tgMonthOf, daysIn as tgDaysIn, monthName as tgMonthName,
  classKey as tgClassKey, classLabel as tgClassLabel } from './api/revenue_target.js';
import { ASK_TYPES } from './api/ledger_ask.js';
import { hoursOf, withPeople } from './api/target_hours.js';
import { monthViewOf, monthWorkbookOf } from './api/target_month.js';
import { lowperfOf, watchOf, periodOf, spansOf, HOTEL_MODES as LP_HOTEL } from './api/lowperf.js';
import { lowperfWorkbookOf, watchWorkbookOf } from './api/lowperf_workbook.js';
import { readProbe } from './src/provider_fields.js';
/* The merged records' own reading, so the two pages that print it add up here
   exactly as they do on the server. */
import { countsAsOne, isAutomatic, mergeEvidence, mergeReckoning, MERGE_NOTES } from './api/merge_words.js';
import { plainContradiction, saidDay } from './api/hr_roster.js';
import { cabmanSeat } from './api/feed_routes.js';
/* The Airport page's response is built by the route's own pure half, from
   the REAL OpenSky arrivals of 2026-11-15 (test/fixtures/opensky/), shifted a
   day at a time — so the mock's landings have Dubai's real hourly shape and
   the page is reviewed against the shape the route returns. */
import { airportShape, addDays as apAddDays } from './api/airport_routes.js';
import { assembleWhere, assembleDriver, incomeStatement as wmIncome, flagsOf as wmFlags, flagsNote as wmFlagsNote, addDays as wmAddDays, payMonday as wmMonday } from './api/where_money_routes.js';
/* #causes: the same rules the server applies. */
import { sameChannels, yearOnYear } from './src/seasonal.js';
import { CONTEXT as CITY_CONTEXT } from './src/dubai_tourism.js';
import { foldEvents } from './src/event_fold.js';
import { notComparable } from './src/analyst.js';
import { netByDay } from './api/net_days.js';
import { readFileSync as apRead } from 'node:fs';
import { gunzipSync as apGunzip } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dir = dirname(fileURLToPath(import.meta.url));
const app = express();
/* The real server mounts this at api/server.js:100; the mock did not, because
   until now every mock route was a GET. POST /api/same-person/decide reads
   req.body.verdict, and without a body parser that is undefined on every
   request — the fixture would answer 404 "no such proposal" to a verdict the
   operator could see themselves click. */
app.use('/api/export/list.xlsx', listBody());
app.use(express.json({ limit: '256kb' }));
/* The rows of a list as a workbook: the real address, which reads no database. */
listExportRoutes(app, { wrap: (f) => f });
/* The real one, so a browser test of a dropped connection tests it. */
app.use(onceOnly());
const plates = ['L45235', 'L12615', 'L46174', 'L40971', 'L94178', 'L36397', 'L76098', 'L82923'];
/* One person's category, in one place. The roster fixture and the cohort
   drill-down fixture both read it, so a mock driver who is "stopped
   everywhere" on one screen is not "active, 60 bookings" on the next — which
   is the exact contradiction the drill-down exists to make impossible, and a
   fixture that fakes it teaches the smoke test to accept it. */
const ROSTER_CATS = ['working', 'working', 'working', 'idle_this_window',
  'never_started', 'in_pipeline', 'blocked', 'working'];
const catOf = (id) => {
  const i = /^drv-(\d+)$/.test(String(id)) ? Number(String(id).slice(4)) : -1;
  return i < 0 ? 'working' : ROSTER_CATS[i % ROSTER_CATS.length];
};
const drivers = ['Ahmed Tarig Mohamed', 'Muhammad Ashraf Bakhsh', 'Najeeb Ullah Khan', 'Roy Vellespen Ocdol',
  'Muhammad Khalid Gul', 'Aliyan Khalil', 'Asad Khan Khan', 'Mohammed Alsous'];
const rnd = (a, b) => a + Math.random() * (b - a);

/* ONE TODAY FOR THE WHOLE FIXTURE.
   ──────────────────────────────────────────────────────────────────────────
   Three endpoints answer "how many bookings today" — /api/trips/daily,
   /api/day and /api/kpis — and the phone Today screen renders all three onto
   one card. On production they agree: measured 2026-09-10, all three said
   247. This fixture said 65 in the claim, 215 in the tile and 2,043 in the
   sub-line ON ONE RENDER, which is not a harder version of the real data, it
   is a different product.

   Worse, the contradiction it manufactured is the exact one the code fixed and
   documents at api/public/m/screens.js:265 — "on production the two printed 68
   and 56 for the same day on the same screen. One today per screen." A fixture
   that recreates the bug the product fixed can never certify the fix, and a
   test comparing two surfaces against it is a coin flip rather than an
   assertion. So today is written down once, here, and every endpoint that
   speaks about today reads it.

   /api/kpis is NOT reconciled here: it ignores from/to entirely and answers at
   the thirty-day scale whatever window it is asked for, which is a larger
   defect than this one and has its own entry in docs/COVERAGE.md. */
const TODAY = { bookings: 215, completed: 201, cancelled: 14, telematics: 240,
  km: 3120, revenue: 4180, priced: 41, drivers: 34, vehicles: 41 };

/* Where the daily series used to call Math.random(). The numbers still look
   irregular — that is the point of them — but they are now a function of the
   day, so two reads of the same day agree, and a run that fails can be
   reproduced instead of merely re-rolled. */
/* The server's sentence, verbatim from api/occupancy_sql.js OCC_DEDUPE_RULE. */
const MOCK_DEDUPE_RULE = 'Combined figures count a ride once. Where segments from different '
  + 'providers on the same car overlap in time and reached the same verdict, they are one ride: it '
  + 'is counted once, by the first of them in the order FMS trip seat count, CABMAN DT, FMS live '
  + 'seat count, and its distance is that segment’s distance. Each provider’s own figures count '
  + 'every segment it produced, so the providers’ figures can add up to more than the combined one.';
const wob = (b, a, c) => a + (Math.abs(Math.sin((b + 1) * 12.9898) * 43758.5453) % 1) * (c - a);

/* One row a car, and beside the newest row of any feed the three facts the page
   reads: the tracker's last word, the last place it gave, and Uber's status
   (api/server.js /api/live, 2026-12-25). By row: 2 has an Uber status newer than
   its tracker; 5 is only on Uber, no tracker and no place; 6 answers from 0,0,
   its last real place 90 minutes old; 7 has been silent since long ago. */
const liveFacts = (r, i) => {
  const at = (min) => new Date(Date.now() - min * 6e4).toISOString();
  const uberSays = { 2: 'ONTRIP', 0: 'ONTRIP', 1: 'ONLINE', 3: 'OFFLINE', 5: 'ONLINE' }[i];
  const platform_status = uberSays ? { source: 'uber', status: uberSays, at: at(i + 1), age_min: i + 1 } : null;
  if (i === 5) return { ...r, source: 'uber', status: uberSays, lat: null, lng: null, speed: null, odometer: null, ac_on: null, fuel_level: null, place: null, seat_occupied: null, seat_count: null, seat_source: null, position: null, tracker: null, platform_status };
  const lock = i !== 6;
  return { ...r, ...(lock ? {} : { lat: 0, lng: 0, place: null }),
    tracker: { source: r.source, status: r.status, at: r.captured_at, age_min: r.fix_age_min, checked_min: 1, lock, speed: r.speed, odometer: r.odometer, ac_on: r.ac_on, seat_occupied: r.seat_occupied, seat_count: r.seat_count },
    position: { source: r.source, lat: lock ? r.lat : 25.2532, lng: lock ? r.lng : 55.3657, at: lock ? r.captured_at : at(90), age_min: lock ? r.fix_age_min : 90, speed: r.speed, place: lock ? r.place : { area: 'Garhoud', votes: 40, seen: 44 } },
    platform_status };
};
app.get('/api/live', (_, r) => r.json(plates.map((p, i) => liveFacts({
  /* Egari's rows are FMS: since 2026-09-23 FMS's live seat count is a seat
     reading too, sent as seat_occupied (1 or more is occupied) with the count
     and the provider beside it. */
  plate: p, fleet_id: i % 3 ? 'ecosine' : 'egari', source: i % 3 ? 'cabman' : 'fms',
  captured_at: new Date(Date.now() - i * 6e4).toISOString(), polled_at: new Date().toISOString(),
  lat: rnd(25.05, 25.30), lng: rnd(55.10, 55.42), speed: i % 3 ? Math.round(rnd(0, 70)) : 0,
  status: i % 3 === 0 ? 'Engaged' : 'Active',
  // Tri-state: a fix may carry no seat reading from either provider.
  seat_occupied: i % 4 === 3 ? null : i % 3 === 0,
  seat_count: i % 3 === 0 && i % 4 !== 3 ? 1 + (i % 2) : null,
  seat_source: i % 4 === 3 ? null : i % 3 ? 'CABMAN DT' : 'FMS live seat count',
  stale: i === 7,
  fix_age_min: i === 7 ? 581000 : i, poll_age_min: 1,
  fuel_level: i % 3 === 2 ? null : 40 + i * 5, ac_on: i % 2 === 0, odometer: 190000 + i * 1400,
  current_driver: drivers[i], driver_as_of: '2026-08-21',
  /* The account and the person behind the name (OPS, 2026-12-30): Call and the driver's page need them. */
  current_driver_id: `drv-${i}`, current_person_id: drivers[i] ? 401 + i : null,
  /* The gazetteer's name for the ground (2026-10-13), and one row with none —
     ground the fleet has never named. Deterministic rather than from rnd(),
     so adding it does not move the pinned random stream every other fixture
     draws from (test/arkiv_classic_frozen.test.mjs). */
  place: i % 5 === 4 ? null : { area: ['Deira', 'Al Barsha 1', 'Dubai Marina', 'Business Bay'][i % 4], votes: 120 + i, seen: 200 + i },
}, i))));

/* The tracker roster's note (api/fleet_roster_routes.js, FIXLIST C18): the
   mock's fleet has nothing set aside, which is the answer that draws nothing
   — so the old skin's pages, held byte for byte by arkiv_classic_frozen, do
   not move. A test that needs plates set aside overrides this with a fixture
   (test/fleet_roster_pages.test.mjs). */
app.get('/api/fleet/roster', (req, r) => r.json({
  fleet: req.query.fleet || null, n: 0, held: 0, known: true, state: 'read',
  reason: 'Every plate the tracker feed holds is one the tracker still lists.',
  why: 'the tracker still lists every plate it holds', plates: [], truncated: false,
  departed: 0, pending: 0, listed: 40,
  fleets: [{ fleet: 'ecosine', polls: 900, updated_at: new Date().toISOString(), departed: 0, pending: 0, listed: 40 }],
}));

/* The replay day picker reached exactly 400 rows in production, which is what
   a cap looks like when it has bitten and nothing says so: the day a reader is
   looking for is simply not in the menu. */
app.get('/api/map/days', (_, r) => {
  const rows = plates.map((p, i) => ({
    day: '2026-08-21', plate: p, fixes: 44 - i, driver_name: drivers[i], fleet_id: 'ecosine',
    first_fix: '2026-08-21T02:10:00Z', last_fix: '2026-08-21T19:40:00Z',
    max_speed: 90 - i * 3, speed_excluded: i === 0 ? 1 : 0, occupied_fixes: 20 - i,
    // The id, so the day list can open the person rather than only name them.
    driver_ext_id: `drv-${i}`, driver_trips: 12 - i, current_driver_name: drivers[i],
  }));
  /* A bare array: the map's day picker has no front-end item pairing with this
     change, so the three facts ride on the row rather than reshaping it.

     Truncated ON PURPOSE, so the note that says the picker was cut is reachable
     from the fixture. Production reached exactly 400 rows, which is what a cap
     looks like when it has bitten, and a mock that always returns everything
     cannot exercise the branch that says so. */
  r.json(rows.map((x) => ({ ...x, total: rows.length + 63, shown: rows.length, truncated: true })));
});

app.get('/api/map/journey', (req, res) => {
  const pts = []; let lat = 25.11, lng = 55.20;
  for (let i = 0; i < 44; i++) {
    lat += rnd(-0.006, 0.009); lng += rnd(-0.008, 0.010);
    // Twenty-five silent minutes after report 22: a real gap, so the count and the picture agree.
    pts.push({ t: new Date(Date.parse('2026-08-21T06:00:00Z') + i * 3e5 + (i >= 22 ? 15e5 : 0)).toISOString(),
      lat, lng, speed: Math.round(rnd(0, 80)), status: 'Active', occupied: i > 10 && i < 26, source: 'cabman',
      /* What the server joins to each report: a booking to report 17, then a
         passenger nobody booked, and one report with no seat reading. */
      job: i < 6 ? 'empty' : i < 11 ? 'to_pickup' : i < 18 ? 'booking' : i < 26 ? 'no_booking' : i === 30 ? 'unread' : 'empty' });
  }
  res.json({
    occupancy_reported: true, occupancy_measured_km: 78.4, occupancy_reported_fixes: 44, plate: req.query.plate, day: req.query.day, fixes: pts.length,
    segments: [{ points: pts.slice(0, 22), occupied: false }, { points: pts.slice(22), occupied: true }],
    driver: 'Ahmed Tarig Mohamed', driver_id: 'drv-0', driver_trips: 7,
    // Bounds of the track, so the page can say what window it is showing.
    first_fix: pts[0].t, last_fix: pts[pts.length - 1].t,
    distance_km: 83.4, moving_km: 78.1, occupied_km: 31.2,
    gaps: 1, gap_min: 20, top_speed: Math.max(...pts.map((p) => p.speed)), speed_excluded: 1, max_plausible_kmh: 200,
    // Which provider measured the passenger kilometres; one here, so no note.
    occupancy_source: 'CABMAN DT',
    occupancy_by_source: [{ source: 'cabman', label: 'CABMAN DT', occupied_km: 31.2, measured_km: 78.4,
      reported_fixes: 44 }],
    occupancy_note: null });
});

/* Deliberately not all-green: one rollup late, so the Sources page's stale
   branch is exercised by the browser smoke test rather than only existing. */
app.get('/api/cache-stats', (_q, r) => r.json(
  { hit: 1840, stale: 310, miss: 260, skip: 92, entries: 214,
    bytes: 18_400_000, bytes_cap: 67_108_864,
    version: '2026-08-22T13:30:00.000Z|2026-08-22T13:31:00.000Z' }));

app.get('/api/rollups', (_q, r) => r.json([
  { name: 'rollup_day', status: 'ok', finished_at: new Date(Date.now() - 6 * 60000).toISOString(),
    rows_written: 4210, duration_ms: 1840, covers_from: '2025-08-21', covers_to: '2026-08-22',
    error: null, age_min: 6 },
  { name: 'rollup_month', status: 'ok', finished_at: new Date(Date.now() - 6 * 60000).toISOString(),
    rows_written: 168, duration_ms: 910, covers_from: '2025-08-21', covers_to: '2026-08-22',
    error: null, age_min: 6 },
  { name: 'rollup_person_month', status: 'ok', finished_at: new Date(Date.now() - 52 * 60000).toISOString(),
    rows_written: 1904, duration_ms: 2260, covers_from: '2025-08-21', covers_to: '2026-08-22',
    error: null, age_min: 52 },
]));

app.get('/api/status', (_, r) => r.json([
  { source: 'cabman', mode: 'realtime', status: 'ok', fleet_id: 'ecosine',
    finished_at: new Date().toISOString(),
    rows_written: 48, chunks_total: null, chunks_failed: null, failed_windows: [], windows: [],
    window_start: null, window_end: null, error: null },
  /* Two fleets, same source and mode. Keyed on (source, mode) alone one of
     these rows won and the other vanished, so a fleet that never collected at
     all read as whatever the other fleet did. */
  { source: 'uber_fleet', mode: 'incremental', status: 'ok', fleet_id: 'ecosine',
    finished_at: new Date().toISOString(), rows_written: 557, chunks_total: null,
    chunks_failed: null, failed_windows: [], windows: [], window_start: null,
    window_end: null, error: null },
  { source: 'uber_fleet', mode: 'incremental', status: 'error', fleet_id: 'egari',
    finished_at: new Date().toISOString(), rows_written: 0, chunks_total: null,
    chunks_failed: null, failed_windows: [], windows: [], window_start: null,
    window_end: null, error: 'earnings components: no earners in any of 2 week(s)' },
  // The shape that hid a 299-day hole: rows written, and most windows missing.
  { source: 'uber', mode: 'backfill', status: 'partial', fleet_id: 'ecosine',
    finished_at: new Date().toISOString(),
    rows_written: 1129, chunks_total: 12, chunks_failed: 9,
    failed_windows: [
      { from: '2025-10-23', to: '2025-11-22', error: 'download timed out after 600s for report 9f2c…' },
      { from: '2025-11-23', to: '2025-12-23', error: 'generate: {"code":"CONCURRENT_REPORT_LIMIT"}' },
      { from: '2025-12-24', to: '2026-01-23', error: 'download timed out after 600s for report 41ab…' },
    ],
    windows: [{ from: '2026-07-22', to: '2026-08-21', rows: 1129, ok: true },
      { from: '2025-10-23', to: '2025-11-22', rows: 0, ok: false }],
    window_start: '2025-08-21', window_end: '2026-08-21', error: null },
  { source: 'hotel', mode: 'incremental', status: 'ok', finished_at: new Date().toISOString(),
    rows_written: 135, chunks_total: 1, chunks_failed: 0, failed_windows: [], windows: [],
    window_start: '2026-08-14', window_end: '2026-08-21', error: null },
  { source: 'fms', mode: 'incremental', status: 'ok', finished_at: new Date().toISOString(),
    rows_written: 416, chunks_total: 1, chunks_failed: 0, failed_windows: [], windows: [],
    window_start: '2026-08-14', window_end: '2026-08-21', error: null },
  // A source that failed outright, with the driver message the page shows.
  { source: 'bolt', mode: 'incremental', status: 'error', finished_at: new Date().toISOString(),
    rows_written: 0, chunks_total: 1, chunks_failed: 1, failed_windows: [], windows: [],
    window_start: '2026-08-14', window_end: '2026-08-21',
    error: 'bolt: refresh token rejected (401) — re-paste from the fleet portal' },
  /* The source with no schedule. Nothing collects the operator's ledger — it
     is a workbook somebody exports — so being the oldest row on this table is
     its resting state, and the page printed "healthy" at a nine-day-old import
     while naming it the stalest source on the fleet. `cadence` is the
     declaration that lets the row say what its silence means instead. */
  { source: 'ledger', mode: 'import', status: 'ok', fleet_id: 'ecosine',
    finished_at: new Date(Date.now() - 9 * 864e5).toISOString(),
    rows_written: 412, chunks_total: null, chunks_failed: null,
    failed_windows: [], windows: [],
    window_start: '2025-11-01', window_end: '2026-02-08', error: null,
    cadence: { scheduled: false, kind: 'operator-import', expect_every_h: null,
      runs_via: 'bin/import-ledger.mjs → POST /api/import/statement-days',
      note: 'The ledger is an operator import, not a poll. Nothing schedules it, so an old '
        + 'last-import date means nobody has imported one — not that the importer has stopped.' },
    silence: { state: 'idle', age_h: 216,
      sentence: 'The last statement ledger was imported 9 day(s) ago, covering days up to '
        + '2026-02-08. Nothing schedules this: it is a workbook an operator exports, so an old '
        + 'date means none has been exported since, not that the importer has stopped.' } },
].map((r) => ({ cadence: null, silence: null, last_wrote_at: r.rows_written > 0 ? r.finished_at : null, ...r }))));
/* ── how much of a window the SAFETY ALERT FEED covered ───────────────────
   Every response carrying an alerts-per-100 km rate carries this record too
   (api/alert_coverage_sql.js), and the pages print it: "measured over 22 of the
   30 days in this window".

   The fixture is deliberately INCOMPLETE, with the dark days in the MIDDLE.
   Production's alert feed had a 73-day hole (2026-06-06 to 2026-08-17) and the
   rate it produced improved by two thirds when a reader widened the range; a
   mock that always reported full coverage would leave the caption that exists
   to say so unexercised on every page that prints it. */
const ALERT_DARK = 8;                                   // consecutive dark days
const alertDays = (windowDays) => {
  const out = [];
  for (let b = windowDays - 1; b >= 0; b--) {
    // A run of dark days a third of the way in, so the covered set is not a range.
    if (b <= windowDays - 9 && b > windowDays - 9 - ALERT_DARK) continue;
    out.push(dayISO(b));
  }
  return out;
};
const alertCoverage = (windowDays = 30) => {
  const days = alertDays(windowDays);
  return {
    from: dayISO(windowDays - 1), to: dayISO(0), fleet: null,
    window_days: windowDays,
    covered_days: days.length,
    uncovered_days: windowDays - days.length,
    days,
    first_covered: days[0], last_covered: days[days.length - 1],
    gaps: [{ from: dayISO(windowDays - 9), to: dayISO(windowDays - 8 - ALERT_DARK),
      days: ALERT_DARK }],
    complete: false, measured: true,
    rule: 'a day counts as covered when the alert feed produced at least one row on it; '
      + 'on a feed running thousands of rows a day, a day with none is an outage rather '
      + 'than a calm day',
    basis: `measured over ${days.length} of the ${windowDays} days in this window`,
  };
};

app.get('/api/kpis', (req, r) => r.json({ trips: 2043, km: 23120, avg_km: 12.03, completion_pct: 89,
  cancel_pct: 11, drivers: 56, drivers_seen: 58, vehicles: 52, vehicles_seen: 55,
  revenue: 41188, live_vehicles: 48, fresh: 44,
  /* Liveness is measured on the FIX, so a fleet always has trackers listed
     that have stopped answering — the mock carries some, or a page that
     renders them would never be exercised. */
  silent_vehicles: 6, tracked_vehicles: 61, alerts: 8863,
  /* What the tracker roster set aside from those counts (FIXLIST C18):
     nothing here, which draws nothing — see /api/fleet/roster below. */
  tracked_set_aside: 0,
  fleet_roster: { n: 0, held: 0, known: true, state: 'read',
    reason: 'Every plate the tracker feed holds is one the tracker still lists.',
    why: 'the tracker still lists every plate it holds', plates: [], truncated: false },
  /* The safety headline, and the two things that make it readable: the
     distance it was actually taken over, and which days those were. `km` above
     runs to the edge of the window and alert_km stops at the feed's covered
     days, so the two differ whenever the feed has a hole — which is the whole
     reason this figure is computed on the server instead of by dividing. */
  alert_km: 17040, alert_km_unwatched: 2310, alert_cars_unwatched: 9, alert_cars_watched: 52, alert_window_trips: 1498,
  alerts_per_100km: +((8863 / 17040) * 100).toFixed(1),
  alerts_per_100km_absent: null,
  // The hardware half, beside the driving half it used to be folded into.
  device_alerts: 604,
  alert_coverage: alertCoverage(30),
  // The two fields that stop the Trips and Revenue tiles overstating themselves.
  telematics_journeys: 2657, telematics_km: 31840, priced_trips: 187, avg_fare: 220.3,
  priced_fee_bookings: 0,
  bookable_trips: 2043, priced_km: 3990, revenue_per_km: 10.32,
  // Coverage: how much of the headline each figure was actually measured over.
  completed_trips: 1818, cancelled_trips: 225, trips_with_distance: 1996, attributed_trips: 1930,
  /* The four buckets the cancellation total is made of, and they ADD UP on
     purpose: 150 + 50 + 21 + 4 = 225, which is cancelled_trips, and
     1818 + 225 = 2043, which is trips. A fixture whose breakdown does not sum
     renders a screen whose breakdown does not sum, inside a passing test run.

     Declared HERE rather than beside the rates at the top of this object,
     which is where they went first: completed_trips, cancelled_trips and
     bookable_trips are already on these lines, so the earlier copy was
     SHADOWED by this one and the desktop tile drew 225 over a breakdown
     summing to 219. A duplicate key in an object literal is silent, and the
     screen is where it showed up. */
  cancelled_by_rider: 150, cancelled_by_driver: 50, declined_offers: 21,
  cancelled_unsaid: 4, other_outcome: 0, no_outcome: 0,
  platforms: 4, priced_pct: 9.2, attributed_pct: 94.5,
  // The numerator revenue_per_km is actually over, and the bookings that
  // belong to no vehicle at all — without which the vehicle table sums to
  // fewer trips than the fleet and nothing says why.
  priced_measured_revenue: 39200, priced_measured_trips: 178, trips_without_vehicle: 15,
  /* Platform payouts, and the two channels together. Revenue is sum(price) over
     the trip table and covers 9% of trips on this fleet, so the headline was
     the hotel channel presented as the whole business. */
  /* payout_drivers is PEOPLE paid, counted once fleet-wide; payout_accounts is
     the statements-per-account reading. Production printed 247 under the word
     drivers, beside this same response's folded 151. */
  payouts: 196178, payout_cash: 834.44, payout_days: 28, payout_drivers: 148,
  payout_accounts: 241,
  payout_platforms: ['uber', 'yango'], payout_coverage_pct: 93.3,
  /* accounted is the best figure PER PLATFORM summed, so it is not fares plus
     payouts: yango reports both here and is counted on its payout only. */
  /* THE THREE HALVES ADD TO `accounted`, because the pages state them as its
     composition and a fixture that does not add up renders a false sentence.
     This carried accounted_payouts: 196178 — the same figure as
     accounted_statements — so the money screen's lede read "AED 237,366 of
     that is money in: AED 196,178 on platform statements, AED 41,188 in fares,
     AED 196,178 in payouts", three numbers summing to 433,544 under a total of
     237,366. Production's own shape is a large statement, a modest fares half
     and a small payout residual: August 2026 was 490,401.55 + 88,810.38 +
     5,846.06 = 585,057.99 exactly. */
  accounted: 237366, accounted_fares: 41188, accounted_fares_uber_fee: null, accounted_payouts: 6178,
  /* The statement basis api/income_sql.js now prefers, and the bank side
     under its own name: accounted_payouts sums only the rows COUNTED on
     their payout, which is no longer where most of the money is. */
  accounted_statements: 190000, accounted_statement_platforms: ['uber'],
  reported_payouts: 196178, reported_payout_platforms: ['uber'],
  reported_payout_days: 30, undercovered_income: null,
  uncounted_payouts: null, uncounted_payout_platforms: [], uncounted_payout_bases: [],
  /* Coverage is over the bookings that COULD carry a fare — a ride nobody
     took has none and never will. See platformFares. */
  chargeable_bookings: 1737, uncharged_bookings: 306,
  /* The fare half's own denominator — see fleetIncome. Not the fleet's
     priced_bookings, because a channel that prices every booking can still be
     counted on its payout. */
  accounted_fare_bookings: 486,
    statement_net: 96480, statement_platforms: ['bolt', 'hotel', 'uber', 'yango'],
  accounted_bookings: 2043, accounted_platforms: ['hotel', 'uber', 'yango'],
  /* The money a zero payout set aside, reported rather than dropped so a channel whose payout summed to nothing cannot take its fares out of every total in silence. Null throughout this fixture because no mock channel is in that state; the KEYS must still be here, because a fixture whose rows lack a field the real route sends is what test/mockapi.test.mjs exists to catch. */
  set_aside_fares: null, set_aside_fare_bookings: null,
  set_aside_bookings: 0, set_aside_platforms: [],
  dark_bookings: 0, dark_pct: 0, no_fare_bookings: 0,
/* fleetIncome() also returns the under-covered pair beside the dark one —
     a channel whose money we hold over only part of the days it worked. Zero
     here: every channel in this fixture either reports fully or reports
     nothing, and the partial_payout shape lives on /api/revenue above. */
  undercovered_bookings: 0, undercovered_pct: 0,
  undercovered_payouts: null, undercovered_platforms: [],
  window: { from: '2026-07-31', to: '2026-08-29', days: 30,
    period: PERIODS.includes(String(req.query.period || '')) ? String(req.query.period) : null,
    grain: grainOf(req),
    partial: ['today', 'week', 'month', 'quarter', 'year'].includes(String(req.query.period || '')) },
}));
app.get('/api/compare/period', (req, r) => {
  const from = req.query.from || '2026-07-31', to = req.query.to || '2026-08-29';
  const [pf, pt] = previousWindow([from, to]);
  const now = { drivers: 56, trips: 2043, completed: 1824, cancelled: 219, km: 23120,
    money: 237366, stmt_net: 96480, fares: 41188, tips: 1204, cash: 8930, payout: 196178,
    online_min: 331200, on_job_min: 66600, money_days: 1580, driver_days: 1640 };
  const before = { drivers: 48, trips: 1688, completed: 1502, cancelled: 186, km: 19040,
    money: 196020, stmt_net: 79700, fares: 34010, tips: 990, cash: 7420, payout: 162100,
    online_min: 287400, on_job_min: 55100, money_days: 1310, driver_days: 1370 };
  const pct = (k) => (before[k] ? Math.round(((now[k] - before[k]) / before[k]) * 1000) / 10 : null);
  r.json({ window: { from, to, grain: grainOf(req), period: req.query.period || null },
    previous: { from: pf, to: pt }, now, before,
    change_pct: Object.fromEntries(Object.keys(now).map((k) => [k, pct(k)])),
    basis: 'Summed from driver_day — one row per driver per day carrying both the work and the money.' });
});
app.get('/api/insights/summary', (_, r) => r.json({ total: { n: 93, total_impact: '19800', priced_n: 0 },
  by_severity: [{ severity: 'critical', n: 85, impact: '19800' }, { severity: 'warning', n: 8, impact: null }],
  by_category: [{ category: 'utilisation', n: 55 }, { category: 'compliance', n: 35 }],
  /* Per rule over every open finding (api/server.js), summing to total.n. */
  by_code: [
    { code: 'idle_vehicle', category: 'utilisation', n: 40, priced: 0, impact: null, channels: [] },
    { code: 'vehicle_doc_expiring', category: 'compliance', n: 30, priced: 0, impact: null, channels: [] },
    { code: 'drivers_online_no_trips', category: 'utilisation', n: 15, priced: 0, impact: null, channels: [] },
    { code: 'licence_expired', category: 'compliance', n: 5, priced: 0, impact: null, channels: [] },
    { code: 'cancellation_rate', category: 'revenue', n: 2, priced: 0, impact: null, channels: ['uber'] },
    { code: 'tracker_feed_dark', category: 'data', n: 1, priced: 0, impact: null, channels: ['cabman'] },
  ],
  // Modelled vs stored: the page must not present a projection as a record.
  modelled: false, stored_rows: 93, resolved_since_last_run: 6, duplicates_suppressed: 4,
  filter: { fleet: null, platform: null }, platform_applies: false }));

const insights = [
  { code:'vehicle_doc_expiring', severity:'critical', category:'compliance', entity_type:'vehicle', entity_id:'L20048',
    title:'L20048: Vehicle Registration Form expires in 5 days',
    detail:'Tesla Model Y — Vehicle Registration Form valid until 2026-08-26. Currently driven by Ahmed Tarig Mohamed. Renewal in the UAE is not same-day; leaving it to the last week risks losing the car from service.',
    action:'Start the renewal now and re-check before the expiry date.', impact_aed:null, computed_at:new Date().toISOString(), window_start:null },
  { code:'idle_vehicle', severity:'critical', category:'utilisation', entity_type:'vehicle', entity_id:'L46207',
    title:'L46207 is reporting but has not earned in 14 days',
    detail:'The tracker reported as recently as 2026-08-21 09:44, so the vehicle is present and powered — but no trip on any platform in the last 14 days.',
    action:'Check that it is not in the garage or kept as a spare. If it can drive, give it to a driver. If not, mark it off the road.',
    impact_aed:1680, computed_at:new Date().toISOString(), window_start:null },
  { code:'drivers_online_no_trips', severity:'critical', category:'utilisation', entity_type:'fleet', entity_id:'all',
    title:'2 drivers were online but completed no trips',
    detail:'Uber flagged 2 driver(s) logged in for about 2.0 hours in total with zero completed trips (2026-08-19). Paid-for supply that produced nothing.',
    action:'Ask each driver whether he was ready to work, or waiting where there are few riders.',
    impact_aed:null, computed_at:new Date().toISOString(), window_start:'2026-08-19', window_end:'2026-08-19' },
  { code:'volume_trend', severity:'critical', category:'demand', entity_type:'fleet', entity_id:'all',
    title:'Trip volume down 76% since 2026-02',
    detail:'2026-02: 17347 trips with 83 drivers on 77 vehicles → 2026-03: 4192 trips with 70 drivers on 64 vehicles.',
    action:'Separate the two causes before reacting: fewer drivers supplying, or less demand per driver. The fix is different for each.',
    impact_aed:null, computed_at:new Date().toISOString(), window_start:'2026-02-01', window_end:'2026-03-01' },
  { code:'unsafe_driving', severity:'warning', category:'safety', entity_type:'vehicle', entity_id:'L46174',
    title:'L46174: 18.4 driving alerts per 100 km, 3.1x the median of 5.9 from 22 Jul 2026 to 21 Aug 2026',
    detail:'214 driving alerts over 1163km of tracked movement (61 overspeed, 88 harsh braking, 65 other). Sustained harsh driving predicts both collisions and tyre and brake spend.',
    action:'Pull the dashcam clips for the worst events and run a coaching conversation with whoever drove this plate.',
    impact_aed:null, computed_at:new Date().toISOString(), window_start:'2026-07-22', window_end:'2026-08-21' },
  { code:'stale_tracker', severity:'warning', category:'data', entity_type:'vehicle', entity_id:'L82923',
    title:'L82923 has not reported a position for 38h',
    detail:'Last fix from cabman at 2026-08-19 21:10. Either the vehicle is off the road or the tracker has failed.',
    action:'Check the device. While it is dead, nothing CABMAN reports about this vehicle reaches the check for unauthorized trips.',
    impact_aed:null, computed_at:new Date().toISOString(), window_start:null },
  { code:'weather_heat', severity:'info', category:'demand', entity_type:'fleet', entity_id:'all',
    title:'Extreme heat on 23 Aug (42.6°C): electric cars go less far on a charge',
    detail:'Sustained 42.6°C drives continuous AC use, which cuts usable EV range and raises mid-shift charging stops.',
    action:'Plan charging around the afternoon peak; expect lower effective range per charge.',
    impact_aed:null, computed_at:new Date().toISOString(), window_start:'2026-08-23', window_end:'2026-08-23' },
];
app.get('/api/insights', (req, r) => {
  const rows = req.query.category ? insights.filter((i) => i.category === req.query.category) : insights;
  /* The filter the answer was narrowed by. #action/<code>/<id> used to fetch
     the whole 200-row list and search it in the browser, so the four findings
     the cap cut answered "no longer open" on their own pages while appearing
     in the category chips. */
  /* Findings the rules have stopped emitting since they last wrote them. The
     list only carries what the latest run of each rule still finds, so a to-do
     list that shortens overnight can say why. */
  r.json({ insights: rows, truncated: false, limit: 200, cleared: 6,
    filter: { severity: req.query.severity || null, category: req.query.category || null,
      code: req.query.code || null, entity_id: req.query.entity_id || null,
      fleet: req.query.fleet || null, from: null, to: null } });
});
app.get('/api/insights/summary', (_, r) => r.json({
  // Measured and modelled are separate numbers: the modelled one is a constant
  // multiplied by a count, and folding it into a fleet-wide money total once
  // produced a headline of AED 1,424,592.
  total: { n: insights.length, measured_impact: null, modelled_impact: '5040', idle_vehicles: 3 },
  modelled: { idle_vehicles: 3, aed: '5040',
    assumption: 'AED 120.00 per vehicle per day of holding cost, over a 14-day lookback' },
  stored_rows: insights.length, duplicates_suppressed: 0,
  by_severity: [{ severity: 'critical', n: 4 }, { severity: 'warning', n: 2 }, { severity: 'info', n: 1 }],
  by_category: [{ category: 'utilisation', n: 2 }, { category: 'compliance', n: 1 },
    { category: 'demand', n: 2 }, { category: 'safety', n: 1 }, { category: 'data', n: 1 }],
  /* Platform is accepted and NOT applied, and says so: an insight is about a
     vehicle, a driver or the fleet, and the generator never records which
     booking channel it came from. */
  filter: { fleet: null, platform: null },
  platform_applies: false,
}));
let _doc = 0;
const mkDoc = (plate, make, model, days, drv) => ({
  plate, make, model, year: 2023, doc_type: 'Vehicle Registration Form',
  status: 'ACTIVE', expires_at: new Date(Date.now() + days * 864e5).toISOString(),
  days_left: days, driver_name: drv,
  /* FIXLIST V1: a document the source calls EXPIRED with no date is listed and
     flagged. None in this fixture is, so every list here keeps its date. */
  expired_undated: false,
  // The id, so a document about to expire names somebody you can open rather
  // than only somebody you can read; and the day that custody is drawn from,
  // because "held by X" means something different if it is eleven weeks old.
  driver_ext_id: drv ? `drv-${_doc++ % 8}` : null,
  driver_as_of: drv ? '2026-08-21' : null,
  vin: `VIN${String(1000 + _doc)}`, image_url: null,
});
/* ── THE HR ROSTER, AS A FIXTURE ─────────────────────────────────────────
   Every value invented. Dates are offsets from TODAY in Dubai, so each of the
   six statuses the page draws — expired, ≤30, ≤45, ≤90, ok, missing — is
   present on every run rather than drifting into "ok" as the calendar moves.
   Held in memory, so a commit from the page's import panel really appears in
   the upload history on the redraw. */
const HR_TODAY = () => dubaiDay(new Date());
const hrDay = (n) => new Date(Date.parse(`${HR_TODAY()}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const hrDoc = (offset, onFile = true, from = null, label = 'document') => {
  const expires = offset == null ? null : hrDay(offset);
  const st = docStatus(expires, HR_TODAY());
  return { expires, days_left: st.days_left, status: st.status, expires_from_export: from,
    number_on_file: onFile, number_from_export: null,
    absent_reason: expires ? null : `no HR export on file carries a ${label} expiry for this person` };
};
const hrDocs = ([pp, eid, lic, visa, rta], carried = null) => ({
  passport: hrDoc(pp, true, carried, 'passport'), emirates_id: hrDoc(eid, true, null, 'emirates id'),
  licence: hrDoc(lic, true, null, 'driving licence'), visa: hrDoc(visa, null, null, 'visa'),
  rta_permit: hrDoc(rta, rta != null, null, 'rta permit'),
});
const HR_UPLOADS = [
  { id: 2, sha256: 'b7'.repeat(32), export_date: hrDay(-1), export_date_from: 'filename',
    filename: `active-drivers-${hrDay(-1)}.xlsx`, byte_len: 255494, rows_read: 7,
    uploaded_by: 'operations', uploaded_at: new Date(Date.now() - 864e5).toISOString() },
  { id: 1, sha256: 'a3'.repeat(32), export_date: hrDay(-15), export_date_from: 'entered',
    filename: 'drivers.xlsx', byte_len: 251002, rows_read: 7,
    uploaded_by: 'operations', uploaded_at: new Date(Date.now() - 15 * 864e5).toISOString() },
];
const hrPerson = (o) => ({ phone: '+971500000000', email: null, hr_compliance_status: 'Compliant',
  on_list: true, off_list_since: null, last_export_date: HR_UPLOADS[0].export_date,
  first_export_date: HR_UPLOADS[1].export_date, match_basis: 'platform_id', accounts: [],
  person_id: null, person_ids: [], unmatched_ids: [], renewals: [], ...o });
const HR_PEOPLE = [
  hrPerson({ fleet_id: 'ecosine', employee_id: 'D101', name: drivers[0],
    accounts: [{ platform: 'uber', ext_id: 'drv-0', via: 'uber_id', fleet_id: 'ecosine', name: drivers[0], person_id: 401 },
      { platform: 'yango', ext_id: 'y-0', via: 'yango_id', fleet_id: 'ecosine', name: drivers[0], person_id: 401 }],
    person_id: 401, person_ids: [401], documents: hrDocs([900, 20, -5, null, 40]) }),
  hrPerson({ fleet_id: 'ecosine', employee_id: 'D102', name: drivers[1],
    accounts: [{ platform: 'uber', ext_id: 'drv-1', via: 'uber_id', fleet_id: 'ecosine', name: drivers[1], person_id: 402 }],
    person_id: 402, person_ids: [402], hr_compliance_status: 'Pending',
    documents: hrDocs([-30, 400, 70, 300, 500], HR_UPLOADS[1].export_date) }),
  hrPerson({ fleet_id: 'egari', employee_id: 'EG201', name: drivers[2],
    accounts: [{ platform: 'uber', ext_id: 'drv-2', via: 'uber_id', fleet_id: 'egari', name: drivers[2], person_id: 403 },
      { platform: 'bolt', ext_id: 'b0b0b0b0-0000-4000-8000-000000000201', via: 'bolt_id', fleet_id: 'egari', name: drivers[2], person_id: null }],
    person_id: 403, person_ids: [403], documents: hrDocs([1200, 800, 1500, 600, 700]),
    renewals: [{ document: 'licence', from: hrDay(-200), to: hrDay(1500), seen_in_export: HR_UPLOADS[0].export_date }] }),
  hrPerson({ fleet_id: 'ecosine', employee_id: 'EMP-1700000000004', name: drivers[3], match_basis: 'phone',
    accounts: [{ platform: 'hotel', ext_id: 'drv-3', via: 'phone', fleet_id: 'ecosine', name: drivers[3], person_id: 404 }],
    person_id: 404, person_ids: [404], documents: hrDocs([600, 35, 600, 35, null]) }),
  hrPerson({ fleet_id: 'ecosine', employee_id: 'D105', name: 'Testperson Unmatched', match_basis: 'none',
    unmatched_ids: [
      { platform: 'bolt', ext_id: 'b0b0b0b0-0000-4000-8000-000000000105', column: 'bolt_id',
        reason: 'Bolt refuses Ecosine the driver list that carries it' },
      { platform: 'yay', ext_id: 'd0d0000000000000000000105', column: 'yay_id',
        reason: 'FleetMirror does not collect YAY' }],
    documents: hrDocs([300, 300, 300, null, 80]) }),
  hrPerson({ fleet_id: 'egari', employee_id: 'EG202', name: drivers[5],
    accounts: [{ platform: 'uber', ext_id: 'drv-5', via: 'uber_id', fleet_id: 'egari', name: drivers[5], person_id: 406 }],
    person_id: 406, person_ids: [406], documents: hrDocs([500, 500, 500, 500, 500]) }),
  hrPerson({ fleet_id: 'egari', employee_id: 'EG199', name: drivers[6], on_list: false,
    off_list_since: HR_UPLOADS[0].export_date, last_export_date: HR_UPLOADS[1].export_date,
    accounts: [{ platform: 'uber', ext_id: 'drv-6', via: 'uber_id', fleet_id: 'egari', name: drivers[6], person_id: 407 }],
    person_id: 407, person_ids: [407], documents: hrDocs([-12, 100, 100, 100, 100]) }),
];
const HR_LIVE = new Set(['expired', 'd30', 'd45', 'd90']);
const hrView = () => {
  const people = HR_PEOPLE.map((p) => ({ ...p,
    anything_expiring: Object.values(p.documents).some((d) => HR_LIVE.has(d.status)),
    soonest: Object.entries(p.documents).filter(([, d]) => d.days_left != null)
      .sort((a, b) => a[1].days_left - b[1].days_left).map(([document, d]) => ({ document,
        days_left: d.days_left, status: d.status }))[0] || null }));
  const on = people.filter((p) => p.on_list);
  const latest = HR_UPLOADS[0];
  return {
    latest: { upload_id: latest.id, export_date: latest.export_date, sha256: latest.sha256,
      rows_read: latest.rows_read, uploaded_by: latest.uploaded_by, uploaded_at: latest.uploaded_at },
    uploads: HR_UPLOADS, today: HR_TODAY(), people,
    totals: {
      on_list: on.length, off_list: people.length - on.length,
      by_fleet: { ecosine: on.filter((p) => p.fleet_id === 'ecosine').length,
        egari: on.filter((p) => p.fleet_id === 'egari').length },
      matched: { platform_id: on.filter((p) => p.match_basis === 'platform_id').length,
        phone: on.filter((p) => p.match_basis === 'phone').length,
        none: on.filter((p) => p.match_basis === 'none').length },
      anything_expiring: on.filter((p) => p.anything_expiring).length,
      expiring: Object.fromEntries(['passport', 'emirates_id', 'licence', 'visa', 'rta_permit'].map((k) => [k,
        Object.fromEntries(['expired', 'd30', 'd45', 'd90', 'ok', 'missing'].map((s) => [s,
          on.filter((p) => p.documents[k].status === s).length]))])),
    },
    absent_reason: null,
  };
};
app.get('/api/hr-roster', (_, r) => r.json(hrView()));
/* The two write routes, over the REAL parser: a wrong file is refused with
   the real reason, a right one gets a canned summary of its own rows. */
const hrBody = express.raw({ type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream'], limit: '4mb' });
const hrPreview = (req) => {
  const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const sha = createHash('sha256').update(bytes).digest('hex');
  const parsed = readRoster(bytes);
  const refusals = [...parsed.refusals];
  const fromName = exportDateFromName(req.query.filename);
  const exportDate = fromName || req.query.export_date || null;
  if (!exportDate) refusals.push('the filename does not carry the export date (HR names it active-drivers-YYYY-MM-DD.xlsx), so enter the day HR exported it');
  if (HR_UPLOADS.some((u) => u.sha256 === sha)) refusals.push('this exact file was already imported');
  const base = { sha256: sha, byte_len: bytes.length, filename: req.query.filename || null,
    export_date: exportDate, export_date_from: fromName ? 'filename' : exportDate ? 'entered' : null,
    needs_export_date: !exportDate, today: HR_TODAY(), rows_read: parsed.rows.length, duplicate_of: null };
  if (refusals.length) return { ok: false, ...base, refusals, written: false, note: 'Nothing was written.' };
  const fleets = {};
  for (const x of parsed.rows) fleets[x.fleet_id] = (fleets[x.fleet_id] || 0) + 1;
  const withId = parsed.rows.filter((x) => x.uber_id || x.bolt_id || x.yango_id).length;
  return { ok: true, ...base, refusals: [], written: false, fleet_split: fleets,
    match: { by_platform_id: withId, by_phone: 0, unmatched: parsed.rows.length - withId,
      fleet_disagreements: 0, ids_not_held: {},
      how: 'By a platform id HR typed first; by phone (last nine digits) only for a row none of whose ids is held; never by name.' },
    proposals: { pairs: 1, people: 1, new: 1, already_proposed: 0, already_decided: 0, already_one_person: 0,
      list: [{ fleet_id: 'ecosine', employee_id: 'D101', name: drivers[0],
        accounts: [{ platform: 'uber', ext_id: 'drv-0' }, { platform: 'yango', ext_id: 'y-0' }],
        alias: { platform: 'yango', ext_id: 'y-0' }, canonical: { platform: 'uber', ext_id: 'drv-0' }, status: 'new' }],
      note: 'Proposals go to the same-person queue under basis hr_roster. None is a merge.' },
    contradictions: HR_CONTRA,
    licence_vs_yango: { compared: 1, agree: 0, differ: 1, yango_older: 1, yango_later: 0,
      yango_older_by_over_a_year: 1, hr_valid_yango_expired: 1,
      rows: [{ fleet_id: 'ecosine', employee_id: 'D101', name: drivers[0], yango_ext_id: 'y-0',
        hr_expires: hrDay(1500), yango_expires: hrDay(-300), days_apart: 1800 }] },
    expiry: expirySummary(parsed.rows, HR_TODAY()),
    emirates_id_not_15_digits: parsed.notes.eid_not_15_digits || 0,
    against: { against: { upload_id: HR_UPLOADS[0].id, export_date: HR_UPLOADS[0].export_date },
      blanked: [], dropped: [], added: parsed.rows.length, note: null },
    latest_on_file: { upload_id: HR_UPLOADS[0].id, export_date: HR_UPLOADS[0].export_date },
    older_than_latest: exportDate < HR_UPLOADS[0].export_date,
    note: 'Nothing was written. Commit sends this same file again and writes exactly this.' };
};
app.post('/api/hr-roster/preview', hrBody, (req, r) => {
  const p = hrPreview(req);
  r.status(p.ok ? 200 : 400).json(p);
});
app.post('/api/hr-roster/commit', hrBody, (req, r) => {
  const p = hrPreview(req);
  if (!p.ok) return r.status(400).json({ ...p, note: 'Nothing was written.' });
  if (!String(req.query.by || '').trim()) {
    return r.status(400).json({ ok: false, written: false, refusals: ['say who is uploading this'] });
  }
  const id = Math.max(...HR_UPLOADS.map((u) => u.id)) + 1;
  HR_UPLOADS.unshift({ id, sha256: p.sha256, export_date: p.export_date, export_date_from: p.export_date_from,
    filename: p.filename, byte_len: p.byte_len, rows_read: p.rows_read,
    uploaded_by: String(req.query.by).trim(), uploaded_at: new Date().toISOString() });
  HR_UPLOADS.sort((a, b) => (a.export_date < b.export_date ? 1 : a.export_date > b.export_date ? -1 : b.id - a.id));
  return r.json({ ...p, ok: true, written: true, upload_id: id,
    wrote: { rows: p.rows_read, proposals: 1, proposals_new: 1 },
    note: `Written: upload ${id}, ${p.rows_read} rows, the HR export of ${p.export_date}. 1 new proposal on the same-person queue; nothing was merged.` });
});
const HR_CONTRA = [{ kind: 'link_to_refused_partner',
  employees: [{ fleet_id: 'ecosine', employee_id: 'D101', name: drivers[0] }],
  accounts: [{ platform: 'hotel', ext_id: 'drv-7' }, { platform: 'uber', ext_id: 'drv-3' }, { platform: 'uber', ext_id: 'drv-0' }],
  /* The link is one this mock's own queue holds, so Split and Keep have a
     pair to act on. */
  link: { source: 'link', alias_ext_id: 'drv-7', canonical_ext_id: 'drv-3', basis: 'similar_name',
    confirmed: true, confirmed_at: '2026-09-12T08:00:00.000Z', confirmed_by: null },
  touches_refused_pair: true, ruled_apart: null,
  refused_said: [{ employee: { fleet_id: 'ecosine', employee_id: 'D101', name: drivers[0] }, platform: 'uber',
    said: 'the two Uber accounts had 31 trips at the same time in two different cars' }],
  evidence: 'An existing confirmed (no reviewer recorded) “similar_name” link attaches drv-7 to drv-3. HR files drv-7 with Uber '
    + 'account drv-0 under Ecosine employee D101 — and drv-3 and drv-0 are a pair this product has '
    + 'ruled two people (simultaneous trips in two cars). Both cannot be right: either the link is '
    + 'wrong or HR’s row is.' }].map((c) => ({ ...c, ...plainContradiction(c) }));
const hrAgainst = (alias) => { const c = HR_CONTRA.find((x) => x.link?.alias_ext_id === alias); return c ? [`${c.title}.`, ...c.facts].join(' ') : null; };

app.get('/api/compliance/vehicles', (_, r) => {
  const rows = [
  mkDoc('L40924','Tesla','Model Y',5,'Ahmed Tarig Mohamed'), mkDoc('L37810','Tesla','Model Y',5,'Aliyan Khalil'),
  mkDoc('L20048','Tesla','Model Y',5,'Najeeb Ullah Khan'), mkDoc('L41452','BYD','Han EV',5,'Asad Khan Khan'),
  mkDoc('L40959','BYD','Han EV',5,null), mkDoc('L39421','Tesla','Model Y',13,'Roy Ocdol'),
  mkDoc('L40547','Tesla','Model Y',13,null), mkDoc('L44259','Lexus','ES 300h',33,'Muhammad Khalid Gul'),
  /* The two cars the vehicle directory calls due (doc_days_left 5 and -12), so
     the count and the list on #vehicles are of the same cars. */
  mkDoc(plates[0],'Tesla','Model Y',5,drivers[0]), mkDoc(plates[1],'BYD','Han EV',-12,drivers[1]),
];
  // Totals come from the database in production, not from the list —
  // the page's legal claims must not be a filter over a capped array.
  const dl = (x) => Number(x.days_left);
  r.json({ rows,
    totals: { total: rows.length + 40, vehicles: 96, doc_types: 1,
      expired: rows.filter((x) => dl(x) < 0).length,
      within_7: rows.filter((x) => dl(x) >= 0 && dl(x) <= 7).length,
      within_45: rows.filter((x) => dl(x) > 7 && dl(x) <= 45).length },
    doc_types: [{ doc_type: 'registration', n: rows.length + 40 }],
    // Which fleet was asked for. Both chips reached this page and neither
    // narrowed it, so a two-fleet operator read one list under either heading.
    fleet: null,
    shown: rows.length, truncated: true });
});
/* THE ROSTER'S PLATFORM ACCOUNTS — one entry per driver_compliance record.
   ─────────────────────────────────────────────────────────────────────────
   Lifted out of the route body so the PERSON rows below can be built from the
   very same objects. /api/compliance/drivers returns both populations now —
   `drivers` is accounts, `people` is humans — and a fixture that wrote the two
   out by hand would be free to disagree with itself about which record belongs
   to whom, which is precisely the class of defect the endpoint was changed to
   fix. Here the accounts ARE the accounts inside the people. */
const COMPLIANCE_ACCOUNTS = [
  // Six rows carrying the identical placeholder the source writes when the
  // field was never filled in, plus two real dates.
  ...Array.from({ length: 6 }, (_, i) => ({ platform: 'hotel', driver_ext_id: `d${10 + i}`,
    full_name: drivers[i], phone: '+9715000000', licence_no: '123456', fleet_id: 'ecosine',
    /* The number is a default too, and on production every one of the 94
       licence numbers on this roster is this identical string. The date was
       marked and the number was printed as though somebody could check it. */
    licence_no_placeholder: true,
    /* Contact details, which only the Uber supplier portal and the hotel
       channel carry. Two of the six have no picture and one no email, so the
       absent case renders as well as the present one. */
    email: i === 4 ? null : `${String(drivers[i]).toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`,
    picture_url: i > 3 ? null : `https://d1w2poirtb3as9.cloudfront.net/mock-${i}.jpg`,
    /* The one government identity number this fleet holds. Only the hotel
       channel reports it, so the bolt row below has none and one hotel row
       is left blank too — a channel that answers for most of its people can
       still miss one, and the column must render both. */
    emirates_id: i === 3 ? null : `784-198${i}-${1000000 + i * 137}-${i % 10}`,
    licence_expires: '2026-01-01', days_left: -232, state: 'active',
    /* Not expired — never entered. The directory counted all 77 of these into
       "77 with an expired licence" and painted red pills, while this endpoint
       reported expired: 0 about the same people. */
    licence_placeholder: true,
    suspension_reason: null, rating: 4.8 - i * 0.05,
    /* Whether the expiry matters. Three shapes, because the column renders
       three: somebody who drove this week, somebody idle for months, and
       somebody who has never driven at all. The middle one is matched by
       NAME rather than by platform id, which is how most of these rows
       resolve on production. */
    last_ever: i === 5 ? null : new Date(Date.now() - (i === 0 ? 2 : 40 + i * 30) * 864e5).toISOString(),
    lifetime_trips: i === 5 ? 0 : 1400 - i * 120,
    days_since_last_trip: i === 5 ? null : (i === 0 ? 2 : 40 + i * 30),
    activity_by_name: i === 1 || i === 2,
    /* WHICH documents this row's record holds — never what they are. The
       real endpoint counts this before redaction drops the values, so the
       page can print "withheld" only about a document that exists; without
       it the roster said "withheld" in every cell, including for the people
       no channel has ever filed a number for. One of these six has no
       Emirates ID, so both branches render. */
    identity_held: i === 3 ? ['licence_no'] : ['licence_no', 'emirates_id'],
    // A licence expiring is a CAR that stops earning. The row names it.
    vehicle: { plate: plates[i % plates.length], day: '2026-08-21' } })),
  { platform: 'bolt', driver_ext_id: 'd2', full_name: 'Abdelmohsen Said', phone: '+9715000001',
    email: null, picture_url: null,
    /* Bolt files no compliance record at all upstream, so this is null and
       the dash must read as a fact about the channel. */
    emirates_id: null,
    /* Bolt files no identity number, so this row holds only the licence. */
    identity_held: ['licence_no'],
    licence_no: 'AE1802580', licence_no_placeholder: false,
    licence_expires: '2026-09-20', days_left: 30, state: 'suspended',
    fleet_id: 'egari', licence_placeholder: false,
    suspension_reason: 'documents under review', rating: 4.71,
    vehicle: { plate: plates[2], day: '2026-08-19' } },
  { platform: 'hotel', driver_ext_id: 'd3', full_name: 'Aliyan Khalil', phone: null,
    email: null, picture_url: null,
    emirates_id: '784-1990-7766554-2',
    licence_no: 'AE9911', licence_no_placeholder: false,
    licence_expires: '2026-08-01', days_left: -20, state: 'active',
    fleet_id: 'ecosine', licence_placeholder: false,
    suspension_reason: null, rating: null,
    // Nobody has held this person's car in the window we have custody for.
    vehicle: null },
];
/* ── and the same records grouped into PEOPLE ───────────────────────────
   Measured on production 2026-09-21: 810 platform accounts belong to ~349
   people, and this endpoint was answering 437 rows under a banner reading
   "140 drivers cannot legally work". The page counts people now, so the
   fixture has to carry them — and has to carry the cases the page renders
   differently, which a roster of one-account people would not:

     · six people whose only record carries the source's default date, so the
       person is "cannot be checked" and NOT expired — the distinction the
       whole page rests on;
     · one person holding TWO records, filed under different names on
       different channels, which is the normal shape of a merge here; and
     · that person's two records DISAGREEING about the licence number and the
       expiry date, which is either a filing error or evidence the merge is
       wrong. The real route compares those values server-side and reports
       only that they differ, so the fixture carries no values either. */
const acct = (id) => COMPLIANCE_ACCOUNTS.find((a) => a.driver_ext_id === id);
const soloPerson = (id, personId) => {
  const a = acct(id);
  return {
    person_id: personId, name: a.full_name, driver_ext_id: a.driver_ext_id,
    platform: a.platform, person_placed: true,
    accounts: [a], account_count: 1, platforms: [a.platform], fleets: [a.fleet_id],
    phone: a.phone, email: a.email, picture_url: a.picture_url,
    /* A placeholder date is not an expiry, so the person it belongs to is
       unanswerable rather than 232 days lapsed. The reason is the true one and
       the page prints it on the row. */
    licence_status: a.licence_placeholder ? 'unknown' : (a.days_left < 0 ? 'expired'
      : a.days_left <= 45 ? 'expiring' : 'valid'),
    days_left: a.licence_placeholder ? null : a.days_left,
    licence_expires: a.licence_placeholder ? null : String(a.licence_expires).slice(0, 10),
    soonest_account: a.licence_placeholder ? null
      : { platform: a.platform, driver_ext_id: a.driver_ext_id },
    licence_unknown_reason: a.licence_placeholder
      ? 'every licence date on this person\u2019s records is the value this source writes when '
        + 'the field was never filled in, so none of them is an expiry'
      : null,
    placeholder_accounts: a.licence_placeholder ? 1 : 0,
    no_date_accounts: a.licence_expires == null ? 1 : 0,
    dated_accounts: a.licence_placeholder || a.licence_expires == null ? 0 : 1,
    conflicts: [], conflict_fields: [],
    vehicle: a.vehicle, state: a.state, suspension_reason: a.suspension_reason,
    last_ever: a.last_ever, lifetime_trips: a.lifetime_trips,
    days_since_last_trip: a.days_since_last_trip, activity_by_name: a.activity_by_name,
    /* HR's half: where the date came from, the platform's own date kept, and
       HR's record of the person. None on most rows — HR attaches below. */
    licence_source: a.licence_placeholder ? null : 'platform',
    platform_licence_expires: a.licence_placeholder ? null : String(a.licence_expires).slice(0, 10),
    platform_days_left: a.licence_placeholder ? null : a.days_left,
    licence_disagreement: null, hr: null, hr_only: false,
  };
};
/* HR's record on a compliance person: the fixture's HR documents, and HR's
   licence date LEADING — the operator's rule — with the platform's kept. */
const withHr = (p, hrP) => {
  const lic = hrP.documents.licence;
  const plat = p.platform_licence_expires;
  return { ...p,
    licence_status: lic.days_left < 0 ? 'expired' : lic.days_left <= 45 ? 'expiring' : 'valid',
    days_left: lic.days_left, licence_expires: lic.expires, licence_source: 'hr',
    licence_unknown_reason: null,
    licence_disagreement: plat && plat !== lic.expires
      ? { hr_expires: lic.expires, platform_expires: plat, platform: p.soonest_account?.platform || p.platform,
        driver_ext_id: p.soonest_account?.driver_ext_id || p.driver_ext_id,
        days_apart: lic.days_left - (p.platform_days_left ?? 0) } : null,
    hr: { fleet_id: hrP.fleet_id, employee_id: hrP.employee_id, name: hrP.name,
      hr_compliance_status: hrP.hr_compliance_status, export_date: HR_UPLOADS[0].export_date,
      documents: hrP.documents, employees: 1 } };
};
const COMPLIANCE_PEOPLE = [
  /* The person whose two records disagree. d3 expired twenty days ago and d2
     has thirty days left, so the PERSON row is headed by d3 — one lapsed
     licence stands a person down whichever record carries it. The two records
     are filed under different names on different channels, which is what a
     real merge on this fleet looks like. */
  {
    person_id: 41, name: 'Abdelmohsen Said', driver_ext_id: 'd2', platform: 'bolt',
    person_placed: true,
    accounts: [acct('d2'), acct('d3')], account_count: 2, platforms: ['bolt', 'hotel'],
    fleets: ['ecosine', 'egari'],
    phone: acct('d2').phone, email: acct('d2').email, picture_url: null,
    licence_status: 'expired', days_left: -20, licence_expires: '2026-08-01',
    soonest_account: { platform: 'hotel', driver_ext_id: 'd3' },
    licence_unknown_reason: null,
    placeholder_accounts: 0, no_date_accounts: 0, dated_accounts: 2,
    /* NAMED, NEVER QUOTED. The real route compares the withheld values on the
       server and emits the count of distinct ones and which records carry
       them; the numbers themselves never leave, for an administrator either. */
    conflicts: [
      { field: 'licence_no', distinct: 2, not_compared: 0,
        accounts: [{ platform: 'bolt', driver_ext_id: 'd2' },
          { platform: 'hotel', driver_ext_id: 'd3' }] },
      { field: 'licence_expires', distinct: 2, not_compared: 0,
        accounts: [{ platform: 'bolt', driver_ext_id: 'd2' },
          { platform: 'hotel', driver_ext_id: 'd3' }] },
    ],
    conflict_fields: ['licence_no', 'licence_expires'],
    vehicle: acct('d2').vehicle, state: 'suspended',
    suspension_reason: 'documents under review',
    last_ever: null, lifetime_trips: null, days_since_last_trip: null, activity_by_name: false,
    licence_source: 'platform', platform_licence_expires: '2026-08-01', platform_days_left: -20,
    licence_disagreement: null, hr: null, hr_only: false,
  },
  /* HR leads here and still says expired — on a different day from the
     platform, which is the disagreement pill's case. */
  ...Array.from({ length: 6 }, (_, i) => (i === 0
    ? withHr(soloPerson(`d${10 + i}`, 50 + i), HR_PEOPLE[1])
    : soloPerson(`d${10 + i}`, 50 + i))),
  /* On HR's list with no platform account matched: a PERSON with no
     account, not an unplaced account. */
  { ...withHr({ person_id: null, name: HR_PEOPLE[4].name, driver_ext_id: null, platform: null,
    person_placed: false, accounts: [], account_count: 0, platforms: [], fleets: [],
    phone: null, email: null, picture_url: null, soonest_account: null,
    placeholder_accounts: 0, no_date_accounts: 0, dated_accounts: 0, conflicts: [], conflict_fields: [],
    vehicle: null, state: null, suspension_reason: null, last_ever: null, lifetime_trips: null,
    days_since_last_trip: null, activity_by_name: false, platform_licence_expires: null,
    platform_days_left: null, licence_unknown_reason: null }, HR_PEOPLE[4]), hr_only: true },
];
COMPLIANCE_PEOPLE[0] = withHr(COMPLIANCE_PEOPLE[0], { ...HR_PEOPLE[0],
  documents: { ...HR_PEOPLE[0].documents } });
app.get('/api/compliance/drivers', (_, r) => r.json({
  /* RECORDS. Deliberately NOT equal to the person counts below: three expired
     licence RECORDS over two people is the whole shape of the defect this
     endpoint was changed for, and a fixture where the two numbers happen to
     match would let a page that had gone back to counting rows render
     correctly against it. */
  totals: { total: 148, with_date: 96, expired: 3, within_45: 5, no_date_at_all: 52,
    with_emirates_id: 6, with_number: 8, placeholder_numbers: 6, real_numbers: 2 },
  /* Empty ON PURPOSE, and the rows below therefore keep their numbers. The
     mock is what the browser smoke test renders, and the interesting cases in
     these columns — a real Emirates ID, a channel that files none, the shared
     "123456" default — only exist in the ADMIN shape. Serving the anonymous
     shape here would blank both columns for all eight rows and take three
     rendering states out of the smoke run to exercise a fourth. The withheld
     state is asserted directly instead, in test/server_redaction.test.mjs
     against the real route, where it can be checked with and without a token.
     What matters for the shape check is that the keys exist and that the pair
     is CONSISTENT: nothing withheld, so the numbers are present. */
  identity_withheld: [],
  identity_withheld_reason: null,
  shown: 8, truncated: false,
  drivers: COMPLIANCE_ACCOUNTS,
  /* ONE ROW PER HUMAN, each carrying its records’ documents within it. */
  people: COMPLIANCE_PEOPLE.map((p) => ({ ...p, papers: driverPapers(p) })),
  /* Where the drivers' papers stand, by the server's own counting. */
  papers_by_kind: countPapers(COMPLIANCE_PEOPLE.map((p) => ({ papers: driverPapers(p) }))), papers_warn_days: DRIVER_WARN_DAYS,
  /* Counted over the whole roster, not over the seven rows above — the same
     relationship `totals` has to `drivers`, and the page says so under the table. */
  people_totals: { total: 129, placed: 129, unplaced_accounts: 0,
    expired: 2, expiring_45: 5, valid: 70, unknown: 52,
    placeholder_only: 6, no_date_at_all: 46,
    with_conflicts: 3, multi_account: 14, accounts: 148,
    hr_matched: 3, hr_only: 1, licence_from_hr: 3, licence_typed: 0, licence_disagreements: 1 },
  person_basis: 'spine',
  person_basis_note: 'One row per person, from the reviewed person spine — the same table the '
    + 'driver directory, the money ledger and every other surface in this product count.',
  hr_roster: { export_date: HR_UPLOADS[0].export_date, upload_id: HR_UPLOADS[0].id,
    on_list: 6, attached: 3, hr_only: 1 },
  hr_absent_reason: null,
  licence_precedence: 'Where HR’s roster carries a licence expiry for a person, that date is the '
    + 'one this page counts. A platform’s date that differs is kept beside it and reported as a '
    + 'disagreement, never dropped.',
  /* The spine’s own totals, measured on production 2026-09-21. The roster is
     smaller than the fleet: not every account has a compliance record. */
  spine_counts: { people: 349, accounts: 810 },
  counts: { people: 129, accounts_on_this_roster: 148, accounts_on_the_spine: 810,
    note: 'people counts human beings from the reviewed person spine; '
      + 'accounts_on_this_roster counts driver_compliance records, which is what this page '
      + 'used to report as a driver count.' },
  fleet: null, placeholder_date: '2026-01-01', placeholder_rows: 6, rows_with_a_date: 8,
  placeholder_licence_no: '123456', placeholder_number_rows: 6, distinct_licence_numbers: 3,
  licence_no_caveat: 'Every one of the 6 licence numbers on this roster is the identical string '
    + '"123456" — 3 distinct values across all of them. It is what this source writes when the '
    + 'field was never filled in, so no row here carries a licence number anybody could check.',
  emirates_id_by_platform: [{ platform: 'hotel', n: 6, of_n: 7 },
    { platform: 'bolt', n: 0, of_n: 1 }],
  emirates_id_caveat: '6 of 148 people carry an Emirates ID. Every one of them comes from the '
    + 'hotel channel, which is the only one that reports one. Uber names the field absent on every '
    + 'type it exposes, and Bolt and Yango file no compliance record at all, so a blank here is '
    + 'about which channel onboarded the person, not about their documents.',
  caveat: '6 of 8 licence dates are the identical value 2026-01-01, which is what this source writes '
    + 'when the field was never filled in. They are a data-quality problem, not expired licences, and '
    + 'are counted separately below rather than as people who must stand down.',
}));


/* ── per-driver detail fixtures ───────────────────────────────────────────
   Shapes mirror api/driver_routes.js exactly so the pages can be reviewed
   without a database behind them. */
const DAYS = 30;
/* Dubai's day, like every page that reads it: in UTC the practice data ran a
   day behind the pages from midnight to 04:00 (seen 2026-12-26 at 00:05). */
const dayISO = (back) => new Date(Date.now() + 4 * 3600e3 - back * 864e5).toISOString().slice(0, 10);
/* The Dubai calendar day of an instant. trip_norm.local_day is
   (requested_at AT TIME ZONE 'Asia/Dubai')::date and the real route sends it
   through to_char, so the mock has to agree on both the zone and the shape:
   toISOString() here would put every trip between 20:00 and midnight Dubai on
   the previous date, which is the exact off-by-one the day keys exist to
   avoid. en-CA is the locale that formats as YYYY-MM-DD. */
const dubaiDayOf = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
/* The wall clock a Dubai operator reads, from the same instant the fixture
   reports in UTC beside it. The status fixture used to hard-code '06:1N' next
   to an online_since of "now minus two hours", so at any hour but 08:10 Dubai
   the two fields contradicted each other — and the smoke test that reads the
   strip would have certified a local-time conversion that was never done. */
const dubaiClockOf = (d) => d.toLocaleTimeString('en-GB',
  { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false });
const driverIds = drivers.map((_, i) => `drv-${i}`);
const idIndex = (id) => Math.max(0, driverIds.indexOf(id));

/* ── THE PERSON SPINE, AS A FIXTURE ──────────────────────────────────────
   src/persons.js materialises one `driver` row per human and one
   `driver_platform_id` row per account they hold, and api/person_map.js reads
   it. /api/driver/profile answers by PERSON id as well as by account id, and
   #driver/p401 is the address the product now hands a reader.

   Three states are reachable from here on purpose, because the page renders a
   different sentence for each and a fixture that only carried the happy one
   would let two of the three rot:

     drv-0 … drv-7   placed, and drv-0/3/6 hold a second account on Yango, so
                     the header has more than one account to list with the
                     platform each is on.
     drv-idle        placed, and the account is the only one the person holds.
     drv-new         NOT placed. The spine joins accounts from reviewed
                     decisions only, so an account nobody has reviewed keeps
                     its provider address — and the card has to say so rather
                     than leaving the line blank. */
const PERSON_OF = new Map(driverIds.map((id, i) => [id, 401 + i]));
PERSON_OF.set('drv-idle', 409);
const EXT_OF_PERSON = new Map([...PERSON_OF].map(([ext, pid]) => [pid, ext]));
/* Every account one person holds, with the platform each is on and the basis
   that joined it — the four fields api/person_map.js puts on `accounts`. */
const personAccountsOf = (ext) => {
  const i = idIndex(ext);
  const first = { platform: 'uber', ext_id: ext, basis: 'account', display_name: drivers[i] };
  return driverIds.includes(ext) && i % 3 === 0
    ? [first, { platform: 'yango', ext_id: `y-${i}`, basis: 'link:shared_phone',
      display_name: drivers[i] }]
    : [first];
};
/* The words the real route uses for an account the register has not placed.
   Kept verbatim rather than paraphrased: test/person_address.test.mjs reads
   the rendered page for the distinction between "not reviewed yet" and "could
   not be read", and a fixture that invented a milder sentence would certify a
   page that never says which state it is in. */
const NOT_PLACED = 'The person register has not placed this account on anybody yet. Accounts are '
  + 'joined to a person from reviewed decisions only — a name that looks like another '
  + 'name joins nothing — so an account nobody has reviewed keeps its provider '
  + 'address. Everything below is this account and whatever the name fold already '
  + 'joins to it, which is what this page has always shown.';

/* One answer per driver for the life of the server: kpis, the days and the
   standing are read by eight tabs, and a fresh throw of the dice per request
   showed 258 trips on one tab and 254 on the next. */
const dailyMade = new Map();
const dailyFor = (id) => {
  const seed = idIndex(id);
  if (!dailyMade.has(seed)) dailyMade.set(seed, makeDaily(seed));
  return dailyMade.get(seed);
};
/* The days of the dates asked for, as the real routes answer. Dates that hold
   none of the practice days (a test asking for a month long gone) get them all,
   because this server has no other past. */
const dailyIn = (req) => {
  const all = dailyFor(req.query.id), f = req.query.from || '', t = req.query.to || '9999', d = all.filter((x) => x.day >= f && x.day <= t);
  return d.length ? d : all;
};
const makeDaily = (seed) => {
  const out = [];
  for (let b = DAYS; b >= 0; b--) {
    if ((b + seed) % 7 === 0) continue;                 // a rest day
    const trips = 6 + Math.round(rnd(0, 9));
    const first = 6.5 + (seed % 3) + rnd(-0.6, 0.9);
    const km = trips * rnd(7, 16);
    const online = +rnd(8, 12).toFixed(2), onTrip = +rnd(4, 8).toFixed(2), span = +rnd(8, 12).toFixed(2);
    out.push({
      day: dayISO(b), trips, completed: trips - (b % 5 === 0 ? 1 : 0),
      cancelled: b % 5 === 0 ? 1 : 0,
      // The denominator the day's completion rate is over — the trips whose
      // platform reported an outcome at all, which excludes telematics rows.
      outcome_n: trips,
      km: +km.toFixed(1), revenue: +(km * rnd(2.1, 3.4)).toFixed(2),
      first_trip_at: `${dayISO(b)}T0${Math.floor(first)}:00:00Z`,
      last_trip_at: `${dayISO(b)}T18:00:00Z`,
      first_hour: +first.toFixed(2), last_hour: +(first + span).toFixed(2), span_h: span,
      last_end_hour: +(first + span + 0.4).toFixed(2), first_to_last_h: +(span + 0.4).toFixed(2), plates: plates[seed % plates.length],
      platforms: 'uber', hours_online: online,
      /* The basis, because the endpoint reports one per day: the platform's own
         daily figure where a channel files one, and the availability feed's
         ONLINE spans where it does not. On this fleet it is availability for
         every day, so the fixture makes that the common case and keeps one
         platform day so a page cannot assume a single basis. */
      hours_online_basis: b % 11 === 0 ? 'platform' : 'availability',
      hours_on_job: onTrip,
      hours_idle_online: +(online - onTrip).toFixed(2),
      platform_earnings: b % 11 === 0 ? +rnd(250, 620).toFixed(2) : null,
      /* What the day was worth from whichever feed measured it, and what that
         feed was. Fares are null on an Uber day — the export carries no fare
         column — so a fixture whose money came only from `revenue` would let a
         page that shows fares alone still look populated. */
      money: +(km * rnd(2.4, 3.9)).toFixed(2),
      money_source: b % 4 === 0 ? 'mixed' : 'statement',
      /* The window that money was measured over. Uber files this fleet weekly,
         so most of these are a seventh of a week rather than a day somebody
         measured — a fixture where every day looked measured would let a page
         that states an allocation as a fact still look right. */
      money_period_days: b % 4 === 0 ? 1 : 7,
      /* The parts of that money, on the row that carries it. The statement and
         the cash inside it are filed weekly and shared across the week, which
         is why consecutive days repeat here as they do on production — a
         fixture with a fresh figure every day would hide the very allocation
         the captions exist to disclose. payout is deliberately NOT equal to
         money minus cash: it is driver_payout_day, the platform's reported
         earnings for a period divided across its days, and nothing on the page
         may treat it as the bank side. */
      stmt_gross: +(km * rnd(3.1, 4.4)).toFixed(2),
      stmt_fees: +(km * rnd(0.6, 0.9)).toFixed(2),
      stmt_net: b % 4 === 0 ? null : +(km * rnd(2.2, 3.4)).toFixed(2),
      cash: b % 4 === 0 ? null : +(km * rnd(0.3, 0.7)).toFixed(2),
      payout: +(km * rnd(2.0, 3.6)).toFixed(2),
      payout_cash: b % 3 === 0 ? null : 4,
      temp_max: +rnd(33, 44).toFixed(1), precipitation: 0, is_ramadan: false,
    });
  }
  return out;
};

/* The performer pages. Shapes chosen to exercise what the real data does:
   most bookings carry an end time and some do not, one channel prices its
   trips and the other pays a statement, and the Uber status rows exist for
   one org only — so the "no status for this person" branch is reachable. */
/* Three weeks, not one, and one of them far enough back that a picker which
   silently pins itself to the newest is visible as a bug rather than as a
   coincidence. `first_booking` is what the control quotes as its reach. */
app.get('/api/performer/weeks', (_, r) => r.json({
  weeks: [{ week: '2026-08-17', to: '2026-08-23' }, { week: '2026-08-10', to: '2026-08-16' },
    { week: '2025-11-03', to: '2025-11-09' }],
  total: 3,
  latest_complete: '2026-08-17',
  first_booking: '2025-11-03',
  last_booking: '2026-08-23',
}));
app.get('/api/performer', (req, r) => {
  const solo = String(req.query.id || '').endsWith('9');
  /* The week the caller asked for, echoed. The mock answered for one fixed
     week whatever it was handed, so a page that dropped the week on the way to
     the endpoint looked identical to one that carried it. */
  const wk = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.week || ''))
    ? String(req.query.week) : '2026-08-17';
  const end = new Date(new Date(`${wk}T12:00:00Z`).getTime() + 6 * 864e5).toISOString().slice(0, 10);
  return r.json({
    week: [wk, end],
    driver_ext_id: String(req.query.id || 'drv-0'),
    name: solo ? 'Roy Vellespen Ocdol' : 'Ahmed Tarig Mohamed',
    /* Days OF THE ASKED-FOR WEEK. They were five fixed dates in August, so a
       November week came back headed November and filled with August. */
    days: [0, 1, 2, 3, 4].map((i) => {
      const day = new Date(new Date(`${wk}T12:00:00Z`).getTime() + i * 864e5)
        .toISOString().slice(0, 10);
      return {
      day, bookings: 12 - i, completed: 11 - i, cancelled: i % 2,
      km: 140 - i * 9, fares: i === 0 ? 320 : null,
      first_trip: `${day}T04:${10 + i}:00.000Z`,
      last_trip: `${day}T16:${20 + i}:00.000Z`,
      plates: ['L44251'], platforms: ['uber'],
      on_trip_min: 300 - i * 20, elapsed_min: 720,
      /* The gaps between bookings. Day 3 deliberately reports none — a day
         with one booking has no gap to measure — and day 1 reports an
         overlap, because on this fleet a next request often precedes the
         previous dropoff and the waiting column must not go negative. */
      wait_min: i === 3 ? null : 300 + i * 15,
      longest_wait_min: i === 3 ? null : 90 + i * 10,
      median_wait_min: i === 3 ? null : 18 + i,
      gaps: i === 3 ? 0 : 11 - i, overlaps: i === 1 ? 2 : 0,
    }; }),
    areas: [{ area: 'Business Bay', picked_up: 22, stayed: 6 },
      { area: 'Downtown Dubai', picked_up: 14, stayed: 3 },
      { area: '(unrecorded)', picked_up: 2, stayed: 0 }],
    platform_status: solo ? [] : [
      { day: '2026-08-18', status: 'ONTRIP', n: 9, first_seen: '2026-08-18T08:40:00.000Z', last_seen: '2026-08-18T15:10:00.000Z' },
      { day: '2026-08-18', status: 'ONLINE', n: 14, first_seen: '2026-08-18T08:05:00.000Z', last_seen: '2026-08-18T16:02:00.000Z' },
    ],
    platforms: [{ platform: 'uber', bookings: 48, km: 600, fares: null, priced: 0 },
      { platform: 'hotel', bookings: 6, km: 90, fares: 1320, priced: 6 }],
    payouts: [{ platform: 'uber', driver_ext_id: 'drv-0', payout: 1840.25, payout_days: 7,
      period_start: '2026-08-17', period_end: '2026-08-23' }],
    on_trip_min: 1240, timed_bookings: 50, bookings: 54, duration_coverage_pct: 93,
    wait_min: 1290, overlaps: 2,
    note: '4 of 54 bookings carry no end time, so on-trip minutes are measured over the rest.',
  });
});

/* Two days beside each other. The fixture is built so the page's awkward
   branches are all reachable: one driver worked the earlier day and has not
   appeared on the later one, one is new on the later day, one channel reports
   a fare and the other reports none, and the cut is partial so the
   "still running" caption and the whole-day footnote both render. */
app.get('/api/compare', (req, r) => {
  const a = /^\d{4}-\d{2}-\d{2}$/.test(req.query.a || '') ? req.query.a : '2026-08-25';
  const b = /^\d{4}-\d{2}-\d{2}$/.test(req.query.b || '') ? req.query.b : '2026-08-24';
  const full = String(req.query.cut || '') === 'full';
  const cut = full ? 1440 : 795;
  const at = (day, h, m) => `${day}T${String(h - 4).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;
  const side = (day, n, k) => ({
    bookings: n, completed: n - 1, cancelled: 1, km: k, fares: n > 6 ? 210 : null,
    first_trip: at(day, 6, 12), last_trip: at(day, 12, 40),
    on_trip_min: n * 21, wait_min: n * 12, longest_wait_min: 55, overlaps: n > 8 ? 1 : 0,
    platforms: ['uber'], plates: ['L44251'],
  });
  const person = (i, name, onA, onB) => ({
    pk: `drv-${i}`, driver_ext_id: `drv-${i}`, driver_name: name, fleet_id: 'ecosine',
    a: onA ? side(a, 11 - i, 120 - i * 8) : { bookings: 0, completed: 0, cancelled: 0, km: null,
      fares: null, first_trip: null, last_trip: null, on_trip_min: null, wait_min: null,
      longest_wait_min: null, overlaps: 0, platforms: [], plates: [] },
    b: onB ? side(b, 8 - i, 96 - i * 6) : { bookings: 0, completed: 0, cancelled: 0, km: null,
      fares: null, first_trip: null, last_trip: null, on_trip_min: null, wait_min: null,
      longest_wait_min: null, overlaps: 0, platforms: [], plates: [] },
    worked_a: onA, worked_b: onB,
    plates: ['L44251'], platforms: ['uber'],
    d_bookings: (onA ? 11 - i : 0) - (onB ? 8 - i : 0),
    d_km: 0, d_on_trip_min: 0, d_wait_min: 0,
  });
  const roster = [person(0, drivers[0], true, true), person(1, drivers[1], true, true),
    person(2, drivers[2], false, true), person(3, drivers[3], true, false)];
  return r.json({
    days: [a, b],
    is_today: { a: true, b: false },
    cut_minutes: cut, cut_label: full ? '24:00' : '13:15',
    cut_mode: full ? 'full' : 'now',
    cut_note: full ? 'Both days counted in full.'
      : 'Both days counted up to 13:15 Dubai, so a fall means less work done by the same hour '
        + '— not a day that has not finished yet.',
    totals: {
      a: { bookings: 34, completed: 31, cancelled: 3, telematics: 12, km: 410, fares: 640,
        priced: 4, drivers: 3, vehicles: 4, first_at: at(a, 5, 2), last_at: at(a, 13, 1),
        on_trip_min: 690, timed: 30 },
      b: { bookings: 41, completed: 38, cancelled: 3, telematics: 15, km: 505, fares: 820,
        priced: 6, drivers: 3, vehicles: 4, first_at: at(b, 4, 51), last_at: at(b, 13, 8),
        on_trip_min: 810, timed: 37 },
    },
    full_day: { a: { day: a, bookings: 34, km: 410, fares: 640, drivers: 3 },
      b: { day: b, bookings: 58, km: 720, fares: 1180, drivers: 4 } },
    /* People and money by hour (the operator, 2026-10-15). Today's last
       three hours before the cut carry Uber bookings not priced yet, so the
       estimate is drawn and named; the earlier day is settled. */
    hours: [...Array(24).keys()].map((h) => {
      const A = h < 13 ? (h % 5) + 1 : 0, B = (h % 6) + 1;
      const aFares = h < 10 ? A * 20 : 0, aEst = h >= 10 && h < 13 ? A * 55 : 0;
      return {
        hour: h, a: A, b: B,
        a_cancelled: h === 9 ? 1 : 0, b_cancelled: 0,
        a_drivers: Math.min(A, 3), b_drivers: Math.min(B, 4),
        a_revenue: aFares + aEst, b_revenue: B * 45,
        a_fares: aFares, b_fares: B * 45, a_estimated: aEst, b_estimated: 0,
        a_unvalued: 0, b_unvalued: 0,
        past_cut: h * 60 >= cut };
    }),
    revenue_basis: {
      a: { on_record: 430, estimated: 330, revenue: 760, on_record_by_cut: 430, estimated_by_cut: 330,
        revenue_by_cut: 760, parts: [{ platform: 'uber', bookings: 6, pending: 6, waiting: 6, per_booking: 55, days: 14, value: 330 }],
        unvalued_bookings: null, unvalued_platforms: [], lookback_days: 14 },
      b: { on_record: 3960, estimated: null, revenue: 3960, on_record_by_cut: 2160, estimated_by_cut: null,
        revenue_by_cut: 2160, parts: [], unvalued_bookings: null, unvalued_platforms: [], lookback_days: 14 },
      method: 'Fares on record, plus an estimate for bookings not priced yet.',
    },
    /* Uber prices nothing and is paid; the hotel channel prices everything and
       has no statement; and one day of the Uber row falls outside the payout
       horizon, so its money comes from the operator's ledger instead. All
       three branches of the Paid column are reachable from here. */
    platforms: [
      { platform: 'uber',
        a: { n: 28, completed: 26, cancelled: 2, km: 340, fares: null, priced: 0, paid: 2140, statement_net: null },
        b: { n: 33, completed: 31, cancelled: 2, km: 400, fares: null, priced: 0, paid: null, statement_net: 2510 },
        d: -5 },
      { platform: 'hotel',
        a: { n: 6, completed: 5, cancelled: 1, km: 70, fares: 640, priced: 4, paid: null, statement_net: null },
        b: { n: 8, completed: 7, cancelled: 1, km: 105, fares: 820, priced: 6, paid: null, statement_net: null },
        d: -2 },
    ],
    drivers: roster,
    stopped: [{ driver_ext_id: 'drv-2', driver_name: drivers[2], bookings: 6, plates: ['L44251'] }],
    started: [{ driver_ext_id: 'drv-3', driver_name: drivers[3], bookings: 8, plates: ['L45235'] }],
    collectors: [
      { source: 'uber', last_run: new Date(Date.now() - 6e5).toISOString(),
        last_ok: new Date(Date.now() - 6e5).toISOString(), rows_24h: 412 },
      /* Deliberately stale, so the warning branch and the pill both render. */
      { source: 'bolt', last_run: new Date(Date.now() - 5 * 864e5).toISOString(),
        last_ok: null, rows_24h: 0 },
    ],
    fleet: req.query.fleet || null, platform: req.query.platform || null,
  });
});

/* The provenance record: one row per API surface, per channel, per kind.
   Deliberately shaped like production — a channel whose fares win and whose
   payout is therefore held out, a weekly payout beside a daily one, the park
   ledger nothing has ever counted, and an operator import. */
/* The fares are the practice Income Statement's own, so the audit trail foots
   here as it does on the real server; the feeds are the ones production has. */
app.get('/api/money/sources', (req, r) => {
  const today = dubaiDay(Date.now());
  const to = req.query.to || today, from = req.query.from || `${to.slice(0, 7)}-01`;
  const only = req.query.platform || null, fleet = req.query.fleet || null;
  const top = assembleWhere({ ...wmParts(from, to, today), fleet, platform: only }).top.by_platform;
  const paid = (p) => top.find((x) => x.platform === p)?.riders_paid || 0;
  const row = (source, platform, fleet_id, kind, amount, o = {}) => ({ source, platform, fleet_id, kind, rows_seen: 100, reported_days: o.rows_seen ?? 100, period_rows: 0, restated_rows: 0, categories: 0,
    amount: Math.round(amount * 100) / 100, restated_amount: null, amount_not_restated: Math.round(amount * 100) / 100, first_period: from, last_period: to, max_period_days: 1, drivers: 9,
    last_seen: new Date().toISOString(), ...o });
  const week = (rows_seen, o = {}) => ({ rows_seen, reported_days: 0, period_rows: rows_seen, max_period_days: 7, ...o });
  const rows = [
    row('uber_trips', 'uber', 'ecosine', 'fare', paid('uber') * 0.7, { rows_seen: 11240, drivers: 88 }),
    row('uber_trips', 'uber', 'egari', 'fare', paid('uber') * 0.3, { rows_seen: 4870, drivers: 31 }),
    /* The shape production actually has: a provider serving the same
       driver-week weekly AND daily, so most of what it returned restates days
       another figure already covers. */
    row('uber_graphql_breakdown', 'uber', 'ecosine', 'payout', 196178, { rows_seen: 412, reported_days: 96, period_rows: 316, restated_rows: 188, max_period_days: 7,
      restated_amount: 74738, amount_not_restated: 121440, drivers: 88 }),
    row('uber_components', 'uber', 'ecosine', 'component', 402113, week(1604, { categories: 9, drivers: 88 })),
    row('uber_rest_payments', 'uber', 'ecosine', 'component', 18842, week(204, { categories: 2, drivers: 62 })),
    row('hotel_trip_report', 'hotel', 'ecosine', 'fare', paid('hotel'), { rows_seen: 867, drivers: 21 }),
    row('bolt_order_history', 'bolt', 'egari', 'fare', paid('bolt'), { rows_seen: 402, drivers: 12 }),
    row('yango_orders', 'yango', 'ecosine', 'fare', paid('yango'), { rows_seen: 61, drivers: 4 }),
    row('yango_driver_summary', 'yango', 'ecosine', 'payout', 5612, week(6, { min_overlap_days: 2, drivers: 4 })),
    row('yango_park_ledger', 'yango', 'ecosine', 'ledger', 2260, { rows_seen: 143, categories: 5, drivers: 4 }),
    row('statement_import', 'uber', 'ecosine', 'statement', 41207, { rows_seen: 58, drivers: 31 }),
  ].filter((x) => (!only || x.platform === only) && (!fleet || x.fleet_id === fleet) && !(x.kind === 'fare' && !x.amount));
  const cat = (source, category, rows_seen, amount) => ({ source, platform: source.startsWith('yango') ? 'yango' : 'uber', category, rows_seen, amount });
  r.json({
  window: { from, to },
  rows,
  categories: [
    cat('uber_components', 'fare', 402, 184210.5), cat('uber_components', 'little_fare', 402, 179105.25), cat('uber_components', 'wait_time', 288, 3105.25), cat('uber_components', 'surge', 96, 2000),
    cat('uber_components', 'your_earnings', 402, 141902.1), cat('uber_components', 'service_fee', 402, -42110.4), cat('uber_components', 'tax_on_service_fee', 402, -2105.5),
    cat('uber_components', 'tip', 118, 1907.5), cat('uber_components', 'reimbursements_expenses', 396, 11290), cat('uber_components', 'refunds', 396, 11290), cat('uber_components', 'toll', 396, 11290),
    cat('uber_components', 'payouts', 210, -23711.75), cat('uber_components', 'cash_collected', 210, -23711.75),
    cat('uber_rest_payments', 'net_fare', 180, 18990.4), cat('uber_rest_payments', 'expenses', 24, -148.4),
    cat('yango_park_ledger', 'card', 61, 3164.8), cat('yango_park_ledger', 'cash_collected', 41, 1479), cat('yango_park_ledger', 'platform_ride_fee', 61, -1033.91),
    cat('yango_park_ledger', 'platform_mandatory_fee', 26, -130), cat('yango_park_ledger', 'card_toll_road', 29, 151.2), cat('yango_park_ledger', 'tip', 6, 16.75),
  ].filter((x) => !only || x.platform === only),
  note: 'Every figure here is a sum of amounts a provider itself sent, grouped by the API call '
    + 'that sent them. Nothing is allocated, spread or estimated: a weekly statement appears as '
    + 'one period row covering seven days, never as seven daily figures.',
  caveats: {
    restatements: 'A provider may report the same days more than once. `amount` is everything '
      + 'the call RETURNED and is not a total. Where `restated_rows` is zero the call reported '
      + 'each day once and its amount may be added.',
    categories: 'The categories are a TREE in the provider\'s own shape, so their sum is not a '
      + 'total of anything.',
  },
});
});

app.get('/api/drivers/directory', (_, r) => r.json([
  ...drivers.map((name, i) => ({
    driver_ext_id: `drv-${i}`, ids: [`drv-${i}`], driver_name: name,
    /* The spine's person the row folded on (loadDirectory, 2026-10-20), so the
       money workbook can attach its cash to exactly this row. */
    person_id: 100 + i,
    // The stored fold the directory groups on — the same key the overview counts.
    person_key: name.toLowerCase(), fleet_id: i % 3 ? 'ecosine' : 'egari',
    trips: 420 - i * 37, completed: 400 - i * 36, bookable: 420 - i * 37,
    days: 26 - i, km: 5400 - i * 380, revenue: i === 7 ? null : 14200 - i * 900, priced_trips: i === 7 ? 0 : 60 - i * 5,
    /* Most drivers have a payout and no fare — the production shape, where
       Uber is most of the work and publishes no fare per trip. Two of them
       carry a fare and no payout, and one carries neither, so the table's
       three distinct empty states are all reachable from the mock. */
    payout: i === 1 || i === 4 ? null : 11800 - i * 700,
    payout_days: i === 1 || i === 4 ? 0 : Math.max(1, 26 - i),
    /* The one column that answers for everybody: the statement's net where a
       channel filed one and its fares where it did not, resolved per platform.
       Its grain travels with it — most of this fleet's money is a weekly Uber
       statement divided across seven days, so a fixture where every row looked
       measured would let a page stating an allocation as a fact still pass. */
    money: i === 7 ? null : 12400 - i * 780,
    money_days: i === 7 ? 0 : Math.max(1, 26 - i),
    // The face on the directory card, absent on two rows.
    picture_url: i % 4 === 3 ? null : `https://d1w2poirtb3as9.cloudfront.net/mock-d${i}.jpg`,
    money_period_days: i % 5 === 0 ? 1 : i === 6 ? null : 7,
    money_source: i % 5 === 0 ? 'fares' : i === 2 ? 'mixed' : 'statement',
    last_trip: new Date(Date.now() - i * 36e5).toISOString(),
    last_ever: new Date(Date.now() - i * 36e5).toISOString(), lifetime_trips: 900 - i * 60,
    first_trip: dayISO(DAYS), completion_pct: 97 - i, platforms: i % 3 === 0 ? ['uber', 'yango'] : ['uber'], accounts_held: i % 3 === 0 ? ['uber', 'yango'] : ['uber'],
    // What the PROVIDER says about them, which is not the same as whether they
    // drove: somebody can be waitlisted and still have last month's trips.
    platform_state: i === 3 ? 'suspended' : 'active', can_earn: i !== 3,
    /* Not expired — never entered: the identical placeholder date this source
       writes for an unset field. The toolbar counted 77 of them as expired
       licences while /api/compliance/drivers reported expired: 0. */
    licence_placeholder: false,
    /* WHICH platform said it. 241 of the people in the live directory have
       never driven — the panel exists for them — and every column describing
       them was blank because the source platform was dropped on the way out. */
    compliance_platform: 'uber', state_platform: i % 3 === 0 ? 'yango' : 'uber',
    state_plate: plates[i % plates.length],
    plate: plates[i % plates.length], state: i === 3 ? 'suspended' : 'active',
    licence_source: i % 2 ? 'hr' : 'platform', licence_expires: '2026-11-30', licence_days_left: i === 1 ? -12 : 40 + i * 9, rating: 4.9 - i * 0.06,
    /* What the PLATFORM says about the person, from Uber's GetDriver. The
       column used to read driver_compliance.rating, which never carries one,
       so it was dashes on the whole roster. One driver is left unrated and one
       barred, so both empty states and the Barred column are reachable. */
    platform_rating: i === 6 ? null : +(4.97 - i * 0.07).toFixed(2),
    platform_lifetime_trips: i === 6 ? null : 9000 - i * 640,
    is_banned: i === 3 ? true : false,
    platform_compliance: i === 3 ? 'SUSPENDED' : 'ACTIVE',
    active_in_window: true, ever_driven: true,
    // The window measured these, so they are not history-derived.
    identity_from_history: false,
  })),
  /* The two rows the directory used to omit entirely: somebody who did not
     drive in this window, and somebody who has never driven. One of them has an
     expired licence, which is exactly who this page is opened to find. */
  { driver_ext_id: 'drv-idle', ids: ['drv-idle'], driver_name: 'Saeed Al Mansoori',
    fleet_id: 'ecosine', trips: 0, completed: 0, bookable: 0, days: 0, km: null, revenue: null,
    priced_trips: 0, last_trip: null, last_ever: dayISO(96), lifetime_trips: 311,
    /* Fleet, channels and vehicle from the WHOLE HISTORY, because this window
       holds no work for them — the case that used to print a name and three
       blanks for 244 of 361 people on production. The flag is what lets the
       page draw them quieter than a measured value. */
    first_trip: null, completion_pct: null, platforms: ['uber', 'yango'], accounts_held: ['uber', 'yango'],
    plate: plates[2], state: 'active', identity_from_history: true,
    licence_source: 'platform', licence_expires: '2026-06-01', licence_days_left: -81, rating: null,
    active_in_window: false, ever_driven: true },
  { driver_ext_id: 'drv-new', ids: ['drv-new'], driver_name: 'Faisal Rahman',
    fleet_id: 'ecosine', trips: 0, completed: 0, bookable: 0, days: 0, km: null, revenue: null,
    priced_trips: 0, last_trip: null, last_ever: null, lifetime_trips: 0,
    /* Never driven, so there is no history to fall back on either — the row
       that must stay blank, and the reason the flag is not just "is it empty". */
    first_trip: null, completion_pct: null, platforms: [], accounts_held: null, plate: null, state: 'active',
    licence_source: null, licence_expires: null, licence_days_left: null, rating: null,
    identity_from_history: false, active_in_window: false, ever_driven: false },
]));

app.get('/api/driver/profile', (req, r) => {
  /* BY PERSON OR BY ACCOUNT, and the response says which. `?person=` takes the
     bare id and tolerates the `p` the address spells it with; `?id=` is a
     provider account, exactly as before. Resolving the person to their
     canonical account and then answering over that account is what makes the
     two addresses the same page — see api/driver_routes.js. */
  const askedPerson = String(req.query.person ?? '').trim();
  const byPerson = askedPerson ? Number(askedPerson.replace(/^p/i, '')) : null;
  if (byPerson != null && !EXT_OF_PERSON.has(byPerson)) {
    return r.status(404).json({ error: 'driver not found' });
  }
  const ext = byPerson != null ? EXT_OF_PERSON.get(byPerson) : req.query.id;
  const i = idIndex(ext);
  const pid = PERSON_OF.get(ext) ?? null;
  /* WHAT HR FILES FOR THIS PERSON — the one route that returns the Emirates
     ID and the licence number (invented here). HR's licence date leads, and
     the platform's is kept beside it when they differ. */
  const hrRow = HR_PEOPLE.find((h) => h.on_list && h.accounts.some((a) => a.ext_id === ext));
  const platDays = i === 1 ? -12 : 40 + i * 9;
  const hr = hrRow ? { fleet_id: hrRow.fleet_id, employee_id: hrRow.employee_id, name: hrRow.name,
    hr_compliance_status: hrRow.hr_compliance_status, export_date: HR_UPLOADS[0].export_date,
    on_list: true, emirates_id: `784-1990-${String(1000000 + i).padStart(7, '0')}-1`,
    licence_no: `DL55${String(i).padStart(5, '0')}`,
    licence_expires: hrRow.documents.licence.expires, licence_days_left: hrRow.documents.licence.days_left,
    licence_status: hrRow.documents.licence.status, other_employees: 0,
    source: `HR roster, ${hrRow.fleet_id === 'egari' ? 'Egari' : 'Ecosine'} employee ${hrRow.employee_id}, export of ${HR_UPLOADS[0].export_date}` } : null;
  const L = hrRow?.documents.licence;
  const licence = hr ? { source: L.source === 'typed' ? 'typed' : 'hr', expires: hr.licence_expires, days_left: hr.licence_days_left,
    ...(L.source === 'typed' ? { says: 'Typed here from the renewed licence.', hr_expires: L.hr_expires, hr_disagrees: Boolean(L.hr_disagrees), export_date: hr.export_date } : {}),
    platform: { platform: 'hotel', expires: '2026-11-30', days_left: platDays },
    disagree: hr.licence_expires !== '2026-11-30' }
    : { source: 'platform', expires: '2026-11-30', days_left: platDays, platform: null, disagree: false };
  return r.json({
    id: ext, name: drivers[i], ids: [ext],
    hr, licence,
    /* Which parameter answered, so a reader — or a test — can tell a page
       reached by its stable address from one reached by an account that
       happens to represent the person today. */
    resolved_by: byPerson != null ? 'person_id' : 'ext_id',
    person_id: pid,
    person_name: pid != null ? drivers[i] : null,
    person_accounts: pid != null
      ? personAccountsOf(ext).map((a) => ({ ...a, asked: a.ext_id === ext })) : [],
    person_absent_reason: pid != null ? null : NOT_PLACED,
    /* `ids` is the ACCOUNTS this person holds — what a reader is shown. `keys`
       is the superset their rows can be matched by, which includes the
       synthesised name key for the channels that name them without an id. */
    keys: [ext, `name:${drivers[i].toLowerCase()}`],
    /* The admin shape, for the same reason /api/compliance/drivers serves it:
       the smoke run needs a card that renders a licence number and an Emirates
       ID. Nothing withheld, so `compliance` below keeps both — the pair has to
       stay consistent or the card would print "withheld" beside the value it
       was supposedly withholding. */
    identity_withheld: [],
    identity_held: null,
    identity_withheld_reason: null,
    platforms: i % 3 === 0 ? ['uber', 'yango'] : ['uber'],
    window: { from: dayISO(DAYS), to: dayISO(0) },
    span: { first_trip: dayISO(DAYS), last_trip: new Date().toISOString(), trips: dailyFor(ext).reduce((a, x) => a + x.trips, 0),
      days_worked: dailyFor(ext).length, vehicles: 2, fleet_id: i % 3 ? 'ecosine' : 'egari' },
    compliance: [{ platform: 'hotel', driver_ext_id: ext, full_name: drivers[i],
      phone: '+9715012345' + i, emirates_id: '784-1990-000000' + i, licence_no: 'AE18025' + i,
      /* From the Uber supplier portal. There is no postal address on that
         surface — every spelling is named absent — so the panel has a phone,
         an email and a picture and nothing else. */
      email: i === 2 ? null : `driver${i}@example.com`,
      picture_url: i === 2 ? null : `https://d1w2poirtb3as9.cloudfront.net/mock-p${i}.jpg`,
      licence_expires: '2026-11-30', licence_days_left: i === 1 ? -12 : 40 + i * 9,
      state: i === 3 ? 'suspended' : 'active',
      suspension_reason: i === 3 ? 'documents under review' : null,
      rating: 4.9 - i * 0.06, updated_at: new Date().toISOString(),
      device_brand: 'Samsung', device_model: 'SM-A536E' }],
    vehicles: [
      { plate: plates[i % plates.length], days: 21, trips: 310, km: 4100, revenue: 11200,
        first_day: dayISO(DAYS), last_day: dayISO(0), ever_primary: true },
      { plate: plates[(i + 3) % plates.length], days: 5, trips: 42, km: 610, revenue: 1800,
        first_day: dayISO(18), last_day: dayISO(12), ever_primary: false },
    ],
    accounts: [{ platform: 'uber', driver_ext_id: ext, trips: 380, first_trip: dayISO(DAYS), last_trip: dayISO(0) },
      ...(i % 3 === 0 ? [{ platform: 'yango', driver_ext_id: `y-${i}`, trips: 40, first_trip: dayISO(20), last_trip: dayISO(1) }] : [])],
    /* What each platform says about this person's standing. The route never
       touched driver_platform_state, so a suspended driver's own page could
       not show that they were suspended, why, or the plate they still hold —
       all of which #roster/blocked shows about the same person. */
    standing: [{ platform: 'uber', fleet_id: 'ecosine',
      state: i === 3 ? 'suspended' : 'active', state_raw: i === 3 ? 'BLOCKED' : 'ONBOARDING_STATUS_ACTIVE',
      state_reason: i === 3 ? 'documents under review' : null,
      plate: plates[i % plates.length], vehicle_ext_id: `veh-${i}`,
      score: i === 3 ? null : 88 - i, can_earn: i !== 3, observed_at: new Date().toISOString(),
      /* Uber's own word on the person, from GetDriver. Deliberately beside
         `score` rather than in it: Bolt writes a standing score there, a
         different quantity on a different scale. */
      rating: +(4.97 - i * 0.07).toFixed(2), lifetime_trips: 9000 - i * 640,
      is_banned: i === 3, compliance_status: i === 3 ? 'SUSPENDED' : 'ACTIVE',
      profile_at: new Date(Date.now() - 6 * 36e5).toISOString() }],
    /* Resolved for the header, so it does not have to fold `standing` itself.
       Not averaged across platforms — see api/driver_routes.js. */
    rating: +(4.97 - i * 0.07).toFixed(2), rating_platform: 'uber',
    rating_at: new Date(Date.now() - 6 * 36e5).toISOString(), rating_platforms: 1,
    platform_lifetime_trips: 9000 - i * 640,
    banned_on: i === 3 ? ['uber'] : [],
    platform_compliance: [{ platform: 'uber', status: i === 3 ? 'SUSPENDED' : 'ACTIVE' }],
    /* Two readings for most drivers so the direction renders, and ONE for a
       couple so the "first reading" state is reachable — a single reading must
       show that, not a change of zero. */
    rating_readings: i % 5 === 0 ? 1 : 4,
    /* The readings behind the sparkline, oldest first. One driver gets a single
       reading so the "first reading" state — which must NOT draw a flat line —
       is reachable from the mock. */
    rating_series: i % 5 === 0
      ? [{ on: dayISO(0), rating: +(4.97 - i * 0.07).toFixed(2), trips: 9000 - i * 640 }]
      : [0, 1, 2, 3].map((w) => ({
        on: dayISO(21 - w * 7),
        rating: +(4.97 - i * 0.07 - (i % 2 ? 1 : -1) * (0.02 + (i % 3) * 0.02) * (3 - w) / 3).toFixed(3),
        trips: 9000 - i * 640 - (3 - w) * 40 })),
    rating_change: i % 5 === 0 ? null : {
      change: +((i % 2 ? 1 : -1) * (0.02 + (i % 3) * 0.02)).toFixed(3), over_days: 7,
      over_trips: 120 - i * 6,
      from: +(4.97 - i * 0.07 - ((i % 3) - 1) * 0.04).toFixed(2), to: +(4.97 - i * 0.07).toFixed(2) },
  });
});

app.get('/api/driver/kpis', (req, r) => {
  const i = idIndex(req.query.id), d = dailyIn(req);
  const trips = d.reduce((a, x) => a + x.trips, 0);
  const T = tripsOf(req), gross = grossOf(req), priced = T.filter((t) => t.has_fare).length;
  r.json({
    trips, days_worked: d.length, km: Math.round(d.reduce((a, x) => a + x.km, 0)),
    // avg() skips NULLs on the real endpoint, so avg_km has its own denominator.
    avg_km: 11.4,
    revenue: gross, avg_fare: priced ? +(gross / priced).toFixed(2) : null,
    completion_pct: +(100 * d.reduce((a, x) => a + x.completed, 0) / trips).toFixed(1),
    cancel_pct: +(100 * d.reduce((a, x) => a + x.cancelled, 0) / trips).toFixed(1), avg_minutes: 17.4,
    /* The numerators beside the rates, and the denominators the money and
       distance figures are actually over. A rate with only its base under it is
       a figure the reader has to take on trust. */
    outcome_n: trips, completed: d.reduce((a, x) => a + x.completed, 0),
    not_completed: d.reduce((a, x) => a + x.cancelled, 0),
    bookings: trips, priced_trips: priced,
    trips_with_distance: trips,
    // The distance of the PRICED trips, which is the only denominator revenue
    // per km can honestly have.
    priced_km: Math.round(d.reduce((a, x) => a + x.km, 0) * 0.4),
    priced_measured_revenue: Math.round(d.reduce((a, x) => a + x.revenue, 0) * 0.4),
    priced_measured_trips: Math.round(trips * 0.38),
    vehicles: 2, platforms: i % 3 === 0 ? 2 : 1,
    median_start_h: 6.5 + (i % 3), median_end_h: 18.4, avg_span_h: 10.6, start_consistency_h: 0.8 + i * 0.15,
    hours_online: +d.reduce((a, x) => a + x.hours_online, 0).toFixed(1),
    /* The server's reason when hours_online is absent (CAL-T8); null here. */
    hours_online_absent: null,
    /* on_job, not on_trip: request to dropoff, which contains the approach and
       the rider's wait. Nothing this fleet collects separates the ride out of
       it, and the tile no longer claims otherwise. */
    hours_on_job: +d.reduce((a, x) => a + x.hours_on_job, 0).toFixed(1),
    /* Every day of work, beside the days a basis measured. The ratio uses the
       first; the panels that ask how long somebody was on jobs use this. They
       are returned apart so nothing can divide one by the other's denominator
       — production read 437% when they were one field. */
    hours_on_job_all_days: +d.reduce((a, x) => a + x.hours_on_job, 0).toFixed(1),
    hours_on_job_days: d.length,
    hours_idle_online: +d.reduce((a, x) => a + x.hours_idle_online, 0).toFixed(1),
    hours_basis: 'availability',
    hours_days: d.length,
    acceptance_rate: 0.91 - i * 0.02, cancellation_rate: 0.04,
    /* Uber's own rating, with the platform and the count behind it: the tile
       names whose opinion it is, because two platforms rating one human are
       two opinions on two scales. */
    rating: +(4.97 - i * 0.07).toFixed(2), rating_platform: 'uber',
    rating_at: new Date(Date.now() - 6 * 36e5).toISOString(),
    platform_lifetime_trips: 9000 - i * 640,
    banned_on: i === 3 ? ['uber'] : [],
    platform_compliance: [{ platform: 'uber', status: i === 3 ? 'SUSPENDED' : 'ACTIVE' }],
    /* Two readings for most drivers so the direction renders, and ONE for a
       couple so the "first reading" state is reachable — a single reading must
       show that, not a change of zero. */
    rating_readings: i % 5 === 0 ? 1 : 4,
    /* The readings behind the sparkline, oldest first. One driver gets a single
       reading so the "first reading" state — which must NOT draw a flat line —
       is reachable from the mock. */
    rating_series: i % 5 === 0
      ? [{ on: dayISO(0), rating: +(4.97 - i * 0.07).toFixed(2), trips: 9000 - i * 640 }]
      : [0, 1, 2, 3].map((w) => ({
        on: dayISO(21 - w * 7),
        rating: +(4.97 - i * 0.07 - (i % 2 ? 1 : -1) * (0.02 + (i % 3) * 0.02) * (3 - w) / 3).toFixed(3),
        trips: 9000 - i * 640 - (3 - w) * 40 })),
    rating_change: i % 5 === 0 ? null : {
      change: +((i % 2 ? 1 : -1) * (0.02 + (i % 3) * 0.02)).toFixed(3), over_days: 7,
      over_trips: 120 - i * 6,
      from: +(4.97 - i * 0.07 - ((i % 3) - 1) * 0.04).toFixed(2), to: +(4.97 - i * 0.07).toFixed(2) },
    reported_earnings: 9800 - i * 500, cash_earnings: 1200,
    /* THE GRAIN THE PAYOUT WAS FILED AT, beside the payout.
       driver_payout_day divides a period's earnings evenly across its days, so
       a window narrower than a period holds a share rather than a payment, and
       moneyInTile says which it is holding. The fixture makes BOTH branches
       reachable: every other driver is on a 7-day period against this
       fixture's window, and the rest report a period no longer than it, so a
       browser test cannot pass by only ever rendering one sentence. */
    payout_period_days: i % 2 ? 7 : 1,
    payout_periods: i % 2 ? 2 : 1,
    payout_from: dayISO(21), payout_to: dayISO(1),
    window_days: 1,
    /* THE OTHER RECORD OF THE SAME DAYS. driver_day.money is statements-where-
       filed and fares-where-not; `accounted` beside it is payouts-where-filed
       and fares-where-not, and the two disagreed for every one of the 91
       people who carried both over August on production. moneyInTile now says
       so, and both branches have to be reachable from the fixture or a browser
       test passes by never rendering the sentence: every other driver here
       differs from their own accounted, the rest match it exactly. */
    day_money: i % 2
      ? 9800 - i * 500 + Math.round(d.reduce((a, x) => a + x.revenue, 0)) + 640
      : 9800 - i * 500 + Math.round(d.reduce((a, x) => a + x.revenue, 0)),
    day_money_days: 7,
    day_money_period_days: i % 2 ? 7 : 1,
    day_money_source: i % 2 ? 'statement' : 'fares',
    /* The parts the three money cards decompose the gross into. Built so both
       branches of every card are reachable from the fixture: the even drivers
       have a statement covering all of it (no priced part, so the "nothing
       reports the cash on the AED n priced from the bookings" clause must NOT
       appear), the odd ones have a slice priced from bookings no statement
       covered, and driver 4 reports no cash at all so the absent-with-a-reason
       branch renders somewhere. */
    day_stmt_net: i === 4 ? null
      : Math.round((9800 - i * 500 + Math.round(d.reduce((a, x) => a + x.revenue, 0)))
        * (i % 2 ? 0.84 : 1)),
    day_cash: i === 4 ? null
      : Math.round((9800 - i * 500 + Math.round(d.reduce((a, x) => a + x.revenue, 0))) * 0.17),
    day_stmt_gross: 14200 - i * 700,
    day_stmt_fees: 3600 - i * 180,
    day_stmt_tips: 40 + i,
    day_stmt_salik: 8 + i,
    day_payout: 9800 - i * 500,
    day_payout_cash: 36,
    day_fares: Math.round(d.reduce((a, x) => a + x.revenue, 0) * 1.4),
    /* The trip feed's own cash signal, so the card can tell a channel that
       files no cash figure from a driver who took none. Driver 4 has cash
       RIDES and no cash line, which is the branch that used to print a dash
       denying cash the feed had marked. */
    cash_bookings: i === 4 ? 9 : (i % 3 === 0 ? 0 : 12 + i),
    cash_bookings_priced: i === 4 ? 7 : (i % 3 === 0 ? 0 : 9 + i),
    cash_booking_value: i === 4 ? 310 : (i % 3 === 0 ? null : 240 + i * 12),
    cash_booking_platforms: i === 4 ? ['bolt'] : ['uber', 'bolt'],
    /* trip_cash, as /api/driver/kpis sends it since 2026-10-20: the completed
       cash trips and what they took (the platform's own figure, the fare
       otherwise) — fewer than the cash-paid bookings above, because a
       cancelled cash booking is not cash taken. Driver 4 has one not valued. */
    /* Consistent with this mock's /api/driver/mix, which gives every driver
       44 bookings paid in cash: 41 of them completed, at Uber's own figure
       (the fare plus tolls the rider paid in cash). */
    cash_trips: i === 4 ? 7 : 41,
    cash_taken: i === 4 ? 268.4 : 1642.5,
    /* "Cash trips (including POS)" adds the hotel's card-machine fares; "Cash
       in hand" is the cash trips less what card paid of them from 1 Aug 2026
       (the operator, 2026-11-24). */
    pos_trips: i === 4 ? 0 : 3,
    pos_fares: i === 4 ? null : 270,
    pos_payments: i === 4 ? 0 : 370,
    pos_card_total: i === 4 ? 0 : 420,
    pos_card_unmatched: i === 4 ? 0 : 50,
    cash_in_hand: i === 4 ? 268.4 : 1542.5,
    cash_in_hand_card: i === 4 ? 0 : 100,
    cash_in_hand_card_from: '2026-08-01',
    cash_in_hand_card_to: '2026-11-21',
    cash_in_hand_card_absent_reason: null,
    cash_unvalued: i === 4 ? 1 : 0,
    day_stmt_days: i === 4 ? 0 : 7,
    day_cash_days: i === 4 ? 0 : 7,
    day_payout_days: 7,
    day_fares_days: 7,
    day_rows: 12,
    /* Completed bookings whose money no statement and no fare carries (MIF,
       2026-11-16): none on this fixture driver, whose statement covers the
       window — so Money in is a plain figure, as it is on production for a
       driver like them. */
    unpriced_unstated: 0,
    unpriced_unstated_uber: 0,
    /* Money in, and the two halves it is made of. Deliberately dominated by the
       payout: on this fleet a driver's fares are the few hotel bookings they
       happened to take, so a fixture where the halves are comparable would let
       a page that quietly showed only one still look right. */
    statement_net: null, statement_platforms: [],
    accounted: 9800 - i * 500 + Math.round(d.reduce((a, x) => a + x.revenue, 0)),
    /* CAL-M1b: the running Uber week valued from his trips; none here. */
    open_week_from_trips: null,
    accounted_fares: Math.round(d.reduce((a, x) => a + x.revenue, 0)), accounted_fares_uber_fee: null,
    accounted_payouts: 9800 - i * 500, accounted_fare_bookings: 40 + i,
    /* The statement basis api/income_sql.js now prefers, and the bank side
       under its own name. accounted_payouts sums only the rows COUNTED on
       their payout, which is no longer where most of the money is, so a
       fixture without these two would let a page reading the old field
       still look populated. */
    accounted_statements: null, accounted_statement_platforms: [],
    reported_payouts: 9800 - i * 500, reported_payout_platforms: ['uber'],
    reported_payout_days: 7, undercovered_income: null,
    uncounted_payouts: null, uncounted_payout_platforms: [], uncounted_payout_bases: [],
    accounted_platforms: ['hotel', 'uber'], accounted_bookings: trips,
    /* The money a zero payout set aside, reported rather than dropped so a channel whose payout summed to nothing cannot take its fares out of every total in silence. Null throughout this fixture because no mock channel is in that state; the KEYS must still be here, because a fixture whose rows lack a field the real route sends is what test/mockapi.test.mjs exists to catch. */
    set_aside_fares: null, set_aside_fare_bookings: null,
    set_aside_bookings: 0, set_aside_platforms: [],
    /* The statement's own fare line, beside the accounted money rather than
       inside it — the gross the rider was charged, which already contains the
       payout above. Present on every driver here so the Fares tile's
       fall-back branch is reachable from the mock; a driver whose trips carry
       fares still shows those, which is the branch that must not change. */
    statement_fares: 4200 - i * 150, statement_fare_periods: 3 - (i % 2),
    statement_fare_from: '2026-08-03', statement_fare_to: '2026-08-23',
    dark_bookings: 0, dark_pct: 0, no_fare_bookings: 0,
    undercovered_bookings: 0, undercovered_pct: 0,
    undercovered_payouts: null, undercovered_platforms: [],
    trips_per_day: +(trips / d.length).toFixed(1),
    utilisation_pct: +(100 * d.reduce((a, x) => a + x.hours_on_job, 0) / d.reduce((a, x) => a + x.hours_online, 0)).toFixed(1),
  });
});

app.get('/api/driver/daily', (req, r) => r.json(dailyIn(req)));

/* The day as it was actually spent. The fixture makes all three states
   reachable: normal jobs with gaps between them, one booking with no dropoff
   (hatched), one that runs past midnight (clamped to the end of the day), and
   one overlapping pair — which is what a real dispatch looks like when the
   next rider is assigned before the current one is dropped. */
app.get('/api/driver/shift', (req, r) => {
  const solo = String(req.query.id || '').endsWith('9');
  const days = [];
  for (let i = 0; i < 14; i++) {
    const day = dayISO(13 - i);
    const jobs = [];
    let t = 300 + (i % 5) * 45;                       // first request, 05:00-08:00
    const n = 4 + (i % 4);
    for (let k = 0; k < n; k++) {
      const len = 25 + ((i + k) % 4) * 12;
      jobs.push({ s: t, e: t + len, over: false, platform: k % 3 ? 'uber' : 'hotel',
        plate: 'L44251', outcome: 'completed' });
      t += len + 30 + ((i + k) % 5) * 22;             // then a gap
    }
    // One booking whose dropoff the channel never sent.
    if (i % 4 === 1) jobs.push({ s: t, e: null, over: false, platform: 'uber', plate: 'L44251', outcome: 'completed' });
    // One overlapping dispatch: assigned before the previous job ended.
    if (i % 5 === 2 && jobs.length > 1) {
      const prev = jobs[jobs.length - 1];
      jobs.push({ s: prev.s + 10, e: prev.s + 55, over: false, platform: 'uber', plate: 'L44251', outcome: 'completed' });
    }
    // One night job that runs past midnight and is clamped to the day's end.
    if (i % 6 === 3) jobs.push({ s: 1390, e: 1440, over: true, platform: 'uber', plate: 'L44251', outcome: 'completed' });
    const known = jobs.filter((j) => j.e != null);
    let onJob = 0, wait = 0, longest = 0, overlaps = 0, cursor = null;
    [...jobs].sort((a, b) => a.s - b.s).forEach((j) => {
      if (j.e == null) return;
      onJob += j.e - j.s;
      if (cursor != null) {
        const gap = j.s - cursor;
        if (gap < 0) overlaps += 1; else { wait += gap; longest = Math.max(longest, gap); }
      }
      cursor = Math.max(cursor ?? j.e, j.e);
    });
    const first = Math.min(...jobs.map((j) => j.s));
    const last = known.length ? Math.max(...known.map((j) => j.e)) : first;
    days.push({ day, jobs, bookings: jobs.length, on_job_min: onJob, wait_min: wait,
      longest_wait_min: longest, overlaps, unknown_end: jobs.length - known.length,
      first_min: first, last_min: last, span_min: last - first });
  }
  return r.json({
    days: solo ? days.slice(-3) : days,
    basis: 'A job runs from the request to the dropoff, so it contains the drive to the rider '
      + 'and the wait for them as well as the ride itself. Uber\'s export carries two timestamps '
      + 'and no pickup time, and the hotel channel the same, so the ride cannot be separated '
      + 'from the approach on any booking channel.',
    unknown_end: days.reduce((a, x) => a + x.unknown_end, 0),
  });
});

app.get('/api/driver/heatmap', (req, r) => {
  const seed = idIndex(req.query.id), out = [];
  for (let dow = 0; dow < 7; dow++) for (let h = 5; h < 24; h++) {
    const peak = (h >= 7 && h <= 9) || (h >= 17 && h <= 20);
    out.push({ dow, h, trips: Math.max(0, Math.round((peak ? 9 : 3) * rnd(.3, 1.4) - (dow === 5 ? 2 : 0) + seed % 2)), revenue: 0 });
  }
  r.json(out);
});

app.get('/api/driver/standing', (req, r) => {
  const i = idIndex(req.query.id);
  /* tied/population travel with every metric now, because a percentile of 0
     cannot tell a rank from a tie and both were being rendered as a rank —
     "Days worked 1 · fleet median 1 · lowest in the fleet", in the warn
     colour, for the tied majority of any one-day window. The `days` row here
     is deliberately the tie case (46 of 56 hold the same value) and every
     other row is deliberately not, so a browser test cannot pass by only ever
     rendering one branch. */
  const N = 56;
  const d = dailyIn(req), sum = (f) => d.reduce((a, x) => a + f(x), 0);
  const n = sum((x) => x.trips);
  const mk = (key, label, value, percentile, median, tied = 1) =>
    ({ key, label, value, percentile, median, tied, population: N });
  r.json({ n_peers: N, peer_floor: 5, trips_in_window: n, metrics: [
    mk('trips', 'Bookings', n, Math.max(4, 96 - i * 12), 141),
    mk('trips_per_day', 'Bookings a working day', +(n / d.length).toFixed(1), Math.max(6, 88 - i * 11), 7.2),
    mk('km', 'Distance driven', Math.round(sum((x) => x.km)), Math.max(5, 84 - i * 10), 1980),
    mk('avg_km', 'Average trip length', 11.4, 46, 12.1),
    mk('days', 'Days worked', d.length, Math.max(8, 92 - i * 9), 19, i % 2 ? 46 : 1),
    mk('completion', 'Completion rate', +(100 * sum((x) => x.completed) / n).toFixed(1), Math.max(10, 78 - i * 8), 94.1),
    mk('cancel', 'Cancellation rate', +(100 * sum((x) => x.cancelled) / n).toFixed(1), Math.max(12, 72 - i * 9), 5.4),
    mk('revenue', 'Gross Revenue', Math.round(sum((x) => x.revenue)), Math.max(6, 90 - i * 11), 5400),
  ], unmeasured: [] });
});

/* ── one driver against their own record ─────────────────────────────────
   The fixture fabricates ROWS in the shape api/performance_sql.js returns and
   then calls the product's own shape(), driverRecord() and fleetRecord() over
   them. Nothing about the response is restated here.

   That is deliberate and it is the lesson of every other fixture in this file:
   a hand-written copy of a response drifts from the product the moment either
   side changes, and the browser tests then certify a screen against a shape
   nothing ships. The right thing to fake is the DATABASE, not the answer.

   The people are shaped so every branch the Record tab can render is on screen
   at once — a rise that is real, a fall the whole fleet shares, a driver too
   new to have a baseline, one whose fares have not arrived, and one on the
   only channel that files an offer nobody took. */
const PERF_PEOPLE = 56;
const perfName = (i) => (i < drivers.length ? drivers[i] : `Fleet Driver ${i + 1}`);
const perfKey = (i) => `drv-${i}`;

function perfRows(series) {
  const rows = [];
  const n = series.length;
  series.forEach((period, k) => {
    /* The whole fleet is quiet in the last COMPLETE period. Without it the
       fleet term has nothing to correct for and the page renders as though it
       did not exist. */
    const slump = k === n - 2 ? 0.62 : 1;
    for (let i = 0; i < PERF_PEOPLE; i++) {
      if (i === 2 && k < 4) continue;                       // joined four periods in
      const days = i === 4 ? 5 : 6;
      const base = Math.max(3, 46 - i * 0.7);
      const wobble = ((k * 7 + i * 3) % 9) - 4;
      let jobs = Math.round((base + wobble) * slump);
      if (i === 0 && k === n - 2) jobs = Math.round(base * 1.55);   // a rise that IS real
      if (k === n - 1) jobs = Math.round(jobs * 0.4);               // the period in progress
      jobs = Math.max(1, jobs);
      const declined = i === 4 ? 6 : 0;
      const dropped = (i + k) % 5 === 0 ? 2 : 0;
      const rider = (i + k) % 3;
      const fare = 26 + (i % 7) * 4;
      /* Driver 3's channel has not filed a fare for anything. The value column
         must go ABSENT with the reason, never to zero. */
      const priced = i === 3 ? 0 : jobs;
      rows.push({
        person_key: perfKey(i),
        period,
        driver_name: perfName(i),
        driver_ext_id: perfKey(i),
        completed: jobs,
        bookings: jobs + dropped + rider + declined,
        accepted: jobs + dropped + rider,
        declined,
        dropped,
        rider_cancelled: rider,
        unattributed: 0,
        value: priced ? priced * fare : null,
        priced,
        priced_completed: priced,
        km: jobs * 11.4,
        measured: jobs,
        active_days: k === n - 1 ? Math.max(1, Math.round(days * 0.4)) : days,
        offered_only_days: i === 4 ? 1 : 0,
        platforms: i === 4 ? ['bolt', 'uber'] : i === 3 ? ['hotel'] : ['uber'],
      });
    }
  });
  return rows;
}

const perfCtx = (req) => {
  const grain = req.query.grain === 'month' ? 'month' : 'week';
  const show = Math.min(Math.max(parseInt(req.query.periods, 10) || 13, 2), 26);
  const w = windowOf(grain, show);
  return shape(perfRows(w.series), { grain, show, today: w.today });
};

app.get('/api/performance/driver', (req, r) => {
  const i = idIndex(req.query.id);
  r.json(driverRecord(perfCtx(req), perfKey(i), { id: req.query.id, keys: [perfKey(i)] }));
});

app.get('/api/performance/fleet', (req, r) => {
  /* What each channel delivered, fabricated as the two reads loadSettled()
     makes. One hole, in the period before the last finished one, so the page
     shows both answers: Yango, Egari has not delivered one day of it. */
  const facts = (from, to) => {
    const days = new Map();
    for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += 864e5) {
      const day = new Date(t).toISOString().slice(0, 10);
      days.set(day, { day, priced: 398, chargeable: 400, completed: 380, bookings: 420, fares: 26000 });
    }
    const late = [...days.keys()][2];
    const runs = [...days.keys()].flatMap((day) => [['uber', 'ecosine'], ['uber', 'egari'], ['bolt', 'ecosine'], ['yango', 'egari']]
      .filter(([s]) => !(s === 'yango' && day === late))
      .map(([source, fleet]) => ({ source, fleet, ws: day, we: day, fin: Date.parse(`${day}T00:00:00+04:00`) + 864e5 + 3600e3 })));
    return { days, runs };
  };
  withCollected(fleetRecord(perfCtx(req), { period: req.query.period || null }), async (from, to) => facts(from, to)).then((x) => r.json(x));
});

/* ── is this driver online right now ─────────────────────────────────────
   Shaped so every branch of the strip renders across the eight mock drivers:
   online, on a trip, offline, a feed that has gone stale, and a driver Uber
   reports nothing about at all — which is the one the page must not render as
   "offline", because only Uber publishes a status and three of this fleet's
   four channels never will. */
/* 'silent' is the case production found and no fixture had: Uber LISTS the
   driver and reports no status for them, so the row exists and its status is
   null. It is a different absence from `null` here (no row at all — a driver
   Uber does not know about), and the page must say a different sentence for
   each. Both are in the fixture because a mock that shows only one of them
   certifies only one of them. */
const STATUS_BY_INDEX = ['online', 'ontrip', 'offline', 'online', null, 'silent', 'ontrip', 'online'];
app.get('/api/status/driver', (req, r) => {
  const i = idIndex(req.query.id);
  const status = STATUS_BY_INDEX[i % STATUS_BY_INDEX.length];
  const stale = i % STATUS_BY_INDEX.length === 3;         // one driver on a dead feed
  const day = dubaiDayOf(new Date());
  if (status === 'silent') {
    /* A row, and nothing in it. Never `stale`: staleness is a claim about a
       status, and there is no status here to be stale. */
    return r.json({ day, driver_ext_id: req.query.id, uber_ids: [req.query.id], status: null,
      status_word: null, status_raw: null, status_at: null, onboarding: 'ONBOARDING_STATUS_ACTIVE',
      plate: null, observed_at: new Date(Date.now() - 60000).toISOString(),
      observed_age_min: 1, stale: false,
      absent: 'Uber lists this driver but has reported no status for them — their record '
        + 'carries no status entry at all. That is not a driver who is offline; it is a driver '
        + 'Uber is telling us nothing about.',
      stale_why: null,
      today: { online_since: null, online_since_local: null, online_minutes: 0,
        on_trip_minutes: 0, waiting_minutes: 0, spans: [],
        absent: 'No status change is on record for this driver on this day.' } });
  }
  if (!status) {
    return r.json({ day, driver_ext_id: req.query.id, uber_ids: [], status: null,
      status_word: null, status_at: null, observed_at: null, observed_age_min: null, stale: true,
      absent: 'Uber has sent no status for this driver. Only Uber sends one, so this does not mean '
        + 'the driver is offline.',
      stale_why: null,
      today: { online_since: null, online_since_local: null, online_minutes: 0,
        on_trip_minutes: 0, waiting_minutes: 0, spans: [],
        absent: 'No status change is on record for this driver on this day.' } });
  }
  const sinceMin = 60 + i * 37;
  const onlineMin = 120 + i * 53;
  const onTripMin = Math.round(onlineMin * 0.4);
  const ageMin = stale ? 46 : 1;
  return r.json({
    day, driver_ext_id: req.query.id, uber_ids: [req.query.id],
    status, status_word: { online: 'online and waiting for a job', ontrip: 'on a trip',
      offline: 'offline' }[status],
    status_raw: `DRIVER_STATUS_${status.toUpperCase()}`,
    status_at: new Date(Date.now() - sinceMin * 60000).toISOString(),
    onboarding: 'ONBOARDING_STATUS_ACTIVE', plate: plates[i % plates.length],
    observed_at: new Date(Date.now() - ageMin * 60000).toISOString(),
    observed_age_min: ageMin, stale,
    absent: null,
    stale_why: stale
      ? `The live feed last answered ${ageMin} minutes ago, and it answers every two minutes `
        + 'when it is healthy. This is the last status it gave, not necessarily the status now.'
      : null,
    today: (() => {
      /* Both spans are derived from the one instant the day started, so the
         second begins exactly where the first ends and the totals are the sum
         of the parts. A fixture whose spans do not add up to their own start
         times teaches the page that they need not. */
      const startedAt = new Date(Date.now() - onlineMin * 60000);
      const onTripAt = new Date(startedAt.getTime() + (onlineMin - onTripMin) * 60000);
      return {
        online_since: startedAt.toISOString(),
        online_since_local: dubaiClockOf(startedAt),
        online_minutes: onlineMin, on_trip_minutes: onTripMin,
        waiting_minutes: onlineMin - onTripMin,
        spans: [{ status: 'online', from: dubaiClockOf(startedAt), minutes: onlineMin - onTripMin },
          { status: 'ontrip', from: dubaiClockOf(onTripAt), minutes: onTripMin }],
        absent: null,
        /* One driver whose record only starts part-way through the day, which
           is every driver on the day the status history began. The page must
           not print that figure as a day total — it sat beside the
           availability feed's larger one and read as a contradiction. */
        history_from: startedAt.toISOString(),
        partial: i % 4 === 1,
        partial_why: i % 4 === 1
          ? 'This is the time recorded since the status feed began keeping a history for this '
            + 'driver, part-way through the day — not the whole day. Anything earlier is not '
            + 'missing from their shift, it is missing from our record of it.'
          : null,
      };
    })(),
  });
});

/* Uber online by hour (api/online_hours_routes.js, 2026-10-14). One day's 24
   hours and every driver's minutes, deterministic — no rnd(), so the pinned
   random stream the frozen pages read does not move. Today runs to the clock:
   the hours after the timeline's last run (3 h ago) are the live feed's, and
   the hours not yet reached are future. A day before 28 Jul 2026 is absent
   with its reason. */
const sumMin = (people, live) => people.reduce((a, p) => a + p.minutes.reduce((x, m, h) => x + (p.live[h] === live ? m : 0), 0), 0);
const OH_SHAPE = [3, 2, 2, 1, 1, 2, 4, 7, 9, 10, 11, 11, 10, 10, 11, 12, 12, 11, 10, 9, 8, 7, 5, 4];
app.get('/api/online/hours', (req, r) => {
  const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  const day = String(req.query.day || today);
  const d0 = Date.parse(`${day}T00:00:00+04:00`);
  const now = Date.now();
  const toMs = now - 3 * 3600e3;
  const before = day < '2026-07-28';
  const people = before ? [] : drivers.slice(0, 12).map((name, i) => {
    const minutes = OH_SHAPE.map((n, h) => {
      const hs = d0 + h * 3600e3;
      if (hs >= now || i >= n) return 0;
      return (h + i) % 5 === 0 ? 25 : 60;
    });
    const live = minutes.map((m, h) => m > 0 && d0 + h * 3600e3 >= toMs);
    const on = minutes.map((m, h) => (m > 0 ? h : -1)).filter((h) => h >= 0);
    const at = (h, m) => new Date(d0 + h * 3600e3 + m * 60000).toISOString();
    const conf = minutes.reduce((a, m, h) => a + (live[h] ? 0 : m), 0);
    return { driver_ext_id: `drv-${i}`, name, fleet_id: i % 3 ? 'ecosine' : 'egari', minutes, live,
      first_at: on.length ? at(on[0], 7 + i) : null, last_at: on.length ? at(on[on.length - 1], 41 + i) : null,
      online_now: false, on_trip_min: Math.round(conf * (0.2 + (i % 4) * 0.08)),
      total_min: minutes.reduce((a, b) => a + b, 0), first_hour: on.length ? on[0] : -1, last_hour: on.length ? on[on.length - 1] : -1 };
  }).filter((p) => !req.query.fleet || p.fleet_id === req.query.fleet);
  const hours = OH_SHAPE.map((_, h) => {
    const hs = d0 + h * 3600e3;
    if (hs >= now) return { hour: h, state: 'future', drivers: null, drivers_live_only: 0, online_h: null, live_h: 0, avg_online: null, measured_min: 0, confirmed_h: null, trips: null, on_trip_h: null };
    const mins = people.reduce((a, p) => a + p.minutes[h], 0);
    const liveMins = people.reduce((a, p) => a + (p.live[h] ? p.minutes[h] : 0), 0);
    const drv = people.filter((p) => p.minutes[h] > 0).length;
    const isLive = hs + 3600e3 > toMs;
    return { hour: h, state: isLive ? (hs < toMs ? 'recorded+live' : 'live') : 'recorded', drivers: drv,
      drivers_live_only: isLive && hs >= toMs ? drv : 0, online_h: Math.round(mins / 6) / 10, live_h: Math.round(liveMins / 6) / 10,
      avg_online: Math.round(mins / 6) / 10, measured_min: 60,
      confirmed_h: hs < toMs ? Math.round((mins - liveMins) / 6) / 10 : null,
      trips: hs < toMs ? Math.round((mins - liveMins) / 95) : null,
      on_trip_h: hs < toMs ? Math.round((mins - liveMins) * 0.31 / 6) / 10 : null };
  });
  const past = hours.filter((h) => h.drivers != null);
  const peak = past.reduce((b, x) => (b == null || x.drivers > b.drivers ? x : b), null);
  r.json({ day, fleet: req.query.fleet || null, platform: 'uber',
    timeline_to: new Date(toMs).toISOString(),
    /* What the store was built from (sql/schema_v107.sql): built since the
       timeline's last run, back through all of history — so every recorded
       hour above is recorded. */
    recorded_to: new Date(toMs).toISOString(), built_at: new Date(toMs + 5 * 60000).toISOString(), built_from: '1900-01-01',
    live_from: day === today ? new Date(toMs).toISOString() : null, live_to: day === today ? new Date(now).toISOString() : null,
    hours, drivers: people.sort((a, b) => b.total_min - a.total_min),
    confirmed_to: before ? null : new Date(Math.min(toMs, d0 + 864e5)).toISOString(),
    totals: { drivers: people.filter((p) => p.total_min > 0).length,
      online_h: Math.round(people.reduce((a, p) => a + p.total_min, 0) / 6) / 10,
      confirmed_h: Math.round(sumMin(people, false) / 6) / 10, provisional_h: Math.round(sumMin(people, true) / 6) / 10,
      trips: past.reduce((a, h) => a + (h.trips || 0), 0), on_trip_h: Math.round(sumMin(people, false) * 0.31 / 6) / 10, utilization_pct: people.length ? 31 : null,
      peak_hour: peak && peak.drivers ? peak.hour : null, peak_drivers: peak ? peak.drivers : 0 },
    absent_why: before ? 'Uber\u2019s timeline is held from 28 July 2026; the days before it were never collected and Uber no longer answers for them' : null,
    basis: 'Online means ONLINE or on a trip on Uber, from Uber\u2019s own timeline of each account.',
    sources: { timeline: 'Uber chronicle GetTimelineInfo', live: 'Uber driver status, every 2 minutes' } });
});
app.get('/api/online/hours/range', (req, r) => {
  const n = Math.min(60, Math.max(1, Math.round((Date.parse(String(req.query.to || dayISO(0))) - Date.parse(String(req.query.from || dayISO(13)))) / 864e5) + 1));
  const to = String(req.query.to || dayISO(0));
  const days = Array.from({ length: n }, (_, k) => {
    const day = new Date(Date.parse(`${to}T12:00:00Z`) - (n - 1 - k) * 864e5).toISOString().slice(0, 10);
    if (day < '2026-07-28') return { day, drivers: null, online_h: null, total_h: null, peak: null, complete: true, absent_why: 'before Uber\u2019s timeline was first collected (28 Jul 2026)' };
    if (k === 2) return { day, drivers: null, online_h: null, total_h: null, peak: null, complete: true, absent_why: 'no Uber account was recorded online' };
    const dr = OH_SHAPE.map((v, h) => Math.max(0, v - ((k + h) % 3)));
    return { day, drivers: dr, online_h: dr.map((v) => v * 0.8), total_h: Math.round(dr.reduce((a, v) => a + v * 0.8, 0) * 10) / 10,
      peak: Math.max(...dr), complete: k < n - 1 };
  });
  const held = days.filter((d) => d.drivers && d.complete);
  r.json({ from: days[0].day, to, fleet: req.query.fleet || null, platform: 'uber', days,
    avg_drivers_by_hour: OH_SHAPE.map((_, h) => (held.length ? Math.round(held.reduce((a, d) => a + d.drivers[h], 0) / held.length * 10) / 10 : null)),
    days_averaged: held.length, timeline_to: new Date(Date.now() - 3 * 3600e3).toISOString(),
    recorded_to: new Date(Date.now() - 3 * 3600e3).toISOString(),
    built_at: new Date(Date.now() - 3 * 3600e3 + 5 * 60000).toISOString(), built_from: '1900-01-01',
    basis: 'Online means ONLINE or on a trip on Uber.' });
});

app.get('/api/status/fleet', (_req, r) => {
  const rows = drivers.map((name, i) => ({
    driver_ext_id: `drv-${i}`, fleet_id: i % 2 ? 'egari' : 'ecosine',
    /* null for BOTH absences — the silent row and the missing one alike carry
       no status, which is the whole point. It used to read `|| 'offline'`,
       which is the production bug written into the fixture. */
    status: (() => { const v = STATUS_BY_INDEX[i % STATUS_BY_INDEX.length];
      return v && v !== 'silent' ? v : null; })(),
    status_at: new Date(Date.now() - (30 + i * 11) * 60000).toISOString(),
    plate: plates[i % plates.length], observed_at: new Date(Date.now() - 60000).toISOString(),
    onboarding: 'ONBOARDING_STATUS_ACTIVE', person_key: name.toLowerCase(), full_name: name,
  }));
  const count = (s) => rows.filter((x) => x.status === s).length;
  const unknown = rows.filter((x) => !x.status).length;
  /* Working first, then the rows that say nothing — the same order the real
     endpoint's NULLS LAST produces. */
  rows.sort((a, b) => (b.status === 'ontrip') - (a.status === 'ontrip')
    || (b.status === 'online') - (a.status === 'online')
    || (!!b.status) - (!!a.status));
  r.json({ rows, feed_at: new Date(Date.now() - 60000).toISOString(), feed_age_min: 1,
    stale: false, stale_after_min: 8,
    totals: { drivers: rows.length, with_status: rows.length - unknown, unknown,
      online: count('online'), ontrip: count('ontrip'),
      offline: count('offline'), working: count('online') + count('ontrip') },
    unknown_note: unknown
      ? `${unknown} of these ${rows.length} carry no status at all: Uber lists the driver and `
        + 'reports nothing about them. They are not offline — nothing is known about them '
        + 'either way.'
      : null,
    basis: 'Uber is the only channel that reports a live driver status to this fleet. A '
      + 'driver on the hotel channel, Bolt or Yango does not appear here, and their absence '
      + 'is not a claim that they are offline.' });
});

/* ── the pairs a rule cannot settle ──────────────────────────────────────
   Three shapes, because the page renders each differently and a fixture that
   shows only the easy one certifies only the easy one: a pair waiting, a pair
   confirmed, and a pair ruled to be two people. Held in memory so the decide
   endpoint actually moves a card between the two panels — a mock that accepts
   a verdict and changes nothing tests the button and not the page. */
const SP = [
  { alias_ext_id: 'drv-4', basis: 'similar_name', verdict: null,
    alias: { driver_ext_id: 'drv-4', name: 'MUHAMMAD SHAFIQ', platform: 'bolt', trips: 392,
      first_trip: '2024-12-28T11:18:21.000Z', last_trip: '2026-05-19T14:50:12.000Z',
      plates: ['L78493'], fleets: ['ecosine'] },
    canonical: { driver_ext_id: 'drv-0', name: 'MUHAMMAD SHAFIQ UMAR RAZIQ', platform: 'uber',
      trips: 877, first_trip: '2025-04-05T09:29:06.000Z', last_trip: '2026-09-13T13:45:50.000Z',
      plates: ['L46173', 'L78493'], fleets: ['ecosine'] },
    shared_plates: ['L78493'] },
  { alias_ext_id: 'drv-5', basis: 'similar_name', verdict: null,
    alias: { driver_ext_id: 'drv-5', name: 'ALI HASSAN', platform: 'yango', trips: 12,
      first_trip: '2026-02-01T09:00:00.000Z', last_trip: '2026-02-20T18:00:00.000Z',
      plates: [], fleets: ['egari'] },
    canonical: { driver_ext_id: 'drv-6', name: 'ALI HASSAN MOHAMMED', platform: 'uber', trips: 640,
      first_trip: '2024-11-02T06:00:00.000Z', last_trip: '2026-09-14T08:00:00.000Z',
      plates: ['L12615'], fleets: ['egari'] },
    shared_plates: [] },
  { alias_ext_id: 'drv-7', basis: 'similar_name', verdict: 'same', decided_by: 'operations', decided_at: '2026-09-12T08:00:00.000Z',
    alias: { driver_ext_id: 'drv-7', name: 'ROY OCDOL', platform: 'hotel', trips: 44,
      first_trip: '2025-06-01T06:00:00.000Z', last_trip: '2026-08-02T06:00:00.000Z',
      plates: ['L40971'], fleets: ['ecosine'] },
    canonical: { driver_ext_id: 'drv-3', name: 'Roy Vellespen Ocdol', platform: 'uber', trips: 512,
      first_trip: '2024-10-10T06:00:00.000Z', last_trip: '2026-09-14T07:00:00.000Z',
      plates: ['L40971'], fleets: ['ecosine'] },
    shared_plates: ['L40971'] },
  { alias_ext_id: 'drv-2', basis: 'similar_name', verdict: 'different', decided_at: '2026-09-01T08:00:00.000Z',
    decided_note: 'two brothers on one address — checked by phone 2026-09-01',
    alias: { driver_ext_id: 'drv-2', name: 'ASAD KHAN', platform: 'bolt', trips: 77,
      first_trip: '2026-01-04T06:00:00.000Z', last_trip: '2026-09-10T06:00:00.000Z',
      plates: ['L94178'], fleets: ['ecosine'] },
    canonical: { driver_ext_id: 'drv-1', name: 'ASAD KHAN KHAN', platform: 'uber', trips: 431,
      first_trip: '2025-03-03T06:00:00.000Z', last_trip: '2026-09-14T06:00:00.000Z',
      plates: ['L36397'], fleets: ['ecosine'] },
    shared_plates: [] },
];
const spEvidence = (p) => `${p.canonical.platform} filed \u201C${p.canonical.name}\u201D and `
  + `${p.alias.platform} filed \u201C${p.alias.name}\u201D. Every part of the shorter name `
  + `appears in the longer one (${p.alias.name.split(' ').length} of ${p.canonical.name.split(' ').length}), which is what one person filed twice usually looks like \u2014 `
  + 'and is also what two relatives look like. Nothing here proves it either way, which is why '
  + 'it is being asked rather than applied.';
const spPlateNote = (p) => (p.shared_plates.length
  ? `Both records have driven the same car: ${p.shared_plates.join(', ')}.`
  : 'The two records never drove the same car. That is usual in this fleet and proves nothing.');
/* The merge table's row behind a pair: what the server reads the evidence and
   the totals from. */
const spLink = (p) => ({ alias_ext_id: p.alias_ext_id, alias_platform: p.alias.platform, alias_name: p.alias.name,
  canonical_ext_id: p.canonical.driver_ext_id, canonical_platform: p.canonical.platform, canonical_name: p.canonical.name,
  basis: p.basis, evidence: spEvidence(p), phone_tail: null });
/* The record each account is on: the numbers mountPayMocks gives the same eight
   drivers, so "Join these records" opens on two that are there. */
const spRecord = (side) => { const m = /^(?:drv|y)-(\d)$/.exec(side.driver_ext_id); return { ...side, person_id: m ? 401 + Number(m[1]) : null }; };
const spOut = (p) => ({ ...p, alias: spRecord(p.alias), canonical: spRecord(p.canonical), evidence: spEvidence(p), why: mergeEvidence(spLink(p)), plate_note: spPlateNote(p),
  phone_tail: null, proposed_at: '2026-09-14T06:00:00.000Z', decided_by: p.decided_by || null, decided_at: p.decided_at || null,
  decided_note: p.decided_note || null, in_totals: countsAsOne(spLink(p)), hr_contradiction: hrAgainst(p.alias_ext_id) });
/* Every merge the two pages count: the phone pairs, and the names confirmed. */
const mockMerges = () => [...PHONE_LINKS, ...SP.filter((p) => p.verdict === 'same').map((p) => ({ ...spLink(p),
  canonical_key: p.canonical.name.toLowerCase(), first_seen_at: '2026-09-11T09:10:00.000Z', last_seen_at: '2026-09-14T09:10:00.000Z',
  confirmed_at: p.decided_at, confirmed_by: p.decided_by || null }))];
const mockReckoning = () => mergeReckoning(mockMerges(), { hr: { same: HR_SP.filter((p) => p.verdict === 'same').length } });
/* HR's proposals, in the queue's own shape — addressed by proposal_id and
   deliberately carrying no alias_ext_id, like the real route. */
const HR_SP = [{ proposal_id: 1, source: 'hr_roster', basis: 'hr_roster', verdict: null,
  decided_by: null, decided_note: null, phone_tail: null, proposed_at: null,
  employee: { fleet_id: 'ecosine', employee_id: 'D101', name: drivers[0] },
  accounts: [{ platform: 'uber', ext_id: 'drv-0' }, { platform: 'yango', ext_id: 'y-0' }],
  alias: { driver_ext_id: 'y-0', name: drivers[0].toUpperCase(), platform: 'yango', trips: 210,
    first_trip: '2025-11-02T06:00:00.000Z', last_trip: '2026-09-12T06:00:00.000Z', plates: ['L45235'], fleets: ['ecosine'] },
  canonical: { driver_ext_id: 'drv-0', name: drivers[0], platform: 'uber', trips: 877,
    first_trip: '2025-04-05T09:29:06.000Z', last_trip: '2026-09-13T13:45:50.000Z', plates: ['L45235'], fleets: ['ecosine'] },
  shared_plates: ['L45235'],
  evidence: `HR's roster (export of ${HR_UPLOADS[0].export_date}) files Uber account drv-0 and Yango `
    + `account y-0 under one employee, Ecosine employee D101 (${drivers[0]}). Each was matched by the `
    + 'platform id HR typed, never by a name. An employer\'s roster is strong evidence but it is not '
    + 'an identifier the platforms share — an id pasted into the wrong row joins two people — so '
    + 'nothing has been merged. This asks.',
  why: mergeEvidence({ basis: 'hr_roster' }), decided_at: null,
  plate_note: 'Both records have driven the same car: L45235.',
  hr_contradiction: hrAgainst('drv-7') }];

app.get('/api/same-person', (_req, r) => {
  /* COUNTS ONLY — what #drivers asks for to name the backlog beside its count,
     without pulling every pair and its evidence sentence onto the heaviest
     page in the product. */
  if (_req.query.counts) {
    return r.json({ pending: 7, confirmed: 272, rejected: 3,
      /* The spine's size travels with the backlog so a page can check its own
         row count against it — #drivers capped its query at 800 for months
         and quietly dropped three people the month the roster passed it. */
      people: 5, accounts: 7,
      by_basis: { same_name: 5, similar_name: 2, hr_roster: 1 },
      note: 'Pairs a rule proposed and nobody has answered. They fold nobody until somebody '
        + 'does — api/identity_links.js applies a link only where the basis is conclusive or '
        + 'a person confirmed it.' });
  }
  return r.json({
  pending: [...SP.filter((p) => !p.verdict).map(spOut), ...HR_SP.filter((p) => !p.verdict).map((p) => ({ ...p, alias: spRecord(p.alias), canonical: spRecord(p.canonical) }))],
  decided: [...SP.filter((p) => p.verdict).map(spOut), ...HR_SP.filter((p) => p.verdict).map((p) => ({ ...p, alias: spRecord(p.alias), canonical: spRecord(p.canonical) }))],
  hr_contradictions: HR_CONTRA.filter((c) => SP.find((p) => p.alias_ext_id === c.link.alias_ext_id)?.verdict !== 'different'),
  reconcile: mockReckoning(),
  hr_roster: { upload_id: HR_UPLOADS[0].id, export_date: HR_UPLOADS[0].export_date,
    withdrawn: 0, already_one_person: 0 },
  hr_note: `Pairs marked HR are from HR's list of ${saidDay(HR_UPLOADS[0].export_date)}. `
    + 'Answering merges nothing.',
  conclusive_bases: ['shared_phone', 'shared_email'],
  why: 'Records with the same phone or email are joined without asking.',
  refuted_note: 'Records with trips at the same time in two cars are never offered.',
  });
});

app.post('/api/same-person/decide', (req, r) => {
  if (req.body?.proposal_id != null) {
    const h = HR_SP.find((x) => x.proposal_id === Number(req.body.proposal_id));
    if (!h) return r.status(404).json({ error: 'no such HR proposal' });
    const hv = req.body.verdict;
    h.verdict = hv === 'undecided' ? null : hv;
    h.decided_by = hv === 'undecided' ? null : 'you';
    h.decided_at = hv === 'undecided' ? null : new Date().toISOString();
    return r.json({ ok: true, proposal_id: h.proposal_id, verdict: hv, source: 'hr_roster',
      applied_now: false, spine: null, effect: hv === 'same'
        ? 'Recorded: one driver, as HR says. Nothing was merged. The records stay apart until an admin adds the pair to the merge register.'
        : hv === 'different' ? 'Recorded: two drivers. HR\'s row for this employee probably carries somebody else\'s account.'
          : 'Reopened. The pair waits for an answer again.' });
  }
  const p = SP.find((x) => x.alias_ext_id === req.body?.alias_ext_id);
  if (!p) return r.status(404).json({ error: 'no such proposal' });
  const v = req.body?.verdict;
  p.verdict = v === 'undecided' ? null : v;
  p.decided_by = v === 'undecided' ? null : 'you';
  p.decided_at = v === 'undecided' ? null : new Date().toISOString();
  p.decided_note = v === 'different' ? 'ruled two people by you' : null;
  return r.json({ ok: true, alias_ext_id: p.alias_ext_id, verdict: v, applied_now: v === 'same', still_one_record: false, spine: null,
    effect: v === 'same' ? 'Recorded: one driver. The two records are joined on the driver pages now. The money and trip totals count them apart until an admin adds the pair to the merge register.'
      : v === 'different' ? 'Recorded: two drivers. This pair will not be proposed again.' : 'Reopened. The pair waits for an answer again.' });
});

app.get('/api/driver/territory', (req, r) => {
  const seed = idIndex(req.query.id);
  /* Over the driver's own bookings, so the pickups here are the bookings the
     other tabs count (Stage 5, 2026-12-25: this answered 317 pickups beside
     an Overview of 279 bookings). Eight areas by weight, the first taking
     what rounding leaves. */
  const D = dailyIn(req);
  const N = D.reduce((a, d) => a + d.trips, 0), C = D.reduce((a, d) => a + d.completed, 0);
  const share = (total, i) => Math.floor(total * [0, 0.17, 0.15, 0.13, 0.11, 0.09, 0.08, 0.06][i]);
  const parted = (total) => { const xs = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => share(total, i)); xs[0] = total - xs.reduce((a, b) => a + b, 0); return xs; };
  const pick = parted(N - 5), drop = parted(C - 3);
  const spots = [['Dubai Marina - Marina Walk', 25.077, 55.140], ['Downtown Dubai - Burj Park', 25.195, 55.274],
    ['Dubai International Airport - Terminal 3', 25.248, 55.353], ['Business Bay - Bay Square', 25.185, 55.271],
    ['Deira - Al Rigga', 25.266, 55.320], ['Jumeirah - Beach Road', 25.213, 55.245],
    ['Al Barsha - Mall of the Emirates', 25.118, 55.200], ['JLT - Cluster D', 25.070, 55.142]];
  r.json({
    pickups: spots.map(([addr, lat, lng], i) => ({ lat, lng, n: Math.max(1, Math.round(pick[i] * 0.31)),
      addr, avg_km: +rnd(6, 22).toFixed(1), avg_fare: +rnd(22, 88).toFixed(2) })),
    dropoffs: spots.slice().reverse().map(([addr, lat, lng], i) => ({ lat: lat + .01, lng: lng + .012, n: 40 - i * 4, addr })),
    /* PLC (2026-11-16): each area says how its pickups were placed, and what
       the ladder could not place is a row named by its reason — never
       "(unparsed)". `placement` is the caption's totals over every pickup. */
    areas: [...spots.map(([addr], i) => ({ area: addr.split(' - ')[0], n: pick[i],
      avg_km: +rnd(6, 22).toFixed(1), avg_fare: +rnd(22, 88).toFixed(2),
      by_basis: i === 0 ? { address: pick[0] - 11, address_name: 7, tracker: 4 }
        : i === 3 ? { address: pick[3] - 4, tracker: 4 } : { address: pick[i] } })),
    { area: null, reason: 'no_address+no_fix', unplaced: true, n: 5, avg_km: 9.4, avg_fare: 31.5,
      label: 'Not placed — no address, and no tracker fix within 5 minutes' }],
    placement: { total: N, placed: N - 5, tracker_window_min: 5,
      by_basis: [{ basis: 'address', label: 'from the address', n: N - 20 },
        { basis: 'address_name', label: 'named from the address text', n: 7 },
        { basis: 'tracker', label: "placed by the car's tracker at the request time", n: 8 }],
      unplaced: [{ reason: 'no_address+no_fix', label: 'no address, and no tracker fix within 5 minutes', n: 5 }] },
    /* Drop-offs the same way, over completed bookings (PLC, 2026-11-16). */
    dropoff_areas: [...spots.slice().reverse().map(([addr], i) => ({ area: addr.split(' - ')[0], n: drop[i],
      avg_km: +rnd(6, 22).toFixed(1), avg_fare: +rnd(22, 88).toFixed(2),
      by_basis: i === 1 ? { address: drop[1] - 7, tracker: 7 } : { address: drop[i] } })),
    { area: null, reason: 'no_address+no_fix', unplaced: true, n: 3, avg_km: 11.2, avg_fare: 36,
      label: 'Not placed — no address, and no tracker fix within 5 minutes' }],
    dropoff_placement: { total: C, placed: C - 3, tracker_window_min: 5,
      by_basis: [{ basis: 'address', label: 'from the address', n: C - 10 },
        { basis: 'tracker', label: "placed by the car's tracker at the drop-off time", n: 7 }],
      unplaced: [{ reason: 'no_address+no_fix', label: 'no address, and no tracker fix within 5 minutes', n: 3 }] },
    /* Waiting spots from the movement rollup (2026-11-24): minutes in the
       driver's own hours, split waiting online / parked, named. */
    idle: [{ lat: 25.253, lng: 55.365, area: 'Dubai International Airport', stopped_min: 412, wait_min: 351, ontrip_min: 20, offline_min: 41, days: 9 },
      { lat: 25.078, lng: 55.139, area: 'Dubai Marina', stopped_min: 205, wait_min: 60, ontrip_min: 10, offline_min: 135, days: 6 },
      { lat: 25.196, lng: 55.276, area: 'Downtown Dubai', stopped_min: 64, wait_min: 64, ontrip_min: 0, offline_min: 0, days: 3 }],
    idle_absent: null,
    /* One cluster on a map beside a table of 139 pickups across 25 areas is not
       a contradiction — most channels report no coordinate — but the page could
       not say so, and its "no positioned trips" note fired only at zero. */
    coverage: { bookings: N, positioned: Math.round(N * 0.31), addressed: Math.round(N * 0.62), positioned_pct: 31,
      unpositioned_platforms: ['uber'] },
  });
});

/* One driver's movement over the window (2026-11-24), read from the
   movement rollup: where the time went, per half-km cell and area, and
   pickups and drop-offs placed by Uber's job stages and the tracker. */
app.get('/api/driver/movement', (req, r) => {
  const seed = idIndex(req.query.id);
  const places = [['Dubai International Airport', 25.253, 55.365], ['Dubai Marina', 25.078, 55.139], ['Downtown Dubai', 25.196, 55.276],
    ['Business Bay', 25.185, 55.271], ['Deira', 25.266, 55.320], ['Al Barsha', 25.118, 55.200], [null, 25.150, 55.300]];
  const cells = [];
  places.forEach(([area, lat, lng], i) => {
    for (let k = 0; k < 6; k += 1) {
      const w = Math.max(0, 300 - i * 45 - k * 40);
      cells.push({ lat: +(lat + (k % 3) * 0.005).toFixed(4), lng: +(lng + Math.floor(k / 3) * 0.005).toFixed(4), area,
        stopped_min: Math.round(w * 0.8), wait_min: Math.round(w * 0.6), stopped_ontrip_min: Math.round(w * 0.05),
        parked_offline_min: Math.round(w * 0.8) - Math.round(w * 0.6) - Math.round(w * 0.05), moving_empty_min: 30 + k * 5, moving_seat_unknown_min: k * 3,
        with_passenger_min: 50 + i * 4, online_min: w + 80, ontrip_min: 60, offline_min: Math.round(w * 0.2),
        km: +(12 + k * 2.5).toFixed(1), km_with_passenger: +(6 + k).toFixed(1), fixes: 40 + k * 8, days: 4 + (k % 3) });
    }
  });
  /* The driver's own worked days (they were ten fixed days of November beside
     tabs that end today), and a tracker that went quiet three working days
     ago: those days were worked and driven, and nobody measured them. */
  const D = dailyIn(req);
  const days = D.map((d, i) => {
    const day = d.day;
    if (i >= D.length - 3) {
      return { day, plates: ['L46174'], sources: [], online_min: 540, ontrip_min: 240, seen_min: 0, unseen_online_min: 540, stopped_min: 0,
        parked_quiet_min: 0, moving_empty_min: 0, moving_seat_unknown_min: 0, with_passenger_min: 0, wait_min: 0, parked_offline_min: 0, km: 0,
        km_with_passenger: 0, fixes: 0, pickups: d.trips, pickups_placed: Math.max(0, d.trips - 1), dropoffs: d.completed, dropoffs_placed: d.completed,
        absent: 'the tracker reported no position in their hours', partial: i === D.length - 1, failed: false };
    }
    return { day, plates: ['L46174'], sources: ['cabman'], online_min: 540 + i * 10, ontrip_min: 240, seen_min: 500 + i * 8,
      unseen_online_min: 40 + (i % 3) * 10, stopped_min: 260, parked_quiet_min: i % 2 ? 66 : 0, moving_empty_min: 120,
      moving_seat_unknown_min: 10, with_passenger_min: 210, wait_min: 150 + seed * 3, parked_offline_min: 40,
      km: +(d.km * 1.6).toFixed(1), km_with_passenger: d.km, fixes: 1400, pickups: d.trips, pickups_placed: Math.max(0, d.trips - 1), dropoffs: d.completed, dropoffs_placed: d.completed,
      absent: null, partial: false, failed: false };
  });
  const sum = (k) => days.reduce((a, d) => a + d[k], 0);
  const points = [];
  places.slice(0, 6).forEach(([, lat, lng], i) => {
    for (let k = 0; k < 8 - i; k += 1) {
      points.push({ kind: 'pickup', platform: 'uber', lat: +(lat + k * 0.002).toFixed(5), lng: +(lng - k * 0.002).toFixed(5),
        basis: k % 4 ? 'uber_stage' : 'seat', gap_s: k % 4 ? 20 + k * 10 : null, at: `${days[k % days.length].day}T0${k % 9}:15:00Z`, day: days[k % days.length].day });
      points.push({ kind: 'dropoff', platform: k % 3 ? 'uber' : 'hotel', lat: +(lat + 0.01 + k * 0.002).toFixed(5), lng: +(lng + 0.012).toFixed(5),
        basis: k % 3 ? 'uber_stage' : 'booking', gap_s: k % 3 ? 35 : null, at: null, day: days[k % days.length].day });
    }
  });
  r.json({
    coverage: { from: req.query.from || dayISO(DAYS), to: req.query.to || dayISO(0), floor: '2026-08-21', built_from: '2026-09-01',
      built_to: dayISO(0), built_at: new Date().toISOString(), days_in_window: DAYS + 1, days_before_floor: 0, days_not_built: 0, days_after_today: 0, absent: null },
    totals: Object.fromEntries(['online_min', 'ontrip_min', 'seen_min', 'unseen_online_min', 'stopped_min', 'parked_quiet_min',
      'moving_empty_min', 'moving_seat_unknown_min', 'with_passenger_min', 'wait_min', 'parked_offline_min', 'fixes', 'pickups',
      'pickups_placed', 'dropoffs', 'dropoffs_placed'].map((k) => [k, sum(k)])
      .concat([['km', Math.round(sum('km') * 10) / 10], ['km_with_passenger', Math.round(sum('km_with_passenger') * 10) / 10], ['days', days.length], ['days_moving', days.filter((d) => d.fixes).length], ['days_failed', 0]])),
    points_summary: { pickups: sum('pickups'), pickups_placed: sum('pickups_placed'), pickups_by: { uber_stage: 90, seat: 30 },
      dropoffs: sum('dropoffs'), dropoffs_placed: sum('dropoffs_placed'), dropoffs_by: { uber_stage: 87, booking: 43 } },
    cells,
    areas: places.map(([area], i) => ({ area, stopped_min: 900 - i * 120, wait_min: 700 - i * 100, stopped_ontrip_min: 40, parked_offline_min: 160 - i * 20,
      moving_empty_min: 200, moving_seat_unknown_min: 20,
      with_passenger_min: 300 - i * 20, online_min: 1200 - i * 100, ontrip_min: 400, offline_min: 90, km: 120 - i * 10, km_with_passenger: 60,
      fixes: 900, days: 8, cells: 6 })),
    points, days,
    basis: 'Built per day from the day page\u2019s own reading (the car that was the driver\u2019s and when, one tracker per car).',
  });
});

/* One driver's movement, granular (2026-11-24): every stop and drive the
   rollup kept, the places the stops group into, and the route as pieces of
   one state each — the shape /api/driver/movement/track answers. */
app.get('/api/driver/movement/track', (req, r) => {
  const P = [['Dubai International Airport', 25.2532, 55.3657], ['Al Garhoud', 25.2410, 55.3480], ['Deira', 25.2660, 55.3200],
    ['Business Bay', 25.1850, 55.2710], ['Downtown Dubai', 25.1960, 55.2760], ['Dubai Marina', 25.0780, 55.1390]];
  const days = []; const stops = []; const drives = []; const routes = [];
  const worked = dailyIn(req).map((d) => d.day);
  const read = worked.slice(0, -3).slice(-7), quiet = worked.slice(-3); // the tracker went quiet three working days ago
  for (let i = 0; i < 7; i += 1) {
    const day = read[i];
    let m = 420 + i * 5; let seq = 0; let kmDay = 0; let stopped = 0;
    const order = [0, 1, 3, 4, 2, 0].map((k) => P[(k + i) % P.length]);
    order.forEach(([area, lat, lng], k) => {
      const minutes = k === 0 ? 55 : 15 + ((k * 13 + i * 7) % 50);
      const wait = k % 3 === 0 ? minutes : Math.round(minutes * 0.6); const job = k % 3 === 1 ? Math.round(minutes * 0.3) : 0;
      stops.push({ day, seq: seq++, kind: 'stop', s_min: m, e_min: m + minutes, minutes, plate: 'L46174', source: 'cabman',
        lat, lng, area, km: null, wait_min: wait, ontrip_min: job, offline_min: Math.max(0, minutes - wait - job), inferred: k === 0 && i % 2 === 0 });
      stopped += minutes; m += minutes;
      const next = order[k + 1];
      if (next) {
        const dur = 18 + ((k + i) % 4) * 6; const pax = k % 2 === 0;
        const pts = Array.from({ length: 6 }, (_, j) => [+(lat + (next[1] - lat) * j / 5 + Math.sin(j) * 0.004).toFixed(5),
          +(lng + (next[2] - lng) * j / 5 + Math.cos(j) * 0.004).toFixed(5)]);
        const km = +(Math.hypot((next[1] - lat) * 111, (next[2] - lng) * 101) * 1.3).toFixed(1);
        kmDay += km;
        drives.push({ day, seq: seq++, kind: 'drive', s_min: m, e_min: m + dur, minutes: dur, plate: 'L46174', source: 'cabman', lat, lng, area,
          to_lat: next[1], to_lng: next[2], to_area: next[0], km, km_with_passenger: pax ? km : 0, passenger: pax ? 'with a passenger' : 'empty',
          passenger_min: pax ? dur : 0, inferred: false });
        routes.push({ day, state: pax ? 'passenger' : (k === 3 ? 'seat_unknown' : 'empty'), plate: 'L46174', s: m, e: m + dur, km, points: pts });
        m += dur;
      }
    });
    days.push({ day, stops: order.length, drives: order.length - 1, silences: i === 3 ? 1 : 0, km: +kmDay.toFixed(1), stopped_min: stopped,
      first_min: 420 + i * 5, last_min: m, plates: ['L46174'], pieces: order.length - 1 });
  }
  quiet.forEach((day) => days.push({ day, stops: 0, drives: 0, silences: 0, km: 0, stopped_min: 0, first_min: null, last_min: null, plates: ['L46174'], pieces: 0,
    absent: 'the tracker reported no position in their hours' }));
  const parking = P.map(([area, lat, lng], k) => ({ lat, lng, area, visits: 7 - k, days: 7 - k, first_day: days[0].day, last_day: days[6].day,
    minutes: 420 - k * 50, wait_min: 300 - k * 40, ontrip_min: 20, offline_min: 100 - k * 10, nights: k === 5 ? 3 : 0,
    usual_from_min: 420 + k * 60, usual_to_min: 470 + k * 60, inferred_visits: k === 0 ? 3 : 0 }));
  /* A second spot in one area, 400 metres from the first: the table is by
     area, and an area with two spots is one row. */
  parking.push({ ...parking[1], lat: 25.2446, lng: 55.3505, visits: 2, days: 2, minutes: 95, wait_min: 40, ontrip_min: 5, offline_min: 50, nights: 0,
    usual_from_min: 780, usual_to_min: 825, inferred_visits: 0 });
  r.json({ from: req.query.from || days[0].day, to: req.query.to || days[6].day, absent: null, days, stops, drives, parking, routes,
    fixes_read: 980, fixes_capped: false,
    basis: 'The path is the tracker’s own fixes inside the hours the car was the driver’s, one tracker per car.' });
});

/* The same bookings again, counted by what they have in common, so the counts
   here add up to the driver's bookings and the fares to his Gross Revenue. */
app.get('/api/driver/mix', (req, r) => {
  const all = tripsOf(req);
  const by = (f) => { const m = new Map();
    for (const t of all) { const k = f(t), g = m.get(k) || { label: k, n: 0, revenue: 0, priced: 0 }; g.n++; if (t.price != null) { g.revenue += t.price; g.priced++; } m.set(k, g); }
    return [...m.values()].map((g) => ({ label: g.label, n: g.n, revenue: +g.revenue.toFixed(2), avg_fare: g.priced ? +(g.revenue / g.priced).toFixed(1) : null })).sort((x, y) => y.n - x.n); };
  const BANDS = [[3, '0–3 km'], [7, '3–7 km'], [15, '7–15 km'], [30, '15–30 km'], [60, '30–60 km'], [Infinity, '60 km+']];
  const ord = (label) => BANDS.findIndex((x) => x[1] === label) + 1;
  r.json({ distance: by((t) => BANDS.find((x) => t.distance_km < x[0])[1]).map((g) => ({ ...g, ord: ord(g.label) })).sort((x, y) => x.ord - y.ord),
    product: by((t) => t.product), payment: by((t) => t.payment_type), status: by((t) => t.status), platform: by((t) => t.platform) });
});

app.get('/api/driver/earnings', (req, r) => {
  const i = idIndex(req.query.id);
  r.json({
    components: [{ category: 'net_fare', parent: 'earnings', amount: 8420 - i * 400, currency: 'AED' },
      { category: 'tip', parent: 'earnings', amount: 286 - i * 20, currency: 'AED' },
      { category: 'promotion', parent: 'earnings', amount: 410, currency: 'AED' },
      { category: 'toll_reimbursement', parent: 'reimbursements', amount: 132, currency: 'AED' },
      { category: 'cash_collected', parent: 'payouts', amount: -1600, currency: 'AED' }],
    periods: Array.from({ length: 4 }, (_, w) => ({ platform: 'uber',
      period_start: dayISO(7 * (w + 1)), period_end: dayISO(7 * w),
      trips: 62 - w * 4, hours_online: 58.2 - w, hours_on_trip: 33.4 - w,
      earnings: 2350 - w * 120, cash_earnings: 400, acceptance_rate: .91, cancellation_rate: .04, rating: 4.88,
      // See /api/drivers/performance above: whole weeks, none displaced.
      period_days: 7, days_used: 7, counted: 2350 - w * 120, clipped: false,
      first_day_used: dayISO(7 * (w + 1)), last_day_used: dayISO(7 * w) })),
    /* The caption's own total, computed where the rows are. It used to be added
       up on the page from periods whose `counted` covered the WHOLE payout
       period, so the tile read reported_earnings 5,053.67 beside a caption
       saying "AED 6,592 counted across 11 statement(s)". */
    counted_total: [0, 1, 2, 3].reduce((a, w) => a + (2350 - w * 120), 0),
    counted_periods: 4, counted_clipped: 0,
    tips: 286 - i * 20, fare: 8420 - i * 400, tip_pct: +(((286 - i * 20) / (8420 - i * 400)) * 100).toFixed(2),
    /* CAL-M1b: the running Uber week's REST tail, left out and named; empty here. */
    running_week: null,
    /* The statement's own split, per day rather than per payout period. The
       endpoint read this table for tips alone and joined it on driver_ext_id,
       which the table leaves null — its identity is the name — so every one of
       these came back empty on the real API until the join was fixed. */
    statement_days: 24, statement_cash: 1840 - i * 60, statement_gross: 9600 - i * 420,
    statement_fees: -1180 + i * 40, statement_salik: 214 - i * 8,
  });
});

app.get('/api/driver/quality', (req, r) => {
  const i = idIndex(req.query.id);
  /* The reasons add up to the cancellations the other tabs count. */
  const lost = dailyIn(req).reduce((a, d) => a + d.cancelled, 0), rider = Math.ceil(lost * 0.7);
  r.json({
    // Which platform said it: the four channels do not share a status
    // vocabulary, so a bare status with no platform beside it is ambiguous.
    cancels: [{ platform: 'uber', status: 'rider_cancelled', n: rider, pct: +(100 * rider / lost).toFixed(1) },
      { platform: 'bolt', status: 'client_did_not_show', n: lost - rider, pct: +(100 * (lost - rider) / lost).toFixed(1) }].filter((c) => c.n),
    cancel_daily: dailyIn(req).map((d) => ({ day: d.day, cancelled: d.cancelled, trips: d.trips })),
    /* One of them is the tracker complaining about its own wiring, marked as
       such by the server so the tile above does not count it as this person's
       driving. */
    alerts: [{ alert_type: 'Harsh Braking', n: 41 + i * 3, latest: new Date().toISOString(), device: false },
      { alert_type: 'Overspeed', n: 26 + i * 2, latest: new Date().toISOString(), device: false },
      { alert_type: 'Harsh Acceleration', n: 14, latest: new Date().toISOString(), device: false },
      { alert_type: 'Harsh Cornering', n: 6, latest: new Date().toISOString(), device: false },
      { alert_type: 'Main Power Lost', n: i === 1 ? 18 : 0, latest: new Date().toISOString(), device: true }],
    /* The distance on the days the alert feed was up — the only denominator
       this rate may have. See api/alert_coverage_sql.js. */
    alert_km: 3410 - i * 240, alerts_per_100km: +(((87 + i * 5) / (3410 - i * 240)) * 100).toFixed(1),
    alerts_per_100km_absent: null, device_alerts: i === 1 ? 18 : 0,
    /* Journeys the telematics feed recorded on the cars this person held. 0
       means the feed never saw them, which is why a rate of 0.0 would be a
       lie rather than a clean record; null means no custody row places them
       in a car at all. */
    telematics_journeys: i === 4 ? 0 : 120 - i * 9,
    alert_coverage: alertCoverage(30),
    /* What the fleet does, so a rate has something to be high AGAINST. The page
       painted this critical from a hardcoded 5/15 scale under a sub-label
       reading "comparable across drivers" — comparable to a constant. */
    fleet_alerts_per_100km: 2.6, fleet_alert_km: 184200, fleet_alerts: 4790,
    fleet_device_alerts: 604,
  });
});

/* THE SAME WORK, BOOKING BY BOOKING. The list used to be 640 rides of its own,
   beside a page that said 286: the practice driver's bookings are now the days
   of dailyIn() taken apart, and their fares add up to the Gross Revenue of the
   statement, so every tab of this driver tells one story here as it does on the
   real routes. One ride in seven waits for Uber's fare, one day in eleven has a
   day figure that a finer report replaced, one in seven no day figure at all:
   the three things the Gross Revenue cell can say. Paged like the real one. */
const tripsMade = new Map();
const tripsOf = (req) => {
  const seed = idIndex(req.query.id), d = dailyIn(req), key = [seed, d.length, d[0]?.day, d.at(-1)?.day, req.query.from, req.query.to].join('|');
  if (tripsMade.has(key)) return tripsMade.get(key);
  const FROM_TO = [['Dubai Marina', 'Marina Walk - Dubai Marina - Dubai - United Arab Emirates'], ['Downtown Dubai', 'Sheikh Mohammed bin Rashid Blvd - Downtown Dubai - Dubai - United Arab Emirates'],
    ['Deira', 'Al Rigga Rd - Deira - Dubai - United Arab Emirates'], ['Dubai International Airport', 'Terminal 3 - Dubai International Airport - Dubai - United Arab Emirates'],
    ['Business Bay', 'Bay Square - Business Bay - Dubai - United Arab Emirates'], ['Al Barsha', 'Sheikh Zayed Rd - Al Barsha - Dubai - United Arab Emirates']];
  const all = []; let n = 0;
  for (const x of d) {
    for (let i = 0; i < x.trips; i++, n++) {
      const lost = i < x.cancelled, at = Date.parse(`${x.day}T02:30:00Z`) + i * 48 * 60e3 + (n % 7) * 60e3;
      const platform = n % 9 === 0 ? 'yango' : 'uber', waiting = !lost && platform === 'uber' && n % 7 === 3;
      const [f, t] = [FROM_TO[n % 6], FROM_TO[(n * 5 + 3) % 6]];
      all.push({ platform, external_id: `t-${seed}-${n}`, requested_at: new Date(at).toISOString(), ended_at: lost ? null : new Date(at + (14 + (n % 23)) * 60e3).toISOString(),
        plate: plates[(seed + (n % 40 === 0 ? 1 : 0)) % plates.length], pickup_addr: f[1], dropoff_addr: t[1], pickup_area: f[0], dropoff_area: t[0],
        distance_km: +(x.km / x.trips).toFixed(1), duration_s: null,
        /* `status` is each platform's own word; `outcome` is the one meaning. */
        status: lost ? 'rider_cancelled' : 'completed', outcome: lost ? 'not_completed' : 'completed', is_booking: true, has_fare: !lost && !waiting,
        product: ['Electric', 'Comfort', 'Black'][n % 3], payment_type: ['braintree', 'cash', 'apple_pay', 'cash', 'braintree'][n % 5], price: null, currency: 'AED', local_day: x.day,
        w: 1 + (n % 5) / 4 });
    }
  }
  const gross = grossOf(req), sold = all.filter((t) => t.has_fare), W = sold.reduce((a, t) => a + t.w, 0); let left = gross;
  sold.forEach((t, i) => { t.price = i === sold.length - 1 ? +left.toFixed(2) : +((gross * t.w) / W).toFixed(2); left -= t.price; });
  all.forEach((t) => { delete t.w; });
  all.reverse();
  tripsMade.set(key, all);
  return all;
};
app.get('/api/driver/trips', (req, r) => {
  const all = tripsOf(req), TOTAL = all.length;
  const limit = Math.min(+req.query.limit || 200, 1000);
  const offset = Math.max(0, +req.query.offset || 0);
  const rows = all.slice(offset, offset + limit);
  /* One entry per (platform, day) of the WINDOW, not of the page, as the real
     route has it. */
  const seen = new Map();
  for (const t of all) {
    const k = `${t.platform}|${t.local_day}`;
    const d = seen.get(k) || { platform: t.platform, day: t.local_day, trips: 0, priced: 0,
      earnings: null, cash_earnings: null, grain_reason: null };
    d.trips += 1; if (t.price != null) d.priced += 1;
    seen.set(k, d);
  }
  const days = [...seen.values()].map((d, i) => (i % 11 === 10
    ? { ...d, grain_reason: 'not counted here — 7-day report of 24 Aug to 30 Aug, and this provider '
        + 'also filed a per-day report for this day. The daily one is what reconciles to the bank, '
        + 'so counting both would state the same money twice.' }
    : i % 7 === 6
      ? d                                     // a day nothing reported at all
      : { ...d, earnings: +(d.trips * (38 + (i % 9) * 6.4)).toFixed(2), cash_earnings: 0 }));
  r.json({ rows, total: TOTAL, shown: rows.length, offset, limit, days,
    truncated: offset + rows.length < TOTAL });
});

app.get('/api/driver/custody', (req, r) => {
  // 60 of 256 rows reached the Activity tab with nothing saying so.
  const rows = dailyIn(req).slice().reverse().map((d) => ({
    day: d.day, plate: d.plates, platform: 'uber', trips: d.trips, km: d.km, revenue: d.revenue,
    first_trip_at: d.first_trip_at, last_trip_at: d.last_trip_at, is_primary: true,
  }));
  r.json({ rows, total: rows.length, shown: rows.length, truncated: false });
});


/* ── per-vehicle detail fixtures ─────────────────────────────────────────── */
const vehSpec = [['Tesla','Model Y',2023,'White'],['BYD','Han EV',2024,'Black'],['Tesla','Model 3',2022,'Blue'],
  ['Lexus','ES 300h',2023,'Silver'],['Tesla','Model Y',2023,'Grey'],['BYD','Han EV',2024,'White'],
  ['Tesla','Model Y',2024,'Black'],['Toyota','Camry',2022,'White']];
const pIndex = (pl) => Math.max(0, plates.indexOf(String(pl || '').toUpperCase().replace(/[\s-]+/g, '')));

const vDaily = (plate) => {
  const i = pIndex(plate), out = [];
  for (let b = DAYS; b >= 0; b--) {
    const idle = (b + i) % 9 === 0;                      // reports a fix, earns nothing
    const trips = idle ? 0 : 8 + Math.round(rnd(0, 10));
    const km = trips * rnd(8, 15);
    out.push({ day: dayISO(b), trips, cancelled: trips && b % 6 === 0 ? 1 : 0,
      km: trips ? +km.toFixed(1) : null, revenue: trips ? +(km * rnd(2.2, 3.2)).toFixed(2) : null,
      drivers: trips ? 1 : 0, fixes: 200 + Math.round(rnd(0, 80)),
      top_speed: Math.round(rnd(88, 132)), fuel_level: Math.round(rnd(35, 98)),
      alerts: Math.round(rnd(0, 6)), drivers_named: drivers[(i + b) % drivers.length],
      temp_max: +rnd(33, 44).toFixed(1), is_holiday: false, holiday_name: null });
  }
  return out;
};

app.get('/api/vehicles/directory', (_, r) => r.json(plates.map((pl, i) => ({
  plate: pl, trips: i === 6 ? 0 : 470 - i * 44, days: i === 6 ? 0 : 27 - i,
  /* The VIN, and which channels filed it — the three states the page draws
     differently, so a browser smoke run exercises all of them rather than the
     happy one. A VIN is 17 characters; these are shaped like real ones.

       i === 3   no VIN at all: the car the "Cars, by VIN" tile counts as
                 neither identified nor ruled out
       i === 5   filed by BOTH channels, which is the identity claim two
                 providers agree on and the tile calls out separately
       others    one channel only */
  vin: i === 3 ? null : `LC0CE6CD${i}R72378${10 + i}`,
  /* vin_channels is the channels that FILED a VIN, which is a smaller set than
     the channels holding a record — and distinct_vins is how many different
     ones they filed. Two channels and one VIN is agreement; two channels and
     two VINs is a contradiction the page draws in red rather than resolving.
     i === 2 is that case, so a browser smoke run reaches it. */
  vin_channels: i === 3 ? [] : (i === 5 || i === 2) ? ['uber', 'yango'] : ['uber'],
  distinct_vins: i === 3 ? 0 : i === 2 ? 2 : 1,
  // A car that drove and took no booking — the bucket that used to be hidden
  // inside "Earning".
  telematics_journeys: i === 6 ? 38 : Math.round((470 - i * 44) * 1.3),
  telematics_km: i === 6 ? 512 : Math.round((6100 - i * 420) * 1.25),
  days_moved: i === 6 ? 12 : 27 - i, priced_trips: i === 6 ? 0 : 40 - i * 3,
  last_movement: new Date(Date.now() - i * 72e5).toISOString(),
  current_driver_id: i === 6 ? null : `drv-${i}`,
  // How stale the last fix is, so "no movement" and "no tracker" read apart.
  fix_age_min: i === 6 ? 41000 : i * 7,
  /* Most cars have a payout and no fare — the production shape, where Uber is
     most of the work and publishes no fare per trip. Two carry a fare too, and
     the idle one carries neither, so all three empty states are reachable. */
  km: i === 6 ? null : 6100 - i * 420,
  revenue: i === 1 || i === 4 ? 15800 - i * 1100 : null,
  /* `payout` is the CHOSEN payout and `attributed` the raw one, and on the two
     cars that also carry a fare they differ — that is the Yango shape the
     endpoint exists to keep out of two columns at once: a channel that prices
     every booking AND pays out weekly is counted on its fares, so its payout
     is in `attributed` and not in `payout`. A mock where the two are always
     equal cannot render the asterisk the table puts on the difference. */
  payout: i === 6 ? null : 12400 - i * 900,
  attributed: i === 6 ? null : (12400 - i * 900) + (i === 1 || i === 4 ? 640 : 0),
  payout_days: i === 6 ? 0 : Math.max(1, 27 - i),
  attributed_days: i === 6 ? 0 : Math.max(1, 27 - i) + (i === 1 || i === 4 ? 1 : 0),
  fares_platforms: i === 1 || i === 4 ? ['hotel', 'yango'] : [],
  /* Uber's own fee taken off `revenue` (FIX-STATUS UNS): none in this fixture. */
  fares_uber_fee: null,
  payout_platforms: i === 6 ? [] : ['uber'],
  payout_even_split: i === 3,
  drivers: i === 6 ? 0 : 1 + (i % 3), platforms: 1 + (i % 2),
  last_trip: i === 6 ? null : new Date(Date.now() - i * 72e5).toISOString(),
  fleet_id: i % 3 ? 'ecosine' : 'egari',
  make: vehSpec[i][0], model: vehSpec[i][1], year: vehSpec[i][2],
  last_fix: i === 7 ? new Date(Date.now() - 38 * 36e5).toISOString() : new Date(Date.now() - i * 6e4).toISOString(),
  /* The tracker's state in the server's one vocabulary (FIXLIST V6) — moving,
     standing, quiet — with the device's own word beside it and which tracker
     said it. Derived from the same single rnd() draw as before, so the pinned
     random stream every frozen page reads is not moved. */
  ...((sp) => ({ speed: sp, status: i === 7 ? 'quiet' : sp > 3 ? 'moving' : 'standing',
    device_status: i % 3 === 0 ? 'Engaged' : 'Active', tracker_source: i % 3 ? 'cabman' : 'fms' }))(
    i % 3 ? Math.round(rnd(0, 70)) : 0),
  stale: i === 7,
  /* The last booking EVER (FIXLIST V4): the idle car last earned 41 days ago,
     outside any window the page asks for. CABMAN movement days (V3): the idle
     car moved on 3 of them with no booking. */
  last_trip_ever: i === 6 ? new Date(Date.now() - 41 * 864e5).toISOString()
    : new Date(Date.now() - i * 72e5).toISOString(),
  cab_days_moved: i === 6 ? 3 : 0,
  doc_expired_undated: false,
  soonest_expiry: new Date(Date.now() + (i === 1 ? -12 : 5 + i * 14) * 864e5).toISOString(),
  doc_days_left: i === 1 ? -12 : 5 + i * 14,
  /* The safety rate comes from the endpoint now, over the days the alert feed
     covered — alert_km, not km. Divided in the browser it was a 16-day
     numerator over a 30-day denominator whenever the feed had a hole. */
  /* `alerts` is the DRIVING count. Car 2's every event is its own tracker
     losing power — the shape of L38439 and L39421 on production, which were
     ranked the fleet's two cleanest cars — so its rate is null with the
     server's reason rather than the 0.0 that made them look spotless, and its
     safety tab has to agree with that everywhere it draws a figure. */
  alerts: i === 2 ? 0 : 120 - i * 11,
  alert_km: i === 6 ? null : Math.round((6100 - i * 420) * 0.73),
  alerts_per_100km: (i === 6 || i === 2) ? null
    : Math.round(((120 - i * 11) / Math.round((6100 - i * 420) * 0.73)) * 1000) / 10,
  alerts_per_100km_absent: i === 6
    ? 'no distance was measured in a car the alert feed watched, on the days it covered'
    : i === 2
      ? 'not measured — all 87 alerts on this vehicle are the tracker reporting its own power '
        + 'loss, so nothing here measures driving'
      : null,
  /* The hardware half. Car 4 has a box that keeps losing power, so the rate
     beside it is visibly over the driving events alone rather than over
     everything the tracker said; car 2 is the extreme of the same thing. */
  device_alerts: i === 4 ? 27 : i === 2 ? 87 : 0,
  alert_days: 22, alert_window_days: 30,
  current_driver: i === 6 ? null : drivers[i],
  driver_as_of: new Date().toISOString(),
  /* Set aside by the tracker roster (FIXLIST C18): none of the mock's cars. */
  set_aside: null,
}))));

/* #feeds — every car Uber lists as active, green or red per feed.
   ─────────────────────────────────────────────────────────────────────────
   Shaped like api/feed_routes.js and SYNTHETIC throughout: Q-prefixed plates,
   test names and +999 numbers, none of them anybody's. One car for each state
   the page draws differently — both feeds current, both silent, never
   reported, an Egari car with no CABMAN account (but FMS seat counts), two drivers assigned
   in Uber, a custody driver, a driver with no phone, and a car nobody is
   known to drive — so every branch of the cell renderers is on screen. */
/* The money workbook (api/money_export_routes.js): a small real .xlsx, so a
   browser test that clicks the button saves a file Excel can open. Synthetic
   people only. */
app.get('/api/export/money.xlsx', (req, r) => {
  const wb = new Workbook();
  const rm = wb.sheet('Read me');
  rm.text(`Cash and money — Ecosine & Egari — ${req.query.from || 'this month'}`, 'title');
  const cc = wb.sheet('Cash to collect');
  cc.header(['Driver', 'Mobile', 'To hand in (AED)'], ['text', 'text', 'money']);
  cc.row(['Test Driver 2', '+971 50 000 0002', 110.5]);
  const buf = wb.toBuffer();
  r.set('Cache-Control', 'private, no-store');
  r.set('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  r.set('content-disposition', 'attachment; filename="cash-and-money-mock.xlsx"');
  r.end(buf);
});
/* The Messages page (api/sms_routes.js). Synthetic people and numbers only:
   a real driver's mobile never enters a fixture. */
const SMS_WHY = {
  number_shared: 'This number is also on another person’s record, so it may not be theirs.',
  channel_not_collected: 'The bookings of every platform this driver took cash on yesterday could not be read, so there is no certain amount to ask for. Cash on a platform that was read is always asked for.',
  driver_not_certain: 'The evidence does not name exactly one driver on fresh information.',
  card_sheet_not_ready: 'The card payments sheet still did not include the day by 20:00 Dubai, so no reminder was sent: an amount with that day’s card payments left in would ask drivers for cash they no longer hold.',
  dry_run: 'Dry run: decided and written here, not sent. Set “today’s trip goal” to On in Access → Settings to send them.',
};
app.get('/api/sms/log', (req, r) => {
  const at = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const row = (id, o) => ({ id, kind: 'cash_deposit', status: 'sent', hold_reason: null, person_id: id, person_name: `Test Driver ${id}`,
    user_id: null, user_email: null, fleet_id: 'ecosine', destination: `97150000000${id}`, sender: 'ECOSINE',
    message_text: 'Please deposit AED 110.50 of Uber cash you received yesterday. Talk to your supervisor on WhatsApp.',
    not_before: null, provider_status: 'Delivered', cost: 0.095, error: null, plate: null, trip_start: null, trip_end: null,
    business_day: '2026-08-04', detail: { amount: 110.5, source: 'uber' }, created_at: at(id), sent_at: at(id), why: null, ...o });
  const day = (back) => new Date(Date.now() + 4 * 3600e3 - back * 864e5).toISOString().slice(0, 10);
  const staff = req.query.group === 'staff';
  const all = staff ? [
    row(5, { kind: 'reset_code', person_id: null, person_name: null, user_id: 1, user_email: 'owner@example.test', message_text: null,
      detail: null, business_day: null }),
  ] : [
    row(2, { business_day: day(1) }),
    row(3, { status: 'held', hold_reason: 'number_shared', why: SMS_WHY.number_shared, provider_status: null, cost: null, sent_at: null, business_day: day(1) }),
    row(4, { kind: 'trip_register', status: 'queued', message_text: 'Please Register your trip from Al Garhoud to Deira - 12 km with your supervisor - ADMIN.',
      plate: 'A12345', trip_start: at(6), trip_end: at(5.4), not_before: at(-4), provider_status: null, cost: null, sent_at: null,
      detail: { source: 'fms_trip', tier: 'bracketed', km: 12, phone_source: 'uber' } }),
    row(6, { kind: 'cash_receipt', message_text: 'We received AED 200.00 in cash from you. Thank you.', detail: { amount: 200, source: 'uber' }, provider_status: null, business_day: null }),
  ];
  const rows = all.filter((x) => !req.query.kind || x.kind === req.query.kind);
  const n = (f) => all.filter(f).length;
  const back = Number(req.query.days) || null;
  const run = (id, d, o) => ({ id, kind: 'cash_run', status: 'sent', hold_reason: null, fleet_id: null, business_day: day(d), created_at: at((d - 1) * 24 + 1), why: null, ...o });
  r.json({
    rows, total: rows.length,
    range: back ? { from: day(back - 1), to: day(0), days: back } : { from: req.query.from || null, to: req.query.to || null, days: null },
    counts: { sent: n((x) => x.status === 'sent'), delivered: n((x) => x.provider_status === 'Delivered'), no_report: n((x) => x.status === 'sent' && !x.provider_status),
      held: n((x) => x.status === 'held'), queued: n((x) => x.status === 'queued'), failed: 0, interrupted: 0, cost: all.reduce((s, x) => s + (x.cost || 0), 0) },
    by_kind: [...new Set(all.map((x) => x.kind))].map((k) => ({ kind: k, n: n((x) => x.kind === k) })),
    held_by: staff ? [] : [{ kind: 'cash_deposit', hold_reason: 'number_shared', n: 1, why: SMS_WHY.number_shared }],
    runs: staff ? [] : [
      run(12, 0, { kind: 'target_run', created_at: at(2), detail: { finished: true, slot: 13, mode: 'dry', goal: 12, active: 40, behind: 9, sent: 0, held: 9, skipped: { on_pace: 20 }, holds: { dry_run: 9 } } }),
      run(1, 1, { detail: { finished: true, people: 3, sent: 1, held: 2, partial: 1, holds: { number_shared: 1, channel_not_collected: 1 }, unplaced_trips: 2, unplaced_aed: 61.5 } }),
      run(11, 2, { status: 'held', hold_reason: 'card_sheet_not_ready', why: SMS_WHY.card_sheet_not_ready, detail: { finished: true, card_sheet_to: day(4) } }),
    ],
    left_out: null,
    switches: { sms_cash: 'on', sms_trip: 'on' },
    hold_why: SMS_WHY,
  });
});
app.get('/api/sms/preview', (req, r) => {
  if (req.query.kind === 'trip') {
    return r.json({ kind: 'trip', candidates: 2, sent: 0, queued: 0, held: 1, skipped: 0, holds: { driver_not_certain: 1 },
      decisions: [
        { plate: 'A12345', started_at: '2026-08-05T02:00:00Z', tier: 'bracketed', hold: null, person: '2', name: 'Test Driver 2', to: '•••••••••02', km: 12, from: 'Al Garhoud', to_place: 'Deira', waits_until_7: false, why: null },
        { plate: 'B67890', started_at: '2026-08-05T03:00:00Z', tier: 'ambiguous', hold: 'driver_not_certain', person: null, name: null, to: null, km: 7, from: 'Deira', to_place: 'Al Barsha 1', waits_until_7: false, why: SMS_WHY.driver_not_certain },
      ], took_ms: 40, note: 'A dry run: decided now, nothing written, nothing sent. The real run can differ by the time it is due.' });
  }
  return r.json({ kind: 'cash', day: '2026-08-04', people: 2, sent: 0, held: 1, holds: { channel_not_collected: 1 }, unplaced_trips: 0, unplaced_aed: 0,
    decisions: [
      { person: '2', name: 'Test Driver 2', amount: 110.5, hold: null, to: '•••••••••02', source: 'uber', channels: ['uber'],
        left_out: [{ platform: 'bolt', fleets: ['ecosine'], trips: 1, known_aed: 25, why: 'not_collected' }], why: null },
      { person: '3', name: 'Test Driver 3', amount: 0, hold: 'channel_not_collected', to: '•••••••••03', source: 'hr', channels: [],
        left_out: [{ platform: 'bolt', fleets: ['ecosine'], trips: 2, known_aed: 35, why: 'not_collected' }], why: SMS_WHY.channel_not_collected },
    ], took_ms: 30, note: 'A dry run: decided now, nothing written, nothing sent. The real run can differ by the time it is due.' });
});
app.get('/api/vehicles/feeds', (_, r) => {
  const now = Date.now();
  const ago = (min) => new Date(now - min * 60e3).toISOString();
  const ref = (name, id, phone, personId = null) => ({ name, id, person_id: personId, phone });
  /* Two seat-sensor providers, CABMAN and FMS, and FMS's live data. */
  const cell = (feed, v) => ({ [`${feed}_receiving`]: v.state === 'receiving', [`${feed}_at`]: v.at ?? null,
    [`${feed}_state`]: v.state, [`${feed}_reason`]: v.reason ?? null });
  const row = (plate, fleet, seat, fmsSeat, fms, drv) => ({
    plate, fleet_id: fleet, vehicle_page: true,
    ...cell('seat', seat), ...cell('fms_seat', fmsSeat), ...cell('fms', fms),
    driver_refs: drv.refs || [], driver_basis: drv.basis || null, driver_as_of: drv.as_of || null,
    driver_absent: (drv.refs || []).length ? null
      : 'no driver known — Uber assigns nobody to this car and no trip on record names one',
  });
  const SILENT = (w) => ({ state: 'silent', reason: `no ${w} reading in the last 24 hours` });
  const NO_CABMAN = { state: 'no_account', reason: 'no CABMAN account for Egari' };
  const rows = [
    row('Q10003', 'ecosine',
      { state: 'never', reason: 'no CABMAN seat-sensor reading on record for this car' },
      { state: 'never', reason: 'no FMS seat-count reading on record for this car' },
      { state: 'never', reason: 'no FMS reading on record for this car' }, {}),
    row('Q10002', 'ecosine', { ...SILENT('CABMAN seat-sensor'), at: ago(4320) },
      { ...SILENT('FMS seat-count'), at: ago(4500) }, { ...SILENT('FMS'), at: ago(4400) },
      { refs: [ref('Test Driver Charlie', 'drv-2', '+999 555 0301')], basis: 'custody', as_of: '2026-09-19' }),
    row('Q20002', 'egari', NO_CABMAN, { state: 'receiving', at: ago(200) },
      { ...SILENT('FMS'), at: ago(3100) },
      { refs: [ref('Test Driver Golf', 'drv-0', null)], basis: 'uber_assignment' }),
    row('Q20001', 'egari', NO_CABMAN, { state: 'receiving', at: ago(60) },
      { state: 'receiving', at: ago(30) },
      { refs: [ref('Test Driver Echo', 'drv-1', '+999 555 0201'), ref('Test Driver Foxtrot', 'drv-3', null)],
        basis: 'uber_assignment' }),
    row('Q10004', 'ecosine', { state: 'receiving', at: ago(12) },
      { state: 'never', reason: 'no FMS seat-count reading on record for this car' },
      { state: 'never', reason: 'no FMS reading on record for this car' },
      { refs: [ref('Test Driver Delta', 'drv-4', '+999 555 0401')], basis: 'uber_assignment' }),
    row('Q10001', 'ecosine', { state: 'receiving', at: ago(10) }, { state: 'receiving', at: ago(90) },
      { state: 'receiving', at: ago(5) },
      { refs: [ref('Test Driver Alpha', 'drv-5', '+999 555 0101')], basis: 'uber_assignment' }),
  ];
  const count = (f, yes) => rows.filter((x) => x[`${f}_receiving`] === yes).length;
  const tally = (f) => ({ receiving: count(f, true), not_receiving: count(f, false) });
  r.json({
    as_of: new Date(now).toISOString(), window_hours: 24,
    accounts: { seat: ['ecosine'], fms_seat: ['ecosine', 'egari'], fms: ['ecosine', 'egari'] },
    totals: { vehicles: rows.length, fleets: { ecosine: 4, egari: 2 },
      seat: tally('seat'), fms_seat: tally('fms_seat'), fms: tally('fms') },
    feeds: Object.fromEntries(['seat', 'fms_seat', 'fms'].map((f) => [f, { down: false, last_at: rows.map((x) => x[`${f}_at`]).filter(Boolean).sort().at(-1) }])),
    in_service: { cars: rows.length + 1, listed: rows.length, days: 30 },
    off_list: [{ plate: 'Q10012', fleet_id: 'ecosine', bookings: 9 }],
    rows,
  });
});

/* #feeds' CABMAN table: the real cabmanSeat() over a synthetic week, one car
   for every verdict, so the mock's shape cannot drift from the route's. Q
   plates, synthetic times relative to now. */
app.get('/api/vehicles/feeds/cabman', (_, r) => {
  const now = Date.now();
  const at = (min) => new Date(now - min * 60e3).toISOString();
  const fixes = []; const bookings = []; const last = [];
  /* A car that drives a booking every three hours for a week: the unit moves
     ~1 km a reading through each one, the seat reads `seat(i)` during it. */
  const drive = (plate, fleet, { seat = () => true, still = false, n = 40, gapMin = 180, platform = 'uber' } = {}) => {
    for (let i = 0; i < n; i++) {
      const start = 10 + i * gapMin;
      for (let k = 0; k < 4; k++) {
        fixes.push({ plate, fleet_id: fleet, captured_at: at(start + 15 - k * 5), lat: 25.2 + (still ? 0 : (i + k * 0.25) * 0.009),
          lng: 55.3, speed: still ? 0 : 40, status: seat(i) ? 'Engaged' : 'Active', seat_occupied: seat(i) });
      }
      bookings.push({ plate, platform, requested_at: at(start + 15), ended_at: at(start), distance_km: 6 });
    }
    last.push({ plate, fleet_id: fleet, captured_at: at(10), speed: still ? 0 : 40, status: 'Active', seat_occupied: false });
  };
  drive('Q10001', 'ecosine');                                  // working
  drive('Q10002', 'ecosine', { seat: () => false });           // reads nobody
  drive('Q10003', 'ecosine', { seat: (i) => i % 3 === 0 });    // misses two in three
  drive('Q20001', 'egari', { still: true, n: 12 });            // standing still through its bookings
  drive('Q10005', 'ecosine', { n: 2, platform: 'hotel' });     // too few to judge
  last.push({ plate: 'Q10006', fleet_id: 'ecosine', captured_at: at(60 * 24 * 40), speed: 0, status: 'Active', seat_occupied: false });
  for (let i = 0; i < 5; i++) bookings.push({ plate: 'Q10006', platform: 'hotel', requested_at: at(300 + i * 600), ended_at: at(280 + i * 600), distance_km: 12 });
  last.push({ plate: 'Q10007', fleet_id: 'ecosine', captured_at: at(60 * 24 * 200), speed: 0, status: 'Active', seat_occupied: false });
  for (let i = 0; i < 30; i++) fixes.push({ plate: 'Q10008', fleet_id: 'ecosine', captured_at: at(30 + i * 300), lat: 25.1, lng: 55.2, speed: 0, status: 'Active', seat_occupied: false });
  last.push({ plate: 'Q10008', fleet_id: 'ecosine', captured_at: at(30), speed: 0, status: 'Active', seat_occupied: false });
  /* Back today after four bookings with no reading inside any of them. */
  for (let k = 0; k < 3; k++) fixes.push({ plate: 'Q10009', fleet_id: 'ecosine', captured_at: at(40 - k * 5), lat: 25.15 + k * 0.01, lng: 55.25, speed: 30, status: 'Active', seat_occupied: false });
  for (let dd = 2; dd <= 5; dd++) bookings.push({ plate: 'Q10009', platform: 'uber', requested_at: at(dd * 1440), ended_at: at(dd * 1440 - 20), distance_km: 8 });
  last.push({ plate: 'Q10009', fleet_id: 'ecosine', captured_at: at(30), speed: 30, status: 'Active', seat_occupied: false });
  const members = (fleet, plates) => ({ fleet_id: fleet, value: JSON.stringify({ plates: {
    ...Object.fromEntries(plates.map((p) => [p, { admitted: true, departed: false }])),
    ...(fleet === 'ecosine' ? { Q90001: { admitted: true, departed: true, last_seen: at(60 * 24 * 6) },
      Q90002: { admitted: true, departed: true, last_seen: at(60 * 24 * 6) },
      Q90003: { admitted: true, departed: true, last_seen: at(60 * 24 * 13) } } : {}) } }) });
  r.json(cabmanSeat({
    rosterRows: [members('ecosine', ['Q10001', 'Q10002', 'Q10003', 'Q10005', 'Q10006', 'Q10007', 'Q10008', 'Q10009']), members('egari', ['Q20001'])],
    last, fixes, bookings, ever: [], now: new Date(now).toISOString(), days: 7,
  }));
});

/* Handover gaps. Shaped like the real one: a few cars with several
   change-overs, one that only ever has one driver (absent from the list), and
   a fixture where the drop-off time is missing on some rows so the page's
   "measured from the request instead" note is reachable. */
app.get('/api/vehicles/handover', (_, r) => {
  const rows = plates.slice(0, 6).map((pl, i) => ({
    plate: pl,
    handovers: 6 - i,
    idle_h: +(28 - i * 4.1).toFixed(1),
    median_h: +(4.4 - i * 0.3).toFixed(1),
    worst_h: +(11.2 - i * 0.8).toFixed(1),
    worst_from: drivers[i % drivers.length],
    worst_to: drivers[(i + 3) % drivers.length],
    worst_at: new Date(Date.now() - (i + 1) * 86400e3).toISOString(),
    driver_refs: [{ name: drivers[i % drivers.length], id: `drv-${i}` },
                  { name: drivers[(i + 3) % drivers.length], id: `drv-${(i + 3) % drivers.length}` }],
  }));
  const handovers = rows.reduce((a, x) => a + x.handovers, 0);
  const handover_h = +rows.reduce((a, x) => a + x.idle_h, 0).toFixed(1);
  r.json({
    window: [dayISO(DAYS).slice(0, 10), dayISO(0).slice(0, 10)],
    max_gap_h: 24,
    totals: {
      handovers, plates: rows.length, handover_h,
      handover_days: +(handover_h / 24).toFixed(1),
      median_h: 3.6, quick_h: 1.4, p90_h: 9.8,
      parked: 3, parked_days: 7.4,
      /* Cars still off the road at the window's end (FIXLIST V12). */
      still_out: 2, still_out_days: 52.6,
      recoverable_h: +(handover_h - 1.4 * handovers).toFixed(1),
      timed_rows: 412, custody_rows: 460,
    },
    plates: rows,
    still_out: [{ plate: plates[6], since: new Date(Date.now() - 41 * 864e5).toISOString(), days: 41 },
      { plate: plates[7], since: new Date(Date.now() - 11.6 * 864e5).toISOString(), days: 11.6 }],
  });
});

/* The all-source join behind a cohort. Shaped so every branch of the card
   renderer is reachable: one member with every source answering, one with a
   silent tracker, one nobody holds. */
const idsOf = (req) => String(req.query.ids || '').split(',').map((x) => x.trim()).filter(Boolean);

app.get('/api/cohort/drivers', (req, r) => {
  const ids = idsOf(req);
  r.json({
    window: [dayISO(DAYS).slice(0, 10), dayISO(0).slice(0, 10)],
    ids,
    rows: ids.map((id, i) => {
      /* Consistent with /api/roster for the same person — see ROSTER_CATS. */
      const cat = catOf(id);
      const works = cat === 'working';
      const stopped = cat === 'blocked';
      return {
      id,
      work: !works ? [] : [
        { platform: 'uber', bookings: 60 - i * 3, completed: 55 - i * 3, bookable: 60 - i * 3,
          days: 22 - i, km: 900 - i * 40, fares: i % 2 ? 1200 - i * 50 : null, priced: i % 2 ? 12 : 0,
          first_trip: dayISO(DAYS), last_trip: dayISO(1) },
      ],
      pay: !works ? [] : [
        { platform: 'uber', payout: 4200 - i * 120, cash: 300, payout_days: 20 - i,
          first_day: dayISO(DAYS).slice(0, 10), last_day: dayISO(1).slice(0, 10) },
      ],
      availability: works && i % 2 ? { days: 21, online_min: 18000 - i * 300, idle_min: 15000 - i * 250,
        on_job_min: 3000, avg_first_min: 430, avg_last_min: 1310, longest_wait_min: 240 } : null,
      standing: [{ platform: 'uber', state: stopped ? 'deactivated' : cat === 'in_pipeline' ? 'waitlist' : 'active',
        state_reason: stopped ? 'document expired' : null, can_earn: !stopped && cat !== 'in_pipeline',
        plate: plates[i % plates.length],
        observed_at: new Date().toISOString(), fleet_id: 'ecosine' }],
      compliance: [{ platform: 'uber', licence_expires: dayISO(-40 + i * 10).slice(0, 10),
        state: 'ACTIVE', rating: 4.7, licence_days_left: 40 - i * 10,
        updated_at: new Date().toISOString() }],
      cars: (!works && !stopped) ? [] : [
        { plate: plates[i % plates.length], days: 18 - i, trips: 90 - i * 5, last_day: dayISO(1).slice(0, 10) },
      ],
      alerts: works && i % 2 ? [{ alert_type: 'Overspeed', n: 9 - i }, { alert_type: 'Harsh Braking', n: 3 }] : [],
      performance: !works ? [] : [{ platform: 'uber', hours_online: 180 - i * 6, hours_on_trip: 40,
        acceptance: 0.91, cancellation: 0.04, rating: 4.72 }],
      not_completed: !works ? [] : [
        { platform: 'uber', status: 'rider_cancelled', outcome: 'not_completed', n: 7 - i },
        { platform: 'uber', status: 'driver_cancelled', outcome: 'not_completed', n: 2 }],
      }; }),
  });
});

app.get('/api/cohort/vehicles', (req, r) => {
  const ids = idsOf(req);
  r.json({
    window: [dayISO(DAYS).slice(0, 10), dayISO(0).slice(0, 10)],
    ids,
    rows: ids.map((plate, i) => ({
      plate,
      spec: { plate, make: vehSpec[i % vehSpec.length][0], model: vehSpec[i % vehSpec.length][1],
        year: vehSpec[i % vehSpec.length][2], colour: 'White', vin: '5YJ' + (100000 + i),
        fuel_type: 'electric', fleet_id: i % 3 ? 'ecosine' : 'egari' },
      /* Mirrors /api/vehicles/directory for the same plate. A fixture whose
         detail contradicts its own directory renders a drill-down claiming 120
         bookings under a table row that says 0, which is exactly the bug this
         page exists to make impossible — so the mock must not fake it. */
      work: (() => {
        const j = plates.indexOf(plate);
        const k = j < 0 ? i : j;
        const trips = k === 6 ? 0 : 470 - k * 44;
        const journeys = k === 6 ? 38 : Math.round(trips * 1.3);
        return trips || journeys ? [{ platform: 'uber', bookings: trips, journeys,
          days: k === 6 ? 0 : 27 - k, km: k === 6 ? null : 6100 - k * 420,
          journey_km: k === 6 ? 512 : Math.round((6100 - k * 420) * 1.25),
          fares: k === 1 || k === 4 ? 15800 - k * 1100 : null,
          last_trip: trips ? dayISO(1) : null, last_movement: dayISO(0) }] : [];
      })(),
      custody: i % 5 === 4 ? [] : [
        { plate, driver_ext_id: `drv-${i}`, driver_name: drivers[i % drivers.length],
          days: 19 - i, trips: 110 - i * 8, last_day: dayISO(1).slice(0, 10) },
      ],
      documents: [
        { plate, platform: 'uber', doc_type: 'Vehicle Registration Form', status: 'ACTIVE',
          expires_at: dayISO(-20 + i * 12), days_left: 20 - i * 12 },
        { plate, platform: 'uber', doc_type: 'Insurance', status: 'ACTIVE',
          expires_at: dayISO(-200), days_left: 200 },
      ],
      telematics: i % 6 === 5 ? null : { plate, source: 'cabman', last_fix: dayISO(i ? 1 : 0),
        status: 'Idle', speed: 0, odometer: 91000 + i * 900, ignition: false,
        fix_age_min: i * 90 },
      alerts: i % 2 ? [{ plate, alert_type: 'Overspeed', n: 12 - i, last_at: dayISO(1) }] : [],
      /* One row per car, provider and verdict, each with the provider's own
         first and last timestamps; and the car's combined figure beside them. */
      segments: [{ plate, source: 'cabman', source_label: 'CABMAN DT', verdict: 'partial', n: 14,
        km: 190, minutes: 620, first_at: dayISO(9), last_at: dayISO(1) },
        ...(i % 3 === 0 ? [
          { plate, source: 'cabman', source_label: 'CABMAN DT', verdict: 'unauthorized', n: 3, km: 41,
            minutes: 96, first_at: dayISO(6), last_at: dayISO(2) },
          { plate, source: 'fms_trip', source_label: 'FMS trip seat count', verdict: 'unauthorized', n: 2,
            km: 30, minutes: 70, first_at: dayISO(6), last_at: dayISO(3) }] : [])],
      unauthorized: i % 3 === 0 ? { n: 4, km: 52, dedupe_rule: MOCK_DEDUPE_RULE } : null,
      utilisation: [{ plate, platform: 'uber', hours_online: 210 - i * 7, hours_on_trip: 88,
        utilisation: 0.42, earnings: 5400 - i * 110 }],
    })),
  });
});

app.get('/api/vehicle/profile', (req, r) => {
  const i = pIndex(req.query.plate), [make, model, year, colour] = vehSpec[i];
  r.json({
    plate: plates[i],
    spec: { make, model, year, colour, vin: '5YJYGDEE' + (100000 + i), fuel_type: 'electric',
      image_url: null, colour_hex: null, compliance_status: 'ACTIVE',
      platform: 'uber', vehicle_ext_id: 'veh-' + i, fleet_id: i % 3 ? 'ecosine' : 'egari' },
    span: { first_trip: dayISO(DAYS), last_trip: new Date().toISOString(), trips: 470 - i * 44,
      days_worked: 27 - i, drivers: 1 + (i % 3) },
    /* The server's shape since FIXLIST V6: the device's word is device_status,
       and tracker_state is the one vocabulary every page prints. */
    telemetry: { last_fix: new Date(Date.now() - i * 6e4).toISOString(), polled_at: new Date().toISOString(),
      lat: 25.2 + i * 0.01, lng: 55.27 - i * 0.01, speed: i % 3 ? 41 : 0,
      device_status: i % 3 === 0 ? 'Engaged' : 'Active', seat_occupied: i % 3 === 0,
      tracker_state: i === 7 ? 'quiet' : i % 3 ? 'moving' : 'standing',
      odometer: 68000 + i * 2100, fuel_level: 74 - i * 3, ignition: true, source: 'cabman', stale: i === 7 },
    /* Where it was last seen, named, and its last booking ever (FIXLIST V9,
       V10). Car 5 stands where the gazetteer has no name; car 6 last earned
       41 days ago. Deterministic, no rnd(). */
    last_position: { at: new Date(Date.now() - i * 6e4).toISOString(), lat: 25.2 + i * 0.01,
      lng: 55.27 - i * 0.01, source: 'cabman',
      place: i === 5 ? null : { area: ['Deira', 'Al Barsha 1', 'Dubai Marina', 'Business Bay'][i % 4], votes: 120 + i, seen: 200 + i } },
    last_booking_ever: new Date(Date.now() - (i === 6 ? 41 * 864e5 : i * 72e5)).toISOString(),
    documents: [
      { platform: 'uber', doc_type: 'Vehicle Registration Form', status: 'ACTIVE',
        expires_at: new Date(Date.now() + (i === 1 ? -12 : 5 + i * 14) * 864e5).toISOString(),
        days_left: i === 1 ? -12 : 5 + i * 14 },
      /* The registration is the only car document any platform sends (measured
         on production, 2026-12-25: 140 documents, every one of them a
         Vehicle Registration Form, from Uber). An insurance and an
         inspection stood here, and the car's Papers tab then said "nobody
         sends the insurance" above one sent by Uber. */
    ],
    current_driver: { driver_name: drivers[i], driver_ext_id: `drv-${i}`, as_of: dayISO(0) },
  });
});

app.get('/api/vehicle/kpis', (req, r) => {
  const i = pIndex(req.query.plate), d = vDaily(req.query.plate);
  const trips = d.reduce((a, x) => a + x.trips, 0);
  const km = Math.round(d.reduce((a, x) => a + (x.km || 0), 0));
  const alerts = d.reduce((a, x) => a + x.alerts, 0);
  r.json({ trips, days_worked: d.filter((x) => x.trips).length, km, avg_km: 11.8,
    revenue: Math.round(d.reduce((a, x) => a + (x.revenue || 0), 0)), avg_fare: 36.4,
    /* Deliberately far larger than `revenue`. On the real fleet the fares
       cover a tenth of the bookings and the attributed driver pay is the rest,
       so a fixture where the two are comparable would let a page that quietly
       swapped or summed them still look right. */
    /* attributed_drivers is PEOPLE who held this car — the desktop tile has
       always folded and the phone tile did not, so one vehicle answered two
       different driver counts depending on which shell asked. */
    attributed_earnings: 5082.65, attributed_platforms: 1, attributed_drivers: 2,
    attributed_accounts: 3,
    any_even_split: true,
    /* And the two together, per platform — hotel counted on its fares, uber on
       its payout, so accounted is their sum and not fares + every payout. */
    statement_net: null, statement_platforms: [],
    accounted: 5082.65 + Math.round(d.reduce((a, x) => a + (x.revenue || 0), 0)),
    accounted_fares: Math.round(d.reduce((a, x) => a + (x.revenue || 0), 0)), accounted_fares_uber_fee: null,
    accounted_payouts: 5082.65, accounted_fare_bookings: 62, accounted_platforms: ['hotel', 'uber'],
    /* The statement basis api/income_sql.js now prefers, and the bank side
       under its own name: accounted_payouts sums only the rows COUNTED on
       their payout, which is no longer where most of the money is. */
    accounted_statements: 5082.65, accounted_statement_platforms: ['uber'],
    reported_payouts: 5082.65, reported_payout_platforms: ['uber'],
    reported_payout_days: 30, undercovered_income: null,
    uncounted_payouts: null, uncounted_payout_platforms: [], uncounted_payout_bases: [],
    /* The money a zero payout set aside, reported rather than dropped so a channel whose payout summed to nothing cannot take its fares out of every total in silence. Null throughout this fixture because no mock channel is in that state; the KEYS must still be here, because a fixture whose rows lack a field the real route sends is what test/mockapi.test.mjs exists to catch. */
    set_aside_fares: null, set_aside_fare_bookings: null,
    set_aside_bookings: 0, set_aside_platforms: [],
    accounted_bookings: trips, dark_bookings: 0, dark_pct: 0, no_fare_bookings: 0,
    undercovered_bookings: 0, undercovered_pct: 0,
    undercovered_payouts: null, undercovered_platforms: [],
    /* Bookings and telematics journeys are separate counts and never summed —
       an FMS row is the same physical journey a ride platform already reported.
       measured_trips and priced_trips are the denominators the distance and
       money averages are actually over, and completed/outcome_n are the two
       numbers the completion rate is made of. */
    telematics_journeys: Math.round(trips * 1.2), days_earning: d.filter((x) => x.trips).length,
    measured_trips: trips, priced_trips: Math.round(trips * 0.42),
    priced_km: Math.round(km * 0.42),
    priced_measured_revenue: Math.round(d.reduce((a, x) => a + (x.revenue || 0), 0) * 0.42),
    priced_measured_trips: Math.round(trips * 0.4),
    outcome_n: trips, completed: Math.round(trips * 0.961),
    not_completed: trips - Math.round(trips * 0.961),
    completion_pct: 96.1, cancel_pct: 3.4, drivers: 1 + (i % 3), platforms: 1 + (i % 2),
    utilisation: 0.58 - i * 0.04, hours_online: 512.4, hours_on_trip: 297.2,
    earnings_per_hour: 21.4, trips_per_online_hour: 0.41,
    /* Whether vehicle_utilisation holds any row at all (CAL-T9). True here,
       because this fixture fills the figures; production's table is empty,
       and test/arkiv_fleet.test.mjs overrides it to false for that case. */
    utilisation_feed: true,
    /* Car 2's every event is its tracker losing power — the shape L38439 and
       L39421 have on production, where they were ranked the two cleanest cars
       in the fleet. `alerts` is the DRIVING count, so it is 0, and the rate is
       null with the server's own reason rather than the 0.0 that made them
       look spotless. Its safety tab reads /api/vehicle/safety, and the two
       fixtures have to agree or the page shows a rate over events it also says
       nobody caused. */
    alerts: i === 2 ? 0 : alerts,
    hours_since_fix: i === 7 ? 38.2 : 0.3, fixes: d.reduce((a, x) => a + x.fixes, 0),
    /* Finished days alone, as the server counts them. */
    idle_days: d.filter((x) => !x.trips && String(x.day).slice(0, 10) < dayISO(0)).length,
    /* Over the feed's covered days, which is why alert_km is smaller than km. */
    alert_km: Math.round(km * 0.73),
    alerts_per_100km: i === 2 ? null
      : +((alerts / Math.round(km * 0.73)) * 100).toFixed(1),
    alerts_per_100km_absent: i === 2
      ? 'not measured — all 87 alerts on this vehicle are the tracker reporting its own power '
        + 'loss, so nothing here measures driving'
      : null,
    device_alerts: i === 3 ? 12 : i === 2 ? 87 : 0,
    alert_coverage: alertCoverage(30),
    revenue_per_km: 2.7 });
});

app.get('/api/vehicle/daily', (req, r) => r.json(vDaily(req.query.plate)));

app.get('/api/vehicle/drivers-detail', (req, r) => {
  const i = pIndex(req.query.plate);
  const who = [drivers[i], drivers[(i + 4) % drivers.length]];
  const days = vDaily(req.query.plate).filter((d) => d.trips).slice().reverse().map((d, n) => ({
    day: d.day, driver_ext_id: `drv-${n % 2 ? (i + 4) % drivers.length : i}`,
    driver_name: who[n % 2], platform: 'uber', trips: d.trips, km: d.km, revenue: d.revenue,
    first_trip_at: `${d.day}T06:30:00Z`, last_trip_at: `${d.day}T18:10:00Z`, is_primary: true,
  }));
  const totals = who.map((name, n) => {
    const mine = days.filter((x) => x.driver_name === name);
    const id = `drv-${n ? (i + 4) % drivers.length : i}`;
    /* Grouped by PERSON, not by platform account: one human with an Uber id and
       a Bolt id used to be two rows side by side with their work split between
       them. Every id they hold comes back so both spellings stay openable. */
    return { person: name.toLowerCase(), driver_ext_id: id, driver_ids: [id],
      driver_name: name, platforms: ['uber'],
      days: mine.length, trips: mine.reduce((a, x) => a + x.trips, 0),
      km: Math.round(mine.reduce((a, x) => a + x.km, 0)),
      revenue: Math.round(mine.reduce((a, x) => a + x.revenue, 0)),
      first_day: mine[mine.length - 1]?.day, last_day: mine[0]?.day, primary_days: mine.length };
  }).sort((a, b) => b.trips - a.trips);
  r.json({ days, totals });
});

/* Where the car was, all day (WHR, 2026-11-16). Synthetic fixes, bookings and
   one FMS journey, run through the REAL arithmetic and the real answer
   builder (api/whereabouts.js) — so the page draws exactly what the route
   would hand it for such a day, every segment kind included: a night at home
   with the tracker quiet (inferred), a drive with its FMS journey, a stay at
   work, a silence the car moved through with a booking inside it, an evening
   drive home, and — on the fourth plate — a tracker dead for days. Plates at
   an even index carry FMS, odd ones CABMAN; L40971 is the dead one. */
const WB_AREA = [['Al Barsha 1', 0, 0], ['Business Bay', 9000, 6000], ['Dubai Marina', -4000, -14000],
  ['Deira', 14000, 12000]];
const wbFix = (day, hm, place, source, jitter = 0) => {
  const [area, n, e] = WB_AREA[place];
  const lat = 25.1 + (n + jitter) / 111000;
  return { at: new Date(Date.parse(`${day}T${hm}:00+04:00`)).toISOString(), lat,
    lng: 55.2 + e / (111000 * Math.cos(lat * Math.PI / 180)), source, area, area_votes: 40 + place * 17 };
};
const wbAdd = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
function wbDay(day, source) {
  const pts = [];
  const step = source === 'cabman' ? 60 : 10;
  const at = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const stay = (from, to, place, every = step) => { for (let m = from; m <= to; m += every) pts.push(wbFix(day, at(m), place, source, (m % 3) * 8)); };
  const drive = (from, to, a, b) => {
    const [, n0, e0] = WB_AREA[a]; const [, n1, e1] = WB_AREA[b];
    for (let m = from + 5, k = 1; m < to; m += 5, k += 1) {
      const f = (m - from) / (to - from);
      const lat = 25.1 + (n0 + (n1 - n0) * f) / 111000;
      pts.push({ at: new Date(Date.parse(`${day}T${at(m)}:00+04:00`)).toISOString(), lat,
        lng: 55.2 + (e0 + (e1 - e0) * f) / (111000 * Math.cos(lat * Math.PI / 180)), source, area: null, area_votes: null });
    }
  };
  stay(0, 90, 0);                               // at home after midnight…
  stay(330, 420, 0);                            // …quiet 01:30–05:30 (FMS: past its cadence → inferred)
  drive(420, 460, 0, 1);                        // to work
  stay(460, 720, 1, Math.min(step, 30));        // at work
  stay(790, 1050, 2, Math.min(step, 30));       // 12:00–13:10 silent, then across town
  drive(1050, 1095, 2, 0);                      // home
  stay(1095, 1435, 0);
  return pts;
}
app.get('/api/vehicle/whereabouts', (req, r) => {
  const i = pIndex(req.query.plate);
  const plate = plates[i];
  const today = dubaiDayOf(new Date());
  const one = String(req.query.day || '').slice(0, 10);
  const from = String(req.query.from || '').slice(0, 10);
  const to = String(req.query.to || '').slice(0, 10);
  const days = [];
  if (one) days.push(one);
  else if (from && to) for (let d = from; d <= to && days.length < 7; d = wbAdd(d, 1)) days.push(d);
  else days.push(today);
  if (days.some((d) => d > today)) return r.status(400).json({ error: 'a day still to come has no whereabouts yet', detail: `today in Dubai is ${today}` });
  const source = i % 2 === 0 ? 'fms' : 'cabman';
  const all = [wbAdd(days[0], -1), ...days, wbAdd(days[days.length - 1], 1)];
  const points = i === 3
    ? [wbFix(wbAdd(today, -4), '14:20', 3, 'cabman')]
    : all.flatMap((d) => wbDay(d, source));
  /* The dead tracker's car took no booking either: its day is silence alone. */
  const bookings = i === 3 ? [] : all.flatMap((d) => [
    { platform: 'bolt', requested_at: `${d}T12:20:00+04:00`, ended_at: `${d}T12:55:00+04:00`, duration_s: 1500,
      pickup_area: 'Al Quoz 3', dropoff_area: 'Jumeirah 1' },
    { platform: 'uber', requested_at: `${d}T17:32:00+04:00`, ended_at: `${d}T18:10:00+04:00`, duration_s: 1800,
      pickup_area: 'Dubai Marina', dropoff_area: 'Al Barsha 1' },
  ]);
  const journeys = source === 'fms' ? all.map((d) => ({ started_at: `${d}T07:01:00+04:00`, ended_at: `${d}T07:39:00+04:00`, distance_km: 13.4 })) : [];
  r.json(whereaboutsBody({ plate, fleetId: i % 3 === 0 ? 'egari' : 'ecosine', days, points, bookings, journeys }));
});

/* Where each car spent the night (OVN, 2026-11-16). Synthetic fixes for
   each car-night, run through the REAL slicing, the real WHR arithmetic and
   the real answer builder (api/overnight.js) — so the fleet panel and the
   driver pages draw exactly what the route would hand them, every status
   included: parked and watched (CABMAN hourly, FMS every ten minutes), an
   FMS night quiet at one spot (inferred), moved unseen (unknown), driving
   about at night (moving), parked on ground the fleet has never named, and
   L40971's tracker dead for days (silent). Which a car gets is fixed by its
   plate and the night, never by Math.random, so the classic-skin fixture's
   frozen clock reproduces it. Any plate answers (the driver fixtures drive
   L44251, which is not on the vehicle list). */
const OVN_FLEET = [...plates, 'L50112', 'L50347', 'L51208', 'L52990', 'L53415', 'L54076', 'L55821', 'L56603',
  'L57134', 'L58260', 'L59917', 'L60488'];
const OVN_AREAS = [['Al Quoz 3', 25.135, 55.235], ['Deira', 25.271, 55.309], ['Al Barsha 1', 25.113, 55.199],
  ['Business Bay', 25.186, 55.262], ['International City', 25.165, 55.408], ['Dubai Marina', 25.080, 55.140]];
const ovnHash = (str) => [...String(str)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
function ovnFixes(plate, night) {
  const on = ovnAdd(night, 1);
  const h = ovnHash(plate);
  /* The vehicle list's eight carry one kind each, every night, so every
     status is on every night's table; the rest (and any other plate) vary
     with the night. */
  const FIXED = { L45235: 'seen', L12615: 'inferred', L46174: 'seen', L40971: 'silent', L94178: 'unknown',
    L36397: 'moving', L76098: 'unnamed', L82923: 'seen' };
  const kind = FIXED[plate]
    || ['seen', 'seen', 'seen', 'inferred', 'seen', 'unknown', 'seen', 'moving', 'unnamed', 'inferred', 'seen', 'seen'][(h + ovnHash(night)) % 12];
  /* One tracker per car, every night, so two nights' fixes are one history:
     CABMAN on the cars whose kind is always a watched stay, FMS (which can be
     watched, quiet, or anything between) on the rest. */
  const source = ['L46174', 'L76098', 'L82923', 'L40971'].includes(plate) ? 'cabman' : 'fms';
  const [homeArea, hLat, hLng] = OVN_AREAS[h % OVN_AREAS.length];
  const [workArea, wLat, wLng] = OVN_AREAS[(h + 3) % OVN_AREAS.length];
  const at = (m) => new Date(Date.parse(`${m >= 1440 ? on : night}T00:00:00+04:00`) + (m % 1440) * 60_000).toISOString();
  const pt = (m, lat, lng, area, src = source, j = 0) => ({ at: at(m), lat: lat + j * 0.00004, lng, source: src, area, area_votes: area ? 60 : null });
  const home = kind === 'unnamed' ? [null, hLat + 0.031, hLng + 0.027] : [homeArea, hLat, hLng];
  const out = [];
  const stayAt = (from, to, [area, lat, lng], every) => { for (let m = from; m <= to; m += every) out.push(pt(m, lat, lng, area, source, m % 3)); };
  const driveTo = (from, to, a, b) => {
    for (let m = from + 5; m < to; m += 5) {
      const f = (m - from) / (to - from);
      out.push(pt(m, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, null));
    }
  };
  const work = [workArea, wLat, wLng];
  const arrive = 1230 + (h % 6) * 20;              // home between 20:30 and 22:10
  const leave = 1440 + 400 + (h % 5) * 25;         // off again between 06:40 and 08:20
  const every = source === 'cabman' ? 60 : 10;
  if (kind === 'silent') return [{ ...pt(0, hLat, hLng, homeArea, 'cabman'), at: new Date(Date.parse(`${ovnAdd(night, -3)}T14:20:00+04:00`)).toISOString() }];
  stayAt(720, arrive - 40, work, every);            // at work from noon (yesterday's set ends there too)
  driveTo(arrive - 40, arrive, work, home);
  if (kind === 'seen' || kind === 'unnamed') {
    stayAt(arrive, leave, home, every);
  } else if (kind === 'inferred') {
    out.push(...[0, 10, 20, 30, 40, 50, 60].map((d) => pt(arrive + d, home[1], home[2], home[0], source, d % 3)));
    out.push(pt(leave, home[1], home[2], home[0], source));
  } else if (kind === 'unknown') {
    stayAt(arrive, 1440 - 50, home, 10);
    stayAt(1440 + 250, leave, work, 10);
  } else if (kind === 'moving') {
    stayAt(arrive, 1440 - 20, home, 10);
    driveTo(1440 - 20, 1440 + 40, home, work); stayAt(1440 + 40, 1440 + 90, work, 10);
    driveTo(1440 + 90, 1440 + 150, work, home); stayAt(1440 + 150, 1440 + 200, home, 10);
    driveTo(1440 + 200, 1440 + 260, home, work); stayAt(1440 + 260, leave, work, 10);
  }
  const last = out[out.length - 1];
  driveTo(leave, leave + 40, [last.area, last.lat, last.lng], work);
  stayAt(leave + 40, leave + 300, work, every);
  return out;
}
app.get('/api/overnight', (req, r) => {
  const now = Date.now();
  const asked = parseOvernightQuery(req.query, now);
  if (asked.status) return r.status(asked.status).json({ error: asked.error, ...(asked.detail ? { detail: asked.detail } : {}) });
  const { plates: named, nights } = asked;
  const cars = named || OVN_FLEET;
  const fleetOf = (p) => (ovnHash(p) % 3 === 0 ? 'egari' : 'ecosine');
  const out = nights.map((night) => overnightNight({ night, nowMs: now,
    cars: cars.map((plate) => carNight({ plate, fleetId: fleetOf(plate), night, nowMs: now,
      points: sliceNight([...ovnFixes(plate, ovnAdd(night, -1)), ...ovnFixes(plate, night)], night) })) }));
  if (named) {
    return r.json(overnightBody({ nights: out, roster: null,
      population: `The ${named.length === 1 ? 'car' : `${named.length} cars`} asked for (${named.join(', ')}), `
        + `${nights.length === 1 ? `the night of ${nights[0]}` : `the nights of ${nights[0]} to ${nights[nights.length - 1]}`}.` }));
  }
  r.json(overnightBody({ nights: out,
    population: `Every car with a positioned tracker fix (CABMAN or FMS; a 0,0 lost lock is not a position) in the ${OVN_DAYS} days `
      + `to the window’s end: ${cars.length} cars. 1 of the ${cars.length} plates CABMAN still lists sent no positioned fix in that week `
      + 'and is not in the table. An FMS car that sent nothing all week is not in the table either.',
    roster: { known: true, listed: cars.length, silent_week: 1, silent_plates: ['L77001'], set_aside: 0, set_aside_plates: [] } }));
});

app.get('/api/vehicle/movement', (req, r) => {
  const i = pIndex(req.query.plate);
  r.json({
    segments: Array.from({ length: 14 }, (_, n) => ({
      // Which provider saw it; one FMS journey with its passenger count.
      source: n % 4 === 1 ? 'fms_trip' : 'cabman',
      source_label: n % 4 === 1 ? 'FMS trip seat count' : 'CABMAN DT',
      passengers: n % 4 === 1 ? 2 : null,
      started_at: new Date(Date.now() - n * 79e5).toISOString(),
      ended_at: new Date(Date.now() - n * 79e5 + 24e5).toISOString(),
      duration_min: 20 + Math.round(rnd(5, 50)), distance_km: +rnd(4, 32).toFixed(1),
      top_speed: Math.round(rnd(60, 128)), fixes: Math.round(rnd(5, 20)),
      verdict: n % 7 === 0 ? 'unauthorized' : n % 5 === 0 ? 'sensor_suspect' : 'authorized',
      matched_platform: n % 7 === 0 ? null : 'uber', low_confidence: n % 5 === 0,
      /* The two fields that make a verdict readable. /api/segments returns
         both and this per-vehicle table did not, so the same rows were
         strictly poorer here than on the segments page: "assessed blind"
         means nothing without naming the channel that could not be checked. */
      verdict_reason: n % 7 === 0 ? 'no booking on any channel within 15 min'
        : n % 5 === 0 ? 'telemetry clock is behind wall time' : 'matched uber trip',
      unavailable_sources: n % 7 === 0 ? ['bolt'] : [],
      max_gap_min: 4 + (n % 6), ignition_ratio: +(0.6 + (n % 4) * 0.1).toFixed(2),
      start_lat: 25.2, start_lng: 55.27, end_lat: 25.1, end_lng: 55.19,
    })),
    by_verdict: [{ verdict: 'authorized', n: 11, km: 214, minutes: 640, segments: 12,
      by_source: { cabman: 8, fms_live: 0, fms_trip: 4 } },
      { verdict: 'unauthorized', n: 2, km: 41, minutes: 96, segments: 2,
        by_source: { cabman: 2, fms_live: 0, fms_trip: 0 } },
      { verdict: 'sensor_suspect', n: 1, km: 12, minutes: 28, segments: 1,
        by_source: { cabman: 1, fms_live: 0, fms_trip: 0 } }],
    dedupe_rule: MOCK_DEDUPE_RULE,
    days: Array.from({ length: 12 }, (_, n) => ({ day: dayISO(n), fixes: 220 - n * 6 })),
    /* Hours measured from the gap to the next fix (FIXLIST V5) and the
       gazetteer's area (V10); the last spot has no name. */
    parked: [{ lat: 25.253, lng: 55.365, fixes: 142, hours: 277.4, place: { area: 'Al Qusais', votes: 88, seen: 120 } },
      { lat: 25.078, lng: 55.139, fixes: 71, hours: 41.5, place: { area: 'Dubai Marina', votes: 300, seen: 340 } },
      { lat: 25.196, lng: 55.276, fixes: 44, hours: 9.2, place: { area: 'Business Bay', votes: 210, seen: 260 } },
      { lat: 25.118, lng: 55.200, fixes: 21, hours: 1.4, place: null }],
  });
});

/* The shape the browser smoke test renders against. Two money columns that
   must never be added: `fares` is measured per trip, `attributed` is a share
   of a driver payout. The fixture deliberately gives a channel with bookings
   and no fares — that is the real fleet's dominant case and the one the page
   exists for. */
app.get('/api/vehicle/earnings', (req, r) => {
  const i = pIndex(req.query.plate);
  const byPlatform = [
    /* An Uber row whose week the payments walk has not reached: chargeable
       counts the rides that could carry a fare, priced counts none of them. */
    { platform: 'uber', bookings: 240 + i, priced_bookings: 0,
      chargeable_bookings: 212 + i, uncharged_bookings: 28, fares: null, km: 3400 },
    { platform: 'hotel', bookings: 12, priced_bookings: 11, chargeable_bookings: 11, uncharged_bookings: 1, fares: 612.5, km: 190 },
  ];
  const attributed = [
    { platform: 'uber', driver_ext_id: `drv-${i}`, driver_name: drivers[i],
      attributed: 4180.25, attributed_cash: 320, trips: 190, km: 2600, days: 22,
      any_even_split: false, first_period: '2026-07-24', last_period: '2026-08-22' },
    { platform: 'uber', driver_ext_id: `drv-${(i + 3) % drivers.length}`,
      driver_name: drivers[(i + 3) % drivers.length],
      attributed: 902.4, attributed_cash: null, trips: 50, km: 800, days: 6,
      any_even_split: true, first_period: '2026-08-03', last_period: '2026-08-09' },
  ];
  r.json({
    plate: req.query.plate,
    by_platform: byPlatform,
    attributed,
    daily: vDaily(req.query.plate).map((d, n) => ({
      day: d.day, fares: n % 5 === 0 ? 62.5 : 0, bookings: d.trips ?? 0,
      attributed: 120 + (n % 7) * 30,
    })),
    totals: {
      fares: 612.5, attributed: 5082.65, bookings: 252 + i, priced_bookings: 11,
      fare_coverage_pct: 4.4, platforms: 2, priced_platforms: 1,
    },
    caveat: 'Fares are reported on 11 of 252 bookings. The rest are channels that price '
      + 'nothing per trip and pay the driver instead — their share is the attributed column, '
      + 'inferred from who was holding this vehicle.',
  });
});

app.get('/api/vehicle/safety', (req, r) => {
  const i = pIndex(req.query.plate);
  r.json({
    /* Marked by the server, so the safety tab does not have to keep its own
       copy of the word list. One plate is deliberately ALL device fault: on
       production L38439 and L39421 are exactly that, and they were ranked the
       fleet's cleanest cars and had "Main Power Lost" named as their worst
       kind of harsh driving. */
    by_type: (i === 2
      ? [{ alert_type: 'Main Power Lost', n: 87, latest: new Date().toISOString(), device: true }]
      : [{ alert_type: 'Overspeed', n: 61 - i * 4, latest: new Date().toISOString(), device: false },
        { alert_type: 'Harsh Braking', n: 44 - i * 3, latest: new Date().toISOString(), device: false },
        { alert_type: 'Harsh Acceleration', n: 18, latest: new Date().toISOString(), device: false },
        { alert_type: 'Sharp Turn', n: 9, latest: new Date().toISOString(), device: false },
        { alert_type: 'Main Power Lost', n: 12, latest: new Date().toISOString(), device: true }]),
    // With the id, because a harsh-driving count against a name you cannot
    // open is a statistic rather than a conversation.
    /* km is the driver's distance ON THIS PLATE over the WHOLE window. It used
       to be summed inside the alert-day join, so the denominator was the
       distance driven on the days they triggered something — 322 events over
       459 km, printed as 215.3 per 100 km beside a vehicle rate of 34, while
       /api/vehicle/drivers-detail gave 2,459 km for the same person. */
    /* `n` is what the person DID; device_alerts rides beside it. On the plate
       whose every event is the tracker's own, n is 0 for everybody and
       per_100km is NULL with the server's reason — a 0.00 there sorted those
       drivers to the top as the safest on the car. */
    by_driver: (i === 2
      ? [{ driver_name: drivers[i], driver_ext_id: `drv-${i}`, n: 0, device_alerts: 61,
          km: 3400, booked_km: 3400, days_held: 21, per_100km: null,
          per_100km_absent: 'not measured — every event while this person held the vehicle is '
            + 'the tracker reporting its own power loss, so nothing here measures driving' },
        { driver_name: drivers[(i + 4) % drivers.length],
          driver_ext_id: `drv-${(i + 4) % drivers.length}`, n: 0, device_alerts: 26,
          km: 2100, booked_km: 2100, days_held: 9, per_100km: null,
          per_100km_absent: 'not measured — every event while this person held the vehicle is '
            + 'the tracker reporting its own power loss, so nothing here measures driving' }]
      /* per_100km_absent is on EVERY row, null where the rate is measured. The
         real route returns the key unconditionally and a fixture that omits it
         on the measured rows lets a page read `undefined` in the branch it
         takes most often — which test/mockapi.test.mjs compares for exactly
         this reason. */
      : [{ driver_name: drivers[i], driver_ext_id: `drv-${i}`, n: 78, device_alerts: 7,
          km: 3400, booked_km: 3400, days_held: 21,
          per_100km: +((78 * 100) / 3400).toFixed(2), per_100km_absent: null },
        { driver_name: drivers[(i + 4) % drivers.length],
          driver_ext_id: `drv-${(i + 4) % drivers.length}`, n: 41, device_alerts: 5,
          km: 2100, booked_km: 2100, days_held: 9,
          per_100km: +((41 * 100) / 2100).toFixed(2), per_100km_absent: null },
        { driver_name: 'unattributed', driver_ext_id: null, n: 13, device_alerts: 0,
          km: null, booked_km: null, days_held: null,
          per_100km: null, per_100km_absent: null }]),
    by_driver_total: 3, by_driver_shown: 3, by_driver_truncated: false, by_driver_alerts: 132,
    recent_total: 40, recent_shown: 40, recent_truncated: false,
    daily: vDaily(req.query.plate).map((d) => ({ day: d.day, alerts: d.alerts })),
    recent: Array.from({ length: 40 }, (_, n) => ({
      alert_type: ['Overspeed', 'Harsh Braking', 'Harsh Acceleration', 'Sharp Turn'][n % 4],
      occurred_at: new Date(Date.now() - n * 41e5).toISOString(),
      location: ['Sheikh Zayed Road', 'Al Khail Road', 'Emirates Road', 'Jumeirah Beach Road'][n % 4],
      lat: 25.1 + (n % 9) * 0.02, lng: 55.18 + (n % 7) * 0.02, video_url: n % 6 === 0 ? 'https://example.com/clip' : null,
    })),
  });
});

/* Every slice carries `bookings` (the count excluding telematics twins),
   `measured` (how many of them reported a distance) and `avg_km` over that
   measured subset — the three numbers the panel divides by. A fixture with only
   `n` and `revenue` renders the per-trip figures as em-dashes and looks fine. */
const vMix = (label, n, revenue, avgKm) => ({
  label, n, bookings: n, measured: Math.round(n * 0.9), revenue, avg_km: avgKm,
});
app.get('/api/vehicle/mix', (req, r) => r.json({
  product: [vMix('UberX', 268, 8400, 10.2), vMix('Comfort', 92, 4600, 14.1),
    vMix('Uber Black', 24, 2800, 22.4)],
  payment: [vMix('card', 320, 12800, 11.6), vMix('cash', 52, 2200, 9.8),
    vMix('corporate', 12, 800, 18.2)],
  platform: [vMix('uber', 336, 13100, 11.2), vMix('yango', 34, 1400, 12.9),
    vMix('hotel', 14, 1300, 21.4)],
  status: [vMix('completed', 371, 15800, 11.8), vMix('rider_cancelled', 13, 0, 4.1)],
  hours: Array.from({ length: 19 }, (_, n) => ({ h: n + 5, trips: Math.round(rnd(4, 26)) })),
}));

app.get('/api/vehicle/trips', (req, r) => {
  const i = pIndex(req.query.plate);
  const TOTAL = 720;
  const limit = Math.min(+req.query.limit || 200, 1000);
  const offset = Math.max(0, +req.query.offset || 0);
  const all = Array.from({ length: TOTAL }, (_, n) => ({
    platform: n % 11 === 0 ? 'yango' : 'uber', external_id: `vt-${i}-${n}`,
    requested_at: new Date(Date.now() - n * 24e5).toISOString(),
    ended_at: new Date(Date.now() - n * 24e5 + 11e5).toISOString(),
    driver_name: drivers[n % 2 ? i : (i + 4) % drivers.length],
    driver_ext_id: `drv-${n % 2 ? i : (i + 4) % drivers.length}`,
    pickup_addr: ['Dubai Marina - Marina Walk', 'Downtown Dubai - Burj Park', 'Deira - Al Rigga'][n % 3],
    dropoff_addr: ['Business Bay - Bay Square', 'DXB Terminal 3', 'Al Barsha - MoE'][n % 3],
    distance_km: +rnd(2, 34).toFixed(1), duration_s: Math.round(rnd(400, 2600)),
    status: n % 19 === 0 ? 'rider_cancelled' : 'completed',
    product: ['UberX', 'Comfort', 'Uber Black'][n % 3], payment_type: n % 5 === 0 ? 'cash' : 'card',
    price: +rnd(18, 140).toFixed(2), currency: 'AED',
  }));
  const rows = all.slice(offset, offset + limit);
  r.json({ rows, total: TOTAL, shown: rows.length, offset, limit,
    truncated: offset + rows.length < TOTAL });
});


/* ── "why it moved" fixtures ──────────────────────────────────────────────
   Deliberately mirrors the production shape, hole and all: Uber busy Aug–Oct
   2025, nothing collected Nov–Jan, telematics-only (no driver ids) Feb–Jun,
   Uber back in Aug. */
/* Thirteen unbroken months, which is what the record looks like now that the
   Uber backfill finally landed a full year. The shape is the live one and it
   is the point of the causes page: bookings roughly halve, the driver count
   roughly halves with them, and the vehicle count does not move. A fleet that
   kept its cars and lost its people.

   `trips` is bookings only. Telematics journeys are the same physical trips
   seen by the tracker and are carried separately, because summing them made a
   month with FMS running look 2-3x busier than the same month without it. */
const TREND = [
  { m: '2025-08', trips: 5801,  telematics_journeys: 4102, drivers: 80,  vehicles: 71, earning_vehicles: 68, revenue: 41200,  platforms: ['uber', 'fms'], booking_platforms: ['uber'], attributed_trips: 5801,  measured_trips: 5600 },
  { m: '2025-09', trips: 22902, telematics_journeys: 3980, drivers: 102, vehicles: 82, earning_vehicles: 79, revenue: 118400, platforms: ['uber', 'fms'], booking_platforms: ['uber'], attributed_trips: 22902, measured_trips: 22100 },
  { m: '2025-10', trips: 23898, telematics_journeys: 0,    drivers: 110, vehicles: 81, earning_vehicles: 80, revenue: 89300,  platforms: ['uber'], booking_platforms: ['uber'], attributed_trips: 23898, measured_trips: 23000 },
  { m: '2025-11', trips: 24943, telematics_journeys: 0,    drivers: 108, vehicles: 87, earning_vehicles: 84, revenue: 91200,  platforms: ['uber'], booking_platforms: ['uber'], attributed_trips: 24943, measured_trips: 24100 },
  { m: '2025-12', trips: 19229, telematics_journeys: 0,    drivers: 93,  vehicles: 83, earning_vehicles: 81, revenue: 74800,  platforms: ['uber'], booking_platforms: ['uber'], attributed_trips: 19229, measured_trips: 18600 },
  { m: '2026-01', trips: 21890, telematics_journeys: 0,    drivers: 88,  vehicles: 78, earning_vehicles: 77, revenue: 82100,  platforms: ['uber'], booking_platforms: ['uber'], attributed_trips: 21890, measured_trips: 21200 },
  { m: '2026-02', trips: 19511, telematics_journeys: 2164, drivers: 83,  vehicles: 97, earning_vehicles: 76, revenue: 79400,  platforms: ['uber', 'fms'], booking_platforms: ['uber'], attributed_trips: 19511, measured_trips: 18900 },
  { m: '2026-03', trips: 8641,  telematics_journeys: 4449, drivers: 70,  vehicles: 94, earning_vehicles: 68, revenue: 36200,  platforms: ['uber', 'fms'], booking_platforms: ['uber'], attributed_trips: 8641,  measured_trips: 8400 },
  { m: '2026-04', trips: 10204, telematics_journeys: 5638, drivers: 64,  vehicles: 91, earning_vehicles: 66, revenue: 41800,  platforms: ['uber', 'fms'], booking_platforms: ['uber'], attributed_trips: 10204, measured_trips: 9900 },
  { m: '2026-05', trips: 10042, telematics_journeys: 3576, drivers: 57,  vehicles: 77, earning_vehicles: 61, revenue: 40100,  platforms: ['uber', 'fms'], booking_platforms: ['uber'], attributed_trips: 10042, measured_trips: 9700 },
  { m: '2026-06', trips: 14033, telematics_journeys: 7444, drivers: 50,  vehicles: 79, earning_vehicles: 63, revenue: 55600,  platforms: ['uber', 'fms'], booking_platforms: ['uber'], attributed_trips: 14033, measured_trips: 13600 },
  { m: '2026-07', trips: 13537, telematics_journeys: 6817, drivers: 86,  vehicles: 91, earning_vehicles: 74, revenue: 61300,  platforms: ['uber', 'fms', 'hotel'], booking_platforms: ['uber', 'hotel'], attributed_trips: 13537, measured_trips: 13100 },
  { m: '2026-08', trips: 11278, telematics_journeys: 5901, drivers: 88,  vehicles: 89, earning_vehicles: 76, revenue: 52900,  platforms: ['uber', 'fms', 'hotel'], booking_platforms: ['uber', 'hotel'], attributed_trips: 11278, measured_trips: 10900 },
];
const MONTH_KEYS = ['2025-08','2025-09','2025-10','2025-11','2025-12','2026-01',
  '2026-02','2026-03','2026-04','2026-05','2026-06','2026-07','2026-08'];

app.get('/api/trend/monthly', (_, r) => {
  const months = MONTH_KEYS.map((k, i) => {
    const row = TREND[i];
    return row
      // km over MEASURED bookings only. Summing distance_km unguarded pulled in
      // FMS odometer rows and reported 12,681,536 km in one month.
      ? { ...row, m: k, cancel_pct: 3.2, km: Math.round(row.measured_trips * 11.8),
          priced_trips: Math.round(row.trips * 0.35), no_data: false,
          // Collection starts on 21 August 2025, so that month holds 11 days.
          partial_month: k === '2025-08', days_in_record: k === '2025-08' ? 11 : null,
          /* Which side of the BOOKING record a month outside it falls on, and
             null for every month inside it — the reason /api/trend/monthly
             gives when it has no day count to report, rather than the clamped
             1 it used to serve for a month holding telematics and no booking.
             Null throughout here because every month of this fixture carries
             bookings; the field must still be present, because a fixture whose
             rows lack a field the real route sends is what this shape check
             exists to catch. */
          outside_booking_record: null,
          /* Money per month, both channels — and the months no statement can
             ever cover. Uber's earnings API serves roughly the last six, so the
             older half of this record has work and no recoverable money, which
             is a fact the page has to state rather than draw as a flat line. */
          accounted_fares: Math.round(row.trips * 0.35 * 96), accounted_fares_uber_fee: null,
          statement_net: 96480, statement_cash: 18200, statement_bank: 74100, statement_platforms: ['uber'], accounted_payouts: i >= MONTH_KEYS.length - 6 ? Math.round(row.trips * 26) : null, accounted_fare_bookings: i >= MONTH_KEYS.length - 6 ? Math.round(row.trips * 0.1) : null,
          /* The statement basis api/income_sql.js now prefers, and the bank side
             under its own name: accounted_payouts sums only the rows COUNTED on
             their payout, which is no longer where most of the money is. */
          accounted_statements: i >= MONTH_KEYS.length - 6 ? Math.round(row.trips * 26) : null, accounted_statement_platforms: ['uber'],
          reported_payouts: i >= MONTH_KEYS.length - 6 ? Math.round(row.trips * 26) : null, reported_payout_platforms: ['uber'],
          reported_payout_days: 30, undercovered_income: null,
    uncounted_payouts: null, uncounted_payout_platforms: [], uncounted_payout_bases: [],
          accounted: Math.round(row.trips * 0.35 * 96)
            + (i >= MONTH_KEYS.length - 6 ? Math.round(row.trips * 26) : 0),
          accounted_platforms: i >= MONTH_KEYS.length - 6 ? ['hotel', 'uber'] : ['hotel'],
          /* The money a zero payout set aside, reported rather than dropped so a channel whose payout summed to nothing cannot take its fares out of every total in silence. Null throughout this fixture because no mock channel is in that state; the KEYS must still be here, because a fixture whose rows lack a field the real route sends is what test/mockapi.test.mjs exists to catch. */
          set_aside_fares: null, set_aside_fare_bookings: null,
          set_aside_bookings: 0, set_aside_platforms: [],
          income_missing: i < MONTH_KEYS.length - 6,
          /* The bookings the money above actually covers, and the share it does
             not. On a month before the earnings API's retention horizon that is
             most of them. */
          accounted_bookings: i >= MONTH_KEYS.length - 6 ? row.trips : Math.round(row.trips * 0.35),
          dark_bookings: i >= MONTH_KEYS.length - 6 ? 0 : row.trips - Math.round(row.trips * 0.35),
          dark_pct: i >= MONTH_KEYS.length - 6 ? 0 : 65,
          no_fare_bookings: i >= MONTH_KEYS.length - 6 ? 0 : row.trips - Math.round(row.trips * 0.35),
          undercovered_bookings: 0, undercovered_pct: 0,
          undercovered_payouts: null, undercovered_platforms: [],
          drivers_known: row.attributed_trips > 0 }
      : { m: k, trips: 0, telematics_journeys: 0, drivers: null, vehicles: 0, earning_vehicles: 0,
          km: null, measured_trips: 0, revenue: null, priced_trips: 0, cancel_pct: null,
          accounted: null, accounted_fares: null, accounted_fares_uber_fee: null, statement_net: 96480, statement_cash: 18200, statement_bank: 74100, statement_platforms: ['uber'], accounted_payouts: null, accounted_fare_bookings: null,
          /* The statement basis api/income_sql.js now prefers, and the bank side
             under its own name: accounted_payouts sums only the rows COUNTED on
             their payout, which is no longer where most of the money is. */
          accounted_statements: null, accounted_statement_platforms: [],
          reported_payouts: null, reported_payout_platforms: [],
          reported_payout_days: null, undercovered_income: null,
    uncounted_payouts: null, uncounted_payout_platforms: [], uncounted_payout_bases: [],
          accounted_platforms: [], income_missing: false,
          /* The money a zero payout set aside, reported rather than dropped so a channel whose payout summed to nothing cannot take its fares out of every total in silence. Null throughout this fixture because no mock channel is in that state; the KEYS must still be here, because a fixture whose rows lack a field the real route sends is what test/mockapi.test.mjs exists to catch. */
          set_aside_fares: null, set_aside_fare_bookings: null,
          set_aside_bookings: 0, set_aside_platforms: [],
          platforms: [], booking_platforms: [], no_data: true, drivers_known: false,
          partial_month: false, days_in_record: null, outside_booking_record: null };
  });
  const breaks = [];
  /* The channels of each month, for the "is this one business" check
     (src/seasonal.js): the hotel channel starts in July 2026. */
  const mix = new Map(months.filter((m) => m.trips > 0).map((m) => [m.m, new Map((m.booking_platforms || []).includes('hotel')
    ? [['hotel', 920], ['uber', m.trips - 920]] : [['uber', m.trips]])]));
  for (let i = 1; i < months.length; i++) {
    const a = months[i - 1], b = months[i];
    if (a.no_data || b.no_data || !a.trips) continue;
    const d = (b.trips - a.trips) / a.trips;
    if (Math.abs(d) < 0.3) continue;
    const chan = sameChannels(mix.get(a.m), mix.get(b.m));
    breaks.push({ from: a.m, to: b.m, change_pct: Math.round(d * 100),
      comparable: chan.comparable, like_from: chan.like_from, like_to: chan.like_to, stopped: chan.stopped,
      started: chan.started.map((c) => ({ ...c, first: true })),
      city: CITY_CONTEXT.filter((c) => c.m === a.m || c.m === b.m).map((c) => ({ m: c.m, kind: c.kind, text: c.short })),
      trips_from: a.trips, trips_to: b.trips,
      drivers_from: a.drivers_known ? a.drivers : null,
      drivers_to: b.drivers_known ? b.drivers : null,
      boundary_artifact: !!(a.partial_month || b.partial_month),
      partial_side: a.partial_month ? a.m : b.partial_month ? b.m : null,
      vehicles_from: a.earning_vehicles, vehicles_to: b.earning_vehicles,
      km_per_trip_from: a.measured_trips ? +(a.km / a.measured_trips).toFixed(1) : null,
      km_per_trip_to: b.measured_trips ? +(b.km / b.measured_trips).toFixed(1) : null,
      platform_shift: JSON.stringify([...a.booking_platforms].sort()) !== JSON.stringify([...b.booking_platforms].sort())
        ? { from: a.booking_platforms, to: b.booking_platforms } : null });
  }
  // No gaps any more: the Uber backfill closed the 299-day hole, so every
  // month between the first and last trip on record has data.
  const whole = [...months].reverse().find((m) => !m.no_data && !m.partial_month && m.trips > 0);
  r.json({ source: 'rollup', months, breaks, gaps: [],
    year_ago: whole ? yearOnYear(months, { byPlatform: mix }).find((x) => x.m === whole.m) || null : null });
});

const EV = [
  { source: 'calendar', title: 'Ramadan 1447', category: 'holiday', scope: 'uae', starts_on: '2026-02-18', ends_on: '2026-03-19',
    expected_effect: 'demand_down', confidence: 0.85,
    summary: 'Daytime demand collapses and shifts to the hours after iftar; total volume typically falls.' },
  { source: 'calendar', title: 'Eid al-Fitr 1447', category: 'holiday', scope: 'uae', starts_on: '2026-03-19', ends_on: '2026-03-22',
    expected_effect: 'demand_up', confidence: 0.7, summary: 'Sharp short spike in evening and late-night trips.' },
  { source: 'seasonal', title: 'Dubai summer 2026', category: 'seasonal', scope: 'dubai', starts_on: '2026-06-15', ends_on: '2026-09-15',
    expected_effect: 'demand_down', confidence: 0.75,
    summary: 'Residents leave the country and outdoor activity stops; EV range also falls under continuous AC load.' },
  { source: 'seasonal', title: 'UAE school summer break 2026', category: 'seasonal', scope: 'uae', starts_on: '2026-07-01', ends_on: '2026-08-31',
    expected_effect: 'demand_down', confidence: 0.6, summary: 'School-run and family trips disappear for two months.' },
  { source: 'seasonal', title: 'Dubai high season 2025-26', category: 'seasonal', scope: 'dubai', starts_on: '2025-11-01', ends_on: '2026-04-15',
    expected_effect: 'demand_up', confidence: 0.8, summary: 'Tourist arrivals peak; airport and hotel transfers rise.' },
  { source: 'manual', title: 'Regional tension, Strait of Hormuz', category: 'geopolitical', scope: 'gulf', starts_on: '2026-05-02', ends_on: '2026-06-10',
    expected_effect: 'demand_down', confidence: 0.45,
    summary: 'Reduced inbound travel and cautious discretionary spend; effect on ride demand is indirect.' },
  { source: 'news', title: 'UAE fuel price revision', category: 'economic', scope: 'uae', starts_on: '2026-08-01', ends_on: '2026-08-01',
    expected_effect: 'cost_up', confidence: 0.5, summary: 'Affects the ICE portion of the fleet only; the EV fleet is unaffected.' },
  /* A web-search lead (src/sources/events_web.js) inside the record, so the
     events table's "found by web search" marking has a row to draw. */
  { source: 'web', code: 'dubai-run:2026-11-23', title: 'Dubai Run on Sheikh Zayed Road', category: 'closure', scope: 'dubai',
    starts_on: '2026-11-23', ends_on: '2026-11-23', expected_effect: 'demand_down', confidence: 0.7,
    url: 'https://example.com/dubai-run', summary: 'Sheikh Zayed Road, Downtown — about 300,000 expected' },
];
app.get('/api/events', (_, r) => r.json(foldEvents(EV).reverse()));

/* The forward view (api/server.js /api/events/web): the web tier's newest run
   and the leads that have not ended. One lead carries a verified url, one had
   its model-written url dropped (url_unverified), one has no url at all — the
   three ways a row reaches the page. Dates are relative so the rows stay in
   the future whenever the mock is run. */
app.get('/api/events/web', (_, r) => r.json({
  today: dayISO(0),
  tier: { status: 'ok', error: null, finished_at: new Date(Date.now() - 3 * 3600e3).toISOString(),
    rows_written: 3, window_start: dayISO(0), window_end: dayISO(-20) },
  total: 3, found: 24,
  running: [{ code: `lantern-festival:${dayISO(6)}`, title: 'Dubai Lantern Festival', category: 'festival', starts_on: dayISO(6), ends_on: dayISO(-20),
    expected_effect: 'demand_up', confidence: 0.9, url: null, summary: null, venue: null, area: 'Dubai', expected_attendance: null, found_on: dayISO(0),
    source_title: null, url_unverified: false, citations_n: 9, start_open: true, end_open: true, found_n: 7 }],
  events: [
    { code: `dp-world-tour-championship:${dayISO(-2)}`, title: 'DP World Tour Championship', category: 'sports',
      starts_on: dayISO(-2), ends_on: dayISO(-5), expected_effect: 'demand_up', confidence: 0.6,
      url: 'https://example.com/dp-world-tour', summary: 'Jumeirah Golf Estates, Dubailand — about 60,000 expected',
      venue: 'Jumeirah Golf Estates', area: 'Dubailand', expected_attendance: 60000, found_on: dayISO(0),
      source_title: 'DP World Tour Championship 2026 — tickets', url_unverified: false, citations_n: 9, start_open: false, end_open: false, found_n: 2 },
    { code: `arena-concert:${dayISO(-6)}`, title: 'Headline concert at Coca-Cola Arena', category: 'concert',
      starts_on: dayISO(-6), ends_on: dayISO(-6), expected_effect: 'demand_up', confidence: 0.75,
      url: null, summary: 'Coca-Cola Arena, City Walk — about 17,000 expected',
      venue: 'Coca-Cola Arena', area: 'City Walk', expected_attendance: 17000, found_on: dayISO(1),
      source_title: null, url_unverified: true, citations_n: 9, start_open: false, end_open: false, found_n: 4 },
    { code: `uae-national-day:${dayISO(-15)}`, title: 'UAE National Day holiday', category: 'holiday',
      starts_on: dayISO(-15), ends_on: dayISO(-16), expected_effect: 'unknown', confidence: null,
      url: null, summary: null, venue: null, area: null, expected_attendance: null, found_on: dayISO(0),
      source_title: null, url_unverified: false, citations_n: 9, start_open: false, end_open: false, found_n: 1 },
  ],
}));

app.get('/api/breaks', (_, r) => r.json([
  { metric: 'trips', grain: 'month', platform: 'uber', period_from: '2025-09-01', period_to: '2025-10-01',
    value_from: 15777, value_to: 11800, change_pct: -0.252, drivers_from: 101, drivers_to: 102,
    driver_change_pct: 0.0099, productivity_change_pct: -0.2596, attribution: 'demand',
    candidate_events: JSON.stringify([EV[4]]) },
  { metric: 'trips', grain: 'month', platform: 'uber', period_from: '2025-08-01', period_to: '2025-09-01',
    value_from: 5801, value_to: 15777, change_pct: 1.72, drivers_from: 80, drivers_to: 101,
    driver_change_pct: 0.2625, productivity_change_pct: 1.155, attribution: 'demand',
    candidate_events: JSON.stringify([]) },
  { metric: 'trips', grain: 'month', platform: 'fms', period_from: '2026-02-01', period_to: '2026-03-01',
    value_from: 2164, value_to: 4449, change_pct: 1.056, drivers_from: null, drivers_to: null,
    driver_change_pct: null, productivity_change_pct: null, attribution: 'unattributable',
    /* detectBreaks now copies each candidate's source and url (EVW review),
       and a web-search lead sorts after the record's own rows; the card labels
       it "web search" and links the page the search cited. */
    candidate_events: JSON.stringify([{ source: 'calendar', ...EV[0] }, { source: 'calendar', ...EV[1] },
      { source: 'web', title: 'Dubai Duty Free Tennis Championships', category: 'sports', scope: 'dubai',
        starts_on: '2026-02-16', ends_on: '2026-02-28', expected_effect: 'demand_up', confidence: 0.55,
        summary: 'Dubai Duty Free Tennis Stadium, Garhoud', url: 'https://example.com/ddf-tennis' }]) },
  { metric: 'trips', grain: 'month', platform: 'fms', period_from: '2026-04-01', period_to: '2026-05-01',
    value_from: 5638, value_to: 3576, change_pct: -0.366, drivers_from: null, drivers_to: null,
    driver_change_pct: null, productivity_change_pct: null, attribution: 'unattributable',
    candidate_events: JSON.stringify([EV[5]]) },
]));


/* ── finance & context fixtures ───────────────────────────────────────────── */
app.get('/api/mix', (req, r) => {
  const by = req.query.by;
  // The hotel channel's booking types are not Uber tiers, and a fixture that
  // ignores ?platform= renders a caption saying so directly above a chart of
  // Uber tiers.
  if (req.query.platform === 'hotel') return r.json([
    { label: 'hotel: pick_and_drop', platform: 'hotel', n: 708, revenue: 78600, priced_n: 708, revenue_per_trip: 111.0, priced_km: null, priced_km_revenue: null },
    { label: 'hotel: drop_off', platform: 'hotel', n: 492, revenue: 51200, revenue_per_trip: 104.1, priced_n: 492, priced_km: null, priced_km_revenue: null },
    { label: 'hotel: hourly', platform: 'hotel', n: 53, revenue: 8600, revenue_per_trip: 162.3, priced_n: 53, priced_km: null, priced_km_revenue: null }]);
  /* Every mix row carries the coverage fields, because the page divides by
     them: revenue over priced_n, not over n. A fixture missing priced_n makes
     the per-trip figures render as em-dashes in the smoke run and look fine. */
  if (by === 'payment') return r.json([
    { label: 'card', platform: null, n: 1642, revenue: 61200, priced_n: 1642, priced_km: 19800, priced_km_revenue: 61200,
      avg_km: 12.1, revenue_per_trip: 37.3, revenue_per_km: 3.09 },
    { label: 'cash', platform: null, n: 318, revenue: 14800, priced_n: 318, priced_km: 3900, priced_km_revenue: 14800,
      avg_km: 12.3, revenue_per_trip: 46.5, revenue_per_km: 3.79 },
    { label: 'uber_wallet', n: 83, revenue: 2900 }, { label: 'corporate', n: 41, revenue: 3400 }]);
  // Bookings only: fms rows are telematics twins of these same journeys and are
  // reported as their own figure, never as a slice of this ring.
  if (by === 'platform') return r.json([
    { label: 'uber', n: 1508, revenue: null, priced_n: 0 },
    { label: 'hotel', n: 131, revenue: 9073, priced_n: 131 },
    { label: 'yango', n: 43, revenue: 1900, priced_n: 43 }]);
  if (by === 'status') return r.json([
    { label: 'completed', n: 1962, revenue: 78400 }, { label: 'rider_cancelled', n: 91, revenue: 0 },
    { label: 'driver_cancelled', n: 31, revenue: 0 }]);
  if (by === 'fleet') return r.json([
    { label: 'ecosine', n: 1701, revenue: 68200 }, { label: 'egari', n: 383, revenue: 14100 }]);
  // product tiers — the point is that share of trips and share of revenue differ
  /* In the shape production sends: the platform inside the label and beside
     it, the bookings that carry a fare, and the two rates. */
  const mix = (label, n, revenue, priced_n, priced_km) => ({ label, platform: label.split(':')[0], n, revenue, priced_n, priced_km, priced_km_revenue: priced_km ? revenue : null,
    avg_km: priced_km ? +(priced_km / priced_n).toFixed(1) : null, revenue_per_trip: priced_n ? +(revenue / priced_n).toFixed(2) : null,
    revenue_per_km: priced_km ? +(revenue / priced_km).toFixed(2) : null });
  return r.json([
    mix('uber: UberX', 1204, 34900, 1101, 15400), mix('uber: Comfort', 486, 24300, 460, 6300), mix('uber: Black', 112, 18600, 98, 2100),
    mix('hotel: pick_and_drop', 81, 6073, 81, 1300), mix('hotel: drop_off', 50, 3000, 50, 610), mix('uber: Electric', 151, 4400, 140, 1450),
    mix('uber: Other', 9, 0, 0, 0)]);
});

/* Aggregated to the fleet, like the real endpoint: one row per
   (category, parent), with the roots present so the tree can nest and net.
   The per-driver shape this used to return was never read — the page
   folds on (parent, category) the moment it arrives. */
app.get('/api/earnings/components', (_, r) => r.json({
  /* One shape whether or not a period fits the window: the span is what tells a
     reader which range to ask for, and it is present either way. */
  overlapping: 0, first_period: '2026-08-24', last_period: '2026-08-30',
  /* Uber's weekly statement in the codes production files, three deep, with the
     payments feed (`earnings`) beside it, which repeats part of it, and one
     line named with no amount. Every parent is the sum of its children. */
  rows: [['your_earnings', null, 58410, 41], ['fare', 'your_earnings', 78400, 41], ['little_fare', 'fare', 74100, 41], ['surge', 'fare', 1900, 22],
    ['wait_time', 'fare', 1650, 31], ['cancellation', 'fare', 750, 19], ['service_fee', 'your_earnings', -19600, 41], ['taxes_earnings', 'your_earnings', -1000, 41],
    ['tax_on_service_fee', 'taxes_earnings', -980, 41], ['intermediary_charges_ams_airport_surcharge_driver_tax', 'taxes_earnings', -20, 9],
    ['tip', 'your_earnings', 610, 22], ['promotion', 'your_earnings', null, 3], ['payouts', null, -14800, 38], ['cash_collected', 'payouts', -14800, 38],
    ['reimbursements_expenses', null, 980, 12], ['refunds', 'reimbursements_expenses', 980, 12], ['toll', 'refunds', 980, 12],
    ['earnings', null, 1840, 14], ['net_fare', 'earnings', 1840, 14],
  ].map(([category, parent, amount, n]) => ({ category, parent, amount: amount == null ? null : String(amount), currency: 'AED', drivers: n, driver_accounts: n })),
}));

/* Ranked by tip RATE, so the ranking needs a fare base worth dividing by: the
   real endpoint has a 300-dirham floor and reports how many drivers it left
   unranked, because the top row used to be whoever had the smallest fare. */
app.get('/api/earnings/tips', (_, r) => {
  const rows = drivers.map((name, i) => ({
    driver_ext_id: `drv-${i}`, driver_name: name,
    tips: +(420 - i * 44).toFixed(2), fare: 12800 - i * 900,
    tip_pct: +(((420 - i * 44) / (12800 - i * 900)) * 100).toFixed(2),
  }));
  /* The FLEET's tips, deliberately larger than what these rows add up to: the
     ranked list is floor-filtered and capped, and #finance printed its sum as
     the fleet's tips until the endpoint started selecting the population
     separately. A fixture whose two figures agreed could not exercise the
     sentence that explains the gap. */
  const rankedTips = +rows.reduce((a, x) => a + x.tips, 0).toFixed(2);
  const rankedFare = rows.reduce((a, x) => a + x.fare, 0);
  r.json({ rows, fare_floor: 300, excluded_n: 11, total: rows.length,
    /* CAL-M1b: the running Uber week's REST tail, left out and named; empty here. */
    running_week: [],
    shown: rows.length, truncated: false,
    totals: { tips: +(rankedTips + 1860.4).toFixed(2), fare: rankedFare + 96500,
      drivers: rows.length + 11, tipped_drivers: rows.length + 4,
      ranked_tips: rankedTips } });
});

app.get('/api/context', (_, r) => {
  const out = [];
  for (let b = 30; b >= -3; b--) {
    const d = new Date(Date.now() - b * 864e5);
    const iso = d.toISOString().slice(0, 10);
    out.push({ day: iso + 'T00:00:00.000Z',
      temp_max: +(38 + Math.sin(b / 4) * 4 + rnd(-1, 2)).toFixed(1),
      precipitation: b === 9 ? 4.2 : 0, wind_max: +rnd(12, 26).toFixed(1),
      is_forecast: b < 0, hijri_month: 'Safar',
      is_ramadan: false, is_holiday: b === 14, holiday_name: b === 14 ? 'Islamic New Year' : null });
  }
  r.json(out);
});

/* Deliberately includes a collection hole and a partially-silent stretch: the
   whole point of this series is that a day nobody collected must not be drawn
   as a day nobody drove.

   BUILT ONCE PER DUBAI DAY, not once per request. It was rebuilt inside the
   handler with unseeded Math.random(), so two calls seconds apart returned 66
   and 80 for the same day — and the phone Today screen reads this endpoint
   twice per render, once for the claim and once for the chart. The screen
   therefore disagreed with itself, off a fixture, for no reason in the
   product. Keyed on today's date rather than merely memoised, so a server left
   running across midnight Dubai rolls over instead of serving yesterday. */
let dailyCache = null;
const dailySeries = () => {
  const key = dayISO(0).slice(0, 10);
  if (dailyCache && dailyCache.key === key) return dailyCache.rows;
  const rows = [];
  for (let b = 30; b >= 0; b--) {
    const d = dayISO(b).slice(0, 10);
    const uncollected = b >= 12 && b <= 17;
    const partial = !uncollected && b >= 18 && b <= 21;
    /* TODAY comes from the shared object rather than the curve, so this
       endpoint and /api/day cannot disagree about the day the Today screen is
       entirely about. */
    const trips = b === 0 ? TODAY.bookings
      : uncollected ? 0
        : Math.round(60 + Math.sin(b / 3) * 18 + wob(b, 0, 22) - (partial ? 30 : 0));
    rows.push({ d, trips,
      completed: b === 0 ? TODAY.completed : Math.round(trips * 0.94),
      cancelled: b === 0 ? TODAY.cancelled : Math.round(trips * 0.06),
      telematics_journeys: b === 0 ? TODAY.telematics
        : uncollected ? 0 : Math.round(trips * 1.3),
      km: b === 0 ? TODAY.km : uncollected ? null : Math.round(trips * wob(b + 100, 9, 14)),
      revenue: b === 0 ? TODAY.revenue
        : uncollected ? null : Math.round(trips * wob(b + 200, 28, 42)),
      priced_trips: b === 0 ? TODAY.priced : uncollected ? 0 : Math.round(trips * 0.15),
      drivers: b === 0 ? TODAY.drivers
        : uncollected ? 0 : 30 + Math.round(wob(b + 300, 0, 8)),
      sources_silent: uncollected ? 4 : partial ? 1 : 0,
      sources_expected: 4,
      silent_sources: uncollected ? ['uber', 'fms', 'hotel', 'yango'] : partial ? ['uber'] : null,
      uncollected });
  }
  dailyCache = { key, rows };
  return rows;
};

/* ── Tesla ────────────────────────────────────────────────────────────────
   Fixtured in the NOT-GRANTED state, because that is the state production is
   actually in and it is the one the page exists to explain. A fixture that
   showed a connected account would render the one screen nobody can currently
   see and would leave the "absent, and here is why" path — which is the whole
   product here — exercised by nothing.

   The counts are the real ones, measured on production 2026-09-10 through this
   very endpoint: 82 Teslas, 72 Model Y and 10 Model 3, of which 78 carry a VIN.
   The four Model Ys without one are in the fixture on purpose: a car with no
   VIN cannot be matched to anything Tesla returns, so the page has a number to
   render absent and a reason to give for it. */
/* ── cancellations ────────────────────────────────────────────────────────
   The third bucket is the point of the fixture, not an afterthought. One
   driver here works Yango, so `unattributed` is non-zero and the page's
   "Nobody said who" column, its pill, and the sentence under the table are all
   rendered by a test run rather than only existing in the source.

   Another driver has NO phone, because "not on the roster" is a state the
   operator meets and an em-dash there reads as a broken page. And one has no
   rating, so the column's `absent` sentence has something to describe.

   Shapes match api/cancellation_sql.js exactly — driver_ext_ids and
   unattributed_platforms are arrays, because the page maps over both. */
app.get('/api/cancellations', (req, r) => {
  /* `dropped` and `declined` are the two halves of by_driver and the fixture
     makes them DISAGREE about who is worst, because that is the whole point of
     splitting them: p3 works Bolt only and has the larger by_driver, almost
     all of it offers he did not take; p1 dropped more actual jobs. A fixture
     where the two orderings agree would render a page that looks right whether
     or not the split works. */
  const rows = [
    { person_key: 'p1', driver_name: 'Raja Aliyan Khalil', driver_ext_ids: ['d-1'],
      driver_ext_id: 'd-1', plates: ['L36397', 'L40561'], main_plate: 'L40561', with_outcome: 212,
      platforms: ['uber', 'yango'], bookings: 212, completed: 168, accepted: 212,
      cancelled: 44, by_driver: 9, dropped: 9, declined: 0, by_rider: 29, unattributed: 6,
      unattributed_platforms: ['yango'], on_offer_channel: false,
      driver_after_accept: 2, driver_declined_offer: 0, driver_cancelled_uber: 7,
      rating: 4.99, rating_platform: 'uber', phone: '971501234567' },
    { person_key: 'p2', driver_name: 'Ahmed Hassan', driver_ext_ids: ['d-2'],
      driver_ext_id: 'd-2', plates: ['L40759'], main_plate: 'L40759', with_outcome: 190,
      platforms: ['uber', 'bolt'], bookings: 190, completed: 171, accepted: 189,
      cancelled: 19, by_driver: 2, dropped: 1, declined: 1, by_rider: 17, unattributed: 0,
      unattributed_platforms: [], on_offer_channel: true,
      driver_after_accept: 1, driver_declined_offer: 1, driver_cancelled_uber: 0,
      rating: 4.86, rating_platform: 'uber', phone: '971559876543' },
    /* No phone on the roster, and no rating filed. Both are real states and
       both have their own sentence rather than a dash. Bolt only, and his
       by_driver is the largest on the page while his dropped count is the
       smallest — the ranking this split exists to stop. */
    { person_key: 'p3', driver_name: 'Muhammad Sameer', driver_ext_ids: ['d-3'],
      driver_ext_id: 'd-3', plates: [], main_plate: null, with_outcome: 61,
      platforms: ['bolt'], bookings: 61, completed: 54, accepted: 33,
      cancelled: 35, by_driver: 34, dropped: 6, declined: 28, by_rider: 1, unattributed: 0,
      unattributed_platforms: [], on_offer_channel: true,
      driver_after_accept: 3, driver_declined_offer: 28, driver_cancelled_uber: 3,
      rating: null, rating_platform: null, phone: null },
  ];
  const sum = (k) => rows.reduce((a, x) => a + (x[k] || 0), 0);
  const unattr = sum('unattributed');
  /* The whole fleet, drivers with no cancellation included: the real route's
     all / on_offer_channel / off_offer_channel. Two drivers here cancelled
     nothing (one on Bolt, one not), so a rate divided by `rows` alone differs
     from the true one and a page that did so is caught. */
  const group = (list, quiet) => {
    const s = (k) => list.reduce((a, x) => a + (x[k] || 0), 0);
    const g = { drivers: list.length + 1, bookings: s('bookings') + quiet, with_outcome: s('with_outcome') + quiet,
      completed: s('completed') + quiet, accepted: s('accepted') + quiet, cancelled: s('cancelled'), dropped: s('dropped') };
    return { ...g, rate_pct: Math.round((g.dropped / g.accepted) * 1000) / 10, cancel_pct: Math.round((g.cancelled / g.with_outcome) * 1000) / 10 };
  };
  const onB = group(rows.filter((x) => x.on_offer_channel), 78), offB = group(rows.filter((x) => !x.on_offer_channel), 119);
  const all = {};
  for (const k of ['drivers', 'bookings', 'with_outcome', 'completed', 'accepted', 'cancelled', 'dropped']) all[k] = onB[k] + offB[k];
  all.rate_pct = Math.round((all.dropped / all.accepted) * 1000) / 10;
  all.cancel_pct = Math.round((all.cancelled / all.with_outcome) * 1000) / 10;
  r.json({
    from: dayISO(30), to: dayISO(0), platform: req.query.platform || null, fleet: req.query.fleet || null, rows,
    all, on_offer_channel: onB, off_offer_channel: offB,
    totals: { drivers: rows.length, cancelled: sum('cancelled'), by_driver: sum('by_driver'),
      dropped: sum('dropped'), declined: sum('declined'),
      by_rider: sum('by_rider'), unattributed: unattr },
    offer_channel_drivers: rows.filter((r) => r.on_offer_channel).length,
    offer_channels: ['bolt'],
    unattributed_why: unattr
      ? 'Yango does not say who cancelled, so these are counted and kept apart.'
      : null,
  });
});

/* /api/history — the hero sparklines' series (api/history_routes.js).
   ─────────────────────────────────────────────────────────────────────────
   The same shape as the real route, from the real module's own registry and
   window rule (imported, not copied, for the reason the performance import
   above gives), over made-up values. Every kind of gap the real route sends
   is in here, so a page that drew a null as zero, or dropped the reason, is
   caught by the browser tests: today left out of a daily line, one day in
   the middle not measured, a week still running, a week before any cash.
   An unreadable start time is absent in the route's own words. */
app.get('/api/history', (req, r) => {
  const page = String(req.query.page || '');
  const P = H_PAGES[page];
  if (!P) return r.status(400).json({ error: 'page must name a page whose hero carries a history', pages: Object.keys(H_PAGES) });
  const asked = req.query.metrics
    ? [...new Set(String(req.query.metrics).split(',').map((s) => s.trim()).filter(Boolean))] : P.metrics;
  const bad = asked.filter((m) => !P.metrics.includes(m));
  if (!asked.length || bad.length) return r.status(400).json({ error: `#${page} carries no series called ${bad.join(', ')}`, metrics: P.metrics });
  if (P.needs === 'id' && !req.query.id) return r.status(400).json({ error: `#${page} is one person's page — name the account with ?id=` });
  const today = dubaiDay(new Date());
  const w = historyWindow(req, P, today);
  const meta = (m) => ({ metric: m, label: H_METRICS[m].label, unit: H_METRICS[m].unit, grain: H_METRICS[m].grain,
    source: H_METRICS[m].source, basis: H_METRICS[m].basis, class: H_METRICS[m].cls });
  const absent = (m, why) => ({ ...meta(m), absent: why, points: [], measured: 0, of: 0 });
  const base = { page, grain: P.grain, from: w.from, to: w.to, today, fleet: req.query.fleet || null,
    platform: req.query.platform || null, cut: w.cut };
  if (w.future) return r.json({ ...base, series: Object.fromEntries(asked.map((m) => [m, absent(m, 'the window asked for begins after today, so it holds no history yet')])) });
  const built = new Date(Date.now() - 9 * 60e3).toISOString();
  const buckets = [];
  if (P.grain === 'week') for (let d = hMondayOf(w.from); d <= w.to; d = hAddDays(d, 7)) buckets.push(d);
  else for (let d = w.from; d <= w.to; d = hAddDays(d, 1)) buckets.push(d);
  const startOk = /^([01]?\d|2[0-3]):([0-5]\d)$/.test(String(req.query.start ?? '').trim());
  const series = {};
  for (const m of asked) {
    if (m === 'late' && !startOk) {
      series[m] = absent(m, String(req.query.start ?? '').trim() === ''
        ? 'No start time was set, so nobody is marked late or on time.'
        : `"${String(req.query.start).trim().slice(0, 20)}" is not a time this page can read. Give it as HH:MM on a 24-hour clock — `
          + '06:00, not 6am — and nobody is judged until it can be.');
      continue;
    }
    let run = 0;
    const points = buckets.map((d, i) => {
      const p = { d, v: null, why: null };
      const end = P.grain === 'week' ? hAddDays(d, 6) : d;
      if (P.grain === 'day' && d >= today) { p.why = 'today is still being collected, so it is not drawn as a finished day'; return p; }
      if (m === 'money' && end >= today) { p.why = 'this week is still running — 4 of its 7 days so far'; return p; }
      if (m === 'cash_ceiling' || m === 'cash_carriers') {
        p.as_of = end < today ? end : today;
        if (i === 0) { p.why = `no valued cash fare is on record for anyone here by ${p.as_of}`; return p; }
        run += 4200 + ((i * 611) % 2300);
        p.v = m === 'cash_ceiling' ? Math.round(run * 100) / 100 : 180 + i * 3;
        return p;
      }
      if (i === 3) {
        p.why = m === 'late' ? 'Uber gave no online time for anybody on this day, so nobody can be judged'
          : m === 'money' ? 'bookings this week, and no statement or priced fare covers them yet'
            : 'no booking channel reported anything on this day';
        /* The count rides beside the sentence, as the route sends it. */
        if (m === 'money') p.bookings = 6;
        return p;
      }
      p.v = m === 'late' ? 4 + ((i * 7) % 9)
        : m === 'money' ? Math.round((1650 + ((i * 317) % 900)) * 100) / 100
          : m === 'cancelled' ? 38 + ((i * 13) % 25)
            : m === 'km' ? 14000 + ((i * 977) % 3000)
              : m === 'revenue' ? 41000 + ((i * 1733) % 9000)
                : m === 'completed' ? 690 + ((i * 29) % 80) : 740 + ((i * 31) % 90);
      if (m === 'late') p.reported = 60 + i;
      if (m === 'money') { p.money_days = 6; p.sources = ['statement']; }
      return p;
    });
    series[m] = { ...meta(m), absent: null,
      ...(m === 'late' ? { expected_start: String(req.query.start).trim().padStart(5, '0') } : {}),
      ...(m.startsWith('cash_') ? { as_of: built } : {}),
      built: { [H_METRICS[m].source]: built },
      points, measured: points.filter((p) => p.v != null).length, of: points.length };
  }
  r.json({ ...base, series });
});

app.get('/api/tesla/status', (_, r) => r.json({
  region: 'eu', api_base: 'https://fleet-api.prd.eu.vn.cloud.tesla.com',
  client_configured: true, granted: false, live: null,
  teslas: [
    { model: 'Model Y', plates: 72, with_vin: 68, ecosine: 54, egari: 18 },
    { model: 'Model 3', plates: 10, with_vin: 10, ecosine: 10, egari: 0 },
  ],
  total_teslas: 82,
  why: 'The Tesla application is configured but nobody has approved it against the Tesla '
    + 'account that owns the cars. Those credentials authenticate the app, not the vehicles — '
    + 'until somebody signs in, Tesla answers with an empty list, and that is a fact about the '
    + 'grant rather than about the fleet.',
}));

app.get('/api/tesla/connect', (_, r) => r.json({
  url: 'https://fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/authorize?response_type=code'
    + '&client_id=00000000-0000-0000-0000-000000000000'
    + '&redirect_uri=https%3A%2F%2Fexample.invalid%2Fteslaredirect'
    + '&scope=openid+offline_access+vehicle_device_data+vehicle_location&state=fixture',
  redirect_uri: 'https://example.invalid/teslaredirect',
  expires_in_min: 60,
  note: 'Open this as the person whose Tesla account owns the cars. Approving it grants '
    + 'read-only access — vehicle data and location, no commands.',
}));

/* Shape-pinned even though the page will not call it while granted is false:
   the smoke test asserts a fixture exists for every route the UI can reach,
   and "unreachable today" is not "unreachable". */
app.get('/api/tesla/vehicles', (_, r) => r.json({
  status: 200, count: 0, vehicles: [],
  why: 'The token is valid and Tesla returned no vehicles. That means the account that approved '
    + 'this application does not have the cars in it — a fleet is usually held in a Tesla '
    + 'Business account, and each car has to be in that account before it appears here.',
}));

app.get('/api/trips/daily', (req, r) => {
  const out = dailySeries();
  /* HONOUR THE WINDOW, so a today-only range can be tested at all.
     ─────────────────────────────────────────────────────────────────────────
     This served the same thirty days whatever from/to it was given, which is
     why nothing caught the phone printing "0 bookings a day" over 523
     bookings: the defect only appears when the window contains no COMPLETE
     day, and the mock could not produce such a window. A fixture that cannot
     express the shape a bug lives in is a fixture that certifies the bug.

     Bounds are Dubai-local calendar dates, matched against the row's own `d`,
     the same way api/server.js bounds against trip_norm.local_day. */
  const from = String(req.query.from || '').slice(0, 10);
  const to = String(req.query.to || '').slice(0, 10);
  const win = (from || to)
    ? out.filter((x) => (!from || x.d >= from) && (!to || x.d <= to))
    : out;
  r.json(foldGrain(win, grainOf(req)));
});

/* The CSV export, fixtured so the header row can be compared against the real
   one. A download is the one response in this API that nothing JSON-shaped
   guards: JSON.parse fails on it, so the shape check would have skipped it and
   the columns could drift for months without a test noticing. Comparing the
   header line is the CSV equivalent of "fixture rows lack X", so the columns
   here MUST track api/export_routes.js. */
const EXPORT_COLS = {
  day: ['day', 'fleet', 'channel', 'bookings', 'completed', 'drivers', 'driver_accounts',
    'vehicles',
    'km', 'priced_bookings', 'fares', 'currency'],
  trip: ['day', 'fleet', 'channel', 'trip_id', 'requested_at', 'ended_at', 'driver_name',
    'driver_ext_id', 'plate', 'pickup_addr', 'dropoff_addr', 'distance_km',
    'product', 'payment_type', 'status', 'outcome', 'price', 'currency'],
};
/* One driver, one day. The shape matters more than the values: the renderer
   joins three feeds on one clock and each of them can legitimately be empty —
   a day with no availability collected, a gap the tracker did not cover. The
   fixture carries all three so the smoke test compares a full shape. */
/* The KEPT per-day record. Distinct from /api/driver/day, which is one day in
   detail — this is the stored row per day, which is what answers a window the
   provider no longer serves. online_min is deliberately NULL on one of them:
   a day nobody collected availability for is not a day the driver was offline,
   and the renderer has to keep being able to tell those apart. */
/* Supply against demand, every hour of the week. The fixture deliberately
   leaves some hours with NO availability, because that is the shape the real
   data has — Uber serves 31 days and nothing older, and an hour nobody
   collected must not draw as an hour with no drivers. */
/* The optimiser: two areas that are the SAME place under different names, so
   the page's own warning about that is exercised rather than described. */
app.get('/api/optimise', (req, r) => {
  const AREAS = ["Dubai Int'l Airport", 'Al Garhoud', 'Downtown Dubai', 'Dubai Marina',
    'Business Bay', 'Deira', 'Al Barsha', 'Nakhlat Jumeira'];
  const slots = [];
  for (let dow = 0; dow < 7; dow++) {
    for (const [i, area] of AREAS.entries()) {
      for (const h of [7, 9, 13, 17, 18, 21]) {
        const pickups = Math.max(0, Math.round(6 + Math.sin((h + i) / 2) * 5 + (h > 16 ? 6 : 0)));
        const arrivals = Math.max(0, Math.round(pickups * (i === 0 ? 1.8 : i === 1 ? 0.1 : 0.7)));
        if (pickups + arrivals < 3) continue;
        /* Most bookings carry no price — Uber publishes none — so the
           average is over a MINORITY of the pickups, and one area in the
           fixture has none at all. That is the shape the page has to render
           without printing "AED 0" as though the place earned nothing. */
        const pricedPickups = i === 3 ? 0 : Math.max(1, Math.round(pickups * 0.12));
        slots.push({ area, dow, h, occurrences: 4, pickups, arrivals,
          gap: pickups - arrivals, per_occurrence: Math.round((pickups / 4) * 100) / 100,
          priced_pickups: pricedPickups,
          avg_fare: pricedPickups ? 40 + i * 9 : null });
      }
    }
  }
  const movesAll = slots.filter((s) => s.gap > 0 && s.pickups >= 4)
    .map((s) => ({ ...s, gap_per_occurrence: Math.round((s.gap / s.occurrences) * 100) / 100,
      weekly: Math.round((s.gap / s.occurrences) * 100) / 100 }))
    .sort((a, b) => b.gap_per_occurrence - a.gap_per_occurrence);
  const moves = movesAll.slice(0, 40);
  const surplusAll = slots.filter((s) => s.gap < 0 && s.arrivals >= 4)
    .map((s) => ({ ...s, idle_per_occurrence: Math.round((-s.gap / s.occurrences) * 100) / 100 }))
    .sort((a, b) => b.idle_per_occurrence - a.idle_per_occurrence);
  const surplus = surplusAll.slice(0, 20);
  /* Two of the mock's own areas, so the charging caveat is exercised. */
  const SITES = [
    { label: 'Al Garhoud', names: ['Al Garhoud', "Dubai Int'l Airport"] },
    { label: 'Dubai Production City', names: ['Dubai Production City'] },
  ];
  const waits = [];
  for (let dow = 0; dow < 7; dow++) {
    for (const [i, area] of AREAS.entries()) {
      for (const h of [6, 7, 13, 16, 18]) {
        waits.push({ area, dow, h,
          handovers: 3 + ((dow + i + h) % 9),
          median_wait_min: 35 + ((i * 13 + h * 7) % 110),
          charging_site: SITES.find((x) => x.names
            .some((nm) => area.toLowerCase() === nm.toLowerCase()))?.label || null,
          idle_h: Math.round((4 + ((dow * 3 + i * 5 + h) % 13)) * 10) / 10 });
      }
    }
  }
  waits.sort((a, b) => b.idle_h - a.idle_h);
  const placed = slots.reduce((a, s) => a + s.pickups, 0);
  /* Over every area and hour, as the route counts it (not the 40 listed). */
  const gap = slots.reduce((a, s) => a + Math.max(0, s.gap), 0);
  r.json({
    window: [req.query.from || '2026-07-30', req.query.to || '2026-08-29'],
    areas_seen: AREAS.length, slots_seen: slots.length,
    placed_bookings: placed, empty_arrivals: gap,
    empty_arrival_pct: placed ? Math.round((gap / placed) * 1000) / 10 : null,
    idle_h_between_jobs: Math.round(waits.reduce((a, w) => a + w.idle_h, 0) * 10) / 10,
    charging_sites: SITES.map((x) => x.label),
    charging_aliases: SITES.filter((x) => x.names.length > 1)
      .map((x) => ({ site: x.label, written: x.names })),
    idle_h_at_charging_sites: Math.round(waits.filter((w) => w.charging_site)
      .reduce((a, w) => a + w.idle_h, 0) * 10) / 10,
    idle_h_charging_pct: Math.round((waits.filter((w) => w.charging_site)
      .reduce((a, w) => a + w.idle_h, 0) / waits.reduce((a, w) => a + w.idle_h, 0)) * 1000) / 10,
    handovers: waits.reduce((a, w) => a + w.handovers, 0),
    median_wait_overall: 52,
    waits: waits.slice(0, 40), moves, surplus, slots,
    totals: { waits: waits.length, moves: movesAll.length, surplus: surplusAll.length, slots: slots.length },
    shown: { waits: Math.min(waits.length, 40), moves: moves.length, surplus: surplus.length, slots: slots.length },
    note: 'An area is the second dash-separated segment of the address text, not a polygon, and '
      + "two providers can write one place two ways — Terminal 3 is addressed both as Dubai Int'l "
      + 'Airport and as Al Garhoud. `waits` follows each VEHICLE instead. Gaps over four hours are '
      + 'excluded as shift ends rather than waiting.',
  });
});

/* ── the availability feed as the real one is shaped ──────────────────────
   This fixture answered the same 168 cells whatever chips were on the address,
   which is precisely the defect that had just been fixed in the route it
   stands in for: /api/supply/balance divided one fleet's job hours by both
   fleets' online hours, and one platform's by a platform that reports no
   availability at all. A mock that keeps the old behaviour makes the browser
   smoke run agree with the bug — #supply?platform=bolt rendered a full grid
   and a 99% idle rate here while the real route now answers covered:false.

   So the three facts about the real feed are modelled, and only those three.
   driver_timeline_event carries platform 'uber' and nothing else
   (src/sources/uber_timeline.js writes SRC = 'uber' at :29 and stamps it at
   :143), so a chip for any other channel has no feed to read. It carries both
   fleets, unevenly: over 2026-08-06 → 2026-09-05, /api/compare/period sums
   driver_day.online_min — the same ONLINE spans, rolled up by
   src/rollup.js:927-932 — at 1,074,609 minutes for ecosine and 534,900 for
   egari, so ecosine is 67% of the online time against egari's 33%, while the
   job halves split 71/29. And it reaches back about 31 days and no further, so
   a window that ends before it starts has demand and no supply.

   That last one is why the window is read at all: the uncovered state has TWO
   reasons on the real route, and a fixture that can only produce one leaves
   the other rendering only in production. #supply?platform=bolt exercises
   'no-feed' and a window ending before 2026-08-03 exercises 'outside-window'.

   Every total is null and not 0 in that state, which is what the route now
   sends: a fixture that answers 0 online hours teaches the page that zero is a
   reachable value here, and the page's whole job is to say the figure is
   absent instead. */
const SUPPLY_FEED = { platforms: ['uber'], from: '2026-08-03', to: '2026-09-02', days: 31 };
/* online share first, jobs share second — the two differ, which is the entire
   point of splitting the denominator as well as the numerator. */
const SUPPLY_SHARE = {
  fleet: { ecosine: [0.67, 0.71], egari: [0.33, 0.29] },
  platform: { uber: [1, 0.9] },
};
const SUPPLY_BASIS = 'Online hours are split across the hours they were actually online in.';

app.get('/api/supply/balance', (req, r) => {
  const platform = req.query.platform || null;
  const fleet = req.query.fleet || null;
  const to = String(req.query.to || '').slice(0, 10);

  /* A channel the collector has never written a row for is not a quiet
     channel, and no width of window reaches it. */
  const noFeed = platform != null && !SUPPLY_FEED.platforms.includes(platform);
  /* The feed exists for this selection and this window sits entirely before
     its reach — the case that predates the collector. */
  const beforeFeed = !noFeed && to !== '' && to < SUPPLY_FEED.from;
  if (noFeed || beforeFeed) {
    r.json({
      cells: [],
      totals: { online_h: null, on_job_h: null, idle_h: null, jobs: null,
        idle_pct: null, jobs_per_online_h: null },
      covered: false,
      uncovered: { reason: noFeed ? 'no-feed' : 'outside-window',
        platforms: SUPPLY_FEED.platforms },
      measured: null,
      /* The job half's channels (CAL-T3): none, with no feed in the window. */
      job_platforms: [],
      basis: SUPPLY_BASIS,
    });
    return;
  }

  /* Composed, not one-or-the-other: both chips can be on the address at once,
     and a fixture where the fleet chip silently stops mattering as soon as a
     platform chip is set is the same class of blindness this is fixing. */
  const [pOn, pJob] = (platform && SUPPLY_SHARE.platform[platform]) || [1, 1];
  const [fOn, fJob] = (fleet && SUPPLY_SHARE.fleet[fleet]) || [1, 1];
  const onShare = pOn * fOn;
  const jobShare = pJob * fJob;
  const cells = [];
  for (let dow = 0; dow < 7; dow++) {
    for (let h = 0; h < 24; h++) {
      if (h < 5 && dow % 3 === 0) continue;                 // uncollected
      const online = Math.round((4 + Math.sin(h / 3) * 3 + (h > 16 ? 6 : 0)) * onShare * 10) / 10;
      const jobs = Math.max(0, Math.round(online * (h > 6 && h < 23 ? 0.9 : 0.1) * jobShare / onShare));
      const onJob = Math.round(jobs * 0.35 * 10) / 10;
      /* Per OCCURRENCE of the weekday, exactly as the real route answers: a
         30-day window holds five of two weekdays and four of the rest. The
         fixture used to omit this, so a page that summed the 168 cells and
         called the result the window's total looked correct here and was
         wrong by a factor of four against production. */
      const occurrences = dow < 2 ? 5 : 4;
      cells.push({ dow, h, occurrences, online_h: online, drivers: Math.max(1, Math.round(online / 2)),
        on_job_h: onJob, idle_h: Math.round((online - onJob) * 10) / 10, jobs,
        total_online_h: Math.round(online * occurrences * 10) / 10,
        total_jobs: jobs * occurrences,
        jobs_per_online_h: online ? Math.round((jobs / online) * 100) / 100 : null });
    }
  }
  const s = (k) => cells.reduce((a, c) => a + (c[k] || 0) * c.occurrences, 0);
  r.json({
    cells,
    totals: { online_h: Math.round(s('online_h')), on_job_h: Math.round(s('on_job_h')),
      idle_h: Math.round(s('idle_h')), jobs: s('jobs'),
      idle_pct: Math.round((s('idle_h') / s('online_h')) * 100),
      jobs_per_online_h: Math.round((s('jobs') / s('online_h')) * 100) / 100 },
    covered: true,
    uncovered: null,
    /* The span the availability feed actually covers inside the window, which
       is what every hour figure above is over. Uber serves about 31 days of
       it and nothing older. */
    measured: { from: SUPPLY_FEED.from, to: SUPPLY_FEED.to, days: SUPPLY_FEED.days,
      narrower_than_window: false },
    /* The channels the job half is counted over (CAL-T3): the feed's own,
       as the real route reads them from driver_timeline_event. */
    job_platforms: SUPPLY_FEED.platforms,
    basis: SUPPLY_BASIS,
  });
});

app.get('/api/supply/areas', (_, r) => r.json({
  areas: [
    { area: 'Al Garhoud', waits: 412, median_wait_min: 34, mean_wait_min: 51, waiting_h: 350.2 },
    { area: 'Business Bay', waits: 288, median_wait_min: 41, mean_wait_min: 58, waiting_h: 278.4 },
    { area: 'Dubai Marina', waits: 190, median_wait_min: 28, mean_wait_min: 39, waiting_h: 123.5 },
    { area: '(unrecorded)', waits: 96, median_wait_min: 46, mean_wait_min: 62, waiting_h: 99.2 },
  ],
  basis: 'Measured from a dropoff to that driver’s next request.',
}));

app.get('/api/driver/days', (req, r) => {
  const days = Array.from({ length: 6 }, (_, i) => {
    const day = dayISO(6 - i).slice(0, 10);
    const known = i > 1;
    const onJob = 120 + i * 7;
    return {
      day, fleet_id: 'ecosine', trips: 8 + i, completed: 7 + i, cancelled: 1,
      km: 96.4 + i, fares: null,
      first_min: 8 * 60 + 30, last_min: 21 * 60 + 10,
      on_job_min: onJob, wait_min: 430 - i * 5, longest_wait_min: 96,
      online_min: known ? 690 : null,
      idle_online_min: known ? 690 - onJob : null,
      computed_at: new Date(Date.now() - 3600e3).toISOString(),
    };
  });
  const covered = days.filter((d) => d.online_min != null);
  /* When the record was written. The live figures beside it come from the trip
     feed, which moves between collections, so today can differ by a trip or
     two — and a page that cannot date the record cannot tell a lag from a
     discrepancy. */
  const computedAt = days.reduce(
    (a, d) => (d.computed_at && (a == null || d.computed_at > a) ? d.computed_at : a), null);
  r.json({
    days,
    computed_at: computedAt,
    basis: 'One row per day, written after every collection and kept.',
    online_days: covered.length,
    totals: {
      computed_at: computedAt,
      days: days.length,
      trips: days.reduce((a, d) => a + d.trips, 0),
      on_job_min: days.reduce((a, d) => a + d.on_job_min, 0),
      wait_min: days.reduce((a, d) => a + d.wait_min, 0),
      online_min: covered.reduce((a, d) => a + d.online_min, 0),
      idle_online_min: covered.reduce((a, d) => a + d.idle_online_min, 0),
    },
  });
});

app.get('/api/driver/day', (req, r) => {
  const day = String(req.query.day || dayISO(1)).slice(0, 10);
  const mins = (h, m) => h * 60 + m;
  const trip = (i, s, e, extra = {}) => ({
    external_id: `uber-day-${i}`, platform: 'uber', fleet_id: 'ecosine', plate: 'A 12345',
    requested_at: `${day}T0${Math.floor(s / 60)}:00:00.000Z`,
    ended_at: `${day}T0${Math.floor(e / 60)}:00:00.000Z`,
    status: 'completed', outcome: 'completed',
    distance_km: 8.4, price: null, currency: 'AED', product: 'UberX', payment_type: 'cash',
    pickup_addr: 'Dubai Marina - Dubai - United Arab Emirates',
    dropoff_addr: 'DXB Terminal 3 - Dubai - United Arab Emirates',
    s, e, past_midnight: false, ...extra,
  });
  /* The car's day (2026-10-13): fixes every five minutes 09:20–13:40 in A
     12345, parked at Dubai Marina, driving with a passenger during the three
     jobs, and one fix on ground nothing has ever named (the caption for it is
     a sentence, not a blank). Movement is computed by the REAL arithmetic
     (api/day_movement.js) over these fixes, so the mock cannot draw a day the
     server would not. */
  const iso = (m) => new Date(Date.parse(`${day}T00:00:00+04:00`) + m * 60000).toISOString();
  const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const jobs = [[mins(9, 43), mins(9, 54)], [mins(12, 38), mins(12, 47)], [mins(13, 7), mins(13, 23)]];
  const dayFixes = [];
  for (let m = mins(9, 20); m <= mins(13, 40); m += 5) {
    const onJob = jobs.some(([a, b]) => m > a && m <= b);
    const k = jobs.findIndex(([a, b]) => m > a && m <= b);
    const unnamed = m === mins(12, 10);
    /* On a job the car runs a straight line out from the stand and back,
       about 0.6 km a minute — a real drive's shape, not a zig-zag. */
    const [js, je] = k >= 0 ? jobs[k] : [0, 1];
    const f = k >= 0 ? (m - js) / (je - js) : 0;
    const out = f < 0.5 ? f * 2 : (1 - f) * 2;
    dayFixes.push({ plate: 'A 12345', source: 'fms', at: iso(m), time: hm(m), m,
      lat: onJob ? 25.247 - 0.03 * out : unnamed ? 25.251 : 25.247,
      lng: onJob ? 55.347 - 0.04 * out : unnamed ? 55.352 : 55.347,
      speed: onJob ? 42 : unnamed ? 14 : 0, passenger: onJob,
      area: unnamed ? null : onJob ? 'Jumeirah Lakes Towers' : 'Dubai Marina',
      area_votes: unnamed ? null : onJob ? 120 : 312, area_seen: unnamed ? null : onJob ? 160 : 340 });
  }
  const windows = custodyWindows({ own: jobs.map(([s, e]) => ({ plate: 'A 12345', s, e, kind: 'booking' })),
    spells: [{ s: mins(9, 20), e: mins(19, 35) }] }).map((w) => ({ ...w, to: Math.min(w.to, mins(13, 40)) }));
  const runs = carRuns(dayFixes);
  const statusSp = [
    { status: 'online', s: mins(9, 20), e: mins(9, 43), went_online: { where: 'Dubai Marina', within_min: 0, lat: 25.247, lng: 55.347, votes: 312, of: 340, why: null } },
    { status: 'ontrip', s: mins(9, 43), e: mins(9, 54) }, { status: 'online', s: mins(9, 54), e: mins(12, 38) },
    { status: 'ontrip', s: mins(12, 38), e: mins(12, 47) }, { status: 'online', s: mins(12, 47), e: mins(13, 7) },
    { status: 'ontrip', s: mins(13, 7), e: mins(13, 23) }, { status: 'online', s: mins(13, 23), e: mins(19, 35) },
    { status: 'offline', s: mins(19, 35), e: 1440 },
  ];
  r.json({
    day,
    driver: { id: req.query.id || 'u-khalid', name: 'Khalid A', keys: [req.query.id || 'u-khalid'] },
    trips: [
      trip(1, mins(9, 43), mins(9, 54)),
      trip(2, mins(12, 38), mins(12, 47), { product: 'Comfort', payment_type: 'apple_pay' }),
      trip(3, mins(13, 7), mins(13, 23)),
    ],
    /* Two spans, one placed and one not, because the page has to render both
       and a fixture where everything resolves would hide the absent case —
       which on production is the common one for a night shift with no tracker
       coverage. */
    online: [
      { s: mins(9, 20), e: mins(19, 35), open_ended: false, closed_by: null,
        went_online: { where: 'Dubai Marina', within_min: 4, lat: 25.247, lng: 55.347,
          votes: 312, of: 340, why: null } },
      /* OPEN-ENDED: the last ONLINE Uber sent, with nothing after it yet. The
         span is drawn to the earlier of now and the end of the day and the flag
         says which — the common shape on this fleet, since Uber sends ONLINE as
         a repeated heartbeat and stops sending it the moment a driver is
         dispatched. A fixture where every span closes would let the renderer
         regress to drawing the two the same. */
      /* closed_by 'collection': the bar stops at 23:40 because that is the last
         moment anybody asked Uber, not because the driver stopped. The other
         values are 'now' (still running as far as we know) and 'day' (only the
         calendar closed it) — three different claims that look identical on a
         chart, which is why the fixture carries one of them. */
      /* Ends at 22:17 — the SAME minute `collection.collected_to_min` below
         reports — because that is what closed_by 'collection' MEANS. A fixture
         whose band ran to 23:40 under this flag would render a hover saying
         "23:40 is the last moment we asked Uber" one line above a caption
         saying collection last reached 22:17: the page contradicting itself in
         two adjacent sentences, certified by the fixture. */
      { s: mins(21, 10), e: mins(22, 17), open_ended: true, closed_by: 'collection',
        went_online: { where: null,
          why: 'the nearest named position is 96 minutes away, too far to call it the same place' } },
    ],
    /* How much of the day has actually been asked about. The timeline runs a
       few times a day and the trips every half hour, so the right-hand end of
       the online band is routinely the collector's reach rather than the
       driver's evening — and the page has to be able to say which. */
    collection: {
      source: 'uber_timeline',
      every_hours: 3,
      last_run_at: `${day}T18:17:00.000Z`,
      collected_to_min: mins(22, 17),
      /* The last event we HOLD, which cannot be later than the last moment we
         asked: an event after `collected_to_min` would mean we hold something
         we could not have fetched. 21:10 Dubai is the dangling ONLINE itself —
         the newest thing in the stream, and the reason the band is open. */
      last_event_at: `${day}T17:10:00.000Z`,
      last_event_min: mins(21, 10),
      platforms: ['uber'],
      complete: false,
      why: 'This day is still being collected. The availability feed runs every 3 hours and last '
        + 'reached 22:17, so the remaining 1h 43m of the day has not been fetched yet. A band that '
        + 'stops there is the record stopping, not necessarily the driver.',
    },
    fixes: dayFixes,
    basis: 'A job runs from the request to the dropoff, so it contains the drive to the rider.',
    online_known: true,
    goes_online_in: [{ area: 'Dubai Marina', spans: 1 }],
    online_spans_unplaced: 1,
    place_basis: 'Uber returns no coordinates — not on trips, not on the online timeline — so where '
      + 'someone went online is read from the tracker in the same car, at the fix nearest in time. '
      + 'The area name comes from the fleet\'s own history: every FMS trip arrives with both a '
      + 'position and an address, and those pairs name the ground within about half a kilometre.',
    status_spans: statusSp,
    status_basis: 'Uber\u2019s live status feed, read every few minutes: online, on a trip, offline.',
    status_stale: null,
    movement: {
      windows: windows.map((w) => ({ plate: w.plate, from: w.from, to: w.to, core_from: w.core_from, core_to: w.core_to,
        stretched: w.stretched, basis: w.basis, overlap: false, shared: [], second_tracker: null })),
      others: [],
      runs, segments: movementSegments(dayFixes, windows), totals: movementTotals(dayFixes, windows, runs),
      /* The car before he was in it — counted apart, never shown as his. */
      outside_fixes: 6, absent: null,
      basis: 'A car is this driver\u2019s from his first to his last evidence in it, stretched to the edges of the online spell.',
    },
    today: false,
    now_min: null,
  });
});

app.get('/api/export/trips.csv', (req, r) => {
  const grain = req.query.grain === 'trip' ? 'trip' : 'day';
  const cols = EXPORT_COLS[grain];
  const day = dayISO(1).slice(0, 10);
  /* Both fleets in one file, which is the property the page's link exists for:
     with no fleet chip set the export covers both organisations and each row
     names its own. A single-fleet fixture would let that regress unseen. */
  const row = (fleet) => (grain === 'day'
    /* drivers then driver_accounts — two columns on purpose, because Finance
       reconciles this file against the pages and a header that does not say
       which reading it carries is a number nobody can re-derive. */
    ? [day, fleet, 'uber', 120, 113, 31, 47, 28, 1480.5, 18, 4210.75, 'AED']
    : [day, fleet, 'uber', `uber-1-1-${fleet}`, `${day}T09:12:00.000Z`, `${day}T09:41:00.000Z`,
      'Khalid A', 'u-khalid', 'A 12345', 'Dubai Marina', 'DXB T3', 24.4,
      'UberX', 'card', 'completed', 'completed', 78.5, 'AED']);
  const body = [cols.join(','), row('ecosine').join(','), row('egari').join(',')].join('\n') + '\n';
  r.setHeader('content-type', 'text/csv; charset=utf-8');
  r.setHeader('content-disposition', `attachment; filename="trips-${grain}.csv"`);
  r.setHeader('x-export-rows', '2');
  r.send(body);
});

/* {rows, shown, history} — the endpoint returns the CURRENT target per platform
   and type, not a page of history. The mock returned a bare array, which is the
   shape the browser smoke test would then be validating against something the
   server no longer sends. */
/* Revenue by channel. The shape that matters is the DARK row: a channel with
   thousands of bookings and no money at all, which is what Uber is until its
   earnings surfaces are collected. A fixture where every channel reports a fare
   would make the page look finished. */
app.get('/api/revenue', (_, r) => {
  /* Every configured channel appears, whether or not it delivered anything —
     including the one that delivered nothing, which this page's own docstring
     calls the most useful row on it and which used never to be returned at
     all. Each row carries the collector's last verdict, so an empty channel
     says WHY it is empty. */
  const health = {
    uber: { collection_status: 'ok', collection_error: null, collection_at: dayISO(0) },
    hotel: { collection_status: 'ok', collection_error: null, collection_at: dayISO(0) },
    yango: { collection_status: 'ok', collection_error: null, collection_at: dayISO(0) },
    bolt: { collection_status: 'partial', collection_at: dayISO(0),
      collection_error: 'FI roster ecosine: code=503 NOT_AUTHORIZED hint=COMPANIES_NOT_ALLOWED' },
  };
  const platforms = [
    /* uber_fees / uber_fee_bookings: Uber's own fee on the priced fares and
       how many carry it (FIX-STATUS UNS); null and 0 where nothing is priced. */
    { platform: 'uber', bookings: 6142, completed_trips: 4391, priced_bookings: 0, chargeable_bookings: 4422, uncharged_bookings: 1720, fares: null, priced_km: null,
      uber_fees: null, uber_fee_bookings: 0,
      km: 78400, drivers: 61, vehicles: 74, payouts: null, cash: null, payout_periods: 0,
      components: null, tips: null, fare_coverage_pct: 0, revenue_per_km: null,
      per_km_basis: null, per_km_km: null,
      first_at: dayISO(30), last_at: dayISO(0), best: null, payout_drivers: 0, payout_accounts: 0,
      first_period: null, last_period: null, payout_days: 0, payout_coverage_pct: null,
      booking_days: 31, payout_coverage_days: null, payout_coverage_base: null,
      basis: 'none', basis_note: 'no fare on any booking and no payout reported — this channel’s money is dark',
      statement_net: 61200, statement_gross: 78400, statement_fees: 17200, statement_tips: 610,
      statement_salik: 2400, statement_cash: 12400, statement_bank: 46200, statement_days: 31,
      statement_drivers: 58 },
    { platform: 'hotel', bookings: 1267, completed_trips: 1251, priced_bookings: 1267, chargeable_bookings: 1267, uncharged_bookings: 0, fares: 61400, priced_km: 15600,
      uber_fees: null, uber_fee_bookings: 0,
      km: 15600, drivers: 22, vehicles: 31, payouts: null, cash: null, payout_periods: 0,
      components: null, tips: null, fare_coverage_pct: 100, revenue_per_km: 3.94,
      per_km_basis: 'fares', per_km_km: 15600,
      first_at: dayISO(30), last_at: dayISO(0), best: 61400, payout_drivers: 0, payout_accounts: 0,
      first_period: null, last_period: null, payout_days: 0, payout_coverage_pct: null,
      booking_days: 31, payout_coverage_days: null, payout_coverage_base: null,
      basis: 'fares', basis_note: 'fares reported on 1267 of 1267 bookings',
      statement_net: 14200, statement_gross: 15800, statement_fees: 1600, statement_tips: 0,
      statement_salik: 0, statement_cash: 0, statement_bank: 14200, statement_days: 31,
      statement_drivers: 21 },
    /* basis `partial_payout` — a real payout that reaches only part of the
       days the channel worked. This is the shape production's uber row is in
       on any window wider than the statements (209 of 365 days at
       2026-09-02T13:16Z), and it is the row that separates the two counts
       #revenue prints: it is MEASURED (its money is inside `accounted`) and it
       is UNDER-COVERED (it is inside `undercovered_bookings`), and it must
       never be inside `dark_bookings`. The fixture had no partial_payout row
       at all, so neither branch of that split was reachable from the mock. */
    { platform: 'yango', bookings: 214, completed_trips: 149, priced_bookings: 96, chargeable_bookings: 154, uncharged_bookings: 60, fares: 4180, priced_km: 1180,
      uber_fees: null, uber_fee_bookings: 0,
      km: 2640, drivers: 9, vehicles: 11, payouts: 3210, cash: 640, payout_periods: 12,
      components: null, tips: null, fare_coverage_pct: 44.9, revenue_per_km: 1.22,
      per_km_basis: 'payout', per_km_km: 2640,
      first_at: dayISO(30), last_at: dayISO(0), best: 3210, payout_drivers: 9, payout_accounts: 12,
      first_period: dayISO(28).slice(0, 10), last_period: dayISO(0).slice(0, 10),
      payout_days: 17, payout_coverage_pct: 54.8,
      /* Coverage is measured against the days the channel WORKED (booking_days),
         not the calendar window — see api/income_sql.js coverage(). */
      booking_days: 31, payout_coverage_days: 17, payout_coverage_base: 31,
      basis: 'partial_payout',
      basis_note: 'net payout covering only 17 of the 31 day(s) this channel worked (54.8%) '
        + '— the rest of this channel’s money has not been collected yet',
      statement_net: 3400, statement_gross: 4250, statement_fees: 850, statement_tips: 60,
      statement_salik: 40, statement_cash: 480, statement_bank: 3020, statement_days: 17,
      statement_drivers: 9 },
    { platform: 'bolt', bookings: 618, completed_trips: 431, priced_bookings: 121, chargeable_bookings: 445, uncharged_bookings: 173, fares: 5100, priced_km: 1490,
      uber_fees: null, uber_fee_bookings: 0,
      km: 7300, drivers: 14, vehicles: 18, payouts: null, cash: null, payout_periods: 0,
      components: null, tips: null, fare_coverage_pct: 19.6, revenue_per_km: 3.42,
      first_at: dayISO(30), last_at: dayISO(0), best: 5100, payout_drivers: 0, payout_accounts: 0,
      first_period: null, last_period: null, payout_days: 0, payout_coverage_pct: null,
      basis: 'partial_fares',
      basis_note: 'fares on only 121 of 618 bookings (19.6%) — the rest of this channel’s money is not collected' },
  ].map((x) => ({ ...x, ...health[x.platform] }));
  /* first_period / last_period on each row and components_span beside them:
     the tree is read from report weeks wholly inside the window, and the
     route says which days that is (CAL-R9). This fixture's tree covers the
     whole window. */
  const cspan = { first_period: dayISO(30).slice(0, 10), last_period: dayISO(0).slice(0, 10) };
  /* Uber's weekly statement in the codes production files (Aug to Dec 2026),
     three deep, with one code api/public/uber_lines.js has no name for, and
     the payments feed (`earnings`) beside it, which repeats part of it. */
  const line = (category, parent, amount, drivers) => ({ platform: 'uber', category, parent, amount, drivers, driver_accounts: drivers, ...cspan });
  const components = [
    line('your_earnings', null, 58410, 58),
    line('fare', 'your_earnings', 78400, 58), line('little_fare', 'fare', 74100, 58), line('surge', 'fare', 1900, 31),
    line('wait_time', 'fare', 1650, 44), line('cancellation', 'fare', 750, 29),
    line('service_fee', 'your_earnings', -19600, 58), line('taxes_earnings', 'your_earnings', -1000, 58),
    line('tax_on_service_fee', 'taxes_earnings', -980, 58), line('intermediary_charges_ams_airport_surcharge_driver_tax', 'taxes_earnings', -20, 12),
    line('tip', 'your_earnings', 610, 34),
    line('payouts', null, -12400, 44), line('cash_collected', 'payouts', -12400, 44),
    line('reimbursements_expenses', null, 2400, 41), line('refunds', 'reimbursements_expenses', 2400, 41),
    line('toll', 'refunds', 2100, 41), line('airport_fee_partner', 'refunds', 260, 9), line('a_new_uber_line', 'refunds', 40, 2),
    line('earnings', null, 1840, 34), line('net_fare', 'earnings', 1900, 34),
  ];
  r.json({
    window: [dayISO(30).slice(0, 10), dayISO(0).slice(0, 10)], window_days: 31,
    platforms, components,
    /* CAL-M1b: the running Uber week's REST tail, left out and named; empty here. */
    running_week: [],
    /* span_days and gap_days since SIB7: `days` is the days the weeks cover,
       and this fixture's weeks leave none of the span out. */
    components_span: { from: cspan.first_period, to: cspan.last_period, days: 31, span_days: 31, gap_days: 0,
      window_days: 31, whole_window: true },
    /* Summed from the four rows above rather than typed, because the page
       divides them by each other: `accounted` is the CHOSEN figure per channel
       (hotel's fares 61,400 + yango's payout 3,210 + bolt's partial fares
       5,100), accounted_bookings is the bookings on those three channels, and
       dark_bookings is uber's 4,422 and the 324 of bolt's 445 that could carry a fare — the two channels whose
       money is absent rather than under-covered. accounted_fares,
       accounted_payouts, accounted_platforms, statement_platforms and the
       undercovered_* pair were all missing here while the real route returns
       them; the shape check only compares top-level keys, so a fixture whose
       `totals` lacked half of them stayed green while the page fell to its
       fallback text. */
    totals: { bookings: 8241, priced_bookings: 1484, chargeable_bookings: 5934, uncharged_bookings: 2307, fares: 70680, payouts: 3210, cash: 640,
      statement_net: 78800, statement_cash: 12880, statement_bank: 63420,
      tips: 1840,
      accounted: 69710, accounted_fares: 66500, accounted_fares_uber_fee: null, accounted_payouts: 3210, accounted_fare_bookings: 812,
      /* The statement basis api/income_sql.js now prefers, and the bank side
         under its own name: accounted_payouts sums only the rows COUNTED on
         their payout, which is no longer where most of the money is. */
      accounted_statements: 3210, accounted_statement_platforms: ['uber'],
      reported_payouts: 3210, reported_payout_platforms: ['uber'],
      reported_payout_days: 30, undercovered_income: null,
    uncounted_payouts: null, uncounted_payout_platforms: [], uncounted_payout_bases: [],
      accounted_bookings: 2099, accounted_platforms: ['bolt', 'hotel', 'yango'],
      statement_platforms: ['hotel', 'uber', 'yango'],
      dark_bookings: 4746, dark_pct: 57.6, no_fare_bookings: 4746,
      undercovered_bookings: 214, undercovered_pct: 2.6,
      undercovered_payouts: 3210, undercovered_platforms: ['yango'] },
    caveat: 'uber, bolt account for 4746 of 8241 bookings in this window and report little or no money. '
      + 'Every fleet-wide revenue figure in this product is over what did land, so all of them understate '
      + 'what the fleet took.',
    measured_platforms: ['hotel'],
    silent_platforms: [],
  });
});

/* Reconciliation: bank payout against on-trip net + tips + salik − cash, per
   month or per day of one month. The shapes that matter: a month with work and
   NO statement (expected null, never 0 — the surface does not reach that far
   back), a month whose statement names only some of the drivers the bank paid
   (so the row shows what was actually compared beside what was reported), and
   deltas landing in each tone band so the smoke run exercises the green, warn
   and critical pills rather than only one of them. */
app.get('/api/reconcile', (req, r) => {
  const note = 'Bank payout ≈ on-trip net + tips + salik − cash collected: what the '
    + 'platform wires is what the fleet earned on-trip, plus tips and toll reimbursements, '
    + 'minus the cash its drivers already hold — proven to 0.7% on July 2026. The gap is '
    + 'measured over the driver-days BOTH sides describe, never over a whole month against '
    + 'a fraction of one.';
  const round2 = (v) => Math.round(v * 100) / 100;
  /* The delta is the difference of the two COVERED figures — the money on the
     (driver, day) pairs both sides describe — not of the two full columns. A
     fixture that subtracted the full ones would let the page ship the very bug
     it was built to show. */
  const finish = (row, grain = 'm') => {
    const expected = row.ontrip_net == null ? null
      : round2(row.ontrip_net + (row.tips || 0) + (row.salik || 0) - (row.cash_collected || 0));
    const matched = row.matched_pairs || 0;
    const expectedCovered = !matched ? null
      : round2(row.expected_covered != null ? row.expected_covered : expected);
    const bankCovered = !matched ? null
      : round2(row.bank_covered != null ? row.bank_covered : row.bank_payout);
    const delta = expectedCovered == null || bankCovered == null ? null
      : round2(bankCovered - expectedCovered);
    return { platform: req.query.platform || '*', accrual: false, ...row,
      expected_payout: expected, expected_covered: expectedCovered, bank_covered: bankCovered,
      payout_platforms: row.bank_payout == null ? [] : (row.payout_platforms || [req.query.platform || 'uber']),
      matched_pairs: matched, matched_drivers: row.matched_drivers || 0,
      /* CAL-M1b: days whose only statement is the running week's REST tail. */
      running_days: row.running_days || 0, running_why: row.running_why || null,
      matched_days: row.matched_days || 0, bank_drivers: row.bank_drivers || 0,
      ontrip_drivers: row.ontrip_drivers || 0, delta,
      /* Only a month row can hold an accrual: the day grain answers the same
         question with `accrual` on the row itself. */
      bank_accrued: grain === 'm' ? (row.bank_accrued != null ? row.bank_accrued : null) : null,
      accrual_days: grain === 'm' ? (row.accrual_days || 0) : null,
      /* The report window each side was measured over. Uber spreads a weekly
         report across its days and also serves daily measurements for the
         recent horizon, so a month can hold both — min and max differing is
         what "1- and 7-day reports mixed" is printed from. A row nothing
         reported a window for carries null, not 1. */
      expected_period_days_min: row.expected_period_days_min !== undefined
        ? row.expected_period_days_min : (row.ontrip_net == null ? null : 7),
      expected_period_days: row.expected_period_days !== undefined
        ? row.expected_period_days : (row.ontrip_net == null ? null : 7),
      bank_period_days_min: row.bank_period_days_min !== undefined
        ? row.bank_period_days_min : (row.bank_payout == null ? null : 7),
      bank_period_days: row.bank_period_days !== undefined
        ? row.bank_period_days : (row.bank_payout == null ? null : 7),
      /* How much of the row Uber's rolling statement window still covers. A
         month that straddles the edge is part of a month measured against a
         whole one, and its delta is not a discrepancy. */
      days_in_horizon: row.days_in_horizon !== undefined ? row.days_in_horizon
        : (grain === 'm' ? 30 : 1),
      days_total: row.days_total !== undefined ? row.days_total : (grain === 'm' ? 30 : 1),
      statement_partial: row.statement_partial !== undefined ? row.statement_partial : false,
      /* True where the compared span cuts a report period, so one side is an
         average and the other a measurement — the open-week case. */
      period_cut: row.period_cut !== undefined ? row.period_cut : false,
      delta_pct: delta == null || !expectedCovered
        ? null : Math.round((delta / Math.abs(expectedCovered)) * 1000) / 10 };
  };
  const totalsOf = (rows) => {
    const sum = (k) => {
      const xs = rows.map((x) => x[k]).filter((v) => v != null);
      return xs.length ? round2(xs.reduce((a, b) => a + b, 0)) : null;
    };
    /* The real endpoint's rule: a partial or an open period has both halves
       and is not compared. This mock added them back until 2026-12-25. */
    const rec = rows.filter((x) => x.delta != null && !x.statement_partial && !x.period_cut);
    const left = rows.filter((x) => x.delta != null && !rec.includes(x));
    const over = (k) => (rec.length ? round2(rec.reduce((a, x) => a + (x[k] || 0), 0)) : null);
    const recExpected = rec.reduce((a, x) => a + x.expected_covered, 0);
    const delta = rec.length ? round2(rec.reduce((a, x) => a + x.delta, 0)) : null;
    return { trips: sum('trips'), ontrip_net: sum('ontrip_net'), tips: sum('tips'),
      salik: sum('salik'), cash_collected: sum('cash_collected'),
      expected_payout: sum('expected_payout'), bank_payout: sum('bank_payout'),
      expected_covered: over('expected_covered'), bank_covered: over('bank_covered'),
      not_comparable_rows: left.length, accrual_rows: 0,
      not_comparable_reasons: [...new Set(left.map((x) => (x.statement_partial ? 'part of the month is outside Uber’s statement window'
        : 'the month is still inside an open report period')))],
      matched_pairs: rows.reduce((a, x) => a + (x.matched_pairs || 0), 0),
      reconciled_rows: rec.length, delta,
      delta_pct: delta != null && recExpected ? Math.round((delta / Math.abs(recExpected)) * 1000) / 10 : null };
  };
  const lastDayOf = (ym) => {
    const [y, mo] = ym.split('-').map(Number);
    return `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`;
  };

  const month = req.query.month || null;
  if (month) {
    const [y, mo] = month.split('-').map(Number);
    const daysIn = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const rows = Array.from({ length: daysIn }, (_, i) => {
      const d = `${month}-${String(i + 1).padStart(2, '0')}`;
      // Beyond the 22nd nothing has landed yet; day 5 has no statement and
      // day 9 no payout, so the drill shows dashes where a source is silent.
      if (i >= 22) return finish({ d, trips: null, ontrip_net: null, tips: null, salik: null,
        cash_collected: null, ontrip_days: 0, bank_payout: null, payout_days: 0 }, 'd');
      const net = 5800 + (i % 7) * 240;
      const stmt = i !== 4;
      const paid = i !== 8;
      const bank = paid ? round2(net * 0.82 + 120 + (i % 5) * 60) : null;
      const expected = stmt
        ? round2(net + (60 + (i % 3) * 10) + (170 + (i % 4) * 12) - (1150 + (i % 6) * 90)) : null;
      // Of the 52 drivers the bank paid that day, the statement names some.
      const matchedDrivers = stmt && paid ? 34 + (i % 7) : 0;
      // Three tone bands, so the pills are all exercised by one drill.
      const band = [0.9, 5.5, 22][i % 3];
      const expectedCovered = matchedDrivers ? round2(expected * (matchedDrivers / 52)) : null;
      return finish({ d, trips: 220 + (i % 5) * 14,
        ontrip_net: stmt ? net : null, tips: stmt ? 60 + (i % 3) * 10 : null,
        salik: stmt ? 170 + (i % 4) * 12 : null, cash_collected: stmt ? 1150 + (i % 6) * 90 : null,
        ontrip_days: stmt ? 1 : 0, ontrip_drivers: stmt ? 46 + (i % 5) : 0,
        bank_payout: bank, payout_days: paid ? 1 : 0,
        expected_covered: expectedCovered,
        bank_covered: expectedCovered == null ? null : round2(expectedCovered * (1 + band / 100)),
        matched_pairs: matchedDrivers, matched_drivers: matchedDrivers,
        matched_days: matchedDrivers ? 1 : 0, bank_drivers: paid ? 52 : 0 }, 'd');
    });
    return r.json({ grain: 'day', month,
      scope: { kind: 'month', label: month, from: `${month}-01`, to: lastDayOf(month),
        rows: rows.length },
      trips_source: 'rollup', rows, totals: totalsOf(rows),
      statement_horizon: { days: 192, from: '2026-02-22' }, note });
  }

  const rows = [
    // Work with no statement behind it: the surface does not reach March.
    { m: '2026-03', trips: 5820, ontrip_net: null, tips: null, salik: null, cash_collected: null,
      ontrip_days: 0, ontrip_drivers: 0, bank_payout: 148200, payout_days: 31,
      days_in_horizon: 0, days_total: 31, statement_partial: true },
    // A statement covering twelve days and two thirds of the drivers on them:
    // the shape that used to print as a 130% discrepancy.
    /* The seam: this month straddles today − EARNER_DAY_HORIZON, so part of it
       is a weekly report spread over its days and part a daily measurement.
       Carried in the fixture so the "1- and 7-day reports mixed" caption is
       exercised by a screenshot and not only by a unit test. */
    { m: '2026-04', bank_period_days_min: 1, bank_period_days: 7,
      /* The straddling month: only part of it is still inside Uber's rolling
         statement window, so its delta is grey rather than red. */
      days_in_horizon: 8, days_total: 30, statement_partial: true,
      trips: 6240, ontrip_net: 171400, tips: 2110, salik: 5230, cash_collected: 34600,
      ontrip_days: 12, ontrip_drivers: 41, bank_payout: 143210, payout_days: 30,
      expected_covered: 38100, bank_covered: 40260, matched_pairs: 468, matched_drivers: 39,
      matched_days: 12, bank_drivers: 58 },
    { m: '2026-05', trips: 6105, ontrip_net: 168300, tips: 1980, salik: 5010, cash_collected: 33800,
      ontrip_days: 31, ontrip_drivers: 55, bank_payout: 132600, payout_days: 31,
      expected_covered: 128400, bank_covered: 132600, matched_pairs: 1612, matched_drivers: 52,
      matched_days: 31, bank_drivers: 57 },
    { m: '2026-06', trips: 5570, ontrip_net: 152800, tips: 1720, salik: 4620, cash_collected: 30900,
      ontrip_days: 30, ontrip_drivers: 51, bank_payout: 109300, payout_days: 28,
      expected_covered: 118600, bank_covered: 109300, matched_pairs: 1400, matched_drivers: 50,
      matched_days: 28, bank_drivers: 54 },
    // The proven month: the identity holds to 0.7%.
    { m: '2026-07', trips: 7356, ontrip_net: 199930, tips: 2410, salik: 6110, cash_collected: 41800,
      ontrip_days: 31, ontrip_drivers: 58, bank_payout: 167820, payout_days: 31,
      expected_covered: 166650, bank_covered: 167820, matched_pairs: 1798, matched_drivers: 58,
      matched_days: 31, bank_drivers: 58 },
    { m: '2026-08', trips: 4820, ontrip_net: 132400, tips: 1610, salik: 4030, cash_collected: 27400,
      ontrip_days: 22, ontrip_drivers: 49, bank_payout: 104300, payout_days: 21,
      expected_covered: 98300, bank_covered: 104300, matched_pairs: 1029, matched_drivers: 49,
      matched_days: 21, bank_drivers: 53 },
    /* The month in progress. Uber's payout periods are weekly and are spread
       evenly across their own days, so an open week writes rows onto days that
       have not happened: AED 26,398 of this row's 54,227 is a projection. The
       day drill excludes those rows, which is why clicking this row used to
       halve every figure with nothing on screen to say why. */
    { m: '2026-09', period_cut: true,
      trips: 520, ontrip_net: 14200, tips: 180, salik: 430, cash_collected: 2900,
      ontrip_days: 2, ontrip_drivers: 44, bank_payout: 54227, payout_days: 6,
      bank_accrued: 26398, accrual_days: 4,
      expected_covered: 11910, bank_covered: 12180, matched_pairs: 88, matched_drivers: 44,
      matched_days: 2, bank_drivers: 51 },
  ].map((row) => finish(row));
  r.json({ grain: 'month', month: null,
    scope: { kind: 'all-time', label: 'every month on record',
      from: `${rows[0].m}-01`, to: lastDayOf(rows[rows.length - 1].m), rows: rows.length },
    trips_source: 'rollup', rows, totals: totalsOf(rows),
    statement_horizon: { days: 192, from: '2026-02-22' }, note });
});

app.get('/api/recommendations', (_, r) => r.json({ shown: 3, truncated: false, history: 42, rows: [
  { platform: 'uber', fleet_id: 'ecosine', rec_type: 'acceptance_rate', period_start: dayISO(28), period_end: dayISO(0),
    org_value: 0.79, target_value: 0.85, flagged_count: 14, flagged: true, updated_at: new Date().toISOString() },
  { platform: 'uber', fleet_id: 'ecosine', rec_type: 'cancellation_rate', period_start: dayISO(28), period_end: dayISO(0),
    org_value: 0.11, target_value: 0.06, flagged_count: 9, flagged: true, updated_at: new Date().toISOString() },
  { platform: 'uber', fleet_id: 'ecosine', rec_type: 'driver_rating', period_start: dayISO(28), period_end: dayISO(0),
    org_value: 4.82, target_value: 4.7, flagged_count: 2, flagged: false, updated_at: new Date().toISOString() },
] }));


/* ── commercial analytics fixtures ───────────────────────────────────────
   Shaped like the real responses, including the parts that are awkward: a
   settlement class whose revenue is null because the channel reports no fare,
   a source with a hole in the middle of its collecting span, and a vehicle
   whose premium shortfall is measured against its own model. */
const hotels = [
  { id: 'h-palm', name: 'Palm Grand' }, { id: 'h-marina', name: 'Marina Bay' },
  { id: 'h-creek', name: 'Creek View' }, { id: 'h-jbr', name: 'JBR Residences' },
];
const mixMethod = (method, settlement_class, label, meaning, lands_in, trips, priced_trips, revenue, km, platforms, foc_trips = 0) => (
  { method, settlement_class, label, meaning, lands_in, trips, priced_trips, foc_trips, revenue, km, platforms });
const ALL_MIX_METHODS = [
  mixMethod('card', 'card', 'Card through the platform', 'Charged to the rider’s card by the platform.', 'platform', 630, 20, 3400, 7900, ['uber']),
  mixMethod('wallet', 'wallet', 'Phone wallet or in the app', 'Apple Pay, Google Pay, PayPal, or paid inside the Bolt app.', 'platform', 210, 0, null, 2600, ['bolt', 'uber']),
  mixMethod('off_platform', 'off_platform', 'Paid outside the Uber app', 'Uber collected the fare outside its app and pays it out like any other fare.', 'platform', 470, 450, 26100, 6100, ['uber']),
  mixMethod('cash_driver', 'cash', 'Cash to the driver', 'The driver keeps it until he hands it in.', 'cash_drivers', 418, 76, 6460, 5050, ['hotel', 'uber']),
  mixMethod('cash_supervisor', 'cash', 'Cash to a supervisor', 'The office has it already.', 'cash_office', 12, 12, 840, 150, ['hotel']),
  mixMethod('pos', 'card', 'Card machine in the car', 'Paid on the fleet’s own card machine; it goes to the bank.', 'bank', 190, 190, 21400, 1900, ['hotel']),
  mixMethod('on_account', 'on_account', 'Billed to a hotel or company', 'Charged to the room, the hotel or a company. Owed until the hotel or company pays.', 'receivable', 84, 84, 9200, 1500, ['hotel']),
  mixMethod('salary', 'salary', 'Taken from a staff salary', 'Taken from an employee’s salary. Owed until the payroll pays it over.', 'receivable', 22, 22, 1900, 380, ['hotel']),
  mixMethod('complimentary', 'complimentary', 'Free of charge', 'Given free on purpose. No fare is charged.', 'nothing', 10, 0, null, 120, ['hotel'], 10),
];
const MIX_CLASSES = [['card', 'Card', 'Charged to the rider’s card.'], ['wallet', 'Phone wallet or in the app', 'Apple Pay, Google Pay, PayPal, or paid inside the Bolt app.'],
  ['off_platform', 'Paid outside the Uber app', 'Uber collected the fare outside its app and pays it out like any other fare.'], ['cash', 'Cash', 'The driver was handed money and is holding it until it is banked.'],
  ['on_account', 'Billed to a hotel or company', 'Charged to the room, the hotel or a company. Owed until the hotel or company pays.'],
  ['salary', 'Taken from a staff salary', 'Taken from an employee’s salary. Owed until the payroll pays it over.'], ['complimentary', 'Free of charge', 'Given free on purpose. No fare is charged.']];
/* ?platform=hotel answers the ways of paying a hotel booking has. */
const HOTEL_METHODS = ['cash_driver', 'cash_supervisor', 'pos', 'on_account', 'salary', 'complimentary'];
app.get('/api/settlement/mix', (req, r) => { const MIX_METHODS = req.query.platform === 'hotel' ? ALL_MIX_METHODS.filter((m) => HOTEL_METHODS.includes(m.method)) : ALL_MIX_METHODS;
  r.json({
  /* A hotel booking with no way of paying on it: the rest of the 1,253 the
     hotel summary counts, so the page's headline and its table can be set
     against each other. */
  ...(req.query.platform === 'hotel' ? (() => { const n = MIX_METHODS.reduce((a, m) => a + m.trips, 0); return { total_trips: 1253, unlabelled_trips: 1253 - n, unlabelled_platforms: ['hotel'] }; })()
    : { total_trips: 2140, unlabelled_trips: 96, unlabelled_platforms: ['bolt'] }),
  pos_driver: { trips: 190, priced_trips: 190, revenue: 21400 },
  pos_card: { on_cash: 1200, from: '2026-08-01', to: '2026-11-21', absent: null },
  cash_in_hand: { trips: 400, unvalued: 12, cash: 30800, card: 1200, card_from: '2026-08-01', card_to: '2026-11-21', absent: null, value: 29600,
    card_unplaced: { payments: 12, amount: 840.5 }, at_most: true },
  /* One row per way of paying, and the classes they fold into. */
  methods: MIX_METHODS.map((m) => ({ ...m, avg_fare: m.priced_trips ? Math.round(m.revenue / m.priced_trips * 100) / 100 : null })),
  methods_total: { trips: MIX_METHODS.reduce((a, m) => a + m.trips, 0), priced_trips: MIX_METHODS.reduce((a, m) => a + m.priced_trips, 0),
    revenue: MIX_METHODS.reduce((a, m) => a + (m.revenue || 0), 0) },
  classes: MIX_CLASSES.map(([cls, label, meaning]) => {
    const ms = MIX_METHODS.filter((m) => m.settlement_class === cls);
    const add = (k) => ms.reduce((a, m) => a + (m[k] || 0), 0);
    const priced = add('priced_trips'); const trips = add('trips');
    return { settlement_class: cls, label, meaning, trips, trip_share_pct: Math.round(trips / 2140 * 1000) / 10, priced_trips: priced,
      revenue: priced ? add('revenue') : null, avg_fare: priced ? Math.round(add('revenue') / priced * 100) / 100 : null, km: add('km'), foc_trips: add('foc_trips'),
      platforms: [...new Set(ms.flatMap((m) => m.platforms))].sort(), last_at: new Date().toISOString() };
  }).sort((a, b) => b.trips - a.trips),
}); });
app.get('/api/settlement/cash-exposure', (_, r) => r.json({
  unvalued_by_platform: { uber: 2 },
  /* Two numbers, both true, both named: driver_count is PEOPLE (the tile) and
     driver_rows is the rows of the list under it, which still shows one row per
     platform account on purpose. On production these read 159 and 252. */
  driver_count: 63, driver_rows: 71, shown: 8, truncated: true,
  drivers: drivers.map((d, i) => ({ driver_name: d, driver_ext_id: `drv-${i}`, cash_trips: 60 - i * 6,
    priced_cash_trips: Math.max(0, 14 - i * 2), cash_value: Math.max(0, 14 - i * 2) * 95,
    value_known_pct: Math.round((Math.max(0, 14 - i * 2) / (60 - i * 6)) * 100),
    /* The platform's own cash figure per person, which is what the Value known
       column cannot see: most of these people have one and no priced booking,
       which is the production shape. One has neither, so the "—" branch stays
       reachable. */
    statement_cash: i === 3 ? null : (60 - i * 6) * 47,
    statement_days: i === 3 ? 0 : 21 - i,
    /* One name spelled two ways is the production shape; both rows carry the
       same money and say so, so the dagger branch is reachable. */
    statement_name_rows: i === 1 || i === 2 ? 2 : 1,
    /* How many rows on this page are the same HUMAN. statement_name_rows asks
       the same question of the normalised name, which cannot reach the pairs
       the merge register holds. */
    person_rows: i === 1 || i === 2 ? 2 : 1,
    platforms: ['uber', 'hotel'], plates: [plates[i], plates[(i + 1) % plates.length]],
    last_cash_trip: new Date(Date.now() - i * 36e5).toISOString() })),
  total_cash_trips: 430, total_cash_value_known: 7300, value_known_pct: 20,
  total_statement_cash: 12034, statement_cash_drivers: 6,
  /* CAL-M1b: the running Uber week's REST tail, left out and named; empty here. */
  running_week: [],
  caveat: '342 of 430 cash trips come from a channel that does not report a fare, so the value column is a floor, not the total.',
}));
/* One row per counterparty — the group key used to carry driver_ext_id, which
   split one hotel into eight rows — and an ageing measured over the debt
   rather than over the selected window, which is why oldest_days here exceeds
   any range the page offers. */
/* WHERE THE MONEY IS (docs/WHERE-THE-MONEY-PLAN.md): built by the route's
   own assembler from sample parts, so the mock's figures add up exactly the
   way the real answer's do. Sample drivers, sample money. */
const wmParts = (from, to, today) => {
  const days = [];
  for (let d = from; d <= to && days.length < 31; d = wmAddDays(d, 1)) days.push(d);
  const uberDays = [];
  for (const fleet of ['ecosine', 'egari']) {
    const k = fleet === 'ecosine' ? 1 : 0.45;
    let open = 4000 * k;
    for (const day of days) {
      const monday = wmMonday(day) === wmAddDays(day, 7);
      const bank = monday && day !== from ? -open : 0;
      const credited = 16000 * k;
      const next = open + credited + bank;
      uberDays.push({ fleet, day, fares: 26000 * k, fee: -6600 * k, cash: 3600 * k,
        st: day < today ? { opening: open, closing: next + 40, bank, tips: 210 * k, taxes: -330 * k, refunds: 320 * k } : null,
        nextOpening: day < wmAddDays(today, -1) ? next : null });
      open = next;
    }
  }
  const wireDays = new Map();
  for (const d of days) if (wmMonday(d) <= today) for (const f of ['ecosine', 'egari']) {
    if (wmMonday(d) < today) wireDays.set(`uber|${f}|${wmMonday(d)}`, 1); }
  for (const d of days) if (wmMonday(d) < today) wireDays.set(`bolt|egari|${wmMonday(d)}`, 1);
  const others = days.flatMap((day) => [
    { platform: 'bolt', fleet: 'egari', day, fares: 1020, off: 300, cash: 470 },
    { platform: 'yango', fleet: 'ecosine', day, fares: 160, off: 35, cash: 50 },
    { platform: 'hotel', fleet: 'ecosine', day, fares: 3100, off: 0, cash: 570 }]);
  const n = days.length;
  return { from, to, today, uberDays, others, wireDays,
    commission: { bolt: { measured: true, kept: 0.294 }, yango: { measured: true, kept: 0.221 } },
    hotel: { cash_supervisor: 280 * n, card: 900 * n, on_account: 1090 * n, salary: 260 * n },
    card: { on_cash: 1020 * n, on_pos: 410 * n, unmatched: 670 * n, card_to: to < today ? to : wmAddDays(today, -1) },
    handins: { ever: 0, amount: 0 }, cashBasis: { bolt_price: 330 * n, fare_only: 0 } };
};
const WM_PEOPLE = ['Driver A', 'Driver B', 'Driver C', 'Driver D', 'Driver E', 'Driver F', 'Driver G', 'Driver H'];
/* The cost book (mock_costs.mjs), here because the Income Statement below reads
   the same made-up rows for a whole month. */
/* The accidents first: undoing an insurer's money is the cost book's address. */
const accidentBook = mountAccidentMocks(app);
const costBook = mountCostMocks(app);
/* The Income Statement (REV1): the same top as Where the money is below,
   the costs a fleet in this shape holds — charging measured, driver pay and
   Salik paid absent with their reasons. */
/* Unauthorized trips as cases and money (mock_unbooked.mjs); the Income
   Statement and Where the money is read its received money, as on production. */
const unbooked = mountUnbookedMocks(app);
const hotelBook = mountHotelInvoiceMocks(app, costBook.book);
const companyMoney = mountCompanyMocks(app, costBook.book, { hotelsOn: (...a) => hotelBook.packOn(...a), carsOf: (...a) => carBook.packOf(...a), incomeOf: (m) => incomeNow({ from: m, to: new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0, 12)).toISOString().slice(0, 10) }) });
function incomeNow(query) {
  const today = dubaiDay(Date.now());
  const to = query.to || today;
  const from = query.from || `${to.slice(0, 7)}-01`;
  const parts = wmParts(from, to, today); const only = query.platform || null;
  const top = assembleWhere({ ...parts, fleet: query.fleet || null, platform: only }).top;
  /* The days, by the server's own arithmetic (api/net_days.js). */
  const by_day = netByDay({ uberDays: only && only !== 'uber' ? [] : parts.uberDays, others: parts.others.filter((x) => !only || x.platform === only) });
  const filtered = query.fleet || query.platform;
  /* Stage 3: whole months, the cost book's own lines; other dates, the shape a
     window that is not whole months has. */
  const lastDay = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0, 12)).toISOString().slice(0, 10);
  const month = `${to.slice(0, 7)}-01`; const whole = from === month && to === lastDay(month) && to < today;
  const costs = costBook.lines(month); const sales = query.platform ? null : carBook.saleLine(from, to, query.fleet || null, whole && costBook.book.closedNow().some((c) => c.month === month)); const book = sales ? { ...costs, ops: [...costs.ops, sales] } : costs;
  const windowed = { by_day, whole_months: whole, months: [{ month, whole, closed: false }] };
  if (whole && !filtered) return { ...wmIncome(top, Object.fromEntries(book.cor.map((l) => [l.key, l])), { from, to, platform: null, fleet: null, ops: book.ops }), ...windowed };
  return { ...wmIncome(top, {
    charging: filtered ? { value: null, absent_reason: 'charging sessions are placed on a car, not yet on a fleet, so they are not split by fleet' }
      : { value: -19341.58, excl_vat: -18420.55, vat: -921.03, sessions: 612, kwh: 30120.4, at_most: true,
        note: '612 PowerDrive sessions, including VAT (AED 18,420.55 before VAT + AED 921.03 VAT, paid to the government); not split by who paid, so a session a driver paid from their own wallet is in it' },
    driver_pay: { value: null, absent_reason: 'no salary has ever been recorded on Monthly payroll and no monthly total is in, so what the drivers were paid is not known' },
    salik_paid: { value: null, absent_reason: 'the Salik the fleet pays is not recorded in FleetMirror for these dates: no statement and no monthly total is in' },
  }, { from, to, platform: query.platform || null, fleet: query.fleet || null, ops: book.ops, recovered: unbooked.recovered(from, to, { platform: query.platform || null }) }), ...windowed };
}
app.get('/api/finance/income-statement', (req, r) => { const d = incomeNow(req.query); const shut = d.whole_months && !req.query.fleet && !req.query.platform ? companyMoney.closedMonth(d.months[0].month) : null; r.json(shut ? { ...d, closed_month: shut } : d); });
app.get('/api/money/where', (req, r) => {
  const today = dubaiDay(Date.now());
  const to = req.query.to || today;
  const from = req.query.from || `${to.slice(0, 7)}-01`;
  const out = assembleWhere({ ...wmParts(from, to, today), fleet: req.query.fleet || null, platform: req.query.platform || null });
  const { held, answer } = mockHeld(from, to < today ? to : today, { today, staleDays: Number(req.query.stale_days) || 3 });
  /* Ids no fixture person carries (9001…): ids 1..8 are other people in the
     people fixture, and Received opened the form on one of them. */
  out.collect = { from, to, unplaced_cash: 140, people: held.people.filter((x) => x.with_driver > 0),
    note: `cash collected on ${from} to ${to} only: nothing earlier is counted, because no starting count of what each driver held is recorded` };
  out.cash_held = answer;
  out.flags = wmFlags(out, { today, staleDays: req.query.stale_days, handinsEver: 0 });
  out.flags_note = wmFlagsNote(from, today, req.query.stale_days);
  out.recovered_trips = unbooked.recovered(from, to, { platform: req.query.platform || null });
  r.json(out);
});
const statementOf = (req) => {
  const today = dubaiDay(Date.now());
  const to = req.query.to || today;
  const from = req.query.from || `${to.slice(0, 7)}-01`;
  const days = [];
  for (let d = from; d <= to && days.length < 31; d = wmAddDays(d, 1)) days.push(d);
  const wireDays = new Map();
  for (const d of days) if (wmMonday(d) < today) { wireDays.set(`uber|ecosine|${wmMonday(d)}`, 1); wireDays.set(`bolt|egari|${wmMonday(d)}`, 1); }
  const out = assembleDriver({ from, to, today, wireDays,
    uberDays: days.map((day, i) => ({ fleet: 'ecosine', day, fares: 560 + 20 * (i % 4), fee: -140, cash: 120, tips: 6, salik: 4,
      payout: day < today ? 440 + 20 * (i % 4) - 120 + 10 : 0, payout_rows: day < today ? 1 : 0 })),
    others: days.filter((_, i) => i % 3 === 0).map((day) => ({ platform: 'bolt', fleet: 'egari', day, fares: 160, off: 47, cash: 60 })),
    commission: { bolt: { measured: true }, yango: { measured: true } },
    card: { on_cash: 25 * days.length, on_pos: 0, days: days.map((day) => ({ day, on_cash: 25 })) },
    handins: { ever: 1, amount: 150, byDay: new Map([[days[1] || days[0], 150]]) },
    advances: { ever: 1, amount: 500, byDay: new Map([[days[0], 500]]) },
    cashDays: days.map((day, i) => ({ day, trips: 3, cash: 120 + (i % 3 === 0 ? 60 : 0) })),
    /* Bolt's tips and tolls off its orders, every trip in the feed. */
    tipsTolls: { rows: days.filter((_, i) => i % 3 === 0).map((day) => ({ platform: 'bolt', fleet: 'egari', day, tips: 2, tolls: 4 })),
      bolt: { priced: Math.ceil(days.length / 3), in_feed: Math.ceil(days.length / 3) }, yango: { held: true } },
    /* His share of the VAT on Uber's fee (5% of the 140 a day), from the
       fleet's own split, as the real route passes it (S5): the statement's
       commission is the fee and its VAT, itemised in fee_parts. */
    split: { uber: { vat: -7 * days.length } } });
  return out;
};
/* What the riders of these dates paid: the statement's own Gross Revenue, so
   the count of fares and the statement cannot name two sums. */
const grossOf = (req) => +statementOf(req).by_platform.reduce((a, p) => a + (Number(p.riders_paid) || 0), 0).toFixed(2);
app.get('/api/driver/money-statement', (req, r) => r.json({ person_id: Number(req.query.person) || 1, accounts: [{ platform: 'uber', ext_id: 'U-SAMPLE' }], ...statementOf(req), taken: null }));
/* /api/settlement/receivables and /api/money/cash-held are in mock_cash_books.mjs. */
app.get('/api/corporate/summary', (_, r) => r.json({
  bookings: 1253, priced: 1240, revenue: 138400, cost: null, has_cost: false, costed_revenue: null, costed_bookings: 0, gross_profit: null,
  cost_absent_reason: 'The hotel system files the price of the ride as its cost, so there is no real cost to take off.',
  zero_fare_trips: 3, unpriced_trips: 3, avg_fare: 111.2, km: 18600,
  revenue_per_km: 7.44, deadhead_km: 3120, deadhead_measured: 1140, deadhead_measured_pct: 91,
  deadhead_ratio_pct: 16.8, foc_trips: 10, overrun_trips: 7, scheduled_trips: 604, scheduled_pct: 48.2,
  /* Authorisation as GRANTED, not as an object that exists. On production every
     one of the 219 authorisation objects is `pending` with a null approver, so
     the honest fixture is a channel where the control is raised and never
     answered: 0 granted of 240 bookings that require approval, 225 of them
     still pending. authorized_pct is therefore 0 — the tile reads "nobody is
     exercising this control", which is what it is, and not "a rate that is
     low". */
  authorized_trips: 0, authorized_pct: 0, approval_required_bookings: 240,
  authorization_pending_trips: 225,
  /* Non-null only when the denominator is zero, so the page can say why the
     percentage is absent instead of printing 0% of nothing. */
  authorized_absent_reason: null,
  missing_trips: 0, guests: 812, properties: 4,
  drivers: 35, vehicles: 35, outside_dubai: 9, zoned: 707, outside_dubai_pct: 1.3,
  concentration_hhi: 3480, top_property: 'Palm Grand', partner_id: 'h-palm', top_property_share_pct: 55.5,
}));
app.get('/api/corporate/properties', (_, r) => r.json(hotels.map((h, i) => ({
  partner_id: h.id, name: h.name, bookings: 696 - i * 180, priced: 690 - i * 180,
  revenue: (696 - i * 180) * 110, cost: null, costed_revenue: null, avg_fare: 110 + i * 4,
  km: (696 - i * 180) * 14, revenue_per_km: 7.8 - i * 0.3, avg_deadhead_km: 2.4 + i * 0.8,
  foc: Math.max(0, 6 - i * 2), overrun: Math.max(0, 4 - i), scheduled: Math.round((696 - i * 180) * 0.48),
  scheduled_pct: 48, hourly: 20 - i * 4, pick_and_drop: 400 - i * 100, drop_off: 260 - i * 70,
  guests: 420 - i * 110, drivers: 30 - i * 5, bookings_per_guest: 1.66 - i * 0.1,
  first_at: dayISO(300), last_at: dayISO(i),
})).filter((h) => h.bookings > 0)));
app.get('/api/corporate/property', (req, res) => {
  const h = hotels.find((x) => x.id === req.query.id) || hotels[0];
  res.json({
    profile: { name: h.name, partner_id: h.id, bookings: 696, first_at: dayISO(300), last_at: dayISO(0),
      guests: 420, drivers: 30, vehicles: 28, revenue: 76560, priced: 690, avg_fare: 110.9 },
    daily: Array.from({ length: 24 }, (_, i) => ({ day: dayISO(23 - i).slice(0, 10),
      bookings: Math.round(20 + Math.sin(i / 3) * 8), revenue: Math.round(2200 + Math.cos(i / 4) * 500) })),
    types: [{ label: 'pick_and_drop', n: 400, revenue: 46000, avg_km: 15.2 },
      { label: 'drop_off', n: 260, revenue: 24800, avg_km: 12.1 },
      { label: 'hourly', n: 36, revenue: 5760, avg_km: 41.0 }],
    payments: [{ label: 'cash-driver', settlement_class: 'cash', label_class: 'Cash', n: 220, revenue: 23000 },
      { label: 'room-charge', settlement_class: 'on_account', label_class: 'Billed to a hotel or company', n: 166, revenue: 19200 },
      { label: 'pos-driver', settlement_class: 'card', label_class: 'Card', n: 190, revenue: 21400 },
      { label: 'posted-for-salary', settlement_class: 'salary', label_class: 'Taken from a staff salary', n: 120, revenue: 12960 }],
    guests: Array.from({ length: 18 }, (_, i) => ({ guest_id: `guest-${1000 + i}`, bookings: 9 - (i % 8),
      revenue: (9 - (i % 8)) * 112, room_no: String(1200 + i), first_at: dayISO(60 - i), last_at: dayISO(i) })),
    /* 40 of a property's 478 passengers were listed with nothing saying so. */
    guests_shown: 18, guests_truncated: true,
    drivers: drivers.map((d, i) => ({ driver_name: d, driver_ext_id: `drv-${i}`, bookings: 60 - i * 6,
      avg_deadhead_km: 1.8 + i * 0.4, revenue: (60 - i * 6) * 110 })),
    drivers_shown: drivers.length, drivers_truncated: false,
    dayparts: [{ label: 'night', n: 90 }, { label: 'morning', n: 210 }, { label: 'midday', n: 160 },
      { label: 'evening', n: 180 }, { label: 'late', n: 56 }],
  });
});
app.get('/api/corporate/guests', (_, r) => r.json({
  repeat_rooms: 37, repeat_bookings: 94, rooms_truncated: true,
  guests: Array.from({ length: 40 }, (_, i) => ({ guest_id: `guest-${2000 + i}`, bookings: 8 - (i % 7),
    revenue: (8 - (i % 7)) * 108, priced: 8 - (i % 7), properties: 1 + (i % 2),
    property: hotels[i % hotels.length].name, partner_id: 'h-palm', room_no: String(900 + i),
    purpose: i % 5 === 0 ? 'AIRPORT TRANSFER' : null, first_at: dayISO(90 - i), last_at: dayISO(i % 30),
    km: (8 - (i % 7)) * 14, span_days: 90 - i - (i % 30) })),
  // 300 of 875 guest rows reached the page, with nothing saying so.
  guests_shown: 40, guests_truncated: true,
  total_guests: 812, total_bookings: 1253, repeat_guests: 214, repeat_rate_pct: 26.4,
  bookings_from_repeat_pct: 48.1, bookings_with_room: 168, distinct_rooms: 139,
  id_is_per_booking: false, caveat: null,
  rooms: Array.from({ length: 10 }, (_, i) => ({ room_no: String(1200 + i), bookings: 6 - (i % 5),
    properties: 1, property: hotels[i % hotels.length].name, partner_id: 'h-palm', revenue: (6 - (i % 5)) * 110,
    first_at: dayISO(50 - i), last_at: dayISO(i) })),
}));
app.get('/api/corporate/leakage', (req, r) => {
  const kinds = [
    { kind: 'complimentary', label: 'Rides free of charge', why: 'Given free on purpose. Nothing was charged; the fare shown is what the ride would have cost.', n: 10 },
    { kind: 'overrun', label: 'Ran past the booked hours', why: 'An hourly charter that ran over its booked hours.', n: 7 },
    { kind: 'unpriced', label: 'Unpriced bookings (no fare at all)', why: 'The booking has no fare. Either it was never billed or the price never reached FleetMirror.', n: 3 },
    { kind: 'zero_priced', label: 'Zero-fare bookings (AED 0.00, not marked free)', why: 'The fare is AED 0.00 and the ride is not marked as free. Ask the hotel desk why.', n: 3 },
    { kind: 'unauthorized', label: 'Charged without an approval', why: 'A billed booking with no authorisation object attached, at a property whose own workflow requires one.', n: 12 },
    { kind: 'deadhead_exceeds_fare', label: 'Longer drive to the pickup than the ride itself', why: 'The unpaid approach leg was longer than the paid ride.', n: 46 },
    { kind: 'missing', label: 'Marked as a missing trip by the hotel system', why: 'The booking system itself flagged this record as incomplete.', n: 0 },
  ];
  const rows = req.query.kind ? Array.from({ length: 12 }, (_, i) => ({
    external_id: `bk-${i}`, requested_at: new Date(Date.now() - i * 72e5).toISOString(),
    ended_at: new Date(Date.now() - i * 72e5 + 18e5).toISOString(), driver_name: drivers[i % drivers.length],
    driver_ext_id: `drv-${i % drivers.length}`, plate: plates[i % plates.length],
    property: hotels[i % hotels.length].name, partner_id: hotels[i % hotels.length].id,
    product: ['pick_and_drop', 'hourly', 'drop_off'][i % 3], payment_type: 'room-charge',
    settlement_class: 'on_account', price: 120 - i * 4, cost: null, distance_km: 3 + i,
    deadhead_km: 12 - i * 0.4, hours: null, room_no: String(1100 + i), trip_purpose: null,
    over_run: false, has_authorization: i % 3 === 0, guest_id: `guest-${3000 + i}`,
  })) : [];
  r.json({ kinds: kinds.map((k) => ({ ...k, disabled: null })),
    summary: { total: 1253, overrun_value: 1840, foc_cost: null, foc_fare: 960, foc_km: 148.2, foc_hours: 6.4,
      wasted_km: 386.4, properties_requiring_approval: 2, properties: 6 },
    kind: req.query.kind || null, rows });
});
app.get('/api/corporate/approach', (req, r) => {
  const by = req.query.by || 'property';
  const labels = by === 'daypart' ? ['night', 'morning', 'midday', 'evening', 'late']
    : by === 'driver' ? drivers : by === 'type' ? ['pick_and_drop', 'drop_off', 'hourly']
      : by === 'zone' ? ['inside-dubai', 'outside-dubai'] : hotels.map((h) => h.name);
  r.json(labels.map((label, i) => {
    const bookings = 300 - i * 40, measured = Math.round((300 - i * 40) * 0.9);
    const deadhead = Math.round((2.4 + i * 0.7) * measured * 10) / 10;
    const paid = Math.round(bookings * 14.2 * 10) / 10;
    // The return leg is deliberately LARGER than the approach here, because
    // that is what the live data shows and it is the whole point of measuring
    // it: the leg this page used to omit is the bigger one.
    const measuredReturn = Math.round(measured * 0.76);
    const bothN = Math.round(measured * 0.7);
    const ret = Math.round((3.9 + i * 1.1) * measuredReturn * 10) / 10;
    const bothKm = Math.round((2.4 + i * 0.7 + 3.9 + i * 1.1) * bothN * 10) / 10;
    return { label, bookings, measured, measured_return: measuredReturn, measured_both: bothN,
      deadhead_km: deadhead, avg_deadhead_km: 2.4 + i * 0.7,
      return_km: ret, avg_return_km: 3.9 + i * 1.1,
      both_km: bothKm, avg_both_km: Math.round((6.3 + i * 1.8) * 100) / 100,
      paid_km: paid, ratio_pct: Math.round((deadhead / paid) * 1000) / 10,
      both_ratio_pct: Math.round((bothKm / paid) * 1000) / 10,
      stranded_15km: i % 3 === 0 ? 4 + i : 0 };
  }).filter((x) => x.bookings > 0));
});

/* Which drop-off points leave a driver furthest from the next job. Not where
   work happens — where it costs the most to walk away from. */
app.get('/api/corporate/stranding', (_, r) => {
  /* Ranked and capped, and it says so — bin/cap-audit.mjs found the real
     endpoint returning exactly its LIMIT with nothing said, and a mock that
     answered in the old shape would let the page's own disclosure rot. */
  const rows = ['Jebel Ali Free Zone', 'Al Qudra Rd', 'Dubai Investment Park', 'Hatta Rd',
    'Al Maktoum Airport', 'Dubai Marina', 'DXB T3', 'Deira']
    .map((place, i) => ({
      place, drops: 40 - i * 4, measured: 34 - i * 3,
      avg_return_km: Math.round((28 - i * 3.4) * 100) / 100,
      return_km: Math.round((28 - i * 3.4) * (34 - i * 3) * 10) / 10,
      worst_km: Math.round((46 - i * 4) * 10) / 10,
      over_15km: Math.max(0, 12 - i * 2),
      avg_paid_km: Math.round((9 + i * 1.6) * 10) / 10,
    }));
  r.json({ rows, total: rows.length + 5, shown: rows.length, truncated: true });
});
/* The highest car of each model IS one of the cars below. It was typed in, and
   a car at 12.5% stood under a "highest of this model" of 10.1%. */
const tierOf = (i) => { const trips = 400 - i * 40, black = i % 3 === 0 ? 0 : 30 - i * 3, comfort = i % 4 === 0 ? 2 : 20 - i * 2; return ((black + comfort) / trips) * 100; };
const TIER_BEST = [0, 1].map((odd) => Math.round(Math.max(...plates.map((_, i) => (i % 2 === odd ? tierOf(i) : 0))) * 10) / 10);
app.get('/api/tiers/by-vehicle', (_, r) => r.json({
  window: { from: dayISO(30).slice(0, 10), to: dayISO(0).slice(0, 10) },
  fleet_premium_pct: 12.1,
  /* The trip floor the two comparison columns rest on, and how many cars
     cleared it — returned so the page can name it instead of hardcoding a
     number in a tooltip that can drift from the arithmetic. */
  premium_min_trips: 20, premium_rated_vehicles: plates.length,
  total: plates.length, shown: plates.length, truncated: false,
  vehicles: plates.map((p, i) => {
    const trips = 400 - i * 40, black = i % 3 === 0 ? 0 : 30 - i * 3, comfort = i % 4 === 0 ? 2 : 20 - i * 2;
    const premium = black + comfort;
    return { plate: p, trips, black, comfort, electric: Math.round(trips * 0.44),
      uberx: trips - premium - Math.round(trips * 0.44), premium, km: trips * 12,
      avg_km: 12 + i * 0.3, make: i % 2 ? 'Lexus' : 'BYD', model: i % 2 ? 'ES' : 'Han EV',
      year: 2024, colour: i % 2 ? 'black' : 'white',
      premium_pct: Math.round((premium / trips) * 1000) / 10,
      model_key: i % 2 ? 'Lexus ES' : 'BYD Han EV', model_premium_pct: i % 2 ? 11.2 : 8.4,
      model_best_pct: TIER_BEST[i % 2],
      driver_refs: [{ name: drivers[i % drivers.length], id: `drv-${i % drivers.length}`, days: 24 },
        { name: drivers[(i + 1) % drivers.length], id: `drv-${(i + 1) % drivers.length}`, days: 4 }],
      driver_n: 2 + (i % 2),
      driver_accounts: 2 + (i % 2) + 1,
      // The shortfall is against the same MODEL's best, never the fleet's — a
      // BYD compared against a Lexus is a spec sheet, not a finding.
      premium_gap_pct: (() => {
        const best = TIER_BEST[i % 2], mine = (premium / trips) * 100;
        return best - mine > 5 ? Math.round((best - mine) * 10) / 10 : null;
      })() };
  }),
}));
app.get('/api/tiers/mix', (_, r) => r.json(
  ['night', 'morning', 'midday', 'evening', 'late'].flatMap((label, i) =>
    ['UberX', 'Electric', 'Comfort', 'Black'].map((tier, j) => ({
      label, tier, n: Math.round(300 / (j + 1) - i * 12), avg_km: 11 + j * 3 })))
    .filter((x) => x.n > 0)));
/* The nightly verification's verdicts, as the coverage page reads them.
   ─────────────────────────────────────────────────────────────────────────
   Three shapes, because the panel renders three differently and a fixture with
   only the happy one proves nothing: a window that agrees exactly, a window
   Uber serves more of than we hold (the March 2026 shape this whole feature
   exists for), and a window past Uber's retention that cannot be asked at all
   and must NOT read as a failure of ours. */
app.get('/api/coverage/verified', (_, r) => {
  /* `extra`: trips we hold that Uber's report does not list, which the live
     answer has in almost every month (864 over 32 on 2026-12-25). */
  const w = (fleet, from, to, uber, ours, err, kind = 'month', extra = 0) => ({
    fleet_id: fleet, kind, window_from: from, window_to: to,
    verified_at: dayISO(1),
    uber_rows: err ? null : uber, our_rows: err ? null : ours + extra,
    in_both: err ? null : ours, uber_only: err ? null : uber - ours, ours_only: err ? null : extra,
    agreement_pct: err || !uber ? null : Math.round((ours / uber) * 1000) / 10,
    outside_window: err ? null : 3, error: err || null, past_retention: !!err,
    /* Trips this fleet's report lists that we hold under the OTHER fleet's
       name. Not loss — the trip upsert overwrites fleet_id, so a trip both
       orgs can see is filed under whichever collected it last. */
    misfiled: err ? null : Math.max(0, Math.round((uber - ours) * 0.02)),
    took_ms: err ? 900 : 41000, sample_missing: err ? [] : [],
    /* Only the days that disagreed, which is what the collector stores: a
       verified month is 31 rows of "uber 512, ours 512" and would make this
       the largest column in the table for the windows it says least about. */
    days: err || uber === ours ? [] : (() => {
      const out = [];
      for (let d = 1; d <= 31; d++) {
        const day = `${from.slice(0, 8)}${String(d).padStart(2, '0')}`;
        if (day > to) break;
        const u = Math.round(uber / 31), o = d <= 7 ? 0 : Math.round(ours / 24);
        out.push({ day, uber: u, ours: o, missing: u - o });
      }
      return out;
    })(),
  });
  const windows = [
    w('ecosine', '2026-07-01', '2026-07-31', 6703, 6703, null, 'month', 8),
    w('egari', '2026-07-01', '2026-07-31', 2952, 2952),
    w('ecosine', '2026-03-01', '2026-03-31', 17102, 4203),
    w('egari', '2026-03-01', '2026-03-31', 7788, 1862),
    w('ecosine', '2025-08-01', '2025-08-31', 0, 0, 'generate: invalid date range'),
    /* A week window, which sits INSIDE the July month rows above. It must be
       listed and must never be added to the totals — the fixture exists to
       make a regression on that visible rather than plausible. Three of the
       month's eight extra trips fall in it, as they would: with none, adding
       the weeks to the extra trips changed no figure and no check saw it. */
    w('ecosine', '2026-07-06', '2026-07-12', 1544, 1544, null, 'week', 3),
  ];
  const ok = windows.filter((x) => !x.error);
  const months = ok.filter((x) => x.kind !== 'week');
  const sum = (k) => months.reduce((a, x) => a + (Number(x[k]) || 0), 0);
  r.json({
    windows,
    verified_windows: windows.length, measured_windows: ok.length, measured_months: months.length,
    totals_over: 'whole calendar months only; week windows are listed but never added',
    past_retention_windows: windows.filter((x) => x.past_retention).length,
    errored_windows: 0,
    disagreeing_windows: ok.filter((x) => x.uber_only > 0).length,
    uber_rows: sum('uber_rows'), our_rows: sum('our_rows'),
    trips_uber_has_that_we_never_stored: sum('uber_only'),
    trips_filed_under_the_other_fleet: sum('misfiled'),
    agreement_pct: Math.round(((sum('uber_rows') - sum('uber_only')) / sum('uber_rows')) * 1000) / 10,
    last_verified_at: dayISO(1),
    verifies: 'trips only. Uber money is a rolling 192-day window and a rating has no history to check.',
    horizons: {
      money: { from_day: '2026-02-09', to_day: dayISO(1), rows: 4210,
        note: 'rolling window of about 192 days' },
      rating: { from_day: dayISO(0), to_day: dayISO(0), rows: 93,
        note: 'one current number, no history' },
    },
  });
});
app.get('/api/coverage/calendar', (_, r) => {
  const src = (source, holeFrom, holeDays, perDay) => {
    const days = [];
    for (let b = 90; b >= 0; b--) {
      const day = dayISO(b).slice(0, 10);
      if (holeFrom != null && b <= holeFrom && b > holeFrom - holeDays) continue;
      /* The same answer to the same question, twice: with Math.random here the
         browser's copy always differed from the live answer, so a page that
         read it was told "this moved", redrew, asked again, and never stopped. */
      days.push({ day, rows: Math.round(perDay * (0.7 + ((b * 37) % 60) / 100)),
        plates: 30 + (b * 7) % 11, drivers: 25 + (b * 5) % 9 });
    }
    const gaps = holeFrom == null ? [] : [{ from: dayISO(holeFrom).slice(0, 10),
      to: dayISO(holeFrom - holeDays + 1).slice(0, 10), days: holeDays }];
    return { source, total_rows: days.reduce((a, d) => a + d.rows, 0), days_with_data: days.length,
      first_day: days[0].day, last_day: days[days.length - 1].day, median_rows_per_day: perDay,
      // A gap the provider has already answered "nothing" for looks identical
      // to one nobody requested, until the chunk records say which it is.
      gaps: gaps.map((g, gi) => ({ ...g,
        verdict: gi === 0 ? 'asked_and_empty' : gi === 1 ? 'never_asked' : 'window_failed',
        // A partly-requested gap: the middle case, which is the one worth
        // being able to tell apart from an entirely unrequested one.
        days_answered: gi === 0 ? g.days : gi === 1 ? Math.floor(g.days / 3) : 0,
        days_failed: gi === 2 ? g.days : 0,
        days_unrequested: gi === 0 ? 0 : gi === 1 ? g.days - Math.floor(g.days / 3) : 0 })),
      gaps_asked_and_empty: gaps[0]?.days || 0,
      gaps_never_asked: gaps[1]?.days || 0,
      gaps_window_failed: gaps[2]?.days || 0,
      missing_days: holeDays || 0,
      /* Counted up to yesterday (api/coverage_gaps.js spanGaps through). */
      days_since_last: 0, missing_to_date: holeDays || 0, open_gap: null, days };
  };
  r.json({ window: [dayISO(90).slice(0, 10), dayISO(0).slice(0, 10)],
    sources: [src('uber', 36, 18, 430), src('fms', null, 0, 260), src('hotel', null, 0, 14),
      src('yango', 70, 40, 6)],
    // Two independent providers dark over the same window, resuming the same
    // day. The live fleet has exactly this shape across four months.
    shared_silence: [
      { from: dayISO(36).slice(0, 10), to: dayISO(19).slice(0, 10), days: 18, sources: ['fms', 'uber'] },
      { from: dayISO(70).slice(0, 10), to: dayISO(66).slice(0, 10), days: 5, sources: ['uber', 'yango'] },
    ] });
});
app.get('/api/geo/corridors', (_, r) => {
  const areas = ['Al Thanyah Fifth', 'Business Bay', 'Dubai Airport', 'Palm Jumeirah', 'Al Barsha 1',
    'Marsa Dubai', 'Downtown Dubai', 'Al Nahda First', 'Jumeirah 1', 'Deira'];
  r.json({
  /* pickups_all / pickups_named are the two denominators every share on
     #corridors divides by, and the fixture had neither — so the smoke run
     rendered the page against a fallback (the sum of the rows it happened to
     receive) and could not have shown the tile and the caption disagreeing
     about the same bucket, which is what they did in production. Both count
     the WHOLE window, so pickups_named (3,180 over 63 areas) is larger than
     the 2,670 in the ten origin rows below. */
  totals: { corridors_3plus: 47, corridors_all: 210, origins_all: 63,
    pickups_all: 3780, pickups_named: 3180,
    same_area: 412, same_area_km: '6.4', revenue_per_km: '7.10' },
  shown: 40, truncated: true, origins_shown: 40, origins_truncated: true,
    /* The tiles and the origins panel are a roll-up of the same aggregate the
       corridor list needs, so they can be asked for on their own — cold at 365
       days the live endpoint measured 8.45s and the page 7.9-14.4s of one
       skeleton. */
    part: 'all',
    /* No collector writes duration_s, so nothing here is REPORTED — but the
       two timestamps on a booking carry the time and the endpoint derives it,
       which is why duration_measured is large and duration_reported is zero.
       That pair is what makes the page label the column "Request → drop"
       rather than "Avg minutes". */
    duration_measured: 4120,
    duration_reported: 0,
    /* What morning and evening on each origin are OVER. Added because the real
       endpoint now returns it (api/analytics_routes.js) and a fixture without
       it makes test/mockapi.test.mjs fail on shape — the page can only say
       "05:00-09:00 against 16:00-21:00" without it, and has no way to tell a
       reader that some of the window's days are in neither window.
       days_seen is above days here on purpose: one day of the fixture window
       is still running, which is the case live_day exists to name. */
    wave: { morning: [5, 9], evening: [16, 21], days: 29, days_seen: 30,
      live_day: null, closes: '22:00', as_of: '13:40' },
    note: 'Areas are parsed from the address text each provider returns, not from a place id. '
      + 'Bookings only — an FMS row is the tracker\'s own record of a journey a ride platform '
      + 'already reported, and counting it would chart the same trip twice.',
    /* min_n is a SUBSET of trips — the rows on the corridor that record both a
       request and an end. It was `18 + j` against a trip count that falls to
       3, so the fixture asked the page to render "21 of 9"; the page prints
       that denominator inline now (a tooltip is invisible in a screenshot),
       and a fixture that cannot happen makes the smoke run lie about it.
       Every fourth corridor is timed on under half its trips, which is the
       case the page dims. */
    corridors: areas.flatMap((a, i) => areas.slice(0, 4).map((b, j) => {
      const trips = Math.max(3, 90 - i * 6 - j * 9);
      return {
        from_area: a, to_area: b, trips,
        avg_km: 8 + j * 4, avg_min: 18 + j * 7,
        min_n: Math.max(1, Math.round(trips * ((i + j) % 4 === 0 ? 0.2 : 0.8))), min_reported_n: 0,
        priced: (i + j) % 3 ? 0 : 20, complimentary: (i + j) % 5 === 0 ? 1 : 0,
        avg_fare: (i + j) % 3 ? null : 96 + j * 12,
        /* The fare sum avg_fare is the mean of, and the rate over the same
           bookings (every priced one here carries its distance). */
        gross: (i + j) % 3 ? null : String((20 * (96 + j * 12)).toFixed(2)),
        revenue_per_km: (i + j) % 3 ? null : String(((96 + j * 12) / (8 + j * 4)).toFixed(2)),
        rate_n: (i + j) % 3 ? 0 : 20, platforms: ['uber', 'hotel'] };
    /* Routes that start and end in one area are real and among the busiest on
       the live fleet; the fixture filtered them out, so the panel about them
       drew its empty state on every run. */
    })),
    /* The unnamed bucket is a real origin row on the live endpoint and the
       largest one — 2,112 of 13,536 pickups on production — and the page has a
       tile and a caption that exist only to state it. Without it here the
       smoke run drew neither. */
    origins: [{ area: '(unrecorded)', trips: 600, morning: 240, evening: 300, avg_km: 13.5 }]
      .concat(areas.map((area, i) => ({ area, trips: 420 - i * 34, morning: 200 - i * 18,
        evening: 180 - i * 12, avg_km: 11 + i * 0.5 }))),
  });
});
/* One row per driver, not one per overlapping report period — and the state
   comes from driver_platform_state, which is the only place it exists. */
app.get('/api/funnel/drivers', (_, r) => {
  const rows = drivers.map((d, i) => ({
  platform: i % 2 ? 'yango' : 'bolt', driver_name: d, driver_ext_id: `drv-${i}`,
  person_key: `drv-${i}`,
  period_start: dayISO(28), period_end: dayISO(0), period_days: 29, periods_seen: 1 + (i % 3),
  can_earn: i !== 6, state_raw: i === 6 ? 'BLOCKED' : 'ACTIVE',
  offered: 200 - i * 14, accepted: 150 - i * 12, completed: 120 - i * 10,
  cancelled_driver: 4 + i, cancelled_client: 8 + i, work_time_seconds: 360000 - i * 20000,
  price_cash: 3000 - i * 200, price_cashless: 1000 - i * 60, commission: -(800 - i * 50),
  driver_score: 90 - i * 3, state: i === 6 ? 'suspended' : 'active',
  accept_pct: Math.round(((150 - i * 12) / (200 - i * 14)) * 1000) / 10,
  complete_pct: Math.round(((120 - i * 10) / (150 - i * 12)) * 1000) / 10,
  commission_cost: 800 - i * 50, gross: 4000 - i * 260, hours: Math.round((360000 - i * 20000) / 360) / 10,
  cash_pct: Math.round(((3000 - i * 200) / (4000 - i * 260)) * 1000) / 10,
  }));
  r.json({ window: { from: dayISO(30).slice(0, 10), to: dayISO(0).slice(0, 10) }, rows, total: rows.length, shown: rows.length, truncated: false });
});


/* ── analyst fixtures ────────────────────────────────────────────────────
   Deliberately includes the three verdicts that are NOT findings, because the
   page exists as much to show what the model got wrong as what it got right. */
app.get('/api/analyst/findings', (req, r) => {
  const all = [
    { verdict: 'confirmed', claim: 'Cash-settled trips complete far less often than every other settlement route',
      verdict_reason: 'completion rate for cash is 70.2% against 95.1% across the other 4,140 trips (p < 0.001)',
      metric: 'completion_pct', segment: 'cash', measured_value: 70.2, baseline_value: 95.1,
      segment_n: 430, baseline_n: 4140, effect: -24.9, effect_pct: -26.2, p_value: 0.0000004,
      claimed_value: 72, why: 'A cancelled cash job costs the approach fuel and the slot with no fare at all.',
      action: 'Pull the twenty worst cash cancellations and check whether the rider or the driver ended them.' },
    { verdict: 'confirmed', claim: 'The Palm Grand account produces a much longer unpaid approach leg than other properties',
      verdict_reason: 'unpaid approach distance for Palm Grand is 5.9 km against 2.1 km across the other 557 records',
      metric: 'avg_deadhead_km', segment: 'Palm Grand', measured_value: 5.9, baseline_value: 2.1,
      segment_n: 696, baseline_n: 557, effect: 3.8, effect_pct: 181.0, p_value: null,
      claimed_value: null, why: 'Every approach kilometre is driven with nobody paying.',
      action: 'Stage two cars at the property between 07:00 and 10:00 rather than dispatching from Business Bay.' },
    { verdict: 'confirmed', claim: 'Bolt platform trips have a higher cancellation rate than all other platforms', dimension: 'platform',
      verdict_reason: 'cancellation rate for bolt is 51.1% against 9.2% across the other 3,612 trips (p = <0.001)',
      metric: 'cancel_pct', segment: 'bolt', measured_value: 51.1, baseline_value: 9.2,
      segment_n: 1068, baseline_n: 3612, effect: 41.9, effect_pct: 455.4, p_value: 0,
      claimed_value: null, why: 'Half the cars sent to a Bolt rider come back empty.',
      action: 'Audit Bolt dispatch matching and driver acceptance this week.' },
    { verdict: 'confirmed', claim: 'Hotel platform trips have a higher completion rate than all other platforms', dimension: 'platform',
      verdict_reason: 'completion rate for hotel is 99.6% against 88.4% across the other 4,140 trips (p = <0.001)',
      metric: 'completion_pct', segment: 'hotel', measured_value: 99.6, baseline_value: 88.4,
      segment_n: 443, baseline_n: 4140, effect: 11.2, effect_pct: 12.7, p_value: 0,
      claimed_value: null, why: 'Hotel work is the most dependable work the fleet has.', action: 'Put the steadiest drivers on hotel bookings.' },
    { verdict: 'confirmed', claim: 'Uber platform trips have a higher average trip distance than all others', dimension: 'platform',
      verdict_reason: 'average trip distance for uber is 14.2km against 12.3km across the other 1,943 records (p = <0.001)',
      metric: 'avg_km', segment: 'uber', measured_value: 14.2, baseline_value: 12.3, compared_with: null,
      segment_n: 1600, baseline_n: 1943, effect: 1.9, effect_pct: 15.4, p_value: 0,
      claimed_value: null, why: 'Longer trips need more range.', action: 'Send long-range cars to Uber.' },
    { verdict: 'refuted', claim: 'Night trips are cancelled more often than the rest of the day',
      verdict_reason: 'cancellation rate for night is 4.1%, lower than the 7.2% elsewhere — the claim says higher',
      metric: 'cancel_pct', segment: 'night', measured_value: 4.1, baseline_value: 7.2,
      segment_n: 880, baseline_n: 3690, effect: -3.1, effect_pct: -43.1, p_value: 0.0002,
      claimed_value: 12, why: 'Night cancellations would point at driver availability after midnight.', action: null },
    { verdict: 'immaterial', claim: 'Friday has a higher cancellation rate than other weekdays',
      verdict_reason: 'the 1.4% difference is within what 620 and 3,950 rows would produce by chance (p = 0.214)',
      metric: 'cancel_pct', segment: 'Friday', measured_value: 8.3, baseline_value: 6.9,
      segment_n: 620, baseline_n: 3950, effect: 1.4, effect_pct: 20.3, p_value: 0.214,
      claimed_value: 15, why: 'A weekday effect would be worth rostering around.', action: null },
    { verdict: 'unsupported', claim: 'Uber Black trips earn a higher average fare than UberX',
      verdict_reason: 'no rows for tier = Black where average fare is defined',
      metric: 'avg_fare', segment: 'Black', measured_value: null, baseline_value: null,
      segment_n: 0, baseline_n: 1245, effect: null, effect_pct: null, p_value: null,
      claimed_value: 180, why: 'Tier pricing would be the clearest lever on revenue per kilometre.', action: null },
  ].map((f, i) => ({ ...f, id: i + 1, run_id: 'an-20260821',
    dimension: f.dimension || { 'Palm Grand': 'property', night: 'daypart', Friday: 'weekday', Black: 'tier' }[f.segment] || 'settlement',
    unit: { avg_deadhead_km: 'km', avg_km: 'km', avg_minutes: 'min', avg_fare: 'AED' }[f.metric] || '%',
    metric_label: f.metric,
    /* What was CLAIMED: a rejected claim is one whose figures point the other way. */
    direction: (f.effect != null && f.effect < 0) !== (f.verdict === 'refuted') ? 'lower' : 'higher', check_kind: 'rate_gap',
    model: 'glm-5-2-260617', created_at: new Date().toISOString(),
    window_start: dayISO(30), window_end: dayISO(0) }));
  const want = String(req.query.verdict || 'confirmed').split(',');
  /* One row a claim, as api/analytics_routes.js groups them: these eight were
     each checked on some of the 29 nights. */
  const claims = all.map((f, i) => {
    const nights = [29, 12, 7, 28, 11, 1, 4, 1][i], ok = f.verdict === 'confirmed', ago = i === 2 ? 6 : 0;
    const at = (n) => new Date(Date.now() - n * 864e5).toISOString();
    return { ...f, compared_with: f.compared_with === null ? null : 'bookings', created_at: at(ago),
      nights_checked: nights, nights_confirmed: ok ? nights : 0, first_confirmed: ok ? at(ago + nights - 1) : null, last_confirmed: ok ? at(ago) : null,
      measured_min: ok ? +(f.measured_value * 0.97).toFixed(1) : null, measured_max: ok ? +(f.measured_value * 1.02).toFixed(1) : null };
  }).map((f) => ({ ...f, not_comparable: notComparable(f) }));
  const distinct = { confirmed: 0, refuted: 0, immaterial: 0, unsupported: 0, not_comparable: 0 };
  claims.forEach((f) => { distinct[f.not_comparable ? 'not_comparable' : f.verdict] += 1; });
  r.json({ confirmed: 87, refuted: 1, immaterial: 4, unsupported: 1, runs: 29, nights: 29, claims, distinct,
    last_run: new Date().toISOString(), model: 'glm-5-2-260617',
    findings: req.query.view === 'claims' ? [] : all.filter((f) => want.includes(f.verdict)),
    fleet: null,
    /* Whether the model that writes these is configured at all. An empty list
       means "no finding" only when the generator can run; with ARK_API_KEY
       unset it means the pass has never happened, and the page described that
       as a scheduling delay. */
    configured: true,
    /* What the last pass actually did, so an empty list can say which of the
       three nothings it is. See sql/schema_v35.sql — production ran nightly
       into a 429 and a timeout while every page reported the analyst quiet. */
    last_pass: { run_id: 'an-20260821', outcome: 'ok', proposed: 5, dropped: 2,
      confirmed: 2, model: 'glm-5-2-260617', error: null, duration_ms: 41200,
      finished_at: new Date().toISOString() },
    empty_reason: null,
    platform_applies: false });
});
app.post('/api/analyst/run', (_, r) => r.json({ ok: true, queued: 'analyst', fleet: null, job_id: '42' }));

app.get('/api/analyst/brief', (_, r) => r.json({
  window: [dayISO(30), dayISO(0)], fleet: 'both',
  headline: { bookings: 2043, telematics: 1500, completed: 1820, bookable: 2043,
    avg_fare: '76.98', priced: 904, vehicles: 8, drivers: 9 },
  by_platform: [{ platform: 'uber', n: 1600, completion_pct: '88.3', avg_km: '13.7' }],
  uber_tier_by_daypart: [], settlement: [], properties: [], by_daypart: [], coverage: [],
  /* One metric carried by a single platform, so the "no complement" line is
     reachable in the smoke test. */
  metric_coverage: {
    completion_pct: { rows: 2043, platforms: ['hotel', 'uber'], unit: '%' },
    avg_deadhead_km: { rows: 874, platforms: ['hotel'], unit: 'km' },
  },
  candidates: {
    platform: [{ segment: 'uber', n: 1600 }, { segment: 'hotel', n: 443 }],
    daypart: [{ segment: 'evening', n: 700 }, { segment: 'night', n: 240 }],
    weekday: [{ segment: 'Thursday', n: 420 }],
  },
}));

app.get('/api/analyst/rules', (_, r) => r.json({
  metrics: [
    { metric: 'completion_pct', label: 'completion rate', kind: 'rate', unit: '%', defined_over: 'is_booking AND outcome IS NOT NULL' },
    { metric: 'cancel_pct', label: 'cancellation rate', kind: 'rate', unit: '%', defined_over: 'is_booking AND outcome IS NOT NULL' },
    { metric: 'cash_pct', label: 'share settled in cash', kind: 'rate', unit: '%', defined_over: 'is_booking AND settlement_class IS NOT NULL' },
    { metric: 'premium_pct', label: 'share on a premium Uber tier', kind: 'rate', unit: '%', defined_over: "platform = 'uber' AND is_premium_tier IS NOT NULL" },
    { metric: 'avg_fare', label: 'average fare', kind: 'mean', unit: 'AED', defined_over: 'is_booking AND price IS NOT NULL AND NOT is_complimentary' },
    { metric: 'avg_deadhead_km', label: 'unpaid approach distance', kind: 'mean', unit: 'km', defined_over: 'deadhead_km IS NOT NULL' },
  ],
  dimensions: ['platform', 'fleet', 'settlement', 'tier', 'daypart', 'weekday', 'hour', 'property', 'zone', 'booking_type', 'vehicle', 'driver'],
  materiality: { minSegmentN: 30, minBaselineN: 30, minRelEffect: 0.15,
    minAbsEffect: { '%': 3, AED: 5, km: 0.5, min: 2 }, maxP: 0.05 },
  note: 'The model chooses a metric, a dimension and a segment from these lists. It never writes a query.',
}));


/* The daily check's rows as the collector stores them (made-up values), read
   by the server's own readProbe: whether each answered, and where every field
   ends up, are decided once. The three readings that were wrong on production
   on 2026-12-25 are here: a refusal inside a 200, a connection that timed out,
   and Yango's ledger, whose fields we store under other names. */
app.get('/api/probe/results', (_, r) => {
  const f = (key, fill, distinct, values, type = 'string') => ({ key, type, fill_pct: fill, distinct_seen: distinct, distinct_capped: !values && type !== 'array', values });
  const err = (code, hint, msg) => [f('code', 100, 1, [code]), f('error_hint', 100, 1, [hint]), f('message', 100, 1, [msg])];
  const row = (provider, surface, status, n, fields, x = {}) => ({ provider, surface, ok: status != null && status < 300, http_status: status, record_count: status == null ? null : n,
    described_n: status == null ? null : Math.min(n, 300), top_keys: null, fields, unmapped: null, error: status != null && status >= 300 ? `HTTP ${status}` : null, note: null, probed_at: new Date(Date.now() - 3600e3).toISOString(), ...x });
  const refusedBolt = err('503', 'COMPANIES_NOT_ALLOWED', 'NOT_AUTHORIZED');
  const NF = [f('error', 100, 1, ['Not Found']), f('statusCode', 100, 1, ['404'])];
  const down = { error: 'TypeError: fetch failed (UND_ERR_CONNECT_TIMEOUT) https://cabman.example/GetIVDData' };
  r.json(readProbe([
    row('uber', 'drivers', 200, 50, [f('driverId', 100, 50, null), f('driverIdEncrypted', 100, 50, null), f('email', 100, 50, null), f('firstName', 100, 48, null),
      f('lastName', 100, 49, null), f('phoneNumber.countryCode', 100, 1, ['+971']), f('phoneNumber.number', 100, 50, null)]),
    row('uber', 'driver-actions', 200, 50, [f('driverInfo.driverUuid', 100, 50, null), f('driverInfo.firstName', 100, 2, ['Test', 'Sample']),
      f('onboardingStatus', 100, 4, ['ONBOARDING_STATUS_ACTIVE', 'ONBOARDING_STATUS_WAITLIST', 'ONBOARDING_STATUS_INACTIVE', 'ONBOARDING_STATUS_PENDING']),
      f('vehicleInfo.licensePlate', 100, 40, null), f('statusEntries', 52, 0, null, 'array')]),
    row('uber', 'earner-payments', 200, 50, [f('earnerInfo.uuid', 100, 50, null), f('paymentBreakdowns', 100, 0, null, 'array')]),
    row('uber', 'transactions', 200, 5, [f('transactionInfo.breakDowns', 100, 0, null, 'array'), f('transactionInfo.tripUuid', 100, 5, null), f('transactionInfo.description', 100, 2, ['trip completed order', 'tip'])]),
    row('uber', 'trip-report-session', null, null, null, { error: 'Error: UBER_WEB_COOKIE not set (session expired?)' }),
    row('uber', 'cash-block-scope:ecosine', 200, 2, [f('asked', 100, 1, ['cash_block.read']), f('granted', 100, 1, ['no']), f('uber_said', 100, 1, ['invalid_scope'])]),
    row('uber', 'earner-history:present', 200, 10, [f('money', 100, 1, ['yes'])]),
    row('uber', 'earner-history:missing', 200, 0, []),
    row('hotel', 'trip-report', 200, 135, [f('cost', 100, 60, null, 'number'), f('platformFees', 100, 31, null, 'number'), f('netEarnings', 100, 58, null, 'number'),
      f('paymentMethod', 100, 8, ['cash-driver', 'pos-driver', 'room-charge', 'posted-for-salary', 'hotel-charge', 'cash-supervisor', 'pos-supervisor', 'foc-complimentary']),
      f('tripZone', 56, 2, ['inside-dubai', 'outside-dubai']), f('type', 100, 3, ['pick_and_drop', 'drop_off', 'hourly']),
      f('overRun', 100, 2, ['false', 'true']), f('driverStartLat', 97, 654, null, 'number'), f('roomNumber', 13, 139, null), f('driver.lastName', 100, 2, ['One', 'Two']),
      f('bookingSource', 100, 2, ['portal', 'phone']), f('isFlagged', 100, 1, ['false']), f('driver.password', 100, 1, ['(withheld)'])]),
    row('fms', 'ecosine:GetAlertData', 200, 220, [f('Alert Name', 100, 5, ['Harsh Acceleration', 'Harsh Brake', 'Main Power Lost', 'Overspeed', 'Idle']),
      f('Start Location', 98, 573, null), f('Plate No', 100, 52, null), f('Alert Date Time', 100, 219, null)]),
    row('fms', 'egari:GetVehicleCurrentDetails', 400, 0, []),
    row('yango', 'transactions/list', 200, 31, [f('category_id', 100, 6, ['platform_ride_fee', 'cash_collected', 'partner_service_manual', 'tip', 'card_toll_road', 'bonus']),
      f('amount', 100, 24, null), f('event_at', 100, 31, null), f('order_id', 90, 12, null), f('driver_profile_id', 100, 2, ['d-1', 'd-2']), f('currency_code', 100, 1, ['AED']), f('external_event_id', 100, 31, null)]),
    row('yango', 'orders/list', 200, 8, [f('id', 100, 8, null), f('category', 100, 2, ['econom', 'comfort']), f('driver_profile.name', 100, 2, ['Test Driver One', 'Test Driver Two']),
      f('driving_at', 100, 8, null), f('events', 100, 0, null, 'array'), f('cancellation_description', 100, 1, ['null'])]),
    row('bolt', 'ecosine:getDrivers', 200, 0, refusedBolt), row('bolt', 'ecosine:getFleetOrders', 200, 0, refusedBolt),
    row('bolt', 'egari:getDrivers', 200, 50, [f('driver_uuid', 100, 50, null), f('state', 100, 2, ['active', 'blocked']), f('active_vehicle.model', 100, 3, ['Model 3', 'Model Y', 'Camry']), f('email', 100, 50, null)]),
    row('bolt', 'egari:getFleetOrders', 200, 21, [f('order_reference', 100, 21, null), f('order_price.ride_price', 50, 11, null, 'number'), f('order_price.commission', 50, 11, null, 'number'),
      f('order_price.net_earnings', 50, 11, null, 'number'), f('order_price.tip', 50, 2, ['0', '10'], 'number'), f('order_price.toll_fee', 50, 2, ['0', '4'], 'number'),
      f('order_price.cancellation_fee', 50, 1, ['0'], 'number'), f('order_price.in_app_discount', 50, 2, ['0', '6'], 'number'), f('driver_phone', 100, 9, null)]),
    row('bolt', 'ecosine:getCompanyEarnings', 404, 0, NF), row('bolt', 'egari:getCompanyEarnings', 404, 0, NF),
    row('cabman', 'ecosine:GetIVDData', null, null, null, down), row('cabman', 'egari:GetIVDData', null, null, null, down),
    row('cabman', 'GetIVDData', 200, 48, [f('VehicleID', 100, 48, null), f('state', 100, 2, ['0', '1']), f('FuelTypeName', 100, 3, ['Electric', 'Petrol', 'Hybrid'])], { probed_at: '2026-08-25T07:09:00Z' }),
  ]));
});


app.get('/api/roster', (req, r) => {
  const cats = ROSTER_CATS;
  const people = drivers.map((name, i) => {
    const category = cats[i % cats.length];
    const blocked = category === 'blocked';
    const pipeline = category === 'in_pipeline' || category === 'never_started';
    return { person: name.toLowerCase(), name, driver_ext_id: `drv-${i}`,
      /* One line per person since 2026-12-25 (api/roster_people.js): the ids
         of every account behind it, and how many records were joined. */
      person_id: i + 1, records: i % 5 === 0 ? 2 : 1, driver_ext_ids: [`drv-${i}`], accounts: 1 + (i % 3),
      platforms: i % 3 === 0 ? ['uber', 'bolt'] : i % 3 === 1 ? ['uber'] : ['uber', 'yango', 'bolt'],
      states: blocked ? ['suspended'] : pipeline ? ['waitlist'] : ['active'],
      can_earn_anywhere: !blocked && !pipeline, blocked_everywhere: blocked,
      /* Three-valued on purpose: bool_and over NULL-skipping aggregates
         answers null when no platform made a claim, which is what a person who
         reached the roster through their trips alone looks like. */
      cannot_earn_anywhere: blocked || pipeline ? true : false,
      stopped_everywhere: blocked,
      /* Which fleet's CREDENTIALS described them, as against which fleet they
         actually worked for — the two are separate columns because a filtered
         page has to say which of them put the row there. */
      credential_fleets: [i % 2 ? 'ecosine' : 'egari'],
      /* Whether anything at all is known about this person's activity, so
         "no trips" and "we cannot see their trips" stay distinguishable. */
      activity_known: true,
      score: 90 - i * 4, plates: blocked || i % 4 ? [plates[i % plates.length]] : [],
      observed_at: new Date().toISOString(),
      reason: blocked ? 'You can no longer take trips because your document expired.' : null,
      trips: category === 'working' ? 120 - i * 9 : 0,
      completed: category === 'working' ? 110 - i * 9 : 0,
      /* Most people have a payout and no fare — the production shape, where
         Uber is most of the work and publishes no fare per trip. */
      revenue: category === 'working' && i % 3 === 0 ? (120 - i * 9) * 74 : null,
      /* …and the statement's own fare line for the two thirds who have no
         per-trip fare, which is where the Fares column used to read "—". */
      statement_fares: category === 'working' && i % 3 !== 0 ? (120 - i * 9) * 88 : null,
      statement_fare_periods: category === 'working' && i % 3 !== 0 ? 3 : 0,
      fleets_worked: category === 'working' ? [i % 2 ? 'ecosine' : 'egari'] : null,
      payout: category === 'working' ? (120 - i * 9) * 61 : null,
      payout_days: category === 'working' ? Math.max(1, 26 - i) : 0,
      km: category === 'working' ? (120 - i * 9) * 12 : null,
      last_trip: category === 'working' ? dayISO(i % 5) : null,
      /* Three states, because the page renders three: a real count, a zero for
         somebody we looked for and found nothing, and null for somebody whose
         only platform we collect no trips for. */
      lifetime_trips: category === 'never_started' ? 0
        : category === 'activity_unknown' ? null : 900 - i * 60,
      first_trip: category === 'never_started' ? null : dayISO(300),
      last_ever: category === 'never_started' ? null : dayISO(category === 'working' ? i % 5 : 40 + i),
      category, holding_vehicle_while_blocked: blocked,
      /* Leave or absence, today or in the next fourteen days: the days only (api/away.js). */
      away: i === 1 ? { from: dayISO(1), to: dayISO(-3), now: true } : i === 4 ? { from: dayISO(-6), to: dayISO(-9), now: false } : null,
      days_since_last_trip: category === 'never_started' ? null : (category === 'working' ? i % 5 : 40 + i) };
  });
  const c = (k) => people.filter((x) => x.category === k).length;
  r.json({ window: [dayISO(30), dayISO(0)], people,
    // Which channels actually had trips in this window, so "idle" can mean
    // "did not work" rather than "the channel they work was not collected".
    platforms_with_trips: ['uber', 'yango', 'bolt', 'hotel'],
    /* driver_platform_state.fleet_id is the credential set that collected a
       standing, not the fleet somebody drives for — treating the two as one
       returned the whole Bolt roster for &fleet=egari. */
    fleet_basis: null,
    totals: { people: people.length, working: c('working'), idle_this_window: c('idle_this_window'),
      never_started: c('never_started'), in_pipeline: c('in_pipeline'), blocked: c('blocked'),
      holding_vehicle_while_blocked: people.filter((x) => x.holding_vehicle_while_blocked).length,
      multi_platform: people.filter((x) => x.platforms.length > 1).length,
      unclassified: c('unclassified'), activity_unknown: c('activity_unknown'),
      records: people.reduce((a, x) => a + x.records, 0) + 2, company_accounts: 2, off_roster: req.query.platform || req.query.fleet ? null : 2,
      no_booking_ever: people.filter((x) => x.lifetime_trips === 0).length },
    people_basis: null,
    caveat: 'Platform accounts with the same name are counted as one person, and so are records '
      + 'somebody confirmed on the Same person page. Bookings are collected from Bolt, Hotel, Uber, Yango. '
      + 'A driver on any other platform reads "bookings not collected", not zero.' });
});
app.get('/api/roster/states', (_, r) => r.json({
  by_state: [
    { platform: 'uber', state: 'active', state_raw: 'ONBOARDING_STATUS_ACTIVE', n: 106, with_vehicle: 98 },
    { platform: 'uber', state: 'waitlist', state_raw: 'ONBOARDING_STATUS_WAITLIST', n: 14, with_vehicle: 2 },
    { platform: 'uber', state: 'onboarding', state_raw: 'ONBOARDING_STATUS_PENDING', n: 6, with_vehicle: 0 },
    { platform: 'bolt', state: 'active', state_raw: 'active', n: 61, with_vehicle: 55 },
    { platform: 'bolt', state: 'suspended', state_raw: 'suspended', n: 4, with_vehicle: 4 },
    { platform: 'bolt', state: 'deactivated', state_raw: 'deactivated', n: 2, with_vehicle: 0 },
    { platform: 'hotel', state: 'active', state_raw: 'active', n: 35, with_vehicle: 0 },
    { platform: 'yango', state: 'unknown', state_raw: 'on_order', n: 3, with_vehicle: 1 },
  ],
  oldest_observation: new Date(Date.now() - 26 * 3600e3).toISOString(),
  newest_observation: new Date().toISOString(), rows: 231,
  unrecognised_words: [{ platform: 'yango', word: 'on_order', n: 3 }],
  no_state_reported: [{ platform: 'yango', n: 14 }],
}));


app.get('/api/settings/jobs', (_, r) => r.json({
  jobs: [
    { id: 7, mode: 'backfill', status: 'running', requested_by: 'admin',
      requested_at: new Date(Date.now() - 20 * 60000).toISOString(),
      started_at: new Date(Date.now() - 19 * 60000).toISOString(), finished_at: null, error: null, seconds: null,
      attempts: 3, running_seconds: 19 * 60,
      progress: { current: 'hotel', done: 4, total: 8, remaining: ['external', 'events', 'fms'],
        steps: 7, step: { window: '2026-03-01..2026-03-31', index: 6, of: 12, rows_so_far: 18420 } } },
    { id: 6, mode: 'probe', status: 'done', requested_by: 'admin',
      requested_at: new Date(Date.now() - 62 * 60000).toISOString(),
      started_at: new Date(Date.now() - 62 * 60000).toISOString(),
      finished_at: new Date(Date.now() - 61 * 60000).toISOString(), error: null, seconds: 44 },
    { id: 5, mode: 'analyst', status: 'failed', requested_by: 'admin',
      requested_at: new Date(Date.now() - 26 * 3600e3).toISOString(),
      started_at: new Date(Date.now() - 26 * 3600e3).toISOString(),
      finished_at: new Date(Date.now() - 26 * 3600e3 + 9000).toISOString(),
      error: 'Error: 401 from the model endpoint — ARK_API_KEY rejected', seconds: 9 },
  ],
  pending: 0, running: 1,
  /* The endpoint returns the 40 most recent of however many exist and now says
     so. Truncated deliberately here, so the caption and the sort-cap notice
     that exist to disclose it are exercised by a screenshot rather than only
     by a unit test. */
  total: 63, shown: 6, truncated: true,
}));


/* ── /api/target — the month's revenue target and the trips minimum ───────
   computeMonth itself (api/revenue_target.js) over a synthetic fleet: 40
   cars earning about AED 21,000 a day, 46 drivers doing 8 to 14 trips each,
   one channel that has delivered every finished day, and a target saved on
   the 1st at AED 525 a car a day. Yesterday, the 1st of a month included,
   is chosen exactly as GET /api/target chooses it. */
/* The fleet's makes, models and years (api/revenue_target.js loadClasses):
   the eight vehicle-page cars as vehSpec describes them, then 16 BYD Han EV
   2025s, 10 Model Y 2023s, three Polestar 4s, a Highlander, an ES 300h, and
   one car with no make or model on file — so the class table has every kind
   of row. Each plate's fares (plateFares) are the day's, less a sliver that
   came with no plate, shared by how much its class earns; each driver drives
   one car (personCar). */
const tgCars = [...plates, ...Array.from({ length: 32 }, (_, i) => `M${40108 + i}`)];
const tgCls = (make, model, year) => ({ make, model, year, key: tgClassKey(make, model, year), label: tgClassLabel({ make, model, year }) });
const tgClassOf = new Map(tgCars.map((p, i) => [p, i < 8 ? tgCls(...vehSpec[i].slice(0, 3))
  : i < 24 ? tgCls('BYD', 'Han EV', 2025) : i < 34 ? tgCls('Tesla', 'Model Y', 2023) : i < 37 ? tgCls('Polestar', '4', 2025)
    : i === 37 ? tgCls('Toyota', 'Highlander', 2023) : i === 38 ? tgCls('Lexus', 'ES 300h', 2023) : null]).filter(([, c]) => c));
const tgEarns = (p) => ({ 'BYD|Han EV': 1.15, 'Polestar|4': 1.05, 'Toyota|Highlander': 1.3, 'Lexus|ES 300h': 0.8, 'Tesla|Model 3': 0.85 })[
  `${tgClassOf.get(p)?.make}|${tgClassOf.get(p)?.model}`] || 1;
const tgFacts = (from, to, today) => {
  const days = new Map(), carDays = new Map(), personDays = new Map(), plateFares = new Map(), personCar = new Map();
  const cars = tgCars;
  for (let d = from, i = 0; d <= to; d = tgAddDays(d, 1), i += 1) {
    const n = Number(d.slice(8));
    /* Today is a morning's worth: 14 drivers out, two to four trips each. */
    const part = d === today;
    const fares = part ? 5200 : 19000 + ((n * 2371) % 4600);
    days.set(d, { day: d, fares, priced: part ? 90 : 600, chargeable: part ? 160 : 600,
      completed: part ? 150 : 560, bookings: part ? 170 : 620 });
    const on = cars.slice(0, part ? 14 : 37 + (n % 4));
    carDays.set(d, new Set(on));
    const wsum = on.reduce((t, p) => t + tgEarns(p), 0);
    plateFares.set(d, new Map(on.map((p) => [p, Math.round(fares * 0.97 * tgEarns(p) / wsum * 100) / 100])));
    const ppl = Array.from({ length: part ? 14 : 40 + (n % 3) }, (_, k) => [`p${(k + n) % 46}`, part ? 2 + (k % 3) : 8 + ((k * 5 + n) % 7)]);
    personDays.set(d, new Map(ppl));
    personCar.set(d, new Map(ppl.map(([pk]) => [pk, cars[Number(pk.slice(1)) % 40]])));
  }
  const fin = Date.parse(`${to}T00:30:00+04:00`);
  return { from, to, days, carDays, personDays, plateFares, personCar,
    runs: [{ source: 'uber', fleet: 'ecosine', ws: tgAddDays(from, -1), we: to, fin }],
    /* The rule is on and no car is off the road: the counts below stay the
       round ones the screens were measured with (test/target_off_road). */
    offRoad: { rules: [{ day: '2020-01-01', applies: true }], outs: [], visits: [] } };
};
/* Daily targets by vehicle class (sql/schema_v111.sql), saved three days
   ago — only with MOCK_CLASS_TARGETS=1, so every other test reads the month
   save it always read. The Camry has no figure of its own. */
const tgClassRows = (today) => (process.env.MOCK_CLASS_TARGETS === '1' ? [{ id: 9, set_day: tgAddDays(today, -3),
  set_at: `${tgAddDays(today, -3)}T07:00:00Z`, set_by: null, set_by_label: 'owner@example.test',
  rates: [['BYD', 'Han EV', 2025, 610], ['BYD', 'Han EV', 2024, 560], ['Tesla', 'Model Y', 2023, 470], ['Tesla', 'Model Y', 2024, 500],
    ['Tesla', 'Model 3', 2022, 420], ['Polestar', '4', 2025, 540], ['Toyota', 'Highlander', 2023, 650], ['Lexus', 'ES 300h', 2023, 400]]
    .map(([make, model, year, rate]) => ({ make, model, year, rate })),
  other_rate: 480, cars: [], weights: null, weights_basis: null }] : []);
const tgRows = (month) => [{ id: 1, gross_target: 525 * 40 * tgDaysIn(month), cars: 40, rate: 525, past_plan: 0,
  set_day: `${month}-01`, set_at: `${month}-01T06:00:00Z`, set_by: null, set_by_label: 'owner@example.test' }];
const tgSpan = (month, today) => {
  const first = `${month}-01`;
  const last = tgAddDays(first, tgDaysIn(month) - 1);
  return tgFacts(tgAddDays(first, -9), today > last ? last : today, today);
};
const tgMonth = (month, today) => computeMonth({ month, today, rows: tgRows(month), facts: tgSpan(month, today), min: 12,
  classes: tgClassRows(today), classOf: tgClassOf });
/* /api/target/month (api/target_month.js): monthViewOf itself over the same
   fleet, so the days are tgMonth's to the fils. Each of the 46 made-up
   drivers ("Driver 07") earns AED 36 to 44 a completed trip — less than the
   day's fares, so the line for bookings that name no driver is drawn — half
   of them Ecosine's and half Egari's, and the trips a day (8 to 14) put a
   good share under the minimum of 12, so both lists have names on them. */
/* A TARGET SET FOR ONE DRIVER (api/own_target.js): Driver 05 works part time.
   The list is kept in memory, so a target set on a driver's page comes back. */
const OWN_TG = [{ id: 1, person: 'p4', from_month: `${dubaiDay(new Date()).slice(0, 7)}-01`, amount: 6000, why: 'Works part time', by: 'ahsan', on: dubaiDay(new Date()), undone_by: null, undone_why: null }];
const ownMap = () => { const m = new Map(); for (const x of [...OWN_TG].sort((a, b) => (a.from_month < b.from_month ? -1 : 1))) if (!x.undone_by) m.set(x.person, [...(m.get(x.person) || []), { from: x.from_month.slice(0, 7), amount: x.amount, why: x.why, by: x.by }]); return m; };
app.get('/api/target/driver', (req, r) => {
  const today = dubaiDay(new Date()); const m = today.slice(0, 7); const pk = `p${(Number(req.query.person) || 0) % 46}`; const v = tgMonthView(m, today); const w = v.drivers.rows.find((x) => x.pk === pk);
  const list = OWN_TG.filter((x) => x.person === pk).sort((a, b) => (a.from_month < b.from_month ? 1 : -1)); const std = list.find((x) => !x.undone_by && x.from_month <= `${m}-01`); const L = list.map((x) => ({ ...x, now: x === std }));
  r.set('cache-control', 'private, no-store').json({ person_id: Number(req.query.person), name: w?.name || 'Driver', today, month: `${m}-01`, month_name: v.month_name, now: std?.amount != null ? L.find((x) => x.now) : null, list: L,
    so_far: w ? { target: w.gross_target, gross: w.gross, pct: w.gross_pct, days: w.days_active, through: v.drivers.through, own: !!w.own_target } : null, why_not: w ? null : v.drivers.why || 'No day of the month counts for this driver yet.' });
});
app.post('/api/target/driver', express.json(), (req, r) => {
  const b = req.body || {}; const pk = `p${(Number(b.person_id) || 0) % 46}`; const from = `${String(b.from_month).slice(0, 7)}-01`;
  if (OWN_TG.some((x) => x.person === pk && x.from_month === from && !x.undone_by)) return r.status(409).json({ error: 'conflict', detail: 'A target from that month is already set for this driver. Take it back first.' });
  if (b.dry_run === false) OWN_TG.push({ id: OWN_TG.length + 1, person: pk, from_month: from, amount: b.amount, why: b.why, by: b.by || 'ops@example.test', on: dubaiDay(new Date()), undone_by: null, undone_why: null });
  return r.json({ ok: true, dry_run: b.dry_run !== false, sentence: b.amount == null ? 'This driver is asked what the app works out, like every other driver.' : `This driver is asked AED ${Number(b.amount).toFixed(2)} of Gross Revenue a month, in place of the target the app works out. Nobody else's target changes.` });
});
app.post('/api/target/driver/undo', express.json(), (req, r) => {
  const b = req.body || {}; const x = OWN_TG.find((y) => y.id === Number(b.id) && !y.undone_by); if (!x) return r.status(409).json({ error: 'conflict', detail: 'It was already taken back.' });
  if (b.dry_run === false) Object.assign(x, { undone_by: b.by || 'ops@example.test', undone_why: b.why });
  return r.json({ ok: true, dry_run: b.dry_run !== false, sentence: 'The target is taken back. The driver is asked what the app works out.' });
});
const tgMonthView = (month, today) => {
  const facts = tgSpan(month, today);
  const byDay = new Map();
  for (const [d, ppl] of facts.personDays) {
    byDay.set(d, new Map([...ppl].map(([pk, n]) => [pk, { trips: n, gross: Math.round(n * (36 + (Number(pk.slice(1)) % 9)) * 100) / 100 }])));
  }
  const who = new Map(Array.from({ length: 46 }, (_, k) => [`p${k}`, { pk: `p${k}`, name: `Driver ${String(k + 1).padStart(2, '0')}`,
    driver_ext_id: `drv-${k + 1}`, fleet: k % 2 ? 'egari' : 'ecosine', platforms: k % 3 ? ['uber'] : ['bolt', 'uber'] }]));
  return monthViewOf({ month, today, rows: tgRows(month), facts, dd: { byDay, who }, min: 12, classes: tgClassRows(today), classOf: tgClassOf, own: ownMap() });
};
/* /api/target/car (api/revenue_target.js carTarget): one car's last 7 days
   from tgMonth's own arithmetic, read through carPlanOn. */
app.get('/api/target/car', (req, r) => {
  const plate = String(req.query.plate || '').toUpperCase().replace(/[\s-]+/g, '');
  const today = dubaiDay(new Date());
  const from = tgAddDays(today, -7), to = tgAddDays(today, -1);
  const out = [];
  let t = null;
  for (const m of [...new Set([tgMonthOf(from), tgMonthOf(today)])]) {
    t = tgMonth(m, today);
    const f = tgSpan(m, today);
    for (const d of t.days) {
      if (d.day < from || d.day > to) continue;
      const plan = t.carPlanOn(d.day, plate);
      const earned = f.plateFares.get(d.day)?.get(plate) || 0;
      out.push({ day: d.day, label: d.label, weight: d.weight, counted: !!f.carDays.get(d.day)?.has(plate), plan, earned,
        diff: plan ? Math.round((earned - plan) * 100) / 100 : null, pct: plan ? Math.round((1000 * earned) / plan) / 10 : null,
        verdict: !plan ? null : earned >= plan ? 'over' : 'under', settled: true, why: null });
    }
  }
  const save = t.saveOn.get(today);
  const c = tgClassOf.get(plate) || null;
  const rate = !save ? null : save.kind === 'class' ? (c && save.rateBy.has(c.key) ? save.rateBy.get(c.key) : save.other) : save.rate;
  const judged = out.filter((d) => d.plan);
  const sum = (k) => Math.round(judged.reduce((n, d) => n + d[k], 0) * 100) / 100;
  r.set('cache-control', 'private, no-store').json({ plate, today, from, to,
    class: c ? { make: c.make, model: c.model, year: c.year, label: c.label } : null, kind: save?.kind || null, rate,
    uses_other: !!save && save.kind === 'class' && !(c && save.rateBy.has(c.key)), counted_today: true, off_today: null,
    today_weight: 1, today_rate: rate, days: out,
    totals: judged.length ? { days: judged.length, plan: sum('plan'), earned: sum('earned'), pct: Math.round((1000 * sum('earned')) / sum('plan')) / 10,
      over: judged.filter((d) => d.verdict === 'over').length } : null,
    why: save ? null : 'No target is in force today. The Owner sets the daily targets in Set up › Access.' });
});
app.get('/api/target/month', (req, r) => {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.asof || '')) ? String(req.query.asof) : dubaiDay(new Date());
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? String(req.query.month) : tgMonthOf(today);
  r.set('cache-control', 'private, no-store').json(tgMonthView(month, today));
});
app.get('/api/export/target-month.xlsx', (req, r) => {
  const today = dubaiDay(new Date());
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? String(req.query.month) : tgMonthOf(today);
  const { wb, name } = monthWorkbookOf(tgMonthView(month, today));
  r.set('Cache-Control', 'private, no-store');
  r.set('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  r.set('content-disposition', `attachment; filename="${name}"`);
  r.end(wb.toBuffer());
});
/* /api/lowperf and its watch lists (api/lowperf.js): lowperfOf and watchOf
   themselves over the Month target mock's fleet, so the targets are that
   page's to the fils. The 46 made-up drivers earn AED 36 to 44 a trip against
   a share of about AED 510 a day, so most sit below target in every band;
   Driver 03 and Driver 06 drive only for the hotel channel and Driver 09
   mostly does, so the hotel switch has someone to hide. One list is kept in
   memory, saved fourteen days ago from the eight furthest behind. */
const lpBundle = (from, to, today) => {
  const lo = [from, tgAddDays(to, -27)].sort()[0];
  const facts = tgFacts(tgAddDays(lo, -9), to, today);
  /* Driver 14 stops driving five days before the end: five days off that
     still ask their share, the grid's "off". */
  for (const [d, ppl] of facts.personDays) if (d > tgAddDays(to, -5)) ppl.delete('p13');
  const months = [];
  for (let d = lo; d <= to; d = tgAddDays(d, 1)) if (!months.some((m) => m.month === tgMonthOf(d))) months.push({ month: tgMonthOf(d), rows: tgRows(tgMonthOf(d)), facts, mw: null });
  const byDay = new Map();
  for (const [d, ppl] of facts.personDays) {
    /* Every eleventh driver takes AED 17 a trip: under half of target. */
    byDay.set(d, new Map([...ppl].map(([pk, n]) => [pk, { trips: n,
      gross: Math.round(n * (Number(pk.slice(1)) % 11 === 4 ? 17 : 36 + (Number(pk.slice(1)) % 9)) * 100) / 100 }])));
  }
  const who = new Map(Array.from({ length: 46 }, (_, k) => [`p${k}`, { pk: `p${k}`, name: `Driver ${String(k + 1).padStart(2, '0')}`,
    driver_ext_id: `drv-${k + 1}`, fleet: k % 2 ? 'egari' : 'ecosine', platforms: [2, 5].includes(k) ? ['hotel'] : k % 3 ? ['uber'] : ['bolt', 'uber'] }]));
  const extras = new Map(Array.from({ length: 46 }, (_, k) => {
    const b = 180 + (k * 7) % 60;
    const hotel = [2, 5].includes(k) ? b : k === 8 ? Math.round(b * 0.7) : 0;
    return [`p${k}`, { bookings_w: b, hotel_w: hotel, bookings: b, completed: b - 6 - (k % 9), cash: Math.round(b * ((k % 5) / 10)),
      by_platform: hotel === b ? { hotel: b } : { uber: b - hotel, ...(hotel ? { hotel } : {}) }, plate: `M${40100 + (k % 40)}`,
      last_booking: to, ids: [`drv-${k + 1}`] }];
  }));
  /* Each day driven, as loadDetail reads it: a first request between 06:00
     and 14:00 (Driver 08 and every eighth after starts at 13:00 or later,
     the "late start"), 25 minutes on each trip, 9 km a trip, a booking
     abandoned every so often, the car and the platforms; the hours a trip
     was requested in, and the fleet's bookings by the hour. */
  const det = new Map();
  const hrs = new Map();
  const fleetHours = Array(24).fill(0);
  for (const [d, ppl] of byDay) {
    const m = new Map();
    for (const [pk, x] of ppl) {
      const k = Number(pk.slice(1));
      const first = (k % 8 === 7 ? 13 * 60 : 6 * 60 + (k * 37) % 480) + (d.charCodeAt(9) % 3) * 10;
      const job = x.trips * (k % 11 === 4 ? 14 : 25);
      const last = Math.min(1440, first + job + 120);
      const ab = (k % 13 === 5 ? 1 : 0) + (d.charCodeAt(9) % 7 === 0 ? 1 : 0);
      m.set(pk, { first, last, job_min: job, km: Math.round(x.trips * 9 * 10) / 10, bookings: x.trips + ab + (k % 3),
        abandoned: ab, declined: k % 3, platforms: [2, 5].includes(k) ? ['hotel'] : k % 3 ? ['uber'] : ['bolt', 'uber'], plate: `M${40100 + (k % 40)}` });
      const hh = hrs.get(pk) || Array(24).fill(0);
      for (let t = 0; t < x.trips; t += 1) {
        const h = Math.min(23, Math.floor((first + t * 50) / 60));
        hh[h] += 1;
        fleetHours[h] += 1;
      }
      hrs.set(pk, hh);
    }
    det.set(d, m);
  }
  const hours = new Map(Array.from({ length: 46 }, (_, k) => [`p${k}`, k % 4 ? { online_min: 2400 + k * 31, online_days: 9,
    byDay: new Map([...byDay].filter(([, ppl]) => ppl.has(`p${k}`)).map(([d, ppl]) => [d, ppl.get(`p${k}`).trips * 40 + 60])) } : null]).filter(([, h]) => h));
  return { from, to, lo, today, min: 12, months, dd: { byDay, who }, extras, hours, detail: { byDay: det, hours: hrs, fleetHours }, own: ownMap() };
};
const lpView = (q) => {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(q.asof || '')) ? String(q.asof) : dubaiDay(new Date());
  const p = periodOf({ from: q.from || null, to: q.to || null, today });
  return lowperfOf({ ...lpBundle(p.from, p.to, today), hotel: LP_HOTEL.includes(q.hotel) ? q.hotel : 'hide',
    fleet: ['ecosine', 'egari'].includes(q.fleet) ? q.fleet : null, notes: p.notes });
};
const lpLists = [];
const lpList = () => {
  if (!lpLists.length) {
    const today = dubaiDay(new Date());
    const saved = tgAddDays(today, -14);
    const v = lpView({ from: `${tgAddDays(saved, -1).slice(0, 7)}-01`, to: tgAddDays(saved, -1), asof: saved });
    lpLists.push({ id: 1, name: 'Furthest behind, first half of the month', saved_day: saved, period_from: v.from, period_to: v.to,
      hotel: 'hide', fleet: null, note: null, created_at: `${saved}T06:00:00Z`, archived: false,
      members: v.rows.slice(0, 8).map((r) => ({ pk: r.pk, ids: r.ids, name: r.name, at_save: { gross: r.gross, target: r.gross_target, pct: r.gross_pct } })) });
  }
  return lpLists;
};
const lpRow = (l) => ({ id: l.id, name: l.name, saved_day: l.saved_day, period_from: l.period_from, period_to: l.period_to, hotel: l.hotel,
  fleet: l.fleet, note: l.note, created_at: l.created_at, archived: l.archived, members: l.members.length });
const lpFollow = (l, q) => {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(q.asof || '')) ? String(q.asof) : dubaiDay(new Date());
  const sp = spansOf({ saved: l.saved_day, today, a: q.a, b: q.b });
  const lo = [tgAddDays(l.saved_day, -14), sp.a.from, sp.b.from].sort()[0];
  const to = [tgAddDays(today, -1), sp.a.to, sp.b.to].sort().pop();
  const b = lpBundle(lo, to, today);
  return { ...watchOf({ watch: lpRow(l), members: l.members, a: sp.a, b: sp.b, ...b, lo, to }), default_spans: sp.defaults };
};
const lpFile = (r, { wb, name }) => {
  r.set('Cache-Control', 'private, no-store');
  r.set('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  r.set('content-disposition', `attachment; filename="${name}"`);
  r.end(wb.toBuffer());
};
app.get('/api/lowperf', (req, r) => r.set('cache-control', 'private, no-store').json(lpView(req.query)));
app.get('/api/export/lowperf.xlsx', (req, r) => lpFile(r, lowperfWorkbookOf(lpView(req.query))));
app.get('/api/lowperf/watch', (req, r) => r.set('cache-control', 'private, no-store')
  .json({ lists: lpList().filter((l) => req.query.archived === '1' || !l.archived).map(lpRow) }));
app.get('/api/lowperf/watch/:id', (req, r) => {
  const l = lpList().find((x) => String(x.id) === String(req.params.id));
  if (!l) return r.status(404).json({ error: 'not_found', detail: 'No watch list has that number.' });
  return r.set('cache-control', 'private, no-store').json(lpFollow(l, req.query));
});
app.get('/api/export/lowperf-watch.xlsx', (req, r) => {
  const l = lpList().find((x) => String(x.id) === String(req.query.id));
  if (!l) return r.status(404).json({ error: 'not_found', detail: 'No watch list has that number.' });
  return lpFile(r, watchWorkbookOf(lpFollow(l, req.query)));
});
app.post('/api/lowperf/watch', (req, r) => {
  const v = lpView({ from: req.body?.from, to: req.body?.to, hotel: req.body?.hotel, fleet: req.body?.fleet });
  const l = { id: lpList().length + 1, name: String(req.body?.name || 'Watch list').slice(0, 120), saved_day: dubaiDay(new Date()),
    period_from: v.from, period_to: v.to, hotel: v.hotel, fleet: v.fleet, note: null, created_at: new Date().toISOString(), archived: false,
    members: v.rows.map((x) => ({ pk: x.pk, ids: x.ids, name: x.name, at_save: { gross: x.gross, target: x.gross_target, pct: x.gross_pct } })) };
  lpLists.push(l);
  r.json({ ok: true, list: lpRow(l) });
});
app.post('/api/lowperf/watch/:id', (req, r) => {
  const l = lpList().find((x) => String(x.id) === String(req.params.id));
  if (!l) return r.status(404).json({ error: 'not_found', detail: 'No watch list has that number.' });
  if (req.body?.name) l.name = String(req.body.name).slice(0, 120);
  if (req.body?.archive === true) l.archived = true;
  if (Array.isArray(req.body?.remove)) l.members = l.members.filter((m) => !req.body.remove.includes(m.pk));
  return r.json({ ok: true, list: lpRow(l), added: 0, removed: (req.body?.remove || []).length, unknown: null });
});
/* The chat assistant's state (api/agent_routes.js). The mock has no model,
   so it answers what the real route answers with no key: not available, no
   conversation — the widget then says it is not set up instead of offering a
   chat that cannot answer. */
app.get('/api/agent/state', (_, r) => {
  r.set('Cache-Control', 'no-store');
  r.json({ available: false, model: 'seed-2-0-pro-260328', memory_hours: 24, read_only: true, conversation: null });
});
app.get('/api/target', (req, r) => {
  /* ?asof= as the real route reads it, so a recording made at a frozen
     instant (test/phone_harness.mjs) can ask for that instant's month. */
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.asof || '')) ? String(req.query.asof) : dubaiDay(new Date());
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : tgMonthOf(today);
  const out = tgMonth(month, today);
  const yday = tgAddDays(today, -1);
  if (tgMonthOf(yday) === month) out.yesterday = out.days.find((x) => x.day === yday) || null;
  else {
    const prev = tgMonth(tgMonthOf(yday), today);
    out.yesterday = prev.days.find((x) => x.day === yday) || null;
    out.yesterday_month = { month: prev.month, month_name: prev.month_name, target: prev.target, why: prev.why, summary: prev.summary };
  }
  const pm = tgMonthOf(tgAddDays(`${month}-01`, -1));
  out.context = { cars_7_days: 40, cars_off: out.off_road?.today ?? 0, cars_yesterday: 38, active_drivers: 46, drivers_a_day: 41.1,
    last_month: { month: pm, month_name: tgMonthName(pm), fares: 652000, cars: 41, avg_fare: 34.6 } };
  out.saves = out.saves.map(({ set_by: _by, set_by_label: label, ...x }) => ({ ...x, seeded: label === 'system:seed' }));
  /* Each fleet's part (monthTarget's byFleet): two thirds Ecosine, a third Egari. */
  const earned = out.summary?.earned || 0;
  const tripsGone = out.trips_summary?.trips || 0;
  out.fleets = [['ecosine', 2 / 3, 27], ['egari', 1 / 3, 13]].map(([fleet, k, cars]) => ({ fleet,
    earned: Math.round(earned * k * 100) / 100, earned_yday: Math.round((out.yesterday?.earned || 0) * k * 100) / 100,
    trips: Math.round(tripsGone * k), trips_yday: Math.round((out.yesterday?.trips || 0) * k), cars_week: cars }));
  r.set('cache-control', 'private, no-store').json(out);
});
/* /api/target/hours (api/target_hours.js): today hour by hour, from the real
   hoursOf() over a made-up usual day (a morning peak, an evening peak), with
   today running a little under it — so the first page draws past hours green
   and red, the hour now in ink, and the hours to come with their catch-up.
   Read as production reads it (trap 47): a usual day has about half of the
   hour just gone reported by now and nearly all of the one before, so that
   hour draws as still arriving. */
app.get('/api/target/hours', (req, r) => {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.asof || '')) ? String(req.query.asof) : dubaiDay(new Date());
  const t = tgMonth(tgMonthOf(today), today);
  const td = t.days.find((d) => d.day === today) || {};
  const local = new Date(Date.now() + 4 * 3600e3);
  const cur = local.getUTCHours();
  const gone = local.getUTCMinutes() / 60;
  const curve = [1, 1, 1, 2, 3, 4, 5, 6, 7, 6, 5, 5, 5, 5, 5, 5, 6, 7, 7, 6, 4, 2, 1, 1];
  const tot = curve.reduce((x, v) => x + v, 0);
  const share = curve.map((v) => v / tot);
  const usualTrips = curve.map((v) => (v / tot) * 520);
  const usualAed = curve.map((v) => (v / tot) * 20500);
  const seen = share.map((_, h) => (h < cur - 2 ? 1 : h === cur - 2 ? 0.99 : h === cur - 1 ? 0.55 : h === cur ? gone * 0.3 : 0));
  const next = share.map((_, h) => (h < cur - 1 ? 1 : h === cur - 1 ? 0.96 : h === cur ? Math.min(1, gone * 0.3 + 0.5) : 0));
  const doneTrips = usualTrips.map((v, h) => (h <= cur ? Math.round(v * seen[h] * (h % 3 === 0 ? 1.1 : 0.85)) : 0));
  const doneAed = doneTrips.map((v) => Math.round(v * 39.4 * 100) / 100);
  /* People at work by hour (withPeople): the usual day follows the curve,
     today runs near it, the hour now only partly in. */
  const usualPeople = curve.map((v) => 6 + v * 5.5);
  const peopleNow = usualPeople.map((v, h) => (h <= cur ? Math.round(v * (h === cur ? 0.6 : h % 3 === 0 ? 1.05 : 0.9)) : 0));
  const clock = local.toISOString().slice(11, 16);
  const basis = { days: 28, from: tgAddDays(today, -28), to: tgAddDays(today, -1) };
  r.set('cache-control', 'private, no-store').json({
    today, clock, hour: cur, now_clock: clock, at: new Date().toISOString(), cut_at: new Date().toISOString(),
    cut_by: 'collection', lag_min: 0, latest_at: new Date().toISOString(), month: t.month, month_name: t.month_name,
    revenue: { ...withPeople(hoursOf({ target: t.summary.today_needs, share, usual: usualAed, done: doneAed, cur, gone, seen, next, money: true }),
      { people: peopleNow, usual: usualPeople, cur }),
      estimate: true, projected: 4100, measured: 980.5, basis, timing: { days: 28 } },
    trips: { ...hoursOf({ target: td.trips_target || 552, share, usual: usualTrips, done: doneTrips, cur, gone, seen, next }),
      active: td.active_drivers || 46, min: 12, basis, timing: { days: 28 } },
  });
});
/* The Today workbook (api/today_workbook.js): the six sheet names in the
   page's order and the month's own Days rows from the fixture above, so a
   browser test that clicks "Excel ⤓ today" saves a file Excel opens. */
app.get('/api/export/today.xlsx', (req, r) => {
  const today = dubaiDay(new Date());
  const t = tgMonth(tgMonthOf(today), today);
  const wb = new Workbook();
  const s1 = wb.sheet('Target');
  s1.text(`Revenue target — ${t.month_name}`, 'title');
  s1.push([['Month target now (AED)', 'bold'], [t.summary.month_target, 'money']]);
  const s2 = wb.sheet('Days');
  s2.header(['Day', 'State', 'Needed (AED)', 'Earned (AED)', 'Trips', 'Trips needed'], ['date', 'text', 'money', 'money', 'int', 'int']);
  for (const d of t.days) s2.row([d.day, d.state, d.needed, d.earned, d.trips, d.trips_target]);
  for (const name of ['Cars yesterday', 'Drivers yesterday', 'Action list', 'Today so far']) wb.sheet(name).text('Mock.', 'dim');
  r.set('Cache-Control', 'private, no-store');
  r.set('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  r.set('content-disposition', `attachment; filename="today-${today}-target-${t.month}.xlsx"`);
  r.end(wb.toBuffer());
});

app.get('/api/day', (req, r) => {
  const day = req.query.day || dayISO(1).slice(0, 10);
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h,
    bookings: Math.max(0, Math.round(30 * Math.exp(-((h - 19) ** 2) / 26) + 18 * Math.exp(-((h - 7) ** 2) / 9))),
    telematics: Math.max(0, Math.round(20 * Math.exp(-((h - 19) ** 2) / 30))),
    cancelled: h % 7 === 0 ? 2 : 0 }));
  /* The raw sum of the hour curve, which is only ever a DIVISOR: the curve is
     rescaled below so the hours add up to the headline exactly. */
  const curveTotal = hours.reduce((a, x) => a + x.bookings, 0);
  r.json({
    day,
    /* Kept internally consistent on purpose: a fixture whose headline and its
       own breakdowns disagree makes every review of the page harder than the
       real data would. That intent was stated here and not kept — `bookings`
       was summed off `hours` on the line above and then thrown away for a
       hardcoded 215, and 215 in turn disagreed with what /api/trips/daily said
       about the same day. Both now read TODAY, which is the whole point of
       there being a TODAY. */
    headline: { bookings: TODAY.bookings, telematics: TODAY.telematics,
      completed: TODAY.completed, not_completed: TODAY.cancelled,
      bookable: TODAY.bookings, priced: TODAY.priced, revenue: TODAY.revenue,
      avg_fare: 101.95, booked_km: TODAY.km,
      /* drivers is PEOPLE and it is the divisor of the tile's own sub-line,
         "N bookings each on average"; driver_accounts is the platform records
         behind them. On production 2026-09-15 those were 100 and 124, and the
         average read 8.0 instead of 9.9 while it divided by the larger one. */
      telematics_km: 4210, drivers: TODAY.drivers,
      driver_accounts: TODAY.drivers + 18, vehicles: TODAY.vehicles,
      completion_pct: 93.5,
      /* The day's income: fares from the hotel channel plus a share of the
         weekly Uber statements covering this day. payout_basis is what stops
         that share reading as something measured on the day itself. */
      accounted: 10430, accounted_fares: 4180, accounted_fares_uber_fee: null, accounted_payouts: 6250, accounted_fare_bookings: 51,
      accounted_platforms: ['hotel', 'uber'], accounted_bookings: TODAY.bookings,
      dark_bookings: 0, dark_pct: 0, no_fare_bookings: 0,
      undercovered_bookings: 0, undercovered_pct: 0,
      undercovered_payouts: null, undercovered_platforms: [],
      payout_basis: 'a share of each weekly platform statement, spread evenly across the days it covers',
      /* TRIP VALUE, MEASURED AND ESTIMATED. The fixture models the shape the
         real fleet is in every afternoon: Uber's 168 bookings carry no price
         yet — the fare lands on a weekly report walked overnight — so they are
         valued at what an Uber booking was worth over the settled days behind
         them, and every field says the figure is an estimate. Without this the
         fixture renders only the settled path and the estimate's wording is
         never seen by a rendering pass. */
      expected_revenue: 14596, projected_revenue: 10416, projected_bookings: 168,
      projected_platforms: ['uber'],
      projection_parts: [{ platform: 'uber', bookings: 168, per_booking: 62, days: 14, value: 10416 }],
      projection_lookback_days: 14,
      projection_basis: 'an estimate: each channel that has completed work carrying no '
        + 'price yet, valued at what a booking on that channel was worth over the settled '
        + 'days behind this one (up to 14). A booking that was cancelled without a fee is '
        + 'not counted as pending',
      unrated_bookings: null, unrated_platforms: [],
      reported_payouts: 41210, uncounted_payouts: 41210, uncounted_payout_platforms: ['uber'],
      accounted_statements: null,
      first_at: `${day}T02:14:00Z`, last_at: `${day}T20:41:00Z` },
    versus_neighbours: { median_bookings: 241, delta_pct: -10.8,
      series: Array.from({ length: 15 }, (_, i) => {
        const dd = dayISO(14 - i).slice(0, 10);
        return { day: dd,
          bookings: dd === day ? TODAY.bookings : 210 + Math.round(Math.sin(i) * 40) };
      }) },
    hours: hours.map((x) => ({ ...x,
      bookings: Math.round(x.bookings * TODAY.bookings / (curveTotal || 1)) })),
    /* `n` is every row the channel produced and `bookings` only the bookings
       among them; `priced` is the real priced count, which the fold in
       api/day_routes.js deliberately does not give (there it is a coverage
       flag). The projection above is computed from exactly these three. */
    platforms: [
      { platform: 'uber', n: 168, bookings: 168, priced: 0, completed: 160, complimentary: 0, bookable: 168, revenue: null, uber_fees: null, uber_fee_bookings: 0, km: 2100, completion_pct: 95.2 },
      { platform: 'hotel', n: 41, bookings: 41, priced: 41, completed: 41, complimentary: 0, bookable: 41, revenue: 4180, uber_fees: null, uber_fee_bookings: 0, km: 690, completion_pct: 100 },
      { platform: 'yango', n: 6, bookings: 6, priced: 6, completed: 5, complimentary: 0, bookable: 6, revenue: 210, uber_fees: null, uber_fee_bookings: 0, km: 90, completion_pct: 83.3 },
    ],
    /* One row per PERSON — accounts says how many platform records that one
       row stands for, so a reader can see the fold rather than only its
       result. */
    drivers: drivers.map((name, i) => ({ driver_name: name, driver_ext_id: `drv-${i}`,
      accounts: 1 + (i % 3),
      trips: 22 - i * 2, cancelled: i % 3, revenue: i % 2 ? (22 - i * 2) * 96 : null,
      km: (22 - i * 2) * 13, platforms: i % 2 ? ['uber'] : ['uber', 'hotel'],
      plates: [plates[i % plates.length]],
      first_trip: `${day}T03:0${i}:00Z`, last_trip: `${day}T19:1${i}:00Z` })),
    vehicles: plates.map((p2, i) => ({ plate: p2, bookings: 30 - i * 3, telematics: 34 - i * 3,
      km: (30 - i * 3) * 14, drivers: 1 + (i % 2),
      driver_accounts: 1 + (i % 2) + (i % 2), revenue: i % 2 ? (30 - i * 3) * 88 : null,
      // Named, not counted — the plate alone is not somebody you can ring.
      driver_names: i % 2 ? drivers[i % drivers.length] : `${drivers[i % drivers.length]}, ${drivers[(i + 1) % drivers.length]}`,
      driver_refs: (i % 2 ? [i] : [i, i + 1]).map((j) => ({
        name: drivers[j % drivers.length], id: `drv-${j % drivers.length}` })) })),
    tiers: [{ tier: 'Electric', n: 78 }, { tier: 'UberX', n: 64 }, { tier: 'Comfort', n: 15 }, { tier: 'Black', n: 11 }],
    settlement: [{ settlement_class: 'card', n: 96, revenue: 1180 }, { settlement_class: 'cash', n: 52, revenue: 900 },
      { settlement_class: 'off_platform', n: 44, revenue: null }, { settlement_class: 'on_account', n: 12, revenue: 1310 }],
    alerts: [{ alert_type: 'Harsh Brake', n: 14, plates: 9, on_plates: plates.slice(0, 9) },
      { alert_type: 'Harsh Acceleration', n: 8, plates: 6, on_plates: plates.slice(0, 6) },
      { alert_type: 'Main Power Lost', n: 1, plates: 1, on_plates: [plates[0]] }],
    /* The same events against the person driving. Grouped by type it is the
       shape of the day; grouped by vehicle with custody attached it is a list
       of conversations to have tomorrow. */
    /* Real sizes beside the capped lists, so the "showing 6 of 41" captions on
       #day are reachable from the fixture. A mock that always returns
       everything cannot exercise a truncation notice. */
    capped: { alerts_by_vehicle: 41, segments: 88,
      segments_by_source: { cabman: 52, fms_live: 0, fms_trip: 36 } },
    alertsByVehicle: plates.slice(0, 6).map((p2, i) => ({
      plate: p2, n: 14 - i * 2, harsh_brake: 6 - i, harsh_accel: 4 - i,
      sharp_turn: 3, overspeed: 1 + i,
      drivers: drivers[i % drivers.length],
      driver_refs: [{ name: drivers[i % drivers.length], id: `drv-${i % drivers.length}` }] })),
    segments: [
      { source: 'cabman', source_label: 'CABMAN DT', passengers: null,
        plate: plates[0], started_at: `${day}T05:38:00Z`, ended_at: `${day}T06:04:00Z`, duration_min: 26,
        distance_km: 18.4, verdict: 'unauthorized', nearest_platform: 'uber', nearest_gap_min: 96,
        drivers: drivers[0], driver_refs: [{ name: drivers[0], id: 'drv-0' }],
        verdict_reason: 'no completed booking overlaps; nearest is a uber trip 96 min away' },
      { source: 'fms_trip', source_label: 'FMS trip seat count', passengers: 1,
        plate: plates[2], started_at: `${day}T11:02:00Z`, ended_at: `${day}T11:19:00Z`, duration_min: 17,
        distance_km: 6.1, verdict: 'unverifiable', nearest_platform: null, nearest_gap_min: null,
        // A handover day: both people must be openable, which is why the pairs
        // form exists at all.
        drivers: `${drivers[1]}, ${drivers[2]}`,
        driver_refs: [{ name: drivers[1], id: 'drv-1' }, { name: drivers[2], id: 'drv-2' }],
        verdict_reason: 'no bookings collected from bolt in this window, so a booking there cannot be ruled out' },
    ],
    corridors: [
      { from_area: 'Al Thanyah Fifth', to_area: 'Dubai Airport', trips: 14 },
      { from_area: 'Business Bay', to_area: 'Palm Jumeirah', trips: 11 },
      { from_area: 'Marsa Dubai', to_area: 'Downtown Dubai', trips: 8 },
    ],
    coverage: [
      { source: 'uber', rows: 168, median_rows: 430, first_day: dayISO(300).slice(0, 10), last_day: dayISO(0).slice(0, 10), inside_span: true, stopped: false },
      { source: 'fms', rows: 240, median_rows: 260, first_day: dayISO(300).slice(0, 10), last_day: dayISO(0).slice(0, 10), inside_span: true, stopped: false },
      { source: 'hotel', rows: 41, median_rows: 28, first_day: dayISO(45).slice(0, 10), last_day: dayISO(0).slice(0, 10), inside_span: true, stopped: false },
      { source: 'bolt', rows: 0, median_rows: 40, first_day: dayISO(300).slice(0, 10), last_day: dayISO(0).slice(0, 10), inside_span: true, stopped: false },
    ],
    collection: { silent: [{ source: 'bolt', normally: 40, last_day: null }], thin: [],
      warning: 'Bolt sent nothing for this day (it normally sends about 40 rows a day). Every figure on this page is over what did arrive, so all of them are understated.' },
    context: { temp_max: 41.2, temp_min: 32.8, precipitation: 0, wind_max: 22,
      hijri_date: '17 Safar 1448', hijri_month: 'Safar', is_ramadan: false, is_holiday: false,
      holiday_name: null, sunrise: `${day}T01:53:00Z`, sunset: `${day}T14:52:00Z` },
  });
});


/* Refuses `id`, exactly as the real route does. The phone driver screen used
   to fetch this with an id and get the FLEET leaderboard back — six strangers'
   event counts under one person's name — because the parameter was read by
   nobody. A mock that answers 200 to a request production refuses would hide
   the very defect this refusal exists to make impossible. */
app.get('/api/alerts/by-driver', (req, r) => {
  if (req.query.id) {
    return r.status(400).json({
      error: 'this list ranks the whole fleet and has no per-driver form, so it cannot filter '
        + 'by id — asking it to would return other people\'s events under one person\'s name',
      use: '/api/driver/quality?id=<driver>',
    });
  }
  return r.json({ totals: { drivers: 74, alerts: 1904, unattributed: 212 }, shown: 8, truncated: true, rows: drivers.map((name, i) => {
  const brake = 22 - i * 2, accel = 12 - i, turn = i % 3, over = i % 2;
  const km = (900 - i * 90);
  /* A tracker losing power is not a driving style. Row 2 carries a failing box
     so the "+N dev" marker renders and the rate is visibly taken over the
     driving half only; row 5 is ALL device fault, which must render as "not
     measured" rather than as the cleanest driver on the page. */
  const dev = i === 2 ? 31 : 0;
  const drive = i === 5 ? 0 : brake + accel + turn + over;
  const allDev = i === 5 ? brake + accel + turn + over + 7 : 0;
  return { driver_name: name, driver_ext_id: `drv-${i}`,
    /* How many platform accounts this one folded person holds. The row is a
       PERSON — grouped on the stored person key, so his events are not split
       across his spellings and his distance is not divided into each slice. */
    accounts: 1 + (i % 3),
    alerts: drive + dev + allDev,
    driving_alerts: drive, device_alerts: dev + allDev,
    harsh_brake: i === 5 ? 0 : brake, harsh_accel: i === 5 ? 0 : accel,
    sharp_turn: i === 5 ? 0 : turn, overspeed: i === 5 ? 0 : over,
    /* The residual: everything the four buckets do not catch. Without it the
       columns did not sum to the total on six of sixty live rows. */
    other: dev + allDev,
    // WHICH cars, not just how many — "4 plates" is not something you can open.
    plates: 1 + (i % 2), plate_list: [plates[i % plates.length]].concat(
      i % 2 ? [plates[(i + 1) % plates.length]] : []),
    booked_km: km,
    /* The distance over the days the ALERT FEED covered, which is what the rate
       divides by. Deliberately SHORTER than booked_km here — the feed's real
       hole was 73 days of a 103-day span — so the page's floor, its per-bar
       label and its "thin" marker are all exercised against the distance the
       rate actually used rather than the whole window's. */
    alert_km: Math.round(km * 0.73),
    per_100km: drive === 0
      ? null
      : Math.round((drive * 100 / Math.round(km * 0.73)) * 100) / 100,
    per_100km_absent: drive === 0
      ? `not measured — all ${allDev} alerts on this vehicle are the tracker reporting its own `
        + 'power loss, so nothing here measures driving'
      : null };
}).concat([{ driver_name: '(unattributed)', driver_ext_id: null, alerts: 9,
  driving_alerts: 9, device_alerts: 0, harsh_brake: 6,
  harsh_accel: 2, sharp_turn: 1, overspeed: 0, other: 0, plates: 4,
  plate_list: plates.slice(0, 3), booked_km: null, alert_km: null, per_100km: null,
  per_100km_absent: 'no booked distance on the days the alert feed covered' }]),
alert_coverage: { measured: true, days: 22, window_days: 30,
  rule: 'a day the alert feed produced at least one row on' } });
});


/* `device` is the server's own classification, sent so no page carries a copy
   of the word list. Main Power Lost is 31 of these 296 events; summed into the
   others they print as harsh driving. */
app.get('/api/alerts/summary', (_, r) => r.json([
  { alert_type: 'Harsh Brake', n: 148, device: false },
  { alert_type: 'Harsh Acceleration', n: 86, device: false },
  { alert_type: 'Overspeed', n: 22, device: false },
  { alert_type: 'Sharp Turn', n: 9, device: false },
  { alert_type: 'Main Power Lost', n: 31, device: true },
]));
/* The fleet's rate week by week: the last week unfinished, one week the feed was
   dark for, and the two limits the page works by (api/safety_routes.js). */
app.get('/api/alerts/weekly', (req, r) => {
  const today = new Date(Date.now() + 4 * 36e5).toISOString().slice(0, 10); const at = Date.parse(`${today}T00:00:00Z`);
  const mon = at - ((new Date(at).getUTCDay() + 6) % 7) * 864e5; const n = Math.min(26, Math.max(4, Number(req.query.weeks) || 12)); const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const weeks = Array.from({ length: n }, (_v, i) => {
    const from = mon - (n - 1 - i) * 7 * 864e5; const to = Math.min(at, from + 6 * 864e5); const days = Math.round((to - from) / 864e5) + 1; const dark = i === 3;
    const km = 3900 + ((i * 7) % 5) * 60; const alerts = Math.round(km * (0.56 - i * 0.004) * (days / 7));
    return { from: iso(from), to: iso(to), partial: to < from + 6 * 864e5, covered_days: dark ? 0 : i === 5 ? 6 : days, days, alerts: dark ? null : alerts, device_alerts: dark ? null : 40 - i,
      alert_km: dark ? null : Math.round(km * (days / 7)), cars: 52, per_100km: dark ? null : +((alerts * 100) / Math.round(km * (days / 7))).toFixed(1), per_100km_absent: dark ? 'the alert feed covered none of the days in this window' : null };
  });
  r.json({ fleet: req.query.fleet || null, weeks, from: weeks[0].from, to: today, limits: { rate_floor_km: 200, coach_above: 6, from: '2026-01-01', starting: true }, basis: 'driving alerts per 100 booked km, in the cars the alert feed watched that week' });
});
app.get('/api/alerts/by-vehicle', (_, r) => r.json({ totals: { vehicles: 118, alerts: 1904 }, shown: 8, truncated: true, rows: plates.map((p2, i) => {
  const brake = 30 - i * 3, accel = 18 - i * 2, turn = i % 3, over = i % 2, other = i % 4 === 0 ? 5 : 0;
  return { plate: p2, alerts: brake + accel + turn + over + other, driving_alerts: brake + accel + turn + over, device_alerts: other,
    harsh_brake: brake, harsh_accel: accel, sharp_turn: turn, overspeed: over, other,
    /* drivers is PEOPLE that window; driver_accounts is the platform records
       behind them. The column beside this one is headed "Most often" and names
       a person, so the count next to it has to be people too. */
    unattributed: i === 3 ? 4 : 0, drivers: 1 + (i % 2),
    driver_accounts: 1 + (i % 2) + (i % 3 ? 1 : 0),
    /* Ranked by their OWN event count, not alphabetically — the column is
       headed "Most often" and used to return whichever custodian's name came
       first in the alphabet, which on L45255 named the 322-event driver over
       the 702-event one. */
    top_driver: i === 3 ? null : drivers[i % drivers.length],
    top_driver_id: i === 3 ? null : `drv-${i % drivers.length}`,
    top_driver_alerts: i === 3 ? null : Math.max(1, brake + accel - i) };
}) }));


/* {rows, people, shown, truncated} — one row per PERSON. It used to be a bare
   array of one row per platform ACCOUNT, which ranked a two-app driver below a
   one-app driver who did less. */
app.get('/api/drivers/leaderboard', (_, r) => r.json({
  people: 74, shown: drivers.length, truncated: true,
  rows: drivers.map((name, i) => ({
    person: name.toLowerCase(), driver_name: name, driver_ext_id: `drv-${i}`,
    /* The person's face. Two of the eight have none, so the initials fallback
       renders beside the photos rather than only in a broken-image case. */
    picture_url: i % 4 === 3 ? null : `https://d1w2poirtb3as9.cloudfront.net/mock-l${i}.jpg`,
    platforms: i % 3 ? ['uber'] : ['uber', 'hotel'], accounts: i % 3 ? 1 : 2,
    plate: plates[i % plates.length], trips: 180 - i * 14, km: (180 - i * 14) * 12,
    /* The column the ranking is actually over. This list is captioned with a
       completion rate and was ordered by TOTAL bookings, so rank 1 could be
       271 trips at 84% above rank 2's 257 at 89% — 228 completed against
       229. */
    completed_trips: Math.round((180 - i * 14) * (96 - i) / 100),
    avg_km: 12 + i * 0.3, revenue: i % 3 ? null : (180 - i * 14) * 96,
    /* The money that exists for the two rows in three where `revenue` does
       not. Uber files no per-trip fare, so revenue is null for most of this
       list, and a People tab reading only that left 72 of 100 people as a dash
       and ranked them last. money is driver_day's resolution — the statement's
       net where a channel filed one, its fares where it did not — and
       money_period_days is the coarsest period behind it, because most of it
       is a weekly statement divided across its days. */
    payout: (180 - i * 14) * 58, payout_days: 30 - i,
    money: (180 - i * 14) * 61, money_days: 28 - i,
    money_period_days: i % 3 ? 7 : 1,
    money_source: i % 3 ? 'statement' : 'fares',
    // The denominator the completion rate is over — a percentage whose base is
    // missing cannot be checked, and Bolt's four failure states make it matter.
    outcome_n: 180 - i * 14,
    completion_pct: 96 - i })) }));
app.get('/api/mix/detail', (req, r) => {
  if (req.query.by === 'payment') {
    /* 1,881 in the groups and 162 with no payment type: 2,043, /api/kpis's own
       bookings. It said 402 and 'fms'; the route counts bookings only, and its
       parts add up to its total. */
    return r.json({ dimension: 'payment', per_platform: false, total_trips: 2043,
      unlabelled_trips: 162, unlabelled_priced_n: 0, unlabelled_revenue: null, unlabelled_platforms: ['uber'],
      groups: [
        { platform: null, label: 'braintree', n: 620, revenue: null, priced_n: 0 },
        { platform: null, label: 'apple_pay', n: 402, revenue: null, priced_n: 0 },
        { platform: null, label: 'offline', n: 349, revenue: null, priced_n: 0 },
        { platform: null, label: 'cash', n: 270, revenue: null, priced_n: 0 },
        { platform: null, label: 'room-charge', n: 96, revenue: 9600, priced_n: 96, revenue_per_trip: 100 },
        { platform: null, label: 'cash-driver', n: 58, revenue: 5220, priced_n: 58, revenue_per_trip: 90 },
        { platform: null, label: 'posted-for-salary', n: 33, revenue: 6270, priced_n: 33, revenue_per_trip: 190 },
        { platform: null, label: 'pos-driver', n: 29, revenue: 2610, priced_n: 29, revenue_per_trip: 90 },
        { platform: null, label: 'paypal', n: 12, revenue: null, priced_n: 0 },
        { platform: null, label: 'zaakpay', n: 9, revenue: null, priced_n: 0 },
        { platform: null, label: 'foc-complimentary', n: 3, revenue: null, priced_n: 0 },
      ] });
  }
  r.json({ dimension: req.query.by || 'product', per_platform: true, total_trips: 2043,
    unlabelled_trips: 0, unlabelled_priced_n: 0, unlabelled_revenue: null, unlabelled_platforms: [], groups: [] });
});



/* ── occupancy segments as pages ─────────────────────────────────────────── */
const SEG_VERDICTS = ['unauthorized', 'authorized', 'sensor_suspect', 'partial', 'unverifiable'];
const segAt = (i) => new Date(Date.UTC(2026, 7, 3 + (i % 16), 4 + (i % 14), (i * 7) % 60)).toISOString();
/* The names the gazetteer would return for this fleet's own ground. Real Dubai
   communities, because a fixture that says "Area 3" cannot show whether the
   column is wide enough for the names it will actually hold. */
const SEG_AREAS = ['Deira', 'Business Bay', 'Al Barsha First', 'Dubai Marina',
  'Jumeirah Lakes Towers', 'Al Quoz Industrial Area 3', 'Nad Al Sheba', 'Mirdif'];

/* Three sources of segment since FMS became a second seat-sensor provider
   (2026-09-23): Egari's rows are FMS — live count or journey — and Ecosine's
   CABMAN DT. An FMS journey carries nothing sampled (no top speed, fixes, gap
   or ignition ratio) and a passenger count, so the absent-with-a-reason
   branches render; and some FMS live rows are a ride an FMS journey already
   represents (counts_once false), so the ride-once sums are exercised. */
const SEG_SRC = (i) => (i % 3 ? 'cabman' : i % 2 ? 'fms_live' : 'fms_trip');
const SEG_SRC_LABEL = { cabman: 'CABMAN DT', fms_live: 'FMS live seat count', fms_trip: 'FMS trip seat count' };
const SEG_WHY = {
  unauthorized: (i) => (i % 2 ? 'no booking of any kind on this plate in the window, across uber, yango, bolt, hotel'
    : `no completed booking overlaps; nearest is uber n-${i}, ${20 + (i % 200)} min before`),
  authorized: (i) => `matched uber trip t-${i}`,
  sensor_suspect: () => 'the seat reading is not physically plausible — treated as a hardware fault, not a journey',
  partial: () => 'the journey is cut off by the edge of available telemetry',
  unverifiable: (i) => (i % 4 ? 'the journey runs past the edge of available telemetry, so its true extent is unknown'
    : 'no bookings collected from bolt in this window, so a booking there cannot be ruled out'),
};
/* The records behind one ride: a few FMS journeys are also FMS's live count. */
const segSeenBy = (x) => (x.source === 'fms_trip' && x.passengers === 1 ? ['fms_live', 'fms_trip'] : [x.source]);
const mkSeg = (i) => ({
  source: SEG_SRC(i), source_label: SEG_SRC_LABEL[SEG_SRC(i)],
  passengers: SEG_SRC(i) === 'fms_trip' ? 1 + (i % 3) : null,
  counts_once: !(SEG_SRC(i) === 'fms_live' && i % 4 === 3),
  plate: plates[i % plates.length], fleet_id: i % 3 ? 'ecosine' : 'egari',
  started_at: segAt(i),
  ended_at: new Date(Date.parse(segAt(i)) + (12 + (i % 40)) * 6e4).toISOString(),
  duration_min: 12 + (i % 40), distance_km: +(2 + (i % 17) * 1.4).toFixed(1),
  top_speed: 40 + (i % 60), fixes: 4 + (i % 12), max_gap_min: i % 5 === 0 ? 25 : 5,
  ignition_ratio: +(0.4 + (i % 6) / 10).toFixed(2),
  verdict: SEG_VERDICTS[i % SEG_VERDICTS.length],
  clock_skew_min: null,
  matched_platform: i % SEG_VERDICTS.length === 1 ? 'uber' : null,
  matched_trip_id: i % SEG_VERDICTS.length === 1 ? `t-${i}` : null,
  low_confidence: i % 7 === 0, unavailable_sources: i % 7 === 0 ? 'bolt, yango' : null,
  /* The matcher's own sentences (src/reconcile.js judgeSegment). */
  verdict_reason: i % 9 === 0 ? null : SEG_WHY[SEG_VERDICTS[i % SEG_VERDICTS.length]](i),
  nearest_platform: 'uber', nearest_trip_id: `n-${i}`, nearest_gap_min: 20 + (i % 200),
  channels_checked: 'uber, yango, bolt, hotel, fms', boundary_gap_min: i % 11,
  start_lat: rnd(25.05, 25.3), start_lng: rnd(55.1, 55.42),
  end_lat: rnd(25.05, 25.3), end_lng: rnd(55.1, 55.42),
  /* Both ends named out of the gazetteer, with the votes behind each name.
     Every fourth segment starts on ground nothing has ever driven near enough
     to name and every seventh ends on it, so the fixture renders the unnamed
     case — a coordinate under a "the fleet has never named this" tooltip —
     rather than only the happy path. And every fifth name is a thin one, three
     votes, which the table dims and marks: a cell one trip named is not the
     claim a cell four hundred trips agree on. */
  start_place: i % 4 === 3 ? null
    : { area: SEG_AREAS[i % SEG_AREAS.length], votes: i % 5 === 2 ? 3 : 120 + (i % 300),
        seen: i % 5 === 2 ? 5 : 140 + (i % 300) },
  end_place: i % 7 === 5 ? null
    : { area: SEG_AREAS[(i + 3) % SEG_AREAS.length], votes: 60 + (i % 200),
        seen: 70 + (i % 200) },
  local_day: segAt(i).slice(0, 10),
  drivers: i % 6 === 0 ? null : drivers[i % drivers.length],
  // Name-and-id pairs: a handover day names two people and both must open.
  driver_refs: i % 6 === 0 ? null
    : i % 5 === 4
      ? [{ name: drivers[i % drivers.length], id: `drv-${i % drivers.length}` },
        { name: drivers[(i + 1) % drivers.length], id: `drv-${(i + 1) % drivers.length}` }]
      : [{ name: drivers[i % drivers.length], id: `drv-${i % drivers.length}` }],
});
const ALL_SEGS = Array.from({ length: 64 }, (_, i) => mkSeg(i)).map((x) => ({ ...x, seen_by: segSeenBy(x) })).map((x) => (x.source === 'fms_trip'
  ? { ...x, top_speed: null, fixes: null, max_gap_min: null, ignition_ratio: null, boundary_gap_min: null }
  : x));

app.get('/api/segments', (req, r) => {
  let rows = req.query.once === '1' ? ALL_SEGS.filter((x) => x.counts_once) : ALL_SEGS;
  if (req.query.verdict) rows = rows.filter((x) => x.verdict === req.query.verdict);
  if (req.query.plate) rows = rows.filter((x) => x.plate === req.query.plate);
  if (req.query.day) rows = rows.filter((x) => x.local_day === req.query.day);
  if (req.query.driver) rows = rows.filter((x) => (x.drivers || '').includes(req.query.driver));
  /* A ride once in the counts (counts_once), every row in `segments`, and
     each provider's own count — the shape the real facets have. */
  const by = (key) => {
    const m = new Map();
    ALL_SEGS.forEach((x) => {
      const k = x[key]; const c = m.get(k) || { key: k, n: 0, unauthorized: 0, unauth_km: 0, km: 0,
        segments: 0, by_source: { cabman: 0, fms_live: 0, fms_trip: 0 } };
      c.segments++; c.by_source[x.source]++;
      if (x.counts_once) {
        c.n++; c.km += x.distance_km;
        if (x.verdict === 'unauthorized') { c.unauthorized++; c.unauth_km += x.distance_km; }
      }
      m.set(k, c);
    });
    return [...m.values()].map((c) => ({ ...c, km: +c.km.toFixed(1), unauth_km: +c.unauth_km.toFixed(1) }));
  };
  const srcFacet = ['cabman', 'fms_live', 'fms_trip'].map((k) => {
    const mine = ALL_SEGS.filter((x) => x.source === k);
    const un = mine.filter((x) => x.verdict === 'unauthorized');
    return { key: k, label: SEG_SRC_LABEL[k], segments: mine.length, unauthorized: un.length,
      unauth_km: +un.reduce((a, x) => a + x.distance_km, 0).toFixed(1) };
  });
  r.json({
    rows, total: rows.length, truncated: false,
    low_confidence: rows.filter((x) => x.low_confidence).length,
    unreasoned: rows.filter((x) => !x.verdict_reason).length,
    filter: { verdict: req.query.verdict || null, plate: req.query.plate || null,
      day: req.query.day || null, driver: req.query.driver || null },
    facets: {
      verdict: by('verdict').sort((a, b) => b.n - a.n),
      plate: by('plate').sort((a, b) => b.unauthorized - a.unauthorized),
      day: by('local_day').sort((a, b) => String(a.key).localeCompare(String(b.key))),
      /* Grouped on the SHAPE of a reason, not on its text. Keyed on the raw
         string, every matched segment was its own "reason": production offered
         109 filters of which 20 could be shown, and the rows were
         "matched uber trip fa66c89c-…" and four separate
         "telemetry clock is {2339,2903,2439,2438} min behind wall time". */
      reason: (() => { const m = new Map();
        ALL_SEGS.forEach((x) => { const key = (x.verdict_reason || '(no reason recorded)').replace(/trip t-\d+/, 'trip <trip id>').replace(/\d+/g, 'N');
          const c = m.get(key) || { key, n: 0, segments: 0, verdict: x.verdict, max_skew_min: null, skewed: 0 };
          c.segments += 1; if (x.counts_once) c.n += 1; m.set(key, c); });
        return [...m.values()].sort((a, b) => b.n - a.n); })(),
      source: srcFacet,
    },
    dedupe_rule: MOCK_DEDUPE_RULE,
    /* Facet lists are capped at 40 plates and 20 reasons. A truncated facet is
       not a shorter menu — the vehicle you want is simply absent from it — so
       the page needs to know how many there really are. */
    facet_totals: { plate: 23, plate_shown: by('plate').length, reason: 4, reason_shown: 4 },
    known_verdicts: SEG_VERDICTS,
    /* A tracker two days out cannot be compared against a booking at all, and
       37 live segments were exactly that — discoverable only by reading four
       rows of a facet list. */
    clock_skew: { segments: 0, plates: [], max_min: null },
  });
});

/* One booking, with the context the trip tables cannot hold.
   The awkward shape here is the money: Uber prices no trip and its money is a
   figure for the whole DAY, so the fixture carries both a priced channel and
   an unpriced one — the page is mostly about telling them apart. */
/* Credential health, for the banner every page carries.
   Two rows that are fine and one that is not, because a fixture in which
   nothing is wrong exercises exactly the branch that renders nothing. */
app.get('/api/auth', (_, r) => {
  const rows = [
    { provider: 'uber', fleet_id: 'ecosine', credential: 'UBER_WEB_COOKIE', state: 'ok',
      detail: null, surface: 'supplier graphql', last_ok_at: dayISO(0), checked_at: dayISO(0),
      last_ok_age_h: 0.2, run_age_h: 0.4, stall_limit_h: 6, severity: 'ok' },
    { provider: 'uber', fleet_id: 'egari', credential: 'UBER_WEB_COOKIE_EGARI', state: 'expired',
      detail: 'redirected to auth.uber.com — the session is no longer signed in',
      surface: 'supplier graphql', last_ok_at: dayISO(1), checked_at: dayISO(0),
      last_ok_age_h: 19.5, run_age_h: 19.5, stall_limit_h: 6, severity: 'stopped' },
    { provider: 'yango', fleet_id: 'ecosine', credential: 'YANGO_API_KEY', state: 'ok',
      detail: null, surface: 'fleet api', last_ok_at: dayISO(2), checked_at: dayISO(0),
      last_ok_age_h: 41, run_age_h: 41, stall_limit_h: 12, severity: 'at-risk' },
  ];
  /* A moved endpoint beside the expired cookie: same severity, different
     errand. The banner tells one operator to re-capture a session and the
     other to change a URL, and it had no way to draw the second until
     credential_state learned the word. */
  rows.push({ provider: 'uber_fleet', fleet_id: 'ecosine', credential: 'UBER_WEB_COOKIE',
    state: 'moved',
    detail: 'redirected to fleethub.uber.com — the endpoint has moved off supplier.uber.com; '
      + 'the credential is not what is wrong, the URL is',
    surface: 'supplier graphql GetVehicles', last_ok_at: dayISO(1), checked_at: dayISO(0),
    last_ok_age_h: 20.1, run_age_h: 20.1, stall_limit_h: 6, severity: 'stopped' });
  /* The other two errands, so a browser can draw all three sentences.
     ─────────────────────────────────────────────────────────────────────────
     Both are production's real cases on 2026-09-07 and both were being
     described as "stopped working … until they are replaced":

       unentitled  BOLT_CLIENT_ID reads Egari's company and is refused
                   Ecosine's. A new secret would carry the same entitlement.
       blocked     fleet.yango.com answers 403 from a CDN edge while the park
                   itself returns 200. There is nothing to re-paste. */
  rows.push({ provider: 'bolt', fleet_id: 'ecosine', credential: 'BOLT_CLIENT_ID',
    state: 'unentitled',
    detail: 'BOLT_CLIENT_ID is not entitled to company_id 142868 (ecosine): NOT_AUTHORIZED '
      + 'hint=COMPANIES_NOT_ALLOWED. The same token read 142897 (egari), so the secret is fine. '
      + 'Add 142868 to this fleet-integration app in the Bolt portal.',
    /* DEGRADED, not stopped — and the numbers on this row are why.
       run_age_h 3.2 against a 24h limit means the CHANNEL is collecting: Bolt's
       portal delivers Ecosine's trips on the same run the fleet-integration
       roster is refused on. Production had 34,897 Bolt bookings for ecosine
       beside a banner reading "collecting nothing" (2026-09-10).
       last_ok_age_h stays null because the CREDENTIAL has never authenticated
       — both facts are true at once, and telling them apart is the whole
       point of the state. */
    surface: 'fleet-integration getDrivers', last_ok_at: null, checked_at: dayISO(0),
    last_ok_age_h: null, run_age_h: 3.2, stall_limit_h: 24,
    still_collecting: true, severity: 'degraded' });
  rows.push({ provider: 'yango', fleet_id: 'ecosine', credential: 'YANGO_CONSOLE',
    state: 'blocked',
    detail: 'fleet.yango.com HTTP 403; without a cookie: HTTP 401. The park id and API key are '
      + 'proven every run by fleet-api.yango.tech, which serves trips, the roster and the cars; '
      + 'only the weekly driver aggregate and the payment ledger are behind this host.',
    /* Still STOPPED, and deliberately: run_age_h 21.4 against a 12h limit means
       nothing is arriving on this one. The pair is the point — two rows in the
       same surface-level state, one collecting and one not, so the fixture
       exercises both branches rather than only the new one. */
    surface: '/api/reports-api/v2/summary/drivers/list', last_ok_at: dayISO(1),
    checked_at: dayISO(0), last_ok_age_h: 21.4, run_age_h: 21.4, stall_limit_h: 12,
    still_collecting: false, severity: 'stopped' });
  /* SAVED, NOT YET TESTED — api/save_check.js writes this when a credential is
     saved on the Settings page and nothing there can test it. An FMS password
     is the plainest case: there is no live check for it, so the collector's
     next run is its first test. Quiet on the banner, never red. */
  rows.push({ provider: 'fms', fleet_id: 'egari', credential: 'FMS_PASSWORD', state: 'saved',
    detail: 'saved, not tested — no live check exists for FMS_PASSWORD; each surface tests it the '
      + 'next time it runs',
    surface: 'reports login', last_ok_at: dayISO(1), checked_at: dayISO(0),
    saved_at: dayISO(0), superseded: false,
    last_ok_age_h: 6.4, run_age_h: 0.3, stall_limit_h: 6, still_collecting: true, severity: 'pending' });
  /* Every row says when its credential was last saved on the Settings page
     and whether the row is about that value (api/auth_routes.js). */
  for (const x of rows) {
    if (!('saved_at' in x)) x.saved_at = null;
    if (!('superseded' in x)) x.superseded = false;
  }
  const bad = rows.filter((x) => x.severity === 'stopped');
  /* DERIVED, not written down. These counts were literals — `stopped: 1,
     unentitled: 1` — and a literal is a second opinion that cannot be wrong
     until it is. Re-scoring the Bolt row to 'degraded' changed three of them
     at once, and hand-editing three numbers to match a fourth is how a fixture
     starts disagreeing with the endpoint it exists to imitate. */
  const degradedRows = rows.filter((x) => x.severity === 'degraded');
  const label = (x) => `${x.provider}${x.fleet_id && x.fleet_id !== '*' ? ` · ${x.fleet_id}` : ''} (${x.credential})`;
  r.json({ rows, stopped: bad.length, at_risk: 1, missing: 0,
    pending: rows.filter((x) => x.severity === 'pending').length,
    degraded: degradedRows.length,
    degraded_rows: degradedRows.map((x) => ({ label: label(x), provider: x.provider,
      fleet_id: x.fleet_id, state: x.state, surface: x.surface, detail: x.detail })),
    moved: rows.filter((x) => x.state === 'moved').length,
    unentitled: rows.filter((x) => x.state === 'unentitled').length,
    blocked: rows.filter((x) => x.state === 'blocked').length, observed: true,
    errands: [
      { state: 'moved', noun: 'endpoint', count: 1,
        rows: bad.filter((x) => x.state === 'moved').map(label) },
      { state: 'unentitled', noun: 'credential', count: 1,
        rows: bad.filter((x) => x.state === 'unentitled').map(label) },
      { state: 'blocked', noun: 'call', count: 1,
        rows: bad.filter((x) => x.state === 'blocked').map(label) },
    ],
    headline: `${bad.length} credentials have stopped working — 1 of them because the endpoint `
      + 'moved, not the credential; 1 of them authenticate and are refused the company or park, '
      + 'which is a permission to grant rather than a secret to replace; 1 of them refused in '
      + 'front of the API, where no credential is being read: '
      + bad.map((x) => `${label(x)} — ${x.detail}`).join('; ') });
});

app.get('/api/trip', (req, r) => {
  const platform = String(req.query.platform || 'uber');
  const id = String(req.query.id || 'u-mock-1');
  const priced = platform !== 'uber' && platform !== 'fms';
  const day = '2026-08-20';
  const at = (t) => `${day}T${t}:00+04:00`;
  const trip = {
    platform, external_id: id, fleet_id: 'ecosine', plate: plates[0],
    driver_ext_id: 'drv-1', driver_name: drivers[0],
    requested_at: at('06:50'), ended_at: at('07:31'),
    pickup_addr: 'Al Garhoud - Dubai', pickup_lat: 25.2419, pickup_lng: 55.3521,
    dropoff_addr: "Terminal 3 - Dubai Int'l Airport", dropoff_lat: 25.2532, dropoff_lng: 55.3657,
    distance_km: 17.5, duration_s: null, status: 'completed', product: priced ? 'pick_and_drop' : 'Comfort',
    payment_type: priced ? 'on_account' : 'offline', seat_count: priced ? null : 4,
    price: priced ? 88.5 : null, currency: 'AED',
    ingested_at: at('08:02'),
    /* No secret-shaped key in it, so api/redact.js takes nothing and
       raw_redacted below is the empty array rather than absent — the state
       every non-hotel trip is in on production. */
    raw: { tripUUID: id, productName: 'Comfort', surge: 1 },
    is_booking: true, outcome: 'completed', has_fare: priced, has_distance: true, local_day: day,
  };
  r.json({
    trip,
    /* The paths api/redact.js removed from `trip.raw` on the way out, so a
       page can say a field was withheld rather than let it read as a field
       the provider never sent. Empty here; on a hotel booking production
       returns ['driver.password','driver.notificationToken',
       'driver.emiratesId']. */
    raw_redacted: [],
    vehicle: { plate: plates[0], make: 'BYD', model: 'Han EV', year: 2025, colour: 'White', fleet_id: 'ecosine' },
    custody: [{ driver_ext_id: 'drv-1', driver_name: drivers[0], platform: 'uber', trips: 5,
      km: 124, is_primary: true, first_trip_at: at('01:00'), last_trip_at: at('10:44') }],
    telemetry: [
      { captured_at: at('06:52'), lat: 25.24, lng: 55.35, speed: 44, status: 'moving',
        seat_occupied: true, ignition: true, source: 'fms' },
      { captured_at: at('07:20'), lat: 25.25, lng: 55.36, speed: 31, status: 'moving',
        seat_occupied: true, ignition: true, source: 'fms' },
    ],
    segments: [{ plate: plates[0], started_at: at('06:51'), ended_at: at('07:30'), duration_min: 39,
      distance_km: 17.2, verdict: 'authorized', verdict_reason: 'matched uber trip <trip id>',
      matched_platform: 'uber', matched_trip_id: id }],
    /* cash_earnings is null on purpose. driver_payout_day is built from the
       performance feed and Uber's reports no cash at all, so a mock that
       invents a figure there hides the very gap the statement block fills. */
    payout_day: { day, platform: 'uber', earnings: 389.4, cash_earnings: null, trips: 5,
      period_start: day, period_end: day, period_days: 1, period_earnings: 389.4 },
    /* The BOOKING'S own money, as api/trip_routes.js reads it out of the row
       the payments report priced. Present only when this trip is priced,
       because that is the only state in which the collector wrote it — and the
       arithmetic closes the way the live report's does: the service fee is a
       quarter of the fare, the tax on that fee is 5% of it, and the rest is
       what the fleet earned. 88.50 - 22.13 - 1.11 = 65.26. */
    trip_money: priced
      ? { fare: 88.5, fare_base: 81.2, earnings: 65.26, service_fee: -22.13,
          commission_pct: 25, cash_collected: 0, tip: 0, adjustment: null, transactions: 1,
          source: 'the platform’s payments report, one row per transaction' }
      : null,
    // The day as the channel breaks it down — the surface that does carry cash.
    /* period_days 7 because that is the ORDINARY Uber row: src/rollup.js
       spreads each weekly report evenly across its days, and
       /api/money/sources reports uber_components max_period_days 7 on both
       fleets. A mock that said 1 would render the one caption the live page
       almost never shows. */
    statement_day: { net: 352.4, tips: 25, salik: 12, cash: 140, period_days: 7,
      source: 'uber_rest' },
    /* Null because the statement above is present. The five reasons it can
       carry instead are why the page no longer prints one sentence over every
       absence — see api/trip_routes.js. */
    statement_absent: null,
    /* CAL-M1b: the reason for 'week_running', worded by the route. */
    statement_absent_why: null,
    /* How far the statements collected for this channel actually reach, which
       is what lets the page tell "the channel filed nothing" from "our walk
       does not reach this date". The dates are production's on 2026-09-05:
       the component slice begins 2026-02-09, and the operator's imported
       ledger — which this endpoint does not read — begins 2025-09-01. */
    statement_window: {
      channel: { first_day: '2026-02-09', last_day: '2026-09-06', days: 209 },
      ledger: { first_day: '2025-09-01', last_day: '2026-08-21', days: 355 },
    },
    same_day: [
      { platform, external_id: id, requested_at: at('06:50'), ended_at: at('07:31'),
        plate: plates[0], distance_km: 17.5, status: 'completed', outcome: 'completed',
        price: priced ? 88.5 : null, currency: 'AED', product: 'Comfort' },
      { platform: 'hotel', external_id: 'h-mock-2', requested_at: at('10:15'), ended_at: at('10:44'),
        plate: plates[0], distance_km: 9.4, status: 'completed', outcome: 'completed',
        price: 88.5, currency: 'AED', product: 'pick_and_drop' },
    ],
    notes: { fare_reported: priced, platform_prices_trips: priced, is_telematics_journey: false },
  });
});

app.get('/api/segment', (req, r) => {
  const seg = ALL_SEGS.find((x) => x.plate === req.query.plate && x.started_at === req.query.at
    && (!req.query.source || x.source === req.query.source)) || ALL_SEGS[0];
  const t0 = Date.parse(seg.started_at);
  // The segment's own provider's fixes: CABMAN's for CABMAN, FMS's with a count for FMS.
  const fms = seg.source !== 'cabman';
  const track = Array.from({ length: 14 }, (_, i) => ({
    captured_at: new Date(t0 + i * 3e5).toISOString(),
    lat: +rnd(25.05, 25.3).toFixed(4), lng: +rnd(55.1, 55.42).toFixed(4),
    speed: i < 2 || i > 11 ? 0 : Math.round(rnd(20, 80)),
    seat_occupied: fms ? null : (i % 5 === 4 ? null : true),
    seat_count: fms ? (i % 5 === 4 ? null : 1) : null,
    source: fms ? 'fms' : 'cabman', ignition: i > 1, status: 'Engaged',
  }));
  r.json({
    segment: seg, track, other_sources: [],
    /* Beside the segment, not inside it: the reconciler recorded the journey,
       this endpoint values its distance, and the two must not be confused.
       The detail page prices over the segment's own MONTH while the list
       prices over the reader's window — each names its basis out loud so the
       two can be compared rather than read as a contradiction. */
    value: { forgone_aed: seg.distance_km == null ? null : +(seg.distance_km * UN_RATE).toFixed(2),
      aed_per_km: UN_RATE, km: seg.distance_km,
      basis: `Valued at AED ${UN_RATE.toFixed(2)}/km, the fleet’s average in August 2026: 12,567 `
        + 'bookings carrying both a fare and a distance (161,900 km). An estimate, not a cash cost.' },
    profile: { fixes: track.length, moving_fixes: 10, moving_pct: 71,
      max_speed: 82, median_speed: 44, observed: seg.max_gap_min <= 11 },
    // Deliberately at the same offset, so the clock-skew warning renders.
    nearby_vehicle_trips: [0, 1, 2].map((i) => ({
      platform: ['uber', 'bolt', 'yango'][i], external_id: `nv-${i}`,
      driver_name: drivers[i], driver_ext_id: `drv-${i}`,
      requested_at: new Date(t0 + 240 * 6e4 + i * 6e4).toISOString(),
      ended_at: new Date(t0 + 260 * 6e4).toISOString(),
      status: ['completed', 'finished', 'complete'][i], outcome: 'completed',
      price: 40 + i * 5, distance_km: 12, pickup_addr: 'Dubai Mall', dropoff_addr: 'DXB T3',
      gap_min: 240 + i,
    })),
    nearby_driver_trips: [{
      platform: 'uber', external_id: 'nd-0', plate: plates[3], driver_name: drivers[0],
      requested_at: new Date(t0 + 30 * 6e4).toISOString(), ended_at: new Date(t0 + 55 * 6e4).toISOString(),
      status: 'completed', outcome: 'completed', gap_min: 30,
    }],
    same_day_segments: ALL_SEGS.filter((x) => x.local_day === seg.local_day).slice(0, 4),
    custody: [-1, 0, 1].map((d) => ({
      day: new Date(t0 + d * 864e5).toISOString().slice(0, 10),
      driver_name: drivers[(d + 3) % drivers.length], driver_ext_id: `drv-${d + 3}`,
      platform: 'uber', trips: 6 + d,
    })),
    channels_that_day: [
      { platform: 'uber', rows_that_day: 812 }, { platform: 'bolt', rows_that_day: 64 },
      { platform: 'hotel', rows_that_day: 18 }, { platform: 'fms', rows_that_day: 190 },
    ],
  });
});

/* ── one weekday-hour slot ───────────────────────────────────────────────── */
app.get('/api/slot', (req, r) => {
  const dow = +req.query.dow || 0, hour = +req.query.hour || 0;
  const trips = 30 + ((dow * 7 + hour) % 60);
  const possible = 4;
  const daysSeen = 3;
  r.json({
    slot: { dow, hour },
    headline: {
      trips, days_seen: daysSeen, drivers: 2 + (hour % 5), vehicles: 3 + (hour % 4),
      platforms: 3, avg_km: 14.2, revenue: trips * 38, priced_n: Math.round(trips * 0.4),
      completion_pct: 91.4, possible_days: possible,
      trips_per_occurrence: +(trips / possible).toFixed(1),
      coverage_pct: Math.round((daysSeen / possible) * 100),
      revenue_per_priced_trip: 38,
    },
    drivers: drivers.slice(0, 5).map((n, i) => ({
      driver_ext_id: `drv-${i}`, driver_name: n, trips: Math.max(1, Math.round(trips * (0.45 - i * 0.09))),
      days: 3 - (i % 3), platforms: ['uber', 'bolt'][i % 2], revenue: 400 - i * 60,
      completion_pct: i === 4 ? null : 96 - i * 6,
    })),
    platforms: [
      { platform: 'uber', trips: Math.round(trips * 0.6), revenue: 0, priced_n: 0 },
      { platform: 'bolt', trips: Math.round(trips * 0.25), revenue: 380, priced_n: 9 },
      { platform: 'hotel', trips: Math.round(trips * 0.15), revenue: 720, priced_n: 6 },
    ],
    corridors: ['Dubai International Airport', 'Dubai Marina', 'Business Bay', 'Deira']
      .map((place, i) => ({ place, trips: 12 - i * 3 })),
    occurrences: Array.from({ length: daysSeen }, (_, i) => ({
      day: `2026-08-${String(3 + i * 7).padStart(2, '0')}`, trips: 8 + i * 9, revenue: 300 + i * 90,
    })),
    /* 40 of a slot's 62 drivers were listed with nothing saying so, on a page
       whose subject is how few people cover an hour. */
    /* drivers_total is PEOPLE and matches headline.drivers — the page used to
       print one folded and one raw a few centimetres apart, 110 against 126,
       with the raw one under the word "people". */
    drivers_total: 6, driver_accounts_total: 8, drivers_shown: 6, drivers_truncated: false,
    peers: Array.from({ length: 7 }, (_, d) => ({ dow: d, trips: 20 + ((d * 11 + hour) % 40), days: 4 })),
    settlement: [
      { settlement_class: 'cash', trips: Math.round(trips * 0.5), revenue: 700 },
      { settlement_class: 'card', trips: Math.round(trips * 0.3), revenue: 420 },
      { settlement_class: 'on_account', trips: Math.round(trips * 0.2), revenue: 260 },
    ],
    outcome: [
      { outcome: 'completed', trips: Math.round(trips * 0.9) },
      { outcome: 'not_completed', trips: Math.round(trips * 0.07) },
      { outcome: '(not reported)', trips: Math.round(trips * 0.03) },
    ],
  });
});


/* Cross-platform and platform-reported performance. Both fell through to the
   empty-list catch-all, so the panels that read them rendered their empty state
   and the smoke test never exercised the tables — including the driver links
   that were dead text until the ids were added to the real queries. */
app.get('/api/drivers/cross-platform', (_, r) => r.json({
  platforms: ['uber', 'yango', 'bolt', 'hotel'],
  drivers: drivers.map((name, i) => ({
    person: name.toLowerCase(), driver_name: name, driver_ext_id: `drv-${i}`,
    uber_trips: 40 - i * 3, yango_trips: i % 2 ? 12 - i : 0,
    bolt_trips: i % 3 === 0 ? 9 : 0, hotel_trips: i % 4 === 0 ? 5 : 0,
    fms_trips: 20 + i, booking_trips: 60 - i * 2, telematics_journeys: 20 + i,
    total_trips: 80 - i, platform_count: i % 3 === 0 ? 3 : i % 2 ? 2 : 1,
    accounts: 1 + (i % 2), km: 800 - i * 40, revenue: i % 2 ? 1400 - i * 90 : null,
    priced_trips: i % 2 ? 20 : 0,
    /* What they drove. Somebody working three platforms is usually working
       them from ONE car, and that is the fact this table could not show. */
    plates: [plates[i % plates.length], plates[(i + 2) % plates.length]].slice(0, 1 + (i % 2)),
    plate_n: 1 + (i % 2), main_plate: plates[i % plates.length],
  })),
  multi_platform: 6,
  // Counted over every person in the window, not over the rows returned — the
  // panel prints "N of M work more than one channel" from these two.
  people: 14,
  shown: 10,
  truncated: true,
  note: 'One row per person: platform accounts are folded by name.',
}));

/* {rows, periods, totals, shown, truncated} — a bare array before. The cap
   started to bite the moment the Uber collector was fixed: a weekly period held
   ten drivers because that was all the collector could see, and now holds a
   hundred and fifty, so 300 rows is two periods rather than a year of them. */
app.get('/api/drivers/performance', (_, r) => {
  const rows = drivers.slice(0, 6).map((name, i) => ({
    platform: ['uber', 'bolt', 'yango'][i % 3], driver_name: name, driver_ext_id: `drv-${i}`,
    plate: plates[i], period_start: '2026-08-14', period_end: '2026-08-20',
    trips: 44 - i * 4, hours_online: 52 - i * 3, hours_on_trip: 31 - i * 2,
    acceptance_rate: 0.92 - i * 0.04, cancellation_rate: 0.03 + i * 0.01,
    distance_km: 900 - i * 60, earnings: 2400 - i * 180, cash_earnings: 800 - i * 60,
    rating: +(4.9 - i * 0.08).toFixed(2),
    /* period_days is the window's length and days_used how much of it this row
       still accounts for once a finer overlapping report has taken the rest —
       equal here, because a tidy fixture has no overlaps. counted is the money
       those days carry. See sql/schema_v23.sql. */
    period_days: 7, days_used: 7, counted: 2400 - i * 180,
  }));
  r.json({
    rows, shown: rows.length, truncated: true,
    periods: [
      /* drivers is people paid, driver_accounts the statements filed — a payout
         is filed per ACCOUNT, so both are real and both are named. */
      { platform: 'uber', period_start: '2026-08-14', period_end: '2026-08-20', drivers: 150, driver_accounts: 233, earnings: 31176.79 },
      { platform: 'uber', period_start: '2026-08-07', period_end: '2026-08-13', drivers: 148, driver_accounts: 229, earnings: 29840.12 },
      { platform: 'yango', period_start: '2026-08-14', period_end: '2026-08-20', drivers: 9, driver_accounts: 11, earnings: 1210.4 },
    ],
    totals: { total: 1840, periods: 16, people: 152, payout_days: 112, earnings: 214880.5,
      cash_earnings: 41200.75, platforms: ['uber', 'yango', 'bolt'] },
  });
});


/* ── the fifteen routes that were falling through to the catch-all ────────
   Every one of these was answered with `[]` by the catch-all below, so the
   browser smoke test rendered these pages against nothing and passed. One of
   them — /api/drivers/cross-platform, fixtured above — actually returns an
   object, and the UI called .filter on it: the Drivers page threw in
   production while the smoke run reported 76/76. A fixture that does not exist
   is not a neutral omission; it is a fixture with the wrong shape. */

app.get('/api/trips/list', (req, r) => {
  /* Three channels on purpose: an Uber row with no price, a hotel row with
     one, and a telematics journey that is not a booking — the three shapes
     the page has to render without pretending they are the same. */
  const kind = req.query.kind || 'bookings';
  const limit = Math.min(+req.query.limit || 100, 500);
  const offset = Math.max(0, +req.query.offset || 0);
  const term = String(req.query.q || '').toLowerCase();
  const AREAS = ['Al Garhoud', 'Downtown Dubai', 'Dubai Marina', 'Business Bay', 'Deira'];
  const all = [];
  for (let i = 0; i < 640; i++) {
    const booking = i % 7 !== 6;
    const hotel = booking && i % 11 === 0;
    all.push({
      platform: hotel ? 'hotel' : booking ? 'uber' : 'fms',
      fleet_id: i % 3 ? 'ecosine' : 'egari',
      external_id: `t-${1000 + i}`,
      requested_at: new Date(Date.now() - i * 37 * 60000).toISOString(),
      ended_at: new Date(Date.now() - i * 37 * 60000 + 19 * 60000).toISOString(),
      local_day: dayISO(Math.floor(i / 30)).slice(0, 10),
      /* Three finished bookings name nobody: one hotel ride, two on Uber. */
      driver_name: [22, 40, 80].includes(i) ? null : ['Ahmed Tariq', 'Nora Said', 'Roy Ocdol', 'Khalid Gul'][i % 4],
      driver_ext_id: [22, 40, 80].includes(i) ? null : `drv-${i % 4}`,
      plate: `L${36000 + (i % 9)}`,
      pickup_addr: `Shop ${i} - ${AREAS[i % 5]} - Dubai - UAE`,
      dropoff_addr: `Villa ${i} - ${AREAS[(i + 2) % 5]} - Dubai - UAE`,
      distance_km: Math.round((4 + (i % 23)) * 10) / 10,
      /* No channel sends a ride's duration: null on every production booking. */
      duration_s: null,
      /* The codes the providers send, not the words a page makes of them: the
         mock said "card" and "on_account", which no provider writes, so a page
         printing "braintree" and "driver_did_not_respond" passed on it. */
      status: !booking ? 'completed' : i === 1 ? 'started' : i % 9 === 4 ? (i % 2 ? 'driver_cancelled' : 'rider_cancelled') : 'completed',
      outcome: !booking ? null : i === 1 ? 'other' : i % 9 === 4 ? 'not_completed' : 'completed',
      product: !booking ? null : hotel ? 'pick_and_drop' : 'UberX',
      payment_type: !booking ? null : hotel ? (i % 55 === 0 ? 'foc-complimentary' : 'room-charge') : ['braintree', 'offline', 'cash', 'apple_pay'][i % 4],
      price: hotel ? 60 + (i % 90) : null,
      currency: 'AED',
      has_fare: hotel && i % 55 !== 0,
      is_booking: booking,
      /* Whether the provider's own payments record shows money against this
         trip. A cancellation carrying one WAS billed and must never be
         described as free — see the third bucket below. Every ninth
         cancellation here is the billed shape, so the fixture renders the
         warn line rather than only the happy path. */
      charged_off_trip: booking && i % 9 === 4 && i % 27 === 4,
      /* A fare recovered from the earnings and the service fee rather than
         read off a fare column, because Uber publishes none on a
         cancellation fee. Flagged so no reader mistakes it for a reported
         figure. */
      fare_derived: booking && i % 45 === 13 ? true : undefined,
    });
  }
  let rows = all.filter((x) => (kind === 'telematics' ? !x.is_booking
    : kind === 'all' ? true : x.is_booking));
  if (req.query.outcome) rows = rows.filter((x) => x.outcome === req.query.outcome);
  const unnamed = all.filter((x) => x.is_booking && x.outcome === 'completed' && !x.driver_ext_id && !x.driver_name);
  if (req.query.named === 'none') rows = rows.filter((x) => !x.driver_ext_id && !x.driver_name);
  if (term) {
    rows = rows.filter((x) => [x.plate, x.driver_name, x.pickup_addr, x.dropoff_addr, x.external_id]
      .some((v) => String(v).toLowerCase().includes(term)));
  }
  const page = rows.slice(offset, offset + limit);
  r.json({
    rows: page, total: rows.length, shown: page.length, offset, limit,
    truncated: offset + page.length < rows.length,
    window: { from: dayISO(30).slice(0, 10), to: dayISO(0).slice(0, 10) },
    /* Finished bookings nobody is named on, by channel, with the first page. */
    no_driver: offset ? null : { n: unnamed.length, by_channel: Object.entries(unnamed.reduce((a, x) => ({ ...a, [x.platform]: (a[x.platform] || 0) + 1 }), {})).map(([platform, n]) => ({ platform, n })).sort((a, b) => b.n - a.n) },
    /* The reasons a fare cell is empty, and they are not the same fact: a
       cancellation with no payments record charged nothing; a
       cancellation the provider DID bill for is money we have not recovered
       yet; and a completed ride without one is a week the payments walk has
       not reached, or a ride given away.

       Counted over `rows` — the whole window — and not over `page`. The real
       route had `priced` computed over the page beside a `total` computed over
       the window, and so did this fixture, which is how a fixture stops being
       able to catch anything. */
    completed: rows.filter((r) => r.outcome === 'completed').length,
    unpriced_cancelled: rows.filter((r) => !r.has_fare && r.outcome === 'not_completed'
      && !r.charged_off_trip).length,
    unpriced_but_charged: rows.filter((r) => !r.has_fare && r.outcome === 'not_completed'
      && r.charged_off_trip).length,
    unpriced_completed: rows.filter((r) => !r.has_fare && r.outcome === 'completed').length,
    unpriced_complimentary: rows.filter((r) => !r.has_fare && r.outcome === 'completed'
      && r.payment_type === 'foc-complimentary').length,
    unpriced_open: rows.filter((r) => !r.has_fare && !['completed', 'not_completed'].includes(r.outcome)).length,
    derived_fares: rows.filter((r) => r.fare_derived).length,
    priced: rows.filter((x) => x.has_fare).length,
    /* The totals of the search, as the server sends them since 2026-12-25. */
    revenue: rows.some((x) => x.has_fare) ? +rows.filter((x) => x.has_fare).reduce((s, x) => s + x.price, 0).toFixed(2) : null,
    km: +rows.reduce((s, x) => s + (x.distance_km || 0), 0).toFixed(1),
    km_n: rows.filter((x) => x.distance_km != null).length,
    notes: ['\u2014 means there is no fare. Uber sends its fares hours after the trip, in a separate payments report.',
      'A cancelled booking that has a fare was charged a cancellation fee.',
      'A complimentary ride has no fare, because nobody paid for it.'],
  });
});

app.get('/api/trips/hourly', (_, r) => r.json(
  Array.from({ length: 24 }, (_, h) => ({
    h, trips: Math.round(20 + 60 * Math.exp(-((h - 19) ** 2) / 18) + 25 * Math.exp(-((h - 8) ** 2) / 8)),
  }))));

app.get('/api/trips/heatmap', (_, r) => r.json(
  Array.from({ length: 7 }, (_, dow) => Array.from({ length: 24 }, (_, h) => ({
    dow, h, trips: Math.round(4 + 22 * Math.exp(-((h - 19) ** 2) / 20) * (dow === 5 || dow === 6 ? 1.5 : 1)),
  }))).flat()));

/* {rows, total, shown, truncated} — the busiest 200, which on a larger fleet
   is a slice and used to be presented as the whole of it. */
app.get('/api/vehicles', (_, r) => r.json({ total: 96, shown: plates.length, truncated: true,
  rows: plates.map((p, i) => ({
  plate: p, fleet_id: i % 3 ? 'ecosine' : 'egari',
  // Never summed: an FMS row is the same physical journey a platform reported.
  bookings: 120 - i * 11, telematics_journeys: 140 - i * 9,
  has_distance_n: 100 - i * 9,
  km: 3200 - i * 260, avg_km: +(14 - i * 0.4).toFixed(1),
  revenue: i % 3 === 2 ? null : 4800 - i * 380,
  priced_n: i % 3 === 2 ? 0 : 90 - i * 8,
  drivers: 1 + (i % 3), platforms: 2 + (i % 2),
  // Bookings and telematics journeys are separate counts and `trips` is the
  // booking one — the table's own column. Priced trips are the denominator the
  // fare figures divide by.
  trips: 120 - i * 11, telematics_km: (140 - i * 9) * 11, priced_trips: i % 3 === 2 ? 0 : 90 - i * 8,
  last_trip: new Date(Date.now() - i * 36e5).toISOString(),
  current_driver: drivers[i], current_driver_id: `drv-${i}`, driver_as_of: '2026-08-21',
  last_fix: new Date(Date.now() - i * 9e5).toISOString(), stale: i === 7,
})) }));

app.get('/api/track', (req, r) => {
  const n = 48; let lat = 25.11, lng = 55.2;
  r.json(Array.from({ length: n }, (_, i) => {
    lat += rnd(-0.004, 0.006); lng += rnd(-0.005, 0.006);
    return { captured_at: new Date(Date.now() - (n - i) * 3e5).toISOString(),
      lat: +lat.toFixed(5), lng: +lng.toFixed(5),
      speed: i % 8 < 2 ? 0 : Math.round(rnd(15, 85)),
      seat_occupied: i % 6 === 5 ? null : i % 3 !== 0,
      ignition: i % 8 >= 1, status: i % 3 === 0 ? 'Engaged' : 'Active', source: 'cabman' };
  }));
});

/* Money per day, with the shape the defect lived in.
   ──────────────────────────────────────────────────────────────────────────
   The Finance panel drew `revenue` — sum(trip.price) — under a title about
   money, and on production that was 15% of it: Uber files no per-trip fare and
   is 90% of the bookings, so its money arrives only as a weekly statement.
   A fixture whose fares and money are the same size cannot exercise that, so
   here the fares are a seventh of the money, money_period_days is 7 for most
   days (a weekly statement divided across its days, which the page must say
   out loud), and the two newest days have no money at all — the statement for
   the current week has not landed yet, and a chart must draw that as a hole
   rather than as a day the fleet earned nothing. */
/* Statement periods, undivided — the shape a bank line can be matched against.
   ──────────────────────────────────────────────────────────────────────────
   The fixture's periods are Monday-to-Sunday weeks, and the window deliberately
   cuts the first and last of them: whole=false is the case the page must render
   differently, because a statement sliced by the window edge is exactly what
   made the August reconciliation flip from 2.8% low to 5.8% high depending on
   which dates were asked for. One period is 4 days rather than 7, because they
   are not all weeks and a caller that assumes seven will mis-align. */
app.get('/api/reconcile/periods', (req, r) => {
  const from = String(req.query.from || '').slice(0, 10) || '2026-08-01';
  const to = String(req.query.to || '').slice(0, 10) || '2026-08-31';
  /* trips and distance_km are the PROVIDER's own count of what it paid for.
     They are the test for whether a settlement route is inside the payout: a
     statement that counts fewer trips than the trip export holds is a
     statement that is not paying for the difference. */
  const mk = (ps, pe, days, fleet, net, cash, drivers) => ({
    platform: 'uber', fleet_id: fleet, period_start: ps, period_end: pe,
    period_days: days, drivers, net, cash,
    trips: Math.round(net / 46), distance_km: Math.round(net / 4.8),
    whole: ps >= from && pe <= to,
  });
  const rows = [
    mk('2026-07-27', '2026-08-02', 7, 'ecosine', 53522.95, 15680.12, 148),
    mk('2026-07-27', '2026-08-02', 7, 'egari', 27523.86, 7420.55, 66),
    mk('2026-08-03', '2026-08-09', 7, 'ecosine', 55683.59, 16104.88, 151),
    mk('2026-08-03', '2026-08-09', 7, 'egari', 25022.36, 7011.02, 64),
    mk('2026-08-10', '2026-08-16', 7, 'ecosine', 62539.87, 18220.41, 155),
    mk('2026-08-10', '2026-08-16', 7, 'egari', 25305.28, 7188.19, 65),
    mk('2026-08-17', '2026-08-23', 7, 'ecosine', 68862.45, 19944.30, 158),
    mk('2026-08-17', '2026-08-23', 7, 'egari', 31911.98, 8402.77, 68),
    mk('2026-08-24', '2026-08-27', 4, 'ecosine', 41260.11, 11983.55, 160),
    mk('2026-08-28', '2026-09-03', 7, 'ecosine', 51992.44, 14877.63, 162),
  ].filter((x) => x.period_end >= from && x.period_start <= to)
    .filter((x) => !req.query.fleet || x.fleet_id === req.query.fleet);
  /* The same money at a second grain, which is what production actually sends:
     Uber's supplier surface reports a per-DAY breakdown AND a per-WEEK
     statement over the same drivers and days. A fixture with one grain cannot
     exercise the branch that refuses to add them — and adding them is what
     produced AED 832,911 against a bank month of AED 440,445. */
  const daily = [];
  for (const wk of rows.filter((x) => x.period_days === 7)) {
    for (let i = 0; i < 7; i++) {
      const day = new Date(Date.parse(wk.period_start) + i * 864e5).toISOString().slice(0, 10);
      const dn = +(wk.net / 7 * 1.06).toFixed(2);
      daily.push({ platform: 'uber', fleet_id: wk.fleet_id, period_start: day, period_end: day,
        period_days: 1, drivers: Math.round(wk.drivers * 0.34),
        net: dn, cash: +(wk.cash / 7).toFixed(2),
        trips: Math.round(dn / 46), distance_km: Math.round(dn / 4.8),
        whole: day >= from && day <= to });
    }
  }
  const all = [...rows, ...daily].filter((x) => x.period_end >= from && x.period_start <= to);
  const sum = (k, list) => +list.reduce((a, x) => a + (x[k] || 0), 0).toFixed(2);
  const byGrain = [...new Set(all.map((x) => x.period_days))].sort((a, b) => a - b);
  const finest = byGrain[0];
  const inGrain = all.filter((x) => x.period_days === finest);
  const whole = inGrain.filter((x) => x.whole);
  r.json({ rows: all,
    grains: byGrain.map((g) => ({ period_days: g,
      periods: all.filter((x) => x.period_days === g).length,
      net: sum('net', all.filter((x) => x.period_days === g)) })),
    /* What the RESOLVED table took from each span, which is a different
       question from what the provider filed. The fixture makes the 7-day rows
       contribute a MINORITY of the total — the shape production has, where the
       daily grid wins most driver-days and the week only fills the gaps — so a
       page cannot be built assuming the coarse grain is either everything or
       nothing. */
    current_by_grain: byGrain.map((g) => ({ period_days: g,
      driver_days: all.filter((x) => x.period_days === g).length * 40,
      drivers: g === 1 ? 44 : 136,
      driver_accounts: g === 1 ? 68 : 221,
      earnings: +(sum('net', all.filter((x) => x.period_days === g))
        * (g === 1 ? 1 : 0.25)).toFixed(2) })),
    current_total: +byGrain.reduce((a, g) => a + sum('net',
      all.filter((x) => x.period_days === g)) * (g === 1 ? 1 : 0.25), 0).toFixed(2),
    finest_grain: finest,
    totals: { net: sum('net', inGrain), periods: inGrain.length,
      net_whole_periods: sum('net', whole), whole_periods: whole.length,
      cut_periods: inGrain.length - whole.length,
      all_grains_net: sum('net', all) },
    window: { from, to },
    platform: req.query.platform || null, fleet: req.query.fleet || null,
    note: 'period_earnings is the provider\u2019s own figure for the whole window, taken once '
      + 'per driver and period rather than summed across the days it was spread over. This '
      + 'provider reports the same money at more than one grain, so the totals cover the FINEST '
      + 'grain only \u2014 all_grains_net adds every row and is not a figure any bank statement '
      + 'will match. Rows with whole=false are cut by the window edge.' });
});
app.get('/api/finance/daily', (req, r) => {
  /* Money per day, with the shape BOTH defects lived in.
     ──────────────────────────────────────────────────────────────────────
     The panel drew `revenue` — sum(trip.price) — under a title about money,
     and on production that was 15% of it: Uber files no per-trip fare and is
     90% of the bookings, so its money arrives only as a weekly statement. Then
     the first fix summed driver_day.money and understated by 30%, because
     driver_day is built from the trip table and holds the people who DROVE
     while the statements pay everyone. So the fixture makes fares a small
     fraction of the money, gives the payout half a period_days of 7, and
     returns `accounted` so the page can check that its bars add up to the tile
     above them. The two newest days have no statement yet — the current week's
     has not been filed — and must draw as a hole rather than as a day the
     fleet earned nothing. */
  const rows = [];
  for (let b = 30; b >= 0; b--) {
    const d = dayISO(b).slice(0, 10);
    const bookings = Math.round(60 + Math.sin(b / 3) * 18 + rnd(0, 22));
    const priced = Math.round(bookings * 0.12);
    const fares = Math.round(priced * rnd(58, 88));
    const pending = b <= 1;
    const payout = pending ? null : Math.round(bookings * rnd(52, 74));
    /* THE OPEN STATEMENT WEEK, which the fixture has to hold or the smoke run
       goes green over the path this panel was rebuilt for.
       ──────────────────────────────────────────────────────────────────────
       Uber files weekly; a week still running has no statement yet, and those
       days are answered from their own fares at the fleet's measured
       commission instead (api/statement_fill_sql.js). The last three complete
       days are that week here, so the fixture exercises BOTH bases — filed
       statement on the older days, derived on the newer — and a row that
       carries neither. */
    const derived = b > 1 && b <= 4;
    /* Same magnitude on both bases, deliberately: that is the point of the fix
       being tested. A derived day should land where a filed one would, so a
       fixture that made them differ would let a chart that still drew the
       83% cliff pass. What differs is the BASIS, which the fields below carry
       and the caption reads. */
    const stmt = +(fares * 0.62).toFixed(2);
    rows.push({ d,
      amount: b % 7 === 0 ? +(rnd(-40, 180)).toFixed(2) : null,
      entries: b % 7 === 0 ? 3 + Math.round(rnd(0, 9)) : null,
      revenue: fares, priced_trips: priced, bookings,
      /* Three halves. api/income_sql.js prefers a channel's statement net over
         its payout, so the fleet's largest term is a statement_part now and a
         fixture without one would let a bar with an unnamed segment pass. */
      money: pending ? null : fares + payout + stmt,
      fares_part: pending ? null : fares,
      payout_part: payout,
      statement_part: pending ? null : stmt,
      /* A derived day is a ONE-day measurement, not a seven-day allocation, so
         it must not keep the coarse grain — the caption would call a single
         day's own trips a weekly smear. */
      money_period_days: pending ? null : (derived ? 1 : 7),
      money_derived: !!derived,
      statement_gross: derived ? +(fares * 1.6).toFixed(2) : null,
      money_source: pending ? null : 'mixed',
      payout,
      nothing_recorded: pending });
  }
  const from = String(req.query.from || '').slice(0, 10);
  const to = String(req.query.to || '').slice(0, 10);
  const win = rows.filter((x) => (!from || x.d >= from) && (!to || x.d <= to));
  const sum = (k) => (win.some((x) => x[k] != null)
    ? +win.reduce((a, x) => a + (x[k] == null ? 0 : Number(x[k])), 0).toFixed(2) : null);
  r.json({ rows: win,
    totals: { money: sum('money'), fares: sum('revenue'), payout: sum('payout'),
      money_fares_part: sum('fares_part'), money_payout_part: sum('payout_part'),
      money_statement_part: sum('statement_part'),
      /* How much of that statement part is the open week's derived money. The
         caption subtracts it so the sentence about what Uber "reported earning
         on its own statements" is about statements only. */
      money_derived_part: (() => {
        const d = win.filter((x) => x.money_derived);
        return d.length ? +d.reduce((a, x) => a + Number(x.statement_part || 0), 0).toFixed(2) : null;
      })(),
      bookings: win.reduce((a, x) => a + (x.bookings || 0), 0),
      priced_trips: win.reduce((a, x) => a + (x.priced_trips || 0), 0),
      /* Equal to the sum of the bars, because on production it must be — the
         panel warns when it is not, and a fixture that never satisfies the
         invariant cannot exercise the branch that checks it. */
      accounted: sum('money') },
    money_basis: [{ platform: 'hotel', basis: 'fares', best: sum('fares_part') },
      { platform: 'yango', basis: 'fares', best: 0 },
      { platform: 'uber', basis: 'payout', best: sum('payout_part') }],
    unknown_grain: false,
    /* One sentence per channel whose statement week is still open, worded by
       api/statement_fill_sql.js on the real route so both shells and both
       endpoints say the same thing. Empty on a window that never reaches an
       open period, which is most of them. */
    open_statement: win.some((x) => x.money_derived) ? [{
      platform: 'uber', open_start: win.find((x) => x.money_derived)?.d || null,
      open_end: dayISO(-3).slice(0, 10), rate: 0.7468, days: 56,
      why: `Uber files weekly and the week to ${dayISO(-3).slice(0, 10)} has not closed, so its `
        + 'statement covers only part of what has been earned. These days are instead each '
        + 'day\u2019s own Uber fares less Uber\u2019s commission, measured at 74.7% over the 56 '
        + 'closed statement days before it \u2014 not a forecast: every fare in it is one Uber '
        + 'has already published against a trip that has already run.',
    }] : [],
    money_narrowed_by_platform: !!req.query.platform,
    fares_narrowed_by_platform: !!req.query.platform,
    platform: req.query.platform || null, fleet: req.query.fleet || null });
});
app.get('/api/finance/ledger', (_, r) => r.json([
  { category: 'trip_fare', n: 812, amount: 96540.5, currency: 'AED' },
  { category: 'commission', n: 812, amount: -21238.9, currency: 'AED' },
  { category: 'tip', n: 96, amount: 1840, currency: 'AED' },
  { category: 'cash_collected', n: 402, amount: -38210.25, currency: 'AED' },
  { category: 'promotion', n: 44, amount: 2610, currency: 'AED' },
  { category: 'toll', n: 233, amount: -932, currency: 'AED' },
]));

/* The identity links. The fixture carries the four states the page keeps
   apart — a link no name rule could have made and that the register has since
   promoted into the stored key, one the rule made and nobody has promoted, a
   link the names already cover, and one a person overruled — plus the coverage
   figure that stops the page reading as a clean bill of health. */
const PHONE_LINKS = [
    { alias_ext_id: '76ede4ae-768b-4126-804b-0b5c88043682', alias_platform: 'uber',
      alias_name: 'Muhammad Khalid', canonical_ext_id: '67483c64055e070d79100112',
      canonical_platform: 'hotel', canonical_name: 'MUHAMMAD KHALIFA AFZAL KHALID',
      canonical_key: 'muhammad khalifa afzal khalid', basis: 'shared_phone',
      evidence: 'hotel filed “MUHAMMAD KHALIFA AFZAL KHALID” and uber filed “Muhammad Khalid” '
        + 'against the same phone number, ending 9547 — the names do not fold together, so '
        + 'nothing else could have joined them',
      phone_tail: '9547', first_seen_at: '2026-09-07T09:10:00.000Z',
      last_seen_at: '2026-09-07T09:10:00.000Z', confirmed_at: null, confirmed_by: null,
      promoted: true },
    { alias_ext_id: '6612345', alias_platform: 'bolt', alias_name: 'Zubair Khan Shaukat Ali',
      canonical_ext_id: 'a1b2c3d4-0000-4000-8000-000000000001', canonical_platform: 'uber',
      canonical_name: 'Zubair Khan Ali', canonical_key: 'zubair khan ali',
      basis: 'shared_phone',
      evidence: 'uber filed “Zubair Khan Ali” and bolt filed “Zubair Khan Shaukat Ali” against '
        + 'the same phone number, ending 4471 — the names do not fold together, so nothing else '
        + 'could have joined them',
      phone_tail: '4471', first_seen_at: '2026-09-07T09:10:00.000Z',
      last_seen_at: '2026-09-07T09:10:00.000Z',
      confirmed_at: '2026-09-07T10:00:00.000Z', confirmed_by: 'ops', promoted: true },
    { alias_ext_id: '6698765', alias_platform: 'bolt', alias_name: 'same person',
      canonical_ext_id: 'a1b2c3d4-0000-4000-8000-000000000002', canonical_platform: 'uber',
      canonical_name: 'Same Person', canonical_key: 'same person', basis: 'shared_phone',
      evidence: 'uber filed “Same Person” and bolt filed “same person” against the same phone '
        + 'number, ending 1188 — the names also fold together, so this link changes nothing',
      phone_tail: '1188', first_seen_at: '2026-09-07T09:10:00.000Z',
      last_seen_at: '2026-09-07T09:10:00.000Z', confirmed_at: null, confirmed_by: null,
      promoted: false },
];
app.get('/api/drivers/identity-links', (_, r) => r.json({
  links: mockMerges().map((l) => ({ promoted: false, ...l, in_totals: countsAsOne(l), automatic: isAutomatic(l), why: mergeEvidence(l) })),
  promoted: 2,
  reconcile: mockReckoning(),
  hr_disagrees: HR_CONTRA.filter((c) => SP.find((p) => p.alias_ext_id === c.link.alias_ext_id)?.verdict !== 'different').length,
  rejected: [
    { alias_ext_id: '67483c64055e070d79100114', alias_platform: 'hotel',
      alias_name: 'Sana Ullah Sher Zamin',
      canonical_ext_id: 'b7511fa7-cbdf-4373-8539-c7ae020c31e2', canonical_platform: 'uber',
      canonical_name: 'Sanaullah Sher Zamin', basis: 'shared_phone', rejected_at: null, rejected_by: null,
      why: mergeEvidence({ basis: 'shared_phone', phone_tail: '3311' }),
      evidence: 'uber filed “Sanaullah Sher Zamin” and hotel filed “Sana Ullah Sher Zamin” '
        + 'against the same phone number, ending 3311',
      phone_tail: '3311', rejected_reason: 'two brothers on one handset — settled by a phone call',
      last_seen_at: '2026-09-07T09:10:00.000Z' },
  ],
  coverage: { roster_rows: 289, accounts: 434, with_phone: 268, without_phone: 166 },
  ...MERGE_NOTES,
}));

/* The receipts register. The fixture carries the three cases the page's copy
   turns on, because a mock that only holds the happy row lets a browser smoke
   test pass on a page that cannot draw the others: a weekly filing, a daily
   filing, and a pair where a short filing is superseded by the long one that
   covers it. */
/* The payout register. The figures are the REAL ones measured on production
   2026-09-16 rather than invented, because this fixture is what the browser
   smoke test renders and a made-up shape renders a made-up page: Uber's Monday
   transfer of 103,567.54, the daily balances that chain across that week, and
   Bolt's own dated payouts. Yango appears with no payout and a reason, which is
   the case this page exists to get right. */
/* ONE LIST FOR BOTH ANSWERS (2026-12-25). The register and the comparison used
   to hold different settlements — the 14 Sep payout was in one and not in the
   other — which cannot happen on production, where both read platform_payout. */
const MOCK_SETTLEMENTS = [
  { platform: 'bolt', fleet_id: 'ecosine', paid_on: '2026-09-14', amount: 2490.95, period_start: null, period_end: null,
    /* A Bolt payout read off the balance ledger before getPayouts lists it —
       the 2026-09-21 case. listed_by_provider false is what the page marks
       "not listed yet"; api/payout_routes.js ALL_PAYOUTS is the real shape. */
    source: 'fleetOwnerPortal/getFleetBalanceDetails', payout_ext_id: 'ledger:ecosine:2026-09-14',
    listed_by_provider: false, basis: 'balance-ledger', collected_at: '2026-09-14T06:01:12.000Z' },
  { platform: 'uber', fleet_id: 'ecosine', paid_on: '2026-09-14', amount: 111179.66, period_start: '2026-09-07', period_end: '2026-09-13',
    source: 'REPORT_TYPE_PAYMENTS_ORGANIZATION (one-day window)', payout_ext_id: 'ecosine:2026-09-14' },
  { platform: 'bolt', fleet_id: 'ecosine', paid_on: '2026-09-07', amount: 3184.22, period_start: null, period_end: null,
    source: 'fleetOwnerPortal/getPayouts', payout_ext_id: '2210441' },
  { platform: 'bolt', fleet_id: 'egari', paid_on: '2026-09-07', amount: 1290.15, period_start: null, period_end: null,
    source: 'fleetOwnerPortal/getPayouts', payout_ext_id: '2210442' },
  { platform: 'uber', fleet_id: 'ecosine', paid_on: '2026-09-07', amount: 103567.54, period_start: '2026-08-31', period_end: '2026-09-06',
    source: 'REPORT_TYPE_PAYMENTS_ORGANIZATION (one-day window)', payout_ext_id: 'ecosine:2026-09-07' },
  { platform: 'uber', fleet_id: 'egari', paid_on: '2026-08-31', amount: 288456.78, period_start: '2026-08-24', period_end: '2026-08-30',
    source: 'REPORT_TYPE_PAYMENTS_ORGANIZATION (one-day window)', payout_ext_id: 'egari:2026-08-31' },
].map((p) => ({ currency: 'AED', method: 'bank', listed_by_provider: true, basis: 'register', collected_at: `${p.paid_on}T09:30:00.000Z`, ...p }));
app.get('/api/finance/payouts', (_, r) => {
  /* One statement is loaded, up to 10 September: the bank has three of the
     settlements, one with a fee taken off, and has not shown the others. */
  const payouts = MOCK_SETTLEMENTS.map((p, i) => ({ ...p, bank: p.paid_on > '2026-09-10' ? null : i % 3 === 0 ? { has: false, looked: '2026-09-10' } : { has: true, on: p.paid_on, amount: i % 3 === 1 ? p.amount : Math.round((p.amount - 25) * 100) / 100, account: 'Main account', difference: i % 3 === 1 ? 0 : -25 } }));
  const pairs = [...new Set(payouts.map((p) => `${p.platform}|${p.fleet_id}`))].sort();
  const totals = pairs.map((k) => {
    const mine = payouts.filter((p) => `${p.platform}|${p.fleet_id}` === k); const on = mine.map((p) => p.paid_on).sort();
    const sum = (xs) => Math.round(xs.reduce((a, p) => a + p.amount, 0) * 100) / 100;
    const late = mine.filter((p) => !p.listed_by_provider);
    return { platform: mine[0].platform, fleet_id: mine[0].fleet_id, currency: 'AED', transfers: mine.length, dates: new Set(on).size, total: sum(mine),
      earliest: on[0], latest: on[on.length - 1], unlisted_transfers: late.length, unlisted_total: sum(late) };
  });
  const spanOf = (plat) => totals.filter((t) => t.platform === plat).map(({ platform, fleet_id, earliest, latest, transfers }) => ({ platform, fleet_id, earliest, latest, transfers }));
  const days = [
    { platform: 'uber', fleet_id: 'ecosine', day: '2026-09-11', basis: 'statement', currency: 'AED',
      opening_balance: 64029.2, closing_balance: 82086.09, earnings: 21066.24,
      refunds_expenses: 1291.88, cash_collected: -4135.73, bank_transferred: 0,
      commission: null, tips: 214, taxes: -348.6 },
    { platform: 'uber', fleet_id: 'ecosine', day: '2026-09-07', basis: 'statement', currency: 'AED',
      opening_balance: 103567.54, closing_balance: 14199.06, earnings: 15985.57,
      refunds_expenses: 1030.14, cash_collected: -2816.65, bank_transferred: -103567.54,
      commission: null, tips: 168.5, taxes: -262.9 },
    { platform: 'yango', fleet_id: 'ecosine', day: '2026-09-07', basis: 'ledger', currency: 'AED',
      opening_balance: null, closing_balance: null, earnings: 184.4,
      refunds_expenses: null, cash_collected: 61, bank_transferred: null,
      commission: -49.62, tips: 3.5, taxes: -12 },
  ];
  r.json({
    window: ['2026-08-18', '2026-09-16'],
    /* 'record' | 'window' — see the reconcile fixture below for why the mock
       holds the branch the live page does not take. */
    scope: 'window',
    filters: { platform: null, fleet: null },
    payouts, totals, days, bank_statements: 1,
    coverage: [
      { platform: 'uber', publishes_payouts: true,
        how: 'Uber’s organisation payment statement, asked one day at a time. The transfer '
          + 'column is empty on a day with no transfer, so the date is the provider’s and not ours.',
        cadence: 'On a Monday, for the Monday-to-Sunday week that ended the day before.',
        in_window: totals.filter((t) => t.platform === 'uber'),
        record_span: spanOf('uber'),
        absent: null },
      { platform: 'bolt', publishes_payouts: true,
        how: 'Bolt’s fleet portal lists every payout with the second it completed, so each '
          + 'row is already a date. That list runs days behind the money, so each payout is '
          + 'also read off Bolt’s balance ledger on the day it leaves, and shown from there '
          + '— marked as such — until the list catches up.',
        /* Kept in step with api/payout_routes.js, which now COUNTS the
           Mondays over both books on every request. The literal "175 of 175"
           this fixture used to carry is the stale copy that fix retired, so
           the mock must not print it either. */
        cadence: '3 of 3 on record were on a Monday. That is a count, not a rule Bolt has stated. '
          + 'Bolt does not say which period a payout settles.',
        balance: [
          { fleet_id: 'ecosine', currency: 'AED', current_balance: 1019.4,
            next_payout_on: '2026-09-21', checked_at: '2026-09-16T08:30:00.000Z' },
          { fleet_id: 'egari', currency: 'AED', current_balance: -34.16,
            next_payout_on: '2026-09-21', checked_at: '2026-09-16T08:30:00.000Z' },
        ],
        expected_missing: [
          { fleet_id: 'egari', expected_on: '2026-09-14', checked_at: '2026-09-16T08:30:00.000Z',
            ledger_read: true,
            says: 'Bolt’s balance ledger for egari on Monday 2026-09-14 was read and carries no '
              + 'bank transfer, and Bolt’s payout list does not show one either. Bolt now names its '
              + 'next payout as 2026-09-21, so 2026-09-14 is behind it. Bolt has skipped this fleet '
              + 'on a Monday before; check the bank statement for a Bolt credit.' },
        ],
        in_window: totals.filter((t) => t.platform === 'bolt'),
        record_span: spanOf('bolt'),
        absent: null },
      { platform: 'yango', publishes_payouts: false, how: null, cadence: null,
        in_window: [], record_span: [],
        absent: 'Yango does not publish a payout to the company. Its ledger holds the drivers’ accounts: '
          + 'what it collected and what it charged, which is in the account statement by day.' },
    ],
    note: 'A row here is a transfer that reached the company’s bank on the date beside it, taken '
      + 'from the provider’s own books. It is NOT the same figure as the "bank payout" on Bank '
      + 'reconciliation, which is the sum of what drivers earned over a period — a different '
      + 'event, counted a different way. On the one week where both sides are known, 7–13 Sep '
      + '2026 for Ecosine, ours is AED 110,962.09 and the wire settling it is AED 111,179.66: a '
      + 'difference of AED 217.57, or 0.20%.',
  });
});

/* THE RECONCILE PANEL'S OWN FIXTURE.
   ─────────────────────────────────────────────────────────────────────────
   Without it the catch-all answered, api/public/payouts.js rendered the
   panel's empty state, and every mock render of this page showed "no day here
   that nobody asked about" — which is the one sentence the panel exists to
   avoid printing falsely. test/route_smoke.test.mjs caught it as an unfixtured
   route, which is what that test is for.

   The numbers are the measured ones, so a screenshot of the mock and a
   screenshot of production say the same thing: Ecosine's wire of 111,179.66
   paid Mon 14 Sep settles 7-13 Sep, our own figure for that week is
   110,962.09, and the difference is 217.57 (0.20%). The Bolt row carries a
   NULL comparison with its reason, because a panel that only ever renders the
   happy path is a panel whose absent-with-a-reason branch nobody has seen. */
app.get('/api/finance/payouts/reconcile', (_, r) => {
  r.json({
    window: ['2026-08-18', '2026-09-17'],
    /* 'record' | 'window'. The live page never sends a window (qChan), so the
       real answer is almost always 'record'; the fixture holds 'window' on
       purpose, because the page's other branch — "in this window" — is the one
       no mock would otherwise ever render. */
    scope: 'window',
    filters: { platform: null, fleet: null },
    rows: [
      { platform: 'uber', fleet_id: 'ecosine', paid_on: '2026-09-14',
        wire: 111179.66, period_start: '2026-09-07', period_end: '2026-09-13',
        calculated: 110962.09, delta: 217.57, delta_pct: 0.2, days_with_rows: 7, period_days: 7,
        /* null on the row that WAS compared — a code here would put a compared
           row into the "no comparison is made" band under the table. */
        calculated_absent: null,
        calculated_basis: 'sum of driver_payout_day.earnings for uber/ecosine over 2026-09-07 '
          + 'to 2026-09-13 — 7 of 7 days carrying rows, 7 driver-days. This is the same '
          + 'quantity Bank reconciliation calls "bank payout"; it is what the drivers earned, '
          + 'not a transfer.',
        opening_balance: 111279.92, balance_delta: -100.26,
        checked_at: '2026-09-17T06:40:00.000Z',
        source: 'REPORT_TYPE_PAYMENTS_ORGANIZATION (one-day window)' },
      { platform: 'uber', fleet_id: 'ecosine', paid_on: '2026-09-07',
        wire: 103567.54, period_start: '2026-08-31', period_end: '2026-09-06',
        calculated: null, delta: null, delta_pct: null,
        calculated_absent: 'no_driver_day_rows',
        calculated_basis: 'no driver_payout_day rows are stored for uber/ecosine between '
          + '2026-08-31 and 2026-09-06, so our own figure for the week this transfer settles '
          + 'has not been collected. The transfer is real; the thing to compare it against is '
          + 'missing.',
        opening_balance: 103567.54, balance_delta: 0,
        checked_at: null,
        source: 'REPORT_TYPE_PAYMENTS_ORGANIZATION (one-day window)' },
      /* A SECOND COMPARABLE ROW, AND ITS DIGITS ARE THE POINT.
         ──────────────────────────────────────────────────────────────────
         The row above carries 111,179.66 against 110,962.09 — the measured
         week, which stays exactly as it is. Its sub line fits 390px BY A
         HAIR, because a proportional 1 is narrow: production's
         "wire AED 103,567.54 · ours AED 103,768.44" ran 9px over and the
         ellipsis ate the second figure, the one the row exists to compare the
         first against. The fixture could not reproduce it, so the guard
         against it passed with the fix reverted.

         This row's amounts have no 1s in the leading digits, so it renders at
         production's width and the .wrapsub rule is actually exercised.
         delta is wire - calculated to the fils, like every other row here. */
      { platform: 'uber', fleet_id: 'egari', paid_on: '2026-08-31',
        wire: 288456.78, period_start: '2026-08-24', period_end: '2026-08-30',
        calculated: 288900.33, delta: -443.55, delta_pct: -0.15, days_with_rows: 7, period_days: 7,
        calculated_absent: null,
        calculated_basis: 'sum of driver_payout_day.earnings for uber/egari over 2026-08-24 to '
          + '2026-08-30 — 7 of 7 days carrying rows, 21 driver-days. This is the same quantity '
          + 'Bank reconciliation calls "bank payout"; it is what the drivers earned, not a '
          + 'transfer.',
        opening_balance: 289004.11, balance_delta: -547.33,
        checked_at: null,
        source: 'REPORT_TYPE_PAYMENTS_ORGANIZATION (one-day window)' },
      ...MOCK_SETTLEMENTS.filter((p) => p.platform === 'bolt').map((p) => ({ platform: 'bolt', fleet_id: p.fleet_id, paid_on: p.paid_on,
        wire: p.amount, period_start: null, period_end: null,
        calculated: null, delta: null, delta_pct: null,
        calculated_absent: 'provider_states_no_period',
        calculated_basis: 'bolt does not state which period a transfer settles, so there is no '
          + 'window to sum our own figure over. Nothing is compared here, and that is not a '
          + 'difference of zero.',
        opening_balance: null, balance_delta: null,
        checked_at: null, source: p.source })),
    ],
    /* Month by month (api/payout_routes.js monthlyOf), from the six rows above:
       September is the month in progress — live to the 17th — and carries the
       Bolt transfers and the uncompared 7 Sep wire under not_compared, by kind. */
    months: [
      { month: '2026-09', to_date: true, through: '2026-09-17', transfers: 5, wire: 221712.52,
        wire_by_platform: { uber: 214747.2, bolt: 6965.32 },
        compared: { rows: 1, wire: 111179.66, calculated: 110962.09, delta: 217.57, delta_pct: 0.2,
          unusual: false, unusual_weeks: [] },
        not_compared: { rows: 4, wire: 110532.86, why: {
          no_driver_day_rows: { rows: 1, wire: 103567.54 },
          provider_states_no_period: { rows: 3, wire: 6965.32 } } },
        earned: 248310.45, earned_days: 17, earned_through: '2026-09-17' },
      { month: '2026-08', to_date: false, through: null, transfers: 1, wire: 288456.78,
        wire_by_platform: { uber: 288456.78 },
        compared: { rows: 1, wire: 288456.78, calculated: 288900.33, delta: -443.55, delta_pct: -0.15,
          unusual: false, unusual_weeks: [] },
        not_compared: null, earned: 401220.1, earned_days: 31, earned_through: '2026-08-31' },
    ],
    pending: [
      { platform: 'uber', fleet_id: 'ecosine', settled_through: '2026-09-13', earned: 62345.1,
        days: 4, from: '2026-09-14', through: '2026-09-17' },
    ],
    totals: { wire: 510169.3, wire_comparable: 399636.44, calculated: 399862.42,
      delta: -225.98, rows: 6, comparable_rows: 2,
      basis: 'wire totals every transfer in the window; calculated and delta cover only the '
        + 'rows that name a period AND have driver-day rows stored for it; wire_comparable is '
        + 'the wire over those same rows, and it is the figure to read delta against.' },
    unchecked: [
      { platform: 'uber', fleet_id: 'ecosine', count: 27,
        days: ['2026-09-16', '2026-09-15', '2026-09-13', '2026-09-12', '2026-09-11'],
        /* The count is the whole backlog and the list is the recent slice of
           it. Cut here too, and named — on production, whole-record, this is 90
           of several hundred, and a fixture that never exercises the
           announcement is a fixture that cannot catch it going missing. */
        days_shown: 5,
        empty_shown: 2,
        /* The number is the fixture's own — five listed of twenty-seven — and not
           production's ninety. A fixture that renders a branch by printing a
           figure untrue of itself is the defect this whole panel exists to
           refuse, one layer down. */
        listed_why: 'The counts above are complete. The dates listed are the 5 most recent of '
          + 'each kind — the rest are older and are filled by the same nightly walk, which '
          + 'needs no list from a reader to find them.',
        /* The days Uber has ANSWERED about and holds no statement for — settled,
           never asked again, and still not days with no transfer. Carried in the
           fixture because a panel whose absent-with-a-reason branch nobody has
           rendered is a branch nobody has seen. */
        empty_days: ['2025-11-03', '2025-11-04'],
        empty_count: 2,
        empty_why: 'Uber has been asked about 2 further days in this window and answered that '
          + 'it holds no statement for them — days before this fleet was earning on Uber, or '
          + 'gaps in the provider’s own record. They are settled and are not asked again. They '
          + 'are still days with no statement, so they are still not days with no transfer.',
        why: 'Uber publishes a one-day organisation statement for ecosine and we hold no '
          + 'statement for these 27 days — either nobody asked, or the ask was refused. Either '
          + 'way it is a day with no measurement, and a day with no measurement cannot be '
          + 'reported as a day with no transfer.' },
    ],
    /* The audit band: one window checked, and one transfer where Uber's two
       reports disagree — because a panel that only ever renders agreement is a
       panel whose disagreement branch nobody has seen. */
    audit: {
      windows: [{ platform: 'uber', fleet_id: 'ecosine',
        period_start: '2026-08-18', period_end: '2026-09-17',
        wires_found: 5, wires_new: 1, detail: null,
        audited_at: '2026-09-17T23:40:00.000Z' }],
      audited_days: 31,
      wires_the_audit_added: 1,
      disagreements: [{ platform: 'uber', fleet_id: 'ecosine', paid_on: '2026-08-31',
        register: 77796.52, transaction_report: 77796.02, difference: -0.5 }],
      means: 'Each window here has been read from Uber’s per-transaction payments report, '
        + 'where every row carries its own date — so within these dates no transfer can have '
        + 'been missed, on any weekday.',
    },
    note: 'Each row is one settlement a platform reports, beside Uber’s payout report for the week '
      + 'it settles. No bank statement is read. delta is the settlement MINUS the payout report.',
  });
});

app.get('/api/finance/receipts', (_, r) => {
  /* Every kind the real list holds, under the real feed names (it had two that
     do not exist, 'yango_ledger' and 'ledger_import', and no fare at all). The
     months are folded from the rows, as api/revenue_routes.js folds them. */
  const row = (source, platform, fleet_id, kind, period_start, period_end, amount, o = {}) => {
    const days = Math.round((Date.parse(period_end) - Date.parse(period_start)) / 864e5) + 1;
    const out = { source, platform, fleet_id, kind, period_start, period_end, days, is_daily: days === 1, rows_seen: 1, drivers: 0, categories: 0,
      amount, credits: amount, debits: null, restated: false, superseded: false, superseded_amount: null, first_seen: `${period_end}T21:10:00.000Z`, last_seen: `${period_end}T21:10:00.000Z`,
      month: `${period_end.slice(0, 7)}-01`, straddles_month: period_start.slice(0, 7) !== period_end.slice(0, 7), ...o };
    out.counted_amount = out.superseded ? null : Math.round((amount - (out.superseded_amount || 0)) * 100) / 100;
    if (out.superseded) out.superseded_amount = amount;
    return out;
  };
  const dates = ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06', '2026-09-07'];
  const rows = [
    row('uber_components', 'uber', 'ecosine', 'component', '2026-08-31', '2026-09-06', 61310.4, { rows_seen: 610, drivers: 96, categories: 12, credits: 79210.1, debits: -17899.7 }),
    row('uber_rest_payments', 'uber', 'ecosine', 'component', '2026-08-31', '2026-09-06', 540.2, { rows_seen: 63, drivers: 62, categories: 2, credits: 573.6, debits: -33.4 }),
    row('uber_graphql_breakdown', 'uber', 'ecosine', 'payout', '2026-08-31', '2026-09-06', 17749.24, { rows_seen: 118, drivers: 96, credits: 19249.24, debits: -1500, restated: true,
      first_seen: '2026-09-07T05:02:11.000Z', last_seen: '2026-09-07T05:02:11.000Z' }),
    row('uber_graphql_breakdown', 'uber', 'ecosine', 'payout', '2026-09-02', '2026-09-02', 2410.5, { rows_seen: 41, drivers: 41, restated: true, superseded: true }),
    row('yango_park_ledger', 'yango', 'ecosine', 'ledger', '2026-09-05', '2026-09-05', 1240.75, { rows_seen: 62, drivers: 9, categories: 6, credits: 1503.25, debits: -262.5,
      first_seen: '2026-09-06T02:15:00.000Z', last_seen: '2026-09-06T02:15:00.000Z' }),
    row('statement_import', 'uber', 'ecosine', 'statement', '2026-08-01', '2026-08-31', 41280, { first_seen: '2026-09-01T06:00:00.000Z', last_seen: '2026-09-01T06:00:00.000Z' }),
    ...dates.flatMap((d, i) => [
      row('uber_trips', 'uber', 'ecosine', 'fare', d, d, 5310.25 + i * 41.5, { rows_seen: 118 + i, drivers: 31 }),
      row('uber_trips', 'uber', 'egari', 'fare', d, d, 2204.1 + i * 12.25, { rows_seen: 49 + i, drivers: 12 }),
      row('hotel_trip_report', 'hotel', 'ecosine', 'fare', d, d, 1490 + i * 35, { rows_seen: 14 + i, drivers: 7 }),
    ]),
    row('bolt_order_history', 'bolt', 'egari', 'fare', '2026-09-05', '2026-09-05', 214.5, { rows_seen: 6, drivers: 3 }),
    row('yango_orders', 'yango', 'ecosine', 'fare', '2026-09-05', '2026-09-05', 184, { rows_seen: 4, drivers: 2 }),
  ].sort((x, y) => (x.period_end === y.period_end ? (x.period_start < y.period_start ? 1 : -1) : x.period_end < y.period_end ? 1 : -1));
  const folded = new Map();
  for (const x of rows) {
    const k = `${x.month}|${x.platform}|${x.kind}`;
    const m = folded.get(k) || { month: x.month, platform: x.platform, kind: x.kind, amount: 0, superseded_amount: 0, rows_seen: 0, periods: 0, superseded_periods: 0, straddling: 0,
      covers_from: x.period_start, covers_to: x.period_end };
    m.amount = Math.round((m.amount + (x.counted_amount || 0)) * 100) / 100;
    m.superseded_amount = Math.round((m.superseded_amount + (x.superseded_amount || 0)) * 100) / 100;
    m.rows_seen += x.rows_seen; m.periods += 1; m.superseded_periods += x.superseded ? 1 : 0; m.straddling += x.straddles_month ? 1 : 0;
    if (x.period_start < m.covers_from) m.covers_from = x.period_start;
    if (x.period_end > m.covers_to) m.covers_to = x.period_end;
    folded.set(k, m);
  }
  const months = [...folded.values()].sort((x, y) => (x.month < y.month ? 1 : x.month > y.month ? -1 : Math.abs(y.amount) - Math.abs(x.amount)));
  r.json({
    window: { from: '2026-08-01', to: '2026-09-07' }, rows, months, truncated: false,
    note: 'One row per document a provider filed, at the grain the provider filed it. '
      + 'A weekly statement is one row covering seven days — it is never divided into daily '
      + 'figures here, because nobody measured those. first_seen is the time these rows were '
      + 'last rebuilt, not the time the document reached us: that is not kept.',
    restated_note: 'A provider that re-files an overlapping period sends the same money twice, '
      + 'and the two filings mark each other. One wins by a stated rule: the longest period, '
      + 'and among equal periods the one filed most recently.',
    month_note: 'A period is booked to the month it ENDS in. Five weeks a year straddle a '
      + 'month end; the number of those is given per month.',
  });
});

const UN_VERDICTS = [
  { verdict: 'unauthorized', n: 21, km: 268, minutes: 640, segments: 23 },
  { verdict: 'authorized', n: 190, km: 2480, minutes: 5120, segments: 192 },
  { verdict: 'sensor_suspect', n: 12, km: 40, minutes: 1900, segments: 12 },
  { verdict: 'partial', n: 9, km: 88, minutes: 210, segments: 9 },
  { verdict: 'unverifiable', n: 6, km: 51, minutes: 130, segments: 6 },
  { verdict: 'stationary', n: 31, km: 2, minutes: 900, segments: 33 },
];
/* The rate the real route measures over the window, and the sentence it sends
   with it. Every row carries both, because the route answers with a bare array
   and a figure whose rate is unstated is what this product spent a month
   removing from its money pages. */
const UN_RATE = 4.6;
const UN_BASIS = `Valued at AED ${UN_RATE.toFixed(2)}/km, the fleet’s average over this window: 4,428 `
  + 'bookings carrying both a fare and a distance (60,214 km). An estimate, not a cash cost.';

/* The call list. All FOUR states are present on purpose: a fixture that only
   holds green and red cannot show that the page refuses to judge a row it has
   no evidence for, which is the whole product. See api/online_routes.js. */
app.get('/api/online-time', async (req, r) => {
  /* Who is late against their own start is the real reading over the same made-up
     drivers (mock_late.mjs), so a call pressed here moves its row. */
  const lateDay = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day || '')) ? String(req.query.day) : dubaiDay();
  const { own, of } = await app.get('practice-late')(lateDay);
  if (req.query.only === 'own') return r.json({ day: lateDay, own });
  const start = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(req.query.start || ''));
  const startMin = start ? Number(start[1]) * 60 + Number(start[2]) : null;
  /* The real route tells the two absences apart — nothing asked for, versus
     something asked for that it could not read — and both shells render the
     sentence rather than two zeroes. A fixture that returned neither let the
     smoke run go green over that path. */
  const startWhy = startMin != null ? null
    : (String(req.query.start ?? '').trim() === ''
      ? 'No start time was set, so nobody is marked late or on time.'
      : `"${String(req.query.start).trim().slice(0, 20)}" is not a time this page can read. `
        + 'Give it as HH:MM on a 24-hour clock — 06:00, not 6am — and nobody is judged '
        + 'until it can be.');
  const hhmm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day || ''))
    ? req.query.day : dayISO(0).slice(0, 10);
  const AREAS = ['Deira', 'Business Bay', 'Al Barsha First', 'Dubai Marina', 'Nad Al Sheba'];
  const rows = drivers.map((name, i) => {
    /* The LAST THREE drivers take the three states that must never be
       coloured, one each; everyone before them reports a time. Cycling on
       `i % 5` was the obvious way to write this and it was wrong: the list is
       eight names long, so exactly one index satisfied it and the fixture held
       green, red and ONE grey while the comment above claimed all four. A
       fixture that silently covers less than it says it covers is worse than a
       small one — the smoke run went green over an untested path. Anchoring on
       the end of the list makes the coverage independent of its length. */
    /* Five now, and the fifth is the one this fixture exists to exercise:
       `worked_elsewhere` is somebody with no Uber timeline who was driving a
       hotel job anyway. Its row is built so the first trip lands BEFORE any
       sensible start time, because the whole behaviour being covered is that
       such a person turns green on the strength of a trip rather than a
       timeline. The one after it drives too, and too late to be cleared — the
       other half of the same rule. */
    /* Seven, and the last two are a pair that must be able to coexist. A
       whole-roster sweep runs PER FLEET, so on one day one fleet's people can
       be `absent` — asked, and Uber had nothing — while another fleet's are
       `not_asked`, because no pass reached them. Without an `absent` row here
       the fixture rendered "1 person has not been asked about for this day"
       directly above "a whole-roster pass last covered this day at 09:40",
       which is a shape the real endpoint cannot produce: if a pass covered the
       day for somebody's fleet, they are not in the not-asked state. */
    const GREY = ['already_online', 'awaiting_feed', 'not_asked', 'cannot_earn',
      'worked_elsewhere', 'worked_late', 'absent'];
    const back = drivers.length - 1 - i;
    const raw = back < GREY.length ? GREY[back] : 'reported';
    const basis = raw === 'worked_late' ? 'worked_elsewhere' : raw;
    const min = basis === 'reported' ? 300 + ((i * 37) % 260) : null;
    const trips = ['not_asked', 'absent'].includes(basis) ? 0 : 4 + (i % 14);
    /* Every channel, which is what the page now reads. `not_asked` is the one
       state that means no booking anywhere — that is what makes it not_asked. */
    /* THE FIXTURE MUST OBEY THE ENDPOINT'S OWN INVARIANTS, and two of these
       were found by rendering it rather than by reading it.

       `cannot_earn` gets NO trips. The real route checks "did they drive
       anywhere" BEFORE it checks the Uber standing, precisely so that a driver
       Uber has waitlisted while the hotel channel keeps giving them work is
       never told they cannot take work — so a cannot_earn row carrying six
       hotel trips is a shape the endpoint cannot produce, and the mock was
       rendering exactly the sentence the change exists to delete.

       And the early one is 05:10, not 06:19: the page's own default start is
       06:00, so a 06:19 trip clears nobody and the green "driving by" chip —
       the single most important thing this fixture covers — never appeared on
       screen at all. */
    const workedMin = ['not_asked', 'cannot_earn', 'absent'].includes(basis) ? null
      : raw === 'worked_late' ? 730                       // 12:10 — drove, too late to clear
        : raw === 'worked_elsewhere' ? 310                // 05:10 — drove, before the start
          : (min ?? 330) + 40;
    const workedPlats = raw === 'worked_elsewhere' || raw === 'worked_late'
      ? ['hotel'] : (i % 3 === 1 ? ['hotel', 'uber'] : ['uber']);
    const late = startMin == null ? null
      : min != null ? min > startMin
        : (workedMin != null && workedMin <= startMin ? false : null);
    return {
      person_key: `pk-${i}`, name, driver_ext_id: `drv-${i}`, uber_ids: [`drv-${i}`],
      can_earn: true,
      online_at: min == null ? null : `${day}T${hhmm(min)}:00+04:00`,
      online_minute: min, online_local: min == null ? null : hhmm(min),
      online_basis: basis,
      online_why: basis === 'reported' ? 'Uber recorded the driver coming online at this time.'
        : basis === 'already_online'
          ? 'The driver was already online when the day began — the shift started before midnight, '
            + 'so this day has no start time of its own.'
          : basis === 'awaiting_feed'
            ? 'This driver took a booking, and Uber\u2019s record of when they came online has not '
              + 'arrived yet. Bookings arrive every half hour and that record every three hours, so '
              + 'the two run on different clocks. It fills in by itself; it is not evidence about the driver.'
            : basis === 'cannot_earn'
              ? 'Uber turned this application down. This account is not coming online, now or '
                + 'later, and it should not be on a call list at all.'
              : basis === 'absent'
                ? 'Uber was asked about every driver on the books for this day (the full check of '
                  + '27 Aug covered it) and has no online time for this driver. They did not come online.'
                : basis === 'worked_elsewhere'
                ? 'Uber has no online time for this driver on this day, and none is expected: they worked '
                  + 'Hotel, and that channel never says when somebody comes '
                  + `online. The first of their ${trips} bookings was at ${hhmm(workedMin)}, so they `
                  + 'were online at or before then — a trip cannot be given to a driver who is not.'
                  + (raw === 'worked_late'
                    ? ' That is after the start you set, which does not make them late: a driver '
                      + 'online from first thing who is offered nothing until midday has the same '
                      + 'first booking as one who started at midday. They are not judged either way.'
                    : '')
                : 'Uber was never asked about this driver for this day, so there is no evidence either way. '
              + 'Every driver is checked every three hours for the last two days and once a week for the '
              + 'last thirty, so a recent day fills in by itself.',
      first_trip_at: trips ? `${day}T${hhmm((min ?? 330) + 40)}:00+04:00` : null,
      first_trip_local: trips ? hhmm((min ?? 330) + 40) : null,
      trips,
      worked_first_at: workedMin == null ? null : `${day}T${hhmm(workedMin)}:00+04:00`,
      worked_first_local: workedMin == null ? null : hhmm(workedMin),
      worked_first_platform: workedMin == null ? null : workedPlats[0],
      worked_platforms: workedMin == null ? [] : workedPlats,
      worked_trips: workedMin == null ? 0 : trips,
      judged_by: startMin == null ? null
        : min != null ? 'online'
          : (workedMin != null && workedMin <= startMin ? 'first_trip' : null),
      plate: plates[i % plates.length],
      plate_basis: basis === 'not_asked'
        ? 'the car Uber lists for this driver — not a car anybody saw them in on this day' : 'held that day',
      phone: i % 11 === 7 ? null : `+9715${String(1000000 + i * 7919).slice(0, 7)}`,
      portals: i % 3 === 0 ? ['uber'] : i % 3 === 1 ? ['hotel', 'uber'] : ['bolt', 'uber', 'yango'],
      ...of([`drv-${i}`]),
      where: basis === 'reported' && i % 9 !== 8
        ? { area: AREAS[i % AREAS.length], votes: 40 + (i % 400), seen: 60 + (i % 400),
          lat: 25.1, lng: 55.2, within_min: i % 20 }
        : null,
      where_why: basis === 'reported' && i % 9 !== 8
        ? `nearest fix ${i % 20} min from the moment they came online`
        : 'no position was recorded for this car within half an hour of the moment they came online',
      late, minutes_late: late == null ? null : min - startMin,
    };
  });
  const n = (f) => rows.filter(f).length;
  r.json({
    day, expected_start: startMin == null ? null : hhmm(startMin), start_why: startWhy, rows, own,
    totals: {
      people: rows.length,
      reported: n((x) => x.online_basis === 'reported'),
      already_online: n((x) => x.online_basis === 'already_online'),
      awaiting_feed: n((x) => x.online_basis === 'awaiting_feed'),
      not_asked: n((x) => x.online_basis === 'not_asked'),
      cannot_earn: n((x) => x.online_basis === 'cannot_earn'),
      absent: n((x) => x.online_basis === 'absent'),
      worked_elsewhere: n((x) => x.online_basis === 'worked_elsewhere'),
      drove: n((x) => x.trips > 0),
      worked: n((x) => x.worked_trips > 0),
      ...(startMin == null ? {} : {
        late: n((x) => x.late === true), on_time: n((x) => x.late === false),
        on_time_by_trip: n((x) => x.late === false && x.judged_by === 'first_trip'),
        unjudged: n((x) => x.late == null),
        unjudged_but_worked: n((x) => x.late == null && x.worked_trips > 0),
        unjudged_by_basis: Object.fromEntries(
          ['already_online', 'awaiting_feed', 'not_asked', 'cannot_earn', 'absent',
            'worked_elsewhere']
            .map((b) => [b, n((x) => x.late == null && x.online_basis === b)])),
      }),
    },
    feed: {
      /* An INSTANT, because that is what collection_run.finished_at is and
         what the real route sends. dayISO(0) is a bare YYYY-MM-DD, which the
         page's Dubai time formatter reads as midnight UTC and prints as
         "04:00" — a plausible-looking clock time that is not a measurement of
         anything. A fixture whose shape differs from the endpoint's is a
         fixture that green-lights a rendering bug. */
      last_run_at: new Date(Date.now() - 95 * 6e4).toISOString(),
      note: 'Uber\u2019s record of who came online is read every three hours, for every driver on the '
        + 'books and not only those who took a booking. A driver it has not reached for this day '
        + 'reads \u201cnot checked yet\u201d.',
      roster_swept_at: new Date(Date.now() - 5 * 36e5).toISOString(),
    },
  });
});

app.get('/api/unauthorized/summary', (_, r) => {
  const by = Object.fromEntries(UN_VERDICTS.map((v) => [v.verdict, v.n]));
  r.json({
  // Partial on purpose: the real fleet has three days of sensor data in a
  // thirty-day window, and the banner that says so must be exercised. Per
  // provider too, with FMS live absent so its reason renders.
  coverage: { days_with_data: 3, days_in_window: 30, complete: false,
    by_source: {
      cabman: { label: 'CABMAN DT', days_with_data: 3, first_day: '2026-08-03', last_day: '2026-08-05', plates: 9 },
      fms_live: { label: 'FMS live seat count', days_with_data: 0, first_day: null, last_day: null, plates: 0,
        absent: 'FMS’s live seat count has been collected only since 2026-09-23, after this window.' },
      fms_trip: { label: 'FMS trip seat count', days_with_data: 2, first_day: '2026-08-04', last_day: '2026-08-05', plates: 6 },
    } },
    by_source: {
      cabman: { label: 'CABMAN DT', segments: 180, unauthorized: 14, unauth_km: 170, authorized: 120,
        needs_a_human: 4, days_with_data: 3, first_day: '2026-08-03', last_day: '2026-08-05', plates: 9 },
      fms_live: { label: 'FMS live seat count', segments: 0, unauthorized: null, unauth_km: null,
        authorized: null, needs_a_human: null, days_with_data: null,
        absent: 'FMS’s live seat count has been collected only since 2026-09-23, after this window.' },
      fms_trip: { label: 'FMS trip seat count', segments: 95, unauthorized: 9, unauth_km: 112, authorized: 72,
        needs_a_human: 2, days_with_data: 2, first_day: '2026-08-04', last_day: '2026-08-05', plates: 6 },
    },
    dedupe_rule: MOCK_DEDUPE_RULE,
    byVerdict: UN_VERDICTS,
    totals: {
      unauthorized: by.unauthorized, authorized: by.authorized,
      unverifiable: by.unverifiable, pending: 0, partial: by.partial,
      sensor_suspect: by.sensor_suspect, stationary: by.stationary,
      segments: UN_VERDICTS.reduce((a, v) => a + v.n, 0), needs_a_human: 6,
      unauth_km: 268, low_confidence: 6,
    },
    /* The same kilometres in the unit an operator escalates on, with the rate
       stated beside them. 268 km x AED 4.60. */
    value: { forgone_aed: +(268 * UN_RATE).toFixed(2), aed_per_km: UN_RATE, km: 268,
      basis: UN_BASIS },
    /* Why a journey could not be judged, as the matcher wrote it, a ride once. */
    not_judged: [
      { reason: 'the journey runs past the edge of available telemetry, so its true extent is unknown', n: 5 },
      { reason: 'no bookings collected from bolt in this window, so a booking there cannot be ruled out', n: 1 },
    ],
  });
});

app.get('/api/unauthorized/list', (req, r) => {
  const want = req.query.verdict && req.query.verdict !== 'all' ? req.query.verdict : null;
  r.json(ALL_SEGS.filter((x) => !want || x.verdict === want).slice(0, 40).map((x) => ({
    ...x,
    forgone_aed: x.distance_km == null ? null : +(x.distance_km * UN_RATE).toFixed(2),
    aed_per_km: UN_RATE,
    rate_basis: UN_BASIS,
  })));
});

/* ── who the evidence names, and why it is only ever an inference ─────────
   THE DEFECT THIS FIXTURE ANSWERS. Neither /api/unauthorized/attributed nor
   /api/driver/unauthorized had one, so both fell through to the catch-all at
   the bottom of this file, which answers a bare `[]` where both routes answer
   an OBJECT. `[]` is truthy, so every guard on both pages passed and the page
   read `att.distribution` off an array: #segments rendered the headline "No
   unexplained journey in this window to attribute" with the sub-line "Nothing
   the seat sensor recorded in this window went unexplained", four screen
   inches above its own tiles reading UNEXPLAINED 13 and a 13-row table of
   off-book journeys — and the browser smoke run passed on all of it. Anyone
   driving the mock, which is every rendering pass and every theme audit, saw a
   fleet given a clean bill of health above a list of off-book journeys.

   The pages now validate the body, so a wrong shape degrades honestly; this
   fixture is the other half, and it seeds AT LEAST ONE ROW PER RUNG so the
   ambiguous and unknown branches are exercised rather than only the happy one.

   The tier is assigned by index rather than measured, because a mock is a
   SHAPE and not a second implementation of the ladder — but the tier, the
   candidate list, the candidate count and the evidence sentence are kept
   CONSISTENT with each other, since a fixture whose row says `ambiguous` and
   carries one candidate would green-light exactly the rendering bug the pages
   were fixed for. */
const AT_TIERS = ['bracketed', 'last_trip', 'sole_custodian', 'ambiguous', 'unknown'];
const AT_MEANS = {
  bracketed: 'Named by time. The same person’s Uber trip on this car ended shortly before '
    + 'this journey began and their next began shortly after it ended, with no other driver’s '
    + 'booking on the car in between. The strongest claim this product makes about an '
    + 'unexplained journey — and still an inference, not a trip record.',
  last_trip: 'The operator’s rule: usually one person drives a car, so whoever did the last '
    + 'Uber trip on it is the one responsible. It is an inference from the car’s Uber record, '
    + 'NOT a record of this journey — nothing places anyone behind the wheel while it was '
    + 'happening.',
  sole_custodian: 'One custodian. Exactly one person holds this car on this Dubai day across '
    + 'every channel, so there is nobody else it could have been — but this is custody, not '
    + 'driving: no booking places anyone behind the wheel during the journey itself.',
  ambiguous: 'More than one candidate, and nothing separates them. Every person the evidence '
    + 'reaches is listed, equally weighted and in name order. No choice is made and none should '
    + 'be read into the ordering.',
  unknown: 'Nobody. No booking on any channel names a driver for this car on this day, so there '
    + 'is no candidate to offer. The car’s usual driver is NOT shown here: naming them would '
    + 'be invention.',
};
const AT_CONTRACT = 'Every name on these rows is an INFERENCE, never a trip record: an '
  + 'unexplained journey is by definition one that no booking explains, so no booking names its '
  + 'driver. attribution_tier says which rule named this person and attribution_evidence states '
  + 'the measurement that rule ran, so it can be checked against the car’s own trip list. '
  + 'Where the evidence cannot single out one person the tier is `ambiguous` and EVERY candidate '
  + 'is listed, equally weighted; where there is no custody record at all the tier is `unknown` '
  + 'and no name is offered. The car’s usual driver is never used as a fallback.';
const AT_PERSON = (i) => ({ name: drivers[i % drivers.length], id: `drv-${i % drivers.length}`,
  key: `drv-${i % drivers.length}` });
const attributed = (x, i) => {
  const tier = AT_TIERS[i % AT_TIERS.length];
  const cands = tier === 'unknown' ? []
    : tier === 'ambiguous' ? [AT_PERSON(i), AT_PERSON(i + 1)]
      : [AT_PERSON(i)];
  const before = 20 + (i % 90), after = 15 + (i % 120);
  const day = x.local_day;
  const evidence = tier === 'bracketed'
    ? `Named by time: ${cands[0].name}. Their Uber trip on ${x.plate} ended ${before} minutes `
      + `before this journey started, and their next Uber trip on the same car began ${after} `
      + 'minutes after it ended. No other driver has a booking of ANY kind on this car between '
      + 'those two — the exclusion is checked across every channel collected. Uber only on '
      + 'the two bracket sides, both gaps within 240 minutes.'
    : tier === 'last_trip'
      ? `The last Uber trip on ${x.plate} before this journey was ${cands[0].name}’s, ending `
        + `${before} minutes earlier. That is the operator’s rule: usually one person drives `
        + 'a car, so whoever did the last Uber trip on it is the one responsible. It is an '
        + 'inference from this car’s Uber record and NOT a record of this journey.'
      : tier === 'sole_custodian'
        ? `Not named by time. The nearest Uber trip on ${x.plate} ended ${before} minutes before `
          + 'this journey started, and no completed Uber trip on this car begins within 240 '
          + `minutes after it ended. ${cands[0].name} is the only person the trip record shows `
          + `holding this car on ${day}, so there is nobody else it could have been — but `
          + 'this is custody, not driving.'
        : tier === 'ambiguous'
          ? `2 people held ${x.plate} on ${day} — ${cands.map((c) => c.name).sort().join(', ')} `
            + '— and the evidence cannot separate them. Uber trips on this car sit on both '
            + `sides of this journey — the nearest ends ${before} minutes before it started, `
            + `the nearest begins ${after} minutes after it ended — but they belong to `
            + 'DIFFERENT people, so nothing brackets it. Every candidate is listed; none is chosen.'
          : `Nobody can be named. No booking on any channel names a driver for ${x.plate} on `
            + `${day}. The car has a seat sensor and a GPS trace and no booking identity `
            + 'whatsoever; the car’s usual driver is deliberately NOT shown, because naming '
            + 'them would be invention.';
  return {
    ...x,
    attribution_tier: tier,
    attribution_candidates: cands,
    attribution_candidate_count: cands.length,
    attribution_candidate_keys: cands.map((c) => c.key),
    attribution_evidence: evidence,
    attribution_responsible: cands.length === 1 ? cands[0].name : null,
    attribution_last_trip_gap_min: tier === 'last_trip' ? before : null,
    attribution_last_uber_driver: null,
    unnamed_custodian_count: 0,
    clock_skew_basis: null,
    bracket_before_min: tier === 'bracketed' ? before : null,
    bracket_after_min: tier === 'bracketed' ? after : null,
    custodian_count: tier === 'ambiguous' ? 2 : tier === 'unknown' ? 0 : 1,
    clock_skew_min: null,
    candidate_statuses: cands.map((c) => ({ ...c, status: null, since: null })),
    /* Populated on most rows, exactly as production is on 106 of 120 — and the
       pages must NOT print its driver name beside a candidate list. */
    nearest_booking: i % 8 === 3 ? null : {
      platform: 'uber', external_id: `n-${i}`, name: drivers[(i + 2) % drivers.length],
      id: `drv-${(i + 2) % drivers.length}`, key: `drv-${(i + 2) % drivers.length}`,
      requested_at: x.started_at, ended_at: x.ended_at, gap_min: 20 + (i % 200),
      means: 'Context, not a candidate. The nearest booking the reconciler could find is a uber '
        + `trip ${20 + (i % 200)} minutes from this window, and it did NOT explain the journey `
        + '— that is why the verdict stands. A booking that far from the window describes '
        + 'the car’s movements rather than who was in the car, so this name is deliberately '
        + 'absent from the candidate list above.',
    },
    status_note: 'Uber’s own driver-status feed holds nothing yet, so nothing here either '
      + 'confirms or contradicts the name above.',
    forgone_aed: x.distance_km == null ? null : +(x.distance_km * UN_RATE).toFixed(2),
    aed_per_km: UN_RATE,
    rate_basis: UN_BASIS,
  };
};
const AT_ROWS = ALL_SEGS.filter((x) => x.verdict === 'unauthorized').map(attributed);
const AT_COVERAGE = {
  days_with_data: 3, days_in_window: 30, first_day: '2026-08-03', last_day: '2026-08-05',
  plates_with_sensor: plates.length, plates_held: null, scope: 'every car in the fleet',
  complete: false,
  by_source: {
    cabman: { label: 'CABMAN DT', days_with_data: 3, first_day: '2026-08-03', last_day: '2026-08-05', plates: 9 },
    fms_live: { label: 'FMS live seat count', days_with_data: 0, first_day: null, last_day: null, plates: 0,
      absent: 'FMS’s live seat count has been collected only since 2026-09-23, after this window.' },
    fms_trip: { label: 'FMS trip seat count', days_with_data: 2, first_day: '2026-08-04', last_day: '2026-08-05', plates: 6 },
  },
  note: 'Seat-occupancy evidence covers 3 of the 30 days in this window (2026-08-03 to '
    + '2026-08-05), across every car in the fleet: CABMAN DT 3 days, FMS live seat count 0 days, '
    + 'FMS trip seat count 2 days. The other 27 days are not quiet days — they are days no '
    + 'provider watched: CABMAN DT’s pad and FMS’s live seat count are polls with no history '
    + 'behind them, and FMS journeys are judged only over windows the reconciler has run. Read '
    + 'every count here as a count over the days that were watched.',
};
const AT_BRACKET = {
  cap_min: 240, platforms: ['uber'],
  rule: 'The same person’s booking on the same car ends at most 240 minutes before the '
    + 'journey starts and their next begins at most 240 minutes after it ends, with no other '
    + 'driver’s booking on that car in between. Both gaps are stated on the row rather than '
    + 'summarised, because "bracketed" is not checkable and "their trip ended 34 minutes before '
    + 'and the next began 19 minutes after" is.',
};
const AT_LAST_TRIP = {
  cap_min: 31631, fresh_band_min: 1494, platforms: ['uber'],
  rule: 'The operator’s rule, in their words: "usually one person drives per car. so we will '
    + 'take the last trip custodian for that specific vehicle. whoever did the last trip on uber '
    + 'is the one responsible."',
  cap_basis: 'The trip may be at most 31631 minutes (21.97 days) old. That is the 99.9th '
    + 'percentile of this fleet’s own gap between consecutive Uber trips, measured over '
    + '21,942 consecutive trip pairs on the 20 flagged plates.',
  band_basis: 'At or under 1494 minutes (p98 of the same gap) the car was in continuous normal '
    + 'Uber service across the journey and the sentence leads with the name; above it the '
    + 'sentence leads with the age of the trip. Both bands name the person.',
  not_a_hit_rate: 'The rule agrees with the independent day-custody source on 70 of the 70 '
    + 'journeys under the cap where day-custody names anyone. That is CONSISTENCY between two '
    + 'inferences drawn from the same trip table, never accuracy: an unexplained journey has no '
    + 'ground truth. It is also thin at the far end — the 7-to-21-day bucket is 9 samples.',
};
const AT_STATUS_FEED = {
  history_from: null,
  role: 'CORROBORATION, never attribution. Uber’s status feed is per driver and carries no '
    + 'plate, it is append-only from the day the collector started writing it with no backfill, '
    + 'and on the segments it can see every candidate was offline for the whole window — '
    + 'which is what an unexplained journey is, by construction. It promotes nobody to a tier '
    + 'and names nobody the ladder did not already name.',
};

app.get('/api/unauthorized/attributed', (req, r) => {
  const tier = AT_TIERS.includes(String(req.query.tier)) ? String(req.query.tier) : null;
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const all = AT_ROWS.filter((x) => (!tier || x.attribution_tier === tier) && (req.query.once !== '1' || x.counts_once));
  const rows = all.slice(offset, offset + limit);
  /* The distribution is over the WINDOW, never over the current filter — a
     tier count that changes when you pick a tier tells a reader nothing about
     what else is there, and the page's headline band reads it. */
  const once = AT_ROWS.filter((x) => x.counts_once);
  const count = (k) => once.filter((x) => x.attribution_tier === k).length;
  const km = (k) => +once.filter((x) => x.attribution_tier === k)
    .reduce((a, x) => a + (x.distance_km || 0), 0).toFixed(1);
  const kmAll = +once.reduce((a, x) => a + (x.distance_km || 0), 0).toFixed(1);
  r.json({
    rows, total: all.length, shown: rows.length, offset, limit,
    rides: all.filter((x) => x.counts_once).length,
    by_source: Object.fromEntries(['cabman', 'fms_live', 'fms_trip']
      .map((k) => [k, all.filter((x) => x.source === k).length])),
    dedupe_rule: MOCK_DEDUPE_RULE,
    truncated: offset + rows.length < all.length,
    filter: { verdict: 'unauthorized', tier, fleet: null, verdict_rejected: null },
    distribution: {
      bracketed: count('bracketed'), last_trip: count('last_trip'),
      sole_custodian: count('sole_custodian'), ambiguous: count('ambiguous'),
      unknown: count('unknown'), segments: once.length,
      by_tier: AT_TIERS.map((k) => ({ key: k, n: count(k), km: km(k), forgone_aed: +(km(k) * UN_RATE).toFixed(2) })),
    },
    tier_means: AT_MEANS,
    bracket: AT_BRACKET,
    last_trip: AT_LAST_TRIP,
    status_feed: AT_STATUS_FEED,
    coverage: AT_COVERAGE,
    value: { aed_per_km: UN_RATE, basis: UN_BASIS, km: kmAll, forgone_aed: +(kmAll * UN_RATE).toFixed(2) },
    note: AT_CONTRACT,
  });
});

app.get('/api/driver/unauthorized', (req, r) => {
  /* One person's slice of the same rows. Every rung is present here too: the
     tab's two panels split on whether the row names ONE person or several, and
     a fixture that carried only the first would never render the second. */
  const mine = AT_ROWS.filter((x, i) => i % 3 === 0 || x.attribution_tier === 'ambiguous');
  const att = mine.filter((x) => x.attribution_tier !== 'ambiguous'
    && x.attribution_tier !== 'unknown');
  const cand = mine.filter((x) => x.attribution_tier === 'ambiguous');
  const n = (k) => att.filter((x) => x.attribution_tier === k).length;
  r.json({
    driver: { id: req.query.id || 'drv-0', name: drivers[0], ids: ['drv-0'], platforms: ['uber'] },
    attributed: {
      rows: att, total: att.length, shown: att.length,
      by_tier: { bracketed: n('bracketed'), last_trip: n('last_trip'),
        sole_custodian: n('sole_custodian') },
      by_source: Object.fromEntries(['cabman', 'fms_live', 'fms_trip']
        .map((k) => [k, att.filter((x) => x.source === k).length])),
      heading: 'Unexplained journeys this person is named beside',
      means: 'One of three things: their own Uber trips on that car bracket the journey in time; '
        + 'theirs was the last Uber trip on that car before the journey started, which is the '
        + 'operator’s rule for who is responsible; or they are the only person the trip '
        + 'record shows holding the car that day. All three are inferences from the booking '
        + 'record, not trip records of the journey itself, and none of them says this person '
        + 'drove.',
    },
    also_a_candidate: {
      /* a ride once, as the server counts it (counts_once) */
      rows: cand, total: cand.filter((x) => x.counts_once).length, shown: cand.length,
      by_source: Object.fromEntries(['cabman', 'fms_live', 'fms_trip']
        .map((k) => [k, cand.filter((x) => x.source === k).length])),
      heading: 'Cars this person held on a day an unexplained journey happened',
      means: cand.length
        ? 'These journeys have more than one candidate and nothing separates them. This person '
          + 'is one of the people who held the car that day; so is somebody else. No claim is '
          + 'made about who was driving, and this list must never be counted together with the '
          + 'one above.'
        : 'None in this window.',
    },
    truncated: false,
    total_basis: 'Both totals are counted over the whole window, and every ride behind them is in '
      + 'the tables below. The totals count a ride once; the tables list every provider’s '
      + 'segment, so a ride two providers saw is two rows, each naming its provider.',
    dedupe_rule: MOCK_DEDUPE_RULE,
    coverage: { ...AT_COVERAGE, plates_held: 3, plates_with_sensor: 2,
      scope: 'the 3 cars this person held in these dates',
      note: 'Seat-occupancy evidence covers 3 of the 30 days in this window (2026-08-03 to '
        + '2026-08-05), across the 3 cars this person held: CABMAN DT 3 days, FMS live seat '
        + 'count 0 days, FMS trip seat count 2 days. The other 27 days are not quiet days — they '
        + 'are days no provider watched: CABMAN DT’s pad and FMS’s live seat count are polls with '
        + 'no history behind them, and FMS journeys are judged only over windows the reconciler '
        + 'has run. Read every count here as a count over the days that were watched.' },
    value: { aed_per_km: UN_RATE, basis: UN_BASIS },
    tier_means: AT_MEANS,
    bracket: { cap_min: 240, platforms: ['uber'] },
    last_trip: { cap_min: 31631, fresh_band_min: 1494, platforms: ['uber'] },
    status_feed: { history_from: null },
    note: AT_CONTRACT,
  });
});

/* {rows, total, segments, shown, truncated} — the "Vehicles involved" tile
   reads `total`, not the length of the list, which is the worst hundred. */
app.get('/api/unauthorized/by-vehicle', (_, r) => r.json({
  /* cars that had one, and only those (the server's HAVING): the same 21 rides
     the summary counts. It said 23 cars above a page of 21 journeys. */
  total: 6, segments: 21, shown: 6, truncated: false,
  by_source: {
    cabman: { label: 'CABMAN DT', segments: 180, unauthorized: 38, unauth_km: 410 },
    fms_live: { label: 'FMS live seat count', segments: 0, unauthorized: null, unauth_km: null,
      absent: 'FMS’s live seat count has been collected only since 2026-09-23, after this window.' },
    fms_trip: { label: 'FMS trip seat count', segments: 95, unauthorized: 25, unauth_km: 260 },
  },
  dedupe_rule: MOCK_DEDUPE_RULE,
  rows: plates.slice(0, 6).map((p, i) => ({
    plate: p, unauthorized: Math.max(0, 6 - i), authorized: 20 + i,
    sensor_suspect: i % 3, unauth_km: Math.max(0, 70 - i * 11),
    unauthorized_by_source: { cabman: i % 3 ? Math.max(0, 6 - i) : 0, fms_live: 0,
      fms_trip: i % 3 ? 0 : Math.max(0, 6 - i) },
    /* The accused names, folded to one per PERSON, with the pairs form beside
       the string so every name on an accusation is openable — the same shape
       every other custody surface returns. */
    drivers: i % 5 === 4 ? null : drivers[i],
    driver_refs: i % 5 === 4 ? null : [{ name: drivers[i], id: `drv-${i}` }],
    driver_n: i % 5 === 4 ? null : 1,
  })) }));

app.get('/api/unauthorized/daily', (_, r) => r.json(
  /* Twenty-one days, three of which have no seat-occupancy data at all — the
     shape production has, where the reconciler had produced segments for three
     days of a thirty-day window. Those days must draw as a hatched void and not
     as zero, and this fixture is the only place the browser smoke test meets
     that case. */
  Array.from({ length: 21 }, (_, i) => {
    const uncollected = i === 5 || i === 6 || i === 14;
    const segments = uncollected ? 0 : 12 + (i % 6);
    const unauthorized = uncollected ? 0 : (i % 4 === 0 ? 3 : i % 3 === 0 ? 1 : 0);
    const authorized = uncollected ? 0 : Math.min(segments, 8 + (i % 5));
    const needs_a_human = uncollected ? 0 : (i % 5 === 0 ? 2 : 1);
    /* `partial` is the largest bucket on the real fleet — 68 of 136 — and was
       counted in none of the named ones, so the row did not sum to itself. */
    const partial = Math.max(0, segments - unauthorized - authorized - needs_a_human);
    return { d: `2026-08-${String(i + 1).padStart(2, '0')}`,
      unauthorized, authorized, needs_a_human, partial, stationary: 0,
      segments, uncollected,
      unauthorized_by_source: uncollected ? null
        : { cabman: unauthorized, fms_live: 0, fms_trip: i % 2 ? unauthorized : 0 } };
  })));

/* {rows, total, shown, truncated}. The endpoint caps at 100 and used to return
   a bare array, so the page printed the LIMIT as a fleet count — "100 trackers
   reported at all in this window" against a directory of 227. The mock carries
   a truncated total so a screenshot exercises the disclosure rather than only
   the happy path. */
app.get('/api/sensor-health', (_, r) => {
  const rows = plates.map((p, i) => {
    const row = {
      plate: p, occupied_fixes: i === 2 ? 0 : 400 - i * 40,
      unreported_fixes: i % 4 === 3 ? 900 : 0,
      total_fixes: 2400 - i * 90,
      occupied_pct: i === 2 ? 0 : +(18 - i).toFixed(1),
      sensor_suspect_segments: i % 5 === 1 ? 4 : 0,
      // Whether there is enough signal to judge the sensor at all — a car with
      // forty fixes is not evidence of a broken seat sensor.
      judgeable: i !== 5,
    };
    const state = row.sensor_suspect_segments > 0 ? 'suspect' : row.occupied_fixes > 0 ? 'ok'
      : row.total_fixes >= 20 ? 'never triggers' : 'too few fixes to judge';
    return { ...row, source: 'cabman', source_label: 'CABMAN DT', state, dead: state === 'never triggers',
      reason: `CABMAN DT pad over ${row.total_fixes} fixes.` };
  });
  /* FMS's two sources, one dead of each, so both tables and both rules render. */
  /* The first car's count is stuck at "passenger": the third way a sensor lies. */
  const fmsLive = plates.slice(0, 4).map((p, i) => ({
    plate: p, source: 'fms_live', source_label: 'FMS live seat count',
    counted_fixes: i === 0 ? 5543 : 60 + i, occupied_fixes: i === 0 ? 5526 : i === 1 ? 0 : 20 + i, bookings: 8 + i, judgeable: true,
    state: i === 0 ? 'always reads a passenger' : i === 1 ? 'never reports a passenger' : 'ok', dead: i === 1,
    ...(i === 0 ? { unauthorized: 4 } : {}),
    reason: i === 0 ? stuckReason(5526, 5543, 'The FMS seat count')
      : i === 1 ? 'FMS reported a live seat count on 61 fixes and the car carried 9 booking(s), '
      + 'but the count never once reached 1.' : 'FMS’s live seat count read 1 or more.' }));
  const fmsTrip = plates.slice(0, 5).map((p, i) => ({
    plate: p, source: 'fms_trip', source_label: 'FMS trip seat count',
    live_fixes: 300 + i, bookings: i === 4 ? 0 : 10 + i, journeys: i === 2 || i === 4 ? 0 : 12 + i,
    judgeable: i !== 4,
    state: i === 2 ? 'no journey seat count' : i === 4 ? 'no bookings to judge against' : 'ok',
    dead: i === 2,
    reason: i === 2 ? 'FMS tracked this car (302 live fixes) and it carried 12 booking(s), but FMS '
      + 'filed no journey with a seat count for it in this window.' : 'FMS filed journeys with a seat count.' }));
  const total = rows.length + 118 + fmsLive.length + fmsTrip.length;
  r.json({ rows: [...rows, ...fmsLive, ...fmsTrip], total,
    shown: rows.length + fmsLive.length + fmsTrip.length, truncated: true,
    in_doubt: { cars: 1, journeys: 4, rule: stuckRule(90), pct: 90 },
    by_source: {
      cabman: { label: 'CABMAN DT', total: rows.length + 118, shown: rows.length, truncated: true,
        dead: rows.filter((x) => x.dead).length, rule: 'dead when at least 20 fixes and none of them occupied' },
      fms_live: { label: 'FMS live seat count', total: fmsLive.length, shown: fmsLive.length, truncated: false,
        dead: 1, rule: 'dead when FMS reported a live seat count and the car carried bookings, but the count never reached 1' },
      fms_trip: { label: 'FMS trip seat count', total: fmsTrip.length, shown: fmsTrip.length, truncated: false,
        dead: 1, rule: 'dead when FMS tracked the car and it carried bookings, but FMS filed no journey with a seat count' },
    } });
});

/* Bookings and raw rows are different counts and the coverage table conflated
   them: `trips` was count(*) over the trip table, which counts FMS telematics
   rows — 41,809 twins of trips already counted under uber — as bookings, and
   it was all-time while the donut beside it was windowed. And a channel that
   has never delivered a row had no row at all, on the page whose job is to
   inventory the sources. */
app.get('/api/platforms', (_, r) => {
  const row = (platform, fleet_id, bookings, rows_seen, earliest, latest, health) => ({
    platform, fleet_id, bookings, rows_seen,
    window_bookings: Math.round(bookings * 0.09),
    earliest, latest,
    window_from: dayISO(30).slice(0, 10), window_to: dayISO(0).slice(0, 10), windowed: true,
    collection_status: health?.status ?? 'ok', collection_error: health?.error ?? null,
    collection_at: dayISO(0),
  });
  r.json([
    row('uber', 'ecosine', 30410, 30410, '2025-08-21T04:00:00Z', '2026-08-21T18:00:00Z'),
    row('fms', 'ecosine', 0, 38970, '2025-08-21T02:00:00Z', '2026-08-21T19:00:00Z'),
    row('hotel', 'ecosine', 1256, 1256, '2026-07-07T05:00:00Z', '2026-08-21T16:00:00Z'),
    row('yango', 'egari', 4, 4, '2026-08-18T09:00:00Z', '2026-08-21T12:00:00Z'),
    row('bolt', null, 0, 0, null, null, { status: 'partial',
      error: 'FI roster ecosine: code=503 NOT_AUTHORIZED hint=COMPANIES_NOT_ALLOWED' }),
  ]);
});

app.get('/api/coverage', (_, r) => r.json({
  trips: [
    /* The newest booking is measured from NOW, as the live one always is: with
       the fixed date these carried, Collection health (which calls two days
       without a trip a source that has stopped) said every source was down. */
    { platform: 'uber', n: 30410, from_ts: '2025-08-21T04:00:00Z', to_ts: new Date(Date.now() - 40 * 60e3).toISOString() },
    { platform: 'fms', n: 38970, from_ts: '2025-08-21T02:00:00Z', to_ts: new Date(Date.now() - 25 * 60e3).toISOString() },
    { platform: 'hotel', n: 1256, from_ts: '2026-07-07T05:00:00Z', to_ts: new Date(Date.now() - 3 * 3600e3).toISOString() },
  ],
  /* The newest booking that carries a price, on the two channels whose money
     is the price on the booking itself. */
  priced: [{ platform: 'hotel', to_ts: new Date(Date.now() - 3 * 3600e3).toISOString() }],
  /* The newest card payment, whatever hour the sheet was last read. */
  cards: { to_day: dayISO(2) },
  /* from_ts on all three: the endpoint used to select only a last timestamp,
     so seven of eleven rows on the coverage table had no start date. */
  telemetry: [{ source: 'cabman', n: 412880, from_ts: '2025-08-19T00:00:00Z',
    collected_from: '2025-08-19T00:00:00Z', last_poll: new Date().toISOString() }],
  alerts: [{ n: 1904, from_ts: '2025-09-02T06:00:00Z', latest: '2026-08-21T14:20:00Z' }],
  /* When the row and day counts were read from coverage_day (the quarter-hourly
     roll-up, src/coverage_rollup.js); null on a server whose first full pass
     has not finished, which then counts live. The latest-reading columns are
     live either way. */
  counts_as_of: new Date(Date.now() - 6 * 60e3).toISOString(),
  older_counted_at: new Date(Date.now() - 9 * 3600e3).toISOString(),
  ledger: [{ n: 2399, from_ts: '2026-02-06T00:00:00Z', latest: '2026-08-20T21:00:00Z' }],
  /* Continuity for the datasets source_day_coverage does not cover, keyed by
     the label the table prints. Telemetry carries a real gap so the Missing
     and Largest gap columns have something to render. */
  dataset_calendar: {
    /* days_since_last / missing_to_date / open_gap: api/coverage_gaps.js
       spanGaps(days, through) — counted up to yesterday, not to the last row. */
    'telemetry:cabman': { days_with_data: 360, first_day: '2025-08-19', last_day: dayISO(1).slice(0, 10),
      median_rows_per_day: 1140, missing_days: 8, days_since_last: 0, missing_to_date: 8, open_gap: null, event_driven: false,
      gaps: [{ from: '2026-03-02', to: '2026-03-07', days: 6 }, { from: '2026-05-11', to: '2026-05-12', days: 2 }] },
    /* Event-driven: a day with no safety event is a quiet day, not a gap. */
    'alerts': { days_with_data: 353, first_day: '2025-09-02', last_day: '2026-08-21',
      median_rows_per_day: 5, missing_days: 12, gaps: [], event_driven: true },
    'ledger': { days_with_data: 196, first_day: '2026-02-06', last_day: '2026-08-20',
      median_rows_per_day: 12, missing_days: 5, gaps: [], event_driven: true },
    'earnings:uber': { days_with_data: 197, first_day: '2026-02-06', last_day: dayISO(1).slice(0, 10),
      median_rows_per_day: 58, missing_days: 0, days_since_last: 0, missing_to_date: 0, open_gap: null, gaps: [], event_driven: false },
    /* A feed that STOPPED: nothing missing inside its own days and eleven days
       gone since. The page used to print this as "missing none". */
    'earnings:yango': { days_with_data: 21, first_day: dayISO(32).slice(0, 10), last_day: dayISO(12).slice(0, 10),
      median_rows_per_day: 3, missing_days: 0, days_since_last: 11, missing_to_date: 11,
      open_gap: { from: dayISO(11).slice(0, 10), to: dayISO(1).slice(0, 10), days: 11 }, gaps: [], event_driven: false },
  },
  /* Money coverage beside trip coverage. Uber's trip feed reaches back a year
     and its earnings API serves about six months, so half the record has work
     on it and no money — permanently, since the provider will not serve those
     windows however many times they are asked for. */
  earnings: [
    /* to_day is the last day STORED and to_day_settled the last that has
       happened: an open payout period runs to the following Sunday, so this
       table legitimately holds rows ahead of today. Production held four of
       them and the coverage table printed the furthest as the end of the
       record, on the page whose subject is what is missing from it. The uber
       row carries an accrual here so the "+ N accrued to …" branch renders;
       yango has none, so the plain case renders too. */
    { platform: 'uber', n: 4158, from_day: '2026-02-09', to_day: dayISO(-4).slice(0, 10),
      to_day_settled: dayISO(1).slice(0, 10), days: 194, accrual_days: 4, earnings: 1275353 },
    { platform: 'yango', n: 62, from_day: dayISO(32).slice(0, 10), to_day: dayISO(12).slice(0, 10),
      to_day_settled: dayISO(12).slice(0, 10), days: 21, accrual_days: 0, earnings: 8420 },
  ],
  earnings_gaps: [
    { platform: 'uber', trips_from: '2025-08-21', earnings_from: '2026-02-09', bookings_before: 131687 },
  ],
  /* Which rows carry a coordinate. The demand map keys its areas off a parsed
     pickup ADDRESS, so this is the table that says how much of the record
     could be keyed off geometry instead — and the three states all render:
     a feed with coordinates on nearly every row (fms), one with none at all
     (uber, whose trips arrive as text addresses and always will), and a
     timeline whose lat/lon columns exist and may or may not be populated by
     the provider, which is the open question this row exists to answer. */
  geo: [
    { dataset: 'timeline:uber', n: 84210, with_pickup: 0, with_dropoff: 0, pickup_pct: 0, dropoff_pct: 0 },
    { dataset: 'trip:fms', n: 38970, with_pickup: 38512, with_dropoff: 38401, pickup_pct: 99, dropoff_pct: 99 },
    { dataset: 'trip:hotel', n: 1256, with_pickup: 1256, with_dropoff: 1250, pickup_pct: 100, dropoff_pct: 100 },
    { dataset: 'trip:uber', n: 30410, with_pickup: 0, with_dropoff: 0, pickup_pct: 0, dropoff_pct: 0 },
  ],
}));

app.get('/api/product/by-vehicle', (_, r) => r.json(
  plates.flatMap((p, i) => ['UberX', 'Comfort', 'Black'].slice(0, 1 + (i % 3)).map((product, j) => ({
    plate: p, product, trips: 60 - i * 4 - j * 12,
    km: 900 - i * 60 - j * 100, avg_km: +(13 + j * 3).toFixed(1),
    // Who ran the car over the window: a tier mix is a finding about
    // dispatch and driving, not only about the asset.
    driver_refs: [{ name: drivers[i % drivers.length], id: `drv-${i % drivers.length}`, days: 21 }],
    /* driver_n is PEOPLE and driver_accounts is the platform records behind
       them — always the larger of the two, because somebody on this fleet is
       always holding an Uber account and a Bolt one. */
    driver_n: 1 + (i % 3),
    driver_accounts: 1 + (i % 3) + (i % 2),
  })))));

app.get('/api/schema/raw-fields', (req, r) => r.json({
  table: req.query.table || 'trip', platform: req.query.platform || null,
  rows_with_raw: 30410, sampled: 4000,
  fields: [
    { key: 'Trip UUID', fill_pct: 100, distinct_values: 4000, examples: ['3f2a…'], already_a_column: true },
    { key: 'Surge multiplier', fill_pct: 12, distinct_values: 7, examples: ['1.0', '1.4', '2.1'], already_a_column: false },
    { key: 'Wait time (min)', fill_pct: 88, distinct_values: 40, examples: ['2', '5'], already_a_column: false },
    { key: 'Number plate', fill_pct: 99, distinct_values: 96, examples: ['L46174'], already_a_column: true },
    { key: 'Rider rating given', fill_pct: 61, distinct_values: 5, examples: ['5', '4'], already_a_column: false },
  ],
}));

/* The drill-down behind "Fields we are not keeping". `#providers` links every
   unkept field to it, so the browser smoke has to be able to render it. */
app.get('/api/schema/raw-values', (req, r) => {
  if (!req.query.key) return r.status(400).json({ error: 'key required' });
  return r.json([
    { value: '1.0', n: 3120 }, { value: '1.4', n: 410 }, { value: '2.1', n: 66 },
    { value: '', n: 12 },
  ]);
});

/* The write gate's MODE. The real route is api/server.js's /api/admin-mode;
   this fixture answers `open` because that is the state of the deployment the
   page is written against, and the page must render the open sentence. */
app.get('/api/admin-mode', (req, r) => r.json({
  open: true, you_are_admin: false,
  detail: 'ADMIN_TOKEN is not set on this service, so write endpoints accept a request without '
    + 'one. Reads stay redacted either way.',
}));

/* POST /api/tesla/connect (api/tesla_routes.js), in the state the practice server
   is in: no Tesla client ID saved, so the server's own refusal. */
app.post('/api/tesla/connect', (_, r) => r.status(400).json({ error: 'not_set', detail: 'The Tesla client ID is not saved yet, so no sign-in link '
  + 'can be made. Save the client ID and the client secret on this page first.' }));

/* The Settings page's Data retention panel (api/data_retention_routes.js), in
   the state production is in from the deploy until the first nightly pass:
   the policy that would apply, computed by the real helpers from their
   defaults, and no run yet — said, not left blank. route_smoke demands a
   fixture for every route the UI calls (integration, 2026-11-12). */
app.get('/api/settings/retention', (_, r) => {
  const settings = retentionSettings((_k, d) => d);
  const tele = telemetryCutoff(settings);
  const alert = alertCutoff(settings);
  r.json({
    next: { ...settings, schedule: RETENTION_SCHEDULE,
      telemetry_cutoff: tele ? { day: tele.day, asked: tele.asked, floor: tele.floor, floored: tele.floored } : null,
      alert_cutoff: alert ? { day: alert.day } : null },
    last: null, history: [], state: [],
    absent: `no retention pass has run yet; the first is at ${RETENTION_SCHEDULE.utc} UTC `
      + `(${RETENTION_SCHEDULE.dubai} Dubai), or by hand with \`node src/index.js retention dry-run\``,
  });
});

app.get('/api/settings', (_, r) => r.json([
  /* Unset in the API's own environment but held by the collector — the case
     that made this page tell an operator to re-capture a working session. */
  { key: 'UBER_WEB_COOKIE', group: 'Uber', label: 'Supplier portal cookie', hint: 'Paste from a logged-in supplier.uber.com session',
    secret: true, source: 'unset', configured: false, value: '', updated_at: null,
    seen_by: [{ component: 'collector', source: 'environment', observed_at: new Date().toISOString() }] },
  // And one missing everywhere, so the two render differently. Optional, as on
  // the real server (src/settings.js MAY_BE_EMPTY).
  { key: 'YANGO_COOKIE', group: 'Yango', label: 'Yandex session cookie', hint: 'Used only for the weekly per-driver summary (online hours); trips, drivers, cars and payments come from the API key. Yandex\u2019s edge refuses this server\u2019s address before it reads the session, so re-pasting cannot help until that changes. The console is asked once a day.',
    optional: 'only the weekly driver summary needs it, and Yango refuses this server\u2019s address, so a new cookie does not help today',
    secret: true, source: 'unset', configured: false, value: '', updated_at: null, seen_by: [] },
  { key: 'CABMAN_PASS', group: 'CABMAN', label: 'Password', hint: null,
    secret: true, source: 'environment', configured: true, value: '••••••••7f2a', updated_at: null },
  { key: 'HOTEL_TOKEN', group: 'Hotel', label: 'Bearer token', hint: null,
    secret: true, source: 'settings', configured: true, value: '••••••••b91c', updated_at: '2026-08-20T09:00:00Z',
    /* A token that states its own date and is past it, and one with days left:
       the two states the page exists to tell apart (jwtExpiry's own shape). */
    expiry: { expires_at: new Date(Date.now() - 119 * 864e5).toISOString(), days_left: -119, expired: true } },
  /* Empty on purpose (src/settings.js MAY_BE_EMPTY): counted as optional, not
     as a credential somebody has to find. */
  { key: 'HOTEL_EGARI_BASE', group: 'Hotel', label: 'API base url — Egari', hint: null, optional: 'the Ecosine address is used',
    secret: false, source: 'unset', configured: false, value: '', updated_at: null, seen_by: [] },
  { key: 'BOLT_REFRESH_TOKEN_EGARI', group: 'Bolt', label: 'Portal refresh token — Egari', hint: 'From the signed-in owner portal',
    secret: true, source: 'settings', configured: true, value: '••••••••03de', updated_at: '2026-12-18T09:00:00Z',
    expiry: { expires_at: new Date(Date.now() + 1.7 * 864e5).toISOString(), days_left: 1.7, expired: false } },
  { key: 'BACKFILL_MONTHS', group: 'Collection', label: 'Months of history', hint: 'How far back a backfill reaches',
    secret: false, source: 'environment', configured: true, value: '12', updated_at: null },
]));

/* POST /api/settings/paste — the multi-file credential upload.
   ─────────────────────────────────────────────────────────────────────────
   Built on the REAL recogniser and the REAL cross-file rules, not a
   hand-written response shape. This file's own header says why: a fixture
   that invents its own shape drifts from the product the moment either
   changes, and the browser test that reads it then certifies a page nothing
   ships. Everything here except the provider is the code api/server.js runs.

   The provider is the one thing stubbed, and it has to be: src/credcheck.js
   mints a live Bolt access token, and this sandbox has no route to the
   internet. It accepts whatever the queue did not already refuse, which is
   exactly the contract checkCandidate implements for a candidate whose `ok`
   is false.

   Nothing is stored — this is a fixture — so `apply` reports what WOULD be
   written rather than pretending a write happened. */
app.post('/api/settings/paste', async (req, r) => {
  const { recognise, unrecognised } = await import('./src/credkit.js');
  const { normaliseFiles, crossFile, silentFiles, fileReport, boltFollowUp } =
    await import('./src/credfiles.js');
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const apply = req.body?.apply === true;
  const { sources, refused: refusedFiles } = normaliseFiles(
    Array.isArray(req.body?.files) && req.body.files.length ? req.body.files : [{ name: null, text }]);
  if (!sources.length) {
    return r.status(400).json({ error: 'nothing to read',
      detail: refusedFiles.map((f) => `${f.name || 'the paste box'}: ${f.reason}`).join('; ')
        || 'paste the credential, or upload the file you copied it into',
      files: refusedFiles });
  }
  const found = [];
  const leftovers = [];
  for (const s of sources) {
    for (const f of recognise(s.text)) found.push({ ...f, source: 'recognised', file: s.name });
    for (const b of unrecognised(s.text)) leftovers.push({ text: b, file: s.name });
  }
  const { candidates, findings } = crossFile(found);
  findings.push(...silentFiles(sources, candidates, leftovers));
  const tested = candidates.map((c) => (c.ok !== false && c.key
    ? { ...c, verdict: 'pass', detail: `the fixture provider accepted this for ${c.fleet}` }
    : { ...c, verdict: 'fail', detail: c.why || 'this credential could not be named' }));
  if (tested.some((t) => t.provider === 'Bolt')) {
    findings.push(boltFollowUp(tested.filter((t) => t.provider === 'Bolt').map((t) => t.fleet)));
  }
  const applied = apply ? tested.filter((t) => t.verdict === 'pass' && t.key).map((t) => t.key) : [];
  r.json({
    ok: true, applied, dry_run: !apply,
    unread: leftovers.length,
    files: fileReport(sources, tested, applied),
    files_refused: refusedFiles,
    findings: findings.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'err' ? -1 : 1)),
    proposals: tested.map((t) => ({
      provider: t.provider, key: t.key, fleet: t.fleet || null,
      keys: t.keys ? Object.keys(t.keys) : null,
      file: t.file || null,
      files: (t.files && t.files.length) ? t.files : (t.file ? [t.file] : []),
      source: t.source, confidence: t.confidence || null,
      verdict: t.verdict, detail: t.detail, why: t.why,
      expires_at: t.expires_at || null,
      account: t.account || null, org_uuid: t.org_uuid || null,
      chars: t.value ? String(t.value).length : 0,
      applied: applied.includes(t.key),
      saved_untested: false,
    })),
  });
});


/* ── forecast and playbook ───────────────────────────────────────────────
   Built from the live shape: bookings collapsed from ~24,000/month to 4,203 in
   March 2026 and are recovering at about +830/month. The fixture keeps that,
   because the whole point of the forecast page is that it refuses to fit
   across the collapse. */
app.get('/api/forecast', (req, r) => {
  const horizon = Math.min(24, Math.max(1, Number(req.query.horizon) || 12));
  const observed = TREND.map((row, i) => ({
    m: MONTH_KEYS[i], trips: row.trips, drivers: row.drivers, vehicles: row.vehicles,
    revenue: row.revenue, priced_trips: Math.round(row.trips * 0.35),
    partial_month: MONTH_KEYS[i] === '2025-08' || MONTH_KEYS[i] === '2026-08',
    no_data: false,
  }));
  const used = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07'];
  const slope = 833, intercept = 4168;
  const fc = [];
  for (let k = 1; k <= horizon; k++) {
    const [y, mo] = '2026-07'.split('-').map(Number);
    const dt = new Date(Date.UTC(y, mo - 1 + k, 1));
    const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    const point = Math.round((intercept + slope * (4 + k)) / 100) * 100;
    const halfWidth = Math.round((1050 + k * 190) / 100) * 100;
    fc.push({ m: ym, point, low: Math.max(0, point - halfWidth), high: point + halfWidth,
      flat: 6800, days: new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate(),
      kind: k <= 3 ? 'forecast' : 'extrapolation' });
  }
  const shares = [
    { dow: 0, mean: 232, share: 0.126, n: 8 }, { dow: 1, mean: 214, share: 0.116, n: 8 },
    { dow: 2, mean: 221, share: 0.120, n: 8 }, { dow: 3, mean: 238, share: 0.129, n: 8 },
    { dow: 4, mean: 266, share: 0.144, n: 8 }, { dow: 5, mean: 316, share: 0.171, n: 8 },
    { dow: 6, mean: 356, share: 0.193, n: 8 },
  ];
  const next = fc[0];
  const nd = new Date(Date.UTC(+next.m.slice(0, 4), +next.m.slice(5, 7), 0)).getUTCDate();
  const dows = []; for (let i = 1; i <= nd; i++) dows.push(new Date(`${next.m}-${String(i).padStart(2, '0')}T00:00:00Z`).getUTCDay());
  const tw = dows.reduce((a, d2) => a + shares[d2].share, 0);
  const daily = dows.map((d2, i) => ({ day: `${next.m}-${String(i + 1).padStart(2, '0')}`, dow: d2,
    expected: Math.round((next.point * shares[d2].share) / tw) }));
  r.json({
    ok: true, metric: 'trips',
    break: { from: '2026-02', to: '2026-03', change_pct: -76 },
    months_used: used,
    months_excluded: ['2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02'],
    n: 5, slope_per_month: slope, r2: 0.918, typical_error: 454,
    flat_baseline: 6800, beats_flat: true,
    forecast: fc, observed,
    in_progress: { m: '2026-08', days_so_far: 21, days_total: 31, trips_so_far: 5927,
      per_day: 282.2, projected: 8748, forecast: next.point, low: next.low, high: next.high,
      within_interval: 8748 >= next.low && 8748 <= next.high,
      /* The run rate divided by the last day carrying ANY booking, which on
         production was a day the collector had run once that morning: 71
         bookings against a trailing norm near 766. Whole days only now, and
         the basis is said in words. */
      trips_including_today: 6069, last_whole_day: '2026-08-21',
      basis: 'whole days only \u2014 today is still being collected and is excluded' },
    weekday_shares: shares, next_month: next.m, daily,
    year_ahead: { total: fc.slice(0, 12).reduce((a, x) => a + x.point, 0),
      low: fc.slice(0, 12).reduce((a, x) => a + x.low, 0),
      high: fc.slice(0, 12).reduce((a, x) => a + x.high, 0), forecast_months: 3 },
    /* ── the year-on-year half of the page ────────────────────────────────
       Added rather than computed, so this stays a FIXTURE: a mock that ran
       src/seasonal.js would agree with the route by construction and could not
       catch a renderer reading a field the route does not serve.

       The shape mirrors production's: two months refused because their
       year-ago month is a different business (Uber's record starts after
       them), months that ARE comparable carrying both sides of bookings,
       active vehicles and per-vehicle work, and a forecast month whose base is
       partial and therefore renders absent with a reason. */
    same_days_year_ago: { ly_m: '2025-08', through_day: 21, trips_so_far: 5927,
      ly_same_days: 6902, ly_whole_month: 10740, ratio: 0.859,
      share_of_month_by_now: 0.6426, projected: 9224 },
    yoy: [
      /* The start of the record, where the year before was never collected at
         all. Two of them, because the page states that fact ONCE with the range
         it covers rather than as a row each — on the live data it is twelve
         identical rows, which buried the four refusals that say something
         about the fleet. */
      { m: '2025-08', ly_m: '2024-08', partial: true, trips: 5801, ly_trips: null,
        vehicles: 68, ly_vehicles: null, comparable: 'no', ratio: null,
        reason: 'No booking was collected for 2024-08; the record begins after it.' },
      { m: '2025-09', ly_m: '2024-09', partial: false, trips: 22902, ly_trips: null,
        vehicles: 79, ly_vehicles: null, comparable: 'no', ratio: null,
        reason: 'No booking was collected for 2024-09; the record begins after it.' },
      { m: '2026-01', ly_m: '2025-01', partial: false, trips: 21890, ly_trips: 3120,
        vehicles: 77, ly_vehicles: 41, comparable: 'no', ratio: 7.016,
        reason: 'The two months are not the same platforms: uber carried 86.1% of this month '
          + 'and carried nothing in 2025-01. A change between them would show when collecting began, '
          + 'not how the fleet did.' },
      { m: '2026-02', ly_m: '2025-02', partial: false, trips: 19511, ly_trips: 2960,
        vehicles: 76, ly_vehicles: 40, comparable: 'no', ratio: 6.592,
        reason: 'The two months are not the same platforms: uber carried 85.4% of this month '
          + 'and carried nothing in 2025-02.' },
      { m: '2026-05', ly_m: '2025-05', partial: false, trips: 10042, ly_trips: 12980,
        vehicles: 61, ly_vehicles: 74, drivers: 57, ly_drivers: 70,
        ratio: 0.7736, vehicle_ratio: 0.8243, intensity_ratio: 0.9385,
        per_vehicle: 164.6, ly_per_vehicle: 175.4,
        comparable: 'yes', like_platforms: ['bolt', 'uber'], like_ratio: 0.7736,
        split: { vehicle_pct: -17.6, intensity_pct: -6.2, total_pct: -22.6, led_by: 'fleet size' } },
      { m: '2026-06', ly_m: '2025-06', partial: false, trips: 14033, ly_trips: 13400,
        vehicles: 63, ly_vehicles: 76, drivers: 50, ly_drivers: 72,
        ratio: 1.0472, vehicle_ratio: 0.8289, intensity_ratio: 1.2633,
        per_vehicle: 222.7, ly_per_vehicle: 176.3,
        comparable: 'yes', like_platforms: ['bolt', 'uber'], like_ratio: 1.0472,
        split: { vehicle_pct: -17.1, intensity_pct: 26.3, total_pct: 4.7,
          led_by: 'work per vehicle' } },
      { m: '2026-07', ly_m: '2025-07', partial: false, trips: 13537, ly_trips: 13010,
        vehicles: 74, ly_vehicles: 75, drivers: 86, ly_drivers: 71,
        ratio: 1.0405, vehicle_ratio: 0.9867, intensity_ratio: 1.0546,
        per_vehicle: 182.9, ly_per_vehicle: 173.5,
        comparable: 'partly', like_platforms: ['bolt', 'uber'], like_ratio: 0.9903,
        new_channels: [{ platform: 'hotel', trips: 653 }],
        reason: 'hotel ran in only one of these two months, 4.8% of the larger one. The change over the '
          + 'platforms both months have (bolt, uber) is given beside the change of the totals.',
        split: { vehicle_pct: -1.3, intensity_pct: 5.5, total_pct: 4.1,
          led_by: 'work per vehicle' } },
      { m: '2026-08', ly_m: '2025-08', partial: true, trips: 11278, ly_trips: 10740,
        vehicles: 76, ly_vehicles: 68, drivers: 88, ly_drivers: 80,
        ratio: 1.0501, vehicle_ratio: 1.1176, intensity_ratio: 0.9396,
        per_vehicle: 148.4, ly_per_vehicle: 157.9,
        comparable: 'partly', like_platforms: ['bolt', 'uber'], like_ratio: 0.9648,
        new_channels: [{ platform: 'hotel', trips: 916 }],
        reason: 'hotel runs in one of these months and not the other, which is 8.1% of the larger side.',
        split: { vehicle_pct: 11.8, intensity_pct: -6, total_pct: 5,
          led_by: 'fleet size' } },
    ],
    seasonal: {
      ok: true, method: 'year-on-year ratio',
      months_used: ['2026-05', '2026-06', '2026-07'],
      pairs_used: [{ m: '2026-05', ly_m: '2025-05', ratio: 0.774, like_for_like: true },
        { m: '2026-06', ly_m: '2025-06', ratio: 1.047, like_for_like: true },
        { m: '2026-07', ly_m: '2025-07', ratio: 0.99, like_for_like: true }],
      k: 3, ratio: 0.9370, ratio_sd: 0.1454, ratio_low: 0.2148, ratio_high: 1.6592,
      t_multiplier: 4.30, vehicle_ratio: 0.8800, intensity_ratio: 1.0855, intensity_sd: 0.1625,
      months_rejected: [
        { m: '2026-01', ly_m: '2025-01', reason: 'The two months are not the same platforms: '
          + 'uber carried 86.1% of this month and carried nothing in 2025-01.' },
        { m: '2026-02', ly_m: '2025-02', reason: 'The two months are not the same platforms: '
          + 'uber carried 85.4% of this month and carried nothing in 2025-02.' },
      ],
      forecast: [
        { m: '2026-09', base_m: '2025-09', base: 22902, base_like: 22902, base_vehicles: 79,
          days: 30, kind: 'forecast', point: 22300, low: 5800, high: 38800,
          carry: [{ platform: 'hotel', trips: 785, months: 2 }],
          base_regime: 'before the break', base_post_break: false },
        { m: '2026-10', base_m: '2025-10', base: 23898, base_like: 23898, base_vehicles: 80,
          days: 31, kind: 'forecast', point: 23200, low: 5900, high: 40500,
          carry: [{ platform: 'hotel', trips: 785, months: 2 }],
          base_regime: 'before the break', base_post_break: false },
        { m: '2026-11', base_m: '2025-11', base: 24943, base_like: 24943, base_vehicles: 84,
          days: 30, kind: 'forecast', point: 24200, low: 6100, high: 42200,
          carry: [{ platform: 'hotel', trips: 785, months: 2 }],
          base_regime: 'before the break', base_post_break: false },
        { m: '2026-12', base_m: '2025-12', base: 19229, base_like: 19229, base_vehicles: 81,
          days: 31, kind: 'extrapolation', point: 18800, low: 4900, high: 32700,
          carry: [{ platform: 'hotel', trips: 785, months: 2 }],
          base_regime: 'before the break', base_post_break: false },
        { m: '2027-03', base_m: '2026-03', base: 8641, base_like: 8641, base_vehicles: 68,
          days: 31, kind: 'extrapolation', point: 8900, low: 2700, high: 15100,
          base_regime: 'within the current regime', base_post_break: true },
        { m: '2027-08', base_m: '2026-08', base: null, base_like: null, days: 31,
          kind: 'extrapolation', point: null, low: null, high: null,
          reason: '2026-08 is a partial month — the record starts or stops inside it — so it is short '
            + 'by construction and would understate this month by however many days it is missing.' },
      ],
    },
    model_scores: {
      n: 2,
      rows: [
        { m: '2026-07', actual: 13537, seasonal: 11400, seasonal_err_pct: -15.8,
          line: 12100, line_err_pct: -10.6, flat: 11559, flat_err_pct: -14.6 },
        { m: '2026-08', actual: 11278, seasonal: 12600, seasonal_err_pct: 11.7,
          line: 12933, line_err_pct: 14.7, flat: 12537, flat_err_pct: 11.2 },
      ],
      unscorable: [{ m: '2026-06',
        reason: 'only 2 comparable year-on-year pair(s) existed before 2026-06; 3 are needed' }],
      mean_abs_pct: { seasonal: 13.8, line: 12.7, flat: 12.9 },
    },
    tourism: {
      ok: true, n: 5,
      months: ['2025-09', '2025-10', '2025-11', '2025-12', '2026-01'],
      excluded: [
        { m: '2025-08', reason: 'This month carried uber where the fleet now runs bolt, hotel, uber; '
          + 'the channels that differ are 61.2% of the larger month.' },
        { m: '2026-03', reason: 'Dubai\u2019s tourism authority has not published a visitor figure for '
          + 'this month.' },
        { m: '2026-04', reason: 'Dubai\u2019s tourism authority has not published a visitor figure for '
          + 'this month.' },
      ],
      per_vehicle: { slope: 0.186, intercept: -70.2, r2: 0.668, typical_error: 50.8,
        unit: 'bookings per active vehicle, per million visitors' },
      bookings: { slope: 23.079, intercept: -11231.5, r2: 0.641, typical_error: 6706.6,
        unit: 'bookings per million visitors' },
      vehicles: { slope: 0.012, intercept: 91.5, r2: 0.281, typical_error: 7.8,
        unit: 'active vehicles per million visitors' },
      series: MONTH_KEYS.map((m, i) => ({
        m,
        visitors: ({ '2025-08': 1370000, '2025-09': 1410000, '2025-10': 1750000,
          '2025-11': 1848000, '2025-12': 2040000, '2026-01': 1995000 })[m] ?? null,
        source: 'Dubai DET',
        basis: ({ '2025-08': 'published_monthly', '2025-09': 'published_monthly',
          '2025-10': 'published_monthly', '2025-11': 'published_monthly',
          '2025-12': 'published_monthly', '2026-01': 'published_monthly' })[m] ?? null,
        reason: ['2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01'].includes(m)
          ? null
          : 'Dubai\u2019s tourism authority has not published monthly for this month. It published the '
            + 'year to date and August by itself; the six months between them were released only as '
            + 'part of that total, and dividing a total by six would be an invention, not a '
            + 'measurement.',
        trips: TREND[i].trips,
        vehicles: TREND[i].earning_vehicles,
        per_vehicle: +(TREND[i].trips / TREND[i].earning_vehicles).toFixed(1),
        partial_month: m === '2025-08' || m === '2026-08',
      })),
      aggregates: [{ from: '2026-02', to: '2026-07', visitors: 4106000, derived: true,
        label: 'February to July 2026, together',
        note: 'Not published as such. It is the published January-to-August total of 6.97 million '
          + 'less the two months inside it that were published individually (January 1.995m, August '
          + '869k). It is therefore a measured aggregate of six months and says nothing about any '
          + 'one of them.' }],
      reconciliation: [
        { label: 'H1 2025', got: 9880000, expect: 9880000, delta: 0, ok: true },
        { label: 'January to November 2025', got: 17548000, expect: 17550000, delta: -2000, ok: true },
        { label: 'Full year 2025', got: 19588000, expect: 19590000, delta: -2000, ok: true },
      ],
      context: [
        { m: '2026-03', kind: 'shock', headline: 'Dubai tourism collapsed, and the fleet went with it',
          detail: 'Dubai hotel occupancy fell to about 36% in March 2026 against over 71% in March '
            + '2025, and Dubai airport handled 18.6 million passengers in Q1 2026 against 23.4 '
            + 'million a year earlier. This fleet\u2019s bookings fell 77% in the same month.' },
      ],
      note: 'International overnight visitors, published by Dubai\u2019s Department of Economy and '
        + 'Tourism. Months it has not published individually are absent with that as the reason, '
        + 'never estimated.',
    },
    calendar: {
      model: 'GLM 5.2 (glm-5-2-260617) on BytePlus ModelArk', generated: '2026-09-22',
      checked: 'The Islamic dates were checked against UAE press reporting of the expected 2027 '
        + 'dates.',
      earlier_run: 'An earlier run on a different model returned dates a year stale.',
      warning: 'Named by a language model, not measured. No figure on this page is adjusted by it.',
      months: [
        { m: '2026-09', direction: 'up', events: ['GITEX Global (expected ~12-16 Oct 2026)'],
          note: 'Cooler weather and returning tourists lift airport and evening trips.',
          disagrees_with_measurement: false },
        { m: '2026-10', direction: 'up', events: ['Peak winter tourism season begins'],
          note: 'Mild weather and rising tourist arrivals sustain demand.',
          disagrees_with_measurement: false },
        { m: '2026-11', direction: 'mixed', events: ['UAE National Day (2-3 Dec 2026)'],
          note: 'Festive demand builds while school terms continue.',
          disagrees_with_measurement: true },
      ],
    },
    revenue_note: 'The Uber trip export carries no fare column at all, so every AED figure in this product '
      + 'describes the hotel, Bolt and Yango rows only. A booking forecast is in bookings.',
  });
});

app.get('/api/playbook', (req, r) => {
  const rate = Number(req.query.aed_per_trip) > 0 ? Number(req.query.aed_per_trip) : null;
  const median = 92;
  /* `direction` decides which total an action's ceiling belongs to. Money
     kept and money won are different quantities, and the old reduce matched
     /bookings/ against ceiling_unit — which 'bookings/month protected' also
     matches, so avoided loss was summed into "Modelled upside". */
  const mk = (a) => ({ direction: 'gain', detail_of: null, ...a,
    aed_modelled: rate && a.ceiling && /bookings/.test(a.ceiling_unit || '')
      ? Math.round(a.ceiling * rate) : null });
  const actions = [
    /* The cars Papers due names, so this list and that page agree here too
       (api/papers.js papersToRenew; 2026-12-25). */
    mk({ id: 'renew_documents', group: 'Protect', horizon: 'today',
      due: 'Today', title: 'Renew documents on 6 cars',
      why: '2 cars cannot legally work today: a paper is past its date. 4 cars can no longer work legally once their documents lapse this week.',
      basis: 'Every car paper that is past its date or runs out inside the warning, as the Papers due page reads them.',
      direction: 'protect',
      size: 6, size_unit: 'cars', ceiling: 6 * median, ceiling_unit: 'bookings/month at stake',
      aed_measured: null, certainty: 'measured', effort: 'low', link: '#compliance',
      detail: plates.slice(0, 6).map((p2, i) => ({ plate: p2, doc_type: 'Registration', expires_at: i < 2 ? null : new Date(Date.now() + (i + 1) * 864e5).toISOString().slice(0, 10), days_left: i < 2 ? null : i + 1, expired: i < 2, held_by: null })) }),
    mk({ id: 'collect_receivables', group: 'Collect', horizon: 'this week',
      title: 'Collect Accounts Receivable from 44 accounts',
      why: '458 bookings in this window settle on account or against salary rather than at the kerb. The '
        + 'oldest is 45 days old.',
      basis: 'Sum of price over trip_ext rows flagged is_receivable — room charges, company accounts and '
        + 'salary postings. Measured, because these are the channels that report a fare.',
      size: 44, size_unit: 'accounts', aed_measured: 58721,
      certainty: 'measured', effort: 'low', link: '#settlement/receivables' }),
    mk({ id: 'reconcile_cash', group: 'Collect', horizon: 'this week',
      title: 'Reconcile cash with 86 drivers',
      why: 'These drivers took cash on 1,779 bookings in this window. 1,681 of those bookings carry no fare, so the '
        + 'amount taken is at least this, counted over the 98 that do.',
      basis: 'trip_ext rows where the driver personally holds the money — a supervisor-collected fare is '
        + 'deliberately excluded, because it is not what a cash-handling control is sized on.',
      size: 86, size_unit: 'drivers', aed_measured: 7972,
      certainty: 'partly measured', effort: 'low', link: '#settlement/cash' }),
    mk({ id: 'recover_blocked_vehicles', group: 'Deploy', horizon: 'this week',
      title: 'Reassign 31 cars held by drivers who cannot earn on them', best_case: true,
      why: 'Each of these people is suspended or deactivated on the platform whose vehicle they are holding. '
        + 'The car is the constraint in this business, not the person, so this is the cheapest capacity in it.',
      basis: 'driver_platform_state rows where the provider itself reports the driver stopped AND a plate is '
        + 'attached. This is the provider’s assertion, not an inference from quiet weeks.',
      size: 31, size_unit: 'cars', ceiling: 31 * median, ceiling_unit: 'bookings/month',
      aed_measured: null, certainty: 'ceiling', effort: 'low', link: '#roster/blocked',
      detail: plates.slice(0, 6).map((p2, i) => ({ plate: p2, driver: drivers[i], state: 'suspended' })) }),
    mk({ id: 'staff_thin_slots', group: 'Cover', horizon: 'next rota',
      title: 'Cover 14 busy hours that have three drivers or fewer',
      why: 'The worst is Saturday at 19:00 — 186 bookings across 12 occurrences, covered by 2. An hour held '
        + 'up by that few people stops working the day one of them is off.',
      basis: 'Weekday-hour cells with at least 20 bookings over at least 3 occurrences and 3 or fewer '
        + 'distinct drivers. Both halves are required: a thin hour with no demand is correctly unstaffed.',
      size: 14, size_unit: 'hours', aed_measured: null,
      certainty: 'observed', effort: 'medium', link: '#slot/6/19',
      detail: [{ slot: 'Saturday 19:00', trips: 186, drivers: 2, per_occurrence: 15.5 },
        { slot: 'Friday 20:00', trips: 154, drivers: 3, per_occurrence: 12.8 },
        { slot: 'Thursday 03:00', trips: 96, drivers: 2, per_occurrence: 8.0 }] }),
    mk({ id: 'redeploy_idle_vehicles', group: 'Deploy', horizon: 'this month',
      title: 'Return 40 idle cars to service', best_case: true,
      why: 'These cars took no booking in this window. 12 did not move either; 28 moved without a booking. 7 more idle '
        + 'cars are held by a driver who cannot earn, and counted under that action. 20 more plates on record are left out: '
        + 'the tracker has stopped listing them and nothing else has a record of them.',
      basis: 'Every vehicle in vehicle_profile with zero bookings in the window. Best case: 40 × the '
        + 'fleet’s MEDIAN earning vehicle (92 bookings), not its mean — a handful of very busy cars would '
        + 'otherwise set the target for every idle one.',
      size: 40, size_unit: 'cars', ceiling: 40 * median, ceiling_unit: 'bookings/month',
      aed_measured: null, certainty: 'ceiling', effort: 'high', link: '#vehicles',
      detail: plates.slice(0, 6).map((p2, i) => ({ plate: p2, journeys: i * 3,
        last_booking: i > 3 ? null : '2026-07-1' + i,
        driver_refs: i ? [{ name: drivers[i % drivers.length], id: `drv-${i}`, days: 4 }] : null,
        driver_n: i ? 1 : 0,
        held_by: i ? { name: drivers[i % drivers.length], id: `drv-${i}`, day: '2026-07-14' } : null })) }),
    mk({ id: 'reduce_cancellations', group: 'Improve', horizon: 'this month',
      title: 'Win back some of 412 cancelled bookings',
      why: 'These were offered and did not complete — a rider no-show, a driver rejection, or a cancellation. '
        + 'Every one is demand the fleet already had.',
      basis: 'trip_norm.outcome, which normalises across platforms: Bolt reports a completed trip as '
        + '"finished" and three of its four failure modes never contain the word "cancel".',
      size: 412, size_unit: 'lost bookings', detail_of: 'platform', ceiling: 103,
      ceiling_unit: 'bookings/month if a quarter are recoverable',
      aed_measured: null, certainty: 'ceiling', effort: 'medium', link: '#platforms/funnel' }),
    mk({ id: 'cut_return_deadhead', group: 'Improve', horizon: 'this month',
      title: 'Cut empty km from 8 drop-off areas',
      why: 'The worst is Jebel Ali Free Zone: 34 drops averaging 28 km of empty running afterwards. A short '
        + 'paid trip ending somewhere remote costs more than a long one ending on a rank.',
      basis: 'Straight-line distance from the drop-off point to where the driver actually ended the job, '
        + 'which only the hotel channel reports. It understates road distance, so it is a floor.',
      size: 8, size_unit: 'drop-off areas', ceiling: 3184, ceiling_unit: 'unpaid km',
      aed_measured: null, certainty: 'measured', effort: 'medium', link: '#corporate/approach',
      detail: [{ place: 'Jebel Ali Free Zone', drops: 34, avg_return_km: 28 },
        { place: 'Al Qudra Rd', drops: 31, avg_return_km: 24.6 }] }),
  ];
  r.json({
    window: ['2026-07-22', '2026-08-21'], window_days: 31, actions,
    fleet: { vehicles_seen: 131, earning: 64, moved_only: 28, still: 39, journeys_in_window: 1840,
      on_list: 111, off_list: 20, idle_on_list: 47, revenue_per_trip: 64.25, priced_trips: 20158,
      median_bookings: median,
      median_bookings_window: median, median_unit: 'bookings per 30 days',
      // What capacity genuinely ADDED produces — about a third of the median
      // on this fleet, which is the live figure and the whole reason it is
      // reported beside the ceiling rather than folded into it.
      new_driver_first_month: 31, new_drivers_measured: 26 },
    totals: (() => {
      const bk = (x) => (/bookings/.test(x.ceiling_unit || '') ? (x.ceiling || 0) : 0);
      const gain = actions.filter((x) => x.direction !== 'protect');
      const protect = actions.filter((x) => x.direction === 'protect');
      const ceilGain = gain.reduce((a, x) => a + bk(x), 0);
      return {
        aed_measured: actions.reduce((a, x) => a + (x.aed_measured || 0), 0),
        aed_modelled: rate ? gain.reduce((a, x) => a + (x.aed_modelled || 0), 0) : null,
        aed_modelled_at_risk: rate ? protect.reduce((a, x) => a + (x.aed_modelled || 0), 0) : null,
        bookings_ceiling: ceilGain,
        bookings_ceiling_gain: ceilGain,
        bookings_at_risk: protect.reduce((a, x) => a + bk(x), 0),
        ceiling_unit: 'bookings per 30 days',
      };
    })(),
    assumption: rate
      ? { aed_per_trip: rate, note: 'Supplied by the caller. Every modelled figure is this rate times a ceiling.' }
      : { aed_per_trip: null, note: 'No revenue-per-booking rate supplied, so nothing is converted to money. '
        + 'The Uber export carries no fare column at all, so this fleet has no measured rate that covers most '
        + 'of its volume — set one above, and read the result as an assumption.' },
  });
});


/* ── driver lifecycle ────────────────────────────────────────────────────
   Shaped like the live fleet: a large starting roster that drains, thin
   intake, and a driver count that recovers late through returners rather than
   through recruitment — which is exactly the distinction the page exists to
   draw. */
app.get('/api/retention', (_, r) => {
  const months = MONTH_KEYS.slice(0, 12);   // the month in progress is excluded
  const sizes = { '2025-08': 80, '2025-09': 26, '2025-10': 14, '2025-11': 9,
    '2025-12': 5, '2026-01': 6, '2026-02': 4, '2026-03': 3, '2026-04': 2,
    '2026-05': 2, '2026-06': 1, '2026-07': 2 };
  const cohorts = months.map((m, ci) => {
    const size = sizes[m] || 1;
    const horizon = months.length - ci;
    const retained = Array.from({ length: horizon }, (_, k) => {
      // Steep first-month drop, then a slow bleed — the usual shape.
      const pct = k === 0 ? 100 : Math.max(4, Math.round(100 * Math.pow(0.72, k) * (ci === 0 ? 1.05 : 0.9)));
      return { offset: k, m: months[ci + k], n: Math.round((size * pct) / 100), pct };
    });
    const still = retained[retained.length - 1];
    return { cohort: m, size, retained, still_active: still.n,
      still_active_pct: still.pct, months_observed: horizon, is_left_censored: ci === 0 };
  });
  const flow = months.map((m, i) => {
    const active = TREND[i]?.drivers ?? 0;
    const joined = sizes[m] || 0;
    const prev = i ? (TREND[i - 1]?.drivers ?? 0) : 0;
    /* The last month's leavers and new drivers are the two lists below (5 and
       2): the page prints both beside the flow and they must be one count. */
    const isLast = i === months.length - 1;
    const left = isLast ? 5 : i ? Math.max(0, prev + joined + 2 - active) : 0;
    const returning = i ? active - prev - joined + left : 0;
    return { m, active, joined, returning, left, net: i ? active - prev : null };
  });
  r.json({
    ok: true, months, current_month_excluded: '2026-08',
    cohorts, flow, last_complete_month: months[months.length - 1],
    stopped_last_month: drivers.slice(0, 5).map((name, i) => ({
      name, driver_ext_id: `drv-${i}`, months_active: 9 - i,
      platforms: i % 2 ? ['uber'] : ['bolt', 'uber'],
      possible_duplicate_of: i === 4 ? { name: `${name} Example`, driver_ext_id: 'drv-7' } : null,
      first_month: '2025-09', last_month: '2026-06', lifetime_bookings: 640 - i * 130 })),
    started_last_month: drivers.slice(5, 7).map((name, i) => ({
      name, driver_ext_id: `drv-${5 + i}`, bookings: 41 - i * 12, platforms: ['uber'], possible_duplicate_of: null })),
    tenure: { median_months_leavers: 3, median_months_so_far_stayers: 7, leavers: 121, stayers: 86,
      note: 'For drivers still working this is a lower bound: they have not finished. The two are kept apart '
        + 'because one average of both would count an unfinished run as a finished one.' },
    people_total: 207,
    records_total: 214, people_basis: null,
    caveat: 'A driver is active in a month when they took at least one booking in it. A platform’s own '
      + '"active" is not used: it can stay on for a year after the last trip.',
  });
});


/* ── rota gaps: where next month's work lands against who covers it ────── */
app.get('/api/capacity', (_, r) => {
  const cells = [];
  for (let dow = 0; dow < 7; dow++) {
    for (let h = 0; h < 24; h++) {
      // Evening peak, a pre-dawn airport wave, and busier weekends.
      const base = 4 + 26 * Math.exp(-((h - 19) ** 2) / 18) + 9 * Math.exp(-((h - 4) ** 2) / 6);
      const wk = dow === 5 || dow === 6 ? 1.45 : 1;
      const occ = Math.round(base * wk * 10) / 10;
      const drivers = Math.max(1, Math.round(occ / 3.4 * 10) / 10);
      const perDriver = Math.round((occ / drivers) * 100) / 100;
      // The projection runs a little ahead of the trailing window, so some
      // hours come out short and some spare.
      const expected = Math.round(occ * (1 + (dow === 6 || h === 19 ? 0.34 : h === 3 ? 0.22 : -0.06)) * 10) / 10;
      const needed = Math.round((expected / perDriver) * 10) / 10;
      cells.push({ dow, hour: h,
        observed_bookings: Math.round(occ * 12), occurrences_observed: h < 2 ? 3 : 12,
        bookings_per_occurrence: occ, drivers_per_occurrence: drivers,
        most_drivers_seen: Math.ceil(drivers) + 2, bookings_per_driver: perDriver,
        share_pct: +(occ / 900 * 100).toFixed(2),
        expected_month: Math.round(expected * 4.3), occurrences_next: 4,
        expected_per_occurrence: expected, drivers_needed: needed,
        driver_gap: Math.round((needed - drivers) * 10) / 10,
        thin: h < 2 });
    }
  }
  const short = cells.filter((c) => c.driver_gap >= 0.5 && !c.thin).sort((a, b) => b.driver_gap - a.driver_gap);
  const spare = cells.filter((c) => c.driver_gap <= -0.5 && !c.thin).sort((a, b) => a.driver_gap - b.driver_gap);
  r.json({
    ok: true, target_month: '2026-09', target_bookings: 9200, target_low: 6800, target_high: 11600,
    forecast_kind: 'forecast', window_days: 84,
    observed_bookings: cells.reduce((a, c) => a + c.observed_bookings, 0),
    /* An average week of the window: api/capacity_routes.js `week`. */
    week: (() => { const h = cells.reduce((a, c) => a + c.drivers_per_occurrence * c.occurrences_observed, 0) / 12;
      return { drivers: 40, driver_hours: +h.toFixed(1), hours_per_driver: +(h / 40).toFixed(1) }; })(),
    cells, shortfall: short.slice(0, 20), surplus: spare.slice(0, 20),
    totals: { drivers_needed_peak: Math.max(...cells.map((c) => c.drivers_needed)).toFixed(1),
      /* Smallest drivers-needed ÷ drivers-present over the grid. drivers_needed
         is drivers_now × (projected ÷ measured), so above 1 everywhere no cell
         can read spare and the page's "0 hours with people to spare" is
         arithmetic rather than a finding — see api/capacity_routes.js. This
         fixture keeps some hours below 1 so the ordinary wording is what the
         mock exercises. */
      min_need_ratio: +Math.min(...cells.filter((c) => c.drivers_per_occurrence > 0)
        .map((c) => c.drivers_needed / c.drivers_per_occurrence)).toFixed(3),
      cells_short: short.length, cells_spare: spare.length, cells_thin: cells.filter((c) => c.thin).length },
    caveat: 'Drivers needed is the bookings expected in an hour divided by what that hour\u2019s own drivers have been doing. '
      + 'It is not a limit on what a driver can do: a quiet hour makes its drivers look slow, and a busy one makes them look fast.',
  });
});

/* ── unit economics ───────────────────────────────────────────────────────
   The two ledgers the first screen is built from. Deliberately not tidy: the
   shapes that break a render are the ones production has and a fixture usually
   does not, so this carries a car that earned nothing while its papers are
   current, a car the tracker watched drive with no booking behind it, a car
   with no position at all, a driver who drove and was never paid, and a person
   holding two accounts. Every rate with no denominator is null rather than
   zero, which is what the page renders as an em-dash with a reason. */
const uWindowDays = 30;
const uAssets = plates.map((pl, i) => {
  const still = i === 7;                       // never moved, papers current
  const movedUnpaid = i === 6;                 // tracker saw it drive, nothing paid
  const bookings = still || movedUnpaid ? 0 : 470 - i * 44;
  const km = still || movedUnpaid ? null : 6100 - i * 420;
  const daysEarning = still || movedUnpaid ? 0 : 27 - i;
  const daysMoved = still ? 0 : movedUnpaid ? 12 : 27 - i;
  const payouts = still || movedUnpaid ? null : 15800 - i * 1100;
  const fares = i % 3 === 0 && !still && !movedUnpaid ? 900 - i * 40 : null;
  const money = payouts == null && fares == null ? null : (payouts || 0) + (fares || 0);
  const rt = (a, b) => (b > 0 && a != null ? Math.round((a / b) * 100) / 100 : null);
  return {
    plate: pl, fleet_id: i % 3 ? 'ecosine' : 'egari',
    /* The directory's own rule: car 3 has no VIN there. */
    in_service: i !== 3,
    make: vehSpec[i][0], model: vehSpec[i][1], year: vehSpec[i][2],
    bookings, telematics_journeys: movedUnpaid ? 38 : Math.round(bookings * 1.3),
    km, measured_bookings: Math.round(bookings * 0.9),
    days_earning: daysEarning, days_moved: daysMoved,
    idle_days: uWindowDays - daysMoved, window_days: uWindowDays,
    drivers: still || movedUnpaid ? 0 : 1 + (i % 3),
    /* Beside the payouts, because api/economics_routes.js emits the
     statement net now: the payout is the bank side and no longer the
     basis most of the money is counted on. */
    money, fares, payouts, statement_net: payouts, attributed: payouts,
    money_platforms: money == null ? [] : (fares ? ['hotel', 'uber'] : ['uber']),
    aed_per_earning_day: rt(money, daysEarning),
    aed_per_km: rt(money, km),
    aed_per_booking: rt(money, bookings),
    forgone_at_own_rate: daysEarning && money
      ? Math.round((money / daysEarning) * (uWindowDays - daysMoved)) : null,
    /* alert_km, not km: the safety rate is measured over the days the alert
       feed covered and the money rates over the whole window, so the two
       denominators differ and both are on the row. */
    alerts: 120 - i * 11, alert_km: Math.round(km * 0.73),
    alerts_per_100km: rt((120 - i * 11) * 100, Math.round(km * 0.73)),
    alerts_per_100km_absent: null,
    /* The hardware half, kept out of the rate beside it. */
    device_alerts: i === 4 ? 27 : 0,
    any_even_split: i === 2,
    soonest_expiry: new Date(Date.now() + (i === 1 ? -12 : 5 + i * 14) * 864e5).toISOString(),
    doc_days_left: i === 1 ? -12 : 5 + i * 14,
    last_trip: bookings ? new Date(Date.now() - i * 72e5).toISOString() : null,
    /* The whole-record fold, which is the only thing that can tell a car that
       stopped earning from one that never started. The still row (i === 7) has
       never earned; the moved-unpaid row (i === 6) earned before the window
       and stopped, which is the case the panel could not distinguish. */
    last_booking_ever: bookings || still ? null
      : new Date(Date.now() - 240 * 864e5).toISOString(),
    /* null for a car that worked in the window — the fold is only asked of the
       cold plates, so a zero there would be a number nobody took. */
    bookings_ever: bookings ? null : (still ? 0 : 1830),
    days_since_last_booking: bookings || still ? null : 240,
    last_fix: i === 5 ? null : new Date(Date.now() - i * 6e4).toISOString(),
    stale: i === 7, status: i % 3 === 0 ? 'Engaged' : 'Active',
    // One vehicle with no position at all, so the map's own caption is exercised.
    lat: i === 5 ? null : rnd(25.05, 25.30), lng: i === 5 ? null : rnd(55.10, 55.42),
    current_driver: still || movedUnpaid ? null : drivers[i],
    current_driver_id: still || movedUnpaid ? null : 'drv-' + i,
    driver_as_of: new Date().toISOString(),
    band: money ? 'earning' : daysMoved > 0 ? 'moved_unpaid' : 'still',
  };
}).sort((a, b) => (b.money ?? 0) - (a.money ?? 0));

const splitMocks = mountSplitMocks(app, { plates, drivers, windowDays: uWindowDays, dayISO });
app.get('/api/economics/assets', (req, r) => {
  const sum = (f) => Math.round(uAssets.reduce((a, x) => a + (Number(f(x)) || 0), 0) * 100) / 100;
  const money = sum((x) => x.money);
  const earningDays = uAssets.reduce((a, x) => a + x.days_earning, 0);
  const km = sum((x) => x.km);
  const bookings = uAssets.reduce((a, x) => a + x.bookings, 0);
  r.json(splitMocks.onNet(req, {
    window: [dayISO(uWindowDays), dayISO(0)], window_days: uWindowDays,
    alert_coverage: alertCoverage(uWindowDays),
    /* FIXLIST V3: days a car moved that only CABMAN saw (above walking pace),
       carried beside days_moved. Zero here: every fixture car's movement is
       on its FMS journeys. */
    rows: uAssets.map((x) => ({ cab_days_moved: 0, fares_uber_fee: null, ...x })),
    by_platform: [
      { platform: 'uber', bookings: Math.round(bookings * 0.92), priced_bookings: 0, booking_days: 30,
        chargeable_bookings: Math.round(bookings * 0.82), uncharged_bookings: Math.round(bookings * 0.10),
        fares: null, uber_fees: null, uber_fee_bookings: 0, uber_fee_scope_priced: 0,
        km: Math.round(km * 0.94), payouts: sum((x) => x.payouts), payout_days: 30,
        vehicles: 6, basis: 'payout',
        basis_note: 'net payout, after the platform commission — this channel reports no fare at all',
        money: sum((x) => x.payouts), aed_per_km: 2.74, best: sum((x) => x.payouts),
        /* The statement net rides on these rows now, because the route emits
           it beside the payouts it no longer counts most of the money on. */
        statement_net: sum((x) => x.payouts),
        fare_coverage_pct: 0, payout_coverage_pct: 100, payout_coverage_days: 30,
        payout_coverage_base: 30 },
      { platform: 'hotel', bookings: Math.round(bookings * 0.08),
        priced_bookings: Math.round(bookings * 0.08), booking_days: 22, fares: sum((x) => x.fares),
        uber_fees: null, uber_fee_bookings: 0, uber_fee_scope_priced: 0,
        chargeable_bookings: Math.round(bookings * 0.08), uncharged_bookings: 0,
        km: Math.round(km * 0.06), payouts: null, payout_days: 0, vehicles: 3, basis: 'fares',
        basis_note: 'fares reported on every booking', money: sum((x) => x.fares), aed_per_km: 9.42,
        statement_net: null,
        best: sum((x) => x.fares), fare_coverage_pct: 100, payout_coverage_pct: null,
        payout_coverage_days: null, payout_coverage_base: null },
    ],
    totals: {
      vehicles: uAssets.length,
      earning: uAssets.filter((x) => x.band === 'earning').length,
      moved_unpaid: uAssets.filter((x) => x.band === 'moved_unpaid').length,
      still: uAssets.filter((x) => x.band === 'still').length,
      idle_but_documented: uAssets.filter((x) => !x.money && x.doc_days_left >= 0).length,
      money, fares: sum((x) => x.fares), payouts: sum((x) => x.payouts), fares_uber_fee: null,
      attributed: sum((x) => x.attributed),
      km, bookings,
      earning_vehicle_days: earningDays,
      idle_vehicle_days: uAssets.reduce((a, x) => a + x.idle_days, 0),
      aed_per_earning_day: Math.round((money / earningDays) * 100) / 100,
      aed_per_km: Math.round((money / km) * 100) / 100,
      aed_per_booking: Math.round((money / bookings) * 100) / 100,
      forgone_at_own_rate: sum((x) => x.forgone_at_own_rate),
      unplaced_payouts: 9140.22, unplaced_pct: 8.4, unplaced_note: null,
    },
    coverage: {
      first_payout_day: '2026-02-06', last_payout_day: dayISO(0),
      unpayable_bookings: 0, unpayable_days: 0,
      note: 'Bank payouts exist from 2026-02-06. The Uber earnings API serves nothing earlier, so '
        + 'bookings before that date carry no money and never will.',
    },
  }, 'assets'));
});

app.get('/api/economics/drivers', (req, r) => {
  const rt = (a, b) => (b > 0 && a != null ? Math.round((a / b) * 100) / 100 : null);
  const rows = [
    ...drivers.map((name, i) => {
      const unpaid = i === 5;                  // drove all month, no statement reaches them
      const bookings = 420 - i * 37;
      const daysWorked = 26 - i;
      const km = 5400 - i * 380;
      const payouts = unpaid ? null : 14200 - i * 900;
      const fares = i % 3 === 0 ? 640 - i * 30 : null;
      const money = payouts == null && fares == null ? null : (payouts || 0) + (fares || 0);
      return {
        key: 'p:' + (100 + i), driver_ext_id: 'drv-' + i, driver_name: name,
        ids: i % 3 === 0 ? ['drv-' + i, 'y-' + i] : ['drv-' + i],
        accounts: i % 3 === 0 ? 2 : 1,
        platforms: i % 3 === 0 ? ['uber', 'yango'] : ['uber'],
        fleet_id: i % 3 ? 'ecosine' : 'egari',
        /* The CHOSEN halves, which add to `money` — a channel reporting both
           a fare and a payout contributes to one of them, never both. The raw
           sums keep their own names beside them. */
        /* Beside the payouts, because api/economics_routes.js emits the
       statement net now: the payout is the bank side and no longer the
       basis most of the money is counted on. */
      money, payouts, fares, fares_uber_fee: null, statement_net: payouts,
        /* CAL-M1b: the running Uber week valued from the person's trips; none here. */
        open_week_from_trips: null,
        money_platforms: [payouts != null ? 'uber' : null,
          fares != null ? 'hotel' : null].filter(Boolean),
        money_basis: [payouts != null ? 'uber: payout' : null,
          fares != null ? 'hotel: fares' : null].filter(Boolean).join(', ') || null,
        attributed_payouts: payouts, reported_fares: fares,
        cash: i % 2 ? 320 + i * 40 : null,
        bookings, completed: Math.round(bookings * 0.95),
        completion_pct: 97 - i, km, vehicles: 1 + (i % 2),
        plates: [{ plate: plates[i % plates.length], days: daysWorked }]
          .concat(i % 2 ? [{ plate: plates[(i + 3) % plates.length], days: 4 }] : []),
        days_worked: daysWorked, payout_days: unpaid ? 0 : daysWorked,
        idle_days: uWindowDays - daysWorked, window_days: uWindowDays,
        aed_per_day_worked: rt(money, daysWorked),
        aed_per_booking: rt(money, bookings),
        aed_per_km: rt(money, km),
        bookings_per_day: rt(bookings, daysWorked),
        // Uber reports no online hours at all, so this is null for everyone the
        // fleet actually runs on. The column says why rather than showing 0.
        aed_per_hour_online: null, hours_online: null,
        /* Ours, from the supplier session rather than a payout statement. The
           last two rows leave it NULL on purpose: availability is collected
           from a 31-day window, so a fixture where every driver has it would
           stop the renderer ever meeting the case it has to handle. */
        measured_hours_online: i < 4 ? rt(180 - i * 12, 1) : null,
        measured_idle_h: i < 4 ? rt(148 - i * 11, 1) : null,
        availability_days: i < 4 ? 24 : 0,
        aed_per_measured_hour: i < 4 ? rt(money, 180 - i * 12) : null,
        /* alert_km, not km: the safety rate is over the days the alert feed
           covered and the money rates are over the whole window. */
        alerts: i === 4 ? 0 : 40 - i * 3, alert_km: Math.round(km * 0.73),
        /* Row 4 is the shape this column got wrong: a driver whose cars are on
           no telematics feed, so the numerator is empty while the trip table
           supplies a full denominator. It printed a confident 0 — 26 of 309
           production rows did at days=30 — and sorting the column ranked
           exactly those people the safest in the fleet. telematics_journeys is
           what tells that apart from a clean record. */
        telematics_journeys: i === 4 ? 0 : 210 - i * 15,
        alerts_per_100km: i === 4 ? null : rt((40 - i * 3) * 100, Math.round(km * 0.73)),
        device_alerts: i === 2 ? 15 : 0,
        alerts_per_100km_absent: i === 4
          ? 'not measured — no telematics journey was recorded here in this window, so the '
            + 'feed that raises these events never saw this vehicle'
          : null,
        state: i === 3 ? 'suspended' : 'active',
        platform_state: i === 3 ? 'suspended' : 'active', can_earn: i !== 3,
        licence_expires: '2026-11-30', licence_days_left: i === 1 ? -12 : 40 + i * 9,
        last_trip: new Date(Date.now() - i * 36e5).toISOString(),
        set_aside_fares: null, set_aside_fare_bookings: null,
        band: money ? 'earning' : 'drove_unpaid',
      };
    }),
    /* On the books, no trip and no money — the row a ledger built from the trip
       table can never contain. */
    { key: 'id:drv-idle', driver_ext_id: 'drv-idle', driver_name: 'Saeed Al Mansoori', ids: ['drv-idle'], accounts: 1,
      platforms: [], fleet_id: 'ecosine', money: null, payouts: null, fares: null, cash: null,
      bookings: 0, completed: 0, completion_pct: null, km: null, vehicles: 0, plates: [],
      days_worked: 0, payout_days: 0, idle_days: uWindowDays, window_days: uWindowDays,
      aed_per_day_worked: null, aed_per_booking: null, aed_per_km: null, bookings_per_day: null,
      aed_per_hour_online: null, hours_online: null,
      measured_hours_online: null, measured_idle_h: null, availability_days: 0,
      aed_per_measured_hour: null, alerts: 0, alert_km: null, alerts_per_100km: null,
      /* null, not 0: no custody row places this person in a car at all, which
         is a different absence from "the feed never saw their car". */
      telematics_journeys: null, device_alerts: 0,
      alerts_per_100km_absent: 'no distance was measured in a car the alert feed watched, on the days it covered',
      state: 'active', platform_state: 'active', can_earn: true,
      licence_expires: '2026-06-01', licence_days_left: -81, last_trip: null,
      set_aside_fares: null, set_aside_fare_bookings: null, band: 'idle' },
  ].sort((a, b) => (b.money ?? 0) - (a.money ?? 0));
  const sum = (f) => Math.round(rows.reduce((a, x) => a + (Number(f(x)) || 0), 0) * 100) / 100;
  const money = sum((x) => x.money);
  const worked = rows.reduce((a, x) => a + x.days_worked, 0);
  const bookings = rows.reduce((a, x) => a + x.bookings, 0);
  r.json(splitMocks.onNet(req, {
    window: [dayISO(uWindowDays), dayISO(0)], window_days: uWindowDays,
    alert_coverage: alertCoverage(uWindowDays), rows,
    totals: {
      people: rows.length,
      earning: rows.filter((x) => x.band === 'earning').length,
      drove_unpaid: rows.filter((x) => x.band === 'drove_unpaid').length,
      idle: rows.filter((x) => x.band === 'idle').length,
      money_unstated: 0, set_aside_fares: null,
      money, payouts: sum((x) => x.payouts), fares: sum((x) => x.fares), fares_uber_fee: null,
      bookings, km: sum((x) => x.km), worked_days: worked,
      aed_per_day_worked: Math.round((money / worked) * 100) / 100,
      aed_per_booking: Math.round((money / bookings) * 100) / 100,
      aed_per_km: Math.round((money / sum((x) => x.km)) * 100) / 100,
      measured_hours_online: sum((x) => x.measured_hours_online || 0),
      measured_idle_h: sum((x) => x.measured_idle_h || 0),
      aed_per_measured_hour: Math.round((money / Math.max(1, sum((x) => x.measured_hours_online || 0))) * 100) / 100,
      people_with_availability: rows.filter((x) => x.measured_hours_online).length,
      people_with_hours: 0,
      hours_note: 'No platform on this fleet reports online hours, so there is no hourly rate to compute.',
    },
    coverage: {
      first_payout_day: '2026-02-06', last_payout_day: dayISO(0),
      unpayable_bookings: 0, unpayable_days: 0,
      note: 'Bank payouts exist from 2026-02-06. The Uber earnings API serves nothing earlier, so '
        + 'bookings before that date carry no money and never will.',
    },
  }, 'drivers'));
});

// Anything not fixtured above answers with an empty list rather than a 404,
// so a new page renders its own empty state instead of the view error box.
/* ── the driver ledger ─────────────────────────────────────────────────────
   Enough of it to render #deposits in a browser at both widths. The figures
   are chosen to exercise the three states the page must tell apart, because a
   fixture where everything is measurable proves only the easy half:

     a person with a cash position and an exposure under the line
     a person over the line
     a person whose cash has never been stated, whose exposure is therefore
       NOT a number — the case that must render a dash with a reason and never
       a confident low percentage
*/
/* ONE DRIVER, ADDRESSED BY ACCOUNT. The driver pages carry a provider id and
   the ledger keys on a person, so both read endpoints take ext_id — and an
   account that resolves to nobody must answer EMPTY WITH A REASON rather than
   falling through to the whole fleet, which is what a `$3 IS NULL OR` filter
   does with a null person. A fixture that only ever asks about the fleet
   cannot tell those two apart. */
const LEDGER_ACCOUNTS = { 'U-TARIQ': 1, 'U-SELIM': 2 };
const ledgerAbsent = 'nothing has ever been recorded against this driver on the money ledger, '
  + 'so they have no record here. A record is created by the first entry made against them — '
  + 'an advance, a deposit, a salary or a starting balance — and not by opening this page.';

/* THE STATEMENT — GET /api/driver/register.
   ─────────────────────────────────────────────────────────────────────────
   Deliberately shaped so a page that got the CASH RULE wrong renders visibly
   wrong against it. The operator's rule, 2026-09-22: a cash fare is the
   driver's money from the moment they take it, and only a hand-in reduces it.

   So the fixture carries one cash trip whose PAYMENTS figure exceeds its fare
   (67.13 taken on a 29.83 ride — the shape measured on production, where a
   Salik gate the rider paid in cash at the window is inside the cash and
   outside the fare), one card trip that moves NOTHING and must render its
   reason rather than a blank, one cancelled booking with a different reason
   again, and a hand-in that brings the running cash down.

   The opening is STATED here, because the absent case is covered by
   LEDGER_ACCOUNTS: an account with no ledger record gets the empty answer and
   a page must not start a balance at nought for it. */
const REGISTER_LINES = [
  { kind: 'trip', on: '2026-08-25', at: '2026-08-25T09:12:00Z', platform: 'uber',
    ref: 'trip-a', plate: 'L45227', detail: 'Gate Avenue - DIFC - Dubai - United Arab Emirates', area: 'DIFC', fare: 29.83,
    cash_in: 67.13, cash_basis: 'payments_report', payment_type: 'cash',
    outcome: 'completed', amount: null, type_code: null, book: 'earning',
    ledger: false, verification: false, no_movement_reason: null,
    running_taken: 117, running_cash: 267.13, running_owed: 1000 },
  { kind: 'fee', on: '2026-08-25', at: '2026-08-25T09:12:00Z', platform: 'uber',
    ref: 'trip-a', plate: 'L45227', detail: 'commission on the fare above',
    fare: null, cash_in: null, amount: 7.46, type_code: 'service_fee', book: 'fee',
    ledger: false, verification: false, no_movement_reason: null,
    running_taken: 167, running_cash: 267.13, running_owed: 1000 },
  { kind: 'trip', on: '2026-08-26', at: '2026-08-26T10:30:00Z', platform: 'uber',
    ref: 'trip-b', plate: 'L45227', detail: 'Cluster D - Jumeirah Lake Towers - Dubai - United Arab Emirates', area: 'Jumeirah Lake Towers', fare: 100.53,
    cash_in: null, cash_basis: null, payment_type: 'braintree', outcome: 'completed',
    amount: null, type_code: null, book: 'earning', ledger: false, verification: false,
    no_movement_reason: 'the rider paid the platform, so nothing changed hands with the '
      + 'driver on this trip. The fare is shown because it happened, not because it moved '
      + 'a balance.',
    running_taken: 217, running_cash: 267.13, running_owed: 1000 },
  { kind: 'trip', on: '2026-08-27', at: '2026-08-27T08:00:00Z', platform: 'uber',
    ref: 'trip-c', plate: 'L45227', detail: 'Terminal 3 - Dubai International Airport - Dubai - United Arab Emirates', area: 'Dubai International Airport', fare: null,
    cash_in: null, cash_basis: null, payment_type: 'cash', outcome: 'not_completed',
    amount: null, type_code: null, book: 'earning', ledger: false, verification: false,
    no_movement_reason: 'this booking did not complete, so no fare was charged and nothing '
      + 'changed hands',
    running_taken: 267, running_cash: 267.13, running_owed: 1000 },
  { kind: 'ledger', on: '2026-08-28', at: '2026-08-28T00:00:00Z', platform: 'uber',
    ref: '9001', plate: null, detail: 'Cash handed in', fare: null, cash_in: null,
    amount: -150, type_code: 'cash_deposit', book: 'cash', ledger: true,
    note: 'handed to the office', entered_by: 'ahsan', receipt_sha: 'd'.repeat(64),
    receipt: { sha256: 'd'.repeat(64), held: true, expired: false,
      expires_on: '2027-08-28', absent_reason: null },
    entry_source: 'manual', entry_id: 9001, reverses_id: null, corrected_by: null, verification: false, no_movement_reason: null,
    running_taken: 317, running_cash: 117.13, running_owed: 1000 },
  { kind: 'ledger', on: '2026-08-29', at: '2026-08-29T00:00:00Z', platform: 'uber',
    ref: '9002', plate: null, detail: 'Cash advance', fare: null, cash_in: null,
    amount: 500, type_code: 'cash_advance', book: 'advance', ledger: true,
    note: 'requested for rent', entered_by: 'ahsan', receipt_sha: 'e'.repeat(64),
    /* PAST ITS RETENTION. Held until a date and no longer served — the state
       that used to render a live link to a file the API answers 410 for. */
    receipt: { sha256: 'e'.repeat(64), held: false, expired: true,
      expires_on: '2025-01-31',
      absent_reason: 'a photograph was held until 2025-01-31, which is past its twelve-month '
        + 'retention, so this system no longer serves it. The entry is permanent and still '
        + 'records that one was taken.' },
    entry_source: 'manual', entry_id: 9002, reverses_id: null, corrected_by: null, verification: false, no_movement_reason: null,
    running_taken: 367, running_cash: 117.13, running_owed: 1500 },
  /* A REPAYMENT, so the sign column has something to prove. Money coming back
     moves the owed balance the other way and must be distinguishable at a
     glance from an advance — a column of magnitudes would make the two read
     the same, which is the one thing a reader of this table is doing. */
  { kind: 'ledger', on: '2026-08-30', at: '2026-08-30T00:00:00Z', platform: 'uber',
    ref: '9003', plate: null, detail: 'Repayment', fare: null, cash_in: null,
    amount: -1000, type_code: 'repayment', book: 'advance', ledger: true,
    note: 'paid back by transfer', entered_by: 'ahsan', receipt_sha: null,
    receipt: { sha256: null, held: false, expired: false, expires_on: null,
      absent_reason: 'no photograph is attached to this entry' },
    entry_source: 'manual', entry_id: 9003, reverses_id: null, corrected_by: null, verification: false, no_movement_reason: null,
    running_taken: 417, running_cash: 117.13, running_owed: 500 },
];

app.get('/api/driver/register', (req, r) => {
  const ext = String(req.query.ext_id || req.query.id || '');
  const person = String(req.query.person || '');
  /* THE STATUSES ARE THE REAL ROUTE'S, because test/reachability.test.mjs
     enforces one rule over every driver page — an id nobody has is a 404 — and
     a fixture that answered 200 would let a page ship that cannot tell "no
     such driver" from "a driver with an empty register". */
  if (!ext && !person) {
    return r.status(400).json({ from: null, to: null, person_id: null, name: null,
      accounts: [], opening: null, carried_in: null, lines: [], totals: null, shown: 0,
      of: 0, truncated: false, error: 'this register needs one driver',
      absent_reason: 'no driver was named. A register is about one person; there is no '
        + 'fleet-wide version of it, because a running balance over everybody is not a '
        + 'balance of anything.' });
  }
  /* THE REGISTER IS NOT GATED ON THE LEDGER, and this fixture used to gate it
     on LEDGER_ACCOUNTS — which is how the page shipped with an early return
     that showed a driver with no ledger record NONE of their statement.
     Measured on production 2026-09-22: person 202 has zero ledger rows and 241
     statement lines. The real route 404s only for an id NOBODY has, and
     answers for any driver with work. So does this now: U-NOBODY is a driver
     the directory knows, so it gets a statement with no ledger lines in it. */
  if (ext && ext === 'U-VOID') {
    return r.status(404).json({ from: null, to: null, person_id: null, name: null,
      accounts: [], opening: null, carried_in: null, lines: [], totals: null, shown: 0,
      of: 0, truncated: false, error: 'no such driver', absent_reason: ledgerAbsent });
  }
  if (ext && !LEDGER_ACCOUNTS[ext]) {
    /* A real driver with no ledger record: trips and commission only, both
       balances absent with their own reasons. This is the production shape. */
    const trips = REGISTER_LINES.filter((l) => !l.ledger)
      .map((l) => ({ ...l, running_cash: null, running_owed: null }));
    return r.json({
      from: '2026-08-01', to: '2026-08-31', person_id: null, name: null,
      accounts: [{ platform: 'uber', external_id: ext, display_name: null, basis: 'account' }],
      opening: { cash: null, cash_on: null,
        cash_absent_reason: 'no opening cash position has been stated for this person, so the '
          + 'cash column is a running change and not a balance. It is not zero: it is a figure '
          + 'nobody has counted.',
        owed: null, owed_on: null,
        owed_absent_reason: 'no opening balance has been carried in for this person.' },
      carried_in: { cash: null, owed: null, why: 'no opening, so nothing to carry.' },
      /* THE WINDOWED HALF, with TWO OF THE THREE CASH TERMS ABSENT — which is
         the production shape: driver_ledger holds zero rows fleet-wide
         (measured 2026-09-22, all 347 people), so a composed cash figure is
         cash fares alone and has to say so rather than print the other two as
         nought. */
      over_window: {
        from: '2026-08-01', to: '2026-08-31',
        earned: null, earning_days: 0, earning_accounts: 0,
        earned_basis: 'the platform\'s own statement net where a channel filed one, and the '
          + 'summed per-trip fares where it did not',
        earned_days_from_statement: 0, earned_days_from_fares: 0, earned_days_unreported: 0,
        earned_period_days: null, bank_payout: null,
        statement_gross: null, statement_fees: null, statement_cash: null,
        by_account: [], accounts_silent: [],
        earned_absent_reason: 'no channel of this person\'s reported money between these '
          + 'dates — neither a platform statement nor a priced booking. That is a gap in what '
          + 'reached us for this window, not a statement that they earned nothing.',
        cash_taken: 67.13,
        cash_taken_terms: { cash_fares: 67.13, cash_fare_trips: 1,
          cash_advance: 0, cash_advance_rows: 0,
          cash_deposit: 0, cash_deposit_rows: 0, deposit_is_already_negative: true,
          card_paid: 0, card_paid_from: '2026-08-01', card_absent_reason: null },
        cash_taken_means: 'cash fares over this window. No cash advance and no deposit is '
          + 'recorded between these dates, so there is nothing to add or take off — this is '
          + 'what the trips put in their hand, not a balance net of hand-ins nobody has '
          + 'entered.',
      },
      totals: { fares: 130.36, cash_in: 67.13, fees: 7.46, ledger_advance: 0,
        ledger_deduction: 0, ledger_cash: 0, ledger_pay: 0, over_the_window: true,
        excludes_verification: true,
        fares_are_not_earnings: 'fares is what riders were charged on these trips.' },
      shown: trips.length, of: trips.length, truncated: false, lines: trips,
      absent_reason: null,
    });
  }
  return r.json({
    from: '2026-08-01', to: '2026-08-31',
    person_id: LEDGER_ACCOUNTS[ext] || 1, name: 'Tariq Mahmood',
    accounts: [{ platform: 'uber', external_id: ext || 'U-TARIQ',
      display_name: 'Tariq Mahmood', basis: 'register' }],
    opening: { cash: 200, cash_on: '2026-07-31', cash_absent_reason: null,
      owed: 1000, owed_on: '2026-07-31', owed_absent_reason: null },
    carried_in: { cash: 200, owed: 1000,
      why: 'what each balance stood at the day before this window opened.' },
    /* ALL THREE TERMS PRESENT, so the composed figure and its caption are
       exercised: 67.13 of cash fares, plus 500 advanced, less 150 handed back
       = 417.13. The deposit is stored NEGATIVE, as driver_ledger stores it, so
       the sum adds it — a fixture that carried +150 here would let a sign
       error through the browser test. */
    over_window: {
      from: '2026-08-01', to: '2026-08-31',
      earned: 1204.55, earning_days: 12, earning_accounts: 1,
      earned_basis: 'the platform\'s own statement net where a channel filed one, and the '
        + 'summed per-trip fares where it did not — what the work earned, before it is split '
        + 'into cash in hand and a bank transfer',
      earned_days_from_statement: 9, earned_days_from_fares: 3, earned_days_unreported: 0,
      earned_period_days: 1,
      /* The bank side, SMALLER, as it really is — net of commission and of the
         cash the driver already holds. A fixture where the two matched would
         let a regression onto the payout column pass unseen. */
      bank_payout: 980.10, statement_gross: 1560.00, statement_fees: 355.45,
      statement_cash: 120.00,
      /* Four accounts, TWO of them silent — the production shape: Bolt has
         never filed a per-driver payout row and neither has the hotel
         channel. */
      by_account: [
        { platform: 'uber', ext_id: 'U-TARIQ', money: 1204.55, money_days: 12, from_fares: 3,
          silent_reason: null },
        { platform: 'bolt', ext_id: 'B-TARIQ', money: null, money_days: 0, from_fares: 0,
          silent_reason: 'nothing this channel reported reached these dates for this account. '
            + 'Their bolt work is not inside the income figure above — it is missing from it, '
            + 'which is not the same as their having earned nothing on it.' },
      ],
      accounts_silent: ['bolt'],
      earned_absent_reason: null,
      cash_taken: 417.13,
      cash_taken_terms: { cash_fares: 67.13, cash_fare_trips: 1,
        cash_advance: 500, cash_advance_rows: 1,
        cash_deposit: -150, cash_deposit_rows: 1, deposit_is_already_negative: true,
        card_paid: 0, card_paid_from: '2026-08-01', card_absent_reason: null },
      cash_taken_means: 'cash fares over this window, plus cash advanced to them, less what '
        + 'they handed back. A flow over these dates — not what they are holding today.',
    },
    totals: { fares: 130.36, cash_in: 67.13, fees: 7.46, ledger_advance: -500,
      ledger_deduction: 0, ledger_cash: -150, ledger_pay: 0,
      over_the_window: true, excludes_verification: true,
      fares_are_not_earnings: 'fares is what riders were charged on these trips. What the '
        + 'driver earned is the fare less the platform\'s commission, and what the platform '
        + 'reports on its statement is a third figure again. The three never agree and are '
        + 'never summed.' },
    shown: REGISTER_LINES.length, of: REGISTER_LINES.length, truncated: false,
    lines: REGISTER_LINES, absent_reason: null,
  });
});

app.get('/api/ledger/exposure', (req, r) => {
  const ext = String(req.query.ext_id || '');
  if (ext && !LEDGER_ACCOUNTS[ext]) {
    return r.json({ from: null, to: null, person_id: null, people: [], settled_days: null,
      policy: null, policy_absent_reason: null,
      summary: { people: 0, measurable: 0, not_measurable: 0, over_policy: 0,
        fleet_ratio: null, fleet_ratio_reason: 'exposure is a per-person measure by instruction.' },
      absent_reason: ledgerAbsent });
  }
  const full = LEDGER_FLEET_EXPOSURE;
  if (!ext) return r.json(full);
  const one = full.people.filter((p) => p.person_id === LEDGER_ACCOUNTS[ext]);
  return r.json({ ...full, person_id: LEDGER_ACCOUNTS[ext],
    resolved_from: `account:uber:${ext}`, absent_reason: null,
    people: one,
    summary: { ...full.summary, people: one.length,
      measurable: one.filter((p) => p.exposure_pct != null).length,
      not_measurable: one.filter((p) => p.exposure_pct == null).length } });
});

const LEDGER_FLEET_EXPOSURE = ({
  from: null, to: null,
  /* THE SAME KEYS THE REAL ROUTE ANSWERS, INCLUDING THE NULL ONES.
     test/mockapi.test.mjs compares the fixture's shape against the live API and
     caught these three missing — which is the whole reason it exists: a fixture
     that answers a narrower shape than production lets a page ship reading a
     field the mock never had, and the browser tests pass all the way to a
     deploy. `person_id` and `resolved_from` are null on a fleet-wide read and
     filled when one is asked about by account; `absent_reason` is null unless
     an account resolved to nobody. */
  person_id: null, resolved_from: null, absent_reason: null,
  /* Which days came from the cash_fare_day roll-up and when it counted them
     (AUD-2b): days before `before` from the roll-up, the last 14 rebuilt each
     quarter hour, older ones at the last full pass; null while the live read
     answers (no full pass in 36 hours). */
  settled_days: { before: '2026-09-20', recent_counted_at: '2026-09-22T08:15:03.000Z', older_counted_at: '2026-09-21T22:41:10.000Z' },
  policy: { pct: 35, effective_from: '2026-01-01', set_by: 'ahsan', note: 'opening policy' },
  policy_absent_reason: null,
  summary: { people: 3, measurable: 2, not_measurable: 1, over_policy: 1,
    fleet_ratio: null,
    fleet_ratio_reason: 'exposure is a per-person measure by instruction.' },
  basis: 'both halves fold on one key',
  people: [
    { person_id: 1, name: 'Tariq Afzal Said Afzal', cash_rule: 'deposit_all',
      ext_id: 'U-TARIQ', link_platform: 'uber',
      accounts: 2, accounts_with_revenue: 2,
      owes: {
        /* ALWAYS PRESENT, even where cash-in-hand is not: the trips measure it
           and nobody has to type anything. */
        cash_taken: 18136.69, cash_taken_trips: 120,
        cash_taken_from: '2024-12-28', cash_taken_to: '2026-09-22',
        /* CARD-3b: the ceiling less what card settled of the fares from 1 Aug. */
        cash_taken_gross: 18636.69, cash_taken_card: 500, cash_taken_card_from: '2026-08-01', cash_taken_card_absent_reason: null,
        cash_taken_means: 'every cash fare on record went into this driver\'s hand. It is a '
          + 'CEILING on what they could still be holding, not a balance.', advance: 2500, deduction: 0, cash: 1000, cash_absent_reason: null,
        /* EVERY TERM, because the cash figure is the one number on the money
           pages that is DERIVED rather than recorded, and the derivation is
           where it goes wrong. A fixture carrying only the total cannot tell a
           page that shows the terms from one that asks a reader to trust a
           number it will not explain. */
        cash_basis: { opening: 400, opening_on: '2026-01-01',
          collected_since: 2100, collected_trips: 31, collected_unpriced_trips: 0,
          handed_in_since: 1500, handed_in_entries: 4, is_a_floor: false,
          floor_reason: null,
          from: 'an opening position stated by the accounts team, plus fares on cash-marked '
            + 'trips since that date over this person\'s accounts, minus deposits recorded '
            + 'since.' },
        total: 3500, total_absent_reason: null },
      pay_book: -3500, earned: 10000, earned_basis: 'what the work generated on every platform: Uber\'s statement net, after Uber\'s fee; Bolt, hotel and Yango trips at their prices, before any commission they did not report', earned_absent_reason: null, earning_days: 21,
      exposure_pct: 35, exposure_absent_reason: null, policy_pct: 35, over_policy: false,
      verdict: 'within the 35% line', last_entry: '2026-09-15' },
    { person_id: 2, name: 'Mohammed Selim Shafiqur Rahman', cash_rule: 'net_against_pay',
      ext_id: 'U-SELIM', link_platform: 'uber',
      accounts: 1, accounts_with_revenue: 1,
      owes: { advance: 2000, deduction: 300, cash: 500, cash_absent_reason: null,
        total: 2800, total_absent_reason: null },
      pay_book: 0, earned: 5000, earned_basis: 'what the work generated on every platform: Uber\'s statement net, after Uber\'s fee; Bolt, hotel and Yango trips at their prices, before any commission they did not report', earned_absent_reason: null, earning_days: 19,
      exposure_pct: 56, exposure_absent_reason: null, policy_pct: 35, over_policy: true,
      verdict: 'over the 35% line — an override is needed. Nothing is blocked: the approval '
        + 'flow arrives with user management.', last_entry: '2026-09-18' },
    { person_id: 3, name: 'Siyad Kallyanathoppil Paramba', cash_rule: null,
      /* No account at all — the first-week salary advance case. entity() must
         degrade to plain text rather than emit a broken link. */
      ext_id: null, link_platform: null,
      accounts: 1, accounts_with_revenue: 1,
      owes: { advance: 2000, deduction: 0, cash: null,
        cash_absent_reason: 'no opening cash position has been stated for this person and no '
          + 'deposit has been recorded. It is not zero.',
        total: null,
        total_absent_reason: 'the cash component is unknown, and the policy counts cash the '
          + 'driver holds inside the 35%.' },
      pay_book: 0, earned: 8000, earned_basis: 'what the work generated on every platform: Uber\'s statement net, after Uber\'s fee; Bolt, hotel and Yango trips at their prices, before any commission they did not report', earned_absent_reason: null, earning_days: 20,
      exposure_pct: null,
      exposure_absent_reason: 'the cash component is unknown, and a figure without it would '
        + 'understate exposure, which is the dangerous direction.',
      policy_pct: 35, over_policy: null, verdict: 'not measurable', last_entry: '2026-09-12' },
  ],
});

/* WHO A PICKER MAY OFFER — three people who exist plus two roster accounts
   nobody has claimed. The second half is the whole reason this endpoint is
   separate from the one above: a picker reading exposure alone offers only
   people who already have ledger rows, which on a fresh ledger is nobody, so
   no first entry could ever be made. The fixture carries both kinds because a
   browser test that sees only the first kind proves nothing about the case
   this endpoint was added for. */
/* THE LENDING LINE AND ITS HISTORY. Three rows on purpose, one of each
   standing: the one in force, one it superseded, and one filed ahead of its
   start date — because "the newest row" and "the row in force" are different
   things the moment a planned change is recorded, and a fixture with only
   superseded-then-current cannot tell a page that conflates them. */
app.get('/api/ledger/policy', (_, r) => r.json({
  scope: 'global',
  current: { id: 2, scope: 'global', pct: 30, effective_from: '2026-06-01',
    set_by: 'Management', set_at: '2026-06-01T09:14:02+04', in_force: true,
    starts_later: false, note: 'tightened after the June review' },
  absent_reason: null,
  history: [
    { id: 3, scope: 'global', pct: 20, effective_from: '2099-01-01', set_by: 'Management',
      set_at: '2026-09-01T11:00:00+04', in_force: false, starts_later: true,
      note: 'planned, starts much later' },
    { id: 2, scope: 'global', pct: 30, effective_from: '2026-06-01', set_by: 'Management',
      set_at: '2026-06-01T09:14:02+04', in_force: true, starts_later: false,
      note: 'tightened after the June review' },
    { id: 1, scope: 'global', pct: 35, effective_from: '2026-01-01',
      set_by: 'Operational Head', set_at: '2026-01-01T08:00:00+04', in_force: false,
      starts_later: false, note: 'opening policy at 35% of revenue to the bank' },
  ],
  attribution_only: 'anybody who can reach this URL can move this line. The name, address '
    + 'and timestamp on each row are what make the change traceable afterwards — they are '
    + 'not authentication, and will not be until user management lands.',
}));

app.post('/api/ledger/policy', (req, r) => {
  const b = req.body || {};
  const dry = b.dry_run !== false;
  const pct = Number(b.pct);
  if (!(pct > 0)) {
    return r.status(400).json({ ok: false, dry_run: dry,
      refused: ['pct must be a number — the percentage itself, so 35 and not 0.35'] });
  }
  /* Who is over it, by the real rule (overLimit, api/driver_accounts.js) over
     the same rows #advances draws. */
  const { rows } = mockAdvanceBook(LEDGER_PEOPLE_ANSWER.people, { pct: 30 });
  const over = overLimit(rows, pct); const before = overLimit(rows, 30).length;
  const checked = rows.filter((x) => x.exposure_pct != null).length;
  return r.json({
    ok: true, dry_run: dry,
    policy: { id: dry ? null : 4, scope: 'global', pct,
      effective_from: b.effective_from, set_by: b.set_by, set_at: dry ? null : '2026-09-21T12:00:00+04',
      note: b.note },
    prior: { pct: 30, effective_from: '2026-06-01', set_by: 'Management' },
    not_measurable: rows.length - checked,
    over: { drivers: over.map((x) => ({ person_id: x.person_id, name: x.name, ext_id: x.ext_id, exposure_pct: x.exposure_pct,
      net_owed: x.net_owed, cash_held: x.cash_held, net_revenue: x.net_revenue })), count: over.length, before, checked },
    sentence: `${dry ? 'This would set' : 'This set'} the advance limit to ${pct}% of a driver's Net Revenue `
      + `(last 90 days), from ${b.effective_from}, recorded against ${b.set_by}. The limit on that date was 30%, `
      + `set by Management from 2026-06-01. ${over.length} of ${checked} drivers would be over it; ${before} are over `
      + 'the one it replaces. Nothing is blocked: an advance to a driver over the limit is still a decision a person makes.',
    append_only: 'The earlier limits stay on record as they were.',
    note: dry ? 'Nothing was written. This ran against the real constraints inside a '
      + 'transaction that was rolled back — send dry_run: false to store it.' : null,
  });
});

/* A SHEET, READ THE WAY THE REAL ROUTE READS ONE (api/import_routes.js): the
   real matcher over the people above. Nothing is stored. */
app.post('/api/ledger/import/preview', (req, r) => {
  const people = LEDGER_PEOPLE_ANSWER.people;
  const entries = (req.body?.rows || []).map((x, i) => {
    const amount = Number(String(x.amount ?? '').replace(/,/g, ''));
    const problems = [];
    if (!String(x.amount ?? '').trim() || !Number.isFinite(amount)) problems.push(`"${x.amount}" is not an amount.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.effective_on || '')) problems.push(`"${x.effective_on}" is not a date. Use YYYY-MM-DD.`);
    const m = matchName(x.name, people);
    const cand = (c) => (c ? { ...c, key: c.key } : null);
    return { row: i + 1, sheet: x,
      match: { verdict: m.verdict, why: m.why, confidence: m.confidence, person: cand(m.best),
        alternatives: (m.alternatives || []).map((a) => ({ ...cand(a.person), score: a.score })) },
      parsed: { amount: problems.length ? null : amount, effective_on: x.effective_on }, problems };
  });
  const n = (v) => entries.filter((e) => e.match.verdict === v).length;
  r.json({ rows: entries.length, summary: { exact: n('exact'), likely: n('likely'), ambiguous: n('ambiguous'), weak: n('weak'),
    unmatched: n('none'), with_problems: entries.filter((e) => e.problems.length).length }, entries, note: '' });
});
app.post('/api/ledger/import/commit', (req, r) => r.json({ ok: true, batch: req.body?.batch, wrote: (req.body?.rows || []).length, entry_ids: [] }));

const LEDGER_PEOPLE_ANSWER = {
  /* ONE ROW PER PERSON, from the spine — not per account. The real endpoint
     listed accounts and offered 508 of them while #drivers showed 347 people
     over the same roster, which is one man with two balances. The fixture
     mirrors the new shape, including the two counts that must never be
     confused again: people, and the accounts they hold between them. */
  people: [
    { person_id: 1, name: 'Tariq Afzal Said Afzal', accounts: 3,
      account_ids: ['U-TARIQ', 'B-TARIQ', 'H-TARIQ'], platforms: ['uber', 'bolt', 'hotel'],
      ext_id: 'U-TARIQ', platform: 'uber', cash_rule: 'deposit_all',
      on_the_ledger: true, key: 'p:1' },
    { person_id: 2, name: 'Mohammed Selim Shafiqur Rahman', accounts: 2,
      account_ids: ['U-SELIM', 'B-SELIM'], platforms: ['uber', 'bolt'],
      ext_id: 'U-SELIM', platform: 'uber', cash_rule: 'net_against_pay',
      on_the_ledger: true, key: 'p:2' },
    /* No account at all — the first-week salary case. */
    { person_id: 3, name: 'Siyad Kallyanathoppil Paramba', accounts: 0, account_ids: [],
      platforms: [], ext_id: null, platform: null, cash_rule: null,
      on_the_ledger: true, key: 'p:3' },
    { person_id: 4, name: 'Nadia Omar Hassan', accounts: 1, account_ids: ['B-NADIA'],
      platforms: ['bolt'], ext_id: 'B-NADIA', platform: 'bolt', cash_rule: null,
      on_the_ledger: true, key: 'p:4' },
    { person_id: 5, name: 'Rashid Malik Iqbal', accounts: 1, account_ids: ['Y-RASHID'],
      platforms: ['yango'], ext_id: 'Y-RASHID', platform: 'yango', cash_rule: null,
      on_the_ledger: true, key: 'p:5' },
  ],
  known: 5, unmapped: 0,
  accounts: 7,
  unplaced_accounts: 0,
  unplaced_reason: null,
  note: '5 people across 7 platform accounts. This is the same count the drivers directory '
    + 'shows, because both read one table — see src/persons.js.',
};
app.get('/api/ledger/people', (_, r) => r.json(LEDGER_PEOPLE_ANSWER));
/* RUN: the names every form chooses from, over the same made-up people. */
app.get('/api/people/names', (_, r) => r.json({ people: [...LEDGER_PEOPLE_ANSWER.people.filter((p) => p.name).map((p) => ({ person_id: p.person_id, name: p.name })), ...drivers.map((name, i) => ({ person_id: 401 + i, name }))] }));
for (const kind of ['car', 'person']) {
  app.post(`/api/picture/${kind}`, (_, r) => r.json({ ok: true, sha256: 'c'.repeat(64), byte_len: 84210, content_type: 'image/jpeg', expires_on: '2027-12-28', already_held: false }));
  app.get(`/api/picture/${kind}/:sha`, (_, r) => r.status(404).json({ error: 'No record here points at that picture.' }));
}
mountPeopleMocks(app, { people: LEDGER_PEOPLE_ANSWER.people });
mountTodoMocks(app, { people: LEDGER_PEOPLE_ANSWER.people });
mountShiftMocks(app, { people: LEDGER_PEOPLE_ANSWER.people });
mountCashboxMocks(app, { people: LEDGER_PEOPLE_ANSWER.people });
mountFleetAddMocks(app, { plates: () => plates });
mountLeaverMocks(app, { people: LEDGER_PEOPLE_ANSWER.people });
mountHrMocks(app, { people: LEDGER_PEOPLE_ANSWER.people, hr: HR_PEOPLE, compliance: COMPLIANCE_PEOPLE });
mountTextMocks(app, { people: LEDGER_PEOPLE_ANSWER.people });
mountUpkeepMocks(app, { plates: () => plates });
mountDeskMocks(app, { people: LEDGER_PEOPLE_ANSWER.people });
mountCashStopMocks(app, { people: LEDGER_PEOPLE_ANSWER.people });
/* `drivers`: the eight of the live list and of Late starts, under the ids their
   pages have (HR_PEOPLE: 401 and on). mock_late.mjs gives each a made-up number. */
mountReachMocks(app, { people: LEDGER_PEOPLE_ANSWER.people, plates, named: unbooked.drivers, drivers: drivers.map((name, i) => ({ person_id: 401 + i, name, account: driverIds[i], plate: plates[i] })) });
/* Pay, Salik per driver and fines: the real routes over a made-up fleet (mock_pay.mjs). */
/* The eight drivers whose pages open here are in it too, so the Pay tab of
   #driver/p401 has a sum: one on the hotel plan, one with no plan, one
   investor, the rest on the company plan. */
mountPayMocks(app, { people: [...LEDGER_PEOPLE_ANSWER.people, ...drivers.map((name, i) => ({ person_id: 401 + i, ext_id: driverIds[i], name }))],
  /* Papers due and HR documents name these; api/hr_routes.js must know them to take a renewed paper. */
  also: [...COMPLIANCE_PEOPLE.filter((p) => p.person_id != null).map((p) => ({ person_id: p.person_id, name: p.name })), ...HR_PEOPLE.filter((p) => p.on_list).map((p) => ({ ...(p.person_id == null ? { fleet_id: p.fleet_id, employee_id: p.employee_id } : { person_id: p.person_id }), name: p.name, dates: Object.fromEntries(Object.entries(p.documents).map(([k, d]) => [k, d.expires])) }))] });
mountGoliveMocks(app);
mountCashBookMocks(app, { people: LEDGER_PEOPLE_ANSWER.people, limit: { pct: 30, effective_from: '2026-06-01', set_by: 'Management' } });


app.get('/api/ledger/entries', (req, r) => {
  const book = String(req.query.book || '');
  const ext = String(req.query.ext_id || '');
  /* An account nobody has recorded against answers EMPTY WITH A REASON. It must
     not fall through to the unfiltered register — the real route's filter is
     `$3::bigint IS NULL OR e.person_id = $3`, which reads a null person as "no
     filter", so a driver with no ledger record would have been shown every
     entry in the fleet under their own name, on their own page. */
  if (ext && !LEDGER_ACCOUNTS[ext]) {
    return r.json({ from: null, to: null, person_id: null, book: book || null,
      totals: { rows: 0, verification_rows: 0, corrections: 0, standing: 0, advance: null, cash: null,
        deduction: null, pay: null, excludes_verification: true },
      shown: 0, listed_why: null, entries: [], absent_reason: ledgerAbsent });
  }
  const all = [
    { id: 3, person_id: 1, person_name: 'Tariq Afzal Said Afzal', type_code: 'cash_advance', ext_id: 'U-TARIQ',
      label: 'Cash advance', book: 'advance', amount: 2500, settles_via: 'cash',
      effective_on: '2026-09-15', entered_by: 'ahsan', note: 'monthly advance',
      entry_source: 'manual',
      receipt: { sha256: 'a'.repeat(64), held: true, expired: false,
        expires_on: '2027-09-15', absent_reason: null } },
    { id: 2, person_id: 2, person_name: 'Mohammed Selim Shafiqur Rahman', type_code: 'salik', ext_id: 'U-SELIM',
      label: 'Salik / tolls', book: 'deduction', amount: 300, settles_via: null,
      effective_on: '2026-09-12', entered_by: 'haseeb', note: 'September tolls',
      entry_source: 'manual',
      receipt: { sha256: null, held: false, expired: false, expires_on: null,
        absent_reason: 'this type carries no photograph — it records a decision or a period '
          + 'figure, which has none to take' } },
    { id: 5, person_id: 2, person_name: 'Mohammed Selim Shafiqur Rahman', type_code: 'charging_advance',
      ext_id: 'U-SELIM', label: 'Charging advance', book: 'advance', amount: 180, settles_via: 'charging',
      effective_on: '2026-09-17', entered_by: 'hossam', note: 'charged at the depot, slip attached',
      entry_source: 'manual',
      receipt: { sha256: 'e'.repeat(64), held: true, expired: false,
        expires_on: '2027-09-17', absent_reason: null } },
    { id: 4, person_id: 1, person_name: 'Tariq Afzal Said Afzal', type_code: 'charging_advance',
      ext_id: 'U-TARIQ', label: 'Charging advance', book: 'advance', amount: 240, settles_via: 'charging',
      effective_on: '2026-09-14', entered_by: 'ahsan', note: 'charging credit topped up',
      entry_source: 'manual',
      /* An EXPIRED photograph, so the three proof states are all present on
         this page too — a page that only ever sees "held" cannot prove it
         distinguishes the other two. */
      receipt: { sha256: 'f'.repeat(64), held: false, expired: true, expires_on: '2026-01-01',
        absent_reason: 'the photograph has passed its twelve-month retention and been removed. '
          + 'The entry is permanent and still records that one was held.' } },
    { id: 1, person_id: 1, person_name: 'Tariq Afzal Said Afzal', type_code: 'repayment', ext_id: 'U-TARIQ',
      label: 'Repayment', book: 'advance', amount: -1000, settles_via: 'cash',
      effective_on: '2026-09-02', entered_by: 'ahsan', note: 'paid back',
      entry_source: 'manual',
      receipt: { sha256: 'b'.repeat(64), held: false, expired: true, expires_on: '2026-01-01',
        absent_reason: 'the photograph has passed its twelve-month retention and been removed. '
          + 'The entry is permanent and still records that one was held.' } },
  ];
  const type = String(req.query.type_code || '');
  /* An unknown type is REFUSED, not answered empty — the real route validates
     against ledger_type for the reason test/ledger_register.test.mjs gives:
     an empty register looks exactly like a type nobody has used. */
  const KNOWN = ['cash_advance', 'salary_advance', 'charging_advance', 'opening_balance',
    'repayment', 'writeoff', 'cash_opening', 'cash_deposit', 'salik', 'traffic_fine',
    'damage', 'refund', 'salary'];
  if (type && !KNOWN.includes(type)) {
    return r.status(400).json({ error: `"${type}" is not a type this ledger holds`,
      detail: 'Refused rather than answered with an empty register, which would look exactly '
        + 'like a type nobody has used yet.', types: KNOWN });
  }
  const byBook = book ? all.filter((e) => e.book === book) : all;
  const byType = type ? byBook.filter((e) => e.type_code === type) : byBook;
  const rows = ext ? byType.filter((e) => e.person_id === LEDGER_ACCOUNTS[ext]) : byType;
  const sum = (b) => {
    const m = rows.filter((e) => e.book === b);
    return m.length ? Math.round(m.reduce((a, e) => a + e.amount, 0) * 100) / 100 : null;
  };
  /* THE ROLLUP THE REAL ROUTE COMPUTES IN SQL over the whole window. Derived
     here from the same filtered rows the fixture returns, which is only sound
     because the fixture is smaller than the cap — the real one must never do
     this, and test/ledger_register.test.mjs is what holds it to SQL. */
  const by = new Map();
  for (const e of rows.filter((x) => x.entry_source !== 'verification')) {
    const k = e.person_id;
    const v = by.get(k) || { person_id: k, person_name: e.person_name, ext_id: e.ext_id,
      entries: 0, net: 0, out: null, back: null, last_on: null };
    v.entries += 1;
    v.net = Math.round((v.net + e.amount) * 100) / 100;
    if (e.amount > 0) v.out = Math.round(((v.out || 0) + e.amount) * 100) / 100;
    else v.back = Math.round(((v.back || 0) - e.amount) * 100) / 100;
    if (!v.last_on || e.effective_on > v.last_on) v.last_on = e.effective_on;
    by.set(k, v);
  }
  return r.json({
    from: null, to: null, person_id: ext ? LEDGER_ACCOUNTS[ext] : null, book: book || null,
    type_code: type || null,
    resolved_from: ext ? `account:uber:${ext}` : null,
    absent_reason: null,
    by_person: [...by.values()].sort((a, b) => b.net - a.net),
    totals: { rows: rows.length, verification_rows: 0, corrections: 0, standing: rows.length,
      advance: sum('advance'), cash: sum('cash'), deduction: sum('deduction'), pay: sum('pay'),
      excludes_verification: true },
    shown: rows.length, listed_why: null, entries: rows,
  });
});

app.post('/api/ledger/receipt', (_, r) => r.json({
  sha256: 'c'.repeat(64), byte_len: 84210, content_type: 'image/jpeg',
  expires_on: '2027-09-21', already_held: false, used_by_entries: 0,
  note: 'stored. Attach it to an entry with receipt_sha.',
}));

app.post('/api/ledger/entry', (req, r) => {
  const b = req.body || {};
  const dry = b.dry_run !== false;
  if (b.reverses_id != null) {
    const line = REGISTER_LINES.find((l) => l.entry_id === Number(b.reverses_id));
    if (!line) return r.status(400).json({ ok: false, dry_run: dry, refused: [`there is no entry ${b.reverses_id}`] });
    const size = Math.abs(line.amount);
    return r.json({ ok: true, dry_run: dry, wrote: !dry, note: dry ? 'Nothing was written: this is what saving would do.' : null,
      entry: { id: dry ? null : 92, reverses_id: line.entry_id, person_id: 1, person_name: 'Tariq Mahmood', type: 'correction_cash_up',
        label: 'Correction of a wrong entry', book: line.book, amount: -line.amount, magnitude: size, direction: line.amount < 0 ? 1 : -1,
        settles_via: 'none', effective_on: line.on, entered_by: b.entered_by, note: `Corrects entry ${line.entry_id}: ${b.note}` },
      balances: { before: { cash: 1000 }, after: { cash: 1000 - line.amount } },
      sentence: `${b.entered_by} is correcting entry ${line.entry_id}: ${line.detail.toLowerCase()} of AED ${size.toFixed(2)} for Tariq Mahmood, dated ${line.on}. Both entries stay on record.` });
  }
  const amt = Number(b.amount) || 0;
  /* Money given to a driver above the limit waits for a second person, by the
     server's own list of kinds (api/ledger_ask.js). */
  const waits = ASK_TYPES.includes(b.type_code) && amt > 1000 ? { id: dry ? null : 72, limit: 1000 } : null;
  return r.json({
    ok: true, dry_run: dry, wrote: !dry && !waits, ...(waits ? { waits } : {}),
    note: waits ? 'It waits for a second person and is not on the account yet.' : dry ? 'Nothing was written.' : null,
    entry: { id: dry || waits ? null : 91, receipt_no: !dry && b.type_code === 'cash_deposit' ? 42 : null, person_id: b.person_id, person_name: b.person_name,
      type: b.type_code, label: 'Cash handed in', book: 'cash', amount: -amt,
      magnitude: amt, direction: -1, settles_via: b.settles_via,
      effective_on: b.effective_on, entered_by: b.entered_by, note: b.note },
    balances: { before: { cash: 1000 }, after: { cash: 1000 - amt } },
    sentence: `${b.entered_by} is recording cash handed in of AED ${amt.toFixed(2)} from `
      + `${b.person_name}, effective ${b.effective_on}, cash. Their cash book moves from `
      + `AED 1000.00 to AED ${(1000 - amt).toFixed(2)}.`,
  });
});

/* ── fleets named from the platforms (api/fleet_names_routes.js) ──────────
   The names the platforms gave on production, measured for the fleet-naming
   design (docs/COVERAGE.md): company names, not people. Derived by the REAL
   rule (src/fleet_names.js), so the mock's "Ecosine"/"Egari" come from the
   same arithmetic production's do. */
const MOCK_FLEET_ACCOUNTS = [
  { id: 1, platform: 'uber', account_id: 'mock-uber-org-e1', fleet_id: 'ecosine', status: 'linked',
    reported_name: 'ECOSINE TRANSPORTS', link_basis: 'configuration' },
  { id: 2, platform: 'yango', account_id: 'mock-yango-park-e1', fleet_id: 'ecosine', status: 'linked',
    reported_name: 'ECOSINE TRANSPORTS LLC', link_basis: 'configuration' },
  { id: 3, platform: 'cabman', account_id: 'mock-iface/Ecosine Transports LLC', fleet_id: 'ecosine', status: 'linked',
    reported_name: 'Ecosine Transports LLC', link_basis: 'configuration' },
  { id: 4, platform: 'uber', account_id: 'mock-uber-org-g1', fleet_id: 'egari', status: 'linked',
    reported_name: 'Egari Luxury Cars Transport LLC', link_basis: 'configuration' },
];
app.get('/api/fleets', (_, r) => r.json({
  fleets: ['ecosine', 'egari'].map((id) => {
    const mine = MOCK_FLEET_ACCOUNTS.filter((a) => a.fleet_id === id);
    const v = deriveFleetName({ id, accounts: mine, choice: null });
    return { ...v, stored: { name: v.display ?? v.name ?? id, basis: 'brand', derivedAt: new Date().toISOString() }, created: null,
      linked: mine.map((a) => ({ id: a.id, platform: a.platform, platformLabel: platformLabel(a.platform), account_id: a.account_id,
        label: accountLabel(a), reported_name: a.reported_name, name_reason: null, reported_at: null, link_basis: a.link_basis })),
      renames: [], nameChoices: [] };
  }),
  discovery: { lastRun: new Date().toISOString(), steps: [], reason: null },
  asOf: new Date().toISOString(),
}));
/* The platform accounts are for a signed-in reader; the mock is anonymous,
   and answers what the real route answers one. */
app.get('/api/fleets/accounts', (_, r) => r.status(401).json({ error: 'signin', detail: 'Sign in to see platform accounts.' }));

/* PowerDrive charging (api/charging_routes.js), 2026-11-03: five drivers with
   a linked wallet — one below zero, one on the fleet wallet, one confirmed by a
   person — two suggestions waiting for a person, one fleet customer nobody
   can place, and a month of charges on three cars, each put on its car a
   different way. Every person id is the directory's (100 + i); the driver
   page's profile ids are 401 + i, so person 401 has a wallet and 402 is on
   the fleet wallet there. Synthetic names only; phones are tails. */
const PD_SYNC = () => ({ synced_at: new Date(Date.now() - 2 * 36e5).toISOString(), status: 'ok', error: null, failed: null,
  customers: 412, customers_read: 3323, wallets_at: new Date(Date.now() - 2 * 36e5).toISOString() });
const PD_ROWS = () => [
  { i: 0, balance: 182.4, hold: 0, fleet: false, tier: 'auto' }, { i: 1, balance: -36.75, hold: 0, fleet: false, tier: 'auto' },
  { i: 2, balance: 0, hold: 0, fleet: true, limit: 1500, left: 912.3, tier: 'auto' },
  { i: 3, balance: 54, hold: 20, fleet: false, tier: 'confirmed' }, { i: 4, balance: 410.1, hold: 0, fleet: false, tier: 'auto' },
].map((w) => ({ person_id: String(100 + w.i), name: drivers[w.i], tier: w.tier, yc_user_id: `yc-${w.i}`, balance: w.balance,
  hold_amount: w.hold, using_fleet_wallet: w.fleet, fleet_limit: w.limit ?? null, fleet_limit_available: w.left ?? null,
  fleet_group: w.i % 2 ? 'egari' : 'ecofleet', last_session_at: new Date(Date.now() - (w.i + 1) * 9e6).toISOString(), charges_30d: 14 - w.i * 2 }));
app.get('/api/charging/wallets', (_req, r) => {
  const rows = PD_ROWS();
  r.json({ ...PD_SYNC(), why: null, currency: 'AED',
    totals: { linked_people: rows.length, linked_wallets: rows.length, balance: Math.round(rows.reduce((a, w) => a + w.balance, 0) * 100) / 100, balance_unknown: 0,
      nonzero: rows.filter((w) => w.balance).length, negative: rows.filter((w) => w.balance < 0).length,
      on_fleet_wallet: rows.filter((w) => w.using_fleet_wallet).length, auto: 4, confirmed: 1, review: 2, unplaced: 1, fleet_groups_seen: 6 },
    rows });
});
/* The queue, on its own route since the review of 2026-11-03 (subject MRG).
   NO-STORE, as the real route answers (api/charging_routes.js): without it
   the browser's stale-while-revalidate store (data.js api(), swr.js) held a
   copy and answered the queue's next read from it — so the re-read after a
   decision, and a page opened while the queue cannot be read, showed the old
   list in the mock and never on production (found 2026-11-04, putting the
   queue on #same-person: test/charging_views.test.mjs's unreadable-queue
   check failed against the mock alone). */
app.get('/api/charging/review', (_req, r) => r.set('Cache-Control', 'private, no-store').json({ ...PD_SYNC(), why: null,
  review: [
    { yc_user_id: 'yc-r1', person_id: '105', tier: 'candidate', reason: 'this mobile belongs to 2 of our records', yc_name: 'R. Okafor', yc_phone: '•••••••418',
      yc_fleet_group: 'ecofleet', our_name: drivers[5] },
    { yc_user_id: 'yc-r2', person_id: '106', tier: 'candidate', reason: 'the mobile matches but the names do not agree (no distinctive word in common)',
      yc_name: 'Driver Six', yc_phone: '•••••••902', yc_fleet_group: 'egari', our_name: drivers[6] },
  ],
  unplaced: [{ yc_user_id: 'yc-u1', yc_name: 'Unplaced Customer', yc_phone: '•••••••557', yc_fleet_group: 'ecofleet', stranded: false }] }));
/* DERIVED FROM THE CAR-DAYS BELOW (2026-12-25). The real route and the real
   day-by-day route read one table over one window, so their cars, sessions and
   amounts are the same rows. Here they were two made-up lists, 25 sessions over
   three cars beside 90 over five, on one page. */
app.get('/api/charging/sessions', (req, r) => {
  const d = pdCarDays(req.query);
  const sum = (xs, k) => xs.reduce((a, x) => a + (x[k] || 0), 0), c2 = (v) => Math.round(v * 100) / 100, k1 = (v) => Math.round(v * 10) / 10;
  const basisOf = (xs) => ({ session_plate: xs.reduce((a, x) => a + x.basis.session_plate, 0), only_car: xs.reduce((a, x) => a + x.basis.only_car, 0),
    nearest_trip: xs.reduce((a, x) => a + x.basis.nearest_trip, 0) });
  const of = (p) => d.rows.filter((x) => x.plate === p);
  const vehicles = d.cars.filter((v) => v.charges).map((v) => ({ plate: v.plate, charges: v.charges, kwh: v.kwh, cost: v.cost, minutes: v.minutes, last_at: v.last_at,
    drivers: 1, basis: basisOf(of(v.plate)) }));
  const t = d.totals, off = d.off_car, offKwh = k1(sum(off, 'kwh')), offCost = c2(offKwh * 1.26);
  const day = (x) => { const on = d.rows.filter((y) => y.day === x), o = off.find((y) => y.day === x);
    return { day: x, charges: sum(on, 'charges') + o.charges, kwh: k1(sum(on, 'kwh') + o.kwh), cost: c2(sum(on, 'cost') + o.kwh * 1.26) }; };
  const sessions = t.charges + t.off_car;
  r.json({ from: d.from, to: d.to, ...PD_SYNC(), why: null, currency: 'AED',
    totals: { sessions: sessions + t.no_energy, charges: sessions, no_energy: t.no_energy, energy_unknown: 0, kwh: k1(t.kwh + offKwh), cost: c2((t.cost || 0) + offCost), cost_unknown: 0,
      on_a_car: t.charges, basis: { ...basisOf(d.rows), ...t.off_car_reasons } },
    vehicles,
    drivers: vehicles.map((v) => { const i = plates.indexOf(v.plate); return { person_id: String(100 + i), name: drivers[i], charges: v.charges, kwh: v.kwh, cost: v.cost, last_at: v.last_at, cars: 1 }; }),
    days: d.days.map(day), sites: [{ site: 'Al Quoz Hub', charges: Math.ceil(sessions / 2), kwh: k1((t.kwh + offKwh) / 2) },
      { site: 'Marina Mall P2', charges: Math.floor(sessions / 2), kwh: k1((t.kwh + offKwh) / 2) }], sites_total: 2 });
});
/* Card-machine payments (api/card_routes.js, FIX-STATUS CARD-1): person 401
   has three payments on two terminals, one a chargeback; anyone else has no
   Emirates ID known. Synthetic IDs only. */
/* One moment for the whole run: a time that ticked between two reads made
   every answer "changed", and the page redrew itself about three times a
   second once Cash hand-in opened its reconciliation (2026-12-25). The real
   read_at moves once a day, and the server marks these answers no-store. */
const CARD_READ_AT = new Date(Date.now() - 18e5).toISOString();
const CARD_READ = () => ({ read_at: CARD_READ_AT, covers_from: '2026-01-01', covers_to: '2026-11-22',
  skipped_rows: 0, skipped: {}, failed: null, why: null });
app.get('/api/card/driver', (req, r) => {
  const person = String(req.query.person || '').replace(/^p/i, '');
  if (!person) return r.status(400).json({ error: 'person required' });
  const has = person === '401';
  const payments = has ? [{ day: '2026-11-21', terminal_id: '10389537', amount: -25, fleet_id: 'ecosine', chargeback: true },
    { day: '2026-11-20', terminal_id: '10389537', amount: 60, fleet_id: 'ecosine', chargeback: false },
    { day: '2026-11-18', terminal_id: '10401871', amount: 100, fleet_id: 'ecosine', chargeback: false }] : [];
  r.json({ person_id: person, from: null, to: null, ...CARD_READ(),
    why: has ? null : 'No Emirates ID is known for this driver: it is not on the HR export and nobody has linked one, so no card payment can be placed on them.',
    currency: 'AED', placed_by: { hr_export: has ? 1 : 0, linked: 0, machine: 0 },
    totals: { payments: payments.length, card: has ? 160 : 0, chargebacks: has ? -25 : 0, chargeback_n: has ? 1 : 0, net: has ? 135 : 0,
      first_day: has ? '2026-11-18' : null, last_day: has ? '2026-11-21' : null },
    days: has ? [{ day: '2026-11-21', payments: 1, net: -25, chargebacks: 1, terminals: ['10389537'], cash_trips: 2, cash: 140.5, cash_unvalued: 0, pos_trips: 0, pos: 0, status: 'covered', over_by: null, pay: 0, on_cash: 0, on_pos: 0, unexplained: 0, notes: 140.5, paid_next_day: 0, paid_prev_day: 0 },
      { day: '2026-11-20', payments: 1, net: 60, chargebacks: 0, terminals: ['10389537'], cash_trips: 1, cash: 9.5, cash_unvalued: 1, pos_trips: 0, pos: 0, status: 'over', over_by: 50.5, pay: 60, on_cash: 9.5, on_pos: 0, unexplained: 50.5, notes: 0, paid_next_day: 0, paid_prev_day: 0 },
      { day: '2026-11-18', payments: 1, net: 100, chargebacks: 0, terminals: ['10401871'], cash_trips: 0, cash: 0, cash_unvalued: 0, pos_trips: 1, pos: 0, status: 'no_cash_trips', over_by: 100, pay: 100, on_cash: 0, on_pos: 0, unexplained: 100, notes: 0, paid_next_day: 0, paid_prev_day: 0 }] : [],
    allowance_aed: 5,
    payments,
    terminals: has ? [{ terminal_id: '10389537', payments: 2, net: 35, first_day: '2026-11-20', last_day: '2026-11-21' },
      { terminal_id: '10401871', payments: 1, net: 100, first_day: '2026-11-18', last_day: '2026-11-18' }] : [],
    in_cash_position: true, in_cash_position_from: '2026-08-01', note: 'card payments that settled cash fares from 2026-08-01 are taken off the cash-fare ceiling and the driver\'s cash-taken tiles; before then they are shown beside them' });
});
app.get('/api/card/notes', (_req, r) => {
  r.json({ from: '2026-01-01', to: '2026-11-22', ...CARD_READ(), currency: 'AED', fares_summarised_at: new Date(Date.now() - 36e5).toISOString(), why: null,
    totals: { drivers: 2, cash: 15240.5, cash_unvalued: 3, card: 9890.25, on_cash: 8120.25, on_pos: 1530, unexplained: 240, notes: 7120.25, paid_before_window: 0, chargebacks: -25 },
    whole_span: true,
    latest_day: '2026-11-22',
    drivers: [{ person_id: '401', name: 'Card Driver One', cash: 9800, cash_unvalued: 3, card: 6200.25, on_cash: 5480.25, on_pos: 520, unexplained: 200, notes: 4319.75,
      paid_before_window: 0, chargebacks: -25, card_days: 120, latest: { day: '2026-11-22', cash: 210.5, cash_unvalued: 0, on_cash: 150, notes: 60.5 } },
    { person_id: '402', name: 'Card Driver Two', cash: 5440.5, cash_unvalued: 0, card: 3690, on_cash: 2640, on_pos: 1010, unexplained: 40, notes: 2800.5,
      paid_before_window: 0, chargebacks: 0, card_days: 88, latest: { day: '2026-11-22', cash: 0, cash_unvalued: 0, on_cash: 0, notes: 0 } }],
    in_cash_position: true, in_cash_position_from: '2026-08-01',
    note: 'cash fares less the card payments that paid for them. From 2026-08-01 this is taken off the cash-fare ceiling and the driver\'s cash-taken tiles.' });
});
app.get('/api/card/crosscheck', (_req, r) => {
  r.json({ from: null, to: null, ...CARD_READ(), currency: 'AED', allowance_aed: 5, why: null,
    totals: { driver_days: 5091, card: 387230, covered: 4410, covered_with_day_before: 212, over: 301, over_aed: 18420.5, no_cash_trips: 168, no_cash_aed: 14211.75 },
    drivers: [{ person_id: '401', name: 'Card Driver One', card_days: 120, card: 9120.5, over_days: 9, over_aed: 610.25, no_cash_days: 3, no_cash_aed: 420, unexplained_aed: 1030.25 },
      { person_id: '402', name: 'Card Driver Two', card_days: 88, card: 6044, over_days: 2, over_aed: 95, no_cash_days: 0, no_cash_aed: 0, unexplained_aed: 95 }],
    drivers_flagged: 2,
    days: [{ person_id: '401', name: 'Card Driver One', day: '2026-11-20', payments: 1, card: 60, terminals: ['10389537'], cash_trips: 1, cash: 9.5, pos_trips: 0, pos: 0, status: 'over', over_by: 50.5 }],
    days_flagged: 1,
    note: 'measured against the fares a driver collects on — cash trips, and the hotel channel\'s pos-driver trips (paid on the driver\'s card machine); a payment for a ride on no platform shows as over, and so does one the sheet put on the wrong driver' });
});
app.get('/api/card/summary', (_req, r) => {
  r.json({ from: null, to: null, ...CARD_READ(), currency: 'AED',
    totals: { payments: 8034, net: 542744.8, placed_payments: 6031, placed: 387230, by_machine_payments: 0, by_machine: 0, people: 101, no_driver_payments: 572, no_driver: 67306.15,
      unplaced_payments: 1431, unplaced: 88208.65, unplaced_ids: 45 },
    months: [{ month: '2026-11', fleet_id: 'ecosine', payments: 585, net: 41002.17, chargebacks: -120, ids: 55, terminals: 57 },
      { month: '2026-11', fleet_id: 'egari', payments: 298, net: 21185.93, chargebacks: 0, ids: 28, terminals: 28 }],
    no_driver_terminals: [{ terminal_id: '10392911', payments: 41, net: 6120.5, labels: ['Not Found'], first_day: '2026-01-01', last_day: '2026-11-20', ever_mapped: false },
      { terminal_id: '10403949', payments: 12, net: 880, labels: ['N/A'], first_day: '2026-03-02', last_day: '2026-10-11', ever_mapped: true }],
    no_driver_terminals_total: 2, in_cash_position: true, in_cash_position_from: '2026-08-01',
    note: 'card payments that settled cash fares from 2026-08-01 are taken off the cash-fare ceiling and the driver\'s cash-taken tiles; before then they are shown beside them' });
});
app.get('/api/card/review', (_req, r) => {
  r.json({ ...CARD_READ(),
    rows: [{ ref: '0a1b2c3d4e5f6071', emirates_id: '784199000000099', last4: '0099', why: 'not on the HR export — upload a newer export, or link it to a driver here',
      payments: 14, net: 1210.5, first_day: '2026-09-02', last_day: '2026-11-19', fleets: ['egari'], terminals: ['10397225'] },
    { ref: '1a2b3c4d5e6f7081', emirates_id: null, last4: '0042', why: 'on the HR export, under 2 driver records — fold those records into one person (Same person page) and it places itself',
      payments: 3, net: 140, first_day: '2026-11-01', last_day: '2026-11-03', fleets: ['ecosine'], terminals: ['10389542'] }],
    totals: { ids: 2, payments: 17, net: 1350.5 } });
});
app.get('/api/charging/driver', (req, r) => {
  const person = String(req.query.person || '').replace(/^p/i, '');
  if (!person) return r.status(400).json({ error: 'person required' });
  const w = person === '401' ? { yc_user_id: 'yc-0', tier: 'auto', balance: 182.4, hold_amount: 0, using_fleet_wallet: false, fleet_limit_available: null }
    : person === '402' ? { yc_user_id: 'yc-2', tier: 'confirmed', balance: 0, hold_amount: 0, using_fleet_wallet: true, fleet_limit_available: 912.3 } : null;
  r.json({ person_id: person, ...PD_SYNC(), currency: 'AED',
    why: w ? null : 'No PowerDrive charging wallet is linked to this driver.',
    wallets: w ? [{ ...w, fleet_group: 'ecofleet', last_session_at: new Date(Date.now() - 9e6).toISOString() }] : [],
    last_30_days: w ? { charges: 9, kwh: 330.4, cost: 237.89, cost_unknown: 0 } : null, charges_total: w ? 41 : 0,
    history_read: w ? true : null,
    recent: w ? [0, 1, 2].map((k) => ({ started_at: new Date(Date.now() - (k + 1) * 3e7).toISOString(), kwh: 38.2 - k * 4, cost: 27.5 - k * 3,
      plate: k === 2 ? null : plates[0], plate_basis: k === 2 ? 'no_trip' : k ? 'only_car' : 'session_plate', site: 'Al Quoz Hub', minutes: 52 - k * 6 })) : [] });
});
app.get('/api/charging/vehicle', (req, r) => {
  const plate = String(req.query.plate || '').toUpperCase();
  if (!plate) return r.status(400).json({ error: 'plate required' });
  const to = String(req.query.to || dayISO(0)).slice(0, 10);
  const from = String(req.query.from || dayISO(29)).slice(0, 10);
  const has = plate === plates[0];
  r.json({ plate, from, to, ...PD_SYNC(), why: null, currency: 'AED',
    charges: has ? 11 : 0, kwh: has ? 412.6 : 0, cost: has ? 297.07 : null, cost_unknown: 0, last_at: has ? new Date(Date.now() - 9e6).toISOString() : null,
    basis: { session_plate: has ? 2 : 0, only_car: has ? 8 : 0, nearest_trip: has ? 1 : 0 },
    recent: has ? [0, 1].map((k) => ({ started_at: new Date(Date.now() - (k + 1) * 3e7).toISOString(), kwh: 38.2 - k * 4, cost: 27.5 - k * 3,
      plate_basis: k ? 'only_car' : 'session_plate', site: 'Al Quoz Hub', driver: drivers[k], person_id: String(401 + k) })) : [] });
});

/* Every car's charging per day (api/charging_routes.js, CCD 2026-12-14):
   four cars charging on most days they worked, a fifth that worked and was
   never charged at PowerDrive, a sixth charged once on a day it took no
   booking; one charge in four with no battery reading; charges on no car
   each day, by reason. Synthetic plates and names only. */
const pdCarDays = (query) => {
  const plate = query.plate ? String(query.plate).toUpperCase() : null;
  let to = String(query.to || dayISO(0)).slice(0, 10);
  if (to > dayISO(0)) to = dayISO(0);
  const asked = String(query.from || dayISO(29)).slice(0, 10);
  const span = Math.round((Date.parse(to) - Date.parse(asked)) / 864e5) + 1;
  const capped = span > 62 ? { asked_from: asked, max_days: 62 } : null;
  const from = capped ? new Date(Date.parse(to) - 61 * 864e5).toISOString().slice(0, 10) : asked;
  const days = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 864e5) days.push(new Date(t).toISOString().slice(0, 10));
  const rows = []; const worked = [];
  days.forEach((day, di) => {
    plates.slice(0, 6).forEach((p, ci) => {
      if (plate && p !== plate) return;
      const works = ci === 5 ? false : (di + ci) % 7 !== 6;
      const charges = ci === 4 ? 0 : ci === 5 ? (di === days.length - 3 ? 1 : 0) : works && (di + ci) % 3 !== 0 ? 1 + ((di + ci) % 4 === 0 ? 1 : 0) : 0;
      const trips = works ? 9 + ((di * 3 + ci) % 8) : 0;
      if (charges) {
        const at = Date.parse(`${day}T05:30:00Z`) + ci * 36e5;
        rows.push({ day, plate: p, fleet_id: ci % 3 === 2 ? 'egari' : 'ecosine', charges, kwh: Math.round(charges * (24.5 + ci * 3.1) * 10) / 10,
          cost: Math.round(charges * (30.87 + ci * 3.9) * 100) / 100, cost_unknown: 0, minutes: charges * (38 + ci * 4),
          first_at: new Date(at).toISOString(), last_at: new Date(at + (charges - 1) * 5 * 36e5).toISOString(),
          soc_min: (di + ci) % 4 === 1 ? null : 14 + ((di * 7 + ci * 11) % 50), soc_known: (di + ci) % 4 === 1 ? 0 : charges,
          soc_low: (di + ci) % 4 !== 1 && 14 + ((di * 7 + ci * 11) % 50) < 20 ? 1 : 0,
          sites: [ci % 2 ? 'Marina Mall P2' : 'Al Quoz Hub'], drivers: [drivers[ci]], driver_refs: [{ name: drivers[ci], person_id: String(401 + ci) }], unnamed: 0,
          basis: ci === 5 ? { session_plate: charges, only_car: 0, nearest_trip: 0 } : ci === 0 && di % 5 === 0 ? { session_plate: 0, only_car: 0, nearest_trip: charges }
            : { session_plate: 0, only_car: charges, nearest_trip: 0 }, trips, km: trips ? trips * 14 : null });
      } else if (trips) worked.push({ day, plate: p, fleet_id: ci % 3 === 2 ? 'egari' : 'ecosine', trips, km: trips * 14, drivers: [drivers[ci]], driver_refs: [{ name: drivers[ci], id: `u-${ci}` }] });
    });
  });
  const cars = plates.slice(0, 6).filter((p) => !plate || p === plate).map((p, ci) => {
    const mine = rows.filter((x) => x.plate === p); const wk = worked.filter((x) => x.plate === p);
    const s = (xs, k) => xs.reduce((a, x) => a + (x[k] || 0), 0);
    return { plate: p, fleet_id: ci % 3 === 2 ? 'egari' : 'ecosine', charges: s(mine, 'charges'), kwh: Math.round(s(mine, 'kwh') * 10) / 10,
      cost: mine.length ? Math.round(s(mine, 'cost') * 100) / 100 : null, cost_unknown: 0, minutes: s(mine, 'minutes'),
      days_charged: mine.length, days_worked: mine.filter((x) => x.trips).length + wk.length, days_worked_charged: mine.filter((x) => x.trips).length,
      trips: s(mine, 'trips') + s(wk, 'trips'), soc_low: s(mine, 'soc_low'), last_at: mine.length ? mine[mine.length - 1].last_at : null,
      drivers: [drivers[ci]] };
  }).filter((c) => c.charges || c.days_worked).sort((a, b) => b.charges - a.charges || b.days_worked - a.days_worked);
  const off = plate ? null : days.map((day, di) => ({ day, charges: 3 + (di % 3), kwh: (3 + (di % 3)) * 22.4, no_link: 2 + (di % 3), no_trip: 1, not_yet: 0 }));
  const s = (xs, k) => xs.reduce((a, x) => a + (x[k] || 0), 0);
  return { plate, from, to, capped, ...PD_SYNC(), why: null, currency: 'AED',
    today: dayISO(0), today_partial: to >= dayISO(0), read_through: new Date(Date.now() - 25 * 6e4).toISOString(), days,
    totals: { charges: s(rows, 'charges'), kwh: Math.round(s(rows, 'kwh') * 10) / 10, cost: rows.length ? Math.round(s(rows, 'cost') * 100) / 100 : null,
      cost_unknown: 0, minutes: s(rows, 'minutes'), car_days: rows.length, soc_known: s(rows, 'soc_known'), soc_low: s(rows, 'soc_low'),
      cars_charged: cars.filter((c) => c.charges).length, cars_worked: cars.filter((c) => c.days_worked).length,
      cars_worked_never_charged: cars.filter((c) => c.days_worked && !c.charges).length,
      worked_car_days: rows.filter((x) => x.trips).length + worked.length, worked_car_days_charged: rows.filter((x) => x.trips).length,
      charged_without_booking: rows.filter((x) => !x.trips).length, off_car: off ? s(off, 'charges') : null,
      off_car_reasons: off ? { no_link: s(off, 'no_link'), no_trip: s(off, 'no_trip'), not_yet: s(off, 'not_yet') } : null, no_energy: plate ? 1 : 9 },
    cars, rows, worked_only: worked, off_car: off };
};
app.get('/api/charging/car-days', (req, r) => r.set('Cache-Control', 'private, no-store').json(pdCarDays(req.query)));

/* GET /api/airport (api/airport_routes.js): thirty collected UTC days at
   both airports from the real 2026-11-15 lists; today not yet published, its
   past hours from the live watch at about seven in ten of the confirmed
   shape; bookings whose airport pickups follow the landings of the hour
   before. Deterministic — no Math.random — so the page draws the same twice. */
const AP_FIX = (() => {
  const read = (a) => { try { return JSON.parse(apGunzip(apRead(join(__dir, 'test', 'fixtures', 'opensky', `arrivals_${a}_2026-11-15.json.gz`))).toString('utf8')); } catch { return []; } };
  return { OMDB: read('OMDB'), OMDW: read('OMDW') };
})();
const AP_BASE = Date.parse('2026-11-15T00:00:00Z') / 1000;
app.get('/api/airport', (req, r) => {
  const nowMs = Date.now();
  const today = dubaiDay(new Date(nowMs));
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day || '')) && req.query.day <= today ? String(req.query.day) : today;
  const airport = ['OMDB', 'OMDW', 'both'].includes(req.query.airport) ? req.query.airport : 'OMDB';
  /* OpenSky publishes whole UTC days, and until 04:00 Dubai the UTC day is still
     yesterday's: counted back from Dubai's date the practice server had
     "published" the first hours of a day that was two hours old. */
  const utcToday = new Date(nowMs).toISOString().slice(0, 10); // UTC on purpose: the publisher's day
  const days = Math.min(90, Math.max(7, Number.parseInt(req.query.days, 10) || 28));
  const from = apAddDays(day, -(days - 1));
  const coverage = []; const landedMap = new Map(); const origins = { day: new Map(), window: new Map() };
  for (let k = 1; k <= 30; k++) {
    const ud = apAddDays(utcToday, -k);
    if (ud < apAddDays(from, -1) || ud > day) continue;
    for (const ap of ['OMDB', 'OMDW']) {
      /* One day in the window whose list came in thin, as 7–9 December 2026
         did on production (111, 90 and 77 landings against a usual 430): one
         flight in five, so the page has a day to mark incomplete. */
      const list = k === 12 ? AP_FIX[ap].filter((_, i) => i % 5 === 0) : AP_FIX[ap];
      coverage.push({ airport: ap, utc_day: ud, status: 'collected', landings: list.length });
      const shift = Date.parse(`${ud}T00:00:00Z`) / 1000 - AP_BASE;
      for (const f of list) {
        const t = new Date((f.lastSeen + shift + 4 * 3600) * 1000);
        const d = t.toISOString().slice(0, 10); const h = t.getUTCHours();
        if (d < from || d > day) continue;
        const key = `${ap}|${d}|${h}`; landedMap.set(key, (landedMap.get(key) || 0) + 1);
        if (airport === 'both' || airport === ap) {
          const o = f.estDepartureAirport || null;
          origins.window.set(o, (origins.window.get(o) || 0) + 1);
          if (d === day) origins.day.set(o, (origins.day.get(o) || 0) + 1);
        }
      }
    }
  }
  coverage.push({ airport: 'OMDB', utc_day: utcToday, status: 'not_published', reason: 'OpenSky has not published this day yet — its flights arrive in a nightly batch' });
  const landed = [...landedMap].map(([k, n]) => { const [a, d, h] = k.split('|'); return { airport: a, d, h: Number(h), n }; });
  /* Today's live watch: the confirmed shape of the same hour a day earlier,
     at about seven in ten (what the receivers' coverage makes plausible). */
  const live = []; const liveHours = [];
  for (let t = Date.parse(`${utcToday}T00:00:00Z`); t <= nowMs; t += 3600e3) {
    const at = new Date(t + 4 * 3600e3); const d = dubaiDay(new Date(t)); const h = at.getUTCHours();
    if (d < from || d > day) continue;
    liveHours.push({ d, h, polls: 30, polls_ok: h === 6 ? 9 : 30, last_error: h === 6 ? 'OpenSky answered HTTP 503' : null });
    for (const ap of ['OMDB', 'OMDW']) live.push({ airport: ap, d, h, n: Math.round((landedMap.get(`${ap}|${apAddDays(d, -1)}|${h}`) || 0) * 0.7) });
  }
  const lAt = (d, h) => (landedMap.get(`OMDB|${d}|${h}`) || 0) + (airport === 'OMDB' ? 0 : landedMap.get(`OMDW|${d}|${h}`) || 0);
  const bookings = [];
  for (let i = 0; i < days; i++) {
    const d = apAddDays(from, i);
    for (let h = 0; h < 24; h++) {
      const prev = h ? lAt(d, h - 1) : lAt(apAddDays(d, -1), 23);
      const pu = Math.floor(prev / 6);
      if (pu) bookings.push({ d, h, platform: 'uber', pu: 'OMDB', dr: null, n: Math.ceil(pu * 0.6), done: Math.ceil(pu * 0.5), noaddr: 0,
        revenue: Math.ceil(pu * 0.5) * 71.5, priced: Math.ceil(pu * 0.5) });
      if (pu > 1) bookings.push({ d, h, platform: 'hotel', pu: 'OMDB', dr: null, n: Math.floor(pu * 0.4), done: Math.floor(pu * 0.4), noaddr: 0,
        revenue: Math.floor(pu * 0.4) * 118, priced: Math.floor(pu * 0.4) });
      bookings.push({ d, h, platform: 'bolt', pu: null, dr: 'OMDB', n: 1 + (h % 3 === 0 ? 1 : 0), done: 1, noaddr: 0, revenue: 59, priced: 1 });
      bookings.push({ d, h, platform: 'uber', pu: null, dr: h % 5 === 0 ? 'OMDW' : null, n: 18 + (h % 7), done: 15, noaddr: 0, revenue: 15 * 62.5, priced: 15 });
      bookings.push({ d, h, platform: 'yango', pu: null, dr: null, n: 3, done: 2, noaddr: 1, revenue: 2 * 51, priced: 2 });
    }
  }
  const rows = (m) => [...m].map(([origin, n]) => ({ origin, n }));
  r.json(airportShape({ day, airport, days, fleet: req.query.fleet || null, nowMs, coverage, landed, live, liveHours, bookings,
    originsDay: rows(origins.day), originsWindow: rows(origins.window),
    runs: { arrivals: { status: 'ok', error: null, finished_at: new Date(nowMs - 3 * 3600e3).toISOString() },
      live: { status: 'ok', error: null, finished_at: new Date(nowMs - 60e3).toISOString() } },
    liveCheck: { checked: 1180, matched: 1032, confirmed_watched: 1490, caught: 1032 }, backfillDays: 30 }));
});

/* WHERE THE MONEY WENT (api/earnings_breakdown_routes.js, FIX-STATUS EBD):
   one driver's month in the shape production answered for a real one on
   2026-12-17 — Uber four whole weeks and two cut ones, Bolt from Bolt's own
   orders with nine bookings that never ran whose quoted price is kept in raw and
   counted nowhere (FIX-STATUS BQP). */
app.get('/api/driver/money-breakdown', (_req, r) => r.json({
  from: dayISO(29), to: dayISO(0), person_id: 401,
  uber: { weeks: [
    { week_start: dayISO(35), week_end: dayISO(29), whole: false, days_in: 1, gross: 479.56, fees: 119.89, net: 359.66, cash: 60.13, tips: 1.14, salik: 0.6, paid: null, paid_days: 0, owed_after_cash: 299.53, residual: null, why: 'only 1 of this week\u2019s 7 days is in these dates: the statement\u2019s share of it is here, its payout rows are dated outside these dates, with the rest of the week' },
    { week_start: dayISO(28), week_end: dayISO(22), whole: true, days_in: 7, gross: 3026.94, fees: 756.84, net: 2270.17, cash: 435.54, tips: null, salik: 4.2, paid: 1845.08, paid_days: 6, owed_after_cash: 1834.63, residual: 10.45, why: 'the payout also carries Salik (AED 4.20) and Uber\u2019s own adjustments, which the statement\u2019s net leaves out' },
    { week_start: dayISO(21), week_end: dayISO(15), whole: true, days_in: 7, gross: 2885.47, fees: 721.42, net: 2164.05, cash: 184.8, tips: 6.02, salik: 6.3, paid: 2005.57, paid_days: 7, owed_after_cash: 1979.25, residual: 26.32, why: 'the payout also carries tips (AED 6.02), Salik (AED 6.30) and Uber\u2019s own adjustments, which the statement\u2019s net leaves out' },
    { week_start: dayISO(14), week_end: dayISO(8), whole: true, days_in: 7, gross: 2225.86, fees: 556.5, net: 1669.36, cash: 223.93, tips: 55.37, salik: 8.4, paid: 1520.05, paid_days: 6, owed_after_cash: 1445.43, residual: 74.62, why: 'the payout also carries tips (AED 55.37), Salik (AED 8.40) and Uber\u2019s own adjustments, which the statement\u2019s net leaves out' },
    { week_start: dayISO(7), week_end: dayISO(1), whole: true, days_in: 7, gross: 2329.95, fees: 582.54, net: 1747.41, cash: 178.78, tips: 10.01, salik: 6.3, paid: 1614.54, paid_days: 6, owed_after_cash: 1568.63, residual: 45.91, why: 'the payout also carries tips (AED 10.01), Salik (AED 6.30) and Uber\u2019s own adjustments, which the statement\u2019s net leaves out' },
  ].map((w) => ({ ...w, paid_basis: w.paid == null ? null : 'daily', itemised: true })),
  gross: 10947.78, fees: 2737.19, net: 8210.65, cash: 1083.18, tips: 72.54, salik: 25.8, paid: 6985.24, fee_pct: 25,
  unitemised_weeks: [], whole_weeks: 4, cut_weeks: 1 },
  bolt: { source: 'bolt_orders', rides: 9, price: 1088, commission: 275.73, commission_pct: 25.3, net: 812.27,
    fees: { n: 1, commission: 4.1, net: 11.51 }, earned: 823.78,
    cash: { rides: 3, kept: 439, commission_owed: 114.13 }, in_app: { rides: 6, price: 649, net: 498.91 },
    owed_to_fleet: 384.78, quoted_not_run: { bookings: 9, amount: 623, counted: false }, why: null },
  hotel: null, yango: null,
  cash_trips: [{ platform: 'bolt', trips: 3, cash: 454 }, { platform: 'uber', trips: 16, cash: 1023.02 }],
  total: { earned: 9034.43, parts: [{ platform: 'uber', earned: 8210.65, basis: 'after Uber\u2019s fee (its statements)' },
    { platform: 'bolt', earned: 823.78, basis: 'after Bolt\u2019s commission (its own orders)' }],
  tile_net_earnings: 9334.25, difference: 299.82,
  why_different: 'The Net earnings tile adds Uber after its fee to Bolt\u2019s trip prices BEFORE Bolt\u2019s commission, which Bolt states on every order. This total takes Bolt from Bolt\u2019s own orders.' },
}));

/* DRIVER CATEGORY (api/driver_category_routes.js, FIX-STATUS DCT). Eight of
   the directory's people, one in each state the page draws: Company in all
   three subcategories (one New Driver ten days from day 91, one with a
   cancellation dated ahead), an Investor, a cancellation still driving and
   still live, and two not yet set — one driving, one not. The directory
   addresses them as 100+i and the person pages as 401+i (the mock's two id
   spaces), so the history answers either. A save is kept in memory. */
const DCAT_SEED = [
  { category: 'company', subcategory: 'commissioned', since: -300 },
  { category: 'company', subcategory: 'new', since: -80 },
  { category: 'company', subcategory: 'fixed_salary', since: -200 },
  { category: 'investor', since: -150 },
  { category: 'cancelled', since: -15, lwd: -20, cancelled_on: -15, reason: 'resigned' },
  null,
  null,
  { category: 'company', subcategory: 'new', since: -30, next: { category: 'cancelled', at: 5, lwd: 4, reason: 'end_of_contract' } },
];
const DCAT_SAVED = [];
/* Last month's tiers, one state each: final A, B and C, an override, no tier
   for a cancellation, not set, and a New Driver who started inside the month. */
const dcatLastMonth = () => { const d = new Date(`${dayISO(0).slice(0, 7)}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
const DCAT_TIER_SEED = [
  { tier: 'A', revenue: 16825.69 }, { tier: 'B', revenue: 9620 }, { tier: 'C', revenue: 4492 },
  { tier: 'A', computed: 'B', revenue: 11200, override: 'Investor paid the full EMI early' },
  { reason: 'cancelled', revenue: 7100 }, { reason: 'not_set', revenue: 13025.23 }, { reason: 'not_set', revenue: null },
  { reason: 'not_whole_month', revenue: 5300 },
];
const DCAT_REASONS = { not_set: 'no category on the month\u2019s last day', cancelled: 'cancelled on the month\u2019s last day',
  not_whole_month: 'not in a tiered category for the whole month \u2014 no tier before their first full month',
  no_threshold: 'no threshold set covers their category yet', no_money: 'no money on file for the month',
  commission_unmeasured: 'part of their money is on Bolt or Yango bookings the platform gave no commission figure for (no Bolt order, no fee in Yango\u2019s payment ledger), and it gave none for any priced booking that month to measure its share on, so their money after commission is not known' };
const DCAT_SETS = [
  { id: 1, effective_month: '2026-11', fleet_id: null, category: null, subcategory: null, a_from: 12000, b_from: 8000, retired: false, note: 'Opening thresholds', set_by: 'owner@example.test', set_at: '2026-12-17T09:00:00.000Z' },
  { id: 2, effective_month: '2026-11', fleet_id: null, category: 'company', subcategory: 'new', a_from: 8000, b_from: 5000, retired: false, note: null, set_by: 'owner@example.test', set_at: '2026-12-17T09:05:00.000Z' },
];
function dcatTier(i) {
  const t = DCAT_TIER_SEED[i];
  const month = dcatLastMonth();
  const finalFrom = `${(() => { const d = new Date(`${month}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); })()}-05`;
  return { month, tier: t.tier || null, computed: t.computed || t.tier || null, status: 'final', final_from: finalFrom,
    reason: t.reason || null, reason_text: t.reason ? DCAT_REASONS[t.reason] : null,
    overridden: Boolean(t.override), override_reason: t.override || null, override_by: t.override ? 'owner@example.test' : null };
}
const dcatRow = (i) => {
  const s = DCAT_SEED[i];
  const pid = 100 + i;
  const saved = DCAT_SAVED.filter((x) => x.person_id === pid).at(-1) || null;
  const cur = saved || (s && { category: s.category, subcategory: s.subcategory || null, since: dayISO(-s.since),
    last_working_day: s.lwd != null ? dayISO(-s.lwd) : null, cancelled_on: s.cancelled_on != null ? dayISO(-s.cancelled_on) : null,
    cancel_reason: s.reason || null, set_by: 'hr@example.test', source: 'manual', note: null });
  const newSince = cur?.category === 'company' && cur.subcategory === 'new' ? cur.since : null;
  const day91 = newSince ? new Date(Date.parse(`${newSince}T00:00:00Z`) + 90 * 864e5).toISOString().slice(0, 10) : null;
  const left = day91 ? Math.round((Date.parse(`${day91}T00:00:00Z`) - Date.parse(`${dayISO(0)}T00:00:00Z`)) / 864e5) : null;
  const cancelled = cur?.category === 'cancelled';
  return {
    person_id: pid, name: drivers[i], fleet_id: i % 3 === 2 ? 'egari' : 'ecosine', platforms: i % 3 === 0 ? ['uber', 'yango'] : ['uber'],
    hr_employee_ids: i === 3 ? ['EMP-1765000000000'] : i < 6 ? [`E-${1000 + i}`] : [], company_account: false, last_trip: i === 6 ? null : dayISO(i === 4 ? 5 : 1), trips_recent: i === 6 ? 0 : 40 + i,
    category: cur?.category || null, subcategory: cur?.subcategory || null, since: cur?.since || null, set_by: cur?.set_by || null,
    set_at: cur ? `${dayISO(1)}T09:00:00.000Z` : null, source: cur?.source || null,
    last_working_day: cur?.last_working_day || null, cancelled_on: cur?.cancelled_on || null, cancel_reason: cur?.cancel_reason || null,
    note: cur?.note || null, change_id: cur ? 9000 + i : null,
    next: !saved && s?.next ? { category: s.next.category, subcategory: null, effective_from: dayISO(-s.next.at),
      cancel_reason: s.next.reason, last_working_day: dayISO(-s.next.lwd) } : null,
    new_since: newSince, day91,
    tier: dcatTier(i),
    flags: {
      drove_after: cancelled && i === 4 ? { days: 3, trips: 14, first_day: dayISO(12), last_day: dayISO(5), last_working_day: cur.last_working_day } : null,
      still_live: cancelled && i === 4 ? { accounts: [{ platform: 'uber', state: 'active', seen: dayISO(0) }], car: { plate: 'L45235', day: dayISO(5) }, last_working_day: cur.last_working_day } : null,
      owes: cancelled ? { state: 'nothing_recorded', amount: null, entries: 0, reason: 'No advance or deduction has been recorded on their driver account, so what they owe is not known \u2014 not nought.' } : null,
      not_set: !cur && i !== 6,
      nearing_90: day91 && left <= 14 ? { day91, days_left: left } : null,
    },
  };
};
const DCAT_RULES = { categories: ['company', 'investor', 'cancelled'], subcategories: ['new', 'commissioned', 'fixed_salary'],
  cancel_reasons: ['resigned', 'terminated', 'visa_cancelled', 'absconded', 'end_of_contract', 'other'],
  new_days: 90, nearing_days: 14, not_set_days: 60 };
/* `sees` is null here on purpose. The real route says what THIS reader sees
   on it, from the access gate's judgement (req.fmLevels — the HR officer's
   lift to bookings and cash, DCT7). The mock has no gate and cannot know who
   is reading, so it says nothing, and the page falls back to the reader's own
   levels (drivercategory.js hidden()) — the path test/driver_category_ui's
   HR-without-cash case exercises. The key is present so the shape matches. */
app.get('/api/driver-category', (_, r) => r.json({ today: dayISO(0), rules: DCAT_RULES, rows: drivers.map((_, i) => dcatRow(i)), sees: null,
  notes: { owes: 'Advances and deductions outstanding on the driver account. Cash they may still be holding is not in it: see Cash held by drivers.',
    still_live: 'An Uber, Bolt or Yango account still active, or a car on one of their accounts after their last working day. The hotel channel reports no account state, so it is not judged.',
    fleet: 'A person\u2019s fleet is the one their most recent day of work says.' } }));
/* Investor fees (api/investor_routes.js): everybody the practice list has as
   Investor, and the fees entered since the server started, plus one. */
const INV_FEES = [];
app.get('/api/driver-category/investor-fees', (_, r) => {
  const today = dayISO(0);
  const inv = drivers.map((_n, i) => dcatRow(i)).filter((x) => x.category === 'investor');
  if (inv.length && !INV_FEES.length) INV_FEES.push({ id: 1, person_id: inv[0].person_id, monthly_aed: 2500, starts_on: inv[0].since, ends_on: null, replaces_id: null, note: null, set_by: 'hr@example.test', set_at: `${dayISO(3)}T09:00:00.000Z` });
  const by = (id) => INV_FEES.find((x) => x.replaces_id === id && !x.waits && !x.refused_by)?.id ?? null;
  r.json({ today, people: inv.map((x) => { const fees = INV_FEES.filter((f) => f.person_id === x.person_id)
    .map(({ person_id: _p, ...f }) => ({ mistake: f.monthly_aed == null, waits: false, approved_by: null, approved_on: null, refused_by: null, refused_why: null, ...f, stands: f.monthly_aed != null && !f.waits && !f.refused_by && by(f.id) == null, replaced_by: by(f.id) }));
  return { person_id: x.person_id, name: x.name, is_investor: true, monthly_aed: fees.find((f) => f.stands && f.starts_on <= today && (!f.ends_on || f.ends_on >= today))?.monthly_aed ?? null, has_fee: fees.some((f) => f.stands && f.starts_on <= today && (!f.ends_on || f.ends_on >= today)), fees }; }) });
});
app.post('/api/driver-category/investor-fees', express.json(), (req, r) => {
  const b = req.body || {};
  const row = drivers.map((_n, i) => dcatRow(i)).find((x) => x.person_id === Number(b.person_id));
  if (!row) return r.status(404).json({ error: 'invalid', detail: `There is no person record ${b.person_id}.` });
  if (!b.remove && !(Number(b.monthly_aed) > 0)) return r.status(400).json({ error: 'invalid', detail: 'The monthly fee is an amount above zero, in AED.' });
  const open = INV_FEES.find((x) => x.person_id === row.person_id && x.waits); if (open) return r.status(409).json({ error: 'conflict', detail: `Entry ${open.id} of ${row.name} waits for a second person. Approve it or turn it down first.` });
  const f = { id: INV_FEES.length + 1, person_id: row.person_id, monthly_aed: b.remove ? null : Number(b.monthly_aed), starts_on: b.starts_on || INV_FEES.find((x) => x.id === b.replaces_id)?.starts_on,
    ends_on: b.ends_on || null, replaces_id: b.replaces_id || null, note: b.note || null, set_by: 'fin@example.test', set_at: new Date().toISOString(), waits: true };
  if (b.dry_run === false) INV_FEES.push(f);
  r.json({ ok: true, dry_run: b.dry_run !== false, id: f.id, person_id: row.person_id, name: row.name, fee: f, needs_second: true, sentence: `${b.remove ? `Entry ${f.replaces_id} of ${row.name} is a mistake and stops counting` : `${row.name} pays AED ${f.monthly_aed.toFixed(2)} a month from ${f.starts_on}`}, once a second person approves it.` });
});
app.post('/api/driver-category/investor-fees/answer', express.json(), (req, r) => {
  const b = req.body || {}; const f = INV_FEES.find((x) => x.id === Number(b.id) && x.waits); if (!f) return r.status(409).json({ error: 'conflict', detail: 'That entry was already answered.' });
  if (b.dry_run === false) { f.waits = false; if (b.answer === 'approve') Object.assign(f, { approved_by: 'mgt@example.test', approved_on: dayISO(0) }); else Object.assign(f, { refused_by: 'mgt@example.test', refused_why: b.why }); }
  r.json({ ok: true, dry_run: b.dry_run !== false, id: f.id, sentence: b.answer === 'approve' ? 'It counts from now on.' : 'Turned down. Nothing changes.' });
});
app.get('/api/driver-category/:person/history', (req, r) => {
  const n = Number(String(req.params.person).replace(/^p/i, ''));
  const i = n >= 401 ? n - 401 : n - 100;
  if (!(i >= 0 && i < drivers.length)) return r.status(404).json({ error: 'no such person', person_id: n });
  const row = dcatRow(i);
  const cur = row.category ? { id: row.change_id, category: row.category, subcategory: row.subcategory, effective_from: row.since,
    last_working_day: row.last_working_day, cancelled_on: row.cancelled_on, cancel_reason: row.cancel_reason, note: row.note,
    new_since: row.new_since, source: row.source, set_by: row.set_by, set_at: row.set_at, is_current: true, is_next: false } : null;
  const next = row.next ? { id: 9100 + i, ...row.next, cancelled_on: row.next.effective_from, note: null, source: 'manual',
    set_by: 'hr@example.test', set_at: `${dayISO(0)}T08:00:00.000Z`, is_current: false, is_next: true } : null;
  r.json({ person_id: n, name: row.name, today: dayISO(0), current: cur, next, new_since: row.new_since, day91: row.day91, tier: row.tier,
    rows: [next, cur].filter(Boolean), rules: DCAT_RULES });
});
app.get('/api/driver-category/thresholds', (req, r) => {
  const last = dcatLastMonth();
  const inForce = DCAT_SETS.filter((x) => !x.retired && x.effective_month <= last);
  const m = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? req.query.month : null;
  r.json({ today: dayISO(0), last_month: last, this_month: dayISO(0).slice(0, 7), final_from: dcatTier(0).final_from,
    in_force: { [last]: inForce, [dayISO(0).slice(0, 7)]: inForce, ...(m ? { [m]: DCAT_SETS.filter((x) => !x.retired && x.effective_month <= m) } : {}) },
    all: [...DCAT_SETS].reverse(), fleets: ['ecosine', 'egari'], tiers: ['A', 'B', 'C'],
    rule: 'For each group the latest set effective by the month counts; of those that match a driver, the most specific wins (subcategory, then category, then fleet). A is at least "A from", B at least "B from", otherwise C.' });
});
app.get('/api/driver-category/tiers', (req, r) => {
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? req.query.month : dcatLastMonth();
  const worked = month === dcatLastMonth();
  const rows = worked ? drivers.map((name, i) => {
    const c = dcatRow(i); const t = c.tier; const seed = DCAT_TIER_SEED[i];
    return { person_id: 100 + i, name, fleet_id: c.fleet_id, company_account: false, category: c.category, subcategory: c.subcategory,
      /* TIERNET: revenue is after Bolt's and Yango's commission; the people
         with a Yango account (every third) carry a Bolt and a Yango share. */
      revenue: seed.revenue, money_gross: seed.revenue == null ? null : (i % 3 === 0 ? seed.revenue + 412.5 + 96.2 : seed.revenue),
      bolt_off: seed.revenue != null && i % 3 === 0 ? 412.5 : null, yango_off: seed.revenue != null && i % 3 === 0 ? 96.2 : null,
      days_driven: seed.revenue == null ? 0 : 26, days_no_money: 0,
      threshold: t.computed ? { id: c.subcategory === 'new' ? 2 : 1, a_from: c.subcategory === 'new' ? 8000 : 12000, b_from: c.subcategory === 'new' ? 5000 : 8000 } : null,
      ...t, computed_at: `${dayISO(0)}T08:20:00.000Z` };
  }) : [];
  const count = (k) => rows.filter((x) => x.tier === k).length;
  void count;
  r.json({ month, today: dayISO(0), final_from: dcatTier(0).final_from, worked_out: rows.length > 0, first_month: dcatLastMonth(),
    rows, reasons: DCAT_REASONS,
    commission: rows.length ? { bolt: { kept: 0.3034, bookings: 144 }, yango: { kept: 0.2209, bookings: 106 } } : null,
    not_worked_out: rows.length ? null : month < dcatLastMonth() ? `Tiers begin with ${dcatLastMonth()}: months before it were never worked out.`
      : 'A month is tiered only once it is over.' });
});
app.post('/api/driver-category/thresholds', express.json(), (req, r) => {
  const b = req.body || {};
  const row = { id: DCAT_SETS.length + 1, effective_month: String(b.effective_month || '').slice(0, 7), fleet_id: b.fleet_id || null,
    category: b.category || null, subcategory: b.subcategory || null, a_from: b.retire ? null : Number(b.a_from), b_from: b.retire ? null : Number(b.b_from),
    retired: b.retire === true, note: b.note || null, set_by: 'you@example.test', set_at: new Date().toISOString() };
  DCAT_SETS.push(row);
  r.json({ ok: true, set: row, recomputed: [{ month: dcatLastMonth(), rows: drivers.length, status: 'final' }] });
});
app.post('/api/driver-category/tier-override', express.json(), (req, r) => {
  const b = req.body || {};
  if (!String(b.reason || '').trim()) return r.status(400).json({ error: 'invalid', detail: 'An override needs a reason.' });
  r.json({ ok: true, id: 1, person_id: b.person_id, month: b.month, tier: { ...dcatTier(0), tier: b.tier || 'A', overridden: Boolean(b.tier), override_reason: b.reason } });
});
app.post('/api/driver-category', express.json(), (req, r) => {
  const b = req.body || {};
  const ids = (b.person_ids || [b.person_id]).map(Number).filter((n) => n >= 100 && n < 100 + drivers.length);
  if (!ids.length) return r.status(404).json({ error: 'no such person' });
  if (!['company', 'investor', 'cancelled'].includes(b.category)) return r.status(400).json({ error: 'invalid', detail: 'category must be one of: company, investor, cancelled.' });
  for (const id of ids) DCAT_SAVED.push({ person_id: id, category: b.category, subcategory: b.category === 'company' ? b.subcategory : null,
    since: b.effective_from || (b.category === 'cancelled' ? b.cancelled_on : dayISO(0)), last_working_day: b.last_working_day || null,
    cancelled_on: b.cancelled_on || null, cancel_reason: b.cancel_reason || null, set_by: 'you@example.test', source: 'manual', note: b.note || null });
  r.json({ ok: true, written: ids.length, unchanged: [], shadowed: [], change: { ...b, set_by: 'you@example.test' } });
});

/* The garage (mock_garage.mjs), before the catch-all below answers for it. */
const garageBook = mountGarageMocks(app); accidentBook.use(garageBook); costBook.use(garageBook); mountGarageHistoryMocks(app, garageBook);
/* The car file (mock_cars.mjs): on the same plates as every page above. */
const carBook = mountCarMocks(app, { plates, drivers });
/* What each Tesla says of itself (mock_tesla.mjs); two of them are cars above. */
mountTeslaMocks(app, { plates: [plates[0], plates[2]] });
app.get(/^\/api\//, (_, r) => r.json([]));
app.use(express.static(join(__dir, 'api', 'public')));
app.get('*', (_, r) => r.sendFile(join(__dir, 'api', 'public', 'index.html')));
/* Exported so a test can mount it on an ephemeral port and compare its shape
   against the real API, rather than only checking that a fixture exists.
   Started directly when run as a script, which is how the browser smoke test
   uses it. */
export { app };
export const serve = (port = Number(process.env.PORT) || 8099) =>
  app.listen(port, () => console.log(`mock api on http://localhost:${port}`));
if (process.argv[1] && process.argv[1].endsWith('mockapi.mjs')) serve();
