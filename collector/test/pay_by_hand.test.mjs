/* PAY WORKED OUT BY HAND, FROM THE RAW ROWS, by somebody who did not write it.
   ─────────────────────────────────────────────────────────────────────────
   The independent review of Stage 5, 2026-12-25. Every amount below was worked
   out on paper from the fares, charges, crossings and lines typed here, and is
   written as a literal: no figure is taken from the engine and asked again.
   docs/COMPANY-SYSTEM-PLAN.md 5.3 and 5.12; made-up people only.

   REVERSIONS, each run 2026-12-25, failed as named, then put back:
     engine.js, `part_month` out of the hotel branch     → a whole salary for 12 days
     facts.js, planOver() reading `new_since` alone      → the same man again
     facts.js, W() given UTC days instead of Dubai's     → the trips at midnight
     facts.js, the carry read from last month's run only → a refund kept over is lost
     facts.js, backOf() made to answer 0                 → a fine taken and never given back
     facts.js, `r.month <> $1` out of the takes          → what a run took moves its own month
     facts.js, the from_pay lines out                    → a trip "from his pay" never taken
     facts.js, plugsIn() made always true                → a petrol car waits for a wallet
     facts.js, otherRecords() made empty                 → one man paid as two
     schema_v165.sql out of src/schema_files.js          → a month of no pay stops the run
     pay_run_routes.js, trialOf() made null              → the trial month is paid
     pay_run_routes.js, `carry_out` out of seal()        → an old refund is kept
     engine.js, `atCost` out of the charging note        → a rate that was not used
     engine.js, the wait `not_filed` out                 → pay without his tips, "final"
     engine.js, the wait `no_fee` out                    → a base with no commission off it
     engine.js, `solid` made `over`                      → a share of an estimate, "final"
     facts.js, the `payout_ask` half of `filed` out      → a day Uber has nothing for, waited for
     estimate.js, waitsOf() keeping the first man's words → "2 crossings" said of a man with 3 */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { uberReads } from './uber_reads.mjs';
import { mountAll } from './mount.mjs';
import { makeNetSplit } from '../api/net_split.js';
import { clearIdentityLinkCache } from '../api/identity_links.js';
import { W, F, planOver, backOf, plugsIn } from '../src/pay/facts.js';
import { workMonth, waitsOf } from '../src/pay/estimate.js';
import { workOut } from '../src/pay/engine.js';
import { matchTolls } from '../src/toll_match.js';

process.env.PAY_BY_DRIVER = 'practice';
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
let pg; let q; let n = 0;
const fresh = async () => { pg = new PGlite(); await applySchema(pg); await uberReads((t, p) => pg.query(t, p)); q = (t, p) => pg.query(t, p).then((r) => r.rows); clearIdentityLinkCache(); };
const plus = (d, k) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 864e5).toISOString().slice(0, 10);

/* ── the rows, as the collectors write them ───────────────────────────── */
const person = async (id, category = 'company', sub = 'commissioned', { from = '2026-01-01', since = null, make = 'Tesla', wallet = true } = {}) => {
  await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [id, `Test Driver ${id}`]);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', $1, $2, 'human')`, [`U-${id}`, id]);
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model) VALUES ($1, 'ecosine', $2, 'Model')`, [`T${1000 + id}`, make]);
  if (wallet) await q(`INSERT INTO charging_link (yc_user_id, person_id, tier) VALUES ($1, $2, 'confirmed')`, [`w${id}`, id]);
  if (category) await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, new_since, set_by) VALUES ($1, $2, $3, $4, $5, 't')`, [id, category, sub, from, since]);
};
const trip = (id, at, price, { fee = 0, acct = `U-${id}`, fleet = 'ecosine' } = {}) => q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw)
    VALUES ('uber', $7, $1, $2, 'Test Driver', $3, $4::timestamptz, $4::timestamptz + interval '30 minutes', 'completed', $5, 'card', 'AED', 10, $6)`, [`t${++n}`, acct, `T${1000 + id}`, `${at}+04`, price, JSON.stringify(fee == null ? {} : { uber_payments: { service_fee: -fee } }), fleet]);
const statement = (id, day, tips, refund, fleet = 'ecosine') => q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) VALUES ('uber', $5, 'Made up ' || $1, $1, $2, $3, $4, 'statement')`, [`U-${id}`, day, tips, refund, fleet]);
/* Uber's own statement of the fleet, every day; by[day] = [tips, VAT, toll refunds]. */
const fleetDays = async (a, b, by = {}, fleet = 'ecosine') => { for (let d = a; d <= b; d = plus(d, 1)) await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber', $5, $1, 'statement', 0, 0, 0, 0, $2, $3, $4)`, [d, ...(by[d] || [0, 0, 0]), fleet]); };
const charge = (id, at, kwh, cost = kwh) => q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_incl_vat) VALUES ($1, $2, $3, $4, $5)`, [`s${++n}`, `w${id}`, `${at}+04`, kwh, cost]);
const salikFile = async (a, b, fleet = 'ecosine') => (await q(`INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, loaded_by)
    VALUES ('salik', $4, 'A1', $1, $2, 'made-up.csv', $3, 'x', '{}', 0, 0, 0, 0, 0, 'ok', 't') RETURNING id`, [a, b, `sha${++n}`, fleet]))[0].id;
const crossing = (file, id, at, amount) => q(`INSERT INTO toll_crossing (import_id, fleet_id, account, line_no, crossed_at, crossed_day, gate, plate, amount) VALUES ($1, 'ecosine', 'A1', $2, $3::timestamptz, $4, 'Gate', $5, $6)`, [file, ++n, `${at}+04`, at.slice(0, 10), `T${1000 + id}`, amount]);
const line = (id, type, amount, on) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by)
    SELECT $1::bigint, 'x', 'test', $2::date, t.code, t.direction, t.book, $4::numeric * t.direction, 'made up for the test', 'none', 'tester' FROM ledger_type t WHERE t.code = $3 RETURNING id::int AS id`, [id, on, type, amount]).then((r) => r[0].id);
