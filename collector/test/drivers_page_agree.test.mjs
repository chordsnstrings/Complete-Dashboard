/* THE DRIVERS PAGE AND THE RANKING NAME THE SAME PEOPLE WITH THE SAME MONEY,
   AND EVERYBODY TOGETHER IS THE FLEET.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md stage 2, "Done when: all drivers add up to the fleet's
   Net Revenue with 'not placed on anyone' as its own line; the ranking and
   the Drivers page name the same drivers." The pages' own functions are run
   here (drivers.js joinSplit, topearners.js rankWeek) on what the real routes
   answer, over a week with two accounts of one person, a trip that names no
   driver, a hotel fare, a driver who drove and was paid nothing, one who did
   not drive, and an account the directory does not list.

   ONE NAME: the providers spell one person several ways. Measured on
   production for 14–20 Dec 2026, 120 of the 242 people on the ranking carried
   another name on the Drivers page (api/person_names.js).

   PROVED BY TAKING IT OUT, 2026-12-25: with the ledger's driver_name taken from
   the row again (api/economics_routes.js), or Category's from its own read,
   the names stop agreeing and sections 2 and 3 fail; with rankWeek's
   ledger asked for basis=mixed "the same figure" fails (643.37 against 633.81); with
   joinSplit dropping the people the directory does not list, "still a row"
   fails. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { refreshLifetime } from '../src/rollup.js';
import { joinSplit, headcount, sharedLicenceDate } from '../api/public/drivers.js';
import { rankWeek, twoEnds, MIN_DAYS, MIN_BOOKINGS } from '../api/public/topearners.js';
import { weekName } from '../api/public/pagemeta.js';
import { fuller } from '../api/person_names.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const F = (v) => Math.round(Number(v || 0) * 100);

const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'test one'), (2, 'Test Driver Two'), (3, 'Test Driver Three'), (4, 'Test Driver Four')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES
  ('uber','U-1',1,'human'), ('bolt','B-1',1,'human'), ('uber','U-2',2,'human'), ('hotel','H-3',3,'human'), ('uber','U-4',4,'human'), ('bolt','B-2',2,'human')`);
let n = 0;
const trip = (platform, acct, name, day, hour, price, { fee = null, status = 'completed' } = {}) => q(
  `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw)
   VALUES ($1,'ecosine',$2,$3,$4,'A11111',$5::timestamptz,$5::timestamptz + interval '20 minutes',$6,$7,'card','AED',10,$8)`,
  [platform, `t${++n}`, acct, name, `${day}T${String(hour).padStart(2, '0')}:00:00Z`, status, price, JSON.stringify(fee == null ? {} : { uber_payments: { service_fee: fee } })]);
/* Monday 14 to Sunday 20 December 2026. One: five days on Uber, one trip on
   Bolt under a fuller name. Two: two days. Three: hotel fares only. */
const days = ['14', '15', '16', '17', '18', '19', '20'].map((d) => `2026-12-${d}`);
for (const d of days.slice(0, 5)) for (const h of [5, 7, 9, 11]) await trip('uber', 'U-1', 'test one', d, h, 40.35, { fee: -10.09 });
await trip('bolt', 'B-1', 'Test Driver One', days[1], 13, 31.07);
await trip('uber', 'U-1', 'test one', days[2], 13, 9.5, { fee: -2.4, status: 'rider_cancelled' });
for (const d of days.slice(0, 2)) await trip('uber', 'U-2', 'Test Driver Two', d, 8, 25.05, { fee: -6.27 });
for (const d of days.slice(0, 5)) for (const h of [6, 10, 15]) await trip('hotel', 'H-3', 'Test Driver Three', d, h, 120);
await trip('uber', '', '', days[3], 8, 20.05, { fee: -5.01 });
await trip('uber', 'U-4', 'Test Driver Four', '2026-11-02', 8, 30, { fee: -7 });
/* Two's fuller name was filed once, in November, on another account: outside
   the week, so only a rule over everything ever filed can find it. */
