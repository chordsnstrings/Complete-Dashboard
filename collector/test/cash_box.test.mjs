/* THE CASH DESK'S DAY, on a real database engine, every route mounted as it
   ships: the list of one day, the numbered receipt, the second person for money
   given to a driver, the office cash box and its counts, cash paid out that
   becomes a cost once, one bank line for several rows, who had a card machine,
   the month close's check and the to-do lines (docs/RUN-PLAN.md, part CASH).

   Measured before, on a practice copy, 2026-12-28: the cash desk saved an
   advance of any size alone; the bank's one line for a month's salaries was
   matched to nothing; card payments on a machine with no name had no action.

   PROVED BY TAKING IT OUT, each watched to fail and put back (2026-12-28):
     · secondFor() (api/ledger_ask.js) asking nobody: nine checks of section 3,
       then the suite stops;
     · a doubtful row let through without a tick (POST /api/cash/day): "is not
       saved until a person says that it is right" and six after it;
     · a purchase that is a cost still offered to Finance (`wants_cost`): "it
       waits for nobody now, and the box did not pay twice";
     · the reopened cost not asked about (POST /api/cash/box/cost): "a new cost
       for it is refused, and the bill is named";
     · the lines a count has seen forgotten (`recent`, api/cash_box.js): sixteen
       checks of sections 4 and 5;
     · each entry tested alone again (giveOrAsk, api/ledger_ask.js; `before1` in
       api/cashbox_routes.js): "is added to the first, and waits" and the two of
       the box;
     · the month close not reading them (`held`, api/month_close.js): "a purchase
       of the month in no cost holds the close" and "so does what waits";
     · the answers of cash_box_seen not read (api/cash_box.js): "a person says that
       the count came after it" and one more;
     · every hand-in in the day's total (`desk`, api/cashbox_routes.js): "a hand-in
       into the bank";
     · the closed month not asked about in payFromBox: "writes no payment into it";
     · dropWithIt (api/cost_routes.js) not undoing the payment: "its cost turned
       down" and "the supplier is paid once";
     · one row of the two undone at the bank (api/bank_book.js): "undoing puts
       all of them back";
     · the machine's holder left out of the matching (src/card_holder.js): three
       checks of section 7;
     · the box always taken as counted (api/month_close.js): "the month asks for
       both to be counted". */
import { company, counter, close, why, plus, today, M, E } from './company_money_world.mjs';
import { addsUp } from '../api/bank_book.js';
import { todoItems } from '../api/cash_todo.js';
import { cashWords } from '../api/month_close.js';

