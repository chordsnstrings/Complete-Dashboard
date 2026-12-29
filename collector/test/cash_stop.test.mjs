/* BLOCK UBER CASH TRIPS: who is on which list, the to-do lines and the saves, over
   a real database (PGlite) and the whole API as it is mounted.
   ─────────────────────────────────────────────────────────────────────────
   CASHSTOP (docs/FIX-STATUS.md), 2026-12-29. Made-up drivers only. Nothing here or
   in the code under it can reach Uber.

   REVERSIONS: see the end of the file. */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { limitOf, aboveSince, stateOf, todoItems, heldNow, GRACE_MIN } from '../api/cash_stop.js';
import { collectTodo } from '../api/todo_sources.js';
import { followPayFold } from '../src/pay/fold.js';
import { lookupEntry } from '../api/access/manifest.js';
import { shapeBody } from '../api/access/shape.js';
import { ROLE } from '../api/public/access_model.js';
import { dubaiIso } from '../src/util.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 900)}`); } };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

const db = new PGlite(); await applySchema(db); const q = async (t, v = []) => (await db.query(t, v)).rows;
const { port, server } = await mountAll(db, { pre: (app) => app.use((req, _res, next) => { const e = req.get('x-test-user'); if (e) req.fm = { kind: 'user', user: { id: 1, email: e } }; next(); }) });
const base = `http://127.0.0.1:${port}`;
const list = async (qs = '') => (await fetch(`${base}/api/cash-stop${qs}`)).json();
const post = async (p, b, user = null) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...b }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const say = (what, ids, o = {}) => post('/api/cash-stop', { what, person_ids: ids, ...o });
let n = 0;
const driver = async (id, name, fleet, platforms = ['uber']) => { await q(`INSERT INTO driver (id, full_name) VALUES ($1, $2)`, [id, name]); for (const p of platforms) await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ($1, $2, $3, 'human')`, [p, `${p}-${id}`, id]); return { id, name, fleet }; };
const cash = (d, at, price, platform = 'uber') => { n += 1; return q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, distance_km, status, payment_type, price) VALUES ($1, $2, $3, 'T00001', $4, $5, $6, 10, 'completed', 'cash', $7)`, [platform, `T-${n}`, d.fleet, `${platform}-${d.id}`, d.name, at instanceof Date ? at.toISOString() : `${plus(today, -at)}T10:00:00+04:00`, price]); };
const handIn = (d, day, amount) => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, note) VALUES ($1, $2, 'manual', 'cash_deposit', -1, 'cash', $3, 'cash', $4, 'ahsan', 'made up')`, [d.id, d.name, -amount, plus(today, -day)]);
const stateNow = async (d) => (await list()).rows.find((r) => r.person_id === d.id)?.state || null;
/* A block set some time ago: the table takes no edit of when it was set. */
const ago = (id, minutes) => q(`INSERT INTO cash_stop (person_id, fleet_id, limit_aed, held_aed, blocked_by, blocked_at) VALUES ($1, 'ecosine', 1000, 1500, 'haseeb', now() - $2 * interval '1 minute')`, [id, minutes]);

console.log('\n1. the limit, the run above it and the list a driver is on');
check('nothing set, or nothing that is an amount, is the operator’s own AED 1,000', [undefined, '', 'abc', '0', '-5', '1000 or so'].every((v) => limitOf(v ?? '') === 1000), [undefined, '', 'abc', '0', '-5'].map((v) => limitOf(v ?? '')));
check('"1,000" is a thousand and not one, and another amount is taken', limitOf('1,000') === 1000 && limitOf('AED 1,500') === 1500 && limitOf(' 750 ') === 750 && limitOf('1 200') === 1200, [limitOf('1,000'), limitOf('AED 1,500')]);
const D = (day, held) => ({ day, held });
check('above since the first day of the run that lasts until now', aboveSince([D('a', 1200), D('b', 900), D('c', 1100), D('d', 1500)], 1000) === 'c' && aboveSince([D('a', 1001)], 1000) === 'a' && aboveSince([D('a', 1200), D('b', 1000)], 1000) === null);
check('one driver, one list', stateOf({ held: 1000.01, limit: 1000 }) === 'block' && stateOf({ held: 1000, limit: 1000 }) === null && stateOf({ held: 1200, limit: 1000, stop: {} }) === 'waits' && stateOf({ held: 1200, limit: 1000, stop: {}, after: { trips: 1 } }) === 'look' && stateOf({ held: 1000, limit: 1000, stop: {}, after: { trips: 1 } }) === 'allow');

console.log('\n2. who is on the list');
check('nobody holds anything: nothing to do, and the page answers', (await list()).rows.length === 0 && (await todoItems(q, { today })).length === 0);
const A = await driver(1, 'Test Driver One', 'ecosine'); for (const k of [6, 5, 4, 3]) await cash(A, k, 300);
const B = await driver(2, 'Test Driver Two', 'egari'); for (const k of [4, 3]) await cash(B, k, 500);
const C = await driver(3, 'Test Driver Three', 'egari', ['uber', 'bolt']); await cash(C, 2, 100); await cash(C, 2, 950, 'bolt');
const E = await driver(4, 'Test Driver Four', 'ecosine', ['bolt']); await cash(E, 2, 2000, 'bolt');
const F = await driver(5, 'Test Driver Five', 'ecosine'); await cash(F, 3, 1900); await handIn(F, 1, 1500);
const G = await driver(6, 'Test Driver Six', 'ecosine'); await cash(G, 9, 1700); await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (6, 'cancelled', NULL, $1, $1, $1, 'resigned', 'ahsan')`, [plus(today, -4)]);
let d = await list(); const ids = d.rows.map((r) => r.person_id);
check('above the limit with cash on Uber: on it, the longest above first', ids.join() === '1,3', d.rows);
check('exactly AED 1,000 is not above it', !ids.includes(B.id));
check('cash from every platform counts, and the other one is named', d.rows[1].held === 1050 && d.rows[1].also.join() === 'bolt', d.rows[1]);
check('no cash on Uber at all: nothing to block', !ids.includes(E.id));
check('cash that was handed in is off', !ids.includes(F.id));
check('a driver who left is counted, not asked about', !ids.includes(G.id) && d.left_over === 1, d.left_over);
check('above since the day the fares passed the limit', d.rows[0].since === plus(today, -3) && d.rows[0].held === 1200, d.rows[0]);
const shown = (await (await fetch(`${base}/api/money/cash-held`)).json()).people.find((p) => p.person_id === 1 || p.person_id === '1');
check('it is the figure of the Cash held page', shown.with_driver === d.rows[0].held, [shown.with_driver, d.rows[0].held]);