await trip('bolt', 'B-2', 'Test Driver Two of Test', '2026-11-03', 8, 22);
await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES
  ('uber','ecosine','2026-12-14','statement',0,0,0,0,10.01,-2.07,31.5)`);
const [b] = await q(`SELECT external_id FROM trip WHERE platform = 'bolt'`);
await q(`INSERT INTO bolt_fi_order (fleet_id, order_reference, created_at, status, ride_price, commission, net_earnings, disposition, trip_external_id, raw)
  VALUES ('ecosine','o1','2026-12-15T13:00:00Z','finished',31.07,7.77,23.3,'enriched',$1,'{"order_price":{"tip":0,"toll_fee":0}}')`, [b.external_id]);
await q(`UPDATE trip SET raw = '{"fleet_integration":{"kind":"enriched"}}'::jsonb WHERE external_id = $1`, [b.external_id]);
await refreshLifetime(db);

const { get } = await mountAll(db);
const W = 'from=2026-12-14&to=2026-12-20';
const dir = (await get(`/api/drivers/directory?${W}`)).body;
const split = (await get(`/api/money/split/drivers?${W}`)).body;
const led = (await get(`/api/economics/drivers?${W}`)).body;
const page = joinSplit(dir.map((r) => ({ ...r })), split);
const rank = rankWeek(structuredClone(led));
const byName = new Map(page.map((r) => [r.driver_name, r]));

console.log('\n1. the Drivers page');
check('every row of the page + not placed = the fleet’s Net Revenue, to the fils',
  page.reduce((a, r) => a + F(r.net), 0) + F(split.not_placed.net_revenue) === F(split.fleet.net_revenue) && F(split.placed) === page.reduce((a, r) => a + F(r.net), 0),
  JSON.stringify([page.map((r) => [r.driver_name, r.net]), split.placed, split.not_placed, split.fleet]));
check('a row’s own line adds up: gross + commission + tips + tolls = net', page.filter((r) => r.net != null).every((r) => F(r.gross) + F(r.commission) + F(r.tips) + F(r.tolls) === F(r.net)));
check('somebody who did not drive has no money and a reason, never AED 0', byName.get('Test Driver Four')?.net === null && /no booking in these dates/.test(byName.get('Test Driver Four').net_why || ''), JSON.stringify(byName.get('Test Driver Four')));
check('a cancelled booking that still carried a fare is counted for the note', byName.get('Test Driver One')?.fee_only === 1, JSON.stringify(byName.get('Test Driver One')));
{
  const short = joinSplit(dir.filter((r) => r.driver_name !== 'Test Driver Three').map((r) => ({ ...r })), split);
  check('a driver the money names and the directory does not is still a row, so the table still adds up',
    short.reduce((a, r) => a + F(r.net), 0) === F(split.placed) && short.some((r) => r.driver_name === 'Test Driver Three' && r.not_listed), JSON.stringify(short.map((r) => [r.driver_name, r.net])));
  const lost = joinSplit(dir.map((r) => ({ ...r })), { _err: new Error('timeout') });
  check('…and when the money does not load, every row says that', lost.every((r) => r.net === null && /did not load: timeout/.test(r.net_why)));
}

{
  /* Two headcounts on one page, 2026-12-25: production said 98 drivers drove
     on 18-20 December and, further down, "of the 101 people who worked in
     these dates". Proved by grouping /api/drivers/cross-platform on the stored
     name key again: One is two rows there and the counts part. */
  const x = (await get(`/api/drivers/cross-platform?${W}`)).body;
  const one = x.drivers.filter((r) => ['U-1', 'B-1'].includes(r.driver_ext_id));
  check('Drivers on more than one platform counts the same people as the headline', x.people === page.filter((r) => r.trips > 0).length && x.people === 3, `${x.people} against ${page.filter((r) => r.trips > 0).length}`);
  check('…and a person whose two accounts are spelled differently is one row, on both platforms', x.multi_platform === 1 && one.length === 1 && one[0].uber_trips === 21 && one[0].bolt_trips === 1, JSON.stringify(one));
}

console.log('\n2. the ranking, for the same week');
check('one name: everybody on the ranking is on the Drivers page under the same name', rank.rows.length === 3 && rank.rows.every((r) => byName.has(r.driver_name)), JSON.stringify([rank.rows.map((r) => r.driver_name), [...byName.keys()]]));
check('…the fullest one filed on any of their accounts, in the week or before it', byName.has('Test Driver One') && !byName.has('test one')
  && byName.has('Test Driver Two of Test') && rank.rows.some((r) => r.driver_name === 'Test Driver Two of Test'), JSON.stringify(rank.rows.map((r) => r.driver_name)));
check('the same figure for each of them', rank.rows.every((r) => F(r.money) === F(byName.get(r.driver_name)?.net) && r.money != null), JSON.stringify(rank.rows.map((r) => [r.driver_name, r.money, byName.get(r.driver_name)?.net])));
check('the same trips, bookings, days and km', rank.rows.every((r) => { const d = byName.get(r.driver_name); return r.completed === d.completed && r.bookings === d.trips && r.days_worked === d.days && r.trips === d.paid_trips && F(r.aed_per_trip) === F(d.per_trip); }),
  JSON.stringify(rank.rows.map((r) => [r.driver_name, r.completed, r.bookings, r.days_worked, r.aed_per_trip, byName.get(r.driver_name)])));
check('ranked on Net Revenue per day worked, hotel fares and Uber side by side on one basis', rank.basis.money
  && rank.ranked.map((r) => r.driver_name).join() === 'Test Driver Three,Test Driver One' && rank.ranked.every((r) => F(r._rate) === Math.round(F(r.money) / r.days_worked)), JSON.stringify(rank.ranked.map((r) => [r.driver_name, r._rate])));
check(`under ${MIN_DAYS} days or ${MIN_BOOKINGS} bookings: listed with what was missed, not ranked`, rank.rest.length === 1 && /2 days worked, 4 needed; 2 bookings, 15 needed/.test(rank.rest[0]._why), JSON.stringify(rank.rest));
check('ranked + not ranked + not placed = the fleet', rank.rows.reduce((a, r) => a + F(r.money), 0) + F(led.totals.not_placed.net_revenue) === F(led.totals.fleet_net_revenue));

console.log('\n3. the split, the category list');
check('the split names each person the same way', split.rows.filter((r) => r.person_id).every((r) => byName.has(r.driver_name)), JSON.stringify(split.rows.map((r) => r.driver_name)));
const cat = (await get('/api/driver-category')).body;
check('…and so does Category', cat.rows.length >= 4 && cat.rows.every((r) => byName.has(r.name || r.driver_name || r.full_name)), JSON.stringify(cat.rows.map((r) => r.name || r.driver_name || r.full_name)));
{
  /* A car's last driver is a link to the Drivers page, so it is that page's
     name. Proved by dropping the names from api/vehicle_routes.js. */
  await q(`INSERT INTO vehicle (plate, vin) VALUES ('A11111', 'MADEUPVIN00000001') ON CONFLICT DO NOTHING`);
  await q(`INSERT INTO vehicle_driver_day (plate, platform, driver_ext_id, driver_name, day, trips, is_primary, first_trip_at, last_trip_at, last_end_at) VALUES
    ('A11111', 'uber', 'U-2', 'Test Driver Two', '2026-12-14', 1, true, '2026-12-14T04:00:00Z', '2026-12-14T05:00:00Z', '2026-12-14T05:00:00Z'),
    ('A11111', 'uber', 'U-1', 'test one', '2026-12-15', 5, true, '2026-12-15T02:00:00Z', '2026-12-15T15:00:00Z', '2026-12-15T15:00:00Z')`);
  const [car] = (await get(`/api/vehicles/directory?${W}`)).body, led2 = (await get(`/api/economics/assets?${W}`)).body.rows.find((r) => r.plate === 'A11111');
  const ho = (await get(`/api/vehicles/handover?${W}`)).body.plates?.[0];
  check('the last driver of a car, on both car lists and on Idle time between drivers, has that name too',
    [car?.current_driver, led2?.current_driver, ho?.worst_to].every((x) => x === 'Test Driver One') && ho?.worst_from === 'Test Driver Two of Test', JSON.stringify([car?.current_driver, led2?.current_driver, ho?.worst_from, ho?.worst_to]));
}
check('the name rule: longer first, then not all one case, then the alphabet', fuller('Test Driver One', 'test one') && fuller('Test One', 'TEST ONE') && !fuller('TEST ONE', 'Test One') && fuller('A B', 'A C') && !fuller('', 'x'));

console.log('\n4. the small sums');
{
  const roster = { people: [{ driver_ext_id: 'U-1' }, { driver_ext_id: 'B-1' }, { driver_ext_id: 'U-2' }] };
  const h = headcount(page, roster);
  check('the two headcounts: records − repeats + missing = people', h && h.records - h.second + h.missing === page.length && h.second === 1, JSON.stringify(h));
  check('…not claimed when a roster record is on nobody here', headcount(page, { people: [{ driver_ext_id: 'ZZ' }] }) === null);
  const many = [...Array(6).fill({ licence_expires: '2026-01-01' }), ...Array.from({ length: 20 }, (_, i) => ({ licence_expires: `2027-02-${String(i + 1).padStart(2, '0')}` }))];
  check('a licence date six people share is named; one two people share is not', sharedLicenceDate(many)?.date === '2026-01-01' && sharedLicenceDate(many).n === 6 && sharedLicenceDate(many.slice(5)) === null);
  const mk = (i, net, d, c) => ({ driver_name: `Test Driver ${i}`, money: net, days_worked: d, bookings: 20, completion_pct: c, aed_per_day_worked: net / d, aed_per_trip: net / 10, km: 100 * d, measured_hours_online: null });
  const E = twoEnds(rankWeek({ rows: [mk(1, 700, 7, 87), mk(2, 500, 5, 87), mk(3, 200, 5, 84), mk(4, 150, 5, 84)] }));
  const by = Object.fromEntries(E.rows.map((r) => [r.measure, r.diff]));
  check('best against lowest: rates as a multiple, days and completion as a difference — a 3 point gap is not "1×"',
    by['Completion rate'] === '+3 pts' && by['Days worked'] === '+1 days' && /×$/.test(by['Net Revenue per day worked']) && !('Hours online on Uber, a day' in by), JSON.stringify(by));
  check('a week is named one way, Monday to Sunday, with its number', weekName('2026-12-14').text === 'Week 51: 14–20 Dec 2026' && weekName('2026-12-28').text === 'Week 53: 28 Dec 2026 – 3 Jan 2027'
    && weekName('2024-12-30').n === 1 && weekName('2026-12-15') === null);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
