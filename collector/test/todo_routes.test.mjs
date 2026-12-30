/* TO DO, THE MORNING E-MAIL AND THE WATCH OVER THE APP, on the real schema.
   ───────────────────────────────────────────────────────────────────────
   api/todo_sources.js, api/todo_routes.js, src/todo_email.js, src/app_watch.js.
   Every driver, plate and address here is made up, and NOTHING CAN BE SENT:
   `http`, `publish` and `fetchImpl` are handed in, and the global fetch is
   replaced by one that refuses everything but this process.

   Taken out, watched to fail, put back, 2026-12-28 (REVERTS below names the
   section each one breaks):
     collectTodo() without its try/catch            → section 2
     collectTodo() without limited()                → section 2
     "named=none" out of api/server.js              → section 3
     forRoles() left out of GET /api/to-do          → section 4
     sourceStates() left out of 'stopped'           → section 3, silent trackers
     maskAddress() left out                         → section 5
     the "done" set of todoEmailRun()               → section 6
     the wait for a list that failed                → section 6
     FAILS_TO_TELL = 1                              → section 7
     `state.told` never set                         → section 7
     the hour after "it is back" (QUIET_MS)         → section 7, 5 checks
     `between` left out of the message              → section 7
     the hour not read back after a restart         → section 7 */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { collectTodo, SOURCES, PARTS, NOW, clean, forRoles } from '../api/todo_sources.js';
import { maskAddress } from '../api/todo_routes.js';
import { KINDS, whenOf, placeOf } from '../api/public/todo_words.js';
import { todoEmailRun, todoTest, factsFor, renderTodoEmail, workingDay, linkOf } from '../src/todo_email.js';
import { appWatchTick, askApp, newState, FAILS_TO_TELL } from '../src/app_watch.js';
import { ROLES, ROLE } from '../api/public/access_model.js';
import { VIEW_SUBJECT, VIEW_FOR } from '../api/public/access.js';
import { lookupEntry } from '../api/access/manifest.js';
import { dubaiIso } from '../src/util.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const realFetch = globalThis.fetch; const outside = [];
globalThis.fetch = (u, o) => { if (/^http:\/\/127\.0\.0\.1:/.test(String(u))) return realFetch(u, o); outside.push(String(u)); return Promise.reject(new Error('no test may reach outside')); };
for (const k of ['RESEND_API_KEY', 'NTFY_TOPIC', 'ADMIN_TOKEN', 'PUBLIC_URL']) delete process.env[k];

