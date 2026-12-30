/* THE LICENCE DATE NOBODY FILED, AND WHICH MOBILE IS RUNG, over a real database
   (PGlite) and the whole API as it is mounted.
   ─────────────────────────────────────────────────────────────────────────
   Found 2026-12-30: the hotel channel writes 1 Jan 2026 where nobody filled the
   licence date in, and Drivers counted those 61 people among the expired. The
   page knew a filler only when it was half of ALL platforms' dates; Yango's real
   ones took it to 39%. Call rang a number from abroad for a driver whose UAE
   mobile stood on another platform. Made-up drivers and numbers only.
   REVERSIONS: see the end of the file. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { dubaiIso } from '../src/util.js';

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

server.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
/* REVERSIONS, each seen to fail on 2026-12-30:
     the share measured over every platform at once → section 1, the first three
     the fold takes the soonest date whatever it is → section 1, the second and third
     contacts() without the sort → "the UAE mobile and not the number from abroad" */
