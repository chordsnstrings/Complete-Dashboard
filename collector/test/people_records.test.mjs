/* PEOPLE BETWEEN TWO HR LISTS: A RENEWED PAPER, LEAVE THAT IS ASKED FOR, A NOTE,
   THE OFFICE. The real routes over a real schema (PGlite), with a made-up HR
   export through the real import.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md) P9, P12, P13, P14 and P24, 2026-12-28. What is held
   here: the later of two dates of a paper counts wherever a date is read, and
   HR's next list cannot put an older one back; days that are only asked for
   change nobody's pay or leave; a second person answers; nobody is told why a
   driver is away who may not read it; nothing is deleted.

   Taken out 2026-12-28, each watched to fail: paperThatCounts() answering HR's
   date always (eleven checks of sections 1 and 2, then the suite stops); the
   days away written at the moment of asking (six checks of section 4, then it
   stops); the rule that whoever asked may not approve (one); the table of papers
   left out of src/pay/fold.js (one); the typed date in the plan of the day
   (api/playbook_routes.js, one). */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { hrExport, person, D } from './hr_workbook.mjs';
import { clearPersonMapCache } from '../api/person_map.js';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLE } from '../api/public/access_model.js';
import { subjectsFor, liftForRoles } from '../api/access/shape.js';
import { followPayFold } from '../src/pay/fold.js';
import { awayBetween } from '../api/away.js';
import { todoItems } from '../api/hr_todo.js';
import { readFacts } from '../src/pay/facts.js';
import { dubaiIso } from '../src/util.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const today = dubaiIso(); const day = (n) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
process.env.PAY_BY_DRIVER = 'practice';

const db = new PGlite(); await applySchema(db); const q = async (t, v = []) => (await db.query(t, v)).rows;
/* The door of the drivers' own page is tested in test/driver_door.test.mjs.
   Here a header says who came through it. */
const asDriver = { page: { setting: { answer_days: 3, answers_by: 'ahsan' }, practice: true } };
const { port } = await mountAll(db, { pre: (app) => app.use((req, _res, next) => { const id = req.get('x-test-driver'); if (id) { req.driverDoor = asDriver; req.driver = { person_id: Number(id), name: `Test Driver ${id}` }; } next(); }) });
const base = `http://127.0.0.1:${port}`;
const get = async (p, h = {}) => { const r = await fetch(`${base}${p}${p.includes('?') ? '&' : '?'}_=${Math.random()}`, { headers: h }); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (p, body, h = {}) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const says = (r) => `${r.body?.error || ''} ${r.body?.detail || ''} ${r.body?.sentence || ''}`;

await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two'), (3, 'Test Driver Three'), (4, 'Test Driver Four'), (5, 'Test Driver Five'), (6, 'Test Driver Six'), (7, 'Test Driver Seven')`);
for (const i of [1, 2, 3, 4, 5, 6, 7]) {
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('yango', $1, $2, 'test')`, [`y-${i}`, i]);
  await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id, full_name, state) VALUES ('yango', $1, $2, $3, 'working')`, [`y-${i}`, i % 2 ? 'ecosine' : 'egari', `Test Driver ${i}`]);
  await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, set_by) VALUES ($1, 'company', 'commissioned', '2025-01-01', 'ahsan')`, [i]);
  if (i < 7) await q(`INSERT INTO work_fact (person_id, kind, from_day, amount, note, entered_by, approved_by, approved_at) VALUES ($1, 'joined', $2::date, NULL, 'contract', 'ahsan', 'haseeb', now()), ($1, 'leave_left', '2026-11-30', 20, 'The HR sheet', 'ahsan', 'haseeb', now())`, [i, day(-400)]);
}
await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, licence_expires) VALUES ('yango', 'y-1', 'ecosine', 'Test Driver One', '2021-03-01')`);
clearPersonMapCache();
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const load = (n, one, only, verb = 'commit') => fetch(`${base}/api/hr-roster/${verb}?filename=active-drivers-${day(n)}.xlsx&by=tester`, { method: 'POST', headers: { 'content-type': XLSX }, body: hrExport([
  person(31, { 'Uber User ID': null, 'Yango Contractor ID': 'y-1', 'Driving License Expiry': D(one), 'Visa Expiry': D(day(200)) }),
  person(33, { 'Uber User ID': null, Phone: '+971502223333', 'Driving License Expiry': D(only) })]) }).then((r) => r.json());
