/* PAY, FROM THE RULES TO THE DRIVER'S ACCOUNT, through the real routes.
   ─────────────────────────────────────────────────────────────────────────
   api/pay_routes.js, pay_run_routes.js, salik_routes.js, fine_routes.js,
   pay_gate.js. On real Postgres rules (PGlite), made-up people only.

   REVERSIONS (each run 2026-12-25, failed as named, then put back):
     facts.js, `- takenOf` out of the deductions      → a fine taken twice
     pay_run_routes.js, the second-person check out   → his own run approved
     pay_run_routes.js, the stopped check out         → past the law's limit
     pay_run_routes.js, the `moved` check out         → a run nobody saw
     pay_run_routes.js, `!have.has` out               → a man paid twice
     pay_run_routes.js, the kept_from_pay line out    → he is owed what was kept
     cost_statement.js, lessCharged() out             → tolls counted twice
     cost_statement.js, openFines() out               → an undecided fine unseen
     pay_gate.js made to answer shown                 → names while it is closed
     pay_routes.js, the Owner check out               → anybody opens it
     fine_routes.js, the other-person check out       → his own fine charged
     salik_routes.js and cost_routes.js, `paid` and `taken` out → tolls that
       move under an approved run
     salik_routes.js, the doubtful let back into `by` → a crossing on two rows
     pay_routes.js, `noRefund: 'driver'` out          → a hotel toll on nobody
     pay_run_routes.js, matchTolls out of prepare     → a run looks again
     engine.js, `ran` set to null                     → AED 806 to come off a
       man whose run took 100 */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { uberReads } from './uber_reads.mjs';
import { mountAll } from './mount.mjs';
import { makeNetSplit } from '../api/net_split.js';
import { W, F } from '../src/pay/facts.js';
import { payPass } from '../src/pay/estimate.js';

delete process.env.PAY_BY_DRIVER;
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;
const pg = new PGlite(); await applySchema(pg); await uberReads((t, p) => pg.query(t, p));
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
/* Somebody signed in while signing in is optional, as a header of this test. */
const m = await mountAll(pg, { pre: (app) => app.use((req, res, next) => { const h = req.headers['x-as']; if (h) req.fm = { mode: 'report', kind: 'user', user: { email: h }, access: { caps: h.startsWith('owner') ? ['cost.policy'] : ['cost.record'] } }; next(); }) });
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const post = async (path, body, by = 'ahsan', as = null) => { const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(as ? { 'x-as': as } : {}) }, body: JSON.stringify({ by, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const save = (path, body, by, as) => post(path, { ...body, dry_run: false }, by, as);

/* ── dates that are true on any day this runs ─────────────────────────── */
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const first = (d) => `${d.slice(0, 7)}-01`;
const M = first(plus(first(today), -1)); const E = plus(first(today), -1); const NOW = first(today); const M0 = first(plus(M, -1));
const d = (n) => plus(M, n - 1);

/* ── six made-up people in the last finished month ────────────────────── */
const NAMES = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((x) => `Test Driver ${x}`);
await q(`INSERT INTO driver (id, full_name) SELECT i, n FROM unnest($1::text[]) WITH ORDINALITY AS x(n, i)`, [NAMES]);
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) SELECT 'T1000' || i, 'ecosine', 'Make', 'Model', 2023, 'MADEUP' || i FROM generate_series(1, 6) i`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'),('uber','U-2',2,'human'),('hotel','H-3',3,'human'),('uber','U-4',4,'human'),('uber','U-5',5,'human'),('uber','U-6',6,'human')`);
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES (1,'company','commissioned','2026-01-01','t'),(2,'company','commissioned','2026-01-01','t'),(3,'company','fixed_salary','2026-01-01','t'),(5,'investor',NULL,'2026-01-01','t'),(6,'company','commissioned','2026-01-01','t')`);
/* The first version starts in December 2026 and pays from January 2027: a month
   before that is a trial and nobody can approve it (test/pay_by_hand.test.mjs).
   So these months have a version of their own that pays from the start. */
const SEEDED = M >= '2027-01-01';
const [seed] = await q(`SELECT rules FROM pay_rule_version ORDER BY id LIMIT 1`);
if (!SEEDED) await q(`INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, approved_by, approved_at) VALUES ($2::date, $1, 'made up for the test', 'one', 'two', now())`, [JSON.stringify({ ...seed.rules, first_paid_month: '2026-01-01' }), M < '2026-12-01' ? '2026-01-01' : '2026-12-01']);
let n = 0;
const trip = (pf, acct, plate, at, price, fee = null) => q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw)
    VALUES ($1,'ecosine',$2,$3,'Test Driver',$4,$5::timestamptz,$5::timestamptz + interval '30 minutes','completed',$6,'card','AED',10,$7)`, [pf, `t${++n}`, acct, plate, at, price, JSON.stringify(fee == null ? {} : { uber_payments: { service_fee: fee } })]);
