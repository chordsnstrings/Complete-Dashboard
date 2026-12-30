/* A DRIVER WHO LEAVES: the steps, the last money in one figure, and the account
   that goes with it. Findings P22, P23 and Pb7 (RUN, docs/RUN-PLAN.md).
   ─────────────────────────────────────────────────────────────────────────
   The real routes (api/leaver_routes.js, api/last_money.js, api/service_routes.js,
   api/pay_run_routes.js) over the made-up company of mock_pay.mjs, so the pay in
   the last money is the engine's own.

   Reverted 2026-12-28, each watched to fail:
     writeTakes() writing no account_take rows      section 4, "the fine is not
                                                    taken a second time"
     the OPEN_TAKES union without account_take      the same, and section 6
     lastMoney() reading with_driver, not fares     section 3, the cash advance
     undoLastMoney() left out of the undo route     section 5
     writeTakes() left out of service_routes.js     section 6 (Pb7)
     `last` on the last month alone, no `skip`      section 8, where the rules pay
                                                    their first month after it
     matchTolls() out of prepare; the last money
     out of TOLLS_OUT                               section 8, whose the crossing is
     `took` out of TOLLS_OUT's readers, matchTolls()
     out of approve, `!ran`, 'month_before', the
     last_money out of KEPT_OVER                    section 9
     the two months worked out side by side again   section 8, both checks of the
                                                    refund kept over
     `overpaid` 0 in accountOwed(), or not written  section 8, four checks
   And 2026-12-29: `last` out of payOf(), and `back`
     out of lastMoney()                             section 8, a refund named late */
