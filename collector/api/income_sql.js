/* What the fleet took in, and which of the two kinds of money it is.
   ─────────────────────────────────────────────────────────────────────────
   Two channels report, and they do not report the same thing.

   FARES are per trip, from the trip feed: what a rider was charged. The hotel
   channel reports them for everything; Yango reports them for some of its
   work; the Uber trip export has no fare column at all.

   PAYOUTS are per driver per week, from driver_payout_day: a statement of what
   the platform actually paid the fleet, net of its commission. Uber's money
   exists only here, and Uber is roughly 90% of this fleet's bookings.

   They must never be added for the SAME platform. A payout is what is left of
   those same fares after commission, so a channel reporting both would be
   counted nearly twice. One figure is chosen per platform, and the choice is
   stated rather than blended, because a reader who cannot tell a gross fare
   from a net payout cannot check either number.

   Across platforms they do add: Uber's payout and the hotel channel's fares
   are money from different rides.

   This lived inside /api/revenue. /api/kpis then grew its own combined figure
   as `sum(fares) + sum(payouts)` over everything, which double-counts any
   platform reporting both — and the Overview and the Revenue page printed
   different totals for the same month. One rule, in one place, called by both.
   test/consistency.test.mjs is what caught the drift and now requires they
   agree. */

/* Which channels take a cut, and which invoice and keep it.
   ─────────────────────────────────────────────────────────────────────────
   Not derivable from the rows: a marketplace that does not publish its
   commission looks, in the data, exactly like a channel that takes none. It
   is a fact about the business and it is named rather than inferred.

   Uber's is measured at exactly 25% on every priced trip. Yango's is filed as
   price_platform_commission, around 23%, and is subtracted at collection.
   Bolt's is measured from its own orders (Egari's; Ecosine's are valued at
   the share those show), and Yango's from its ledger: src/driver_tiers.js
   COMMISSION_CTES, which api/where_money_routes.js and api/net_split.js read.
   This file does not take either off, so a figure chosen here on fares is
   still before that commission, and its note says where the commission is.
   (Until 2026-12-25 this comment and the note both said Bolt's had no surface
   that reports it and "is not published to us", for the same dates on which
   Where the money is printed it.) The hotel channel bills the property and
   keeps the invoice. */
import { peopleCountStored } from './custody_sql.js';

/* A PAYOUT ROW THAT CARRIES MONEY, and a payout DAY that is one.
   ─────────────────────────────────────────────────────────────────────────
   Two defects of one kind (CAL-R1 and CAL-M2, the calculation audit of
   2026-12-17), both from treating "a row exists" as "money was reported".

   PEOPLE PAID. Uber files a payout row and a statement row for EVERY account
   in the organisation, every period, zero weeks included: November 2026 holds
   7,260 Uber payout-day rows = 242 accounts × 30 days. Counting the people
   with a row answered 240 "drivers paid" on the Revenue page and the Finance
   Bank-collection tile, against 102 people whose payout was not zero (101
   drove on Uber that month). Egari alone read 73 against 29, and Yango's 11
   "paid" all received AED 0.00. The person fold was fixed long ago (FIX-STATUS
   P8); the zero rows never were. So a person is PAID only on a row whose
   earnings or cash is not zero — PAID_ROW below — and statement drivers the
   same on net or gross (platformStatements).

   PAYOUT DAYS. A payout covers DAYS, and coverage is what chooseBasis decides
   a channel's basis on. Yango's driver summary has carried no money field
   since the week of 2026-10-12 (src/sources/yango.js now stores those rows'
   earnings as NULL, schema_v139 restates the history), but the rows still
   arrive for their trips and hours — so counting the days that have a ROW
   said Yango's payout covered 87 of the 86 days it worked over the 90 days to
   2026-12-17, while money stood on 24 of them. That turned a payout over
   part of the window into basis 'payout', complete, and dropped the rest of
   Yango's fares without a word. A day is a payout day when its row carries
   earnings or cash, or when schema_v58 withheld the money because the daily
   grid already stated it (`grain_reason`) — that day IS covered, by the
   finer report, and the driver earned nothing on it. */
export const PAID_ROW = (a = '') =>
  `(${a}earnings <> 0 OR ${a}cash_earnings <> 0)`;
export const PAYOUT_MONEY_DAY = (a = '') =>
  `(${a}earnings IS NOT NULL OR ${a}cash_earnings IS NOT NULL OR ${a}grain_reason IS NOT NULL)`;

export const COMMISSION_CHANNELS = new Set(['uber', 'bolt', 'yango', 'careem']);

/* "did this ride complete", for a query that reads `trip` rather than the view.
   ─────────────────────────────────────────────────────────────────────────
   trip_norm derives `outcome` (sql/schema_v18.sql) and several hot queries
   deliberately read `trip` directly instead — person_key is a column of trip
   and joining the view for it cost a sequential scan at every window. Those
   queries already re-derive has_fare and has_distance in the same spirit, and
   this is the third of the same kind: the status list is schema_v18's, minus
   Bolt's `optional_ride_` prefix, which marks how an offer was MADE and not
   how it ended.

   Kept here rather than written out four times, and test/completed_sql.test.mjs
   asserts it agrees with trip_norm.outcome on every status spelling in the
   record — a re-derivation nothing checks is a re-derivation that drifts. */
export const COMPLETED_SQL = (col = 'status') =>
  /* Character for character schema_v18's `k.s`: btrim INSIDE the lower, then
     the prefix strip. Written without the btrim first, and the test caught it
     on ' Finished ' — which the view reads as completed and this did not. */
  `regexp_replace(lower(btrim(coalesce(${col}, ''))), '^optional_ride_', '')`
  + ` IN ('completed', 'finished', 'complete', 'closed', 'delivered')`;

/* "is this a fare", for a query that reads `trip` rather than the view
   (FIX-STATUS SIB1, 2026-12-17). Character for character sql/schema_v18.sql's
   has_fare: a price, and not a complimentary ride, whose price is what the
   ride would have cost and was charged to nobody. The driver page's heatmap,
   mix and territory read `trip` under the person predicate and summed or
   averaged price over every row — complimentary rides included — after
   CAL-R8 had taken them out of /api/mix. test/cal_siblings.test.mjs asserts
   this agrees with trip_norm.has_fare on every payment spelling it tries. */
export const HAS_FARE_SQL = (a = '') =>
  `(${a}price IS NOT NULL AND lower(coalesce(${a}payment_type, '')) NOT IN ('foc-complimentary', 'foc', 'complimentary'))`;

/* UBER'S OWN FEE ON ONE TRIP, from Uber's payments report (FIX-STATUS UNS,
   2026-12-18).
   ─────────────────────────────────────────────────────────────────────────
   THE DECISION. The operator, 2026-12-18: Uber days with no statement at all
   (October 2025 to February 2026) were valued at the trips' gross fares,
   about 25% above what the drivers earned — "calculate real figures based on
   Uber commission". Uber files no statement before 9 February 2026
   (driver_statement_day's first filed Uber day on production), so on every
   Uber day before it — and on any later person-day with no filed statement —
   the money was sum(price): what the RIDERS paid.

   THE FIGURE IS EXACT, NOT A RATE. Every Uber trip with a price since April
   2025 carries Uber's own fee on that trip, negative, in
   raw.uber_payments.service_fee, written by the payments walk
   (src/sources/uber.js FARE_WRITE_SQL). Measured on production 2026-12-18:
   October 2025, 29,153 trips, gross 1,705,648, fee −426,567; January 2026,
   27,857 / 1,620,233 / −404,831; the trips carrying a fee equal the trips
   carrying a price in every month from April 2025 to May 2026. fare + fee is
   exactly what Uber's statement net is built from (src/rollup.js
   NET_FARE_SQL: your_earnings − tip − taxes = fare + service_fee), so a day
   valued this way is on the statement's own basis, not on an assumed 25%.

   A TRIP THE REPORT HAS NOT REACHED keeps its price: the live transactions
   feed prices a trip within minutes and the payments walk adds the fee hours
   later (the last day of the running week). NULL here, and every caller
   counts such trips (uber_fee_bookings below) so the page can name them.

   READ FROM raw WITH A PATH OPERATOR, NOT A STORED COLUMN, AND NOT `->`.
   Measured on production 2026-12-18. trip.raw is stored inline and
   uncompressed (pg_column_compression NULL, 912 bytes average, TOAST 11 MB of
   a 2.3 GB table), so nothing is detoasted. What costs is the walk: written
   `raw -> 'uber_payments' -> 'service_fee'` (each `->` builds a new jsonb
   value) with the same chain again for the number, the per-platform fare sum
   over the 207,138 Uber bookings of the last 365 days went from 3.4–4.2 s to
   8.0–8.5 s with the fee and its count beside it. With `#>` / `#>>` (one
   walk, no intermediate value) the fee alone adds 0.3–0.9 s and the fee with
   its count 0.6–1.5 s, inside production's own run-to-run noise. Every
   stored fee is a JSON number (356,674 of 356,674), and the typeof test
   keeps a stray string from failing the whole statement. A stored column
   would need trip_norm to carry it (it cannot: the view's column list is
   frozen, COVERAGE "A VIEW DEFINED IN AN OLD FILE…") and a backfill
   rewriting 356,674 rows of a 1.1 GB heap — the bloat sql/schema_v117.sql
   declined for price_source.

   The platform test comes FIRST and alone: CASE branches are evaluated in
   order, so a Bolt, Yango or hotel row never has its raw walked. `a` is the
   alias prefix of a row carrying `platform` and `raw` (trip or trip_norm). */
