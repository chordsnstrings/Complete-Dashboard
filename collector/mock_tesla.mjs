/* TESLA'S ANSWERS FOR THE LOCAL MOCK: /api/tesla/fleet and /api/tesla/car.
   ─────────────────────────────────────────────────────────────────────────
   Made-up cars only: no plate, VIN or person here belongs to anybody. The
   shapes are the agreed ones (CONTRACT "Tesla"), and there is one car for each
   state the pages have to word: fresh, stale, asleep, never answered, no plate
   yet, a predicted range, Tesla's range only, a hard and a soft tyre warning,
   at Tesla with and without a visit here, and a warranty ended by kilometres.
   The rest are ordinary cars, most with a soft tyre warning, because 41 of 52
   carried one when it was measured and the page has to fold that.

   `?tesla=no_token|refused|never|empty` on the page's own request answers as
   the server does when Tesla cannot be read; setMockTesla() does the same for
   a test. Times are counted back from now, so nothing here goes stale. */
import { ACTION, actionWords, argsOf } from './api/public/tesla_actions.js';

const H = 36e5;
const ago = (h) => new Date(Date.now() - h * H).toISOString();
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date(Date.now() - n * 24 * H));

let forced = null;
export const setMockTesla = (status) => { forced = status; };

const tyres = (fl, fr, rl, rr, warn = {}) => {
  const w = (k) => warn[k] || null;
  const worst = Object.values(warn).includes('hard') ? 'hard' : Object.values(warn).length ? 'soft' : null;
  return { fl: { bar: fl, warn: w('fl') }, fr: { bar: fr, warn: w('fr') }, rl: { bar: rl, warn: w('rl') }, rr: { bar: rr, warn: w('rr') }, warn: worst };
};
const predicted = (level, kmPerPct, teslaPerPct, samples) => ({ km: Math.round(level * kmPerPct), basis: 'predicted', tesla_km: Math.round(level * teslaPerPct),
  km_per_pct: kmPerPct, samples, low_km: Math.round(level * kmPerPct * 0.88), high_km: Math.round(level * kmPerPct * 1.1), why: null });
const teslaOnly = (level, per, samples) => ({ km: Math.round(level * per), basis: 'tesla', tesla_km: Math.round(level * per), km_per_pct: null, samples,
  low_km: null, high_km: null, why: samples ? `Has ${samples} of the 5 drives between charges it needs.` : 'No drive of 10% battery or more between charges seen yet.' });
const warranty = (km, d) => ({ state: 'active', until_day: d, until_km: km, ended_at: null });

/* The X plates are mock_garage.mjs's own Teslas, so a visit shown here is one
   that opens there: 104 is open at Garage C, 105 has no garage yet, and Tesla's
   service TS-77 on X10040 is the one nobody has written down. */
