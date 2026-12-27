/* ACCOUNTS RECEIVABLE ADDS UP (api/receivables.js).
   The page printed AED 39,885.80 at the top, an ageing table of AED 275,159.72
   under it and a 0–30-day bucket larger than the headline: the headline was the
   dates chosen, the ageing the whole record (2026-12-24). One balance now, and
   the ageing, the two groups and the debtors each add up to it; a recorded
   payment takes its bookings out of all four.

   PROVED BY TAKING IT OUT: remove `AND ${OPEN}` from the balance query and
   "a payment takes the bookings out" fails; put `local_day >= $4` into it and
   "the balance does not move with the window" fails. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass++; console.log(`  ✓ ${n}`); } else { fail++; console.log(`  ✗ ${n} ${x}`); } };
const db = new PGlite();
await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
let n = 0;
const ride = (o) => q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price, partner_id, partner_name)
  VALUES ('hotel', $1, 'ecosine', 'T1', $2, $3, $4, 10, 'completed', $5, $6, $7, $8)`,
[o.id || `r${n++}`, o.drv || 'h1', o.name || 'Test Driver One', `${o.day}T10:00:00+04:00`, o.pay, o.price, o.pid || null, o.hotel || null]);
await ride({ id: 'a1', day: '2026-08-05', pay: 'room-charge', price: 100, hotel: 'Test Hotel A', pid: 'pA' });
await ride({ id: 'a2', day: '2026-07-01', pay: 'hotel-charge', price: 200.5, hotel: 'Test Hotel A', pid: 'pA' });
await ride({ id: 'u1', day: '2026-08-20', pay: 'room-charge', price: 300 });
await ride({ id: 'u2', day: '2026-04-20', pay: 'room-charge', price: 70 });
await ride({ id: 's1', day: '2026-08-21', pay: 'posted-for-salary', price: 40, name: 'Test Staff One', drv: 'h2' });
await ride({ id: 's0', day: '2026-08-21', pay: 'posted-for-salary', price: 0, name: 'Test Staff Two', drv: 'h3' });
await ride({ id: 'x1', day: '2026-08-22', pay: 'room-charge', price: null, hotel: 'Test Hotel B', pid: 'pB' });
const { server, get } = await mountAll(db, { serverRoutes: false });
const read = async (x = '') => (await get(`/api/settlement/receivables?as_of=2026-08-31${x}`)).body;
const r = await read('&from=2026-08-01&to=2026-08-31');
const cents = (v) => Math.round(v * 100);
const adds = (b) => cents(b.ageing.buckets.reduce((a, x) => a + x.amount, 0)) === cents(b.total)
  && cents(b.groups.reduce((a, g) => a + g.balance, 0)) === cents(b.total)
  && cents(b.rows.reduce((a, x) => a + x.amount, 0)) === cents(b.total)
  && b.groups.every((g) => cents(g.ageing.reduce((a, x) => a + x, 0)) === cents(g.balance));
console.log('\none balance');
check('the balance is every fare billed after the ride up to the day', r.total === 710.5, String(r.total));
check('the ageing, the groups and the debtors each add up to it', adds(r), JSON.stringify([r.ageing.buckets, r.groups.map((g) => g.balance)]));
check('hotel and company accounts are kept apart from staff salary deductions',
  r.groups.map((g) => `${g.key}:${g.balance}`).join() === 'on_account:670.5,salary:40', JSON.stringify(r.groups.map((g) => [g.key, g.balance])));
check('a booking that names no hotel is said to, with the reason', r.rows.some((x) => !x.named && /not named/.test(x.counterparty) && /July 2026/.test(x.name_absent_reason) && x.amount === 370), JSON.stringify(r.rows.map((x) => [x.counterparty, x.amount])));
check('AED 0.00 is not a debtor, and a booking with no fare is counted apart', !r.rows.some((x) => !x.amount) && r.nothing_owed.length === 2 && r.no_fare_trips === 1, JSON.stringify(r.nothing_owed.map((x) => x.counterparty)));
const wk = await read('&from=2026-08-25&to=2026-08-31');
check('the balance does not move with the window; new billings do', wk.total === r.total && wk.window.new_billed === 0 && r.window.new_billed === 440, JSON.stringify([wk.total, wk.window, r.window]));
console.log('\na payment');
const [pay] = await q(`INSERT INTO hotel_payment (settlement_class, covers_from, covers_to, paid_on, amount, bookings, entered_by) VALUES ('on_account', '2026-08-01', '2026-08-10', '2026-08-15', 100, 1, 'tester') RETURNING id`);
await q(`INSERT INTO hotel_payment_booking (platform, external_id, payment_id, amount) VALUES ('hotel', 'a1', $1, 100)`, [pay.id]);
const p = await read('&from=2026-08-01&to=2026-08-31');
check('a payment takes the bookings out of the balance and out of every part of it', p.total === 610.5 && adds(p), JSON.stringify([p.total, p.groups.map((g) => g.balance)]));
const A = p.rows.find((x) => x.counterparty === 'Test Hotel A');
check('the debtor row says billed, received and what is left', A.billed === 300.5 && A.received === 100 && A.amount === 200.5, JSON.stringify(A));
check('the group says when money last came in', p.groups[0].received === 100 && p.groups[0].last_received_on === '2026-08-15' && p.groups[1].payments === 0, JSON.stringify(p.groups.map((g) => [g.received, g.last_received_on])));
server?.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