process.env.PAY_BY_DRIVER = 'practice';
/* The driver of these tests left in this month, four days ago. */
await import('./clock_midmonth.mjs');
const { buildPractice } = await import('../mock_pay.mjs');
const { lookupEntry } = await import('../api/access/manifest.js');
const { ROLE } = await import('../api/public/access_model.js');
const { subjectsFor, liftForRoles } = await import('../api/access/shape.js');
const { STEPS } = await import('../api/leaver_routes.js');
const { share } = await import('../api/last_money.js'); const { mountAll } = await import('./mount.mjs'); const { uberReads } = await import('./uber_reads.mjs');
const { todoItems } = await import('../api/leaver_todo.js');

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)?.slice(0, 600)}`); } };
const a = await buildPractice([]); const { q, today } = a; await uberReads(q); const server = a.app.listen(0); const U = `http://127.0.0.1:${server.address().port}`;
const get = async (p) => { const r = await fetch(U + p); return r.json(); };
const send = async (p, b) => { const r = await fetch(U + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', ...b }) }); return { status: r.status, body: await r.json() }; };
const save = (p, b) => send(p, { ...b, dry_run: false });
const r2 = (n) => Math.round(n * 100) / 100; const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const book = async (person) => Object.fromEntries((await q(`SELECT book, sum(amount)::float AS a FROM driver_ledger_standing WHERE person_id = $1 GROUP BY 1`, [person])).map((r) => [r.book, r2(r.a)]));
const M0 = a.M; const M1 = `${plus(today, -4).slice(0, 7)}-01`;

console.log('\n1. who leaves, and what is still to do');
const l = await get('/api/leavers'); const row = (p) => l.rows.find((r) => r.person_id === p);
check('a driver who left and one who leaves next week are on the list, and one nobody started a list for', row(190)?.state === 'open' && row(192)?.state === 'leaving' && row(191)?.state === 'not_started', l.rows.map((r) => [r.person_id, r.state]));
const step = (r, k, ref = null) => r.steps.find((s) => s.key === k && (ref == null || s.ref.startsWith(ref)));
check('each account of the driver is a step of its own', row(190).steps.filter((s) => s.key === 'account').length === 2);
check('the car the handover gave is still named', /X19999/.test(step(row(190), 'car').sees) && step(row(190), 'car').state === 'open' && step(row(190), 'car').still === true);
check('an account the platform still lists as active says so', step(row(190), 'account', 'uber').live === true && /still lists it as active/.test(step(row(190), 'account', 'uber').sees) && step(row(190), 'account', 'bolt').live === false);
check('no figure of money is on the list', !/amount|transfer|cash_held/.test(JSON.stringify(l)));

console.log('\n2. starting a list, and one step at a time');
const lone = a.P.find((p) => p.plan === 'company' && p.i > 12);
check('a driver Category does not mark is marked by it, so it needs a sign-in', (await send('/api/leavers/open', { person_id: lone.id, last_day: today, why: 'resigned' })).status === 403);
check('one Category marks already can be started by anybody who records', (await save('/api/leavers/open', { person_id: 191 })).status === 200 && (await get('/api/leavers/one?person=191')).state === 'open');
check('another last day than the one on Category is refused', (await send('/api/leavers/open', { person_id: 192, last_day: today })).status === 409 && (await save('/api/leavers/undo', { person_id: 192, why: 'made up' })).status === 200 && /Category says/.test((await send('/api/leavers/open', { person_id: 192, last_day: today })).body.detail));
let r = await save('/api/leavers/step', { person_id: 190, step: 'account', ref: 'uber:U-PAY-GONE', state: 'done', on: plus(today, -1) });
check('an account is ticked with a day, and the page says it still shows as live', r.status === 200 && /still sees something/.test(r.body.sentence), r.body);
const one = await get('/api/leavers/one?person=190');
check('…who and when are kept, and the tick stands', step(one, 'account', 'uber').state === 'done' && step(one, 'account', 'uber').by === 'ahsan' && step(one, 'account', 'uber').on === plus(today, -1) && step(one, 'account', 'uber').still === true);
check('a step that is not needed wants its reason', (await send('/api/leavers/step', { person_id: 190, step: 'account', ref: 'bolt:B-PAY-GONE', state: 'not_needed' })).status === 400 && (await save('/api/leavers/step', { person_id: 190, step: 'account', ref: 'bolt:B-PAY-GONE', state: 'not_needed', why: 'It was never used' })).status === 200);
check('…and can be opened again with a reason', (await save('/api/leavers/step', { person_id: 190, step: 'account', ref: 'bolt:B-PAY-GONE', state: 'open', why: 'It took a trip' })).status === 200 && step(await get('/api/leavers/one?person=190'), 'account', 'bolt').state === 'open');
check('the money’s own steps cannot be ticked by hand', (await send('/api/leavers/step', { person_id: 190, step: 'pay', state: 'done' })).status === 400);
await q(`INSERT INTO car_handover (car_id, plate, fleet_id, at, from_person, unsigned_why, entered_by) SELECT car_id, plate, fleet_id, now() - interval '1 hour', 190, 'Made up', 'ahsan' FROM car_handover WHERE to_person = 190`);
check('a car handed back closes its step by itself, on the day of the handover', step(await get('/api/leavers/one?person=190'), 'car').state === 'done' && step(await get('/api/leavers/one?person=190'), 'car').read === true);
check('…and is not opened here but where it was written', (await send('/api/leavers/step', { person_id: 190, step: 'car', state: 'open', why: 'made up' })).status === 409);

console.log('\n3. the last money in one figure');
await q(`UPDATE trip SET payment_type = 'cash' WHERE driver_ext_id = 'U-PAY-GONE' AND external_id = $1`, [`gone-${plus(today, -4)}-6`]);
let m = (await get('/api/leavers/money?person=190')).now; const line = (x, k) => x.lines.filter((i) => i.key === k);
check('both unpaid months are asked of the pay engine', line(m, 'pay').map((x) => x.month).join() === [M0, M1].join(), line(m, 'pay'));
const trial = line(m, 'pay')[1].state === 'missing';
check('while a part is not known there is no figure, and the reason is said', trial ? m.net === null && m.why_not.length > 10 : true, m.why_not);
const said = { pay: trial ? [{ month: M1, amount: '2100.50', why: 'Agreed with the owner on paper' }] : [] };
r = await send('/api/leavers/money/prepare', { person_id: 190, ...said }); m = r.body;
check('a pay typed by a named person with the reason completes it', r.status === 200 && m.net != null, r.body);
const sum = r2(m.lines.reduce((s, x) => s + (x.amount || 0), 0));
check('the one figure is the sum of the lines shown', sum === m.net && r2(m.owed - m.off) === m.net, [sum, m.net, m.owed, m.off]);
check('a cash advance is taken once: in the advance, not again in the cash', line(m, 'advance')[0].amount === -700 && (line(m, 'cash')[0]?.amount || 0) >= -200, m.lines);
await q(`INSERT INTO fine_notice (authority, number, fleet_id, plate, at, reason, amount, no_proof_why, person_id, step, strength, how, entered_by) VALUES ('Dubai Police', 'DP-LV-1', 'ecosine', 'X19999', now() - interval '6 days', 'Made up', 400, 'made up', 190, 1, 'strong', 'made up', 'ahsan')`);
m = (await send('/api/leavers/money/prepare', { person_id: 190, ...said })).body;
check('a fine nobody has decided is said and not taken off', line(m, 'fines')[0]?.amount === null && /400\.00/.test(line(m, 'fines')[0].note) && m.net === sum, line(m, 'fines'));
check('the split is pure: oldest charge first, then the advance', JSON.stringify(share(350, { deductions: [{ id: 1, left: 200 }, { id: 2, left: 100 }], advance: 500 })) === JSON.stringify({ deductions: [{ id: 1, left: 200, take: 200 }, { id: 2, left: 100, take: 100 }], advance: 50, over: 0 }));

console.log('\n4. a second person, and the account');
const before = await book(190);
const p = await save('/api/leavers/money/prepare', { person_id: 190, ...said });
check('it is kept for a second person and nothing is written yet', p.status === 200 && JSON.stringify(await book(190)) === JSON.stringify(before));
check('the person who prepared it cannot approve it', (await send('/api/leavers/money/answer', { id: p.body.id, answer: 'approve' })).status === 400);
r = await save('/api/leavers/money/answer', { id: p.body.id, answer: 'approve', by: 'haseeb' });
check('a second person approves', r.status === 200, r.body);
let now = await book(190);
check('nobody shows as owing what was kept back', now.deduction === 0 && now.advance === 0, now);
check('what the company still owes on the pay side is what the bank has to pay of it', r2(-now.pay) > 0 && r2(-now.pay) <= m.transfer, [now.pay, m.transfer]);
const kinds = (await q(`SELECT type_code AS t, source_ref AS r FROM driver_ledger_standing WHERE source_ref = $1`, [`last_money:${p.body.id}`])).map((x) => x.t);
check('each part is a line of its own, all with one reference', ['salary', 'kept_from_pay', 'deduction_taken', 'repayment'].every((t) => kinds.includes(t)), kinds);
const run = await send('/api/pay/run/prepare', { month: M0 });
check('the pay run of the month leaves the driver out: the pay is recorded', run.status === 200 && run.body.left_out >= 1, run.body);
const { accountOwed } = await import('../api/last_money.js'); const left = await accountOwed(q, 190);
check('the fine is not taken a second time', left.deductions.length === 0 && left.advance === 0, left);
const entry = (await q(`SELECT id::int AS id FROM driver_ledger_standing WHERE source_ref = $1 LIMIT 1`, [`last_money:${p.body.id}`]))[0].id;
check('paid: the day and the reference', (await save('/api/leavers/money/paid', { id: p.body.id, paid_on: today, ref: 'MADE-UP-1' })).status === 200);
now = await book(190); check('…and the pay book is even', now.pay === 0, now);
const svc = await get('/api/pay/service'); const his = svc.payments.find((x) => x.person_id === 190);
check('End of service holds its part, approved by the same two people', his?.state === 'agreed' && his.entered_by === 'ahsan' && his.approved_by === 'haseeb' && r2(his.paid + his.taken_off) === r2(his.service_amount + his.leave_amount), his);
check('…and cannot be undone there alone', (await send('/api/pay/service/undo', { payment_id: his.id, why: 'made up' })).status === 409);
const done = await get('/api/leavers/one?person=190');
check('both money steps close themselves', step(done, 'pay').state === 'done' && step(done, 'service').state === 'done');

const led = await mountAll(a.pg, {}); const fix = await (async () => { const x = await fetch(`http://127.0.0.1:${led.port}/api/ledger/entry`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reverses_id: entry, entered_by: 'ahsan', note: 'made up' }) }); return { status: x.status, body: await x.json() }; })(); led.server.close();
check('one line of it cannot be corrected alone: the answer names the page', fix.status >= 400 && /Leaving drivers/.test(JSON.stringify(fix.body)), fix);

