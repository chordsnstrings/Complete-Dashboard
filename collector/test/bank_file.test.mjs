/* THE SALARY BANK FILE, line by line and all or nothing.
   ─────────────────────────────────────────────────────────────────────────
   src/pay/iban.js, src/pay/bank_layout.js, api/bank_file_routes.js. The lines
   are held against the sample in the bank's own guide. Made-up people, accounts
   and numbers only: every account here is of a bank that does not exist, or is
   the one printed in the guide as an example.

   REVERSIONS (each run 2026-12-26 against this file, failed as named, put back):
     iban.js, the mod-97 line out                     → a wrong digit goes to the bank
     bank_layout.js, `v < 0` out of amount            → a minus in the file
     bank_layout.js, the total check out              → a file that is not the run
     bank_layout.js, one refusal let through          → a man left out in silence
     bank_layout.js, an unreadable line skipped       → half an answer kept
     bank_file_routes.js, the approved check out      → a run nobody approved
     bank_file_routes.js, the reason for file 2 out   → a second file unexplained
     bank_file_routes.js, "was it sent" out           → a second file, both sent
     bank_file_routes.js, `accepted` let back in      → a man paid twice
     bank_file_routes.js, seal() out                  → the store itself refuses it
     bank_file_routes.js, "everybody" with answers    → a rejection wiped
     pay_run_routes.js, the rejected let in           → paid, and the bank sent it back
     pay_run_routes.js, undo of an accepted line      → a man paid twice
     fold.js, the new tables out                      → his papers on a person who is gone */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { ibanProblem, routeProblem, workerProblem, sameBank } from '../src/pay/iban.js';
import { GUIDE, LINES, writeLine, writeFile, readAnswers } from '../src/pay/bank_layout.js';
import { followPayFold } from '../src/pay/fold.js';

process.env.PAY_BY_DRIVER = 'practice';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;
/* A made-up account whose check digits are right. */
const iban = (bank, n) => { const b = `${bank}${String(n).padStart(16, '0')}`; let r = 0; for (const c of `${b}101400`) r = (r * 10 + Number(c)) % 97; return `AE${String(98 - r).padStart(2, '0')}${b}`; };

console.log('1. the numbers');
{
  const A = iban('999', 4711); check('a right account passes, with spaces too', ibanProblem(A) === null && ibanProblem(A.replace(/(.{4})/g, '$1 ').toLowerCase()) === null);
  let caught = 0; let tried = 0; for (let i = 4; i < 23; i += 1) for (const d of '0123456789') if (d !== A[i]) { tried += 1; if (ibanProblem(A.slice(0, i) + d + A.slice(i + 1))) caught += 1; }
  check('every one of its digits, typed wrong in every way, is caught', tried === 171 && caught === tried, [caught, tried]);
  check('two neighbours swapped are caught', ibanProblem(`${A.slice(0, 19)}${A[20]}${A[19]}${A.slice(21)}`) !== null && A[19] !== A[20], A.slice(-4));
  check('another country, a short one, a letter in it, nothing: each with its own reason', new Set(['GB33', A.slice(0, 20), `${A.slice(0, 9)}X${A.slice(10)}`, ''].map(ibanProblem)).size === 4);
  check('no reason repeats the number', !ibanProblem(`${A.slice(0, -1)}${(Number(A.at(-1)) + 1) % 10}`).includes('4711'));
  check('a bank code is 9 digits, a worker number 14 characters or more', routeProblem('80241010') && !routeProblem('802410101') && workerProblem('1234567890123') && !workerProblem('12345678901234'));
  check('the bank inside both is compared', sameBank('899910101', A) && !sameBank('802410101', A));
}

