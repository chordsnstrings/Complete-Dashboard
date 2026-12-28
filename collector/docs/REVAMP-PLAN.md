# The revamp plan — one vocabulary, one number per idea, pages a reader understands alone

Written 2026-12-25 for the operator's ask: "Net Revenue and income statement. Let's make all numbers name the
same. Create a comprehensive plan to revamp the app as well with changes in UX and UI." Grounded in the UI audit of
2026-12-24 (docs/AUDIT.md, "understandability, in accounting terms"; the per-page mockups are the operator's Design
canvas "FleetMirror UI audit: every page, in accounting terms").

Status: **R1 and RC step 1 deployed 2026-12-25** (`f039b83`, FIX-STATUS REV1, CLS, DEPLOY101). RD1 is decided. Everything else is a plan, waiting on the decisions at the end.

---

## 1. What the audit measured

83 screens rendered on production and read in code: 36 confusing, 47 needing work, none clear without explanation;
873 issues, 216 of them high. The problems that cost most are not page-local — they repeat:

1. **One idea, many names, many values.** The fleet's revenue after commission is "Earned", "Net earnings",
   "Accounted for", "Money placed on cars", "Money the cars brought in", "Generated" and "Money" — eight names, five
   values over the same 30 days. The headline "Net earnings" (`fleetIncome().accounted`, api/income_sql.js) is
   mixed-basis: Uber after its fee, Bolt, Yango and the hotel BEFORE commission.
