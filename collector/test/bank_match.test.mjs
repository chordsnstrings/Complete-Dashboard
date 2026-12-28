/* The bank's lines and what each one is, on a real database engine
   (api/bank_book.js, sql/schema_v171.sql). Files are made up by the published
   rules of each format: no file from a real bank has been seen.

   PROVED BY TAKING IT OUT (run 2026-12-25), each put back after:
     · the overlap check: "a day already in is never read again" fails;
     · the file print: "the same file twice" fails;
     · propose() taking the first of two equal rows: "two payouts of one amount
       are no suggestion" fails;
     · bankHas() answering from a payout's amount and not from a match: "a
       suggestion is not enough" fails;
     · payoutMatches()' second look: "Bolt's own list" fails;
     · the reason for a difference: "another amount" fails.
     · service_payment or 'charging_advance' out of registerSql: "are
       suggested" and "adds up from its two rows" fail (2026-12-28).
   SECTION 5 is the review of the same day. Against api/bank_book.js as it was,
   every check in it fails but the first of the year: 4,000 lines took 10 seconds. */
import { company, counter, close, why, plus, M, E } from './company_money_world.mjs';
import { payoutMatches, propose } from '../api/bank_book.js';

const { check, done } = counter();
const w = await company(); const { get, save, post, file, q } = w;
const buf = (s) => Buffer.from(s, 'utf8'); const ym = (d) => d.replaceAll('-', '').slice(2);
const mt = (from, open, close_, lines, acc = 'AE000000000000000001234') => buf(`:20:T\n:25:${acc}\n:60F:${open < 0 ? 'D' : 'C'}${ym(plus(from, -1))}AED${String(Math.abs(open).toFixed(2)).replace('.', ',')}\n${lines.map(([d, a, t], i) => `:61:${ym(d)}${a > 0 ? 'C' : 'D'}${Math.abs(a).toFixed(2).replace('.', ',')}NTRFR${i}\n:86:${t}`).join('\n')}\n:62F:C${ym(lines.at(-1)[0])}AED${close_.toFixed(2).replace('.', ',')}\n`);
const day = (n) => plus(M, n - 1);
/* What our side has: two Uber payouts, two equal Bolt ones and one the ledger
   alone shows, a hotel's payment, a supplier's payment, a bank charge. */
for (const [p, f, id, d, a] of [['uber', 'ecosine', 'U1', day(2), 500], ['uber', 'egari', 'U2', day(2), 300], ['bolt', 'ecosine', 'B1', day(9), 70], ['bolt', 'egari', 'B2', day(9), 70]]) await q(`INSERT INTO platform_payout (platform, fleet_id, payout_ext_id, paid_on, amount, currency, method, source) VALUES ($1,$2,$3,$4,$5,'AED','bank','made up')`, [p, f, id, d, a]);
await q(`INSERT INTO platform_balance_day (platform, fleet_id, day, payout, currency) VALUES ('bolt','ecosine',$1,88.5,'AED')`, [day(16)]);
const fee = await save('entry', { category: 'bank_charges', belongs_to: 'office', bill_date: day(20), service_from: M, service_to: E, net: '12', vat: '0.6', description: 'made up', no_proof_why: 'made up' });
const LINES = [[day(3), 500, 'UBER BV'], [day(3), 295, 'UBER BV LESS FEE'], [day(10), 70, 'BOLT'], [day(17), 88.5, 'BOLT'], [day(20), -12.6, 'CHARGES'], [day(21), 1000, 'CASH DEP'], [day(22), -40, 'TT SAMPLE']];
const total = LINES.reduce((a, l) => a + l[1], 0);

