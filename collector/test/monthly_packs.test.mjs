/* THE MONTHLY PACKS: every sheet's total equals its page.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10 ("monthly packs for the accountant and tax
   adviser"); api/monthly_pack.js, accountant_file.js, month_close.js. On a
   made-up company with a bit of everything in one month: two cars of ours, a
   leased one, one with a loan, a sale, garage work the company pays and some it
   does not, bills with and without VAT, one for a year, one undone, hotel rides,
   an invoice, a payment and a credit note, a bank statement half matched.

   Each total is added up here from the ROWS of the sheet in the file that was
   downloaded, and set beside the answer of the page it comes from: never beside
   what the file says about itself.

   THE PROOF BY REVERTING. Taken out one at a time (2026-12-26), what failed:
     monthly_pack.js, read('Charging')              → the costs do not add up
     monthly_pack.js, GARAGE_OWN filter → true      → the garage's part
     monthly_pack.js, c.line <> 'driver_pay'        → pay is on the sheet twice
     monthly_pack.js, `!used.has(r.id)` → false     → a typed Salik total that a statement replaced
     monthly_pack.js, read('Card machine fees')     → the fees the bank kept
     monthly_pack.js, late_for in vatRows           → the VAT of a closed month
     monthly_pack.js, the VAT nobody said as 0      → a nought where it is not known
     accountant_file.js, NOTHING for an empty sheet → a line of noughts
     accountant_file.js, a bank with no statement   → noughts for money in and out
     month_close.js, `hotels` not kept at the close → the hotels of a closed month
     month_close.js, 'car_sales' out of the check   → a month closed over a sale that waits
   And from the review (2026-12-27):
     accountant_file.js, always "at the end of"     → a month that is not over says what is owed today
     monthly_pack.js carRows, the month's last day  → what a car is worth today
     monthly_pack.js, the VAT note always a figure  → no hotel invoice in the month
     monthly_pack.js, the sale before its bills     → the car sold is not its page's, and the total of 6
     accountant_file.js, no row for the other bills → "the other bill has a row of its own" */
import { company, counter, today, plus, first, M, E, at, close, why } from './company_money_world.mjs';
import { closeMonth } from './close_month.mjs';
import { T } from '../api/public/terms.js';
import { readWorkbook } from '../src/salary/xlsx.js';

const { check, done } = counter();
const w = await company(); const { q, get, save, file, base } = w; const NP = { no_proof_why: 'made up' }; const r2 = (n) => Math.round(n * 100) / 100;
const send = async (path, body, by = 'ahsan') => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, entered_by: by, dry_run: false, ...NP, ...body }) }); return { status: r.status, body: await r.json() }; };
const ok = async (p, name) => { const r = await p; if (r.status !== 200) check(name, false, r); return r; };
const download = async (who = '', m = M) => { const r = await fetch(`${base}/api/export/accountant.xlsx?month=${m}${who ? `&for=${who}` : ''}&_=${Math.random()}`); const wb = r.status === 200 ? readWorkbook(Buffer.from(await r.arrayBuffer())) : null;
  const rows = (n) => wb.sheets.find((s) => s.name === n)?.rows || null;
  /* A table of a sheet: its header row found by the first label, its rows until the total. */
  const table = (n, head) => { const all = rows(n); const h = all.findIndex((x) => x[0] === head); const end = all.findIndex((x, i) => i > h && (x[0] === 'Total' || x[1] === `In ${name}, counted` || x[0] === `Dated in ${name}`)); const cols = all[h]; const list = all.slice(h + 1, end); const at_ = (c) => cols.indexOf(c); return { cols, list, total: all[end], sum: (c, f = () => true) => r2(list.filter(f).reduce((a, r) => a + (Number(r[at_(c)]) || 0), 0)), of: (r, c) => r[at_(c)], says: (c) => all[end][at_(c)] }; };
  return { status: r.status, name: r.headers.get('content-disposition'), wb, rows, table, text: wb ? JSON.stringify(wb.sheets.map((s) => s.rows)) : '' }; };
const month = () => get(`/api/finance/income-statement?from=${M}&to=${E}`); const packs = (m = M) => get(`/api/costs/month/packs?month=${m}`);
let name = '';

