/* NET REVENUE PER DRIVER AND PER CAR ADDS UP TO THE FLEET'S, TO THE FILS.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md stage 2; api/net_split.js, api/net_split_routes.js.

   The one property everything else rests on: every row plus "Not placed" is
   the figure Where the money is and the Income Statement print — not close to
   it, the same fils — on every platform, on one day and on several, for one
   fleet and for one platform, with a trip that names no driver, a trip that
   names no car, a tip on a day without a trip, a refund only the fleet
   statement knows, a day Uber has not stated yet, two accounts of one person
   and fares that do not divide.

   PROVED BY REVERTING, 2026-12-25: with the `rest` lines taken out of
   assembleSplit, section 2 fails on every window (the refunds and the VAT of a
   day without a trip are missing); with toFils replaced by rounding each
   value, "a third of a fils" fails; with personKeyer reading the account only,
   "two accounts of one person are one row" fails; with the cars the register
   leaves out no longer added by assetsOnNet, "a car the register leaves out"
   fails; with `no_fare` not summed, "a completed trip with no fare" fails.
   2026-12-26: with in_service counted over every plate (own = rows), "the counts
   of cars in service" fails. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { YANGO_FEE_GROUPS } from '../src/driver_tiers.js';
import { toFils, shareFils, assembleSplit, personKeyer } from '../api/net_split.js';
import { assetsOnNet } from '../api/net_ledgers.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const F100 = (v) => Math.round(Number(v) * 100);

console.log('\n1. the arithmetic');
{
  check('parts add up to the whole when they do not divide: a third of a fils', toFils([10 / 3, 10 / 3, 10 / 3]).reduce((a, b) => a + b, 0) === 1000
    && toFils([0.333, 0.333, 0.334]).reduce((a, b) => a + b, 0) === 100);
  check('a value that is whole fils is not moved', toFils([12.34, 0.07, -5.55]).join() === '1234,7,-555');
  check('a share is exact, and negative money shares too', shareFils(-100, [1, 1, 1]).reduce((a, b) => a + b, 0) === -100
    && shareFils(100, [0, 0]) === null);
  let ok = true;
  for (let i = 0; i < 200; i++) {
    const v = Array.from({ length: 1 + (i % 9) }, (_, k) => ((i * 7919 + k * 104729) % 100000) / 700 - 60);
    if (toFils(v).reduce((a, b) => a + b, 0) !== Math.round(v.reduce((a, b) => a + b, 0) * 100)) ok = false;
  }
  check('…on 200 made-up columns, negatives included', ok);
  const keyOf = personKeyer([{ external_id: 'U-1', person: '1' }, { external_id: 'B-1', person: '1' }, { external_id: 'X', person: '2' }, { external_id: 'X', person: '3' }]);
  check('one person: the spine, then the register’s key, then the account; an account filed to two people is held by neither',
    keyOf('U-1', 'a') === 'p:1' && keyOf('B-1', 'b') === 'p:1' && keyOf('X', 'k') === 'k:k' && keyOf('Z', '') === 'id:Z');
  const s = assembleSplit({ top: { earned: null, earned_absent_reason: 'why', by_platform: [{ platform: 'bolt', riders_paid: 50, fee: null, earned: null, absent_reason: 'no Bolt order arrived' }] },
    cells: [{ platform: 'bolt', fleet: 'egari', day: '2026-12-08', acct: 'B-1', plate: 'A1', bookings: 1, trips: 1, km: 5, fares: 50, off: 0 }] });
  check('a platform whose commission is not measured leaves its rows absent with that reason, never gross as net',
    s.drivers.rows[0].absent === 'no Bolt order arrived' && s.fleet.fils === null && s.fleet.absent_reason === 'why');
}

console.log('\n2. the real tables, against the fleet’s own figure');
const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('bolt','B-1',1,'human'), ('uber','U-2',2,'human'), ('yango','Y-2',2,'human')`);
let n = 0;
const trip = (platform, fleet, acct, name, plate, at, price, { fee = null, status = 'completed', pay = 'card', km = 10 } = {}) => q(
  `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw)
   VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz,$7::timestamptz + interval '20 minutes',$8,$9,$10,'AED',$11,$12)`,
  [platform, fleet, `t${++n}`, acct, name, plate, at, status, price, pay, km, JSON.stringify(fee == null ? {} : { uber_payments: { service_fee: fee } })]).then(() => `t${n}`);
/* Uber: One on two cars on the 8th, Two on one; a trip with no driver, one
   with no car; the 10th not stated by Uber yet. Fares that do not divide. */
