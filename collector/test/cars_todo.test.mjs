/* WHAT CARS AND THEIR UPKEEP PUT ON THE TO DO PAGE.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), cars, 2026-12-28; api/cars_todo.js, api/upkeep_todo.js.

   Taken out one at a time and watched to fail:
     · person_id IS NULL of the first fine line     section 2: a named fine is asked for a driver
     · the car_end check of a new car               section 1: a sold car still wants its papers
     · papersDue() read as car_paper only           section 1: a registration Uber filed is asked for
     · carQuestions() in the list                   section 1: nobody is asked about a VIN
     · the fleet filter of the fines                section 3 */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { todoItems as cars } from '../api/cars_todo.js';
import { todoItems as upkeep } from '../api/upkeep_todo.js';
import { papersDue } from '../api/papers.js';
import { dubaiIso } from '../src/util.js';
import { ROLES } from '../api/public/access_model.js';
import { VIEWS } from '../api/public/menu.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
const db = new PGlite(); await applySchema(db); const { port, server } = await mountAll(db); const q = async (t, v = []) => (await db.query(t, v)).rows;
const post = async (p, b) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: 'ahsan', dry_run: false, ...b }) }); const j = await r.json(); if (r.status !== 200) throw new Error(`${p}: ${JSON.stringify(j)}`); return j; };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10); const month = `${today.slice(0, 7)}-01`; const of = (l, k) => l.find((x) => x.key === k);
const run = async (o = {}) => [...await cars(q, { today, month, ...o }), ...await upkeep(q, { today, month, ...o })];
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine Transports LLC'), ('egari', 'Egari Luxury') ON CONFLICT DO NOTHING`);

console.log('\n1. nothing to do is an empty list; new cars');
check('an empty database gives nothing', (await run()).length === 0, await run());
for (const n of [1, 2]) await post('/api/fleet/cars', { plate: `T0010${n}`, vin: `MADEUPVN00000010${n}`, make: 'Make', model: 'Model', year: '2026', fleet_id: n === 1 ? 'ecosine' : 'egari', first_day: today });
let l = await run(); check('two new cars without papers, for Operations', of(l, 'cars-new-papers').count === 2 && of(l, 'cars-new-papers').owners.join() === 'OPS' && /^2 cars added by hand have no registration or no insurance recorded\.$/.test(of(l, 'cars-new-papers').text), l);
check('and how they are held, for Finance', of(l, 'cars-new-price').count === 2 && of(l, 'cars-new-price').owners.join() === 'FIN');
const [c2] = await q(`SELECT car_id FROM car_added WHERE plate = 'T00102'`);
const cols = await q(`SELECT column_name FROM information_schema.columns WHERE table_name = 'car_end' AND is_nullable = 'NO' AND column_default IS NULL`);
const base = { car_id: c2.car_id, plate: 'T00102', kind: 'sold', reason: 'sold', why: 'sold', on_day: today, ended_on: today, last_day: today, day: today, entered_by: 'ahsan', by_whom: 'ahsan', fleet_id: 'egari' };
await q(`INSERT INTO car_end (${cols.map((x) => x.column_name).join()}) VALUES (${cols.map((_, i) => `$${i + 1}`).join()})`, cols.map((x) => base[x.column_name]));
check('a car that left wants nothing', of(await run(), 'cars-new-papers').count === 1, await run());

/* A paper a platform filed is a paper held: the same reading as Papers due. */
const [c1] = await q(`SELECT car_id FROM car_added WHERE plate = 'T00101'`); await post('/api/cars/paper', { plate: 'T00101', kind: 'insurance', valid_to: plus(today, 200), no_proof_why: 'typed for a test' });
check('with its insurance only, it still lacks a paper', of(await run(), 'cars-new-papers')?.count === 1);
await q(`INSERT INTO vehicle_document (platform, vehicle_ext_id, plate, fleet_id, doc_type, status, expires_at, updated_at) VALUES ('uber', 'v8', 'T00101', 'ecosine', 'Vehicle Registration', 'ACTIVE', now() + interval '200 days', now())`);
const due = await papersDue(q, { today }); const page = (await (await fetch(`http://127.0.0.1:${port}/api/fleet/cars`)).json()).added.find((r) => r.plate === 'T00101');
check('Uber filed the registration: neither this list nor Add a car asks for it, as Papers due does not', due.cars.find((c) => c.id === c1.car_id).papers.registration.state === 'ok' && !of(await run(), 'cars-new-papers') && page.registration === true && page.insurance === true, [await run(), page]);
await q(`DELETE FROM vehicle_document`);
await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', 'v9', 'T00101', 'ecosine', 'Make', 'Model', 2026, 'MADEUPVN000000109')`);
const ask = of(await run(), 'cars-questions'); check('a car the platforms and our list do not agree on is one line, for Operations, on the page that settles it', ask?.count === 1 && ask.owners.join() === 'OPS' && ask.href.join() === 'add-car' && /^1 question about a car/.test(ask.text) && !of(await run({ fleet: 'egari' }), 'cars-questions'), ask);
await q(`DELETE FROM vehicle_profile WHERE vehicle_ext_id = 'v9'`); check('settled, the line is gone', !of(await run(), 'cars-questions'));

