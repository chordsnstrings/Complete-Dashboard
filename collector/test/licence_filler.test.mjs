/* THE LICENCE DATE NOBODY FILED, WHOSE DATE COUNTS, AND WHICH MOBILE IS RUNG, over a real database
   (PGlite) and the whole API as it is mounted.
   ─────────────────────────────────────────────────────────────────────────
   Found 2026-12-30: the hotel channel writes 1 Jan 2026 where nobody filled the
   licence date in, and Drivers counted those 61 people among the expired. The
   page knew a filler only when it was half of ALL platforms' dates; Yango's real
   ones took it to 39%. Call rang a number from abroad for a driver whose UAE
   mobile stood on another platform. Made-up drivers and numbers only.
   REVERSIONS: see the end of the file. */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { dubaiIso } from '../src/util.js';
import { shapeBody } from '../api/access/shape.js';
import { ROLE } from '../api/public/access_model.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 900)}`); } };
const today = dubaiIso(); const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const db = new PGlite(); await applySchema(db); const q = async (t, v = []) => (await db.query(t, v)).rows;
const { port, server } = await mountAll(db); const base = `http://127.0.0.1:${port}`;
const get = async (p) => { const r = await fetch(base + p); return r.json(); };
const driver = async (id, name, accounts) => { await q('INSERT INTO driver (id, full_name) VALUES ($1, $2)', [id, name]);
  for (const [platform, ext, phone, licence = null] of accounts) { await q('INSERT INTO driver_platform_id (driver_id, platform, external_id) VALUES ($1, $2, $3)', [id, platform, ext]);
    await q("INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, phone, licence_expires) VALUES ($1, $2, 'ecosine', $3, $4, $5)", [platform, ext, name, phone, licence]); } };
/* Six hotel accounts carry the filler; thirteen real dates of Yango make it a
   third of all dates, as on production (95 of 243). */
await driver(1, 'Test Driver One', [['hotel', 'h-1', '0500000011', '2026-01-01'], ['yango', 'y-1', '+971500000001', plus(today, 400)]]);
await driver(2, 'Test Driver Two', [['hotel', 'h-2', '+971500000003', '2026-01-01']]);
await driver(5, 'Test Driver Five', [['hotel', 'h-5', '+380500000005', '2026-01-01'], ['yango', 'y-5', '0500000055', plus(today, -20)]]);
await driver(8, 'Test Driver Eight', [['hotel', 'h-8', '0500000088', '2026-01-01'], ['yango', 'y-8', '+380500000008', plus(today, 30)]]);
await driver(9, 'Test Driver Nine', [['yango', 'y-9', '+380500000009', null]]);
for (let i = 0; i < 2; i += 1) await driver(20 + i, `Hotel Only ${i}`, [['hotel', `h-2${i}`, `+97150000012${i}`, '2026-01-01']]);
for (let i = 0; i < 10; i += 1) await driver(30 + i, `Yango Only ${i}`, [['yango', `y-3${i}`, `+97150000013${i}`, plus(today, 100 + i)]]);

console.log('\n1. the Drivers page and the date nobody filed');
const dir = await get(`/api/drivers/directory?from=${plus(today, -29)}&to=${today}`); const rows = Array.isArray(dir) ? dir : dir.rows; const row = (n) => rows.find((r) => r.driver_name === n);
check('the hotel channel’s filler is known for one with real dates of Yango around it', row('Test Driver Two')?.licence_placeholder === true, row('Test Driver Two'));
check('a real date is shown before the filler, though the filler is sooner', row('Test Driver One')?.licence_placeholder === false && Number(row('Test Driver One').licence_days_left) === 400, row('Test Driver One'));
check('a licence that did run out still says so', row('Test Driver Five')?.licence_placeholder === false && Number(row('Test Driver Five').licence_days_left) === -20, row('Test Driver Five'));
check('a date of Yango is never called a filler', row('Yango Only 3')?.licence_placeholder === false && Number(row('Yango Only 3').licence_days_left) === 103, row('Yango Only 3'));

