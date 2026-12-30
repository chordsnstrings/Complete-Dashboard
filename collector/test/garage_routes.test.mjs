/* THE GARAGE'S ROUTES: what they record, what they refuse, and the sums.
   ─────────────────────────────────────────────────────────────────────────
   Over the real schema, through the real handlers (test/mount.mjs). Every
   plate, name, VIN and garage here is made up.

   The rules proved: one open visit a car; an accident says who was at fault;
   closing sets the back time and reopening clears it, both on record; a moved
   date keeps the old one; money is Postgres's to add and no lines is no cost,
   not nought; a voided row counts in no figure; a car nobody booked lately is
   off the road by the same rule the idle-car email uses; a file is what its
   bytes say it is.

   REVERSIONS (each run on 2026-12-25, each failed as named, then put back):
     garage_routes.js, noOverlap() call out of POST visit → the second visit is
       still refused, by the index, but no longer names the open one;
     garage_routes.js, `rollback: dry` → `rollback: false` → a dry run leaves
       a visit behind;
     garage_sql.js, `AND l.voided_at IS NULL` out of the visit's cost → the
       voided line is still in the cost;
     garage_sql.js, garageStanding `addDays(today, -1)` → `today` → the car
       that worked yesterday is called off the road;
     garage_routes.js, `free` reading inside the reader's fleet → the car whose
       ride was filed under the other fleet's account is called off the road;
     garage_routes.js, fileTypeOf() check out → a script named .png is kept.
   From the server review of the same day, each run the same way:
     garage_sql.js, `AND w.from_day < $2::date` out of the board's x → the car
       put back an hour after it was put out is out of service until midnight;
     garage_routes.js, the `NOT (from_day = $3 …)` out of POST out → it cannot
       be put out again that day;
     garage_routes.js, the garage_invoice update out of visit/void → the
       invoice number is locked on the voided visit;
     garage_routes.js, the kind left as it was in POST attachment → an invoice
       first sent as a photo is open to a reader without costs.
   Section 10, run on 2026-12-30: `o.today || …` always false → what was set today
     is not corrected where it stands; always true → an older reason is written over
     and its days are lost. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { fileTypeOf } from '../api/garage_routes.js';
import { garageWarranty } from '../api/garage_sql.js';
import { secureFleetScope, probeFleetScope, pgliteRunner, scopedPglite, enterFleetScope, RLS_ROLE } from '../src/fleet_scope.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };

const pg = new PGlite();
await applySchema(pg);
const q = (t, p) => pg.query(t, p).then((r) => r.rows);

/* ── the made-up fleet ───────────────────────────────────────────────── */
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const day = (ago) => new Date(Date.parse(`${today}T00:00:00Z`) - ago * 864e5).toISOString().slice(0, 10);
const at = (ago, hm = '10:00') => new Date(`${day(ago)}T${hm}:00+04:00`).toISOString();
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const CARS = [['T10001', 'ecosine'], ['T10002', 'ecosine'], ['T10003', 'ecosine'], ['T10004', 'ecosine'], ['T10005', 'ecosine'],
  ['T10006', 'ecosine'], ['T10007', 'ecosine'], ['T10009', 'egari']];
