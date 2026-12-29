/* THE APP TRUE FOR EVERY ROLE, the server's part (docs/RUN-PLAN.md, ROLES).
   ─────────────────────────────────────────────────────────────────────────
   Tried as each role on a practice copy, 2026-12-28: Safety read "nobody holds
   an expired licence" while 28 did; Operations opened a car page that broke;
   the pay run sent Finance to a queue the second check refused it; and none of
   the seven lists people work from could leave the screen. This holds what the
   server now decides or sends so that a page can say the true thing. The pages
   themselves are in test/roles_page.test.mjs.

   Taken out 2026-12-28, each watched to fail: `shownTo` in shape.js (1);
   paperState counting a passed date as fine (1); `id_card` named emirates_id
   again, which the gate blanks (1); car.net_revenue (2); cost.record in
   deciderOf (3); /api/driver-page off the NEVER list (3); the no-driver filter
   and its count (4); worth_why in the sale check (5); tabName (6); the whole `value` of
   /api/unauthorized/attributed under money again. */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { lookupEntry } from '../api/access/manifest.js';
import { ROLE, cannotSentence } from '../api/public/access_model.js';
import { shapeBody, liftForRoles, subjectsFor } from '../api/access/shape.js';
import { paperState, driverPapers, countPapers } from '../api/driver_papers.js';
import { deciderOf } from '../api/charging_routes.js';
import { NEVER } from '../api/cache.js';
import { buildListWorkbook, tabName } from '../api/list_workbook.js';
import { clearPersonMapCache } from '../api/person_map.js';

