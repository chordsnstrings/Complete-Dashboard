/* THE TIER BASE IS MONEY IN AFTER BOLT'S AND YANGO'S COMMISSION
   (src/driver_tiers.js header, sql/schema_v145.sql; FIX-STATUS TIERNET).
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-18: Bolt and Yango count after their commission in
   the tier calculation. Against a real schema (PGlite), with driver_day
   built by the REAL refreshDriverDays from trips — so the commission is held
   to the money it comes off — what must hold:
     · a Bolt booking Bolt sent the order for comes off at the price less
       Bolt's own net_earnings (commission and the rider's booking fee), a
       fee-only order included (ride_price 0: ride_price − commission would
       be negative);
     · a Yango booking whose fee is in Yango's payment ledger comes off by
       that fee (ride fee + VAT); the mandatory fee the rider pays on top is
       not commission;
     · a booking the platform sent no order for comes off at the share the
       platform kept of the month's bookings it did send orders for — all
       fleets, all people — and that share is on the row;
     · a month in which the platform sent no order at all has no share: the
       person gets no tier, reason commission_unmeasured, revenue NULL —
       never the gross, never an assumed rate;
     · a day the platform filed a statement takes nothing off (the statement
       IS the money there);
     · the commission lands on the record holding the account the money
       landed on (driver_day's busiest account of the person-day), not on
       the account the Bolt trip was on;
     · the tier is graded on the figure after commission;
     · YANGO_FEE_GROUPS is the commission head of src/sources/yango.js
       LEDGER_GROUPS;
     · the route returns the month's shares and each row's parts.
   Synthetic people and ids only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { refreshDriverDays } from '../src/rollup.js';
import { computeTiers, YANGO_FEE_GROUPS, REASON_TEXT } from '../src/driver_tiers.js';
import { LEDGER_GROUPS } from '../src/sources/yango.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x);
const near = (a, b) => a != null && Math.abs(Number(a) - b) < 0.006;

const pg = new PGlite();
await applySchema(pg);
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);

const M = '2026-11-01';
const OCT = '2026-10-01';
const TODAY = '2026-12-03';                    // provisional: days 1–4 of the next month

let n = 0;
/* A booking at a Dubai time, so the day key is unambiguous. */
const trip = (platform, fleet, ext, name, at, price, { status = 'completed', pay = 'cash' } = {}) => q(
  `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency)
   VALUES ($1, $2, $3, $4, $5, 'L1', $6::timestamptz, $6::timestamptz + interval '20 minutes', $7, $8, $9, 'AED') RETURNING external_id`,
  [platform, fleet, `${platform}-${++n}`, ext, name, at, status, price, pay]).then((r) => r[0].external_id);
const boltOrder = (tripId, { ride, fee = 0, booking = 5, commission, net, disposition = 'enriched' }) => q(
  `INSERT INTO bolt_fi_order (fleet_id, order_reference, created_at, status, ride_price, commission, net_earnings, disposition, trip_external_id, raw)
   VALUES ('egari', $1, now(), 'finished', $2, $3, $4, $5, $6, $7::jsonb)`,
  [`ord-${tripId}`, ride, commission, net, disposition, tripId,
    j({ order_price: { ride_price: ride, booking_fee: booking, cancellation_fee: fee, commission, net_earnings: net } })]);
let le = 0;
const ledger = (driver, at, orderId, category, group, amount) => q(
  `INSERT INTO ledger_entry (platform, external_id, driver_ext_id, order_ref, event_at, category, amount, raw)
   VALUES ('yango', $1, $2, $3, $4::timestamptz, $5, $6, $7::jsonb)`,
  [`le-${++le}`, driver, orderId, at, category, amount, j({ group_id: group, order_id: orderId, category_id: category })]);
const person = async (id, name, accounts) => {
  await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [id, name]);
  for (const [platform, ext] of accounts) {
    await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ($1, $2, $3, 'human:test')`, [platform, ext, id]);
  }
  await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by)
           VALUES ($1, 'company', 'commissioned', '2026-06-01', 'test')`, [id]);
};

/* p1, Egari: an Uber and a Bolt account under one name — one person-day.
   3 Nov: three Uber bookings (300) and one Bolt booking (105 = ride 100 +
   booking fee 5; Bolt's net 75). The Uber account is the busier, so the
   day's money, Bolt's included, lands on it. 4 Nov: a Bolt no-show FEE
   only — ride_price 0, Bolt's net 11.51 on a fee of 15.60. */
await person(1, 'Net One', [['uber', 'u-1'], ['bolt', 'b-1']]);
for (let i = 0; i < 3; i++) await trip('uber', 'egari', 'u-1', 'Net One', `2026-11-03T0${9 + i}:00:00+04`, 100);
const b1 = await trip('bolt', 'egari', 'b-1', 'Net One', '2026-11-03T15:00:00+04', 105);
await boltOrder(b1, { ride: 100, commission: 25, net: 75 });
const b1fee = await trip('bolt', 'egari', 'b-1', 'Net One', '2026-11-04T15:00:00+04', 15.6, { status: 'client_did_not_show' });
await boltOrder(b1fee, { ride: 0, fee: 15.6, booking: 0, commission: 4.09, net: 11.51 });