const vin = (p) => `MADEUPVIN${p}`;
for (const [p, f] of CARS) await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ($1,$2,'Make','Model',2023,$3)`, [p, f, vin(p)]);
await q(`INSERT INTO vehicle (plate, fleet_id) VALUES ('T10099','ecosine')`);          // no VIN: not on the car list
const [{ id: drv }] = await q(`INSERT INTO driver (full_name) VALUES ('Driver One') RETURNING id`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('uber','u1',$1)`, [drv]);
let k = 0;
const trip = (plate, when, o = {}) => q(`INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, distance_km)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [o.platform || 'uber', `x${k += 1}`, o.fleet || 'ecosine', plate, o.platform === 'fms' ? null : 'u1', o.platform === 'fms' ? null : 'Driver One', when, o.status || 'completed', o.km ?? 8]);
await trip('T10001', at(1)); await trip('T10001', at(9));
await trip('T10002', at(4)); await trip('T10002', at(3), { platform: 'fms' });   // a journey is not a booking
await trip('T10003', at(6)); await trip('T10004', at(20)); await trip('T10006', at(2)); await trip('T10007', at(40));
await trip('T10009', at(1), { fleet: 'ecosine' });                                 // an egari car on an ecosine account
const fix = (plate, when, o = {}) => q(`INSERT INTO telemetry_snapshot (source, fleet_id, plate, captured_at, lat, lng, speed, odometer) VALUES ($1,'ecosine',$2,$3,$4,$5,$6,$7)`,
  [o.source || 'cabman', plate, when, o.lat ?? 25.1, o.lng ?? 55.2, o.speed ?? 0, o.odo ?? null]);
await fix('T10001', hoursAgo(0.2)); await fix('T10002', hoursAgo(50)); await fix('T10003', at(5, '09:30'), { odo: 41250.4 });

let as = null;
const m = await mountAll(pg, { pre: (app) => app.use((req, _r, next) => { if (as) req.fm = as; next(); }) });
const get = m.get;
const send = async (path, body, headers = {}) => {
  const raw = Buffer.isBuffer(body);
  const r = await fetch(`http://127.0.0.1:${m.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw ? body : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const post = (path, body) => send(`/api/garage/${path}`, { by: 'ahsan', ...body });

console.log('\n1. the page before anything is recorded');
{
  const { status, body } = await get('/api/garage/off-road');
  check('it answers', status === 200, body);
  const r = Object.fromEntries(body.rows.map((x) => [x.plate, x]));
  check('a car that worked yesterday is working, not off the road', !r.T10001 && body.totals.working === 2, body.totals);
  check('every car is one or the other, and a car with no VIN is neither', body.totals.cars === 8 && body.totals.off_road + body.totals.working === 8 && !r.T10099, body.totals);
  check('since is the day after its last booking; the FMS journey after it is not a booking', r.T10002?.since === day(3) && r.T10002.days === 3 && r.T10002.why === 'no_reason', r.T10002);
  check('a car never booked has no length, not a nought', r.T10005?.since === null && r.T10005.days === null && r.T10005.last_booking_at === null, r.T10005);
  check('a tracker is reporting, silent or none', r.T10002.tracker === 'silent' && r.T10005.tracker === 'none', [r.T10002.tracker, r.T10005.tracker]);
  check('a booking filed under the other fleet still means the car worked', !r.T10009, r.T10009);
  check('it names the last driver', r.T10002.last_driver === 'Driver One' && r.T10002.last_driver_id === Number(drv));
  const ego = (await get('/api/garage/off-road?fleet=egari')).body;
  check('one fleet sees its own cars only', ego.totals.cars === 1 && ego.rows.length === 0 && ego.totals.working === 1, ego.totals);
  check('the empty lists answer', (await Promise.all(['visits', 'garages', 'people', 'repeats', 'costs', 'car?plate=T10002'].map((p) => get(`/api/garage/${p}`)))).every((x) => x.status === 200));
  const c = (await get('/api/garage/costs')).body;
  check('costs with nothing recorded are absent, not nought', c.total === null && c.vat === null && c.visits === 0 && c.without_cost === 0, c);
}

console.log('\n2. who records, and what a visit needs');
{
  const no = await send('/api/garage/visit', { plate: 'T10003', kind: 'maintenance', work_type: 'ac' });
  check('nobody named, nothing recorded', no.status === 400 && /recording/.test(no.body.detail), no);
  check('a name off the list is refused', (await send('/api/garage/visit', { plate: 'T10003', kind: 'maintenance', work_type: 'ac', by: 'someone' })).status === 400);
  const off = await post('visit', { plate: 'T10099', kind: 'maintenance', work_type: 'ac' });
  check('a car not on our list is a 404 that says so', off.status === 404 && /not on our car list/.test(off.body.detail), off);
  const acc = await post('visit', { plate: 'T10003', kind: 'accident', work_type: 'body' });
  check('an accident without a fault is refused, with what to choose', acc.status === 400 && /fault/.test(acc.body.detail), acc);
  const f = await post('visit', { plate: 'T10003', kind: 'maintenance', work_type: 'body', fault: 'at_fault' });
  check('a fault on maintenance is refused', f.status === 400 && /accident/.test(f.body.detail), f);
  check('insurance excess belongs to an accident', (await post('visit', { plate: 'T10003', kind: 'maintenance', work_type: 'excess' })).status === 400);
  check('an unknown kind of work is refused', (await post('visit', { plate: 'T10003', kind: 'maintenance', work_type: 'magic' })).status === 400);
  check('a time in the future is refused', (await post('visit', { plate: 'T10003', kind: 'maintenance', work_type: 'ac', in_at: hoursAgo(-5) })).status === 400);
  check('expected back before it went in is refused', (await post('visit', { plate: 'T10003', kind: 'maintenance', work_type: 'ac', in_at: at(5), expected_back: day(6) })).status === 400);
  check('a car of another fleet is not found for a one-fleet recorder', (await send('/api/garage/visit?fleet=egari', { by: 'ahsan', plate: 'T10003', kind: 'maintenance', work_type: 'ac' })).status === 404);
  const dry = await post('visit', { plate: 'T10003', kind: 'maintenance', work_type: 'ac', dry_run: true });
  check('a dry run answers and records nothing', dry.status === 200 && dry.body.dry_run === true && (await q('SELECT count(*)::int AS n FROM garage_visit'))[0].n === 0, dry);
  check('nothing refused left a row', (await q('SELECT count(*)::int AS n FROM garage_visit_event'))[0].n === 0);
}

console.log('\n3. a garage, and one visit from open to back');
let g1; let g2; let v1;
{
  g1 = (await post('garage', { name: 'Garage A', kind: 'general', places: [{ label: 'Gate', lat: 25.2, lng: 55.3, radius_m: 200 }] })).body.id;
  check('a second garage of the same name is refused', (await post('garage', { name: 'garage a', kind: 'general' })).status === 409);
  check('a circle of 5 m is refused', (await post('garage', { name: 'Garage X', kind: 'general', places: [{ lat: 25.2, lng: 55.3, radius_m: 5 }] })).status === 400
    && !(await get('/api/garage/garages')).body.rows.some((r) => r.name === 'Garage X'));
  g2 = (await post('garage', { name: 'Garage B', kind: 'general' })).body.id;
  const o = await post('visit', { plate: ' t 10003 ', kind: 'maintenance', work_type: 'ac', reason: 'No cold air', garage_id: g1, in_at: `${day(5)}T10:00`, expected_back: day(2) });
  v1 = o.body.id;
  check('the plate is read as every page reads it, and the visit opens', o.status === 200 && v1 > 0, o);
  const two = await post('visit', { plate: 'T10003', kind: 'maintenance', work_type: 'tyres' });
  check('a second open visit is refused and names the first', two.status === 409 && two.body.visit_id === v1 && /Garage A/.test(two.body.detail), two);
  const v = (await get(`/api/garage/visit?id=${v1}`)).body.visit;
  check('a time without a zone is Dubai’s', new Date(v.in_at).toISOString() === at(5), v.in_at);
  check('it says how long and how late', v.days === 5 && v.days_late === 2, [v.days, v.days_late]);
  check('the odometer came from the tracker, and says so', v.km_in === 41250.4 && v.km_in_from === 'tracker', [v.km_in, v.km_in_from]);
  check('no lines is no cost, not nought', v.cost === null, v.cost);
  const board = (await get('/api/garage/off-road')).body; const r = board.rows.find((x) => x.plate === 'T10003');
  check('the board puts it in the garage, late, first', r.why === 'garage' && r.visit.id === v1 && board.totals.in_garage === 1 && board.totals.late === 1 && board.rows[0].plate === 'T10003', board.totals);
  check('the board’s visit carries no cost at all', !('cost' in r.visit));
  const up = await post('visit/update', { id: v1, expected_back: day(-2), who_pays: 'company', driver_id: drv, note: 'Part ordered' });
  check('an update answers with the visit', up.status === 200 && up.body.visit.expected_back === day(-2) && up.body.visit.days_late === 0 && up.body.visit.driver === 'Driver One', up.body);
  check('the same again is refused as nothing to change', (await post('visit/update', { id: v1, expected_back: day(-2) })).status === 400);
  const ev = (await get(`/api/garage/visit?id=${v1}`)).body.events;
  const moved = ev.find((e) => e.what === 'expected_back');
  check('a moved date keeps the one it replaced', moved?.was === day(2) && moved.now === day(-2) && moved.by === 'ahsan', moved);
  const pay = ev.find((e) => e.field === 'who_pays'); const dr = ev.find((e) => e.field === 'driver_id');
  check('a payer and a driver travel in their own fields, not in was and now', pay.was === null && pay.now === null && pay.who_pays.now === 'company' && dr.now === null && dr.driver.now === 'Driver One', [pay, dr]);
  check('a back time with another state is refused', (await post('visit/update', { id: v1, state: 'parts', back_at: at(1) })).status === 400);
  check('back before it went in is refused', (await post('visit/update', { id: v1, back_at: at(7) })).status === 400);
  const c = await post('visit/update', { id: v1, back_at: at(3, '18:00') });
  check('a back time closes it', c.body.visit.state === 'back' && c.body.visit.days === 2, c.body);
  const re = await post('visit/update', { id: v1, state: 'repair' });
  check('it can be opened again: the back time goes', re.body.visit.back_at === null && re.body.visit.state === 'repair', re.body);
  const hist = (await get(`/api/garage/visit?id=${v1}`)).body.events.filter((e) => e.what === 'state');
  check('…and both are on record', hist.length === 2 && hist[1].was === 'back' && hist[1].now === 'repair' && /again/.test(hist[1].note), hist);
  const now = await post('visit/update', { id: v1, state: 'back' });
  check('back with no time is now', Math.abs(new Date(now.body.visit.back_at) - Date.now()) < 60e3);
  await post('visit/update', { id: v1, back_at: at(3, '18:00') });
}

console.log('\n4. costs, to the fils');
let v2; let l1; let inv;
{
  l1 = (await post('line', { visit_id: v1, work_type: 'ac', description: 'Compressor', parts: '0.10', labour: '0.20', vat: '0.02', warranty_months: 6 })).body.id;
  check('one line, added by Postgres', JSON.stringify((await get(`/api/garage/visit?id=${v1}`)).body.visit.cost) === '{"net":0.3,"vat":0.02,"total":0.32,"lines":1}', (await get(`/api/garage/visit?id=${v1}`)).body.visit.cost);
  check('three decimals are refused, not rounded', (await post('line', { visit_id: v1, work_type: 'ac', parts: '1.005' })).status === 400);
  check('a line with no amount is refused; nought is an amount', (await post('line', { visit_id: v1, work_type: 'ac' })).status === 400
    && (await post('line', { visit_id: v1, work_type: 'ac', parts: 0, description: 'Free check' })).status === 200);
  inv = await post('invoice', { visit_id: v1, number: 'INV-1', total_incl: '1000', invoice_date: day(3) });
  const l2 = (await post('line', { visit_id: v1, work_type: 'electrical', parts: 900, labour: 45.5, vat: 47.28, invoice_id: inv.body.id })).body.id;
  let d = (await get(`/api/garage/visit?id=${v1}`)).body;
  check('an invoice whose total is not its lines’ shows the difference', d.invoices[0].lines_total === 992.78 && d.invoices[0].difference === 7.22, d.invoices[0]);
  const bad = (await post('line', { visit_id: v1, work_type: 'body', parts: 5000 })).body.id;
  check('a void needs a reason', (await post('line/void', { id: bad, reason: '' })).status === 400);
  check('…and takes the line out of every figure', (await post('line/void', { id: bad, reason: 'Wrong car' })).status === 200
    && (await get(`/api/garage/visit?id=${v1}`)).body.visit.cost.total === 993.1, (await get(`/api/garage/visit?id=${v1}`)).body.visit.cost);
  check('…once', (await post('line/void', { id: bad, reason: 'Wrong car' })).status === 409);
  check('events say what was added, never how much', (await get(`/api/garage/visit?id=${v1}`)).body.events.filter((e) => ['line', 'invoice'].includes(e.what) || e.field === 'line').every((e) => !/\d/.test(`${e.was}${e.now}${e.note}`)));
  v2 = (await post('visit', { plate: 'T10002', kind: 'accident', work_type: 'body', fault: 'undecided', garage_id: g1, in_at: at(1) })).body.id;
  check('an accident starts waiting for papers', (await get(`/api/garage/visit?id=${v2}`)).body.visit.state === 'waiting');
  const same = await post('invoice', { visit_id: v2, number: 'inv-1' });
  check('one garage’s invoice number is recorded once, and says where', same.status === 409 && same.body.visit_id === v1, same);
  check('a visit with no garage cannot take an invoice', (await post('invoice', { visit_id: (await post('visit', { plate: 'T10007', kind: 'maintenance', work_type: 'ac', in_at: at(30), back_at: at(28) })).body.id, number: 'Z1' })).status === 400);
  check('a visit nobody priced is counted, not costed at nought', (await get(`/api/garage/costs?from=${day(60)}&to=${today}`)).body.without_cost === 2, (await get(`/api/garage/costs?from=${day(60)}&to=${today}`)).body);
  const c = (await get(`/api/garage/costs?from=${day(60)}&to=${today}`)).body;
  check('every cut of the costs adds to the total', c.total === 993.1 && ['by_car', 'by_type', 'by_garage', 'by_payer', 'by_month'].every((f) => Math.abs(c[f].reduce((a, r) => a + (r.total || 0), 0) - 993.1) < 0.001), c);
  check('a car with no cost says none', c.by_car.find((r) => r.plate === 'T10007').total === null && c.by_car.find((r) => r.plate === 'T10007').days_off === 2, c.by_car);
  await post('invoice/void', { id: inv.body.id, reason: 'Typed twice' });
  d = (await get(`/api/garage/visit?id=${v1}`)).body;
  check('voiding an invoice keeps the work it was for', d.visit.cost.total === 993.1 && d.lines.find((l) => l.id === l2).invoice_id === null && d.invoices[0].voided.reason === 'Typed twice', d.lines);
  check('its number can be typed again', (await post('invoice', { visit_id: v1, number: 'INV-1' })).status === 200);
}

console.log('\n5. the same work again');
{
  const again = (await post('visit', { plate: 'T10003', kind: 'maintenance', work_type: 'ac', garage_id: g2, in_at: at(1) })).body.id;
  const r = (await get('/api/garage/repeats')).body.rows;
  check('the second A/C repair within 90 days is a repeat, still under its warranty', r.length === 1 && r[0].plate === 'T10003' && r[0].work_type === 'ac' && r[0].days_between === 2
    && r[0].times === 2 && r[0].same_garage === false && r[0].under_warranty === true && r[0].first.cost === 0.32, r);
  check('the visit says which one it repeats', (await get(`/api/garage/visit?id=${again}`)).body.visit.repeat_of?.visit_id === v1);
  check('within one day it is not', (await get('/api/garage/repeats?days=1')).body.rows.length === 0);
  const garages = (await get('/api/garage/garages')).body.rows;
  check('the garage it came back from says so', garages.find((g) => g.id === g1).came_back === 1 && garages.find((g) => g.id === g1).median_days === 2, garages);
  check('a garage with a car in it cannot be retired', (await post('garage', { id: g2, retire: true })).status === 409);
  await post('visit/void', { id: again, reason: 'Opened by mistake' });
  await post('line', { visit_id: v1, work_type: 'ac', parts: 0 });
  const all = (await get('/api/garage/visits?state=all')).body; const shut = (await get('/api/garage/visits?state=closed')).body;
  check('a voided visit is listed under all, marked, and is in no total and no repeat', (await get('/api/garage/repeats')).body.rows.length === 0
    && all.rows.find((x) => x.id === again)?.voided.by === 'ahsan' && !shut.rows.some((x) => x.id === again) && all.totals.open === 1 && all.totals.closed === shut.rows.length && all.totals.cost === 993.1, all.totals);
  check('…is still there to read, with who and why', (await get(`/api/garage/visit?id=${again}`)).body.visit.voided?.reason === 'Opened by mistake');
  check('…and cannot be changed', (await post('visit/update', { id: again, reason: 'x' })).status === 409);
  check('an empty garage can be retired, and then takes no visit', (await post('garage', { id: g2, retire: true })).status === 200
    && (await post('visit', { plate: 'T10003', kind: 'maintenance', work_type: 'ac', garage_id: g2 })).status === 409);
  check('a warranty in km with no km to hold it to is not known', garageWarranty([{ months: null, km: 10000 }]).under === null
    && garageWarranty([{ months: null, km: 10000 }], { firstKm: 100, againKm: 20000 }).under === false && garageWarranty([]).under === null
    && garageWarranty([{ months: 6, left: 30, km: 10000 }], { firstKm: 100, againKm: 20000 }).under === false);
}

console.log('\n6. papers');
{
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
  const pdf = Buffer.from('%PDF-1.4\nmade up\n%%EOF');
  const up = (b, type, kind, visit = v1) => send(`/api/garage/attachment?visit=${visit}&kind=${kind}&name=${encodeURIComponent('a/b "x".png')}&by=ahsan`, b, { 'content-type': type });
  const a = await up(png, 'image/png', 'photo');
  check('a photograph is kept', a.status === 200 && /^[0-9a-f]{64}$/.test(a.body.sha256), a);
  check('the same one again is not kept twice', (await up(png, 'image/png', 'photo')).body.already_held === true);
  check('a script that says it is a picture is refused', (await up(Buffer.from('<script>alert(1)</script>       '), 'image/png', 'photo')).status === 400);
  check('…and so is one whose header is another type', (await up(pdf, 'image/png', 'photo')).status === 400 && fileTypeOf(pdf) === 'application/pdf' && fileTypeOf(Buffer.alloc(3)) === null);
  const big = await up(Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024 + 10)]), 'image/png', 'photo');
  check('over 5 MB is a 413 in words', big.status === 413 && big.body?.detail, big);
  const inv1 = await up(pdf, 'application/pdf', 'invoice');
  const file = (sha, visit = v1) => fetch(`http://127.0.0.1:${m.port}/api/garage/attachment?visit=${visit}&sha256=${sha}`);
  const f = await file(a.body.sha256);
  check('it comes back as it went, unsniffed and unstored', Buffer.compare(Buffer.from(await f.arrayBuffer()), png) === 0 && f.headers.get('x-content-type-options') === 'nosniff'
    && /^inline/.test(f.headers.get('content-disposition')) && /no-store/.test(f.headers.get('cache-control')));
  check('a PDF downloads', /^attachment/.test((await file(inv1.body.sha256)).headers.get('content-disposition')));
  check('a file is read through its own visit only', (await file(a.body.sha256, v2)).status === 404);
  as = { kind: 'user', user: { id: 7, email: 'reader@example.test' }, access: { caps: [] }, levels: { VEH: 'F', ID: 'F' } };
  check('an invoice needs costs; a photograph does not', (await file(inv1.body.sha256)).status === 403 && (await file(a.body.sha256)).status === 200);
  as = null;
  const [e] = await q(`SELECT expires_on > (now() + interval '4 years 11 months')::date AS y FROM garage_attachment LIMIT 1`);
  check('kept five years', e.y === true);
  await q(`UPDATE garage_attachment SET expires_on = '2020-01-01' WHERE sha256 = $1`, [a.body.sha256]);
  check('after that it is gone, and says so', (await file(a.body.sha256)).status === 410 && (await get(`/api/garage/visit?id=${v1}`)).body.attachments.find((x) => x.sha256 === a.body.sha256).gone === true);
}