let pass = 0; let fail = 0;
const check = (n, ok, x = '') => { if (ok) { pass += 1; console.log(`  ✓ ${n}`); } else { fail += 1; console.log(`  ✗ ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); } };
/** What `role` is sent of `body` on this address: the gate's own shaping. */
const as = (role, m, p, body) => { const e = lookupEntry(m, p); const L = liftForRoles({ ...ROLE[role].levels }, e, [role]); return shapeBody(structuredClone(body), e, L, { roles: [role] }); };
const opens = (role, m, p) => { const e = lookupEntry(m, p); return subjectsFor(e, [role]).some((c) => ['M', 'F'].includes(ROLE[role].levels[c])); };

const db = new PGlite(); await applySchema(db);
const q = async (t, v = []) => (await db.query(t, v)).rows;
const DAY = (n) => `(now() AT TIME ZONE 'Asia/Dubai')::date + (${n})`;
for (const [n, days] of [[1, -3], [2, 10], [3, 400], [4, null]]) {
  await q(`INSERT INTO driver (id, fleet_id, full_name) VALUES ($1, 'ecosine', $2)`, [900 + n, `Test Driver ${n}`]);
  await q(`INSERT INTO driver_platform_id (platform, external_id, driver_id, display_name, basis) VALUES ('uber', $1, $2, $3, 'reviewed')`, [`u-90${n}`, 900 + n, `Test Driver ${n}`]);
  await q(`INSERT INTO driver_compliance (platform, driver_ext_id, fleet_id, full_name, licence_no, licence_expires, state) VALUES ('uber', $1, 'ecosine', $2, $3, ${days == null ? 'NULL' : DAY(days)}, 'active')`, [`u-90${n}`, `Test Driver ${n}`, `MADEUP-${n}`]);
}
const trip = (id, more) => { const t = { driver: 'u-901', name: 'Test Driver 1', status: 'completed', platform: 'uber', ago: '2 hours', ...more }; return q(`INSERT INTO trip (platform, external_id, fleet_id, driver_ext_id, driver_name, plate, requested_at, status, payment_type, price, currency, raw) VALUES ($1, $2, 'ecosine', $3, $4, 'T00077', now() - $5::interval, $6, 'card', 50, 'AED', '{}'::jsonb)`, [t.platform, id, t.driver, t.name, t.ago, t.status]); };
await trip('named'); await trip('nobody-1', { driver: null, name: null }); await trip('nobody-2', { driver: null, name: null, platform: 'bolt' });
await trip('nobody-off', { driver: null, name: null, status: 'cancelled' }); await trip('nobody-on', { driver: null, name: null, ago: '30 days' });
clearPersonMapCache();
const { port, server } = await mountAll(db); const base = `http://127.0.0.1:${port}`;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json().catch(() => null) }; };
const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };

console.log('\n1. where each driver’s papers stand, decided before anything is hidden');
check('past its date, inside the warning with the days, later, and no date', JSON.stringify([-1, 0, 45, 46, null].map(paperState)) === JSON.stringify([{ state: 'expired' }, { state: 'soon', days: 0 }, { state: 'soon', days: 45 }, { state: 'ok' }, { state: 'none' }]), [-1, 0, 45, 46, null].map(paperState));
const hrRow = { licence_status: 'dated', days_left: 5, hr: { documents: { emirates_id: { days_left: -2 }, visa: { days_left: 300 } } } };
check('the other papers come from HR’s list', JSON.stringify(driverPapers(hrRow)) === JSON.stringify({ licence: { state: 'soon', days: 5 }, id_card: { state: 'expired' }, visa: { state: 'ok' }, passport: { state: 'none' }, rta_permit: { state: 'none' } }), driverPapers(hrRow));
check('a licence nobody can check is not recorded, whatever the days say', driverPapers({ licence_status: 'unknown', days_left: 90 }).licence.state === 'none');
const papers = (await get('/api/compliance/drivers')).body; const mine = papers.people.filter((p) => /^Test Driver/.test(p.name || p.full_name || ''));
const lic = (b) => (b.papers_by_kind || []).find((k) => k.kind === 'licence');
check('the address counts them: one of each', JSON.stringify([lic(papers).expired, lic(papers).soon, lic(papers).ok, lic(papers).none]) === '[1,1,1,1]' && mine.length === 4, lic(papers));
check('and the counts are the rows’ own', JSON.stringify(countPapers(papers.people)) === JSON.stringify(papers.papers_by_kind));
{
  /* The kilometers sat in one object with the money, so the whole object was
     left out and the page said that no distance had been measured. */
  const v = as('SAF', 'GET', '/api/unauthorized/attributed', { rows: [], value: { aed_per_km: 3, basis: 'made up', km: 41.5, forgone_aed: 124.5 } }).body?.value;
  check('Safety reads the distance under the unauthorized trips, and no money', v?.km === 41.5 && v.forgone_aed == null && v.aed_per_km == null && v.basis == null, v);
}
for (const role of ['SAF', 'OPS', 'DSP', 'MGT']) {
  const { body } = as(role, 'GET', '/api/compliance/drivers', papers); const text = JSON.stringify(body);
  check(`${role} is sent the state of every paper and the counts`, lic(body)?.expired === 1 && body.people.filter((p) => p.papers?.licence?.state === 'expired').length === 1 && body.people.every((p) => p.papers?.id_card), lic(body));
  const dates = body.people.concat(body.people.flatMap((p) => p.accounts || [])).flatMap((p) => [p.licence_expires, p.licence_no, p.platform_licence_expires]).filter((v) => v && !/^•+/.test(String(v)));
  check(`…and no number or date of one`, !/MADEUP-/.test(text) && !dates.some((v) => /^\d{4}-\d\d-\d\d/.test(String(v))), dates.slice(0, 3));
}
{ const { body } = as('HRO', 'GET', '/api/compliance/drivers', papers); check('HR keeps the dates', body.people.some((p) => /^\d{4}-/.test(String(p.licence_expires))) && lic(body).expired === 1); }
for (const role of ['TEC', 'FIN', 'CLK']) { const { body } = as(role, 'GET', '/api/compliance/drivers', papers); check(`${role} is sent neither`, body.papers_by_kind == null && (body.people || []).every((p) => p.papers == null)); }

console.log('\n2. the car page without the costs');
{
  const car = { plate: 'T00077', net_revenue: 100, revenue: { net: 100 }, lines: [{ key: 'net', value: 100 }, { key: 'insurance', value: -40 }], so_far: 60 };
  for (const role of ['OPS', 'ANL']) { const { body } = as(role, 'GET', '/api/cars/statement', { car }); check(`${role} is sent what the car brought in and none of its costs`, body.car.net_revenue === 100 && body.car.lines == null && !JSON.stringify(body).includes('-40'), body); }
  check('Finance is sent both', as('FIN', 'GET', '/api/cars/statement', { car }).body.car.lines.length === 2);
  const src = readFileSync(new URL('../api/car_statement.js', import.meta.url), 'utf8');
  check('and the statement carries it', /net_revenue: /.test(src));
}

console.log('\n3. who may, and what is read again');
{
  const req = (role) => ({ fm: { kind: 'user', user: { email: 'made@up.invalid' }, access: { caps: ROLE[role].caps } } });
  check('Finance and HR say whose a charging wallet is', deciderOf(req('FIN')).by && deciderOf(req('HRO')).by, deciderOf(req('FIN')));
  check('Operations does not, and is told who does', deciderOf(req('OPS')).status === 403 && /Finance manager/.test(deciderOf(req('OPS')).detail));
  check('Finance reads why a wallet is suggested', as('FIN', 'GET', '/api/charging/review', { review: [{ reason: 'made up' }] }).body.review[0].reason === 'made up');
  const gone = { stopped_last_month: [{ name: 'Test Driver 1', lifetime_bookings: 40, first_month: '2026-01' }], started_last_month: [] };
  const hr = as('HRO', 'GET', '/api/retention', gone).body.stopped_last_month[0];
  check('HR opens joiners and leavers, without the bookings', opens('HRO', 'GET', '/api/retention') && hr.name === 'Test Driver 1' && hr.first_month === '2026-01' && hr.lifetime_bookings == null, hr);
  for (const p of ['/api/driver-questions', '/api/driver-page']) check(`${p} is read again after a save`, NEVER.some((n) => p.startsWith(n)));
  check('a refusal keeps a name’s capitals and has no code in it', cannotSentence(['hr.import']).includes('HR export') && !/[a-z]+\.[a-z]+[^ ]/.test(cannotSentence(['garage.record']).replace(/\.$/, '')), cannotSentence(['hr.import']));
}

console.log('\n4. bookings that name no driver');
{
  const all = (await get('/api/trips/list?days=7&limit=50')).body; const none = (await get('/api/trips/list?days=7&limit=50&named=none')).body;
  check('the filter keeps the bookings with nobody on them', none.total === 3 && none.rows.every((r) => !r.driver_name && !r.driver_ext_id) && all.total === 4, { none: none.total, all: all.total });
  check('the count is of finished ones in these dates, by channel', all.no_driver?.n === 2 && JSON.stringify(all.no_driver.by_channel.map((c) => [c.platform, c.n]).sort()) === '[["bolt",1],["uber",1]]', all.no_driver);
  check('and does not change with the filter', JSON.stringify(none.no_driver) === JSON.stringify(all.no_driver), none.no_driver);
}

console.log('\n5. what is missing before a car is sold');
{
  await q(`INSERT INTO vehicle (plate, fleet_id, make, model, year, vin) VALUES ('T00078', 'ecosine', 'Make', 'Model', 2023, 'MADEUPVIN00000078')`);
  const y = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10); const day = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);
  const car = (path, body) => post(`/api/cars/${path}`, { by: 'ahsan', no_proof_why: 'made up', dry_run: false, plate: 'T00078', ...body });
  const held = await car('holding', { held_as: 'owned', from_day: y, price: '100000' });
  for (const h of await q(`SELECT id FROM car_holding WHERE needs_second AND approved_by IS NULL`)) await post('/api/cars/approve', { id: Number(h.id), by: 'haseeb', dry_run: false });
  const s = await car('end', { kind: 'sold', on_day: day, price: '45000', to_whom: 'Test Buyer', dry_run: true });
  const bad = (s.body?.checks || []).filter((c) => !c.ok).map((c) => c.text).join(' ');
  check('a price that is recorded is not asked for again; the rule that is missing is named', s.status === 200 && !/what it cost/.test(bad) && /rule/i.test(bad), { held: held.status, s: s.body?.detail || bad });
}

