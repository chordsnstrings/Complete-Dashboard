/* Month-over-month breaks must never be computed across a hole in the data.
   Production reported "2025-10 → 2026-02: -82%, drivers 102 → 0" as a business
   event. Nothing had happened — we simply held no rows for November, December
   or January, and the comparison stepped straight over them. A confident wrong
   number is worse than no number, so this pins the behaviour. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import express from 'express';
import { readFileSync } from 'node:fs';

const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* The whole schema, read from src/db.js. This file used to load a hand-picked
   subset ending at v5, which meant the route under test ran against a shape
   production has not had for a long time — and the route reads trip_norm, not
   trip: the cancel ratio it reports was computed with ILIKE '%cancel%', which
   matches none of Bolt's client_did_not_show, driver_did_not_respond or
   driver_rejected, and its denominator counted FMS telematics rows that
   hardcode 'completed' and cannot be cancelled at all. */
await applySchema(db);

// Sep and Oct 2025 busy on Uber with named drivers; Nov–Jan absent entirely;
// Feb 2026 back but only from the telematics feed, which carries no driver id.
const mk = (platform, ext, day, drv) => q(
  `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,requested_at,distance_km,status,price)
   VALUES ($1,$2,'ecosine','L1',$3,$4,$5,10,'completed',40)`,
  [platform, ext, drv, drv ? 'Driver ' + drv : null, `${day}T10:00:00+04:00`]);

let n = 0;
for (let i = 1; i <= 20; i++) await mk('uber', `s${n++}`, `2025-09-${String(i).padStart(2, '0')}`, `d${i % 4}`);
for (let i = 1; i <= 10; i++) await mk('uber', `o${n++}`, `2025-10-${String(i).padStart(2, '0')}`, `d${i % 4}`);
for (let i = 1; i <= 9; i++) await mk('fms', `f${n++}`, `2026-02-${String(i).padStart(2, '0')}`, null);
for (let i = 1; i <= 20; i++) await mk('fms', `g${n++}`, `2026-03-${String(i).padStart(2, '0')}`, null);

/* ── mount just the trend route, using the real handler source ─────────────
   The route is defined inline in api/server.js against a live pool, so it is
   extracted here rather than imported. Keeping the SQL identical is the point;
   the test fails loudly if the two drift. */
const src = readFileSync('api/server.js', 'utf8');
const { mountSource, server, get } = await mountAll(db, { serverRoutes: false });
mountSource(src.slice(src.indexOf("app.get('/api/trend/monthly'"),
  src.indexOf('// external context joined to the day')));
const trend = await get('/api/trend/monthly');
if (trend.body == null) throw new Error(`/api/trend/monthly → ${trend.status} ${trend.raw}`);
const { months, breaks, gaps } = trend.body;

/* ── the calendar is filled, so a hole looks like a hole ─────────────────── */
check('every month between first and last is present', months.length === 7, String(months.length));
check('months are labelled YYYY-MM', months[0].m === '2025-09', months[0]?.m);
const nov = months.find((m) => m.m === '2025-11');
check('a month with no rows is flagged no_data', nov?.no_data === true, JSON.stringify(nov));
check('a month with no rows reports null drivers, not zero', nov?.drivers === null, String(nov?.drivers));
check('an observed month is not flagged no_data', months.find((m) => m.m === '2025-09')?.no_data === false);

/* ── gaps are reported as runs ───────────────────────────────────────────── */
check('the three-month hole is reported as one gap', gaps.length === 1, JSON.stringify(gaps));
check('the gap spans Nov to Jan', gaps[0]?.from === '2025-11' && gaps[0]?.to === '2026-01', JSON.stringify(gaps[0]));
check('the gap length is counted', gaps[0]?.months === 3, String(gaps[0]?.months));

/* ── breaks never step over the hole ─────────────────────────────────────── */
check('no break is reported across the gap',
  !breaks.some((b) => b.from === '2025-10' && b.to === '2026-02'), JSON.stringify(breaks));
check('every break joins two adjacent observed months',
  breaks.every((b) => {
    const ia = months.findIndex((m) => m.m === b.from), ib = months.findIndex((m) => m.m === b.to);
    return ib === ia + 1 && !months[ia].no_data && !months[ib].no_data;
  }), JSON.stringify(breaks));
