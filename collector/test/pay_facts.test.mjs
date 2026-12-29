/* EVERY DRIVER'S BASE IS A PART OF THE FLEET'S NET REVENUE, AND THE TOLLS ADD UP.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.12; src/pay/facts.js, estimate.js;
   src/toll_match.js; api/salik_sql.js. On real Postgres rules (PGlite), with
   made-up people on Uber, Bolt, Yango and a hotel.

   The one property pay rests on: the drivers' Net Revenue, tips and toll
   refunds and the money placed on nobody are the fleet's own figure, to the
   fils, and each driver's base is that figure less his own tips and refunds.

   REVERSIONS (each run 2026-12-25, failed as named, then put back):
     facts.js, `x.net += netOf(a)` made `+= a.gross`            → added up: the bases
     facts.js, the `waived` line out                            → a waived charge
     facts.js, planOver() without the cancelled branch          → a man who left
     toll_match.js, step 2 at a wide gap made 'suggested'       → two bookings days apart
     toll_match.js, normPlate out of matchTolls                 → a plate written another way
     salik_sql.js, `w.no_refund` made false in HIS              → a hotel job's toll
   A deduction taken twice is proved in test/pay_run.test.mjs. */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { applySchema } from './schema.mjs';
import { uberReads } from './uber_reads.mjs';
import { YANGO_FEE_GROUPS } from '../src/driver_tiers.js';
import { makeNetSplit } from '../api/net_split.js';
import { readFacts, planOver, W, F, limitsOn } from '../src/pay/facts.js';
import { workMonth, writeEstimate, payPass, payBacktest, whatIf, companyOf } from '../src/pay/estimate.js';
import { workOut } from '../src/pay/engine.js';
import { whoHad, matchTolls, whoHadCar } from '../src/toll_match.js';
import { tollsByPerson, tollGroups } from '../api/salik_sql.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite();
await applySchema(pg);
await applySchema(pg); // every boot replays the migrations
await uberReads((t, p) => pg.query(t, p));
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const refused = async (sql, p) => q(sql, p).then(() => null, (e) => e.message);

console.log('\n1. what the tables hold and refuse');
{
  const v = await q('SELECT id, effective_month::text AS m, approved_by, rules FROM pay_rule_version');
  check('one approved version, from December, once after two boots', v.length === 1 && v[0].m === '2026-12-01' && !!v[0].approved_by, v);
  check('a version is not edited and not deleted', /never edited/.test(await refused(`UPDATE pay_rule_version SET rules = '{}'`)) && /never deleted/.test(await refused(`DELETE FROM pay_rule_version`)), [await refused(`UPDATE pay_rule_version SET rules = '{}'`), await refused(`DELETE FROM pay_rule_version`)]);
  check('nobody approves his own version', !!(await refused(`INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, approved_by) VALUES ('2027-05-01','{}','x','One','one')`)));
  check('the two limits of the law, marked as not checked by a lawyer', ((l) => l.all_deductions === 50 && l.damage_days === 5 && l.rows.every((r) => /Not checked by a lawyer/.test(r.source)))(await limitsOn(q, '2026-12-31')));
  const server = readFileSync(new URL('../api/server.js', import.meta.url), 'utf8');
  const body = (s) => s.match(/const W = \(alias = ''\) => \{[\s\S]*?\n\};/)[0].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
  check('the collector reads the same window as the server, letter for letter', body(server) === body(readFileSync(new URL('../src/pay/facts.js', import.meta.url), 'utf8').replace('export const W', 'const W')));
}