export function teslaRows(plates = []) {
  const P = (i) => plates[i] || `T${10001 + i}`;
  const base = { make: 'Tesla', model: 'Model Y', year: 2023, fleet_id: 'ecosine', state: 'online', in_service: false, in_service_since: null,
    open_parts: [], software: '2026.44.3', update: null, alerts_24h: 0, last_alert: null, last_service: null, needs: [], visit: null,
    warranty: { basic: warranty(80000, '2027-09-14'), battery: warranty(192000, '2031-09-14') } };
  const car = (plate, vin, driver, h, more) => ({ ...base, plate, vin_end: vin, driver, driver_id: driver ? `mock-${vin}` : null,
    locked: h == null ? null : Number(vin) % 5 !== 2, sentry: h == null ? null : Number(vin) % 4 === 0, in_seat: h == null ? null : false, inside_c: h == null ? null : 24 + (Number(vin) % 17),
    read_at: h == null ? null : ago(h), age_h: h, fresh: h != null && h <= 24, battery: null, range: null, tyres: null, ...more });
  const named = [
    /* A fresh car with a range of our own, and a tyre that is low now. */
    car(P(0), '0001', 'Driver A', 0.4, { fleet_id: 'egari', battery: { level: 62, limit: 80, range_km: 265, charging_state: 'Disconnected', charging: false },
      range: predicted(62, 3.42, 4.28, 14), tyres: tyres(2.9, 2.1, 2.8, 2.9, { fr: 'hard' }),
      alerts_24h: 2, last_alert: { at: ago(3), text: 'Tyre pressure very low. Pull over safely and check for a flat.' },
      last_service: { at: ago(60 * 24), completed_at: ago(58 * 24), place: 'Tesla Service A', status: 'Completed', work: 'Front control arm replaced', cost: 1260.5 },
      needs: [{ code: 'tyre_hard', text: 'Tyre pressure very low: front right 2.1 bar', severity: 'now', since: ago(5) }] }),
    /* Low, not charging, and a range that is only Tesla's so far. */
    car(P(1), '0002', 'Driver B', 1.2, { model: 'Model 3', year: 2022, battery: { level: 9, limit: 90, range_km: 38, charging_state: 'Disconnected', charging: false },
      range: teslaOnly(9, 4.2, 3), tyres: tyres(2.9, 2.9, 2.9, 2.9),
      needs: [{ code: 'battery_low', text: 'Battery at 9%, about 38 km left, and not charging', severity: 'now', since: ago(1.2) }] }),
    /* In a Tesla centre, and we have a visit open for it. */
    car('X10018', '0003', null, 6, { in_service: true, in_service_since: ago(52), battery: { level: 48, limit: 80, range_km: 205, charging_state: 'Disconnected', charging: false },
      range: predicted(48, 3.3, 4.27, 12), tyres: tyres(2.7, 2.7, 2.6, 2.7, { rl: 'soft' }), visit: { id: 104, garage: 'Garage C', state: 'ready', expected_back: day(0) } }),
    /* Not heard from for nine days: everything it says is nine days old. */
    car('T20001', '0004', 'Driver D', 9 * 24 + 3, { state: 'offline', year: 2024, battery: { level: 71, limit: 80, range_km: 303, charging_state: 'Charging', charging: true },
      range: predicted(71, 3.51, 4.27, 9), tyres: tyres(2.8, 2.6, 2.8, 2.8, { fr: 'soft' }), open_parts: ['boot'],
      needs: [{ code: 'not_reporting', text: 'No new reading for 9 days', severity: 'soon', since: ago(9 * 24 + 3) }] }),
    /* In a Tesla centre with nothing recorded here. */
    car('X10014', '0005', null, 11, { in_service: true, in_service_since: ago(30), battery: { level: 55, limit: 80, range_km: 236, charging_state: 'Disconnected', charging: false },
      range: predicted(55, 3.38, 4.29, 11), tyres: tyres(2.9, 2.9, 2.9, 2.9), last_alert: { at: ago(33), text: 'Service is required. Schedule a visit.' },
      needs: [{ code: 'alert_service', text: 'Service is required. Schedule a visit.', severity: 'soon', since: ago(33) },
        { code: 'in_service', text: 'Tesla has it in service. No garage visit is recorded here.', severity: 'soon', since: ago(30) }] }),
    /* Asleep, fresh, and its car warranty has ended by kilometres. */
    car('X10040', '0006', 'Driver F', 14, { state: 'asleep', year: 2022, battery: { level: 80, limit: 80, range_km: 341, charging_state: 'Complete', charging: false },
      range: predicted(80, 3.2, 4.26, 24), tyres: tyres(2.9, 2.9, 2.9, 2.8), update: { status: 'available', version: '2026.44.9' },
      warranty: { basic: { state: 'expired', until_day: day(-400), until_km: 80000, ended_at: ago(40 * 24) }, battery: warranty(192000, '2030-11-02') },
      needs: [{ code: 'update_waiting', text: 'Software update 2026.44.9 ready to install', severity: 'info', since: null }] }),
    /* On the account, never heard from. */
    car('X10030', '0007', null, null, { state: 'offline', warranty: null, software: null, visit: { id: 105, garage: null, state: 'waiting', expected_back: null },
      needs: [{ code: 'not_reporting', text: 'Has never sent a reading', severity: 'soon', since: ago(200) }] }),
    /* No plate matched yet. */
    car(null, '0008', null, 2, { fleet_id: null, battery: { level: 37, limit: 80, range_km: 158, charging_state: 'Disconnected', charging: false },
      range: { ...teslaOnly(37, 4.27, 0), why: 'Not matched to our register, so its kilometres are unknown.' }, tyres: tyres(2.9, 2.7, 2.9, 2.9, { fr: 'soft' }) }),
  ];
  const ordinary = Array.from({ length: 18 }, (_, i) => {
    const level = 30 + ((i * 13) % 60); const h = i % 6 === 5 ? 26 + i * 5 : 0.5 + i * 1.1; const soft = i % 5 !== 4;
    return car(`T${30001 + i}`, String(1001 + i), i % 3 ? `Driver ${i + 10}` : null, h, { model: i % 7 === 3 ? 'Model 3' : 'Model Y', year: 2022 + (i % 3),
      fleet_id: i % 4 ? 'ecosine' : 'egari', state: i % 4 === 2 ? 'asleep' : 'online',
      battery: { level, limit: 80, range_km: level * 4.27, charging_state: 'Disconnected', charging: false },
      range: i % 4 === 3 ? teslaOnly(level, 4.27, i % 5) : predicted(level, 3.2 + (i % 5) * 0.09, 4.27, 6 + i),
      tyres: tyres(2.9, soft ? 2.7 : 2.9, 2.9, soft && i % 3 === 0 ? 2.7 : 2.9, soft ? { fr: 'soft', ...(i % 3 === 0 ? { rr: 'soft' } : {}) } : {}),
      /* A soft tyre is a count and no need; see api/tesla_fleet_routes.js. */
      needs: [h > 72 ? { code: 'not_reporting', text: `No new reading for ${Math.floor(h / 24)} days`, severity: 'soon', since: ago(h) } : null,
        i === 1 ? { code: 'warranty_ending', text: 'Basic Vehicle Limited Warranty ends in 40 days', severity: 'soon', since: null } : null].filter(Boolean) });
  });
  return [...named, ...ordinary];
}