console.log('\n2. which mobile is rung');
const c = await get('/api/contacts'); const ring = (id) => c.people.find((p) => p.person_id === id)?.phone;
check('the UAE mobile and not the number from abroad, whichever was filed last', ring(5) === '+971500000055' && ring(8) === '+971500000088', [ring(5), ring(8)]);
check('a number from abroad is still given where it is the only one', ring(9) === '+380500000009', ring(9));

console.log('\n3. HR’s date before a platform’s, on every page that names one (2026-12-30)');
/* HR's list: Five renewed (Yango says expired), One lapsed (Yango says a year
   left), Two has only the filler, Nine is written down by HR twice. */
const up = (await q("INSERT INTO hr_roster_upload (sha256, export_date, export_date_from, byte_len, rows_read, uploaded_by, summary) VALUES ('test', $1, 'entered', 1, 5, 'test', '{}') RETURNING id", [today]))[0].id;
const hr = (emp, name, day, platform, ext) => q("INSERT INTO hr_roster_row (upload_id, fleet_id, employee_id, full_name, licence_expires, match_basis, matched_accounts) VALUES ($1, 'ecosine', $2, $3, $4, 'platform_id', $5::text::jsonb)", [up, emp, name, day, JSON.stringify([{ platform, ext_id: ext }])]);
await hr('E5', 'Test Driver Five', plus(today, 500), 'yango', 'y-5'); await hr('E1', 'Test Driver One', plus(today, -9), 'yango', 'y-1');
await hr('E2', 'Test Driver Two', plus(today, 77), 'hotel', 'h-2'); await hr('E9', 'Test Driver Nine', plus(today, 90), 'yango', 'y-9'); await hr('E9b', 'Test Driver Nine', plus(today, 60), 'yango', 'y-9');
for (const [i, ext] of ['y-1', 'y-5', 'y-30', 'h-20'].entries()) await q("INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, requested_at, status, price) VALUES ($1, $2, 'ecosine', $3, $4, now() - interval '2 days', 'completed', 50)", [ext[0] === 'y' ? 'yango' : 'hotel', `t${i}`, ext, { 'y-1': 'Test Driver One', 'y-5': 'Test Driver Five', 'y-30': 'Yango Only 0', 'h-20': 'Hotel Only 0' }[ext]]);
const span = `from=${plus(today, -28)}&to=${today}`;
const dir2 = await get(`/api/drivers/directory?${span}`); const at = (n) => dir2.find((r) => r.driver_name === n) || {};
const says = (r) => [String(r.licence_expires || '').slice(0, 10) || null, r.licence_days_left == null ? null : Number(r.licence_days_left), r.licence_placeholder, r.licence_source];
const is = (r, want) => JSON.stringify(says(r)) === JSON.stringify(want);
check('Drivers: a licence HR has renewed is not expired', is(at('Test Driver Five'), [plus(today, 500), 500, false, 'hr']), says(at('Test Driver Five')));
check('…and one that ran out on HR’s list is, whatever Yango says', is(at('Test Driver One'), [plus(today, -9), -9, false, 'hr']), says(at('Test Driver One')));
check('…HR’s date stands where a platform filed only the filler', is(at('Test Driver Two'), [plus(today, 77), 77, false, 'hr']), says(at('Test Driver Two')));
check('…two rows of HR for one person: the sooner date', Number(at('Test Driver Nine').licence_days_left) === 60, says(at('Test Driver Nine')));
check('…a driver who is not on HR’s list keeps the platform’s date, and the filler is no source', is(at('Yango Only 3'), [plus(today, 103), 103, false, 'platform']) && at('Hotel Only 1').licence_placeholder === true && at('Hotel Only 1').licence_source === null, [says(at('Yango Only 3')), says(at('Hotel Only 1'))]);
const comp = await get('/api/compliance/drivers'); const nExp = comp.people.filter((p) => p.licence_status === 'expired').map((p) => p.name).sort();
const dExp = dir2.filter((r) => !r.licence_placeholder && Number(r.licence_days_left ?? 1) < 0).map((r) => r.driver_name).sort();
check('Drivers and Papers due name the same people as expired', nExp.length === 1 && JSON.stringify(nExp) === JSON.stringify(dExp), [nExp, dExp]);
const eco = await get(`/api/economics/drivers?${span}`); const e = (n) => (eco.rows || []).find((r) => (r.driver_name || r.name) === n) || {};
const days = (n) => (e(n).licence_days_left == null ? null : Number(e(n).licence_days_left));
check('Driver economics says the same dates', days('Test Driver One') === -9 && days('Test Driver Five') === 500 && days('Yango Only 0') === 100, ['Test Driver One', 'Test Driver Five', 'Yango Only 0'].map(days));
check('…and no date where the only one is the filler', e('Hotel Only 0').licence_days_left === null, Object.keys(e('Hotel Only 0')).length ? days('Hotel Only 0') : (eco.rows || []).map((r) => r.driver_name || r.name));
const grp = await get(`/api/cohort/drivers?ids=y-5,y-30,h-20&${span}`); const first = (id) => { const l = (grp.rows.find((r) => r.id === id)?.compliance || []).find((x) => x.licence_expires); return l ? [Number(l.licence_days_left), l.licence_source || l.platform] : null; };
check('…and so does a group of drivers', JSON.stringify([first('y-5'), first('y-30'), first('h-20')]) === JSON.stringify([[500, 'hr'], [100, 'yango'], null]), [first('y-5'), first('y-30'), first('h-20')]);

