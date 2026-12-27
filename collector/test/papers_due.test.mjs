/* WHO AND WHAT CAN LEGALLY WORK TODAY, on real database rules (PGlite) through
   the real routes: api/papers.js, the licences of /api/compliance/drivers, the
   exceptions, and the Action list that names the same cars.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; UI audit 2026-12-20, compliance 1 and 4.
   Made-up people and plates only. The papers' own arithmetic is also walked in
   test/car_file.test.mjs, and the page in test/car_pages.test.mjs.

   REVERSIONS, each run 2026-12-25 and seen failing as named, then put back:
     server.js sinceLast, `== null ? NaN :` out → "no days is not today" (0);
     papers.js, `|| upper(status) = 'EXPIRED'` out of the document query → the
       undated registration is on no list, here or on the Action list;
     papers.js papersToRenew, `&& !p.exception` out → the set-aside car is
       still on the Action list;
     papers.js, `&& !(c.end && c.end.on < today)` out → a sold car is asked for
       its registration;
     papers.js, the sort by end date turned round → "last year's card typed in
       does not stop a car whose card is good";
     papers.js, `left < 0` made `left <= 0` → "the car may still work" on the
       paper's last day (the review of 2026-12-25). */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { syncCars } from '../src/car_file.js';
import { refreshLifetime } from '../src/rollup.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`)); };
const pg = new PGlite(); await applySchema(pg); const q = (t, p) => pg.query(t, p).then((r) => r.rows); const m = await mountAll(pg, {});
const get = async (path) => (await m.get(`${path}${path.includes('?') ? '&' : '?'}_=${Math.random()}`)).body;
const save = async (path, body, by = 'ahsan') => { const r = await fetch(`http://127.0.0.1:${m.port}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by, dry_run: false, ...body }) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T10001','ecosine','Make','Model',2023,'MADEUPVIN1'), ('T10002','egari','Make','Model',2023,'MADEUPVIN2'), ('T10003','ecosine','Make','Model',2023,'MADEUPVIN3'), ('T10004','ecosine','Make','Model',2023,'MADEUPVIN4')`);
await q(`INSERT INTO driver (id, full_name) VALUES (1, 'Test Driver One'), (2, 'Test Driver Two')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, basis) VALUES ('uber','U-1',1,'human'), ('uber','U-2',2,'human')`);
await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, licence_expires, updated_at) VALUES ('uber','U-1','ecosine','Test Driver One',$1,now()), ('uber','U-2','egari','Test Driver Two',$2,now())`, [plus(today, -30), plus(today, -12)]);
let k = 0; const ride = (fleet, who, name, plate, d) => q(`INSERT INTO trip (platform, fleet_id, external_id, driver_ext_id, driver_name, plate, requested_at, ended_at, status, price, currency) VALUES ('uber',$1,$2,$3,$4,$5,$6,$6,'completed',50,'AED')`, [fleet, `x${k += 1}`, who, name, plate, `${d}T10:00:00+04`]);
await ride('ecosine', 'U-1', 'Test Driver One', 'T10001', plus(today, -3)); await ride('ecosine', 'U-1', 'Test Driver One', 'T10004', plus(today, -40));
const doc = (n, plate, fleet, status, to) => q(`INSERT INTO vehicle_document (platform, vehicle_ext_id, doc_type, plate, fleet_id, status, expires_at) VALUES ('uber',$1,'Vehicle Registration Form',$2,$3,$4,$5::date::timestamp AT TIME ZONE 'Asia/Dubai')`, [n, plate, fleet, status, to]);
await doc('v1', 'T10001', 'ecosine', 'EXPIRED', null); await doc('v2', 'T10002', 'egari', 'ACTIVE', plus(today, 20)); await doc('v3', 'T10003', 'ecosine', 'ACTIVE', plus(today, 200)); await doc('v4', 'T10004', 'ecosine', 'ACTIVE', plus(today, -5));
await syncCars(q); await refreshLifetime({ query: (t, p) => pg.query(t, p) });

console.log('drivers');
{
  const d = await get('/api/compliance/drivers'); const by = (n) => d.people.find((p) => p.name === n);
  check('a driver who drove three days ago says three', Number(by('Test Driver One')?.days_since_last_trip) === 3, by('Test Driver One')?.days_since_last_trip);
  check('no days is not today: a driver with no booking we can match has no number of days', by('Test Driver Two').days_since_last_trip == null, by('Test Driver Two').days_since_last_trip);
  check('both licences are past their date', by('Test Driver One').licence_status === 'expired' && by('Test Driver Two').licence_status === 'expired');
}
console.log('cars, and the Action list that must name the same ones');
const act = async () => (await get('/api/playbook')).actions?.find((a) => a.id === 'renew_documents') || null;
{
  const p = await get('/api/cars/papers'); const row = (x) => p.cars.find((c) => c.plate === x);
  check('a registration marked expired with no date stops the car, and the reason is said', row('T10001')?.may_work === false && /marks it expired and gives no date/.test(row('T10001').papers.registration.detail), row('T10001'));
  check('so does one past its date', row('T10004').may_work === false && row('T10004').papers.registration.days_left === -5, row('T10004'));
  check('two cars may not work today; one of them worked this week', p.counts.cannot_work === 2 && p.counts.worked_7 === 1, p.counts);
  check('one runs out inside the warning, one is far off', p.counts.soon === 1 && row('T10003').papers.registration.state === 'ok', p.counts);
  const a = await act(); const plates = [...new Set((a?.detail || []).map((r) => r.plate))].sort();
  check('the Action list names the same cars, the undated one too', JSON.stringify(plates) === JSON.stringify(['T10001', 'T10002', 'T10004']) && /2 cars cannot legally work today/.test(a.why), a);
}
console.log('a named exception');
{
  const day = plus(today, 20);
  check('not longer than 90 days', (await save('cars/exception', { plate: 'T10001', kind: 'registration', until_day: plus(today, 120), why: 'At the test centre' })).status === 400);
  check('not without a reason', (await save('cars/exception', { plate: 'T10001', kind: 'registration', until_day: day, why: '' })).status === 400);
  const s = await save('cars/exception', { plate: 'T10001', kind: 'registration', until_day: day, why: 'At the test centre' }); check('saved', s.status === 200, s);
  const p = await get('/api/cars/papers'); const c = p.cars.find((x) => x.plate === 'T10001'); check('the car leaves the count and keeps the reason and the name', p.counts.cannot_work === 1 && c.papers.registration.exception?.by === 'ahsan' && c.papers.registration.exception.why === 'At the test centre', c.papers.registration.exception);
  check('and leaves the Action list', !(await act()).detail.some((r) => r.plate === 'T10001'));
  const l = await save('cars/exception', { person_id: 2, until_day: day, why: 'New card is on its way' }); const e = (await get('/api/cars/papers')).licence_exceptions;
  check('a driver\u2019s licence can be set aside too, by person', l.status === 200 && e.length === 1 && String(e[0].person_id) === '2', [l, e]);
  await q(`UPDATE paper_exception SET undone_at = now(), undone_by = 'ahsan', undone_why = 'test' WHERE subject = 'car'`);
  check('taken back, the car is on the list again', (await get('/api/cars/papers')).counts.cannot_work === 2);
}
console.log('two dates for one paper');
{
  const type = (to) => save('cars/paper', { plate: 'T10002', kind: 'registration', valid_to: to, no_proof_why: 'made up for a test' }); const reg = async () => (await get('/api/cars/papers')).cars.find((c) => c.plate === 'T10002').papers.registration;
  const old = await type(plus(today, -300)); const a = await reg(); check('last year\u2019s card typed in does not stop a car whose card is good', old.status === 200 && a.state === 'soon' && a.days_left === 20 && a.source === 'uber', [old.status, a]);
  await type(plus(today, 400)); const b = await reg(); check('the renewed card decides, and says where it came from', b.state === 'ok' && b.source === 'typed' && b.days_left === 400, b);
}
console.log('a car that left us');
{
  const s = await save('cars/end', { plate: 'T10004', kind: 'returned', on_day: plus(today, -2), why: 'Given back to the leasing company' });
  const p = await get('/api/cars/papers'); check('is asked for no paper, here or on the Action list', s.status === 200 && !p.cars.some((c) => c.plate === 'T10004') && !(await act()).detail.some((r) => r.plate === 'T10004'), [s.status, s.body, p.counts]);
}
await console.log('the last day: a paper that runs out today still counts today');
{
  /* "Last day it is valid" is a day the car may work. One reading decides for
     the page, the Action list and a driver's licence: a day off by one either
     stops a good car or sends one out without cover. */
  await save('cars/paper', { plate: 'T10003', kind: 'insurance', valid_to: today, no_proof_why: 'made up for a test' });
  const p = await get('/api/cars/papers'); const c = p.cars.find((x) => x.plate === 'T10003');
  check('the car may still work, and it is on the list to renew', c.papers.insurance.state === 'soon' && c.papers.insurance.days_left === 0 && c.may_work === true && !c.stops.length, c);
  const a = await act(); const row = a.detail.find((r) => r.plate === 'T10003');
  check('the Action list has it as this week\u2019s, not as past its date', row?.days_left === 0 && row.expired === false, row);
  await q(`UPDATE driver_compliance SET licence_expires = $1 WHERE driver_ext_id = 'U-1'`, [today]);
  const one = (await get('/api/compliance/drivers')).people.find((x) => x.name === 'Test Driver One');
  check('a driver\u2019s licence is read the same way', one.licence_status !== 'expired' && one.licence_status !== 'unknown', one.licence_status);
  await save('cars/paper', { plate: 'T10002', kind: 'insurance', valid_to: plus(today, -1), no_proof_why: 'made up for a test' });
  const b = (await get('/api/cars/papers')).cars.find((x) => x.plate === 'T10002');
  check('and the day after its last day it stops the car', b.papers.insurance.state === 'expired' && b.may_work === false, b);
}
m.close?.();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
