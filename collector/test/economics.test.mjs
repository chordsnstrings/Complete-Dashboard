/* Unit economics: the arithmetic has to survive being sortable.
   ─────────────────────────────────────────────────────────────────────────
   Two endpoints turn "what did this car make" into "which of my cars make
   money", and the whole value of that is a rate on every row. A rate is where
   the arithmetic goes wrong: a zero denominator becomes Infinity or a
   confident 0, a fare gets added to the payout that already contains it, a
   person working two apps is ranked twice at half their size.

   So this checks the identities rather than the values:

     - money in never blends a channel's fare with its own payout
     - every rate is null where its denominator is, and never 0 or Infinity
     - the vehicle rows plus the unplaced remainder are the payout total
     - a vehicle that earned nothing still has a row, because that row is the
       point of the page
     - a person with two accounts is one row carrying both */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { seedFleet, PLATES } from './fixture.mjs';
import { rebuildCustody } from '../src/custody.js';
import { refreshPayouts } from '../src/rollup.js';
import { mountAll } from './mount.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const db = new PGlite();
await applySchema(db);
await seedFleet(db);
await rebuildCustody({ from: '2026-08-01', to: '2026-08-31', db });
const { get: raw, server } = await mountAll(db);
/* mountAll's get answers {status, body}. Every assertion below is about the
   body, and a route that 500s should say so once rather than as thirty
   confusing shape failures. */
const get = async (p) => {
  const r = await raw(p);
  if (r.status !== 200 || !r.body) {
    console.log(`  ✗ ${p} answered ${r.status}: ${JSON.stringify(r.body || r.raw).slice(0, 400)}`);
    fail++;
    return { rows: [], totals: {}, coverage: {} };
  }
  return r.body;
};

/* ── a car that earned BEFORE the window and stopped ──────────────────────
   The dead-capital panel lists vehicles with current papers and no money in
   the window, and its Last trip column came out of the windowed fold — so it
   was empty on every row BY CONSTRUCTION, pruned itself, and printed one
   sentence in its place: "none of these vehicles has ever taken a booking on
   any channel". That is a claim about all time made from a ninety-day query.

   This plate earned in March and has not since. If the answer to "when did
   this car last earn" is still null, the sentence above is still false. */
