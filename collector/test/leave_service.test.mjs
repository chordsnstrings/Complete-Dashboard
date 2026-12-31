/* LEAVE, END OF SERVICE AND WHAT IS ON FILE FOR EACH DRIVER.
   ─────────────────────────────────────────────────────────────────────────
   src/pay/service.js, src/pay/work.js, api/work_routes.js,
   api/service_routes.js, api/service_cost.js. The sums are worked by hand here
   from the text of the law. Made-up people and made-up numbers only.

   REVERSIONS (each run 2026-12-26 against this file, failed as named, put back):
     service.js, `- unpaid` out of serviceDays        → unpaid days earn him money
     service.js, `under ? 0 :` out                    → owed before a whole year
     service.js, the cap out of Math.min              → more than two years' wage
     service.js, the `leave_left` answer out          → a balance nobody knows
     service_routes.js, `found` left out              → years of service in one month
     service_routes.js, the in-order check out        → a month recorded twice
     service_routes.js, `settled` as nothing          → a payment that costs twice
     work_routes.js, the other-person check out       → one worker number, two men
     work_routes.js, the check of the number out      → a wrong account is kept
     pay_gate.js, bankGate made to call payGate       → accounts open with pay
     service_cost.js, the first-month test out        → every month asked for it
     engine.js, the leave_pay wait out                → nobody waits for the answer
     pay_run_routes.js, `nothing` left in the run     → a line of zero in the run */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { serviceOn, leaveOn, sickSplit, monthOfService, leavePaid } from '../src/pay/service.js';
import { workOut } from '../src/pay/engine.js';
import { workRules } from '../src/pay/work.js';

process.env.PAY_BY_DRIVER = 'practice';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;
const pg = new PGlite(); await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);

