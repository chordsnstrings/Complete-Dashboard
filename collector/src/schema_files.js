/* Every schema file, in the order they must be applied.
   ─────────────────────────────────────────────────────────────────────────
   Its own module so that src/db.js and test/schema.mjs can both IMPORT it.
   test/schema.mjs used to recover this list by regex out of db.js —
   `for (const f of [...])` — which worked until the loop changed shape, at
   which point every database-backed test in the suite failed at once with
   "could not find the schema file list". A list that has to be parsed out of
   another file's control flow is a list waiting to break; a list that is
   exported is not.

   Named rather than globbed, because ORDER is the contract: v18 drops and
   rebuilds views v17 defined, and a directory listing sorts schema_v10 before
   schema_v2. */
export const SCHEMA_FILES = [
  'schema.sql',
  'schema_v2.sql', 'schema_v3.sql', 'schema_v4.sql', 'schema_v5.sql',
  'schema_v6.sql', 'schema_v7.sql', 'schema_v8.sql', 'schema_v9.sql',
  'schema_v10.sql', 'schema_v11.sql', 'schema_v12.sql', 'schema_v13.sql',
  'schema_v14.sql', 'schema_v15.sql', 'schema_v16.sql', 'schema_v17.sql',
  'schema_v18.sql', 'schema_v19.sql', 'schema_v20.sql', 'schema_v21.sql',
  'schema_v22.sql', 'schema_v23.sql', 'schema_v24.sql', 'schema_v25.sql',
  'schema_v26.sql', 'schema_v27.sql', 'schema_v28.sql', 'schema_v29.sql',
  'schema_v30.sql', 'schema_v31.sql', 'schema_v32.sql', 'schema_v33.sql',
  'schema_v34.sql', 'schema_v35.sql', 'schema_v36.sql', 'schema_v37.sql',
  'schema_v38.sql', 'schema_v39.sql', 'schema_v40.sql',
  'schema_v41.sql', 'schema_v42.sql', 'schema_v43.sql', 'schema_v44.sql', 'schema_v45.sql', 'schema_v46.sql', 'schema_v47.sql', 'schema_v48.sql', 'schema_v49.sql', 'schema_v50.sql', 'schema_v51.sql', 'schema_v52.sql',
  /* v53 is GENERATED from api/identity_map.js by bin/gen-schema-v53.mjs — it
     rebuilds person_key so every verified duplicate record folds onto the
     record it duplicates. After v20/v42/v51, so it replaces the expression
     they installed rather than racing them. It is re-runnable and is meant to
     be regenerated whenever the register grows: the guard inside it probes the
     LAST alias id and the number of WHEN clauses, so a column built from an
     older register rebuilds instead of being skipped. */
  'schema_v53.sql',
  'schema_v54.sql',
  'schema_v55.sql',
  'schema_v56.sql',
  'schema_v57.sql',
  'schema_v58.sql',
  /* One-time scrub of credentials already stored: bcrypt hashes and Expo push
     tokens written into trip.raw by the hotel feed before api/redact.js
     existed, and sampled secrets in provider_probe. Guarded by schema_once, so
     it runs once and is a no-op on every boot after. */
  'schema_v59.sql',
  /* One-time retraction of the occupancy segments a later reconcile pass
     superseded — left-truncated fragments of journeys already recorded whole,
     59.9 percent of the table as measured on 2026-09-05. Guarded by
     schema_once, so it runs once per database and is a no-op afterwards. */
  'schema_v61.sql',
  /* trip_ext rebuilt: has_authorization redefined from "an authorization object
     exists" to "an authorisation was granted", with the state it was really
     reporting split into authorization_pending and the provider's own word kept
     in authorization_status. */
  'schema_v62.sql',
  /* driver_photo: the image bytes, because driver_compliance.picture_url holds
     a twelve-hour pre-signed CloudFront URL and the collector that refreshes it
     runs weekly. Measured: 156 of them expired 4 Sep and every one answers 403.
     A separate table so a bytea never rides along on a contact read. */
  'schema_v63.sql',
  'schema_v64.sql',
  /* driver_identity_link: the roster carries one phone number on both of a
     person's records and nothing joined on it, so 58 people rendered as two
     rows with 13,056 trips on the smaller one. Discovered per roster pull,
     applied at the boundary, never silently. */
  'schema_v65.sql',
  /* vehicle_plate: one row per plate over vehicle_profile, which is keyed
     (platform, vehicle_ext_id) and so holds one car once per channel. Until
     Yango's cars/list only Uber wrote that table, and four LEFT JOINs in the
     read API were written as though one-row-per-plate were a property of the
     table. It was a property of who was filling it. */
  'schema_v66.sql',
  /* place_area() + place_cell: no source gives both a name and a coordinate —
     Uber has 315,505 addresses and no fixes, FMS has 222,543 fixes and an
     address beside each one. The gazetteer is built from FMS's pairs so that a
     telematics position can be reported as somewhere a person can picture
     rather than as "25.112, 55.139". */
  'schema_v67.sql',
  /* place_area(), corrected against the gazetteer v67 actually built: blank
     segments were shifting the count past the community ("45HMWX6 - Madinat
     Jumeirah -  1 -  - UAE" resolved to "1"), and a plus code or road number
     in a three-segment address was being returned as a place name. Empties the
     gazetteer so the next collector pass rebuilds it under the new rule. */
  'schema_v68.sql',
  /* Repairs Yango's requested_at, which was mapped from booked_at — that
     provider's closing stamp — and so filed every Yango trip as ending before
     it started. Possible only because trip.raw holds the whole order. */
  'schema_v69.sql',
  /* The driver's own online status, which /v1/vehicle-suppliers/drivers/actions
     has been delivering every two minutes since the live map was built and
     which was being discarded — kept only as a plate-keyed telemetry row, and
     only for the drivers who happened to have a vehicle attached. Two tables:
     what is true now, and every change the provider has timestamped. */
  'schema_v70.sql',
  /* What each platform actually transferred to the company's bank, and on
     which date. The figure #reconcile has been calling "bank payout" is the
     per-driver earnings of a week, not a wire.

     THE "7.1% APART" THIS ENTRY USED TO CITE IS RETRACTED. It compared the
     week 7–13 Sep against the wire paid on Monday 7 Sep, and by the settlement
     cadence that wire settles 31 Aug – 6 Sep — the week before. Re-measured
     2026-09-17 against the right wire, the one paid Monday 14 Sep: ours
     110,962.09, Uber's 111,179.66, a difference of 217.57, or 0.20%. The two
     still describe different events and the small difference is the
     interesting part; 7.1% was a wrong-week comparison, not a measurement of
     it. See src/sources/uber_payout.js for the full arithmetic.

     Two tables: the transfers themselves (Uber and Bolt publish them; Yango
     publishes no such category at all), and the provider's own daily
     statement, which is what makes a transfer checkable rather than merely
     stated. */
  'schema_v71.sql',
  /* One index. The operator's last-trip rule asks who ENDED the most recent
     Uber trip on a car, and every index this table carries is keyed on
     requested_at — so the rule, and the three per-plate history reads that
     came with it, were scanning a 175,000-row table 360 times per request on a
     basic-xxs box. See the file for why the alternative (bounding those reads
     to a hard-coded date) was rejected as trading a performance fix for an
     honesty one. */
  'schema_v72.sql',
  /* One more index, and it is the one the last deployment's own verification
     found. An unfiltered min(at) over driver_status_event — the only query
     behind /api/unauthorized/attributed that does not look at the window —
     was a sequential scan of a heap the live tick rewrites every two minutes,
     and it cost 67 to 109 seconds on a window holding ZERO segments. See the
     file for the five timings that name the cause, and src/db.js for the
     other half of the fix. */
  'schema_v73.sql',
  /* platform_account_day.checked_at — when a HUMAN last asked Uber live about
     this day, which collected_at cannot answer. collected_at is DEFAULT now()
     on the insert and the nightly walk asks each day exactly once, so it is
     frozen at "when the backfill got here" for ever. Measured 2026-09-17: all
     23 statement rows on production (4 ecosine, 19 egari) were written by that
     walk and not one has been put to Uber by a person, yet under the old
     schema they are indistinguishable from a row somebody checked five minutes
     ago. NULLABLE and no default: NULL means nobody has asked, which is the
     absent-with-a-reason the page must print rather than a date. */
  'schema_v74.sql',
  /* What we asked Uber for and what came back, so a day the provider has
     nothing for is asked once instead of every run for ever. Invisible while
     the walk only works inside the month Uber does hold; fatal the moment the
     window widens to backfill 390 unasked days per fleet, which is what the
     payout work needs. Three outcomes, not a done flag: stored, empty and
     refused are different facts and only refused is retried. */
  'schema_v75.sql',
  /* The transaction ledger's verdict on the wire register. The register is
     built from a report that carries one aggregate row and no date, so it is
     asked a day at a time and the walk asks Mondays first — and every one of
     the twenty payout dates found across seventeen months IS a Monday, which
     makes the cadence very likely and not checked. REPORT_TYPE_PAYMENTS_ORDER
     is per transaction and dated, so one report over a window names every wire
     in it whatever weekday it fell on. See the file for the probe that
     established that and for why the audit never overwrites a stored amount. */
  'schema_v76.sql',
  /* The person a debt belongs to, as a row with an id of its own. Adopts the
     `driver` / `driver_platform_id` pair declared at sql/schema.sql:28-43 and
     never wired up — a grep finds zero readers and zero writers — because the
     advance ledger cannot key money on a provider's idea of who somebody is.
     For the hotel channel there IS no account id: api/driver_routes.js:286
     synthesises 'name:' || CANON(driver_name), and a re-spelling upstream would
     orphan a balance. The read-time fold is worse still: src/identity_link.js
     withdraws unconfirmed links on every collector run and
     /api/same-person/decide is UNAUTHENTICATED, so a debt could be moved
     between two humans by an anonymous POST. The person is therefore resolved
     once, at write time, and the row records which resolver decided it. Adds
     the per-person cash rule (the operator states it varies) and the pay basis,
     which is documentation and explicitly not a formula. Changes nothing about
     how any existing page resolves a driver. */
  'schema_v77.sql',
  /* The driver's current account: advances, repayments, cash deposits,
     deductions and RECORDED pay, one signed row per event, append-only. One
     sign convention throughout — positive increases what the driver owes this
     company — and the sign cannot be wrong, because direction is tied to the
     type by a COMPOSITE foreign key (type_code, direction) and the amount's
     sign is tied to direction by a CHECK. A type registry makes new advance
     formats a row rather than a migration. `book` keeps a cash deposit from
     reducing an advance balance. `entry_source = 'verification'` exists so this
     repo's own "every modal filled" ritual cannot leave permanent debt against
     a real person. Receipts are BYTEA with a twelve-month expiry, the shape
     driver_photo already proved on this deployment's ephemeral disk. The 35%
     policy is stored and effective-dated with its own history, NOT in
     app_setting, which is the credential store and deletes without one. */
  'schema_v78.sql',
  /* cash_opening was seeded -1 and an opening cash position is cash the driver
     IS HOLDING — a positive obligation. At -1 it would have subtracted the
     whole opening position from the very exposure figure the 35% policy is
     enforced with. Corrected under a guard that only fires while the type is
     unused, because v78 rightly says changing what a type MEANS is a new code
     once entries exist. Adds a boot-time assertion over every type's direction,
     since the composite key guarantees an ENTRY agrees with its TYPE and can
     say nothing about whether the type itself is right. */
  'schema_v79.sql',
  /* v80 — trip_cash, the ONE definition of what a cash fare is worth.
     The operator's rule is that a cash fare is the driver's money from the
     moment they take it and only a hand-in reduces it, so the increase is a
     measured term from trips rather than a ledger type. Two surfaces need that
     measurement (exposure's `collected` CTE and the per-person register) and
     api/public/settlement.js:203-210 records what happened last time two
     surfaces each carried their own. */
  'schema_v80.sql',
  /* Bolt's balance ledger, one row per fleet per day, and Bolt's own statement
     of its next payout date. getPayouts lists a Monday payout days late — the
     21 September 2026 payout reached both fleets' banks and was absent from it
     two days later — while getFleetBalanceDetails shows it the same day. A
     separate table and not platform_payout, so a payout is never counted twice
     when the lagging register catches up. */
  'schema_v81.sql',
  /* Which saved value a credential observation was about. The collector held
     the old Uber cookie for a minute after the operator saved a new one, and
     its refusal of the OLD value was painted over the new one as "stopped".
     A row now carries the version it was observed with, and one about a
     replaced value is dropped or read as describing that earlier value. */
  'schema_v82.sql',
  /* The operator's HR roster export, one immutable snapshot per upload, keyed
     (fleet, employee_id) because HR's D-numbers repeat across the two fleets.
     The only source for passport, Emirates ID, visa and RTA-permit expiry, and
     a second licence expiry beside Yango's. Proposals HR implies about who is
     one person live in their own table, never in driver_identity_link, whose
     rule sweep deletes every unconfirmed row it did not write this run. */
  'schema_v83.sql',
  /* FMS's live seat count (GetVehicleCurrentDetails `Seatcount`) on
     telemetry_snapshot. FMS and CABMAN are two separate seat-sensor providers;
     until now only CABMAN's live seat reading and FMS's per-trip count were
     kept. */
  'schema_v84.sql',
  /* occupancy_segment gains `source` ('cabman' | 'fms_live' | 'fms_trip') and
     a primary key that includes it, plus the FMS journey's passenger count.
     The reconciler now judges FMS as a second seat-sensor provider, and a key
     without the source would let one provider's pass delete or overwrite the
     other's segments on the two cars that carry both trackers. */
  'schema_v85.sql',
  /* Sign-in and access (ULM): people, sessions, teams, grants over fleets,
     one-time links, access requests, device tokens, four-eyes proposals,
     reviews, settings and a hash-chained audit log. collector/docs/ULM-DESIGN.md
     is the design. Additive: nothing existing changes. */
  'schema_v86.sql',
  /* Fleets named from the platforms (ULM-DESIGN §3): the accounts each
     platform reports with their real ids and the names they give, which
     fleet each belongs to, the history of those names, and the changes
     waiting for an Owner. fleet gains the admin's chosen run of words and how
     its name was derived. Additive; the two fleets keep their ids. */
  'schema_v87.sql',
  /* SMS (2026-09-28): the outbox every message is decided into (sent,
     waiting for 07:00, or held with its reason), a staff member's own
     confirmed mobile for a reset code, one-time codes stored as HMACs, and the
     moment the unregistered-trip message went live so it never reaches back
     into the journeys already on file. Additive. */
  'schema_v88.sql',
  /* Yango (2026-09-29): drop the probe row for the console ledger path, which
     the nightly probe no longer asks — it asks the key host's v2 ledger under
     'transactions/list', which is what the collector reads. */
  'schema_v89.sql',
  /* Yango (2026-09-29): re-file the YANGO_COOKIE 'ok' the old 403/401
     reading wrote as 'unknown', with no last-ok time — only rows written
     before the new code went live, while the console is not ok. */
  'schema_v90.sql',
  /* The 07:00 daily report email (2026-09-29): recipients (added on the
     Access page, seeded once from the environment), the day as composed,
     and each send. Additive. */
  'schema_v91.sql',
  /* Yango (2026-09-29, the operator's word): the console's weeks restated
     from gross to net from their own raw figures, and their distance filled
     from Yango's `distance`; rebuilt weeks untouched; a replay is a no-op. */
  'schema_v92.sql',
  /* Identity (2026-09-29, the operator's ruling: "both of them are the same
     people"): the two person rows for Ali Abbas Ahmed (uber) and Ali Abbas
     Faiz Ahmed (bolt) folded into the Uber one, with every ledger entry,
     account, audit and sms row moved and one audit row naming each. Refuses,
     with a recorded reason, if both carry an opening of the same kind. A
     no-op where the accounts are unplaced or already on one person. */
  'schema_v93.sql',
  /* Performance (2026-09-29): three partial indexes for the feeds page's
     "newest seat reading per car" lookups, which walked a silent car's whole
     telemetry history — 15.9 s and 13.8 s for the page on production.
     Additive; no row changes. test/feeds_seat_index.test.mjs. */
  'schema_v94.sql',
  /* v95 (2026-09-30): cash_email_send — what Resend said for the 08:00 cash
     email (src/cash_sms_email.js), one row per day per address, so a failed
     send is retried and nobody gets a day's list twice. Additive.
     test/cash_sms_email.test.mjs. */
  'schema_v95.sql',
  /* v96 (2026-09-30): low_trips_email_send — the 08:00 email of active
     drivers under the day's minimum trips (src/low_trips_email.js): what
     Resend said per address, and the list as composed. Additive.
     test/low_trips_email.test.mjs. */
  'schema_v96.sql',
  /* v97 (2026-09-30): monthly_report_send — the monthly report email
     (src/monthly_report.js): what Resend said per month per address, and the
     report as composed. Additive. test/monthly_report.test.mjs. */
  'schema_v97.sql',
  /* v98 (2026-10-02): revenue_target — the month's gross target for both
     fleets, one row per save, never updated (api/revenue_target.js). Additive.
     test/revenue_target.test.mjs. */
  'schema_v98.sql',
  /* v99 (2026-10-05): two trip indexes for the attribution — (person_key,
     driver_ext_id) for the candidate's Uber status, (plate,
     coalesce(ended_at, requested_at)) for the newest-trip-in-window probe.
     Additive. test/spd_attribution.test.mjs. */
  'schema_v99.sql',
  /* v100 (2026-10-06): sms_outbox kinds target_nudge and target_run for the
     13:00 / 18:00 goal texts (src/target_sms.js). test/target_sms.test.mjs. */
  'schema_v100.sql',
  /* v101 (2026-10-08): the Yango "MUHAMMAD KHALID" (8089d680…) moved off the
     person row of Muhammad Khalifa Afzal Khalid onto one of its own — the
     operator: "unlink these two and put it back in queue". The spine never
     detaches, so the link going back to the queue did not split the row. */
  'schema_v101.sql',
  /* v102 (2026-10-08): the operator's review of the duplicates, on the person
     spine. 192 people ruled one person; those still on two person rows
     because of ledger money are folded the way v93 folded Ali Abbas Ahmed,
     with an audit row each, refused where an opening is on both rows or the
     row that would fold holds somebody else's account.
     test/identity_review_merge.test.mjs. */
  'schema_v102.sql',
  /* v103 (2026-10-09): the chat assistant's conversations, messages and
     fetched results — deleted 24 hours after they are written (the operator:
     "remove all memory every 24 hours, including generated files").
     test/agent_routes.test.mjs. */
  'schema_v103.sql',
  /* v104 (2026-10-11): the month target shared by weekday — the weights each
     save shared its month by, and each month's trips-minimum weights,
     frozen. The operator: "A historically bad day on a Sunday can't be
     expected to perform the same way as weekday." api/target_weights.js. */
  'schema_v104.sql',
  /* v105 (2026-10-12): the operator's ruling that the Bolt "shajahan Mk" and
     the Uber "Shajahan Machilakath" are one man — the row v102 made of his
     Bolt accounts folded into his Uber row, as v102 folds, with an audit row.
     test/identity_shajahan_merge.test.mjs. */
  'schema_v105.sql',
  /* v106: driver_online_hour — Uber availability per account per Dubai hour,
     cut from the spans driver_day.online_min sums and kept past Uber's 31-day
     timeline (the operator, 2026-10-14: "show driver online by hour on uber and
     store it"). Written by src/rollup.js refreshOnlineHours. */
  'schema_v106.sql',
  /* v107: driver_online_hour_build — what the hour store was last built from
     (the instant it read the timeline, and back to which day), so
     /api/online/hours never reads an unbuilt hour as nobody online. */
  'schema_v107.sql',
  /* v108: the operator's ruling of 2026-10-15 — the Bolt "Mohammad Shahin
     Mohammad Shahazan" folded into the person row holding his Uber account
     (v105's recorded merge, for this one person). */
  'schema_v108.sql',
  /* v109: low-performer watch lists — a below-target list saved on a day and
     followed from then on (api/lowperf_routes.js), kept by the Owner and the
     Operations managers. */
  'schema_v109.sql',
  /* v110: what the ntfy watcher last told the operator about each banner row
     (api/alerts.js), so a restart re-announces nothing. */
  'schema_v110.sql',
  /* v111: daily targets by vehicle class — AED a car on an average day for
     each make + model + year, and one for every other car; a save governs
     from its day into every later month (api/revenue_target.js). */
  'schema_v111.sql',
  /* v112: the token-expiry warnings the ntfy watcher has sent — one row per
     token (its setting and its expiry), so a restart never repeats one and a
     fresh paste is warned about again (api/alerts.js expiryTick). */
  'schema_v112.sql',
  /* v113: charging from PowerDrive (YoCharge) — its customers and their
     wallets, the reviewed links to our people, and our customers' charging
     sessions (src/sources/yocharge.js). */
  'schema_v113.sql',
  /* v114: charging_link's 'held' tier (a fold's contradictory decisions,
     never recomputed) and one confirmation per customer (a unique index). */
  'schema_v114.sql',
  /* v115: data retention — the record of each nightly pass (retention_run,
     retention_run_table), the boundary pages read to say "thinned by
     retention before <date>" (retention_state), and the duplicate
     (plate, captured_at DESC) index on telemetry_snapshot dropped, keeping
     the twin the planner already uses (src/data_retention.js). */
  'schema_v115.sql',
  /* v116: Bolt's fleet-integration orders (getFleetOrders) — one row per
     order with what the collector did with it: filled a portal trip row,
     stood in for a trip the portal had not answered for, or was held
     (src/sources/bolt_orders.js). */
  'schema_v116.sql',
  /* v117: Uber's live per-trip money — one row per transaction from POST
     /v1/vehicle-suppliers/transactions (src/sources/uber_transactions.js), a
     per-trip view over them, and trip.price_source, which says where a price
     came from so the live feed can fill only where nothing better exists. */
  'schema_v117.sql',
  /* v119: two day roll-ups the hero sparklines read through /api/history
     (api/history_routes.js) — each Uber account's first ONLINE instant per
     Dubai day (the #online-time Late series, for any expected start) and cash
     fares by account and day (the #deposits ceiling, cut at each week's end)
     — and when each was last built (src/history_rollup.js). v115–v118 belong
     to the other builders of the same batch. */
  'schema_v119.sql',
  /* v121: passkeys and single sign-on (ULM-DESIGN §5.1, §14 decision 3) —
     access_passkey (credential id, public key, sign count, transports, the
     person), access_sso_identity (the provider's subject for a person) and
     access_session.auth_method. Both methods are off until the Owner turns
     them on; api/access/signin_methods.js. */
  'schema_v121.sql',
  /* v122: ULM Phase 4 — access reviews as a cycle (access_review_cycle and
     access_review_item: every grant and team place, each with its reviewer
     and a state; unattested access ends 14 days after the close), the
     dormancy columns on access_user (reinstated_at restarts the 60-day clock,
     dormant_since lets sign-in say why), and finding_owner (who took, was
     assigned or closed a finding on #insights). api/access/reviews.js and
     api/access/findings.js. */
  'schema_v122.sql',
  /* v124: row-level security as the backstop to the API's fleet filter
     (ULM-DESIGN §4) — the restricted fleet_request role and the functions
     that secure one table or view at a time; src/db.js runs them after the
     migrations, one object per statement (src/fleet_scope.js). Every
     statement guarded: without CREATEROLE it creates nothing and is inert. */
  'schema_v124.sql',
  /* v125: flights landing at DXB and DWC from the OpenSky Network
     (src/sources/flights.js) — the nightly confirmed list per UTC day, what
     happened when each day was asked (collected / not published yet / failed
     / none returned), landings inferred live from the final approach as
     labelled estimates, and how many live polls ran each hour. Read by
     GET /api/airport (api/airport_routes.js). No fleet_id: not fleet data. */
  'schema_v125.sql',
  /* v126: every pickup and drop-off placed (FIX-STATUS PLC) — trip_place, the
     resolved area per booking endpoint with its basis or its true reason;
     place_vote and booking_cell, the gazetteer in the bookings' own words
     that names a tracker or plus-code position. Filled by src/trip_places.js;
     place_area() is untouched. */
  'schema_v126.sql',
  /* v127: card-machine payments from Network International (FIX-STATUS
     CARD-1) — card_payment as the sheet has it (terminal id on every row,
     chargebacks negative), card_import per read, card_id_link for a person's
     Emirates-ID-to-driver decisions, and the card_id_person view (link first,
     then the HR export). Filled by src/sources/network_cards.js. */
  'schema_v127.sql',
  /* v128: card_fare_day — the fares a driver collects on (cash trips and the
     hotel's pos-driver fares) per account per Dubai day, summed by
     src/card_fares.js after each card-payments read, so phase 3's cash in
     notes reads a small table instead of the trip views (FIX-STATUS CARD-3). */
  'schema_v128.sql',
  /* One driver's movement per Dubai day — minutes stopped, moving and with a
     passenger, waiting online, km, per half-kilometre cell, and pickups and
     drop-offs placed by Uber's job stages and the tracker — built by
     src/movement_rollup.js for the driver page's range view. */
  'schema_v129.sql',
  /* The movement rollup, granular: every stop, drive and silence of a
     person-day, and which car was theirs when, for Territory's routes,
     stops and parking spots (src/movement_rollup.js, api/movement_track.js). */
  'schema_v130.sql',
  /* The audit of 2026-11-25's three fixes: an index for the stale-tracker
     insight, a fare_only count on cash_fare_day for /api/ledger/exposure, and
     coverage_day for /api/coverage (src/coverage_rollup.js). */
  'schema_v131.sql',
  /* Network International's emailed card-machine reports: ni_report,
     ni_card_txn, and card_payment.bank_ref/id_basis (FIX-STATUS NIR). */
  'schema_v132.sql',
  /* Driver category, set by a person from HR's information: the append-only
     driver_category_change (docs/DRIVER-CATEGORY-PLAN.md, FIX-STATUS DCT). */
  'schema_v133.sql',
  /* Driver tiers A / B / C: tier_threshold_set, driver_tier_month (a final
     row never changes) and driver_tier_override (FIX-STATUS TIER). */
  'schema_v134.sql',
  /* Bolt: the price quoted on a booking that never ran is cleared from
     trip.price — a price is money only once Bolt finalised a fare
     (FIX-STATUS BQP; src/sources/bolt.js portalRow applies it from now on). */
  'schema_v135.sql',
  /* trip_cash: Bolt cash is Bolt's own figure (price − cash discount) where
     its order is held, at most the price where not; v80's columns unchanged
     (FIX-STATUS CASH, CAL-C5). */
  'schema_v136.sql',
  /* driver_statement_day.root_priced (the running week's REST net_fare is
     only the tail since the last daily payout, CAL-M1), and custody_live's
     revenue and km on has_fare's and has_distance's rules — v19's thirteen
     columns unchanged (CAL-R7). */
  'schema_v137.sql',
  /* Trip fields that are not what they claim: Bolt's quoted route distance
     on a booking that never ran (CAL-T5), and a hotel end time hours past
     any drive the booking could have been (CAL-T2). Lossless: raw keeps both. */
  'schema_v138.sql',
  /* Yango summaries with no money field restated from a false 0.00 to NULL,
     and rollup_* gains chargeable_bookings (FIX-STATUS CAL-M2, CAL-R11). */
  'schema_v139.sql',
  /* Charging: every session_plate row of a linked customer made eligible once
     for the rule that checks the plate against who drove (FIX-STATUS CAL-K1,
     src/sources/yocharge.js attributeSessions). */
  'schema_v140.sql',
  /* cash_fare_day.at_most — the Bolt cash trips whose figure is a ceiling —
     and card_fare_day rebuilt from the new trip_cash (FIX-STATUS CASH). */
  'schema_v142.sql',
  /* vehicle_driver_day.computed_at, so the custody rebuild can sweep the rows
     custody_live stopped producing after it upserts (FIX-STATUS SIB4). */
  'schema_v143.sql',
  /* rollup_* gains Uber's own fee per bucket, so /api/trend/monthly values a
     month with no Uber statement at fares less Uber's fee (FIX-STATUS UNS). */
  'schema_v144.sql',
  /* Driver tiers: the base is money in AFTER Bolt's and Yango's commission —
     driver_tier_month.money_gross / bolt_off / yango_off / commission_basis
     and the commission_unmeasured reason (FIX-STATUS TIERNET). */
  'schema_v145.sql',
  /* trip's plain name fold, indexed for the driver page's person-key lookup
     (api/unauthorized_sql.js personKeysForDriver; FIX-STATUS DRVQ). */
  'schema_v146.sql',
  /* Where the money is, Phase 2: hotel payments recorded against the bookings
     they settle, and the sms_outbox kind for a hand-in receipt (D5, off by
     default) (docs/WHERE-THE-MONEY-PLAN.md; FIX-STATUS WTM2). */
  'schema_v147.sql',
  /* Each charging wallet's balance, first and last reading of the day: the
     record "extra charging" needs from 1 January 2027 (COMPANY-SYSTEM-PLAN
     section 5.3). */
  'schema_v148.sql',
  /* Tesla's own record of our cars: the free reads only (src/sources/tesla.js). */
  'schema_v149.sql',
  /* The garage: visits, lines, invoices, who is responsible for each car, and
     what each car did each day (docs/GARAGE-PLAN.md). */
  'schema_v150.sql',
  /* A wrong entry in a driver's account undone by a second entry that names it
     (the correction types and the driver_ledger_standing view), and the fixed
     monthly amount an investor driver pays (investor_fee). */
  'schema_v151.sql',
  /* What an automated finding was compared with: bookings only, from
     2026-12-25 (src/analyst.js METRICS). */
  'schema_v153.sql',
  /* When a pair was ruled two drivers, and by whom (Possible duplicates). */
  'schema_v156.sql',
  /* The cost book: types of cost, suppliers, every cost with who bears it, the
     Salik statement and its crossings, what is set aside, and closed months
     (docs/MASTER-PLAN.md Stage 3). */
  'schema_v157.sql',
  /* An opening cash count of 0 is a count, not a blank: the two checks that
     refused an amount of nought now allow it for that one entry type. */
  'schema_v160.sql',
  /* Unauthorized trips that become money: cases, their history, what was
     received, known places, the rules, and a book of its own in the driver's
     account (docs/COMPANY-SYSTEM-PLAN.md section 5A). */
  'schema_v161.sql',
  /* Driver pay by the operator's rules, the daily estimate, the pay run, whose
     each Salik crossing was, leave, and traffic fines
     (docs/COMPANY-SYSTEM-PLAN.md section 5). */
  'schema_v164.sql',
  /* A month of no pay, and a deduction given back: what a pay run could not
     write on a driver's account. */
  'schema_v165.sql',
  /* The car file: a car by its VIN, its plates over time, how it is held, its
     contract and payments, its papers and their exceptions, its sale
     (docs/MASTER-PLAN.md Stage 7). No cost is kept in it. */
  'schema_v167.sql',
  /* Handing a car over: who gave it to whom, when, in what state. */
  'schema_v168.sql',
  /* Accidents: who drove, the paper, the claim and its money; and the day from
     which a car off the road leaves that day's target (GARAGE-PLAN ruling 13). */
  'schema_v169.sql',
  /* The garage's old invoices and the team's log, loaded once as history. */
  'schema_v170.sql',
  /* Company money: what is owed to suppliers and paid, what is expected every
     month, the bank's own statements and what each line is, and the month
     close with its second person and its frozen figures (docs/MASTER-PLAN.md
     Stage 9). */
  'schema_v171.sql',
  /* The kinds of cost, set by a person, with every change kept. */
  'schema_v172.sql',
  /* The driver's own page: its one setting, who may use it, the languages a
     person has confirmed, sign-in codes, driver sessions, and the questions
     drivers ask about a line of their pay (docs/MASTER-PLAN.md Stage 6). */
  'schema_v174.sql',
  /* Invoices to hotels: the account, the ride on one invoice only, numbers
     without a gap, VAT by date, credit notes (docs/MASTER-PLAN.md Stage 10). */
  'schema_v176.sql',
  /* The sale of a car: a second person for the price, a correction that keeps
     the row it replaces, and a line of its own (docs/MASTER-PLAN.md Stage 10). */
  'schema_v177.sql',
  /* Leave days earned, end of service, and the salary bank file: the law's
     numbers dated with their source, each driver's contract facts, a month of
     end of service in the cost book, and every file made for the bank with what
     the bank answered (docs/MASTER-PLAN.md Stage 10). */
  'schema_v179.sql',
  /* RUN (docs/RUN-PLAN.md): a PDF is a proof too; then one file a part. */
  'schema_v180.sql',
  /* A driver before the first trip, the driver sheet, a mobile number HR sets, the fleet from a date, an account taken off a person. */
  'schema_v181.sql',
  /* A renewed paper between two HR exports, leave asked for and approved, notes about a driver, office staff. */
  'schema_v182.sql',
  /* A driver who leaves: the steps and the last money. */
  'schema_v183.sql',
  /* The office cash box, one picture for a day of hand-ins, who held a card machine, one bank line for several rows. */
  'schema_v184.sql',
  /* The shift plan, and texts a person writes. */
  'schema_v185.sql',
  /* Complaints and lost property. */
  'schema_v186.sql',
  /* A car added by hand, a list of fines from a file, a second person for a garage bill. */
  'schema_v187.sql',
  /* Km read on a car, service rules, spare parts. */
  'schema_v188.sql',
  /* Who does which job, and the e-mails that say so. */
  'schema_v189.sql',
  /* A waiting driver paid on what is known, and a driver to whom nothing is due. */
  'schema_v190.sql',
  /* v191–v193: sign-in made ready (docs/ULM-DESIGN.md §17): links that are sent and a way back, the day it starts,
     the Access pages. */
  'schema_v191.sql',
  'schema_v192.sql',
  'schema_v193.sql',
  /* Tesla control: which cars take a command, the switch, and every command sent. */
  'schema_v194.sql',
  /* The Salik and fine files as they are really downloaded: a crossing by its number, a report complete to its last crossing, every line of every list of fines. */
  'schema_v195.sql',
  /* Uber cash trips blocked by hand: who set the block in Uber, when, and who allowed cash again. */
  'schema_v196.sql',
  /* What a call to a driver gave, and the note one shift leaves for the next. */
  'schema_v197.sql',
  /* Whose counter a reading of the kilometers was, where a tracker gave it. */
  'schema_v198.sql',
];