console.log('\n2. a line, as the guide prints it');
{
  const p = { worker_no: '00915012345663', route_code: '802420101', account: 'AE160240043520123456701', from: '2016-01-01', to: '2016-01-31', days: 31, fixed: 400000, variable: 250000, unpaid_days: 0, name: 'x', key: 1 };
  check('a worker\u2019s line is the guide\u2019s sample, character for character', writeLine('person', p).text === 'EDR,00915012345663,802420101,AE160240043520123456701,2016-01-01,2016-01-31,31,4000.00,2500.00,0', writeLine('person', p));
  check('the company\u2019s too', writeLine('company', { employer_no: '0000000123456', route_code: '802420101', made_on: '2016-01-26', made_at: '1130', month: '012016', people: 1, total: 650000, reference: 'abc company only 35 characters' }).text === 'SCR,0000000123456,802420101,2016-01-26,1130,012016,01,6500.00,AED,abc company only 35 characters');
  check('below zero is refused by name', /below zero/.test(writeLine('person', { ...p, variable: -1 }).wrong[0]), writeLine('person', { ...p, variable: -1 }));
  check('a missing value is refused, never left empty', writeLine('person', { ...p, route_code: null }).wrong[0] === 'Bank code is missing');
  const file = (people, expect, company = { employer_no: '0000000123456', route_code: '802420101', reference: null }) => writeFile({ people, company, month: '2016-01-01', made_on: '2016-01-26', made_at: '1130', expect });
  check('a total that is not the run\u2019s refuses the file', /lines come to AED 6500.00 and the pay run says AED 6500.01/.test(file([p], 650001).refused?.[0].wrong[0] || ''), file([p], 650001));
  check('two people with one worker number refuse it', file([p, { ...p, key: 2 }], 1300000).refused?.length === 1);
  check('the guide is named with its year, and the layout is one table', GUIDE.year === 2016 && LINES.person.length === 10 && LINES.company.length === 10);
  const find = (v) => ({ 10000000000001: 1, 10000000000002: 2 }[v] || null);
  const r = readAnswers('Worker,Status,Reason\n10000000000001,Accepted,\n10000000000002,REJECTED,Account closed\n', find);
  check('a list is read, with its headings', r.rows?.length === 2 && r.rows[1].answer === 'rejected' && r.rows[1].why === 'Account closed', r);
  const bad = readAnswers('10000000000001,Accepted\n99999999999999,Accepted\n10000000000002,maybe\n', find);
  check('one line nobody can place refuses all of it, by its line number', /^Nothing was kept/.test(bad.error) && /Line 2/.test(bad.error) && /Line 3/.test(bad.error) && !/9999/.test(bad.error), bad);
  check('rejected without a reason is refused', /no reason/.test(readAnswers('10000000000001;rejected', find).error));
}

/* ── an approved run of five made-up drivers ──────────────────────────── */
const pg = new PGlite(); await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const m = await mountAll(pg, {});
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const post = async (path, body, by = 'ahsan') => { const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }); return { status: r.status, body: await r.json() }; };
const save = (path, body, by) => post(path, { ...body, dry_run: false }, by);
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const first = (d) => `${d.slice(0, 7)}-01`; const M = first(plus(first(today), -1)); const E = plus(first(today), -1); const last = Number(E.slice(8));
await q(`INSERT INTO driver (id, full_name) SELECT i, 'Test Driver ' || n FROM unnest(ARRAY['One','Two','Three','Four','Five','Six']) WITH ORDINALITY AS x(n, i)`);
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES (1,'company','commissioned','2020-01-01','t'),(2,'company','fixed_salary','2020-01-01','t'),(3,'company','commissioned','2020-01-01','t'),(4,'company','commissioned','2020-01-01','t'),(5,'company','commissioned','2020-01-01','t')`);
const [ver] = await q(`SELECT id FROM pay_rule_version ORDER BY id LIMIT 1`);
const mkRun = async (approved) => (await q(`INSERT INTO pay_run (month, version_id, prepared_by, approved_by, approved_at) VALUES ($1, $2, 'ahsan', $3, $4) RETURNING id::int AS id`, [M, ver.id, approved ? 'haseeb' : null, approved ? new Date().toISOString() : null]))[0].id;
const add = async (run, person, transfer, { plan = 'company', result = {}, go = true } = {}) => {
  const id = (await q(`INSERT INTO pay_run_person (run_id, person_id, name, plan, state, pay, transfer, result) VALUES ($1, $2::bigint, (SELECT full_name FROM driver WHERE id = $2::bigint), $3, 'ready', $4::numeric, $4::numeric, $5) RETURNING id::int AS id`, [run, person, plan, transfer, JSON.stringify({ waits: [], breaches: [], lines: [], ...result })]))[0].id;
  if (go) await q(`WITH e AS (INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, period_start, period_end, source_ref) SELECT $1::bigint, 'x', 'test', $2::date, t.code, t.direction, t.book, 9999 * t.direction, 'made up', 'none', 't', $3::date, $2::date, $5 FROM ledger_type t WHERE t.code = 'salary' RETURNING id) UPDATE pay_run_person SET salary_entry_id = (SELECT id FROM e) WHERE id = $4`, [person, E, M, id, `pay_run:${run}:${id}`]);
  return id;
};
const RUN = await mkRun(true);
const L1 = await add(RUN, 1, '3000.10'); const L2 = await add(RUN, 2, '3700.25', { plan: 'hotel', result: { salary: 380000, leave: null, tips: 5025 } }); const L3 = await add(RUN, 3, '1250.65', { result: { employed: { from: plus(M, 9), to: E } } }); await add(RUN, 4, '0'); await add(RUN, 5, '900', { go: false });
const TOTAL = 7951.00;
const fact = async (person, kind, o) => { const r = await save('/api/pay/contract', { person_id: person, kind, note: 'made up', ...o }); if (r.status !== 200) return r; return save('/api/pay/contract/answer', { id: r.body.id, answer: 'approve' }, 'haseeb'); };
const ACC = { 1: iban('999', 11111111), 2: iban('999', 22222222), 3: iban('998', 33333333) }; const NO = { 1: '10000000000001', 2: '10000000000002', 3: '10000000000003' };
const make = (o = {}, by) => save('/api/pay/bank-file', { run_id: RUN, ...o }, by);
const textOf = async (id) => { const r = await fetch(`http://127.0.0.1:${m.port}/api/pay/bank-file/text?id=${id}`); return { status: r.status, type: r.headers.get('content-type'), name: r.headers.get('content-disposition'), cache: r.headers.get('cache-control'), text: await r.text() }; };