console.log('\n7. responsible, out of service, written off');
{
  const [{ id: u }] = await q(`INSERT INTO access_user (email, email_norm, name, status) VALUES ('p1@example.test','p1@example.test','Person One','active') RETURNING id`);
  const p = await post('person', { plates: ['T10003', 't10004'], user_id: u, from_day: day(3) });
  check('one person for two cars', p.status === 200 && p.body.cars === 2, p);
  check('one plate wrong and none is set', (await post('person', { plates: ['T10005', 'T99999'], person: 'Person Two' })).status === 404
    && (await get('/api/garage/people')).body.rows.find((r) => r.plate === 'T10005').person === null);
  const pe = (await get('/api/garage/people')).body;
  check('the cars say who, and the list offers the account', pe.rows.find((r) => r.plate === 'T10004').person === 'Person One' && pe.people.some((x) => x.user_id === Number(u) && x.name === 'Person One'), pe.people);
  check('“other” needs its note', (await post('out', { plate: 'T10004', reason: 'other' })).status === 400);
  check('a car is put away', (await post('out', { plate: 'T10004', reason: 'for_sale', from_day: day(10) })).status === 200);
  check('…once', (await post('out', { plate: 'T10004', reason: 'held' })).status === 409);
  const r = (await get('/api/garage/off-road')).body.rows.find((x) => x.plate === 'T10004');
  check('the board gives the reason, the person and the days since it last worked', r.why === 'out_of_service' && r.out.reason === 'for_sale' && r.responsible === 'Person One' && r.since === day(19), r);
  check('brought back today, its last day out was yesterday', (await post('out/end', { plate: 'T10004' })).body.to_day === day(1));
  check('…and it needs a reason again', (await get('/api/garage/off-road')).body.rows.find((x) => x.plate === 'T10004').why === 'no_reason');
  check('nothing to end is a 404', (await post('out/end', { plate: 'T10004' })).status === 404);
  await post('visit/update', { id: v2, state: 'written_off' });
  let b = (await get('/api/garage/off-road')).body.rows.find((x) => x.plate === 'T10002');
  check('a written-off car is out of service, not a car without a reason', b.why === 'out_of_service' && b.out.note === `Written off on visit ${v2}`, b);
  await post('visit/update', { id: v2, state: 'waiting' });
  b = (await get('/api/garage/off-road')).body.rows.find((x) => x.plate === 'T10002');
  check('opened again, it is back in the garage', b.why === 'garage' && (await q(`SELECT 1 FROM car_out_of_service WHERE plate = 'T10002' AND to_day IS NULL`)).length === 0, b);
}

