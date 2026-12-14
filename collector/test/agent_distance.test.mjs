/* TRIPS BY DISTANCE BAND — the route and the chat's tool (2026-12-14).
   ───────────────────────────────────────────────────────────
   The operator asked the chat for last month's trips "as per the following
   slabs: ≤ 1 km, > 1 to ≤ 3 km, > 3 to ≤ 5 km, > 5 km" and it said only total
   km is kept. Every booking carries its own distance; /api/trips/distance-bands
   counts them and the chat's trip_distance_bands reads it. Against a real
   schema (PGlite) and the real routes, what must hold:
     · the operator's slabs, edges inclusive at the top (1.0 km is "≤ 1 km",
       3.0 km is "> 1 to ≤ 3 km");
     · completed trips by default; a cancelled booking's distance only with
       outcome=all; telematics journeys never;
     · a trip with no distance, or over 500 km, is in NO band — counted apart,
       never read as a short trip;
     · any slabs the chat asks for; anything that is not a distance in the
       edges is ignored, never reaches the SQL;
     · the km agree with /api/kpis for the same trips;
     · the tool hands the chat the bands, the counts apart, and says which
       trips it counted.
   Synthetic trips only. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { toolbox } from '../api/agent_tools.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = JSON.stringify;

const pg = new PGlite();
await applySchema(pg);
const q = (t, p = []) => pg.query(t, p).then((r) => r.rows);
await q(`INSERT INTO fleet (id, name) VALUES ('ecosine','Ecosine'),('egari','Egari') ON CONFLICT DO NOTHING`);
let n = 0;
const trip = (km, { status = 'completed', platform = 'uber', fleet = 'ecosine', price = 20, day = '2026-11-10' } = {}) => q(
  `INSERT INTO trip (platform, external_id, fleet_id, plate, driver_ext_id, driver_name, requested_at, status, price, distance_km)
   VALUES ($1, $2, $3, 'L1', 'd1', 'Test Driver', $4::timestamptz, $5, $6, $7)`,
  [platform, `t${++n}`, fleet, `${day}T10:00:00+04:00`, status, price, km]);
for (const km of [0.5, 1.0, 2.0, 3.0, 4.5, 5.0, 8.0]) await trip(km, { price: 10 + km });
await trip(null);                                   // no distance filed
await trip(0);                                      // a 0: no distance either
await trip(600);                                    // an odometer reading, not a trip
await trip(2.5, { status: 'cancelled', price: null });
await trip(1.5, { platform: 'fms', price: null });  // a telematics journey, not a booking
await trip(4.0, { fleet: 'egari', day: '2026-12-02' }); // outside November

const app = await mountAll(pg);
const get = async (path) => { const r = await fetch(`http://127.0.0.1:${app.port}${path}`); return { status: r.status, body: await r.json() }; };

console.log('\n1. the route');
const NOV = 'from=2026-11-01&to=2026-11-30';
const d = (await get(`/api/trips/distance-bands?${NOV}`)).body;
const counts = (x) => x.bands.map((b) => b.trips).join(',');
check('the operator\'s slabs, the top of each inclusive: ≤1 km 2, >1–≤3 km 2, >3–≤5 km 2, >5 km 1',
  counts(d) === '2,2,2,1' && d.bands.map((b) => b.label).join(' | ') === '≤ 1 km | > 1 to ≤ 3 km | > 3 to ≤ 5 km | > 5 km', j(d.bands));
check('…completed trips only, and a trip with no distance or over 500 km in no band, counted apart',
  d.outcome === 'completed' && d.totals.trips === 10 && d.totals.with_distance === 7 && d.totals.no_distance === 2
  && d.totals.implausible === 1, j(d.totals));
check('…each band\'s share is of the trips with a distance, its km and fares its own',
  d.bands[0].pct === 28.6 && d.bands[3].pct === 14.3 && d.bands[3].km === 8 && d.bands[3].fares === 18 && d.bands[3].avg_fare === 18,
  j(d.bands));
const all = (await get(`/api/trips/distance-bands?${NOV}&outcome=all`)).body;
check('every booking with outcome=all: the cancelled 2.5 km joins its band; the telematics journey never',
  counts(all) === '2,3,2,1' && all.totals.trips === 11, j([counts(all), all.totals]));
const mine = (await get(`/api/trips/distance-bands?${NOV}&edges=10,2`)).body;
check('any slabs asked for, put in order: ≤2 km 3, >2–≤10 km 4, >10 km 0', mine.edges.join() === '2,10' && counts(mine) === '3,4,0', j(mine.bands));
const bad = (await get(`/api/trips/distance-bands?${NOV}&edges=${encodeURIComponent("1,2;DROP TABLE trip,abc,-3,900")}`));
check('…and anything in the edges that is not a distance is ignored, never reaches the SQL',
  bad.status === 200 && bad.body.edges.join() === '1' && counts(bad.body) === '2,5'
  && (await q('SELECT count(*)::int AS n FROM trip'))[0].n === 13, j(bad.body.edges));
const eg = (await get('/api/trips/distance-bands?from=2026-12-01&to=2026-12-31&fleet=egari')).body;
check('one fleet, another month', counts(eg) === '0,0,1,0' && eg.fleet === 'egari', j(eg.bands));
/* /api/kpis' km is over EVERY booking with a distance, cancelled ones
   included, to the whole km — so it is outcome=all's total that must agree
   (the chat had called that figure "km across all completed trips"). */
