/* THE CALCULATION AUDIT'S ROLL-UP FINDINGS (2026-12-17, CAL-M1 M5 M6 K2 T2 R6 R7 T5)
   ─────────────────────────────────────────────────────────────────────────
   Each section is one finding, against the real schema and the real code:

     M1  the running week's Uber REST net_fare is the unsettled tail since the
         last daily payout, not the week: driver_day no longer takes it as the
         statement and values those days from the trips' payments report;
     M5  driver_day rows a pass no longer produces are swept, so a person-day
         whose money moved to another account is not counted twice;
     M6  a 0.00 statement beside per-booking fares does not make the day a
         "share of a weekly statement";
     K2  rollup_person_month (and the trip grains) drop keys the pass no longer
         produces, so a re-keyed person is not two people;
     R6  a full rollup rebuilds vehicle_driver_day, so a migration that
         changes trip money reaches it;
     R7  custody_live's revenue leaves complimentary rides out, its km the
         implausible distances;
     T5  Bolt's quoted route distance on a booking that never ran is not km;
     T2  a hotel booking left open for hours has no believable drop-off, and
         /api/supply/balance keeps its on-job hours to the window.
   Synthetic names, ids and amounts only. */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { applySchema } from './schema.mjs';
import { refreshStatements, refreshDriverDays, refreshRollups } from '../src/rollup.js';
import { rebuildCustody } from '../src/custody.js';
import { portalRow } from '../src/sources/bolt.js';
import { believableEnd, HOTEL_END_LIMIT } from '../src/sources/hotel.js';
import { BOOKINGS_SQL, bookingWindow } from '../src/reconcile.js';
import { mountAll } from './mount.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const num = (v) => (v == null ? null : Math.round(Number(v) * 100) / 100);

/* ════════════════════════════════════════════════════════════════════════
   driver_day: M1, M6, M5
   ════════════════════════════════════════════════════════════════════════ */
const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await applySchema(db);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine') ON CONFLICT DO NOTHING`);

let seq = 0;
const trip = ({ platform = 'uber', acct, name, at, price = null, fee, km = 10, status = 'completed', payment = null, plate = 'L1' }) => q(
  `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at,
                     status, distance_km, price, currency, payment_type, raw)
   VALUES ($1,'ecosine',$2,$3,$4,$5,$6::timestamptz,$6::timestamptz + interval '20 minutes',$7,$8,$9,'AED',$10,$11::jsonb)`,
  [platform, `t${++seq}`, acct, name, plate, at, status, km, price, payment,
    fee === undefined ? null : JSON.stringify({ uber_payments: { fare: price, service_fee: fee } })]);
const dec = (acct, name, ps, pe, cat, amt, parent) => q(
  `INSERT INTO driver_earnings_component (platform, driver_ext_id, period_start, period_end, category, amount, driver_name, fleet_id, parent)
   VALUES ('uber',$1,$2,$3,$4,$5,$6,'ecosine',$7)`, [acct, ps, pe, cat, amt, name, parent ?? null]);
const dd = async (acct, day) => (await q(`SELECT * FROM driver_day WHERE driver_ext_id = $1 AND day = $2`, [acct, day]))[0];

console.log('\nCAL-M1: the running week\u2019s REST net_fare is the tail since the last daily payout, not the week');
/* A CLOSED week Uber's root describes (fare 900 + fee −225 = 675 = your_earnings − tip). */
await dec('u-80', 'Test Weekpaid', '2026-12-07', '2026-12-13', 'your_earnings', 700, null);
await dec('u-80', 'Test Weekpaid', '2026-12-07', '2026-12-13', 'fare', 900, 'your_earnings');
await dec('u-80', 'Test Weekpaid', '2026-12-07', '2026-12-13', 'service_fee', -225, 'your_earnings');
await dec('u-80', 'Test Weekpaid', '2026-12-07', '2026-12-13', 'tip', 25, 'your_earnings');
/* The RUNNING week: REST net_fare alone — what is still unpaid since the last
   daily payout (the last two trips' fare less fee), no root. */
