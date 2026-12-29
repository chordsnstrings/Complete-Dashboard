/* THE TESLA COLLECTOR — src/sources/tesla.js against a real schema (PGlite) and
   a fake Tesla that records every request.
   ═══════════════════════════════════════════════════════════════════════════
   What is pinned:
     1. it can only READ, and only the free reads: every request is a GET to an
        address on its list. vehicle_data, wake_up and commands are refused
        before anything leaves;
     2. a reading is stored under the CAR's own time, once, however often it is
        met; miles become km; hard, soft and no tyre warning; what is open;
     3. the car's name, its position and its drivers are never stored;
     4. in_service_since is our first sight of the flag and goes when it goes;
        a car leaves the account only when a whole list lacks it;
     5. one car's failure costs that car; 401, 402 and 429 stop the pass; never
        more than 4 requests at once; calls are counted by kind and day;
     6. with no token it asks nothing and records why;
     7. service visits: the detail once, again while it can still change;
     8. warranties ended by kilometres keep their date and say when they ended;
     9. Supercharger pages: walked to the end once, resumed where they stopped,
        then one page, and further when Tesla's total grew by more;
    10. no VIN and no token in any log line or run record;
    11. the schedule: odd minutes, explicit hours.
   Made-up cars and numbers. Shapes: the anonymous copies of 2026-12-25.
   REVERSIONS, run 2026-12-25, each fails the check it should: the address
   list's check, storing the fetch time as the reading's, clearing
   in_service_since, the stop on 429, the total check on Supercharger pages. */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { applySchema } from './schema.mjs';
import * as tesla from '../src/sources/tesla.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = JSON.stringify; const near = (a, b, e = 0.06) => Math.abs(Number(a) - b) <= e;
const db = new PGlite(); await applySchema(db);
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
const TOKEN = 'made-up-token-value'; const NAME = 'Somebody’s Car'; const DRIVER = 'Somebody Driving';
const V = (n) => `TESTCAR${String(n).padStart(10, '0')}`;
const NOW = new Date('2026-12-25T09:13:00Z');