/* ── a made-up fleet ─────────────────────────────────────────────────── */
const M = '2026-12-01'; const AFTER = '2027-01-03';
await q(`INSERT INTO driver (id, full_name) VALUES (1,'Test Driver One'),(2,'Test Driver Two'),(3,'Test Driver Three'),(4,'Test Driver Four'),(5,'Test Driver Five')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'),('bolt','B-1',1,'human'),('uber','U-2',2,'human'),('yango','Y-2',2,'human'),('hotel','H-3',3,'human'),('uber','U-4',4,'human'),('uber','U-5',5,'human')`);
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, new_since, last_working_day, set_by) VALUES
  (1,'company','commissioned','2026-01-01',NULL,NULL,'t'),(2,'company','new','2026-01-01','2026-01-01',NULL,'t'),(3,'company','fixed_salary','2026-01-01',NULL,NULL,'t'),(4,'investor',NULL,'2026-01-01',NULL,NULL,'t')`);
let n = 0;
const trip = (pf, fleet, acct, plate, at, price, { fee = null, mins = 20, status = 'completed' } = {}) => q(
  `INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw)
   VALUES ($1,$2,$3,$4,'Test Driver',$5,$6::timestamptz,$6::timestamptz + make_interval(mins => $9),$7,$8,'card','AED',10,$10)`,
  [pf, fleet, `t${++n}`, acct, plate, at, status, price, mins, JSON.stringify(fee == null ? {} : { uber_payments: { service_fee: fee } })]).then(() => `t${n}`);
for (let d = 1; d <= 24; d += 1) {
  const day = `2026-12-${String(d).padStart(2, '0')}`;
  await trip('uber', 'ecosine', 'U-1', 'T11111', `${day}T06:00:00Z`, 400.33, { fee: -100.08 });
  await trip('uber', 'ecosine', 'U-2', 'T22222', `${day}T06:00:00Z`, 300, { fee: -75 });
  await trip('uber', 'egari', 'U-4', 'T44444', `${day}T06:00:00Z`, 200, { fee: -50 });
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES
    ('uber','ecosine',$1,'statement',0,0,0,0,10.01,-2.07,31.5),('uber','egari',$1,'statement',0,0,0,0,0,0,0)`, [day]);
  await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) VALUES
    ('uber','ecosine','Test Driver One','U-1',$1,7.01,12,'statement'),('uber','ecosine','Test Driver Two','U-2',$1,3,8,'statement')`, [day]);
}
const b1 = await trip('bolt', 'egari', 'B-1', 'T44444', '2026-12-08T10:00:00Z', 40);
await q(`INSERT INTO bolt_fi_order (fleet_id, order_reference, created_at, status, ride_price, commission, net_earnings, disposition, trip_external_id, raw)
  VALUES ('egari','o1','2026-12-08T10:00:00Z','finished',40,10,28.73,'enriched',$1,'{"order_price":{"tip":2.5,"toll_fee":4}}')`, [b1]);
await q(`UPDATE trip SET raw = '{"fleet_integration":{"kind":"enriched"}}'::jsonb WHERE external_id = $1`, [b1]);
const y1 = await trip('yango', 'ecosine', 'Y-2', 'T22222', '2026-12-09T10:00:00Z', 60);
await q(`INSERT INTO ledger_entry (platform, external_id, fleet_id, driver_ext_id, event_at, category, amount, raw) VALUES
  ('yango','l1','ecosine','Y-2','2026-12-09T10:30:00Z','tip',5.55,$1),('yango','l4','ecosine','Y-2','2026-12-09T10:30:00Z','platform_fee',-12.6,$2),('yango','l3','ecosine','Y-2','2026-12-08T10:30:00Z','card_toll_road',4,'{}')`,
[JSON.stringify({ order_id: y1 }), JSON.stringify({ order_id: y1, group_id: YANGO_FEE_GROUPS[0] })]);
await trip('hotel', 'ecosine', 'H-3', 'T55555', '2026-12-08T13:00:00Z', 250, { mins: 60 });
await trip('hotel', 'ecosine', 'H-3', 'T55555', '2026-12-09T13:00:00Z', 250, { mins: 60 });
await trip('uber', 'ecosine', '', 'T66666', '2026-12-08T16:00:00Z', 20.05, { fee: -5.01 });
await q(`INSERT INTO charging_link (yc_user_id, person_id, tier) VALUES ('w1',1,'confirmed'),('w2',2,'auto')`);
for (let d = 1; d <= 24; d += 1) await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_incl_vat) VALUES ($1,'w1',$2,20,8),($3,'w9',$2,5,2)`, [`a${d}`, `2026-12-${String(d).padStart(2, '0')}T20:30:00Z`, `b${d}`]);
const netSplit = makeNetSplit({ q, F, W });
const one = (x, id) => x.people.find((p) => p.person_id === id);