console.log('\n1. loading a statement');
let acc;
{
  let b = await get('/api/costs/bank'); check('before any file the page knows that none was ever loaded', b.ever === 0 && b.accounts.length === 0 && b.lines.total === 0, b);
  const pay0 = await get(`/api/finance/payouts?from=${M}&to=${E}`); check('…and Settlements received claims nothing', pay0.bank_statements === 0 && pay0.payouts.length === 5 && pay0.payouts.every((p) => p.bank === null), pay0.payouts?.[0]);
  const a = await save('bank/account', { name: 'Main account', bank: 'Sample Bank', number: 'AE00 0000 0000 0000 0001 234', starts_on: M }); acc = a.body.id;
  const [kept] = await q('SELECT * FROM bank_account'); check('an account is added, and only its last four characters are kept', a.status === 200 && !JSON.stringify(kept).includes('AE0000') && kept.last4 === '1234', kept);
  const good = mt(M, 100, 100 + total, LINES);
  const wrong = await file('bank/statement', good, { name: 'x.sta', account_id: acc, dry_run: true, step: 'read' }); check('it is read and says what is in it before anything is saved', wrong.status === 200 && wrong.body.reading.lines === 7 && close(wrong.body.reading.closing, 100 + total) && (await q('SELECT 1 FROM bank_statement')).length === 0, wrong);
  const off = await file('bank/statement', mt(M, 100, 100 + total + 1, LINES), { name: 'off.sta', account_id: acc, dry_run: true, step: 'read' }); check('one that does not add up is refused', off.status === 400 && /does not add up/.test(why(off)), off);
  const kept2 = await file('bank/statement', mt(M, 100, 100 + total + 1, LINES), { name: 'off.sta', account_id: acc, dry_run: false }); check('…a refused file that somebody meant to save is kept with its reason, and nothing in it is used', kept2.body.refused_id && (await q('SELECT 1 FROM bank_line')).length === 0, kept2);
  const others = await file('bank/statement', mt(M, 100, 100 + total, LINES, 'AE999999999999999999999'), { name: 'o.sta', account_id: acc, dry_run: true, step: 'read' }); check('a file for another account is refused', others.status === 400 && /ends in 9999/.test(why(others)), others);
  const ok = await file('bank/statement', good, { name: 'nov.sta', account_id: acc, dry_run: false }); check('it is saved', ok.body.step === 'done' && ok.body.id && (await q('SELECT 1 FROM bank_line')).length === 7, ok);
  const two = await file('bank/statement', good, { name: 'again.sta', account_id: acc, dry_run: true }); check('the same file twice is refused', two.status === 409 && two.body.duplicate_of === ok.body.id, two);
  const over = await file('bank/statement', mt(day(20), 5, 6, [[day(25), 1, 'X']]), { name: 'over.sta', account_id: acc, dry_run: true, step: 'read' }); check('a day already in is never read again', over.status === 400 && /overlaps "nov\.sta"/.test(why(over)), over);
  const next = await file('bank/statement', mt(day(23), 5, 6, [[day(24), 1, 'X']]), { name: 'next.sta', account_id: acc, dry_run: true, step: 'read' }); check('one that opens with another balance than the last closed with is refused', next.status === 400 && /They must be the same/.test(why(next)), next);
  let err = null; try { await q(`UPDATE bank_line SET amount = 1`); } catch (x) { err = x.message; } check('the database lets nobody edit a bank line', /never edited/.test(err || ''), err);
  let e2 = null; try { await q(`INSERT INTO bank_statement (account_id, format, file_name, file_sha256, file_bytes, covers_from, covers_to, opening, closing, money_in, money_out, lines, status, loaded_by) VALUES ($1,'csv','x',repeat('c',64),'\\x00','2020-01-01','2020-01-31',1,5,1,0,1,'ok','ahsan')`, [acc]); } catch (x) { e2 = x.message; } check('…nor keep a statement that does not add up', !!e2, e2);
}

console.log('\n2. a CSV file: a person says which column is which');
{
  const csv = buf(`Date,Description,Debit,Credit\n${day(24)},Test,,10.00\n${day(25)},Fee,2.00,\n`); const base = { name: 'n.csv', account_id: acc };
  const c = await file('bank/statement', csv, { ...base, dry_run: true }); check('first it asks which column is which, and guesses', c.body.step === 'columns' && c.body.file.map.in === 3 && c.body.file.map.out === 2 && c.body.file.sample.length > 0, c.body.file);
  const map = { date: 0, words: 1, out: 2, in: 3 }; const end = 100 + total;
  const r = await file('bank/statement', csv, { ...base, map, opening: String(end), closing: String(end + 9), covers_from: day(23), covers_to: E, dry_run: true, step: 'read' }); check('…two balances that do not fit are refused', r.status === 400 && /does not add up/.test(why(r)), r);
  const ok = await file('bank/statement', csv, { ...base, map, opening: String(end), closing: String(end + 8), covers_from: day(23), covers_to: E, dry_run: false }); check('…and with the two the bank printed it is saved', ok.body.step === 'done' && ok.body.reading.lines === 2, ok);
  const [s] = await q(`SELECT column_map FROM bank_statement WHERE format = 'csv'`); check('the columns the person confirmed are kept with the file', s.column_map.date === 0 && s.column_map.in === 3, s);
}

