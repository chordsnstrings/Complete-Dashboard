/* Mounts the whole API — server.js and every route module — against a database
   handle, exactly the way production does.
   ─────────────────────────────────────────────────────────────────────────
   Three test files were each building this themselves, and they had drifted
   apart: one mounted eight route modules by name while ten shipped, one
   mounted eleven, one defined `endOfDay` differently from the server. A test
   that mounts a different application from the one that ships is testing a
   different application.

   server.js declares its routes at module top level against a live pool, so it
   cannot simply be imported. The routes between the two markers below are
   evaluated as a function body with the helpers injected — the same trick
   route_smoke has used since /api/vehicles shipped 500ing on every call. The
   route modules ARE importable, so they are discovered and mounted rather than
   listed; a module nobody adds to a list is a module nothing executes. */
import express from 'express';
import { pgliteTx } from '../api/tx.js';
import { readFileSync, readdirSync } from 'node:fs';
/* dubaiSpanSql is in this list because the mounted slice now uses it: the map
   and track endpoints bind a raw timestamptz, and an identifier the slice
   references and this list omits is a ReferenceError before the first
   assertion of every route test. */
/* /api/kpis now splits its cancellations with the shared definitions, and
   the harness evaluates that region as a function body — an identifier it
   references and this list omits is a ReferenceError before the first
   assertion of every route test. */
import { CANCEL_CASE, DROPPED_SQL, DECLINED_SQL } from '../api/cancellation_sql.js';
import { win, winDays, dubaiSpanSql, grainOf, previousWindow, foldGrain, GRAINS, PERIODS,
  isPeriod, periodPartial, monthLast, monthNow, monthPartial } from '../api/window.js';
import { rollupGrainSql } from '../src/rollup.js';
/* #causes: which months are one business, the city's own figures, and one row an event. */
import { yearOnYear, sameChannels } from '../src/seasonal.js';
import { CONTEXT as CITY_CONTEXT } from '../src/dubai_tourism.js';
import { foldEvents, isEnglish, isAboutHere } from '../src/event_fold.js';
import { canonicalName, idsNamed } from '../api/identity_map.js';
/* server.js prints the idle-cost assumption through aedText, to the fils. */
import { aedText } from '../src/util.js';
/* The real redaction, not a stub: GET /api/settings now answers a
   non-administrator a shape with every credential value blanked, and a stub
   here would let a regression that leaks them again pass. requireAdmin stays
   stubbed open below so the write routes are still reachable from a test. */
import { isAdmin, redactSettings } from '../api/admin_gate.js';
/* The raw-value sampler now refuses to sample a secret-shaped field and
   redacts an object that arrives serialised as a scalar — see api/redact.js.
   The harness evaluates the marked region of server.js as a function body with
   its helpers injected by name, so a helper the region references and this list
   omits is a ReferenceError before the first assertion of every route test. */
import { secretField, redactSampleValue, IDENTITY_DOCS, stripIdentity, withheldNote, photoHref, withPhotos } from '../api/redact.js';
/* The person spine's read side. /api/compliance/drivers groups its roster by
   PERSON now — it counted account rows and called them drivers, 437 of them
   over ~349 people on 2026-09-21 — and the harness evaluates that region as a
   function body with its helpers injected by name, so an identifier the region
   references and this list omits is a ReferenceError before the first
   assertion of every route test. Real rather than stubbed: the grouping IS
   what those tests check, and a stub that placed nobody would let a route
   that had stopped grouping at all come back green. */
import { personMap } from '../api/person_map.js';
/* The HR roster's read side. /api/compliance/drivers puts HR's licence date
   first and attaches HR's document expiries to each person, and that route is
   inside the slice — so the helper is injected, real rather than stubbed: a
   stub would let the route stop reading HR with every test still green. */
import { hrForCompliance } from '../api/hr_roster.js';
import { driverPapers, countPapers, DRIVER_WARN_DAYS } from '../api/driver_papers.js';
/* The tracker roster's read side (FIXLIST C18). /api/live and /api/kpis set
   aside the CABMAN plates the collector's roster says have departed, and both
   routes are inside the slice — real rather than stubbed, because a stub that
   set nothing aside would let either route stop reading the roster with every
   test still green (test/fleet_roster_wiring.test.mjs is the one that checks). */
