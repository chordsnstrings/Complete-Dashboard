/* WHAT UBER PAID BACK OF A TOLL, FROM THE PAYMENTS REPORT TO A DRIVER'S PAY.
   ─────────────────────────────────────────────────────────────────────────
   2026-12-29. A driver pays the cost of his tolls less what the platforms paid
   back. Uber's refund came from his daily statement, which names about 5% of it
   (docs/COVERAGE.md), so he would have paid tolls Uber had already paid. It is
   read by trip now: src/sources/uber.js (the column, the store) and
   src/pay/toll_refund.js (whose it is, and what is not in yet). Real Postgres
   rules (PGlite); every person, plate and figure is made up.

   Taken out one at a time and watched to fail:
     · `add('toll', …)` in csvToPayments        section 1
     · the `gone` half of TOLL_WRITE_SQL        section 2: a refund taken back stays
     · `sum(r.amount)` over two weeks' reports  section 3: 6.00 instead of 4.00
     · `p.through < least(…)`                  section 3: half a week counts as read
     · `p.read_at < …`                        section 3: the last evening counts
     · `unread` in facts.js                     section 4: 40.00 comes off his pay
     · `t?.cost || t?.waiting` in facts.js      section 4: a man with no toll waits
     · `x.tolls - x.uber_tolls` made `x.tolls`  section 4: his refund counted twice */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { csvToPayments, saveTollRefunds } from '../src/sources/uber.js';
import { uberTollRefunds } from '../src/pay/toll_refund.js';
import { makeNetSplit } from '../api/net_split.js';
import { W, F, readFacts } from '../src/pay/facts.js';
import { workOut } from '../src/pay/engine.js';
import { matchTolls } from '../src/toll_match.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite(); await applySchema(pg); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows);

console.log('\n1. the report: the refund is on the trip');
const HEAD = ['Driver UUID', 'Trip UUID', 'Description', 'Paid to you', 'Paid to you : Your earnings', 'Paid to you : Your earnings : Fare', 'Paid to you:Your earnings:Service fee', 'Paid to you : Trip balance : Refunds : Toll'];
const csv = (rows, head = HEAD) => [head.join(','), ...rows.map((r) => r.slice(0, head.length).map((v) => (v == null ? '' : `"${v}"`)).join(','))].join('\n');
const WEEK = [['U-1', 'T-A', 'trip completed order', '34.00', '30.00', '40.00', '-10.00', '4.00'], ['U-1', 'T-A', 'trip fare adjust order', '2.00', '0.00', null, null, '2.00'],
  ['U-2', 'T-B', 'trip completed order', '30.00', '30.00', '40.00', '-10.00', '0.00'], ['U-2', 'T-C', 'trip fare adjust order', '6.00', null, null, null, '6.00'], [null, null, 'so.payout', '-99.00', null, null, null, null]];
const w1 = csvToPayments(csv(WEEK)); const by = Object.fromEntries(w1.trips.map((t) => [t.external_id, t]));
check('a toll and its correction are one refund on the trip', by['T-A'].toll === 6 && by['T-A'].driver === 'U-1', by['T-A']);
check('a trip with no toll has none', !by['T-B'].toll);
check('a correction alone still names its refund', by['T-C'].toll === 6, by['T-C']);
check('the fare and the earnings are what they were', by['T-A'].fare === 40 && by['T-A'].earnings === 30, by['T-A']);
check('the report says whether it has the column', w1.has_tolls === true && csvToPayments(csv(WEEK, HEAD.slice(0, 7))).has_tolls === false && csvToPayments(csv([])).has_tolls === false);