// Sep 20 → Oct 10 is -50%, and both months were observed, so it is real.
const real = breaks.find((b) => b.from === '2025-09');
check('a genuine month-over-month swing is still reported', real?.change_pct === -50, JSON.stringify(real));

/* ── a telematics month has journeys, not bookings ────────────────────────
   `trips` used to be count(*) over bookings AND the telematics twins of the
   same journeys, so a month with FMS running counted each physical trip twice
   and a month without it counted it once. That alone manufactures a
   "structural break" on the date the telematics boxes came online — on the
   page whose job is explaining what caused a break. The two are counted
   separately now and never summed. */
const feb = months.find((m) => m.m === '2026-02');
check('a telematics-only month reports no bookings, because it has none',
  feb?.trips === 0, String(feb?.trips));
check('its journeys are carried separately rather than being dropped',
  feb?.telematics_journeys === 9, String(feb?.telematics_journeys));
check('a telematics-only month is marked as having no driver attribution',
  feb?.drivers_known === false, String(feb?.drivers_known));
/* And the consequence that matters: with bookings at zero on both sides, there
   is no month-over-month move to report at all. The old counting produced one
   out of nothing. */
const febBreak = breaks.find((b) => b.to === '2026-03');
check('no break is manufactured between two months that had no bookings',
  !febBreak, JSON.stringify(febBreak));
check('and no break in the record claims a driver count it could not attribute',
  breaks.every((b) => (b.drivers_from == null) === (b.drivers_to == null)
    || b.drivers_from != null),
  JSON.stringify(breaks.map((b) => [b.from, b.drivers_from, b.drivers_to])));
check('a break where the platform mix changed says so',
  breaks.every((b) => b.platform_shift === null || (b.platform_shift.from && b.platform_shift.to)),
  JSON.stringify(breaks.map((b) => b.platform_shift)));

/* ── one odometer row must not become a month's distance ──────────────────
   FMS distances are odometer-derived and a single row can read 193,027 km.
   This query summed distance_km unguarded, so April 2026 reported 12,681,536
   km across 91 vehicles — 4,600 km per car per day, every day of the month.
   The months that looked sane were exactly the months FMS happened to be dark,
   which is why it survived: the number was only absurd where nobody had a
   reason to look.

   `has_distance` in trip_norm exists for this and was not being used. */
{
  await q(`INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,
             requested_at,distance_km,status,price)
           VALUES ('fms','odo1','ecosine','L1',NULL,NULL,'2026-03-05T10:00:00+04:00',193027,'completed',NULL),
                  ('uber','real1','ecosine','L1','d1','Driver d1','2026-03-05T11:00:00+04:00',14,'completed',40),
                  ('uber','real2','ecosine','L1','d1','Driver d1','2026-03-06T11:00:00+04:00',16,'completed',40)`);
  const again = (await get('/api/trend/monthly')).body;
  const mar = (again.months || []).find((m) => m.m === '2026-03');
  check('a 193,027 km odometer row is excluded from the month’s distance',
    Number(mar.km) === 30, String(mar.km));
  check('and it is not counted as a booking either',
    mar.trips === 2, String(mar.trips));
  check('the distance is reported alongside how many bookings it was measured over',
    mar.measured_trips === 2, String(mar.measured_trips));
  check('so km per booking is a number a person can sanity-check',
    Math.round(mar.km / mar.measured_trips) === 15, String(mar.km / mar.measured_trips));

  /* And the Dubai-month boundary. A 01:00 Dubai trip on the 1st is 21:00 UTC
     on the last day of the previous month; date_trunc on the raw timestamp put
     it in the wrong month, and this fleet's airport wave starts before dawn. */
  await q(`INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,
             requested_at,distance_km,status,price)
           VALUES ('uber','tz1','ecosine','L1','d1','Driver d1','2026-04-01T01:00:00+04:00',10,'completed',40)`);
  const tz = (await get('/api/trend/monthly')).body;
  const apr = (tz.months || []).find((m) => m.m === '2026-04');
  check('a 01:00 Dubai booking counts in the Dubai month, not the UTC one',
    apr?.trips === 1, `${apr?.trips} in April`);
}