await dec('u-80', 'Test Weekpaid', '2026-12-14', '2026-12-20', 'net_fare', 153, 'earnings');
await trip({ acct: 'u-80', name: 'Test Weekpaid', at: '2026-12-09T10:00:00+04', price: 120, fee: -30 });
await trip({ acct: 'u-80', name: 'Test Weekpaid', at: '2026-12-15T09:00:00+04', price: 189.10, fee: -48.12 });
await trip({ acct: 'u-80', name: 'Test Weekpaid', at: '2026-12-15T11:00:00+04', price: 111.53, fee: -28.38 });
/* Priced by the live feed and not yet by the payments report: no fee. */
await trip({ acct: 'u-80', name: 'Test Weekpaid', at: '2026-12-16T09:00:00+04', price: 100 });
/* A day NO statement covers at all keeps the trips' fares, as before. */
await trip({ acct: 'u-80', name: 'Test Weekpaid', at: '2026-12-02T09:00:00+04', price: 80, fee: -20 });

await refreshStatements(db);
const [closedSd] = await q(`SELECT root_priced, net FROM driver_statement_day WHERE driver_ext_id = 'u-80' AND day = '2026-12-09'`);
const [openSd] = await q(`SELECT root_priced, net FROM driver_statement_day WHERE driver_ext_id = 'u-80' AND day = '2026-12-15'`);
check('the statement fold keeps which surface priced the day: the closed week from Uber\u2019s root',
  closedSd?.root_priced === true, JSON.stringify(closedSd));
check('…and the running week from REST net_fare alone', openSd?.root_priced === false, JSON.stringify(openSd));

await refreshDriverDays(db);
const d15 = await dd('u-80', '2026-12-15');
const d16 = await dd('u-80', '2026-12-16');
const d18 = await dd('u-80', '2026-12-18');
const d09 = await dd('u-80', '2026-12-09');
const d02 = await dd('u-80', '2026-12-02');
check('a running-week day is valued from its trips: fare + Uber\u2019s fee from the payments report (224.13), not 153/7',
  num(d15?.money) === 224.13, JSON.stringify(d15 && { money: d15.money, stmt: d15.stmt_net }));
check('…and carries no statement net, so every reader sees the week\u2019s statement is not filed yet',
  d15?.stmt_net == null, String(d15?.stmt_net));
check('…labelled for what it is: per-day money from the trips',
  d15?.money_source === 'fares' && d15?.money_period_days === 1, `${d15?.money_source}/${d15?.money_period_days}`);
check('a trip the payments report has not reached counts at its price, as on any day with no statement',
  num(d16?.money) === 100, String(d16?.money));
check('a day ahead with no work carries no share of the tail any more', d18 == null || d18.money == null,
  JSON.stringify(d18 && { money: d18.money }));
check('a CLOSED week keeps Uber\u2019s own statement (675 / 7)',
  num(d09?.money) === 96.43 && num(d09?.stmt_net) === 96.43 && d09?.money_period_days === 7, JSON.stringify(d09 && { m: d09.money, s: d09.stmt_net }));
/* Was "keeps the trips' fares, unchanged (80, not 60)". The operator's decision
   of 2026-12-18 (FIX-STATUS UNS): an Uber day with no statement at all is
   valued like the running week, at fare + Uber's own fee from its payments
   report — the open_tail rule generalised, not a second one. */
check('a day no statement covers is its fares less Uber\u2019s own fee (60: 80 less 20), not the gross 80',
  num(d02?.money) === 60, String(d02?.money));
const [wk] = await q(`SELECT round(sum(money)::numeric,2) AS m FROM driver_day WHERE driver_ext_id = 'u-80' AND day BETWEEN '2026-12-14' AND '2026-12-20'`);
check('the running week to date is the trips\u2019 money (324.13), not 4/7 of the tail', num(wk.m) === 324.13, String(wk.m));

console.log('\nCAL-M6: a 0.00 statement beside per-booking fares does not make the day a share of a week');
/* An idle Uber account whose weekly statement is 0.00, beside hotel fares. */
await dec('u-234', 'Test Hotelmix', '2026-11-09', '2026-11-15', 'your_earnings', 0, null);
await dec('u-234', 'Test Hotelmix', '2026-11-09', '2026-11-15', 'fare', 0, 'your_earnings');
await trip({ platform: 'hotel', acct: 'h-234', name: 'Test Hotelmix', at: '2026-11-10T10:00:00+04', price: 320 });
await refreshStatements(db);
await refreshDriverDays(db);
const m10 = await dd('h-234', '2026-11-10');
check('the day\u2019s money is the hotel fares', num(m10?.money) === 320, String(m10?.money));
check('…measured per booking: grain 1, not 7', m10?.money_period_days === 1, String(m10?.money_period_days));
check('…and labelled fares, not mixed', m10?.money_source === 'fares', String(m10?.money_source));
const [m11] = await q(`SELECT * FROM driver_day WHERE day = '2026-11-11' AND person_key = (SELECT person_key FROM driver_day WHERE driver_ext_id = 'h-234' LIMIT 1)`);
check('a day with only the 0.00 statement still says what it is: a statement, a seventh of a week',
  m11 && num(m11.money) === 0 && m11.money_source === 'statement' && m11.money_period_days === 7,
  JSON.stringify(m11 && { m: m11.money, s: m11.money_source, p: m11.money_period_days }));

