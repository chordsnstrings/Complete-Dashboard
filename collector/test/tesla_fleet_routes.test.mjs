/* TESLA HEALTH'S ANSWERS — /api/tesla/fleet and /api/tesla/car on a real schema.
   ═══════════════════════════════════════════════════════════════════════════
   What is pinned:
     1. the agreed CAR shape, key for key, on every car;
     2. the plate is our register's, found by VIN at read time, upper-cased and
        trimmed; only the last four of a VIN ever leave;
     3. an old reading never raises "now", and is not in the "now" counts;
     4. each need, once, in words, with when it began; soft tyres are counted
        and never listed;
     5. the range: ours where the night has learned it, Tesla's with what is
        missing where it has not, null where there is no level;
     6. the connection's state and the last good read;
     7. ?fleet= in every row and every total;
     8. one car: days, alerts folded, services with their garage visit, money in
        AED or null, Superchargers with the unknown costs counted;
     9. a car we cannot show says which of three reasons it is;
    10. a fixed number of queries, however many cars.
   Made-up cars, people and numbers.
   REVERSIONS, run 2026-12-25, each fails the check it should: `car.fresh &&` on
   the tyre need, the register join by VIN, the visit check on in_service, the
   currency rule, the fleet filter. And from the server review of that day:
   PLATE_BY_VIN reading each profile row by itself (a plate listed twice, a car
   under another's plate); audiences out of the alerts read; the MEASURED test
   out of the run of hard warnings. */
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { readFileSync } from 'node:fs';
import { applySchema } from './schema.mjs';
import { alertAsksService, teslaFleetRoutes, teslaCar, alertText, asksService } from '../api/tesla_fleet_routes.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = JSON.stringify; const db = new PGlite(); await applySchema(db);
let asked = 0; const q = (t, p = []) => { asked += 1; return db.query(t, p).then((r) => r.rows); };
const V = (n) => `TESTCAR${String(n).padStart(10, '0')}`; const ago = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
const dubai = (d = 0) => new Date(Date.now() + 4 * 3_600_000 + d * 86_400_000).toISOString().slice(0, 10);

const app = express();
teslaFleetRoutes(app, { q, wrap: (f) => (req, res) => Promise.resolve(f(req, res)).catch((e) => { res.status(500).json({ error: String(e.message || e) }); }) });
const srv = app.listen(0); await new Promise((r) => srv.once('listening', r)); const at = `http://127.0.0.1:${srv.address().port}`;
const get = async (u) => { const r = await fetch(at + u); return { status: r.status, body: await r.json() }; };

console.log('\n1. before anything has been read');
{
  const { body: d } = await get('/api/tesla/fleet');
  check('never read: it says so, and no total pretends', d.status === 'never' && d.read_at === null && /not been read/.test(d.why) && j(d.cars) === '[]' && d.totals.cars === 0 && d.totals.no_warranty === null && d.range_check === null, j(d));
  check('a car says the same', /not been read/.test((await get('/api/tesla/car?plate=T1')).body.why));
}

