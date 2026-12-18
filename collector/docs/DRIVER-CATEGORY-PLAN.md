# Driver category and tier — build plan (2026-12-17)

Nothing is built yet. This is the agreed plan, written before any code.

## What the operator decided (2026-12-17)

**Categories** are set by a person, from HR's information, on a new page "Driver category".

| Category | Subcategory | Notes |
|---|---|---|
| Company | New Driver · Commissioned Driver · Fixed Salary Driver | Hotel drivers are Company · Fixed Salary |
| Investor | — | Category only for now. The down payment and monthly EMI (bank + POS receipts) come later |
| Cancelled | — | Last working day, cancellation date, and a reason |
| *Not yet set* | — | A real state, shown as such; never defaulted |

**Who edits:** the HR officer or the Operations manager, plus the Owner. Desktop only. Everyone else sees the
badge.

**New Driver after 90 days:** moved to Commissioned Driver automatically.

**Tier A / B / C** is calculated from last month's revenue against thresholds the admin sets:
- revenue = ~~net money in~~ **money in** (the dashboard's income rule, as on the leaderboard and the public API) —
  *corrected 2026-12-17 (CAL-K5): it is not net.* The base is `driver_day.money`: Uber's statement net, after Uber's
  fee; Bolt and Yango at their trip prices, BEFORE their commission; the hotel at its fares — the Net earnings tile's
  figure. In November 2026 Bolt 29,315.70 + Yango 7,373.00 of the 1,253,287.96 base was gross (2.9%; for person
  181, 18% of his base). The Tiers tab now heads it "Money in" and prints this basis under the month and
  in the threshold form (on branch `claude/practical-galileo-p92zg8`, not yet deployed). Netting Bolt and Yango by
  their commission in the base is the operator's choice;
- **several threshold sets**, by driver group;
- **provisional from the 1st, final on the 5th**;
- no tier until a driver's first full month;
- an admin can override one driver's tier with a reason.

**Cancelled flags:** the page shows all of them (below).

**Where it shows:** a badge on the driver page (desktop, and read-only on the phone driver screen), and a
category and tier column with filters on the Drivers list. Not in the public API.

**Not in this plan:** salary per category, investor EMI, and using the category in low performers, targets,
the public API or texts. Each comes later, one at a time. No pre-fill from the wage sheets.

## 1. Data — one new migration, `sql/schema_v133.sql`, registered in `src/schema_files.js`

All keyed on the **person** (`driver.id`): the unit the Drivers page, the driver ledger
(`driver_ledger.person_id`) and Salary already use.

**`driver_category_change`** is append-only: every change is a new row, never an update.
- Columns:
  - `person_id`;
  - `category`: `company` | `investor` | `cancelled`;
  - `subcategory`: `new` | `commissioned` | `fixed_salary`, only with `company`;
  - `effective_from`;
  - `last_working_day` and `cancelled_on`, both required with `cancelled`;
  - `cancel_reason`: resigned | terminated | visa_cancelled | absconded | end_of_contract | other;
  - `note`;
  - `source`: `manual` | `auto_90_day`;
  - `set_by`, `set_at`.
- CHECK constraints hold those rules in the database, not only in the page.
- The category on any date is the latest row with `effective_from` on or before that date. Later, each
  month's salary or EMI uses the category that applied in that month.

**`tier_threshold_set`** is also append-only.
- Columns: `effective_month`, then an optional match on `fleet_id`, `category` and `subcategory`; then
  `a_from` and `b_from` (AED, with A at least `a_from`, B at least `b_from`, otherwise C); then `note`,
  `set_by`, `set_at`.
- **Several thresholds:** the most specific set that matches a driver's group wins (fleet + category +
  subcategory, then fleet + category, then fleet, then everyone). A new row applies from its month onwards;
  past months keep the set they were judged by.

**`driver_tier_month`** has one row per person per month.
- Columns: `revenue`, `tier` (A | B | C | null), `absent_reason` when null, `threshold_set_id`, and `status`
  (`provisional` | `final`).
- An admin override adds `override_tier`, `override_reason` and `override_by`.
- A final row never changes again; money that arrives late cannot move it.

## 2. Calculation — a collector job (`src/driver_tiers.js`), daily after the rollup

**Tier for month M**, run on days 1–5 of month M+1.
- **Days 1–4: provisional.** Recomputed each run, because the month's last Uber statement can arrive in that
  window.
- **Day 5: final.**

