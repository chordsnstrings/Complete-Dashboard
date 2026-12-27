/* WHILE PAY IS NOT SHOWN, NO ADDRESS OF THE SERVER GIVES AWAY STAGE 10.
   ─────────────────────────────────────────────────────────────────────────
   api/pay_gate.js, work_routes.js, service_routes.js, bank_file_routes.js. One
   driver with a contract, one who left and was paid, one bank file. Then EVERY
   GET address of api/access/manifest.json is asked, and each answer is searched
   for what was typed: the basic wage, the end of service, the whole account and
   worker numbers. Not only the pages that own them: a cost line, an export or a
   search that repeated one would be found here too.

   THE SWEEP MUST FIND THEM WHILE PAY IS OPEN, or it proves nothing. Its first
   version read the manifest wrongly, asked 0 addresses and found "nothing"
   three times (2026-12-27). So the open sweep is checked first, and so is how
   many addresses were asked.

   NOT IN IT: the salary of an approved pay run. It is a line of the driver's own
   ledger since Stage 5, and /api/ledger/entries, /api/ledger/exposure and
   /api/driver/register show that ledger whether pay is shown or not. Who may
   read the ledger is the operator's to decide, with signing in.

   Made-up people, accounts and numbers only.

   REVERSIONS (each run 2026-12-27 against this file, failed, put back):
     pay_form.js, gated() answering without the gate     → wage and end of service
     pay_gate.js, bankGate opened by the Owner's switch  → the file and its accounts
     bank_file_routes.js, the text without its gate      → every whole number */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { mod97 } from '../src/pay/iban.js';

process.env.PAY_BY_DRIVER = 'practice';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const m = await mountAll(pg, {}); const U = `http://127.0.0.1:${m.port}`;
const post = async (path, body, by = 'ahsan') => { const x = await fetch(U + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }); return { status: x.status, body: await x.json().catch(() => null) }; };
const save = (path, body, by) => post(path, { ...body, dry_run: false }, by);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10); const first = (d) => `${d.slice(0, 7)}-01`;
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); const E = plus(first(today), -1); const M = first(E); const J = plus(M, -900);
const iban = (n) => { const b = `999${String(n).padStart(16, '0')}`; return `AE${String(98 - mod97(`${b}AE00`)).padStart(2, '0')}${b}`; };
const ACC = { 1: iban(7777123457), 2: iban(7777123458) }; const NO = { 1: '76543210987651', 2: '76543210987652' };

console.log('1. a contract, a leaver who was paid, a month and a bank file');
await q('ALTER TABLE work_rule DISABLE TRIGGER USER'); await q(`UPDATE work_rule SET day = $1 WHERE code = 'record_from'`, [M]); await q('ALTER TABLE work_rule ENABLE TRIGGER USER');
await q(`INSERT INTO driver (id, full_name) VALUES (1,'Zzcanary One'),(2,'Zzcanary Two')`); await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES (1,'company','commissioned','2020-01-01','t'),(2,'company','commissioned','2020-01-01','t')`);
const steps = []; const fact = async (p, kind, o) => { const x = await save('/api/pay/contract', { person_id: p, kind, note: 'made up', ...o }); const y = await save('/api/pay/contract/answer', { id: x.body.id, answer: 'approve' }, 'haseeb'); steps.push(x.status, y.status); };
for (const p of [1, 2]) { await fact(p, 'joined', { from_day: J }); await fact(p, 'basic_wage', { amount: '3777.13', from_day: J }); await fact(p, 'leave_left', { amount: '7', from_day: plus(M, -1) }); await fact(p, 'worker_no', { number: NO[p] }); await fact(p, 'bank_account', { number: ACC[p], route_code: '899910101' }); }
await q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (2,'cancelled',$1,$2,$1,'resigned','t')`, [plus(M, 6), plus(M, 5)]);
const l = (await (await fetch(`${U}/api/pay/service`)).json()).leavers[0]; const paid = await save('/api/pay/service/paid', { person_id: 2, paid_on: plus(M, 7), paid: String(l.total), ref: 'CANARY-REF' }); steps.push(paid.status, (await save('/api/pay/service/answer', { payment_id: paid.body.id, answer: 'approve' }, 'haseeb')).status, (await save('/api/pay/service/month', { month: M })).status);
const [ver] = await q(`SELECT id FROM pay_rule_version ORDER BY id LIMIT 1`); const [run] = await q(`INSERT INTO pay_run (month, version_id, prepared_by, approved_by, approved_at) VALUES ($1, $2, 'ahsan', 'haseeb', now()) RETURNING id::int AS id`, [M, ver.id]);
const [ln] = await q(`INSERT INTO pay_run_person (run_id, person_id, name, plan, state, pay, transfer, result) VALUES ($1, 1, 'Zzcanary One', 'company', 'ready', 4321.09, 4321.09, '{"waits":[],"breaches":[],"lines":[]}') RETURNING id::int AS id`, [run.id]);
await q(`WITH e AS (INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, period_start, period_end, source_ref) SELECT 1, 'x', 'test', $1::date, t.code, t.direction, t.book, 4321.09 * t.direction, 'made up', 'none', 't', $2::date, $1::date, $4 FROM ledger_type t WHERE t.code = 'salary' RETURNING id) UPDATE pay_run_person SET salary_entry_id = (SELECT id FROM e) WHERE id = $3`, [E, M, ln.id, `pay_run:${run.id}:${ln.id}`]);
const co = await save('/api/pay/contract/company', { employer_no: '0000088899999', route_code: '899910101', note: 'made up' }); steps.push((await save('/api/pay/contract/answer', { company_id: co.body.id, answer: 'approve' }, 'haseeb')).status); const file = await save('/api/pay/bank-file', { run_id: run.id }); steps.push(file.status);
check('all of it was typed, approved and recorded', steps.every((s) => s === 200) && l.total > 0, [steps, l]);

