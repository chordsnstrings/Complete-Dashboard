import { internalHeaders, isInternal } from './access/internal.js';
import { parseRlsCacheKey } from '../src/fleet_scope.js';
import { dubaiIso } from '../src/util.js';
import { overnightOpen } from './overnight.js';
import { createHash } from 'node:crypto';
/* Response cache for read endpoints.
   ─────────────────────────────────────────────────────────────────────────
   Every /api GET here answers a question about data that changes only when the
   collector writes — every thirty minutes, plus a quarter-hourly rollup. Two
   people opening the same page in the same minute run the same aggregate
   twice, and one person moving between tabs runs each of them again on the way
   back. On a small managed Postgres that is most of the load, and it showed:
   the same endpoint measured 4.3s and 9.5s ten minutes apart, the difference
   being what else happened to be running.

   Keyed on a DATA VERSION rather than a clock. A time-to-live has to choose
   between serving stale numbers and expiring answers that are still perfectly
   good; the version is derived from when the collector and the rollups last
   finished, so an entry is valid exactly as long as the data behind it has not
   moved. Nothing is served from before a write, and nothing is discarded
   because a timer went off.

   What it must not do, each checked in test/cache.test.mjs:
     - cache anything but a 200. An error cached for half an hour is an outage.
     - cache a mutation, or a route whose whole job is reporting freshness.
     - collapse two different questions into one answer. The key is the whole
       URL, query string included: ?days=7 and ?days=90 are different questions
       sharing a path.
     - grow without bound. */

/* WHAT MOVES THE VERSION — and the one run that must not.
   ─────────────────────────────────────────────────────────────────────────
   The latest finish of a collection run or a rollup, EXCEPT a run in mode
   'realtime'. That mode is CABMAN's five-minute tick (src/run.js cabmanTick →
   src/sources/cabman.js collect), and all it writes is telemetry_snapshot —
   positions. It writes no trip and no money.

   It moved the version anyway, every five minutes, and that was most of the
   database's load. Measured on production 2026-09-29: x-data-version changed
   at 14:15:02, the CABMAN tick; every cached entry went stale at once; the
   warmer (api/warm.js) started its 89 aggregates again, and a pass took
   519–1,050 s, so it never stopped; the API logged 1,332 statements over
   2.5 s in 62 minutes and pages queued behind them (docs/AUDIT.md, "Page load
   times on production").
   What excluding it changes, exactly: the live views (/api/live, /api/track)
   are on NEVER and read positions on every request, as before. Three CACHED
   answers also read positions — /api/kpis' vehicles-reporting counts,
   /api/vehicles/feeds and /api/sensor-health — and those now refresh when the
   next rollup or collection moves the version (a rollup runs at :15 and :45
   and after each thirty-minute collection, so at most about twenty minutes)
   instead of every five. The FMS and Uber live
   ticks (src/run.js liveStatusTick, every 120 s) write positions with no
   collection_run at all and never moved the version, so this puts CABMAN on
   the rule the other two feeds were already on. Every answer still carries
   x-data-version and, when stale, x-cache-age. A collection or rollup that
   writes trips or money moves the version exactly as before.
   ONE EXCEPTION, deliberate (2026-11-12, FIX-STATUS UTX): Uber's live money
   feed (src/sources/uber_transactions.js) also logs 'realtime', and it DOES
   write money — trip.price, provisionally. Four runs an hour moving the
   version would put the warmer back where CABMAN had it; as 'realtime' a
   price it fills reaches cached answers with the next rollup or incremental,
   which starts eight minutes after each of its runs. Do not read 'realtime'
   here as "writes no money"; that file says why at its MODE.
   Shared with api/warm.js, so the warmer and the cache agree on when the data
   moved. test/cache.test.mjs "a realtime tick does not move the version". */
/* l: a card ID link (POST /api/card/link) moves which driver a card payment
   is on, and so the netted ceiling and tiles (CARD-3b), without touching a
   run — the review of 2026-11-24 found the cached ceiling showing pre-link
   figures beside the live card panel. Count and newest decision, so an unlink
   moves it too. A machine's holder does the same (sql/schema_v184.sql), typed
   or taken back. */