/* HR's date may stand in these fields, so they ask for HR's class as Compliance does. */
const manifest = JSON.parse(readFileSync(new URL('../api/access/manifest.json', import.meta.url), 'utf8')); const routes = Array.isArray(manifest) ? manifest : manifest.routes;
const seen = (path, role, body) => shapeBody(structuredClone(body), routes.find((r) => r.path === path && r.method === 'GET'), ROLE[role].levels, { roles: [role] }).body;
const lic = { licence_expires: plus(today, 500), licence_days_left: 500, licence_source: 'hr' };
const read = (role) => [seen('/api/drivers/directory', role, [{ driver_name: 'T', ...lic }])[0].licence_expires, seen('/api/economics/drivers', role, { rows: [{ name: 'T', ...lic }] }).rows[0].licence_expires,
  seen('/api/cohort/drivers', role, { rows: [{ id: 'T', compliance: [lic] }] }).rows[0].compliance[0].licence_expires, seen('/api/compliance/drivers', role, { people: [{ name: 'T', ...lic }] }).people[0].licence_expires];
check('…and each role reads it as on Compliance: HR whole, Safety and Operations not at all', read('HRO').every((v) => v === lic.licence_expires) && read('SAF').every((v) => v == null) && read('OPS').every((v) => v == null) && read('MGT').every((v) => v === read('MGT')[3] && v !== lic.licence_expires), ['HRO', 'SAF', 'OPS', 'MGT'].map(read));

server.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
/* REVERSIONS, each seen to fail on 2026-12-30:
     the share measured over every platform at once → section 1, the first three
     the fold takes the soonest date whatever it is → section 1, the second and third
     contacts() without the sort → "the UAE mobile and not the number from abroad"
     licenceOf() taken out of loadDirectory → section 3, the first four and "the same people"
     taken out of api/economics_routes.js → "Driver economics says the same dates"; its filler → "the only one is the filler"
     licenceDays() keeping the last of two HR rows → "two rows of HR for one person"
     HR's date, or the filler, taken out of api/cohort_routes.js → "a group of drivers"
     the class HR taken off the three routes in api/access/manifest.json → "each role reads it as on Compliance" */