console.log('1. the law, by hand');
{
  const { rules: r, standing } = await workRules(q, '2026-12-31'); const L = (kind, a, b = a) => ({ kind, a, b });
  check('every rule has a source, an address and the day it was read, but the day this app starts at', standing.filter((x) => x.code !== 'record_from').every((x) => x.source && /^https:\/\/www\.mohre\.gov\.ae\//.test(x.source_url) && x.read_on === '2026-12-25'), standing);
  const on = '2026-12-31'; const B = 300000; // AED 3,000 a month, AED 100 a day
  const year = serviceOn({ joined: '2026-01-01', on, basic: B, rules: r });
  check('one whole year: 21 days of AED 100', year.amount === 210000 && year.days === 365, year);
  const short = serviceOn({ joined: '2026-01-02', on, basic: B, rules: r });
  check('one day short of it: nothing, and the day it starts is said', short.amount === 0 && short.under && short.year_on === '2027-01-01', short);
  const away = serviceOn({ joined: '2026-01-01', on, basic: B, rules: r, absences: [L('unpaid_leave', '2026-03-01', '2026-03-06'), L('absent', '2026-03-05', '2026-03-10')] });
  check('ten days without pay, two lines that overlap: they are not service', away.unpaid === 10 && away.amount === 0 && away.year_on === '2027-01-10', away);
  const seven = serviceOn({ joined: '2020-01-01', on, basic: B, rules: r });
  check('seven years: 5 x 21 days, then 30 a year, the rest by the day', seven.days === 2557 && seven.amount === 1651644 && close(seven.wage_days, 165.16), seven);
  const old = serviceOn({ joined: '1995-01-01', on, basic: B, rules: r });
  check('32 years: never more than two years of the wage', old.capped && old.amount === 7200000 && old.whole > old.amount, old);
  const before = serviceOn({ joined: '2020-01-01', on, basic: B, rules: r, before: { day: '2026-11-30', days: 100 } });
  check('unpaid days from before leave was recorded are left out too', before.days === 2457, before);
  check('no joining date and no basic wage: both named, and no amount', JSON.stringify(serviceOn({ joined: null, on, basic: null, rules: r })) === '{"missing":["joined","basic_wage"]}');
  const s = sickSplit({ joined: '2026-01-01', to: on, rules: r, absences: [L('sick', '2026-02-01', '2026-05-11')] });
  check('100 sick days in a year: 15 at full pay, 30 at half, the rest without', s.full.size === 15 && s.half.size === 30 && s.none.size === 55, [s.full.size, s.half.size, s.none.size]);
  const R = { ...r, record_from: '2020-01-01' }; const lv = (joined, o = {}) => leaveOn({ joined, on, rules: R, ...o });
  check('six months in: no leave yet; a day later: 2 for each whole month', lv('2026-07-05').earned === 0 && lv('2026-07-05').first_on === '2027-01-01' && lv('2026-07-04').earned === 12, [lv('2026-07-05'), lv('2026-07-04')]);
  check('one year: 30 days. Two years less a day of it: 60', lv('2026-01-01').earned === 30 && lv('2025-01-01').earned === 60);
  const t = lv('2025-01-01', { absences: [L('annual_leave', '2026-04-01', '2026-04-20'), L('annual_leave', '2027-01-05', '2027-01-14')] });
  check('20 days taken, 40 left, 10 more booked', t.taken === 20 && t.left === 40 && t.booked === 10, t);
  const late = leaveOn({ joined: '2025-01-01', on, rules: r, absences: [] });
  check('he joined before leave was recorded here and nobody said what he had left: not known, not 60', late.left === undefined && late.missing[0] === 'leave_left', late);
  const said = leaveOn({ joined: '2025-01-01', on, rules: r, opening: { day: '2026-11-30', days: 12 }, absences: [L('annual_leave', '2026-11-20', '2026-12-04')] });
  check('12 left at the end of November, 31 more days earned 2.5, 4 taken since', said.taken === 4 && close(said.earned, 2.5) && close(said.left, 10.5), said);
  check('leave not used is paid on the basic wage; less than none is not taken back', leavePaid(10.5, B, r) === 105000 && leavePaid(-3, B, r) === 0);
  const mm = monthOfService([{ opening: 100, found: 0, settled: 0, closing: 130 }, { opening: 0, found: 500, settled: 0, closing: 520 }, { opening: 900, found: 0, settled: 950, closing: 0 }]);
  check('a month costs what moved: 30, 20 and 50', mm.cost === 100, mm);
}

console.log('\n2. pay during leave');
{
  const [v] = await q(`SELECT rules FROM pay_rule_version ORDER BY id LIMIT 1`);
  const go = (more, rules, plan = {}) => workOut({ rules, limits: null, month: '2026-12-01', facts: { category: 'company', subcategory: 'commissioned', over: true, net: { net: 1000000, tips: 0, tolls: 0, hotel: 0 }, trips: 100, no_fare: 0, days_worked: 24, recovered: { amount: 0, trips: 0 }, kwh: 0, charging_known: true,
    tolls: { known: true, cost: 0, refund: 0, carry_in: 0 }, deductions: [], advance: null, leave: more, ...plan } });
  const base = go(null, v.rules); const lv = { paid: 5, unpaid: 0, of: 31, month_days: 30, basic: 300000, average: null };
  const undecided = go(lv, v.rules);
  check('nobody decided what a day of leave pays on a share: he waits, and the line has no amount', undecided.waits.some((w) => w.code === 'leave_pay' && /on Pay rules/.test(w.whose)) && undecided.lines.find((l) => l.key === 'leave_pay').amount === null, undecided.waits);
  const basic = go(lv, { ...v.rules, leave_pay: 'basic_wage' });
  check('a thirtieth of the basic wage for each of 5 days: AED 500', basic.leave === 50000 && !basic.waits.some((w) => /^leave/.test(w.code)) && basic.pay === base.pay + 50000 && base.pay === 250000, [basic.leave, basic.pay, base.pay]);
  const none = go({ ...lv, basic: null }, { ...v.rules, leave_pay: 'basic_wage' });
  check('no basic wage on file: he waits for HR, never AED 0', none.leave === null && none.waits.some((w) => w.code === 'leave_rate' && /HR/.test(w.whose)));
  const avg = go({ ...lv, average: 12345.6 }, { ...v.rules, leave_pay: 'average_day' });
  check('or his average day', avg.leave === 61728, avg.leave);
  const HOTEL = { subcategory: 'fixed_salary', salary: 380000, hotel: { trips: 4, fares: 100000 }, employed: null }; const off = { paid: 0, unpaid: 3, of: 31, month_days: 30, basic: 380000, average: null };
  const sal = go(off, v.rules, HOTEL); check('a salary with 3 days without pay: undecided too, and he waits', sal.waits.some((w) => w.code === 'unpaid_day'), sal.waits);
  const cut = go(off, { ...v.rules, unpaid_day: 'by_the_day' }, HOTEL); check('or a thirtieth of it for each: AED 380 off', cut.salary > 0 && cut.leave === -Math.round((cut.salary * 3) / 30) && cut.pay === cut.salary + cut.leave + (cut.tips || 0), [cut.salary, cut.leave, cut.pay]);
}

/* ── a small made-up company ──────────────────────────────────────────── */
const m = await mountAll(pg, { pre: (app) => app.use((req, res, next) => { const h = req.headers['x-as']; if (h) req.fm = { mode: 'report', kind: 'user', user: { email: h }, access: { caps: h.startsWith('owner') ? ['cost.policy'] : ['cost.record'] } }; next(); }) });
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const post = async (path, body, by = 'ahsan', as = null) => { const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(as ? { 'x-as': as } : {}) }, body: JSON.stringify({ by, ...body }) }); return { status: r.status, body: await r.json(), }; };
const save = (path, body, by, as) => post(path, { ...body, dry_run: false }, by, as);
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const first = (d) => `${d.slice(0, 7)}-01`; const span = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const M = first(plus(first(today), -1)); const E = plus(first(today), -1); const M0 = first(plus(M, -1)); const E0 = plus(M, -1);
/* Leave is recorded from two months ago here, whatever today is. */
await q('ALTER TABLE work_rule DISABLE TRIGGER USER'); await q(`UPDATE work_rule SET day = $1 WHERE code = 'record_from'`, [M0]); await q(`UPDATE work_rule SET effective_from = '2020-01-01'`); await q('ALTER TABLE work_rule ENABLE TRIGGER USER');
await q(`INSERT INTO driver (id, full_name) SELECT i, 'Test Driver ' || n FROM unnest(ARRAY['One','Two','Three','Four','Five']) WITH ORDINALITY AS x(n, i)`);
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, last_working_day, set_by) VALUES (1,'company','commissioned','2020-01-01',NULL,'t'),(2,'company','fixed_salary','2020-01-01',NULL,'t'),(3,'company','commissioned','2020-01-01',NULL,'t'),(4,'company','commissioned','2020-01-01',NULL,'t'),(5,'investor',NULL,'2020-01-01',NULL,'t')`);
await q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (4,'cancelled',$1,$2,$1,'resigned','t')`, [plus(M, 11), plus(M, 10)]);
await q(`INSERT INTO pay_person_term (person_id, kind, amount, from_month, note, entered_by, approved_by, approved_at) VALUES (2, 'basic_salary', 3800, '2026-01-01', 'made up', 'a', 'b', now())`);
/* A made-up account whose check digits are right, and never the same twice. */
const iban = (bank, n) => { const b = `${bank}${String(n).padStart(16, '0')}`; let r = 0; for (const c of `${b}101400`) r = (r * 10 + Number(c)) % 97; return `AE${String(98 - r).padStart(2, '0')}${b}`; };
const fact = (person, kind, o = {}, by) => save('/api/pay/contract', { person_id: person, kind, note: 'His contract, made up', ...o }, by);
const ok2 = (r) => save('/api/pay/contract/answer', { id: r.body.id, answer: 'approve' }, 'haseeb');

