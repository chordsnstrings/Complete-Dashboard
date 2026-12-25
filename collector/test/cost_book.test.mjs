/* THE COST BOOK, ON REAL POSTGRES RULES (PGlite), through the real routes.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 3; api/cost_routes.js; api/cost_statement.js;
   sql/schema_v157.sql. Made-up people, plates and suppliers only.

   REVERSIONS (each run 2026-12-25, failed as named, then put back):
     cost_statement.js, `t.counted &&` out of totalsLine()  → a total nobody has
       approved counts;
     where_money_routes.js, `missing.length ?` branch of gross_profit made to
       fall through → Gross Profit is printed from a part;
     schema_v157.sql, the cost_share_sum trigger out → parts that do not add up
       are saved;
     cost_routes.js, the supplier + invoice check out → the same bill twice;
     cost_routes.js, giveBack() out of reverse/approve → the driver keeps a
       charge for a cost that was undone;
     cost_statement.js, `s.whole` out of totalsLine() and `whole &&` out of
       payLine() → a month's total is printed for ten days of it;
     ledger_routes.js, import_routes.js, garage_routes.js, where_money_routes.js:
       the closed-month check out of each → its own line in section 6. Two
       people at the same moment is test/period_lock_pg.test.mjs.
   persons.js and person_merge_routes.js are proved in their own suites. */
import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { readyToClose } from './close_month.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;

