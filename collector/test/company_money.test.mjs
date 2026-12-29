/* Company money, on a real database engine: what is owed to suppliers and paid,
   what is expected every month, the month close with its second person and its
   kept figures, and the accountant's file (docs/MASTER-PLAN.md Stage 9;
   api/supplier_book.js, overheads.js, month_close.js, accountant_file.js).

   PROVED BY TAKING IT OUT (run 2026-12-25), each put back after:
     · a payment that waits counted as paid (PAID without its second person):
       "a payment that waits has paid nothing" fails;
     · the check on what is left of a bill: "a bill is not paid twice" fails;
     · the reversal's look at payments: "a paid bill cannot be undone" fails;
     · the expected line dropped from the statement: "it is on What is missing"
       fails, and four after it;
     · the whole-month rule: "ten days with every cost in them" fails;
     · `asked_by === by`: "the person who asked cannot close it" fails;
     · the snapshot read live: "what it said when it closed" fails;
     · withoutNames(): "no driver is named in the file" fails.
     · today's count of checks beside the answers of the closing (2026-12-28):
       "a month closed with eleven checks says eleven" fails;
     · 'partial' out of the runs that count (2026-12-29): "Yango with no run" fails.
     · `w->>'error' IS NULL` out of it: "refused the days at the end" fails.
   SECTION 7 (2026-12-28): estimateAccepted() made to answer null, and `estimate`
   left out of linesOf(), each seen failing here.
   SECTION 6 is the review of the same day. Against the files as they were,
   18 of its 21 checks fail; the three that pass are the steps between them. */
import { readWorkbook } from '../src/salary/xlsx.js';
import { withoutNames } from '../api/accountant_file.js';
import { incomeStatement } from '../api/where_money_routes.js';
import { closeMonth, readyToClose } from './close_month.mjs';
import { company, counter, close, why, today, plus, first, M, E } from './company_money_world.mjs';

const { check, done } = counter();
const w = await company();
const { get, post, save, q, statement } = w;
const NP = { no_proof_why: 'made up' };
const bill = (over = {}) => ({ category: 'office_software', belongs_to: 'office', bill_date: M, service_from: M, service_to: E, net: '200', vat: '10', supplier: { name: 'Sample Software', kind: 'software' }, invoice_number: 'A-1', description: 'made up', ...NP, ...over });
const sup = async () => get('/api/costs/suppliers'); const payee = (s, n) => s.payees.find((p) => p.name === n);