export const VERSION_SQL =
  `SELECT (SELECT max(finished_at) FROM collection_run
            WHERE mode IS DISTINCT FROM 'realtime')     AS c,
          (SELECT max(finished_at) FROM rollup_state)   AS r,
          (SELECT (SELECT count(*)::text || ':' || coalesce(max(decided_at)::text, '') FROM card_id_link) || ',' ||
                  (SELECT count(*)::text || ':' || count(undone_at)::text FROM card_machine_hold)) AS l,
          /* d: a salary entry moves Driver pay on the Income Statement
             (REV1), and no collection run or rollup does — count and newest
             id, so a reversal moves it too. */
          (SELECT count(*)::text || ':' || coalesce(max(id)::text, '') FROM driver_ledger) AS d,
          /* i: an investor marked, moved on or given a fee moves Net Revenue
             and Investor fees on the Income Statement (api/investor.js).
             Only people who were ever an Investor count, so setting any other
             category moves nothing. */
          (SELECT (SELECT count(*)::text || ':' || coalesce(max(id)::text, '') || ':' || count(approved_by)::text FROM investor_fee) || ',' ||
                  (SELECT count(*)::text || ':' || coalesce(max(id)::text, '') FROM driver_category_change
                    WHERE person_id IN (SELECT person_id FROM driver_category_change WHERE category = 'investor'))) AS i,
          /* u: a decision about an unauthorized trip moves the recovered trips
             on the Income Statement without an entry in the ledger — choosing
             the trip or the booking lets its money count, or stops it. Every
             decision writes one history line, and none is ever removed. */
          (SELECT coalesce(max(id), 0)::text FROM unbooked_case_event) AS u`;

/* Bounded by bytes, not by entry count.
   400 entries was the first guess and it was wrong in both directions: the
   product has 35 views and offers five windows, so a single person exploring it
   passes 400 keys and starts evicting entries they are still using — measured
   at 4,852 misses against 810 hits, which is a cache paying its costs and
   returning almost nothing. And an entry is not a unit of anything: the driver
   directory is 172kb and a KPI row is under 1kb, so counting them treats two
   hundredfold different things as equal.

   64MB of JSON is a few thousand of the small ones or a few hundred of the
   large, which is the whole product across every window with room to spare, and
   is nothing next to the memory a Node process already holds.

   BYTES, MEASURED AS BYTES (2026-11-25). The cap counted `text.length` — UTF-16
   code units — and held the bodies as JS strings. A body with one character
   outside Latin-1 (every em dash, every Arabic place name, which is most of
   them) is stored two bytes a character, so "64MB" could hold ~128MB of heap
   on a 512MB basic-xxs. The audit of 2026-11-25 watched the API's memory climb
   43%→68% under sustained reading and the process restart twice. Bodies are
   now UTF-8 Buffers, counted by their byte length, under a 48MB cap. */
const MAX_BYTES = Number(process.env.CACHE_MAX_BYTES || 48 * 1024 * 1024);

/* Never cached, by prefix. /api/live and /api/track are realtime positions, and
   a minute old is simply wrong. /api/settings reads credential state.
   /api/rollups and /api/status are how a reader checks whether the data is
   fresh, which cannot itself be answered from a cache.

   /api/coverage/verified joins them for the same reason and one of its own.
   The cache invalidates on a version key bumped by a collection run or a
   rollup, and the nightly audit writes uber_trip_audit and neither — so the
   first time it ever produces a verdict, the panel keeps serving the cached
   "nothing has been verified yet" until some unrelated collector happens to
   run. Measured: the audit landed six months at 100% agreement and the
   endpoint went on reporting zero windows. It is a 26-row read, so there was
   never anything to save. */
/* /api/auth/ and /api/access/ FIRST, and above every other reason on this
   list: their answers are about the person asking (who they are, what they may
   see, the people they manage). Cached by URL they would be served to the next
   person to ask — measured in development on 2026-09-28: a cash-desk session
   was handed the Owner's whole Access overview as an x-cache: hit. */
/* …the questions drivers send about their pay and the switch of their own page
   (2026-12-28): each is read again straight after an answer or a switch, and
   both carry `may_switch`, which is about the person asking. */