const FEE_PATH = "'{uber_payments,service_fee}'";
export const UBER_FEE_SQL = (a = '') => `CASE WHEN ${a}platform <> 'uber' THEN NULL
         WHEN jsonb_typeof(${a}raw #> ${FEE_PATH}) = 'number'
         THEN (${a}raw #>> ${FEE_PATH})::numeric END`;

/* The two columns every per-platform fare query carries beside `fares`:
   Uber's fee summed over the priced bookings (NULL on every other channel,
   and on an Uber window no payments report has reached), and how many of
   those bookings carry one. `fare` is the caller's own "has a fare" test.
   The count asks only the type, one walk; AND is evaluated left to right
   inside a FILTER, so a non-Uber row stops at the platform. */
export const UBER_FEE_COLS = (a = '', fare = `${a}has_fare`) =>
  `round(sum(${UBER_FEE_SQL(a)}) FILTER (WHERE ${fare})::numeric, 2) uber_fees,
         count(*) FILTER (WHERE ${fare} AND ${a}platform = 'uber'
                          AND jsonb_typeof(${a}raw #> ${FEE_PATH}) = 'number')::int uber_fee_bookings`;

/* The same two fields onto a platform row, numbers rather than NUMERIC
   strings, for the row objects every caller hands to chooseBasis. A count
   that is NULL stays NULL: count() never returns one, so it means the source
   did not measure the fee at all (a rollup row written before
   sql/schema_v144.sql's first pass), not that no trip carries one. */
export const uberFeeFields = (f) => ({
  uber_fees: f?.uber_fees == null ? null : Number(f.uber_fees),
  uber_fee_bookings: f?.uber_fee_bookings == null ? null : Number(f.uber_fee_bookings),
});

/* UBER'S FEE OVER A WINDOW, FROM THE ROLLUP (FIX-STATUS UNS).
   ─────────────────────────────────────────────────────────────────────────
   The fleet-level money routes (/api/kpis, /api/revenue, the daily series,
   the monthly report) read Uber's fee per platform from rollup_day, which
   the roll-up pass sums from the same trips and the same has_fare test
   (src/rollup.js uberFeeSql), and never from trip.raw on the request path:
   measured on production 2026-12-18, adding the fee read from raw to the
   per-platform fare sum over 365 days took it from 3.4–4.2 s to 10–16 s (the
   rows carried raw into the sort count(DISTINCT local_day) needs, 195 MB to
   disk). The fee matters only on a window Uber filed no statement for, and
   those days are history the pass has long since rolled up; on a window
   with a statement it is read and not used. A bucket the pass has not
   written reads NULL, and the row keeps its fares under the old wording.

   Parameters $1 from, $2 to, $3 platform, $4 fleet — the four every fleet
   money query here takes. `by` adds a grouping key (the daily series). */
export const uberFeesFromRollup = (by = null) => `
  SELECT platform${by ? `, ${by.expr} AS ${by.as}` : ''},
         round(sum(uber_fees)::numeric, 2) AS uber_fees,
         sum(uber_fee_bookings)::int AS uber_fee_bookings
    FROM rollup_day
   WHERE day BETWEEN $1::date AND $2::date AND platform = 'uber'
     AND ($3::text IS NULL OR platform = $3) AND fleet_id = coalesce($4::text, '*')
   GROUP BY platform${by ? `, ${by.expr}` : ''}`;

/* THE DAYS OF A WINDOW UBER FILED NO STATEMENT FOR, AT ALL (FIX-STATUS UNS).
   ─────────────────────────────────────────────────────────────────────────
   The fleet-wide ledgers that choose a basis per car or per person
   (/api/vehicles/directory, /api/economics/assets, /api/economics/drivers)
   read a covering index (trip_econ_day_idx) that does not hold raw, and
   reading raw there cost the directory's per-plate grain 3.3 s → 12.2 s over
   365 days on production (2026-12-18). So they read Uber's fee in a second,
   narrow query and only on the days this returns — the days the operator's
   decision is about ("Uber days with no statement at all"): every day before
   9 February 2026, and the running week, whose REST tail is not a filed
   statement. On any other day a car's or a person's Uber channel is counted
   on its statement or its payout, so its fee would be read and not used; a
   window entirely after 9 February 2026 outside the running week runs no fee
   query at all. $1 from, $2 to. */
export const unfiledUberDaysSql = () => `
  SELECT to_char(g.d, 'YYYY-MM-DD') AS d
    FROM generate_series($1::date, $2::date, interval '1 day') AS g(d)
   WHERE NOT EXISTS (SELECT 1 FROM driver_statement_day s
                      WHERE s.day = g.d::date AND s.platform = 'uber' AND s.source <> 'ledger'
                        AND s.root_priced IS NOT FALSE)`;

/* The fee of each entity's Uber trips on those days, keyed by `key` (an
   expression over trip `t`), plus how many priced Uber trips those days
   hold, so the basis note speaks only of the days the fee was read for.
   $1 the days (date[]), then whatever `where` references. Read from trip,
   not trip_norm, with the view's own has_fare test (HAS_FARE_SQL). */
export const uberFeesOnDaysSql = (key, where = '') => `
  SELECT ${key} AS k, ${UBER_FEE_COLS('t.', HAS_FARE_SQL('t.'))},
         count(*) FILTER (WHERE ${HAS_FARE_SQL('t.')})::int AS uber_fee_scope_priced
    FROM trip t
   WHERE t.platform = 'uber'
     AND (t.requested_at AT TIME ZONE 'Asia/Dubai')::date = ANY($1::date[])
     ${where}
   GROUP BY 1`;

/* An entity's Uber channel fields from uberFeesOnDaysSql's row — or, where
   the window holds no day Uber left unfiled (no row was asked for), a fee
   of nothing read over none of its trips, so the note says every trip is on
   a filed day rather than that nothing was measured. */
export const feeFields = (x) => ({
  uber_fees: x?.uber_fees == null ? null : Number(x.uber_fees),
  uber_fee_bookings: x ? Number(x.uber_fee_bookings) || 0 : 0,
  uber_fee_scope_priced: x ? Number(x.uber_fee_scope_priced) || 0 : 0,
});

/* Per-platform fares from the trip feed. `$1..$2` are the window bounds and
   `$3` an optional platform filter; the caller supplies the window predicate
   because trip_norm's is a Dubai-local day expression, not a bare column.
   Uber's fee rides beside the fares from the roll-up (uberFeesFromRollup
   above), so the caller must pass the same four parameters every fleet
   query here takes: [from, to, platform, fleet]. */