const { check, done } = counter();
const w = await company(); const { q, get } = w;
const post = async (path, body, by = 'ahsan') => { const r = await fetch(`${w.base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, entered_by: by, ...body }) }); return { status: r.status, body: await r.json() }; };
const save = (path, body, by) => post(path, { ...body, dry_run: false }, by);
const said = (r) => r.body?.detail || r.body?.refused?.join(' ') || r.body?.sentence || JSON.stringify(r.body);
const SHA = 'a'.repeat(64); const B = 'b'.repeat(64);
for (const s of [SHA, B]) await q(`INSERT INTO driver_ledger_receipt (sha256, bytes, byte_len, content_type, uploaded_by, expires_on) VALUES ($1, '\\x89504e47', 4, 'image/png', 'test', '2027-12-31')`, [s]);
/* Forty drivers with cash of the last days. */
const N = 40; const ids = Array.from({ length: N }, (_, i) => 100 + i);
for (const i of ids) {
  await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [i, `Test Driver ${i}`]);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('bolt', $1, $2, 'human')`, [`b${i}`, i]);
  await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price) VALUES ('bolt', $1, 'ecosine', 'T10001', $2, $3, $4::timestamptz, 10, 'finished', 'cash', 100)`, [`cash${i}`, `b${i}`, `Test Driver ${i}`, `${plus(today, -1)}T10:00:00+04:00`]);
}
const entries = async (where = 'true') => (await q(`SELECT count(*)::int AS n FROM driver_ledger WHERE ${where}`))[0].n;

console.log('\n1. the cash of one day, forty drivers at once');
{
  const d = await get('/api/cash/day'); check('every driver who holds cash is a row, with what he holds', d.rows.length === N && d.rows.every((r) => r.holds === 100) && d.holds === 4000 && d.done.length === 0, [d.rows?.length, d.holds, d.detail]);
  const rows = ids.map((i) => ({ person_id: i, amount: '100' })); const body = { day: today, receipt_sha: SHA, rows };
  const none = await post('/api/cash/day', { ...body, receipt_sha: null }); check('one picture of the signed sheet is asked for', none.status === 400 && /picture of the signed sheet/.test(said(none)), none);
  const dry = await post('/api/cash/day', body); check('the check says the total and writes nothing', dry.status === 200 && dry.body.total === 4000 && dry.body.doubts.length === 0 && dry.body.ready === true && await entries() === 0, dry);
  const bad = await save('/api/cash/day', { ...body, rows: [...rows.slice(0, 5), { person_id: 999999, amount: '5' }] }); check('one row that is wrong saves none of them', bad.status === 404 && await entries() === 0, bad);
  const wrong = await save('/api/cash/day', { ...body, rows: [...rows.slice(0, 3), { person_id: 100, amount: '5' }] }); check('one driver twice is refused', wrong.status === 400 && /twice/.test(said(wrong)), wrong);
  const over = [{ person_id: 100, amount: '100' }, { person_id: 101, amount: '250' }, { person_id: 1, amount: '20' }];
  const o = await post('/api/cash/day', { ...body, rows: over }); check('more than a driver holds is listed, with how much more', o.body.ready === false && o.body.doubts.length === 2 && /AED 150\.00 more/.test(o.body.doubts[0].why) && /holds no cash/.test(o.body.doubts[1].why), o.body);
  const o2 = await save('/api/cash/day', { ...body, rows: over }); check('…and is not saved until a person says that it is right', o2.status === 409 && o2.body.doubts.length === 2 && await entries() === 0, o2);
  const t = Date.now(); const ok = await save('/api/cash/day', body); const took = Date.now() - t;
  check(`forty are saved together in under four seconds (${took} ms)`, ok.status === 200 && ok.body.entries.length === N && took < 4000, [took, said(ok)]);
  const [one] = await q(`SELECT * FROM driver_ledger WHERE person_id = 100`); check('each is the ordinary entry: below nought, in cash, with the picture and the name', Number(one.amount) === -100 && one.type_code === 'cash_deposit' && one.settles_via === 'cash' && one.receipt_sha === SHA && one.entered_by === 'ahsan' && one.book === 'cash', one);
  check('…and each has its line in the record of who did what', (await q(`SELECT count(*)::int AS n FROM driver_ledger_audit WHERE action = 'insert'`))[0].n === N);
  const after = await get('/api/cash/day'); check('the day now shows them, and nobody holds cash', after.done.length === N && after.handed_in === 4000 && after.holds === 0, [after.done.length, after.holds]);
  const again = await post('/api/cash/day', { ...body, rows: [{ person_id: 100, amount: '100' }] }); check('a second hand-in the same day is a question', again.body.doubts.length === 1 && /already recorded for that day, by Ahsan/.test(again.body.doubts[0].why), again.body);
  const sure = await save('/api/cash/day', { ...body, rows: [{ person_id: 100, amount: '7' }], sure: [100] }); check('…and saved when somebody says it is right', sure.status === 200 && sure.body.entries.length === 1, sure);
  const later = await post('/api/cash/day', { ...body, day: plus(today, 1) }); check('a day that has not come is refused', later.status === 400, later);
}

console.log('\n2. a receipt with its own number');
{
  const r = await get(`/api/cash/receipts?day=${today}`); const nos = r.receipts.map((x) => x.no);
  check('the numbers run from 1 without a gap, though six saves were turned back', nos.length === N + 1 && nos.every((n, i) => n === i + 1), nos.slice(0, 8));
  check('a receipt says who, how much, when and who took it', r.receipts[0].name === 'Test Driver 100' && r.receipts[0].amount === 100 && r.receipts[0].entered_by === 'ahsan' && r.receipts[0].on === today, r.receipts[0]);
  const single = await save('/api/ledger/entry', { person_id: 101, type_code: 'cash_deposit', amount: 12, effective_on: today, note: 'made up', settles_via: 'cash', receipt_sha: SHA }); check('the single form gives the next number at once', single.body.entry.receipt_no === N + 2, single.body);
  const e = (await get(`/api/ledger/entries?person_id=101`)).entries.find((x) => x.amount === -12); check('…and the number is on the line of the account', e.receipt_no === N + 2, e);
  const back = await save('/api/ledger/entry', { reverses_id: Number(single.body.entry.id), note: 'typed by mistake', amount: 12 }); const p = await get(`/api/cash/receipts?entry=${single.body.entry.id}`);
  check('taken back, the receipt still prints and says so', back.body.ok && p.receipts[0].taken_back_by === 'ahsan' && p.receipts[0].no === N + 2, [said(back), p]);
  const adv = await save('/api/ledger/entry', { person_id: 101, type_code: 'cash_advance', amount: 10, effective_on: today, note: 'made up', settles_via: 'bank', receipt_sha: SHA }); check('an advance has no hand-in receipt', (await get(`/api/cash/receipts?entry=${adv.body.entry.id}`)).error === 'not_found', adv.body);
}

console.log('\n3. a second person for money given to a driver');
let askId;
{
  const big = { person_id: 102, type_code: 'cash_advance', amount: 5000, effective_on: today, note: 'school fees', settles_via: 'cash', receipt_sha: SHA }; const n = await entries();
  const dry = await post('/api/ledger/entry', big); check('the check says that it waits, and how much is the limit', dry.body.waits?.limit === 1000 && /above AED 1,000\.00, so a second person must approve it/.test(dry.body.sentence), dry.body);
  const ask = await save('/api/ledger/entry', big); askId = ask.body.waits?.id; check('saved, it waits and is on no account', ask.body.ok && ask.body.wrote === false && askId > 0 && await entries() === n, ask.body);
  const twice = await save('/api/ledger/entry', big); check('the same again is a question', twice.status === 400 && /already waits for a second person/.test(said(twice)) && twice.body.duplicate, twice.body);
  const no1 = await save('/api/ledger/entry', { ...big, receipt_sha: null }); check('what the ordinary entry refuses is refused here too', no1.status === 400 && /photograph/.test(said(no1)), no1.body);
  const small = await save('/api/ledger/entry', { ...big, amount: 1000, person_id: 103 }); check('at the limit it needs nobody', small.body.wrote === true && await entries() === n + 1, small.body);
  const inn = await post('/api/ledger/entry', { ...big, type_code: 'cash_deposit' }); check('cash that comes in needs nobody', !inn.body.waits && inn.body.ok, inn.body);
  const list = await get('/api/cash/waiting'); check('it is on the list of what waits', list.waiting.length === 1 && list.waiting[0].person_name === 'Test Driver 102' && list.limit === 1000, list);
  const own = await save('/api/cash/answer', { what: 'ask', id: askId, answer: 'approve' }); check('the person who typed it cannot approve it', own.status === 400 && /you typed it yourself/.test(said(own)), own);
  const yes = await save('/api/cash/answer', { what: 'ask', id: askId, answer: 'approve' }, 'haseeb'); const [e] = await q(`SELECT * FROM driver_ledger WHERE person_id = 102 AND type_code = 'cash_advance'`);
  check('approved by another, the ordinary entry is written under the first name', yes.status === 200 && Number(e.amount) === 5000 && e.entered_by === 'ahsan' && e.receipt_sha === SHA, [yes, e]);
  check('…and the account shows who approved it', (await get('/api/ledger/entries?person_id=102')).entries.find((x) => Number(x.id) === Number(e.id)).approved_by === 'haseeb');
  const again = await save('/api/cash/answer', { what: 'ask', id: askId, answer: 'approve' }, 'haseeb'); check('it is answered once', again.status === 409, again);
  const second = await save('/api/ledger/entry', { ...big, person_id: 104, amount: 1000.01 }); const off = await save('/api/cash/answer', { what: 'ask', id: second.body.waits.id, answer: 'refuse' }, 'haseeb'); check('turned down needs a reason', off.status === 400 && /Say why/.test(said(off)), off);
  const back = await save('/api/cash/withdraw', { what: 'ask', id: second.body.waits.id, why: 'typed by mistake' }, 'haseeb'); check('only the one who typed it takes it back', back.status === 400, back);
  const mine = await save('/api/cash/withdraw', { what: 'ask', id: second.body.waits.id, why: 'typed by mistake' }); check('…and nothing was written', mine.status === 200 && await entries('person_id = 104 AND type_code = \'cash_advance\'') === 0, mine);
  /* The limit is of a driver's day (review of 2026-12-28): 1,000 and then 999 went out on one name. */
  const lot = (amount, more = {}) => ({ ...big, person_id: 130, amount, note: 'made up', ...more }); await save('/api/ledger/entry', lot(1000));
  const split = await post('/api/ledger/entry', lot(999, { type_code: 'salary_advance' })); check('a second one for the same driver and day is added to the first, and waits', split.body.waits?.limit === 1000 && /With what one person alone already gave this driver for that day, or asked for, it comes to AED 1,999\.00, above AED 1,000\.00/.test(split.body.sentence), split.body);
  const asked2 = await save('/api/ledger/entry', lot(999, { type_code: 'salary_advance' })); check('…saved, it is on no account', asked2.body.wrote === false && await entries(`person_id = 130 AND type_code = 'salary_advance'`) === 0, asked2.body);
  const other = await post('/api/ledger/entry', lot(999, { effective_on: plus(today, -1) })); const who2 = await post('/api/ledger/entry', lot(999, { person_id: 131 })); check('another day, or another driver, is a sum of its own', !other.body.waits && other.body.ok && !who2.body.waits && who2.body.ok, [other.body.waits, who2.body.waits]);
  await save('/api/ledger/entry', lot(400, { person_id: 132 })); const w1 = await save('/api/ledger/entry', lot(5000, { person_id: 132 })); const w2 = await post('/api/ledger/entry', lot(100, { person_id: 132 })); check('what waits is in the sum', /comes to AED 5,500\.00/.test(w2.body.sentence), w2.body.sentence);
  await save('/api/cash/answer', { what: 'ask', id: w1.body.waits.id, answer: 'approve' }, 'haseeb'); const w3 = await post('/api/ledger/entry', lot(100, { person_id: 132 })); check('…and what a second person approved is not', w3.body.ok && !w3.body.waits, w3.body);
  const back2 = await post('/api/ledger/entry', lot(5000, { person_id: 133, type_code: 'reimbursement' })); check('money given back to a driver waits like any other', back2.body.waits?.limit === 1000, back2.body);
  await save('/api/cash/withdraw', { what: 'ask', id: asked2.body.waits.id, why: 'made up' });
  let err = null; try { await q(`UPDATE ledger_ask SET amount = 1`); } catch (x) { err = x.message; } check('the database lets nobody edit a request', /never edited/.test(err || ''), err);
}

console.log('\n4. what should be in the office cash box');
const box = async () => (await get('/api/cash/box')).boxes[0];
const count = (pieces, more = {}) => save('/api/cash/box/count', { pieces, counted_by: 'Test Clerk', ...more });
{
  let b = await box(); check('a box nobody counted has no figure, and says why', b.should_hold === null && /never counted/.test(b.why) && b.name === 'Office cash box', b);
  const first = await count({ 1000: 4, 100: 5, 0.25: 2 }); check('the first count is kept with nothing to compare it with', first.body.total === 4500.5 && first.body.expected === null && first.body.difference === null, first.body);
  b = await box(); check('the box holds what was counted, and what was recorded before the count is settled by it', b.should_hold === 4500.5 && b.lines.length === 0, b);
  await save('/api/ledger/entry', { person_id: 105, type_code: 'cash_deposit', amount: 300, effective_on: today, note: 'made up', settles_via: 'cash', receipt_sha: SHA });
  await save('/api/ledger/entry', { person_id: 106, type_code: 'cash_advance', amount: 200, effective_on: today, note: 'made up', settles_via: 'cash', receipt_sha: SHA });
  await save('/api/ledger/entry', { person_id: 107, type_code: 'cash_advance', amount: 150, effective_on: today, note: 'made up', settles_via: 'bank', receipt_sha: SHA });
  await save('/api/ledger/entry', { person_id: 108, type_code: 'salary_advance', amount: 90, effective_on: today, note: 'made up', settles_via: 'cash', receipt_sha: SHA });
  b = await box(); check('a hand-in goes in by itself, an advance in cash goes out, one by bank does not', b.came_in === 300 && b.went_out === 290 && b.should_hold === 4510.5 && b.lines.length === 3, b);
  const inn = await save('/api/cash/box/move', { kind: 'put_in', amount: '1,000', on_day: today, what: 'from the owner' }); check('money put in', inn.body.after === 5510.5 && inn.body.before === 4510.5, inn.body);
  const nopic = await post('/api/cash/box/move', { kind: 'paid', amount: '60', on_day: today, what: 'Water for the office' }); check('cash paid out asks for the picture of the paper', nopic.status === 400 && /picture/.test(said(nopic)), nopic);
  const paid = await save('/api/cash/box/move', { kind: 'paid', amount: '60', on_day: today, what: 'Water for the office', paid_to: 'Test Shop', receipt_sha: B }); check('…and then comes out', paid.body.needs_second === false && paid.body.after === 5450.5, paid.body);
  const twin = await post('/api/cash/box/move', { kind: 'paid', amount: '60', on_day: today, what: 'Water again', receipt_sha: B }); check('the same amount the same day is a question', twin.status === 409 && twin.body.ask_duplicate, twin);
  const big = await save('/api/cash/box/move', { kind: 'paid', amount: '1200', on_day: today, what: 'New chairs', receipt_sha: B, invoice_number: 'INV-1' }); check('above the limit it waits, and stays in the box', big.body.needs_second === true && (await box()).should_hold === 5450.5, big.body);
  const mine = await save('/api/cash/answer', { what: 'move', id: big.body.id, answer: 'approve' }); check('…not approved by the one who typed it', mine.status === 400, mine);
  const yes = await save('/api/cash/answer', { what: 'move', id: big.body.id, answer: 'approve' }, 'hossam'); check('…approved by another it comes out', yes.status === 200 && (await box()).should_hold === 4250.5, yes);
  const more = await post('/api/cash/box/move', { kind: 'to_bank', amount: '9000', on_day: today }); check('more than the box should hold is a question', more.status === 409 && more.body.ask_more, more);
  const bank = await save('/api/cash/box/move', { kind: 'to_bank', amount: '4000', on_day: today }); check('taken to the bank', bank.body.after === 250.5, bank.body);
  const off = await count({ 100: 2, 0.5: 1 }); check('a count that is off is not saved without a reason', off.status === 409 && off.body.ask_why && off.body.difference === -50, off.body);
  const why2 = await count({ 100: 2, 0.5: 1 }, { why: 'fifty given as change' }); check('…and is saved with it', why2.body.total === 200.5 && why2.body.expected === 250.5, why2.body);
  b = await box(); check('the box starts again from what was counted', b.should_hold === 200.5 && b.lines.length === 0, b);
  await save('/api/ledger/entry', { person_id: 109, type_code: 'cash_deposit', amount: 40, effective_on: plus(today, -1), note: 'made up', settles_via: 'cash', receipt_sha: SHA });
  b = await box(); check('a hand-in typed after the count for the day before was in the box already', b.should_hold === 200.5 && b.settled.length === 1 && b.settled[0].amount === 40, b);
  /* THE DAY OF THE COUNT ITSELF (review of 2026-12-28): 600 handed in, counted with it inside, typed after. */
  const four = await save('/api/cash/day', { day: today, receipt_sha: SHA, rows: [{ person_id: 135, amount: '60' }], sure: [135] }); b = await box(); const at = b.lines.find((l) => l.amount === 60);
  check('typed after the count for the same day, it counts as after, and the list says where to say otherwise', b.should_hold === 260.5 && /counted that day already\. If the count came after this cash, say so on Office cash box/.test(said(four)), [b.should_hold, said(four)]);
  const seen = await save('/api/cash/box/count', { line: at.key, was_in: true }); b = await box(); check('…a person says that the count came after it, and the box should hold what was counted', seen.status === 200 && /should hold AED 200\.50\. It was AED 260\.50/.test(said(seen)) && b.should_hold === 200.5 && b.lines.length === 0 && b.settled.length === 2, [said(seen), b]);
  check('…once', (await save('/api/cash/box/count', { line: at.key, was_in: true })).status === 409); await save('/api/cash/box/count', { line: at.key, was_in: false }); check('…and it can be said the other way again', (await box()).should_hold === 260.5); await save('/api/cash/box/count', { line: at.key, was_in: true });
  /* WHAT NEVER REACHED THE DESK is not in the day's total: into the bank, or kept back in a last money. */
  const was = await get('/api/cash/day'); await save('/api/ledger/entry', { person_id: 136, type_code: 'cash_deposit', amount: 33, effective_on: today, note: 'made up', settles_via: 'bank', receipt_sha: SHA }); const now = await get('/api/cash/day');
  check('a hand-in into the bank is on the account and not in what the desk was handed', now.handed_in === was.handed_in && now.done.length === was.done.length && now.elsewhere.count === was.elsewhere.count + 1 && now.elsewhere.amount === was.elsewhere.amount + 33, [was.handed_in, now.handed_in, now.elsewhere]);
  const taken = await save('/api/cash/box/undo', { what: 'move', id: paid.body.id, why: 'never happened' }); check('a line from before the count is taken back and the box does not move', taken.status === 200 && /counted after it/.test(said(taken)) && (await box()).should_hold === 200.5, taken);
  const c = await get('/api/cash/box'); check('the count keeps what came in and what went out', c.counts[0].came_in === 1300 && c.counts[0].went_out === 5550 && c.counts[0].last && !c.counts[1].last, c.counts[0]);
  const old = await save('/api/cash/box/undo', { what: 'count', id: c.counts[1].id, why: 'made up' }); check('only the last count can be taken back', old.status === 409, old);
  const whole = await count({ 10: '1.5' }); check('half a note is refused', whole.status === 400, whole);
  const empty = await count({}); check('an empty box is asked about', empty.status === 409 && empty.body.ask_empty, empty);
  let err = null; try { await q(`DELETE FROM cash_box_count`); } catch (x) { err = x.message; } check('the database lets nobody delete a count', /never deleted/.test(err || ''), err);
}

console.log('\n5. cash paid out becomes a cost once');
{
  let d = await get('/api/cash/box'); const chairs = d.moves.find((m) => m.what === 'New chairs'); check('the purchase waits for Finance and is in no cost', chairs.wants_cost && d.wants_cost === 1 && (await q(`SELECT 1 FROM cost_entry`)).length === 0, d.wants_cost);
  const p = await get(`/api/cash/box/purchase?id=${chairs.id}`); check('what it may already be is looked up', p.purchase.amount === 1200 && p.bills.length === 0 && p.costs.length === 0, p);
  const cost = { id: chairs.id, category: 'office_other', belongs_to: 'office', vat: '57.14', supplier: { name: 'Test Furniture', kind: 'other' } }; const types = (await get('/api/costs/form')).types.filter((t) => t.may_type && t.belongs_to.includes('office') && t.line === 'office'); cost.category = types[0].code;
  const novat = await post('/api/cash/box/cost', { ...cost, vat: '' }); check('the VAT is asked for, never guessed', novat.status === 400 && /VAT/.test(said(novat)), novat);
  const dry = await post('/api/cash/box/cost', cost); check('the check goes through the cost book and writes nothing', dry.status === 200 && (await q(`SELECT 1 FROM cost_entry`)).length === 0 && dry.body.needs_second === true, dry.body);
  const ok = await save('/api/cash/box/cost', cost); const [e] = await q(`SELECT net::float AS net, vat::float AS vat, gross::float AS gross, receipt_sha, to_char(bill_date, 'YYYY-MM-DD') AS on, invoice_number FROM cost_entry`);
  check('one step: the cost with the desk’s paper, day and number, and the bill paid in cash', ok.status === 200 && e.gross === 1200 && e.net === 1142.86 && e.receipt_sha === B && e.on === today && e.invoice_number === 'INV-1' && ok.body.payment_id > 0, [said(ok), e]);
  d = await get('/api/cash/box'); check('it waits for nobody now, and the box did not pay twice', d.wants_cost === 0 && d.boxes[0].should_hold === 200.5 && d.moves.find((m) => m.id === chairs.id).cost.entry_id === ok.body.entry_id, d.boxes[0]);
  const twice = await save('/api/cash/box/cost', cost); check('a second cost of the same cash is refused', twice.status === 409 && /already cost/.test(said(twice)), twice);
  const line = await save('/api/cash/box/undo', { what: 'move', id: chairs.id, why: 'made up' }); check('nor is the line taken back from under the cost', line.status === 409, line);
  const sup = (await get('/api/costs/suppliers')).payees?.find((x) => x.name === 'Test Furniture'); check('nothing is owed for it', !sup || close(sup.left, 0), sup);
  const undo = await save('/api/cash/box/cost/undo', { id: chairs.id, why: 'wrong type' }); d = await get('/api/cash/box'); check('undone in one step, it waits for Finance again', undo.status === 200 && d.wants_cost === 1, [said(undo), d.wants_cost]);
  /* TURNED DOWN IN THE COST BOOK, not undone here (review of 2026-12-28): the
     payment stood on, so the next cost of the same cash paid the supplier twice. */
  const paidTo = async () => (await q(`SELECT count(*)::int AS n, coalesce(sum(p.amount), 0)::float AS a FROM supplier_payment p JOIN supplier s ON s.id = p.supplier_id WHERE s.name = 'Test Furniture' AND p.undone_by IS NULL AND p.refused_by IS NULL`))[0];
  const again1 = await save('/api/cash/box/cost', cost); const down = await save('/api/costs/approve', { id: again1.body.entry_id, answer: 'refuse', why: 'wrong type' }, 'haseeb'); d = await get('/api/cash/box');
  check('its cost turned down, the payment from the box is undone with it and the cash waits for Finance again', down.status === 200 && /payment from the cash box is undone too/.test(said(down)) && (await paidTo()).n === 0 && d.wants_cost === 1, [said(down), await paidTo(), d.wants_cost]);
  const again2 = await save('/api/cash/box/cost', cost); check('…and recorded again, the supplier is paid once', again2.status === 200 && (await paidTo()).a === 1200, [said(again2), await paidTo()]);
  await save('/api/cash/box/cost/undo', { id: chairs.id, why: 'wrong type' });
  /* A small one: a cost at once, undone by the cost book’s own second line. */
  const tea = await save('/api/cash/box/move', { kind: 'paid', amount: '21', on_day: today, what: 'Tea and sugar', receipt_sha: B }); const t1 = await save('/api/cash/box/cost', { id: tea.body.id, category: cost.category, belongs_to: 'office', vat: '1' });
  check('a cost with no supplier makes no payment', t1.body.entry_id > 0 && t1.body.payment_id === null, t1.body);
  const t2 = await save('/api/cash/box/cost/undo', { id: tea.body.id, why: 'wrong type' }); check('…and is undone by a second line', t2.status === 200 && (await q(`SELECT 1 FROM cost_entry WHERE reverses_id = $1`, [t1.body.entry_id])).length === 1, t2);
  const own = await save('/api/costs/entry', { category: cost.category, belongs_to: 'office', bill_date: today, net: '20', vat: '1', description: 'typed by Finance itself', no_proof_why: 'made up' }); const q2 = await get(`/api/cash/box/purchase?id=${tea.body.id}`);
  check('a cost Finance typed by itself is offered', q2.costs.length === 1 && q2.costs[0].id === own.body.id, [said(own), q2.costs]);
  const link = await save('/api/cash/box/cost', { id: tea.body.id, how: 'cost', entry_id: own.body.id }); check('…and tied to the cash, no cost added', link.status === 200 && (await q(`SELECT 1 FROM cost_entry WHERE reverses_id IS NULL AND gross = 21`)).length === 2, link);
  const notours = await save('/api/cash/box/cost/undo', { id: tea.body.id, why: 'made up' }); check('what was typed by itself is undone where it was typed', notours.status === 409 && /in the cost book/.test(said(notours)), notours);
  /* A bill that was in the book before the money left. */
  const bill = await save('/api/costs/entry', { category: cost.category, belongs_to: 'office', bill_date: today, net: '100', vat: '5', description: 'paper', invoice_number: 'P-9', supplier: { name: 'Test Paper', kind: 'other' }, no_proof_why: 'made up' });
  const mv = await save('/api/cash/box/move', { kind: 'paid', amount: '45', on_day: today, what: 'Part of the paper bill', receipt_sha: B }); const pb = await get(`/api/cash/box/purchase?id=${mv.body.id}`); const x = pb.bills.find((y) => y.number === 'P-9');
  const pay = await save('/api/cash/box/cost', { id: mv.body.id, how: 'bill', bill: x?.key }); check('cash that pays an open bill adds no cost', pay.status === 200 && /AED 60\.00 of it is left to pay/.test(said(pay)), [said(bill), pb.bills, said(pay)]);
  /* The cost stands, and somebody undoes only its payment on Suppliers: the
     cash is that bill's again, and never a second cost. */
  const ink = await save('/api/cash/box/move', { kind: 'paid', amount: '84', on_day: today, what: 'Ink', receipt_sha: B }); const i1 = await save('/api/cash/box/cost', { id: ink.body.id, category: cost.category, belongs_to: 'office', vat: '4', supplier: { name: 'Test Ink', kind: 'other' } });
  const un = await save('/api/costs/payment/undo', { id: i1.body.payment_id, why: 'made up' }); d = await get('/api/cash/box'); check('its payment undone on Suppliers, the cash waits for Finance again', un.status === 200 && d.moves.find((m) => m.id === ink.body.id).wants_cost, [said(i1), said(un)]);
  const i2 = await save('/api/cash/box/cost', { id: ink.body.id, category: cost.category, belongs_to: 'office', vat: '4' }); check('…a new cost for it is refused, and the bill is named', i2.status === 409 && /Choose the bill/.test(said(i2)), i2);
  const i3 = await save('/api/cash/box/cost', { id: ink.body.id, how: 'bill', bill: `c${i1.body.entry_id}` }); check('…and it pays that bill again, with one cost in the book', i3.status === 200 && (await q(`SELECT 1 FROM cost_entry WHERE gross = 84 AND reverses_id IS NULL`)).length === 1, i3);
  /* The limit is of a day in the box too: the same shop, or the same person. */
  const buy = (amount, paid_to, by) => save('/api/cash/box/move', { kind: 'paid', amount, on_day: today, what: 'Fruit', paid_to, receipt_sha: B, more_ok: true }, by);
  const f1 = await buy('900', 'Test Fruit', 'hossam'); const f2 = await buy('101', 'test fruit', 'shohaib'); check('two purchases at one shop on one day are added up', f1.body.needs_second === false && f2.body.needs_second === true && JSON.stringify(f2.body.checks).includes('already paid to test fruit for that day it comes to AED 1,001.00'), f2.body);
  const f3 = await buy('102', 'Another Shop', 'hossam'); const f4 = await buy('103', 'Another Shop', 'haseeb'); check('and two that one person wrote down', f3.body.needs_second === true && /you already wrote down for that day it comes to AED 1,002\.00/.test(JSON.stringify(f3.body.checks)) && f4.body.needs_second === false, [f3.body.checks, f4.body.checks]);
  await save('/api/cash/withdraw', { what: 'move', id: f2.body.id, why: 'made up' }, 'shohaib'); await save('/api/cash/withdraw', { what: 'move', id: f3.body.id, why: 'made up' }, 'hossam'); for (const f of [f1, f4]) await save('/api/cash/box/undo', { what: 'move', id: f.body.id, why: 'made up' });
  const before = (await box()).should_hold; const direct = await save('/api/costs/payment', { payee: x.payee, paid_on: today, amount: '10', way: 'cash', parts: [{ bill: x.key, amount: '10' }] }); check('a supplier paid in cash on Suppliers comes out of the box by itself', close((await box()).should_hold, before - 10), [said(direct), before, (await box()).should_hold]);
}

console.log('\n6. the bank: one line for several rows');
{
  const [a] = await q(`INSERT INTO bank_account (name, bank, starts_on, added_by) VALUES ('Main account', 'Sample Bank', $1, 'test') RETURNING id`, [M]);
  const [s] = await q(`INSERT INTO bank_statement (account_id, format, file_name, file_sha256, file_bytes, covers_from, covers_to, opening, closing, money_in, money_out, lines, status, loaded_by) VALUES ($1,'csv','made up',repeat('c',64),'\\x00',$2,$3,0,-1200,5500,6700,4,'ok','test') RETURNING id`, [a.id, M, today]);
  const put = async (n, d, amount, words) => Number((await q(`INSERT INTO bank_line (statement_id, account_id, line_no, booked_on, amount, words) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [s.id, a.id, n, d, amount, words]))[0].id);
  const L = { hotel: await put(1, E, 1500, 'HOTEL'), pay: await put(2, E, -6500, 'SALARIES'), cash: await put(3, today, 4000, 'CASH DEP'), pair: await put(4, E, -200, 'TWO') };
  const H = []; for (const n of [900, 600, 70]) H.push(Number((await q(`INSERT INTO hotel_payment (paid_on, amount, bookings, reference, entered_by, settlement_class, covers_from, covers_to) VALUES ($1, $2, 1, $3, 'test', 'on_account', $1, $1) RETURNING id`, [E, n, `H${n}`]))[0].id));
  const [v] = await q(`SELECT id FROM pay_rule_version LIMIT 1`); const run = (await q(`INSERT INTO pay_run (month, version_id, prepared_by, approved_by, approved_at) VALUES ($1, $2, 'test', 'other', now()) RETURNING id`, [M, v.id]))[0].id;
  const [co] = await q(`INSERT INTO bank_file_company (employer_no, route_code, note, entered_by) VALUES ('0000000000000', '000000000', 'made up', 'test') RETURNING id`);
  const [f] = await q(`INSERT INTO bank_file (run_id, file_no, company_id, layout, who, people, total, sealed, sha256, made_by, made_at) VALUES ($1, 1, $2, 'sif', 'everybody', 2, 6500, 'a1:x', repeat('d',64), 'test', $3::date + time '12:00') RETURNING id`, [run, co.id, E]);
  const lines = await get(`/api/costs/bank?month=${M}`); const pay = lines.suggested.find((l) => l.words === 'SALARIES'); check('the salary file is one row with its number and total, and is suggested', pay?.suggestion.target === `f${f.id}` && /^Salary bank file 1 of .* 2 drivers$/.test(pay.suggestion.words), pay || lines.none);
  const h = await get(`/api/costs/bank/line?id=${L.hotel}`); check('two hotel payments that add up to the line are found', h.adds_up?.map((x) => x.target).sort().join() === [String(H[0]), String(H[1])].sort().join(), h.adds_up);
  const rows = [{ kind: 'hotel', target: String(H[0]) }, { kind: 'hotel', target: String(H[1]) }];
  const off = await save('/api/costs/bank/match', { matches: [{ line_id: L.hotel, rows: [rows[0], { kind: 'hotel', target: String(H[2]) }] }] }); check('rows that do not add up need a reason', off.status === 409 && off.body.ask_why && off.body.difference === 530, off);
  const ok = await save('/api/costs/bank/match', { matches: [{ line_id: L.hotel, rows }] }); let b = await get(`/api/costs/bank?month=${M}`); const m = b.matched.find((x) => x.id === L.hotel);
  check('one line is two rows of ours, and is one line on the page', ok.status === 200 && b.lines.matched === 1 && b.lines.total === 3 && m.parts.length === 2 && m.difference === 0, [said(ok), b.lines, m]);
  const again = await get(`/api/costs/bank/line?id=${L.pay}`); check('neither row is offered to another line', !again.choices.some((c) => c.kind === 'hotel'), again.choices);
  const off2 = await save('/api/costs/bank/unmatch', { line_id: L.hotel, why: 'made up' }); b = await get(`/api/costs/bank?month=${M}`); check('undoing puts all of them back', off2.body.rows === 2 && b.lines.matched === 0 && (await get(`/api/costs/bank/line?id=${L.hotel}`)).choices.filter((c) => c.kind === 'hotel').length === 3, [said(off2), b.lines]);
  const c = await get(`/api/costs/bank/line?id=${L.cash}`); const mine = c.choices.find((x) => x.target[0] === 'b'); check('cash the office took to the bank is met by its line', c.line.suggestion?.target === mine?.target && /office took to the bank/.test(mine.words), c);
  const put2 = await save('/api/costs/bank/match', { matches: [{ line_id: L.cash, kind: 'cash', target: mine.target }] }); const mv = (await get('/api/cash/box')).moves.find((x) => x.kind === 'to_bank'); check('…and the box says when the bank showed it', put2.status === 200 && mv.bank_on === today, [said(put2), mv]);
  const gone = await save('/api/cash/box/undo', { what: 'move', id: mv.id, why: 'made up' }); check('…so it is not taken back from under the match', gone.status === 409 && /Bank match/.test(said(gone)), gone);
  check('a cost paid in cash is not offered to the bank', !(await get(`/api/costs/bank/line?id=${L.pair}`)).choices.some((x) => x.kind === 'cost' && x.amount === -21));
  check('two sets that add up are no answer', addsUp(10, [{ kind: 'hotel', target: '1', amount: 4, on: 'x' }, { kind: 'hotel', target: '2', amount: 6, on: 'y' }, { kind: 'hotel', target: '3', amount: 6, on: 'z' }]) === null);
}