console.log('\n3. what is on file');
{
  const c = await get('/api/pay/contracts');
  check('everybody the company pays is there, the investor is not, and what is missing is said', c.shown && c.people.length === 4 && /the day he joined, his basic wage, his worker number and his bank account/.test(c.people.find((p) => p.person_id === 1).missing_words), c.people);
  check('the hotel driver\u2019s basic wage comes from Pay rules and is not asked for again', c.people.find((p) => p.person_id === 2).basic_wage === 3800 && !c.people.find((p) => p.person_id === 2).missing.includes('basic_wage') && /not typed twice/.test((await fact(2, 'basic_wage', { amount: '1000', from_day: M0 })).body.detail));
  const J = plus(M, -730); const dry = await post('/api/pay/contract', { person_id: 1, kind: 'joined', from_day: J, note: 'His contract' });
  check('the check saves nothing', dry.status === 200 && dry.body.dry_run && (await q(`SELECT count(*)::int AS n FROM work_fact`))[0].n === 0, dry);
  const j = await fact(1, 'joined', { from_day: J }); check('saved, and it waits', j.status === 200 && (await get('/api/pay/contracts')).people[0].joined === null, j);
  check('he who typed it cannot approve it', (await save('/api/pay/contract/answer', { id: j.body.id, answer: 'approve' }, 'ahsan')).status === 400);
  await ok2(j); check('a second person does, and it counts', (await get('/api/pay/contracts')).people.find((p) => p.person_id === 1).joined === J);
  check('answered once', (await ok2(j)).status === 409);
  await ok2(await fact(1, 'basic_wage', { amount: '3000', from_day: J })); await ok2(await fact(1, 'leave_left', { amount: '12.5', from_day: E0 })); await ok2(await fact(2, 'joined', { from_day: plus(M, -100) }));
  await ok2(await fact(4, 'joined', { from_day: plus(M, 11 - 730) })); await ok2(await fact(4, 'basic_wage', { amount: '1500', from_day: M0 }));
  check('a day that has not come is refused', (await fact(3, 'joined', { from_day: plus(today, 3) })).status === 400);
  /* the numbers of his that nobody may see */
  const A1 = iban('033', 1234567); const W1 = '10000000001234';
  const bad = `${A1.slice(0, -1)}${(Number(A1.at(-1)) + 1) % 10}`; const no1 = await fact(1, 'bank_account', { number: bad, route_code: '803310101' });
  check('an account whose check digits are wrong is refused, and the answer does not repeat it', no1.status === 400 && /check digits/.test(no1.body.detail) && !JSON.stringify(no1.body).includes(bad.slice(8)), no1.body);
  check('a bank code of 8 digits is refused', (await fact(1, 'bank_account', { number: A1, route_code: '80331010' })).status === 400);
  check('a note that holds the account is refused', /long number/.test((await fact(1, 'bank_account', { number: A1, route_code: '803310101', note: `His paper says ${A1}` })).body.detail));
  const other = await post('/api/pay/contract', { person_id: 1, kind: 'bank_account', number: A1, route_code: '802410101', note: 'made up' }); check('the code of another bank is said, not refused', other.status === 200 && other.body.checks.some((x) => !x.ok && /another bank/.test(x.text)), other.body);
  const a = await fact(1, 'bank_account', { number: A1.replace(/(.{4})/g, '$1 '), route_code: '803310101' }); await ok2(a); await ok2(await fact(1, 'worker_no', { number: W1 }));
  const row = (await q(`SELECT * FROM work_fact WHERE kind = 'bank_account'`))[0];
  check('it is kept sealed, with the last four beside it', row.sealed.startsWith('a1:') && !JSON.stringify(row).includes(A1) && row.last4 === A1.slice(-4));
  const all = JSON.stringify([a.body, await get('/api/pay/contracts?person=1'), await q('SELECT * FROM driver_ledger_audit')]);
  check('no answer, no page and no audit line holds the account or the worker number', !all.includes(A1) && !all.includes(W1) && all.includes(A1.slice(-4)));
  check('the same worker number for another driver is refused', (await fact(3, 'worker_no', { number: W1 })).status === 409);
  const same = await fact(3, 'bank_account', { number: A1, route_code: '803310101' }); check('the same account for another driver is asked about', same.status === 409 && same.body.same_account === true, same.body);
  check('typed again as it is: nothing new', (await fact(1, 'bank_account', { number: A1, route_code: '803310101' })).status === 409);
}