console.log('\n5. taken back');
r = await save('/api/leavers/money/undo', { id: p.body.id, why: 'The wrong amount was typed', by: 'haseeb' });
now = await book(190);
check('every line goes, and what the driver owed stands again', r.status === 200 && now.advance === before.advance && now.deduction === before.deduction && (now.pay || 0) === (before.pay || 0), [now, before]);
check('…the end of service in it too', (await get('/api/pay/service')).payments.find((x) => x.id === his.id).state === 'undone' && (await accountOwed(q, 190)).deductions.length === 1);
check('it cannot be taken back twice', (await send('/api/leavers/money/undo', { id: p.body.id, why: 'again' })).status === 409);

console.log('\n6. an end of service paid on its own page writes what it took off');
const due = (await get('/api/pay/service')).leavers.find((x) => x.person_id === 190);
check('more than stands on the account cannot be taken off', (await send('/api/pay/service/paid', { person_id: 190, paid_on: today, ref: 'MADE-UP-2', taken_off: '2000', taken_off_why: 'the advance', paid: String(r2(due.total - 2000)) })).status === 400);
r = await save('/api/pay/service/paid', { person_id: 190, paid_on: today, ref: 'MADE-UP-2', taken_off: '600', taken_off_why: 'the fine and the advance', paid: String(r2(due.total - 600)) });
check('the form says what will be written', r.status === 200 && r.body.checks.some((c) => c.ok && /250\.00 for traffic fine/.test(c.text) && /350\.00 of the advance/.test(c.text)), r.body);
const pay = (await get('/api/pay/service')).payments.find((x) => x.state === 'waiting');
r = await save('/api/pay/service/answer', { payment_id: pay.id, answer: 'approve', by: 'haseeb' }); now = await book(190);
check('approved: the fine is off the account and the advance is lower by the rest', r.status === 200 && now.deduction === 0 && now.advance === 350, [r.body, now]);
check('undone: both stand again', (await save('/api/pay/service/undo', { payment_id: pay.id, why: 'made up' })).status === 200 && (await book(190)).advance === 700 && (await book(190)).deduction === 250);

