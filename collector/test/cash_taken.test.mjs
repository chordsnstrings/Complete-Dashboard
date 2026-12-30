/* CASH OPERATIONS TAKES FROM A DRIVER, ACCEPTED BY ACCOUNTS: what counts and from
   when, once and only once, who may answer, who sees what — over a real database
   (PGlite) and the whole API as it is mounted.
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30. The operator: "Operations Manager can
   record cash, Accounts will have to accept that". Made-up drivers only.

   REVERSIONS: see the end of the file. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { todoItems } from '../api/cash_taken_routes.js';
import { todoItems as cashTodo } from '../api/cash_todo.js';
import { collectTodo } from '../api/todo_sources.js';
import { takenWaiting } from '../api/cash_taken.js';
import { followPayFold } from '../src/pay/fold.js';
import { lookupEntry } from '../api/access/manifest.js';
import { shapeBody } from '../api/access/shape.js';
import { ROLE, ROLES } from '../api/public/access_model.js';
import { dubaiIso } from '../src/util.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x))?.slice(0, 900)}`); } };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const db = new PGlite(); await applySchema(db); const q = async (t, v = []) => (await db.query(t, v)).rows;
const { port, server } = await mountAll(db, { pre: (app) => app.use((req, _res, next) => { const e = req.get('x-test-user'); if (e) req.fm = { kind: 'user', user: { id: 1, email: e } }; next(); }) });
const base = `http://127.0.0.1:${port}`;
const get = async (p, user = null) => (await fetch(`${base}${p}`, { headers: user ? { 'x-test-user': user } : {} })).json();
const send = async (p, b, user = null) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) }, body: JSON.stringify({ by: 'ahsan', entered_by: 'ahsan', dry_run: false, ...b }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const said = (r) => r.body?.detail || r.body?.refused?.join(' ') || r.body?.sentence || JSON.stringify(r.body);
/* Ahsan is Operations here, Haseeb and Shohaib are Accounts. */
const take = (o, user) => send('/api/cash/taken', { no_proof_why: 'made up', ...o }, user);
const accept = (ids, total, o = {}, user = null) => send('/api/cash/taken/answer', { by: 'haseeb', answer: 'accept', ids, total, ...o }, user);
const back = (ids, why, o = {}) => send('/api/cash/taken/answer', { by: 'haseeb', answer: 'back', ids, why, ...o });
let n = 0;
const driver = async (id, name, fleet = 'ecosine') => { await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [id, name]); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber', $1, $2, 'human')`, [`u-${id}`, id]); await q(`INSERT INTO driver_platform_state (platform, driver_ext_id, fleet_id) VALUES ('uber', $1, $2)`, [`u-${id}`, fleet]); };
const fare = (id, price, day, fleet = 'ecosine') => { n += 1; return q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price) VALUES ('uber', $1, $2, 'T00001', $3, 'Test', $4, 10, 'completed', 'cash', $5)`, [`T-${n}`, fleet, `u-${id}`, `${plus(today, -day)}T10:00:00+04:00`, price]); };
const heldBy = async (id) => (await get(`/api/money/cash-held?_=${Math.random()}`)).people.find((p) => Number(p.person_id) === id);
const entries = (id) => q(`SELECT id::int AS id, amount::text AS amount, type_code, to_char(effective_on, 'YYYY-MM-DD') AS on, entered_by, receipt_sha, note, settles_via FROM driver_ledger WHERE person_id = $1 ORDER BY id`, [id]);
const asks = async () => (await q(`SELECT count(*)::int AS n FROM ledger_ask`))[0].n;
const listed = async (id, user = null) => { const d = await get('/api/cash/taken', user); return [...d.waiting, ...d.answered].find((x) => x.id === id); };
const SHA = 'c'.repeat(64); await q(`INSERT INTO driver_ledger_receipt (sha256, bytes, byte_len, content_type, uploaded_by, expires_on) VALUES ($1, '\\x89504e47', 4, 'image/png', 'test', '2027-12-31')`, [SHA]);
await driver(1, 'Test Driver One'); await fare(1, 900, 3); await fare(1, 650.35, 2);
await driver(2, 'Test Driver Two', 'egari'); await fare(2, 700, 2, 'egari');
await driver(3, 'Test Driver Three'); await fare(3, 400, 2);

console.log('\n1. recorded, with what it needs');
for (const [b, want, words] of [[{ person_id: 1 }, 400, /amount/i], [{ amount: 10 }, 400, /driver/i], [{ person_id: 999, amount: 10 }, 404, /not on our records/], [{ person_id: 1, amount: '10.555' }, 400, /AED/], [{ person_id: 1, amount: -5 }, 400, /AED/], [{ person_id: 1, amount: 0 }, 400, /cannot be 0/],
  [{ person_id: 1, amount: 10, no_proof_why: '' }, 400, /picture of the receipt or of the signed paper, or say why/], [{ person_id: 1, amount: 10, receipt_sha: 'd'.repeat(64) }, 400, /did not arrive/],
  [{ person_id: 1, amount: 10, taken_at: `${plus(today, 2)}T10:00` }, 400, /in the future/], [{ person_id: 1, amount: 10, by: 'somebody' }, 400, /Choose who is recording/]]) { const r = await take(b); check(`refused in words: ${JSON.stringify(b).slice(0, 70)}`, r.status === want && words.test(said(r)), r); }
let r = await take({ person_id: 1, amount: '500.10', dry_run: true }); check('a check writes nothing and says what it would do', r.status === 200 && await asks() === 0 && /AED 500\.10 taken from Test Driver One on .* waits for Accounts/.test(said(r)), r);
r = await take({ person_id: 1, amount: '500.10', taken_at: `${plus(today, -1)}T21:40`, receipt_sha: SHA, no_proof_why: null, note: 'At the airport' }); const A = r.body.id;
check('recorded: the driver, the amount to the fils, the day and the hour, the picture', r.status === 200 && (await q(`SELECT amount::text AS a, to_char(effective_on, 'YYYY-MM-DD') AS on, receipt_sha AS s, limit_aed::text AS l, type_code AS t FROM ledger_ask WHERE id = $1`, [A])).map((x) => [x.a, x.on, x.s, x.l, x.t].join('|')).join() === `500.10|${plus(today, -1)}|${SHA}|0.00|cash_deposit`, r);
let row = await listed(A); check('the list says who took it, when and what they wrote', row.state === 'waiting' && row.by === 'ahsan' && row.taken_at === `${plus(today, -1)} 21:40` && row.words === 'At the airport' && row.name === 'Test Driver One' && row.amount === 500.1, row);
r = await take({ person_id: 1, amount: '500.10', taken_at: `${plus(today, -1)}T22:00` }); check('the same again, or an answer that was lost: refused, saying who has it and when', r.status === 409 && r.body.duplicate && /already waits for Accounts\. Ahsan recorded it at/.test(said(r)) && await asks() === 1, r);
r = await take({ person_id: 1, amount: '500.10', taken_at: `${plus(today, -1)}T22:00`, allow_duplicate: true, dry_run: true }); check('…unless a person says that it is a second one', r.status === 200, r);
{ const both = await Promise.all([take({ person_id: 3, amount: 40 }), take({ person_id: 3, amount: 40 })]); check('two at the same moment: one is kept', both.map((x) => x.status).sort().join() === '200,409' && await asks() === 2, both.map((x) => x.status)); }
const C = (await get('/api/cash/taken')).waiting.find((x) => x.person_id === 3).id;

console.log('\n2. until it is accepted it is not money received');
let h = await heldBy(1); check('what the driver holds does not change, and what waits is said beside it', h.with_driver === 1550.35 && h.taken?.amount === 500.1 && h.taken.count === 1 && h.taken.since === plus(today, -1) && h.taken.by.join() === 'Ahsan', h);
check('nothing is on any driver\u2019s account', (await entries(1)).length === 0 && (await entries(3)).length === 0);
const box = async () => (await get(`/api/cash/box?_=${Math.random()}`)).boxes[0];
await send('/api/cash/box/count', { by: 'haseeb', pieces: { 100: 3 }, counted_by: 'Test Clerk' }); check('the counted cash box holds what was counted', (await box()).should_hold === 300, await box());
const day = await get('/api/cash/day'); check('the cash of the day has it beside the driver, not in the sum', day.rows.find((x) => x.person_id === 1).taken.amount === 500.1 && day.rows.find((x) => x.person_id === 1).holds === 1550.35 && day.handed_in === 0, day.rows);
check('the driver\u2019s own money page says it too', (await get('/api/driver/money-statement?person=1')).taken?.amount === 500.1);
const stop = async (id) => (await get(`/api/cash-stop?_=${Math.random()}`)).rows.find((x) => x.person_id === id);
let s = await stop(1); check('above AED 1,000: still on the list to block, and the row says that cash was taken', s.state === 'block' && s.held === 1550.35 && s.taken.amount === 500.1 && s.taken.by.join() === 'Ahsan', s);
await send('/api/cash-stop', { what: 'blocked', person_ids: [1] }); r = await take({ person_id: 1, amount: 700 }); const B = r.body.id; s = await stop(1);
check('blocked, and 1,200.10 of the 1,550.35 taken: nobody is asked to allow Uber cash again', s.state === 'waits' && s.taken.count === 2 && s.taken.amount === 1200.1, s);

console.log('\n3. the other readers of the same table leave it out');
check('it is no advance that waits for a second person', (await get('/api/cash/waiting')).waiting.length === 0 && !(await cashTodo(q, { today })).some((x) => x.key === 'cash:ask'), await get('/api/cash/waiting'));
r = await send('/api/cash/answer', { by: 'haseeb', what: 'ask', id: A, answer: 'approve' }); check('and it cannot be approved as one, by a right that is not Accounts\u2019', r.status === 404 && /Cash hand-in/.test(said(r)) && (await entries(1)).length === 0, r);
r = await send('/api/cash/withdraw', { what: 'ask', id: A, why: 'trying' }); check('nor taken back as one', r.status === 404 && (await listed(A)).state === 'waiting', r);

console.log('\n4. the to-do lines');
let t = await todoItems(q, { today }); check('one line for Finance and the cash desk, by drivers, that opens Cash hand-in', t.length === 1 && t[0].owners.join() === 'FIN,CLK' && t[0].count === 2 && t[0].href.join() === 'deposits' && t[0].kind === 'today' && t[0].text === 'Cash Operations took from 2 drivers waits for Accounts. Accept it or send it back.', t);
check('…late from the second day on', (await todoItems(q, { today: plus(today, 1) }))[0].kind === 'late');
check('one fleet has its own', (await todoItems(q, { today, fleet: 'egari' })).length === 0 && (await todoItems(q, { today, fleet: 'ecosine' }))[0].count === 2);
const all = await collectTodo(q); check('it is on the list everybody opens', all.items.some((x) => x.key === 'cash-taken:waits') && !all.failed.length, all.failed);

console.log('\n5. accepted');
r = await accept([A], 500.1, { by: 'ahsan' }); check('never by the person who took it', r.status === 400 && /somebody else must accept it/.test(said(r)) && (await entries(1)).length === 0, r);
r = await take({ person_id: 2, amount: 50 }, 'Ops@Example.test'); const own = r.body.id; r = await accept([own], 50, {}, 'ops@example.test'); check('…nor by the same account in other letters', r.status === 400 && /somebody else/.test(said(r)), r);
let raw = null; try { await q(`UPDATE ledger_ask SET approved_by = 'OPS@example.test', approved_at = now(), entry_id = 1 WHERE id = $1`, [own]); } catch (e) { raw = e.message; } check('…and the database refuses it by itself', raw != null, raw);
r = await accept([A, B], 1200); check('a total that is not the sum of the rows accepts nothing', r.status === 409 && r.body.total === 1200.1 && (await entries(1)).length === 0, r);
r = await accept([A], null); check('…nor does no total at all', r.status === 409 && (await entries(1)).length === 0, r);
r = await accept([A, B], 1200.1, { dry_run: true }); check('a check says the total and writes nothing', r.status === 200 && r.body.total === 1200.1 && r.body.ready && (await entries(1)).length === 0 && (await listed(A)).state === 'waiting', r);
const race = await Promise.all([accept([A], 500.1), accept([A], 500.1, { by: 'shohaib' })]); const e1 = await entries(1);
check('two people accept at the same moment: one entry, and the other is told by whom', race.map((x) => x.status).sort().join() === '200,409' && e1.length === 1 && /accepted the AED 500\.10 of Test Driver One already/.test(said(race.find((x) => x.status === 409))), race.map(said));
check('the ordinary hand-in: the exact amount, the day it was taken, under the name of who took it, with the picture', e1[0].amount === '-500.10' && e1[0].type_code === 'cash_deposit' && e1[0].on === plus(today, -1) && e1[0].entered_by === 'ahsan' && e1[0].receipt_sha === SHA && e1[0].settles_via === 'cash' && e1[0].note === 'At the airport', e1);
const winner = race.find((x) => x.status === 200); const who = (await listed(A)).answered_by;
r = await accept([A], 500.1, { by: who }); check('the answer was lost and it is sent again: told what was done, nothing written', r.status === 200 && r.body.again && r.body.entries[0].receipt_no === winner.body.entries[0].receipt_no && /Nothing was written a second time/.test(said(r)) && (await entries(1)).length === 1, r);
row = await listed(A); check('the list says who accepted it and the receipt', row.state === 'accepted' && ['haseeb', 'shohaib'].includes(row.answered_by) && row.receipt_no === winner.body.entries[0].receipt_no && row.entry_id === e1[0].id, row);
const reg = (await get(`/api/ledger/entries?person_id=1`)).entries[0]; check('…and so does the driver\u2019s account', reg.entered_by === 'ahsan' && reg.approved_by === who, reg);
check('one line in the record of who did what, for each step', (await q(`SELECT action, actor FROM driver_ledger_audit WHERE person_id = 1 AND action <> 'dry_run' ORDER BY id`)).map((x) => `${x.action}:${x.actor === who ? 'accounts' : x.actor}`).join() === 'take_cash:ahsan,take_cash:ahsan,insert:ahsan,accept_cash:accounts', await q(`SELECT action, actor, why FROM driver_ledger_audit WHERE person_id = 1 ORDER BY id`));

console.log('\n6. from which day it counts');
h = await heldBy(1); check('the driver holds that much less, from the day it was taken', h.with_driver === 1050.25 && h.last_hand_in?.on === plus(today, -1) && h.last_hand_in.amount === 500.1, h);
let b = await box(); check('the box that was counted between the two has the notes come in after the count', b.should_hold === 800.1 && b.lines.some((l) => l.amount === 500.1 && l.on === today) && !b.settled.length, b);
s = await stop(1); check('the driver is still above the limit: still blocked', s.state === 'waits' && s.taken.amount === 700, s);
await accept([B], 700); s = await stop(1); check('accepted, and under it: allow Uber cash again', s.state === 'allow' && s.held === 350.25 && s.taken === null, s);

console.log('\n7. typed at the desk while it waits');
r = await send('/api/ledger/entry', { by: undefined, entered_by: 'haseeb', person_id: 3, person_name: 'Test Driver Three', type_code: 'cash_deposit', amount: 40, settles_via: 'cash', effective_on: today, note: 'handed in', receipt_sha: SHA });
check('the single form asks first: it is most often the same notes', r.status === 400 && r.body.duplicate?.waits === true && /accept it at the top of Cash hand-in/.test(said(r)) && (await entries(3)).length === 0, r);
r = await send('/api/ledger/entry', { entered_by: 'haseeb', person_id: 3, person_name: 'Test Driver Three', type_code: 'cash_deposit', amount: 60, settles_via: 'cash', effective_on: today, note: 'handed in', receipt_sha: SHA, allow_duplicate: true }); check('…and takes it when a person says that it is other cash', r.status === 200 && (await entries(3)).length === 1, r);
r = await send('/api/ledger/entry', { entered_by: 'haseeb', person_id: 3, person_name: 'Test Driver Three', type_code: 'cash_deposit', amount: 60, settles_via: 'cash', effective_on: today, note: 'handed in', receipt_sha: SHA }); check('the same amount stands on that day already AND cash waits: one question that says both, since one answer goes past both', r.status === 400 && !!r.body.duplicate && /AED 40\.00 taken by .* waits for Accounts/.test(said(r)) && /AED 60\.00 of .* is on the account already too, saved by Haseeb/.test(said(r)) && (await entries(3)).length === 1, r);
r = await send('/api/ledger/entry', { entered_by: 'haseeb', person_id: 3, person_name: 'Test Driver Three', type_code: 'cash_deposit', amount: 5, settles_via: 'bank', effective_on: today, note: 'paid into the bank', receipt_sha: SHA, dry_run: true }); check('cash paid into the bank is not asked about', r.status === 200, r);
r = await send('/api/cash/day', { by: 'haseeb', day: today, receipt_sha: SHA, rows: [{ person_id: 2, amount: 50 }] }); check('the list of one day asks too', r.status === 409 && /AED 50\.00 taken by ops@example\.test on .* waits for Accounts\. If this is that cash/i.test(r.body.doubts?.[0]?.why || ''), r);
r = await accept([C], 40); check('another hand-in of that day: asked before it is accepted', r.status === 409 && /AED 60\.00 is already recorded for that day, by Haseeb/.test(r.body.doubts?.[0]?.why || '') && (await entries(3)).length === 1, r);
r = await accept([C], 40, { sure: [C] }); check('…and accepted when a person says that it is right', r.status === 200 && (await entries(3)).length === 2, r);
await driver(4, 'Test Driver Four'); await fare(4, 100, 1); const D4 = (await take({ person_id: 4, amount: 130 })).body.id; r = await accept([D4], 130); check('more than the driver holds: said to Accounts, with how much', r.status === 409 && /AED 30\.00 more than the AED 100\.00 this driver holds at most/.test(r.body.doubts[0].why), r);
check('…and never to Operations, who see no balance', !/holds/.test(said(await take({ person_id: 4, amount: 9000, dry_run: true }))));

console.log('\n8. sent back, and taken back');
r = await back([D4], ''); check('sending back asks why', r.status === 400 && /why/.test(said(r)), r);
r = await back([D4], 'only 100 in the envelope'); row = await listed(D4); check('sent back: nothing on the account, and the reason stands', r.status === 200 && row.state === 'sent_back' && row.why === 'only 100 in the envelope' && row.answered_by === 'haseeb' && (await entries(4)).length === 0 && !(await heldBy(4)).taken, [r, row]);
r = await back([D4], 'only 100 in the envelope'); check('sent twice: said, not done twice', r.status === 200 && r.body.again, r);
r = await accept([D4], 130); check('it cannot be accepted after that', r.status === 409 && /sent it back, because "only 100 in the envelope"/.test(said(r)) && (await entries(4)).length === 0, r);
t = (await todoItems(q, { today })).find((x) => x.key === 'cash-taken:back'); check('a line for Operations, which opens their own page', t?.owners.join() === 'OPS' && t.count === 1 && t.href.join() === 'cash-taken' && row.to_do === true, t);
const D5 = (await take({ person_id: 4, amount: 100 })).body.id; check('recorded again with the right amount: the line is gone', !(await todoItems(q, { today })).some((x) => x.key === 'cash-taken:back') && (await listed(D4)).to_do === false);
r = await send('/api/cash/taken/undo', { by: 'haseeb', id: D5, why: 'not mine' }); check('only the one who took it takes it back', r.status === 400 && /only they can/.test(said(r)), r);
r = await send('/api/cash/taken/undo', { id: D5 }); check('…with a reason', r.status === 400 && (await listed(D5)).state === 'waiting', r);
r = await send('/api/cash/taken/undo', { id: D5, why: 'wrong driver' }); check('…and while it is open', r.status === 200 && (await listed(D5)).state === 'taken_back', r);
r = await send('/api/cash/taken/undo', { id: A, why: 'too late' }); check('not once Accounts accepted it', r.status === 409 && /accepted it already/.test(said(r)), r);
check('what they took back is not asked of them as sent back, and the older line returns', (await listed(D5)).to_do === false && (await todoItems(q, { today })).find((x) => x.key === 'cash-taken:back')?.count === 1);
raw = null; try { await q(`UPDATE ledger_ask SET amount = 1 WHERE id = $1`, [A]); } catch (e) { raw = e.message; } check('nobody edits the amount, not even in the table', /never edited/.test(raw || ''), raw);
{ const e = (await take({ person_id: 4, amount: 20 })).body.id; const both = await Promise.all([accept([e], 20), send('/api/cash/taken/undo', { id: e, why: 'a mistake' })]); const st = (await listed(e)).state; const has = (await entries(4)).length;
  check('accepted and taken back at the same moment: the first one stands and the other is told', both.map((x) => x.status).sort().join() === '200,409' && ((st === 'accepted' && has === 1) || (st === 'taken_back' && has === 0)), [both.map(said), st, has]); }

console.log('\n9. several at once, all or none');
await driver(5, 'Test Driver Five'); await fare(5, 1000, 1); await driver(6, 'Test Driver Six'); await fare(6, 1000, 1);
const five = []; for (const [p, a] of [[5, '0.10'], [5, '0.20'], [6, '333.33']]) five.push((await take({ person_id: p, amount: a })).body.id);
r = await accept([...five, own], 383.63, { by: 'ahsan' }); check('one of them is the person\u2019s own: none is accepted', r.status === 400 && (await entries(5)).length === 0 && (await entries(6)).length === 0, r);
r = await accept(five, 333.63); check('three rows of two drivers, the sum to the fils', r.status === 200 && r.body.total === 333.63 && r.body.count === 3 && new Set(r.body.entries.map((x) => x.receipt_no)).size === 3 && (await entries(5)).map((x) => x.amount).join() === '-0.10,-0.20', r);
r = await accept([five[0], 999999], 0.1); check('one that is not there: said', r.status === 404, r);
r = await accept([own], 50); check('typed by somebody signed in: a name that is only pressed does not accept it', r.status === 400 && /Sign in to approve it/.test(said(r)), r);
r = await accept([own], 50, {}, 'accounts@example.test'); check('…another account does', r.status === 200 && (await entries(2))[0].entered_by === 'ops@example.test', r);

console.log('\n10. a month that is closed');
const lastM = `${plus(`${today.slice(0, 7)}-01`, -1).slice(0, 7)}-01`; const inLast = plus(lastM, 9);
const old = (await take({ person_id: 6, amount: 25, taken_at: `${inLast}T10:00` })).body.id;
const m = (await get(`/api/costs/month?month=${lastM}`)); const line = (m.checks || []).find((x) => x.key === 'cashbox');
check('the month close holds while cash of that month waits, and says where it is accepted', line && line.may_leave === false && line.href === 'deposits' && /1 hand-in Operations took from drivers, AED 25\.00, waits for Accounts, on Cash hand-in/.test(line.says), line || m);
await q(`INSERT INTO period_lock_event (month, action, by_whom, why) VALUES ($1, 'closed', 'haseeb', 'made up')`, [lastM]).catch(async () => q(`INSERT INTO period_lock_event (month, action, by_whom) VALUES ($1, 'closed', 'haseeb')`, [lastM]));
r = await take({ person_id: 6, amount: 30, taken_at: `${inLast}T11:00` }); check('nothing is recorded into a closed month', r.status === 409 && /is closed/.test(said(r)), r);
r = await accept([old], 25, { sure: [old] }); check('nor accepted into one: the month is opened, or it is sent back; the day is never moved', r.status === 409 && /reopen the month/.test(said(r)) && /send this back/.test(said(r)) && (await listed(old)).state === 'waiting', r);
r = await back([old], 'the month is closed'); check('it can be sent back', r.status === 200);

console.log('\n11. two records of one driver become one');
await driver(7, 'Test Driver Seven'); await fare(7, 300, 1); await driver(8, 'Test Driver Seven again'); const two = (await take({ person_id: 8, amount: 120 })).body.id;
await followPayFold(q, 7, [8]); check('what waits follows the record that is kept', (await takenWaiting(q)).get(7)?.amount === 120 && (await listed(two)).name === 'Test Driver Seven', [...(await takenWaiting(q))]);
r = await accept([two], 120); check('…and is written on it', r.status === 200 && (await entries(7)).length === 1 && (await entries(8)).length === 0 && (await heldBy(7)).with_driver === 180, r);

console.log('\n12. a driver who leaves');
await driver(9, 'Test Driver Nine'); await fare(9, 500, 5); await take({ person_id: 9, amount: 500 });
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (9, 'cancelled', NULL, $1, $1, $1, 'resigned', 'ahsan')`, [plus(today, -2)]);
const lv = await get('/api/leavers/one?person=9'); check('the leaving list says what waits', lv.cash_taken?.amount === 500 && lv.cash_held === 500, lv);
process.env.PAY_BY_DRIVER = 'practice'; const lm = await get('/api/leavers/money?person=9'); delete process.env.PAY_BY_DRIVER; const now = lm.now; check('the last money waits for the answer: paid now, the cash would be kept back from pay though it was handed over', now?.blocks.some((x) => x.key === 'cash_taken' && /^AED 500\.00 taken by Ahsan on .*, waits for Accounts$/.test(x.text)) && now.net == null, now?.blocks || lm);