export const NEVER = ['/api/tesla/control', '/api/tesla/commands', '/api/driver-questions', '/api/driver-page', '/api/costs/', '/api/cash/', '/api/card/machine', '/api/pay/', '/api/leavers', '/api/salik', '/api/fines', '/api/fleet/cars', '/api/upkeep/', '/api/auth/', '/api/access/', '/api/fleets', '/api/live', '/api/track', '/api/settings', '/api/rollups',
  /* To do: a line leaves the list the moment its job is done, and what is on it
     depends on who asks (RUN, 2026-12-28). */
  '/api/to-do', '/api/app-watch',
  '/api/status', '/api/health', '/api/ready', '/api/probe', '/api/cache-stats',
  '/api/coverage/verified',
  /* The public driver API keeps its own 60-second memo (api/public_api_routes.js).
     Cached here, the background refresh — which fetches over loopback — would
     store photo_urls built on 127.0.0.1 and hand them to the other site. */
  '/api/public/v1/',
  /* WHERE A CAR WAS (api/where_routes.js, 2026-10-13) — the same positions
     /api/live and /api/track read, and asked about today as often as about
     last week: "where is L19262 now" answered from a cache is the live-map
     error again. Two small index reads per call; nothing worth keeping. */
  '/api/where',
  /* THE TWO A PERSON'S OWN CLICK CHANGES.
     ───────────────────────────────────────────────────────────────────────
     Every other entry above is here because the answer moves faster than the
     cache. These two are here because the answer moves when the READER moves
     it, and the version this cache keys on only advances on a collection run
     or a rollup — a verdict on #same-person bumps neither.

     So without this, the sequence is: the reviewer clicks "Yes — one person",
     the POST lands and the fold is real, the page re-reads /api/same-person
     within the thirty-second TTL, gets the body from before the click, and
     redraws the pair exactly where it was. The click appears to have done
     nothing, and the obvious response to that is to click it again. The
     identity-links page reads the same verdict and would be stale in the same
     way. Both are small reads over one table; neither is worth a cache. */
  '/api/same-person', '/api/drivers/identity-links',
  /* …and the garage (api/garage_routes.js, 2026-12-25), where every page is
     redrawn from a fresh read after a save: opening a visit, a work line, a
     reason, a dismissed question. None of them advances the version, so the
     list came back as it stood before the save. The routes answer
     Cache-Control: no-store, which this middleware does not read. Tesla's own
     answers (api/tesla_fleet_routes.js) go with them: each carries the car's
     garage visit, and the readings land as 'realtime' runs, which are outside
     the version on purpose. */
  '/api/garage/', '/api/tesla/',
  /* …and the drivers HR writes down (api/people_routes.js, 2026-12-28): the
     mobile, the fleet and the accounts of a driver are typed on the very page
     that reads them again. */
  '/api/people/',
  /* …and the accidents (api/accident_routes.js): recorded, claimed on, paid,
     decided, and the page read again straight after each. */
  '/api/accidents',
  /* …and the unauthorized trips people decide about (api/unbooked_routes.js):
     every page of them is read again straight after a save. */
  '/api/unbooked/',
  /* …and PowerDrive's wallets (api/charging_routes.js, 2026-11-03), whose
     "Wallets to confirm" queue is answered by a click on the Charging page —
     the same failure, a confirmed pair redrawn as still waiting. The four
     reads under /api/charging/ are small (a few hundred linked customers, the
     sessions by an index on started_at), and the wallet balances themselves
     move on PowerDrive's six-hourly run, so none is worth a cache. */
  '/api/charging/',
  /* …and the card-machine payments (api/card_routes.js, FIX-STATUS CARD-2):
     the same failure, found on production 2026-11-23 — /api/card/review came
     back x-cache: stale, 45 minutes old, so a "Link to a driver" click would
     redraw the ID as still unplaced. A link moves which driver a payment is
     on, and advances no version, so every card read is live; each is a few
     grouped reads over ~8,000 rows. */
  '/api/card/',
  /* THE REVENUE TARGET, which the Owner's save and the trips-a-day setting
     move (api/target_routes.js). Neither advances the version above, so a save
     would be answered with the target from before it — the same failure as
     the two above. Four grouped reads over the month; cheap enough live.
     Its hour-by-hour view is "so far today" and "by this minute", which a
     cached answer would freeze at the minute it was cached. */
  '/api/target', '/api/target/hours',
  /* THE LOW PERFORMERS' WATCH LISTS (api/lowperf_routes.js): a list changes
     on a click, which advances no version. The trailing slash is the point:
     /api/lowperf/watch and /api/lowperf/watch/:id are never cached, while the
     list itself, /api/lowperf, IS — under a key that carries the revenue
     target as well as the data (SALTED below). It sat here whole until
     2026-10-20, and every open of the page was a 6-7 s aggregate. */
  '/api/lowperf/',
  /* DRIVER CATEGORY (api/driver_category_routes.js, FIX-STATUS DCT): the same
     failure again — a category set on the page advances no version, so a
     cached list would redraw the driver as Not yet set straight after the
     save. One read over 323 person records; live. Covers the history too. */
  '/api/driver-category',
  /* EACH CAR'S FILE (api/car_routes.js, api/car_handover.js): a plate, a
     contract, a paper or a handover saved on the page moves no version, so the
     page's own redraw came back as it stood before the save (the review of
     2026-12-25; the routes answer no-store, which this middleware does not
     read). */
  '/api/cars/',
  /* THE SHIFT PLAN, WRITTEN TEXTS AND COMPLAINTS (RUN, 2026-12-28): each page
     draws itself again straight after a save, and a save here moves no version. */
  '/api/shift/', '/api/texts', '/api/desk/',
  /* THE CREDENTIAL BANNER, which a Settings save changes.
     ───────────────────────────────────────────────────────────────────────
     A save tests the value it stored and rewrites the banner rows
     (api/save_check.js), and the page redraws the banner straight after. The
     version above advances on a collection run or a rollup, and a save is
     neither, so the redraw was answered with the banner from before the save:
     the red row the operator had just fixed. Uncached it costs about 0.1-0.2s
     over /api/health (0.77s against 0.55-0.71s from outside, measured
     2026-09-23), one ~30-row read and the latest run per source. */
  '/api/auth',
  /* THE HR ROSTER, which an upload changes. A commit writes hr_roster_upload
     and moves neither a collection run nor a rollup, so a cached copy would
     answer the page's own redraw with the roster from before the upload — the
     import would look as though it had written nothing, and the next move is
     to upload the same file again (which the duplicate check then refuses,
     confirming the wrong story). A few hundred rows; nothing worth caching. */
  '/api/hr-roster',
  /* …and the papers, notes and office people typed by hand (api/hr_routes.js):
     each page is read again straight after a save. */
  '/api/hr/', '/api/driver-notes',
  /* THE MESSAGES, which answer only a signed-in person (api/sms_routes.js
     signedIn(): "they carry drivers' mobile numbers and what was texted to
     them"). That check lives in the HANDLER, and a hit here is served
     before the handler runs — so once anyone signed in had opened the
     Messages page, an anonymous visitor in open mode asking the same address
     was handed the cached log, mobile numbers and texts, without the check
     ever running. One-fleet narrowing (2026-11-12) made the address of a
     one-fleet reader's log predictable too (`?fleet=…&_fmfleet=…`). Found in
     review, 2026-11-12, and proven in test/access_one_fleet.test.mjs §15.
     LIMIT 200 over one indexed table; the preview is a dry run of the next
     batch, which a cached copy would freeze. Neither is worth a cache. */
  '/api/sms/',
  /* WHERE THE MONEY IS (api/where_money_routes.js). A hand-in or a hotel
     payment moves none of VERSION_SQL's inputs, so a cached statement redrew
     the driver still holding the cash after "Received" — and invited the desk
     to record it again (review of 2026-12-24). Read fresh every time. */
  '/api/money/', '/api/driver/money-statement',
  /* HOTEL INVOICES (api/hotel_invoices.js): the page opens the draft, the number
     or the payment a person saved a moment ago, and none of them moves the
     version. */
  '/api/hotel-invoices'];