console.log('\n3. what each line is');
const line = (b, t, a) => [...b.suggested, ...b.none].find((l) => l.words === t && (a == null || close(l.amount, a)));
{
  let b = await get(`/api/costs/bank?month=${M}`);
  check('every line is on one list or the other', b.lines.total === 9 && b.lines.matched === 0 && b.lines.suggested + b.lines.none === 9, b.lines);
  check('the same amount in the right days, once: suggested', line(b, 'UBER BV').suggestion?.target === 'uber:ecosine:U1' && line(b, 'CHARGES').suggestion?.kind === 'cost', line(b, 'UBER BV'));
  check('two payouts of one amount are no suggestion', line(b, 'BOLT', 70).suggestion === null && line(b, 'BOLT', 70).could_be.exact === 2, line(b, 'BOLT', 70));
  check('near in amount is a question, not a suggestion', line(b, 'UBER BV LESS FEE').suggestion === null && close(line(b, 'UBER BV LESS FEE').could_be.difference, -5), line(b, 'UBER BV LESS FEE'));
  let pay = await get(`/api/finance/payouts?from=${M}&to=${E}`); const P = (id) => pay.payouts.find((p) => p.payout_ext_id === id);
  check('a suggestion is not enough: Settlements received still says no', P('U1').bank.has === false && P('U1').bank.looked === true, P('U1'));
  const sug = b.suggested.map((l) => ({ line_id: l.id, kind: l.suggestion.kind, target: l.suggestion.target }));
  const all = await save('bank/match', { matches: sug, suggested: true }); b = await get(`/api/costs/bank?month=${M}`); pay = await get(`/api/finance/payouts?from=${M}&to=${E}`);
  check('a person confirms them together', all.body.matched === sug.length && b.lines.matched === sug.length && b.lines.total === 9, [all, b.lines]);
  check('now the bank has that payout, with its day', P('U1').bank.has === true && P('U1').bank.on === day(3) && P('U2').bank.has === false, [P('U1').bank, P('U2').bank]);
  const less = line(b, 'UBER BV LESS FEE'); const ask = await save('bank/match', { matches: [{ line_id: less.id, kind: 'payout', target: 'uber:egari:U2' }] }); check('another amount is matched only with a reason', ask.status === 409 && ask.body.ask_why === true && close(ask.body.difference, -5), ask);
  await save('bank/match', { matches: [{ line_id: less.id, kind: 'payout', target: 'uber:egari:U2', why: 'the bank kept a fee' }] }); b = await get(`/api/costs/bank?month=${M}`); const u = b.platforms.find((p) => p.key === 'uber');
  check('…and the difference stays in sight', close(u.said, 800) && close(u.bank, 795) && close(u.difference, -5) && u.not_found === 0, u);
  const bolt = line(b, 'BOLT', 70); const near = await get(`/api/costs/bank/line?id=${bolt.id}`); check('a line shows what it may be, nearest first', near.choices.filter((c) => close(c.difference, 0)).length === 2 && near.named.length > 4, near);
  await save('bank/match', { matches: [{ line_id: bolt.id, kind: 'payout', target: 'bolt:egari:B2' }] });
  const twice = await save('bank/match', { matches: [{ line_id: bolt.id, kind: 'payout', target: 'bolt:ecosine:B1' }] }); check('one line has one match', twice.status === 409, twice);
  const cash = line(b, 'CASH DEP'); const other = await save('bank/match', { matches: [{ line_id: cash.id, kind: 'payout', target: 'bolt:egari:B2', why: 'made up' }] }); check('…and one payout answers one line', other.status === 409, other);
  await save('bank/match', { matches: [{ line_id: cash.id, kind: 'cash', why: 'three days of cash' }] }); b = await get(`/api/costs/bank?month=${M}`); check('cash put into the bank is named by a person', close(b.cash.banked, 1000), b.cash);
  const tt = line(b, 'TT SAMPLE'); const nm = await save('bank/match', { matches: [{ line_id: tt.id, kind: 'named', named: 'loan', why: '' }] }); check('naming a line needs its reason', nm.status === 400, nm);
  await save('bank/match', { matches: [{ line_id: tt.id, kind: 'named', named: 'loan', why: 'car loan' }] }); const st = await w.statement(); check('…and is no cost', !/car loan/.test(JSON.stringify(st)) && close(st.operating_costs.lines.find((l) => l.key === 'fees').value, -12.6), st.operating_costs.lines.find((l) => l.key === 'fees'));
  await q(`INSERT INTO platform_payout (platform, fleet_id, payout_ext_id, paid_on, amount, currency, method, source) VALUES ('bolt','ecosine','B3',$1,88.5,'AED','bank','made up')`, [day(17)]); pay = await get(`/api/finance/payouts?from=${M}&to=${E}`);
  check('Bolt\u2019s own list names the settlement days later: the match made on its balance still holds', P('B3')?.bank.has === true && pay.payouts.filter((p) => close(Number(p.amount), 88.5)).length === 1, P('B3'));
  const un = await save('bank/unmatch', { line_id: bolt.id, why: 'it was the other fleet' }); b = await get(`/api/costs/bank?month=${M}`); check('undone: back on the list, and the old match is kept with its reason', un.status === 200 && !!line(b, 'BOLT', 70) && b.undone[0].undone_why === 'it was the other fleet' && b.lines.total === 9, b.undone);
  const fee1 = await save('reverse', { id: fee.body.id, why: 'made up' }); check('a cost the bank shows is not undone from under its line', fee1.status === 409 && /Undo that match first/.test(why(fee1)), fee1);
  await q(`INSERT INTO hotel_payment (settlement_class, covers_from, covers_to, amount, paid_on, reference, entered_by, bookings) VALUES ('on_account',$1::date,$1::date,10,$2::date,'H-1','ahsan',1)`, [M, day(24)]).catch((e) => console.log(e.message));
  let hl = line(await get(`/api/costs/bank?month=${M}`), 'Test'); check('a hotel\u2019s payment is suggested', hl?.suggestion?.kind === 'hotel', hl); await save('bank/match', { matches: [{ line_id: hl.id, kind: 'hotel', target: hl.suggestion.target }] });
  await q(`UPDATE hotel_payment SET paid_on = paid_on - 200`).catch((e) => console.log(e.message)); b = await get(`/api/costs/bank?month=${M}`); check('a row of ours that is gone after it was matched is said', b.matched.find((m) => m.kind === 'hotel')?.gone === true && b.matched.filter((m) => m.gone).length === 1, b.matched);
}