console.log('\n2. the bases are parts of the fleet\u2019s one figure');
{
  const f = await readFacts({ q, netSplit, month: M, today: AFTER });
  const s = await netSplit([M, '2026-12-31', null, null]);
  check('every driver and the money on nobody is the fleet\u2019s figure, to the fils', f.company.net_revenue === s.fleet.fils && f.people.reduce((a, p) => a + p.net.net, 0) + f.company.unplaced.net === s.fleet.fils && s.fleet.fils > 0, [f.company, s.fleet.fils]);
  const sum = (k) => s.atoms.reduce((a, x) => a + x[k], 0); const un = s.atoms.filter((a) => !a.acct || !s.keyOf(a.acct, a.person_key)?.startsWith('p:'));
  check('and so are the tips and the toll refunds', ['tips', 'tolls'].every((k) => f.people.reduce((a, p) => a + p.net[k], 0) + un.reduce((a, x) => a + x[k], 0) === sum(k)));
  const bases = f.people.map((p) => ({ p, r: workOut({ rules: f.rules, facts: { ...p, plan: 'company' }, month: M }) }));
  check('each base is his part less his tips and refunds, less his charging', bases.every(({ p, r }) => r.base === p.net.net - p.net.tips - p.net.tolls + (p.recovered.amount || 0) - Math.round(p.kwh * 126)));
  const onlyFleet = s.drivers.not_placed.parts.filter((x) => !['no_driver', 'no_driver_line'].includes(x.line)).reduce((a, x) => a + x.fils, 0);
  const noDriver = un.reduce((a, x) => a + x.gross + x.fee + x.vat, 0);
  check('added up: the bases are the fleet\u2019s figure, with tips, toll refunds and what names no driver out by name',
    bases.reduce((a, { r, p }) => a + r.base + Math.round(p.kwh * 126), 0) === s.fleet.fils - sum('tips') - sum('tolls') - noDriver - onlyFleet && noDriver > 0 && onlyFleet > 0, [s.fleet.fils, noDriver, onlyFleet]);
  const p1 = one(f, 1);
  check('two accounts of one man are one month of his', p1.trips === 25 && p1.net.tips === 24 * 701 + 250 && p1.net.tolls === 24 * 1200 + 400, p1.net);
  check('his charges, by Dubai day, through the wallet matched to him', p1.kwh === 480 && p1.charging_known === true && f.company.charging_unmatched.sessions === 24, [p1.kwh, f.company.charging_unmatched]);
  check('a man with no wallet matched and ten days at work is said to have none', one(f, 2).charging_known === true && one(f, 4).charging_known === false && one(f, 4).should_charge === true);
  check('no statement: his tolls are not known, with the month named', p1.tolls.known === false && /December 2026/.test(p1.tolls.why), p1.tolls);
  check('nobody has recorded a recovered trip: absent, not nought', p1.recovered.amount === null);
  check('hotel jobs are told apart', one(f, 3).net.hotel === 50000 && one(f, 3).plan === 'hotel');
  check('a man with no trip and no category is not in the month', !one(f, 5));
}

console.log('\n3. categories over a month');
{
  const c = (category, subcategory, from, more = {}) => ({ category, subcategory, effective_from: from, new_since: null, last_working_day: null, set_order: 1, ...more });
  const [a, b] = ['2027-03-01', '2027-03-31'];
  check('cancelled in the month: the plan before it, up to his last day', JSON.stringify(((p) => [p.plan, p.left])(planOver([c('company', 'commissioned', '2027-01-01'), c('cancelled', null, '2027-03-20', { last_working_day: '2027-03-19' })], a, b))) === '["company","2027-03-19"]');
  check('cancelled before it: not on any plan', planOver([c('company', 'commissioned', '2027-01-01'), c('cancelled', null, '2027-02-20', { last_working_day: '2027-02-19' })], a, b).plan === 'gone');
  check('new to commissioned is the same plan', planOver([c('company', 'new', '2027-01-01'), c('company', 'commissioned', '2027-03-10', { set_order: 2 })], a, b).changed_on === null);
  check('company to investor inside the month is named with its day', planOver([c('company', 'new', '2027-01-01'), c('investor', null, '2027-03-10', { set_order: 2 })], a, b).changed_on === '2027-03-10');
  check('a man who joined on the 10th', planOver([c('company', 'new', '2027-03-10', { new_since: '2027-03-10' })], a, b).joined === '2027-03-10');
  check('a change set for later does not count yet', planOver([c('company', 'new', '2027-01-01'), c('investor', null, '2027-04-01', { set_order: 2 })], a, b).plan === 'company');
}

