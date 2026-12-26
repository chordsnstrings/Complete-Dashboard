/* THE REVIEW OF STAGE 10: what was wrong in leave, end of service and the salary
   bank file, each shown here the way it was found (2026-12-27).
   ─────────────────────────────────────────────────────────────────────────
   src/pay/service.js, work.js, engine.js, facts.js, iban.js, bank_layout.js;
   api/service_routes.js, service_cost.js, bank_file_routes.js, pay_run_routes.js.
   leave_service and bank_file prove the ordinary way through. Here is what they
   let pass:
     · a driver who left, was paid and came back was owed his old years again;
     · his last day corrected after the payment did the same, and let a second
       payment through;
     · sixty sick days over two months were paid as 45 and not as 30 for a man
       without a joining date;
     · of leave from the 8th to the 12th, all five days stood in "pay so far" on
       the 10th;
     · an account with 00, 01 or 99 as its check digits was accepted;
     · "Processed ; Rejected" on one line of the bank's list read as accepted;
     · a third bank file took a driver of the first who had no answer yet, with
       no question asked: he could be paid twice.
   Made-up people, accounts and numbers only.

   REVERSIONS (each run 2026-12-27 against this file, failed, put back):
     work.js, paid_to always null                       → the old years owed again
     work.js, leave_left of any service                 → leave he was paid for
     work.js, the average over the whole month          → AED 50 and not 100
     service_routes.js, settled by the exact last day   → owed again after a correction
     service_routes.js, a payment found by that day     → a second payment
     service_routes.js, the leavers list by that day    → owed again on the page
     service_routes.js, a waiting payment ignored       → it can never go in
     service_routes.js, last month at today's wage      → a raise hidden
     service_routes.js, no undo for a month of nothing  → it stands for ever
     service_cost.js, such a month standing when undone → still listed
     service_cost.js, the first-month sentence out      → "no month recorded" untrue
     cache.js, service_month out of the salt            → an old answer kept
     work_routes.js, a joining date inside a paid service
     service.js, the sick year starting each month      → the 15 paid days given again
     engine.js, `unsure` ignored                        → a guess in his pay
     facts.js, days ahead counted as been               → leave earned in advance
     estimate.js, leave_ahead out                       → missing where the month ends
     iban.js, 00, 01 and 99 let through
     bank_layout.js, both words on one line let through
     bank_file_routes.js, only the last file asked about → a man paid twice
     bank_file_routes.js, accepted overridden later     → the same
     bank_file_routes.js, a reason holding an account
     bank_file_routes.js, paid and then sent back not said
     bank_file_routes.js, the step of every rejected line, paid since or not
     pay_run_routes.js, the last file only              → an accepted man undone
     pay_routes.js, leave after the approval not said */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { serviceOn, leaveOn, leaveInMonth } from '../src/pay/service.js';
import { workRules } from '../src/pay/work.js';
import { workOut } from '../src/pay/engine.js';
import { readFacts, W, F } from '../src/pay/facts.js';
import { averageDay } from '../src/pay/work.js';
import { workMonth } from '../src/pay/estimate.js';
import { COST_SALT_SQL } from '../api/cache.js';
import { makeNetSplit } from '../api/net_split.js';
import { readAnswers } from '../src/pay/bank_layout.js';
import { ibanProblem, mod97 } from '../src/pay/iban.js';

process.env.PAY_BY_DRIVER = 'practice';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;
const pg = new PGlite(); await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const L = (kind, a, b = a) => ({ kind, a, b });
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const { rules: r } = await workRules(q, '2026-12-31');

