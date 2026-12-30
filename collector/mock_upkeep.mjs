/* CARS ADDED BY HAND, SERVICE DUE AND SPARE PARTS, MADE UP — the /api/fleet/cars
   and /api/upkeep addresses, for the practice server (mockapi.mjs).
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars. THE ROUTES ARE THE REAL ONES over a small made-up
   fleet in a database in memory, as mock_pay.mjs does it and for its reason: an
   answer written by hand would have to know the average price of a shelf, the
   kilometers since a reading and which rule goes first, and would drift from all
   three. It is built the first time one of these addresses is asked for.

   The plates are the practice server's own, so a car's link opens its page. The
   garage pages answer from their own made-up visits (mock_garage.mjs), so a part
   put on a car here is on the visit in this database and not on that page. */
import { dubaiDay } from './api/public/tz.js';

const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const NAMES = [['Tesla', 'Model Y', 2024], ['BYD', 'Han EV', 2023], ['Lexus', 'ES 300h', 2022], ['Toyota', 'Camry', 2024]];

async function build(plates) {
  const [{ PGlite }, { applySchema }, { pgliteTx }, facts, { fleetAddRoutes }, { upkeepRoutes }, { costRoutes }, { default: express }] = await Promise.all([import('@electric-sql/pglite'), import('./test/schema.mjs'), import('./api/tx.js'), import('./src/pay/facts.js'), import('./api/fleet_add_routes.js'), import('./api/upkeep_routes.js'), import('./api/cost_routes.js'), import('express')]);
  const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows); const today = dubaiDay();
  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error('[mock_upkeep]', e.message.slice(0, 300)); if (!res.headersSent) res.status(500).json({ error: 'server', detail: e.message.slice(0, 200) }); });
  const app = express(); app.use(express.json()); const deps = { q, wrap, tx: pgliteTx(pg), F: facts.F, W: facts.W };
  /* The cost book's own functions write the bill of a part (costTools). */
  costRoutes(app, deps); fleetAddRoutes(app, deps); upkeepRoutes(app, deps);
  await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine Transports LLC'), ('egari', 'Egari Luxury') ON CONFLICT DO NOTHING`);
  for (const [i, p] of plates.entries()) { const [make, model, year] = NAMES[i % 4]; await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', $1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`, [`v${i}`, p, i % 3 ? 'ecosine' : 'egari', make, model, year, `MADEUPVN${String(i).padStart(9, '0')}`]); }
  await q(`INSERT INTO car_day_state (day, plate, state, bookings, km) SELECT $1::date - g, p, 'worked', 5, 150 + (length(p) * 7 + g * 13) % 60 FROM unnest($2::text[]) p CROSS JOIN generate_series(1, 60) g`, [today, plates]);
  const server = app.listen(0, '127.0.0.1'); await new Promise((r) => { server.once('listening', r); }); const at = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body) => { const r = await fetch(at + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...body }) }); const x = await r.json(); if (!r.ok) console.error('[mock_upkeep]', path, x.detail); return x; };
  const [a, b, c, d, e] = plates; const made = plus(today, -40);
  await fetch(`${at}/api/fleet/cars`).then((r) => r.json());
  await post('/api/fleet/cars', { plate: 'T00077', vin: 'MADEUPVN900000077', make: 'BYD', model: 'Seal', year: 2026, color: 'White', fleet_id: 'ecosine', first_day: plus(today, -3), note: 'From the dealer' });
  for (const [plate, km, back] of [[a, '61,200', 35], [b, '48,900', 20], [c, '92,400', 50], [d, '15,300', 5]]) if (plate) await post('/api/upkeep/km', { rows: [{ plate, km, on_day: plus(today, -back) }] });
  /* The trackers' own counters (api/km_trackers.js): FMS in the Egari cars, CABMAN in
     the others. Three agree with what was read, the second car's does not. */
  const count = (plate, source, days, km) => q(`INSERT INTO telemetry_snapshot (source, plate, fleet_id, captured_at, polled_at, odometer) VALUES ($1, $2, 'ecosine', now() - make_interval(mins => $3::int), now(), $4) ON CONFLICT DO NOTHING`, [source, plate, Math.round(days * 1440) + 4, km]);
  const box = (i) => (i % 3 ? 'cabman' : 'fms'); for (const [i, km, back, off] of [[0, 61200, 35, 12], [1, 48900, 20, -2800], [2, 92400, 50, 25], [3, 15300, 5, -8]]) if (plates[i]) { await count(plates[i], box(i), back + 0.6, km + off - 60); await count(plates[i], box(i), back - 0.6, km + off + 70); }
  for (const [i, p] of plates.entries()) await count(p, box(i), 0, [68400, 50100, 101900, 16100][i] || 30000 + i * 4100);
  await post('/api/upkeep/rule', { work_type: 'service', every_km: '10000', every_months: '12', why: 'The maker\u2019s service book' }); await post('/api/upkeep/rule', { work_type: 'service', make: 'Tesla', model: 'Model Y', not_needed: true, why: 'An electric car has no oil' }); await post('/api/upkeep/rule', { work_type: 'tyres', every_km: '45000', why: 'What our tires last' });
  for (const [plate, km, back, w] of [[b, '39,500', 90, 'service'], [c, '80,100', 210, 'service'], [d, '15,000', 6, 'service'], [c, '55,000', 400, 'tyres'], [a, '20,000', 300, 'tyres']]) if (plate) await post('/api/upkeep/done', { plate, work_type: w, km, on_day: plus(today, -back), why: 'The old invoice' });
  const [g] = await q(`INSERT INTO garage (name, kind, created_by) VALUES ('Our own workshop', 'general', 'ahsan') RETURNING id`); if (e) await q(`INSERT INTO garage_visit (plate, kind, garage_id, work_type, state, in_at, opened_by) VALUES ($1, 'maintenance', $2, 'brakes', 'repair', now() - interval '1 day', 'ahsan')`, [e, g.id]);
  const part = async (o) => (await post('/api/upkeep/part', o)).id; const pads = await part({ name: 'Brake pads, front', number: 'BP-100', fits: 'Lexus ES 300h', place: 'Shelf A', keep_at_least: '4', work_type: 'brakes' }); const oil = await part({ name: 'Oil filter', number: 'OF-20', fits: 'Lexus, Toyota', place: 'Shelf B', keep_at_least: '5', work_type: 'service' }); await part({ name: 'Wiper blade', place: 'Shelf B', keep_at_least: '0', work_type: 'body' });
  await post('/api/upkeep/parts/bought', { on_day: made, bill: { supplier: { name: 'Parts shop A', kind: 'other' }, invoice_number: 'S-100', bill_date: made, total: '787.50', no_proof_why: 'made up' }, rows: [{ part_id: pads, qty: '3', net: '450', vat: '22.50' }, { part_id: oil, qty: '12', net: '300', vat: '15' }] });
  server.close(); return { app, pg, q, today };
}

let made = null;
/** One database for both files that mount on it. */
export const practiceCars = (plates) => (req, res, next) => {
  made = made || build(plates()); made.then((a) => a.app(req, res, next), (e) => { made = null; console.error('[mock_upkeep]', e.message.slice(0, 400)); res.status(500).json({ error: 'mock', detail: String(e.message).slice(0, 300) }); });
};
export function mountUpkeepMocks(app, { plates = () => ['X10001', 'X10002', 'X10003', 'X10004', 'X10005'] } = {}) {
  const real = practiceCars(plates);
  /* Named one by one, for test/mockapi.test.mjs. */
  app.get('/api/upkeep/service', real); app.get('/api/upkeep/km/trackers', real); app.get('/api/upkeep/parts', real); app.get('/api/export/car-km.xlsx', real);
  app.post(/^\/api\/upkeep(\/|$)/, real);
}