const PER = { 1: 2500, 2: 625, 4: 500, 5: 1000, 6: 400 };
const last = Number(E.slice(8));
for (let i = 1; i <= last; i += 1) {
  if (i <= 8) for (const [p, price] of Object.entries(PER)) await trip('uber', `U-${p}`, `T1000${p}`, `${d(i)}T10:00:00+04`, price, -price * 0.2);
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber','ecosine',$1,'statement',0,0,0,0,$2,0,$3)`, [d(i), i <= 8 ? 7.01 : 0, i <= 8 ? 10 : 0]);
  if (i <= 8) await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) VALUES ('uber','ecosine','Test Driver One','U-1',$1,7.01,10,'statement')`, [d(i)]);
}
await trip('hotel', 'H-3', 'T10003', `${d(8)}T15:00:00+04`, 250);
const LED = (person, type, amount, on) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, period_start, period_end)
    SELECT $1::bigint, 'x', 'test', $2::date, t.code, t.direction, t.book, $4::numeric * t.direction, 'made up for the test', 'none', 'tester', CASE WHEN t.code = 'salary' THEN $5::date END, CASE WHEN t.code = 'salary' THEN $2::date END FROM ledger_type t WHERE t.code = $3 RETURNING id::int AS id`, [person, on, type, amount, M]).then((r) => r[0].id);
const fine = await LED(1, 'traffic_fine', 600, d(3)); await LED(1, 'cash_advance', 1000, d(2)); await LED(2, 'damage', 900, d(5)); await LED(6, 'salary', 500, E);
const [imp] = await q(`INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, loaded_by)
    VALUES ('salik','ecosine','A1',$1,$2,'made-up.csv','sha','x','{}',0,0,0,0,0,'ok','t') RETURNING id`, [M, E]);
const cross = (plate, at, amount) => q(`INSERT INTO toll_crossing (import_id, fleet_id, account, line_no, crossed_at, crossed_day, gate, plate, amount) VALUES ($1,'ecosine','A1',$2,$3::timestamptz,($3::timestamptz AT TIME ZONE 'Asia/Dubai')::date,'Gate',$4,$5) RETURNING id::int AS id`, [imp.id, ++n, at, plate, amount]).then((r) => r[0].id);
for (let i = 1; i <= 8; i += 1) await cross('T10001', `${d(i)}T10:10:00+04`, 14);
await cross('T10003', `${d(8)}T15:10:00+04`, 8); const lone = await cross('T10005', `${d(20)}T12:00:00+04`, 4);
await trip('uber', 'U-1', 'T10006', `${d(9)}T09:00:00+04`, 0.01, 0); await trip('uber', 'U-2', 'T10006', `${d(9)}T19:00:00+04`, 0.01, 0); const two = await cross('T10006', `${d(9)}T14:00:00+04`, 6);
const { matchTolls } = await import('../src/toll_match.js'); await matchTolls(q, {});
await payPass({ q, netSplit: makeNetSplit({ q, F, W }), today });
/* Pay of the last finished month is only estimated in the next one's first days. */
const { writeEstimate } = await import('../src/pay/estimate.js'); await writeEstimate({ q, netSplit: makeNetSplit({ q, F, W }), month: M, today });

console.log('\n1. pay by driver is closed until signing in is required');
const GATED = ['/api/pay/drivers', '/api/pay/driver?person=1', '/api/pay/terms', '/api/pay/leave', '/api/pay/profit', '/api/pay/run', '/api/salik/crossings?person=1'];
{
  for (const p of GATED) { const b = await get(p); check(`${p}: the reason, and nothing else`, b.shown === false && /signing in is not required/.test(b.why) && !!b.opens_when && Object.keys(b).length === 3, b); }
  const r = await get('/api/pay/rules'); const s = await get(`/api/salik?month=${M}`);
  check('the rules are shown, and name nobody', r.versions.length >= 1 && r.versions[0].lines.length > 5 && r.gate.shown === false && !NAMES.some((x) => JSON.stringify(r).includes(x)), r.gate);
  check('Salik shows its totals and no driver', s.by_driver === null && /signing in/.test(s.by_driver_why) && s.crossings === 11 && !NAMES.some((x) => JSON.stringify(s).includes(x)), s);
  for (const [p, b] of [['/api/pay/run/prepare', { month: M }], ['/api/pay/term', { person_id: 3, kind: 'basic_salary', amount: 3500, from_month: M, note: 'contract' }], ['/api/pay/leave', { person_id: 1, kind: 'sick', from_day: M, to_day: M }], ['/api/pay/run/approve', { id: 1 }], ['/api/pay/run/undo', { id: 1, why: 'xxx' }], ['/api/pay/run/paid', { run_id: 1 }], ['/api/pay/run/decide', { id: 1 }], ['/api/pay/run/drop', { id: 1 }], ['/api/pay/term/answer', { id: 1 }]]) {
    const x = await save(p, b); check(`${p} is refused`, x.status === 403 && /not shown yet/.test(x.body.detail), x);
  }
  check('somebody not signed in cannot open it', (await save('/api/pay/switch', { shown: true, why: 'I want to see it' })).status === 403);
  check('nor can somebody signed in who is not an Owner', (await save('/api/pay/switch', { shown: true, why: 'I want to see it' }, 'x', 'finance@example.test')).status === 403);
  const o = await save('/api/pay/switch', { shown: true, why: 'Trial month' }, 'x', 'owner@example.test');
  check('an Owner can, with a reason, and it is kept', o.status === 200 && (await q('SELECT set_by FROM pay_switch'))[0].set_by === 'owner@example.test', o);
  check('then it is open to everybody who can open the app', (await get('/api/pay/drivers')).shown === true);
  await save('/api/pay/switch', { shown: false, why: 'Trial over' }, 'x', 'owner@example.test');
  check('and closed again', (await get('/api/pay/drivers')).shown === false);
}
process.env.PAY_BY_DRIVER = 'practice';

