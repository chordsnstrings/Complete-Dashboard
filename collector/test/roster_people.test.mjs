/* One line per person on Headcount and status, the same person the Drivers
   page lists (api/roster_people.js).
   ─────────────────────────────────────────────────────────────────────────
   /api/roster grouped by folded name and the Drivers page by the person spine,
   so on 2026-12-25 one window read 341 people here and 323 there: 36 lines
   were a second record of somebody, and 11 "idle" and 8 "never driven" lines
   belonged to people whose other record was driving.

   PROVED by taking it out: with foldRosterPeople() answering its rows back
   unchanged, "two records of one person are one line" and every check under it
   fails (12 of 21); with the off-roster count set to 0, "somebody who drove
   before and is on no list now" fails. All people here are made up. */
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { rosterRoutes } from '../api/roster_routes.js';
import { foldRosterPeople } from '../api/roster_people.js';
import { clearPersonMapCache } from '../api/person_map.js';
import { loadDirectory } from '../api/driver_routes.js';
import { refreshLifetime } from '../src/rollup.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* ── the fold on its own ──────────────────────────────────────────────── */
{
  const base = { platforms: ['uber'], states: [], plates: [], credential_fleets: [], accounts: 1,
    can_earn_anywhere: null, cannot_earn_anywhere: null, stopped_everywhere: null };
  const rows = [
    { ...base, person: 'test one', name: 'Test One', driver_ext_ids: ['a'], driver_ext_id: 'a', trips: 5, completed: 4, revenue: 100, km: null, payout_day_list: ['2026-08-01'] },
    { ...base, person: 'test one long', name: 'Test One Long', driver_ext_ids: ['b'], driver_ext_id: 'b', trips: 9, completed: 9, revenue: null, km: null, payout_day_list: ['2026-08-01', '2026-08-02'], stopped_everywhere: true },
    { ...base, person: 'test two', name: 'Test Two', driver_ext_ids: ['c'], driver_ext_id: 'c', trips: 1, completed: 1, revenue: 7, km: 3 },
  ];
  const map = new Map([['a', 7], ['b', 7]]);
  const out = foldRosterPeople(rows, (id) => map.get(id));
  check('unit: two lines of one person become one', out.length === 2, JSON.stringify(out.map((r) => r.name)));
  const one = out[0];
  check('unit: the work and the money are added', one.trips === 14 && one.completed === 13 && one.revenue === 100, JSON.stringify([one.trips, one.revenue]));
  check('unit: nothing measured on either line stays absent, not 0', one.km === null, String(one.km));
  check('unit: a day both lines were paid for is one day', one.payout_day_list.length === 2, JSON.stringify(one.payout_day_list));
  check('unit: the busier line gives the link, the longer name is printed', one.driver_ext_id === 'b' && one.name === 'Test One Long');
  check('unit: a platform that said nothing does not undo the one that stopped them', one.stopped_everywhere === true);
  check('unit: an account the spine has not placed keeps its own line', out[1].person === 'test two' && out[1].person_id === null);
  check('unit: the rows handed in are not changed', rows[0].trips === 5 && rows[1].trips === 9);
}

/* ── through the route ────────────────────────────────────────────────── */
const db = new PGlite();
const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
await applySchema(db);
const state = (platform, id, name, st, can, plate = null) => q(
  `INSERT INTO driver_platform_state (platform,driver_ext_id,fleet_id,full_name,state,state_raw,plate,can_earn,observed_at)
   VALUES ($1,$2,'ecosine',$3,$4,$4,$5,$6,now())`, [platform, id, name, st, plate, can]);
const trip = (id, ext, name, day) => q(
  `INSERT INTO trip (platform,external_id,fleet_id,plate,driver_ext_id,driver_name,requested_at,status,price,distance_km)
   VALUES ('uber',$1,'ecosine','T10001',$2,$3,$4,'completed',50,10)`, [id, ext, name, `${day}T10:00:00+04:00`]);

/* One driver under a short name on Uber, where he drives, and under his full
   name on Bolt, where he does not: idle on one line and working on the other. */
await state('uber', 'u-1', 'Test Driver One', 'active', true);
await state('bolt', 'b-1', 'Test Driver One Fullname', 'active', true, 'T10001');
/* Blocked on Bolt under one name and working on Uber under another: not
   "blocked on every platform". */
await state('uber', 'u-2', 'Test Driver Two', 'active', true);
await state('bolt', 'b-2', 'Test Driver Two Fullname', 'suspended', false, 'T10002');
await state('uber', 'u-3', 'Test Driver Three', 'active', true);
/* Onboarding and has never driven: he is in no "never driven" tile, and the
   last-booking buckets are one short without him. */
await state('uber', 'u-4', 'Test Driver Four', 'waitlist', false);
for (const d of ['2026-08-03', '2026-08-04']) await trip(`t1-${d}`, 'u-1', 'Test Driver One', d);
await trip('t2', 'u-2', 'Test Driver Two', '2026-08-05');
/* Drove in March; no platform lists him any more. */
await trip('t9', 'u-9', 'Test Driver Nine', '2026-03-05');