/* ONE DAY OF ONE DRIVER, WHEN THE DAY IS TODAY (2026-10-13).
   /api/driver/day for a past day only changes when a collection lands, which
   is what the version above follows. For TODAY it carries Uber's live status
   and the car's position up to the minute — and a cached answer froze "online
   since 07:04 … now" at the moment it was cached, for a driver who had since
   gone offline (the independent review of 2026-10-13). So today's day is
   computed on every read; every other day is cached as before. Dubai's
   calendar, the server's clock. */
const neverToday = (req, path) => (path === '/api/driver/day'
  && String(req.query?.day || '').slice(0, 10) === dubaiIso())
  /* Uber online by hour (api/online_hours_routes.js): today's hours past the
     timeline's last run come from the live status feed, which moves every two
     minutes and advances no version. A missing ?day= IS today. Past days are
     the stored record and cache like any other page. */
  || (path === '/api/online/hours'
    && (String(req.query?.day || '').slice(0, 10) || dubaiIso()) === dubaiIso())
  /* Late starts (api/late_own.js, OPS 2026-12-30): today's list follows the
     live status of every two minutes and the calls people write down, and
     neither moves the version: a driver just rung came back as not rung yet,
     and one who had come online was still on the list to ring. A call about a
     past day is not made, so past days cache as before. */
  || (path === '/api/online-time'
    && String(req.query?.day || '').slice(0, 10) >= dubaiIso())
  /* Flights landing and the fleet's airport trips (api/airport_routes.js,
     review of 2026-11-16, FIX-STATUS FLT-R6): today's hours are OpenSky's
     live final-approach estimates, written every two minutes by a tick that
     logs mode 'realtime' and so advances no version — and the answer's own
     clock decides which hours are past. Cached, it froze "so far" and the
     hour in progress until the next collection. A missing ?day= IS today.
     A past day moves only with a collection, and caches like any other. */
  || (path === '/api/airport'
    && (String(req.query?.day || '').slice(0, 10) || dubaiIso()) === dubaiIso())
  /* Where the car was, all day (api/vehicle_routes.js, WHR 2026-11-16):
     today's segments grow with every CABMAN tick (every five minutes, mode
     'realtime', no version) and its last stretch is "no fix since …". A
     missing ?day= with no ?to= IS today; a week that reaches today is today
     too. A past day moves only with a collection, and caches as before. */
  || (path === '/api/vehicle/whereabouts'
    && (String(req.query?.day || '').slice(0, 10) || String(req.query?.to || '').slice(0, 10) || dubaiIso()) >= dubaiIso())
  /* Where each car spent the night (api/overnight.js, OVN 2026-11-16): a
     night whose READ (to 12:00 Dubai on D+1 — its window is 00:00–05:00, but
     when the car left and whether a quiet FMS unit has reported since are
     read on to noon) has not ended is read to NOW — "parked so far", "still
     there at 06:10", "no fix since 22:30" — and the fixes behind it arrive on
     CABMAN's five-minute and FMS's two-minute ticks, which advance no
     version. The night asked is the range's end, else ?night, else last
     night. Once the read has ended the answer moves only with a collection,
     and caches as before. The first draft closed at 05:00 and cached a
     "not reported since" that the next tick made false (review, OVN9). */
  || (path === '/api/overnight' && overnightOpen(req.query || {}));