await trip('uber', 'ecosine', 'U-1', 'Test Driver One', 'A11111', '2026-12-08T06:00:00Z', 33.33, { fee: -8.33 });
await trip('uber', 'ecosine', 'U-1', 'Test Driver One', 'A22222', '2026-12-08T09:00:00Z', 66.67, { fee: -16.67 });
await trip('uber', 'ecosine', 'U-2', 'Test Driver Two', 'A22222', '2026-12-08T15:00:00Z', 45.1, { fee: -11.27 });
await trip('uber', 'ecosine', '', '', 'A33333', '2026-12-08T16:00:00Z', 20.05, { fee: -5.01 });
await trip('uber', 'ecosine', 'U-2', 'Test Driver Two', null, '2026-12-09T05:00:00Z', 12.4, { fee: -3.1 });
await trip('uber', 'egari', 'U-2', 'Test Driver Two', 'A44444', '2026-12-09T06:00:00Z', 81.99, { fee: -20.5 });
await trip('uber', 'ecosine', 'U-1', 'Test Driver One', 'A11111', '2026-12-10T06:00:00Z', 50, { fee: -12.5 });
await trip('uber', 'ecosine', 'U-1', 'Test Driver One', 'A11111', '2026-12-08T07:00:00Z', null, { status: 'rider_cancelled' });
await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES
  ('uber','ecosine','2026-12-08','statement',0,0,0,0,10.01,-2.07,31.5), ('uber','ecosine','2026-12-09','statement',0,0,0,0,3,-0.16,0),
  ('uber','egari','2026-12-09','statement',0,0,0,0,0,-1.03,4), ('uber','egari','2026-12-08','statement',0,0,0,0,0,-0.5,0)`);
await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) VALUES
  ('uber','ecosine','Test Driver One','U-1','2026-12-08',7.01,12,'statement'),
  ('uber','ecosine','Test Driver Two','U-2','2026-12-08',3,8,'statement'),
  ('uber','ecosine','Test Driver One','U-1','2026-12-09',3,0,'statement')`);
/* Bolt: one trip with its order, one valued at the measured share. */
const b1 = await trip('bolt', 'egari', 'B-1', 'Test Driver One', 'A44444', '2026-12-08T10:00:00Z', 40);
await trip('bolt', 'ecosine', 'B-1', 'Test Driver One', 'A11111', '2026-12-08T11:00:00Z', 31.07);
await trip('bolt', 'ecosine', '', 'Test Driver Three', 'A11111', '2026-12-08T12:00:00Z', 17.77);
await q(`INSERT INTO bolt_fi_order (fleet_id, order_reference, created_at, status, ride_price, commission, net_earnings, disposition, trip_external_id, raw)
  VALUES ('egari','o1','2026-12-08T10:00:00Z','finished',40,10,28.73,'enriched',$1,'{"order_price":{"tip":2.5,"toll_fee":4}}')`, [b1]);
await q(`UPDATE trip SET raw = '{"fleet_integration":{"kind":"enriched"}}'::jsonb WHERE external_id = $1`, [b1]);
/* Yango: a fee and a tip in the ledger; the hotel at its fares. */
const y1 = await trip('yango', 'ecosine', 'Y-2', 'Test Driver Two', 'A22222', '2026-12-09T10:00:00Z', 60);
await q(`INSERT INTO ledger_entry (platform, external_id, fleet_id, driver_ext_id, event_at, category, amount, raw) VALUES
  ('yango','l1','ecosine','Y-2','2026-12-09T10:30:00Z','tip',5.55,$1), ('yango','l4','ecosine','Y-2','2026-12-09T10:30:00Z','platform_fee',-12.6,$2), ('yango','l3','ecosine','Y-2','2026-12-08T10:30:00Z','card_toll_road',4,'{}')`, [JSON.stringify({ order_id: y1 }), JSON.stringify({ order_id: y1, group_id: YANGO_FEE_GROUPS[0] })]);