console.log('\n2. the rules are dated versions');
{
  const free = (await get('/api/pay/rules')).versions[0]; const rules = structuredClone(free.rules); rules.charging_per_kwh = 1.4;
  const dry = await post('/api/pay/rules/propose', { effective_month: NOW, rules, what_changed: 'Dearer charging' });
  check('a check says what last month would have cost', dry.status === 200 && dry.body.id === null && dry.body.would_have.then > 0 && dry.body.changes.length === 1, dry);
  check('and saves nothing', (await get('/api/pay/rules')).versions.length === (SEEDED ? 1 : 2));
  check('a past month keeps its rules', (await post('/api/pay/rules/propose', { effective_month: M, rules, what_changed: 'Dearer charging' })).status === 400);
  check('the same rules are not a change', /same as/.test((await post('/api/pay/rules/propose', { effective_month: NOW, rules: free.rules, what_changed: 'Nothing' })).body.detail));
  const v = await save('/api/pay/rules/propose', { effective_month: NOW, rules, what_changed: 'Dearer charging' });
  check('saved, and waiting', v.status === 200 && (await get('/api/pay/rules')).versions.find((x) => x.id === v.body.id).state === 'waiting', v);
  check('one change waits at a time', (await save('/api/pay/rules/propose', { effective_month: NOW, rules, what_changed: 'Again' })).status === 409);
  check('not by the one who prepared it', /second person/.test((await save('/api/pay/rules/answer', { id: v.body.id, answer: 'approve' })).body.detail));
  const no = await save('/api/pay/rules/answer', { id: v.body.id, answer: 'refuse', why: 'Too dear' }, 'haseeb');
  check('turned down with a reason, and not answered twice', no.status === 200 && (await save('/api/pay/rules/answer', { id: v.body.id, answer: 'approve' }, 'haseeb')).status === 409, no);
}

console.log('\n3. what is agreed with one man, and leave');
{
  check('a hotel salary for a man on another plan is refused', /not on the hotel plan/.test((await save('/api/pay/term', { person_id: 1, kind: 'basic_salary', amount: 3500, from_month: M, note: 'contract' })).body.detail));
  const t = await save('/api/pay/term', { person_id: 3, kind: 'basic_salary', amount: '3,500', from_month: M, note: 'His contract' }); const a = await save('/api/pay/term', { person_id: 1, kind: 'advance_a_month', amount: 200, from_month: M, note: 'Signed paper' });
  check('typed, and it waits', t.status === 200 && a.status === 200, [t, a]);
  check('nobody approves his own', (await save('/api/pay/term/answer', { id: t.body.id, answer: 'approve' })).status === 400);
  for (const x of [t, a]) await save('/api/pay/term/answer', { id: x.body.id, answer: 'approve' }, 'haseeb');
  check('agreed', (await get('/api/pay/terms')).terms.every((x) => x.state === 'agreed'));
  const l = await save('/api/pay/leave', { person_id: 2, kind: 'annual_leave', from_day: d(12), to_day: d(14) });
  check('leave: three days, and what a day does to his pay is said to be a rule, not nothing', l.body.days === 3 && /is a rule on Pay rules/.test(l.body.sentence) && l.body.checks[0].ok === true, l);
  check('days he drove are said', /completed on 2 of these days/.test((await post('/api/pay/leave', { person_id: 2, kind: 'sick', from_day: d(7), to_day: d(8) })).body.checks[0].text));
  check('the same days twice are refused', (await save('/api/pay/leave', { person_id: 2, kind: 'sick', from_day: d(13), to_day: d(16) })).status === 409);
  const u = await save('/api/pay/leave', { undo: l.body.id, why: 'He came back' });
  const list = await get(`/api/pay/leave?month=${M}`);
  check('undone, kept on the list, and the days are free again', u.status === 200 && list.rows.length === 1 && list.rows[0].undone_why === 'He came back' && list.people === 0 && (await post('/api/pay/leave', { person_id: 2, kind: 'sick', from_day: d(13), to_day: d(16) })).status === 200, list);
}