/* AN ANSWER THAT ALSO MOVES WITH THE TARGET, KEYED ON IT (2026-10-20).
   ─────────────────────────────────────────────────────────────────────────
   /api/lowperf was on NEVER because every figure in it is a share of the
   revenue target, and the Owner's save (revenue_target), the trips-a-day
   setting (access_config) and the weekday weights a month learns
   (target_weights) all move it without moving the version. That was correct
   and it cost every reader the whole aggregate: measured on production
   2026-10-20, 6.2-7.7 s for the default view, 406 kB, every open, on the
   page and on the phone alike.

   Rather than leave it uncached, the key says what the answer was computed
   AGAINST. (The class rates, sql/schema_v111.sql, are a fourth table since
   2026-10-29: a class save moves every share on the page exactly as a month
   save does.) Three counts and three latest-write times over three small tables
   — every write to them is an INSERT or an upsert that stamps its time, so
   any save changes one of the six — and the Dubai day, because the default
   period ("the month so far, to yesterday") and which days count both turn
   at midnight. A save or a new day is then a key nobody has asked for yet:
   a miss, computed live, never the answer from before it. The data moving
   underneath is the version, as for every other page: stale-while-
   revalidate, at most one collection behind and saying so in x-cache.

   Carried in the key as a FRAGMENT. The stale refresh re-requests its key as
   a URL, and a fragment is never sent: the refresh reaches the same route,
   which salts its own key afresh — so a refresh that lands after a save
   files its answer under the new key, never the old one.

   Read on every request, unlike the version: a save must show on the very
   next read, which is the whole reason the route was on NEVER. One
   round-trip over a few tables of a few hundred rows.
   test/cache.test.mjs "the low performers". */
export const TARGET_SALT_SQL = `SELECT
  (SELECT count(*)::text || '/' || coalesce(max(set_at)::text, '-') FROM revenue_target) AS t,
  (SELECT count(*)::text || '/' || coalesce(max(set_at)::text, '-') FROM class_target) AS k,
  (SELECT count(*)::text || '/' || coalesce(max(created_at)::text, '-') FROM target_weights) AS w,
  (SELECT count(*)::text || '/' || coalesce(max(updated_at)::text, '-') FROM access_config) AS c,
  /* A car put in a garage, marked back or put out of service leaves or joins
     the day's cars (api/off_road.js), so every share on the page moves. */
  (SELECT count(*)::text || '/' || coalesce(max(id), 0)::text FROM garage_visit_event) AS g,
  (SELECT count(*)::text || '/' || count(ended_at)::text FROM car_out_of_service) AS o,
  /* a target set for one driver, or taken back (api/own_target.js) */
  (SELECT count(*)::text || '/' || count(undone_at)::text FROM driver_target) AS d`;
/* THE INCOME STATEMENT AND THE COST BOOK (docs/MASTER-PLAN.md Stage 3). A
   person who saves the month's pay looks at the statement next; an answer kept
   from before the save would still say it is missing. Everything a person can
   change under it is in the key: costs and who approved or turned them down,
   a driver's part decided, a statement loaded or taken out, a gap set aside, a
   month closed, a garage line. The collected figures move with the version, as
   everywhere. */