export const platformFares = (windowPredicate) => `
  WITH f AS (
  SELECT platform,
         count(*)::int bookings,
         count(*) FILTER (WHERE has_fare)::int priced_bookings,
         /* The bookings that COULD carry a fare, which is not all of them.
            ─────────────────────────────────────────────────────────────────
            A ride nobody took has no fare and never will. Counting it as
            missing coverage is how Bolt came to read 63.8% covered on a month
            where it priced 312 of its 313 completed rides — 99.7% — and was
            filed under partial_fares beside a channel that reports no money
            at all. Measured on production 2026-08: hotel 100.0% of completed,
            yango 100.0%, bolt 99.7%, and Uber 100.0% on any week its payments
            walk has reached.

            A cancellation that DID charge a fee is a booking that could carry
            a fare and did, so it counts in both halves — the filter is on the
            fare existing, not on the outcome. */
         count(*) FILTER (WHERE outcome = 'completed' OR has_fare)::int chargeable_bookings,
         /* And the rides that were cancelled and charged nothing, reported as
            their own number rather than folded into a coverage shortfall. */
         count(*) FILTER (WHERE outcome <> 'completed' AND NOT has_fare)::int uncharged_bookings,
         round(sum(price) FILTER (WHERE has_fare)::numeric,2) fares,
         /* The days this channel actually worked inside the window. This is the
            denominator payout coverage needs — see coverage() below. */
         count(DISTINCT local_day)::int booking_days
  FROM trip_norm
  WHERE ${windowPredicate} AND is_booking
  GROUP BY 1)
  /* Uber's own fee on those fares: what chooseBasis takes off them where
     Uber filed no statement for the window. */
  SELECT f.*, fee.uber_fees, fee.uber_fee_bookings
    FROM f LEFT JOIN (${uberFeesFromRollup()}) fee USING (platform)`;

/* Per-platform payouts, from the view that resolves overlapping report
   windows — never from driver_performance directly. See sql/schema_v23.sql.

   Takes the same four parameters as the fare query beside it, in the same
   order, so one `[from, to, platform, fleet]` serves both. */
export const platformPayouts = () => `
  SELECT platform,
         round(sum(earnings)::numeric,2) payouts,
         round(sum(cash_earnings)::numeric,2) cash,
         count(DISTINCT day) FILTER (WHERE ${PAYOUT_MONEY_DAY()})::int payout_days,
         /* PEOPLE PAID, not statements filed against an account.
            ──────────────────────────────────────────────────────────────
            THE DEFECT. This was count(DISTINCT driver_ext_id) and it is
            printed, in words, as "N drivers paid" on the
            Revenue page (api/public/revenue.js:439) and as "\${payout_days}
            days of statements, N drivers" on the Finance
            tile. Over from=2026-06-01&to=2026-09-16 /api/kpis put 247 of them
            directly beside its own folded figure of 151 people who drove —
            two counts of the fleet's people, on one tile, 96 apart, and the
            larger one under the same word.

            driver_payout_day has carried the stored fold since
            sql/schema_v51.sql and api/server.js:1624 already uses exactly this
            helper on exactly this table twenty-five lines from here, so this
            is the cheap form and not a second rule.

            BOTH READINGS, BOTH NAMED. A payout is filed PER ACCOUNT — that is
            what a statement is — so how many accounts were paid is a real
            question and driver_accounts answers it. Folding it away would hide
            a true distinction; leaving only it called every account a driver. */
         /* And only on a row that paid something — see PAID_ROW above. */
         ${peopleCountStored('person_key', 'driver_ext_id')}
           FILTER (WHERE ${PAID_ROW()})::int drivers,
         count(DISTINCT driver_ext_id) FILTER (WHERE ${PAID_ROW()})::int driver_accounts,
         count(DISTINCT (period_start, period_end))::int periods
  FROM driver_payout_day
  WHERE day BETWEEN $1::date AND $2::date
    AND ($3::text IS NULL OR platform=$3)
    AND ($4::text IS NULL OR fleet_id=$4)
  GROUP BY 1`;

/* HOW MANY PEOPLE THE FLEET PAID, over every platform at once.
   ─────────────────────────────────────────────────────────────────────────
   platformPayouts() answers per PLATFORM, and /api/kpis built its fleet figure
   by SUMMING those rows. Folding each platform's count fixes half of that and
   leaves the other half standing: a man paid by Uber and by Bolt is one person
   and two platform rows, so the sum counts him twice however well each row is
   folded. On this fleet 56% of the people who held a car hold more than one
   account, and the accounts are spread across providers by construction —
   that is what makes them different accounts.

   So the fleet figure is asked as a fleet question. One row, one count over
   the same rows platformPayouts groups, with the same four parameters in the
   same order so it drops into the same Promise.all.

   Both readings, both named, for the same reason as every other site in this
   pass: `people` is humans and `accounts` is the statements-per-account
   reading, and a page can honestly say "151 people across 265 platform
   accounts" only if it is handed both. */
export const payoutPeople = () => `
  SELECT ${peopleCountStored('person_key', 'driver_ext_id')}
           FILTER (WHERE ${PAID_ROW()})::int people,
         count(DISTINCT driver_ext_id) FILTER (WHERE ${PAID_ROW()})::int accounts
  FROM driver_payout_day
  WHERE day BETWEEN $1::date AND $2::date
    AND ($3::text IS NULL OR platform=$3)
    AND ($4::text IS NULL OR fleet_id=$4)`;

/* The coverage a figure was measured over. A fare covers BOOKINGS and a payout
   covers DAYS, and both have to be stated against the window or a number drawn
   from three of its thirty days reads as the whole month.

   The payout denominator is the days the channel actually WORKED in the window,
   not the calendar length of the window. Two reasons, and the second is not an
   edge case:

     An open window — no `days`, no from/to — resolves to 2000-01-01..2100-01-01,
     a sentinel spanning 36,526 days. Against that every channel reported "net
     payout covering only 205 of the window's 36,526 days (0.6%)" and every one
     of them fell to partial_payout. Nothing was wrong with the data.

     And a channel that started mid-window, or ran three days a week, is not
     half-covered because the calendar says thirty days. "Of the days this
     channel worked, how many does a statement cover" is the question the
     number is trying to answer.

   Falls back to the window length when the channel reported no bookings at all,
   where there is nothing better and nothing to be wrong about. */
/* Per-platform STATEMENT sums — the third view of the money, beside fares and
   payouts, and never mixed into either. A payout is what the platform wires to
   the bank (net of the cash drivers already collected, plus tips and tolls);
   the statement net is gross minus commission, the figure an operator means by
   "what did we earn". Reconciled against the operator's ledger they differ by
   the cash share — 13% in a heavy-cash month — and showing one where a reader
   expects the other is how that difference gets reported as a bug.

   Sourced from driver_statement_day, API sources only: the operator's imported
   workbook (source='ledger') is REFERENCE data — it taught the reconciliation
   and it verifies our numbers in tests, but the platform displays only what a
   connected API returned. Same four parameters as the two queries beside it.

   THE RUNNING WEEK'S REST TAIL (2026-12-17, CAL-M1b). Rows priced from Uber's
   REST net_fare alone (root_priced = false, sql/schema_v137.sql) are what is
   still unpaid since each driver's last daily payout, not the week. Its NET
   and its DAYS stay in this sum on purpose: every caller that counts a channel
   on statement_net moves it by the open-period fill (resolveOpenFill /
   applyFillToPlatforms in api/statement_fill_sql.js), which takes exactly
   that tail back out by day and puts the derived money in — /api/kpis, the
   daily series, the monthly report and, since CAL-M1b, /api/revenue — and the
   days are the days the derived money covers. Its gross, fees, tips, Salik,
   cash and bank have NO fill: the tail's are "since the last payout" too
   (measured 14–20 Dec: cash 6,583.13, tips 455.38, Salik 1,491.80 against a
   closed week's 42,737.59, 2,280.51 and 581.60), so they are left out and the
   running week is named absent beside them (runningWeekSql). */