function fleetAnswer(plates, status) {
  const cars = status === 'never' || status === 'empty' ? [] : teslaRows(plates)
    /* When Tesla has refused us since Monday, nothing is from today. */
    .map((c) => (status && c.read_at ? { ...c, age_h: c.age_h + 96, read_at: ago(c.age_h + 96), fresh: false,
      needs: [...c.needs.filter((x) => x.severity !== 'now' && x.code !== 'not_reporting'), { code: 'not_reporting', text: `No new reading for ${Math.floor((c.age_h + 96) / 24)} days`, severity: 'soon', since: ago(c.age_h + 96) }] } : c));
  const n = (f) => cars.filter(f).length;
  const WHY = { no_token: 'No working Tesla key is saved.', refused: 'Tesla answered 401 at the last read.', error: 'Tesla answered 503 at the last read.', never: 'No reading has been stored yet.' };
  return { read_at: status === 'never' ? null : ago(status && status !== 'empty' ? 96.2 : 0.3), status: status && status !== 'empty' ? status : 'ok', why: WHY[status] || null, cars, unmatched: n((c) => !c.plate),
    range_check: status ? null : { cars: 17, stretches: 212, median_error_pct: 6.4 },
    totals: { cars: cars.length, fresh: n((c) => c.fresh), stale: n((c) => c.read_at && !c.fresh), never_answered: n((c) => !c.read_at), in_service: n((c) => c.in_service),
      tyre_hard: n((c) => c.fresh && c.tyres?.warn === 'hard'), tyre_soft: n((c) => c.fresh && c.tyres?.warn === 'soft'), battery_low: n((c) => c.needs.some((x) => x.code === 'battery_low')),
      no_warranty: n((c) => c.warranty?.basic?.state === 'expired'), with_needs: n((c) => c.needs.some((x) => x.severity !== 'info')) } };
}

