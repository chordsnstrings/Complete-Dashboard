/* THE PAY RULES, AT EVERY PLACE THEY CAN GO WRONG BY ONE FILS.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.12, "Tests that must fail when undone". Pure:
   src/pay/engine.js, rules.js and project.js, on made-up drivers. The rules are
   read out of sql/schema_v164.sql, so what is tested is what is seeded.

   REVERSIONS (each run 2026-12-25, failed as named, then put back):
     engine.js stepsOf(), the `to_inclusive ? 1 : 0` out        → the marks
     engine.js workOut(), `- net.tips` out of the base          → tips
     engine.js workOut(), `- net.tolls` out of the base         → toll refunds
     engine.js tollsOf(), Math.max(0, ...) out of `charged`     → a refund above the cost
     engine.js shareOf(), `base > 0 ?` out                      → a base below zero
     engine.js overLimits(), the `all_deductions` line out      → the limits
     project.js project(), the seed made of the clock           → the same answer twice
     project.js project(), `mine` drawn once and not per month  → inside the range */
import { readFileSync } from 'node:fs';
import { workOut, stepsOf, shareOf, nextStep, stepSafety, tollsOf, takeOff, whatChanged, planOf, toFils, toAed } from '../src/pay/engine.js';
import { checkRules, versionFor, changesBetween, bandWords } from '../src/pay/rules.js';
import { project, patternOf, sharedPattern, weekdayWeights, backtest } from '../src/pay/project.js';
import { ROLES } from '../api/public/access_model.js';
import { allEntries } from '../api/access/manifest.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const sql = readFileSync(new URL('../sql/schema_v164.sql', import.meta.url), 'utf8');
const RULES = JSON.parse(sql.match(/DATE '2026-12-01', '(\{[\s\S]*?\})'::jsonb/)[1]);
const M = '2027-01-01';
const LIMITS = { all_deductions: 50, damage_days: 5 };
/* A made-up company driver whose base is `base` dirhams with nothing else. */
const man = (base, more = {}) => ({ category: 'company', subcategory: 'commissioned', over: true, net: { net: toFils(base), tips: 0, tolls: 0, hotel: 0 }, trips: 100, no_fare: 0, days_worked: 24,
  recovered: { amount: 0, trips: 0 }, kwh: 0, charging_known: true, tolls: { known: true, cost: 0, refund: 0, carry_in: 0 }, deductions: [], advance: null, ...more });
const go = (f, rules = RULES, extra = {}) => workOut({ rules, limits: LIMITS, facts: f, month: M, ...extra });
const line = (r, k) => r.lines.find((l) => l.key === k);

console.log('\n1. the steps, on the whole base');
{
  check('the seeded rules pass their own check', !checkRules(RULES).error, checkRules(RULES).error);
  for (const [base, pct, share] of [[0, 20, 0], [6999.99, 20, 1400], [7000, 20, 1400], [7000.01, 25, 1750], [12499.99, 25, 3125], [12500, 30, 3750], [14999.99, 30, 4500], [15000, 35, 5250], [20000, 35, 7000]]) {
    const r = go(man(base));
    check(`base ${base.toFixed(2)} pays ${pct}%, ${share.toFixed(2)}`, r.pct === pct && toAed(r.share) === share, [r.pct, toAed(r.share)]);
  }
  /* Two amounts a fraction of a fils above a mark, as a rate times a reading
     gives them, are the mark itself: the base is whole fils first. */
  const r = go(man(0, { net: { net: toFils(7000.004), tips: 0, tolls: 0, hotel: 0 } }));
  check('7,000.004 is 7,000.00, and pays 20%', r.pct === 20);
  const neg = go(man(-50));
  check('a base below zero pays zero, says so, and carries nothing', neg.share === 0 && neg.pay === 0 && /nothing is carried/.test(line(neg, 'base').note), neg.share);
  check('the steps in words', bandWords(RULES.company.bands).map((b) => b.words).join('|') === 'Up to AED 7,000.00|AED 7,000.01 to 12,499.99|AED 12,500.00 to 14,999.99|AED 15,000.00 and above');
}

