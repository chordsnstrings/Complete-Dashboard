/* PAID ON WHAT IS KNOWN, AND SETTLED IN THE NEXT RUN (RUN, finding M16);
   "nothing is due this month" for many drivers at once (M20); and the words for a
   driver marked Cancelled who has trips (Mb5).
   ─────────────────────────────────────────────────────────────────────────
   src/pay/settle.js, api/pay_run_routes.js, api/pay_month_routes.js. Every amount
   is worked out on paper from the fares typed here; made-up people only.

   Reverted 2026-12-28, each watched to fail:
     estimate.js, `f.from_before` not set           → section 2, the 25.00
     settle.js, `closed` made false                 → "settled once"
     engine.js, `from_before` allowed below nothing → section 3
     pay_run_routes.js, the check of who said it    → "the same person"
     pay_run_routes.js, `nil` out of prepare        → section 4
     car_statement.js and pay_routes.js, `nil` out  → one each in section 4 */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { uberReads } from './uber_reads.mjs';
import { mountAll } from './mount.mjs';

process.env.PAY_BY_DRIVER = 'practice';
let pass = 0; let fail = 0; let n = 0;
const check = (t, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${t}`); } else { fail += 1; console.log(`  ✗ ${t} ${(typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 600)}`); } };
const pg = new PGlite(); await applySchema(pg); await uberReads((t, p) => pg.query(t, p)); const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const plus = (d, k) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 864e5).toISOString().slice(0, 10);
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
const fleetDays = async (a, b, by = {}, fleet = 'ecosine') => { for (let d = a; d <= b; d = plus(d, 1)) await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber', $5, $1, 'statement', 0, 0, 0, 0, $2, $3, $4)`, [d, ...(by[d] || [0, 0, 0]), fleet]); };
const charge = (id, at, kwh, cost = kwh) => q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_incl_vat) VALUES ($1, $2, $3, $4, $5)`, [`s${++n}`, `w${id}`, `${at}+04`, kwh, cost]);
const salikFile = async (a, b, fleet = 'ecosine') => (await q(`INSERT INTO statement_import (kind, fleet_id, account, covers_from, covers_to, file_name, file_sha256, file_bytes, column_map, stated_total, read_total, lines, lines_kept, lines_repeated, status, loaded_by)
    VALUES ('salik', $4, 'A1', $1, $2, 'made-up.csv', $3, 'x', '{}', 0, 0, 0, 0, 0, 'ok', 't') RETURNING id`, [a, b, `sha${++n}`, fleet]))[0].id;
const m = await mountAll(pg, {}); const get = async (p) => (await m.get(`${p}${p.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const post = async (path, body, by = 'ahsan') => { const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const save = (path, body, by) => post(path, { ...body, dry_run: false }, by);
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); const first = (d) => `${d.slice(0, 7)}-01`; const NOW = first(today); const M = first(plus(NOW, -1)); const M2 = first(plus(M, -1)); const M3 = first(plus(M2, -1)); const on = (mm, d) => plus(mm, d - 1);
const run = async (mm) => (await get(`/api/pay/run?month=${mm}`)); const who = (d, id) => d.runs.at(-1).people.find((p) => p.person_id === id);

const [seed] = await q('SELECT rules FROM pay_rule_version ORDER BY id LIMIT 1');
/* December 2026 has the operator's own rules, a trial: among these months it needs a version of its own over them. */
for (const from of [M3, ...(M3 < '2026-12-01' && M >= '2026-12-01' ? ['2026-12-01'] : [])]) await q(`INSERT INTO pay_rule_version (effective_month, rules, what_changed, prepared_by, approved_by, approved_at) VALUES ($1, $2, 'made up', 'one', 'two', now())`, [from, JSON.stringify({ ...seed.rules, first_paid_month: '2026-01-01' })]);
for (const id of [1, 2, 3, 4]) await person(id);
/* M2. 1: two fares of 1,000.00 with 100.00 of commission on each, one of them on a
   day Uber has not sent. 2: 1,000.00 and a trip without a fare. 3: complete. 4: a
   fare whose commission is not filed. */
await trip(1, `${on(M2, 5)}T10:00:00`, 1000, { fee: 100 }); await trip(1, `${on(M2, 6)}T10:00:00`, 1000, { fee: 100 });
await trip(2, `${on(M2, 5)}T10:00:00`, 1000, { fee: 100 }); await trip(2, `${on(M2, 5)}T12:00:00`, null, { fee: null });
await trip(3, `${on(M2, 5)}T10:00:00`, 1000, { fee: 100 }); await trip(4, `${on(M2, 5)}T10:00:00`, 1000, { fee: null });
for (const id of [1, 2, 3]) await trip(id, `${on(M, 5)}T10:00:00`, 1000, { fee: 0 });
await salikFile(M3, today); await fleetDays(M2, on(M2, 5)); await fleetDays(on(M2, 7), plus(NOW, -1));

console.log('\n1. paid on what is known');
let p = await save('/api/pay/run/prepare', { month: M2 }); let d = await run(M2);
check('one day not filed, one trip without a fare, one without a commission: three wait', p.body.ready === 1 && p.body.waiting === 3 && p.body.may_be_known === 2, p.body);
check('who may be paid on what is known is said of each', who(d, 1).may_be_known && who(d, 2).may_be_known && !who(d, 4).may_be_known && who(d, 1).pay === 360 && who(d, 2).pay === 180, [who(d, 1), who(d, 2), who(d, 4)].map((x) => [x.pay, x.may_be_known, x.waits]));
const ids = [who(d, 1).id, who(d, 2).id];
check('it wants a reason', (await post('/api/pay/run/decide', { ids, on_known: true })).status === 400);
check('a commission that is not filed would pay too much: refused', /something that can be cleared|commission/.test((await post('/api/pay/run/decide', { id: who(d, 4).id, on_known: true, why: 'pay him' })).body.detail));
check('somebody complete is not paid that way', (await post('/api/pay/run/decide', { id: who(d, 3).id, on_known: true, why: 'pay him' })).status === 409);
const k = await save('/api/pay/run/decide', { ids, on_known: true, why: 'Uber never sent the 6th' }, 'haseeb'); d = await run(M2);
check('two at once, with the sum in the sentence', k.status === 200 && k.body.drivers === 2 && k.body.transfer === 540 && who(d, 1).state === 'ready' && who(d, 1).known.by === 'haseeb', k.body);
check('the same person cannot approve the run', (await post('/api/pay/run/approve', { id: p.body.id }, 'haseeb')).status === 400 && (await post('/api/pay/run/approve', { id: p.body.id }, 'ahsan')).status === 400);
const ok = await save('/api/pay/run/approve', { id: p.body.id }, 'hossam'); check('another one can: three are paid and the fourth waits', ok.status === 200 && ok.body.drivers === 3 && ok.body.pay === 720, ok.body);
d = await run(M2); const list = (id) => d.on_known.find((x) => x.person_id === id);
check('who was paid on what was known is listed, waiting for Uber', list(1).state === 'waits' && /1 day/.test(list(1).waits_for) && list(2).state === 'waits', d.on_known);

console.log('\n2. Uber files the rest: settled once, in the next run');
/* The 6th comes in with tips of 5.00; the trip without a fare turns out 100.00, no commission. */
await fleetDays(on(M2, 6), on(M2, 6), { [on(M2, 6)]: [5, 0, 0] }); await statement(1, on(M2, 6), 5, 0); await q(`UPDATE trip SET price = 100, raw = '{"uber_payments":{"service_fee":0}}' WHERE driver_ext_id = 'U-2' AND price IS NULL`);
d = await run(M); check('worked out again: 5.00 of tips, and 20% of 100.00', list(1).amount === 5 && list(1).was === 360 && list(1).now === 365 && list(1).state === 'next' && list(2).amount === 20, d.on_known);
p = await save('/api/pay/run/prepare', { month: M }); d = await run(M); const one = who(d, 1);
check('the next run holds it as a line of its own, inside the pay', one.pay === 205 && one.from_before[0].amount === 5 && one.lines.some((l) => l.key === 'from_before' && l.amount === 5 && /Uber has filed it/.test(l.note)), one);
await save('/api/pay/run/approve', { id: p.body.id }, 'haseeb'); d = await run(M);
check('settled once: the next month asks for nothing more', list(1).state === 'settled' && list(2).state === 'settled' && list(1).settled.month === M, d.on_known);
const line1 = who(await run(M2), 1); check('the month it was left from cannot be undone under the later one', (await post('/api/pay/run/undo', { id: line1.id, why: 'wrong' })).status === 409);
await save('/api/pay/run/undo', { id: who(d, 1).id, why: 'try again' }); d = await run(M);
check('the later line undone: what was left is due again', list(1).state === 'next' && list(1).amount === 5, d.on_known);

console.log('\n3. more was paid than was due');
await q(`UPDATE trip SET price = 0 WHERE driver_ext_id = 'U-1' AND requested_at < $1::date`, [M]); await q(`UPDATE trip SET price = 100, raw = '{"uber_payments":{"service_fee":0}}' WHERE driver_ext_id = 'U-1' AND requested_at >= $1::date`, [M]);
d = await run(M); check('360.00 was paid and 5.00 was due', list(1).amount < 0, d.on_known);
await save('/api/pay/run/prepare', { month: M }); d = await run(M); const neg = who(d, 1); const owes = -list(1).amount;
check('it comes off the next pay, never below nothing, and the rest stays for later', neg.pay === 0 && neg.from_before[0].amount === -20 && neg.from_before[0].left === -(Math.round((owes - 20) * 100) / 100), [neg, owes]);
await save('/api/pay/run/drop', { id: d.runs.at(-1).id, why: 'made up' });

console.log('\n4. nothing is due this month, for many at once');
{
  const before = await post('/api/pay/run/prepare', { month: M }); const due = await get(`/api/pay/nothing-due?month=${M2}`);
  check('the list names who drove, has no pay recorded and is not set aside', due.people.map((x) => x.person_id).join() === '4', due);
  check('it wants a reason', (await post('/api/pay/nothing-due', { month: M2, people: [4] })).status === 400);
  const s = await save('/api/pay/nothing-due', { month: M2, people: [4], why: 'Paid by the other company' }); check('said for the month, by name', s.status === 200 && /nothing is due/i.test(s.body.sentence), s.body);
  const again = await get(`/api/pay/nothing-due?month=${M2}`); check('…the list shows it with who and why', !again.people.length && again.said[0].person_id === 4 && again.said[0].why === 'Paid by the other company' && again.said[0].by === 'ahsan', again);
  check('…and the pay run leaves that driver out', (await post('/api/pay/run/prepare', { month: M2 })).status === 400);
  const row = (await get(`/api/pay/profit?month=${M2}&_=${Math.random()}`)).rows.find((r) => r.person_id === 4); check('profit by driver reads it as pay that is in, and is nothing', row.driver_pay === 0 && row.nothing_due.why === 'Paid by the other company' && !row.missing.some((x) => /pay is not recorded/.test(x)), row);
  /* A car's share of driver pay waited for it, in a month that was closed. */
  const { payOnCars } = await import('../api/car_statement.js'); const last = new Date(Date.UTC(+M2.slice(0, 4), +M2.slice(5, 7), 0)).toISOString().slice(0, 10);
  const share = await payOnCars(q, { slices: [{ month: M2, from: M2, to: last }], company: { value: 1, basis: 'one entry a driver' }, days: async () => ({ had: new Map(), drove: new Map([[M2, new Map([['p:4', new Set(['c1'])], ['p:999', new Set(['c2'])]])]]) }) });
  check('and the car that driver drove does not wait for it, another one does', share.missing.length === 1 && share.missing[0].car === 'c2', share.missing);
  check('twice is refused', (await post('/api/pay/nothing-due', { month: M2, people: [4], why: 'again' })).status === 409);
  check('somebody who has pay recorded is refused', (await post('/api/pay/nothing-due', { month: M2, people: [3], why: 'made up' })).status === 409);
  const u = await save('/api/pay/nothing-due/undo', { ids: [again.said[0].id], why: 'It was not so' }); check('taken back with a reason, the driver is asked for again', u.status === 200 && (await get(`/api/pay/nothing-due?month=${M2}`)).people.length === 1, u.body); void before;
}

console.log('\n5. a driver marked Cancelled who has trips');
{
  await q(`INSERT INTO driver (id, full_name) VALUES (7, 'Test Driver 7')`); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', 'U-7', 7, 'human')`); await q(`INSERT INTO vehicle (plate, fleet_id, make, model) VALUES ('T1007', 'ecosine', 'Tesla', 'Model')`);
  await q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (7, 'cancelled', '2026-01-05', '2026-01-04', '2026-01-05', 'resigned', 't')`); await trip(7, `${on(M, 9)}T10:00:00`, 500, { fee: 0 });
  await save('/api/pay/run/prepare', { month: M }); const seven = who(await run(M), 7);
  check('the reason says Cancelled and the last day, not that no category is set', /marked Cancelled/.test(seven.waits[0].text) && !/^No category/.test(seven.waits[0].text) && /HR, on Category/.test(seven.waits[0].whose), seven.waits);
}
m.server.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
