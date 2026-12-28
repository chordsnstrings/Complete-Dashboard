/* EVERY 'param' GET ROUTE UNDER ROW-LEVEL SECURITY — what it changes, measured.
   ═════════════════════════════════════════════════════════════════════════
   The gate narrows a one-fleet reader's 'param' routes in the database
   (src/fleet_scope.js). This mounts the whole API (test/mount.mjs) over a
   two-fleet database owned by an ordinary role, as on production, and calls
   every 'param' GET route the gate narrows — all 78 the manifest declares
   but the seven that are actions (cap collector.probe: the six provider
   probes and the plan diagnostic, which the gate leaves unscoped because
   their writes must land) — twice for each fleet: once as before (?fleet=X,
   no scope) and once inside X's scope, as the gate now runs it for a reader
   whose grants cover X alone.

   Two things are asserted.

   1. NOTHING BREAKS. Every route answers with the same status inside the
      scope as outside it. A route that wrote during a read, or read
      something the restricted role may not, would fail here with a 500 —
      the scope's transaction is read-only and the role is SELECT-only.

   2. WHERE AN ANSWER CHANGES, WE KNOW WHY. A route answering for fleet X
      gives the same body inside X's scope unless one of its statements read
      ANOTHER fleet's rows (or the rollups' all-fleets row) — which is
      exactly what the scope removes. Those routes are listed below with
      what each mixed in, as measured on 2026-11-12; every one of them was
      reading the other fleet while answering for one, which a one-fleet
      reader is not meant to see (ULM-DESIGN §4: "a figure never mixes in a
      fleet outside the caller's scope"). A route that starts differing and
      is not on the list fails: either its handler lost a fleet filter (fix
      the filter), or it needs a figure of the company's (compute that part
      outside the scope, explicitly — api/target_weights.js shows how — or
      it is not a 'param' route).

   The data is the shared fixture (test/fixture.mjs, one fleet), with every
   fleet-bearing table split between the two fleets by row position — a
   deterministic split, so the same rows land in the same fleet every run.

   REVERSIONS (each run on 2026-11-12; each failed as named): in
   fm_rls_secure grant SELECT on views only, not tables → every route fails
   inside the scope and "no route breaks" fails; make the policy USING
   (true) → nothing narrows, and "the scope does narrow" and section 2 fail. */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { applySchema } from './schema.mjs';
import { mountAll } from './mount.mjs';
import { seedFleet } from './fixture.mjs';
import { refreshRollups } from '../src/rollup.js';
import { secureFleetScope, probeFleetScope, pgliteRunner, scopedPglite, enterFleetScope, RLS_ROLE } from '../src/fleet_scope.js';
import { READ_CAPS } from '../api/access/middleware.js';
import { NO_CLIENT } from '../src/sources/flights.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

/* Measured 2026-11-12, both readers. What each mixed in from the other fleet. */
const KNOWN = {
  '/api/cars/papers': 'a car\'s papers and last driver are read wherever they were filed, and the other fleet\'s tracker account files some of them',
  '/api/playbook': 'its papers action reads the same car papers (api/papers.js)',
  '/api/compare': 'the collectors list names the other fleet\'s collectors',
  '/api/compliance/drivers': 'rows_with_a_date counts the other fleet\'s accounts',
  '/api/drivers/directory': 'a person\'s state, licence and rating are read from their accounts in the other fleet',
  '/api/economics/assets': 'alert coverage is measured over every fleet\'s alerts; a car\'s alerts and last position include rows filed under the other fleet',
  '/api/economics/drivers': 'the same alert coverage; a driver\'s alert distance and licence state include the other fleet',
  '/api/revenue': 'a platform\'s collection status is the other fleet\'s latest run',
  '/api/roster': 'a person\'s fleets worked, plates and lifetime trips include the other fleet',
  '/api/to-do': 'the sources that bring nothing in are counted over the other fleet\'s collectors too',
  '/api/unauthorized/attributed': 'the attribution evidence (a driver\'s last trip) uses trips in the other fleet',
};
/* Bodies not comparable, with the reason. Their STATUS is still compared:
   a route that fails inside the scope fails here whatever its body. */
const SKIP = {
  '/api/online/hours': 'carries the current clock (live_to), which moves between the two calls',
  '/api/export/off-road.xlsx': 'a workbook, as below',
  '/api/export/money.xlsx': 'a workbook stamps the second it was made inside the file, so two calls a second apart differ',
};
/* Fields that differ between any two calls (timings), never data. */
const VOLATILE = new Set(['wall_ms', 'live_to', 'took_ms', 'ms']);

const pg = new PGlite();
await pg.exec(`CREATE ROLE app_user LOGIN NOSUPERUSER NOCREATEROLE NOBYPASSRLS;
               GRANT CREATE ON SCHEMA public TO app_user;
               CREATE ROLE ${RLS_ROLE} NOLOGIN NOINHERIT;
               GRANT ${RLS_ROLE} TO app_user;
               SET ROLE app_user;`);