const spine = async (id, name, accounts) => {
  await q('INSERT INTO driver (id, full_name) VALUES ($1,$2)', [id, name]);
  for (const [platform, ext] of accounts) {
    await q(`INSERT INTO driver_platform_id (driver_id, platform, external_id, basis) VALUES ($1,$2,$3,'test')`, [id, platform, ext]);
  }
};
await spine(1, 'Test Driver One Fullname', [['uber', 'u-1'], ['bolt', 'b-1']]);
await spine(2, 'Test Driver Two Fullname', [['uber', 'u-2'], ['bolt', 'b-2']]);
await spine(3, 'Test Driver Three', [['uber', 'u-3']]);
await spine(4, 'Test Driver Four', [['uber', 'u-4']]);
await spine(9, 'Test Driver Nine', [['uber', 'u-9']]);

const app = express();
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(500).json({ error: String(e) }));
rosterRoutes(app, { q, wrap, range: (req) => [req.query.from, req.query.to, req.query.platform || null, req.query.fleet || null] });
const server = app.listen(0);
const get = async (p) => (await fetch(`http://127.0.0.1:${server.address().port}${p}`)).json();
const W = 'from=2026-08-01&to=2026-08-31';

clearPersonMapCache();
{
  const before = await get(`/api/roster?${W}`);
  check('before the first roll-up the off-roster count is not given, rather than 0', before.totals.off_roster === null, String(before.totals.off_roster));
}
await refreshLifetime(db);
const d = await get(`/api/roster?${W}`);
const one = d.people.find((p) => p.name === 'Test Driver One Fullname');
check('two records of one person are one line', d.totals.people === 4 && d.people.length === 4, JSON.stringify(d.people.map((p) => p.name)));
check('…and the page is told how many records there were', d.totals.records === 6, String(d.totals.records));
check('…carrying the work of both', one?.trips === 2 && one?.lifetime_trips === 2 && one?.accounts === 2, JSON.stringify(one));
check('…and every account id, so the join can be checked', JSON.stringify(one?.driver_ext_ids) === '["b-1","u-1"]', JSON.stringify(one?.driver_ext_ids));
check('nobody is idle on one line while working on another', d.totals.idle_this_window === 0 && d.totals.working === 2, JSON.stringify(d.totals));
const two = d.people.find((p) => p.name === 'Test Driver Two Fullname');
check('blocked on one platform and working on another is working', two?.category === 'working' && d.totals.blocked === 0, JSON.stringify(two?.category));
check('somebody who drove before and is on no list now is counted apart', d.totals.off_roster === 1, String(d.totals.off_roster));
check('everyone with no booking ever is counted, onboarding included',
  d.totals.never_started === 1 && d.totals.no_booking_ever === 2, JSON.stringify(d.totals));
const dated = d.people.filter((p) => p.days_since_last_trip != null).length;
check('dated last bookings plus never add up to the headcount', dated + d.totals.no_booking_ever === d.totals.people, `${dated} + ${d.totals.no_booking_ever}`);
check('one platform chosen: the off-roster count is not given', (await get(`/api/roster?${W}&platform=bolt`)).totals.off_roster === null);

/* THE COMPANY'S OWN ACCOUNT IS NOT A DRIVER (2026-12-26). Uber lists the fleet on
   its driver list under the name it registers it by. Tried with isCompanyRow()
   answering false: the first three fail. The last holds the rule back from a
   record that has worked, whose bookings must stay on the page. */
{
  await q(`INSERT INTO platform_account (platform, account_id, fleet_id, status, reported_name) VALUES ('uber', 'org-test', 'ecosine', 'linked', 'TESTFLEET TRANSPORTS')`);
  await state('uber', 'u-20', 'Testfleet Transports L.L.C.', 'active', true); await spine(20, 'Testfleet Transports L.L.C.', [['uber', 'u-20']]);
  clearPersonMapCache();
  const c = await get(`/api/roster?${W}`);
  check('an account under the company’s own name is in no headcount', c.totals.people === 4 && !c.people.some((p) => /Testfleet/.test(p.name)), JSON.stringify(c.totals));
  check('…and is counted as left out, so the addition still adds up', c.totals.company_accounts === 1 && c.totals.records === 7, JSON.stringify(c.totals));
  const dir = await loadDirectory(q, { from: '2026-08-01', to: '2026-08-31' });
  check('…nor on the Drivers page, and the two pages still meet', !dir.some((r) => /Testfleet/.test(r.driver_name)) && c.totals.people + c.totals.off_roster === dir.length, `${c.totals.people} + ${c.totals.off_roster} vs ${dir.length}`);
  await trip('t20', 'u-20', 'Testfleet Transports L.L.C.', '2026-08-06'); await refreshLifetime(db);
  const w = await get(`/api/roster?${W}`);
  check('one that took a booking stays, with its booking', w.totals.people === 5 && w.totals.company_accounts === 0, JSON.stringify(w.totals));
}

/* The spine unreadable: the lines stay apart and the answer says so. */
clearPersonMapCache();
{
  const app2 = express();
  rosterRoutes(app2, { q: (t, p) => (/FROM driver d\b/.test(t) ? Promise.reject(new Error('down')) : q(t, p)), wrap,
    range: (req) => [req.query.from, req.query.to, null, null] });
  const s2 = app2.listen(0);
  const r = await (await fetch(`http://127.0.0.1:${s2.address().port}/api/roster?${W}`)).json();
  check('the confirmed-people list unreadable: said, not hidden', r.totals.people === 7 && /counted twice/.test(r.people_basis || ''), JSON.stringify([r.totals.people, r.people_basis]));
  s2.close();
}
check('…and nothing is said when it was read', d.people_basis === null);

server.close(); await db.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