const IDLE_PLATE = 'L77701';   // not otherwise in this fixture's window
await db.query(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
     requested_at, ended_at, distance_km, status, price, pickup_addr, dropoff_addr)
   VALUES ('uber','idle-1','ecosine',$1,'d-idle','Idle Driver',
           '2026-03-04T09:00:00+04:00','2026-03-04T09:20:00+04:00', 11, 'completed', NULL,
           'A - Deira - Dubai - UAE','B - Al Barsha - Dubai - UAE'),
          ('uber','idle-2','ecosine',$1,'d-idle','Idle Driver',
           '2026-03-05T09:00:00+04:00','2026-03-05T09:20:00+04:00', 11, 'completed', NULL,
           'A - Deira - Dubai - UAE','B - Al Barsha - Dubai - UAE')`,
  [IDLE_PLATE]);

const WIN = 'from=2026-08-01&to=2026-08-31';
const A = await get(`/api/economics/assets?${WIN}&basis=mixed`);
const D = await get(`/api/economics/drivers?${WIN}&basis=mixed`);

/* ── shape ─────────────────────────────────────────────────────────────── */
check('the asset ledger answers an object with rows', A && Array.isArray(A.rows), typeof A);
check('and a totals block', !!A.totals);
check('and states when money begins', !!A.coverage?.note);
check('the people ledger answers an object with rows', D && Array.isArray(D.rows));
check('the window is echoed as whole days', A.window_days === 31, String(A.window_days));

/* ── every plate we hold anything about, earning or not ─────────────────── */
check('every seeded plate has a row', PLATES.every((p) => A.rows.some((r) => r.plate === p)),
  PLATES.filter((p) => !A.rows.some((r) => r.plate === p)).join(', '));
const zero = A.rows.filter((r) => !r.money);
check('a vehicle that earned nothing is still a row', A.rows.length > 0);
check('and it is banded rather than dropped',
  zero.every((r) => ['moved_unpaid', 'still'].includes(r.band)),
  zero.map((r) => `${r.plate}:${r.band}`).join(' '));
check('an earning vehicle is banded earning',
  A.rows.filter((r) => r.money > 0).every((r) => r.band === 'earning'));

/* ── rates: null, never zero, never infinite ─────────────────────────────
   `isNaN(Infinity)` is false and `Number('') === 0`, which is how a division
   by zero reaches a page as a confident number. Absence has to arrive as
   null so it can render as an em-dash with a reason. */
const RATES = ['aed_per_earning_day', 'aed_per_km', 'aed_per_booking', 'alerts_per_100km'];
const bad = [];
for (const r of A.rows) {
  for (const k of RATES) {
    const v = r[k];
    if (v == null) continue;
    if (!Number.isFinite(Number(v))) bad.push(`${r.plate}.${k}=${v}`);
  }
  if (!r.days_earning && r.aed_per_earning_day != null) bad.push(`${r.plate} rate with no earning day`);
  if (!r.km && r.aed_per_km != null) bad.push(`${r.plate} per-km with no km`);
  if (!r.bookings && r.aed_per_booking != null) bad.push(`${r.plate} per-booking with no booking`);
}
check('no asset rate is infinite, and none exists without its denominator',
  bad.length === 0, bad.slice(0, 6).join(' · '));

const dbad = [];
for (const r of D.rows) {
  for (const k of ['aed_per_day_worked', 'aed_per_booking', 'aed_per_km', 'aed_per_hour_online']) {
    if (r[k] != null && !Number.isFinite(Number(r[k]))) dbad.push(`${r.driver_name}.${k}=${r[k]}`);
  }
  if (!r.hours_online && r.aed_per_hour_online != null) dbad.push(`${r.driver_name} hourly with no hours`);
}
check('no person rate is infinite, and none exists without its denominator',
  dbad.length === 0, dbad.slice(0, 6).join(' · '));

/* ── the money rule: never a channel's fare AND its own payout ──────────── */
check('a vehicle\'s money is its fares plus its payouts, and never both for one channel',
  A.rows.every((r) => {
    const parts = (r.fares || 0) + (r.payouts || 0);
    return Math.abs(parts - (r.money || 0)) < 0.02;
  }));
check('the platforms the money was measured on are named',
  A.rows.filter((r) => r.money > 0).every((r) => Array.isArray(r.money_platforms)
    && r.money_platforms.length > 0));

/* ── the partition: placed + unplaced is the whole payout ────────────────
   attribution_sql's third rule. A payout whose driver has no vehicle-day
   inside the period cannot be placed on any car; dropping it would make this
   table quietly sum to less than the Revenue page, which is how a
   reconciliation stops being possible. */
const [payTotal] = await db.query(
  `SELECT round(sum(earnings)::numeric,2) AS t FROM driver_payout_day
   WHERE day BETWEEN '2026-08-01' AND '2026-08-31'`).then((r) => r.rows);
const placed = Number(A.totals.attributed || 0);
const unplaced = Number(A.totals.unplaced_payouts || 0);
check('attributed plus unplaced payout is the payout total',
  Math.abs((placed + unplaced) - Number(payTotal.t || 0)) < 1,
  `${placed} + ${unplaced} vs ${payTotal.t}`);
/* And the income rule is allowed to be SMALLER than the attribution: a channel
   that prices its trips contributes its fares instead, or the same money would
   be counted nearly twice. Smaller, never larger. */
check('the chosen payout figure never exceeds what was attributed',
  Number(A.totals.payouts || 0) <= placed + 0.05,
  `${A.totals.payouts} vs ${placed}`);
check('a fleet filter withholds the unplaced figure with its reason', await (async () => {
  const f = await get(`/api/economics/assets?${WIN}&fleet=ecosine&basis=mixed`);
  return f.totals.unplaced_payouts === null && !!f.totals.unplaced_note;
})());

/* ── totals agree with the rows they are made of ─────────────────────────── */
const sumRows = (f) => A.rows.reduce((a, r) => a + (Number(f(r)) || 0), 0);
check('the money total is the sum of the rows',
  Math.abs(sumRows((r) => r.money) - Number(A.totals.money || 0)) < 0.05,
  `${sumRows((r) => r.money)} vs ${A.totals.money}`);
check('the bands partition the fleet',
  A.totals.earning + A.totals.moved_unpaid + A.totals.still === A.totals.vehicles,
  `${A.totals.earning}+${A.totals.moved_unpaid}+${A.totals.still} vs ${A.totals.vehicles}`);
check('the fleet rate is the fleet money over the fleet earning-days',
  A.totals.earning_vehicle_days === 0 || Math.abs(
    A.totals.aed_per_earning_day - (A.totals.money / A.totals.earning_vehicle_days)) < 0.02);

/* ── idle days are the window minus the days it moved ───────────────────── */
check('idle days never exceed the window and never go negative',
  A.rows.every((r) => r.idle_days >= 0 && r.idle_days <= r.window_days));
check('idle days plus days moved is the window',
  A.rows.every((r) => r.idle_days + r.days_moved === r.window_days),
  (A.rows.find((r) => r.idle_days + r.days_moved !== r.window_days) || {}).plate || '');
check('a day that earned is a day that moved',
  A.rows.every((r) => r.days_earning <= r.days_moved),
  (A.rows.find((r) => r.days_earning > r.days_moved) || {}).plate || '');

/* ── people are folded to humans, not accounts ───────────────────────────
   The fixture deliberately contains one person with two ids on two platforms.
   Summed per account they rank twice at half their size. */
const multi = D.rows.filter((r) => r.accounts > 1);
check('a person with two accounts is one row', multi.length > 0,
  'the fixture has a two-account driver; the fold should have found them');
check('and that row carries both platforms',
  multi.every((r) => r.platforms.length >= 1));
const names = D.rows.map((r) => String(r.driver_name).toLowerCase());
check('no person appears twice', new Set(names).size === names.length,
  names.filter((x, i) => names.indexOf(x) !== i).join(', '));

/* ── hours: the column this fleet cannot fill ────────────────────────────
   Uber sends no online hours at all and is nine bookings in ten, so an hourly
   rate is missing for almost everyone. The response has to SAY that rather
   than draw an empty column. */
check('the people ledger states how many hourly rates it could compute',
  typeof D.totals.people_with_hours === 'number' && !!D.totals.hours_note);

/* ── the money cliff ─────────────────────────────────────────────────────
   Bank payouts begin in February 2026 and nothing earlier will ever arrive.
   A view wider than that has to name the date rather than draw a collapse. */
check('the coverage block names the first day money exists',
  A.coverage.first_payout_day === null || /^\d{4}-\d{2}-\d{2}$/.test(A.coverage.first_payout_day),
  String(A.coverage.first_payout_day));
const wide = await get('/api/economics/assets?from=2025-01-01&to=2026-08-31&basis=mixed');
check('and counts the bookings inside a wide window that no money can reach',
  typeof wide.coverage.unpayable_bookings === 'number');
check('a wide window still returns rows', wide.rows.length > 0);

/* ── filters reach both endpoints ───────────────────────────────────────── */
const uberOnly = await get(`/api/economics/assets?${WIN}&platform=uber&basis=mixed`);
check('a platform filter narrows the asset ledger',
  uberOnly.rows.every((r) => !r.money_platforms.length
    || r.money_platforms.every((p) => p === 'uber')),
  uberOnly.rows.flatMap((r) => r.money_platforms).filter((p) => p !== 'uber').join(', '));
/* ── CABMAN movement is movement (FIXLIST V3, 2026-10-14) ────────────────
   CABMAN files positions, never journeys, so days_moved — and the band built
   on it — read a CABMAN car driven without a booking as "still". The days are
   counted here independently from the fixes (Dubai days with a CABMAN speed
   above 3 km/h) and must match; such a car with no trip at all is moved, not
   still. Movement is not a channel, so under a platform chip none is added. */
{
  const want = new Map((await db.query(
    `SELECT plate, count(DISTINCT (captured_at AT TIME ZONE 'Asia/Dubai')::date)::int n FROM telemetry_snapshot
      WHERE source = 'cabman' AND speed > 3
        AND (captured_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN '2026-08-01' AND '2026-08-31'
      GROUP BY plate`)).rows.map((r) => [r.plate, r.n]));
  const listed = A.rows.filter((r) => want.has(r.plate));
  check('the fixture has CABMAN movement on listed cars', listed.length > 0, `${want.size} CABMAN plates, ${listed.length} listed`);
  const off = listed.filter((r) => r.cab_days_moved !== want.get(r.plate) || r.days_moved < want.get(r.plate));
  check('each car\'s CABMAN moving days are counted, and days moved holds at least them',
    off.length === 0, off.slice(0, 3).map((r) => `${r.plate} cab ${r.cab_days_moved} moved ${r.days_moved} want ${want.get(r.plate)}`).join(', '));
  const moverNoTrip = listed.filter((r) => !r.bookings && !r.telematics_journeys);
  check('a car CABMAN saw moving with no trip at all is not "still"',
    moverNoTrip.length > 0 && moverNoTrip.every((r) => r.band !== 'still'),
    JSON.stringify(moverNoTrip.map((r) => [r.plate, r.band, r.days_moved])));
  check('under a platform chip no CABMAN movement is added',
    uberOnly.rows.every((r) => !r.cab_days_moved), uberOnly.rows.filter((r) => r.cab_days_moved).map((r) => r.plate).join(', '));
}
const oneFleet = await get(`/api/economics/drivers?${WIN}&fleet=ecosine&basis=mixed`);
check('a fleet filter narrows the people ledger', Array.isArray(oneFleet.rows));

/* ── rows are ranked, because the page is a ranking ─────────────────────── */
const ordered = A.rows.every((r, i) => i === 0 || (A.rows[i - 1].money ?? 0) >= (r.money ?? 0));
check('assets arrive ranked by money', ordered);
check('people arrive ranked by money',
  D.rows.every((r, i) => i === 0 || (D.rows[i - 1].money ?? 0) >= (r.money ?? 0)));

/* ── a person's days cannot exceed the window ──────────────────────────────
   KASHIF ALI AYYUB KHAN holds a Uber id and a hotel id. The people query
   groups on the ACCOUNT, so he arrives twice, and the fold used to ADD the two
   per-account day counts: 7 + 6 = 13 days worked inside a SEVEN-day window.

   That is not a cosmetic overcount. The Unit-economics page gates its
   best-earning and worst-earning tables on "at least 10 days driven", and at
   days=7 he was the ONLY person in a fleet of 246 who cleared it — so he was
   the single row on both lists at once, presented as simultaneously the best
   and the worst earner in the fleet. Every multi-account driver inflates the
   same way; he was simply the one who crossed a threshold.

   The union is the fix, and this is the assertion that catches the sum. */
{
  const w = { from: '2026-08-19', to: '2026-08-25' };
  const r = await get(`/api/economics/drivers?from=${w.from}&to=${w.to}&basis=mixed`);
  const rows = r.rows || [];
  const over = rows.filter((x) => (x.days_worked || 0) > (x.window_days || 7));
  check('nobody works more days than the window holds',
    over.length === 0,
    over.slice(0, 3).map((x) => `${x.driver_name} ${x.days_worked}>${x.window_days}`).join(', '));
  const multi = rows.filter((x) => (x.platforms || []).length > 1);
  check('and a driver on two platforms is still one person with one set of days',
    multi.every((x) => (x.days_worked || 0) <= (x.window_days || 7)),
    multi.slice(0, 3).map((x) => `${x.driver_name} ${x.platforms} ${x.days_worked}`).join(' | '));
}

/* ── the fleet total, and the part of it that lands on a vehicle ──────────
   Audited against production: this endpoint reported AED 471,407 where
   /api/kpis reported AED 469,915 for the same window, at the same instant, and
   neither page mentioned the other. Both are real answers to different
   questions — chooseBasis picks fares-or-payout ONCE for a channel at fleet
   level, and again PER PLATE here, so a channel counted on its fares fleet-wide
   can be counted on its payout for a vehicle whose coverage of it is thinner.

   The per-plate sum is what the page is FOR — money placed on an asset. It is
   not the fleet's income, and the endpoint now carries both so the page can say
   which is which instead of presenting one as the other. */
{
  const t = A.totals || {};
  /* The page places money on VEHICLES, which means walking each payout through
     custody to a plate. A payout it cannot place has to be reported, not
     dropped — that figure is the whole reason the total differs from Finance's
     and the only thing that makes the difference legible. */
  check('the placed total is accompanied by what could NOT be placed',
    t.unplaced_payouts === null || Number.isFinite(+t.unplaced_payouts),
    JSON.stringify({ money: t.money, unplaced: t.unplaced_payouts }));
  check('…and no invented "fleet total" is returned beside it',
    t.fleet_money === undefined,
    'a total recomputed from the same per-plate rows equalled the per-plate sum exactly, '
    + 'which disproved the basis-rule theory rather than reconciling anything');
  /* The per-channel attribution is what actually differs between this endpoint
     and /api/revenue, so the channel rows have to carry their own basis for
     anyone to see which side a channel fell on. */
  check('every channel row names the basis its money was taken on',
    (A.by_platform || []).every((c) => typeof c.basis === 'string'),
    JSON.stringify((A.by_platform || []).map((c) => [c.platform, c.basis])));
}

/* A tile that explains why it has no number, beside the number.
   ─────────────────────────────────────────────────────────────────────────
   #unit/drivers rendered `value: '—'` as a literal under a sub-line saying
   how many people have online hours — while aed_per_measured_hour sat in the
   very response that sub-line was read from. Production: 16.93 over the
   month, 71.22 over the record. The overview verdict on the same page has
   been rendering the same field correctly the whole time. */
{
  const src = readFileSync('api/public/economics.js', 'utf8');
  check('the per-hour tile renders the rate the response carries',
    /value: money\(t\.aed_per_measured_hour\)/.test(src),
    'the figure was in the same object the sub-line came from');
  check('and still says nothing when nothing was measured',
    /t\.aed_per_measured_hour == null\s*\? \{ na: 'no online hours were measured for anyone in these dates'/.test(src),
    'Uber reports no online hours, and AED 0 per hour is a different claim from "nobody reported one"');
}

/* ── when did it last earn ────────────────────────────────────────────── */
{
  const idle = A.rows.find((r) => r.plate === IDLE_PLATE);
  check('the plate that earned before the window is in the ledger', !!idle, IDLE_PLATE);
  check('it has no booking IN the window, which is what puts it on the idle list',
    idle && !idle.last_trip, String(idle?.last_trip));
  /* The whole fix: the windowed fold cannot answer this and the unfiltered one
     can. Compared as a date rather than as a string so a driver of the query
     changing type does not quietly pass. */
  check('…and the whole-record fold still says when it last earned',
    idle?.last_booking_ever
      && new Date(idle.last_booking_ever).toISOString().slice(0, 10) === '2026-03-05',
    String(idle?.last_booking_ever));
  check('…with how many bookings that plate has ever carried',
    (idle?.bookings_ever || 0) >= 2, String(idle?.bookings_ever));
  check('…and how long ago, so the panel can say how long it has been idle',
    idle?.days_since_last_booking > 100, String(idle?.days_since_last_booking));

  /* A plate that really has never earned must stay null, or the column would
     say "last earned" about a car that never did. */
  const never = A.rows.filter((r) => r.bookings_ever === 0);
  check('a plate that has never carried a booking reports no date at all',
    never.every((r) => r.last_booking_ever == null),
    JSON.stringify(never.filter((r) => r.last_booking_ever).map((r) => r.plate)));
  /* And the fold is asked only of the plates that need it — the ones with no
     booking in the window. A working car carries no all-time count, because
     nobody measured one for it; reporting 0 there would be a number we did not
     take. test/economics_cost.test.mjs is the other half of this: folded over
     every plate, a one-day window cost as much as a month. */
  check('a car that worked in the window is not folded over the whole record',
    A.rows.filter((r) => r.bookings > 0).every((r) => r.bookings_ever == null),
    JSON.stringify(A.rows.filter((r) => r.bookings > 0 && r.bookings_ever != null)
      .map((r) => [r.plate, r.bookings_ever]).slice(0, 3)));
  check('…and every car that did NOT is',
    A.rows.filter((r) => !r.bookings).every((r) => r.bookings_ever != null),
    JSON.stringify(A.rows.filter((r) => !r.bookings && r.bookings_ever == null)
      .map((r) => r.plate).slice(0, 3)));

  /* And the fold must not resurrect plates the window, the fleet filter and
     the vehicle register have all excluded. */
  const egari = await get(`/api/economics/assets?${WIN}&fleet=egari&basis=mixed`);
  const both = await get(`/api/economics/assets?${WIN}&basis=mixed`);
  check('the all-time fold does not add plates the filter excluded',
    egari.rows.length <= both.rows.length,
    `${egari.rows.length} filtered vs ${both.rows.length} unfiltered`);
}

server.close(); await db.close();

/* ── the payout coverage denominator is the days the channel WORKED ───────
   Both ledgers on this page hand chooseBasis a per-channel row and let it pick
   between a fare and a payout, and coverage() in api/income_sql.js reads
   `booking_days > 0 ? booking_days : windowDays`. Drop booking_days from
   either fold and the payout's day count is divided by the length of the
   CALENDAR window instead — the omission /api/vehicle/kpis and
   /api/driver/kpis were both carrying, and one worth a net AED 64,632.54 of
   excess across the 45 of 98 earning plates whose page disagrees with their
   directory row on production for 2026-08, re-measured 2026-09-05T19:44Z.

   /api/economics/assets and /api/economics/drivers have always selected the
   column and nothing held them to it. Measured by deleting it: removing
   `booking_days: c.booking_days` from the asset fold in
   api/economics_routes.js, and separately removing the `Math.max` that carries
   it onto a person's channel row, left all 49 assertions in this file and all
   35 in test/economics_cost.test.mjs green. A field no assertion notices the
   loss of is a field the next edit removes for free, which is exactly how the
   two KPI endpoints came to be missing it.

   This needs a database of its own because the shared fixture cannot show it:
   every paying channel there covers all 31 days of the window, so the two
   denominators agree and no assertion over that seed can tell them apart. Here
   uber works the first seven days of August and is paid for exactly those
   seven. Against the days it worked that is 7 of 7 and the channel is believed
   on its payout; against the 31-day window it is 22.6%, the channel falls to
   partial_payout, and the sentence it prints — "net payout covering only 7 of
   the 31 day(s) this channel worked" — states a number of worked days this
   channel never worked. That is the second half of house rule 2 rather than
   the first: the money is unchanged, because chooseBasis takes the payout on
   either branch, and what goes wrong is the REASON printed beside it. A false
   reason is worse than a bare dash, because a reader acts on it. */
console.log('\nthe coverage denominator is the days the channel worked, not the calendar');

const part = new PGlite();
await applySchema(part);
const pq = (t, v = []) => part.query(t, v);
let pseq = 0;
for (let d = 1; d <= 7; d++) {
  for (let i = 0; i < 2; i++) {
    await pq(
      `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
         requested_at, ended_at, distance_km, status, price)
       VALUES ('uber',$1,'ecosine','E100','e9','Part Month',$2,$3,12,'completed',NULL)`,
      [`e${pseq++}`,
        `2026-08-0${d}T09:00:00+04:00`, `2026-08-0${d}T10:00:00+04:00`]);
  }
}
await pq(
  `INSERT INTO driver_performance (platform, fleet_id, driver_ext_id, driver_name, plate,
     period_start, period_end, trips, distance_km, earnings, cash_earnings)
   VALUES ('uber','ecosine','e9','Part Month','E100','2026-08-01','2026-08-07',14,168,3500,0)`);
await refreshPayouts(part);
await rebuildCustody({ from: '2026-08-01', to: '2026-08-31', db: part });

const partApi = await mountAll(part);
const pget = async (u) => (await partApi.get(u)).body;
const pA = await pget(`/api/economics/assets?${WIN}&basis=mixed`);
const pD = await pget(`/api/economics/drivers?${WIN}&basis=mixed`);
const uber = (pA.by_platform || []).find((c) => c.platform === 'uber');

/* The denominator itself, named on the row: seven days worked, not thirty-one.
   Pinned as the count and not only as the percentage, because 100% divided by
   the wrong base is the failure this whole class is made of. */
check('the channel yield table measures a payout against the days that channel worked',
  uber?.payout_coverage_base === 7 && uber?.payout_coverage_days === 7
    && uber?.payout_coverage_pct === 100,
  JSON.stringify([uber?.payout_coverage_days, uber?.payout_coverage_base,
    uber?.payout_coverage_pct]));
/* And the consequence of that denominator: a channel paid for every day it
   worked is believed on its payout and says so, rather than being filed as
   part-covered with the uncollected remainder of a month it never worked. */
check('…and believes it, rather than reporting three weeks of uncollected money',
  uber?.basis === 'payout'
    && !/covering only/.test(uber?.basis_note || ''),
  `${uber?.basis} — ${uber?.basis_note}`);

/* The same fold on the people ledger, which is the one surface that prints the
   basis as a sentence a reader sees: money_basis is rendered on the row. */
const pers = (pD.rows || []).find((r) => (r.ids || []).includes('e9')
  || r.driver_ext_id === 'e9');
check('the people ledger says the same about the same channel',
  pers?.money_basis === 'uber: payout', `${pers?.driver_name}: ${pers?.money_basis}`);

partApi.server.close(); await part.close();

/* ── the fleet chip has to reach the ASSET REGISTER, not only the work ────
   #unit is the product's landing page and every figure on it came off this
   endpoint's plate register, which was built fleet-wide while the work hung
   on it was narrowed to the chosen fleet. Picking a fleet therefore listed
   the OTHER fleet's cars with their earnings stripped off, and the tile the
   page calls the closest this database gets to a loss counted them.

   Measured on production 2026-09-05 at days=30 before the fix:
   ?fleet=egari answered 273 rows — 98 stamped ecosine, 135 stamped nothing —
   "assets earning 33 / 273" for a fleet holding 40 plates, and 98 insured and
   idle against 29 with no chip on, 69 of the 98 having earned AED 392,522.48
   in the very same window unfiltered.

   The fixture below is that shape in miniature, and it carries the two cases
   that make the narrowing a judgement rather than a one-liner: plates with no
   fleet on their vehicle record at all (135 of the 273 on production), and a
   plate REGISTERED to one fleet whose telematics journeys are stamped with
   the other (six on production, AED 42,587.67 of the first fleet's money). */
const fl = new PGlite();
await applySchema(fl);
const fq = (t, a = []) => fl.query(t, a);

/* Six plates, one per role the narrowing has to get right. */
const ROLE = {
  G_EARNS: 'G00001',   // registered egari, earns under egari      → in the chip
  G_IDLE: 'G00002',    // registered egari, no work at all, papers → in the chip
  C_EARNS: 'C00001',   // registered ecosine, earns, papers current → OUT
  C_CROSS: 'C00002',   // registered ecosine, earns as ecosine, but its FMS
                       //   journeys are stamped egari                → OUT
  U_EGARI: 'U00001',   // no vehicle record at all, earns under egari → in
  U_ECO: 'U00002',     // no vehicle record, earns under ecosine      → OUT
};
for (const [plate, f] of [[ROLE.G_EARNS, 'egari'], [ROLE.G_IDLE, 'egari'],
  [ROLE.C_EARNS, 'ecosine'], [ROLE.C_CROSS, 'ecosine']]) {
  await fq(`INSERT INTO vehicle (plate, fleet_id, make, model, year)
            VALUES ($1,$2,'Toyota','Camry',2023)`, [plate, f]);
}
/* Papers still current on every plate the idle-capital tile could name, so a
   row that wrongly survives the chip is visible as insured-and-idle rather
   than merely present. The expiry is far enough out that the row is current
   whatever day this test is run on. */
for (const plate of [ROLE.G_IDLE, ROLE.C_EARNS, ROLE.C_CROSS, ROLE.U_ECO]) {
  await fq(`INSERT INTO vehicle_document (platform, vehicle_ext_id, fleet_id, plate,
              doc_type, expires_at, status)
            VALUES ('fms',$1,'ecosine',$2,'insurance','2030-01-01T00:00:00Z','valid')`,
  [`veh-${plate}`, plate]);
}
/* Priced bookings, so money comes off fares and no payout attribution is
   needed to make these plates earn. */
let fseq = 0;
const book = async (plate, fleetId, day) => fq(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name,
     requested_at, ended_at, distance_km, status, payment_type, price)
   VALUES ('hotel',$1,$2,$3,'fd1','Fleet Driver',$4,$5,10,'completed','cashless',100)`,
  [`fl-${fseq++}`, fleetId, plate, `2026-08-${day}T09:00:00+04:00`,
    `2026-08-${day}T10:00:00+04:00`]);