await applySchema(pg);
await seedFleet(pg);
await pg.exec(`INSERT INTO fleet (id, name) VALUES ('ecosine', 'Ecosine'), ('egari', 'Egari') ON CONFLICT DO NOTHING`);
const tabs = (await pg.query(`
  SELECT c.relname, a.attname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid
   WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attname IN ('fleet_id', 'fleet') AND NOT a.attisdropped
     AND c.relname NOT LIKE 'rollup\\_%' ORDER BY 1`)).rows;
let moved = 0;
for (const { relname, attname } of tabs) {
  /* Every other row by physical position: deterministic for a deterministic
     fixture, and independent of timestamps the fixture takes from now(). */
  const r = await pg.query(`UPDATE ${relname} SET ${attname} = 'egari'
    WHERE ${attname} = 'ecosine' AND ((ctid::text::point)[1])::int % 2 = 0`);
  moved += r.affectedRows || 0;
}
/* vehicle_driver_day is split with the rest, and a full rollup now rebuilds
   it from the trips (CAL-R6, src/rollup.js) — from trips split by THEIR row
   positions, which gives a plate-day custodian a fleet no other row of that
   plate carries, a mix production never has (there custody is always the
   trips' own fold, and the collection run already rebuilt it before the
   rollup did). The table is put back to the split it was measured with. */
await pg.exec(`CREATE TABLE vdd_split AS SELECT * FROM vehicle_driver_day`);
await refreshRollups({ db: pg });
const vddCols = (await pg.query(`SELECT column_name FROM information_schema.columns
  WHERE table_name = 'vehicle_driver_day' AND is_generated = 'NEVER' ORDER BY ordinal_position`)).rows
  .map((r) => r.column_name).join(', ');
await pg.exec(`DELETE FROM vehicle_driver_day;
  INSERT INTO vehicle_driver_day (${vddCols}) SELECT ${vddCols} FROM vdd_split; DROP TABLE vdd_split`);
/* "Nobody has to send this for last month" carries no fleet, as the company's
   own settings do not: a reader of one fleet must still be told of it, or
   What is missing asks them for a bill that is not coming. REVERSION (run
   2026-12-25): either read put back inside the scope in api/cost_statement.js
   and /api/costs/missing changes without a reason on the list. */
await pg.exec(`INSERT INTO expected_exception (category, month, why, set_by)
  VALUES ('car_insurance', (date_trunc('month', now() AT TIME ZONE 'Asia/Dubai') - interval '1 month')::date, 'One policy for every car, made up', 'ahsan')`);
const db = { query: (t, p) => pg.query(t, p) };
await secureFleetScope(db);
const state = await probeFleetScope(db, pgliteRunner(pg));
check('setup: two fleets of data, row-level security in use', moved > 100 && state.ready, `${moved} rows moved; ${state.reason}`);

const h = await mountAll(scopedPglite(pg), {
  pre: (app) => app.use((req, res, next) => (req.get('x-test-scope')
    ? enterFleetScope(req.get('x-test-scope').split(','), res, next) : next())),
});
const manifest = JSON.parse(readFileSync('api/access/manifest.json', 'utf8'));
/* Exactly the routes the gate marks: GET 'param', no action cap but a read
   one (api/access/middleware.js). None has a path parameter today. */
const routes = Object.values(manifest.routes || manifest)
  .filter((r) => r.method === 'GET' && r.fleet === 'param' && !r.path.includes(':') && (!r.cap || READ_CAPS.has(r.cap)))
  .map((r) => r.path).sort();
const call = async (p, scope) => {
  const r = await fetch(`http://127.0.0.1:${h.port}${p}`, { headers: scope ? { 'x-test-scope': scope } : {} });
  const text = await r.text();
  let body = null; try { body = JSON.parse(text); } catch { /* not json: compare text */ }
  return { status: r.status, body, text };
};
const strip = (v) => (Array.isArray(v) ? v.map(strip) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).filter(([k]) => !VOLATILE.has(k)).map(([k, x]) => [k, strip(x)])) : v);
const same = (a, b) => (a.body !== null && b.body !== null
  ? JSON.stringify(strip(a.body)) === JSON.stringify(strip(b.body)) : a.text === b.text);

console.log(`\n1. every 'param' GET route (${routes.length}), as each fleet's reader`);
const statusBroken = [];
const changed = new Map();
for (const path of routes) {
  for (const fleet of ['egari', 'ecosine']) {
    const p = `${path}?fleet=${fleet}&from=2026-08-01&to=2026-08-31`;
    /* SIX ANSWERS HOLD THE TIME, to the minute (three workbooks' stamp, "now"
       on Airport, "as of" on two more: asked twice a minute apart, 2026-12-28).
       When the minute turned between the two questions this test called the
       fleet scope at fault (CI, 2026-12-28, on a commit of notes only). So a
       difference is judged only when the first answer, asked again, is still
       the same; otherwise the pair is asked anew. */
    let before = await call(p, null);
    let scoped = await call(p, fleet);
    for (let i = 0; i < 3 && !same(before, scoped); i += 1) {
      const again = await call(p, null);
      if (same(before, again)) break;
      before = again; scoped = await call(p, fleet);
    }
    if (before.status !== scoped.status || scoped.status >= 500) {
      statusBroken.push(`${path} (${fleet}): ${before.status} before, ${scoped.status} scoped — ${scoped.text.slice(0, 160)}`);
    } else if (!SKIP[path] && !same(before, scoped)) {
      changed.set(path, [...(changed.get(path) || []), fleet]);
    }
  }
}
check('no route breaks inside the scope: the same status for every route and both fleets, never a 500',
  statusBroken.length === 0, `\n      ${statusBroken.join('\n      ')}`);