console.log('\n13. who sees what');
await take({ person_id: 5, amount: 11 }, 'one@example.test'); await take({ person_id: 6, amount: 7654.32 }, 'two@example.test');
const entry = lookupEntry('GET', '/api/cash/taken'); const mine = await get('/api/cash/taken', 'one@example.test'); const as = (role, body = mine) => shapeBody(structuredClone(body), entry, ROLE[role].levels).body;
check('a signed-in reader has their own rows, with the amount they typed', mine.signed_in && mine.mine.length === 1 && mine.mine[0].amount === 11 && mine.mine_waits === 11, mine.mine);
check('Operations: their own rows and nobody else\u2019s, no total of anybody', as('OPS').mine[0].amount === 11 && as('OPS').waiting == null && as('OPS').answered == null && as('OPS').waiting_total == null && !/7654|7,654/.test(JSON.stringify(as('OPS'))), as('OPS'));
check('Finance, the cash desk and the Owner: every row and the total', ['FIN', 'CLK', 'OWN'].every((c) => as(c).waiting.some((x) => x.amount === 7654.32) && as(c).waiting_total === mine.waiting_total));
check('…and a dispatcher, HR and the technician: neither', ['DSP', 'HRO', 'TEC'].every((c) => !/7654/.test(JSON.stringify(as(c)))), as('DSP'));
const door = (method, path) => { const e = lookupEntry(method, path); return ROLES.map((x) => x.code || x).filter((c) => ROLE[c]?.caps && (c === 'OWN' || (ROLE[c].caps.includes(e.cap) && ROLE[c].levels[e.subject]))).sort().join(); };
check('taking it: Operations (and the Owner)', door('POST', '/api/cash/taken') === 'OPS,OWN' && door('POST', '/api/cash/taken/undo') === 'OPS,OWN' && door('POST', '/api/picture/cash') === 'OPS,OWN', [door('POST', '/api/cash/taken'), door('POST', '/api/picture/cash')]);
check('accepting it: Finance, the cash desk and the Owner', door('POST', '/api/cash/taken/answer') === 'CLK,FIN,OWN', door('POST', '/api/cash/taken/answer'));
const st2 = lookupEntry('GET', '/api/cash-stop'); await fare(5, 2000, 0); const cs = await get('/api/cash-stop'); const forOps = shapeBody(structuredClone(cs), st2, ROLE.OPS.levels).body.rows.find((x) => x.person_id === 5); check('on Block Uber cash trips Operations read that cash was taken, by whom and since when, and no amount', forOps.taken.by.join() === 'one@example.test' && forOps.taken.amount == null && cs.rows.find((x) => x.person_id === 5).taken.amount === 11, forOps);
check('one fleet has its own rows', (await get('/api/cash/taken?fleet=egari')).waiting.every((x) => x.person_id === 2) && (await get('/api/cash/taken?fleet=ecosine')).waiting.length > 0);
{ const f = await fetch(`${base}/api/cash/taken?fleet=egari`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, person_id: 6, amount: 5, no_proof_why: 'made up' }) }); check('a manager of one fleet records nothing for a driver of the other', f.status === 400 && /does not drive for this fleet/.test((await f.json()).detail)); }

