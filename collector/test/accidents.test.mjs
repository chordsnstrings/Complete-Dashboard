/* ACCIDENTS AND INSURANCE CLAIMS, through the real routes on the real schema.
   ─────────────────────────────────────────────────────────────────────────
   api/accident_routes.js, api/cost_routes.js, api/garage_routes.js,
   sql/schema_v169.sql, api/public/accident_model.js. Made-up people, plates,
   garages and insurers only.

   What it holds: money an insurer pays comes back to the car ONCE, by the cost
   book's own rules; a driver pays only when a second person decides, with a
   picture; the garage visit says what its accident says; nothing with money
   behind it can be cancelled away.

   REVERSIONS (each run 2026-12-25, failed as named, then put back; 72 passed
   with everything in place):
     accident_routes.js, the money written above zero → 57 passed, 15 failed;
     accident_routes.js, twice() always null → money is taken for a repair the
       insurer paid the garage for: 69 passed, 3 failed;
     garage_routes.js, notTwice()'s refusal out → the same from the visit's
       side, and the suite stops there;
     accident_routes.js, the payment number not looked up → 64 passed, 8 failed;
     accident_routes.js, the asker may decide → only the database still refuses,
       with no sentence: 71 passed, 1 failed;
     cost_routes.js, giveBack() without the accident's part → the driver keeps a
       charge that was undone: 70 passed, 2 failed;
     accident_routes.js, spread() out of the update → the visit keeps the old
       report number: 71 passed, 1 failed;
     accident_routes.js, bookDays() out → money goes into a closed month:
       70 passed, 2 failed. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { claimState, whoBears } from '../api/public/accident_model.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const close = (a, b) => a != null && Math.abs(Number(a) - Number(b)) < 0.005;

const pg = new PGlite();
await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const m = await mountAll(pg, {});
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const post = async (path, body, by = 'ahsan') => {
  const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, ...body }) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const cost = (path, body, by) => post(`/api/costs/${path}`, { ...body, dry_run: false }, by);

const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const ago = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
const at = (d, hm = '10:00') => `${d}T${hm}`;
await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2')`);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human')`);
await q(`INSERT INTO garage (id, name, kind, created_by) VALUES (1, 'Made Up Body Shop', 'body', 'ahsan')`);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const pdf = Buffer.from('%PDF-1.4 made up paper');
const receipt = async () => (await (await fetch(`http://127.0.0.1:${m.port}/api/ledger/receipt?by=ahsan`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: png })).json()).sha256;
const one = async (id) => (await get(`/api/accidents/one?id=${id}`));
const books = async (cat) => (await q(`SELECT count(*)::int AS n, coalesce(sum(gross),0)::float AS s FROM cost_entry WHERE category = $1`, [cat]))[0];

console.log('\n1. recording one');
let A;
{
  const base = { plate: 't 10001', happened_at: at(ago(40)), place: 'Sheikh Zayed Road', fault: 'not_at_fault', police_report: 'DXB-123/26', person_id: 1, what_happened: 'Hit from behind at a light' };
  let r = await post('/api/accidents/record', { ...base, plate: 'T99999' }); check('a plate that is not ours is refused', r.status === 404, r);
  r = await post('/api/accidents/record', { ...base, fault: '' }); check('the colour of the report must be said', r.status === 400 && /red, green, or not decided/.test(r.body.detail), r.body);
  r = await post('/api/accidents/record', { ...base, happened_at: `${ago(-3)}T10:00` }); check('not in the future', r.status === 400, r.body);
  r = await post('/api/accidents/record', { ...base, no_driver_why: 'It was parked' }); check('a driver and nobody driving cannot both be true', r.status === 400, r.body);
  r = await post('/api/accidents/record', { ...base, dry_run: true });
  check('a check writes nothing', r.status === 200 && r.body.id === null && (await q(`SELECT count(*)::int AS n FROM accident`))[0].n === 0, r.body);
  r = await post('/api/accidents/record', base); A = r.body.id; check('it is saved on the car, in its fleet', r.status === 200 && (await q(`SELECT fleet_id, plate FROM accident WHERE id = $1`, [A]))[0].fleet_id === 'ecosine', r.body);
  r = await post('/api/accidents/record', { ...base, police_report: 'dxb 123 26', happened_at: at(ago(9)) }); check('one police report is one accident, however it is typed', r.status === 409 && r.body.accident_id === A, r.body);
  r = await post('/api/accidents/record', { ...base, police_report: 'OTHER-1', happened_at: at(ago(40), '13:00') }); check('the same car the same day is a question', r.status === 409 && r.body.ask_duplicate === true, r.body);
  const d = await one(A);
  check('when, where, who, the report', d.accident.place === 'Sheikh Zayed Road' && d.accident.driver === 'Test Driver One' && d.accident.police_report === 'DXB-123/26' && d.accident.on_day === ago(40), d.accident);
  check('what is missing is said: the paper, a visit and a claim', ['paper', 'visit', 'claim'].every((c) => d.accident.todo.some((t) => t.code === c)), d.accident.todo);
  check('no cost and no claim is absent, not zero', d.accident.repair === null && d.accident.who_bears === null && d.accident.claim === null && d.accident.claim_state === 'none', d.accident);
}

console.log('\n2. the garage visit says what the accident says');
let V;
{
  let r = await post('/api/garage/visit', { plate: 'T10001', kind: 'maintenance', work_type: 'body', garage_id: 1, in_at: at(ago(38)), accident_id: A }); check('a maintenance visit is not an accident\u2019s', r.status === 400, r.body);
  r = await post('/api/garage/visit', { plate: 'T10002', kind: 'accident', work_type: 'body', garage_id: 1, in_at: at(ago(38)), accident_id: A }); check('nor another car\u2019s', r.status === 409, r.body);
  r = await post('/api/garage/visit', { plate: 'T10001', kind: 'accident', work_type: 'body', garage_id: 1, in_at: at(ago(38)), accident_id: A }); V = r.body.id;
  const v = (await get(`/api/garage/visit?id=${V}`)).visit;
  check('opened from the accident it has the driver, the report and the colour', r.status === 200 && v.driver_id === 1 && v.police_report === 'DXB-123/26' && v.fault === 'not_at_fault' && v.accident_id === A, v);
  r = await post('/api/garage/visit/update', { id: V, fault: 'at_fault' }); check('they are not changed on the visit', r.status === 409 && /changed on the accident/.test(r.body.detail) && r.body.accident_id === A, r.body);
  r = await post('/api/garage/visit/update', { id: V, driver_id: 2 }); check('nor is the driver', r.status === 409, r.body);
  r = await post('/api/garage/visit/update', { id: V, reason: 'Rear bumper' }); check('the rest of the visit still is', r.status === 200, r.body);
  r = await post('/api/accidents/update', { id: A, police_report: 'DXB-124/26' }); const v2 = (await get(`/api/garage/visit?id=${V}`));
  check('changed on the accident, the visit follows, in its own history', v2.visit.police_report === 'DXB-124/26' && v2.events.some((e) => e.field === 'police_report' && e.was === 'DXB-123/26' && e.note === 'From the accident'), v2.events);
  await post('/api/garage/line', { visit_id: V, work_type: 'body', description: 'Bumper', parts: '4000', labour: '2000', vat: '300' });
  const d = await one(A); check('the repair is the visit\u2019s own lines', close(d.accident.repair, 6300) && close(d.accident.who_bears.company, 6300) && !d.accident.todo.some((t) => t.code === 'visit'), d.accident);
}

console.log('\n3. the claim: asked, agreed, received');
const inc = async () => (await get(`/api/finance/income-statement?from=${today.slice(0, 7)}-01&to=${today}`)).operating_costs.lines.find((l) => l.key === 'vehicle');
let C1;
{
  let r = await post('/api/accidents/received', { id: A, amount: '6000', on: ago(1), reference: 'TT-1', no_proof_why: 'made up' }); check('money needs a claim to belong to', r.status === 400 && /claim/.test(r.body.detail), r.body);
  r = await post('/api/accidents/claim', { id: A, insurer: 'Made Up Insurance', whose: 'theirs', claim_number: 'CL-9', asked: '6300', asked_on: ago(17) }); check('the claim is opened with what was asked', r.status === 200, r.body);
  let d = await one(A); check('asked and unanswered: nobody owes a sum yet', d.accident.claim_state === 'asked' && d.accident.claim.owed === null && d.accident.todo.some((t) => t.code === 'answer' && /17 days/.test(t.text)), d.accident);
  check('the visit now names the insurer', (await get(`/api/garage/visit?id=${V}`)).visit.insurer === 'Made Up Insurance');
  r = await post('/api/accidents/received', { id: A, amount: '6000', on: ago(1), reference: 'TT-1', no_proof_why: 'made up' }); check('no money before an amount is agreed', r.status === 400 && /agreed first/.test(r.body.detail), r.body);
  await post('/api/accidents/claim', { id: A, agreed: '6000', agreed_on: ago(5) }); d = await one(A);
  check('agreed: that is what they owe', d.accident.claim_state === 'agreed' && close(d.accident.claim.owed, 6000) && close((await get('/api/accidents')).totals.owed, 6000), d.accident.claim);
  r = await post('/api/accidents/received', { id: A, amount: '6000.01', on: today, reference: 'TT-1', no_proof_why: 'made up' }); check('more than was agreed is refused', r.status === 400 && /agreed AED 6,000\.00/.test(r.body.detail), r.body);
  r = await post('/api/accidents/received', { id: A, amount: '4000', on: today, no_proof_why: 'made up' }); check('a payment needs its number', r.status === 400 && /transfer or cheque number/.test(r.body.detail), r.body);
  r = await post('/api/accidents/received', { id: A, amount: '4000', on: today, reference: 'TT-1' }); check('and a picture, or a reason for none', r.status === 400 && /picture/.test(r.body.detail), r.body);
  await cost('setting', { key: 'second_person_above', value: 5000, counts_from: `${today.slice(0, 7)}-01`, why: 'Made up for the test' });
  const before = await inc();
  r = await post('/api/accidents/received', { id: A, amount: '4000', on: today, reference: 'TT-1', no_proof_why: 'made up', dry_run: true });
  check('a check says what it would do, and writes nothing', r.status === 200 && r.body.cost_id === null && /lowers the cost of car T10001/.test(r.body.sentence) && (await books('insurance_received')).n === 0, r.body);
  r = await post('/api/accidents/received', { id: A, amount: '4000', on: today, reference: 'TT-1', no_proof_why: 'made up' }); C1 = r.body.cost_id;
  check('saved: one line below zero on that car', r.status === 200 && close((await books('insurance_received')).s, -4000) && (await q(`SELECT plate, fleet_id FROM cost_entry WHERE id = $1`, [C1]))[0].plate === 'T10001', r.body);
  const after = await inc(); check('the Income Statement\u2019s vehicle costs fall by the same amount', close(Number(after.value) - Number(before.value || 0), 4000), { before: before.value, after: after.value });
  d = await one(A); check('paid in part, and what is left is owed', d.accident.claim_state === 'part' && close(d.accident.claim.received, 4000) && close(d.accident.claim.owed, 2000) && close(d.accident.who_bears.company, 2300), d.accident.claim);
  r = await post('/api/accidents/received', { id: A, amount: '500', on: today, reference: 'tt 1', no_proof_why: 'made up' }); check('the same payment number is the same payment', r.status === 409 && /already recorded/.test(r.body.detail), r.body);
  r = await post('/api/accidents/received', { id: A, amount: '4000', on: today, reference: 'TT-2', no_proof_why: 'made up' }); check('…and over the agreed amount is refused before that', r.status !== 200, r.body);
  r = await post('/api/accidents/claim', { id: A, agreed: '3000' }); check('the amount agreed cannot fall under what arrived', r.status === 409, r.body);
}

console.log('\n4. the same money cannot count twice');
{
  let r = await post('/api/garage/visit/update', { id: V, who_pays: 'insurer' }); check('money received, the visit cannot also be the insurer\u2019s', r.status === 409 && /leave the cost twice/.test(r.body.detail), r.body);
  r = await cost('reverse', { id: C1, why: 'Entered on the wrong claim' }); check('it is undone in the cost book, by a second line', r.status === 200 && /second line of AED 4,000\.00/.test(r.body.sentence), r.body);
  let d = await one(A); check('undone there, it is gone here', d.accident.claim_state === 'agreed' && close(d.accident.claim.received, 0) && close(d.accident.claim.owed, 6000) && close(d.accident.who_bears.company, 6300) && d.accident.money[0].state === 'undone', d.accident.money);
  r = await post('/api/garage/visit/update', { id: V, who_pays: 'insurer' }); check('then the visit may say so', r.status === 200, r.body);
  d = await one(A); check('and the repair is not the company\u2019s cost', d.accident.repair === null && close(d.accident.paid_by_others, 6300), d.accident);
  r = await post('/api/accidents/received', { id: A, amount: '6000', on: today, reference: 'TT-3', no_proof_why: 'made up' }); check('nor can money be received for it as well', r.status === 400 && r.body.visit_id === V && /count it twice/.test(r.body.detail), r.body);
  await post('/api/garage/visit/update', { id: V, who_pays: 'company' });
}

console.log('\n5. above the limit, a second person');
{
  let r = await post('/api/accidents/received', { id: A, amount: '6000', on: today, reference: 'TT-1', no_proof_why: 'made up' }); const id = r.body.cost_id;
  check('the number of an undone payment is free again, and this one waits', r.status === 200 && r.body.needs_second === true, r.body);
  let d = await one(A); check('until then it is in no sum, and it is said', close(d.accident.claim.received, 0) && close(d.accident.claim.waiting, 6000) && d.accident.claim_state === 'agreed' && d.accident.todo.some((t) => t.code === 'second'), d.accident);
  r = await cost('approve', { id, answer: 'approve' }); check('not the person who entered it', r.status === 400, r.body);
  r = await cost('approve', { id, answer: 'approve' }, 'haseeb'); d = await one(A);
  check('a second person approves, and the claim is paid', r.status === 200 && d.accident.claim_state === 'paid' && close(d.accident.claim.owed, 0) && close(d.accident.who_bears.company, 300) && (await get('/api/accidents')).totals.claims_open === 0, d.accident);
}

console.log('\n6. a closed month');
{
  await post('/api/accidents/claim', { id: A, agreed: '7000' });
  const last = ago(Number(today.slice(8, 10)));                       // the last day of last month
  await q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES ($1::date, 'closed', 'ahsan')`, [`${last.slice(0, 7)}-01`]);
  {
    let r = await post('/api/accidents/received', { id: A, amount: '100', on: last, reference: 'TT-9', no_proof_why: 'made up' });
    check('money dated in a closed month is offered for the next', r.status === 409 && r.body.late_offer === true, r.body);
    r = await post('/api/accidents/received', { id: A, amount: '100', on: last, reference: 'TT-9', no_proof_why: 'made up', late: true });
    const [e] = await q(`SELECT to_char(book_from,'YYYY-MM-DD') AS b, to_char(late_for,'YYYY-MM-DD') AS l FROM cost_entry WHERE id = $1`, [r.body.cost_id]);
    check('and goes there, marked with its month', r.status === 200 && e.b === `${today.slice(0, 7)}-01` && e.l === `${last.slice(0, 7)}-01`, { r: r.body, e });
  }
}

console.log('\n7. the driver\u2019s part');
let B;
{
  let r = await post('/api/accidents/share', { id: A, amount: '100', why: 'Made up reason' }); check('a green report: the driver pays nothing', r.status === 400 && /not at fault/.test(r.body.detail), r.body);
  B = (await post('/api/accidents/record', { plate: 'T10002', happened_at: at(ago(6)), fault: 'at_fault', police_report: 'R-2', person_id: 2 })).body.id;
  const v = (await post('/api/garage/visit', { plate: 'T10002', kind: 'accident', work_type: 'body', garage_id: 1, in_at: at(ago(5)), accident_id: B })).body.id;
  await post('/api/garage/line', { visit_id: v, work_type: 'excess', description: 'Excess', parts: '2000', vat: '0' });
  check('red, and nobody has said: it is asked', (await one(B)).accident.todo.some((t) => t.code === 'ask'));
  r = await post('/api/accidents/share', { id: B, amount: '2500', why: 'Too fast' }); check('never more than it cost the company', r.status === 400 && /AED 2,000\.00/.test(r.body.detail), r.body);
  r = await post('/api/accidents/share', { id: B, amount: '1500', why: 'Too fast in the rain' }); const s = r.body.share_id; check('one person asks', r.status === 200, r.body);
  r = await post('/api/accidents/share', { id: B, amount: '10', why: 'Again' }); check('one question at a time', r.status === 409, r.body);
  check('asking writes nothing on his account', (await q(`SELECT count(*)::int AS n FROM driver_ledger`))[0].n === 0);
  const sha = await receipt();
  r = await post('/api/accidents/share/decide', { share_id: s, decision: 'charge', why: 'He agreed', receipt_sha: sha }); check('the same person cannot decide it', r.status === 400 && /Someone other/.test(r.body.detail), r.body);
  r = await post('/api/accidents/share/decide', { share_id: s, decision: 'charge', why: 'He agreed' }, 'haseeb'); check('and not without a picture of what he signed', r.status === 400 && /picture/.test(r.body.detail), r.body);
  r = await post('/api/accidents/share/decide', { share_id: s, decision: 'charge', why: 'He agreed', receipt_sha: sha }, 'haseeb'); const cid = r.body.cost_id;
  const [l] = await q(`SELECT person_id::int AS p, type_code, amount::float AS a, source_ref FROM driver_ledger ORDER BY id DESC LIMIT 1`);
  check('one line on his account and one on the car', r.status === 200 && l.p === 2 && l.type_code === 'damage' && close(l.a, 1500) && close((await books('accident_driver_share')).s, -1500), { l, r: r.body });
  let d = await one(B); check('who bears it adds up', close(d.accident.who_bears.repair, 2000) && close(d.accident.who_bears.driver, 1500) && close(d.accident.who_bears.company, 500), d.accident.who_bears);
  r = await post('/api/accidents/update', { id: B, person_id: 1 }); check('the driver cannot be changed under his charge', r.status === 409, r.body);
  r = await post('/api/accidents/void', { id: B, reason: 'Made up' }); check('nor the accident cancelled', r.status === 409 && /Money is recorded/.test(r.body.detail), r.body);
  r = await cost('reverse', { id: cid, why: 'He did not agree after all' }, 'haseeb');
  const sums = (await q(`SELECT sum(amount)::float AS s, count(*)::int AS n FROM driver_ledger WHERE person_id = 2`))[0];
  d = await one(B); check('undone: he is given it back, and the car bears it again', r.status === 200 && close(sums.s, 0) && sums.n === 2 && close(d.accident.who_bears.company, 2000) && d.accident.driver_share.given_back === true, { sums, d: d.accident.who_bears });
  r = await post('/api/accidents/share', { id: B, amount: '300', why: 'A smaller part' }); r = await post('/api/accidents/share/decide', { share_id: r.body.share_id, decision: 'company', why: 'First accident in a year' }, 'ahsan');
  check('the company pays: nothing is written', r.status === 200 && (await q(`SELECT count(*)::int AS n FROM driver_ledger`))[0].n === 2 && (await one(B)).accident.driver_share.decision === 'company', r.body);
}

console.log('\n8. papers');
{
  const send = (kind, bytes, type, id = A) => fetch(`http://127.0.0.1:${m.port}/api/accidents/attachment?accident=${id}&kind=${kind}&name=paper&by=ahsan`, { method: 'POST', headers: { 'content-type': type }, body: bytes }).then(async (r) => ({ status: r.status, body: await r.json() }));
  let r = await send('police_report', pdf, 'image/png'); check('a file is what its bytes say it is', r.status === 400, r.body);
  r = await send('police_report', pdf, 'application/pdf'); check('the police report is kept', r.status === 200 && (await one(A)).accident.report_held === true, r.body);
  const back = await fetch(`http://127.0.0.1:${m.port}/api/accidents/attachment?accident=${A}&sha256=${r.body.sha256}`);
  check('and comes back as it was sent', back.status === 200 && Buffer.from(await back.arrayBuffer()).equals(pdf) && back.headers.get('content-security-policy').includes('sandbox'));
  check('a file of another accident is not found here', (await fetch(`http://127.0.0.1:${m.port}/api/accidents/attachment?accident=${B}&sha256=${r.body.sha256}`)).status === 404);
}

console.log('\n9. cancelling, and accident visits nobody recorded');
{
  let r = await post('/api/accidents/void', { id: B, reason: 'Recorded twice' }); const d = await one(B);
  check('with nothing owed on it, it can be cancelled, and stays readable', r.status === 200 && d.accident.voided.reason === 'Recorded twice' && (await get('/api/accidents')).totals.accidents === 1, r.body);
  const loose = (await get('/api/accidents')).visits_without;
  check('its garage visit asks for its accident again', loose.length === 1 && loose[0].plate === 'T10002', loose);
  r = await post('/api/accidents/record', { plate: 'T10002', happened_at: at(ago(6)), fault: 'undecided', visit_id: loose[0].id });
  check('recorded from the visit, the two are one', r.status === 200 && (await one(r.body.id)).accident.visits.length === 1 && (await get('/api/accidents')).visits_without.length === 0, r.body);
  check('a police report is not demanded, only asked for', (await one(r.body.id)).accident.todo.some((t) => t.code === 'report'));
}

console.log('\n10. where a claim stands, worked out');
{
  const c = (x) => ({ asked: null, agreed: null, refused_on: null, ...x });
  check('each step', [claimState(null).code, claimState(c({})).code, claimState(c({ asked: 5 })).code, claimState(c({ asked: 5, agreed: 4 })).code, claimState(c({ agreed: 4 }), 1).code, claimState(c({ agreed: 4 }), 4).code, claimState(c({ asked: 5, refused_on: 'x' })).code].join() === 'none,to_send,asked,agreed,part,paid,refused');
  check('nobody owes what was only asked', claimState(c({ asked: 5 })).owed === null && claimState(c({ agreed: 4 }), 1).owed === 3);
  check('no repair and no money is no sum', whoBears({}) === null);
  /* Reverted (repair ?? 0): the insurer's money on a car with no bill entered
     yet read as a profit of the whole amount; 72 passed, 1 failed. */
  check('money received with no repair bill: what the company bears is not known, never below zero', whoBears({ insurer: 10 }).company === null && whoBears({ insurer: 10 }).repair === null && whoBears({ repair: 0, insurer: 10 }).company === -10);
}

m.close?.(); await pg.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