console.log('\n3. all or nothing');
{
  const open = await mkRun(false).catch(() => null); const nope = open ? await save('/api/pay/bank-file', { run_id: open }) : null;
  check('a run nobody approved makes no file', nope?.status === 400 && /Only an approved pay run/.test(nope.body.detail), nope); if (open) await q(`UPDATE pay_run SET dropped_by = 'x', dropped_at = now(), dropped_why = 'test' WHERE id = $1`, [open]);
  const r = await make(); const of = (n) => (r.body.stops || []).find((s) => s.name === `Test Driver ${n}`)?.wrong.join('|') || '';
  check('nothing on file: refused, every driver named with every reason, and the company', r.status === 400 && r.body.stops.length === 4 && /worker number is not on file/.test(of('One')) && /bank account is not on file/.test(of('One')) && r.body.stops.some((s) => s.company), r.body);
  for (const p of [1, 2, 3]) await fact(p, 'worker_no', { number: NO[p] });
  for (const p of [1, 2]) await fact(p, 'bank_account', { number: ACC[p], route_code: '899910101' });
  const co = await save('/api/pay/contract/company', { employer_no: '0000000099999', route_code: '899910101', reference: 'made up company', note: 'made up' }); await save('/api/pay/contract/answer', { company_id: co.body.id, answer: 'approve' }, 'haseeb');
  const one = await make(); check('one driver without an account stops everybody\u2019s file, and he is the one named', one.status === 400 && one.body.stops.length === 1 && one.body.stops[0].name === 'Test Driver Three' && /^No file was made. 1 driver stops it. Nobody is left out/.test(one.body.detail), one.body);
  check('and none was kept', (await q('SELECT count(*)::int AS n FROM bank_file'))[0].n === 0);
  await fact(3, 'bank_account', { number: ACC[3], route_code: '899810101' });
  await q(`UPDATE pay_run_person SET transfer = -5 WHERE id = $1`, [L1]).then(async () => { const neg = await make(); check('an amount below zero stops it', neg.status === 400 && /below zero/.test(JSON.stringify(neg.body.stops)), neg.body); await q(`UPDATE pay_run_person SET transfer = 3000.10 WHERE id = $1`, [L1]); }, () => check('an amount below zero stops it (the store already refuses to change one)', true));
}