export const COST_SALT_SQL = `SELECT
  /* A car sold, corrected, or approved by the second person: the gain or the
     loss is a line of the statement (api/car_sales.js). */
  (SELECT count(*)::text || '/' || count(undone_at)::text || '/' || count(approved_by)::text FROM car_end) AS se,
  (SELECT count(*)::text || '/' || count(approved_by)::text || '/' || count(refused_by)::text FROM cost_entry) AS e,
  (SELECT count(decided_by)::text FROM cost_share) AS s,
  (SELECT string_agg(status || n, ',' ORDER BY status) FROM (SELECT status, count(*)::text AS n FROM statement_import GROUP BY 1) x) AS i,
  (SELECT count(*)::text || '/' || count(undone_at)::text FROM expected_exception) AS x,
  (SELECT count(*)::text FROM period_lock_event) AS l,
  (SELECT count(*)::text FROM cost_setting) AS t,
  (SELECT count(*)::text || '/' || count(voided_at)::text || '/' || count(second_id)::text FROM garage_line) AS g,
  (SELECT count(*)::text || '/' || count(approved_at)::text || '/' || count(dropped_at)::text FROM garage_second) AS gb,
  (SELECT count(*)::text || '/' || count(voided_at)::text FROM garage_invoice) AS gi,
  (SELECT count(*)::text || '/' || count(voided_at)::text || '/' || coalesce(string_agg(who_pays, ',' ORDER BY id), '-') FROM garage_visit) AS v,
  (SELECT count(*)::text || '/' || coalesce(max(id), 0)::text FROM driver_ledger WHERE type_code = 'salary') AS p,
  (SELECT count(*)::text || '/' || count(ends_on)::text || '/' || coalesce(max(ends_on)::text, '-') FROM overhead) AS o,
  (SELECT count(*)::text || '/' || count(undone_at)::text FROM overhead_bill) AS ob,
  (SELECT count(*)::text || '/' || count(undone_at)::text FROM overhead_skip) AS os,
  /* A type renamed or put out of use: the statement prints its name. */
  (SELECT count(*)::text FROM cost_type_change) AS ty,
  /* The car file: a price and how a car is held make its loss of value, a
     contract and a sale say which months ask for a bill, a plate says whose
     car a bill is. */
  (SELECT count(*)::text || '/' || count(undone_at)::text FROM car_plate) AS cp,
  (SELECT count(*)::text || '/' || count(undone_at)::text || '/' || count(approved_by)::text FROM car_holding) AS ch,
  (SELECT count(*)::text || '/' || count(undone_at)::text FROM car_contract) AS cc,
  (SELECT count(*)::text || '/' || count(undone_at)::text FROM car_end) AS ce,
  (SELECT count(*)::text FROM car_setting) AS cs,
  /* What the pay run took from drivers for tolls lessens the Salik line, and
     a fine nobody has decided is on What is missing (Stage 5). */
  (SELECT count(*)::text || '/' || coalesce(max(id), 0)::text FROM driver_ledger WHERE type_code = 'salik') AS ts,
  (SELECT count(*)::text || '/' || count(decision)::text || '/' || count(withdrawn_at)::text FROM fine_notice) AS fi,
  /* A month of end of service that came to nothing writes no cost, and still
     answers "End of service for November is not in". */
  (SELECT count(*)::text || '/' || count(undone_at)::text FROM service_month) AS sm`;
/* SETTLEMENTS RECEIVED says "the bank has it" for a matched bank line
   (api/bank_book.js). Whoever matches a line looks there next. */
export const BANK_SALT_SQL = `SELECT
  (SELECT string_agg(status || n, ',' ORDER BY status) FROM (SELECT status, count(*)::text AS n FROM bank_statement GROUP BY 1) x) AS s,
  (SELECT count(*)::text || '/' || count(undone_at)::text FROM bank_match) AS m`;
/* HOTELS OWED is the balance Hotel invoices opens with. A payment kept there and
   not here made the two pages of one balance say two sums until the next
   collection. */
export const OWED_SALT_SQL = `SELECT count(*)::text || '/' || coalesce(max(id), 0)::text AS p FROM hotel_payment`;
/* A PAPER TYPED BY HAND, AND A DAY OF LEAVE (api/hr_routes.js, RUN 2026-12-28).
   Papers due, the driver page and the plan of the day print the later of HR's date and the typed
   one, and Headcount prints who is away. Somebody who types either looks there
   next; the lists themselves move with the version, as before. */
export const PAPER_SALT_SQL = `SELECT count(*)::text || '/' || count(undone_at)::text AS p, (SELECT count(*)::text FROM hr_roster_upload) AS u FROM person_paper`;
export const AWAY_SALT_SQL = `SELECT count(*)::text || '/' || count(undone_at)::text AS a FROM person_absence`;
const SALTED = new Map([['/api/compliance/drivers', PAPER_SALT_SQL], ['/api/driver/profile', PAPER_SALT_SQL], ['/api/playbook', PAPER_SALT_SQL], ['/api/roster', AWAY_SALT_SQL], ['/api/lowperf', TARGET_SALT_SQL], ['/api/finance/income-statement', COST_SALT_SQL], ['/api/finance/payouts', BANK_SALT_SQL], ['/api/settlement/receivables', OWED_SALT_SQL]]);

