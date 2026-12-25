/* Does the mock answer in the same shape as the thing it stands in for?
   ─────────────────────────────────────────────────────────────────────────
   mockapi.mjs is what the browser smoke test runs against. A fixture whose
   shape differs from production makes that test lie, and it did:
   /api/drivers/cross-platform returns {platforms, drivers, …}, the mock had no
   fixture for it and fell through to a catch-all returning [], and the UI
   called .filter on it. `[].filter` works; `{}.filter` throws. The Drivers page
   — directory included — rendered "Could not load this view" in production
   while 76 of 76 views passed in the smoke run.

   For a while this was a paragraph explaining that comparing top-level shape
   catches exactly that class, above code that only checked a fixture EXISTED —
   which would not have caught it, since the fixture was added in the same
   change as the check. Then it was a real comparison living in route_smoke,
   whose fixture is deliberately tiny: every per-entity route there 404s for
   want of an id, 404s are skipped, and so it silently compared only the list
   routes while reporting on all of them.

   Here it runs against the shared fixture, where every route resolves.

   Deliberately shallow, and one level into rows: array vs object, and the keys
   the real route returns must exist in the fixture. Everything a table renders
   lives in a row, so a fixture whose ROWS lack a field is exactly as
   misleading as one whose top level does. Values are never compared — the mock
   is meant to differ in values; that is what it is for. */
import { PGlite } from '@electric-sql/pglite';
import { applySchema } from './schema.mjs';
import { seedFleet, PLATES } from './fixture.mjs';
import { rebuildCustody } from '../src/custody.js';
import { mountAll, declaredRoutes } from './mount.mjs';
import { readFileSync, readdirSync } from 'node:fs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const db = new PGlite();
await applySchema(db);
await seedFleet(db);
/* The garage's cars are the plates with a VIN, and the seeded fleet has none. */
await db.query(`UPDATE vehicle SET vin = 'MADEUPVIN00000001' WHERE plate = $1`, [PLATES[0]]);
await rebuildCustody({ from: '2026-08-01', to: '2026-08-31', db });
const { get, port, server } = await mountAll(db);

const { app: mockApp } = await import('../mockapi.mjs');
const mockServer = mockApp.listen(0);
const mockPort = mockServer.address().port;

const WIN = 'from=2026-08-01&to=2026-08-31';
const ARGS = {
  '/api/driver/profile': 'id=u-khalid', '/api/driver/kpis': 'id=u-khalid',
  '/api/costs/who-had': `plate=${PLATES[0]}&day=2026-08-05`,
  '/api/driver/daily': 'id=u-khalid', '/api/driver/heatmap': 'id=u-khalid',
  '/api/driver/standing': 'id=u-khalid', '/api/driver/territory': 'id=u-khalid',
  '/api/driver/mix': 'id=u-khalid', '/api/driver/earnings': 'id=u-khalid',
  '/api/driver/quality': 'id=u-khalid', '/api/driver/trips': 'id=u-khalid',
  '/api/driver/custody': 'id=u-khalid', '/api/driver/vehicles': 'id=u-khalid',
  '/api/driver/day': 'id=u-khalid&day=2026-08-25',
  '/api/driver/days': 'id=u-khalid',
  '/api/vehicle/profile': `plate=${PLATES[0]}`, '/api/vehicle/kpis': `plate=${PLATES[0]}`,
  '/api/vehicle/daily': `plate=${PLATES[0]}`, '/api/vehicle/drivers-detail': `plate=${PLATES[0]}`,
  '/api/vehicle/movement': `plate=${PLATES[0]}`, '/api/vehicle/safety': `plate=${PLATES[0]}`,
  '/api/vehicle/trips': `plate=${PLATES[0]}`, '/api/vehicle/mix': `plate=${PLATES[0]}`,
  '/api/vehicle/drivers': `plate=${PLATES[0]}`, '/api/track': `plate=${PLATES[0]}`,
  '/api/map/journey': `plate=${PLATES[0]}&day=2026-08-05`,
  /* Where each car spent the night (OVN): the window is read as a range of
     nights, which is for named plates — August's 31 nights of one car. */
  '/api/overnight': `plates=${PLATES[0]}`,
  /* A booking is addressed by the provider's own id; the seeded ids are
     `<platform>-<day>-<n>`. Without this the route 404s for want of an id
     and is skipped, which is exactly how a shape check reports on a route
     it never compared. */
  '/api/trip': 'platform=uber&id=uber-30-9',
  '/api/mix': 'by=payment', '/api/mix/detail': 'by=product',
  '/api/schema/raw-values': 'key=client&platform=hotel',
  '/api/corporate/property': 'id=p-marina', '/api/corporate/leakage': 'kind=complimentary',
  '/api/corporate/approach': 'by=driver', '/api/tiers/mix': 'by=daypart',
  '/api/day': 'day=2026-08-05', '/api/slot': 'dow=2&hour=19',
  '/api/charging/driver': 'person=1', '/api/charging/vehicle': `plate=${PLATES[0]}`,
  '/api/card/driver': 'person=1',
  /* A visit's own shape is compared in test/garage_mock_shapes.test.mjs, which opens one. */
  '/api/garage/car': `plate=${PLATES[0]}`, '/api/tesla/car': `plate=${PLATES[0]}`,
};