console.log('\n4. the file');
let F1;
{
  await save('/api/pay/leave', { person_id: 1, kind: 'unpaid_leave', from_day: plus(M, 3), to_day: plus(M, 5) });
  const dry = await post('/api/pay/bank-file', { run_id: RUN }); check('the check keeps no file and answers with no number', dry.status === 200 && dry.body.id === null && close(dry.body.total, TOTAL) && (await q('SELECT count(*)::int AS n FROM bank_file'))[0].n === 0 && !Object.values(ACC).some((a) => JSON.stringify(dry.body).includes(a)), dry.body);
  F1 = await make(); check('made: three drivers and the pay run to the fils', F1.status === 200 && F1.body.people === 3 && close(F1.body.total, TOTAL) && close(F1.body.run_total, TOTAL) && /to the fils/.test(F1.body.sentence), F1.body);
  const t = await textOf(F1.body.id); const rows = t.text.trimEnd().split('\r\n');
  check('one line a driver and one for the company', rows.length === 4 && rows.slice(0, 3).every((r) => r.startsWith('EDR,')) && rows[3].startsWith('SCR,0000000099999,899910101,'), t.text);
  check('One: all of it variable, with 3 days without pay', rows[0] === `EDR,${NO[1]},899910101,${ACC[1]},${M},${E},${last},0.00,3000.10,3`, rows[0]);
  check('Three, who started on the 10th: his own days', rows[1] === `EDR,${NO[3]},899810101,${ACC[3]},${plus(M, 9)},${E},${last - 9},0.00,1250.65,0`, rows[1]);
  check('Two, on a salary: what is transferred of it is fixed, never more than the transfer', rows[2] === `EDR,${NO[2]},899910101,${ACC[2]},${M},${E},${last},3700.25,0.00,0`, rows[2]);
  check('the company\u2019s line says three and the run\u2019s total', rows[3].endsWith(`,${M.slice(5, 7)}${M.slice(0, 4)},03,${TOTAL.toFixed(2)},AED,made up company`), rows[3]);
  check('it is a download that nothing keeps a copy of', t.status === 200 && /attachment; filename="salary-file-\d{4}-\d\d-1\.csv"/.test(t.name) && t.cache === 'no-store', t);
  const store = JSON.stringify(await q('SELECT f.*, x.* FROM bank_file f JOIN bank_file_person x ON x.file_id = f.id')); check('in the store it is sealed, with the last four beside each driver', !Object.values(ACC).some((a) => store.includes(a)) && !Object.values(NO).some((a) => store.includes(a)) && store.includes(ACC[1].slice(-4)));
  const pageText = JSON.stringify(await get(`/api/pay/bank-file?run=${RUN}`)); check('and the page gets no whole number of a driver', !Object.values(ACC).some((a) => pageText.includes(a)) && !Object.values(NO).some((a) => pageText.includes(a)));
  let threw = ''; await q('DELETE FROM bank_file').catch((e) => { threw = e.message; }); check('a file is never deleted', threw !== '', threw);
}

