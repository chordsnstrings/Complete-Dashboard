/* WHAT PEOPLE DO WITH A CASE, AND THE MONEY (api/unbooked_routes.js,
   api/unbooked_sql.js), over the real schema and the real handlers.
   ─────────────────────────────────────────────────────────────────────────
   REVERSIONS (each run on 2026-12-25, each failed as named, then put back):
     unbooked_sql.js, `WHERE NOT c.choose_one` out of the amount → "its money
       leaves the figure until somebody chooses";
     unbooked_sql.js, `m.kind = 'received'` out of it → a write-off lowers it;
     unbooked_routes.js, the second_person_aed test out → "the one who agreed
       it does not take the money";
     unbooked_routes.js, monthClosed() answering null → "a closed month";
     unbooked_routes.js, notBooked() out of `agree` → "agreeing is refused the
       moment a booking covers the trip";
     unbooked_routes.js, the `blocked` test out of `agree` → "no amount, no
       second question";
     unbooked_routes.js, the ask_by_text test out → "asking by text is off";
     unbooked_routes.js, `rollback: dry` → false → "a preview leaves nothing". */
import { kit, checker } from './unbooked_kit.mjs';
import { mountAll } from './mount.mjs';
import { unbookedCasesRun } from '../src/unbooked_cases.js';
import { recoveredReceived, recoveredByPerson } from '../api/unbooked_sql.js';

