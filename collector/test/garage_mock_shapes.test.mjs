/* THE GARAGE'S AND TESLA'S FIXTURES AGAINST THE REAL ROUTES, key by key and at
   every depth. The browser suites draw the pages from mock_garage.mjs and
   mock_tesla.mjs, so a key only the fixture has is a cell that is filled in
   the test and empty in the office, and a key only the server has is a figure
   no page was ever drawn with. test/mockapi.test.mjs compares one level of a
   fleet with no visit; this opens visits, closes one and stores Tesla readings,
   and compares both ways. Made-up cars only.

   REVERSION, run 2026-12-25: a key added to the fixture's off-road row, and one
   taken from its visit, each fail the route they are on. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { app as mock } from '../mockapi.mjs';
import { today, addDays } from '../api/public/garage_ui.js';
import { DOCS, book } from './garage_history_sheets.mjs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows);
const at = (ago, hm = '10:00') => new Date(`${addDays(today(), -ago)}T${hm}:00+04:00`).toISOString();
const VIN = (p) => `MADEUPVIN00${p}`; const P = ['T20001', 'T20002', 'T20003', 'T20004', 'T20005'];
for (const p of P) await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1,'ecosine','Tesla','Model Y',2023,$2)`, [p, VIN(p)]);
const [{ id: drv }] = await q(`INSERT INTO driver (full_name) VALUES ('Driver One') RETURNING id`); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('uber','u1',$1)`, [drv]);
for (const [i, p] of P.entries()) await q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, distance_km) VALUES ('uber',$1,'ecosine',$2,'u1','Driver One',$3,'completed',9)`, [`t${i}`, p, at(3 + i)]);
/* One Tesla with everything Tesla can say, one that never answered. */
await q(`INSERT INTO tesla_vehicle (vin, state, in_service, in_service_since, listed, first_seen) VALUES ($1,'asleep',true,$3,true,$4), ($2,'offline',false,null,true,$4)`, [VIN(P[0]), VIN(P[1]), at(2), at(20)]);
await q(`INSERT INTO tesla_reading (vin, read_at, battery_level, usable_battery_level, battery_range_km, charging_state, charge_limit, tyre_fl_bar, tyre_fr_bar, tyre_rl_bar, tyre_rr_bar, tyre_fr_warn, open_parts, software, update_status, update_version)
  VALUES ($1, now() - interval '2 hours', 62, 60, 264.2, 'Disconnected', 80, 2.9, 2.0, 2.9, 2.9, 'hard', '{}', '2026.44.3', 'available', '2026.44.9')`, [VIN(P[0])]);
await q(`INSERT INTO tesla_alert (vin, name, at, text) VALUES ($1,'A1', now() - interval '3 hours', 'Rear restraint issue/Service is required')`, [VIN(P[0])]);
await q(`INSERT INTO tesla_service_visit (visit_id, vin, status, checked_in_at, completed_at, place, currency, total, work) VALUES ('901',$1,'delivered',$2,$3,'Test Centre','AED',1260.5,$4)`, [VIN(P[0]), at(40), at(38), JSON.stringify([{ code: '1', description: 'Arm replaced', pay_type: 'customer_pay' }])]);
await q(`INSERT INTO tesla_warranty (vin, type, name, state, until_day, until_km) VALUES ($1,'NEW_MFG_WARRANTY','Basic','active',$2,80000), ($1,'BATTERY_WARRANTY','Battery','active',$2,192000)`, [VIN(P[0]), addDays(today(), 400)]);
await q(`INSERT INTO tesla_supercharge (session_id, vin, started_at, stopped_at, place, kwh, currency, cost_incl_vat) VALUES ('s1',$1,$2,$3,'Test Hub',40,'AED',50.4)`, [VIN(P[0]), at(5), at(5, '10:30')]);
await q(`INSERT INTO source_state (source, fleet_id, key, value) VALUES ('tesla','-','status',$1), ('tesla','-','range',$2)`, [JSON.stringify({ status: 'ok', why: null, at: at(0, '00:01'), good_at: at(0, '00:01') }), JSON.stringify({ cars: {}, check: { cars: 3, stretches: 24, median_error_pct: 7.2 } })]);