/* …AND A WINDOW OF SUCH DAYS (independent review of CAL-M6). Every reader
   that folds the days took max(grain) and "mixed" over all of them, so the
   0.00 statement days put the 7 and the "mixed" back on the person — the
   Drivers page and money workbook, the leaderboard, the Earnings tab, the
   public API (api/money_grain_sql.js). */
{
  /* One person on the spine with both accounts, as production files him. */
  await q(`INSERT INTO driver (id, full_name) VALUES (234, 'Test Hotelmix')`);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES
             ('uber', 'u-234', 234, 'human:test'), ('hotel', 'h-234', 234, 'human:test')`);
  /* His Uber account is on Uber's roster, which is how it reaches the
     directory with no trip in the window. */
  await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id, full_name, state, can_earn)
           VALUES ('uber', 'u-234', 'ecosine', 'Test Hotelmix', 'active', true)`);
  /* …and drove for Uber once in October, so the Earnings tab's match set
     (folded from the names on trips) reaches the account too. */
  await trip({ acct: 'u-234', name: 'Test Hotelmix', at: '2026-10-01T09:00:00+04', price: null });
  const { get, server } = await mountAll(db);
  const W = 'from=2026-11-09&to=2026-11-15';
  const dir = await get(`/api/drivers/directory?${W}`);
  const drow = (dir.body?.rows || dir.body || []).find((r) => (r.ids || [r.driver_ext_id]).includes('h-234'));
  check('the Drivers page (and the money workbook built from it) reads the person\u2019s fares as per-day fares, not 1/7 mixed',
    drow && Number(drow.money) === 320 && drow.money_period_days === 1 && drow.money_source === 'fares',
    JSON.stringify(drow && { m: drow.money, p: drow.money_period_days, s: drow.money_source, ids: drow.ids }));
  check('…folded over both of his accounts, the 0.00 statement\u2019s included', drow && drow.ids?.includes('u-234'), JSON.stringify(drow?.ids));
  const lb = await get(`/api/drivers/leaderboard?${W}`);
  const lrow = (lb.body?.rows || lb.body?.drivers || []).find((r) => Number(r.money) === 320);
  check('…the leaderboard too', lrow && lrow.money_period_days === 1 && lrow.money_source === 'fares',
    JSON.stringify(lrow && { p: lrow.money_period_days, s: lrow.money_source }));
  const pid = (await q(`SELECT person_key FROM driver_day WHERE driver_ext_id = 'h-234' LIMIT 1`))[0].person_key;
  const kp = await get(`/api/driver/kpis?person=234&${W}`);
  check('…and the Earnings tab', kp.body?.day_money_period_days === 1 && kp.body?.day_money_source === 'fares',
    JSON.stringify({ st: kp.status, p: kp.body?.day_money_period_days, s: kp.body?.day_money_source, pid }));
  server.close();
}

console.log('\nCAL-M5: a driver_day row the pass no longer produces is gone, so money is not counted twice');
/* The statement-only day of an Uber account: its money lands on that account. */
await dec('u-norah', 'Test Norah', '2026-11-16', '2026-11-22', 'your_earnings', 70, null);
await refreshStatements(db);
await refreshDriverDays(db);
const before = await dd('u-norah', '2026-11-22');
check('first pass: the statement-only day sits on the Uber account', num(before?.money) === 10, String(before?.money));
/* The pass happened earlier than the next one. */
await q(`UPDATE driver_day SET computed_at = computed_at - interval '1 hour'`);
/* Then the same person works a hotel booking that day: the person-day's
   money now lands on the hotel account (the owner), statement included. */