console.log('\n1. what is owed, and paying it');
{
  const e = await save('entry', bill({ due_on: plus(M, 14) }));
  check('a bill is recorded with the day it is due', e.status === 200 && e.body.due_on === plus(M, 14), e);
  let s = await sup(); let b = s.bills[0]; const S = b?.payee;
  check('it is on the list, late, with its whole amount', s.bills.length === 1 && b.state === 'late' && close(b.left, 210) && b.number === 'A-1' && close(s.left, 210) && close(s.late.amount, 210), s.bills);
  const again = await save('entry', bill()); check('the same bill number from one supplier is refused', again.status === 409 && again.body.duplicate_of === e.body.id, again);
  const big = await save('entry', bill({ net: '2000', vat: '100', invoice_number: 'A-2' })); s = await sup();
  check('a bill above the limit waits, is on the list and is in no total', big.body.needs_second === true && s.bills.some((x) => x.number === 'A-2' && x.state === 'waiting') && close(s.left, 210) && close(s.waiting.amount, 2100), [s.left, s.waiting]);
  const p = { payee: S, paid_on: today, way: 'bank', reference: 'TT-1' };
  const early = await post('payment', { ...p, amount: '50', parts: [{ bill: `c${big.body.id}`, amount: '50' }] }); check('a bill that waits cannot be paid', early.status === 409 && /still waits/.test(why(early)), early);
  await save('approve', { id: big.body.id, answer: 'approve' }, 'haseeb');
  const dry = await post('payment', { ...p, amount: '100', parts: [{ bill: b.key, amount: '100' }] });
  check('a check pays nothing, and says what changes', dry.status === 200 && close(dry.body.effect.before, 2310) && close(dry.body.effect.after, 2210) && (await q('SELECT 1 FROM supplier_payment')).length === 0, dry);
  const part = await save('payment', { ...p, amount: '100', parts: [{ bill: b.key, amount: '100' }] }); s = await sup(); b = s.bills.find((x) => x.number === 'A-1');
  check('a part payment leaves the rest open', part.status === 200 && close(b.left, 110) && b.part_paid === true && b.state === 'late', b);
  const twice = await save('payment', { ...p, amount: '100', parts: [{ bill: b.key, amount: '100' }] }); check('the same money on the same day is asked about', twice.status === 409 && twice.body.ask_duplicate === true, twice);
  const over = await save('payment', { ...p, amount: '111', parts: [{ bill: b.key, amount: '111' }] }); check('a bill is not paid twice: only what is left can be paid', over.status === 409 && close(over.body.left, 110), over);
  const more = await save('payment', { ...p, amount: '150', parts: [{ bill: b.key, amount: '110' }] }); check('money for no bill is asked about', more.status === 409 && more.body.ask_ahead === true && close(more.body.ahead, 40), more);
  const ahead = await save('payment', { ...p, amount: '150', ahead_ok: true, parts: [{ bill: b.key, amount: '110' }] }); s = await sup(); const me = payee(s, 'Sample Software');
  check('…and then waits in his account', ahead.status === 200 && close(me.ahead, 40) && close(me.left, 2100) && close(me.balance, 2060), me);
  const large = await save('payment', { ...p, amount: '2000', parts: [{ bill: `c${big.body.id}`, amount: '2000' }] }); s = await sup();
  check('a payment above the limit waits for a second person', large.body.needs_second === true && s.paying.payments === 1, large);
  check('a payment that waits has paid nothing', close(payee(s, 'Sample Software').balance, 2060), payee(s, 'Sample Software'));
  const other = await save('payment', { ...p, amount: '101', parts: [{ bill: `c${big.body.id}`, amount: '101' }] }); check('…but what it is for is not paid a second time beside it', other.status === 409 && close(other.body.left, 100), other);
  check('the person who entered it cannot approve it', (await save('payment/approve', { id: large.body.id, answer: 'approve' })).status === 409);
  await save('payment/approve', { id: large.body.id, answer: 'approve' }, 'haseeb'); s = await sup(); const all = payee(s, 'Sample Software');
  check('the balance is the bills less the payments', close(all.billed, 2310) && close(all.paid, 2250) && close(all.balance, 60) && close(all.balance, all.billed - all.paid) && close(all.balance, all.left - all.ahead), all);
  const acc = await get(`/api/costs/supplier?payee=${S}`); check('…and his account runs to the same figure, line by line', acc.lines.length === 5 && close(acc.lines.at(-1).balance, 60) && close(acc.balance, 60), acc.lines);
  const un = await save('reverse', { id: e.body.id, why: 'made up' }); check('a paid bill cannot be undone under its payment', un.status === 409 && /Undo that payment first/.test(why(un)), un);
  const undone = await save('payment/undo', { id: ahead.body.id, why: 'typed twice' }); s = await sup();
  check('a payment is undone with a reason, its bill is open again, and it stays on the list', undone.status === 200 && close(payee(s, 'Sample Software').balance, 210) && s.payments.some((x) => x.id === ahead.body.id && x.state === 'undone' && x.undone_why === 'typed twice'), s.payments);
  const st = await save('supplier/statement', { payee: S, as_of: today, balance: '530' }); s = await sup(); check('the supplier\u2019s own statement is set beside ours, with the difference', close(st.body.difference, 320) && /more than we have/.test(st.body.sentence) && close(s.checked[0].difference, 320), st);
  await save('entry', bill({ net: '10', vat: '0.5', invoice_number: 'A-9' })); await save('supplier/terms', { payee: S, days: '30' }); s = await sup(); const t = s.bills.find((x) => x.number === 'A-9');
  check('a bill with no due date is due by the supplier\u2019s usual days, and says so', t.due_on === plus(M, 30) && t.due_from === 'terms', t);
  const mv = await save('bill/due', { bill: t.key, due_on: plus(today, 3) }); s = await sup(); check('…until somebody types the day', mv.status === 200 && s.bills.find((x) => x.number === 'A-9').due_in === 3 && close(s.week.amount, 10.5), s.week);
  let err = null; try { await q(`UPDATE supplier_payment SET amount = 1 WHERE id = $1`, [part.body.id]); } catch (x) { err = x.message; } check('the database lets nobody edit a payment', /never edited/.test(err || ''), err);
  check('paying changes no cost', close((await statement()).operating_costs.lines.find((l) => l.key === 'office').value, -2320.5), (await statement()).operating_costs.lines.find((l) => l.key === 'office').value);
}

