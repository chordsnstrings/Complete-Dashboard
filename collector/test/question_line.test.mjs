/* A DRIVER SAYS A CHARGE IS WRONG: the exact line, its undo, and the question
   marked corrected (api/question_line.js, api/ledger_routes.js correctEntry,
   api/driver_page_routes.js; docs/RUN-PLAN.md, finding P19). Made-up drivers.
   1. Each question names the one entry of the account it is about, or the page
      where its record is kept.
   2. Undone from the question: one line on the account, one line that says
      which question it answers, the question corrected. Undone on the account
      instead, the question is corrected all the same.
   3. A line that is one part of something else is undone where it was made. A
      driver's part of a cost was not among them: corrected on the account and
      then undone with its cost, it was given back twice.
   Run on 2026-12-28 with the change taken out: `cost:` out of undoneElsewhere,
   2 of section 3 fail; the question check out of correctEntry, "a question
   about another line" fails; the join on reverses_id out of linesOfQuestions,
   "corrected" fails 3 times. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
process.env.PAY_BY_DRIVER = 'practice';
const { mountAll } = await import('./mount.mjs');

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${JSON.stringify(x)}`)); };
const db = new PGlite(); await applySchema(db); const q = (s, p = []) => db.query(s, p).then((r) => r.rows);
const m = await mountAll(db); const call = async (path, body) => { const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); const M = `${today.slice(0, 7)}-01`;
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine') ON CONFLICT DO NOTHING`);
for (const i of [1, 2]) { await q('INSERT INTO driver (id, full_name) VALUES ($1, $2)', [i, `Test Driver ${i === 1 ? 'One' : 'Two'}`]); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', $1, $2, 'human')`, [`U-${i}`, i]); }
const entry = async (type, amount, person = 1) => (await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, note) SELECT $1, 'x', 'made up', code, direction, book, direction * $3::numeric, 'none', $4, 'ahsan', 'made up' FROM ledger_type WHERE code = $2 RETURNING id::int AS id`, [person, type, amount, today]))[0].id;
const ask = async (about, key, person = 1) => (await q(`INSERT INTO driver_question (person_id, about, month, line_key, line_label, amount, reason, note, assigned_to, answer_by) VALUES ($1, $2, $3, $4, 'made up', 10, 'not_mine', 'It is not mine', 'ahsan', $5) RETURNING id::int AS id`, [person, about, ['pay', 'toll'].includes(about) ? M : null, String(key), today]))[0].id;
const list = async () => (await m.get(`/api/driver-questions?_=${Math.random()}`)).body; const one = async (id) => (await list()).rows.find((r) => r.id === id);
const owed = async (p = 1) => Number((await q(`SELECT coalesce(sum(amount), 0)::float AS b FROM driver_ledger WHERE person_id = $1 AND book = 'deduction'`, [p]))[0].b);

console.log('1. which line');
const a = await entry('damage', 100); const b = await entry('damage', 40); const c = await entry('cash_advance', 300); const other = await entry('damage', 55, 2);
const qa = await ask('account', a); const qb = await ask('pay', `deduction:${b}`); const qc = await ask('account', c); const qt = await ask('toll', 'x1'); const qx = await ask('account', other); const qn = await ask('pay', 'charging');
{
  const x = await one(qa); check('a line of the account is that entry', x.line.entry_id === a && x.line.amount === 100 && x.line.undo && !x.line.corrected_by && x.place === null, x);
  check('a deduction inside the pay is the entry it took', (await one(qb)).line.entry_id === b);
  const t = await one(qt); check('a toll is no line of the account: the page where it is kept', t.line === null && t.place.page === 'salik', t);
  check('nor is a line of the pay that is worked out', (await one(qn)).line === null);
  check('a key that names another driver\u2019s line names nothing', (await one(qx)).line === null); check('the key itself never leaves', !('line_key' in x));
}

console.log('\n2. undone from the question');
{
  const body = { reverses_id: a, note: 'It was another car', entered_by: 'haseeb', question_id: qa };
  const wrong = await call('/api/ledger/entry', { ...body, question_id: qb }); check('a question about another line is refused', wrong.status === 400 && /about another line/.test(wrong.body.refused[0]), wrong.body);
  const dry = await call('/api/ledger/entry', body); check('checked first: nothing is written', dry.body.ok && dry.body.dry_run && !(await one(qa)).line.corrected_by && (await q('SELECT 1 FROM driver_question_fix')).length === 0, dry.body);
  const was = await owed(); const s = await call('/api/ledger/entry', { ...body, amount: 100, dry_run: false }); const [fix] = await q('SELECT question_id::int AS q, entry_id::int AS e, correction_id::int AS c, by_name AS by FROM driver_question_fix');
  check('saved: the account is right and the question keeps what corrected it', s.body.ok && was - (await owed()) === 100 && fix.q === qa && fix.e === a && fix.c === s.body.entry.id && fix.by === 'haseeb', { s: s.body, fix });
  const x = await one(qa); check('the question is corrected, and offers no second undo', x.line.corrected_by === fix.c && x.line.corrected_who === 'haseeb' && x.line.corrected_on === today && x.line.undo === false, x.line);
  const ans = await call('/api/driver-questions/answer', { id: qa, outcome: 'corrected', answer: 'You were right, it is taken off.', by: 'ahsan', dry_run: false }); check('answered as corrected', ans.status === 200 && /corrected/.test(ans.body.sentence) && !/No figure was changed/.test(ans.body.sentence), ans.body);
  const no = await call('/api/driver-questions/answer', { id: qb, outcome: 'corrected', answer: 'You were right, it is taken off.', by: 'ahsan' }); check('nobody tells a driver that a line is corrected while it stands', no.status === 409 && /still stands/.test(no.body.detail), no.body);
  const w = await call('/api/driver-questions/answer', { id: qb, outcome: 'will_correct', answer: 'You are right, we take it off.', by: 'ahsan', dry_run: false }); check('answered before it is corrected, it is counted as still to correct', w.status === 200 && (await list()).totals.to_correct === 1, w.body);
  await call('/api/ledger/entry', { reverses_id: b, note: 'wrong driver', entered_by: 'ahsan', amount: 40, dry_run: false }); check('undone on the account instead, the question is corrected all the same', (await one(qb)).line.corrected_by != null && (await list()).totals.to_correct === 0);
}

console.log('\n3. a part of something else');
{
  const [cat] = await q(`SELECT code FROM cost_category WHERE ledger_type IS NOT NULL AND ledger_type = 'damage' LIMIT 1`).then((r) => (r.length ? r : q(`SELECT code FROM cost_category LIMIT 1`)));
  const [x0] = await q(`WITH e AS (INSERT INTO cost_entry (category, belongs_to, fleet_id, plate, bill_date, service_from, service_to, book_from, book_to, net, vat, gross, description, no_proof_why, needs_second, entered_by)
      VALUES ($1, 'car', 'ecosine', 'T00077', $2, $2, $2, $2, $2, 200, 0, 200, 'made up', 'made up', false, 'ahsan') RETURNING id),
    l AS (INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, note, source_ref) SELECT 1, 'Test Driver One', 'cost_book', 'damage', 1, 'deduction', 200, 'none', $2, 'ahsan', 'made up', 'cost:' || id FROM e RETURNING id),
    s AS (INSERT INTO cost_share (entry_id, fleet_id, bearer, amount, person_id, reason, decision, decided_by, decided_at, decision_why, ledger_entry_id) SELECT e.id, 'ecosine', 'driver', 200, 1, 'made up', 'charge', 'ahsan', now(), 'made up', l.id FROM e, l RETURNING id)
    SELECT e.id::int AS e, l.id::int AS l FROM e, l`, [cat.code, today]); const e = { id: x0.e }; const l = { id: x0.l };
  const id = await ask('account', l.id); const x = await one(id); check('the driver\u2019s part of a cost: the page that undoes both, not a button', x.line.undo === false && x.place.page === 'record-cost' && new RegExp(`part of cost ${e.id}`).test(x.line.why_not), x);
  const r = await call('/api/ledger/entry', { reverses_id: l.id, note: 'not mine', entered_by: 'ahsan' }); check('corrected on the account alone it is refused: undoing the cost would give it back again', r.status === 400 && /part of cost/.test(r.body.refused[0]), r.body);
  const u = await call('/api/costs/reverse', { id: e.id, why: 'wrong driver', by: 'haseeb', dry_run: false }); check('the cost undone, the part is back and the question is corrected', u.status === 200 && (await one(id)).line.corrected_by != null && (await owed()) === 0, { u: u.body, line: (await one(id)).line, owed: await owed() });
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