console.log('\n4. Salik: cost = refunded + charged + left with the company, to the fils');
{
  const s = await get(`/api/salik?month=${M}`);
  const add = (x) => Math.round(x.refunded * 100) + Math.round(x.charged * 100) + Math.round(x.left * 100);
  check('the three parts are the cost', s.complete && close(s.cost, 130) && add(s) === 13000 && close(s.charged, 32) && close(s.refunded, 80), s);
  check('and what is left is the sum of its reasons', Math.round(s.reasons.reduce((a, r) => a + r.amount, 0) * 100) === Math.round(s.left * 100) && close(s.reasons.find((r) => r.key === 'no_refund').amount, 8) && close(s.reasons.find((r) => r.key === 'nobody').amount, 10), s.reasons);
  check('driver by driver: One paid 112, had 80 back, and pays 32', ((r) => close(r.cost, 112) && close(r.refund, 80) && close(r.pays, 32) && r.waiting === 1)(s.by_driver.find((r) => r.person_id === 1)), s.by_driver);
  check('no crossing is on two rows of the ladder: the rows are the statement', s.found.reduce((a, r) => a + r.crossings, 0) + s.doubtful.crossings === s.crossings && close(s.found.reduce((a, r) => a + r.amount, 0) + s.doubtful.amount, s.cost), [s.found, s.doubtful, s.crossings]);
  /* A refund on an account that is on no person record, and the week it is in
     not read: both were wrong on this page while pay had them right. */
  await q(`INSERT INTO uber_toll_refund (trip_external_id, week, fleet_id, driver_ext_id, amount) VALUES ('nobody-1', $1, 'ecosine', 'U-NOBODY', 7)`, [d(3)]); const u = await get(`/api/salik?month=${M}`);
  check('a refund on an account of no known driver is the company’s, once', close(u.refunded, 87) && close(u.reasons.find((r) => r.key === 'unplaced')?.amount, -7) && add(u) === 13000 && close(u.charged, 32), [u.refunded, u.reasons]); await q(`DELETE FROM uber_toll_refund WHERE trip_external_id = 'nobody-1'`);
  const [wk] = await q(`DELETE FROM uber_payments_week WHERE fleet_id = 'ecosine' AND week = (SELECT min(week) FROM uber_payments_week WHERE fleet_id = 'ecosine' AND week > $1::date) RETURNING week::text AS w, through::text AS t`, [M]); const v = await get(`/api/salik?month=${M}`);
  check('a week of Uber’s report missing: no split and no refund figure, and it says which', !v.complete && v.waits_for === 'refunds' && v.refunded === null && v.charged === null && v.left === null && /What Uber paid back of the tolls in the week of .* is not in yet, so what the drivers owe is not known/.test(v.absent_reason), v);
  const [mine] = await q(`SELECT sum(amount)::float AS a, count(*)::int AS n FROM uber_toll_refund WHERE week BETWEEN date_trunc('week', $1::date) AND ($1::date + interval '1 month - 1 day')`, [M]); const sumOf = (z, k) => z.uber_weeks.reduce((a, w) => a + (w[k] || 0), 0);
  check('what was read of Uber’s report is listed by week and fleet, from the rows the pay takes', s.uber_weeks.length > 4 && mine.a > 0 && close(sumOf(s, 'amount'), mine.a) && sumOf(s, 'trips') === mine.n && s.uber_weeks.every((w) => w.fleet_name && w.through >= w.week), [s.uber_weeks, mine]);
  check('…and a week that was not read is not on it', v.uber_weeks.length === s.uber_weeks.length - 1 && !v.uber_weeks.some((w) => w.fleet_id === 'ecosine' && w.week === wk.w), v.uber_weeks);
  await q(`INSERT INTO uber_payments_week (fleet_id, week, through, has_tolls, orders, tolls, read_at) VALUES ('ecosine', $1, $2, false, 1, 0, $1::date + interval '30 days')`, [wk.w, wk.t]);
  const nc = (await get(`/api/salik?month=${M}`)).uber_weeks.find((w) => w.fleet_id === 'ecosine' && w.week === wk.w); check('a report without the column gives no figure, not a zero', nc.has_tolls === false && nc.amount === null, nc);
  await q(`UPDATE uber_payments_week SET has_tolls = true WHERE fleet_id = 'ecosine' AND week = $1`, [wk.w]);
  const x = await get(`/api/salik/doubtful?month=${M}`);
  check('two crossings wait: one with two names, one with none', x.rows.length === 2 && x.rows.find((r) => r.id === two).candidates.length === 2 && x.rows.find((r) => r.id === lone).state === 'nobody' && x.counts.ask === 1, x.rows);
  check('a driver\u2019s crossings, each with how it was found', ((c) => c.rows.length === 8 && close(c.total, 112) && c.rows.every((r) => /booking/i.test(r.how)))(await get(`/api/salik/crossings?person=1&month=${M}`)));
}