const db = new PGlite(); await applySchema(db); const q = (t, v = []) => db.query(t, v).then((r) => r.rows);
let FM = null; const { port } = await mountAll(db, { pre: (app) => app.use((req, _r, next) => { if (FM) req.fm = FM; next(); }) }); const base = `http://127.0.0.1:${port}`;
const get = async (p, h = {}) => { const r = await fetch(base + p, { headers: h }); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (p, b, h = {}) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const as = (role, email = 'somebody@example.test') => { FM = role ? { kind: 'user', user: { id: 1, name: 'Test Person', email }, grants: [{ role_code: role }], access: { levels: ROLE[role].levels, capsAny: role === 'OWN' ? ['access.manage'] : [...(ROLE[role].caps || [])] } } : null; };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

console.log('\n1. every list is asked on the real tables');
const empty = await collectTodo(q); 
check('every source and every part answers on an empty company', empty.failed.length === 0 && empty.asked === SOURCES.length + PARTS.length, empty.failed);
check('an empty company’s lines are those that a missing record makes, and each is well made', empty.items.every((x) => x.count > 0 && KINDS.includes(x.kind) && x.owners.length && x.href[0]), empty.items);

console.log('\n2. one list that fails is named, and hides no other');
const ok1 = ['a', 'List A', async () => [{ key: 'a', kind: 'waiting', count: 2, text: 'Two things wait here.', owners: ['CLK'], href: ['deposits'] }]];
const boom = ['b', 'List B', async () => { throw new Error('relation "x" does not exist'); }]; const slow = ['c', 'List C', () => new Promise(() => {})];
const two = await collectTodo(q, { sources: [boom, ok1, slow], parts: [], limitMs: 60 });
check('the good one is there', two.items.length === 1 && two.items[0].key === 'a');
check('the broken one and the one that never answers are both named', two.failed.map((f) => f.key).join() === 'b,c' && /in time/.test(two.failed[1].why), two.failed);
const odd = async (x) => (await collectTodo(q, { sources: [['o', 'Odd', async () => [x]]], parts: [] })).failed.length === 1;
check('a line with no owner, no page, no words or a kind we do not know is an error of its list', (await Promise.all([{ kind: 'late', count: 1, text: 'Something here.', key: 'x', href: ['a'], owners: [] }, { kind: 'late', count: 1, text: 'Something here.', key: 'x', owners: ['CLK'] }, { kind: 'late', count: 1, key: 'x', owners: ['CLK'], href: ['a'] }, { kind: 'soon', count: 1, text: 'Something here.', key: 'x', owners: ['CLK'], href: ['a'] }].map(odd))).every(Boolean));
check('nothing to do is no line', clean({ key: 'x', kind: 'late', count: 0, text: 'Nothing at all.', owners: ['CLK'], href: ['a'] }, 'o') === null);
const part = (items) => ['p', { todoItems: async () => items }, 'A part'];
const better = await collectTodo(q, { sources: [['s', 'S', async () => [{ key: 'papers_drivers_soon', kind: 'expiring', count: 3, text: 'Three people have a paper.', owners: ['HRO'], href: ['hr-roster'] }]]], parts: [part([{ key: 'driver-papers-soon', kind: 'expiring', count: 5, text: 'Five papers run out.', owners: ['HRO'], href: ['hr-roster', 'due'], due: new Date(`${plus(today, 4)}T00:00:00+04:00`) }])] });
check('a part that says it from its own list is not said twice, and a day that is a date is read', better.items.length === 1 && better.items[0].key === 'driver-papers-soon' && better.items[0].due === plus(today, 4), better.items);

console.log('\n3. what is counted is what the page behind the link lists');
const when = (d, h = '10:00') => `${d}T${h}:00+04:00`;
await q(`INSERT INTO driver (id, full_name, phone) VALUES (901, 'Test Driver One', '+971500000001')`).catch(() => q(`INSERT INTO driver (id, full_name) VALUES (901, 'Test Driver One')`));
const trip = (id, o = {}) => q(`INSERT INTO trip_norm (platform, external_id, fleet_id, requested_at, is_booking, outcome, driver_ext_id, driver_name) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [o.platform || 'uber', id, o.fleet || 'ecosine', o.at || when(plus(today, -3)), o.booking ?? true, o.outcome || 'completed', o.driver || null, o.name ?? null]);
let direct = true; try { await trip('T-1'); } catch { direct = false; }
if (!direct) { /* trip_norm is written by triggers: go through its table */ await q(`INSERT INTO trip (platform, external_id, fleet_id, requested_at, status, driver_ext_id, driver_name) VALUES ('uber','T-1','ecosine',$1,'completed',NULL,NULL)`, [when(plus(today, -3))]); }
const T = direct ? trip : (id, o = {}) => q(`INSERT INTO trip (platform, external_id, fleet_id, requested_at, status, driver_ext_id, driver_name) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [o.platform || 'uber', id, o.fleet || 'ecosine', o.at || when(plus(today, -3)), o.outcome === 'not_completed' ? 'rider_canceled' : 'completed', o.driver || null, o.name ?? null]);
await T('T-2', { name: '  ' }); await T('T-3', { fleet: 'egari' }); await T('T-4', { driver: 'U-1', name: 'Test Driver One' }); await T('T-5', { name: 'Test Driver One' }); await T('T-6', { outcome: 'not_completed' }); await T('T-7', { at: when(plus(today, -45)) });
const nd = (await collectTodo(q)).items.find((x) => x.key === 'no_driver');
check('bookings that name nobody: by account, by name, or by a blank name', nd?.count === 3, nd);
const list = async (extra = {}) => (await get(`/api/trips/list?${new URLSearchParams({ ...nd.ask, ...extra })}`)).body;
const L = await list(); check('Every booking lists exactly those behind the same address', L.total === nd.count && L.rows.every((r) => !r.driver_name || !r.driver_name.trim()), { total: L.total, count: nd.count });
check('…and all of them without the filter', (await list({ named: '' })).total === 5, (await list({ named: '' })).total);
check('one fleet’s count is its own', (await collectTodo(q, { fleet: 'egari' })).items.find((x) => x.key === 'no_driver')?.count === 1);

console.log('\n   …other lines, each from a record');
await q(`INSERT INTO vehicle (plate, fleet_id) VALUES ('T00077', 'ecosine')`); await q(`INSERT INTO garage (id, name, kind, created_by) VALUES (1, 'Made Up Garage', 'body', 'ahsan')`);
await q(`INSERT INTO garage_visit (plate, kind, garage_id, work_type, state, in_at, expected_back, opened_by) VALUES ('T00077', 'maintenance', 1, 'service', 'in_garage', now() - interval '9 days', $1::date, 'ahsan')`, [plus(today, -2)]);
await q(`INSERT INTO period_close_ask (month, asked_by) VALUES ('2026-01-01', 'ahsan')`);
await q(`INSERT INTO driver_question (person_id, about, line_key, line_label, reason, note, assigned_to, answer_by) VALUES (901, 'pay', 'k', 'l', 'amount', 'n', 'FIN', $1::date)`, [plus(today, -1)]);
const full = await collectTodo(q); const by = Object.fromEntries(full.items.map((x) => [x.key, x]));
check('nothing failed with records in the tables', full.failed.length === 0, full.failed);
check('a garage visit past its day', by.garage_late?.count === 1 && by.garage_late.due === plus(today, -2) && by.garage_late.owners.includes('OPS'), by.garage_late);
check('a month somebody asked to close', by.month_approve?.owners.join() === 'FIN,OWN', full.items.map((x) => x.key));
check('a driver’s question past its day is late', by.question_late?.count === 1 && by.question_late.kind === 'late' && !by.questions, [by.question_late, by.questions]);
await q(`INSERT INTO collection_run (source, mode, fleet_id, status, rows_written, finished_at) VALUES ('cabman', 'incremental', 'ecosine', 'ok', 0, now()), ('bolt', 'incremental', 'ecosine', 'ok', 5, now())`);
await q(`INSERT INTO telemetry_snapshot (source, plate, captured_at, polled_at) VALUES ('cabman', 'T00077', now() - interval '6 days', now() - interval '6 days')`);
const st0 = (await collectTodo(q)).items.find((x) => x.key === 'stopped');
check('a source whose runs finish while nothing new arrives has stopped, and one that brings data has not', /CABMAN/.test(st0?.text) && !/Bolt/.test(st0?.text) && st0.oldest === dubaiIso(new Date(Date.now() - 6 * 864e5)), st0);
const said = JSON.stringify(full.items); check('no name, phone or plate is in any line', !/Test Driver|971500|T00077|Made Up/.test(said), said.slice(0, 300));

console.log('\n   …and whoever a line is for can open its page');
const RANK = { undefined: 0, A: 1, M: 2, F: 3 };
const canOpen = (r, [page, param, sub]) => { const lv = ROLE[r].levels; if (r === 'OWN') return true; const k = [`${page}/${sub}`, `${page}/${param}`, page].find((x) => x in VIEW_SUBJECT); const s = k ? VIEW_SUBJECT[k] : 'SYS'; return s === null || RANK[lv[s]] >= 2 || RANK[lv[VIEW_FOR[page]?.[r]]] >= 2; };
/* Every line the file can make, not only those this database makes: the owners
   and the page are written beside each other in it. */
const src = readFileSync(new URL('../api/todo_sources.js', import.meta.url), 'utf8'); const pages = [...src.matchAll(/href: \['([a-z-]+)'/g)].map((m) => m[1]);
check('every page a line opens is one the app has', pages.length > 20 && pages.every((p) => p in VIEW_SUBJECT || ['settings', 'sources', 'approvals', 'trips'].includes(p)), pages.filter((p) => !(p in VIEW_SUBJECT)));
const shutOut = full.items.flatMap((x) => x.owners.filter((r) => !canOpen(r, placeOf(x, [r]))).map((r) => `${x.key}:${r}`));
check('no line of this company is given to somebody who cannot open it', shutOut.length === 0, shutOut);

console.log('\n3b. what is true for an hour: My shift only');
{ const live = async (o = {}) => { const d = await collectTodo(q, { live: true, ...o }); return Object.fromEntries(d.items.map((x) => [x.key, x])); }; const had = (await live()).free_cars?.count || 0;
  for (const [i, days] of [[1, 0], [2, 1], [3, 2], [4, 9], [5, null], [6, 9]]) {
    await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1, 'egari', 'Tesla', 'Model 3', 2025, $2)`, [`FREE${i}`, `MADEUPVINFREE000${i}`]);
    if (days != null) await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, ended_at, status) VALUES ('uber', $1, 'egari', $2, 'U-FREE', 'Test Free', ($3 || 'T08:00:00+04:00')::timestamptz, ($3 || 'T08:20:00+04:00')::timestamptz, 'completed')`, [`FREE-${i}`, `FREE${i}`, plus(today, -days)]);
  }
  await q(`INSERT INTO car_out_of_service (plate, reason, from_day, set_by) VALUES ('FREE6', 'other', $1::date, 'ahsan')`, [plus(today, -3)]);
  const l = await live(); const page = (await get('/api/shift/day')).body;
  check('free: can go out and had no driver since yesterday began', l.free_cars.count - had === 3 && l.free_cars.ask.cars === 'idle' && /no driver since yesterday began/.test(l.free_cars.text), [had, l.free_cars]);
  check('the shift plan page marks the same cars', page.counts.idle === l.free_cars.count && page.cars.filter((c) => c.idle && /^FREE/.test(c.plate)).map((c) => c.plate).join() === 'FREE3,FREE4,FREE5', page.counts);
  /* FREE4 had no driver since yesterday began; now somebody signed for it three days ago. */
  { await q(`INSERT INTO driver (id, full_name) VALUES (9902, 'Test Holds')`); const [c4] = await q(`INSERT INTO car (vin, fleet_id) VALUES ('MADEUPVINFREE0004', 'egari') ON CONFLICT (vin) DO UPDATE SET fleet_id = 'egari' RETURNING id`); const now4 = async () => [(await live()).free_cars.count - had, (await get('/api/shift/day')).body.counts.idle - had];
    await q(`INSERT INTO car_handover (car_id, plate, fleet_id, to_person, at, unsigned_why, entered_by) VALUES ($1, 'FREE4', 'egari', 9902, now() - interval '3 days', 'made up', 'ahsan')`, [c4.id]);
    check('a car a driver signed for and has not given back is not free, here and on the plan', (await now4()).join() === '2,2', await now4());
    await q(`INSERT INTO driver_category_change (person_id, category, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (9902, 'cancelled', $1::date - 1, $1::date - 2, $1::date - 1, 'resigned', 'test')`, [today]); check('until the driver has left us', (await now4()).join() === '3,3', await now4());
    await q(`INSERT INTO car_handover (car_id, plate, fleet_id, from_person, to_person, at, unsigned_why, entered_by) VALUES ($1, 'FREE4', 'egari', 9902, NULL, now() - interval '2 days', 'made up', 'ahsan')`, [c4.id]); check('given back to the office: free', (await now4()).join() === '3,3', await now4()); }
  { await q(`INSERT INTO collection_run (source, mode, fleet_id, status, finished_at) VALUES ('uber', 'incremental', 'made-up', 'ok', now() - interval '2 days')`); const late = await collectTodo(q, { live: true }); const f = late.failed.find((x) => x.key === 'free_cars');
    check('with Uber\u2019s bookings days old nobody is told which cars are free', !late.items.some((x) => x.key === 'free_cars') && /^not known: Uber\u2019s bookings are read up to \w{3} \d{1,2} \w{3}, \d\d:\d\d$/.test(f?.say || ''), f || late.items.find((x) => x.key === 'free_cars')); await q(`DELETE FROM collection_run WHERE fleet_id = 'made-up'`); }
  await q(`INSERT INTO driver (id, full_name) VALUES (9901, 'Test Planned')`); await q(`INSERT INTO shift_plan (day, shift, plate, fleet_id, person_id, how, entered_by) VALUES ($1::date, 'day', 'FREE3', 'egari', 9901, 'typed', 'ahsan')`, [today]);
  const m = await live(); const again = (await get('/api/shift/day')).body; check('once today is planned: the cars with nobody on the plan, the number of the plan’s own page', m.free_cars.ask.cars === 'free' && m.free_cars.count === again.counts.free && /nobody on the plan/.test(m.free_cars.text), [m.free_cars, again.counts]);
  await q(`UPDATE shift_plan SET undone_at = now(), undone_by = 'ahsan', undone_why = 'made up' WHERE plate = 'FREE3'`);
  const e = await collectTodo(q); check('the morning e-mail is never told what is true for an hour', !e.items.some((x) => ['free_cars', 'late_now'].includes(x.key)) && e.asked === SOURCES.length + PARTS.length && (await get('/api/to-do')).body.asked === e.asked + NOW.length);
  check('no name and no plate in either line', NOW.length === 2 && !/FREE\d|Test /.test(JSON.stringify(Object.values(l).filter((x) => ['free_cars', 'late_now'].includes(x.key))))); }

