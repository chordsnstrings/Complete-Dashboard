/* TESLA CONTROL through the real gate: the real routes, the real access list, a
   real schema and people with real roles (test/access_harness.mjs).
   ─────────────────────────────────────────────────────────────────────────
   No key for commands exists here, so a send that is allowed ends at "no key is
   saved yet" (409) and nothing can leave. What the gate refuses is 403.
     1. who may send, who may open a car, who may turn it on and off;
     2. opening a car and turning it on ask the person to confirm it is them;
     3. one fleet's person reaches one fleet's cars;
     4. while signing in is optional, a visitor still cannot send anything;
     5. the log says it in words. */
import { harness } from './access_harness.mjs';
import { auditSentence } from '../api/public/audit_words.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`.slice(0, 600))); };
delete process.env.TESLA_COMMAND_TOKEN;
const H = await harness(); const { q, person, visitor } = H;
for (const [n, fleet] of [[1, 'ecosine'], [2, 'egari']]) {
  const vin = `TESTCAR000000000${n}`; await q(`INSERT INTO vehicle (plate, vin, fleet_id) VALUES ($1, $2, $3)`, [`T1000${n}`, vin, fleet]);
  await q(`INSERT INTO tesla_vehicle (vin, state, listed) VALUES ($1, 'online', true)`, [vin]); await q(`INSERT INTO tesla_car_access (vin, key_on_car, signed_only, checked_at) VALUES ($1, true, false, now())`, [vin]);
}
await q('UPDATE tesla_control SET is_on = true');
const send = (p, action, plate = 'T10001', o = {}) => p.post(`/api/tesla/commands${o.fleet ? `?fleet=${o.fleet}` : ''}`, { action, plates: [plate], agreed: true, args: {} });
const is = (r, status, error = null) => r.status === status && (!error || r.json?.error === error);
const P = {}; for (const r of ['OWN', 'OPS', 'DSP', 'TEC', 'MGT', 'FIN', 'CLK', 'SAF', 'HRO', 'ANL', 'AUD']) P[r] = await person(`p-${r.toLowerCase()}`, r);

console.log('\n1. who');
for (const r of ['OWN', 'OPS', 'DSP', 'TEC']) { const a = await send(P[r], 'lock'); check(`${r} may lock a car (it stops only at the missing key)`, is(a, 409) && /No key for commands/.test(a.json.detail), a.json); }
for (const r of ['MGT', 'FIN', 'CLK', 'SAF', 'HRO', 'ANL', 'AUD']) check(`${r} may not`, is(await send(P[r], 'lock'), 403));
for (const r of ['DSP', 'TEC']) for (const a of ['unlock', 'boot', 'start', 'windows_vent']) check(`${r} may not: ${a}`, is(await send(P[r], a), 403, 'not_allowed'));
check('what is not on the list needs the stronger right, and is then refused', is(await send(P.DSP, 'erase'), 403, 'not_allowed') && [400, 403].includes((await send(P.OPS, 'erase')).status));
check('only an Owner turns it on', is(await P.OPS.post('/api/tesla/control', { on: true, limit_usd: 5 }), 403, 'not_allowed') && is(await P.DSP.post('/api/tesla/control', { on: 'true' }), 403, 'not_allowed'));

console.log('\n2. confirm it is you');
await q(`UPDATE access_session SET stepup_at = now() - interval '1 hour'`); H.layer.cache.clear();
{
  const a = await send(P.OPS, 'unlock'); check('opening a car asks Operations to confirm it is them', is(a, 403, 'stepup'), a.json);
  check('locking one does not', is(await send(P.OPS, 'lock'), 409));
  const b = await P.OWN.post('/api/tesla/control', { on: true, limit_usd: 5 }); check('turning it on asks an Owner to', is(b, 403, 'stepup'), b.json);
  const off = await P.DSP.post('/api/tesla/control', { on: false }); check('turning it off asks nobody anything', is(off, 200) && off.json.on === false, off.json);
  check('…and then nothing is sent', /turned off/.test((await send(P.OPS, 'lock')).json.detail)); await q('UPDATE tesla_control SET is_on = true');
}