console.log('\n2. what is in the base');
{
  const f = man(0, { net: { net: 1329000, tips: 18000, tolls: 21000, hotel: 0 }, trips: 220, recovered: { amount: 15000, trips: 1 }, kwh: 900, tolls: { known: true, cost: 26000, refund: 21000, carry_in: 0 } });
  const r = go(f);
  check('net 13,290 less 180 tips, less 210 toll refunds, plus 150 recovered, less 900 kWh at 1.26 = 11,916.00', toAed(r.base) === 11916, toAed(r.base));
  check('25% of it is 2,979.00', toAed(r.share) === 2979);
  check('his tips are on top, once: driver pay 3,159.00', toAed(r.pay) === 3159, toAed(r.pay));
  check('tolls come off after the share, all of them: 260 less 210 is 50', r.tolls.charged === 5000 && toAed(r.transfer) === 3109, toAed(r.transfer));
  check('the lines add up to the figure', r.lines.filter((l) => l.state !== 'sum' && !['net_revenue', 'tips_out', 'refunds_out', 'recovered', 'charging'].includes(l.key)).reduce((a, l) => a + (l.amount || 0), 0) === r.transfer
    && ['net_revenue', 'tips_out', 'refunds_out', 'recovered', 'charging'].reduce((a, k) => a + line(r, k).amount, 0) === r.base);
  const noTips = go({ ...f, net: { ...f.net, net: f.net.net - 18000, tips: 0 } });
  check('tips change no step and no share', noTips.base === r.base && noTips.share === r.share && noTips.pay === r.pay - 18000);
  const noRefund = go({ ...f, net: { ...f.net, net: f.net.net - 21000, tolls: 0 } });
  check('toll refunds are never in the base', noRefund.base === r.base);
  check('AED 100 of charging costs him 25 at 25%', r.share - go({ ...f, kwh: 900 + 100 / 1.26 }).share === 2500);
  check('AED 100 of tolls costs him 100', r.transfer - go({ ...f, tolls: { ...f.tolls, cost: 36000 } }).transfer === 10000);
  check('a recovered trip earns its share', go({ ...f, recovered: { amount: 25000, trips: 2 } }).share - r.share === 2500);
  const off = go({ ...f, net: { ...f.net, hotel: 100000 } }, { ...RULES, hotel_jobs: 'leave_out' });
  check('hotel jobs come out only when the rules say so', off.base === r.base - 100000 && go({ ...f, net: { ...f.net, hotel: 100000 } }).base === r.base);
  check('unmatched charging is missing, never nought', line(go({ ...f, charging_known: false, should_charge: true }), 'charging').state === 'missing' && go({ ...f, charging_known: false, should_charge: true }).waits.some((w) => w.code === 'no_wallet'));
  /* The reason said "Operations, on Charging", then for a day "Finance, on
     Charging": both were refused by POST /api/charging/link. Since 2026-12-28 the
     gate lets Finance decide a wallet too (manifest `capAny`), and the queue is
     on Charging: the sentence is read against the gate's own rule here, so
     neither can change alone. */
  const wal = go({ ...f, charging_known: false, should_charge: true }).waits.find((w) => w.code === 'no_wallet'); const gate = allEntries().find((e) => e.method === 'POST' && e.path === '/api/charging/link'); const canMatch = ROLES.filter((r) => [gate.cap, ...(gate.capAny || [])].some((c) => r.caps.includes(c))).map((r) => r.name);
  check('the wallet reason names a role that may match one, and the page it is matched on', wal.whose === 'Finance, HR or Management, on Charging' && JSON.stringify([...canMatch].sort()) === JSON.stringify(['Finance manager', 'HR officer', 'Management', 'Owner']), [wal.whose, canMatch]);
  const un = go({ ...f, unmeasured: ['commission not measured for the test platform'] });
  check('Net Revenue that is not measured gives no pay, and why', un.pay === null && un.base === null && un.waits[0].code === 'unmeasured');
}

console.log('\n3. tolls');
{
  check('cost 800, refund 700: exactly 100', tollsOf({ cost: 80000, refund: 70000 }).charged === 10000);
  const o = tollsOf({ cost: 50000, refund: 70000 });
  check('a refund above the cost charges nothing and is kept', o.charged === 0 && o.carry_out === 20000);
  const p = tollsOf({ cost: 80000, refund: 65000, carry_in: 20000 });
  check('what was kept comes off next month first', p.charged === 0 && p.carry_out === 5000);
  const no = go(man(9000, { tolls: { known: false, refund: 3000, why: 'The Salik statement for January 2027 is not in' } }));
  check('no statement: a missing line with its reason, and he waits', line(no, 'tolls').amount === null && /not in/.test(line(no, 'tolls').note) && no.waits.some((w) => w.code === 'no_tolls'));
}