/* ── a small fleet ────────────────────────────────────────────────────── */
const reading = (n, h, o = {}) => { const r = { vin: V(n), read_at: ago(h), battery_level: 62, usable_battery_level: 60, battery_range_km: 264.2, charging_state: 'Disconnected', charge_limit: 80,
  tyre_fl_bar: 2.9, tyre_fr_bar: 2.9, tyre_rl_bar: 2.9, tyre_rr_bar: 2.9, open_parts: [], software: '2026.44.3', ...o };
const k = Object.keys(r); return q(`INSERT INTO tesla_reading (${k.join(',')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(',')})`, k.map((x) => r[x])); };
for (const [n, plate, fleet, vin] of [[1, 'T1', 'ecosine', ` ${V(1).toLowerCase()} `], [2, 'T2', 'ecosine', V(2)], [3, 'T3', 'egari', V(3)], [4, 'T4', 'egari', V(4)], [5, 'T5', 'ecosine', V(5)], [6, 'T6', 'ecosine', V(6)]]) {
  await q('INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1, $2, \'Tesla\', \'Model Y\', 2023, $3)', [plate, fleet, vin]);
  await q('INSERT INTO tesla_vehicle (vin, state, in_service, in_service_since, first_seen) VALUES ($1, \'online\', $2, $3, now() - interval \'10 days\')', [V(n), n === 3 || n === 4, n === 3 || n === 4 ? ago(30) : null]);
}
await q('INSERT INTO tesla_vehicle (vin, state, first_seen) VALUES ($1, \'offline\', now()), ($2, \'online\', now())', [V(7), V(8)]);
await q('INSERT INTO tesla_vehicle (vin, state, listed) VALUES ($1, \'online\', false)', [V(9)]);
await q('INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, vin) VALUES (\'uber\', \'x7\', \'T7\', \'egari\', \'Tesla\', \'Model 3\', $1)', [V(7)]);
await q('INSERT INTO vehicle (plate, fleet_id, make, vin) VALUES (\'T9\', \'ecosine\', \'Tesla\', $1), (\'N1\', \'ecosine\', \'Toyota\', \'TESTT0Y0000000001\'), (\'N2\', \'ecosine\', \'Toyota\', NULL)', [V(9)]);
/* 1 fresh: hard since 5 h ago, soft before; 2 stale by 30 h with the same; 3 in service, no visit; 4 in service, visit open; 5 nearly empty; 6 silent 9 days */
await reading(1, 8, { tyre_fr_warn: 'soft', tyre_fr_bar: 2.4 }); await reading(1, 5, { tyre_fr_warn: 'hard', tyre_fr_bar: 2.1 }); await reading(1, 1, { tyre_fr_warn: 'hard', tyre_fr_bar: 2.0, tyre_rl_warn: 'soft', update_status: 'downloading_wifi_wait' });
await reading(2, 30, { tyre_fr_warn: 'hard', tyre_fr_bar: 2.0, battery_level: 4, usable_battery_level: 4 });
await reading(3, 2, { tyre_fl_warn: 'soft' }); await reading(4, 2); await reading(5, 3, { battery_level: 20 }); await reading(5, 1, { battery_level: 9, usable_battery_level: 8, battery_range_km: 38.4 });
await reading(6, 9 * 24 + 2); await reading(8, 1, { charging_state: 'Charging', battery_level: 10, usable_battery_level: 10 });
await q(`INSERT INTO garage (name, kind, created_by) VALUES ('Garage A', 'general', 'Test')`);
const visit = async (plate, o) => { const r = { plate, kind: 'maintenance', work_type: 'other', state: 'repair', in_at: ago(20), garage_id: 1, opened_by: 'Test', ...o }; const k = Object.keys(r);
  return (await q(`INSERT INTO garage_visit (${k.join(',')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`, k.map((x) => r[x])))[0].id; };
const openId = await visit('T4', { expected_back: dubai(2) });
await q('INSERT INTO vehicle_driver_day (plate, day, driver_ext_id, platform, driver_name, fleet_id, is_primary, trips) VALUES (\'T1\', $1, \'d1\', \'uber\', \'Test Driver One\', \'ecosine\', true, 5), (\'T2\', $2, \'d2\', \'uber\', \'Test Driver Two\', \'ecosine\', true, 5)', [dubai(-1), dubai(-40)]);
const alert = (n, name, h, text) => q('INSERT INTO tesla_alert (vin, name, at, text) VALUES ($1, $2, $3, $4)', [V(n), name, ago(h), text]);
await alert(1, 'A1', 3, 'Rear center safety restraint system issue/Service is required'); await alert(1, 'A1', 50, 'Rear center safety restraint system issue/Service is required'); await alert(1, 'B1', 10, 'Unable to charge/Disconnect and retry');
await alert(2, 'A1', 200, 'Safety restraint system issue/Service is required'); await alert(5, 'A1', 60, 'Safety restraint system issue/Service is required');
const svc = (id, n, o) => { const r = { visit_id: id, vin: V(n), status: 'delivered', checked_in_at: ago(24 * 40), completed_at: ago(24 * 38), place: 'Test Centre', currency: 'AED', total: 1260.5, work: j([{ code: '1', description: 'Arm replaced', pay_type: 'customer_pay' }, { code: '2', description: 'Alignment', pay_type: 'goodwill' }, { code: '3', description: 'Check', pay_type: 'warranty' }]), ...o }; const k = Object.keys(r);
  return q(`INSERT INTO tesla_service_visit (${k.join(',')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(',')})`, k.map((x) => r[x])); };