console.log('\n5. a second file, and what the bank said');
{
  const no1 = await make(); check('a second one asks for a reason', no1.status === 400 && /Say why another one is needed/.test(no1.body.detail), no1.body);
  const no2 = await make({ why: 'The bank wants it again' }); check('and whether the first was sent, while nobody typed an answer', no2.status === 409 && no2.body.ask_not_sent === true && /paid twice/.test(no2.body.detail), no2.body);
  const page = await get(`/api/pay/bank-file?run=${RUN}`); const line = (n) => page.files[0].lines.find((l) => l.name === `Test Driver ${n}`);
  check('rejected needs the bank\u2019s reason', (await save('/api/pay/bank-file/answers', { file_id: F1.body.id, answered_on: today, rows: [{ id: line('One').id, answer: 'rejected' }] })).status === 400);
  const a = await save('/api/pay/bank-file/answers', { file_id: F1.body.id, answered_on: today, list: `number;status;reason\r\n${NO[1]};rejected;Account closed\r\n${ACC[2]};accepted;` });
  check('loaded from the bank\u2019s list, by worker number or account', a.status === 200 && a.body.accepted === 1 && a.body.rejected === 1 && a.body.not_answered === 1 && a.body.rejects[0].name === 'Test Driver One' && a.body.rejects[0].why === 'Account closed', a.body);
  const p2 = await get(`/api/pay/bank-file?run=${RUN}`); check('the page says who was rejected and why', p2.rejected === 1 && p2.people.find((x) => x.name === 'Test Driver One').said.why === 'Account closed' && !p2.people.some((x) => x.name === 'Test Driver Two') && close(p2.sums.accepted, 3700.25), p2.sums);
  const others = await post('/api/pay/bank-file/answers', { file_id: F1.body.id, answered_on: today, all_accepted: true }); check('"everybody else" is the one with no answer, and not the one rejected', others.status === 200 && others.body.accepted === 1, others.body);
  const paid = await post('/api/pay/run/paid', { run_id: RUN, all: true, paid_on: today, ref: 'TT-1' }); check('recording the payment of the whole run leaves out whom the bank rejected, by name', paid.status === 200 && paid.body.drivers === 2 && close(paid.body.amount, TOTAL - 3000.10) && /because the bank rejected him: Test Driver One/.test(paid.body.sentence), paid.body);
  const onRun = (await get(`/api/pay/run?month=${M}`)).runs[0].people.find((x) => x.name === 'Test Driver One'); check('the pay run itself shows what the bank said', onRun.bank?.answer === 'rejected' && onRun.bank.why === 'Account closed', onRun.bank);
  const u2 = await post('/api/pay/run/undo', { id: L2, why: 'Wrong salary' }); const u3 = await post('/api/pay/run/undo', { id: L3, why: 'Wrong days' }); const u1 = await post('/api/pay/run/undo', { id: L1, why: 'Wrong trips' });
  check('a line the bank accepted, or may have, cannot be undone and paid again; a rejected one can', u2.status === 409 && /pay him twice/.test(u2.body.detail) && u3.status === 409 && /not recorded/.test(u3.body.detail) && u1.status === 200, [u1.body, u2.body, u3.body]);
  const r2 = await make({ who: 'rejected', why: 'His account was closed' }); check('a file for the rejected holds him alone, and the sentence accounts for the rest', r2.status === 200 && r2.body.file_no === 2 && r2.body.people === 1 && close(r2.body.total, 3000.10) && /AED 3,700.25 for 1 driver is already accepted/.test(r2.body.sentence), r2.body);
  await save('/api/pay/bank-file/answers', { file_id: r2.body.id, answered_on: today, all_accepted: true });
  const rest = await save('/api/pay/bank-file/answers', { file_id: r2.body.id, answered_on: today, all_accepted: true }); check('"everybody" never touches who has an answer already', rest.status === 400 && /has an answer already/.test(rest.body.detail), rest.body);
  await save('/api/pay/run/paid', { run_id: RUN, id: L3, amount: '1250.65', paid_on: today, ref: 'CASH' }); const none = await make({ why: 'One more' });
  check('nobody the bank accepted, or who is recorded as paid, is ever in another', none.status === 400 && /Nobody in this run is left to pay/.test(none.body.detail), none.body);
  check('every file stays on the list, with who and why', (await get(`/api/pay/bank-file?run=${RUN}`)).files.map((f) => `${f.file_no}:${f.made_by}:${f.why || ''}`).join('|') === '1:ahsan:|2:ahsan:His account was closed');
}

console.log('\n6. closed, and two records found to be one man');
{
  delete process.env.PAY_BY_DRIVER; const t = await textOf(F1.body.id); check('no file leaves while signing in is not required', t.status === 403 && !t.text.includes('EDR'), t); const p = await get(`/api/pay/bank-file?run=${RUN}`); check('nor a name', p.shown === false && !p.people && /signing in is not required/i.test(p.why), p); process.env.PAY_BY_DRIVER = 'practice';
  await followPayFold(q, 6, [1]); const left = await q(`SELECT 'work_fact' AS t FROM work_fact WHERE person_id = 1 UNION ALL SELECT 'bank_file_person' FROM bank_file_person WHERE person_id = 1`);
  check('his papers and his lines in a file go with him', left.length === 0, left);
}
console.log(`\n${fail ? '✗' : '✓'} bank_file: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