await trip({ platform: 'hotel', acct: 'h-norah', name: 'Test Norah', at: '2026-11-22T10:00:00+04', price: 50 });
await refreshDriverDays(db);
const owner = await dd('h-norah', '2026-11-22');
const stale = await dd('u-norah', '2026-11-22');
check('the person-day\u2019s money moves to the new owner (50 fares + 10 statement)', num(owner?.money) === 60, String(owner?.money));
check('…and the old account\u2019s row is gone, not left holding its 10', stale == null, JSON.stringify(stale && { m: stale.money }));
const [pd] = await q(`SELECT round(sum(money)::numeric,2) AS m FROM driver_day WHERE day = '2026-11-22' AND person_key = $1`, [owner?.person_key]);
check('so the person-day is counted once (60, not 70)', num(pd?.m) === 60, String(pd?.m));
/* A narrow pass sweeps only its own window. */
await q(`INSERT INTO driver_day (driver_ext_id, day, money, computed_at) VALUES
           ('ghost-in', '2026-12-10', 5, now() - interval '1 day'),
           ('ghost-out', '2026-10-01', 5, now() - interval '1 day')`);
await refreshDriverDays(db, { since: '2026-12-01' });
const gIn = await dd('ghost-in', '2026-12-10');
const gOut = await dd('ghost-out', '2026-10-01');
check('a narrow pass sweeps a row it did not produce inside its window', gIn == null);
check('…and leaves every day before its window alone', gOut != null);
await db.close();

/* ════════════════════════════════════════════════════════════════════════
   the full rollup: K2, the grain sweep, R6, R7
   ════════════════════════════════════════════════════════════════════════ */
