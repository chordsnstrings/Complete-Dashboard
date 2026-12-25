/* Every read endpoint should be reachable from the dashboard.
   ──────────────────────────────────────────────────────────────────────────
   /api/trend/monthly, /api/breaks and /api/events were built, tested, deployed
   — and nothing in the UI ever called them, so the causal analysis they exist
   for was invisible for weeks. Same for product-tier economics, tips, payout
   components and the weather overlay. Nobody noticed because nothing failed.

   This makes that failure loud. An endpoint may be exempt, but only by being
   named here with a reason. */
import { readFileSync, readdirSync } from 'node:fs';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

// Every module that mounts routes, discovered rather than listed: a new route
// file added to api/ was previously invisible to this check, which is how the
// probe endpoints could be exempted here while not appearing in the route list
// at all.
const server = readdirSync('api')
  .filter((f) => f.endsWith('.js'))
  .map((f) => readFileSync(`api/${f}`, 'utf8')).join('\n');
/* swr.js is excluded because it lists the endpoints the client must NOT serve
   from its cache — a realtime feed, a freshness report. Those are references to
   endpoints in order to avoid them, which is the opposite of using one, and
   counting them made /api/health and /api/ready look reachable from the UI
   while also being exempted. */
const ui = readdirSync('api/public')
  .filter((f) => f.endsWith('.js') && f !== 'charts.js' && f !== 'swr.js')
  .map((f) => readFileSync(`api/public/${f}`, 'utf8')).join('\n');