await trip('hotel', 'ecosine', null, 'Test Driver Three', 'A55555', '2026-12-08T13:00:00Z', 250);

const { get } = await mountAll(db);
const rowsSum = (s) => s.rows.reduce((a, r) => a + F100(r.net_revenue || 0), 0);
const windows = ['from=2026-12-08&to=2026-12-10', 'from=2026-12-08&to=2026-12-08', 'from=2026-12-09&to=2026-12-09', 'from=2026-12-10&to=2026-12-10',
  'from=2026-12-08&to=2026-12-10&fleet=ecosine', 'from=2026-12-08&to=2026-12-10&fleet=egari', 'from=2026-12-08&to=2026-12-10&platform=uber',
  'from=2026-12-08&to=2026-12-10&platform=bolt', 'from=2026-12-08&to=2026-12-10&platform=hotel'];
for (const w of windows) {
  const top = (await get(`/api/money/where?${w}`)).body.top;
  const is = (await get(`/api/finance/income-statement?${w}`)).body;
  for (const by of ['driver', 'car']) {
    const s = (await get(`/api/money/split/${by}s?${w}`)).body;
    const got = rowsSum(s) + F100(s.not_placed.net_revenue);
    check(`${w} by ${by}: every row + not placed = the fleet’s ${top.earned}`,
      top.earned != null && got === F100(top.earned) && F100(s.fleet.net_revenue) === F100(top.earned) && F100(is.net_revenue ?? is.total?.net_revenue ?? top.earned) === F100(top.earned),
      `${got} vs ${F100(top.earned)} ${JSON.stringify(s.not_placed)}`);
    if (F100(s.not_placed.parts.reduce((a, x) => a + x.amount, 0)) !== F100(s.not_placed.net_revenue)) check(`${w} ${by}: the not-placed line is its own parts`, false, JSON.stringify(s.not_placed));
    if (s.not_placed.parts.some((x) => !x.why || /undefined|null/.test(x.why))) check(`${w} ${by}: every part says why`, false, JSON.stringify(s.not_placed));
  }
}
/* One driver, a Bolt trip in each fleet on one day: each fleet carries its own
   trip's commission. REVERSION, 2026-12-25: with readCommission placing a
   person-day on one fleet (as it did) Ecosine carries Egari's 11.27 too. */
const boltOf = async (fleet) => (await get(`/api/money/where?from=2026-12-08&to=2026-12-08&fleet=${fleet}`)).body.top.by_platform.find((b) => b.platform === 'bolt');
check('each fleet carries its own Bolt trips’ commission', F100((await boltOf('egari')).fee) === -1127 && F100((await boltOf('ecosine')).fee) === -875,
  JSON.stringify([(await boltOf('egari')).fee, (await boltOf('ecosine')).fee]));
const D = (await get('/api/money/split/drivers?from=2026-12-08&to=2026-12-10&daily=1')).body;
const C = (await get('/api/money/split/cars?from=2026-12-08&to=2026-12-10&daily=1')).body;
const one = D.rows.find((r) => r.person_id === 1), two = D.rows.find((r) => r.person_id === 2);
check('two accounts of one person are one row: Uber and Bolt together', D.rows.filter((r) => r.person_id === 1).length === 1
  && one.platforms.map((x) => x.platform).sort().join() === 'bolt,uber', JSON.stringify(D.rows.map((r) => r.key)));