console.log('\n4. who is shown what');
const line = (b, k) => b.items.some((x) => x.key === k);
as(null); let r = await get('/api/to-do'); check('nobody signed in: every line, and the jobs to choose from', r.status === 200 && r.body.signed_in === false && line(r.body, 'garage_late') && line(r.body, 'question_late') && r.body.jobs.some((j) => j.code === 'CLK') && !r.body.jobs.some((j) => j.code === 'WALL'));
as('OPS'); r = await get('/api/to-do'); check('Operations: the garage and the bookings, and not Finance’s questions', line(r.body, 'garage_late') && line(r.body, 'no_driver') && !line(r.body, 'question_late') && r.body.items.every((x) => x.owners.includes('OPS')), r.body.items?.map((x) => x.key));
as('FIN'); r = await get('/api/to-do'); check('Finance: the question, and not the garage', line(r.body, 'question_late') && !line(r.body, 'garage_late'));
as('OWN'); r = await get('/api/to-do'); check('the Owner: everybody’s', r.body.everybody === true && line(r.body, 'garage_late') && line(r.body, 'question_late'));
FM = { ...FM, access: { ...FM.access, preview: 'TEC' } }; r = await get('/api/to-do'); check('the Owner looking as the Technician sees the Technician’s', r.body.everybody === false && line(r.body, 'garage_late') && !line(r.body, 'question_late') && r.body.roles.join() === 'TEC');
check('what failed is named without the database’s words', !JSON.stringify(r.body).includes('why"'));
{ /* The page has the lines of My shift on top, which the e-mail never has (section 3b). */
  const keys = (l) => l.map((x) => x.key).sort().join(); as('OPS'); const page = (await get('/api/to-do')).body.items; const mail = forRoles((await collectTodo(q)).items, ['OPS']);
  check('the same rule for the page and the e-mail, but for what is true for an hour', keys(page.filter((x) => !['free_cars', 'late_now'].includes(x.key))) === keys(mail) && page.some((x) => x.key === 'free_cars'), [keys(page), keys(mail)]); }