const pg = new PGlite();
await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const m = await mountAll(pg, {});
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const post = async (path, body, by = 'ahsan') => {
  const r = await fetch(`http://127.0.0.1:${m.port}/api/costs/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const save = (path, body, by) => post(path, { ...body, dry_run: false }, by);

/* ── dates that are true on any day this runs ────────────────────────── */
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const first = (d) => `${d.slice(0, 7)}-01`;
const M = first(plus(first(today), -1));              // the last finished month
const E = plus(first(today), -1);                     // its last day
const M0 = first(plus(M, -1));                        // the one before
const E0 = plus(M, -1);
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const at = (d, hm = '10:00') => `${d}T${hm}:00+04`;
const statement = (from = M, to = E, more = '') => get(`/api/finance/income-statement?from=${from}&to=${to}${more}`);
const line = (x, k) => x.cost_of_revenue.lines.find((l) => l.key === k);
const op = (x, k) => x.operating_costs.lines.find((l) => l.key === k);

/* ── a made-up fleet that worked in M ────────────────────────────────── */
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2')`);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human')`);
let k = 0;
for (const [fleet, who, plate, d] of [['ecosine', 'U-1', 'T10001', M], ['egari', 'U-2', 'T10002', plus(M, 1)]]) {
  await q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, payment_type, currency, raw)
     VALUES ('uber',$1,$2,$3,'Test Driver',$4,$5,$5,'completed',1000,'card','AED',$6::jsonb)`, [fleet, `x${k += 1}`, who, plate, at(d), JSON.stringify({ uber_payments: { service_fee: -250 } })]);
  await q(`INSERT INTO platform_account_day (platform, fleet_id, day, basis, opening_balance, closing_balance, bank_transferred, cash_collected, tips, taxes, refunds_expenses) VALUES ('uber',$1,$2,'statement',0,750,0,0,0,0,0)`, [fleet, d]);
}
for (let d = M; d <= E; d = plus(d, 1)) await q(`INSERT INTO charging_session (id, yc_user_id, started_at, kwh, cost_excl_vat, cost_incl_vat) VALUES ($1,'y1',$2,10,1,1.05)`, [`c${d}`, at(d)]);
await q(`INSERT INTO source_state (source, fleet_id, key, value) VALUES ('yocharge','-','sessions_through',$1)`, [JSON.stringify(today)]);
const DAYS = days(M, E);

console.log('\n1. before anything is typed');
{
  const s = await statement();
  check('Net Revenue is measured', close(s.net_revenue, 1500), s.net_revenue);
  check('charging is complete, with its VAT', line(s, 'charging').state === 'complete' && close(line(s, 'charging').value, -1.05 * DAYS), line(s, 'charging'));
  check('driver pay and Salik are absent, each with its own reason', line(s, 'driver_pay').state === 'absent' && line(s, 'salik_paid').state === 'absent'
    && line(s, 'driver_pay').absent_reason !== line(s, 'salik_paid').absent_reason);
  check('Gross Profit is absent and names the two', s.gross_profit.value === null && /driver pay/.test(s.gross_profit.absent_reason) && /Salik/.test(s.gross_profit.absent_reason) && !/charging/.test(s.gross_profit.absent_reason), s.gross_profit);
  check('the window is said to be whole months', s.whole_months === true && s.months.length === 1 && s.months[0].closed === false, s.months);
  const f = await get('/api/costs/form');
  check('the form knows the types, and which of them a person may type', f.types.find((t) => t.code === 'office_rent')?.may_type === true && f.types.find((t) => t.code === 'charging')?.may_type === false && f.types.find((t) => t.code === 'car_tyres')?.source === 'garage', f.types?.length);
  check('the limit, the years and the accounts are dated settings', f.settings.second_person_above.value === 1000 && f.settings.proof_years.value === 7 && f.settings.salik_accounts.value === 1 && !!f.settings.second_person_above.since, f.settings);
}

console.log('\n2. the two monthly totals');
const both = [{ category: 'payroll_total', fleet_id: 'ecosine', amount: '300', people: 1 }, { category: 'payroll_total', fleet_id: 'egari', amount: '200', people: 1 }];
{
  const no = await post('monthly', { month: M, items: [{ ...both[0], people: '' }] });
  check('driver pay with no number of people is refused', no.status === 400 && /how many people/.test(no.body.detail), no);
  const cur = await post('monthly', { month: first(today), items: both });
  check('a month that is not over takes no total', cur.status === 400 && /not over yet/.test(cur.body.detail), cur);
  const dry = await post('monthly', { month: M, items: both });
  check('a check writes nothing', dry.status === 200 && dry.body.dry_run === true && dry.body.saved.length === 2 && (await q('SELECT 1 FROM cost_entry')).length === 0, dry);
  const s1 = await save('monthly', { month: M, items: both });
  check('saved, and pay waits for a second person', s1.status === 200 && s1.body.saved.every((x) => x.id && x.needs_second), s1);
  let s = await statement();
  check('a total nobody approved is in no figure', line(s, 'driver_pay').value === null && /waits for a second person/.test(line(s, 'driver_pay').absent_reason), line(s, 'driver_pay'));
  const dup = await post('monthly', { month: M, items: [both[0]] });
  check('the same total twice is refused, naming the first', dup.status === 409 && dup.body.duplicate_of === s1.body.saved[0].id && /already in/.test(dup.body.detail), dup);
  const own = await save('approve', { id: s1.body.saved[0].id, answer: 'approve' });
  check('the person who typed it cannot approve it', own.status === 400 && /second person/.test(own.body.detail), own);
  const ok = await save('approve', { id: s1.body.saved[0].id, answer: 'approve' }, 'haseeb');
  check('a second person can', ok.status === 200, ok);
  s = await statement();
  check('one fleet of two: incomplete, one missing, at least', line(s, 'driver_pay').state === 'incomplete' && line(s, 'driver_pay').missing_count === 1 && line(s, 'driver_pay').at_least === true && close(line(s, 'driver_pay').value, -300), line(s, 'driver_pay'));
  check('…and Gross Profit still does not appear from a part', s.gross_profit.value === null, s.gross_profit);
  await save('approve', { id: s1.body.saved[1].id, answer: 'approve' }, 'haseeb');
  const sk = await save('monthly', { month: M, items: [{ category: 'salik_total', fleet_id: 'ecosine', amount: '80', vat: '0', no_proof_why: 'Made up for a test' }, { category: 'salik_total', fleet_id: 'egari', amount: '20', no_proof_why: 'Made up for a test' }] });
  check('Salik under the limit counts at once', sk.status === 200 && sk.body.saved.every((x) => !x.needs_second), sk);
  s = await statement();
  const gp = 1500 - 1.05 * DAYS - 500 - 100;
  check('all four are in: Gross Profit appears, and it is the sum', close(s.gross_profit.value, gp), [s.gross_profit, gp]);
  check('driver pay says how many people it covers', line(s, 'driver_pay').people === 2 && /2 people/.test(line(s, 'driver_pay').note), line(s, 'driver_pay').note);
  const half = await statement(M, plus(M, 9));
  check('part of a month: the total is not shown, and it says which whole month to choose', line(half, 'driver_pay').value === null && line(half, 'driver_pay').absent_reason.includes(`${M} to ${E}`) && half.whole_months === false && half.gross_profit.value === null, line(half, 'driver_pay'));
  const one = await statement(M, E, '&fleet=ecosine');
  check('one fleet reads its own totals', close(line(one, 'driver_pay').value, -300) && close(line(one, 'salik_paid').value, -80), one.cost_of_revenue);
  check('…and charging is absent there, so no Gross Profit', line(one, 'charging').value === null && one.gross_profit.value === null);
  const un = await save('reverse', { id: sk.body.saved[1].id, why: 'Typed on the wrong month' });
  s = await statement();
  check('one of the four undone: Gross Profit goes away again, naming it', un.status === 200 && s.gross_profit.value === null && /Salik/.test(s.gross_profit.absent_reason) && line(s, 'salik_paid').state === 'incomplete', s.gross_profit);
  await save('monthly', { month: M, items: [{ category: 'salik_total', fleet_id: 'egari', amount: '25', no_proof_why: 'Made up for a test' }] });
  s = await statement();
  check('typed again after it was undone: back, five more spent', close(s.gross_profit.value, gp - 5), s.gross_profit);
}

console.log('\n3. a cost or a supplier bill');
const bill = { category: 'office_rent', belongs_to: 'office', bill_date: M, service_from: M, service_to: E, net: '2000', vat: '100', description: 'Office rent for the month', supplier: { name: 'Sample Landlord', kind: 'landlord' }, invoice_number: 'R-1', no_proof_why: 'Made up for a test' };
{
  const bad = async (over, re, status = 400) => { const r = await post('entry', { ...bill, ...over }); return r.status === status && re.test(r.body.detail) ? true : r; };
  const t = async (name, over, re, status) => { const r = await bad(over, re, status); check(name, r === true, r); };
  await t('an empty VAT box is a question, not a nought', { vat: '' }, /Type the VAT printed/);
  await t('no picture and no reason is refused', { no_proof_why: '' }, /picture of the bill/);
  await t('a bill dated tomorrow is refused', { bill_date: plus(today, 1) }, /future/);
  await t('a type the app collects is refused, with where it comes from', { category: 'charging' }, /collected by the app/);
  await t('tyres belong on the garage visit', { category: 'car_tyres' }, /garage visit/);
  await t('a monthly total has its own page', { category: 'payroll_total' }, /Payroll and Salik totals/);
  await t('a car that is not ours is a 404', { category: 'car_cleaning', belongs_to: 'car', plate: 'T99999' }, /not on our car list/, 404);
  await t('parts that do not add up are refused, saying both', { shares: [{ bearer: 'company', amount: '2000' }, { bearer: 'customer', amount: '99' }] }, /come to AED 2,099\.00 and the bill is AED 2,100\.00/);
  await t('office rent is never a driver\u2019s to pay', { shares: [{ bearer: 'company', amount: '100' }, { bearer: 'driver', amount: '2000', person_id: 1, reason: 'test' }] }, /never charged to a driver/);
  await t('nobody named, nothing recorded', { by: '' }, /recording/);
  const dry = await post('entry', bill);
  check('the check says what will change and that a second person is needed', dry.status === 200 && dry.body.needs_second && /goes from AED 0\.00 to AED 2,100\.00/.test(dry.body.sentence) && dry.body.effect.after === 2100, dry);
  check('…and has written nothing, not even the supplier', (await q(`SELECT 1 FROM supplier`)).length === 0);
  const one = await save('entry', bill);
  check('saved', one.status === 200 && one.body.id > 0, one);
  const same = await post('entry', { ...bill, supplier: { name: 'sample landlord', kind: 'landlord' }, net: '500', vat: '25', invoice_number: 'r-1' });
  check('the same supplier and invoice number is one bill, whatever the amount', same.status === 409 && same.body.duplicate_of === one.body.id, same);
  const twin = await post('entry', { ...bill, invoice_number: 'R-2' });
  check('the same amount for the same thing that day is a question', twin.status === 409 && twin.body.ask_duplicate === true, twin);
  check('…which the person can answer', (await post('entry', { ...bill, invoice_number: 'R-2', allow_duplicate: true })).status === 200);
  let s = await statement();
  check('it waits, so the office line does not hold it', op(s, 'office').value === null && op(s, 'office').missing.some((x) => x.kind === 'second_person'), op(s, 'office'));
  await save('approve', { id: one.body.id, answer: 'approve' }, 'shohaib');
  s = await statement();
  check('approved: in the office line, and incomplete because other things are not in', close(op(s, 'office').value, -2100) && op(s, 'office').state === 'incomplete' && /incomplete, \d+ missing/.test(op(s, 'office').state_text), op(s, 'office'));
  check('Operating Profit waits, and Gross Profit is untouched by an office cost', s.operating_profit.value === null && s.gross_profit.value !== null, s.operating_profit);
  const half = await statement(M, plus(M, 9));
  check('a cost for a month is spread by day', close(op(half, 'office').value, -Math.round(2100 * 10 / DAYS * 100) / 100), op(half, 'office').value);
  const rest = await statement(plus(M, 10), E);
  check('…and two parts add up to the whole, to the fils', close(op(half, 'office').value + op(rest, 'office').value, -2100), [op(half, 'office').value, op(rest, 'office').value]);
  const list = await get(`/api/costs/entries?month=${M}`);
  check('the cost book lists it with who entered and who approved', list.entries.find((e) => e.id === one.body.id)?.approved_by === 'shohaib' && list.entries.find((e) => e.id === one.body.id).state === 'counts', list.entries?.map((e) => [e.id, e.state]));
}

console.log('\n4. a driver\u2019s part of a cost');
{
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const up = await fetch(`http://127.0.0.1:${m.port}/api/ledger/receipt?by=ahsan`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: png });
  const sha = (await up.json()).sha256;
  check('the picture goes through the store that exists', sha === createHash('sha256').update(png).digest('hex'), sha);
  const had = await get(`/api/costs/who-had?plate=T10001&day=${M}`);
  check('who had the car is suggested from the bookings', had.suggestion === 1 && had.drivers[0].bookings === 1, had);
  check('…and not guessed when there were none', (await get(`/api/costs/who-had?plate=T10001&day=${E}`)).suggestion === null);
  const fine = { category: 'traffic_fine', belongs_to: 'car', plate: 'T10001', bill_date: M, net: '600', description: 'Speeding, made up', receipt_sha: sha, shares: [{ bearer: 'driver', amount: '600', person_id: 1, reason: 'He was driving' }] };
  const e = await save('entry', fine);
  check('a fine under the limit is in at once', e.status === 200 && !e.body.needs_second, e);
  check('…and nothing is on the driver\u2019s account until a named person decides', (await q('SELECT 1 FROM driver_ledger')).length === 0);
  const [keep] = await q(`SELECT (expires_on - (now() AT TIME ZONE 'Asia/Dubai')::date)::int AS n FROM driver_ledger_receipt WHERE sha256 = $1`, [sha]);
  check('the picture of a cost is kept for seven years, not twelve months', keep.n > 7 * 365, keep);
  let s = await statement();
  check('until then the company bears it, and the line says so', close(op(s, 'vehicle').value, -600) && /may be a driver/.test(op(s, 'vehicle').note), op(s, 'vehicle').note);
  const miss = await get(`/api/costs/missing?month=${M}`);
  const part = miss.to_decide?.[0];
  check('it is on the list of parts to decide', part?.entry_id === e.body.id && part.amount === 600 && part.name === 'Test Driver One', miss.to_decide);
  check('the person who entered it does not decide that a driver pays', (await post('decide', { share_id: part.id, decision: 'charge', why: 'Only driver that day' })).status === 400);
  const d = await save('decide', { share_id: part.id, decision: 'charge', why: 'Only driver that day' }, 'hossam');
  const rows = await q(`SELECT type_code, amount::float AS amount, settles_via, source_ref, entered_by, receipt_sha FROM driver_ledger`);
  check('decided: one line on his account, linked, with the picture', d.status === 200 && rows.length === 1 && rows[0].type_code === 'traffic_fine' && Math.abs(rows[0].amount) === 600 && rows[0].source_ref === `cost:${e.body.id}` && rows[0].receipt_sha === sha && rows[0].entered_by === 'hossam', [d, rows]);
  check('…and it cannot be decided twice', (await save('decide', { share_id: part.id, decision: 'company', why: 'Changed' }, 'hossam')).status === 409);
  s = await statement();
  check('the company\u2019s cost falls by the same amount', op(s, 'vehicle').value === null || close(op(s, 'vehicle').value, 0), op(s, 'vehicle'));
  const u = await save('reverse', { id: e.body.id, why: 'The fine was cancelled' });
  const [bal] = await q(`SELECT sum(amount)::float AS b, count(*)::int AS n FROM driver_ledger WHERE person_id = 1`);
  check('undone: he gets it back in a second line, and nothing was deleted', u.status === 200 && bal.b === 0 && bal.n === 2 && (await q(`SELECT 1 FROM cost_entry WHERE reverses_id = $1`, [e.body.id])).length === 1, [u, bal]);
  check('an undone cost cannot be undone again', (await save('reverse', { id: e.body.id, why: 'again' })).status === 409);
  const c = await save('entry', { ...fine, description: 'Another, made up', net: '150', shares: [{ bearer: 'driver', amount: '100', person_id: 1, reason: 'He was driving' }, { bearer: 'company', amount: '50' }] });
  const p2 = (await get(`/api/costs/missing?month=${M}`)).to_decide.find((x) => x.entry_id === c.body.id);
  const co = await save('decide', { share_id: p2.id, decision: 'company', why: 'The sign was hidden' });
  check('the company pays: nothing is written on his account', co.status === 200 && (await q('SELECT 1 FROM driver_ledger')).length === 2 && close(op(await statement(), 'vehicle').value, -150), co);
}