check('a made-up HR list is loaded', (await load(-3, day(-5), day(10))).written === true);
const people = async () => (await get('/api/compliance/drivers')).body;
const one = (b, id) => b.people.find((p) => p.person_id === id);

console.log('\n1. a renewed paper counts at once, everywhere a date is read');
const before = await people(); check('HR\u2019s list says the licence ran out', one(before, 1).licence_status === 'expired' && one(before, 1).licence_source === 'hr' && before.people_totals.expired === 1, before.people_totals);
const P = { person_id: 1, kind: 'licence', expires: day(700), number: 'TEST-778', no_proof_why: 'Seen on the original' };
const dry = await post('/api/hr/paper', { ...P, dry_run: true });
check('it is checked first, with the date it replaces, and nothing is written', dry.body.ok === true && dry.body.id === null && dry.body.checks[0].text.includes(day(-5)) && (await q('SELECT 1 FROM person_paper')).length === 0, dry.body);
check('without a picture it asks for the reason', /picture/.test(says(await post('/api/hr/paper', { ...P, no_proof_why: '' }))));
check('a picture that never arrived is not taken', /did not arrive/.test(says(await post('/api/hr/paper', { ...P, no_proof_why: '', receipt_sha: 'e'.repeat(64) }))));
check('somebody who is not on the list of names cannot save it', (await post('/api/hr/paper', { ...P, by: 'nobody' })).status === 400);
const lic = await post('/api/hr/paper', P); check('a visitor who chose his name saves it', lic.status === 200 && lic.body.id > 0, lic.body);
const after = await people(); const A1 = one(after, 1);
check('Papers due: valid now, and nobody has an expired licence', A1.licence_status === 'valid' && A1.licence_expires === day(700) && A1.licence_source === 'typed' && after.people_totals.expired === 0, { s: A1.licence_status, t: after.people_totals });
check('\u2026it says who typed it and what HR\u2019s list has', A1.licence_typed?.by === 'ahsan' && A1.licence_typed.hr_expires === day(-5), A1.licence_typed);
const roster = async () => (await get('/api/hr-roster')).body; const r1 = (await roster()).people.find((p) => p.person_id === 1);
check('HR documents: the same date', r1.documents.licence.expires === day(700) && r1.documents.licence.source === 'typed' && r1.documents.licence.status === 'ok', r1.documents.licence);
const prof = (await get('/api/driver/profile?person=1')).body; check('the driver\u2019s page: the same date', prof.licence?.expires === day(700) && prof.licence.source === 'typed', prof.licence || prof);
const mine = await get('/api/me/papers', { 'x-test-driver': '1' }); check('the driver\u2019s own page: the same date', mine.body.lines.find((l) => l.key === 'licence')?.expires === day(700), mine.body);
const list = (await get('/api/hr/papers?person=1')).body; check('the five papers of one driver, and the line that was typed', list.documents.licence.expires === day(700) && list.documents.visa.expires === day(200) && list.rows.length === 1 && list.rows[0].counts === true, list);
check('the number is kept and not shown', (await q('SELECT number FROM person_paper'))[0].number === 'TEST-778' && !JSON.stringify(list).includes('TEST-778') && list.rows[0].number_on_file === true);
check('a date that is not later is refused, with the date on file', /later last day/.test(says(await post('/api/hr/paper', { ...P, expires: day(700) }))) && (await post('/api/hr/paper', { ...P, expires: day(650) })).status === 400);
check('a day that has passed, a year typed wrong, the number of a visa: each refused', /passed/.test(says(await post('/api/hr/paper', { ...P, expires: day(-1) }))) && /fifteen years/.test(says(await post('/api/hr/paper', { ...P, expires: '2099-01-01' }))) && /visa/.test(says(await post('/api/hr/paper', { ...P, kind: 'visa', expires: day(900) }))));
check('an Emirates ID that has not 15 digits is taken with a warning', (await post('/api/hr/paper', { ...P, kind: 'emirates_id', number: '784-1', expires: day(900), dry_run: true })).body.checks.some((c) => !c.ok && /15 digits/.test(c.text)));
const only = await post('/api/hr/paper', { fleet_id: r1.fleet_id, employee_id: (await roster()).people.find((p) => p.person_id == null).employee_id, kind: 'licence', expires: day(800), no_proof_why: 'Seen on the original' });
check('a driver who is only on HR\u2019s list can have one too', only.status === 200 && (await people()).people.find((p) => p.person_id == null)?.licence_expires === day(800), only.body);
const off = await post('/api/hr/paper', { person_id: 5, kind: 'rta_permit', expires: day(300), no_proof_why: 'Seen on the original' });
check('\u2026and a driver HR does not list', off.status === 200 && one(await people(), 5)?.typed_documents?.rta_permit?.expires === day(300), off.body);
check('\u2026who reads it on his own page', (await get('/api/me/papers', { 'x-test-driver': '5' })).body.lines.map((l) => l.key).join() === 'rta_permit');