console.log('1. seven made-up people, worked out on paper');
{
  /* Basic wage AED 3,000, so a day of it is AED 100. A year is 365 days.
     Days are counted from the first to the last, both in. */
  const on = (joined, last, absences = [], basic = 300000) => serviceOn({ joined, on: last, basic, rules: r, absences });
  const say = (s) => [s.days, s.amount];
  const a = on('2026-03-01', '2026-12-31'); check('306 days: under a year, nothing', a.days === 306 && a.amount === 0 && a.under, say(a));
  const b = on('2025-01-01', '2025-12-31'); check('365 days: exactly one year, 21 days = AED 2,100.00', b.days === 365 && b.amount === 210000 && !b.under, say(b));
  const c = on('2022-07-01', '2026-12-30'); check('1,644 days, four years and a half: 21 x 1,644 / 365 = 94.5863 days = AED 9,458.63', c.days === 1644 && c.amount === 945863, say(c));
  const d = on('2021-12-31', '2026-12-29'); check('1,825 days, five years: 105 days = AED 10,500.00', d.days === 1825 && d.amount === 1050000, say(d));
  const e = on('2020-01-01', '2026-12-29', [L('unpaid_leave', '2023-06-01', '2023-07-30')]); check('2,555 days less 60 without pay = 2,495: 105 + 30 x 670 / 365 = 160.0685 days = AED 16,006.85', e.days === 2495 && e.unpaid === 60 && e.amount === 1600685, say(e));
  const f = on('1999-12-25', '2026-12-17'); check('9,855 days, 27 years: 105 + 30 x 22 = 765 days, over two years of the wage: AED 72,000.00 and not 76,500.00', f.days === 9855 && f.whole === 7650000 && f.amount === 7200000 && f.capped, say(f));
  const g = on('2025-12-30', '2026-12-31', [L('unpaid_leave', '2026-11-30', '2026-12-02')]); check('a year and two days, less three without pay over a month\u2019s end: 364, so nothing, and the day it starts', g.days === 364 && g.amount === 0 && g.year_on === '2027-01-01', [say(g), g.year_on]);
}

console.log('\n2. leave over the end of a month');
{
  const abs = [L('annual_leave', '2026-10-28', '2026-11-03'), L('sick', '2026-11-20', '2027-01-18')]; const parts = [['2026-10-01', '2026-10-31'], ['2026-11-01', '2026-11-30'], ['2026-12-01', '2026-12-31'], ['2027-01-01', '2027-01-31']];
  const add = (joined) => parts.map(([from, to]) => leaveInMonth({ joined, absences: abs, from, to, rules: r })).reduce((x, m) => ({ annual: x.annual + m.annual, full: x.full + m.sick.full, half: x.half + m.sick.half, none: x.none + m.sick.none, unsure: x.unsure || m.unsure }), { annual: 0, full: 0, half: 0, none: 0, unsure: false });
  const t = add('2026-02-01'); check('month by month they come to the whole: 7 days of leave, and 60 sick days as 15, 30 and 15', t.annual === 7 && t.full === 15 && t.half === 30 && t.none === 15 && !t.unsure, t);
  const n = add(null); check('without the day he joined the fifteen paid days do not start again each month, and it is said to be unsure', n.full === 15 && n.half === 30 && n.none === 15 && n.unsure, n);
  const few = leaveInMonth({ joined: null, absences: [L('sick', '2026-12-01', '2026-12-09')], from: '2026-12-01', to: '2026-12-31', rules: r }); check('nine sick days in all are paid whichever day he joined, so nothing is unsure', few.sick.full === 9 && few.unsure === false, few);
  const back = leaveOn({ joined: '2026-12-10', on: '2026-12-31', rules: r }); check('a new service starts with no days of the old one', back.left === 0, back);
}