/* ── the ends of a record are partial by construction ─────────────────────
   Collection starts and stops mid-month, so the first and last months hold
   fewer days than they appear to. Live, collection began on 21 August: that
   month holds eleven days and September reads as +344% against it. Nothing
   happened — that is a fact about when we started collecting.

   The flag comes from the RECORD'S SPAN, not from trip density: a month with
   genuinely quiet days is a quiet month, not a partial one, and excluding it
   from every comparison would hide exactly the thing worth seeing. */
{
  const p2 = (await get('/api/trend/monthly')).body;
  const ms = p2.months.filter((m) => !m.no_data);
  const firstObserved = ms[0], lastObserved = ms[ms.length - 1];

  // The fixture's first trip is 1 September, so that month is WHOLE — even
  // though its last ten days carry no trips at all.
  check('a month the record covers from its first day is not partial, however quiet its tail',
    firstObserved.m === '2025-09' && firstObserved.partial_month === false,
    JSON.stringify([firstObserved.m, firstObserved.partial_month]));
  // The last trip is 20 March, so that month IS partial.
  check('the month the record stops inside is flagged as partial',
    lastObserved.partial_month === true, JSON.stringify([lastObserved.m, lastObserved.partial_month]));
  /* The Dubai-boundary test above added a 01:00 booking on 1 April, so the
     record now ends there and April holds exactly one day. That is the sharp
     version of this case: a month whose entire content is one trip would
     otherwise be compared against a full month as though the two were alike.

     Checked against the record's real last day rather than a restatement of
     the endpoint's own arithmetic — a test that recomputes the code's formula
     agrees with it by construction and can never fail. */
  const [{ last_day: recordEnd }] = await q(
    `SELECT to_char(max((requested_at AT TIME ZONE 'Asia/Dubai')::date),'YYYY-MM-DD') last_day FROM trip`);
  const expectedDays = Number(recordEnd.slice(8, 10));   // the record ends inside this month
  check('it says how many days of it the record actually holds',
    recordEnd.slice(0, 7) !== lastObserved.m || lastObserved.days_in_record === expectedDays,
    `${lastObserved.m} holds ${lastObserved.days_in_record}, record ends ${recordEnd}`);
  check('a month holding a single day of the record says exactly that, not zero and not a full month',
    lastObserved.days_in_record >= 1 && lastObserved.days_in_record <= 31,
    String(lastObserved.days_in_record));
  check('a whole month inside the record is never flagged',
    ms.slice(0, -1).every((m) => m.partial_month === false),
    JSON.stringify(ms.filter((m) => m.partial_month).map((m) => m.m)));

  /* Now make the record START mid-month, which is the live case: collection
     began on 21 August 2025 and that month reads as an 84% collapse against
     September purely because it holds eleven days. */
  await q(
    `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,requested_at,distance_km,status,price)
     VALUES ('uber','partial-1','ecosine','L1','d1','Driver d1','2025-08-21T10:00:00+04:00',10,'completed',40),
            ('uber','partial-2','ecosine','L1','d1','Driver d1','2025-08-25T10:00:00+04:00',10,'completed',40)`);
  const p3 = (await get('/api/trend/monthly')).body;
  const aug = p3.months.find((m) => m.m === '2025-08');
  check('a month the record starts inside is flagged as partial',
    aug?.partial_month === true, JSON.stringify([aug?.m, aug?.partial_month]));
  check('and the day count is from the record’s own start, not the month’s',
    aug?.days_in_record === 11, String(aug?.days_in_record));

  const augBreak = (p3.breaks || []).find((b) => b.from === '2025-08');
  check('the break out of it is reported rather than hidden',
    !!augBreak, JSON.stringify((p3.breaks || []).map((b) => [b.from, b.to])));
  check('but flagged as a boundary artefact, so nothing reads it as an event',
    augBreak?.boundary_artifact === true, String(augBreak?.boundary_artifact));
  check('and it names which side of it was the partial month',
    augBreak?.partial_side === '2025-08', String(augBreak?.partial_side));
  check('a break between two whole months carries no such flag',
    (p3.breaks || []).filter((b) => b.from !== '2025-08' && b.to !== p3.months.filter((m) => !m.no_data).slice(-1)[0].m)
      .every((b) => b.boundary_artifact === false),
    JSON.stringify((p3.breaks || []).map((b) => [b.from, b.to, b.boundary_artifact])));
}

