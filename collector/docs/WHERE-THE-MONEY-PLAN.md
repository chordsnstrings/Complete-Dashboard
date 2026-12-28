# Where the money is — build plan

Status (2026-12-24): **Phases 1, 1b, 2 and 3 DEPLOYED 2026-12-24 15:12 UTC (d4e176b) and verified on production** (FIX-STATUS WTM1, WTM1b, WTM2,
WTM3). Phase 0 is the operator's (a start-day cash count, then the desk recording hand-ins). The open decisions
were taken at their defaults below (D3 required, D4 supervisors + signed-in, D5 OFF, D6 yes, D7 per booking by
dates); D1 and D2 are the operator's to answer. The Money tab's Over panel was retired in Phase 2 once cash
advances moved into the statement. Two
departures from the plan below, both recorded in FIX-STATUS WTM1: the Money tab's "Over [dates]" panel is KEPT
(it carries the operator's cash-taken composition, cash fares + cash advanced − cash handed back, which the
statement does not hold yet), and Uber is paid WEEKLY on Mondays, not daily (COVERAGE trap 2026-12-24).

Written 2026-12-24 from the operator's ask:
"we need an easy option for the operations to understand where the money is",
and the mock-up they reviewed (a private Design canvas: fleet page, driver
Earnings tab, driver Money tab, phone "Collect today"; sample figures, no real
drivers).

The one idea: every dirham riders paid in a period is accounted for in one
statement that **adds up**:

    Riders paid − platform fees + tips/tolls/adjustments = Earned
    Earned = In the bank + With the office + With drivers
           + Owed by platforms + Owed by hotels + Unexplained

Each place is either measured or shown **absent with its true reason**
(the house rule) — never zero because nothing was recorded.

## What was measured before planning (2026-12-24, production)

These facts shape the plan; re-measure before relying on them.

| fact | how measured | consequence |
|---|---|---|
| The ledger holds **no entries of any type** — 0 people with a `cash_deposit`, `cash_opening`, `repayment` or `cash_advance` | `GET /api/ledger/entries?type_code=…` | "With the office" cannot be measured today. The forms exist (below) and have never been used. |
| The operator's accounts workbook (`driver_statement_day`, `source='ledger'`) covers **2025-09-01 → 2026-08-21** and nothing after | `GET /api/ledger/cash-position` → `sources` | It was a one-off import kept as reference data (`api/income_sql.js:388`). Nothing records a hand-in after 21 Aug 2026. |
| `cash_deposit` ("Cash handed in") exists, book `cash`, direction −1, **`needs_proof = true`** | `sql/schema_v78.sql:121` | A hand-in needs a receipt photo under today's rule. The mock-up showed it optional; the operator decides (D3). |
| The hand-in form already exists, shared: `api/public/entry_form.js` + `api/public/deposit_core.js`, used by `#deposits` ("Cash handed in", Money menu), `#advances`, `#charging`, and the phone screen `deposits` in `api/public/m/screens.js` | grep | Phase 2 reuses it; no second form, no second rule set. |
| Recording is gated on `SUPERVISORS` (4 names) or a signed-in actor | `api/ledger_routes.js:100`, `:798` | Who may press "Received" is D4. |
| Platform payouts carry `period_start` / `period_end` | `GET /api/finance/payouts` | "Owed by platforms" can be computed by the days a wire covers, not guessed by date. |
| Payouts are **fleet** wires, not per driver | same | A driver's "paid into the bank" is their statement net less their cash on the covered days — a share of a wire, not a receipt. The driver statement must say so. |
| Today's "Net earnings" tile takes a commission off only where the platform filed a statement; other Bolt/Yango trips count before commission | `api/public/moneytiles.js:188` | The Earnings tab's new "Earned" takes every fee off (D6). |
| Card payments matched to cash trips, and the unmatched review, exist: `/api/card/summary`, `/api/card/review`, `/api/card/link` | grep | "Unexplained → Clear them" links to the existing review. |
| `sms_outbox.kind` is CHECK-constrained (last widened in `sql/schema_v100.sql`) | grep | An SMS receipt for a hand-in needs a new schema file. |
| December 1–23 fleet figures: riders paid 995,001; platform wires 544,546 (12); POS matched 23,448; cash collected 147,495; unmatched card 15,458 (178); hotel receivables 31,236 (327, oldest 169 days) | the money endpoints | The page's first real numbers; useful to check Phase 1 against. |

## Phase 0 — operations, before any code is relied on

1. **A start day and a count.** On a chosen day, count what each driver holds
   and enter it on *Starting balances* (`#opening`, type `cash_opening` —
   already built). Without it, "With drivers" can only ever be "at most",
   because every hand-in since the data began is missing.
2. **Name the people who record hand-ins** (D4) and the receipt rule (D3).
3. **From that day, every hand-in is recorded** — the desk on the fleet page
   or the driver's Money tab, a supervisor on the phone.

## Phase 1 — the reading, from data we already hold (no new recording)