console.log('\n3. the to-do list');
let t = await todoItems(q, { today });
check('one line, late, for Operations and Dispatch, that opens the page', t.length === 1 && t[0].kind === 'late' && t[0].count === 2 && t[0].owners.join() === 'OPS,DSP' && t[0].href.join() === 'cash-stop' && t[0].oldest === plus(today, -3), t);
check('it says what to do, with nobody’s name', t[0].text === '2 drivers hold more than AED 1,000 in cash. Block Uber cash trips for each of them in Uber.', t[0].text);
check('one fleet has its own', (await todoItems(q, { today, fleet: 'egari' }))[0].count === 1);
const all = await collectTodo(q); check('it is on the list everybody opens', all.items.some((x) => x.key === 'cash-stop:block') && !all.failed.length, all.failed);
const H = await driver(7, 'Test Driver Seven', 'egari'); await cash(H, new Date(Date.now() - 6e4), 1300);
const alone = (await todoItems(q, { today, fleet: 'egari' })).find((x) => x.key === 'cash-stop:block'); check('one from today beside an older one is still late', alone.count === 2 && alone.kind === 'late', alone);
await q(`UPDATE trip SET status = 'rider_canceled' WHERE driver_ext_id = 'uber-3'`); const only = (await todoItems(q, { today, fleet: 'egari' }))[0]; check('only from today: for today, and in the singular', only.kind === 'today' && /^1 driver holds more than AED 1,000 in cash\. Block Uber cash trips for them in Uber\.$/.test(only.text), only);