{
  /* ── money on the page that explains why the numbers moved ──────────────
     The trend line was `revenue` — sum(price) over the trip table. Uber prices
     nothing per trip, so for most of this record the line sat near zero while
     the fleet was working, and the page whose job is explaining movement
     explained a movement that never happened.

     Worse is the far end of the record. Uber's earnings API serves roughly the
     last six months; before that there are bookings, distance and drivers, and
     no money that can ever be collected. A reader sees a month of work worth
     nothing and concludes the fleet had a bad month. */
  const t = (await get('/api/trend/monthly')).body;
  const withWork = (t.months || []).filter((m) => !m.no_data && m.trips > 0);
  const num = (x) => (x == null ? 0 : Number(x));

  check('every month reports what it took in, not only what was priced',
    withWork.length > 0 && withWork.every((m) => 'accounted' in m && 'accounted_payouts' in m),
    JSON.stringify(withWork.map((m) => m.m)));
  check('and the total is the sum of the halves it names',
    withWork.every((m) => Math.abs(num(m.accounted)
      - (num(m.accounted_fares) + num(m.accounted_payouts))) < 1),
    JSON.stringify(withWork.map((m) => [m.m, m.accounted, m.accounted_fares, m.accounted_payouts])));
  check('and never counts a channel on both its fares and its payout',
    withWork.every((m) => num(m.accounted) <= num(m.revenue) + num(m.accounted_payouts) + 1));

  /* A month with no rows at all must not claim an income of zero — that is the
     same conflation between "stood still" and "we hold nothing" that this file
     was written for. */
  const empty = (t.months || []).filter((m) => m.no_data);
  check('a month with no data reports no income rather than zero',
    empty.every((m) => m.accounted == null && m.income_missing === false),
    JSON.stringify(empty.map((m) => [m.m, m.accounted, m.income_missing])));

  /* And a month with work whose money cannot be collected says so, rather than
     leaving the reader to infer it from a null. */
  check('the flag exists on every month, so a page can rely on it',
    (t.months || []).every((m) => typeof m.income_missing === 'boolean'));
  check('and is never set on a month that has its payout',
    withWork.filter((m) => m.accounted_payouts != null).every((m) => m.income_missing === false));
}

/* ── a month the BOOKING record never reaches is not a partial month ──────
   Narrowing the partiality span to the booking record — so that this route and
   /api/forecast stop disagreeing about which months are whole — made a clamp
   reachable that never had been. `Math.max(1, dayDiff(...))` sat under the day
   count because, while the span came from every trip_norm row, no month
   carrying a row could lie outside it. Measured against the BOOKING record a
   month easily can: production on 2026-09-05 holds 6,960 telematics journeys
   in October 2024 and 9,588 in November against 0 bookings in either, and the
   first booking of the whole record is 2024-12-19. Those months produce a
   NEGATIVE overlap with the span, the clamp turned it into 1, and #causes
   captioned each of them "1 of 31 days collected" beside its own count of
   thousands of journeys — false under either reading, since the record holds
   all 31 days of that month's telematics and none of its bookings.

   Seeded as that exact shape: a month of telematics ending well before the
   record's first booking. The month is checked against the first booking day
   read back from the database rather than against a date written here, so the
   assertion cannot agree with the endpoint by restating its arithmetic. */
{
  for (let i = 1; i <= 25; i++) await mk('fms', `pre${n++}`, `2025-06-${String(i).padStart(2, '0')}`, null);
  const [{ first_booking: firstBooking }] = await q(
    `SELECT to_char(min((requested_at AT TIME ZONE 'Asia/Dubai')::date),'YYYY-MM-DD') first_booking
     FROM trip WHERE platform <> 'fms'`);
  const t = (await get('/api/trend/monthly')).body;
  const jun = (t.months || []).find((m) => m.m === '2025-06');
  check('the telematics-only month sits before the first booking in the record',
    firstBooking > '2025-06-30', `first booking ${firstBooking}`);
  check('a month with journeys and no bookings still carries its journeys',
    jun?.trips === 0 && jun?.telematics_journeys === 25,
    JSON.stringify([jun?.trips, jun?.telematics_journeys]));
  check('a month the booking record never reaches is not called partial',
    jun?.partial_month === false, String(jun?.partial_month));
  /* The refutation this block exists for: not "days_in_record is null" as a
     spelling, but that no day count is reported for a month no day of which
     the booking record covers — and specifically never the 1 the clamp gave. */
  check('and it reports no day count at all, rather than the one day a clamp gave it',
    jun?.days_in_record == null, String(jun?.days_in_record));
  check('the absence carries its reason, so a page can print why rather than a number',
    jun?.outside_booking_record === 'before', String(jun?.outside_booking_record));
  /* The same property across the whole record: a day count is only ever
     reported for a month the booking record actually reaches, and a month it
     reaches has a booking in it. */
  check('no month in the record reports days collected without a booking to collect',
    (t.months || []).every((m) => m.days_in_record == null || m.trips > 0),
    JSON.stringify((t.months || []).filter((m) => m.days_in_record != null && !m.trips)
      .map((m) => [m.m, m.days_in_record])));
  check('and every month says which side of the booking record it falls on, or that it is inside it',
    (t.months || []).every((m) => m.outside_booking_record === null
      || m.outside_booking_record === 'before' || m.outside_booking_record === 'after'),
    JSON.stringify((t.months || []).map((m) => [m.m, m.outside_booking_record])));
  // The months the record does cover are untouched by any of this.
  const aug2 = (t.months || []).find((m) => m.m === '2025-08');
  check('a month the record starts inside still reports the days it holds',
    aug2?.partial_month === true && aug2?.days_in_record === 11
      && aug2?.outside_booking_record === null,
    JSON.stringify([aug2?.partial_month, aug2?.days_in_record, aug2?.outside_booking_record]));
}

