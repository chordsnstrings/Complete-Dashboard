/* TESLA CONTROL: what may reach a car, and what is said afterwards
   (src/tesla_control.js, api/tesla_control_routes.js, bin/tesla-token.mjs).
   ═════════════════════════════════════════════════════════════════════════
   A made-up Tesla and made-up cars; no request leaves this machine.
     1. only what is on the list can be sent, and only to a car;
     2. a command: checked awake, sent once, its answer in words;
     3. asleep: not woken unless asked; woken, waited for, given up on;
     4. what opens or starts a car is sent only after a read says it is parked;
     5. no answer is "nobody knows", and is never sent again;
     6. the month's limit, the switch, and what is counted;
     7. the addresses: who, which cars, one command at a time, no VIN;
     8. the second key;
     9. what the safety review of 29 December 2026 found, one check for each.
   REVERSIONS (each run, each caught): the parked rule, the switch read before
   each request, the limit, "one open command a car", the sign-in rule,
   "unknown" on silence, and the right read from the token. */
import express from 'express';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import * as C from '../src/tesla_control.js';
import { ACTIONS, ACTION, CAP_OF, GROUPS, PRICE, argsOf, actionWords, mostUsd } from '../api/public/tesla_actions.js';
import { signedInActor } from '../api/access/actor.js';
import { teslaControlRoutes, whyNot } from '../api/tesla_control_routes.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = JSON.stringify;
const db = new PGlite(); await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
const V = (n) => `TESTCAR${String(n).padStart(10, '0')}`; const TOKEN = 'made-up-command-token';
const lines = []; const log = { info: (...a) => lines.push(j(a)), warn: (...a) => lines.push(j(a)), error: (...a) => lines.push(j(a)) };

/* ── a made-up Tesla, with a clock of its own ─────────────────────────── */
let clock = Date.parse('2026-12-29T06:00:00Z'); const T = { calls: [], cars: {}, say: {} };
const car = (o = {}) => ({ state: 'online', gear: null, speed: null, locked: true, trunk: 0, wakesAfter: 6000, ...o });
const answer = (status, body) => ({ status, text: async () => (typeof body === 'string' ? body : j(body)) });
async function fetchImpl(url, o) {
  const u = new URL(url); const [, vin, rest] = u.pathname.match(/^\/api\/1\/vehicles\/([A-Z0-9]{17})(.*)$/) || []; const c = T.cars[vin];
  const kind = rest === '' ? 'state' : rest === '/vehicle_data' ? 'read' : rest === '/wake_up' ? 'wake' : (rest || '').startsWith('/command/') ? rest.slice(9) : 'OTHER';
  T.calls.push({ kind, vin, method: o.method, redirect: o.redirect, auth: o.headers.authorization, host: u.host, body: o.body ? JSON.parse(o.body) : null, search: u.search });
  if (c?.wakeAt && clock >= c.wakeAt) { c.state = 'online'; c.wakeAt = null; }
  const s = T.say[kind]?.(c, T.calls.filter((x) => x.kind === kind).length); if (s instanceof Error) throw s; if (s) return answer(...s);
  if (!c) return answer(404, { error: 'not_found' });
  if (kind === 'state') return answer(200, { response: { vin, state: c.state } });
  if (kind === 'wake') { if (c.wakesAfter != null) c.wakeAt = clock + c.wakesAfter; return answer(200, { response: { state: c.state } }); }
  if (c.state !== 'online') return answer(408, { error: `vehicle unavailable: vehicle is offline or asleep ${vin}` });
  if (kind === 'read') return answer(200, { response: { vin, charge_state: { timestamp: clock, battery_level: 62, charging_state: c.charging || 'Disconnected', charge_limit_soc: 80, battery_range: 200 }, climate_state: { timestamp: clock, inside_temp: 38.4, is_climate_on: !!c.cool },
    drive_state: { timestamp: clock - (c.oldBy || 0), shift_state: c.gear, speed: c.speed, latitude: 25.2, longitude: 55.3, gps_as_of: Math.floor(clock / 1000) }, vehicle_state: { timestamp: clock, locked: c.locked, sentry_mode: false, is_user_present: 'seat' in c ? c.seat : false, odometer: 1000, df: 0, pf: 0, dr: 0, pr: 0, ft: 0, rt: c.trunk, fd_window: 0, fp_window: 0, rd_window: 0, rp_window: 0 } } });
  if (kind === 'door_unlock') c.locked = false; if (kind === 'door_lock') c.locked = true; if (kind === 'auto_conditioning_start') c.cool = true;
  return answer(200, { response: { result: true, reason: '' } });
}
const sleep = async (ms) => { clock += ms; };
const opts = { q, token: TOKEN, base: 'https://tesla.example.test', fetchImpl, sleep, now: () => clock, log };
await q('UPDATE tesla_control SET is_on = true, limit_usd = 3');
const row = async (vin, action, o = {}) => (await q(`INSERT INTO tesla_command (batch, vin, plate, action, args, may_wake, asked_by) VALUES ('b', $1, 'P1', $2, $3::jsonb, $4, 'Test Person') RETURNING *`, [vin, action, j(o.args || {}), o.wake || false]))[0];
const sendIt = async (vin, action, o = {}) => { T.calls.length = 0; const r = await row(vin, action, o); await C.runCommand(r, { ...opts, ...o.opts }); return (await q('SELECT * FROM tesla_command WHERE id = $1', [r.id]))[0]; };
const kinds = () => T.calls.map((c) => c.kind).join(' ');