console.log('\n4. taking a statement out');
{
  const s = (await get(`/api/costs/bank?month=${M}`)).statements.find((x) => x.file_name === 'nov.sta'); const r = await save('bank/statement/withdraw', { id: s.id, why: 'wrong account' }); const pay = await get(`/api/finance/payouts?from=${M}&to=${E}`);
  check('its matches are undone with it, and Settlements received takes its word back', r.status === 200 && r.body.matches > 0 && pay.payouts.every((p) => p.bank.has === false), [r, pay.payouts.map((p) => p.bank)]);
  const again = await file('bank/statement', mt(M, 100, 100 + total, LINES), { name: 'nov.sta', account_id: acc, dry_run: false }); check('…and the same file can be loaded again', again.body.step === 'done', again);
}

console.log('\n5. what the review found (2026-12-25)');
{
  const two = (await save('bank/account', { name: 'Second account', bank: 'Sample Bank', starts_on: M })).body.id; const at = (bytes, account_id) => file('bank/statement', bytes, { name: 'r.sta', account_id, dry_run: true, step: 'read' });
  const mine = await at(mt(M, 0, 5, [[day(2), 5, 'X']]), two); check('a file that names another account on the list is refused, also where no number was typed', mine.status === 400 && /This file is for Main account/.test(why(mine)), mine);
  const local = (await save('bank/account', { name: 'Third account', bank: 'Sample Bank', number: 'AE00 0331 2345 6789 0123 456', starts_on: M })).body.id;
  const no = await at(mt(M, 0, 5, [[day(2), 5, 'X']], 'BANKAEAD/7890123456'), local); check('the IBAN was typed and the file writes a shorter number with the same end: it is read, and the page says to check it', no.status === 200 && no.body.reading.account_known === false && no.body.reading.account_by_last4 === true && no.body.reading.account_last4 === '3456', no);
  const exact = await at(mt(M, 0, 5, [[day(2), 5, 'X']], 'AE000331234567890123456/AED'), local); check('\u2026and one that writes the IBAN names this account', exact.body.reading?.account_known === true && exact.body.reading.account_by_last4 === false, exact);
  /* The bank dates its opening balance on the first day itself. */
  const a = await file('bank/statement', mt(M, 0, 5, [[day(2), 5, 'X']], 'AE000331234567890123456').toString().replace(/:62F:C\d{6}/, `:62F:C${ym(day(9))}`), { name: 'one.sta', account_id: local, dry_run: false });
  const bytes = buf(mt(M, 5, 6, [[day(12), 1, 'Y']], 'AE000331234567890123456').toString().replace(/:60F:C\d{6}/, `:60F:C${ym(day(10))}`)); const b = await at(bytes, local);
  check('a statement whose opening balance is dated its first day leaves no day out after the one before it', a.body.step === 'done' && a.body.reading.to === day(9) && b.body.reading?.from === day(10), [a.body, b.body]);
  const m = { kind: 'payout', target: 'uber:ecosine:GONE', said_amount: 500, said_on: day(2) }; const other = { target: 'uber:ecosine:U9', amount: 500, on: day(3) };
  check('a withdrawn Uber payout does not hand its match to another of the same amount; Bolt\u2019s day still finds its settlement', payoutMatches([m], [other]).size === 0 && payoutMatches([{ ...m, target: `bolt:ecosine:ledger:${day(2)}` }], [{ ...other, target: 'bolt:ecosine:B9' }]).size === 1);
  /* End of service and a charging advance were on no side of ours (review of 2026-12-28). */
  const led = (code, amount) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by) SELECT 1, 'Test Driver One', 'made up', $1::date, code, direction, book, $3::numeric * direction, 'made up', 'bank', 'ahsan' FROM ledger_type WHERE code = $2 RETURNING id`, [day(18), code, amount]);
  await led('charging_advance', 351); const [po] = await led('pay_out', 1003); const svc = async (paid, yes) => (await q(`INSERT INTO service_payment (person_id, last_day, service_amount, leave_days, leave_amount, paid, paid_on, bank_ref, worked_out, entered_by, approved_by, approved_at) VALUES (1, $1::date, $2::numeric, 0, 0, $2::numeric, $1::date, 'made up', '{}', 'ahsan', $3::text, CASE WHEN $3::text IS NOT NULL THEN now() END) RETURNING id`, [day(18), paid, yes ? 'haseeb' : null]))[0].id;
  const s1 = await svc(2107, true); await svc(913, true); await svc(777, false); await file('bank/statement', mt(M, 5148, 0, [[day(18), -351, 'CHARGE ADV'], [day(18), -3110, 'LAST MONEY'], [day(19), -913, 'END OF SERVICE'], [day(19), -774, 'NOT YET']], 'AE000000000000000009999'), { name: 'two.sta', account_id: two, dry_run: false });
  const bk = await get(`/api/costs/bank?month=${M}`); check('a charging advance and an end of service paid by bank are suggested', line(bk, 'CHARGE ADV')?.suggestion?.kind === 'pay' && /^End of service paid to a driver/.test(line(bk, 'END OF SERVICE')?.suggestion?.words || ''), [line(bk, 'CHARGE ADV'), line(bk, 'END OF SERVICE')]);
  const lm = await get(`/api/costs/bank/line?id=${line(bk, 'LAST MONEY').id}`); check('a last money, one transfer of pay and end of service, adds up from its two rows', JSON.stringify((lm.adds_up || []).map((r) => r.target).sort()) === JSON.stringify([`l${po.id}`, `s${s1}`]), lm.adds_up);
  const wait1 = await get(`/api/costs/bank/line?id=${line(bk, 'NOT YET').id}`); check('one that waits for a second person is none, and no row names the driver', !wait1.choices.some((r) => close(r.amount, -777)) && !/Test Driver/.test(JSON.stringify([bk, lm, wait1])), wait1.choices);
  const e5 = await save('entry', { category: 'bank_charges', belongs_to: 'office', bill_date: day(18), service_from: M, service_to: E, net: '740', vat: '37', description: 'made up', no_proof_why: 'made up' }); const could = async () => (await get(`/api/costs/bank/line?id=${line(bk, 'NOT YET').id}`)).choices.some((r) => r.kind === 'cost' && r.target === String(e5.body.id));
  const as1 = await could(); await q(`INSERT INTO service_month (month, people, without, opening, found, settled, closing, cost, cost_entry_id, recorded_by) VALUES ($1::date, 1, 0, 0, 0, 0, 777, 777, $2, 'ahsan')`, [M, e5.body.id]); check('what a month added to end of service is no payment, so the bank is not asked for it', as1 === true && await could() === false, as1);
  const N = 4000; const lines = Array.from({ length: N }, (_, i) => ({ id: i, account_id: 1, booked_on: plus(M, i % 365), amount: 100 + i + 0.5 })); const regs = Array.from({ length: N }, (_, i) => ({ kind: 'payout', target: `uber:ecosine:${i}`, on: plus(M, i % 365), fleet_id: 'ecosine', amount: 100 + i + (i % 3) * 0.5, words: 'x' }));
  const t0 = Date.now(); const out = propose(lines, regs, new Map([['1', { fleet_id: null }]])); const ms = Date.now() - t0;
  check('a year of lines: each finds its own row', out.filter((l) => l.suggestion).length === regs.filter((r) => r.amount % 1 === 0.5).length && out.every((l) => !l.suggestion || l.suggestion.target === `uber:ecosine:${l.id}`), out.filter((l) => l.suggestion).length);
  check('\u2026in well under three seconds', ms < 3000, ms);
}
w.stop(); done();