console.log('\n5. who gets it by e-mail');
as(null); const add = (o = {}) => ({ address: 'Desk@Example.test', person: 'Test Clerk One', roles: ['CLK', 'OPS'], send_when: 'morning', by: 'ahsan', ...o });
r = await get('/api/to-do/emails'); check('nobody, until somebody is written down', r.body.count === 0 && r.body.list.length === 0);
r = await post('/api/to-do/email', add()); check('checked first: says what it would do and writes nothing', r.status === 200 && r.body.dry_run && /Test Clerk One \(desk@example.test\) gets the lines of Cash desk, Operations manager every working morning/.test(r.body.sentence) && (await q('SELECT 1 FROM todo_email')).length === 0, r.body);
r = await post('/api/to-do/email', add({ dry_run: false })); const id1 = r.body.id; check('then saved, in small letters, with who did it', r.status === 200 && (await q('SELECT address, added_by FROM todo_email'))[0].address === 'desk@example.test' && (await q('SELECT added_by FROM todo_email'))[0].added_by === 'ahsan', r.body);
for (const [what, b, s] of [['the same address again', add(), 409], ['no address', add({ address: 'desk' }), 400], ['nobody’s name', add({ address: 'b@example.test', person: '' }), 400], ['no job', add({ address: 'b@example.test', roles: [] }), 400], ['a job nobody has', add({ address: 'b@example.test', roles: ['XXX'] }), 400], ['a screen on a wall', add({ address: 'b@example.test', roles: ['WALL'] }), 400], ['no time', add({ address: 'b@example.test', send_when: '' }), 400], ['nobody who says so', add({ address: 'b@example.test', by: '' }), 400]]) { r = await post('/api/to-do/email', b); check(`refused, in words: ${what}`, r.status === s && r.body.detail?.length > 10, r); }
r = await post('/api/to-do/email', add({ replaces: id1, roles: ['CLK'], send_when: 'late', dry_run: false })); const id2 = r.body.id;
check('changing one ends the old line and keeps it', r.status === 200 && (await q('SELECT ended_why FROM todo_email WHERE id = $1', [id1]))[0].ended_why === 'changed' && (await q('SELECT count(*)::int AS n FROM todo_email WHERE ended_at IS NULL'))[0].n === 1);
const refuses = (sql, v) => q(sql, v).then(() => false, () => true);
check('a line cannot be changed or deleted behind the page', await refuses(`UPDATE todo_email SET address = 'x@example.test' WHERE id = $1`, [id2]) && await refuses('DELETE FROM todo_email WHERE id = $1', [id2]));
r = await post('/api/to-do/email/end', { id: id2, by: 'ahsan', dry_run: false }); check('taking off asks why', r.status === 400);
process.env.ADMIN_TOKEN = 'made-up-key-for-a-test';
r = await get('/api/to-do/emails'); check('without the admin key a visitor sees no whole address and may change nothing', r.body.may_change === false && r.body.list[0].address === 'd\u2022\u2022\u2022@example.test' && r.body.gone.length === 0, r.body.list);
check('…and is refused', (await post('/api/to-do/email', add({ address: 'c@example.test' }))).status === 403 && (await post('/api/to-do/email/test', { id: id2, by: 'ahsan' })).status === 403 && (await post('/api/to-do/email/end', { id: id2, why: 'left us', by: 'ahsan' })).status === 403);
check('with it, he may', (await get('/api/to-do/emails', { 'x-admin-token': 'made-up-key-for-a-test' })).body.may_change === true && (await post('/api/to-do/email', add({ address: 'c@example.test' }), { 'x-admin-token': 'made-up-key-for-a-test' })).status === 200);
delete process.env.ADMIN_TOKEN;
as('HRO', 'other@example.test'); r = await get('/api/to-do/emails'); check('a signed-in reader who may not change it is shown nobody’s address', r.body.may_change === false && r.body.list.length === 0 && r.body.count === 1 && !JSON.stringify(r.body).includes('example.test'), r.body.list);
as('CLK', 'desk@example.test'); r = await get('/api/to-do/emails'); check('…and is told that he gets it', r.body.you?.roles.join() === 'CLK' && r.body.list.length === 1);
check('the three changes ask for access.manage', ['/api/to-do/email', '/api/to-do/email/end', '/api/to-do/email/test'].every((p) => lookupEntry('POST', p)?.cap === 'access.manage')); as(null);
check('an address with its middle left out', maskAddress('longname@example.test') === 'l\u2022\u2022\u2022@example.test');