console.log('\n2. kept by trip and week; a week read again is that week’s report');
const save = (week, through, r, fleet = 'ecosine') => saveTollRefunds((t, v) => pg.query(t, v), { fleet, week, through, trips: r.trips, has_tolls: r.has_tolls });
const kept = () => q(`SELECT trip_external_id AS t, to_char(week, 'YYYY-MM-DD') AS w, amount::float AS a FROM uber_toll_refund ORDER BY 1, 2`); const week = async (w, f = 'ecosine') => (await q(`SELECT to_char(through, 'YYYY-MM-DD') AS through, has_tolls, orders, tolls::float AS tolls FROM uber_payments_week WHERE week = $1 AND fleet_id = $2`, [w, f]))[0];
await save('2026-11-02', '2026-11-04', w1);
check('two trips with a refund, and the week with its total', JSON.stringify(await kept()) === JSON.stringify([{ t: 'T-A', w: '2026-11-02', a: 6 }, { t: 'T-C', w: '2026-11-02', a: 6 }]) && (await week('2026-11-02')).tolls === 12 && (await week('2026-11-02')).orders === 3, await kept());
await save('2026-11-02', '2026-11-08', csvToPayments(csv([['U-1', 'T-A', 'trip completed order', '34.00', '30.00', '40.00', '-10.00', '4.00']])));
check('asked again: what the report no longer holds is gone, and it reaches Sunday', JSON.stringify(await kept()) === JSON.stringify([{ t: 'T-A', w: '2026-11-02', a: 4 }]) && (await week('2026-11-02')).through === '2026-11-08', await kept());
await save('2026-11-02', '2026-11-08', csvToPayments(csv([])));
check('an empty report changes nothing, and marks nothing read', (await kept()).length === 1 && await save('2026-11-09', '2026-11-15', csvToPayments(csv([]))) === 0 && !(await week('2026-11-09')));
await save('2026-11-02', '2026-11-08', csvToPayments(csv([['U-9', 'T-E', 'trip completed order', '34.00', '30.00', '40.00', '-10.00', '4.00']])), 'egari');
check('the other company’s week leaves this one alone', (await kept()).length === 2 && (await week('2026-11-02')).tolls === 4);