console.log('\n7b. put right on the same day');
{
  const row = async (p) => (await get('/api/garage/off-road')).body.rows.find((x) => x.plate === p);
  await post('out', { plate: 'T10007', reason: 'held' });
  check('put out of service today', (await row('T10007')).why === 'out_of_service');
  const e = await post('out/end', { plate: 'T10007' });
  check('working again an hour later: it is, at once and not from midnight', e.body.to_day === today && (await row('T10007')).why === 'no_reason', [e.body, (await row('T10007')).why]);
  const o = await post('out', { plate: 'T10007', reason: 'papers' });
  check('…and it can be put out again the same day, once', o.status === 200 && (await row('T10007')).out.reason === 'papers' && (await post('out', { plate: 'T10007', reason: 'held' })).status === 409, o);
  await post('out/end', { plate: 'T10007' });
  await post('out', { plate: 'T10007', reason: 'held', from_day: day(3) });
  await post('out/end', { plate: 'T10007', to_day: today });
  check('a last day out of today, said of a car out since before, still stands today', (await row('T10007')).why === 'out_of_service' && (await post('out', { plate: 'T10007', reason: 'held' })).status === 409, await row('T10007'));

  const g3 = (await post('garage', { name: 'Garage C', kind: 'general' })).body.id;
  const wrong = (await post('visit', { plate: 'T10005', kind: 'maintenance', work_type: 'ac', garage_id: g3 })).body.id;
  await post('visit/update', { id: wrong, state: 'written_off' });
  check('written off', (await row('T10005')).why === 'out_of_service');
  await post('visit/update', { id: wrong, state: 'repair' }); await post('visit/update', { id: wrong, state: 'back' });
  check('written off by mistake and back the same day: not out of service', (await row('T10005')).why === 'no_reason', await row('T10005'));

  const inv = (await post('invoice', { visit_id: wrong, number: 'C-1', total_incl: 50 })).body.id;
  await post('line', { visit_id: wrong, work_type: 'ac', parts: 50, invoice_id: inv });
  await post('visit/void', { id: wrong, reason: 'Wrong car' });
  const right = (await post('visit', { plate: 'T10006', kind: 'maintenance', work_type: 'ac', garage_id: g3, in_at: at(8), back_at: at(7) })).body.id;
  const again = await post('invoice', { visit_id: right, number: 'c-1', total_incl: 50 });
  const was = (await get(`/api/garage/visit?id=${wrong}`)).body;
  check('a visit voided for the wrong car gives its invoice number back', again.status === 200, again);
  check('…and its invoice says it was voided with it, by whom and why', was.invoices[0].voided?.by === 'ahsan' && was.invoices[0].voided.reason === 'Wrong car' && was.events.some((x) => x.what === 'voided' && x.field === 'invoice'), was.invoices);
  check('…while the money on it is in no total', (await get('/api/garage/visits?plate=T10005&state=all')).body.totals.cost === null, (await get('/api/garage/visits?plate=T10005&state=all')).body.totals);
  await post('visit/void', { id: right, reason: 'Made for this test' });

  const pdf = Buffer.from('%PDF-1.4\nanother made-up one\n%%EOF');
  const up = (kind) => send(`/api/garage/attachment?visit=${v1}&kind=${kind}&by=ahsan`, pdf, { 'content-type': 'application/pdf' });
  const sha = (await up('photo')).body.sha256; const second = await up('invoice');
  as = { kind: 'user', user: { id: 7, email: 'reader@example.test' }, access: { caps: [] }, levels: { VEH: 'F', ID: 'F' } };
  const seen = (await fetch(`http://127.0.0.1:${m.port}/api/garage/attachment?visit=${v1}&sha256=${sha}`)).status; as = null;
  check('a file sent as a photo, then as the invoice it is, is an invoice', second.body.already_held === true && seen === 403
    && (await get(`/api/garage/visit?id=${v1}`)).body.attachments.find((x) => x.sha256 === sha).kind === 'invoice', [second, seen]);
  check('…and is not opened up again by sending it as a photo', (await up('photo')).status === 409);
}