const aCase = async (id, day, agreed, { choose = false } = {}) => (await q(`INSERT INTO unbooked_case (plate, fleet_id, started_at, ended_at, evidence, grade, person_id, person_name, person_how, status, agreed_aed, choose_one, decided_by, decided_at)
    VALUES ($1, 'ecosine', $2::timestamptz, $2::timestamptz + interval '20 minutes', '{}', 'strong', $3, 'x', 'person', 'confirmed', $4, $5, 'haseeb', now()) RETURNING id::int AS id`, [`T${1000 + id}`, `${day}T0${++n % 9}:3${n % 10}:00+04`, id, agreed, choose]))[0].id;
const received = (c, amount, on, reverses = null) => q(`INSERT INTO unbooked_money (case_id, kind, amount, way, received_on, by_whom, reverses_id) VALUES ($1, 'received', $2, 'cash', $3, 't', $4) RETURNING id::int AS id`, [c, amount, on, reverses]).then((r) => r[0].id);
const month = async (m, today) => { const w = await workMonth({ q, netSplit: makeNetSplit({ q, F, W }), month: m, today }); return new Map(w.rows.map(({ f, r }) => [f.person_id, { ...r, f }])); };
const D = (f) => (f == null ? null : (f / 100).toFixed(2));
const label = (r, k) => r.lines.find((l) => l.key === k);