console.log('\n1. only what is on the list');
{
  T.cars[V(1)] = car();
  const bad = async (...a) => { try { await C.askCar(...a); return false; } catch (e) { return /not something/.test(e.message); } };
  const o = { token: TOKEN, base: opts.base, fetchImpl };
  check('a command that is not on the list is refused before anything leaves', await bad('command', V(1), { ...o, name: 'erase_user_data' }) && await bad('command', V(1), { ...o, name: 'set_valet_mode' }) && await bad('command', V(1), { ...o, name: '../wake_up' }) && await bad('drivers', V(1), o) && !T.calls.length);
  check('…and so is anything that is not a VIN', await bad('state', '../../users/me', o) && await bad('state', `${V(1)}/command/door_unlock`, o) && !T.calls.length);
  check('every action on the page has a command or is a read or a wake, and no other command exists', ACTIONS.filter((a) => !['read', 'wake'].includes(a.code)).length === 20 && C.COMMANDS.length === 18 && !C.COMMANDS.some((c) => /erase|valet|pin|guest|homelink|boombox|media|speed_limit/.test(c)), C.COMMANDS.join());
  check('what lets somebody in or lets it drive needs the stronger right, is only sent parked, and is agreed to', ['unlock', 'windows_vent', 'boot', 'start'].every((c) => CAP_OF[c] === 'tesla.open' && ACTION[c].parked && ACTION[c].ask && !ACTION[c].many) && ACTIONS.filter((a) => a.cap === 'tesla.open').length === 4);
  check('every action is in a group that is drawn', ACTIONS.every((a) => GROUPS.some(([g]) => g === a.group)));
  check('there is one way out of the file', (readFileSync(new URL('../src/tesla_control.js', import.meta.url), 'utf8').match(/fetchImpl\(/g) || []).length === 1);
  check('what is filled in is checked', argsOf('temp', { c: 22 }).args.c === 22 && argsOf('temp', { c: '22' }).args.c === 22 && !!argsOf('temp', { c: 40 }).error && !!argsOf('temp', {}).error && !!argsOf('temp', { c: true }).error && !!argsOf('charge_limit', { percent: 101 }).error && !!argsOf('update', { in_hours: '99' }).error && !!argsOf('place', { text: ' a ' }).error && argsOf('place', { text: 'Dubai\nMall' }).args.text === 'Dubai Mall' && !argsOf('lock', { x: 1 }).args.x);
  check('and worded', actionWords('charge_limit', { percent: 80 }) === 'Set the charge limit: 80%' && actionWords('update', { in_hours: '0' }) === 'Install the software update: now' && actionWords('lock', {}) === 'Lock the doors');
}

console.log('\n2. one command');
{
  const r = await sendIt(V(1), 'lock');
  check('the state is asked, the command goes once, the car is read to see', kinds() === 'state door_lock read' && r.state === 'done' && r.said === 'Locked', `${kinds()} ${r.said}`);
  check('every request carries the key, follows no redirect and goes to one address', T.calls.every((c) => c.auth === `Bearer ${TOKEN}` && c.redirect === 'error' && c.host === 'tesla.example.test'));
  check('its cost is a command and a read', Number(r.cost_usd) === 0.003 && r.commands === 1 && r.reads === 1 && r.wakes === 0 && Math.abs(mostUsd('lock') - 0.003) < 1e-9, r.cost_usd);
  check('what the car said is kept with it, and the reading joins the others', r.seen.locked === true && r.seen.lat === 25.2 && r.seen.inside_c === 38.4 && (await q('SELECT count(*)::int AS n FROM tesla_reading WHERE vin = $1', [V(1)]))[0].n === 1);
  check('no command but the ones that name a place carries anything a person typed', (await sendIt(V(1), 'charge_limit', { args: { percent: 75 } }), j(T.calls.find((c) => c.kind === 'set_charge_limit').body) === '{"percent":75}'));
  await sendIt(V(1), 'temp', { args: { c: 21 } }); check('the temperature is sent in Celsius for both sides', j(T.calls.find((c) => c.kind === 'set_temps').body) === '{"driver_temp":21,"passenger_temp":21}');
  await sendIt(V(1), 'update', { args: { in_hours: '2' } }); check('an update in two hours is 7200 seconds from now', T.calls.find((c) => c.kind === 'schedule_software_update').body.offset_sec === 7200 && kinds().startsWith('state read'));
  T.say.door_lock = () => [200, { response: { result: true, reason: '' } }]; T.cars[V(1)].locked = false; const s = await sendIt(V(1), 'lock');
  check('Tesla says yes and the car does not show it: said so', s.state === 'done' && /did not show it yet/.test(s.said), s.said); T.say = {};
  const say = (status, body) => C.verdictOf('charge_start', status, body); const no = (reason) => say(200, { response: { result: false, reason } });
  check('a car that is already so is a yes; a car that cannot is a no with its reason', no('is_charging').state === 'done' && no('disconnected').said === 'No cable is in the car.' && no('disconnected').state === 'not_done' && no('something_new').tesla_said === 'something_new' && no('something_new').said === 'The car did not do it.');
  check('…and driving without a key turned off is not called "not parked"', /not turned on/.test(no('remote_start_drive not allowed').said));
  check('Tesla’s refusals are told apart', /signed/.test(say(403, { error: 'Tesla Vehicle Command Protocol required' }).said) && say(403, { error: 'Tesla Vehicle Command Protocol required' }).signed && !say(403, { error: 'Unauthorized missing scopes' }).signed && /key/.test(say(401, null).said) && /allowance/.test(say(402, null).said) && /too often/.test(say(429, null).said));
  check('a VIN in Tesla’s own words is taken out', !j(say(408, { error: `vehicle ${V(1)} offline` })).includes(V(1)));
}

console.log('\n3. a car that is asleep');
{
  T.cars[V(2)] = car({ state: 'asleep' });
  const r = await sendIt(V(2), 'lock'); check('is left asleep, and nothing is sent or paid', r.state === 'not_done' && /asleep/.test(r.said) && kinds() === 'state' && Number(r.cost_usd) === 0, r.said);
  const w = await sendIt(V(2), 'lock', { wake: true }); check('is woken when asked, waited for, and then sent', w.state === 'done' && w.wakes === 1 && T.calls.filter((c) => c.kind === 'wake').length === 1 && T.calls.filter((c) => c.kind === 'door_lock').length === 1, kinds());
  T.cars[V(3)] = car({ state: 'offline', wakesAfter: null }); const t0 = clock; const n = await sendIt(V(3), 'horn', { wake: true });
  check('that never wakes is given up on after 45 seconds, with nothing sent', n.state === 'not_done' && /did not wake in 45 seconds/.test(n.said) && clock - t0 <= 50_000 && !kinds().includes('honk') && n.wakes === 1, n.said);
  T.cars[V(3)].state = 'asleep'; T.cars[V(3)].wakesAfter = 3000; const k = await sendIt(V(3), 'wake'); check('"Wake the car" wakes it and sends no command', k.state === 'done' && k.commands === 0 && k.wakes === 1);
}

console.log('\n4. parked means parked now');
{
  T.cars[V(4)] = car({ gear: 'D', speed: 40 });
  for (const a of ['unlock', 'boot', 'windows_vent', 'start']) { const r = await sendIt(V(4), a); check(`${a}: a moving car is read and nothing is sent`, r.state === 'not_done' && /being driven \(64 km\/h\)/.test(r.said) && kinds() === 'state read' && r.commands === 0, `${kinds()} ${r.said}`); }
  T.cars[V(4)] = car({ gear: 'N' }); check('neutral is not parked', (await sendIt(V(4), 'unlock')).commands === 0);
  T.cars[V(4)] = car({ gear: 'P', speed: 3 }); check('rolling in Park is not parked', (await sendIt(V(4), 'unlock')).commands === 0);
  T.cars[V(4)] = car(); T.say.read = () => [500, 'no']; const f = await sendIt(V(4), 'unlock'); check('no read, no command', f.commands === 0 && f.state === 'not_done' && /not known to be parked/.test(f.said), f.said);
  T.say.read = () => [200, { response: { vehicle_state: { locked: true } } }]; check('a read that does not say the gear is no read', (await sendIt(V(4), 'unlock')).commands === 0); T.say = {};
  const ok = await sendIt(V(4), 'unlock'); check('parked: read, sent, read again', ok.state === 'done' && ok.said === 'Unlocked' && kinds() === 'state read door_unlock read', kinds());
  T.cars[V(4)].trunk = 16; const b = await sendIt(V(4), 'boot'); check('an open boot is left alone, because the same command shuts it', b.commands === 0 && /already open/.test(b.said), b.said);
}

console.log('\n5. no answer');
{
  T.cars[V(5)] = car(); T.say.door_unlock = () => new Error('socket hang up'); const r = await sendIt(V(5), 'unlock');
  check('nobody knows whether it happened, and it is not sent again', r.state === 'unknown' && /nobody knows/.test(r.said) && T.calls.filter((c) => c.kind === 'door_unlock').length === 1 && Number(r.cost_usd) === 0.003, `${r.state} ${r.cost_usd}`);
  T.say.door_unlock = () => [503, 'no']; const s = await sendIt(V(5), 'unlock'); check('the same for a fault at Tesla, which is not billed', s.state === 'unknown' && Number(s.cost_usd) === 0.002, s.cost_usd); T.say = {};
  const a = await row(V(5), 'lock'); await q(`UPDATE tesla_command SET asked_at = now() - interval '5 minutes', sent_at = now() - interval '5 minutes', state = 'sending' WHERE id = $1`, [a.id]);
  const b = await row(V(1), 'lock'); await q(`UPDATE tesla_command SET asked_at = now() - interval '5 minutes' WHERE id = $1`, [b.id]); await C.closeLost(q);
  const st = async (id) => (await q('SELECT state FROM tesla_command WHERE id = $1', [id]))[0].state;
  check('a restart in the middle: unknown if it had left, not done if it had not', await st(a.id) === 'unknown' && await st(b.id) === 'not_done');
  await q(`UPDATE tesla_command SET asked_at = now() - interval '31 days' WHERE seen IS NOT NULL AND id = (SELECT max(id) FROM tesla_command WHERE seen IS NOT NULL)`); await C.closeLost(q);
  check('where a car was is forgotten after 30 days, and what was sent is not', (await q(`SELECT count(*)::int AS n FROM tesla_command WHERE asked_at < now() - interval '30 days' AND seen IS NULL`))[0].n === 1);
}

console.log('\n6. the limit and the switch');
{
  const [{ usd }] = await q(C.spentSql); await q('UPDATE tesla_control SET limit_usd = $1', [Math.ceil(usd * 100) / 100]); let last;
  for (let i = 0; i < 12; i++) { last = await sendIt(V(1), 'flash'); if (last.state === 'not_done') break; }
  const [now] = await q(C.spentSql); const [{ limit_usd: lim }] = await q('SELECT limit_usd FROM tesla_control');
  check('at the month’s limit nothing more is sent, and it is said', last.state === 'not_done' && /limit for Tesla is reached/.test(last.said) && !kinds().includes('flash') && now.usd <= Number(lim) + 1e-9, `${last.said} ${now.usd} of ${lim}`);
  await q('UPDATE tesla_control SET limit_usd = 3, is_on = false'); const off = await sendIt(V(1), 'lock'); check('turned off: what is waiting is not sent', off.state === 'not_done' && /turned off/.test(off.said) && kinds() === 'state', off.said);
  await q('UPDATE tesla_control SET is_on = true'); T.cars[V(2)].state = 'asleep'; T.say.state = (c, n) => { if (n === 3) db.query('UPDATE tesla_control SET is_on = false'); return null; };
  const mid = await sendIt(V(2), 'lock', { wake: true }); check('…and so is what was already on its way, up to the last request', mid.commands === 0 && /turned off/.test(mid.said), mid.said); T.say = {}; await q('UPDATE tesla_control SET is_on = true');
  check('what Tesla does not bill is not counted', !C.billed(429) && !C.billed(401) && !C.billed(500) && C.billed(408) && C.billed(200) && C.billed(0));
  check('no VIN, key or place in a log line', !lines.some((l) => /TESTCAR|made-up|25\.2|55\.3/.test(l)) && lines.length > 10);
}

console.log('\n7. the addresses');
await q(`INSERT INTO tesla_vehicle (vin, state, listed) SELECT 'TESTCAR' || lpad(g::text, 10, '0'), 'online', true FROM generate_series(1, 9) g ON CONFLICT DO NOTHING`);
for (let n = 1; n <= 8; n++) {
  await q(`INSERT INTO vehicle (plate, vin, fleet_id) VALUES ($1, $2, $3)`, [`T1000${n}`, V(n), n === 7 ? 'egari' : 'ecosine']);
  await q(`INSERT INTO tesla_car_access (vin, key_on_car, signed_only, checked_at) VALUES ($1, $2, $3, now())`, [V(n), n !== 6, n === 8]);
}
const app = express(); app.use(express.json()); let me = null; const told = []; const ran = [];
app.use((r, res, next) => { if (me) r.fm = { kind: 'user', user: { id: 1, name: me, email: 'test@example.com' } }; res.on('finish', () => { if (res.locals.audit) told.push(res.locals.audit); }); next(); });
let hold = false; let keyNow = { token: TOKEN, why: null };
teslaControlRoutes(app, { q, wrap: (f) => (a, b) => f(a, b).catch((e) => { console.log(e); b.status(500).json({ error: String(e) }); }), key: () => keyNow, run: async (rows, o) => { ran.push(rows); if (!hold) await C.runBatch(rows, o); }, runOpts: { base: opts.base, fetchImpl, sleep, now: () => clock, log } });
const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => { srv.once('listening', r); }); const at = `http://127.0.0.1:${srv.address().port}`;
const go = async (path, body) => { const r = await fetch(at + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: j(body) } : {}); return { s: r.status, b: await r.json() }; };
const ended = async (batch) => { for (let i = 0; i < 200; i++) { const { b } = await go(`/api/tesla/commands?batch=${batch}`); if (b.commands.every((c) => c.ended_at)) return b.commands; await new Promise((r) => { setTimeout(r, 10); }); } return []; };
{
  const n0 = (await q('SELECT count(*)::int AS n FROM tesla_command'))[0].n; T.calls.length = 0;
  let r = await go('/api/tesla/commands', { action: 'lock', plates: ['T10001'] }); check('nobody signed in: nothing is sent, whatever the sign-in mode', r.s === 403 && r.b.needs_sign_in && !ran.length, j(r));
  r = await go('/api/tesla/control', { on: false }); check('…and nothing is switched', r.s === 403 && r.b.needs_sign_in);
  me = 'Test Person';
  const bad = async (body) => (await go('/api/tesla/commands', body)).s;
  check('refused: no such action, no car, a car we do not know, one-car actions for two, a bad number', await bad({ action: 'erase', plates: ['T10001'] }) === 400 && await bad({ action: 'constructor', plates: ['T10001'] }) === 400 && await bad({ action: 'lock', plates: [] }) === 400 && await bad({ action: 'lock', plates: ['X99999'] }) === 404
    && await bad({ action: 'horn', plates: ['T10001', 'T10002'], agreed: true }) === 400 && await bad({ action: 'temp', plates: ['T10001'], args: { c: 99 } }) === 400);
  r = await go('/api/tesla/commands', { action: 'unlock', plates: ['T10001'] }); check('what needs a yes is refused without one, with the sentence', r.s === 409 && r.b.needs_yes && r.b.detail === ACTION.unlock.ask);
  r = await go('/api/tesla/commands', { action: 'lock', plates: ['T10006'] }); check('a car without our key: the reason', r.s === 409 && /key is not on this car/.test(r.b.detail), r.b.detail);
  r = await go('/api/tesla/commands', { action: 'lock', plates: ['T10008'] }); check('a car that takes only signed commands: the reason', r.s === 409 && /signed commands/.test(r.b.detail));
  r = await go('/api/tesla/commands?fleet=egari', { action: 'lock', plates: ['T10001'] }); check('a car of another fleet is not one you can choose', r.s === 404);
  keyNow = { token: null, why: 'No key for commands is saved yet.' }; r = await go('/api/tesla/commands', { action: 'lock', plates: ['T10001'] }); check('no key: said', r.s === 409 && /No key/.test(r.b.detail)); keyNow = { token: TOKEN, why: null };
  await q('UPDATE tesla_control SET is_on = false'); r = await go('/api/tesla/commands', { action: 'lock', plates: ['T10001'] }); check('off: said', r.s === 409 && /turned off/.test(r.b.detail)); 
  check('not one of these wrote a row or asked Tesla anything', (await q('SELECT count(*)::int AS n FROM tesla_command'))[0].n === n0 && !T.calls.length && !ran.length);

  r = await go('/api/tesla/control', { on: true, limit_usd: 5 }); check('turned on with a limit, and written down', r.s === 200 && r.b.on === true && r.b.limit_usd === 5 && told.at(-1).action === 'tesla.control_on' && told.at(-1).before.on === false);
  check('a limit that is not one is refused, and off never carries a limit', (await go('/api/tesla/control', { on: true, limit_usd: 1000 })).s === 400 && (await go('/api/tesla/control', { on: true, limit_usd: '' })).s === 400 && (await go('/api/tesla/control', { on: false, limit_usd: 50 })).s === 400 && (await go('/api/tesla/control', {})).s === 400);

  r = await go('/api/tesla/commands', { action: 'lock', plates: ['t 10001', 'T10001', 'T10006'] }); const done = await ended(r.b.batch);
  check('sent: the answer comes at once, and the row ends by itself', r.s === 202 && r.b.commands.length === 1 && r.b.commands[0].state === 'waiting' && done[0].state === 'done' && done[0].by === signedInActor({ fm: { kind: 'user', user: { id: 1, name: me, email: 'test@example.com' } } }), j(r.b));
  check('the car that could not be sent to is named with its reason', r.b.left_out.length === 1 && r.b.left_out[0].plate === 'T10006');
  check('the audit log has the car and the action', told.at(-1).action === 'tesla.command' && told.at(-1).about.name === 'T10001' && told.at(-1).after.sent === 'Lock the doors');
  hold = true; const one = await go('/api/tesla/commands', { action: 'flash', plates: ['T10005'] }); const two = await go('/api/tesla/commands', { action: 'horn', plates: ['T10005'], agreed: true });
  check('one command at a time for one car', one.s === 202 && two.s === 409 && /still being sent/.test(two.b.detail), j(two)); hold = false;
  await q(`UPDATE tesla_command SET ended_at = now(), state = 'not_done' WHERE ended_at IS NULL`);
  for (const n of [1, 2, 3, 4, 5, 7]) T.cars[V(n)] = car({ state: n === 2 ? 'asleep' : 'online' });
  r = await go('/api/tesla/commands', { action: 'sentry_off', plates: [1, 2, 3, 4, 5, 7].map((n) => `T1000${n}`) }); const many = await ended(r.b.batch);
  check('several cars: each has its own end; the sleeping one is left asleep', many.length === 6 && many.filter((c) => c.state === 'done').length === 5 && many.find((c) => c.plate === 'T10002').state === 'not_done', j(many.map((c) => [c.plate, c.said])));
  const c = await go('/api/tesla/control'); const l = await go('/api/tesla/commands');
  check('the page is told what can be controlled and why not', c.b.totals.cars === 9 && c.b.totals.can === 6 && c.b.cars.find((x) => x.plate === 'T10006').code === 'no_key' && c.b.cars.find((x) => x.plate === 'T10008').code === 'signed' && c.b.cars.find((x) => !x.plate).code === 'no_plate', j(c.b.totals));
  check('…with the place each car was last read at', c.b.cars.find((x) => x.plate === 'T10001').last?.lat === 25.2 && c.b.cars.find((x) => x.plate === 'T10007').last === null);
  check('and what has been spent this month', c.b.spent.usd > 0 && c.b.spent.commands > 0 && c.b.limit_usd === 5);
  check('no VIN and no key in any answer', !/TESTCAR|made-up/.test(j(c.b) + j(l.b) + j(r.b)));
  check('one fleet sees its own cars and commands', (await go('/api/tesla/control?fleet=egari')).b.totals.cars === 1 && (await go('/api/tesla/commands?fleet=egari')).b.commands.every((x) => x.fleet_id === 'egari') && (await go('/api/tesla/commands?plate=t10001')).b.commands.every((x) => x.plate === 'T10001'));
  r = await go('/api/tesla/control', { on: false }); check('turned off again', r.b.on === false && r.b.limit_usd === 5);
}