console.log('\n4. blocked in Uber');
let r = await say('blocked', [1], { dry_run: true }); check('a check writes nothing', r.status === 200 && (await q(`SELECT 1 FROM cash_stop`)).length === 0, r);
r = await say('blocked', [1, 7], {}, 'x'); check('two at once, with who did it and what was held then', r.status === 200 && r.body.sentence === 'Uber cash is marked as blocked for 2 drivers.' && (await q(`SELECT person_id::int AS p, held_aed::float AS h, limit_aed::float AS l, blocked_by AS b, fleet_id AS f FROM cash_stop ORDER BY 1`)).map((x) => [x.p, x.h, x.l, x.b, x.f].join()).join(' ') === '1,1200,1000,ahsan,ecosine 7,1300,1000,ahsan,egari', [r, await q(`SELECT * FROM cash_stop`)]);
check('they wait for the cash now, and the to-do line is gone', await stateNow(A) === 'waits' && await stateNow(H) === 'waits' && !(await todoItems(q, { today })).length);
r = await say('blocked', [1]); check('pressed twice: who did it first is said', r.status === 409 && /Test Driver One is blocked already, by ahsan on /.test(r.body.detail), r);
r = await say('blocked', [1, 2]); check('one of two was marked already, the other is under the limit: both are said', r.status === 200 && r.body.done === 1 && /1 was marked already\. Test Driver Two is at the limit or under it by now: allow cash again in Uber\./.test(r.body.sentence) && await stateNow(B) === 'allow', r);
for (const [b, want] of [[{ what: 'blocked', person_ids: [] }, 400], [{ what: 'stop', person_ids: [1] }, 400], [{ what: 'blocked', person_ids: ['x'] }, 400], [{ what: 'blocked', person_ids: [999] }, 404], [{ what: 'blocked', person_ids: Array.from({ length: 201 }, (_, i) => i + 1) }, 400], [{ what: 'allowed', person_ids: [3] }, 409], [{ what: 'blocked', person_ids: [3], by: 'nobody' }, 400]]) { r = await post('/api/cash-stop', b); check(`refused in words: ${JSON.stringify(b).slice(0, 60)}`, r.status === want && r.body.detail.length > 10, r); }
r = await post('/api/cash-stop', { what: 'allowed', person_ids: [2] }, 'signed@example.test'); check('a signed-in person is the name on it', r.status === 200 && (await q(`SELECT allowed_by FROM cash_stop WHERE person_id = 2`))[0].allowed_by === 'signed@example.test', r);
check('it is over, and is in the list of what is over', await stateNow(B) === null && (await list()).lately.some((x) => x.person_id === 2 && x.allowed_by === 'signed@example.test'));

console.log('\n5. a cash trip after the block');
const I = await driver(8, 'Test Driver Eight', 'ecosine', ['uber', 'bolt']); await cash(I, 3, 1500); await ago(8, 300); await ago(4, 500); /* an older block beside it */
await cash(I, new Date(Date.now() - (300 - GRACE_MIN + 1) * 6e4), 40); check('one within half an hour may have been booked before it', await stateNow(I) === 'waits', (await list()).rows.find((x) => x.person_id === 8));
await cash(I, new Date(Date.now() - 200 * 6e4), 50); d = (await list()).rows.find((x) => x.person_id === 8);
check('one after that is shown, counted, and on the to-do list as late', d.state === 'look' && d.after.trips === 1 && (await todoItems(q, { today })).some((x) => x.key === 'cash-stop:look' && x.kind === 'late' && x.text === '1 driver took cash on Uber after the block. Look in Uber whether it is on.'), [d, await todoItems(q, { today })]);
await cash(I, new Date(Date.now() - 199 * 6e4), 70, 'bolt'); check('cash on another platform is no sign of it', (await list()).rows.find((x) => x.person_id === 8).after.trips === 1);
r = await say('looked', [8]); check('looked at in Uber: it waits for the cash again', r.status === 200 && await stateNow(I) === 'waits' && (await list()).rows.find((x) => x.person_id === 8).stop.checked_by === 'ahsan', r);

console.log('\n6. the cash comes in');
await handIn(A, 0, 900); check('at the limit or less: allow it again, on both lists', await stateNow(A) === 'allow' && (await todoItems(q, { today })).some((x) => x.key === 'cash-stop:allow' && x.kind === 'waiting' && x.count === 1), await todoItems(q, { today }));
r = await say('allowed', [1]); check('allowed again: nothing left to do for them', r.status === 200 && await stateNow(A) === null, r);
await cash(A, 0, 1100); check('above it a second time: on the list again', await stateNow(A) === 'block', (await list()).rows);
r = await say('blocked', [1]); check('and a second block stands beside the first', r.status === 200 && (await q(`SELECT 1 FROM cash_stop WHERE person_id = 1`)).length === 2, r);
await q(`UPDATE trip SET status = 'rider_canceled' WHERE driver_ext_id = 'uber-7'`);
check('blocked, and no cash of theirs is left on record: allow it again', await stateNow(H) === 'allow', (await list()).rows);