console.log('\n5. the run');
const run = async () => get(`/api/pay/run?month=${M}`);
const of = (r, id) => r.runs.at(-1).people.find((p) => p.person_id === id);
{
  check('not while the month still runs', /not over yet/.test((await save('/api/pay/run/prepare', { month: NOW })).body.detail));
  const dry = await post('/api/pay/run/prepare', { month: M }); check('a check keeps nothing', dry.status === 200 && dry.body.id === null && (await run()).runs.length === 0, dry);
  /* The collector looks at the crossings once an hour. What it found is made
     stale here: the run must not be worked out on that. */
  const kept = await q(`SELECT crossing_id::text AS id, person_id, strength FROM toll_match`); await q(`UPDATE toll_match SET strength = 'nobody', person_id = NULL, candidates = '[]'`); const fresh = await post('/api/pay/run/prepare', { month: M });
  check('a run looks again at who had the car at each crossing', fresh.body.ready === dry.body.ready && fresh.body.waiting === dry.body.waiting && kept.length > 0, [dry.body, fresh.body]); await matchTolls(q, {});
  const p1 = await save('/api/pay/run/prepare', { month: M }); const r = await run();
  check('worked out: who is ready, who waits, who is stopped', p1.body.ready === 1 && p1.body.waiting === 3 && p1.body.stopped === 0 && p1.body.left_out === 1, p1);
  check('One and Two wait for a crossing nobody has settled', of(r, 1).waits.some((w) => w.code === 'doubtful_tolls') && of(r, 2).waits.some((w) => w.code === 'doubtful_tolls'), [of(r, 1).waits, of(r, 2).waits]);
  check('Four has no plan: listed, with whose job it is', of(r, 4).state === 'waiting' && /HR/.test(of(r, 4).waits[0].whose));
  check('an investor is not in it, nor the man whose salary was typed', !of(r, 5) && !of(r, 6) && r.typed.drivers === 1);
  check('one run waits at a time', (await save('/api/pay/run/prepare', { month: M })).status === 409);
  const dec = await save('/api/salik/decide', { ids: [two], bearer: 'driver', person_id: 2, why: 'The handover book says so' }); check('a person settles it', dec.status === 200, dec);
  const old = await save('/api/pay/run/approve', { id: p1.body.id }, 'haseeb'); check('Three alone is approved: the crossing was not his, so nothing of his moved', old.status === 200 && old.body.drivers === 1 && /3 drivers are not in it/.test(old.body.sentence), old);
}
{
  /* Three was approved in run 1; the others come in with run 2. */
  const b3 = await q(`SELECT type_code, amount::float AS a FROM driver_ledger WHERE person_id = 3 ORDER BY id`);
  check('a hotel man: one salary line of his basic salary, and nothing else', b3.length === 1 && b3[0].type_code === 'salary' && b3[0].a === -3500, b3);
  const p2 = await save('/api/pay/run/prepare', { month: M }); const r = await run(); const one = of(r, 1); const x2 = of(r, 2);
  check('the second run holds only who is not paid', !of(r, 3) && p2.body.ready === 1 && p2.body.stopped === 1, p2);
  /* base 16,000.01, 35%, 5,600.00; tips 56.08; tolls 32, advance 200, fine 600 */
  check('One: 35% of 16,000.01, his tips, less tolls, advance and fine', close(one.base, 16000.01) && one.pct === 35 && close(one.pay, 5656.08) && close(one.tolls, 32) && close(one.advance, 200) && close(one.deductions, 600) && close(one.transfer, 4824.08), one);
  check('Two is stopped by both limits, each in words', x2.state === 'stopped' && x2.breaches.length === 2 && /50% of the pay/.test(x2.breaches[0].text), x2);
  check('nobody approves the run he worked out', /second person/.test((await save('/api/pay/run/approve', { id: p2.body.id })).body.detail));
  check('and nobody approves past a limit', /stopped by a limit/.test((await save('/api/pay/run/approve', { id: p2.body.id }, 'haseeb')).body.detail));
  check('over the limit again needs it said', (await save('/api/pay/run/decide', { id: x2.id, take: 600, why: 'He agreed' })).body.needs === 'over_limit');
  const most = x2.breaches.find((b) => b.code === 'damage_days').most;
  const dc = await save('/api/pay/run/decide', { id: x2.id, take: 100, why: 'He agreed to 100 a month' });
  check('a named person takes 100, and the rest stays owed', dc.status === 200 && /stays on his account/.test(dc.body.sentence) && most > 100, dc);
  const go = await post('/api/pay/run/approve', { id: p2.body.id }, 'haseeb'); check('the check writes nothing', go.status === 200 && (await q(`SELECT 1 FROM driver_ledger WHERE person_id = 1 AND type_code = 'salary'`)).length === 0, go);
  await q(`UPDATE trip SET price = price + 1 WHERE driver_ext_id = 'U-1' AND external_id = 't1'`);
  check('a fare that moved since: not approved, and the man is named', /changed since/.test((await save('/api/pay/run/approve', { id: p2.body.id }, 'haseeb')).body.detail));
  await q(`UPDATE trip SET price = price - 1 WHERE driver_ext_id = 'U-1' AND external_id = 't1'`);
  /* Said to be due nothing while the run waits (review of 2026-12-28): it was paid all the same. */
  const [nil] = await q(`INSERT INTO pay_nothing_due (month, person_id, why, said_by) VALUES ($1::date, 1, 'made up', 'hossam') RETURNING id`, [M]); const stopped = await save('/api/pay/run/approve', { id: p2.body.id }, 'haseeb');
  check('somebody said since to be due nothing stops the approval, by name and with what to do', stopped.status === 409 && /1 driver in this run is due nothing for .*: Test Driver One, said by hossam\. Put this run aside and work it out again\./.test(stopped.body.detail) && (await q(`SELECT 1 FROM driver_ledger WHERE person_id = 1 AND type_code = 'salary'`)).length === 0, stopped);
  await q(`UPDATE pay_nothing_due SET undone_by = 'hossam', undone_at = now(), undone_why = 'made up' WHERE id = $1`, [nil.id]);
  const ok = await save('/api/pay/run/approve', { id: p2.body.id }, 'haseeb'); check('approved', ok.status === 200 && ok.body.drivers === 2, ok);
  const led = await q(`SELECT type_code, amount::float AS a, source_ref, to_char(effective_on, 'YYYY-MM-DD') AS on FROM driver_ledger WHERE person_id = 1 AND source_ref LIKE 'pay_run:%' ORDER BY id`);
  check('One\u2019s account: one salary line, tolls, what was taken, his advance, and what was kept', JSON.stringify(led.map((l) => [l.type_code, l.a])) === JSON.stringify([['salary', -5656.08], ['salik', 32], ['deduction_taken', -632], ['repayment', -200], ['kept_from_pay', 832]]) && led.every((l) => l.on === E && l.source_ref === led[0].source_ref), led);
  const bal = Object.fromEntries((await q(`SELECT book, sum(amount)::float AS a FROM driver_ledger WHERE person_id = 1 GROUP BY 1`)).map((b) => [b.book, b.a]));
  check('he owes no fine, 800 of his advance, and is owed exactly what will be sent', close(bal.deduction, 0) && close(bal.advance, 800) && close(bal.pay, -4824.08), bal);
  const st = await get(`/api/finance/income-statement?from=${M}&to=${E}`); const sl = st.cost_of_revenue.lines.find((l) => l.key === 'salik_paid');
  check('the Income Statement\u2019s Salik is the cost less what drivers were charged', close(sl.value, -(130 - 32 - 6)) && close(sl.charged_to_drivers, 38) && close(sl.before_charge, -130), sl);
  const pl = st.cost_of_revenue.lines.find((l) => l.key === 'driver_pay'); check('and its Driver pay is the salary lines', close(pl.value, -(5656.08 + x2.pay + 3500 + 500)), pl);
  /* Worked out again until the 15th, now that his run is approved. */
  await writeEstimate({ q, netSplit: makeNetSplit({ q, F, W }), month: M, today }); const two2 = of(await run(), 2);
  const own = (await get(`/api/pay/driver?person=2&month=${M}`)).result; const mine = (await get(`/api/pay/driver?person=1&month=${M}`)).result;
  check('Driver pay says what the run transferred, and a limit that was answered is not asked again', close(own.transfer, two2.transfer) && close(own.transfer, own.pay - 100) && !own.breaches.length && close(mine.transfer, 4824.08), [own.transfer, two2.transfer, own.breaches, mine.transfer]);
  const s = await get(`/api/salik?month=${M}`); check('the Salik page says the same after the run as before it', close(s.charged, 38) && close(s.cost, s.refunded + s.charged + s.left), s);
  check('a crossing of a man already charged is not moved', /already charged/.test((await save('/api/salik/decide', { ids: [two], bearer: 'company', why: 'No, ours' })).body.detail));
  /* The hotel driver was paid by the same run, and it charged him no toll. Naming
     him was refused all the same: "already charged … for his tolls" (2026-12-29). */
  const his3 = await post('/api/salik/decide', { ids: [lone], bearer: 'driver', person_id: 3, why: 'He had it', dry_run: true }); check('…and a hotel driver, whose pay takes no tolls, can still be named', (await q(`SELECT 1 FROM pay_run_person WHERE person_id = 3 AND plan = 'hotel' AND salary_entry_id IS NOT NULL`)).length === 1 && his3.status === 200, his3);
  check('nor is the statement taken away under it', /pay run took tolls/.test((await save('/api/costs/salik/withdraw', { id: Number(imp.id), why: 'wrong file' })).body.detail));
  check('one line of a payslip is not corrected alone', (await save('/api/ledger/entry', { reverses_id: led.length ? (await q(`SELECT id::int AS id FROM driver_ledger WHERE person_id = 1 AND type_code = 'salik'`))[0].id : 0, entered_by: 'ahsan', note: 'wrong', amount: 32 })).status === 400);
}