const db2 = new PGlite();
const q2 = (t, p = []) => db2.query(t, p).then((r) => r.rows);
await applySchema(db2);
await q2(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine') ON CONFLICT DO NOTHING`);
const trip2 = ({ platform = 'yango', acct, name, at, price = null, km = 10, payment = null, plate = 'L9', status = 'completed' }) => q2(
  `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, status, distance_km, price, currency, payment_type)
   VALUES ($1,'ecosine',$2,$3,$4,$5,$6::timestamptz,$7,$8,$9,'AED',$10)`,
  [platform, `r${++seq}`, acct, name, plate, at, status, km, price, payment]);

console.log('\nCAL-K2: rollup_person_month drops a person key the register no longer produces');
await trip2({ acct: 'y-jav', name: 'Test Javeed', at: '2026-10-05T10:00:00+04', price: 30 });
/* The key this person carried before a re-key, written by an earlier pass. */
await q2(`INSERT INTO rollup_person_month (person_key, month, name, bookings, computed_at)
          VALUES ('test javeed old', '2026-10-01', 'Test Javeed Old', 7, '2026-10-08T09:15:00Z')`);
/* A trip-grain bucket whose trips all moved to another fleet. */
await q2(`INSERT INTO rollup_day (day, platform, fleet_id, computed_at) VALUES ('2026-10-03', 'yango', 'zz-gone', '2026-10-08T09:15:00Z')`);
/* R6 / R7 fixtures on one plate. */
await trip2({ platform: 'bolt', acct: 'b-1', name: 'Test Bolter', at: '2026-10-05T12:00:00+04', price: 55, plate: 'B1', status: 'client_cancelled' });
await trip2({ platform: 'hotel', acct: 'h-9', name: 'Test Hotelier', at: '2026-11-03T10:00:00+04', price: 200, plate: 'H1' });
await trip2({ platform: 'hotel', acct: 'h-9', name: 'Test Hotelier', at: '2026-11-03T12:00:00+04', price: 100, payment: 'foc-complimentary', plate: 'H1' });
await trip2({ platform: 'hotel', acct: 'h-9', name: 'Test Hotelier', at: '2026-11-03T14:00:00+04', price: 50, km: 900, plate: 'H1' });
await rebuildCustody({ from: '2026-10-01', to: '2026-11-30', db: db2 });
/* What schema_v135 did to a quote: cleared in trip, after custody was built. */
await q2(`UPDATE trip SET price = NULL WHERE driver_ext_id = 'b-1'`);

await refreshRollups({ db: db2 });
const pm = await q2(`SELECT person_key, bookings FROM rollup_person_month WHERE month = '2026-10-01' ORDER BY 1`);
check('the retired key\u2019s month is gone after a full pass', !pm.some((r) => r.person_key === 'test javeed old'), JSON.stringify(pm));
check('…and the live key\u2019s month is there, once', pm.filter((r) => r.person_key === 'test javeed').length === 1, JSON.stringify(pm));
const gone = await q2(`SELECT 1 FROM rollup_day WHERE fleet_id = 'zz-gone'`);
check('a trip-grain bucket no pass produces any more is gone too', gone.length === 0);
/* A narrow pass sweeps only the months it rebuilt. */
const cur = new Date(); const curMonth = `${cur.toISOString().slice(0, 7)}-01`;
await q2(`INSERT INTO rollup_person_month (person_key, month, bookings, computed_at) VALUES
            ('ghost now', $1::date, 3, now() - interval '1 day'), ('ghost then', '2025-01-01', 3, now() - interval '1 day')`, [curMonth]);
await refreshRollups({ db: db2, days: 2 });
const ghosts = (await q2(`SELECT person_key FROM rollup_person_month WHERE person_key LIKE 'ghost%'`)).map((r) => r.person_key);
check('a narrow pass sweeps the months it rebuilt, and only those', JSON.stringify(ghosts) === '["ghost then"]', JSON.stringify(ghosts));

console.log('\nCAL-R6: a full rollup rebuilds vehicle_driver_day from the trips as they are now');
const [b1] = await q2(`SELECT revenue FROM vehicle_driver_day WHERE plate = 'B1' AND day = '2026-10-05'`);
check('the quote cleared from trip.price is gone from custody too', b1 && b1.revenue == null, JSON.stringify(b1));

console.log('\nCAL-R7: custody revenue is has_fare\u2019s money, its km has_distance\u2019s');
const [h1] = await q2(`SELECT revenue, km FROM vehicle_driver_day WHERE plate = 'H1' AND day = '2026-11-03'`);
check('a complimentary ride is not revenue (250, not 350)', num(h1?.revenue) === 250, JSON.stringify(h1));
check('a 900 km odometer outlier is not a trip distance (20 km, not 920)', Number(h1?.km) === 20, JSON.stringify(h1));
const [live] = await q2(`SELECT revenue FROM custody_live WHERE plate = 'H1' AND day = '2026-11-03'`);
check('the vehicle page\u2019s live read agrees with the stored table', num(live?.revenue) === 250, JSON.stringify(live));

/* ════════════════════════════════════════════════════════════════════════
   trip fields: T5, T2
   ════════════════════════════════════════════════════════════════════════ */
console.log('\nCAL-T5: Bolt\u2019s quoted route distance on a booking that never ran is not km');
const C = { fleet: 'egari' };
const T0 = 1793000000;
const order = (status, distance) => ({ status, distance, price: 40, fare_finalised: status === 'finished' ? T0 + 900 : 0,
  created: T0, driver: { id: 7, name: 'Test Quote' }, car_reg_number: 'B1', route: [], arrived_to_destinations: [] });
const ranRow = portalRow(order('finished', 12.5), C);
const quoted = portalRow(order('client_cancelled', 9.8), C);
const backup = portalRow(order('optional_ride_driver_cancelled_after_accept', 7.1), C);
check('a finished ride keeps its distance', ranRow.distance_km === 12.5);
check('a cancelled booking\u2019s quoted route is not km', quoted.distance_km === null, String(quoted.distance_km));
check('…nor a backup offer\u2019s', backup.distance_km === null, String(backup.distance_km));
check('…and the quote is kept in raw', quoted.raw?.distance === 9.8);
const putBolt = (status, km, raw) => q2(
  `INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, requested_at, status, distance_km, raw)
   VALUES ('bolt', $1, 'ecosine', 'b-q', 'Test Quote', '2026-11-05T10:00:00+04', $2, $3, $4::jsonb)`,
  [`bq${++seq}`, status, km, raw == null ? null : JSON.stringify(raw)]);
await putBolt('finished', 12.5, { distance: 12.5 });              // kept
await putBolt('client_cancelled', 9.8, { distance: 9.8 });        // cleared
await putBolt('driver_rejected', 6.2, { distance: 6.2 });         // cleared
await putBolt('client_cancelled', 4.4, { fleet_integration: 1 }); // kept: not a portal row
const V138 = readFileSync(new URL('../sql/schema_v138.sql', import.meta.url), 'utf8');
await db2.exec(V138);
const bq = (await q2(`SELECT status, distance_km, raw->>'distance' AS quote FROM trip WHERE driver_ext_id = 'b-q' ORDER BY external_id`));
check('the migration clears the quoted distances already stored',
  bq[1].distance_km == null && bq[2].distance_km == null, JSON.stringify(bq));
check('…keeps a finished ride\u2019s and a row the portal never served',
  Number(bq[0].distance_km) === 12.5 && Number(bq[3].distance_km) === 4.4, JSON.stringify(bq));
check('…and the quote stays in raw', bq[1].quote === '9.8');

console.log('\nCAL-T2: a hotel booking left open for hours has no believable drop-off');
const at = (h) => new Date(Date.parse('2026-11-10T06:00:00Z') + h * 3600e3).toISOString();
const S = '2026-11-10T06:00:00.000Z';
check('a 13 h drop-off of 8 km has no believable end', believableEnd({ start: S, end: at(13), product: 'drop_off', km: 8 }) === null);
check('a 7.9 h drop-off of 298 km is an intercity run and keeps its end',
  believableEnd({ start: S, end: at(7.9), product: 'drop_off', km: 298 }) === at(7.9));
check('a 3.5 h pick-and-drop of 10 km has none', believableEnd({ start: S, end: at(3.5), product: 'pick_and_drop', km: 10 }) === null);
check('a 2.5 h pick-and-drop keeps its end', believableEnd({ start: S, end: at(2.5), product: 'pick_and_drop', km: 10 }) === at(2.5));
check('an hourly hire keeps its end, however long', believableEnd({ start: S, end: at(17.9), product: 'hourly', km: null }) === at(17.9));
check('a booking with no type and no distance is held to 3 h', believableEnd({ start: S, end: at(3.2), product: undefined, km: null }) === null);
/* The migration carries the same three numbers. */
const L = HOTEL_END_LIMIT;
check('schema_v138 writes the rule with hotel.js\u2019s own numbers',
  V138.includes(`greatest(${L.minHours}, ${L.slackHours} + (CASE WHEN distance_km > 0 THEN distance_km ELSE 0 END) / ${L.kmh}.0)`));
const putHotel = (product, hours, km) => q2(
  `INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, requested_at, ended_at, status, distance_km, product, raw)
   VALUES ('hotel', $1, 'ecosine', 'h-t2', 'Test Keeper', $2::timestamptz, $2::timestamptz + make_interval(secs => $3::float8 * 3600), 'completed', $4, $5,
           jsonb_build_object('endTime', ($2::timestamptz + make_interval(secs => $3::float8 * 3600))::text))`,
  [`ht${++seq}`, S, hours, km, product]);
await putHotel('drop_off', 13.2, 8);         // cleared
await putHotel('pick_and_drop', 12.8, 20);   // cleared
await putHotel('drop_off', 7.9, 298);        // kept
await putHotel('hourly', 17.9, null);        // kept
await putHotel('drop_off', 0.5, 9);          // kept
await db2.exec(V138);
const ht = await q2(`SELECT product, ended_at IS NULL AS gone, raw ? 'endTime' AS raw_end FROM trip WHERE driver_ext_id = 'h-t2' ORDER BY external_id`);
check('the migration clears the ends of bookings left open', ht[0].gone && ht[1].gone, JSON.stringify(ht));
check('…keeps an intercity run\u2019s, an hourly hire\u2019s and an ordinary drop-off\u2019s', !ht[2].gone && !ht[3].gone && !ht[4].gone, JSON.stringify(ht));
check('…and the portal\u2019s endTime stays in raw', ht.every((r) => r.raw_end));
await db2.exec(V138);
const ht2 = await q2(`SELECT count(*)::int n FROM trip WHERE driver_ext_id = 'h-t2' AND ended_at IS NULL`);
check('a second run changes nothing', ht2[0].n === 2);

console.log('\nCAL-T2 (review): a booking left open still authorizes what it authorized before');
/* The cleared end is right for time on a job and wrong for the readers that
   ask whether a booking EXPLAINS the car's movement — each of those runs to
   its short estimate on a NULL end, the direction of an accusation
   (api/booking_close_sql.js). They take the portal's close back from raw. */
const [cleared] = await q2(`SELECT external_id FROM trip WHERE driver_ext_id = 'h-t2' AND product = 'pick_and_drop'`);
await q2(`UPDATE trip SET plate = 'LH1' WHERE external_id = $1`, [cleared.external_id]);
await q2(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, plate, requested_at, status, raw)
          VALUES ('hotel', 'ht-open', 'ecosine', 'h-run', 'Test Running', 'LH1', '2026-11-10T09:00:00Z', 'started', '{"endTime": null}'::jsonb),
                 ('hotel', 'ht-bad', 'ecosine', 'h-run', 'Test Running', 'LH1', '2026-11-10T09:30:00Z', 'completed', '{"endTime": "soon"}'::jsonb)`);
const bk = await q2(BOOKINGS_SQL, ['2026-11-10T00:00:00Z', '2026-11-11T00:00:00Z']);
const bkOf = (id) => bk.find((b) => b.external_id === id);
const closeAt = Date.parse(S) + 12.8 * 3600e3;
check('the reconciler reads a cleared booking\u2019s recorded close, as it did before v138',
  bkOf(cleared.external_id)?.ended_at && new Date(bkOf(cleared.external_id).ended_at).getTime() === closeAt,
  JSON.stringify(bkOf(cleared.external_id)));
const w = bookingWindow({ ...bkOf(cleared.external_id), outcome: 'completed' });
check('…so its window still covers a journey five hours in (not cut to its 40-minute estimate)',
  w[1] >= Date.parse(S) + 5 * 3600e3 && w[2] === 'ended_at', JSON.stringify(w));
check('a booking still running keeps no end, and a malformed close neither throws nor invents one',
  bkOf('ht-open')?.ended_at == null && bkOf('ht-bad')?.ended_at == null, JSON.stringify([bkOf('ht-open'), bkOf('ht-bad')]));
/* The bracket's exclusion set: an Uber driver's trips either side of a
   journey, and another person's hotel booking requested before the first of
   them and left open through the gap. It refused the bracket before v138. */
await q2(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status) VALUES
          ('uber', 'ub-a', 'ecosine', 'u-br', 'Test Bracketed', 'LH1', '2026-11-10T06:40:00Z', '2026-11-10T07:10:00Z', 'completed'),
          ('uber', 'ub-b', 'ecosine', 'u-br', 'Test Bracketed', 'LH1', '2026-11-10T08:40:00Z', '2026-11-10T09:10:00Z', 'completed')`);