console.log('\n2. HR\u2019s next list');
const pre = await load(0, day(-5), day(11), 'preview'); check('before it is loaded, it names the papers whose older date will not count', pre.typed_newer?.length === 2 && pre.typed_newer.some((x) => x.document === 'licence' && x.file_expires === day(-5) && x.typed_expires === day(700)), pre.typed_newer);
await load(0, day(-5), day(11)); const b2 = one(await people(), 1);
check('an older date in it changes nothing', b2.licence_expires === day(700) && b2.licence_status === 'valid');
check('\u2026and the page can say that HR disagrees', b2.licence_typed.hr_disagrees === true && (await get('/api/hr/papers?person=1')).body.rows[0].hr_disagrees === true, b2.licence_typed);
await q('DELETE FROM hr_roster_row WHERE upload_id = (SELECT max(id) FROM hr_roster_upload)').catch(() => {}); 
await fetch(`${base}/api/hr-roster/commit?filename=active-drivers-${day(0)}.xlsx&by=tester`, { method: 'POST', headers: { 'content-type': XLSX }, body: hrExport([person(31, { 'Uber User ID': null, 'Yango Contractor ID': 'y-1', 'Driving License Expiry': D(day(900)) })]) });
check('a later date in it counts again', one(await people(), 1).licence_expires === day(900) && one(await people(), 1).licence_source === 'hr', one(await people(), 1).licence_expires);

console.log('\n3. nothing is deleted, and a paper follows the person');
const back = await post('/api/hr/paper', { undo: off.body.id, why: 'Typed for the wrong driver' }); check('a paper is taken back with a reason', back.status === 200 && !(one(await people(), 5)?.typed_documents) && (await q('SELECT undone_why FROM person_paper WHERE id = $1', [off.body.id]))[0].undone_why === 'Typed for the wrong driver', back.body);
check('\u2026once', (await post('/api/hr/paper', { undo: off.body.id, why: 'again' })).status === 409);
check('a line cannot be deleted or edited, even by hand', await q('DELETE FROM person_paper').then(() => false, () => true) && await q(`UPDATE person_paper SET expires = '2040-01-01'`).then(() => false, () => true) && await q('DELETE FROM driver_note').then(() => true, () => true));
await post('/api/hr/paper', { person_id: 7, kind: 'visa', expires: day(320), no_proof_why: 'Seen on the original' }); await post('/api/driver-notes', { person_id: 7, kind: 'talk', on_day: today, what: 'Came late twice' });
await followPayFold(q, 6, [7]);
check('two records of one driver become one: the paper and the note move', (await q(`SELECT count(*)::int AS n FROM person_paper WHERE person_id = 6`))[0].n === 1 && (await q(`SELECT count(*)::int AS n FROM driver_note WHERE person_id = 6`))[0].n === 1);