console.log('\n6. the morning e-mail');
const sent = []; const http = async (url, o) => { sent.push({ url, body: typeof o.body === 'string' ? JSON.parse(o.body) : o.body, headers: o.headers }); return { status: 200, data: { id: `made-up-${sent.length}` } }; };
const at = (day, hm) => new Date(`${day}T${hm}:00+04:00`); const MON = '2027-03-01'; const SAT = '2027-03-06';
const items = [{ key: 'cash_late', kind: 'late', count: 4, text: '4 drivers have held cash for more than 3 days.', owners: ['CLK', 'FIN'], href: ['deposits'], oldest: '2027-02-20' }, { key: 'tolls', kind: 'waiting', count: 2, text: '2 crossings are doubtful.', owners: ['FIN'], href: ['salik', 'doubtful'], ask: { month: '2027-02-01' } }].map((x) => clean(x, 't'));
let asked = 0; const reading = (o = {}) => async () => { asked += 1; return { day: MON, items, failed: [], asked: 2, ...o }; };
const round = (day, hm, o = {}) => todoEmailRun({ q, now: at(day, hm), http, dashboard: 'https://dash.example.test', collect: reading(o), ...o.over });
await q(`UPDATE todo_email SET ended_at = now(), ended_by = 'ahsan', ended_why = 'made way for section 6' WHERE ended_at IS NULL`);
r = await round(MON, '07:31'); check('nobody on the list: nothing is read and nothing is sent', r.due === 0 && asked === 0 && sent.length === 0);
const put = (a, roles, w = 'morning') => q(`INSERT INTO todo_email (address, person, roles, send_when, added_by) VALUES ($1, 'Test Person', $2::text[], $3, 'ahsan')`, [a, roles, w]);
await put('clerk@example.test', ['CLK']); await put('hr@example.test', ['HRO']); await put('fin@example.test', ['FIN'], 'late'); await put('owner@example.test', ['OWN']);
r = await round(MON, '07:31'); check('without a key nothing leaves, and the reason is written down', sent.length === 0 && r.failed === 3 && /no key for sending e-mail/.test((await q(`SELECT error FROM todo_email_send WHERE address = 'clerk@example.test'`))[0].error), r);
process.env.RESEND_API_KEY = 'made-up-for-a-test';
check('Saturday and Sunday send nothing', (await round(SAT, '07:31')).why === 'the weekend' && sent.length === 0);
await q(`INSERT INTO calendar_day (day, is_holiday, holiday_name) VALUES ('2027-03-02', true, 'A made-up holiday') ON CONFLICT (day) DO UPDATE SET is_holiday = true, holiday_name = 'A made-up holiday'`);
check('a public holiday sends nothing', (await workingDay(q, '2027-03-02')).works === false && (await round('2027-03-02', '07:31')).due === 0);
r = await round(MON, '07:46'); const to = () => sent.map((s) => [].concat(s.body.to)[0]).sort().join();
check('a send that failed is tried again, to those whose job has a line', r.sent === 3 && to() === 'clerk@example.test,fin@example.test,owner@example.test', { r, to: to() });
check('…and a day with nothing for somebody is written down, not sent', (await q(`SELECT status FROM todo_email_send WHERE address = 'hr@example.test'`))[0].status === 'nothing');
r = await round(MON, '08:31'); check('nobody gets it twice in a day', sent.length === 3 && r.due === 0);
const clerk = sent.find((s) => [].concat(s.body.to)[0] === 'clerk@example.test').body;
check('a clerk’s e-mail has the clerk’s line and link and no other', clerk.html.includes('4 drivers have held cash') && clerk.html.includes('https://dash.example.test/#deposits') && !clerk.html.includes('doubtful') && /To do, 1 Mar: 1 thing, 1 late/.test(clerk.subject), clerk.subject);
check('the Owner is told what waits for others, as counts', sent.find((s) => [].concat(s.body.to)[0] === 'owner@example.test').body.text.includes('Finance manager: 2 (1 late)'));
check('a link keeps what the list is asked', linkOf('https://d.example.test/', ['salik', 'doubtful', null], { month: '2027-02-01' }) === 'https://d.example.test/#salik/doubtful?month=2027-02-01');
sent.length = 0; const TUE = '2027-03-03'; const gap = { failed: [{ key: 'x', label: 'Hotel invoices', why: 'relation "secret" does not exist' }] };
r = await round(TUE, '07:31', gap); check('a list that could not be read is waited for', r.waiting === true && sent.length === 0);
r = await round(TUE, '08:46', gap); check('…and the last round goes without it and says so, in its own name only', r.sent >= 3 && sent.every((s) => s.body.html.includes('Hotel invoices') && !s.body.html.includes('secret')), r);
sent.length = 0; r = await round('2027-03-04', '07:31', { items: items.filter((x) => x.kind !== 'late') }); check('“only when something is late” is quiet on a day without', !to().includes('fin@'), to());
const one = (await q(`SELECT id FROM todo_email WHERE address = 'clerk@example.test' AND ended_at IS NULL`))[0].id; sent.length = 0;
let t = await todoTest({ q, id: one, http, collect: reading() }); check('a test says first what would go, and sends nothing', t.status === 200 && /^Test: To do/.test(t.subject) && sent.length === 0, t);
t = await todoTest({ q, id: one, http, collect: reading(), dry: false }); check('…then sends the same words to that one address', t.sent === true && sent.length === 1 && [].concat(sent[0].body.to)[0] === 'clerk@example.test' && sent[0].body.html.includes('4 drivers have held cash'), t);
t = await todoTest({ q, id: one, http, collect: reading(), dry: false }); check('…and not again at once', t.status === 409 && sent.length === 1, t);
check('an address that is not on the list gets none', (await todoTest({ q, id: 99999, http, collect: reading(), dry: false })).status === 404 && sent.length === 1);
const quiet = renderTodoEmail(factsFor({ day: MON, items: [], failed: [] }, { roles: ['CLK'], person: 'Test Person' })); check('nothing waiting is said in those words', quiet.text.includes('Nothing is waiting for you.'));
delete process.env.RESEND_API_KEY;