console.log('\n4. who had the car');
{
  const t = (hm, d = '08') => Date.parse(`2026-12-${d}T${hm}:00+04:00`);
  const bk = (who, a, b, more = {}) => ({ platform: 'uber', id: `${who}${a}`, person_id: who, name: `Test Driver ${who}`, from: a, to: b, done: true, ...more });
  const w = (at, bookings, held) => whoHad({ at, bookings, held });
  const r1 = w(t('09:00'), [bk(1, t('08:50'), t('09:20')), bk(2, t('10:00'), t('10:20'))]);
  check('a booking was running: he had it, sure', r1.step === 1 && r1.strength === 'strong' && r1.person_id === 1 && /08:50 to 09:20/.test(r1.how), r1.how);
  const r2 = w(t('09:00'), [bk(1, t('08:00'), t('08:20')), bk(1, t('09:40'), t('10:00'))]);
  check('the same driver before and after: sure', r2.step === 2 && r2.strength === 'strong' && r2.person_id === 1);
  const r2b = w(t('09:00'), [bk(1, t('08:00', '06'), t('08:20', '06')), bk(1, t('09:40'), t('10:00'))]);
  check('…and when they are days apart too (the operator, 2026-12-29)', r2b.step === 2 && r2b.strength === 'strong' && /more than a day apart/.test(r2b.how), r2b);
  const r4 = w(t('09:00'), [bk(1, t('08:00'), t('08:20')), bk(2, t('09:40'), t('10:00'))]);
  check('two drivers that day: both are named and nobody is chosen', r4.step === 4 && r4.person_id === null && r4.candidates.length === 2);
  const r3 = w(t('09:00'), [bk(1, t('09:40'), t('10:00'))]);
  check('only one driver that day: suggested', r3.step === 3 && r3.strength === 'suggested' && r3.person_id === 1);
  check('nobody: the fleet\u2019s own', w(t('09:00'), [bk(1, t('09:40', '12'), t('10:00', '12'))]).strength === 'nobody');
  check('a signed handover comes before any booking', w(t('09:00'), [bk(1, t('08:50'), t('09:20'))], [{ person_id: 2, name: 'Test Driver Two', from: t('08:00'), to: null }]).person_id === 2);
  check('a booking that never ran does not say who had the car', w(t('09:00'), [bk(1, t('08:50'), t('09:20'), { done: false })]).step === 3);
  check('a booking of an account on no person record is put to a person', w(t('09:00'), [bk(null, t('08:50'), t('09:20'), { name: 'Somebody' })]).strength === 'choose');
  check('at midnight the day is Dubai\u2019s', w(t('00:30', '09'), [bk(1, t('00:40', '09'), t('01:00', '09'))]).step === 3);
}

