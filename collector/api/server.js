// Read/settings API + static dashboard host.
import express from 'express';
import compression from 'compression';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pool, migrate } from '../src/db.js';
import { config } from '../src/config.js';
import { pgTx } from './tx.js';
import { fleetNameRoutes } from './fleet_names_routes.js';
import { smsRoutes } from './sms_routes.js';
import { moneyExportRoutes } from './money_export_routes.js';
import { listExportRoutes, listBody } from './list_export_routes.js';
/* The Action list's query, shared with the Today workbook (api/insights_sql.js). */
import { insightListSql } from './insights_sql.js';
/* The monthly revenue target and the Today workbook (api/target_routes.js);
   the deploy seed of the operator's first target (api/revenue_target.js). */
import { targetRoutes } from './target_routes.js';
import { lowperfRoutes } from './lowperf_routes.js';
import { agentRoutes } from './agent_routes.js';
import { applyTargetSeed, applyWeightCutover } from './revenue_target.js';
import { getConfig as accessConfig } from './access/service.js';
import { importRoutes } from './import_routes.js';
/* The operator's HR roster export: an admin-gated preview and commit, and a
   read every page may use. hrForCompliance is used INSIDE the region
   test/mount.mjs slices (/api/compliance/drivers puts HR's licence date
   first), so it is injected there too — and in test/server_redaction.test.mjs,
   which slices the same route with its own injection set. */
import { hrRosterRoutes } from './hr_roster_routes.js';
import { hrForCompliance } from './hr_roster.js';
import { driverPapers, countPapers, DRIVER_WARN_DAYS } from './driver_papers.js';
import { describeSettings, setSetting, deleteSetting, loadSettings, recordCredentialVisibility } from '../src/settings.js';
import { recognise, unrecognised } from '../src/credkit.js';
import { checkAll } from '../src/credcheck.js';
import { recordSaved } from './save_check.js';
import { proposeKeys } from '../src/credmodel.js';
/* Several credential files at once, each keeping its own name. The filename is
   evidence — two files held the same Bolt token on 2026-09-22 and only their
   names showed it — so it travels with the value all the way to the verdict.
   NOTE FOR ANY EDIT HERE: /api/settings/paste is inside the region
   test/mount.mjs evaluates as a function body, so every name this line
   introduces must also appear in that file's injection set or the whole API
   suite dies with a ReferenceError before its first assertion. */
import { normaliseFiles, crossFile, silentFiles, fileReport,
  boltFollowUp } from '../src/credfiles.js';
import { SETTING_DEFS, envOnlyReason } from '../src/settings.js';
/* The one definition of a cancellation and of who caused it — see
   api/cancellation_sql.js, which carries the measurements. */
import { CANCEL_CASE, DROPPED_SQL, DECLINED_SQL } from './cancellation_sql.js';
import { win, winDays, dubaiSpanSql, grainOf, previousWindow, foldGrain,
  isPeriod, periodPartial, monthLast, monthNow, monthPartial } from './window.js';
import { rollupGrainSql, rollupState, refreshRollups } from '../src/rollup.js';
import { yearOnYear, sameChannels } from '../src/seasonal.js';
import { CONTEXT as CITY_CONTEXT } from '../src/dubai_tourism.js';
import { foldEvents, isEnglish, isAboutHere } from '../src/event_fold.js';
import { canonicalName, idsNamed } from './identity_map.js';
import { responseCache } from './cache.js';
import { platformFares, platformPayouts, platformStatements, payoutPeople, fleetIncome, PAYOUT_MONEY_DAY,
  uberFeesFromRollup, uberFeeFields, faresMoney } from './income_sql.js';
import { resolveOpenFill, applyFillToPlatforms, nameDerived, heldFill, filedStatement, runningWeekSql, runningWeekOf, RUNNING_WEEK_WHY } from './statement_fill_sql.js';
import { teslaRoutes } from './tesla_routes.js';
/* The two addresses that answer one job on GitHub and nobody else. */
import { teslaKeeperRoutes } from './tesla_keeper_routes.js';
/* What every Tesla last said about itself (src/sources/tesla.js), its needs and
   its predicted range. Reads our own tables and never calls Tesla. */
import { teslaFleetRoutes } from './tesla_fleet_routes.js';
import { teslaControlRoutes } from './tesla_control_routes.js';
import { closeLost } from '../src/tesla_control.js';
import { fleetRosterRoutes } from './fleet_roster_routes.js';
import { wageSheetRoutes } from './wage_sheet_routes.js';
import { cancellationRoutes } from './cancellation_routes.js';
import { startWarmer } from './warm.js';
import { startAlerts } from './alerts.js';
import { log } from '../src/log.js';
/* Money in a sentence the server writes, to the fils like every page (the
   ruling of 2026-09-23). test/mount.mjs injects it into the mounted slice. */
import { aedText } from '../src/util.js';
/* The operator ledger's own module. The import route below is the only thing
   that writes this source, and until now it recorded the run inline — a
   count(*) over the whole table under a hard-coded fleet. src/sources/ledger.js
   holds what a ledger run means; see its header. */
import { recordImport, spanOf, tallyBatch, takeTally,
  CADENCE as LEDGER_CADENCE, silence as ledgerSilence } from '../src/sources/ledger.js';
import { economicsRoutes } from './economics_routes.js';
import { driverRoutes } from './driver_routes.js';
import { vehicleRoutes } from './vehicle_routes.js';
/* #feeds: which cars Uber lists as active are sending seat-sensor and FMS data.
   A route module like the others, mounted below the per-driver marker — so
   test/mount.mjs discovers and mounts it itself and its slice needs nothing. */
import { feedRoutes } from './feed_routes.js';
import { cohortRoutes } from './cohort_routes.js';
import { analyticsRoutes, analystRoutes } from './analytics_routes.js';
import { rosterRoutes } from './roster_routes.js';
import { dayRoutes } from './day_routes.js';
import { segmentRoutes, slotRoutes } from './segment_routes.js';
import { unauthorizedRoutes } from './unauthorized_routes.js';
import { forecastRoutes } from './forecast_routes.js';
import { playbookRoutes } from './playbook_routes.js';
import { retentionRoutes } from './retention_routes.js';
import { tripRoutes } from './trip_routes.js';
import { authRoutes } from './auth_routes.js';
import { exportRoutes } from './export_routes.js';
import { supplyRoutes } from './supply_routes.js';
import { capacityRoutes } from './capacity_routes.js';
/* The payout register: what each platform actually transferred to the bank and
   on which date. Its own module because the figure #reconcile has been calling
   "bank payout" is not a transfer at all, and the two must be able to sit on
   the same page without either being mistaken for the other. */
import { payoutRoutes } from './payout_routes.js';
import { revenueRoutes, receiptRoutes } from './revenue_routes.js';
import { placeEnds, placeAt, RATE_SQL, forgone, rateBasis, NO_RATE } from './place_sql.js';
import { isStuck, stuckRule, stuckReason, SENSOR_OF } from './seat_sensor_sql.js';
import { loadRules } from '../src/unbooked_cases.js';
/* The seat-sensor providers and the rule that counts one ride once across
   them. An api/*_sql.js module, so test/mount.mjs injects it by discovery. */
import { occCountsOnce, occSourceLabel, occBySource, occCoverageBySource, OCC_DEDUPE_RULE,
  OCC_SOURCE_LABEL } from './occupancy_sql.js';
import { onlineRoutes } from './online_routes.js';
import { reconcileRoutes } from './reconcile_routes.js';
import { performerRoutes } from './performer_routes.js';
import { compareRoutes } from './compare_routes.js';
import { performanceRoutes } from './performance_routes.js';
import { statusRoutes } from './status_routes.js';
/* Data retention: the record of the nightly pass (Settings) and the
   "thinned by retention before <date>" header on every page that reads past
   it (src/data_retention.js). Both used outside test/mount.mjs's slice. */
import { dataRetentionRoutes } from './data_retention_routes.js';
import { retentionNotes } from './data_retention_notes.js';
import { onlineHoursRoutes } from './online_hours_routes.js';
/* The series behind a page's hero tile, in one request (the sparklines). */
import { historyRoutes } from './history_routes.js';
/* Where a car was at a moment or over a stretch, in the gazetteer's words —
   the assistant's "historical location based on time" (2026-10-13). */
import { whereRoutes } from './where_routes.js';
import { samePersonRoutes } from './sameperson_routes.js';
/* Charging from PowerDrive: wallets, the links to our people, sessions by car
   (api/charging_routes.js over src/sources/yocharge.js). */
import { chargingRoutes } from './charging_routes.js';
import { cardRoutes } from './card_routes.js';
/* Flights landing at DXB and DWC (OpenSky) beside the fleet's airport trips,
   and how the two move together — GET /api/airport (api/airport_routes.js
   over src/sources/flights.js). Mounted outside the slice test/mount.mjs
   evaluates; its mountAll discovers *_routes.js itself. */
import { airportRoutes } from './airport_routes.js';
import { uberLiveMoneyRoutes } from './uber_live_money_routes.js';
import { publicApiRoutes, publicCors } from './public_api_routes.js';
import { driverCategoryRoutes } from './driver_category_routes.js';
import { driverAccountRoutes } from './driver_account_routes.js';
import { earningsBreakdownRoutes } from './earnings_breakdown_routes.js';
/* Where the money is: the fleet's and one driver's statement (docs/WHERE-THE-MONEY-PLAN.md). */
import { whereMoneyRoutes } from './where_money_routes.js';
import { netSplitRoutes } from './net_split_routes.js';
import { investorRoutes } from './investor_routes.js';
/* The garage: visits, costs and the cars off the road (docs/GARAGE-PLAN.md). */
import { garageRoutes } from './garage_routes.js';
import { carRoutes } from './car_routes.js';
import { costRoutes } from './cost_routes.js';
import { accidentRoutes } from './accident_routes.js';
import { safetyRoutes } from './safety_routes.js';
import { garageHistoryRoutes } from './garage_history_routes.js';
import { payRoutes } from './pay_routes.js';
import { payRunRoutes } from './pay_run_routes.js';
import { salikRoutes } from './salik_routes.js';
import { fineRoutes } from './fine_routes.js';
/* The driver's own page: his door, what he reads, and the office's side. */
import { driverDoor } from './driver_door.js';
import { meRoutes } from './me_routes.js';
import { driverPageRoutes } from './driver_page_routes.js';
import { practice as payPractice } from './pay_gate.js';
import { sendSms } from '../src/smsala.js';
import { workRoutes } from './work_routes.js';
import { serviceRoutes } from './service_routes.js';
import { bankFileRoutes } from './bank_file_routes.js';
/* Unauthorized trips that become money: cases, decisions, what was received
   (docs/COMPANY-SYSTEM-PLAN.md section 5A). */
import { unbookedRoutes } from './unbooked_routes.js';
/* RUN (docs/RUN-PLAN.md): what the company needed so that it runs here alone. */
import { peopleRoutes } from './people_routes.js';
import { pictureRoutes } from './picture_routes.js';
import { todoRoutes } from './todo_routes.js';
import { shiftRoutes } from './shift_routes.js';
import { cashboxRoutes } from './cashbox_routes.js';
import { fleetAddRoutes } from './fleet_add_routes.js';
import { leaverRoutes } from './leaver_routes.js';
import { payMonthRoutes } from './pay_month_routes.js';
import { ownTargetRoutes } from './own_target_routes.js';
import { hrRoutes } from './hr_routes.js';
import { textRoutes } from './text_routes.js';
import { upkeepRoutes } from './upkeep_routes.js';
import { deskRoutes } from './desk_routes.js';
import { cashStopRoutes } from './cash_stop_routes.js';
import { reachRoutes } from './reach_routes.js';
import { cashTakenRoutes } from './cash_taken_routes.js';
/* The hand-in SMS receipt, queued after a saved cash_deposit when sms_receipt is on (D5). */
import { queueCashReceipt } from '../src/cash_receipt_sms.js';
import { registerRoutes } from './register_routes.js';
/* Folding two people into one, and moving the money with them — the operation
   src/persons.js refuses to do by itself the moment either carries an entry. */
import { personMergeRoutes } from './person_merge_routes.js';
import { ledgerRoutes, ledgerWriteRoutes, ledgerReceiptRoutes,
  ledgerExposureRoutes, ledgerRegisterRoutes, ledgerPeopleRoutes,
  ledgerPolicyRoutes } from './ledger_routes.js';
import { probeRoutes } from './probe.js';
import { adminGate, isAdmin, redactSettings } from './admin_gate.js';
/* The one place that decides what a reader with no credential may see of a
   person. api/redact.js holds the rule and the production measurements behind
   it; three routes in this file are the boundary it guards. Imported rather
   than re-derived: a second matcher is a second answer, and the one that drifts
   is always the one nobody re-reads. Its header is also where the deliberate
   exclusions live — phone and email STAY, because the operator asked for them
   and four pages render them. */
import { secretField, redactSampleValue, IDENTITY_DOCS, stripIdentity, withheldNote, photoHref, withPhotos } from './redact.js';
/* Who a finding is about, resolved from the ids the rule engine already
   stored. api/insight_people.js carries the reasoning and the query. */
import { refIds, peopleFor, attachPeople } from './insight_people.js';
/* WHO A DRIVER IS, ASKED ONCE — the read side of the person spine that
   src/persons.js materialises into driver + driver_platform_id.
   ─────────────────────────────────────────────────────────────────────────
   Imported here for /api/compliance/drivers, which counted ACCOUNT ROWS and
   called them drivers: measured on production 2026-09-21, 437 rows over 810
   accounts belonging to ~349 people, under a banner reading "140 drivers
   cannot legally work". Every other surface in this product now reports
   people, so this page disagreed with all of them.

   NOTE FOR ANYONE ADDING AN IMPORT TO THIS FILE: test/mount.mjs slices the
   route region out of here and evaluates it as a function body with its
   helpers injected BY NAME, so an identifier the slice references and that
   file does not inject is a ReferenceError before the first assertion of
   every API test — reported as an empty response body, which points at the
   query rather than at the import. `personMap` is in that list, and in
   test/server_redaction.test.mjs's own smaller injection set for the same
   reason. */
import { personMap } from './person_map.js';
import { BOOKING_CHANNELS, channelHealthSql, channelHealth, healthFor } from './channels_sql.js';
import { RAW_ALIASES } from '../src/probe.js';
/* Sign-in and access (ULM). The layer is mounted below, BEFORE the response
   cache: a cache hit never reaches a route, so a guard at the route would not
   run for a cached answer. collector/docs/ULM-DESIGN.md is the design. */
import { accessLayer } from './access/middleware.js';
import { accessRoutes, housekeeping as accessHousekeeping } from './access/routes.js';
import { goliveSweep } from './access/golive_routes.js';
/* Passkeys and single sign-on, off until the Owner turns them on (ULM-DESIGN
   §5.1, §14 decision 3): api/access/signin_methods.js. */
import { signinMethodRoutes } from './access/signin_methods.js';
import { bootstrapOwner } from './access/service.js';
import { bootRescue, keyState } from './access/rescue.js';
import { INTERNAL_TOKEN } from './access/internal.js';
/* Liveness and the per-client request budget, both mounted before the caller
   is identified — api/ops.js. */
import { makeHealth, makeRateLimiter } from './ops.js';
/* A change sent twice because its answer was lost is written once. */
import { onceOnly } from './once_only.js';

process.on('unhandledRejection', (e) => log.error('api', 'unhandledRejection', { err: String(e) }));

const __dir = dirname(fileURLToPath(import.meta.url));
const app = express();

/* Nothing was compressed. The front end is 528kb of JavaScript and CSS on disk
   and 528kb was what went down the wire — app.js alone is 137kb, and it is on
   the critical path of every view. Gzipped the same bundle is 152kb. On a phone
   that difference is most of the wait before anything is drawn, and the API's
   JSON answers compress harder still: a directory response is mostly repeated
   column names.

   Mounted first so it wraps everything after it, cached API answers included.
   The default filter already skips what must not be recompressed — woff2, the
   marker PNGs — and skips bodies under 1kb, where the header costs more than
   the saving. Nothing here streams, so there is no response left half-written
   waiting on a flush. */
app.use(compression({
  /* The warmer and the stale-revalidate path fetch their own endpoints over
     loopback to fill the cache. Nobody reads those bytes — the body is parsed
     and dropped — so compressing them is CPU spent on the same box that is
     meant to be answering readers. Twenty paths across four windows, every few
     minutes. */
  filter: (req, res) => req.get('x-fm-internal') !== INTERNAL_TOKEN && compression.filter(req, res),
}));
/* THE CLIENT'S ADDRESS, WHICH THIS APP HAS NEVER SEEN.
   ─────────────────────────────────────────────────────────────────────────
   Express reports the address of whatever connected to it, and on DigitalOcean
   App Platform that is always the platform's load balancer — so `req.ip` has
   been one constant, useless address for every request this application has
   ever served. Nothing read it, so nothing noticed.

   The driver ledger changes that. Until ULM exists, a money entry is attributed
   by a typed supervisor name plus an IP and a timestamp, and an IP that is the
   same on every row carries no information at all: the audit column would look
   populated and prove nothing, which is worse than leaving it null.

   `1` and not `true`: `true` trusts the WHOLE X-Forwarded-For chain, so a
   client that sends its own header prepends any address it likes and Express
   believes it. One hop is the platform's own proxy and nothing beyond it is
   trusted. If a CDN is ever put in front of this app the number goes to 2 —
   and it must be counted, never guessed, because too high is a forgeable
   address recorded as fact. */
app.set('trust proxy', 1);

/* SECURITY HEADERS (ULM-DESIGN §9.3), on every answer.
   The script policy allows inline script because the page has some it needs —
   the pre-paint skin script in index.html and an avatar's onerror in ui.js —
   and a policy that broke the live product would be switched off, protecting
   nothing. What it does close: framing by another site (clickjacking), plugins,
   a <base> rewrite, form posts to other sites, and every connection that is
   not this origin. Images may come from any https host: map tiles and the
   platforms' driver photos. */
app.disable('x-powered-by');
const CSP = ["default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:", "font-src 'self' data:", "connect-src 'self'", "worker-src 'self'",
  "manifest-src 'self'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'"].join('; ');
app.use((req, res, next) => {
  res.set('Content-Security-Policy', CSP);
  res.set('X-Frame-Options', 'DENY');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  res.set('Permissions-Policy', 'geolocation=(), microphone=(), payment=(), usb=()');
  if (req.secure || String(req.get('x-forwarded-proto') || '').startsWith('https')) {
    res.set('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
});

/* A list on its way to an Excel file is the one body that may be longer. */
app.use('/api/export/list.xlsx', listBody());
app.use(express.json({ limit: '256kb' }));

/* Not ready is a state, not a failure — and it must not look like either a
   healthy answer or a dead process.

   Boot used to be migrate().then(listen): nothing bound the port until every
   migration had applied. Correct against the failure it was written for (a
   broken schema serving 500s behind a green check), and fatal against a slower
   one: with the database busy — a collection run, a rollup, a cache-warm sweep
   — idempotent no-op migrations took over a minute, the platform's readiness
   probe found a closed port eleven times, declared the deploy failed, and
   rolled the app back to the previous commit. The deploy did not fail; it was
   not finished being measured.

   So the port binds immediately and this gate answers 503 (with Retry-After)
   on every /api route except /api/health until migrate() resolves. Health
   answers 200 from the moment the process is up — it means "the process is
   alive", and says migrating:true while that is the whole truth. A failed
   migration still exits the process: fail-closed is unchanged, only fail-slow
   stopped being read as failure. */
/* CORS for the public driver API, ABOVE the start-up 503, the request budget
   and the access gate: their refusals must reach the other site's browser
   readable, and a preflight must be answered even once sign-in is required
   (api/public_api_routes.js publicCors; found by the independent review). */
app.use('/api/public/v1', publicCors());
let migrationsDone = false;
app.use((req, res, next) => {
  if (migrationsDone || !req.path.startsWith('/api/') || req.path === '/api/health') return next();
  res.set('retry-after', '5');
  return res.status(503).json({ error: 'starting', detail: 'migrations are still applying — retry shortly' });
});

/* LIVENESS, THEN THE REQUEST BUDGET — both before the caller is identified.
   ─────────────────────────────────────────────────────────────────────────
   Liveness: the process is up and the event loop is turning. Nothing more —
   a liveness probe that touches the database restarts a healthy container
   every time the database hiccups. The route was always memory-only, but it
   was registered below `app.use(access.identify)`, and identify() queries
   access_config for every /api path first; with the pool full of slow reads
   the platform's probe queued behind them, timed out, and the restart emptied
   the cache (the loop /api/ready's comment describes). Registered here it
   answers before identify(), the budget and the cache, and also says which
   commit and which front end this process serves — api/ops.js has the fields
   and the measurements.

   The budget (api/ops.js): 600 reads and 60 changes a minute, 20 assistant
   questions per 10 minutes and 10 provider-calling actions an hour, 429 with
   Retry-After beyond that. Two of them: a wide one per network address before
   identify(), so a flood costs no access_config query, and the real one after
   it, per person signed in (the office shares one address). The process's own warmer and refresh
   are exempt by the same isInternal() rule identify() uses for kind 'system',
   and so is every other self-call — the assistant's tool calls above all,
   which come over loopback with the asker's cookie (api/ops.js, selfCall()).

   `shellHash` is read through a getter: it is computed far below, with the
   static files, and is initialised long before anything can connect. */
const requestBudget = makeRateLimiter({ log, wide: true });
const personBudget = makeRateLimiter({ log });
/* A driver signed in on his own page opens /api/me/* and nothing else, this
   address included (api/driver_door.js). It sends no text while the page is off,
   and none at all on a server started for practice. */
const door = driverDoor({ db: pool, tx: pgTx(pool), log, send: payPractice() ? null : sendSms });
app.use(door.early);
app.get('/api/health', makeHealth({
  migrating: () => !migrationsDone,
  frontend: () => shellHash,
  limiter: requestBudget,
  people: personBudget,
}));
app.use(requestBudget);

/* Read responses are cached against a data version, not a clock — see
   api/cache.js. Registered before the routes so a hit never reaches one, and
   after the body parser so a POST is still parsed normally on its way past.

   Set CACHE=off to serve everything live; the numbers are identical either
   way, so this is a lever for diagnosing a stale-looking page rather than a
   behaviour switch. */
/* WHO IS CALLING, AND MAY THEY HAVE THIS — before the cache (see the import). */
const access = accessLayer({ db: pool, log });
app.use(access.identify);
app.use(door.stand);
app.use(personBudget);
app.use(access.gate);
/* After the gate, so a second send is allowed or refused like the first. */
app.use(onceOnly());
/* Before the cache, so a hit carries it too: x-fm-retention on the routes
   that read a range the data-retention pass has thinned or removed
   (api/data_retention_notes.js READERS). Sets nothing until a pass has run
   with RETENTION_MODE=on. */
app.use(retentionNotes({ read: (sql, params) => pool.query(sql, params).then((r) => r.rows) }));

const cache = responseCache({
  pool,
  enabled: String(process.env.CACHE || '').toLowerCase() !== 'off',
});
/* ONE ROUTE'S ANSWER DEPENDS ON THE CALLER, AND THE CACHE KEYS ON THE URL.
   ─────────────────────────────────────────────────────────────────────────
   api/cache.js keys every entry on req.originalUrl and nothing else, which was
   exactly right for as long as every cached answer was a function of the URL.
   /api/compliance/drivers stopped being one below, where it began withholding
   licence numbers and Emirates IDs from a caller who presents no admin token.
   Left cached, the sequence that undoes that fix is one an operator performs
   by accident: they open the page with their token, the full body — 123 real
   Emirates IDs, measured on production 2026-09-05 — is stored under the plain
   URL, and the next anonymous GET of the same URL is served it out of the map
   without ever reaching the route. The redaction would be correct and
   completely ineffective, which is the worst of the three possible states
   because it reads as fixed.

   /api/settings has the same property and cache.js handles it by name in its
   own NEVER list. This one is named here instead, because the reason lives
   here rather than there: it is not "this is cheap enough to serve live", it
   is "this route varies by caller and the cache cannot see the caller".

   Skipped outright rather than keyed by token. Keying would cache an admin
   body, and a copy of the fleet's identity documents sitting in a shared
   process map for the lifetime of a data version is a worse thing to hold than
   the two queries it saves. The route is a 300-row read.

   /api/export/trips.csv also varies by caller and needs no entry: it answers
   with res.write, and cache.js only ever intercepts res.json. */
/* /api/driver/profile and /api/admin-mode too: both ask isAdmin() and answer
   differently for the caller (the profile's identity documents; "you are an
   administrator"). The profile was cached by address, so the first
   administrator to open a person put that person's documents into the
   shared copy (security review, 2026-09-28). */
/* /api/me/*: every answer is one driver's own. */
const VARIES_BY_CALLER = ['/api/compliance/drivers', '/api/driver/profile', '/api/admin-mode', '/api/me/'];
app.use('/api', (req, res, next) => (
  VARIES_BY_CALLER.some((p) => req.originalUrl.split('?')[0].startsWith(p))
    ? next()
    : cache(req, res, next)));
/* A narrowed reader's statements run under row-level security from here on
   (src/fleet_scope.js) — after the cache, so its own queries stay unscoped. */
app.use(access.rlsScope);

/* A slow query is the most common reason a panel renders as a skeleton, and
   until now nothing on the server said WHICH one. bin/render-audit.mjs can see
   that #reconcile did not fill inside its settle window; it cannot see that
   one of the four statements behind it cost ten seconds while the other three
   cost forty milliseconds, and neither could anyone reading the logs. The
   answer took a deploy per guess.

   So a statement slower than SLOW_QUERY_MS says so, once, with its own opening
   line — enough to identify it in the file it came from. The threshold is
   deliberately well above a normal page: this is for finding the panel that
   times out, not for narrating the working ones. */
const SLOW_MS = Number(process.env.SLOW_QUERY_MS || 2500);
const q = async (text, params) => {
  const t0 = Date.now();
  try {
    return (await pool.query(text, params)).rows;
  } finally {
    const ms = Date.now() - t0;
    if (ms >= SLOW_MS) log.warn('api', 'slow query', { ms, sql: String(text).replace(/\s+/g, ' ').trim().slice(0, 150) });
    if (ms >= PLAN_MS) logPlan(text, params, ms);
  }
};
/* THE PLAN BESIDE THE SLOW LINE (SPD, 2026-10-05). The line above names the
   statement; it cannot say why it was slow, and only the unauthorized list
   had an EXPLAIN route, so every other slow statement took a deploy per
   guess. A statement over PLAN_QUERY_MS (5 s) now logs its plan — plain
   EXPLAIN, which plans and does not run it again — once per statement head
   per process, after the response, never in its way. */
const PLAN_MS = Number(process.env.PLAN_QUERY_MS || 5000);
const planned = new Set();
function logPlan(text, params, ms) {
  const head = String(text).replace(/\s+/g, ' ').trim().slice(0, 150);
  if (planned.has(head) || planned.size > 200 || /^\s*EXPLAIN/i.test(text)) return;
  planned.add(head);
  pool.query(`EXPLAIN ${text}`, params).then((r) => {
    const plan = r.rows.map((x) => x['QUERY PLAN']).join('\n');
    log.warn('api', 'slow query plan', { ms, sql: head, plan: plan.slice(0, 6000) });
  }).catch(() => {});
}
/* A 500 body used to carry the driver's own message, which names the storage
   engine, the column and the type ("invalid input syntax for type timestamp
   with time zone"). The full error is logged; the caller gets a reference to
   quote. The real fix for this class of bug is test/route_smoke.test.mjs,
   which executes every route rather than grepping for it. */
import { moneyGrainSql } from './money_grain_sql.js';
import { vehicleLatest, peopleCountStored, personKeyStored, NAMED, JOIN_TRIP, personFold, custodyRefs, custodyNames } from './custody_sql.js';
import { TELEMETRY_PLATES, LATEST_FIX, REAL_FIX, ROSTER_KEEP, NEWEST_TRACKER, NEWEST_POSITION, NEWEST_PLATFORM_STATUS,
  MAX_PLAUSIBLE_KMH } from './telemetry_sql.js';
/* The tracker roster's read side (FIXLIST C18): which CABMAN plates the
   collector has set aside, and the sentence a page prints about it. Also in
   test/mount.mjs's injected list — the harness evaluates this file's routes
   as a function body, and a name it omits is a ReferenceError there. */
import { fleetRoster, rosterFor, excludedPlates, exclusionNote } from './fleet_roster.js';
import { spanGaps, lastWholeDay } from './coverage_gaps.js';
/* The one place the alerts-per-distance rule lives. Every page that prints a
   safety rate reads it from here, so the fleet headline and the per-vehicle
   and per-driver tables cannot disagree about which days they measured. */
import { alertCoverage, alertRate, alertRateReason, drivingCount, deviceCount, DEVICE_FAULT_SQL, WATCHED_PLATES_SQL } from './alert_coverage_sql.js';
import { makeWrap } from './wrap.js';
/* Moved to api/wrap.js so the late-failure branch can be exercised by a test
   rather than reasoned about — see the comment there. */
const wrap = makeWrap({ log });

// Writes (credential changes) require ADMIN_TOKEN via the x-admin-token header,
// and an API with no ADMIN_TOKEN refuses every write rather than running open.
// See api/admin_gate.js for why, and for the deploy ordering that fix demands.
const requireAdmin = adminGate({ warn: (m) => log.warn('api', m) });

/* filters: ?from=&to=&platform=&fleet=
   Bounds are Dubai-local calendar dates, matched against trip_norm.local_day.
   Binding a bare date string against a timestamptz made it UTC, so every range
   lost the Dubai day's 00:00-04:00 trips at one end and gained a phantom
   partial day at the other — which for a fleet whose airport work starts at
   03:00 is a material slice. `endOfDay` existed only to paper over that in UTC
   and is no longer needed here; it is still exported for the detail routes,
   which bind against raw timestamps. */
const endOfDay = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d} 23:59:59.999` : d);

/* A date that is not a date must not reach Postgres as one. The shape check
   alone was not enough: `2026-13-45` matches ten digits and two dashes, passes
   straight through, and 500s inside Postgres with "date/time field value out of
   range". The round-trip through Date is what actually distinguishes a
   well-formed string from a real day. */
/* Platform names come from our own `trip.platform` column, but they are being
   interpolated into SQL rather than bound, so they are quoted explicitly. A
   value that is not a plain identifier is rejected rather than escaped. */
const quote = (v) => {
  if (!/^[a-z0-9_]{1,32}$/i.test(String(v))) throw new Error(`unexpected platform name: ${v}`);
  return `'${v}'`;
};

const asDate = (v, fallback) => {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return fallback;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? fallback : s;
};
const range = (req) => {
  /* `days` too, not only from/to — see api/window.js. The hash router carries
     ?days=30 and the front end turns it into from/to before every fetch, so a
     caller reading the API directly got `days` silently ignored and every trip
     the fleet has ever taken, under a thirty-day label. */
  const [from, to] = winDays(req);
  return [from, to, req.query.platform || null, req.query.fleet || null];
};
/* The window predicate, optionally table-qualified. It was a bare string, and
   the moment a query joined a second table that also has `platform` and
   `fleet_id` — vehicle_current_driver does — Postgres rejected the whole
   statement as ambiguous at parse time. /api/vehicles was returning a 500 on
   every single call in production because of it, which the front end turned
   into "Could not load this view" over the entire Vehicles page. */
const W = (alias = '') => {
  const c = alias ? `${alias}.` : '';
  /* The raw requested_at range says the same days again (local_day IS the
     Dubai date of requested_at), so no row changes — but it is a predicate
     the (fleet_id, requested_at) and (platform, requested_at) indexes can
     range over. Written on local_day alone, /api/kpis at 90 days with a fleet
     was planned as a walk of the whole of trip in plate order with the window
     as a filter (logged plan, SPD 2026-10-05; 19.2 s). The DAYWIN fix in
     api/driver_routes.js is the same idea. */
  return `${c}local_day BETWEEN $1::date AND $2::date`
    + ` AND ${c}requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')`
    + ` AND ${c}requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`
    + ` AND ($3::text IS NULL OR ${c}platform=$3)`
    + ` AND ($4::text IS NULL OR ${c}fleet_id=$4)`;
};
const F = W();

/* When a tracker counts as reporting.
   ─────────────────────────────────────────────────────────────────────────
   Written once because it was about to be written twice: /api/live measured
   staleness on the FIX and /api/kpis measured it on the POLL, and two
   endpoints disagreeing about which vehicles are live is worse than either
   being slightly wrong.

   Thirty minutes, and the number is measured rather than reasoned. Eleven was
   the first answer — two missed cycles of a five-minute poll — and it was
   argued from the poll interval instead of from what the fixes actually do.
   Against the live fleet it counted 13 vehicles of 130 as reporting, while 58
   had fixes inside a quarter of an hour and 85 inside half of one: these
   trackers routinely answer eleven to fifteen minutes behind, so the tight
   threshold called forty-five working vehicles dead.

   Half an hour is six poll cycles. It is comfortably past the cadence the
   fleet actually reports at and nowhere near the dormant trackers, which are
   silent for days — twenty-five of them are, and they are counted separately
   because "has stopped reporting" is a different fact from "is late". */
const FIX_FRESH = "interval '30 minutes'";



/* A Dubai-local day window for the tables that are keyed on a raw timestamp
   rather than on trip_norm's local_day: alert, occupancy_segment,
   telemetry_snapshot, ledger_entry.

   These bound `col BETWEEN $1 AND $2` with bare calendar strings, so
   to='2026-08-21' meant 2026-08-21T00:00:00Z — 04:00 Dubai — and everything
   after 4am on the last requested day was silently dropped. Since the front
   end's default window ends on today, the live Unauthorized page was rendering
   all zeros for the current day, every day. */
/* The Dubai-day test, PLUS the same window as a range on the raw column
   (Dubai midnight of $1 to Dubai midnight after $2 — identical rows) so the
   planner can use the column's own index. The cast alone hid every
   started_at / occurred_at index: occupancy_segment and alert were read
   whole on every windowed query — measured on production 2026-10-05, the
   driver unauthorized route cost 13.9 s for a one-day window with no rows,
   and alert day scans ran 5–31 s. */
const DAYWIN = (col) => `((${col} AT TIME ZONE 'Asia/Dubai')::date BETWEEN $1::date AND $2::date`
  + ` AND ${col} >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')`
  + ` AND ${col} < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai'))`;

/* Collapse a driver name to one key per person: lower-cased, whitespace
   normalised, and with a repeated surname folded ("Asad Khan Khan" is one
   human). No provider shares a driver id with another, so the name is the only
   key that spans platforms — and grouping on the raw string split people
   across their own spellings on three separate pages. */
/* The one definition, imported rather than repeated. This was a second copy of
   personFold, character for character, and sql/schema_v20.sql now stores a
   third as a generated column. Three copies of "what makes two records the same
   human" is how one person quietly becomes two on a page nobody was looking at,
   so there are two left — the JS one here and the stored one — and
   test/person_key.test.mjs asserts they agree on the names that made the fold
   necessary. */
const CANON = personFold;
// Bookings only. A telematics row is a GPS-derived journey, and the same
// physical trip is recorded by BOTH the ride platform and the tracker — summing
// them counts it twice. See sql/schema_v7.sql.
const FB = `${F} AND is_booking`;

/* Liveness (/api/health) is registered near the top of this file, above the
   access layer, so that it never waits on the pool — see "LIVENESS, THEN THE
   REQUEST BUDGET" and api/ops.js. */

/* Readiness: can this instance actually answer? A green health check in front
   of a missing view is worse than a red one, because it routes users to it. */
/* Readiness must not queue behind the data.
   ─────────────────────────────────────────────────────────────────────────
   The pool holds eight connections. Eight concurrent heavy queries — a cold
   cache after a deploy, or a wide window nobody has warmed — take all of them,
   and this check then waits its turn. Measured during a sweep of the API at a
   ninety-day window: 81 seconds, against 0.27 when asked on its own.

   That is a feedback loop, not just a slow endpoint. The platform's health
   check times out, the app is restarted, the restart empties the response
   cache, and the next wave of traffic is entirely cold — which is how a busy
   minute becomes an outage. It matches the 521s and 522s seen from the edge
   earlier today.

   The answer it gives changes only when a migration runs, so it is remembered.
   A ready process answers from memory and never touches the pool; a process
   that is NOT ready re-checks almost immediately, because that is the state
   worth being impatient about. */
let readyMemo = null;
app.get('/api/ready', wrap(async (_, res) => {
  const need = ['trip_norm', 'trip_ext', 'source_day_coverage'];
  const TTL_OK = 30000, TTL_BAD = 2000;
  if (readyMemo && Date.now() - readyMemo.at < (readyMemo.body.ready ? TTL_OK : TTL_BAD)) {
    return res.status(readyMemo.status).json(readyMemo.body);
  }
  const answer = (status, body) => {
    readyMemo = { at: Date.now(), status, body };
    return res.status(status).json(body);
  };
  try {
    const [row] = await q(
      `SELECT ${need.map((v, i) => `to_regclass('${v}') IS NOT NULL AS v${i}`).join(', ')}`);
    const missing = need.filter((_, i) => !row[`v${i}`]);
    if (missing.length) return answer(503, { ready: false, reason: 'schema incomplete', missing });
    return answer(200, { ready: true, views: need });
  } catch (e) {
    /* Not remembered as long: "the database was unreachable a moment ago" is
       exactly the claim that should expire quickly. */
    return answer(503, { ready: false, reason: 'database unreachable' });
  }
}));

/* ───────────────────────── overview ───────────────────────── */

/* Two ways to get a date out of a row, and which one you need depends on what
   the column IS. Both of them, because getting this wrong is silent.
   ─────────────────────────────────────────────────────────────────────────
   node-postgres parses a DATE into a Date at LOCAL midnight and a TIMESTAMPTZ
   into a Date at the instant, and neither of those survives
   `.toISOString().slice(0, 10)`:

   • A DATE. Measured with the parser production actually runs
     (`types.getTypeParser(1082)` from pg-types, which src/db.js's `pg` pulls
     in) under TZ=Asia/Dubai: '2026-02-06' becomes `Fri Feb 06 2026 00:00:00
     GMT+0400`, and .toISOString().slice(0, 10) is "2026-02-05" — the day
     before. '2026-03-01' .slice(0, 7) is "2026-02" — the month before. The
     local components ARE the date the column holds, whatever zone the process
     runs in, so read those. Production has been right about this only by
     accident: its container is UTC, which is visible in the responses —
     /api/coverage returns from_day "2026-02-06T00:00:00.000Z", exact midnight
     Z, the signature of a DATE parsed in a UTC process. One `TZ=` in the app
     spec moves every one of these by a day.

   • An INSTANT (TIMESTAMPTZ, or any real clock). Here toISOString() converts
     correctly and gives the UTC day — which is the wrong QUESTION. The fleet
     works Asia/Dubai and every other day figure in this product is
     `AT TIME ZONE 'Asia/Dubai'`, so between 20:00 and midnight Dubai the UTC
     day is yesterday's. Measured on production 2026-09-02: /api/coverage said
     the Uber trip feed starts 2025-04-04 (from the instant 23:12:38Z) while
     /api/performer/weeks, reading trip_norm.local_day, said the first booking
     is 2025-04-05. One trip, two endpoints, two different days.

   Local twins rather than imports, and NOT because of a cycle: test/mount.mjs
   mounts this file by slicing the source between the section markers and
   evaluating it with `new Function`, so a name bound by an import at the top
   of the module is simply not in scope inside the slice. Measured — importing
   isoDay and calling it in /api/trend/monthly made the route answer
   `500 {"error":"internal","detail":"ReferenceError: isoDay is not defined"}`
   in the harness while production was fine, which is the worst of both. These
   sit INSIDE the slice, where both readers can see them.
   test/server_day_keys.test.mjs pins them to the exported originals —
   isoDay in src/sources/ledger.js, dubaiIso in src/util.js — so the copies
   cannot drift from what they are copies of. */
const isoDay = (v) => {
  if (v == null) return null;
  if (typeof v === 'string') return v.slice(0, 10);
  const p = (n) => String(n).padStart(2, '0');
  return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
};
// Dubai is UTC+4 all year and has observed no daylight saving since 1990, so
// the shift is a constant and cannot disagree with Postgres's AT TIME ZONE.
const dubaiIso = (d = new Date()) =>
  new Date(new Date(d).getTime() + 4 * 3600e3).toISOString().slice(0, 10);

app.get('/api/kpis', wrap(async (req, res) => {
  const p = range(req);
  /* Three populations live in the `trip` table and they must not be added
     together. See sql/schema_v7.sql for the evidence.

     - BOOKINGS (uber, yango, bolt, hotel): a rider asked for a ride.
     - TELEMATICS JOURNEYS (fms): the tracker saw the car move. The same
       physical trip appears in BOTH, so `count(*)` across them double-counts.
     - PRICED rows: the subset carrying a fare. The Uber trip export has no
       fare column at all, so money describes roughly a fifth of the bookings.

     Every ratio below names the base it was computed over, and the response
     carries that base so the view can say so rather than imply the number
     covers everything. */
  const [t] = await q(
    `SELECT
       -- bookings: the number a fleet manager means by "trips"
       count(*) FILTER (WHERE n.is_booking)::int trips,
       count(*) FILTER (WHERE n.outcome = 'completed')::int completed_trips,
       count(*) FILTER (WHERE n.outcome = 'not_completed')::int cancelled_trips,
       count(*) FILTER (WHERE n.outcome IS NOT NULL)::int bookable_trips,
       /* WHO CALLED IT OFF, from the one definition this product has.
          ────────────────────────────────────────────────────────────────────
          api/cancellation_sql.js owns the attribution and carries the
          measurements behind it; this reads its expressions rather than
          re-deriving them, because a cancellation counted two ways is how the
          Today screen and the Cancellations page come to disagree about the
          same morning. That file's own header says exactly this about
          trip_norm.outcome.

          FOUR buckets, not two, and the extra pair is the honest part:

            dropped   accepted and then ended by the driver, or cancelled on
                      Uber. A rider was left waiting. This is the one an
                      operator is ringing about.
            declined  a Bolt offer nobody picked up. Broadcast to several
                      drivers at once, so refusing it leaves nobody waiting,
                      and Uber never files these at all. Measured over 2026:
                      5,307 of the fleet's 7,032 driver-attributed
                      cancellations are these, so folding them into "driver
                      cancelled" would make the figure three-quarters an
                      artefact of which app a driver works.
            rider     the rider, on Uber or Bolt.
            unsaid    Yango, which files the bare word 'cancelled' and never
                      names an actor. */
       count(*) FILTER (WHERE n.is_booking AND ${DROPPED_SQL})::int cancelled_by_driver,
       count(*) FILTER (WHERE n.is_booking AND ${DECLINED_SQL})::int declined_offers,
       count(*) FILTER (WHERE ${CANCEL_CASE} = 'rider')::int cancelled_by_rider,
       count(*) FILTER (WHERE ${CANCEL_CASE} = 'unattributed')::int cancelled_unsaid,
       /* A booking with a status this product has not placed — neither a
          completion nor a cancellation. On 2026-09-10 it was one row out of
          789, and a breakdown that quietly loses it does not add up. */
       count(*) FILTER (WHERE n.is_booking AND n.outcome = 'other')::int other_outcome,
       count(*) FILTER (WHERE n.is_booking AND n.outcome IS NULL)::int no_outcome,
       round(100.0*count(*) FILTER (WHERE n.outcome = 'completed')
             / nullif(count(*) FILTER (WHERE n.outcome IS NOT NULL),0),1) completion_pct,
       round(100.0*count(*) FILTER (WHERE n.outcome = 'not_completed')
             / nullif(count(*) FILTER (WHERE n.outcome IS NOT NULL),0),1) cancel_pct,

       -- telematics, reported separately: this is movement, not demand
       count(*) FILTER (WHERE NOT n.is_booking)::int telematics_journeys,
       round(sum(n.distance_km) FILTER (WHERE NOT n.is_booking AND n.has_distance)::numeric,0) telematics_km,

       -- distance over bookings only, and only where it is plausible
       round(sum(n.distance_km) FILTER (WHERE n.is_booking AND n.has_distance)::numeric,0) km,
       round(avg(n.distance_km) FILTER (WHERE n.is_booking AND n.has_distance)::numeric,2) avg_km,
       count(*) FILTER (WHERE n.is_booking AND n.has_distance)::int trips_with_distance,

       /* Money, and the rows it actually covers. Every filter here carries
          n.is_booking as well as n.has_fare: a telematics row is the same physical
          journey a ride n.platform already reported, and if one ever arrives
          carrying a n.price it would be counted a second time. */
       round(sum(n.price) FILTER (WHERE n.is_booking AND n.has_fare)::numeric, 2) revenue,
       count(*) FILTER (WHERE n.is_booking AND n.has_fare)::int priced_trips,
       round(avg(n.price) FILTER (WHERE n.is_booking AND n.has_fare)::numeric,2) avg_fare,
       /* The priced bookings that did NOT complete: a cancellation that
          charged a fee is money (COVERAGE, BQP3) and so a priced booking, but
          it is not a fare for a trip. November 2026 held 576 of them in the
          25,181 priced bookings avg_fare is taken over — AED 10,262.20, about
          AED 17.80 each — so the Finance tile's "over 25,181 priced trips"
          was 64.03 where a completed priced trip averaged 65.12 (CAL-R10).
          The average stays what it is, over the priced bookings, and the
          tile names them and how many of them are fees.

          outcome = 'not_completed', not "anything but completed" (review):
          the tile calls these "a cancellation that carried only a fee", and
          a priced ride whose status maps to 'other' — the hotel channel's
          'started', one of November's 576 at AED 300, six over the year — is
          not one. Counted as a cancellation it was a reason that is not the
          true one; it stays in the priced bookings the average is over. */
       count(*) FILTER (WHERE n.is_booking AND n.has_fare
         AND n.outcome = 'not_completed')::int priced_fee_bookings,
       round(sum(n.distance_km) FILTER (WHERE n.is_booking AND n.has_fare AND n.has_distance)::numeric,0) priced_km,
       /* The numerator of revenue_per_km, reported so the ratio can be checked.
          The revenue column covers every trip with a FARE; priced_km covers
          those that also report a DISTANCE. Dividing the first by the second is
          a ratio between two populations: live it came out 3.93 where
          revenue/priced_km is 5.28, and neither figure was derivable from the
          two printed beside it. */
       round(sum(n.price) FILTER (WHERE n.is_booking AND n.has_fare AND n.has_distance)::numeric, 2) priced_measured_revenue,
       count(*) FILTER (WHERE n.is_booking AND n.has_fare AND n.has_distance)::int priced_measured_trips,
       round((sum(n.price) FILTER (WHERE n.is_booking AND n.has_fare AND n.has_distance)
              / nullif(sum(n.distance_km) FILTER (WHERE n.is_booking AND n.has_fare AND n.has_distance),0))::numeric,2) revenue_per_km,

       /* Who and what — over the BOOKINGS, because that is what the figures
          beside them count.
          ─────────────────────────────────────────────────────────────────
          These two counted every trip row, telematics included, and were then
          printed under a bookings headline: "12,668 bookings — 119 drivers ·
          102 vehicles". The Vehicles page said 97 vehicles took a booking and
          the Drivers page said 118 people drove, and both were right. The
          gap is the five cars and the one person the trackers saw move with
          no channel reporting a job for them — a real and interesting fact,
          and not one that belongs inside a booking count.

          So the headline pair is booking-scoped, and what the trackers saw
          beyond it is returned beside them rather than folded into them. */
       ${peopleCountStored()} FILTER (WHERE n.is_booking)::int drivers,
       ${peopleCountStored()}::int drivers_seen,
       count(*) FILTER (WHERE n.driver_ext_id IS NOT NULL)::int attributed_trips,
       count(DISTINCT n.plate) FILTER (WHERE n.is_booking
         AND n.plate IS NOT NULL AND n.plate <> '')::int vehicles,
       count(DISTINCT n.plate) FILTER (WHERE n.plate IS NOT NULL AND n.plate <> '')::int vehicles_seen,
       /* Bookings with no vehicle recorded against them. They appear on no
          vehicle page and in no per-vehicle total, so the vehicle directory
          sums to fifteen fewer trips than the fleet does — a difference that
          previously had no home and read as one of the two numbers being
          wrong. Reported, so the two reconcile. */
       count(*) FILTER (WHERE n.is_booking AND coalesce(btrim(n.plate), '') = '')::int trips_without_vehicle,
       count(DISTINCT n.platform) FILTER (WHERE n.is_booking)::int platforms
     FROM trip_norm n ${JOIN_TRIP} WHERE ${W('n')}`, p);

  /* How many vehicles are actually reporting, measured on the FIX rather than
     on the poll.
     ─────────────────────────────────────────────────────────────────────────
     Both figures here were about us, not about the fleet. live_vehicles counted
     every plate telemetry has ever held, so a tracker that stopped in April
     2024 was still "live" two years later — four of them are, and sixteen have
     been silent over a month. And `fresh` tested polled_at, the moment WE asked,
     which a dormant vehicle satisfies forever: the provider keeps listing it,
     we keep upserting the same ancient fix with a new poll time, and it reads
     as current on every page carrying the number.

     captured_at is when the tracker says it saw the vehicle, which is the only
     column that can answer the question. Fifteen minutes rather than eleven
     because the CABMAN poll is five-minutely and its fixes routinely arrive a
     couple of cycles behind; reporting is what is being measured, not
     punctuality. The silent count is returned beside them so a page can say
     which vehicles have gone quiet instead of quietly dropping them. */
  /* ONE FLEET'S TRACKERS, for a reader whose access covers one fleet
     (api/access/one_fleet.js). Every other figure on this answer already
     follows the fleet the gate writes into ?fleet=; this one never read it,
     so an Egari reader's "vehicles reporting" counted Ecosine's trackers too.
     Narrowed ($1), a plate counts when that fleet filed a fix for it, and its
     newest fix is that fleet's newest. Everyone else: the statement as it was. */
  const onlyTrk = typeof req.query._fmfleet === 'string' && req.query._fmfleet ? req.query._fmfleet : null;
  /* AND ONLY THE PLATES THE TRACKER STILL LISTS (FIXLIST C18, 2026-11-12).
     Measured on production that morning: tracked_vehicles 268 and
     silent_vehicles 162, with 132 CABMAN plates whose last poll was more
     than a day old — plates the provider stopped listing, frozen at their
     last fix and counted as fleet. The Alerts page divides its events by this
     tracked count, so its per-vehicle rate was about half what it is.
     A set-aside plate's CABMAN fixes no longer count (api/telemetry_sql.js
     ROSTER_KEEP); a plate whose every fix was CABMAN's is left with no fix and
     falls out of all three counts, and `tracked_set_aside` counts exactly
     those, so the note printed beside the figure names the plates taken out
     of THIS figure and not the roster's whole list. count(captured_at) rather
     than count(*): with nothing set aside no plate's captured_at is null and
     the two are the same number. */
  /* Integration of ONE and WIRE (2026-11-12): both rewrote this statement.
     Narrowed, the roster is the reader's fleet's own (rosterFor), so the
     note printed beside the count names only their plates, and a plate is
     counted when that fleet filed ANY fix for it (`filed`) — a plate whose
     only fixes in that fleet are set aside is then `tracked_set_aside`, not
     silently "the other fleet's". The exclusion stays $1; the fleet is $2. */
  const roster = rosterFor(await fleetRoster(q), onlyTrk);
  /* AND ONLY A TRACKER'S FIXES (2026-12-28). Uber writes a row of its own for a
     car whose driver has the app open, a status without a place, and this
     statement took the newest row whoever wrote it. While both trackers were
     silent the phone's Today said "Cars reporting (tracker) 54 of 136" and the
     live page, which reads the tracker's own newest fix, said 0 of 136. One
     name, one number: the same `source <> 'uber'` as NEWEST_TRACKER. */
  const [v] = await q(`WITH RECURSIVE ${TELEMETRY_PLATES}
      SELECT
        count(*) FILTER (WHERE now() - captured_at < ${FIX_FRESH})::int live_vehicles,
        count(*) FILTER (WHERE now() - captured_at < ${FIX_FRESH})::int fresh,
        count(*) FILTER (WHERE now() - captured_at >= interval '1 day')::int silent_vehicles,
        count(captured_at)::int tracked_vehicles,
        count(*) FILTER (WHERE captured_at IS NULL)::int tracked_set_aside
      /* Each plate's newest captured_at, future included — what the
         DISTINCT ON this replaced kept. See api/telemetry_sql.js. */
      FROM (SELECT p.plate,
                   (SELECT max(t.captured_at) FROM telemetry_snapshot t WHERE t.plate = p.plate
                       AND t.source <> 'uber' AND ${ROSTER_KEEP('t.')}${onlyTrk ? ' AND t.fleet_id = $2' : ''}) AS captured_at${
                     onlyTrk ? `,
                   EXISTS (SELECT 1 FROM telemetry_snapshot t WHERE t.plate = p.plate AND t.fleet_id = $2) AS filed` : ''}
              FROM plates p WHERE p.plate IS NOT NULL) s${onlyTrk ? ' WHERE s.filed' : ''}`,
  onlyTrk ? [excludedPlates(roster), onlyTrk] : [excludedPlates(roster)]);
  /* Alerts, and the distance they are allowed to be divided by.
     ─────────────────────────────────────────────────────────────────────────
     Alerts take the same fleet filter as the trips beside them; without it a
     single-fleet view showed one fleet's trips next to both fleets' alerts.

     The rate is measured over the days the ALERT FEED covered, and no others.
     Measured here on 2026-09-02 before that rule existed: days=16 and days=30
     returned the identical 69,338 alerts while km rose from 99,538 to 166,923,
     so the fleet's headline safety figure halved from 69.7 to 41.5 per 100 km
     — and at days=90 it doubled back to 93.1. The feed had a 73-day hole
     (2026-06-06 → 2026-08-17) and days 17–30 back from today sat inside it,
     contributing distance and no alerts. api/alert_coverage_sql.js carries the
     rule and the assumption it rests on; `alert_coverage` below states both on
     the response so a page can say which days the number is about. */
  const cov = await alertCoverage(q, p[0], p[1], { fleet: p[3] });
  /* Driving events, not every alert. Main Power Lost is the tracker reporting
     its own wiring, and it is 3.5% of this feed — see api/alert_coverage_sql.js
     for the measurement. The device count comes back beside it so the rate can
     say WHY it is absent when a fleet's whole alert record is hardware. */
  const [a] = await q(
    `SELECT ${drivingCount('alert_type', 'n')} alerts, ${deviceCount('alert_type', 'n')} device_alerts
      FROM (SELECT alert_type, count(*) AS n FROM alert
             WHERE (occurred_at AT TIME ZONE 'Asia/Dubai')::date = ANY($1::date[])
               AND ($2::text IS NULL OR fleet_id = $2)
             GROUP BY 1) a`, [cov.days, p[3]]);
  /* The denominator, narrowed to the same days. The BETWEEN in W('n') is
     redundant beside the day set and is kept for the same reason the alert
     join carries one: a day array is not a range the planner can use to narrow
     trip_norm, and the bounded predicate beside it is. */
  const [ak] = await q(
    /* And only in the cars the feed watched (WATCHED_PLATES_SQL, 2026-12-25):
       a car with no tracker of that kind cannot raise an alert, so its
       kilometres made the fleet look safer than it is. What was left out comes
       back beside the figure, so a page can name it. */
    `WITH watched AS MATERIALIZED ${WATCHED_PLATES_SQL('$5')}
     SELECT round(sum(n.distance_km) FILTER (WHERE n.is_booking AND n.has_distance
              AND n.plate IN (SELECT plate FROM watched))::numeric,0) alert_km,
            round(sum(n.distance_km) FILTER (WHERE n.is_booking AND n.has_distance
              AND (n.plate IS NULL OR n.plate NOT IN (SELECT plate FROM watched)))::numeric,0) alert_km_unwatched,
            count(DISTINCT n.plate) FILTER (WHERE n.is_booking AND n.has_distance
              AND n.plate NOT IN (SELECT plate FROM watched))::int alert_cars_unwatched,
            (SELECT count(*)::int FROM watched) alert_cars_watched,
            count(*) FILTER (WHERE n.is_booking)::int alert_window_trips
     FROM trip_norm n ${JOIN_TRIP}
     WHERE ${W('n')} AND n.local_day = ANY($5::date[])`, [...p, cov.days]);

  /* The money the ride platforms say they PAID, which for this fleet is nearly
     all of it. `revenue` above is sum(price) over the trip table and the Uber
     trip export carries no fare column, so on a normal month it describes 651
     of 7,356 trips — 8.8% — and the headline every page leads with was the
     hotel channel alone. The Revenue page has combined the two since it was
     built; the KPI it sits above did not, which is how a fleet turning over
     AED 257,000 in July read as AED 58,185 everywhere else.

     Kept as its own field rather than folded into revenue. A fare is what a
     rider paid for one trip; a payout is a weekly net statement after the
     platform's commission. They are both money the fleet received and they add
     up to what it took in, but they are not the same measurement and a page
     that prints one number has to be able to say which parts it is made of. */
  /* Per PLATFORM, because the two kinds of money cannot be added for the same
     one: a payout is what is left of those same fares after the platform's
     commission, so a channel reporting both would be counted nearly twice.
     api/income_sql.js picks one figure per platform and sums those — the same
     rule, the same code, as the Revenue page, which is the only way the two
     pages can be relied on to agree. */
  const [fareRows, payRows, stmtRows, [payPeople]] = await Promise.all([
    q(platformFares(F), p),
    q(platformPayouts(), p),
    q(platformStatements(), p),
    /* One fleet-wide count, because summing the per-platform ones does not
       answer the question the tile asks — see payoutPeople() in
       api/income_sql.js. Same four parameters, same round trip. */
    q(payoutPeople(), p),
  ]);
  const num = (v) => (v == null ? null : Number(v));
  const byPlat = new Map();
  const plat = (name) => {
    if (!byPlat.has(name)) {
      byPlat.set(name, { platform: name, bookings: 0, priced_bookings: 0,
        fares: null, payouts: null, payout_days: 0 });
    }
    return byPlat.get(name);
  };
  for (const f of fareRows) Object.assign(plat(f.platform), {
    bookings: f.bookings, priced_bookings: f.priced_bookings, fares: num(f.fares),
    /* Uber's own fee on those fares (FIX-STATUS UNS): chooseBasis takes it off
       an Uber row counted on its fares — a window Uber filed no statement for. */
    ...uberFeeFields(f),
    /* The denominator fare coverage is taken over — see platformFares. Carried
       explicitly rather than left to coverage()'s fallback, which divides by
       every offer and made Bolt read 63.8% covered on a month where it priced
       312 of its 313 completed rides. */
    chargeable_bookings: f.chargeable_bookings, uncharged_bookings: f.uncharged_bookings,
    /* The days this channel actually booked, which is the denominator PAYOUT
       coverage is taken over — coverage() in api/income_sql.js falls back to
       the calendar length of the window when the row does not carry it, and
       this fold was the one caller that did not.
       ─────────────────────────────────────────────────────────────────────
       WHAT THIS ONE FIELD HOLDS UP TODAY, which is no longer the headline.
       The payouts == null guard in chooseBasis (api/income_sql.js) now stops a
       row holding a real payout falling through to its gross fares at all, so
       the TOTAL survives without this line. Measured by calling fleetIncome
       directly on the shape test/server_audit.test.mjs seeds — one Uber month,
       20 bookings and 20 fares of AED 100 across two days, AED 1,500 of payout
       covering both of those days, over a 31-day window — accounted is AED
       1,500 with the field and AED 1,500 without it. What moves is everything
       the product says ABOUT that figure: with booking_days the row reads
       basis 'payout', payout coverage 100% of the two days it worked and 0
       undercovered bookings; without it, basis 'partial_payout', coverage
       6.5%, all 20 bookings undercovered, undercovered_pct 100, and a caption
       reading "net payout covering only 2 of the 31 day(s) this channel
       worked". That sentence is false — the channel worked two days and was
       paid for both — and api/public/revenue.js prints it beneath a warn-toned
       "Bookings with no money value" tile as "20 more are covered by a payout
       that reaches 2 of Uber's 31 days". A wrong denominator here now buys a
       wrong REASON rather than a wrong total, which is the harder kind to
       catch and the kind a reader acts on.
       ─────────────────────────────────────────────────────────────────────
       THE HISTORY THAT FOUND IT, kept because it is what a missing denominator
       did to the money before that guard existed, and because it is still what
       production serves. Measured on production on 2026-09-05, GET
       /api/kpis?from=2026-09-01&to=2026-09-30 returned accounted 168,213.30,
       all of it accounted_fares, accounted_payouts null and Uber on a fares
       basis, against GET /api/revenue over the identical window — same rows,
       same income_sql — at accounted 125,188.63, Uber on basis=payout,
       best 109,113.52, booking_days 5. Uber had booked five days of a
       thirty-day September and been paid for all five, so its payout coverage
       is 100%; dividing by the calendar made it 5/30 = 16.7%, under
       chooseBasis's 80% bar, and the channel fell through to its GROSS fares —
       the Overview 'Money in' tile overstating the fleet's income by 34.4%,
       which is precisely the commission Uber takes before the fleet is paid.
       Re-measured hours later the same day, with the backfill still running,
       the same two calls give 170,708.30 against 146,279.92, Uber's payout at
       127,709.81 and booking_days still 5: the figures move with every
       collection, the disagreement does not.
       Latent on the default view, which clamps to today and so has no calendar
       tail to divide by; live the moment a reader picks a date range, because
       api/public/data.js sends explicit from/to.
       One field, because the SQL already selects it (api/income_sql.js) and
       the summary below already reads booking_days off these same rows — it
       was only ever missing from the object handed to fleetIncome. Spelled the
       same way /api/revenue and the fold further down this file spell it, so
       the two routes cannot disagree about a window again. */
    booking_days: f.booking_days });
  for (const y of payRows) Object.assign(plat(y.platform), {
    payouts: num(y.payouts), payout_days: y.payout_days ?? 0,
    payout_drivers: y.drivers, payout_cash: num(y.cash) });
  for (const t of stmtRows) Object.assign(plat(t.platform), {
    statement_net: num(t.statement_net), statement_gross: num(t.statement_gross),
    statement_cash: num(t.statement_cash), statement_bank: num(t.statement_bank),
    statement_tips: num(t.statement_tips), statement_salik: num(t.statement_salik),
    statement_days: t.statement_days });
  const windowDays = Math.round((Date.parse(p[1]) - Date.parse(p[0])) / 86400000) + 1;
  /* THE SAME CORRECTION THE DAILY SERIES MAKES, on the same rows, so the tile
     and the bars beneath it cannot disagree about an open statement week. A
     window that ends before the open period began gets no correction at all —
     resolveOpenFill clips to the intersection and returns nothing. */
  const fillKpi = await resolveOpenFill({ q, from: p[0], to: p[1], platform: p[2], fleet: p[3] });
  applyFillToPlatforms(byPlat, fillKpi.fill);
  /* NAME THE HALF THAT IS NOT A STATEMENT — and the remainder that is no
     statement (CAL-R4). The rule and its measurements live in
     api/statement_fill_sql.js nameDerived(), shared since CAL-M1b with
     /api/revenue and /api/day so the three cannot word it apart. */
  const income = nameDerived(fleetIncome([...byPlat.values()], windowDays), fillKpi);

  const share = (n, d) => (d ? +((n / d) * 100).toFixed(1) : null);
  const payoutDays = Math.max(0, ...payRows.map((r) => r.payout_days || 0));
  const workedDays = Math.max(0, ...fareRows.map((r) => r.booking_days || 0));
  res.json({
    ...t, ...v, ...a, ...ak,
    /* What the three tracker counts above left out, and why, in the words a
       page prints beside them (api/fleet_roster.js). `n` is the plates this
       figure dropped (tracked_set_aside), `held` the roster's whole list. */
    fleet_roster: exclusionNote(roster, { removed: v.tracked_set_aside }),
    /* The safety headline, computed here rather than left for a page to divide
       `alerts` by `km` — which is how it came to be wrong: those two columns
       describe different sets of days whenever the feed has a hole, and every
       reader who divided them got 41.5 for a fleet running at 69.7.

       Null, never 0, when the feed covered nothing: a window with no feed has
       no safety rate, and a zero reads as a perfect one. */
    alerts_per_100km: alertRate(a.alerts, ak.alert_km, cov, 1, { device: a.device_alerts }),
    alerts_per_100km_absent: alertRateReason(ak.alert_km, cov,
      { alerts: a.alerts, device: a.device_alerts }),
    device_alerts: a.device_alerts,
    alert_coverage: cov,
    /* What the fleet took in, and the two kinds of money it is made of.
       `revenue` above is sum(price) over the trip table and the Uber export
       carries no fare column, so on a normal month it describes 651 of 7,356
       trips — the hotel channel alone, and the headline every page led with. */
    ...income,
    payouts: payRows.reduce((acc, r) => acc + Number(r.payouts || 0), 0) || null,
    payout_days: payoutDays,
    /* PEOPLE PAID, counted once fleet-wide.
       ─────────────────────────────────────────────────────────────────────
       THE DEFECT, and it had two halves. platformPayouts() counted platform
       accounts (fixed there, and both readings now come back), and THIS line
       then summed the per-platform rows — so a man paid by Uber and by Bolt
       was counted twice however each row was folded. On production over
       from=2026-06-01&to=2026-09-16 the result was 247, printed on the Finance
       tile as "247 drivers" directly beside this same response's `drivers`
       field reading 151. Two counts of this fleet's people, one tile, and the
       one under the plainer word was 63% too high.

       payoutPeople() asks it as one fleet question over the same rows.
       payout_accounts is the accounts reading, kept and named, because a
       payout really is filed per account and that number is what reconciles
       against a statement count. */
    payout_drivers: payPeople?.people ?? null,
    payout_accounts: payPeople?.accounts ?? null,
    /* The channels that WIRED something, not the channels that filed a row
       (CAL-M2, review). The Finance Bank-collection tile prints "wired by
       ‹these›", and a Yango summary since mid-October 2026 is a row of trips
       and hours carrying no money (earnings NULL since sql/schema_v139.sql),
       so listing every platform with a row said "wired by Uber, Yango" of a
       month Yango wired nothing we hold. Same test as fleetIncome's
       reported_payout_platforms: a payout sum that exists. */
    payout_platforms: payRows.filter((r) => r.payouts != null).map((r) => r.platform).sort(),
    /* How much of the fleet's working days the payout statements actually span.
       Three days of payout on thirty days of work is not a thirty-day figure,
       and without this the combined total reads as complete when it is a tenth
       covered. Against the days WORKED, not the calendar window: the all-time
       window is a 36,526-day sentinel, and dividing by that reported a complete
       record as 0.1% covered. Same rule as api/income_sql.js coverage(). */
    payout_coverage_pct: share(Math.min(payoutDays, workedDays || windowDays),
      workedDays || windowDays),
    priced_pct: share(t.priced_trips, t.trips),
    attributed_pct: share(t.attributed_trips, t.trips),
    /* The window the answer is FOR, echoed back.
       ─────────────────────────────────────────────────────────────────────
       A caller asking `?period=month` gets month-to-date, and until this was
       returned there was nothing in the response to say so — a figure labelled
       August that is really 1–29 August is the same class of mistake as a
       thirty-day figure labelled "this month". `days` is the span actually
       measured, `period` is what was asked for when a period was named, and
       `partial` says the period is still running. */
    window: { from: p[0], to: p[1], days: windowDays,
      period: isPeriod(req.query.period) ? String(req.query.period) : null,
      grain: grainOf(req),
      /* Still running, so the figure is period-to-date — decided in
         api/window.js, where the span's own end is known before it is capped
         to today. It used to be a list of five relative names, so
         `period=2026-08` came back claiming to be a whole month on the 30th. */
      partial: periodPartial(req.query.period) },
  });
}));

/* ── this period against the one before it ────────────────────────────────
   A period view is only worth having if it compares. "August: 12,347" is a
   number; "12,347, up 21% on the same span of July" is a finding, and the
   difference is one query.

   The comparison span is the same NUMBER OF DAYS immediately before the
   window, never the whole previous period: on the 12th of the month, August
   month-to-date against the WHOLE of July would report a 60% collapse that is
   entirely the calendar. That mistake is easy to make, invisible once made,
   and it is the reason this endpoint exists rather than the two windows being
   fetched separately and divided in a page.

   Everything is summed from driver_day, which since schema_v41 carries the
   money beside the work — so trips and revenue come from ONE row per driver
   per day and cannot disagree about which days they cover. */
app.get('/api/compare/period', wrap(async (req, res) => {
  const [from, to, platform, fleet] = range(req);
  const [pFrom, pTo] = previousWindow([from, to]);

  /* PEOPLE, not platform accounts. driver_day is keyed on driver_ext_id, and
     one human holds several of those — counting distinct ids reported more
     drivers than the fleet employs, which reads as growth. person_key is the
     stored fold (sql/schema_v41.sql), so this is a count and not a join. */
  /* Who DROVE, and who was merely PAID, counted apart.
     ─────────────────────────────────────────────────────────────────────
     driver_day carries a row for every driver-day any source knows about,
     including days where a payout landed and no trip did — a payout period
     usually covers work from before the window. Counting every row's person
     answered 258 for a month in which 119 people actually drove, which reads
     as a fleet twice its size.

     So `drivers` is people with work in the window, matching what /api/kpis
     answers for the same window, and the people who only appear through money
     are counted beside it rather than folded in or dropped. */
  const PERSON = 'coalesce(person_key, driver_ext_id)';
  /* paid_not_driving is a fact about a PERSON over the WINDOW (CAL-R11).
     It was counted per driver-day — anyone with one no-trip day carrying a
     money value, zeros included — so a man who drove 29 days and rested on
     the 30th, with a statement day beside the rest, was "paid, not driving".
     November 2026 read 202 such people; 4 had money and no trip at all
     (65 with a nonzero no-trip day). The basis sentence below says "people
     who appear only through money", and now that is what is counted: no
     trip on any day of the window, and money that is not zero. */
  const SUMS = `count(DISTINCT ${PERSON}) FILTER (WHERE trips > 0)::int AS drivers,
                count(DISTINCT driver_ext_id) FILTER (WHERE trips > 0)::int AS driver_accounts,
                (SELECT count(*) FROM (
                   SELECT ${PERSON} FROM d GROUP BY 1
                   HAVING coalesce(sum(trips), 0) = 0 AND coalesce(sum(money), 0) <> 0) x)::int
                  AS paid_not_driving,
                coalesce(sum(trips), 0)::int        AS trips,
                coalesce(sum(completed), 0)::int    AS completed,
                coalesce(sum(cancelled), 0)::int    AS cancelled,
                round(sum(km)::numeric, 0)          AS km,
                round(sum(money)::numeric, 2)       AS money,
                round(sum(stmt_net)::numeric, 2)    AS stmt_net,
                round(sum(fares)::numeric, 2)       AS fares,
                round(sum(stmt_tips)::numeric, 2)   AS tips,
                round(sum(stmt_cash)::numeric, 2)   AS cash,
                round(sum(payout)::numeric, 2)      AS payout,
                coalesce(sum(online_min), 0)::int   AS online_min,
                coalesce(sum(on_job_min), 0)::int   AS on_job_min,
                count(*) FILTER (WHERE money IS NOT NULL)::int AS money_days,
                count(*)::int                       AS driver_days`;
  /* driver_day carries no platform column — a day is one row per PERSON, and a
     person works several platforms in it. So a platform filter cannot be
     answered from this table without splitting the day, which would defeat the
     point of having one row. Asked for a platform, the endpoint says so rather
     than quietly answering for the whole fleet. */
  if (platform) {
    return res.status(400).json({
      error: 'this comparison is per driver-day, and a driver-day spans platforms',
      hint: 'drop ?platform= — /api/kpis answers a platform-filtered window',
    });
  }
  /* THE TILE'S BASIS, NOT driver_day's (CAL-R3).
     ─────────────────────────────────────────────────────────────────────
     The Overview's Net earnings tile reads /api/kpis, which runs
     resolveOpenFill: Uber files weekly, and for the week still open it puts
     each day's own fares less Uber's measured commission in place of the
     partial statement. This route summed raw driver_day.money, where that
     partial statement is spread evenly over all seven days of the week — and
     the days still ahead of today fall outside any window that ends today
     (COVERAGE trap 1). So the tile printed one basis and its delta another:
     on 2026-12-17, period=week compared Dec 14–17 against Dec 10–13 at
     −81.2% (31,132.24 against 165,650.08) where the tile's own figures were
     −32.2%; period=month read −26.8% against −15.2%. A delta reporting a
     collapse that is only an unfiled statement.

     Each span is moved by the same fill /api/kpis applies, for the same
     platform and fleet, before anything is compared: money and stmt_net by
     the fill's delta (derived money in, the spread statement out). A span
     that does not touch an open week gets no correction — resolveOpenFill
     clips to the intersection and returns nothing. */
  const span = async (a, b) => {
    const [row] = await q(
      `WITH d AS (SELECT * FROM driver_day
                   WHERE day BETWEEN $1::date AND $2::date
                     AND ($3::text IS NULL OR fleet_id = $3))
       SELECT ${SUMS} FROM d`, [a, b, fleet]);
    const f = await resolveOpenFill({ q, from: a, to: b, platform: null, fleet });
    /* ONLY OVER THE STATEMENT driver_day STILL HOLDS (CAL-M1b). A day whose
       Uber statement is the running week's REST tail is, in driver_day, each
       trip's fare less Uber's own fee (CAL-M1) — there is no tail in it to
       take out, and the derived money laid on top counted those trips twice.
       heldFill (api/statement_fill_sql.js) skips those days; they compare on
       driver_day's own trip money, and the span says so. */
    const h = heldFill(f);
    if (row && h.days && h.delta) {
      const move = (v) => (v == null ? v : +(Number(v) + h.delta).toFixed(2));
      row.money = move(row.money ?? 0);
      row.stmt_net = move(row.stmt_net ?? 0);
      row.open_week_derived = h.total;
      row.open_week_delta = h.delta;
      row.open_week_note = f.notes.filter((n) => n.rate != null).map((n) => n.why);
    }
    if (row && h.tailDays) {
      row.open_week_trip_days = h.tailDays;
      row.open_week_trip_note = 'The days of the Uber week not yet filed are each trip’s own fare '
        + 'less Uber’s fee on it, as driver_day holds them — ' + RUNNING_WEEK_WHY + '.';
    }
    return row;
  };

  const [now, before] = await Promise.all([span(from, to), span(pFrom, pTo)]);
  /* A change is only reportable when BOTH sides carry the measure. Against a
     zero or a null it is not "+100%", it is "there is nothing to compare
     against", and printing infinity as a percentage is how a page claims a
     collector outage was growth. */
  const delta = (k) => {
    /* A null side is checked BEFORE Number(): Number(null) is 0, so a window
       whose sum(fares|km|money) was null — no row carried the measure — came
       back as −100%, a collapse nobody measured (reskin review, finding 6;
       the Arkiv #overview prints these as tile deltas). */
    if (now?.[k] == null || before?.[k] == null) return null;
    const a = Number(now[k]), b = Number(before[k]);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
    return Math.round(((a - b) / b) * 1000) / 10;
  };
  const KEYS = ['drivers', 'trips', 'completed', 'cancelled', 'km', 'money', 'stmt_net',
    'fares', 'tips', 'cash', 'payout', 'online_min', 'on_job_min'];
  res.json({
    window: { from, to, grain: grainOf(req),
      period: isPeriod(req.query.period) ? String(req.query.period) : null },
    previous: { from: pFrom, to: pTo },
    now, before,
    change_pct: Object.fromEntries(KEYS.map((k) => [k, delta(k)])),
    basis: 'Summed from driver_day — one row per driver per day carrying both the work and the '
      + 'money — so every measure here covers exactly the same days. The comparison span is the '
      + 'same number of days immediately before the window, not the whole previous calendar '
      + 'period, so a month-to-date is compared against the same slice of the month before it. '
      + '`drivers` counts PEOPLE who drove, folded across their platform accounts; '
      + '`paid_not_driving` counts people with no trip on any day of the window and money that '
      + 'is not zero, which a payout period reaching back before the window will produce. '
      + 'Where a span reaches into an Uber statement week that has not closed, money and '
      + 'stmt_net carry the same correction /api/kpis makes for it — the open days are each '
      + 'day’s own fares less Uber’s measured commission, in place of the partial statement '
      + '(open_week_derived and open_week_note on that side say so).',
  });
}));

/* ── every trip, fleet-wide ───────────────────────────────────────────────
   The record existed and was not browsable. Trips could be reached only
   THROUGH something else — a driver's page, a vehicle's page, a single day —
   or downloaded as a CSV nobody opens to answer a question. There was no
   "show me the work" in a product whose whole subject is the work.

   One row per booking, newest first, with the channel it came from on the row
   rather than inferred from a filter chip. Paged rather than capped: an
   operator scrolling for the trip they remember needs to reach it, and a
   thirty-day window is twelve thousand rows.

   `is_booking` is the population, as everywhere else here: an FMS telematics
   row is the same physical car moving and adding it would double every trip
   it shadows. The telematics view is its own filter rather than a silent
   inclusion. */
app.get('/api/trips/list', wrap(async (req, res) => {
  const p = range(req);
  const limit = Math.min(Math.max(+req.query.limit || 100, 1), 500);
  const offset = Math.max(0, +req.query.offset || 0);

  /* What a reader actually searches by: a plate, a person, or a place. One
     box, matched against all four, because asking which field they mean is a
     question the product can answer itself. */
  const term = String(req.query.q || '').trim().toLowerCase();
  /* `_fmsearch` is written by the access gate (api/access/middleware.js) for
     a signed-in role that does not hold all of plates, names and places in
     full: it lists the classes whose columns the search may match, so a role
     without places cannot find "the trips that went to this address" by
     searching for it. Absent = every column, as before. The trip id is the
     row itself (the page's subject) and is always searchable. */
  const within = req.query._fmsearch == null ? null : String(req.query._fmsearch).split(',');
  const may = (cls) => within == null || within.includes(cls);
  const named = term && may('ID') ? idsNamed(term) : [];
  const arms = [
    may('VEH') && 'lower(plate) LIKE $5',
    may('ID') && `lower(driver_name) LIKE $5${named.length ? ' OR driver_ext_id = ANY($6::text[])' : ''}`,
    may('LOC') && 'lower(pickup_addr) LIKE $5 OR lower(dropoff_addr) LIKE $5',
    'lower(external_id) LIKE $5',
  ].filter(Boolean);
  const search = term ? `AND (${arms.join(' OR ')})` : '';
  const args = term ? [...p, `%${term}%`, ...(named.length ? [named] : [])] : p;

  /* Telematics is a different population and gets asked for explicitly. */
  const kind = req.query.kind === 'telematics' ? 'NOT is_booking'
    : req.query.kind === 'all' ? 'TRUE' : 'is_booking';
  const outcome = ['completed', 'not_completed'].includes(req.query.outcome)
    ? `AND outcome = '${req.query.outcome}'` : '';

  /* NO DRIVER NAMED (2026-12-28). A booking a platform sent without saying who
     drove is in the fleet's totals and in nobody's pay. They were in this list,
     one or two among hundreds, with nothing to find them by. `named=none` lists
     them; `no_driver` counts the finished ones of these dates, channel by
     channel, whatever is searched for, and only with the first page of a list. */
  const NOBODY = `coalesce(nullif(btrim(driver_ext_id), ''), nullif(btrim(driver_name), '')) IS NULL`;
  const named2 = req.query.named === 'none' ? `AND ${NOBODY}` : '';
  const where = `${F} AND ${kind} ${outcome} ${named2} ${search}`;
  const nobody = offset ? null : q(`SELECT platform, count(*)::int AS n FROM trip_norm WHERE ${F} AND is_booking AND outcome = 'completed' AND ${NOBODY} GROUP BY 1 ORDER BY 2 DESC, 1`, p);
  const [rows, [t], missing] = await Promise.all([
    q(`SELECT platform, fleet_id, external_id, requested_at, ended_at, local_day,
              driver_name, driver_ext_id, plate, pickup_addr, dropoff_addr,
              distance_km, duration_s, status, outcome, product, payment_type,
              price, currency, has_fare, is_booking,
              /* The provider's own record of this trip's money, reduced to the
                 one bit a reader needs: does a payments row exist for it. A
                 cancellation with a payments row was CHARGED; one without was
                 not, and only the second may be described as free. */
              (raw ? 'uber_payments'
                AND coalesce((raw->'uber_payments'->>'earnings')::numeric, 0) <> 0)
                AS charged_off_trip,
              (raw->'uber_payments'->>'fare_derived')::bool AS fare_derived
         FROM trip_norm WHERE ${where}
        ORDER BY requested_at DESC
        LIMIT ${limit} OFFSET ${offset}`, args),
    /* THE SUMMARY IS THE WINDOW'S, NOT THE PAGE'S.
       ───────────────────────────────────────────────────────────────────────
       `total` was a count(*) over the whole window and every figure beside it
       was `rows.filter(...)` over the LIMIT/OFFSET page, on the same response
       and under the same names. At the default limit=100 on a 675-booking day
       that under-reported by 5.75x, and nothing on the response said which
       population each number came from. Counted in the same query as `total`
       so the two cannot describe different sets. */
    q(`SELECT count(*)::int n,
              count(*) FILTER (WHERE has_fare)::int priced,
              count(*) FILTER (WHERE outcome = 'completed')::int completed,
              /* THE TOTALS OF WHAT WAS SEARCHED FOR (audit 2026-12-25, trips
                 5). A search for a driver or a car answered a list and no
                 total, so "how much did this car take" meant adding a
                 hundred rows by hand. Money and distance by the same two
                 rules every other page uses (has_fare, has_distance), so the
                 unsearched list ties to /api/kpis. */
              sum(price) FILTER (WHERE has_fare)::float AS revenue,
              sum(distance_km) FILTER (WHERE has_distance)::float AS km,
              count(*) FILTER (WHERE has_distance)::int km_n,
              count(*) FILTER (WHERE NOT has_fare AND outcome = 'not_completed'
                                 AND NOT (raw ? 'uber_payments'
                                   AND coalesce((raw->'uber_payments'->>'earnings')::numeric,0) <> 0)
                              )::int unpriced_cancelled,
              /* THE THIRD BUCKET, and the reason this route changed. A
                 cancellation the provider's payments report shows money
                 against, carrying no price. Measured on production 2026-09-08:
                 8 in the trailing thirty days and 27 in May 2026 alone, worth
                 AED 15.00 to AED 90.00 each. They were counted as "cancelled
                 and charged nothing" and the note below said so in words. */
              count(*) FILTER (WHERE NOT has_fare AND outcome = 'not_completed'
                                 AND raw ? 'uber_payments'
                                 AND coalesce((raw->'uber_payments'->>'earnings')::numeric,0) <> 0
                              )::int unpriced_but_charged,
              count(*) FILTER (WHERE NOT has_fare AND outcome = 'completed')::int unpriced_completed,
              /* Two groups that were counted under somebody else's name
                 (2026-12-25). A free ride is completed and will never have a
                 fare: 6 of the 7 bookings the page called "completed, fare
                 not filed yet" were the hotel's complimentary rides. And a
                 trip still under way, or a split fare, was "cancelled, never
                 charged" because the test was "anything but completed". */
              count(*) FILTER (WHERE NOT has_fare AND outcome = 'completed'
                                 AND lower(coalesce(payment_type, '')) IN ('foc-complimentary', 'foc', 'complimentary')
                              )::int unpriced_complimentary,
              count(*) FILTER (WHERE NOT has_fare
                                 AND coalesce(outcome, '') NOT IN ('completed', 'not_completed'))::int unpriced_open,
              count(*) FILTER (WHERE (raw->'uber_payments'->>'fare_derived')::bool)::int derived_fares
         FROM trip_norm WHERE ${where}`, args),
    nobody,
  ]);
  const total = t?.n ?? rows.length;
  /* ONE NAME A PERSON (audit 2026-12-25, cross-cutting 7). Each channel files
     its own spelling, so one driver was two or three names down this list and
     a fourth on the page the name opens. A person in the register is shown
     under the register's name, as on their own page; `filed_name` keeps what
     the channel wrote where that differs. */
  for (const r of rows) {
    const one = canonicalName(r.driver_ext_id);
    if (one && one !== r.driver_name) { r.filed_name = r.driver_name; r.driver_name = one; }
  }
  res.json({
    rows, total, shown: rows.length, offset, limit,
    truncated: offset + rows.length < total,
    window: { from: p[0], to: p[1] },
    no_driver: missing && { n: missing.reduce((a, r) => a + r.n, 0), by_channel: missing },
    /* Why a fare cell is empty, counted from the rows in hand rather than
       asserted about the provider.
       ─────────────────────────────────────────────────────────────────────
       This note said "the Uber trip export carries no fare column at all, so
       most rows here show none and that is the provider, not a gap in
       collection" — in the same response that returns 369 priced Uber rows out
       of 400. Uber does publish a per-trip fare, in its payments report, and
       on any week the collector's walk has reached the product holds it for
       100% of completed rides.

       There are now two reasons a cell is empty and they are not the same
       fact: the ride was cancelled and charged nothing, which is the correct
       answer and will never change; or its week has not been collected yet,
       which will. Counted separately so a page can say which. */
    priced: t?.priced ?? 0,
    completed: t?.completed ?? 0,
    unpriced_cancelled: t?.unpriced_cancelled ?? 0,
    unpriced_but_charged: t?.unpriced_but_charged ?? 0,
    unpriced_completed: t?.unpriced_completed ?? 0,
    unpriced_complimentary: t?.unpriced_complimentary ?? 0,
    unpriced_open: t?.unpriced_open ?? 0,
    derived_fares: t?.derived_fares ?? 0,
    revenue: t?.revenue == null ? null : +Number(t.revenue).toFixed(2),
    km: t?.km == null ? null : +Number(t.km).toFixed(1),
    km_n: t?.km_n ?? 0,
    /* THREE REASONS, NOT TWO, AND THE THIRD IS THE ONE THAT WAS A LIE.
       ─────────────────────────────────────────────────────────────────────
       This note asserted that a cancelled ride with no fare "charged nothing
       and never will". On 2026-09-08 that sentence was served over 8 rides in
       the trailing thirty days whose stored uber_payments blob shows real
       earnings and a real service fee — AED 15.00 to AED 90.00 the provider
       says the rider WAS charged — and over 27 more in May 2026. A blank cell
       is a gap a reader can chase; a confident wrong reason is not, and the
       house rule is that a figure which cannot be measured renders absent with
       a reason and NEVER with a reason that is not the true one.

       The third bucket exists so the sentence can be true, and the collector
       fix that fills those fares in (src/sources/uber.js deriveFare) means the
       count should fall to zero as each week is re-walked. While it is not
       zero, the number is published rather than the reassurance. */
    /* In a reader's words since 2026-12-25 (the audit, trips 1): it said
       "unpriced_but_charged", "fare_derived" and "the has_fare rule" on the
       screen. The page prints these lines one under the other; the reason for
       ONE row is on that row's own cell. Not "Uber's weekly report": the
       report covers a week, and it is read every hour (src/run.js
       fareRefresh), so a fare is hours behind its trip and not days. */
    notes: [
      '\u2014 means there is no fare. Uber sends its fares hours after the trip, in a separate payments report.',
      'A cancelled booking that has a fare was charged a cancellation fee.',
      'A complimentary ride has no fare, because nobody paid for it.',
    ],
  });
}));

/* Volume series. All three group in Dubai time and count BOOKINGS only.
   Previously they grouped in UTC, which put the 19:00 Dubai peak at 15:00 and
   pushed every trip between midnight and 04:00 onto the previous day; and they
   counted telematics journeys alongside bookings, which double-counts the same
   physical trip. Telematics volume is returned as its own series so movement
   is still visible without being added to demand. */
/* More than twice the longest window the range picker offers, so no question a
   person can ask through the product is ever truncated by it. */
const DAILY_MAX_DAYS = 800;

app.get('/api/trips/daily', wrap(async (req, res) => {
  const p = range(req);
  /* Every day in the window, whether or not anything landed on it — and, per
     day, whether each source that normally reports actually did.

     This used to emit one row per day that had ANY row. barChart plots by
     array index, so a 124-day collection hole was drawn as two touching bars,
     and days where only the FMS collector ran came back as trips:0 and were
     drawn as a collapse to zero. Live, 45 of 91 days showed "0 trips" on days
     the fleet ran 9,712 telematics journeys, and the default 30-day view showed
     a 10x growth step that was only the Uber export resuming.

     A day nobody collected and a day nobody drove are different facts and this
     is where they stop looking the same. */
  /* The day grain, precomputed.
     ─────────────────────────────────────────────────────────────────────────
     The aggregate below groups every trip in the window by day, and one of its
     measures is a COUNT DISTINCT of drivers — which over a year is two hundred
     thousand rows hashed into three hundred and sixty-five buckets, each
     carrying its own distinct set. It timed out at a year, on the endpoint the
     overview's chart is built from.

     rollup_day holds exactly this, at exactly this grain, refreshed after every
     collection — the same trade /api/trend/monthly already makes, with the same
     fallback: when the rollup has nothing for the window (a fresh database, or
     a deploy that lands before the first collection) the live grain is computed
     from the SAME SQL the rollup is built from, rather than a second copy that
     would drift.

     One measure genuinely changed, and for the better: the rollup counts
     distinct PEOPLE, folding a person's several platform accounts into one,
     where the hand-written fallback this replaced counted distinct
     driver_name. Every other page in the product counts people, so the
     overview chart and the monthly trend could report different driver counts
     for the same day. They now agree, on both paths. */
  /* Today is computed live; the finished days come from the rollup.
     ─────────────────────────────────────────────────────────────────────────
     The rollup is rebuilt after each collection run, so between runs its row
     for TODAY is a few minutes behind trip_norm — and /api/kpis, /api/platforms
     and the trip list all read trip_norm directly. Live, that showed as the
     overview's chart summing to 12,667 bookings under a headline of 12,668:
     one trip that had landed since the last refresh. A one-trip gap is small
     and the damage is not, because a reader who finds the pages disagreeing by
     one stops trusting them by thousands.

     Only the current day can move, so only the current day is recomputed —
     one day of aggregation, against a rollup that still carries the other
     three hundred and sixty-four. Both halves are the SAME SQL the rollup is
     built from, so the fast half and the live half cannot answer differently.

     `to` in the past means the live half matches nothing and costs nothing. */
  const TODAY = "(now() AT TIME ZONE 'Asia/Dubai')::date";
  /* ONE FLEET, for a reader whose access covers one fleet (api/access/
     one_fleet.js). The day figures already follow the fleet the gate writes
     into ?fleet= (the rollup is kept per fleet). The SILENT-SOURCE columns did
     not: source_day_coverage counts each channel's rows over both fleets, so
     an Egari reader would be told "every source reported" on a day only
     Ecosine's channels did — the other fleet's collection standing in for
     theirs. Narrowed, each channel's daily rows are counted from that fleet's
     trips alone ($5), by the same definition the view uses (sql/schema_v9.sql).
     Everyone else reads the view, as before. */
  const only = typeof req.query._fmfleet === 'string' && req.query._fmfleet ? req.query._fmfleet : null;
  const SRC = only
    ? `(SELECT platform AS source, (requested_at AT TIME ZONE 'Asia/Dubai')::date AS day, count(*)::int AS rows
          FROM trip WHERE requested_at IS NOT NULL AND fleet_id = $5 GROUP BY 1, 2)`
    : 'source_day_coverage';
  /* Served at the precision it is stored at, not rounded again here. A page
     that sums thirty daily buckets was summing thirty roundings: the overview
     said 157,709 km and its own chart said 157,712, which is a rounding
     artefact wearing the clothes of a disagreement. Rounding is a display
     decision and the front end already makes it. */
  const pick = (src) => `SELECT g.day AS d, g.bookings AS trips, g.completed,
              g.not_completed AS cancelled, g.telematics AS telematics_journeys,
              g.km, g.revenue, g.priced_trips, g.drivers
         FROM (${src}) g
        WHERE g.day BETWEEN $1::date AND $2::date
          AND g.platform = coalesce($3, '*') AND g.fleet_id = coalesce($4, '*')`;
  const live = pick(rollupGrainSql('day', `AND n.local_day >= ${TODAY}`));
  const rollupReady = (await q(
    `SELECT 1 FROM rollup_day
      WHERE day BETWEEN $1::date AND $2::date
        AND platform = coalesce($3, '*') AND fleet_id = coalesce($4, '*') LIMIT 1`, p)).length > 0;
  const aggSql = rollupReady
    ? `SELECT day AS d, bookings AS trips, completed, not_completed AS cancelled,
              telematics AS telematics_journeys, km, revenue, priced_trips, drivers
         FROM rollup_day
        WHERE day BETWEEN $1::date AND $2::date AND day < ${TODAY}
          AND platform = coalesce($3, '*') AND fleet_id = coalesce($4, '*')
       UNION ALL ${live}`
    /* No rollup yet — a fresh database, or a deploy landing before the first
       collection. The whole window is computed from that same definition
       rather than from a second copy of these aggregates living here, which is
       how a fast path and a slow path quietly stop agreeing. */
    : pick(rollupGrainSql('day', 'AND n.local_day BETWEEN $1::date AND $2::date'));

  const rows = await q(
    /* The calendar is filled across the window, and the window is bounded.
       Filling the requested window is the whole point: a day nobody collected
       and a day nobody drove are different facts, and the trailing days of a
       thirty-day view showing "nothing recorded" is how a collector that
       stopped three days ago becomes visible. Clamping this to the days that
       have data would hide exactly that, which was the first attempt and was
       wrong.

       What is not a fact about anything is 2000-01-01. Asked from 2000 to 2100
       this answered with 36,526 rows — 368 of which had any trips — and 7.9MB
       of zeros, enough to stall the browser drawing it. So the SPAN is capped
       rather than the content: 800 days is more than twice the longest window
       the range picker offers, and the response says when it has been cut. */
    /* Anchored at TODAY, not at the window's raw upper bound.
       ─────────────────────────────────────────────────────────────────────
       An open window is [2000-01-01, 2100-01-01] — api/window.js — and the
       cap subtracted its 800 days from THAT end, so the calendar generated
       ran 2097-10-23 to 2100-01-01. Every real row fell outside it, the LEFT
       JOIN matched nothing, and all-time answered with 28 empty month buckets
       dated seventy-one years from now.

       Measured on production before the fix: from=2000-01-01&to=2100-01-01
       returned 28 buckets, first 2097-10, last 2100-01, 0 trips and 0 with
       revenue — over a fleet holding 312,762 bookings. The identical query
       bounded at today returned 2024-06 to 2026-09 and all 312,762. Same
       tables, same lower bound; only the calendar's upper anchor differed.

       Today, and not the last day WITH DATA: the trailing empty days of a
       window are how a collector that stopped three days ago becomes visible,
       and clamping to the record was an earlier attempt that hid exactly
       that. Today is always at or after the last day with data, so both
       properties hold at once. */
    `WITH cal AS (
       SELECT generate_series(
         greatest($1::date, least($2::date, ${TODAY}) - ${DAILY_MAX_DAYS}),
         least($2::date, ${TODAY}), interval '1 day')::date AS d
     ),
     agg AS (${aggSql}),
     -- What each source normally does, so "nothing today" can be judged.
     norm AS (
       SELECT source, percentile_cont(0.5) WITHIN GROUP (ORDER BY rows) AS median_rows,
              min(day) AS first_day, max(day) AS last_day
       FROM ${SRC} GROUP BY source
     ),
     silent AS (
       SELECT cal.d,
              count(*) FILTER (WHERE coalesce(c.rows, 0) = 0)::int sources_silent,
              count(*)::int sources_expected,
              array_agg(n.source ORDER BY n.source) FILTER (WHERE coalesce(c.rows, 0) = 0) AS silent_sources
       FROM cal
       JOIN norm n ON cal.d BETWEEN n.first_day AND n.last_day AND n.median_rows > 0
       LEFT JOIN ${SRC} c ON c.source = n.source AND c.day = cal.d
       GROUP BY cal.d
     )
     SELECT to_char(cal.d, 'YYYY-MM-DD') AS d,
            coalesce(agg.trips, 0) AS trips,
            coalesce(agg.completed, 0) AS completed,
            coalesce(agg.cancelled, 0) AS cancelled,
            coalesce(agg.telematics_journeys, 0) AS telematics_journeys,
            agg.km, agg.revenue, coalesce(agg.priced_trips, 0) AS priced_trips,
            coalesce(agg.drivers, 0) AS drivers,
            coalesce(silent.sources_silent, 0)::int AS sources_silent,
            coalesce(silent.sources_expected, 0)::int AS sources_expected,
            silent.silent_sources,
            -- true when NO source that normally reports reported anything.
            (silent.sources_expected IS NOT NULL
             AND silent.sources_silent = silent.sources_expected) AS uncollected
     FROM cal
     LEFT JOIN agg ON agg.d = cal.d
     LEFT JOIN silent ON silent.d = cal.d
     ORDER BY cal.d`, only ? [...p, only] : p);
  /* Bucketed at the END, not by grouping the query differently.
     ─────────────────────────────────────────────────────────────────────────
     The rows above are a COMPLETE calendar: every day in the window, with the
     collector-silence facts that separate "nobody drove" from "nobody
     collected". Re-grouping the SQL at a week or month grain would either
     throw that away or need a second copy of it, and the two copies would
     answer differently the first time one was edited.

     Folding the finished days instead means a week is the sum of its own seven
     rows by construction, so the three grains cannot disagree — which is the
     property a reader is implicitly relying on when they switch the control
     and expect the total to hold. */
  res.json(foldGrain(rows, grainOf(req)));
}));

app.get('/api/trips/hourly', wrap(async (req, res) => res.json(await q(
  `SELECT local_hour AS h, count(*)::int trips
   FROM trip_norm WHERE ${FB} GROUP BY 1 ORDER BY 1`, range(req)))));

// weekday x hour heatmap, in Dubai time
/* TRIPS BY DISTANCE BAND (2026-12-14).
   ─────────────────────────────────────────────────────────────────────
   The operator asked the chat for last month's trips "as per the following
   slabs: ≤ 1 km, > 1 to ≤ 3 km, > 3 to ≤ 5 km, > 5 km", and it answered that
   the system "only records total aggregate kilometres". True of every route
   it could call; false of the data — every booking carries its own distance
   (trip.distance_km, read through trip_norm). So this counts them.

   WHICH TRIPS: bookings (is_booking) in the window and filters every trips
   route uses (W: the Dubai day, platform, fleet), completed by default — a
   cancelled booking's distance was not driven — or every booking with
   ?outcome=all. WHICH DISTANCES: has_distance, the house's one rule for a
   comparable distance (0 < km < 500; trip_norm). A booking with no distance
   (none filed, or 0) and one over 500 km (an odometer reading, not a trip)
   are COUNTED APART, never put in the shortest band — a missing distance is
   not a short trip.

   THE BANDS: ?edges= the upper bounds in km, ascending (default 1,3,5 — the
   operator's slabs): ≤ e1, > e1 to ≤ e2, …, > the last. Each band carries
   its trips, share of the trips with a distance, km, and gross fares over
   its priced trips (has_fare), as /api/kpis prices them. The edges reach the
   SQL as bound parameters only. */
const distanceEdges = (raw) => {
  const xs = String(raw ?? '').split(',').map((x) => Number(String(x).trim())).filter((x) => Number.isFinite(x) && x > 0 && x < 500);
  const edges = [...new Set(xs.map((x) => Math.round(x * 100) / 100))].sort((a, b) => a - b).slice(0, 12);
  return edges.length ? edges : [1, 3, 5];
};
app.get('/api/trips/distance-bands', wrap(async (req, res) => {
  const p = range(req);
  const edges = distanceEdges(req.query.edges);
  const outcome = req.query.outcome === 'all' ? 'all' : 'completed';
  const OUT = outcome === 'completed' ? " AND outcome = 'completed'" : '';
  const band = `CASE ${edges.map((_, i) => `WHEN distance_km <= $${5 + i}::float THEN ${i}`).join(' ')} ELSE ${edges.length} END`;
  const [rows, [t]] = await Promise.all([
    q(`SELECT ${band} AS band, count(*)::int AS trips, round(sum(distance_km)::numeric, 1)::float AS km,
              round(sum(price) FILTER (WHERE has_fare)::numeric, 2)::float AS fares,
              count(*) FILTER (WHERE has_fare)::int AS priced
         FROM trip_norm WHERE ${F} AND is_booking${OUT} AND has_distance
        GROUP BY 1 ORDER BY 1`, [...p, ...edges]),
    q(`SELECT count(*)::int AS trips, count(*) FILTER (WHERE has_distance)::int AS with_distance,
              count(*) FILTER (WHERE distance_km IS NULL OR distance_km <= 0)::int AS no_distance,
              count(*) FILTER (WHERE distance_km >= 500)::int AS implausible,
              round(sum(distance_km) FILTER (WHERE has_distance)::numeric, 1)::float AS km
         FROM trip_norm WHERE ${F} AND is_booking${OUT}`, p),
  ]);
  const by = new Map(rows.map((r) => [r.band, r]));
  const fmtKm = (x) => String(x);
  const withD = t?.with_distance || 0;
  const bands = [...edges, null].map((hi, i) => {
    const lo = i ? edges[i - 1] : null;
    const r = by.get(i) || { trips: 0, km: 0, fares: null, priced: 0 };
    return { band: i, label: lo == null ? `≤ ${fmtKm(hi)} km` : hi == null ? `> ${fmtKm(lo)} km` : `> ${fmtKm(lo)} to ≤ ${fmtKm(hi)} km`,
      above_km: lo, up_to_km: hi, trips: r.trips, pct: withD ? Math.round((r.trips / withD) * 1000) / 10 : null,
      km: r.km ?? 0, fares: r.fares ?? null, priced: r.priced,
      avg_fare: r.priced && r.fares != null ? Math.round((r.fares / r.priced) * 100) / 100 : null };
  });
  res.json({ from: p[0], to: p[1], platform: p[2], fleet: p[3], outcome, edges, bands,
    totals: { trips: t?.trips || 0, with_distance: withD, no_distance: t?.no_distance || 0, implausible: t?.implausible || 0, km: t?.km ?? 0 } });
}));

app.get('/api/trips/heatmap', wrap(async (req, res) => res.json(await q(
  `SELECT local_dow AS dow, local_hour AS h, count(*)::int trips
   FROM trip_norm WHERE ${FB} GROUP BY 1,2 ORDER BY 1,2`, range(req)))));

/* Breakdown by one dimension.
   `product` is the trap: Uber's tiers (UberX, Black, Comfort, Electric) and the
   hotel channel's booking types (pick_and_drop, drop_off, hourly) live in the
   same column and mean nothing to each other. Grouping them together produced
   a "service tier economics" table that compared an hourly hotel charter with
   an Uber drop-off and concluded one earned 4.3x the other. So `product` is
   returned qualified by platform, and the caller is told the dimension is
   platform-specific and must not be read across platforms. */
const MIX_DIMS = {
  payment: { col: 'payment_type', per_platform: false },
  status: { col: 'status', per_platform: false },
  platform: { col: 'platform', per_platform: false },
  fleet: { col: 'fleet_id', per_platform: false },
  service: { col: 'service_type', per_platform: false },
  product: { col: 'product', per_platform: true },
};

app.get('/api/mix', wrap(async (req, res) => {
  const dim = MIX_DIMS[req.query.by] || MIX_DIMS.product;
  const p = range(req);

  const rows = await q(
    /* has_fare, not price IS NOT NULL (CAL-R8; FIXLIST-2026-09-05 #8, #21).
       A complimentary ride carries the price it would have cost and charged
       nobody, so this channel bar counted 13 hotel FOC rides as AED 1,130 of
       revenue in November 2026 — hotel 113,629.16 over 1,188 here against
       112,499.16 over 1,175 on #revenue and /api/kpis, the fleet +1,130.
       And per km is the revenue of the rows that HAVE a distance over that
       distance — the same pairing /api/kpis makes with
       priced_measured_revenue — because dividing all priced revenue by the km
       of the few priced rows reporting one put 'hotel: hourly' at AED 350 a
       km: ten charters' money over the 10 km of the one that filed a
       distance. */
    `SELECT platform, ${dim.col} AS label, count(*)::int n,
            round(sum(price) FILTER (WHERE has_fare)::numeric, 2) revenue,
            count(*) FILTER (WHERE has_fare)::int priced_n,
            round(sum(distance_km) FILTER (WHERE has_fare AND has_distance)::numeric,0) priced_km,
            round(sum(price) FILTER (WHERE has_fare AND has_distance)::numeric, 2) priced_km_revenue,
            count(*) FILTER (WHERE has_fare AND has_distance)::int priced_km_n,
            -- FILTER (WHERE has_distance), like every other average of this
            -- column. has_distance is distance_km NOT NULL and > 0 and < 500:
            -- the zero that means the ride never ran, and the FMS odometer
            -- reading that means the tracker had a bad day. Unguarded, Bolt's
            -- cancellations dragged this average to a third of the truth
            -- (/api/mix showed 3.97 km against 11.36) until schema_v55 nulled
            -- them; the outlier half of the guard is still unprotected without
            -- this, and the guard already exists three lines away.
            round(avg(distance_km) FILTER (WHERE has_distance)::numeric,1) avg_km
     -- FB, not F, for EVERY dimension including platform. The exception used
     -- to be here so the platform donut could show FMS as a slice — but FMS
     -- rows are telematics twins of journeys uber and hotel already report, so
     -- the ring's centre total became the fleet's trips plus a second copy of
     -- most of them. Live, that donut printed "7,167 total" six inches under a
     -- Trips KPI reading 1,768 on the identical window. Telematics volume is
     -- returned as its own field below rather than as a slice of the same ring.
     FROM trip_norm WHERE ${FB}
     GROUP BY platform, ${dim.col}
     ORDER BY n DESC`, p);

  const [tele] = await q(
    `SELECT count(*)::int n, round(sum(distance_km) FILTER (WHERE has_distance)::numeric, 0) km
     FROM trip_norm WHERE ${F} AND NOT is_booking`, p);

  // Rows the provider never labelled are dropped from the breakdown rather than
  // charted as a category called "unknown": every telematics trip has a NULL
  // payment type, which made an 80%-unknown donut that said nothing. The count
  // is still available from /api/mix/detail so a view can caption the coverage.
  const labelled = rows.filter((r) => r.label != null && r.label !== '');

  const fold = (list, keyOf) => {
    const m = new Map();
    for (const r of list) {
      const k = keyOf(r);
      const cur = m.get(k) || { label: k, platform: dim.per_platform ? r.platform : null,
        n: 0, revenue: 0, priced_n: 0, priced_km: 0, _kmrev: 0, _kmn: 0, _kmw: 0, _km: 0 };
      cur.n += r.n;
      cur.revenue += +r.revenue || 0;
      cur.priced_n += r.priced_n;
      cur.priced_km += +r.priced_km || 0;
      cur._kmrev += +r.priced_km_revenue || 0;
      cur._kmn += r.priced_km_n || 0;
      if (r.avg_km != null) { cur._km += +r.avg_km * r.n; cur._kmw += r.n; }
      m.set(k, cur);
    }
    return [...m.values()].map((c) => ({
      label: c.label, platform: c.platform, n: c.n,
      revenue: c.priced_n ? c.revenue : null,
      priced_n: c.priced_n, priced_km: c.priced_km || null,
      /* The fares over that distance, so a total per km can be worked out from the rows. */
      priced_km_revenue: c.priced_km ? +c._kmrev.toFixed(2) : null,
      avg_km: c._kmw ? +(c._km / c._kmw).toFixed(1) : null,
      // Per-trip money is only meaningful over the priced rows.
      revenue_per_trip: c.priced_n ? +(c.revenue / c.priced_n).toFixed(2) : null,
      /* Same rows top and bottom, and only where they are most of the priced
         rows: a per-km over one charter in ten describes that charter. */
      revenue_per_km: c.priced_km > 0 && c._kmn * 2 >= c.priced_n
        ? +(c._kmrev / c.priced_km).toFixed(2) : null,
    })).sort((a, b) => b.n - a.n);
  };

  const out = dim.per_platform
    ? fold(labelled, (r) => `${r.platform}: ${r.label}`)
    : fold(labelled, (r) => r.label);

  // The bare array is what several views already consume. The telematics count
  // rides along as a non-enumerable-ish extra property so a caller that wants
  // to caption the coverage can, without it becoming a slice.
  Object.defineProperty(out, 'telematics_journeys', { value: tele?.n ?? 0, enumerable: false });
  res.set('x-telematics-journeys', String(tele?.n ?? 0));
  res.json(out);
}));

/* The same breakdown with its metadata — what the dimension means, how much of
   it is unlabelled, and whether it is safe to compare across platforms. The
   bare array above is kept because several views already consume it. */
app.get('/api/mix/detail', wrap(async (req, res) => {
  const key = MIX_DIMS[req.query.by] ? req.query.by : 'product';
  const dim = MIX_DIMS[key];
  const p = range(req);
  const rows = await q(
    /* has_fare and same-row per km, as /api/mix above (CAL-R8). */
    `SELECT platform, ${dim.col} AS label, count(*)::int n,
            round(sum(price) FILTER (WHERE has_fare)::numeric, 2) revenue,
            count(*) FILTER (WHERE has_fare)::int priced_n,
            round(sum(distance_km) FILTER (WHERE has_fare AND has_distance)::numeric,0) priced_km,
            round(sum(price) FILTER (WHERE has_fare AND has_distance)::numeric, 2) priced_km_revenue,
            count(*) FILTER (WHERE has_fare AND has_distance)::int priced_km_n
     FROM trip_norm WHERE ${dim.col === 'platform' ? F : FB} GROUP BY platform, ${dim.col} ORDER BY n DESC`, p);
  const unlabelled = rows.filter((r) => r.label == null || r.label === '');
  const labelled = rows.filter((r) => r.label != null && r.label !== '');
  const total = rows.reduce((a, r) => a + r.n, 0);
  res.json({
    dimension: key,
    per_platform: dim.per_platform,
    total_trips: total,
    unlabelled_trips: unlabelled.reduce((a, r) => a + r.n, 0),
    /* What they earned, so that a table of the groups with one row for these
       ties to Gross Revenue (the audit, trips 6: the counts were two short). */
    unlabelled_priced_n: unlabelled.reduce((a, r) => a + r.priced_n, 0),
    unlabelled_revenue: unlabelled.some((r) => r.priced_n)
      ? +unlabelled.reduce((a, r) => a + (+r.revenue || 0), 0).toFixed(2) : null,
    unlabelled_platforms: [...new Set(unlabelled.map((r) => r.platform))],
    groups: labelled.map((r) => ({
      platform: r.platform, label: r.label, n: r.n,
      revenue: r.priced_n ? +r.revenue : null,
      priced_n: r.priced_n,
      revenue_per_trip: r.priced_n ? +(r.revenue / r.priced_n).toFixed(2) : null,
      revenue_per_km: r.priced_km > 0 && r.priced_km_n * 2 >= r.priced_n
        ? +(r.priced_km_revenue / r.priced_km).toFixed(2) : null,
    })),
  });
}));

/* ───────────────────────── drivers ───────────────────────── */
/* One row per PERSON, ranked.
   ─────────────────────────────────────────────────────────────────────────
   This grouped by (driver_name, driver_ext_id, platform) — one row per
   ACCOUNT. A ranking is a comparison, and comparing accounts ranks the fleet
   wrongly in a specific direction: somebody working Uber and Bolt appeared
   twice, each row carrying a fraction of their work, so they placed BELOW a
   single-platform driver who did less in total. The same fold used everywhere
   else puts each human on one row carrying all of it.

   Still capped, so the response says how many people there are and how many of
   them are shown; the page prints that rather than implying the list is the
   roster. */
app.get('/api/drivers/leaderboard', wrap(async (req, res) => {
  const p = range(req);
  /* Grouped on the stored fold, and counted in the same pass.
     ─────────────────────────────────────────────────────────────────────────
     Two faults, both of which this page's sibling panels had already had
     fixed. The fold that turns a person's several platform accounts into one
     row is two nested regexes, and running it as the GROUP BY key costs
     nineteen twentieths of the query (schema_v20 measured 2,434ms against
     129ms); trip.person_key is that expression, stored and indexed. And the
     population underneath the table — "N of M people", which has to count
     everybody rather than the hundred rows shown, or the sentence understates
     the fleet — was a second full aggregation of the same window at the same
     grain. It rides on the first one now.

     The filter still tests driver_name. Matching the partial index's own
     predicate is what took the driver directory from 4.3 seconds to 41. */
  const rows = await q(
    `WITH people AS (
       SELECT t.person_key AS person,
            max(n.driver_name) AS driver_name,
            (array_agg(DISTINCT n.driver_ext_id) FILTER (WHERE n.driver_ext_id IS NOT NULL))[1] AS driver_ext_id,
            /* ALL of them, not just the one above. array_agg(DISTINCT …) sorts,
               so [1] is the alphabetically smallest of a person's account ids —
               fine as the id to address them by, wrong as the only place to
               look for something filed under an account. The photograph join
               below used it and therefore found nothing for anybody whose Uber
               account happens to sort second. */
            array_agg(DISTINCT n.driver_ext_id) FILTER (WHERE n.driver_ext_id IS NOT NULL) AS ext_ids,
            array_remove(array_agg(DISTINCT n.platform), NULL) AS platforms,
            count(DISTINCT n.driver_ext_id)::int accounts,
            mode() WITHIN GROUP (ORDER BY n.plate) AS plate,
            count(*)::int trips,
            /* The rank the caption promises. This table sits under "Top
               drivers" with a completion rate beside every row and was ordered
               by TOTAL bookings, so rank 1 had 271 trips at 84% — 228
               completed — above rank 2's 257 at 89%, which is 229. The list
               was correct about a number it was not sorted by. */
            count(*) FILTER (WHERE n.outcome='completed')::int completed_trips,
            round(sum(n.distance_km) FILTER (WHERE n.has_distance)::numeric,0) km,
            round(avg(n.distance_km) FILTER (WHERE n.has_distance)::numeric,1) avg_km,
            round(sum(n.price) FILTER (WHERE n.has_fare)::numeric, 2) revenue,
            -- Testing status = 'completed' scored every completed Bolt trip as a
            -- failure (Bolt says 'finished'), and FMS telematics rows, which
            -- hardcode 'completed' and cannot be cancelled at all, padded the
            -- denominator. outcome is NULL on telematics, so FILTER drops them
            -- from both sides rather than counting them as successes.
            round(100.0*count(*) FILTER (WHERE n.outcome='completed')
                  /nullif(count(*) FILTER (WHERE n.outcome IS NOT NULL),0)) completion_pct,
            count(*) FILTER (WHERE n.outcome IS NOT NULL)::int outcome_n
       FROM trip_norm n ${JOIN_TRIP}
       WHERE ${W('n')} AND coalesce(btrim(n.driver_name), '') <> ''
       GROUP BY t.person_key),
     /* What actually reached the fleet for this person's work.
        ─────────────────────────────────────────────────────────────────────
        The revenue column above is sum(trip.price), and Uber's trip export carries no
        fare column at all. Measured on production 2026-09-04 at days=30, 71 of
        the hundred rows this endpoint returns have revenue null — and the
        phone's People tab, which has no other money on the row, printed an
        em-dash for 72 of 100 at a month and 81 of 100 at a year, then sorted
        those dashes to 0 so everyone driving Uber filed below anyone with a
        single priced hotel booking. Nauman Hassan, 40,596 km, ranked on
        nothing.

        None of those is genuinely unmeasured. For the same window
        /api/drivers/directory holds money for 72 of those 72 and payout for 72
        of 72; the two blocks below are that same computation, keyed on
        person_key so a person's several platform accounts land on the one row
        this list already folds them onto.

        Not narrowed by the platform chip, the way the directory's copy is not:
        driver_day carries the platforms a person worked that day as an array
        and its money column covers all of them, so there is no per-channel share to
        take. money_source travels with the figure for that reason. */
     pay AS (
       SELECT person_key AS person,
              round(sum(earnings)::numeric, 2) AS payout,
              /* Days whose row carries money (SIB6, PAYOUT_MONEY_DAY): a Yango
                 summary row with no money field is not a paid day. */
              count(DISTINCT day) FILTER (WHERE ${PAYOUT_MONEY_DAY()})::int AS payout_days
         FROM driver_payout_day
        WHERE day BETWEEN $1::date AND $2::date
          AND ($3::text IS NULL OR platform = $3)
          AND ($4::text IS NULL OR fleet_id = $4)
          AND coalesce(person_key, '') <> ''
        GROUP BY 1
     ),
     /* driver_day.money is the resolution this fleet already made: per
        platform, the statement's net where a channel filed one and its fares
        where it did not (src/rollup.js). money_period_days travels with it
        because most of it is a weekly statement divided across its days, and
        the coarsest period on a person's days is what limits what can be said
        about their total — a page that prints the money without it is stating
        a week's figure over a day. */
     dmoney AS (
       SELECT person_key AS person,
              round(sum(money)::numeric, 2) AS money,
              count(*) FILTER (WHERE money IS NOT NULL)::int AS money_days,
              /* From the days that carry money (api/money_grain_sql.js, CAL-M6). */
              ${moneyGrainSql().period} AS money_period_days,
              ${moneyGrainSql().source} AS money_source
         FROM driver_day
        WHERE day BETWEEN $1::date AND $2::date
          AND ($4::text IS NULL OR fleet_id = $4)
          AND coalesce(person_key, '') <> ''
        GROUP BY 1
     )
     /* The person's face, joined on the id the row already carries. LEFT,
        because a person with a hotel record and an Uber one has two compliance
        rows and only Uber's carries a photo — so the one with a picture wins
        rather than whichever the planner reached first.

        Joined against driver_photo, not driver_compliance. The column on
        compliance holds Uber's own signed URL, which authorises for twelve
        hours and is therefore dead by the time almost any reader arrives;
        driver_photo holds the bytes this product fetched while that URL still
        worked. The presence of a row here is exactly the condition under which
        a servable address exists, so the join IS the test — and it reads two
        key columns, never the image. */
     SELECT people.*, pic.platform AS photo_platform, pic.driver_ext_id AS photo_id,
            count(*) OVER ()::int AS _people,
            pay.payout, coalesce(pay.payout_days, 0) AS payout_days,
            dm.money, coalesce(dm.money_days, 0) AS money_days,
            dm.money_period_days, dm.money_source
       FROM people
       LEFT JOIN pay ON pay.person = people.person
       LEFT JOIN dmoney dm ON dm.person = people.person
       /* ANY of the person's accounts, and LATERAL … LIMIT 1 so that however
          many match, exactly one row comes back and the people row cannot be
          duplicated by its own decoration. */
       LEFT JOIN LATERAL (
         SELECT dp.platform, dp.driver_ext_id FROM driver_photo dp
          WHERE dp.driver_ext_id = ANY(people.ext_ids)
          LIMIT 1) pic ON true
       ORDER BY completed_trips DESC, trips DESC LIMIT 100`, p);
  const people = rows.length ? rows[0]._people : 0;
  /* picture_url is this product's own address for the copy it holds, never
     Uber's. See photoHref in api/redact.js: the stored URL is 480 bytes of
     credential that stopped working twelve hours after it was written, and on
     production it was 12.2% of this response's entire body. */
  for (const r of rows) {
    r.picture_url = photoHref(r.photo_platform, r.photo_id);
    delete r._people; delete r.photo_platform; delete r.photo_id; delete r.ext_ids;
  }
  res.json({ rows, people: people || rows.length, shown: rows.length,
    truncated: people > rows.length });
}));

/* One row per PERSON, with a column per platform that actually has data.
   Three things were wrong here at once and they compounded:
     - the hard-coded column list had no `hotel`, which is one of only three
       platforms with trip data, so a driver working Uber and the hotel channel
       scored one platform and the panel printed the flat denial "No driver in
       this window has trips on more than one platform" — on a page whose own
       directory had already listed five of them;
     - total_trips was count(*) over ALL platforms while the columns covered
       four, so a row could show four zeros beside a three-digit total;
     - the grouping key was the raw name string, so "Kashif Ali Ayyub khan" and
       "KASHIF ALI AYYUB KHAN" were two people, neither of whom looked
       cross-platform.
   The fold is the same one the driver directory uses. */
app.get('/api/drivers/cross-platform', wrap(async (req, res) => {
  const p = range(req);
  const platforms = (await q(
    `SELECT DISTINCT platform FROM trip_norm WHERE ${F} AND driver_name IS NOT NULL ORDER BY 1`, p))
    .map((r) => r.platform);
  const cols = platforms.map((pl) =>
    `count(*) FILTER (WHERE n.platform = ${quote(pl)})::int "${pl}_trips"`).join(',\n          ');
  /* Grouped on the STORED fold, and aggregated once.
     ─────────────────────────────────────────────────────────────────────────
     A person can hold several platform accounts, so this table folds them by
     name — and it did that by running the fold's two nested regexes over every
     row, as the GROUP BY key. schema_v20 added `trip.person_key` as a stored
     generated column carrying exactly that expression, with an index, and
     recorded the measurement in its own header: the same aggregate costs
     2,434ms with the regex and 129ms without it. This route was the one site
     that never moved to it.

     It also aggregated the same rows TWICE — once for the hundred and fifty
     rows the page shows, and again in full for the two population counts
     underneath it ("N of M people work more than one channel", which must be
     counted over everybody rather than over the page). One CTE now serves
     both.

     The join is 1:1 — `trip` is PRIMARY KEY (platform, external_id), which is
     the join key — so nothing fans out and no count inflates. And the WHERE
     deliberately still tests driver_name rather than person_key: making the
     predicate match the partial index's definition is what took the driver
     directory from 4.3 seconds to 41, because the planner then chose that
     index and walked most of the table with it. person_key is the grouping
     key here, never the filter.

     THE PERSON SPINE FIRST (2026-12-25), as the Drivers page beside it counts:
     the stored key folds by name and by the merge register, so a person whose
     two accounts are spelled differently was two rows here and one there.
     Measured on production for 18-20 December 2026: "of the 101 people who
     worked in these dates" under a headline of 98 drivers who drove, two of
     them listed in five rows. An account the spine has not placed, or has on
     two people, keeps the stored key. */
  const rows = await q(
    `WITH people AS (
       SELECT coalesce('p:' || sp.driver_id, t.person_key) AS person, max(n.driver_name) driver_name,
            ${cols}${cols ? ',' : ''}
            count(*) FILTER (WHERE n.is_booking)::int booking_trips,
            count(*) FILTER (WHERE NOT n.is_booking)::int telematics_journeys,
            count(*)::int total_trips,
            count(DISTINCT n.platform)::int platform_count,
            count(DISTINCT n.driver_ext_id)::int accounts,
            -- Any one of the person's platform ids. /api/driver/* resolves an
            -- id to the whole folded person, so one is enough to make the name
            -- a link; without it the row named somebody you could not open.
            (array_agg(DISTINCT n.driver_ext_id) FILTER (WHERE btrim(n.driver_ext_id) <> ''))[1] AS driver_ext_id,
            round(sum(n.distance_km) FILTER (WHERE n.has_distance)::numeric,0) km,
            round(sum(n.price) FILTER (WHERE n.has_fare)::numeric, 2) revenue,
            count(*) FILTER (WHERE n.has_fare)::int priced_trips,
            /* What they drove. A person working three platforms is usually
               working them from ONE car, and that was the fact this table
               could not show: the row folded four accounts into one human and
               then made you open them to find out which asset it was. Taken
               from the trips in this window rather than from custody, because
               the fold here is by name and custody is keyed per id. */
            /* nullif(btrim(...), '') and not IS NOT NULL.
               ─────────────────────────────────────────────────────────────
               The trip table stores a missing plate as the empty STRING as
               well as as NULL, and only the NULL half was being filtered.
               Measured over a year: 47 of these 150 people carried '' in
               their plate list. array_agg(DISTINCT) sorts ascending so ''
               sorts FIRST and always took one of the three [1:3] slots — the
               "three cars they drove" was two cars and a blank — while
               plate_n counted the blank as a vehicle and mode() could return
               it as the car they mostly drive. */
            (array_agg(DISTINCT nullif(btrim(n.plate), ''))
              FILTER (WHERE nullif(btrim(n.plate), '') IS NOT NULL))[1:3] AS plates,
            count(DISTINCT nullif(btrim(n.plate), ''))
              FILTER (WHERE nullif(btrim(n.plate), '') IS NOT NULL)::int plate_n,
            mode() WITHIN GROUP (ORDER BY nullif(btrim(n.plate), '')) AS main_plate
       FROM trip_norm n ${JOIN_TRIP}
       LEFT JOIN (SELECT external_id, min(driver_id) AS driver_id FROM driver_platform_id
                   WHERE detached_at IS NULL GROUP BY 1 HAVING count(DISTINCT driver_id) = 1) sp
              ON sp.external_id = n.driver_ext_id
       WHERE ${W('n')} AND coalesce(btrim(n.driver_name), '') <> ''
       GROUP BY coalesce('p:' || sp.driver_id, t.person_key))
     SELECT *,
            /* The population, carried on every row rather than counted by a
               second pass over the same grain. */
            count(*) OVER ()::int AS _people,
            count(*) FILTER (WHERE platform_count > 1) OVER ()::int AS _multi
       FROM people ORDER BY total_trips DESC LIMIT 150`, p);
  /* Counted over every person, not over the 150 rows this page happened to
     receive. The panel prints "N of M people work more than one channel", and
     with more than 150 drivers in the window M was the cap — so the sentence
     understated the fleet and the share it implies was wrong. */
  const pop = rows.length
    ? { people: rows[0]._people, multi: rows[0]._multi }
    : { people: 0, multi: 0 };
  for (const r of rows) { delete r._people; delete r._multi; }
  res.json({ platforms, drivers: rows,
    people: pop?.people ?? rows.length,
    multi_platform: pop?.multi ?? 0,
    shown: rows.length,
    truncated: (pop?.people ?? 0) > rows.length,
    note: 'One row per person, as the Drivers page counts them, and the columns cover every '
      + 'platform with data in this window, so the total is the sum of what is shown.' });
}));

/* Platform-reported performance records, most recent period first.
   ─────────────────────────────────────────────────────────────────────────
   Capped, and it started to bite the moment the Uber collector was fixed: a
   weekly period used to hold ten drivers because the collector could only see
   ten, and now holds a hundred and fifty, so 300 rows is two periods rather
   than a year of them. The list looked identical before and after — no error,
   no gap, just fourteen periods that quietly stopped being in it.

   The totals are counted over the whole window so the page can say what it is
   showing, and the periods are listed in full: a reader choosing a period from
   a menu built out of a truncated list cannot see the ones that were cut. */
app.get('/api/drivers/performance', wrap(async (req, res) => {
  const p = range(req);
  /* Every figure here reads driver_payout / driver_payout_day rather than
     driver_performance. The raw table is a log of REPORT WINDOWS, and the same
     payout week arrives under two keys whenever a backfill and a catch-up use
     different grids — so `sum(earnings)` over it counted the money two and
     three times. The window is also matched on overlap now, not containment:
     `period_start >= from AND period_end <= to` means "periods wholly inside",
     which drops the weeks straddling both edges of every 30-day view.
     See sql/schema_v23.sql. */
  const rows = await q(
    `SELECT platform, driver_name, driver_ext_id, period_start, period_end,
            period_days, days_used,
            round(trips::numeric,0)::int AS trips,
            round(hours_online::numeric,2) AS hours_online,
            round(hours_on_trip::numeric,2) AS hours_on_trip,
            round(distance_km::numeric,1) AS distance_km,
            round(period_earnings::numeric,2) AS earnings,
            round(earnings::numeric,2) AS counted,
            round(cash_earnings::numeric,2) AS cash_earnings
     FROM driver_payout WHERE period_end >= $1 AND period_start <= $2
       AND ($3::text IS NULL OR platform=$3) AND ($4::text IS NULL OR fleet_id=$4)
     ORDER BY period_start DESC, trips DESC NULLS LAST LIMIT 300`, p);
  const [t] = await q(
    /* `total` counts payout ROWS, because that is what `rows` above lists and
       what `truncated` compares against — a day count here would report the
       list as truncated on a window that fits entirely. */
    `SELECT count(DISTINCT (platform, driver_ext_id, period_start, period_end))::int total,
            count(DISTINCT (platform, period_start, period_end))::int periods,
            /* "N paid days" under the total (api/public/app.js): days whose
               row carries money, not days with a row (SIB6, PAYOUT_MONEY_DAY).
               Under a Yango chip this read every day Yango filed a summary
               beside an earnings total that holds none of them. */
            count(DISTINCT day) FILTER (WHERE ${PAYOUT_MONEY_DAY()})::int payout_days,
            /* driver_payout_day carries the stored fold since
               sql/schema_v51.sql — the same expression, evaluated once per
               write instead of once per row per request. */
            ${peopleCountStored('person_key', 'driver_ext_id')}::int people,
            round(sum(earnings)::numeric, 2) AS earnings,
            round(sum(cash_earnings)::numeric, 2) AS cash_earnings,
            array_remove(array_agg(DISTINCT platform), NULL) AS platforms
     FROM driver_payout_day WHERE day BETWEEN $1 AND $2
       AND ($3::text IS NULL OR platform=$3) AND ($4::text IS NULL OR fleet_id=$4)`, p);
  const periods = await q(
    /* PEOPLE, the way the header eight lines above already counts them.
       ────────────────────────────────────────────────────────────────────
       `totals.people` is peopleCountStored over these very rows and this
       breakdown was count(DISTINCT driver_ext_id) over them — one handler,
       one table, two rules, and the per-period figure the larger of the two by
       the fleet's 1.76 accounts per person. Nothing renders periods[].drivers
       today, which is the only reason it never showed up as a contradiction on
       screen; a field that is wrong and unread is a field that is wrong the
       day somebody reads it. Both readings come back and both are named. */
    `SELECT platform, to_char(period_start,'YYYY-MM-DD') AS period_start,
            to_char(period_end,'YYYY-MM-DD') AS period_end,
            ${peopleCountStored('person_key', 'driver_ext_id')}::int drivers,
            count(DISTINCT driver_ext_id)::int driver_accounts,
            round(sum(earnings)::numeric,2) AS earnings
     FROM driver_payout_day WHERE day BETWEEN $1 AND $2
       AND ($3::text IS NULL OR platform=$3) AND ($4::text IS NULL OR fleet_id=$4)
     GROUP BY 1,2,3 ORDER BY 2 DESC, 1`, p);
  res.json({ rows, periods, totals: t, shown: rows.length,
    truncated: (t?.total ?? 0) > rows.length });
}));

/* ───────────────────────── vehicles / fleet ───────────────────────── */
app.get('/api/vehicles', wrap(async (req, res) => {
  const rows = await q(
  /* Bookings and telematics journeys are counted separately and never summed:
     an FMS row is the same physical journey the ride platform already reported,
     so adding them showed a 2–3.5x overcount as "trips". Distance is guarded by
     has_distance for the same reason the schema documents — one odometer-derived
     FMS row carries 193,027 km and put 1.6 million km against a single car. */
  /* The people count comes from the STORED fold, through the base table.
     ─────────────────────────────────────────────────────────────────────
     peopleCount() evaluates two nested regexes — one with a backreference —
     per row, and this query's row set is every trip in the window. That is the
     same cost sql/schema_v20.sql stored the column to remove, and the same
     reasoning that took /api/alerts/by-driver from 93 seconds; the view cannot
     expose person_key, so JOIN_TRIP fetches it from the row the view is built
     on. The answer is identical by construction — test/person_key.test.mjs
     holds the stored expression to the JS one — and test/consistency.test.mjs
     holds this endpoint's driver count to the pages that state it elsewhere. */
  `SELECT n.plate,
          count(*) FILTER (WHERE n.is_booking)::int trips,
          count(*) FILTER (WHERE NOT n.is_booking)::int telematics_journeys,
          round(sum(n.distance_km) FILTER (WHERE n.is_booking AND n.has_distance)::numeric,0) km,
          round(sum(n.distance_km) FILTER (WHERE NOT n.is_booking AND n.has_distance)::numeric,0) telematics_km,
          round(sum(n.price) FILTER (WHERE n.has_fare)::numeric, 2) revenue,
          count(*) FILTER (WHERE n.has_fare)::int priced_trips,
          ${peopleCountStored()}::int drivers,
          count(distinct n.platform)::int platforms,
          /* The same defect /api/vehicle/profile carried: last_trip was a max
             over EVERY row, telematics included, three lines below a trips
             column that already filters on is_booking. So a car that has never
             carried a passenger but whose tracker reported this morning showed
             a last_trip of this morning, and the idle and utilisation views on
             the same page disagreed with the ones fed by trip data. 46 of 227
             production plates are affected. The movement is still shown — it
             is worth knowing — under its own name. */
          max(n.requested_at) FILTER (WHERE n.is_booking) last_trip,
          max(n.requested_at) last_movement,
          cd.driver_name AS current_driver, cd.driver_ext_id AS current_driver_id,
          cd.as_of AS driver_as_of
   FROM trip_norm n ${JOIN_TRIP}
   LEFT JOIN vehicle_current_driver cd ON cd.plate = n.plate
   WHERE ${W('n')} AND n.plate IS NOT NULL AND n.plate<>''
   GROUP BY n.plate, cd.driver_name, cd.driver_ext_id, cd.as_of
   ORDER BY trips DESC, telematics_journeys DESC LIMIT 200`, range(req));
  /* How many vehicles there ARE, so the busiest 200 cannot be read as the
     fleet. /api/vehicles/directory is the complete register; this endpoint is
     the ranked slice, and a slice that does not say so is a wrong total. */
  const [t] = await q(
    `SELECT count(DISTINCT t.plate)::int vehicles FROM trip_norm t
     WHERE ${W('t')} AND t.plate IS NOT NULL AND t.plate<>''`, range(req));
  res.json({ rows, total: t?.vehicles ?? rows.length, shown: rows.length,
    truncated: (t?.vehicles ?? 0) > rows.length });
}));

/* NOT THE PLATES THE TRACKER HAS STOPPED LISTING (FIXLIST C18, 2026-11-12).
   Measured on production that morning: 268 rows, 177 of them CABMAN, and 132
   of those with a last poll more than a day old — plates the provider stopped
   listing, frozen at their last fix and position. 29 of the 60 rows the page
   called Moving were among them, moving at a speed recorded days before.
   ROSTER_KEEP takes a set-aside plate's CABMAN fixes out of the candidates
   for its newest fix: a plate another feed still reports shows that feed's
   fix, and one only CABMAN ever reported has none left and drops out.
   STILL A BARE ARRAY, deliberately. The access manifest shapes this route by
   path — '[].lat', '[].lng', '[].place' are withheld from a role without
   locations, and rows are narrowed by '[]'.fleet_id for a one-fleet reader —
   so wrapping it in an object would have handed every role every position.
   The sentence saying what was set aside is GET /api/fleet/roster, which the
   Live and Map pages read beside this one (api/fleet_roster_routes.js). */
app.get('/api/live', wrap(async (_, res) => res.json(await q(
  `WITH RECURSIVE ${TELEMETRY_PLATES}
   SELECT s.plate, s.fleet_id, s.source, s.captured_at, s.polled_at, s.lat, s.lng, s.speed, s.status,
          /* TWO SEAT SENSORS, ONE READING PER ROW, EACH NAMED.
             ─────────────────────────────────────────────────────────────
             CABMAN DT reports occupied/empty in seat_occupied. FMS reports a
             passenger COUNT in seat_count (schema_v84), and the operator
             ruled on 2026-09-23 that 1 or more is passengers aboard and 0 is
             an empty seat. The page's Seat column, the Engaged tile and the
             map marker all read seat_occupied, and every FMS row read "not
             reported" under a caption saying only CABMAN carries a seat
             sensor — false since FMS's live count began to be collected.
             So an FMS row's reading is derived HERE, at read time, by the
             same rule the reconciler applies in memory; nothing is written
             back to seat_occupied. NULL stays NULL: an FMS fix with no count
             is not an empty seat. seat_count and seat_source travel beside
             it so the page can say whose reading it is. */
          CASE WHEN s.source = 'fms' THEN (s.seat_count >= 1) ELSE s.seat_occupied END AS seat_occupied,
          s.seat_count,
          CASE WHEN s.source = 'cabman' AND s.seat_occupied IS NOT NULL THEN 'CABMAN DT'
               WHEN s.source = 'fms' AND s.seat_count IS NOT NULL THEN 'FMS live seat count'
          END AS seat_source,
          s.ac_on, s.odometer,
          /* A zero from FMS is an ABSENT READING, not an empty tank.
             ─────────────────────────────────────────────────────────────
             Measured live: 83 of 130 vehicles carry a fuel_level and every
             single one of them is 0, and all 83 are the FMS feed. The front
             end already knew this and rendered a dash with an explanation —
             which is 130 explained dashes in a column headed "Charge".

             Nulled here instead, at the one place that knows which feed the
             row came from, so the column reads as ABSENT rather than as a
             fleet of flat batteries. CABMAN and Uber report no level at all,
             so their rows were already null. */
          CASE WHEN s.source = 'fms' AND coalesce(s.fuel_level, 0) = 0
               THEN NULL ELSE s.fuel_level END AS fuel_level,
          /* Staleness is a property of the FIX, not of our poll. CABMAN returns
             the last known position of every vehicle on every cycle, so a
             tracker that died in April 2024 still gets a fresh polled_at every
             five minutes — and 55 of 130 vehicles were being shown as live with
             no actual fix in over eleven minutes. The poll age is returned
             separately so "our collector is down" and "this tracker stopped
             reporting" stay two different states. */
          (now() - s.captured_at > ${FIX_FRESH}) AS stale,
          round(extract(epoch FROM now() - s.captured_at) / 60)::int AS fix_age_min,
          round(extract(epoch FROM now() - s.polled_at) / 60)::int AS poll_age_min,
          cd.driver_name AS current_driver, cd.as_of AS driver_as_of,
          /* WHO, NOT ONLY WHAT THEY ARE CALLED (OPS, 2026-12-30). The row carried
             a name and nothing to open or to ring: 136 of 136 rows on production
             had the name and none had an id. current_driver_id is the account the
             custody record is on, current_person_id the person behind it, null
             while the account is joined to nobody. */
          cd.driver_ext_id AS current_driver_id, dp.driver_id::int AS current_person_id,
          /* THE GROUND IT IS ON, named by the fleet's own history
             (api/place_sql.js). Added 2026-10-13 for the assistant, which is
             asked "where is L19262" and must not answer with a decimal pair;
             the map ignores it. Withheld with lat/lng from a role without
             locations — the manifest's LOC paths name it. */
          ${placeAt('s.lat', 's.lng')} AS place,
          /* The three facts apart, each with its own age (NEWEST_* in
             api/telemetry_sql.js). The columns above stay the newest row of
             any source, as every other reader expects. */
          CASE WHEN g.plate IS NULL THEN NULL ELSE jsonb_build_object('source', g.source, 'lat', g.lat, 'lng', g.lng,
            'at', g.captured_at, 'age_min', round(extract(epoch FROM now() - g.captured_at) / 60)::int,
            'speed', g.speed, 'place', ${placeAt('g.lat', 'g.lng')}) END AS position,
          CASE WHEN k.plate IS NULL THEN NULL ELSE jsonb_build_object('source', k.source, 'status', k.status,
            'at', k.captured_at, 'age_min', round(extract(epoch FROM now() - k.captured_at) / 60)::int,
            'checked_min', round(extract(epoch FROM now() - k.polled_at) / 60)::int,
            'lock', ${REAL_FIX('k.')}, 'speed', k.speed, 'odometer', k.odometer, 'ac_on', k.ac_on,
            'seat_occupied', CASE WHEN k.source = 'fms' THEN (k.seat_count >= 1) ELSE k.seat_occupied END,
            'seat_count', k.seat_count) END AS tracker,
          CASE WHEN u.plate IS NULL THEN NULL ELSE jsonb_build_object('source', u.source, 'status', u.status,
            'at', u.captured_at, 'age_min', round(extract(epoch FROM now() - u.captured_at) / 60)::int) END AS platform_status
   /* The newest FIX, not the newest poll.
      ─────────────────────────────────────────────────────────────────────
      CABMAN returns the last known position of every vehicle on every cycle,
      so polled_at is fresh for all 130 plates every five minutes whether or
      not the tracker actually reported. Ordering by it means every row in a
      cycle ties, and which one DISTINCT ON keeps is then arbitrary — the map
      could show a position older than one already held, and nothing on the
      page would say so. captured_at is what the tracker says the time was,
      which is the only column that orders positions.

      A fix captured in the FUTURE is a tracker whose clock runs ahead of ours,
      not a newer position, so those sort last rather than winning forever —
      the same distinction api/../src/reconcile.js draws between skew and age.
      polled_at breaks the remaining ties, so the result is deterministic.
      One plate at a time through the index — see api/telemetry_sql.js. */
   FROM plates p
   CROSS JOIN LATERAL ${LATEST_FIX('p.plate', ROSTER_KEEP('t.'))} s
   LEFT JOIN LATERAL ${NEWEST_TRACKER('p.plate', ROSTER_KEEP('t.'))} k ON true
   LEFT JOIN LATERAL ${NEWEST_POSITION('p.plate', ROSTER_KEEP('t.'))} g ON true
   LEFT JOIN LATERAL ${NEWEST_PLATFORM_STATUS('p.plate')} u ON true
   LEFT JOIN vehicle_current_driver cd ON cd.plate = s.plate
   LEFT JOIN driver_platform_id dp ON dp.platform = cd.platform AND dp.external_id = cd.driver_ext_id AND dp.detached_at IS NULL
   WHERE p.plate IS NOT NULL
   ORDER BY s.plate`, [excludedPlates(await fleetRoster(q))]))));

// Breadcrumb trail. Only GPS-bearing sources: Uber writes driver-status rows into
// the same table with no coordinates, and those would otherwise punch holes in a path.
// And no 0,0 "no satellite lock" fixes (FIXLIST V11): one of those in a trail
// drew a line to the Gulf of Guinea and back.
app.get('/api/track', wrap(async (req, res) => {
  if (!req.query.plate) return res.status(400).json({ error: 'plate required' });
  res.json(await q(
    `SELECT captured_at, lat, lng, speed, status, seat_occupied, ignition, source
     FROM telemetry_snapshot
     WHERE plate=$1 AND ${REAL_FIX()}
       AND ${dubaiSpanSql('captured_at', '$2', '$3')}
     ORDER BY captured_at`,
    [req.query.plate.toUpperCase().replace(/[\s-]+/g, ''), ...win(req)]));
}));

/* ───────────────────── map: where was the fleet, when ───────────────────── */
// Which plates have a replayable trail on a given day, and who was driving.
app.get('/api/map/days', wrap(async (req, res) => {
  const plate = req.query.plate ? req.query.plate.toUpperCase().replace(/[\s-]+/g, '') : null;
  const rows = await q(
    /* The driver named against a day must be the driver who held the car ON
       THAT DAY. This joined vehicle_current_driver — a view that is DISTINCT ON
       (plate) ORDER BY day DESC, i.e. whoever holds the car NOW — so every
       replayable day in the list, however far back, was labelled with today's
       custodian. Picking a day in March and reading a name off it named
       somebody who may not have driven the vehicle in months.

       vehicle_driver_day is keyed on the Dubai-local day, which is the same key
       this query groups by, so the correct answer is a join rather than a
       lookup. as_of_today is kept so the map can still say who has it now, but
       it is a separate, separately-labelled fact. */
    `WITH d AS (
       SELECT (t.captured_at AT TIME ZONE 'Asia/Dubai')::date AS day,
              t.plate, t.fleet_id, count(*)::int fixes,
              min(t.captured_at) first_fix, max(t.captured_at) last_fix,
              /* An implausible reading is a fault, not a speed (MAX_PLAUSIBLE_KMH):
                 left out, and counted beside, so the page can say so. */
              round(max(t.speed) FILTER (WHERE t.speed <= ${MAX_PLAUSIBLE_KMH})::numeric,0) max_speed,
              count(*) FILTER (WHERE t.speed > ${MAX_PLAUSIBLE_KMH})::int speed_excluded,
              sum((t.seat_occupied)::int)::int occupied_fixes
       FROM telemetry_snapshot t
       /* A position, not a 0,0 "no satellite lock" (FIXLIST V11,
          api/telemetry_sql.js REAL_FIX): a day of nothing but 0,0 fixes was
          offered as a replayable day that drew the car in the Gulf of Guinea. */
       WHERE ${REAL_FIX('t.')}
         AND ($1::text IS NULL OR t.plate = $1)
         AND ${dubaiSpanSql('t.captured_at', '$2', '$3')}
       GROUP BY 1,2,3
       HAVING count(*) >= 2)
     SELECT d.*,
            vdd.driver_name, vdd.driver_ext_id, vdd.trips AS driver_trips,
            cd.driver_name AS current_driver_name
     FROM d
     LEFT JOIN LATERAL (
       SELECT driver_name, driver_ext_id, trips FROM vehicle_driver_day v
       WHERE v.plate = d.plate AND v.day = d.day
       ORDER BY v.is_primary DESC, v.trips DESC NULLS LAST LIMIT 1) vdd ON true
     LEFT JOIN vehicle_current_driver cd ON cd.plate = d.plate
     ORDER BY d.day DESC, d.fixes DESC LIMIT 400`,
    [plate, ...win(req)]);
  /* The map's day picker reached exactly 400 rows in production, which is what
     a cap looks like when it has bitten and nothing says so — the day a reader
     is looking for is simply not in the menu, with no hint that it exists. */
  const [t] = await q(
    `SELECT count(*)::int n FROM (
       SELECT 1 FROM telemetry_snapshot t
        WHERE ${REAL_FIX('t.')} AND ($1::text IS NULL OR t.plate = $1)
          AND ${dubaiSpanSql('t.captured_at', '$2', '$3')}
        GROUP BY (t.captured_at AT TIME ZONE 'Asia/Dubai')::date, t.plate
       HAVING count(*) >= 2) g`, [plate, ...win(req)]);
  /* Still a bare array, deliberately, unlike the other capped lists in this
     commit. Those have a front-end item pairing with them; the map's day
     picker does not, and a page nobody is rewriting must not be handed a shape
     it cannot read. The three facts ride on the row instead — every row in one
     response describes the same list, so repeating them is redundant rather
     than ambiguous. */
  res.json(rows.map((r) => ({
    ...r, total: t?.n ?? rows.length, shown: rows.length,
    truncated: (t?.n ?? 0) > rows.length,
  })));
}));

// A day's journey for one vehicle, split into segments wherever the car stopped
// or the gap between fixes is too long to draw a straight line through honestly.
app.get('/api/map/journey', wrap(async (req, res) => {
  if (!req.query.plate) return res.status(400).json({ error: 'plate required' });
  const plate = req.query.plate.toUpperCase().replace(/[\s-]+/g, '');
  /* The default day is TODAY IN DUBAI, not in UTC. The SQL three lines below
     is explicitly Dubai-framed — it shifts the bound by four hours — so a UTC
     default disagreed with the handler's own arithmetic between midnight and
     04:00 Dubai and the vehicle map opened on yesterday's journey during the
     airport wave, which is the shift this page is most used to watch.
     ?day= is a query parameter and therefore already a string; it stays as
     it is, and only the default changes. */
  const day = req.query.day || dubaiIso();
  const fixes = await q(
    `SELECT captured_at, lat, lng, speed, status, seat_occupied, seat_count, source, ignition
     FROM telemetry_snapshot
     /* REAL_FIX, as /api/map/days lists the day (FIXLIST V11): this read
        only asked for a latitude, so a 0,0 row (no satellite lock) broke the
        day's route in two and put a point off the coast of Africa. */
     WHERE plate=$1 AND ${REAL_FIX()}
       AND captured_at >= ($2::date)::timestamptz - interval '4 hours'
       AND captured_at <  ($2::date + 1)::timestamptz - interval '4 hours'
     ORDER BY captured_at`, [plate, day]);
  /* WHAT THE CAR WAS DOING, NOT ONLY WHETHER A SEAT WAS TAKEN (UI audit S7B,
     2026-12-25). The route was one solid line and one dashed one: passenger, or
     not. The question the day is opened for is whether the passenger was on a
     booking. The answer is not worked out again here: a journey with a
     passenger already has a verdict (occupancy_segment, the Unauthorized trips
     pages), and a booking has its own start and end. `job` on each point:
       booking     a passenger, and a platform has the booking
       no_booking  a passenger, and the verdict is that nobody booked it
       undecided   a passenger, and no verdict is on record yet
       to_pickup   an empty seat during a booking: on the way to the rider
       empty       an empty seat and no booking
       booking_unread  a booking in progress, and no seat reading
       unread      no seat reading and no booking */
  const rides = await q(
    `SELECT started_at, ended_at, verdict FROM occupancy_segment
      WHERE plate=$1 AND started_at < ($2::date + 1)::timestamptz - interval '4 hours'
        AND coalesce(ended_at, started_at) >= ($2::date)::timestamptz - interval '4 hours'`, [plate, day]);
  const jobs = await q(
    `SELECT requested_at, ended_at FROM trip_norm
      WHERE plate=$1 AND is_booking AND outcome = 'completed' AND ended_at IS NOT NULL
        AND requested_at < ($2::date + 1)::timestamptz - interval '4 hours'
        AND ended_at >= ($2::date)::timestamptz - interval '4 hours'
        AND ended_at - requested_at < interval '12 hours'`, [plate, day]);
  const spans = (rows, a, b) => rows.map((r) => [+new Date(r[a]), +new Date(r[b] ?? r[a]), r.verdict]);
  const rideSpans = spans(rides, 'started_at', 'ended_at'), jobSpans = spans(jobs, 'requested_at', 'ended_at');
  const jobOf = (t, occ) => {
    const at = +new Date(t);
    const booked = jobSpans.some(([a, b]) => at >= a && at <= b);
    if (occ === null) return booked ? 'booking_unread' : 'unread';
    if (occ === false) return booked ? 'to_pickup' : 'empty';
    const v = rideSpans.filter(([a, b]) => at >= a && at <= b).map((x) => x[2]);
    if (v.some((x) => x === 'authorized' || x === 'partial')) return 'booking';
    if (v.includes('unauthorized')) return 'no_booking';
    return booked ? 'booking' : 'undecided';
  };
  /* A fix's seat reading, from whichever provider sent it: CABMAN DT's
     occupied/empty, or FMS's live passenger count read as occupied at 1 or
     more (the operator's ruling of 2026-09-23). NULL when the fix carries no
     reading — which is not an empty seat. */
  const occOf = (f) => (f.source === 'fms'
    ? (f.seat_count == null ? null : Number(f.seat_count) >= 1)
    : (f.seat_occupied === null || f.seat_occupied === undefined ? null : !!f.seat_occupied));

  // haversine, km
  const R = 6371, rad = (d) => d * Math.PI / 180;
  const dist = (a, b) => {
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  };

  const GAP_MIN = 20;          // a longer silence than this is not a straight line
  const segments = [];
  let cur = null;
  for (let i = 0; i < fixes.length; i++) {
    const f = fixes[i], prev = fixes[i - 1];
    const gapMin = prev ? (new Date(f.captured_at) - new Date(prev.captured_at)) / 6e4 : 0;
    // `occupied` is tri-state on the wire: true, false, or null for "this fix
    // carries no seat reading". The map colours the third case neutrally.
    const occ = occOf(f);
    if (!cur || gapMin > GAP_MIN) { cur = { points: [], occupied: occ }; segments.push(cur); }
    cur.points.push({ t: f.captured_at, lat: f.lat, lng: f.lng, speed: f.speed,
                      status: f.status, occupied: occ, source: f.source, job: jobOf(f.captured_at, occ) });
  }
  const speeds = fixes.map((f) => Number(f.speed)).filter((v) => Number.isFinite(v));
  /* WITH A PASSENGER, PER PROVIDER — measured along each provider's own fixes.
     ─────────────────────────────────────────────────────────────────────────
     A NULL seat reading is NOT an empty seat. When FMS carried no seat reading
     at all, treating NULL as false gave every FMS-tracked vehicle a hard "With
     passenger 0 km · 0% of distance" — including one that ran fifteen bookings
     and 101.9 km that day — and drew its whole trail dashed in the "Running
     empty" colour, which is a positive claim rather than an absence. Only
     fixes that actually reported are measured, and that is unchanged.

     What changed on 2026-09-23 is that FMS reports a live passenger count, so
     an FMS car's occupancy IS measured from that day on, and the tile must say
     by whom. Each provider is walked along its OWN fixes: the two cars that
     carry both trackers (L44251, L45243) put the two devices a median 12.7 and
     25.6 km apart at the same minute (docs/COVERAGE.md), so a step from a
     CABMAN fix to an FMS fix is not a distance the car drove, and adding the
     two providers' passenger kilometres would count one ride twice. With one
     provider reporting, its figure is the day's; with two, each is returned
     under its own name and the combined figure is absent with that reason. */
  const occupancy = [];
  /* HOW FAR IT DROVE, BY THE SAME WALK (review, 2026-12-25). The distance was
     summed over all fixes in time order, so on a car with two trackers every
     change of tracker added the kilometres between the two boxes: twenty apart,
     two boxes standing still for an hour made hundreds of km, under a page that
     says "at least". Each tracker's own fixes are walked, and the day's distance
     is the longer of the two: still a floor, and never the two together. */
  let km = 0, movingKm = 0;
  for (const src of [...new Set(fixes.map((f) => f.source))]) {
    const list = fixes.filter((f) => f.source === src);
    let measured = 0, occupied = 0, reported = 0, own = 0, ownMoving = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i], prev = list[i - 1];
      if (occOf(f) !== null) reported++;
      if (!prev) continue;
      const gapMin = (new Date(f.captured_at) - new Date(prev.captured_at)) / 6e4;
      const step = dist(prev, f);
      if (gapMin > GAP_MIN || step >= 60) continue;         // 60km in one hop = bad fix
      own += step;
      if ((prev.speed || 0) > 0) ownMoving += step;
      if (occOf(prev) === null) continue;
      measured += step;
      if (occOf(prev)) occupied += step;
    }
    if (own > km) { km = own; movingKm = ownMoving; }
    if (!reported) continue;
    occupancy.push({ source: src, label: src === 'fms' ? 'FMS live seat count' : src === 'cabman' ? 'CABMAN DT' : src,
      occupied_km: Math.round(occupied * 10) / 10, measured_km: Math.round(measured * 10) / 10,
      reported_fixes: reported });
  }
  const one = occupancy.length === 1 ? occupancy[0] : null;
  const occupiedFixes = occupancy.reduce((a, o) => a + o.reported_fixes, 0);
  const [drv] = await q(
    // The id too. The map's KPI row printed this person's name and linked
    // nowhere, on the page most likely to raise a question about them.
    `SELECT driver_name, driver_ext_id, trips FROM vehicle_driver_day
     WHERE plate=$1 AND day=$2 ORDER BY trips DESC LIMIT 1`, [plate, day]);
  res.json({
    plate, day, fixes: fixes.length, segments,
    driver: drv?.driver_name || null, driver_id: drv?.driver_ext_id || null,
    driver_trips: drv?.trips ?? null,
    distance_km: Math.round(km * 10) / 10,
    /* The distance is a floor: straight lines between reports, and none at all
       across a gap. The page says so with the count of gaps. */
    gaps: Math.max(0, segments.length - 1), gap_min: GAP_MIN,
    top_speed: speeds.length ? Math.max(0, ...speeds.filter((v) => v <= MAX_PLAUSIBLE_KMH)) : null,
    speed_excluded: speeds.filter((v) => v > MAX_PLAUSIBLE_KMH).length, max_plausible_kmh: MAX_PLAUSIBLE_KMH,
    moving_km: Math.round(movingKm * 10) / 10,
    // null, not 0, when no fix on this day reported occupancy at all — and
    // null when two providers each measured it, for the reason stated below.
    occupied_km: one ? one.occupied_km : null,
    occupancy_measured_km: one ? one.measured_km : 0,
    occupancy_reported_fixes: occupiedFixes,
    occupancy_reported: occupiedFixes > 0,
    occupancy_source: one ? one.label : null,
    occupancy_by_source: occupancy,
    occupancy_note: occupancy.length > 1
      ? `${occupancy.map((o) => o.label).join(' and ')} each measured this car on this day. Their `
        + 'devices report different positions for it, so each figure is measured along its own '
        + 'fixes and the two are not added together — that would count one ride twice.'
      : null,
    first_fix: fixes[0]?.captured_at || null,
    last_fix: fixes[fixes.length - 1]?.captured_at || null,
  });
}));

/* ───────────────────────── safety ───────────────────────── */
/* The fleet chip did nothing here. /api/alerts/summary with &platform=uber and
   &fleet=egari came back byte-identical to unfiltered — 34,547 events — on a
   two-fleet operator, so the Safety page showed one fleet's heading over both
   fleets' events. alert.fleet_id is the same column /api/kpis already narrows
   its own alert count by, so filtering on it here is what makes the safety
   tile and the safety page agree.

   Platform is deliberately NOT applied: a harsh-braking event comes from the
   telematics box in the car, not from a booking channel, so there is no
   channel to narrow it to. The front end says so on the page (F14) rather than
   the endpoint pretending to have filtered. */
/* Each type marked for what it IS, so no page has to classify it again.
   ─────────────────────────────────────────────────────────────────────────
   This returned alert_type and a count, and every reader that needed to know
   whether a type was a driver braking hard or a tracker losing power carried
   its own copy of the word list — api/public/app.js has one, and the phone
   safety screen, which has none, sums the lot and prints 14,961 power-loss
   events under a headline about harsh driving. The word list belongs to
   api/alert_coverage_sql.js; this sends its answer with the row. */
app.get('/api/alerts/summary', wrap(async (req, res) => res.json(await q(
  `SELECT alert_type, count(*)::int n,
          bool_or(${DEVICE_FAULT_SQL('alert_type')}) AS device
   FROM alert
   WHERE ${DAYWIN('occurred_at')} AND ($3::text IS NULL OR fleet_id = $3)
   GROUP BY 1 ORDER BY 2 DESC`, [range(req)[0], range(req)[1], range(req)[3]]))));

/* Harsh driving is a person's behaviour, not a plate's — so name whoever held
   the car ON THE DAY OF THE EVENT.

   This used to join `vehicle_current_driver`, which is DISTINCT ON (plate)
   ORDER BY day DESC — today's holder. Every alert from every earlier day was
   therefore attributed to whoever has the car now, which on a fleet with
   handovers means coaching the wrong person from a year-old event.

   vehicle_driver_day has ONE ROW PER PLATFORM per plate per day, so it is
   collapsed with DISTINCT ON (plate, day) before the join. Joining it directly
   multiplied alert counts by the number of platforms a driver worked — the
   same fan-out that once showed 584 events twice under two spellings of one
   name. Unattributed events are counted and reported as such rather than being
   folded into somebody's total. */
app.get('/api/alerts/by-vehicle', wrap(async (req, res) => {
  const [from, to, , fleet] = range(req);
  const rows = await q(
    /* "Most often" was alphabetical.
       ─────────────────────────────────────────────────────────────────────
       top_driver was (array_agg(driver_name ORDER BY driver_name))[1] — the
       first name in the ALPHABET among everyone who held the car, presented in
       a column headed "Most often". On L45255 that named the driver with 322
       events over the one with 702, and somebody reading that column would
       coach the wrong person. Ranked by their own event count now, with the
       count returned so the claim can be checked. */
    `WITH ev AS (
       /* Counted here, one row per car, day and kind of event. Every event
          of the window used to be carried through the join, the sort and
          eight text comparisons: 5.4 s for this list and 7.3 s for the next
          one on a year at production's size (1.15 million events). */
       SELECT plate, alert_type,
              (occurred_at AT TIME ZONE 'Asia/Dubai')::date AS day, count(*) AS n
       FROM alert WHERE ${DAYWIN('occurred_at')} AND ($3::text IS NULL OR fleet_id = $3)
       GROUP BY 1, 2, 3
     ),
     /* person_key carried down, because the two CTEs below have to group on the
        PERSON and this one is where it is available. The sibling route
        /api/alerts/by-driver already selects it here; this one did not, which
        is the whole of the defect below. */
     custody AS (
       SELECT DISTINCT ON (plate, day) plate, day, driver_name, driver_ext_id, person_key
       FROM vehicle_driver_day
       WHERE day BETWEEN $1::date AND $2::date AND coalesce(btrim(driver_name), '') <> ''
         AND ($3::text IS NULL OR fleet_id = $3)
       ORDER BY plate, day, trips DESC NULLS LAST, driver_name
     ),
     joined AS (
       SELECT ev.plate, ev.alert_type, c.driver_name, c.driver_ext_id,
              coalesce(nullif(c.person_key, ''), c.driver_ext_id) AS person, sum(ev.n)::bigint AS n
       FROM ev LEFT JOIN custody c ON c.plate = ev.plate AND c.day = ev.day
       GROUP BY 1, 2, 3, 4, 5
     ),
     /* THE FIX THIS BLOCK ALREADY CLAIMS, ONE LEVEL DOWN.
        ──────────────────────────────────────────────────────────────────
        The comment above records that top_driver used to be the first name
        in the ALPHABET among everyone who held the car, "and somebody reading
        that column would coach the wrong person". It was ranked by event count
        instead — but the ranking groups by (plate, driver_name), and this
        fleet spells one man's name two or three ways across his platform
        accounts. So his events split across his own spellings and "top" picked
        the largest SLICE of him: the same wrong-person-coached failure, now
        arrived at by arithmetic instead of by alphabet.

        drivers had the matching half of it — count(DISTINCT driver_name)
        counts SPELLINGS under a column headed "Drivers that window", so a car
        held all month by two men who between them hold five accounts read 5.

        Grouped on the stored person key now, with the name kept being the
        spelling carrying the most of that person's events, so the column says
        who to coach and the count beside it counts the same people the column
        names. driver_accounts rides out beside it: the accounts reading is
        real and folding must not hide it. */
     spelt AS (
       SELECT DISTINCT ON (plate, person) plate, person, driver_name
       FROM (SELECT plate, person, driver_name, sum(n) AS n FROM joined
              WHERE driver_name IS NOT NULL GROUP BY 1, 2, 3) x
       ORDER BY plate, person, n DESC, driver_name
     ),
     per_driver AS (
       SELECT j.plate, j.person, max(s.driver_name) AS driver_name,
              max(j.driver_ext_id) AS driver_ext_id, sum(j.n)::int n
       FROM joined j JOIN spelt s ON s.plate = j.plate AND s.person IS NOT DISTINCT FROM j.person
       WHERE j.driver_name IS NOT NULL GROUP BY 1, 2
     ),
     top AS (
       SELECT DISTINCT ON (plate) plate, driver_name, driver_ext_id, n
       FROM per_driver ORDER BY plate, n DESC, driver_name
     )
     SELECT j.plate,
            sum(j.n)::int alerts,
            /* The box losing its own power is not driving: the two are counted
               apart here as they already were by driver, so a car with a failing
               tracker is not first on a list of hard driving (S7B, 2026-12-25). */
            ${drivingCount('j.alert_type', 'j.n')} AS driving_alerts,
            ${deviceCount('j.alert_type', 'j.n')} AS device_alerts,
            sum((j.alert_type ILIKE '%brake%')::int * j.n)::int harsh_brake,
            sum((j.alert_type ILIKE '%accel%')::int * j.n)::int harsh_accel,
            sum((j.alert_type ILIKE '%turn%')::int * j.n)::int sharp_turn,
            sum((j.alert_type ILIKE '%speed%')::int * j.n)::int overspeed,
            -- Everything the four buckets above do not catch, so the columns
            -- and the total can be reconciled instead of silently disagreeing.
            coalesce(sum(j.n) FILTER (WHERE j.alert_type NOT ILIKE '%brake%'
                               AND j.alert_type NOT ILIKE '%accel%'
                               AND j.alert_type NOT ILIKE '%turn%'
                               AND j.alert_type NOT ILIKE '%speed%'), 0)::int other,
            coalesce(sum(j.n) FILTER (WHERE j.driver_name IS NULL), 0)::int unattributed,
            count(DISTINCT j.person)::int drivers,
            count(DISTINCT j.driver_ext_id)::int driver_accounts,
            max(t.driver_name) AS top_driver,
            max(t.driver_ext_id) AS top_driver_id,
            max(t.n)::int AS top_driver_alerts
     FROM joined j LEFT JOIN top t ON t.plate = j.plate
     GROUP BY j.plate ORDER BY driving_alerts DESC, alerts DESC, j.plate LIMIT 100`, [from, to, fleet]);
  /* The page's "Vehicles involved" tile was the length of this list. The fleet
     runs about 130 vehicles against a cap of 100 — under the cap today, over it
     on any month where most of the fleet triggers something, and the tile would
     read exactly 100 with nothing to say it had been cut. */
  const [t] = await q(
    `SELECT count(DISTINCT plate)::int vehicles, count(*)::int alerts
     FROM alert WHERE ${DAYWIN('occurred_at')}
       AND ($3::text IS NULL OR fleet_id = $3)`, [from, to, fleet]);
  res.json({ rows, totals: t, shown: rows.length,
    truncated: (t?.vehicles ?? 0) > rows.length });
}));

/* The same events, attributed to people rather than to plates. The safety page
   named nobody at all: it fetched a driver column and rendered only the plate. */
app.get('/api/alerts/by-driver', wrap(async (req, res) => {
  /* This list is the FLEET's, ranked, and there is no per-person form of it.
     ─────────────────────────────────────────────────────────────────────────
     The phone driver screen fetched it with &id= and the handler read no id at
     all, so a page headed "Aamir Khan Amin — 0 bookings in this window" printed
     six other people's event counts as his: 1,186 / 620 / 585 / 532 / 523 /
     519, the top of this leaderboard, measured on production 2026-09-04. At
     days=365 one man's page showed 40,270 events where his own quality record
     is 3,548, and one of the rows on it belonged to a near-namesake — so a
     reader would have been coached about the wrong driver.

     The per-person answer already exists and the desktop already uses it:
     /api/driver/quality is id-scoped and returns alerts[] with alert_km,
     alerts_per_100km and its absence reason. Narrowing THIS route instead
     would give the Safety page and cohorts.js a second meaning for one URL.

     So the parameter is REFUSED rather than dropped. Silently ignoring it is
     what put a stranger's data on somebody's profile, and a caller that has
     asked a question this route cannot answer must be told so. */
  if (req.query.id) {
    return res.status(400).json({
      error: 'this list ranks the whole fleet and has no per-driver form, so it cannot filter '
        + 'by id — asking it to would return other people\'s events under one person\'s name',
      use: '/api/driver/quality?id=<driver>',
    });
  }
  const [from, to, , fleet] = range(req);
  /* Fleet-filtered with the list, so the numerator and the denominator name
     the same days — see api/alert_coverage_sql.js for why coverage is never
     computed per person. */
  const cov = await alertCoverage(q, from, to, { fleet });
  const rows = await q(
    `WITH ev AS (
       SELECT plate, alert_type, (occurred_at AT TIME ZONE 'Asia/Dubai')::date AS day, count(*) AS n
       FROM alert WHERE ${DAYWIN('occurred_at')} AND ($3::text IS NULL OR fleet_id = $3)
       GROUP BY 1, 2, 3
     ),
     custody AS (
       SELECT DISTINCT ON (plate, day) plate, day, driver_name, driver_ext_id, person_key
       FROM vehicle_driver_day
       WHERE day BETWEEN $1::date AND $2::date AND coalesce(btrim(driver_name), '') <> ''
         AND ($3::text IS NULL OR fleet_id = $3)
       ORDER BY plate, day, trips DESC NULLS LAST, driver_name
     ),
     /* ONE ROW PER PERSON, AND — THE POINT — ONE DENOMINATOR PER PERSON.
        ─────────────────────────────────────────────────────────────────────
        THE DEFECT, and it is the worst arithmetic in this sweep because it is
        a RATE. This CTE grouped on the raw custody NAME while the km CTE
        below groups on t.person_key, so a man spelled three ways got three
        rows in "people" and ONE row in "km" — and the join handed each of his
        three slices his WHOLE distance as its denominator.

        Measured on production over from=2026-06-01&to=2026-09-16, Aliyan
        Khalil (uber 5f16534e…, yango 7fc8da91…, bolt 6598721) came back as

          10,355 alerts over 11,793 km  →  87.8 per 100 km
             314 alerts over 11,793 km  →   2.66
             164 alerts over 11,793 km  →   1.39

        where the man is one person with 10,833 alerts over 11,793 km — 91.9.
        Three rows on a leaderboard whose entire purpose is deciding who to
        coach, two of them reading as an exemplary driver, and the real figure
        appearing nowhere. Splitting a person's events across their accounts
        moves them DOWN the list this page exists to build, which is the
        failure direction nobody checks.

        The tile above it reads "Drivers named — people custody could attribute
        an event to": 99 named rows for 90 people over that window, and the
        word on screen is people.

        Grouped on the stored person key now, which is the SAME key km
        already uses, so the numerator and the denominator finally describe one
        human. The name kept is the spelling carrying the most of that person's
        events (the spelt list), not the alphabetically first one.

        person is nullif'd rather than raw: a custody row whose person_key is
        empty must fall back to its own id and stay its own person, and must
        NOT join km on '' — which would pool every unnamed record onto one very
        busy driver, the exact failure api/custody_sql.js's coalesce exists to
        prevent. A null person simply finds no km row and the rate renders
        absent with its reason, which is the honest answer. */
     held AS (
       SELECT ev.plate, ev.alert_type, c.driver_name, c.driver_ext_id, c.person_key,
              coalesce(nullif(c.person_key, ''), c.driver_ext_id, '(unattributed)') AS person_group,
              sum(ev.n)::bigint AS n
       FROM ev LEFT JOIN custody c ON c.plate = ev.plate AND c.day = ev.day
       GROUP BY 1, 2, 3, 4, 5, 6
     ),
     spelt AS (
       SELECT DISTINCT ON (person_group) person_group, driver_name
       FROM (SELECT person_group, driver_name, sum(n) AS n FROM held
              WHERE driver_name IS NOT NULL GROUP BY 1, 2) x
       ORDER BY person_group, n DESC, driver_name
     ),
     people AS (
       SELECT c.person_group,
              coalesce(max(s.driver_name), '(unattributed)') AS driver_name,
              max(c.driver_ext_id) AS driver_ext_id,
              /* How many platform records that one person holds. Both readings
                 come back and both are named: folding a count that genuinely
                 means accounts would be this same defect facing the other way. */
              count(DISTINCT c.driver_ext_id)::int accounts,
              max(nullif(c.person_key, '')) AS person,
              sum(c.n)::int alerts,
              /* The two halves, named rather than inferred. The "other"
                 column below is the residual of four ILIKE buckets, and on
                 today's five-type feed it happens to equal the device faults
                 exactly — but that is a fact about today's vocabulary, not a
                 definition, and the rate must not rest on a coincidence.
                 These use the shared classifier in alert_coverage_sql.js. */
              ${drivingCount('c.alert_type', 'c.n')} driving_alerts,
              ${deviceCount('c.alert_type', 'c.n')} device_alerts,
              sum((c.alert_type ILIKE '%brake%')::int * c.n)::int harsh_brake,
              sum((c.alert_type ILIKE '%accel%')::int * c.n)::int harsh_accel,
              sum((c.alert_type ILIKE '%turn%')::int * c.n)::int sharp_turn,
              sum((c.alert_type ILIKE '%speed%')::int * c.n)::int overspeed,
              /* The residual. Six of sixty rows in production failed
                 alerts == brake + accel + turn + overspeed — Wunibie showed 703
                 of 1,201 events and "(unattributed)" 1,852 of 2,314 — because
                 anything the four ILIKE buckets miss was counted in the total
                 and in no column. by-vehicle has carried this since it was
                 written; this list did not, so the same events reconciled on
                 one tab and not on the other. */
              coalesce(sum(c.n) FILTER (WHERE c.alert_type NOT ILIKE '%brake%'
                                 AND c.alert_type NOT ILIKE '%accel%'
                                 AND c.alert_type NOT ILIKE '%turn%'
                                 AND c.alert_type NOT ILIKE '%speed%'), 0)::int other,
              count(DISTINCT c.plate)::int plates,
              /* Which cars, not just how many. A row saying somebody has 18
                 harsh-braking events across 4 plates is not something anybody
                 can look into until they know which 4 — and "plates: 4" is a
                 number you cannot click. Capped at three with the count kept
                 beside it, so a truncated list admits that it is one. */
              (array_agg(DISTINCT c.plate ORDER BY c.plate))[1:3] AS plate_list,
              bool_or(c.driver_name IS NOT NULL) AS named,
              coalesce(sum(c.n) FILTER (WHERE c.driver_name IS NULL), 0)::int nameless
       FROM held c LEFT JOIN spelt s ON s.person_group = c.person_group
       GROUP BY 1
     ),
     /* The hundred rows the page prints, and the three figures printed under
        them. Those figures used to be a second request to the database, and a
        second request here is not a cheap one: it replayed the whole alert scan
        and the whole windowed custody fold — the two most expensive things this
        endpoint does — to arrive at three numbers. They ride on the list now,
        the way the driver directory's population count already does.

        They count over every group rather than over the hundred, which is the
        whole point of them, so the window runs before the cap does. */
     shown AS (
       SELECT *,
              count(*) FILTER (WHERE named) OVER ()::int AS _drivers,
              sum(alerts) OVER ()::int AS _alerts,
              sum(nameless) OVER ()::int AS _unattributed
       /* Ordered on DRIVING events. Ordering on the total let a driver whose
          car has a failing tracker take one of the hundred places from a
          driver who actually brakes hard, on a page whose whole job is
          choosing who to coach. */
       FROM people ORDER BY driving_alerts DESC, alerts DESC, person_group LIMIT 100
     ),
     /* Distance driven by that PERSON over the window, so a rate can be computed
        over bookings rather than over bookings plus their telematics twins.

        Grouped on the folded name, not the raw one. Grouping on the raw string
        split one human across their platform spellings and gave the rate a
        denominator covering only one of their accounts — 240 km for somebody
        who drove 340. This is the same fold the driver directory uses. */
     km AS (
       /* person_key on both sides, not the fold. This grouped 175,000 trip rows
          through two nested regexp_replace calls, and the join below then
          computed the same fold again for every custody row it matched. Over a
          window covering the whole record the endpoint took 93 seconds, while
          /api/kpis scans the same trips in 0.67 — the difference was entirely
          the regex. sql/schema_v20.sql stores the identical expression on both
          trip and vehicle_driver_day, so this is the same answer as an index
          lookup rather than a computation.

          The join is load-bearing and cannot go: local_day, is_booking and
          has_distance are trip_norm's, and person_key is the base table's,
          because a view's star is frozen at creation — sql/schema_v18.sql says
          so at length. What could go is the work. Both restrictions below are
          on t, and neither changes a row of the answer.

          One is the window, which t did not have. Every predicate here was on
          n, so the planner had nothing to narrow t by and read all 215,000 trip
          rows for it whatever the window said — at a week that is the entire
          cost of this endpoint. t and n are the SAME ROW: the join key is
          trip's primary key, so a window true of one is true of the other, and
          saying it twice lets both sides use trip_local_day_idx.

          The other is the hundred people. This aggregated every driver in the
          fleet to decorate a list ordered by something distance has no part in,
          so seven of every eight sums it computed were for somebody the page
          was never going to name. */
       SELECT t.person_key AS person, sum(n.distance_km) AS km,
              /* The same distance again, over the days the ALERT feed covered.
                 booked_km stays whole-window because distance is a question
                 about the window; the RATE is a question about the days the
                 numerator could have come from, and mixing them is what made
                 the fleet rate read 41.5 per 100 km at thirty days and 94.1 at
                 the same thirty days once the feed's 73-day hole was filled.
                 And over the cars the feed watched, as the fleet's rate is.
                 See api/alert_coverage_sql.js. Bound as a parameter rather
                 than interpolated, because test/alerts_by_driver.test.mjs
                 evaluates this literal with new Function and only DAYWIN and
                 JOIN_TRIP are in scope there. */
              sum(n.distance_km) FILTER (WHERE n.local_day = ANY($4::date[])
                AND n.plate IN ${WATCHED_PLATES_SQL('$4')}) AS alert_km
       FROM trip_norm n ${JOIN_TRIP}
       WHERE t.person_key IN (SELECT person FROM shown WHERE person IS NOT NULL)
         AND ${DAYWIN('t.requested_at')}
         AND n.local_day BETWEEN $1::date AND $2::date AND n.is_booking AND n.has_distance
         AND n.driver_name IS NOT NULL AND btrim(n.driver_name) <> ''
       GROUP BY 1
     )
     SELECT s.driver_name, s.driver_ext_id, s.accounts, s.alerts,
            s.driving_alerts, s.device_alerts,
            s.harsh_brake, s.harsh_accel, s.sharp_turn, s.overspeed, s.other,
            s.plates, s.plate_list,
            round(km.km::numeric, 0) AS booked_km,
            round(km.alert_km::numeric, 0) AS alert_km,
            s._drivers, s._alerts, s._unattributed
     FROM shown s LEFT JOIN km ON km.person = s.person
     ORDER BY s.alerts DESC, s.person_group`, [from, to, fleet, cov.days]);
  /* Named drivers, counted over the whole window rather than over the returned
     rows, and counted the way the list groups: by custody name, excluding the
     "(unattributed)" bucket, which is not a person. */
  const totals = rows.length
    ? { drivers: rows[0]._drivers, alerts: rows[0]._alerts, unattributed: rows[0]._unattributed }
    : { drivers: 0, alerts: 0, unattributed: 0 };
  for (const r of rows) {
    delete r._drivers; delete r._alerts; delete r._unattributed;
    /* Computed here rather than in SQL, so that a window the feed never
       covered renders as "not measured" with a reason — the same words the
       other five call sites use — instead of the 0 that SQL's nullif would
       have produced, which reads as a perfect safety record for a fleet nobody
       was watching. */
    r.per_100km = alertRate(r.driving_alerts ?? r.alerts, r.alert_km, cov, 2,
      { device: r.device_alerts });
    r.per_100km_absent = alertRateReason(r.alert_km, cov,
      { alerts: r.driving_alerts ?? r.alerts, device: r.device_alerts });
  }
  res.json({ rows, totals, shown: rows.length,
    alert_coverage: cov,
    truncated: totals.drivers > rows.filter((r) => r.driver_name !== '(unattributed)').length });
}));

// Who was driving this plate, day by day (handovers included).
/* /api/vehicle/drivers and /api/driver/vehicles used to be declared here, and
   both predated the per-entity route modules. Being declared first, they won
   the Express match — so the whole product's two "who drove what" endpoints
   were the two oldest implementations of it:

     - /api/driver/vehicles took `driver_id` while its eleven siblings take
       `id`, so a link built the way every other link is built answered 400.
       It also took ONE raw id, so a person with an Uber account and a Bolt
       account saw one of their cars; and it ignored the window entirely, so it
       answered about all of history under a page filtered to a month.

     - /api/vehicle/drivers answered 200 for a plate that does not exist, while
       every other vehicle route 404s. A page that renders empty for a typo,
       instead of saying the vehicle is unknown, reads as "this car did
       nothing".

   They live in the route modules now, where withDriver/withVehicle already
   resolve the entity, apply the Dubai window and refuse an unknown id.
*/

/* ───────────────────────── finance ───────────────────────── */
/* ?fleet= was ignored here: the statement bound the platform ($3) and never
   read ledger_entry.fleet_id, so the Egari view showed Ecosine's park ledger
   summed in with its own under an "Egari" heading — and, once readers can be
   limited to one fleet (ULM-DESIGN §5), a one-fleet reader would have been
   handed the other fleet's money. Every row the Yango collector writes carries
   the fleet it was fetched for (src/sources/yango.js, fleet_id:
   config.yango.fleet), so the filter is exact. Unset fleet = both, unchanged. */
app.get('/api/finance/ledger', wrap(async (req, res) => {
  const [from, to, platform, fleet] = range(req);
  res.json(await q(
    `SELECT category, count(*)::int n, round(sum(amount)::numeric,2) amount, currency
     FROM ledger_entry WHERE ${DAYWIN('event_at')} AND ($3::text IS NULL OR platform=$3)
       AND ($4::text IS NULL OR fleet_id=$4)
     GROUP BY category, currency ORDER BY abs(sum(amount)) DESC LIMIT 60`,
    [from, to, platform, fleet]));
}));

/* One row per calendar day, with null — not zero — where nothing was recorded.
   areaChart positions points by array index, so days absent from the response
   were not gaps: the line was drawn straight from the last collected day to the
   next as if they were adjacent, compressing a 123-day hole into one segment.
   And a null amount coerced to 0, so 186 days on which no fare was ever
   collected were drawn as AED 0 of revenue. */
/* The day's money, not only the day's FARES.
   ──────────────────────────────────────────────────────────────────────────
   This returned `revenue` — sum(trip.price) — and the Finance page drew it
   under the title "Fares per day". Measured on production for 1–3 Sept 2026:
   the series totals AED 12,313 while the fleet actually accounted for
   AED 81,385 over the same three days. It is 15% of the money, and the shape
   of the missing 85% is not random: of 2,293 bookings, 2,073 are Uber's, and
   Uber's supplier trip export carries no fare column at all, so `price` is
   NULL on every one of them. Uber's money arrives instead as a weekly payout
   statement — AED 69,072 net for those days — at driver-week grain. The
   channels that do price per trip are the small ones: hotel 110 of 112
   bookings, Yango 7 of 7, Bolt 53 (which is every completed order; its other
   48 are cancellations).

   So a fares series on this fleet is a series about the hotel desk, drawn on
   the page whose subject is the whole business. The resolution already exists
   one table over: driver_day.money is the statement's net where a channel
   filed one and its fares where it did not (src/rollup.js), at Dubai-day
   grain, and driver_payout_day carries the statement half on its own.

   Both travel, and so does what qualifies them:
     - money_period_days is the COARSEST provider window behind the day's
       figure. 7 means most of it is a weekly statement divided across its
       days, which is an allocation and not a measurement, and a page that
       prints the money without it is stating a week's figure over a day.
     - money_source says which column it came from, per schema_v41.
   Neither is decoration: without them this series is a different lie from the
   one it replaces.

   The platform chip cannot narrow the money and does narrow the fares, so the
   response says which of the two the caller is looking at rather than letting
   a filtered fares line sit beside an unfiltered money line with nothing to
   mark the difference. driver_day holds the platforms worked that day as an
   array and its money column covers all of them at once — there is no
   per-channel share to take, exactly as /api/drivers/leaderboard records. */
app.get('/api/finance/daily', wrap(async (req, res) => {
  const [from, to, platform, fleet] = range(req);
  const p = [from, to, platform, fleet];
  /* THE OPEN STATEMENT PERIOD, resolved FIRST because two separate things read
     it — the window total below and the day rows further down.
     ──────────────────────────────────────────────────────────────────────
     Uber files weekly and src/rollup.js divides each statement across the days
     it covers. For a week still running that divides a partial amount over
     seven days, three of which have not happened — measured 2026-09-10, the
     closed week showed AED 25,768.69 a day and the open one AED 4,444.39, an
     83% cliff on a fleet whose bookings had not moved at all. See
     api/statement_fill_sql.js for the measurement and the backtest.

     Declared HERE and not beside the day queries: the window total is folded
     ~30 lines above them, so a const sitting with the day queries was in the
     temporal dead zone when applyFillToPlatforms() reached for it and every
     call to this endpoint answered 500. */
  const fillDaily = await resolveOpenFill({ q, from, to, platform, fleet });
  /* THE SAME RULE THE TILES ABOVE THIS CHART USE, day by day.
     ──────────────────────────────────────────────────────────────────────
     The first version of this summed driver_day.money and was quietly wrong on
     production: 1-3 Sept 2026 came to AED 56,917 while /api/kpis on the same
     window reported AED 81,385 accounted. driver_day exists per driver per day
     and is built from the TRIP table, so it holds the 138 people who drove;
     the statements pay 230. Ninety-two people's money — everybody paid for
     work our trip record does not carry — was simply not in the series, under
     a panel captioned as everything the fleet was paid, sitting directly below
     tiles saying otherwise.

     So the money is built the way api/income_sql.js builds it and every other
     money surface in this product reads it: per PLATFORM, choose ONE figure,
     because a payout is what is left of those same fares after the platform's
     commission and adding both counts the same rides nearly twice.

     The basis is chosen ONCE over the whole window and then applied to each
     day, deliberately. Choosing it per day would let a channel flip between
     fares and payout as its coverage wobbles, and the daily series would stop
     summing to the window total it is drawn beneath. This way the bars add up
     to the tile, which is the only property that makes them trustworthy. */
  const [fareRows, payRows, stmtRows] = await Promise.all([
    q(platformFares(F), p),
    q(platformPayouts(), p),
    q(platformStatements(), p),
  ]);
  const num = (v) => (v == null ? null : Number(v));
  const byPlat = new Map();
  const plat = (name) => {
    if (!byPlat.has(name)) {
      byPlat.set(name, { platform: name, bookings: 0, priced_bookings: 0,
        fares: null, payouts: null, payout_days: 0 });
    }
    return byPlat.get(name);
  };
  for (const f of fareRows) Object.assign(plat(f.platform), {
    bookings: f.bookings, priced_bookings: f.priced_bookings, fares: num(f.fares),
    ...uberFeeFields(f),
    chargeable_bookings: f.chargeable_bookings, uncharged_bookings: f.uncharged_bookings,
    booking_days: f.booking_days });
  for (const y of payRows) Object.assign(plat(y.platform), {
    payouts: num(y.payouts), payout_days: y.payout_days ?? 0, payout_drivers: y.drivers });
  for (const t of stmtRows) Object.assign(plat(t.platform), {
    statement_net: num(t.statement_net), statement_days: t.statement_days });
  const windowDays = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  /* The window total moves onto the same basis as the days it is drawn over.
     Without this the panel's own reconciliation note fires on every open week,
     accusing the bars of the correction they had just been given. */
  applyFillToPlatforms(byPlat, fillDaily.fill);
  /* Mutates each row with `basis` and `best`, which is what the loop below
     reads. Identical call to the one in /api/kpis. */
  const income = fleetIncome([...byPlat.values()], windowDays);
  const USES_FARES = new Set([...byPlat.values()]
    .filter((r) => r.basis === 'fares' || r.basis === 'partial_fares').map((r) => r.platform));
  const USES_PAYOUT = new Set([...byPlat.values()]
    .filter((r) => r.basis === 'payout' || r.basis === 'partial_payout').map((r) => r.platform));
  /* THE THIRD SET, and without it this series silently loses most of the fleet.
     ─────────────────────────────────────────────────────────────────────────
     api/income_sql.js now prefers a channel's STATEMENT NET over its payout,
     because the payout is Uber's netOutstanding — the amount wired to the bank
     — and not what the work earned. Uber therefore leaves USES_PAYOUT without
     joining USES_FARES, and the two loops below would have added nothing for
     it: AED 158,185.46 of AED 182,778.38 over 2026-09-01..09-07, 86% of the
     money, missing from the bars under a tile still showing the whole of it.
     The comment above this block says the bars adding up to the tile "is the
     only property that makes them trustworthy", and this is the set that keeps
     that true. */
  const USES_STATEMENT = new Set([...byPlat.values()]
    .filter((r) => r.basis === 'statement' || r.basis === 'partial_statement')
    .map((r) => r.platform));

  const [cal, dayFare, dayFee, dayPay, dayStmt, led] = await Promise.all([
    q(`SELECT to_char(d, 'YYYY-MM-DD') AS d
       FROM generate_series($1::date, $2::date, interval '1 day') AS d`, [from, to]),
    /* to_char, not the raw DATE. node-postgres hands a DATE back as a JS Date
       and String(thatDate).slice(0, 10) is "Sat Aug 01" — which then matches no
       calendar key and silently contributes nothing, so this endpoint returned
       every bar at zero the first time it was written. It is at least the
       fourth place in this codebase the same slice has been wrong, and the
       calendar below is keyed on the same to_char so the two cannot drift. */
    q(`SELECT to_char(local_day, 'YYYY-MM-DD') AS d, platform,
              count(*)::int bookings,
              count(*) FILTER (WHERE has_fare)::int priced_trips,
              round(sum(price) FILTER (WHERE has_fare)::numeric, 2) fares
       FROM trip_norm WHERE ${W()} AND is_booking GROUP BY 1, 2`, p),
    /* Uber's own fee per day, from the roll-up the window total reads it from
       (api/income_sql.js uberFeesFromRollup, FIX-STATUS UNS). */
    q(uberFeesFromRollup({ expr: "to_char(day, 'YYYY-MM-DD')", as: 'd' }), p),
    /* period_days is the provider's own report window for the row. 7 means the
       day's share is a week's statement divided across its days — an
       allocation, not a measurement of that day — and the page has to say so
       or it states a week's figure over a day. */
    q(`SELECT to_char(day, 'YYYY-MM-DD') AS d, platform,
              round(sum(earnings)::numeric, 2) payouts,
              max(period_days)::int period_days,
              bool_or(period_days IS NULL) AS unknown_period
       FROM driver_payout_day
       WHERE day BETWEEN $1::date AND $2::date
         AND ($3::text IS NULL OR platform = $3)
         AND ($4::text IS NULL OR fleet_id = $4)
       GROUP BY 1, 2`, p),
    /* The statement half, per day, from the same table platformStatements()
       sums over the window — so the bars and the tile are the same rows
       grouped two ways rather than two answers. source <> 'ledger' for the
       reason that file gives: the operator's workbook is reference data and
       folding it in would have the reconciliation checking itself. */
    q(`SELECT to_char(day, 'YYYY-MM-DD') AS d, platform,
              round(sum(net)::numeric, 2) statement_net,
              max(period_days)::int period_days,
              bool_or(period_days IS NULL) AS unknown_period
       FROM driver_statement_day
       WHERE source <> 'ledger' AND day BETWEEN $1::date AND $2::date
         AND ($3::text IS NULL OR platform = $3)
         AND ($4::text IS NULL OR fleet_id = $4)
       GROUP BY 1, 2`, p),
    q(`SELECT to_char((event_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS d,
              round(sum(amount)::numeric, 2) amount, count(*)::int entries
       FROM ledger_entry
       WHERE ${DAYWIN('event_at')}
         AND ($3::text IS NULL OR platform = $3)
         AND ($4::text IS NULL OR fleet_id = $4)
       GROUP BY 1`, p),
  ]);

  /* No coercion at all, deliberately. All four queries above return their day
     through to_char as 'YYYY-MM-DD', so the keys already match the calendar's;
     a JS fallback here would be a second, silent way to derive a day key, and
     test/server_day_keys.test.mjs exists to forbid exactly that — both the
     String(aDate).slice(0, 10) that produced "Sat Aug 01" and the toISOString
     cut that shifts a Dubai day back across midnight. If a query is ever
     changed to return a raw DATE, its rows will fail to match and the guard
     test will say so, which is the failure mode worth having. */
  const key = (v) => v;
  const day = new Map(cal.map((c) => [c.d, { d: c.d,
    amount: null, entries: null,
    revenue: null, priced_trips: 0, bookings: 0,
    money: null, fares_part: null, payout_part: null, statement_part: null,
    money_period_days: 1, money_source: null, payout: null,
    nothing_recorded: true }]));
  const add = (o, k, v) => { if (v != null) o[k] = (o[k] == null ? 0 : o[k]) + Number(v); };

  for (const r of led) {
    const o = day.get(key(r.d)); if (!o) continue;
    o.amount = num(r.amount); o.entries = r.entries; o.nothing_recorded = false;
  }
  for (const r of dayFare) {
    const o = day.get(key(r.d)); if (!o) continue;
    o.bookings += r.bookings; o.priced_trips += r.priced_trips;
    add(o, 'revenue', r.fares);
    o.nothing_recorded = false;
    /* Only the channels this window counts on fares contribute to the money —
       and on the same basis the window total counts them: Uber's fares less
       Uber's own fee (api/income_sql.js faresMoney, FIX-STATUS UNS), so the
       bars still add up to the tile. `revenue` above stays the gross. */
    if (USES_FARES.has(r.platform)) {
      const v = faresMoney({ platform: r.platform, fares: r.fares,
        ...uberFeeFields(dayFee.find((x) => x.d === r.d && x.platform === r.platform)) });
      add(o, 'fares_part', v); add(o, 'money', v);
    }
  }
  let unknownGrain = false;
  for (const r of dayPay) {
    const o = day.get(key(r.d)); if (!o) continue;
    add(o, 'payout', r.payouts);
    o.nothing_recorded = false;
    if (!USES_PAYOUT.has(r.platform)) continue;
    add(o, 'payout_part', r.payouts); add(o, 'money', r.payouts);
    /* NULL the moment any contributing row cannot say what period it covers —
       an unknown grain is not a fine one. */
    if (r.unknown_period) { o.money_period_days = null; unknownGrain = true; }
    else if (o.money_period_days != null) {
      o.money_period_days = Math.max(o.money_period_days, r.period_days || 1);
    }
  }
  for (const r of dayStmt) {
    const o = day.get(key(r.d)); if (!o) continue;
    /* Inside an open period the smear is replaced by that day's OWN fares at
       the fleet's measured commission. Outside one — every closed week — the
       statement stands untouched: it is Uber's own filed number and it
       reconciles against the bank wire, so nothing derived may displace it. */
    const sub = USES_STATEMENT.has(r.platform)
      ? fillDaily.fill.byDay.get(`${r.platform}\u0000${r.d}`) : null;
    /* A day the open period covers but nobody has driven yet — the 11th, 12th
       and 13th, when the week runs to the 13th and today is the 10th. It has
       no money and it must not CLAIM to have none either: the statement row
       exists, so clearing nothing_recorded here would draw a solid bar at zero
       on a day that has not happened. Left untouched it stays a hole. */
    if (sub && sub.now == null) continue;
    o.nothing_recorded = false;
    if (!USES_STATEMENT.has(r.platform)) continue;
    const net = sub ? sub.now : r.statement_net;
    if (sub) { o.money_derived = true; o.statement_gross = (o.statement_gross || 0) + sub.gross; }
    add(o, 'statement_part', net); add(o, 'money', net);
    /* Same grain rule as the payout loop above, and it matters more here:
       statements are filed weekly and spread evenly across their days, so a
       day's share is an allocation on every row Uber writes. */
    if (r.unknown_period) { o.money_period_days = null; unknownGrain = true; }
    else if (o.money_period_days != null) {
      o.money_period_days = Math.max(o.money_period_days, r.period_days || 1);
    }
  }
  const rows = [...day.values()].map((o) => {
    /* Three halves now, so "mixed" is any two of them and the single-source
       name has to be picked from whichever one is present. It used to call the
       PAYOUT part 'statement', which was the old basis wearing the new basis's
       name; there is a real statement part to name now. */
    const parts = [o.statement_part != null && 'statement',
      o.payout_part != null && 'payout', o.fares_part != null && 'fares'].filter(Boolean);
    return { ...o,
      money: o.money == null ? null : +o.money.toFixed(2),
      revenue: o.revenue == null ? null : +o.revenue.toFixed(2),
      payout: o.payout == null ? null : +o.payout.toFixed(2),
      fares_part: o.fares_part == null ? null : +o.fares_part.toFixed(2),
      payout_part: o.payout_part == null ? null : +o.payout_part.toFixed(2),
      statement_part: o.statement_part == null ? null : +o.statement_part.toFixed(2),
      /* A DERIVED day is a one-day measurement, not a seven-day allocation, so
         it must not keep the coarse grain that made it one. Leaving
         money_period_days at 7 here would have the caption say "up to 7 days
         of this is a statement divided across its days" over a figure built
         from that single day's own trips — the grain claim contradicting the
         basis claim, on the same row. */
      money_period_days: o.money == null ? null : (o.money_derived ? 1 : o.money_period_days),
      money_derived: !!o.money_derived,
      statement_gross: o.statement_gross == null ? null : +o.statement_gross.toFixed(2),
      money_source: o.money == null ? null : parts.length > 1 ? 'mixed' : parts[0] };
  });
  const sum = (k) => {
    if (!rows.some((r) => r[k] != null)) return null;
    return +rows.reduce((a, r) => a + (r[k] == null ? 0 : Number(r[k])), 0).toFixed(2);
  };
  res.json({ rows,
    totals: { money: sum('money'), fares: sum('revenue'), payout: sum('payout'),
      money_fares_part: sum('fares_part'), money_payout_part: sum('payout_part'),
      money_statement_part: sum('statement_part'),
      /* Of that statement part, how much is the open period's derived money
         rather than a filed statement. The caption subtracts it so the
         sentence "X is what Uber reported earning on its own statements" is
         about statements only. */
      money_derived_part: fillDaily.fill.total || null,
      bookings: rows.reduce((a, r) => a + (r.bookings || 0), 0),
      priced_trips: rows.reduce((a, r) => a + (r.priced_trips || 0), 0),
      /* The window figure this series must add up to, from the identical call
         /api/kpis makes. A caller can check the two rather than trust them. */
      accounted: income.accounted,
      /* Uber's own fee inside money_fares_part (FIX-STATUS UNS review), so
         the caption can say Uber's fares there are not gross. */
      accounted_fares_uber_fee: income.accounted_fares_uber_fee ?? null },
    /* Which channel each half came from, so the caption can name them. */
    money_basis: [...byPlat.values()].map((r) => ({ platform: r.platform, basis: r.basis,
      best: r.best })),
    unknown_grain: unknownGrain,
    /* WHICH DAYS ARE NOT THE STATEMENT'S, AND WHY — one sentence per channel,
       built in api/statement_fill_sql.js so both shells and both endpoints
       word the same fact identically. Empty on every window that does not
       reach into an open statement period, which is most of them. */
    open_statement: fillDaily.notes,
    /* The platform chip narrows both halves here, because both are built from
       per-platform rows. Kept as fields so a page cannot assume either way. */
    money_narrowed_by_platform: platform != null,
    fares_narrowed_by_platform: platform != null,
    platform, fleet });
}));

/* What each STATEMENT actually said, so a bank line can be matched to it.
   ──────────────────────────────────────────────────────────────────────────
   Every money surface in this product reads driver_payout_day, whose rows are
   a report window spread evenly across its days. sql/schema_v23.sql is explicit
   about the limit of that: even spreading "is the right estimate for a WINDOW
   total ... and it is exact whenever the window contains whole periods." A
   calendar month does not contain whole periods. Uber's weeks run Monday to
   Sunday and are wired the following Monday, so August's five bank credits pay
   for work from 27 July to 30 August, and no month-shaped query can be checked
   against them.

   Measured while reconciling the August 2026 statements against ENBD (Ecosine)
   and ADCB (Egari): asked for calendar August the day-spread total is AED
   428,084 against AED 440,445 actually received — the dashboard 2.8% LOW.
   Asked for 27 Jul – 30 Aug it is AED 465,924 against the same AED 440,445 —
   now 5.8% HIGH. Same data, opposite conclusions, because the window was cut
   through the middle of a statement at both ends. A reconciliation that flips
   sign on the choice of window is not a reconciliation.

   So this returns the periods THEMSELVES, undivided. period_earnings is the
   provider's own figure for the whole window and is repeated on each of that
   window's day rows, so it is taken once per (driver, period) and then summed —
   summing the column directly would multiply every statement by its own length.

   Nothing here estimates or apportions. A caller with a bank statement can put
   one line against one row and see the difference, which is the only form of
   this question that has an answer. */
app.get('/api/reconcile/periods', wrap(async (req, res) => {
  const [from, to, platform, fleet] = range(req);
  const rows = await q(
    `WITH per_driver AS (
       /* One row per driver per statement. max() rather than DISTINCT: two
          rows for the same driver and period that disagree about the amount
          are a collection fault, and taking the larger keeps the discrepancy
          visible in the total instead of silently doubling it. */
       SELECT platform, fleet_id, driver_ext_id, period_start, period_end,
              max(period_days) AS period_days,
              max(period_earnings) AS period_earnings,
              max(cash_earnings * period_days) AS cash_earnings,
              /* The provider's OWN count of what it paid for, and the distance
                 it paid over. driver_payout_day divides both by the period's
                 length; multiplying back recovers what the statement said.

                 These are the decisive test for whether a settlement route is
                 inside the provider's money at all. Uber's trip export marks
                 2,540 of August's 12,445 bookings as settled offline and carries
                 no fare column, so nothing in the product could say whether Uber was
                 paying for them. Its own trip count can: if the statement
                 counts every booking, the offline ones are inside the payout;
                 if it counts only the rest, they are not, and that is money
                 settled in the car that no statement will ever reimburse. */
              max(trips * period_days) AS trips,
              max(distance_km * period_days) AS distance_km
         FROM driver_payout_day
        WHERE period_end >= $1::date AND period_start <= $2::date
          AND ($3::text IS NULL OR platform = $3)
          AND ($4::text IS NULL OR fleet_id = $4)
        GROUP BY 1, 2, 3, 4, 5
     )
     SELECT platform, fleet_id,
            to_char(period_start, 'YYYY-MM-DD') AS period_start,
            to_char(period_end, 'YYYY-MM-DD') AS period_end,
            max(period_days)::int AS period_days,
            count(*)::int AS drivers,
            round(sum(period_earnings)::numeric, 2) AS net,
            round(sum(cash_earnings)::numeric, 2) AS cash,
            round(sum(trips)::numeric, 0)::int AS trips,
            round(sum(distance_km)::numeric, 0) AS distance_km,
            /* Whether the window the caller asked for contains this statement
               whole. A period cut by the window edge contributes a part of
               itself to any day-spread total, which is exactly the error this
               route exists to make visible rather than absorb. */
            bool_and(period_start >= $1::date AND period_end <= $2::date) AS whole
       FROM per_driver
      GROUP BY 1, 2, 3, 4
      ORDER BY period_start, platform, fleet_id`, [from, to, platform, fleet]);
  /* WHAT THE PRODUCT'S OWN FIGURE IS MADE OF, by grain.
     ──────────────────────────────────────────────────────────────────────
     Everything else on this route reads driver_performance — the raw window
     log. This reads driver_payout_day, the RESOLVED table every money surface
     actually sums, and splits it by the span of the report each day's money
     came from.

     It exists because the fix for the two-grain overstatement cannot be
     designed without it. The daily rows alone reconcile to the August bank
     statements at +0.06% (440,726.21 against 440,445.31) and the product
     reports 465,924 for the same weeks, so something coarser is contributing
     roughly 25,000 — but WHICH coarser spans, and how much each, was never
     measured. Uber sends six of them (1, 2, 3, 4, 7 and 31 days) and an
     estimate that assumes the intermediate grains contribute nothing is an
     assumption, not a measurement. A change to the resolution rule that is not
     preceded by this is a change whose result nobody can predict.

     Read-only, and deliberately on this route rather than a new one: the
     question "what is this total made of" belongs beside "what did each
     statement say". */
  const currentByGrain = await q(
    /* PEOPLE, not platform accounts — and this file's own coverage query at
       /api/reconcile already folds with personKeyStored, so this one statement
       was the odd one out. Raw, a single 7-day payout grain reported 243
       "Drivers" over from=2026-06-01&to=2026-09-16, against a 108-day fleet
       headcount of 151 people: a breakdown of one week claiming 60% more
       people than the whole quarter had, on the page finance reconciles a bank
       statement against. Both readings come back and both are named. */
    `SELECT period_days,
            count(*)::int AS driver_days,
            ${peopleCountStored('person_key', 'driver_ext_id')}::int AS drivers,
            count(DISTINCT driver_ext_id)::int AS driver_accounts,
            round(sum(earnings)::numeric, 2) AS earnings
       FROM driver_payout_day
      WHERE day BETWEEN $1::date AND $2::date
        AND ($3::text IS NULL OR platform = $3)
        AND ($4::text IS NULL OR fleet_id = $4)
      GROUP BY 1 ORDER BY 1`, [from, to, platform, fleet]);
  const n = (v) => (v == null ? 0 : Number(v));
  /* GRAINS DO NOT ADD, and the first version of this route added them.
     ────────────────────────────────────────────────────────────────────────
     Uber's supplier GraphQL surface reports the same money twice: a per-DAY
     breakdown and a per-WEEK statement covering the same drivers and the same
     days. driver_payout_day resolves that per driver-day by taking the
     shortest period, so no day is counted twice there — but a route that
     groups by period and sums every row puts both grains in one total.
     Measured against the August 2026 bank statements, that total came to AED
     832,911 over a window whose bank credits were AED 440,445.

     So the rows are split by grain and only ONE grain is totalled: the finest
     one present, which is the one driver_payout_day itself prefers and — on
     the August statements — the one that reconciles. The other grain is
     returned beside it, never added to it, because a caller looking at a
     discrepancy needs to see both figures rather than a number that is
     neither. */
  const byGrain = new Map();
  for (const r of rows) {
    const k = r.period_days;
    if (!byGrain.has(k)) byGrain.set(k, []);
    byGrain.get(k).push(r);
  }
  const grains = [...byGrain.keys()].sort((a, b) => a - b);
  const finest = grains[0] ?? null;
  const inGrain = finest == null ? [] : byGrain.get(finest);
  const whole = inGrain.filter((r) => r.whole);
  res.json({ rows,
    /* What each grain says on its own, so the two can be compared rather than
       silently combined. */
    grains: grains.map((g) => ({ period_days: g, periods: byGrain.get(g).length,
      net: +byGrain.get(g).reduce((a, r) => a + n(r.net), 0).toFixed(2) })),
    /* And what the RESOLVED table — the one every money page sums — actually
       took from each span. The two lists answer different questions: `grains`
       is what the provider filed, this is what the product counted. */
    current_by_grain: currentByGrain.map((r) => ({ period_days: r.period_days,
      driver_days: r.driver_days, drivers: r.drivers,
      driver_accounts: r.driver_accounts, earnings: n(r.earnings) })),
    current_total: +currentByGrain.reduce((a, r) => a + n(r.earnings), 0).toFixed(2),
    finest_grain: finest,
    totals: {
      /* Over the finest grain ONLY. Summing every row would add the daily
         breakdown to the weekly statement of the same days. */
      net: +inGrain.reduce((a, r) => a + n(r.net), 0).toFixed(2),
      periods: inGrain.length,
      /* The total a bank statement can actually be checked against: the
         statements at this grain that fall entirely inside the window. */
      net_whole_periods: +whole.reduce((a, r) => a + n(r.net), 0).toFixed(2),
      whole_periods: whole.length,
      cut_periods: inGrain.length - whole.length,
      all_grains_net: +rows.reduce((a, r) => a + n(r.net), 0).toFixed(2),
    },
    window: { from, to }, platform, fleet,
    note: 'period_earnings is the provider\u2019s own figure for the whole window, taken once '
      + 'per driver and period rather than summed across the days it was spread over. This '
      + 'provider reports the same money at more than one grain, so the totals cover the FINEST '
      + 'grain only \u2014 all_grains_net adds every row and is not a figure any bank statement '
      + 'will match. Rows with whole=false are cut by the window edge.' });
}));

/* ───────────────────────── unauthorized trips ───────────────────────── */
// Seat-sensor occupancy that no booking explains. See docs/unauthorized-trips.md.
/* The fleet chip narrows these; the platform chip does not, and cannot.
   ──────────────────────────────────────────────────────────────────────────
   An occupancy segment is a seat sensor and a GPS trace. It belongs to a car,
   and a car belongs to a fleet — occupancy_segment.fleet_id, which none of
   these queries read, so #unauthorized answered identically for both
   businesses. It does NOT belong to a booking channel: the whole point of the
   verdict is that no channel explains it. Filtering by platform here would
   return an empty page and call it a clean one, so the predicate is left out
   deliberately and the front end says why. */
const SEG_FLEET = "AND ($3::text IS NULL OR fleet_id = $3)";
/* TWO SEAT-SENSOR PROVIDERS, THREE SOURCES, AND ONE RIDE COUNTED ONCE.
   ─────────────────────────────────────────────────────────────────────────
   Since the operator's rulings of 2026-09-23 a segment comes from CABMAN DT,
   FMS's live seat count or an FMS journey (occupancy_segment.source,
   sql/schema_v85.sql). From that day one real ride on an FMS car is normally
   two segments — the live count saw it and FMS filed it — and on the two cars
   with both trackers it can be three. Every figure below that is a TOTAL is
   counted through occCountsOnce() (api/occupancy_sql.js): a ride once, by the
   segment that represents it, with that segment's distance. `by_source` beside
   it counts every segment per provider, and `dedupe_rule` says in words how
   the two relate — a reader who adds the providers up and gets more than the
   combined figure has to be able to find out why on the same response. */
const SEG_ONCE = `(SELECT o.*, ${occCountsOnce('o')} AS once FROM occupancy_segment o
   WHERE ${DAYWIN('o.started_at')} AND ($3::text IS NULL OR o.fleet_id = $3)) s`;
/* Per provider, over the same window and fleet: every segment it produced. */
const SEG_BY_SOURCE_SQL = `SELECT source, count(*)::int segments,
       count(*) FILTER (WHERE verdict='unauthorized')::int unauthorized,
       round(sum(distance_km) FILTER (WHERE verdict='unauthorized')::numeric,0) unauth_km,
       count(*) FILTER (WHERE verdict='authorized')::int authorized,
       count(*) FILTER (WHERE low_confidence)::int needs_a_human,
       count(DISTINCT (started_at AT TIME ZONE 'Asia/Dubai')::date)::int days_with_data,
       min((started_at AT TIME ZONE 'Asia/Dubai')::date)::text first_day,
       max((started_at AT TIME ZONE 'Asia/Dubai')::date)::text last_day,
       count(DISTINCT plate)::int plates
  FROM occupancy_segment WHERE ${DAYWIN('started_at')} ${SEG_FLEET} GROUP BY source`;
app.get('/api/unauthorized/summary', wrap(async (req, res) => {
  const [from, to, , fleet] = range(req);
  const rows = await q(
    `SELECT verdict, count(*) FILTER (WHERE once)::int n,
            round(sum(distance_km) FILTER (WHERE once)::numeric,0) km,
            round(sum(duration_min) FILTER (WHERE once)::numeric,0) minutes,
            count(*)::int segments
     FROM ${SEG_ONCE}
     GROUP BY verdict ORDER BY n DESC`, [from, to, fleet]);
  const bySrc = await q(SEG_BY_SOURCE_SQL, [from, to, fleet]);
  /* Built FROM the same rows as the donut, not from a second query with its
     own hand-written verdict list. That list named four of the seven verdicts
     schema_v8 documents, so `unverifiable` and `stationary` were counted
     nowhere: the KPI tiles summed to 36 while the donut beneath them showed 52,
     and the eight missing rows were precisely the ones the reconciler flagged
     as needing a human. A strip that cannot drift from the chart under it
     cannot disagree with it. */
  const [extra] = await q(
    `SELECT round(sum(distance_km) FILTER (WHERE verdict='unauthorized' AND once)::numeric,0) unauth_km,
            sum(distance_km) FILTER (WHERE verdict='unauthorized' AND once) unauth_km_exact,
            count(*) FILTER (WHERE verdict='unauthorized' AND low_confidence AND once)::int low_confidence,
            count(*) FILTER (WHERE low_confidence AND once)::int needs_a_human,
            /* How much of the window this answer actually covers.
               ─────────────────────────────────────────────────────────────
               When CABMAN was the only seat sensor, this was about three days
               of evidence under a thirty-day window, and the page reported
               "0 unexplained trips" over the thirty on the strength of it. The
               number was never wrong — it was right about three days and
               presented as an answer about thirty.

               Three sources now reach back three different distances: CABMAN
               DT's pad is a live poll with no history (Egari's from 2026-10-06), FMS's
               live seat count exists from 2026-09-23, and FMS journeys reach
               back about two years but only over windows the reconciler has
               judged. So the days are counted overall AND per provider
               (coverage.by_source), and a day any provider watched counts as
               a day with evidence. */
            count(DISTINCT (started_at AT TIME ZONE 'Asia/Dubai')::date)::int days_with_data
     FROM ${SEG_ONCE}`, [from, to, fleet]);
  /* WHY A JOURNEY COULD NOT BE JUDGED, as the matcher recorded it, each ride
     once. The page printed one sentence for all of them, "a revenue channel was
     unreadable at the time", over 115 journeys whose recorded reason was that
     they run past the end of the tracker data. The numbers inside a sentence
     are folded so the same reason is one row; the page turns it into words
     (api/public/unauthorized_words.js reasonOf). */
  const notJudged = await q(
    `SELECT coalesce(regexp_replace(verdict_reason, '[0-9]+', 'N', 'g'), '') AS reason,
            count(*) FILTER (WHERE once)::int n
     FROM ${SEG_ONCE} WHERE verdict = 'unverifiable' GROUP BY 1 ORDER BY n DESC`, [from, to, fleet]);
  const daysInWindow = Math.max(1, Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1);
  const byVerdict = Object.fromEntries(rows.map((r) => [r.verdict, r.n]));
  const srcCtx = { from, to, fleet };
  /* THE WINDOW'S UNEXPLAINED DISTANCE, PRICED.
     ───────────────────────────────────────────────────────────────────────
     `unauth_km` has been on this response since the page was built and a
     kilometre count is not what anybody escalates on. The same window's own
     revenue-per-km turns it into the figure an operator can take to a
     conversation — and the rate travels with it, because a money total whose
     rate is not stated is exactly the kind of figure this product spent a
     month removing from its money pages.

     Revenue forgone, not a cash cost: the fuel and wear behind those
     kilometres is a different, smaller number nothing here measures. Named for
     what it is on every surface that prints it. */
  const [rk] = await q(`${RATE_SQL} WHERE ${DAYWIN('requested_at')}
     AND ($3::text IS NULL OR fleet_id = $3)`, [from, to, fleet]);
  const rate = rk?.aed_per_km == null ? null : Number(rk.aed_per_km);
  res.json({
    byVerdict: rows,
    value: {
      /* On the measured kilometres, not on the whole number the tile prints:
         rounded first, this page read AED 69,503.61 where the full list read
         AED 69,502.26 for the same journeys at the same rate. */
      forgone_aed: forgone(extra?.unauth_km_exact, rate),
      aed_per_km: rate,
      km: extra?.unauth_km_exact == null ? null : Math.round(Number(extra.unauth_km_exact) * 10) / 10,
      basis: rate == null ? NO_RATE() : rateBasis(rate, rk),
    },
    not_judged: notJudged,
    /* Stated beside the verdicts rather than left to be inferred from a chart:
       a reader who does not know the evidence covers three days will read every
       figure here as a month's worth. */
    coverage: {
      days_with_data: extra?.days_with_data || 0,
      days_in_window: daysInWindow,
      complete: (extra?.days_with_data || 0) >= daysInWindow,
      by_source: occCoverageBySource(bySrc, srcCtx),
    },
    totals: {
      // Every verdict the schema defines, whether or not it occurred, so a
      // category dropping to zero is visible rather than absent. Each one
      // counts a ride once — see SEG_ONCE above.
      unauthorized: byVerdict.unauthorized || 0,
      authorized: byVerdict.authorized || 0,
      unverifiable: byVerdict.unverifiable || 0,
      pending: byVerdict.pending || 0,
      partial: byVerdict.partial || 0,
      sensor_suspect: byVerdict.sensor_suspect || 0,
      stationary: byVerdict.stationary || 0,
      segments: rows.reduce((a, r) => a + r.n, 0),
      unauth_km: extra?.unauth_km ?? null,
      low_confidence: extra?.low_confidence ?? 0,
      needs_a_human: extra?.needs_a_human ?? 0,
    },
    /* Each provider's own figures, every segment it produced. A provider with
       nothing in this window carries NULL figures and the true reason, never
       a zero: CABMAN over Egari is not a clean fleet, it is no account. */
    by_source: occBySource(bySrc, srcCtx,
      ['unauthorized', 'unauth_km', 'authorized', 'needs_a_human', 'days_with_data']),
    dedupe_rule: OCC_DEDUPE_RULE,
  });
}));

/* The fleet filter, which this endpoint alone was missing.
   ─────────────────────────────────────────────────────────────────────────
   Its three siblings — summary, daily and by-vehicle — all bind SEG_FLEET, so
   an Egari-filtered occupancy page showed every tile at zero and a note saying
   no sensor data covers this fleet, above a table of twenty-six flagged
   segments on ECOSINE plates, each labelled Ecosine in its own Fleet column.
   The page named one fleet and accused another's cars.

   CABMAN DT was configured for Ecosine only until 2026-10-06, when Egari's own
   DT login (five Teslas) was added; before that Egari's seat evidence came from
   FMS alone — its live seat count and its journeys. An Egari-filtered list holds
   Egari's own FMS segments, each row naming its provider in `source` and
   `source_label`, and never somebody else's vehicles. */
app.get('/api/unauthorized/list', wrap(async (req, res) => {
  const [from, to, , fleet] = range(req);
  const verdict = req.query.verdict || 'unauthorized';
  const rows = await q(
    /* schema_v8 added verdict_reason, nearest_platform, nearest_trip_id,
       nearest_gap_min, channels_checked and boundary_gap_min for one purpose:
       to make a verdict falsifiable. Its own header says nearest_gap_min is
       "the field that makes a clock skew self-evident — thirteen accusations
       each showing a nearest booking exactly 240 minutes away is one bug, not
       thirteen dishonest drivers". None of it was being selected, and the UI
       printed a hardcoded English sentence keyed on the verdict instead — with
       no entry for `unverifiable` or `pending`, so eight of fifty-two segments
       opened a blank "Why this verdict". */
    `SELECT o.plate, o.fleet_id, o.started_at, o.ended_at, o.duration_min, o.distance_km,
            o.top_speed, o.fixes, o.max_gap_min, o.ignition_ratio, o.verdict,
            o.matched_platform, o.matched_trip_id, o.low_confidence, o.unavailable_sources,
            o.verdict_reason, o.nearest_platform, o.nearest_trip_id, o.nearest_gap_min,
            o.channels_checked, o.boundary_gap_min,
            o.start_lat, o.start_lng, o.end_lat, o.end_lng,
            /* Which provider this segment came from, in code and in words, and
               the passenger count where the provider reported one. Every row
               of every source is listed — ruling 4 of 2026-09-23 — so a ride
               FMS saw twice appears twice here, each with its own source and
               its own timestamps; only the TOTALS count it once. */
            o.source, ${occSourceLabel('o.source')} AS source_label, o.passengers,
            ${occCountsOnce('o')} AS counts_once,
            /* WHERE it happened, in words. The row already carried both ends
               as decimal pairs and rendered neither, so the most serious claim
               this product makes — a car moved with a passenger and nothing
               paying for it — arrived with no geography at all. An operator
               cannot tell a reposition to the airport from a car taken home to
               Sharjah without it. See api/place_sql.js. */
            ${placeEnds('o')},
            -- The driver who held the car that day, not whoever has it now —
            -- as name-and-id pairs, because a comma-joined string of names is
            -- a dead end by construction and a handover day names two people
            -- who must both be openable.
            /* FOLDED ON THE PERSON, NOT ON THE SPELLING.
               ─────────────────────────────────────────────────────────────
               These were jsonb_agg(DISTINCT (name, id)) and
               string_agg(DISTINCT driver_name) — DISTINCT over the raw pair,
               with no person fold — while /api/unauthorized/attributed and
               /api/driver/unauthorized both fold on person_key. The product
               then said two different things about the same journey depending
               on which page was open.

               Measured and recorded in api/unauthorized_sql.js's own header:
               on 12 of production's 120 unauthorized segments this returned 2+
               names that are ONE human — "Fahad Ali Amjad Ali" AND "FAHAD ALI
               AMJAD ALI"; three spellings for one man on L44305 — and these
               rows feed #unauthorized and both phone shells, which are the
               surfaces an operator opens first. One man listed twice as two
               suspects for one journey, while #segments and the driver tab
               showed him once.

               custodyRefs/custodyNames are the same expressions the vehicle
               page and the segment page already use, so the response shape (a
               bare array of {name,id}, and a comma-joined string) is unchanged
               and the three shells that read it need no edit. */
            ${custodyRefs('o.plate', "(o.started_at AT TIME ZONE 'Asia/Dubai')::date")} AS driver_refs,
            ${custodyNames('o.plate', "(o.started_at AT TIME ZONE 'Asia/Dubai')::date")} AS drivers
     FROM occupancy_segment o WHERE ${DAYWIN('o.started_at')} AND ($3='all' OR o.verdict=$3)
       AND ($4::text IS NULL OR o.fleet_id = $4)
     ORDER BY o.started_at DESC LIMIT 300`, [from, to, verdict, fleet]);
  /* AND WHAT THE DISTANCE WAS WORTH. One rate for the whole window, measured
     over the same window and fleet the segments come from, then multiplied per
     row — not a per-row lookup, because every row is being valued at the same
     published figure and a reader has to be able to check the arithmetic.

     It rides on EVERY row rather than in a wrapper: this route answers with a
     bare array today and three shells read it that way, so the rate and its
     basis travel with the figure they explain instead of breaking the shape.
     A row that names an amount and not the rate behind it is exactly the kind
     of unfootnoted money figure this product spent a month removing. */
  const [rk] = await q(`${RATE_SQL} WHERE ${DAYWIN('requested_at')}
     AND ($3::text IS NULL OR fleet_id = $3)`, [from, to, fleet]);
  const rate = rk?.aed_per_km == null ? null : Number(rk.aed_per_km);
  res.json(rows.map((r) => ({ ...r,
    forgone_aed: forgone(r.distance_km, rate),
    aed_per_km: rate,
    rate_basis: rate == null ? NO_RATE() : rateBasis(rate, rk) })));
}));

// Names the drivers who actually held the car on the days the flags occurred —
// "L44305 had two unexplained trips" is a fact about a person, not a plate.
app.get('/api/unauthorized/by-vehicle', wrap(async (req, res) => {
  const [from, to, , fleet] = range(req);
  const rows = await q(
    /* A ride once per car (occCountsOnce), with each provider's own count of
       unexplained segments beside it, so a bar reading 3 can be seen to rest
       on, say, 3 FMS journeys and 2 FMS live segments of the same rides. */
    `WITH seg AS (
       SELECT plate,
              count(*) FILTER (WHERE verdict='unauthorized' AND once)::int unauthorized,
              count(*) FILTER (WHERE verdict='authorized' AND once)::int authorized,
              count(*) FILTER (WHERE verdict='sensor_suspect' AND once)::int sensor_suspect,
              round(sum(distance_km) FILTER (WHERE verdict='unauthorized' AND once)::numeric,1) unauth_km,
              jsonb_build_object(
                'cabman', count(*) FILTER (WHERE verdict='unauthorized' AND source='cabman'),
                'fms_live', count(*) FILTER (WHERE verdict='unauthorized' AND source='fms_live'),
                'fms_trip', count(*) FILTER (WHERE verdict='unauthorized' AND source='fms_trip'))
                AS unauthorized_by_source
       FROM ${SEG_ONCE}
       GROUP BY plate HAVING count(*) FILTER (WHERE verdict='unauthorized' AND once) > 0),
     /* ONE ACCUSED NAME PER PERSON, not one per platform account.
        ─────────────────────────────────────────────────────────────────────
        THE DEFECT. string_agg(DISTINCT v.driver_name) is a fold on the
        SPELLING, and this fleet spells one man three ways across his Uber,
        Bolt, Yango and hotel records. Measured on production over
        from=2026-06-01&to=2026-09-16: 20 flagged plates carrying 30 raw name
        mentions against 27 once the spellings alone were folded, and the
        register folds more than spelling does. Verbatim from the bar labels
        this feeds:

          L12615  "Fahad Ali Amjad Ali, FAHAD ALI AMJAD ALI"
          L63027  "Muhammad Ahmad Ghulam Qadir, MUHAMMAD AHMAD GHULAM QADIR,
                   Muhammad Ahmad khan"
          L44305  three spellings of Syed Arshad Shah

        The panel this draws says "a flag against a car nobody can name is not
        something anyone can act on". A car named THREE TIMES OVER against one
        unexplained journey is worse than one nobody can name: it reads as
        three suspects, and two of them are innocent of even existing.
        /api/unauthorized/list next door in this file was fixed to fold on
        PERSON_OF; this is the same accusation surface and it was missed.

        It also dropped the empty-name guard. sql/schema_v19.sql writes a
        custody row when EITHER an id or a name is present, and a channel that
        files a blank name gives driver_name = '' rather than NULL — so
        IS NOT NULL let it through and the label rendered a leading comma.
        NAMED() is api/custody_sql.js's guard, exported rather than copied.

        DISTINCT ON the person, ordered the way custodyRefs orders it, so the
        spelling that survives is the one the primary custody row carries. The
        pairs ride out beside the string for the same reason every other
        custody surface returns both: a comma-joined string is a dead end and
        an accused person has to be openable. */
     who_person AS (
       SELECT DISTINCT ON (o.plate, ${personKeyStored('v')})
              o.plate, v.driver_name AS nm, v.driver_ext_id AS id
       FROM occupancy_segment o
       JOIN vehicle_driver_day v
         ON v.plate = o.plate
        AND v.day = (o.started_at AT TIME ZONE 'Asia/Dubai')::date
       WHERE ${DAYWIN('o.started_at')} AND o.verdict='unauthorized'
         AND ${NAMED('v')}
       ORDER BY o.plate, ${personKeyStored('v')}, v.is_primary DESC, v.trips DESC),
     who AS (
       SELECT plate,
              string_agg(nm, ', ' ORDER BY nm) AS drivers,
              jsonb_agg(jsonb_build_object('name', nm, 'id', id) ORDER BY nm) AS driver_refs,
              count(*)::int AS driver_n
       FROM who_person GROUP BY plate)
     SELECT seg.*, who.drivers, who.driver_refs, who.driver_n
     FROM seg LEFT JOIN who USING (plate)
     ORDER BY seg.unauthorized DESC LIMIT 100`, [from, to, fleet]);
  /* How many vehicles are flagged in total. The page's "Vehicles involved" tile
     already prefers a measured figure; this is where it comes from, and without
     it the tile falls back to counting the hundred rows it received. */
  const [t] = await q(
    `SELECT count(DISTINCT plate) FILTER (WHERE once)::int vehicles,
            count(*) FILTER (WHERE once)::int segments
     FROM ${SEG_ONCE} WHERE verdict='unauthorized'`, [from, to, fleet]);
  const bySrc = await q(SEG_BY_SOURCE_SQL, [from, to, fleet]);
  res.json({ rows, total: t?.vehicles ?? rows.length, segments: t?.segments ?? null,
    shown: rows.length, truncated: (t?.vehicles ?? 0) > rows.length,
    by_source: occBySource(bySrc, { from, to, fleet }, ['unauthorized', 'unauth_km']),
    dedupe_rule: OCC_DEDUPE_RULE });
}));

// daily trend of unauthorized vs authorized occupancy
app.get('/api/unauthorized/daily', wrap(async (req, res) => {
  const [from, to, , fleet] = range(req);
  res.json(await q(
    /* Dubai-local, like every other daily grouping in this product. Bucketing
       by UTC day put segments between midnight and 04:00 on the previous day,
       while the drill that opened from a bar filtered by Dubai day — so a bar
       could open onto an empty list. */
    /* Every verdict, and every day.
       ─────────────────────────────────────────────────────────────────────
       Two things were wrong here and they compounded into a page that read as
       "we looked and there is nothing".

       The named buckets did not sum to the row's own total. `partial` — a
       segment whose telemetry has a hole, so it cannot be judged — was counted
       in none of them, and it is the LARGEST bucket: 68 of 136 over thirty
       days. A row saying 65 segments, 10 authorized, 9 needing a human left 46
       unaccounted for and unmentioned.

       And only days that HAVE a segment came back. Over a thirty-day window
       this returned three rows, because the reconciler has only produced
       segments for three days — which the chart then drew as the fleet's whole
       month. A day with no seat-occupancy data and a day where the sensor saw
       nobody are different facts, and the calendar is filled so the first can
       be drawn as a void rather than as zero. */
    `WITH cal AS (
       SELECT generate_series(
         greatest($1::date, $2::date - 400), $2::date, interval '1 day')::date AS d
     ),
     /* A ride once per day (occCountsOnce — a ride is counted on the day of
        the segment that represents it, so the bars sum to the window's own
        total), and each provider's own unexplained count beside it. */
     agg AS (
       SELECT (started_at AT TIME ZONE 'Asia/Dubai')::date AS d,
              count(*) FILTER (WHERE verdict='unauthorized' AND once)::int unauthorized,
              count(*) FILTER (WHERE verdict='authorized' AND once)::int authorized,
              count(*) FILTER (WHERE verdict IN ('unverifiable','pending') AND once)::int needs_a_human,
              count(*) FILTER (WHERE verdict='partial' AND once)::int partial,
              count(*) FILTER (WHERE verdict='stationary' AND once)::int stationary,
              count(*) FILTER (WHERE once)::int segments,
              jsonb_build_object(
                'cabman', count(*) FILTER (WHERE verdict='unauthorized' AND source='cabman'),
                'fms_live', count(*) FILTER (WHERE verdict='unauthorized' AND source='fms_live'),
                'fms_trip', count(*) FILTER (WHERE verdict='unauthorized' AND source='fms_trip'))
                AS unauthorized_by_source
       FROM ${SEG_ONCE} GROUP BY 1
     )
     SELECT to_char(cal.d, 'YYYY-MM-DD') AS d,
            coalesce(agg.unauthorized, 0) unauthorized,
            coalesce(agg.authorized, 0) authorized,
            coalesce(agg.needs_a_human, 0) needs_a_human,
            coalesce(agg.partial, 0) partial,
            coalesce(agg.stationary, 0) stationary,
            coalesce(agg.segments, 0) segments,
            -- NULL, not zeros, on a day with no segment from any provider.
            agg.unauthorized_by_source,
            -- No segment at all is not "nobody sat in a car": it is a day the
            -- reconciler had nothing to judge, and must not be drawn as zero.
            (agg.d IS NULL) AS uncollected
     FROM cal LEFT JOIN agg ON agg.d = cal.d
     ORDER BY cal.d`, [from, to, fleet]));
}));

// sensor health per vehicle — dead/stuck pads make leakage numbers unreliable
/* Sensor health, ordered by how far a pad is from behaving plausibly.
   It used to sort ascending by occupied_fixes and the page showed the first
   twenty — so the list was the QUIETEST pads, and a stuck-on pad, which is the
   failure mode that manufactures false accusations, sorted to the very bottom
   and was cut off. The panel's own caption said "a dead or stuck pad makes the
   numbers above unreliable" while being structurally incapable of showing a
   stuck one.

   The suspect-segment count was also computed over all time, ignoring the
   page's window, and was 0 or NULL for every plate — so the client-side
   "suspect" verdict keyed on it could never fire. */
/* The cap that read as a fleet count.
   ─────────────────────────────────────────────────────────────────────────
   This returned a bare array of exactly 100 rows at every window of a week or
   more — measured 2026-09-02: days=1 → 32, days=3 → 96, days=7 → 100,
   days=30 → 100, days=365 → 100 — against a directory holding 227 vehicles.
   The ORDER BY sorts by distance from a plausible occupancy band, so the 100
   that survive are the most anomalous pads and the tail is invisible. The page
   then printed, in its own caption, "100 trackers reported at all in this
   window" — the LIMIT reported as a fleet count. It only bites once a reader
   widens the window past the default two days, which is exactly when they are
   looking for the tail. The rows are still capped; what changes is that the
   response says so. */
/* PER PROVIDER, because "dead" means a different thing on each.
   ─────────────────────────────────────────────────────────────────────────
   CABMAN DT's pad reports occupied/empty on every fix, so a dead pad is one
   that never says occupied: at least SENSOR_FIX_FLOOR fixes and none occupied
   (api/public/app.js has always drawn it that way; the rule is unchanged and
   now also travels on the row as `state`).

   FMS's Seat Count never reads 0 on a journey — 234,824 of 234,824 carry 1
   to 6, measured 2026-09-23 — so "never occupied" cannot be the test for FMS
   journeys: it would never fire. What a dead FMS seat count looks like is
   ABSENCE while the car demonstrably carried people:
     fms_trip  FMS tracked the car (live fixes in the window) and it carried
               bookings, but FMS filed no journey with a seat count at all.
     fms_live  FMS reported a live seat count on the car and it carried
               bookings, but the count never once reached 1.
   Bookings are the evidence a passenger was aboard; without any, silence
   proves nothing and the row says so rather than calling it dead.

   The CABMAN suspect-segment count is CABMAN's own segments only: a stuck
   FMS journey says nothing about a CABMAN pad on the same car. */
const SENSOR_FIX_FLOOR = 20;
const ALWAYS = 'always reads a passenger';
const cabmanState = (r, pct) => (r.sensor_suspect_segments > 0 ? 'suspect'
  : isStuck(r.occupied_fixes, r.total_fixes - r.unreported_fixes, pct) ? ALWAYS
  : r.occupied_fixes > 0 ? 'ok'
    : r.total_fixes >= SENSOR_FIX_FLOOR ? 'never triggers' : 'too few fixes to judge');
const CABMAN_REASON = {
  suspect: (r) => `${r.sensor_suspect_segments} CABMAN DT interval(s) on this car read as physically `
    + 'implausible — a pad stuck on — and were excluded from every verdict.',
  [ALWAYS]: (r) => stuckReason(r.occupied_fixes, r.total_fixes - r.unreported_fixes, 'The CABMAN pad'),
  ok: (r) => `The CABMAN DT pad reported an occupied seat on ${r.occupied_fixes} of ${r.total_fixes} fixes.`,
  'never triggers': (r) => `The CABMAN DT pad reported on ${r.total_fixes} fixes and never once said `
    + 'the seat was occupied — a dead pad produces no interval to judge.',
  'too few fixes to judge': (r) => `Only ${r.total_fixes} CABMAN DT fix(es) in this window — under `
    + `${SENSOR_FIX_FLOOR} nothing can be concluded about the pad.`,
};
app.get('/api/sensor-health', wrap(async (req, res) => {
  const [from, to, , fleet] = range(req);
  const pct = (await loadRules(q)).stuck_pct;
  const rows = await q(
    `SELECT t.plate,
            -- A window over the grouped query counts the GROUPS, so the true
            -- total costs no second pass over telemetry_snapshot.
            count(*) OVER ()::int AS _total,
            count(*) FILTER (WHERE t.seat_occupied)::int occupied_fixes,
            count(*) FILTER (WHERE t.seat_occupied IS NULL)::int unreported_fixes,
            count(*)::int total_fixes,
            round(100.0 * count(*) FILTER (WHERE t.seat_occupied)
                  / nullif(count(*) FILTER (WHERE t.seat_occupied IS NOT NULL), 0), 1) occupied_pct,
            coalesce(max(o.suspect), 0)::int sensor_suspect_segments,
            -- Below this many observations a pad is not being judged at all: a
            -- verdict on two fixes is an accusation about hardware from noise.
            (count(*) FILTER (WHERE t.seat_occupied IS NOT NULL) >= 20) AS judgeable
     FROM telemetry_snapshot t
     LEFT JOIN (SELECT plate, count(*) FILTER (WHERE verdict='sensor_suspect') suspect
                FROM occupancy_segment
                WHERE source = 'cabman' AND ${DAYWIN('started_at')} ${SEG_FLEET}
                GROUP BY plate) o ON o.plate = t.plate
     WHERE t.source='cabman' AND ${DAYWIN('t.captured_at')}
       AND ($3::text IS NULL OR t.fleet_id = $3)
     GROUP BY t.plate
     -- Distance from a plausible occupancy band, so BOTH tails surface: a pad
     -- that never triggers and a pad that never releases are equally broken.
     ORDER BY abs(coalesce(count(*) FILTER (WHERE t.seat_occupied)::float
                           / nullif(count(*) FILTER (WHERE t.seat_occupied IS NOT NULL), 0), 0.35) - 0.35) DESC,
              total_fixes DESC
     LIMIT 100`, [from, to, fleet]);
  const total = rows.length ? rows[0]._total : 0;

  /* The two FMS rules, one row per plate per FMS source. Every figure the
     rule reads rides on the row, so the state can be checked rather than
     trusted. Bounded by the window on all three tables. */
  const fms = await q(
    `WITH live AS (
       SELECT t.plate, max(t.fleet_id) AS fleet_id,
              count(*)::int live_fixes,
              count(*) FILTER (WHERE t.seat_count IS NOT NULL)::int counted_fixes,
              count(*) FILTER (WHERE t.seat_count >= 1)::int occupied_fixes
         FROM telemetry_snapshot t
        WHERE t.source = 'fms' AND ${DAYWIN('t.captured_at')}
          AND ($3::text IS NULL OR t.fleet_id = $3)
        GROUP BY t.plate),
     bk AS (
       SELECT plate, count(*)::int bookings FROM trip_norm
        WHERE is_booking AND local_day BETWEEN $1::date AND $2::date AND plate IS NOT NULL
        GROUP BY plate),
     jr AS (
       SELECT plate, count(*)::int journeys FROM trip
        WHERE platform = 'fms' AND seat_count IS NOT NULL AND ${DAYWIN('requested_at')}
        GROUP BY plate)
     SELECT live.plate, live.fleet_id, live.live_fixes, live.counted_fixes, live.occupied_fixes,
            coalesce(bk.bookings, 0) bookings, coalesce(jr.journeys, 0) journeys
       FROM live LEFT JOIN bk USING (plate) LEFT JOIN jr USING (plate)
      ORDER BY live.plate`, [from, to, fleet]);
  const fmsTrip = fms.map((r) => {
    const state = r.journeys > 0 ? 'ok' : r.bookings > 0 ? 'no journey seat count' : 'no bookings to judge against';
    return { plate: r.plate, source: 'fms_trip', source_label: OCC_SOURCE_LABEL.fms_trip,
      live_fixes: r.live_fixes, bookings: r.bookings, journeys: r.journeys,
      /* Judgeable only against bookings — the evidence a passenger was aboard. */
      judgeable: state !== 'no bookings to judge against',
      state, dead: state === 'no journey seat count',
      reason: state === 'ok'
        ? `FMS filed ${r.journeys} journey(s) with a seat count on this car in this window.`
        : state === 'no journey seat count'
          ? `FMS tracked this car (${r.live_fixes} live fixes) and it carried ${r.bookings} booking(s), `
            + 'but FMS filed no journey with a seat count for it in this window.'
          : `FMS tracked this car (${r.live_fixes} live fixes) but no booking was collected for it in `
            + 'this window, so the absence of a journey seat count proves nothing either way.' };
  });
  const fmsLive = fms.filter((r) => r.counted_fixes > 0).map((r) => {
    const state = isStuck(r.occupied_fixes, r.counted_fixes, pct) ? ALWAYS
      : r.occupied_fixes > 0 ? 'ok' : r.bookings > 0 ? 'never reports a passenger'
      : 'no bookings to judge against';
    return { plate: r.plate, source: 'fms_live', source_label: OCC_SOURCE_LABEL.fms_live,
      counted_fixes: r.counted_fixes, occupied_fixes: r.occupied_fixes, bookings: r.bookings,
      judgeable: state !== 'no bookings to judge against',
      state, dead: state === 'never reports a passenger',
      reason: state === ALWAYS ? stuckReason(r.occupied_fixes, r.counted_fixes, 'The FMS seat count')
        : state === 'ok'
        ? `FMS’s live seat count read 1 or more on ${r.occupied_fixes} of ${r.counted_fixes} fixes.`
        : state === 'never reports a passenger'
          ? `FMS reported a live seat count on ${r.counted_fixes} fixes and the car carried `
            + `${r.bookings} booking(s), but the count never once reached 1.`
          : `FMS reported a live seat count on ${r.counted_fixes} fixes, never 1 or more, and no `
            + 'booking was collected for this car in this window, so that proves nothing either way.' };
  });
  /* Dead first within each FMS source, as the CABMAN list puts its furthest
     from plausible first. */
  const doubt = (r) => (r.state === ALWAYS ? 2 : r.dead ? 1 : 0);
  const deadFirst = (a, b) => doubt(b) - doubt(a) || a.plate.localeCompare(b.plate);
  fmsLive.sort(deadFirst); fmsTrip.sort(deadFirst);
  const cab = rows.map(({ _total, ...r }) => {
    const state = cabmanState(r, pct);
    return { ...r, source: 'cabman', source_label: OCC_SOURCE_LABEL.cabman,
      state, dead: state === 'never triggers', reason: CABMAN_REASON[state](r) };
  });
  /* The unauthorized journeys that rest on a sensor in doubt: a ride once, by
     the record that stands for it, and only where that record came from the
     sensor that is stuck. They stay in every total; the page says how many. */
  const stuck = [...cab, ...fmsLive].filter((r) => r.state === ALWAYS);
  const doubted = stuck.length ? await q(
    `SELECT plate, source, count(*) FILTER (WHERE once)::int n FROM ${SEG_ONCE}
      WHERE verdict = 'unauthorized' AND plate = ANY($4::text[]) GROUP BY 1, 2`, [from, to, fleet, stuck.map((r) => r.plate)]) : [];
  for (const r of stuck) {
    r.unauthorized = doubted.filter((x) => x.plate === r.plate && SENSOR_OF[x.source] === SENSOR_OF[r.source]).reduce((a, x) => a + x.n, 0);
  }
  const FMS_CAP = 100;
  const all = [...cab, ...fmsLive.slice(0, FMS_CAP), ...fmsTrip.slice(0, FMS_CAP)];
  const grand = total + fmsLive.length + fmsTrip.length;
  const per = (list, tot, shown, rule) => ({ total: tot, shown, truncated: tot > shown,
    dead: list.filter((r) => r.dead).length, rule });
  res.json({
    rows: all,
    total: grand, shown: all.length, truncated: grand > all.length,
    in_doubt: { cars: new Set(stuck.map((r) => r.plate)).size, journeys: stuck.reduce((a, r) => a + r.unauthorized, 0), rule: stuckRule(pct), pct },
    by_source: {
      cabman: { label: OCC_SOURCE_LABEL.cabman, ...per(cab, total, cab.length,
        `dead when at least ${SENSOR_FIX_FLOOR} fixes and none of them occupied`) },
      fms_live: { label: OCC_SOURCE_LABEL.fms_live, ...per(fmsLive, fmsLive.length,
        Math.min(FMS_CAP, fmsLive.length),
        'dead when FMS reported a live seat count and the car carried bookings, but the count never reached 1') },
      fms_trip: { label: OCC_SOURCE_LABEL.fms_trip, ...per(fmsTrip, fmsTrip.length,
        Math.min(FMS_CAP, fmsTrip.length),
        'dead when FMS tracked the car and it carried bookings, but FMS filed no journey with a seat count') },
    },
  });
}));

/* ───────────────────────── ops / meta ───────────────────────── */
/* Coverage and history depth per channel, per fleet.
   ─────────────────────────────────────────────────────────────────────────
   Two faults, and they compounded. The count was `count(*)` over raw `trip`,
   which counts FMS telematics rows as bookings — the table showed
   uber/ecosine 166,579 beside fms/ecosine 24,132 and fms/egari 17,677, and
   41,809 of those FMS rows are twins of trips already counted under uber. And
   the count was ALL-TIME with no window at all, so the donut beside it read
   "uber · 11,092" for the selected month while this table read 166,579 in the
   same Share column.

   Both are now stated rather than conflated: `bookings` excludes the twins,
   `rows_seen` keeps the raw count so the telematics volume is still visible,
   and an optional from/to gives the windowed figure the donut is drawn from.

   And every configured channel appears, whether or not it has ever delivered
   a row. Bolt has no trip anywhere in this database — Ecosine is refused with
   COMPANIES_NOT_ALLOWED and Egari's token expired — so it had no row in a
   table whose whole job is to inventory the sources, on the page an operator
   would go to in order to find out. */
app.get('/api/platforms', wrap(async (req, res) => {
  const [from, to] = winDays(req);
  const windowed = !!(req.query.from || req.query.to || req.query.days || req.query.day);
  const [rows, health] = await Promise.all([
    q(`SELECT platform, fleet_id,
              count(*) FILTER (WHERE platform <> 'fms')::int bookings,
              count(*)::int rows_seen,
              count(*) FILTER (WHERE platform <> 'fms'
                AND (requested_at AT TIME ZONE 'Asia/Dubai')::date
                    BETWEEN $1::date AND $2::date)::int window_bookings,
              min(requested_at) earliest, max(requested_at) latest
       FROM trip GROUP BY platform, fleet_id ORDER BY bookings DESC, rows_seen DESC`, [from, to]),
    q(channelHealthSql()),
  ]);
  const byHealth = channelHealth(health);
  const seen = new Set(rows.map((r) => r.platform));
  /* A configured channel with nothing behind it, carrying the collector's own
     words. fleet_id is null because there is no row to take one from — the
     absence is fleet-wide by construction. */
  const missing = BOOKING_CHANNELS.filter((c) => !seen.has(c)).map((platform) => ({
    platform, fleet_id: null, bookings: 0, rows_seen: 0, window_bookings: 0,
    earliest: null, latest: null,
  }));
  /* Still a bare array. The page reads it as one, and the two facts a row
     needs beside its counts — which window the windowed column covers, and
     whether a window was asked for at all — ride on the row rather than
     forcing every caller through a wrapper. `windowed` false means no range
     was supplied, so window_bookings is the open window and identical to the
     all-time figure; a page that drew it as "this month" would be wrong. */
  res.json([...rows, ...missing].map((r) => ({
    ...r,
    window_from: from, window_to: to, windowed,
    /* THIS FLEET'S RUN, not the channel's most recent one. Read by fleet the
       Egari Bolt row stops carrying "FI roster ecosine: BOLT_CLIENT_ID is not
       entitled to company_id 142868" — a fault on the other fleet, printed
       against a fleet whose own roster reads 142897 without complaint. The
       `missing` rows below carry no fleet by construction and get the roll-up;
       see healthFor. */
    ...healthFor(byHealth, r.platform, r.fleet_id),
  })));
}));

/* The latest run per source and mode — including which of its windows failed.
   A run that wrote rows while most of its windows failed reported status='ok'
   for months while the Uber trip history had a 299-day hole in it. `status`
   now distinguishes them, and `failed_windows` names the dates, which is what
   makes a hole fixable rather than merely visible. */
/* Per FLEET as well as per source and mode.
   ─────────────────────────────────────────────────────────────────────────
   Ecosine and Egari are separate businesses with separate credentials on the
   same providers, and every collector writes its own run row for each. Keyed
   on (source, mode) alone, one fleet's row won and the other vanished — so a
   fleet whose session had expired, or whose surface had never run at all,
   read as whatever the other fleet did. That is the exact shape of the bug
   this page exists to expose, and it was hiding it: uber_fleet never ran for
   Egari for the collector's whole life and #sources showed uber_fleet ok. */
/* A source with no schedule needs to say so on the row.
   ─────────────────────────────────────────────────────────────────────────
   Every reading of this table — the amber on this page, the "stalest source
   last finished N h ago" line, STALL_HOURS in api/auth_routes.js — assumes a
   source has a cadence to fall behind. The operator ledger has none: nothing
   in src/index.js schedules it, and a workbook arrives when the operator
   exports one. Read on production 2026-09-02 it was 218 hours old beside
   incrementals fourteen minutes old, and the page printed "healthy" at it,
   which is the wrong word for both halves — it is neither healthy nor
   unhealthy, it is unscheduled. `cadence` carries that declaration and
   `silence` the sentence to print in place of a verdict nobody can earn. */
const CADENCE_BY_SOURCE = { ledger: LEDGER_CADENCE };
const SILENCE_BY_SOURCE = { ledger: ledgerSilence };
app.get('/api/status', wrap(async (_, res) => res.json((await q(
  `SELECT DISTINCT ON (source, mode, fleet_id) source, mode, fleet_id, status, rows_written,
          window_start, window_end, finished_at, error, chunks_total, chunks_failed, detail,
          /* When this collector last STORED something, beside when it last ran.
             A run that is refused finishes too, so the age of the last run said
             "0 hours" about CABMAN for the two weeks it had not answered (the
             UI audit of 2026-12-24). */
          max(finished_at) FILTER (WHERE rows_written > 0)
            OVER (PARTITION BY source, mode, fleet_id) AS last_wrote_at
   FROM collection_run ORDER BY source, mode, fleet_id, finished_at DESC`)).map((r) => {
  const detail = typeof r.detail === 'string' ? JSON.parse(r.detail) : r.detail;
  const cadence = CADENCE_BY_SOURCE[r.source] || null;
  const say = SILENCE_BY_SOURCE[r.source];
  return {
    ...r,
    detail: undefined,
    cadence,
    silence: say ? say(r) : null,
    /* `kind` names the surface that served (or failed) the window, where the
       source collects more than one: Bolt's trips now come from the portal
       AND from fleet-integration getFleetOrders, and "which source served
       this window" is the question a dead portal token raises. logRun has
       always stored it (src/db.js); this is where it stopped. Omitted where
       the source never sets it, so every other row is unchanged. */
    failed_windows: (detail || []).filter((c) => c.error)
      .map((c) => ({ from: c.from, to: c.to, error: c.error, ...(c.kind ? { kind: c.kind } : {}) })),
    windows: (detail || []).map((c) => ({ from: c.from, to: c.to, rows: c.rows, ok: !c.error,
      ...(c.kind ? { kind: c.kind } : {}) })),
  };
}))));

/* This route ignored the request object entirely — `(_, res)` — so both filter
   chips above it did nothing, and #coverage?platform=bolt rendered a full page
   of Uber. Every table it reads carries a fleet, and three of the five carry a
   platform or a source; the two that do not (alert, ledger_entry) are narrowed
   by fleet alone and say so.

   No date window: this page is about the whole record by construction — "where
   does each source start and stop" — and the range chip is already hidden for
   it. See F21 for the front-end half. */
app.get('/api/coverage', wrap(async (req, res) => {
  const pl = req.query.platform || null;
  const fl = req.query.fleet || null;
  const P = [pl, fl];
  /* FROM THE DAY ROLL-UP ONCE IT IS BUILT (2026-11-25).
     ─────────────────────────────────────────────────────────────────────
     This route counted trip, driver_timeline_event, telemetry_snapshot and
     alert in full, grouped by day, on every call — 18 s on average for the
     telemetry calendar alone and 94 s at worst, 147 calls in 18 hours (the
     audit of 2026-11-25). src/coverage_rollup.js keeps those counts per
     dataset, fleet and Dubai day; once a full pass has built them
     (history_rollup_build 'coverage_day' from 1900-01-01) the counts, first
     dates and calendars below are sums over it, and the answer says when
     they were read: counts_as_of for the last 14 days (every quarter hour),
     older_counted_at for the days before (the last full pass). The LATEST of
     each — last poll, last alert, last booking — stay live, through their
     indexes, because they are how a reader tells a feed that is still
     arriving. The roll-up is read only while its last FULL pass
     ('coverage_day:full') is under 36 hours old — the nightly pass failing
     two nights running puts the live counts back, slow but current, rather
     than freezing the older days under a fresh time (the review of
     2026-11-25). Before the first full build the live counts run as they
     always did. */
  const covRows = await q(`SELECT name, read_at, read_at > now() - interval '36 hours' AS fresh
      FROM history_rollup_build WHERE name IN ('coverage_day', 'coverage_day:full')`).catch(() => []);
  const cov = covRows.find((r) => r.name === 'coverage_day');
  const covFull = covRows.find((r) => r.name === 'coverage_day:full');
  const rolled = !!(cov && covFull?.fresh);
  const UNDATED = '0001-01-01';
  /* Started now and awaited where it is read: it depends on nothing above
     it, and waiting behind the nine counts and the unpaid-gap count put a
     whole-table scan of trip on the critical path (SPD, 2026-10-05). */
  const geoP = rolled ? q(
    `SELECT dataset, sum(rows)::int n, sum(with_a)::int with_pickup, sum(with_b)::int with_dropoff
       FROM coverage_day
      WHERE (dataset LIKE 'trip:%' OR dataset LIKE 'timeline:%')
        AND ($1::text IS NULL OR dataset IN ('trip:' || $1, 'timeline:' || $1))
        AND ($2::text IS NULL OR fleet_id = $2)
      GROUP BY 1 ORDER BY 1`, P) : q(
    `SELECT 'trip:' || platform AS dataset, count(*)::int n,
            count(pickup_lat)::int with_pickup, count(dropoff_lat)::int with_dropoff
       FROM trip WHERE ($1::text IS NULL OR platform=$1)
                   AND ($2::text IS NULL OR fleet_id=$2)
      GROUP BY 1
      UNION ALL
     SELECT 'timeline:' || platform, count(*)::int, count(lat)::int, count(lat)::int
       FROM driver_timeline_event
      WHERE ($1::text IS NULL OR platform=$1) AND ($2::text IS NULL OR fleet_id=$2)
      GROUP BY 1
      ORDER BY 1`, P);
  geoP.catch(() => {});   // handled where awaited; this only stops an early rejection being 'unhandled'
  const [trips, telemetry, alerts, ledger, earnings, telDays, alertDays, ledgerDays,
    earnDays, priced, cards] = await Promise.all([
    rolled ? q(
      `SELECT c.platform, c.n, c.from_ts,
              (SELECT max(t.requested_at) FROM trip t
                WHERE t.platform = c.platform AND ($2::text IS NULL OR t.fleet_id = $2)) AS to_ts
         FROM (SELECT substr(dataset, 6) AS platform, sum(rows)::int n, min(min_ts) from_ts
                 FROM coverage_day
                WHERE dataset LIKE 'trip:%' AND ($1::text IS NULL OR dataset = 'trip:' || $1)
                  AND ($2::text IS NULL OR fleet_id = $2)
                GROUP BY 1) c
        ORDER BY 1`, P)
      /* ORDER BY on both paths: GROUP BY alone returned the rows in whatever
         order the aggregate produced them, and the two paths must agree. */
      : q(`SELECT platform, count(*)::int n, min(requested_at) from_ts, max(requested_at) to_ts
       FROM trip WHERE ($1::text IS NULL OR platform=$1) AND ($2::text IS NULL OR fleet_id=$2)
       GROUP BY 1 ORDER BY 1`, P),
    /* telemetry_snapshot.source is 'cabman' or 'fms' — a tracker, not a booking
       channel — so a platform filter would empty it rather than narrow it. */
    /* min() as well as max(). This table is headed "what has actually landed"
       and its From column was blank on every row but the four trip feeds,
       because only those selected a first timestamp — while telemetry, alerts
       and the ledger obviously have one and the query simply never asked. On
       production that was 7 of 11 rows with no start date on the page whose
       job is to say how far back the record goes. */
    rolled ? q(
      `SELECT c.source, c.n, c.from_ts, c.collected_from,
              (SELECT max(t.polled_at) FROM telemetry_snapshot t
                WHERE t.source = c.source AND ($1::text IS NULL OR t.fleet_id = $1)) AS last_poll
         FROM (SELECT substr(dataset, 11) AS source, sum(rows)::int n, min(min_ts) from_ts, min(min_b) collected_from
                 FROM coverage_day
                WHERE dataset LIKE 'telemetry:%' AND ($1::text IS NULL OR fleet_id = $1)
                GROUP BY 1) c
        ORDER BY 1`, [fl])
      : q(`SELECT source, count(*)::int n, min(captured_at) from_ts,
              min(polled_at) collected_from,
              max(polled_at) last_poll FROM telemetry_snapshot
       WHERE ($1::text IS NULL OR fleet_id=$1) GROUP BY 1 ORDER BY 1`, [fl]),
    rolled ? q(
      `SELECT coalesce(sum(rows), 0)::int n, min(min_ts) from_ts,
              (SELECT max(a.occurred_at) FROM alert a WHERE ($1::text IS NULL OR a.fleet_id = $1)) AS latest
         FROM coverage_day WHERE dataset = 'alerts' AND ($1::text IS NULL OR fleet_id = $1)`, [fl])
      : q(`SELECT count(*)::int n, min(occurred_at) from_ts, max(occurred_at) latest FROM alert
       WHERE ($1::text IS NULL OR fleet_id=$1)`, [fl]),
    q(`SELECT count(*)::int n, min(event_at) from_ts, max(event_at) latest FROM ledger_entry`),

    /* Money coverage, beside trip coverage, because they are not the same span
       and the difference is the single largest hole in this product.

       Uber's earnings API serves roughly the last six months. The trip feed
       goes back a year — so there is half a year of bookings, distance and
       drivers with no money attached and none that can ever be collected. Every
       backfill asked for those windows, every window returned ok, and every one
       of them returned nothing: a silence indistinguishable from a quiet week
       unless it is stated. This states it. */
    /* Days that have HAPPENED, and the accrual named beside them.
       ─────────────────────────────────────────────────────────────────────
       driver_payout_day expands a payout period across period_start..period_end
       and weekChunks runs an OPEN week to the following Sunday, so this table
       legitimately holds rows for days that have not arrived yet. Unbounded,
       max(day) reported them as the record's end: read off production
       2026-09-02, `earnings uber to_day 2026-09-06, days 213` — four days that
       had not happened, on the row of the table headed "what has actually
       landed", on the page an operator opens to find out what is MISSING.
       /api/coverage/calendar was bounded for exactly this reason; this
       inventory is the other half of the same row and was not.

       Not truncated: an accrual is real money and /api/reconcile names it, so
       the future days are counted and labelled rather than dropped. */
    q(`SELECT platform,
              count(*)::int n,
              min(day) from_day, max(day) to_day,
              max(day) FILTER (WHERE day <= (now() AT TIME ZONE 'Asia/Dubai')::date)
                AS to_day_settled,
              count(DISTINCT day) FILTER (WHERE day <= (now() AT TIME ZONE 'Asia/Dubai')::date)::int
                AS days,
              count(DISTINCT day) FILTER (WHERE day > (now() AT TIME ZONE 'Asia/Dubai')::date)::int
                AS accrual_days,
              round(sum(earnings)::numeric, 2) earnings
       FROM driver_payout_day
       WHERE earnings IS NOT NULL
         AND ($1::text IS NULL OR platform=$1) AND ($2::text IS NULL OR fleet_id=$2)
       GROUP BY 1`, P),
    /* Per-day counts for the datasets source_day_coverage does not cover.
       ─────────────────────────────────────────────────────────────────────
       That view reads the trip table alone, and eight other things read it —
       including the insight engine, which treats every source in it as a
       booking channel — so widening it would put telemetry into places that
       would report it as a channel with collection gaps. The Data coverage
       table needs the same per-day continuity for feeds that are not trips,
       so it is computed here, for this endpoint, and folded through the same
       gap-finder the calendar uses (api/coverage_gaps.js).

       Dubai days, like every other calendar key in this product. */
    /* polled_at, not captured_at — OUR clock, not the tracker's.
       ─────────────────────────────────────────────────────────────────────
       captured_at is when the device says the fix happened, and this fleet
       has trackers that stopped years ago: the collector logs "vehicles
       listed but not reporting, dormant 15 of 48, oldest_days 862". Their
       last surviving fix drags min(captured_at) back to 2024, so a span
       computed from it reported CABMAN as 23 days collected of 863 and 840
       missing — which reads as a catastrophic collection failure and is
       actually fifteen dead units and one fix from April 2024.

       polled_at advances every time the collector observes a vehicle, so a
       day with a poll on it is a day we collected. That is the question this
       column asks. src/reconcile.js draws the same distinction for the same
       reason. */
    rolled ? q(
      `SELECT dataset, to_char(day, 'YYYY-MM-DD') AS day, sum(rows)::int rows
         FROM coverage_day WHERE dataset LIKE 'telemetry:%' AND day <> $1::date
        GROUP BY 1, 2 ORDER BY 1, 2`, [UNDATED])
      : q(`SELECT 'telemetry:' || source AS dataset,
              to_char((polled_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
              count(*)::int rows
         FROM telemetry_snapshot WHERE polled_at IS NOT NULL
         GROUP BY 1, 2 ORDER BY 1, 2`),
    rolled ? q(
      `SELECT dataset, to_char(day, 'YYYY-MM-DD') AS day, sum(rows)::int rows
         FROM coverage_day WHERE dataset = 'alerts' AND day <> $1::date
        GROUP BY 1, 2 ORDER BY 2`, [UNDATED])
      : q(`SELECT 'alerts' AS dataset,
              to_char((occurred_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
              count(*)::int rows
         FROM alert WHERE occurred_at IS NOT NULL
         GROUP BY 1, 2 ORDER BY 2`),
    q(`SELECT 'ledger' AS dataset,
              to_char((event_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
              count(*)::int rows
         FROM ledger_entry WHERE event_at IS NOT NULL
         GROUP BY 1, 2 ORDER BY 2`),
    /* Earnings too. driver_payout_day already resolves overlapping report
       windows to one row per driver-day, so its days ARE the days the money
       covers — which is the continuity question this table asks. Without it
       the two earnings rows were the last on the page with nothing to say
       about their own gaps, on a product where the money reaching back only
       to February is the single most consequential hole in the record. */
    /* Days that have HAPPENED. driver_payout_day expands a payout period across
       period_start..period_end, and weekChunks runs an open week to the
       following Sunday, so this table legitimately holds rows for days in the
       future — that is what #reconcile reports as an accrual.
       ─────────────────────────────────────────────────────────────────────
       Here it was a contradiction. Read from production on 2026-09-02:

         earnings:uber  first 2026-02-06  last 2026-09-06  213 days  missing 0

       Four days that had not happened, on the page an operator opens
       specifically to find out what is MISSING — while /api/reconcile named
       the same rows honestly (accrual_days 4, period_cut true). One set of
       rows, two pages, two treatments, and the one claiming completeness was
       the one describing days that did not exist yet. */
    q(`SELECT 'earnings:' || platform AS dataset,
              to_char(day, 'YYYY-MM-DD') AS day, count(*)::int rows
         FROM driver_payout_day
        WHERE day <= (now() AT TIME ZONE 'Asia/Dubai')::date
          /* The same rows the inventory above counts. Without this the Yango
             row said two things at once (2026-12-25): "latest 11 Oct", from
             the statements that carry an amount, and "805 days, last 20 Dec",
             from weekly rows that arrived since with no amount in them. A row
             with no money is not a day of earnings. */
          AND earnings IS NOT NULL
        GROUP BY 1, 2 ORDER BY 1, 2`),
    /* How far the money reaches on the channels that price each booking.
       Uber and Yango state money in statements and a ledger, counted above;
       Bolt's and the hotel's is the amount on the booking itself, so their
       money reaches as far as the newest booking with an amount. Read back
       through (platform, requested_at), one short step each. */
    q(`SELECT p.platform,
              (SELECT max(t.requested_at) FROM trip t
                WHERE t.platform = p.platform AND t.price IS NOT NULL
                  AND ($2::text IS NULL OR t.fleet_id = $2)) AS to_ts
         FROM unnest(ARRAY['bolt', 'hotel']) AS p(platform)
        WHERE $1::text IS NULL OR p.platform = $1`, P),
    /* The newest card payment on record. Every run reads the sheet whole and
       writes every row (9,046 on 2026-12-25), so the time of the last run that
       wrote is always just now and says nothing about the payments. A card
       machine belongs to no channel. */
    q(`SELECT to_char(max(txn_day), 'YYYY-MM-DD') AS to_day FROM card_payment
        WHERE $1::text IS NULL AND ($2::text IS NULL OR fleet_id = $2)`, P),
  ]);
  /* Per platform: where the trip feed starts, where the money starts, and how
     much work sits before it. A page can then say "6,231 bookings we hold no
     money for" instead of drawing a flat line. */
  const byPlatform = new Map(earnings.map((e) => [e.platform, e]));
  /* One query for every platform's gap, not one query per platform in series.
     ─────────────────────────────────────────────────────────────────────────
     This loop awaited a count over the whole trip table once per platform, and
     each of those counts was written so it could not use an index: comparing
     `(requested_at AT TIME ZONE 'Asia/Dubai')::date` to a bound is a function
     of the column, so Postgres reads every row to evaluate it. Four platforms
     therefore meant four sequential full scans, and the endpoint took twenty
     seconds on a database doing nothing else — which is why the Data sources
     page answered the platform's gateway with a 504 during a backfill.

     Both halves are fixed: the bounds are pushed into one pass over the table,
     and the predicate compares the TIMESTAMP against a converted bound, which
     trip_platform_requested_idx can serve. The Dubai-day arithmetic is
     unchanged — midnight Dubai is the same instant either way round; only
     which side of the comparison is transformed has moved. */
  const wanted = trips
    .map((t) => {
      const e = byPlatform.get(t.platform);
      if (!e || !t.from_ts || !e.from_day) return null;
      /* Two different columns, so two different readers — see the note above
         the overview section. from_ts is `min(requested_at)` selected bare
         from trip, and requested_at is TIMESTAMPTZ (sql/schema.sql:55), so it
         arrives as an INSTANT and the Dubai day of it is the answer. from_day
         is `min(day)` from driver_payout_day, and day is DATE
         (sql/schema_v23.sql:115), so it arrives as a Date at local midnight
         and its local components are the answer.

         Both were `.toISOString().slice(0, 10)` and the trip half was wrong on
         production the day this was written: the first Uber booking is
         2025-04-04T23:12:38Z, which is 03:12 on the 5th in Dubai, and this
         column read "2025-04-04" beside /api/performer/weeks reporting
         first_booking 2025-04-05 off trip_norm.local_day. The money half was
         right only because the container runs UTC.

         payFrom is not just printed — it is bound as $2::date[] into the
         bookings_before count below, so a day's drift there moves the
         unpaid-bookings boundary with nothing failing. */
      const tripFrom = dubaiIso(t.from_ts);
      const payFrom = isoDay(e.from_day);
      return payFrom <= tripFrom ? null : { platform: t.platform, tripFrom, payFrom };
    })
    .filter(Boolean);
  let gaps = [];
  if (wanted.length) {
    const counts = rolled ? await q(
      /* The Dubai day before payFrom is exactly requested_at before payFrom's
         midnight in Dubai; the undated day matched no comparison live either. */
      `SELECT b.platform, coalesce(sum(c.rows), 0)::int unpaid
         FROM unnest($1::text[], $2::date[]) AS b(platform, before)
         JOIN coverage_day c ON c.dataset = 'trip:' || b.platform
        WHERE c.day < b.before AND c.day <> $3::date
        GROUP BY 1`,
      [wanted.map((w) => w.platform), wanted.map((w) => w.payFrom), UNDATED]) : await q(
      `SELECT t.platform, count(*)::int unpaid
         FROM trip t
         JOIN unnest($1::text[], $2::date[]) AS b(platform, before)
           ON b.platform = t.platform
        WHERE t.requested_at < (b.before::timestamp AT TIME ZONE 'Asia/Dubai')
        GROUP BY 1`,
      [wanted.map((w) => w.platform), wanted.map((w) => w.payFrom)]);
    const byPl = new Map(counts.map((c) => [c.platform, c.unpaid]));
    gaps = wanted.map((w) => ({
      platform: w.platform, trips_from: w.tripFrom, earnings_from: w.payFrom,
      bookings_before: byPl.get(w.platform) ?? 0,
    }));
  }
  /* Continuity for the datasets that are not trips.
     ───────────────────────────────────────────────────────────────────────
     Keyed on a MACHINE value — telemetry:<source>, alerts, ledger — not on
     the label the page prints. Keying it on the label looked tidier and
     matched two rows of nine: the page renders 'telemetry · CABMAN' through
     sourceLabel() while this query knows the source as 'cabman', so every
     telemetry row silently failed to join and went on saying "not a dated
     source" about the longest feed the product holds. */
  const calendars = {};
  for (const rows of [telDays, alertDays, ledgerDays, earnDays]) {
    for (const r of rows) (calendars[r.dataset] ||= []).push({ day: r.day, rows: r.rows });
  }
  /* A quiet day is not a gap on an EVENT-DRIVEN dataset. The ledger arrives
     when somebody imports one, so it promises no row on any particular day and
     "78 days missing" about it would describe a quiet fortnight as a collection
     failure. It keeps its span and its day count and says so instead.

     Safety alerts USED to be in this set, on the same reasoning, and that was
     wrong. /api/coverage measures the dataset at a median 3,758 rows a day for
     every day it works — it is a daily feed by any measure the product has. Its
     73-day hole (2026-06-06 → 2026-08-17) was a collection failure the whole
     time: every FMS run on record refused the alert window with HTTP 400 while
     the trip window beside it answered 200. Calling that a calm quarter turned
     a fixable fault into a decision not to look. */
  const EVENT_DRIVEN = new Set(['ledger']);
  /* Up to yesterday, not up to the newest row: a feed that stopped is missing
     every day since (coverage_gaps.js spanGaps, `through`). */
  const through = lastWholeDay(dubaiIso());
  const dataset_calendar = Object.fromEntries(
    Object.entries(calendars).map(([k, days]) => [k,
      { ...spanGaps(days, through), event_driven: EVENT_DRIVEN.has(k) }]));
  /* ── which rows carry a coordinate, and which carry only an address ─────
     The demand map derives its area key by splitting a pickup ADDRESS on
     ' - ' (api/analytics_routes.js). That is why 22.6% of pickups land in no
     area at all and why the busiest "area" on the page is DXB against itself.
     A coordinate would fix it — for the rows that have one.

     So this says, per source, how many do. It is here rather than in a
     one-off query because the answer changes: driver_timeline_event has lat
     and lon columns (sql/schema_v37.sql) that Uber MAY populate for this org
     and may not, nothing in this product has ever read them, and the only
     captured fixture in the repo has them null on all 17 rows. Whether Uber
     is sending coordinates today is a fact about production, and a fact about
     production belongs on the page that reports what landed.

     Counted, not sampled, and reported as a share so a source that is 3%
     covered cannot read as a source that has coordinates. */
  const geo = await geoP;
  res.json({ trips, telemetry, alerts, ledger, earnings, earnings_gaps: gaps,
    priced,
    cards: cards[0] || null,
    dataset_calendar,
    /* When the counts were read: the roll-up's own read instant, or null when
       they were counted live just now. The latest timestamps are always live. */
    counts_as_of: rolled ? cov.read_at : null,
    older_counted_at: rolled ? covFull.read_at : null,
    geo: geo.map((r) => ({ ...r,
      pickup_pct: r.n ? Math.round((r.with_pickup / r.n) * 100) : 0,
      dropoff_pct: r.n ? Math.round((r.with_dropoff / r.n) * 100) : 0 })) });
}));

/* ───────────────────────── settings ───────────────────────── */
/* Readable by anyone; legible only to an administrator.
   ─────────────────────────────────────────────────────────────────────────
   This route was wide open and returned every non-secret credential in clear.
   It is not gated outright because the Settings page is also the only place
   that says which credential is missing, which component holds it and how many
   days a session cookie has left — a diagnostic an operator needs when they
   have, by definition, just lost their token. So the shape stays and the
   values go: see redactSettings in api/admin_gate.js. */
/* WHETHER WRITES ARE GATED, which the Settings page had been asserting wrongly.
   ─────────────────────────────────────────────────────────────────────────
   api/admin_gate.js runs the write gate OPEN when ADMIN_TOKEN is unset — a
   deliberate state on this deployment, argued at length there — and the
   Settings panel's subtitle said "Changes require the admin token configured
   on the server" regardless. An operator reading that and watching a paste
   succeed has been told something the server does not do, and one who saw a
   paste FAIL would look for a token problem that is not there.

   It reports the MODE, never the token. `open` is a fact about this server's
   configuration and is already observable by anyone who tries a write; the
   value itself stays where it is. This deliberately does not sit behind the
   gate: a page that cannot say whether writes are open until it is authorised
   to write cannot tell an operator why their write was refused. */
app.get('/api/admin-mode', wrap(async (req, res) => {
  /* …and which of the THREE states this is. Where signing in is required the
     shared token opens nothing at all: the gate has refused everybody who is
     not signed in before any write handler runs, and a signed-in person is
     judged by their role (api/admin_gate.js adminGate). This went on saying
     "a request without one is accepted" and the page drew its token box over
     it, in front of the very people who no longer need one (ULM audit,
     2026-12-28). For a visitor while sign-in is optional, nothing changed. */
  if (req.fm?.mode === 'enforced' || req.fm?.kind === 'user') {
    const required = req.fm.mode === 'enforced';
    return res.json({ open: !required && !process.env.ADMIN_TOKEN, by: 'signin', signin_required: required,
      you_are_admin: isAdmin(req, undefined, 'CRED'),
      detail: required ? 'Only a person who is signed in, and whose role lets them, can change a login or start a collection.'
        : process.env.ADMIN_TOKEN ? 'You are signed in, so your role decides what you can change here.'
          : 'You are signed in, so your role decides what you can change here. Signing in is still optional, so somebody who is not signed in can change these logins too.' });
  }
  const open = !process.env.ADMIN_TOKEN;
  res.json({
    open,
    you_are_admin: isAdmin(req, undefined, 'CRED'),
    detail: open
      ? 'ADMIN_TOKEN is not set on this service, so write endpoints accept a request without '
        + 'one. Reads stay redacted either way.'
      : 'ADMIN_TOKEN is set, so a write must present it in the x-admin-token header.',
  });
}));

app.get('/api/settings', wrap(async (req, res) => {
  const rows = await describeSettings();
  res.json(isAdmin(req, undefined, 'CRED') ? rows : redactSettings(rows));
}));

app.put('/api/settings', requireAdmin, wrap(async (req, res) => {
  const updates = req.body && typeof req.body === 'object' ? req.body : {};
  /* A destination (UBER_TOKEN_URL, AGENT_BASE_URL…) is refused before
     anything is written, the whole save with it, and says why — see
     src/settings.js ENV_ONLY_KEYS (system audit 2026-11-12, CRIT 1). A save
     that stored the other keys and dropped this one would leave the operator
     believing it had gone through. */
  const refused = Object.keys(updates).map(envOnlyReason).filter(Boolean);
  if (refused.length) {
    return res.status(400).json({ ok: false, error: 'env_only', detail: refused.join(' '), updated: [] });
  }
  const done = [];
  for (const [k, v] of Object.entries(updates)) {
    if (v === null || v === '') { await deleteSetting(k); done.push(`${k}:cleared`); }
    else { await setSetting(k, v); done.push(`${k}:set`); }
  }
  await loadSettings(true);
  /* Tested now, and the banner told, rather than left showing the verdict on
     the value this save replaced until the collector's next run. See
     api/save_check.js for the measurement and for why only on save. */
  const checked = await recordSaved(pool, Object.keys(updates), {
    store: setSetting, reload: loadSettings,
    /* A cleared key is not tested: the value in force is now each process's
       own environment value, and the API's is not the collector's. */
    cleared: new Set(Object.entries(updates).filter(([, v]) => v === null || v === '').map(([k]) => k)),
  });
  /* For the audit log: which logins, by name. Never a value (api/access/audit.js). */
  res.locals.audit = { about: { type: 'credentials', name: Object.keys(updates).join(', ') },
    after: { set: done.filter((d) => d.endsWith(':set')).map((d) => d.slice(0, -4)), cleared: done.filter((d) => d.endsWith(':cleared')).map((d) => d.slice(0, -8)) } };
  res.json({ ok: true, updated: done, checked });
}));

/* Paste whatever the provider gave you.
   ─────────────────────────────────────────────────────────────────────────
   The operator's actual workflow is: open the provider's dashboard, open
   devtools, copy, come here. What they hold is a cookie jar, a bare JWT, or a
   curl command — and what this app wants is one of twenty-four named keys,
   half of which come in per-fleet pairs that are indistinguishable by eye.
   Matching one to the other by hand is a step that adds nothing and goes
   wrong silently: the Egari cookie on UBER_WEB_COOKIE points the Ecosine
   collector at another business, and Uber answers happily.

   So the text is read, not interpreted by a person:

     1. recognise()   decodes the identifying field inside each block — Bolt's
                      fleet_owner_id, Uber's supplierOrgUUID, Yango's Yandex
                      markers — and names the key exactly, or declines.
     2. proposeKeys() asks the model about ONLY what was left over, and only
                      ever sees a redacted silhouette. Its answer is a
                      candidate, never a decision.
     3. checkAll()    tries every candidate against its own provider, with the
                      pasted value in hand and nothing written yet.
     4. apply         stores the ones that answered, and nothing else.

   Step 3 before step 4 is the whole point. Writing first and discovering on
   the next tick means the working credential is already gone, fifteen minutes
   pass, and the dashboard stops updating for a reason nothing on screen
   explains. `dry_run` stops after step 3 so the operator sees the verdicts
   before anything moves; it is the default. */
app.post('/api/settings/paste', requireAdmin, wrap(async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const apply = req.body?.apply === true;
  /* SEVERAL FILES AT ONCE, EACH KEEPING ITS OWN NAME.
     ─────────────────────────────────────────────────────────────────────
     The operator hands over one .txt per provider and drops the set in
     together — five at once on 2026-09-22. The obvious implementation joins
     them with blank lines and calls the recogniser on the result, because
     splitBlocks() already reads a paste holding several credentials.

     It must not, and src/credfiles.js records why: two of that day's files
     held the SAME token, and the only thing that revealed it was that one was
     called ECOSINE_BOLT.txt and carried Egari's fleet_owner_id. Concatenated,
     that is one credential, correctly filed, reported clean — with the fleet
     the operator was actually trying to fix still holding a dead token. The
     filename is evidence, so it travels with the value from the browser to
     the verdict.

     The textarea is the same path with one unnamed source, not a second one:
     everything below runs over `sources`, and a paste is a list of length
     one. */
  const { sources, refused: refusedFiles } = normaliseFiles(
    Array.isArray(req.body?.files) && req.body.files.length
      ? req.body.files
      : [{ name: null, text }]);
  if (!sources.length) {
    return res.status(400).json({ error: 'nothing to read',
      /* The true reason, per file. "Nothing to read" about a five-file upload
         is a refusal an operator cannot act on; "three were empty and two were
         larger than this route accepts" is. */
      detail: refusedFiles.length
        ? refusedFiles.map((f) => `${f.name || 'the paste box'}: ${f.reason}`).join('; ')
        : 'paste the credential, or upload the file you copied it into',
      files: refusedFiles });
  }
  await loadSettings();

  /* ONE QUEUE, NOT ONE PER FILE. Each source is read on its own so the
     recogniser sees the blocks the operator actually captured — and so a
     credential that ends one file and a curl that begins the next can never
     be read as one block — but everything after this point is a single list,
     tested by one checkAll and admitted by one gate. */
  const found = [];
  const leftovers = [];
  for (const s of sources) {
    for (const f of recognise(s.text)) found.push({ ...f, source: 'recognised', file: s.name });
    for (const b of unrecognised(s.text)) leftovers.push({ text: b, file: s.name });
  }
  /* The model is asked about the leftovers only, and its proposals join the
     same queue — same live check, same right to be refused. */
  let guessed = [];
  try {
    guessed = (await proposeKeys(leftovers.map((l) => l.text))).map((g) => {
      const def = SETTING_DEFS.find((d) => d.key === g.key);
      const fleet = /_EGARI$/.test(g.key) ? 'egari' : /_ECOSINE$/.test(g.key) ? 'ecosine' : null;
      return {
        provider: def?.group || 'unknown', key: g.key, fleet, ok: true,
        value: leftovers[g.index].text, source: 'model', confidence: g.confidence,
        /* The file a model proposal came out of, carried for the same reason a
           recognised credential's is: a guess the operator has to adjudicate is
           one they can only adjudicate if they know which file it was made
           about. */
        file: leftovers[g.index].file,
        why: `${g.why} (proposed by the model, not read from the credential)`,
      };
    });
  } catch { /* an absent model is one less step, not an error */ }

  /* What the SET says, which no single file can. Three questions: did one
     credential arrive under two names, does a name claim a fleet its contents
     cannot serve, and did two files claim one key with different values. The
     last of those refuses both candidates — the same rule recognise() already
     applies within one paste, in the same words. */
  const { candidates: folded, findings } = crossFile(
    [...found.map((f) => ({ ...f, source: 'recognised' })), ...guessed]);
  findings.push(...silentFiles(sources, folded, leftovers));
  const candidates = folded;
  const tested = await checkAll(candidates);

  const applied = [];
  /* The candidates actually written, for the banner rows below. */
  const admitted = [];
  if (apply) {
    for (const t of tested) {
      /* 'pass' is the ordinary route in. 'unknown' is admitted for exactly one
         case: a credential the OPERATOR labelled by name, for which no live
         check exists.
         ─────────────────────────────────────────────────────────────────────
         Refusing it made the labelled-credential route pointless — an API key,
         a park id, an interface password would be read correctly, routed
         correctly, reported as untestable and then silently not written, which
         is the same dead end as not recognising them at all. 'unknown' from a
         SHAPE-recognised credential is still refused: there the product had a
         check and could not reach the provider, and overwriting a working
         credential on that basis is how a good session gets replaced during an
         outage. And 'fail' is never applied, labelled or not. */
      const admit = t.verdict === 'pass' || (t.verdict === 'unknown' && t.labelled === true);
      if (!admit) continue;
      /* One credential, one key — except an OAuth application, which is a
         client id, its secret, and the organisation it turned out to be
         registered under. Writing two of those three leaves the third
         pointing at the previous application, and every REST call answers
         403 exactly as if the paste had not happened. */
      if (t.keys && typeof t.keys === 'object') {
        /* All three, or none. setSetting throws on a key the catalogue does
           not declare, and a throw halfway through leaves an application
           whose id has been replaced and whose secret has not — which
           authenticates as nothing and looks exactly like the credential
           having been wrong. Checked before the first write rather than
           recovered from after it. */
        /* A destination is refused here exactly like an unknown key: nothing of
           the pair is written (src/settings.js ENV_ONLY_KEYS). */
        const fixed = Object.keys(t.keys).map(envOnlyReason).filter(Boolean);
        if (fixed.length) { t.verdict = 'fail'; t.detail = `${t.detail || ''} — ${fixed.join(' ')} Nothing was written.`; continue; }
        const bad = Object.keys(t.keys).filter((k) => !SETTING_DEFS.some((d) => d.key === k));
        if (bad.length) {
          t.verdict = 'fail';
          t.detail = `${t.detail || ''} — but this dashboard has no setting called ${bad.join(', ')}, `
            + 'so nothing was written';
          continue;
        }
        for (const [k, v] of Object.entries(t.keys)) {
          await setSetting(k, v);
          applied.push(k);
        }
        admitted.push(t);
        continue;
      }
      if (!t.key) continue;
      if (envOnlyReason(t.key)) { t.verdict = 'fail'; t.detail = `${t.detail || ''} — ${envOnlyReason(t.key)} Nothing was written.`; continue; }
      await setSetting(t.key, t.value);
      applied.push(t.key);
      admitted.push(t);
    }
    if (applied.length) await loadSettings(true);
  }
  /* The banner rows for what was just stored, from the verdicts already in
     hand. Testing again would generate a second Uber report for nothing, and
     only what passed (or was labelled and has no check) was written. */
  const checked = applied.length
    ? await recordSaved(pool, applied, {
      store: setSetting, reload: loadSettings,
      /* From the candidates that were ADMITTED and written, never from the
         whole tested list: two candidates can name one key, and a Map built
         from every one keeps the last, which could be the refused one. */
      known: new Map(admitted.flatMap((t) => (t.keys && typeof t.keys === 'object'
        ? Object.keys(t.keys) : [t.key])
        .map((k) => [k, { verdict: t.verdict, detail: t.detail, untested: t.untested === true,
          blames: t.blames, authenticates: t.authenticates === true }]))),
    })
    : [];

  /* The standing Bolt warning, and only when Bolt is in the upload.
     ─────────────────────────────────────────────────────────────────────
     docs/COVERAGE.md, measured 2026-09-22: a portal capture IS a sign-in, and
     a sign-in is the only available explanation for Bolt refresh tokens dying
     unchanged, days from their own expiry, with nothing here touching them.
     Whether that invalidation is per fleet owner or per Bolt ACCOUNT is open,
     and if it is per account the two fleets can never both be live. So the
     page must not answer a Bolt paste with "capture a fresh one" — that is
     the errand that performs the suspected cause — and must instead send the
     operator to look at the other fleet while the answer is still cheap. */
  res.locals.audit = { dry: !applied.length, about: { type: 'credentials', name: (applied.length ? applied : tested.map((t) => t.key).filter(Boolean)).join(', ') || 'nothing that was recognised' }, after: { set: applied } };
  if (tested.some((t) => t.provider === 'Bolt')) {
    findings.push(boltFollowUp(tested.filter((t) => t.provider === 'Bolt').map((t) => t.fleet)));
  }

  /* The value never comes back out. A page that echoes a credential is a page
     that puts it in a browser cache, a screenshot and a support ticket.
     Filenames are not values and do come back: they are the evidence this
     route exists to preserve, and the page cannot say which file a verdict is
     about without them. */
  res.json({
    ok: true,
    applied,
    /* What the banner now says about each stored key — api/save_check.js. */
    checked,
    dry_run: !apply,
    unread: leftovers.length - guessed.length,
    /* What each file contributed, plus the files that were not read at all
       and the reason each one was refused — never a silent omission. */
    files: fileReport(sources, tested, applied),
    files_refused: refusedFiles,
    /* What the SET said: a credential that arrived twice, a name claiming a
       fleet its contents cannot serve, two values on one key, a file nothing
       was read from, and the Bolt follow-up. Ordered worst-first so the page
       can print them in the order they need acting on. */
    findings: findings.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'err' ? -1 : 1)),
    proposals: tested.map((t) => ({
      provider: t.provider, key: t.key, fleet: t.fleet || null,
      /* WHICH FILE THIS CAME OUT OF — plural, because folding two files that
         held identical bytes into one candidate is what makes that duplicate
         visible at all. `file` stays for the single-paste case and is null
         for the textarea, which has no name and must not be given one. */
      file: t.file || null,
      files: (t.files && t.files.length) ? t.files : (t.file ? [t.file] : []),
      /* The keys a candidate resolved to, where it resolved to more than one.
         The page lists them; the value of none of them comes back. */
      keys: t.keys ? Object.keys(t.keys) : null,
      source: t.source, confidence: t.confidence || null,
      verdict: t.verdict, detail: t.detail, why: t.why,
      expires_at: t.expires_at || null,
      account: t.account || null, org_uuid: t.org_uuid || null,
      chars: t.value ? String(t.value).length : 0,
      applied: t.keys
        ? Object.keys(t.keys).every((k) => applied.includes(k))
        : applied.includes(t.key),
      /* Written on the operator's word, with nothing confirming it works.
         "Saved" and "saved and proven" are different promises and the page has
         to be able to tell them apart — otherwise a labelled key that turns out
         to be wrong looks exactly like one that was tested. */
      saved_untested: t.verdict === 'unknown' && applied.includes(t.key),
    })),
  });
}));

// trigger a collector run on demand (backfill/incremental) — the worker owns scheduling,
// this just records intent the worker picks up on its next tick.
/* Queue an on-demand collector run.
   This used to write a single source_state key, so requesting two things
   seconds apart discarded the first — while answering {ok: true} to the
   request it was about to throw away. A row per request, and a duplicate of
   something already pending is REFUSED rather than merged, because "queued"
   for a job that will never run is the same lie in a different shape. */
/* `profile` is the weekly per-driver pull — Uber's rating, lifetime count,
   ban and papers. On the list because the first thing anyone wants after
   wiring a new surface is to run it once and look, and because a rating that
   only ever arrives on a Monday cron is a rating nobody can check today. */
/* 'fares' is src/run.js fareRefresh(2) on demand — the 09:00 Dubai pass, for
   an operator who needs yesterday's Uber prices before the next scheduled
   one (2026-10-07: "I need the fares for yesterday. I need to check.").
   'tesla' is every Tesla read in turn, all of it free (src/index.js): the
   first thing anyone wants once a token has been stored. */
const JOB_MODES = ['backfill', 'incremental', 'analyst', 'probe', 'timeline', 'timeline-roster', 'profile', 'audit', 'fares', 'charging', 'charging-wallets', 'tesla'];
/* The fleets a run can be narrowed to. Taken from the configured Uber orgs
   rather than written down twice: a third fleet is a credential the operator
   pastes, not a code change, and a list that has to be edited alongside is a
   list that will not be. */
const FLEETS = [...new Set((config.uber.orgs || []).map((o) => o.fleet))];
/* Statement-day import — the operator's daily ledger, batched.
   ─────────────────────────────────────────────────────────────────────────
   The ledger is the only machine-readable source for months the provider APIs
   no longer serve (Uber earnings before 2026-02-09), and the only source at
   all for the statement/treasury view of the money — gross, commission, cash
   in hand, bank transfer — that the reconciliation showed a reader needs
   BESIDE the bank payout, not instead of it. Rows land in
   driver_statement_day (sql/schema_v25.sql), never in driver_performance:
   daily rows would win every day in the payout resolution and silently
   replace the bank figure with the statement figure.

   Batched because the body parser caps at 256kb; the importer sends ~400 rows
   per call. Each batch is one multi-row upsert. The final batch should carry
   done:true, which records the import as a collection run — that is what
   moves the data version and invalidates the response cache. */
app.post('/api/import/statement-days', requireAdmin, wrap(async (req, res) => {
  const { rows = [], source = 'ledger', done = false } = req.body || {};
  if (!Array.isArray(rows) || rows.length > 500) {
    return res.status(400).json({ error: 'rows must be an array of at most 500' });
  }
  const bad = [];
  const clean = [];
  const num = (v) => (v === '' || v == null ? null : Number(v));
  /* An allow-list, because this writes into driver_statement_day and therefore
     into money_event, and "Where the money came from" lists whatever it finds.
     ─────────────────────────────────────────────────────────────────────────
     platform and company were lowercased and inserted with no check at all,
     though FLEETS is declared eighteen lines above and validated elsewhere in
     this same handler's neighbourhood. Measured on production 2026-09-02: a
     platform called `yay` — 22 rows, AED 881.98, 2026-02-14 to 2026-04-06,
     across both fleets — is in the table now, and a misspelling was being
     offered to a reader as a revenue source. It has done no further harm only
     because every money read filters source='ledger' out, which is a
     coincidence of this importer's other job rather than a defence.

     Rejected rows are REPORTED, not dropped: the response already carries a
     `bad` list of row indices, and an import that silently discards a
     misspelled platform is how somebody spends an afternoon looking for money
     they believe they uploaded. */
  const PLATFORMS = new Set(['uber', 'yango', 'bolt', 'hotel', 'cabman', 'fms', 'careem']);
  for (const [i, r] of rows.entries()) {
    const day = String(r.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !r.driver || !r.platform || !r.company) {
      bad.push(i); continue;
    }
    if (!PLATFORMS.has(String(r.platform).toLowerCase())
        || !FLEETS.includes(String(r.company).toLowerCase())) {
      bad.push(i); continue;
    }
    clean.push([String(r.platform).toLowerCase(), String(r.company).toLowerCase(),
      String(r.driver).trim(), day, num(r.gross), num(r.fees), num(r.net), num(r.tips),
      num(r.salik), num(r.cash), num(r.bank), num(r.network_cash), num(r.unremitted),
      r.trips === '' || r.trips == null ? null : parseInt(r.trips, 10),
      source, Boolean(r.pseudo)]);
  }
  let written = 0;
  const wrote = {};          // fleet_id -> rows THIS batch wrote
  let span = { first: null, last: null };
  if (clean.length) {
    const vals = clean.map((_, i) => `($${i * 16 + 1},$${i * 16 + 2},$${i * 16 + 3},$${i * 16 + 4}::date,`
      + `$${i * 16 + 5},$${i * 16 + 6},$${i * 16 + 7},$${i * 16 + 8},$${i * 16 + 9},$${i * 16 + 10},`
      + `$${i * 16 + 11},$${i * 16 + 12},$${i * 16 + 13},$${i * 16 + 14},$${i * 16 + 15},$${i * 16 + 16})`).join(',');
    const r2 = await pool.query(
      `INSERT INTO driver_statement_day (platform, fleet_id, driver_name, day, gross, fees, net,
         tips, salik, cash, bank, network_cash, unremitted, trips, source, pseudo)
       VALUES ${vals}
       ON CONFLICT (platform, fleet_id, name_key, day, source) DO UPDATE SET
         gross = EXCLUDED.gross, fees = EXCLUDED.fees, net = EXCLUDED.net,
         tips = EXCLUDED.tips, salik = EXCLUDED.salik, cash = EXCLUDED.cash,
         bank = EXCLUDED.bank, network_cash = EXCLUDED.network_cash,
         unremitted = EXCLUDED.unremitted, trips = EXCLUDED.trips,
         driver_name = EXCLUDED.driver_name, pseudo = EXCLUDED.pseudo,
         ingested_at = now()
       RETURNING fleet_id, to_char(day, 'YYYY-MM-DD') AS day`, clean.flat());
    /* RETURNING, not rowCount. The run row needs to know WHICH fleets this
       import wrote for and which days it covered, and a count cannot say
       either — that is half of why the old row was attributed to a hard-coded
       Ecosine. */
    const back = r2.rows || [];
    written = back.length || (r2.rowCount ?? clean.length);
    for (const row of back) wrote[row.fleet_id] = (wrote[row.fleet_id] || 0) + 1;
    span = spanOf(back);
  }
  /* Every batch folds into the tally, including this one; only the last batch
     records the run. See src/sources/ledger.js for why the tally is in the
     database rather than in a variable. */
  const tally = await tallyBatch({ db: pool, source, fleets: wrote, days: span });
  let runs = null;
  if (done) {
    const final = await takeTally({ db: pool, source });
    runs = await recordImport({
      db: pool, source,
      rows: final.fleets,
      days: { first: final.first, last: final.last },
    });
  }
  res.json({ ok: true, written, rejected: bad.length, rejected_indexes: bad.slice(0, 10),
    /* What the import has landed SO FAR, per fleet — so the importer's own
       final line, and anyone reading one batch's answer, sees the same numbers
       the run row will carry rather than a table size. */
    imported: done ? null : tally.fleets,
    ...(done ? { recorded: runs, fleets: tally.fleets, days: { first: tally.first, last: tally.last } } : {}) });
}));

/* Running the analyst needs no credential.
   ─────────────────────────────────────────────────────────────────────────
   /api/settings/trigger is admin-gated because most of what it queues touches
   collection: a backfill re-pulls a provider with stored credentials, and the
   same handler's siblings rewrite those credentials. The analyst does none of
   that. It reads aggregates this API already serves, asks a model for
   hypotheses, measures them against the same database, and writes rows to
   analyst_finding — nothing it can reach is a secret and nothing it does is
   destructive.

   Gating it made "look at the fleet again" the one thing on this product that
   required a token nobody holds, which on a fleet whose last twelve analyst
   passes all failed is the difference between finding that out and not. The
   duplicate guard below is the real protection worth having: a second pass
   while one is queued or running does the same work twice and is refused. */
app.post('/api/analyst/run', wrap(async (req, res) => {
  const fleet = FLEETS.includes(req.body?.fleet) ? req.body.fleet : null;
  const [existing] = await q(
    `SELECT id, status, requested_at FROM collector_job
      WHERE mode = 'analyst' AND fleet IS NOT DISTINCT FROM $1
        AND status IN ('queued', 'running') ORDER BY requested_at LIMIT 1`, [fleet]);
  if (existing) {
    return res.status(409).json({ ok: false, mode: 'analyst', fleet,
      already: existing.status, job_id: existing.id, requested_at: existing.requested_at,
      detail: 'an analyst pass is already queued or running; a second one would do the same work twice' });
  }
  const [job] = await q(
    `INSERT INTO collector_job (mode, fleet, requested_by) VALUES ('analyst', $1, 'analyst-run')
     RETURNING id, mode, fleet, status, requested_at`, [fleet]);
  res.json({ ok: true, queued: 'analyst', fleet, job_id: job.id, job });
}));

/* YESTERDAY'S UBER FARES, ON DEMAND, WITH NO ADMIN TOKEN.
   ─────────────────────────────────────────────────────────────────────────
   The operator pressed "Fetch Uber fares (last 2 days)" on 2026-10-07 and was
   asked for the admin token, which /api/settings/trigger requires, and ruled:
   "stop admin token check on this one". So, like the analyst run above, it
   has its own route. It is safe to leave open for the same reason: it asks
   Uber for the payments report over two days and writes prices onto trips
   already held — no credential is read or changed, nothing is deleted. The
   duplicate guard is the protection that matters, because a second pass while
   one is queued or running spends Uber's report slots on the same weeks. */
app.post('/api/uber/fares/run', wrap(async (_req, res) => {
  const [existing] = await q(
    `SELECT id, status, requested_at FROM collector_job
      WHERE mode = 'fares' AND status IN ('queued', 'running') ORDER BY requested_at LIMIT 1`);
  if (existing) {
    return res.status(409).json({ ok: false, mode: 'fares',
      already: existing.status, job_id: existing.id, requested_at: existing.requested_at,
      detail: 'an Uber fares pass is already queued or running; a second one would ask Uber for the same weeks again' });
  }
  const [job] = await q(
    `INSERT INTO collector_job (mode, fleet, requested_by) VALUES ('fares', NULL, 'fares-run')
     RETURNING id, mode, fleet, status, requested_at`);
  res.json({ ok: true, queued: 'fares', job_id: job.id, job });
}));

app.post('/api/settings/trigger', requireAdmin, wrap(async (req, res) => {
  const mode = JOB_MODES.includes(req.body?.mode) ? req.body.mode : 'incremental';
  /* One fleet, or both. Ecosine and Egari are separate businesses with
     separate credentials on the same providers, and they fail separately —
     so when a credential is replaced, the question is whether THAT fleet
     collects now. Asking it should not mean waiting out a full pass over the
     fleet that was already working. Absent means both, which is what every
     schedule asks for and what every job before this one meant. */
  const fleet = FLEETS.includes(req.body?.fleet) ? req.body.fleet : null;
  const [existing] = await q(
    `SELECT id, status, requested_at, fleet FROM collector_job
      WHERE mode = $1 AND fleet IS NOT DISTINCT FROM $2
        AND status IN ('queued', 'running') ORDER BY requested_at LIMIT 1`, [mode, fleet]);
  if (existing) {
    return res.status(409).json({
      ok: false, mode, fleet, already: existing.status, job_id: existing.id,
      requested_at: existing.requested_at,
      detail: `This is already ${existing.status === 'running' ? 'running' : 'waiting to run'}${fleet ? ' for this fleet' : ''}, so nothing was added.`,
    });
  }
  const [job] = await q(
    `INSERT INTO collector_job (mode, fleet, requested_by) VALUES ($1, $2, $3)
     RETURNING id, mode, fleet, status, requested_at`,
    /* Always 'admin' now, and that is the point: requireAdmin is the only way
       into this handler and it no longer lets an unauthenticated caller past,
       so the ternary this replaced could only ever have written the truthful
       'unauthenticated' — which is what all ten stored jobs in production say.
       A queue whose every row reads "unauthenticated" is not an audit trail. */
    [mode, fleet, 'admin']);
  res.json({ ok: true, queued: mode, fleet, job_id: job.id, job });
}));

/* What has been asked for, what is running, and what happened to it. A queue
   nobody can see is a queue nobody can trust. */
/* How fresh the precomputed answers are.
   Four pages read rollups rather than aggregating the whole history on every
   request. That is only an acceptable trade while the rollups are actually
   running: a stale number served instantly is worse than a slow one, because
   nothing about it looks wrong. This is what lets a page say when it was last
   computed — and what makes a rollup that has quietly stopped visible. */
app.get('/api/rollups', wrap(async (_req, res) => res.json(await rollupState())));

/* Whether the cache is doing anything. A cache nobody can see the hit rate of
   is a cache nobody can tell has silently stopped working — the symptom being
   pages that are merely slow again, which reads as the database having a bad
   day. Never cached itself, for the same reason /api/rollups is not. */
app.get('/api/cache-stats', wrap(async (_req, res) => res.json(cache.stats())));

app.get('/api/settings/jobs', wrap(async (req, res) => {
  /* ONE FLEET'S JOBS, for a reader whose access covers one fleet (api/access/
     one_fleet.js): collector_job records the fleet a job was queued for, and
     a narrowed reader is shown those jobs, their total and their queued and
     running counts — never a job queued for every fleet (fleet unset), which
     acts on the other fleet's accounts too. The fleet comes back on each job
     so the shaper can check it. Everyone else: the statements as they were. */
  const only = typeof req.query._fmfleet === 'string' && req.query._fmfleet ? req.query._fmfleet : null;
  const ONE = only ? ' WHERE fleet = $1' : '';
  const jobs = await q(
    /* attempts and progress are both here for the same reason: a job that says
       'running' tells you nothing. attempts counts how many times a container
       restart requeued it — three means something about the job is killing the
       collector. progress names the source it is on right now, because a
       backfill runs eight sources in sequence and one of them takes four and a
       half hours, during which a working run and a wedged one look identical.
       elapsed lets a watcher say how long that has been true. */
    `SELECT id, mode, status, requested_by, requested_at, started_at, finished_at, error,
            coalesce(attempts, 0)::int AS attempts, progress,
            CASE WHEN finished_at IS NOT NULL AND started_at IS NOT NULL
                 THEN round(extract(epoch FROM finished_at - started_at))::int END AS seconds,
            CASE WHEN finished_at IS NULL AND started_at IS NOT NULL
                 THEN round(extract(epoch FROM now() - started_at))::int END AS running_seconds,
            /* The true size of the set, carried on the rows the cap let
               through. A window over the ordered query counts every job
               without a second scan. */
            count(*) OVER ()::int AS _total${only ? ', fleet' : ''}
     FROM collector_job${ONE} ORDER BY requested_at DESC LIMIT 40`, only ? [only] : []);
  /* The cap said nothing, and this is the page an operator opens to find out
     whether a job ran. bin/cap-audit.mjs found it returning exactly 40 of a
     larger set with no disclosure — the last silent cap in 49 handlers, the
     other ten all declaring themselves. /api/sensor-health had the same fault
     and printed its LIMIT as a fleet count; here it would read as "these are
     all the jobs there have been", which is how a failure that scrolled off
     the end becomes a failure nobody knows about.

     pending and running stay counts over the WHOLE table rather than over the
     returned page: "2 queued" must not become "2 queued that fit on this
     page". */
  const total = jobs.length ? jobs[0]._total : 0;
  for (const j of jobs) delete j._total;
  const [counts] = await q(
    `SELECT count(*) FILTER (WHERE status = 'queued')::int AS pending,
            count(*) FILTER (WHERE status = 'running')::int AS running
       FROM collector_job${ONE}`, only ? [only] : []);
  res.json({
    jobs,
    total, shown: jobs.length, truncated: total > jobs.length,
    pending: counts?.pending ?? 0,
    running: counts?.running ?? 0,
  });
}));

/* ───────────────────────── static dashboard ───────────────────────── */


/* ───────────────────────── actionable insights ───────────────────────── */
/* The ranked action list.
   Two problems compounded here. The table had accumulated forty-eight copies of
   every NULL-window finding per day (schema_v15 fixes the cause and purges the
   copies), and the ordering put impact_aed first — which only one rule sets, to
   a hardcoded constant — so all 200 slots were consumed by copies of that one
   rule before any other critical finding was reached. The category chips were
   then built from those same 200 rows, offering the operator two buttons.

   Deduplicated at read time as well, so a stale duplicate cannot resurface, and
   the response says how many rows the limit cut. */
const INSIGHT_LIMIT = 200;
app.get('/api/insights', wrap(async (req, res) => {
  const sev = req.query.severity || null;
  const cat = req.query.category || null;
  /* A finding page could not find its own finding.
     ─────────────────────────────────────────────────────────────────────────
     #action/<code>/<id> fetched the WHOLE list and searched it in the browser.
     The list is capped at 200 and production holds 204 findings, so the four
     rows the cap cut rendered in the category chips on #insights and then
     answered "That finding is no longer open." on their own page:
     unsafe_driving on L45255, L95161 and L40959, and stale_tracker on L40547 —
     all four open, all four unreachable. Asking for a code returns every row
     under it (29 for unsafe_driving) instead of a slice of everything. */
  const code = req.query.code || null;
  const entity = req.query.entity_id || null;
  /* The fleet a finding is about. 171 of the 200 rows carry one and no page
     could narrow by it, so a two-fleet operator read one list for both. */
  const fleet = req.query.fleet || null;
  /* The window a finding is ABOUT, where the caller states one.
     ─────────────────────────────────────────────────────────────────────────
     The generator runs on whatever window a collection pass used and the table
     keeps every run, so one list held unsafe_driving rows measured over 3, 30
     and 365 days, each carrying its own "fleet median" — seven different
     medians over four different denominators, ranked against each other.
     Filtering to one window makes the list comparable. A NULL-window row
     (idle_vehicle, stale_tracker, the document rules) always passes: it is not
     about a window at all, and dropping it would silently shorten the list. */
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : null;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : null;
  /* The Findings page asks for all of them (?limit=1000): it showed 200 of 274
     and nothing on the page could reach the other 74. Everybody else keeps the
     200 they were written for. */
  const limit = Math.min(1000, Math.max(1, Math.floor(Number(req.query.limit)) || INSIGHT_LIMIT));
  const rows = await q(insightListSql(limit), [sev, cat, code, entity, fleet, from, to]);
  const truncated = rows.length > limit;
  const served = rows.slice(0, limit).map(({ still_found, cleared, ...r }) => r);
  /* Resolve the ids a finding carries into the people they name.
     ─────────────────────────────────────────────────────────────────────────
     `refs` has been stored, served and ignored since sql/schema_v31.sql. The
     rule that fills it is the most severe finding this product raises — "10
     drivers were online but completed no trips" — and its action ("check
     whether they were genuinely available") cannot be taken from a count. The
     ids were already in the payload; a bare uuid is no more actionable than
     the count, so they are resolved here into a name, a phone number, a
     photograph, the vehicle held, the un-clipped moment the shift opened and
     when the person last completed anything.

     Per finding, not per response: the online span is read against THAT
     finding's window, and unioning two windows would blend two shifts into
     one. There is at most a handful of findings carrying refs, and a response
     with none pays nothing — refIds() returns empty and no query runs. */
  for (const r of served) {
    const ids = refIds([r]);
    if (!ids.length) continue;
    try {
      const people = await peopleFor(q, ids, { from: r.window_start, to: r.window_end });
      attachPeople([r], new Map(people.map((p) => [p.driver_ext_id, p])), photoHref);
    } catch (e) {
      /* A finding that cannot be enriched is still a finding. The ids stay
         exactly as the rule wrote them and the page renders what it has —
         losing the whole action list because one join failed would be the
         worse outcome by a distance. */
      log?.warn?.({ err: String(e), code: r.code }, 'insight refs not resolved');
    }
  }
  res.json({
    insights: served,
    truncated, limit,
    /* How many findings the rules have stopped emitting since they last wrote
       them. Returned rather than silently dropped: a to-do list that shortens
       overnight should be able to say why it did. */
    cleared: rows[0]?.cleared ?? 0,
    filter: { severity: sev, category: cat, code, entity_id: entity, fleet, from, to },
  });
}));

/* Counts over the DEDUPLICATED set, and the money kept apart from it.
   The "quantified cost" tile summed impact_aed across the whole table. Only one
   rule sets that field, and it sets it to a constant — fourteen days at an
   assumed AED 120 holding cost — so the headline was (number of runs) x (number
   of idle vehicles) x 1,680. It read AED 1,424,592.

   A modelled figure and a measured one do not belong in the same total, so the
   assumption is returned with it and the tile can say so. */
const IDLE_DAY_COST = Number(process.env.VEHICLE_DAY_COST_AED || 120);
app.get('/api/insights/summary', wrap(async (req, res) => {
  /* One pass over the table, not five.
     ─────────────────────────────────────────────────────────────────────────
     This ran the same DISTINCT ON over ~30,000 rows four separate times — once
     per severity group, once per category group, once for the totals — plus a
     fifth count(*). The rows are 99.3% duplicates (stored_rows 29,634 against
     total.n 204), so each pass sorted thirty thousand rows to reach two
     hundred. Materialised once and read three times; sql/schema_v30.sql adds
     the index whose key and order are exactly what the DISTINCT ON needs. */
  const fleet = req.query.fleet || null;
  const pl = req.query.platform || null;
  /* The same freshness rule as the list above, and for the reason this
     codebase repeats everywhere: the tiles and the list they head must be
     counted over the same set. Without it the summary said 200 findings over a
     list that now shows 37. */
  const base = `WITH run AS (
      SELECT i.code, greatest(max(i.computed_at), max(r.ran_at)) AS last_run
        FROM insight i LEFT JOIN insight_run r ON r.code = i.code
       GROUP BY 1),
    latest AS MATERIALIZED (
      SELECT DISTINCT ON (i.code, i.entity_type, i.entity_id) i.*
      FROM insight i
      JOIN run r ON r.code = i.code
      WHERE ($1::text IS NULL OR i.fleet_id = $1)
        AND i.computed_at >= r.last_run - interval '10 minutes'
      ORDER BY i.code, i.entity_type, i.entity_id, i.computed_at DESC)`;
  const P = [fleet];
  const [bySev, byCat, [tot], [raw], [deduped], byCode] = await Promise.all([
    q(`${base} SELECT severity, count(*)::int n FROM latest GROUP BY 1`, P),
    q(`${base} SELECT category, count(*)::int n FROM latest GROUP BY 1 ORDER BY 2 DESC`, P),
    /* priced_n: how many open findings carry a cost at all. The Arkiv
       #insights draws "never priced" as the absence outline beside the
       modelled and measured bars, and without this count it could only have
       counted the unpriced rows among the 200 the list serves — a partial
       figure presented as the whole (plan §4 #insights, "What it costs to
       ignore"). */
    q(`${base}
     SELECT count(*)::int n,
            round(sum(impact_aed) FILTER (WHERE code <> 'idle_vehicle')::numeric, 2) AS measured_impact,
            round(sum(impact_aed) FILTER (WHERE code = 'idle_vehicle')::numeric, 2) AS modelled_impact,
            count(*) FILTER (WHERE code = 'idle_vehicle')::int AS idle_vehicles,
            count(*) FILTER (WHERE impact_aed IS NOT NULL)::int AS priced_n
     FROM latest`, P),
    q(`SELECT count(*)::int n FROM insight WHERE ($1::text IS NULL OR fleet_id = $1)`, P),
    /* The middle number: findings after de-duplication but BEFORE the
       freshness rule. Without it the tile called every suppressed row a
       duplicate — and since fix 20 most of them are not duplicates at all,
       they are findings the rules have stopped emitting. Two different facts
       about the list, and a tile that merges them is telling the reader the
       wrong one. */
    q(`SELECT count(*)::int n FROM (
         SELECT DISTINCT ON (code, entity_type, entity_id) id
           FROM insight WHERE ($1::text IS NULL OR fleet_id = $1)
          ORDER BY code, entity_type, entity_id, computed_at DESC) d`, P),
    /* BY RULE, over every open finding — the list is capped at 200 rows and
       on production 202 were open, so a count taken from the rows the page
       holds is a count of the first 200 that calls itself the fleet. Per
       rule: how many, how many carry a cost and its sum (so a "measured"
       total can say which rule it came from — cancellation_rate's is an
       assumed 30% of the average fare, src/insights.js), and the channels its
       findings name, where a finding is about a platform or a feed (a source
       id is "cabman:ecosine", so only the part before the colon). */
    q(`${base}
     SELECT code, min(category) AS category, count(*)::int n,
            count(impact_aed)::int AS priced,
            round(sum(impact_aed)::numeric, 2) AS impact,
            array_remove(array_agg(DISTINCT CASE WHEN entity_type IN ('platform', 'source')
              THEN split_part(entity_id, ':', 1) END), NULL) AS channels
       FROM latest GROUP BY code ORDER BY 3 DESC, 1`, P),
  ]);
  res.json({
    total: tot, by_severity: bySev, by_category: byCat, by_code: byCode,
    modelled: {
      idle_vehicles: tot?.idle_vehicles ?? 0,
      aed: tot?.modelled_impact ?? null,
      assumption: `${aedText(IDLE_DAY_COST)} per vehicle per day of holding cost, over a 14-day lookback`,
    },
    // Visible so a duplicate explosion cannot be silent again.
    stored_rows: raw?.n ?? 0,
    /* Copies of a finding that is still current. */
    duplicates_suppressed: Math.max(0, (raw?.n ?? 0) - (deduped?.n ?? 0)),
    /* Findings the rules have stopped emitting. A different fact, and the one
       that answers "why is this list shorter than yesterday". */
    resolved_since_last_run: Math.max(0, (deduped?.n ?? 0) - (tot?.n ?? 0)),
    /* Platform is accepted and NOT applied, and says so rather than pretending.
       An insight is about a vehicle, a driver or the fleet; the generator does
       not record which booking channel it came from, so narrowing by one would
       return an empty list rather than a narrower one. */
    filter: { fleet, platform: pl },
    platform_applies: false,
  });
}));

// monthly trend + automatic structural-break detection (what changed, and when)
app.get('/api/trend/monthly', wrap(async (req, res) => {
  /* The fleet chip was carried in the address and honoured by nothing: every
     query below pinned fleet_id = '*'. On a two-fleet operator that made
     #causes — the page whose subject is why the numbers moved — describe both
     businesses under one fleet's heading. The rollup already carries a row per
     fleet at every grain, so this is a bind rather than an aggregation. */
  const trendFleet = req.query.fleet || null;
  /* Every trap trip_norm exists to resolve, all three of them live in this one
     query, on the page whose entire job is explaining why the numbers moved.
     With a full year of Uber finally collected they became visible at once:

       km  — sum(distance_km) with no has_distance guard. FMS distances are
             odometer-derived and one row can read 193,027 km. April 2026
             reported 12,681,536 km across 91 vehicles: 4,600 km per car per
             day, every day. The months that looked sane were exactly the
             months FMS was dark.

       trips — count(*) over bookings AND telematics twins of the same
             journeys, so a month with FMS running counts the same physical
             trip twice and a month without it does not. That alone produces a
             "structural break" on the date the telematics boxes came online.

       month — date_trunc on a UTC timestamp. The fleet works Dubai hours and
             its airport wave starts before dawn, so every trip between
             midnight and 04:00 landed in the previous month at the boundary.

     Bookings and telematics are counted separately and never summed, distance
     is guarded, and the month is the Dubai-local one. */
  /* Read from rollup_month rather than recomputing. This grouped every trip
     ever collected, by month, with no window — there is nothing in a request
     that can narrow it and no index that helps, so it cost 13.6 seconds and
     cost it identically for every viewer on every load. The answer changes
     only when the collector writes, so src/rollup.js computes it there.

     The rollup carries the same guarded measures because it is built over
     trip_norm, which is where the three traps above are resolved — it does not
     restate them and cannot drift from them.

     '*' is the stored "every platform" row, computed at that grain rather than
     summed from the per-platform ones: a driver on Uber and Yango is one human
     and summing would report two. */
  const SHAPE = `month AS m, bookings AS trips, telematics AS telematics_journeys,
            drivers, attributed_trips, vehicles, earning_vehicles,
            round(km, 0) AS km, measured_trips,
            round(revenue, 2) AS revenue, priced_trips,
            round(100.0 * not_completed / nullif(outcome_n, 0), 1) AS cancel_pct`;
  let observed = await q(
    `SELECT ${SHAPE}, platforms, booking_platforms
     FROM rollup_month
     WHERE platform = coalesce($1, '*') AND fleet_id = coalesce($2, '*')
     ORDER BY month`, [req.query.platform || null, trendFleet]);

  /* Before the first rollup has run — a fresh database, a deploy that lands
     ahead of a collection, a rollup that failed — the table is empty and this
     page would show nothing at all, which is a worse failure than being slow.
     So it falls back to computing the grain, using the SAME SQL the rollup is
     built from rather than a second copy that would drift from it. Slow, and
     only until the next quarter hour. */
  const fromRollup = observed.length > 0;
  if (!observed.length) {
    observed = await q(
      `SELECT ${SHAPE}, NULL::text[] AS platforms, NULL::text[] AS booking_platforms
       FROM (${rollupGrainSql('month')}) g
       WHERE platform = coalesce($1, '*') AND fleet_id = coalesce($2, '*')
       ORDER BY month`, [req.query.platform || null, trendFleet]);
  }
  // Said in the response rather than only in a log: a reader deserves to know
  // whether the figures were precomputed or derived on the spot.
  const trendSource = fromRollup ? 'rollup' : 'live';
  /* Months that exist only in the imported ledger — the pre-API history the
     import exists to recover — have no trip rows, so the calendar cannot be
     built from trips alone. The statement months extend it. */
  const stmtSpan = await q(
    `SELECT to_char(min(day), 'YYYY-MM') a, to_char(max(day), 'YYYY-MM') b
     FROM driver_statement_day WHERE source <> 'ledger' AND ($1::text IS NULL OR platform = $1)
       AND ($2::text IS NULL OR fleet_id = $2)`,
    [req.query.platform || null, trendFleet]);
  if (!observed.length && !stmtSpan[0]?.a) {
    return res.json({ months: [], breaks: [], gaps: [], year_ago: null, source: trendSource });
  }

  /* A month with no rows is ambiguous: the fleet may have stood still, or we
     may simply hold no data for it. Treating the two the same produced a
     headline "-82%, drivers 102 → 0" for a stretch where nothing had been
     collected at all. Fill the calendar so the gap is visible as a gap. */
  /* isoDay, not toISOString: `month` is DATE (sql/schema_v21.sql:26) and the
     SHAPE above selects it bare as `month AS m` — no to_char, no cast — so it
     reaches here as a Date at LOCAL midnight. Under TZ=Asia/Dubai the pg DATE
     '2026-03-01' parses to `Sun Mar 01 2026 00:00:00 GMT+0400` and
     .toISOString().slice(0, 7) is "2026-02", so every key in byMonth and both
     bounds of the gap-filler below would shift a month and the calendar would
     be filled between the wrong ends. Latent only because this container runs
     UTC; no test in this suite can catch it, because PGlite parses a DATE at
     UTC midnight where node-postgres parses it at local midnight.

     Spelled out here rather than calling the isoDay above it, and that is not
     an oversight: test/trend_gaps.test.mjs mounts THIS ROUTE ALONE, slicing
     the source from `app.get('/api/trend/monthly'` — so anything declared
     earlier in the file is out of scope and the route answered
     `500 ReferenceError: isoDay is not defined` in that harness while
     production was fine. test/server_day_keys.test.mjs pins this to the same
     answer isoDay gives, so the two cannot drift. */
  const key = (d) => {
    if (typeof d === 'string') return d.slice(0, 7);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const byMonth = new Map(observed.map((r) => [key(r.m), r]));
  const bounds = [...(observed.length ? [key(observed[0].m), key(observed[observed.length - 1].m)] : []),
    ...(stmtSpan[0]?.a ? [stmtSpan[0].a, stmtSpan[0].b] : [])].sort();
  /* No later than this month: on 30 December one statement row of AED 0.01 was already
     dated in January, and #causes drew January 2027 as a month with no booking held. */
  const until = [bounds[bounds.length - 1], monthNow()].sort()[0];
  const first = new Date(bounds[0]), last = new Date(until);
  /* The first and last months of any record are partial by construction: the
     data starts and ends mid-month. Collection here begins on 21 August, so
     that month holds eleven days and September reads as +344% against it —
     which is a fact about when we started collecting, not about the fleet. Any
     comparison that averages the ends of the record is dragged by them, so
     they are flagged and the analyses that average can exclude them.

     Marked from the RECORD's span, never from trip density: a month with
     genuinely quiet days is a quiet month, and excluding it would hide exactly
     the thing worth seeing. */
  /* The BOOKING record's span, because that is the span every other reader of
     partiality measures against, and this one was measuring against a
     different one.
     ────────────────────────────────────────────────────────────────────────
     trip_norm holds telematics journeys beside bookings — an FMS row is the
     tracker describing the same car, not a ride anyone ordered — and the two
     feeds start and stop on different days. Unfiltered, the min/max here is
     whichever feed reaches furthest, so a month whose bookings cover thirteen
     days reads as whole if telematics ran to the end of it. /api/forecast asks
     the same question of rollup_day WHERE bookings > 0, falling back to
     trip_norm WHERE is_booking (api/forecast_routes.js), and got the other
     answer: December 2024 is partial_month=false here and partial there, for
     the same month of the same record.
     What the disagreement cost, measured before this line changed. #causes
     splits the supply history into thirds and compares the ends. Counting
     Dec 24 as whole leaves 21 months, thirds of 7, and the panel concluded
     +25% bookings against +18% drivers and +22% per driver — "Both sides moved
     together, so neither explains the other". Dropping it as partial leaves 20
     months, thirds of 6: -16% bookings, +4% drivers, -7% per driver — output
     per driver is FALLING. One thirteen-day month, treated as whole, inverted
     the central conclusion of the page whose job is explaining the numbers.
     Asked of rollup_day first and of trip_norm only as a fallback, which is
     the same pair of queries in the same order that /api/forecast makes — not
     a stylistic echo. is_booking is `platform <> 'fms'`, a predicate the
     expression index on the local day (sql/schema_v7.sql:60) cannot serve, so
     bolting it onto the bare min/max here would turn a two-row index probe
     into a sequential scan of every trip ever collected on a route that takes
     no window. rollup_day holds one row per day per channel with the booking
     count on it, so the same span costs a few thousand rows; the trip_norm
     form stays underneath it for a fresh database, where the rollup has not
     run and being slow beats being empty. Taking the answer from the same
     place forecast takes it is what makes the two agree structurally rather
     than by both being written correctly twice. */
  let [span = {}] = await q(
    `SELECT to_char(min(day),'YYYY-MM-DD') a, to_char(max(day),'YYYY-MM-DD') b
     FROM rollup_day WHERE platform = coalesce($1,'*') AND fleet_id = coalesce($2,'*')
       AND bookings > 0`, [req.query.platform || null, trendFleet]);
  if (!span.a) {
    [span = {}] = await q(
      `SELECT to_char(min(local_day),'YYYY-MM-DD') a, to_char(max(local_day),'YYYY-MM-DD') b
       FROM trip_norm WHERE is_booking AND ($1::text IS NULL OR platform=$1)
         AND ($2::text IS NULL OR fleet_id=$2)`, [req.query.platform || null, trendFleet]);
  }
  const spanFrom = span.a || null, spanTo = span.b || null;
  const dayDiff = (a2, b2) => Math.round((Date.parse(b2) - Date.parse(a2)) / 864e5) + 1;

  /* Money, per month, both channels — the trend line on the page whose job is
     explaining why the numbers moved was the fares alone, so it plotted the
     hotel channel and called it revenue. Uber prices nothing per trip and pays
     weekly, so for most of this record the line was near zero while the fleet
     was working.

     Per platform per month, using the same rule as every other page
     (api/income_sql.js): a payout is what is left of a channel's own fares
     after commission, so a channel reporting both contributes one of them. The
     per-platform rollup rows carry the fares; driver_payout_day carries the
     payouts, resolved for the overlapping report windows. */
  /* From the rollup when there is one, and from the same grain SQL the rollup
     is built from when there is not — exactly as `observed` above does, and for
     the same reason. Reading rollup_month unconditionally here meant that on a
     fresh database every month reported its payouts and none of its fares,
     because the fallback covered one of the two queries. */
  /* chargeable_bookings rides along (CAL-R11): coverage() takes fare
     coverage over the bookings that could carry a fare, and these cells
     carried none, so it fell back to every offer — November 2026 read Bolt
     as 434 priced of 873, basis partial_fares, dark_bookings 439, where
     /api/kpis and /api/revenue both say 0. The rollup holds the count since
     sql/schema_v139.sql; a row written before that pass reads NULL and the
     cell falls back exactly as it did. */
  const platMonthSql = fromRollup
    ? `SELECT to_char(month, 'YYYY-MM') AS m, platform, bookings, priced_trips, revenue,
              chargeable_bookings, uber_fees, uber_fee_bookings
       FROM rollup_month
       WHERE fleet_id = coalesce($2, '*') AND platform <> '*'
         AND ($1::text IS NULL OR platform = $1)`
    /* No fee where the roll-up has never run (sql/schema_v144.sql): the
       grain SQL does not carry it, and a month then keeps its fares under the
       old wording rather than borrowing a figure nothing measured. */
    : `SELECT to_char(month, 'YYYY-MM') AS m, platform, bookings, priced_trips, revenue,
              chargeable_bookings, NULL::numeric AS uber_fees, NULL::int AS uber_fee_bookings
       FROM (${rollupGrainSql('month')}) g
       WHERE fleet_id = coalesce($2, '*') AND platform <> '*'
         AND ($1::text IS NULL OR platform = $1)`;
  /* The days each channel actually BOOKED in each month, which is the
     denominator payout coverage is taken over.
     ─────────────────────────────────────────────────────────────────────────
     coverage() in api/income_sql.js reads `booking_days > 0 ? booking_days :
     windowDays` and the cells built below carried no booking_days at all, so
     every month's payout coverage was divided by the CALENDAR length of that
     month. It is the same defect the /api/kpis fold carried — see the long
     comment on booking_days there — and what it costs is the same thing it
     costs there. Measured by mounting this route over two Uber days of a
     June, twenty bookings priced at AED 100 and AED 1,500 of payout covering
     both days: with the field the month reads basis 'payout', coverage 100% of
     the two days the channel worked and nothing undercovered; without it,
     coverage 2/30 = 6.7%, basis 'partial_payout', and all twenty bookings come
     back as undercovered_bookings with undercovered_pct 100 under the sentence
     "net payout covering only 2 of the 30 day(s) this channel worked" — which
     is false, the channel worked two days and was paid for both. Before the
     payouts == null guard landed in chooseBasis the same row fell through to
     its GROSS fares and the money itself moved; with the guard the total holds
     and it is the coverage and the reason beside it that go wrong, on the
     income line of #causes, the page whose whole subject is explaining why the
     numbers moved.
     ─────────────────────────────────────────────────────────────────────────
     Counted from rollup_day, and from the same grain SQL the rollup is built
     from when the rollup has not run, exactly as platMonthSql above does and
     for the same reason: `bookings` there is already the guarded count that
     excludes telematics twins, so a day the tracker moved a car and nobody
     ordered a ride is not a day the channel booked. */
  const bookingDaySql = fromRollup
    ? `SELECT to_char(date_trunc('month', day), 'YYYY-MM') AS m, platform,
              count(DISTINCT day) FILTER (WHERE bookings > 0)::int AS booking_days
       FROM rollup_day
       WHERE fleet_id = coalesce($2, '*') AND platform <> '*'
         AND ($1::text IS NULL OR platform = $1)
       GROUP BY 1, 2`
    : `SELECT to_char(date_trunc('month', day), 'YYYY-MM') AS m, platform,
              count(DISTINCT day) FILTER (WHERE bookings > 0)::int AS booking_days
       FROM (${rollupGrainSql('day')}) g
       WHERE fleet_id = coalesce($2, '*') AND platform <> '*'
         AND ($1::text IS NULL OR platform = $1)
       GROUP BY 1, 2`;
  const [platMonths, payMonths, stmtMonths, bookingDayMonths] = await Promise.all([
    q(platMonthSql, [req.query.platform || null, trendFleet]),
    /* Payout DAYS are days whose row carries money (CAL-M2): Yango's rows
       since mid-October 2026 carry trips and hours and no money, and a month
       of them read as a month a payout covered. */
    q(`SELECT to_char(date_trunc('month', day), 'YYYY-MM') AS m, platform,
              round(sum(earnings)::numeric, 2) AS payouts,
              count(DISTINCT day) FILTER (WHERE ${PAYOUT_MONEY_DAY()})::int AS payout_days
       FROM driver_payout_day
       WHERE ($1::text IS NULL OR platform = $1) AND ($2::text IS NULL OR fleet_id = $2)
       GROUP BY 1, 2`, [req.query.platform || null, trendFleet]),
    /* The statement view per month — the operator's ledger. Rides beside the
       payout, never inside it; see api/income_sql.js. */
    /* Cash and bank from FILED statements only (CAL-M1b): the running
       week's REST tail carries only what is unpaid since the last daily
       payout. Its net stays: the open-period fill below takes it out by day. */
    q(`SELECT to_char(date_trunc('month', day), 'YYYY-MM') AS m, platform,
              round(sum(net)::numeric, 2) AS statement_net,
              round(sum(cash) FILTER (WHERE ${filedStatement()})::numeric, 2) AS statement_cash,
              round(sum(bank) FILTER (WHERE ${filedStatement()})::numeric, 2) AS statement_bank
       FROM driver_statement_day
       WHERE source <> 'ledger' AND ($1::text IS NULL OR platform = $1)
         AND ($2::text IS NULL OR fleet_id = $2)
       GROUP BY 1, 2`, [req.query.platform || null, trendFleet]),
    q(bookingDaySql, [req.query.platform || null, trendFleet]),
  ]);
  const incomeByMonth = new Map();
  {
    const acc = new Map();
    const cell = (m, pl) => {
      if (!acc.has(m)) acc.set(m, new Map());
      const inner = acc.get(m);
      if (!inner.has(pl)) {
        /* booking_days seeded at 0 rather than left off: coverage() tests
           `booking_days > 0`, so a cell for a channel with no booked day in
           the month reads the window length exactly as it did before, and a
           cell that has one reads the days it booked. */
        inner.set(pl, { platform: pl, bookings: 0, booking_days: 0, priced_bookings: 0,
          fares: null, payouts: null, payout_days: 0 });
      }
      return inner.get(pl);
    };
    for (const r of platMonths) Object.assign(cell(r.m, r.platform), {
      bookings: r.bookings, priced_bookings: r.priced_trips,
      ...(r.chargeable_bookings != null ? { chargeable_bookings: r.chargeable_bookings } : {}),
      /* Uber's own fee per month (sql/schema_v144.sql, FIX-STATUS UNS): a
         month Uber filed no statement for is counted at its fares less it. */
      ...uberFeeFields(r),
      fares: r.revenue == null ? null : Number(r.revenue) });
    for (const r of payMonths) Object.assign(cell(r.m, r.platform), {
      payouts: r.payouts == null ? null : Number(r.payouts),
      payout_days: r.payout_days ?? 0 });
    for (const r of bookingDayMonths) Object.assign(cell(r.m, r.platform), {
      booking_days: r.booking_days ?? 0 });
    for (const r of stmtMonths) Object.assign(cell(r.m, r.platform), {
      statement_net: r.statement_net == null ? null : Number(r.statement_net),
      statement_cash: r.statement_cash == null ? null : Number(r.statement_cash),
      statement_bank: r.statement_bank == null ? null : Number(r.statement_bank) });
    /* THE OPEN UBER WEEK, per month, the way /api/kpis takes it (2026-12-17,
       CAL-M1b). The month holding the running week summed its REST tail —
       what is unpaid since each driver's last daily payout — as Uber's
       statement for those days, so the current month's "money in" on #causes
       read the tail where the Overview reads the days' own fares less the
       measured commission. One call over the whole record: resolveOpenFill
       clips to the open period itself, and each corrected day is moved onto
       the month it falls in (a week can straddle two). */
    const fillTrend = await resolveOpenFill({ q, from: '2000-01-01', to: '2100-01-01',
      platform: req.query.platform || null, fleet: trendFleet });
    const fillByMonth = new Map();
    for (const x of fillTrend.fill.byDay.values()) {
      const m = x.d.slice(0, 7);
      const c = cell(m, x.platform);
      c.statement_net = +((c.statement_net == null ? 0 : c.statement_net) + (x.now ?? 0) - x.was)
        .toFixed(2);
      if (!fillByMonth.has(m)) fillByMonth.set(m, { total: 0, applied: 0, byPlatform: new Map() });
      const f = fillByMonth.get(m);
      f.total = +(f.total + (x.now ?? 0)).toFixed(2);
      f.applied++;
      f.byPlatform.set(x.platform, true);
    }
    for (const [m, inner] of acc) {
      const [y, mo] = m.split('-').map(Number);
      const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const f = fillByMonth.get(m);
      incomeByMonth.set(m, f
        ? nameDerived(fleetIncome([...inner.values()], daysInMonth), { fill: f, notes: fillTrend.notes })
        : fleetIncome([...inner.values()], daysInMonth));
    }
  }

  const months = [];
  for (const d = new Date(first); d <= last; d.setUTCMonth(d.getUTCMonth() + 1)) {
    const k = key(d);
    const row = byMonth.get(k);
    const inc = incomeByMonth.get(k) || {};
    const monthFrom = `${k}-01`, monthTo = monthLast(k);
    /* Whether the BOOKING record reaches this month at all, which is a
       different question from whether it covers the whole of it.
       ─────────────────────────────────────────────────────────────────────
       Narrowing the span above to the booking record — the change that made
       this route agree with /api/forecast about which months are partial —
       made a clamp that had never been reachable start firing. While spanFrom
       and spanTo came from the same trip_norm rows rollup_month is built from,
       every month carrying a row lay inside the span and the overlap below was
       always at least one day. Measured against the BOOKING record it is not:
       this fleet's first booking is 19 December 2024 while the telematics
       boxes were already running in October, so October and November 2024 fall
       wholly BEFORE the span, their overlap with it is negative, and
       `Math.max(1, ...)` turned that into a 1.

       Re-measured on production on 2026-09-05, /api/trend/monthly serves
       2024-10 as 0 bookings against 6,960 telematics journeys and 2024-11 as 0
       against 9,588, and /api/trips/daily puts the first booking of the record
       on 2024-12-19. With the clamp reachable, #causes would have captioned
       each of those months "1 of 31 days collected" and "1 of 30 days
       collected" directly beside its own count of thousands of journeys. The
       figure is false under either reading of it — the record holds all 31
       days of October's telematics and none of its bookings, and 1 is neither.

       A month with telematics and no booking is not partly collected. What is
       true of it is narrower: no booked ride we hold falls inside it, while
       the tracker watched the cars all month. Whether that is a fleet that
       took no booking or a channel whose collected history does not reach back
       this far, this route cannot tell and therefore does not say. The month
       is flagged with the side of the record it falls on, and days_in_record
       is left ABSENT — there is no number of days to report here, and 1 was a
       lie a reader would have acted on. api/public/causes.js renders the flag
       as the reason the count is missing. */
    const outsideBookings = !row || !spanFrom ? null
      : spanFrom > monthTo ? 'before'
        : (spanTo && spanTo < monthFrom) ? 'after' : null;
    const partial = !!row && !outsideBookings && monthPartial(k, spanFrom, spanTo);
    /* On a month's last day every day of it has a booking and the last is still being
       collected: "31 of its 31 days" is no reason to call it short, so no count. */
    const allDays = !((spanFrom && spanFrom > monthFrom) || (spanTo && spanTo < monthTo));
    months.push(row
      ? { ...row, m: k, no_data: false,
          // True where the record itself starts or ends inside this month, so
          // the month holds fewer days than it appears to.
          partial_month: partial,
          /* Which side of the booking record a month outside it falls on, and
             null for every month the record reaches — the reason days_in_record
             is absent, carried beside the absence rather than left to a page to
             infer from a null. */
          outside_booking_record: outsideBookings,
          /* No clamp. `partial` is now true only where the span and the month
             genuinely overlap, so the difference below is at least one day by
             construction; the Math.max(1, ...) that used to stand here is
             exactly what turned a month the record never reached into "1 of 31
             days collected". */
          days_in_record: partial && !allDays
            ? dayDiff(spanFrom > monthFrom ? spanFrom : monthFrom,
              spanTo < monthTo ? spanTo : monthTo)
            : null,
          ...inc,
          /* A month with work and no statement is not a month the fleet earned
             nothing. Uber's earnings API serves roughly the last six months, so
             every month before that has bookings, distance and drivers, and no
             money that can ever be collected for it. Said here, once, so no page
             has to infer it from a null. */
          /* NO STATEMENT, not no payout (CAL-R5). This tested
             accounted_payouts alone, written when every channel was counted
             on its payout. Uber is counted on its STATEMENT now, and Yango's
             payout went to nothing in November 2026, so accounted_payouts is
             null for every month from then on — and #causes printed "no
             platform statement covers this month; its money is not
             recoverable" beside "AED 1,245,881.49 in" for November, whose
             Uber statement covers 30 of 30 days (AED 1,104,066.63). The
             sentence is about statements and payouts, so the test is both. */
          income_missing: !!(row.trips > 0 && inc.accounted_payouts == null
            && inc.accounted_statements == null
            && (row.priced_trips || 0) < row.trips),
          // FMS-derived trips carry no driver id, so "0 drivers" on a month
          // that has trips means unattributable, not idle.
          drivers_known: row.attributed_trips > 0 }
      : { m: k, trips: 0, telematics_journeys: 0, drivers: null, vehicles: 0,
          earning_vehicles: 0, km: null, measured_trips: 0, revenue: null, priced_trips: 0,
          cancel_pct: null, platforms: [], booking_platforms: [],
          accounted: null, accounted_fares: null, accounted_payouts: null,
          /* The two fields the statement basis added, nulled here with the
             rest — a fixture or a fallback row missing a key the live route
             sends is what test/mockapi.test.mjs exists to catch. */
          accounted_statements: null, accounted_statement_platforms: [],
          reported_payouts: null, reported_payout_platforms: [],
          accounted_platforms: [], income_missing: false,
          /* The income spread comes AFTER the nulls: a month with no collected
             trips can still hold imported statement money — the pre-API ledger
             months are exactly that — and dropping it here made the history
             the import exists to recover invisible on the one chart that
             shows history. */
          ...inc,
          no_data: true, drivers_known: false, partial_month: false, days_in_record: null,
          // Present on every month so a page can read one field rather than
          // testing for its existence; a month with no rows at all is a hole,
          // not a month the booking record fell short of.
          outside_booking_record: null });
  }

  /* The channels each month's bookings came from, off the per-channel rows
     read above, so a month a channel's data STARTS in is not read as growth.
     Null, not an empty Map, where the grain is not there: "could not be
     checked" is a different answer from "no channel". */
  const mix = platMonths.reduce((acc, r) => {
    if (!(+r.bookings > 0)) return acc;
    if (!acc.has(r.m)) acc.set(r.m, new Map());
    acc.get(r.m).set(r.platform, Number(r.bookings));
    return acc;
  }, new Map());
  const byPlatform = mix.size ? mix : null;
  const firstMonth = new Map();
  for (const m of [...mix.keys()].sort()) for (const p of mix.get(m).keys()) if (!firstMonth.has(p)) firstMonth.set(p, m);

  // Month-over-month breaks, computed only between months we actually observed.
  const breaks = [];
  for (let i = 1; i < months.length; i++) {
    const a = months[i - 1], b = months[i];
    if (a.no_data || b.no_data || !a.trips) continue;   // never step across a hole
    const d = (b.trips - a.trips) / a.trips;
    if (Math.abs(d) < 0.3) continue;
    const chan = sameChannels(mix.get(a.m), mix.get(b.m));
    breaks.push({
      from: a.m, to: b.m, change_pct: Math.round(d * 100),
      /* Whether the two months are two readings of one business, and which
         channel is in one of them only. `first` is true where the later month
         is the channel's first in the whole record: its DATA starts there. */
      comparable: chan.comparable, like_from: chan.like_from, like_to: chan.like_to,
      /* What the city published about either month (src/dubai_tourism.js, the
         list #forecast prints with its sources). */
      city: CITY_CONTEXT.filter((c) => c.m === a.m || c.m === b.m).map((c) => ({ m: c.m, kind: c.kind, text: c.short })),
      started: chan.started.map((c) => ({ ...c, first: firstMonth.get(c.platform) === b.m })), stopped: chan.stopped,
      /* A move into or out of a month the record only partly covers is not a
         business event. Collection here starts on 21 August, so August holds
         eleven days and September reads as +344% against it. Reported rather
         than dropped — a break that silently disappears is its own kind of
         lie — but flagged so nothing downstream treats it as a thing that
         happened. */
      boundary_artifact: !!(a.partial_month || b.partial_month),
      partial_side: a.partial_month ? a.m : b.partial_month ? b.m : null,
      trips_from: a.trips, trips_to: b.trips,
      drivers_from: a.drivers_known ? a.drivers : null,
      drivers_to: b.drivers_known ? b.drivers : null,
      /* A swing that coincides with a platform appearing or disappearing is a
         change in what we collect, not necessarily in what the fleet did.
         Compared over BOOKING platforms only: `trips` no longer counts
         telematics journeys, so a telematics feed coming online cannot move
         this number and flagging it as the explanation would be wrong. It is
         still reported separately below. */
      platform_shift: JSON.stringify([...(a.booking_platforms || [])].sort())
        !== JSON.stringify([...(b.booking_platforms || [])].sort())
        ? { from: a.booking_platforms, to: b.booking_platforms } : null,
      // The supply side of the same swing. A fleet that kept its vehicles and
      // lost its drivers is a different problem from one that lost both.
      vehicles_from: a.earning_vehicles, vehicles_to: b.earning_vehicles,
      km_per_trip_from: a.measured_trips ? +(a.km / a.measured_trips).toFixed(1) : null,
      km_per_trip_to: b.measured_trips ? +(b.km / b.measured_trips).toFixed(1) : null,
    });
  }

  // Contiguous runs of missing months, reported so the UI can draw them.
  const gaps = [];
  let run = null;
  for (const mth of months) {
    if (mth.no_data) { run = run || { from: mth.m, to: mth.m, months: 0 }; run.to = mth.m; run.months++; }
    else if (run) { gaps.push(run); run = null; }
  }
  if (run) gaps.push(run);

  /* The last whole month against the same month a year earlier, by the rule
     #forecast uses (src/seasonal.js). Null where the record holds no year-ago
     month to set it against. */
  const whole = [...months].reverse().find((m) => !m.no_data && !m.partial_month && !m.outside_booking_record && m.trips > 0);
  const year_ago = whole ? yearOnYear(months, { byPlatform }).find((r) => r.m === whole.m) || null : null;

  res.json({ months, breaks, gaps, year_ago, source: trendSource });
}));

// external context joined to the day (weather + calendar) for causality overlays
app.get('/api/context', wrap(async (req, res) => {
  const [from, to] = winDays(req);
  res.json(await q(
    `SELECT w.day, w.temp_max, w.precipitation, w.wind_max, w.is_forecast,
            c.hijri_month, c.is_ramadan, c.is_holiday, c.holiday_name
     FROM weather_daily w LEFT JOIN calendar_day c USING (day)
     WHERE w.day BETWEEN $1 AND $2 ORDER BY w.day`, [from, to]));
}));



/* ────────────────── compliance & platform verdicts ────────────────── */
/* The counts come from the database, not from the returned list.
   The page built "Vehicle docs expired — cannot legally work" by filtering the
   array it had just fetched, which is capped at 300 rows ordered by expiry.
   Every document past its date sorts to the front, so today the two numbers
   agree — and the day the fleet crosses 300 documents on file they stop
   agreeing, silently, on a tile that makes a legal claim. A total is a count,
   not a length. */
app.get('/api/compliance/vehicles', wrap(async (req, res) => {
  /* Fleet, from the vehicle's profile — this route already joins
     vehicle_profile, so narrowing is a predicate rather than a new join. A
     document belongs to a car and a car belongs to a fleet; it is reported BY
     a source ('fms'), which is not a booking channel, so the platform chip is
     deliberately not applied. */
  const vFleet = req.query.fleet || null;
  /* EXPIRED WITH NO DATE IS STILL EXPIRED (FIXLIST V1, 2026-10-14).
     Every filter here was `expires_at IS NOT NULL`, and Uber files the
     registration of each of its 11 INACTIVE cars as status EXPIRED with no
     expiry date at all — so the page said "expired 0" while Uber held eleven
     cars off the road for exactly that. A document is in this list when it has
     a date OR when its source calls it expired; the undated ones are marked,
     counted inside `expired`, and sort first. */
  const DUE = `(d.expires_at IS NOT NULL OR upper(d.status) = 'EXPIRED')`;
  const rows = await q(
    `SELECT d.plate, d.doc_type, d.status, d.expires_at,
            ((d.expires_at AT TIME ZONE 'Asia/Dubai')::date - (now() AT TIME ZONE 'Asia/Dubai')::date) AS days_left,
            (d.expires_at IS NULL AND upper(d.status) = 'EXPIRED') AS expired_undated,
            p.make, p.model, p.year, p.vin, p.image_url,
            -- Whoever holds the car NOW, which is the right person for a
            -- document expiring next week — with the id, so the name can be a
            -- link rather than a name somebody has to go and look up.
            cd.driver_name, cd.driver_ext_id, cd.as_of AS driver_as_of
     FROM vehicle_document d
     LEFT JOIN vehicle_profile p ON p.platform=d.platform AND p.vehicle_ext_id=d.vehicle_ext_id
     LEFT JOIN vehicle_current_driver cd ON cd.plate = d.plate
     WHERE ${DUE}
       AND ($1::text IS NULL OR coalesce(d.fleet_id, p.fleet_id) = $1)
     ORDER BY (d.expires_at IS NULL) DESC, d.expires_at ASC LIMIT 300`, [vFleet]);
  const [t] = await q(
    `SELECT count(*)::int total,
            count(*) FILTER (WHERE (d.expires_at AT TIME ZONE 'Asia/Dubai')::date < (now() AT TIME ZONE 'Asia/Dubai')::date OR d.expires_at IS NULL)::int expired,
            count(*) FILTER (WHERE d.expires_at IS NULL)::int expired_undated,
            count(*) FILTER (WHERE (expires_at AT TIME ZONE 'Asia/Dubai')::date >= (now() AT TIME ZONE 'Asia/Dubai')::date
                               AND (expires_at AT TIME ZONE 'Asia/Dubai')::date <= (now() AT TIME ZONE 'Asia/Dubai')::date + 7)::int within_7,
            count(*) FILTER (WHERE (expires_at AT TIME ZONE 'Asia/Dubai')::date > (now() AT TIME ZONE 'Asia/Dubai')::date + 7
                               AND (expires_at AT TIME ZONE 'Asia/Dubai')::date <= (now() AT TIME ZONE 'Asia/Dubai')::date + 45)::int within_45,
            count(DISTINCT plate)::int vehicles,
            count(DISTINCT doc_type)::int doc_types
     FROM vehicle_document d
     WHERE ${DUE} AND ($1::text IS NULL OR d.fleet_id = $1)`, [vFleet]);
  const types = await q(
    `SELECT doc_type, count(*)::int n FROM vehicle_document d
     WHERE ${DUE} AND doc_type IS NOT NULL
       AND ($1::text IS NULL OR fleet_id = $1)
     GROUP BY 1 ORDER BY n DESC`, [vFleet]);
  res.json({ rows, totals: t, doc_types: types, fleet: vFleet,
    shown: rows.length, truncated: (t?.total ?? 0) > rows.length });
}));

/* Driver licences, with the placeholder check the insight engine already does.
   The page counted every row with a past expiry date and captioned it "stand
   down until renewed" — 77 of them. Every one carried the SAME date and the
   SAME licence number, because the source system fills an unset field with a
   default. licenceRisk() in src/insights.js detects exactly that pattern and
   refuses to accuse anybody; this page had no equivalent guard, so the two
   halves of the product disagreed about whether 77 people could legally drive.

   A repeated date is a data-quality problem, not a compliance one, and it is
   returned as such. */
/* The same fold driver_lifetime, driver_statement_day.name_key and every
   person-level join in this product use. Written once here because the
   compliance list needs it on both sides of a join and a copy that drifts by a
   btrim is a join that silently matches nothing. */
const CANON_NAME = (col) => `lower(regexp_replace(btrim(${col}), '\\s+', ' ', 'g'))`;

/* Far above the register rather than near it. The compliance roster is 289
   rows today and the Yango driver-profiles pull adds 145; this is 5,000. The
   point of the number is that it cannot be reached, so the page above it can
   count the whole roster and be right. It was a silent LIMIT 300 —
   comfortable against 289, and comfortable is not provable.

   Declared HERE, beside its route, and not at the top of the file with the
   other constants: test/mount.mjs slices this file and evaluates the region as
   a function body with its helpers injected by name, so a module-level const
   outside the slice is a ReferenceError inside it — which the harness reports
   as an empty response body, pointing at the query rather than at the
   declaration. Same trap as the injected-imports rule, one layer along. */
const COMPLIANCE_LIMIT = 5000;

app.get('/api/compliance/drivers', wrap(async (req, res) => {
  /* The fleet chip reached this page and was dropped. driver_compliance
     records which fleet's credentials collected the row, and on a two-fleet
     operator the compliance list was both fleets under one heading. */
  const fleet = req.query.fleet || null;
  /* WHO IS ASKING, AND WHAT THAT CHANGES.
     ──────────────────────────────────────────────────────────────────────
     Measured on production with curl and no credentials, 2026-09-05: this
     route returned 289 rows carrying phone 289/289, emirates_id 123/289 and
     licence_no 94/289 — full government identity numbers, 784-1977-5137316-4
     among them, to anyone who knew the URL. There is no sign-in anywhere in
     this product, so "anyone" is the correct reading.

     isAdmin(), not adminGate(). The write gate in api/admin_gate.js is held
     OPEN on an instance with no ADMIN_TOKEN, on the operator's explicit
     instruction, and its own comment says why deriving a reader's rights from
     that verdict would hand every anonymous GET the thing the redaction
     exists to withhold. isAdmin() answers the other question — "is this caller
     an administrator" — strictly, and it is the question a READ must ask. GET
     /api/settings above uses it for exactly this.

     WHAT GOES AND WHAT STAYS. The identity DOCUMENTS go: emirates_id and
     licence_no. Name, phone and email stay — they are a feature the operator
     asked for in as many words and four pages render them, and removing them
     here would break a page on purpose while calling it a security fix.

     THE EXPIRY DATES STAY, whoever is asking, and so does every flag derived
     from them. This page's entire job is "whose licence lapses on Thursday",
     and a date answers that without a document number: a reader who cannot see
     the number can still see that Sayed's licence expired, that 94 of the
     dates on file are this source's own default, and that 195 people have no
     date at all. Presence, provenance and expiry survive redaction; the value
     does not — the same line redactSettings() draws in api/admin_gate.js.

     Not cached, either: see VARIES_BY_CALLER at the top of this file. The
     response cache keys on the URL alone, so without that this redaction would
     be undone by the first operator who opened the page with their token. */
  const admin = isAdmin(req);
  const [mode] = await q(
    /* to_char, not the raw date. node-postgres hands a DATE back as a JS Date,
       and String(thatDate).slice(0, 10) is "Thu Jan 01" — which then fails to
       match the row's own value and reads as a weekday to a human. This is the
       third place in this codebase the same slice has been wrong. */
    `SELECT to_char(licence_expires, 'YYYY-MM-DD') AS licence_expires, count(*)::int n,
            (SELECT count(*)::int FROM driver_compliance WHERE licence_expires IS NOT NULL) AS with_date,
            count(DISTINCT licence_no)::int distinct_numbers
     FROM driver_compliance
     WHERE licence_expires IS NOT NULL AND ($1::text IS NULL OR fleet_id = $1)
       /* SCOPED TO THE CHANNEL THAT FILES THE DEFAULT, because a default is a
          property of a FEED and this share is measured across all of them.
          ────────────────────────────────────────────────────────────────
          Every dated row on production today comes from the hotel channel and
          every one carries 2026-01-01, so the share is 1.0 and the page
          correctly calls it a default. Yango's driver-profiles/list files real
          licence dates for 145 drivers. The moment those land, the same 94
          placeholder rows are 94 of 239 — a share of 0.39, under the 0.5
          floor — and the detector silently stops firing: 94 rows whose date
          nobody ever entered begin rendering as real expiries, and
          src/insights.js raises "licence has expired — stand the driver down"
          for every one of them.

          The rule is unchanged and is simply asked the question it was always
          answering: is this ONE CHANNEL filing one date for everybody. A
          channel that files real dates dilutes nothing, because it is not in
          the denominator. */
       AND platform = (SELECT platform FROM driver_compliance
                        WHERE licence_expires IS NOT NULL
                          AND ($1::text IS NULL OR fleet_id = $1)
                        GROUP BY platform, licence_expires
                        ORDER BY count(*) DESC LIMIT 1)
     GROUP BY licence_expires ORDER BY n DESC LIMIT 1`, [fleet]);
  /* One date on more than half of ONE CHANNEL's dated rows is a default, not a
     coincidence — and `with_date` counts every channel, so the share has to be
     measured against the channel the mode came from rather than against the
     fleet. */
  const [dateScope] = await q(
    `SELECT count(*)::int AS in_channel FROM driver_compliance
      WHERE licence_expires IS NOT NULL AND ($1::text IS NULL OR fleet_id = $1)
        AND platform = (SELECT platform FROM driver_compliance
                         WHERE licence_expires IS NOT NULL
                           AND ($1::text IS NULL OR fleet_id = $1)
                         GROUP BY platform, licence_expires
                         ORDER BY count(*) DESC LIMIT 1)`, [fleet]);
  const share = mode && dateScope?.in_channel ? mode.n / dateScope.in_channel : 0;
  const placeholder = share >= 0.5 && mode.n >= 5;
  const ph = placeholder ? mode.licence_expires : null;
  /* THE NUMBER IS A DEFAULT TOO, and nothing had ever said so.
     ──────────────────────────────────────────────────────────────────────
     This route already counted distinct_numbers in the query above and threw
     the answer away. Measured on production 2026-09-04: of 289 compliance
     rows, 195 carry no licence number at all and every one of the other 94
     carries the identical string "123456" — the same 94 rows whose expiry is
     the source's 2026-01-01 default. The page marked the DATE as "a default,
     not a date" and printed the number beside it as though it were a licence,
     so a reader checking a driver's papers had a number to read out that
     belongs to nobody.

     Detected the same way and for the same reason: one value on more than half
     the rows that have one is a default, not a coincidence. Five is the floor
     so a two-driver fleet whose people genuinely share nothing cannot trip
     it. */
  const [numMode] = await q(
    `SELECT licence_no, count(*)::int n,
            (SELECT count(*)::int FROM driver_compliance
              WHERE coalesce(btrim(licence_no), '') <> ''
                AND ($1::text IS NULL OR fleet_id = $1)) AS with_number,
            (SELECT count(DISTINCT licence_no)::int FROM driver_compliance
              WHERE coalesce(btrim(licence_no), '') <> ''
                AND ($1::text IS NULL OR fleet_id = $1)) AS distinct_numbers
     FROM driver_compliance
     WHERE coalesce(btrim(licence_no), '') <> '' AND ($1::text IS NULL OR fleet_id = $1)
       /* Per channel, for the same reason and with the same arithmetic as the
          date above: 94 identical numbers among 94 are a default, and 94 among
          239 once a second channel files real ones would read as a coincidence
          — leaving the string "123456" printed beside 94 people as a licence. */
       AND platform = (SELECT platform FROM driver_compliance
                        WHERE coalesce(btrim(licence_no), '') <> ''
                          AND ($1::text IS NULL OR fleet_id = $1)
                        GROUP BY platform, licence_no
                        ORDER BY count(*) DESC LIMIT 1)
     GROUP BY licence_no ORDER BY n DESC LIMIT 1`, [fleet]);
  const [numScope] = await q(
    `SELECT count(*)::int AS in_channel FROM driver_compliance
      WHERE coalesce(btrim(licence_no), '') <> '' AND ($1::text IS NULL OR fleet_id = $1)
        AND platform = (SELECT platform FROM driver_compliance
                         WHERE coalesce(btrim(licence_no), '') <> ''
                           AND ($1::text IS NULL OR fleet_id = $1)
                         GROUP BY platform, licence_no
                         ORDER BY count(*) DESC LIMIT 1)`, [fleet]);
  const numShare = numMode && numScope?.in_channel ? numMode.n / numScope.in_channel : 0;
  const numPlaceholder = numShare >= 0.5 && numMode.n >= 5;
  const phNum = numPlaceholder ? numMode.licence_no : null;
  /* The list, ordered so the placeholder rows are not the first thing a reader
     sees. 77 of the live rows carry the identical never-filled-in date, and
     ordering by licence_expires ASC put every one of them at the top of a page
     whose job is to show whose licence lapses next — 77 rows of a data-quality
     artefact above the driver who actually stops working on Thursday. They are
     still here, at the end, flagged, because a licence nobody has entered is
     its own to-do.

     Each row says whether its own date is the placeholder, so the front end
     can render it as "not filled in" rather than as a red EXPIRED pill — the
     toolbar said "77 with an expired licence" while this endpoint's own
     totals said expired: 0. */
  const rows = await q(
    `WITH life AS (
       /* driver_lifetime folded to one row per NAME, so a person holding three
          platform accounts is one answer rather than three. max() for the last
          day and sum() for the count is what "this person's driving" means when
          the accounts belong to one human. */
       SELECT ${CANON_NAME('driver_name')} AS nk,
              max(last_ever) AS last_ever,
              sum(lifetime)::int AS lifetime
         FROM driver_lifetime
        WHERE coalesce(btrim(driver_name), '') <> ''
        GROUP BY 1
     )
     SELECT platform, c.driver_ext_id, full_name, phone, email, picture_url,
            licence_no, licence_expires,
            /* The one government identity number this fleet actually holds.
               ─────────────────────────────────────────────────────────────
               src/sources/hotel.js:267 is the only writer of it in the whole
               collector, and it fills 132 rows with real values. This page —
               whose entire subject is driver documents — did not select the
               column, so the only place an Emirates ID had ever appeared was
               the desktop driver profile, one person at a time.

               Uber cannot supply one: probed on 2026-09-04, emiratesId,
               nationalId, passportNumber and licenseNumber are all named
               absent on every parent type it exposes, and inside the
               ComplianceInfo it does answer with, DriverDocument carries
               status and expiresAt and no number of any kind. Bolt and Yango
               write no compliance record at all. So an absence here is a fact
               about which CHANNEL onboarded the person, never about the
               person, and the response says so rather than leaving a page to
               imply a missing document. */
            emirates_id,
            c.fleet_id,
            (licence_expires - (now() AT TIME ZONE 'Asia/Dubai')::date) AS days_left, state, suspension_reason, rating,
            /* IS THIS PERSON STILL DRIVING?
               ─────────────────────────────────────────────────────────────
               The single most consequential sentence this product prints is
               "licence expired — stand down until renewed", and this list gave
               a reader no way to tell an expiry that matters from one that does
               not. All 132 rows on production read state 'offline' — the hotel
               channel's own word for every account it holds, whether the person
               drove yesterday or has never driven at all — and 243 days past
               expiry on somebody idle since spring is a filing job, while the
               same row on somebody who worked last night is a car to take off
               the road this morning.

               driver_lifetime is the precomputed answer (sql/schema_v29.sql),
               keyed on the SYNTHESISED key — the platform id where there is
               one, the folded name where there is not — so a hotel account is
               matched by its id when the trips carry it and by the person's
               name when they do not. That second branch is the one that
               matters here: this roster's compliance rows are a hotel
               channel's and much of its work is filed under Uber ids. */
            coalesce(li.last_ever, lf.last_ever) AS last_ever,
            coalesce(li.lifetime, lf.lifetime)   AS lifetime_trips,
            (li.driver_ext_id IS NULL AND lf.nk IS NOT NULL) AS activity_by_name,
            ((now() AT TIME ZONE 'Asia/Dubai')::date - (coalesce(li.last_ever, lf.last_ever)
                              AT TIME ZONE 'Asia/Dubai')::date) AS days_since_last_trip,
            ($1::text IS NOT NULL
             AND to_char(licence_expires,'YYYY-MM-DD') = $1) AS licence_placeholder,
            ($3::text IS NOT NULL AND btrim(licence_no) = $3) AS licence_no_placeholder,
            -- A licence expiring in six days is a CAR that stops earning in six
            -- days. The row named the person and left the asset to be worked
            -- out by hand, which is the difference between a list and a plan.
            ${vehicleLatest('c.driver_ext_id')} AS vehicle
     FROM driver_compliance c
     /* Two joins, not one OR'd join: an OR that can match a row keyed by id
        AND a row keyed by name duplicates the compliance row, which on a page
        headed "whose licence lapses next" would list one person twice.

        The id match is exact and wins. The name fold is the fall-back and is
        the branch that matters on this fleet: these compliance rows come from
        the hotel channel and much of the same people's driving is filed under
        Uber ids, so the id never matches for them. Two different people who
        share a name merge — this roster does that — and the page says so
        rather than letting the number imply otherwise. */
     LEFT JOIN driver_lifetime li ON li.driver_ext_id = nullif(btrim(c.driver_ext_id), '')
     LEFT JOIN life lf ON lf.nk = ${CANON_NAME('c.full_name')}
     WHERE ($2::text IS NULL OR c.fleet_id = $2)
     ORDER BY ($1::text IS NOT NULL
               AND to_char(licence_expires,'YYYY-MM-DD') = $1) ASC,
              licence_expires ASC NULLS LAST LIMIT ${COMPLIANCE_LIMIT + 1}`, [ph, fleet, phNum]);
  /* One more than the cap, so the page can tell "all of them" from "the first
     N of them" — and it throws rather than serving the difference silently.
     ─────────────────────────────────────────────────────────────────────────
     The LIMIT was 300 over a table holding 289 rows. The Yango roster pull
     writes 145 more, so this route would have begun serving 300 of 434 with
     nothing saying so — and the rows it drops are the ones it sorts LAST.
     NULLS LAST puts every record with no licence date at the end, which is
     exactly the population the tile above it counts as "licences that cannot
     be checked at all": the page would have named a number and then not shown
     you those people. A 500 an operator can report beats that. */
  if (rows.length > COMPLIANCE_LIMIT) {
    throw new Error(`the compliance roster hit its ${COMPLIANCE_LIMIT}-row cap, so this would `
      + 'serve part of a roster under a page that counts all of it — raise COMPLIANCE_LIMIT in '
      + 'api/server.js, or give this route a paged shape');
  }
  /* Counted in the database, excluding the placeholder date, rather than by
     filtering the 300 rows the page happened to receive. "Driver licences
     expired — stand down until renewed" is the single most consequential
     sentence this product prints, and it was a .filter().length over a capped
     list. */
  const [t] = await q(
    `SELECT count(*)::int total,
            count(*) FILTER (WHERE licence_expires IS NOT NULL)::int with_date,
            count(*) FILTER (WHERE licence_expires IS NOT NULL
                               AND ($1::text IS NULL OR to_char(licence_expires,'YYYY-MM-DD') <> $1)
                               AND licence_expires < (now() AT TIME ZONE 'Asia/Dubai')::date)::int expired,
            count(*) FILTER (WHERE licence_expires IS NOT NULL
                               AND ($1::text IS NULL OR to_char(licence_expires,'YYYY-MM-DD') <> $1)
                               AND licence_expires >= (now() AT TIME ZONE 'Asia/Dubai')::date
                               AND licence_expires <= (now() AT TIME ZONE 'Asia/Dubai')::date + 45)::int within_45,
            count(*) FILTER (WHERE licence_expires IS NOT NULL
                               AND $1::text IS NOT NULL
                               AND to_char(licence_expires,'YYYY-MM-DD') = $1)::int placeholder,
            count(*) FILTER (WHERE licence_expires IS NULL)::int no_date_at_all,
            /* Coverage for the identity number, and the channels behind it, so
               the page states a fact about the sources rather than a count a
               reader would read as missing paperwork. */
            count(*) FILTER (WHERE coalesce(btrim(emirates_id), '') <> '')::int with_emirates_id,
            count(*) FILTER (WHERE coalesce(btrim(licence_no), '') <> '')::int with_number,
            count(*) FILTER (WHERE $3::text IS NOT NULL
                               AND btrim(licence_no) = $3)::int placeholder_numbers,
            count(*) FILTER (WHERE coalesce(btrim(licence_no), '') <> ''
                               AND ($3::text IS NULL OR btrim(licence_no) <> $3))::int real_numbers
     FROM driver_compliance WHERE ($2::text IS NULL OR fleet_id = $2)`, [ph, fleet, phNum]);
  const idBy = await q(
    `SELECT platform, count(*) FILTER (WHERE coalesce(btrim(emirates_id), '') <> '')::int n,
            count(*)::int of_n
     FROM driver_compliance WHERE ($1::text IS NULL OR fleet_id = $1)
     GROUP BY 1 HAVING count(*) > 0 ORDER BY 2 DESC`, [fleet]);
  /* The columns a caller with no admin token does not receive.
     ──────────────────────────────────────────────────────────────────────
     Dropped here rather than left out of the SELECT, because the query needs
     both of them: licence_no_placeholder is `btrim(licence_no) = $3`, and the
     placeholder detection that makes this page honest about its own data is
     computed FROM the numbers. So they are read, used, and then not sent — the
     same shape as `raw`, which is stored whole and redacted at the boundary
     (api/redact.js). */
  /* IDENTITY_DOCS, stripIdentity and withheldNote all come from api/redact.js
     rather than being spelled out here. They used to be local to this route,
     and /api/driver/profile — which selects the same two columns for one
     person — kept serving them to an anonymous GET for exactly as long as the
     definition lived in one file and not the other. */
  /* Our own address for the photograph, never Uber's twelve-hour signed one.
     One key-only read over the ids already in hand — no image bytes. */
  const heldPhotos = new Map((await q(
    `SELECT platform, driver_ext_id FROM driver_photo WHERE driver_ext_id = ANY($1)`,
    [rows.map((r) => r.driver_ext_id).filter(Boolean)]))
    /* id -> the platform the BYTES are under, not the platform of the
       compliance row. See withPhotos in api/redact.js. */
    .map((r) => [r.driver_ext_id, r.platform]));
  /* And why, for the ones we hold nothing for. One more key-only read over the
     ids already in hand — see sql/schema_v64.sql for why the two absences must
     not render the same. */
  const missedPhotos = new Map((await q(
    `SELECT driver_ext_id, reason FROM driver_photo_miss WHERE driver_ext_id = ANY($1)`,
    [rows.map((r) => r.driver_ext_id).filter(Boolean)]))
    .map((r) => [r.driver_ext_id, r.reason]));
  /* WHICH DOCUMENTS THIS PERSON ACTUALLY HAS, counted before the values go.
     ─────────────────────────────────────────────────────────────────────
     identity_withheld below names the COLUMNS that were removed, and it is
     the same list for every row — so the page rendered the word "withheld"
     in all 289 Licence cells and all 289 Emirates ID cells. Measured on
     production: 123 rows carry an Emirates ID and 94 a licence number. For
     the other 166 and 195 the page was stating that this product is holding
     back a document it does not have, which is the same confusion between
     "never sent" and "not shown" the withheld caption was introduced to fix,
     pointing the other way.

     /api/driver/profile has answered this per person since the day the gate
     closed (identity_held, api/driver_routes.js); the roster never gained the
     equivalent. This is it: computed from the untouched rows, so it says what
     the record holds and never what the value is. */
  const heldDocs = new Map(rows.map((r) => [r,
    IDENTITY_DOCS.filter((c) => String(r[c] ?? '').trim() !== '')]));
  const drivers = withPhotos(stripIdentity(rows, admin), heldPhotos, missedPhotos)
    .map((d, i) => ({ ...d, identity_held: admin ? null : heldDocs.get(rows[i]) }));

  /* ── ONE ROW PER HUMAN, AND THE DOCUMENTS OF EACH OF THEIR RECORDS ──────
     ═══════════════════════════════════════════════════════════════════════
     THE DEFECT. This route returns one row per driver_compliance record —
     an ACCOUNT — and the page above it counted those rows and called them
     drivers. Measured on production 2026-09-21: 810 platform accounts belong
     to ~349 people, this route answered 437 rows, and the banner read "140
     drivers cannot legally work — the licence has expired". Every other
     surface in the product had by then moved onto the person spine, so this
     page was the last one still disagreeing with all of them — and it is the
     page whose sentence is the most consequential one this product prints.

     A man with a hotel record and an Uber record was two of that 140. If his
     hotel licence has lapsed and his Uber one has not, he is ONE person who
     cannot legally work, and which of his two records carries the lapsed
     paper is a filing question, not a second human being.

     ── WHY `drivers` IS STILL HERE, UNCHANGED ─────────────────────────────
     `people` is added beside it rather than replacing it. The account rows
     are the EVIDENCE the person rows are built from — "which record carries
     which paper" is the whole point of the grouping, and it cannot be
     answered from a list that has already been folded. They are also read by
     test/server_redaction.test.mjs, test/driver_photo.test.mjs and
     test/held_fields.test.mjs, each pinning a different property of the
     account row. Renaming the key would have moved those three assertions
     onto a shape they were not written about.

     `counts` below names each population in words, so no reader of this
     response can mistake one for the other again.

     ── THE ACCOUNT OBJECTS ARE SHARED, NOT PROJECTED ──────────────────────
     `accounts` holds the SAME objects `drivers` does — the ones that have
     already been through stripIdentity() and withPhotos(). A projection here
     would be a second place where a withheld column could be re-introduced by
     somebody adding a field, which is exactly the two-definitions failure
     api/redact.js's header records: /api/driver/profile went on serving
     784-1977-5137316-4 to an anonymous GET for as long as the identity-doc
     list lived in two files. One redaction boundary, referenced twice.

     ── COUNTED IN JS, WHICH IS SAFE *HERE* AND NOWHERE NEAR A CAP ─────────
     The tiles on this page were once a .filter().length over a capped list
     and the comment above `t` says never to do it again. This is allowed to,
     for one reason that must stay true: the row query asks for
     COMPLIANCE_LIMIT + 1 and THROWS when it gets it, so `rows` is either the
     entire roster or a 500 nobody can mistake for an answer. A person-level
     count cannot be done in SQL anyway — the spine lives in a Map this
     process just read — so the alternative is not a better count, it is no
     count at all. If the cap ever gains a paging shape, these totals have to
     move with it. */
  const spine = await personMap(q);
  /* A DATE COMES BACK AS A JS Date, AND String(thatDate).slice(0, 10) IS
     "Thu Jan 01". The mode query above uses to_char for exactly this and its
     comment calls it the third place in this codebase the same slice has been
     wrong; this would have been the fourth. Read off the LOCAL components,
     because node-postgres parses a DATE to local midnight — toISOString()
     under TZ=Asia/Dubai turns 2026-01-01 into 2025-12-31, which is the
     off-by-one test/hotel_licence_date.test.mjs exists to catch. */
  const pad2 = (n) => String(n).padStart(2, '0');
  /* THE NON-Date BRANCH MATCHES A SHAPE RATHER THAN CUTTING TEN CHARACTERS.
     ─────────────────────────────────────────────────────────────────────
     node-postgres returns a DATE as a Date under this pool's parser, so the
     branch below only runs where the driver handed back a string — and the
     first ten characters of a date-shaped string are the date. But that was
     written as String(v).slice(0, 10), which test/server_day_keys.test.mjs
     bans OUTRIGHT in the mounted region, and rightly: the guard is a regex
     over source text, it cannot see the `instanceof Date` arm protecting it,
     and the whole reason it exists is that this exact slice has been wrong
     three times in this file. A guard relaxed to admit a safe instance is a
     guard that admits the next unsafe one.
     Matching the shape is also the better code. A slice returns ten
     characters of WHATEVER it was given — "Thu Jan 01" from a Date, or ten
     characters of a sentence — whereas this returns the date where there is
     one and null where there is not, which the callers below already render
     as absent-with-a-reason rather than as a day that never existed. */
  const dayOf = (v) => {
    if (v == null) return null;
    if (v instanceof Date) return `${v.getFullYear()}-${pad2(v.getMonth() + 1)}-${pad2(v.getDate())}`;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? m[0] : null;
  };
  /* A REAL expiry: one this product would be willing to act on. Not null, and
     not the source's own never-filled-in default — the 94 rows carrying
     2026-01-01 are a data-quality problem and counting them as expiries is
     how this page once told 77 people to stand down while the insight engine,
     running the same check, refused to accuse any of them. */
  const realDate = (r) => r.licence_expires != null && !r.licence_placeholder;
  const daysLeftOf = (r) => {
    const n = Number(r.days_left);
    return Number.isFinite(n) ? n : null;
  };
  const groups = new Map();
  rows.forEach((raw, i) => {
    const pid = spine.byAccount.get(raw.driver_ext_id) ?? null;
    /* An account the spine has not placed stands ALONE, under its own key, and
       says so. It must not be silently folded onto a name — that is the rule
       CLAUDE.md states and the one `byName` broke for 92 of the directory's
       347 rows, nine of them contradicted by different phone numbers. And it
       must not be dropped either: a licence nobody has attached to a person is
       still a licence that expires. */
    const key = pid == null ? `account:${raw.platform}\u0000${raw.driver_ext_id}` : `person:${pid}`;
    if (!groups.has(key)) {
      const p = pid == null ? null : spine.person.get(pid);
      groups.set(key, {
        person_id: pid,
        /* The spine's name when it has one, because it is the name every
           other surface prints for this human; the record's own filed name
           otherwise. The two differ constantly — "MUHAMMAD KHALIFA AFZAL
           KHALID" on the hotel roster against "Muhammad Khalid" on Uber. */
        name: p?.name || raw.full_name || null,
        /* The account this person OPENS at. personMap picks one per person by
           the same rule /api/ledger/exposure uses — lowest platform, then
           lowest id — so a person opens the same page from every surface in
           the product. It may be an account with no compliance record, which
           is correct: /api/driver/profile resolves all of a person's ids. */
        driver_ext_id: p?.ext_id || raw.driver_ext_id,
        platform: p?.platform || raw.platform,
        person_placed: pid != null,
        accounts: [],
        raws: [],
        hr: [],
        hr_only: false,
      });
    }
    const g = groups.get(key);
    g.accounts.push(drivers[i]);
    /* The UNREDACTED row, kept only inside this function and never put on a
       person object: the conflict check below compares withheld values and
       reports only that they differ. The emitted row is built field by field
       out of `out` further down, so `raws` has no route to the response —
       and test/compliance_person.test.mjs sweeps the serialised body for the
       withheld values rather than trusting that. */
    g.raws.push(raw);
  });

  /* ── HR'S DOCUMENTS, ATTACHED TO THE PERSON THEY BELONG TO ──────────────
     ═══════════════════════════════════════════════════════════════════════
     The operator's HR roster export is the only source this product has for
     passport, Emirates ID, visa and RTA-permit expiry, and a second licence
     expiry beside the platforms'. Measured on the 2026-09-23 export: this
     route said 88 people could not legally drive, every one of them on
     Yango's licence date, and for the 32 of them on HR's list HR says the
     licence is valid — 34 of Yango's 59 dates were about five years older
     than HR's, renewals Yango never picked up.

     Each HR person on the LATEST export is attached through the accounts
     their row matched (by platform id, else phone — never by name; see
     api/hr_roster.js): to the spine person those accounts belong to, or to
     the unplaced account row. An HR person whose accounts have no compliance
     record at all still gets a row — they are an employee whose papers
     expire — and one who matched no account at all is marked hr_only rather
     than being counted as an unplaced ACCOUNT, which they are not.

     What comes across is expiry dates and whether a number is on file.
     hrForCompliance() never selects a document number, so none can reach
     this response by any path. */
  const hrRoster = await hrForCompliance(q);
  for (const e of hrRoster.people) {
    if (fleet && e.fleet_id !== fleet) continue;
    const keys = [...new Set(e.accounts.map((a) => {
      const pid = spine.byAccount.get(a.ext_id);
      return pid != null ? `person:${pid}` : `account:${a.platform}\u0000${a.ext_id}`;
    }))];
    let targets = keys.filter((k) => groups.has(k));
    if (!targets.length) {
      const k = keys[0] || `hr:${e.fleet_id}\u0000${e.employee_id}`;
      const pid = k.startsWith('person:') ? Number(k.slice(7)) : null;
      const p = pid == null ? null : spine.person.get(pid);
      groups.set(k, {
        person_id: pid,
        name: p?.name || e.name || null,
        driver_ext_id: p?.ext_id || e.accounts[0]?.ext_id || null,
        platform: p?.platform || e.accounts[0]?.platform || null,
        person_placed: pid != null,
        accounts: [],
        raws: [],
        hr: [],
        hr_only: e.accounts.length === 0,
      });
      targets = [k];
    }
    for (const k of targets) groups.get(k).hr.push(e);
  }
  /* …and a paper a person typed for somebody HR's list does not hold
     (api/papers_of_people.js). Where HR does hold him, the later of the two
     dates is in the HR row above already. */
  for (const t of hrRoster.typed_only) {
    const k = `person:${t.person_id}`;
    if (!groups.has(k)) {
      const p = spine.person.get(t.person_id);
      /* Which fleet he is of is known only from a record he does not have. */
      if (!p || fleet) continue;
      groups.set(k, { person_id: t.person_id, name: p.name || null, driver_ext_id: p.ext_id || null, platform: p.platform || null,
        person_placed: true, accounts: [], raws: [], hr: [], hr_only: false });
    }
    groups.get(k).typed = t;
  }

  /* Two accounts of one person disagreeing about a document is either a filing
     error or evidence the merge was wrong, and this page is where it should
     surface rather than being silently resolved by whichever row sorted first.

     COMPARED SERVER-SIDE, REPORTED AS A DIFFERENCE, NEVER AS VALUES. Licence
     numbers and Emirates IDs are withheld from an anonymous caller by
     stripIdentity(), and "they differ" is a fact about the records that needs
     none of the digits to state. The conflict entry names the accounts and
     the count of distinct values; the values themselves never leave, for an
     administrator either, because the account rows already carry them where
     an administrator is entitled to see them.

     THE PLACEHOLDERS ARE NOT COMPARED. Every licence number the hotel channel
     files is the identical string and every date it files is 2026-01-01, so
     comparing a real number against the channel's default would raise a
     conflict on very nearly every person holding one hotel account and one
     of anything else — 94 accusations of a wrong merge, none of them evidence
     of anything but an unfilled field. They are excluded and COUNTED, so the
     page can say a comparison was not possible rather than implying it passed:
     that distinction is the whole house rule. */
  const conflictsOf = (raws) => {
    const out = [];
    const cmp = (field, value, placeholder) => {
      const usable = raws.filter((r) => !placeholder(r) && String(value(r) ?? '').trim() !== '');
      const skipped = raws.length - usable.length;
      const distinct = new Set(usable.map((r) => String(value(r)).trim()));
      if (distinct.size > 1) {
        out.push({
          field,
          distinct: distinct.size,
          /* WHICH records disagree, so an operator has somewhere to go. */
          accounts: usable.map((r) => ({ platform: r.platform, driver_ext_id: r.driver_ext_id })),
          not_compared: skipped,
        });
      }
    };
    cmp('licence_no', (r) => r.licence_no, (r) => Boolean(r.licence_no_placeholder));
    cmp('emirates_id', (r) => r.emirates_id, () => false);
    /* The expiry is compared on days_left rather than on the date, because
       days_left is one subtraction from the same date on the same day: two
       records differ in expiry exactly when they differ here, and no date
       parsing — the thing that has been wrong three times in this file — is
       needed to find out. The DATES are not withheld, so the page can read
       them straight off the accounts this entry names. */
    cmp('licence_expires', (r) => daysLeftOf(r), (r) => !realDate(r));
    return out;
  };

  const people = [...groups.values()].map((g) => {
    const dated = g.raws.filter((r) => realDate(r) && daysLeftOf(r) != null);
    /* The SOONEST real expiry across every record this person holds — which
       is what "this person cannot legally work" means for a human being, as
       against for a filing cabinet. One lapsed licence stands the person down
       whichever of their records carries it. */
    const worst = dated.reduce(
      (best, r) => (best == null || daysLeftOf(r) < daysLeftOf(best) ? r : best), null);
    /* HR FIRST. The operator's decision (2026-09-23): where HR's roster
       carries a licence expiry for this person, that is the date this page and
       every figure on it use. The platform's date is KEPT, beside it, and a
       difference is reported as a disagreement — never silently dropped, since
       a Yango date newer than HR's would be HR's filing falling behind, and
       that is worth seeing too. The soonest HR date wins when two HR rows
       attach to one person, for the same reason the soonest platform date
       does: one lapsed licence stands the person down. */
    const hrLic = [...g.hr, ...(g.typed ? [g.typed] : [])].filter((e) => e.documents.licence.expires)
      .sort((a, b) => a.documents.licence.days_left - b.documents.licence.days_left)[0] || null;
    const platformDays = worst ? daysLeftOf(worst) : null;
    const daysLeft = hrLic ? hrLic.documents.licence.days_left : platformDays;
    /* ABSENT WITH A REASON, AND THE REASON IS THE TRUE ONE. A person with no
       checkable date is not valid, is not expired, and is certainly not zero
       days from expiry. The three ways they can get here are different facts
       about different things and the page renders them differently, so they
       are distinguished here rather than collapsed into "unknown". */
    const phAcc = g.raws.filter((r) => r.licence_placeholder).length;
    const noDateAcc = g.raws.filter((r) => r.licence_expires == null).length;
    const status = daysLeft == null ? 'unknown'
      : daysLeft < 0 ? 'expired'
        : daysLeft <= 45 ? 'expiring' : 'valid';
    /* Three ways to be unanswerable, and they are three different sentences.
       A person holding one defaulted record and one blank one is described by
       neither single-cause wording, and this roster has both kinds on the same
       people: 94 accounts carry the default date and 195 carry none at all. */
    const unknownReason = daysLeft != null ? null
      : g.hr.length && !g.raws.length
        ? 'HR’s roster carries no licence expiry for this person and no platform record of '
          + 'theirs is on file, so whether their licence is valid cannot be answered'
      : phAcc && noDateAcc
        ? `of this person’s ${g.raws.length} records, ${phAcc} carry the value this source `
          + `writes when the field was never filled in and ${noDateAcc} carry no date at all, `
          + 'so not one of them is an expiry'
        : phAcc
          ? 'every licence date on this person’s records is the value this source writes '
            + 'when the field was never filled in, so none of them is an expiry'
          : 'no channel that onboarded this person publishes a licence expiry date, so whether '
            + 'their licence is valid cannot be answered from what we hold';
    const conflicts = conflictsOf(g.raws);
    /* Is this person still driving? The most recent trip across ALL of their
       records, because "idle since spring" and "drove last night" is the
       difference between a filing job and a car to take off the road this
       morning — and the answer is a property of the human, not of whichever
       account the trips happened to be filed under. */
    const lastEver = g.raws.map((r) => r.last_ever).filter(Boolean)
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null;
    const trips = g.raws.reduce((n, r) => n + (Number(r.lifetime_trips) || 0), 0);
    /* Number(null) is 0. A person matched to his bookings by name carries no
       days at all, so the page said "0d ago" and "drove this week" beside
       somebody whose last booking was a year old (13 people, UI audit
       2026-12-20, compliance 1). No answer is null, never "today". Proved by
       taking the null test out: test/papers_due.test.mjs, "no days is not
       today", fails with 0. */
    const sinceLast = g.raws.map((r) => (r.days_since_last_trip == null ? NaN : Number(r.days_since_last_trip)))
      .filter((n) => Number.isFinite(n)).sort((a, b) => a - b)[0] ?? null;
    const out = {
      person_id: g.person_id,
      name: g.name,
      driver_ext_id: g.driver_ext_id,
      platform: g.platform,
      /* False means "the spine has not placed this account on anybody yet",
         which is a different row from a person of one account — and the page
         must not present it as a headcount of one. */
      person_placed: g.person_placed,
      accounts: g.accounts,
      account_count: g.accounts.length,
      platforms: [...new Set(g.accounts.map((a) => a.platform).filter(Boolean))].sort(),
      fleets: [...new Set(g.accounts.map((a) => a.fleet_id).filter(Boolean))].sort(),
      /* Contact details, from whichever of the person's records carries them.
         Not redacted, here as everywhere — see "what stays, and why" in
         api/redact.js. */
      phone: g.accounts.map((a) => a.phone).find(Boolean) || null,
      email: g.accounts.map((a) => a.email).find(Boolean) || null,
      picture_url: g.accounts.map((a) => a.picture_url).find(Boolean) || null,
      licence_status: status,
      days_left: daysLeft,
      licence_expires: hrLic ? hrLic.documents.licence.expires
        : worst ? dayOf(worst.licence_expires) : null,
      /* WHERE the date this row is headed by came from: 'hr' when HR's roster
         carries one (it wins), 'typed' when a person typed a later one from the
         renewed licence, 'platform' otherwise, null when nobody does. */
      licence_source: hrLic ? (hrLic.documents.licence.source === 'typed' ? 'typed' : 'hr') : worst ? 'platform' : null,
      ...(hrLic?.documents.licence.source === 'typed' ? { licence_typed: { ...hrLic.documents.licence.typed, hr_expires: hrLic.documents.licence.hr_expires, hr_disagrees: hrLic.documents.licence.hr_disagrees } } : {}),
      /* WHICH record carries the expiry this row is headed by. A person row
         that says "expired 247 days ago" and does not say which of three
         records says so gives an operator nothing to act on. With HR's date
         leading, the HR row is named in `hr` and this stays the platform's
         soonest record — the one the disagreement below is with. */
      soonest_account: worst
        ? { platform: worst.platform, driver_ext_id: worst.driver_ext_id } : null,
      /* The platform's own soonest real date, KEPT whoever leads. */
      platform_licence_expires: worst ? dayOf(worst.licence_expires) : null,
      platform_days_left: platformDays,
      /* HR and the platform on different days. Reported, never resolved here:
         the page shows both. */
      licence_disagreement: hrLic && worst
        && dayOf(worst.licence_expires) !== hrLic.documents.licence.expires
        ? { hr_expires: hrLic.documents.licence.expires,
          platform_expires: dayOf(worst.licence_expires),
          platform: worst.platform, driver_ext_id: worst.driver_ext_id,
          days_apart: hrLic.documents.licence.days_left - platformDays }
        : null,
      /* HR's own record of this person: which employee, HR's compliance label
         (HR's word, shown as HR's), and every document's expiry with whether a
         number is on file. Never a number. */
      hr: g.hr.length ? {
        fleet_id: g.hr[0].fleet_id, employee_id: g.hr[0].employee_id, name: g.hr[0].name,
        hr_compliance_status: g.hr[0].hr_compliance_status,
        export_date: hrRoster.latest?.export_date || null,
        documents: g.hr[0].documents,
        employees: g.hr.length,
      } : null,
      hr_only: g.hr_only,
      ...(g.typed ? { typed_documents: g.typed.documents } : {}),
      licence_unknown_reason: unknownReason,
      /* Records carrying the source's default date, counted per person: the
         page states this rather than counting them as expiries. */
      placeholder_accounts: phAcc,
      no_date_accounts: noDateAcc,
      dated_accounts: dated.length,
      conflicts,
      conflict_fields: conflicts.map((c) => c.field),
      vehicle: g.accounts.map((a) => a.vehicle).find((v) => v && v.plate) || null,
      state: g.accounts.map((a) => a.state).find((s) => /suspend|deact/i.test(s || ''))
        || g.accounts.map((a) => a.state).find(Boolean) || null,
      suspension_reason: g.accounts.map((a) => a.suspension_reason).find(Boolean) || null,
      last_ever: lastEver,
      lifetime_trips: g.raws.some((r) => r.lifetime_trips != null) ? trips : null,
      days_since_last_trip: sinceLast,
      activity_by_name: g.raws.some((r) => r.activity_by_name),
    };
    return out;
  });
  /* Soonest first, and the people nobody can check at the END — the same
     ordering rule the account list above follows and for the same reason: a
     page whose job is "whose licence lapses next" must not open on rows that
     mean "this field was never filled in". */
  const RANK = { expired: 0, expiring: 1, valid: 2, unknown: 3 };
  people.sort((a, b) => (RANK[a.licence_status] - RANK[b.licence_status])
    || ((a.days_left ?? Infinity) - (b.days_left ?? Infinity))
    || String(a.name || '').localeCompare(String(b.name || '')));

  const placed = people.filter((p) => p.person_placed).length;
  /* An HR row that matched no platform account is a PERSON with no account,
     not an account with no person — counting it as an "unplaced account"
     would put a false noun on it. They are counted separately (hr_only). */
  const hrOnly = people.filter((p) => p.hr_only).length;
  const unplaced = people.length - placed - hrOnly;
  /* WHAT THIS COUNT IS A COUNT OF, said in the response rather than left for a
     page to assume. Four states, because they are four different answers:

       spine        every account on this roster belongs to a reviewed person
       spine-partial some do and some do not; the total is people plus the
                    accounts nobody has placed yet, and the page says so
       unplaced     the spine read fine and has placed NONE of these accounts,
                    which is what a roster looks like before src/persons.js has
                    run once — the count is a count of accounts and claiming
                    otherwise would re-ship the exact defect this change fixes
       unreadable   the query threw. personMap's own contract is that `ok` is
                    false ONLY then, and that it must never be read as "nobody
                    is anybody" — so the page renders the headcount ABSENT WITH
                    A REASON rather than falling back to counting rows. */
  const personBasis = !spine.ok ? 'unreadable'
    : placed === 0 && people.length - hrOnly > 0 ? 'unplaced'
      : unplaced > 0 ? 'spine-partial' : 'spine';
  const personBasisNote = {
    spine: 'One row per person, from the reviewed person spine — the same table the driver '
      + 'directory, the money ledger and every other surface in this product count.',
    'spine-partial': `${placed} of these rows are people the spine has placed; the other `
      + `${unplaced} are platform accounts it has not attached to anybody yet, shown one per row `
      + 'and marked. Until they are reviewed the total is people plus unplaced accounts, not a '
      + 'clean headcount.',
    unplaced: 'The person spine holds none of these accounts yet, so this list is one row per '
      + 'ACCOUNT and the count below is a count of records rather than of people. It becomes a '
      + 'headcount once the collector has run src/persons.js over this roster.',
    unreadable: 'The person spine could not be read on this request, so these rows could not be '
      + 'grouped into people at all: every row below is one platform account. This is a failure '
      + 'to measure, not a fleet of one-account drivers.',
  }[personBasis];
  /* The person-level totals the page's headline is drawn from. Named `people`
     so a tile built from them cannot be mistaken for one built from `totals`,
     which counts driver_compliance ROWS and always did. */
  const pt = {
    total: people.length,
    placed,
    unplaced_accounts: unplaced,
    expired: people.filter((p) => p.licence_status === 'expired').length,
    expiring_45: people.filter((p) => p.licence_status === 'expiring').length,
    valid: people.filter((p) => p.licence_status === 'valid').length,
    /* Not "valid" and not "expired": the people no date on file can answer
       for. Split, because "the source wrote its default" and "no channel
       publishes one at all" are facts about different things. */
    unknown: people.filter((p) => p.licence_status === 'unknown').length,
    placeholder_only: people.filter((p) => p.licence_status === 'unknown'
      && p.placeholder_accounts > 0).length,
    no_date_at_all: people.filter((p) => p.licence_status === 'unknown'
      && p.placeholder_accounts === 0).length,
    with_conflicts: people.filter((p) => p.conflicts.length > 0).length,
    multi_account: people.filter((p) => p.account_count > 1).length,
    accounts: people.reduce((n, p) => n + p.account_count, 0),
    /* HR's share of the answer, counted so the page can say how much of the
       headline rests on HR's date rather than a platform's. */
    hr_matched: people.filter((p) => p.hr).length,
    hr_only: hrOnly,
    licence_from_hr: people.filter((p) => p.licence_source === 'hr').length,
    licence_typed: people.filter((p) => p.licence_source === 'typed').length,
    licence_disagreements: people.filter((p) => p.licence_disagreement).length,
  };
  /* SAID, not merely absent. api/public/app.js rendered a missing licence
     number as an em-dash captioned "this channel publishes no licence number",
     which for a WITHHELD one is a false statement about the provider — exactly
     the confusion between "never sent" and "not shown" that this product
     exists to resolve. Two things fix it: the sentence goes into
     emirates_id_caveat and licence_no_caveat above the table, where a reader
     is already looking, and `identity_withheld` names the columns so the two
     cell renderers can caption a withheld blank differently from an empty one.
     Both, because a caveat above a table is not read by somebody hovering a
     cell in it. */
  /* The licence-number caveat, in three states rather than two. The page used
     to have "every number on this roster is the same default" or nothing; a
     withheld column needs a third sentence, and a withheld column that is ALSO
     entirely a default needs both facts, because the second one is what stops
     an operator from filing a data-quality bug about a redaction. The evidence
     — how many rows carry a number, how many distinct values they take —
     survives in every state; only the string itself is conditional. */
  const numbersHeld = t?.with_number ?? 0;
  const licenceNoCaveat = (() => {
    const isDefault = numPlaceholder
      ? `Every one of the ${numMode.n} licence numbers on this roster is the identical string`
        + `${admin ? ` "${numMode.licence_no}"` : ''} — ${numMode.distinct_numbers} distinct `
        + `${numMode.distinct_numbers === 1 ? 'value' : 'values'} across all of them. It is what `
        + 'this source writes when the field was never filled in, so no row here carries a licence '
        + 'number anybody could check.'
      : null;
    if (admin) return isDefault;
    if (!numbersHeld) return isDefault;
    return isDefault ? `${isDefault} ${withheldNote('numbers')}`
      : `${numbersHeld} of ${t.total} rows carry a licence number. ${withheldNote('numbers')}`;
  })();
  /* Same three states for the identity number. The unredacted half of this
     sentence is the one that matters most to a reader — a blank Emirates ID
     column is a fact about WHICH CHANNEL onboarded the person, since the hotel
     channel is the only one that reports one at all — so it is kept verbatim
     and the withholding is appended to it rather than replacing it. */
  const emiratesIdCaveat = (t?.with_emirates_id ?? 0) > 0
    ? `${t.with_emirates_id} of ${t.total} people carry an Emirates ID. Every one of them `
      + `comes from the ${idBy.filter((r) => r.n > 0).map((r) => r.platform).join(', ')} `
      + 'channel, which is the only one that reports one. Uber names the field absent on '
      /* "Yango files no compliance record at all" stopped being true on the
         deploy that pointed the collector at fleet-api.yango.tech: its
         driver-profiles/list carries a phone, a licence and a work status for
         145 drivers, and src/sources/yango.js writes them. Bolt still files
         none. The sentence is the only thing on this page that tells a reader
         what a blank MEANS, so leaving it would have made the page's one
         explanation the wrong one. */
      + 'every type it exposes; Bolt files no compliance record at all and Yango files one '
      + 'without an Emirates ID, so a '
      + 'blank here is about which channel onboarded the person, not about their documents.'
      + (admin ? '' : ` ${withheldNote('identity numbers')}`)
    /* Nothing was withheld in this state, so nothing is claimed to have been:
       the column really is empty for everybody, and saying otherwise would be
       the same lie in the other direction. */
    : 'No channel on this fleet reports an Emirates ID, so this column is empty for '
      + 'everyone — an absence about the sources, not about the drivers.';
  res.json({
    /* ACCOUNTS. One row per driver_compliance record, which is what this key
       has always held — see the grouping block above for why it stays. */
    drivers,
    /* PEOPLE. One row per human, each carrying its accounts' documents, and
       where each of their papers stands, decided here (api/driver_papers.js):
       the page of a role that is not shown the date counted no date as fine. */
    people: people.map((p) => ({ ...p, papers: driverPapers(p) })),
    papers_by_kind: countPapers(people.map((p) => ({ papers: driverPapers(p) }))),
    papers_warn_days: DRIVER_WARN_DAYS,
    people_totals: pt,
    person_basis: personBasis,
    person_basis_note: personBasisNote,
    /* Which HR export the HR columns come from, or why there are none. Absent
       with the true reason rather than an empty object: "no HR roster has
       been uploaded" and "HR lists nobody" are different facts. */
    hr_roster: hrRoster.latest ? {
      export_date: hrRoster.latest.export_date, upload_id: hrRoster.latest.upload_id,
      on_list: hrRoster.people.length, attached: pt.hr_matched, hr_only: pt.hr_only,
    } : null,
    hr_absent_reason: hrRoster.latest ? null : hrRoster.absent_reason,
    licence_precedence: 'Where HR’s roster carries a licence expiry for a person, that date is the '
      + 'one this page counts. A platform’s date that differs is kept beside it and reported as a '
      + 'disagreement, never dropped.',
    /* The spine's own view of the fleet, so a page can say when this roster
       covers only part of it — 437 of 810 accounts have a compliance record at
       all, and "349 people" is not "349 people with papers on file". */
    spine_counts: spine.ok ? spine.counts : null,
    /* WHAT EACH NUMBER ON THIS RESPONSE COUNTS, in words, at the top level.
       "How many drivers" had four answers on 2026-09-21 and none of them was
       a count of human beings; a response that carries two populations owes
       the reader a sentence saying which is which. */
    counts: {
      people: pt.total,
      accounts_on_this_roster: rows.length,
      accounts_on_the_spine: spine.ok ? spine.counts.accounts : null,
      note: 'people counts human beings from the reviewed person spine; '
        + 'accounts_on_this_roster counts driver_compliance records, which is what this page '
        + 'used to report as a driver count.',
    },
    /* Which columns were removed, named, so a page can caption the gap instead
       of implying the provider sent nothing. Empty for an administrator. */
    identity_withheld: admin ? [] : IDENTITY_DOCS,
    identity_withheld_reason: admin ? null : withheldNote('licence numbers and Emirates IDs'),
    totals: t,
    shown: rows.length,
    truncated: (t?.total ?? 0) > rows.length,
    fleet,
    placeholder_date: ph,
    placeholder_rows: placeholder ? mode.n : 0,
    rows_with_a_date: mode?.with_date ?? 0,
    /* The licence NUMBER's own placeholder, beside the date's. Two independent
       defaults on the same rows, and a page that flags one and prints the other
       is half honest. distinct_numbers is the evidence: 1 distinct value across
       94 rows is not a roster, it is a default.

       The detected default is by construction NOT anybody's licence number —
       a string repeated across 94 rows is what a source writes when the field
       was never filled in, which is the very reason it can be detected. It is
       still a licence number by name, and the rule this file follows is not
       "leak the ones that look harmless". An unauthenticated reader gets the
       COUNTS that make the caveat true and not the string itself. */
    placeholder_licence_no: admin ? phNum : null,
    placeholder_number_rows: numPlaceholder ? numMode.n : 0,
    distinct_licence_numbers: numMode?.distinct_numbers ?? 0,
    licence_no_caveat: licenceNoCaveat,
    /* Which channels answer an Emirates ID and which do not, in figures. A
       page that prints a blank identity column without this reads as a fleet
       that lost its paperwork. */
    emirates_id_by_platform: idBy,
    emirates_id_caveat: emiratesIdCaveat,
    caveat: placeholder
      ? `${mode.n} of ${mode.with_date} licence dates are the identical value `
        + `${mode.licence_expires}, which is what this source writes when the field `
        + 'was never filled in. They are a data-quality problem, not expired licences, and are counted '
        + 'separately below rather than as people who must not work.'
      : null,
  });
}));

/* The CURRENT target per platform and type, not the most recent thirty rows.
   Providers republish a recommendation every period, so a flat list ordered by
   period_end is a mixture of platforms at different depths of history — and the
   page prints "N of M targets are not being met" over it. With four platforms
   and three types republished monthly, thirty rows is under a year: M was the
   cap, the share it implies was wrong, and the same platform could appear
   several times with contradicting verdicts.

   DISTINCT ON gives exactly one row per (platform, type) — the live one — so
   the list IS the population and the sentence over it cannot be truncated.
   History is still in the table for anyone who wants it; this endpoint answers
   "what are we being asked for now". */
app.get('/api/recommendations', wrap(async (req, res) => {
  /* ONE FLEET'S RECOMMENDATIONS, for a reader whose access covers one fleet
     (api/access/one_fleet.js): platform_recommendation files each one under
     the fleet whose platform account it came from, so the newest per
     platform and type is that fleet's newest, the history count is that
     fleet's, and each row says its fleet so the shaper can check it ($1).
     Everyone else: the newest PER ACCOUNT, each row saying whose it is. One
     row per platform and type kept whichever of the two Uber accounts filed
     last and dropped the other without a word (audit, insights #13): 2 drivers
     listed where the newest week of the other account named 6. */
  const only = typeof req.query._fmfleet === 'string' && req.query._fmfleet ? req.query._fmfleet : null;
  const rows = await q(
    `SELECT DISTINCT ON (platform, rec_type, fleet_id)
            platform, rec_type, period_start, period_end, org_value, target_value,
            flagged_count, flagged, updated_at, fleet_id
     FROM platform_recommendation${only ? ' WHERE fleet_id = $1' : ''}
     ORDER BY platform, rec_type, fleet_id, period_end DESC NULLS LAST`, only ? [only] : []);
  const [n] = await q(`SELECT count(*)::int history FROM platform_recommendation${only ? ' WHERE fleet_id = $1' : ''}`,
    only ? [only] : []);
  res.json({ rows, shown: rows.length, truncated: false, history: n?.history ?? rows.length });
}));

// earnings components — tips are the interesting one; they never appear in the trip feed
/* Both of these read winDays(req), which is from/to and nothing else, so the
   platform and fleet chips the Finance page displays did nothing to either.
   #finance?platform=bolt rendered a tips tile and a components tree over a
   channel with no data at all, and &fleet=egari was byte-identical to
   &fleet=ecosine on a two-fleet operator. driver_earnings_component carries
   both columns (sql/schema_v5.sql:65,74); range(req) supplies both binds.

   The containment window (period_start >= $1 AND period_end <= $2) and the
   LIMIT are deliberately untouched here — both belong to the money-model
   work, and changing a predicate and a window in the same commit makes the
   money it moves impossible to attribute to either. */
/* Aggregated to the FLEET, because that is the only thing that reads it.
   ─────────────────────────────────────────────────────────────────────────
   This returned one row per (driver, category) and kept the four hundred
   largest by absolute value. Three things were wrong with that, and they
   compounded:

     - The cap was BINDING. Production returns exactly 400 rows, which is what
       a cap looks like when it is cutting.
     - It cut by |amount| across every driver at once, so a top-level component
       for one driver could survive while its own children were cut, and a
       child of another could survive without its parent.
     - componentTree() in api/public/app.js then sums the roots and prints "the
       N top-level components above net to AED …" — a confident fleet total
       over an arbitrary truncated subset.

   The consumer aggregates by (parent, category) on arrival and throws the
   driver away, so the per-driver rows were never used for anything. Grouping
   here instead makes the answer EXACT and about twenty rows rather than four
   hundred, and removes the need for a cap at all. */
/* Contained by the window, never merely overlapping it — and the difference
   said out loud when it empties the panel.
   ─────────────────────────────────────────────────────────────────────────
   These amounts are reported per PAYOUT PERIOD, a week at a time, and a period
   is only counted when the window holds all of it: counting a period that
   straddles the edge would report part of a week as if it were the whole of
   one. That is right, and on a seven-day range it is also why the panel is
   empty — bin/page-audit.mjs found it empty at 7 days and full at 30 — while
   the page said "no payout breakdown collected yet", which sent a reader to
   the collector for data that was already in the database.

   So when nothing is contained, the endpoint counts what OVERLAPS and names
   the span it holds. The second query runs only on the empty path, where its
   cost buys the only sentence worth printing. */
app.get('/api/earnings/components', wrap(async (req, res) => {
  const p = range(req);
  /* The span rides on the same grouping. One shape in both answers: when the
     rows are there it is the span they came from, and when they are not it is
     the span the record holds — either way it is what a reader needs to know
     which range to ask for. */
    const raw = await q(
    /* THE ONE COUNT IN THIS SWEEP THAT CANNOT BE FOLDED TODAY, said out loud.
       ─────────────────────────────────────────────────────────────────────
       This column is the page's way of telling a component everybody carries
       from one that applies to three people — app.js:298 heads it "Drivers"
       and annotates it exactly that way — and it is counting PLATFORM
       ACCOUNTS. Over from=2026-06-01&to=2026-09-16 `your_earnings` reports 235
       and `fare` 115, on a fleet where 151 people drove: the larger figure
       exceeds the fleet's own headcount by 55.6%.

       driver_earnings_component has NO person_key. sql/schema_v42.sql added
       the generated column to money_event, not to this table, and
       sql/schema_v53.sql rebuilds it on six tables of which this is not one.
       So folding costs one of two things, and neither is a line of SQL:

         - personKey('driver_ext_id','driver_name') evaluated per row. That is
           two nested regexp_replace calls over every component row in the
           window, and sql/schema_v20.sql measured exactly this trade at
           2,434ms against 129ms. It would also be a WEAKER fold than the
           stored column: the register (api/identity_map.js) is keyed on the
           provider id and is applied by identityCase, which personKey() does
           carry — but the answer would still differ from every other surface
           the day the two expressions drift.

         - a generated column in a new sql/schema_v72.sql, registered in
           src/schema_files.js. That is the right fix, and it is NOT a one-line
           one: sql/schema_v53.sql is GENERATED from api/identity_map.js and
           rebuilds person_key on a FIXED list of six tables, so a column added
           outside that list would carry the name fold and NOT the merge
           register, and would silently stop tracking the register the next
           time somebody edits it. Doing it properly means adding this table to
           bin/gen-schema-v53.mjs and regenerating v53 — a schema change with a
           column drop and an index rebuild on a live table, which is a deploy
           of its own and not something to smuggle into a counting fix.

       So the count STAYS RAW and is named honestly instead. `driver_accounts`
       is the same figure under the word it actually means; `drivers` is kept
       only because api/public/app.js reads that key and this pass may not edit
       app.js. The label on app.js:298 must become "Accounts" — reported to the
       main session rather than changed here. api/revenue_routes.js's payout
       component tree is the same table and the same decision; the two move
       together. */
    `SELECT category, parent, round(sum(amount)::numeric,2) amount, currency,
            count(DISTINCT driver_ext_id)::int drivers,
            count(DISTINCT driver_ext_id)::int driver_accounts,
            to_char(min(period_start), 'YYYY-MM-DD') AS _from,
            to_char(max(period_end), 'YYYY-MM-DD') AS _to
     FROM driver_earnings_component
     WHERE period_start >= $1 AND period_end <= $2
       AND ($3::text IS NULL OR platform=$3) AND ($4::text IS NULL OR fleet_id=$4)
     GROUP BY 1,2,4 ORDER BY abs(sum(amount)) DESC`, p);
  const rows = raw.map(({ _from, _to, ...r }) => r);
  if (rows.length) {
    return res.json({ rows, overlapping: 0,
      first_period: raw.reduce((a, r) => (a && a < r._from ? a : r._from), null),
      last_period: raw.reduce((a, r) => (a && a > r._to ? a : r._to), null) });
  }
  const [ov] = await q(
    `SELECT count(*)::int AS overlapping,
            to_char(min(period_start), 'YYYY-MM-DD') AS first_period,
            to_char(max(period_end), 'YYYY-MM-DD') AS last_period
     FROM driver_earnings_component
     WHERE period_start <= $2 AND period_end >= $1
       AND ($3::text IS NULL OR platform=$3) AND ($4::text IS NULL OR fleet_id=$4)`, p);
  return res.json({ rows, overlapping: ov?.overlapping || 0,
    first_period: ov?.first_period || null, last_period: ov?.last_period || null });
}));

// per-driver tip rate — service quality expressed in money
/* Ranked by RATE, which needs a base worth dividing by.
   ─────────────────────────────────────────────────────────────────────────
   The floor was `> 0`, so the top of this table was whoever had the smallest
   fare. Production's rank 1 was {tips: 10.00, fare: 63.49, tip_pct: 15.75},
   above {tips: 30.00, fare: 506.41, 5.92} — under a caption claiming the
   metric "compares a high-volume driver with a low-volume one fairly". One
   generous rider on one AED 63 week is not a service-quality finding.

   AED 300 of net fare is roughly a driver's day, and it is the smallest base
   at which a single tip cannot dominate the ratio: at 300, one AED 10 tip
   moves the rate 3.3 points rather than 15.8. Everybody below it is COUNTED
   and reported as excluded rather than silently dropped — an unranked driver
   is a fact about the window, not an absence. */
app.get('/api/earnings/tips', wrap(async (req, res) => {
  const FARE_FLOOR = 300;
  const p = range(req);
  /* Read from the resolved statement days, not the raw component tree.
     ───────────────────────────────────────────────────────────────────────
     Uber answers on two surfaces with two vocabularies, and both can describe
     the same days — the REST payments feed on short periods, the supplier
     GraphQL breakdown on weeks. Summing components adds the two readings
     together, which inflates the numerator and the denominator of this ratio
     by different amounts. driver_statement_day holds one row per driver-day
     with that collision already resolved (src/rollup.js), so the rate here is
     over days rather than over overlapping report windows, and the window
     predicate is finally the days the reader asked for. */
  /* Filed statements only (2026-12-17, CAL-M1b). The running week's rows are
     Uber's REST tail — net and tips since each driver's last DAILY payout —
     so a rate over them ranked a driver on two trips' worth of fare, and the
     fleet's Tips tile counted the tail's tips as the week's. No fill exists
     for a tip; the week is left out and named in `running_week`. */
  const STMT = `FROM driver_statement_day
     WHERE source <> 'ledger' AND NOT pseudo AND ${filedStatement()}
       AND day BETWEEN $1::date AND $2::date
       AND ($3::text IS NULL OR platform=$3) AND ($4::text IS NULL OR fleet_id=$4)`;
  const rows = await q(
    `SELECT max(driver_ext_id) driver_ext_id, max(driver_name) driver_name,
            round(sum(tips)::numeric,2) tips,
            round(sum(net)::numeric,2) fare,
            round((sum(tips) / nullif(sum(net),0) * 100)::numeric,2) tip_pct
     ${STMT}
     GROUP BY name_key
     HAVING sum(net) >= $5
     ORDER BY tip_pct DESC NULLS LAST LIMIT 200`, [...p, FARE_FLOOR]);
  const [t] = await q(
    `SELECT count(*)::int ranked,
            count(*) FILTER (WHERE fare < $5)::int excluded
     FROM (SELECT sum(net) fare ${STMT}
            GROUP BY name_key HAVING sum(net) > 0) d`,
    [...p, FARE_FLOOR]);
  /* The FLEET's tips, over every driver and no floor at all.
     ─────────────────────────────────────────────────────────────────────────
     The #finance Tips tile added up the rows of `rows` — a list that is
     ranked, capped at 200 and filtered to drivers with at least AED 300 of
     fare — and printed the sum as the fleet's tips. The floor bites hardest on
     the window the dashboard OPENS on: measured on production 2026-09-02 at
     ?days=2, 60 of the 85 drivers with a statement fall under AED 300 of fare
     in two days, so the tile read AED 68.96 against a real AED 168.09 — 59% of
     the fleet's tips missing from the tile about tips. Over a year the same
     floor removes 0.2%, which is exactly why nobody caught it: the number is
     wrong when the page is opened and right when it is investigated. A
     ranking's total is not a population's total, and the two must be selected
     separately. */
  const [[all], running] = await Promise.all([q(
    `SELECT round(sum(tips)::numeric,2) tips, round(sum(net)::numeric,2) fare,
            count(DISTINCT name_key)::int drivers,
            count(DISTINCT name_key) FILTER (WHERE tips > 0)::int tipped_drivers
     ${STMT}`, p), q(runningWeekSql(), p)]);
  res.json({
    rows,
    /* The days left out above, and the true reason (CAL-M1b). */
    running_week: runningWeekOf(running),
    /* Not derived from `rows`: see above. `ranked_tips` is what the table
       below the tile adds up to, kept so the page can say why the two differ
       rather than leaving a reader to find the gap. */
    totals: {
      tips: all?.tips ?? null,
      fare: all?.fare ?? null,
      drivers: all?.drivers ?? 0,
      tipped_drivers: all?.tipped_drivers ?? 0,
      ranked_tips: rows.reduce((a, r) => a + Number(r.tips || 0), 0),
      /* Beside the totals too: the Tips tile reads only `totals`. */
      running_week: runningWeekOf(running),
    },
    fare_floor: FARE_FLOOR,
    /* Named so the page can say "11 drivers had less than AED 300 of fare in
       this window and are not ranked" rather than showing a short list with no
       explanation for its shortness. */
    excluded_n: t?.excluded ?? 0,
    total: (t?.ranked ?? 0) - (t?.excluded ?? 0),
    shown: rows.length,
    truncated: ((t?.ranked ?? 0) - (t?.excluded ?? 0)) > rows.length,
  });
}));

// product-tier economics: which assets serve which tier
/* Custody resolved once per plate, not once per row.
   ─────────────────────────────────────────────────────────────────────────
   "This car does 80% Economy" is a finding about how a vehicle is dispatched,
   and the row named only the car — so each row carries the people who held it.
   Both of those came from correlated subqueries in the select list, which
   means they ran once per output ROW: up to six hundred rows, twice, each one
   grouping vehicle_driver_day again. At a ninety-day window that stopped
   being slow and started being a 500, because the statement hit the pool's
   timeout and the page showed nothing at all.

   The same answer in one pass: aggregate the trips, take the six hundred rows
   the page will show, and resolve custody for exactly those plates once. The
   window function ranks each plate's people so the top three can be selected
   without a second grouping, and the distinct count is taken over all of them
   rather than the three — the original counted every driver, not the ones it
   listed. */
app.get('/api/product/by-vehicle', wrap(async (req, res) => res.json(await q(
  `WITH agg AS (
     SELECT t.plate, t.product, count(*)::int trips,
            round(sum(t.distance_km)::numeric,0) km,
            round(avg(t.distance_km) FILTER (WHERE t.has_distance)::numeric,1) avg_km
       FROM trip_norm t
      WHERE ${F} AND t.plate IS NOT NULL AND t.product IS NOT NULL
      GROUP BY t.plate, t.product
      /* No LIMIT. It was 600, and production returned exactly 600 — a cap that
         has bitten. The rows are (plate, product) pairs: a hundred and forty
         vehicles across six product tiers is under nine hundred at the very
         most, so the cap saved nothing and cost the tail.

         And it cost it in the worst place. api/public/app.js pivots these into
         one row per plate and computes the fleet's concentration sentence —
         "the top N vehicles take X% of the work" — over EVERY plate, not over
         the thirty it lists. Cutting the input made that sentence wrong in the
         direction that flatters the fleet, over a set nobody could see. Same
         defect as /api/earnings/components, which capped a total at four
         hundred rows and printed it as the fleet's. */
      ORDER BY t.plate, trips DESC),
   /* ONE ROW PER PERSON, not one per platform account.
      ─────────────────────────────────────────────────────────────────────
      THE DEFECT, and it is api/custody_sql.js's opening paragraph reproduced
      in production. The held CTE grouped by (plate, driver_name, driver_ext_id), so
      one human with an Uber record, a Bolt record and a hotel record became
      three rows on one plate with HIS OWN DAYS SPLIT BETWEEN THEM. Measured
      over from=2026-06-01&to=2026-09-16: 63 of 109 plates printed the same
      person two or three times in the "Driven by" cell. L27045 read

        Kashif Ali Ayyub khan / 34 days, KASHIF ALI AYYUB KHAN / 12,
        Kashif Ali Ayyub Khan / 10

      for one man who held the car 56 days, with driver_n = 3.

      Two separate harms, and the second is the one nobody would notice. The
      cell is capped at rn <= 3, so a duplicate EVICTS the real second driver:
      a car genuinely shared by three people showed one of them three times
      and the other two not at all. And driver_n — the "+N more" beside the
      cell — counted accounts under a column heading that says who drove:
      sum(driver_n) came to 394 across 109 plates where the same custody rows
      hold 247 people, so the average an operator reads off this page went
      from a true 2.27 people per car to a printed 3.61 (+59.5%).

      Folded on the stored person key. The name and id kept are the ones the
      primary custody row carries, ordered the way custodyOverWindow orders
      them, so the surviving spelling is the one the fleet's own data prefers
      rather than whichever the heap returned first. The days column is now
      count(DISTINCT day) over ALL of that person's accounts, which is what the
      column claimed to be showing all along.

      BOTH READINGS COME BACK AND BOTH ARE NAMED. driver_n is people;
      driver_accounts is the platform records behind them. "Driven by 2 people
      across 5 accounts" is a truer sentence than either number alone, and
      keeping the accounts figure means folding has not hidden a real
      distinction — it is the same rule /api/drivers/cross-platform follows. */
   held AS (
     SELECT v.plate, ${personKeyStored('v')} AS person,
            (array_agg(v.driver_name ORDER BY v.is_primary DESC, v.trips DESC))[1] AS driver_name,
            (array_agg(v.driver_ext_id ORDER BY v.is_primary DESC, v.trips DESC))[1] AS driver_ext_id,
            count(DISTINCT v.day)::int days,
            count(DISTINCT v.driver_ext_id)::int accounts
       FROM vehicle_driver_day v
      WHERE v.plate IN (SELECT plate FROM agg)
        AND v.day BETWEEN $1::date AND $2::date
        AND ${NAMED('v')}
      GROUP BY v.plate, ${personKeyStored('v')}),
   ranked AS (
     SELECT h.*, row_number() OVER (PARTITION BY h.plate
                                    ORDER BY h.days DESC, h.driver_name) rn
       FROM held h),
   per_plate AS (
     SELECT r.plate,
            jsonb_agg(jsonb_build_object('name', r.driver_name, 'id', r.driver_ext_id,
                                         'days', r.days)
                      ORDER BY r.days DESC, r.driver_name)
              FILTER (WHERE r.rn <= 3) AS driver_refs,
            count(DISTINCT r.person)::int AS driver_n,
            sum(r.accounts)::int AS driver_accounts
       FROM ranked r GROUP BY r.plate)
   SELECT a.plate, a.product, a.trips, a.km, a.avg_km,
          p.driver_refs, coalesce(p.driver_n, 0) AS driver_n,
          coalesce(p.driver_accounts, 0) AS driver_accounts
     FROM agg a LEFT JOIN per_plate p ON p.plate = a.plate
    ORDER BY a.plate, a.trips DESC`, range(req)))));

/* ───────────────── world events + causal attribution ───────────────── */
// "What was happening when the numbers moved" — candidates, not proof.
app.get('/api/breaks', wrap(async (req, res) => {
  // metric_break records the fleet it was detected for; the fleet chip on
  // #causes was reaching this route and being ignored.
  res.json(await q(
    `SELECT metric, grain, platform, fleet_id, period_from, period_to,
            value_from, value_to, change_pct, drivers_from, drivers_to,
            driver_change_pct, productivity_change_pct, attribution, candidate_events, detected_at
     FROM metric_break
     WHERE ($1::text IS NULL OR platform=$1) AND ($2::text IS NULL OR fleet_id=$2)
     ORDER BY period_to DESC`, [req.query.platform || null, req.query.fleet || null]));
}));

app.get('/api/events', wrap(async (req, res) => {
  const [from, to] = [...win(req)];
  /* LIMIT 300, newest first, was counted in FINDINGS: the web search writes
     about twenty a day, so within weeks they would have pushed Ramadan and the
     school terms out of the answer. Folded first (src/event_fold.js), and a
     headline is kept only when it is in English and names Dubai or the UAE:
     production offered Chinese oil prices as a reason for March 2026. */
  const rows = await q(
    `SELECT source, code, title, category, scope, to_char(starts_on, 'YYYY-MM-DD') AS starts_on,
            to_char(coalesce(ends_on, starts_on), 'YYYY-MM-DD') AS ends_on,
            expected_effect, confidence, url, summary,
            raw->>'venue' AS venue, raw->>'area' AS area,
            raw->>'found_on' AS found_on, raw->'citation'->>'title' AS source_title,
            coalesce((raw->>'model_url_unverified')::boolean, false) AS url_unverified
     FROM world_event
     WHERE starts_on <= $2 AND coalesce(ends_on, starts_on) >= $1
     ORDER BY starts_on DESC LIMIT 5000`, [from, to]);
  res.json(foldEvents(rows.filter((r) => r.source !== 'news' || (isEnglish(r.title) && isAboutHere(r.title)))).reverse());
}));

/* What is coming up, found by web search — and, when nothing was found, why.
   ─────────────────────────────────────────────────────────────────────────
   The web tier (src/sources/events_web.js, EVW 2026-11-16) asks ModelArk's
   built-in web search for Dubai events in the next 21 days. Its rows are in
   the FUTURE, and /api/events is asked by #causes over the record — whose
   last day is the end of the current month — so a concert on the 5th of next
   month could never reach the page through it. This route is the forward
   view: every web row that has not ended yet in Dubai, soonest first.

   It also carries the tier's newest run (collection_run, source 'events',
   mode 'web'), because an empty list means two different things — "searched
   and found nothing" and "could not search" — and only the run says which.
   `error` there is the true reason (the console switch, no key, a timeout
   verbatim); the page prints it rather than an empty table.

   Fields from raw are flattened so the page reads no JSON: venue, area,
   attendance, the day the search last found it, and whether the model's own
   url was dropped for not being one of the pages the search cited. The
   citation list stays in the database; the page gets its length. The Dubai
   day is taken in SQL so no clock in this process decides it. */
app.get('/api/events/web', wrap(async (req, res) => {
  const [{ today }] = await q(`SELECT to_char((now() AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS today`);
  const [tier] = await q(
    `SELECT status, error, finished_at, rows_written,
            to_char(window_start, 'YYYY-MM-DD') AS window_start, to_char(window_end, 'YYYY-MM-DD') AS window_end
       FROM collection_run WHERE source = 'events' AND mode = 'web'
      ORDER BY finished_at DESC LIMIT 1`);
  const events = await q(
    `SELECT code, title, category, to_char(starts_on, 'YYYY-MM-DD') AS starts_on,
            to_char(coalesce(ends_on, starts_on), 'YYYY-MM-DD') AS ends_on,
            expected_effect, confidence, url, summary,
            raw->>'venue' AS venue, raw->>'area' AS area,
            (raw->>'expected_attendance')::numeric AS expected_attendance,
            raw->>'found_on' AS found_on, raw->'citation'->>'title' AS source_title,
            coalesce((raw->>'model_url_unverified')::boolean, false) AS url_unverified,
            coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(raw->'citations') = 'array'
                                             THEN raw->'citations' END), 0) AS citations_n
       FROM world_event
      WHERE source = 'web' AND coalesce(ends_on, starts_on) >= $1::date
      ORDER BY starts_on, title LIMIT 5000`, [today]);
  /* One row an event (src/event_fold.js): 117 findings on 2026-12-25 were 57
     events, the Shopping Festival twenty of them. `events` is what is still to
     START; `running` is what is on already, whose start is before today or is
     only the first day a search asked about. `total` counts the events to
     come, `found` the findings behind both lists. */
  const all = foldEvents(events.map((e) => ({ ...e,
    expected_attendance: e.expected_attendance == null ? null : Number(e.expected_attendance),
    citations_n: Number(e.citations_n) })));
  const on = (e) => e.starts_on < today || (e.starts_on === today && e.start_open);
  const upcoming = all.filter((e) => !on(e));
  res.json({ today, tier: tier || null, total: upcoming.length, found: events.length,
    events: upcoming.slice(0, 100), running: all.filter(on) });
}));

// operator-added context — the people who run the fleet know things the APIs never will
app.post('/api/events', requireAdmin, wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.title || !b.starts_on) return res.status(400).json({ error: 'title and starts_on required' });
  await q(
    `INSERT INTO world_event (source,code,title,category,scope,starts_on,ends_on,expected_effect,confidence,summary)
     VALUES ('manual',$1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (source,code,starts_on,title) DO UPDATE SET summary=EXCLUDED.summary, ends_on=EXCLUDED.ends_on`,
    [b.code || null, b.title, b.category || 'local', b.scope || 'dubai', b.starts_on,
     b.ends_on || b.starts_on, b.expected_effect || 'unknown', b.confidence ?? 0.5, b.summary || null]);
  res.json({ ok: true });
}));

/* ───────────────── what the sources actually carry ─────────────────
   Every collector stores the provider's original record in `raw`. That is the
   only honest answer to "what else does this API give us" — the mapped columns
   are what we chose to keep, not what arrived. This reports the keys present
   in `raw`, how often they are filled, and a few example values, so a field
   worth promoting to a real column can be found rather than guessed at. */
/* Which column names the provider, per table.
   telemetry_snapshot calls it `source`; every other table calls it `platform`.
   Both raw-field endpoints hardcoded `platform`, so the raw explorer — whose
   entire purpose is answering "what else could we be collecting" — returned a
   500 for the telemetry table. That is the table carrying the seat-sensor
   feed the whole unauthorized-trips analysis rests on, and CABMAN sends a
   SeatSensorStatus field we do not store; the one tool that would have shown
   it was the one that could not open that table.

   A null entry means the table has no provider column at all and the filter
   becomes a no-op rather than a syntax error. */
const PROVIDER_COL = { trip: 'platform', alert: 'platform', telemetry_snapshot: 'source',
  driver_performance: 'platform', vehicle_profile: 'platform' };
const providerFilter = (table, n) => (PROVIDER_COL[table]
  ? `($${n}::text IS NULL OR ${PROVIDER_COL[table]} = $${n})`
  : `($${n}::text IS NULL OR TRUE)`);

app.get('/api/schema/raw-fields', wrap(async (req, res) => {
  const table = ['trip', 'alert', 'telemetry_snapshot', 'driver_performance', 'vehicle_profile']
    .includes(req.query.table) ? req.query.table : 'trip';
  const platform = req.query.platform || null;
  const sample = Math.min(Math.max(+req.query.sample || 4000, 100), 20000);
  const [from, to] = [...win(req)];

  // A field a provider only started sending recently is diluted to nothing by a
  // year-wide random sample, so the window has to be selectable.
  const tcol = { trip: 'requested_at', alert: 'occurred_at', telemetry_snapshot: 'captured_at',
    driver_performance: 'period_start', vehicle_profile: 'updated_at' }[table];
  const rows = await q(
    `WITH s AS (
       SELECT raw FROM ${table}
       WHERE raw IS NOT NULL AND ${providerFilter(table, 1)}
         AND ${tcol} BETWEEN $2 AND $3
       ORDER BY random() LIMIT ${sample}
     ),
     kv AS (SELECT key, value FROM s, jsonb_each(s.raw))
     SELECT key,
            count(*)::int present,
            count(*) FILTER (WHERE value NOT IN ('null'::jsonb, '""'::jsonb))::int filled,
            count(DISTINCT value)::int distinct_values,
            (array_agg(DISTINCT left(value #>> '{}', 60))
               FILTER (WHERE value NOT IN ('null'::jsonb, '""'::jsonb)))[1:5] examples
     FROM kv GROUP BY key ORDER BY filled DESC, key`, [platform, from, to]);

  const [{ n } = { n: 0 }] = await q(
    `SELECT count(*)::int n FROM ${table}
     WHERE raw IS NOT NULL AND ${providerFilter(table, 1)} AND ${tcol} BETWEEN $2 AND $3`,
    [platform, from, to]);

  // Which of these are already promoted to a real column, so the interesting
  // list is the rest.
  const cols = (await q(
    `SELECT column_name FROM information_schema.columns WHERE table_name = $1`, [table]))
    .map((c) => c.column_name);
  /* Name-matching alone said the opposite of the truth.
     ─────────────────────────────────────────────────────────────────────────
     norm() strips non-alphanumerics and compares against the column list, so
     "Trip request time" can never match requested_at. Thirteen of Uber's
     fifteen fields therefore rendered "RAW ONLY" — Trip UUID, Number plate,
     Driver UUID, Trip distance, Trip request time, Trip drop-off time, Trip
     status, both addresses, Product type — every one of which the collector
     maps. The single most useful column on this page was inverted.

     src/probe.js solved this for its own report with per-surface alias maps
     and its header explains why at length. The maps are now shared rather than
     copied, so the two answers to the same question cannot drift, and the
     Uber trip export's names were added to them. */
  const normKey = (k) => k.toLowerCase().replace(/[^a-z0-9]/g, '');
  const mapped = new Set(cols.map(normKey));
  const aliasSets = RAW_ALIASES[table] || {};
  const aliases = new Set(Object.entries(aliasSets)
    .filter(([pl]) => !platform || pl === platform)
    .flatMap(([, m]) => Object.keys(m))
    .map(normKey));
  /* Which alias table answered, so a reader can tell "we map this" from "we
     have a column with that name". A false "unmapped" costs a glance; a false
     "mapped" hides a field for ever, so a key matched only by an alias says
     so. */
  const aliasFor = (k) => {
    for (const [pl, m] of Object.entries(aliasSets)) {
      if (platform && pl !== platform) continue;
      for (const [name, col] of Object.entries(m)) if (normKey(name) === normKey(k)) return col;
    }
    return null;
  };

  res.json({
    table, platform, rows_with_raw: n, sampled: Math.min(sample, n),
    fields: rows.map((r) => ({
      key: r.key,
      fill_pct: r.present ? Math.round((r.filled / r.present) * 100) : 0,
      distinct_values: r.distinct_values,
      examples: r.examples || [],
      already_a_column: mapped.has(normKey(r.key)) || aliases.has(normKey(r.key)),
      // The column it lands in, where a name alone would not have found it.
      mapped_to: mapped.has(normKey(r.key)) ? r.key : aliasFor(r.key),
    })),
  });
}));

/* Distinct values of one raw field, with counts — for deciding whether a field
   is a dimension worth charting or free text.

   WHAT IT SAMPLED, MEASURED ON PRODUCTION WITH NO CREDENTIALS, 2026-09-05
   ─────────────────────────────────────────────────────────────────────────
   ?table=telemetry_snapshot&key=driverInfo returned 60 rows, each one a whole
   provider record that `raw ->> $2` had serialised into the value column.
   ?table=trip&platform=hotel&key=driver returned 39, each carrying a password
   hash, an identity number and a phone's push token. The sampler had no idea
   what it was sampling: it asked Postgres to group by a field it was handed
   and printed whatever came back.

   Two different holes, so two fixes, both taken from api/redact.js so this file
   does not grow a second opinion about where the line is.

   1. A SECRET-SHAPED KEY IS NEVER SAMPLED. `?key=password` on a fleet where a
      source writes one default for everybody would have printed that default
      outright — narrow cardinality is precisely what makes a secret cheap to
      guess, and revealing cardinality is precisely what this endpoint is for.
      But the COUNTS still come back, because the question the page asks is "is
      this field a dimension worth a column, or an identifier?", and the shape
      of the distribution answers it with no value at all: sixty buckets of one
      is an identifier, three buckets of four hundred is a dimension. The value
      is left out of the SELECT list rather than blanked afterwards, so it never
      becomes a string in this process — it cannot reach the slow-query log
      above, the response cache, or a future edit that keeps the query and drops
      the map.

   2. A VALUE THAT IS ITSELF A RECORD IS REDACTED. Refusing the key is not
      enough when the key is innocent and the value is not: `driverInfo` and
      `driver` are ordinary names, and `raw ->> 'driver'` flattens an entire
      object — bcrypt hash, Emirates ID and push token included — into one
      cell. redactSampleValue() parses it back, strips the secret-shaped
      members and re-serialises. Phone, email and name survive that on purpose;
      api/redact.js's header explains why they are a feature rather than an
      oversight.

   The response stays an ARRAY of {value, n}. api/public/providers.js reads
   rows.length, sums r.n and renders r.value, and a security fix is not a
   licence to reshape a page. What is added is per-row `withheld` and
   `withheld_reason`, and a value that reads "(withheld)" rather than empty —
   because an empty cell here is indistinguishable from a field the provider
   sent empty, and telling those two apart is the whole claim this product
   makes about `raw`. */
app.get('/api/schema/raw-values', wrap(async (req, res) => {
  const table = ['trip', 'alert', 'telemetry_snapshot', 'driver_performance', 'vehicle_profile']
    .includes(req.query.table) ? req.query.table : 'trip';
  const key = req.query.key;
  if (!key) return res.status(400).json({ error: 'key required' });
  const tcol = { trip: 'requested_at', alert: 'occurred_at', telemetry_snapshot: 'captured_at',
    driver_performance: 'period_start', vehicle_profile: 'updated_at' }[table];
  const params = [req.query.platform || null, key, ...win(req)];
  const where = `raw ? $2 AND ${providerFilter(table, 1)} AND ${tcol} BETWEEN $3 AND $4`;

  if (secretField(key)) {
    /* GROUP BY an expression that is not in the SELECT list is ordinary SQL,
       and it is the point: the counts are real and the values are never read
       out of the database at all. */
    const counts = await q(
      `SELECT count(*)::int n FROM ${table}
        WHERE ${where} GROUP BY raw ->> $2 ORDER BY n DESC LIMIT 60`, params);
    const reason = `"${key}" is a credential or an identity document by name, so this endpoint `
      + 'does not sample its values. The counts beside them are real and unredacted: '
      + `${counts.length === 60 ? '60 or more' : counts.length} distinct `
      + `${counts.length === 1 ? 'value' : 'values'} across `
      + `${counts.reduce((a, r) => a + r.n, 0)} stored records, which is what says whether this `
      + 'field is a dimension worth a column or an identifier. See api/redact.js for the rule.';
    return res.json(counts.map((r) => ({
      value: '(withheld)', n: r.n, withheld: true, withheld_reason: reason,
    })));
  }

  const rows = await q(
    `SELECT raw ->> $2 AS value, count(*)::int n
     FROM ${table}
     WHERE ${where}
     GROUP BY 1 ORDER BY n DESC LIMIT 60`, params);
  return res.json(rows.map((r) => {
    const value = redactSampleValue(r.value);
    /* Unflagged is the common case and it has to stay byte-identical, or every
       field on this page grows a caveat it has not earned. A scalar is caught
       here: redactSampleValue returns one unchanged. */
    if (value === r.value) return r;
    /* A CHANGED STRING IS NOT EVIDENCE THAT ANYTHING WAS REMOVED. The value
       column is jsonb rendered to text, and Postgres writes `{"email": "x"}`
       where JSON.stringify writes `{"email":"x"}` — so every record value comes
       back differing by whitespace whether or not it lost a member, and a naive
       comparison would mark all sixty rows withheld and say so in words. Ask
       the right question instead: re-serialise the ORIGINAL the same way and
       compare like with like. Only a real difference earns the flag. */
    let unchanged = false;
    try { unchanged = JSON.stringify(JSON.parse(r.value)) === value; } catch { unchanged = false; }
    if (unchanged) return r;
    return { ...r, value, withheld: true,
      withheld_reason: 'This value is a whole provider record, and members of it whose NAME marks '
        + 'them as a credential or an identity document — a password hash, a push token, an '
        + 'Emirates ID, a licence or passport number, a bank or card number — have been removed '
        + 'from it. Phone, email and name are kept deliberately. See api/redact.js.' };
  }));
}));

/* ───────────────── per-driver detail pages ───────────────── */
// Registered before the catch-all, like every other /api route.
driverRoutes(app, { q, wrap, endOfDay });

/* ───────────────── unit economics ─────────────────
   The whole fleet as a ranking rather than one entity at a time: what each
   asset and each person earned per day worked, per km and per booking, and
   which of them earned nothing. The attribution that puts Uber's weekly driver
   payout onto a vehicle already existed with a plate bound into it; these are
   the same arithmetic unbound, which is what makes a table sortable.

   Registered here, below the per-driver marker, and not a line above it: that
   comment is the END boundary test/mount.mjs slices server.js at, so a module
   call placed before it lands inside the slice — where the harness mounts route
   modules by discovery and the imported name does not exist. Every test over
   the whole API then dies with ReferenceError before its first assertion. */
economicsRoutes(app, { q, wrap, range, F, W });

/* ───────────────── per-vehicle detail pages ───────────────── */
vehicleRoutes(app, { q, wrap, endOfDay, range, F, W });
feedRoutes(app, { q, wrap });
cohortRoutes(app, { q, wrap });

/* ───────────────── commercial analytics ─────────────────
   Settlement, the corporate channel, product tiers, coverage holes and
   corridors — all built on trip_ext, all registered before the catch-all. */
analyticsRoutes(app, { q, wrap, range, F, FB });
supplyRoutes(app, { q, wrap, range, FB });

/* ───────────────── the analyst ─────────────────
   Read-only. A generation pass costs a model call and runs from the collector
   schedule, not from a page load. */
analystRoutes(app, { q, wrap, range });

/* ───────────────── the roster ─────────────────
   Four providers' idea of a driver's standing, held together and joined
   against what that person actually drove. */
rosterRoutes(app, { q, wrap, range });
/* The operator's own cash ledger, which nothing has ever read: unremitted is
   written on every statement import and served to no page. The advance ledger
   needs a cash POSITION and this is the only source that holds one. */
ledgerRoutes(app, { q, wrap });
/* The write path. Its own mount because it takes a transaction runner nothing
   else in this API has needed: resolving a person, inserting the entry and
   inserting the audit row are three statements that must land together or not
   at all, and the dry run is that same transaction rolled back. */
/* After a saved ledger entry: the hand-in SMS receipt, queued only while
   sms_receipt is on (src/cash_receipt_sms.js; D5, off by default). */
const receiptOnCommit = async (entry) => queueCashReceipt({ q, cfg: await smsAccess.getConfig(), entry });
ledgerWriteRoutes(app, { wrap, tx: pgTx(pool), onCommitted: receiptOnCommit });
/* The receipt bytes. A PER-ROUTE raw parser at 1MB — never a raised global
   limit, which is the DoS budget for every other route in this process. The
   phone compresses with a canvas before the POST: a basic-xxs instance is
   512MB and also serves every page here, so decoding a twelve-megapixel image
   on it to resize is how the container dies. */
ledgerReceiptRoutes(app, { q, wrap });
ledgerExposureRoutes(app, { q, wrap });
ledgerRegisterRoutes(app, { q, wrap });
ledgerPeopleRoutes(app, { q, wrap });
ledgerPolicyRoutes(app, { q, wrap, F, W, tx: pgTx(pool) });
personMergeRoutes(app, { q, wrap, tx: pgTx(pool) });
/* The spreadsheet import. Two routes whose SPLIT is the design: preview takes
   names and writes nothing, commit takes person ids and never a name — which
   makes auto-applying a fuzzy match impossible at the boundary rather than
   merely discouraged by a comment. */
importRoutes(app, { q, wrap, tx: pgTx(pool) });
/* The HR roster. Same preview/commit split, gated like every other write —
   and the gate is passed in rather than rebuilt, so it is this process's one
   warning about an unset ADMIN_TOKEN rather than a second. */
hrRosterRoutes(app, { q, wrap, tx: pgTx(pool), requireAdmin });

/* ───────────────── one day ─────────────────
   Every source that saw a given Dubai-local day, including whether each one
   was collecting at all. */
dayRoutes(app, { q, wrap });
/* Who came online when, for the whole fleet on one day — the call list
   operations works from. See api/online_routes.js for why a driver with no
   online time has four possible reasons and only one of them is about them. */
onlineRoutes(app, { q, wrap });
cancellationRoutes(app, { q, wrap });
teslaRoutes(app, { q, wrap });
teslaFleetRoutes(app, { q, wrap });
/* Sending a command to a car, and what was sent (src/tesla_control.js). */
teslaControlRoutes(app, { q, wrap });
/* What the tracker roster set aside, in words (FIXLIST C18) — and the
   wage-sheet classifier's write-free preview. See each file's header. */
fleetRosterRoutes(app, { q, wrap });
wageSheetRoutes(app, { wrap });
/* One booking as an address — reached from every trip table in the product. */
tripRoutes(app, { q, wrap });
authRoutes(app, { q, wrap });
/* Sign-in, the account page and Set up → Access (api/access/routes.js). */
/* A practice server never sends: a link or a code is said to have failed. */
const practiceSenders = payPractice() ? {
  smsSend: async () => ({ ok: false, error: 'practice', detail: 'This is a practice copy: nothing is sent.' }),
  reportHttp: async () => ({ status: 0, data: { message: 'This is a practice copy: nothing is sent.' } }) } : {};
accessRoutes(app, { db: pool, layer: access, wrap, log, ...practiceSenders });
signinMethodRoutes(app, { db: pool, layer: access, wrap, log });
/* Fleets named from the platforms (ULM-DESIGN §3): the names each platform
   gives, the accounts behind them, and the changes waiting for an Owner. */
fleetNameRoutes(app, { q, wrap, db: pool, tx: pgTx(pool), log });
/* Driver messages by SMS: what was texted and held back, and what the next
   run would decide (api/sms_routes.js; the jobs are src/driver_sms.js). */
const smsAccess = { getConfig: () => accessConfig(pool) };
smsRoutes(app, { q, wrap, access: smsAccess });
/* The money workbook (api/money_workbook.js): cash to collect, and every
   figure behind it, for a range. Registered BEFORE the export dispatcher
   below, which serves the trip CSV and withholds the CSV's own columns — this
   file withholds its own, per sheet. */
moneyExportRoutes(app, { q, wrap, winDays, log });
listExportRoutes(app, { wrap, log });
targetRoutes(app, { q, wrap, log, F, W });
/* The Low performers page and its watch lists (api/lowperf_routes.js). */
lowperfRoutes(app, { q, wrap, log });
/* The chat assistant (api/agent_routes.js): a read-only conversation over the
   dashboard's own routes, as the person asking; it forgets after 24 hours. */
agentRoutes(app, { q, wrap });
/* ── the export, and what an anonymous GET may carry away ──────────────────
   MEASURED ON PRODUCTION WITH CURL AND NO CREDENTIALS, 2026-09-05:
   GET /api/export/trips.csv?grain=trip&from=2025-09-05&to=2026-09-05 answered
   200 with x-export-rows 262,162 against the 400,000-row cap — a whole year in
   one file, and the cap is set above the entire 364,015-row booking history,
   so "everything we have ever done" also fits in one GET. Every line carries
   pickup_addr and dropoff_addr in full: "Al Jadaf - Dubai - United Arab
   Emirates" to "Garhoud Area - opposite to Airport Terminal 3". That is not a
   fleet report, it is a movement record — which named driver took which named
   passenger's booking from which door to which door, at what time, in which
   car — and it left over an unauthenticated HTTP request in 40 seconds.

   THE GATE IS isAdmin(), NOT adminGate(). api/admin_gate.js holds the WRITE
   gate open on an instance with no ADMIN_TOKEN, deliberately and on the
   operator's explicit instruction, because they are still pasting provider
   cookies and triggering collector runs through those routes. Refusing the
   export through that gate would therefore do one of two useless things:
   refuse nobody while the token is unset, or refuse the operator's own testing
   the moment it is set. isAdmin() answers the other question — "is this caller
   an administrator" — strictly and always, and its own comment says that this
   is the question a read must ask. So the export is not refused at all.

   IT IS SERVED, MINUS THE TWO COLUMNS THAT MAKE IT A LOCATION BOOK. Everything
   an operator actually reconciles against is untouched at both grains: the day,
   the fleet, the channel, the trip id, both timestamps, the driver and their
   id, the plate, the distance, the product, the payment type, the status, the
   outcome, the price. grain=day never carried an address at all, so it is
   unchanged in every respect.

   AND THE FILE ITSELF SAYS SO, not only the response. A CSV saved to a laptop
   keeps none of its headers, and six months later a column of blanks is
   indistinguishable from a fleet that never recorded a pickup — the very
   distinction this product claims to preserve. So a row whose address WAS
   recorded reads "(withheld)" and a row that genuinely has none stays empty.
   x-export-withheld names the columns for anything reading the response live.

   TWO ROUTERS, NOT A FLAG. api/export_routes.js takes `q` once at mount time
   and never sees a request, so the choice cannot be made inside it without
   changing a file this fix has no business changing. One router is built on
   the real q and one on a q that blanks those two columns on the way back from
   Postgres; the dispatcher picks per request. Nothing is shared between them,
   so two concurrent readers — one admin, one not — cannot race, which is
   exactly what a module-level "the current request is an admin" variable would
   have let them do. */
const LOCATION_COLS = ['pickup_addr', 'dropoff_addr'];
/* A SIGNED-IN READER'S FILE HOLDS WHAT THEIR ROLE MAY SEE — every column,
   not only the addresses.
   ─────────────────────────────────────────────────────────────────────────
   The access gate shapes JSON on the way out (api/access/shape.js wraps
   res.json); this file is written row by row with res.write, which the shaper
   never sees. So until 2026-09-28 a Dispatcher or a Safety lead — who may
   export, and may not see revenue — downloaded every trip's price, because
   only the two address columns were ever withheld, and only from a caller
   without the admin token. The columns each class covers are named here; a
   signed-in reader gets "(withheld)" in every column of a class their role
   does not hold IN FULL (no role that may export holds any of these four
   masked, so there is no masked form to write). An anonymous caller while
   sign-in is optional gets exactly what it always got. */
const EXPORT_CLASS_COLS = {
  LOC: LOCATION_COLS,
  ID: ['driver_name', 'driver_ext_id'],
  VEH: ['plate'],
  REV: ['price', 'fares'],
};
/* Blanked as the rows come back, before the CSV formatter or anything else has
   seen them. `rows` is a fresh array from pg on every call, so mutating it in
   place holds nothing and copies nothing. */
const qWithout = (cols) => async (text, params) => {
  const rows = await q(text, params);
  for (const r of rows) {
    for (const c of cols) {
      // A value that was never recorded stays empty. Only a real one is
      // replaced, so the file distinguishes "withheld" from "never sent".
      if (r[c] != null && r[c] !== '') r[c] = '(withheld)';
    }
  }
  return rows;
};
const exportFull = express.Router();
exportRoutes(exportFull, { q, wrap, winDays, log });
/* One router per set of withheld columns, built once and kept: at most one
   per combination of the four classes. Nothing is shared between two of
   them, so two readers exporting at once cannot race. */
const exportWithout = new Map();
const exportRouterFor = (cols) => {
  const k = cols.join(',');
  if (!exportWithout.has(k)) {
    const r = express.Router();
    exportRoutes(r, { q: qWithout(cols), wrap, winDays, log });
    exportWithout.set(k, r);
  }
  return exportWithout.get(k);
};
app.use((req, res, next) => {
  /* Matched here rather than by mounting at '/api/export', because Express
     strips a mount path before the router sees it and these routes declare
     their full path — mounted at the prefix they would match nothing at all. */
  if (!req.path.startsWith('/api/export/')) return next();
  /* A download of rows, possibly with names, plates and fares in them, must
     not be kept by a shared proxy or by the browser's disk cache for the next
     person at the machine (security review, 2026-09-28: the receipt and the
     export were the two row downloads with no Cache-Control at all). The
     response cache never stores it — it writes with res.write, not res.json. */
  res.setHeader('Cache-Control', 'private, no-store');
  const levels = req.fm?.kind === 'user' || req.fm?.kind === 'device' ? (req.fm.levels || {}) : null;
  const withheld = levels
    ? Object.entries(EXPORT_CLASS_COLS).filter(([c]) => levels[c] !== 'F').flatMap(([, cols]) => cols)
    : (isAdmin(req, undefined, 'LOC') ? [] : LOCATION_COLS);
  if (!withheld.length) return exportFull(req, res, next);
  res.setHeader('x-export-withheld', withheld.join(','));
  res.setHeader('x-export-withheld-reason', levels
    ? 'not shown to your role; a cell reading (withheld) had a value, an empty cell never did'
    : 'pickup and drop-off addresses are served only to a caller presenting x-admin-token; '
      + 'a cell reading (withheld) had an address, an empty cell never did');
  return exportRouterFor(withheld)(req, res, next);
});

/* Occupancy segments as pages rather than a modal: the list with its own
   facets, and one interval with every booking that stood near it. */
segmentRoutes(app, { q, wrap, range, DAYWIN });

/* WHO WAS DRIVING WHEN NOTHING BOOKED THE JOURNEY — one person's, and the
   fleet's. The verdict above says a car carried a passenger with nothing
   paying for it; this says who, WITH THE RULE THAT NAMED THEM beside the name,
   and says "two candidates" or "nobody" where that is the honest answer.
   Mounted after segmentRoutes because it is the same table read one question
   further on, and deliberately NOT inside /api/unauthorized/list: that route
   answers with a bare array which three shells already read that way, so it
   cannot gain a wrapper, and "another tab of ALL unauthorized trips" needs an
   offset and a total. See api/unauthorized_sql.js for the ladder and the
   measurement that set it. */
unauthorizedRoutes(app, { q, wrap, range, DAYWIN });

/* One weekday-hour cell of the demand heatmap, as a rostering question rather
   than a colour: who covers it, on what, from where, and how reliably. */
slotRoutes(app, { q, wrap, range });

/* How much work is coming, and what to do this week to get more of it. Kept
   apart because they answer different questions at different certainties: the
   forecast is a projection with an interval; the playbook is a list of things
   a person can go and do, each carrying the arithmetic that sized it. */
forecastRoutes(app, { q, wrap, DAYWIN });
playbookRoutes(app, { q, wrap, range, DAYWIN });

/* Whether a falling driver count is people leaving or nobody arriving. The
   headcount cannot tell those apart and they need opposite remedies. */
retentionRoutes(app, { q, wrap });

/* Where next month's forecast work lands against who currently covers it —
   the join between the forecast and the rota. */
capacityRoutes(app, { q, wrap });
payoutRoutes(app, { q, wrap, range });
revenueRoutes(app, { q, wrap, range });
/* The finance team's own register, kept beside the revenue routes because it
   reads the same table and must not drift from how that table's restatements
   are decided. */
receiptRoutes(app, { q, wrap, range });

/* The month-by-month check that the platform's numbers add up: bank payout
   against on-trip net + tips + salik − cash, the identity the July 2026
   ledger reconciliation proved to 0.7%. */
reconcileRoutes(app, { q, wrap, rollupGrainSql });
performerRoutes(app, { q, wrap });

/* Two days against each other, cut at the same Dubai minute. The cut is the
   whole reason this is a route and not a subtraction on the client: comparing
   a seven-hour today against a twenty-four-hour yesterday reports a collapse
   every single morning. */
compareRoutes(app, { q, wrap });

/* One driver against their own record, week by week and month by month, with
   their position among the people who were active in the same period — and
   the fleet's own movement taken out of the comparison first, so a quiet
   fortnight is not charged to the individual. Two positions, jobs done and
   trip value, never blended; api/performance_sql.js carries the measurements
   behind every rule in it. */
performanceRoutes(app, { q, wrap });

/* Is this driver online right now. Under /api/status/ deliberately: that
   prefix is on api/cache.js's NEVER list, and a cached live status is a wrong
   live status. */
statusRoutes(app, { q, wrap });

/* What the nightly data-retention pass considered, would remove and removed —
   api/data_retention_routes.js, shown on #settings beside the requested runs. */
dataRetentionRoutes(app, { q, wrap });

/* Uber online by hour, one day or a range — api/online_hours_routes.js, the
   hours kept in driver_online_hour (sql/schema_v106.sql). */
onlineHoursRoutes(app, { q, wrap });

/* The daily or weekly series behind a page's hero tile — #online-time's
   Late, #performer's money, #deposits' ceiling, #cancellations — read from
   the roll-ups only, one request per page (api/history_routes.js). */
historyRoutes(app, { q, wrap });

/* Where a car was, when — api/where_routes.js. */
whereRoutes(app, { q, wrap });

/* The pairs a rule cannot settle, and a person's verdict on them. A phone or
   an email merges on its own; a name that sits inside another name is a
   proposal and folds nothing until somebody answers it. */
samePersonRoutes(app, { q, wrap });
chargingRoutes(app, { q, wrap });
cardRoutes(app, { q, wrap });
airportRoutes(app, { q, wrap });
/* Uber's live per-trip money: what the feed holds and whether its fares agree
   with the payments report's (api/uber_live_money_routes.js). Outside the
   slice test/mount.mjs evaluates; its mountAll discovers *_routes.js itself. */
uberLiveMoneyRoutes(app, { q, wrap });
/* THE PUBLIC DRIVER API (api/public_api_routes.js, FIX-STATUS PUB): name,
   photograph, money and rank for another site to read — a fixed list of
   fields, never a row. Outside the test slice like the module above. */
publicApiRoutes(app, { q, wrap });
/* The Tesla key, to the one job that can sign in to Tesla, and the token back
   (api/tesla_keeper_routes.js). It proves who is asking by itself. */
teslaKeeperRoutes(app, { q, wrap });
/* Driver category: the list with its flags, one person's history, and the set
   (FIX-STATUS DCT, docs/DRIVER-CATEGORY-PLAN.md). */
driverCategoryRoutes(app, { q, wrap });
/* What an Investor pays the company a month (api/investor.js). */
investorRoutes(app, { q, wrap, tx: pgTx(pool) });
/* What each driver owes, holds and is paid: the advance book, one month's
   payroll, and the imports made (api/driver_account_routes.js). */
driverAccountRoutes(app, { q, wrap, F, W });
/* Where a driver's money went, per platform, reconciled (FIX-STATUS EBD). */
earningsBreakdownRoutes(app, { q, wrap });
whereMoneyRoutes(app, { q, wrap, range, F, W, tx: pgTx(pool) });
/* Net Revenue per driver and per car: the fleet's figure above, split. */
netSplitRoutes(app, { q, wrap, range, F, W });
garageRoutes(app, { q, wrap, tx: pgTx(pool) });
/* The cost book, the monthly totals, the Salik statement, what is missing and
   the closed months (api/cost_routes.js). */
costRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
/* Accidents and insurance claims, on the cost book's own writing functions. */
accidentRoutes(app, { q, wrap, tx: pgTx(pool) });
/* The fleet's driving alerts, week by week (api/safety_routes.js). */
safetyRoutes(app, { q, wrap });
garageHistoryRoutes(app, { q, wrap, tx: pgTx(pool) });
/* The car file, papers, handovers and each car's own statement
   (api/car_routes.js). */
carRoutes(app, { q, wrap, F, W, range, tx: pgTx(pool) });
/* Driver pay, the pay run, Salik per driver and traffic fines. Every answer
   with a driver's pay in it is behind api/pay_gate.js. */
payRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
payRunRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
salikRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
fineRoutes(app, { q, wrap, tx: pgTx(pool) });
meRoutes(app, { q, wrap, tx: pgTx(pool) });
driverPageRoutes(app, { q, wrap, tx: pgTx(pool) });
/* Stage 10: contracts and leave days, end of service, the salary bank file. */
workRoutes(app, { q, wrap, tx: pgTx(pool) });
serviceRoutes(app, { q, wrap, tx: pgTx(pool) });
bankFileRoutes(app, { q, wrap, tx: pgTx(pool) });
unbookedRoutes(app, { q, wrap, tx: pgTx(pool) });
/* RUN (docs/RUN-PLAN.md): names and pictures for every form, then one line for
   each part. */
peopleRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
pictureRoutes(app, { q, wrap });
todoRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
shiftRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
cashboxRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
fleetAddRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
leaverRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
payMonthRoutes(app, { q, wrap, tx: pgTx(pool) });
ownTargetRoutes(app, { q, wrap, tx: pgTx(pool) });
hrRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
textRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
upkeepRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
deskRoutes(app, { q, wrap, tx: pgTx(pool), F, W });
cashStopRoutes(app, { q, wrap, tx: pgTx(pool) });
reachRoutes(app, { q, wrap, tx: pgTx(pool) });
cashTakenRoutes(app, { q, wrap, tx: pgTx(pool) });
/* The per-person transaction register — GET /api/driver/register. winDays and
   not win: every line in it is dated on a Dubai CALENDAR DAY (a trip's local
   day, a ledger entry's effective_on), so an endOfDay timestamp would compare
   a date against an instant. */
registerRoutes(app, { q, wrap, winDays });

/* ───────────────── live provider probes ─────────────────
   Read-only, allowlisted, shape-only. The question these answer — "does this
   provider expose something we are not collecting?" — cannot be settled from
   the columns we happen to have chosen. */
probeRoutes(app, { wrap });

/* An /api path that matches nothing is a 404, not the dashboard.
   The catch-all below serves index.html for anything unrouted, which is right
   for #vehicle/L40965 and wrong for /api/rollups: an undeclared or misspelled
   API path came back 200 with a page of HTML, and the client's r.json() failed
   with "Unexpected token <" — an error that says nothing about the actual
   mistake. This is also how a deploy that has not yet landed looks exactly like
   a deploy that has, which cost real time to see through.

   Before the static handler, so it cannot be shadowed by a file that happens to
   sit at the same path. */
/* A REFUSAL THAT SAYS WHAT IT IS, RATHER THAN AN HTML PAGE THE CLIENT RENDERS
   AS A TIMEOUT.
   ─────────────────────────────────────────────────────────────────────────
   There has never been an error-handling middleware in this application, so
   anything body-parser rejected fell through to Express's default handler —
   which emits an HTML error page. api/public/data.js:176-186 rewrites ANY html
   body to "the server took too long to answer. It is usually still computing
   this; try again in a moment." and invites a retry.

   For the receipt uploads the ledger needs, that is the worst possible answer:
   a supervisor photographs a cash handover, the image is larger than the route
   accepts, and the screen tells them to try again — which fails identically,
   forever, while naming a cause that is not the true one.

   JSON, the real status, and the real limit in the body. Placed before the
   /api 404 so it sees errors from the routes above it, and it re-raises
   anything already sent so it cannot corrupt a streamed response. */
app.use('/api', (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const tooBig = err?.type === 'entity.too.large' || err?.status === 413;
  if (tooBig) {
    return res.status(413).json({
      error: 'that file is larger than this route accepts',
      limit: err.limit ?? null,
      received: err.length ?? null,
      /* "The image" until 2026-12-25, when the garage began to take invoices
         as PDFs: a phone shrinks a photograph, and nothing shrinks a PDF. */
      detail: 'Compress the photo before sending it, or scan the PDF at a lower quality. '
        + 'This is a size refusal, not a timeout: sending the same bytes again will be '
        + 'refused the same way.',
    });
  }
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ error: 'the request body was not valid JSON',
      detail: String(err.message || '').slice(0, 200) });
  }
  log.error('api', 'unhandled route error', { path: req.path, err: String(err).slice(0, 300) });
  return res.status(500).json({ error: 'internal', detail: String(err).slice(0, 300) });
});

app.use('/api', (req, res) => res.status(404).json({
  error: 'no such endpoint',
  path: req.originalUrl.split('?')[0],
}));

/* Static dashboard LAST: app.get('*') would otherwise shadow any API route
   registered after it (this silently broke /api/insights once already).

   Cached the way the assets actually behave, which is not one rule:

     - /vendor is a pinned copy of Leaflet. It changes when somebody deliberately
       vendors a new version and never otherwise, so it is immutable for a year.
       It was being re-fetched every five minutes like everything else, and it
       is the largest single asset the dashboard loads.

     - app.js and app.css change on every deploy, so they cannot be immutable
       without a content hash and a build step. stale-while-revalidate gets most
       of the benefit without either: the browser paints from its copy
       immediately and checks for a new one behind, so a returning reader waits
       for no round trip and still picks up a deploy within one page load.

     - index.html is the thing that names the others. It revalidates every time,
       because serving a stale document is how a deploy fails to arrive at all. */
const YEAR = 31536000;
/* /vendor is a pinned copy of Leaflet and /fonts are woff2 subsets, both of
   which change only when somebody deliberately vendors different ones. They are
   content rather than code: nothing about a deploy alters them, so they are
   immutable for a year instead of re-fetched every five minutes. */
for (const dir of ['vendor', 'fonts', 'icons']) {
  app.use(`/${dir}`, express.static(join(__dir, 'public', dir), {
    maxAge: YEAR * 1000, immutable: true,
  }));
}
/* The service worker's cache version, computed from what it caches.
   ─────────────────────────────────────────────────────────────────────────
   api/public/sw.js is cache-FIRST for the shell — that is what makes a cold
   open in a car park instant — and its version string is the cache's identity:
   activate() deletes every cache that is not the current one, so bumping it is
   how a deploy reaches an installed phone. The string was the literal
   'fleet-v1' and had never changed since the worker shipped. Every phone that
   had opened the app once was therefore pinned to the bundle it first fetched,
   permanently, whatever we deployed.

   Reported from a real phone on 2026-09-03: a window picker offering "7 days /
   30 days / 90 days / 12 months", the control replaced in fb24dbc by the
   calendar picker that has been live for weeks. The deploy was fine; nothing
   could deliver it.

   So the version is derived rather than remembered: a hash over every file the
   worker can put in the shell cache. Change any of them and the next update
   check sees a different worker, installs it, and the activate step drops the
   old shell. Computed once at boot over a few dozen small files — it is the
   same read express.static does on the first request for each.

   Deliberately NOT the git SHA or the deploy id: a deploy that changes only
   server code would retire every phone's cache for nothing, and a rebuild of
   an unchanged tree would too. The content is the identity. */
const shellHash = (() => {
  const exts = new Set(['.js', '.css', '.html', '.webmanifest']);
  const walk = (dir) => {
    const out = [];
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, name.name);
      if (name.isDirectory()) { out.push(...walk(full)); continue; }
      /* sw.js itself is excluded, or the hash would be an input to itself. */
      if (name.name === 'sw.js') continue;
      if (exts.has(extname(name.name))) out.push(full);
    }
    return out;
  };
  try {
    const h = createHash('sha256');
    for (const f of walk(join(__dir, 'public')).sort()) {
      h.update(f.slice(f.indexOf('/public/')));
      h.update(readFileSync(f));
    }
    return h.digest('hex').slice(0, 12);
  } catch (e) {
    /* A worker with no version would be worse than the old one: it would
       churn the cache on every boot. Fall back to the literal in the file and
       say so, loudly, because it means deploys stop reaching phones again. */
    log.error('static', 'could not hash the shell — sw.js keeps its literal version',
      { err: String(e).slice(0, 200) });
    return null;
  }
})();

/* Served by hand rather than by express.static, because the bytes are not the
   bytes on disk: the VERSION line is replaced. Registered BEFORE the static
   middleware, which would otherwise answer first. */
app.get('/sw.js', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
  res.setHeader('Service-Worker-Allowed', '/');
  let src;
  try { src = readFileSync(join(__dir, 'public', 'sw.js'), 'utf8'); }
  catch { return res.status(404).end(); }
  if (shellHash) {
    src = src.replace(/const VERSION = '[^']*';/, `const VERSION = 'fleet-${shellHash}';`);
  }
  return res.send(src);
});

/* TESLA'S PARTNER PUBLIC KEY, at the exact path Tesla fetches it from.
   ──────────────────────────────────────────────────────────────────────────
   Registering a partner account with the Tesla Fleet API requires the domain
   to publish an EC public key at
   `/.well-known/appspecific/com.tesla.3p.public-key.pem`, and Tesla fetches it
   itself before it will accept the registration.

   Served by hand rather than by express.static because express.static's
   default `dotfiles: 'ignore'` 404s every path with a dot-segment, and
   `.well-known` is one. Turning dotfiles on globally would publish every
   dotfile under api/public, which is a much larger promise than this needs.

   THIS FILE IS A PUBLIC KEY AND IS MEANT TO BE PUBLIC — it is not a
   credential and CLAUDE.md's rule about secrets does not apply to it. Its
   private half is not in this repository and is not on this server: the
   Fleet API's read surface never needs it, and signing vehicle COMMANDS is
   the only thing that would. If a later change needs it, it belongs in the
   app's environment, never in the checkout. */
app.get('/.well-known/appspecific/com.tesla.3p.public-key.pem', (_req, res) => {
  let pem;
  try {
    pem = readFileSync(
      join(__dir, 'public', '.well-known', 'appspecific', 'com.tesla.3p.public-key.pem'), 'utf8');
  } catch { return res.status(404).end(); }
  res.setHeader('Content-Type', 'application/x-pem-file');
  /* Tesla re-fetches this to verify the domain still owns the key, so it must
     not be answered from a stale cache after a rotation. */
  res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
  return res.send(pem);
});

/* The driver's page, and every file under it: not there while it is off. */
app.use(door.page);
app.use(express.static(join(__dir, 'public'), {
  etag: true,
  setHeaders(res, path) {
    /* The service worker is the one file that must never be served stale.
       ─────────────────────────────────────────────────────────────────
       It decides what every OTHER file is answered from, so a copy cached
       for five minutes keeps a whole deploy out for five minutes, and a copy
       cached by a proxy for longer strands an installed app on an old shell
       with no way for the reader to tell. Browsers now revalidate sw.js on
       every update check by default; saying so here means nothing between
       here and the phone can decide otherwise. */
    if (path.endsWith('sw.js')) {
      res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
      return;
    }
    /* THE MODULE GRAPH MUST NOT RUN MIXED VERSIONS.
       ─────────────────────────────────────────────────────────────────
       Every .js here was served `max-age=300, stale-while-revalidate=604800`,
       and the paragraph above claimed that "picks up a deploy within one page
       load". It does not. stale-while-revalidate means the browser USES the
       stale copy now and fetches the new one for NEXT time — and each module
       is its own cache entry with its own freshness, so they drift apart.

       Measured on a real phone, 2026-09-06 06:36 Dubai, nine hours after the
       deploy that added the tile: the Today card rendered MONEY IN as an
       em-dash reading "no channel has been credited yet today", while a second
       card on the same screen read AED 2,616 and /api/day returned
       accounted 2616.27 on every one of six consecutive calls. The page was
       running a NEW api/public/m/screens.js — the tile is in it — against an
       OLD api/public/today.js, which has no `money` field to give it. Two
       figures for today on one screen, from one deploy, for up to seven days.

       So code revalidates and content does not. A .js or .css file is part of
       one program and is checked before use: max-age=0 costs a conditional
       request that answers 304 in a few bytes, and buys the guarantee that
       every module on screen came from the same deploy. /vendor and /fonts are
       unaffected — they are mounted above with immutable, being content that no
       deploy alters. index.html keeps revalidating for the reason already
       given: serving it stale is how a deploy fails to arrive at all. */
    const code = /\.(?:js|mjs|css)$/i.test(path);
    res.setHeader('Cache-Control', path.endsWith('index.html') || code
      ? 'public, max-age=0, must-revalidate'
      : 'public, max-age=300, stale-while-revalidate=604800');
    /* WHICH DEPLOY THIS CODE IS FROM, on every piece of it. Since pages load
       when they are opened (app.js PAGE_OF, FIX-STATUS LAZY), a tab opened
       before a deploy can ask for a page's module AFTER it — the new module,
       on top of the old ui.js and data.js it booted with: the mixed versions
       the paragraph above exists to prevent, and revalidation cannot, since
       the module was never in this tab before. So app.js asks for this
       header on its own app.js at boot and on the page's module as it loads
       it, and reloads rather than run the two together. The value is the
       service worker's fingerprint (shellHash): it changes exactly when the
       code does. */
    if (shellHash && (code || path.endsWith('.html'))) res.setHeader('X-FM-Build', shellHash);
  },
}));
/* The one page the staff are given for the first day (api/public/guide.html): it
   asks for no account and names no person. */
app.get('/guide', (_, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(join(__dir, 'public', 'guide.html'));
});
/* The sign-in page: its own small document, so it loads with no data and
   works whether or not sign-in is required yet. api/public/signin.html. */
app.get('/signin', (_, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(join(__dir, 'public', 'signin.html'));
});
app.get('*', (_, res) => {
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.sendFile(join(__dir, 'public', 'index.html'));
});

const port = process.env.PORT || 8080;
/* Listen first; serve data only once the schema is current. The 503 gate above
   holds every data route until migrate() resolves, so the failure this order
   used to invite — a half-built schema behind a green check — cannot recur,
   while the failure the old order caused (a busy database reading as a failed
   deploy) cannot either. A migration that REJECTS still exits: better a dead
   process the platform replaces than a live one lying about its schema. */
const server = app.listen(port, () => log.info('api', `listening on :${port} (migrations pending)`));
migrate()
  .then(() => {
    migrationsDone = true;
    log.info('api', 'migrations complete — serving');
    /* The first Owner, from BOOTSTRAP_OWNER_EMAIL + BOOTSTRAP_OWNER_PASSWORD_HASH,
       once and only while no Owner exists (api/access/service.js). Then the
       hourly housekeeping: dormant accounts suspended, ended grants marked. */
    bootstrapOwner(pool, { log: (m) => log.info('access', m) })
      .catch((e) => log.error('access', 'owner bootstrap failed', { err: String(e).slice(0, 200) }))
      /* Then the hosting's way back for an Owner who cannot get in: OWNER_RESCUE,
         once per value (api/access/rescue.js). A practice server sends nothing. */
      .then(() => bootRescue(pool, { log: (m) => log.warn('access', m), ...(payPractice() ? { value: '' } : {}) }))
      .catch((e) => log.error('access', 'OWNER_RESCUE failed, nothing was sent', { err: String(e).slice(0, 200) }))
      /* And whether the two-step secrets still open with today's key. */
      .then(() => keyState(pool)).then((k) => { if (k && !k.ok) log.error('access', k.detail); })
      .catch((e) => log.warn('access', 'the key of the stored secrets could not be checked', { err: String(e).slice(0, 160) }));
    /* TARGET_SEED, once: the revenue target and trips a day the operator asked
       for on 2026-10-02, the same way the first Owner is created above. A no-op
       once applied, and it never overwrites a month that has a target. */
    applyTargetSeed(pool, { log: (m) => log.info('target', m) })
      .catch((e) => log.error('target', 'target seed failed', { err: String(e).slice(0, 200) }))
      /* Then, once per month, a month saved under the equal split is re-shaped
         by weekday from today — its month target and its days gone kept
         exactly (api/revenue_target.js applyWeightCutover; the operator,
         2026-10-11). A no-op once a month's latest save carries weights. */
      .then(() => applyWeightCutover(pool, { log: (m) => log.info('target', m) }))
      .catch((e) => log.error('target', 'weekday re-shape failed', { err: String(e).slice(0, 200) }));
    const tidy = () => accessHousekeeping(pool, { log, mail: true })
      .catch((e) => log.warn('access', 'housekeeping failed', { err: String(e).slice(0, 160) }));
    setTimeout(tidy, 60_000);
    setInterval(tidy, 3600_000).unref?.();
    /* The day everybody must sign in, to the minute, and the roles that wait for an
       Owner told to that Owner (api/access/golive_routes.js goliveSweep). */
    const golive = () => goliveSweep(pool, { log })
      .catch((e) => log.warn('access', 'the go-live minute failed', { err: String(e).slice(0, 160) }));
    setTimeout(golive, 20_000);
    setInterval(golive, 60_000).unref?.();
    /* A command to a Tesla that a restart left open is ended within minutes, and
       where a car was is forgotten after 30 days, whether or not anybody opens the
       page or sends another (src/tesla_control.js closeLost). */
    const lostCommands = () => closeLost(q).catch((e) => log.warn('tesla-control', 'open commands could not be ended', { err: String(e).slice(0, 160) }));
    setTimeout(lostCommands, 15_000);
    setInterval(lostCommands, 60_000).unref?.();
    /* The payout table is filled by the worker's rollup pass. On the deploy
       that transitions it from a view — and on any fresh database — it is
       empty until that pass runs, which is up to a quarter hour of every money
       figure reading zero. Fill it here once, in the background, if the data
       exists and the table does not reflect it; the advisory lock inside
       refreshRollups makes racing the worker harmless. */
    q(`SELECT (SELECT count(*) FROM driver_payout_day) = 0
           AND EXISTS (SELECT 1 FROM driver_performance) AS empty`)
      .then(([r]) => (r?.empty ? refreshRollups() : null))
      .catch((e) => log.warn('api', 'payout boot-fill skipped', { err: String(e).slice(0, 120) }));
    /* Warm the cache in the background as soon as the data moves, so the first
       reader after a collection is not the one who pays for the aggregate.
       See api/warm.js. WARM=off to leave it cold. */
    // The cache needs the real port too, to re-request a stale key on itself.
    cache.setPort(server.address().port);
    // The API's own view, so the Settings page can show both and name the
    // difference rather than presenting one process's environment as the truth.
    recordCredentialVisibility('api')
      .catch((e) => log.warn('api', 'credential visibility', { err: String(e).slice(0, 120) }));
    startWarmer({
      // From the listening socket, not the configured value: with PORT=0 the
      // real one only exists once the server is up, and warming the wrong port
      // fails silently and looks like a cache that never fills.
      port: server.address().port,
      pool,
      enabled: String(process.env.WARM || '').toLowerCase() !== 'off'
        && String(process.env.CACHE || '').toLowerCase() !== 'off',
    });
    /* The credential banner, pushed to the operator's phone through ntfy when
       a row changes. Silent until NTFY_TOPIC is set. See api/alerts.js. */
    startAlerts({ q, enabled: String(process.env.ALERTS || '').toLowerCase() !== 'off' });
  })
  .catch((e) => { log.error('api', 'migrate failed — refusing to serve', { err: String(e) }); process.exit(1); });
