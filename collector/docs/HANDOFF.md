# Handoff — where the fleet dashboard stands, 2026-10-20

Written 2026-10-20 (about 04:45 UTC) by a fresh session whose only job was to
work out what the previous session ("Ecosine/Egari fleet tracking APIs",
2026-08-21 → 2026-10-19) did and what it left. **Read this before the other
standing notes; it tells you which of them are out of date.** It does not
replace them — FIX-STATUS.md is still the ledger, COVERAGE.md still owns the
providers and the traps — it reconciles them against code, git and
production as of this date, so the next session does not have to.

Everything below was checked against HEAD `e542bdb` and against production
with cache-busted GETs (`&_=$RANDOM`), unless it says "unverified". Nothing
here was checked behind sign-in or against the DigitalOcean API (no token in
this environment).

When you change something this note lists as pending, strike it here **in
the same commit** — or delete the row — so the note does not become the next
stale document.

---

## 0. Do these first

| # | what | why now | who |
|---|---|---|---|
| 0.68 | **Finance and Where the money is called cash from before the chosen dates a part of their Net Revenue, Forecast had no figure for the running month on the 1st, and a driver's Target panel folded away why it has none: WRITTEN 2027-01-01, not live** (FIX-STATUS JAN1, PR 119). No figure was wrong, only the sentences. | Deploy when the operator says so, then open `#finance`, `#where` for one day. | Operator |
| 0.67 | **A month is finished when it is over, and six smaller faults: LIVE since 2026-12-31 02:47:20 UTC** (PR 118, `35086e8`, FIX-STATUS SWP117; the walk after it: AUDIT, 2026-12-31). Forecast, Capacity, Causes, Trends and Driver retention use one rule, `monthPartial` in `api/window.js`. | **Nothing. Seen on 1 January 2027:** no month so far in the answer, and the page says so. | Done |
| 0.66 | **HR's licence date first on Drivers, Driver economics and the group pages: LIVE since 2026-12-30 14:59:35 UTC** (PR 117, `f62e6e7`, FIX-STATUS HRFIRST; "Use HR dates first", the operator the same day). Drivers and Compliance name the same 58 people. | HR's list is of 23 September. A renewal HR has not sent since then reads as expired on every page now, not on Compliance alone. | **Operator** uploads the next HR list |
| 0.65 | **Fines and tolls do not look at a signed handover: FOUND 2026-12-30, not changed.** `src/toll_match.js` reads them from a view `car_held` and says "until it exists"; no schema creates it, so who had a car is taken from the bookings alone. | Nothing is wrong today, because no handover has been recorded yet (0 on 2026-12-30). Once Operations hand cars over in the app, a fine on a day with a handover and no booking goes to a person to choose, though the app knows who signed for the car. Creating the view changes who is charged. | **Operator** decides, then Claude: the view, the matcher's test with a handover on the day, on the day before and given back at noon, and a comparison with today's answers |
| 0.64 | **OPS, the daily work of Operations in fewer steps: LIVE since 2026-12-30 10:20:53 UTC** (`7d44183`) (FIX-STATUS OPSDAY; RUN-PLAN 3b has the operator's seven answers of 2026-12-30). Call beside every driver, late against the driver's own time, My shift with a note for the next one, lists one can type in, trips answered from the list, cash taken for Accounts to accept, Tesla lock, find and cool on the live list, kilometers from the trackers. PR 115; the review's eleven findings are fixed and listed in OPSDAY. The two rights of the Dispatcher that were left out of it, to record an accident and to say why a car stands, are live since 14:04:54 UTC the same day (PR 116, `318020a`), with the licence dates nobody filed and the UAE mobile first (LICDATE). | (1) The walk of all addresses on production, 2026-12-30 evening. (2) Before the texts about unauthorized trips are touched: the operator reads the exact words first. (3) A text a person writes, and a Tesla button, need somebody signed in, and nobody has an account yet. (4) Who may read the notes between shifts: today also the Cash desk, the Technician and the Analyst (class ID), because a note can name a driver. | **Operator**, then Claude |
| 0.63 | **Block Uber cash trips above AED 1,000, by hand: LIVE since 2026-12-29 18:17Z** (PR 113, `b0d8968`, FIX-STATUS CASHSTOP): a page and three to-do lines for Operations and Dispatch. | 73 drivers were on it on the first evening (51 Ecosine, 22 Egari), because no hand-in was ever recorded. A driver comes off only when a hand-in or a count is recorded, so the cash desk has to record them. | **Operator**: count each driver once on Starting balances, or give the sheet of ATM deposits. |
| 0.62 | **The Salik and fine files as they are downloaded, LIVE since 2026-12-29 18:07Z (PR 112, `3d33120`)**. No real file has been loaded on production yet (30 December): one box for all files, known by their content; fines approved together by the operator's rule; Uber's toll refund by trip (FIX-STATUS SALFINE). | Uber's refunds were held against the real tolls on 2026-12-30 and agree: 101.6% over 7 to 27 December, no week further off than 3% (COVERAGE, the refund trap). What was read, week by week, is on the Salik page ("Toll refunds in Uber's report", PR 114). Left: look at a few drivers one by one when the first month is worked out, since this was by fleet. Nobody has a driver category yet, so no hotel driver is known. Investors' own tolls are shown as owed and not collected: build it when there is an investor. | The operator: load the files; nobody is charged without his OK. Rules: COVERAGE "The operator's rule on fines" |
| 0.61 | **The new menu is LIVE** since 2026-12-29 05:28Z (FIX-STATUS MENU; PR 110, `595f3dc`, with 0.60). One menu on the left that folds to its icons, one row of tabs, My pages with pins, one search box, Back to the row. Every name and address as it was. **A new page needs a place in `api/public/menu.js` LINES and a mark of its own in `icons.js`; tests fail without either.** | The search box's fix (it lost what was typed while it loaded) is live too (PR 111). A few of the staff try it for a week; moving a page to another line is one line of `menu.js`. | operator, then Claude |
| 0.60 | **Tesla control is LIVE and switched off** since 2026-12-29 05:28Z (FIX-STATUS TCTL; COVERAGE "Tesla: commands"). Operations sees every Tesla and sends it a command; 72 of 79 cars can take one. It ships switched off. | (1) The key for commands arrives with the next run of the GitHub job "Tesla token" (every 4 hours, by itself). (2) An Owner turns control on, and sends the first command to one parked car that the operator names. (3) Accounts for the people who will use it: nobody can send without signing in. | operator, then Claude |
| 0.59 | **How a charging wallet was recharged is not collected: PowerDrive refuses it to our key** (asked once on production, 2026-12-29: 403; FIX-STATUS RCH). | The operator asks PowerDrive for the right to read the wallet history, or for its Wallet Top Up Report every month. Then the top-ups by kind on the Charging page. | operator, then Claude |
| 0.58 | **Both trackers are back, through our own relay in Bangalore** (FIX-STATUS RELAY): FMS since 2026-12-29 07:17Z (silent since 26 December), CABMAN since 07:40Z the same day (silent since 11 December). Neither server can be reached from Germany, where the app runs. FMS's journeys of the missing days were fetched again; the live positions of both are lost for those days, because both only ever give the present one. | Nothing to do. Asking FMS and CABMAN to open their servers to Germany would make the relay (USD 5 a month) unnecessary: then take `FMS_BASE` and `CABMAN_URL` out of the app spec and delete the app `fms-relay`. | operator |
| 0.57 | **GLANCE and TERMS – LIVE since 2026-12-28** (PR 107; FIX-STATUS GLANCE and TERMS). A driver's page opens with every team's figures; every figure has one name in the whole app, from `api/public/terms.js`, and `test/terms.test.mjs` fails on any other. **Take a new label from T or OPS; add a new figure there first, with what it counts.** | Nothing. Sign-in stays optional ("keep sign in optional still", 2026-12-28). | Claude |
| 0.56 | **RUN and ULM – LIVE since 2026-12-28** (PR 107; FIX-STATUS RUN, ULM; docs/RUN-PLAN.md; docs/ULM-DESIGN.md section 17). Adding drivers and cars by hand and from a sheet, papers, leave, leavers, the pay run, cash of one day and the office box, the shift plan, texts, complaints, service and parts, the to-do list with its e-mails; and everything that stopped sign-in from being required. Read afterwards by three who had not built it: 39 points, all fixed (FIX-STATUS RUN, RUN-M, ULM). The fourteen new schema files ran in under a second on a copy the size of production. | (1) Deployed. (2) **Sign-in stays optional: the operator's word of 28 December 2026.** Do not require it or set a day for it until the operator says so. Then the day sign-in starts, in the seven steps of ULM-DESIGN 17.3: the second Owner or the printed emergency code first. (3) The staff list with a role for each. (4) Outside the app: the free uptime check on `/api/health`, one restore drill (docs/BACKUP-RESTORE.md). `PUBLIC_URL`, the e-mail key and the first Owner's sign-in name and password ARE set on the live API (asked of DigitalOcean on 2026-12-28, no value read out). One copy of the API only: sign-in limits and half-finished sign-ins live in its memory. | operator, then Claude |
| 0.55 | **RUN – what is left before the company runs only through this app** (audit of production, 27 December 2026, read-only). **The screens are there; the registers are empty.** Asked of the live API: costs, suppliers, overheads, bank accounts and lines, hand-ins and advances, payroll, opening cash, hotel payments and invoices, fines, Salik statements, garages and visits, accidents, handovers, cars sold: 0 rows each. 139 of 139 cars have no owner, price, insurance or contract; 323 of 323 people have no category; 51 cars stand with no reason given. The HR list is of 23 September. | **In this order.** (1) Accounts for the staff and sign-in required: until then pay by driver, contracts, leave, pay run, end of service, the salary bank file, drivers' questions and the driver's own page answer `shown: false` (`api/pay_gate.js`), and driver category and tiers refuse a save. Postponed by the operator. (2) FMS and CABMAN. (3) The starting data: opening cash count, car sheet, driver categories and contracts, garages, bank accounts, hotel details. (4) A named person for each daily, weekly and monthly entry. ~~**Not built:** a shift plan, a message to staff, complaints, a count of the office cash box, a parts store.~~ Built since (row 0.56). **Outside by decision** (COMPANY-SYSTEM-PLAN 2.4): dispatch, recruitment, chat, bank transfers, the legal books and VAT return. **Hosting:** one small copy of each service, no outside uptime check, daily database backups kept about a week, no restore tried on record. | operator, then Claude |
| 0.54 | **AUTO – every stage of MASTER-PLAN, built without the operator present** (their word, 2026-12-25). The order, the assumptions and what waits are in MASTER-PLAN section 9; progress is its table 9.4. | **Every stage, 2 to 10 and the side stage, is built, reviewed and joined in PR 105, and every screen was read a second time. DEPLOYED `bb5753b` 2026-12-27 00:34 UTC** (04:34 in Dubai), on the operator's "Let's complete everything and go for update" (2026-12-25). The whole product was swept on production the same morning (AUDIT, "Production sweep after PR 105"). What it found was fixed in PR 106 and **DEPLOYED `28ace52` 2026-12-27 03:41 UTC**, on the operator's "Deploy". What is not done, and why: FIX-STATUS AUTO-AB, AUTO-C, AUTO-D, AUTO-E. **FMS has sent nothing since 26 December, 19:37 in Dubai, and CABMAN nothing since 11 December: somebody must call them. ** Both Bolt portal logins ran out on 27 December at 07:39 in Dubai and were renewed by 08:07; they last seven days, so the next pair is due on 3 January. | Claude |
| 0.53 | **TES, GAR – Tesla data live, and the garage** (FIX-STATUS TES, GAR; PR 104): Tesla health, Off the road, Garage, a car's own Garage tab; schema v149 and v150. DEPLOYED `baff321` 2026-12-25 10:24 UTC. The token job was run by hand at 10:25 and stored a token. | The Tesla key is saved in Settings already (2026-12-25) and nothing is needed on GitHub. The "Tesla token" job brings a new one by itself at 23 past 01, 05, 09, 13, 17 or 21 UTC, or run it by hand; then read `/api/tesla/fleet`. First readings came at 10:38 UTC (79 cars, 51 fresh). `/api/garage/off-road` was timed: 2.4 s cold, 0.6 to 0.8 s after. Swept whole (AUDIT, "Production sweep after PR 104"). Left: look at `range_check` after a week. Decisions open: the paid odometer (about AED 17 a month) and car location. | operator, then Claude |
| 0.52 | **STAGE1 – the frame and Today** (FIX-STATUS STAGE1; PR 103): the new menu with every old address redirected, the header strip, Today, Month target, Fleet activity, Today vs yesterday and one Action list rebuilt, one date style, the dead Classic branches gone, each charging wallet's balance kept by the day (schema v148). **DEPLOYED 2026-12-25 (PR 103, `3474aa5`).** | Confirm on 26 December that `charging_wallet_day` holds a row per wallet for the 25th. The year's money workbook, outside Dubai's working day. | Claude |
| 0.51 | **MASTER – the company system and the UI overhaul in one build order** (docs/MASTER-PLAN.md): ten stages and a side stage; every audited screen rebuilt once. Stage 1 is row 0.52; nothing after it is built. The operator's answers of 2026-12-25 are in its section 3 (three pay plans; tolls: the driver pays cost less refund; extra charging = PowerDrive credit topped up and not yet used; black trips = Unauthorized trips and their money). | Questions 2–10 of its section 7, and approval of the new pages' mockups on the canvas. | operator, then Claude |
| 0.50 | **XLS, PAY1 – large Excel files no longer exhaust the API; a part-recorded payroll no longer reads as the whole month. DEPLOYED 2026-12-25 (PR 102, `b60cdbe`)** (FIX-STATUS XLS). | ~~Ask production for a year's money workbook outside Dubai's working day, watching `started_at`.~~ **Done 2026-12-25 15:50 UTC:** 1 January to 24 December, 3.6 MB in 17.9 s, no restart. | Claude |
| 0.49 | **COMPANY – one app that runs the whole company: PLANNED, nothing built** (docs/COMPANY-SYSTEM-PLAN.md). The operator's salary rules of 2026-12-25 are in its section 5.3: 20/25/30/35% of the whole month's base, base = net earnings + recovered black trips − tips − charging − extra charging, charging at AED 1.26/kWh (PowerDrive's real price with VAT, measured). **They replace the older rule that salary is recorded, never calculated.** The operator, same day: "the exposures and security fixes will be done later", so what holds per-person pay or ID papers waits for sign-in; C1 on monthly totals, C5 and C6 do not. | The operator approves the plan and answers P1–P13 (P2, P4, P6, P8 first) and decisions 2–11. | operator, then Claude |
| 0.48 | **CLS — the Classic screen removed, step 1: Arkiv for everyone, no switch, `?skin=` not read, the Classic-only suites deleted. DEPLOYED 2026-12-25 (PR 101, `f039b83`)** (FIX-STATUS CLS). Step 2 (the dead Classic branches in 79 modules) is docs/REVAMP-PLAN.md RC. | RC step 2: take the dead branches out. | Claude |
| 0.47 | **REV1 — Net Revenue computed once, Finance › Income Statement, one money vocabulary (api/public/terms.js); the revamp plan written (docs/REVAMP-PLAN.md, R1–R9, decisions RD1–RD6). DEPLOYED 2026-12-25 (PR 101, `f039b83`)** (FIX-STATUS REV1). Per-driver and per-car "Net earnings", the day page and the phone are R2/RD6; the header strip is R4. | The operator's answers to RD2–RD6 (RD1 decided: charging includes VAT). | operator, then Claude |
| 0.46 | ~~**TIPS — tips and tolls, each its own line, on every platform that files them (Uber statements, Bolt orders, Yango ledger; hotel absent with the reason), in the statement API, the Earnings tab, the Money tab and Where the money is. DEPLOYED 2026-12-24 15:50 UTC (5cd6add) AND VERIFIED ON PRODUCTION** (FIX-STATUS TIPS). The Earnings tab's work-row tile is now Tip rate.~~ | Deploy on the operator's approval; then on production a Bolt Egari driver's Tips and Tolls read off the orders and an Ecosine Bolt driver's say why not. | operator, then Claude |
| 0.45 | ~~**WTM2 and WTM3 — Where the money is, Phases 2 and 3: recording (hand-ins from the money pages and the phone, cash advances in the statement, hotel payments, the SMS receipt OFF) and the daily check (flags, a Today line, the morning email's link). DEPLOYED 2026-12-24 15:12 UTC (d4e176b) AND VERIFIED ON PRODUCTION** (FIX-STATUS WTM2, WTM3, and its review section: 15 findings, all acted on). Phase 1b (the Earnings tab's At a glance, FIX-STATUS WTM1b) merged into the same branch. New schema file `schema_v147.sql`. The Money tab's Over panel is retired. Decisions taken at their defaults: D3 photo required, D4 supervisors + signed-in, D5 receipt OFF, D7 per booking by dates.~~ | Deploy approved by the operator 2026-12-24 ("merge and deploy tonight once it's green"), outside Dubai hours. The DigitalOcean token saved on the cloud environment answered 401 on 2026-12-24 until the operator replaced it through the environment's credential form (15:00 UTC; GET /v2/account 200). The proxy overwrites any Authorization header sent to api.digitalocean.com with the saved secret, so a token held in the session cannot be tested or used while a bad one is saved: run `bin/deploy.mjs` with `DIGITALOCEAN_TOKEN=proxy-injected`. Open from WTM1b: Where the money went's "work earned" can differ from the Earned hero without saying why. Then: Phase 0 (a start-day cash count on Starting balances) and the desk recording hand-ins; turning the receipt on is the admin page's `sms_receipt` switch. Known red on the BASE, not this change's: `phone_classic` (6 screens, date-dependent), `arkiv_fils` #deposits, and `truncation` at some hours (`/api/trips/hourly` 14 rows). | operator, then Claude |
| 0.44 | ~~**WTM1 — Where the money is, Phase 1: the fleet page (Money › Where the money is) and the driver Money tab's statement. DEPLOYED 2026-12-24 15:12 UTC (d4e176b) AND VERIFIED ON PRODUCTION** (FIX-STATUS WTM1; docs/WHERE-THE-MONEY-PLAN.md). Two read-only routes, `/api/money/where` and `/api/driver/money-statement`, one identity: riders paid − fees + tips = earned = bank + office + drivers + owed by platforms + owed by hotels + Unexplained (itemised). The Earnings tab's At a glance (D6) is Phase 1b, not in it. The Money tab's Over panel is KEPT (it carries the operator's cash-taken composition with cash advances).~~ | Deploy needs the operator's approval; then verify #where and a driver's Money tab on production, desktop and phone. Phase 0 (a start-day cash count on Starting balances) is the operator's, and until hand-ins are recorded With the office stays absent and With drivers AT MOST. | operator, then Claude |
| 0.43 | **DRVQ — the dashboard's slowdown of 2026-12-18: the driver page's person-key lookup read the whole of trip. DEPLOYED `39c3d50` 2026-12-18 10:19 UTC; the lookup is verified (33.6 s → 1.55 s, three indexes in the plan), and the database was then RESIZED to `db-s-4vcpu-8gb`, 140 GiB (11:05 UTC, the operator's choice), after which the pages answer in 1–6 s (COVERAGE "The database was too small").** `/api/driver/unauthorized` (every driver page's Overview and Trips tabs) ran `personKeysForDriver` three times per request. Each was one OR across the account id and two computed names that no index can serve, so each read the whole `trip_econ_day_idx` (764,238 trips): 33.6 s for one driver on production. Four driver pages open at once were twelve of them, holding the API's 8 connections, and every page waited. Now: one branch per way in on its own index (`sql/schema_v146.sql` adds `trip_name_fold_idx` on the plain fold), and the keys resolved once per request. Same keys proven against the old SQL locally, and on production over all 764,267 trips (117 drivers, 684 driver–key pairs, 0 differences; FIX-STATUS DRVQ). **After deploy, verify:** `trip_name_fold_idx` exists and v146 is in `schema_applied` (the build briefly holds trip's writes); EXPLAIN of the lookup shows the three indexes; `/api/driver/unauthorized` for a busy driver answers in about a second; the API run log's `slow query` lines for `WITH me AS` stop. **Still slow after it, measured on a quiet database at 10:36 UTC:** `/api/driver/unauthorized` 14.5 s (30 days) and 33.4 s (last month), now spent in the attribution ladder (~20 s); `/api/kpis` 18.4 s; `/api/vehicles/directory` 17.4 s. The 10:19 boot roll-up had five steps time out at 120 s under afternoon load (FIX-STATUS "DRVQ on production"). The database is `db-s-2vcpu-4gb`. | The operator, 2026-12-18: "the fleet mirror became extremely slow", then "Fix driver query". | Done: (b) chosen and done, 11:05 UTC. Still open if pages slow again: (a) load Unexplained trips only when its tab opens; (c) speed up the attribution ladder (~20 s of it on the old database). |
| 0.42 | **UNS, TIERNET and EBD-OPEN — the operator's decisions (1) and (2) of 0.41, DEPLOYED `449e7bf` 2026-12-18 04:02 UTC AND VERIFIED** (PR chordsnstrings/complete-dashboard#94; FIX-STATUS "On production — UNS, TIERNET, EBD-OPEN and LAZY10" has every figure). The one check left is the tier pass below. **UNS:** every Uber day with no filed statement (every day before 9 Feb 2026, and the running week's REST tail) is valued at each fare less Uber's own fee from its payments report, not at the gross fare; `schema_v144` adds `uber_fees`/`uber_fee_bookings` to `rollup_day`/`rollup_month`. **TIERNET:** the tier base is money in after Bolt's and Yango's commission (Bolt's own net per order, Yango's ledger fee, else the month's measured share; `commission_unmeasured` where none); `schema_v145` adds `money_gross`, `bolt_off`, `yango_off`, `commission_basis`. **EBD-OPEN:** the driver page's "Where the money went" takes those Uber days into its total, so it agrees with the Net earnings tile (person 80 read AED 17.70 under 561.50 on production). Plus the Economics captions say "in fares (Uber's less Uber's own fee)". And LAZY10: the desktop first screen was over its 1.3 MB cap (already on `254faa2`, by 122 bytes; CI never runs that browser test), so the driver money tiles moved from `ui.js` to `moneytiles.js`. FIX-STATUS UNS / TIERNET / EBD-OPEN carry every figure. **After deploy and the boot FULL roll-up (`rollup_state`; the fee columns fill there), verify:** `driver_day` October 2025 1,352,684.98 and January 2026 1,337,294.90 (were 1,779,252.38 and 1,742,126.30), November 2026 unchanged 1,253,254.24; `/api/revenue` October 2025 Uber 1,279,080.38, accounted 1,349,912.93, the basis named "fares less Uber's fee"; `/api/trend/monthly` the same; person 80's breakdown for the running week equal to its tile; the Tiers tab for November says it was worked out before commission until the next tier pass (00:20 / 12:20 Dubai), then base 1,242,730.50 with Bolt 30.3% and Yango 22.1% named. Add no tier threshold set until that pass has run. **Left for the operator, recorded in FIX-STATUS:** Yango's `partner_fees` group counts as commission (no row since 20 Apr 2026; matters only if months before Nov 2026 are ever tiered); Ecosine's Bolt is taken off at Egari's measured share (30.34% vs 30.94% implied by Ecosine's own balance, AED 112 in November). | The operator, 2026-12-18. | Done — the 12:20 Dubai tier pass (08:20:00 UTC, 2026-12-18) re-worked November after commission: 323 of 323 rows carry `commission_basis` (Bolt 30.34% on 144 priced bookings, Yango 22.09% on 106), base 1,242,730.53 against gross 1,253,254.24 (Bolt −8,895.30, Yango −1,628.41; the replay's 1,242,730.50 differs by per-row rounding). All 323 are `not_set` (no category, no threshold set). Thresholds may be added now. |
| 0.41 | **The operator's three decisions on the calculation audit's open questions (2026-12-18).** (1) **Uber days with no statement at all** (Apr 2025 – Feb 2026, valued at the trips' gross fares, about 25% above net): "Calculate real figures based on uber commission. We know that." Every Uber trip since April 2025 carries Uber's own per-trip fee from its payments report (raw.uber_payments.service_fee; n_fee = n every month), so these days are to be valued at fare + Uber's fee — exact, not an assumed rate (FIX-STATUS UNS — built, see 0.42). (2) **Tiers:** Bolt and Yango count AFTER their commission in the tier base — "yes it should" (FIX-STATUS TIERNET — built, see 0.42). (3) **PINNED — long hourly hotel hires.** Some hourly hires run well past the hours booked (CAL-T2 measured one at 14.6 h on a 2-hour hire; CAL-T2 cleared the drop-off only on NON-hourly bookings and left hourly hires alone). The operator: "At the same amount but keep this in pinned so that we can come back to it again." So an hourly hire keeps its booked amount and its recorded end; nothing is built. Come back to it with the operator: how to treat the hours past the booking (on-job time, custody, whether the hotel is billed for them). | The operator, 2026-12-18. | (1), (2): built — row 0.42. (3): PINNED — the operator, when they return to it. |
| 0.40 | **Calculation audit — the cash work AND the other 33 findings, in four areas, DEPLOYED `254faa2` 2026-12-18 01:32 UTC AND VERIFIED ON PRODUCTION** (merged on branch 2026-12-17; PR chordsnstrings/complete-dashboard#93 squash-merged). Every check below and in "0.40 — what to check" was run on production after the boot pass, the charging re-attribution after the 02:17 UTC PowerDrive read, and the 18 Dec daily report — FIX-STATUS "On production — CASH, the four CAL areas and the follow-up" has each figure. Draft PR chordsnstrings/complete-dashboard#93 (base `claude/ecosine-egari-tracking-apis-rf9ong`). On the branch: CASH1..13 (FIX-STATUS CASH, `fd9e4d8`), then the four areas — A roll-ups (`2dc58c2`), C revenue and economics (`901f375`), B a driver's money and hours (`7751117`), E operations, vehicles and charging (`cb1349b`) — each built in its own worktree with a revert-proven test per finding and an independent adversarial review that fixed what it found (FIX-STATUS "CAL – the calculation audit's other findings, in four areas"); integrated at `afa9467` (replay order, one cross-area test), CI follow-up `04b9a43`. New migrations `schema_v137`–`v140` and `v142`, none run on production (`v141`, `v143` reserved). **Then, on the same branch:** CAL-M1b (every reader that queried `driver_statement_day` directly took the running week's REST tail as Uber's statement; fixed per reader — fleet money takes the `/api/kpis` fill, person money the trips' own, the rest leaves the tail out and names the week ABSENT), CAL-M1c (Monday until Uber files the week just closed, that week is filled too and the new week's commission is not measured over the tail) and SIB1..SIB8 (the siblings the reviewers found: complimentary rides on the driver page, the short-week "Why", the #optimise footer, the custody sweep with `schema_v143`, supply occurrences per weekday-hour, Yango paid days, the revenue span's gaps, the Money-in floor) — FIX-STATUS "CAL-M1b, CAL-M1c and SIB1..SIB8 — the follow-up". Migrations on the branch: `schema_v137`–`v140`, `v142`, `v143` (`v141` unused). Full suite at `afa9467`: 476 files, the 7 failing all on the sandbox-only list; the frozen classic set equals the cash base's after re-recording the two routes these fixes moved. **After deploy and the boot full pass, verify:** the schema ledger holds v137–v143; Bolt cash basis `bolt_order`/`bolt_price`; Settlement and Finance say "at most"; `/api/revenue` accounted = `/api/kpis` on a running-week window with the derived part named; person 80's 14–17 Dec Net earnings ≈ 561.50 (not 100.80); November figures unchanged where FIX-STATUS says so. Identity — CAL-M9, the identity fields, the Emirates ID exposure, the access mode — stays exactly as it is, by the operator's instruction. **This deploy changes `driver_day.money`** (CAL-M1, CAL-M5), the tier base: add no tier threshold set until its boot full pass has finished (BQP5). | The operator, 2026-12-17. | Done — deployed and verified 2026-12-18. The one defect production showed (the driver page's breakdown left the running week's Uber out) is EBD-OPEN, row 0.42. |
| 0.39 | **Calculation audit — 40 confirmed defects; the six CASH ones FIXED, NOT DEPLOYED (FIX-STATUS CASH); identity left as is by the operator; the other 33 not taken up (2026-12-17).** *Superseded later the same day: the other 33 were taken up and sit on the same branch, not deployed — 0.40.* docs/AUDIT.md "Calculation audit — 2026-12-17": 92 figures recomputed from raw production data, 91 matched; 42 discrepancies, 40 confirmed by an adversarial verifier (CAL-M/R/C/T/K). **First, a decision outside the numbers:** production's access mode is `open`, so anyone with the URL reads drivers' Emirates IDs, licence numbers, phones and earnings (COVERAGE trap; CAL-M9). The largest money defects: the cash desk's "To hand in" ignores card payments (CAL-C2, Nov +44,445.74); the running week's Uber net is 60–85% low (CAL-M1); stale driver_day rows count AED 10,863.69 twice (CAL-M5); vehicle_driver_day still holds 54,928.50 of Bolt quotes (CAL-R6, a BQP leftover); leaderboards and unit economics fold people by name (CAL-R2/K3, 67 of 125 people split). | The operator, 2026-12-17. | The operator: the access mode, and which batches of the fix plan to run. |
| 0.38 | **Driver earnings — breakdown LIVE (6d7ea0e); Bolt quote fix LIVE (46ecd3a) (2026-12-17).** The operator: "build the breakdown and fix the labels. also check the bank payout and check with bolt how the commission is kept." Findings recorded in COVERAGE ("THE DRIVER EARNINGS TILES DO NOT ADD UP…"): Net earnings mixes Uber after commission with Bolt before it; Bank collection is Uber's four full payout weeks only; Uber reconciles week by week; Bolt keeps ~25% per order (`bolt_fi_order`) and pays the FLEET weekly; **Bolt bookings that never ran are counted as fares** (fleet November: AED 13,213 on 241 bookings). **Live (FIX-STATUS EBD, PR #91, 6d7ea0e, verified on p80):** `GET /api/driver/money-breakdown` and the "Where the money went" panel on the Earnings tab, tile sub-lines that say what each covers. **Live and verified (FIX-STATUS BQP, PR #92, 46ecd3a):** the operator said "fix the Bolt quoted-price rule everywhere" — `portalRow` keeps a Bolt price only once a fare was finalised, `sql/schema_v135.sql` clears the 778 stored quotes (AED 44,966). Every Bolt figure drops by them from September on. | The operator, 2026-12-17. | Done and verified 2026-12-17: 0 quotes left, 263 fees kept, November Bolt fares 42,401.70 → 29,315.70, p80 9,957.25 → 9,334.25; the boot full pass ran at 14:52 UTC, so threshold sets may be added. For any LATER money-changing migration the same rule holds: no threshold set until the full pass after it has finished (BQP5). |
| 0.37 | **Driver category and tiers — phases 1 and 2 LIVE since f1eac4b** (PR #90, deployed 2026-12-17 12:43 UTC; `/api/health` commit f1eac4b; verified on production with screenshots) (FIX-STATUS DCT and TIER). Waiting on the operator: HR and Operations accounts (Access page) before they can set categories; the first threshold set (Tiers tab) before anyone has a tier; HR to date categories from each driver's real start for last month's tier. Phase 2: migration `schema_v134`, cap `tiers.configure` (OWN, ACC), a Tiers tab, Tier columns and badges; no tier for anyone until a threshold set is added. Phase 1: (FIX-STATUS DCT; `docs/DRIVER-CATEGORY-PLAN.md` "Phase 1 as built"). Migration `schema_v133` (`driver_category_change`), cap `drivers.categorise` (HRO, OPS, OWN), `#driver-category` page, badge on the driver page and phone, Category column and filter on Drivers, the 90-day move at 00:20 and 12:20 Dubai. Setting needs sign-in: HR and Operations need accounts first. Tiers (phase 2) not started. Originally: **Driver category and tier — PLANNED** (`docs/DRIVER-CATEGORY-PLAN.md`). Categories are set by HR or Operations on a new page: Company (New, Commissioned, Fixed Salary), Investor, or Cancelled (two dates and a reason). Every change is kept, with its date. The page shows five flags. A New Driver moves to Commissioned after 90 days. Tier A/B/C comes from last month's net revenue against several admin-set threshold sets: provisional from the 1st, final on the 5th. | The operator, 2026-12-17: "go with your suggestions and write the build plan". | Phase 1 (categories) then phase 2 (tiers), each tested, reviewed, deployed and verified. |
| 0.36 | **UAE PASS sign-in — PARKED, nothing built** (`docs/UAEPASS-PLAN.md`). Audited 2026-12-17: sign-in is optional on production (one account, no sign-ins in 30 days), and two-step is already "admins only". UAE PASS is OAuth 2.0 plus userinfo, so it needs its own small adapter beside `oidc.js`; link on `uuid`, refuse SOP1. Onboarding with UAE PASS (trade licence, use case, agreement, assessment videos) is the long pole. | The operator, 2026-12-17: "UAE pass let's pin it till we get to it." | The operator's six decisions in the plan; then build against the UAE PASS sandbox while onboarding runs. |
| 0.35 | **PUB — the public driver API: LIVE since a92903b (PR #88), deployed 2026-12-16 08:42 UTC, verified on production** (FIX-STATUS PUB; README "Public driver API"). PUB6, days counted as days, LIVE since b59ba77 (PR #89, 08:52 UTC), verified: no impossible day count, 4 real one-day gaps left. `GET /api/public/v1/drivers[/:id[/photo]]`: name, photograph, money (last month, all time, today) and rank (fleet and overall). The board's SQL was proven read-only on production: 113 people, 3.6 s. No migration. The independent review's findings are fixed; the hide switch was dropped at the operator's word. | The operator, 2026-12-16: "create an api so that … another site can pull data on drivers … The api will be public." | Merge, deploy, then verify on production with `&_=$RANDOM`. The other site's developers get the README section. |
| 0.34 | **CCD — every car's charging, day by day: LIVE since ecb1af4 (PR #83), deployed 2026-12-14 07:01 UTC, verified on production** (FIX-STATUS CCD; COVERAGE YoCharge "Per car, per day" and the 0% battery trap). A new route, `GET /api/charging/car-days`, feeds:
- a car-by-day grid and ledger on #charging;
- a day list on the vehicle page.

A plug-in battery of 0 is read as not reported. | The operator, 2026-12-14: "let's start tracking charging sessions per car per day from now on". | Done (FIX-STATUS CCD has the figures). **2026-12-14:** 61 of the 104 customers waiting were confirmed at the operator's instruction (CCD11). **Operator:** 43 customers (51 suggestions) remain in "Wallets to confirm" for a person; each one's reason for being left is in the operator's copy. **CCD9–12 (phone screen, car section, shortcuts, the off-car reasons): LIVE since d0f1648, seen on production.** The confirmed customers' 26,938 charges were put on cars the same morning, raising charges on cars over 30 days from 78% to 94% (FIX-STATUS CCD). |
| 0.33 | **Full audit, 2026-11-25 (audit only; docs/AUDIT.md "Full audit pass — 2026-11-25").** Production at `7f1c220` is healthy and its collectors are fresh. The real findings:
- the API restarts under sustained heavy reading (twice during the pass, about a minute of 504s each);
- slow queries (`/api/coverage` up to 94 s, `/api/ledger/exposure` 84 s);
- two insights time out on every run;
- a nightly false CABMAN "clock skew" error;
- 7 dependency vulnerabilities (1 critical);
- two expired real Bolt tokens committed as test fixtures;
- the directory and the leaderboard count people differently (links not yet promoted). | **The first three are LIVE since ede09f7 (PR #72, 2026-11-25 13:06 UTC), with the API on `--max-old-space-size=320`** (FIX-STATUS AUD-1 to AUD-5, migration v131). Verified on production: `/api/coverage` 57 s → 2.4 s and `/api/ledger/exposure` 28 s → 2.9 s, both from their roll-ups after the boot pass; both insights computed with no timeout. An independent review found 6 problems, all fixed before deploy; the worst, unredacted answers to restricted roles, never reached production. `cap-audit` was not run, so as not to restart the API a third time. | The memory fix is not yet proven under sustained load: replay the audit's load at a quiet hour, together with `cap-audit`, and watch API memory and restarts. The `driver_day` 120 s timeout (08:42, 10:20, 13:12 UTC on 25 Nov) is fixed: FIX-STATUS DDT1–4 LIVE since ccaee19. DDT5/6 LIVE since 4b1b61f. On production the boot's full pass was ok in 101.6 s (cancelled at 120 s before; it now has 600 s), and 14-day passes take 12.7–12.9 s (24.7 s on the old code, 120 s under load). At production scale: full pass 47.6 s → 18.5 s, 14-day pass 11.5 s → 2.3 s, identical output. `money_event` (188 s of a 14-day pass, and `trip_price` cancelled at 120 s five times) is fixed and LIVE since 2ede63e (FIX-STATUS MEV): a narrow pass rewrites only its window, 21.7 s on production instead of 188 s. The whole roll-up pass takes 92–193 s (145–780 s before). The dependency advisories are fixed and live (FIX-STATUS DEP: `npm audit` 0, csv-parse 7 reading Uber's reports and the card sheet on production). ~~Check that the first nightly full `money_event` rebuild on this code (02:40 Dubai, 27 Nov) is ok in `/api/rollups`.~~ **Verified 27 Nov:** the nightly full rebuild finished at 22:45 UTC in 308 s (1,010,272 rows), and the 21:47 one in 390 s, both within 600 s. `/api/rollups` shows `money_event` and `driver_day` ok, with 0 collector ERRORs overnight. The CABMAN clock-skew ERROR is fixed and LIVE since 8892b91 (FIX-STATUS CSK: it judges only fixes new since the last poll). ~~Check the night of 26–27 Nov in the collector log: zero `telemetry clock skew` between 21:50 and 05:05 UTC, where the audit night had 109.~~ **Verified 27 Nov:** 0 `clock skew` lines in the collector log from 21:40 to 05:28 UTC; the audit night had 109. Still open from the audit: the Bolt token fixtures and the directory/leaderboard count. New (FIX-STATUS NIR): card amounts from Network International's emailed reports, the driver from the sheet. Written and tested on the real 25 Nov reports (48 of 48 matched, no driver's total changed). Three independent review passes found 14, 6, then 7 problems, all fixed before deploy (FIX-STATUS NIR4–NIR6). The message must be addressed to this mailbox, with every header the reader uses signed by the filter. One oversized or failing email cannot stop the rest: the bank's amounts are used only on a fleet-day the sheet already has, a row stays on the sheet's day, no driver is guessed (a terminal-day the sheet cannot split stays as the sheet has it), and a message is read only from accounts@arks.ae (the operator: "only … THAT specific address"; a constant, and the mailbox is searched FROM it only) when the receiving filter's ARC seal verifies against its DNS key and seals a DMARC pass. Real data: 0 driver-day totals change. The check proves arks.ae sent it, not the bank; the operator ruled "arks.ae is fine" (2026-11-26), so that is settled. **DEPLOYED DORMANT since eb96a60 (PR #80, 2026-11-26 11:14 UTC; schema_v132 migrated in 93 ms).** A read-only test ran inside the production collector container (nothing written):
- the server's own DNS returns both filter ARC keys (`arckey`, instances 1hd5 and psml); this sandbox's DNS cannot;
- the mailbox holds 3 messages, and 2 match `FROM accounts@arks.ae` with the subject;
- both pass `checkOrigin` in full;
- both parse as usable: Ecosine 35 payments, AED 2,130.65; Egari 13, AED 969.32.

The card sheet read on the new code at 11:18 and 11:33 UTC: ok, 8,155 rows, the same as before, with no bank rows while dormant. **SWITCHED ON 2026-11-26 11:40 UTC with the operator's go-ahead:** NI_MAIL_HOST, NI_MAIL_USER and the secret NI_MAIL_PASS were set on the collector in DigitalOcean (`deploy/app-spec.redacted.yaml` updated; `app-spec --check` in step).

First read at 11:43: both reports read and used, 48 bank rows (all `sheet_same_payment`), 0 sheet-only, 0 held. Checked read-only in the production database:
- `ni_report` holds 2 usable reports; `ni_mail_message` holds 2 `ok` rows, 1 attempt each;
- 25 Nov is 48 bank rows, AED 3,099.97 (45 with a driver; 3 carry the sheet's own no-ID labels);
- the whole table is 8,155 rows and AED 551,754.92, unchanged to the fil;
- the 24 Nov late payment is filed on the 25th, with `bank_day` 24th.

Next check: the 27 Nov report (for 26 Nov), about 09:20 Dubai, is read once the team has typed the 26th into the sheet. |
| 0.32 | **MOV-1 / MOV-2 — driver movement: LIVE since 70da21c (PR #67), deployed 2026-11-24 12:36 UTC; the follow-ups MOV-2b live since 784e044 (PR #68)** (FIX-STATUS MOV-1, MOV-2, MOV-2b). Waiting spots in minutes inside the driver's own hours; the parked-tracker rule on the day page; FMS speed 0 and live fields kept; the per-driver-day movement rollup (`sql/schema_v129.sql`, `src/movement_rollup.js`, hourly at :47); the range view on Territory (`GET /api/driver/movement`). The four movement probes ran on production the same day (COVERAGE "Driver movement surfaces"). | The rollup backfills seventy-two days a night (twelve a pass, 00:47–05:47 Dubai) back to 2026-08-21, so a range before the cursor reads "not built yet" for about two nights. | Watch the first night's backfill (`backfilled_to`, `retry`). The completion record works on production: `day:2026-11-24` was written 13:48 UTC, and a pass takes ~90 s. MOV-3, the granular Territory view (routes, stops, parking spots), is LIVE since 0a449d4 (PR #70) and verified. v130 cleared the backfill cursor, so tonight's pass walks back from yesterday and rebuilds every day with its log; check `driver_move_segment` covers 21 Aug onward after about two nights. Next sources, by value: Yango `orders/track` (real pickup/drop-off and route per Yango order, kept at least 60 days) and Bolt `getFleetStateLogs` (Egari online spells with position, at least 90 days back). FMS GetVehicleActivity serves today only — skip. |
| 0.31 | **CARD-1 — card-machine payments (Network International): LIVE since 4cb9a1b (PR #53); CARD-1b (read by the sheet's link — no Google account needed) follows** (FIX-STATUS CARD-1, CARD-1b; COVERAGE "Network International card-machine payments"). The link is the secret `NETWORK_SHEET_LINK` on the collector in DigitalOcean. A service-account key (Settings → Card machines) is the fallback if the owner ever restricts the link. **CARD-1b is live and verified** (0b31015): the first read at 12:49 UTC took 8,034 payments, AED 542,744.80, and placed 6,067 of them on 96 drivers. **CARD-2** (each driver-day against its cash trips, and the card reads taken off the response cache) is live (902fe71). **CARD-2b** (the hotel's pos-driver card-machine fares counted, 90 days on the page) is live (9ad0089). Over the last 90 days, 86.9% of driver-days are explained by the fares collected, 8.5% are over (AED 7,908) and 4.6% have no fare (AED 5,690). The full-year read takes 19 s; if it is ever needed on a page, materialise per-person-day fares in the collector. **Before CARD-3:** pos-driver fares were never counted as cash held, so the cash position must take off only card payments that settle cash trips (COVERAGE). **CARD-3, re-scoped on 2026-11-24:** production holds no cash opening and no hand-in, so the operator chose "net card off cash fares": cash in notes = cash fares − the part card paid. It is **live as a preview since 7636e5f** (PR #59, verified on production 2026-11-24): `/api/card/notes`, a Deposits panel, and an "In notes" column on the driver page. Over the whole span: cash fares AED 1.315M, of which AED 246k was settled by card, leaving AED 1.069M in notes, across 96 drivers. Per month, see COVERAGE (January to July carry card with no fare to set against it; from August the fares explain 85–91%). The fares are summed into `card_fare_day` after each read. An independent review before merge found 7 distinct defects, all fixed (FIX-STATUS CARD-3). **Approved from August on 2026-11-24 (CARD-3b):** the ceiling, the two driver cash-taken tiles and the ceiling's weekly line take off what card settled of cash fares from 2026-08-01. **CARD-4:** the cash text asks for the day's cash less card, names the day, goes only over AED 99, and waits for the card sheet to have the day. It runs from 05:00 to a last try at 20:00 (it was 05:00–09:00), and the cash email waits until 20:15. Both were reviewed, with 14 distinct defects fixed (FIX-STATUS). **LBL-1 and CARD-3c (2026-11-24):**
- **Renames.** Gross Revenue, Bank Collection, Net Earnings and Cash Trips (including POS) replace the old names, and each figure has one name everywhere.
- **POS figures.** The driver page gains a POS payments tile and a Cash in hand tile, and Bank Collection adds the POS payments.

**All four are live since 41045b1 (PR #61) and verified on production on 2026-11-24.** The first cash text under CARD-4 is for 24 Nov, sent once the sheet has that day. Queued, with the operator's decisions recorded (2026-11-23): **CARD-2**, a cross-check of each driver-day's card total against their cash trips; **CARD-3**, cash still held = cash on cash trips − card payments (a chargeback lowers the card total, because the fare comes back) − handed in, only after a before-and-after per driver has been shown; **CARD-4**, the cash text sent for T−1 with the date named, only to drivers with over AED 99 left in cash. | The operator chose the sheet as the source and the order of phases on 2026-11-23. | The key and the share above; then deploy and check `/api/card/summary`. |
| 0.30 | **AG-17 — whoever may see a PowerDrive wallet sees its driver's phone numbers: LIVE since 8f21970 (PR #50), verified; AG-18 (a filtered wallet table keeps its source, so a reload keeps the numbers) LIVE since d9c415a (PR #51), verified** (FIX-STATUS AG-17, AG-18; ULM-DESIGN "As built, 2026-11-23"). The two wallet routes carry `phones`, and a manifest `lift` shows them at the reader's level of driver cash: the Cash desk in full, the Auditor in full, nowhere else. | The operator asked for it on 2026-11-23. | Deploy, then ask the chat for the negative balances with phones; check `/api/charging/wallets` carries `rows[].phones`. |
| 0.29 | **AG-15 — the chat reads drivers' phone numbers: LIVE since d205c64 (PR #48), verified on production; AG-16 (a `{{rN.values.key}}` placeholder no longer throws a correct answer away) LIVE since b7d7506 (PR #49), verified** (FIX-STATUS AG-15, AG-16). `driver_contacts` for one driver or everyone, and a phone on every charging-wallet answer; withheld or masked per role exactly as the Compliance page shows them. | The operator asked for it on 2026-11-23. | Deploy, then ask the chat for a driver's number and for the phones of the drivers with a negative charging balance. |
| 0.28 | **AG-13/AG-14 — the chat reads PowerDrive charging wallets: LIVE since b270908 (PRs #46, #47), verified on production** — one driver's balance written in full, and the fleet's (182 wallets, AED 18,598.35, 39 negative) (FIX-STATUS AG-13; COVERAGE, the assistant's tool table). `charging_wallets`: one driver's wallet balance, hold, fleet-wallet limit, last 30 days and latest sessions, or every linked wallet with totals — as of PowerDrive's last read, refused to roles without driver cash. | The operator asked for it on 2026-11-23. | Deploy, then ask the chat on production for a driver's charging balance and for the fleet's. |
| 0.27 | **OVN — where each car spent the night: LIVE since da76a28 (PR #43) with follow-ups 2ff48ee (PR #44): 109 cars on the night of 15 Nov after setting aside 106 plates CABMAN stopped listing; names read in English (booking areas first, Arabic folded)** (FIX-STATUS OVN; COVERAGE "Where each car spent the night" and three traps). The night of D is 00:00–05:00 Dubai on D+1; the place is the WHR stay with most minutes in that window, tracker only (`api/overnight.js`). `GET /api/overnight?night=` (fleet-wide, every plate with a positioned fix in the week; last night by default, `running` while its window is open) or `?plates=&from=&to=` (≤ 10 cars, ≤ 31 nights). Drawn on the fleet page (#vehicles, "Where cars spent the night": by area, counts, a sortable table), under each day of a driver's Activity (the car driven last, the night after) and on the driver's day (the night before and the night after). Measured on production fixes for the night of 15 Nov (33 cars with fixes of 40 sampled): 21 parked seen, 2 inferred, 6 unknown, 4 moving. No migration. **Independently reviewed on `fix/overnight-review` (from the merge `2d45007`): five fixes, FIX-STATUS OVN9–OVN14** — cached only once the READ ends at 12:00, not the window's 05:00; plates mode sorted once (a month of ten cars 4.6 s → 0.19 s of event-loop time); a stay's end is "still there at …" unless a watched drive follows; "(inferred)" first on the ellipsis-cut Activity line; a one-fleet reason true of the driver pages too. | The operator asked for it on 2026-11-16. | Merge `fix/overnight-review` (it contains `fix/overnight`; the classic fixture is re-recorded for `vehicles`, `driver/drv-0/activity` and `driver/drv-0/day?on=…`, each diff exactly the new panel or line, then exactly the review's wording) and deploy; then a production rendering pass of the three placements and the first cold `/api/overnight` timing (the read is ~11,000 fixes fleet-wide, the 7-day population step ~200,000+ rows — estimated, not timed; uncached until 12:00 each morning since OVN9). |
| 0.25 | **PLC — every pickup and drop-off placed: LIVE since a565ac8 (PR #42, 2026-11-16 16:53Z)** — first pass 17:00Z: 46,000 bookings in 91.7 s (fresh 31,350, swept 14,650); pickups 98.8% placed (80.7 address, 7.4 text, 0.9 coordinates, 0.1 plus code, 9.6 tracker), drop-offs 97.4% (1.7% cancelled — outside the completed-only drop-off table); the busiest driver of 1–16 Nov reads 309 of 310 pickups and 283 of 284 drop-offs placed, the leftover named by its reason; booking_cell not yet built on that pass (rebuilt on the next); the history (~425,000) backfills at ~46,000 a pass, every 30 min (FIX-STATUS PLC; COVERAGE "Every pickup and drop-off placed" and three traps). The driver Territory tab's "(unparsed)" row is gone: each booking endpoint walks a ladder — the dash-form address, a known area name in Uber's one-line or Bolt's and Yango's comma text, a plus code, the booking's coordinates, the car's tracker within 5 min — into `trip_place` (migration v126; `src/trip_places.js` after the gazetteer every pass); what is left is a row per true reason. Positions are named by `booking_cell`, a gazetteer in the bookings' own words learned from drop-off votes (place_cell's FMS names matched the address on only 29.8%). Expected unplaced: Uber 0.8–1.1% (from 18.1%), Bolt 7–8.5% (from 88%), Yango 0 (from 100%). Not yet wired: #corridors, #day, #slot, supply areas, performers (PLC6). Independent review (same branch): the name matcher no longer names roads, "District", buildings, fragments or the hotel brand "Jumeirah" (PLC7 — 70 wrong names off the sample); a scheduled booking's pickup is not placed by the tracker at its request time (PLC8); the retry step reads the pass start off the database's clock (PLC9). Drop-offs the same way, over completed trips: "Busiest drop-off areas" beside the distance mix (PLC10). | The operator asked for it on 2026-11-16. | Merge and deploy; then read the first `trip_places pass` log lines (batches, ms) — the history backfills over several passes. |
| 0.20 | **UCB — Uber's per-driver cash block: NOT GRANTED to either fleet's client** (PR #35 → `01a8b65`, deployed 2026-11-16 10:57Z; FIX-STATUS UCB; COVERAGE "Uber's per-driver cash block"). Uber documents `cash-block-action` / `query-cash-block-actions` (Authorization Code grant, "still under development"). The boot probe asked both fleets' clients for both scopes: `invalid_scope` all four times; no token issued; every other Uber surface answered. The probe repeats nightly (`/api/probe/results`, `cash-block-scope:<fleet>`). | The operator asked whether cash trips can be switched per driver. Today they cannot be, from the dashboard: asked again 2026-12-29, the same `invalid_scope`. A person does it in Uber, from the list of row 0.63. | **Operator**: ask Uber to enable `vehicle_suppliers.cash_block.read`/`.write` and the Authorization Code grant for both apps, and to confirm what ENABLE/DISABLE mean (its page contradicts itself); or read the app's "Scopes Authorized" in the Uber developer dashboard. |
| 0.26 | **WHR — where the car was, every minute of a day: LIVE since a565ac8 (PR #42)** — verified on production 2026-11-16: L18379 (FMS) on 15 Nov 45.6% positioned / 44.4% inferred / 9.9% unknown, L12615 (CABMAN) 65.3 / 18.2 / 16.5; tab drawn at 1280 and 390, no page error. Stays are named by place_cell (FMS's geocoder), so some read as a building or road ('397 D90', 'S-02, Mayfair Residence Tower…') — naming them by booking_cell first is the follow-up (FIX-STATUS WHR; COVERAGE "Where the car was, all day" and the trap "The same silence means different things on the two trackers"; AUDIT "Where it was"). `GET /api/vehicle/whereabouts?plate=&day=` (or a week) and the vehicle page's **Where it was** tab: stays by area, drives, and quiet stretches labelled parked-tracker-quiet (inferred), moved-unseen, before the first fix / after the last, or silent over a day; a booking in a quiet stretch anchors the car "from a booking" at its pickup and drop-off (its minutes unknown since the independent review, FIX-STATUS WHR-R1–R4, which also made a carried-in stay's "since" a bound where it is one and a silence after the last fix measured to now); coverage as three figures. Measured on production fixes (40 random tracked cars, 9–15 Nov): FMS 81.4% positioned / 5.6% inferred / 13.0% unknown (89.5 / 6.1 / 4.4 on days the unit reported), CABMAN 82.8 / 5.1 / 12.1; 6 of 40 cars sent nothing in nine days. No migration. | The operator asked for it on 2026-11-16. Integration with `fix/places` (booking ends placed by its resolver instead of `place_area`) waits until both have landed. | Merge `fix/whereabouts` (the classic-skin fixture is re-recorded for the seven vehicle routes, the diff being the one new tab link) and deploy; then a production rendering pass of the tab. ~~Optional, not built: a fleet "Where cars spent the night" table.~~ Built as OVN (0.27). |
| 0.24 | **MIF — "at least" on Money in only where money is missing: LIVE** (PR #40 → `4a95cd8`; on production the October driver reads 0 bookings with missing money — 502 trips, 472 priced, 43 not completed, statements 31/31 — and its Money in has no "at least"; the five next-busiest drivers read 0 for October and November) (FIX-STATUS MIF). The Overview's Money in said "at least … a floor" whenever any booking lacked a fare, counting cancellations and Uber bookings inside a statement; now it and Actual earnings gate on completed bookings whose money no statement or fare carries. | The operator asked for it on 2026-11-16. | nothing |
| 0.23 | **ERN — an Actual earnings tile on the driver Earnings tab, right after Platform earnings: LIVE** (PR #38 → `1255092`; seen fourth on production) (FIX-STATUS ERN; COVERAGE). The figure is `driver_day.money` from `/api/driver/kpis` — the statement's net where a channel filed one, the fares where not; the same figure as Money in on the Overview — with its parts in the sub-line; Platform earnings stays the payout report (for Uber, the bank transfer after commission and after the driver's cash). Measured on production for October: AED 21,699.83 / 21,680.86 / 15,570.80 against Platform earnings of 18,177.30 / 19,181.28 / 13,758.13 on three drivers. | The operator asked for it on 2026-11-16. | nothing |
| 0.22 | **CXA — cancellations on the Activity bars, said by whom: LIVE** (PR #38 → `1255092`, 2026-11-16 13:53Z; verified on production on the operator's driver — FIX-STATUS CXA; the jobs-column wrap fixed in the follow-up) (FIX-STATUS CXA; COVERAGE trap "a cancelled booking's missing end time is not a missing dropoff"). Every cancelled booking was drawn as the hatched "no dropoff reported" and counted as a job — on the operator's driver all twenty of "20 with no dropoff reported" were cancellations — and a red unbooked-journey bar with a cancelled request inside it said nothing about it. Now each cancellation is a struck box by who ended it, the Jobs tile and columns count them apart, and a red bar names a cancellation on the same car inside it. | The operator asked for it on 2026-11-16. | nothing |
| 0.21 | **EVW — Dubai events by web search: LIVE via BytePlus SearchInfinity** (PR #40 → `4a95cd8`, 2026-11-16 14:51Z; the key on the collector as SECRET). The first SearchInfinity run, 14:53:46Z, wrote 19 events for 16 Nov – 6 Dec, each linked to the page the search returned (DWTC's Mining Show and World Police Summit, Sail Grand Prix, Dubai Run, Big 5 Global, National Day, concerts to 5 Dec); #causes shows them with 19 source links. ModelArk's Responses tool stays refused (403) and is only the fallback. ~~The operator step below (enable the built-in tool) is no longer needed.~~ (PR #36 → `6ad5d00`). The first run, 2026-11-16 11:28Z: `POST /responses` with `web_search` answered 403 AccessDenied — the built-in tool is not enabled for the account behind `ARK_API_KEY`, as it was not for the ModelArk skill's. `/api/status` (events / web) and #causes' "Coming up in Dubai" carry that reason; the tier retries every 6 hours. | The operator asked for events found by web search; nothing is found until the tool is on. | **Operator**: an account owner enables ModelArk's built-in web search in the BytePlus console. Then the next attempt (within 6 h) fills the panel, and the first real answer settles where ModelArk puts its citations and what a call costs (COVERAGE "Events by web search"). |
| 0.19 | **FLT — flights landing at DXB and DWC (OpenSky) and the fleet's airport trips: LIVE** (PR #36 → `6ad5d00`, deployed 2026-11-16 11:25Z; the OpenSky client set on the collector as SECRET, ~11:00Z). Measured on production: the backfill stored 16,248 landings over 30 days at 11:36Z; the live watch polls every 2 min; `/api/airport` relates 28 complete days (best lag 2 h, r 0.19, 0.3 pickups per 10 landings, airport pickups 1.4% of bookings). (FIX-STATUS FLT; COVERAGE "OpenSky Network" and two new traps; AUDIT "#airport"). A collector (`src/sources/flights.js`: the nightly confirmed arrivals per UTC day with per-day coverage, a two-minute live watch inferring landings from the final approach, Sharjah's traffic kept off DXB), migration v125, `GET /api/airport`, the page Today › Airport (landings vs airport pickups by hour; the correlation at lags 0–3 h over confirmed days, with the caveat). Airport trips are found by one strict address rule (`api/airport_sql.js`): the word "airport" matched 1,455 pickups in 30 days, the rule keeps 391. **Independently reviewed 2026-11-16** (FIX-STATUS "FLT — the independent review"): six defects fixed on the branch, each revert-proved — a one-fleet reader given false absence reasons (R1), the UTC day in progress called "not asked yet" every night (R2), four page sentences the answer did not support (R3), a live 404 drawn as zero landings (R4), a 200 that was not a list frozen as a collected zero (R5), and the live tick restarting the cache warmer while today's answer was cached (R6). | Merge, deploy, then the operator's client goes in. Until the client is set every hour reads "no OpenSky client configured" — the true reason. | **Operator:** `OPENSKY_CLIENT_ID` and `OPENSKY_CLIENT_SECRET` on the Settings page (or as secrets on the collector component); the first run spends ≈ 1,800 of the day's 4,000 credits on 30 days of arrivals. |
| 0.18 | **The analyst runs again: ModelArk, Seed 2.0 Pro, thinking off: LIVE** (PR #33 → `6418daec`, deployment of 2026-11-16 06:03Z; the model default from the A/B in PR #34; COVERAGE "The analyst on ModelArk"). MiniMax refused every pass from 11-11 (402). The three MiniMax `ANALYST_*` variables are gone from both components; the analyst uses the code default and `ARK_API_KEY`. Proved on production: pass `an-20261116060707` (Seed) ran in 28 s, 12 measured, 7 confirmed, 0 refuted; DeepSeek V4 Pro GA's pass confirmed 5 of 9 with 1 refuted. | One pass per model; the nightly 23:10Z passes add to the sample. | — |
| 0.17 | **The audit's "waiting on code" list: LIVE** (PR #32 → `6ccbea25`, deployment `aaed1564`, 2026-11-12 08:54Z; `sw.js` `fleet-2cf1bfa3cf98`; FIX-STATUS OPS, RET, BFO, UTX, WIRE, ARK, SPK, MOB, ANS, PKY, REV, RLS, ONE, SEC, INT, and "The batch of 2026-11-12 on production"). Thirteen workstreams built in parallel and independently reviewed, merged and fixed where they met (REV-I1, WIRE-I1, INT1–7), plus SEC1 (destination settings environment-only) and the Dockerfile on Node 22 with `npm ci`. Proved on production: `/api/health` names `6ccbea25` (COMMIT_SHA = `${_self.COMMIT_HASH}` on both components) and its frontend equals `sw.js`; the rate limit keys on `do-connecting-ip`; seven migrations applied (v115–v117, v119, v121, v122, v124) and row-level security reports "in use" (54 fleet tables, 137 objects, 0 failed — the app's user could create `fleet_request` itself); a PUT of `UBER_TOKEN_URL` is refused with 400 `env_only` and nothing is written; tracked vehicles 268 → 136, silent 163 → 31, 132 set aside with the reason on `#vehicles` and `#live`; the answer line and Act-on strip on `#overview`, `#vehicles`, `#live`, `#low-performers`; row marks on all 100 rows of `#trips`; `#cancellations` draws its sparkline; the Data retention panel on Settings says no pass has run yet; the phone renders; Uber's live money feed ran at 09:07Z for both fleets (24/24 windows, 165 and 97 transactions); Bolt's fleet-integration orders matched 28/28 of Egari's portal rides; sparklines draw on `#cancellations`, `#online-time` and `#deposits`. | Retention's first pass is tonight at 19:53 UTC (dry run: it removes nothing). Passkeys and single sign-on are OFF; the dormancy sweep and review schedule run only once sign-in is required. | **Operator:** the ANS wording review (FIX-STATUS ANS); whether to require sign-in (closes the audit's second critical finding — money and identity writes take a typed name); `PUBLIC_URL`/`OIDC_*` only if passkeys or SSO are wanted; RETENTION_MODE=on only after a logical export (docs/BACKUP-RESTORE.md). |
| 0.16 | **System audit of 2026-11-12** (the report: https://claude.ai/artifact/GB2jdNvtXLNzXtJCFH12vk; the measurements behind it: COVERAGE "What the system audit of 2026-11-12 measured"). Two findings are critical and new. **(1)** `PUT /api/settings` is anonymous while `ADMIN_TOKEN` is unset (`api/admin_gate.js:49`) and stores any key with no host check (`api/server.js:4060`); a stored value beats the environment (`src/settings.js:528`), and the Uber grant posts the client id and secret to whatever `UBER_TOKEN_URL` holds (`src/config.js:159`, `src/auth/uber.js:91`). `AGENT_BASE_URL`, `REPORT_MODEL_BASE_URL`, `HOTEL_BASE`, `SMSALA_BASE`, `TESLA_TOKEN_HOST` and `YOCHARGE_HOST` carry a credential the same way. Not exercised. **(2)** Ledger entries, receipts and person merges accept any of the four supervisor names, and the refusal lists them (`api/ledger_routes.js:792`). The ledger import checks no name (`api/import_routes.js:225`), and same-person decisions take free text. Also found: Bolt portal tokens expire **2026-11-14 15:06Z**; `uber_profile` has failed every run since 10-26 (11-09: 119/119 and 46/46 refused) while its credential reads ok; ~~the analyst's model plan is exhausted (402, 11-11 23:10Z)~~ — **fixed 2026-11-16 (0.18): the analyst runs on ModelArk, Seed 2.0 Pro;** and `src/reconcile.js:961` judges channel availability across both fleets, so one fleet's lapsed login turns its journeys "unauthorized". | (1) and (2) are anonymous writes on production today, and Bolt stops on 11-14. | code: ~~make `*_URL`/`*_HOST`/`*_BASE` env-only~~ — **done and live** (SEC1, 0.17; production refuses the write with 400 `env_only`); require a signed-in actor on every write (the operator's sign-in decision); judge channels per fleet. Operator: renew Bolt, top up the analyst, set DO app alerts and the database's trusted sources, require sign-in. |
| 0.1 | ~~**Both Bolt portal refresh tokens expire 2026-10-20 09:18:15Z (Ecosine) and 09:19:57Z (Egari)**~~ Superseded: renewed since; the current pair expires **2026-11-14 15:06Z** (0.16). — 13:18 / 13:20 Dubai. | After that Bolt trips and fares stop for both fleets until new tokens are pasted. They last exactly 7 days and cannot be extended. | **Operator only** — standing rule: never sign in to the Bolt portal interactively. Capture one fleet, paste it in Settings, then check the *other* fleet's token still works before capturing it. That also settles COVERAGE's open question of whether one owner's sign-in kills the other's (the two were minted 102 s apart on 10-13 and both survived the week, which suggests not). Re-check expiry with `GET /api/settings` (expiry fields only; never print a value). |
| 0.2 | ~~LPG not deployed~~ **Done 2026-10-20:** LPG1–11 are on production and proven (FIX-STATUS LPG, deployment `9cf3fe85`). | — | ~~The page's speed~~ **Done 2026-10-20 (FIX-STATUS LPS):** `/api/lowperf` is cached under a key that carries the target; the default view answers in 0.3–0.6 s (was 6.2–7.7 s), and the page opens in 4.96 s on desktop and 1.82 s on the phone (was 12.4 / 12.2 s). |
| 0.3 | **Deploying needs a DigitalOcean token, and none is stored.** The operator pasted one into the 2026-10-20 session; it lived only in that session's scratchpad. | Checked through the API: the `fleet-dashboard` app builds two components, the `api` service and the `collector` worker (both `basic-xxs`), from `claude/ecosine-egari-tracking-apis-rf9ong`. **`deploy_on_push` is off on both, so nothing deploys on a merge.** | Get a token from the operator for each deploying session, kept outside the repo; suggest they revoke tokens pasted into chat. Then `POST /v2/apps/$APP_ID/deployments` with `{"force_build":true}`, poll that deployment id to `ACTIVE`, and compare `services[].source_commit_hash` and the `sw.js` fingerprint (§9) with the branch. |
| 0.4 | Production is at `d8935c3e` (deployment `b9ee52b3`, 2026-10-22 14:41Z; `sw.js` `fleet-3a104a464833`): PRs #4–#22 merged and force-built — FOCUS, GREY and #target's drivers per hour with its missing-fares rule (FIX-STATUS DRVH1–5) are live. `NTFY_TOPIC` is an app secret on the api service (set through the DO API; the value is held outside the repo). | — | Merge work into the production branch through a PR, then force-build (§0.3). |
| 0.11 | **MOTION and LAZY are live.** MOTION `b78e42d` (deployment `74389409`, 2026-10-27 14:06Z), its two production fixes and DRVH6 `193f045` (`513b37e2`, 14:28Z); LAZY `f3b7e97` (`f47907cb`, 17:22Z; `sw.js` `fleet-b275bbbef11d`) on the operator's "Deploy it" — every page's code loads when the page opens, the first screen is 19 files. FIX-STATUS MOTION and LAZY carry the proofs. Motion and focus reached the phone with MOB (0.17), and the first screen is 19 modules, 1,249 KB after INT1 (it was 22 when the batch met). | Watch for a tab reloading itself after a deploy: that is LAZY7 working (a page opened after a deploy, in a tab from before it). | — |
| 0.12 | **CLS — daily targets by vehicle class: LIVE** (`d11f372e`, deployment `eb841100`, 2026-10-29 06:20Z; `sw.js` `fleet-092c876deef6`; FIX-STATUS CLS has the production proof). The Owner sets AED a car on an average day for each make + model + year and one figure for every other car on Access › Settings; a day's plan is every counted car at its class's figure × the weekday weight; a save carries into later months; drivers' shares follow the class of the car they drove. `sql/schema_v111.sql`. | No class save has been made: October still runs on its month save (AED 559.09 a car), and every class table shows each class's share of it — Model Y 2023 at 66.9% of its share, Model 3 2024 at 16.9%. | **Operator:** the first save on Access › Settings (each box starts at 559.09); after it, check the panel's history and the Target page's table. Production reads in this environment go through the public API: a direct read-only query on the production database was refused by the session's permission classifier (2026-10-29). |
| 0.15 | **UBJ — unbooked journeys on the driver's day: whole rows, and what to act on: LIVE** (PR #31 → `52cbf9d9`, deployment `29666c35`, 2026-11-11 07:01Z; `sw.js` `fleet-714b035d76ad`, equal to the merged tree's; FIX-STATUS UBJ, AUDIT "Rows cut to one line"). Proved on production through `bin/prod-mirror.mjs`: the 10 Nov day of the driver on L59841 has 8 rows, none marked, all grids, none clipped, at 1440 and 390; `bin/focus-rows-audit.mjs` over the 8 pages that had the fault finds only `#feeds`' two deliberate caption folds; a real journey on L12617 reads "nearest booking 26m away · Uber — it never ran (the rider cancelled it)" — 62 of the fleet's unbooked journeys in 28 Oct – 10 Nov had a nearest booking that never ran. focus.js no longer judges a layout row as a paragraph — on production it cut every row of a driver's day list to one line (jobs and unbooked journeys alike) and switched the `#segments` attribution chips to the clamp; an unbooked journey now prints the seat count, the fares forgone at the day's stated rate, the nearest booking and whether it ever ran, and the rung — each absent with its reason when unknown — with the car linked to its movement that day and `journey ↗` (UBJ7: the independent review's six fixes). New tool `bin/focus-rows-audit.mjs`. | The Uber status at a journey's start is deliberately not on the row (its own note: expected, not evidence); it stays on the journey's page. | — |
| 0.14 | **YC — PowerDrive charging: LIVE** (PR #28 → `a2e853a7`, deployment `ba4d7e98`, 2026-11-03 08:32Z; `sw.js` `fleet-036b8e20fead`; FIX-STATUS YC). Key and client id saved in production Settings (outside the repository); the first full read (job 58) ran 08:33–10:22Z: 3,324 customers read, 306 kept, **180 wallets linked automatically (AED 19,815.63; 37 below zero, 23 on the fleet wallet), 124 suggestions to confirm, 25 fleet customers unplaced**; sessions for the first 150 customers' whole histories (~58,000), and in the last 30 days 2,275 charges, 57,423.5 kWh, AED 72,354.71, 1,598 put on 51 cars (258 by plate, 1,329 only car, 11 nearest). Screenshots of every panel taken through `bin/prod-mirror.mjs`. **PR #29 is LIVE too** (`f230eaca`, deployment `d7a9b6e3`, 10:38Z; `sw.js` `fleet-fad2737b70c3`): the 3-hourly wallet refresh (YC20; it did not fire on its own schedule until YC30 — node-cron read its stepped range as the full read's own hours, so it skipped itself silently) — run by hand once on production (job 59, 10:39–10:43Z, 797 rows, status ok), which moved the linked total from AED 19,815.63 to AED 29,173.23 in two hours on round top-ups (+300, +350) the six-hourly read would not have shown until the evening — the second review's fixes and v114 (YC21–27), the overview tile (YC28, screenshot on production) and the folded lists. **YC29 (written on PR #30, not deployed):** the same "Wallets to confirm" queue is on the Same person page too, between the pairs waiting and the pairs answered — one drawing for both pages (`api/public/charging_review.js`). | The first read took ~1 h 50 m, almost all of it the history backfill (long histories, one page of 200 at a time); the remaining watched customers' histories land on the next full reads (00:17/06:17/12:17/18:17 Dubai). | **Operator:** confirm or refuse the 124 suggestions on the Charging page (Owner, Management or an HR officer, signed in). |
| 0.13 | **EXP — a push 24 hours before a token expires: LIVE** (`a2e853a7`, deployment `ba4d7e98`, 2026-11-03; FIX-STATUS EXP; `sql/schema_v112.sql`). Every stored secret that is a JWT with its own `exp` (today the two Bolt portal refresh tokens, good until 7 Nov 18:06/18:07 Dubai) gets one ntfy push when it enters its last 24 hours — the first is due 6 Nov ~18:06 Dubai. | Uber/Yango cookies and the hotel tokens state no expiry and cannot be warned about ahead. | **Operator:** a phone subscribed to the ntfy topic (HANDOFF 0.6). |
| 0.9 | ~~**FOCUS — the explanations fold under ⓘ** (FIX-STATUS FOCUS, docs/AUDIT.md "Verbosity"), live 2026-10-22 (`79d853af`). The generic half of the operator's "it's a manuscript" ask: `api/public/focus.js` + arkiv.css, desktop Arkiv skin only. | The per-page half is NOT built: an answer line and an Act-on strip per page, computed from live data. A demo of both (106 pages, production snapshot) was reviewed by the operator. Also open: tile values that are sentences, cards that should be tables, the phone build (`/m/`).~~ **Superseded by 0.17:** the per-page answer line and Act-on strip (ANS) and focus on the phone (MOB) are live. | — | — |
| 0.10 | **GREY — the dark paper is `#1E1F22`** (FIX-STATUS GREY, docs/ARKIV-DARK.md §H), live 2026-10-22 (`79d853af`), at the operator's "dark gray not black". | Its cost is two ratchets in the validator's legal band (pair 6.73, collision 6.70). A lighter grey is not reachable without breaking the 3:1 / 4.5:1 window of the ink-labelled channels. | — |
| 0.8 | **Month by month on #payouts** (FIX-STATUS MON), on production since 2026-10-21 (`be419230`). Open: the totals line under the wire table still sums February 2026's first weeks (+AED 362,986). | The 16 Feb 2026 week has rows on every day and holds about 20% of its wire. The cause is not found. | Find why that week's per-driver figure is low (the rows' periods, around the 2026-02-06 start), then decide whether the totals line should count full-coverage weeks only. |
| 0.7 | **CABMAN vs FMS audit, 60 days (2026-10-21; COVERAGE "CABMAN vs FMS against 60 days of bookings").** L45243's CABMAN unit is in L26356, and L44251's is in an unknown car. 13 CABMAN pads over-read; 9 CABMAN and 11 FMS units miss most or all passengers. | Each wrong-car CABMAN reading feeds `#feeds`, the seat table and unauthorized-trip verdicts for the wrong plate. | Operator: ask CABMAN to re-map the units. The car lists are in the PDF delivered that day. |
| 0.6 | ~~ntfy phone alerts~~ **Live 2026-10-20** (FIX-STATUS NTFY): the banner's verdicts are pushed when a row changes, and the run clock is fixed (BCL). The first message reached the topic at 12:06:31Z. | The topic is a secret: the app env holds `NTFY_TOPIC`, and the Settings page can override it. It is never in the repo. The operator subscribes in the ntfy app. | NT6 ("At risk" wording) has been on production since `cb6407aa`. The operator still has to subscribe to the topic in the ntfy app. |
| 0.5 | **The operator has an unanswered question from 2026-10-19 14:29Z** (garage history, §5). | They asked for the garage audit, plan and build to come straight after LPG. The session asked how the existing garage history should reach production and got no answer, because the session died. **2026-10-20:** the two source files were re-supplied (session uploads; the log is also a live Google Sheet), the distinct invoices reproduce at 239 / AED 423,841.96, and a printable six-garage price sheet was made (GARAGE-PLAN.md, "The work done most often"). The import-route question was put again and is still open. | Ask again, in the same terms (§5). |

### 0.40 — what to check on production after the deploy, and the operator's three questions

**Run 2026-12-18 on `254faa2`: every check passed** (FIX-STATUS "On production — CASH, the four CAL areas and the follow-up"). The three questions were answered the same day — HANDOFF 0.41.

Every figure below was measured on production on 2026-12-17 (read-only) and replayed with the fixed SQL; each is the
"after deploy, expect" column of its FIX-STATUS row, where the full reasoning sits. Check them after the deploy's boot
FULL roll-up has finished (`rollup_state`; it waits for the lock, BQP5), always with `&_=$RANDOM`, and take screenshots of
the touched pages — Overview, Finance, Revenue, #unit, #supply, #optimise, #retention, a driver's Earnings and Overview
tabs, a vehicle page, Charging, the Tiers tab — every modal filled. Figures for the running week (14–20 Dec) hold only
while that week is still open; after it, check the then-running week the same way.

- **Deployed at all:** `/api/health` names the merged commit; the collector log has `migrated schema_v137.sql` …
  `schema_v140.sql`, `schema_v142.sql` (and v141/v143 if they land); `rollup_state` has a `vehicle_driver_day` row, ok.
- **Roll-ups (A).** Person 80's Net earnings for 14–17 Dec ≈ 561.50, not 100.80; open-week Uber money on `driver_day`
  ≈ 102,396 over 91 people, not 30,610; no `driver_day` row after today; open-week Uber days `stmt_net` NULL,
  `money_source` 'fares', period 1 (CAL-M1). No `driver_day` row older than the boot pass; November fleet money ≈
  1,253,254 (−33.72); person 131's November 6,627.36 (CAL-M5). The 287 November rows read fares / 1; persons 234, 27
  and 288 show no period 7 on Drivers (CAL-M6). `/api/retention` people_total ≈ 277 (was 450), October active 126,
  November left 13 / joined 8 / returning 4 (CAL-K2). 503 hotel `ended_at` cleared with `raw.endTime` kept;
  `/api/supply/balance` hotel on-job 1–29 Nov ≈ 496 h (was 2,348.9); person 292's on-job time about 33 h lower; and
  the next backfill changes NO unauthorized verdict (the 394 seat-sensor journeys stay authorized) (CAL-T2).
  `vehicle_driver_day` Bolt equals trip Bolt for Sep–Dec; `/api/vehicle/drivers-detail` November L40948 14,902.31,
  L46706 19,050.00; hotel November in `vehicle_driver_day` 112,499.16 (CAL-R6, R7). 1,160 Bolt rows carry
  `distance_km` NULL; person 80's November km ≈ 2,568, L36125's ≈ 3,772 (CAL-T5).
- **Revenue and economics (C).** November `/api/kpis` payout_drivers 102 (was 240); `/api/revenue` Uber payout_drivers
  102 and statement_drivers 107, Egari ≈ 29; the Bank collection tile names Uber only (CAL-R1, M2). 70 Yango
  `driver_performance` rows NULL; Yango November payout_days 0, counted on its fares, 7,373.00; Drivers page Paid shows a
  dash (CAL-M2). `/api/economics/drivers` November totals.fares = the asset ledger; #unit People ≈ 242, Earning ≈ 123,
  "Drove, no money" 0; person 80 one row at 9,334.22 (CAL-K4, R2, K3). Overview Net earnings change (period=week) about
  −30%, not −81% (the 17 Dec figure; recompute on the day), and its caption names the derived open-week money with no
  "−0.01 in statement net" (CAL-R3, R4). `/api/trend/monthly` 2026-11 and 2026-12 `income_missing` false and
  dark_bookings 0 (CAL-R5, R11). `/api/mix?by=platform` November hotel 112,499.16 over 1,175, the channels summing to
  `/api/kpis` fares 1,612,446.31 (CAL-R8 — then strike FIXLIST #8, #21, #68). `/api/revenue` November
  `components_span` 2026-11-02..29, 28 of 30 days, said under the payout tree (CAL-R9). Finance Average fare "over 25,181
  priced bookings, 576 of them a cancellation that carried only a fee" (CAL-R10). `/api/day?day=2026-11-15`
  dark_bookings 0; `/api/compare/period` November paid_not_driving 4 (CAL-R11).
- **A driver's money and hours (B).** "Where the money went", November: person 96 Uber 9,679.23 (was 9,094.24), person
  131 6,085.36 (CAL-M3); person 181 a Yango part of 3,133.00 and a difference to the tile of 0 (CAL-M4). Person 80,
  days=7 in the open week: Uber gross and fees absent, the caption saying Uber has not itemised the week, no AED 0.00;
  person 131, week 16–22 Nov: paid 0.00 by "one 7-day report" (CAL-M7). Person 80's November `statement_fares`
  10,468.26 (CAL-M8). Utilisation, November: person 77 27.6% (was 246.6%), person 81 30.7%, person 80 18.8% (CAL-T1).
  `/api/driver/days?person=80` November wait 9,978 min, 21 Nov 198 — equal to the shift panel (CAL-T6). Person 288's
  Hours online tile names Yango's weekly hours, about 250.5 h over 3 reports (CAL-T8). The Tiers tab heads "Money in"
  with its basis (CAL-K5).
- **Operations, vehicles, charging (E).** `/api/supply/balance?from=2026-11-01&to=2026-11-30`: online ≈ 30,611 h,
  on-job ≈ 9,424 h, jobs 25,302, idle ≈ 69%, 0.83 jobs per online hour, measured to 2026-11-30 over 30 days, and the
  basis says Uber's bookings only (CAL-T4, T3). `/api/vehicle/kpis?plate=L36125` for November: hours_since_fix ≈ 0.2,
  fixes 6,394 (CAL-T7). Every vehicle page's Utilisation says no per-vehicle utilisation feed is collected (CAL-T9).
  **Only after the first PowerDrive wallet pass after the deploy** (every three hours): `/api/charging/car-days`
  November L44305 ≈ 1,474 kWh / 91 charges, L46194 ≈ 2,240 / 65, L73539 ≈ 1,353 / 35;
  `/api/charging/vehicle?plate=L46194` no longer 0 — and across all history about 96,634 kWh on 4,779 charge rows
  change car (CAL-K1; COVERAGE trap "A POWERDRIVE ACCOUNT'S REGISTERED PLATE CAN BE A COLLEAGUE'S CAR").

**Questions left to the operator** (each a basis decision, not a defect; the product labels the current basis truthfully):

1. **Uber days with no statement at all, October 2025 – February 2026** (about AED 1.7M of gross fares a month) are
   valued at gross fares in `driver_day.money` — labelled so. On the payments report's net they would be about 25%
   lower. Move that history to net (−25% of it), or keep it at gross? (CAL-M1.)
2. **The tier base takes Bolt and Yango before their commission** (Uber after its fee). It is now labelled "Money in"
   with that basis (CAL-K5). Net Bolt and Yango by their commission in the tier base, or keep it as labelled? Decide
   before the first threshold set.
3. **Hourly hotel hires that run long.** CAL-T2 bounds every other hotel booking's end; hourly hires keep the portal's
   close, and some run far past their booked hours (one 2-hour hire 14.6 h), all of it counted as time on a job. Bound
   them too, or leave them (a hire can genuinely be extended)?

---

## 1. The state in one table

| | where it is |
|---|---|
| HEAD | `e542bdb` (2026-10-19 14:26Z). `claude/ulm-access-control`, `claude/ecosine-egari-tracking-apis-rf9ong` and `claude/practical-galileo-p92zg8` all point at it. Working tree clean. 1,180 commits since 2026-08-21. |
| Production | `6ccbea25` (deployment `aaed1564`, 2026-11-12 08:54Z): the batch of 2026-11-12 (0.17). `sw.js` serves `fleet-2cf1bfa3cf98`. Before that `52cbf9d9` (`29666c35`, 2026-11-11). The rows below this one in this table are from 2026-10-20 unless they say otherwise. |
| How to tell which commit is live | `GET /api/health` → `commit` (bound by DigitalOcean: COMMIT_SHA = `${_self.COMMIT_HASH}`, RUN_TIME, on both components, since 2026-11-12) and `frontend` (equal to `sw.js`'s VERSION). Or DigitalOcean's `active_deployment.services[].source_commit_hash` (§9). |
| Collectors | Running (`/api/status`: incremental 04:01Z, CABMAN 04:15Z on 10-20). |
| Access control (ULM) | Built and deployed (`a1429529`, 2026-09-28) but in **open** mode. `/api/auth/me` → `mode: "open"`. Anonymous readers get every page (§6.1). |
| Identity register | 461 entries over 237 people, PENDING 0, REFUSED 3. `test/identity_register_counts.test.mjs` passes 16/16, and `node bin/gen-schema-v53.mjs --check` matches. CLAUDE.md's counts are right. |
| Migrations | 113 files (`schema.sql` + `schema_v2`…`v114`; v60 never existed). v114 = `charging_link`'s `held` tier and one confirmation per customer (live since `f230eaca`). v113 = `charging_user` / `charging_link` / `charging_session`, PowerDrive's customers, the links to our people and their sessions (live since `a2e853a7`; it was edited once before it ever deployed, never after). v112 = `expiry_notice`, the token-expiry warnings sent (live since `a2e853a7`). v110 = `alert_state`, the ntfy watcher's memory; v111 = `class_target`, the daily targets by vehicle class (live since `eb841100`). All registered in `src/schema_files.js`, in order, none missing (checked mechanically). |
| Tests | **427** `.test.mjs` files (2026-11-12, after the batch). One full run on the integrated batch: 16,762 assertions; the failures it found are fixed (FIX-STATUS INT) except the three known ones (`access_pages` needs a local Postgres, `truncation` fails in 30-day months, `arkiv_classic_frozen` two pre-existing routes). CI (`.github/workflows/ci.yml`) runs the 300-odd non-browser files in 4 shards on every PR into the production branch. |

---

## 2. The previous session — what it was and how it worked

- **Session** `session_017PxcnnMZS9YdEgsRQYy4oM`, titled "Ecosine/Egari fleet
  tracking APIs", 2026-08-21 → 2026-10-19, one continuous session, compacted
  at least 14 times between 10-06 and 10-19. Its status is now PENDING with
  `last_init_error` "Setup script failed" (`recoverable: false`); **it cannot
  be resumed.** Continue in a new session.
- **Why it died.** At 15:25:54Z on 10-19 the queued task notifications from
  its own suite run woke it. That was not an operator message. A new container
  was provisioned, and the environment's setup script failed:
  `/tmp/init-script-…sh: line 13: Do: command not found`, exit 127. New
  sessions in the same environment (`env_01AnYgw9PCRHqMs6JBdgzs3c`) do start,
  this one included, so nothing needs changing in the environment except the
  lost deploy credentials. If a session ever fails to start the same way, look
  at line 13 of the environment's setup script in the claude.ai environment
  settings. It is not in the repo.
- **Working pattern, worth keeping.**
  - Commit to `claude/ulm-access-control`, then push the same commit to
    `claude/ecosine-egari-tracking-apis-rf9ong` (the branch production
    builds).
  - Run the full suite in a separate worktree, one run at a time.
  - Deploy with a forced build and poll it to `ACTIVE`.
  - Prove on production with cache-busted curls plus screenshots through
    `bin/prod-mirror.mjs` (:8200).
  - Record all four states in FIX-STATUS.md.
- **The operator's style.**
  - Short asks: "audit, plan, explain before execution", "don't change codes",
    "be cautious about token expense", "stop doing things that I am not asking
    you to".
  - Rulings often come as answers to multiple-choice questions.
  - Screenshots, and Excel or PDF deliverables for reports.
- **Recorded cost** by 10-19: about $3.4k on the last turn's counter. The
  session metadata's counter reads higher; they measure different things.

---

## 3. What has been built (dated, so you can find the commit)

Phases from the git history. Every item is on production unless §4 says otherwise.

| dates | what landed |
|---|---|
| 08-21 | API reference docs (`docs/*.md`), the containerised collector with a year backfill, CABMAN GPS every 5 min, the whole first UI, hotel source, Settings, unauthorized-trip detection, insight engine, vehicle–driver custody, map + replay (Leaflet), per-driver and per-vehicle pages, raw-field inspector, LLM findings judged by the DB. |
| 08-22 → 08-25 | 10-pass audit + `bin/live-audit.mjs`; Uber earnings collector fixed; revenue by channel; performance pass (rollups, caches, indexes); statement-vs-bank money; Settlement; 5 months of FMS telematics recovered; unit economics; top/low performers. |
| 08-26 → 08-31 | Egari payouts/earnings; credential banner; CSV export; both Uber logins; Uber availability; "a verdict on every page"; driver's day; supply vs demand; "Who exactly?" drill-down; MiniMax analyst; phone PWA; credential paste with auto-identify; provenance lines; resumable backfill; Uber rating/ban/papers. |
| 09-01 → 09-08 | FIXLIST fixes 1–49; Dubai clocks everywhere; identity duplicates begin; Uber contacts/photos and per-trip fares; the **FIXLIST-2026-09-05 audit** (258 findings) and **redaction** (Batch 1); FIX-STATUS started; Finance receipts register; phone-number identity joins; Yango key API; "Money in" = gross. |
| 09-08 → 09-19 | Trip value; Online time page; Uber realtime feed shape solved (not collected); Tesla attempt (blocked, page removed 09-15); cancellations; better-or-worse; live status + review queue; bank-wire payouts register; custody by the hour (last-holder rule); payouts on the phone. |
| 09-21 → 09-25 | Driver ledger (current account, cash, receipts, salary, advances, Money tab); the **person spine** (`src/persons.js`); year-on-year forecast; Bolt balance ledger; HR roster; FMS as a seat sensor in unauthorized detection; **Arkiv redesign** (tokens, shell, contract, dark mode, pages P1–P77, phone PWA P0–P27, phone default); renamed **FleetMirror**. |
| 09-26 → 10-02 | **ULM** sign-in and access (designed 09-26, built and deployed 09-28, open mode); fleet names from the platforms; SMSala SMS (reset codes, 05:00 cash text, unbooked-journey text); money workbook; Yango console once a day + weekly rebuild + gross→net restatement; 07:00 daily report email (GLM 5.2); median page time 2.3 s → 0.9 s; 08:00 cash and low-trips emails; monthly report; revenue target + Today panel + workbook. |
| 10-05 → 10-08 | Phone Today against target; SPD performance work; Egari hotel account; **goal texts** (13:00/18:00 Dubai, DRY RUN); `#feeds` "receiving no data" count (both skins); **Egari's own CABMAN login** (5 Teslas now receiving); Uber fares retried at 09:00, then hourly; **Month target** page; operator's identity review, register 132 → 460. |
| 10-09 → 10-16 | **Chat assistant** (BytePlus ModelArk Seed 2.0 Pro, read-only, 24 h wipe, then a second reach: hours, positions, money, where a car was); weekday-weighted target (Mon 0.94 … Sun 0.78; October target AED 1,795,786.01 kept); Yango reduced-mode banner; Shajahan and Mohammad Shahin merges (461 entries); driver day page rebuilt (Kashif's ask); vehicles audit + **GARAGE-PLAN.md** (docs only); vehicle truthfulness **V1–V12**; Uber online-by-hour stored (UOH); unbooked journeys on Activity/day pages (UNA); cancelled bookings are not rides (NB); `#compare` hour by hour. |
| 10-19 | **Low performers** tab rebuilt with watch lists (LP, `ba5090b`→`86d0f5e`, live, matches Month target with 0 differences over 83 people). Then **LPG1–9** (`e542bdb`), not deployed (§0.2). |

Off-repo deliverables the operator received (files, not code): bottom-45
reports (PDF, 10-12 and 10-14), an Excel reissue plus a Tue-vs-Thu delta PDF
(10-16), and a day-by-day landscape PDF (10-19). Their generator scripts lived
in the old scratchpad and are gone. The Low performers page and its Excel/print
export (`/api/export/lowperf.xlsx`) now cover the same ground.

---

## 4. Pending — reconciled against code, git and production

### 4.1 In flight (the previous session stopped mid-way)

- **LPG: fixed, deployed and proven, 2026-10-20** (FIX-STATUS LPG, and the
  "Deployed and proven" paragraph under CST). The page's speed was fixed
  and proven on production the same day (FIX-STATUS LPS).
- **What still costs a desktop page its first seconds** (measured
  2026-10-20 opening #low-performers through `bin/prod-mirror.mjs`): about
  2.7 s loading ~90 ES modules (the mirror fetches each from production —
  but a real desktop browser is NOT faster for a service worker: only the
  phone build registers one, `m/app.js`; corrected 2026-10-27), then `/api/auth/me`,
  0.5–3.1 s from outside against 0.3–0.4 s for `/api/health`, which every
  desktop page waits on before it routes. For an anonymous reader it is one
  read of `fleet`, cached 60 s (`api/access/service.js allFleets`), so the
  spread is a wait for a database connection; measured in the first minutes
  after a deploy, while the boot warm pass runs every window. **Re-timed at
  rest (08:05Z, 20 min after the deploy): 0.28–0.73 s, the same as
  `/api/health` (0.46–0.74 s)**, so it is not a problem of its own. The
  desktop then drew #low-performers in 6.1 s and the phone in 2.3 s. The list
  answered in 0.2–0.3 s; the rest was module loading through the mirror.
  **Measured again 2026-10-27 (FIX-STATUS MOTION):** app.js's static graph is
  75 modules, 3.6 MB of code, **1,185,372 bytes on the wire** from production
  (br; app.js alone 210,502), every one `max-age=0, must-revalidate`, so even a
  warm desktop open revalidates all 75 before the first page draws. V8
  coverage on #overview: **24% of those bytes run**; 21 modules (1.15 MB) run
  under 12% — driver.js (295 KB, 12%), vehicle.js (134 KB, 8%), segments,
  payouts, corporate, economics, driverday, revenue, forecast, trip,
  settlement, coverage, cohort… The cure is the pattern app.js already uses
  for account, access, fleet names, approvals and the map
  (`V.x = async (root) => (await import('/x.js'))…`); proposed to the
  operator, not built. A desktop service worker (the phone's, registered on
  the desktop too) would take repeat opens off the network entirely; also
  proposed, not built. Until then motion.css's boot sheet fills the wait.
- **One `stale` read of `/api/lowperf` took 5.1 s at rest** (1 of 5;
  the others 0.34–0.71 s). A stale serve computes nothing, so the wait was
  before it. Every request waits for the target salt query, and the version
  re-read every 30 s, on the shared 8-connection pool (`src/db.js`). The
  stale refresh behind the previous reader runs the list's dozen aggregates
  on that same pool. That points at a connection wait, though it was not
  measured. If it recurs: memo the salt in-process and have the three save
  routes (target, trips-a-day, weights) clear it. That is exact while the
  API runs as one instance, which it does (`basic-xxs`, one container).
- ~~The Drivers page and its Excel disagree~~ **Fixed and proven on production 2026-10-20** (FIX-STATUS DRX): 0 differences row for row over three windows; one driver's page equals their file, cash included. Two things remain:
  - **A name ruling for the operator.** The Drivers list (longest account name), the driver page (longest spelling across every record) and the person record can still spell one person three ways. Each Excel follows the page it came from.
  - **An efficiency point.** "Excel ⤓ this driver" computes the whole Drivers page to read one row: about 2.5 s for a month, 22 s at 365 days.
- **A cache hit carries no route `Cache-Control`** (the review of LPS): a
  route's own `private, no-store` is set only when the route runs. Harmless
  under open mode's deliberate policy; a ruling for the operator if
  sign-in becomes required, and a three-line change in `api/cache.js` if so
  (FIX-STATUS LPS).
- **Watch lists** (LP-5) are deployed (`schema_v109`) but have never been used.
  `/api/lowperf/watch` → `{lists: []}`. Saving needs a signed-in Owner or
  Operations manager, and nobody signs in (§6.1). The 14-Oct list was never
  rebuilt as the first watch list, and it was never checked against the PDFs
  (AED 384,724.59).
- **Garage build** (GARAGE-PLAN.md). Step 1 (V1–V12) is deployed. Steps 2–5
  (the garage record, the views, the "off the road" day state) have **not
  been started**:
  - `sql/` has no garage tables;
  - `access_model.js` has no GAR class;
  - `VEHICLE_TABS` (`api/public/vehicle.js:28`) has no Garage tab;
  - the "a workshop visit is recorded nowhere" lines are still live at
    `playbook.js:563`, `app.js:2891` and `driver.js:1725`. GARAGE-PLAN cites
    old line numbers (2875 and 1629).

  The operator said "go" on 10-14 08:19 and asked again on 10-19. What blocks
  it is the history-load question (§5).

- **The CABMAN table on `#feeds` (CST, 2026-10-20): deployed and proven.**
  Two independent reviews found 11 and then 9 defects; all were fixed
  (FIX-STATUS CST R1–R11, N1–N8, N2b). What remains is for the operator:
  - **Pads to check physically** (production, 14–20 Oct):
    - reading nobody: L44295, L44259, L45235, L45227, L44286, L27976,
      L64998;
    - missing most passengers: L77059, L12615, L47118, L76092, L46706.
  - **Units silent on working cars:** L44289, L45240, L45232 and L76099.
  - **A unit not moving with its car:** L45243, the dual-tracker car.
  - **Judgement rules are mine, not the operator's:** the pad works at 80%
    or more of bookings; standing still is under 0.5 km on bookings of
    10 minutes or more; hotel bookings are judged generously. The
    operator may want different lines.

### 4.2 Deployed but not proven on production

- **V1–V12.** `/api/vehicles/directory` already carries `last_trip_ever`,
  `cab_days_moved`, `doc_expired_undated`, `device_status` and
  `tracker_source`, but no rendering pass of the vehicle pages has been done
  on production. FIX-STATUS's VF table still says "production: no".
- **Rows with no production proof, deployment confirmed by git ancestry:**
  HTL-1..3, TGS, CE-2, LT-1/2, TRIP-1/2/3/6, SMS-3/5, and F9 (the forecast
  page).
- **ULM per-role proofs** (U3–U18, S1–S5), the Settings-save credential rows
  and paste flow P1–P10. These stand on the local `bin/access-sweep.mjs`
  only, because proving them needs signed-in accounts.
- **Converted Arkiv pages.** About 45 are proven only by the suite against
  the mock, not by a production screenshot each. 16 desktop pages, 8 phone
  screens, the default flip, FleetMirror and the folded banner *are*
  proven.
- **GLM commentary in the daily report.** RPT-6 ✗; MR-5's daily half has not
  been seen.

### 4.3 Blocked outside the codebase

- **Bolt Ecosine entitlement.** The fleet-integration client is not entitled
  to company 142868 (`COMPANIES_NOT_ALLOWED`), so every Ecosine Bolt run is
  partial (still the case at 2026-10-20 04:01Z). Only Bolt can fix this.
  It also blocks HR's Ecosine Bolt id matching (0 of 77).
- **Bolt `getFleetOrders` (long-lived FI route).** It answers for Egari (28
  orders in the 10-19 probe) but is only probed, never collected. Collecting
  it is the only way to end the weekly 7-day token outage; Ecosine also needs
  the entitlement above.
- **Yango console** (fleet.yango.com: weekly per-driver summary, online
  hours). Yandex's edge refuses DigitalOcean's address (HTML 403; checked on
  10-19 against 209.38.223.10), so re-pasting the cookie cannot help; only a
  stable egress or a relay would. The keyed API has recovered from Yango's
  10-11/12 reduced mode: trips are present every day.
- **Tesla Fleet API.**
  - The token expired 2026-09-10.
  - Tesla's auth edge refuses DigitalOcean.
  - The app sits on a personal account, so it sees 0 vehicles.
  - `docs/tesla-support-request.md` is drafted, and nothing records it
    being sent.
- **InfoTrack (FMS) questions:**
  - Does Seat Count include the driver?
  - What does `previousDistance` mean?
  - How does `GetGeofenceInfo` authenticate?
  - What is the `listtype` enum of `GetVehicleStatusList`?
- **CABMAN, other fleets' cars.** The Ecosine interface carries Sahalat, Star
  Skyline and VOLYA cars, all filed as Ecosine. They need linking or
  excluding on `#fleet-names`.
- **CABMAN, dual-tracker cars.** The devices on L44251 and L45243 report 12.7
  and 25.6 km from FMS at the same minute and need a physical check.
- **Hotel history before 2026-07-07 is missing.** That includes the Egari
  tenant's 153 bookings for October 2025. The cause has not been established.

### 4.4 Known defects still in code (checked by grep at `e542bdb`)

- **C21:** `api/supply_routes.js:183-186` builds `bounded` on UTC `iso()`, not `dubaiIso`.
- **C22:** the `#compare` auto-cut (`api/compare_routes.js:88`) ignores collection lag, so a lagging collector still reads as a collapse.
- **C26 / H13 / H26:** one in-memory promise queue (`src/run.js:92`), and the cron `catchUp(30)` / `backfill()` calls pass no `jobId`, so they get no checkpoint and no requeue after a restart. Latency-plan steps 1–3 are not started.
- ~~**C18, half done:** `api/fleet_roster.js` is imported by nothing, so no route reads the departed-plate set.~~ Wired by WIRE (branch `fix/wire-modules`, 2026-11-12): `/api/live`, the `/api/kpis` tracker counts and the register read the roster, `GET /api/fleet/roster` says what they set aside — written and reviewed, **not deployed** (FIX-STATUS WIRE).
- **AED 0 for unmeasured money, the root cause:** `api/public/charts.js:1177,1182` (`hbars()`/`barChart()`) coerce `null` to 0.
- **H19 / H91:** an Uber payments download timeout throws the `reportId` away (`src/sources/uber.js:142`). The data has healed (100% of chargeable bookings priced, 2025-04 → 2026-10); the code has not.
- **Not collected:** `analytics-data/query` and `getPerformanceReport`. ~~The Uber live transactions feed~~ — collected and the three probes fixed to POST on branch `fix/uber-transactions` (FIX-STATUS UTX, reviewed 2026-11-12), **written, not deployed**: production still runs the GET probe until that branch ships.
- **H5:** no CompanyName check in `cabman.js`.
- **H82:** the "ever seen" channel-veto rule is unchanged, although Yango now delivers.
- **Same person card:** prints "Both filed a phone ending …" even when the numbers disagree (`src/name_proposals.js:132`, `api/public/sameperson.js:82-83`).
- **Open bookings:** an open booking cannot explain a journey, and the journey is not judged again when the booking closes (no pending branch in `src/reconcile.js`). The hotel channel's in-progress status words would need measuring first.
- **Fleet chip:** `/api/segments` ignores it (worked around, not fixed).
- **`person_key` vs the person spine:** `person_key` does not follow the spine; the roster still keys on the register.
- **Yango AED per online hour:** runs high over windows that mix console weeks and rebuilt weeks.
- **Access shaper:** paths with `[key=value]` selectors are not enforced (`api/access/shape.js:42` `parsePath`; about 23 manifest lines use them). Cash statement lines and standing percentiles would leak to roles without that class once access is enforced.
- **Slow endpoints:** `/api/ledger/exposure` takes about 32.5 s cold; kpis/economics at 90 days with a fleet chip take 9–15 s; `/api/unauthorized/attributed` is slow; `/api/lowperf` takes about 4.2 s.
- **FIXLIST highs and mediums:** H1–H118 and mediums/lows 1–122 have never been checked one by one. About 15 were spot-checked for this note. FIX-STATUS tracks them by id only for H65, H118 and 98.

### 4.5 Redesign leftovers (Arkiv)

- ~~**Not built:** `rowMark`/`chanChip`; hero sparklines; the desktop
  `theme-color` metas; the Fraunces preload swap; page-contract branches for
  `#messages`, `#access`, `#approvals`, `#fleet-names` and sign-in.~~
  **All live since 0.17** (ARK, SPK; the sparklines on four pages, with
  `#unauthorized` and `#segments` waiting on a ruling — FIX-STATUS SPK).
- **The Classic skin is still held byte-frozen.** `arkiv_classic_frozen`
  replays the old DOM; whether that continues depends on a ruling (§6.5).

### 4.6 Repo hygiene

- **A real Bolt portal JWT sits in a test fixture:**
  `test/credentials.test.mjs:39` (`const REAL`), committed in `9f06bd0` on
  2026-08-22. It expired 2026-08-27, but it is a genuinely signed credential,
  against the hard rule. Replace it with a synthetic `jwt()` fixture; whether
  to scrub git history is the operator's call.
- **Stray files.** `collector/shot.mjs`, `shot4.mjs` and `cohort_veh.json`
  are referenced by nothing and ship in the image.
- **No `.dockerignore`.** `test/`, `docs/` and the 556 KB `mockapi.mjs` ship
  in the image too.
- **No build id on `/api/health`.** Adding the git sha or shell hash would
  make §1's "which commit is live" a single GET.
- **A dead scheduled task.** "Driver timelines — refresh (paused,
  on-demand only)" (`trig_01AWM6…`) has been disabled since 2026-08-26 and
  points at a scratchpad that no longer exists. Delete it only if the
  operator agrees.

---

## 5. The unanswered question (2026-10-19 14:29Z)

After the operator queued the garage work behind LPG, the session asked:

> How should the existing garage history get into production so it shows on the pages?
> - **Load it on deploy (Recommended)**: a migration carrying the consolidated workbook.
> - **Import page, two people**: the plan's four-eyes route.
> - **Import page, Owner alone**.

Nobody answered. Note the conflict before you re-ask. The "recommended"
option puts invoices, amounts, plates and garage names into git history, and
GARAGE-PLAN.md:287-290 records the operator's ruling that history comes in
through the four-eyes import. Put that to the operator plainly. The
consolidated garage-history workbook existed only in the old scratchpad and
as private artifacts. If it is gone, the operator has to supply it again.

The operator's exact queued message (around 14:2xZ) could not be retrieved.
It is known only from the session's acknowledgement at 14:27:40Z: "Noted:
I'll finish the low-performers deploy and production check first, then do
the garage audit, plan and build."

---

## 6. Waiting on the operator

### 6.1 Security (held open by instruction, but say it every time)

- **Access mode is open.** Anonymous `/api/hr-roster` returns all 143 people
  with **full, unmasked phone numbers and emails** (checked by shape only; no
  value printed). `/api/live`, `/api/kpis` and `/api/lowperf` (named driver
  earnings) answer anonymously too.
- **Closing it is the Owner's job:** sign in, invite staff, then set Access →
  Settings → Required. Nothing records that the bootstrapped Owner has ever
  signed in.
- **`admin_gate` fails open** (`/api/admin-mode` → `open: true`), held so
  since 2026-09-05 by instruction: "don't bother with token, we need to test
  everything before we create security fixes".
- **Two proposals are open:**
  - make Emirates ID and licence number on `/api/driver/profile` admin-only
    (one `isAdmin(req)` check);
  - gate `POST /api/same-person/decide`.
- **The production database accepts connections from any address** (found
  2026-10-21). `fleet-dashboard-db` (DO managed Postgres, fra1) has **no
  trusted sources**, and neither do the account's other four clusters. Only its
  password stands between it and the internet. Adding the app as the one
  trusted source is a DigitalOcean setting (Databases → fleet-dashboard-db →
  Settings → Trusted sources). Left for the operator: nothing was changed.

### 6.2 Fleet names have regressed on production (new, found 2026-10-20)

- `/api/auth/me` and `/api/fleets` give both fleets `name: null`, `basis:
  'disagree'`, so the pages fall back to the ids `ecosine` and `egari`.
- The cause is in the data, not the code. Bolt's names now arrive as "Dubai
  Fleet ECOSINE TRANSPORTS LLC" and "Dubai Fleet EGARI LUXURY CARS TRANSPORT
  LLC", and the common-leading-word rule in `src/fleet_names.js:298-308`
  fails on the "Dubai Fleet" prefix. When the names were proven on 09-28,
  Bolt Ecosine's names were not there yet.
- `src/fleet_names.js` has not changed since `8537fea`.
- **Fix, either:** an admin picks the names on `#fleet-names` (needs a
  signed-in admin, so §6.1 first), or the rule drops a leading "Dubai Fleet".
  COVERAGE.md:8018 is wrong either way.

### 6.3 Identity rulings

- Binu Abdul Rehman Kunju: Bolt 9770175 appears nowhere in the register.
- The Yango "MUHAMMAD KHALID" card was unlinked on 10-08 and put back in the
  queue.
- Bolt ZAHID KHAN ISMAIL 6633205 was left as "not sure".
- Maimaitiyiming Abduduhaibaier / Abuduhaibaier.
- Zain Hassan Raja Nasrullah Khan / Zain Raja.
- Seven hotel-only or Bolt-only "active" records look like second records of
  drivers who did drive.
- **The Same person queue on production holds 47 pending proposals** against
  398 decided, mostly `similar_name`/`same_name`, with "KHALID" 11 times. No
  doc mentions this backlog, and nobody has classified it.

### 6.4 Operations and money

- **Goal texts.** Switch `sms_target` from dry to on? The code defaults to
  `dry`; the switch cannot be read anonymously (`/api/sms/log` → 401).
- **Goal texts and the low-trips email.** Use the weekday trips minimum (Sun
  10, Thu/Fri 14)?
- **Cash texts.** Keep retrying after 09:00 when Uber publishes fares late?
- **New signal.** Make "Bolt order cancelled at the pickup, then driven
  anyway" a stronger unauthorized-trip signal of its own?
- **Live map.** Should `LATEST_FIX` prefer a coordinate-bearing fix, at a
  cost in query time?
- **Access shaper.** Teach it selector paths (§4.4)?
- **Ledger.**
  - No `ledger_policy` threshold has ever been stored.
  - No `cash_opening` or cash hand-ins are recorded, so cash owed cannot be
    measured.
- **Payslip questions:**
  - Does a driver owe back a toll (Salik) collected in cash?
  - Which gross does a payslip use: 11,461.61 (fares), 10,353.98 (statement
    gross) or 7,614.21 (statement periods)?
  - When does step 7 (the issued payslip) start?
- **Today estimate.** Keep its rounding to the hundred with `.00`, or print
  the model's fils?
- **Target data.** Save a September 2026 target? Supply a public-holiday
  calendar?
- **Hotel history.** Backfill it before 2026-07-07? What is production's
  `BACKFILL_MONTHS`? It is blanked to non-admin reads.
- **Events by web search (EVW, 2026-11-16, branch `fix/events`).** Once
  deployed, the first run says whether production's ModelArk account has the
  built-in web search tool. If `/api/status` shows `events web error` with
  "not enabled for this account", an account owner switches it on in the
  BytePlus console; the next attempt follows within six hours. Cost per call
  is unknown until then (COVERAGE "Events by web search").

### 6.5 Design rulings (Arkiv)

- **`#receipts`.** Keep "Credited, net of re-filings" (AED 3,397,340.06 across
  kinds) as a headline at all, or make "Set aside as re-filed" the hero?
- **`#map/replay` distance.** It sums straight lines across interleaved
  device streams, giving 5,361.7 km on one car-day. Which figure is right?
- **`#vehicle/overview` Fares tile.** It prints `accounted_fares` under a
  caption describing `k.revenue`'s basis.
- **`#driver/activity` ribbon.** Show jobs in channel identity and the online
  band as a neutral wash (colour law L2)?
- **`#sources`.** Fold "Windows that did not land" to 20 rows?
- **Classic skin.** Keep it permanently as the user switch (the 09-28 ruling),
  or delete it as plan STEP 5 says? This decides whether the
  `arkiv_classic_frozen` and `phone_classic` oracles keep holding the old
  DOM.
- **Per-tier AED/km.** Revisit ruling 5 once every bar can say "priced n of
  N".

### 6.6 Garage inputs (GARAGE-PLAN.md:388-405)

- The garages in use: name, location, and the work each takes.
- The responsible operations person per car (workbook column D).
- The approvers and the threshold.
- Signed price lists ("none as of yet").
- Whether to send InfoTrack its three questions.

### 6.7 ULM-DESIGN §14

**Read ULM-DESIGN section 17.2 first (2026-12-28):** 2, 3, 4 and 7 are decided there, with a default the operator can
change. 1, 6, 9 and 10 wait with the exposures. As they were written:

1. Emirates IDs in the repo and in git history.
2. The sign-in method: password + TOTP only, or passkeys / Google / Microsoft.
3. Teams and leads.
4. Fleet-scoped staff.
5. Who sees full document numbers.
6. The analyst brief with real names.
7. The four-eyes threshold.
8. Sahalat and the other CABMAN companies.
9. Retention of the audit log.
10. Retention of the receipts.

ULM also defers, by design: passkeys/SSO, row-level security and DB roles,
one-fleet readers on the 77 mixed routes, Phase 4 (reviews, dormancy,
watermarks), and settings per connection.

---

## 7. Documents that are stale — do not trust these lines

- **FIX-STATUS.md**, tables and headings that say "pending deploy", "no" or
  "NOT ON PRODUCTION" for work that git ancestry shows is deployed:
  - rows: HTL-1..3 (4321-4325), TGS, SPD-5..13, FD-1, UBF-3, AG-6..10,
    UOH-1..5, UNA, SMS-7, and the VF table (4588-4592);
  - section headings: Ali Abbas, the Arkiv steps, the phone PWA, the HR
    roster, unauthorized attribution, the 09-17 payouts.

  Each needs a production *proof* (§4.2), not a deploy.
- **ULM-DESIGN.md:3** says "design only. Nothing here is implemented". It is
  deployed.
  - :950 says "12-hour idle and absolute": the absolute limit is
    `session_days` 7 (`api/access/service.js:22`).
  - :953 says "192 entries": the manifest has 217. Appendix C was generated
    from 189 routes.
- **UI-REDESIGN-PLAN.md:3** says "Nothing below is implemented". Every step
  is built and deployed, and STEPs 5–6 have no as-built notes.
- **COVERAGE.md:**
  - :7460 (FMS in unauthorized detection) and :7675 (phone PWA) say NOT ON
    PRODUCTION; they were deployed in `89154e9` and `564d636`.
  - :8018, fleet naming, no longer holds (§6.2).
  - The coverage-by-month table is out of date: Uber fares are now 100%
    priced in every sampled month, both fleets.
  - The seat table's "Egari 0 — no CABMAN account" is wrong since 10-06.
  - The report-columns `?fleet=` trap and "Egari's bank wire still
    unmeasured" are fixed (`orgFor`; Egari wires are in the register).
  - "/api/unauthorized/list … still unfixed" is fixed: it now uses
    `custodyRefs`.
- **docs/unauthorized-trips.md:21** says "Egari has no CABMAN DT account".
  That is false since 2026-10-06.
- **collector/README.md and both `docs/*api*.md`** describe 2026-08-21: Uber
  Ecosine only, the Bolt portal blocked, the Yango console live.
- **CLAUDE.md**:
  - "376" test files: corrected to 384 with this note.
  - "Six upstream providers": the code also calls Tesla (blocked), SMSala
    (SMS), GDELT (news), open-meteo (weather), BytePlus ModelArk (the chat
    assistant) and GLM 5.2 (report commentary).
- **Refuted claims, so nobody re-checks them:**
  - "uber_timeline timeline mode last ran 2026-09-11" is a stale label. The
    tick now runs as mode `roster` (`src/index.js:60,211`) and is ok.
  - "Yango switched off orders/ledger" was the 10-11/12 reduced mode, since
    recovered.

---

## 8. The test suite

Full run (`npm test`), 2026-10-27 ~15:25Z, on LAZY (`083a622`): **390 files, 14,501 assertions,
2 files failing** — `access_pages` (no Postgres) and `arkiv_classic_frozen` (the six known Leaflet
routes, the same six hashes). `money_precise` 21/0 (DRVH6), `lazy_pages` 27/0, `arkiv_motion` 56/0.

Full run (`npm test`), 2026-10-27 13:54–14:17Z, on MOTION (`6dbd82e`): **389 files, 14,469
assertions, 3 files failing** — `access_pages` (no Postgres), `arkiv_classic_frozen` (the six
known Leaflet routes, the same hashes on HEAD without the change) and `money_precise` 20/1: the
per-driver figure DRVH put on #target on 2026-10-22, hand-rounded to whole dirhams. Fixed as DRVH6
(21/0). Every motion check ran inside it (`arkiv_motion` 53/0).

Full run (`npm test`), 2026-10-20 ~12:30Z, on NTFY (`b413c9c`→`19446bd`): **386
files, 14,305 assertions, 3 files failing**:
- `access_pages`: no Postgres.
- `arkiv_classic_frozen`: the six known Leaflet routes.
- `timezone`: the UTC-day lint flagged api/alerts.js's local `iso(now)`, a
  full timestamp whose name collided with src/util.js's day helper. Renamed
  `stamp`, then 19/0 alone.

`auth_banner`, `ntfy_alerts` and `timezone` were re-run alone on the final
commit.

Full run (`npm test`), 2026-10-20 ~07:20Z, on LPS (`e46d0e5`): **385
files, 14,222 assertions, 2 files failing** — `access_pages` (no Postgres)
and `arkiv_classic_frozen`, the six pre-existing Leaflet routes only
(re-run alone against a fresh `mockapi.mjs`: 147/6, the same six hashes).

Full run (`npm test`), 2026-10-20 ~04:00Z: **384 files, 14,143 assertions, 4 files failing.**

| file | result | cause |
|---|---|---|
| `arkiv_fils.test.mjs` | 79 passed, 1 failed | **LPG**: reference rows print whole dirhams (§4.1) |
| `arkiv_people.test.mjs` | 240 passed, 1 failed | **LPG**: grid shape `[39,19]` (§4.1) |
| `arkiv_classic_frozen.test.mjs` | 147 passed, 6 failed | Six Leaflet routes (`unit`, `unit/nonsense`, `vehicle/L45235/movement`, `map`, `map/replay/L45235`, `unit?days=90&fleet=ecosine`); the same hashes have failed since `834bcb4`. Pre-existing. |
| `access_pages.test.mjs` | 5 failing, pre-existing | Needs a real Postgres on `127.0.0.1:55432` (as does `signin_page`). The sandbox HAS Postgres 16 binaries: `su postgres -s /bin/sh -c '/usr/lib/postgresql/16/bin/initdb -D /var/lib/postgresql/sweep55432 -U fleet --auth=trust -E UTF8'`, then `pg_ctl … -o "-p 55432 -k /tmp -c listen_addresses=127.0.0.1" start` and `createdb -h 127.0.0.1 -p 55432 -U fleet fleet` (2026-11-03). With it: `signin_page` 139/0; `access_pages` fails 5 checks identically on the production tip `d11f372` — the trips-a-day setting save ("changes it to 8") and four on the account page's role list — none of them investigated yet. |

**Each failure was re-run on its own** against a fresh `mockapi.mjs`, one at
a time:

- `arkiv_fils` failed again, 79/1, with the same rows.
- `arkiv_people` failed again, 240/1, with the same `[39,19]`.

So the two LPG failures are real, not caused by concurrency.
`access_pages` printed nothing again, as expected with no Postgres.
`arkiv_classic_frozen` failed again, 147/6, with the same six hashes as the
full run, so that failure is pre-existing.

**On the fix (`76325c5`), 2026-10-20 ~05:10Z: 384 files, 14,143 assertions,
2 files failing.** `access_pages` fails for want of a Postgres.
`arkiv_classic_frozen` fails 10:

- the six pre-existing Leaflet routes;
- `low-performers` and `low-performers/2026-09-01..2026-09-20/show.egari`;
- `watchlist/1` and `watchlist/1/2026-09-15_2026-09-22`.

Those last four pages draw the shared grid, so the old skin moved with the
fils, as ruling 2 intends in both skins. Before re-recording I proved the
fils was the only change. Each failing page's written HTML had its
`fils()` figures rounded back to whole dirhams (898, 427, 290 and 290
figures) and the legend's three samples restored, and every page then hashed
back to its recorded value exactly. The four were re-recorded from a clean
`git archive 76325c5` (COVERAGE trap 24), and the test passes on them, 6/6
with `ONLY=low-performers,watchlist`.

The evening-UTC and month-boundary flakes (`payout_scope`,
`phone_today_only`, `forecast_yoy`) passed in this run, which started around
04:00 UTC and not on a month boundary. They will fail again in those windows.

---

## 9. How to re-check any of this cheaply

- **Which commit is live, from the product (since 2026-11-12, 0.17).**
  `curl -s "https://fleet-dashboard-wpeqb.ondigitalocean.app/api/health?_=$RANDOM"`
  → `commit` is the sha DigitalOcean built the API from (COMMIT_SHA =
  `${_self.COMMIT_HASH}`, RUN_TIME — `commit_reason` says why when it is
  null), `frontend` is `sw.js`'s VERSION. `node bin/app-spec.mjs --check`
  says whether the live spec still matches `deploy/app-spec.redacted.yaml`;
  `node bin/deploy.mjs` (token from `DIGITALOCEAN_TOKEN` or `--token-file`
  outside the repo) forces a build and polls it to ACTIVE.
- **Which commit is live, in one call (found 2026-11-12).** DigitalOcean
  records it: `GET https://api.digitalocean.com/v2/apps/$APP_ID` →
  `app.active_deployment.services[].source_commit_hash` (and `.workers[]`
  for the collector). On 2026-11-12 both read `52cbf9d949`. That names the
  commit for server-only changes too, which the fingerprint below cannot.
- **Which commit is live, from outside.** Recompute the front-end fingerprint for a commit
  and compare it with production's:

  ```bash
  c=86d0f5e; d=$(mktemp -d); git archive $c collector/api/public | tar -x -C $d
  node -e '
  const {readdirSync,readFileSync}=require("fs"),{join,extname}=require("path"),h=require("crypto").createHash("sha256");
  const ex=new Set([".js",".css",".html",".webmanifest"]);
  const w=d=>readdirSync(d,{withFileTypes:true}).flatMap(n=>{const f=join(d,n.name);return n.isDirectory()?w(f):(n.name!=="sw.js"&&ex.has(extname(n.name))?[f]:[])});
  for(const f of w(join(process.argv[1],"public")).sort()){h.update(f.slice(f.indexOf("/public/")));h.update(readFileSync(f))}
  console.log("fleet-"+h.digest("hex").slice(0,12))' $d/collector/api
  curl -s "https://fleet-dashboard-wpeqb.ondigitalocean.app/sw.js?_=$RANDOM" | grep -o "fleet-[0-9a-f]\{12\}" | head -1
  ```

  For server-only changes, check a field the new code adds (§1).
- **Credential health without printing a value.** `GET /api/settings` gives
  expiry and `updated_at` metadata. `GET /api/auth` gives per-credential
  states (`ok`, `unentitled`, `blocked`, `unknown`). Then:
  - **Uber web cookies** were last pasted 2026-10-12, with no expiry exposed.
    An earlier capture lived about 13 days, so expect a refresh around 10-25.
    That is inferred, not measured.
- **Collection health.** `GET /api/status` (per-source runs; Ecosine Bolt is
  always `partial`, §4.3) and `GET /api/probe/results` (the nightly probe,
  22:20 UTC).
- **The previous session's transcript.**
  - Read it with `mcp__claude-code-remote__list_events` on
    `session_017PxcnnMZS9YdEgsRQYy4oM`, `kinds: ["user","result"]`,
    `limit: 100`, paging back with `before_id`.
  - It is dense: about 200 events per 8 minutes of work, so the full two
    months is thousands of pages.
  - For this note, 2026-10-06 05:09Z → 2026-10-19 15:26Z was read
    page by page. The earlier period was read only through compaction
    summaries.
  - The oldest cursor reached was `e0edb1cb-4467-4f3c-880a-44a9220edd7b`.
    Pass it as `before_id` to continue further back.
  - Operator answers given through multiple-choice questions sit inside
    `tool_result` blocks, not plain user messages.
  - **You should not need any of this.** Everything that mattered from it
    is in §0–§6 above, or already in FIX-STATUS.md.
- **Isolated rerun of a failing suite.** Start `PORT=8099 node mockapi.mjs &`,
  then `SMOKE_BASE=http://127.0.0.1:8099 node test/<file>.test.mjs`. One
  suite at a time, never alongside a full run.
