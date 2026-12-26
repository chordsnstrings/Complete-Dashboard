/* Invoices to hotels, on a real database engine (docs/MASTER-PLAN.md Stage 10;
   sql/schema_v176.sql, api/hotel_invoices.js, and the hotel payment in
   api/where_money_routes.js).

   PROVED BY TAKING IT OUT (run 2026-12-25), each put back after:
     · the unique index on a live line: "the database refuses a booking on two
       invoices" fails;
     · hotel_invoice_number_next(): "a number cannot be skipped" fails;
     · hotel_invoice_keep(): "nothing on a numbered invoice can be changed"
       fails, and "a line of it cannot either";
     · UNPAID_SQL without the payment's day: "what was owed on the last day of
       the month" fails;
     · the running total in vatInside(): "the lines add up to the whole" fails;
     · changeOf() not asked: "a booking that changed is named" fails;
     · the lock on a closed month: "an invoice cannot be dated in a closed
       month" fails.
   And from the review (run 2026-12-27):
     · standOf() counting a line its credit note took back as paid: both checks
       of 5b fail;
     · the VAT asked of the first and the last booking only: both VAT checks of
       5c fail;
     · the credit note let before the last payment: "a credit note is not dated
       before what the hotel paid on it" fails;
     · the trigger hotel_invoice_line_add: "no booking is written into it
       afterwards" fails;
     · owedLine() without the bookings with no price: "nobody says that nothing
       is owed" fails;
     · payInvoice() without its note: "our records say another sum" fails;
     · otherPrice() not asked by the payment: "at another price is not paid by
       its dates" fails, and so do the four checks after it. */
import { company, counter, close, why, today, plus, first, M, E, at } from './company_money_world.mjs';
import { closeMonth } from './close_month.mjs';
import { vatInside, invoiceNo } from '../api/hotel_invoices.js';
import { receivables } from '../api/receivables.js';
import { owedLine } from '../api/public/hotelinvoices.js';
import { readWorkbook } from '../src/salary/xlsx.js';