console.log('\n5. a Salik statement, to the fils');
const LEDGER = `INSERT INTO driver_ledger (person_id, person_name, resolved_from, effective_on, type_code, direction, book, amount, note, settles_via, entered_by)
    SELECT $1::bigint, 'Test Driver', 'test', $2::date, t.code, t.direction, t.book, $4::numeric, 'made up for the test', 'none', 'tester' FROM ledger_type t WHERE t.code = $3 RETURNING id`;
{
  const imp = (fleet, from, to, status = 'ok') => q(`INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, loaded_by)
      VALUES ('salik',$1,'A1',$2,$3,'f.csv',$4,'x','{}',0,0,0,0,0,$5,'t') RETURNING id::int AS id`, [fleet, from, to, `sha${++n}`, status]).then((r) => r[0].id);
  const i = await imp('ecosine', M, '2026-12-31'); const e = await imp('egari', M, '2026-12-20');
  let k = 0;
  const cross = (id, fleet, plate, at, amount) => q(`INSERT INTO toll_crossing (import_id, fleet_id, account, line_no, crossed_at, crossed_day, gate, plate, amount) VALUES ($1,$2,'A1',$3,$4::timestamptz,($4::timestamptz AT TIME ZONE 'Asia/Dubai')::date,'Gate',$5,$6)`, [id, fleet, k += 1, at, plate, amount]);
  for (let d = 1; d <= 24; d += 1) await cross(i, 'ecosine', 'T 11111', `2026-12-${String(d).padStart(2, '0')}T06:10:00Z`, 14);   // during One's booking, plate written with a space
  await cross(i, 'ecosine', 'T22222', '2026-12-05T18:00:00Z', 6);     // between Two's bookings
  await cross(i, 'ecosine', 'T55555', '2026-12-08T13:30:00Z', 8);     // during a hotel job
  await cross(i, 'ecosine', 'T66666', '2026-12-20T09:00:00Z', 4);     // nobody
  await cross(i, 'ecosine', 'T22222', '2026-12-30T09:00:00Z', 4);     // after his last booking
  await cross(e, 'egari', 'T44444', '2026-12-08T10:05:00Z', 6);       // One's Bolt booking on the other fleet's car
  await trip('uber', 'ecosine', 'U-1', 'T77777', '2026-12-15T05:00:00Z', 1, { fee: 0 }); await trip('uber', 'ecosine', 'U-2', 'T77777', '2026-12-15T12:00:00Z', 1, { fee: 0 });
  await cross(i, 'ecosine', 'T77777', '2026-12-15T09:00:00Z', 4);     // two drivers that day
  const t = await matchTolls(q, {});
  check('every crossing was looked at', t.looked === 30 && t.strong === 27 && t.nobody === 2 && t.choose === 1, t);
  const by = await tollsByPerson(q, { from: M, to: '2026-12-31' });
  check('One: 24 crossings at 14 and one of 6', by.get(1).cost === 24 * 1400 + 600 && by.get(1).crossings === 25, by.get(1));
  check('a crossing two men may have made is charged to neither, and both are told', by.get(1).waiting === 1 && by.get(2).waiting === 1 && by.get(2).cost === 600);
  check('a hotel job\u2019s toll stays with the company: no refund could be shown to him', !by.has(3) && (await tollsByPerson(q, { from: M, to: '2026-12-31', noRefund: 'driver' })).get(3).cost === 800);
  const g = await tollGroups(q, { from: M, to: '2026-12-31' });
  const all = Number((await q(`SELECT sum(amount) AS a FROM toll_crossing WHERE live`))[0].a) * 100;
  check('cost = the drivers\u2019 crossings + the company\u2019s, to the fils', g.reduce((a, x) => a + x.amount, 0) === Math.round(all) && g.filter((x) => x.his).reduce((a, x) => a + x.amount, 0) === [...by.values()].reduce((a, x) => a + x.cost, 0), g);
  const f = await readFacts({ q, netSplit, month: M, today: AFTER });
  check('One drove for both fleets, and one statement stops on the 20th: his tolls are not known yet', one(f, 1).tolls.known === false && /not all in/.test(one(f, 1).tolls.why), one(f, 1).tolls);
  const two = one(f, 2).tolls;
  check('Two: cost 6, refunds 196: nothing is charged and 190 is kept', two.known === true && two.cost === 600 && two.refund === 24 * 800 + 400, two);
  await imp('egari', '2026-12-21', '2026-12-31');
  const f2 = await readFacts({ q, netSplit, month: M, today: AFTER });
  const r = workOut({ rules: f2.rules, facts: one(f2, 1), month: M });
  check('once the rest is in: 342 less 292 refunded, exactly 50 comes off after the share', r.tolls.charged === 34200 - 29200 && r.waits.map((w) => w.code).join() === 'doubtful_tolls', [r.tolls, r.waits]);
  const [c] = await q(`SELECT crossing_id FROM toll_whose WHERE state = 'doubtful'`);
  await q(`INSERT INTO toll_decision (crossing_id, bearer, person_id, why, decided_by) VALUES ($1,'driver',2,'He was seen','t')`, [c.crossing_id]);
  const f3 = await readFacts({ q, netSplit, month: M, today: AFTER });
  check('a named person said Two: it is his, and One waits for nothing', one(f3, 2).tolls.cost === 1000 && one(f3, 1).tolls.waiting === 0);
  await matchTolls(q, {});
  check('the next pass does not go over what a person decided', (await q(`SELECT state FROM toll_whose WHERE crossing_id = $1`, [c.crossing_id]))[0].state === 'decided');
  const w = await whoHadCar(q, { plate: 'T11111', at: '2026-12-08T06:05:00Z' });
  check('a fine asks the same ladder', w.person_id === 1 && w.step === 1);
}