console.log('\n3. whose it is, and what is not in yet');
await q(`TRUNCATE uber_toll_refund, uber_payments_week`);
for (const [id, name, cat = 'company'] of [[1, 'One'], [2, 'Two'], [3, 'Three']]) { await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [id, `Test Driver ${name}`]); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', $1, $2, 'human')`, [`U-${id}`, id]); await q(`INSERT INTO vehicle (plate, fleet_id, make, model) VALUES ($1, 'ecosine', 'Petrol', 'Model')`, [`T1000${id}`]); await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES ($1, $2, 'commissioned', '2026-01-01', 't')`, [id, cat]); }
let n = 0; const ids = {};
for (let d = 1; d <= 30; d += 1) { const day = `2026-11-${String(d).padStart(2, '0')}`;
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber', 'ecosine', $1, 'statement', 0, 0, 0, 0, 0, 0, $2)`, [day, d <= 10 ? 4 : 0]);
  if (d <= 10) for (const p of [1, 2, 3]) { const id = `t${++n}`; ids[`${p}|${d}`] = id; await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, distance_km, raw) VALUES ('uber', 'ecosine', $1, $2, 'Test Driver', $3, $4::timestamptz, $4::timestamptz + interval '30 minutes', 'completed', 500, 'card', 'AED', 10, '{"uber_payments":{"service_fee":-100}}')`, [id, `U-${p}`, `T1000${p}`, `${day}T10:00:00+04`]); } }
/* His own statement names one refund of ten: that is the fault. */
await q(`INSERT INTO driver_statement_day (platform, fleet_id, driver_name, driver_ext_id, day, tips, salik, source) VALUES ('uber', 'ecosine', 'Test Driver One', 'U-1', '2026-11-03', 0, 4, 'statement')`);
const report = (days, amount = '4.00') => csvToPayments(csv(days.flatMap((d) => [['U-1', ids[`1|${d}`], 'trip completed order', '404', '400', '500', '-100', amount], ['U-2', ids[`2|${d}`], 'trip completed order', '404', '400', '500', '-100', '0.00']])));
const asked = () => uberTollRefunds(q, { from: '2026-11-01', end: '2026-11-30' });
check('nothing read: the first week of the month is named, for each company', /in the week of 2026-10-26 is not in yet/.test((await asked()).missing.get('ecosine')) && (await asked()).missing.has('egari'));
await save('2026-10-26', '2026-11-01', report([1])); await save('2026-11-02', '2026-11-08', report([2, 3, 4, 5, 6, 7, 8])); await save('2026-11-09', '2026-11-15', report([9, 10])); await save('2026-11-16', '2026-11-22', report([10], '2.00')); await save('2026-11-23', '2026-11-29', report([10], '0.00'));
check('five weeks read: the one that holds the 30th is still missing', /in the week of 2026-11-30/.test((await asked()).missing.get('ecosine')), [...(await asked()).missing]);
await save('2026-11-30', '2026-11-30', report([10], '0.00'));
check('read up to the month’s last day is enough for the month', !(await asked()).missing.has('ecosine'), [...(await asked()).missing]);
let r = await asked(); check('ten refunds of 4.00 and a correction a week later are 42.00', r.rows.length === 1 && r.rows[0].acct === 'U-1' && r.rows[0].fils === 4200, r.rows);
await q(`UPDATE uber_payments_week SET has_tolls = false WHERE week = '2026-11-09'`); check('a report without the column is said, not taken for no refund', /does not name the toll refunds/.test((await asked()).missing.get('ecosine'))); await q(`UPDATE uber_payments_week SET has_tolls = true`);
await q(`UPDATE uber_payments_week SET through = '2026-11-11' WHERE week = '2026-11-09'`); check('a week read up to its Wednesday is not in yet', /in the week of 2026-11-09 is not in yet/.test((await asked()).missing.get('ecosine')), [...(await asked()).missing]); await q(`UPDATE uber_payments_week SET through = '2026-11-15' WHERE week = '2026-11-09'`);
const read = (t) => q(`UPDATE uber_payments_week SET read_at = $1::timestamptz WHERE week = '2026-11-30'`, [t]);
await read('2026-11-30T22:00:00+04:00'); check('read on the evening of the last day: the late trips are not in it', /in the week of 2026-11-30/.test((await asked()).missing.get('ecosine')));
await read('2026-12-01T08:59:00+04:00'); const early = (await asked()).missing.has('ecosine'); await read('2026-12-01T09:01:00+04:00'); check('it is in from nine the next morning', early && !(await asked()).missing.has('ecosine'));

console.log('\n4. a driver’s pay');
const [imp] = await q(`INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, complete_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, loaded_by) VALUES ('salik', 'ecosine', 'A1', '2026-11-01', '2026-11-30', '2026-11-30', 'made-up.xls', 'sha', 'x', '{}', 0, 0, 0, 0, 0, 'ok', 't') RETURNING id`);
for (const [p, k, amount] of [[1, 10, 6], [2, 10, 4]]) for (let d = 1; d <= k; d += 1) await q(`INSERT INTO toll_crossing (import_id, fleet_id, account, line_no, crossed_at, crossed_day, gate, plate, amount) VALUES ($1, 'ecosine', 'A1', $2, $3::timestamptz, $4, 'Gate', $5, $6)`, [imp.id, ++n, `2026-11-${String(d).padStart(2, '0')}T10:10:00+04`, `2026-11-${String(d).padStart(2, '0')}`, `T1000${p}`, amount]);
await matchTolls(q, {});
const [seed] = await q(`SELECT rules FROM pay_rule_version ORDER BY id LIMIT 1`); const rules = seed.rules;
const facts = async () => { const f = await readFacts({ q, netSplit: makeNetSplit({ q, F, W }), month: '2026-11-01', today: '2026-12-10' }); return Object.fromEntries(f.people.map((p) => [p.person_id, p])); };
let f = await facts(); const one = f[1]; const two = f[2]; const three = f[3];
check('60.00 of tolls, 42.00 paid back, and not the 4.00 of his statement on top', one.tolls.known && one.tolls.cost === 6000 && one.tolls.refund === 4200, one.tolls);
check('Net Revenue keeps the statement’s 4.00, and the base takes it out again', one.net.tolls === 400, one.net);
check('40.00 of tolls with nothing paid back stay his', two.tolls.known && two.tolls.cost === 4000 && two.tolls.refund === 0, two.tolls);
await q(`DELETE FROM uber_payments_week WHERE week = '2026-11-09'`); f = await facts(); const pay = (id) => workOut({ rules, facts: f[id], month: '2026-11-01' });
check('a week is missing: his tolls are not known, by name', f[2].tolls.known === false && /in the week of 9 November is not in yet/.test(f[2].tolls.why), f[2].tolls);
check('and a man who crossed nothing waits for no report', f[3].tolls.known === true && three.tolls.known === true, f[3].tolls);
const wait = pay(2).waits.find((w) => w.code === 'no_tolls'); check('nothing is taken from him, and it is said who brings it', /9 November/.test(wait?.text) && /Uber/.test(wait.whose) && !pay(3).waits.some((w) => w.code === 'no_tolls'), pay(2).waits);
console.log(`\n${fail ? '✗' : '✓'} toll_refund: ${pass} passed, ${fail} failed`); await pg.close(); process.exit(fail ? 1 : 0);