/* ── the made-up month ── */
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10003','ecosine','Make','Model',2023,'MADEUPVIN3'), ('T10004','egari','Make','Model',2023,'MADEUPVIN4')`);
await w.settle();
const Y0 = `${Number(M.slice(0, 4)) - 1}${M.slice(4)}`; const hold = (plate, held_as, more = {}) => ok(send('/api/cars/holding', { plate, held_as, from_day: Y0, ...more }), `${plate} is held`);
await hold('T10001', 'owned', { price: '100000', life_years: '5', resale: '30000' }); await hold('T10002', 'leased', { owner: 'Test Leasing' }); await hold('T10003', 'financed', { price: '80000', life_years: '4', resale: '20000' }); await hold('T10004', 'investor', { owner: 'Test Investor' });
for (const h of await q(`SELECT id FROM car_holding WHERE needs_second AND approved_by IS NULL`)) await ok(send('/api/cars/approve', { id: Number(h.id) }, 'haseeb'), 'approved');
await ok(send('/api/cars/contract', { plate: 'T10002', kind: 'lease', supplier: { name: 'Test Leasing' }, number: 'L-1', first_due: M, count: '12', monthly: '2500', total: '30000' }), 'the lease');
await ok(send('/api/cars/contract', { plate: 'T10003', kind: 'loan', supplier: { name: 'Test Bank' }, number: 'B-1', first_due: M, count: '10', monthly: '3000', total: '30000', borrowed: '28000' }), 'the loan');
const bill = (o) => ok(save('entry', { category: 'office_software', belongs_to: 'office', bill_date: M, service_from: M, service_to: E, net: '200', vat: '10', supplier: { name: 'Sample Software', kind: 'software' }, description: 'Paid for Test Driver One', ...NP, ...o }), `bill ${o.invoice_number}`);
const approve = async (r) => { if (r.body.needs_second) await save('approve', { id: r.body.id, answer: 'approve' }, 'haseeb'); return r; };
await bill({ invoice_number: 'A-1' }); await approve(await bill({ invoice_number: 'A-2', category: 'office_licences', net: '1200', vat: '60', service_to: plus(M, 364), supplier: { name: 'Sample Authority', kind: 'government', trn: '100000000000009' } }));
await approve(await bill({ invoice_number: 'LP-1', category: 'car_lease', belongs_to: 'car', plate: 'T10002', net: '2380.95', vat: '119.05', supplier: { name: 'Test Leasing', kind: 'lease' } }));
const gone = await approve(await bill({ invoice_number: 'A-3', net: '300', vat: '15' })); await approve(await save('reverse', { id: gone.body.id, why: 'typed twice' }));
const waits = await bill({ invoice_number: 'A-4', net: '9000', vat: '450' }); check('(one bill waits for a second person)', waits.body.needs_second === true, waits);
/* The garage: a repair of ours, and one the insurer pays with an excess. */
const [g] = await q(`INSERT INTO garage (name, kind, created_by) VALUES ('Test Garage LLC', 'other', 'ahsan') RETURNING id`);
const visit = async (plate, d, more, lines) => { const [v] = await q(`INSERT INTO garage_visit (plate, kind, work_type, state, in_at, back_at, opened_by, garage_id, who_pays, fault) VALUES ($1,$2,'mechanical','closed',$3,$3,'ahsan',$4,$5,$6) RETURNING id`, [plate, more.kind || 'maintenance', at(plus(M, d)), g.id, more.who || 'company', more.fault || null]); const [i] = await q(`INSERT INTO garage_invoice (visit_id, garage_id, number, invoice_date, added_by) VALUES ($1,$2,$3,$4,'ahsan') RETURNING id`, [v.id, g.id, `G-${d}`, plus(M, d)]); for (const [t, p, l, x] of lines) await q(`INSERT INTO garage_line (visit_id, invoice_id, work_type, parts, labour, vat, added_by) VALUES ($1,$2,$3,$4,$5,$6,'ahsan')`, [v.id, i.id, t, p, l, x]); };
await visit('T10001', 4, {}, [['mechanical', 300, 100, 20], ['tyres', 800, 0, 40]]); await visit('T10003', 6, { kind: 'accident', who: 'insurer', fault: 'not_at_fault' }, [['mechanical', 9000, 0, 450], ['excess', 1500, 0, 0]]);
/* A car is sold, with a bill for selling it. */
const SOLD = plus(M, 19); const sale = await ok(send('/api/cars/end', { plate: 'T10001', kind: 'sold', on_day: SOLD, price: '70000', to_whom: 'Test Buyer Nine' }), 'the sale');
{
  const c = (await get(`/api/costs/month?month=${M}`)).checks.find((x) => x.key === 'cars'); check('a sale that waits for a second person keeps the month open, and cannot be left', c.state === 'open' && c.may_leave === false && /T10001 was sold for waits for a second person/.test(c.says), c);
}
await ok(send('/api/cars/approve', { end_id: sale.body.id }, 'haseeb'), 'the sale is approved'); await bill({ invoice_number: 'S-1', category: 'car_sale_cost', belongs_to: 'car', plate: 'T10001', bill_date: SOLD, service_from: SOLD, service_to: SOLD, net: '500', vat: '25', supplier: { name: 'Sample Auctions', kind: 'other' } });
/* Hotels: rides billed after the ride, an invoice of last month, a payment. */
const ride = (id, d, price, { how = 'room-charge', hotel = null } = {}) => q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, partner_name, pickup_addr, dropoff_addr, raw)
   VALUES ('hotel','ecosine',$1,'H-1','Test Driver Two','T10003',$2,$2,'completed',$3,$4,'AED',$5,'Test Hotel One, Test Street','Airport','{}')`, [id, at(d), price, how, hotel]);
await ride('b1', M, 100.01, { hotel: 'Test Hotel One' }); await ride('b2', plus(M, 2), 50.55, { hotel: 'Test Hotel One' }); await ride('b3', plus(M, 3), 33.33); await ride('b4', plus(M, 4), 20, { how: 'posted-for-salary' }); await ride('b5', plus(M, 5), null); await ride('b6', plus(M, 6), 41.5, { hotel: 'Test Hotel Two' });
const hi = (p, b) => send(`/api/hotel-invoices/${p}`, b); const A = (await hi('account', { fleet_id: 'ecosine', name: 'Test Hotel One', legal_name: 'Test Hotel One LLC', trn: '100000000000003', address: 'Test Road 1', days_to_pay: 30 })).body.id;
await hi('setting', { what: 'seller', fleet_id: 'ecosine', legal_name: 'Test Company LLC', trn: '100000000000001', address: 'Test Road 2', pay_to: 'made up', effective_from: M }); await hi('setting', { what: 'vat', pct: '5', why: 'made up', effective_from: M });
const inv = async (rides, day) => { const d = await ok(hi('draft', { account_id: A, month: M, rides, second_ok: true }), 'a draft'); await ok(hi('step', { id: d.body.id, step: 'number', invoice_day: day }), 'its number'); return d.body.id; };
/* The month is over, so its own invoices are dated after it; two are put on its
   last day here, as an invoice of the month before would be. */
const asIf = async (id, day) => { await q(`ALTER TABLE hotel_invoice DISABLE TRIGGER USER`); await q(`UPDATE hotel_invoice SET invoice_day = $2, drafted_at = $3 WHERE id = $1`, [id, day, at(day)]); await q(`ALTER TABLE hotel_invoice ENABLE TRIGGER USER`); };
const i1 = await inv(['b1', 'b2'], today); await asIf(i1, plus(M, 6)); const i2 = await inv(['b3'], today); await asIf(i2, plus(M, 7));
await ok(hi('step', { id: i2, step: 'credit', why: 'made up' }), 'the credit note'); await q(`ALTER TABLE hotel_credit_note DISABLE TRIGGER USER`); await q(`UPDATE hotel_credit_note SET noted_on = $1`, [plus(M, 9)]); await q(`ALTER TABLE hotel_credit_note ENABLE TRIGGER USER`);
/* The bank: three lines, one matched to nothing. */
const ym = (d) => d.replaceAll('-', '').slice(2); const mt = (lines) => Buffer.from(`:20:T\n:25:AE000000000000000001234\n:60F:C${ym(plus(M, -1))}AED100,00\n${lines.map(([d, a, t], n) => `:61:${ym(d)}${a > 0 ? 'C' : 'D'}${Math.abs(a).toFixed(2).replace('.', ',')}NTRFR${n}\n:86:${t}`).join('\n')}\n:62F:C${ym(lines.at(-1)[0])}AED${(100 + lines.reduce((x, l) => x + l[1], 0)).toFixed(2).replace('.', ',')}\n`, 'utf8');
const acc = (await save('bank/account', { name: 'Main account', bank: 'Sample Bank', number: 'AE00 0000 0000 0000 0001 234', starts_on: M })).body.id;
await ok(file('bank/statement', mt([[plus(M, 2), 500, 'UBER BV'], [plus(M, 9), -40, 'TT TEST DRIVER ONE'], [E, 25.5, 'DEP']]), { name: 'm.sta', account_id: acc, dry_run: false }), 'the bank statement');

const same = async (f, label) => { if (f.status !== 200) check(`${label}the file is there`, false, f);
  const st = await month(); const all = [...st.cost_of_revenue.lines, ...st.operating_costs.lines]; const val = (k) => all.find((l) => l.key === k)?.value ?? 0; const parts = all.flatMap((l) => l.parts || []); const part = (t) => r2(parts.filter(t).reduce((a, p) => a + p.value, 0));
  const C = f.table('Costs', 'Cost'); const inM = `In ${name}`; const G = f.table('Garage work', 'Garage'); const K = f.table('Cars', 'Car'); const profit = await get(`/api/cars/profit?from=${M}&to=${E}`); const S = f.table('Cars sold', 'Car'); const sales = await get(`/api/cars/sales?from=${M}&to=${E}`);
  check(`${label}the costs and the garage\u2019s work and the cars\u2019 lost value are every cost of the statement`, close(r2(C.sum(inM) + G.sum('The company\u2019s part') + K.sum(`Value lost in ${name}`) - S.sum('Price less worth')), r2(-(st.cost_of_revenue.total + st.operating_costs.total))), [C.sum(inM), G.sum('The company\u2019s part'), K.sum(`Value lost in ${name}`), S.sum('Price less worth'), st.cost_of_revenue.total, st.operating_costs.total]);
  check(`${label}line by line: charging, Salik, pay and fees are on the Costs sheet`, ['Charging cost', 'Salik, one total', 'Driver pay, one total'].every((t) => C.list.some((r) => C.of(r, 'Type') === t)) && close(C.sum(inM, (r) => C.of(r, 'Type') === 'Charging cost'), -val('charging')) && close(C.sum(inM, (r) => /^Salik/.test(C.of(r, 'Type'))), -val('salik_paid')) && close(C.sum(inM, (r) => C.of(r, 'Type') === 'Driver pay, one total'), -val('driver_pay')), C.list.map((r) => [C.of(r, 'Type'), C.of(r, inM)]));
  check(`${label}the garage\u2019s part is the statement\u2019s, and what the insurer pays is not in it`, close(G.sum('The company\u2019s part'), -part((p) => p.source === 'garage')) && close(G.sum('The company\u2019s part'), 2760) && close(G.sum('With VAT'), 12210), [G.sum('The company\u2019s part'), G.sum('With VAT'), part((p) => p.source === 'garage')]);
  check(`${label}the cars\u2019 lost value is Profit per car\u2019s own column`, close(K.sum(`Value lost in ${name}`), -profit.columns.find((c) => c.key === 'depreciation').company) && K.sum(`Value lost in ${name}`) > 1000, [K.sum(`Value lost in ${name}`), profit.columns.find((c) => c.key === 'depreciation')]);
  check(`${label}the car sold is Cars sold\u2019s own, after the bill it took, as the page says it`, close(S.of(S.list[0], 'Gain or loss'), sales.sales[0].gain) && close(S.of(S.list[0], 'Cost of selling'), 525) && close(S.says('Gain or loss'), sales.line.value) && close(S.says('Gain or loss'), S.sum('Gain or loss')), [S.sum('Gain or loss'), sales.sales, sales.line]);
  for (const [t, c] of [[C, inM], [G, 'The company\u2019s part'], [G, 'VAT'], [K, `Value lost in ${name}`], [K, 'Loan payments due'], [S, 'Gain or loss']]) check(`${label}the total under "${c}" is the sum of its rows`, close(t.says(c), t.sum(c)), [t.says(c), t.sum(c)]);
  return { st, C, G, K, S };
};

console.log('\n1. every sheet against its page, while the month is open');
let before;
{
  name = (await get(`/api/costs/month?month=${M}`)).month_name; const f = await download(); check('the file is there, and is called not closed', f.status === 200 && /accountant-\d{4}-\d\d-not-closed\.xlsx/.test(f.name), f.name); const { K } = await same(f, '');
  const I = f.rows('Income Statement'); const st = await month(); check('the statement is the page\u2019s, line by line', close(I.find((r) => r[0] === 'Net Revenue')[1], st.net_revenue) && close(I.find((r) => r[0] === T.CAR_COSTS)[1], st.operating_costs.lines.find((l) => l.key === 'vehicle').value) && I.some((r) => r[0] === 'Gain or loss on cars sold'), I.map((r) => r.slice(0, 2)));
  const s = await get('/api/costs/suppliers'); const U = f.table('Suppliers', 'Supplier'); check('what is owed to suppliers is the Suppliers page\u2019s', close(U.sum('Owed'), s.owed) && close(U.says('Owed'), s.owed) && s.owed > 1000, [U.sum('Owed'), s.owed]);
  const r = await get('/api/settlement/receivables'); const H = f.table('Hotels', 'Who owes it'); check('what the hotels owe is Hotels owed\u2019s, to the fils', close(H.sum('Owed'), r.total) && close(H.says('Owed'), r.total) && close(r.total, 245.39), [H.list, r.total]);
  check('what comes off salaries is one line and names nobody', H.list.some((x) => x[0] === 'Employees, from their salaries' && close(H.of(x, 'Owed'), 20)) && !/Test Driver Two/.test(f.text), H.list);
  const hb = await get('/api/hotel-invoices'); const V = f.table('Hotel invoices', 'Number'); const mine = hb.invoices.filter((i) => i.no && i.invoice_day >= M && i.invoice_day <= E); check('the invoices of the month are the Hotel invoices page\u2019s', V.list.length === 2 && close(V.sum('With VAT', (x) => V.of(x, 'Date') >= M), r2(mine.reduce((a, i) => a + i.gross, 0))) && close(V.says('With VAT'), 183.89) && V.list.some((x) => V.of(x, 'Credit note') === 'ECO-CN-0001'), [V.list, mine.map((i) => [i.no, i.gross])]);
  const b = (await get(`/api/costs/month?month=${M}`)).checks.find((c) => c.key === 'bank'); const B = f.table('Bank', 'Account'); check('the bank\u2019s lines and what has no match are the Bank match\u2019s', B.sum('Lines') === 3 && B.sum('With no match') === 3 && /3 of 3 lines/.test(b.says) && close(B.sum('Money in'), 525.5) && close(B.sum('Money out'), 40), [B.list, b.says]);
  const lease = K.list.find((x) => x[0] === 'T10002'); const loan = K.list.find((x) => x[0] === 'T10003'); check('a lease payment and a loan payment due in the month are beside the car, with what is still to come', close(K.of(lease, 'Lease payments due'), 2500) && close(K.of(lease, 'Lease still to come'), 27500) && close(K.of(loan, 'Loan payments due'), 3000) && close(K.of(loan, 'Loan still to come'), 27000) && !K.of(lease, 'Price') && /not ours/.test(K.of(lease, 'What is not known')), [lease, loan]);
  const sold = K.list.find((x) => x[0] === 'T10001'); check('the car that was sold says the day it left, and is worth nothing to us after it', K.of(sold, 'Left us on') === SOLD && K.of(sold, `Worth on ${E}`) === 0, sold);
  before = f;
}

console.log('\n2. what is not complete comes first');
{
  const top = before.rows('Read this first'); const at_ = (t) => top.findIndex((r) => r[0] === t); const list = top.slice(at_('What is not complete') + 1, top.findIndex((r, i) => i > at_('What is not complete') && r[0] == null)); check('the first sheet says it before any figure', before.wb.sheets[0].name === 'Read this first' && at_('What is not complete') > 0 && at_('What is not complete') < at_('EBITDA'), top.map((r) => r[0]));
  const says = list.map((r) => `${r[0]}: ${r[1]}`).join('\n'); const p = await packs();
  check('\u2026the month that is open, the profit that is not measured, the checks, the rides on no invoice and the ride with no price', /The month: .*is not closed/.test(says) && /Operating Profit: Not measured/.test(says) && /Bank matched to the last line/.test(says) && /Hotel rides on no invoice: 2 bookings, AED 74\.83/.test(says) && /Hotel rides with no price: 1 booking/.test(says) && /Office cash counted/.test(says), says);
  check('Month close says the same things, in the same order', p.open.length > 5 && JSON.stringify(p.open.map((o) => o.what)) === JSON.stringify(list.map((r) => r[0])), p.open.map((o) => o.what));
  check('driver pay is one total', close(top.find((r) => r[0] === 'Driver pay, in total')[1], 200) && p.driver_pay.value === -200, top.find((r) => r[0] === 'Driver pay, in total')); const C = before.table('Costs', 'Cost'); check('\u2026and one line on the Costs sheet', C.list.filter((r) => /pay|payroll/i.test(C.of(r, 'Type'))).length === 1, C.list.map((r) => C.of(r, 'Type')));
  check('nothing a person typed about a cost, no buyer and no words of a bank line are in it', !/Paid for|Test Buyer|TT TEST|Test Driver/i.test(before.text), before.text.match(/.{30}(Paid for|Test Buyer|TT TEST|Test Driver).{20}/i)?.[0]);
  const D = before.rows('Does it add up'); const line = (n) => D.find((r) => r[0] === n); check('each sheet has its total, its page\u2019s total and the difference', ['Costs', 'Garage work', 'Hotels', 'Cars', 'Cars sold'].every((n) => typeof line(n)[2] === 'number' && close(line(n)[2], line(n)[3]) && close(line(n)[4] || 0, 0)), D);
  check('Month close has the same totals', p.apart.length === 0 && p.sheets.filter((s) => !s.only).every((s) => (s.total == null ? line(s.name)[2] == null : close(line(s.name)[2], s.total))), p.sheets.map((s) => [s.name, s.total, s.page_total])); check('\u2026and every line of cost adds up from its sheets', p.tie.length >= 6 && p.tie.every((t) => t.apart === 0), p.tie);
}

console.log('\n3. the tax adviser\u2019s');
{
  const f = await download('tax'); check('it is the same file with one sheet more', /tax-adviser-/.test(f.name) && JSON.stringify(f.wb.sheets.map((s) => s.name).filter((n) => n !== 'VAT')) === JSON.stringify(before.wb.sheets.map((s) => s.name)) && f.rows('VAT') && !before.rows('VAT'), f.wb.sheets.map((s) => s.name));
  check('the figures in it are the accountant\u2019s', ['Income Statement', 'Costs', 'Suppliers', 'Hotels', 'Cars'].every((n) => JSON.stringify(f.rows(n)) === JSON.stringify(before.rows(n))));
  const V = f.rows('VAT'); const find = (n) => V.find((r) => r[0] === n); const tot = V.filter((r) => r[0] === 'Total');
  /* By hand: A-1 10, A-2 60 (the whole year's, once), the lease 119.05, S-1 25; A-3 and its undoing are nought. The garage's own 60. */
  check('the VAT of each bill dated in the month is in it once, a year\u2019s bill whole', close(tot[0][3], 10 + 60 + 119.05 + 25 + 60), [tot[0], V]); check('a bill that waits is not in it, and an undone one comes to nothing', close(find('Software')[3], 10), find('Software'));
  check('a kind of cost with no VAT said has no VAT, and not a nought', V.filter((r) => r[1] && r[5] && r[5] === r[4]).length > 0 && V.filter((r) => r[1] && r[5] && r[5] === r[4]).every((r) => r[3] == null && r[2] == null), V);
  check('what has no VAT said is named', close(tot[0][5], 20), tot[0]); check('\u2026and the VAT on bills of a supplier with no tax number', close(tot[0][6], 10 + 119.05 + 25 + 60), tot[0]);
  const hb = await get('/api/hotel-invoices'); const mine = hb.invoices.filter((i) => i.no && i.invoice_day <= E); const vat = r2(mine.reduce((a, i) => a + i.vat, 0) - mine.filter((i) => i.credited).reduce((a, i) => a + i.credit_vat, 0)); check('the VAT on hotel invoices, less the credit note, is the invoices\u2019 own', close(tot[1][3], vat) && vat > 0, [tot[1], vat]);
  const t = JSON.stringify(V); check('it says that it is no return and that the electronic invoicing rule is not covered', /not a VAT return/.test(t) && /electronic invoicing rule of 2027 is not covered/.test(t) && /Corporate tax/.test(t));
  /* The month before: no bill, no garage work, no statement of the bank. */
  const P0 = first(plus(M, -1)); const e = await download('tax', P0); const none = (n, r = e.rows(n)) => r.some((x) => /^Nothing is recorded for the month|^None is dated/.test(x[0])) && !r.some((x) => x.slice(1).some((v) => v === 0)); check('a sheet with nothing on it says so, and has no line of noughts', ['Garage work', 'Hotel invoices', 'VAT'].every((n) => none(n)), ['Garage work', 'Hotel invoices', 'VAT'].map((n) => e.rows(n)));
  check('no third reader', (await download('bank')).status === 400);
  /* The month that is not over has no end to speak of yet. */
  const NOW = first(today); const n = await download('tax', NOW); const top = [n.rows('Suppliers')[0][0], n.rows('Hotels')[0][0]]; check('a month that is not over says what is owed today, and not at its end', top.every((t) => t.includes(`on ${today}, before the month is over`)), top);
  const K = n.table('Cars', 'Car'); const car = K.list.find((r) => r[0] === 'T10003'); const span = (a, z) => Math.round((Date.parse(z) - Date.parse(a)) / 864e5) + 1; const life = span(Y0, plus(Y0, Math.round(4 * 365.25) - 1)); const gone0 = Math.round(6000000 * span(Y0, today) / life) / 100;
  check('\u2026and what a car is worth today, not on a day to come', K.cols.includes(`Worth on ${today}`) && close(K.of(car, 'Lost so far'), gone0) && close(K.of(car, `Worth on ${today}`), r2(80000 - gone0)), [K.cols, car, gone0]);
  const vs = (await packs(P0)).sheets.find((x) => x.key === 'vat'); check('with no hotel invoice in the month, that is said, and not a VAT of nought', /No hotel invoice is dated in the month/.test(vs.note) && !/AED 0\.00/.test(vs.note), vs.note);
}

console.log('\n4. a closed month keeps its file');
{
  await save('approve', { id: waits.body.id, answer: 'refuse', why: 'made up' }, 'haseeb'); const miss = await get(`/api/costs/missing?month=${M}`); for (const i of [...miss.gross, ...miss.operating]) if (i.may_set_aside && !i.overhead_id) for (const p of i.plates?.length ? i.plates : [null]) await save('set-aside', { category: i.category, month: M, fleet_id: i.fleet_id, plate: p, why: 'made up' });
  const shut = await closeMonth(w.post, get, M); check('(the month closes)', shut.status === 200, why(shut)); const f = await download(); check('its name says nothing of an open month', /accountant-\d{4}-\d\d\.xlsx/.test(f.name), f.name); const { st } = await same(f, 'closed: ');
  check('Operating Profit is on the first sheet, and it is the statement\u2019s', close(f.rows('Read this first').find((r) => r[0] === 'Operating Profit')[1], st.operating_profit.value), f.rows('Read this first'));
  /* Afterwards: the hotel system corrects a price, and a bill comes late. */
  const H0 = f.table('Hotels', 'Who owes it').sum('Owed'); await q(`UPDATE trip SET price = 999 WHERE external_id = 'b6'`); const now = await get('/api/settlement/receivables'); const f2 = await download('tax');
  check('a price corrected afterwards moves the balance of today and not the closed file', now.total > 1000 && close(f2.table('Hotels', 'Who owes it').sum('Owed'), H0) && close(H0, 245.39), [now.total, H0]); const p = await packs(); check('\u2026and Month close says what the page shows today', close(p.sheets.find((s) => s.key === 'hotels').on_page, now.total) && close(p.sheets.find((s) => s.key === 'hotels').total, H0), p.sheets.find((s) => s.key === 'hotels'));
  const v0 = f2.rows('VAT').filter((r) => r[0] === 'Total')[0][3]; await approve(await save('entry', { category: 'office_software', belongs_to: 'office', bill_date: M, service_from: M, service_to: M, net: '100', vat: '5', supplier: { name: 'Sample Software', kind: 'software' }, invoice_number: 'L-1', description: 'late', late: true, ...NP })); const f3 = await download('tax'); check('a late bill leaves the VAT list of the closed month as it was', close(f3.rows('VAT').filter((r) => r[0] === 'Total')[0][3], v0), f3.rows('VAT'));
  const next = await download('tax', first(today)); check('\u2026and is in the list of the month that counts it', close(next.rows('VAT').find((r) => r[0] === 'Software')?.[3], 5), next.rows('VAT')); check('the first sheet names the late bill', /1 bill for .*came after it closed/.test(JSON.stringify(f3.rows('Read this first'))), f3.rows('Read this first'));
}

console.log('\n5. a total that a better answer replaced is not counted, and says so');
{
  await save('month/reopen', { month: M, why: 'made up' }); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('hotel','H-1',2,'human')`); await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, period_start, period_end)
      SELECT p, 'x', 'test', $1::date, code, direction, book, 1000 * direction, 'made up', 'none', 'tester', $2::date, $1::date FROM ledger_type, (VALUES (1::bigint), (2)) v(p) WHERE code = 'salary'`, [E, M]);
  const f = await download(); const { st } = await same(f, 'one entry a driver: '); check('two salaries are one total in the file, and the monthly total typed before is not added', close(st.cost_of_revenue.lines.find((l) => l.key === 'driver_pay').value, -2000) && close(f.rows('Read this first').find((r) => r[0] === 'Driver pay, in total')[1], 2000), st.cost_of_revenue.lines.find((l) => l.key === 'driver_pay'));
  /* Two Salik accounts, a statement of one of them: the typed total counts. Then
     the company says it has one account, so that statement is the whole of it. */
  const accounts = (value) => ok(save('setting', { key: 'salik_accounts', fleet_id: 'ecosine', value, effective_from: M, why: 'made up' }), `${value} Salik accounts`); await accounts('2');
  const dmy = (d) => d.split('-').reverse().join('/'); const crossings = Buffer.from(['Transaction Date,Time,Toll Gate,Plate,Tag Number,Amount (AED)', `${dmy(M)},08:01,Gate A,T10003,70001,4.00`, `${dmy(E)},23:59,Gate B,T10003,70001,3.00`].join('\n'), 'utf8');
  await ok(file('salik', crossings, { name: 'made-up.csv', map: {}, fleet_id: 'ecosine', account: '900001', covers_from: M, covers_to: E, stated_total: '7.00', dry_run: false }), 'the Salik statement');
  const salik = (x) => x.C.list.filter((r) => /^Salik/.test(x.C.of(r, 'Type'))).map((r) => [x.C.of(r, 'Type'), x.C.of(r, `In ${name}`) || null, x.C.of(r, 'State')]);
  const two = await same(await download(), 'two Salik accounts: '); check('with one of two statements in, the typed totals count', salik(two).length === 2 && salik(two).every((r) => r[1] === 10 && r[2] === 'Counted'), salik(two)); await accounts('1');
  const one = await same(await download(), 'one Salik account: '); check('with the only one in, it counts, and the typed total says that it does not', JSON.stringify(salik(one).map((r) => r[1]).sort()) === JSON.stringify([10, 7, null].sort()) && salik(one).some((r) => r[1] == null && r[2] === 'Not counted: a statement says it') && close(one.st.cost_of_revenue.lines.find((l) => l.key === 'salik_paid').value, -17), salik(one));
  /* What the bank kept from card payments is read from its own report. */
  await q(`INSERT INTO ni_report (merchant_no, fleet_id, day_from, day_to, txns, gross, fees, vat, status) VALUES ('900000001', 'ecosine', $1, $2, 2, 300, -6, -0.3, 'ok')`, [M, E]); const [rep] = await q('SELECT max(id) AS id FROM ni_report');
  await q(`INSERT INTO ni_card_txn (merchant_no, bank_ref, report_id, report_day, txn_day, terminal_id, txn_type, amount, msf, vat) VALUES ('900000001', 'R1', $1, $2, $2, '1', 'SALE', 100, -2, -0.1), ('900000001', 'R2', $1, $2, $2, '1', 'SALE', 200, -4, -0.2)`, [rep.id, M]);
  const fees = await same(await download(), 'the bank\u2019s fees: '); { const l = fees.st.operating_costs.lines.find((x) => x.key === 'fees'); check('the bank\u2019s fee, printed with a minus, is a cost and not an income', close(l.value, -6.3) && /Card machine fees AED 6\.30/.test(l.note), l); }
  check('the card machine\u2019s fees are one row, read by the app', fees.C.list.some((r) => fees.C.of(r, 'Type') === 'Card machine fees' && close(fees.C.of(r, `In ${name}`), 6.3) && /Read by the app/.test(fees.C.of(r, 'State'))), fees.C.list.map((r) => [fees.C.of(r, 'Type'), fees.C.of(r, `In ${name}`)]));
  await ok(save('bank/account', { name: 'Second account', bank: 'Sample Bank', number: 'AE00 0000 0000 0000 0005 678', starts_on: M }), 'a second bank account'); const B = (await download()).table('Bank', 'Account'); const dry = B.list.find((r) => r[0] === 'Second account');
  check('a bank account with no statement loaded has no money in or out, and not noughts', B.of(dry, 'Loaded from') === 'No statement loaded' && B.of(dry, 'Money in') == null && B.of(dry, 'Money out') == null && close(B.says('Money in'), 525.5), dry);
}
console.log('\n6. a bill for selling a car that has no figure yet, or was not sold');
{
  /* The sale of T10003 waits for its second person; T10002 was not sold at all. */
  await ok(send('/api/cars/end', { plate: 'T10003', kind: 'sold', on_day: plus(M, 25), price: '40000', to_whom: 'Test Buyer Ten' }), 'a sale that waits'); const fee = (plate, net, n) => ok(save('entry', { category: 'car_sale_cost', belongs_to: 'car', plate, bill_date: plus(M, 25), service_from: plus(M, 25), service_to: plus(M, 25), net, vat: '0', supplier: { name: 'Test Auction', kind: 'other' }, description: 'fee', invoice_number: n, ...NP }), n); await fee('T10003', '100', 'F-3'); await fee('T10002', '40', 'F-2');
  const f = await download(); const S = f.table('Cars sold', 'Car'); const p = await get(`/api/cars/sales?from=${M}&to=${E}`); const row = (c) => S.list.find((r) => r[0] === c); const D = f.rows('Does it add up').find((r) => r[0] === 'Cars sold');
  check('the waiting sale shows its bill and no gain or loss', close(S.of(row('T10003'), 'Cost of selling'), 100) && S.of(row('T10003'), 'Gain or loss') == null, S.list); check('the other bill has a row of its own', row('Others') && close(S.of(row('Others'), 'Gain or loss'), -40) && close(S.sum('Cost of selling'), S.says('Cost of selling')), S.list);
  check('the total is the page\u2019s and the statement\u2019s all the same', close(S.says('Gain or loss'), p.line.value) && close(p.line.value, r2(p.sales.find((x) => x.plate === 'T10001').gain - 140)) && close(D[2], D[3]) && !D[4], [S.total, p.line, D]);
}
w.stop(); done();