console.log('\n4. the next step, and how safe a step is');
{
  const steps = stepsOf(RULES.company.bands);
  const n = nextStep(steps, 1191600, 1191600 / 220);
  check('584 more, 11 trips, reaches 30% and is worth 771.00', n.pct === 30 && n.more === 58400 && n.trips === 11 && n.worth === 77100, n);
  check('nothing above the last step', nextStep(steps, 1600000, 5000) === null);
  const s = stepSafety(steps, toFils(12540), 5670);
  check('base 12,540 and a late charge of 45 kWh: the share falls by 641.17', s.safe === false && toAed(s.drop) === 641.17 && s.pct_after === 25, s);
  check('well above the mark is safe', stepSafety(steps, toFils(13000), 5670).safe === true);
}

console.log('\n5. credit he has not used');
{
  const rules = { ...RULES, extra_charging: 'when_topped_up' };
  const a = go(man(9000, { charging_cost: 30000, wallet: { start: 0, end: 20000 } }), rules);
  const b = go(man(9000, { charging_cost: 45000, wallet: { start: 20000, end: 5000 } }), rules);
  check('month one: 300 used and 200 left over comes to the 500 topped up', toFils(9000) - a.base === 50000);
  check('month two: 450 used, credit down by 150, comes to the 300 topped up', toFils(9000) - b.base === 30000);
  check('over the two months nothing came off twice', 2 * toFils(9000) - a.base - b.base === 80000);
  check('a falling balance gives back', line(b, 'credit').amount === 15000);
  const fl = go(man(9000, { charging_cost: 30000, kwh: 300, wallet: { fleet_wallet: true, start: 0, end: 0 } }), rules);
  check('on the company\u2019s limit there is no credit to count', line(fl, 'credit').amount === 0 && /no credit/.test(line(fl, 'credit').note));
  check('as the rules stand, credit is not in the month at all', !line(go(man(9000, { wallet: { start: 0, end: 20000 } })), 'credit'));
}

console.log('\n6. the other plans');
{
  check('which category is on which plan', planOf('company', 'new') === 'company' && planOf('company', 'commissioned') === 'company' && planOf('company', 'fixed_salary') === 'hotel' && planOf('investor') === 'investor' && planOf('cancelled') === 'none' && planOf(null) === 'none');
  const h = go(man(20000, { subcategory: 'fixed_salary', net: { net: 2000000, tips: 5000, tolls: 0, hotel: 0 } }));
  check('a hotel driver with no salary typed: no pay, and whose job it is', h.pay === null && h.waits[0].code === 'no_salary' && /Finance/.test(h.waits[0].whose));
  const h2 = go(man(20000, { subcategory: 'fixed_salary', salary: 300000, net: { net: 2000000, tips: 5000, tolls: 0, hotel: 0 } }));
  check('with one, it is that salary and his tips, whatever he drove', h2.pay === 305000 && h2.pct === null);
  const i = go(man(20000, { category: 'investor', subcategory: null, investor_fee: 200000 }));
  check('an investor is paid nothing by the company, and it says why', i.pay === null && /owes the company/.test(i.not_paid) && line(i, 'fee').amount === 200000);
  check('no category: no plan, no figure, HR\u2019s job', go(man(9000, { category: null })).waits[0].code === 'no_plan');
  const pm = go(man(9000, { employed: { from: '2027-01-11', to: '2027-01-31', days: 21, of: 31 } }));
  check('a joiner: worked out on whole steps, and he waits until the rule is decided', pm.waits.some((w) => w.code === 'part_month') && pm.pct === 25);
  const sh = go(man(9000, { employed: { from: '2027-01-11', to: '2027-01-31', days: 21, of: 31 } }), { ...RULES, part_month: 'calendar_days' });
  check('when the owner decides that, the steps shrink with the days', sh.pct === 30 && !sh.waits.length, [sh.pct, sh.waits]);
}