console.log('\n4. leave: asked for, answered by a second person');
const from = day(40); const to = day(49); const ask = { person_id: 2, kind: 'annual_leave', from_day: from, to_day: to };
const absences = async () => (await q('SELECT count(*)::int AS n FROM person_absence WHERE undone_at IS NULL'))[0].n;
const leaveOf = async (id) => { const b = (await get('/api/pay/leave/days')).body.rows.find((x) => x.person_id === id); return { left: b.left, taken: b.taken, booked: b.booked, missing: b.missing }; };
const l0 = await leaveOf(2); const a1 = await post('/api/pay/leave/request', ask);
check('the office asks for a driver; the days left are said', a1.status === 200 && a1.body.checks.some((c) => /days left/.test(c.text)), a1.body);
check('no day away is written, and the leave left stays as it was', await absences() === 0 && JSON.stringify(await leaveOf(2)) === JSON.stringify(l0));
const facts = await readFacts(q, { from: `${from.slice(0, 7)}-01`, to: day(60) }).catch((e) => ({ error: e.message })); check('pay reads no day of it', !JSON.stringify(facts.absences ?? facts.people ?? facts).includes(from), facts.error);
check('the same days cannot be asked for twice', (await post('/api/pay/leave/request', ask)).status === 409);
check('a sick day is not asked for', /Who is away/.test(says(await post('/api/pay/leave/request', { ...ask, kind: 'sick' }))));
check('whoever asked cannot approve it', /second person/.test(says(await post('/api/pay/leave/answer', { id: a1.body.id, answer: 'approve' }))) && await absences() === 0);
check('a refusal needs a reason', /why/.test(says(await post('/api/pay/leave/answer', { id: a1.body.id, answer: 'refuse', by: 'haseeb' }))));
const yes = await post('/api/pay/leave/answer', { id: a1.body.id, answer: 'approve', by: 'haseeb' });
check('approved by another person: one line of leave, on the same days', yes.status === 200 && await absences() === 1 && (await q(`SELECT kind, entered_by, to_char(from_day, 'YYYY-MM-DD') AS f FROM person_absence`))[0].f === from, yes.body);
check('\u2026and the days are booked', l0.booked === 0 && (await leaveOf(2)).booked === 10, await leaveOf(2));
check('it cannot be answered twice', (await post('/api/pay/leave/answer', { id: a1.body.id, answer: 'refuse', why: 'changed', by: 'haseeb' })).status === 409);
const tb = await post('/api/pay/leave/take-back', { id: a1.body.id, why: 'The trip was called off' }); const st = (await get('/api/pay/leave/requests')).body.rows.find((r) => r.id === a1.body.id);
check('taken back: the days are gone too, and the reason stays', tb.status === 200 && await absences() === 0 && st.state === 'taken_back' && st.taken_why === 'The trip was called off', st);
const long = await post('/api/pay/leave/request', { ...ask, to_day: day(130), dry_run: true }); check('more days than are left is a warning, not a refusal', long.status === 200 && long.body.checks.some((c) => c.about === 'left' && !c.ok), long.body);
check('days left that cannot be counted are said so, not called zero', (await post('/api/pay/leave/request', { ...ask, person_id: 7, dry_run: true })).body.checks.some((c) => /cannot be counted/.test(c.text)));
const lim = await post('/api/pay/leave/limit', { most: 1, why: 'Four cars must drive' }); await post('/api/pay/leave', { person_id: 3, kind: 'annual_leave', from_day: day(42), to_day: day(44) });
const many = await post('/api/pay/leave/request', { ...ask, dry_run: true }); check('more away than the set number on one day is a warning', lim.status === 200 && many.body.checks.some((c) => c.about === 'many' && !c.ok && c.text.includes('2 drivers away')), many.body);
check('leave that is agreed already is entered at once, as before', await absences() === 1);