console.log('\n8. the rights, held together');
{
  const m = JSON.parse(readFileSync(new URL('../api/access/manifest.json', import.meta.url), 'utf8')); const e = (p) => m.find((x) => x.method === 'POST' && x.path === p);
  check('the access list asks for the same right as the page, for every action, and for the stronger one when it does not know', j(e('/api/tesla/commands').capBy.map) === j(CAP_OF) && e('/api/tesla/commands').capBy.default === 'tesla.open' && e('/api/tesla/commands').capBy.field === 'action', j(e('/api/tesla/commands').capBy));
  const mw = readFileSync(new URL('../api/access/middleware.js', import.meta.url), 'utf8');
  check('opening a car and turning control on ask the person to confirm it is them', /STEPUP_CAPS = new Set\(\[[^\]]*'tesla\.open', 'tesla\.switch'/.test(mw) && e('/api/tesla/control').capBy.map.true === 'tesla.switch' && e('/api/tesla/control').capBy.map.false === 'tesla.control');
  check('the prices are Tesla’s', PRICE.command === 0.001 && PRICE.read === 0.002 && PRICE.wake === 0.02);
  check('why a car cannot, in order', whyNot({}).code === 'no_plate' && whyNot({ plate: 'A' }).code === 'not_checked' && whyNot({ plate: 'A', checked_at: 1, key_on_car: true }) === null);
  const jwt = (scp) => `x.${Buffer.from(j({ scp })).toString('base64url')}.y`;
  check('the rights are read from the token itself', C.rightsOf(jwt(['openid', 'vehicle_cmds'])).includes('vehicle_cmds') && !C.rightsOf(jwt(['openid'])).length === false && C.rightsOf('rubbish').length === 0);
}

console.log('\n9. the review');
{
  me = 'Test Person'; await q('UPDATE tesla_control SET is_on = true, limit_usd = 5'); await q(`UPDATE tesla_command SET ended_at = now(), state = 'not_done' WHERE ended_at IS NULL`);
  /* 1 */
  const odd = await go('/api/tesla/control?fleet=noor-cars'); const oddSend = await go('/api/tesla/commands?fleet=noor-cars', { action: 'lock', plates: ['T10001'] });
  check('a fleet we do not have, or one with a hyphen, is never read as every fleet', odd.b.totals.cars === 0 && oddSend.s === 404 && (await go('/api/tesla/commands?fleet=noor-cars')).b.commands.length === 0 && (await go('/api/tesla/control?fleet=a&fleet=b')).b.totals.cars === 0, j(odd.b.totals));
  /* 2 */
  for (const a of ['windows_close', 'cool_off', 'update']) {
    T.cars[V(1)] = car({ seat: true }); const r = await sendIt(V(1), a, { args: { in_hours: '0' } }); T.cars[V(1)] = car({ seat: null }); const n = await sendIt(V(1), a, { args: { in_hours: '0' } }); T.cars[V(1)] = car({ gear: 'D', speed: 60 }); const m = await sendIt(V(1), a, { args: { in_hours: '0' } });
    check(`${a}: not with somebody in the car, not when the car does not say, not while it is driven`, /Somebody is in the car/.test(r.said) && /did not say whether somebody/.test(n.said) && /being driven/.test(m.said) && [r, n, m].every((x) => x.commands === 0) && !!ACTION[a].ask, `${r.said} ${n.said} ${m.said}`);
  }
  T.cars[V(1)] = car({ seat: true }); check('letting somebody out who is in it stays possible', (await sendIt(V(1), 'unlock')).state === 'done');
  /* 3 */
  const v = (a, status, body) => C.verdictOf(a, status, body);
  check('an answer that cannot be read is "nobody knows", for a yes and for a wait that ran out', v('unlock', 200, null).state === 'unknown' && v('unlock', 200, {}).state === 'unknown' && v('unlock', 202, { response: 'ok' }).state === 'unknown' && v('unlock', 408, { error: 'request timed out' }).state === 'unknown' && v('unlock', 408, null).state === 'unknown');
  check('…and Tesla’s own word that the car is offline is still "not done"', v('unlock', 408, { error: 'vehicle unavailable: vehicle is offline or asleep' }).state === 'not_done');
  /* 4 */
  const no = (a, reason) => v(a, 200, { response: { result: false, reason } });
  check('a reason is a yes only for the command it answers', no('unlock', 'could not perform the requested action').state === 'not_done' && no('charge_stop', 'is_charging').state === 'not_done' && no('charge_start', 'not_charging').state === 'not_done' && no('charge_start', 'is_charging').state === 'done' && no('charge_stop', 'not_charging').state === 'done' && no('charge_limit', 'already_set').state === 'done'
    && no('windows_vent', 'already closed').state === 'not_done' && no('unlock', 'complete').said === 'The car did not do it.', j([no('unlock', 'could not perform the requested action'), no('charge_stop', 'is_charging')]));
  /* 5: one update of one row. The race itself needs several connections: on PostgreSQL 16, nine cars at once and 20 tries, the old sum went over in 16 of them and this in none. */
  await q(`UPDATE tesla_control SET limit_usd = 0.02, spent_usd = 0, spent_month = date_trunc('month', now() AT TIME ZONE 'UTC')::date`); for (const n of [1, 2, 3, 4, 5]) T.cars[V(n)] = car({ state: 'asleep' });
  const five = await Promise.all([1, 2, 3, 4, 5].map((n) => row(V(n), 'wake'))); await Promise.all(five.map((r) => C.runCommand(r, opts))); const [lim] = await q('SELECT spent_usd::float8 AS usd, limit_usd::float8 AS lim FROM tesla_control');
  check('room for one wake-up and five cars at once: one is woken', T.calls.filter((x) => x.kind === 'wake').length >= 1 && lim.usd === 0.02 && (await q('SELECT coalesce(sum(wakes),0)::int AS n FROM tesla_command WHERE id = ANY($1::bigint[])', [five.map((r) => r.id)]))[0].n === 1, j(lim));
  await q(`UPDATE tesla_control SET spent_month = '2026-01-01', spent_usd = 99, spent_wakes = 7`); const [fresh] = await q(C.spentSql); check('a new month starts at nothing', fresh.usd === 0 && fresh.wakes === 0);
  await q('UPDATE tesla_control SET limit_usd = 5'); T.cars[V(1)] = car(); await sendIt(V(1), 'flash'); const [one] = await q(C.spentSql); check('…and counts from there', Math.abs(one.usd - 0.001) < 1e-9 && one.commands === 1 && one.wakes === 0, j(one));
  /* 6 */
  T.cars[V(1)] = car({ oldBy: 3 * 3600_000 }); const old = await sendIt(V(1), 'start'); check('a car whose own answer is three hours old is not known to be parked now', old.commands === 0 && /too old/.test(old.said), old.said);
  T.cars[V(1)] = car(); const [b0] = await q(C.spentSql); const slow = await sendIt(V(1), 'start', { opts: { q: async (t, p) => { if (/tesla_control SET spent_usd/.test(t) && /sent_at = now/.test(t)) clock += 110_000; return q(t, p); } } }); const [b1] = await q(C.spentSql);
  check('…nor one that was read, and then waited two minutes for our own database', !kinds().includes('remote_start') && slow.state === 'not_done' && /took too long here/.test(slow.said) && Number(slow.cost_usd) === 0.002 && Math.abs(b1.usd - b0.usd - 0.002) < 1e-9, `${kinds()} ${slow.said} ${slow.cost_usd}`);
  /* 7 */
  T.cars[V(1)] = car({ trunk: undefined }); const t = await sendIt(V(1), 'boot'); check('a boot the car says nothing about is left alone', t.commands === 0 && /did not say whether its boot/.test(t.said), t.said); T.cars[V(1)] = car();
  /* 9, and "Save the limit" */
  await q('UPDATE tesla_control SET is_on = false'); const l = await go('/api/tesla/control', { limit_usd: 6 }); check('saving the limit leaves the switch as it is', l.s === 200 && l.b.on === false && l.b.limit_usd === 6 && told.at(-1).action === 'tesla.limit' && (await q('SELECT is_on FROM tesla_control'))[0].is_on === false, j(l)); await q('UPDATE tesla_control SET is_on = true');
  /* 11 */
  hold = true; await go('/api/tesla/commands', { action: 'place', plates: ['T10003'], args: { text: 'Villa 12, Street 4' } }); hold = false; const log1 = (await go('/api/tesla/commands')).b.commands.find((x) => x.action === 'place'); const e = JSON.parse(readFileSync(new URL('../api/access/manifest.json', import.meta.url), 'utf8')).find((x) => x.method === 'GET' && x.path === '/api/tesla/commands');
  check('where somebody was sent is apart from the words, a place to the access list, and not in the audit log', log1.words === 'Send a place to the car’s screen' && log1.sent_place === 'Villa 12, Street 4' && e.fields.find((f) => f.class === 'LOC').paths.includes('commands[].sent_place') && !/Villa/.test(j(told.at(-1))), j(log1));
  /* visitors */
  me = null; const anon = (await go('/api/tesla/commands')).b.commands; const sw = (await go('/api/tesla/control')).b; check('a visitor is not told which of our people sent what', anon.length > 0 && anon.every((x) => x.by === null) && sw.changed_by === null); me = 'Test Person';
  check('only what the car can show is read again', !ACTION.port_open.shows && ACTIONS.filter((a) => a.shows).every((a) => /\b/.test(a.code)));
  T.cars[V(1)] = car(); T.say.read = () => null; const cl = await sendIt(V(1), 'charge_limit', { args: { percent: 75 } }); check('a charge limit the car does not show yet is said so', /did not show it yet/.test(cl.said), cl.said); T.say = {};
}
srv.close(); await db.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