console.log('\n7. more is owed than is due');
await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by) SELECT 191, 'Driver 41', 'made up', $1::date, code, direction, book, 5000, 'Made up', 'none', 'ahsan' FROM ledger_type WHERE code = 'damage'`, [plus(today, -40)]);
check('with papers missing, end of service has to be left for later with a reason', (await send('/api/leavers/money/prepare', { person_id: 191 })).status === 400);
const gone = { person_id: 191, service_later: 'HR waits for the contract', pay: [{ month: `${plus(today, -25).slice(0, 7)}-01`, amount: '1200', why: 'Agreed' }] };
await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by) SELECT 191, 'Driver 41', 'made up', $1::date, code, direction, book, -500, 'typed by hand', 'none', 'ahsan' FROM ledger_type WHERE code = 'salary'`, [plus(today, -120)]);
r = await send('/api/leavers/money/prepare', gone);
check('pay recorded before and never recorded as paid is said, and is not in the figure', r.body.still_owed === 3800 && r.body.lines.some((x) => x.key === 'unpaid' && x.amount === null && /AED 500\.00/.test(x.note)), r.body.lines);
r = await save('/api/leavers/money/prepare', { ...gone, unpaid_why: 'Never collected, says the bank' });
check('nothing is paid out and the rest is said, with that pay in it', r.status === 200 && r.body.transfer === 0 && r.body.still_owed === 3300 && r.body.net === -3300 && /still owes AED 3,300\.00/.test(r.body.sentence), r.body);
r = await save('/api/leavers/money/answer', { id: r.body.id, answer: 'approve', by: 'haseeb' }); now = await book(191);
check('the account keeps the rest as owed, and the pay book is even', r.status === 200 && now.deduction === 3300 && now.pay === 0, [r.body, now]);
check('the step says end of service is left for later', /Left for later/.test(step(await get('/api/leavers/one?person=191'), 'service').sees || ''));