console.log('\n8. one car');
{
  const c = (await get('/api/garage/car?plate=T10003')).body;
  check('its visits, what they cost, and where it stands', c.now.state === 'no_reason' && c.visits.filter((x) => !x.voided).length === 1 && c.visits.length === 2 && c.cost.total === 993.1, c);
  check('days off are finished days without a booking, from its first', c.days_off_30 === 5 && c.days_off_why === null, [c.days_off_30, c.days_off_year]);
  const n = (await get('/api/garage/car?plate=T10005')).body;
  check('a car never booked has none to count, and says why', n.days_off_30 === null && /no booking/.test(n.days_off_why), n);
  check('a plate that is not ours is a 404', (await get('/api/garage/car?plate=T99999')).status === 404);
  as = { kind: 'user', user: { id: 7, email: 'tech@example.test' }, access: { caps: ['garage.record'] }, levels: {} };
  await send('/api/garage/visit', { plate: 'T10006', kind: 'maintenance', work_type: 'tyres', by: 'haseeb' });
  as = null;
  check('a signed-in person is the recorder, whatever the form says', (await get('/api/garage/visits?plate=T10006')).body.rows[0].opened_by === 'tech@example.test');
}

console.log('\n9. a one-fleet reader, narrowed by the database as on production');
{
  const p2 = new PGlite();
  await p2.exec(`CREATE ROLE app_user NOLOGIN; GRANT CREATE ON SCHEMA public TO app_user; CREATE ROLE ${RLS_ROLE} NOLOGIN NOINHERIT; GRANT ${RLS_ROLE} TO app_user; SET ROLE app_user;`);
  await applySchema(p2);
  const w = (t, v) => p2.query(t, v);
  for (const f of ['ecosine', 'egari']) await w(`INSERT INTO fleet (id, name) VALUES ($1,$1) ON CONFLICT DO NOTHING`, [f]);
  await w(`INSERT INTO vehicle (plate, fleet_id, vin) VALUES ('T1','egari','MADEUPVINT1'), ('T2','egari','MADEUPVINT2'), ('T3','ecosine','MADEUPVINT3')`);
  await w(`INSERT INTO trip (platform, external_id, fleet_id, plate, requested_at, status) VALUES ('uber','a','ecosine','T1',$1,'completed'), ('uber','b','egari','T2',$2,'completed')`, [at(1), at(8)]);
  await secureFleetScope({ query: w });
  const st = await probeFleetScope({ query: w }, pgliteRunner(p2));
  const h = await mountAll(scopedPglite(p2), { pre: (app) => app.use((_q, res, next) => enterFleetScope(['egari'], res, next)) });
  const b = (await h.get('/api/garage/off-road?fleet=egari')).body;
  check('its own cars, and a ride filed under the other fleet still counts as work', st.ready && b.totals.cars === 2 && b.totals.working === 1 && b.rows[0].plate === 'T2', [st.ready, b.totals]);
  check('the car page agrees', (await h.get('/api/garage/car?plate=T1&fleet=egari')).body.now.state === 'working' && (await h.get('/api/garage/car?plate=T3&fleet=egari')).status === 404);
}