export function responseCache({ pool, ttlMs = 30000, enabled = true, port, refreshConcurrency = 2,
  maxBytes = MAX_BYTES, dayOf = dubaiIso } = {}) {
  /* The port to re-request a stale key on. Set after listen, because with
     PORT=0 the real one does not exist until then. */
  let boundPort = port || null;
  const selfPort = () => boundPort;
  const store = new Map();          // url -> { version, at, body, type }
  let bytes = 0;                    // total held, kept in step with the store
  let version = 'boot';
  let checkedAt = 0;
  const stats = { hit: 0, stale: 0, miss: 0, skip: 0 };
  /* Keys with a background refresh already in flight. Without this a burst of
     readers on a just-invalidated page each start the same aggregate, which is
     the thundering herd the cache exists to prevent, arriving one moment
     later. */
  const refreshing = new Set();
  /* AT MOST `refreshConcurrency` BACKGROUND REFRESHES AT ONCE.
     ─────────────────────────────────────────────────────────────────────────
     A reader handed a stale answer starts that key's refresh, once per key —
     but a page is a dozen keys, so opening one page after the version moved
     started a dozen aggregates together, and two people opening two pages
     started twenty-four. The API has eight database connections
     (src/db.js). Measured on production 2026-09-29: a lookup as small as the
     credential banner's logged 5–7 s, which was its wait for a connection,
     not its own cost (docs/AUDIT.md, "Page load times on production").
     The reader is not the one waiting — they already have the stale copy — so
     there is no reason for their refreshes to go at once: they queue, two run,
     and the pool keeps room for the page requests nobody has an answer for
     yet. Each key is still refreshed exactly once, and every queued key is
     refreshed in the end. test/cache.test.mjs "refreshes run two at a time". */
  const queue = [];
  let active = 0;
  const pump = () => {
    while (active < refreshConcurrency && queue.length) {
      const key = queue.shift();
      active++;
      /* A narrowed reader's key (rls:<fleets>|<url>, src/fleet_scope.js) is
         not a URL: fetch the address inside it, and name the fleets so the
         gate recomputes under the same row-level security and files the
         answer under this same key. Every other key is fetched as before. */
      const scoped = parseRlsCacheKey(key);
      const url = scoped ? scoped.url : key;
      const headers = scoped ? { ...internalHeaders(), 'x-fm-rls': scoped.fleets.join(',') } : internalHeaders();
      fetch(`http://127.0.0.1:${selfPort()}${url}`, { headers })
        .then((r) => r.arrayBuffer())
        .catch(() => {})
        .finally(() => { refreshing.delete(key); active--; pump(); });
    }
  };

  /* Read order, not write order.
     ─────────────────────────────────────────────────────────────────────────
     Eviction below walks the Map from the front, and a Map iterates in
     INSERTION order — so without this the cache is FIFO, and the age of an
     entry is the only thing that decides whether it survives. Nothing about
     how often it is read enters into it.

     That is the wrong policy for this product, and measurably so. Production
     on 2026-09-06 reported hit 73, stale 140, miss 9,205 against 2,781 entries
     holding 66,851,649 bytes of a 67,108,864 cap — a cache 99.6% full, which
     is to say a cache evicting on nearly every write. api/warm.js refills the
     landing page's two heaviest answers (/api/economics/drivers at 480kb and
     /api/economics/assets at 275kb, per window) as soon as a collection moves
     the version; every exploratory request written after them pushed them out
     again before the person starting their shift arrived, so the first load of
     the first screen was a full aggregate every time — the exact cost this
     cache exists to remove.

     Moving a key to the back of the Map when it is READ makes the same
     eviction loop least-recently-used, which keeps the handful of answers
     everybody opens and drops the long tail of windows one person tried once.
     Both paths touch: a stale serve is a read, and its background refresh can
     fail — a rewrite is not guaranteed to follow. */
  const touch = (key, entry) => { store.delete(key); store.set(key, entry); };

  /* The version is the latest finish time of anything that writes: a collection
     run, or a rollup. Re-read at most every ttlMs, so the cache costs one small
     query per half minute rather than one per request — and that query is the
     only thing standing between a reader and a stale answer. */
  async function currentVersion() {
    if (Date.now() - checkedAt < ttlMs) return version;
    checkedAt = Date.now();
    try {
      const { rows } = await pool.query(VERSION_SQL);
      const iso = (v) => (v?.toISOString ? v.toISOString() : String(v ?? '-'));
      /* Every input, d, i and u included: d was read and never used until
         2026-12-25, so a salary typed on Monthly payroll left the Income
         Statement on its old answer until the next collection run. */
      version = `${iso(rows[0]?.c)}|${iso(rows[0]?.r)}|${rows[0]?.l ?? '-'}|${rows[0]?.d ?? '-'}|${rows[0]?.i ?? '-'}|${rows[0]?.u ?? '-'}`;
    } catch {
      /* If we cannot tell whether the data moved, assume it did. Serving a
         known-good answer would be faster and might be wrong, and no cache is
         worth a wrong number. */
      version = `unknown-${Date.now()}`;
    }
    return version;
  }

  const middleware = async function cache(req, res, next) {
    if (!enabled || req.method !== 'GET') return next();
    /* originalUrl, not req.path. Mounted with app.use('/api', cache), Express
       strips the mount point before the handler sees it — req.path is
       '/live/now', so every prefix in NEVER matched nothing and the realtime
       position feed and the credential state were both being cached. A guard
       that silently guards nothing is worse than no guard, because the list
       reads as if the question had been considered. */
    const path = req.originalUrl.split('?')[0];
    /* Lower-cased: Express routes ignore case, so /api/Public/v1/drivers reached the
       route while slipping past every entry here (independent review, 2026-12-16).
       Every NEVER entry is lower case. */
    const lower = path.toLowerCase();
    if (NEVER.some((p) => lower.startsWith(p)) || neverToday(req, path)) { stats.skip++; return next(); }

    // A background refresh must reach the route, not be handed the stale copy
    // it was sent to replace — which would leave the entry stale for ever.
    /* The warmer and the stale refresh identify themselves with the
       process's own internal token (api/access/internal.js) — `x-warm: 1`,
       which anybody could send, no longer means anything. */
    const warm = req.fm ? req.fm.kind === 'system' : isInternal(req);
    /* The access gate narrows a one-fleet reader's filter to their fleet and
       says so in fmCacheKey; the answer is cached under what was actually
       computed, never under the address typed. */
    let key = req.fmCacheKey || req.originalUrl;
    if (SALTED.has(path)) {
      /* If the target cannot be read, nothing can say whether it moved: the
         route answers live and nothing is kept, as when the version cannot
         be read. */
      let salt;
      try {
        const { rows } = await pool.query(SALTED.get(path));
        salt = createHash('sha1').update(`${dayOf()}|${Object.values(rows[0] || {}).join('|')}`).digest('hex').slice(0, 16);
      } catch { stats.skip++; return next(); }
      key = `${key}#t=${salt}`;
    }
    const v = await currentVersion();
    const hit = store.get(key);
    /* The version this answer describes, on every response — cached, stale or
       live. Two requests from one page can straddle a refresh: the headline
       comes from version N and the chart beside it from N+1, and their totals
       then differ by whatever landed in between. That is small and it is real,
       and a reader comparing two numbers deserves to be able to tell. It is
       also what turns a reconciliation check from flaky into precise: compare
       like with like, or fetch again. */
    res.set('x-data-version', v);

    if (hit && hit.version === v) {
      stats.hit++;
      touch(key, hit);
      res.set('x-cache', 'hit');
      res.set('content-type', hit.type);
      return res.send(hit.body);
    }

    /* Stale while revalidating.
       The version moves whenever a collection run or any of the three rollups
       finishes, which on this deployment is several times a quarter hour —
       faster than a warm pass can refill sixty entries. Measured in production:
       every request was a miss, because every entry was invalidated before
       anybody read it, and the cache did nothing at all for a first load.

       So a reader with a stale answer in hand gets it immediately and the
       refresh happens behind them. The data is at most one collection cycle
       old, on windows of seven to ninety days, and the response says so rather
       than implying it is current. Only a reader with no entry at all waits.

       Refreshed once per key: `refreshing` is what stops a burst of readers
       each starting their own copy of the same aggregate. */
    if (hit && !warm) {
      stats.stale++;
      touch(key, hit);
      res.set('x-cache', 'stale');
      res.set('x-cache-age', String(Math.round((Date.now() - hit.at) / 1000)));
      res.set('content-type', hit.type);
      res.send(hit.body);
      if (!refreshing.has(key)) {
        refreshing.add(key);
        queue.push(key);
        pump();
      }
      return undefined;
    }

    /* Intercepted on the way out rather than wrapping every route. res.json is
       what every route here answers with. */
    stats.miss++;
    res.set('x-cache', 'miss');
    const origJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode === 200) {
        /* SERIALISED ONCE (2026-11-25). This stringified the body for the store
           and then origJson() stringified it again to send it — two copies of
           the largest answers (the ledger's 741kb, the directory's 343kb) alive
           at once on every miss. The one Buffer is now both stored and sent;
           nothing in this app changes Express's JSON settings, so res.json and
           this produce the same bytes. */
        let text;
        try { text = Buffer.from(JSON.stringify(body), 'utf8'); } catch { return origJson(body); }
        try {
          /* Oldest first — a Map iterates in insertion order — and evicting
             until the new entry fits rather than one per write, or a single
             large response never makes room for itself. */
          /* Subtract before deleting. Replacing a key — which is what every
             refresh does — dropped the entry without crediting its bytes back,
             so the counter only ever rose and the cache would eventually evict
             everything while holding almost nothing. */
          const replacing = store.get(key);
          if (replacing) { bytes -= replacing.body.length; store.delete(key); }
          while (bytes + text.length > maxBytes && store.size) {
            const oldest = store.keys().next().value;
            bytes -= store.get(oldest).body.length;
            store.delete(oldest);
          }
          store.set(key, { version: v, at: Date.now(), body: text, type: 'application/json; charset=utf-8' });
          bytes += text.length;
        } catch { /* a body that will not be stored is still sent below */ }
        res.set('content-type', 'application/json; charset=utf-8');
        return res.send(text);
      }
      return origJson(body);
    };
    return next();
  };

  // For /api/cache-stats and for the tests, which need to see inside.
  middleware.stats = () => ({ ...stats, entries: store.size, bytes,
    bytes_cap: maxBytes, version });
  middleware.setPort = (p) => { boundPort = p; };
  middleware.clear = () => { store.clear(); bytes = 0; checkedAt = 0; };
  /* The counter recomputed from what is actually held. A running total that
     drifts from the store is the failure this cache already had once, and it is
     silent: the cache slowly evicts everything while reporting a size it does
     not have. */
  middleware.audit = () => {
    let real = 0;
    for (const v of store.values()) real += v.body.length;
    return { counted: bytes, actual: real, entries: store.size };
  };
  return middleware;
}