const routes = [...new Set([...server.matchAll(/app\.(?:get|post)\((['"])(\/api\/[^'"]*)\1/g)].map((m) => m[2]))].sort();

/* A plain substring test reports /api/vehicle/drivers as used because
   /api/vehicle/drivers-detail contains it. Require the next character to end
   the path — a quote, a query string, or a template hole. */
/* A `:param` segment is used where the page fills it in: `${a.id}` in a
   template string, or a literal value. /api/fleets/accounts/:id is called as
   `/api/fleets/accounts/${a.id}` and was reported as never called. */
const usedInUi = (route) => new RegExp(
  route.split('/').map((seg) => (seg.startsWith(':')
    ? '(?:\\$\\{[^}]+\\}|[^/\'"`?${}]+)'
    : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/')
  + `(?=['"\`?&]|\\$\\{|$)`, 'm').test(ui);

/* Endpoints that legitimately have no UI consumer. Each needs a reason, so
   adding one is a decision rather than a shrug. */
const EXEMPT = {
  /* /api/unauthorized/attributed WAS here too, and its exemption said in so
     many words to delete this entry when the fleet-wide list landed. It has
     landed: api/public/segments.js calls it, #segments is registered in the
     rail as "All unauthorized trips", and every row on that list now carries
     the tier, the candidates and the evidence sentence beside the journey.
     Left in place the entry would fail the last check in this file — "no
     endpoint is exempted while also being used" — which is the check that
     stops an expiry condition from quietly becoming permanent. */
  /* /api/driver/unauthorized WAS here, and its exemption said in so many words
     to delete this entry when the driver tab landed. It has landed: the
     Unexplained trips tab (DRIVER_TABS, id 'unauthorized' — in
     api/public/pagemeta.js since 2026-10-27; drawn by driver.js) calls it, and so does the Trips tab beside it, which
     interleaves the attributed journeys with the bookings. Left in place the
     entry would now fail the last check in this file — "no endpoint is
     exempted while also being used" — which is the check that stops an
     exemption outliving the reason for it. */
  /* The public driver API is read by ANOTHER site (FIX-STATUS PUB), not by
     this dashboard; test/public_api.test.mjs exercises every one of them. */
  '/api/public/v1/drivers': 'read by another site, not by this dashboard (public driver API)',
  '/api/public/v1/drivers/:id': 'read by another site, not by this dashboard (public driver API)',
  '/api/public/v1/drivers/:id/photo': 'read by another site, not by this dashboard (public driver API)',
  '/api/tesla/keeper/key': 'answers one GitHub job and no screen (api/tesla_keeper_routes.js)',
  '/api/tesla/keeper/token': 'answers one GitHub job and no screen (api/tesla_keeper_routes.js)',
  '/api/unauthorized/attributed/plan': 'operator tool: EXPLAIN (ANALYZE, BUFFERS) of the exact '
    + 'statement /api/unauthorized/attributed sends, built from the same attributedStatements() the '
    + 'route runs so it cannot explain a copy. It exists because the database is not reachable from '
    + 'a workstation here — the proxy allows HTTPS only — and on 2026-09-16 two diagnoses read out '
    + 'of the source were plausible, true about the code, and both wrong: the endpoint answered an '
    + 'EMPTY window in 67-109 s and the plan was the only thing that named the cause (92.55 s of '
    + 'LLVM JIT for a query that executes in 24.7 ms). Not on a page, deliberately: it is as '
    + 'expensive as the query it explains.',
  /* DELETE THIS ENTRY WHEN THE CASH SURFACE LANDS. The last check in this
     file — "no endpoint is exempted while also being used" — is what stops
     that from being forgotten: the moment a page calls this route, leaving the
     exemption here turns the suite red. */
  '/api/ledger/cash-position': 'measurement, not a feature: it surfaces '
    + 'driver_statement_day.unremitted — the operator\'s own "still-unremitted balance" '
    + '(sql/schema_v25.sql:14), written on every statement import since that file shipped and '
    + 'read by NOTHING. A grep for the column across api/ and src/ returned three hits, all '
    + 'inside the INSERT in /api/import/statement-days, so nobody — including the accounts team '
    + 'maintaining it — could see what it holds, for whom, or how current it is. The advance '
    + 'ledger\'s exposure ratio needs a cash POSITION and this is the only source that holds '
    + 'one; whether it is populated decides the whole cash design, and that question has to be '
    + 'answered on production before a page is built against the answer. Deliberately not wired '
    + 'to a view yet for that reason.',
  /* /api/ledger/receipt/:sha WAS here, as "serves a stored receipt by digest,
     for an <img>". It was always used — as `/api/ledger/receipt/${sha}` — and
     only looked unused because this file matched a `:param` route literally.
     Found when the fleet-names routes (called the same way) read as orphans. */
  /* BUILD THE SCREEN THE FIRST TIME src/persons.js REPORTS needs_merge > 0.
     Until then this route has no work: the spine folds two person rows by
     itself while NEITHER carries a ledger entry, and it only stops — leaving
     the pair for this — once money is on one of them. The money ledger holds
     no entries at all today, so that has never happened.

     When it does, the screen belongs on #same-person: confirming a pair whose
     two people both carry a balance is exactly the moment somebody needs to
     say "yes, and move the money", with the preview this route already
     returns shown beside the two balances before they commit. */
  '/api/person/merge': 'folds two person records into one and re-points the ledger rows, '
    + 'with a permanent audit row naming every entry that moved so it can be undone by '
    + 'reading it. Built before the screen because src/persons.js needs somewhere to send '
    + 'the pairs it refuses to fold — see the note above for the condition that makes the '
    + 'screen due.',
  /* The chat assistant's (2026-10-13). Its tools live in api/agent_tools.js,
     which this file does not scan — every other route a tool reads is also a
     page's, so this never came up until a route existed for the assistant
     alone. */
  '/api/where': 'read by the chat assistant’s whereabouts tool (api/agent_tools.js) over the '
    + 'loopback, as the person asking: where a car was at a moment or over part of a day, in the '
    + 'gazetteer’s words. The map draws the same fixes from /api/map/journey and has no use '
    + 'for a worded answer',
  '/api/where/fleet': 'read by the chat assistant’s whereabouts tool for "where was every car at '
    + '9pm" — the same fixes the map holds, one per car, named. No page asks that question',
  '/api/trips/distance-bands': 'read by the chat assistant’s trip_distance_bands tool (2026-12-14): trips '
    + 'counted by their own distance into the slabs the person asks for ("≤ 1 km, > 1 to ≤ 3 km …"). '
    + 'No page draws a distance spread; the operator asked the chat for it',
  '/api/health': 'liveness probe for the platform, not for people',
  '/api/import/statement-days': 'operator tool: batched import of the daily ledger — driven by '
    + 'bin/import-ledger.mjs, not by a page',
  '/api/ready': 'readiness probe for the platform — checks the schema is complete before traffic is routed here',
  '/api/probe/uber/report-types': 'operator tool: asks the provider which reports this org can generate',
  '/api/probe/uber/report-columns': 'operator tool: reports one provider report’s column shape',
  '/api/probe/uber/rest': 'operator tool: reports the shape of the provider REST surfaces',
  '/api/probe/uber/driver': 'operator tool: asks Uber for one driver’s profile, to settle whether the '
    + 'provider publishes a rating at all. The roster has shown a column of dashes under a sentence '
    + 'saying no channel reports one; GetDriver returns recognitionRating and nothing here had asked',
  '/api/probe/uber/window': 'operator tool: asks the provider what it still holds for one window, '
    + 'to settle whether a gap in our history is recoverable or gone',
  /* Added by the independent review of the UTX branch (2026-11-12): the route
     shipped with no page and no entry here, so this file failed on it. */
  '/api/status/uber-live-money': 'operator read for the rollout of Uber’s live per-trip money '
    + 'feed (src/sources/uber_transactions.js, FIX-STATUS UTX): how many trips carry the feed’s '
    + 'provisional price, and whether its fares agree with the payments report’s on trips both '
    + 'have priced — the measurement that proves the fill rule safe, read by hand after the deploy. '
    + 'Each run is already on #sources through /api/status; no page shows the agreement yet',
  '/api/probe/uber/tier': 'operator tool: asks the Uber GraphQL surface whether it names a driver reward '
    + 'tier — Blue, Gold, Platinum, Diamond — by trying introspection, then a fixed list of candidate fields '
    + 'on GetDriver, then a fixed list of candidate operations. Every candidate is written in the file; nothing '
    + 'the caller sends becomes part of a query. Not a page: it answers whether a page COULD exist',
  /* The three Tesla routes, exempt again — and the history matters, because
     this exemption has been wrong once before. It originally read "the Tesla
     section renders from it", describing a page that did not exist: the API
     and the handshake were built and no page, no view and no rail row ever
     were. #tesla was then built and the exemption was correctly removed.

     #tesla has now been REMOVED, on the operator's instruction, after Tesla's
     stored access token expired and this server proved unable to mint a new
     one — Tesla refuses its network, so the page had been showing the vehicle
     register and no live data for days. The routes are deliberately kept:
     /api/tesla/connect and the /teslaredirect callback are the OAuth handshake
     by which a token is renewed, and deleting them would remove the only
     browser route back to a working integration. So this is an exemption with
     a true reason rather than a page that is coming back next week — restore
     it by rebuilding a view that calls them, not by editing this list. */
  '/api/tesla/status': 'was #tesla, removed. Reports whether the Tesla Fleet API client is '
    + 'configured, whether the fleet grant is in place, and why the live call is failing. Kept '
    + 'because it is how an operator checks whether a renewed token took, and it is the one '
    + 'endpoint that distinguishes a blocked integration from a broken one',
  '/api/tesla/connect': 'was #tesla, removed. Mints the Tesla sign-in URL that begins the OAuth '
    + 'handshake. Kept deliberately: with /teslaredirect it is the only browser route by which the '
    + 'expired access token can be renewed, and bin/tesla-token.mjs needs a machine Tesla answers',
  '/api/tesla/vehicles': 'was #tesla, removed. Asks Tesla itself what it will say about the 82 '
    + 'Teslas on the register. Kept so the integration can be proven working again the moment a '
    + 'token is renewed, without first rebuilding a page to call it from',
  '/api/probe/uber/timeline': 'operator tool: returns the raw driver_timeline_event rows for one '
    + 'driver on one day, with that day\u2019s trips beside them and the status vocabulary the '
    + 'feed actually uses \u2014 the spans every page derives are an inference, and when a page '
    + 'and the data disagree the spans cannot settle it',
  '/api/probe/zero-distance': 'operator tool: counts bookings marked COMPLETED that carry a '
    + 'fare and zero distance, by platform and by driver. Found on one driver as six Yango '
    + 'orders in eight minutes — ten seconds of driving each, 0.0000 mileage, 6-12 AED in cash, '
    + 'all marked complete. A trip that went nowhere and still charged is either a provider that '
    + 'does not report distance or a booking that did not happen, and the two have to be told '
    + 'apart before either is acted on. Not a page yet: this exists to size the thing first',
  '/api/probe/tesla/egress': 'operator tool: asks, FROM PRODUCTION, what Tesla\u2019s auth host '
    + 'and data host answer this server and what address the outside world sees us at. A code '
    + 'exchange here comes back as an Akamai block page rather than an OAuth refusal, which is '
    + 'the caller being refused and not the credential \u2014 and whether the data host is also '
    + 'refused decides whether any workaround exists. Sends no credential: an invalid grant and '
    + 'an unauthenticated GET are enough, because the measurement is HTML-versus-JSON',
  '/api/probe/uber/realtime': 'operator tool: asks the live per-trip transaction feed with the verb '
    + 'it documents (POST) rather than the GET all three existing probes send, and reports which '
    + 'parameter shape Uber accepts — the gate on getting Uber money at day grain instead of a '
    + 'weekly statement divided by seven',
  '/api/probe/uber/audit': 'operator tool: re-asks Uber for a window we already hold and compares its '
    + 'Trip UUIDs against ours, by hand and for a week at a time. The PAGE reads /api/coverage/verified, '
    + 'which is where the nightly audit job stores the same comparison for whole months — a report costs '
    + 'minutes at the provider and cannot be produced inside a page load',
  '/api/probe/bolt/payouts': 'operator tool: asks Bolt\u2019s Fleet Owner Portal what it has paid '
    + 'this company and on which date \u2014 getPayouts, getFleetBalanceSummary, '
    + 'getFleetBalanceDetails, three paths the collector has never called. It settles whether '
    + 'Bolt dates a payout individually (it does: `finished` is a unix second) before a collector '
    + 'is written against it. Not a page: it returns shape and totals, never a payout row.',
  '/api/probe/yango/weekly-rebuild': 'operator tool: puts Yango\u2019s weekly per-driver summary, '
    + 'rebuilt from the API key\u2019s trips and ledger, beside every week the console delivered, so '
    + 'the rebuild is checked before the collector writes it (src/yango_rebuild.js). Database only; '
    + 'read once per decision, not a page',
  '/api/probe/yango/ledger': 'operator tool: asks BOTH v1 and v2 of Yango\u2019s transactions '
    + 'paths side by side, because src/sources/yango.js records a v1 404 and concludes the ledger '
    + 'is unreachable \u2014 while Yango publishes no v1 under Transactions at all. Two 404s and '
    + 'two 200s means the ledger is collectable off the API key; four 404s means something else '
    + 'entirely, and the two are not worth guessing between. Not a page: shape and counts only.',
  '/api/probe/yango/keyapi': 'operator tool: asks whether Yango\u2019s key-based Fleet API — '
    + 'fleet-api.yango.tech, X-API-Key and X-Client-ID, no cookie — will answer this park, and '
    + 'which of four written-down client id shapes it accepts. It exists because the cookie route '
    + 'is refused at Yandex\u2019s edge from this host and no credential can move that; the key '
    + 'route has no session in it and nothing to re-paste weekly. Not a page: it answers whether a '
    + 'collector COULD be pointed there',
  '/api/probe/yango': 'operator tool: has this HOST report its own request to Yango — the park '
    + 'id\u2019s shape, whether it matches the one the session cookie itself names, and the two '
    + 'status codes with and without the cookie. It exists because the same request answered 200 '
    + 'from one host and 403 from the deployed one on 2026-09-07, and no page can settle which of '
    + 'those two facts is about the credential and which is about the caller. Not a page: it '
    + 'answers a question a person asks once, from a terminal, when a feed goes dark',
  '/api/probe/fms/window': 'operator tool: the same question of FMS, whose history has a 152-day hole. '
    + 'Our records say those windows were asked and answered empty, and an empty list is '
    + 'indistinguishable from a malformed request in a row count — this asks again and reports the shape',
  '/api/probe/movement': 'operator tool: asks four documented movement surfaces we have never called — FMS '
    + 'GetVehicleActivity, Yango\u2019s order track, Bolt\u2019s getFleetStateLogs, CABMAN\u2019s fix cadence — and '
    + 'reports their shape, so whether to collect them is decided on measurements. Asked once per question, '
    + 'from a terminal; not a page',
  '/api/driver/vehicles': 'the per-vehicle rollup of /api/driver/custody, which is what the page draws; '
    + 'kept because it is an address somebody may have bookmarked, and it now resolves the whole person '
    + 'and honours the window rather than answering about one account and all of history',
  '/api/vehicle/drivers': 'the day-by-day form of /api/vehicle/drivers-detail, which is what the page draws; '
    + 'kept for the same reason, and it 404s an unknown plate now rather than rendering it as a car that '
    + 'did nothing',
  '/api/driver/photo/:platform/:id': 'the driver photographs, and the one route whose address the pages never spell. It is minted server-side by photoHref() in api/redact.js and reaches the browser as the picture_url field of a driver row, so an <img> asks for it without any file under api/public ever naming it — this check reads the page sources, and there is nothing there to read. Its reachability is proven instead by test/driver_photo.test.mjs, which asserts that the directory and the profile both emit exactly this address and that neither emits Uber\u2019s expiring one',
  '/api/vehicles': 'the busiest-first form of /api/vehicles/directory, which is what both panels on '
    + '#vehicles now read — the directory already returns plate and trips for every vehicle, and asking '
    + 'the same question twice cost 12s of a 44s cold load at a 365-day window. Kept as a route because '
    + 'it is an address somebody may have bookmarked',
  '/api/money/split/drivers': 'the fleet\u2019s Net Revenue split over people, by window or (daily=1) by day. '
    + 'The pages read the same rows joined onto the driver ledger, at /api/economics/drivers?net=1; this is '
    + 'the bare split the driver pages of MASTER-PLAN stage 2 read by day. Delete this entry when one does',
};

check('routes were found to check', routes.length > 40, String(routes.length));

const orphans = routes.filter((r) => !usedInUi(r) && !(r in EXEMPT));
check('every endpoint is reachable from the UI', orphans.length === 0,
  orphans.length ? `\n      orphaned: ${orphans.join('\n      orphaned: ')}` : '');

// An exemption that no longer names a real route is stale bookkeeping.
const stale = Object.keys(EXEMPT).filter((r) => !routes.includes(r));
check('no exemption names a route that no longer exists', stale.length === 0, stale.join(', '));

// An exemption for an endpoint the UI does use should be removed.
const pointless = Object.keys(EXEMPT).filter((r) => usedInUi(r));
check('no endpoint is exempted while also being used', pointless.length === 0, pointless.join(', '));

console.log(`\n  ${routes.length} endpoints, ${Object.keys(EXEMPT).length} exempt`);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