**Revenue:** `driver_day.money` for the month, over all of the person's accounts (through
`driver_platform_id`). It is the same figure as the leaderboard and public API, and the month is closed, so
the running-week trap does not apply. *Its basis (corrected 2026-12-17, CAL-K5): money in, not net — Uber after its
fee, Bolt and Yango at their trip prices before their commission, the hotel at its fares. A threshold set as a net
figure lifts a Bolt or Yango driver over it by the commission; the Tiers tab and its threshold form now say so.*

**The tier base is money in AFTER each platform's commission (TIERNET, 2026-12-18; the operator: "yes it should").**
*This supersedes the CAL-K5 basis just above for every month computed from then on.* `driver_tier_month.revenue` is
`driver_day.money`, less, per Bolt or Yango booking in it, what was taken off for the platform — Bolt's own net per
order where Bolt sent the order (commission and the rider's booking fee, less any tip the price had taken out), Yango's
own fee per order from its payment ledger, otherwise the share the platform kept of that month's priced bookings that
carry such a figure (measured per month; none measurable → no tier, reason `commission_unmeasured`). Uber is after its
fee (on a day with no filed statement, each fare less Uber's own fee — FIX-STATUS UNS); the hotel stays at its fares.
Each row keeps `money_gross`, `bolt_off`, `yango_off` and the month's measured shares (`commission_basis`); a month
computed before this rule says so on the Tiers tab until the next tier pass works it out again. November 2026 on
production: base 1,253,254.24 → 1,242,730.50 (−0.84%); no threshold set exists yet, so no tier moved. FIX-STATUS TIERNET.

**No tier, with the reason saved:**
- Cancelled, or Not yet set, on the month's last day;
- not in a tiered category for the whole month (the "first full month" rule: a driver who started, or
  changed category, after the 1st);
- no threshold set matches his group;
- no money on file for the month.

**Who is tiered:** Company (all three subcategories, including Fixed Salary) and Investor.

**90-day rule, in the same daily job.** A Company · New Driver whose New period began 90 or more days ago gets
a new row: Company · Commissioned, `source = auto_90_day`, effective on day 91. It shows in his history, and HR
can change it back.

## 3. Routes — `api/driver_category_routes.js`

| Route | Does | Who |
|---|---|---|
| `GET /api/driver-category` | The list: person, fleet, HR employee ID, platforms, last trip, current category, since, set by, last month's tier and its status, flags | signed-in roles (badge level) |
| `GET /api/driver-category/:person/history` | Every change, newest first | same |
| `POST /api/driver-category` | Set the category for one person or many (`person_ids[]`) | new cap `drivers.categorise`: HRO, OPS, OWN |
| `GET /api/driver-category/thresholds` · `POST …/thresholds` | Read or add a threshold set | read: all; write: new cap `tiers.configure`, OWN and ACC |
| `POST /api/driver-category/tier-override` | Override one person's tier, with a reason | `tiers.configure` |

- Each route gets an entry in `api/access/manifest.json`.
- The two new caps go in `api/public/access_model.js` (CAPS and role grants).
- Every write is logged in `access_audit` (who, when, from what to what).
- **The open-mode caveat:** while sign-in is optional on production, writes are open, as on every other edit
  page. That closes when sign-in is required.

## 4. The page — `#driver-category`, under People, desktop

**Header:** counts for Company (with each subcategory), Investor, Cancelled and Not yet set, each a filter.
Next to them, the flags, each with its count.

**Table:**
- person, fleet, HR ID, platforms, last trip;
- category, since, set by;
- tier for last month (with "provisional" until the 5th);
- flags.
- Sortable; searchable by name.

**Editing:**
- One person: a side panel with category, subcategory, effective date, and (for Cancelled) last working day,
  cancellation date, reason and note.
- Many people: tick the rows, then one bulk set.
- Click a name: his history.

**A "Tier thresholds" tab (admin):**
- the threshold sets by group and month, and adding a new one;
- each month's tiers, each with its status;
- the override.

**Phone:** no page. The driver screen shows the badge, read-only.

**Flags**, all of them:
1. **Drove after his last working day:** any booking by any of his accounts dated after it.
2. **Still live on a platform:** an Uber or Bolt account still active, or a car still in his custody.
3. **Still owes money:** a balance on his driver account, which HR needs for the final settlement.
4. **Not yet set:** a booking in the last 60 days and no category.
5. **New Driver nearing 90 days:** the move to Commissioned happens on day 91 (informational).

## 5. Badges and columns

- **Driver page:** for example `Company · Commissioned · Tier A`, or `Cancelled · 12 Dec · Resigned`.
- **Drivers list:** a Category column and a Tier column, each with a filter.
- **Phone driver screen:** the same badge, read-only.
- **Public API:** unchanged; category and tier stay internal.

## 6. Tests

- **Setting categories:** setting one and many; the database refusing a subcategory without Company, and a
  Cancelled row without both dates and a reason; effective dating ("category on a date") and history order.
- **The 90-day move:** it happens on day 91 and not on day 90.
- **Tiers:**
  - the most specific threshold set wins;
  - the first-full-month rule;
  - Cancelled and Not-set get no tier, with their reasons;
  - provisional on days 1–4 and final on day 5, which never moves after;
  - an override.
- **Each flag:** from synthetic trips, accounts, custody and ledger rows.
- **Permissions:** HRO and OPS can, other roles get 403; the access manifest; endpoint coverage; the page
  contract.
- **Prove each rule by reverting it and watching its test fail.**

## 7. Delivery, in two phases

Each phase: tests, then an independent review, then deploy, then production verification with screenshots.

**Phase 1, categories:**
- the `driver_category_change` table;
- the routes and the page;
- the flags;
- the 90-day move;
- the driver-page badge and the Drivers list column and filter.

**Phase 2, tiers:**
- the threshold sets and the admin tab;
- the monthly calculation (provisional, then final on the 5th);
- overrides;
- tier badges and the column.

The standing notes (FIX-STATUS, HANDOFF) are updated in the same commit as each phase.

**Phase 1 as built (2026-12-17, FIX-STATUS DCT).** Three things differ from the text above, each on purpose:
- **Setting needs sign-in, even in open mode.** Every row records who set it, and a typed name is not a who (the
  watch lists' rule). The HR officer and the Operations manager each need an account (Access page) before they
  can set a category; until then only the Owner can.
- **Saved is not always in force.** A change dated before a later one is kept but sits behind it on the timeline;
  the answer names what still applies today. To put a driver back to New after the 90-day move, set New dated
  today (the form's default): his 90 days start again from today.
- **"New since" is a date HR states.** A New Driver row carries the day his 90 days count from. Left empty, a
  driver already New keeps his start; anyone else starts on the effective date. A start can be corrected either way,
  and a re-hire gets his own 90 days. A start already 90 days gone is moved at the next daily run, and the save says so.
- **What a role cannot see is said.** Cells and flags built on a class the reader does not hold read "not shown".
  The HR officer is the exception on this page: at the operator's word ("Yes let HR see both", 2026-12-17) he sees
  bookings and driver cash on the Driver category list only (FIX-STATUS DCT7), so "owes" is there for the final
  settlement.

The fleet is read from his days, not from the person row (`driver.fleet_id` is NULL on all 323 rows), and the
"still live" flag ignores the hotel channel (every hotel account reads `active`).

**Phase 2 as built (2026-12-17, FIX-STATUS TIER).** As planned, with three decisions made explicit:
- **Only a tier is finalised.** A row with no tier stays provisional and is judged again on every run; otherwise the
  first run after deploy would have frozen every November row at "not yet set" before HR had set anyone.
- **Category outranks fleet** in "most specific": a set for Investors applies to investors in every fleet over a
  fleet-wide set. Within that, subcategory, then category, then fleet.
- **A subcategory change inside the month keeps it whole** (the 90-day move); a change of category does not.

- **The Access admin sets thresholds but does not override**: an override names a person, and that role sees no
  driver. The Owner does both.
- **A driving day with no money yet** gives no tier ("money incomplete") rather than a tier on part of the month.
- **A fold of two person records** carries category history, overrides and tier months to the survivor; a final
  month the survivor already has stays as judged.

Nobody has a tier until the Owner (or the Access admin) adds a threshold set on the Tiers tab. For last month's tier,
HR must date a driver's category from when he actually started: a category that starts this month covers no finished
month yet.

## 8. Left for later (not in this plan)

- Salary per category: this reverses the "record, never calculate" rule in `sql/schema_v77.sql` and
  `api/public/salary.js`, so it needs its own ruling.
- **Investor EMI:**
  - each investor's down payment, EMI amount, start date and term;
  - EMI received = bank transfers plus card-machine (POS) payments, both already collected.
- **Using the category elsewhere:**
  - low performers and targets (in place of the hotel-trip guess);
  - the public API's listing rule;
  - which automatic texts a cancelled driver gets.