import { fleetRoster, rosterFor, excludedPlates, exclusionNote } from '../api/fleet_roster.js';
/* The provider alias tables, shared with src/probe.js. /api/schema/raw-fields
   matched raw field names against information_schema alone, so thirteen of
   Uber's fifteen fields read "not promoted to a column" while the collector
   maps every one of them. Injected rather than stubbed because the whole point
   is that both readers use the same table. */
import { RAW_ALIASES } from '../src/probe.js';
/* Who a finding is about, resolved from insight.refs. Real rather than
   stubbed: /api/insights now joins those ids to people, and a stub here would
   let the join come back broken with every route test still green. */
import { refIds, peopleFor, attachPeople } from '../api/insight_people.js';
/* The structured logger. Injected because the mounted slice now uses it — an
   identifier the slice references and this list does not name is a
   ReferenceError the harness reports as an empty body. */
import { log } from '../src/log.js';
/* The shared gap-finder, injected rather than stubbed for the same reason the
   alias tables are: /api/coverage reports continuity for the datasets
   source_day_coverage does not cover, and a stub here would let a regression
   in that computation pass while the page silently went back to saying "not a
   dated source" about the longest feed the product holds. */
import { spanGaps, lastWholeDay } from '../api/coverage_gaps.js';
/* The ledger source's own module, real rather than stubbed for the same reason
   spanGaps is: the statement-import route records its run through these, and a
   stub here would let the count(*)-over-the-whole-table form come back without
   a test noticing. Every call in the route passes db explicitly, so nothing
   here reaches for the production pool. */
import { recordImport, spanOf, tallyBatch, takeTally,
  CADENCE as LEDGER_CADENCE, silence as ledgerSilence } from '../src/sources/ledger.js';
/* The credential paste queue. /api/settings/paste is inside the slice, so
   every name it reaches for has to be here — and until this line existed it
   reached for five that were not, which is a ReferenceError the moment the
   route is called rather than when it is mounted, so nothing noticed.
   `recognise`, `unrecognised` and the file helpers are pure and are the real
   ones; `checkAll` and `proposeKeys` reach the network and a test overrides
   them through `inject` below. */
import { recognise, unrecognised } from '../src/credkit.js';
import { checkAll } from '../src/credcheck.js';
import { proposeKeys } from '../src/credmodel.js';
/* The save-time check. Both settings write routes call it; real here, because
   with no banner rows for a key it touches nothing, and a test that drives a
   save over existing rows injects one whose check it controls. */
import { recordSaved } from '../api/save_check.js';
import { normaliseFiles, crossFile, silentFiles, fileReport,
  boltFollowUp } from '../src/credfiles.js';
/* envOnlyReason: the real one — both settings save routes refuse a destination
   key with it before writing (src/settings.js ENV_ONLY_KEYS). */
import { SETTING_DEFS, envOnlyReason } from '../src/settings.js';
/* server.js imports the liveness handler and the request budget from
   api/ops.js. They are mounted ABOVE the START/END slice (they must run
   before the access layer), so the slice does not reference them today; they
   are imported and injected all the same, under the house rule that every
   server.js import is here, so a later edit that moves a reference into the
   slice meets a defined name instead of a ReferenceError before the first
   assertion of every route test. test/ops_health_budget.test.mjs mounts them
   for real. */
import { makeHealth, makeRateLimiter } from '../api/ops.js';
/* server.js imports it; the route itself is mounted by the *_routes.js
   discovery below like every module's, and the name is injected so a slice
   that ever calls it resolves (CLAUDE.md: a server.js import goes here too). */
import { historyRoutes } from '../api/history_routes.js';
import { teslaFleetRoutes } from '../api/tesla_fleet_routes.js';
import { teslaControlRoutes } from '../api/tesla_control_routes.js';
/* The seat-sensor table reads the "in doubt" threshold from the rules kept on
   To review → Places and rules (sql/schema_v161.sql). */
import { loadRules } from '../src/unbooked_cases.js';
/* The drivers' own page: server.js imports these for the lines above and below
   the slice. The sender is a stand-in here and never the real one: no test may
   hold a function that sends a text. */