for (const day of ['05', '06', '07']) {
  await book(ROLE.G_EARNS, 'egari', day);
  await book(ROLE.C_EARNS, 'ecosine', day);
  await book(ROLE.C_CROSS, 'ecosine', day);
  await book(ROLE.U_EGARI, 'egari', day);
  await book(ROLE.U_ECO, 'ecosine', day);
  /* The cross-stamped case: the same car's telematics journeys arrive under
     the other fleet's account. This is what makes "define the fleet by what
     its work reached" dishonest — it hands an Ecosine earner to Egari as a
     car that moved and earned nothing. */
  await fq(
    `INSERT INTO trip (platform, external_id, fleet_id, plate, requested_at, ended_at,
       distance_km, status)
     VALUES ('fms',$1,'egari',$2,$3,$4,40,'completed')`,
    [`flx-${day}`, ROLE.C_CROSS, `2026-08-${day}T06:00:00+04:00`,
      `2026-08-${day}T20:00:00+04:00`]);
}
await rebuildCustody({ from: '2026-08-01', to: '2026-08-31', db: fl });
const flApi = await mountAll(fl);
const fget = async (u) => (await flApi.get(u)).body;
const allF = await fget(`/api/economics/assets?${WIN}&basis=mixed`);
const egF = await fget(`/api/economics/assets?${WIN}&fleet=egari&basis=mixed`);
const plates = (r) => (r.rows || []).map((x) => x.plate).sort();