console.log('\n3. pay during leave');
{
  const [v] = await q(`SELECT rules FROM pay_rule_version ORDER BY id LIMIT 1`); const rules = { ...v.rules, leave_pay: 'basic_wage' };
  const go = (leave, more = {}) => workOut({ rules, limits: null, month: '2026-12-01', facts: { category: 'company', subcategory: 'commissioned', over: false, net: { net: 1000000, tips: 0, tolls: 0, hotel: 0 }, trips: 100, no_fare: 0, days_worked: 24, recovered: { amount: 0, trips: 0 }, kwh: 0, charging_known: true, tolls: { known: true, cost: 0, refund: 0, carry_in: 0 }, deductions: [], advance: null, leave, ...more } });
  const lv = { paid: 0, ahead: 5, unpaid: 0, of: 31, month_days: 30, basic: 300000, average: null }; const p0 = go(null); const p = go(lv);
  check('five days booked for later in the month are not in what he has earned so far, and are in where it ends', p.pay === p0.pay && p.leave === 0 && p.leave_ahead === 50000 && !p.lines.some((l) => l.key === 'leave_pay'), [p.pay, p0.pay, p.leave_ahead]);
  const u = go({ ...lv, paid: 20, ahead: 0, unsure: true }); check('sick days nobody can split: he waits for HR, and no amount is made up', u.leave === null && u.waits.some((w) => w.code === 'leave_joined' && /HR/.test(w.whose)) && u.lines.find((l) => l.key === 'leave_pay').amount === null, u.waits);
  const s = go({ paid: 0, ahead: 0, unpaid: 10, of: 31, month_days: 30, basic: 380000, average: null, unsure: true }, { subcategory: 'fixed_salary', salary: 380000 }); check('the same on a salary', s.leave === null && s.waits.some((w) => w.code === 'leave_joined'), s.waits);
}