console.log('\n7. who had a card machine');
{
  const D = (n) => plus(today, -n);
  await q(`INSERT INTO card_import (id, read_at, rows_read, rows_kept, day_from, day_to, status) VALUES (1, now(), 6, 6, $1, $2, 'ok')`, [D(20), today]);
  const pay = (n, day, t, amount, eid = null) => q(`INSERT INTO card_payment (import_id, row_no, txn_day, fleet_id, terminal_id, amount, emirates_id) VALUES (1, $1, $2, 'ecosine', $3, $4, $5)`, [n, day, t, amount, eid]);
  await pay(1, D(3), 'TT-1', 30); await pay(2, D(2), 'TT-1', 20); await pay(3, D(2), 'TT-1', 15, '784199000000001'); await pay(4, D(9), 'TT-1', 5); await pay(5, D(2), 'TT-2', 8);
  await q(`INSERT INTO card_id_link (emirates_id, person_id, decided_by) VALUES ('784199000000001', 110, 'test')`);
  let l = await get('/api/card/machines'); check('each machine with payments of nobody is listed, with whom the sheet names on it', l.machines.length === 2 && l.open === 4 && l.machines[0].terminal_id === 'TT-1' && l.machines[0].open === 3 && l.machines[0].sheet[0].name === 'Test Driver 110', l);
  const dry = await post('/api/card/machine', { terminal_id: 'TT-1', person_id: 111, from_day: D(3), to_day: D(2) }); check('the check says how many payments change hands and how many stay', dry.body.moves === 2 && dry.body.stays === 1 && dry.body.net === 50, dry.body);
  const ok = await save('/api/card/machine', { terminal_id: 'TT-1', person_id: 111, from_day: D(3), to_day: D(2) }); l = await get('/api/card/machines'); check('saved, only this machine’s payments of those days have a driver', ok.status === 200 && l.open === 2 && l.machines.find((m) => m.terminal_id === 'TT-1').open === 1, [said(ok), l.open]);
  const sum = await get('/api/card/summary'); check('the summary counts them as placed by the machine', sum.totals.by_machine_payments === 2 && sum.totals.no_driver_payments === 2 && close(sum.totals.placed + sum.totals.no_driver + sum.totals.unplaced, sum.totals.net), sum.totals);
  const c = await get('/api/card/driver?person=111'); check('…and the driver’s own list has them', JSON.stringify(c).includes('TT-1') && c.placed_by?.machine === 2, c);
  const over = await save('/api/card/machine', { terminal_id: 'TT-1', person_id: 112, from_day: D(2), to_day: D(1) }); check('two drivers on one machine the same day is refused', over.status === 409 && /already written down/.test(said(over)), over);
  await save('/api/card/machine', { terminal_id: 'TT-2', person_id: 111, from_day: D(5) }); const next = await save('/api/card/machine', { terminal_id: 'TT-2', person_id: 112, from_day: D(1) }); l = await get('/api/card/machines'); const h = l.machines.find((m) => m.terminal_id === 'TT-2').holds;
  check('the next driver ends the one who still had it, the day before', next.status === 200 && h.length === 2 && h[1].to_day === D(2) && h[0].to_day === null, h);
  const undo = await save('/api/card/machine', { undo: ok.body.id, why: 'wrong driver' }); check('taken back, the payments are nobody’s again', undo.body.moves === 2 && (await get('/api/card/machines')).machines.find((m) => m.terminal_id === 'TT-1').open === 3, undo);
}