console.log('\n8. tolls kept over, an advance paid back twice, and a figure that is final (review of 2026-12-28)');
{
  const lines = async () => (await get('/api/leavers/money?person=190')).now.lines; const of = (x, k, month = null) => x.find((i) => i.key === k && (!month || i.month === month)); const EM = plus(`${plus(M1, 32).slice(0, 7)}-01`, -1);
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) VALUES ('uber', 'ecosine', 'Driver 40', 'U-PAY-GONE', $1, 0, 150, 'statement')`, [plus(M0, 9)]);
  let x = await lines(); check('a toll refund kept over, and the next statement not in: nothing is said of what is left yet', !of(x, 'tolls_kept') && !of(x, 'tolls'), x.map((i) => i.key));
  const [i] = await q(`INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, loaded_by) VALUES ('salik', 'ecosine', 'practice-ecosine', $1, $2, 'x.csv', 'made-up-x', 'x', '{}', 400, 400, 1, 1, 0, 'ok', 'ahsan') RETURNING id`, [M1, EM]);
  x = await lines(); check('what is left at the end stands on a line that says it is not paid out', of(x, 'tolls_kept')?.amount === null && /AED 150\.00 .*it is not paid out/.test(of(x, 'tolls_kept').note), x.map((k) => [k.key, k.note]));
  await q(`INSERT INTO toll_crossing (import_id, fleet_id, account, line_no, crossed_at, crossed_day, gate, plate, amount) SELECT $1, 'ecosine', 'practice-ecosine', 1, requested_at + interval '10 minutes', (requested_at AT TIME ZONE 'Asia/Dubai')::date, 'Gate 1', plate, 400 FROM trip WHERE driver_ext_id = 'U-PAY-GONE' AND (requested_at AT TIME ZONE 'Asia/Dubai')::date >= $2::date ORDER BY requested_at LIMIT 1`, [i.id, M1]); await (await import('../src/toll_match.js')).matchTolls(q, {});
  x = await lines(); check('the refund kept over from the month before comes off the tolls of the next', of(x, 'tolls', M1)?.amount === -250 && !of(x, 'tolls_kept'), x.map((k) => [k.key, k.month, k.amount]));
  /* HIS LAST MONTH IS THE LAST ONE THAT CAN PAY IT. Uber named refunds of his
     tolls in weeks after the month was over: they counted in the month of that
     week, which pays no man who left, and he paid for tolls Uber had paid back. */
  const back = async (from, week, amount) => { const [t] = await q(`SELECT external_id AS id FROM trip WHERE driver_ext_id = 'U-PAY-GONE' AND (requested_at AT TIME ZONE 'Asia/Dubai')::date >= $1::date ORDER BY requested_at LIMIT 1`, [from]); await q(`INSERT INTO uber_toll_refund (trip_external_id, week, fleet_id, driver_ext_id, amount) VALUES ($1, date_trunc('week', $2::date + 6)::date, 'ecosine', 'U-PAY-GONE', $3)`, [t.id, week, amount]); };
  await back(M1, plus(EM, 1), 60); x = await lines(); check('a refund Uber named in a week after his last month comes off his tolls', of(x, 'tolls', M1)?.amount === -190, x.map((k) => [k.key, k.month, k.amount]));
  /* The rules say from which month tolls are charged at all; here both are. */
  const rulesWere = await q(`SELECT id, rules FROM pay_rule_version`); await q('ALTER TABLE pay_rule_version DISABLE TRIGGER USER'); await q(`UPDATE pay_rule_version SET rules = rules || '{"first_paid_month":"2026-01-01"}'::jsonb`);
  await back(M0, plus(M1, 1), 25); x = await lines(); check('and so does one of the month before, named in the last', of(x, 'tolls', M1)?.amount === -165 && !of(x, 'tolls', M0), x.map((k) => [k.key, k.month, k.amount]));
  await q('ALTER TABLE toll_crossing DISABLE TRIGGER USER'); const move = (from) => q(`UPDATE toll_crossing c SET crossed_at = t.at, crossed_day = (t.at AT TIME ZONE 'Asia/Dubai')::date FROM (SELECT min(requested_at) + interval '10 minutes' AS at FROM trip WHERE driver_ext_id = 'U-PAY-GONE' AND (requested_at AT TIME ZONE 'Asia/Dubai')::date >= $2::date) t WHERE c.import_id = $1`, [i.id, from]); await move(M0); x = await lines();
  check('and where the toll itself was in the month before, both refunds come off it there', of(x, 'tolls', M0)?.amount === -165 && !of(x, 'tolls', M1) && !of(x, 'tolls_kept'), x.map((k) => [k.key, k.month, k.amount]));
  /* On the rules as the operator has them the month before may be one nobody was
     paid for by the rules: its toll is charged here all the same, so what Uber
     paid back of it counts here too. Nor may it hang on the last month being
     worked out: with nothing due for that one the refund was lost (2026-12-29). */
  const first = (m) => q(`UPDATE pay_rule_version SET rules = rules || jsonb_build_object('first_paid_month', $1::text)`, [m]); await first(M1); x = await lines();
  check('also where the rules pay their first month after it', of(x, 'tolls', M0)?.amount === -165, x.map((k) => [k.key, k.month, k.amount])); await first('2026-01-01');
  await q(`INSERT INTO pay_nothing_due (person_id, month, why, said_by) VALUES (190, $1, 'made up', 'ahsan')`, [M1]); x = await lines(); check('and where nothing is due for the last one', of(x, 'tolls', M0)?.amount === -225, x.map((k) => [k.key, k.month, k.amount])); await q(`UPDATE pay_nothing_due SET undone_by = 'ahsan', undone_at = now(), undone_why = 'made up' WHERE person_id = 190 AND month = $1`, [M1]);
  await move(M1); await q('ALTER TABLE toll_crossing ENABLE TRIGGER USER'); for (const v of rulesWere) await q(`UPDATE pay_rule_version SET rules = $2::jsonb WHERE id = $1`, [v.id, JSON.stringify(v.rules)]); await q('ALTER TABLE pay_rule_version ENABLE TRIGGER USER'); await q(`DELETE FROM uber_toll_refund WHERE driver_ext_id = 'U-PAY-GONE' AND trip_external_id NOT LIKE 'made-up%'`);
  /* The statement is in, and what is missing is Uber's report of one week. */
  const [wk] = await q(`DELETE FROM uber_payments_week WHERE fleet_id = 'ecosine' AND week = (SELECT min(week) FROM uber_payments_week WHERE fleet_id = 'ecosine' AND week >= $1::date) RETURNING week::text AS w, through::text AS t`, [M1]);
  const told = (await save('/api/leavers/money/prepare', { person_id: 190, ...said, pay: [{ month: M1, amount: '900', why: 'Agreed' }] })).body; await save('/api/leavers/money/answer', { id: told.id, answer: 'refuse', by: 'haseeb', why: 'Uber\u2019s report comes first' }); const line = of(told.lines || [], 'tolls_said', M1);
  check('Uber\u2019s report is what is missing: beside a pay typed by hand the line about his tolls says that, and not that the statement is', /What Uber paid back .*not in yet.*, so they are not taken off/.test(line?.note) && !/Salik statement/.test(line.note), line || told);
  await q(`INSERT INTO uber_payments_week (fleet_id, week, through, has_tolls, orders, tolls, read_at) VALUES ('ecosine', $1, $2, true, 1, 0, $1::date + interval '30 days')`, [wk.w, wk.t]);

  /* 700.00 is advanced: 900.00 paid back is 200.00 too much, and a refund already reached him. */
  const put = (code, amount) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by) SELECT 190, 'Driver 40', 'made up', $1::date, code, direction, book, $3::numeric * direction, 'Made up', 'cash', 'ahsan' FROM ledger_type WHERE code = $2 RETURNING id`, [plus(today, -6), code, amount]);
  await put('repayment', 900); const b0 = await book(190); const was = await get('/api/leavers/money?person=190'); x = was.now.lines;
  check('what was paid back beyond the advance is a line of its own, in the driver\u2019s favour', b0.advance === -200 && of(x, 'overpaid')?.amount === 200 && !of(x, 'advance'), x.map((k) => [k.key, k.amount]));
  /* WHOSE THE CROSSING IS, AS IT STANDS NOW. Another man's booking came over it
     after the hour's look: his last money still took it. */
  const { matchTolls } = await import('../src/toll_match.js'); const [cr] = await q(`SELECT c.id::text AS id, c.plate, c.crossed_at AS at FROM toll_crossing c WHERE c.import_id = $1`, [i.id]); const whose = async () => (await q(`SELECT person_id::int AS p FROM toll_match WHERE crossing_id = $1`, [cr.id]))[0].p;
  const late = () => q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price) SELECT 'uber', 'ecosine', 'late-one', p.external_id, 'x', $1, $2::timestamptz - interval '1 minute', $2::timestamptz + interval '1 minute', 'completed', 10 FROM driver_platform_id p WHERE p.driver_id NOT IN (190, 191) AND p.detached_at IS NULL AND p.platform = 'uber' ORDER BY p.driver_id LIMIT 1`, [cr.plate, cr.at]);
  await q(`UPDATE trip SET ended_at = requested_at + interval '1 minute' WHERE driver_ext_id = 'U-PAY-GONE' AND requested_at < $1::timestamptz AND ended_at >= $1::timestamptz`, [cr.at]); /* his own ride is over by then: only the other man's runs */
  await matchTolls(q, {}); const w1 = await whose(); await late(); const moved = (await save('/api/leavers/money/prepare', { person_id: 190, ...said })).body; if (moved.id) await save('/api/leavers/money/answer', { id: moved.id, answer: 'refuse', by: 'haseeb', why: 'made up' });
  check('his last money looks again at who had the car, before it takes a toll', w1 === 190 && (await whose()) !== 190 && !of(moved.lines || [], 'tolls', M1), [w1, await whose(), moved.lines?.map((k) => [k.key, k.amount]), moved.error]);
  await q(`DELETE FROM trip WHERE external_id = 'late-one'`); await matchTolls(q, {});
  const ask = { person_id: 190, ...said }; let w = await save('/api/leavers/money/prepare', ask); check('\u2026and in the one figure', w.status === 200 && r2(w.body.lines.reduce((s, k) => s + (k.amount || 0), 0)) === w.body.net && of(w.body.lines, 'overpaid').amount === 200, w.body);
  const yes = await save('/api/leavers/money/answer', { id: w.body.id, answer: 'approve', by: 'haseeb' }); await save('/api/leavers/money/paid', { id: w.body.id, paid_on: today, ref: 'MADE-UP-3' }); const b1 = await book(190);
  check('approved and paid, the advance is level and so is the pay', yes.status === 200 && b1.advance === 0 && b1.pay === 0, [yes.body, b1]);
  /* What it took is out, as after a pay run: a crossing it charged could still be
     left with the company, and "no driver is charged for them" was said, and a
     late booking moved it to another driver, whose run charged it again. */
  const leave = () => save('/api/salik/decide', { ids: [cr.id], bearer: 'company', why: 'made up' }); const no1 = await leave(); await late(); await matchTolls(q, {}); const stands = await whose();
  check('a toll his last money took is not given to anybody else after it', no1.status === 409 && /last money already covers the tolls/.test(no1.body.detail) && stands === 190, [no1, stands]);
  await save('/api/leavers/money/undo', { id: w.body.id, why: 'made up', by: 'haseeb' }); await matchTolls(q, {}); check('\u2026and once it is taken back, it is the driver\u2019s whose booking was running', (await whose()) !== 190); await q(`DELETE FROM trip WHERE external_id = 'late-one'`);
  check('taken back, the 200.00 stands again', (await book(190)).advance === -200, await book(190));
  await put('refund', 60); check('a refund that reached the driver is not paid out again', (await accountOwed(q, 190)).overpaid === 14000 && (await accountOwed(q, 190)).advance === 0, await accountOwed(q, 190));

  await q(`UPDATE trip SET price = NULL, raw = '{}'::jsonb WHERE external_id = (SELECT min(external_id) FROM trip WHERE driver_ext_id = 'U-PAY-GONE' AND (requested_at AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date + 9 AND $1::date + 20)`, [M0]);
  const p0 = of(await lines(), 'pay', M0); check('pay on what is known says that it is final', p0.state === 'estimate' && /on what is known and final/.test(p0.note), p0);
}

console.log('\n9. a month paid without its tolls, a run that paid the second month, and coming back (review of 2026-12-29)');
{
  /* A company of its own: section 8 leaves the first one with much on it. */
  const c = await buildPractice([]); const q = c.q; await uberReads(q); const srv = c.app.listen(0); const at = `http://127.0.0.1:${srv.address().port}`;
  const now = async () => (await (await fetch(`${at}/api/leavers/money?person=190`)).json()).now; const post = async (p, b) => { const r = await fetch(at + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...b }) }); return { status: r.status, body: await r.json() }; };
  const tolls = (x, m) => x.lines.find((l) => l.key === 'tolls' && l.month === m)?.amount ?? null; const EM = plus(`${plus(M1, 32).slice(0, 7)}-01`, -1);
  const { matchTolls } = await import('../src/toll_match.js'); const { KEPT_OVER } = await import('../src/pay/facts.js');
  await q('ALTER TABLE pay_rule_version DISABLE TRIGGER USER'); await q(`UPDATE pay_rule_version SET rules = rules || '{"first_paid_month":"2026-01-01"}'::jsonb`); await q('ALTER TABLE pay_rule_version ENABLE TRIGGER USER');
  const statement = async (from, to, name) => (await q(`INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, loaded_by) VALUES ('salik', 'ecosine', 'practice-ecosine', $1, $2, 'x.csv', $3, 'x', '{}', 400, 400, 1, 1, 0, 'ok', 'ahsan') RETURNING id`, [from, to, name]))[0].id;
  const cross = async (imp, from, amount, line) => (await q(`INSERT INTO toll_crossing (import_id, fleet_id, account, line_no, crossed_at, crossed_day, gate, plate, amount) SELECT $1, 'ecosine', 'practice-ecosine', $4, requested_at + interval '10 minutes', (requested_at AT TIME ZONE 'Asia/Dubai')::date, 'Gate 1', plate, $3 FROM trip WHERE driver_ext_id = 'U-PAY-GONE' AND (requested_at AT TIME ZONE 'Asia/Dubai')::date >= $2::date ORDER BY requested_at LIMIT 1 RETURNING id::text AS id`, [imp, from, amount, line]))[0].id;
  const ride = async (id, day) => { await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price) VALUES ('uber', 'ecosine', $1, 'U-PAY-GONE', 'Driver 40', 'X19999', ($2::date + time '03:00')::timestamp AT TIME ZONE 'Asia/Dubai', ($2::date + time '03:20')::timestamp AT TIME ZONE 'Asia/Dubai', 'completed', 80)`, [id, day]); return id; };
  const refund = (trip, day, amount) => q(`INSERT INTO uber_toll_refund (trip_external_id, week, fleet_id, driver_ext_id, amount) VALUES ($1, date_trunc('week', $2::date + 6)::date, 'ecosine', 'U-PAY-GONE', $3)`, [trip, day, amount]);

  /* THE STATEMENT IS HALF IN when a leaver has to be paid, so his pay is typed and
     no toll is taken off. The crossing was then nobody's to decide: "his last
     money already covers the tolls", which was not so. */
  const half = await statement(M1, plus(M1, 14), 'made-up-half'); const one = await cross(half, M1, 40, 1); await matchTolls(q, {});
  const whose = async (id) => (await q(`SELECT state, person_id::int AS p, how FROM toll_whose WHERE crossing_id = $1`, [id]))[0]; const w0 = await whose(one);
  const p = await post('/api/leavers/money/prepare', { person_id: 190, pay: [{ month: M1, amount: '2100', why: 'Agreed' }] }); const y = await post('/api/leavers/money/answer', { id: p.body.id, answer: 'approve', by: 'haseeb' }); const w1 = await whose(one);
  check('a last money paid without the tolls of a month: from its approval the crossing waits for a person', p.status === 200 && p.body.lines.some((l) => l.key === 'tolls_said' && l.month === M1) && tolls(p.body, M1) === null && y.status === 200 && w0.p === 190 && w1.state === 'doubtful' && w1.p === null && /His pay for that month is already out, so a person decides/.test(w1.how), [p.body.detail || p.body.lines?.map((l) => [l.key, l.month, l.amount]), y.body, w0, w1]);
  const him = await post('/api/salik/decide', { ids: [one], bearer: 'driver', person_id: 190, why: 'made up' });
  check('\u2026not to be put on him, whom no later pay charges, and the answer says why', him.status === 409 && /last money was approved without the tolls of .*Leave these with the company/.test(him.body.detail), him);
  const co = await post('/api/salik/decide', { ids: [one], bearer: 'company', why: 'nobody charged him', dry_run: true }); check('\u2026and it can be left with the company', co.status === 200 && /left with the company/.test(co.body.sentence), co);
  /* One still named as his, as a toll the platform never refunds stays: it is the company's to take too. */
  await q(`UPDATE toll_match SET person_id = 190, strength = 'strong' WHERE crossing_id = $1`, [one]); const free = await post('/api/salik/decide', { ids: [one], bearer: 'company', why: 'nobody charged him', dry_run: true }); check('\u2026also while it still stands under his name', (await whose(one)).p === 190 && free.status === 200, free);
  await post('/api/leavers/money/undo', { id: p.body.id, why: 'made up', by: 'haseeb' }); const again = await post('/api/leavers/money/prepare', { person_id: 190, pay: [{ month: M1, amount: '2100', why: 'Agreed' }] }); check('taken back and prepared again, it is his at once', (await whose(one)).p === 190, [again.body.detail, await whose(one)]); await post('/api/leavers/money/answer', { id: again.body.id, answer: 'refuse', by: 'haseeb', why: 'made up' });

  /* THE FIRST MONTH'S TOLLS ARE NOT KNOWN: nobody charges them, so what came back
     of them is not his, and what came back of the month before both still is. */
  await q(`UPDATE toll_crossing SET live = false WHERE id = $1`, [one]).catch(async () => { await q('ALTER TABLE toll_crossing DISABLE TRIGGER USER'); await q(`UPDATE toll_crossing SET live = false WHERE id = $1`, [one]); await q('ALTER TABLE toll_crossing ENABLE TRIGGER USER'); });
  const whole = await statement(M1, EM, 'made-up-whole'); await cross(whole, M1, 100, 1); const [m0] = await q(`SELECT id FROM statement_import WHERE account = 'practice-ecosine' AND covers_from = $1::date`, [M0]); await cross(m0.id, M0, 40, 70001); await matchTolls(q, {});
  const old = await ride('gone-old', plus(M0, -6)); const mid = await ride('gone-mid', plus(M0, 2)); await refund(old, plus(M1, 1), 30); await refund(old, plus(M0, 8), 5); await refund(mid, plus(M1, 1), 25);
  let x = await now(); check('both months known: every refund is used once, over the two', r2((tolls(x, M0) || 0) + (tolls(x, M1) || 0)) === -80, x.lines.map((l) => [l.key, l.month, l.amount]));
  const [wk] = await q(`DELETE FROM uber_payments_week WHERE fleet_id = 'ecosine' AND week = (SELECT min(week) FROM uber_payments_week WHERE fleet_id = 'ecosine' AND week >= $1::date) RETURNING week::text AS w, through::text AS t`, [M0]);
  const q1 = await post('/api/leavers/money/prepare', { person_id: 190, dry_run: true, pay: [{ month: M0, amount: '1100', why: 'Agreed' }, { month: M1, amount: '2100', why: 'Agreed' }] });
  check('the first not known: the second is charged less what came back of the month before both, and not of the first', tolls(q1.body, M0) === null && tolls(q1.body, M1) === -65, q1.body.detail || q1.body.lines?.map((l) => [l.key, l.month, l.amount]));
  await q(`INSERT INTO uber_payments_week (fleet_id, week, through, has_tolls, orders, tolls, read_at) VALUES ('ecosine', $1, $2, true, 1, 0, $1::date + interval '30 days')`, [wk.w, wk.t]);

  /* A RUN HAS PAID THE SECOND MONTH, and used what Uber named in it. */
  const salary = async (month, ref) => (await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, source_ref) SELECT 190, 'Driver 40', 'pay', $1::date, code, direction, book, 1000 * direction, 'run', 'none', 'ahsan', $2 FROM ledger_type WHERE code = 'salary' RETURNING id`, [month, ref]))[0].id;
  await q(`DELETE FROM uber_toll_refund WHERE trip_external_id = 'gone-old'`); await q('BEGIN'); await salary(EM, 'pay_run:9:9'); x = await now(); await q('ROLLBACK');
  check('a run paid the second month: the refund it used is not used again in the first', tolls(x, M0) === -40 && tolls(x, M1) === null, x.lines.map((l) => [l.key, l.month, l.amount]));
  x = await now(); check('\u2026and with no such run it is used there', tolls(x, M0) === -15, x.lines.map((l) => [l.key, l.month, l.amount]));

  /* WHAT A RUN KEPT OVER, used by his last money, and his again when he came back. */
  const [v] = await q(`SELECT id FROM pay_rule_version ORDER BY id DESC LIMIT 1`); const [run] = await q(`INSERT INTO pay_run (month, version_id, prepared_by, approved_by, approved_at) VALUES ($1, $2, 'ahsan', 'haseeb', now()) RETURNING id::int AS id`, [M0, v.id]); const s = await salary(plus(M1, -1), `pay_run:${run.id}:1`);
  await q(`INSERT INTO pay_run_person (run_id, person_id, name, plan, state, pay, tolls, toll_carry_out, deductions, advance, transfer, result, salary_entry_id) VALUES ($1, 190, 'Driver 40', 'company', 'ready', 1000, 0, 30, 0, 0, 1000, '{"tolls":{"carry_in":0}}', $2)`, [run.id, s]);
  const kept = async (month) => Number((await q(KEPT_OVER('rp.person_id = 190', '$1::date'), [month]))[0]?.carry || 0); const M2 = plus(EM, 1); const k0 = [await kept(M1), await kept(M2)];
  const last = await post('/api/leavers/money/prepare', { person_id: 190, pay: [{ month: M1, amount: '2100', why: 'Agreed' }] }); const ok = await post('/api/leavers/money/answer', { id: last.body.id, answer: 'approve', by: 'haseeb' }); const k1 = [await kept(M1), await kept(M2)];
  check('what a run kept over is used by his last money, and not again by the run of a month he came back in', k0.join() === '30,30' && ok.status === 200 && k1.join() === '30,0', [k0, k1, last.body.detail, ok.body]);
  await post('/api/leavers/money/undo', { id: last.body.id, why: 'made up', by: 'haseeb' }); check('\u2026and is his again once that is taken back', (await kept(M2)) === 30);
  srv.close();
}