const real = await mountAll(pg); const srv = mock.listen(0); await new Promise((r) => srv.once('listening', r));
const R = `http://127.0.0.1:${real.port}`; const M = `http://127.0.0.1:${srv.address().port}`;
const post = async (p, b) => { const r = await fetch(R + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', ...b }) }); const j = await r.json(); if (r.status !== 200) check(`seeding ${p}`, false, j.detail); return j; };
const g = await post('/api/garage/garage', { name: 'Garage A', kind: 'mechanical', contact_name: 'Desk', places: [{ label: 'Yard', lat: 25.1, lng: 55.2, radius_m: 150 }] });
const old = await post('/api/garage/visit', { plate: P[2], kind: 'maintenance', work_type: 'brakes', garage_id: g.id, in_at: at(41), back_at: at(40) });
await post('/api/garage/line', { visit_id: old.id, work_type: 'brakes', description: 'Pads', parts: 100, labour: 50, vat: 7.5, warranty_months: 3 });
const now = await post('/api/garage/visit', { plate: P[2], kind: 'maintenance', work_type: 'brakes', garage_id: g.id, in_at: at(2) });
const inv = await post('/api/garage/invoice', { visit_id: now.id, number: 'T-1', invoice_date: today(), total_incl: 105 });
await post('/api/garage/line', { visit_id: now.id, work_type: 'brakes', description: 'Pads', parts: 80, labour: 20, vat: 5, invoice_id: inv.id });
await fetch(`${R}/api/garage/attachment?visit=${now.id}&kind=photo&name=a.pdf&by=ahsan`, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: Buffer.from('%PDF-1.4 made up file') });
await post('/api/garage/person', { plate: P[2], person: 'Keeper A' }); await post('/api/garage/out', { plate: P[3], reason: 'papers', from_day: addDays(today(), -1) });
const crash = await post('/api/garage/visit', { plate: P[4], kind: 'accident', work_type: 'body', fault: 'undecided', driver_id: drv, in_at: at(1) });
await post('/api/garage/visit/void', { id: crash.id, reason: 'Opened twice' });
/* One accident with everything on it (api/accident_routes.js). */
const acc = await post('/api/accidents/record', { plate: P[1], happened_at: `${addDays(today(), -10)}T10:00`, place: 'A road', fault: 'at_fault', person_id: drv, police_report: 'P-1' });
const body = await post('/api/garage/visit', { plate: P[1], kind: 'accident', work_type: 'body', garage_id: g.id, in_at: at(9), accident_id: acc.id }); await post('/api/garage/line', { visit_id: body.id, work_type: 'body', description: 'Door', parts: 1000, labour: 200, vat: 60 });
await post('/api/accidents/claim', { id: acc.id, insurer: 'Insurer A', whose: 'ours', asked: '1000', agreed: '900' }); await post('/api/accidents/received', { id: acc.id, amount: '400', on: today(), reference: 'R1', no_proof_why: 'made up' }); await post('/api/accidents/share', { id: acc.id, amount: '100', why: 'made up' });
await fetch(`${R}/api/accidents/attachment?accident=${acc.id}&kind=photo&name=a.pdf&by=ahsan`, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: Buffer.from('%PDF-1.4 another made up file') });

/* The old records (api/garage_history_routes.js): the same made-up file loaded
   into both, so the file step, the reading, the save and the list compare. */
const wb = await book([['Documents', DOCS]]);
const load = (base, about) => fetch(`${base}/api/garage/history?${new URLSearchParams({ about: JSON.stringify({ by: 'ahsan', name: 'a.xlsx', kind: 'invoices', payments: ['R0004'], replaced: [{ old: 'R0005', by: 'R0006' }], ...about }) })}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: wb }).then((r) => r.json());
const STEPS = [['choosing the file', {}], ['reading it', { map: { order: 'dmy' }, step: 'read' }], ['saving it', { map: { order: 'dmy' }, stated_count: 7, stated_total: 2286.03, undated_day: '2026-02-01', dry_run: false }]];
const loaded = []; for (const [what, about] of STEPS) loaded.push([what, await load(R, about), await load(M, about)]);

/* Every key at every depth, a list's rows folded into one, null where only null
   was seen: a null says nothing of what is inside it, so it is not compared. */
function keysOf(v, path = '', out = new Map()) {
  if (Array.isArray(v)) { if (v.length) v.forEach((x) => keysOf(x, `${path}[]`, out)); return out; }
  if (v && typeof v === 'object') { if (!out.has(path)) out.set(path, new Set()); for (const [k, x] of Object.entries(v)) { out.get(path).add(k); keysOf(x, path ? `${path}.${k}` : k, out); } }
  return out;
}
const PAIRS = [
  ['/api/garage/off-road'], ['/api/garage/visits?state=all'], [`/api/garage/visit?id=${now.id}`, '/api/garage/visit?id=101'], [`/api/garage/visit?id=${now.id}`, '/api/garage/visit?id=90'], [`/api/garage/visit?id=${crash.id}`, '/api/garage/visit?id=95'],
  ['/api/garage/garages'], ['/api/garage/people'], ['/api/garage/repeats?days=90'], ['/api/garage/costs'], [`/api/garage/car?plate=${P[2]}`, '/api/garage/car?plate=X10002'],
  ['/api/accidents'], [`/api/accidents/one?id=${acc.id}`, '/api/accidents/one?id=1'],
  ['/api/tesla/fleet'], [`/api/tesla/car?plate=${P[0]}`, '/api/tesla/car?plate=X10014'],
];
PAIRS.push(['/api/garage/history'], ['/api/garage/visits?state=history']);
const compare = (name, x, y) => {
  const kr = keysOf(x); const km = keysOf(y); const off = [];
  for (const [p, s] of kr) if (km.has(p)) { const miss = [...s].filter((k) => !km.get(p).has(k)); const more = [...km.get(p)].filter((k) => !s.has(k)); if (miss.length) off.push(`${p || 'top'}: fixture lacks ${miss}`); if (more.length) off.push(`${p || 'top'}: only the fixture has ${more}`); }
  check(name, kr.size > 1 && !off.length, `\n      ${off.join('\n      ')}`);
};
for (const [what, x, y] of loaded) compare(`the old records, ${what}, is the server's own shape`, x, y);
for (const [a, b = a] of PAIRS) {
  const [x, y] = await Promise.all([fetch(R + a).then((r) => r.json()), fetch(M + b).then((r) => r.json())]);
  compare(`${a.replace(/=(\d+|T\d+)$/, '')} is the server's own shape${b.includes('95') ? ' (a cancelled accident)' : ''}`, x, y);
}
srv.close(); await real.close?.(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