/* ── a fake Tesla ─────────────────────────────────────────────────────── */
const world = { access: null, calls: [], down: {}, going: 0, most: 0, cars: [], cached: {}, alerts: {}, history: {}, detail: {}, warranty: {}, sessions: [], total: null };
const answer = (status, body, headers = {}) => ({ status, headers: { get: (h) => headers[h.toLowerCase()] ?? null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
async function fetchImpl(url, opts) {
  const u = new URL(url); world.calls.push({ path: u.pathname, search: u.search, host: u.host, method: opts.method, body: opts.body, redirect: opts.redirect, auth: opts.headers.authorization });
  world.going += 1; world.most = Math.max(world.most, world.going);
  await new Promise((r) => setTimeout(r, 1)); world.going -= 1;
  const vin = (u.pathname.match(/vehicles\/([^/]+)/) || [])[1] || u.searchParams.get('vin');
  const kind = u.pathname === '/api/1/vehicles' ? 'list' : /vehicle_data_cached$/.test(u.pathname) ? 'cached' : /recent_alerts$/.test(u.pathname) ? 'alerts'
    : /service_history$/.test(u.pathname) ? 'history' : /service_history\/\d+$/.test(u.pathname) ? 'visit' : /warranty/.test(u.pathname) ? 'warranty' : /charging\/sessions/.test(u.pathname) ? 'sessions' : u.pathname === '/api/1/vehicles/fleet_status' ? 'access' : 'OTHER';
  const bad = world.down[kind]?.(vin, world.calls.filter((c) => c.path === u.pathname).length, u);
  if (bad instanceof Error) throw bad; if (bad) return answer(bad, 'no');
  if (kind === 'list') { const p = Number(u.searchParams.get('page')); return answer(200, { response: world.cars.slice((p - 1) * 100, p * 100), count: world.cars.length }); }
  /* Our key is on every car but 4; car 2 takes only signed commands; car 5 is not named. */
  if (kind === 'access') { const { vins } = JSON.parse(opts.body); const on = vins.filter((x) => x !== V(4) && x !== V(5));
    return answer(200, world.access || { response: { key_paired_vins: on, unpaired_vins: [V(4)], vehicle_info: Object.fromEntries(vins.filter((x) => x !== V(5)).map((x) => [x, { vehicle_command_protocol_required: x === V(2), total_number_of_keys: 7, firmware_version: '2026.44.3' }])) } }); }
  if (kind === 'cached') return answer(200, { response: world.cached[vin] || null });
  if (kind === 'alerts') return answer(200, { response: { recent_alerts: world.alerts[vin] || [] } });
  if (kind === 'history') return answer(200, { response: world.history[vin] || [], pagination: { next: null } });
  if (kind === 'visit') return answer(200, { response: world.detail[u.pathname.split('/').pop()] });
  if (kind === 'warranty') return answer(200, world.warranty[vin] || { activeWarranty: [], upcomingWarranty: [], expiredWarranty: [] });
  if (kind === 'sessions') { const o = Number(u.searchParams.get('offset')); const l = Math.min(50, Number(u.searchParams.get('limit')));
    return answer(200, { data: world.sessions.slice(o, o + l), status_code: 1000 }, { 'x-total-count': String(world.total ?? world.sessions.length) }); }
  return answer(404, 'no');
}
const cached = (at, o = {}) => ({ vin: 'ignored', charge_state: { timestamp: at, battery_level: 62, usable_battery_level: 61, battery_range: 200, charging_state: 'Disconnected', charger_power: 0, charge_energy_added: 31.4, charge_limit_soc: 90, fast_charger_present: false, ...o.charge },
  climate_state: { timestamp: at + 20, inside_temp: 24.5, outside_temp: 21, ...o.climate },
  vehicle_state: { timestamp: at + 40, vehicle_name: NAME, driver_name: DRIVER, latitude: 25.2, car_version: '2026.44.3 a1b2c3d4', software_update: { status: 'available', version: ' ' }, tpms_pressure_fl: 2.9, tpms_pressure_fr: 2.4, tpms_pressure_rl: 2.1, tpms_pressure_rr: null,
    tpms_soft_warning_fl: false, tpms_soft_warning_fr: true, tpms_soft_warning_rl: true, tpms_hard_warning_rl: true, locked: true, sentry_mode: false, is_user_present: false, df: 0, pf: 0, dr: 0, pr: 1, ft: 0, rt: 16, ...o.vehicle } });
const lines = []; const log = { info: (...a) => lines.push(j(a)), warn: (...a) => lines.push(j(a)), error: (...a) => lines.push(j(a)) };
const run = (p, o = {}) => tesla.collect({ db, pass: p, now: NOW, fetchImpl, tokenOf: async () => ({ token: TOKEN }), base: 'https://tesla.example.test', log, sleep: async () => {}, ...o });
const last = async () => (await q(`SELECT mode, status, rows_written, error FROM collection_run WHERE source = 'tesla' ORDER BY id DESC LIMIT 1`))[0];
const state = async (k) => { const [r] = await q(`SELECT value FROM source_state WHERE source = 'tesla' AND key = $1`, [k]); return r ? JSON.parse(r.value) : null; };

console.log('\n1. the one network function');
{
  const v = V(1);
  for (const p of [`/api/1/vehicles/${v}/vehicle_data`, `/api/1/vehicles/${v}/vehicle_data?endpoints=charge_state`, `/api/1/vehicles/${v}/wake_up`, `/api/1/vehicles/${v}/command/door_unlock`,
    `/api/1/vehicles/${v}`, `/api/1/vehicles/${v}/vehicle_data_cached/../wake_up`, '/api/1/dx/charging/sessions?limit=1000&offset=0', `/api/1/vehicles/${v}/drivers`]) {
    check(`it will not ask for ${p.replace(v, '{vin}')}`, tesla.allowed(p) === false);
  }
  const c = tesla.teslaClient({ token: TOKEN, base: 'https://tesla.example.test', fetchImpl });
  let e = null; try { await c.teslaGet('cached', { vin: `${v}/wake_up#` }); } catch (x) { e = x; }
  check('a value that would bend the address is refused before anything leaves', /not an address/.test(e?.message || '') && !world.calls.length, e?.message);
  e = null; try { await c.teslaGet('wake_up', { vin: v }); } catch (x) { e = x; }
  check('a read that is not on the list has no way to be asked', /not an address/.test(e?.message || '') && !world.calls.length);
  check('the source holds no other way out', (readFileSync(new URL('../src/sources/tesla.js', import.meta.url), 'utf8').match(/fetchImpl\(/g) || []).length === 1);
}

console.log('\n2. no token: nothing asked, and why is written down');
{
  const r = await run('read', { tokenOf: async () => ({ err: 'No Tesla token has been stored yet.', missing: true }) });
  const l = await last();
  check('no request was made', !world.calls.length && /No Tesla token/.test(r.error));
  check('the run says why', l.status === 'error' && /No Tesla token has been stored/.test(l.error), j(l));
  check('and so does the state the page reads', (await state('status')).status === 'no_token' && (await state('status')).good_at === null);
}

console.log('\n3. the half-hourly read');
const at = Date.parse('2026-12-25T06:00:00Z');
{
  world.cars = [1, 2, 3, 4, 5, 6].map((n) => ({ vin: V(n), display_name: NAME, state: n === 2 ? 'asleep' : 'online', in_service: n === 3 }));
  for (const n of [1, 2, 3, 4]) world.cached[V(n)] = cached(at + n * 1000);
  world.cached[V(6)] = { charge_state: { battery_level: 5 } };
  world.down.cached = (vin) => (vin === V(5) ? 500 : null);
  const r = await run('read'); const rows = await q('SELECT * FROM tesla_reading ORDER BY vin');
  check('five cars answered, one of them with no time; one failed; four readings landed', rows.length === 4 && r.rows === 4 && r.answered === 5 && r.none === 1, j(r));
  const a = rows[0];
  check('the reading is stored under the car\'s own time', a.read_at.toISOString() === new Date(at + 1000).toISOString() && a.fetched_at.toISOString() === NOW.toISOString(), a.read_at.toISOString());
  check('200 miles is 321.9 km', near(a.battery_range_km, 321.9), a.battery_range_km);
  check('both battery levels, the limit and the last charge', Number(a.battery_level) === 62 && Number(a.usable_battery_level) === 61 && Number(a.charge_limit) === 90 && near(a.charge_added_kwh, 31.4), j(a));
  check('tyres: none, soft, hard over soft, and a missing pressure stays missing', a.tyre_fl_warn === null && a.tyre_fr_warn === 'soft' && a.tyre_rl_warn === 'hard' && a.tyre_rr_bar === null && near(a.tyre_fl_bar, 2.9, 0.001), j(a));
  check('what stood open is named', j(a.open_parts) === j(['rear door, passenger’s side', 'boot']), j(a.open_parts));
  check('the software without its build code; a blank update version is no version', a.software === '2026.44.3' && a.update_status === 'available' && a.update_version === null, j([a.software, a.update_status, a.update_version]));
  const everything = j([rows, await q('SELECT * FROM tesla_vehicle')]);
  check('no car name, driver or position is stored anywhere', !everything.includes(NAME) && !everything.includes(DRIVER) && !/25\.2/.test(everything));
  const l = await last();
  check('one car failing makes the run partial, and says how many', l.status === 'partial' && l.mode === 'realtime' && l.rows_written === 4 && /1 of 6 failed \(HTTP 500\)/.test(l.error), j(l));
  check('the connection itself is well', (await state('status')).status === 'ok' && (await state('status')).good_at === NOW.toISOString());
  check('every request was a read that follows no redirect, with the token, to Tesla\'s data address', world.calls.every((c) => (c.method === 'GET' || (c.method === 'POST' && c.path === '/api/1/vehicles/fleet_status')) && c.redirect === 'error' && c.auth === `Bearer ${TOKEN}` && c.host === 'tesla.example.test'));
  check('never more than 4 at once', world.most <= 4 && world.most > 1, String(world.most));
  const n = await q('SELECT kind, calls, failed FROM tesla_call_day WHERE day = \'2026-12-25\' ORDER BY kind');
  check('calls are counted by kind', j(n) === j([{ kind: 'access', calls: 1, failed: 0 }, { kind: 'cached', calls: 6, failed: 1 }, { kind: 'list', calls: 1, failed: 0 }]), j(n));
  const acc = (await q('SELECT vin, key_on_car AS k, signed_only AS s, keys_on_car AS n FROM tesla_car_access ORDER BY vin')).map((x) => `${Number(x.vin.slice(-2))}:${x.k ? 'key' : 'no'}${x.s ? ' signed' : ''}`);
  check('which cars take a command: one POST that holds the VINs and nothing else, and a car Tesla does not name has no row', j(acc) === j(['1:key', '2:key signed', '3:key', '4:no', '6:key'])
    && world.calls.filter((c) => c.method === 'POST').length === 1 && j(Object.keys(JSON.parse(world.calls.find((c) => c.method === 'POST').body))) === '["vins"]', j(acc));
  const s = Object.fromEntries((await q('SELECT vin, in_service, in_service_since, state FROM tesla_vehicle')).map((x) => [x.vin, x]));
  check('the car in service is dated from our first sight of it, the rest are not', s[V(3)].in_service_since?.toISOString() === NOW.toISOString() && s[V(1)].in_service_since === null && s[V(2)].state === 'asleep', j(s[V(3)]));
}
{
  world.down = {}; world.cached[V(1)] = cached(at + 3_600_000, { charge: { battery_level: 40, battery_range: null } }); world.cached[V(5)] = cached(Date.parse('2027-01-01T00:00:00Z'));
  const later = new Date(NOW.getTime() + 1_800_000);
  const r = await run('read', { now: later });
  check('a reading already held is not stored again; a new one is', r.rows === 1 && (await q('SELECT count(*)::int AS n FROM tesla_reading'))[0].n === 5, j(r));
  check('a car whose clock is in the future is not believed', (await q('SELECT count(*)::int AS n FROM tesla_reading WHERE vin = $1', [V(5)]))[0].n === 0);
  check('a range Tesla did not give stays unknown', (await q('SELECT battery_range_km FROM tesla_reading WHERE vin = $1 ORDER BY read_at DESC LIMIT 1', [V(1)]))[0].battery_range_km === null);
  const since = async () => (await q('SELECT in_service, in_service_since AS s, listed FROM tesla_vehicle WHERE vin = $1', [V(3)]))[0];
  check('still in service: the first sight stands', (await since()).s?.toISOString() === NOW.toISOString());
  world.cars[2].in_service = false; await run('read', { now: later });
  check('the flag gone: so is the date', (await since()).in_service === false && (await since()).s === null);
  world.cars = world.cars.filter((c) => c.vin !== V(3)); await run('read', { now: later });
  check('a car missing from the whole list has left the account, and its readings stay', (await since()).listed === false && (await q('SELECT count(*)::int AS n FROM tesla_reading WHERE vin = $1', [V(3)]))[0].n === 1);
  world.down.list = () => 500; const x = await run('read', { now: later });
  check('the list failing does not stop the cars we know', x.answered === 5 && !x.error && /list of cars: HTTP 500/.test(x.partial || ''), j(x));
  check('nor does it mark them gone', (await q('SELECT count(*)::int AS n FROM tesla_vehicle WHERE listed'))[0].n === 5);
  world.down = {}; const was = world.cars; world.cars = []; await run('read', { now: later });
  check('an empty list marks nobody gone', (await q('SELECT count(*)::int AS n FROM tesla_vehicle WHERE listed'))[0].n === 5); world.cars = was;
}

console.log('\n4. what stops a pass');
for (const [status, word, st] of [[429, /too often/, 'error'], [402, /allowance/, 'error'], [401, /refused the token/, 'refused']]) {
  world.calls.length = 0; world.down = { cached: (vin) => (vin === V(2) ? status : null) };
  world.cars = Array.from({ length: 40 }, (_, i) => ({ vin: V(i + 1), state: 'online', in_service: false }));
  const r = await run('read'); const s = await state('status');
  check(`HTTP ${status} ends the pass at once`, world.calls.filter((c) => /cached/.test(c.path)).length <= 5 && word.test(r.error || r.partial || ''), `${world.calls.length} calls ${j(r)}`);
  check('…and the page is told, with the last good time kept', s.status === st && word.test(s.why) && s.good_at !== null, j(s));
}
{
  const [c] = await q(`SELECT state, detail FROM credential_state WHERE provider = 'tesla'`);
  check('a refused token is on the credential banner', c?.state === 'invalid' && /401/.test(c.detail), j(c));
  world.down = { cached: () => new Error(`getaddrinfo ${V(1)} ${TOKEN}`) }; const r = await run('read');
  check('a dead line is said in our words, not in its own', /connection failed/.test(r.error) && !r.error.includes(TOKEN) && !/TESTCAR/.test(r.error), r.error);
  world.down = {}; world.cars = [1, 2, 3, 4, 5, 6].map((n) => ({ vin: V(n), state: 'online', in_service: false })); await run('read');
  check('and the next good pass clears both', (await state('status')).status === 'ok' && (await q(`SELECT state FROM credential_state WHERE provider = 'tesla'`))[0].state === 'ok');
}

console.log('\n5. alerts');
{
  world.alerts[V(1)] = [{ name: 'RCM_a001', time: 'Thu, 24 Dec 2026 21:23:45 +0000', audiences: ['customer', 'service-fix'], user_text: 'Rear center safety restraint system issue/Service is required' },
    { name: 'RCM_a001', time: 'Fri, 25 Dec 2026 01:00:00 +0000', audiences: ['customer'], user_text: 'Rear center safety restraint system issue/Service is required' }, { name: null, time: 'nonsense' }];
  const r = await run('alerts'); await run('alerts');
  const a = await q('SELECT * FROM tesla_alert ORDER BY at');
  check('each alert once, however often it is met; one with no name or time is not kept', r.rows === 2 && a.length === 2 && a[0].at.toISOString() === '2026-12-24T21:23:45.000Z' && a[0].audiences.length === 2, j(a));
  check('a pass that has run is not run again at a restart', !!(await run('alerts', { onlyIfNever: true })).skipped);
}

console.log('\n6. the night: service, warranty, Superchargers, range');
const sess = (n, o = {}) => ({ id: `s${n}`, start_date_time: '2026-10-22T19:24:22Z', stop_date_time: '2026-10-22T20:24:29Z', vin: V(1), location: { country: 'AE', name: 'Test Hub' }, tariffs: { currency: 'AED' }, total_energy: 52.011, total_cost: { excl_vat: 62.41, incl_vat: 65.53, vat: 3.12 }, ...o });
{
  const visit = (id, o = {}) => ({ service_visit_id: id, service_visit_number: `SV${id}`, status: 'delivered', visit_type: 'service_center', checked_in_at: '2026-01-28T05:47:06Z', completed_at: '2026-01-30T10:45:32Z', location: { name: 'Test Centre' }, ...o });
  world.history[V(1)] = [visit(11), visit(12, { status: 'in_progress', completed_at: null }), visit(13, { completed_at: '2026-12-20T10:00:00Z' })];
  world.detail[11] = { ...visit(11), work_items: [{ correction_code: '00100004', description: 'General Diagnosis', pay_type: 'warranty' }], cost: { currency: 'AED', subtotal: 0, tax: 0, total: 0, paid: 0, due: 0 } };
  world.detail[12] = { ...visit(12), work_items: [], cost: null }; world.detail[13] = { ...visit(13), work_items: [], cost: null };
  world.down.history = (vin) => (vin === V(2) ? 403 : null);
  world.warranty[V(1)] = { activeWarranty: [{ warrantyType: 'BATTERY_WARRANTY', warrantyDisplayName: 'Battery', expirationDate: '2032-02-29T00:00:00Z', expirationOdometer: 192000, odometerUnit: 'KM', coverageAgeInYears: 8 }], upcomingWarranty: [],
    expiredWarranty: [{ warrantyType: 'NEW_MFG_WARRANTY', warrantyDisplayName: 'Basic', expirationDate: '2028-02-29T00:00:00Z', expirationOdometer: 80000, odometerUnit: 'KM', warrantyExpiredOn: '2025-02-15T23:01:25Z', coverageAgeInYears: 4 }] };
  world.warranty[V(3)] = { error: 'other' };
  world.sessions = Array.from({ length: 120 }, (_, n) => sess(n)); world.sessions[1] = sess(1, { total_cost: null }); world.sessions[2] = sess(2, { total_cost: { excl_vat: 0, incl_vat: 0, vat: 0 } }); world.sessions[3] = sess(3, { vin: null });
  world.calls.length = 0; const r = await run('night');
  const v = Object.fromEntries((await q('SELECT * FROM tesla_service_visit')).map((x) => [x.visit_id, x]));
  check('three visits, with work and cost where Tesla gave them', v[11].work.length === 1 && v[11].work[0].description === 'General Diagnosis' && v[11].work[0].pay_type === 'warranty' && Number(v[11].total) === 0 && v[12].total === null && j(v[12].work) === '[]', j(v[11]));
  check('a car Tesla keeps no history for is an answer, not a fault', !/service visits/.test(r.partial || ''), r.partial);
  const w = Object.fromEntries((await q('SELECT type, state, until_day::text AS d, until_km, ended_at FROM tesla_warranty WHERE vin = $1', [V(1)])).map((x) => [x.type, x]));
  check('a warranty ended by kilometres keeps its date and says when it ended', w.NEW_MFG_WARRANTY.state === 'expired' && w.NEW_MFG_WARRANTY.d === '2028-02-29' && w.NEW_MFG_WARRANTY.until_km === 80000 && w.NEW_MFG_WARRANTY.ended_at.toISOString() === '2025-02-15T23:01:25.000Z', j(w.NEW_MFG_WARRANTY));
  check('one still running has no end', w.BATTERY_WARRANTY.state === 'active' && w.BATTERY_WARRANTY.ended_at === null);
  check('an answer that is not a warranty is a failure, not "no warranty"', /warranties: 1 of 5 failed/.test(r.partial || '') || /warranties: 1 of 6 failed/.test(r.partial || ''), r.partial);
  const s = await q('SELECT session_id, cost_incl_vat, kwh, currency FROM tesla_supercharge ORDER BY session_id');
  check('every Supercharger page to the end: 120 sessions less one with no car, over 3 pages', s.length === 119 && r.sessions.pages === 3 && r.sessions.done, j(r.sessions));
  const by = Object.fromEntries(s.map((x) => [x.session_id, x]));
  check('no cost stated, or a 0 beside energy, is unknown and never 0', by.s1.cost_incl_vat === null && by.s2.cost_incl_vat === null && Number(by.s0.cost_incl_vat) === 65.53, j([by.s1, by.s2]));
  check('the range was worked out and kept', (await state('range')).cars[V(1)]?.no_plate === true && (await state('range')).check === null);

  world.calls.length = 0; await run('night'); const asked = world.calls.filter((c) => /service_history\/\d+$/.test(c.path)).map((c) => c.path.split('/').pop()).sort();
  check('the second night asks again only for the unfinished visit and the one still without an invoice', j(asked) === j(['12', '13']), j(asked));
  check('and for one Supercharger page', world.calls.filter((c) => /sessions/.test(c.path)).length === 1, String(world.calls.filter((c) => /sessions/.test(c.path)).length));
  world.sessions = [...world.sessions, sess(500), sess(501)]; world.calls.length = 0; await run('night');
  check('sessions added at the END of Tesla\'s list are still found, because its total grew', (await q(`SELECT count(*)::int AS n FROM tesla_supercharge WHERE session_id IN ('s500', 's501')`))[0].n === 2, String(world.calls.filter((c) => /sessions/.test(c.path)).length));
  world.calls.length = 0; await run('night', { now: new Date('2027-03-01T00:00:00Z') });
  check('an invoice that never came is not asked for for ever: only the unfinished visit is', j(world.calls.filter((c) => /service_history\/\d+$/.test(c.path)).map((c) => c.path.split('/').pop())) === j(['12']));
}
{
  await q(`DELETE FROM source_state WHERE source = 'tesla' AND key = 'sessions'`); await q('DELETE FROM tesla_supercharge'); world.calls.length = 0;
  world.down.sessions = (_, __, u) => (u.searchParams.get('offset') === '100' ? 503 : null);
  const r = await run('night'); const p = await state('sessions');
  check('a walk cut short keeps its place and what it had', p.done === false && p.offset === 100 && (await q('SELECT count(*)::int AS n FROM tesla_supercharge'))[0].n === 99 && /Supercharger sessions: HTTP 503/.test(r.partial), j([p, r.partial]));
  world.down = {}; world.calls.length = 0; await run('night');
  const offs = world.calls.filter((c) => /sessions/.test(c.path)).map((c) => new URLSearchParams(c.search).get('offset'));
  check('and goes on from there, one page back', j(offs) === j(['50', '100']) && (await state('sessions')).done === true, j(offs));
  await q(`DELETE FROM source_state WHERE source = 'tesla' AND key = 'sessions'`);
  const same = await tesla.readSessions({ q, now: NOW, sleep: async () => {}, teslaGet: async () => ({ body: { data: Array.from({ length: 50 }, (_, n) => sess(n)) }, total: 200 }) }).catch((e) => e.message);
  check('a list that ignores the page asked for ends in words, not in a loop', /same Supercharger page twice/.test(same), j(same));
}

console.log('\n7. nothing private in what is said');
{
  const said = lines.join('\n') + j(await q(`SELECT error, detail FROM collection_run WHERE source = 'tesla'`)) + j(await q('SELECT detail FROM credential_state'));
  check('no VIN in a log line, a run or the banner', !/TESTCAR/.test(said), said.match(/.{40}TESTCAR.{10}/)?.[0]);
  check('and no token', !said.includes(TOKEN));
}

console.log('\n8. the schedule');
{
  const idx = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'); const { SETTING_DEFAULTS: D } = await import('../src/settings.js');
  const crons = Object.fromEntries([...idx.matchAll(/cron\.schedule\(get\('(TESLA_\w+)', '([^']+)'\)/g)].map((m) => [m[1], m[2]]));
  check('three schedules, the same in the code and on the Settings page', j(Object.keys(crons).sort()) === j(['TESLA_ALERTS_CRON', 'TESLA_CRON', 'TESLA_NIGHT_CRON']) && Object.entries(crons).every(([k, v]) => D[k] === v), j(crons));
  check('readings twice an hour at odd minutes', /^(\d+),(\d+) \* \* \* \*$/.test(crons.TESLA_CRON) && crons.TESLA_CRON.split(' ')[0].split(',').every((m) => m % 2 === 1));
  check('alerts every 3 hours, the night pass in the small hours, and no stepped range', crons.TESLA_ALERTS_CRON.split(' ')[1].split(',').length === 8 && Number(crons.TESLA_NIGHT_CRON.split(' ')[1]) < 5 && !Object.values(crons).some((c) => c.includes('/')));
}

await db.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