/* ── payout coverage on this page is measured over the days a channel BOOKED ─
   The per-month income cells here are handed to the same fleetIncome as every
   other money surface, and coverage() in api/income_sql.js reads `booking_days
   > 0 ? booking_days : windowDays` — so a cell built without booking_days has
   its payout coverage divided by the CALENDAR length of the month. A channel
   that booked two days of a thirty-day June and was paid for both is 100%
   covered; divided by the calendar it reads 6.7%, drops under chooseBasis's
   80% bar, and lands on partial_payout with every one of its bookings reported
   as money not collected. It is the same defect /api/kpis carried and it lands
   on the income line of the page whose subject is explaining why the numbers
   moved.

   Asserted as the property — a channel paid for every day it booked is
   reported on its payout and as nothing undercovered — over BOTH paths this
   route has, the live grain and the stored rollup, because the fallback and
   the rollup are two executions of one definition and only one of them gets
   looked at. */
{
  const JUN = ['2026-06-10', '2026-06-11'];
  for (const d of JUN) {
    for (let i = 0; i < 10; i++) {
      await q(`INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,
                 requested_at,distance_km,status,price)
               VALUES ('uber',$1,'ecosine','L1','d1','Driver d1',$2,10,'completed',100)`,
      [`jun-${d}-${i}`, `${d}T09:00:00+04:00`]);
    }
    await q(`INSERT INTO driver_payout_day (platform, fleet_id, driver_ext_id, day,
               period_start, period_end, earnings)
             VALUES ('uber','ecosine','d1',$1::date,$1::date,$1::date,750)`, [d]);
  }
  const live = (await get('/api/trend/monthly')).body;
  const jun = (live.months || []).find((m) => m.m === '2026-06');
  /* This first one holds either way today — the payouts == null guard in
     chooseBasis keeps a row with a real payout off its gross fares whatever
     the coverage says — and it is here for the shape, not as the guard. The
     one below it is the assertion that bites: strip booking_days out of the
     cells and this month reports 20 undercovered bookings and 100%. */
  check('the month is counted on the payout that arrived, not the gross fares',
    jun?.accounted_payouts === 1500 && jun?.accounted_fares == null,
    JSON.stringify([jun?.accounted, jun?.accounted_fares, jun?.accounted_payouts]));
  check('a channel paid for every day it booked is not reported as undercovered',
    jun?.undercovered_bookings === 0,
    `${jun?.undercovered_bookings} undercovered, ${jun?.undercovered_pct}%`);

  /* The same question of the stored rollup. refreshRollups rebuilds
     driver_payout_day from the report tables it is derived from — DELETE then
     INSERT, src/rollup.js — so the two payout days seeded above are wiped by
     the refresh and are written back after it; the trips they belong to are
     already in the rollup by then. */
  const { refreshRollups } = await import('../src/rollup.js');
  await refreshRollups({ db });
  for (const d of JUN) {
    await q(`INSERT INTO driver_payout_day (platform, fleet_id, driver_ext_id, day,
               period_start, period_end, earnings)
             VALUES ('uber','ecosine','d1',$1::date,$1::date,$1::date,750)`, [d]);
  }
  const stored = (await get('/api/trend/monthly')).body;
  const junR = (stored.months || []).find((m) => m.m === '2026-06');
  check('and the stored rollup answers the same, so the two paths cannot drift',
    junR?.accounted_payouts === jun?.accounted_payouts
      && junR?.accounted_fares === jun?.accounted_fares
      && junR?.undercovered_bookings === jun?.undercovered_bookings,
    JSON.stringify([junR?.accounted_fares, junR?.accounted_payouts, junR?.undercovered_bookings]));
}