await q2(`INSERT INTO occupancy_segment (plate, started_at, ended_at, fleet_id, duration_min, distance_km, verdict, verdict_reason, low_confidence)
          VALUES ('LH1', '2026-11-10T07:40:00Z', '2026-11-10T08:00:00Z', 'ecosine', 20, 8, 'unauthorized', 'no completed booking overlaps this window', false)`);

console.log('\nCAL-T2: /api/supply/balance keeps on-job hours inside its window');
const ev = (atT, status) => q2(
  `INSERT INTO driver_timeline_event (platform, fleet_id, driver_ext_id, at, kind, status, state)
   VALUES ('uber','ecosine','s1', $1::timestamptz, 'status', $2, '')`, [atT, status]);
/* Online Monday 20 Jul 06:00 to Monday 27 Jul 23:30 Dubai: every weekday-hour has supply. */
await ev('2026-07-20T06:00:00+04', 'ONLINE');
await ev('2026-07-27T23:30:00+04', 'OFFLINE');
/* One job from 22:00 on the window's last day to 04:00 the next: two of its
   six hours are inside the window. An Uber job: the job half is read over
   the feed's own channels only (CAL-T3), and the feed here is Uber's. */
await q2(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, requested_at, ended_at, status)
          VALUES ('uber', 'sj1', 'ecosine', 's1', 'Test Supply', '2026-07-27T22:00:00+04', '2026-07-28T04:00:00+04', 'completed')`);
const { get, server } = await mountAll(db2);
const ua = await get('/api/unauthorized/attributed?from=2026-11-01&to=2026-11-30&limit=500');
const uaRow = (ua.body?.rows || []).find((r) => r.plate === 'LH1');
check('a hotel booking left open through the gap still refuses the Uber bracket',
  uaRow && uaRow.attribution_tier !== 'bracketed', JSON.stringify(uaRow && { tier: uaRow.attribution_tier, st: ua.status }));
const sb = await get('/api/supply/balance?from=2026-07-19&to=2026-07-28');
const onJobH = sb.body?.totals?.on_job_h;
check('the job\u2019s hours past the window\u2019s end are not on-job hours in it (2, not 6)', onJobH === 2, JSON.stringify(sb.body?.totals));
server.close();
await db2.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