console.log('\n7. deductions, advances and the limits');
{
  const fine = { id: 5, type: 'traffic_fine', label: 'Traffic fine', left: 60000 };
  const r = go(man(8000, { deductions: [fine] }));
  check('a decided fine comes off after the share', r.pay === 200000 && r.transfer === 140000 && !r.breaches.length);
  const o = go(man(8000, { deductions: [{ ...fine, left: 120000 }] }));
  check('more than half the pay stops the run and names the limit', o.breaches[0]?.code === 'all_deductions' && o.breaches[0].most === 100000 && /1,000\.00/.test(o.breaches[0].text), o.breaches);
  check('nothing is trimmed by itself', o.take_off.total === 120000);
  const t = go(man(8000, { deductions: [{ ...fine, left: 120000 }] }), RULES, { take: 80000 });
  check('a person says take 800: 800 comes off and 400 waits', t.take_off.total === 80000 && t.take_off.left_for_later === 40000 && !t.breaches.length && t.transfer === 120000);
  const d = go(man(8000, { deductions: [{ id: 6, type: 'damage', label: 'Damage', left: 50000 }] }));
  check('damage: at most five days of pay in a month', d.breaches.some((b) => b.code === 'damage_days' && b.most === Math.floor(200000 / 31 * 5)), d.breaches);
  const a = go(man(8000, { advance: { left: 100000, a_month: 30000 } }));
  check('an advance comes off only by what he agreed', a.take_off.advance === 30000);
  check('and not at all with nothing agreed', go(man(8000, { advance: { left: 100000, a_month: null } })).take_off.advance === 0);
  check('the last of an advance is what is left of it', go(man(8000, { advance: { left: 10000, a_month: 30000 } })).take_off.advance === 10000);
  check('order: tolls, then the advance, then fines', JSON.stringify(((x) => [x.tolls, x.advance, x.deductions[0]?.take])(takeOff({ tolls: 5000, advance: 5000, deductions: [fine], take: 12000 }))) === '[5000,5000,2000]');
}

console.log('\n8. what changed since yesterday');
{
  const a = go(man(12540, { over: false, usual_charge: 5670 })); const b = go(man(12540, { over: false, kwh: 45 }));
  const c = whatChanged(a, b);
  check('one line moved, charging, by 56.70', c.lines.length === 1 && c.lines[0].key === 'charging' && c.lines[0].by === -5670, c.lines);
  check('and the step moved with it: pay fell by 641.17', c.step_moved === true && c.pct_was === 30 && c.pct_now === 25 && toAed(c.by) === -641.17, toAed(c.by));
  check('nothing moved, nothing listed', whatChanged(a, a).lines.length === 0 && whatChanged(a, a).by === 0);
}

console.log('\n9. a version of the rules');
{
  const v = (id, m, more = {}) => ({ id, effective_month: m, approved_by: 'b', ...more });
  const rows = [v(1, '2026-12-01'), v(2, '2027-03-01'), v(3, '2027-02-01', { approved_by: null }), v(4, '2027-03-01')];
  check('the latest approved version that has started is in force', versionFor(rows, '2027-02-01').id === 1 && versionFor(rows, '2027-03-01').id === 4 && versionFor(rows, '2026-11-01') === null);
  const dearer = { ...RULES, charging_per_kwh: 1.4 };
  check('a rate change from a month changes only months from there', go(man(9000, { kwh: 100 }), dearer).base === toFils(9000 - 140) && go(man(9000, { kwh: 100 })).base === toFils(9000 - 126));
  check('two versions compared say the one thing that differs', JSON.stringify(changesBetween(RULES, dearer).map((c) => c.label)) === '["Charging taken off the base"]');
  for (const [say, bad] of [['steps that go down', { ...RULES, company: { bands: [{ to: 7000, to_inclusive: true, pct: 20 }, { to: 6000, to_inclusive: true, pct: 25 }, { pct: 35 }] } }],
    ['a mark that belongs to neither step', { ...RULES, company: { bands: [{ to: 7000, pct: 20 }, { pct: 35 }] } }],
    ['a share above 100%', { ...RULES, company: { bands: [{ pct: 120 }] } }], ['an answer that is not one of the answers', { ...RULES, tips: 'sometimes' }],
    ['a salary of nought', { ...RULES, hotel: { basic_salary: 0 } }], ['no first month', { ...RULES, first_paid_month: '' }]]) check(`${say} is refused in words`, typeof checkRules(bad).error === 'string');
}