console.log('\n7. the watch over the app');
const answers = (status, body) => async () => ({ status, json: async () => body }); const up = answers(200, { ok: true, migrating: false }); const down = answers(503, { error: 'x' });
check('what counts as an answer', (await askApp('https://d.example.test', { fetchImpl: up })).ok && !(await askApp('https://d.example.test', { fetchImpl: down })).ok && !(await askApp('https://d.example.test', { fetchImpl: answers(200, { ok: true, migrating: true }) })).ok && !(await askApp('https://d.example.test', { fetchImpl: answers(200, null) })).ok && !(await askApp('https://d.example.test', { fetchImpl: async () => { throw new Error('x'); } })).ok);
const told = []; let takes = true; const publish = async (m) => { if (takes) told.push(m); return takes ? { ok: true } : { ok: false, error: 'ntfy 429' }; }; const quietLog = { info() {}, warn() {}, error() {} };
let st = newState(); let clockAt = Date.parse('2027-03-01T10:00:00+04:00'); const tick = (fetchImpl, o = {}) => { clockAt += 5 * 60e3; return appWatchTick({ q, now: clockAt, url: 'https://d.example.test', fetchImpl, publish, http, state: st, log: quietLog, ...o }); };
r = await tick(up, { url: '' }); check('no address to ask is said, not taken for an answer', r.asked === false && (await get('/api/app-watch')).body.last.ok === null);
await tick(up); await tick(down); await tick(down); check('two failures are a deploy, not an outage', told.length === 0 && (await q('SELECT count(*)::int AS n FROM app_outage'))[0].n === 0);
await tick(down); check(`the ${FAILS_TO_TELL}rd in a row sends one message`, told.length === 1 && /does not answer/.test(told[0].title) && /503/.test(told[0].message) && told[0].priority === 5, told);
await tick(down); await tick(down); check('…and no more while it lasts', told.length === 1);
st = newState(); await tick(down); check('a collector that restarts in the middle does not say it again', told.length === 1);
r = await get('/api/app-watch'); check('the page is told: down, since when, and who was told', r.body.last.ok === false && r.body.outages.length === 1 && r.body.outages[0].ended_at === null && r.body.outages[0].told_how === 'push', r.body);
await tick(up); check('one message when it is back, with how long', told.length === 2 && /answers again/.test(told[1].title) && /minutes/.test(told[1].message) && (await q('SELECT count(*)::int AS n FROM app_outage WHERE ended_at IS NULL'))[0].n === 0, told[1]);
await tick(up); check('…and then quiet', told.length === 2);
/* After "it is back", an hour of silence (review, 2026-12-28). clockAt is the last tick. */
{
  const three = async (o) => { for (let i = 0; i < 3; i += 1) await tick(down, o); }; const last = async () => (await q('SELECT told_at, told_error, back_told_at, ended_at FROM app_outage ORDER BY id DESC LIMIT 1'))[0]; const n = told.length;
  await three(); check('down again within the hour: nobody is told, and the page says why', told.length === n && (await last()).told_at === null && /within one hour/.test((await last()).told_error), await last());
  await tick(up); check('…nor that it is back', told.length === n && (await last()).ended_at !== null && (await last()).back_told_at === null, told.slice(n));
  st = newState(); await three(); check('a collector that restarts keeps the hour', told.length === n, told.slice(n));
  for (let i = 0; i < 6 && told.length === n; i += 1) await tick(down);
  check('still down when the hour is over, one message goes and says how often it stopped in between', told.length === n + 1 && /does not answer/.test(told[n].title) && /It also stopped once between Mon 1 Mar 10:45/.test(told[n].message), told.slice(n));
  await tick(up); check('and one when it is back', told.length === n + 2 && /answers again/.test(told[n + 1].title), told.slice(n));
  clockAt += 60 * 60e3; const m = told.length; await three(); check('more than an hour later it is told at once, with nothing in between to say', told.length === m + 1 && !/also stopped/.test(told[m].message), told.slice(m)); await tick(up); clockAt += 60 * 60e3; await tick(up);
}
takes = false; sent.length = 0; await tick(down); await tick(down); await tick(down); check('a push nobody took is written down as told to nobody', (await q('SELECT told_at, told_error FROM app_outage WHERE ended_at IS NULL'))[0].told_at === null && /429/.test((await q('SELECT told_error FROM app_outage WHERE ended_at IS NULL'))[0].told_error));
process.env.RESEND_API_KEY = 'made-up-for-a-test'; await tick(down); check('…and goes by e-mail, to the Owner’s address on the list and to nobody else', to() === 'owner@example.test' && /does not answer/.test(sent[0].body.subject), to());
await tick(down); check('…once', sent.length === 1); takes = true; await tick(up); delete process.env.RESEND_API_KEY;
const gone = () => Promise.reject(new Error('the database is gone')); st = newState(); clockAt += 60 * 60e3; const n0 = told.length; for (let i = 0; i < 3; i += 1) await tick(down, { q: gone });
check('with the database down as well, the message still goes', told.length === n0 + 1);
await tick(up); check('…and the outage is written down when it is back', told.length === n0 + 2 && (await q(`SELECT said FROM app_outage ORDER BY id DESC LIMIT 1`))[0].said.includes('database'));
const idx = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
check('the collector starts both', /cron\.schedule\('31,46 7,8 \* \* 1-5', \(\) => withPinnedSettings\(\(\) => todoEmailRun/.test(idx) && /setInterval\(appWatch, 5 \* 60_000\)/.test(idx));

console.log('\n8. how a day is said');
const say = (d) => d.slice(8); check('late, today, in a while', whenOf({ kind: 'late', due: '2027-03-01' }, '2027-03-03', say) === 'due 01, 2 days late' && whenOf({ kind: 'today', due: '2027-03-03' }, '2027-03-03', say) === 'due today' && whenOf({ kind: 'expiring', due: '2027-03-05' }, '2027-03-03', say) === 'the first on 05, in 2 days' && whenOf({ kind: 'waiting', oldest: '2027-03-02' }, '2027-03-03', say) === 'the oldest is from 02, 1 day ago');
check('a list kept on two pages opens the one the reader may see', placeOf({ owners: ['HRO', 'FIN'], href: ['charging'], href_for: { HRO: ['same-person'] } }, ['HRO'])[0] === 'same-person' && placeOf({ owners: ['HRO', 'FIN'], href: ['charging'], href_for: { HRO: ['same-person'] } }, ['FIN'])[0] === 'charging');
check('nothing of this suite reached outside', outside.length === 0, outside);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