export const platformStatements = () => `
  SELECT platform,
         round(sum(net)::numeric,2) statement_net,
         round(sum(gross) FILTER (WHERE root_priced IS NOT FALSE)::numeric,2) statement_gross,
         round(sum(fees) FILTER (WHERE root_priced IS NOT FALSE)::numeric,2) statement_fees,
         round(sum(tips) FILTER (WHERE root_priced IS NOT FALSE)::numeric,2) statement_tips,
         round(sum(salik) FILTER (WHERE root_priced IS NOT FALSE)::numeric,2) statement_salik,
         round(sum(cash) FILTER (WHERE root_priced IS NOT FALSE)::numeric,2) statement_cash,
         round(sum(bank) FILTER (WHERE root_priced IS NOT FALSE)::numeric,2) statement_bank,
         count(DISTINCT day)::int statement_days,
         /* Folded on the PERSON, not on name_key.
            ──────────────────────────────────────────────────────────────
            name_key (sql/schema_v25.sql) is lower() plus whitespace collapse
            and nothing else. It folds CASE — "KASHIF ALI AYYUB KHAN" onto
            "Kashif Ali Ayyub khan" — and it does not fold the repeated-word
            collapse, and it cannot fold the verified merge register at all,
            because the register is keyed on the provider ID and a name rule
            can never reach it. So it is a strictly weaker fold than the
            person_key this same table has carried since sql/schema_v51.sql,
            and it produced 235 "drivers" for Uber over
            from=2026-06-01&to=2026-09-16 — identical to the raw account count
            beside it, i.e. it folded nothing measurable at all on this fleet.

            name_key survives as the LAST fallback rather than being deleted:
            a ledger row with no readable name and no platform id still has to
            count as itself rather than vanish, and that is the only case it
            now decides. Both readings come back and both are named. */
         /* On a statement that says something (CAL-R1): Uber files one for
            every account in the organisation, zero weeks included, and
            November 2026 read 240 statement "drivers" against 107 whose net
            or gross was not zero. */
         count(DISTINCT coalesce(nullif(person_key, ''), nullif(driver_ext_id, ''), name_key))
           FILTER (WHERE NOT pseudo AND (net <> 0 OR gross <> 0))::int statement_drivers,
         count(DISTINCT coalesce(nullif(driver_ext_id, ''), name_key))
           FILTER (WHERE NOT pseudo AND (net <> 0 OR gross <> 0))::int statement_accounts
  FROM driver_statement_day
  WHERE source <> 'ledger'
    AND day BETWEEN $1::date AND $2::date
    AND ($3::text IS NULL OR platform=$3)
    AND ($4::text IS NULL OR fleet_id=$4)
  GROUP BY 1`;

export function coverage(r, windowDays) {
  const base = r.booking_days > 0 ? r.booking_days : windowDays;
  /* Over the bookings that could carry a fare, not over every offer. See
     platformFares. Falls back to `bookings` for a caller that has not been
     taught the finer denominator yet, so an old row reads as it always did
     rather than dividing by undefined. */
  const chargeable = r.chargeable_bookings ?? r.bookings;
  return {
    fare_coverage_pct: chargeable
      ? Math.round((r.priced_bookings / chargeable) * 1000) / 10 : null,
    /* Stated beside the percentage, because a reader who sees 99.7% is owed
       the count it was taken over and the count that was left out of it. */
    chargeable_bookings: chargeable,
    uncharged_bookings: r.uncharged_bookings ?? null,
    payout_coverage_pct: r.payout_days
      ? Math.round((Math.min(r.payout_days, base) / base) * 1000) / 10 : null,
    payout_coverage_days: r.payout_days ? Math.min(r.payout_days, base) : null,
    payout_coverage_base: r.payout_days ? base : null,
  };
}

/* The sentence a payout note prints about the fares sitting beside it, and the
   comparison it is finally gated on.
   ─────────────────────────────────────────────────────────────────────────
   Both payout branches below said the same unconditional thing — the fares are
   "a larger and different figure" — which is a claim about two numbers made
   without reading either of them, gated only on the fares existing. It is
   false on production today. Measured 2026-09-05T18:51Z on /api/revenue: yango
   is on basis payout at every window read — 7, 14, 240, 300 and 365 days — and
   its fares are the SMALLER figure in all of them. At days=7 they are AED 357
   against a payout of AED 433.29; at days=14, AED 1,328 against AED 1,482.94;
   at days=300, AED 1,812 against AED 17,744.50 — and every one of those rows
   carried a note calling the fares larger. Uber is the row the sentence was
   written for and there it is true: AED 8,220,967.15 of 300-day fares against
   AED 2,305,171.07 of payout, the fare gross of a service fee measured at
   exactly 25%.

   So the claim is gated on the comparison. Where the fares are larger the
   sentence is word for word what it was. Where they are not, the two do not
   line up as gross and net at all — a payout also carries days, tips, bonuses
   and adjustments that no trip in the window priced, which is the only shape
   that fits yango's AED 17,744.50 against AED 1,812 of fares over 300 days —
   and the note says that instead of inverting the arithmetic in front of the
   reader. Both sides move with the backfill, which is why this compares them
   per row rather than stating a direction once and for all.

   `whole` picks the partial_payout wording, where the fares span the whole
   window and the payout only part of it, and the extra thing that has to be
   said is that they are not the uncollected remainder either. */
const faresBesidePayout = (r, { whole = false } = {}) => {
  if (!r.priced_bookings || r.fares == null || r.payouts == null) return '';
  const over = `the fares on ${r.priced_bookings} of ${r.bookings} bookings`;
  if (Number(r.fares) > Number(r.payouts)) {
    return whole
      ? `; ${over} are the gross the `
        + `riders paid across the whole window — a larger and different figure, not the `
        + `uncollected remainder of this payout`
      : `; ${over} are `
        + `the gross the riders paid, which is a larger and different figure`;
  }
  return `; ${over} ${Number(r.fares) < Number(r.payouts)
    ? 'come to less than this payout rather than more'
    : 'come to exactly this payout, not to more'}, so they are not the gross this net was taken `
    + `out of${whole ? ' and not the uncollected remainder of it either' : ''} — a payout also `
    + `carries days, tips and adjustments that no trip in this window priced, and the gap `
    + `between the two is not this channel’s commission`;
};

/* Which figure to believe for one platform, and why.
   ──────────────────────────────────────────────────────────────────────────
   THE PAYOUT WINS. A fare is what a rider was charged; a payout is what
   reached the operator. On a commission channel they are the same money at
   two different points and the difference is the platform's cut, so summing
   fares as income states money the fleet never receives.

   This rule used to run the other way — fares first, on the reasoning that a
   payout is what is left of the same fares and the fuller figure is the better
   one. Two measurements say otherwise, and both were taken on production.

     UBER. Across 29 priced Ecosine trips of 25-28 August 2026, the service fee
     is 25.00% of the fare on every single row: the fare is the payout divided
     by three quarters, never an independent figure. And it is the PAYOUT that
     reconciles — the daily-grain payouts over 27 July to 30 August come to
     AED 440,726.21 against AED 440,445.31 actually credited across ten Uber
     transfers into the operator's ENBD and ADCB accounts, +0.06%. The fares
     over the same window do not, and cannot: they are gross of a quarter.

     This was days away from landing on its own. Uber's per-trip fares are
     being backfilled, fare coverage was 44.4% and climbing, and at 80% the
     old rule would have flipped Uber's August from AED 428,083 to roughly
     AED 640,000 with nothing on the page to mark the change.

     YANGO, already wrong today. Fare coverage 100%, fares AED 1,566, payout
     AED 5,846.06 for the same August window. The old rule read the 100% and
     printed the smaller number, so the product stated a quarter of what Yango
     says it paid.

   A fare is still the right answer where a channel reports no payout at all —
   the hotel channel invoices the fare and keeps it, and there is no commission
   between the two. That is now the second branch rather than the first.

   Mutates the row, because both callers want the reasoning on it. */