console.log('\n6. deductions, advances and terms');
{
  const led = (person, type, amount, day) => q(LEDGER, [person, day, type, amount]).then((r) => Number(r[0].id));
  const fine = await led(1, 'traffic_fine', 600, '2026-12-10');
  await led(1, 'deduction_waived', -100, '2026-12-12');
  await led(1, 'cash_advance', 1000, '2026-12-12');
  await led(1, 'traffic_fine', 50, '2027-01-02');
  const f = await readFacts({ q, netSplit, month: M, today: AFTER }); const p = one(f, 1);
  check('a charge less what was waived of it; a line dated after the month is not in it', p.deductions.length === 1 && p.deductions[0].left === 50000 && p.deductions[0].id === fine, p.deductions);
  check('advanced 1,000 and nothing agreed: nothing comes off', p.advance.left === 100000 && p.advance.a_month === null && workOut({ rules: f.rules, facts: p, month: M }).take_off.advance === 0);
  await q(`INSERT INTO pay_person_term (person_id, kind, amount, from_month, note, entered_by) VALUES (1,'advance_a_month',200,'2026-12-01','signed form','a')`);
  check('an agreed amount counts only once a second person approved it', one(await readFacts({ q, netSplit, month: M, today: AFTER }), 1).advance.a_month === null);
  await q(`UPDATE pay_person_term SET approved_by = 'b', approved_at = now()`);
  check('then it does', one(await readFacts({ q, netSplit, month: M, today: AFTER }), 1).advance.a_month === 20000);
}

console.log('\n7. the estimate, day by day');
{
  const w = await workMonth({ q, netSplit, month: M, today: '2026-12-20', history: true });
  const x = w.rows.find((r) => r.f.person_id === 1);
  check('in the month: every figure is an estimate and a range is drawn', x.r.lines.find((l) => l.key === 'share').state === 'estimate' && x.p.low.pay <= x.p.usual.pay && x.p.usual.pay <= x.p.high.pay && x.p.usual.base > x.r.base, x.p);
  check('and it reads nothing after today', w.facts.to === '2026-12-20' && x.f.trips === 22, x.f.trips);
  const a = await payPass({ q, netSplit, today: '2026-12-19' }); const b = await payPass({ q, netSplit, today: '2026-12-20' }); await payPass({ q, netSplit, today: '2026-12-20' });
  check('one row a person a day, whatever the number of passes', a[0].people === b[0].people && (await q(`SELECT count(*)::int AS n FROM pay_estimate_day WHERE day = '2026-12-20'`))[0].n === b[0].people && b.length === 1, [a, b]);
  const [s] = await q(`SELECT result, pay::float AS pay, pay_low::float AS lo FROM pay_estimate_day WHERE person_id = 1 AND day = '2026-12-20'`);
  check('it says what changed since yesterday and that the two add up', s.result.changed.since === '2026-12-19' && s.result.changed.lines.length > 0 && Math.round(s.pay * 100) - s.result.changed.by === s.result.changed.pay_was, s.result.changed);
  check('December, before the rules: nothing for November', (await payPass({ q, netSplit, today: '2026-12-05' })).length === 1);
  const jan = await payPass({ q, netSplit, today: '2027-01-03' });
  check('on 3 January December is worked out again beside January', jan.map((r) => r.month).join() === '2026-12-01,2027-01-01' && (await payPass({ q, netSplit, today: '2027-01-16' })).length === 1, jan);
  const c = companyOf(await workMonth({ q, netSplit, month: M, today: AFTER }));
  check('the company\u2019s totals name nobody', !/Test Driver/.test(JSON.stringify(c)) && c.plans.company.people === 2 && c.waits.length > 0, c);
  const wi = await whatIf({ q, netSplit, month: M, today: AFTER, rules: { ...w.facts.rules, charging_per_kwh: 0 } });
  check('a change of the rules says what last month would have cost', wi.then - wi.now > 0 && wi.drivers >= 3, wi);
  const bt = await payBacktest({ q, netSplit, today: '2027-01-05', months: 1 });
  check('finished months are checked and stored without a name', bt.length > 0 && (await q('SELECT count(*)::int AS n FROM pay_backtest'))[0].n === bt.length, bt);
}
void writeEstimate;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