const { check, done } = checker();
const k = await kit();
const { q, day, at, today } = k;
let as = null;
const m = await mountAll(k.pg, { pre: (app) => app.use((req, _r, next) => { if (as) req.fm = as; next(); }) });
const get = async (p) => (await m.get(p));
const post = async (p, b, by = 'ahsan') => {
  const r = await fetch(`http://127.0.0.1:${m.port}/api/unbooked/${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...b }) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const diff = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i += 1; return `${a.slice(Math.max(0, i - 80), i + 80)}  ≠  ${b.slice(Math.max(0, i - 80), i + 80)}`; };
const step = (id, s, b = {}, by = 'ahsan') => post('case/step', { case_id: id, step: s, ...b }, by);
const row = async (id) => (await q(`SELECT * FROM unbooked_case WHERE id = $1`, [id]))[0];

const one = await k.driver('Test Driver One', 'acc-1');
const two = await k.driver('Test Driver Two', 'acc-2');
await k.collected('uber');
await k.cell(25.1, 55.2, 'Area One'); await k.cell(25.2, 55.3, 'Area Two');
await k.rule('start_day', day(20));
/* Eight journeys on eight cars, all by Test Driver One; strong but the last two. */
const cars = ['T30001', 'T30002', 'T30003', 'T30004', 'T30005', 'T30006', 'T30007', 'T30008'];
for (const [i, p] of cars.entries()) {
  await k.booking(p, at(3, '08:00'), at(3, '08:30'), { account: 'acc-1', name: 'Test Driver One' });
  await k.booking(p, at(3, '12:00'), at(3, '12:30'), { account: 'acc-1', name: 'Test Driver One' });
  await k.journey(p, at(3, '09:30'), at(3, '10:05'), { gap: 55, source: i >= 6 ? 'fms_trip' : 'fms_live' });
}
for (let i = 0; i < 12; i += 1) await k.booking('T39999', at(20, '20:00'), at(20, '20:40'), { km: 18, price: 100 + i * 10 });
const run = () => unbookedCasesRun({ q, from: at(6, '00:00'), to: new Date().toISOString() });
await run();
const ids = Object.fromEntries((await q(`SELECT id::int AS id, plate FROM unbooked_case`)).map((r) => [r.plate, r.id]));
const C = cars.map((p) => ids[p]);
const [sha] = await q(`INSERT INTO driver_ledger_receipt (sha256, content_type, bytes, byte_len, uploaded_by, expires_on) VALUES (repeat('a', 64), 'image/jpeg', '\\xffd8ff'::bytea, 3, 'ahsan', now()::date + 365) RETURNING sha256`);
const PHOTO = sha.sha256;

console.log('\n1. the list');
{
  const { status, body } = await get('/api/unbooked/cases');
  check('it answers, strong cases first', status === 200 && body.rows.length === 8 && body.rows.slice(0, 6).every((r) => r.grade === 'strong') && body.rows[7].grade === 'possible', body);
  check('the counts are of every open case', body.counts.review === 8 && body.counts.open === 8 && body.counts.waiting === 0 && body.counts.oldest_days === 0, body.counts);
  const r = body.rows[0];
  check('a row says who, where, how far, and what it usually pays as a range', r.driver === 'Test Driver One' && r.driver_id === one && r.from === 'Area One' && r.to === 'Area Two' && r.km === 18 && r.est_low === 127.5 && r.est_high === 182.5 && r.est_bookings === 12, r);
  check('no amount is on a case nobody has decided', r.agreed === null && r.still === null);
  const c = (await get(`/api/unbooked/case?id=${C[0]}`)).body;
  check('one case gives its evidence and history', c.evidence.driver.tier === 'bracketed' && c.events.length === 1 && c.money.length === 0 && c.step === 'found', c);
  check('a case that is not there is a 404 in words', (await get('/api/unbooked/case?id=99999')).status === 404 && (await get('/api/unbooked/case?id=abc')).status === 400);
  check('the other fleet sees none of them', (await get('/api/unbooked/cases?fleet=egari')).body.rows.length === 0 && (await get(`/api/unbooked/case?id=${C[0]}&fleet=egari`)).status === 404);
  check('before any money: absent, not nought', (await recoveredReceived(q, { from: day(30), to: today })).amount === null);
}

console.log('\n2. the steps, in their order');
{
  check('nobody named, nothing recorded', (await step(C[0], 'ask', {}, 'someone')).status === 400);
  check('an amount cannot be agreed before he has answered', (await step(C[0], 'agree', { amount: 70, way: 'cash' })).status === 409);
  const weakAsk = await step(C[6], 'ask');
  check('with one test failed, somebody looks before the driver is asked', weakAsk.status === 409 && /look at it before/.test(weakAsk.body.detail), weakAsk);
  check('after a look he can be asked', (await step(C[6], 'look')).status === 200 && (await step(C[6], 'ask')).status === 200 && (await row(C[6])).status === 'asked');
  const t = await step(C[0], 'ask', { how: 'text' });
  check('asking by text is off, and says so', t.status === 409 && /switched off, so nothing was sent/.test(t.body.detail), t);
  check('nothing is waiting to be sent', (await q(`SELECT 1 FROM sms_outbox`)).length === 0);
  await step(C[0], 'ask'); await step(C[0], 'answer', { answer: 'paid', note: 'Seventy in cash' });
  check('his answer is on the case', (await row(C[0])).status === 'answered' && (await row(C[0])).answer_note === 'Seventy in cash');
  for (const bad of [{ amount: '', way: 'cash' }, { amount: '0', way: 'cash' }, { amount: '-5', way: 'cash' }, { amount: '70.005', way: 'cash' }, { amount: '70', way: 'iou' }]) {
    check(`agreeing ${JSON.stringify(bad)} is refused`, (await step(C[0], 'agree', bad)).status === 400);
  }
  const ok = await step(C[0], 'agree', { amount: '150.00', way: 'cash' });
  check('the agreed amount is what the person typed', ok.status === 200 && Number((await row(C[0])).agreed_aed) === 150 && /counts when the money arrives/.test(ok.body.say), ok);
  await step(C[1], 'ask'); await step(C[1], 'answer', { answer: 'paid' });
  const low = await step(C[1], 'agree', { amount: '20', way: 'cash' });
  check('far below what such a trip pays is allowed, and said', low.status === 200 && /far below/.test(low.body.warning), low);
  const events = (await q(`SELECT what FROM unbooked_case_event WHERE case_id = $1 ORDER BY id`, [C[0]])).map((e) => e.what).join();
  check('every step is one line of history', events === 'opened,asked,answered,agreed', events);
  const { body } = await get('/api/unbooked/cases?show=agreed');
  check('they are in the agreed list, waiting for money', body.rows.length === 2 && body.counts.to_receive === 2 && body.counts.review === 5 && body.counts.waiting === 1, body.counts);
}

console.log('\n3. "not me" stops everything');
{
  await step(C[2], 'ask'); await step(C[2], 'answer', { answer: 'not_me' });
  check('no amount, no second question', (await step(C[2], 'agree', { amount: 90, way: 'cash' })).status === 409 && (await step(C[2], 'ask')).status === 409);
  check('naming a driver needs a reason', (await step(C[2], 'name', { person_id: two })).status === 400);
  const r = await step(C[2], 'name', { person_id: two, note: 'He had the car that morning' });
  const c = await row(C[2]);
  check('a person names the driver, and he is asked afresh', r.status === 200 && Number(c.person_id) === two && c.person_how === 'person' && c.status === 'reviewed' && !c.blocked && c.answer === null, c);
  check('the evidence still says whom the app named', c.evidence.driver.person_id === one || c.evidence.driver.name === 'Test Driver One', c.evidence.driver);
}

console.log('\n4. not a paid trip');
{
  check('a reason from the list is needed', (await step(C[3], 'refuse', { why: 'because' })).status === 400);
  check('"other" needs words', (await step(C[3], 'refuse', { why: 'other' })).status === 400);
  check('it closes', (await step(C[3], 'refuse', { why: 'company' })).status === 200 && (await row(C[3])).status === 'refused');
  check('the one who closed it cannot open it again', (await step(C[3], 'reopen', { note: 'He says it was paid' })).status === 409);
  check('somebody else can, with a reason', (await step(C[3], 'reopen', {}, 'haseeb')).status === 400 && (await step(C[3], 'reopen', { note: 'He says it was paid' }, 'haseeb')).status === 200 && (await row(C[3])).status === 'reviewed');
  await step(C[3], 'refuse', { why: 'company' });
}

console.log('\n5. the money');
const cash = { case_id: null, amount: '100', way: 'cash', received_on: today, receipt_no: 'R-1', proof_sha: PHOTO, dry_run: false };
{
  const before = (await q(`SELECT count(*)::int AS n FROM driver_ledger`))[0].n;
  const dry = await post('money', { ...cash, case_id: C[0], dry_run: undefined });
  check('without being told to save, it only previews', dry.status === 200 && dry.body.dry_run === true && dry.body.id === null && dry.body.effect.recovered_before === 0 && dry.body.effect.recovered_after === 100 && dry.body.still === 50, dry);
  check('a preview leaves nothing behind', (await q(`SELECT count(*)::int AS n FROM driver_ledger`))[0].n === before && (await q(`SELECT 1 FROM unbooked_money`)).length === 0);
  check('no agreed amount, no money', (await post('money', { ...cash, case_id: C[4] })).status === 409);
  check('more than was agreed is refused, with what is left', /Only AED 150.00 is still to come/.test((await post('money', { ...cash, case_id: C[0], amount: '150.01' })).body.detail));
  check('cash needs its photo', (await post('money', { ...cash, case_id: C[0], proof_sha: '' })).status === 400 && /did not arrive/.test((await post('money', { ...cash, case_id: C[0], proof_sha: 'b'.repeat(64) })).body.detail));
  check('a bank payment needs its reference', (await post('money', { ...cash, case_id: C[0], way: 'bank' })).status === 400);
  check('from his pay needs his agreement', (await post('money', { ...cash, case_id: C[0], way: 'from_pay' })).status === 400);
  check('not in the future, and not before the trip', (await post('money', { ...cash, case_id: C[0], received_on: day(-1) })).status === 400 && (await post('money', { ...cash, case_id: C[0], received_on: day(4) })).status === 400);
  const r = await post('money', { ...cash, case_id: C[0] });
  check('it is saved', r.status === 200 && r.body.id > 0 && r.body.received === 100 && r.body.still === 50, r);
  const [l] = await q(`SELECT * FROM driver_ledger ORDER BY id DESC LIMIT 1`);
  check('one entry on the driver’s account, in a book of its own', l.book === 'unbooked' && l.type_code === 'unbooked_fare' && Number(l.amount) === -100 && Number(l.person_id) === one && l.source_ref === `case:${C[0]}` && l.receipt_sha === PHOTO, l);
  check('the same money again the same day is asked about', (await post('money', { ...cash, case_id: C[0], amount: '100' })).status === 409);
  const dup = await post('money', { ...cash, case_id: C[0], amount: '25' }); const again = await post('money', { ...cash, case_id: C[0], amount: '25' });
  check('a second payment of one size is a question, and then allowed', dup.status === 200 && again.status === 409 && again.body.duplicate === true && (await post('money', { ...cash, case_id: C[0], amount: '25', again: true })).status === 200, again);
  check('nothing more is to come', (await post('money', { ...cash, case_id: C[0], amount: '1' })).status === 409);
  check('THE figure: what arrived, by person and window', (await recoveredReceived(q, { from: today, to: today })).amount === 150 && (await recoveredReceived(q, { personId: one, from: day(9), to: today })).amount === 150
    && (await recoveredReceived(q, { personId: two, from: day(9), to: today })).amount === 0 && (await recoveredReceived(q, { from: day(9), to: day(1) })).amount === 0);
  check('the same, a person a row', JSON.stringify(await recoveredByPerson(q, { from: today, to: today })) === JSON.stringify([{ person_id: one, amount: 150, trips: 1 }]));
}

console.log('\n6. cash in hand does not move');
{
  const w = `from=${day(9)}&to=${today}`;
  const exposure = (await get(`/api/ledger/exposure?${w}`)).body;
  const where = (await get(`/api/money/where?${w}`)).body;
  /* All but the date of the last entry on his account, which is this one's. */
  const all = (w1, e1) => JSON.stringify([w1.places, w1.collect, w1.top, e1?.totals || e1]).replace(/"last_entry":("[^"]*"|null)/g, '');
  const plain = all(where, exposure);
  await q('BEGIN'); await q(`ALTER TABLE unbooked_money DISABLE TRIGGER USER`); await q(`ALTER TABLE driver_ledger DISABLE TRIGGER USER`);
  await q(`DELETE FROM unbooked_money`); await q(`DELETE FROM driver_ledger_audit`); await q(`DELETE FROM driver_ledger WHERE book = 'unbooked'`);
  const without = (await get(`/api/money/where?${w}&_=1`)).body; const ex2 = (await get(`/api/ledger/exposure?${w}&_=1`)).body;
  await q('ROLLBACK');
  check('every place on Where the money is, and what each driver holds, is the same with and without it', plain === all(without, ex2) && plain.length > 200, diff(plain, all(without, ex2)));
  check('it is beside that statement, in words', where.recovered_trips.value === 150 && where.recovered_trips.to_come === 20, where.recovered_trips);
}

console.log('\n7. the Income Statement');
{
  const w = `from=${day(9)}&to=${today}`;
  const s = (await get(`/api/finance/income-statement?${w}`)).body;
  check('a line of its own with what arrived, never the estimate or the agreed amount', s.recovered_trips.value === 150 && s.recovered_trips.trips === 1, s.recovered_trips);
  check('Gross Revenue and Net Revenue do not contain it', !s.by_platform.some((b) => (b.gross_revenue || 0) === 150) && (s.net_revenue == null || Math.abs(s.net_revenue - s.by_platform.reduce((a, b) => a + (b.net_revenue || 0), 0)) < 0.01), s);
  check('what is agreed and not here is in words only', /AED 20.00, which is not revenue/.test(s.recovered_trips.note), s.recovered_trips.note);
  const u = (await get(`/api/finance/income-statement?${w}&platform=uber`)).body.recovered_trips;
  check('one platform: absent, because it was booked on none', u.value === null && /no platform/.test(u.absent_reason), u);
  check('one fleet: its own', (await get(`/api/finance/income-statement?${w}&fleet=egari`)).body.recovered_trips.value === 0 && (await get(`/api/finance/income-statement?${w}&fleet=ecosine`)).body.recovered_trips.value === 150);
  check('a window before it arrived has none', (await get(`/api/finance/income-statement?from=${day(9)}&to=${day(1)}`)).body.recovered_trips.value === 0);
}

console.log('\n8. a second person');
{
  check('the one who agreed it cannot write it off', (await post('money', { case_id: C[1], kind: 'written_off', amount: '20', note: 'He left', dry_run: false })).status === 409);
  check('a write-off needs a reason', (await post('money', { case_id: C[1], kind: 'written_off', amount: '20', dry_run: false }, 'haseeb')).status === 400);
  const w = await post('money', { case_id: C[1], kind: 'written_off', amount: '20', note: 'He left the company', dry_run: false }, 'haseeb');
  check('somebody else can, and it is not revenue', w.status === 200 && w.body.still === 0 && (await recoveredReceived(q, { from: today, to: today })).amount === 150, w);
  check('a write-off is not on the driver’s account', (await q(`SELECT count(*)::int AS n FROM driver_ledger WHERE source_ref = $1`, [`case:${C[1]}`]))[0].n === 0);
  await k.rule('second_person_aed', 100);
  await step(C[4], 'ask'); await step(C[4], 'answer', { answer: 'paid' }); await step(C[4], 'agree', { amount: '160', way: 'bank' });
  const big = { case_id: C[4], amount: '160', way: 'bank', bank_ref: 'REF-1', received_on: day(1), dry_run: false };
  const r = await post('money', big);
  check('above the limit, the one who agreed it does not take the money', r.status === 409 && /somebody else/.test(r.body.detail), r);
  check('somebody else does', (await post('money', big, 'hossam')).status === 200);
}

console.log('\n9. undoing, and a closed month');
{
  const [e] = await q(`SELECT id::int AS id, ledger_id FROM unbooked_money WHERE case_id = $1`, [C[4]]);
  check('an undo needs a reason', (await post('money/undo', { money_id: e.id, dry_run: false })).status === 400);
  const u = await post('money/undo', { money_id: e.id, note: 'Wrong driver', dry_run: false });
  check('the opposite entry, on the same day', u.status === 200 && u.body.day === day(1) && u.body.still === 160, u);
  const l = await q(`SELECT type_code, amount::float AS amount, effective_on::text AS d, reverses_id FROM driver_ledger WHERE source_ref = $1 ORDER BY id`, [`case:${C[4]}`]);
  check('both lines stand on his account and add to nothing', l.length === 2 && l[0].amount + l[1].amount === 0 && l[1].type_code === 'unbooked_fare_undo' && String(l[1].reverses_id) === String(e.ledger_id) && l[1].d === day(1), l);
  check('it cannot be undone twice', (await post('money/undo', { money_id: e.id, note: 'Again', dry_run: false })).status === 409);
  check('the figure is back', (await recoveredReceived(q, { from: day(9), to: today })).amount === 150);
  check('the same money can be recorded again after an undo', (await post('money', { case_id: C[4], amount: '160', way: 'bank', bank_ref: 'REF-1', received_on: day(1), dry_run: false }, 'hossam')).status === 200);
  /* The month lock belongs to the company costs module; its table is read when it is there. */
  await q(`CREATE TABLE period_lock_event (id bigserial PRIMARY KEY, month date NOT NULL, action text NOT NULL, by_whom text NOT NULL, at timestamptz NOT NULL DEFAULT now(), why text)`);
  await step(C[5], 'ask'); await step(C[5], 'answer', { answer: 'paid' }); await step(C[5], 'agree', { amount: '80', way: 'bank' });
  const pay = { case_id: C[5], amount: '80', way: 'bank', bank_ref: 'REF-2', received_on: today, dry_run: false };
  await q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES (date_trunc('month', $1::date), 'closed', 'shohaib')`, [today]);
  const shut = await post('money', pay, 'hossam');
  check('a closed month takes no money, and says which month', shut.status === 409 && /is closed/.test(shut.body.detail), shut);
  await q(`INSERT INTO period_lock_event (month, action, by_whom, why) VALUES (date_trunc('month', $1::date), 'reopened', 'shohaib', 'test')`, [today]);
  check('opened again, it does', (await post('money', pay, 'hossam')).status === 200);
}