function carAnswer(plates, plate) {
  const want = String(plate || '').toUpperCase().replace(/[\s-]+/g, '');
  const i = teslaRows(plates).findIndex((c) => c.plate === want);
  if (i < 0) return { car: null, why: 'This car is not on the Tesla account.', history: [], alerts: [], services: [], warranties: [], supercharges: [], supercharge_total: null };
  const c = teslaRows(plates)[i];
  if (!c.read_at) return { car: c, why: null, history: [], alerts: [], services: [], warranties: [], supercharges: [], supercharge_total: null };
  const history = Array.from({ length: 30 }, (_, k) => k).filter((k) => k % 9 !== 4 && k * 24 >= c.age_h - 24)
    .map((k) => { const lo = k ? 12 + ((k * 17 + i * 5) % 45) : Math.max(1, (c.battery?.level ?? 40) - 9); return { day: day(k), battery_min: lo, battery_max: Math.min(100, lo + 22 + ((k * 7) % 30)),
      tyre_min_bar: +(2.9 - (k < 6 ? (6 - k) * 0.1 : 0)).toFixed(2), warn: k < 2 ? c.tyres?.warn || null : null }; }).reverse();
  return { car: c, why: null, history,
    alerts: [{ at: c.last_alert?.at || ago(90), text: c.last_alert?.text || 'Tyre pressure low. Check it soon.', times: 2 },
      { at: ago(11 * 24), text: 'Washer fluid low.', times: 1 }],
    services: [{ visit_id: c.plate === 'X10040' ? 'TS-77' : `SV-${c.vin_end}-2`, at: ago(60 * 24), completed_at: ago(58 * 24), place: 'Tesla Service A', status: 'Completed',
      work: [{ description: 'Front control arm replaced', pay_type: 'Customer pay' }, { description: 'Wheel alignment', pay_type: 'Goodwill' }], total: 1260.5, currency: 'AED', garage_visit_id: null },
    { visit_id: `SV-${c.vin_end}-1`, at: ago(200 * 24), completed_at: ago(199 * 24), place: 'Tesla Service A', status: 'Completed',
      work: [{ description: '12 volt battery replaced', pay_type: 'Warranty' }], total: 0, currency: 'AED', garage_visit_id: 488 }],
    warranties: [{ type: 'basic', name: 'Basic Vehicle Limited Warranty', ...(c.warranty?.basic || {}) },
      { type: 'battery', name: 'Battery and Drive Unit Limited Warranty', ...(c.warranty?.battery || {}) }],
    supercharges: [{ at: ago(28), place: 'Supercharger A, Dubai', kwh: 41.2, cost: 53.56, minutes: 34 },
      { at: ago(75), place: 'Supercharger B, Dubai', kwh: 33.8, cost: null, minutes: 27 },
      { at: ago(130), place: 'Supercharger A, Dubai', kwh: 52.1, cost: 67.73, minutes: 41 }],
    supercharge_total: { sessions: 3, kwh: 127.1, cost: 121.29, cost_unknown: 1 } };
}

/* TESLA CONTROL (api/tesla_control_routes.js). A made-up switch and a made-up
   car: a command goes through its states as it is asked about, and what comes of
   it is decided by the plate, so a page can be shown every end there is:
   the second car is asleep, the third is being driven, the last gives no answer. */
const T = { on: true, limit: 3, by: 'owner@example.com', at: ago(30), rows: [], n: 0 };
export const setMockControl = (o) => { Object.assign(T, o); };
const whyOf = (i, c) => (!c.plate ? ['no_plate', 'It has no plate here yet, so it cannot be chosen.'] : i === 4 ? ['no_key', 'Our key is not on this car. Somebody with the car has to add it from the Tesla app.']
  : i === 5 || i === 9 ? ['signed', 'It only takes signed commands, and the signing key is with the charging company.'] : null);