const k = (await get(`/api/kpis?${NOV}`)).body;
check('the km agree with /api/kpis over the same trips (every booking with a distance)', Number(k.km) === Math.round(all.totals.km)
  && d.totals.km === 24 && all.totals.km === 26.5, `${k.km} vs ${all.totals.km} (completed ${d.totals.km})`);

console.log('\n2. the chat\'s tool');
const fetchApi = async (path) => {
  const r = await fetch(`http://127.0.0.1:${app.port}${path}`);
  let body = null; try { body = await r.json(); } catch { body = null; }
  return { status: r.status, body, withheld: r.headers.get('x-fm-withheld') };
};
const run = toolbox({ fetchApi, now: () => Date.parse('2026-12-14T10:00:00+04:00') });
let rn = 0;
const ctx = { results: new Map(), drivers: new Map(), store(r) { const id = `r${++rn}`; const s = { id, ...r }; this.results.set(id, s); return s; } };
const t = await run('trip_distance_bands', { from: '2026-11-01', to: '2026-11-30' }, ctx);
check('the tool gives the chat the four bands, with the trips and their shares', t.rows?.length === 4
  && t.rows.map((r) => r.trips).join(',') === '2,2,2,1' && t.rows[0].band === '≤ 1 km' && t.rows[0].share_pct === 28.6, j(t.rows));
check('…the trips in no band, apart and named — never folded into a band',
  t.values?.trips_no_distance === 2 && t.values.trips_over_500_km === 1 && t.values.trips_with_distance === 7 && /in no band/.test(t.note || ''), j(t.values));
check('…and says which trips it counted', /Trips by distance \(completed trips\)/.test(t.definition || '') && /November|1 Nov/.test(t.definition || ''), t.definition);
const t2 = await run('trip_distance_bands', { from: '2026-11-01', to: '2026-11-30', edges_km: [2, 10], outcome: 'all' }, ctx);
check('the chat\'s own slabs and every booking', t2.rows?.map((r) => `${r.band}:${r.trips}`).join(' | ') === '≤ 2 km:3 | > 2 to ≤ 10 km:5 | > 10 km:0'
  && /every booking/.test(t2.definition), j([t2.definition, t2.rows]));
/* REVERSION (run 2026-12-14): has_distance dropped from the band query ->
   the first two route checks fail (the 0 and the 600 land in bands). */

await app.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