console.log('\n10. a booking turns up');
{
  /* On an agreed, paid case. */
  const id = await k.booking('T30001', at(3, '09:30'), at(3, '10:05'), { account: 'acc-1', name: 'Test Driver One', price: 60 });
  await q(`UPDATE occupancy_segment SET verdict = 'authorized', matched_platform = 'uber', matched_trip_id = $1 WHERE plate = 'T30001'`, [id]);
  await run();
  const r = await recoveredReceived(q, { from: day(9), to: today });
  check('its money leaves the figure until somebody chooses: the trip is not in twice', r.amount === 240 && r.held === 150, r);
  const mm = (await get(`/api/unbooked/month?month=${day(3).slice(0, 7)}`)).body;
  check('nor is it in the month’s totals, and the page can say what is left out', mm.money.waiting_for_a_choice.trips === 1 && mm.money.waiting_for_a_choice.agreed > 0
    && !mm.by_driver.some((d) => d.agreed > mm.money.agreed) && Math.round(mm.by_driver.reduce((a, d) => a + d.agreed, 0) * 100) === Math.round(mm.money.agreed * 100)
    && mm.money.trips === mm.journeys.confirmed - 1 && mm.journeys.adds_up, mm.money);
  const list = (await get('/api/unbooked/cases?show=decide')).body;
  check('it is in the list to decide', list.rows.some((x) => x.id === C[0] && x.choose_one) && list.counts.choose_one === 1, list.counts);
  check('no more money can be taken on it', (await post('money', { ...cash, case_id: C[0], amount: '1' })).status === 409);
  check('the booking cannot be kept while money is on the case', (await step(C[0], 'choose', { keep: 'booking', note: 'Same rider' })).status === 409);
  check('a choice needs a reason', (await step(C[0], 'choose', { keep: 'trip' })).status === 400);
  check('kept as another trip: the money counts again', (await step(C[0], 'choose', { keep: 'trip', note: 'Two different riders' })).status === 200 && (await recoveredReceived(q, { from: day(9), to: today })).amount === 390);
  await run();
  check('and the next pass does not ask again', (await row(C[0])).choose_one === false && (await row(C[0])).status === 'confirmed');
  for (const e of await q(`SELECT x.id::int AS id FROM unbooked_money x WHERE x.case_id = $1 AND x.reverses_id IS NULL`, [C[0]])) await post('money/undo', { money_id: e.id, note: 'It was the booking after all', dry_run: false });
  await q(`UPDATE unbooked_case SET choose_one = true, chosen_at = NULL WHERE id = $1`, [C[0]]);
  check('with the money undone, the booking can be kept', (await step(C[0], 'choose', { keep: 'booking', note: 'Same rider' })).status === 200 && (await row(C[0])).status === 'explained');
  check('and the trip is in the figures once, as the booking', (await recoveredReceived(q, { from: day(9), to: today })).amount === 240);
  /* Before the matcher has run again: the server asks for itself. */
  await step(C[6], 'answer', { answer: 'paid' });
  await k.booking('T30007', at(3, '09:30'), at(3, '10:05'), { account: 'acc-1', name: 'Test Driver One', price: 60 });
  const late = await step(C[6], 'agree', { amount: '90', way: 'cash' });
  check('agreeing is refused the moment a booking covers the trip', late.status === 409 && /already in our figures/.test(late.body.detail), late);
}