const { check, done } = counter();
const w = await company(); const { q, get, base } = w;
const send = async (path, body, by = 'ahsan') => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, entered_by: by, dry_run: false, ...body }) }); return { status: r.status, body: await r.json() }; };
const hi = (p, b, by) => send(`/api/hotel-invoices/${p}`, b, by); const step = (id, s, b = {}, by) => hi('step', { id, step: s, ...b }, by);
const book = (day = '') => get(`/api/hotel-invoices${day ? `?day=${day}` : ''}`); const one = (id) => get(`/api/hotel-invoices/one?id=${id}`);
const ride = (id, d, price, { fleet = 'ecosine', how = 'room-charge', hotel = null, status = 'completed' } = {}) => q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, partner_name, pickup_addr, dropoff_addr, raw)
   VALUES ('hotel', $1, $2, 'H-1', 'Test Driver', 'T10001', $3, $3, $4, $5, $6, 'AED', $7, 'Test Hotel One, Test Street', 'Airport', '{}')`, [fleet, id, at(d), status, price, how, hotel]);
const refusedBy = async (sql, p) => { try { await q(sql, p); return ''; } catch (e) { return e.message; } };
const same = (b) => b.agrees === true && close(b.split.invoiced.amount + b.split.draft.amount + b.split.none.amount, b.owed.hotels);

await ride('b1', M, 100.01); await ride('b2', plus(M, 2), 50.55, { hotel: 'Test Hotel One' }); await ride('b3', plus(M, 3), 33.33); await ride('b4', plus(M, 4), 70, { fleet: 'egari' });
await ride('b5', plus(M, 5), 20, { how: 'posted-for-salary' }); await ride('b6', plus(M, 6), null); await ride('b7', plus(M, 7), 41.5, { hotel: 'Test Hotel Two' }); await ride('b8', plus(M, 8), 12);

console.log('\n1. the VAT inside a price');
{
  const p = vatInside([33.33, 33.33, 33.34], 5); check('the lines add up to the whole, to the fils', close(p.reduce((a, x) => a + x.vat, 0), 4.76) && p.every((x) => close(x.net + x.vat, x.gross)), p);
  const many = vatInside(Array.from({ length: 97 }, () => 10.07), 5); check('…over 97 of them too', close(many.reduce((a, x) => a + x.vat, 0), Math.round((97 * 1007 * 5) / 105) / 100), many.reduce((a, x) => a + x.vat, 0));
  check('no VAT is no VAT', vatInside([10], 0)[0].vat === 0 && vatInside([10], 0)[0].net === 10); check('a number is read the same everywhere', invoiceNo('ecosine', 7) === 'ECO-0007');
}
console.log('\n2. the hotel, and a draft');
let A; let D;
{
  const b0 = await book(); const r = await get('/api/settlement/receivables'); const hotels = r.groups.find((g) => g.key === 'on_account').balance;
  check('with no invoice the whole balance is on none, and it is the receivables\u2019 own', same(b0) && close(b0.owed.hotels, hotels) && close(b0.split.none.amount, hotels) && close(b0.owed.total, r.total), b0.owed);
  const a = await hi('account', { fleet_id: 'ecosine', name: 'Test Hotel One', legal_name: 'Test Hotel One LLC', trn: '100 0000 0000 0003', address: 'Test Road 1', days_to_pay: 30 }); A = a.body.id;
  check('a hotel is put on the list', a.status === 200 && A > 0, a); check('…once', (await hi('account', { fleet_id: 'ecosine', name: ' test hotel one ' })).status === 409); check('a TRN has 15 digits', (await hi('account', { fleet_id: 'ecosine', name: 'X', trn: '12' })).status === 400);
  const l = await get(`/api/hotel-invoices/rides?account=${A}&month=${M}`);
  check('its month offers the unpaid bookings of its fleet, and says what is left out', l.rides.map((x) => x.external_id).join() === 'b1,b2,b3,b7,b8' && l.left_out.no_price === 1 && l.left_out.paid === 0, l);
  check('one that names it is marked, one that names another is too', l.rides.find((x) => x.external_id === 'b2').mine === true && l.rides.find((x) => x.external_id === 'b7').mine === false && l.rides[0].mine === null, l.rides);
  const dry = await hi('draft', { account_id: A, month: M, rides: ['b1', 'b2', 'b7'], dry_run: true }); check('a check saves nothing and names a booking of another hotel', dry.status === 200 && dry.body.checks[0].ok === false && /Test Hotel Two/.test(dry.body.checks[0].text) && (await q('SELECT 1 FROM hotel_invoice')).length === 0, dry);
  const d = await hi('draft', { account_id: A, month: M, rides: ['b1', 'b2', 'b3'] }); D = d.body.id; const b = await book();
  check('a draft holds its bookings and moves no balance', d.status === 200 && close(d.body.gross, 183.89) && same(b) && close(b.split.draft.amount, 183.89) && close(b.owed.hotels, hotels), b.split);
  const again = await hi('draft', { account_id: A, month: M, rides: ['b3', 'b8'] }); check('a booking is on one invoice only', again.status === 409 && again.body.not_free.join() === 'b3', again);
  const second = await hi('draft', { account_id: A, month: M, rides: ['b8'] }); check('a second invoice for the same month is asked about', second.status === 409 && second.body.ask_second === true, second);
  check('a month that is not over has no invoice', (await hi('draft', { account_id: A, month: first(today), rides: ['b8'] })).status === 400);
  check('the database refuses a booking on two invoices', /hotel_invoice_line_live_uq/.test(await refusedBy(`INSERT INTO hotel_invoice_line (invoice_id, platform, external_id, ride_at, ride_day, gross) VALUES ($1, 'hotel', 'b1', now(), $2, 1)`, [D, M])));
}
console.log('\n3. its number');
{
  const no1 = await step(D, 'number'); check('no number before somebody says who it is from', no1.status === 409 && no1.body.set === 'seller', no1);
  await hi('setting', { what: 'seller', fleet_id: 'ecosine', legal_name: 'Test Company LLC', address: 'Test Road 2', pay_to: 'made up', effective_from: M });
  const no2 = await step(D, 'number'); check('…nor before somebody says what VAT the bookings carry: there is no starting value', no2.status === 409 && no2.body.set === 'vat', no2);
  check('0% needs a reason', (await hi('setting', { what: 'vat', pct: '0', effective_from: M })).status === 400); await hi('setting', { what: 'vat', pct: '5', why: 'made up', effective_from: M });
  const no3 = await step(D, 'number'); check('VAT needs our own TRN', no3.status === 409 && no3.body.set === 'seller', no3); await hi('setting', { what: 'seller', fleet_id: 'ecosine', legal_name: 'Test Company LLC', trn: '100000000000001', address: 'Test Road 2', pay_to: 'made up', effective_from: M });
  check('it is not dated in the future', (await step(D, 'number', { invoice_day: plus(today, 1) })).status === 400); check('…nor before its last booking', (await step(D, 'number', { invoice_day: M })).status === 400);
  const day1 = plus(E, 1) <= today ? plus(E, 1) : today; const n = await step(D, 'number', { invoice_day: day1 });
  check('it gets the first number, its VAT and its due date', n.status === 200 && n.body.no === 'ECO-0001' && close(n.body.vat, 8.76) && close(n.body.net + n.body.vat, 183.89) && n.body.due_on === plus(day1, 30), n);
  const i = await one(D); check('the lines add up to it, and it keeps who it is from and to', close(i.lines.reduce((a, l) => a + l.vat, 0), 8.76) && close(i.lines.reduce((a, l) => a + l.net, 0), i.net) && i.seller.trn === '100000000000001' && i.buyer.trn === '100000000000003' && i.state === 'to_send', i);
  const b = await book(); check('the balance has not moved, and stands on the invoice now', same(b) && close(b.split.invoiced.amount, 183.89) && close(b.owed.hotels, 307.39), b.split);
  check('nothing on a numbered invoice can be changed', /never edited/.test(await refusedBy(`UPDATE hotel_invoice SET gross = 1, net = 1, vat = 0 WHERE id = $1`, [D])) && /never deleted|ever deleted/.test(await refusedBy(`DELETE FROM hotel_invoice WHERE id = $1`, [D])));
  check('a line of it cannot either', /never edited/.test(await refusedBy(`UPDATE hotel_invoice_line SET gross = 1, net = 1, vat = 0 WHERE invoice_id = $1`, [D])));
  check('…and no booking is written into it afterwards', /no booking is added/.test(await refusedBy(`INSERT INTO hotel_invoice_line (invoice_id, platform, external_id, ride_at, ride_day, gross) VALUES ($1, 'hotel', 'b8', now(), $2, 12)`, [D, M])));
  const d2 = await hi('draft', { account_id: A, month: M, rides: ['b8'], second_ok: true });
  check('a number cannot be skipped', /without a gap/.test(await refusedBy(`UPDATE hotel_invoice SET number = 3, invoice_day = $2, seller = '{}', buyer = '{}', vat_pct = 0, bookings = 1, net = 12, vat = 0, gross = 12, numbered_by = 'x' WHERE id = $1`, [d2.body.id, today])));
  if (day1 > plus(E, 0)) check('the next one is not dated before it', day1 === today || (await step(d2.body.id, 'number', { invoice_day: E })).status === 400);
  await step(d2.body.id, 'drop', { why: 'made up' }); const b2 = await book(); check('a dropped draft frees its bookings and takes no number', same(b2) && b2.split.draft.amount === 0 && b2.invoices.find((x) => x.id === d2.body.id).state === 'dropped', b2.split);
  await hi('setting', { what: 'vat', pct: '7', why: 'made up', effective_from: M }); await hi('account', { id: A, legal_name: 'Another Name LLC', days_to_pay: 5 }); const i2 = await one(D);
  check('a later rate and a later name do not move it', close(i2.vat, 8.76) && i2.buyer.legal_name === 'Test Hotel One LLC' && i2.due_on === plus(day1, 30), i2);
}
console.log('\n4. sent, changed afterwards, and paid');
{
  const s = await step(D, 'sent', { sent_how: 'by email' }); check('a person says he sent it', s.status === 200 && (await one(D)).state === 'sent', s); check('…once', (await step(D, 'sent')).status === 409);
  await q(`UPDATE trip SET price = 40.55 WHERE external_id = 'b2'`); await q(`UPDATE trip SET payment_type = 'cash' WHERE external_id = 'b3'`); const b = await book(); const i = b.invoices.find((x) => x.id === D);
  check('a booking that changed is named, with both figures', i.changed.length === 2 && close(i.changed.find((c) => c.ride === 'b2').now, 40.55) && close(i.changed.find((c) => c.ride === 'b2').was, 50.55) && /no longer charged/.test(i.changed.find((c) => c.ride === 'b3').why), i.changed);
  check('…the invoice does not move, the balance does, and it is still the receivables\u2019 own', close(i.gross, 183.89) && close(i.left, 183.89) && close(i.owed_now, 140.56) && same(b) && close(b.owed.hotels, (await receivables(q, {})).groups.find((g) => g.key === 'on_account').balance), [i.left, i.owed_now, b.owed]);
  const P = { settlement_class: 'on_account', paid_on: today, invoice_id: D, reference: 'TT-1' };
  const off = await send('/api/money/hotel-payment', { ...P, amount: 100 }); check('a payment that is not the sum of its bookings is refused', off.status === 422 && close(off.body.total, 183.89), off);
  check('a payment before the invoice is refused', (await send('/api/money/hotel-payment', { ...P, amount: 183.89, paid_on: M })).status === 422);
  check('a draft is not paid', (await send('/api/money/hotel-payment', { ...P, invoice_id: 2, amount: 12 })).status === 422);
  const dry = await send('/api/money/hotel-payment', { ...P, dry_run: true }); check('the check names the invoice and its whole amount', close(dry.body.total, 183.89) && dry.body.invoice.no === 'ECO-0001' && /paid in full/.test(dry.body.sentence), dry);
  check('…and that our records say another sum is owed for them', /AED 140\.56 is owed for those bookings today, not AED 183\.89/.test(dry.body.sentence), dry.body.sentence);
  const byDay = await send('/api/money/hotel-payment', { settlement_class: 'on_account', covers_from: plus(M, 2), covers_to: plus(M, 2), paid_on: today, amount: 40.55 }); check('a booking on an invoice at another price is not paid by its dates', byDay.status === 422 && /b2 is on ECO-0001 for AED 50\.55, and its price is AED 40\.55 now/.test(JSON.stringify(byDay.body.refused)), byDay);
  const part = await send('/api/money/hotel-payment', { ...P, amount: 150.56, leave_out: ['b3'] }); const i2 = (await book()).invoices.find((x) => x.id === D);
  check('the hotel leaves one out: part paid, and the rest is named', part.status === 200 && i2.state === 'part_paid' && close(i2.settled, 150.56) && close(i2.left, 33.33), i2);
  const rec = await get('/api/settlement/receivables'); check('…on the one list of payments', rec.received.list.some((x) => close(x.amount, 150.56) && x.bookings === 2), rec.received); check('the balance still agrees', same(await book()));
  const early = await step(D, 'credit', { why: 'made up', noted_on: plus(today, -1) }); check('a credit note is not dated before what the hotel paid on it', early.status === 400 && (await one(D)).state === 'part_paid', early);
  const ch = await step(D, 'credit', { why: 'the hotel did not take it' }); const i3 = await one(D); check('a credit note takes back what is not paid, and nothing that is', ch.status === 200 && ch.body.no === 'ECO-CN-0001' && close(ch.body.gross, 33.33) && i3.state === 'part_credited' && close(i3.settled, 150.56) && i3.left === 0 && close(i3.gross, 183.89), [ch, i3.state]);
  const h = (await book()).hotels.find((x) => x.account_id === A); check('the hotel\u2019s row adds up: invoiced less credit notes less paid is what is left', close(h.invoiced - h.credit - h.settled, h.left), h);
}
console.log('\n5. cancelled, and made again');
{
  const d = await hi('draft', { account_id: A, month: M, rides: ['b7', 'b8'], second_ok: true }); await step(d.body.id, 'number'); const c = await step(d.body.id, 'credit', { why: 'wrong hotel' }); const b = await book(); const i = b.invoices.find((x) => x.id === d.body.id);
  check('a whole invoice is cancelled, keeps its number, and its bookings are free', c.status === 200 && i.state === 'cancelled' && i.no === 'ECO-0002' && same(b) && b.split.invoiced.amount === 0, [i.state, b.split]);
  check('a cancelled invoice is not paid', (await send('/api/money/hotel-payment', { settlement_class: 'on_account', paid_on: today, invoice_id: d.body.id, amount: 53.5 })).status === 422);
  const d2 = await hi('draft', { account_id: A, month: M, rides: ['b7'], second_ok: true }); const n = await step(d2.body.id, 'number'); check('…and the next number follows', n.body.no === 'ECO-0003', n);
  await send('/api/money/hotel-payment', { settlement_class: 'on_account', covers_from: plus(M, 7), covers_to: plus(M, 7), paid_on: today, amount: 41.5 }); check('a payment recorded by its dates pays an invoice too', (await one(d2.body.id)).state === 'paid');
  const x = await fetch(`${base}/api/export/hotel-invoice.xlsx?id=${D}`); const wb = readWorkbook(Buffer.from(await x.arrayBuffer())); const text = JSON.stringify([...(wb.sheets || wb)].map((s) => s.rows || s)); check('the Excel file is the invoice: its number, both TRNs and its total', x.status === 200 && /ECO-0001/.test(text) && /100000000000001/.test(text) && /100000000000003/.test(text) && /183\.89/.test(text), text.slice(0, 400));
}
console.log('\n5b. one payment is on one invoice');
{
  /* b8 was on ECO-0002, which was cancelled whole; the hotel pays for it on the next one. */
  const d = await hi('draft', { account_id: A, month: M, rides: ['b8'], second_ok: true }); const n = await step(d.body.id, 'number'); const paid = await send('/api/money/hotel-payment', { settlement_class: 'on_account', paid_on: today, invoice_id: d.body.id, amount: 12 }); const b = await book();
  const was = b.invoices.find((x) => x.no === 'ECO-0002'); check('the cancelled one stays cancelled, with nothing paid on it', paid.status === 200 && was.state === 'cancelled' && was.settled === 0 && was.payments.length === 0, [n.body.no, was.state, was.settled, was.payments]);
  const h = b.hotels.find((x) => x.account_id === A); const all = (await q(`SELECT sum(b.amount)::float AS a FROM hotel_payment_booking b WHERE b.external_id IN (SELECT external_id FROM hotel_invoice_line)`))[0].a;
  check('the hotel\u2019s row says it paid what it paid, and still adds up', close(h.settled, all) && close(h.invoiced - h.credit - h.settled, h.left), [h, all]);
}
console.log('\n5c. the VAT of every booking, and bookings with no price');
{
  const w2 = await company(); const go = async (p, b) => { const r = await fetch(`${w2.base}/api/hotel-invoices/${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...b }) }); return { status: r.status, body: await r.json() }; };
  const add = (id, d, price) => w2.q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, requested_at, ended_at, status, price, payment_type, currency, raw) VALUES ('hotel', 'ecosine', $1, 'H-1', 'Test Driver', $2, $2, 'completed', $3, 'room-charge', 'AED', '{}')`, [id, at(d), price]);
  await add('n1', M, null); const b = await w2.get('/api/hotel-invoices'); check('with no price on any booking nobody says that nothing is owed', /Nobody can say what hotels owe: 1 booking has no price/.test(owedLine(b)) && (await w2.get('/api/settlement/receivables')).total === null, owedLine(b));
  await add('v1', M, 100); await add('v2', plus(M, 10), 100); await add('v3', plus(M, 20), 100); const a = (await go('account', { fleet_id: 'ecosine', name: 'Test Hotel' })).body.id; await go('setting', { what: 'seller', fleet_id: 'ecosine', legal_name: 'Test LLC', trn: '100000000000001', effective_from: M });
  for (const [pct, d] of [['5', M], ['0', plus(M, 9)], ['5', plus(M, 15)]]) await go('setting', { what: 'vat', pct, why: 'made up', effective_from: d });
  const d = await go('draft', { account_id: a, month: M, rides: ['v1', 'v2', 'v3'] }); const n = await go('step', { id: d.body.id, step: 'number' }); check('5%, then 0% for a week, then 5% again: not one invoice', n.status === 409 && why(n).includes(`changed on ${plus(M, 9)}`), n); await go('step', { id: d.body.id, step: 'drop', why: 'made up' });
  const two = await go('draft', { account_id: a, month: M, rides: ['v2'] }); const z = await go('step', { id: two.body.id, step: 'number' }); check('…and the week of 0% carries none', z.status === 200 && z.body.vat === 0, z); await w2.stop();
}
console.log('\n6. another day, and a closed month');
{
  const b = await book(E); const r = await get('/api/settlement/receivables'); check('what was owed on the last day of the month: later payments are not taken off it', close(b.owed.hotels, 100.01 + 40.55 + 70 + 41.5 + 12) && same(b) && b.invoices.every((i) => i.state !== 'paid') && !close(r.groups.find((g) => g.key === 'on_account').balance, b.owed.hotels), [b.owed, b.split]);
  await w.settle(); const shut = await closeMonth(w.post, get, M); const a = await hi('account', { fleet_id: 'egari', name: 'Test Hotel Two' }); await hi('setting', { what: 'seller', fleet_id: 'egari', legal_name: 'Test Other LLC', trn: '100000000000009', effective_from: M }); const d = await hi('draft', { account_id: a.body.id, month: M, rides: ['b4'] });
  const n = await step(d.body.id, 'number', { invoice_day: E }); check('an invoice cannot be dated in a closed month', shut.status === 200 && n.status === 409 && /is closed/.test(why(n)), [shut.body, n]);
  const ok = await step(d.body.id, 'number'); check('each fleet has its own numbers', ok.body.no === 'EGA-0001', ok);
}
done();