check('a trip that names only a name still has a driver', D.rows.some((r) => r.driver_name === 'Test Driver Three'), JSON.stringify(D.rows.map((r) => [r.key, r.driver_name])));
check('the Uber trip with no driver is not placed on any driver, said in words', D.not_placed.parts.some((x) => x.line === 'no_driver' && /1 booking that name/.test(x.why)), JSON.stringify(D.not_placed.parts));
check('…and is on its car', C.rows.find((r) => r.plate === 'A33333')?.gross_revenue === 20.05);
check('the refunds no driver’s statement names are not placed, with the reason: 35.50 − 20.00 of tolls', D.not_placed.parts.some((x) => x.line === 'refunds' && F100(x.amount) === 1550 && /files for the whole fleet/.test(x.why)), JSON.stringify(D.not_placed.parts));
check('VAT is placed on trips by their fee, and a day without a trip leaves it out, said', D.not_placed.parts.some((x) => x.line === 'vat' && F100(x.amount) === -50), JSON.stringify(D.not_placed.parts));
check('a toll goes on the cars he drove that day, by their fares: 12.00 over 33.33 and 66.67', F100(C.rows.find((r) => r.plate === 'A11111').tolls) === 400, JSON.stringify(C.rows.find((r) => r.plate === 'A11111')));
check('a tip on a day he drove no Uber trip is on him and on no car', C.not_placed.parts.some((x) => x.line === 'no_car_that_day' && F100(x.amount) >= 300), JSON.stringify(C.not_placed.parts));
check('his own line: gross − commission + tips + tolls = net', F100(two.gross_revenue) + F100(two.platform_commission) + F100(two.tips) + F100(two.tolls) === F100(two.net_revenue), JSON.stringify(two));
check('each row’s days add up to the row', D.rows.every((r) => r.by_day.reduce((a, d) => a + F100(d.net_revenue), 0) === F100(r.net_revenue)));
check('the days worked are days with a booking, not a day with only a tip', one.days === 2 && one.by_day.length === 3, JSON.stringify(one.by_day));
/* AGAINST THE ONE-DRIVER STATEMENT: the same figure, to the fils, line by
   line, and platform by platform. Until 2026-12-25 the statement took no VAT
   off Uber's commission (Uber files it per fleet), so a driver's Earnings and
   Money tabs carried a larger Net Revenue than the Drivers page, by his share
   of it. PROVED BY REVERTING: with `split` no longer handed to assembleDriver
   all three windows fail (tried 2026-12-25); with the statement's tip
   days taken out of keysOf the third is 3.00 short; with the join to the
   fleet's statement days taken out, "a tip Uber has not filed" fails. */