/* The garage's and Tesla's fixtures are in files of their own, mounted by
   mockapi.mjs (mock_garage.mjs, mock_tesla.mjs), so all of them are read. */
const mockSrc = readdirSync('.').filter((f) => /^mock\w*\.mjs$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
const mockRoutes = new Set([...mockSrc.matchAll(/app\.get\('(\/api\/[^']*)'/g)].map((m) => m[1]));
/* swr.js excluded for the same reason as in endpoint_coverage: it names the
   endpoints the client must NOT serve from cache, and a reference in order to
   avoid something is not a use of it. Counting them asked the mock for
   fixtures the browser never fetches. */
const uiSrc = readdirSync('api/public').filter((f) => f.endsWith('.js') && f !== 'swr.js')
  .map((f) => readFileSync(`api/public/${f}`, 'utf8')).join('\n');
const all = declaredRoutes();
const usedByUi = all.filter((r) => new RegExp(
  r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + `(?=['"\`?&]|\\$\\{|$)`, 'm').test(uiSrc));

check('the UI calls routes this test can compare', usedByUi.length > 30, String(usedByUi.length));
const unfixtured = usedByUi.filter((r) => !mockRoutes.has(r));
check('every route the UI calls has a mock fixture',
  unfixtured.length === 0, unfixtured.join('\n      '));

const shapeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
const drift = [];
let compared = 0, skipped = 0;
for (const route of usedByUi) {
  if (route.includes(':') || !mockRoutes.has(route)) continue;
  const extra = ARGS[route] ? `&${ARGS[route]}` : '';
  const path = `${route}?${WIN}${extra}`;
  const [realRes, mockRes] = await Promise.all([
    fetch(`http://127.0.0.1:${port}${path}`), fetch(`http://127.0.0.1:${mockPort}${path}`),
  ]);
  const [realTxt, mockTxt] = await Promise.all([realRes.text(), mockRes.text()]);
  /* A 4xx body is a different response shape by design ({error}), and a
     deliberate refusal ({reason}) is another — /api/forecast and /api/retention
     answer one when there is not enough history, and the mock fixtures the
     happy path on purpose. Counted, so a fixture that stops being compared
     because a route started 404ing is visible rather than silent. */
  if (realRes.status >= 400) { skipped++; continue; }
  /* A CSV is a shape too, and it is the one shape nothing here could check:
     JSON.parse throws on it, so /api/export/trips.csv fell into the skip
     branch and its columns could drift from the fixture — and from whatever a
     spreadsheet downloaded last month expects — with every test still green.
     The header line IS the shape, so compare that. */
  if (/text\/csv/.test(realRes.headers.get('content-type') || '')) {
    compared++;
    const head = (t) => (t.split(/\r?\n/)[0] || '').split(',');
    const realCols = head(realTxt), mockCols = head(mockTxt);
    const missing = realCols.filter((c) => !mockCols.includes(c));
    if (missing.length) drift.push(`${route}: fixture header lacks ${missing.join(', ')}`);
    /* And the other way, which the JSON check cannot do because a fixture may
       legitimately carry more: a CSV header is the whole contract, so a column
       the fixture invents is a column somebody will write a formula against. */
    const extra = mockCols.filter((c) => !realCols.includes(c));
    if (extra.length) drift.push(`${route}: fixture header invents ${extra.join(', ')}`);
    continue;
  }
  let real; let mock;
  try { real = JSON.parse(realTxt); mock = JSON.parse(mockTxt); } catch { skipped++; continue; }
  if (real && typeof real === 'object' && ('error' in real || 'reason' in real)) { skipped++; continue; }
  compared++;

  if (shapeOf(real) !== shapeOf(mock)) {
    drift.push(`${route}: real is ${shapeOf(real)}, mock is ${shapeOf(mock)}`);
    continue;
  }
  const rowDrift = (realArr, mockArr, at) => {
    const realKeys = new Set(realArr.filter((x) => x && typeof x === 'object' && !Array.isArray(x))
      .flatMap(Object.keys));
    if (!realKeys.size) return;
    const mockRows = (mockArr || []).filter((x) => x && typeof x === 'object' && !Array.isArray(x));
    if (!mockRows.length) return;                        // an empty fixture list says nothing
    const mockKeys = new Set(mockRows.flatMap(Object.keys));
    const missing = [...realKeys].filter((k) => !mockKeys.has(k));
    if (missing.length) drift.push(`${route}${at}: fixture rows lack ${missing.join(', ')}`);
  };
  if (shapeOf(real) === 'array') { rowDrift(real, mock, '[]'); continue; }
  if (shapeOf(real) !== 'object') continue;
  const missingKeys = Object.keys(real).filter((k) => !(k in mock));
  if (missingKeys.length) drift.push(`${route}: fixture lacks ${missingKeys.join(', ')}`);
  for (const [k, v] of Object.entries(real)) {
    if (Array.isArray(v) && Array.isArray(mock[k])) rowDrift(v, mock[k], `.${k}`);
  }
}
check('the mock answers in the same shape as the real API, one level into rows',
  drift.length === 0, drift.length ? `\n      ${drift.join('\n      ')}` : '');
/* A FIXTURE THAT DOES NOT ADD UP RENDERS A FALSE SENTENCE, and shape alone
   cannot see it. /api/kpis carried accounted_payouts equal to
   accounted_statements, so the money screen drew "AED 237,366 of that is money
   in: AED 196,178 on platform statements, AED 41,188 in fares, AED 196,178 in
   payouts" — three numbers summing to 433,544 under a total of 237,366, on a
   fixture every rendering pass reads. The pages state these three as the
   composition of `accounted`, so the fixture has to satisfy that identity the
   way production does: August 2026 was 490,401.55 + 88,810.38 + 5,846.06 =
   585,057.99 exactly. */
{
  const k = await (await fetch(`http://127.0.0.1:${mockPort}/api/kpis?${WIN}`)).json();
  const halves = ['accounted_statements', 'accounted_fares', 'accounted_payouts']
    .reduce((a, f) => a + (Number(k[f]) || 0), 0);
  check('the fixture\u2019s money halves add up to the total they are the halves of',
    Math.abs(halves - Number(k.accounted)) < 1,
    `${halves} against accounted ${k.accounted}`);
}

/* The comparison is worth nothing if most routes fell into the skip branch.
   In route_smoke's fixture every per-entity route 404s, which is how that
   version of this check ended up comparing only the list routes. */
check('and it compared most of the routes rather than skipping them',
  compared > skipped * 3, `${compared} compared, ${skipped} skipped`);

/* ── the chips, which the loop above cannot see ────────────────────────────
   Every fetch above is unchipped, so a fixture that ignores ?platform= and
   ?fleet= answers the right SHAPE under all of them and the comparison is
   satisfied. /api/supply/balance was exactly that: one set of 168 cells
   whatever was on the address, which is the defect the real route had just
   been fixed for — one fleet's job hours over both fleets' online hours, and
   one platform's over a platform that reports no availability at all. The
   browser smoke run drove the mock and agreed with the bug.

   Three properties, the same three the real route is pinned on in
   test/supply_chip_denominator.test.mjs, so the fixture cannot drift back:
   the two fleets disagree about the denominator, a platform the feed has never
   carried comes back uncovered, and an uncovered answer reports its totals as
   absent rather than as zero. Values are not compared — the mock is meant to
   differ in values — only that the chips MOVE them. */
const supply = async (extra = '') => (await (await fetch(
  `http://127.0.0.1:${mockPort}/api/supply/balance?${WIN}${extra}`)).json());
const [mAll, mEco, mEg, mBolt] = await Promise.all([
  supply(), supply('&fleet=ecosine'), supply('&fleet=egari'), supply('&platform=bolt')]);
const mOld = await (await fetch(
  `http://127.0.0.1:${mockPort}/api/supply/balance?from=2026-06-01&to=2026-06-30`)).json();

check('the fixture\'s fleet chips move the denominator, not just the numerator',
  mEco.totals.online_h !== mEg.totals.online_h
    && mEco.totals.online_h !== mAll.totals.online_h,
  `all ${mAll.totals.online_h}, ecosine ${mEco.totals.online_h}, egari ${mEg.totals.online_h}`);
check('…and the two of them are the whole feed between them',
  Math.abs(mEco.totals.online_h + mEg.totals.online_h - mAll.totals.online_h) <= 2,
  `${mEco.totals.online_h} + ${mEg.totals.online_h} vs ${mAll.totals.online_h}`);
check('a platform the fixture\'s feed never carried is uncovered, not 99% idle',
  mBolt.covered === false && mBolt.uncovered.reason === 'no-feed',
  JSON.stringify({ covered: mBolt.covered, uncovered: mBolt.uncovered }));
check('…and a window before the feed started is uncovered for a different reason',
  mOld.covered === false && mOld.uncovered.reason === 'outside-window',
  JSON.stringify(mOld.uncovered));
/* The state the page has to render as absent. A fixture answering 0 here
   teaches the smoke run that zero is a reachable value on this endpoint, and
   the whole point of the page's uncovered branch is that it is not. */
check('an uncovered fixture reports every total as absent rather than 0',
  Object.values(mBolt.totals).every((v) => v === null), JSON.stringify(mBolt.totals));

console.log(`\n  ${compared} routes compared, ${skipped} skipped`);
console.log(`\n${pass} passed, ${fail} failed`);
mockServer.close(); server.close(); await db.close();
process.exit(fail ? 1 : 0);