/* WHAT A FARES-BASIS ROW IS WORTH (FIX-STATUS UNS, 2026-12-18).
   ───────────────────────────────────────────────────────────
   Uber reaches the fares branches below only on a window with no statement
   net and no payout — every window before 9 February 2026, when Uber's
   statements begin here — and there `best` was the fares: the gross the
   riders paid. Measured on production 2026-12-18, /api/revenue for October
   2025: uber basis 'fares', best 1,705,647.78, "the GROSS the rider was
   charged". Uber's own fee on each of those trips is on file (UBER_FEE_SQL
   above, −426,567 that month), so the row is worth the fares PLUS the fee
   (negative): the same fare + service_fee Uber's statement net is built
   from. `fares` itself stays the gross — it is what the riders paid and is
   printed as that — and the fee rides beside it as `uber_fees`.

   A row whose caller supplied no fee (uber_fees NULL: no trip in the window
   is in Uber's payments report yet) keeps its fares, and uberFeeNote says
   so. Bolt, Yango and the hotel desk are untouched: their fee is not on
   file per trip (Bolt's sits on its own orders, Yango's is taken at
   collection), and the operator's decision is about Uber. */
export function faresMoney(r) {
  if (r.platform !== 'uber' || r.fares == null || r.uber_fees == null) return r.fares;
  return Math.round((Number(r.fares) + Number(r.uber_fees)) * 100) / 100;
}

/* The sentence an Uber fares row carries instead of "the GROSS…": which fee
   came off, from where, and how many priced trips the payments report has
   not reached yet (they count at their fare). NULL for any other channel and
   for a row whose caller did not count the fee at all, so the old wording
   stands there. */
export function uberFeeNote(r) {
  if (r.platform !== 'uber' || r.uber_fee_bookings == null) return null;
  /* fee_priced where a caller's priced_bookings is a coverage flag rather
     than a count (api/day_routes.js); uber_fee_scope_priced where the fee
     was read only on the days Uber filed no statement (unfiledUberDaysSql),
     and the trips on the other days are named apart. */
  const priced = Number(r.uber_fee_scope_priced ?? r.fee_priced ?? r.priced_bookings) || 0;
  const filedOut = r.uber_fee_scope_priced == null ? 0
    : Math.max(0, (Number(r.priced_bookings) || 0) - Number(r.uber_fee_scope_priced));
  const withFee = Number(r.uber_fee_bookings) || 0;
  const fee = r.uber_fees == null ? null : Math.abs(Number(r.uber_fees));
  const s = (n, one, many) => (n === 1 ? one : many);
  const lead = filedOut ? 'on the days Uber filed no statement for,' : 'Uber filed no statement for this window, so';
  const leadNone = filedOut ? 'on the days Uber filed no statement for,' : 'Uber filed no statement for this window and';
  const parts = [];
  if (priced && withFee && fee != null) {
    parts.push(`${lead} this is the fares LESS Uber’s own fee on each trip, from Uber’s payments report `
      + `(AED ${fee.toFixed(2)} on ${withFee} of the ${priced} priced ${s(priced, 'trip', 'trips')})`);
    if (withFee < priced) {
      parts.push(`the other ${priced - withFee} ${s(priced - withFee,
        'is not in that report yet and counts at its fare', 'are not in that report yet and count at their fare')}`);
    }
  } else if (priced) {
    parts.push(`${leadNone} none of these trips is in Uber’s payments report yet, so `
      + `${s(priced, 'it counts', 'they count')} at the GROSS the riders were charged, before Uber’s fee`);
  }
  if (filedOut) {
    parts.push(`${filedOut} priced ${s(filedOut, 'trip is', 'trips are')} on days Uber filed a statement for, `
      + `which this row is not counted on, and ${s(filedOut, 'counts at its', 'count at their')} fare, `
      + 'before Uber’s fee');
  }
  return parts.length ? parts.join('; ') : null;
}