console.log('\n3. one fleet');
{
  const one = await person('one-fleet', 'OPS', { fleets: ['egari'] });
  check('they reach their own car and not the other fleet’s', is(await send(one, 'lock', 'T10002'), 409) && is(await send(one, 'lock', 'T10001'), 404), [(await send(one, 'lock', 'T10002')).json, (await send(one, 'lock', 'T10001')).json]);
  const offBy = await one.post('/api/tesla/control', { on: false }); check('they may stop every car, which only makes things safer', is(offBy, 200) && offBy.json.on === false, offBy.json); await q('UPDATE tesla_control SET is_on = true');
  check('…and may not turn it on, nor set the limit', is(await one.post('/api/tesla/control', { on: true }), 403, 'not_allowed') && is(await one.post('/api/tesla/control', { limit_usd: 9 }), 403, 'not_allowed'));
  await q(`INSERT INTO tesla_command (batch, vin, plate, fleet_id, action, args, asked_by) VALUES ('y', 'TESTCAR0000000002', 'T10002', 'egari', 'place', '{"text":"Villa 12, Street 4"}', 'Somebody')`);
  const hr = (await P.HRO.get('/api/tesla/commands')).json; const ops = (await P.OPS.get('/api/tesla/commands')).json; check('a role without places is not told where a driver was sent', !/Villa/.test(JSON.stringify(hr)) && /Villa/.test(JSON.stringify(ops)), hr); await q('DELETE FROM tesla_command');
  await q(`UPDATE tesla_control SET spent_month = date_trunc('month', now() AT TIME ZONE 'UTC')::date, spent_usd = 1`); check('and read the company’s spending, not their fleet’s share of it', (await one.get('/api/tesla/control')).json?.spent?.usd === 1); await q('UPDATE tesla_control SET spent_usd = 0');
  check('…also when they name the other fleet', is(await send(one, 'lock', 'T10001', { fleet: 'ecosine' }), 403));
  const c = (await one.get('/api/tesla/control')).json; check('and see their own', c?.cars?.length === 1 && c.cars[0].plate === 'T10002', c);
}

console.log('\n4. nobody signed in');
{
  const v = await visitor('/api/tesla/commands', { method: 'POST', body: { action: 'lock', plates: ['T10001'], agreed: true } }); check('signing in required: refused at the door', v.status === 401, v.text);
  await H.svc.setConfig(H.db, 'mode', 'open', null); await H.svc.getConfig(H.db, { fresh: true }); H.layer.cache.clear();
  const open = (path, body) => fetch(`${H.base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
  const a = await open('/api/tesla/commands', { action: 'lock', plates: ['T10001'], agreed: true }); check('signing in optional: still refused, and asked to sign in', a.status === 403 && a.json.needs_sign_in === true, a);
  const b = await open('/api/tesla/control', { on: false }); check('…and the switch is not theirs either', b.status === 403 && b.json.needs_sign_in === true && (await q('SELECT is_on FROM tesla_control'))[0].is_on === true, b);
}

console.log('\n5. the log');
{
  await q(`INSERT INTO tesla_command (batch, vin, plate, fleet_id, action, asked_by) VALUES ('x', 'TESTCAR0000000001', 'T10001', 'ecosine', 'lock', 'Somebody')`);
  const l = (await P.OPS.get('/api/tesla/commands')).json; check('Operations reads what was sent, with who', l.commands.length === 1 && l.commands[0].by === 'Somebody', l);
  const s = auditSentence({ action: 'act:tesla.control', subject_id: 'POST /api/tesla/commands', detail: { status: 202, about: { type: 'vehicle', name: 'T10001' }, after: { sent: 'Lock the doors' } } }); check('a sentence and not a code', s === 'Sent a command to a Tesla: T10001.', s);
  const w = auditSentence({ action: 'act:tesla.control', subject_id: 'POST /api/tesla/control', detail: { status: 200, about: { type: 'setting', name: 'off' } } }); check('turning it off is not called a command', w === 'Switched Tesla control: off.', w);
}
await H.close?.(); await H.stop?.();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