console.log('\n4. closed until signing in is required');
{
  delete process.env.PAY_BY_DRIVER;
  const c = await get('/api/pay/contracts'); check('no names while pay is closed', c.shown === false && !c.people && c.why, c);
  for (const p of ['/api/pay/service', '/api/pay/leave/days']) check(`${p} neither`, (await get(p)).shown === false && !(await get(p)).people);
  check('nor a save', (await fact(3, 'joined', { from_day: M0 })).status === 403);
  const { bankGate, payGate } = await import('../api/pay_gate.js'); const owner = await save('/api/pay/switch', { shown: true, why: 'Trial month' }, 'x', 'owner@example.test');
  const g = [await payGate(q, {}), await bankGate(q, {})];
  check('the Owner\u2019s switch opens pay and not the accounts', g[0].shown === true && g[1].shown === false, [g, owner.body]);
  const c2 = await get('/api/pay/contracts'); check('so the page opens without a single number', c2.shown && c2.bank_shown === false && c2.people.every((p) => p.worker_no === null && p.bank_account === null && !/worker number|bank account/.test(p.missing_words)), c2.people?.[0]);
  check('and no account can be typed', /signing in is not required/i.test((await fact(3, 'worker_no', { number: '10000000009999' })).body.detail));
  process.env.PAY_BY_DRIVER = 'practice';
}