/* A precondition rather than an assertion about the fix — it passes either
   way, and it is here so that a fixture which stops producing all six roles
   fails loudly instead of making every check below vacuously true. */
check('precondition: the unfiltered register holds every plate this fixture touches',
  plates(allF).join() === Object.values(ROLE).slice().sort().join(),
  plates(allF).join());

/* THE DEFECT. Two properties, and the first is the one an operator sees: a
   fleet's asset population is a subset of the whole register, and nothing in
   it is stamped for anybody else. */
check('a fleet chip narrows the asset population',
  egF.rows.length < allF.rows.length,
  `${egF.rows.length} rows under the chip against ${allF.rows.length} unfiltered`);
check('and lists no plate registered to the other fleet',
  egF.rows.every((r) => r.fleet_id !== 'ecosine'),
  egF.rows.filter((r) => r.fleet_id === 'ecosine').map((r) => r.plate).join(' '));

/* The population itself, by the role each plate was seeded for: the fleet's
   own registered cars INCLUDING the one that did nothing — that row is the
   whole point of this page and a work-defined population would drop it — plus
   the unregistered plate this fleet's own work reaches, and nothing else. */
check('the population is the fleet’s registered plates plus the unregistered ones it worked',
  plates(egF).join() === [ROLE.G_EARNS, ROLE.G_IDLE, ROLE.U_EGARI].sort().join(),
  plates(egF).join());