export function chooseBasis(r, windowDays) {
  Object.assign(r, coverage(r, windowDays));
  /* THE STATEMENT'S NET IS WHAT THE PLATFORM SAYS THE WORK EARNED, and it goes
     first because the figure this function used to prefer is not earnings at
     all.
     ────────────────────────────────────────────────────────────────────────
     driver_payout_day.earnings is Uber's `netOutstanding` — read at
     src/sources/uber.js:1430 and described by Uber as the amount it WIRES TO
     THE BANK. api/public/revenue.js:194 has always labelled it correctly:
     "Paid into the bank — what the platforms wired to the bank, net of
     commission AND of cash already collected." It is the bank side of the
     money. Leading `accounted` with it made every money headline in this
     product answer "what reached the bank" under the words "money in", and
     the two differ by the cash the drivers already hold — 16.9% to 18.8% of
     the money across three measured windows.

     The statement's net is the other side: gross minus the platform's
     commission, before any of it is split into cash-in-hand and a transfer.
     That is what an operator means by what a driver earned, and it is the
     basis the driver profile was moved onto when the operator settled the
     question ("the driver day or week shows total money in by the driver from
     all platforms").

     Measured fleet-wide for 2026-09-01..09-07, from /api/revenue:

       platform  fares        payouts      statement_net   old basis
       uber      242,070.87   155,889.48   158,185.46      payout
       bolt        7,398.60   —            —               fares
       hotel      16,927.75   —            —               fares
       yango         814.00       266.57   —               payout

     accounted was 180,482.40. Under this ordering it is 158,185.46 + 7,398.60
     + 16,927.75 + 266.57 = 182,778.38 — the uber term moving from its payout
     to its statement, worth AED 2,295.98 fleet-wide and 14% on the driver this
     came in about.

     ONE CHANNEL STILL DIFFERS FROM THE DRIVER PAGE, and it is left differing
     on purpose. driver_day.money takes "statement net where a channel filed
     one, that channel's FARES where it did not", so at driver grain Yango
     counts on its fares. Here it keeps its payout, because the branch below
     prefers a payout to fares and that preference is right for a channel that
     takes a commission: Yango's AED 814.00 of fares is the gross the riders
     paid, and the fleet never sees a quarter of it. AED 266.57 is what
     arrived. Counting the gross as income would be the double-count the
     doctrine below exists to prevent.

     So the fleet total is 182,778.38 against a driver_day sum of about
     183,366 — a residual of roughly AED 588, 0.3%, and all of it Yango. That
     is down from AED 2,844 and it is now a difference this file can explain in
     one sentence, which the old one could not. Bolt and the hotel channel file
     no payout at all, so they take their fares under either rule and
     contribute nothing to the gap.

     This is done HERE and not by summing driver_day, for two reasons
     api/server.js:2143 already records: a previous attempt at that lost 92
     people — everybody the statements pay for work the trip record does not
     carry, AED 56,917 against AED 81,385 over 1–3 September — and driver_day's
     money column covers every platform at once, so the platform chip could not
     narrow it. Statements and fares are per platform, so the chip still works.

     Guarded on `> 0`, not on presence. A statement net of exactly zero beside
     real bookings is the same contradiction the zero-payout branch below
     refuses to resolve, and a negative net is not an income figure at all;
     both fall through to the branches that already know what to say. */
  if (r.statement_net != null && Number(r.statement_net) > 0) {
    /* PARTIAL, THE SAME WAY A PAYOUT IS PARTIAL — and the suite caught this
       missing.
       ─────────────────────────────────────────────────────────────────────
       The first version of this branch took the statement whenever one
       existed and reported no coverage at all, which turned a warning the
       #revenue page had been raising for a year into silence: uber over 365
       days went from basis partial_payout, tone amber, "a real payout covering
       only part of the window" to basis statement, tone GOOD, nothing said.

       Measured on production over 365 days: the statement covers 212 of the
       365 days uber worked (58.1%) and the payout covers 215 (58.9%). The
       statement is not better covered than the payout — it is a different
       KIND of figure over almost exactly the same days. Preferring it is right;
       pretending it is complete is not.

       So it splits the way the payout does, and partial_statement joins
       partial_payout in the under-covered set below rather than in the dark
       one: this is present money over a stated fraction of the days, not
       absent money. Coverage unknown (a statement with no day count) takes the
       full basis and says so in the note, because a missing denominator is not
       evidence of poor coverage. */
    r.statement_coverage_days = r.statement_days ?? null;
    r.statement_coverage_base = r.booking_days > 0 ? r.booking_days : windowDays;
    r.statement_coverage_pct = (r.statement_coverage_days != null && r.statement_coverage_base)
      ? Math.round((r.statement_coverage_days / r.statement_coverage_base) * 1000) / 10 : null;
    const thin = r.statement_coverage_pct != null && r.statement_coverage_pct < 80;
    r.basis = thin ? 'partial_statement' : 'statement';
    r.best = r.statement_net;
    r.basis_note = 'the platform’s own net for this window — the gross the riders were charged, '
      + 'less the commission this channel takes out of it'
      + (r.statement_coverage_pct != null && r.statement_coverage_pct < 99.5
        ? `, filed over ${r.statement_coverage_days} of the ${r.statement_coverage_base} `
          + `day(s) this channel worked (${r.statement_coverage_pct}%) — the rest of its money `
          + 'has not been reported yet'
        : '')
      + (r.payouts != null
        ? '. What the platform wired to the bank is reported beside this figure and is not '
          + 'added to it: the transfer is what is left after the cash the drivers already took'
        : '');
    return r;
  }
  /* A payout that sums to exactly zero is not a measurement of nothing.
     ────────────────────────────────────────────────────────────────────────
     Reproduced by calling fleetIncome directly on one row — uber, 10,000
     bookings, 8,500 of them priced, AED 500,000 of fares, payouts 0 over 10 of
     30 days. The row took basis partial_payout with `best` 0, which put it in
     the measured set, and every total the function returns came back null:
     accounted null, accounted_fares null, accounted_payouts null,
     undercovered_payouts null. AED 500,000 of charged fares left the product
     without a figure or a sentence anywhere. The `|| null` on each sum is what
     turns the zero absent, so house rule 2 is not broken at the tile — the
     page prints a dash, not a green zero — but nothing said the fares had been
     dropped, or why.

     What a zero payout beside real fares MEANS is the decision here, and the
     honest answer is that it means the two sources contradict each other. A
     payout summing to exactly zero across days it does cover is either a
     statement whose deductions cancelled its earnings or a set of placeholder
     rows; the trips beside it say money was charged. Nothing in the rows
     settles which, so neither figure is taken: `best` is null with the reason
     on the row, the way api/alert_coverage_sql.js states an unmeasurable
     coverage, and the fares are named as SET ASIDE rather than counted. They
     cannot simply be counted instead — on a commission channel the fare is the
     gross a quarter comes out of, which is the whole doctrine above — and they
     must not vanish silently, so fleetIncome reports them as set_aside_fares
     over set_aside_fare_bookings and api/public/revenue.js prints that clause
     beside the accounted total.

     This is deliberately the same answer for every channel, including one that
     invoices and keeps its fares: a channel that keeps its own fares has no
     payout rows at all, so a zero payout on it is the same contradiction and
     not a reason to believe the fares harder. The shape already existed on the
     payout branch below for a zero payout covering 80% of the days; it is
     answered here for both. */
  if (r.payouts != null && Number(r.payouts) === 0) {
    r.basis = 'zero_payout';
    r.best = null;
    r.basis_note = 'the payout rows for this channel in this window sum to exactly zero'
      + (r.payout_days ? ` across the ${r.payout_days} day(s) they cover` : '')
      + ', so there is no net figure to take from them — this channel’s income is left unstated '
      + 'rather than stated as nothing'
      + (r.priced_bookings && r.fares != null
        ? `; the fares on ${r.priced_bookings} of ${r.bookings} bookings are set aside, not `
          + 'counted as income, because '
          + (COMMISSION_CHANNELS.has(r.platform)
            ? 'this channel takes a commission out of them — they are the gross the rider paid, '
              + 'and a payout of zero is no evidence of what that gross came to at the bank'
            : 'a payout saying nothing arrived beside fares saying something was charged is a '
              + 'contradiction these rows cannot settle, and counting either figure would state '
              + 'it as settled')
        : '');
  } else if (r.payouts != null && r.payout_coverage_pct >= 80) {
    r.basis = 'payout';
    r.best = r.payouts;
    r.basis_note = r.priced_bookings
      ? `net payout, after the platform’s commission — this is the money that `
        + `arrived` + faresBesidePayout(r)
      /* "this channel reports no fare at all" was a claim about the CHANNEL
         made from one window's rows. On any window inside the week Uber's
         payments walk has not reached — "today", "yesterday", the first days
         of "this week" — the money page of a fleet analytics product stated in
         plain English that Uber reports no fare, for a channel that priced
         2,107 bookings of the week before. The sentence says what the window
         shows and stops there. */
      : 'net payout, after the platform’s commission — this is the money that arrived, '
        + 'and no booking in this window carries a fare of its own';
  /* A real payout does not stop being the money because the fares caught up.
     ────────────────────────────────────────────────────────────────────────
     This branch carried no `payouts == null` guard, so a channel holding BOTH
     a real payout and good fare coverage fell out of the payout branch above
     the moment payout coverage dipped under 80% and was reported on its gross
     fares instead — the one thing the doctrine at the head of this function
     says must never happen on a commission channel.

     Measured on production, and RE-measured at 2026-09-05T18:51Z because the
     Uber fare backfill is still running and every figure in this paragraph
     moves with it — the payout drifted AED 2,193 and the 365-day fares 5.3%
     between the first reading and this one, so read these as a snapshot of the
     shape rather than as constants. /api/revenue?days=240 reads uber
     basis=payout, best AED 2,305,171.07, payout coverage 88.3%, and the fleet
     accounts for AED 2,772,248.29. Drag the range to 300 days and the SAME
     uber row — still carrying payouts AED 2,305,171.07 on the row itself —
     reads basis=fares, best AED 8,220,967.15, payout coverage 70.7%, the
     fleet accounts for AED 8,896,989.27, and accounted_payouts collapses to
     AED 17,744.50, which is yango on its own. At 365 days it is AED
     11,545,933.71 of fares at 58.1% payout coverage, against the same AED
     2,305,171.07 payout and a statement net of AED 2,299,035.17. An operator
     dragging one control from 240 to 300 days watches fleet income go up 3.2x
     with nothing marking that the figure changed MEANING, from net payout to
     gross fare.

     Uber's service fee is measured at exactly 25% of the fare on every priced
     row, so the fares are gross of a quarter and cannot be income, while the
     payout is what reconciles to the bank at +0.06%. The right answer for a
     part-covered payout is the one partial_payout below already gives — the
     smaller correct figure, with the fraction of the days it covers stated in
     its own note and in undercovered_bookings / undercovered_payouts — so the
     guard is the whole fix, and the row falls through to it.

     It also settles the complaint that this branch is TESTED before
     partial_payout: with the guard, a row holding a payout can only reach the
     payout branch above or partial_payout below, whichever order they sit in.
     And this branch's own sentence — "this channel reports no payout covering
     the window" — was flatly false of every row that arrived here holding one.
     The guard is what makes it true; the wording did not need softening. */
  } else if (r.payouts == null && r.priced_bookings && r.fare_coverage_pct >= 80) {
    r.basis = 'fares';
    r.best = faresMoney(r);
    /* "nothing takes a commission out of this money" is a claim about the
       CHANNEL, and it was made from the absence of a payout row. It is true of
       the hotel desk, which invoices the property and keeps what it bills. It
       is false of a marketplace that simply does not publish its cut — and
       Bolt reached this branch the moment fare coverage was measured over the
       rides that could carry a fare rather than over every offer, taking AED
       647,558 of 365-day fares with it. What the product knows is which kind
       of channel this is; what it does not know is Bolt's rate. Both are said,
       and neither is guessed. */
    r.basis_note = `fares reported on ${r.priced_bookings} of ${r.chargeable_bookings ?? r.bookings} `
      + `bookings that could `
      + `carry one, and this channel reports no payout covering the window — `
      + (uberFeeNote(r)
        ?? (COMMISSION_CHANNELS.has(r.platform)
          ? 'so this is the GROSS the rider was charged, before the platform’s commission; the '
            + 'commission is measured on Where the money is and the Income Statement'
          : 'and nothing takes a commission out of this money between the booking and the bank'));
  } else if (r.payouts != null) {
    /* The payout is real and covers a fraction of the window. Reporting it as
       the channel's revenue would understate the month by however much of it
       was never collected — which is the whole gap, not a rounding. */
    r.basis = 'partial_payout';
    r.best = r.payouts;
    /* Three of the four terms in that sentence come from coverage(), and every
       one of them is null when the row carries a payout and no payout_days.
       Reproduced by calling chooseBasis directly on a row holding payouts AED
       1,234.50, payout_days 0 and 95 priced bookings of 100: the note read
       "net payout covering only null of the null day(s) this channel worked
       (null%)". platformPayouts cannot produce that shape — a non-null sum
       implies count(DISTINCT day) >= 1 — but four callers defensively write
       `payout_days: ... ?? 0` (api/revenue_routes.js:309, api/server.js:607,
       api/day_routes.js:271, api/vehicle_routes.js:367), which is what a
       caller writes after seeing the field absent, and before the guard above
       such a row with good fare coverage went to 'fares' and never printed it.
       So the coverage clause is written only where the terms exist, and where
       they do not the note says which figure is missing rather than printing
       the word null three times — the payout itself is still real and is still
       what the row is counted on. */
    r.basis_note = (r.payout_coverage_days != null && r.payout_coverage_base != null
      ? `net payout covering only ${r.payout_coverage_days} of the `
        + `${r.payout_coverage_base} day(s) this channel worked `
        + `(${r.payout_coverage_pct}%) — the rest of this channel’s money has not been collected yet`
      : `net payout, and the payout source reports no day for it in this window — so how much of `
        + `this channel’s work it covers cannot be stated, and this figure is money we hold over `
        + `an unknown share of the window rather than over all of it`)
      /* Reachable for the first time by a row that also prices its bookings.
         Uber over 300 days is 94.4% fare-covered and 70.7% payout-covered, and
         "the rest has not been collected" printed beside a fares column of AED
         8,220,967.15 reads as though that AED 8.2M were the missing part of
         this payout. It is not missing and it is not the remainder — it is the
         other KIND of money, gross of a commission this channel measures at
         25%, over the whole window rather than the uncovered end of it. The
         sentence says so where there are fares to say it about, and stops
         where there are none. */
      + faresBesidePayout(r, { whole: true });
  } else if (r.priced_bookings) {
    r.basis = 'partial_fares';
    r.best = faresMoney(r);
    r.basis_note = `fares on only ${r.priced_bookings} of ${r.chargeable_bookings ?? r.bookings} bookings that could carry one `
      + `(${r.fare_coverage_pct}%) — the rest of this channel’s money is not collected`
      + (uberFeeNote(r) ? `; ${uberFeeNote(r)}` : '');
  } else if (!r.bookings) {
    /* Nothing arrived at all — which is a different fact from "money is dark",
       and the difference is what makes it fixable. A channel with bookings and
       no fares has a money problem; a channel with no bookings has a
       CREDENTIAL problem, and the collection run already knows which. Bolt's
       last run in production says "code=503 NOT_AUTHORIZED
       hint=COMPANIES_NOT_ALLOWED"; printing "this channel's money is dark"
       over that sends a reader looking for a missing fare column. */
    r.basis = 'none';
    r.best = null;
    r.basis_note = r.collection_error
      ? 'no booking has been collected on this channel — the last collection run reported: '
        + r.collection_error
      : r.collection_status
        ? `no booking collected on this channel in this window; the last collection run `
          + `finished ${r.collection_status}, so the channel is configured and simply quiet`
        : 'no booking collected on this channel, and no collection run has ever reported on it';
  } else {
    r.basis = 'none';
    r.best = null;
    r.basis_note = 'no fare on any booking and no payout reported — this channel’s money is dark';
  }
  return r;
}