console.log('\n2. a garage\u2019s invoice is a bill too');
{
  const any = async (path, body) => (await fetch(`${w.base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...body }) })).json();
  const g = await any('/api/garage/garage', { name: 'Test Garage', kind: 'general' }); const v = await any('/api/garage/visit', { plate: 'T10001', kind: 'maintenance', work_type: 'ac', garage_id: g.id ?? g.garage?.id, in_at: new Date(Date.now() - 3 * 864e5).toISOString() });
  const i = await any('/api/garage/invoice', { visit_id: v.id, number: 'G-1', invoice_date: today }); await any('/api/garage/line', { visit_id: v.id, invoice_id: i.id, work_type: 'ac', parts: 100, labour: 50, vat: 7.5 });
  let s = await sup(); const b = s.bills.find((x) => x.number === 'G-1');
  check('it is on the same list, read from the visit', b && close(b.left, 157.5) && b.visit_id != null && b.state === 'no_date', b);
  await save('payment', { payee: b.payee, paid_on: today, way: 'card', amount: '157.5', parts: [{ bill: b.key, amount: '157.5' }] }); s = await sup(); check('…and is paid the same way', !s.bills.some((x) => x.number === 'G-1') && close(payee(s, 'Test Garage').balance, 0), payee(s, 'Test Garage'));
}

console.log('\n3. what is expected every month');
{
  await w.settle(); let miss = await get(`/api/costs/missing?month=${M}`);
  check('nothing else is missing for the month', miss.gross.length === 0 && miss.operating.length === 0, [miss.gross, miss.operating]);
  const o = await save('overhead', { category: 'office_licences', label: 'Trade licence', supplier: { name: 'Sample Authority', kind: 'government' }, starts_on: M, amount: '105' });
  const o2 = await save('overhead', { category: 'office_software', label: 'Second subscription', starts_on: M, ends_on: M });
  check('a line is written down, and is no cost', o.status === 200 && /not a cost/.test(o.body.sentence), o);
  miss = await get(`/api/costs/missing?month=${M}`);
  check('it is on What is missing, by its own name', miss.operating.length === 1 && miss.operating[0].kind === 'overhead' && miss.operating[0].overhead_id === o.body.id && /^Trade licence for /.test(miss.operating[0].text), miss.operating);
  let ov = await get(`/api/costs/overheads?month=${M}`); check('a bill of its type already in answers the other one', ov.lines.find((l) => l.id === o2.body.id).state === 'in' && ov.missing === 1 && ov.in === 1, ov.lines);
  check('no Operating Profit while a line is missing', (await statement()).operating_profit.value === null);
  const c = await save('entry', bill({ category: 'office_licences', supplier: { name: 'Sample Authority', kind: 'government' }, invoice_number: 'L-1', net: '1200', vat: '0', service_from: M, service_to: plus(M, 364) })); ov = await get(`/api/costs/overheads?month=${M}`);
  check('a bill that waits for a second person is "waiting", not in', ov.lines.find((l) => l.id === o.body.id).state === 'waiting', ov.lines); await save('approve', { id: c.body.id, answer: 'approve' }, 'haseeb'); ov = await get(`/api/costs/overheads?month=${M}`);
  const next = await get(`/api/costs/overheads?month=${first(today)}`);
  check('one bill for a year answers every month it covers', ov.lines.find((l) => l.id === o.body.id).state === 'in' && next.lines.find((l) => l.id === o.body.id).state === 'in', [ov.lines, next.lines]);
  check('…and is not called dearer than one month', ov.lines.find((l) => l.id === o.body.id).difference === null);
  check('a line that ended is not expected after its last month', !next.lines.some((l) => l.id === o2.body.id) && next.others.some((x) => x.id === o2.body.id), next);
  const r = await save('overhead', { category: 'office_rent', label: 'Rent, second office', starts_on: first(today) }); const m2 = await get(`/api/costs/missing?month=${first(today)}`);
  check('one rent is one gap, not two', m2.operating.filter((i) => i.category === 'office_rent').length === 1 && m2.operating.find((i) => i.category === 'office_rent').overhead_id === r.body.id, m2.operating);
  const sk = await save('set-aside', { overhead_id: r.body.id, month: first(today), why: 'free this month' }); const m3 = await get(`/api/costs/missing?month=${first(today)}`);
  check('it is set aside by itself, with a reason', sk.status === 200 && !m3.operating.some((i) => i.category === 'office_rent') && m3.set_aside.some((a) => a.id === sk.body.id && a.why === 'free this month'), [sk, m3.set_aside]);
  await save('set-aside', { undo: sk.body.id, why: 'made up' }); const m4 = await get(`/api/costs/missing?month=${first(today)}`); check('…and taken back', m4.operating.some((i) => i.overhead_id === r.body.id));
  const end = await save('overhead/end', { id: r.body.id, last_month: first(today), why: 'moved out' }); check('it ends with a reason', end.status === 200 && (await get(`/api/costs/overheads?month=${first(plus(first(today), 40))}`)).lines.every((l) => l.id !== r.body.id), end);
  check('a car\u2019s cost is not an overhead', (await post('overhead', { category: 'car_insurance', label: 'x', starts_on: M })).status === 400);
}

console.log('\n4. the month close');
{
  let c = await get(`/api/costs/month?month=${M}`); const by = Object.fromEntries(c.checks.map((x) => [x.key, x]));
  /* Twelve since RUN: the office cash box was the one thing the app could not
     check, and it has a count of its own now (test/cash_box.test.mjs). */
  check('twelve checks, each with whose job it is, and nothing left that the app cannot check', c.checks.length === 12 && c.checks.every((x) => x.says && x.whose) && c.not_checked.length === 0, c.checks.map((x) => x.key));
  check('the costs are in; the bank and the collector are not', ['charging', 'salik', 'pay', 'cars', 'suppliers', 'office', 'garage', 'unbooked'].every((k) => by[k].state === 'done') && by.bank.state === 'open' && by.trips.state === 'open', c.checks);
  /* Yango's runs are `partial` for as long as its console refuses us, and they
     bring its trips. Counted as no reading at all, a month with a Yango trip
     said "Yango was not read after the last day of the month" (2026-12-29). */
  { const says = async () => (await get(`/api/costs/month?month=${M}`)).checks.find((x) => x.key === 'trips').says; const had = await q(`SELECT DISTINCT platform FROM trip WHERE platform <> 'fms'`);
    await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price) VALUES ('yango', 'ecosine', 'y-close', 'Y-1', 'x', 'T10001', $1::timestamptz, $1::timestamptz + interval '20 minutes', 'complete', 10)`, [`${plus(M, 9)}T08:00:00Z`]);
    const run = (s, st) => q(`INSERT INTO collection_run (source, fleet_id, mode, window_start, window_end, status, rows_written, finished_at) VALUES ($1, 'ecosine', 'incremental', $2::date, $2::date + 2, $3, 5, ($2::date + 3)::timestamptz)`, [s, plus(E, 1), st]);
    for (const p of had) if (p.platform !== 'yango') await run(p.platform, 'ok');
    const a0 = await says(); await run('yango', 'error'); const a1 = await says(); await run('yango', 'partial'); const a2 = await says();
    check('Yango with no run, and with one that failed, was not read; one that brought trips and missed something was', /Yango was not read after/.test(a0) && a1 === a0 && /Yango.* read after the last day/.test(a2) && !/not read/.test(a2), [a0, a1, a2]);
    /* Partial is not enough where the run lists its windows: the one that holds
       the last day was refused, and the month was called read (2026-12-29). */
    const other = had.find((p) => p.platform !== 'yango').platform; await q(`DELETE FROM collection_run WHERE source = $1`, [other]); await run(other, 'partial'); const wins = async (error) => { await q(`UPDATE collection_run SET detail = $2::jsonb WHERE source = $1`, [other, JSON.stringify([{ from: plus(E, -10), to: plus(E, -4), rows: 5, error: null }, { from: plus(E, -3), to: plus(E, 2), rows: 0, error }])]); return says(); };
    const b1 = await wins('refused'); const b2 = await wins(null); check('a run that was refused the days at the end of the month did not read them; one that got them did', /not read after/.test(b1) && !/not read/.test(b2), [b1, b2]);
    await q(`DELETE FROM trip WHERE external_id = 'y-close'`); await q(`DELETE FROM collection_run`); }
  /* Second reading, 2026-12-26. The month printed the charging as an exact figure
     where the Income Statement says "at most", and named the checks that are NOT
     done by labels that say they are ("Salik is all in"). Taken out of linesOf()
     and add(), both checks fail. */
  const is = await statement(); const ch = is.cost_of_revenue.lines.find((l) => l.key === 'charging'); const line = (k) => c.statement.find((l) => l.key === k);
  check('the month says "at most" and "at least" where the Income Statement does', ch.at_most === true && line('charging').at_most === true && line('gross_profit').at_least === Boolean(is.gross_profit.at_least), [ch, line('charging'), line('gross_profit'), is.gross_profit]);
  check('what is not done is named by a name, not by a finished sentence', /^\d+ of 12 checks (is|are) not met: .*Bank/.test(c.close_why) && !/all in|matched to|collected/.test(c.close_why), c.close_why);
  check('nobody can ask while a check is open', (await save('month/ask', { month: M }, 'haseeb')).status === 409);
  const x = await save('overhead', { category: 'office_other', label: 'Water', starts_on: M }); const lv = await save('month/leave', { month: M, check: 'office', who: 'Test Person', why: 'made up' });
  check('a missing cost cannot be left open: Operating Profit is made of it', lv.status === 409 && /part of the profit/.test(why(lv)), lv); await save('set-aside', { overhead_id: x.body.id, month: M, why: 'made up' });
  check('a check that is left needs a person and a reason', (await save('month/leave', { month: M, check: 'bank', why: 'made up' })).status === 400 && (await save('month/leave', { month: M, check: 'bank', who: 'Test Person', why: '' })).status === 400);
  const ready = await readyToClose(post, get, M); c = await get(`/api/costs/month?month=${M}`);
  check('with the rest left by name, one person asks', ready.status === 200 && c.ask?.asked_by === 'haseeb' && c.can_close === true && c.checks.find((y) => y.key === 'bank').left.who === 'Test Person', [ready, c.ask]);
  const own = await save('month/close', { month: M }, 'haseeb'); check('the person who asked cannot close it', own.status === 409 && /second person/.test(why(own)), own);
  check('asking closes nothing', (await statement()).months[0].closed === false && (await save('month/ask', { month: M })).status === 409);
  const no = await save('month/ask', { month: M, end: true, why: 'one more bill' }); check('it can be turned down, and the history says so', no.status === 200 && (await get(`/api/costs/month?month=${M}`)).history.some((h) => h.action === 'refused' && h.why === 'one more bill'), no);
  const shut = await closeMonth(post, get, M); const s = await statement();
  check('closed by the second person, with its Operating Profit', shut.status === 200 && s.operating_profit.value != null && close(shut.body.operating_profit, s.operating_profit.value) && close(s.operating_profit.value, s.gross_profit.value + s.operating_costs.total), [shut, s.operating_profit]);
  check('every line of it adds up from Net Revenue', close(s.gross_profit.value, s.net_revenue + s.cost_of_revenue.total), s.gross_profit);
  /* No car has a price in this company, so nothing was lost in value: EBITDA is Operating Profit here. test/car_sales.test.mjs has the other case. */
  check('EBITDA is Operating Profit with the lost value put back, and waits for it while there is none', close(s.ebitda.value, s.operating_profit.value) && /waits for Operating Profit/.test((await statement('&fleet=ecosine')).ebitda.absent_reason || '') === ((await statement('&fleet=ecosine')).operating_profit.value == null), s.ebitda);
  const ten = await get(`/api/finance/income-statement?from=${M}&to=${plus(M, 9)}`); check('ten days of a closed month have no Operating Profit', ten.operating_profit.value === null, ten.operating_profit);
  /* Pay and Salik already stop Gross Profit there. With each of them measured for the days, the rule itself has to answer. */
  const all = (whole) => incomeStatement({ earned: 100, by_platform: [] }, { charging: { value: -1 }, driver_pay: { value: -2 }, salik_paid: { value: -3 } }, { from: M, to: plus(M, 9), ops: [{ key: 'office', value: -4 }], whole }).operating_profit;
  check('ten days with every cost in them have none either, and a whole month has one', all(false).value === null && /whole months only/.test(all(false).absent_reason) && all(true).value === 90, [all(false), all(true)]);
  c = await get(`/api/costs/month?month=${M}`); check('nothing has changed since', c.frozen === true && c.changes.length === 0 && s.closed_month.changes.length === 0 && s.closed_month.kept === true, [c.changes, s.closed_month]);
  /* A month closed before a check was added keeps the list it was closed with. The page read "10 of 12" for a month
     closed with eleven, 2026-12-28: the count of today's list beside the answers of that day's. */
  await q('ALTER TABLE period_snapshot DISABLE TRIGGER USER'); await q(`UPDATE period_snapshot SET checks = checks - (jsonb_array_length(checks) - 1) WHERE month = $1`, [first(M)]); await q('ALTER TABLE period_snapshot ENABLE TRIGGER USER'); c = await get(`/api/costs/month?month=${M}`); check('a month closed with eleven checks says eleven, not today\u2019s twelve', c.checks.length === 11 && c.of === 11, [c.checks.length, c.of]);
  const was = s.operating_profit.value; await q(`UPDATE platform_account_day SET closing_balance = 760, refunds_expenses = 10 WHERE fleet_id = 'ecosine'`); await q(`UPDATE trip SET price = 1010 WHERE external_id = 'x1'`); const s2 = await statement(); c = await get(`/api/costs/month?month=${M}`);
  const net = c.changes.find((y) => y.key === 'net_revenue');
  check('a restatement after the close is listed, line by line', net && close(net.was, 1500) && close(net.now, s2.net_revenue) && !close(s2.net_revenue, 1500) && c.changes.some((y) => y.key === 'operating_profit' && close(y.was, was)), [c.changes, s2.net_revenue]);
  check('…while the closed month still says what it said when it closed', close(c.statement.find((l) => l.key === 'net_revenue').value, 1500) && close(c.statement.find((l) => l.key === 'operating_profit').value, was) && close(s2.closed_month.operating_profit, was), c.statement);
  const late = await save('entry', bill({ invoice_number: 'A-77', net: '40', vat: '2', late: true })); c = await get(`/api/costs/month?month=${M}`); check('a late bill is listed as counted later', late.status === 200 && c.late.bills === 1 && close(c.late.amount, 42), [late, c.late]);
  const pay = await save('payment', { payee: (await sup()).payees[0].payee, paid_on: E, amount: '1', way: 'bank', ahead_ok: true }); check('a payment dated in it is refused', pay.status === 409 && /is closed/.test(why(pay)), pay);
}