console.log('\n5. the driver asks on his own page');
const D4 = { 'x-test-driver': '4' }; const sent = await post('/api/me/leave', { kind: 'annual_leave', from: day(70), to: day(75), note: 'To see my family' }, D4);
check('he asks, and it waits', sent.status === 200 && (await get('/api/me/leave', D4)).body.requests[0].state === 'waiting', sent.body);
check('he cannot ask for days gone by, or in the wrong order, or twice', (await post('/api/me/leave', { kind: 'annual_leave', from: day(-2), to: day(2) }, D4)).body.error === 'leave_past' && (await post('/api/me/leave', { kind: 'annual_leave', from: day(9), to: day(8) }, D4)).body.error === 'leave_order' && (await post('/api/me/leave', { kind: 'annual_leave', from: day(72), to: day(90) }, D4)).body.error === 'leave_twice');
check('an id in what he sends is not looked at', (await q('SELECT DISTINCT person_id::int AS p FROM leave_request WHERE asked_from = $1', ['driver'])).map((r) => r.p).join() === '4');
const rid = (await get('/api/pay/leave/requests')).body.rows.find((r) => r.person_id === 4).id; await post('/api/pay/leave/answer', { id: rid, answer: 'refuse', why: 'Test Driver Three is away in that week' });
const seen = (await get('/api/me/leave', D4)).body.requests[0]; check('he reads the answer; a reason that names another driver is not shown to him', seen.state === 'refused' && seen.why === null && !JSON.stringify(seen).includes('Three'), seen);
await post('/api/me/leave', { kind: 'annual_leave', from: day(80), to: day(82) }, D4); const again = (await get('/api/me/leave', D4)).body.requests[0]; await post('/api/me/leave', { take_back: again.ref }, D4);
check('he takes back what nobody has answered', (await get('/api/me/leave', D4)).body.requests[0].state === 'taken_back');
check('another driver\u2019s request is not his to take back', (await post('/api/me/leave', { take_back: again.ref }, { 'x-test-driver': '3' })).status === 409);

console.log('\n6. away, and never why');
await post('/api/pay/leave', { person_id: 6, kind: 'sick', from_day: today, to_day: today, note: 'Clinic note kept by HR' });
const aw = await awayBetween(q, { from: today, to: day(45) }); check('who is away, from and to, and nothing else', aw.length === 2 && Object.keys(aw[0]).sort().join() === 'agreed,from,name,person_id,to' && !/sick|leave|Clinic/i.test(JSON.stringify(aw)), aw);
await post('/api/pay/leave/request', { ...ask, person_id: 2, from_day: day(20), to_day: day(21) });
check('days only asked for are left out, and marked when they are wanted', (await awayBetween(q, { from: day(20) })).length === 0 && (await awayBetween(q, { from: day(20), asked: true }))[0].agreed === false);
const hc = (await get('/api/roster')).body; const six = hc.people.find((p) => Number(p.person_id) === 6);
check('Headcount says it too, without the reason', six?.away?.from === today && six.away.now === true && !/Clinic|"sick"/.test(JSON.stringify(hc)), six?.away);