/* The bookings a channel reports no money for. A `none` channel has no figure
   at all, so every booking of its is dark; a partial_fares channel has priced
   some of them, and only the rest are. See dark_bookings below.

   ONLY A BOOKING THAT COULD CARRY A FARE (2026-12-25). A booking canceled
   without a charge has no money to be missing, and coverage() already leaves
   it out of the rate. This count did not: on made-up data Revenue by platform
   said "76 bookings with no fare" above its own table, "177 of 225 eligible
   (28 not eligible)", which is 48. */
const darkOf = (rows, n) => rows.reduce((a, r) => {
  const could = r.chargeable_bookings ?? r.bookings;
  return a + (r.basis === 'partial_fares' ? Math.max(0, n(could) - n(r.priced_bookings)) : n(could));
}, 0);

/* The fleet's income: the best figure per platform, summed, with the parts it
   is made of named. `rows` are platform rows already carrying bookings,
   priced_bookings, fares, payouts and payout_days. */
export function fleetIncome(rows, windowDays) {
  const n = (v) => (v == null ? 0 : Number(v));
  /* Fares arrive as a NUMERIC string and attributed payouts as the result of a
     division, so summing them in JS produces 3291.9300000000003. It reaches
     the page as a value, not only as text — a caller doing its own arithmetic
     inherits the noise — so it is rounded here, once, where the sum is made. */
  const sum = (xs) => (xs.length ? Math.round(xs.reduce((a, x) => a + n(x), 0) * 100) / 100 : 0);
  for (const r of rows) chooseBasis(r, windowDays);
  const measured = rows.filter((r) => r.best != null);
  const bookings = rows.reduce((a, r) => a + n(r.bookings), 0);
  /* DARK is money that is genuinely absent, and a partial_payout is not that.
     ───────────────────────────────────────────────────────────────────────
     This filter used to carry 'partial_payout' as well, which put the same
     rows in the measured set (accounted_bookings, below) AND in the dark set,
     so #revenue printed two tiles in one row that described the identical
     bookings in opposite terms. Measured on production 2026-09-02T13:16Z,
     /api/revenue?days=365: uber is basis partial_payout with 232,832 bookings
     and a real net payout of AED 2,401,822.21 covering 209 of the 365 days it
     worked. The page read "Accounted for AED 2,533,853 across 234,499 of
     234,499 bookings" beside "Bookings with no money value 232,832 — 99.3% of
     the window", both true of the same 232,832 rows.

     A partial_payout row HAS money — `best` is set, it is inside `accounted`,
     and it is what makes the fleet total what it is. What is wrong with it is
     COVERAGE, and the row already reports that exactly, per channel, as
     payout_coverage_days / payout_coverage_base / payout_coverage_pct. So the
     under-covered bookings get their own pair of fields below rather than
     being folded into a count that means "no money at all".

     'none' and 'partial_fares' stay: a `none` channel has no figure of any
     kind, and a partial_fares channel's unpriced bookings are money nothing
     reports. Both are absent money. A part-window payout is present money
     over a stated fraction of the days. */
  const darkRows = rows.filter((r) => r.basis === 'none' || r.basis === 'partial_fares');
  /* partial_statement belongs here and not in darkRows for exactly the reason
     the paragraph above gives about partial_payout: it is present money over a
     stated fraction of the days, not money nothing reports. */
  const underRows = rows.filter((r) => r.basis === 'partial_payout' || r.basis === 'partial_statement');
  /* And the third kind of row: one whose payout sums to exactly zero, which is
     counted nowhere. It is not measured — `best` is null, so it is out of
     `accounted` — and it is not dark either, because it carries fares that the
     trip feed did price. Without this it was out of every field the function
     returns, which is how AED 500,000 of fares left the product with nothing
     said about them. See the zero-payout branch of chooseBasis. */
  const asideRows = rows.filter((r) => r.basis === 'zero_payout');
  return {
    accounted: sum(measured.map((r) => r.best)) || null,
    /* Both halves of it, so a reader can see which kind of money moved.
       These sum the CHOSEN figure only — a platform counted on its payout does
       not also contribute its fares, or the total would exceed itself. */
    /* `best`, not `fares` (UNS): an Uber fares row is worth its fares less
       Uber's fee, and the three halves must still add back to `accounted`. */
    accounted_fares: sum(rows.filter((r) => r.basis === 'fares' || r.basis === 'partial_fares')
      .map((r) => r.best)) || null,
    /* Uber's own fee inside accounted_fares (negative), so a page that says
       "in fares" beside it can say whose are not gross (FIX-STATUS UNS,
       review of 2026-12-18). Null where no fee was taken off — every window
       Uber filed for, and every window with no Uber row on its fares. */
    accounted_fares_uber_fee: sum(rows.filter((r) => (r.basis === 'fares' || r.basis === 'partial_fares')
      && faresMoney(r) !== r.fares).map((r) => r.uber_fees)) || null,
    accounted_payouts: sum(rows.filter((r) => r.basis === 'payout' || r.basis === 'partial_payout')
      .map((r) => r.payouts)) || null,
    /* The third half, now that there is one. Same shape as the two above and
       the same rule: it sums the CHOSEN figure only, so a channel counted on
       its statement contributes nothing to fares or payouts and vice versa,
       and the three add back to `accounted` exactly. */
    accounted_statements: sum(rows.filter((r) => r.basis === 'statement'
      || r.basis === 'partial_statement').map((r) => r.statement_net)) || null,
    accounted_statement_platforms: rows.filter((r) => r.basis === 'statement'
      || r.basis === 'partial_statement').map((r) => r.platform).sort(),
    /* AND THE BANK SIDE, WHICH IS NO LONGER A BASIS AND MUST NOT DISAPPEAR.
       ─────────────────────────────────────────────────────────────────────
       accounted_payouts sums only the rows COUNTED on their payout, and now
       that the statement wins wherever it exists, Uber leaves that set — so
       every caller reading accounted_payouts for "what reached the bank" would
       have started reading null for 86% of the fleet's money. Twelve surfaces
       do exactly that, from api/public/revenue.js:164 to the driver profile's
       bank card.

       The payout is still real and still means what api/public/revenue.js:194
       says it means. It is reported here across EVERY row that has one,
       whatever basis that row was counted on, because it answers a different
       question from `accounted` rather than a competing version of the same
       one. Measured 2026-09-01..09-07: 156,156.05 across uber and yango,
       against an accounted of 183,325.81 — the gap being the cash the drivers
       already hold. */
    reported_payouts: sum(rows.filter((r) => r.payouts != null).map((r) => r.payouts)) || null,
    /* AND THE PART OF IT THIS PRODUCT DOES NOT COUNT AS INCOME, with the
       channels it belongs to and the basis each of them was counted on
       instead. A page that names the gap has to name the RIGHT reason for it,
       and it cannot work that reason out from the totals: a fleet where uber
       is counted on its statement and yango on its fares has two kinds of
       excluded payout at once, and #finance guessed "uber's statement" for
       money that was yango's fares. The server knows; it says. */
    uncounted_payouts: sum(rows.filter((r) => r.payouts != null
      && r.basis !== 'payout' && r.basis !== 'partial_payout').map((r) => r.payouts)) || null,
    uncounted_payout_platforms: rows.filter((r) => r.payouts != null
      && r.basis !== 'payout' && r.basis !== 'partial_payout').map((r) => r.platform).sort(),
    uncounted_payout_bases: [...new Set(rows.filter((r) => r.payouts != null
      && r.basis !== 'payout' && r.basis !== 'partial_payout').map((r) => r.basis))].sort(),
    reported_payout_platforms: rows.filter((r) => r.payouts != null)
      .map((r) => r.platform).sort(),
    reported_payout_days: rows.reduce((a, r) => Math.max(a, Number(r.payout_days) || 0), 0) || null,
    /* The denominator that belongs to accounted_fares, and only to it.
       #revenue printed the fare half over the FLEET's priced_bookings, which
       was the same number until a channel could report a fare on every booking
       and still be counted on its payout. Yango is that channel: 36 priced
       bookings of 36, none of whose money is in accounted_fares. Naming them
       under a figure they contribute nothing to is a caption describing a
       different measurement from the one above it. */
    accounted_fare_bookings: rows
      .filter((r) => r.basis === 'fares' || r.basis === 'partial_fares')
      .reduce((a, r) => a + n(r.priced_bookings), 0) || null,
    accounted_bookings: measured.reduce((a, r) => a + n(r.bookings), 0),
    accounted_platforms: measured.map((r) => r.platform).sort(),
    /* The statement view rides beside the chosen basis, never inside it:
       adding statement net to a platform already counted on fares or payout
       would count the same trips twice. It is its own pair of fields, summed
       over every platform that has statement rows in the window. */
    statement_net: sum(rows.filter((r) => r.statement_net != null)
      .map((r) => r.statement_net)) || null,
    statement_platforms: rows.filter((r) => r.statement_net != null)
      .map((r) => r.platform).sort(),
    /* DARK is the bookings with no money, not the channels with some.
       ─────────────────────────────────────────────────────────────────────
       This counted every booking on a partial_fares channel, including the
       ones that carry a fare — which is the same double-description this file
       already fixed once for partial_payout, and which its own comment above
       already describes the right rule for: "a partial_fares channel's
       UNPRICED bookings are money nothing reports". Measured on production
       over 365 days, /api/revenue: the tile read "Bookings with no money
       value 27,463, 10.5% of the window" in critical tone while 10,751 of
       those same Bolt bookings carried a fare the tile four places to its left
       was counting as income.

       A `none` channel contributes all of its bookings, because it has no
       figure of any kind. A partial_fares channel contributes only the ones
       nothing priced. */
    dark_bookings: darkOf(darkRows, n),
    dark_pct: bookings ? Math.round((darkOf(darkRows, n) / bookings) * 1000) / 10 : null,
    /* EVERY booking that could carry a fare, has none, and is on a platform
       whose statement does not state it either (2026-12-25). dark_bookings
       counts only a channel under PARTIAL_FARES_PCT, because it answers "is
       the money a floor"; Revenue by platform printed it under the words
       "Bookings with no fare or statement", so on production, 1-20 December,
       it said 0 of 14,997 above a table reading "592 of 597 eligible" for the
       hotels and "363 of 364" for Bolt: six bookings, not none. */
    no_fare_bookings: rows.filter((r) => ['fares', 'partial_fares', 'none', 'zero_payout'].includes(r.basis))
      .reduce((a, r) => a + Math.max(0, n(r.chargeable_bookings ?? r.bookings) - n(r.priced_bookings)), 0),
    /* The other half of the split: bookings on a channel we DO hold money for,
       where that money covers only part of the days the channel worked. Not
       dark — counted in `accounted` and in accounted_bookings — but not fully
       covered either, and a page that prints the accounted total without this
       is claiming a completeness it does not have. On production's 365-day
       window this is uber's 232,832 bookings against a payout covering 209 of
       365 days; on the same fleet's July window uber clears 80% coverage, goes
       to basis `payout`, and this is 0. */
    undercovered_bookings: underRows.reduce((a, r) => a + n(r.bookings), 0),
    undercovered_pct: bookings
      ? Math.round((underRows.reduce((a, r) => a + n(r.bookings), 0) / bookings) * 1000) / 10 : null,
    /* Still only the PAYOUT rows, because that is what the field is called and
       twelve callers read it as one. The honest total across both kinds of
       under-coverage is beside it under its own name. */
    undercovered_payouts: sum(underRows.filter((r) => r.basis === 'partial_payout')
      .map((r) => r.payouts)) || null,
    undercovered_income: sum(underRows.map((r) => r.best)) || null,
    undercovered_platforms: underRows.map((r) => r.platform).sort(),
    /* Money that was charged and is counted as income nowhere, with the
       channels it belongs to, so the page can say it was set aside and why
       rather than letting it disappear between the totals. */
    set_aside_fares: sum(asideRows.map((r) => r.fares)) || null,
    set_aside_fare_bookings: asideRows.reduce((a, r) => a + n(r.priced_bookings), 0) || null,
    set_aside_bookings: asideRows.reduce((a, r) => a + n(r.bookings), 0),
    set_aside_platforms: asideRows.map((r) => r.platform).sort(),
  };
}