const seenAt = (i) => ({ at: ago(0.01), gear: null, kmh: null, lat: 25.2 + i / 90, lng: 55.27 + i / 80, place_at: ago(0.01), place: ['Deira', 'Al Quoz', 'Jumeirah'][i % 3], battery: 62, range_km: 265, charging: 'Disconnected', limit: 80, locked: true, sentry: false, in_seat: false, open_parts: [], windows_open: false, inside_c: 24, cooling: true, km: 81234 });
const step = (r) => {
  if (r.ended_at) return r; r.asked += 1; const end = (state, said, more = {}) => Object.assign(r, { state, said, ended_at: new Date().toISOString(), ...more });
  if (r.i === 1 && !r.wake) return end('not_done', 'The car is asleep. Nothing was sent to it.');
  if (r.i === 1 && r.asked < 3) return Object.assign(r, { state: 'waking' });
  if (r.i === 3 && ACTION[r.action].parked) return end('not_done', 'The car is being driven (64 km/h). Nothing was sent to it.', { cost_usd: 0.002 });
  if (r.i === 0 && r.action === 'horn') return end('unknown', 'No answer came, so nobody knows whether it happened. Read the car before you send it again.', { cost_usd: 0.001 });
  if (r.action === 'charge_start') return end('not_done', 'No cable is in the car.', { cost_usd: 0.001, tesla_said: 'disconnected' });
  if (r.asked < 2) return Object.assign(r, { state: 'sending' });
  return end('done', ACTION[r.action].done, { cost_usd: 0.003, seen: seenAt(r.i) });
};
const rowOut = ({ i, wake, asked, ...r }) => r;
function mountControl(app, plates) {
  const cars = () => teslaRows(plates);
  const list = () => cars().map((c, i) => { const w = whyOf(i, c); return { plate: c.plate || null, vin_end: c.vin_end, fleet_id: c.fleet_id, can: !w, code: w?.[0] || null, why: w?.[1] || null, last: c.plate && i % 3 !== 1 && !w ? { ...seenAt(i), at: ago(i), place_at: ago(i) } : null }; });
  const spent = () => ({ usd: T.rows.reduce((s, r) => s + r.cost_usd, 0.12), commands: 41 + T.rows.length, wakes: 3, reads: 22 });
  app.get('/api/tesla/control', (_q, r) => { const l = list(); r.json({ on: T.on, limit_usd: T.limit, changed_by: T.by, changed_at: T.at, key: { ok: true, why: null }, spent: spent(), checked_at: ago(5), cars: l, totals: { cars: l.length, can: l.filter((x) => x.can).length } }); });
  app.post('/api/tesla/control', (q, r) => { if (typeof q.body?.on !== 'boolean') return r.status(400).json({ error: 'invalid', detail: 'Say whether control is on or off.' });
    T.on = q.body.on; if (q.body.limit_usd !== undefined) T.limit = Number(q.body.limit_usd); T.by = 'person@example.com'; T.at = new Date().toISOString(); return r.json({ ok: true, on: T.on, limit_usd: T.limit }); });
  app.get('/api/tesla/commands', (q, r) => { const l = T.rows.filter((x) => (!q.query.batch || x.batch === q.query.batch) && (!q.query.plate || x.plate === q.query.plate)); if (q.query.batch) l.forEach(step); r.json({ commands: [...l].reverse().map(rowOut) }); });
  app.post('/api/tesla/commands', (q, r) => {
    const b = q.body || {}; const a = ACTION[b.action]; const no = (s, detail) => r.status(s).json({ ok: false, error: 'invalid', detail });
    if (!a || !b.plates?.length || (b.plates.length > 1 && !a.many)) return no(400, 'That is not something that can be sent from here.');
    if (a.ask && b.agreed !== true) return no(409, a.ask); const args = argsOf(a.code, b.args); if (args.error) return no(400, args.error); if (!T.on) return no(409, 'Control is turned off. An Owner turns it on, on this page.');
    const all = list(); const batch = `00000000-0000-4000-8000-${String(T.n += 1).padStart(12, '0')}`; const rows = []; const left = [];
    for (const p of b.plates) { const i = all.findIndex((c) => c.plate === p); if (i < 0) return no(404, `${p}: not a Tesla you can choose here.`); if (!all[i].can) { left.push({ plate: p, why: all[i].why }); continue; }
      const row = { id: T.rows.length + 1, batch, plate: p, fleet_id: 'ecosine', action: a.code, words: actionWords(a.code, args.args), by: 'person@example.com', at: new Date().toISOString(), state: 'waiting', said: null, tesla_said: null, ended_at: null, cost_usd: 0, seen: null, i, wake: b.wake === true, asked: 0 }; T.rows.push(row); rows.push(row); }
    if (!rows.length) return no(409, left[0].why); return r.status(202).json({ ok: true, batch, commands: rows.map(rowOut), left_out: left });
  });
}

export function mountTeslaMocks(app, { plates = [] } = {}) {
  mountControl(app, plates);
  app.get('/api/tesla/fleet', (req, r) => r.json(fleetAnswer(plates, forced || req.query.tesla || null)));
  app.get('/api/tesla/car', (req, r) => r.json(carAnswer(plates, req.query.plate)));
}