console.log('\n5. the accountant\u2019s file');
{
  await q(`INSERT INTO driver (id, full_name) VALUES (3, 'Test Driver Three')`);
  await save('month/reopen', { month: M, why: 'made up' }); const [left] = (await get(`/api/costs/month?month=${M}`)).left.filter((x) => x.check_key === 'bank');
  await save('month/leave', { undo: left.id, why: 'made up' }); await save('month/leave', { month: M, check: 'bank', who: 'Test Person', why: 'the card of test  driver THREE is not back' });
  const visa = await save('entry', { category: 'visa_permits', belongs_to: 'person', fleet_id: 'ecosine', person_id: 1, bill_date: M, service_from: M, service_to: plus(M, 364), net: '300', vat: '0', description: 'Visa of Test Driver One', ...NP });
  const read = async () => { const r = await fetch(`${w.base}/api/export/accountant.xlsx?month=${M}&_=${Math.random()}`); return { r, wb: readWorkbook(Buffer.from(await r.arrayBuffer())) }; };
  let f = await read(); check('an open month is called open in its name and on its first sheet', /not-closed/.test(f.r.headers.get('content-disposition')) && /NOT CLOSED/.test(JSON.stringify(f.wb.sheets[0].rows)), f.r.headers.get('content-disposition'));
  const again = await closeMonth(post, get, M); f = await read(); const sheet = (n) => f.wb.sheets.find((x) => x.name === n).rows; const cell = (n, a, i = 1) => sheet(n).find((r) => r[0] === a)?.[i];
  const s = await statement(); check('the statement in it is the closed one, to the fils', again.status === 200 && close(cell('Income Statement', 'Operating Profit'), s.operating_profit.value) && close(cell('Income Statement', 'Net Revenue'), s.net_revenue), [again, sheet('Income Statement')]);
  const costs = sheet('Costs'); const h = costs[0]; const col = (n) => h.indexOf(n); const shut_name = s.closed_month.name; const L = costs.slice(1, -1);
  check('every cost has its VAT, and before VAT and VAT make the total', L.length > 5 && L.some((r) => r[col('VAT')] > 0) && L.filter((r) => r[col('VAT')] == null).every((r) => ['Salik, one total', 'Charging cost'].includes(r[1])) && L.every((r) => r[col('VAT')] == null || close(r[col('Before VAT')] + r[col('VAT')], r[col('With VAT')])), [L.length, L]);
  /* The garage's work has its own sheet. Every other cost on the statement is on
     this one, those the app reads itself too (api/monthly_pack.js). */
  const garage = s.operating_costs.lines.flatMap((l) => (l.parts || []).filter((p) => p.source === 'garage').map((p) => p.value)).reduce((a, v) => a + v, 0);
  const sum = L.reduce((a, r) => a + (r[col(`In ${shut_name}`)] || 0), 0);
  check('the counted parts add up to the costs on the statement, less the garage\u2019s own', close(sum, -(s.cost_of_revenue.total + s.operating_costs.total - garage)) && close(costs.at(-1)[col(`In ${shut_name}`)], sum), [sum, costs.at(-1), s.cost_of_revenue.total, s.operating_costs.total, garage]);
  const all = JSON.stringify(f.wb.sheets.map((x) => x.rows)); check('the visa is recorded for him', visa.status === 200, visa); check('no driver is named in the file', /A driver/.test(all) && !/test\s+driver\s+(one|two|three)/i.test(all), all.match(/.{40}test\s+driver.{20}/i)?.[0]);
  check('…and the reason a person typed is still there, without the name', /the card of a driver is not back/.test(all)); check('the text typed about a cost is not in it, and the file says so', !/Visa of/.test(all) && /text a person typed about a cost/.test(all));
  const S = sheet('Suppliers'); const sw = S.find((r) => r[0] === 'Sample Software'); check('each supplier\u2019s balance is his bills less his payments', close(sw[3] - sw[4], sw[7]) && close(sw[5] - sw[6], sw[7]), sw);
  check('names are taken out whole, longest first, in any case', withoutNames('for TEST driver one, and Test Driver Oneal', ['Test Driver', 'Test Driver One']) === 'for a driver, and a driver Oneal', withoutNames('for TEST driver one, and Test Driver Oneal', ['Test Driver', 'Test Driver One']));
}