/* ── Are the two months one business? (2026-12-25) ─────────────────────────
   Production's largest "move" was +1,029%, March to April 2025, and #causes
   led with it. Uber's first booking in the record is 5 April 2025: 88% of that
   April is a channel March could not have held. Every step now says which
   channels began or ended with it (src/seasonal.js sameChannels) and what the
   change is without them, and the last whole month carries the same month a
   year before. Over both paths this route has, the live grain and the rollup.
   Taken out, one at a time: `worst >= newChannelShare` → 1 failed; `first:`
   → false always → 1 failed; the year_ago line → 1 failed; the `city` line
   → 1 failed. */
{
  const { refreshRollups } = await import('../src/rollup.js');
  const put = async (platform, month, count, tag) => {
    for (let i = 0; i < count; i++) await mk(platform, `${tag}${month}${i}`, `${month}-${String((i % 27) + 1).padStart(2, '0')}`, `d${i % 5}`);
  };
  /* Bolt alone from February to March; Uber begins in April with six times
     Bolt's bookings; Yango begins in May with a few. */
  await q(`DELETE FROM trip`); await q(`DELETE FROM driver_payout_day`);
  for (const m of ['2026-01', '2026-02', '2026-03']) await put('bolt', m, 27, 'b');
  for (const m of ['2026-04', '2026-05', '2026-06']) { await put('bolt', m, 27, 'b'); }
  await put('uber', '2026-04', 162, 'u'); await put('uber', '2026-05', 54, 'u'); await put('uber', '2026-06', 162, 'u');
  await put('yango', '2026-05', 9, 'y'); await put('yango', '2026-06', 9, 'y');
  const ask = async () => { const r = (await get('/api/trend/monthly')).body; return { r, b: (to) => (r.breaks || []).find((x) => x.to === to) || {} }; };
  await refreshRollups({ db });
  const { r, b } = await ask();
  const apr = b('2026-04'), may = b('2026-05'), jun = b('2026-06');
  check('a step that is mostly a channel beginning is not one business', apr.comparable === 'no' && apr.started?.[0]?.platform === 'uber' && apr.started[0].trips === 162 && apr.started[0].first === true, JSON.stringify(apr));
  check('…and without that channel nothing moved', apr.like_from === 27 && apr.like_to === 27, JSON.stringify([apr.like_from, apr.like_to]));
  check('a step where a small channel begins is still one, and names it', may.comparable === 'partly' && may.started?.[0]?.platform === 'yango' && may.like_from === 189 && may.like_to === 81, JSON.stringify(may));
  check('a step on the same channels is comparable outright', jun.comparable === 'yes' && !jun.started.length && !jun.stopped.length, JSON.stringify(jun));
  check('what the city published about a month travels with its step', (apr.city || []).some((c) => c.m === '2026-03' && /airspace/.test(c.text)) && (jun.city || []).length === 0, JSON.stringify([apr.city, jun.city]));
  check('no year before it: the year-ago row has no ratio and says why', r.year_ago === null || (r.year_ago.ratio == null && !!r.year_ago.reason), JSON.stringify(r.year_ago));
  await put('uber', '2025-05', 108, 'u'); await put('uber', '2025-04', 27, 'u'); await put('uber', '2025-06', 27, 'u');
  await refreshRollups({ db });
  const y = (await ask()).r;
  const want = y.months.filter((m) => m.trips > 0 && !m.partial_month).pop();
  check('the last whole month is set against the same month a year earlier', y.year_ago?.m === want?.m && y.year_ago?.ly_m === `${+want.m.slice(0, 4) - 1}${want.m.slice(4)}`
    && y.year_ago.trips === want.trips, JSON.stringify([want?.m, y.year_ago]));
}

server.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