/* p2, Ecosine: Bolt with no order feed. 300 of Bolt bookings. */
await person(2, 'Net Two', [['bolt', 'b-2']]);
await trip('bolt', 'ecosine', 'b-2', 'Net Two', '2026-11-05T10:00:00+04', 200);
await trip('bolt', 'ecosine', 'b-2', 'Net Two', '2026-11-05T12:00:00+04', 100);
/* A Bolt booking that never ran, with no price: it is in no money and
   comes off nothing. */
await trip('bolt', 'ecosine', 'b-2', 'Net Two', '2026-11-05T13:00:00+04', null, { status: 'client_cancelled' });

/* p3, Ecosine: Yango. 6 Nov: a cash booking of 100 whose fee is in the
   ledger (ride fee 22.00 + VAT 1.10), and the rider's mandatory fee of 5
   collected in cash and taken back. 7 Nov: a booking of 50 with nothing in
   the ledger. */
await person(3, 'Net Three', [['yango', 'y-3']]);
const y3 = await trip('yango', 'ecosine', 'y-3', 'Net Three', '2026-11-06T10:00:00+04', 100);
await ledger('y-3', '2026-11-06T10:25:00+04', y3, 'cash_collected', 'cash_collected', 100);
await ledger('y-3', '2026-11-06T10:25:00+04', y3, 'cash_collected', 'cash_collected', 5);
await ledger('y-3', '2026-11-06T10:25:00+04', y3, 'platform_mandatory_fee', 'mandatory_taxes_fee', -5);
await ledger('y-3', '2026-11-06T10:25:00+04', y3, 'platform_ride_fee', 'platform_fees', -22);
await ledger('y-3', '2026-11-06T10:25:00+04', y3, 'platform_ride_vat', 'platform_fees', -1.1);
await trip('yango', 'ecosine', 'y-3', 'Net Three', '2026-11-07T10:00:00+04', 50);

/* p5 and p6: ONE human under one name, still split across two person
   records — the Uber account on record 5, the Bolt account on record 6.
   8 Nov: three Uber bookings (300) and one Bolt booking (105, Bolt's net
   75). driver_day puts the whole day's money on the Uber account: record 5
   holds it, so record 5 is charged Bolt's commission, not record 6. */
await person(5, 'Net Five', [['uber', 'u-5']]);
await person(6, 'Net Six', [['bolt', 'b-5']]);
for (let i = 0; i < 3; i++) await trip('uber', 'egari', 'u-5', 'Net Five', `2026-11-08T0${9 + i}:00:00+04`, 100);
const b5 = await trip('bolt', 'egari', 'b-5', 'Net Five', '2026-11-08T15:00:00+04', 105);
await boltOrder(b5, { ride: 100, commission: 25, net: 75 });

/* p7, Egari: Bolt on a day Bolt filed a statement for him (net 70): the
   statement is the money that day, so nothing comes off it. */