/* ── a made-up company ────────────────────────────────────────────────── */
const m = await mountAll(pg, {});
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const post = async (path, body, by = 'ahsan') => { const x = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }); return { status: x.status, body: await x.json() }; };
const save = (path, body, by) => post(path, { ...body, dry_run: false }, by);
const today = plus(new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10), 0); const first = (d) => `${d.slice(0, 7)}-01`;
/* M is the last whole month in Dubai; M0 and M00 the two before it. */
const M = first(plus(first(today), -1)); const E = plus(first(today), -1); const M0 = first(plus(M, -1)); const M00 = first(plus(M0, -1)); const E00 = plus(M0, -1); const Mx = first(plus(M00, -1));
await q('ALTER TABLE work_rule DISABLE TRIGGER USER'); await q(`UPDATE work_rule SET day = $1 WHERE code = 'record_from'`, [Mx]); await q('ALTER TABLE work_rule ENABLE TRIGGER USER');
await q(`INSERT INTO driver (id, full_name) SELECT i, 'Test Driver ' || i FROM generate_series(1, 9) i`);
const cat = (p, c, from, o = {}) => q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'t')`, [p, c, c === 'company' ? o.sub || 'commissioned' : null, from, o.last || null, o.last ? from : null, o.last ? 'resigned' : null]);
const fact = async (p, kind, o) => { const x = await save('/api/pay/contract', { person_id: p, kind, note: 'made up', ...o }); if (x.status !== 200) return x; return save('/api/pay/contract/answer', { id: x.body.id, answer: 'approve' }, 'haseeb'); };
const month = (mm) => post('/api/pay/service/month', { month: mm }); const mine = async (id) => (await get('/api/pay/service')).people.find((p) => p.person_id === id);

console.log('\n4. a service is paid for once');
{
  const J = plus(M0, -1100); await cat(1, 'company', '2020-01-01'); await fact(1, 'joined', { from_day: J }); await fact(1, 'basic_wage', { amount: '3000', from_day: J }); await fact(1, 'leave_left', { amount: '10', from_day: E00 });
  const r0 = await save('/api/pay/service/month', { month: M0 }); const closed = r0.body.closing;
  await cat(1, 'cancelled', plus(M, 5), { last: plus(M, 4) }); const l = (await get('/api/pay/service')).leavers[0];
  const p = await save('/api/pay/service/paid', { person_id: 1, paid_on: plus(M, 6), paid: String(l.total), ref: 'MADE-UP-1' });
  const early = await month(M); check('a payment nobody has answered stops the month it was made in: recorded without it, it could never go in', early.status === 409 && /waits for a second person/.test(early.body.detail), early.body);
  await save('/api/pay/service/answer', { payment_id: p.body.id, answer: 'approve' }, 'haseeb');
  const a = await month(M); const want = l.total - closed;
  check('the month costs what was paid beyond what had built up, and says which part of it is leave', close(a.body.cost, want) && close(a.body.closing, 0) && close(a.body.leave_paid, l.leave_amount) && /is leave that those who left had not used/.test(a.body.sentence), [a.body, want]);
  await cat(1, 'cancelled', plus(M, 6), { last: plus(M, 5) }); const b = await month(M);
  check('his last day is corrected by a day: the same payment still settles him', close(b.body.cost, want) && close(b.body.closing, 0), [b.body.cost, b.body.closing]);
  const l2 = (await get('/api/pay/service')).leavers[0]; check('and the list says it was for the other day, instead of owing it again', l2.payment?.state === 'agreed' && l2.payment.last_day === plus(M, 4) && l2.late === false, l2);
  const two = await post('/api/pay/service/paid', { person_id: 1, paid_on: plus(M, 7), paid: '1', why: 'again', ref: 'MADE-UP-2' }); check('a second payment for one service is refused', two.status === 409 && two.body.detail.includes(plus(M, 4)) && two.body.detail.includes(plus(M, 5)), two.body);
  await cat(1, 'company', plus(M, 12)); const c = await month(M);
  check('he came back: the years he was paid for are not owed again', close(c.body.cost, want) && close(c.body.closing, 0), [c.body.cost, c.body.closing, want]);
  check('and he is named, because the day he came back is not on file', c.body.lacks.some((x) => x.person_id === 1 && /the day he came back, after /.test(x.words)), c.body.lacks);
  const now = await mine(1); check('so is he on the page, with no amount', now.amount === null && /came back/.test(now.missing_words) && now.paid_to === plus(M, 4), now);
  const old = await fact(1, 'joined', { from_day: plus(J, 30) }); check('a joining date inside the years he was paid for is refused', old.status === 400 && /after it/.test(old.body.detail), old.body);
  await fact(1, 'joined', { from_day: plus(M, 12) }); const again = await mine(1); check('the day he came back starts him again', again.amount === 0 && again.under === true && again.days === Math.round((Date.parse(today) - Date.parse(plus(M, 12))) / 864e5) + 1, again);
  const days = (await get('/api/pay/leave/days')).rows.find((x) => x.person_id === 1); check('and with none of the leave he was paid for', days.left === 0 && days.opening === null, days);
  const d = await month(M); check('the month still costs the same, and nobody is missing from it', close(d.body.cost, want) && d.body.without === 0, d.body);
}

console.log('\n5. a month that came to nothing, and a raise');
{
  await save('/api/pay/service/undo', { month_id: (await get('/api/pay/service')).months[0].id, why: 'made up, start again' });
  /* 40 years with us: at the most the law allows, so no month adds anything. */
  await cat(2, 'company', '2020-01-01'); await fact(2, 'joined', { from_day: '1990-01-01' }); await fact(2, 'basic_wage', { amount: '2000', from_day: '1990-01-01' }); await fact(2, 'leave_left', { amount: '0', from_day: E00 });
  await cat(1, 'investor', M00); // One is out of these two months
  await q(`UPDATE service_payment SET undone_by = 'x', undone_at = now(), undone_why = 'made up'`);
  const nil = await save('/api/pay/service/month', { month: M0 }); check('a man at the most the law allows: AED 48,000 stands and the month costs nothing', nil.status === 200 && nil.body.cost === 0 && nil.body.closing === 48000 && (await q(`SELECT cost_entry_id FROM service_month ORDER BY id DESC LIMIT 1`))[0].cost_entry_id === null, nil.body);
  const top = (await get('/api/pay/service')).months[0]; const salt = async () => JSON.stringify(await q(COST_SALT_SQL)); const was = await salt(); const un = await save('/api/pay/service/undo', { month_id: top.id, why: 'a payment came' });
  check('it can be undone, though the cost book has no line of it', un.status === 200 && /come to nothing/.test(un.body.sentence) && !(await get('/api/pay/service')).months.some((x) => x.id === top.id), un.body);
  check('and the Income Statement kept in the cache is read again, though no cost changed', (await salt()) !== was);
  check('once', (await save('/api/pay/service/undo', { month_id: top.id, why: 'again' })).status === 409);
  const emp = async (a, b) => { const st = await get(`/api/finance/income-statement?from=${a}&to=${b}`); let hit = null; const walk = (x) => { if (!x || typeof x !== 'object' || hit) return; if (x.key === 'employment') { hit = x; return; } Object.values(x).forEach(walk); }; walk(st); return JSON.stringify(hit); };
  await save('/api/pay/service/month', { month: M0 }); await save('/api/pay/service/month', { month: M });
  const before = await emp(M00, plus(M0, -1)); check('a window before the first month recorded is told from which month it is recorded, not that none is', /End of service is recorded from/.test(before) && !/no month of it has been recorded/.test(before), before);
  check('and a window over both sides of it is told so too', /so it is not counted before that/.test(await emp(M00, E)));
  check('a window after it is told nothing of the kind', !/not counted/.test(await emp(M0, E)));
  await cat(3, 'company', '2020-01-01'); const J3 = plus(first(today), -730); await fact(3, 'joined', { from_day: J3 }); await fact(3, 'basic_wage', { amount: '1000', from_day: J3 });
  await fact(3, 'basic_wage', { amount: '1500', from_day: first(today) }); const x = await mine(3); const n = Math.round((Date.parse(today) - Date.parse(J3)) / 864e5) + 1; const at = (w, k) => Math.round((w * 21 * k) / 10950);
  check('a raise from the first of this month counts over all his years, in this month', close(x.this_month, (at(150000, n) - at(100000, 730)) / 100), [x.this_month, (at(150000, n) - at(100000, 730)) / 100]);
}

console.log('\n6. leave in the month that is running, and after it was paid');
{
  /* Fixed days: the month is December 2026, read on the 10th. */
  await cat(4, 'company', '2020-01-01'); await q(`INSERT INTO person_absence (person_id, kind, from_day, to_day, entered_by) VALUES (4, 'annual_leave', '2026-12-08', '2026-12-12', 't')`);
  const f = (await readFacts({ q, netSplit: makeNetSplit({ q, F, W }), month: '2026-12-01', today: '2026-12-10' })).people.find((p) => p.person_id === 4); check('on the 10th, three of his five days have been and two are ahead', f.leave.paid === 3 && f.leave.ahead === 2, f.leave);
  const g = (await readFacts({ q, netSplit: makeNetSplit({ q, F, W }), month: '2026-12-01', today: '2027-01-02' })).people.find((p) => p.person_id === 4); check('after the month all five', g.leave.paid === 5 && g.leave.ahead === 0, g.leave);
  /* Where the month ends: the same draws, once with nothing decided about a day
     of leave and once at a thirtieth of AED 3,000. Three days are in his pay so
     far, all five in the range. */
  await fact(4, 'basic_wage', { amount: '3000', from_day: '2020-01-01' }); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', 'U-4', 4, 'human')`);
  for (let i = 0; i < 39; i += 1) { const day = plus('2026-11-01', i); if (day >= '2026-12-08') break;
    await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw) VALUES ('uber','ecosine',$1,'U-4','Test Driver 4','T44444',$2::timestamptz,$2::timestamptz + interval '20 minutes','completed',400,'card','AED',10,'{"uber_payments":{"service_fee":-100}}')`, [`r${i}`, `${day}T06:00:00Z`]);
    await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber','ecosine',$1,'statement',0,0,0,0,0,0,0)`, [day]);
    await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) VALUES ('uber','ecosine','Test Driver 4','U-4',$1,0,0,'statement')`, [day]); }
  const run = async () => (await workMonth({ q, netSplit: makeNetSplit({ q, F, W }), month: '2026-12-01', today: '2026-12-10', history: true })).rows.find((x) => x.f.person_id === 4);
  const [v] = await q(`SELECT rules FROM pay_rule_version ORDER BY id LIMIT 1`); const open = await run(); await q(`INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, approved_by, approved_at) VALUES ('2026-12-01', $1, 'made up', 'One', 'Two', now())`, [JSON.stringify({ ...v.rules, leave_pay: 'basic_wage' })]); const set = await run();
  check('so far: the three days that have been, AED 300. Where the month ends: all five, AED 500', set.r.leave === 30000 && set.p && open.p && set.p.usual.pay - open.p.usual.pay === 50000, [set.r.leave, set.p?.usual, open.p?.usual, set.r.waits]);
}

/* ── the bank ─────────────────────────────────────────────────────────── */
const iban = (bank, n) => { const b = `${bank}${String(n).padStart(16, '0')}`; return `AE${String(98 - mod97(`${b}AE00`)).padStart(2, '0')}${b}`; };
console.log('\n7. what the bank is given and what it answers');
{
  let odd = null; for (let k = 1; k < 5000 && !odd; k += 1) if (iban('999', k).slice(2, 4) === '97') odd = iban('999', k);
  check('00 in place of 97 leaves the same remainder and is still wrong', odd && ibanProblem(odd) === null && mod97(`${odd.slice(4)}AE00`) === 1 && ibanProblem(`AE00${odd.slice(4)}`) !== null, odd?.slice(0, 4));
  const find = (v) => ({ 10000000000001: 1, 10000000000002: 2 }[v] || null);
  const both = readAnswers('10000000000001;Processed;Rejected;Account closed\n10000000000002;Processed;;', find); check('a line that says both accepted and rejected is not read as accepted', /Line 1: it says both/.test(both.error || ''), both);

  const [ver] = await q(`SELECT id FROM pay_rule_version ORDER BY id LIMIT 1`);
  const [run] = await q(`INSERT INTO pay_run (month, version_id, prepared_by, approved_by, approved_at) VALUES ($1, $2, 'ahsan', 'haseeb', now()) RETURNING id::int AS id`, [M, ver.id]);
  const line = {}; for (const [p, amount] of [[6, '1000.01'], [7, '2000.02'], [8, '3000.03']]) {
    await cat(p, 'company', '2020-01-01'); await fact(p, 'worker_no', { number: `1000000000000${p}` }); await fact(p, 'bank_account', { number: iban('999', 5000 + p), route_code: '899910101' });
    line[p] = (await q(`INSERT INTO pay_run_person (run_id, person_id, name, plan, state, pay, transfer, result) VALUES ($1, $2::bigint, 'Test Driver ' || $2::text, 'company', 'ready', $3::numeric, $3::numeric, '{"waits":[],"breaches":[],"lines":[]}') RETURNING id::int AS id`, [run.id, p, amount]))[0].id;
    await q(`WITH e AS (INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, period_start, period_end, source_ref) SELECT $1::bigint, 'x', 'test', $2::date, t.code, t.direction, t.book, 9999 * t.direction, 'made up', 'none', 't', $3::date, $2::date, $5 FROM ledger_type t WHERE t.code = 'salary' RETURNING id) UPDATE pay_run_person SET salary_entry_id = (SELECT id FROM e) WHERE id = $4`, [p, E, M, line[p], `pay_run:${run.id}:${line[p]}`]);
  }
  const co = await save('/api/pay/contract/company', { employer_no: '0000000099999', route_code: '899910101', note: 'made up' }); await save('/api/pay/contract/answer', { company_id: co.body.id, answer: 'approve' }, 'haseeb');
  const make = (o = {}) => save('/api/pay/bank-file', { run_id: run.id, ...o }); const page = () => get(`/api/pay/bank-file?run=${run.id}`); const answer = (file, rows) => save('/api/pay/bank-file/answers', { file_id: file, answered_on: today, rows });
  const at = async (no, p) => (await page()).files.find((f) => f.file_no === no).lines.find((l) => l.person_id === p).id;
  const f1 = await make(); check('file 1: the three, to the fils', f1.status === 200 && close(f1.body.total, 6000.06), f1.body);
  await answer(f1.body.id, [{ id: await at(1, 6), answer: 'rejected', why: 'Account closed' }]);
  check('before there is another file, the step is to make one', (await page()).files[0].lines.find((l) => l.person_id === 6).next === 'another_file');
  const f2 = await make({ who: 'rejected', why: 'His account was closed' }); check('file 2: only the one it rejected', f2.status === 200 && f2.body.people === 1, f2.body);
  await answer(f2.body.id, [{ id: await at(2, 6), answer: 'accepted' }]);
  const f3 = await make({ why: 'The rest' }); check('file 3 would hold two whom file 1 may have paid: it asks, though file 2 is answered', f3.status === 409 && f3.body.ask_not_sent === true && /2 drivers in file 1 /.test(f3.body.detail), f3.body);
  check('a reason that holds an account is refused', /long number/.test((await make({ why: `Wrong account ${iban('999', 1)}`, not_sent: true })).body.detail || ''));
  const f3b = await make({ why: 'File 1 was never sent', not_sent: true }); check('answered, it is made', f3b.status === 200 && f3b.body.people === 2 && close(f3b.body.total, 5000.05), f3b.body);
  await answer(f1.body.id, [{ id: await at(1, 7), answer: 'accepted' }]); const s = await page();
  check('the bank\u2019s answer to file 1 comes after file 3: a line it took is taken, whichever file it was in', close(s.sums.accepted, 3000.03) && !s.people.some((x) => x.person_id === 7), s.sums);
  const u = await post('/api/pay/run/undo', { id: line[7], why: 'made up' }); check('and his pay cannot be undone and paid again', u.status === 409 && /accepted/.test(u.body.detail), u.body);
  const paid = await save('/api/pay/run/paid', { run_id: run.id, all: true, paid_on: today, ref: 'MADE-UP' }); check('all three are recorded as paid', paid.status === 200 && paid.body.drivers === 3, paid.body);
  const late = await answer(f3b.body.id, [{ id: await at(3, 8), answer: 'rejected', why: 'Name differs' }]); check('one comes back after that: the answer says what to do, because no other file can hold him', late.status === 200 && /Test Driver 8 is recorded as paid on Pay run. Undo his line there/.test(late.body.sentence) && !/make another file/.test(late.body.sentence), late.body);
  const shown = (await page()).files.find((f) => f.file_no === 3).lines.find((l) => l.person_id === 8); check('and the page can say he is recorded as paid', shown.answer === 'rejected' && shown.paid_on === today, shown);
  /* Rejected in file 1, taken in file 2, then paid: told "undo his line" for file
     1, staff would take back the pay of a man who has his money. */
  const six = async () => (await page()).files.map((f) => f.lines.find((l) => l.person_id === 6)).filter(Boolean); const s6 = await six(); check('who was rejected once and paid by a later file has nothing left to do', s6.length === 2 && s6[0].answer === 'rejected' && s6[0].paid_on === today && s6.every((l) => l.next === null) && shown.next === 'undo', [s6, shown.next]);
  const again6 = await post('/api/pay/bank-file/answers', { file_id: f1.body.id, answered_on: today, rows: [{ id: await at(1, 6), answer: 'rejected', why: 'Account closed' }] }); check('and the answer does not say to undo him, or to make another file', again6.status === 200 && !/Undo|another file/.test(again6.body.sentence), again6.body);
  const lv = await post('/api/pay/leave', { person_id: 8, kind: 'annual_leave', from_day: plus(M, 27), to_day: plus(E, 2) }); check('leave typed after the month was approved is said to change nothing in it', lv.status === 200 && lv.body.checks.some((c) => !c.ok && /approved already/.test(c.text)), lv.body);
  const [half] = await q(`INSERT INTO pay_run_person (run_id, person_id, name, plan, state, pay, transfer, result) VALUES ($1, 9, 'Test Driver 9', 'company', 'ready', 1500, 1500, '{"waits":[],"employed":{"days":15}}') RETURNING id::int AS id`, [run.id]);
  await q(`WITH e AS (INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, period_start, period_end, source_ref) SELECT 9, 'x', 'test', $1::date, t.code, t.direction, t.book, 1500 * t.direction, 'made up', 'none', 't', $2::date, $1::date, $4 FROM ledger_type t WHERE t.code = 'salary' RETURNING id) UPDATE pay_run_person SET salary_entry_id = (SELECT id FROM e) WHERE id = $3`, [E, M, half.id, `pay_run:${run.id}:${half.id}`]);
  const avg = (await averageDay(q, first(today))).get(9); check('his average day is over the fifteen days he was with us: AED 100, not 50', avg?.a_day === 10000, avg);
}
console.log(`\n${fail ? '✗' : '✓'} stage10_review: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