import { driverDoor } from '../api/driver_door.js';
import { meRoutes } from '../api/me_routes.js';
import { driverPageRoutes } from '../api/driver_page_routes.js';
import { practice as payPractice } from '../api/pay_gate.js';

export const START = "/* ───────────────────────── overview ───────────────────────── */";
export const END = '/* ───────────────── per-driver detail pages ───────────────── */';

export async function mountAll(db, { serverRoutes = true, inject = {}, pre = null } = {}) {
  const q = (t, p = []) => db.query(t, p).then((r) => r.rows);
  const app = express();
  app.use(express.json());
  /* Middleware that must run BEFORE every route — a stand-in for the access
     layer setting req.fm, so a test can call a write route as a signed-in
     person (test/actor_attribution.test.mjs). */
  if (pre) pre(app);

  const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
    res.status(500).json({ error: 'internal', detail: String(e).slice(0, 300) });
  });
  const endOfDay = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d} 23:59:59.999` : d);
  /* The window comes from the real module now, not a copy. This file's own
     header warns about helpers here drifting from the server's, and `range`
     was doing exactly that: the server learned to honour `?days=` and this
     copy did not, so a route reading a days window would have passed here
     while returning every trip in production. */
  const range = (req) => {
    const [from, to] = winDays(req);
    return [from, to, req.query.platform || null, req.query.fleet || null];
  };
  const W = (alias = '') => {
    const c = alias ? `${alias}.` : '';
    return `${c}local_day BETWEEN $1::date AND $2::date`
      + ` AND ($3::text IS NULL OR ${c}platform=$3)`
      + ` AND ($4::text IS NULL OR ${c}fleet_id=$4)`;
  };
  const F = W();
  const FB = `${F} AND is_booking`;
  const DAYWIN = (col) => `(${col} AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date`;
  const CANON = (col) => `regexp_replace(
    btrim(regexp_replace(lower(${col}), '\\s+', ' ', 'g')),
    '(\\m\\w+)( \\1)+', '\\1', 'g')`;
  const quote = (v) => {
    if (!/^[a-z0-9_]{1,32}$/i.test(String(v))) throw new Error(`unexpected platform name: ${v}`);
    return `'${v}'`;
  };
  const requireAdmin = (_req, _res, next) => next();
  const stub = async () => ({});
  /* describeSettings returns an ARRAY of setting descriptors. Stubbed as {} it
     made /api/settings answer an object, which then read as a shape difference
     against the mock — a finding about the harness, not about the code. */
  const stubList = async () => [];

  const src = readFileSync('api/server.js', 'utf8');
  const injected = {
    q, wrap, range, F, FB, W, DAYWIN, CANON, quote, endOfDay, requireAdmin, win, winDays,
    dubaiSpanSql, CANCEL_CASE, DROPPED_SQL, DECLINED_SQL,
    grainOf, previousWindow, foldGrain, GRAINS, PERIODS, isPeriod, periodPartial, monthLast, monthNow, monthPartial,
    isAdmin, redactSettings, secretField, redactSampleValue, RAW_ALIASES, spanGaps, lastWholeDay,
    IDENTITY_DOCS, stripIdentity, withheldNote, photoHref, withPhotos, personMap,
    hrForCompliance, driverPapers, countPapers, DRIVER_WARN_DAYS, fleetRoster, rosterFor, excludedPlates, exclusionNote,
    refIds, peopleFor, attachPeople, log,
    recordImport, spanOf, tallyBatch, takeTally,
    LEDGER_CADENCE, ledgerSilence, aedText,
    FIX_FRESH: "interval '30 minutes'",
    rollupGrainSql, rollupState: async () => [], yearOnYear, sameChannels, CITY_CONTEXT, foldEvents, isEnglish, isAboutHere, canonicalName, idsNamed,
    /* The response cache object server.js closes over. The harness mounts a
       slice of that file, so anything the slice references has to be here —
       and a stub is right rather than the real cache: these tests assert what
       routes RETURN, and a cache between them and the route would have the
       second call answer from the first. */
    cache: { stats: () => ({ hit: 0, miss: 0, skip: 0, entries: 0, version: 'test' }) },
    describeSettings: stubList, setSetting: stub, deleteSetting: stub, loadSettings: stub,
    /* The routes read config for the things an operator can change without a
       deploy — which fleets exist, chiefly. Injected rather than imported so a
       test never depends on what happens to be in the environment's settings
       table; both fleets are present so a route that narrows to one has
       something to narrow to. */
    config: { uber: { orgs: [{ fleet: 'ecosine' }, { fleet: 'egari' }] } },
    insights: { run: stub }, pool: { query: db.query.bind(db) },
    /* Every api/*_sql.js module, discovered rather than listed.
       This was `...(await import('../api/custody_sql.js'))`, one name written
       out by hand — and the day api/income_sql.js arrived, every route in the
       slice that used it threw ReferenceError. The harness reports that as an
       empty body, so nine assertions across three files failed with `undefined`
       and pointed at the queries rather than at this line.

       Same rule as the schema list and the test runner: a file that exists is
       a file that participates. The suffix is the contract — these modules are
       SQL builders and pure helpers, importable with no side effects, which is
       what makes importing all of them safe. */
    ...Object.assign({}, ...await Promise.all(
      readdirSync('api').filter((f) => f.endsWith('_sql.js'))
        .map((f) => import(`../api/${f}`)))),
    /* The credential paste queue, real. A route that is mounted but throws
       ReferenceError the first time it is called is a route no test can
       reach, and /api/settings/paste was in exactly that state. */
    recognise, unrecognised, checkAll, proposeKeys, SETTING_DEFS, envOnlyReason, recordSaved, historyRoutes, teslaFleetRoutes, teslaControlRoutes, loadRules,
    driverDoor, meRoutes, driverPageRoutes, payPractice, sendSms: stub,
    normaliseFiles, crossFile, silentFiles, fileReport, boltFollowUp,
    makeHealth, makeRateLimiter,
    /* LAST, so a test can replace any of the above.
       ─────────────────────────────────────────────────────────────────────
       Two of the paste route's dependencies call a provider over the
       network — checkAll mints a live Bolt access token — and a test that
       drives the route has to decide what the provider says. That seam has
       to exist somewhere; here it is one option on the shared harness rather
       than a fourth hand-written copy of the injection set, which is the
       drift this file's own header is about. Everything not named stays
       exactly as it is for every other suite. */
    ...inject,
  };
  /* Evaluate an arbitrary fragment of server.js against the same helpers. Tests
     that want ONE route rather than the whole file slice it out and mount it
     here, so they cannot drift from the real injection set — three of them had,
     and all three broke the moment server.js started using a helper their own
     hand-written list did not name. */
  const mountSource = (fragment) => {
    const names = Object.keys(injected);
    // eslint-disable-next-line no-new-func
    new Function('app', ...names, fragment)(app, ...names.map((k) => injected[k]));
  };
  if (serverRoutes) {
    /* Both markers must be found. indexOf returns -1 when a marker is renamed,
       and slice(-1, n) silently yields a fragment or an empty string — so the
       whole of server.js would stop being mounted and every test over it would
       report a clean 404 instead of an error. Fail loudly instead. */
    const a = src.indexOf(START); const b = src.indexOf(END);
    if (a < 0 || b < 0 || b <= a) {
      throw new Error(`api/server.js route markers not found (start=${a}, end=${b}). `
        + 'Update START/END in test/mount.mjs to match the section comments.');
    }
    mountSource(src.slice(a, b));
  }

  /* The transaction runner the write routes take. PGlite has real
     transactions and rolls back when the callback throws, so the harness
     exercises the SAME contract the pool-backed one implements rather than a
     stub — which matters because the dry run IS a rollback, and a stubbed one
     would prove nothing about whether the constraints fire. */
  const tx = pgliteTx(db);
  const deps = { q, wrap, range, endOfDay, F, FB, W, DAYWIN, CANON, win, winDays, rollupGrainSql, tx };
  const mounted = [];
  for (const f of readdirSync('api').filter((x) => x.endsWith('_routes.js'))) {
    const mod = await import(`../api/${f}`);
    for (const [name, fn] of Object.entries(mod)) {
      if (typeof fn !== 'function' || !/Routes$/.test(name)) continue;
      fn(app, deps);
      mounted.push(`${f}:${name}`);
    }
  }

  /* The real server ends with this, after every route and before the static
     handler: an /api path matching nothing is a 404, not the dashboard. It
     lives outside the START/END slice, so mounting it here is what lets a test
     check the behaviour rather than only its position in the source.

     Only when this harness has mounted the whole app. Express fixes middleware
     order at registration, and a test that passes serverRoutes:false goes on to
     add its slice with mountSource AFTERWARDS — so registering the guard here
     unconditionally put it in front of routes that did not exist yet and turned
     every one of them into a 404. Which is the same shadowing bug the guard was
     written to fix, introduced at the other end. */
  if (serverRoutes) {
    /* The error handler the real server registers immediately before the 404,
       mounted here for the same reason the 404 is: it lives outside the
       START/END slice, and a behaviour no test can reach is a behaviour that
       drifts. Without it body-parser's refusals fall through to Express's HTML
       default, which api/public/data.js rewrites into "the server took too
       long" — a size refusal rendered to the operator as a timeout, with an
       invitation to retry that can only fail the same way. Four arguments, so
       Express recognises it as an error handler rather than a route. */
    app.use('/api', (err, req, res, next) => {
      if (res.headersSent) return next(err);
      const tooBig = err?.type === 'entity.too.large' || err?.status === 413;
      if (tooBig) {
        return res.status(413).json({
          error: 'that file is larger than this route accepts',
          limit: err.limit ?? null,
          received: err.length ?? null,
          detail: 'Compress the photo before sending it, or scan the PDF at a lower quality. '
            + 'This is a size refusal, not a timeout: sending the same bytes again will be '
            + 'refused the same way.',
        });
      }
      if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
        return res.status(400).json({ error: 'the request body was not valid JSON',
          detail: String(err.message || '').slice(0, 200) });
      }
      return res.status(500).json({ error: 'internal', detail: String(err).slice(0, 300) });
    });
    app.use('/api', (req, res) => res.status(404).json({
      error: 'no such endpoint', path: req.originalUrl.split('?')[0],
    }));
  }

  const server = app.listen(0);
  /* Idle keep-alive sockets are never reaped here, and that is the point.
     Node closes one after five seconds; the client pools it and reuses it. Both
     of those are timers, and a test that spends half a minute inside PGlite —
     replaying every schema file, seeding a wide fleet — blocks the event loop
     so neither timer runs until it unblocks, and then they run in whichever
     order they please. When the server's close wins, the next request goes out
     on a socket the server has already dropped and the fetch fails with
     ECONNRESET, in a test whose only crime was doing its CPU work between two
     requests instead of before them.

     It reads as a failure of whichever assertion happens to sit after the long
     block — route_smoke's fleet-size check, most recently — and it moves when
     the suite's scheduling moves, which is what makes it so expensive to
     chase: it is reproducible on unmodified code by blocking the loop for
     twenty seconds before any fetch, and not otherwise. These servers live for
     the length of one test process and are never reaped, so a socket held open
     costs nothing. */
  server.keepAliveTimeout = 0;
  const port = server.address().port;
  return {
    app, q, server, port, mounted, deps, mountSource,
    /* Tolerant of a non-JSON body: an unmounted path gets Express's 404 HTML,
       and a caller that throws on it reports a parse error instead of naming
       the route that is missing. */
    get: async (p) => {
      const r = await fetch(`http://127.0.0.1:${port}${p}`);
      const text = await r.text();
      try { return { status: r.status, body: JSON.parse(text) }; }
      catch { return { status: r.status, body: null, raw: text.slice(0, 120) }; }
    },
  };
}

/** Every GET route the application declares, from server.js and every module. */
export function declaredRoutes() {
  const fromServer = [...readFileSync('api/server.js', 'utf8')
    .matchAll(/app\.get\('(\/api\/[^']*)'/g)].map((m) => m[1]);
  const fromModules = readdirSync('api').filter((f) => f.endsWith('_routes.js'))
    .flatMap((f) => [...readFileSync(`api/${f}`, 'utf8')
      .matchAll(/app\.get\('(\/api\/[^']*)'/g)].map((m) => m[1]));
  // Probes call live provider APIs over the network; they are covered by their
  // own allowlist test, not by being executed against a fixture.
  return [...new Set([...fromServer, ...fromModules])].filter((r) => !r.startsWith('/api/probe/'));
}