console.log('\n10. who may, and the To do list');
const lv = (code, e) => liftForRoles({ ...ROLE[code].levels }, e, [code]);
const opens = (code, method, path) => { const e = lookupEntry(method, path); const L = lv(code, e); return subjectsFor(e, [code]).some((c) => ['M', 'F'].includes(L[c])) && (!e.cap || [e.cap, ...(e.capAny || [])].some((c) => ROLE[code].caps.includes(c))); };
for (const [code, path, what] of [['HRO', '/api/leavers/open', 'HR starts a list'], ['OPS', '/api/leavers/step', 'Operations closes the car'], ['CLK', '/api/leavers/step', 'the Cash desk closes the cash'], ['FIN', '/api/leavers/money/prepare', 'Finance prepares the last money'], ['MGT', '/api/leavers/money/answer', 'Management approves it']]) check(what, opens(code, 'POST', path));
check('HR and Operations do not see the last money', !opens('HRO', 'GET', '/api/leavers/money') && !opens('OPS', 'GET', '/api/leavers/money'));
check('Finance sees the last day in it', lv('FIN', lookupEntry('GET', '/api/leavers/money')).HR === 'F');
check('every step has somebody who may close it', Object.values(STEPS).every((s) => ROLE[s.owner].caps.some((c) => s.caps.includes(c))));
const items = await todoItems(q, { today, month: a.THIS });
check('the To do list has a plain line for each owner, with a count and no name', items.length > 0 && items.every((i) => i.count > 0 && i.owners.length && i.href[0] === 'leavers' && !/Driver \d|AED/.test(i.text)), items);

server.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