2. **No page answers "did we make money?"** No income statement, no Cost of Revenue, no Gross Profit — while the
   charging cost is already stored (charging_session.cost_excl_vat; AED 107,440.09 for the audit's window).
3. **Reports and forms are mixed.** Hand-ins can be recorded on two pages, advances on two, hotel payments inside a
   report; the Money menu mixes 11 tabs of reports and forms.
4. **The same count differs between pages** (active drivers 108/126/127; headcount 323/341; cars 59/37) with no
   reconciling line.
5. **Code reaches the reader** (raw payment codes, table and file names, provider identifiers) and **dates come in
   five formats**.
6. **Absent figures read as zero** in places (inputs pre-filled 0.00, "0 km" on a dead tracker), and some absence
   reasons are not the true ones.

## 2. Principles every change follows

- **One name per idea, from one list.** `api/public/terms.js` holds every money and operations term with its
  definition; a page imports the label, never types it. A test fails on any retired label in the front end.
- **One number per idea, computed once.** Each headline figure has one server function; every page that shows it
  calls that function (or an endpoint built on it). A consistency test pins each pair of pages to the fils.
- **The house rule stands:** a figure that cannot be measured is absent with its true reason; "at least" / "at most"
  / "est." say so in words, not only in shade.
- **The first line answers the page's question.** One hero figure, then the statement that builds it, then detail.
- **Reports do not carry forms.** Every act of recording has one form, on a Record page, reached from the report line
  it affects with the driver or account preselected.
- **Every figure says its dates.** The window is printed under each title; one date format product-wide
  (`Thu 24 Dec 2026`, `Dec 2026`, `25 Nov – 24 Dec 2026`).
- **Statement order everywhere**: fleet, driver and car pages all read Gross Revenue → Platform Commission → Net
  Revenue → Cost of Revenue → Gross Profit, then cash position, then operations.

## 3. The vocabulary (the standard; the full glossary is on the canvas)

**Income statement** — Gross Revenue · Platform Commission (Uber's service fee and the VAT on it, Bolt's and Yango's
commission; the hotel channel keeps none) · Tips · Tolls (Salik) · Refunds & Adjustments · **Net Revenue** · Cost of
Revenue: Charging cost, Driver pay, Salik paid · **Gross Profit** · Gross Margin %.

**Cash position** — Settlements for these trips (accrual) and Settlements received (cash basis) · Cash on Hand
(office) · Cash held by Drivers · Accounts Receivable — Platforms · Accounts Receivable — Hotels & Corporate ·
Employee Advances · Unreconciled Difference.

**Operations** — Bookings (every booking) · Trips Completed · Completion Rate % · Cancellation Rate % · Driver
Cancellation Rate % · Active Drivers (always with its window) · Drivers on the books · Active Cars · Revenue per
Trip / per km / per Online Hour (each says Gross or Net).

**Settled 2026-12-28 (TERMS), for the whole app and not only its pages:** Trips Completed is never "Trips" alone · Active
Cars and Active Drivers are those with a booking in the dates; the target's own rule is Active Drivers (8-day) · Cars that
earned and Drivers who earned are those with a paid trip · Cars used is a booking or a tracker journey · Distance (km) is
booked, Tracked km the trackers', Kilometers the odometer's · Net Revenue per Trip, per km, per Online Hour, per Car-Day,
per day worked. The list in force is `api/public/terms.js`; this section explains it.

Retired from every page: Earned, Net earnings, Accounted for, Generated, Money placed on cars, Money the cars brought
in, Riders paid, Platform fees, In fares, Bank collection, Cash in hand (as a balance), "the usual day".

## 4. Architecture: where each number comes from

| Figure | One source | Who reads it |
|---|---|---|
| Gross Revenue, Platform Commission, Tips, Tolls, Refunds, **Net Revenue** (fleet, any window, fleet/platform filter) | `whereStatement().top` in api/where_money_routes.js — the function Where the money is already uses — served for reports as `GET /api/finance/income-statement` (cacheable; no desk write moves it) | Income Statement, Where the money is, Today/Fleet activity tiles, Money by platform, the header strip |
| Cost of Revenue: Charging cost | `charging_session` (cost INCLUDING VAT, RD1; by start day), in the same endpoint | Income Statement, Charging, car pages |
| Cost of Revenue: Driver pay | `driver_ledger` type `salary` over the window's months; absent with the reason while none is recorded | Income Statement, Salary |
| Cost of Revenue: Salik paid | no feed — absent, "not recorded in FleetMirror" | Income Statement |
| Per-driver Net Revenue (lists) | the tier base (api/driver_tiers.js COMMISSION_CTES, FIX-STATUS TIERNET) extended with tips and tolls — set-based, one query per list | Drivers, Top / Low performers, Driver category (R2) |
| One driver's statement | `/api/driver/money-statement` (assembleDriver) | Driver Earnings and Money tabs, phone driver card |
| Per-car Net Revenue | the same tier base, keyed on the car | Vehicles, Money per car, car page (R2) |
| Cash position | `whereStatement()` places | Where the money is, Cash held by drivers, AR pages |

The old `accounted` (mixed basis) stays in the API for the provenance page and the payout check, under the name
**Mixed-basis revenue**, and is never again shown as a headline.

## 5. The phases

**The build order is now docs/MASTER-PLAN.md** (2026-12-25), which joins these phases with the company system. What each
phase contains still stands; when it is built is decided there.

Each phase ships on its own, behind tests, deployed on the operator's approval and verified on production with
screenshots. Order is by how much understanding each buys per change.

### R1 — Net Revenue and the Income Statement (building now)
- `GET /api/finance/income-statement`: the statement above for any window and filter, by platform and total, with
  Cost of Revenue lines and Gross Profit (absent while driver pay is not recorded, with that reason; Charging cost
  says it includes sessions a driver may have paid from their own wallet, so Gross Profit is then "at least").
- **Finance › Income Statement**: a new first page of Finance; the statement as an accountant reads it, one column
  per platform and a total, every absent line with its reason, then the bridge to Where the money is.
- `api/public/terms.js`; the money pages built in WTM (Where the money is, the driver Earnings and Money tabs, the
  phone) use it: Gross Revenue, Platform Commission, Tips, Tolls (Salik), Net Revenue.
- The fleet-level "Net earnings" tiles (Fleet activity, both skins, and Money in and out) show Net Revenue from the
  one source; the mixed-basis figure keeps its true name, **Mixed-basis revenue**, where it must survive (Money in
  and out's halves and daily line add up to it). The header strip moves in R4 with the phone's Today cell, because
  test/today_band.test.mjs holds the two shells to one module and the phone waits on RD6.
- Tests: the Income Statement and Where the money is agree to the fils; a label lint fails on retired money labels in
  the files R1 touches; revert proofs.

### R2 — Per-driver and per-car Net Revenue
Drivers, Top / Low performers, Driver category, Vehicles and Money per car rank on Net Revenue from the tier base
(+ tips and tolls), never on driver_day.money. The label lint then covers the whole front end.

### R3 — Navigation and Record pages
The menu in §6. Every form moves to a Record page (hand-in, advance/deduction/repayment, payroll, hotel payment,
import); report lines link to it preselected. Duplicate pairs merge into tabs (Live fleet + Map; the two unbooked
journey pages; Idle hours + Cut waiting time; the two driver-record pages; To-do + Action list).

### R4 — The header strip and Today
One strip, labelled "Whole fleet, today, HH:MM": Trips Completed · Gross Revenue · Platform Commission (est.) · Net
Revenue (est.) · Active Drivers (today). Hidden on entity and set-up pages. Target and Month target name "Plan as set"
and "Catch-up target" apart, show "Target pace by now" apart from "a typical Thursday", and lead with the month-end
forecast.

### R5 — Finance rebuilt around the statements
Cash & Receivables (Cash position, Cash held by drivers, AR Hotels & Corporate with ageing that sums to the balance,
payment methods), Driver balances (advances net of repayments, the advance limit, opening balances), Reconciliation
(Settlements received, Payout check — renamed from "Bank reconciliation", since no bank statement is read — provider
statements, the audit trail).

### R6 — Operations and people vocabulary
Bookings vs Trips Completed everywhere; rates on accepted bookings; Active Drivers always with its window; one
headcount ("Drivers on the books") with a reconciling line wherever a page differs; ratings and statistics in plain
sentences, the statistic on hover.

### R7 — The visual system
A tile is label + figure + one line (≤ 40 characters) + an optional ⓘ; sentence-case labels (mono uppercase only for
short status pills); every chart has a legend and ▲/▼ with the value; estimates lighter with "est."; every table that
can add up has a totals row tied to its headline and says "Top N of M" when capped; about 10 default columns at
1440 px, money first; one date format; one feed-state banner ("CABMAN: no data since 11 Dec 09:55") that greys the
figures that depend on it.

### R8 — Driver and car pages, and the phone
Driver page tabs in statement order (Summary, Income statement, Cash position, then operations); a Car P&L; the phone
with the same vocabulary, Money grouped, the cash desk task first, and no dead ends ("Built for a bigger screen").

### RC — The Classic screen removed (the operator, 2026-12-25: "Remove classic screen")
**Step 1, built:** nobody can reach Classic. index.html stamps Arkiv for everyone and forgets a stored Classic choice;
`?skin=` is no longer read; the account page's Look panel and the pre-paint reload into an account's look are gone;
`POST /api/auth/prefs` keeps no look. The two suites that held Classic byte for byte (arkiv_classic_frozen,
phone_classic) and their recordings are deleted; tests that compared a page against its Classic rendering now compare
against the API answer. **Step 2, built 2026-12-25 with Stage 1:** the dead Classic branches are out of the modules (206 sites in 79 files).
**Left for R7:** fold app.css and arkiv.css into one sheet.

### R9 — Hygiene that keeps it true
A display-name map so no code reaches the reader; masked contact and ID data for signed-out readers; one consistency
test per pair of pages that show the same figure; the label lint over the whole product; AUDIT.md re-run of the
understandability pass after each phase, to measure the issue count falling.

## 6. The proposed menu (from the audit's editor pass)

- **Today** — Today: revenue vs target · Month target · Today vs yesterday · Action list
- **Finance — Statements** — Income Statement · Revenue by platform · Unit economics · Cost of Revenue: charging ·
  Cost of Revenue: driver pay
- **Finance — Cash & Receivables** — Cash position (Where the money is) · Cash held by drivers · Accounts Receivable
  — Hotels & Corporate · How riders paid
- **Finance — Driver balances** — Advances & deductions · Advance limit · Opening cash balances
- **Finance — Reconciliation** — Settlements received · Payout check · Provider statements · Audit trail
- **Record** — Cash hand-in · Advance, deduction or repayment · Monthly payroll · Hotel payment · Import a sheet
- **Operations** — Summary · Every booking · Platforms · When bookings come in · Online time & utilisation · Popular
  routes · Airport
- **Planning** — Bookings forecast · Driver cover needed · Why bookings changed · Automated findings
- **Drivers** — Drivers · Headcount & status · Joiners & leavers · Top earners · Below target · Week on week ·
  Cancellations · Online hours · Start times · Category & tier · SMS log
- **Compliance & records** — Licences & registrations · HR documents · Driver records (merged / possible duplicates)
- **Fleet** — Fleet right now (map, list, replay) · Vehicles · Unbooked journeys · Driving safety · Tracker data
- **Data & set-up** — Collection health · Missing days · Provider fields · Settings

## 7. Decisions for the operator

- **RD1 — Charging and VAT. DECIDED 2026-12-25:** "charging costs should include VAT and VAT gets paid to the
  govt". Charging cost is the VAT-inclusive amount, with the VAT part named as paid to the government — the same
  figure the Charging and car pages have always printed ("VAT included").
- **RD2 — Who pays for charging.** Charging sessions are not split by who paid (company account or driver's wallet).
  Until they are, Charging cost is "at most" the fleet's cost and Gross Profit "at least". Can the wallet top-ups be
  read, or should a rule say which accounts are the company's?
- **RD3 — Driver pay.** Gross Profit is absent until Salary records a month. Will payroll be entered here monthly, or
  imported from the payroll workbook?
- **RD4 — Vehicle costs.** Lease, insurance, maintenance and depreciation are not recorded. Keep them absent, or add a
  monthly cost entry per car (which makes a true Car P&L and Operating Profit possible)?
- **RD5 — Menu.** Adopt §6 as is, or keep the current eight sections and only rename pages?
- **RD6 — The phone.** Bring the phone to the desktop vocabulary in R8, or sooner, with R1?

## 8. What does not change

The house rules in CLAUDE.md: absent with the true reason; never edit an old schema file; identity is the reviewed
register; credentials outside the repository; verify on production with screenshots. The Arkiv look stays; the
revamp is wording, order and structure, not a new style.

## 9. Where the figure per driver and per car lives (built 2026-12-25, MASTER-PLAN stage 2, first half)

**One calculation: `api/net_split.js`.** It takes the fleet's Net Revenue as `whereStatement` gives it and places every
fils of it on a driver and on a car. So, on any dates and under any filter:

- every driver + "Not placed on any driver" = the fleet's Net Revenue, to the fils;
- every car + "Not placed on any car" = the same.

Do not compute a driver's or a car's money anywhere else. `test/net_split.test.mjs` holds the sums.

**How a page reads it.**

| address | what it gives |
|---|---|
| `/api/money/split/drivers`, `/api/money/split/cars` | one row each: Gross Revenue, Platform Commission, tips, tolls, refunds, Net Revenue; `not_placed` with each part and its reason; `fleet` with the figure they add up to. `?daily=1` adds each row's days. |
| `/api/economics/drivers`, `/api/economics/assets` | the two ledgers with days, km, hours and rates, all on Net Revenue (`api/net_ledgers.js`). The same money as the split. |
| `/api/money/where` → `platform_places` | what became of each platform's Net Revenue: settled, cash, owed, other. Revenue by platform reads it. |

**What to know before using it.**

- One person is one row, by the rule the product already has (the person spine, then the merge register, then the
  account). The split has no rule of its own.
- One driver's statement (`/api/driver/money-statement`) does not take the VAT off Uber's fee, because Uber files VAT per
  fleet. The split takes his share off. For one driver: `net_revenue − vat_on_commission` = the statement's Earned.
- Bolt and Yango send a commission for some trips only. The others are valued at the share the platform kept over the
  dates asked for. So one day read alone (`from` = `to`) can differ by a little from the same day inside a month.
- `net_revenue` is null, with `net_revenue_absent_reason`, where a platform's commission is not measured. Never print
  the gross in its place.

**Done in the second half (2026-12-25).** Drivers, Top earners, one driver's ranking page and the assistant read the
ledgers, so all of them show the same drivers and the same figure for the same dates. Below target
judges Gross Revenue, because the operator's targets are set on it; Week on week compares trips and Gross Revenue of
whole weeks. Both name that basis on the page. The two ledgers answer in Net
Revenue without being asked: `net=1` is no longer needed (it is still understood).

`?basis=mixed` gives the older answer, with `payouts` and `fares` added up as `money`. No screen and no part of the
server asks for it, and `test/net_split.test.mjs` holds that. It stays because nine suites use it to check how a payout
finds its driver and its car, and the net answer still takes its days, hours and documents from the same queries.
To remove it: move those suites onto `/api/revenue` and the split, then take the money columns out of the two big
queries in `api/economics_routes.js`. That is also the faster answer: the queries still work out money nobody reads.

One driver has one name (`api/person_names.js`): the fullest name on any of their accounts. Drivers, Top earners, Category, Below target and Week on week all take it from there.

**Investor drivers (`api/investor.js`, `sql/schema_v151.sql`).** A driver whose category is Investor keeps his fares and
pays the company one fixed amount a month. The amount is entered on Driver category, with a start and an end date. A
correction is a new entry that names the one it replaces; nothing is overwritten. While somebody is an investor:

- the Income Statement, Where the money is, Revenue by platform and Revenue per car and driver show "Net Revenue, all
  drivers", then what investors keep, then the company's Net Revenue. The old total stays on screen beside the new one;
- Investor fees is an income line of its own on the Income Statement;
- the split (drivers and cars) still covers every driver, so its rows add up to "Net Revenue, all drivers"; a row
  an investor has a part in carries `investor_net_revenue`, and the answer carries `investors`.

While nobody is an investor the answers have no such key and the pages no such line: `test/investor_fee.test.mjs` compares
the answers whole.

**Corrections in a driver's account (`api/ledger_routes.js`).** A wrong entry is reversed by a second entry that names the
first (`reverses_id`, a column since `schema_v78.sql`; `schema_v151.sql` is what lets the opposite entry be written).
Both stay in the list, and the balance is right at every date (`test/ledger_correction.test.mjs`).

**The names used.** `Settled to the bank`, `Cash collected by drivers`, `Still owed` and `Tips & Adjustments` are in
`api/public/terms.js`. The plain names of the lines on Uber's statement are in `api/public/uber_lines.js` (`lineName`); a
page that lists those lines should read them there. The reasons for a cost that is not measured per car are in
`api/public/carcosts.js`.
