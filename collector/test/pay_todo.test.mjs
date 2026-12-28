/* WHAT PAY, COSTS AND THE MONTH PUT ON THE TO DO PAGE (api/pay_todo.js; RUN,
   docs/RUN-PLAN.md). Made-up drivers.
   1. Nothing recorded: only the month that ended is asked for, and only the
      last one.
   2. A pay run: not prepared, waits for a second person, paid or not, and the
      drivers left in it who still wait. A salary typed by hand or "nothing is
      due" takes a driver off it.
   3. What needs a second person, and drivers' questions by the day the driver
      was last told.
   4. Every line keeps the contract: a count, an owner who can open the page, a
      plain sentence with no name and no amount.
   Run on 2026-12-28 with a piece taken out: the pay_nothing_due part of
   `stuck`, 1 fails; the passed-on day of a question, 1 fails. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
const { todoItems } = await import('../api/pay_todo.js');
const { ROLES } = await import('../api/public/access_model.js');
const { VIEW_SUBJECT } = await import('../api/public/access.js');

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  \u2713 ${n}`)) : (fail++, console.log(`  \u2717 ${n} ${JSON.stringify(x)}`)); };
const db = new PGlite(); await applySchema(db); const q = (s, p = []) => db.query(s, p).then((r) => r.rows);
const today = '2026-12-10'; const NOV = '2026-11-01'; const seen = [];
const all = async () => { const r = await todoItems(q, { today, month: '2026-12-01' }); seen.push(...r); return new Map(r.map((i) => [i.key.replace(/_\d.*$/, ''), i])); };
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine') ON CONFLICT DO NOTHING`);
for (const i of [1, 2, 3, 4]) await q('INSERT INTO driver (id, full_name) VALUES ($1, $2)', [i, `Test Driver ${i}`]);
const salary = async (p, day = '2026-11-30') => (await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, note) SELECT $1, 'x', 'made up', code, direction, book, -1000, 'none', $2::date, 'ahsan', 'made up' FROM ledger_type WHERE code = 'salary' RETURNING id`, [p, day]))[0].id;

console.log('1. nothing recorded');
{
  const i = await all(); check('the month that ended is asked for, and no month before it', i.size === 1 && i.get('month_open')?.count === 1 && /^November 2026 is over/.test(i.get('month_open').text) && i.get('month_open').oldest === '2026-12-01', [...i.values()]);
  await q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES ('2026-08-01', 'closed', 'ahsan')`);
  const j = (await all()).get('month_open'); check('after a first close, every month since then', j.count === 3 && /the first is September 2026/.test(j.text) && j.href[1] === '2026-09-01', j);
  await q(`INSERT INTO period_close_ask (month, asked_by) VALUES ('2026-09-01', 'ahsan')`); const k = await all();
  check('asked for, a second person who may close a month', k.get('month_approve').owners.every((o) => ROLES.find((r) => r.code === o).caps.includes('period.close')) && k.get('month_approve').href[1] === '2026-09-01' && k.get('month_open').count === 2, [...k.values()]);
}

console.log('\n2. the pay run');
{
  const [v] = await q(`INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, approved_by, approved_at) VALUES ($1, '{"first_paid_month": "2026-11-01"}', 'made up', 'ahsan', 'haseeb', now()) RETURNING id`, [NOV]);
  check('a month the rules pay, with no run and no salary: not prepared', (await all()).get('pay_run_prepare')?.owners[0] === 'FIN');
  const [r] = await q(`INSERT INTO pay_run (month, version_id, prepared_by) VALUES ($1, $2, 'ahsan') RETURNING id`, [NOV, v.id]);
  const row = (p, state, entry = null) => q(`INSERT INTO pay_run_person (run_id, person_id, name, fleet_id, plan, state, pay, transfer, result, salary_entry_id) VALUES ($1, $2, 'x', 'ecosine', 'company', $3, 1000, 1000, '{}', $4)`, [r.id, p, state, entry]);
  await row(1, 'ready', await salary(1)); await row(2, 'waiting'); await row(3, 'waiting'); await row(4, 'waiting');
  let i = await all(); check('prepared, it waits for a second person and nobody is unpaid yet', i.get('pay_run_approve')?.owners[0] === 'MGT' && !i.has('pay_run_unpaid') && !i.has('pay_run_stuck') && !i.has('pay_run_prepare'), [...i.keys()]);
  await q(`UPDATE pay_run SET approved_by = 'haseeb', approved_at = now() WHERE id = $1`, [r.id]);
  i = await all(); check('approved: who has no payment recorded, and who still waits', i.get('pay_run_unpaid')?.count === 1 && i.get('pay_run_stuck')?.count === 3 && !i.has('pay_run_approve'), [...i.values()]);
  await salary(2); await q(`INSERT INTO pay_nothing_due (month, person_id, why, said_by) VALUES ($1, 3, 'On leave all month', 'ahsan')`, [NOV]);
  i = await all(); check('a salary typed by hand and "nothing is due" take a driver off it', i.get('pay_run_stuck')?.count === 1 && /^1 driver left out of the November 2026 pay run still waits /.test(i.get('pay_run_stuck').text), i.get('pay_run_stuck'));
  await q(`UPDATE pay_run_person SET paid_entry_id = salary_entry_id WHERE person_id = 1`); check('paid, the line is gone', !(await all()).has('pay_run_unpaid'));
}

console.log('\n3. a second person, and questions');
{
  await q(`INSERT INTO investor_fee (person_id, monthly_aed, starts_on, set_by, needs_second) VALUES (1, 100, '2026-12-01', 'ahsan', true), (2, 100, '2026-12-01', 'ahsan', false)`);
  const i = (await all()).get('investor_approve'); check('an investor amount that waits, and not one that counts', i?.count === 1 && i.owners[0] === 'MGT', i);
  const ask = async (p, by) => (await q(`INSERT INTO driver_question (person_id, about, month, line_key, line_label, reason, note, assigned_to, answer_by) VALUES ($1, 'pay', $2, 'charging', 'made up', 'not_mine', 'It is not mine', 'ahsan', $3) RETURNING id`, [p, NOV, by]))[0].id;
  await ask(1, '2026-12-08'); const moved = await ask(2, '2026-12-08'); await ask(3, '2026-12-12');
  await q(`INSERT INTO driver_question_pass (question_id, to_name, answer_by, why, passed_by) VALUES ($1, 'haseeb', '2026-12-13', 'made up', 'ahsan')`, [moved]);
  const j = await all(); check('late by the day the driver was last told', j.get('question_late')?.count === 1 && j.get('question_late').kind === 'late' && j.get('question_open')?.count === 2 && j.get('question_open').due === '2026-12-12', [j.get('question_late'), j.get('question_open')]);
  const e = await salary(4, '2026-12-01'); const [w] = await q(`INSERT INTO driver_question (person_id, about, month, line_key, line_label, reason, note, assigned_to, answer_by, outcome, answer, answered_by, answered_at) VALUES (4, 'account', NULL, $1, 'made up', 'not_mine', 'made up', 'ahsan', '2026-12-08', 'will_correct', 'made up', 'ahsan', now()) RETURNING id`, [String(e)]);
  check('told it would be corrected, and it still stands', (await all()).get('question_correct')?.count === 1, w);
  await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, note, reverses_id) SELECT 4, 'x', 'made up', t.code, t.direction, t.book, -e.amount, 'none', e.effective_on, 'ahsan', 'made up', e.id FROM driver_ledger e JOIN ledger_type t ON t.code LIKE 'correction%' AND t.book = e.book AND t.direction = -e.direction WHERE e.id = $1`, [e]);
  check('corrected, the line is gone', !(await all()).has('question_correct'));
}

console.log('\n4. the contract');
{
  const bad = seen.filter((i) => !(i.count > 0 && ['late', 'waiting', 'expiring', 'today'].includes(i.kind) && i.owners.length && !/Test Driver|AED|\d{5}/.test(i.text) && /\.$/.test(i.text))); check(`${seen.length} lines: a count, a kind, an owner and a sentence without a name or an amount`, bad.length === 0, bad);
  const shut = [...new Set(seen.flatMap((i) => i.owners.map((o) => `${o} ${i.href[0]}`)))].filter((x) => { const [o, v] = x.split(' '); const l = ROLES.find((r) => r.code === o)?.levels || {}; return VIEW_SUBJECT[v] && !l[VIEW_SUBJECT[v]]; }); check('every owner can open the page the line leads to', shut.length === 0, shut);
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