console.log('\n10. where the month is likely to end');
{
  /* A made-up man who drives Monday to Saturday, 500 a day, charging 60 kWh. */
  const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const wd = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
  const days = (from, to, f = () => 50000, kwh = 60) => { const o = []; for (let d = from; d <= to; d = plus(d, 1)) if (wd(d) !== 0) o.push({ day: d, fares: Math.round(f(d)), kwh }); return o; };
  const day = '2027-01-15';
  const hist = days('2026-11-15', '2027-01-14');
  const p = patternOf(hist, { day, rate: 1.26 });
  check('he never works a Sunday and always works a Monday', p.works[0] === 0 && p.works[1] === 1);
  check('charging is spread over his fares', Math.abs(p.per_fare - 60 * 126 / 50000) < 1e-9);
  const base = hist.filter((d) => d.day >= M).reduce((a, d) => a + d.fares - Math.round(d.kwh * 126), 0);
  const a = { bands: RULES.company.bands, base, month: M, day, person: 1, pattern: p };
  const r = project(a);
  const left = 14; // 15 to 31 January 2027 holds three Sundays
  check('every day alike: low, usual and high are one figure, 14 working days on', r.low.base === r.high.base && Math.abs(r.usual.base - (base + left * (50000 - 7560))) < 40 && r.work_days === left, r);
  check('the same person and day give the same answer', JSON.stringify(project(a)) === JSON.stringify(r) && r.low.pay === r.usual.pay);
  const wild = patternOf(days('2026-11-15', '2027-01-14', (d) => 20000 + 1931 * Number(d.slice(8)) + 7 * Number(d.slice(5, 7))), { day, rate: 1.26 });
  const w = project({ ...a, pattern: wild }); const w2 = project({ ...a, pattern: wild });
  check('days that differ give a range, low under usual under high', w.low.pay < w.usual.pay && w.usual.pay < w.high.pay && JSON.stringify(w) === JSON.stringify(w2), w);
  check('the pay is the rules on the base, at each end', w.high.pay === shareOf(stepsOf(RULES.company.bands), w.high.base).share);
  check('chances are said only for steps above the one he is on', w.chance.every((c) => c.step > shareOf(stepsOf(RULES.company.bands), base).step && c.of_ten >= 1 && c.of_ten <= 10), w.chance);
  const leave = project({ ...a, leave: (d) => d >= '2027-01-20' });
  check('approved leave is not worked', leave.work_days === 4 && leave.usual.base < r.usual.base, leave.work_days);
  check('what today already brought is not added again', project({ ...a, doneToday: 50000 }).usual.base < r.usual.base);
  check('nothing to draw from: no range', project({ ...a, pattern: patternOf([], { day, rate: 1.26 }) }) === null && sharedPattern([]) === null);
  const few = sharedPattern([p, wild]);
  check('the middle of the others is marked as shared', few.shared === true && project({ ...a, pattern: few }).shared === true);
  check('no weekday stands out in a level fleet', weekdayWeights(hist).every((x) => Math.abs(x - 1) < 1e-9));

  console.log('\n11. the range, checked on past months');
  /* Two hundred made-up men over two months, each with his own day and his own ups
     and downs. The pass marks are COMPANY-SYSTEM-PLAN 5.8. */
  let s = 7; const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const people = Array.from({ length: 200 }, (_, i) => ({ id: i, days: days('2026-12-01', '2027-02-28', () => (30000 + i * 140) * (0.6 + 0.8 * rnd()), 40) }));
  /* day: [typical error at most, right step at least] */
  const marks = { 10: [15, 0], 15: [10, 0], 20: [10, 80], 25: [5, 90] };
  for (const onDay of [10, 15, 20, 25]) {
    const t = backtest({ bands: RULES.company.bands, rate: 1.26, people, month: '2027-02-01', onDay });
    const pct = (n) => Math.round((100 * n) / t.drivers);
    check(`on day ${onDay} the real pay was inside the range for ${pct(t.in_range)}% of ${t.drivers}`, t.drivers === 200 && pct(t.in_range) >= 75 && pct(t.in_range) <= 90, t);
    check(`on day ${onDay} the typical error is ${t.typical_error_pct}%, on average ${t.bias_pct}% too high or low, right step ${pct(t.right_pct)}%`, t.typical_error_pct <= marks[onDay][0] && Math.abs(t.bias_pct) <= 3 && pct(t.right_pct) >= marks[onDay][1], t);
    check(`on day ${onDay} ${t.on_course_missed} of ${t.on_course} told "on course" missed it`, t.on_course_missed <= t.on_course / 5, t);
  }
  check('nobody with 15 working days: no answer rather than a nought', backtest({ bands: RULES.company.bands, rate: 1.26, people: [{ id: 1, days: days('2027-02-01', '2027-02-05') }], month: '2027-02-01', onDay: 10 }) === null);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