console.log('\n1. January 2027, one driver at a time');
await fresh();
const JAN = '2027-01-01'; const FEB3 = '2027-02-03'; const T5 = '2027-01-05T10:00:00';
{
  /* 1 to 6. One fare, Uber's service fee of 1,000.00 and 5% VAT on it, 50.00.
     100 kWh at 1.26 is 126.00. Tips of 11.11 and a refund of 4.00 beside it. */
  const EDGE = [[8176.00, '7000.00', 20, '1400.00', '1411.11'], [8176.01, '7000.01', 25, '1750.00', '1761.11'], [13675.99, '12499.99', 25, '3125.00', '3136.11'],
    [13676.00, '12500.00', 30, '3750.00', '3761.11'], [16175.99, '14999.99', 30, '4500.00', '4511.11'], [16176.00, '15000.00', 35, '5250.00', '5261.11']];
  for (const [i, [price]] of EDGE.entries()) { const id = i + 1; await person(id); await trip(id, T5, price, { fee: 1000 }); await charge(id, '2027-01-05T22:00:00', 100); await statement(id, '2027-01-05', 11.11, 4); }
  /* 7. 5,000.00 less 1,000.00 and 50.00 is 3,950.00. Refunded 100.00, spent 40.00. */
  await person(7); await trip(7, T5, 5000, { fee: 1000 }); await statement(7, '2027-01-05', 0, 100);
  /* 8. The same fares; a fine of 300.00 that was corrected, and 100.00 of damage that stands. */
  await person(8); await trip(8, T5, 5000, { fee: 1000 }); const wrong = await line(8, 'traffic_fine', 300, '2027-01-07'); await line(8, 'damage', 100, '2027-01-08');
  await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by, reverses_id) VALUES (8, 'x', 'test', '2027-01-07', 'correction_deduction_down', -1, 'deduction', -300, 'not his', 'none', 't', $1)`, [wrong]);
  /* 9. Two accounts of one man, 6,000.00 on each. */
  await person(9); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', 'U-9b', 9, 'human')`); await trip(9, T5, 6000); await trip(9, '2027-01-06T10:00:00', 6000, { acct: 'U-9b' });
  /* 10. New from the 12th: 20 of 31 days. 11. A hotel driver, whole month. 12. An investor. 13. A hotel driver from the 20th: 12 of 31 days. */
  await person(10, 'company', 'new', { from: '2027-01-12', since: '2027-01-12' }); await trip(10, '2027-01-15T10:00:00', 5000);
  await person(11, 'company', 'fixed_salary'); await person(12, 'investor', null); await trip(12, T5, 9000);
  await person(13, 'company', 'fixed_salary', { from: '2027-01-20' }); await trip(13, '2027-01-22T10:00:00', 700);
  for (const id of [11, 13]) await q(`INSERT INTO pay_person_term (person_id, kind, amount, from_month, note, entered_by, approved_by, approved_at) VALUES ($1, 'basic_salary', 3500, $2, 'contract', 'a', 'b', now())`, [id, JAN]);
  /* 14. 6,900.00 of bookings and 200.00 received for an unauthorized trip. 500.00
     of another trip a booking also claims waits, and 80.00 was undone. */
  await person(14); await trip(14, T5, 6900); await received(await aCase(14, '2027-01-08', 200), 200, '2027-01-09'); await received(await aCase(14, '2027-01-10', 500, { choose: true }), 500, '2027-01-11');
  const c = await aCase(14, '2027-01-12', 80); await received(c, -80, '2027-01-13', await received(c, 80, '2027-01-13'));
  /* 15. Midnight in Dubai at both ends of the month, for fares and for charges. */
  await person(15); for (const [at, price] of [['2026-12-31T23:59:00', 999], ['2027-01-01T00:00:00', 3000], ['2027-01-31T23:59:00', 2000], ['2027-02-01T00:00:00', 999]]) await trip(15, at, price);
  await charge(15, '2026-12-31T23:59:00', 50); await charge(15, '2027-01-01T00:01:00', 10); await charge(15, '2027-02-01T00:00:00', 50);
  /* 16 and 17. Both brought in 5,000.00; all the charging was on 17's wallet. */
  await person(16); await person(17); await trip(16, T5, 5000); await trip(17, T5, 5000); await charge(17, '2027-01-05T22:00:00', 100);
  /* 18. The other fleet, whose statement of the 20th Uber has not sent: 50.00 of
     tips and 50.00 of tax are not known. 19. Priced, and no commission filed. */
  await person(18); for (const d of ['2027-01-05', '2027-01-20']) { await trip(18, `${d}T10:00:00`, 5000, { fee: 1000, fleet: 'egari' }); await statement(18, d, 50, 0, 'egari'); }
  await fleetDays(JAN, '2027-01-19', { '2027-01-05': [50, -50, 0] }, 'egari'); await fleetDays('2027-01-21', '2027-01-31', {}, 'egari'); await salikFile(JAN, '2027-01-31', 'egari');
  await person(19); await trip(19, T5, 5000, { fee: null });
  await fleetDays(JAN, '2027-01-31', { '2027-01-05': [66.66, -400, 124] });
  const file = await salikFile(JAN, '2027-01-31'); await crossing(file, 7, '2027-01-05T10:10:00', 40); await matchTolls(q, {});

  const J = await month(JAN, FEB3);
  for (const [i, [, base, pct, share, pay]] of EDGE.entries()) { const r = J.get(i + 1); check(`base ${base}: ${pct}% is ${share}, and ${pay} with his tips`, D(r.base) === base && r.pct === pct && D(r.share) === share && D(r.pay) === pay && D(r.tips) === '11.11' && !r.waits.length, [D(r.base), r.pct, D(r.share), D(r.pay), r.waits]); }
  const seven = J.get(7); check('a refund of 100.00 against tolls of 40.00: 790.00 in full, nothing charged, 60.00 kept over', D(seven.base) === '3950.00' && D(seven.transfer) === '790.00' && seven.tolls.charged === 0 && D(seven.tolls.carry_out) === '60.00', seven);
  const eight = J.get(8); check('a fine that was corrected takes nothing; the damage takes its 100.00', D(eight.transfer) === '690.00' && eight.take_off.deductions.length === 1 && eight.given_back === 0, eight.take_off);
  const nine = J.get(9); check('two accounts of one man are one base: 25% of 12,000.00 is 3,000.00, not twice 1,200.00', D(nine.base) === '12000.00' && D(nine.pay) === '3000.00', [D(nine.base), D(nine.pay)]);
  const ten = J.get(10); check('he joined on the 12th: his pay waits for the owner\u2019s answer', ten.waits.map((w) => w.code).join() === 'part_month' && /20 of 31 days/.test(ten.waits[0].text), ten.waits);
  const el = J.get(11); check('a hotel driver: his basic salary, no share and no tolls', D(el.transfer) === '3500.00' && el.share === null && el.tolls === null && !el.waits.length && label(el, 'salary').state === 'final', el);
  const inv = J.get(12); check('an investor is not paid', inv.pay === null && inv.transfer === null && /not paid by the company/.test(inv.not_paid), inv);
  const th = J.get(13); check('a hotel driver from the 20th is not handed the salary of a whole month', th.waits.map((w) => w.code).join() === 'part_month' && /12 of 31 days/.test(th.waits[0].text) && label(th, 'salary').state !== 'final', [th.waits, label(th, 'salary')]);
  const re = J.get(14); check('200.00 for an unauthorized trip is in his base once; what is held and what was undone are not', D(re.base) === '7100.00' && D(re.pay) === '1775.00' && D(label(re, 'recovered').amount) === '200.00', [D(re.base), D(re.pay), label(re, 'recovered')]);
  const mid = J.get(15); check('the month begins and ends at midnight in Dubai: 5,000.00 less 10 kWh', D(mid.base) === '4987.40' && D(mid.pay) === '997.48', [D(mid.base), D(mid.pay)]);
  check('a charge is of the man whose wallet paid it: 1,000.00 and 974.80', D(J.get(16).pay) === '1000.00' && D(J.get(17).pay) === '974.80', [D(J.get(16).pay), D(J.get(17).pay)]);

  const late = J.get(18); check('a day Uber has not sent: he waits, and nothing of the sum is called final', late.waits.map((w) => w.code).join() === 'not_filed' && /1 day he drove/.test(late.waits[0].text) && ['net_revenue', 'tips', 'share'].every((k) => label(late, k).state === 'estimate') && D(late.pay) === '2037.50', [late.waits, D(late.pay)]);
  await fleetDays('2027-01-20', '2027-01-20', { '2027-01-20': [50, -50, 0] }, 'egari'); const came = (await month(JAN, FEB3)).get(18);
  check('it came: 10,000.00 less 2,100.00 is 7,900.00; 25% and his 100.00 of tips are 2,075.00', D(came.base) === '7900.00' && D(came.pay) === '2075.00' && !came.waits.length && label(came, 'share').state === 'final', [D(came.base), D(came.pay), came.waits]);
  await q(`DELETE FROM platform_account_day WHERE fleet_id = 'egari' AND day = '2027-01-20'`); await q(`INSERT INTO payout_ask (platform, fleet_id, day, outcome) VALUES ('uber', 'egari', '2027-01-20', 'empty')`);
  check('a day Uber answered with nothing is not waited for', !(await month(JAN, FEB3)).get(18).waits.length); await fleetDays('2027-01-20', '2027-01-20', { '2027-01-20': [50, -50, 0] }, 'egari');
  const fee = J.get(19); check('a fare with no commission filed: he waits, his base is too high', fee.waits.map((w) => w.code).join() === 'no_fee' && label(fee, 'share').state === 'estimate', fee.waits);

  /* The owner decides about part months, and about February. */
  const [seed] = await q('SELECT rules FROM pay_rule_version ORDER BY id LIMIT 1');
  const version = (from, rules) => q(`INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, approved_by, approved_at) VALUES ($1, $2, 'made up', 'one', 'two', now())`, [from, JSON.stringify({ ...seed.rules, ...rules })]);
  const before = JSON.stringify([...await month(JAN, FEB3)].map(([id, r]) => [id, r.pay, r.base, r.transfer]));
  await version('2027-02-01', { charging_per_kwh: 9, company: { kind: 'share_by_band', applies_to: 'whole', bands: [{ pct: 50 }] } });
  const again = await month(JAN, FEB3); check('a rule changed from February moves nothing of January, to the fils', JSON.stringify([...again].map(([id, r]) => [id, r.pay, r.base, r.transfer])) === before);
  /* February so far: one fare of 999.00 and 50 kWh at 9.00. Half of 549.00. */
  const f15 = (await month('2027-02-01', FEB3)).get(15); check('and February goes by the new one', D(f15.base) === '549.00' && D(f15.pay) === '274.50', [D(f15.base), D(f15.pay)]);
  await version(JAN, { part_month: 'calendar_days' }); const P = await month(JAN, FEB3);
  /* 7,000.00 x 20/31 is 4,516.13, so 5,000.00 is on 25%. 3,500.00 x 12/31 is 1,354.84. */
  check('once it is decided: 1,250.00 for 20 of 31 days, and 1,354.84 of a basic salary for 12', D(P.get(10).pay) === '1250.00' && D(P.get(13).pay) === '1354.84' && !P.get(10).waits.length && !P.get(13).waits.length && P.get(11).pay === 350000, [P.get(10).pay, P.get(13).pay, P.get(13).waits]);
}