/* AED 1,500 of 40 days ago, blocked 38 days ago, nothing handed in since. */
const K = await driver(10, 'Test Driver Ten', 'ecosine'); await cash(K, 40, 1500); await ago(10, 38 * 1440);
d = (await list()).rows.find((x) => x.person_id === 10); check('a month later and nothing handed in: still blocked, still the same cash', d.state === 'waits' && d.held === 1500 && d.since === plus(today, -40), d);
await q(`INSERT INTO card_import (id, read_at, rows_read, rows_kept, day_from, day_to, status) VALUES (1, now(), 1, 1, $1, $2, 'ok')`, [plus(today, -60), today]); await q(`INSERT INTO card_payment (import_id, row_no, txn_day, fleet_id, terminal_id, amount, emirates_id) VALUES (1, 1, $1, 'ecosine', 'T1', 100, '784199000000001')`, [plus(today, -40)]); await q(`INSERT INTO card_id_link (emirates_id, person_id, decided_by) VALUES ('784199000000001', 10, 'test')`);
check('and what a rider paid them by card is off it, old as it is', (await list()).rows.find((x) => x.person_id === 10).held === 1400, (await list()).rows.find((x) => x.person_id === 10));
await handIn(K, 0, 600); check('part of it came in: allow it again', await stateNow(K) === 'allow' && (await list()).rows.find((x) => x.person_id === 10).held === 800, (await list()).rows.find((x) => x.person_id === 10));
const L = await driver(11, 'Test Driver Eleven', 'ecosine'); await cash(L, 40, 1500); await ago(11, 38 * 1440); await q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, note) VALUES (11, 'Test Driver Eleven', 'manual', 'cash_opening', 1, 'cash', 200, 'none', $1, 'ahsan', 'made up')`, [plus(today, -2)]); await cash(L, 1, 50);
d = (await list()).rows.find((x) => x.person_id === 11); check('counted since: from the count on', d.state === 'allow' && d.held === 250, d);

console.log('\n7. by mistake, and the table keeps what was written');
const [mine] = await q(`SELECT id::int AS id FROM cash_stop WHERE person_id = 1 AND allowed_at IS NULL`);
r = await post('/api/cash-stop/undo', { id: mine.id, why: '' }); check('taking it back asks why', r.status === 400, r);
r = await post('/api/cash-stop/undo', { id: mine.id, why: 'wrong driver' }); check('taken back: the driver is to be blocked again', r.status === 200 && await stateNow(A) === 'block' && (await list()).lately.some((x) => x.undone_why === 'wrong driver'), r);
r = await post('/api/cash-stop/undo', { id: mine.id, why: 'again' }); check('not twice', r.status === 409, r);
const refused = async (sql) => { try { await q(sql); return false; } catch (e) { return /cash block|cash_stop_open_one/.test(e.message); } };
check('nobody deletes, edits or reopens a block', await refused(`DELETE FROM cash_stop`) && await refused(`UPDATE cash_stop SET held_aed = 1 WHERE person_id = 8`) && await refused(`UPDATE cash_stop SET allowed_at = NULL, allowed_by = NULL WHERE person_id = 2`));
check('a driver has one open block', await refused(`INSERT INTO cash_stop (person_id, limit_aed, held_aed, blocked_by) VALUES (8, 1000, 1, 'x')`));

console.log('\n8. whose portal, whose cash, and who is still here');
const at = async (id, qs = '') => (await list(qs)).rows.find((x) => x.person_id === id); const book = (id, type, amount, day, via = 'cash') => q(`INSERT INTO driver_ledger (person_id, person_name, resolved_from, type_code, direction, book, amount, settles_via, effective_on, entered_by, note) VALUES ($1, 'Test', 'manual', $2, $3, $4, $5, $6, $7, 'ahsan', 'made up')`, [id, type, Math.sign(amount), type === 'cash_advance' ? 'advance' : 'cash', amount, via, plus(today, -day)]);
const M = await driver(12, 'Test Driver Twelve', 'ecosine'); await cash(M, 20, 100); for (const k of [6, 5, 4]) await cash({ ...M, fleet: 'egari' }, k, 400);
d = await at(12); check('moved to the other fleet: the fleet of the latest Uber cash, and where else', d.fleet_id === 'egari' && d.other?.fleet_id === 'ecosine' && d.other.last === plus(today, -20) && (await heldNow(q, today)).get(12).fleet_id === 'egari', d);
const N = await driver(13, 'Test Driver Thirteen', 'egari', ['uber', 'hotel']); await cash({ ...N, fleet: 'ecosine' }, 9, 700, 'hotel'); await cash(N, 3, 600);
d = await at(13); check('hotel cash in one fleet, Uber in the other: Uber’s', d.fleet_id === 'egari' && d.other === null, d);
const O = await driver(14, 'Test Driver Fourteen', 'ecosine'); await book(14, 'cash_advance', 1500, 5); await cash(O, 3, 20); check('an advance is not a cash trip: 1,500 of it and one fare of 20', !(await at(14)), await at(14));
await cash(O, 2, 1100); d = await at(14); check('the fares alone decide, and since when', d.held === 1120 && d.since === plus(today, -2), d);
await driver(15, 'Test Driver Fifteen', 'ecosine'); await cash({ id: 15, name: 'x', fleet: 'ecosine' }, 9, 10); await book(15, 'cash_opening', 1500, 8, 'none');
d = await at(15); check('above it by the count: since the day of the count', d.held === 1500 && d.since === plus(today, -8), d);
await cash(G, 1, 200); d = await at(6); check('left, and still takes cash on Uber: asked about like anybody', d?.state === 'block' && (await list()).left_over === 0, d);
await driver(16, 'Test Driver Sixteen', 'ecosine'); await cash({ id: 16, name: 'x', fleet: 'ecosine' }, 9, 1300); await ago(16, 9000); check('blocked: waits', (await at(16)).state === 'waits');
await q(`INSERT INTO driver_category_change (person_id, category, subcategory, effective_from, last_working_day, cancelled_on, cancel_reason, set_by) VALUES (16, 'cancelled', NULL, $1, $1, $1, 'resigned', 'ahsan')`, [plus(today, -4)]);
check('blocked and gone: not on a list, only counted', !(await at(16)) && (await list()).left_over === 1); await handIn({ id: 16, name: 'x' }, 0, 1300); check('…and nobody is asked to allow cash for them', !(await at(16)) && (await list()).left_over === 0);
check('every cash trip is on somebody: nothing said', (await list()).unlinked === false); await cash({ id: 999, name: 'Nobody', fleet: 'egari' }, 2, 5000); d = await list(); check('cash on an account of nobody is said, not how much', d.unlinked === true && !JSON.stringify(d).includes('5000'));
let one1 = await fetch(`${base}/api/cash-stop?fleet=egari`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, what: 'blocked', person_ids: [12] }) }); check('for Egari: the driver who drives there now is taken', one1.status === 200 && (await q(`SELECT fleet_id FROM cash_stop WHERE person_id = 12`))[0].fleet_id === 'egari', one1.status);
await driver(17, 'Test Driver Seventeen', 'ecosine'); one1 = await fetch(`${base}/api/cash-stop?fleet=egari`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, what: 'blocked', person_ids: [17] }) }); check('…and one with no cash, of a fleet nobody can tell, is not', one1.status === 400, one1.status);
r = await say('allowed', [12]); check('allowed before the cash came in: said, and on the list to block again', r.status === 200 && /still above the limit is on the list to block/.test(r.body.sentence) && (await at(12)).state === 'block', r);
let asked = 0; const q1 = (sql, v) => { if (/FROM trip_cash c\s+LEFT JOIN driver_platform_id/.test(sql) && !/ANY\(\$3/.test(sql)) asked += 1; return q(sql, v); }; await collectTodo(q1); check('the To do list reads the cash of the company once', asked === 1, asked);

console.log('\n9. two records of one driver become one');
await driver(9, 'Test Driver Eight again', 'ecosine'); await ago(9, 100); await followPayFold(q, 9, [8]); /* 8 was blocked first, 300 minutes ago */
const after = await q(`SELECT person_id::int AS p, undone_why AS w, extract(epoch FROM now() - blocked_at)::int AS ago FROM cash_stop WHERE person_id IN (8, 9) ORDER BY id`);
check('both blocks follow, and the first one set stays open', after.length === 2 && after.every((x) => x.p === 9) && after.filter((x) => !x.w).length === 1 && after.sort((a, b) => b.ago - a.ago)[0].w == null, after);

console.log('\n10. who sees what');
const entry = lookupEntry('GET', '/api/cash-stop'); d = await list(); d.rows[0].last_hand_in = { on: today, amount: 5 };
const as = (role) => shapeBody(structuredClone(d), entry, ROLE[role].levels).body;
check('Operations and Dispatch: the driver, the list and since when, and no amount', ['OPS', 'DSP'].every((c) => { const x = as(c).rows[0]; return x.name && x.state && x.held == null && x.last_hand_in == null; }) && as('OPS').rows.every((x) => x.stop == null || x.stop.held == null), as('OPS').rows[0]);
await q(`INSERT INTO card_payment (import_id, row_no, txn_day, fleet_id, terminal_id, amount, emirates_id) VALUES (1, 2, $1, 'ecosine', 'T1', 7654.32, '784199000000002')`, [plus(today, -3)]); const why = await list(); const seenBy = (c) => JSON.stringify(shapeBody(structuredClone(why), entry, ROLE[c].levels).body); check('no sum of the company either, in the reasons why it is at most', /7,654\.32/.test(JSON.stringify(why)) && !/7,654\.32/.test(seenBy('OPS')) && /7,654\.32/.test(seenBy('FIN')) && !/AED [\d,]+\.\d\d/.test(seenBy('OPS')), seenBy('OPS').slice(0, 400));
check('the cash desk and Finance see the amount', ['CLK', 'FIN'].every((c) => as(c).rows[0].held === d.rows[0].held));
const one = shapeBody(structuredClone(d), entry, ROLE.OPS.levels, { fleets: ['egari'] }).body; check('a reader of one fleet has that fleet’s drivers only', one.rows.every((x) => x.fleet_id === 'egari') && one.lately.every((x) => x.fleet_id === 'egari') && d.rows.some((x) => x.fleet_id === 'ecosine'), one.rows.map((x) => x.fleet_id));
const w = lookupEntry('POST', '/api/cash-stop'); const may = (c) => [w.cap, ...w.capAny].some((x) => ROLE[c].caps.includes(x)) && ['M', 'F'].includes(ROLE[c].levels[w.subject]); check('Operations and Dispatch may write, the cash desk and the technician may not', may('OPS') && may('DSP') && !may('CLK') && !may('TEC'), ['OPS', 'DSP', 'CLK', 'TEC'].map(may));
const f1 = await fetch(`${base}/api/cash-stop?fleet=egari`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, what: 'blocked', person_ids: [1] }) }); check('for one fleet, a driver of the other is refused', f1.status === 400, f1.status);

console.log('\n11. nothing goes to Uber');
const code = ['../api/cash_stop.js', '../api/cash_stop_routes.js', '../api/public/cashstop.js'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
check('no file of it opens an address outside', !/https?:\/\/|fetch\(|cash-block-action/.test(code), code.match(/https?:\/\/\S+|fetch\(|cash-block-action/)?.[0]);

server.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

/* ── REVERSIONS, each run against a copy of the tree on 2026-12-29 ─────────────
   Each of these was taken out on its own, and the check named here failed:
    1. limitOf read with parseInt ("1,000" is 1)          → section 1
    2. `held >= limit` for `held > limit`                  → one driver, one list
    3. no test for cash on Uber                            → no cash on Uber at all
    4. a driver who left kept on the list                  → counted, not asked about
    5. heldSince not used for a blocked driver             → a month later, still the same cash
    6. no half hour after the block                        → may have been booked before it
    7. cash on any platform taken for Uber's               → no sign of it
    8. a look in Uber not counted from                     → waits for the cash again
    9. a block with no cash left dropped                   → allow it again
   10. every fleet's drivers in one fleet's line           → one fleet has its own
   11. the other fleet's driver taken by POST              → is refused
   12. somebody else's block not looked at                 → who did it first is said
   13. "under the limit by now" not said                   → both are said
   14. a finished block may be edited (the trigger)        → nobody deletes, edits or reopens
   15. `rows[].held` out of class CASH                     → no amount for Operations
   and after the review of the same day:
   16. the fleet of the oldest day, on any platform        → whose portal (moved to the other fleet)
   17. a cash advance counted as a fare, in the figure, in the test of the limit and
       in "since"                                          → an advance is not a cash trip
   18. "since" without the opening count                   → since the day of the count
   19. a driver who left and still drives on Uber dropped  → asked about like anybody
   20. cash on an account of nobody not said               → is said, not how much
   21. a driver of no known fleet taken for one fleet      → is not
   22. the company's cash read twice for the To do list    → once
   23. the surviving record's block kept, not the first    → the first one set stays open
   24. the reasons why it is "at most", with the company's
       sum, outside class CASH                             → no sum of the company either */