console.log('\n6. what the review found (2026-12-25)');
{
  await save('month/reopen', { month: M, why: 'made up' }); const c0 = async () => get(`/api/costs/month?month=${M}`); const ck = (c, k) => c.checks.find((x) => x.key === k); const P = (await sup()).payees.find((p) => p.payee[0] === 's').payee;
  /* A payment that waits, dated in the month. */
  const pw = await save('payment', { payee: P, paid_on: E, amount: '3150', way: 'bank', ahead_ok: true }); let c = await c0();
  check('a payment of the month that waits for a second person keeps the month open', pw.body.needs_second === true && ck(c, 'suppliers').state === 'open' && ck(c, 'suppliers').may_leave === false && /1 supplier payment of this month, AED 3,150\.00, waits for a second person/.test(ck(c, 'suppliers').says), ck(c, 'suppliers'));
  const lv = await save('month/leave', { month: M, check: 'suppliers', who: 'Test Person', why: 'made up' }); check('\u2026it cannot be left: closed, nobody could answer it and its bill could not be paid', lv.status === 409 && /After the month closes nobody can/.test(why(lv)) && (await closeMonth(post, get, M)).status === 409, lv);
  await save('payment/approve', { id: pw.body.id, answer: 'refuse', why: 'made up' }, 'haseeb'); check('\u2026and turned down it stands in nobody\u2019s way', ck(await c0(), 'suppliers').state === 'done');
  /* A garage visit whose cost nobody typed. */
  const any = async (path, body) => (await fetch(`${w.base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...body }) })).json();
  const g = await any('/api/garage/garage', { name: 'Garage of the review', kind: 'general' }); const v = await any('/api/garage/visit', { plate: 'T10002', kind: 'maintenance', work_type: 'ac', garage_id: g.id ?? g.garage?.id, in_at: `${plus(M, 3)}T10:00:00+04:00` });
  await q(`UPDATE garage_visit SET back_at = $1::timestamptz, state = 'back' WHERE id = $2`, [`${plus(M, 5)}T10:00:00+04`, v.id]); c = await c0();
  check('a finished garage visit with no work line is a cost nobody knows, so it cannot be left either', ck(c, 'garage').state === 'open' && ck(c, 'garage').may_leave === false && /1 of 1 finished visit has no work line, so its cost is in no month/.test(ck(c, 'garage').says) && !/invoice/.test(ck(c, 'garage').says), ck(c, 'garage'));
  await any('/api/garage/invoice', { visit_id: v.id, number: 'G-1', invoice_date: plus(M, 4), total_incl: 500 }); c = await c0();
  check('\u2026with an invoice it does not say that there is none: its lines are not typed', /It has an invoice whose lines are not typed/.test(ck(c, 'garage').says) && (await sup()).payees.some((p) => p.payee[0] === 'g' && close(p.balance, 500)), ck(c, 'garage')); const gl = await save('month/leave', { month: M, check: 'garage', who: 'Test Person', why: 'made up' }); check('\u2026and what to do is said', gl.status === 409 && /Type 0 if nothing was charged/.test(why(gl)), gl);
  await q(`INSERT INTO garage_line (visit_id, invoice_id, work_type, parts, labour, vat, added_by) SELECT $1, id, 'ac', 0, 476.19, 23.81, 'ahsan' FROM garage_invoice WHERE visit_id = $1`, [v.id]); check('\u2026with its lines it is done', ck(await c0(), 'garage').state === 'done', ck(await c0(), 'garage'));
  /* Left open is not met. */
  const ready = await readyToClose(post, get, M); c = await c0(); const n = c.checks.filter((x) => x.state === 'left').length;
  check('a check that is left open is not counted as met', ready.status === 200 && n > 0 && c.met === 12 - n && c.left_open === n && c.of === 12, [c.met, c.left_open]); await save('month/ask', { month: M, end: true, why: 'made up' }); c = await c0();
  check('\u2026and the page does not say that every check is met', c.can_ask === true && c.close_why.startsWith(`${12 - n} of 12 checks are met and ${n} ${n === 1 ? 'is' : 'are'} left open with a reason.`), c.close_why);
  /* Late bills. */
  const oy = await save('overhead', { category: 'office_other', label: 'Water of the review', starts_on: M, ends_on: M }); const we = await save('entry', bill({ category: 'office_other', invoice_number: 'W-1', net: '20', vat: '1' })); await save('overhead/bill', { id: oy.body.id, entry_id: we.body.id });
  check('(the month closes)', (await closeMonth(post, get, M)).status === 200); const l0 = (await c0()).late;
  const ut = await save('overhead/bill', { undo: we.body.id, why: 'made up' }); check('the bill that answered a line of a closed month stays its answer', ut.status === 409 && /is closed/.test(why(ut)), ut);
  /* Garage work of a month that is closed, typed afterwards. */
  const v2 = await any('/api/garage/visit', { plate: 'T10002', kind: 'maintenance', work_type: 'ac', garage_id: g.id ?? g.garage?.id, in_at: `${plus(M, 7)}T10:00:00+04:00`, back_at: `${plus(M, 8)}T10:00:00+04:00` }); await any('/api/garage/invoice', { visit_id: v2.id, number: 'G-2', invoice_date: plus(M, 8), total_incl: 500 });
  const next = ck(await get(`/api/costs/month?month=${first(today)}`), 'garage'); check('garage work typed after its month closed is asked for by the next month, or its cost is in no month and nobody is told', next.state === 'open' && next.may_leave === true && /1 visit that finished in \w+ \d{4}, already closed, has no work line, so its cost is in no month/.test(next.says) && !/No garage visit finished/.test(next.says), next); await any('/api/garage/visit/void', { id: v2.id, why: 'made up' });
  const big = await save('entry', bill({ invoice_number: 'L-2', net: '4000', vat: '200', late: true })); check('a late bill that waits for a second person is not \u201ccounted in a later month\u201d', big.body.needs_second !== false && JSON.stringify((await c0()).late) === JSON.stringify(l0), [l0, (await c0()).late]);
  await save('approve', { id: big.body.id, answer: 'approve' }, 'haseeb'); const l1 = (await c0()).late; const un = await save('reverse', { id: big.body.id, why: 'made up' }); if (un.body.id) await save('approve', { id: un.body.id, answer: 'approve' }, 'haseeb');
  check('\u2026approved it is, and undone it is not', l1.bills === l0.bills + 1 && close(l1.amount, l0.amount + 4200) && JSON.stringify((await c0()).late) === JSON.stringify(l0), [l0, l1, (await c0()).late]);
  const shut = await save('payment', { payee: P, paid_on: E, amount: '1', way: 'bank', ahead_ok: true }); check('the refusal names the page where a month is reopened', /reopen the month on Month close/.test(why(shut)), shut);
  /* A month that was closed before any figures were kept. */
  const M0 = first(plus(M, -1)); await q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES ($1, 'closed', 'ahsan')`, [M0]); c = await get(`/api/costs/month?month=${M0}`); check('a month closed before figures were kept says so', c.closed?.kept === false && c.closed.by === 'ahsan' && c.frozen === false, c.closed);
  const r = await fetch(`${w.base}/api/export/accountant.xlsx?month=${M0}`); const top = JSON.stringify(readWorkbook(Buffer.from(await r.arrayBuffer())).sheets[0].rows); check('\u2026and its file is not called an open month\u2019s', !/NOT CLOSED/.test(top) && /No figures were kept on that day/.test(top), top);
  /* Two bills for one expected line: the one that waits was entered first. */
  const T = first(today); const two = []; for (const [n, no] of [['4000', 'S-1'], ['300', 'S-2']]) two.push((await save('entry', bill({ category: 'office_telecom', bill_date: today, service_from: T, service_to: today, net: n, vat: '0', supplier: { name: 'Sample Telecom', kind: 'telecom' }, invoice_number: no }))).body);
  const ol = await save('overhead', { category: 'office_telecom', label: 'Office lines', starts_on: T }); const line = (await get(`/api/costs/overheads?month=${T}`)).lines.find((x) => x.id === ol.body.id);
  check('a bill that counts answers an expected line before one that waits', two[0].needs_second === true && two[1].needs_second === false && line.state === 'in' && line.entry_id === two[1].id, [two.map((t) => t?.needs_second ?? t), line]);
  /* Suppliers' statements share a day: 150 of them over 30 days took 18 s and take 4 s, for the same answer. */
  for (const [n, net] of [['One', '11'], ['Two', '12'], ['Three', '13']]) { const e = await save('entry', bill({ net, vat: '0', bill_date: today, service_from: T, service_to: today, supplier: { name: `Sample ${n}`, kind: 'other' }, invoice_number: `Q-${n}` })); if (e.status === 200) await save('supplier/statement', { payee: (await sup()).payees.find((p) => p.name === `Sample ${n}`).payee, as_of: plus(today, -1), balance: '10' }); }
  await save('supplier/statement', { payee: (await sup()).payees.find((p) => p.name === 'Sample Software').payee, as_of: today, balance: '1' });
  const real = w.pg.query; let runs = 0; w.pg.query = function (t, ...a) { if (/FROM supplier_statement WHERE as_of/.test(t)) runs += 1; return real.call(this, t, ...a); }; const s3 = await sup(); w.pg.query = real;
  check('a difference with a supplier is said with both of its causes, never with the wrong one', s3.checked.every((c) => (c.difference > 0 ? /a bill of theirs is not here, or a payment of ours is not on their/.test(c.why) : c.difference < 0 ? /a payment they have is not here, or a bill we have is not on their/.test(c.why) : c.why === null)) && s3.checked.some((c) => c.difference > 0) && s3.checked.some((c) => c.difference < 0), s3.checked);
  check('three statements of one day are set beside one working-out of that day', s3.checked.filter((c) => c.as_of === plus(today, -1)).length >= 3 && runs === 1 + new Set(s3.checked.map((c) => c.as_of).filter((d) => d !== today)).size, [runs, s3.checked]);
  check('the reason on one platform is good English', /an office cost belongs to the company/.test(JSON.stringify((await statement('&platform=uber')).operating_costs)));
}

console.log('\n7. a day Uber never put on its statement: closed on what is known, and said everywhere');
{
  await save('month/reopen', { month: M, why: 'made up' }); const before = await statement();
  await q(`UPDATE garage_visit v SET voided_at = now(), voided_by = 'ahsan', void_reason = 'made up' WHERE voided_at IS NULL AND NOT EXISTS (SELECT 1 FROM garage_line l WHERE l.visit_id = v.id AND l.voided_at IS NULL)`);
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, currency, payment_type, raw) SELECT platform, fleet_id, 'x-late', driver_ext_id, driver_name, plate, $1::timestamptz, $1::timestamptz + interval '20 minutes', 'completed', 100, 'AED', 'card', '{"uber_payments":{"service_fee":-25}}' FROM trip WHERE external_id = 'x1'`, [`${plus(M, 19)}T12:00:00+04:00`]);
  let c = await get(`/api/costs/month?month=${M}`); const st = c.checks.find((x) => x.key === 'statements');
  check('the check is open and can be left with a reason', st.state === 'open' && st.may_leave === true && /1 day is not on Uber/.test(st.says), st);
  const open = await statement(); check('until somebody says so, there is no profit, and the reason is that day', open.gross_profit.value === null && close(open.net_revenue, before.net_revenue + 75), [open.gross_profit, open.net_revenue, before.net_revenue]);
  const top = (n) => ({ earned: 100, by_platform: [{ platform: 'uber', earned: 100, unstated_days: n }] }); const cogs = { charging: { value: -1 }, driver_pay: { value: -2 }, salik_paid: { value: -3 } }; const of = (n, accepted) => incomeStatement(top(n), cogs, { from: M, to: E, ops: [{ key: 'office', value: -4 }], accepted });
  check('with every cost in: none without a person\u2019s word, an estimate with it, and no estimate where every day is stated', of(1, null).gross_profit.value === null && of(1, {}).gross_profit.value === 94 && of(1, {}).operating_profit.value === 90 && of(1, {}).operating_profit.estimate === true && of(1, {}).ebitda.estimate === true && !('estimate' in of(0, {}).gross_profit), of(1, {}).operating_profit);
  const shut = await closeMonth(post, get, M); const s = await statement(); c = await get(`/api/costs/month?month=${M}`); const L = (k) => c.statement.find((l) => l.key === k);
  check('left with a reason, the month closes WITH a profit, called an estimate', shut.status === 200 && shut.body.operating_profit != null && /an estimate: 1 day is not on Uber/.test(shut.body.sentence) && close(shut.body.operating_profit, s.operating_profit.value), shut);
  check('the closed month keeps it so, on Month close and on the Income Statement', L('gross_profit').estimate === true && L('operating_profit').estimate === true && /Uber\u2019s own fee/.test(L('operating_profit').why) && L('net_revenue').estimate === true && /an estimate/.test(s.closed_month.estimate_reason) && s.gross_profit.estimate === true && close(s.gross_profit.value, s.net_revenue + (s.recovered_trips?.value || 0) + s.cost_of_revenue.total), [L('gross_profit'), s.closed_month]);
  const packs = await get(`/api/costs/month/packs?month=${M}`); const f = readWorkbook(Buffer.from(await (await fetch(`${w.base}/api/export/accountant.xlsx?month=${M}`)).arrayBuffer()));
  check('\u2026and in the accountant\u2019s file, first sheet and statement', packs.open.some((o) => o.what === 'Operating Profit' && /^It is an estimate/.test(o.says)) && /It is an estimate/.test(JSON.stringify(f.sheets[0].rows)) && /an estimate/.test(JSON.stringify(f.sheets.find((x) => x.name === 'Income Statement').rows)), packs.open);
  const two = await get(`/api/finance/income-statement?from=${M}&to=${today}`); check('dates with another month that waits have no profit from it', two.operating_profit.value === null, two.operating_profit);
}
w.stop(); done();