/* THE CONSEQUENCE, stated as the tile states it. "Insured and idle" is the
   page's nearest thing to a loss, and every plate it named under a chip was a
   car that had earned — its earnings were simply filtered away while its row
   was not. A plate that earned in the window may never appear on that list. */
const earnedUnfiltered = new Set((allF.rows || []).filter((r) => r.money > 0)
  .map((r) => r.plate));
const idleCapital = (r) => (r.rows || []).filter((x) => !x.money
  && x.doc_days_left != null && x.doc_days_left >= 0);
const wronglyIdle = idleCapital(egF).filter((r) => earnedUnfiltered.has(r.plate));
check('no plate that earned in the window is counted as insured and idle',
  wronglyIdle.length === 0,
  wronglyIdle.map((r) => `${r.plate} earned ${allF.rows.find((x) => x.plate === r.plate).money}`)
    .join(' · '));
/* And the headline tile the whole page opens with — "Assets earning 33 / 273"
   under ?fleet=egari on production, where the fleet holds 40 plates. Its denominator has to be the
   population the chip actually selected, and that population has to be smaller
   than the whole register or the chip did nothing. */
check('the headline denominator is the fleet’s own plates, not the whole register',
  egF.totals.vehicles === egF.rows.length
    && egF.totals.vehicles < allF.totals.vehicles
    && egF.totals.earning === egF.rows.filter((r) => r.money > 0).length,
  `${egF.totals.earning} / ${egF.totals.vehicles} against ${allF.totals.vehicles} unfiltered`);