console.log('\n14. the picture');
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]); const up = await fetch(`${base}/api/picture/cash?by=ahsan`, { method: 'POST', headers: { 'content-type': 'image/png', 'x-test-user': 'one@example.test' }, body: png }); const pic = await up.json(); check('Operations sends it through a door of its own', up.status === 200 && /^[0-9a-f]{64}$/.test(pic.sha256), pic);
const see = async (user, sha = pic.sha256) => (await fetch(`${base}/api/picture/cash/${sha}`, { headers: { 'x-test-user': user } })).status;
check('before a record points at it nobody reads it there', await see('one@example.test') === 404); await take({ person_id: 6, amount: 12, receipt_sha: pic.sha256, no_proof_why: null }, 'one@example.test');
check('the person who took that cash reads it back, and nobody else through this door', await see('one@example.test') === 200 && await see('two@example.test') === 404); check('Accounts reads it at the desk\u2019s own address', (await fetch(`${base}/api/ledger/receipt/${pic.sha256}`)).status === 200);
check('a slip of the desk is not readable through it', await see('one@example.test', SHA) === 404);

server?.close?.();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

/* REVERSIONS, each run on 2026-12-30, each failed as named, then put back:
     cash_taken_routes.js
       refuseOwn() out of the answer → "never by the person who took it" (the
         table's own check then stops it, with a server error in place of words);
       the clash on `approved_by` → "two people accept at the same moment";
       the answer to a repeat → "the answer was lost and it is sent again" is an
         error, and so is sending back twice;
       the total held against the sum → "a total that is not the sum of the rows";
       closedMonthRefusal() out of the answer → "nor accepted into one" (writeEntry
         refuses it still, without saying that it can be sent back);
       …and out of the recording → "nothing is recorded into a closed month";
       the doubts let through → "another hand-in of that day", "more than the
         driver holds";
       the question about a repeat → "the same again", "two at the same moment";
       the taker's check out of undo → "only the one who took it takes it back";
       noProofWhy not passed on → nothing without a picture can be accepted;
     cash_box.js, the day of the entry in place of the later of the two days →
       "the box that was counted between the two";
     month_close.js, the line about what waits → "the month close holds";
     ledger_ask.js, NOT TAKEN out of the list → "it is no advance that waits"; out
       of the answer → "it cannot be approved as one"; handIn() → "the single form
       asks first";
     cashbox_routes.js, the doubt → "the list of one day asks too";
     cash_todo.js, NOT TAKEN → "it is no advance that waits for a second person";
     last_money.js, the line → "the last money waits for the answer";
     cash_held.js, withTaken() → "what waits is said beside it";
     cash_stop.js, `taken` on the row → the row of a driver to block throws;
     cash_taken.js, BACK_OPEN without the later hand-in → "recorded again with the
       right amount: the line is gone".
   PGlite has one connection, so what two people do at once is told apart here only
   by which came first. The locks were tried on a real Postgres 16 the same day:
   25 rounds of four recordings of the same money, two people accepting all rows in
   opposite orders, a third accepting one, an undo, a list of one day and a single
   hand-in, all at once: 151 rows accepted, 151 entries, the same total to the fils,
   no answer but the expected ones and no deadlock. */