console.log('\n2. the small rules on their own');
{
  const c = (category, subcategory, effective_from, more = {}) => ({ category, subcategory, effective_from, set_order: 1, ...more });
  const [a, b] = ['2027-03-01', '2027-03-31'];
  check('he came back on the 15th after he had left', planOver([c('company', 'commissioned', '2026-01-01'), c('cancelled', null, '2026-12-05', { last_working_day: '2026-12-04' }), c('company', 'commissioned', '2027-03-15')], a, b).joined === '2027-03-15');
  check('New from the 5th and Commissioned from the 25th: with us from the 5th', planOver([c('company', 'new', '2027-03-05', { new_since: '2027-03-05' }), c('company', 'commissioned', '2027-03-25')], a, b).joined === '2027-03-05');
  check('a category typed late for a man who already drove is not a joiner', planOver([c('company', 'fixed_salary', '2027-03-10')], a, b, { drove: true }).joined === null && planOver([c('company', 'fixed_salary', '2027-03-10')], a, b, { drove: false }).joined === '2027-03-10');
  const L = (id, type, amount) => ({ id, type, amount }); const T = (id, amount, of, trip = false) => ({ id, amount, of, trip });
  check('a fine taken and corrected: all of it back, once', backOf([], [T('1', 300, 0)]).back === 300 && backOf([L('8', 'deduction_given_back', 300), L('9', 'given_back_in_pay', -300)], [T('1', 300, 0)]).back === 0);
  check('a fine taken and then waived', backOf([L('1', 'traffic_fine', 300), L('2', 'deduction_waived', -300)], [T('1', 300, 300)]).back === 300);
  check('waived before anything was taken: nothing to give back, and 300 still to forgive', ((x) => x.back === 0 && x.waived === 300)(backOf([L('1', 'traffic_fine', 300), L('2', 'deduction_waived', -300)], [])));
  check('a waiver already given back forgives nothing new', backOf([L('1', 'traffic_fine', 300), L('2', 'deduction_waived', -300), L('3', 'damage', 200), L('8', 'deduction_given_back', 300), L('9', 'given_back_in_pay', -300)], [T('1', 300, 300)]).waived === 0);
  check('a line that stands and was taken gives nothing back, whatever month it is of', backOf([], [T('1', 300, 300)]).back === 0);
  check('a trip from his pay that was undone comes back in its own book', ((x) => x.back === 120 && x.trips === 120)(backOf([], [T('5', 120, 0, true)])));
  const w = (text) => ({ waits: [{ code: 'doubtful_tolls', text, whose: 'Finance' }] });
  check('a reason counted for two men is true of both', /^Some crossings/.test(waitsOf([w('2 crossings may be his'), w('3 crossings may be his')])[0].text) && waitsOf([w('2 crossings may be his')])[0].text === '2 crossings may be his');
  check('a petrol or hybrid car is never plugged in; an unknown one is taken as electric', !plugsIn('Lexus') && !plugsIn(' TOYOTA') && plugsIn('BYD') && plugsIn(null));
  const [seed] = await q('SELECT rules FROM pay_rule_version ORDER BY id LIMIT 1');
  const f = { plan: 'company', over: true, net: { net: 500000, tips: 0, tolls: 0 }, trips: 1, days_worked: 1, kwh: 100, charging_cost: 14000, charging_known: true, recovered: { amount: 0 }, tolls: { known: true, cost: 0, refund: 900 }, wallet: { fleet_wallet: false, start: 0, end: 0 } };
  const top = workOut({ rules: { ...seed.rules, extra_charging: 'when_topped_up' }, facts: f, month: '2027-03-01' });
  check('charging taken at what the wallet paid does not say a rate that was not used', D(top.base) === '4860.00' && /what PowerDrive took/.test(label(top, 'charging').note) && !/1\.26/.test(label(top, 'charging').note), label(top, 'charging'));
  check('and in a trial month nothing is said to be kept for the next', /nothing is kept/.test(label(workOut({ rules: seed.rules, facts: f, month: '2026-12-01' }), 'tolls').note) && /kept for next month/.test(label(top, 'tolls').note));
}