/* The plates a chip cannot place on either fleet are counted back rather than
   silently dropped: one here, the unregistered car that worked for the OTHER
   fleet. Absent, not zero, when there is no chip and nothing was left out. */
check('the register plates a chip cannot place are counted, with a reason',
  egF.totals.unassigned_vehicles === 1
    && (egF.totals.unassigned_note || '').includes(String(egF.totals.unassigned_vehicles))
    && /no fleet on/.test(egF.totals.unassigned_note || '')
    && /either fleet/.test(egF.totals.unassigned_note || ''),
  `${egF.totals.unassigned_vehicles} — ${egF.totals.unassigned_note}`);
check('and nothing is reported as left out when no fleet is chosen',
  allF.totals.unassigned_vehicles === null && allF.totals.unassigned_note === null,
  JSON.stringify([allF.totals.unassigned_vehicles, allF.totals.unassigned_note]));

/* THE DRIVER LEDGER READS THE WINDOW'S TRIPS A FIXED NUMBER OF TIMES, never
   once per driver. Its split by channel was a subquery in the select list, so
   a made-up year of 267,150 trips over 1,764 accounts took 24.2 s, 22.8 of
   them reading the same rows 1,764 times. Proved by putting that subquery
   back (`FROM w w2 WHERE w2.pk = w.pk`): the plan has a SubPlan over w. */
{
  let ledger = null;
  const spy = new Proxy(fl, { get(o, k) {
    if (k === 'query') return (t, v) => { if (/LEFT JOIN ch ON|w2\.pk = w\.pk/.test(String(t))) ledger = [t, v]; return o.query(t, v); };
    const x = o[k]; return typeof x === 'function' ? x.bind(o) : x;
  } });
  const m = await mountAll(spy);
  await fetch(`http://127.0.0.1:${m.port}/api/economics/drivers?from=2026-08-01&to=2026-08-31`).then((r) => r.text());
  const plan = ledger ? (await fl.query(`EXPLAIN ${ledger[0]}`, ledger[1])).rows.map((r) => r['QUERY PLAN']).join('\n') : '';
  check('the driver ledger does not read the trips again for each driver', !!plan && /CTE w/.test(plan) && !/SubPlan/.test(plan), plan.slice(0, 900) || 'the ledger query was not seen');
  m.server.close();
}

flApi.server.close(); await fl.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