Server
- `api/where_money_routes.js` (new): `GET /api/money/where?from&to&fleet` →
  the six places, each `{value, basis, absent_reason}`, plus `riders_paid`,
  `fees`, `adjustments`, `earned`, and a `check` that states the difference
  (it must be 0.00; a non-zero difference is itself rendered, never hidden).
  Sources: `settlement/mix` (riders paid by payment type), the statement
  nets (earned), `finance/payouts` by covered days (bank from platforms),
  `card/summary` (POS matched), ledger `cash_deposit` (office), cash fares −
  POS − hand-ins − opening (with drivers), statement earned − payouts − cash
  netted, per platform, by covered days (owed by platforms),
  `settlement/receivables` (hotels), unmatched card + residual (unexplained).
- `GET /api/driver/money-statement?person&from&to` (new, same module): the
  per-platform statement, cash day by day (open days listed, settled days
  rolled into one line).
- Register in `api/server.js` **and `test/mount.mjs`** (CLAUDE.md trap).
- Cache headers as the other money routes; the production API caches.

Front end
- `api/public/where.js` (new): *Money › Where the money is*, first in the
  Money menu (`api/public/app.js` page list, `access.js` → `CASH`). Bar,
  six places, check line, Collect today (read-only in Phase 1), still owed,
  unexplained with reasons.
- Driver **Money** tab (`api/public/driverledger.js`): add *Where their money
  is* and *The statement* at the top; *Cash, day by day*; remove the
  "Over [dates]" panel (the statement replaces it); rename "Statement for
  [dates]" to **Entries**; *Where they stand*, *Card machine*, *Charging
  wallet* unchanged. Label which figure is windowed and which is a position.
- Driver **Earnings** tab (`api/public/driver.js` ~2505–2725,
  `moneytiles.js`): At a glance becomes three rows — what they earned
  (Riders paid − fees + tips = **Earned**), how they worked (trips, average
  fare, tips, revenue per km), how the earnings reached the fleet (bank +
  cash + not paid yet = Earned) with a link to the Money tab. Sections below
  unchanged.

Absent, with reasons, in Phase 1
- With the office: "no hand-in recorded since <start day>" (or "ever").
- With drivers: "at most <x> — hand-ins are not recorded yet".
- Owed by hotels: "no hotel payment is recorded anywhere".

Tests (each proved by reverting the fix and watching it fail)
- The six places sum to Earned on fixtures, per platform and in total.
- Absent places render absent with the stated reason, never 0.00.
- Payout attribution by covered days, including a wire that straddles the
  window.
- The driver statement's bank line equals statement net − cash on covered days.
- Route suites through `test/mount.mjs`.

## Phase 2 — recording, so the places fill

- **Cash advances in the statement**: a cash advance is company money now with the driver. Add it to With the
  driver (and to the check line as "plus cash advanced"), then retire the Money tab's Over panel, whose
  cash-taken tile is the only place that composition lives today.
  How it was paid decides what it does to the cash (2026-12-28, api/cash_held.js `ADVANCE_AS`): cash from the office
  adds to With the driver; one kept from the cash he holds comes off it, and the check line says "plus cash fares kept as
  an advance"; one by bank transfer moves no cash and is on the advance alone.

- **Collect today → Received** (fleet page) and **Record a hand-in** (driver
  Money tab): mount the existing `entry_form.js` with type `cash_deposit`,
  amount prefilled with what the driver holds, `dry_run` first, receipt via
  `POST /api/ledger/receipt` per D3.
- **Phone**: the existing `deposits` screen gets the same list — over AED 99,
  oldest cash first, one tap to record.
- **Hand-in SMS receipt** (D5): new `sql/schema_vNNN.sql` widening
  `sms_outbox_kind_check` with `cash_receipt`, registered in
  `src/schema_files.js`; sender beside `src/driver_sms.js`. The 05:00
  cash SMS stops counting what has been handed in.
- **Hotel payments** (D7): new table for a hotel settlement (per booking or
  per invoice), `POST` route, "Mark paid" on the fleet page; paid bookings
  move from Owed by hotels to In the bank.
- **Unexplained → Clear them**: link to the existing card review.

## Phase 3 — the daily check

- A daily line (Today page and the morning report): earned yesterday, in the
  bank, with drivers, unexplained.
- A flag when Unexplained is not 0.00, or a driver has held cash for more
  than N days (N decided by the operator).

## Shipping

One PR per phase, from `claude/practical-galileo-p92zg8` into
`claude/ecosine-egari-tracking-apis-rf9ong`; CI green; deployed with the
operator's approval outside Dubai business hours; verified on production
with screenshots of every view at desktop and phone width. FIX-STATUS,
HANDOFF and COVERAGE updated in the same commit as each phase.

## Decisions the operator owes (open)

| # | decision | default if not answered |
|---|---|---|
| D1 | Start day for the cash count | none — "With drivers" stays "at most" |
| D2 | Does accounts still keep a daily cash sheet? If yes it can be imported (`#import-sheet`) instead of, or as well as, desk entry | desk entry only |
| D3 | Receipt photo for a hand-in: required (today's rule) or optional at the desk | required |
| D4 | Who may record a hand-in: the four supervisors, or named cash-desk staff too | the four, plus signed-in staff |
| D5 | SMS receipt to the driver on each hand-in | off until answered |
| D6 | Earnings "Earned" takes every platform's fee off (changes the figure on days without a Bolt/Yango statement) | yes, as mocked up |
| D7 | Hotels: paid per booking or per invoice, and who records it | Phase 2 waits |