console.log('\n11. the month adds up');
{
  const mth = at(3, '09:30').slice(0, 7);
  const s = (await get(`/api/unbooked/month?month=${mth}`)).body;
  const j = s.journeys;
  check('found is every line under it', j.adds_up && j.found === j.explained + j.set_aside + j.refused + j.confirmed + j.open && j.found === 8, j);
  check('the money is agreed = received + written off + still to come', Math.abs(s.money.agreed - s.money.received - s.money.written_off - s.money.still) < 0.005 && s.money.agreed === 260 && s.money.written_off === 20 && s.money.written_off_cases === 1, s.money);
  check('the drivers add up to the same', Math.abs(s.by_driver.reduce((a, r) => a + r.agreed, 0) - s.money.agreed) < 0.005 && s.by_driver.reduce((a, r) => a + r.confirmed, 0) === j.confirmed, s.by_driver);
  check('false alarms are refused out of answered', s.false_alarms.refused === 1 && s.false_alarms.answered === 1 + j.confirmed && s.false_alarms.pct === Math.round(1000 / (1 + j.confirmed)) / 10, s.false_alarms);
  check('no seat reading reached us: nothing is given per car watched, and the cars are named', s.watched.cars === 0 && s.watched.per_100_car_days === null && s.watched.not_watched.some((c) => c.plate === 'T30001'), s.watched);
  check('what arrived is the Income Statement’s own figure', s.arrived.amount === (await get(`/api/finance/income-statement?from=${s.from}&to=${s.to}`)).body.recovered_trips.value, s.arrived);
  check('a refused case is not held against anybody', !s.look_first.drivers.some((d) => d.driver_id === two) && s.look_first.drivers.every((d) => d.hours === null && d.per_100_hours === null), s.look_first);
  check('a month that is not one is refused', (await get('/api/unbooked/month?month=2026-13')).status === 400);
}