const agree = async (person, w) => {
  const st = (await get(`/api/driver/money-statement?person=${person}&${w}`)).body;
  const row = (await get(`/api/money/split/drivers?${w}`)).body.rows.find((r) => r.person_id === person);
  const add = (k) => F100(st.by_platform.reduce((a, x) => a + (x[k] || 0), 0));
  const plat = (x) => F100(row.platforms.find((y) => y.platform === x.platform)?.net_revenue);
  return { st, row, ok: F100(st.earned) === F100(row.net_revenue) && add('riders_paid') === F100(row.gross_revenue) && add('fee') === F100(row.platform_commission)
    && add('tips') === F100(row.tips) && add('tolls') === F100(row.tolls) && st.by_platform.every((x) => F100(x.earned) === plat(x)) };
};
for (const [person, w] of [[1, 'from=2026-12-08&to=2026-12-08'], [2, 'from=2026-12-08&to=2026-12-10'], [1, 'from=2026-12-08&to=2026-12-10']]) {
  const a = await agree(person, w);
  check(`driver ${person}, ${w}: his own statement is his row of the fleet’s figure, line by line`, a.ok && a.row.vat_on_commission < 0, JSON.stringify([a.st.by_platform, a.row]));
  const c = a.st.check, traced = a.st.places.unexplained.reasons.reduce((x, r) => x + F100(r.amount), 0);
  check('…and it still adds up: earned + carried + advanced = what is placed + what is not', F100(c.earned) + F100(c.carried_in) + F100(c.cash_advanced || 0) === F100(c.placed) + F100(c.unexplained) && traced === F100(c.unexplained), JSON.stringify([c, a.st.places.unexplained]));
}
{
  /* A tip on his own statement for a day Uber has not filed the fleet's. */
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) VALUES ('uber','ecosine','Test Driver One','U-1','2026-12-10',6.5,2,'statement')`);
  const a = await agree(1, 'from=2026-12-08&to=2026-12-10&_=7');
  check('a tip Uber has not filed for the fleet is in neither figure, and the statement says so', a.ok && /AED 8\.50 of tips and tolls is on the driver’s own statement for 1 day /.test(a.st.by_platform.find((x) => x.platform === 'uber').tips_tolls_at_least_reason || ''), JSON.stringify(a.st.by_platform));
  await q(`DELETE FROM driver_statement_day WHERE day = '2026-12-10'`);
}
/* One account the person spine does not hold, his name spelled two ways on two
   days: one row, and the same key as /api/economics/drivers gives him.
   PROVED BY REVERTING: with acctKey out of assembleSplit and the plain
   max(person_key) back in readSplit there are two rows for account U-9. */
{
  await trip('uber', 'egari', 'U-9', 'Test Driver Nine', 'A66666', '2026-12-08T06:00:00Z', 40, { fee: -10 });
  await trip('uber', 'egari', 'U-9', 'Test Driver Nine Long', 'A66666', '2026-12-09T06:00:00Z', 20, { fee: -5 });
  const w = 'from=2026-12-08&to=2026-12-10&_=9';
  const s9 = (await get(`/api/money/split/drivers?${w}`)).body, e9 = (await get(`/api/economics/drivers?${w}`)).body;
  const a = s9.rows.filter((r) => r.ids.includes('U-9')), b = e9.rows.filter((r) => r.ids.includes('U-9'));
  check('one account, two spellings of the name: one row on both, with the same money and bookings', a.length === 1 && b.length === 1
    && a[0].key === b[0].key && a[0].bookings === 2 && b[0].bookings === 2 && a[0].gross_revenue === 60 && F100(a[0].net_revenue) === F100(b[0].money), JSON.stringify([a, b.map((x) => [x.key, x.bookings, x.money])]));
  await q(`DELETE FROM trip WHERE driver_ext_id = 'U-9'`);
}

console.log('\n3. the car and driver ledgers');
{
  const W3 = 'from=2026-12-08&to=2026-12-10';
  for (const w of [W3, `${W3}&fleet=ecosine`, `${W3}&platform=uber`]) {
    const top = (await get(`/api/money/where?${w}`)).body.top;
    for (const [route, who] of [['assets', 'cars'], ['drivers', 'drivers']]) {
      const a = (await get(`/api/economics/${route}?${w}`)).body, s = (await get(`/api/money/split/${who}?${w}`)).body;
      const rows = a.rows.reduce((x, r) => x + F100(r.money || 0), 0);
      check(`${route} ${w}: the rows, their total and not placed are the fleet’s ${top.earned}`, rows === F100(a.totals.money)
        && rows + F100(a.totals.not_placed.net_revenue) === F100(top.earned) && F100(a.totals.fleet_net_revenue) === F100(top.earned)
        && rows === F100(s.placed), `${rows} ${JSON.stringify(a.totals)}`);
      check('…and so are the platforms under it', F100(a.by_platform.reduce((x, b) => x + b.net_revenue, 0)) === rows, JSON.stringify(a.by_platform));
    }
  }
  const a = (await get(`/api/economics/assets?${W3}`)).body, d = (await get(`/api/economics/drivers?${W3}`)).body;
  const car = a.rows.find((r) => r.plate === 'A11111');
  check('an earning day is a day with a fare on it, and the rates divide by what they say', car.days_earning === 2 && car.trips === 4
    && F100(car.aed_per_earning_day) === Math.round(F100(car.money) / 2) && F100(car.aed_per_trip) === Math.round(F100(car.money) / 4), JSON.stringify(car));
  {
    /* A completed trip with no fare on it: counted as a trip, named, worth nothing. */
    const n0 = a.totals.no_fare_trips;
    await q(`UPDATE trip SET price = NULL WHERE external_id = (SELECT external_id FROM trip WHERE plate = 'A11111' AND platform = 'uber' AND status = 'completed' ORDER BY external_id LIMIT 1)`);
    const b = (await get(`/api/economics/assets?${W3}&_=2`)).body;
    check('a completed trip with no fare is counted and named', b.totals.no_fare_trips === n0 + 1 && b.totals.trips === a.totals.trips
      && b.rows.find((r) => r.plate === 'A11111').no_fare_trips === 1, `${n0} ${b.totals.no_fare_trips}`);
  }
  {
    /* A fleet filter lists the fleet's own registered cars. One registered to
       the other fleet that took this fleet's trips must still be a row, or the
       rows stop adding up to the total under them. */
    const two = assembleSplit({ top: { earned: 90, by_platform: [{ platform: 'hotel', riders_paid: 90, fee: 0, earned: 90 }] },
      cells: ['T-ONE', 'T-TWO'].map((plate, i) => ({ platform: 'hotel', fleet: 'ecosine', day: '2026-12-08', acct: `H-${i}`, plate, bookings: 1, trips: 1, km: 5, fares: i ? 30 : 60, off: 0 })) });
    const led = assetsOnNet({ window_days: 3, rows: [{ plate: 'T-ONE', idle_days: 2, days_moved: 1 }], totals: {} }, two);
    const extra = led.rows.find((r) => r.plate === 'T-TWO');
    check('a car the register leaves out of the fleet is still a row, says so, and the rows add up to the total',
      extra?.money === 30 && extra.not_on_this_fleet === true && led.rows.reduce((x, r) => x + r.money, 0) === 90 && led.totals.money === 90, JSON.stringify(led.rows));
  }
  {
    /* A plate with no VIN is a register entry and not a car in service (the
       Cars page). It was counted as a car that never moved, and its days as
       idle car-days (second reading, 2026-12-26). Its money stays in every sum. */
    const two = assembleSplit({ top: { earned: 90, by_platform: [{ platform: 'hotel', riders_paid: 90, fee: 0, earned: 90 }] },
      cells: ['T-ONE', 'T-OLD'].map((plate, i) => ({ platform: 'hotel', fleet: 'ecosine', day: '2026-12-08', acct: `H-${i}`, plate, bookings: 1, trips: 1, km: 5, fares: i ? 30 : 60, off: 0 })) });
    const led = assetsOnNet({ window_days: 3, totals: {}, rows: [{ plate: 'T-ONE', idle_days: 2, days_moved: 1, in_service: true },
      { plate: 'T-TWO', idle_days: 3, days_moved: 0, in_service: true }, { plate: 'T-OLD', idle_days: 2, days_moved: 1, in_service: false },
      { plate: 'T-GONE', idle_days: 3, days_moved: 0, in_service: false }] }, two);
    const c = led.totals.in_service;
    check('the counts of cars in service leave out a plate with no VIN, and its money stays in the total',
      c.vehicles === 2 && c.earning === 1 && c.still === 1 && c.idle_vehicle_days === 5 && c.others === 2 && c.others_earning === 1
        && led.totals.money === 90 && led.totals.vehicles === 4, JSON.stringify([c, led.totals.money, led.totals.vehicles]));
    check('…and a car with no rate of its own is the part of the idle days that has no price', c.idle_days_unpriced === 3, JSON.stringify(c));
  }
  check('no mixed-basis column rides under a net answer', !('payouts' in car) && !('fares' in car) && !('payouts' in a.totals) && a.basis === 'net_revenue');
  /* Nobody has to ask for Net Revenue any more: a caller that says nothing
     gets the same answer as one that says net=1. PROVED BY REVERTING: with
     the old test on net=1 back in economics_routes.js the suite stops at the
     first line of this section: there is no net figure to read. */
  const asked = (await get(`/api/economics/assets?${W3}&net=1&_=3`)).body, said = (await get(`/api/economics/assets?${W3}&_=3`)).body;
  check('an address with net=1 still answers, and the same', JSON.stringify(asked.rows) === JSON.stringify(said.rows) && said.basis === 'net_revenue');
  const mixed = (await get(`/api/economics/assets?${W3}&basis=mixed`)).body;
  check('the older mixed answer is there only for whoever names it', 'payouts' in mixed.rows[0] && !('basis' in mixed));
  const fs = await import('node:fs');
  const dir = new URL('../api/', import.meta.url);
  const askers = [...fs.readdirSync(dir), ...fs.readdirSync(new URL('public/', dir)).map((f) => `public/${f}`), ...fs.readdirSync(new URL('public/m/', dir)).map((f) => `public/m/${f}`)]
    .filter((f) => f.endsWith('.js') && /basis=mixed|basis: 'mixed'/.test(fs.readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')));
  check('…and no screen and no part of the server asks for it', askers.length === 0, askers.join(', '));
  check('one person on two accounts is one row with his Uber and Bolt together', d.rows.filter((r) => r.key === 'p:1').length === 1
    && F100(d.rows.find((r) => r.key === 'p:1').money) === F100(one.net_revenue), JSON.stringify(d.rows.map((r) => [r.key, r.money])));
}

/* ── 4. one platform's commission not measured ─────────────────────────────
   The other platforms' money was added up and called the total: "Net Revenue
   attributed to cars AED 0.00", "AED 0.00 per trip" over 1,433 trips, and "65
   bookings that name no driver" beside the money of 40 of them. PROVED BY
   REVERTING, 2026-12-25: with `money` in totalsOf, `placed` in the split and
   `why` in notPlaced put back as they were, the first three checks fail. */
console.log('\n4. a platform whose commission is not measured');
{
  await trip('bolt', 'ecosine', 'B-1', 'Test Driver One', 'A11111', '2026-11-10T06:00:00Z', 60);
  await trip('bolt', 'ecosine', '', '', 'A33333', '2026-11-10T07:00:00Z', 30);
  await trip('uber', 'ecosine', '', '', 'A33333', '2026-11-10T08:00:00Z', 40, { fee: -10 });
  await trip('uber', 'ecosine', 'U-2', 'Test Driver Two', 'A22222', '2026-11-10T09:00:00Z', 45.1, { fee: -11.27 });
  const w = 'from=2026-11-10&to=2026-11-10';
  const top = (await get(`/api/money/where?${w}`)).body.top, why = top.earned_absent_reason;
  check('the fleet has no Net Revenue on that day, and says which platform', top.earned == null && /Bolt/.test(why || ''), JSON.stringify([top.earned, why]));
  for (const [by, route] of [['driver', 'drivers'], ['car', 'assets']]) {
    const s = (await get(`/api/money/split/${by}s?${w}`)).body, a = (await get(`/api/economics/${route}?${w}`)).body, t = a.totals;
    check(`${by}s: no total and no rate stands in for it, each with that reason`, s.placed === null && s.not_placed.net_revenue === null && s.not_placed.net_revenue_absent_reason === why
      && t.money === null && t.money_absent_reason === why && [t.aed_per_km, t.aed_per_trip, t.aed_per_day_worked ?? null, t.aed_per_earning_day ?? null, t.forgone_at_own_rate ?? null].every((v) => v === null),
    JSON.stringify([s.placed, s.not_placed, t]));
    check('…no line adds up the trips of the measured platforms alone', !s.not_placed.parts.some((x) => !x.platform), JSON.stringify(s.not_placed.parts));
    check('…and what was measured is still there, by platform and on its own rows', s.by_platform.find((p) => p.platform === 'uber').net_revenue > 0 && a.rows.filter((r) => r.money > 0).length === 1
      && a.rows.filter((r) => r.gross_revenue > 0 && r.money == null).every((r) => /Bolt/.test(r.money_absent_reason)), JSON.stringify(a.rows.map((r) => [r.money, r.money_absent_reason])));
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