const unexplained = [...changed.keys()].filter((p) => !KNOWN[p]);
check('every answer that changes is one we can explain (it mixed another fleet in)',
  unexplained.length === 0, `not on the list: ${unexplained.join(', ')} — see this file's header`);
const narrowed = Object.keys(KNOWN).filter((p) => changed.has(p));
check(`the scope does narrow: ${narrowed.length} of the ${Object.keys(KNOWN).length} routes known to mix fleets change here`,
  narrowed.length >= 6, `changed: ${[...changed.keys()].join(', ')}`);
console.log(`     unchanged: ${routes.length - Object.keys(SKIP).length - changed.size} · changed: ${[...changed.entries()].map(([p, f]) => `${p} (${f.join('+')})`).join(', ')}`);

/* ══ 2. why a 'rows' route is left to the shaper ═════════════════════════
   The gate narrows 'param' routes in the database and NOT 'rows' ones
   (api/access/middleware.js). A 'rows' answer is computed over every fleet
   and trimmed by the shaper — and some of its per-row figures need the
   company. /api/lowperf is the measured case: a day's plan is the COMPANY's
   target, and each driver's share of it is that plan over the drivers active
   that day across the company. Inside one fleet's scope the active count
   falls to that fleet's, and every share would grow by the same factor —
   wrong numbers, not narrower ones. This pins the reason the line is drawn
   where it is; it fails if a later change makes the count fleet-blind. */
console.log('\n2. why \'rows\' routes are not narrowed in the database');
{
  const p = '/api/lowperf?from=2026-08-01&to=2026-08-31';
  const all = await call(p, null);
  const one = await call(p, 'egari');
  const days = (r) => new Map((r.body?.days || []).map((d) => [d.day, d.active]));
  const a = days(all), b = days(one);
  const shrunk = [...a.entries()].filter(([d, n]) => Number.isFinite(n) && Number.isFinite(b.get(d)) && b.get(d) < n);
  check('/api/lowperf: inside one fleet\'s scope the drivers active on a day — the divisor of the company\'s plan — shrink',
    all.status === 200 && one.status === 200 && shrunk.length > 0,
    `${all.status}/${one.status}; first days: ${JSON.stringify([...a.entries()].slice(0, 3))} vs ${JSON.stringify([...b.entries()].slice(0, 3))}`);
  if (shrunk.length) console.log(`     e.g. ${shrunk[0][0]}: ${shrunk[0][1]} drivers active across the company, ${b.get(shrunk[0][0])} inside Egari's scope`);
}

/* ══ 3. /api/airport: the collector's state is nobody's fleet ════════════
   The OpenSky collector (src/sources/flights.js) files its runs in
   collection_run with fleet_id NULL — the sky is not a fleet's. v124's
   policy shows a one-fleet reader no NULL-fleet row, so inside the scope
   the route read no run at all: arrivals_run came back null and every hour
   nothing covered gave "not asked yet — the arrivals collector has not
   reached this day" where an unrestricted reader, on the same data, was
   told the true reason, "no OpenSky client configured" (review of
   2026-11-16). The route now reads those runs outside the scope
   (outsideFleetScope), as api/target_weights.js reads the company's.
   Section 1 could not see it: the fixture holds no OpenSky run, so both
   answers were the same empty one. REVERSION: drop the outsideFleetScope
   around the runs query in api/airport_routes.js — this fails. */
console.log('\n3. /api/airport: the OpenSky collector\'s state is the same for every reader');
{
  await pg.query(`INSERT INTO collection_run (source, fleet_id, mode, status, rows_written, error, started_at, finished_at)
                  VALUES ('opensky', NULL, 'arrivals', 'error', 0, $1, now(), now())`, [NO_CLIENT]);
  const p = '/api/airport?fleet=egari&day=2026-08-15&days=7';
  const before = await call(p, null);
  const scoped = await call(p, 'egari');
  const why = (r) => r.body?.landings?.hours?.[10]?.why || '';
  check('a one-fleet reader is told the collector\'s true state, as an unrestricted one is',
    before.body?.arrivals_run?.error === NO_CLIENT && scoped.body?.arrivals_run?.error === NO_CLIENT
      && /no OpenSky client configured/.test(why(before)) && why(scoped) === why(before),
    `unscoped: ${JSON.stringify(before.body?.arrivals_run)} "${why(before)}" · scoped: ${JSON.stringify(scoped.body?.arrivals_run)} "${why(scoped)}"`);
}

h.server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