console.log('\n10. the reason changed with one press (OPS, 2026-12-30)');
{
  await q(`INSERT INTO vehicle (plate, fleet_id, vin) VALUES ('T10199', 'ecosine', 'MADEUPVINT10199')`); const out = (b) => send('/api/garage/out', { plate: 'T10199', by: 'haseeb', ...b }); const rows = () => q(`SELECT to_char(from_day, 'YYYY-MM-DD') AS a, to_char(to_day, 'YYYY-MM-DD') AS z, reason, note, to_char(expected_back, 'YYYY-MM-DD') AS back, ended_by FROM car_out_of_service WHERE plate = 'T10199' ORDER BY id`);
  await out({ reason: 'papers', from_day: day(5), expected_back: day(-6) });
  check('without “instead” a second reason is still refused', (await out({ reason: 'no_driver' })).status === 409);
  check('the same reason is no change', (await out({ reason: 'papers', instead: true })).status === 409);
  check('another reason still needs its words', (await out({ reason: 'other', instead: true })).status === 400);
  const a = await out({ reason: 'no_driver', instead: true, by: 'hossam' }); let l = await rows();
  check('set today: corrected where it stands, first day and day back kept', a.status === 200 && l.length === 1 && l[0].reason === 'no_driver' && l[0].a === day(5) && l[0].z === null && l[0].back === day(-6), [a.body, l]);
  await q(`UPDATE car_out_of_service SET set_at = now() - interval '3 days' WHERE plate = 'T10199'`); const b = await out({ reason: 'other', note: 'Waits for a buyer', instead: true, by: 'hossam' }); l = await rows();
  check('set on an earlier day: true until yesterday, the new one from today', b.status === 200 && l.length === 2 && l[0].reason === 'no_driver' && l[0].z === day(1) && l[0].ended_by === 'hossam' && l[1].reason === 'other' && l[1].a === day(0) && l[1].z === null && l[1].note === 'Waits for a buyer' && l[1].back === day(-6), [b.body, l]);
  check('a car that is back already: “instead” from an old page does not put it out again', (await q(`INSERT INTO vehicle (plate, fleet_id, vin) VALUES ('T10198', 'ecosine', 'MADEUPVINT10198') RETURNING plate`)).length === 1 && (await send('/api/garage/out', { plate: 'T10198', reason: 'held', instead: true, by: 'haseeb' })).status === 409 && (await q(`SELECT count(*)::int AS n FROM car_out_of_service WHERE plate = 'T10198'`))[0].n === 0 && (await send('/api/garage/out', { plate: 'T10198', reason: 'held', by: 'haseeb' })).status === 200);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