console.log('\n5. the rules the database keeps by itself');
{
  const refused = async (sql, p) => q(sql, p).then(() => false, (e) => String(e.message));
  const [{ id: one }] = await q(`SELECT id FROM cost_entry WHERE category = 'office_rent' LIMIT 1`);
  const del = await refused('DELETE FROM cost_entry WHERE id = $1', [one]); const amt = await refused(`UPDATE cost_entry SET gross = 1 WHERE id = $1`, [one]);
  check('a cost cannot be deleted', !!del, del); check('nor its amount changed', !!amt, amt);
  check('nor approved by the person who entered it', !!(await refused(`UPDATE cost_entry SET approved_by = 'ahsan', approved_at = now() WHERE id = $1`, [one])));
  let said = false;
  try { await pg.transaction(async (t) => { await t.query(`INSERT INTO cost_share (entry_id, bearer, amount) SELECT id, 'customer', 5 FROM cost_entry WHERE category = 'office_rent' LIMIT 1`); }); } catch (e) { said = String(e.message); }
  check('parts that do not add up to the bill cannot be saved by any route', !!said, String(said));
}

console.log('\n6. closing a month');
{
  let miss = await get(`/api/costs/missing?month=${M}`);
  check('what is missing says how much is in, whose job and by when', miss.operating.every((i) => i.owner && i.text && i.have) && miss.gross.length === 0 && miss.can_close === false, miss.gross);
  check('both cars are without insurance, as one row', miss.operating.find((i) => i.category === 'car_insurance')?.count === 2 && miss.operating.find((i) => i.category === 'car_insurance').plates.length === 2);
  const early = await save('month/close', { month: M });
  check('a month with gaps cannot be closed', early.status === 409 && early.body.missing > 0, early);
  check('…nor one that is not over', (await save('month/close', { month: first(today) })).status === 400);
  const noWhy = await post('set-aside', { category: 'office_staff', month: M, why: '' });
  check('a gap is set aside only with a reason', noWhy.status === 400, noWhy);
  /* One car's reason carries that car's fleet, so the other fleet's reader is
     not shown it. REVERSION (run 2026-12-25): the look-up taken out of the
     route - the first and the last of these three fail. */
  const one = await save('set-aside', { category: 'car_registration', month: M, plate: 'T10001', why: 'Sold, made up' });
  const kept = (await get(`/api/costs/missing?month=${M}`)).set_aside.find((x) => x.plate === 'T10001');
  check('one car set aside: its fleet is kept with it', one.status === 200 && kept?.fleet_id === 'ecosine', kept);
  check('...a car that is not ours is not', (await save('set-aside', { category: 'car_registration', month: M, plate: 'T99999', why: 'Sold, made up' })).status === 404);
  check('...and the other fleet is not told of it', (await get(`/api/costs/missing?month=${M}&fleet=ecosine`)).set_aside.length === 1 && (await get(`/api/costs/missing?month=${M}&fleet=egari`)).set_aside.length === 0);
  for (const i of miss.operating) if (i.may_set_aside) await save('set-aside', { category: i.category, month: M, fleet_id: i.fleet_id, why: 'Not paid by us, made up' });
  miss = await get(`/api/costs/missing?month=${M}`);
  check('every gap answered: it can be closed', miss.can_close === true && miss.set_aside.length >= 4 && miss.set_aside.every((a) => a.why && a.by), [miss.close_why, miss.operating, miss.gross]);
  const alone = await save('month/close', { month: M });
  check('one person cannot close it alone: nobody has asked', alone.status === 409, alone);
  await readyToClose(post, get, M);
  check('...nor the person who asked', (await save('month/close', { month: M }, 'haseeb')).status === 409);
  const dry = await post('month/close', { month: M });
  check('a check closes nothing', dry.status === 200 && (await q('SELECT 1 FROM period_lock_event')).length === 0);
  const c = await save('month/close', { month: M });
  check('closed', c.status === 200 && /is closed/.test(c.body.sentence), c);
  const s = await statement();
  check('every line is complete, and Operating Profit appears', s.operating_costs.lines.every((l) => l.state === 'complete') && close(s.operating_profit.value, s.gross_profit.value + s.operating_costs.total), [s.operating_profit, s.operating_costs.lines.map((l) => [l.key, l.state_text])]);

  const shut = (r) => r.status >= 400 && /is closed/.test(r.body?.detail || r.body?.refused?.[0] || r.body?.error || JSON.stringify(r.body));
  const anywhere = async (path, body) => { const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  check('a monthly total into it is refused', shut(await save('monthly', { month: M, items: both })));
  check('undoing a total in it is refused', shut(await save('reverse', { id: (await q(`SELECT min(id) AS id FROM cost_entry WHERE category = 'payroll_total'`))[0].id, why: 'test' })));
  const led = await anywhere('/api/ledger/entry', { person_id: 1, type: 'salary', type_code: 'salary', amount: 10, effective_on: E, entered_by: 'ahsan', note: 'test' });
  check('a line on a driver\u2019s account dated in it is refused', shut(led), led);
  const cash = await anywhere('/api/ledger/entry', { person_id: 1, type_code: 'cash_deposit', amount: 10, effective_on: E, entered_by: 'ahsan', note: 'test', no_proof_why: 'test' });
  check('…a cash hand-in too', shut(cash), cash);
  const sheet = await anywhere('/api/ledger/import/commit', { batch: 'made-up-1', entered_by: 'ahsan', rows: [{ person_id: 1, type_code: 'opening_balance', amount: '5', effective_on: today, note: 'test' }, { person_id: 1, type_code: 'opening_balance', amount: '5', effective_on: E, note: 'test' }] });
  check('an imported sheet with one row in it is refused, naming the row', sheet.status === 400 && /row 2: .*is closed/.test(JSON.stringify(sheet.body)) && (await q(`SELECT 1 FROM driver_ledger WHERE import_batch = 'made-up-1'`)).length === 0, sheet);
  const hotel = await anywhere('/api/money/hotel-payment', { hotel: 'Sample Hotel', settlement_class: 'on_account', covers_from: M, covers_to: E, amount: 10, paid_on: E, entered_by: 'ahsan', reference: 'x' });
  check('a hotel payment dated in it is refused', shut(hotel), hotel);
  const v = await anywhere('/api/garage/visit', { plate: 'T10001', kind: 'maintenance', work_type: 'ac', in_at: new Date(`${E}T10:00:00+04:00`).toISOString() });
  const gl = await anywhere('/api/garage/line', { visit_id: v.body?.id, work_type: 'ac', parts: 10, labour: 0, vat: 0, what: 'test' });
  check('a garage line on a visit in it is refused', v.status === 200 && shut(gl), [v, gl]);

  const late = { ...bill, invoice_number: 'R-9', net: '10', vat: '0.5', description: 'Late bill' };
  const l0 = await post('entry', late);
  check('a late bill is offered the first open month', l0.status === 409 && l0.body.late_offer === true && l0.body.open_month === first(today), l0);
  const l1 = await save('entry', { ...late, late: true });
  const [row] = await q(`SELECT to_char(book_from,'YYYY-MM-DD') AS a, to_char(late_for,'YYYY-MM-DD') AS f, to_char(service_from,'YYYY-MM-DD') AS s FROM cost_entry WHERE id = $1`, [l1.body?.id]);
  check('…goes there, and keeps the month it belongs to', l1.status === 200 && row.a === first(today) && row.f === M && row.s === M, [l1, row]);
  check('a closed month\u2019s figures did not move', close((await statement()).operating_profit.value, s.operating_profit.value));

  check('reopening needs a reason', (await save('month/reopen', { month: M, why: '' })).status === 400);
  const o = await save('month/reopen', { month: M, why: 'A bill was typed wrong' });
  const h = await get(`/api/costs/missing?month=${M}`);
  check('reopened, with both events kept', o.status === 200 && h.closed === null && h.history.length === 2 && h.history[0].why === 'A bill was typed wrong', h.history);
  check('…and Operating Profit goes away again', (await statement()).operating_profit.value === null);
}

console.log('\n7. the settings are dated');
{
  const r = await save('setting', { key: 'second_person_above', value: '5000', why: 'Made up for a test' });
  check('the limit changes from today, in words', r.status === 200 && /from AED 1,000\.00 to AED 5,000\.00/.test(r.body.sentence), r);
  const old = await post('entry', { ...bill, bill_date: plus(today, -1), service_from: plus(today, -1), service_to: plus(today, -1), invoice_number: 'R-20' });
  const now = await post('entry', { ...bill, bill_date: today, service_from: today, service_to: today, invoice_number: 'R-21' });
  check('a bill is judged by the limit of its own day', old.body.needs_second === true && now.body.needs_second === false, [old.body.needs_second, now.body.needs_second]);
  check('by month and by fleet: the parts add up to the whole', await (async () => {
    const a = await get(`/api/finance/income-statement?from=${M0}&to=${E}&by=month`); const b = await get(`/api/finance/income-statement?from=${M}&to=${E}&by=fleet`);
    const sum = (rows, key, side) => rows.reduce((t, r) => t + (r[side].find((l) => l.key === key).value || 0), 0);
    return close(sum(a.by_month, 'office', 'operating_costs'), op(a, 'office').value) && close(sum(b.by_fleet, 'driver_pay', 'cost_of_revenue'), line(b, 'driver_pay').value);
  })());
  check('what the statement sends names no car', !/T1000\d/.test(JSON.stringify(await statement())));
}

m.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