await person(7, 'Net Seven', [['bolt', 'b-7']]);
await trip('bolt', 'egari', 'b-7', 'Net Seven', '2026-11-09T10:00:00+04', 100);
await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, gross, fees, net, trips, source, root_priced)
         VALUES ('bolt', 'egari', 'Net Seven', 'b-7', '2026-11-09', 100, -30, 70, 1, 'test-statement', true)`);

/* p8, Ecosine: Bolt in OCTOBER, a month in which Bolt sent no order at all. */
await person(8, 'Net Eight', [['bolt', 'b-8']]);
await trip('bolt', 'ecosine', 'b-8', 'Net Eight', '2026-10-15T10:00:00+04', 100);

await refreshDriverDays(pg);
await q(`INSERT INTO tier_threshold_set (effective_month, a_from, b_from, set_by) VALUES ('2026-10-01', 400, 200, 'test')`);
await computeTiers(q, { today: TODAY, month: M });
await computeTiers(q, { today: TODAY, month: OCT });

const row = async (pid, m = M) => (await q(`SELECT tier, absent_reason, revenue::float AS revenue, money_gross::float AS gross,
  bolt_off::float AS bolt_off, yango_off::float AS yango_off, commission_basis AS basis
  FROM driver_tier_month WHERE person_id = $1 AND month = $2::date`, [pid, m]))[0];
const ddMoney = async (exts) => Number((await q(`SELECT coalesce(sum(money), 0)::float AS m FROM driver_day
  WHERE driver_ext_id = ANY($1::text[]) AND day BETWEEN '2026-11-01' AND '2026-11-30'`, [exts]))[0].m);

console.log('\n1. the gross is driver_day.money, as before');
const r1 = await row(1);
check('p1: money_gross is the month\u2019s driver_day.money over both accounts (Uber 300 + Bolt 105 + the fee 15.60)',
  near(r1.gross, 420.6) && near(await ddMoney(['u-1', 'b-1']), 420.6), j([r1, await ddMoney(['u-1', 'b-1'])]));

console.log('\n2. Bolt, where Bolt sent the order: its own net');
check('p1: Bolt kept 30.00 of the 105 booking (commission 25 + booking fee 5) and 4.09 of the 15.60 fee',
  near(r1.bolt_off, 34.09) && r1.yango_off === null, j(r1));
check('p1: revenue is the gross less what Bolt kept — 386.51', near(r1.revenue, 386.51), j(r1));
check('p1: graded on the figure AFTER commission — B under "A from" 400, where the gross (420.60) would be A',
  r1.tier === 'B', j(r1));

console.log('\n3. Bolt, where Bolt sent no order: the month\u2019s measured share');
/* Held bookings with a price in November: 105 (net 75), 15.60 (11.51), 105 (75):
   kept = 1 − 161.51 / 225.60. p7's booking sits on a statement day and is not money. */
const keptBolt = 1 - 161.51 / 225.6;
const r2 = await row(2);
check('p2: the Ecosine booking comes off at the share Bolt kept of the Egari bookings it sent orders for',
  near(r2.bolt_off, Math.round(300 * keptBolt * 100) / 100) && near(r2.revenue, 300 - Math.round(300 * keptBolt * 100) / 100), j(r2));
check('the month\u2019s Bolt share is on the row: kept, over how many bookings, on what price',
  near(r2.basis?.bolt?.kept, Math.round(keptBolt * 10000) / 10000) && r2.basis?.bolt?.bookings === 3 && near(r2.basis?.bolt?.price, 225.6),
  j(r2.basis));

console.log('\n4. Yango: its own fee per booking from the ledger, the measured share otherwise');
const r3 = await row(3);
/* 6 Nov: 22 + 1.10 = 23.10 off 100 (kept 0.231). 7 Nov: 50 × 0.231 = 11.55. */
check('p3: the ledger\u2019s ride fee and VAT come off (23.10), the mandatory fee does not, and the booking with no ledger row at the 23.1% measured',
  near(r3.yango_off, 34.65) && near(r3.revenue, 150 - 34.65) && r3.bolt_off === null, j(r3));
check('the month\u2019s Yango share is on the row', near(r3.basis?.yango?.kept, 0.231) && r3.basis?.yango?.bookings === 1, j(r3.basis));

console.log('\n5. the commission goes where the money went');
const r5 = await row(5); const r6 = await row(6);
check('record 5 holds the day\u2019s money (the busier Uber account) and is charged Bolt\u2019s 30.00 on it',
  near(r5.gross, 405) && near(r5.bolt_off, 30) && near(r5.revenue, 375), j(r5));
check('record 6, whose account the Bolt trip was on but which holds none of its money, is charged nothing',
  r6.bolt_off === null && r6.revenue === null && r6.absent_reason === 'no_money', j(r6));

console.log('\n6. a statement day is the statement');
const r7 = await row(7);
check('p7: Bolt\u2019s statement net (70) is the money and nothing comes off it', near(r7.gross, 70) && r7.bolt_off === null && near(r7.revenue, 70), j(r7));

console.log('\n7. no order for the month: not measured, not assumed');
const r8 = await row(8, OCT);
check('p8 (October, Bolt sent no order): no tier, reason commission_unmeasured, revenue NULL — never the gross',
  r8.tier === null && r8.absent_reason === 'commission_unmeasured' && r8.revenue === null && near(r8.gross, 100), j(r8));
check('…and October\u2019s basis says Bolt\u2019s share is unknown, over 0 bookings', r8.basis?.bolt?.kept === null && r8.basis?.bolt?.bookings === 0, j(r8.basis));
/* Both platforms' missing figure named: for Yango it is a ledger fee, not
   an order (the review of TIERNET). */
check('the reason has words, true for both platforms',
  /no Bolt order/.test(REASON_TEXT.commission_unmeasured) && /Yango\u2019s payment ledger/.test(REASON_TEXT.commission_unmeasured)
  && /priced booking/.test(REASON_TEXT.commission_unmeasured), REASON_TEXT.commission_unmeasured);

console.log('\n8. the fee groups are Yango\u2019s commission head');
const heads = Object.entries(LEDGER_GROUPS).filter(([, h]) => h === 'commission').map(([g]) => g).sort();
check('YANGO_FEE_GROUPS = the groups src/sources/yango.js LEDGER_GROUPS files under commission', j([...YANGO_FEE_GROUPS].sort()) === j(heads), j([YANGO_FEE_GROUPS, heads]));

console.log('\n9. the route');
const { get, server } = await mountAll(pg);
const res = await get(`/api/driver-category/tiers?month=2026-11&_=${Math.random()}`);
const body = res.body || res;
const p1 = (body.rows || []).find((r) => r.person_id === 1);
check('rows carry money_gross, bolt_off and yango_off beside revenue',
  p1 && near(p1.money_gross, 420.6) && near(p1.bolt_off, 34.09) && p1.yango_off === null && near(p1.revenue, 386.51), j(p1));
check('the month\u2019s shares, without the price total behind them',
  near(body.commission?.bolt?.kept, Math.round(keptBolt * 10000) / 10000) && body.commission?.bolt?.bookings === 3
  && near(body.commission?.yango?.kept, 0.231) && !('price' in (body.commission?.bolt || {})), j(body.commission));
server?.close?.();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