const man = JSON.parse(readFileSync(new URL('../api/access/manifest.json', import.meta.url), 'utf8'));
const paths = [...new Set(man.filter((x) => x.method === 'GET').map((x) => x.path))].filter((p) => p && !p.includes(':') && !/stream|watch|login|logout|oauth/.test(p));
const pay = { 'basic wage': '3777.13', 'end of service': String(l.service_amount), 'leave paid out': String(l.leave_amount), 'what he was paid': String(l.total), 'its reference': 'CANARY-REF' };
const bank = { 'an account': ACC[1], 'another account': ACC[2], 'a worker number': NO[1], 'another worker number': NO[2], 'the company\u2019s number': '0000088899999' };
const sweep = async () => { const hits = []; let asked = 0; for (const p of paths) { const c = new AbortController(); const h = setTimeout(() => c.abort(), 9000); let t = ''; try { t = await (await fetch(`${U}${p}?from=${M}&to=${E}&month=${M}&run=${run.id}&file=${file.body.id}&id=${file.body.id}&person_id=1&person=1&driver=1&_=${Math.random()}`, { signal: c.signal })).text(); asked += 1; } catch { /* a stream */ } finally { clearTimeout(h); }
  for (const [k, v] of Object.entries({ ...pay, ...bank })) if (t.includes(v)) hits.push({ p, k, bank: k in bank }); if (p.startsWith('/api/pay/') && t.includes('Zzcanary')) hits.push({ p, k: 'his name beside pay' }); } return { hits, asked }; };
const say = (s) => s.hits.map((h) => `${h.p}: ${h.k}`);

console.log('\n2. every address, with pay shown and not shown');
{
  const a = await sweep(); check(`shown, the search finds the pay and the numbers (${a.asked} addresses asked)`, a.asked > 200 && Object.keys(pay).every((k) => a.hits.some((h) => h.k === k)) && a.hits.some((h) => h.p === '/api/pay/bank-file/text' && h.bank), [a.asked, say(a)]);
  /* The company's own number at the ministry is no driver's, and the second person
     has to read it whole to check it: it is on the two pages behind the bank gate. */
  const ours = 'the company\u2019s number'; const whole = (s) => s.hits.filter((h) => h.bank && (h.k !== ours || !['/api/pay/contracts', '/api/pay/bank-file'].includes(h.p)));
  check('and a driver\u2019s whole account or worker number is in the file itself and nowhere else', whole(a).every((h) => h.p === '/api/pay/bank-file/text'), say(a).filter((x) => /number|account/.test(x)));
  delete process.env.PAY_BY_DRIVER; const b = await sweep(); check('not shown, no address gives any of it, and no name beside pay', b.asked > 200 && b.hits.length === 0, [b.asked, say(b)]);
  const no = []; for (const [p, body] of [['contract', { person_id: 1, kind: 'basic_wage', amount: '1', from_day: J, note: 'x' }], ['contract/company', { employer_no: '1' }], ['service/paid', { person_id: 2 }], ['service/month', { month: M }], ['service/undo', { month_id: 1, why: 'x' }], ['service/answer', { month_id: 1, answer: 'approve' }], ['bank-file', { run_id: run.id }], ['bank-file/answers', { file_id: 1, rows: [] }], ['leave', { person_id: 1, kind: 'sick', from_day: M, to_day: M }]]) { const x = await post(`/api/pay/${p}`, body); if (x.status !== 403) no.push([p, x.status]); }
  check('and nothing can be written, not even to see what it would do', no.length === 0, no);
  await q(`INSERT INTO pay_switch (shown, why, set_by) VALUES (true, 'made up', 'Owner')`); const c = await sweep();
  check('an Owner turns pay on without signing in: the pay is shown', c.hits.some((h) => h.k === 'basic wage'), say(c));
  check('and no account or worker number is, nor the file', !c.hits.some((h) => h.bank) && (await fetch(`${U}/api/pay/bank-file/text?id=${file.body.id}`)).status === 403 && (await (await fetch(`${U}/api/pay/bank-file?run=${run.id}`)).json()).shown === false, say(c).filter((x) => /number|account/.test(x)));
  const t = await (await fetch(`${U}/api/pay/contracts`)).text(); check('not even the last four on Contracts', !/"(3457|3458|7651|7652)"/.test(t), t.slice(0, 300));
}
console.log('\n3. at rest');
{
  const all = (await Promise.all(['work_fact', 'bank_file', 'bank_file_company', 'bank_file_person', 'cost_entry', 'service_payment', 'driver_ledger'].map((t) => q(`SELECT to_jsonb(x)::text AS t FROM ${t} x`)))).flat().map((r) => r.t).join('\n');
  check('no driver\u2019s whole account or worker number is stored in the open', ![...Object.values(ACC), ...Object.values(NO)].some((v) => all.includes(v)));
  const [e] = await q(`SELECT to_jsonb(c)::text AS t FROM cost_entry c WHERE category = 'end_of_service'`); check('the cost book holds one total, with no driver in it', e && JSON.parse(e.t).person_id === null && !/Zzcanary/.test(e.t), e?.t);
}
console.log(`\n${fail ? '✗' : '✓'} stage10_gate: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