console.log('\n8. Month close and the to-do list');
{
  /* CASH OF THE MONTH IN NO COST, AND WHAT WAITS (review of 2026-12-28): the check looked for a count alone. */
  const cashCheck = async () => (await get(`/api/costs/month?month=${M}`)).checks.find((x) => x.key === 'cashbox'); const late = { on_day: E, receipt_sha: B, kind: 'paid' };
  const b1 = await save('/api/cash/box/move', { ...late, amount: '40', what: 'Water in the month' }); let n = await cashCheck();
  check('a purchase of the month in no cost holds the close, with its amount and its page', n.state === 'open' && n.may_leave === false && n.count === 1 && /^1 purchase from the office cash, AED 40\.00, is in no cost yet, on Office cash box\./.test(n.says) && /After the month closes nobody can/.test(n.must) && n.href === 'cash-box', [said(b1), n]);
  const b2w = await save('/api/cash/box/move', { ...late, amount: '2000', what: 'A desk of the month', more_ok: true }); const b3w = await save('/api/ledger/entry', { person_id: 134, type_code: 'cash_advance', amount: 3000, effective_on: E, note: 'made up', settles_via: 'cash', receipt_sha: SHA }); n = await cashCheck();
  check('so does what waits for a second person, each by its own page', n.count === 3 && n.may_leave === false && /1 payment out of the office cash, AED 2,000\.00, waits for a second person, on Office cash box\./.test(n.says) && /1 advance or payment to drivers, AED 3,000\.00, waits for a second person, on Advance or deduction\./.test(n.says), n);
  /* Closed all the same: the cash may not pay a bill in that month any more. */
  const [bill9] = (await get(`/api/cash/box/purchase?id=${b1.body.id}`)).bills; await q(`INSERT INTO period_lock_event (month, action, by_whom, why) VALUES ($1::date, 'closed', 'test', 'made up')`, [M]);
  const late9 = await save('/api/cash/box/cost', { id: b1.body.id, how: 'bill', bill: bill9.key }); check('a purchase of a closed month writes no payment into it', late9.status === 409 && /closed/.test(said(late9)), said(late9)); await q(`INSERT INTO period_lock_event (month, action, by_whom, why) VALUES ($1::date, 'reopened', 'test', 'made up')`, [M]);
  await save('/api/cash/withdraw', { what: 'move', id: b2w.body.id, why: 'made up' }); await save('/api/cash/withdraw', { what: 'ask', id: b3w.body.waits.id, why: 'made up' }); await save('/api/cash/box/undo', { what: 'move', id: b1.body.id, why: 'made up' });
  let c = await get(`/api/costs/month?month=${M}`); let k = c.checks.find((x) => x.key === 'cashbox'); check('the office cash is a check of its own, met by a count after the last day', k?.state === 'done' && /was counted on .* by Test Clerk/.test(k.says) && c.not_checked.length === 0, k);
  check('a difference is in the sentence with its reason', /AED 50\.00 less than it should hold: fifty given as change\./.test(cashWords([{ name: 'Office cash box', count: { counted_on: E, counted_by: 'Test Clerk', total: 10, difference: -50, why: 'fifty given as change.' } }], E)));
  let t = await todoItems(q, { today, month: today.slice(0, 7) }); const keys = () => t.map((x) => x.key).sort().join(); check('nothing about a box that was counted today', !t.some((x) => x.key.startsWith('cash:box-')), t);
  check('a purchase with no cost waits for Finance, card payments for the desk and HR', t.find((x) => x.key === 'cash:cost').count === 1 && t.find((x) => x.key === 'cash:card').owners.join() === 'CLK,FIN,HRO' && t.find((x) => x.key === 'cash:card').href_for.HRO[0] === 'same-person' && t.filter((x) => /^cash:card/.test(x.key)).length === 1, keys());
  check('no name and no amount in any of them', t.every((x) => !/AED|Test Driver|\d{5}/.test(x.text) && /\.$/.test(x.text)), t.map((x) => x.text));
  const set = await save('/api/cash/box/setting', { per_fleet: true, why: 'two offices' }); const b = await get('/api/cash/box'); check('a box for each fleet starts with no figure', set.status === 200 && b.boxes.length === 2 && b.boxes.every((x) => x.should_hold === null), [said(set), b.boxes]);
  c = await get(`/api/costs/month?month=${M}`); k = c.checks.find((x) => x.key === 'cashbox'); check('…and the month asks for both to be counted', k.state === 'open' && k.count === 2 && k.may_leave === true, k);
  t = await todoItems(q, { today, month: today.slice(0, 7) }); check('…and so does the to-do list', t.find((x) => x.key === 'cash:box-first').count === 2, keys());
  await save('/api/cash/box/count', { box: 'ecosine', pieces: { 100: 1 }, counted_by: 'Test Clerk' }); await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id) VALUES ('bolt', 'b120', 'ecosine')`);
  await save('/api/ledger/entry', { person_id: 120, type_code: 'cash_deposit', amount: 5, effective_on: today, note: 'made up', settles_via: 'cash', receipt_sha: SHA }); await save('/api/ledger/entry', { person_id: 121, type_code: 'cash_deposit', amount: 6, effective_on: today, note: 'made up', settles_via: 'cash', receipt_sha: SHA });
  const b2 = await get('/api/cash/box'); check('a hand-in goes to the box of the driver’s fleet; one with no fleet is listed apart', b2.boxes.find((x) => x.box === 'ecosine').should_hold === 105 && b2.no_box.some((x) => x.amount === 6), [b2.boxes, b2.no_box]);
  check('a one-fleet reader has none of these', (await todoItems(q, { today, fleet: 'egari' })).length === 0);
}
w.stop?.();
done();