console.log('\n7. a note about a driver');
await q(`INSERT INTO fine_notice (authority, number, fleet_id, plate, at, reason, amount, entered_by, no_proof_why, step, strength, how) VALUES ('Dubai Police', 'TEST-55', 'ecosine', 'T00077', now(), 'Speeding', 600, 'ahsan', 'made up', 0, 'nobody', 'made up')`);
const N = { person_id: 1, kind: 'written_warning', on_day: day(-1), what: 'Two trips with no booking', cause_type: 'fine', cause_ref: 'test-55' };
const nd = await post('/api/driver-notes', { ...N, dry_run: true }); check('it is checked first: the fine is on record, and it is the first warning', nd.body.checks.some((c) => c.ok && /on record/.test(c.text)) && nd.body.checks.some((c) => /first warning/.test(c.text)), nd.body);
const n1 = await post('/api/driver-notes', N); const n2 = await post('/api/driver-notes', N); check('saved once; the same words on the same day are not kept twice', n1.status === 200 && n2.status === 409, n2.body);
check('a number that is on no record is said, not refused', (await post('/api/driver-notes', { ...N, kind: 'talk', cause_ref: '9999', dry_run: true })).body.checks.some((c) => !c.ok && /9999/.test(c.text)));
check('a day still to come, a long number in the text, no text: refused', (await post('/api/driver-notes', { ...N, on_day: day(2) })).status === 400 && (await post('/api/driver-notes', { ...N, what: 'ID 784199012345678 was old' })).status === 400 && (await post('/api/driver-notes', { ...N, what: ' ' })).status === 400);
const nl = (await get('/api/driver-notes?person=1')).body; check('the list of one driver, with who wrote it', nl.rows.length === 1 && nl.rows[0].entered_by === 'ahsan' && nl.rows[0].cause_ref === 'test-55' && nl.counts.warned === 1, nl);
await post('/api/driver-notes', { undo: n1.body.id, why: 'It was another driver' }); check('taken back, it stays on the list and counts no more', (await get('/api/driver-notes?person=1')).body.rows[0].undone_why === 'It was another driver' && (await get('/api/driver-notes')).body.counts.warned === 0);
await q(`INSERT INTO driver_ledger_receipt (sha256, bytes, content_type, byte_len, uploaded_by, expires_on) VALUES ($1, 'x', 'image/png', 1, 'ahsan', $3::date), ($2, 'y', 'image/png', 1, 'ahsan', $3::date)`, ['a'.repeat(64), 'b'.repeat(64), day(30)]);
await post('/api/driver-notes', { ...N, what: 'Signed at the office', signed_sha: 'a'.repeat(64) }); await post('/api/hr/paper', { person_id: 3, kind: 'passport', expires: day(1500), receipt_sha: 'b'.repeat(64) });
check('the signature opens beside the note; a passport does not open there', (await fetch(`${base}/api/driver-notes/picture/${'a'.repeat(64)}`)).status === 200 && (await fetch(`${base}/api/driver-notes/picture/${'b'.repeat(64)}`)).status === 404 && (await fetch(`${base}/api/picture/person/${'b'.repeat(64)}`)).status === 200);

console.log('\n8. the people of the office');
const S = { name: 'Office Person One', job: 'Accountant', joined: day(-400), phone: '+971 50 000 0001', leave_left: '12', leave_left_on: day(-10) }; const s1 = await post('/api/hr/staff', S);
check('one is added, with no wage asked for', s1.status === 200 && !/wage|salary/.test((await q(`SELECT string_agg(column_name, ' ') AS c FROM information_schema.columns WHERE table_name LIKE 'office_staff%'`))[0].c), s1.body);
check('without the days left it says what is missing', (await post('/api/hr/staff', { ...S, name: 'Office Person Two', leave_left: '', leave_left_on: '', dry_run: true })).body.checks.some((c) => !c.ok && /days they have left/.test(c.text)));
check('the same name again is asked about first', (await post('/api/hr/staff', S)).body.allow_same === true);
check('a change needs a reason and keeps the line before', (await post('/api/hr/staff', { ...S, id: s1.body.id, job: 'Chief accountant' })).status === 400 && (await post('/api/hr/staff', { ...S, id: s1.body.id, job: 'Chief accountant', why: 'Promoted' })).status === 200 && (await get('/api/hr/staff')).body.rows[0].changes.length === 2);
await post('/api/hr/paper', { staff_id: s1.body.id, kind: 'visa', expires: day(20), no_proof_why: 'Seen on the original' }); await post('/api/hr/staff/leave', { staff_id: s1.body.id, kind: 'annual_leave', from_day: today, to_day: day(2) });
const sr = await post('/api/pay/leave/request', { staff_id: s1.body.id, kind: 'annual_leave', from_day: day(30), to_day: day(34) }); await post('/api/pay/leave/answer', { id: sr.body.id, answer: 'approve', by: 'haseeb' });
const sv = (await get('/api/hr/staff')).body.rows[0]; check('papers and leave work the same way for them', sv.documents.visa.expires === day(20) && sv.away?.from === today && sv.lines.length === 2 && sv.balance.booked >= 5, { sr: sr.body, b: sv.balance });
check('they are in no list of drivers and not among the drivers away', !JSON.stringify(await people()).includes('Office Person') && !JSON.stringify((await get('/api/roster')).body).includes('Office Person') && !(await awayBetween(q, { from: today, to: day(60) })).some((a) => /Office/.test(a.name)));