console.log('\n6. the rows on the screen, as an Excel file');
{
  const sheet = { name: 'Not working: today/late', said: 'Only Ecosine', cols: [{ label: 'Car', kind: 'text' }, { label: 'Days', kind: 'int' }], rows: [['T00077', 3], ['=1+1', 4]] };
  const r = await fetch(`${base}/api/export/list.xlsx`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ list: 'off-road', sheets: [sheet, sheet] }) }); const buf = Buffer.from(await r.arrayBuffer());
  check('a workbook, named for the list and the day', r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')) && /filename="off-road-\d{4}-\d\d-\d\d\.xlsx"/.test(r.headers.get('content-disposition')) && buf.subarray(0, 2).toString() === 'PK' && r.headers.get('x-export-rows') === '4');
  const taken = new Set(); check('a tab has a name Excel takes, and no two the same', tabName(sheet.name, taken) === 'Not working today late' && tabName(sheet.name, taken) !== 'Not working today late' && tabName('x'.repeat(60), taken).length <= 31, [...taken]);
  const no = async (b) => { const x = await post('/api/export/list.xlsx', b); return x.status === 400 && x.body.detail; };
  check('a list we do not make a file of, an empty one and a too long one are refused in words', await no({ list: 'salaries', sheets: [sheet] }) && await no({ list: 'off-road', sheets: [] }) && /5,000/.test(await no({ list: 'off-road', sheets: [{ ...sheet, rows: Array(5001).fill(['T00077', 1]) }] })));
  check('what is written is what was sent', buildListWorkbook({ list: 'accidents', sheets: [sheet] }).rows === 2);
  const e = lookupEntry('POST', '/api/export/list.xlsx'); check('open to every role that may download, and not to the cash desk', e.cap === 'export' && ['OPS', 'DSP', 'HRO', 'SAF', 'TEC'].every((r2) => ROLE[r2].caps.includes('export')) && !ROLE.CLK.caps.includes('export'));
}

{
  /* The operator, 2026-12-29: the operations team uploads the Salik and the fine
     files. A Salik file is money, and only Finance could load one until then. */
  const s = lookupEntry('POST', '/api/costs/salik'); const may = (role) => ROLE[role].caps.includes(s.cap) || (s.capAny || []).some((c) => ROLE[role].caps.includes(c));
  check('Operations and Finance may load a Salik file; Dispatch and Safety may not', may('OPS') && may('FIN') && !may('DSP') && !may('SAF'), [s.cap, s.capAny]);
  const d = lookupEntry('POST', '/api/fines/decide'); check('Operations uploads the fines and Finance decides who pays them', !ROLE.OPS.caps.includes(d.cap) && !d.capAny && ROLE.FIN.caps.includes(d.cap), d.cap);
}

console.log(`\n${pass} passed, ${fail} failed`); server.close(); await db.close(); process.exit(fail ? 1 : 0);