console.log('\n2. fines, bills, service, kilometers, parts');
await q(`INSERT INTO vehicle_profile (platform, vehicle_ext_id, plate, fleet_id, make, model, year, vin) VALUES ('uber', 'v1', 'T00001', 'ecosine', 'Make', 'Model', 2024, 'MADEUPVN1'), ('uber', 'v2', 'T00002', 'egari', 'Make', 'Model', 2024, 'MADEUPVN2')`);
const [p] = await q(`INSERT INTO driver (full_name) VALUES ('Test Driver One') RETURNING id::int AS id`); await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id) VALUES ($1, 'uber', 'drv1')`, [p.id]);
const fine = (number, plate, more = {}) => post('/api/fines', { authority: 'RTA', number, plate, day: plus(today, -9), time: '10:10', amount: 100, reason: 'Parking', no_proof_why: 'seen on the site', ...more });
await fine('R-1', 'T00001', { pay_before: plus(today, -1) }); await fine('R-2', 'T00002'); await fine('R-3', 'T00001', { person_id: p.id, person_why: 'The driver says so' }); l = await run();
check('a fine nobody is named on goes to Operations, late when its day has passed', of(l, 'fines-no-driver').count === 2 && of(l, 'fines-no-driver').kind === 'late' && of(l, 'fines-no-driver').due === plus(today, -1) && of(l, 'fines-no-driver').owners.join() === 'OPS', l);
check('a named one waits for Finance', of(l, 'fines-to-decide').count === 1 && of(l, 'fines-to-decide').kind === 'waiting' && of(l, 'fines-to-decide').owners.join() === 'FIN', l);
const g = (await post('/api/garage/garage', { name: 'Garage A', kind: 'general' })).id; const v = (await post('/api/garage/visit', { plate: 'T00001', kind: 'maintenance', work_type: 'brakes', reason: 'noise', state: 'repair', garage_id: g })).id;
await post('/api/garage/line', { visit_id: v, work_type: 'brakes', description: 'Gearbox', parts: '60000' }); l = await run();
check('a garage bill above the limit waits for whoever may approve a cost', of(l, 'garage-bills-second')?.count === 1 && of(l, 'garage-bills-second').oldest === today, l);
await post('/api/upkeep/rule', { work_type: 'service', every_km: '10000', every_months: '12', why: 'The service book', by: 'hossam' }); await post('/api/upkeep/done', { plate: 'T00001', work_type: 'service', on_day: plus(today, -500), why: 'The old invoice' }); l = await run();
check('a late service, for Operations and the technician', of(l, 'service-late')?.count === 1 && of(l, 'service-late').owners.join() === 'OPS,TEC' && of(l, 'service-late').due < today, l);
check('cars nobody read this month', of(l, 'km-not-read').count === 3 && of(l, 'km-not-read').kind === (Number(today.slice(8)) >= 25 ? 'late' : 'waiting'), of(l, 'km-not-read'));
await post('/api/upkeep/part', { name: 'Brake pads', number: 'BP-1', work_type: 'brakes', keep_at_least: '4' }); l = await run(); check('a part to buy', of(l, 'parts-to-buy')?.count === 1);

console.log('\n3. the shape every part shares');
check('every line is whole', l.length === 8 && l.every((x) => typeof x.key === 'string' && ['late', 'waiting', 'expiring', 'today'].includes(x.kind) && x.count > 0 && Array.isArray(x.href) && /\.$/.test(x.text)), l);
check('no plate, name or amount is in the words', !l.some((x) => /T0\d|Test Driver|AED|undefined|null/.test(x.text)), l.map((x) => x.text));
const roles = new Set(ROLES.map((r) => r.code)); const pages = new Set(VIEWS.map((x) => x.id)); check('every owner is a role and every link a page', l.every((x) => x.owners.every((o) => roles.has(o)) && pages.has(x.href[0])), l.map((x) => x.href));
const e = await run({ fleet: 'egari' }); check('one fleet sees its own', of(e, 'fines-no-driver').count === 1 && !of(e, 'garage-bills-second') && !of(e, 'cars-new-papers'), e);
console.log(`\n${pass} passed, ${fail} failed`); server.close(); process.exit(fail ? 1 : 0);