console.log('\n6. paid, compared, undone');
{
  const r = await run(); const id = r.runs.at(-1).id; const one = of(r, 1);
  check('a payment needs the bank\u2019s reference', (await save('/api/pay/run/paid', { run_id: id, id: one.id, amount: 4824.08, paid_on: today })).status === 400);
  check('a different amount needs a reason', /Say why/.test((await save('/api/pay/run/paid', { run_id: id, id: one.id, amount: 4800, paid_on: today, ref: 'B1' })).body.detail));
  const p = await save('/api/pay/run/paid', { run_id: id, id: one.id, amount: 4800, paid_on: today, ref: 'B1', why: 'The bank kept a fee' }); const all = await save('/api/pay/run/paid', { run_id: id, all: true, paid_on: today, ref: 'B2' });
  const x = (await run()).runs.at(-1); check('paid, and compared person by person', p.status === 200 && all.body.drivers === 1 && x.state === 'paid' && close(of({ runs: [x] }, 1).difference, -24.08) && x.paid.differ === 1, [p, all, x.paid]);
  check('nobody is paid twice', (await save('/api/pay/run/paid', { run_id: id, all: true, paid_on: today, ref: 'B3' })).status === 409);
  check('the 24.08 is still owed to him on his account', close((await q(`SELECT sum(amount)::float AS a FROM driver_ledger WHERE person_id = 1 AND book = 'pay'`))[0].a, -24.08));
  /* Two's damage: 100 less his toll was taken; the rest is asked again, once. */
  const [left] = await q(`SELECT sum(amount)::float AS a FROM driver_ledger WHERE person_id = 2 AND book = 'deduction'`);
  check('what a limit left is still owed: 906 less 100', close(left.a, 806), left);
  const { readFacts } = await import('../src/pay/facts.js'); const f = (await readFacts({ q, netSplit: makeNetSplit({ q, F, W }), month: NOW, today })).people;
  check('and next month asks for exactly that, not for what was taken', close(f.find((y) => y.person_id === 2)?.deductions.reduce((a, y) => a + y.left, 0) ?? 80600, 80600) && !(f.find((y) => y.person_id === 1)?.deductions || []).length, f.map((y) => [y.person_id, y.deductions]));
  const u = await save('/api/pay/run/undo', { id: one.id, why: 'Wrong month' }, 'haseeb'); const bal = await q(`SELECT book, sum(amount)::float AS a FROM driver_ledger WHERE person_id = 1 GROUP BY 1 ORDER BY 1`);
  check('undone as a whole: the fine and the advance are owed again, and no pay stands', u.status === 200 && JSON.stringify(bal.map((b) => [b.book, Math.round(b.a * 100)])) === JSON.stringify([['advance', 100000], ['deduction', 60000], ['pay', 0]]), [u, bal]);
  const again = await save('/api/pay/run/prepare', { month: M }); const o = of(await run(), 1);
  check('and he can be in the next run, with the same figures', again.body.ready === 1 && close(o.transfer, 4824.08) && close(o.deductions, 600), [again, o]);
  check('a run nobody approved is put aside with a reason', (await save('/api/pay/run/drop', { id: again.body.id, why: 'Later' })).status === 200 && (await run()).runs.at(-1).state === 'put aside');
  await q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES ($1,'closed','t')`, [M]);
  check('a closed month: no run, no undoing', /closed/.test((await save('/api/pay/run/prepare', { month: M })).body.detail) && /closed/.test((await save('/api/pay/run/undo', { id: of({ runs: [(await run()).runs[0]] }, 3).id, why: 'Wrong' }, 'haseeb')).body.detail));
  await q(`INSERT INTO period_lock_event (month, action, by_whom, why) VALUES ($1,'reopened','t','x')`, [M]);
}

console.log('\n7. the month as the pages read it');
{
  const a = await get(`/api/pay/drivers?month=${M}`); const p = a.people.find((x) => x.person_id === 1);
  check('every driver with his pay so far, beside what is recorded', a.people.length === 6 && close(p.pay, 5656.08) && a.people.find((x) => x.person_id === 6).recorded === 500, a.people.map((x) => [x.person_id, x.pay, x.recorded]));
  check('the plans add up to the company\u2019s figure', close(a.company.pay, a.people.filter((x) => ['company', 'hotel'].includes(x.plan)).reduce((s, x) => s + (x.pay || 0), 0)), a.company);
  const o = await get(`/api/pay/driver?id=U-1&month=${M}`);
  check('one man by the address of his Uber account: every line has a state', o.person_id === 1 && o.result.lines.length > 6 && o.result.lines.every((l) => ['final', 'estimate', 'missing', 'sum'].includes(l.state)) && o.steps.length === 4, o.result?.lines);
  const none = await get(`/api/pay/driver?person=3&month=${NOW}`); check('a month with nothing yet says why', none.result !== undefined && (none.result || none.absent_reason));
  const pr = await get(`/api/pay/profit?month=${M}`); const st = await get(`/api/finance/income-statement?from=${M}&to=${E}`);
  const tot = (k) => pr.rows.reduce((s, r) => s + (r[k] || 0), 0) + (pr.not_placed[k] || 0);
  check('profit per driver: every column and the row of nobody are the Income Statement', close(tot('net_revenue'), st.investors ? st.investors.net_revenue_and_fees : st.net_revenue) && close(tot('driver_pay'), -st.cost_of_revenue.lines.find((l) => l.key === 'driver_pay').value) && close(tot('salik_borne'), -st.cost_of_revenue.lines.find((l) => l.key === 'salik_paid').value), [pr.not_placed, pr.statement]);
  check('a toll of a hotel job stands on the man who drove it, not on nobody', close(pr.rows.find((r) => r.person_id === 3).salik_borne, 8), [pr.rows.find((r) => r.person_id === 3), pr.not_placed]);
  check('a row with a part missing has no profit, and the reason', pr.rows.every((r) => (r.profit == null) === (r.missing.length > 0)) && pr.rows.some((r) => r.missing.length), pr.rows);
  check('an investor counts for his fixed amount only', ((i) => i.investor && i.net_revenue === null && /not typed/.test(i.missing[0]) && i.driver_pay === 0)(pr.rows.find((r) => r.person_id === 5)), pr.rows.find((r) => r.person_id === 5));
}

console.log('\n8. fines');
{
  const sha = 'f'.repeat(64); await q(`INSERT INTO driver_ledger_receipt (sha256, bytes, content_type, byte_len, uploaded_by, expires_on) VALUES ($1,'x','image/png',1,'t',current_date + 30)`, [sha]);
  const base = { authority: 'Dubai Police', number: 'DP-100 200', plate: 'T 10001', day: d(4), time: '10:15', amount: 600, reason: 'Speeding, made up', receipt_sha: sha };
  const w = await get(`/api/fines/who?plate=T10001&day=${d(4)}&time=10:15`); check('who had the car at 10:15: the booking that was running', w.person_id === 1 && w.step === 1 && w.strength === 'strong', w);
  const before = await get(`/api/finance/income-statement?from=${M}&to=${E}`);
  const f = await save('/api/fines', base); check('recorded, with him named and no charge made', f.status === 200 && f.body.person_id === 1 && (await q(`SELECT 1 FROM cost_entry WHERE category = 'traffic_fine'`)).length === 0, f);
  const veh = (x) => x.operating_costs.lines.find((l) => l.key === 'vehicle');
  const mid = await get(`/api/finance/income-statement?from=${M}&to=${E}`); check('until somebody decides it is missing from the month, by name', !veh(before).missing.some((x) => x.kind === 'fines') && veh(mid).missing.some((x) => x.kind === 'fines' && x.count === 1), veh(mid).missing);
  check('one number is one fine, however it is written', (await save('/api/fines', { ...base, number: 'dp100200' })).status === 409);
  check('another driver than the bookings say needs how you know', /Say how you know/.test((await post('/api/fines', { ...base, number: 'X1', person_id: 2 })).body.detail));
  check('nobody charges a driver for a fine he recorded himself', /Someone other/.test((await save('/api/fines/decide', { id: f.body.id, decision: 'driver', why: 'He was driving' })).body.detail));
  const dd = await save('/api/fines/decide', { id: f.body.id, decision: 'driver', why: 'He was driving' }, 'haseeb');
  const [e] = await q(`SELECT e.id::int AS id, e.gross::float AS gross, s.bearer, s.decision, s.ledger_entry_id::int AS led FROM cost_entry e JOIN cost_share s ON s.entry_id = e.id WHERE e.category = 'traffic_fine'`);
  check('one cost, borne by him, and one line on his account', dd.status === 200 && e.gross === 600 && e.bearer === 'driver' && (await q(`SELECT amount::float AS a FROM driver_ledger WHERE id = $1`, [e.led]))[0].a === 600, [dd, e]);
  const after = await get(`/api/finance/income-statement?from=${M}&to=${E}`); check('and none of it is the company\u2019s cost', close(veh(after).value || 0, veh(before).value || 0) && !veh(after).missing.some((x) => x.kind === 'fines'), [veh(before).value, veh(after).value]);
  check('decided once', (await save('/api/fines/decide', { id: f.body.id, decision: 'company', why: 'No' }, 'haseeb')).status === 409);
  check('taken out only after its cost is undone', /Undo that cost first/.test((await save('/api/fines/withdraw', { id: f.body.id, why: 'Mistake' })).body.detail));
  const g = await save('/api/fines', { ...base, number: 'DP-300', day: d(20), time: '12:00', plate: 'T10005', amount: 1500, receipt_sha: null, no_proof_why: 'Seen on the website' }); check('nobody had a booking: nobody is named', g.body.person_id === null && g.body.who.step === 5, g);
  check('no driver can be charged without one', (await save('/api/fines/decide', { id: g.body.id, decision: 'driver', why: 'xxx' }, 'haseeb')).status === 400);
  check('above the limit the company\u2019s part needs a second person too', /second person/.test((await save('/api/fines/decide', { id: g.body.id, decision: 'company', why: 'Ours' })).body.detail));
  const h = await save('/api/fines/decide', { id: g.body.id, decision: 'company', why: 'Ours' }, 'haseeb'); const end = await get(`/api/finance/income-statement?from=${M}&to=${E}`);
  check('the company pays: a cost of the car in its own month', h.status === 200 && close(veh(end).value, (veh(before).value || 0) - 1500), [h, veh(end).value]);
  const l = await get('/api/fines'); check('the list says who pays each', l.rows.length === 2 && l.totals.open === 0 && close(l.totals.driver, 600) && close(l.totals.company, 1500), l.totals);
}
{
  const c = await save('/api/pay/switch', { shown: false, why: 'Paid for now' }, 'x', 'owner@example.test'); const [n] = await q(`SELECT count(*)::int AS n FROM driver_ledger_standing WHERE type_code = 'salary'`);
  check('closing the switch says that salary lines already written can still be read', n.n > 0 && c.body.sentence.includes(`${n.n} salary line`) && /still be read there/.test(c.body.sentence), c);
}
console.log(`\n${fail ? '✗' : '✓'} pay_run: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