console.log('\n5. days earned, taken and left');
{
  await save('/api/pay/leave', { person_id: 1, kind: 'annual_leave', from_day: plus(M, 2), to_day: plus(M, 5) });
  const l = await get('/api/pay/leave/days'); const one = l.rows.find((r) => r.person_id === 1); const D = span(M, today);
  check('12.5 left at the end of the month before, then by the day, less 4 taken', one && one.taken === 4 && close(one.earned, Math.round((30 * D / 365) * 10) / 10) && close(one.left, Math.round((12.5 + (30 * D) / 365 - 4) * 10) / 10), one);
  const three = l.rows.find((r) => r.person_id === 3); check('nobody typed when he joined: his days are missing with the reason, not 0', three.left === null && three.earned === null && three.missing_words === 'the day he joined', three);
  check('the question nobody has answered is beside the rule', l.pay.decided === false && l.pay.ask === 'What is the full wage of a driver paid by share?', l.pay);
  check('who left is not in it', !l.rows.some((r) => r.person_id === 4));
}

console.log('\n6. a month of end of service');
{
  const is = async (a, b, f = '') => (await get(`/api/finance/income-statement?from=${a}&to=${b}${f}`));
  const emp = (st) => { let hit = null; const walk = (x) => { if (!x || typeof x !== 'object' || hit) return; if (x.key === 'employment') { hit = x; return; } Object.values(x).forEach(walk); }; walk(st); return hit; };
  const st0 = await is(M, E); const e0 = emp(st0); check('no month recorded: the Income Statement asks for none and says it is not counted', e0 && !JSON.stringify(e0.missing || []).includes('end_of_service') && /End of service is not counted/.test(JSON.stringify(e0)), e0);
  const s = await get('/api/pay/service'); const one = s.people.find((p) => p.person_id === 1);
  const days = span(plus(M, -730), today); const want = Math.round((300000 * 21 * days) / 10950) / 100;
  check('what he would be owed today', close(one.amount, want) && one.days === days, [one, want]);
  const two = s.people.find((p) => p.person_id === 2); check('under one year: nothing yet, with the day it starts', two.amount === 0 && two.under && two.year_on === plus(M, -100 + 364), two);
  check('no papers: missing, never 0', s.people.find((p) => p.person_id === 3).amount === null && s.people.find((p) => p.person_id === 3).missing_words === 'the day he joined and his basic wage');
  check('this month is not over: it cannot be recorded', (await save('/api/pay/service/month', { month: first(today) })).status === 400);
  const dry = await post('/api/pay/service/month', { month: M0 }); const at = (d) => Math.round((300000 * 21 * span(plus(M, -730), d)) / 10950); const at4 = (d) => Math.round((150000 * 21 * span(plus(M, 11 - 730), d)) / 10950);
  const cost0 = (at(E0) - at(plus(M0, -1))) / 100; // Four has not finished two years, but one whole year he has
  const four0 = (at4(E0) - at4(plus(M0, -1))) / 100;
  check('the first month costs what built up IN it; years of service before it are in no month', close(dry.body.cost, cost0 + four0) && close(dry.body.found, (at(plus(M0, -1)) + at4(plus(M0, -1))) / 100) && dry.body.without === 1, [dry.body, cost0 + four0]);
  const r0 = await save('/api/pay/service/month', { month: M0 }); check('recorded as one total of the company, with nobody\u2019s name', r0.status === 200, r0.body);
  const [e] = await q(`SELECT e.* FROM cost_entry e WHERE category = 'end_of_service'`); check('one line in the cost book, for the office, on no person and no car', e && e.belongs_to === 'office' && e.person_id === null && e.plate === null && !/Test Driver/.test(e.description) && close(e.gross, cost0 + four0), e);
  const e1 = emp(await is(M0, E0)); check('it is in the Income Statement of its month', close((e1.parts || []).find((p) => p.category === 'end_of_service' || /End of service/.test(p.label || p.text || ''))?.value ?? NaN, -(cost0 + four0)) || JSON.stringify(e1).includes(String(cost0 + four0)), e1);
  check('and the next month is asked for from now on', JSON.stringify(emp(await is(M, E)).missing).includes('End of service for'), emp(await is(M, E)).missing);
  check('a fleet alone is told it is one company total', /one total for the whole company/.test(JSON.stringify(emp(await is(M0, E0, '&fleet=ecosine')))));
  check('not twice', (await save('/api/pay/service/month', { month: M0 })).status === 409);

  /* he left: his last pay */
  const s2 = await get('/api/pay/service'); const four = s2.leavers.find((p) => p.person_id === 4); check('he who left has no leave balance on file: what he is owed is missing with the reason', four && four.total === null && /the leave he had left/.test(four.missing_words), four);
  check('so nothing can be recorded as paid', (await save('/api/pay/service/paid', { person_id: 4, paid_on: plus(M, 14), paid: '1', ref: 'X' })).status === 400);
  await ok2(await fact(4, 'leave_left', { amount: '10', from_day: E0 }));
  const owed = (await get('/api/pay/service')).leavers.find((p) => p.person_id === 4); const svc = at4(plus(M, 10)) / 100; const lvDays = 10 + (30 * 11) / 365; const lvPay = Math.round(lvDays * 150000 / 30) / 100;
  check('end of service to his last day, and his unused leave on the basic wage', close(owed.service_amount, svc) && close(owed.leave_amount, lvPay) && close(owed.total, svc + lvPay) && owed.last_day === plus(M, 10) && owed.pay_by === plus(M, 24), [owed, svc, lvPay]);
  const less = await save('/api/pay/service/paid', { person_id: 4, paid_on: plus(M, 14), paid: String(owed.total - 100), ref: 'BANK-1' }); check('AED 100 less is refused without a reason', less.status === 400 && less.body.needs_why === true, less.body);
  /* Until 2026-12-28 any figure could be taken off, and nothing was written on
     his account, so he still showed as owing it (Pb7, api/last_money.js). */
  const none200 = await save('/api/pay/service/paid', { person_id: 4, paid_on: plus(M, 14), paid: (owed.total - 200).toFixed(2), taken_off: '200', taken_off_why: 'His advance', ref: 'BANK-1' }); check('what does not stand on his account cannot be taken off', none200.status === 400 && /Nothing stands on/.test(none200.body.detail), none200.body);
  await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by) SELECT 4, 'Test Driver Four', 'test', $1::date, code, direction, book, 200, 'test', 'none', 't' FROM ledger_type WHERE code = 'cash_advance'`, [plus(M, 2)]);
  const paid = await save('/api/pay/service/paid', { person_id: 4, paid_on: plus(M, 14), paid: (owed.total - 200).toFixed(2), taken_off: '200', taken_off_why: 'His advance', ref: 'BANK-1' }); check('paid, with what he owed taken off', paid.status === 200, paid.body);
  check('his own approval is refused', (await save('/api/pay/service/answer', { payment_id: paid.body.id, answer: 'approve' }, 'ahsan')).status === 400);
  check('twice for one last day is refused', (await save('/api/pay/service/paid', { person_id: 4, paid_on: plus(M, 14), paid: '1', ref: 'BANK-2', why: 'again' })).status === 409);
  await save('/api/pay/service/answer', { payment_id: paid.body.id, answer: 'approve' }, 'haseeb');
  check('approved, his advance is paid back on his account', (await q(`SELECT coalesce(sum(amount), 0)::float AS s FROM driver_ledger_standing WHERE person_id = 4 AND book = 'advance'`))[0].s === 0);
  const r1 = await save('/api/pay/service/month', { month: M }); const wantM = (at(E) - at(E0)) / 100 + (owed.total - at4(E0) / 100);
  check('the month he left costs what was not built up yet: his payment goes against the rest', close(r1.body.cost, wantM) && close(r1.body.settled, owed.total) && close(r1.body.closing, at(E) / 100), [r1.body, wantM]);
  check('the payment cannot be undone under a recorded month', (await save('/api/pay/service/undo', { payment_id: paid.body.id, why: 'mistake' })).status === 409);
  const [first0] = (await get('/api/pay/service')).months.slice(-1); check('a month others stand on cannot be undone under them', first0.month === M0 && (await save('/api/pay/service/undo', { month_id: first0.id, why: 'mistake' })).status === 409);
  const un = await save('/api/pay/service/undo', { month_id: r1.body.id, why: 'one more paper came' }); check('the last one can be, by a second line below zero', un.status === 200 && (await get('/api/pay/service')).months.length === 1 && (await q(`SELECT sum(gross)::float AS s FROM cost_entry WHERE category = 'end_of_service' AND service_from = $1`, [M]))[0].s === 0, un.body);
  check('all months together cost what built up in them and what was paid beyond it', (await save('/api/pay/service/month', { month: M })).status === 200);
  /* He goes over to a plan of his own in the month: what had built up is still
     owed, so it is carried as it was and he is named, and nothing more builds. */
  const top = (await get('/api/pay/service')).months[0]; await save('/api/pay/service/undo', { month_id: top.id, why: 'his plan changed' });
  await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES (1, 'investor', NULL, $1, 't')`, [plus(M, 14)]);
  const moved = await post('/api/pay/service/month', { month: M }); check('moved to another plan: carried as it was, and his last day is asked for', close(moved.body.closing, at(E0) / 100) && moved.body.lacks.some((x) => x.person_id === 1 && /last working day/.test(x.words)), moved.body);
  let threw = ''; await q(`UPDATE service_month SET cost = 1`).catch((x) => { threw = x.message; }); check('a recorded month is never edited in the database either', /never edited|never/.test(threw), threw);
}

