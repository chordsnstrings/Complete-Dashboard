/* Which licences the findings accuse, and which they must not.
   ─────────────────────────────────────────────────────────────────────
   Measured on production 2026-12-25: 100 "licence has expired, stand the
   driver down" findings. 33 of them carried 2026-01-01, the date the hotel
   channel writes when nobody ever entered one; the guard against it measured
   its share over EVERY channel's dates, so Yango filing real ones diluted it
   to 39% and switched it off. And the rule read only the 100 oldest dates, so
   a licence running out next week was never raised. Six of the 90 real
   expiries belonged to somebody still driving; all 100 said "act today". */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { pool } from '../src/db.js';

const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
pool.query = (t, p) => db.query(t, p);
pool.connect = async () => ({ query: (t, p) => db.query(t, p), release() {} });
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
await applySchema(db);
await q(`INSERT INTO fleet (id,name) VALUES ('ecosine','Ecosine') ON CONFLICT DO NOTHING`);

const lic = (platform, id, days) => q(
  `INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, licence_expires)
   VALUES ($1,$2,'ecosine',$2,${typeof days === 'number' ? `(now() AT TIME ZONE 'Asia/Dubai')::date + ${days}` : `'${days}'::date`})`, [platform, id]);
/* 95 on the default, 148 real (110 long expired, 1 expiring next week, 37 valid): the production mix. */
for (let i = 0; i < 95; i++) await lic('hotel', `H${i}`, '2026-01-01');
for (let i = 0; i < 110; i++) await lic('yango', `Y${i}`, -(400 + i));
await lic('yango', 'SOON', 6);
for (let i = 0; i < 37; i++) await lic('yango', `V${i}`, 300 + i);
/* Y0 still drives, on the account the licence is filed under. Y1 drives on
   Uber, an account the spine holds for the same person. Y2 left. */
await q(`INSERT INTO driver (id, full_name) VALUES (901,'One Person')`);
await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('yango','Y1',901),('uber','U1',901)`);
await q(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, requested_at, status)
         VALUES ('yango','t1','ecosine','Y0',now() - interval '2 days','completed'),
                ('uber','t2','ecosine','U1',now() - interval '3 days','completed'),
                ('yango','t3','ecosine','Y2',now() - interval '200 days','completed')`);

const { computeInsights } = await import('../src/insights.js');
await computeInsights({});
const got = await q(`SELECT code, entity_id, severity, title, detail, action, refs FROM insight WHERE code LIKE 'licence%'`);
const of = (id) => got.find((r) => r.entity_id === id);

console.log('\nlicence findings: a default date accuses nobody, and nothing is cut off');
check('no finding is raised on the default date', !got.some((r) => /^H/.test(r.entity_id)), JSON.stringify(got.filter((r) => /^H/.test(r.entity_id)).length));
check('…it is reported once, as unreliable dates, naming its channel and count',
  /95 of 95 drivers on hotel carry the identical expiry 1 Jan 2026\./.test(of('all')?.detail || ''), of('all')?.detail);
check('every real expiry is raised, not the first hundred', got.filter((r) => r.code === 'licence_expired').length === 110,
  String(got.filter((r) => r.code === 'licence_expired').length));
check('…and so is the licence that runs out next week', of('SOON')?.code === 'licence_expiring', JSON.stringify(of('SOON')));
console.log('\n…and only a working driver\'s is for today');
check('a driver who drove this week on an expired licence is critical', of('Y0')?.severity === 'critical'
  && /Stand the driver down/.test(of('Y0').action), JSON.stringify(of('Y0')));
check('…also when they drove on another account of the same person', of('Y1')?.severity === 'critical', JSON.stringify(of('Y1')));
check('a driver who stopped long ago is a warning that says when they last drove', of('Y2')?.severity === 'warning'
  && /^Last drove \d{1,2} [A-Z][a-z]{2} \d{4}\./.test(of('Y2').detail) && /Not driving now/.test(of('Y2').action), JSON.stringify(of('Y2')));
check('…and one with no trip on record says so', /^No trip has ever been recorded/.test(of('Y5')?.detail || ''), of('Y5')?.detail);
/* The page ranks and labels each row by this, so it is a field and not only
   words inside a sentence. Without a driver_ext_id: that key makes the API look
   up a phone number and a photograph for the row. */
const drove = (id) => { const r = of(id)?.refs; return (typeof r === 'string' ? JSON.parse(r) : r)?.[0]; };
check('…and each finding carries the answer as a field', drove('Y0')?.drove_30d === true && drove('Y1')?.drove_30d === true
  && drove('Y2')?.drove_30d === false && /^\d{4}-\d\d-\d\d$/.test(drove('Y2')?.last_drove) && drove('Y5')?.drove_30d === false
  && drove('Y5')?.last_drove === null && drove('SOON')?.drove_30d === false, JSON.stringify([drove('Y0'), drove('Y2'), drove('Y5'), drove('SOON')]));
check('…and names no id that would fetch a phone number', !('driver_ext_id' in (drove('Y0') || {})));

/* RUN P9, 2026-12-28: the finding read the platform's date alone. A licence
   somebody typed here from the renewed card (or HR's list has as renewed) went
   on saying "stand the driver down" every night. Taken out: licenceDays() in
   src/insights.js answering nothing, and all three fail. */
console.log('\n…and a renewed licence accuses nobody');
await q(`INSERT INTO driver (id, full_name) VALUES (902,'Two Person')`); await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id) VALUES ('yango','Y0',902)`);
const typed = (person, days) => q(`INSERT INTO person_paper (person_id, kind, expires, no_proof_why, entered_by) VALUES ($1, 'licence', (now() AT TIME ZONE 'Asia/Dubai')::date + ${days}, 'Seen on the card', 'ahsan')`, [person]);
/* A finding a run no longer raises is closed by its time (api/insights_sql.js); here the table is emptied instead. */
await typed(901, 400); await typed(902, 20); await q('DELETE FROM insight'); await computeInsights({});
const again = await q(`SELECT code, entity_id, severity, title, detail, action FROM insight WHERE code LIKE 'licence%'`); const now2 = (id) => again.find((r) => r.entity_id === id);
check('typed as valid for another year: no finding for that driver', !now2('Y1'), JSON.stringify(now2('Y1')));
check('typed as valid for twenty days: it runs out, it has not expired', now2('Y0')?.code === 'licence_expiring' && /The date was typed here/.test(now2('Y0').detail), JSON.stringify(now2('Y0')));
check('nobody else changes', again.filter((r) => r.code === 'licence_expired').length === 108 && now2('SOON')?.code === 'licence_expiring', String(again.filter((r) => r.code === 'licence_expired').length));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