await svc('901', 1); await svc('902', 1, { completed_at: ago(24 * 300), checked_in_at: ago(24 * 301), currency: 'EUR', total: 90 }); await svc('903', 5, { completed_at: ago(20), checked_in_at: ago(40) });
await q(`UPDATE garage_visit SET tesla_visit_id = '901', plate = 'T1', back_at = now() - interval '38 days', state = 'back' WHERE id = $1`, [await visit('T1', { in_at: ago(24 * 41) })]);
const war = (n, type, name, state, until, o = {}) => q('INSERT INTO tesla_warranty (vin, type, name, state, until_day, until_km, ended_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [V(n), type, name, state, until, o.km ?? 80000, o.ended ?? null]);
await war(1, 'NEW_MFG_WARRANTY', 'Basic Vehicle Limited Warranty', 'expired', dubai(500), { ended: ago(24 * 400) }); await war(1, 'BATTERY_WARRANTY', 'Battery Limited Warranty', 'active', dubai(30), { km: 192000 });
await war(3, 'NEW_MFG_WARRANTY', 'Basic Vehicle Limited Warranty', 'active', dubai(61));
const sc = (id, h, o = {}) => { const r = { session_id: id, vin: V(1), started_at: ago(h), stopped_at: ago(h - 0.5), place: 'Test Hub', kwh: 40, currency: 'AED', cost_incl_vat: 50.4, ...o }; const k = Object.keys(r); return q(`INSERT INTO tesla_supercharge (${k.join(',')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(',')})`, k.map((x) => r[x])); };
await sc('s1', 100); await sc('s2', 200, { cost_incl_vat: null }); await sc('s3', 300, { currency: 'EUR' });
const good = ago(0.4); const state = (key, v) => q(`INSERT INTO source_state (source, fleet_id, key, value) VALUES ('tesla', '-', $1, $2) ON CONFLICT (source, fleet_id, key) DO UPDATE SET value = EXCLUDED.value`, [key, j(v)]);
await state('status', { status: 'ok', why: null, at: good, good_at: good });
await state('range', { at: good, cars: { [V(1)]: { samples: 7, used: 210, seen: 7, gaps: 0, km_per_pct: 3.5, low: 3.1, high: 4 }, [V(3)]: { samples: 2, used: 60, seen: 2, gaps: 0, km_per_pct: null, low: null, high: null } },
  check: { cars: 3, stretches: 24, median_error_pct: 7.2 }, checks: { ecosine: { cars: 2, stretches: 14, median_error_pct: 6 }, egari: null } });

console.log('\n2. the fleet');
const { body: d } = await get('/api/tesla/fleet'); const C = Object.fromEntries(d.cars.map((c) => [c.plate || c.vin_end, c]));
{
  const KEYS = ['plate', 'vin_end', 'fleet_id', 'make', 'model', 'year', 'driver', 'driver_id', 'state', 'in_service', 'in_service_since', 'read_at', 'age_h', 'fresh', 'battery', 'range', 'tyres', 'open_parts', 'locked', 'sentry', 'in_seat', 'inside_c', 'software', 'update', 'alerts_24h', 'last_alert', 'warranty', 'last_service', 'needs', 'visit'];
  check('every car has exactly the agreed keys', d.cars.length === 8 && d.cars.every((c) => j(Object.keys(c).sort()) === j([...KEYS].sort())), j(Object.keys(d.cars[0] || d)));
  check('the plate is our register\'s, found by VIN whatever its case and spaces', C.T1?.vin_end === '0001' && C.T1.model === 'Model Y' && C.T1.year === 2023);
  check('and by the platforms\' profiles where the vehicle table has none', C.T7?.fleet_id === 'egari' && C.T7.model === 'Model 3', j(C.T7));
  check('no more of a VIN than its last four leaves', !/TESTCAR/.test(j(d)));
  check('a car whose VIN we do not hold is shown with no plate, and counted', C['0008']?.plate === null && d.unmatched === 1);
  check('a car that left the account is not shown', !C.T9);
  check('a driver of yesterday is named; one of forty days ago is not', C.T1.driver === 'Test Driver One' && C.T1.driver_id === 'd1' && C.T2.driver === null, j([C.T1.driver, C.T2.driver]));
  check('the reading keeps the car\'s own time and its age', C.T1.age_h === 1 && C.T1.fresh && !C.T2.fresh && C.T2.age_h === 30 && C.T7.read_at === null && C.T7.age_h === null && C.T7.fresh === false && C.T7.battery === null && C.T7.tyres === null, j(C.T7));
  check('the open garage visit is on the car', j(C.T4.visit) === j({ id: Number(openId), garage: 'Garage A', state: 'repair', expected_back: dubai(2) }) && C.T1.visit === null, j(C.T4.visit));
  check('both warranties, the ended one with its date and when it ended', C.T1.warranty.basic.state === 'expired' && C.T1.warranty.basic.until_day === dubai(500) && !!C.T1.warranty.basic.ended_at && C.T1.warranty.battery.state === 'active' && C.T2.warranty === null, j(C.T1.warranty));
  check('the last service: newest first, its work in a line, its cost in AED', C.T1.last_service.cost === 1260.5 && C.T1.last_service.work === 'Arm replaced, Alignment and 1 more' && C.T1.last_service.status === 'Completed', j(C.T1.last_service));
  check('alerts of the last day counted, the newest one in two plain sentences', C.T1.alerts_24h === 2 && C.T1.last_alert.text === 'Rear center safety restraint system issue. Service is required.', j(C.T1.last_alert));
}

console.log('\n3. what each car needs');
const codes = (c) => c.needs.map((n) => `${n.code}:${n.severity}`).join(' ');
{
  const hard = C.T1.needs.find((n) => n.code === 'tyre_hard');
  check('a hard tyre warning on a fresh reading: now, which tyre, how low', hard?.severity === 'now' && hard.text === 'Tyre pressure very low: front right 2.0 bar', j(hard));
  check('…dated from when this run of warnings began, not from the newest reading', Math.abs(new Date(hard.since) - new Date(ago(5))) < 60_000, hard?.since);
  check('the same warning on a reading 30 hours old raises nothing for now', !C.T2.needs.some((n) => n.severity === 'now') && C.T2.tyres.warn === 'hard', codes(C.T2));
  check('soft tyres are never a need', !d.cars.some((c) => c.needs.some((n) => /soft/.test(n.code))) && C.T3.tyres.warn === 'soft');
  const low = C.T5.needs.find((n) => n.code === 'battery_low');
  check('a battery under 15%: now, with the kilometres left', low?.severity === 'now' && /9%, about 38 km left/.test(low.text) && Math.abs(new Date(low.since) - new Date(ago(1))) < 60_000, j(low));
  check('not while it is charging', !C['0008'].needs.some((n) => n.code === 'battery_low') && C['0008'].battery.charging === true);
  const s = C.T1.needs.find((n) => n.code === 'alert_service');
  check('a warning that asks for service: soon, in Tesla\'s words, from its first day', s?.severity === 'soon' && /Service is required\.$/.test(s.text) && Math.abs(new Date(s.since) - new Date(ago(50))) < 60_000, j(s));
  check('not one from over a week ago, nor one a later service has answered', !C.T2.needs.some((n) => n.code === 'alert_service') && !C.T5.needs.some((n) => n.code === 'alert_service'), codes(C.T5));
  check('at Tesla with nothing recorded here: soon. With a visit open: nothing', C.T3.needs.some((n) => n.code === 'in_service' && n.severity === 'soon' && n.since) && !C.T4.needs.some((n) => n.code === 'in_service'), `${codes(C.T3)} | ${codes(C.T4)}`);
  check('a warranty ending in 30 days: soon, with its day. In 61 days, or ended: nothing', C.T1.needs.filter((n) => n.code === 'warranty_ending').length === 1 && /^Battery Limited Warranty ends on \d{1,2} [A-Z][a-z]{2} \d{4}$/.test(C.T1.needs.find((n) => n.code === 'warranty_ending').text) && !C.T3.needs.some((n) => n.code === 'warranty_ending'), codes(C.T1));
  check('an update waiting is information only', C.T1.needs.some((n) => n.code === 'update_waiting' && n.severity === 'info' && n.text === 'Software update waiting for Wi-Fi'));
  check('silent over three days: soon. 30 hours: not yet', C.T6.needs.some((n) => n.code === 'not_reporting' && n.text === 'No new reading for 9 days') && !C.T2.needs.some((n) => n.code === 'not_reporting'), codes(C.T6));
  check('a car first listed today that has not answered is not yet a problem', !C.T7.needs.length);
}

console.log('\n4. range and totals');
{
  check('ours where the night has learned it, on the level the car can use, with Tesla\'s beside it', C.T1.range.km === 210 && C.T1.range.basis === 'predicted' && C.T1.range.tesla_km === 264 && C.T1.range.low_km === 186 && C.T1.range.high_km === 240 && C.T1.range.samples === 7 && C.T1.battery.level === 62, j(C.T1.range));
  check('Tesla\'s where it has not, and what is missing', C.T3.range.basis === 'tesla' && C.T3.range.km === 264 && C.T3.range.why === 'Has 2 of the 5 drives between charges it needs.', j(C.T3.range));
  check('no plate, no tracker: it says so', /register/.test(C['0008'].range.why)); check('no reading, no range', C.T7.range === null);
  check('the measured error is passed on, never a word like accurate', j(d.range_check) === j({ cars: 3, stretches: 24, median_error_pct: 7.2 }) && !/accura/i.test(j(d)));
  check('the totals', j(d.totals) === j({ cars: 8, fresh: 5, stale: 2, never_answered: 1, in_service: 2, tyre_hard: 1, tyre_soft: 1, battery_low: 1, no_warranty: 1, with_needs: 4 }), j(d.totals));
  check('well connected, with the last good read', d.status === 'ok' && d.why === null && d.read_at === good);
  const { body: e } = await get('/api/tesla/fleet?fleet=egari');
  check('?fleet= narrows every row, every total, the unmatched and the check', e.cars.length === 3 && e.cars.every((c) => c.fleet_id === 'egari') && e.totals.cars === 3 && e.totals.tyre_hard === 0 && e.unmatched === 0 && e.range_check === null, j(e.totals));
  check('…and the other fleet has its own check', (await get('/api/tesla/fleet?fleet=ecosine')).body.range_check.median_error_pct === 6);
  await state('status', { status: 'refused', why: 'Tesla refused the token (HTTP 401).', at: ago(0), good_at: good });
  const f = (await get('/api/tesla/fleet')).body;
  check('a refused key: said, with the last readings and their time still there', f.status === 'refused' && /401/.test(f.why) && f.read_at === good && f.cars.length === 8);
}

console.log('\n5. one car');
{
  const { body: c } = await get('/api/tesla/car?plate=t-1');
  check('the same car as on the fleet page', c.why === null && c.car.plate === 'T1' && j(c.car.needs.map((n) => n.code)) === j(C.T1.needs.map((n) => n.code)), j(c.why));
  check('its days: lowest and highest battery, lowest tyre, worst warning', c.history.length >= 1 && c.history.every((h) => /^\d{4}-\d\d-\d\d$/.test(h.day)) && Math.min(...c.history.map((h) => h.tyre_min_bar)) === 2 && c.history[c.history.length - 1].warn === 'hard', j(c.history));
  check('the same alert twice is one line that says so', c.alerts.length === 2 && c.alerts[0].times === 2 && c.alerts[1].text === 'Unable to charge. Disconnect and retry.', j(c.alerts));
  check('services with their work, and the garage visit that covers one', c.services.length === 2 && c.services[0].garage_visit_id > 0 && c.services[0].work[0].pay_type === 'Customer pay' && c.services[1].garage_visit_id === null, j(c.services[0]));
  check('a bill in euros is not passed off as dirhams', c.services[1].total === null && c.services[1].currency === 'EUR');
  check('Superchargers: minutes, and a cost only where AED was stated', c.supercharges.length === 3 && c.supercharges[0].minutes === 30 && c.supercharges[0].cost === 50.4 && c.supercharges[1].cost === null && c.supercharges[2].cost === null, j(c.supercharges));
  check('their total says how many sessions carry no cost', j(c.supercharge_total) === j({ sessions: 3, kwh: 120, cost: 50.4, cost_unknown: 2 }), j(c.supercharge_total));
  check('no VIN in it', !/TESTCAR/.test(j(c)));
  const why = async (p) => (await get(`/api/tesla/car?plate=${p}`)).body;
  check('a car with no VIN on file says that is what is missing', (await why('N2')).car === null && /no VIN/.test((await why('N2')).why), (await why('N2')).why);
  check('another make, or one that left, is not on the account', /not on the Tesla account/.test((await why('N1')).why) && /not on the Tesla account/.test((await why('T9')).why));
  check('another fleet\'s car is not shown to a reader of one', (await get('/api/tesla/car?plate=T1&fleet=egari')).body.car === null);
  check('no plate asked for is a 400', (await get('/api/tesla/car')).status === 400);
  const g = await teslaCar(q, 'T4'); check('the garage\'s visit page can ask for the same shape', g?.visit?.id === Number(openId) && await teslaCar(q, 'NOPE') === null);
}

console.log('\n6. words, and the size of the question');
{
  check('two halves become two sentences', alertText('Unable to charge/Disconnect and retry') === 'Unable to charge. Disconnect and retry.');
  check('a slash inside a word is left alone', alertText('Speed limited to 80 km/h') === 'Speed limited to 80 km/h.' && alertText('12V/Li-ion battery low') === '12V/Li-ion battery low.');
  check('an alert with no words says so, with its code', alertText(null, 'X_9') === 'Tesla gave no words for it (X_9).' && alertText(null) === null);
  check('asks for service, or does not', ['Service is required', 'Service may be required', 'Schedule service now', 'Vehicle needs service'].every(asksService) && !['Disconnect and retry', 'Close all doors', 'Service mode is on'].some(asksService));
  /* The words are Tesla's own, from the first real reading (2026-12-25): 48 of
     75 warnings addressed to 'service-fix' told the driver what to do. Watched
     failing with the address alone. */
  const sent = (text, audiences = ['customer', 'service-fix']) => alertAsksService({ name: 'X', text, audiences });
  check('a warning the driver puts right himself asks for no garage, whoever it is addressed to', !['Unable to charge/Disconnect and retry', 'Unable to charge/Charge port door must be closed to drive',
    'Charging equipment not recognized/Try again or try different equipment', 'Automatic Emergency Braking is unavailable/Feature may be restored on next drive', 'Parking brake not set/Vehicle may be free rolling'].some((t) => sent(t)));
  check('one that needs a garage does, by its words or by its address', ['Unable to charge/Service is required', 'Parking brake functions degraded/Parking brake may not apply or release', 'Hood latch sensor requires service/Schedule service'].every((t) => sent(t))
    && alertAsksService({ text: 'Retry later. Schedule service', audiences: ['customer'] }) && !alertAsksService({ text: 'Parking brake functions degraded', audiences: ['customer'] }));
  asked = 0; await get('/api/tesla/fleet'); const few = asked;
  for (let i = 20; i < 60; i++) { await q('INSERT INTO tesla_vehicle (vin, state) VALUES ($1, \'online\')', [V(i)]); await reading(i, 1, { tyre_fl_warn: 'hard' }); }
  asked = 0; await get('/api/tesla/fleet');
  check('40 more cars cost no more queries', asked === few && few <= 10, `${few} → ${asked}`);
}

console.log('\n7. a channel that files the wrong VIN, and two facts the garage reads too');
{
  /* Uber's profile is right about all three; Yango files car 1's VIN on each,
     later. That is how Yango's column looks on production: 104 rows, 58 VINs. */
  for (const n of [71, 72, 73]) {
    await q('INSERT INTO vehicle (plate, fleet_id, make) VALUES ($1, \'ecosine\', \'Tesla\')', [`Y${n}`]);
    for (const [pf, v, h] of [['uber', V(n), 6], ['yango', V(71), 1]]) await q('INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, vin, updated_at) VALUES ($1, $2, $3, \'ecosine\', \'Tesla\', $4, $5)', [pf, `${pf}${n}`, `Y${n}`, v, ago(h)]);
    await q('INSERT INTO tesla_vehicle (vin, state) VALUES ($1, \'online\')', [V(n)]);
  }
  await reading(71, 6, { tyre_fl_warn: 'hard', tyre_fl_bar: 1.8 }); await reading(71, 4, { tyre_fl_bar: null, tyre_fr_bar: null, tyre_rl_bar: null, tyre_rr_bar: null });
  await reading(71, 1, { battery_level: 11, tyre_fl_warn: 'hard', tyre_fl_bar: 1.8 }); await reading(72, 1, { battery_level: 72 }); await reading(73, 1, { battery_level: 83 });
  await q('INSERT INTO tesla_alert (vin, name, at, text, audiences) VALUES ($1, \'S1\', $2, \'Made-up fault\', $3), ($1, \'S2\', $2, \'Tyre pressure low/Service is required\', $3)', [V(72), ago(5), ['customer', 'service-fix']]);
  const f = (await get('/api/tesla/fleet')).body.cars; const Y = f.filter((c) => /^Y7/.test(c.plate || ''));
  check('each plate once, with its own car: Yango\'s wrong VIN moves nothing', j(Y.map((c) => [c.plate, c.vin_end, c.battery.level])) === j([['Y71', '0071', 11], ['Y72', '0072', 72], ['Y73', '0073', 83]]), j(Y.map((c) => [c.plate, c.vin_end])));
  const one = await Promise.all(['Y71', 'Y72', 'Y73'].map(async (p) => (await get(`/api/tesla/car?plate=${p}`)).body.car?.vin_end));
  check('and each car\'s own page agrees', j(one) === j(['0071', '0072', '0073']), j(one));
  const need = (p, c) => Y.find((x) => x.plate === p)?.needs.find((x) => x.code === c);
  check('a warning Tesla sends to its service side is a need though its words do not say so; a tyre is not asked twice', need('Y72', 'alert_service')?.text === 'Made-up fault.', j(need('Y72', 'alert_service')));
  check('a reading with no pressures does not start the tyre warning again', Math.abs(new Date(need('Y71', 'tyre_hard')?.since) - new Date(ago(6))) < 60_000, need('Y71', 'tyre_hard')?.since);
}

{
  const m = JSON.parse(readFileSync(new URL('../api/access/manifest.json', import.meta.url), 'utf8')); const e = (p) => m.find((x) => x.path === p);
  const has = (p, cls, path) => e(p)?.fields.some((f) => f.class === cls && f.paths.includes(path));
  check('both are on the access list, money under the garage class and people under theirs', has('/api/tesla/fleet', 'GAR', 'cars[].last_service.cost') && has('/api/tesla/car', 'GAR', 'services[].total') && has('/api/tesla/car', 'GAR', 'supercharge_total') && has('/api/tesla/fleet', 'ID', 'cars[].driver') && has('/api/tesla/car', 'LOC', 'supercharges[].place'), j(e('/api/tesla/fleet')?.fields));
}

srv.close(); await db.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