console.log('\n12. places, rules, and the cash desk');
{
  check('a pin outside the Emirates is refused', (await post('place', { kind: 'yard', name: 'Yard A', lat: 55.2, lng: 25.1 })).status === 400);
  const p = await post('place', { kind: 'housing', name: 'House A', lat: 25.1, lng: 55.2, radius_m: 150 });
  check('a place is added', p.status === 200 && (await get('/api/unbooked/setup')).body.places.some((x) => x.id === p.body.id && x.name === 'House A'), p);
  check('and retired, not deleted', (await post('place', { remove: p.body.id })).status === 200 && (await q(`SELECT retired_by FROM known_place`))[0].retired_by === 'ahsan' && !(await get('/api/unbooked/setup')).body.places.some((x) => x.id === p.body.id));
  check('a rule cannot start in the past, and needs a reason', (await post('rule', { code: 'min_km', value: 6, from_day: day(1), note: 'Fewer' })).status === 400 && (await post('rule', { code: 'min_km', value: 6 })).status === 400);
  const r = await post('rule', { code: 'min_km', value: 6, from_day: day(-5), note: 'Fewer false alarms' });
  const s = (await get('/api/unbooked/setup')).body.rules;
  check('a new value waits for its day; the page says which figures nobody has set', r.status === 200 && s.find((x) => x.code === 'min_km').value === 4 && s.find((x) => x.code === 'min_km').assumed && !s.find((x) => x.code === 'start_day').assumed && s.find((x) => x.code === 'min_km').history.length === 1, s);
  const list = (await get('/api/unbooked/to-receive')).body;
  check('the cash desk gets what it needs and nothing of why', list.rows.every((x) => x.still > 0) && !/evidence|grade|named_by|km/.test(JSON.stringify(list)), list);
}

console.log('\n13. with the switch on');
{
  await k.rule('ask_by_text', 'on');
  await q(`INSERT INTO driver_compliance (platform, fleet_id, driver_ext_id, phone) VALUES ('uber','ecosine','acc-2','+971500000001')`);
  const id = C[2];
  const r = await step(id, 'ask', { how: 'text' });
  const o = await q(`SELECT kind, status, dedupe_key, person_id::int AS person_id, detail FROM sms_outbox`);
  check('one text waits for the sender, for the driver a person named', r.status === 200 && o.length === 1 && o[0].status === 'queued' && o[0].person_id === two && o[0].detail.case_id === id, [r, o]);
  check('off again, nothing more is queued', (await k.rule('ask_by_text', 'off'), (await step(id, 'ask', { how: 'text' })).status === 409));
}
void as; void run;
done();