console.log('\n3. three months of pay runs, through the real addresses');
await fresh();
const m = await mountAll(pg, {});
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const post = async (path, body, by = 'ahsan') => { const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const save = (path, body, by) => post(path, { ...body, dry_run: false }, by);
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); const first = (d) => `${d.slice(0, 7)}-01`;
const NOW = first(today); const M = first(plus(NOW, -1)); const M2 = first(plus(M, -1)); const M3 = first(plus(M2, -1)); const END = plus(NOW, -1); const on = (mm, d) => plus(mm, d - 1);
const people = async (mm) => new Map((await get(`/api/pay/run?month=${mm}`)).runs.at(-1).people.map((p) => [p.person_id, p]));
const books = async (id) => Object.fromEntries((await q(`SELECT book, sum(amount)::float AS a FROM driver_ledger WHERE person_id = $1 GROUP BY 1`, [id])).map((r) => [r.book, r.a + 0]));
const lines = (id) => q(`SELECT type_code AS t, amount::float AS a FROM driver_ledger WHERE person_id = $1 AND source_ref LIKE 'pay_run:%' ORDER BY id`, [id]);
{
  const [seed] = await q('SELECT rules FROM pay_rule_version ORDER BY id LIMIT 1');
  /* December 2026 has the operator's own rules, a trial: among these months it needs a version of its own over them. */
  const version = async (paid) => { for (const from of [M3, ...(M3 < '2026-12-01' && M >= '2026-12-01' ? ['2026-12-01'] : [])]) await q(`INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, approved_by, approved_at) VALUES ($1, $2, 'made up', 'one', 'two', now())`, [from, JSON.stringify({ ...seed.rules, first_paid_month: paid })]); };
  await version(NOW);
  for (const id of [1, 2, 3, 4, 5]) await person(id);
  await person(6, 'company', 'commissioned', { make: 'Lexus', wallet: false }); await person(7, 'company', 'commissioned', { wallet: false }); await person(8); await person(9);
  await trip(1, `${on(M2, 5)}T10:00:00`, 10); await charge(1, `${on(M2, 5)}T22:00:00`, 100); await trip(1, `${on(M, 5)}T10:00:00`, 6000);
  await trip(2, `${on(M2, 5)}T10:00:00`, 6000); await trip(2, `${on(M, 5)}T10:00:00`, 6000);
  await trip(3, `${on(M3, 5)}T10:00:00`, 6000); await statement(3, on(M3, 5), 0, 50); await trip(3, `${on(M, 5)}T10:00:00`, 6000);
  await trip(4, `${on(M2, 5)}T10:00:00`, 6000); await trip(4, `${on(M, 5)}T10:00:00`, 6000);
  for (let i = 1; i <= 12; i += 1) for (const id of [6, 7]) await trip(id, `${on(M, i)}T12:00:00`, 500);
  for (const id of [8, 9]) await trip(id, `${on(M, 6)}T10:00:00`, 6000);
  await fleetDays(M3, END, { [on(M3, 5)]: [0, 0, 50] });
  const file = await salikFile(M3, END); await crossing(file, 1, `${on(M2, 5)}T10:10:00`, 8); await crossing(file, 3, `${on(M3, 5)}T10:10:00`, 10); await crossing(file, 3, `${on(M, 5)}T10:10:00`, 60); await matchTolls(q, {});
  const fine = await line(2, 'traffic_fine', 300, on(M2, 9));

  const t = await save('/api/pay/run/prepare', { month: M3 }); check('a trial month is worked out, and says that it is a trial', t.status === 200 && /is a trial month/.test(t.body.sentence) && t.body.ready === 1, t);
  const no = await save('/api/pay/run/approve', { id: t.body.id }, 'haseeb'); check('and nobody can approve it', no.status === 409 && /trial month/.test(no.body.detail) && !(await lines(3)).length && /trial month/.test((await get(`/api/pay/run?month=${M3}`)).trial), no);
  await version('2026-01-01'); check('drivers with no trip and nothing to be paid are not in a run, and are counted', t.body.idle === 8 && /have no trip and nothing to be paid/.test(t.body.sentence), t.body);
  await save('/api/pay/run/drop', { id: t.body.id, why: 'The trial is over' }); const a3 = await save('/api/pay/run/prepare', { month: M3 });
  await q(`UPDATE driver_statement_day SET salik = 45 WHERE driver_ext_id = 'U-3'`); await q(`UPDATE platform_account_day SET refunds_expenses = 45 WHERE refunds_expenses = 50`);
  check('a refund that moved while nothing was charged is a run nobody checked', /changed since/.test((await save('/api/pay/run/approve', { id: a3.body.id }, 'haseeb')).body.detail));
  await q(`UPDATE driver_statement_day SET salik = 50 WHERE driver_ext_id = 'U-3'`); await q(`UPDATE platform_account_day SET refunds_expenses = 50 WHERE refunds_expenses = 45`);
  check('the first month is paid', (await save('/api/pay/run/approve', { id: a3.body.id }, 'haseeb')).status === 200);
}
{
  /* The second month. 1: 10.00 less 126.00 of charging is 116.00 below nothing,
     and he owes 8.00 of tolls. 2: 1,200.00 less a fine of 300.00. 3: at home.
     4: 6,000.00 and an unauthorized trip of 120.00 that comes from his pay. */
  const c = await aCase(4, on(M2, 7), 120); const got = await save('/api/unbooked/money', { case_id: c, amount: 120, way: 'from_pay', he_agreed: true, received_on: on(M2, 8), day: on(M2, 8) }); check('a trip he pays from his pay is recorded', got.status === 200, got);
  const p = await save('/api/pay/run/prepare', { month: M2 }); let P = await people(M2);
  check('no pay and 8.00 of tolls: a limit stops him, and the others are ready', P.get(1).state === 'stopped' && P.get(1).pay === 0 && P.get(1).base === -116 && P.get(2).transfer === 900 && !P.has(3), [...P.values()].map((x) => [x.person_id, x.state, x.pay, x.transfer]));
  check('20% of 6,120.00 is 1,224.00, and the 120.00 comes off: 1,104.00', P.get(4).pay === 1224 && P.get(4).deductions === 120 && P.get(4).transfer === 1104, P.get(4));
  await save('/api/pay/run/decide', { id: P.get(1).id, take: 0, why: 'He earned nothing' }); const ok = await save('/api/pay/run/approve', { id: p.body.id }, 'haseeb');
  check('a month of no pay stops nobody\u2019s', ok.status === 200 && ok.body.drivers === 3 && ok.body.pay === 2424 && ok.body.transfer === 2004, ok);
  check('it is a line of nothing, and his tolls stay owed', JSON.stringify(await lines(1)) === JSON.stringify([{ t: 'salary', a: 0 }, { t: 'salik', a: 8 }]) && (await books(1)).deduction === 8, await lines(1));
  check('and he is not asked for again', !(await save('/api/pay/run/prepare', { month: M2 })).body.id);
  check('what came from his pay for the trip is kept, and is no deduction he owes', JSON.stringify(await lines(4)) === JSON.stringify([{ t: 'salary', a: -1224 }, { t: 'kept_from_pay', a: 120 }]) && (await books(4)).pay === -1104 && !(await books(4)).deduction, [await lines(4), await books(4)]);
  const again = await month(M2, today); check('worked out again after it was paid, his month is what was paid', D(again.get(2).transfer) === '900.00' && D(again.get(4).transfer) === '1104.00' && D(again.get(1).tolls.charged) === '8.00', [D(again.get(2).transfer), D(again.get(4).transfer)]);
  await save('/api/pay/run/paid', { run_id: p.body.id, all: true, paid_on: today, ref: 'B1' }); check('everybody is level once he is paid', (await books(2)).pay === 0 && (await books(4)).pay === 0);

  /* The fine was not his, and the trip had been booked after all. */
  const [f] = await q(`SELECT id::int AS id FROM driver_ledger WHERE type_code = 'traffic_fine'`); const fix = await save('/api/ledger/entry', { reverses_id: f.id, entered_by: 'ahsan', note: 'Not his fine', amount: 300 });
  check('who corrects it is told that a run took it and the next one gives it back', fix.status === 200 && /already took AED 300\.00 of it/.test(fix.body.sentence), fix.body);
  const [mo] = await q(`SELECT id::int AS id FROM unbooked_money WHERE case_id = $1`, [c]); const un = await save('/api/unbooked/money/undo', { money_id: mo.id, note: 'He was booked' }); check('the trip\u2019s money is undone', un.status === 200, un);
}
{
  /* Two records a person ruled to be one man, 6,000.00 on each. */
  await q(`INSERT INTO driver_identity_link (alias_ext_id, alias_platform, alias_name, canonical_ext_id, canonical_platform, canonical_name, canonical_key, basis, evidence, confirmed_at, confirmed_by)
      VALUES ('U-9', 'uber', 'Test Driver 9', 'U-8', 'uber', 'Test Driver 8', 'test driver 8', 'name', 'made up', now(), 't')`); clearIdentityLinkCache();
  const p = await save('/api/pay/run/prepare', { month: M }); const P = await people(M); const why = (id) => P.get(id).waits.map((w) => w.code).join();
  check('the fine is given back: 1,200.00 of pay and 300.00', P.get(2).pay === 1200 && P.get(2).given_back === 300 && P.get(2).transfer === 1500, P.get(2));
  check('and the 120.00 of the trip', P.get(4).pay === 1200 && P.get(4).given_back === 120 && P.get(4).transfer === 1320, P.get(4));
  check('a refund of 40.00 kept over a month at home: 60.00 of tolls cost him 20.00', P.get(3).tolls === 20 && P.get(3).transfer === 1180, P.get(3));
  check('the tolls of the month with no pay come off this one, once', P.get(1).deductions === 8 && P.get(1).transfer === 1192, P.get(1));
  check('12 days in a petrol car need no wallet; 12 in an electric one do', why(6) === '' && P.get(6).state === 'ready' && why(7) === 'no_wallet' && /12 days in an electric car/.test(P.get(7).waits[0].text), [P.get(6).waits, P.get(7).waits]);
  check('two records of one man wait: each half would be on a step of its own', why(8) === 'two_records' && why(9) === 'two_records' && !/Test Driver/.test(P.get(8).waits[0].text), [P.get(8).waits, P.get(9).waits]);
  const ok = await save('/api/pay/run/approve', { id: p.body.id }, 'haseeb'); const two = await lines(2);
  check('what was given back is on both sides of his account, and is not driver pay', ok.status === 200 && JSON.stringify(two.slice(-3)) === JSON.stringify([{ t: 'salary', a: -1200 }, { t: 'deduction_given_back', a: 300 }, { t: 'given_back_in_pay', a: -300 }]) && (await books(2)).deduction === 0 && (await books(2)).pay === -1500, [ok, two, await books(2)]);
  check('the trip\u2019s is on his pay alone', (await books(4)).pay === -1320 && !(await books(4)).deduction, await books(4));
  const acc = (await get('/api/ledger/advance-book')).rows?.find((r) => r.person_id === 2); check('Advances and deductions: nothing owed either way', !acc || acc.net_owed === 0, acc);
  const st = await get(`/api/finance/income-statement?from=${M}&to=${END}`); check('the Income Statement\u2019s Driver pay is the pay, without what was given back', st.cost_of_revenue.lines.find((l) => l.key === 'driver_pay').value === -(1200 * 5), st.cost_of_revenue.lines.find((l) => l.key === 'driver_pay'));
  const later = (await month(NOW, today)); check('and it is given back once', !later.get(2)?.given_back && !later.get(4)?.given_back, [later.get(2)?.given_back, later.get(4)?.given_back]);
  const u = await save('/api/pay/run/undo', { id: P.get(2).id, why: 'Try again' }, 'haseeb'); check('undone as a whole, the company owes him the fine again', u.status === 200 && (await books(2)).deduction === -300 && (await books(2)).pay === 0, [u, await books(2)]);
  const one = (await people(M2)).get(1); const z = await save('/api/pay/run/undo', { id: one.id, why: 'Wrong' }, 'haseeb'); check('a line of nothing is undone only after the later month', z.status === 409, z);
  const l1 = (await people(M)).get(1); await save('/api/pay/run/undo', { id: l1.id, why: 'Wrong' }, 'haseeb'); check('and then it can be', (await save('/api/pay/run/undo', { id: one.id, why: 'Wrong' }, 'haseeb')).status === 200 && (await books(1)).deduction === 0, await books(1));
}
console.log(`\n${fail ? '✗' : '✓'} pay_by_hand: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