console.log('\n9. what goes on the To do page');
const T = await todoItems(q, { today }); const item = (k) => T.find((x) => x.key === k);
check('papers of the office that run out, for HR', item('staff-papers-soon')?.count === 1 && item('staff-papers-soon').owners.join() === 'HRO' && item('staff-papers-soon').due === day(20), T);
check('leave that waits, for Management', item('leave-asked')?.count === 1 && item('leave-asked').owners.join() === 'MGT' && item('leave-asked').kind === 'waiting');
check('each is one plain sentence with no name in it', T.every((x) => /^\d.*\.$/.test(x.text) && !/Test Driver|Office Person/.test(x.text) && x.count > 0));
check('one fleet is not told about the office', !(await todoItems(q, { today, fleet: 'egari' })).some((x) => x.key.startsWith('staff')));

console.log('\n10. who may, by the access list');
const opens = (code, m, p) => { const e = lookupEntry(m, p); const L = liftForRoles({ ...ROLE[code].levels }, e, [code]); return subjectsFor(e, [code]).some((c) => ['M', 'F'].includes(L[c])) && (!e.cap || code === 'OWN' || [e.cap, ...(e.capAny || [])].some((c) => ROLE[code].caps.includes(c))); };
const may = (m, p, yesTo, noTo) => check(`${m} ${p}: ${yesTo.join(', ')} and not ${noTo.join(', ')}`, yesTo.every((r) => opens(r, m, p)) && noTo.every((r) => !opens(r, m, p)), [...yesTo, ...noTo].map((r) => `${r}:${opens(r, m, p)}`).join(' '));
may('POST', '/api/hr/paper', ['HRO', 'OWN'], ['OPS', 'DSP', 'FIN', 'SAF']); may('POST', '/api/pay/leave/request', ['HRO', 'OWN'], ['OPS', 'DSP', 'FIN']); may('POST', '/api/pay/leave/answer', ['MGT', 'OWN'], ['HRO', 'OPS', 'FIN', 'DSP']);
may('GET', '/api/driver-notes', ['HRO', 'OPS', 'MGT', 'OWN'], ['DSP', 'FIN', 'CLK', 'SAF']); may('POST', '/api/driver-notes', ['HRO', 'OPS', 'MGT', 'OWN'], ['DSP', 'FIN', 'CLK', 'SAF']); may('POST', '/api/picture/person', ['HRO', 'OPS', 'MGT'], ['DSP', 'FIN']); may('GET', '/api/picture/person/:sha', ['HRO', 'MGT'], ['OPS', 'DSP']);
may('GET', '/api/hr/staff', ['HRO', 'MGT', 'OWN'], ['OPS', 'DSP', 'FIN']); may('POST', '/api/hr/staff', ['HRO', 'OWN'], ['OPS', 'FIN']);

console.log('\n   the plan of the day asks for a renewal once, not after it');
{
  await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, licence_expires) VALUES ('yango', 'y-6', 'egari', 'Test Driver Six', $1)`, [day(9)]);
  const plan = async () => (await get('/api/playbook?days=30')).body.actions.find((a) => a.id === 'renew_licences'); const had = await plan();
  check('a licence that runs out in nine days is on the plan', had?.size === 1 && had.detail[0].days_left === 9 && had.detail[0].expires_at === day(9), had);
  const p = await post('/api/hr/paper', { person_id: 6, kind: 'licence', expires: day(600), no_proof_why: 'Seen on the original' });
  check('\u2026and is off it as soon as the new date is typed', p.status === 200 && (await plan()) === undefined, [p.body, await plan()]);
}

console.log('\n11. while signing in is optional');
delete process.env.PAY_BY_DRIVER; const shut = await get('/api/pay/leave/requests');
check('leave answers the reason and nothing else', shut.body.shown === false && /Leave|Pay/.test(shut.body.why) && !shut.body.rows && (await post('/api/pay/leave/request', ask)).status !== 200, shut.body);
const os = (await get('/api/hr/staff')).body; check('the office list stands without its leave, and says why', os.rows.length === 1 && os.leave.shown === false && !JSON.stringify(os.rows).includes('annual_leave'), os.leave);

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