console.log('\n7. the rules themselves');
{
  const w = await get('/api/pay/work-rules'); check('they name nobody, and wait for the adviser', w.rules.length === 16 && w.confirmed === null && w.open.length === 2 && w.open.every((o) => !o.decided), w);
  check('confirmed by name', (await save('/api/pay/work-rules/confirm', { adviser: 'Made-up Advisers', confirmed_on: today, note: 'His letter' })).status === 200 && (await get('/api/pay/work-rules')).confirmed.whole === true);
  const p = await save('/api/pay/work-rules/propose', { code: 'service_after_days', value: '31', effective_from: '2021-01-01', source: 'A made-up amendment' }); check('a new number waits for a second person', p.status === 200 && (await get('/api/pay/work-rules')).rules.find((r) => r.code === 'service_after_days').value === 30, p.body);
  await save('/api/pay/work-rules/answer', { id: p.body.id, answer: 'approve' }, 'haseeb'); const n = await get('/api/pay/work-rules');
  check('then it is in force and the adviser is asked again', n.rules.find((r) => r.code === 'service_after_days').value === 31 && n.confirmed.whole === false, n.confirmed);
}

console.log('\n8. a pay run with somebody who had no pay');
{
  const [v] = await q(`SELECT rules FROM pay_rule_version ORDER BY id LIMIT 1`); /* December 2026 has the operator's own rules, a trial: a version of its own over them, as in mock_pay.mjs. */ if (M < '2027-01-01') await q(`INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, approved_by, approved_at) VALUES ($2::date, $1, 'made up for the test', 'one', 'two', now())`, [JSON.stringify({ ...v.rules, first_paid_month: '2026-01-01' }), M < '2026-12-01' ? '2026-01-01' : M]);
  const r = await save('/api/pay/run/prepare', { month: M }); check('he is counted in the sentence and is in no line', r.status === 200 && r.body.idle >= 1 && /nothing to be paid/.test(r.body.sentence) && !(await q('SELECT name FROM pay_run_person')).some((p) => p.name === 'Test Driver Three'), r.body);
  const a = await save('/api/pay/run/approve', { id: r.body.id }, 'haseeb'); check('and the others are approved: one driver without pay used to stop them all', a.status === 200 && a.body.drivers === 1 && a.body.pay === 3800, a.body);
}
console.log(`\n${fail ? '✗' : '✓'} leave_service: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
