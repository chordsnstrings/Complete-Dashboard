# What we actually hold, per provider — measured, not assumed

A standing reference so the same questions do not get re-measured every time
they are asked. Every figure here was taken off **production**, and each one
says the date it was taken and the endpoint it came from, because a coverage
number with no date on it is a number that will be wrong within a week.

Re-measure with:

```bash
B=https://fleet-dashboard-wpeqb.ondigitalocean.app
curl -s "$B/api/revenue?from=2026-08-01&to=2026-08-31&fleet=egari&_=$RANDOM" | jq '.platforms[]|select(.platform=="uber")'
curl -s "$B/api/settings/jobs&_=$RANDOM"   | jq '.jobs[0].progress.step'   # what a running backfill is on
curl -s "$B/api/status?_=$RANDOM"          | jq '.[]|select(.source=="uber")'
curl -s "$B/api/coverage?from=…&to=…"      # row counts and first/last per feed
```

`&_=$RANDOM` is not decoration: the API caches, and a before/after comparison
without it reads as "nothing changed".

---

## The denominator, first

Every percentage below divides by **chargeable bookings** — a booking that can
carry a fare at all, which is `completed OR already priced`. Cancellations are
excluded, because a ride nobody took has no fare and counting it as missing
coverage understated three channels at once. `chargeable_bookings` and
`uncharged_bookings` are on every `/api/revenue` platform row.

**House rule, and the reason for most of what follows:** a figure that cannot
be measured renders ABSENT WITH A REASON, never as zero — canonical in
`api/alert_coverage_sql.js`. The corollary matters just as much: a figure that
CAN be answered better must not render absent, and must not render at a
precision that destroys it.

---

## Uber

Two orgs — `ecosine` and `egari` — with separate credentials, separate supplier
sessions and separate report quotas. Almost every surprise in this file comes
from something being true of one of them and not the other.

### Per-trip fares — coverage by month

Measured 2026-09-05, `/api/revenue?fleet=…`, per calendar month, `uber` only.

| month | Ecosine priced / chargeable | Egari priced / chargeable |
|---|---|---|
| 2025-04 | 9,361 / 14,029 · 66.7% | 0 / 4,531 |
| 2025-05 | 7,696 / 12,245 · 62.9% | 0 / 5,042 |
| 2025-06 | 6,914 / 7,119 · 97.1% | 0 / 3,654 |
| 2025-07 | 6,097 / 7,002 · 87.1% | 0 / 3,035 |
| 2025-08 | 5,283 / 8,798 · 60.0% | 0 / 3,313 |
| 2025-09 | 18,195 / 18,211 · 99.9% | 0 / 7,233 |
| 2025-10 | 21,184 / 21,184 · 100% | 0 / 7,692 |
| 2025-11 | 22,113 / 22,116 · 100% | 0 / 8,420 |
| 2025-12 | 17,158 / 17,174 · 99.9% | 0 / 6,716 |
| 2026-01 | 19,777 / 19,789 · 99.9% | 0 / 7,810 |
| 2026-02 | 15,449 / 15,469 · 99.9% | 0 / 6,939 |
| 2026-03 | 3,499 / 3,499 · 100% | 0 / 1,523 |
| 2026-04 | 4,072 / 4,072 · 100% | 0 / 1,793 |
| 2026-05 | 5,743 / 5,743 · 100% | 0 / 2,719 |
| 2026-06 | 5,982 / 5,982 · 100% | 0 / 2,960 |
| 2026-07 | 6,000 / 6,000 · 100% | filling — 42.7% at 06:30 |
| 2026-08 | 7,729 / 7,736 · 99.9% | 3,503 / 3,503 · 100% |
| 31 Aug–5 Sep | 2,176 / 2,177 · 100% | 936 / 936 · 100% |

Three separate facts are in that table.

**1. Ecosine is complete for every month Uber still serves.** 99.9–100% from
September 2025 onward. The residual 0.0–0.1% is a handful of rows per month
(7 in August) that are completed and unpriced; every other unpriced row is a
cancellation, which correctly has no fare.

**2. Before ~September 2025 the coverage is partial — and Apr–Aug 2025 is a
bug, not a ceiling.** This section said the opposite until 2026-09-05 and was
wrong twice. Both errors are corrected here rather than deleted, because the
sentence they produced — *"can never be repaired"* — is the kind that stops
anybody trying again.

*Retention is ~17.6 months, not ~12.* Measured against the live backfill, not
read off a comment: `PAYMENTS_ORDER` accepts a window starting 2025-03-17 and
refuses 2025-03-16. The `~12mo` at the head of `src/sources/uber.js` is a note
somebody wrote from the documentation; the boundary above is what the server
actually does. `uberAuditTick` still verifies it nightly, walking three windows
per fleet so the whole horizon is re-checked inside a week — it was the horizon
that was mis-stated, not the audit.

*So April–August 2025 is INSIDE retention, and the gap is ours.* Those eight
payments weeks were generated successfully by Uber and we failed to download
them: `download timed out after 600s for report <uuid>`, thrown at
`src/sources/uber.js:137`. Two things make it recur rather than resolve. The
reportId is discarded inside an error string, so the generated report — which
Uber had already built and would serve — cannot be re-fetched; and the failure
is not checkpointed, so every Sunday backfill spends about 80 minutes and eight
of its three-at-a-time report slots re-failing the same eight windows. Roughly
13,800 Ecosine bookings and some AED 700k of fares are recoverable, and the
recovery is a retry that keeps the reportId, not a new entitlement.

**3. Egari had nothing before August 2026, and the reason was ours.** Egari's
reports are served — the weeks that were finally asked for came back full, and
its August went 0% → 100% in the hours a resumed backfill spent on it. Nothing
had ever asked. `collect()` ran one whole pass per org, so Egari's ~105 weekly
fare windows sat behind all of Ecosine's, at roughly a minute each plus a paced
sleep, in a worker that restarts on every deploy. Backfill job 50 died at
Ecosine week 51 and had to be resumed before Egari saw a single window.

**Fixed** by making the pass phases across the orgs and interleaving the fare
walk week by week — `fareTasks()` in `src/sources/uber.js` yields every fleet
on a week before any fleet moves to the next, so a run that is cut short leaves
both fleets the same distance back. Held down by
`test/uber_fares_interleaved.test.mjs`.

### Where each Uber figure comes from

| figure | surface | grain | horizon |
|---|---|---|---|
| trips | TRIP_ACTIVITY report | ≤31-day windows | ~17.6 months (measured) |
| per-trip fare | PAYMENTS report | whole weeks | ~17.6 months (measured) |
| driver earnings / trips / km | supplier GraphQL, daily grid | one Dubai day | **192 days**, rolling |
| earnings components (fare, fee, tips) | supplier GraphQL, weekly | whole weeks only | 192 days |
| acceptance / cancellation / rating | DRIVER_QUALITY report | whole weeks | `QUALITY_WEEK_HORIZON` = 26 |

Server limits: ≤31-day range, ≤3 concurrent reports, async generation. The
payments report has a **generation cap of its own**, separate from the
three-in-flight one — "Payment report generation limit reached" — which is why
the fare walk is weekly rather than monthly and paced with an 8s sleep (20s
after a failure).

### Uber's fare tree

Identical on two independent surfaces, which is what proves it:

```
Paid to you → Your earnings → Fare (BRANCH)      == statement `fare`
                               └─ Fare (LEAF)    == statement `little_fare`
                               └─ Surge, Wait time, Cancellation, Reservation Fee…
                            → Service fee        == exactly 25.00% of the branch
                            → Taxes              == 5% VAT on the fee
```

`PAY_COLS.fare` reads the **branch**. Verified twice: 29 trips show the service
fee at exactly 25.00% of it, and 6/6 fully-priced driver-weeks equal the
statement's `fare` line to the cent (before the fix, 5/5 equalled
`little_fare`).

### Money grains, and the trap in them

The supplier GraphQL surface reports the same money at 1, 2, 3, 4, 7 and 31-day
spans. `driver_payout_day_finest` resolves per driver-DAY and blanks the
coarser rows on days the daily grid ran. Verified against the bank: Uber
27 Jul–30 Aug moved 465,923.53 → 440,726.21 against **AED 440,445.31 actually
credited** (+0.06%). Coarse grains now 0.

Two extrapolations that look reasonable and are not:

* Scaling a partly-priced week up to 100% **overstates by ~11%** — the unpriced
  rows are cancellations, which are worth far less than a completed ride.
* Summing raw `components` over a multi-week window **over-counts by ~19%** —
  weekly statements get counted whole at the boundaries.

### The running week

Uber refuses a range whose **end is in the future** ("endDate is too late") —
not a part-week. So the current week is asked for as Monday-to-today, clamped,
and never checkpointed, on every catch-up and backfill. Effect: 10 → 2,150
priced trips within eight minutes of the deploy that landed it. Before, a
Monday trip waited until Sunday.

`weekIsClosed` compares on the **Dubai** day; `w.end < now` had been calling a
week closed from Sunday 00:00 UTC, which is 04:00 Sunday in Dubai — twenty
hours early.

---

## Other channels

| channel | fares on the trip row? | payout? | notes |
|---|---|---|---|
| Hotel (corporate) | yes, same day — 98.8% of Aug | none published | nothing takes a commission between booking and bank |
| Bolt | yes — 99.7% of chargeable Aug | **yes, per Monday** — `getPayouts` (lags days) and the balance ledger `getFleetBalanceDetails` (same day); see the trap below | figure is GROSS; the ledger does publish commission per day (`commissions_in_app`, `commissions_cash`) |
| Yango | yes — 100% | yes | earnings are NET: cash + cashless + commission (commission is negative) |
| FMS | journeys, not bookings | n/a | watches cars, does not sell rides; the second seat-sensor provider (a live seat count and a Seat Count on each journey) — judged for unauthorized trips, never a booking source |
| CABMAN | realtime GPS, 5-min poll | n/a | a live seat pad — Ecosine's login since 2026-08-21, Egari's own since 2026-10-06 (FMS is the second seat-sensor provider — see "FMS in unauthorized-trip detection") |

`COMMISSION_CHANNELS = {uber, bolt, yango, careem}` — the channels whose fares
are a gross the platform takes a cut of. `fleetIncome()` / `chooseBasis()` pick
ONE figure per platform, payout-first wherever a payout covers the window,
fares only where no payout exists.

---

## When each collector runs

| pass | schedule (UTC) | window | runs the fare walk? |
|---|---|---|---|
| incremental | every 30 min | 3 days | **no** — the payments cap would be spent on an open week |
| catch-up | 21:00 daily | 30 days | yes |
| backfill | 22:00 Sundays | whole horizon | yes |
| CABMAN tick | every 5 min | now | — |
| Uber timeline | own cron | 2 days | — |
| Uber profile | 00:20 Mondays | — | — |
| past-window audit | 01:45 daily | 3 windows/fleet | — |
| probe | 22:20 daily | — | — |
| analyst | 23:10 daily | a month | — |

So: **the last 30 days of both fleets stay current nightly**; anything older is
repaired only by the Sunday backfill. Checkpoints (`collector_checkpoint`) are
per job and per `fleet:window`, so a worker restart resumes rather than
restarting — which is what makes the backfill survivable at all.

---

## Today, live

`/api/day?day=…` carries **two** money figures for a day and they differ by an
order of magnitude — on 5 September, AED 964 and AED 9,657:

* `revenue` — the price on the bookings actually taken since midnight. A
  **measurement** of today.
* `accounted` — whose own `payout_basis` reads "a share of each weekly platform
  statement, spread evenly across the days it covers". Right for a settled day,
  a **projection** for a day three hours old: it prints the same number at
  06:00 as at 23:00.

The live band on the desktop shell and the "Today so far" card on the phone
therefore show `revenue`, with the count it covers, and link to the day page
for the accounted view with its basis stated. `/api/day` takes a day and
nothing else — no platform or fleet filter — so both surfaces say "both fleets,
every channel" rather than pretending to follow the chips.

**Three caches sit between a live figure and the truth**, and each needs a
different answer. `api()` in `api/public/data.js` is stale-while-revalidate:
it hands back the held body immediately, which is right for a page about a
window and wrong for a line stamped "as of 07:15 Dubai" — on production the
band read 56 bookings while the lede three inches below it read 68, for the
same day, in the same second.

| cache | how to pass it |
|---|---|
| the client store (`swr.js`) | pass **any** options object to `api()` — it then neither reads nor writes the store |
| the browser's HTTP cache | `cache: 'no-store'` |
| the server's response cache (`api/cache.js`) | version-keyed, re-checked every 30s — a `&t=<minute>` key costs at most one real computation a minute |

And **one today per screen**: anything that mentions the current day must read
the same object, not a second endpoint. `todayLive()` is that object.

Today's Uber fares lag its bookings, and that is a schedule rather than a hole:
the payments report is walked on the nightly catch-up and the Sunday backfill,
never on the half-hourly incremental. `FARES_LAG` in `api/public/today.js` is
the one sentence both shells say it with.

---

## What each provider does NOT give us — measured 2026-09-07

The most expensive mistakes this session were all the same shape: building on a
field a provider *appears* to offer and does not populate for this org. Every
line here is a count off production, not a reading of a doc.

| claim | measured | how |
|---|---|---|
| Uber sends a coordinate on a timeline event | **0 of 194,107** rows carry lat/lon | `/api/coverage` → `geo["timeline:uber"]`; ecosine 0/120,002, egari 0/74,105 |
| Uber sends a pickup coordinate on a trip | **0 of 315,029** | same call, `geo["trip:uber"]` |
| Bolt sends any coordinate | **0 of 48,346** — no lat/lon field exists in its payload at all | `geo["trip:bolt"]` |
| FMS sends both an address and a coordinate | **222,330 rows, 100% of both** | `geo["trip:fms"]` |
| Hotel channel | 1,763 rows, 97.3% address, 68.7% coordinate | `geo["trip:hotel"]` |

**So the trackers are the only source of position at scale.** Anything that
needs to say *where* — a wait, a driver going online, a dead zone — has to come
from `telemetry_snapshot` or FMS trips, never from Uber. `driver_timeline_event`
has `lat`/`lon` columns and the collector maps them at
`src/sources/uber_timeline.js:147`; Uber answers null every time. The repo's own
fixture agrees: `test/fixtures/uber_timeline.json` is null on all 17 events.

**FMS is a free gazetteer.** Address and coordinate on the same row means
444,660 (name, lat, lng) pairs in exactly the area this fleet works, needing no
key and no network. From a 0.27% sample: 67.6% of stationary tracker fixes have
a named point within 250 m, median nearest distance 138 m. **The honesty limit
is measured too** — of 1,200 harvested points, 628 have another named point
within 150 m and **139 of those (22.1%) carry a different name**. So roughly one
lookup in five has a rival answer, and any name shown must carry its distance or
refuse. A place name that is a guess dressed as a fact is worse than the
coordinate it replaced.

**Addresses are in the RIDER's language.** 22.0% of Uber and 17.4% of Bolt
addresses contain a non-ASCII character because the string is localised to
whoever booked. `#corridors` already pays for this: `Дубай` is a corridor
endpoint with 1,101 Bolt trips — Dubai counted twice under two spellings. Uber
and hotel use `" - "` hierarchies whose second segment is the community; Bolt
and Yango are comma-separated (537 of 1,000 Bolt addresses contain no `" - "` at
all), so one splitter cannot serve both.

**Two feeds nobody reads.** `alert` has 447,543 rows and a populated `location`
TEXT column (1,062 distinct names, from FMS "Start Location") while `alert.lat`
and `alert.lng` are written by nothing — a name with no coordinate, the mirror
image of the telemetry problem. And nothing anywhere reads
`driver_timeline_event` rows with `kind='job'`.

---

## Uber's recommendation feed is a snapshot, not a verdict

`getRecommendations` (→ `platform_recommendation`, written by
`pullRecommendations()` in `src/sources/uber_fleet.js`) is republished **during
the day, about the day in progress**. It is not a closing figure.

This cost the product its most severe finding. On 2026-09-07 the board's top
item read *"8 drivers were online but completed no trips"* at critical severity.
Against our own `trip_norm` those eight completed **71 bookings** on 6
September — 16, 14, 10, 9, 8, 6, 4 and 4 — and Uber's "13.5 hours online in
total" was **109 hours** measured. All eight were active, could earn, and were
rated 4.85–4.99 over hundreds of lifetime trips. A driver who went online at
07:49 and completed his first booking at 09:01 is "1.2 hours online, zero trips"
in an 08:01 snapshot and a full day's work by evening.

**Rule: never repeat a platform's judgement about a period without checking the
half of the answer we hold ourselves.** `platformFlags()` now cross-checks
against `trip_norm` and drops anybody who completed a booking, says how many it
dropped and why, and reports an unclosed period at warning rather than critical.
See `test/platform_flags_truth.test.mjs`.

---

## YoCharge / PowerDrive (charging) — integrated 2026-11-03 (`src/sources/yocharge.js`, FIX-STATUS YC)

The operator: "this is charging api for the complete charging system … Let's find out a way to
show charging wallet balance for the drivers that we have. the name match might be different so we
need to be very precise before we incorporate anything into production." A schema was supplied
(OpenAPI 3.0.3, 25 paths, `servers: []`) and keys (`yc-napi-…`, 47 characters — held outside the
repository, never in it). Investigated read-only: **GET requests only**.

- **The fleet's charging operator is PowerDrive, a white label of YoCharge** (portal
  `cpms.powerdrive.ae`), and it runs on **YoCharge's MENA region: `https://api.mena.yocharge.com`**,
  not the global `api.yocharge.com` — both keys were refused there ("Token does not exist."), which
  read like a dead key and was the wrong host. The host and PowerDrive's tenant `client-id` are in
  the portal's own code (its axios instance); `Authorization: Token <key>` plus that `client-id`
  answers 200. Django REST Framework; no rate-limit headers seen.
- **`GET /open/v1/users?role=END_USER`: 3,323 users** (all of PowerDrive's customers, not only
  ours). **Pages over ~50 time out** (504 at the 60-second gateway; about 0.37 s of server time per
  user), so a full read is ~84 pages of 40, about 20 minutes. No filter but name, id and a
  created-at range. Each user: `name`, `email`, `mobile_number` + `mobile_country_code`,
  `fleet_group`, `is_using_fleet_wallet`, `fleet_limit` / `fleet_limit_available` /
  `fleet_limit_used`, `vehicles`, `last_charging_session`, and `wallets[]` (`type` PERSONAL,
  `balance`, `hold_amount`, `custom_credit_limit`).
- **Currency is AED** — named on each transaction's `payment` (`/open/v1/mini-transactions/`, 415,422
  sessions across all of PowerDrive with energy, duration, payment and user). The wallet itself names
  no currency.
- **Sessions, measured 2026-11-03:** the day feed `/open/v1/mini-transactions/?start_date&end_date`
  carries every PowerDrive customer's sessions, ~470 a day. **`units_consumed` is watt-hours** —
  10,335 for a 709-second session that cost AED 12.40 before VAT, i.e. 10.3 kWh at ~AED 1.20 — and
  `duration` / `charging_duration` are seconds (equal to stop − start). One customer's whole history
  is `/v3/mini-transactions/?user_id=`: 1.2–1.5 s a customer, and only that customer's rows (three
  customers checked). PowerDrive rarely knows the car: of the 142 vehicles our fleet-group customers
  registered, 34 carried a number and 15 equalled one of our plates.
- **Our fleets are fleet groups there:** `ecofleet` 104 users, `egari` 47, `ecofleet investor fleet`
  5. A fleet-wallet driver (27 of ours) charges against `fleet_limit_available`, not their own
  balance.
- **No external id on a user** (`external_meta_data` is on transactions only), so a user is matched
  to one of our people by phone, email or name only.
- **The match, measured 2026-11-03** (our 294 people on the compliance spine, 280 with a UAE mobile,
  normalised by `src/smsala.js uaeMobile()`; 111 active — a trip in the last 8 days):
  - phone held by exactly one of our people and one user: 214; **with the names sharing at least one
    word too: 198 — 78 of the 111 active.** The 16 whose names share no word are not automatic.
  - review, distinct people: **73** (29 active) — numbers held by more than one person on either
    side (16 numbers), a person matching two users (20), email-only (31), name-only (5), and the 16
    above. Plus 31 users in our fleet groups that match none of our phones.
  - active with no trace in YoCharge at all: 4.
  - the 198's wallets: 136 non-zero, AED 22,907.30 in all; 40 of all matched slightly negative
    (lowest −48.44); 26 on the fleet wallet.
- **As built (FIX-STATUS YC).** Every customer read every six hours (`YOCHARGE_CRON`, `17 */6 * * *`
  Dubai); between those, at 03:17, 09:17, 15:17 and 21:17 (`YOCHARGE_WALLETS_CRON` =
  `17 3,9,15,21 * * *` — see the node-cron trap below; it was a stepped range first), only our
  customers' wallets are refreshed — one `GET /open/v1/users/?id=` each, which answers exactly that
  customer (1.2–1.8 s, measured 2026-11-03) — with the day's sessions, so a balance is at most ~3
  hours old. Both read with the
  key (secret) and the tenant client id stored as settings — Settings › "Charging (PowerDrive)" — and
  on demand from Settings › "Read PowerDrive charging now". **Automatic only on a unique phone with
  agreeing names** — a distinctive shared word, or the customer's name word for word one of the
  person's names; never particles or common given names alone — and a UAE mobile by its own country
  code (the conditions are in the module's header). Measured on the scratch read: 190 automatic, 77
  of the week's 111 active drivers. **Production's first read (2026-11-03, before the second
  review's tighter rule): 3,324 customers read, 306 kept, 180 automatic links, 124 suggestions to
  confirm, 25 fleet customers unplaced, AED 19,815.63 across the linked wallets (37 below zero, 23 on
  the fleet wallet).** A fold's contradictory decisions are `held` (`sql/schema_v114.sql`) until a
  person decides;
  every other possible match is a
  candidate with its reason in "Wallets to confirm" on the Charging page, confirmed or refused by a
  holder of `identity.decide` — the people who decide same-person pairs — and never by a run. A
  balance with no link renders absent with its reason, never 0. In `api/access/manifest.json` a
  balance is CASH, a phone CT (last three digits only), a review reason MRG. **A stranger is not
  kept:** every customer is read, because a link is judged against all of them, then anyone in none
  of our fleet groups, matching none of our people at any tier and with no session stored is
  deleted (`pruneStrangers`) — the count read is kept, not the rows. **Sessions:** only watched
  customers' (our fleet groups + linked), from the last day read (a missed run is caught up, up to
  31 days back) plus each watched customer's whole history once, 150 customers a run; a customer who
  stops being ours loses their sessions and is read again if they return. A charge is put on a car
  by its own plate, else the only car its linked driver drove within 12 hours of it, else the
  booking nearest its start; the basis and the person it was worked out with are stored on the row,
  so a changed link redoes it.
- **Per car, per day (CCD, 2026-12-14; `GET /api/charging/car-days`).** Computed from `charging_session` on every
  read, never stored at that grain: a charge's car follows its link, and a person can move a link weeks later.
  Measured for 1–13 December 2026:
  - 1,234 charges (kWh > 0), 924 on a car: 115 by the session's own plate, 778 by the only car driven within 12 h,
    31 by the nearest booking;
  - 282 on no car because the customer is linked to none of our people, and 28 because a linked driver drove no car;
  - 441 more sessions delivered no energy;
  - 437 charged car-days and 1,126 car-days with bookings (424 both); 102 cars took bookings, 56 had a charge put on
    them, and **47 took bookings with none**.

  So most of the gap is the links: confirming "Wallets to confirm" moves charges onto cars. Some of the rest is
  charging on another network, which PowerDrive never shows. PowerDrive never fills `soc_end` (0 of 1,234), and
  `soc_start` of 0 means "not read" (trap below).
- **How a wallet is recharged, and what we do not hold (read 2026-12-28).** The operator asked how the money gets
  in. We store each balance and each charge; **no top-up is collected**, so nothing here says who paid one or when.
  - *What the portal's public page code says* (`cpms.powerdrive.ae`, the script it sends before any sign-in; it is
    YoCharge's shared code, so it shows what the product can do, not what PowerDrive has switched on). Two ways in:
    a **recharge payment** (`type=WALLET_RECHARGE`: amount paid, credits added, Paid / Pending / Failed, an
    invoice), and a **credit typed by a portal user** ("Wallet Credit" / "Wallet Debit" with remarks; the wallet's
    history then reads "Amount credited by" and that user's name). A fleet wallet with a limit per driver is a
    third way to pay, not a way to recharge.
    **The kind of each entry is kept there:** the wallet history is filtered by `remarks` = `CREDITED_BY_ADMIN`,
    `DEBITED_BY_ADMIN`, `RECHARGE` or `TRANSACTION_PAYMENTS`, the portal's whole list. The first is the office (or
    PowerDrive), the third is a payment by card or the like. A "Wallet Top Up Report" and a "Wallet Recon Report" can be
    produced there too, by a POST, so not by us.
  - *What our own readings show.* Money in = change in balance + the charges between the two readings. Worked out
    for 25 to 28 December over the linked wallets, people with two or more wallets left out: the top-ups land in the
    drivers' OWN wallets, one by one, in round amounts. Every wallet came out round once a charge that was running
    at either reading was put on the right side of it. No fleet-wallet customer of ours charged in the last 30 days.
    So the money is per driver; whether the office or the driver paid is NOT in our data.
  - *Reads that would answer it, all GET in the portal's own code, none tried with our key:*
    `/v3/payments/?type=WALLET_RECHARGE` (with `start_date`, `end_date`), `/v3/wallet-history/?wallet_id=&user_id=`
    (with who credited it, the remarks and the closing balance) and `/v3/wallets/gross-ledger/?user_id=`. Our key
    already reads `/v3/mini-transactions/`, which proves nothing about these. The POST beside them is on the list
    below.
    `GET /api/probe/charging/recharges` asks them from the server that holds the key and answers with statuses, field
    names and counts by kind (api/probe_recharge.js; not live yet). Read its answer before writing a collector.
- **NEVER CALL** (they move money, interrupt a live charge, or may rotate the token):
  `/open/v1/payments/wallet-transaction/` (credit/debit), `/open/v1/remote-action/` and
  `/v3/transactions/{id}/stop-transaction/` (start/stop a charge), `/v3/transactions/` POST,
  `/open/v1/add-new-user/` and its `/login/` ("Login / Renew Token"), and every POST/PUT/PATCH/
  DELETE on favourite lists, support tickets and properties.

## Credentials, and what shape each one is

| credential | shape | consequence |
|---|---|---|
| Uber driver photo URL | CloudFront pre-signed, **exactly 12 h** (43,200 s, two runs agreeing to 0.1 s) | never store the URL — store the bytes. `sql/schema_v63.sql` |
| Bolt refresh token | JWT, **7-day** life (`iat`→`exp`), carries `fleet_owner_id` | a weekly human paste is a scheduled outage; check whether it rotates on use before storing one in an env var. Since 2026-11-03 a push goes out 24 h before its `exp` (api/alerts.js expiryTick) |
| Yango | park id + API key on fleet-api.yango.tech (trips, roster, cars, ledger); park id + Yandex session cookie on the console (the weekly summary only) | read the console's answer, not its status: an HTML page is Yandex's edge refusing this server before the session is read (cookie **not checked**), JSON 401 is a signed-out session, JSON 403 is the park refused. "403 with the cookie, 401 without" was read as "the cookie is accepted" until 2026-09-29 — it is two different machines answering (trap 32) |
| Uber timeline window | Uber refuses >31 days; the collector cuts at 30 | `MAX_WINDOW_DAYS` in `src/sources/uber_timeline.js` |

**Reverse geocoding** is reachable from the collector (not from Chromium):
`photon.komoot.io/reverse?lat=&lon=&lang=en` returns 200. Its `district` field
is the operator's vocabulary — "Downtown Dubai", "Dubai Marina", "Al Garhoud",
"Palm Jumeirah". **`&lang=en` is not optional**: without it every answer comes
back in Arabic. `name` is a building and is often noise ("Wmart"); `district` is
the useful field.

---

## How many cars are there? 138 — measured over all 273 plates, 2026-09-07

The operator's standing question: "the L plate can be multiple, but VIN number
is unique. We do not have 273 cars."

Every one of the 273 plates in `/api/vehicles/directory` was fetched through
`/api/vehicle/profile?plate=` and cross-referenced against its own directory
row. No sampling, no errors, 273 of 273.

| | plates | bookings | telematics journeys |
|---|---|---|---|
| **VIN, and it has worked** | **138** | 364,184 | 222,415 |
| no VIN, has old bookings | 3 | 1,052 | 0 |
| no VIN, never seen at all | **132** | 0 | 0 |

**The fleet is 138 cars.** The 132 with neither a VIN nor a single booking nor a
single telematics journey are the CABMAN phantoms recorded as C18 in
`docs/FIXLIST-2026-09-05.md` — plates that entered on three historical polls,
produced one fix each, and have been counted as live fleet ever since. The
three remaining are cars that left before Uber's vehicle profile was collected:
their last bookings are 2025-05-01, 2025-09-03 and 2025-11-09.

### The VIN does not deduplicate — it identifies

The hypothesis was that one car wears several plates and the VIN would collapse
them. It does not, on the data we hold: **138 plates carry a VIN, there are 138
distinct VINs, and not one appears on two plates.** Plate to VIN is 1:1 across
the whole covered half.

What the VIN turns out to be is an almost perfect answer to a different and
more useful question — *is this row a car at all*:

* every plate with a VIN has work (138 of 138);
* every plate with work today has a VIN;
* 132 of the 135 without one have never been seen doing anything.

So "has a VIN" is a cleaner fleet-membership test than any activity window, and
it is one a page can state in a sentence.

### Where the VIN comes from, and the half that has none

All 138 come from Uber's vehicle profile (`vehicle_profile.vin`, read through
`coalesce(v.vin, vp.vin)` at `api/vehicle_routes.js:661`). No other channel has
supplied one: the count by source platform is `{uber: 138}`. The fleet is 68
Tesla Model Y, 45 BYD Han EV, 11 Polestar 4, 10 Tesla Model 3, 2 Lexus ES and 2
Toyota Highlander.

That means VIN coverage is exactly Uber's vehicle roster. A car Uber does not
list would have no VIN and would fail the membership test above however busy it
is — worth re-measuring before the test is used to exclude anything, because
today the two sets happen to coincide and that is a fact about this fleet.

---

## One person, two rows: the phone is the join nothing uses — measured 2026-09-07

Reported from the product: "Muhammad Khalifa Afzal Khalid has uber trips, but it
doesn't show that uber is there. it only shows bolt trips."

He does have Uber trips. The roster carries both records and the same phone
number on each:

| channel | id | name |
|---|---|---|
| hotel | `67483c64055e070d79100112` | MUHAMMAD KHALIFA AFZAL KHALID |
| uber | `76ede4ae-768b-4126-804b-0b5c88043682` | Muhammad Khalid |

The Uber account carries **4,461 trips over 302 days on 8 vehicles**, statement
gross AED 38,380.87, fees AED 9,596.02, cash AED 3,895.03. The row an operator
sees for him reports **822 trips and AED 15,636**, on Bolt.

### Why the fold cannot see it

`personFold` (api/custody_sql.js) decides two records are one person from the
NAME — case, whitespace, an adjacent repeated word — and api/identity_map.js
argues at length, correctly, that it must never learn to do more. The pattern
here is that **Bolt and the hotel channel file the full legal name and Uber
files a shortened one**, with the middle (father's) name dropped:

    Zubair Khan Shaukat Ali      / Zubair Khan Ali
    Nauman Hassan Shida Muhammad / Nauman Hassan Muhammad
    Zia Ali Said Muhammad        / Zia Ali Muhammad

A subsequence rule would join those — and would also join `Muhammad Khalid` to
`Muhammad Khalid Gul`, who are two different men with 77 simultaneous trips on
two plates, refused by hand in api/identity_map.js. The name cannot settle it.
The phone can, and it is already stored on `driver_compliance` for both sides.

### The measurement

Over the 289 roster rows (`/api/compliance/drivers`, 157 Uber + 132 hotel):

| | |
|---|---|
| distinct phone numbers | 217 |
| phones on more than two rows | **0** |
| phones on two rows of the SAME platform | **0** |
| phones shared across two platforms | **72** |
| …of which the two names differ, so no name fold can reach them | **61** |
| …still rendering as two separate directory rows | **58** |
| trips sitting on the smaller row of those pairs | **13,056** |
| money likewise | **AED 393,731** |

Every phone maps to exactly one or two records, and never twice within a
channel, so on this roster the phone is a clean one-to-one cross-channel join.

### And it agrees with the refusals

Of the three pairs a human investigated and declined to merge, the phone rule
keeps two apart — `Muhammad Naeem Khan`/`Mohammad Naeem Khan` and
`Muhammad Khalid Gul`/`Muhammad Khalid` both have different numbers, which is
the whole point. The third, `Sanaullah Sher Zamin`/`Sana Ullah Sher Zamin`,
shares a phone; that entry is marked UNDECIDABLE rather than refused ("the
hotel record has 0 trips, 0 custody rows and 0 money … settled by a phone call,
not by this file"), so it is a case the register could not decide, not one it
decided against. REFUSED must still win over the rule regardless.

### What was built for it, and where it stops

`src/identity_link.js` recomputes the links on every collector run and writes
them to `driver_identity_link` (sql/schema_v65.sql) with the evidence that
decided each. It fails closed: a number on three records links nobody, and
neither does one that appears twice inside a channel — both identify a handset
rather than a person, and being wrong in that direction merges two people's
work and money, which is not a mistake a page can help a reader notice.

`api/identity_links.js` applies them at the API boundary, in this precedence:

    the register (a person checked it)  →  the roster link (a rule ran)
      →  the stored person_key  →  the folded name

A rejection recorded by an operator survives every later run, and a REFUSED
pair never enters the table at all.

**Where it stops, and this is the part a finance figure depends on:** a link
folds the driver directory and the driver pages. It does **not** move
`person_key`, which is a stored generated column over 364,015 rows built from
`api/identity_map.js`, so every rollup, statement fold and money surface still
counts the two records apart. `bin/promote-links.mjs` prints the unpromoted
links as register entries for a human to review; pasting them in and running
`bin/gen-schema-v53.mjs` is what moves the stored column. `#identity` prints
this distinction rather than implying the fold is complete, and
`/api/drivers/identity-links` marks each row `promoted` so the two kinds are
not read as one.

### The register as it stands — 2026-09-07

`api/identity_map.js` now applies **93 entries over 90 people**, from three
sweeps that are kept apart in the file because they are believable for three
different reasons:

| sweep | entries | what decided each |
|---|---|---|
| hand-checked, 2026-09-03 | 3 | shared plates, interleaved custody days, the gap between one record handing a car to the other |
| shared history, 2026-09-05 | 45 applied (+5 held back) | same cars, same days, trips interleaving **inside** the day rather than following one another |
| shared phone, 2026-09-07 | 45 | one phone number the roster filed against both records |

Twenty-six people were found by BOTH the custody sweep and the phone sweep,
independently — which is the strongest reason to believe either — and the
phone list carries only the forty-five the custody list did not already hold.
Three people are on the list twice, once from each sweep: that is one person
with three or four records, not two pairs, and `mergedIds` unions across every
entry on the key rather than taking the first (it took the first until
2026-09-07, so opening Aliyan khalil's Uber record found his Yango work and
not his Bolt standing).

**The five held back** carry a CONTRADICTION — a day on which both records
took a trip at the same time in different cars — and two of the five also
share a phone. When a shared phone and a simultaneous trip disagree, the
records stay apart: merging two humans' work and money is the mistake no page
can help a reader notice.

Measured over the 395-row directory fixture (`test/fixtures/roster_395.json`,
production on 2026-09-03): the register joins **72 groups** and takes the
distinct-people count from **395 to 322**. The other 18 people have a second
record that has never filed a trip — 56 of the register's 130 alias ids are
Bolt standings and hotel ObjectIds carrying a phone and no work — which is
precisely why no name fold could ever have reached them.

### Promoting a link — 2026-09-07

`bin/promote-links.mjs` now does the whole transcription:

    node bin/promote-links.mjs            # print the entries, change nothing
    node bin/promote-links.mjs --count    # how many are waiting
    node bin/promote-links.mjs --write    # append them and regenerate the SQL

`--write` appends to `FROM_ROSTER` and runs `bin/gen-schema-v53.mjs`. The
register's guard runs at IMPORT, so a batch that would merge a refused pair,
move a key or map one record onto two people throws there and the schema is
never regenerated. **Read the printed entries first** — the tool does the
typing, not the deciding.

Three rules it exists to get right, all of which were got wrong by hand first:

* **The survivor is the register's, not the rule's.** `identity_link.js` picks
  the fuller name, which is right when neither record is known and wrong the
  moment one of them is an entry — the rule proposed "Raja Khalil Ahmed Raja
  Nouman Khalil" as the survivor of a man the register files as "Raja Nouman
  Ahmed", which would have moved a key every stored row carries.
* **A pair somebody has ruled on is not re-raised.** `identity_link.js`
  honoured `REFUSED` and not `PENDING` — and PENDING is not "nobody has looked
  yet", it is *verified and deliberately not applied* over a simultaneous trip
  in two cars. Two of the five share a phone, so the rule proposed one of them
  (Tariq Afzal) the day the Yango roster landed. Fixed at the rule, with the
  tool as a second net.
* **It refuses to write rather than guess.** If it cannot find the end of
  `FROM_ROSTER` exactly, it exits non-zero and writes nothing.

The register went **93 entries over 90 people → 130 over 124** on 2026-09-07,
which is the 37 the Yango roster's phone numbers made reachable.

**A promotion is one-way from the links page.** Rejecting a promoted link
takes it off `#identity` and leaves the two records folded, because the fold
now lives in the stored column. Undoing one means editing
`api/identity_map.js` and re-running `bin/gen-schema-v53.mjs`.

### The limit, stated

166 of the 434 directory rows carry **no phone on any of their records** — 93
Bolt-only, 51 Uber-only (Uber accounts that appear in trips but not in the
compliance roster), 15 already spanning both — and 80,443 trips sit on them.
The phone rule is blind to every one of those. It polices the 268 rows that
carry a phone and says nothing about the rest, and a page built on it has to
say so rather than implying the roster is now clean.

Bolt has no phone in `driver_platform_state` at all; Bolt records reach Uber
transitively, because Bolt and the hotel channel file the same full name and
the existing name fold already joins those two.

### The operator's ruling on Ali Abbas Ahmed — 2026-09-29

The operator, looking at the Drivers page: **"both of them are the same
people."** Production's `/api/drivers/directory?from=2026-08-31&to=2026-09-29`,
read the same day, had him on two rows:

| row | channel | ids | trips in window | trips ever | fleet | usual car |
|---|---|---|---|---|---|---|
| "Ali Abbas Ahmed" (person 101) | uber | `9e9060e7…` | 42 | 3,516 | Egari | L25054 |
| "Ali Abbas Faiz Ahmed" (person 115) | bolt | `6623821`, `b17bcd50…` | 5 | 535 | Egari | L25054 |

The pair was **verified and held back**: the 2026-09-05 shared-history sweep
found them on one plate on 173 of the Bolt record's 239 working days (L36125,
L58905, L85082), interleaving inside the day on 144, with all 520 Bolt trips on
a plate the Uber record also held — and one contradiction, **2025-08-31**, a
single Bolt trip on another plate inside the Uber record's working span. So it
sat in `PENDING`. The ruling settles what the data could only flag.

**Two mechanisms kept him on two rows, and fixing either alone changes
nothing on the page.**

1. **The register** (`api/identity_map.js` → `person_key`, generated into
   `sql/schema_v53.sql`). Every rollup groups by the stored key, and the Bolt
   trips were stored under `ali abbas faiz ahmed`. Fixed the Sana way: the pair
   moved to the **end of `HAND_MERGES`**, dated 2026-09-29, with the sweep's
   figures and the `contradictions: ['2025-08-31']` kept, and a
   `ruling: { by, on, words, over }` naming the date it was ruled over.
   `assertRegister()` now refuses an applied entry that carries a contradiction
   without such a ruling — the `CANDIDATES` filter that used to guarantee
   "nothing applied is contradicted" does not cover `HAND_MERGES`. v53
   regenerated; the other four held-back pairs are untouched (Soaieed Alom Ali
   2025-05-03, Tariq Afzal 2026-06-10, Fayed Ali Muhammad 2025-12-21/23, Hammad
   Ahmad 2025-07-02). Register: **132 entries over 126 people, 4 held back.**
2. **The person spine** (`driver` + `driver_platform_id`, built by
   `src/persons.js`). The directory keys every placed account on
   `person:<id>`, and so do the driver page, the money ledger, the texts and
   the cash workbook. With the register joined, the spine sees one component on
   two persons — and folds them **only if neither carries a `driver_ledger` or
   `driver_ledger_audit` row**. Whether 101 or 115 carries money on production
   was not read (the one read that would say, `GET /api/person/merge`, was not
   made). So `sql/schema_v93.sql` makes the recorded merge
   `api/person_merge_routes.js` would have made, and it is correct either way:
   the person holding `9e9060e7…` survives; every other person holding
   `6623821` or `b17bcd50…` has ALL its `driver_ledger` entries, ALL its
   `driver_platform_id` rows (detached ones too — they carry the foreign key),
   its `driver_ledger_audit` rows and its `sms_outbox` rows re-pointed, its
   `cash_rule` carried where the survivor has none, one `person_merge` audit row
   written naming every id that moved with amounts, and the row deleted.
   `acct_ext_id` and `person_name` on each entry do not move — they are
   evidence. **It refuses** (a `refused` audit row, a warning, nothing moved)
   if both persons carry an opening of the same kind: `/api/ledger/exposure`
   reads the LATEST `cash_opening` per person and the driver register SUMS them,
   so two openings on one person are one lost or one doubled depending on the
   page. A no-op where the accounts are unplaced (the spine then places all
   three on one person itself) or already on one person.

Held down by `test/identity_ruling_ali_abbas.test.mjs` (52 checks, eight revert
proofs recorded in its header), plus the count moves in
`identity_register_counts`, `identity_map` and `identity_merge` (joined groups
over the 395-row fixture 74 → 75, folds 320 → 319, alias ids 168 → 170).

**What to check on production after deploy:** the same directory read should
show ONE row holding `9e9060e7…`, `6623821` and `b17bcd50…`, about 47 trips in
the window and about 4,051 ever (42 + 5, 3,516 + 535, give or take the days
since); `/api/driver/profile?id=6623821` should answer the Uber person; and the
collector log should carry either `migrated schema_v93.sql` with no
`schema_v93:` warning, or the warning, which means both rows carry an opening
and a supervisor has to resolve them and fold through `POST /api/person/merge`.
Rollups keyed on `person_key` (driver_day, rollup_person_month) converge at the
next daily full rebuild; the directory reads trips and the spine directly and
does not wait for it. *Corrected 2026-12-17: that was not true. Both tables were
upsert-only and nothing deleted a key the pass no longer wrote, so a re-keyed
person's old months stayed beside the new ones — measured that day, 172 stale
keys (1,517 rows, 93,130 bookings) in `rollup_person_month` (CAL-K2) and 2,391
stale `driver_day` rows, AED 10,863.69 counted twice in 2026 (CAL-M5). Both now
sweep what a pass did not write (written on branch
`claude/practical-galileo-p92zg8`, not yet deployed); the sentence becomes true
from the first full pass after that deploy (trap "A TABLE A ROLL-UP UPSERTS MUST
ALSO SWEEP").*

### Yango has a second door, and it does not want a cookie — measured 2026-09-07

`fleet.yango.com` is the web console and wants a Yandex session. It has
answered **403 with an HTML page from a CDN edge** since 2026-09-06 — and
every Yango *API* refusal is JSON, so the HTML is something in front of the
API, not the API. The park is provably right: `/api/fleet/ui/v1/parks/users/
profile` returns 200 and names "ECOSINE TRANSPORTS LLC". The same call
answers **401 with the cookie removed**, and from one origin that pair is
unreachable unless an edge is doing the refusing.

`https://fleet-api.yango.tech` is a **different product** — Yango's own Fleet
API, keyed rather than cookied. The `YANGO_API_KEY` we already store opens it:

| header | value |
|---|---|
| `X-API-Key` | the stored `YANGO_API_KEY` |
| `X-Client-ID` | `taxi/park/<park id>` — **this exact shape**; the bare park id and `fleet/<park id>` both get `403 invalid client id or api key` |

Measured from production, no cookie anywhere:

| path | | |
|---|---|---|
| `POST /v1/parks/driver-profiles/list` | **200** | 145 drivers |
| `POST /v1/parks/cars/list` | **200** | 104 cars, **with VINs** |
| `POST /v1/parks/orders/list` | **200** | trips, cursor-paged |
| `POST /v1/parks/transactions/list` | 404 | `path_not_found` |
| `POST /v1/parks/transactions/categories/list` | 404 | `path_not_found` |
| `POST /v1/parks/summary/drivers/list` | 404 | `path_not_found` |

`/api/probe/yango/keyapi` re-measures all of this on demand and returns the
field names two levels deep. Run it before writing any mapper.

**The shapes differ from the console's.** This host nests what
`/api/reports-api/v1/orders/list` kept flat:

| trip column | console field | key API field |
|---|---|---|
| `driver_ext_id` | `driver_id` | `driver_profile.id` |
| `driver_name` | `driver_full_name` | `driver_profile.name` (same single string, same word-order trap) |
| `plate` | `car_license_number` | `car.license` (object) — `car.callsign` is the reliable fallback |
| `pickup_addr` | `address_from` (string) | `address_from.address`, with `.lat`/`.lon` beside it |
| `dropoff_addr` | `address_to` | last of `route_points[].address` |
| `distance_km` | `mileage` (number) | `mileage` (**string**) |
| `price` | `price` (number) | `price` (**string**) |
| — | — | `events[]` = `{event_at, order_status}`, the per-order status trail |

`driver-profiles/list` gives the **decomposed** name (`driver_profile.
first_name` + `last_name`) that the word-order fix needs, plus
`driver_profile.phones[]`, `driver_profile.driver_license`,
`current_status.status`, `accounts[].balance`, and `car.vin`.

**What it is now wired to, as of 2026-09-07.** `src/sources/yango.js` reads
three surfaces from `fleet-api.yango.tech` (trips, roster, cars) and still
*asks* the console for the other two every run, so a recovery is noticed
rather than waited for. The paths live in one exported object,
`YANGO_SURFACES`, which `src/credcheck.js` imports — the two files used to
spell the same literal, and the day orders moved the check was left testing a
surface nothing collects from.

Three things the key host gives that the console never did:

* **VINs, from a second independent source.** `cars/list` returns 104 cars with
  `vin`. Until now `src/sources/uber_fleet.js` was the *only* writer of
  `vehicle_profile`, so every VIN this product holds had been checked against
  nothing.
* **The decomposed name, without a cookie.** `driver-profiles/list` gives
  `first_name` and `last_name` separately — the fix for one Yango driver
  arriving as two people — from a host that needs no session.
* **Phone numbers.** The roster pull writes `driver_compliance`, which the
  console path never did, so `src/identity_link.js` can now see Yango drivers
  at all.

**What the key API cannot replace.** The weekly per-driver aggregate
(`driver_performance`) and the payment ledger (`ledger_entry`) have no
endpoint on this host. The aggregate could be recomputed from the orders —
except that `price_platform_commission` is not in an order, so the earnings
would be **gross**, which is the exact defect
`src/sources/yango.js` was fixed for (Yango's commission is ~24%: Aliyan
Khalil, August 2026, gross 3,069.00 against -749.58). Do not synthesise it.
Those two stay absent with a reason until the console session works again.

---

## Known holes, with owners

| what | state | needs |
|---|---|---|
| Bolt Ecosine roster | `BOLT_CLIENT_ID is not entitled to company_id 142868` — the same token reads 142897 (Egari), so the secret is fine | the fleet-integration app in the Bolt portal to be granted 142868 |
| Yango Ecosine, console | `fleet.yango.com` → HTTP 403, an HTML page from a CDN edge; 401 with the cookie removed. NOT the park: `parks/users/profile` returns 200 and names the company | a session Yango's edge will accept — or nothing, for the two surfaces below |
| Yango weekly driver aggregate + payment ledger | no endpoint on `fleet-api.yango.tech` (404), and the orders carry no commission field, so recomputing them would report **gross** as net | the console session, or a Yango endpoint that has them |
| Yango trips, roster, cars | **not a hole any more** — `fleet-api.yango.tech` answers all three with the stored key and no cookie | the collector repointed at it |
| Uber fares, Apr–Aug 2025 | 60–97% — **recoverable**, and this row said "permanently" until 2026-09-05 | a retry that keeps the reportId: eight weeks Uber generated and we timed out downloading, inside retention, re-failed every Sunday because the failure is not checkpointed |
| Uber "offline payment" trips | tracked, unexplained | Uber documentation |

---

## Cars: what the register actually holds — measured 2026-09-07

`vehicle_profile`'s primary key is `(platform, vehicle_ext_id)`, with only a
non-unique index on `plate`. Two consequences, and both were live:

**One car can be several rows, and one plate several vehicle records.** Uber
files **222 vehicle_ext_ids across 138 plates**. `api/analytics_routes.js`
joined `vehicle_profile` on the normalised plate *inside* an aggregate, so
every plate with two Uber records had its trips, completed count, premium
count and kilometres **doubled** — before Yango wrote a single row. Proven by
construction in `test/vehicle_identity.test.mjs`: five trips report 10 and
100 km through the old join, 5 and 50 through the view.

**`sql/schema_v66.sql` adds the view `vehicle_plate`** — one row per plate,
every scalar the first non-null in the order uber, yango, then alphabetically,
plus `platforms` and `profile_rows`. It **coalesces rather than picks**,
because the channels are complementary: Uber has the image and the compliance
status, Yango has a VIN for cars Uber has none for. Four read routes were
repointed at it (`vehicle_routes` ×2, `cohort_routes`, `economics_routes`) and
`analytics_routes` gets a `DISTINCT ON` over it, because that join normalises
the plate and the view is keyed on the raw one.

**Read `vehicle_plate`, never `JOIN vehicle_profile ... ON plate`.** The test
finds offenders by regex across `api/*.js` rather than listing them, so a fifth
file is covered without editing it.

### The second opinion, measured on production 2026-09-07

With the Yango collector reading `fleet-api.yango.tech`, `vehicle_profile`
finally has two writers. Over all 273 plates:

| | |
|---|---|
| plates with a VIN | **138** — the figure that was established by hand, now a column |
| distinct VINs among them | **138** |
| plates with no VIN from anybody | 135 |
| VIN filed by Uber only | 51 |
| VIN filed by **both** channels | **87** |
| …of which the two channels **agree** | 46 |
| …of which they file **different** VINs | **41** |

**Do not read those 41 as 41 re-plated cars.** Yango's own VIN column is
internally inconsistent: `/api/schema/raw-fields?table=vehicle_profile&platform=yango`
reports **104 car rows carrying 58 distinct VINs**, so Yango is already
reusing a VIN across its own cars before Uber is consulted. Uber's 138 are
1:1 with their plates. So the disagreements are far more likely Yango's data
than the fleet's plates moving, and `vehicle_plate` prefers Uber's value for
exactly that reason.

The page says what is known and no more: a disputed plate is drawn as a
disagreement, with "either the plate moved between cars or one of them is
wrong, and nothing here can say which". Settling the 41 needs a third source
— the registration document — not another provider's feed.

### The claim that could not fail

"138 plates, 138 distinct VINs, not one VIN on two plates" was reported as
evidence against re-plating. It is not evidence of anything: each
`vehicle_profile` row carries one plate and one VIN, so one-to-one is
guaranteed by the primary key. The **138 VINs are real**; the *inference* was
not. What can now settle it is the second source — a car both channels file is
a car two providers name the same way — and the VIN is a column on
`/api/vehicles/directory`, with a "Cars, by VIN" tile beside the plate count
and the number of plates carrying no VIN stated rather than implied.

---

## Places: who gives a name, who gives a position — measured 2026-09-07

Nobody gives both. Counted on production through `/api/coverage`:

| dataset | rows | with a coordinate | with an address |
|---|---:|---:|---|
| `trip:uber` | 315,505 | **0** | yes, on effectively all |
| `timeline:uber` | 197,687 | **0** | n/a |
| `trip:fms` | 222,543 | **222,543 (100%)** | yes, beside every fix |
| `trip:bolt` | 48,382 | 0 | no |
| `trip:hotel` | 1,786 | 1,234 (69%) | yes |
| `trip:yango` | 50 | 11 (22%) | yes |

Two consequences, and both shape how the driver page answers "where".

**Uber's driver timeline has a `lat`/`lon` column and it is null on all 197,687
rows.** `src/sources/uber_timeline.js` asks for `rootLocation { latitude
longitude }` in the GraphQL query and Uber accepts the field without ever
filling it. So the obvious answer to "where did this person go online" — the
coordinate on the ONLINE transition — does not exist. `/api/driver/day` reads
the position from the tracker in the same car, at the fix nearest in time to
the transition, and reports how many minutes away that fix was. Beyond thirty
minutes it returns no place and says why, rather than borrowing a stale one.

**The gazetteer is the fleet's own history, not a geocoding service.** FMS is
the telematics box in these cars and it reverse-geocodes every fix it reports,
so 222,543 trips arrive with two labelled endpoints each. `src/places.js` folds
those pairs into `place_cell` (sql/schema_v67.sql): one row per ~0.5 km cell
holding the modal area name, the votes for it, and the votes cast. It covers
exactly the roads this fleet drives, and every name it returns already appears
on a trip in this database — so a place on the driver page and the same place
on the Territory tab cannot be spelled two different ways. It cannot name a
coordinate the fleet has never driven near, and it says so rather than reaching
for the nearest thing it has.

`refreshPlaceCells()` runs once per collector pass, after the pulls and before
the rollups, and rebuilds the table whole. A merge would be wrong: it cannot
express a name *losing* a vote, so an address corrected upstream would leave
the old name outvoting its own replacement for ever.

### What counts as the area in an address

Every provider returns the same dash-separated shape, most specific first,
ending in city then country. The area is the **third segment from the end**,
which is `place_area()` in sql/schema_v67.sql. Measured against real production
strings, against what the read API used to do (the second segment from the
front):

| address | third from end | second from front |
|---|---|---|
| `Cluster T - Al Thanyah Fifth - Jumeirah Lakes Towers - Dubai - UAE` | Jumeirah Lakes Towers | Al Thanyah Fifth |
| `4538+544 - Al Falak St - Al Safouh Second - Dubai Internet City - Dubai - UAE` | Dubai Internet City | **Al Falak St** — a street |
| `Sheraton Hotel, Mall of The Emirates - Level 2 - … - Al Barsha - Dubai - UAE` | Al Barsha | **Level 2** — a floor |
| `Al Thanyah Second - Dubai - United Arab Emirates` | Al Thanyah Second | **Dubai** — the emirate |

Counting from the end is also the only version that survives an address that is
not in English, and a real share of them are not:

    Boulevard Street - برج خليفة - Burj Residence Phase I & II - دبي - 阿拉伯联合酋长国

A rule that recognises "Dubai" and "United Arab Emirates" by name drops that
row entirely. Position does not care what alphabet the city is written in.

Fewer than three segments means there is no area in the string — `Mall of
Emirates Al Barsha 1 AE` arrives with no separators at all — and that is NULL,
reported as unnamed rather than guessed at.

Two corrections after the first gazetteer was built and looked at
(sql/schema_v68.sql), both found by reading the names it produced:

* **Blank segments are punctuation and are dropped before counting.** FMS emits
  runs of them, and counting from the end over the raw split walks straight
  past the community that is sitting in the string:
  `45HMWX6 - Madinat Jumeirah -  1 -  - United Arab Emirates,` resolved to
  `1` — 69 of one driver's 222 fixes on a single day.
* **A candidate carrying a digit, no lowercase letter and no space is a code,
  not a community**, and so is a bare number with or without a road letter in
  front of it. `57VWG8`, `3583+3W3`, `D71`, `E 11`, `9`. Those return NULL, so
  the observation leaves the gazetteer entirely and the *second* most voted
  name in that cell — usually a real one — wins it. A cell with no nameable
  candidate stays unnamed.

The filter is deliberately loose about what it keeps: `Sheikh Zayed Rd` is a
street rather than a community, but it is a place a person can picture, and a
true coarse answer beats no answer. Only codes and bare numbers are refused.

Measured on production 2026-09-07, the first build under the v67 rule:
**4,855 cells, 709 distinct names, 410,627 observations**, naming 221 of one
driver's 222 tracker fixes.

### Every pickup and drop-off placed — the address forms, measured 2026-11-16 (FIX-STATUS PLC)

The operator, on a driver's Territory tab where "(unparsed)" was the second-largest row (35 of ~230
pickups): "let's try figuring out how we can get as many data as possible so that unparsed doesn't
exist." `place_area()` reads one shape — Google's dash form — and each channel writes others.
Measured on production (GET `/api/trips/list`, 6,000 bookings, 9–15 Nov 2026):

| channel | pickups | read by `place_area()` | the forms it does not read |
|---|---:|---:|---|
| Uber | 5,550 | 4,547 (81.9%) | 456 Uber's ONE-LINE form, no dashes ("Al Zarouni Block A Al Muraqqabat Deira AE" — the dash form with dashes, city and country removed, "AE" appended); **401 with an EMPTY address** (~7% every day, evenly: 346 completed, 52 rider-cancelled; 124 of them have no drop-off address either); 111 mostly Arabic ("Duja Tower شارع 6 Sheikh Zayed Road AE"); 31 "Dubai - United Arab Emirates" alone; Chinese-locale strings ("阿拉伯联合酋长国迪拜酋长国", sometimes with a plus code run straight on); 2 bare plus codes ("35J6+VH - Dubai - United Arab Emirates") |
| Bolt | 199 | 23 (11.6%) | the COMMA form, "<place or street> <number>, <city>" ("Sheikh Rashid Road 137, Dubai", "Blue Bay Tower, Marasi Drive Level 8, No 807, Dubai"), a few in Arabic or Cyrillic |
| Yango | 23 | 0 | Yandex's comma hierarchy ("Shemara Tower, Jumeirah Beach Residence, Dubai Marina, Jumeirah, Dubai") |
| hotel | 228 | 227 | one bare plus code |
| (Abu Dhabi, any channel) | — | — | 14 of 11,100 endpoints: the dash form carries a zone code where Dubai carries the community ("… - Al Bateen - W44 - Abu Dhabi - …"), which `place_area()` refuses as a code |

**What each basis means** (`trip_place.<end>_basis`, src/place_resolve.js, most direct first):

* `address` — `place_area()`, exactly as before. Unchanged wherever it already worked.
* `address_name` — a name the fleet's own history already uses (place_area's answers in trip_place,
  plus every place_cell name; seen at least twice), found in the one-line or comma text: Latin script
  only, never the city/emirate/country, nearest the end, longest at the same end, "Jumeirah" only as
  a fallback. Or (rule `zone_code`) the Abu Dhabi community before the zone code. **Since the
  independent review (2026-11-16) it never returns** a road ("Sheikh Zayed Rd", "Airport Rd" — a
  name whose last word is a road word is not an area), an area's name used as a road's ("Al Safa
  Street", "Palm Jumeirah Rd 9"), a kind of place ("District", "Zone 1", "Industrial Area", "Business
  Centre"), a building or business ("Latifa Hospital", "Lake Central Tower", "… Metro Station", a
  mall), a name glued to another by a comma ("Al Mawakeb Al Garhoud, Al Garhoud"), a fragment of a
  longer known name ("Al Safa" inside "Wadi Al Safa 7"), a hotel's name ("Jumeirah Beach Hotel"), or
  the weak "Jumeirah" unless it stands alone in its part or as "Jumeirah 1/2/3" — see the trap
  "place_cell's vocabulary names roads".
* `plus_code` — an Open Location Code in the text, short codes recovered against the emirate the
  address names (Dubai otherwise), then named by a gazetteer.
* `coordinates` — the booking's own lat/lng (hotel ~69%, Yango ~22%, Bolt orders), named by a gazetteer.
* `tracker` — the car's own FMS/CABMAN fix within **5 minutes** of the request time (pickup) or the
  drop-off time (drop-off), FMS first, named by a gazetteer. Where the CAR was, not what the platform
  wrote — every surface says "placed by the car's tracker at the request time". Not asked for the
  pickup of a booking made in advance (`is_scheduled`) on a channel whose request time is when the
  booking was made — every channel but the hotel's, whose requested_at is the trip's start (review
  2026-11-16; trap "A scheduled booking's request time is not near its pickup").
* absent — `<text failure>+<position failure>`: `no_address` / `city_only` / `other_script` /
  `unknown_name`, and `no_plate` / `no_time` / `cancelled` / `scheduled` / `no_fix` / `unnamed_cell`;
  in words by `reasonText()`, e.g. "no address, and no tracker fix within 5 minutes".

**The window, measured** (GET `/api/track`, 89 plates, 8–16 Nov): FMS reports every 6.2 min at the
median (p75 7.0, p90 10.0), CABMAN every 5.0 (p90 52.7 — a parked car reports about hourly). Of the
401 empty-address Uber pickups, the car's nearest fix was within 3 min for 358, within **5 for 373
(93.0%)**, within 10 for 379; 12 were in cars with no tracker that week.

**The gazetteer that names a position** — see the trap below: `booking_cell` (the bookings' own words,
from drop-off votes) first, `place_cell` (FMS's words) second, recorded per endpoint in `named_by`.

**After, on the same sample** (the text rungs exact; the position rungs named by a booking_cell built
from the sample's own week of drop-offs plus the place_cell names production printed on 160 driver-days
— a SMALLER gazetteer than production's, so these are upper bounds on what stays unplaced):

| channel | pickups | address | address_name | plus_code | tracker | fix, cell unnamed here | not placed |
|---|---:|---:|---:|---:|---:|---:|---:|
| Uber | 5,550 | 4,547 | 436 | 5 | 499 | 21 | 42 (28 no address + no fix, 7 unknown name + no fix, 4 city only + no plate, 3 other script + no fix) |
| Bolt | 199 | 23 | 40 | 0 | 119 | 3 | 14 |
| Yango | 23 | 0 | 21 | 0 | 2 | 0 | 0 |
| hotel | 228 | 227 | 0 | 1 | 0 | 0 | 0 |

Expected still unplaced: **Uber 0.8–1.1% (from 18.1%), Bolt 7.0–8.5% (from 88.4%), Yango 0% (from 100%),
hotel 0%.** Drop-offs: Uber 97 of 5,550 not placed, 83 of them cancelled bookings that never had a
drop-off ("…, and the booking was cancelled before any drop-off"); Bolt 44 of 199, 29 cancelled.

**Revised by the independent review (2026-11-16).** The table above was measured with the matcher as
first written, which named about one in seven of its `address_name` pickups wrongly. Re-measured on
the same sample with the same vocabulary the review could rebuild (the fixture's names —
place_area over the sample plus the place_cell names — and the sample's own place_area answers),
pickups named from the address text went **Uber 440 → 392, Bolt 47 → 27, Yango 21 → 21**: 70 names
taken away (49 roads — "Sheikh Zayed Rd" 15, "Airport Rd" 13, "Sheikh Mohammed bin Rashid Boulevard"
3, "Palm Jumeirah" from "Palm Jumeirah Rd" 4, "Dubai Sports City" from "Dubai Sports City Street" 3,
and single cases; 10 "District"; 4 brand or fragment "Jumeirah"; 2 "Jumeirah Beach" from the hotel;
4 malls; 1 "Business Centre") and 4 given ("Gate 4, Dubai Hills Mall" → Dubai Hills, "DIFC District
building 5" → DIFC, "One JLT First Al Khail Street …" → JLT, "Jumeirah Beach Road Jumeirah AE" →
Jumeirah). The pickups taken away go on to the tracker rung, which had a fix within 5 minutes for
93% of the empty-address Uber pickups, so the expected unplaced share moves by about 0.1 point for
Uber (≈ 4 of 5,550) and 0.7 for Bolt (≈ 1–2 of 199) — the figures above stay the right order. The
builder's 436 / 40 used a vocabulary the review could not exactly rebuild; the 440 / 47 baseline is
the builder's matcher on the review's vocabulary.

## Driver movement surfaces — probed on production 2026-11-24 (`GET /api/probe/movement`)

Four surfaces that could tell us more about where a driver was. Each was read once, live, by the
shape-only probe (`api/probe_movement.js`). It reports counts, fill rates and spacing, and never a
coordinate, id, plate or name. Results are as measured at 12:36 UTC on deploy `70da21c`.

**FMS `GetVehicleActivity`: today only, so there is no history to backfill.**
- **Calls:** three cars per fleet, both fleets.
- **Today:** a window of yesterday→today and a 7-day window both returned exactly the same rows, all
  dated today (earliest = latest = 2026-11-24).
- **Older windows:** 90 days back and 400 days back were answered `{"error":"Authentication failed"}`
  with HTTP 200. That is FMS's refusal wording, here for a date it will not serve, not for the
  password: the same login read today a second earlier.
- **Rows:** one per segment, with `acttype` TRAVEL / IDLE / STOP. 8–24 segments per car by 16:36
  Dubai; median segment 12 min (p90 33–316, max ~250–355 for an overnight stop).
- **Fields filled 100%:** `StartTime`, `EndTime`, `Duration`, start/end lat-lon, `StartLocation` /
  `EndLocation` (named), and `distancetravelled` (median 0–2 per segment).
- **Fields filled 0%:** `Driver Name`.
- **Worth it?** Our own 6-minute FMS fixes already give this, inside custody. Collecting it would need
  a pass before midnight every day, for FMS's own segmentation and place names only. Not collected.

**Yango `/v1/parks/orders/track`: a full GPS track per order, kept at least 60 days.**
- **Calls:** POST with the key pair and body `{}` (Ecosine). Three orders from yesterday answered 200
  with 44, 50 and 47 points; one order 60 days old still answered 32 points.
- **Points:** spacing median 10–14 s (p90 37–102 s); a span of 10–26 min, which is the order itself.
- **Fields filled 100%:** `location.lat` / `location.lon`, `speed`, `direction`, `tracked_at`, and
  `order_status` per point (`driving` → `waiting` → `transporting`).
- **What it gives:** the pickup is the first `transporting` point, the drop-off the last, and the
  route lies between them. No other source has real positions for a Yango ride.
- **Status:** not collected yet. It is the best next source for Yango pickups and drop-offs; order
  ids are in `trip.external_id`.

**Bolt `getFleetStateLogs`: each driver's online state with a position, for Egari, at least 90 days back.**
- **Egari:** the last 24 h gave 170 rows for 19 drivers. A day 30 days back gave 219 rows / 21
  drivers; a day 90 days back gave 156 rows / 18 drivers. Every page was under the limit, so the
  counts are whole.
- **States:** `waiting_orders`, `inactive`, `has_order`, `busy`.
- **Fields:** `created` 100%; lat/lng 89–94%; `driver_uuid` and `vehicle_uuid` 100%; `active_order`
  (pickup and destination address) 4–6%.
- **Spacing:** one row per state change, a median of ~35–38 min apart per driver.
- **Ecosine:** refused with `{"code":503,"message":"NOT_AUTHORIZED","error_hint":"COMPANIES_NOT_ALLOWED"}`,
  as for every Ecosine Bolt call.
- **What it gives:** Bolt online and offline spells with a position, which Bolt supplies nowhere else
  we read (FIXLIST #77). Not collected yet.

**CABMAN `GetIVDData`: the device's fix is minutes old, so a faster poll buys nothing.**
- **Calls:** five, 15 s apart, both fleets: 46 Ecosine and 6 Egari vehicles, 10 and 1 moving.
- **Result:** of 44 moving-vehicle pairs, none advanced its device fix time between calls. The fix
  age of moving vehicles was 147–643 s (median ~9–10 min), rising by exactly the interval each call.
- **What it means:** CABMAN serves a position that is minutes old even for a moving car. Our 5-minute
  poll is as fine as CABMAN's data. Stored CABMAN fixes are ~5 min apart moving and ~66 min parked;
  an earlier note here that CABMAN "reports every 20 s" was wrong and is corrected.

## Traps that have cost time more than once

* **A guard mounted at a path does not guard `express.static`** (2026-12-26, AUTO-D). `app.use('/me', guard)` compares
  the address as written; `express.static` decodes it first. With the driver page switched off, `/%6de/` and six other
  spellings still served its files. A guard that must hold is mounted for every path and compares the DECODED one
  (`api/driver_door.js`).
* **From 20:00 to 24:00 UTC, Dubai is already on tomorrow** (2026-12-26, AUTO-C). Whatever takes "today" from the
  UTC clock is a day behind for those four hours: `now()::date` in SQL, `toISOString().slice(0, 10)` in a test or in
  the practice server. Days left on licences and papers, "expired", and the age of a hotel's debt were counted from
  the UTC date in five route files, so each was a day wrong every night. In SQL use
  `(now() AT TIME ZONE 'Asia/Dubai')::date`, in JS `dubaiToday()`. A suite that is green in the daytime and red at
  night, or the other way round, is this until proved otherwise. The first hours of a Dubai day have a second form
  of it: nothing has been earned yet, so "what changed today" is truly empty (`pay_pages`, `online_hours`).
* **An audit can take production down** (2026-12-25, XLS). Asking for every file over a year in the working day
  coincided with an API restart. Sweep production one or two pages at a time, with something watching
  `/api/health` `started_at` that stops the run when it changes; keep the long windows and the downloads for outside
  Dubai's working day.
* **"Pre-existing" means failing on the commit BEFORE the change, not before the last one** (2026-12-25, CLS). The
  Classic removal's baseline was the R1 commit, so three suites that failed there (page_numbers, driver_fares,
  earnings_breakdown_ui, still asking for "Net earnings" / "Riders paid") were called pre-existing — they were R1's.
  page_contract failed 8 on that baseline and 2 on the commit before R1. Take the baseline from before every
  unshipped change on the branch.
* **On Arkiv a tile that folds into the 00 verdict loses its sub-line unless the page keeps it** (2026-12-25, CLS).
  revenue.js keeps it as `p.cap.rev-dropped`; Compliance did not, and while Classic existed its tile row still
  printed the expired-record count, so nobody saw it go. Any `notRepeated` / fold must keep `.sub` under the band.
* **The first screen may not import another module, so app.js writes term names out** (2026-12-25, REV1).
  test/lazy_pages.test.mjs caps the first screen's modules; api/public/terms.js is imported by the lazy pages only, and
  test/terms.test.mjs holds app.js's literals to the same names.
* **api/access/manifest.json must be edited as text.** Re-serialising it with any JSON library reformats all ~10,000
  lines (1-space indent, key order); insert the entry by hand.
* **Tips and tolls per driver live in three different places, and nowhere for the hotel** (2026-12-24, TIPS). Uber:
  `driver_statement_day.tips` / `.salik` (daily statements; the fleet statement hides tolls in refunds_expenses).
  Bolt: `bolt_fi_order.raw->'order_price'->>'tip'` / `'toll_fee'`, outside the portal price, Egari only (Ecosine's
  orders are refused to this client). Yango: `ledger_entry` category `tip` / `card_toll_road`, per driver_profile_id —
  every transaction is stored even though `platform_account_day` keeps only daily fleet totals. Hotel: no field.
  Read them from those; never sum a platform you did not read into a nought.
* **A write that moves none of the cache's version inputs is invisible to cached reads** (2026-12-24, WTM review).
  `api/cache.js` VERSION_SQL moves on a collection run, a rollup or a card link. A ledger hand-in or a hotel payment
  moves none of them, so a page that reads its own write back (record, then redraw) got the cached answer from
  before the write. A read whose figures a desk action changes goes on `NEVER`, or VERSION_SQL learns the table.
* **`assembleDriver` answers `earned: 0` over an empty `by_platform`, and a fareless Uber booking is a key that
  pushes a line of noughts** (2026-12-24, WTM1b). Printing `earned` raw shows AED 0.00 for a driver who did not
  work. `statementState` (api/public/earnglance.js) decides: a figure only if a line carries a non-zero amount or
  the platforms published zero. The Money tab (driverledger.js) uses it too since 2026-12-24.
* **The money statement's riders paid is trip fares only**: an Uber window whose payments report has not arrived
  reads 0 while `driver_earnings_component 'fare'` holds the fare. And its `riders_paid` / `fee` are REV: a role
  without REV gets nulls plus `_withheld.REV`, and nulls summed are 0 — read `_withheld` first.
* **The Today page is at its module cap: a new module on #overview fails `lazy_pages`** (2026-12-24, WTM3). The
  test requires #overview to fetch fewer than 22 modules and it fetched 21; a lazily imported helper for the daily
  money line made 22. Bytes had room (about 27 KB under 1.3e6), modules did not — so a small first-screen
  addition goes inline in app.js, not into a new module, however lazy.
* **Three suites are red on the base by date or hour, not by a change** (2026-12-24, measured by stashing the
  change and running each). `phone_classic` (6 screens: today, money, people, people+money, driver/drv-0,
  today+sheet — byte-identity against a recording), `arkiv_fils` (#deposits: "allowing AED 5 a day for tips"), and
  `truncation` at some hours (`/api/trips/hourly` returns 14 rows and 14 is a LIMIT elsewhere). Check the base
  before chasing one of them.
* **Uber pays the FLEET weekly, on Mondays — not daily** (2026-12-24, WTM1). Every December 2026 wire, both
  fleets, landed on Mon 7, 14 and 21 Dec for the Mon–Sun week before (`settlesWeek`), and every Bolt payment on
  record (205 of 205) also fell on a Monday. What is "daily" about Uber is its per-driver `netOutstanding`
  (`driver_payout_day`) and its daily fleet statement, not the money reaching the bank. The first mock-up of Where
  the money is said "Uber, paid daily, lands 24–26 Dec"; it lands on Mon 28 Dec.
* **Uber's daily fleet statement does not chain: `opening(d+1)` is not `closing(d)`** (2026-12-24, WTM1). Over
  30 Nov → 23 Dec the jumps summed to AED 10,486.13 (ecosine) and 7,523.80 (egari), 55–1,141 a day, always
  upward for ecosine. A day is credited exactly by the TELESCOPING opening —
  `credited(d) = opening(d+1) − opening(d) − bank_transferred(d)` — whose seven days sum to the next Monday's
  opening, which is the wire (balance_delta 0 on every December wire). `closing − opening − bank` under-credits.
  Measured, with Uber's per-trip fee and the trips' own cash, 1–23 Dec closed to AED 174 of AED 699,688
  (`api/where_money_routes.js`; `test/where_money.test.mjs` §2 fails if the closing is used).
* **Three Uber cash figures, and they disagree by 5–15%** (2026-12-24, WTM1). 1–23 Dec: Uber's fleet statement
  `cash_collected` ecosine 82,276.35 / egari 33,423.87; `trip_cash` (the payments report's per-trip
  `cash_collected`) 86,259.01 / 36,123.97; `driver_statement_day.cash` 75,278.49 / 32,508.75 (filed weeks only,
  not the running week). Where the money is uses `trip_cash` for what drivers hold — it is the figure
  /api/settlement/mix calls Cash in hand — and Uber's own statement for what Uber credited; the gap lands in
  Unexplained, itemised, never hidden.
* **Nothing has ever been recorded in `driver_ledger` on production** (2026-12-24). No hand-in (`cash_deposit`),
  no starting balance (`cash_opening`), no advance: every `/api/ledger/entries?type_code=…` answers 0 people.
  The forms exist (Cash handed in, Starting balances, Advances, the phone's deposits screen). The operator's
  accounts workbook (`driver_statement_day`, `source='ledger'`) covers 2025-09-01 → 2026-08-21 only and was a
  one-off import. So "With the office" is absent with that reason and "With drivers" is AT MOST until the desk
  records hand-ins (docs/WHERE-THE-MONEY-PLAN.md, Phase 0).
* **`driver_day.money` on today — and on days still ahead — is the running week's Uber statement spread over
  seven days, not money earned that day** (2026-12-16, PUB). Measured on production before the public API shipped:
  - On 16 Dec, 34 people had money today with no trip at all.
  - Rows already stood for 17–20 Dec at AED 4,249.29 a day with nothing driven (`money_period_days` = 7).

  The week is asked Monday-to-today ("The running week" above), so that net is EARNED, only filed across the whole
  week. Two rules follow:
  - **A total counts the rows ahead of today.** Cutting all-time at today dropped up to 6/7 of the week-to-date
    net. The first cut of the public API did that; the independent review caught it.
  - **A day never reads `money`.** "Money so far today" read from `money` is a seventh of a week. Today's money is
    `driver_day.fares`, the fares actually priced so far: gross, and lagging Uber's own pricing (see "UBER
    PUBLISHES A RIDE'S FARE HOURS LATER").

  `api/public_api_routes.js` follows both, and `test/public_api.test.mjs` holds both.

  **Corrected 2026-12-17 (CAL-M1; written on branch `claude/practical-galileo-p92zg8`, NOT yet on production).**
  The premise above is wrong: the running week's net is NOT the week to date. Uber's REST payments surface answers
  only for the current payment period, and every Uber driver here is paid daily, so its net for the open week is only
  what is still unpaid since the driver's last daily payout — measured on 17 Dec, 30,609.72 over the 91 open-week
  periods against 102,396.36 of trip fare + Uber fee over 14–17 Dec (trap "UBER'S REST NET FOR THE RUNNING WEEK IS
  THE TAIL", below). Once CAL-M1 is deployed and its boot full pass has run, `driver_day` has **no rows ahead of
  today any more**, and a running-week Uber day's money is **that day's own trips** (fare + Uber's `service_fee`
  from the payments report; price alone where the report has not reached the trip), not a seventh of anything. The
  two rules then have nothing left to catch, and cost nothing to keep: a total over rows ahead of today adds zero,
  and `driver_day.fares` remains the right "so far today" figure (gross, as priced so far). Until the deploy both
  rules stand exactly as written. Readers that query `driver_statement_day` directly still see the tail rows for
  the open week (CAL-M1b, in progress on the same branch).

* **`/api/kpis`' km is every BOOKING's, cancelled ones included** (2026-12-14, TDB). It sums `distance_km` over
  `is_booking AND has_distance`, not over completed trips: in November 2026 it was 349,334 km against 345,934 km
  for completed trips alone. The chat said "km across all completed trips"; `fleet_totals` now says which it is, and
  `/api/trips/distance-bands` gives completed trips' km. *(2026-12-17, CAL-T5, on branch, not deployed: most of
  that gap was Bolt's QUOTED route on bookings that never ran — 302 rows, 2,976 km in November. `portalRow` keeps a
  distance only on a finished ride and `schema_v138` clears the 1,160 stored ones (12,638.9 km). The trap still holds
  for Uber's own cancelled bookings: 137 km on 42 of 2,395 in November.)*

* **A deploy kills the collector's run in flight, and nothing says so** (2026-12-14, CCD). A deploy restarts both
  services. `collection_run` rows are written when a run ENDS, so a run cut off leaves no row, and every "last read"
  just stays old. The PowerDrive full read starts at :17 past 00, 06, 12 and 18 Dubai (20:17, 02:17, 08:17 and 14:17
  UTC) and takes about 20 minutes. A deploy at 08:22 UTC lost one, and with it the attribution of 26,938 freshly
  re-linked charges, until `attributeSessions` was run by hand. Before deploying, look at the time, or at
  `/api/status`, for a run in progress.

* **A plug-in battery of 0% is the charger's "did not read the car"** (2026-12-14, CCD). PowerDrive's `soc_start` is
  exactly 0 on 1,161 charges since 2026-11-01 (26%), against 10–28 at each of 1% to 11%. The 0s come from seven Le
  Méridien and Local Self Storage chargers (PD-NSDC120: 249 of 957); Extra Space's PD-NSDC114 sent one in 672. Read
  it as NULL (`NULLIF(soc_start, 0)`), or a median and an "under 20%" count are wrong. A Saturday report that took it
  at face value printed a 33% median plug-in and 29 sessions under 20%; the true figures were 42% and 14, with 15 of
  92 sessions unread.

* **A tracker's age is not its clock** (2026-11-26, CSK). CABMAN reports on movement, so a parked car's last fix is
  as old as its parking. Over a whole parked fleet at night every statistic of age (median, decile, minimum) is hours,
  and three versions of the clock-skew alarm read that as skew. Only a fix NEW since the last poll says anything about
  the clock: judge those, and say nothing when there are none.

* **A roll-up rebuilt whole on every pass grows into its timeout** (2026-11-26, MEV). `money_event` deleted and
  re-inserted ~531k rows every quarter hour, regex-folding each row's `person_key` and leaving 531k dead rows. It grew
  past 120 s on production before anyone looked. A narrow pass must rewrite only its window: select the source rows by
  the column the table's period is copied from, and hold the narrow result to a whole rebuild of the same data before
  believing it. Keep one transaction, so readers never see a half-built table.

* **JIT and the identity register's CASE, and windows that read all of history on a 14-day pass** (2026-11-25, DDT).
  Any statement that folds people with `personKey()` carries a CASE of several hundred ids around two regexes. Postgres
  JIT compiles every branch of it: 7.6 s per run of the driver-day statement, more than half of a 14-day pass. Evaluated
  per row, it cost 8 s per pass over the trips. On a table that carries `person_key`, read `personKeyStored()`; through
  `trip_norm`, which cannot expose the column, join `trip` by its primary key. A window over a whole event table (the
  online spans) belongs behind a bound on a narrow pass, and the bound must be exact (`onlineSpansSql({ since })`). Before
  believing a narrow pass, hold it to a full pass on the same data, from an empty table: `driver_day` upserts and never
  deletes, so leftovers look like differences. Production cannot be EXPLAINed from here (GET-only); a local Postgres 16
  (`/usr/lib/postgresql/16/bin`, run as the `postgres` user over TCP, data outside the scratchpad, whose parent folders'
  permissions get reset) with synthetic data at the `/api/coverage` counts reproduces the plans.

* **A cache bounded by `string.length` is not bounded in bytes, and a request-path aggregate grows with the table** (2026-11-25, AUD-1/2/3).
  `.length` counts UTF-16 units; V8 holds any string containing a character above U+00FF (every Arabic
  area name, an em dash) at two bytes a unit, so a "64 MB" cap was up to 128 MB of heap on a 512 MB
  container with no `--max-old-space-size`. Measure stored answers as UTF-8 `Buffer` bytes and set a heap
  limit. **And anything that changes what a response is (string → Buffer) must be checked against every
  hook on `res.send`/`res.json`:** the access shaper shaped only strings, so Buffers went out unredacted to
  restricted readers (caught by `rls_gate`/`access_core` in CI). Separately: `/api/coverage`, `/api/ledger/exposure` and two insights were fast once and got
  slower as `trip` and `telemetry_snapshot` grew, until they ran 18–103 s or hit the 120 s timeout. A
  `GROUP BY plate` or `DISTINCT ON (plate)` over `telemetry_snapshot` sorts ~1M rows: walk the plates
  (`TELEMETRY_PLATES`) and probe each plate's newest row through an index instead. Any count over a
  whole table in a request belongs in a day roll-up, with the "latest" timestamps kept live. Gate the
  read on the time of the last FULL pass, recorded apart and fresh (under 36 h), never on
  `history_rollup_build.built_from`: that is `least()`, so one full pass sets it for good, and its
  `read_at` moves on every narrow pass. Say both times in the answer. And grep `sql/` for an index's
  columns before adding it: v27 already had `(plate, polled_at DESC)`, and v131 nearly shipped a twin.

* **FMS's speed 0 was stored as null, and a stationary-fix count is not time** (2026-11-24, MOV-1).
  `parseFloat(v.speed) || null` made every parked FMS car "no speed", so any rule of the form
  `coalesce(speed, 0) < 2` read every FMS fix with no speed — moving ones included — as stopped, and
  any rule of the form `speed IS NULL → use displacement` had to infer every FMS stop. Rows before the
  fix still carry null for 0. And never count fixes as minutes: a parked CABMAN unit reports about every
  66 min and FMS every ~6 min, so the same parked hour is 1 CABMAN fix and 10 FMS fixes. Time
  comes from the interval between two fixes of ONE tracker (`api/day_movement.js` `intervalState`),
  inside the hours the car was the driver's (custody), never from the plate-day. And every new reader of
  `telemetry_snapshot` needs `REAL_FIX` (`api/telemetry_sql.js`) and the 60 km hop rule (`HOP_KM`): the
  movement rollup shipped without them in review and one lost-lock 0,0 fix was 13,096 km.
* **The chat's stored answer is shaped AGAIN on every reload, by a different route** (2026-11-23, AG-17 review).
  A live answer streams as NDJSON and is never re-shaped; the same tables come back later through
  `GET /api/agent/state`, which the gate shapes by key name at the reader's own levels. Anything a tool was
  shown under a route's own rule (a `lift`) vanished on reload, and any key the contact dictionary did not
  know (`other_phones`) passed whole for everyone. A key that holds a contact detail goes in the DICT
  (`api/access/shape.js`), and a table that needs its route's rule carries `source` (`sourcedTables`).
  A test that calls the toolbox directly never sees the reload: seed an `agent_message` and GET the state
  through the gate (`test/agent_charging.test.mjs` §10). And the table a person sees is usually DERIVED —
  "every driver with a negative balance" is the wallet list through `summarise` — so a derived result must
  carry its input's `source` (AG-18), or the rule is lost on the most common question.
* **`people[].person_id` on /api/compliance/drivers is MRG-class, not ID** (2026-11-23, AG-15). A tool that joins a
  person's details by that id works for the Owner and fails silently for a Dispatcher, an Analyst or the Finance
  manager — the field arrives null for them and every join misses. Join by the account ids (`accounts[].driver_ext_id`,
  plain ID) first. And the person spine (src/persons.js) is cached when first built: a test that seeds
  `driver_platform_id` after the first route has read the spine gets an empty spine for the rest of the run.
* **A test with a fixed clock, over a row the database stamps with `now()`, passes only on the day it was
  written** (2026-11-23, CI on PR #46). `test/events_web.test.mjs` ran the web tier at a fixed 16 Nov while
  `logRun` (src/db.js) writes `finished_at = now()`; "once a Dubai day" compared the two and broke on 17 Nov on
  every branch. Pin the stamped row to the test's clock (or pass the clock in) — never let one side read the wall.
* **One area arrives under four names** (2026-11-16, FIX-STATUS PLC12). Google's dash-form address names a community
  officially ("Marsa Dubai", "Nakhlat Jumeira", "Hadaeq Sheikh Mohammed Bin Rashid") where riders say "Dubai Marina",
  "Palm Jumeirah", "Dubai Hills"; and Uber writes the address in the RIDER's app language, so Business Bay also
  arrives as "الخليج التجاري", "Бизнес-Бэй" and "İş Körfezi". Grouping by the raw area splits one place across rows.
  Group through `canonAreaSql()` (`src/area_alias.js`), which folds exact equivalents only — never a sub-area into its
  parent — and lower-case through it on both sides: JavaScript lower-cases "İ" to "i" plus a combining dot, the
  database by its collation, so the two would key "İş Körfezi" differently.
* **WHR's "the day is still running" is about the clock it was HANDED, not the real one** (2026-11-16, FIX-STATUS
  OVN2). `whereaboutsDay()` words a stretch after the last fix on a day that has not ended as "No fix since … — the day
  is still running", and measures the silence to the `nowMs` it is given. The overnight read hands it now held at 12:00
  on D+1 (nothing after the first fix past 12:00 is read), so every night's D+1 "had not ended": measured on production,
  a unit last heard at 22:56 on 15 Nov was told at 17:40 on the 16th that its day was still running, and a unit dark for
  23 hours could never become "silent". A caller that caps now must re-measure an after-last stretch against the real
  now (`overnightOf`, `nowMs`): past a day it is silent, short of one "has not reported since".
* **An overnight answer moves until its READ ends at 12:00, not when its window closes at 05:00** (2026-11-16, review
  FIX-STATUS OVN9). The night of D is judged on D+1 read to noon (when the car left; whether a quiet FMS unit has
  reported since), so from 05:00 to 12:00 the same car-night changes with every CABMAN/FMS tick — neither advances the
  data version. The first draft's cache rule closed at the window's end and cached an FMS car's "not known — no fix since
  22:30: the tracker has not reported since" at 06:30, still served after the unit woke at 06:40 at the same spot (true
  answer: parked, inferred). Any rule that says "never cache while it can still move" must key on the READ's end
  (`nightWindow().readToMs`), in `api/cache.js` and in the browser's copy (`api/public/overnight.js readOpen`).
* **A one-line, ellipsis-cut row loses what comes LAST — so the word the house rule requires goes first** (2026-11-16,
  review FIX-STATUS OVN12). The Activity overnight line put the basis at the end ("Parked overnight at Dubai Marina
  (22:10–07:55) — inferred: …"); at 390 px in Classic the line ended at the span, and an inferred night read exactly like
  a watched one. Now "Parked overnight (inferred) at …". A text check cannot see this (the whole sentence is in the DOM
  and in `title`); measure the word with a DOM Range: its `getBoundingClientRect().right` must be inside the line's box
  (`test/overnight_page.test.mjs` §2, §2b).
* **The Arkiv fold layer reads a line of FIGURES as an absence line if it says "No reading"** (2026-11-16, OVN). focus.js
  tests `ABSENT` (which matches "no reading", "unknown", "cannot say", "refused"…) BEFORE its "dense in numbers, keep"
  rule, so the overnight counts ("Parked, seen 10 · … · No reading 1 · On the move 4") were clamped to one line at 390
  px, and a day-page sentence holding a link was cut as a "lead". A data line that must stay whole is marked
  `data-fx="keep"` (focus.js skips an element already judged; `answerline.js` does the same), and a browser test checks
  it is not clipped — the text is still in the DOM when it is clamped, so a text check cannot see it.
* **Chromium dies with SIGTRAP when TMPDIR is a long scratchpad path** (2026-11-16). `test/arkiv_classic_frozen.test.mjs`
  launches Chromium with its profile under `$TMPDIR`; under `/tmp/claude-0/<long session path>/scratchpad/…` the
  browser exits at launch ("process did exit: exitCode=null, signal=SIGTRAP") before any route is rendered. Use a short
  directory (`TMPDIR=/tmp/ovn-mine`) for the base/working dumps.
* **The tracker's gazetteer does not speak the bookings' language** (2026-11-16, FIX-STATUS PLC).
  `place_cell` is FMS's reverse geocoder (InfoTrack); the bookings are Google's. Where a booking had
  a dash-form address AND a tracker fix within 5 min (160 production driver-days, 9–15 Nov), the
  place_cell name equalled the address's area on **29.8% of pickups and 24.6% of drop-offs** — the
  positions are right, the words differ: "Al Barsha 1" / "Al Barsha", "Za'abeel 2" / "Trade Center
  Second", "Al Garhoud" / "Dubai Int'l Airport", "260 Sheikh Zayed Rd" / "Business Bay". Naming a
  tracker position through place_cell would put a second row on every area list. `booking_cell`
  (votes: the drop-off address's area at the car's position at the drop-off time) named the pickup's
  own area on **70.3%** (2,594 of 3,691) from one week of votes; and a plus code decoded through it
  named the address's own area on **84.5%** (729 of 863 dash-form addresses that start with a code),
  0 when the position was moved 5 km. Name positions with booking_cell first.
* **Google's own dash form already splits one place under two names** (2026-11-16). On the 6,000-booking
  sample `place_area()` returns "Nakhlat Jumeira" 338 times and "Palm Jumeirah" 37 ("The Palm Jumeirah"
  5); "Marsa Dubai" 523 and "Dubai Marina" 14; "Hadaeq Sheikh Mohammed Bin Rashid" 156 and "Dubai Hills"
  10. The name matcher returns the spelling the text uses, so a one-line "… Palm Jumeirah AE" lands under
  "Palm Jumeirah", beside the dash form's "Nakhlat Jumeira". That split predates PLC and is not a matcher
  error; folding synonyms is a separate, reviewed list nobody has written yet.
* **Uber's request time is not its pickup time** (2026-11-16). TRIP_ACTIVITY carries "Trip request time"
  and "Trip drop-off time" and no pickup time, so the tracker rung reads the car at the REQUEST — on its
  way to the rider, typically a few minutes out — and says so ("at the request time"). Shifting the
  read by +2 min moved agreement with the address from 29.8% to 30.1% (place_cell names), so the
  vocabulary, not the clock, was the gap. The drop-off is read at the drop-off time, when the car is there.
* **place_cell's vocabulary names roads, buildings and fragments — a name matcher over it names them
  too** (independent review, 2026-11-16). FMS's reverse geocoder names a fix by the road it is on, and
  place_area() over 425,000 addresses has produced "District", "Zone 1", "Industrial Area", hotels,
  malls and comma-glued pairs, each seen more than twice. The PLC name matcher took every one of them
  as an area: on the 6,000-booking sample 59 of the 508 pickups it named came back as roads (49:
  "Duja Tower شارع 6 Sheikh Zayed Road AE" → "Sheikh Zayed Rd"; "Le Meridien Hotel Airport Road
  Garhoud AE" → "Airport Rd") or as "District" (10: "District 1 Al Worood 1 Street Al Thanyah AE"),
  and a handful as a fragment of a longer place ("… Wadi Al Safa 7 …" → "Al Safa", twenty kilometres away)
  or the hotel brand ("Jumeirah Emirates Towers Hotel …" → "Jumeirah"). A wrong area is worse than an
  absent one: absent goes on to the tracker, wrong stops there. A vocabulary drawn from the fleet's
  own names is not a list of areas until roads, place kinds, buildings and glued pairs are filtered
  out of it, and a match has to be checked against its neighbours (a road word after it, a longer
  known name around it). src/place_resolve.js `vocabularyName` and `matchName` hold the rules, each
  pinned on its real string in test/place_resolve.test.mjs.
* **A scheduled booking's request time is not near its pickup** (independent review, 2026-11-16).
  Bolt's requested_at is the order's `created` (src/sources/bolt_orders.js); for an on-demand ride the
  pickup follows within minutes (the sample's 27 Bolt rides with a pickup moment, ended_at −
  duration_s: median 2.3 min, max 14.8), but `is_scheduled` rides are booked hours ahead, and the car's
  tracker at the request time is wherever the car was then. The tracker rung is not asked for those
  pickups (reason `scheduled`). The hotel channel is the exception — its requested_at is the trip's
  startTime (src/sources/hotel.js), so its scheduled rides are at the pickup at that instant. Uber
  Reserve and Yango's advance orders carry no flag we store, so they cannot be told apart yet.
* **Compare a database timestamp with the database's clock** (independent review, 2026-11-16). The
  trip_places retry step skipped rows the pass had already touched by `resolved_at < <pass start>`,
  with resolved_at written by Postgres's now() and the pass start read off the worker's clock. The
  worker (an App Platform container) and the database (managed Postgres) are two machines; with the
  worker even slightly ahead, rows just re-resolved looked untouched and were picked again until the
  budget ran out — on PGlite with the worker clock an hour fast, 325 re-resolutions of 18 rows in 1.5 s.
  Take the start from `SELECT now()`.
* **The same silence means different things on the two trackers** (2026-11-16, FIX-STATUS WHR; COVERAGE "Where the car
  was, all day"). CABMAN reports about hourly while parked (97.9% of its same-spot gaps are under 67 minutes, the
  heartbeat at 65–67); FMS kept reporting every ~6–13 minutes parked (99.3% under 30). So an hour between two fixes at one
  spot is CABMAN's own rhythm — watched — and past FMS's — inferred. One "quiet after N minutes" for both would call every
  parked CABMAN hour a silence or every FMS gap normal. Use `PARKED_CADENCE_MIN` (`api/whereabouts.js`), and never call a
  gap over a day parked, whatever its two ends say: past a day a parked car and a dead unit look the same.
* **"Airport" in a booking's address is mostly NOT the airport** (2026-11-16, FIX-STATUS FLT9).
  No booking carries a coordinate, so an airport trip is found by its address text, and the
  commonest "airport" address on production is "Airport Rd - Al Garhoud - Dubai" — a road of
  warehouses and hotels. Over 17 Oct – 15 Nov the word alone matched 1,455 pickups; the strict
  rule keeps 391. "Dubai Int…" is also Internet City, International City, DIFC and a dozen
  schools; "DXB"/"DWC" alone are codes in other things (AE-DXB-YTS, DXB5, "Logistics City DWC");
  Google files the Free Zone's offices under "Dubai Int'l Airport"; "opposite to Airport Terminal
  3" is Emirates HQ. Use `api/airport_sql.js` (`airportOfSql` / `airportOfAddress`), never a
  fresh `ILIKE '%airport%'`. And in a Postgres regular expression `\b` is a BACKSPACE: a pattern
  copied from JS matches nothing there until `\b` becomes `\y` (the builder does it).
* **OpenSky's `/flights/*` 404 is an answer, and today is never there** (2026-11-16, COVERAGE
  "OpenSky Network"). Flights are published in a nightly batch after the UTC day ends, so the
  current day 404s, and a 404 is also "no flights in that interval". Read yesterday's as "not
  published yet" and retry; read an older day's as "none returned". Today's landings exist only as
  live estimates from the final approach. **The other half of the trap** (review of 2026-11-16,
  FIX-STATUS FLT-R4, FLT-R5): because the client resolves a 404, every caller must decide what
  else is NOT an answer. The live poll took a 404 as an empty sky (an unmeasured hour drawn as "0
  landings, live estimate"), and the arrivals run took a 200 that was not a list — the sign-in page
  a silent redirect lands on is text — as a day collected with 0 landings, never asked again. That
  is the FMS hole `src/http.js` already records ("asked and answered with nothing"), arriving in
  a new collector. Only a list is an arrivals answer (an empty one is read as a 404); only a 200
  with a `states` field is a live one.

* **ModelArk's built-in web search is a `/responses` tool, and 403s until the account enables
  it** (2026-11-16, FIX-STATUS EVW; "Events by web search" at the end of this file). On
  `/chat/completions` the same `tools: [{type: 'web_search'}]` is a 400 `MissingParameter
  tools.function` — it reads as a malformed function tool, not as "unsupported", and sends you
  debugging the request. On `/responses` it is 403 `AccessDenied` "you do not have access to the
  built in tool" until an account owner switches it on in the BytePlus console — the key is fine.
  And every caller of `config.analystModel` must send `thinkingSwitch`'s
  `{thinking: {type: 'disabled'}}` to ModelArk, or the model reasons for minutes: the news
  classifier was the caller that did not, until EVW.
* **`innerText` reports CSS `text-transform`, so a case-sensitive match on it fails on visible
  text** (2026-11-12, twice in one day; FIX-STATUS INT5). Arkiv sets panel headings and the phone
  card's date-and-channel line in mono capitals; `innerText` returns "DATA RETENTION" and
  "NOV 12 · HOTEL". `trips_list` failed on cards that carried their channel, and a production
  probe of `#settings` read a visible Data retention panel as missing — briefly reported as a
  regression that did not exist. Match visible text without case (`/data retention/i`), or read
  `textContent` when the question is "is it in the page" rather than "can it be seen". And a probe
  that answers in 400 ms after `domcontentloaded` has read the page before its data: wait for the
  element the claim is about.
* **A route that checks the CALLER in its handler must not be cached by address** (2026-11-12,
  review of ONE, FIX-STATUS ONE-R1). `api/cache.js` serves a hit before any handler runs, and in
  open mode the gate lets an anonymous visitor through to it. `/api/sms/log` refused visitors in
  its handler only (`signedIn()`), so once anyone signed in had opened Messages, an anonymous GET
  of the same address was handed the log — mobile numbers and texts. Third time for this class,
  after `/api/compliance/drivers` (2026-09-05) and `/api/driver/profile` (2026-09-28): a handler
  that reads `req.fm`, `isAdmin()` or any other fact about the caller goes on `NEVER` in
  `api/cache.js` or `VARIES_BY_CALLER` in `api/server.js` in the same commit. A narrowed answer
  (`_fmfleet`) is keyed by the gate and safe; a handler-side check is not.
* **A new `/api` route is three declarations, not one** (2026-11-12, FIX-STATUS UTX13–14). The
  handler; an entry in `api/access/manifest.json` (the gate denies by default: undeclared, it is
  served to anonymous visitors in open mode and refused to EVERY signed-in reader with 403
  "undeclared"); and a page that calls it or a reasoned entry in `test/endpoint_coverage.test.mjs`
  EXEMPT. The UTX branch shipped the first alone, with its own 82 checks green, while
  `access_manifest` and `endpoint_coverage` were red. Run both whenever a route is added.

* **Under Arkiv, focus.js decides what a row IS from its loose text** (2026-11-11, FIX-STATUS
  UBJ1). Text with no prose block around it (`p`, `.cap`, `.note`, `.why`…) is judged by the
  nearest div, so a list row whose only loose text was its "open ↗" link was judged as one
  paragraph and cut to one line by arkiv.css — on production, every row of a driver's day. focus.js
  now skips an element that holds blocks, but a new row built as one div of inline text would still
  be judged: give a row's text its own element, and run `bin/focus-rows-audit.mjs` after adding a
  list. A visible clamp reads as "the data is missing", not as a styling fault.

* **On the mock, a page reached by navigation can redraw forever, and a second read races it**
  (2026-11-11, FIX-STATUS UBJ6). `api()` paints from the answer it last held and fires
  `data:refreshed` when the fresh one differs; mockapi's figures move on every request, so after a
  link click every shared endpoint "differs" and the view is rebuilt every 300–500 ms. Production
  does not (the data holds still). In a test, judge the value `waitForFunction` returned — never a
  fixed sleep followed by a fresh read.

* **"Uber not collected" is a fact about the PRODUCT, not about the business** (2026-11-04).
  Before printing a month as having no Uber money, read the operator's ledger. Every weekly Uber
  wire since October 2023 is there, exact to the fils, while the product starts on 2025-04-05 and
  Uber's API no longer serves anything before about May 2025 ("Uber money before 5 Apr 2025"
  below). A two-year report went out with Dec 2024 – Mar 2025 as "Bolt only", and the operator
  had to point out what it was missing.

* **node-cron 3.0.3 reads a stepped RANGE as the multiples of the step inside it** (2026-11-04,
  FIX-STATUS YC30). `'17 3-23/6 * * *'` validates, and fires at hours 6, 12 and 18 — not 3, 9, 15
  and 21 (`node-cron/src/convert-expression` turns it into `0 17 6,12,18 …`). The PowerDrive wallet
  refresh written that way fired in the very minute of the six-hourly full read, met its busy
  flag, skipped itself silently, and did not run once on schedule in its first day. Write an
  explicit list of hours (`3,9,15,21`); `*/n` from midnight is read correctly. Check a schedule
  through `node-cron/src/time-matcher` (test/yocharge.test.mjs §9 does), not by eye.

* **A table keyed on a person id must follow person folds** (2026-11-03, FIX-STATUS YC13). Three
  paths fold `driver` rows into one and DELETE the others — `src/persons.js` (twice: the spine's
  fold every collector pass, and `foldComponent` on a #same-person confirm) and
  `api/person_merge_routes.js`. Anything that stores `driver.id` without a foreign key (by design: an
  FK would block the fold) is left pointing at a deleted id unless it is moved. `charging_link` was:
  a refusal on a folded person turned into an automatic link on the next run. Add the move to all
  three paths (`src/charging_links.js` is the pattern) whenever a new table keys on a person.

* **A working PowerDrive key reads as dead on YoCharge's global host** (2026-11-03, COVERAGE
  "YoCharge / PowerDrive"). `api.yocharge.com` answers `{"detail":"Token does not exist."}` to a
  key that works: PowerDrive's tenant lives on `api.mena.yocharge.com` and needs its `client-id`
  header beside `Authorization: Token …`. Both were found in the `cpms.powerdrive.ae` portal's own
  bundle. Before calling a YoCharge key dead, try the MENA host with the tenant id.
* **PowerDrive's `units_consumed` is watt-hours, not kWh** (2026-11-03). Read as kWh, every charge
  is a thousand times too big (a 709-second session reads 10,335 kWh). `sessionRow` divides by
  1,000; `test/yocharge.test.mjs` holds it.
* **PowerDrive's customer list times out above ~50 a page** (2026-11-03). `page_size=1000` and
  `=200` die at the host's 60-second gateway with a 504 (about 0.37 s of server time a customer).
  40 a page is safe: ~84 pages, ~20 minutes for the full 3,323 — which is why it has its own cron.

* **`jwtPayload` (src/util.js) reads the second dot-separated part of ANY
  string** (found 2026-11-03, FIX-STATUS EXP). A cookie jar whose dated token
  comes before every other dot — `sid=…; sp-jwt-session=eyJ….….…; csid=…` —
  parses as a token with an expiry. The Settings page's `expiry` and the
  expiry push both rest on it; the push now requires a JWT AS A WHOLE (three
  base64url parts, nothing else), and production's Uber jar reads `expiry:
  null` today only because another cookie's dot comes first. Before trusting
  an expiry read off a credential, check the value is a token and not a jar —
  and remember the Uber jar's dated token is not the session anyway.

* **"Cars that earned" is one figure in three places, and the per-car money
  columns are three different figures (found 2026-10-29, CLS).** The target's
  cars are plates on a booking with a fare above zero in the 7 days before
  (`revenue_target.js loadFacts`): **104** on 29 Oct. `/api/economics/assets`
  gives the same 104 only as `money > 0` (or `bookings > 0`); its `fares > 0`
  says **71** and the Vehicles directory's `revenue > 0` says **68** for the
  same week — neither is the target's grain. Measure the target's cars from
  `money`, or from `/api/target`'s own `context.cars_7_days`. A car's CLASS is
  `coalesce(vehicle, vehicle_plate)` make + model + year (the pair every
  vehicle page reads); 133 of the register's 273 plates have no make or model
  and are asked the figure for every other car — none of them earned that
  week, but a new car can arrive without one.
* **The fold layer cuts any prose line that says "no figure", "no data", "not
  measured"… to one line (`focus.js` ABSENT), before it looks for figures.**
  A line OF figures that happens to say so (the vehicle page's daily-target
  line said "no figure of its own") is clamped to "a car on an…" at 390px.
  Say it another way, or keep it out of prose.
* **`.acx-msg` (the Access pages' message line) has `flex: 1 1 220px`**: in an
  `.acx-actions` row that is its width, but placed straight in a panel body
  (a column stack) it is 220px of HEIGHT — the month-target panel carried a
  220px gap under its button for weeks. Put a message line in the row with
  its button.

* **A page's module now loads when the page opens (app.js `PAGE_OF`, FIX-STATUS
  LAZY), so a page module must not DO anything at load** — a listener, a
  global, a timer at the top of driver.js would now run only once someone
  opens a driver. `test/lazy_pages.test.mjs` §3 fails on a top-level
  statement that is not a declaration. And what the header reads before a
  page has loaded (tab names, a week, the month's workbook) goes in
  pagemeta.js, never in a page module: one constant imported from a page
  module at the top of app.js puts that whole page back in every first
  screen (§1 fails on it). And a page's module can now arrive AFTER a deploy
  in a tab opened before it: page() compares the server's `X-FM-Build` on
  the module with the one on this tab's app.js and reloads rather than run
  the two together (server.js "THE MODULE GRAPH MUST NOT RUN MIXED
  VERSIONS"). A local server that does not send the header (live-ui, the
  mock, prod-mirror) is not second-guessed, so that check is only proven on
  production.

* **A browser test never sees the Arkiv motion layer unless it asks for it.**
  index.html stamps `data-motion` only where `navigator.webdriver` is false,
  and Playwright sets it — so every existing test, screenshot and render
  audit sees the still page, and a test OF the motion passes `?motion=on`
  (remembered as `fleet.motion`; `test/arkiv_motion.test.mjs`). Two more from
  the same work (FIX-STATUS MOTION): a test that holds `/app.js` back must
  navigate with `waitUntil: 'commit'` — DOMContentLoaded waits for the
  deferred module and never fires; and a KPI tile's text is NOT its value
  for 620 ms after a page arrives (app.js `countUp`, both skins: 0, 18,714,
  39,779… on the way to 280,622), so read figures after it lands. Under the
  motion layer a redraw of the same page no longer counts up.

* **The banner's run age is the last run that DELIVERED, per fleet — and
  until 2026-10-20 it was not.** A fleet whose freshest run failed fell back
  to the source's fleet-less runs, and Bolt still has those from before its
  runs were split by fleet: the banner said Bolt Ecosine last ran "986h ago"
  the morning after it delivered 739 bookings. Without a fleet-less run, a
  fleet failing every run read 'ok' under a working credential. Never read a
  stall from "the freshest run, if it delivered". `run_age_h` = last delivery;
  `still_collecting` = the freshest run delivered (api/auth_routes.js,
  FIXLIST "The banner's clock").

* **EVERY MONEY FIGURE IS PRINTED TO THE FILS, AND THE API HAS TO SEND THE
  FILS.** The operator ruled on 2026-09-23 that money is precise everywhere
  (AED 1,275.14), in both skins. Five things follow, and each has already
  caught somebody:
  1. `money(x, 'AED', 0)` no longer means whole dirhams. The third argument
     is ignored, on purpose. Do not build `'AED ' + fmt(x)` or
     `` `AED ${fmt(x)}` ``: `fmt()` drops decimals. Use `money()`, or `fils()`
     for a figure whose currency is already printed beside it.
     `test/money_precise.test.mjs` scans every page for the hand-built form.
  2. A `round(sum(price)::numeric, 0)` in SQL, or `round(v, 0)` in a route,
     throws the fils away before any page can print them. The page then
     prints ".00" on a figure that had fils, which claims a precision that
     was thrown away. The same test scans `api/*.js` for money columns
     rounded to the dirham.
  3. **`money(0)` is now "AED 0.00".** A guard that hunts for a bare
     "AED 0" (`/AED\s0(?![.,]?\d)/`) no longer sees it. The
     `driver_empty_window_page` guards were widened. Any new "no nought
     here" guard has to match "AED 0.00" as well.
  4. Money in a sentence the SERVER writes goes through `src/util.js`
     `aedText`. It prints exactly what `money()` prints, and absent is
     `null`. `api/server.js` imports it, so `test/mount.mjs` injects it.
  5. Width. "AED 257,122.00" is 14 characters, which is over `KPI_ONE_LINE`
     (12), so most money tiles take `.long`. That lets the value wrap and
     drops it one font step, and it is deliberate. On the phone, `m/ui.js`
     `row()` lets a row's sub-line wrap when its figure is over 11
     characters. Without that, #payouts lost the end of "settles Aug 31–Sep 6"
     by 5px at 390px.

* **`--ink-2` MEANS TWO THINGS, AND ONLY ONE OF THEM IS STILL IN THE
  CODE.** The old skin's `--ink-2` (#5b6165) was SECONDARY TEXT. Arkiv's
  (#2E2E31) is near-black EMPHASIS. STEP 0 of the reskin (2026-09-23) renamed
  every old use: old `--ink-3` → `--grey`, old `--ink-2` → `--grey-strong`.
  Only then was `--ink-2` declared, as Arkiv's value, under
  `:root[data-skin="arkiv"]`. So a `var(--ink-2)` written from memory, or
  merged in from a branch cut before the rename, is undefined in the old skin
  and near-black under the new one. A `var(--ink-3)` is undefined everywhere.
  `test/tokens.test.mjs` §4 names the file. Secondary text is
  `--grey-strong`, and dim labels are `--grey`.

* **AN UNDEFINED CUSTOM PROPERTY FAILS SILENTLY, AND IT TAKES THE WHOLE
  DECLARATION WITH IT.** `border:1px solid var(--line)` with `--line`
  declared nowhere is invalid at computed-value time. The border becomes
  `none`, not a default grey, and nothing logs it. The money form ran like
  that on `--card`, `--line`, `--sunken`, `--muted` and `--bad` (24 rules)
  until 2026-09-23. `test/tokens.test.mjs` §6 now resolves every `var()` and
  every quoted `'--token'` in app.css, m.css and the JS against a
  declaration. A name built at run time (`var(--s${i})`) is skipped: keep
  those few.

* **ARKIV COLOUR VALUES GO IN `api/public/tokens.js`, NEVER IN app.css BY
  HAND.** The block between `BEGIN/END GENERATED TOKENS` is written by
  `node bin/gen-tokens-css.mjs`, and the test fails on a byte of drift. It
  is scoped to `:root[data-skin="arkiv"]`. Five of its names (`--paper`,
  `--paper-2`, `--ink`, `--grey` and the six `--c-*`) are also names the old
  skin paints with its own values. Written under a bare `:root`, they would
  repaint production on the next deploy.

* **`sw.js` `SHELL_FILES` IS A HAND LIST, AND IT HAD FALLEN THREE MODULES
  BEHIND.** `m/screens.js` imports `../deposit_core.js`, `../today.js` and
  `../onlinetime.js`, and none of them was precached. A cold offline open
  therefore failed the phone's whole screen module. This was found by walking
  the import graph on 2026-09-23. `test/tokens.test.mjs` §8 now walks the
  static imports from `/m/app.js`, so adding an import to a phone module
  means adding its file to the list.

* **THE ARKIV SKIN IS A SECOND STYLESHEET, AND FOUR THINGS ABOUT IT BITE.**
  STEP 1 of the reskin (2026-09-23) put the new look in `api/public/arkiv.css`,
  loaded only under `?skin=arkiv` (remembered as `fleet.skin`). Each of these
  was found by measuring, and `test/arkiv_skin.test.mjs` now holds it:
  1. **It must load AFTER app.css, and the parser must insert it.** The old
     dark blocks and the skin's re-pointing are all `(0,2,0)`, so ORDER is
     what decides. With the `<link>` before app.css, the OS-dark reader got
     the old dark `--surface` (#1c2024) under the new skin. A `<link>` that a
     script APPENDS does not block the first paint, so the old skin flashes
     first. `index.html` therefore `document.write`s it straight after
     app.css. The test reads `renderBlockingStatus`, which says `blocking`.
  2. **Every old colour name needs a new value, or its old DARK value shows
     through.** The generated block only covers the names Arkiv shares with
     the old skin. arkiv.css re-points the rest (`--surface*`, `--rule*`,
     `--accent*`, severity, `--s1..--s8`, `--b100..--b700`). The test finds
     every name the old skin paints with a hex. It fails on any that is
     neither generated nor re-pointed, and it resolves all 41 in three theme
     states.
  3. **The prefix makes a rule `(0,2,0)` heavier, which is a weight, not a
     guarantee.** A rule elsewhere that is heavier still wins. Examples:
     app.css's dark-theme `.domb-seg.ch-uber` at `(0,4,0)` put ink on Uber
     blue until it was named per class. `.tcards … tr:nth-child(even) td
     {background:none}` at `(0,3,4)` is a SHORTHAND, and it wiped a
     background-image dot off every other phone card. Zen's `.topbar h1`
     is the same weight as the skin's, so the skin's rule came later and
     undid the smaller zen title. Write the heavier selector, check it in a
     browser, and never solve it with `!important`, except against an INLINE
     style, which no selector can beat. The skin has two such cases:
     #freshness's `color:var(--warn)` and #unit's map bleed
     `margin:0 -18px`. The bleed was written for a panel with 20px of
     padding. A ruled panel has none, so render-audit reported `panel
     mapwrap +18px`.
  4. **Class names collide with the mockups' AND with each other.** Never
     paste b.css or viz.css: their `.cap` is 9.5px mono capitals, and here it
     is the caption sentence on 332 call sites. Inside the live code too,
     `class="btn sec"` (the "secondary" button on #settings) also matches
     `.sec`, the mono section label, whose `margin:6px 0 -6px` drops the
     button 6px below its neighbour. The old skin has always drawn it that
     way. The skin resets it.

* **A TEST THAT BOOTS index.html AND RENDERS A PAGE INTO A PROBE RACES THE
  SHELL.** index.html starts the whole app. app.js's `render()` begins with
  data.js `newRender()`, and a page module drops any answer that arrives after
  the generation it captured has moved on (`alive(gen)`, the stale-render
  guard). If the shell's first render lands after the probe has painted, the
  probe's later fetches are treated as abandoned. `payout_page_reconcile` §3
  sat on "Asking Uber…" and timed out on every run from the reskin's STEP 0
  (25734ca) on. That commit made ui.js import tokens.js, one more module on
  the shell's path, so the shell started later. The same file passed at
  e98d5f4. The product was never affected. Wait for `#nav a`, which renders
  in the same tick as `newRender()`, before rendering a probe. Found and fixed
  2026-09-23 in STEP 1's full-suite run.

* **A STICKY FIRST COLUMN HIDES ROW RULES IN THE COLLAPSED-BORDER MODEL.** With
  `border-collapse:collapse`, a row rule belongs to the table, and a
  `position:sticky` cell with an opaque ground paints over it. On #hr-roster
  at 1440, where rows are 122.95px tall, every other row lost its rule under
  the pinned column. The old skin's zebra stripes had always hidden this.
  The Arkiv skin draws no stripes, so it uses `border-collapse:separate;
  border-spacing:0`, where each cell paints its own bottom border. Nothing in
  either stylesheet borders a `<tr>`, and that is the one thing the separate
  model drops.

* **CHROMIUM FLOORS A BORDER ABOVE 1px TO WHOLE CSS PIXELS.** The mockups'
  section rule is `1.5px solid ink`. In Chromium it computes and draws as
  1px at a device scale of 1 and also of 2 (measured). The rule stays at
  1.5px because that is the design, and Safari and Firefox on a retina screen
  draw it. A test that asserts `1.5px` from `getComputedStyle` will fail in
  Chromium for this reason alone. Assert the declaration and accept 1px.

* **A FULL-PAGE SCREENSHOT IS NOT DETERMINISTIC UNDER A STICKY HEADER.** When
  STEP 0 had to show "pixel-identical", two captures of the UNCHANGED tree
  differed by up to 7,325 pixels. Most of that was the sticky topbar, which
  was drawn at varying offsets. A blinking caret added more. Pin every
  `position:sticky` element to `relative` for the capture, hide the caret,
  freeze the clock (`ctx.clock.install`), and serve every `/api/` response
  from one recorded fixture. Then shoot the unchanged tree twice, to measure
  the noise that is left, before blaming a change. The harness is in
  FIX-STATUS ("Arkiv reskin, STEP 0").

* **THE ARKIV DARK SET IS A SOLVE, AND FIVE THINGS ABOUT IT BITE.** Ruling 3
  (2026-09-23) asked for a dark mode for the new UI. The values are in
  `api/public/tokens.js` ("THE DARK SET"), the evidence in
  `docs/ARKIV-DARK.md`, and `test/tokens.test.mjs` §9 fails when a value drops
  under its gate. What was found by measuring:
  1. **The light colours cannot be reused on dark.** CABMAN `#6B259F` and the
     negative `#961111` both measure about 2.15:1 on the dark paper, under the
     3:1 a mark needs. Every dark value was solved against the dataviz
     validator's gates, with the hue held within 3° of light so a channel
     stays the same channel.
  2. **The semantics colour text, and that costs one pair.** Text needs 4.5:1,
     which on `#111113` puts both semantics at the top of the dark band. That
     is where Hotel's gold sits under deuteranopia, so Hotel × negative is CVD
     7.0 in dark (8.8 in light). It is legal only because every semantic
     carries its glyph and sign and every Hotel mark is directly labelled.
     `lintTokens()` holds it at 7.0 as a ratchet. Do not "soften" the red or
     move the positive back to the light hue: at 154° the pair itself falls
     to 6.8.
  3. **Paper and ink swap lightness, so "paper text on this fill" is true in
     one theme only.** The dominance bar's channel labels are tokens,
     `--on-c-<channel>`, measured per theme in tokens.js `ON_CHANNEL`. The
     neutral slots (`--s*`, `--b*`) keep their names because the graphite ramp
     flips with the paper. A new rule that picks paper or ink for a coloured
     fill needs the same treatment, or it fails in dark (Uber went to 3.31:1
     under paper text when this was reverted).
  4. **Dark values go in tokens.js, never in an arkiv.css dark selector.** The
     generator writes them under the old skin's own theme mechanism, at
     (0,3,0): `@media (prefers-color-scheme: dark)` around
     `:root[data-skin="arkiv"]:not([data-theme="light"])`, and
     `:root[data-skin="arkiv"][data-theme="dark"]`. arkiv.css names tokens
     only, so one rule draws both themes. The `:not()` guard is what lets a
     reader who chose light keep it on a dark OS. `test/arkiv_skin.test.mjs`
     §2 checks all four states in a browser.
  5. **The desktop build stamped the stored theme only after app.js ran.**
     The pre-paint script in index.html stamped `data-theme` for the phone
     only. app.js is a module that script appends, so it runs after the first
     paint, and a reader who had chosen dark on a light OS got a white frame
     first on every load (in either skin). Both builds now stamp it before the
     first paint. `test/arkiv_skin.test.mjs` refuses `/app.js` and checks the
     attribute is still there.

* **A CHART'S FORM IS A TOKEN — READ IT, NEVER THE SKIN, AND NEVER NAME A
  TREATMENT IN A LITERAL.** (Reskin STEP 2, 2026-09-23.) One `charts.js` draws
  both skins until the flip. Colour follows the skin through `var()`; FORM
  (which element a mark is, its thickness, whether a missing day is a hatch or
  an outline) is chosen by `markForm()`, which reads the `--mk-*` tokens: the
  old skin's in app.css's `:root`, SPEC's in the generated Arkiv block
  (tokens.js `MARK`). What cost time, or would have:
  1. **A caption that names a treatment must ask `drawnAs(kind)`.** #forecast
     printed "Hatched bars are forecast" over solid bars for as long as the
     page has existed; nothing checked the sentence against the drawing. Under
     two skins the same sentence is true in one and false in the other, so a
     literal "hatched" / "hollow" / "outlined" in a caption is a bug.
  2. **Change the old skin's `--mk-*` and production moves.** They are today's
     forms, value for value (`fit 0, max 96, end 3, base 3, gap 0, steps 7,
     hatch / hollow / solid`), and `test/chart_marks.test.mjs` pins them.
     With no stylesheet at all `markForm()` falls back to the same values.
  3. **`var()` works in an SVG presentation attribute, fallback included**
     (`fill="var(--a, var(--b))"`, `stroke-opacity="var(--hatch-a)"`),
     measured in this Chromium. The hatch pattern relies on it for its theme
     opacity, so the dark hatch follows the theme toggle without a redraw.
  4. **A panel screenshot taken with the page scrolled has the sticky title
     bar painted over it.** It hid the lower 70px of #forecast's chart and
     read as missing bars. Pin sticky elements in flow before an element
     capture (the pixel harness already did; the one-off shot script did not).
  5. **The swap is not two words, it is three marks.** Under SPEC §5 an
     OUTLINE means "not measured" and a HATCH means "still being measured /
     projected" — the old skin used them the other way round. So everything
     the old skin drew as an outline had to be re-examined, not only the two
     marks the plan named: gapBars' second measure BEHIND a bar (telematics
     journeys, occupancy intervals, a driver's fleet median) was an outline,
     which under Arkiv would have said those counts were missing. It is a
     WASH there (`--mk-behind`), and the driver Record's captions ("the
     outline behind each bar") ask `drawnNoun('behind')`. A new mark drawn
     as an outline under Arkiv is a claim that the thing is not measured.
  6. **A chart drawn before its panel is on the page is drawn at 720 units.**
     `chartBox()` measures the host; a host not yet appended (or inside a
     `display:none` tab) measures 0 and gets the fallback, which CSS then
     stretches — #payouts' ticks painted at 1.5× and ran together. Under
     Arkiv (`--mk-fit:1`) barChart and gapBars redraw once the host has a
     width; in the old skin the fix is to append the panel before drawing,
     which is a page change for the page phase.
  7. **A key must name the token its bars are drawn with, and a chart's
     default is now a JOB token.** hbars draws unnamed bars in `--mk-fill`
     and deductions in `--mk-neg` (the old skin: `--b400` / `--s2`; Arkiv:
     ink / grey). Five callers wrote their own key over the default bars as
     `['--b400', 'added'], ['--s2', 'deducted']` — identical in the old skin,
     and graphite beside ink bars under Arkiv. A new key over default bars
     names the job tokens; `test/chart_marks.test.mjs` scans for it.
  8. **A sentence that names a SHADE is false in one theme.** The sequential
     ramp keeps its meaning by flipping its anchor with the paper, so in dark
     mode the busiest cell is the LIGHTEST, in both skins. "Darker = busier"
     (three captions) was true for light readers only. Say "the stronger the
     shade"; never "darker", "lighter" or "pale" about a ramp.
  9. **Never hand the heatmap a nought for an hour nobody measured.** It
     tells no reading (`trips` null or absent) from a measured zero, and
     under Arkiv draws them differently (the outline, and an empty cell).
     `?? 0` and `Number(null)` turned the first into the second on #capacity
     and #optimise. Pass null, and `gapLabel` with the true reason.

* **#view IS A NEW ELEMENT ON EVERY RENDER, AND WHICH PAGE IS BUILT IS A
  TOKEN.** (Reskin STEP 3, 2026-09-23.) What cost time, or would have:
  1. **Never cache `$('#view')`.** `render()` used to empty the one #view and
     hand it to the next page, so a page the reader had left, still awaiting a
     fetch, appended into the page they moved to (measured on the mock:
     #supply held on `/api/supply/balance`, the reader goes to #settings, and
     #settings grows #supply's closing paragraph). Only six modules checked
     `alive(gen)`. `render()` now REPLACES #view with an empty copy of itself
     (`freshView()`), so a stale render writes into a detached node. That
     covers what a view does to its own `root`; anything a module does
     OUTSIDE its root after an await — `location.hash`, a scroll,
     `document.getElementById`, the shell — still needs `alive(gen)`.
     `test/page_contract.test.mjs` §4.
  2. **Under the Arkiv skin the provenance line is in `#pageFoot`, not in
     #view.** `stampSource()` hands `.srcline` to `pageFoot()` when
     `contract()` is true (the footer's basis paragraph, above the principle
     line). A test or tool that looks for `#view .srcline` under the skin
     finds nothing; `document.querySelector('.srcline')` still does. The
     footer's basis and colophon are cleared on every render.
  3. **Which DOM a page builds is `contract()`, which reads `--pg-contract`**
     (app.css 0, arkiv.css 1) — the chart form's pattern. Never branch on
     `dataset.skin` (`test/arkiv_skin.test.mjs` fails on it).
  4. **`highlight()` wraps the figure's children in one `span.hl`.** Setting
     `textContent` on the figure afterwards removes the highlight, and
     app.js `countUp()` leaves a composed value alone, so a highlighted hero
     does not count up. The budget (3 a page, 1 a band, never in an svg,
     a tbody or an absent figure) is enforced by `highlight()` and checked
     after the fact by render-audit's `highlight-budget`.
  5. **tokens.js `semanticOf()` returns ▲ for every "better"** — including a
     FALL in cancellations. SPEC L3 wants a green ▼ there: the colour follows
     the meaning, the arrow the arithmetic. `ui.js delta()` takes only the
     colour and the word from `semanticOf()`; never print its `glyph`.
  6. **`/api/compare/period` answers a channel filter with a 400** (driver_day
     has no platform column). #overview used to swallow it into `null` and
     print no change; under the contract every delta says why instead. Ask
     for it only on a calendar period with no channel filter.
  7. **`grid-column: span 2` reads back as `gridColumnStart: "span 2"`,
     `gridColumnEnd: "auto"`.** A test that checks the end sees "auto" and
     calls the hero one column wide.
  8. **render-audit's colour checks run only where `--pg-contract` is 1.**
     `highlight-budget`, `grey2-text`, `off-token-colour` and
     `semantic-no-glyph` are SPEC §3A's scripted checks; the old skin predates
     the law. Run them with `SKIN=arkiv`. Their first finding on production
     data was #insights' impact figures in the negative red with no ▼ and no
     sign (14 of them), which the page phase converts.

* **UNDER THE ARKIV SKIN THE SHELL'S NODES HAVE MOVED, AND A TOKEN READ AT
  BOOT CAN BE THE OLD SKIN'S.** (Reskin STEP 4, 2026-09-23.) What cost time, or
  would have:
  1. **app.js can run before arkiv.css has loaded.** index.html appends app.js
     as a module FROM A SCRIPT, and a script-inserted module runs when its
     import graph has arrived — nothing orders it after the parser-inserted
     `<link>`s below that script. Measured with arkiv.css held back 1.5s: the
     first render read `--pg-shell` AND STEP 3's `--pg-contract` as 0, built
     the old shell and the classic #overview under the new stylesheet, and
     nothing re-rendered when the sheet landed. The boot now waits
     (`shell.js whenStyled()`); anything else that reads a token at module
     load, before the first render, must wait the same way.
     Since item 7's fix the browser orders it first (a deferred module does
     not run while a parser-inserted stylesheet is loading), and the wait is
     the second line.
  2. **Never give `#app` a `display` under the skin.**
     `:root[data-skin="arkiv"] #app` is (1,2,0) and outranks m.css's
     `html[data-ui=phone] #app{display:none}` at (1,1,1): one `display:block`
     drew the whole desktop shell above the phone app (page_contract §5b
     caught it). Change the grid's tracks, not its display.
  3. **Select the shell by id, never by where it sits.** #filters is inside
     `.topbar` only in the old skin; under Arkiv it is the control bar after
     the banner, #themeBtn is inside it, and #nav / #settingsLink /
     #freshness are in `#secRow`. `.sectabs` and `.topbar` no longer stick —
     #filters does. app.css's 820px rail rules (`#nav{order:3}`, pill
     backgrounds) still match #nav in its new row: `order:3` put Set up
     before Today at 390px until arkiv.css stated `order:0`.
  4. **`#app` is invisible under the skin until `buildShell()` has run**
     (`#app:not(.ak-shell){visibility:hidden}`, so the old rail is never
     painted restyled and then torn down). A harness that loads arkiv.css
     without app.js, or a Playwright `waitForSelector` (default: visible) on
     anything in #app when the shell never built, sees a blank page and
     times out — that IS the failure, not a flaky wait.
  5. **`#nav a` textContent includes the hidden icon** ("◉Today"). Read
     `#nav a .lb`.
  6. **Two rules at equal weight: the later wins.** The livebar's
     `.ak-shell .todaynow:not([hidden]){display:block}` beat zen's hide until
     the zen rule named the same `:not([hidden])` and came after it.
  7. **An inline `<script>` after a stylesheet holds `<body>` back until
     the stylesheet has loaded, and a module APPENDED from script does not
     wait for `<body>`.** STEP 1's `document.write` of arkiv.css is such a
     script (in both skins: the `if` is inside it), and index.html appended
     /app.js and /m/app.js — so with app.css slow, both builds ran before
     #app / #m existed and threw on their first line that touches the DOM:
     a blank page. It showed up as ONE phone check in `charging_page`
     failing in a loaded full run and passing alone — a flake is worth
     reproducing before it is dismissed. index.html now has the parser write
     the module in (deferred: downloads at once, runs after the parse and
     after the parser's stylesheets). Never go back to `appendChild` for
     the module; `test/boot_order.test.mjs` holds it with app.css held
     back 2s.
  `test/arkiv_shell.test.mjs` holds items 1-6, `test/boot_order.test.mjs`
  item 7.

* **FMS FILES EACH JOURNEY TWICE, AND BOTH ROWS STAY.** `GetTripPassenger`
  serves a PROVISIONAL record of a ride within minutes of it — a whole-number
  distance and a start a few minutes late — and hours later the FINAL record:
  the true start and a decimal distance. The collector keys a journey on
  `plate|start` (src/sources/fms.js `fmsTripRows`), so the two are two rows and
  nothing removes the first. Measured on production 2026-09-23: **0 overlapping
  journeys on any day up to 2026-08-20; from 2026-08-21 — the day live
  collection began — about a third of each day's records overlap another on the
  same car** (151 of 457 that day, 365 of 955 on 2026-09-22), tracking the
  day's whole-km records almost exactly; 8,207 of the 22,874 records since
  2026-08-21. Of 2,058 overlapping pairs, 2,032 are one whole-km against one
  decimal record, 26 two whole-km, **none two decimal**. Of 79 pairs checked row
  by row, the record first stored later is the decimal one in 74 (whole-km in
  0), first seen a median 13.6 h after the provisional one. `Slno` is a row
  number within one answer, not an id. **Anything that counts FMS journeys
  counts about a third of recent rides twice** — including the "723 + 700
  unbooked FMS journeys in 30 days" upper bound above. The reconciler treats
  journeys that overlap on one car as one ride built from the record first
  stored last (`journeySegments()`); `trip` itself is untouched. Whether FMS
  still serves the provisional record after the final exists is not known from
  here — the collector keeps both either way.

* **A 2-MINUTE POLL IS NOT A 2-MINUTE SERIES.** FMS live rows are keyed on
  FMS's own tracktime, which advances about every 6 minutes, so the stored
  series is ~6-minutely and each row carries the seat count of the LAST poll
  that saw that tracktime. Reason about thresholds from the stored gaps, not
  from the cron.

* **A TOTAL OVER SEGMENTS COUNTS ONE RIDE TWO OR THREE TIMES.** Since FMS
  became a seat-sensor provider, one ride on an FMS car is normally two
  segments (live count and journey), three on the two cars with both trackers.
  `count(*)` over `occupancy_segment` is a count of READINGS. Any new total
  must go through `occCountsOnce()` (api/occupancy_sql.js) or sum only rows
  with `counts_once`, and must show the per-provider figures beside it.

* **A PROPOSAL FROM ANYWHERE BUT THE RULE CANNOT LIVE IN `driver_identity_link`.**
  `src/identity_link.js` DELETEs every unconfirmed, unrejected row in that table
  whose evidence its own rules did not produce on the current run — correct
  for the rule's proposals, and fatal to anybody else's: an HR-roster proposal
  written there would be gone within the half hour, silently. HR's proposals
  live in `hr_roster_proposal` (`sql/schema_v83.sql`) and reach `#same-person`
  through `hrQueue()`; a verdict on one is recorded there and nowhere else.
  **Any future non-rule source of "these are one person" needs its own table.**

* **"CONFIRMED" IN `driver_identity_link` DOES NOT MEAN A PERSON LOOKED.** The
  one link the 2026-09-23 HR export contradicts carries a `confirmed_at` and no
  `confirmed_by`. Read both before calling a link reviewed; the HR
  contradiction sentence says "confirmed (no reviewer recorded)" for exactly
  this.

* **`/api/ledger/people`'s `platforms[]` IS NOT ALIGNED WITH `account_ids[]`.**
  It is the person's distinct platforms, not one per account: zipping them
  mislabelled 107 of the 748 accounts whose platform another read names. Take
  an account's platform from a record that names it — compliance, a link, the
  queue — or from `/api/driver/profile`'s `person_accounts`.

* **A SWEEP BY VALUE OVER REAL DATA FINDS COINCIDENCES.** A 6-digit licence
  number is a substring of a 13-character phone number; the dry run of the HR
  export reported one "hit" in `/api/compliance/drivers` that was exactly that.
  Locate a hit by key path (exact or substring) before calling it a leak, and
  in a test use distinctive invented values (`PZ9Q…`, `DL55…`, `RT77…`,
  `test/hr_workbook.mjs`) so a hit can only be the value.

* **A REVERT THAT CANNOT PRODUCE THE FAILURE PROVES NOTHING — AND LOOKS LIKE A
  GUARD THAT DOES NOTHING.** The first revert of the HR number sweep added
  `r.passport_no` to the roster read's SELECT and the sweep stayed green. The
  guard was fine: `rosterView()` builds each person field by field, so a column
  in the SELECT never reaches the response. The revert had to put the number ON
  the person to be a leak, and then the sweep failed 3. When a revert passes,
  ask whether it could have leaked before concluding the test is blind.

* **`test/route_smoke.test.mjs` READS EVERY `const ARGS = {…}` IN THE SUITE AS A
  LIST OF ROUTES.** A prefix key such as `'/api/driver/'` fails "no test gives
  arguments to a route that does not exist". Arguments by route family are a
  function over the route (`test/hr_roster_numbers.test.mjs` `argsFor`).

* **THE MOCK PARITY TEST CANNOT SEE A TABLE ITS REAL SIDE HAS NO ROWS IN.**
  `test/mockapi.test.mjs` compares against a fixture database with no HR
  upload, so every HR list there is empty and "an empty fixture list says
  nothing". The row-level comparison for HR — roster rows, the compliance
  person's `hr` block, the profile's `hr`/`licence`, the queue's HR items — is
  made in `test/hr_roster_numbers.test.mjs`, over a database that has one.

* **AN UPLOAD MOVES NEITHER VERSION THE RESPONSE CACHE KEYS ON.** `api/cache.js`
  invalidates on a collection run or a rollup. `/api/hr-roster` is on its NEVER
  list (and the page asks with options, so the browser's SWR copy is not used);
  `/api/compliance/drivers` was already uncached. `/api/driver/profile` IS
  cached, so its `hr` block reflects a new upload from the next collection run
  onward, not the second after the commit.

* **BOLT'S PAYOUT LIST IS DAYS LATE. ITS BALANCE LEDGER IS NOT — AND WE NEVER
  READ THE LEDGER, BECAUSE THE PROBE ASKED IT FOR NINETY DAYS.**
  On 2026-09-23 the operator reported Bolt paid both fleets on **Monday
  21 September**. The Finance page's newest Bolt row was the 14th. Two
  diagnoses were wrong before the right one: a sub-agent concluded "Bolt has
  not published it yet" — true of `getPayouts`, false of the money — and the
  obvious suspect, `payoutRow()` dropping an in-flight row with no `finished`,
  was ruled out by measurement: the probe's raw `list.length` equalled its
  count of valid `finished` stamps (Egari 87 of 87). **Bolt's own list did not
  contain the 21st.**
  - `getPayouts` **lags**: the 14 Sep payout was absent from it on Wed the 16th
    and present by Mon the 21st. A payout that has reached the bank is
    invisible there for most of a week.
  - `getFleetBalanceDetails` asked about **one day** returns that day's
    statement. Measured the same morning:
    `2026-09-14` → Ecosine 2,490.95 / Egari 832.25 (**equal to getPayouts, to
    the fil**); `09-20` → none; **`09-21` → 1,275.14 / 619.18**; `09-22` → none.
    It balances: starting + earnings − expenses = ending, to the fil, on both
    fleets. Cash handed to drivers is NOT a term in that sum.
  - It **refuses a 90-day window** (code `25810 DATE_RANGE_TOO_BIG`) and answers
    over nine days and over one. `/api/probe/bolt/payouts` defaulted to ninety
    for its whole life **and returned key names only**, so every probe run
    reported the ledger as refused and nobody learned it held the payout.
  - `getFleetBalanceSummary` states `next_payout_date` (a unix second —
    1790539200 is **Mon 28 Sep in Dubai**, the 27th in plain UTC) and
    `current_balance`. The Finance page had said "Bolt publishes no cadence".
  - Bank payouts are the ledger lines titled **"Weekly payout"** and **"Instant
    cashout"** — NOT **"Tax authority payout"**, which leaves the balance for a
    tax office and never reaches the fleet.
  **Now:** the collector reads the ledger one Dubai day at a time over the last
  8 days on every run into `platform_balance_day` (sql/schema_v81.sql), and the
  summary into `platform_balance_now`. The Finance page shows a ledger payout
  **only for a date the register does not yet hold** — same day, or ±2 days for
  the same amount to the fil — so when `getPayouts` catches up the same money is
  never summed twice; the row is marked `ledger`, and the page carries Bolt's own
  next payout date and says so when a Monday behind it has no payout seen.
  **A probe that proves a path answers without saying what it answered is how a
  source of truth sits unread. Return values — safely — not key names.**
  Also caught before shipping: a phone-number redaction rule that counted
  CHARACTERS matched `2026-09-21` and would have wiped every date from the
  ledger. It counts digits now; an ISO date is exempt.


* **A GATEWAY THAT REJECTS THE REQUEST IN A 200, WITH AN ARRAY THAT LOOKS LIKE
  DATA.** Bolt's fleet-integration `getFleetOrders` has been answering
  `200 {code, message, validation_errors:[{property:"company_ids",
  error:"Is not array"}]}` on every probe since the surface was added, for
  both fleets. The probe recorded it as **`ok: true, record_count: 1`** —
  because `firstList()` found `validation_errors`, decided that array WAS the
  payload, and counted the rejection as one row of data. `payloadError()`
  could not save it either: it only fires when EVERY key is an error key, and
  `code` is not one. So the surface that was supposed to answer "what else
  could we be collecting?" reported a refusal as a success, and the product
  went on telling readers Bolt "has never delivered" its trips.
  The request was simply wrong: `src/probe.js` sent the shared `company_id`
  where this route wants `company_ids` as an **array**. `getDrivers` takes the
  scalar and works, which is why the difference was never visible.
  Both fixed and revert-proved in `test/probe.test.mjs`. **The general shape:
  a 200 is not an answer, and neither is an array — check what the array IS.**

* **BOLT IS TWO CREDENTIALS, AND ONLY ONE OF THEM CAN EVER BE LONG-LIVED.**
  Measured 2026-09-22. The **fleet-integration OAuth client**
  (`BOLT_CLIENT_ID` + `BOLT_CLIENT_SECRET`, `src/config.js:170-171`) has **no
  expiry**, mints a 600 s access token per call in `fiToken()`
  (`src/sources/bolt.js:22-30`), and already refreshes itself — which is why
  the Egari roster is the one Bolt surface that has never needed an operator.
  The **portal refresh token** (`BOLT_REFRESH_TOKEN_ECOSINE`/`_EGARI`) is a
  signed-in human session: both token files decode to HS256 JWTs whose
  `exp - iat` is **exactly 7.00 days**, and a newer portal sign-in
  **supersedes** an existing token (measured: one token exchanged 15× with no
  `refresh_token` in any response, still live afterwards — it does not
  rotate). **There is no Bolt setting, scope or plan that makes a portal
  refresh token long-lived**, so any design that keeps trips on it keeps a
  scheduled outage. The only route to a long-lived Bolt for trips is moving
  them onto the client-credentials gateway — which is what the
  `getFleetOrders` fix above exists to settle.
  **Ecosine's FI failure is a PERMISSION, not a secret**: the same bearer read
  142897 (Egari) and was refused 142868 (Ecosine) 200 ms apart. Re-issuing the
  secret cannot help — the allowed-companies list belongs to the app. Once
  Bolt adds 142868 to that existing app the code recovers on its own within
  the 30-minute incremental, with no paste and no redeploy, because
  `pullFiRoster()` asks for every company every run and writes the green row
  itself (`src/sources/bolt.js:209-212`).
  **When re-pasting a portal token, do ONE fleet and then immediately check
  the other** — if supersession is per Bolt account rather than per fleet
  owner, doing both in one sitting kills the first. That question is still
  open and this is the cheapest way to answer it.


* **A GREEDY ATTRIBUTE RUN MAKES A BLANK SPREADSHEET CELL EAT THE NEXT ONE.**
  `src/salary/xlsx.js` is hand-rolled on `node:zlib` (the operator chose that
  on 2026-09-22 over exceljs at 21.8 MB and SheetJS 0.18.5, which carries
  prototype-pollution and ReDoS advisories). Written
  `/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/`, the greedy `[^>]*` swallows the
  `/` of a self-closing `<c r="B5" s="59"/>`; the `\/>` branch can then never
  match, the bare `>` branch matches instead, and the lazy body runs forward
  to the NEXT `</c>` — consuming every cell in between. These payslips are
  mostly blank cells in exactly that form. The reader returned 5,604 cells for
  one sheet and silently dropped the cell after each blank: column A of the
  header row and the period line ("For the Month of August, 2024") were simply
  absent, **with no error anywhere**. The fix is a LAZY `([^>]*?)`, which
  stops before the slash. The same shape was present in the `<si>` and `<t>`
  patterns.
  It was found only by reading the same file with a second implementation
  (openpyxl) and diffing every cell — never by looking at the output, which
  was entirely plausible. **A hand-rolled parser needs a differential check
  against a second implementation, not a plausible-looking result.**
  The same run found a second silent loss: a TIME-ONLY cell (Excel stores
  11:34 as 0.4819, a fraction of a day with no day) was going through the date
  path, where a serial below 1 is correctly refused — so every Salik timestamp
  read as EMPTY. Times and dates are now separate style classes.
  A THIRD DEFECT was found by finishing that run over the WHOLE corpus rather
  than a sample, and the way it was nearly missed is itself the lesson. One
  workbook — produced by a PDF-to-Excel converter, tabs "Converted Data" and
  "PDF Check" — writes every element with an XML namespace prefix:
  `<x:workbook><x:sheets><x:sheet name="…"/>`. Patterns matching `<sheet\b`
  find nothing in it, so the reader returned a workbook with **zero sheets and
  no error**, which is indistinguishable from an empty workbook. Every element
  pattern now admits an optional `prefix:`.
  **The claim first written here — "399 of 399 with zero differences" — was
  false when written.** It was extrapolated from a 40-file random sample that
  really was 40 of 40, before the full run had finished. The full run returned
  397 identical, 1 differing (this defect) and 1 file openpyxl itself refuses
  (`Driver's Personal Cash Advances.xls`, a real xlsx named .xls — there this
  reader is the more correct of the two, because it goes by magic bytes).
  A sample is evidence about the sample. Writing the population's number from
  it is the same error as a count in prose that nobody re-measures.
  683 files seen, 3,109 sheets, 1,362,746 rows, 11,708,213 non-empty cells,
  0 refused.
  **Re-measured over the whole corpus after all three fixes: 398 identical,
  0 differing, and 1 file openpyxl itself will not open** (that same real xlsx
  named .xls, where this reader is the more correct of the two). This figure
  is a completed run, not a sample extrapolated to one.
  **The nine files this reader cannot open are genuine BIFF8 `.xls` (OLE2
  magic `D0 CF 11 E0`), all of them Salik or RTA-fine reports** — a different
  format, not a bug, and `bin/salary-verify.mjs` names each one rather than
  skipping it. They are an input gap for the fine/toll allocation work.
  Note also that the extension lies in both directions: `Driver's Personal
  Cash Advances.xls` is a real xlsx, so the magic bytes decide, never the name.


* **A TEST FIXTURE BOUND TO `MERGES[0]` CHANGES SUBJECT WHEN THE REGISTER IS
  REORDERED, AND REPORTS IT AS NINETEEN COUNTING BUGS.**
  On 2026-09-22 the operator's ruling on the Sana pair was added to
  `api/identity_map.js` as `HAND_MERGES[0]` — at the FRONT of the list. The
  full suite came back with three files failing and 35 assertions red, and
  almost none of them mentioned Sana. `person_vs_account_counts.test.mjs`
  alone reported nineteen, reading as though the vehicle, alert and finance
  pages had all started counting platform accounts instead of people:
  *"driver_n counts PEOPLE, not accounts — 3"*, *"bookings ÷ drivers is the
  FOLDED average — 21/5"*. Nothing was wrong with any of those pages. Three
  test files build their entire fixture population out of `MERGES[0]`,
  documented in their headers as "the Aliyan Khalil pair", and
  `MERGES = [...HAND_MERGES, ...CANDIDATES, ...FROM_ROSTER]` — so prepending
  one hand merge silently re-pointed all three casts at a different pair whose
  hard-coded expected names, keys and custody strings no longer matched.
  `identity_merge.test.mjs` had the same bug twice more, in the v53 migration
  block and the custody block, plus a `JSON.stringify(got) === JSON.stringify(BY_DATE)`
  that compared **insertion order** as well as contents.
  Fixed on both sides: those files now select their pair with
  `MERGES.find((m) => m.key === 'aliyan khalil')` and throw a named error if
  the register stops holding it, the sweep-date check compares sorted entries,
  and `HAND_MERGES` carries a note saying to APPEND. Proved by putting the
  entry back at the front and watching all four identity files stay green.
  Only the genuine count drift then remained: MERGES 130 → 131, keys 124 →
  125, alias ids 167 → 168, REFUSED 3 → 2, the roster fold 395 → 321 → 320.
  **Reordering the register is a legal, evidence-preserving edit. If it turns
  a suite red anywhere outside the identity counts, the test is binding on
  position and the product is fine.** Also: `sql/schema_v53.sql` is generated,
  so a reorder changes its WHEN order too — rerun `bin/gen-schema-v53.mjs`.


* **A LIVE SESSION READ AS UNRECOGNISED BECAUSE IT WAS COPIED ON WINDOWS.**
  On 2026-09-22 an Egari Uber session captured on Windows — Chrome's "Copy as
  cURL (cmd)" of the fleethub `getDrivers` request — replayed **200 with real
  drivers**, and `recognise()` returned NOTHING. Two cmd-dialect facts, both in
  `src/credkit.js`, each enough on its own:
    1. the jar rode in a `-H "Cookie: …"` HEADER, and Uber's `smeta` cookie is
       JSON — `{"expiresAt":N}`. cmd writes an interior quote as `\^"` (shell
       backslash-escape, then caret-escape), which `deCmd` leaves as `\"`. The
       header extractor used `[^"\n]+`, which stopped on that quote and
       **truncated the jar before `sp-jwt-session`** — the one cookie the Uber
       recogniser reads. Nine of twenty-two cookies survived; the session
       looked like it had none.
    2. the command is `curl.exe` with no `--url` flag, and `curlUrl` only knew
       the word `curl`, so it returned null.
  The general shape: **a wrong-dialect paste is indistinguishable from a dead
  credential** unless the reader handles every dialect a browser emits. The
  bash `-b '…'` form hid both bugs for months because single quotes need no
  interior escaping and the flag is preferred over the header. The recogniser
  now consumes an escaped `\.` pair in a cookie header and undoes it for cmd
  input only (a POSIX single-quoted jar keeps its backslashes), and `curlUrl`
  matches `curl.exe`. Asserted in `test/credkit.test.mjs` on a synthetic jar
  escaped exactly as cmd does, proved by reverting each fix.
  **When a capture that works in a terminal is not recognised, suspect the
  copy dialect before the credential.**

* **"THE BROWSER SENDS THIRTEEN HEADERS AND WE SEND ONE" IS NOT A DIAGNOSIS.**
  Bolt's portal was bisected on 2026-09-22 because our request looked nothing
  like the working browser capture — a different `version=` string, twelve
  missing headers. **Nine variants, every one OK.** Neither mattered. The one
  difference that did was a field the browser does **not** send (`company` in
  the mint body). The general shape of the trap: a browser capture is full of
  things that differ and mostly do not matter, and the eye goes to what is
  missing rather than to what is extra. **Bisect one field at a time against a
  live control before changing anything.** The cheapest tell that a header is
  not required is two working captures that disagree about it — here, Chrome
  and Firefox disagreed on four of them.

* **A REFUSAL THAT NAMES A CREDENTIAL THE HOST IGNORES.** Yango's console was
  sent `X-API-Key` and its 403 advice told operators to check `YANGO_API_KEY`.
  Measured 2026-09-22: real key, junk key and **no key header at all** return
  byte-identical 200s. The host never read it. This is the third time in this
  file that a message has sent somebody to re-paste a credential that could not
  be the cause. **Before naming a credential in a refusal, delete it from the
  request and check that the answer changes.**

* **A TOKEN CALLED "EXPIRED" FOUR DAYS BEFORE ITS EXPIRY.**
  `src/sources/bolt.js` appended `(expired <exp>)` whenever the JWT carried an
  `exp` at all, whatever that `exp` said. On 2026-09-22 production printed
  `(expired 2026-09-26T08:40:27.000Z)` about a token whose real problem was that
  a newer portal sign-in had superseded it. A wrong reason is worse than none —
  it sends the operator to wait out a window that is not what is in the way.
  Now `expiryNote()` says "expired" only when it has, and otherwise states the
  exclusion outright.

* **CAPTURING A FRESH BOLT TOKEN IS THE LIKELIEST THING THAT KILLS THE ONE YOU
  JUST PASTED.** The panel's advice was "capture a fresh one from the portal",
  which an operator performs by signing in — and a sign-in is the best
  explanation for tokens dying unchanged, days from their `exp`, without this
  deployment touching them. **Capture one fleet, paste it, stop, then check the
  other fleet straight away** — whether one fleet's capture kills the other's
  token is the open question recorded above, and it decides whether both fleets
  can be live at once at all.

* **A UUID IN AN ERROR FIELD IS NOT AUTOMATICALLY AN ID OF SOMETHING.** Bolt's
  `error_hint` returns a uuid for a token it issued and later invalidated, and
  the repo read that as "the portal naming the token that superseded ours" —
  a reading so natural that the first version of the test suite written to
  correct the *previous* wrong claim asserted it too. It is a **constant**:
  byte-identical for owner 173999's dead token and owner 174036's. **Before
  believing an opaque value identifies something, get a second one from a
  different subject and check that it differs.** Two calls settled this.

* **A PROBE THAT ASKS A PATH THE COLLECTOR DOES NOT READ.** `/api/probe/yango`
  promised "one endpoint, the collector's own" and asked
  `/api/reports-api/v1/orders/list`, while the collector's only console surface
  is `/api/reports-api/v2/summary/drivers/list`. Measured from a network the
  edge does not refuse, the v1 path answers **400 REQUEST_VALIDATION_ERROR** —
  so on the day the block lifts, the probe would still have reported failure and
  been read as "still broken". `YANGO_SURFACES` exists to stop exactly this and
  the probe was not using it. It does now.

* **AN ACCESS TOKEN'S SCOPE IS SET AT MINT TIME; THE `company_id` IN BOLT'S
  `getTable` URL IS DECORATIVE.** One token minted for company 142897, asked
  with `company_id=142897` and `company_id=142868`: byte-identical, 70 rows
  both times, Egari's rows both times. Minting once and reusing across fleets
  would file **Egari's trips as Ecosine's** with no refusal anywhere. Keep
  `portalToken(c)` and `url(c)` on the same `c`.

* **A CONFIRMED MERGE WAS INVISIBLE FOR UP TO HALF AN HOUR, AND LOOKED LIKE A
  BROKEN MERGE.** The operator answered 93 pairs on `#same-person`, went back
  to `#drivers`, and still saw one man as two rows. Nothing was broken: every
  confirmation was stored, the link layer had all four of his accounts in one
  component, and `src/persons.js` — which turns components into person rows —
  runs on the collector's thirty-minute cycle. Measured at that moment: **407
  people on the spine, 349 once it next ran. Fifty-eight folds already earned
  and invisible.** A decision whose effect is not visible where it was taken
  reads as a decision that failed, and the operator's next move is to take it
  again. `foldComponent` now applies it in the same request as the
  confirmation; the half-hourly pass still catches everything.

* **ONE BAD COMPONENT ABORTED THE WHOLE SPINE REBUILD.** `refreshPersons`
  looped over components with no per-component guard, so a single failure threw
  out of the loop and left every component after it unprocessed. `run.js`
  catches, logs and carries on — so the symptom was not an error, it was "the
  count stopped updating". The commonest cause is the `DELETE FROM driver`
  hitting a foreign key: **`driver_ledger_audit.person_id` references `driver`
  too**, and the money guard only checked `driver_ledger`. Both are checked
  now, and each component runs in its own try.

* **THE DRIVERS DIRECTORY WAS CAPPED AT `LIMIT 800` ACCOUNTS, AND THE ROSTER
  REACHED 810 THIS MONTH.** The page is headed "All drivers · Everyone on the
  books, even people with no trip in this window". It sorts by trips DESC then
  name, so what fell off were the ten accounts with the fewest trips and the
  latest names — three whole people, two Zubairs and a Zeeshan. Nothing said
  so, because a count of the rows it fetched agrees with itself whatever the
  cap dropped. Found only by comparing the directory against the person spine:
  439 rows over 800 accounts, against 442 people over 810.

  Raised to 4000, and **the page now compares its own row count against the
  spine and says when they differ** — a cap that bites is visible the day it
  does rather than the month somebody notices. It is the same defect #payouts
  shipped as "AED 319,015 · 6 transfers" over a register of 217: a bound a
  growing fleet walks into is worse than no bound, because it looks like an
  answer.

* **`test/mount.mjs` ONLY AUTO-DISCOVERS `api/*_routes.js`.** A route module
  named anything else is never mounted by the harness, so every request to it
  in a test 404s and the assertions read `undefined` off the error body rather
  than failing with something that names the cause. `api/person_merge.js` cost
  a debugging pass before being renamed `api/person_merge_routes.js`. If a new
  route file's tests all fail on undefined fields, check the filename first.

* **EVERY HEADLINE NUMBER COUNTS UP OVER 620ms, SO EVERY BROWSER ASSERTION ON
  ONE IS A RACE.** `countUp` in `api/public/app.js` animates `.kpi .n` from
  zero and lands on the exact value at the end. A test reading the tile before
  the last frame sees a number that was never in the data. Measured across six
  runs of one assertion the API answered `420` for: **419.72, 419.77, 419.83,
  419.85, 419.95, 419.99** — and it passed on the seventh, which is how it got
  written in the first place.

  The fix is not a `waitForTimeout`. `countUp` is skipped under
  `prefers-reduced-motion`, and Playwright sets that media query directly:

      browser.newContext({ viewport: {...}, reducedMotion: 'reduce' })

  The tiles then carry their real value from the first paint, the assertion is
  deterministic, and it is a state a real reader can be in. **Any browser test
  that reads a figure out of a `.kpi` tile needs this**, and several that pass
  today are passing on timing rather than on correctness.

* **`.tabs` IS TWO DIFFERENT BARS, AND ONE OF THEM IS ON SCREEN BEFORE THE PAGE
  HAS FETCHED ANYTHING.** The shell's section navigation (`renderSectionTabs`)
  and every in-page tab bar (`tabBar` in `api/public/ui.js`) both render
  `<div class="tabs">`. So `page.waitForSelector('.tabs')` in a browser test
  resolves on the FIRST paint, against the shell, and every assertion after it
  races the page it was meant to wait for — which reads as a flaky assertion
  about the page's content rather than as a wait that never waited. Scope it:
  `#view .tabs` is the page's own bar. Same shape of mistake as the `countUp`
  race above, and it bit `test/person_address.test.mjs` first time out:
  the tab-href assertion came back
  `["#drivers?period=month","#online-time","#cancellations?period=month"]`,
  which is the sidebar.

* **A DRIVER PAGE IS ADDRESSED BY THE PERSON, NOT BY A PROVIDER ACCOUNT.**
  `#driver/p412` is canonical; `#driver/<ext_id>` still resolves and is
  rewritten in place to the canonical form. Two ids are live on that page at
  once and they are not interchangeable: `?person=` on `/api/driver/profile`
  takes a `driver.id`, every OTHER driver endpoint's `?id=` takes a provider
  account id, and the two namespaces are never guessed between — **Yango and
  Bolt both issue digits-only account ids**, so `?id=412` is a plausible Yango
  account and a plausible person at the same time. If you add a driver
  endpoint, take the account id; if you add a link to a driver page from a
  surface that already knows the person, link by `p<person_id>`.

* **"HOW MANY DRIVERS" HAD FOUR ANSWERS, AND NONE OF THEM WAS A COUNT OF
  PEOPLE.** Measured on production 2026-09-21 over the same 800 accounts:
  `/api/drivers/directory` 347, `/api/compliance/drivers` 437,
  `/api/ledger/people` 508, `/api/ledger/exposure` 0. Five things decided who a
  person is — the register, `driver_identity_link`, the generated `person_key`
  column, the directory's runtime fold, and the money ledger's own `driver`
  table — and no two surfaces consulted the same combination.

  This is not a cosmetic disagreement. `driver_ledger` keys on `person_id`
  while the picker offered ACCOUNTS, so a supervisor could record a charging
  advance against 'Tariq Afzal Afzal' today and 'Tariq Afzal Said Afzal'
  tomorrow: one man, two balances, each looking perfectly reasonable, nothing
  on screen showing it. The fix is `src/persons.js` — one row per human
  materialised into `driver` + `driver_platform_id`, which every surface reads.
  **If you add a surface that counts drivers, read the spine. Do not fold.**

* **A ROUTE INSIDE `api/server.js`'s SLICED REGION HAS *TWO* INJECTION SETS TO
  FEED, NOT ONE.** The rule everyone knows is `test/mount.mjs` — an identifier
  the slice references and that file does not inject is a ReferenceError the
  harness reports as an empty response body. `test/server_redaction.test.mjs`
  slices the SAME region independently, by its own markers, with its own much
  smaller `{ q, wrap, isAdmin, … }` list. Adding `personMap` to
  /api/compliance/drivers therefore needed the import in three places:
  `api/server.js`, `test/mount.mjs`'s import list *and* its `injected` object,
  and that file's `complianceApp()`. Miss the third and 56 redaction
  assertions fail at once with a message about the route rather than about the
  injection. Grep for `mount(app, F_` before assuming mount.mjs is the only
  harness that evaluates the code you just changed.

* **A CONFLICT CHECK OVER A WITHHELD COLUMN MUST REPORT *THAT* THE VALUES
  DIFFER, NEVER *WHAT* THEY ARE.** #compliance now flags two accounts of one
  person carrying different licence numbers — which is either a filing error
  or evidence the merge was wrong, and is exactly what the page should
  surface. But `licence_no` and `emirates_id` are removed from every row by
  `stripIdentity()` before the response leaves, because this API answers every
  request without a credential. The comparison happens server-side on the
  unredacted rows and emits a COUNT of distinct values plus the account ids;
  putting `values: [...]` on the conflict entry hands the withheld documents
  straight back through a field nobody was watching. Proved by doing it:
  `test/compliance_person.test.mjs` fails three assertions with
  `"values":["DL-77-A","DL-77-B"]` in the body. Same shape as the finding in
  `api/redact.js`'s header — a second place a document can escape from is the
  whole defect, whatever the first place does.

* **`#compliance` WAS THE LAST SURFACE COUNTING ACCOUNTS.** The "four answers"
  trap above is now three: `/api/compliance/drivers` returns `people` (one row
  per human, each carrying its accounts' documents) beside `drivers` (the
  account rows, which several tests pin and which are the evidence the fold
  was made from), and `counts` names each population in words. `totals` still
  counts driver_compliance ROWS and always did — the page reads it only where
  the subject really is a record, and never puts it under the word "drivers".
  **A count of people cannot be done in SQL here**, because the spine is a Map
  the process has just read; it is counted in JS over `rows`, which is safe on
  this route *only* because the query asks for `COMPLIANCE_LIMIT + 1` and
  throws rather than serving a truncated roster. If that cap ever gains a
  paging shape the person totals have to move with it.

* **`panel()`'s OWN `.cap` AND A `.cap` APPENDED TO `.pbody` BOTH MATCH
  `[data-panel="x"] .cap`.** The panel's caption is a child of `.panel`; the
  sentence under a table is a child of `.pbody`. A browser assertion written as
  `.cap:last-of-type` reads the heading's caption — which is a different
  sentence that happens to contain plausible words — and asserts nothing about
  the one under the table. Scope it: `[data-panel="x"] .pbody > .cap`.

* **THE DIRECTORY FOLDED ON A NAME, FOR 92 OF ITS 347 ROWS.** `linkedByName` in
  `api/identity_links.js` maps a linked ALIAS's folded name to its person, so
  any account whose own folded name matched inherited that person **with nobody
  having reviewed it**. Measured: of the 90 rows doing this, 44 were supported
  by a matching phone, 37 had no evidence either way, and **9 were contradicted
  by different phone numbers** on the records they joined — the worst carrying
  seven accounts and three numbers, filed variously as `ZAHID KHAN ISMAIL
  ISMAIL` and `Zahid Khan Mohabbat Khan`. CLAUDE.md forbids exactly this. The
  fold is gone from the read path and the count went UP to what the evidence
  supports, which is the honest direction.

* **REMOVING A BAD FOLD IS HALF A FIX — THE PAIRS HAVE TO GO SOMEWHERE.** Of
  the 121 accounts that name rule placed, exactly ONE appeared anywhere in
  `driver_identity_link`. Dropping the fold alone would have split 120 people
  apart with nothing for anybody to review: a defensible count over a quietly
  wrong roster, with no question being asked. `src/name_proposals.js` writes
  them as `same_name` proposals carrying the phone verdict in their evidence.

* **`refreshIdentityLinks` DELETES EVERY UNCONFIRMED LINK IT DID NOT JUST
  WRITE.** That is how a link whose evidence has gone stops being made — and it
  reaches rows written by any other module. `src/name_proposals.js` would have
  had its whole queue deleted every pass and rewritten, churning `first_seen_at`
  under an operator mid-review. The DELETE is now scoped to the bases that
  function owns. **Any new module writing to `driver_identity_link` must be
  added to that list.** It is the same defect that file already records
  shipping ("run 2 proposed 0, withdrew 1, and the queue was EMPTY"), arriving
  by a different door.

* **A PROPOSAL THE PHONE RULE LATER CLAIMS IS UPGRADED, NOT LOST.** `same_name`
  becomes `shared_phone` through the `ON CONFLICT DO UPDATE SET basis` —
  stronger evidence, better outcome. A test counting rows *by basis* reads that
  as a loss and fails against a sweep behaving correctly. Count by
  `alias_ext_id`.

* **THE REGISTER AND THE LINK TABLE CAN AGREE WHO SOMEBODY IS AND DISAGREE
  WHAT TO CALL THEM — and resolving that per id splits the person.** The
  directory folded on
  `ALIAS_KEY.get(id) || linkedKey(links, id) || linkedByName(links, own) || own`,
  first-wins, one id at a time. The register keys a person on whichever record
  the entry was written against; the link chain keys them on its TERMINAL. When
  the register names only some of a person's ids — which is the normal case,
  because an entry names the pair a human reviewed and the sweep later finds the
  rest — the named ids stop at the register's key and the others fall through to
  the chain's. Two keys, two rows, one human. **Measured on production
  2026-09-21 against the live link table: 37 people**, every one the same shape,
  a short filed name against a long one ('asad khan' vs 'asad khan hakim khan').
  `api/fold_key.js` resolves at the KEY level over the whole component, and the
  precedence is unchanged — the register still outranks the sweep, now over the
  person rather than over the one id it happened to name.

  Two things that made this hard to see. The `person_key` in the response is the
  SEEDING row's stored column, not the fold key, so both rows reported the same
  `person_key` and read as already merged. And `/api/driver/profile` resolves
  all of a person's ids correctly, so the profile page was right while the
  directory was wrong.

  **A FIXTURE MUST USE A REAL REGISTER ID TO REPRODUCE IT.**
  `api/identity_map.js` is a fixed list a test must not edit, so invented ids
  reproduce nothing: the register knows none of them, every id falls through to
  the chain, they agree, and the fixture passes against the unfixed code. The
  first version of the test in `test/directory_identity.test.mjs` did exactly
  that and proved nothing.

* **`linkedByName` FOLDS AN UNLINKED RECORD ON ITS NAME ALONE.** Deliberate and
  documented in `api/identity_links.js` — it is how the third record reaches a
  person when Bolt files no phone and no link names it. But it means a record
  nobody has linked and no human has reviewed joins a person whenever its folded
  name equals an alias's. Measured 2026-09-21: an account sharing the exact
  folded name is folded in, with or without the fold-key fix — it is the
  `byName` map, not the precedence. Worth knowing before trusting a directory
  row as a reviewed decision, and worth revisiting given that this roster
  deliberately holds apart pairs that are two different men.

* **THE IDLE HOURS AT CHARGING SITES ARE NOT A CHARGING RECORD, AND THEY LOOK
  LIKE ONE.** `chargingSiteOf()` in `api/supply_routes.js` matches the AREA
  NAME a car was left in against the `CHARGING_SITES` setting. That is the
  whole mechanism. It can support "this car was left somewhere that has a
  charger" and nothing else — not that it charged, not how much, and not who
  was in it. `test/charging.test.mjs` pins how narrow it is and why: left
  unsaid, the optimiser ranks a charging session as downtime and recommends
  moving cars away from the only place they can refuel. `#charging` names it
  explicitly as NOT evidence, because it sits one inference away from a money
  figure and that is exactly where a caveat turns into a claim.

* **NOTHING INGESTS A CHARGING SESSION.** There is no charging table and no
  collector: `#charging` is a ledger of what somebody typed, checked against no
  meter. What it would take, in order, measured rather than assumed:
  1. Tesla serves it — `/api/1/dx/charging/history` for past sessions and
     `/api/1/dx/charging/sessions` for energy WITH pricing, the latter to
     business fleet owners only, which this fleet is. The gap is access, not
     availability.
  2. The stored token expired 2026-09-10 and **cannot be renewed from this
     server** — Tesla's auth edge answers DigitalOcean egress with an HTML 403
     before OAuth sees the request. `bin/tesla-token.mjs`, from a machine Tesla
     answers, is the path.
  3. Billing gates it before either: the default spend limit is **$0**, raised
     only after a payment method, and the **UAE is not on Tesla's
     payment-supported country list**. Every response below a 500 is billable,
     refusals included.
  4. Even ingested it is PARTIAL — the operator's own words: "drivers charge
     outside of our network as well".
  5. Even complete it does not settle who owes it: a charger meters a VEHICLE
     and an advance is owed by a PERSON. Custody is the only bridge and it is
     an inference, not ground truth.

* **THE BOTTOM OF `api/server.js` IS EXECUTED BY NO TEST, AND THE HARNESS
  SUPPLIES WHAT IT GETS WRONG.** `test/mount.mjs` evaluates only the region
  between its START and END markers (lines ~394–5746) and mounts the route
  MODULES itself, by directory discovery, with its own `deps`. Every
  `xxxRoutes(app, { … })` line in server.js is therefore never run. Worse, the
  harness declares `const tx = pgliteTx(db)` and injects it by name, while
  server.js has no `tx` at all — it builds `pgTx(pool)` at each call site. So
  `ledgerPolicyRoutes(app, { q, wrap, tx })` passed `node --check`, passed 274
  files and 8601 assertions, and killed the API at boot on production with
  `ReferenceError: tx is not defined`. `test/server_wiring.test.mjs` is the
  check that a green suite could not give; it also catches a route module
  imported but never mounted, which would 404 in production with its whole test
  file passing.

* **APP PLATFORM ROLLS BACK AUTOMATICALLY, SO THE APP READS `ACTIVE` WHILE
  RUNNING THE PREVIOUS BUILD.** A failed deploy is followed by a new deployment
  whose cause is "automated rollback after failed deployment of <id>", and it
  reaches ACTIVE within a minute. Polling
  `GET /v2/apps/$APP/deployments` and reading `deployments[0].phase` — the
  LATEST deployment — therefore reports ACTIVE for a deploy that failed, and
  every subsequent claim about production is about the old code. **Poll the
  deployment id the POST returned**, at
  `/v2/apps/$APP/deployments/$ID`, and check that id's own phase; then confirm
  the live commit. A container that exits non-zero shows as
  `DeployContainerExitNonZero`, and the reason is in
  `/deployments/$ID/components/api/logs?type=DEPLOY` — whose body is gzipped,
  so fetch it with `curl --compressed` or it prints as binary.

* **`$N::bigint IS NULL OR col = $N` TREATS AN UNRESOLVED KEY AS "NO FILTER".**
  It is the right idiom for an optional filter and a loaded gun everywhere a
  page supplies the key from something that can fail to resolve. The driver
  Money tab is addressed by a PROVIDER account and the ledger keys on a person;
  an account nobody has recorded against resolves to null, and both
  `/api/ledger/exposure` and `/api/ledger/entries` would then have answered
  with the WHOLE FLEET — every entry in the ledger, summed, under one driver's
  name on their own page. Proved by reverting the guards: the register came
  back with two people's entries and `advance: 14999`. Wherever a null key
  means "this thing does not exist" rather than "the caller did not ask",
  return empty with a reason BEFORE the query. `test/driver_money_tab.test.mjs`.

* **A READ MUST NEVER MINT.** `resolvePerson` creates a person when it cannot
  find one, which is correct at write time. Reusing it to resolve a page's
  account would mean opening somebody's profile creates their ledger record —
  a fleet browsed end to end mints four hundred people who have never had a
  dirham recorded against them, and every figure on every money page is then
  counted over a population the act of looking created. `personFor()` in
  `api/ledger_routes.js` is the read-only half and exists only for this.

* **BACKTICKS INSIDE A JS TEMPLATE LITERAL.** Writing a prose comment inside a
  SQL template literal and quoting an identifier or an error message in
  backticks terminates the string. `node --check` catches it, but only if it is
  run — this has now broken `api/ledger_routes.js` and `api/ledger_person.js`
  once each, both times in a long explanatory comment. After any edit that
  inserts text inside a template literal, `node --check` the file before
  running anything else.

* **`npm test | tail` REPORTS *TAIL'S* EXIT CODE, AND TRUNCATES THE FAILURE.**
  Already recorded for the exit code; the second half cost time again on
  2026-09-21. The runner prints failing files as it goes and the summary line
  LAST, so `| tail -30` shows "1 file(s) failing" with the name of the file
  scrolled off the top. Redirect to a file and grep it: `npm test > log 2>&1`
  then `grep -v '^✓' log`.

* **`driver_platform_state` AND `driver_compliance` NAME THEIR PEOPLE IN
  `full_name`. `driver_name` IS THE OTHER HALF OF THE SCHEMA.** `driver_name`
  is the trip- and rollup-side spelling — `trip`, `money_event`,
  `vehicle_driver_day`, `driver_statement_day`, `driver_payout_day` all use it,
  and `sql/schema_v53.sql` lists exactly those five. The two ROSTER tables do
  not. Naming the wrong one costs a runtime `column "driver_name" does not
  exist`, and if it sits inside a transaction the whole transaction rolls back:
  `api/ledger_person.js` carried this for its entire life in the branch that
  attaches sibling accounts while minting a person, so the FIRST entry recorded
  against anybody the merge register knows wrote nothing at all — 130 entries
  over 124 people, silently. Caught 2026-09-21. Every test walked past it
  because the two easy shapes (no siblings at all; a sibling already mapped)
  both return before that statement runs; it takes siblings NAMED but NONE
  MAPPED, which is the common shape on a ledger with nobody on it yet. The
  assertion is in `test/ledger_resolve_person.test.mjs`.

* **A LAZILY-MINTED TABLE CANNOT SEED ITSELF, AND NO FIXTURE WILL EVER SHOW
  YOU THAT.** People on the money ledger are minted by the first entry recorded
  against them (`api/ledger_person.js`), which is right — but every entry screen
  listed drivers from `/api/ledger/exposure`, which reads `driver`. Empty table
  → picker offers nobody → no entry can be made → nobody is ever minted. A
  closed loop, live on production and reported as five zeroes, that **none of
  the 270 test files could see**, because every one of them seeds a person
  before it asks anything. The fix is `/api/ledger/people`, which unions the
  minted people with the unclaimed platform roster; the general lesson is that
  a fixture which starts by creating the thing under test cannot detect that
  nothing in the product creates it. Where a table is populated lazily, assert
  the EMPTY case explicitly — `test/ledger_people.test.mjs` does.

* **SEEDING EXPLICIT IDS DOES NOT ADVANCE A BIGSERIAL.** `INSERT INTO driver
  (id, full_name) VALUES (1,…)` leaves the sequence at 1, so the first row the
  code under test MINTS collides on `driver_pkey`. The error says "duplicate
  key value violates unique constraint" and names nothing about the fixture
  four hundred lines earlier. Every ledger fixture in this repo seeds explicit
  ids; only the ones that go on to mint are affected. Fix in the fixture with
  `SELECT setval(pg_get_serial_sequence('driver','id'), (SELECT max(id) FROM
  driver))`, not in the code. Production never hits it — `ledger_person.js` is
  the only writer and always uses the sequence.

* **A DATALIST IS MATCHED ON ITS OPTION VALUE, SO TWO PEOPLE WITH ONE NAME ARE
  ONE OPTION.** `people.find(p => p.name === input.value)` silently returns
  whichever of them is first in the array, and this roster deliberately holds
  pairs that are two different men — `api/identity_map.js` keeps back five who
  carry simultaneous trips in two cars. Any picker over this data must
  disambiguate the OPTION TEXT (by account) and look up by that text, never by
  the bare name. Same for a grid keyed on `data-person="${p.person_id}"` when
  half the rows legitimately carry a null id: every one of them collides on
  `data-person="null"`. Key on the row index.

* **`driver_statement_day` CANNOT BE JOINED TO A PERSON FOR MOST OF ITS
  VALUE.** It is keyed on a normalised driver NAME plus fleet, and
  `sql/schema_v25.sql:28` says why — the operator's ledger predates our ids and
  "its people must not vanish for want of a match". `driver_ext_id` is filled
  only "where a platform id can be matched". Measured on production
  2026-09-21:

  | | |
  |---|---|
  | people on the statement ledger | 405 |
  | of whom carry a `driver_ext_id` | 236 |
  | unremitted total | AED 1,935,693 |
  | of that, reachable by id | **AED 315,771 — 16.3%** |

  So anything that needs per-PERSON cash must come off **trips**, which key on
  `driver_ext_id` and map cleanly through `driver_platform_id`. A cash figure
  built on the statement ledger would silently omit five-sixths of the
  collections, and a missing collection **understates** exposure — the
  direction that gets somebody lent more than they should be.

* **A BALANCE IS A POSITION, AND POSITIONS MUST NOT BE WINDOWED.** The exposure
  ratio is a STOCK over a FLOW: what a driver holds now, against what they
  generate in a period. `from` governs the denominator only. Bounding the
  numerator below answers "what did they take during September", which is a
  different question and a smaller number.

  Measured against the fixture: a driver owing AED 3,500 taken in July, asked
  about over September, reads **5% instead of 35%** when the numerator is
  windowed. The 35% line would then be enforced against a fraction of the real
  balance, and nothing on the page would look wrong.

* **A WINDOW PARAMETER THAT IS PARSED AND ECHOED BUT NEVER BOUND.** Shipped
  2026-09-21 in `/api/ledger/cash-position` and caught by the first production
  measurement of it, minutes later. `to` was read from the query, returned in
  the response body, and never passed to a single statement — every query still
  bound `asOf`. A request for `from=2026-08-01&to=2026-08-21` answered
  `"to": "2026-08-21"` over data running to **today**.

  Nothing in the numbers looked wrong. The only tell was a driver reporting
  **51 `days_worked` inside a 21-day window** — and that column existed only
  because the operator had asked for a rate denominator, not as a guard.

  This is worse than a wrong figure: it is a wrong figure under a caption
  asserting it is right, which is the one thing `CLAUDE.md` says the product
  exists to prevent. **Echoing a parameter back is not evidence it was used** —
  the echo is exactly what made it look correct. Any route taking a window
  needs an assertion that the window NARROWS something, not merely that it is
  reflected: the four assertions that now cover it all left the upper bound
  open before, which is why none of them saw it.

* **`driver_statement_day.unremitted` IS NOT A BALANCE, AND THERE IS NO CASH
  POSITION IN THIS DATABASE FOR ANYBODY.** `sql/schema_v25.sql:14` calls it a
  "still-unremitted balance". Measured on production 2026-09-21, the first time
  anything had ever read the column:

  | | |
  |---|---|
  | sum of every daily figure | AED 1,935,693.47 |
  | sum of each person's LATEST figure | AED 6,243.06 |
  | people whose latest is exactly 0.00 | 146 of 217 |
  | every person's minimum | 0.00 |
  | negative figures | none |

  One person carries 444 days of figures oscillating between 0 and 546.61. A
  running balance does not behave like that.

  **What it actually is**, from the day-by-day series: of the cash a driver
  collected ON THAT DAY, the part still with them when the ledger row was
  written. Not a duplicate of `cash` either — 133 of 217 people differ, and
  across the ledger `cash` totals AED 2,284,860 against unremitted's
  AED 1,935,693, the AED 349,167 gap being cash handed in the same day.

  **And it cannot be accumulated into a position.** A row is written once for
  its day and nothing reduces it when the driver hands that cash in later,
  because **no remittance event is recorded anywhere in this database**. The
  sum overstates by every dirham ever returned; the latest figure is one day's
  leftovers. A cash position has to be stated per driver and kept current by
  deposit entries.

  **Coverage, separately:** the `ledger` source holds 39,797 rows over 222
  people and stops at **2026-08-21**. `uber_rest` runs to today across 236
  people and has never carried an unremitted figure at all. Median figure age
  83 days, stalest 385.

  The general lesson is the one the route was built around: the only evidence
  for "balance" was a sentence in a comment, and the min/max/sum/day-count
  columns returned BESIDE the headline are what falsified it. **When a column's
  meaning rests on prose, serve the shape of the data next to the figure so a
  reader can check the prose.**

* **"THE BOLT AND YANGO CREDENTIALS DO NOT SURVIVE A DEPLOY" IS NOT WHAT IS
  HAPPENING.** Reported 2026-09-21 and measured the same day through
  `GET /api/settings`, which answers a non-administrator with values blanked
  and sources intact:

  | key | stored | collector reads from | state |
  |---|---|---|---|
  | `YANGO_COOKIE` | 2026-09-21 05:22 | **settings** (seen 07:05) | present |
  | `BOLT_REFRESH_TOKEN_ECOSINE` | 2026-09-21 05:20 | **settings** | valid, 5 days left |
  | `BOLT_REFRESH_TOKEN_EGARI` | 2026-09-21 05:22 | **settings** | valid, 6.9 days left |

  Credentials live in `app_setting` (Postgres, AES-256-GCM), never on disk — a
  grep of the auth paths for `writeFileSync` and friends finds nothing — and
  `src/settings.js:343` resolves `cache[key] ?? process.env[key]`, so the
  database beats the app-spec environment variable. **A deploy cannot lose
  them.**

  The hypothesis worth ruling out first, because it would look identical: a
  `SETTINGS_KEY` that differs between the api and collector components. `dec()`
  returns **null** on a failed decrypt and `null ?? process.env[key]` falls
  through, so the collector would silently use the stale env value while the
  Settings page showed a freshly pasted one. `credential_visibility` is what
  settles it — `fromDb = cache[key] != null`, so a failed decrypt records as
  source `environment`. Both components report `settings`. Not this.

  **What is actually happening, per provider:**

  *Bolt* — a hard **7-day** token life. Both tokens were pasted two minutes
  apart on the morning of the 21st and expire on the 26th and 28th, so Bolt
  dies roughly weekly until somebody re-captures from the portal. If deploys
  are also roughly weekly the two correlate and read as causal.

  ~~**An unresolved contradiction sits in the repo about this and it changes the
  fix.**~~ **SETTLED 2026-09-22 — the hint was right, the code comments were
  wrong, and both have been corrected. The portal does not rotate. See
  "Bolt: the portal supersedes, it does not rotate" below.** The contradiction
  was: `src/sources/bolt.js` said the refresh token "is single-use… rotates the
  refresh token and invalidates the one presented", `src/credcheck.js:150` said
  "the portal rotates this token on use", and the `SETTING_DEFS` hint said
  "Hard 7-day life and it does **NOT** rotate" — with `src/settings.js` managing
  to say both, six lines apart. Production's reasoning here (if it rotated,
  `updated_at` would move every run, and instead it moved once, which is a
  human pasting) was correct and is now confirmed directly against the portal.

  *Yango* — not persistence, **origin**. Measured 2026-09-07 minutes apart: the
  same URL, method, headers, body, park id and session answered **HTTP 200 from
  one host and 403 from the deployed app**. Both get 401 with the cookie
  removed, so the session authenticates from both, and the API key is inert on
  that host. The 403 arrives as **HTML from a CDN edge** while every genuine
  Yango API refusal is JSON — something in front of the API is refusing by
  origin. A freshly pasted cookie fails identically, which is why re-pasting
  never helps. Four of the five Yango surfaces have already moved to the keyed
  `fleet-api.yango.tech` host and need no cookie at all; only
  `/api/reports-api/v2/summary/drivers/list`, the weekly per-driver aggregate,
  still wants the console session.

* **A SEEDED LOOKUP TABLE WITH `ON CONFLICT DO NOTHING` NEVER RECEIVES A
  CORRECTION.** `src/db.js` replays a schema file whose sha has changed, so an
  edited seed row *does* re-run — and then does nothing, because the row
  already exists. A corrected label or a clarified note reaches only databases
  that have never run the file, which in practice means the developer's and not
  production. `sql/schema_v78.sql` seeds `ledger_type` with
  `ON CONFLICT (code) DO UPDATE` for the descriptive fields for that reason.

  It deliberately does **not** update `book` or `direction`. Both are copied
  onto every entry at write time — that is what makes the composite key
  `(type_code, direction)` able to refuse a row entered the wrong way round —
  so changing a type's direction later would not restate the rows already
  written. It would leave the register holding two meanings for one code, which
  is the silent version of the defect the key exists to prevent. **Changing
  what a type means is a new code, not an edit.**

* **THE SAME-PERSON REVIEW QUEUE EMPTIED ITSELF EVERY OTHER RUN.** Measured by
  calling `refreshIdentityLinks` three times against one fixture:

  ```
  run 1   proposed 1, withdrawn 0   queue holds 1
  run 2   proposed 0, withdrawn 1   queue EMPTY
  run 3   proposed 1, withdrawn 0   queue holds 1
  ```

  Seen live on 2026-09-19: **123 pending before a deploy, 0 after the restart
  that followed it.** `skipPairs` is built from every row in
  `driver_identity_link`, pending ones included — correctly, since a pair
  already proposed must not be proposed twice — so the rules return nothing for
  those pairs, `fresh` is empty, and the `keep` list the withdrawal `DELETE`
  spares never mentioned them. The comment above that DELETE has always said a
  pending proposal "is not a link the rule stopped supporting"; the code did
  the opposite on alternate passes.

  **The fix has to be scoped to the proposal bases.** Sparing every pair a rule
  skipped as "already linked" also spares a CONCLUSIVE `shared_phone` link that
  lost its evidence — `test/identity_link.test.mjs` catches that by name. Only
  a row whose basis is `similar_name` or `shared_car_name` is exempt.

  **A review queue is state a human is part-way through.** Anything that
  rebuilds one from a rule needs this test: propose, refresh, refresh again,
  and assert the proposal is still there.

* **THE SAME-PERSON QUEUE WAS CROSS-CHANNEL ONLY, AND MOST OF THIS FLEET'S
  DUPLICATION IS NOT.** `nameCandidates()` in `src/identity_link.js` skips two
  accounts on the same platform, and its comment says why — "what a fleet of
  forty Muhammads looks like". Correct, and it left the bigger half unproposed.
  Measured on the per-trip export for 1 Jul – 19 Sep 2026:

  | | |
  |---|---|
  | platform accounts | 260 |
  | resolved by `api/identity_map.js` | **86** |
  | proposals in the live queue (all cross-channel) | 247 |
  | people the operator says the fleet has | **~90** |

  One driver holds two accounts on ONE channel with the name spelled as each
  clerk heard it: *Hammad Ahmad Ahmad* / *Hammad Ahmad Aftab Ahmad*, *Ali
  Rahman Karim* / *ALI REHMAN RIAZ KARIM*. **A shared car is the evidence that
  makes those proposable** where a bare name is not — the register's own custody
  sweep is 45 of its 130 entries. `sharedCarShapes()` + `carVerdict()` propose
  them under basis `shared_car_name`; nothing auto-merges.

  **And the refusal nothing in that file had: two accounts whose trips overlap
  IN DIFFERENT CARS are two people.** It separates two men both filed as *Nizam
  Wazir Zada*, and a *Muhammad Khalid* from a *MUHAMMAD KHALID YOUNAS GUL* in
  L90721 and L94178 at 08:49 on 30 Aug. Reach for that test before any future
  identity rule — it is cheap and it is the only one that can say **no**.

* **`personOf()` resolves an account only if the register already merged it.**
  It returned a key for 86 of 256 accounts and `null` for the rest, so
  `personOf(id) || id` reads as "every unmerged account is its own person" —
  which is true of the register and false of the fleet. A driver report built
  on it counted **238 people against a roster of about 90**. Any per-driver
  *rate* built that way is wrong: the fleet's median trips-per-working-day read
  3.8 unmerged and **7.2** merged, on identical trip data.

* **A TEST THAT SKIPS WITHOUT PRINTING A TALLY IS COUNTED AS A FAILING FILE,
  AND THE SUITE BLAMES WHATEVER CHANGE IS IN FLIGHT.** `test/run-all.mjs:213`
  treats `failed === null` — no `"N passed, M failed"` line — as broken, and
  says why at `:162-163`: "the absence of that line is itself a failure rather
  than a pass." `test/events.test.mjs` skipped by printing one sentence and
  exiting 0, because it needs the real Uber year at **`/tmp/yearpull`**
  (160,915 trips) and **nothing in this repository generates that directory** —
  a grep for `yearpull` finds only that file and a comment in
  `test/break_month_grain.test.mjs:12`. `/tmp` does not survive a container
  being recycled, so **every fresh checkout reported `1 file(s) failing`**,
  naming a file unrelated to whatever was being worked on. Fixed by making the
  skip print `0 passed, 0 failed` plus a banner naming the missing fixture —
  absent with a reason, not silently.

  Two further things this cost: `npm test | tail` reports **`tail`'s** exit
  code, not the suite's, so a red run reads as green — check the
  `N file(s) failing` line, never `$?` through a pipe. And the background
  capture keeps only the last ~25 lines of a 256-file run, so redirect to a
  file when the failing name matters.

* **`r2(null)` IS `0`, NOT NULL — AND THAT IS HOW "WE DO NOT KNOW" BECOMES
  "AED 0.00".** The rounding helper this API copies from file to file is
  `const r2 = (v) => Math.round(v * 100) / 100`, and `Math.round(null * 100)`
  is `0`. Two live copies carry no null guard — `api/reconcile_routes.js:61`
  and `api/revenue_routes.js:644` — while five others do
  (`analytics_routes.js:33-34`, `day_routes.js:29`, `economics_routes.js:68`,
  `payout_routes.js:70`, `performer_routes.js:38`). **Which behaviour a new
  route inherits depends on which file its author copied**, and `ui.js money()`
  prints `0` as a measured figure because 0 is finite. On the advance ledger
  this is the whole ballgame: a person whose entries have been orphaned reads
  identically to a person who has never borrowed, and gets lent more. The same
  applies to the `coalesce(sum(…), 0)` habit in SQL and `|| 0` in JS.

* **`POST /api/same-person/decide` IS UNAUTHENTICATED.** `api/sameperson_routes.js:128`
  is wrapped in `wrap()` and nothing else, while `app.put('/api/settings', …)`
  at `api/server.js:3564` carries `requireAdmin`. Anybody who can reach the URL
  can fold two people's records into one, or split them, by posting an alias id
  and a verdict with a free-text name. `api/redact.js:1-8` states the posture:
  "This product has no user authentication … every /api route answers a request
  with no cookie, no header and no token." **Harmless while every surface is a
  read; not harmless the moment a balance folds on the same layer** — which is
  why `sql/schema_v77.sql` resolves a person at WRITE time and stores the id
  rather than recomputing it per request.

* **THE READ-TIME IDENTITY FOLD IS MORE VOLATILE THAN `person_key`, NOT LESS.**
  The intuitive ordering is backwards. Moving `person_key` takes an edit to
  `api/identity_map.js`, a `bin/gen-schema-v53.mjs` run, a passing test and a
  deploy. The boundary layer needs none of that: `src/identity_link.js:605-610`
  DELETEs every unconfirmed, unrejected link whose evidence no longer holds on
  **every collector run**, and `api/identity_links.js:73` lets `shared_phone`
  and `shared_email` apply with no human at all. `api/identity_links.js:74-83`
  then catches its own query failure and returns an **empty map** — correct for
  a directory, a silent un-merge for money, cached 30s by `TTL_MS`.

* **FOR THE HOTEL CHANNEL THERE IS NO ACCOUNT ID — THE KEY IS A LOWERCASED
  NAME.** `api/driver_routes.js:286` builds the page key as
  `coalesce(nullif(btrim(driver_ext_id),''), 'name:' || CANON(driver_name))`
  because that channel files trips with a blank `driver_ext_id`. The file's own
  comment at :102-108 names the hazard it lives with — "a feed that starts
  spelling somebody 'Khan Khan' silently renames their id." A directory row
  survives being renamed and re-found. **A balance does not.**

* **`money_event` IS DELETED AND REBUILT WHOLE ON EVERY ROLLUP.** It looks
  exactly like the right home for "every figure, one shape, provenance
  attached" and is the first place an implementer reaches for. `src/rollup.js:491`
  replaces it entirely on every pass — quarter-hourly — from the five
  collector-derived `MONEY_SOURCES` at :338-425. **A human-entered row placed
  there survives until the next pass and then vanishes**, with the page still
  serving a cached balance that includes it. Human-entered money lives in its
  own table and joins at read time.

* **A FIXTURE WITH NARROW DIGITS CANNOT CATCH A LAYOUT THAT OVERFLOWS ON WIDE
  ONES.** The phone's payout comparison row reads
  `wire AED 111,179.66 · ours AED 110,962.09` against the mock and fits 390px
  by a hair, because a proportional `1` is narrow. Production's
  `wire AED 103,567.54 · ours AED 103,768.44` ran **9px** over and the
  ellipsis ate the second figure — the one the row exists to compare the first
  against. The guard against it **passed with the fix reverted**, twice, until
  the fixture gained a row whose amounts have no leading 1s (288,456.78 /
  288,900.33, which reproduces at +18px).

  Same lesson as the 26,559px card page: **a mock with four rows cannot
  falsify a layout that fails on three hundred**, and where it cannot, either
  give the fixture the shape that fails or say in the test that this one is
  production-only. A green assertion over an unreachable branch is worse than
  no assertion.

* **THIS PRODUCT HAS TWO FRONT ENDS, AND A NARROW VIEWPORT LOADS THE WRONG
  ONE.** `api/public/index.html` picks the phone bundle (`/m/app.js` +
  `/m/m.css`, screens in `api/public/m/screens.js`) on
  `max-width:760px` **AND** `pointer:coarse`. A Playwright page with only a
  viewport fails the second test, so it gets the DESKTOP bundle squeezed — and
  an afternoon of responsive work on `api/public/payouts.js` was measured
  against an app no phone ever loads.

  ```js
  const ctx = await b.newContext({ ...devices['iPhone 13'] });   // hasTouch
  ```

  is the difference. Check `document.documentElement.dataset.ui` — `phone` or
  `desktop` — before believing any narrow-width measurement.

  **And a view with no entry in `SCREENS` is not broken-looking, it is
  refused:** `fallback()` renders *"Built for a bigger screen — this view is a
  wide table, and squeezing it onto a phone would lose the row you are
  reading"* plus a button to the desktop build. That is what `#payouts` did on
  every phone until 2026-09-18. Adding a screen means three things, not one:
  the function, an entry in `SCREENS`, and the route in a tab's `owns` — plus a
  `titleFor` entry, or the header prints the router's word for the page.

* **A cell's content in a flex row is an ANONYMOUS flex item, and an anonymous
  item cannot be given `min-width:0`** — so it refuses to shrink below its
  longest line and sticks out of whatever contains it. Hit while turning the
  Payouts tables into cards at 390px, and it took four layouts to land:

  | attempt | result |
  |---|---|
  | flex, bare content | ten cells over by up to 76px, document **419px** |
  | two-track grid | a `minmax(0,auto)` label track takes its max-content and "AGAINST THE OPENING BALANCE" is most of a phone — **448px**, worse |
  | label ABOVE value | no overflow, and a line per field: cards 298–470px each, page **26,559px** on production |
  | flex, value wrapped in its own `<span>` | **what shipped** — shrinks, wraps inside its own side, one line per field |

  **The fix is to give the value a real element**, which is a flex item like
  any other and takes `min-width:0`. Then a short label leaves room for its
  value beside it and a long one fills the line and pushes the value onto the
  next — the layout choosing per field, which is what a fixed label column
  cannot do. Beware measuring only the overflow: attempt three fixed it and
  made the page two and a half times longer.

* **Later in the stylesheet is not later in the cascade.**
  `.tcards tbody tr:nth-child(even) td{background:none}` lost to
  `.tscroll table tbody tr:nth-child(even) td` — four type selectors to three —
  and every even card came out shaded, in a rule that reads as though it works.
  Match the selector you are overriding rather than writing the short form.

* **A layout defect cannot be caught by reading the source.** `cards: true` was
  passed correctly in all three attempts above; only a browser at 390px told
  them apart. `test/payout_mobile.test.mjs` is the pattern: start `mockapi`'s
  exported `app` on port 0, drive Chromium at
  `executablePath: '/opt/pw-browsers/chromium'`, assert
  `documentElement.scrollWidth <= clientWidth` and `scrollWidth - clientWidth`
  per cell — then assert the desktop width is unchanged in the same file.

* **A cadence read off one window is a guess with a number beside it.** Bolt's
  coverage row on the Payouts page said *"One payout per date, with no fixed
  weekday"* — written while that page showed a month. Measured 2026-09-17, the
  hour the window came off it, over the whole register:

  | | transfers | on a Monday |
  |---|---|---|
  | Uber | 60 | 60 |
  | Bolt | **175** | **175** |
  | distinct payout dates | 91 | 91 |

  Not one transfer from either provider, on any date on record, has landed on
  another weekday. Bolt still publishes no cadence and still names no settled
  period, so the row does not say "Bolt pays on Mondays" — it says what was
  counted, and says it is a count. **Before writing a cadence into copy, ask
  the register with no window.**

* **`params()` puts the shell's window on EVERY call a page makes through
  `q()`, and a page whose subject is the whole record then shows a sliver of
  it.** Reported by the operator in four words — "it doesn't show it. why?" —
  over a Payouts page reading `AED 319,015 · 6 transfers on 2 dates in this
  window`, sitting directly under its own tile reading `THE RECORD STARTS
  23 Dec 2024`. Both figures were correct. Measured on production 2026-09-17:

  | request | transfers | total |
  |---|---|---|
  | `?period=month` (what the page sent) | 6 | AED 319,015.37 |
  | `?from=2024-01-01&to=2026-12-31` | 216 | AED 3,460,166.93 |
  | no window at all | 217 | — |

  **The route was never the problem.** `api/window.js` `winDays()` already
  falls back to a whole-record span when nothing is named; it was the client
  putting `period=month` on a page of sparse, weekly events. The fix is
  `qChan()` instead of `q()`, plus the view id on `NO_RANGE` in
  `api/public/data.js` so the selector comes OFF the page rather than being
  ignored — an ignored control still rides along into every link leaving it.
  **Before assuming a route is narrowing an answer, ask it with no parameters
  at all.**

* **`winDays()`'s no-window fallback is `['2000-01-01','2100-01-01']`, a
  SENTINEL and not a record — anything that walks days over it walks
  twenty-six years.** The same production request, before the payout routes
  learned to measure their own floor:

  ```
  GET /api/finance/payouts/reconcile      (no window)
    unchecked  uber/ecosine 9,721 days · uber/egari 9,729 days
    response   359,254 bytes
  ```

  9,721 "days with no Uber statement", most of them before either fleet
  existed, printed by the one panel whose whole job is to be actionable. Any
  route that answers whole-record and then does `generate_series(from, …)`
  needs its floor MEASURED from the data (`min(paid_on)`, `min(day)`, least of
  both) — never the sentinel, and never a constant, which goes stale the first
  time a backfill reaches further back. And bound the enumerated list while
  leaving the COUNT complete: a cap that does not announce itself reads as
  "this is all of them".

* **`pkill -f <something>.mjs` kills this session's own shell.** The pattern
  matches the agent's command line as well as the server's. Start the second
  server on a second port, or rewrite the response in the browser with
  Playwright's `page.route()`, and never reach for `pkill`.
  `pgrep -f <pattern> | xargs kill` is the same mistake, even run alone in
  its own call: the shell running it carries the pattern in its own command
  line, so it kills itself (exit 144, again on 2026-10-08, stopping
  `bin/prod-mirror.mjs`). Keep the PID from `$!` when you start a server and
  kill that PID. If a pattern cannot be avoided, bracket one character
  (`pgrep -f "bin/prod-mirro[r]"`) so the pattern cannot match itself.

* **`route.fulfill({ response, json })` in Playwright serves the ORIGINAL
  body — the `json` is ignored when `response` is passed.** Cost half an hour
  chasing a page that "ignored" a field the intercept had plainly rewritten;
  the intercept log said `->scope record` and the page rendered `window`. Use
  `fulfill({ status, contentType, body: JSON.stringify(j) })` instead.

* **Uber has TWO payments reports and they answer different questions — asking
  the wrong one costs either the date or the day.**

  | | `PAYMENTS_ORGANIZATION` | `PAYMENTS_ORDER` |
  |---|---|---|
  | shape | **one aggregate row per request** | **one row per transaction** (~400/day) |
  | date column | **none** | `vs reporting`, on every row |
  | the wire | `Payouts : Transferred To Bank Account` | a row with `Description` = `so.payout` |
  | multi-day window | returns ONE row covering the whole span | returns every day's rows, each dated |
  | cost | ~1.7–2.4 min per day of data | ~1.6 min per day of data (8-day report ≈ 13 min) |

  **The trap in each direction.** Ask ORGANIZATION over two days to "halve the
  work" and you get one aggregate presented as a day — a wrong number that
  looks right. Reach for ORDER to backfill a year and you pay to generate a
  year of transaction rows, because generation cost scales with the data in the
  window and not with the number of requests. **Asking less beats asking less
  often:** a year of Mondays is 56 days of data; a year of ORDER is 365.

  So the register is built from ORGANIZATION, Mondays first, and ORDER is the
  AUDIT — one report over a month names every wire in it whatever weekday it
  fell on. Measured 2026-09-17: twenty payout dates across seventeen months
  (2025-04-07 to 2026-09-14), every single one a Monday.

* **"Every wire we found is a Monday" is not "no wire lands on a Thursday", and
  the walk that found them cannot tell you which.** It asks Mondays first
  *because* that is where wires are, so a non-Monday wire is the last day it
  reaches — or, in any period it has not finished, one it never reaches. A
  register built that way looks complete at exactly the moment it is least able
  to prove it is. This is the general shape: **a search ordered by where you
  expect the answer can never be the evidence that the answer is not
  elsewhere.** `payout_audit` (sql/schema_v76.sql) records which windows the
  dated report has been read over, and the page says so rather than letting the
  absence of an audit read as the absence of a problem.

* **When two provider reports disagree about one figure, store both.** The
  audit writes what `PAYMENTS_ORDER` says into `platform_payout.audit_amount`
  and NEVER into `amount`. Resolving the difference by writing order would
  destroy the only evidence that there is a difference — and on a money page a
  silent choice between two of the provider's own numbers is the worst kind of
  invisible decision. The page prints both.

* **"Which days am I missing?" answered from the STATEMENT table re-asks every
  dead day for ever — and the bug only appears when the window widens.**
  `missingDays()` returned the days with no row in `platform_account_day`. A
  day Uber has no statement for stores nothing, so it comes back in the next
  run's list, and the next. Invisible while the walk only worked inside the
  month Uber does hold; fatal the moment the window reaches back to the fleet's
  first Uber trip, which is what a backfill needs — 390 unasked days on
  uber/ecosine and 378 on uber/egari on 2026-09-17, any of which may predate
  the org. One report costs 10–40 s against a limiter that shuts after three,
  so a handful of dead days eats a night's budget while the live days wait.
  `sql/schema_v75.sql` (`payout_ask`) records what came back, and the three
  outcomes are not one outcome: **stored** and **empty** settle a day, only
  **refused** is retried. Getting that wrong in the other direction would be
  worse — a table that also swallowed refusals would turn a limiter outage into
  a permanent hole in the record. **Any walk that asks a provider day by day
  needs a ledger of what it asked, not just of what it stored.**

* **A collector that only runs on the nightly catch-up inherits the catch-up's
  window, and a 30-day window can never grow a record backwards.** The payout
  walk is deliberately skipped on the half-hourly incremental — one report per
  day per fleet against this limiter, every thirty minutes, would starve the
  trip and earnings walks that share the session — and that left it running
  once a night inside 30 days. Sixteen perfect nights to reach the history, and
  the night of 2026-09-16 managed four of the eight days it asked for. The fix
  is not to move it onto the incremental but to give it **its own window** (the
  fleet's first Uber trip, read from `trip`, not a hard-coded date that rots)
  and **its own cadence** (`20 */2 * * *`, between the incrementals rather than
  on top of one). It is self-limiting: three throttles and it stops.

* **A request that takes longer than 300 seconds does not fail — it disappears,
  and the work keeps going.** The first real use of
  `POST /api/finance/payouts/verify` asked Uber for five Ecosine days. curl
  reported `http=000` after **300.46 s**: DigitalOcean's load balancer closed
  the connection. Nothing had gone wrong — **three of the five days were asked,
  answered and stored** — but the caller received nothing and had no way to
  know which three. On a money page that is the worst available outcome: the
  register moved and the page said nothing moved. Any route that walks a slow
  provider needs its OWN wall-clock budget, comfortably under 300 s, and must
  report the items it did not reach with the true reason rather than letting
  the platform truncate it. `PAYOUT_VERIFY_BUDGET_MS` (default 240,000) is that
  budget; `MAX_DAYS` bounds the ASK and is a different limit from the one that
  bounds the REQUEST. One Uber report takes 10–40 s and the limiter can add
  minutes, so five days fits inside 300 s on a good run and not on an ordinary
  one.

* **Uber's wire and our own per-driver figure agree to well under one percent —
  every week, in both directions.** Measured 2026-09-17 by asking Uber for each
  Monday through `/api/finance/payouts/verify` and comparing against
  `sum(driver_payout_day.earnings)` over the week each wire settles:

  | Monday | fleet | wire | ours | difference | |
  |---|---|---|---|---|---|
  | 2026-09-14 | Ecosine | 111,179.66 | 110,962.09 | **+217.57** | +0.20% |
  | 2026-09-07 | Ecosine | 103,567.54 | 103,768.44 | −200.90 | −0.19% |
  | 2026-08-31 | Ecosine | 77,796.52 | 78,057.58 | −261.06 | −0.34% |
  | 2026-08-24 | Ecosine | 66,863.51 | 66,544.64 | +318.87 | +0.48% |
  | 2026-08-17 | Ecosine | 57,810.41 | 57,977.77 | −167.36 | −0.29% |
  | 2026-08-24 | Egari | 29,856.60 | 29,681.86 | +174.74 | +0.59% |
  | 2026-08-17 | Egari | 23,873.79 | 23,701.73 | +172.06 | +0.72% |

  Seven weeks, largest gap 0.72%, sign in both directions — which is what a
  rounding or timing residue looks like and is not what a systematic error
  looks like. **This is the measurement that kills the "7.1% apart" story for
  good**: that figure was never a property of the two registers, it was the
  product comparing a week against the previous week's wire. Anyone tempted to
  report a provider gap should produce a table like this one first — several
  periods, signs in both directions — because a single period can disagree for
  a reason that has nothing to do with either side being wrong.

* **A PERIOD'S DERIVED FIGURE COMPARED AGAINST A TRANSFER THAT SETTLES A
  DIFFERENT PERIOD PRODUCES A LARGE, STABLE, ENTIRELY FICTIONAL DISCREPANCY.**
  Cost: a false 7.1% printed to operators on the Payouts page, and the same
  wrong-week pairing repeated across SEVEN source files and this document, for
  as long as nobody checked which week the wire belonged to — including
  `mockapi.mjs`, where it was not a comment but copy RENDERED into every mock
  screenshot, and `sql/schema_v71.sql`, where it cannot be corrected at all
  because an edited schema file is skipped by sha on replay. Found and
  corrected 2026-09-17; see "Where the retracted claim lived" below for the
  full list and for where the uncorrectable copy's warning lives instead.

  The trap is that the wrong answer looks *better* than the right one. It is
  reproducible, it divides cleanly, it is the same every time you re-run it, and
  it is about nothing. Nothing in either figure carries the period it settles, so
  the mismatch is invisible at the point of comparison.

  Ecosine, both ways, so that nobody has to redo the arithmetic:

  ```
  ours, the week Mon 2026-09-07 .. Sun 2026-09-13
    (the seven daily bank_payout figures /api/reconcile prints, each
     sum(driver_payout_day.earnings) for that day)
    14,324.61 + 15,770.41 + 17,192.37 + 16,612.39
      + 17,532.04 + 15,726.00 + 13,804.27              = 110,962.09

  THE WRONG WAY — against the wire paid Mon 2026-09-07,
                   which settles 31 Aug .. 6 Sep:
    110,962.09 − 103,567.54 = 7,394.55
     7,394.55 / 103,567.54   = 7.14%   ← the figure the product printed

  THE RIGHT WAY — against the wire paid Mon 2026-09-14,
                    which settles 7 Sep .. 13 Sep:
    111,179.66 − 110,962.09 =   217.57
       217.57 / 111,179.66   = 0.20%   ← the truth
  ```

  **Before reporting any gap between our figure and a provider's, establish which
  period the provider's transfer settles, and say so beside the number.** Uber
  wires on a Monday for the Mon–Sun week that ended the day before. Bolt states
  no period at all, which is why `/api/finance/payouts/reconcile` returns NULL for
  `calculated`, `delta` and `delta_pct` on a Bolt row and names the reason — a
  comparison you cannot align is absent with a reason, not a zero and not a
  percentage. A gap in the single digits of percent between a fleet's own books
  and a platform's is far more likely to be a period misalignment than a real
  loss; check the alignment before you go looking for missing money.

* **A query that is slow on an EMPTY window, on a `basic-xxs` box, is JIT
  until proved otherwise — and the plan says so in one block.** The exact
  statement behind `/api/unauthorized/attributed`, EXPLAIN (ANALYZE, BUFFERS)
  on production 2026-09-16, over a window holding zero segments:

  ```
  Limit … (actual time=92208.833..92209.316 rows=0 loops=1)
    ->  Nested Loop Left Join … (actual time=24.255..24.738 rows=0 loops=1)
  Planning Time: 150.308 ms
  JIT:
    Functions: 2153
    Timing: Generation 368.210 ms, Inlining 314.023 ms,
            Optimization 50213.092 ms, Emission 41657.475 ms, Total 92552.800 ms
  Execution Time: 92636.076 ms
  ```

  **The query runs in 24.7 ms and Postgres spent 92.55 seconds compiling it.**
  JIT is gated on the planner's ESTIMATED cost — 10,536,749 for this statement,
  against `jit_above_cost` 100,000 and `jit_optimize_above_cost` /
  `jit_inline_above_cost` 500,000 — and an estimate does not care that nothing
  qualifies, so an empty window pays the whole compile. 143,000 characters of
  SQL, ~30 CTEs, three nested laterals, one vCPU. `src/db.js` now sets
  `jit = off` on every pooled connection; `PG_JIT=on` restores the default so
  the trade can be re-measured without a deploy. **Read `Execution Time` minus
  the JIT `Total` before blaming any query for its own latency.**

* **Two wrong diagnoses were read out of the source before that plan was
  fetched, and both were plausible.** First the attribution ladder (ten
  correlated per-plate reads per segment, four unbounded, materialised three
  times per request) — ruled out by the empty window, where it never runs.
  Then an unindexed `min(at)` over `driver_status_event` — real, fixed in
  `sql/schema_v73.sql`, and it moved the floor **not at all**. The lesson is
  not "those were bad guesses": both were true statements about the code. It is
  that **there is no substitute for the production plan**, and from this
  sandbox the database is unreachable except through the service, so the way to
  get one is to make the service explain its own statement —
  `/api/unauthorized/attributed/plan?q=rows|count|dist`, built from the same
  `attributedStatements()` the route uses so the plan cannot be of a copy.

* **A fixture keyed to `now()` and a fixture keyed to a fixed date drift past
  each other, and the collision is a landmine with a date on it.**
  `test/reconcile.test.mjs` seeds six statement/payout rows relative to the
  rolling statement horizon (today − 192 days) because the edge it tests moves;
  every other fixture in the file is on a hard-coded date. `driver_statement_day`
  is keyed `(platform, driver_ext_id, day)`, so on **2026-09-16** — and on no
  day before it — the relative `at(2)` landed on `2026-03-10`, a day the
  spread-report block already held for the same driver, and the duplicate key
  killed the FILE before its first assertion. `test/run-all.mjs` reports that as
  `0 passed, NO TALLY REPORTED`, which reads like a harness fault rather than a
  fixture one. **Moving the date does not fix it** — any date chosen today is a
  date the edge reaches eventually. Put relative-dated rows on **their own
  key** (here, their own driver) so no calendar alignment can collide.
  `git log` will show this file green the day before and red the day of.

* **A page that is slow on an EMPTY window is not slow because of its data —
  find the query that does not read `$1`/`$2`.** `/api/unauthorized/attributed`
  shipped on 2026-09-16 taking 78–99 s. The obvious suspect was the attribution
  ladder: ten correlated per-plate reads on `trip`, materialised three times in
  one `Promise.all` (the rows, the total and the tier distribution), over 175k
  trip rows on a `basic-xxs` box. It was the wrong suspect, and the measurement
  that said so took four curls:

  | window | segments | response |
  |---|---|---|
  | `days=1` | 5 | 98.6 s |
  | `days=3` | 16 | 78.2 s |
  | `days=30` | 123 | 84.1 s |
  | `from=2020-01-01&to=2020-01-02` | **0** | **67.0 s** |

  Cost flat against segment count, and 67 s on a window where the ladder never
  runs at all. That leaves exactly one query in the route: the one with no
  `WHERE` — `SELECT min(at) FROM driver_status_event`, called once per request
  by `/api/unauthorized/attributed` and `/api/driver/unauthorized` and by
  nothing else. **Before blaming the expensive-looking query, ask an empty
  window what the floor is.** It is one curl and it separates per-row cost from
  fixed cost outright.

* **An unfiltered `min(col)` needs `col` to LEAD an index; second position
  buys nothing.** `driver_status_event` carried `(local_day, status)` and
  `(driver_ext_id, at DESC)` — `at` appears, so it looks covered — and
  `min(at)` over the whole table was still a sequential scan.
  `sql/schema_v73.sql` adds the plain ascending `(at)`.
  `api/status_routes.js:147` runs the SAME `min(at)` **filtered** by
  `driver_ext_id = ANY(...)`, rides `dse_driver_idx` and is fast, so the two
  sat side by side in one codebase with a 60-second difference between them.
  `test/status_event_index.test.mjs` asserts the plan, not just the index:
  an index the planner declines has fixed nothing.

* **`upsertMany` rewriting a row that did not change is not free, and the
  collectors do it every tick.** Postgres has no in-place update: `ON CONFLICT
  DO UPDATE SET every_column = EXCLUDED.every_column` writes a new row version
  and leaves a dead tuple even when not one byte differs, and every sequential
  scan reads past all of them until autovacuum catches up.
  `src/sources/uber.js:1919` re-upserts **every status entry of every driver**
  into `driver_status_event` on every live tick (`LIVE_STATUS_SECONDS`, default
  120 s) — its comment calls that "idempotent by construction", which it is in
  its RESULT and was not in its COST. A table two days old was answering
  `min(at)` in 67–109 s. `src/db.js` now guards both writers with
  `WHERE (tbl.cols) IS DISTINCT FROM (EXCLUDED.cols)`. **Not `<>`:** that is
  NULL whenever either side is, so it would refuse both to fill a NULL and to
  clear a value back to NULL, and a provider sends both.
  `test/upsert.test.mjs` proves it on `xmin`, because the defect is invisible
  in the values — same rows, same bytes, before and after.

* **`trip_ext` and `trip_norm` DO NOT carry `person_key`, whatever a note
  telling you to fold on it may say.** `sql/schema_v18.sql` creates `trip_norm`
  as `SELECT t.* … FROM trip t` — BEFORE `sql/schema_v20.sql` adds the column —
  and a view's star is frozen at creation, so the column is not in it.
  `sql/schema_v62.sql` then rebuilds `trip_ext` as `SELECT t.* … FROM trip_norm
  t`, so `trip_ext` inherits `trip_norm`'s frozen star and not `trip`'s. **Both
  views are therefore two hops from the stored key and neither can read it.**
  This cost an afternoon in the driver-vs-account sweep: a hand-off document
  asserted "trip_ext CARRIES person_key, so this folds with no join" for three
  separate call sites — `/api/day`, `/api/playbook` and
  `/api/settlement/cash-exposure` — and all three were written that way and all
  three 500'd with `column "person_key" does not exist`. Verified against the
  replayed schema rather than argued about, and the one-liner that settles it in
  ten seconds is worth keeping:

  ```js
  // node, from collector/
  const { PGlite } = await import('@electric-sql/pglite');
  const { applySchema } = await import('./test/schema.mjs');
  const db = new PGlite(); await applySchema(db);
  await db.query(`SELECT column_name FROM information_schema.columns
                   WHERE table_name = $1 AND column_name = 'person_key'`, ['trip_ext']);
  ```

  Measured on the current schema: `trip`, `vehicle_driver_day`, `money_event`,
  `driver_payout_day` and `driver_statement_day` HAVE it (all five are on
  `sql/schema_v53.sql`'s rebuild list, together with `driver_platform_state`);
  `trip_norm`, `trip_ext` and the `driver_payout` VIEW do NOT. So: a query over
  `trip_norm` reaches the stored key through `JOIN_TRIP` (cheap — the join key
  is trip's primary key, so it is 1:1 and cannot multiply a row), and a query
  over `trip_ext` either joins the same way or uses `peopleCount()` /
  `personKey()`, the COMPUTED fold, which is the same value
  (`test/person_key.test.mjs`) and carries the merge register through
  `identityCase`. The computed form costs two `regexp_replace` calls per row and
  is affordable on a one-day or one-slot query and NOT on a whole-table scan —
  `sql/schema_v20.sql` measured that trade at 2,434ms against 129ms.

* **A count named `drivers` is a count of platform ACCOUNTS unless somebody
  made it otherwise, and on this fleet that is 75% too high.** Measured on
  production over `from=2026-06-01&to=2026-09-16`: `/api/drivers/cross-platform`
  reports **151 people holding 265 platform accounts**, and
  `/api/drivers/directory` holds **403 people over 800 distinct ids fleet-wide
  (1.99x)**. 56% of the people who held a car hold more than one account. A
  sweep of `api/*.js` found 23 sites computing `count(DISTINCT … driver_ext_id)`
  and most of them were rendered under the word "drivers" or "people".

  **The dangerous direction is the DIVISOR, not the count.** A count 24% too
  high makes the average it divides 19.4% too LOW, and nothing on the page looks
  wrong: `/api/day?day=2026-09-15` printed *"Drivers out 124 · 8.0 bookings each
  on average"* where the truth is *"100 · 9.9"*. Worse than a plain divisor is a
  numerator and denominator folded on DIFFERENT keys —
  `/api/alerts/by-driver` grouped its rows on the raw name while its `km` CTE
  grouped on `person_key`, so one man's three rows each got his WHOLE distance
  as their denominator and he appeared at 87.8, 2.66 and 1.39 alerts per 100 km
  where his real rate is 91.9. **On a leaderboard whose only purpose is choosing
  who to coach, splitting a person moves them DOWN it.**

  The rule, now applied across the sweep: fold on `PERSON_OF` wherever the label
  says drivers or people or a per-driver average divides by it; **leave a count
  that genuinely means accounts alone and keep its name** (folding it would hide
  a real distinction and is the same defect facing the other way); and where
  both readings are useful **return both and name both**, so a page can say "58
  people across 71 platform accounts". Pinned by
  `test/person_vs_account_counts.test.mjs`, whose 64 assertions were each proved
  by reverting the expression and watching them fail.

* **`driver_earnings_component` has no person key and cannot cheaply be given
  one.** It is the one table in the sweep where the fold is not affordable:
  `sql/schema_v42.sql` added the generated column to `money_event`, not to this
  table, and `sql/schema_v53.sql` rebuilds `person_key` on a FIXED list of six
  tables of which this is not one. A column added in a new `schema_v72` would
  carry the NAME fold and **not the merge register**, and would silently stop
  tracking `api/identity_map.js` the next time the register is edited — so doing
  it properly means adding the table to `bin/gen-schema-v53.mjs` and
  regenerating v53, which is a column drop and an index rebuild on a live table
  and a deploy of its own. Until then `/api/earnings/components` and
  `/api/revenue`'s component tree return the figure as `driver_accounts` and say
  so, rather than folding it badly or claiming it is people.

* **A `vehicle_driver_day` row can carry an account and an EMPTY name, and
  `driver_name IS NOT NULL` admits it — so a record gets counted as a human.**
  `sql/schema_v19.sql` builds a custody row whenever EITHER an id or a name is
  present, and `max(t.driver_name)` comes back `''` rather than NULL wherever a
  channel filed a blank. An empty name folds to `person_key` NULL, so
  `personKeyStored` falls back to the raw `driver_ext_id` and the row becomes a
  DISTINCT person. Every custody helper in `api/custody_sql.js` filtered
  `driver_name IS NOT NULL` and none of them excluded `''`, so a plate-day with
  one real custodian plus one blank-named channel row printed a leading empty
  name — `/api/unauthorized/list` returned `drivers = ", Kashif Ali Muhammad
  Ali"` and a `driver_refs` entry with no name and no link, beside an
  accusation. It is not a cosmetic defect: the custodian COUNT is what
  separates `sole_custodian` ("there is nobody else it could have been") from
  `ambiguous` in `api/unauthorized_sql.js`, so the two surfaces counted one
  plate-day two different ways and the disagreement was invisible. The
  predicate is `coalesce(btrim(v.driver_name), '') <> ''` everywhere now, in
  `api/custody_sql.js` and in `api/unauthorized_sql.js` `cust` alike; where
  such a record exists it is counted separately (`cust_any`) and the row SAYS
  how many custody records it cannot put a name to, rather than dropping them
  silently. Pinned by `test/unauthorized_attribution.test.mjs` §20 and §24.

* **A backtick inside a block comment that sits INSIDE a template literal ends
  the template, and `node --check` reports the error hundreds of lines away.**
  `api/unauthorized_sql.js` builds its whole lateral as one long template
  literal, and the house style puts long explanatory comments inside it. A
  comment that quotes a CTE name the way this codebase quotes identifiers in
  prose — with backticks — terminates the string mid-file. The module then
  fails to IMPORT, so every API test dies at load with a `SyntaxError` naming
  whatever identifier follows the stray backtick, and nothing points at the
  comment. Quote identifiers with `'single quotes'` inside that file, and after
  editing it run `node -e "import('./api/unauthorized_sql.js')"` — `node
  --check` treats a `.js` as CommonJS and is not the check that matters.

* **`test/collector_invariants.test.mjs`'s bare-interval-keyword rule reads
  ENGLISH PROSE inside `format()` as a column alias.** Any template literal
  containing `SELECT` is scanned for a token followed by `day|hour|month|year|
  minute|second|week` and then a comma — which is a real, invisible syntax
  error when it is a select list, and a false positive when it is a sentence.
  An evidence sentence reading "a custody record for the journey's own day, and
  the day record is …" failed the invariant. Reword the sentence rather than
  exempting the check: it catches a class of error `node --check` cannot see.
  `nearestJoin()` carries the same note for the same reason.

* **`verdict_reason` NEVER carries "N min behind" on an `unauthorized`
  segment, so any clock-skew guard that reads it off the row is a no-op on the
  population that matters.** `src/reconcile.js` writes that sentence only on
  its `clockSuspect` branch, which sets `verdict='unverifiable'`. An
  unauthorized segment's reason is always `no completed booking overlaps;
  nearest is a <p> trip N min away` or `no booking of any kind on this plate in
  the window, across …`. `api/unauthorized_sql.js` had a guard of exactly this
  shape and it fired on zero rows; the test that "proved" it seeded a reason
  string reconcile.js cannot produce for an unauthorized segment, so it proved
  the regex and not the guard. Worse, `clockSuspect` is computed FLEET-WIDE —
  `clockSkewMin()` is the median over every fix in the run and the threshold is
  60 minutes — so one plate whose tracker is hours out never trips it and its
  segments are issued as accusations with timestamps that are hours wrong. The
  skew has to be derived PER PLATE, from a neighbouring segment the reconciler
  *did* mark unverifiable, and/or from the constant-offset signature (three or
  more unauthorized segments on one plate whose `nearest_gap_min` agree within
  `RULES.matchToleranceMin` and exceed it).

* **`vehicle_driver_day.driver_ext_id` is NOT NULL but is often the EMPTY
  STRING, and `driver_name` can be NULL or empty.** `sql/schema_v19.sql` builds
  a custody row when EITHER the id or the name is non-blank, so a channel that
  names a driver without numbering them lands as `('', 'Sajid Gul Gul
  Muhammad')` and one that numbers without naming lands as `('y-7781', NULL)`.
  Three consequences, all of which changed a verdict rather than a label:
  filtering `driver_name IS NOT NULL` admits `''`, which folds to its own
  person key and becomes a DISTINCT custodian; counting custodians AFTER the
  name filter silently removes an unnamed one from a population a sentence then
  claims to be exhaustive; and emitting the raw `driver_ext_id` as a
  candidate's id produces a driver link to nowhere. Use
  `coalesce(btrim(driver_name),'') <> ''` for the list, count the unnamed rows
  separately, and synthesise `'name:' || person_key` for the link — which is
  exactly what `api/driver_routes.js` `resolve()` expects.

* **A segment can cross Dubai midnight, so `(started_at AT TIME ZONE
  'Asia/Dubai')::date` is not "the day of the journey".** `RULES.maxDurationHr`
  is 8. A journey opening 23:50 and closing 00:40 is the night-shift handover
  shape this fleet runs on, and keying custody on the start day alone reports
  one custodian and prints "there is nobody else it could have been" about a
  car whose keys changed inside the window. Range over
  `SEG_DAY(o) .. (coalesce(ended_at, started_at) AT TIME ZONE 'Asia/Dubai')::date`
  and name both days in the sentence when they differ.

* **`trip` has no `outcome` column — that lives on the `trip_norm` view — and a
  cancelled ride is a perfectly valid-looking booking if you only test
  `ended_at IS NOT NULL` on one side.** 3,490 of 25,451 Uber rows (13.7%) carry
  no `ended_at` and every one is a cancellation, so a predicate on `ended_at`
  filters them by accident; a predicate on `requested_at` does not. That is how
  a `rider_cancelled` request became the "after" side of a bracket and was
  quoted in an accusation as "their next Uber trip began 100 minutes after it
  ended". `src/reconcile.js` `findMatch` restricts its match set to
  `outcome === 'completed' || outcome == null`; anything that builds evidence
  out of trips must use the same set, or the two surfaces disagree about what a
  trip is.

* **An exclusion clause is only as wide as the CTE it runs over, and the
  sentence will not tell you it was narrowed.** The bracket's "no other driver
  has a booking on this car between those two" ran against an Uber-only,
  id-required set while claiming to be unqualified. The hotel channel names a
  driver on every booking and does not always carry an id, so a handover inside
  the gap was invisible twice over and the product printed its strongest claim
  against the person the car was taken FROM. Exclusions get their own CTE with
  no platform filter and no id requirement; the bracket SIDES stay on whichever
  channel the operator asked for.

* **An interval claim needs an interval test.** The same exclusion compared
  only the intervening booking's `requested_at` against the bracket's two ends,
  so a trip requested before the bracket's left edge and running through the
  gap did not break it. `coalesce(x.ended_at, x.requested_at) > b.ended_at AND
  x.requested_at < r.requested_at`, and widen the scan's lower bound by
  `RULES.maxDurationHr` so a long intervening trip is in the scanned set at all.

* **A `.catch(() => null)` on a fetch does not defend a page against a 200
  carrying the wrong body, and `[]` is truthy.** Every guard of the form
  `res.x || {…}` then converts a failed request into a MEASURED EMPTINESS: on
  `#segments` the band rendered "Nothing the seat sensor recorded in this
  window went unexplained" four inches above its own tile reading UNEXPLAINED
  13, and on the driver tab `cov.days_with_data` came back `undefined`, so the
  `=== 0` test was false and the page printed "across the 0 of 0 days the seat
  sensor actually watched. That is what was measured." Validate the SHAPE —
  `raw && raw.distribution ? raw : null` — and let a wrong body take the same
  path a thrown request takes.

* **Who was driving an UNAUTHORIZED journey is an inference at four different
  strengths, and only one of them is time.** Measured over
  `from=2026-06-01&to=2026-09-16`, all 120 unauthorized segments, Uber-only
  bracketing at a 240-minute cap: **bracketed 13, sole custodian 48, ambiguous
  26, unknown 33.** Two thirds of the feature is day-custody and absence. The
  cap is the whole argument and the distribution moves violently with it —
  uncapped 31 / 480min 18 / **240min 13** / 120min 8 / 60min 2 — because an
  uncapped bracket spans a day and a half of an idle car (L45235 on 2026-09-09
  has no trip on the day at all and still "brackets" off the 8th and the
  10th). Allowing Bolt and the hotel channel to bracket as well as Uber gives
  50 / 30 / 22 / 13 / 5 at those same caps. The ladder and its cap live in
  `api/unauthorized_sql.js`; `test/unauthorized_attribution.test.mjs` asserts
  each tier and proves each by reversion.

* **`driver_status_event` cannot name who drove an unauthorized journey, and
  waiting will not change that.** It looked like the strongest evidence
  available — the provider's own timestamp on ONLINE/ONTRIP/OFFLINE, every two
  minutes. Measured: the table begins **2026-09-14T12:53:35Z**, it is
  append-only with no backfill, and only 7 of the 120 unauthorized segments
  fall after that instant. On all 7, **every candidate was OFFLINE for 100% of
  the window or had no event that day at all** — it named a driver on 0 of 7.
  That is structural rather than a small sample: an unexplained journey is by
  definition one no channel booked, which for an Uber-fleet driver means the
  app was off, so "exactly one person ONLINE across the window" is close to
  unfalsifiable-in-the-positive on exactly the population it would be applied
  to. It also carries **no plate column** (`sql/schema_v70.sql`; only
  `driver_status_now` has one), so there is no path from a plate and a time to
  a person through it at all — every status query must start from a candidate
  set you already have. Kept as CORROBORATION only, never as a tier.

* **`/api/unauthorized/list` aggregates raw `driver_ext_id`, so 12 of 120
  segments carry a second accused name that is the same human.** It hand-rolls
  `jsonb_agg(DISTINCT jsonb_build_object('name', v2.driver_name, 'id',
  v2.driver_ext_id))` instead of using `custodyRefs()` from
  `api/custody_sql.js`, which is `DISTINCT ON (PERSON_OF(v))` and exists three
  files away for exactly this reason. Verbatim from production: L12615
  2026-08-29 returns `Fahad Ali Amjad Ali` AND `FAHAD ALI AMJAD ALI`; L63027
  2026-09-10 returns `Muhammad Ahmad khan` and `Muhammad Ahmad Ghulam Qadir`
  (one register entry in `api/identity_map.js`); L44305 2026-09-07 returns
  THREE names for one man. Raw ref counts across the 120 are 0:33 / 1:46 /
  2:32 / 3:8 / 4:1; folded on `personOf()` they are 0:33 / 1:58 / 2:28 / 3:1.
  `/api/segments` over the same table folds correctly, so the two pages
  disagree about how many people an accusation names. **Still unfixed in
  `api/server.js`** — `/api/unauthorized/attributed` does it correctly, and the
  old route should be switched to `custodyRefs`/`custodyNames` next time it is
  touched.

* **Postgres refuses a bind that supplies more parameters than the statement
  names.** `bind message supplies 5 parameters, but prepared statement requires
  4`. Four sibling queries in one route were being handed the same parameter
  array, and the one that did not reference the last placeholder failed at
  bind — not at parse, so it looks like a data error rather than a wiring one.
  Pass each query exactly the parameters it names.

* **`win()` widens the window's upper bound and `winDays()` does not, so
  `` `${to}T00:00:00Z` `` parses to NaN on half the routes.** `win()` returns
  `2026-09-16 23:59:59.999` (so a bare date does not drop the last day) and
  `withDriver()` passes that form; `range()`/`winDays()` return a bare
  `2026-09-16`. SQL's `::date` truncates either, which is why this never
  surfaces in a query — but any JS day arithmetic over the window (a coverage
  note saying "27 of 108 days") silently becomes NaN on the driver-scoped half
  of the product. Slice to ten characters before parsing.

* **The response cache keys on the whole URL, so a page whose picker is
  thirteen addresses over ONE query pays for the query thirteen times.**
  `/api/performance/fleet` runs the same scan whatever period is asked for —
  only which period gets tabled differs, and that is JavaScript over a result
  set already in memory — but `?period=2026-05-01` is a different key from
  `?period=2026-06-01`, so each chip was a fresh scan. Measured on production
  2026-09-14, cache-busted: the week grain is 4.7s and **the month grain is
  18.7s**, because thirteen months plus four of baseline is the whole record
  for this fleet. Warmed, both answer in 0.4–0.5s — but only on the page's
  default key, which is the one `api/warm.js` holds. The fix is to hold the
  SHAPED CONTEXT in the route module, keyed on the same data version
  `api/cache.js` uses (the latest finish of a collection run or a rollup) so it
  is valid exactly as long as the data has not moved, with an in-flight map
  beside it so two readers arriving together on a cold key run one scan rather
  than two. `test/performance_record.test.mjs` counts the scans through a
  proxied `query` — a timing assertion on a fixture that small would pass
  either way.

* **`test/mount.mjs` spreads every `api/*_sql.js` export LAST, over the named
  helpers above it — so a new export silently replaces one of them.** The
  injection set is `{ q, wrap, …, GRAINS, …, ...allSqlModules }`. `api/window.js`
  exports `GRAINS` (the product's grain table, with `day` and `quarter` in it)
  and the mounted slice of `api/server.js` uses it; `api/performance_sql.js` was
  written exporting a two-entry `GRAINS` of its own. Nothing throws — every
  route in the harness simply stops recognising half the grains, **in the tests
  only**, which is the worst place for the test application and the real one to
  differ. Renamed to `PERF_GRAINS`, and `test/sql_module_names.test.mjs` now
  fails on any export of an `api/*_sql.js` module that shadows a named helper or
  collides with another `_sql.js` module. Three names *are* shared on purpose —
  `CANCEL_CASE`, `DROPPED_SQL`, `DECLINED_SQL` — and the test asserts they are
  the identical binding rather than taking it on trust.

* **`tableFrom`'s column renderer is `render:`, not `fmt:`** (`api/public/ui.js`
  — the cell is `c.render ? c.render(r) : plainCell(c, r)`). A column written
  with `fmt:` is not an error: the option is ignored and `plainCell` prints the
  raw value, so a column holding an object renders `[object Object]` and a
  column holding a number loses its unit. Two new pages were written with `fmt:`
  throughout and the browser render is where it surfaced — 110 occurrences of
  `[object Object]` on one page. `bin/render-audit.mjs` counts those strings in
  the body text for exactly this reason; run it before believing a new table.

* **A grid item is `min-width: auto` by default, which is the MIN-CONTENT width
  of whatever is inside it — so a `.tscroll` in a grid cell never scrolls and
  the PAGE scrolls sideways instead.** At 400px the two halves of a panel
  refused to narrow below 508px and pushed the document 147px sideways, while
  the identical table on `#top-performers` sat happily inside its own scroller.
  The scroller cannot do its job until the grid item is allowed to be narrower
  than its contents: `.pcol{min-width:0}` in `api/public/app.css`. Note that
  **every page in this product already overflows 24px at 400px** from the nav
  strip, so measure against a control page rather than against zero.

* **Uber DOES publish a per-trip fare now, and the comment in
  `sql/schema_v18.sql` saying it does not is stale.** That comment — "The Uber
  trip export has no fare column at all, so price is NULL on every Uber row" —
  was about the trip export; the payments walk fills `trip.price` afterwards.
  Measured from `/api/revenue` on production 2026-09-14, priced bookings against
  all bookings, per month: 2025-09 25,711/28,210 · 2025-12 24,101/26,649 ·
  2026-02 22,638/25,437 · 2026-03 5,091/6,065 · 2026-06 9,066/10,047 ·
  2026-08 11,248/12,445 — 89% to 91% every month back to the start of the
  record, and 100.0% of the bookings that *could* carry a fare, the remainder
  being cancellations that charged nothing. So a gross trip-value figure over
  `sum(price) FILTER (has_fare)` covers this fleet's main channel and is what
  `/api/performance/*` ranks on. It is still **not** the fleet's receipts: Uber
  takes 25% out of it, Yango around 23%, and the driver has already pocketed any
  cash — `driver_day.money` remains the receipts basis.

* **An expression exported for reuse cannot depend on what its callers happen
  to filter.** `CANCEL_CASE` in `api/cancellation_sql.js` opened with
  `WHEN n.outcome <> 'not_completed' THEN NULL`. A NULL outcome makes that
  inequality return NULL rather than true, so the branch does not fire and the
  row falls through to `ELSE 'unattributed'` — and **every FMS telematics
  journey has no outcome at all**, because `sql/schema_v18.sql` gives one only
  to bookings. It was invisible while the single caller filtered `is_booking`
  in its own WHERE; the first surface to reuse the expression without that
  filter counted 9 telematics rows out of 13 as unattributable cancellations.
  `IS DISTINCT FROM` is the fix.

* **A duplicate key in a JavaScript object literal is silent, and the screen is
  where it shows up.** `mockapi.mjs`'s `/api/kpis` fixture declares
  `completed_trips`, `cancelled_trips` and `bookable_trips` part-way down the
  object. New counts added beside the rates at the TOP were shadowed by them,
  and the desktop tile drew 225 cancellations over a breakdown summing to 219.
  `test/today_trip_breakdown.test.mjs` now asserts each of those keys is
  declared exactly once. And when deleting a block from that fixture, check the
  last line: the keys after it often share a line, which is how `drivers`,
  `revenue` and five others were removed with it — caught only by
  `test/mockapi.test.mjs` comparing the fixture's shape against the real route.

* **A driver with no trip is not a driver who was not working, and the
  collector was built on the opposite assumption.** `uber_timeline` asks Uber
  once per driver per window, and the scheduled tick asked only about drivers
  with a trip in the last two days, on the recorded grounds that asking about
  the rest "buys a timeline that is empty by construction — they were not
  working". A driver who comes online at 07:00 and is offered nothing has an
  ONLINE event and no trip. Measured: 1–6 people a day were online with no
  trip among those the narrow set reached, and 39 a day could not be reached at
  all — permanently, because the whole-roster sweep that would have found them
  **had no cron and last ran 2026-08-27**.

  The saving was never the point either. `MAX_WINDOW_DAYS` is 30, so **a window
  of up to a month is ONE request per driver** — a two-day whole-roster ask
  costs the same ~280 requests as the thirty-day sweep, which wrote 132,038
  rows with its two fleet runs finishing 97 seconds apart. The tick asks about
  the whole roster now (`roster: true`), with `UBER_ROSTER_CRON` running the
  thirty-day pass weekly to repair history as Uber's 31-day window slides.
  **If Uber starts refusing the session cookie, this is the first thing to
  reconsider** — it is roughly 3.7× the request rate — and the fallback is
  `roster: false` plus the weekly sweep alone.

* **"We never asked" has to mean nobody asked, by any route.**
  `/api/online-time` chose between `not_asked` ("no evidence either way") and
  `absent` ("Uber was asked and had nothing") by reconstructing the incremental
  tick's selection rule, and knew nothing about whole-roster runs. So across
  2026-07-28 to 2026-08-27 — the month the sweep actually covered — it reported
  **44–49 people a day as never asked about**, people Uber had been asked about
  and returned nothing for. It reads `collection_run` now (`mode='roster'`,
  `status='ok'`, `window_start <= day < window_end`, per fleet). `window_end`
  A PARTLY COVERED DAY IS NOT AN UNCOVERED ONE, and getting this wrong the
  first time cost the fix most of its value: a run stores the instant it woke
  as its window end, so its last day is covered only up to that moment — and
  for the three-hourly tick that last day is **always today**, the day the page
  is read. Excluding it outright left 37 people on 2026-09-11 reading "we never
  asked" over a pass that had run at 16:18 Dubai. So coverage carries how far
  into the day it reached (minutes from that day's Dubai midnight, capped at
  1440), and a pass counts when it ran **past the start time the reader set** —
  which is the question the page asks. A pass that stopped before it claims
  nothing, and with no start time only a whole covered day counts. The sentence
  names the cut-off when the day is partial.

* **Only Uber publishes a timeline; every other channel publishes finished
  trips, and a trip is a ONE-SIDED bound on when somebody came online.** A job
  cannot be given to a driver who is not online, so a trip at 06:19 proves they
  were there by 06:19. A trip at 12:14 proves nothing about the morning — the
  gap between coming online and the first job is a median 68–73 minutes on this
  fleet, p90 197–380, max 907. **The evidence may clear somebody and must never
  accuse them.**

  `/api/online-time` gathered that evidence from Uber trips alone, which made
  it useless for exactly the people it could have helped: no Uber trip means no
  Uber timeline, which is what puts a driver in the grey bucket in the first
  place. Measured on production 2026-09-10, **0 of the 72 unjudged rows carried
  a first trip**, while four of them were driving hotel jobs that day — and
  three of the four sat in `cannot_earn`, so an operations page told somebody
  they could not take work on a day they took five jobs. `can_earn` is read off
  the **Uber** standing; it says nothing about the hotel channel.

  So the aggregate is split in two and both halves are needed:
  `platform = 'uber'` still decides `awaiting_feed` (only an Uber trip can mean
  Uber's timeline is behind), and `platform <> 'fms'` gathers the evidence. FMS
  is excluded because it watches cars: a GPS journey is not somebody being
  given a job.

* **A caption built from flat per-basis totals stops adding up the moment a
  basis becomes judgeable.** The "cannot be judged" tile listed its states from
  totals that count every row of a basis, judged or not. That held only while
  no basis could ever be judged; when a driver could be cleared by a trip while
  keeping the basis that explains the missing stamp, the caption named 4 states
  under a figure of 5. Breakdowns of a filtered figure must be **counted over
  the filtered rows**, not assembled from unfiltered ones.

* **Bolt files an OFFER as a trip row and Uber does not, so a cancellation
  count is not comparable between two drivers on different channels.** Uber's
  export contains dispatched trips; the offers that preceded them are not in
  it. Bolt's portal returns `driver_did_not_respond`, `driver_rejected` and
  `offer_rejected` — a broadcast offer the driver let go past, sent to several
  drivers at once, leaving nobody waiting.

  Measured over 2026 to date: of 7,032 driver-attributed cancellations
  fleet-wide, **5,307 are declined Bolt offers**, 566 are jobs accepted and
  then abandoned, and 1,159 are Uber `driver_cancelled`. Added into one number
  that count ranks people by which app they work — the worst "driver" on the
  page was a Bolt-only driver with 433 offers he did not take and 7 jobs he
  dropped, above every Uber driver who abandoned a real dispatch.

  It reaches the RATE as well, because Bolt's offer rows are bookings:

  | | median cancellation rate |
  |---|---|
  | the 53 people who only work Bolt | **64%** |
  | the 68 people who only work Uber | **15%** |

  That is two companies writing their logs differently, not a four-fold
  difference in behaviour. **The comparable denominator is `accepted`** —
  bookings minus the offers that never became a dispatch — which
  `api/cancellation_sql.js` now returns beside the split counts `dropped` and
  `declined`. Any new surface that ranks or judges drivers on cancellations
  must use those, not `by_driver` and not `cancelled / bookings`.
  `test/cancellation_split.test.mjs` pins it with a fixture where the two
  orderings disagree.

* **The busiest four hours in the dataset are real, and were nearly
  "corrected" away.** 1 January 2026 carries 1,273 cancellations against a
  normal day's ~180, 87% of them in Dubai hours 00:00–03:59, with Bolt filing
  1,040 bookings and only 49 completions. That looks exactly like a backfill
  whose timestamps collapsed onto the first day of a collected range — and it
  is not. It is New Year's Eve: the hours form a demand curve (174 → 528 → 493
  → 115) where a clamp would collapse onto one instant, 1 January is the only
  day in the data with a 04:00–10:00 trough, Bolt's history runs back to
  November 2025 so there is no range start to clamp to, and the statuses are
  offers rather than completions. **Before re-dating or deleting a spike,
  check the shape of it.** A pile-up has no shape.

* **A window bound on a raw timestamp is four hours out of step with every
  other figure on the page.** `local_day` is
  `(requested_at AT TIME ZONE 'Asia/Dubai')::date` — `sql/schema_v18.sql:84` —
  and Dubai is UTC+4, so the calendar day `2026-08-01` begins at
  `2026-07-31T20:00Z`. A predicate written `col BETWEEN $1 AND $2` against the
  pair `win()` builds binds those dates as UTC midnights in a UTC session: it
  drops 00:00–04:00 Dubai on the window's first day and picks up the same slice
  of the day *after* the last one. `win()` widens the upper bound to
  `23:59:59.999`, so the bound **looks** careful; the lower one is the half
  nothing widened.

  This has now been found and fixed **four separate times** — the driver detail
  page (283 trips against a stored 285), then `/api/cancellations`, the whole
  vehicle detail page, the cohort comparison and the map day picker, all in one
  sweep on 2026-09-10. Measured on production that day:

  | surface | bounded on `local_day` | bounded on the raw timestamp |
  |---|---|---|
  | cancellations, `period=today` | 77 | **65** |
  | cancellations, `period=week` | 354 | **343** |
  | cancellations, `period=month` | 856 | **846** |
  | L36397 trips, `period=today` | 26 (directory) | **25** (its own page) |

  **The shorter the window, the larger the share of it that is wrong**, and the
  live figure is both the shortest window and the one on screen. Over ten days
  the two often agree exactly, which is how it keeps surviving review.

  Bound on `local_day` where the query reads `trip_norm`; use
  `dubaiSpanSql()` from `api/window.js` for a table that has only a raw
  timestamptz — `alert.occurred_at`, `telemetry_snapshot.captured_at`,
  `occupancy_segment.started_at`. Pass `winDays(req)`, not `win(req)`.
  `test/dubai_day_window.test.mjs` proves the behaviour and then greps every
  `api/*.js` for the pattern, so a fifth occurrence fails the suite rather than
  waiting to be re-measured.

* **A migration that DROPs a column fails on production and passes in the
  tests, because the tests build a fresh database.** `sql/schema_v53.sql` drops
  and re-adds `person_key`; `sql/schema_v62.sql` defines `trip_ext` as
  `SELECT t.*` over `trip`, so the view depends on that column. On a fresh
  replay v53 runs at 53 and the view is created at 62 — nothing blocks it. On a
  database that already exists, every view is already there and the drop is
  refused. It failed on **every boot since v62 shipped**, the ledger does not
  record a failed file so nothing accumulated, and the stored `person_key`
  quietly stayed on an old register while `api/identity_map.js` grew to 130
  entries in front of it. **The pages folded; the money did not.**
  The fix reads the dependent view definitions out of `pg_get_viewdef()`, drops
  them, rebuilds, and recreates them — no second copy of any view, and a view
  added tomorrow is handled by the same code. Dropping them and leaving a later
  file to recreate them does NOT work: the ledger skips a file whose sha it has
  seen, so that file never runs again.
  **Test a migration against the production SHAPE, not a fresh database.**
* Backticks inside a JS template literal, and backticks inside a bash heredoc —
  both silently break, differently. **Hit again 2026-09-07**: a prose comment
  written *inside* a SQL template literal quoted `const [spec] =` in backticks
  and took `api/vehicle_routes.js` down with `SyntaxError: missing ) after
  argument list`, pointing at a line 200 characters away. Comments inside a
  template literal are still inside the literal.
* **A shared placeholder detector is diluted by a second channel.** The
  compliance page decides a licence date is "a default, not a date" when one
  value covers >=50% of the dated rows. That was measured fleet-wide, so the
  94 hotel placeholders (94 of 94) would have fallen to 94 of 239 the moment
  Yango filed 145 real dates — the detector silently stops firing and 94 rows
  begin rendering as real expiries, with `src/insights.js` raising "stand the
  driver down" for each. **A default is a property of a FEED**: scope the share
  to the channel the mode came from. Same for the licence number.
* **A rule that fails closed still fails open if nothing withdraws its old
  answers.** `src/identity_link.js` skips a phone on three records — but only
  ever INSERTed, so a pair linked while the number sat on two records stayed
  linked once a third appeared. Any new channel that files phone numbers
  creates exactly that. It now deletes links the run no longer produces,
  sparing the ones a person rejected or confirmed.
* **`rowCount` (node-postgres) vs `affectedRows` (PGlite).** A count read off
  one is `undefined` under the other — so a guard passes in the tests and
  reports nothing on production. Use `RETURNING` and count the rows.
* **A JS ARRAY bound to a JSONB column passes on PGlite and fails on
  production.** node-postgres encodes an array parameter as a Postgres array
  literal — `pg/lib/utils` `prepareValue([{a:1}])` is `{"{\"a\":1}"}` — and a
  JSONB column answers `invalid input syntax for type json`; PGlite types the
  parameter from the column and sends JSON. A plain object is stringified by
  both. Measured 2026-09-23: the first run of 942f255 stored Bolt's balance
  summary and failed every ledger-day write for both fleets, because
  `payout_lines` is an array only on a day that carries a payout — so the
  21 Sep payout the table was built to hold was the row that broke it.
  `JSON.stringify` every JSONB value at the write (`ledgerRow()` in
  `src/sources/bolt_balance.js`), and test a new JSONB write through
  `prepareValue`, not only through PGlite.
* **`JSON.stringify(x).slice(0, N)` into a JSONB column is a time bomb.** A
  sliced JSON string is not JSON: Postgres answers `invalid input syntax for
  type json` and the whole batch rolls back, so one oversized record costs
  every row beside it. `rawJson()` in `src/roster.js` stores the record whole
  or a small object saying how big it was — never a fragment.
* `array_remove(array_agg(...), NULL)` removes NULLs and **not empty strings**,
  so a provider filing `''` beats a real value from another channel in a
  coalesce. `nullif(btrim(x), '')` inside the agg.
* A `LEFT JOIN` inside an aggregate does not just add rows to the output — it
  multiplies the rows the aggregate is computed over. A join that looks
  harmless because the query `GROUP BY`s afterwards is the most dangerous kind:
  the row count looks right and every `count(*)` and `sum()` is wrong.
* A raw `DATE` from node-postgres stringifies as `"Sat Aug 01"`, not
  `"2026-08-01"`. Use `String(d).slice(0, 10)` only after checking which it is.
* `CREATE OR REPLACE VIEW` can add a column but never remove one. Rename the
  view instead of editing an earlier migration — the ledger skips unchanged
  shas, so editing v23 later silently reverts the fix.
* Tests pinned to a literal source spelling break on refactors that do not
  touch the invariant. Pin the PROPERTY, and derive the list from the one place
  that enumerates it. `collector_invariants` has been broken this way twice.
* The production API caches. Append `&_=$RANDOM`.
* Chromium in this sandbox has **no route to the internet**. Use
  `bin/prod-mirror.mjs` (:8200, production bytes) or `bin/live-ui.mjs` (:8100,
  working tree against production data), and pass
  `executablePath: '/opt/pw-browsers/chromium'`.
* `pkill -f "node test/…"` **matches its own command line**, so `until ! pgrep
  -f …` never fires and a `pkill` can kill the shell issuing it. Wait on the
  output file's tally line instead.
* A python heredoc and a test run in one backgrounded command are **two
  commands**. A failed `assert` prints a traceback nobody reads and the suite
  then passes against the unchanged file. This has produced a false "fixed"
  claim twice. Verify the edit landed (`grep` the file) before believing a
  green run.
* Two suite runs writing to one output file clobber each other and lose whole
  blocks of results. Check `ps` for a live `run-all.mjs` before starting one.
* `new URL(u).host` carries the **port**; `.hostname` does not.
* An express fixture that promises a `content-length` it never sends poisons the
  keep-alive socket for the *next* request — a fixture bug wearing a product
  bug's clothes, one run in three.
* **`WHERE next_at IS NOT NULL` over a `lead()` deletes the newest fact.** Uber
  sends ONLINE as a repeated heartbeat and stops sending it while a driver is on
  a job, so the span with no successor is the one belonging to somebody
  currently working. It was in four of the five places that built a span and it
  cost 125 driver-hours in one day; `api/online_span_sql.js` is the one
  definition now. Before writing a span from an event stream, check whether the
  opening event is a TRANSITION or a HEARTBEAT.
* **An open interval must not be closed at `now()` when the collector's clock
  is behind it.** Repairing the above by running the last ONLINE to `now()`
  swaps one invention for another: everything between the last collection and
  now becomes availability nobody asked about. Close an open interval at the
  earliest of now, the grain being drawn, **and the last successful run of the
  feed that would have told you otherwise** — and carry out which bound it was,
  because "still running" and "we stopped asking" are opposite claims that look
  identical on a chart.
* `/api/driver/day` derived its position feed from **that day's trips**
  (`api/driver_routes.js`), so a driver with zero trips got `fixes: 0` — which
  is exactly the cohort any "online but idle" question is about. **Fixed
  2026-10-13**: the car is now also found from **Uber's own status rows** in
  `telemetry_snapshot` (source `uber`): src/sources/uber.js writes one row per
  status change with the plate AND the whole driver overview in `raw`, so
  `raw->'driverInfo'->>'driverUuid'` names who was working in that car at that
  instant. Two things about those rows that cost time: `polled_at` is NOT
  advanced on conflict (upsertMany updates only the columns a row carries, and
  the Uber rows carry no polled_at), so a row is evidence at `captured_at`
  only, never an interval; and only ONLINE/ONTRIP rows are evidence of working
  in the car — OFFLINE only says the app had the vehicle against the account,
  which both drivers of a shared car can have overnight. Positions are kept to
  the hours the car was his (api/day_movement.js custodyWindows), never a
  shared car's other shift.
* **An Uber status row from before midnight is evidence only while it is the
  car's latest.** The day route reads the previous evening's rows so a shift
  that began at 23:40 still finds its car. But a row from 21:00 naming A,
  followed by one at 23:00 naming B, does not put A in the car at 00:00 —
  keep only the last row per plate before the day began (`inForce` in
  api/driver_routes.js). Found by review 2026-10-13: without it, a driver who
  handed the car over at 22:00 was given the next driver's night.
* **`href(view, param, sub, extra)` already carries `?period=`.** A sub of
  `day?on=2026-10-12` built `#driver/X/day?period=month?on=2026-10-12`; the
  router reads the period as `month?on=2026-10-12`, the day as missing, and
  the page lands on the "addressed as" note. Every day link the 2026-10-13
  rework added did this. Put query keys in `extra`, which merges them into
  the one query string.
* **The channel ramp tokens (`--c-<ch>-engaged|available|idle`) exist only
  under Arkiv.** A fallback of `var(--c-<ch>)` paints all three steps one
  colour in the old skin, so a passenger aboard, moving and stopped read the
  same. The fallback is `color-mix(in srgb, var(--c-<ch>) N%, transparent)` at
  100 / 62 / 34. And an inline `background:` shorthand wipes a class's
  `background-image`, so the "no seat reading" stripe never showed — set
  `background-color` inline when a class draws a pattern.
* **The access shaper nulls a field, it does not remove the object.** A role
  holding bookings only as totals (Fleet technician) receives
  `movement.windows[].shared: null`; page code that reads `.length` on any
  BK/VEH/LOC path throws for that role. Read every classed field as possibly
  null, and say the withheld class with `withheldSentence()` — never "No
  booking" or "no car is on record" about a day the role is not shown.
* **A point-in-time view of the fleet undercounts a parked yard by about four
  fifths.** Many FMS units sleep when the car is parked and wake every few days
  for 2–8 fixes (others report all day — it is the unit, not the make); dead
  CABMAN units send nothing. `/api/where/fleet` saw 1–4 cars at the Al Doha St
  yard while 13–15 had been parked there (measured 2026-10-14). A "where are the
  idle cars" answer needs each car's LAST POSITIONED fix with its age, never a
  snapshot. And `/api/vehicles/directory`'s `last_fix` is the newest telemetry
  row from ANY source, including Uber's coordinate-free status rows — it is not
  a last position; `/api/where`'s "last position on record" (lat IS NOT NULL) is.
* **"Moved" from a maximum speed is wrong for a parked FMS car.** GPS jitter on
  a stationary unit reads 15–24 km/h and 1–3 km in a day; every low-speed
  "moved" day sampled on 2026-10-14 was one stop of about 1,430 minutes. Decide
  movement from distance and stop structure (`/api/where`), not `max_speed`.
  And CABMAN writes no journeys, so every "days moved" built on `trip_norm`
  (the directory, the #vehicles cohorts, `/api/economics/assets`) cannot see a
  CABMAN car driven without a booking.
* **FMS rewrites a stored fix's status later.** It re-sends the same
  `tracktime` with a new `vehiclestatus` and the upsert overwrites the row: L46172's
  fix at 2026-10-13 06:59:54Z read Moving at 21.4 h of silence and Inactive at
  21.9 h. A parked car can read "Moving" for 20 hours. "Inactive since" must be
  captured when the change is seen; it cannot be read back from history.
* **Every vehicle status table is overwritten in place.** `vehicle_profile`,
  `vehicle_document` have no time in their key and `updated_at` is first-insert
  time only, so the day a car went INACTIVE (Uber), was suspended (Bolt) or set
  to repairing (Yango) is gone by the next 30-minute poll. A car-state history
  has to be written on purpose — `driver_rating_history` is the precedent.
* **Long stays at the configured charging sites are not garage time either.**
  The two busiest dwell addresses in FMS (48 51st St – Al Garhoud, Production
  City Plot C23) are the operator's `CHARGING_SITES` and shift points; working
  cars gather there. Same ruling as the charging trap below: a place is a
  suggestion for a person to confirm, never a record.
* Online spans are **clipped to the Dubai day**, so a shift that began 23:43 the
  night before reads as `00:00`. Never print that as a start time; read the
  un-clipped ONLINE transition.
* `put()` in `src/insights.js` arbitrates a fleet row on
  `(code, entity_type, entity_id)`. If `entity_id` is a constant, every row
  overwrites the last and **the oldest in the batch survives** — and two fleets
  silently replace each other. Has happened twice: `tracker_feed_dark`, then
  `drivers_online_no_trips`.
* Charts are drawn at the host's measured width (`chartBox()` in
  `api/public/charts.js`). A fixed `viewBox` stretched by CSS scales the TEXT
  too — it was 1.514× on a 1440px window and 0.44× in a narrow column.
* A chart's y-axis formatter is **not** its tooltip formatter. `valueFmt` is the
  tooltip; `axisFmt` is the axis. One serving both put "10 bookings" on every
  gridline, 28px outside the panel.
* **Both services run `migrate()` on boot, and a deploy starts them together.**
  `src/index.js:20` and `api/server.js:5533`. That was free while every file was
  additive — two processes racing `CREATE TABLE IF NOT EXISTS` cost nothing. It
  stopped being free the moment `schema_v53.sql` began dropping nine views,
  rebuilding six generated columns and putting the views back: the two boots
  took locks on the same objects in different orders and Postgres killed one
  with `deadlock detected`. The killed file is not recorded, so the next boot
  did it again. `src/db.js` now takes `pg_advisory_lock` on a client checked out
  of the pool — *checked out*, because a session lock taken through `pool.query`
  is released the moment that query's client goes back to the pool, which is no
  lock at all. It **waits** rather than using `pg_try_advisory_lock`: a service
  that skipped migrations to avoid a wait would go on to serve against a schema
  it had not applied.
* **A bare `::int` cast rounds in Postgres, and every other minute-of-day
  figure in this codebase floors.** `/api/driver/day`'s online spans cast
  `extract(epoch …)/60` straight to int, so 08:34:46 rendered as minute 515;
  `collected_to_min` uses `floor()`, `last_event_min` is `hour*60+minute`, and
  `api/online_routes.js`'s `minsInto` is `h*60+m` — all floors. The Online Time
  page therefore said a driver went online at **08:34** while the driver-day
  band drew **08:35** for the same event, on two pages, for months. It became
  a same-page contradiction the moment `closed_by: 'collection'` asserted the
  band's right edge IS the collection reach: measured on production
  2026-09-10, a run finishing 13:17:52 gave a band ending 798 (13:18) beside a
  caption reading "last reached 13:17". `collected_to_min` is the figure that
  cannot move — rounding it up claims we asked Uber about seconds we did not —
  so the spans floor. A minute of the day is the minute an instant falls IN.
  **Residual, and it is inherent:** a band drawn on a minute grid can be up to
  a minute wider than the duration it represents (514→617 draws 103 for
  102.23 real minutes, and `driver_day.online_min` correctly stores 102). No
  surface prints both — `cohort.js` renders `online_min` in hours — but a
  future one must not put them side by side without saying which is which.
* **A fixture that redraws on every request cannot certify agreement between
  two surfaces.** `mockapi.mjs`'s `/api/trips/daily` built its series inside the
  handler with unseeded `Math.random()`, so two calls seconds apart returned 66
  and 80 for the same day. The phone Today screen reads that endpoint TWICE per
  render — once for the claim, once for the chart — so the screen disagreed
  with itself off the fixture alone, recreating the exact production bug
  `api/public/m/screens.js:265` fixed and documents ("68 and 56 for the same day
  on the same screen. One today per screen"). Any test comparing two surfaces
  against such a fixture is a coin flip wearing an assertion's clothes. Measured
  2026-09-10: production's `/api/trips/daily`, `/api/day` and `/api/kpis` all
  said **247** for today; the mock said **65**, **215** and **2,043** on one
  render. The series is now built once per Dubai day from a deterministic
  wobble, and `TODAY` is written down once for every endpoint that speaks about
  it.
* **`mockapi.mjs`'s `/api/kpis` ignores `from`/`to` entirely** — it takes `req`
  and never reads it, answering at the thirty-day scale whatever window it is
  asked for. On a today-only window the phone sub-line therefore reads "2,043
  across 56 drivers and 52 vehicles" beside a claim of 215 bookings today. The
  real endpoint honours the window (`api/window.js` exists for exactly this),
  so the mock is the thing that is wrong. **Not yet fixed** — every windowed
  figure in that constant would have to scale together, and it is a wider change
  than the one it was found inside. Anything asserting a windowed KPI against
  the mock is asserting nothing.
* **"Something is answering on the port" is not "that server can serve today".**
  `test/run-all.mjs` adopted whatever was listening on :8099 on the strength of
  `GET /api/kpis?days=1 → 200`. `test/preview.mjs` mounts the SAME real
  handlers and defaults to the SAME port, and seeds `2026-08-01`..`2026-08-31`
  hard-coded — so it answers that probe perfectly and every today-only window
  reads an empty day. `phone_today_only.test.mjs` reported two failures against
  a product that was correct, and the search went into the product before it
  went into the port. Probe a server for the DATA the tests need, not for a
  pulse; `run-all.mjs` now asks `/api/trips/daily` about today and, if the
  answer is empty, leaves the squatter alone and starts its own mockapi on a
  kernel-assigned port.
* **A background run started beside a `cd` can start in the wrong directory,
  and an untimed wait then hangs for ever.** A tool call run in the
  background shares the shell with the calls beside it. On 2026-09-24 a
  parallel command's `cd ..` meant `node mockapi.mjs` looked for
  `/home/user/Complete-Dashboard/mockapi.mjs` and died, and `until curl …; do
  sleep 1; done` waited for it all night. Worse, when a later run brought a
  mock up on the same port, the stale loop woke and ran `npm test` from the
  wrong directory. That was harmless this time (enoent), but it could have
  written over the new run's log. Start background runs with absolute paths,
  bound every wait (`for i in $(seq 1 60)`, and check the server's PID is
  still alive), and never launch one in parallel with a command that changes
  directory.
* **/icons, /fonts and /vendor are served IMMUTABLE for a year (server.js), so
  a file changed under its old name never reaches a returning browser.** The
  FleetMirror rebrand first replaced icon-192.png and the rest in place,
  which would have left every browser and phone that had ever fetched them
  showing the old icon for a year. Caught before it deployed. The icons now
  have new names (`fleetmirror-*.png`), made by bin/make-icons.mjs from
  `brand/fleetmirror-on-dark.png`, and `test/brand.test.mjs` fails on an old
  name. Anything new in those three folders gets a new file name.
* **The product is FleetMirror; "Fleet" is also a SECTION.** The brand
  (renamed 2026-09-24) is printed in index.html (`<title>`, the iOS title, the
  old rail), manifest.webmanifest, shell.js (Arkiv masthead) and m/app.js and
  m/screens.js (the phone). The mark paints from the `--logo` token, never from
  a file named in a component. A search for "Fleet" hits dozens of section and
  column labels that are NOT the brand. `test/brand.test.mjs` names every
  place the brand lives.
* **A default applies only where NOTHING is stored, so flipping it needs a
  fresh key.** The skin choice was one key, `fleet.skin`, shared by both
  builds. Everyone who compared with `?skin=classic` on their phone during the
  preview holds "classic", and a new default would never reach them. The
  phone's default flip (2026-09-24) gave the phone its own key,
  `fleet.skin.phone`. When the desktop is flipped, the same question applies to
  `fleet.skin`, which holds the preview's choices too.
* **An orphaned `bin/prod-mirror.mjs` holds :8200 for hours, and screenshots
  quietly use it.** On 2026-09-23 a mirror left behind about seven hours
  earlier (parent PID 1) was still serving. A fresh mirror then died with
  EADDRINUSE while the screenshot script carried on against the old one,
  unnoticed until its log was read. Before starting a mirror, run
  `ps -eo pid,ppid,etime,cmd | grep prod-mirror`. After a run, confirm the
  PID you started is gone, not just that `kill` returned.
* **Two suites fail every evening from 20:00 UTC, on the main branch as well.**
  Between 20:00 and 24:00 UTC, Dubai is already on the next day.
  `payout_scope.test.mjs` fails 2 checks: the scope ends on the Dubai date
  where the check expects another, and the backlog counts 640 days against a
  floor of 639. `phone_today_only.test.mjs` fails 3: mockapi.mjs reports
  `null` bookings for the Dubai today, so the phone's claim and the endpoint
  cannot agree. Measured 2026-09-23 at 21:35 UTC on the main branch
  (`d68e648`), with nothing from the reskin in it, and at 21:16 UTC on the
  reskin branch: the same failures both times. So a red suite in that window
  says nothing about the change under test. Run the suite outside it, or make
  the fixture's days and the assertions' "today" both Dubai days (not done).
* **A test written only as a negative passes against the unfixed file.**
  `!/pg_try_advisory_lock/.test(src)` was meant to prove the migration lock
  blocks rather than gives up. A `db.js` with no lock at all also contains no
  `pg_try_advisory_lock`, so it was green before the fix and green after, and
  proved nothing either time. Caught by the house rule — revert the fix and
  watch the test go red; three of the four went red and this one did not. Assert
  the thing is *present* in the shape you want, not merely that the wrong shape
  is absent.
* **A lock wait is a statement, so `statement_timeout` cancels it.** The pool
  arms every session with 120s (`poolConfig` in `src/db.js`). `pg_advisory_lock`
  blocks, and Postgres cancelled the *wait* at two minutes; the `catch` around
  it swallowed the cancellation and the boot carried on without the lock —
  which is precisely the fail-open the lock was added to prevent. It is
  invisible in the log unless you subtract durations from timestamps: on
  2026-09-07 the API ran `schema_v53.sql` from 15:09:00 to 15:11:02 and the
  collector started its own copy at 15:10:59.94, two seconds before the API
  committed. Raise `statement_timeout` on the migration session *before*
  reaching for the lock, and never swallow a failure to take it.
* **A table that has just been rewritten has no statistics at all.** Re-adding
  a generated column rewrites the heap, and Postgres does not sample the result
  — it waits for autovacuum, which on `basic-xxs` is a long wait. Every plan
  over `person_key` was then costed against a table the planner believed was
  empty: `/api/kpis` over the full window went from about a second to 48, on
  unchanged SQL and unchanged data. `ANALYZE` at the end of the migration costs
  single-digit seconds against a two-minute rewrite. `VACUUM` cannot go there —
  `pool.query()` sends a multi-statement file as one implicit transaction and
  `VACUUM` is illegal inside one — so the bloat from a rolled-back concurrent
  rewrite is left to autovacuum.
* **A test that greps a file for a forbidden word finds it in the comment that
  explains why it is forbidden.** `!/\bVACUUM\b/` on `schema_v53.sql` failed
  against the *fixed* file, because the fix documents why `VACUUM` is absent.
  Strip `--` comments before scanning SQL for what must not be in it.
* **A provider that accepts a field is not a provider that fills it.** Uber's
  driver timeline takes `rootLocation { latitude longitude }` in the GraphQL
  query, returns 200, and leaves lat null on all 197,687 rows on production.
  The column existed in our schema for months and nothing read it, so nothing
  noticed. Before building on a field a provider "supports", count how many
  rows actually carry it — `/api/coverage` exists for exactly this.
* **The second dash-separated segment of an address is not the area.** It is a
  street on a six-segment address, a floor of a hotel on a seven-segment one,
  and the emirate on a three-segment one — and all three were rendered under
  the heading "area" on the Territory tab and in the corridor analytics. The
  area is the third segment from the END. Counting from the front also breaks
  on the addresses whose city and country come back in Arabic or Chinese;
  counting from the end does not care.
* **A rebuild on every collector pass is a rebuild forty-eight times a day.**
  The gazetteer scans both endpoints of every positioned trip — 445,000 rows
  and growing — and the collector's incremental runs every thirty minutes. On
  a one-vCPU managed Postgres shared with every dashboard query, that is the
  kind of statement that grows into the pool's two-minute timeout while
  relearning a map of Dubai that changed by a few cells.
  `refreshPlaceCells()` skips a table younger than `PLACE_CELL_MAX_AGE_HOURS`
  (6), and always builds an empty one so a fresh database is named on its first
  pass. Ask what a derived table is a map OF before deciding how often it needs
  rebuilding.
* **A derived table built by a rule the rule then changes must be emptied by
  the migration that changes it.** `place_cell` is guarded by a six-hour
  freshness check, so correcting `place_area()` in sql/schema_v68.sql would
  have left production serving names built by the old rule until the guard
  expired — long after the deploy "succeeded". The migration ends with
  `DELETE FROM place_cell`, because `refreshPlaceCells()` always rebuilds an
  empty table whatever its age.
* **A window bound widened to 23:59:59.999 is not a whole day, and rounding it
  makes one.** `win()` in `api/driver_routes.js` widens the upper bound so a
  timestamp comparison catches the whole last day. Differencing that against a
  bare lower bound gives 0.99999 of a day, and
  `Math.round(diff / 86400000) + 1` — the usual inclusive day count — turned
  that into TWO days for a one-day window, eight for a week, thirty-one for a
  month. It was invisible while the value was only passed to `coverage()`,
  where it is merely the fallback base for a channel with payouts and no
  bookings; it became obvious the moment the figure was returned to the client.
  Truncate both bounds to their date before differencing. Returning an internal
  figure to the page is a cheap way to find out whether it was ever right.
* **`accounted_fares` being null does not mean there are no fares.**
  `fleetIncome` picks ONE basis per channel so a fare and the payout that fare
  became are never summed, so `accounted_fares` is null whenever every channel
  in the window was counted on its payout — while `revenue` in the same
  response holds what the trip feed priced. The Fares tile read the null as
  "there are none" and printed a sentence saying so: measured on production
  2026-09-06, 70 of the 87 drivers who worked that day were shown "no trip
  carries a fare and no statement reports one" over AED 24,731.32 of fares on
  415 priced bookings. Suppressing a figure and denying it exists are different
  things.
* **`driver_payout_day.earnings` is a period divided by its days**
  (`sql/schema_v23.sql:61`), exactly like the `hours_online` column this
  codebase already refuses to sum. Over a window containing whole periods it is
  exact — the seven days of a week sum to the week to within two fils — but a
  window narrower than a period holds a SHARE, spread evenly across days nobody
  worked evenly, and a tile calling that "paid out" is naming a payment that
  never happened on that day. `/api/driver/kpis` returns `payout_period_days`,
  `payout_periods` and `window_days` so the caption can tell the two apart.
* **`String(v).slice(0, 10)` on a pg DATE gives "Tue Oct 0".** node-postgres
  hands a DATE back as a JS Date, and `String(new Date())` is
  `"Tue Oct 01 2026 00:00:00 GMT+0400"` — so the usual ISO-day slice silently
  produces a weekday. `test/driver_day_keys.test.mjs` bans the shape in
  `api/driver_routes.js` outright and caught the window-length fix above on its
  first full run, even though both of that fix's inputs are query-string text
  today and it would have worked. Use `isoDay()` from `src/sources/ledger.js`,
  which takes a string or a Date. A guard that holds only while nobody changes
  where a value comes from is not a guard.
* **A tile that suppresses part of a figure must caption the part it kept.**
  `faresTile` has three branches and each one had the same defect, found one
  at a time over three commits: branch 3 denied fares that `revenue` carried,
  branch 2 denied them over 1,881 priced bookings, and branch 1 captioned a
  single channel's total with `avg_fare` — the average over EVERY priced
  booking in the window. Measured on production 2026-09-01..09-07: "AED 311 ·
  avg fare AED 51", where the 311 is 5 Bolt bookings at AED 62 and the 51 is
  4,359.11 over 86 across three channels. Ten of the 58 drivers on that branch
  printed a total *smaller than the average beneath it*, which no count of one
  or more can produce. `accounted_fare_bookings` is the denominator that
  belongs to `accounted_fares` and `api/income_sql.js:526` says so in a
  comment; nothing read it. **When a function has several branches returning
  the same shape, fixing one is not fixing it — read them all in the same
  pass.**
* **`accounted_platforms` is every MEASURED channel, not the channels in the
  figure beside it.** It is `measured.map((r) => r.platform)`
  (`api/income_sql.js:530`), so it includes the payout-basis channels. Naming
  it under `accounted_fares` would print "on Bolt, Uber, Yango" beneath a
  Bolt-only total. No field names the fares-basis channels; ship the
  denominator without the channel rather than inventing the attribution.
* **A cancelled ride is not dark money.** `dark_bookings` at driver-day grain
  counts bookings on a channel whose basis is `none` — and a driver whose only
  Bolt rows that day were `driver_did_not_respond` and `client_cancelled` gets
  `dark_bookings 2, dark_pct 20` while `/api/revenue` for the same day reports
  Bolt pricing 11 of 21 bookings and `dark_bookings 0` fleet-wide. Captioning
  the driver tile "2 bookings report no money" would state a reason that is not
  the true one — no ride happened — and would make the driver page contradict
  the fleet page about the same channel on the same day. Check whether a dark
  booking is an unpriced ride or a ride that never ran before calling it a
  money hole.
* **`accounted` and `driver_day.money` are built from disjoint halves of the
  same evidence, and both are labelled money.** `fleetIncome.accounted`
  (`api/income_sql.js:511`) takes each channel's PAYOUT where one exists and
  its fares where it does not; it never reads a statement.
  `driver_day.money` (`src/rollup.js:1126`) takes each channel's STATEMENT NET
  where one was filed and its fares where it was not; it never reads a payout.
  They are two records of the same work, and they disagree by the cash share —
  measured over 2026-08-01..08-31 on `/api/drivers/leaderboard`, which returns
  both on one row, **all 91 people who carry both disagree**: AED 513,264 of
  money against AED 410,017 of payout. `api/income_sql.js:135` predicted the
  size and the consequence in a comment before anyone hit it. Before writing a
  money figure onto a page, know which of the two it is and say so on the
  screen; a page carrying both owes the reader the difference.
* **`Number(null)` is 0, and 0 is finite.** A guard written
  `Number.isFinite(Number(k.field))` passes for a null field and renders an
  absence as a figure — then gives it a reason, which is the one thing this
  dashboard exists not to do. Test `x == null` before `Number()`, not after.
  Caught by a test, not by review, and only because the test asserted the
  ABSENT case rather than the present one.
* **A source-scanning assertion can be satisfied by a different route in the
  same file.** `api/driver_routes.js` has two queries over `driver_day` with an
  identical predicate, so `/FROM driver_day\s*\n\s*WHERE driver_ext_id = ANY\(\$3\)/`
  passed against the file *before* the fix landed. Anchor such a regex on
  something only the new code has — an alias, a returned field name — and prove
  it by reverting and watching it go red. Two vacuous assertions have now been
  caught this way in one week.
* **A percentile of 0 is not a rank when the distribution is flat.** It means
  "nobody is below you", which on a tied majority is a tie, not a low score.
  Measured on production 2026-09-06 over five sampled drivers: two were told
  "Days worked 1 · fleet median 1 · lowest in the fleet" in the warn colour,
  and the desktop painted the same bar `--critical`. `/api/driver/standing`
  returns `tied` and `population` with every metric now so a renderer can tell
  the two apart; `standingNote` in `api/public/ui.js` is the only place either
  shell is allowed to turn a percentile into words.
* **`pct('cancel', false)` inverts the percentile, so 0 there is the WORST.**
  A driver at 66.7% cancellations against a 9.1% median scored 0 and the phone
  printed "lowest in the fleet" — which reads as the fewest. Rank-relative
  wording ("top of the fleet" / "bottom of the fleet") is the only phrasing
  that is true for both orientations; never say highest/lowest about a value
  when what you hold is a rank.
* **A floor applied in SQL before a fold in JavaScript is a floor on the wrong
  thing.** `/api/driver/standing` had `GROUP BY 1 HAVING count(*) >= 5` keyed
  on a provider ACCOUNT and folded to people three hundred lines later, so a
  person with three accounts of under five bookings was not in the cohort at
  all. Over 2026-09-01..09-07 the folded population is 98 and the endpoint
  reported 97; it reports 98 now. That one person was then told "5 trips …
  which is fewer than the five a ranking needs". Whenever a threshold and a
  grouping live in different languages, check they are talking about the same
  row.
* **A page that prints a count from endpoint A beside a threshold applied by
  endpoint B will eventually assert something false about the relation between
  them.** Return the count the decision was made on (`trips_in_window`) and the
  threshold that was used (`peer_floor`), and let the copy state those.
* **`/api/drivers/directory`'s row count is not a headcount.** It keys on the
  provider ACCOUNT — `coalesce(nullif(btrim(driver_ext_id), ''), 'name:' ||
  person_key)` — while the leaderboard beside it groups on `t.person_key`. Over
  2026-09-01..09-07, 20 of the 122 rows with bookings are 10 people listed
  twice, with the SAME `person_key` printed on both rows. Never use its row
  count as a population, and never compare its per-window `trips` with a
  profile's: for one person those read 5 and 44. (This trap produced a wrong
  number in a commit message and in two of these notes before it was caught —
  the claim "104 people have 5+ bookings" was 104 rows, six of them duplicates,
  98 people. The correct figure reconciled exactly with the endpoint under
  test, which is what exposed the duplication.)
* **Reconcile a fix's own number after deploying it, not only before.** The
  before-figure here was measured against a different grain than the after-
  figure, and only re-measuring both against the deployed API showed it — and
  then explained the residual as a real defect rather than leaving a six-person
  gap unexplained in the notes.
* **A credential saved a few seconds after a run starts is not used by that run,
  and the banner keeps its old red row until the next one.** The collector
  reloads settings once, at the start of each run (`runWindowInner`,
  `src/run.js:166`; the incremental fires on `*/30`). It then sends whatever
  `get()` held at that point. `/api/auth` does not compare
  `app_setting.updated_at` with a row's `checked_at`.

  Measured 2026-09-23, Egari. `UBER_WEB_COOKIE_EGARI` was saved at 08:30:22Z.
  The run that started at 08:30:00Z checked at 08:31:28Z and recorded
  "redirected to auth.uber.com — the session is no longer signed in". It was
  still the only row the banner showed ten minutes later. The saved value was
  fine. At 08:40:51Z a dry run of the same capture through
  `/api/settings/paste` answered `pass` (expires 2026-10-06). At 08:41:07Z
  `/api/probe/uber/report-types?fleet=egari&only=REPORT_TYPE_DRIVER_ACTIVITY`,
  which uses the stored value, answered `accepted`.

  So a red Uber row right after a save is not evidence that the paste failed.
  Note what "older" means here: the failing row was written a minute AFTER the
  save and was still about the previous cookie. Only the process that made a
  check knows which value it held.

  **Fixed the same day, on save only, never on a page view.** A save through
  either route tests the stored value once per fleet its check depends on
  (`checkStored`, `src/credcheck.js`). It writes onto that key's existing banner
  rows (`api/save_check.js`), translated by what the check established:
  - authenticated → ok;
  - refused *this* credential → invalid (red);
  - established nothing (no live check, provider unreachable, or a refusal the
    check itself says is not about this credential) → `saved`, drawn as a
    quiet "saved HH:MM, not tested" line.

  A cleared key is never tested, because the API's environment is not the
  collector's. `moved` and `blocked` rows are kept, since a new credential
  can't fix a moved endpoint or a refused caller.

  Each row now carries the version of the value it was observed with
  (`credential_state.value_version`, `sql/schema_v82.sql`: the setting's
  `updated_at` in whole microseconds). `noteCredential` writes only when the
  version it holds is the one stored now. `/api/auth` reads a versioned row
  whose version is not the stored one as pending. It takes unversioned rows
  (from before v82) at their word, because a time comparison would have made
  the weekly profile rows pending for a week over a working cookie. `/api/auth`
  is also out of both caches: the server cache keys on collection runs and
  rollups, and a save is neither.

  **The version must be captured WITH the value, not when the row is written.**
  The first version read it from the shared cache at note time. An independent
  review showed why that fails: `uber.collect` takes its org objects (holding
  `webCookie`) once per pass, while `liveStatusTick` refreshes the shared cache
  every 120 seconds. So the old cookie's refusal would still be filed under the
  new version, unless no tick happened to land in the 88-second gap. The fix is
  `withPinnedSettings` (`src/settings.js`): each source inside a run, and each
  tick, reads values and versions from one AsyncLocalStorage snapshot, taken
  together. The same review found four more defects, all tested now:
  - a save of the unsuffixed `BOLT_REFRESH_TOKEN` would have overwritten
    `BOLT_REFRESH_TOKEN_<FLEET>`, because `checkBolt` names the per-fleet key on
    every pass;
  - CABMAN rows were filed under `CABMAN_PASSWORD`, which is no Settings key
    (the real one is `CABMAN_ECOSINE_PASS`);
  - the Uber OAuth token cache was keyed on the client id alone, so a replaced
    secret went unused for the old grant's 30 days;
  - the paste box could file a refused duplicate's verdict.

  Why never on a page view: the Uber check generates a report, and Uber allows
  three in flight per org. A check per page load would compete with the
  collector's own reports. (Bolt's check does NOT spend the token: fifteen
  exchanges in a row were measured on 2026-09-22, as `src/credcheck.js` records.)
  (The capture was Firefox's Windows "Copy as cURL" — `curl.exe ^"…^"`. The
  paste reader strips those carets (`src/credkit.js:82`). The per-key field
  (`PUT /api/settings`) stores text verbatim and checks nothing. A whole curl
  pasted there would be sent as the cookie header and fail exactly like an
  expired session. That did not happen here, but it reads the same.)

### The driver money model, measured — 2026-09-08

The operator settled what "money in" means (the all-platform day/week total,
`driver_day.money`) and asked for cash on hand and the bank side beside it.
Four readers and four measurers established the following against production.
**Read this before touching any money figure on a driver page.**

* **Only ONE writer fills `driver_statement_day` from a provider**:
  `src/rollup.js:941`, `source='uber_rest'`, derived from
  `driver_earnings_component`. So the statement view of the money is **Uber
  only**. `driver_payout_day` has one writer, `src/rollup.js:658`, over
  `driver_performance` — **Uber and Yango only**. Bolt, the hotel corporate
  channel, FMS and CABMAN reach every money surface solely as `trip.price`.
* **`driver_statement_day.bank`, `network_cash`, `unremitted` and `trips` are
  dead columns for every API source.** `bank` is NULL on all 212 statement days
  and 234 statement drivers over 2025-01-01..2026-09-08; the only writer is the
  operator's workbook import (`api/server.js:3350`, `source='ledger'`), which
  every money read filters out. **There is no reported bank transfer per
  driver.**
* **`driver_payout_day.earnings` IS a bank figure** — for Uber it is
  `netOutstanding`, "the amount Uber wires" (`src/sources/uber.js:1430`) — so
  `api/public/revenue.js:194`'s "Paid into the bank" is right about it. What it
  is not is a figure over the window a reader picked.
* **Cash is money already in the driver's hand.** `-sum(amount) FILTER
  (category = 'cash_collected')`, `src/rollup.js:816`; the component arrives
  negative and is stored as a magnitude. It is 16.9–18.8% of gross across three
  windows — not 1%, and it is the whole of the 20% gap the driver page used to
  show between its own two money figures.
* **`gross = bank + cash` does not hold and cannot be made to.** Across 302
  driver-window measurements, 260 had all three terms and **exactly 1 closed to
  within AED 1**. With the measured payout as "bank", **bank + cash exceeds
  gross on 81 of 89 drivers**. The residual decomposes exactly (zero error over
  260 rows) and its dominant term is the Uber netOutstanding-vs-statement gap
  that `api/reconcile_routes.js:66-90` already documents as a structural floor.
  The only identity that closes is one defined by subtraction, and a card built
  on it must say it is a remainder.
* **`money`, `stmt_net`, `stmt_gross`, `stmt_fees` and `stmt_cash` are WEEKLY
  figures divided by seven.** Over 84 driver-days each takes exactly four
  distinct values, one per ISO week, changing only on Mondays. **The payout is
  the opposite**: 90 of 90 Uber payout periods have `period_days = 1`. So on a
  one-day window the gross and the cash are allocations and the bank is a
  measurement — the three cards do not share a grain.
* **A seven-day window is not the filing week.** Uber files Monday–Sunday.
  2026-09-01..09-07 is offset by one, and for the sampled driver that is worth
  AED 64.97 of cash and AED 445.00 of gross. `driver_day` stores the grain but
  not the period bounds, so alignment cannot be detected from the endpoint —
  qualify whenever the grain is coarser than a day.
* **`driver_day.payout` over-counts and must never feed a card.** It sums the
  per-day allocation of every payout row landing on any of a person's accounts:
  wrong for 2 of 91 people in the week and 5 of 94 in August, and the driver
  this all came in about is the single worst case in both (+386.34 / 14.7% and
  +1,524.44 / 13.3%). Use `fleetIncome.accounted_payouts`.
* **Three cash figures exist and where two are present they never agree**:
  `day_cash` (Uber statement, the only one with coverage), `cash_earnings`
  (Yango payout) and `day_payout_cash`. Name them; never sum them.
* **A cash card built on the statement alone understates and lies by omission.**
  62 of 112 people took cash on a channel that publishes no cash figure, worth
  ≥ AED 5,001, and 14 would have been shown a dash reading "no channel reports
  it" while `trip_ext.driver_holds_cash` marked the very bookings. The set of
  people with a non-null statement cash figure is **exactly** the set with at
  least one cash-paid Uber booking (89 = 89, no mismatch either way), and Uber
  never files a zero cash line.
* **A caption asserting an ordering between two figures must be gated on their
  grain.** "The fares are Money in before commission" is true over a filing
  week and FALSE on a day — the fares were smaller than the money for 36 of the
  83 drivers who could show both, because the money is a flat weekly seventh
  and the fares are that day's rides.
* **`/api/driver/earnings`'s `fare` is not a fare.** It is
  `sum(driver_statement_day.net)` — gross minus commission — and `tip_pct`
  divides tips by it while calling the result a share of fares.
* **`driver_day.fares` is not the fares half of `money`.** It is
  `sum(trip.price)` over ALL platforms including the ones that filed a
  statement. The fares half is `money − stmt_net`, and only that.

### One money basis — 2026-09-08

`api/income_sql.js` `chooseBasis()` preferred a channel's **payout**. That was
wrong, not merely inconsistent: `driver_payout_day.earnings` is Uber's
`netOutstanding`, the amount wired to the bank (`src/sources/uber.js:1430`), so
every money headline in this product answered *"what reached the bank"* under
the words *"money in"*. The two differ by the cash the drivers already hold —
16.9% to 18.8% across three measured windows.

The order is now **statement → zero_payout → payout → fares**, with the
statement split on coverage exactly as the payout is.

* **Measured, fleet, 2026-09-01..09-07.** accounted 180,482.40 → **182,778.38**;
  the uber term moving from its payout (155,889.48) to its statement net
  (158,185.46). Fleet-wide that is AED 2,295.98; on the driver this came in
  about it was 14%.
* **`partial_statement` exists for the same reason `partial_payout` does, and
  leaving it out nearly shipped a false green.** The first version of the branch
  took any statement and reported no coverage, turning uber's amber
  *"part-window"* into *"accounted for"* over a statement covering **212 of 365
  days (58.1%)** — almost exactly the payout's 215. Coverage is a property of
  the window, not of the channel: the same uber row is `partial_statement` over
  365 days and `statement` over 31.
* **`accounted_payouts` stopped meaning "what reached the bank" the moment the
  statement won.** It sums only the rows *counted on* their payout, so Uber left
  that set and twelve surfaces reading it for the bank figure would have shown a
  remainder — `#finance`'s "Platform payouts" tile reading AED 267 where it read
  AED 155,889, plausible enough not to look broken. `reported_payouts` is the
  bank side across every row that has one. Never use `accounted_payouts` to mean
  the bank.
* **A page cannot infer WHICH payout was excluded, and guessed wrong.**
  `#finance` named "uber's statement" for money that was yango's fares. The
  server returns `uncounted_payouts`, `uncounted_payout_platforms` and
  `uncounted_payout_bases`; the page states, never derives, the reason.
* **`/api/day` fed the operator's workbook into the basis.** It read
  `statement_net` from `source = 'ledger'` under a comment promising the field
  "rides BESIDE the chosen basis and is never added into accounted" — true only
  while `fleetIncome` ignored it. `test/day_routes.test.mjs` caught it as
  *"accounted 620.25 vs statement 620.25"*, the two numbers having silently
  become one. The countable query reads `source <> 'ledger'`; the workbook keeps
  its own field, `ledger_net`. **Any new field named `statement_net` that
  reaches `fleetIncome` must exclude `source = 'ledger'`.**
* **`/api/finance/daily` needed a third per-day source or it lost 86% of the
  fleet.** Its daily bars are built from `USES_FARES` and `USES_PAYOUT`; with
  uber in neither, AED 158,185 of AED 182,778 would have vanished from the bars
  under a tile still showing all of it. The bars adding up to the tile is,
  in that route's own words, "the only property that makes them trustworthy".
* **A count and the list that explains it must come from one filter.**
  `api/public/revenue.js` had its own `underRows` on `partial_payout` alone
  while the server's total counted both kinds, so the tile rendered *"232,832
  more are covered by a report that reaches ␣ — money we hold"*.
* **Yango is a deliberate, measured residual.** `driver_day.money` takes a
  channel's fares where it files no statement, so at driver grain Yango counts
  on AED 814.00 of fares; here it keeps its AED 266.57 payout, because the
  payout branch precedes the fares branch and that is right for a channel taking
  a commission. Fleet 182,778.38 against a `driver_day` sum of ~183,366 —
  roughly AED 588, 0.3%, all of it Yango, down from AED 2,844.
* **A count chart's floor must be zero, and the phone's was the series' own
  minimum.** `spark()` in `api/public/m/ui.js` set `lo = Math.min(...v)`, so the
  smallest day in the window was drawn ON the baseline — a day with work and a
  day with none rendering identically, with no axis, no label and no caption to
  separate them. Reported from the phone as *"I think one day's data is
  missing"* for Shahab Ali Shaukat Hayat over 2026-09-01..09-08. Nothing was
  missing: `/api/driver/daily` returns all eight days — 12, 11, 11, 12, 12, 9,
  14, 9 — and 9 was the minimum, so both 9s sat on the floor and the last one,
  carrying the end-dot, read as zero. Zero-based it sits at 64% of the height.
  All four callers plot counts or amounts per day; the RATING trend is a
  different renderer (`api/public/ui.js`) and is correctly min-scaled, which is
  the case `zeroBased: false` exists for. **Before drawing a series, ask whether
  its zero means anything — and if it does, put the floor there.**
* **`splitToday` keyed on `d` alone while `/api/driver/daily` keys on `day`.**
  So the driver and vehicle charts got `today: null` every time and drew the
  part-day that is still filling beside seven finished ones — a driver eight
  hours into a shift showing a collapse at the right-hand edge. The Today and
  Fares charts on the same phone had always excluded it and said so. When a
  helper tests one field name, check every row shape that reaches it.

### Trip value: `revenue` stopped being a tenth of the work — 2026-09-08

Every note in this repository about `revenue` — `sum(trip.price)` — said the
Uber export carries no fare column, so it describes *"875 of 12,410 bookings,
the hotel channel and Yango"*. **That premise is dead and the notes outlived
it.** `src/sources/uber.js:563` walks Uber's weekly PAYMENTS report and
`UPDATE`s `trip.price` to the **rider fare**, so the coverage measured on
production is:

| window | bookings | priced | trip value | avg |
|---|---:|---:|---:|---:|
| July 2026 | 10,780 | 9,610 (89.1%) | 589,566 | 61.35 |
| August 2026 | 13,993 | 12,567 (89.8%) | 744,136 | 59.21 |
| 1–7 Sep 2026 | 4,973 | 4,470 (89.9%) | 267,211 | 59.78 |

The tenth left over is very nearly the cancellations that took no fee:
2026-09-07 ran **89.9% priced against 87.6% completed**, and `priced_trips`
(607) *exceeds* `completed_trips` (591) because some cancellations carry a fee.

So `revenue` is the fleet's **gross trip value — what riders paid** — and
`accounted` is what the fleet is credited with once each channel is counted
once on the best report it files. **August 2026: AED 744,136 against AED
585,058.** Neither is the other, and both belong on the screen: the operator
asked for the first by name on 2026-09-08, having been shown only the second.

**Money in is not always the smaller of the two.** On 2026-09-08 the day held
AED 7,170 of money in against AED 2,874 of trip value, because the statement
half covers a week whose trips are mostly priced while the day's own Uber
bookings are not priced yet. Any copy describing one as a part of the other, or
naming their difference as commission, is false on every window that includes
today.

### Today's trip value has to be estimated, and how — 2026-09-08

At 20:07 Dubai on 2026-09-08 `/api/day` answered **AED 2,874 over 664
bookings**, and **AED 35,965 over 675** for the day before. The fleet had not
collapsed by 92%: **0 of the day's 596 Uber bookings carried a price.** The
split by channel that evening was uber 0 of 596, hotel 34 of 34, bolt 10 of 31,
yango 3 of 3 — every priced booking on the screen came from a channel that is
not most of the fleet. The measured figure was correct and it was the answer to
*"what have we been told a price for"*, not to *"what did the fleet do today"*.

`/api/day` now values the bookings that carry no price yet
(`expected_revenue`, `projected_revenue`, `projection_parts`, and — for a
channel it cannot value at all — `unrated_bookings`). Four rules make it
defensible, and two of them were learned by getting it wrong on production:

* **The rate is per BOOKING, not per priced booking.** About a tenth of
  bookings never carry a fare, so dividing settled revenue by *priced* bookings
  and multiplying by every unpriced one bills the fleet for its cancellations:
  AED 59.25 a priced booking against AED 53.28 a booking on 2026-09-07, an 11%
  overstatement. Per booking already averages the fee-less cancellations in.
* **A day joins the rate only once ≥50% of that channel's bookings on it carry
  a fare.** The dangerous shape is not an empty day — `priced > 0` excludes
  those — it is a **half-walked** one, a day whose weekly report has begun to
  land and has not finished. Proved in `test/day_routes.test.mjs`: a fixture day
  with 10 of 150 priced drags the rate from AED 90 to AED 73.24 a booking, 19%
  low, and every projection built on it with it.

* **A channel is projected on COMPLETED MINUS PRICED, not on how many bookings
  lack a price.** Two wrong versions preceded this, both fixed against
  production:
  * *Every unpriced booking.* Wrong on the day easiest to check — 2026-09-07 is
    settled and it still added AED 3,355 for the 68 bookings without a price,
    reporting an expected 39,320 over a measured 35,965. Those 68 are fee-less
    cancellations, and the per-booking rate already spreads them in.
  * *Priced share below its settled share.* Better, still a proxy: Bolt on
    2026-09-07 ran 21 of 40 priced against a 61.9% settled share, read as "still
    walking" and added AED 133 — on a channel that prices every booking as it
    lands and had simply cancelled more than usual. A channel that never defers
    pricing would be projected on every bad day and, the estimate being floored
    at the measurement, never marked down on a good one.

  The signal is a count the endpoint already holds. **Work that finished and
  carries no money is pending; a cancellation that took no fee is done.**
  Measured on production it separates the cases outright:

  | day | channel | completed | priced | pending |
  |---|---|---:|---:|---:|
  | 2026-09-07 | uber | 541 | 557 | 0 |
  | 2026-09-07 | bolt | 21 | 21 | 0 |
  | 2026-09-08 | uber | 569 | 0 | **569 (100%)** |
  | 2026-09-08 | bolt | 10 | 10 | 0 |

  `priced` exceeds `completed` on a settled Uber day because some cancellations
  do carry a fee, which is why the count floors at zero. A **10% floor under the
  pending share** drops the one complimentary hotel ride that shows up as 3.4%
  of a small channel and would otherwise replace the whole of it with an
  estimate.
* **A channel being projected is valued WHOLE, not by its remainder.**
  `measured + unpriced × rate` double counts, because the per-booking rate
  already spreads the never-priced bookings in. It is
  `max(measured, bookings × rate)` — the floor being what stops an estimate
  contradicting a measurement. Proved in `test/day_routes.test.mjs` on a channel
  at 20 of 100 priced: whole-channel adds 7,000, the remainder form adds 7,200.

**One module since 2026-10-16.** The rate SQL, the pending decision and the
spread over hours live in `api/projection_sql.js` (`PRICING_RATE_SQL`,
`projectUnpriced`, `spreadByHour`), and three surfaces read them: `/api/day`
(the trip value), `/api/target/hours` (revenue by hour on Target) and
`/api/compare` (revenue by hour on #compare). Unfiltered, #compare's
`revenue_basis` equals the day page's `expected_revenue` for the same day to
the fils, and the 24 hours — each rounded to the fils on its own — sum to
within a few fils of it: 18,417.41 against 18,417.39 on production at 14:15
on 16 October. The caption prints the day figure, never the sum of the
rounded hours (`test/compare_hours.test.mjs`). Measured on production before the change, at
about 14:00 Dubai on 16 October: Uber is priced within hours now, not the next
morning — 205 completed, 25 pending (12.2%), AED 2,294.50 projected over AED
11,186.84 on record; 14 and 15 October carried no projection at all.

**Under a fleet chip the estimate is that fleet's own** — its rows decide
whether a channel is pending, and `PRICING_RATE_SQL`'s `$3` keeps the rate to
its fares. The access gate rewrites `?fleet=` for a reader limited to one
fleet (`api/access/middleware.js`), so a projection decided over both fleets
and then shared out would hand that reader a rate and a floor built from the
other fleet's money. The two fleets' #compare pages therefore need not add up
to the unfiltered one to the dirham; each says only what its own records hold.

**A ride given away is never pending.** The decision is completed minus
priced, and `has_fare` excludes a complimentary ride, so a finished FOC ride
read as "waiting for its price" — on a channel that will never price it.
Deciding per fleet exposed it on the first production check (2026-10-16):
Egari's hotel channel on the settled 15 October was 6 completed, 4 priced and
2 `foc-complimentary`, "pending" 2 of 6 = 33%, and the page added AED 26.07 to
a day with nothing left to arrive. Over both fleets the same two rides were 2
of 28 and the 10% threshold had been hiding them. `projectUnpriced` now takes
completed rides given away out before the subtraction (`complimentary` on
each channel row, from `is_complimentary`). Scanned the day page for the 45
days to 16 October: none carried an estimate on any channel at the time, so no
whole-fleet figure moved. The "could not be valued" count on #compare counts
finished, chargeable, unpriced rides only — a cancellation or a ride given
away is not money missing.

**The estimate lands on the unpriced WORK, not on every unpriced booking.**
`spreadByHour` weights each hour by its finished, chargeable rides with no
price yet. Spread over every booking without a price (as Target's revenue by
hour first did), it put money in hours that had none coming: at 14:30 on 16
October the 42 finished Uber rides waiting for a price were all at
13:00–14:00, and the other 23 of the 65 unpriced bookings were rider
cancellations from 00:00 to 12:00 — so 00:00 and 01:00 were drawn hatched with
revenue on the way. The per-booking RATE still averages the fee-less
cancellations in; that is about what the day is worth, not where it lands.
Any caller of `spreadByHour` must pass `pending` on its rows: there is no
fallback, so one that does not stops adding up to the day.

Measured against the day it projects: valuing 2026-09-08's unpriced bookings at
the fourteen settled days behind them gives **≈ AED 35,600**, and 2026-09-07
settled at **AED 35,965**. A settled day reports **no estimate at all**:
`expected_revenue` is null and the screens fall back to the measurement.

The estimate rides beside the measurement and never becomes it — `revenue` is
untouched, and nothing projected is ever added into `accounted`.

* **A MONTH-ON-MONTH COMPARISON CANNOT TELL A SEASON FROM A TREND, AND THIS
  FLEET'S SEASON IS ENORMOUS.** `#forecast` fitted one straight line to the
  months since the March 2026 break and published, on 2026-09-22:

  | | |
  |---|---|
  | September 2026, forecast by the line | 14,700 (11,100–18,300) |
  | September 2026, first 21 whole days | 16,095 |
  | the same 21 days of September 2025 | 19,867 |
  | September 2026 completing on last year's shape | ~23,975 |

  The line was **39% low on the month it was predicting**, and the month was
  already outside the 95% interval published for it — `in_progress.
  within_interval` had said `false` for as long as anybody had looked. It is
  not scatter. August→September is the sharpest seasonal step in Dubai's year
  (14,234 bookings in August 2025 against **29,594** in September 2025) and a
  line fitted to March..August has no term that can express it. The regime is
  six months old and has never contained an October. **Any model fitted only
  inside the current regime is blind to seasonality by construction**, and on
  this fleet that is worth a factor of two.

* **A YEAR-AGO MONTH IS NOT AUTOMATICALLY COMPARABLE, BECAUSE THIS RECORD
  STARTS AT A DIFFERENT DATE PER CHANNEL.** Measured on production 2026-09-22,
  first month carrying a booking: **Uber 2025-04, Yango 2025-09, the hotel
  channel 2026-07, Bolt 2024-12**. So:

  | | |
  |---|---|
  | 2026-01 | 37,100 bookings — uber + bolt + yango |
  | 2025-01 | 6,384 bookings — **BOLT ONLY** |

  which is **+481%**, and is a fact about the month we started collecting Uber.
  `src/seasonal.js` decides comparability from the measured channel mix of both
  months rather than from a cutoff date, and the refusal names the channel and
  its share ("uber, yango carried 84.5% of this month and carried nothing in
  2025-01"). Jan/Feb/Mar 2026 are refused on the live data; Apr–Sep 2026 are
  allowed. **Do not hard-code a start date for this**: the verdict is
  recomputed on every load, so a refusal caused by a collection gap lifts by
  itself the day the gap closes.

* **`scatter()` AND `barChart()` OPEN WITH `host.innerHTML = ''`.** Right for a
  chart that redraws, and silently destructive to anything appended to the same
  node before it. The tourism panel on `#forecast` built four KPI tiles,
  appended them, and the next line wiped them: nothing thrown, nothing in the
  console, no failing assertion — the tiles were simply not on the page, and
  the only way to notice was to read the rendered text and find them missing.
  **A chart that is not the first thing in its panel needs its own container.**

* **`tableFrom`'s DEAD-COLUMN PRUNE READS THE RAW VALUE, NOT THE RENDERER.**
  `api/public/ui.js:238` counts `isBlank(r[c.key])`, and says why it must — a
  prune that ran renderers would silently drop columns across the product. So a
  column with a SYNTHETIC key (`key: '_base'`, value composed in `render`) that
  also declares `absent` is pruned on **every** render, including the ones
  where it is full, because no row has that key. Either give the column a real
  key or leave `absent` off. The sparse-column note below it is the opposite —
  that one *does* run the renderer — so the two disagree by design.

* **A REFUSED COMPARISON STILL CARRIES THE NUMBER IT REFUSED.** `/api/forecast`
  computes a year-on-year ratio before deciding the pair is not a comparison,
  and serves it so the refusal can quote what it declined to publish. A
  renderer filtering on `ratio != null` therefore put January and February 2026
  back into the comparable table at +601% and +559%, **directly underneath the
  note explaining that those months cannot be compared**. Filter on the
  verdict, never on the presence of the figure. Every other assertion on that
  panel was green with both months in it; only the one asking what is NOT there
  could see it.

* **WAIT FOR SOMETHING THAT IS ALWAYS THERE, THEN ASSERT THE THING UNDER
  TEST.** A browser test that waits on the selector it exists to check does not
  fail when that selector goes — it times out after 30s and dies on a
  Playwright stack trace with **no "N passed, M failed" line**, which
  `test/run-all.mjs:213` counts as a broken file with nothing naming the cause.
  Same shape as the `test/events.test.mjs` skip already recorded above. Cost two
  revert cycles on `test/forecast_page.test.mjs`: first the wait, then a
  `ts[0].querySelectorAll` on an empty list doing it again. **Null-safe every
  assertion downstream of the one that can fail first.**

* **THE RUN RATE OF A MONTH IN PROGRESS WAS DIVIDING BY A DAY STILL BEING
  COLLECTED.** `/api/forecast` took `days_so_far` from `spanTo`, the latest day
  carrying ANY booking. On 2026-09-22 that was the 22nd, which held **71
  bookings** because the collector had run once that morning, against a trailing
  norm near 766. Numerator three quarters of a day short, denominator a day too
  long: production published **734.8/day** where the whole days give **766.4**,
  and "on track for 22,045" where they give 22,992. That figure is the only
  score the page keeps of its own forecast, so understating it **flatters a
  forecast that is too low**. The last whole day is the last day that is not
  today in Dubai — today is the only day collection can still be part-way
  through, since the incremental pass runs every 30 minutes over a 3-day
  window. Anywhere a partial period is divided by its elapsed days, check what
  the last bucket actually holds.

* **JOINING SEVERAL CREDENTIAL FILES INTO ONE PASTE DESTROYS THE ONLY EVIDENCE
  THAT CATCHES A WRONG-PORTAL CAPTURE.** `src/credkit.js` already reads a paste
  holding several credentials, so the obvious way to accept a multi-file upload
  is to join the files with blank lines and call `recognise()` on the result.
  It is four lines and it is wrong. Measured 2026-09-22 (recorded under "Bolt:
  the portal does not rotate"): the two files supplied were `ECOSINE_BOLT.txt`
  and `EGARI_BOLT.txt` and they held **the same token** — identical sha256,
  identical `jti`, `fleet_owner_id: 174036`, which is Egari's owner. The
  filename was the only thing that differed and the only thing that revealed
  it. Concatenated, that upload is one credential, filed correctly against
  Egari, **reported clean**, while Ecosine goes on holding a token the portal
  refuses at mint time with `900101`. Proved by reverting to the concatenating
  form: `test/paste_multifile.test.mjs` fails 16 of 43, and — worse —
  `recognise()`'s own same-key rule then refuses BOTH copies, so the upload
  stores nothing at all and says "two credentials claim
  BOLT_REFRESH_TOKEN_EGARI" about one credential pasted twice. **A filename is
  evidence. Carry it from the browser to the verdict.**

* **`\b` TREATS `_` AS A WORD CHARACTER, SO `/\byango\b/` DOES NOT MATCH
  `ECOSINE_YANGO.txt`.** Which is the exact shape the operator's own credential
  files arrive in. The provider-from-filename reader in `src/credfiles.js`
  silently matched nothing on every real filename and the assertion that caught
  it was the one reading the sentence back, not the one calling the function.
  Replace every non-alphanumeric with a space before a `\b` test over a
  filename.

* **A PILL TONE THAT IS NOT A PILL CLASS RENDERS AS NO TONE AT ALL.**
  `pill()` in `api/public/ui.js` writes its tone straight into the class
  attribute, and `api/public/app.css` defines exactly four: `.pill.ok`,
  `.pill.warn`, `.pill.bad`, `.pill.dim`. The credential paste table mapped its
  three verdicts to `good`/`critical`/`warn` — `good` and `critical` are
  **kpiRow's** tone words, from a different helper with a different stylesheet
  rule (`.card.t-good`, `.kpi.t-critical`) — so "accepted", "refused" and
  "could not ask" have rendered as the same untoned grey since the panel
  shipped, in the one column an operator scans. This is the "inventing a class
  has shipped here before" trap wearing a costume: the class name came from
  somewhere real, just not from this component. **Grep `app.css` for the exact
  compound selector — `.pill.<tone>` — not for the tone word.**

* **A ROUTE IN `api/server.js`'s SLICED REGION WHOSE DEPENDENCIES ARE MISSING
  FROM `test/mount.mjs` MOUNTS FINE AND THROWS ONLY WHEN CALLED.** The
  ReferenceError happens when the handler BODY runs, not when the slice is
  evaluated, so the route registers, `declaredRoutes()` lists it, and nothing
  fails until something POSTs to it. `/api/settings/paste` was in that state
  for its whole life: five of its identifiers — `recognise`, `unrecognised`,
  `checkAll`, `proposeKeys`, `SETTING_DEFS` — were never injected, so no test
  had ever reached the route and the only assertions over it were regexes
  against its source text. **A route with no injected dependencies is not a
  route that is safe; it is a route nothing has called.** `mountAll` now takes
  an `inject` override so the two dependencies that reach the network can be
  stubbed per-test rather than a fourth copy of the injection set being written
  by hand.

* **SIGN-IN AND ACCESS (ULM, 2026-09-28): THE ACCESS LAYER ONLY GOVERNS WHAT
  PASSES THROUGH IT, IN THE SHAPE IT EXPECTS.** Each of these was measured,
  not reasoned about, and each is now a test:
  1. **Express matches routes case-insensitively.** `/API/driver/profile`
     reaches the same handler as `/api/driver/profile`, and a middleware that
     decides by `req.path.startsWith('/api/')` never sees it. With sign-in
     required, an anonymous `GET /API/t/people` was served the whole unshaped
     answer (`test/access_core.test.mjs` §10). `gate()` now refuses any other
     spelling of the prefix. A new guard written the same way has the same
     hole.
  2. **The shaper wraps `res.json`/`res.send`; `res.write` walks past it.**
     `/api/export/trips.csv` streams with `res.write`, so it withheld only the
     two address columns while a Dispatcher (export yes, revenue no)
     downloaded every price. A streaming route must withhold by
     `req.fm.levels` itself — see `EXPORT_CLASS_COLS` in `api/server.js`.
  3. **The response cache stores the UNSHAPED body under one key per URL.**
     Anything about the caller (`/api/auth/*`, `/api/access/*`) must be on
     `NEVER` in `api/cache.js`: a cash-desk session was served the Owner's
     Access overview as an `x-cache: hit`. Anything narrowed per caller must be
     IN the key (`req.fmCacheKey`: the one-fleet rewrite, `_fmsearch`). And
     because the stale refresh fetches the key AS A URL, as the system, the
     narrowing has to be a query parameter the handler honours — a request
     property would be recomputed wide and stored under the narrow key.
  4. **A search is an oracle for every column it matches.** `/api/trips/list
     ?q=` matched addresses for a role the shaper then nulled them for; the
     rows that came back still answered "which trips went there". The gate
     now names the classes held in full (`_fmsearch`) and the handler matches
     only those columns. Any new free-text search needs a manifest `search`.
  5. **jsonb drops `undefined` keys and reorders keys.** A hash over the JS
     object is not a hash over what was stored: the audit chain broke at an
     entry nobody had touched. Hash after `JSON.parse(JSON.stringify(x))`,
     with keys sorted.
  6. **Every answer to a signed-in reader carries `x-fm-scope`, the sign-in
     routes included.** The phone's worker empties its offline copy on a
     scope change, and an answer with no header read as "anonymous" — every
     page load emptied a signed-in person's offline figures.
  7. **A guard test must reach the guard.** The reveal test passed with the
     reveal guard deleted, because a step-up refusal came first. Satisfy every
     earlier check in the test, then prove it by revert.
  8. **Test passwords are refused if they contain the email's name part**
     (`passwordProblem`), which is the product working: "auditor long
     password" for auditor@… fails.
  9. **Arkiv is the desktop default (2026-09-28).** Suites that assert the
     Classic desktop DOM load pages with `?skin=classic`; Classic is still a
     look anyone may choose. On a PHONE, `?skin=` sets the phone's own look
     (`fleet.skin.phone`), so never add it to a phone page load by accident.
  10. **`countUp()` animates every KPI from zero.** Under load a stalled
      animation frame held "0" long enough for two reads to agree
      (`money_contradictions`); browser tests that read figures use
      `reducedMotion: 'reduce'`.
  11. **The phone fixtures were recorded before sign-in existed.**
      `test/phone_harness.mjs` answers `/api/auth/me` as the anonymous
      open-mode visitor it would have been; a fixture that recorded it wins.
  12. **A same-site `?back=` can still leave the site.** `/.//evil.example`
      resolves to `//evil.example`, another host. `signin.js safeBack` checks
      the path it HANDS BACK, not only the one it was given.
  13. **Signing out clears the browser's storage for the site** (the logout
      answer sends `Clear-Site-Data: "cache", "storage"`), which also resets
      the saved theme and look. Chromium applies it at the next navigation
      when the logout was a script's request.
  14. **A handler's `Cache-Control` beats the gate's.** The gate sets
      `no-store` for any answer carrying a never-kept class; the cash receipt
      handler then set `max-age=31536000, immutable` and won — a photographed
      cash handover outlived the session on a shared browser. The gate now
      pins the header for the rest of the response (`test/access_core` §8c).
      `res.write` routes (the CSV export) bypass the cache but NOT the browser
      disk cache: they set `no-store` themselves.
  15. **The service worker's data cache is `${VERSION}-data-2`, not
      `…-data`.** A `/-data$/` filter deleted nothing on sign-in; the test
      passed because its fake cache was named to fit the regex. Name test
      fixtures as the real code names them.
  16. **"The server did not answer" is not "nobody is signed in" — and not
      "the last reader is still here" either.** Kept answers carry
      `fleet.swr.until` (the 12-hour idle limit of a session); a page opened
      while `/api/auth/me` fails forgets them once that has passed.
  17. **Two commits of one four-eyes proposal at once both read `open`.** The
      status moves only when the first finishes; the process holds an
      in-flight claim (`committingNow`), which is enough while the API runs as
      one instance. Scaling the API out needs a row lock instead.
  18. **A fleet's name is typed by a platform account holder.** It reaches
      ~40 HTML templates through `sourceLabel`/`fleetLabel`; `fleetList()`
      drops `< > " \`` and control characters, and the innerHTML sinks
      escape. Don't `esc()` it where the sink is `textContent` — "&" would
      print as `&amp;`.
  19. **Fleet `rows` narrows the rows and nothing else.** Totals, counts and
      histories computed beside them still count every fleet. The HR roster
      (`totals`, `uploads`) and the vehicle feeds (`totals.fleets`) showed a
      one-fleet reader the other fleet's numbers as theirs; both are `mixed`
      now. A route may be `rows` only if everything outside its rows is
      fleet-free.
  20. **The ceiling is about taking as well as giving.** `covers()` stopped an
      Access admin granting what they lack, but a password-reset link (which
      the answer hands back) or a two-step reset let them take over an account
      that holds it. Every account action but suspend and sign-out is held to
      the ceiling, measured against the person's active AND pending grants.
      An Access admin (SYS + AUDIT) can therefore reset almost nobody; the
      Owner does. Every other way to come by a session counts too: an
      invited Owner is not yet an ACTIVE Owner (`activeOwners` wants status
      `active`), so the old "only an Owner can change an Owner" missed them;
      and a wall-screen link is a session its maker can open. Offboarding
      stays under the ceiling on purpose — suspending is the emergency stop.
  21. **A setting the UI saves is not a setting the server obeys.**
      `cash_stepup_aed` was stored, echoed and promised on the Access page,
      and read by nothing. Grep for the READER of any new setting.
  22. **A page's subject is not always the class of the list it loads.**
      `#playbook` is about revenue and built on a bookings list; `#unit` on a
      vehicles list. The menu judged the subject and the server judged the
      list, so the wall screen (revenue in full, bookings and vehicles as
      totals) was offered four pages the server then refused whole.
      `VIEW_LIST_NEEDS` in access.js names the list; `closingClass` makes
      the closed page name it. Measure a new page's first route against
      the manifest, not the page's title.
  23. **One withheld panel must not close a page.** The overview's driver
      leaderboard needs names; refused to the wall screen, it closed the
      overview — the page a wall screen shows. Wrap any panel whose route
      carries a class the page's readers may lack in `unlessWithheld`, and
      have the panel say why it is empty.
  24. **A default-look change moves every test that loads the default.**
      With Arkiv the default, `spacing.test` measured Arkiv-only DOM for the
      first time (the map replay's panels, flush under their grid), and
      three Classic goldens moved with reworded sentences. Re-record a
      golden only for the routes whose change is intended, from a clean
      archive of the committed tree (`ONLY=…`), and say which change moved
      which page.
  25. **An app-spec update does not deploy the branch head.** Adding the
      bootstrap variables with `PUT /v2/apps/{id}` started a deployment
      (cause "app spec updated") that rebuilt NOTHING: it re-ran the last
      built commit, `e79bf05`, with the new variables — which that code
      ignores. The branch head only ships through `POST
      /v2/apps/{id}/deployments {"force_build":true}`. After any deployment,
      read `services[].source_commit_hash` and compare it with the branch
      before believing a single check.
  26. **An FMS "unauthorized" journey is any journey without a booking.**
      FMS's seat count is 1 or more on 234,824 of 234,824 journeys, inside
      bookings and out, so it is not evidence of a rider. Anything that ACTS
      on a verdict (the driver text) must add its own filter — the strict one
      in src/driver_sms.js — and never read the verdict as proof.
  27. **An occupancy_segment row is not a stable key.** Every reconcile pass
      deletes its window and re-inserts, and FMS's final record starts up to
      20 minutes off the provisional one. Anything keyed on (plate,
      started_at) repeats itself: the driver text matches an earlier message
      by plate-time OVERLAP (±15 min), and a test must re-insert with a new
      start to prove it — a second source on the same plate is folded by the
      count-once rule and proves nothing.
  28. **A driver's phone has no single source.** Five writers, two spellings,
      29 of 113 active people with two or three numbers, numbers on two
      people, and an HR employee id filed against another person's account.
      Take a number only through `phoneFor()` (src/driver_sms.js): Uber's,
      then HR's, and held — never guessed — on any doubt.
  29. **A file download is outside the access shaper.** The shaper wraps
      res.json; a CSV written with res.write or an .xlsx sent with res.end is
      never seen by it. Any new download must withhold by class ITSELF
      (api/money_export_routes.js FILE_CLASSES, api/server.js
      EXPORT_CLASS_COLS for the CSV) and write "(withheld)" — never an empty
      cell, which reads as "nothing recorded". And a download link must be
      FETCHED when it can be refused: a plain `<a href>` to a route that
      answers 413 or 403 opens the JSON as a page and takes the reader out of
      the product.
  30. **A fixture that seeds a month's total apart from its days passes for
      most of the month.** test/forecast_yoy gave the current month a fixed
      1,270 trips and 47 a day beside it; from the 29th, 28 whole days
      outgrew the month and the suite went red on the date alone (found
      2026-09-29, red on the commit that was green the day before). Seed a
      month as the sum of its days, and when the suite goes red after a date
      change, run the failing test on the previous commit before touching
      the change under test.
  31. **An HTML 403 from fleet.yango.com is the edge refusing production's
      address, not an expired cookie.** Yango's own API refuses in JSON; the
      edge refuses in HTML, before the session is looked at. The same session
      answered 200 from another network on 2026-09-22. Re-pasting the cookie
      cannot fix it, and `YANGO_COOKIE: ok` on the banner is not evidence the
      session is good ("Yango's console cookie", above).
  32. **Two answers from two machines are not a comparison.** Yango's refusal
      handling sent a second, cookie-free copy of each refused request and
      read "403 with the cookie, 401 without" as "the session authenticates".
      The 403 was Yandex's edge (an HTML page); the 401 was Yango's API
      (JSON). The cookie was painted green on that for three weeks, the paste
      box said "authenticates as …", and a cookie pasted on 2026-09-29 was
      green forty minutes later without anything having read it. Before
      comparing two statuses, establish that the same thing produced both —
      the body's type and the host that answered. The copy also doubled every
      refused request. src/sources/yango.js readConsoleAnswer now reads the
      one answer for what it is.
  33. **A source whose only windows are one surface turns every run red.**
      src/db.js logRun escalates "every window failed" to `error`. Yango's
      only windows were the console weeks, so every run since the edge
      started refusing was `error` — 15,112 rows written by one Sunday
      backfill — /api/auth had no run age for the key-host credentials, and
      the SMS run (which counts a channel as collected only on an ok/partial
      run) left Yango's cash out as not collected. A source whose chunks cover
      one surface among several passes `chunks_cover: 'surface'`; its own
      status then stands, and it must decide `error` itself (Yango: when the
      trips surface failed).
  34. **An email styled inline on every cell is clipped by Gmail.** The
      daily report with ~100 drivers came to 153 KB with the style on each
      `<td>`; Gmail cuts a message past about 102 KB behind "View entire
      message". Table styles live in one `<style>` block (Gmail and Outlook
      honour it) and the same email is 44 KB. Measure the rendered size with
      a real day's data before sending anything tabular.
  35. **A migration keyed on the SHAPE of `raw` reaches every window that
      shape was ever filed under, and the per-day total moves by less than
      the rows did.** sql/schema_v92.sql restated Yango console rows whose
      earnings were still the gross, matching on `raw`'s price fields. It was
      described and tested as "the 112 console weeks, −AED 4,053.09"; the
      console had also been asked over 4-day and 31-day windows in
      July–August, filed with the same fields, and v92 restated whichever
      of those still held the gross. Then `driver_payout_day` fell by only 3,965.23,
      because `driver_payout_day_finest` keeps the SHORTEST window per
      driver-day: on 18–24 August every console driver-day belongs to a 4-day
      row, so 287.67 of the weekly commission never reached a page, and the
      older windows added 199.81 of their own. Before stating what a
      migration will move, count the rows it matches by window length
      (`/api/reconcile/periods?platform=…` lists every window and its grain)
      and predict the per-day total through the finest-grain view, not the
      sum of the rows.
  36. **A five-minute position tick must not move the cache's version.**
      api/cache.js keyed every answer on the latest collection_run or rollup
      finish, and CABMAN's five-minute realtime tick writes a collection_run
      for what is only a batch of positions. So every cached answer went stale
      every five minutes, api/warm.js re-ran its 89 aggregates each time (a
      pass took 519–1,050 s, so it never stopped), and the pages queued behind
      it: 1,332 statements over 2.5 s in one hour on 2026-09-29. VERSION_SQL
      now skips mode 'realtime' — the three cached answers that read
      positions (/api/kpis' reporting counts, /api/vehicles/feeds,
      /api/sensor-health) refresh with the next rollup or collection, at most
      about twenty minutes, as the FMS and Uber live ticks always did; the
      live map is never cached. The warmer runs one full pass at boot, then
      the 30- and 7-day windows at most every 30 minutes; background
      refreshes run two at a time. Before adding a frequent writer, ask what
      it does to `x-data-version` (docs/AUDIT.md, "Page load times on
      production").
  37. **A page-wide `Referrer-Policy` reaches the map tiles.** The ULM
      hardening (073c243, 2026-09-28) set `Referrer-Policy: same-origin`, so
      tile requests to tile.openstreetmap.org went out with no Referer, and
      OSM's tile policy answers those with a 403 image reading "Access
      blocked". Every map in the product was a wall of them from that day.
      Measured 2026-09-29 with one tile (10/669/437, Dubai): no Referer →
      the "Access blocked" picture, served with status 200 (the 403 is drawn
      in the image, so the network panel shows nothing wrong); Referer set to
      the site's origin → the map tile.
      The tile layer now sends the origin only (`referrerPolicy:
      'strict-origin'` in api/public/map.js); the page-wide header is
      unchanged. Any new cross-origin image or script needs the same thought.
  38. **`*/` inside a block comment ends it.** Quoting a cron step (`*/30`,
      `*/15`) in a `/* … */` comment closes the comment there, and the rest
      of the note is parsed as code — a SyntaxError in src/index.js and in a
      test on 2026-09-29. Write the step in words.
  39. **A regenerated schema_v53 can deadlock on the deploy that ships it —
      and that is survivable, but only because of two things worth
      knowing.** v53 drops and re-adds `person_key` on trip and five derived
      tables. On deploy 83374a15 (2026-09-29) the API ran it first and got
      `deadlock detected` after 90 s, against something else writing those
      tables at 16:00 — the outgoing collector's :00 collection was starting
      and the new one was booting; the log does not say which. It cost
      nothing: a multi-statement file sent as one query runs as ONE
      transaction in Postgres (v53 has no BEGIN/COMMIT of its own), so the
      whole file rolled back, and src/db.js does not record a failed file,
      so the collector — next through the migration lock — ran it again and
      it applied at 16:03:51 in 160 s. The API had meanwhile applied v93 and
      v94 and was serving on the OLD person_key for those three minutes.
      Check both components' logs for `migrated schema_v53.sql` after any
      register change; if neither applied it, a restart of either retries.
      Never put a BEGIN/COMMIT into a migration file without meaning it: it
      is what would turn a rollback into a half-applied file.
  40. **"Money in" a year ago and "money in" now are different measures.**
      Past about 192 days Uber's money exists only as FARES (gross); inside
      it the dashboard counts Uber on its STATEMENT (net of the 25%
      commission). Any year-on-year comparison of `accounted` compares a
      gross with a net and reads ~25% down on a flat year — measured
      2026-09-30, Ecosine August 2025 on fares 470,625.43, August 2026 on its
      statement 338,359.93 against fares of 451,386.96. Compare on fares, or
      check `basis` per platform on both sides first ("The monthly report
      email", below).
  41. **`trip` is not only bookings.** It also files the FMS tracker's own
      journeys under platform `'fms'` — 155,403 rows for Ecosine and 86,366
      for Egari on 2026-10-01. Read "which channels does this car use" from
      `SELECT DISTINCT platform FROM trip` and every FMS-tracked car lists
      `fms`, a channel nothing ever "collects": the trip message held every
      journey on such a car as `booking_channel_down`, for good, from the day
      it went live, and the hold read as "Bolt is down". Filter on
      `is_booking` (trip_norm / trip_ext) or name the booking channels
      (`BOOKING_SOURCES` in src/driver_sms.js). And "collected that day"
      means a run whose window COVERS the day — `window_start <= day AND
      window_end >= day` — not one that merely ends on or after it: the
      half-hourly run covers 3 days, so for an older day only the nightly
      catch-up counts.
  42. **Sum the raw figures; round only to print.** A total built by adding
      figures already rounded to the fils drifts: the revenue target's month
      read AED 3,999.95 for a target typed as 4,000 — 27 days at 131.85
      instead of 131.851852 (api/revenue_target.js computeMonth keeps the
      unrounded plans for every sum; test/revenue_target.test.mjs §5 fails
      three checks without it).
  43. **`page.goto` to the URL the page is already on is a hash jump, not a
      reload.** A Playwright test that writes rows and then "goes" to
      `/?ui=desktop#access/settings` while already there keeps the page's old
      figures — the Access pages test read "0 cars" from a panel drawn before
      its trips existed, while the save one second later found 3. Reload
      explicitly (`page.reload()`) after writing what the page must show.
      Hit again the same day re-taking the phone oracle: a second
      `open('today')` on the page whose target cards had just been removed
      captured the stripped screen as "today with the sheet open", and the
      replay failed on it. Take each capture on a fresh page.
  44. **A new API call on a phone screen fails two suites that have nothing
      to do with it.** test/phone_classic and test/phone_arkiv answer every
      `/api/` request from one recording (test/fixtures/phone_api.json.gz)
      and fail "every API call was answered from the recording" on any key it
      lacks — `/api/target?t=29836915` when the Today screen started asking
      for the month's target. Do NOT re-record the whole file: the mock is
      random, so every screen's data changes and the classic oracle would
      have to be re-taken whole. Add the ONE answer, from the mock, as of the
      recording's own instant (`at`, frozen into the page's clock — the key
      carries that minute), then re-take only the screens it changes, after
      proving each is byte-identical to its old oracle with the new element
      removed (2026-10-02: Today, 6,930 characters either way). Say so in
      the oracle's `retaken`. The mock (mockapi.mjs) needs the route too, or
      test/mockapi and test/route_smoke fail "every route the UI calls has a
      mock fixture" — and their summary line prints only the first route
      missing.
  45. **A test seeded on fixed dates against a "last N days" window fails on
      the calendar, not on the code.** test/driver_photo seeded four trips on
      2–5 September and asked `/api/drivers/directory?days=30`; on 2 October
      the first fell out of the window and the check read "trips 3 — four
      were seeded" with nothing changed. Seed relative to today (`ago(n)`, a
      Dubai day n days back) when the route under test counts back from now.
  46. **"Now" on a live page is the last collection, not the clock — and
      only the INTRADAY collection.** Bookings arrive with each collection
      run: on production at 10:59 the live strip's latest booking was 10:27.
      Judged at the clock, the first page read half an hour of trips behind
      with nothing wrong. Judge at the last `incremental` run of the booking
      channels (they run together every half hour: Uber, Bolt and the hotel
      channel all finished within a minute of 11:01 on 2026-10-02). Two
      wrong turns, both measured: the oldest last run of every channel that
      ran today pins the cut at 01:21 all day, because the nightly `catchup`
      runs then and counts as "ran today"; and the clock overstates the
      shortfall by the lag. api/target_hours.js collectedTo(). And a run
      stores its rows as it goes and writes `finished_at` at the end: on
      production the answer computed at 13:01 counted Uber trips that ended
      12:59 against a cut of 12:41, because the 13:01 run (finished 13:01:51)
      had stored them already — the page read the 12:00 hour at 37 trips
      against 14 due. The cut is the later of the last finished run and the
      newest row stored today (`trip.ingested_at`), never later than now.
  47. **An hour holds the trips REQUESTED in it, and Uber files a trip only
      once it is over — so the hour just gone is about half in.** Measured on
      production 2026-10-02 through the API (GET /api/trips/list for the
      day, then GET /api/trip for each sampled trip's `ingested_at`, which
      an upsert does not move): 161 Uber trips of 1 October, spread over the
      day, were first collected 20 / 37 / 55 minutes after they were
      REQUESTED (10th / median / 90th percentile) — 2 / 11 / 26 minutes
      after they ENDED, so most of the wait is the trip itself and the rest
      the collection cadence. Six a day over the 28 days before: the same
      shape every day (5 September slower, one trip 8 hours). Bolt and the
      hotel channel file within minutes of the request. The first page as
      first shipped judged an hour final the minute it ended: at 12:08 it
      called 11:00–12:00 under and the day AED 2,344.78 behind, while the
      12:00 hour held 0 trips of a usual 40 and the latest booking held was
      11:57 — a collection at 12:08 with every channel in. Compare like with
      like: api/target_hours.js seenCurve() reads, per hour, the share of
      its final figure that had been collected by the cut's clock on each of
      the 28 days, and judges "due by now" and each hour gone against that;
      an hour is over the moment it reaches its target, "still arriving"
      while a usual day would add 2% more of it within the next hour
      (ARRIVING), and settled after that — judged against what the usual day
      had in of it by now, not against all of it. Settled cannot be a fixed
      share: on production after 31fce4c, at 12:31, the hours 00:00–10:00
      stood at 95.3–99.7% of their final figure (fares) and 95.7–100%
      (trips) on the usual day — the rest of an hour comes with the nightly
      catch-up or later — and a first rule of "98% in" left 03:00 (97.8%)
      still arriving nine hours on. A restored or backfilled day carries the restore's time in
      `ingested_at`, which would read as "nothing reported by now" and turn
      every day into a day ahead — so a day counts only when half its
      bookings were first collected within a day of being requested, and
      under 7 such days the clock stands in and the panel says so. Not
      covered: a Bolt trip is stored at request and marked completed later
      (its `ended_at` is after its `ingested_at`), and no column says when;
      it is read as reported from its first collection — a small over-read
      on a channel of about 5% of trips.
  48. **A 403 from fleet-api.yango.tech is not always the key — read Yango's
      own words.** A key or client id Yango does not accept is answered 403
      `{"message":"invalid client id or api key"}` (measured with the wrong
      client id shapes, /api/probe/yango/keyapi). Anything else on a 403 is
      the METHOD: on 2026-10-11/12 orders/list answered 403 "Method not
      allowed" while the same key read 146 drivers and 104 cars in the same
      run, all four of the park's keys still listed the orders permission,
      and the cause was Yango cutting the park to its main functions. The
      collector wrote every 403 as `invalid` and the banner said "replace
      YANGO_API_KEY". src/sources/yango.js keyPost now writes `unentitled`
      for anything but Yango's bad-key wording (test/yango_once_a_day §6).
      Before blaming a Yango credential, ask the console with a working
      session for its notifications
      (`POST /api/fleet/notifications/v3/notifications/fetch`) — Yango
      announces a reduced mode there ("Yango cut to its main functions",
      below).

* **A CABMAN LOGIN IS THE USER, NOT THE INTERFACE ID — AND "NO ACCOUNT" WAS
  ONLY EVER "NOBODY ASKED".** Ecosine and Egari share InterfaceUniqueId 81;
  `admin_ecosine` returns 175 plates over four companies and none of Egari's,
  `Egari_Luxury_Cars_Integration` returns exactly Egari's five Teslas. So a
  second fleet is a second entry in `config.cabman.fleets` with its own user
  and password, never a second interface id, and two logins on one id are
  normal. Before 2026-10-06 #feeds said "no CABMAN account for Egari" and the
  occupancy notes said "Ecosine only" while the portal showed the cars
  connected for weeks. When a car reads "no account" on a feed, ask the
  operator whether the provider's portal shows it before believing the
  sentence. Discovery files accounts as `81/<CompanyName>`, so the Egari
  company arrives as a NEW pending account on interface 81 (five companies on
  one id, so it is never linked by configuration); link it on Fleets.

* **`arkiv_classic_frozen` driver/drv-0 CAN FAIL UNDER FULL-SUITE LOAD AND
  PASS ALONE — THE AVATAR'S ERROR RACES THE SNAPSHOT.** Measured 2026-10-06:
  the only difference between the failing and recorded HTML was the avatar.
  The mock photo URL (cloudfront) cannot load in this sandbox, so `onerror`
  adds `av-lost`. The harness waits a fixed 250 ms, and under the full suite
  the error sometimes lands after the snapshot. The same tree then passed 3/3
  run alone, and the parent commit passed alone too. Before blaming a change
  for this view, diff the written HTML. If the only difference is `av-photo`
  vs `av-photo av-lost`, it is this race. The lasting fix is to wait for
  `document.images` to settle before hashing.

* **`INSERT … ON CONFLICT DO UPDATE` CHECKS NOT NULL ON THE PROPOSED ROW
  FIRST — AN "UPDATE-ONLY" `upsertMany` OF A FEW COLUMNS CANNOT WORK.**
  `src/sources/uber_payout_orders.js` annotated a payout already in the
  register with `upsertMany('platform_payout', [{platform, fleet_id,
  payout_ext_id, audit_amount, audited_at}])`. Postgres refuses that proposed
  row for its missing `paid_on` before it ever finds the conflict, so every
  audit window containing one known wire threw. On production that was both
  fleets, every night: "null value in column paid_on … violates not-null
  constraint", 2026-10-06 23:44Z and 23:47Z. Its test passed because it wrote
  its own INSERT with `paid_on` in it, so it proved its own SQL and not the
  module's. To change columns of a row that exists, use `UPDATE`, and test
  through the module's function (`recordWires`), never with hand-written SQL.

* **UBER PUBLISHES A RIDE'S FARE HOURS LATER, BY A DELAY THAT IS NOT FIXED —
  SO ASK EVERY HOUR, AND READ THE CUTOFF BEFORE BLAMING ANYTHING.** Trip rows
  arrive every 30 minutes; the per-trip fare comes only from the payments
  report (`pullTripFaresAcross`), and that report stops at a point in time
  that trails the clock. Measured on production:
  - **7 Oct**, asked at 01:10 Dubai on the 8th: every trip that ended up to
    21:08 Dubai was in it, and none after (87 completed trips, 11 of them
    cash). Asked again at 07:07 Dubai: all 786 priced. A lag of about 4 hours.
  - **6 Oct**, asked at 01:10 AND at 11:55 Dubai on the 7th: the report still
    stopped at about 21:10 Dubai on the 6th (954 Ecosine orders where the
    trips needed about 1,190). It had them by 01:10 Dubai on the 8th. A lag of
    15 hours or more.
  The tell is the shape: priced trips end at a clean time and NOTHING after
  it is priced, whatever the payment method or fleet. Every order in the
  report matched a held trip (`unmatched: 0`), so the missing ones were
  simply not published yet. `iso()` is a UTC date and the report's end date is
  inclusive, so the window was not the cause.

  It cost more than a figure. Target settles a day at 99% priced
  (`SETTLED_COVERAGE`), and the 05:00 Dubai cash texts (`cashDepositRun`) wait
  for every Uber cash trip to carry Uber's amount and give up at 09:00. On
  8 Oct they waited 05:00–07:00 for 11 cash trips and went at 07:15 only
  because a pass was run by hand at 07:07; 6 Oct's late trips were not
  published until that evening, so its cash texts most likely never went.
  One ask a night (and then one at 09:00, 2026-10-07) was not enough. Since
  2026-10-08 `fareRefresh(2)` runs every hour at five past (`FARES_CRON` in
  Settings): the fare walk alone, in the collection queue, so a day completes
  within the hour after Uber publishes it. Its run rows read `uber / fares`.
  If a morning still reads unsettled, look at those rows and at the hour the
  priced trips stop.

* **AN OK ROW IN `collection_run` IS NOT A TRIP COLLECTION.** Two kinds of
  `uber` run fetch no trips: `fares` (hourly) and `<x>:payout` (the payout
  walk, every two hours). The SMS freshness gates, the Target settled rule,
  the morning report's data health, the channel-health and compare panels and
  the money workbook all counted any ok row as "the day was collected", so the
  payout walk had been vouching for trips it never fetched, and the hourly
  fares pass would have done it every hour. They share `api/run_kinds.js`
  `TRIP_RUN_SQL` now (NULL-safe: `mode` is nullable). The credential banner
  deliberately does NOT use it, because a fares run does prove the login
  works. A new reader of `collection_run` that means "were bookings fetched"
  must use it.

* **`test/mount.mjs` STUBS `requireAdmin` TO A PASS-THROUGH, SO NO ROUTE TEST
  CAN SEE THE ADMIN GATE.** A route moved behind or out from under
  `requireAdmin` passes `route_smoke` either way, and setting `ADMIN_TOKEN` in
  the env changes nothing, because the stub never reads it. To test the gate,
  mount with the real one: `mountAll(db, { inject: { requireAdmin:
  adminGate({ env: { ADMIN_TOKEN: 'synthetic' } }) } })`, as
  `test/fares_run_open.test.mjs` does for the open `POST /api/uber/fares/run`.
  That route has no gate by the operator's ruling of 2026-10-07 ("stop admin
  token check on this one").

* **A DAY "NOT SETTLED" HAS TWO CAUSES, AND THE WORDS MUST NAME THE ONE THAT
  HOLDS.** `settledness()` (api/revenue_target.js) holds a day back when a
  channel that has been collecting has not delivered it yet, OR when fewer
  than 99% of its bookings carry a fare. The day's own `why` says which.
  Since UBF-5 the second cause is the common one, so it is tempting to write
  "waiting for Uber's fares" for every unsettled day. The Month target page's
  first draft did exactly that, and the mock caught it: 31 August was 100%
  priced and was held back only because a channel had not delivered it, yet
  the page blamed Uber. A page that speaks about an unsettled day prints the
  day's `why` (the month page: `trajectory.unsettled[].why`,
  `drivers.left_out[].why`, a `title` on the table cell). Never a guessed
  reason. `test/target_month.test.mjs` holds the channel case.

* **"THE SUITES THAT IMPORT A TOUCHED MODULE" DO NOT INCLUDE THE ONES THAT
  RENDER IT.** ab91df6 (UBF-5) changed two sentences in
  `api/public/target.js` and `today.js`. It went out after the 118 suites
  that import a touched module were green. `test/phone_classic.test.mjs`
  was not among them: it renders the phone's screens in Chromium from the
  served files and compares each `#m` to a recorded oracle, so it never
  imports `target.js`. It failed at the next full run (2026-10-08) on
  exactly those two sentences. An intended change to anything the phone's
  old skin draws is not finished until the oracle is re-taken
  (`bin/phone-fixture.mjs oracle api/public "<label>"`) and the new oracle
  is proven to differ from the old by nothing but the intended text. The
  same goes for `test/arkiv_classic_frozen.test.mjs` on the desktop. A
  partial run is a guess; the full suite is the proof.

* **A LINK CONFIRMED ON THE SAME PERSON PAGE IS NOT A PROMOTED ONE.**
  Confirming a pair folds the Drivers page and the driver pages
  (`api/identity_links.js`) and leaves `person_key` exactly where it was. Every
  total groups by `person_key`: Target, Month target, the 08:00 email, payouts
  and statements. So those totals kept counting the two records apart.
  Measured on production 2026-10-08:
  - 295 confirmed links had never been promoted, splitting 184 people;
  - the Month target page's 137 "active drivers" were 119 people;
  - the Target page's trips minimum (active × 12) was inflated to match.
  `/api/drivers/identity-links` marks each link `promoted` or not; anything
  unpromoted is a count that is wrong. The operator's review that day
  promoted them all (FROM_REVIEW in `api/identity_map.js`). Re-check the
  count after any batch of confirmations on the page.

* **"TWO CARS AT ONCE" COUNTS COMPLETED TRIPS ONLY.** `/api/driver/trips`
  returns cancelled requests too, with a plate and a time window. A Bolt
  request cancelled while the driver was mid-ride on Uber looks exactly like
  a second car. The first pass of the 2026-10-08 sweep read every row and
  found 90 overlapping trips on 24 days for one man. On completed trips
  there were 7, and 20 "contradicted" people became 7. Filter
  `outcome = 'completed'` before calling any pair two people. Hotel
  `ended_at` is a booking close, not a drop-off (the Shehzad entry's
  caveat), so a hotel trip spans its start plus a short window, never its
  `ended_at`.

* **`/api/driver/profile` AND `/api/driver/trips` RESOLVE BY NAME, SO TWO
  MEN WITH ONE NAME READ AS ONE.** Asking for "ZAHID KHAN ISMAIL ISMAIL"
  by his own Uber id returned the accounts and trips of "Zahid Khan Afridi
  Mohabbat Khan": the two share the folded key "zahid khan". Group people by
  the directory (`/api/drivers/directory`, the Drivers page's own spine),
  never by a profile's `ids`. And do not separate two same-named men with
  these endpoints at all; that question goes to the operator.

* **PUTTING A LINK BACK IN THE QUEUE DOES NOT SPLIT THE DRIVERS-PAGE ROW.**
  `POST /api/same-person/decide {verdict:'undecided'}` clears `confirmed_at`
  and the card is pending again, but the person spine (`src/persons.js`)
  folded the two accounts onto one person row when the link was confirmed,
  and the spine NEVER detaches — by design, because a row may carry money.
  Measured 2026-10-08 on the Yango "MUHAMMAD KHALID" (8089d680…): link back
  in the queue, and `/api/drivers/directory` still listed the account inside
  Muhammad Khalifa Afzal Khalid. The product has no detach route; the split is
  a recorded migration (`sql/schema_v101.sql`). Check the directory row, not
  the link, after any un-confirm.

* **A REGISTER MERGE DOES NOT FOLD TWO PERSON ROWS THAT CARRY MONEY.** The
  spine folds a component's rows only while neither has a ledger or ledger-
  audit row, and on this fleet almost every person row has one. So promoting
  a ruled pair into `api/identity_map.js` fixes every `person_key` total and
  leaves the Drivers page showing two rows. Measured 2026-10-08: 35 of the 192
  people the operator ruled one person were still two rows. The operator's
  ruling is the authorisation; the fold is a recorded migration that moves the
  money with an audit row (`sql/schema_v93.sql`, `sql/schema_v102.sql`). After
  any register change, group the directory by register key and look for a key
  on two rows.

* **A LOOPBACK CALL THAT DOES NOT CARRY THE ASKER'S COOKIE IS ANONYMOUS — AND
  WHILE SIGN-IN IS OPTIONAL, ANONYMOUS IS SERVED EVERYTHING.** The chat
  assistant reads the data by calling the dashboard's own routes over
  `127.0.0.1`. A call made without the asker's `fm_sid` reaches the gate as a
  visitor, and in open mode the gate gives a visitor every class of data. A
  Dispatcher (no cash) was then handed the cash figures, and an Egari-only
  manager got both fleets' totals. Measured by reverting `fetchApi` in
  `api/agent_routes.js` to send no cookie: 3 of 12 checks in
  `test/agent_access.test.mjs` fail. Any server-side code that calls its own
  API on somebody's behalf must forward that person's cookie (and only it).
  Forwarding the cookie IS the access control.

* **A `fleet: 'mixed'` ROUTE REFUSES A ONE-FLEET READER OUTRIGHT; A `param`
  ROUTE NARROWS SILENTLY.** `/api/kpis` combines both fleets in every row, so
  the gate refuses it to an Egari-only role with "combines the records of
  every fleet". `/api/drivers/directory` is `param`, so the gate narrows it to
  Egari without the caller asking. Two consequences:
  - Anything that labels a result from its own arguments ("both fleets")
    mislabels a narrowed one. The assistant takes the reader's one fleet from
    the gate (`fixedFleet`) and writes it into every definition; reverting
    that fails 1 check in `agent_access`.
  - A one-fleet reader's question about totals has to be answered from a
    `param` route, or said to be closed to them. It must never be shown as a
    zero.

* **A MODEL'S OWN DATE ARITHMETIC IS NOT TO BE TRUSTED, AND NEITHER IS ITS
  USE OF ITS OWN PLACEHOLDERS.** Seed 2.0 Pro, rehearsed on production data
  on 2026-10-09:
  - It read "last Thursday" as yesterday, and could not express "the same day
    last week" at all. Every date now goes through `resolve_period` and
    `shift_period` (`api/agent_period.js`), which say which reading they
    took. The prompt forbids computing a date.
  - Given `{{r1.gross_fares_aed}}`, it wrote "AED {{…}}" and "{{…}}%". The
    fill absorbs a repeated unit.
  - It invented a placeholder form, `{{r4.rows[0].completed}}`, which went to
    the phone unfilled. The fill knows exactly two forms (`{{rN.key}}`,
    `{{rN.rows[i].col}}`). Any other text in double braces is refused and
    corrected, and never shown.

* **THE CHAT CANNOT BE REHEARSED THROUGH `bin/live-ui.mjs`, AND A SCRATCH
  SERVER HOLDS THE CODE IT STARTED WITH.** `live-ui.mjs` proxies GETs to
  production and has no write path. The chat is `POST /api/agent/chat`, and
  production's copy is whatever was last deployed. So a rehearsal of
  working-tree agent code needs a local server that mounts
  `agentRoutes` itself and proxies its loopback tool calls to production.
  That server is a Node process: it does not reload `api/agent_*.js` when you
  edit them, and one rehearsal "still" showed a bug that was already fixed for
  that reason alone. Restart it after every server-side edit before judging a
  screenshot. Only the static files under `api/public/` are read fresh.

* **A COMPONENT MOUNTED ON `<body>` INHERITS EVERY SKIN'S GLOBAL CLASSES —
  ITS NAMES MUST BE ITS OWN.** The chat widget was first written with `ak-*`
  classes, which is the Arkiv skin's own prefix (`.ak-ctl`, `.ak-bar-n`: 32
  of them in `arkiv.css` and `m/arkiv-m.css`). The two sets happened to be
  disjoint, but nothing kept them so: a skin `.ak-panel` would have restyled
  the chat window, and a widget `.ak-btn` every Arkiv button on the page.
  It also marked numeric cells with a bare `n`, which `app.css`,
  `arkiv.css`, `m/m.css` and `m/arkiv-m.css` all style globally. Renamed to
  `asst-*` before it shipped. `test/agent_units.test.mjs` fails if the
  widget's stylesheet styles a class without that prefix, or if any other
  stylesheet styles one with it (each proved by revert). Two more rules for
  anything mounted on `<body>`:
  - its stylesheet goes BEFORE `arkiv.css`, which must stay the last sheet
    (`arkiv_skin`);
  - every route it calls needs a mock fixture (`mockapi`) and an entry in
    the phone recording `test/fixtures/phone_api.json.gz` (`phone_classic`,
    `phone_arkiv`). A call that is missing from either is reported as a miss.

* **RE-SAVING A MONTH'S TYPED TARGET IS NOT NEUTRAL — THE MONTH TARGET FLOATS
  WITH THE CARS.** October 2026 was typed as AED 1,750,500 over 101 cars; by 11
  October 104 cars had earned and the month read AED 1,795,786.01. A save of
  the same typed figure re-bases on today's cars and quietly takes the joined
  cars' share back out. Anything that re-saves a month on the operator's
  behalf (the weekday cutover, applyWeightCutover) must keep the month as it
  STANDS — computeMonth's monthRaw — not the typed gross. Measured by revert:
  test/target_weights §5, 37,100 became 34,100 (2 checks fail). And the row it
  writes must hold what it spreads: the month as it stands and the cars it
  spreads over, beside the rate worked from them. The first build kept the
  Owner's 34,100 over 11 on a row whose rate was worked over 37,100 and 12 —
  three figures on one row that do not multiply out. "Set at" on the pages is
  read from the last save NOT labelled system:reweight (`typed` in
  computeMonth), so the Owner's figure is still what the page says was set.

* **A TARGET SHAPE LEARNED FROM HISTORY MUST BE FROZEN WHERE IT IS USED, OR IT
  RE-SCORES THE DAYS ALREADY JUDGED.** Weekday weights computed from "the last
  8 weeks" on every request move every morning, and a day already reported
  over or under would change verdict. So a revenue save stores the weights it
  shared by on its own row, and a month's trips weights are kept in
  target_weights the first time the month is read on or after its first
  weighted day. And note what this means for tests: a fixture with under 4
  whole weeks of history never reaches the weighted path at all —
  revenue_target, target_month, low_trips_email and target_sms passed
  untouched for exactly that reason; test/target_weights is the one that
  builds 13 weeks.

* **FREEZING THE WEIGHTS ON EACH SAVE IS NOT ENOUGH: A DAY'S SHARE OF A
  SHORTFALL ALSO DIVIDES BY THE WEIGHTS LEFT, AND THOSE MUST BE THE SAME
  SAVE'S.** The first weighted build gave day i the share w(i) ÷ (the weights
  of days i…end), each of those days weighted by the save in force on ITS
  date. A later save therefore changed the denominator of every day before
  it, and a day met to the fils could turn "under" a week later. An
  independent review found it (2026-10-11); with production-like weights and
  a weighted save on Tue 13 Oct, every day of 1–12 Oct moved. computeMonth's
  shareOf(i, from) now reads both the weight and the weights left under the
  save in force on `from`. test/target_weights §3 fails 1 check when it is
  undone.

* **A LEARNED SHAPE IS FROZEN BY THE REAL CLOCK, NEVER BY THE DAY A PAGE WAS
  ASKED "AS OF" — AND THE RULE STARTS THE DAY IT IS FIRST FROZEN, NOT THE DAY
  IT WAS RULED.** `monthTarget(q, { today })` accepts any day; freezing by it
  kept December, in October, from weeks that had not happened yet. And a
  deploy that lands after the ruled day (WEIGHTED_FROM, 11 Oct) must not
  re-score the days between: the first month kept sets min(from_day), and
  every later month reads its start from there. monthWeights takes
  `{ now }` (the real clock); the caller's day is only what it reads. Tests:
  give every monthTarget/monthWeights/lowTripsRun call an explicit `now`, and
  make the test's clock run forward only — the first read of a month also
  keeps the PREVIOUS month (yesterday's verdict on the 1st), so one call "on
  the 25th" before the deploy-day section froze October from the 25th and
  failed five unrelated checks.

* **"THE LAST 8 WEEKS" ON A MONDAY INCLUDES A SUNDAY SECONDS OLD.** The
  collectors settle a day over the next morning (Uber files a trip ~37
  minutes after it is requested; the nightly catch-up runs after 02:00). A
  month that starts on a Monday would learn from the Sunday that just ended,
  half priced. weeksBefore() takes the newest week that ended SETTLE_DAYS (2)
  before the learn day — 1 Feb 2027 learns to 24 Jan, not 31 Jan.

* **A WEIGHTED MONTH'S PACE IS EARNED ÷ PLANNED, NOT THE AVERAGE DAY × THE
  DAYS.** A month that opens on a Sunday (0.78 of an average day) and meets
  its plan to the fils read "79% of the target" on the 2nd under the old
  pace. paceEnd for a weighted month is earned + (earned ÷ planned) × (the
  plans left); the Month target page's recent pace runs its earning per
  AVERAGE day over the weights left. Both are summary.pace_basis = 'plan'.

* **A FIELD THE GATE BLANKED LOOKS EXACTLY LIKE A FIELD THAT WAS NEVER
  THERE — AND A NEW FIELD IS ONLY BLANKED IF THE MANIFEST NAMES IT.** The
  shaper (api/access/shape.js) answers a role that lacks a class with a 200
  whose withheld fields are null. A null position is also what a dead
  tracker looks like, so a reader of the body alone says "no tracker
  reported" — a reason that is not the true one. Read the classes it
  withheld from `x-fm-withheld` (and `_withheld` on an object body); the
  assistant's `get()` does (api/agent_tools.js), and `live_cars` says
  "withheld from your role". The other half: adding a field to an existing
  route adds nothing to its manifest entry. `place` (the area name) on
  /api/live is a location, and until `[].place` sat beside `[].lat`/`[].lng`
  under LOC, a Finance manager — who holds no locations — was handed "Deira"
  for every car (proved by revert in test/agent_reach.test.mjs). Every new
  field on a classed route goes into manifest.json in the same commit.

* **/api/live IS NOT "ONE ROW PER CAR WITH A POSITION".** Measured on
  production 2026-10-13: 268 rows — 176 CABMAN, 70 FMS, and 22 Uber
  driver-status rows that carry no coordinates at all; 179 of them stale
  (no fix in 30 minutes), the oldest last heard from about 2.5 years ago.
  76 cars had a fresh position. Count positions after `lat IS NOT NULL`,
  and never call a stale row "where the car is" — it is where the tracker
  last spoke, with an age.
  **And an Uber row HIDES the car's position.** /api/live keeps the newest
  telemetry row per plate from any source (`LATEST_FIX`,
  api/telemetry_sql.js), and Uber's driver-status rows — no coordinates —
  are often the newest. Measured on production 2026-10-13, 11:2x Dubai: all
  22 coordinate-free rows were Uber's, and 13 of those cars had a GPS fix
  under 30 minutes old (/api/where/fleet at that minute). L19262 had been
  placed by FMS eight minutes earlier; the assistant said "no tracker
  position is on record". The assistant now asks /api/where/fleet (fixes
  only) for those cars, and /api/where for one car's last fix today. **The
  live map has the same gap and is NOT changed** — it draws only rows with
  coordinates, so those cars are missing from it; the fix there is a
  `LATEST_FIX` that prefers a row with coordinates, which costs the
  one-index-probe-per-plate path (PERF-3) for plates with only Uber rows,
  and waits for the operator's word.

* **A MANIFEST PATH WRITTEN `list[key=value]` BLANKS NOTHING — NOT
  FIXED, FOUND 2026-10-13.** api/access/shape.js `parsePath` splits on dots
  and peels trailing `[]`; it has no selector syntax, so
  `components[category=cash_collected]` is one literal key no object
  carries, and `transform` walks past it. Four entries are written this
  way (measured by reading every path in manifest.json):
  /api/driver/earnings `components[category=cash_collected]` (CASH), and
  /api/driver/standing `metrics[key=revenue]` (EARN),
  `metrics[key=completion|cancel]` (COND) and five `metrics[key=…]` (BK).
  So, on the pages, a role holding EARN but not CASH (Analyst, Operations
  manager) is shown the cash-collected statement lines, and on a driver's
  standing a Dispatcher, Fleet technician or Clerk sees the revenue
  percentile and a Finance manager, Fleet technician or Clerk the completion
  and cancellation percentiles. The assistant's `platform_statements` drops
  the cash lines itself when the gate says CASH was withheld (agent_reach
  §7, proved by revert); the shaper is left as it was, pending the
  operator's word. Until it is fixed: never write a selector into a path
  and believe it is enforced — check with a role that lacks the class.

* **A SNAPSHOT TEST THAT SETTLES ON "TWO READS AGREE" CAN SETTLE ON A
  HALF-LOADED IMAGE.** test/arkiv_classic_frozen.test.mjs failed inside
  `npm test` and passed alone (2026-10-13): driver/drv-0 activity and
  territory, the captured HTML differing from the recorded one in one
  `<img>` and nothing else. The mock's driver photograph is a cloudfront
  address this sandbox cannot reach; it ends in the onerror swap to the
  initials, and under the suite's load the failure took longer than two
  250 ms reads. The settle loop now also waits while any image in view is
  incomplete. A file that passes alone and fails in the suite is a race to
  measure, never a flake to re-run.

* **A SYNTHETIC PLATE WITH A DASH 404s EVERY VEHICLE ROUTE.**
  `normPlate` (api/vehicle_routes.js) and /api/where, /api/track strip
  spaces and dashes from `?plate=`, so a fixture plate `P-CAR` is asked for as
  `PCAR` and is "vehicle not found" — and a check written as "no 0,0 fix in the
  trail" then passes on an empty answer, proving nothing (2026-10-14,
  test/vehicle_place.test.mjs, caught only by the revert run). Insight tests
  that call `computeInsights` directly are unaffected; anything through a
  route must use a dash-free plate.

* **0,0 IS "NO SATELLITE LOCK", NOT A POSITION, ON EVERY READ — use
  `REAL_FIX` (api/telemetry_sql.js).** `lat IS NOT NULL` is not enough:
  trackers file 0,0 without a lock, and every route that said only "not
  null" drew the car in the Gulf of Guinea (L68713's last position on
  record, 2026-10-14). /api/where (three reads), /api/where/fleet,
  /api/map/days, /api/track, the parked spots and the vehicle profile's
  `last_position` now share the one predicate. A new read of
  `telemetry_snapshot` positions uses it or says why not.

* **A FIXTURE THAT MIXES A FIXED DAY WITH `ago(N days)` FAILS ON ONE DAY, AT
  ONE HOUR.** test/agent_reach.test.mjs pins its scenario to D = 2026-10-11 and
  stamped a "stale" car `ago(3 * 1440)`. On 2026-10-14 between 13:45 and 14:45
  Dubai that instant IS D at the hour the fleet-at-14:15 check reads, and the
  check counted two cars (the full suite of 2026-10-14, run at 14:23). It
  passes on every other day and at every other hour, which is what makes it
  look like a flake. A fixture anchored on a fixed day stamps every other row
  on fixed instants too; `ago()` belongs only to rows the test reads relative
  to now.

* **THE PHONE RECORDING ANSWERS ONLY WHAT IT RECORDED, AND A NEW FETCH
  FAILS TWO CHECKS AT ONCE.** test/phone_arkiv.test.mjs asserts that every
  call at 390 px was answered from test/fixtures/phone_api.json.gz, and
  test/phone_classic.test.mjs compares the old phone's DOM byte for byte. A
  screen that starts asking for a new endpoint therefore needs that ONE answer
  added (taken from mockapi.mjs with the Node clock frozen at the
  recording's `at`, as bin/phone-fixture.mjs would) and, if the old skin
  draws it, the classic oracle re-taken — after showing which screens moved
  and that each change is the intended one. Re-recording the whole file
  changes every answer (the mock is random) and is not the fix. Done this way
  for /api/vehicles/directory on 2026-10-14 (FIX-STATUS VF).

* **ONE RIDE, TWO READINGS, AND THEY CAN DISAGREE ABOUT WHO.** Since
  2026-09-23 an FMS car's ride is usually two `occupancy_segment` rows — FMS's
  journey seat count and FMS's live seat count — and `/api/driver/unauthorized`
  attributes each reading on its own. They can land on DIFFERENT sides of its
  split: on 2026-10-14 one person's fortnight held a ride (13 October, 17:06)
  named by the live reading (last trip on the car) and only a candidate by the
  journey reading, which is the one the server counts (`counts_once`). So the
  server's totals said 6 named + 12 candidate where the rides are 7 + 11. Any
  view that draws these per ride must fold readings into rides by the
  response's `dedupe_rule` and take the strongest rung any reading gives —
  `api/public/unbooked.js` `ridesOf` does — or it either draws one ride twice
  (every reading) or quietly downgrades it (`counts_once` alone). The answer
  is also capped at 400 readings, newest first (`truncated`): say where it
  stops (`truncationWords`).

* **A CANCELLED BOOKING HAS NO END, AND `bookingWindow()` WILL INVENT ONE.**
  Its estimates (≈2 min a km, up to 3 h; 30 min with nothing) are for a
  COMPLETED booking that arrived without its end. On a cancelled one they drew
  a ride that never happened, and the unbooked list said "nearest is a bolt
  trip 0 min away" — read by the operator as a Bolt trip (2026-10-14; 16 of the
  17 "0 min" rows that week were cancelled bookings, Bolt's own record saying
  `ride_duration 0`, `fare_finalised 0`). A cancelled booking is now its
  request instant, and the reason names the cancellation (FIX-STATUS NB).
  Bolt's raw order carries `ride_duration`, `arrived_to_pickup`,
  `pickup_duration` and `fare_finalised` — read them before calling an order
  a ride.

* **A STORE IS RECORDED ONLY AS FAR AS IT HAS BEEN BUILT.** A page reading a
  rolled-up table must judge "complete" by what the last pass READ, not by the
  collector's last run: /api/online/hours did the second and, straight after
  the deploy that added `driver_online_hour`, answered "nobody online" for a
  whole day from an empty table (2026-10-14). `driver_online_hour_build`
  (v107) records the instant the pass read the timeline and the first day it
  is built back to.

* **THE FRONT END DOES NOT ADD FOUR HOURS EITHER.** test/timezone.test.mjs
  reads api/public/ too: `new Date(ms + 4 * 3600e3).toISOString().slice(0, 10)`
  in api/public/unbooked.js failed it in the full suite on 2026-10-14. Use
  `dubaiDay` / `dubaiClock` (api/public/tz.js).

* **THE DRIVER EARNINGS TILES DO NOT ADD UP, BY CONSTRUCTION — AND BOLT'S
  CANCELLED BOOKINGS ARE COUNTED AS FARES** (measured 2026-12-17, the operator
  asked "what's wrong with the earning data"; one driver, person p80, November
  2026, reconciled to the fil). On the Earnings tab:
  - *Net earnings* (driver_day.money, 9,957.25) = Uber's statement net AFTER
    commission (8,210.65) + Bolt's trip prices BEFORE commission (1,746.60).
    Two sides of the commission in one figure.
  - *Bank collection* (6,985.24) is Uber ONLY, and exactly Uber's four FULL
    payout weeks inside the month (2–29 Nov: 1,845.08 + 2,005.57 + 1,520.05 +
    1,614.54). The calendar-month net beside it carries 1 Nov — a seventh of
    the week 26 Oct–1 Nov (net 359.66, cash 60.13), paid in that week's
    payout. Bolt and hotel file no per-driver payout at all.
  - Uber closes week by week: statement net 7,850.99 − statement cash 1,023.05
    = 6,827.94, and Uber paid 6,985.24 — +157.30 = tips 73.25 + Salik 25.80 +
    58.25 of Uber adjustments not broken out. Uber's statement gross
    (10,468.22) equals our trip fares (10,468.26) over full weeks; fees are
    25.0% of gross.
  - `driver_payout_day` holds Uber payouts at TWO grains under one key
    (platform, driver, day): daily rows (period_days 1) and a weekly row on the
    week's Sunday (period_days 7) carrying the week's total. Mon–Sat dailies
    sum to the weekly row; a Sunday's own daily row is displaced by the weekly
    one. Never add both grains.
  - *Cash in hand* (1,477.02) prices cash trips from trip fares on both
    platforms (Uber 1,023.02 + Bolt 454.00); Uber's own statement cash for the
    calendar month is 1,083.18.
  - **The defect:** Bolt's portal writes the quoted price on bookings that never
    ran (client_cancelled, did-not-show, driver cancelled), and trip_norm counts
    them as priced (`has_fare`), so they enter gross revenue and driver_day
    money as fares. p80: 10 such bookings, AED 638.60. Fleet, November: 241
    not-completed Bolt bookings priced at AED 13,213.20 against 426 completed
    at 29,188.50 — Bolt "gross" overstated by 45%. Bolt's own fleet-integration
    order (`bolt_fi_order`) has price NULL on those; only a no-show fee carries
    money (p80: commission 4.10, net 11.51).
  - **FIXED 2026-12-17 (FIX-STATUS BQP), at the data, not in the queries.**
    It is a FEED CHANGE: until August 2026 a priced client_cancelled row was
    always a fee (180 of 180 had price = `cancellation_fee`); from 3 Sep 2026
    the portal writes the QUOTE (796 priced, 18 fees, 778 quotes, AED 44,966
    to 17 Dec; Sep 9,823.80, Oct 13,076.20, Nov 13,132.80). The portal's own
    `fare_finalised` (unix seconds, 0 = nothing charged) separates them
    exactly: set on all 23,796 finished rides; on a ride that did not run set
    exactly when a cancellation or no-show fee was charged, price = that fee
    (263 of 263). `portalRow` keeps a price only for a finished ride or a
    finalised fee; `sql/schema_v135.sql` cleared the 778 stored quotes; the
    quote stays in `raw.price`. Fixed in trip.price, not in `has_fare`, because
    ~40 queries sum `price` with only `NOT is_complimentary` and would have
    kept counting quotes. **Uber's cancelled bookings are priced too** (4,843
    in 2026, AED 85,862.82, ~17.70 each): those are Uber's cancellation fees,
    real money, and were left alone. Yango's cancellations carry ~0 (AED 302
    on 393).
  - **A migration that changes trip money reaches months older than 14 days
    only through a FULL rollup**, and until 2026-12-17 the boot pass skipped
    when another process held the lock (a rolling deploy's old worker can).
    It now waits (bounded, 20 min). A tier month past its 5th computed in that
    gap is final for good — add no threshold set until the full pass after a
    money-changing deploy has finished.
  - **How Bolt keeps its commission** (`bolt_fi_order`, Egari's November — the
    fleet-integration feed answered Egari only): per finished order Bolt states
    `ride_price`, `commission` and `net_earnings`, and ride_price − commission =
    net_earnings on every order but one. Commission ≈ 25% (cash 25.31%, in-app
    24.85%, median 26.25%, range 18.6–26.3%). In-app (card) rides: Bolt keeps
    the commission and owes the rest. Cash rides: the driver keeps the whole
    fare and Bolt books the commission against the FLEET's balance
    (`commissions_cash`), taken out of in-app earnings before the WEEKLY
    payout, which goes to the FLEET's bank, not the driver's
    (`platform_balance_day`, fleet level: ecosine November payouts 7,555.32,
    commissions in-app 2,854.77, cash 1,574.29, booking fees 1,420). p80's Bolt
    month from Bolt's own orders: 9 rides, price 1,088, commission 275.73,
    net 812.27, + no-show 11.51 = 823.78; of which cash kept 439, in-app net
    498.91, and Bolt's payout for his work 498.91 − 114.13 (commission on his
    cash rides) = 384.78.
  - So p80's true November: Uber 8,210.65 + Bolt 823.78 = **9,034.43**, not
    9,957.25 (−922.82: cancelled prices 638.60, Bolt commission 275.73, portal
    vs Bolt price 20.00, less the no-show 11.51). Correction: of the "10
    bookings, 638.60" one was the 15.60 no-show FEE (fare finalised), so the
    quotes were 9, AED 623.00. After BQP the tile reads 9,334.25; the rest of
    the gap is Bolt's commission, which the tile still adds before (it says
    so in its first words).

* **CASH IN A HAND HAS THREE BASES, AND ONE OF THEM IS A CEILING** (`trip_cash.cash_basis`,
  schema_v136, 2026-12-17). `payments_report`: Uber's own cash_collected (booking fee and
  tolls the rider paid included). `fare_only`: the fare, a FLOOR — a rider's tolls paid in
  cash are not in it (Uber before its payments report, hotel, Yango). Bolt is neither:
  its portal price is ride price + booking fee and Bolt subtracts the rider's CASH
  DISCOUNT from what the driver took, so `bolt_order` (price − cash_discount, where
  bolt_fi_order holds the order: Egari) is Bolt's own figure and `bolt_price` (Ecosine)
  is AT MOST. Bolt files no toll in its cash figure — none is added. Card (POS) that
  paid cash fares comes off from 1 Aug 2026 on every cash surface (CARD-3c); "To hand
  in" missed it until CASH1.

* **A VIEW DEFINED IN AN OLD FILE CAN ONLY CHANGE ITS EXPRESSIONS.** Old schema files
  are never edited and the whole list replays (test/route_smoke runs it three boots
  over), so the old file's `CREATE OR REPLACE VIEW` runs again after the new one — and
  Postgres refuses to drop a view's columns. A redefinition in a new file must keep the
  old output columns EXACTLY and be named, with its reason, in route_smoke's
  `REDEFINED` list (trip_cash, schema_v136). A view that needs a new column needs a new
  view.

* **`vehicle_driver_day` IS NOT A ROLLUP TABLE.** The boot and nightly full rollups
  (`src/rollup.js` refreshRollups) never write it; only `rebuildCustody`
  (`src/run.js`) does, over each collection run's own window (3 days half-hourly,
  30 days at the 21:00 UTC catch-up, history on the Sunday backfill). A migration
  that changes trip money reaches it only through that path: after BQP it still
  held AED 54,928.50 of Bolt quotes for Sep – mid Nov (CAL-R6, 2026-12-17).
  *Partly stale from the deploy of CAL-R6 (2026-12-17; written on branch
  `claude/practical-galileo-p92zg8`, not yet on production):* every FULL roll-up
  (boot, nightly, backfill) then runs `rebuildCustody` over all history as its
  own pass, `runOne('vehicle_driver_day')` (about 31 s on production), so a
  migration that changes trip money reaches it at the next full pass. NARROW
  passes still do not write it — their collection run's own rebuild does, as
  before. The rebuild is upsert-only, with no sweep: a custodian key
  `custody_live` stops producing would stay (0 such rows on production today;
  SIB4, in progress). Tests that lay custody by hand must lay it again after a
  full roll-up (`filters_and_attribution`, `rls_routes`).

* **ACCESS MODE `open` SERVES EVERYTHING TO AN ANONYMOUS VISITOR.** In `open` the
  gate passes a caller with no session through unshaped (`api/access/middleware.js`,
  "a visitor while sign-in is optional"), so the access manifest's classes (DOC,
  CT, CASH …) protect nothing until the mode is `enforced`. With the operator's
  2026-09-23 decision to show HR's numbers on the driver page, production served a
  driver's Emirates ID and licence number, phone and email to anyone with the URL
  (measured 2026-12-17, CAL-M9). Only the route's own `stripIdentity()` holds back
  the platform-filed documents.

* **EVERY TABLE THAT POINTS AT A PERSON MUST FOLLOW A FOLD.** Folds delete
  `driver` rows (`src/persons.js` twice, `api/person_merge_routes.js`). A new
  table with a foreign key to `driver(id)` blocks every fold of a person it
  holds: the merge rolls back, and `refreshPersons` leaves an empty person
  behind (the review of 2026-12-17, driver category and tiers). Move the rows
  in the fold — `followPersonFold` (charging), `followCategoryFold`
  (category, overrides, tier months) — and test a fold with rows present. A
  future merge MIGRATION must do the same by hand.

* **`driver_day.platforms` IS EMPTY ON 41% OF ACCOUNT-DAYS** (53,859 of
  131,418, measured 2026-12-17); where it is filled it always matches the
  account. Guard an account join by platform only when the day names one
  (`src/driver_tiers.js` SAME_PLATFORM) — requiring it drops four days in ten
  of money.

* **A PERSON ROW CARRIES NO FLEET.** `driver.fleet_id` is NULL on every one of
  the 323 person records on production (measured 2026-12-17, FIX-STATUS DCT).
  A person's fleet is what his accounts' most recent `driver_day` says, then
  `driver_platform_state.fleet_id`. A route that filters a person list by
  `driver.fleet_id` hands a one-fleet reader nobody.

* **THE HOTEL CHANNEL'S ACCOUNT STATE IS ALWAYS 'active'.** All 193 hotel rows
  in `driver_platform_state` read `active` (measured 2026-12-17): the channel
  reports no account state, and the row is synthesised. Judge "still live on a
  platform" on Uber, Bolt and Yango only, or every cancelled hotel driver is
  flagged for nothing (FIX-STATUS DCT, `api/driver_category_routes.js`).

* **mockapi.mjs ANSWERS EVERY UNKNOWN /api/ PATH WITH `[]`.** A catch-all
  `app.get(/^\/api\//, …)` sits near the end of the file. A mock route added
  after it is never reached, and the page under test reads `[]` as a real
  answer (2026-12-17: the Driver category page drew "0 people"). Put new mock
  routes above it.

* **THE PHONE HARNESS COUNTS EVERY UNRECORDED API CALL AS A FAILURE.**
  `test/phone_harness.mjs` serves recorded answers, and
  `test/phone_classic.test.mjs` fails "every API call was answered from the
  recording" on any call the recording lacks. A new read on a phone screen
  needs either a recorded answer (which moves the frozen DOM) or a harness
  answer saying what the recorded server would have said; `/api/auth/me` and
  `/api/driver-category` are answered that way.

* **A POWERDRIVE ACCOUNT'S REGISTERED PLATE CAN BE A COLLEAGUE'S CAR** (CAL-K1,
  measured 2026-12-17). A PowerDrive customer carries a `vehicle_number`, and
  `attributeSessions` (`src/sources/yocharge.js`) took it — matched to a fleet
  plate — as the charge's car ahead of custody, without asking whether the
  linked person drove that car. Four accounts name a colleague's plate. In
  November 2026 that put 226 charges, 6,258.4 kWh and AED 7,885.54 on cars
  their driver did not drive within ±12 h (L44305 overstated by 2,239.8 of its
  3,713.7 kWh; L46194 and L73539 read 0 charges over 30 and 24 worked days).
  The fix (on branch `claude/practical-galileo-p92zg8`, not deployed) keeps the
  session's plate only where it is one of the linked driver's own plated
  bookings within ±12 h, or where none contradict it, and rechecks
  `session_plate` over `RECHECK_DAYS` because a late booking can overturn it.
  **Its migration restates ALL history, not one month:** `schema_v140` makes
  every linked `session_plate` row eligible once, and the rule moves **4,779 of
  11,734 linked `session_plate` rows, 96,634.2 kWh, on 13 PowerDrive accounts,
  Dec 2024 – Dec 2026** — every one an 'auto'-tier link (a unique UAE mobile
  plus agreeing names) — of which November is only 328 rows / 6,258.4 kWh. The
  commit and the code comment quantify November alone and say "no other row
  changes", true of that month only. The rows move on the first PowerDrive
  wallet pass after the deploy (every three hours), not at boot. Read a
  provider's "registered vehicle" as a claim about an account, never as
  evidence of who drove; and when a migration makes rows eligible again,
  replay it over all of history before quoting what it moves.

* **UBER'S REST NET FOR THE RUNNING WEEK IS THE TAIL SINCE THE LAST DAILY
  PAYOUT, NOT THE WEEK** (CAL-M1, measured 2026-12-17). The REST payments
  surface answers only for the current payment period, and every Uber driver
  here is paid daily, so its `net_fare` for the open week is what is still
  unpaid since the driver's last daily payout. On 17 Dec the 91 open-week
  periods (none with a `your_earnings` root) summed 30,609.72 against
  102,396.36 of trip fare + Uber fee over 14–17 Dec; person 80's read 17.95 a
  day, and earlier that day 153.00 — exactly his last two trips' fare less
  fee. On the closed week 7–13 Dec statement and trips agree to 0.3%, so the
  defect is the open week only. `driver_statement_day.root_priced`
  (`schema_v137`) says which rows those are: **false = priced only from the
  REST surface** (the running week's tail); true or NULL = from a
  `your_earnings` root, a CSV or another full statement. Any reader of
  `driver_statement_day` that sums a week must leave `root_priced = false` rows
  out or say the week is still running — `driver_day` and the money breakdown
  do (on branch, not deployed); the direct readers are CAL-M1b. Do not delete
  the rows: `statement_fill_sql`'s open-period detection, behind `/api/kpis`
  and `/api/finance/daily`, finds the open week by them.

* **A TABLE A ROLL-UP UPSERTS MUST ALSO SWEEP WHAT THE PASS NO LONGER WRITES**
  (CAL-M5, CAL-K2, 2026-12-17). INSERT … ON CONFLICT DO UPDATE never removes a
  key: when the owner of a person-day moves to another account, or the
  register re-keys a person, the old row keeps its money beside the new one.
  Measured: `driver_day` held 2,391 rows no pass wrote, AED 10,863.69 counted
  twice in 2026; `rollup_person_month` held 450 keys against 277 on trips, so
  #retention named 34 leavers in November where 13 left. The shape that works
  (`refreshOnlineHours`, `history_rollup`, and now `refreshDriverDays`,
  `refreshPersonMonth`, `refreshGrain` through `sweep()` in `src/rollup.js`):
  read `t0 = now()` before the upsert; after it succeeds, `DELETE … WHERE
  computed_at < t0`, bounded to the pass's window on a narrow pass; a failed
  upsert throws before the delete. Two conditions: the upsert must touch every
  row it produces (no "unchanged, skip" guard, or a live row looks stale), and
  the pass must be the table's ONLY writer — a row another writer laid is
  swept as stale. `vehicle_driver_day` is written by `rebuildCustody` from two
  places (each collection run, over its window; every full roll-up, over all
  history, since CAL-R6) and laid by hand in two test fixtures, so whether and
  where it may sweep is SIB4's question, not a copy of this.

* **HOTEL END TIMES HOURS PAST ANY POSSIBLE DRIVE ARE CLEARED AT THE SOURCE —
  BUT A READER THAT ASKS WHAT A BOOKING AUTHORIZES RESTORES THE RECORDED
  CLOSE** (CAL-T2 and its review, 2026-12-17). The hotel portal's `endTime` is
  when a booking was CLOSED, not the drop-off: in November 93 drop-offs and 59
  pick-and-drops ran over 3 h (averages 13.2 h and 12.8 h, max 114.1 h) where
  the p50 is 16–24 min, and supply counted 2,348.9 h of hotel on-job time for
  1–29 Nov. `believableEnd` (`src/sources/hotel.js`) keeps the end of a
  non-hourly booking only while it lasted no more than max(3 h, 1 h + route km
  at 40 km/h), else NULL with `raw.endTime` kept; `schema_v138` clears 503
  stored ends. NULL is right for time on a job and wrong for the readers that
  decide whether a booking EXPLAINS a car's movement — `bookingWindow`
  (`src/reconcile.js`), the Uber-bracket exclusion set
  (`api/unauthorized_sql.js`) and the CABMAN seat check (`api/feed_routes.js`):
  on a NULL end each falls back to its short estimate, the direction of an
  accusation (394 seat-sensor journeys on 25 plates were authorized by a
  booking v138 clears; 132 by nothing else). They read
  `authorizingEnd()` (`api/booking_close_sql.js`), which takes the recorded
  close back from `raw.endTime` (ISO-shaped strings only; NULL stays NULL, a
  booking still running). A new reader of hotel `ended_at` has to choose which
  of the two it is. Not covered: `src/identity_link.js` (`clashingPairs`,
  `carVerdict`) reads `trip.ended_at`, so an open booking no longer refutes a
  "two cars at once" pair (proposals only, never merges). Hourly hires are not
  bounded at all; some run far past their booked hours (14.6 h on a 2-hour
  hire) — an operator question.

## The exact bank wire EXISTS — `REPORT_TYPE_PAYMENTS_ORGANIZATION`, probed 2026-09-16

The product has never held the amount Uber actually sent to the bank. `bank_payout`
on #reconcile is `sum(earnings)` over `driver_payout_day` — Uber's weekly
per-DRIVER earnings spread across the days of the period. That is what Uber says
each driver earned. It is not a wire, and the page's own identity says so: it
reconciles to a derived figure "proven to 0.7%", which is a good approximation
and not the bank statement.

**Uber publishes the wire, at organization grain, and we were not asking for it.**
`REPORT_TYPE_PAYMENTS_ORGANIZATION` returns ONE row per org per window with 21
columns. Measured on production via
`/api/probe/uber/report-columns?type=REPORT_TYPE_PAYMENTS_ORGANIZATION`:

```
Organization UUID                              58ca3b81-…
Organisation name                              ECOSINE TRANSPORTS
Start of period balance                        13,427.95
Total earnings                                121,212.81
Total earnings : Net fare                     122,027.57
Total earnings : Promotions                    (empty)
Total earnings:Other earnings:Cancellation…        38.00
Total earnings:Other earnings:Lost item…           59.00
Total earnings:Tip                              1,158.00
Total earnings:Taxes                           -2,069.76
Refunds & Expenses                              7,162.50
Refunds & Expenses:Refunds:Airport fee             49.50
Refunds & Expenses:Refunds:Sharjah surcharge      858.00
Refunds & Expenses:Refunds:Toll                 6,255.00
Payouts                                      -127,604.20
Payouts : Cash collected                      -24,036.66
Payouts : Transferred To Bank Account        -103,567.54   <<< THE WIRE
End of period balance                          14,199.06
```

**Every identity closes to the fils**, checked rather than assumed:

| identity | result |
|---|---|
| start + earnings + refunds + payouts = end | exact |
| cash collected + transferred to bank = payouts | exact |
| net fare + cancellation + lost item + tip + taxes = total earnings | exact |
| airport + sharjah + toll = refunds & expenses | exact |

### THE REPORT HAS NO DATE COLUMN — which is why it is asked one day at a time

Written down 2026-09-17, having been the unstated assumption under every line of
`src/sources/uber_payout.js` since it was written.

**Not one of those 21 columns is a date.** The report takes a window and returns
ONE AGGREGATE ROW for it. `Start of period balance` and `End of period balance`
name the two ends of whatever window was asked for; everything between them is
the total across it. Ask for a month, get one row for the month. Ask for a week,
get one row for the week — which is exactly the shape the table below was
measured in, and it is a week's figure, not seven days' figures.

**So the only way to learn WHICH DAY a transfer landed on is to ask for a
one-day window and read whether `Transferred To Bank Account` is empty.** A
one-day window returns exactly one row, and that row is that day. There is no
cheaper route; the column does not exist to group by.

Everything about how this is collected follows from that one sentence:

* **one report generation per fleet per DAY**, never per range. A year of
  history for one fleet is 365 separate report builds.
* the collector therefore fills **oldest-first in a bounded batch per run**
  (`DAYS_PER_RUN` in `src/sources/uber_payout.js`) rather than sweeping a range,
  and **Uber's report limiter sets the real fill rate** — a run that asked for
  eight days for Ecosine came back with four on the night of 2026-09-16.
* **a day nobody has asked about is not a day with no transfer.** No row in
  `platform_account_day` for a date means the question was never put. That is why
  `/api/finance/payouts/reconcile` returns those dates in `unchecked`, with that
  reason in words, instead of drawing them as zeros.

### The settlement lag — the CADENCE is sound, the EQUALITY is not — 2026-09-17

The wire in a week does NOT pay that week's work. It settles the week that ended
the day before: a Monday transfer is for the preceding Mon–Sun.

| week (Mon–Sun) | total earnings | start balance | end balance | transferred to bank |
|---|---|---|---|---|
| 31 Aug – 6 Sep | 121,432.39 | — | **103,567.54** | 77,796.52 |
| 7 Sep – 13 Sep | 125,745.05 | **103,567.54** | 111,279.92 | **103,567.54** |

**That cadence has held on every Monday measured, and nothing here doubts it.**

**What this section ALSO claimed, and what is false, is that the wire EQUALS
that closing balance.** It used to end: *"So: wire(week N) = end balance(week
N−1) = start balance(week N), exactly, on every week tested"* — and
`settlesWeek()` in `src/sources/uber_payout.js` and the Payouts page both put it
in the words *"to the fils, proven over two consecutive weeks"*. Two weeks was
the entire sample, and one of the two supplied both sides of the identity. A
third Ecosine Monday is now measurable and it does not hold:

| Monday | opening balance | wire | wire − opening |
|---|---|---|---|
| 2026-08-17 | 57,791.73 | 57,810.41 | **+18.68** — wire ABOVE opening |
| 2026-09-07 | 103,567.54 | 103,567.54 | **0.00** — exact |
| 2026-09-14 | 111,279.92 | 111,179.66 | **−100.26** — wire BELOW opening |

One of three. The closing balance is a good **estimate** of the next wire — the
two misses are 18.68 on 57,791.73 (0.032%) and 100.26 on 111,279.92 (0.090%), so
inside a tenth of a percent either way — and it is not the wire. Anything that
treats the difference as a check that must come out at zero raises a false alarm
on two Mondays in three. The Payouts page therefore prints it as a difference to
look at and never as a reconciliation that has failed.

### What it is worth against what we show today — CORRECTED 2026-09-17

**This section printed a 7.1% overstatement that does not exist, and the product
printed it too.** What stood here:

> | | AED |
> |---|---|
> | `/api/finance/daily` payout (what #reconcile calls the bank payout) | 110,962.09 |
> | Uber's `Transferred To Bank Account` | **103,567.54** |
> | overstatement | **7,394.55 — 7.1%** |

110,962.09 is Ecosine's week of **Mon 7 – Sun 13 Sep 2026**. 103,567.54 is the
wire paid on **Mon 7 Sep**, which by the cadence above settles **31 Aug – 6
Sep**. The two lines are a week apart. The arithmetic was never in doubt —
7,394.55 / 103,567.54 = 7.14%, which is where the "7.1%" came from — it just
measured the distance between two different weeks rather than the distance
between our books and Uber's.

The wire that settles 7–13 Sep is the one paid on **Mon 14 Sep 2026**. Read from
production on 2026-09-17, both sides on the same week:

| | AED |
|---|---|
| ours — the seven daily `bank_payout` figures `/api/reconcile` prints for 7–13 Sep, each `sum(driver_payout_day.earnings)` for that day: 14,324.61 + 15,770.41 + 17,192.37 + 16,612.39 + 17,532.04 + 15,726.00 + 13,804.27 | 110,962.09 |
| Uber's `Transferred To Bank Account`, wired Mon 2026-09-14 | **111,179.66** |
| difference | **217.57 — 0.20%** |

**0.20%, not 7.1%.** The full statement for that Monday, live from Uber, closes
on itself as every other one does — 111,279.92 + 20,816.90 + 1,290.28 −
115,362.76 = 18,024.34, with the payout splitting −111,179.66 to the bank and
−4,183.10 cash collected — so the 111,179.66 is not in question either.

The two registers still count **different events**: a week of per-driver earnings
is not a transfer, and the wire carries the platform's own adjustments. A
reconciliation that has to close against a bank statement must still be built on
the wire. But the derived figure is not seven percent adrift, and until today the
product told operators it was.

**Where the retracted claim lived — SEVEN copies, not five.** All but one are
corrected in the same commit as this note:

| file | what it was | state |
|---|---|---|
| `api/public/app.js` | the Finance nav ordering comment | corrected |
| `api/public/payouts.js` | header comment and rendered copy | corrected |
| `api/payout_routes.js` | header comment AND the note string it served to the page | corrected |
| `src/sources/uber_payout.js` | the `settlesWeek()` argument | corrected |
| `api/probe.js` | block comment above the Bolt/Yango payout probes | corrected |
| **`mockapi.mjs`** | **served as rendered copy** — `note` and the Uber `cadence` string, printed by every mock render and every screenshot pass | corrected |
| `sql/schema_v71.sql:9` | the table's own header comment | **cannot be corrected** |

Two of those deserve their own sentence.

`mockapi.mjs` was the one nobody looked for. It is not a comment: the page
prints `d.note` and the coverage table prints `c.cadence`, so both retracted
sentences were being rendered into every browser test and every screenshot of
this page, stated as live measurements rather than as retractions. **When a
claim is corrected in the API, grep `mockapi.mjs` for it too** — it is a second
implementation of the same copy and it has no compiler to keep it honest.

`sql/schema_v71.sql` is the exception and must stay wrong. Migrations replay by
sha from the start on every boot and the ledger skips shas it has already seen,
so editing an old schema file silently does nothing on production. Its
correction therefore lives in that file's **registration comment** in
`src/schema_files.js`, which is the only place a reader of the migration list
will meet it. Anyone reading `schema_v71.sql` directly will meet the wrong-week
pairing and nothing in that file can warn them; this paragraph is the warning.

`test/payout_register.test.mjs` uses 103,567.54 only as a CSV-parsing fixture
and asserts nothing about the week, so it is not affected — but its assertion on
the served note DID have to change, because it matched `/7\.1%/` and went on
passing against the sentence that retracts the figure, under a label claiming it
checked the measured difference.

### Traps this added to the list

- **`/api/probe/uber/report-columns` silently ignores `?fleet=`.** Every report
  route in `api/probe.js` calls `uberOrg()`, which is hardcoded to
  `config.uber.orgs[0]`; only one route in the file parses `req.query.fleet`.
  Asking it for `fleet=egari` returns **ECOSINE TRANSPORTS** with Ecosine's
  figures and no warning, so a reader gets a confident answer to a question they
  did not ask — the same failure mode as the report type that fell through to
  TRIP_ACTIVITY. **Egari's bank wire is therefore still unmeasured.** Nothing
  here should be read as an Egari figure.
- **Uber's payout weeks run MONDAY to SUNDAY.** A window of 1–7 Sep straddles
  two of them. The org report will happily aggregate any window you give it and
  return a ledger that closes, so a straddling window produces a figure that is
  internally consistent and is not a week's wire. Align to Mon–Sun, and confirm
  against `open_statement` on `/api/finance/daily`, which names the open period.
- **The org report takes longer than 150s to generate.** One probe returned
  `report did not finish generating within 150s`; the identical request
  succeeded on retry, because Uber had finished building it in the meantime. A
  timeout here is *not yet ready*, never *not available* — and the reportId is
  still discarded into an error string, so the built report cannot be re-fetched
  and the next attempt pays for a fresh generation.
- **The org statement has NO DATE COLUMN, so a multi-day window is one aggregate
  row and a date cannot be recovered from it.** Added 2026-09-17, and it is the
  constraint the entire collection design rests on — see the subsection above.
  Ask it one day at a time or do not ask it about dates at all. The corollary is
  the one that gets forgotten: a day nobody asked about is not a day with no
  transfer, and must never be drawn as a zero.
- **"The Monday wire equals the previous week's closing balance to the fils" was
  never true; it was two weeks, one of which supplied both sides.** Three Ecosine
  Mondays: 2026-08-17 wire **18.68 ABOVE** opening, 2026-09-07 **exact**,
  2026-09-14 wire **100.26 BELOW** opening. The CADENCE (a Monday wire settles
  the preceding Mon–Sun) survives and is what the code should use; the EQUALITY
  does not, and anything asserting it at zero tolerance fails two Mondays in
  three. **Two observations that agree are not a proof, especially when one of
  them is the observation the other was derived from.**

### Traps this added to the list

* **A guard regex over a source file cannot tell a comment from rendered copy.**
  `test/phone.test.mjs` pinned that no screen still says *"Uber publishes no
  per-trip fare"* — and failed, because the fix's own block comment quotes the
  sentence it retired. This repository asks every fix to leave that history
  behind, so the guard now strips comments before testing and asserts the
  history separately. **A staleness guard must test the rendered strings, not
  the file.**
* **A fixture that does not add up renders a false sentence, and shape checks
  cannot see it.** `mockapi.mjs` carried `accounted_payouts` equal to
  `accounted_statements`, so the money screen drew *"AED 237,366 … AED 196,178
  on platform statements, AED 41,188 in fares, AED 196,178 in payouts"* — three
  numbers summing to 433,544 under a total of 237,366, on the fixture every
  rendering pass reads. `test/mockapi.test.mjs` now asserts the identity the
  pages state.
* **`day_routes`' `priced_bookings` is a coverage flag, not a count.** It is set
  to a platform's WHOLE row count when *any* of it carries a fare, which is what
  `income_sql.js` wants and is not a priced count. The platforms query carries
  `bookings` and `priced` separately for anything that does arithmetic.
* **`/api/day`'s `platforms` rows include telematics.** `n` counts every row the
  channel produced — fms contributed 271 journeys and no booking on 2026-09-08 —
  so anything reasoning about bookings must filter, not read `n`.

### The fare of a charged cancellation, and the null that erased it — 2026-09-09

**Uber prices every completed trip.** Measured 2026-09-07: 541 of 541 completed
Uber bookings carry a fare, and `priced` (557) *exceeds* `completed` because 16
cancellations carried a fee. Same on 2026-09-01 (557/557), 2026-08-25 (416/416),
2026-07-15 (290/290). A full scan of the settled week 24–30 August — 3,321 Uber
bookings — found **zero completed-unpriced and zero priced-at-zero**. The
permanent ~10% unpriced residual is cancellations, not unfinished collection.

**But a cancellation that DID charge is stored as though it charged nothing.**
A cancellation fee reaches the payments report as a row whose description says
*"adjust"*. `orderKind` (`src/sources/uber.js:347`) routes those to a branch that
never reads the fare column — and Uber does not populate it on them anyway: the
live probe's own adjustment row carries `Fare "0"` beside a real *Paid to you*
of 5.00. So the trip came back `{fare: null, earnings: 11.06}`, passed the walk's
`fare == null && earnings == null` filter, and was written onto `trip.price` as
**NULL**.

Measured on production 2026-09-08, rows with `price IS NULL` beside an
`uber_payments` blob showing real earnings and a real service fee:

| window | unpriced Uber cancellations | of those, billed | worth |
|---|---:|---:|---|
| 2026-08-10 .. 09-08 | 1,356 | **8** | AED 15.00–18.00 each |
| 2026-05 (whole month) | 1,120 | **27** | AED 15.00–90.00 each |

**It does not heal with age.** May 2026 has been through several full Sunday
backfills and still holds its 27 — nothing could repair it while the walk
re-erased it on every pass.

**The product was not silent about it; it was confidently wrong.**
`/api/trips/list` served *"A cancelled ride that charged nothing has no fare and
never will"* over those rows, and `income_sql.js:85` published them as
`uncharged_bookings`. That is the exact failure the house rule names — absent
with a reason is required, and **never with a reason that is not the true one**.

**The fare is recoverable, exactly.** It is not in the report as a number but it
is there as an identity, and `test/uber_payments_order.test.mjs` had already
pinned it in the other direction (*"the service fee is a quarter of it"*):

```
fare = (earnings − tip) + 1.05 × |service fee|
```

The 1.05 is the 5% UAE VAT on Uber's commission. Measured over
2026-05-01..2026-09-08 against every distinct blob holding both a fare and a
service fee — **2,518 trips, 60 shapes, exact within six fils on 2,518 of
2,518, zero misses.** Worked: `11.06 + 3.9375 = 15.00`; `13.27 + 4.725 = 18.00`.

*Subtracting the tip is the part that is easy to get wrong.* Without it the
tipped shapes miss and nothing else does — fare 15 against earnings 16.06
(11.06 plus a 5.00 tip), 21 trips in one window. The first attempt at this fix
had exactly that bug and production named it.

### Traps this added to the list

* **`csvToPayments` folds a WEEK, but a trip's transactions do not respect one.**
  A trip priced from its own week was un-priced whenever a later week's report
  mentioned it again — the fare column is read on trip-kind rows alone, so an
  adjustment or a tip arriving on its own carries no fare. The write is now
  `price = coalesce($3, price)`; the idiom was already on the same line, one
  column to the left, on `currency`.
* **`priced += rowCount` counted an erasure as a success.** A row the walk wrote
  NULL over was reported as priced, which is why this survived every check
  anyone ran. `priced` and `held` are now separate, and `derived` rides with
  them on the chunk.
* **The damage lands on CANCELLATIONS, where nobody looks.** It never appears as
  a completed-unpriced row, so the "priced > completed on every settled day"
  screen, the per-day convergence table and the 20-day sweep all pass while it
  is happening. The invariant that catches it is
  `price IS NULL AND raw ? 'uber_payments' AND earnings <> 0`, expected zero.
* **`/api/trips/list` computed its summary over the PAGE and `total` over the
  WINDOW**, on the same response and under the same names — 5.75× out at the
  default limit on a 675-booking day. Both now come from one query.
* **A derived figure must say so.** Recovered fares carry `fare_derived: true`
  into the blob, onto the row, and into a sentence on the page. A derivation
  presented as a reported number breaks the same rule this fix exists to serve.

### Unauthorized trips: where they went, and what the distance was worth — 2026-09-09

The most serious claim this product makes arrived with no geography and no
amount. `/api/unauthorized/list` returned `start_lat 25.24687004`,
`start_lng 55.3535881` and both end coordinates on every row, and the page
rendered **none of them** — so an operator reading "L46706, 23:53, 62 km,
unauthorized" could not tell a car repositioning to the airport from a car
taken home to Sharjah.

**The names come from the fleet's own gazetteer, not a geocoder.**
`place_cell` (`sql/schema_v67.sql`) folds every positioned trip endpoint into
~0.5 km cells holding the modal area name. Coverage measured on production
2026-09-09 through `/api/driver/day`: **194 of 197 fixes named**, with 750–1,300
votes on the named cells. `api/place_sql.js` is the shared fragment; it imports
`CELL` from `src/places.js` rather than retyping `0.005`, which
`api/driver_routes.js:2299` does and which is a second place to get it wrong.

**The vote counts travel with the name.** A cell one trip named is not the claim
a cell four hundred trips agree on. Under five votes the table dims the name and
marks it; a cell nothing has ever named renders as its coordinate under a
tooltip saying so, never as a blank and never as the nearest place we hold.

### Revenue forgone is not a cost

The operator asked for "how much that costed the company", as average AED/km
times distance. The product is worth having and **it is not a cost**: it is the
revenue those kilometres would have earned had they been sold. The fuel and wear
behind them is a different, smaller number nothing here measures. Printing it
under the word *cost* would be a reason that is not the true one, so every
surface says **forgone** and names the rate.

The rate is the SAME definition `/api/kpis` publishes as `revenue_per_km`
(`api/server.js:456`) — numerator and denominator over ONE population, bookings
carrying **both** a fare and a distance. That comment records what happens
otherwise: *"live it came out 3.93 where revenue/priced_km is 5.28"*, a ratio
between two different populations. `test/segment_routes.test.mjs` pins it by
seeding a priced booking with no distance and an unpriced one with 100 km: the
correct rate is AED 4.38/km, dropping one filter gives 4.82 and the other 16.88.

**Two windows, both stated out loud.** The list values a segment over the window
the reader picked; the detail page has no window and values it over the
segment's own calendar month. Each names its basis in the sentence it prints, so
a reader comparing them sees which is which instead of finding a contradiction.

### Traps this added to the list

* **A source-regex guard that tests a string NEAR the mechanism proves nothing.**
  Three checks here tested for `label: 'From → to'` and `label: 'Forgone'` and
  passed against a file whose columns had been switched off — the label is still
  written down inside a branch that no longer runs. The thin-name marker
  appears twice in the same file, so deleting one occurrence left its regex
  satisfied. Pin the whole expression that decides whether the thing exists, and
  prove it by turning that expression off.
* **A `?? 0` default in a test helper silently destroys the case being tested.**
  `seg()` defaults `km` with `?? 8` and `trip()` with `?? 10`, so passing `null`
  builds a row with a distance and the null-distance assertion tests nothing.
  Rows that need a null go in with direct SQL.
* **Widths: a two-place cell set to wrap makes every row three lines tall.**
  Names are clipped to 18 characters with the full name in the title, and the
  cell is `nowrap`. The sentence on the detail page carries them in full.

### "Al WarqaAl Warqa 3" is the provider's spelling, not a parser fault

Visible on `#unauthorized` the moment the places landed, so it is worth writing
down before somebody "fixes" `place_area()` over it. Measured on production
2026-09-09 through `/api/trips/list?days=365&q=warqaal`: **6 trips in a year**,
and the concatenation is in the address the provider sent —

```
Al WarqaAl Warqa 2, Dubai
Unnamed Road - Al WarqaAl Warqa 1 - Al Warqa'a First - الورقاء الأولى - دبي - …
```

The dash-separated form of the same community arrives correctly on 728 trips in
the same window (`5CR5+GW5 - Al Warqa - Al Warqa 3 - Dubai - …` → `Al Warqa 3`),
so the parser is reading its input faithfully. A rule that collapsed a repeated
prefix would mangle legitimate names — Dubai has communities that genuinely
repeat a word — for six rows in a year. **Left as the provider wrote it.**

### One fleet's failure, printed against the other — 2026-09-09

`/api/platforms` reported, on production, `days=1`:

```
bolt/ecosine  partial  "FI roster ecosine: BOLT_CLIENT_ID is not entitled
                        to company_id 142868 — NOT_AUTHORIZED …"
bolt/egari    partial  "FI roster ecosine: BOLT_CLIENT_ID is not entitled
                        to company_id 142868 — NOT_AUTHORIZED …"
```

**Egari's row states an Ecosine failure**, and Egari's own FI roster reads
company 142897 without complaint — the message says so in its own second
sentence. `channelHealthSql()` was `DISTINCT ON (source)` and `channelHealth()`
keyed its map by source, so of the two runs a channel makes each pass the later
one won and was printed against every fleet row on that channel.

`/api/status` was fixed for exactly this and records why in its own header —
*"Ecosine and Egari are separate businesses with separate credentials on the
same providers … Keyed on (source, mode) alone, one fleet's row won and the
other vanished"* — becoming `DISTINCT ON (source, mode, fleet_id)`.
`api/channels_sql.js` was left behind, and **both** routes reading it kept the
bug: `/api/platforms` and `/api/revenue`.

**And the lookup was only half of it.** With the lookup fixed the Egari row
*still* carried the Ecosine text, because `src/sources/bolt.js` wrote **one run
row with `fleet_id` null** for both businesses — every surface's failures joined
into one string — while Uber and FMS write one per fleet. So there was no
per-fleet Bolt verdict to show. Bolt now writes one row per company: every
failure it records already knew its fleet (the portal loop has `c` in scope at
each push, the FI refusal is built per company), so the split is a grouping and
not a guess. A failure with **no** fleet — the two catches that fire before any
company is reached — rides with every fleet, because neither was collected.

Confirmed on production after both fixes: `bolt/ecosine` carries the FI refusal,
`bolt/egari` does not.

**What it cost.** An operator pasted a fresh Bolt portal token, watched the page
still show Bolt red on both fleets, and concluded the paste had been rejected.
It had been accepted — `BOLT_REFRESH_TOKEN_ECOSINE` was written at 06:04 UTC and
picked up by the collector at 07:05 — and a completely different credential on
the other fleet was down. **A misattributed error costs more than a missing
one: it sends somebody to re-do work that already succeeded.**

**Two Bolt credentials, and only one of them is a paste.** Worth stating plainly
because the page conflated them:

| credential | surface | fixable by |
|---|---|---|
| `BOLT_REFRESH_TOKEN_*` (portal, fleet-owner login) | trips, orders, fares | pasting a fresh capture |
| `BOLT_CLIENT_ID` / `_SECRET` (Fleet Integration app) | driver roster, vehicles | adding the company to the app **in the Bolt portal** |

The portal login is entitled to both companies — which is why the curl carrying
`company_id: 142868` works — while the FI app has its own allow-list, and only
142897 was ever added to it. `fiRefusal()` already says all of this correctly
and already records `state: 'unentitled'` rather than `'invalid'`; nothing was
wrong with the message, only with which fleet it was shown against.

### Traps this added to the list

* **A fleet with no run of its own must report ABSENT, never the other fleet's.**
  The obvious fallback — try the fleet, then fall back to the channel — is the
  same defect wearing a hat. `healthFor()` falls back only to a run the source
  genuinely recorded with `fleet_id` null, and returns absent otherwise.
* **A caller with no fleet dimension needs the WORST fleet, not the latest.**
  `/api/revenue` folds the fleets into one row per channel; taking the most
  recent run made "is this channel healthy" a coin toss between two fleets. A
  channel collecting for one business and refused for the other is not `ok`.
* **When a route is fixed for a bug, grep for the shape rather than the route.**
  `DISTINCT ON (source` was the searchable signature here, and it sat in a
  second file for as long as it took somebody to be misled by it.

### Online by the hour, kept — 2026-10-14

The operator: "show driver online by hour on uber and store it to fetch
previous data". What existed and what was added, so the next person does not
re-measure it:

| what | where | per hour? | history |
|---|---|---|---|
| Uber timeline (ONLINE heartbeats, OFFLINE, job stages) | `driver_timeline_event`, every 3 h, last 2 days + weekly 30-day sweep | no — events | from 2026-07-28; Uber answers for ~31 days only |
| a driver's online minutes a DAY | `driver_day.online_min` (src/rollup.js) | no | kept |
| weekday × hour AVERAGE | `/api/supply/balance`, computed per request | yes, but not by date | not stored |
| live status (online / ontrip / offline) | `driver_status_event`, every 120 s | no — events | from 2026-09-14 |
| weekly online hours | `driver_performance.hours_online` (REPORT_TYPE_DRIVER_ACTIVITY) | no — a week | kept |
| **NEW: per account per Dubai hour** | **`driver_online_hour` (sql/schema_v106.sql)** | **yes** | **kept, never pruned** |

`driver_online_hour` is cut from the SAME spans `driver_day.online_min` sums
(api/online_span_sql.js → api/online_hours_sql.js), so a driver's 24 hours add
up to their day (test/online_hours.test.mjs holds it to one minute). Rebuilt by
`refreshOnlineHours` on every rollup pass for the last 14 days (events read
from three days earlier, so a span that opened before the bound is closed by
its own events) and in full nightly; upsert-then-sweep, because the pool gives
each statement its own connection and a `BEGIN` there would not hold.

/api/online/hours answers a day: the stored hours up to the timeline's last
run, and — today only — the hours after it from `driver_status_event` at
request time, never stored, capped at the live feed's own last poll
(`driver_status_now.observed_at`) so a stopped feed is not read as everyone
still online. The two never cover the same minute: the live read starts where
the timeline's last run ended. "Drivers" are Uber ACCOUNTS (the timeline has no
person key). Pages: #online-hours (desktop, the day in the address, a 14/30-day
day × hour grid below) and an "Online by hour" card under the phone's Online
time list. Today's answer is never cached (api/cache.js `neverToday`).

### Going online: what Uber tells us, and the four ways it does not — 2026-09-09

The Online time page (`#online-time`, under People) answers "who came online at
what time, against the hour you expect them to start". It produces a call list,
so every absence on it had to be told apart from every other absence: a driver
who is on that list gets phoned.

**What we hold.** `driver_timeline_event` (schema_v37) carries Uber's ONLINE /
OFFLINE transitions per driver account. Coverage is 100% on complete days since
2026-07-28 and 0% before — the collector did not exist before that date, and
Uber's timeline endpoint does not backfill.

**How it is collected.** `src/run.js:407` anchors each tick on the instant it
wakes: `to = new Date(), from = daysAgo(2)`. `src/sources/uber_timeline.js:203`
uses that same pair BOTH to choose which drivers to ask about and to bound what
it fetches, and it chooses them from `trip`, not from the roster. Cron is
`UBER_TIMELINE_CRON`, `17 */3 * * *`. There is a whole-roster mode
(`node src/index.js timeline-roster`, 30 days) which has **no cron at all** and
last ran 2026-08-27.

*Out of date — corrected 2026-10-14.* The collector now asks about the whole
roster on every three-hourly tick (`src/index.js:186-217`) and sweeps 30 days
weekly on `UBER_ROSTER_CRON` (`40 23 * * 6`); Uber refuses any single request
longer than 31 days (`src/sources/uber_timeline.js:17,54-57`). The two
paragraphs above describe 2026-09-09.

**The four absences, and which of them heal.**

| state | what it means | heals? |
|---|---|---|
| `already_online` | the span opened before midnight — this day has no start of its own | n/a, it is the true answer |
| `awaiting_feed` | trips landed, the three-hourly timeline has not caught up | yes, next tick |
| `not_asked` | no trip inside the collector's 48 h selection window, so Uber was never asked | **no** — only a manual roster sweep closes it |
| `cannot_earn` | the Uber standing does not permit taking work at all | n/a, it is the true answer |
| `absent` | Uber WAS asked and returned nothing for the day | n/a, it is the true answer |

**Thirty of the 157 cannot earn, and none of them is a suspension.** Measured
2026-09-09: 157 people hold an Uber account, 127 of them a standing that
permits work. The other 30 are all at some stage of ONBOARDING —
`ONBOARDING_STATUS_WAITLISTED_AUTO_REACTIVATION` ×21, `..._REJECTED` ×6,
`..._ACCEPTED` ×2, `..._APPLIED` ×1 — which is why the page gives them four
different sentences rather than one: an application Uber has turned down is not
a person who simply has not started, and an operator would chase them
differently. The raw enum is never shown; `standingWords()` maps
`src/roster.js`'s normalised state, and falls back to the provider's word
tidied rather than to a key. They are on the page — dropping them silently would
hide a car that may still be attached to somebody who cannot drive it — but
they carry their own reason, are never counted late, and are out of the "Drove"
denominator. Before that they fell into `not_asked` and sat in the call list,
which is the operator's own stated failure mode.

Measured for 2026-09-08: 109 accounts held an active Uber standing, 84 drove,
and all 25 who did not also took no trip on the 6th or 7th — so the collector
never asked Uber about a single one of them. "Never came online" is unprovable
for those people by construction.

**The ask-window is an INSTANT window, not a calendar one.** This is the trap:
the collector's window is a rolling 48 hours anchored on the tick, and writing
it as three Dubai calendar days (`BETWEEN day - 2 AND day`) is up to 24 hours
too generous — which makes the page print `absent` ("Uber was asked and
returned no online event") for a day no tick ever fetched. The endpoint now
uses `requested_at >= least(dayEnd, now()) - interval '48 hours'`: a tick at
that instant covers the whole day, so a trip inside it is *sufficient* proof of
selection. It is not necessary, which makes the residual error fall towards
`not_asked` — the state that claims nothing — rather than towards `absent`.

**Uber drops deactivated drivers from the supplier roster.** 395 people are
built from trips against 338 on the roster (`api/roster_routes.js:80`). Their
online events are still collected, because the collector picks who to ask from
`trip`. Any page that takes Uber ids from `driver_platform_state` alone loses
them — and, if it then falls through to "no online event has arrived yet",
excuses a real no-show permanently and silently.

**The first trip is not a start time.** A trip is necessarily after going
online, by a median of 68 to 73 minutes measured over two days on production.
It is carried on the row as evidence and never as a verdict; a lateness mark
built on it would be systematically too kind.

**What Uber does NOT give us here:** a reason for going offline, an ONLINE
event for a driver it was not asked about, anything at all before 2026-07-28,
and any notion of a scheduled or rostered start — the expected start time is
the reader's own, held in `localStorage` under `online-time:start` and shared
by both shells.

**ONLINE IS A HEARTBEAT, NOT A TRANSITION — and it stops during a job.**
Measured on production 2026-09-10. `kind='status'` holds only ONLINE and
OFFLINE; job progress is a separate `kind='job'` stream keyed by `job_ext_id`
(DJ_ASSIGNED / DJ_PICKUP_ARRIVED / DJ_PICKUP / DJ_COMPLETED / DJ_CANCELED /
DJ_UNASSIGNED). Uber REPEATS ONLINE — 132 rows for one driver in one day,
90,389 fleet-wide over thirty days — so an ONLINE is almost never followed by
an OFFLINE, it is followed by the next ONLINE. And it **stops for the length of
a booking**: the status stream goes quiet while the driver is dispatched and
resumes afterwards.

Two consequences, and the product had both wrong in four places:

- The last ONLINE of a driver's stream has no successor, so a span built as
  `ONLINE → lead(at)` with `WHERE next_at IS NOT NULL` **deletes it** — and
  because the heartbeat stops when work starts, the deleted event is the one
  immediately before the work. `GET /api/probe/uber/timeline` counts it live in
  `dangling_online`: **60 of 89 drivers, 56 of them dated today, 7,518 minutes
  (125 driver-hours) dropped from that single day.** Driver
  `369dd9c1-ae0a-4526-8d46-d91a8c217121` went online 09:59:15, was dispatched
  six seconds later, and `/api/driver/day` drew him online 08:35→09:59 and
  printed "99% of online time" — 83 minutes of job time taken from the whole
  day, divided into an 84-minute window that stopped before two of his three
  trips.
- A `kind='job'` interval is **direct evidence of being online**: Uber does not
  dispatch an offline driver, and those intervals cover exactly the stretches
  the heartbeat omits.

`api/online_span_sql.js` is now the single definition — dangling ONLINE kept,
closed at the bound described below, marked `open_ended` and carrying
`closed_by`; job intervals unioned in; the two de-overlapped so nothing is
counted twice; OFFLINE still closes. `api/online_routes.js` had it right all
along and says why: *"A dangling ONLINE … still starts a span. Its start is a
fact even when its end is not."*

**A dangling ONLINE is closed at the earliest of three bounds**, and the span
says which one did it:

| bound | `closed_by` | why it exists |
|---|---|---|
| `now()` | `now` | it cannot have run into the future |
| end of its own Dubai day | `day` | the day is the grain every reader draws at |
| last successful `uber_timeline` `collection_run.finished_at`, **per fleet** | `collection` | **we cannot claim somebody was online after the last moment we actually asked Uber** |

The third is the one that makes the other two honest, and it is the one that
matters most: **56 of the 60 dangling drivers were dangling on TODAY**. The
timeline runs on `UBER_TIMELINE_CRON`, every three hours as shipped, so at any
moment the most recent hours of today have not been fetched. Closing at `now()`
credits a driver with all of them — it converts *"we have not asked yet"* into
*"they were working"*, which is the exact substitution this dashboard exists to
refuse. At a three-hourly cadence that is up to three hours per driver and, at
the mean gap across those 56, on the order of **84 driver-hours a day** (derived
from the cron and the dangling count, not measured — the probe reports the
dropped tail, not the invented one). The figure now grows as collection catches
up, which is the self-healing direction `awaiting_feed` already runs in.

*Per fleet, with no cross-fleet fallback.* `src/sources/uber_timeline.js` stamps
both the events (:143) and the run row (:290) with the same `o.fleet`, so the
two cannot drift. A fleet whose timeline has never completed a run has no
evidence of when it was last asked, so it gets no ceiling and falls back to the
first two bounds — borrowing another fleet's collection clock would be a claim
about a collection that never happened. `status <> 'error'`, not `= 'ok'`: a
`partial` run did reach the provider and did collect something, while an `error`
row must never push the ceiling forward on the strength of a run that collected
nothing.

*A run that finished BEFORE the event does not bind either.* That combination
means we hold an event we could not have fetched — a contradiction in the
bookkeeping rather than evidence about the driver — and resolving it by
truncating the span would throw away the one thing we do know.

**The residual, stated rather than hidden.** The ceiling does **not** close the
other case: a dangling ONLINE on a day the collector has since covered many
times over sits below the ceiling, so the ceiling cannot bind and the span still
runs to that day's midnight. That is the **4 of 60** on a day that is not today,
and the honest reading is that we asked repeatedly and Uber never sent anything
later — which is evidence, but not proof that the driver stayed online. So it
remains a claim: `closed_by` says `day`, `open_ended` stays true, and every
surface that must not overstate can refuse it on that flag alone.
`/api/driver/day` carries `collection` — the last run, the minute of the day it
reached, and whether the day is complete — so the page says *"this day is still
being collected"* rather than letting a band that stops read as a driver who
stopped. **That sentence is scoped to the person's own fleets, exactly as the
ceiling is**: a global `max(finished_at)` would print "collected to 22:17"
beside a band that stops at 10:17 because that is when THAT fleet was last
asked, which is the page contradicting itself in two adjacent lines.
`test/dangling_online.test.mjs` pins all of it — every bound, the per-fleet
independence in both directions, and this residual.

### Traps this added to the list

- **A collector's window is in the collector's units.** Restating a rolling
  48-hour instant window as Dubai calendar days changed which of two opposite
  sentences a driver got. When a page's honesty rests on "was this fetched",
  read the fetch code, not the schedule.
- **`person_key IS NOT NULL` is not the predicate.** The column is generated
  from the name, so a blank name folds to `''`, not NULL. Every index in
  `schema_v53` is partial on `person_key IS NOT NULL AND person_key <> ''` and
  the schema says why — "an empty key must never become the bucket every
  anonymous row falls into". Use `coalesce(nullif(person_key, ''),
  driver_ext_id)`, exported as `personKeyStored` in `api/custody_sql.js`.
- **The roster is not the population.** `driver_platform_state` is who Uber
  *currently* lists. `trip` is who drove. For anything about attendance the
  answer is the union, and taking ids from the roster alone silently drops the
  people most likely to be worth a phone call.
- **A repeated status event is not a transition, and `WHERE next_at IS NOT
  NULL` throws away the newest fact you hold.** See above. The filter reads as
  hygiene — "drop the incomplete row" — and what it actually drops is the most
  recent thing the provider told you about every currently-working driver.
- **`driver_timeline_event` needs `driver_ext_id` bound.** Its only useful
  index leads on the id (`schema_v37:56`); the other is on the Dubai-DATE
  expression, so a raw `at` range matches neither and scans ~197k rows.

### One handset, four spellings, and the tel: links that could not dial it

`src/identity_link.js:72` already recorded that the channels write the same
number differently — the hotel feed as `971558089547`, Uber as
`+971558089547`, a fleet roster as `00971…` and `0558089547` — and folds the
last nine digits to match them. Nothing normalised them for **dialling**.

Five `tel:` links across both shells handed the stored string to the href.
Without a leading `+` a handset dials it as a local number: the dialler opens,
the call does not connect, and nobody reads a failed call as a data problem.
Both spellings are live in the same column on `#online-time`, three rows apart
— measured 2026-09-09.

`dialable()` in `api/public/ui.js` is now the only thing that builds a `tel:`
href, and `test/phone.test.mjs` fails if any call site dials a raw string. It
assumes a country code **only** where the number cannot be anything else — a
UAE national number (`0` + 9 digits) or a bare 9-digit mobile starting `5`.
Anything else keeps its digits and gets no `+`: a wrong country code dials a
stranger.

### Uber money at DAY grain, and the week that has not closed — 2026-09-10

**The defect.** Uber files this fleet weekly. `src/rollup.js:916` divides each
statement by the days it covers — `p.net / p.days` across
`generate_series(period_start, period_end)` — and writes one row per day into
`driver_statement_day`. For a **closed** week that is right, and `period_days`
travels beside it so a reader knows the day is an allocation.

For a week still running it fails twice over. Measured on production
2026-09-10, with the week 7–13 Sept open:

| week | filed net / day | bookings on its days |
|---|---|---|
| 31 Aug – 6 Sept (closed) | AED 25,768.69 | 665–820 |
| 7 – 13 Sept (open) | AED 4,444.39 | 675, 787, 763 |

An 83% collapse the fleet did not have. The numerator is only what Uber has
settled so far, and the denominator is all seven days — **three of which had
not happened**, so money that *was* earned is spread across days with no work
in them.

**What we already hold, and it is better.** Uber's per-trip fare is on
`trip.price` at Dubai-day grain for 88–92% of bookings (the rest are
cancellations, which correctly carry no fare). That gross **is** the
statement's own `fare` line, and the statement's net is that gross less Uber's
commission — which this fleet can *measure* rather than assume:

```
net / gross, by closed statement week, 29 Jun – 6 Sept 2026
0.7481  0.7496  0.7526  0.7372  0.7500
0.7458  0.7484  0.7497  0.7449  0.7459        mean 0.7468, spread ±1%
```

**Backtested, not asserted.** Predicting each closed week's *filed* net from
its own gross times the ratio of the weeks **before** it:

| week | predicted | Uber filed | error |
|---|---|---|---|
| 27 Jul | 92,163 | 92,550 | −0.42% |
| 3 Aug | 94,375 | 94,160 | +0.23% |
| 10 Aug | 98,051 | 98,207 | −0.16% |
| 17 Aug | 114,061 | 114,410 | −0.30% |
| 24 Aug | 131,930 | 131,414 | +0.39% |
| 31 Aug | 180,724 | 180,381 | +0.19% |

Worst error **0.42%** over six consecutive out-of-sample weeks, against a
smeared open week that is **83% low**.

**What the product does now** (`api/statement_fill_sql.js`): a day inside an
**open** statement period is answered from its own trips at the measured
commission; a day in a **closed** period keeps the statement untouched, because
that is Uber's own filed number and it reconciles against the bank wire. Both
`/api/finance/daily` and `/api/kpis` apply the same correction to the same
platform rows, so the bars and the tile above them cannot disagree. A channel
whose commission cannot be measured — no closed period, or under eight closed
days — keeps its statement and gets a sentence saying so; nothing is defaulted.

It is **not a forecast**: every fare in it is one Uber has already published
against a trip that has already run, and a day with no trips yet contributes
nothing rather than an average.

**TODAY reads low under this rule, and that is the honest answer.** The Uber
fare walk does not run on the half-hourly incremental — the payments report has
a generation cap of its own — so today's trips are not priced until the 21:00
UTC catch-up (`src/sources/uber.js:1896`, and `FARES_LAG` in
`api/public/today.js:103` is the existing sentence for it). Measured
2026-09-10 at 09:07 Dubai: 95 Uber bookings, **2 priced**. So today's derived
figure is small, its bar is drawn hollow, and it says it is still being
collected — which is true. The figure it replaced was a seventh of a partial
week, which was not today's money either; both are incomplete and only one of
them says so.

**Uber surfaces that would serve day-grain money directly, and their state:**

| surface | verdict |
|---|---|
| `POST /v1/vehicle-suppliers/transactions` | Documented POST, ≤15-min window, ≤24 h lookback, per-trip `tripUUID` + earnings. **All three of our probes issued it as a GET** and recorded the resulting 404 as "the provider has nothing". `/api/probe/uber/realtime` now asks with the documented verb across seven parameter shapes. Cannot backfill — a freshness tier, never a history one. |
| `POST /v1/vehicle-suppliers/analytics-data/query` | Documented `vs:TotalEarnings` (vehicle-only), minimum 1-hour range, no lookback wall — the best odds of the four. **Never called by anything.** |
| `getPerformanceReport` (supplier GraphQL) | Returns `totalEarnings` per driver. **Never called**; the `PerformanceReportRequest__Input` shape is recorded nowhere, and introspection is disabled. |
| `earners/payments` (REST, per day) | Serves a one-day ask, but Uber attributes an item to the period it **settles** in — sliced into days the components lose 2–3% of fare and 9–16% of tips. A measurement of settlement, not of earning. |

### Traps this added to the list

- **A weekly figure divided by seven is not a daily figure while the week is
  open.** Check whether the period has *ended* before treating its per-day
  share as a measurement. `period_days` says how long the period is; it does
  not say whether it is finished.
- **A statement period can extend into the future.** `driver_statement_day`
  carries rows for days that have not happened. Any query that takes
  `max(day)` as "the last day we hold data for" will be wrong by up to a week.
- **Detect an open period WITHOUT the display window.** A reader looking at
  1–9 Sept must still be told the 7th–9th sit in a period running to the 13th;
  a query bounded by their window sees a last day of the 9th and concludes the
  period closed.
- **Uber's commission is 25% of the fare branch and measurable per week.**
  `net = fare + service_fee`, and the service fee is exactly −25.00% of fare on
  29 of 29 sampled rows. The fleet-level net/gross lands at 0.7468 because the
  remaining spread is tips and taxes.

### Uber's live per-trip feed WORKS — the request shape, measured 2026-09-10

`POST /v1/vehicle-suppliers/transactions` returns per-trip money at sub-minute
freshness on the scope `src/config.js:125` already requests. It has been
recorded in this codebase three times as a surface that "serves nothing"; that
was our verb, then our parameter shape, then our clock.

**The one request shape that answers:**

```
POST https://api.uber.com/v1/vehicle-suppliers/transactions?org_id=<org>
Authorization: Bearer <oauth token>
Content-Type: application/json

{"filters":[{"field":"timeRange",
             "operator":"FILTER_OPERATOR_IN_RANGE",
             "value":["<epoch-ms as a STRING>","<epoch-ms as a STRING>"]}],
 "pagination_options":{"page_size":50}}
```

Everything about that is load-bearing. Each refusal below named the next
correction, which is the only reason the shape was found at all:

| what was sent | what Uber said |
|---|---|
| `GET` (what all three of our probes send) | `404 page not found` |
| POST, no `filters` | `required field filters not found in data` |
| `paginationOptions` | `required field pagination_options not found in data` |
| `value` as `{startTime,endTime}` | `ReadArrayCB: expect [ or n` — it is an ARRAY |
| `operator: 'IN_RANGE'` | `unknown enum value` — the `FILTER_OPERATOR_` prefix is required |
| `field: 'time_range'` / `'processed_at'` / `'processedAt'` | `Invalid filter passed in request` |
| numeric `value` entries | `expected string value, got ValueType(2)` |
| epoch **seconds**, ISO ±millis, RFC3339 +offset | `invalid start time` |
| a window ending at `now` | `invalid start time` — `startTime` must be **≥5 minutes old** |

So: `timeRange`, the prefixed enum, **epoch milliseconds as strings**, a window
that lags ~6 minutes, and a snake_case envelope. Rate limit 1 req/s — a sixth
attempt fired back-to-back drew `429 TooManyRequests`, which without pacing
reads as "this shape does not work".

**What a row carries** (9 transactions in a 14-minute window):

```
driverInfo      { driverUuid, firstName, lastName }
transactionInfo { transactionUuid, tripUuid, processedAt, description,
                  breakDowns[] }
description     TRIP | PERSONAL_TRANSPORT
```

`breakDowns` is the same category tree the weekly statement carries, per trip,
with amounts in **e5** (divide by 100,000 for AED):

```
paid_to_you
└── your_earnings              AED 34.61
    ├── fare                   AED 46.94
    │   ├── little_fare        AED 45.77
    │   └── wait_time          AED  1.17
    ├── service_fee           −AED 11.74
    └── taxes_earnings        −AED  0.59
```

**It independently confirms the commission this fleet derives money from.**
`service_fee / fare` on that trip is **25.01%**, and `your_earnings / fare` is
**0.7373** — inside the 0.7372–0.7526 band measured across ten closed weekly
statements, reached by a completely different route. The derived open-week
figure and this feed agree.

**Its ceiling, stated honestly.** Range ≤15 minutes, lookback ≤24 hours,
`startTime` ≥5 minutes old, 1 req/s, `page_size` 1–500. It therefore **can
never backfill**: ~96 polls per org per day with a stored cursor would keep
today current, and nothing older than 24 hours is reachable. It is a freshness
tier on top of the weekly payments walk, never a replacement for it.

**What it would fix.** Today is the one day the money chart still reads low,
because the Uber fare walk runs on the nightly catch-up rather than the
half-hourly pass — 2 of 95 bookings priced at 09:07. This feed would price them
within a minute of the trip ending.


## Tesla Fleet API — what it holds, verified 2026-09-10

> **Newer: "Tesla: a business key that sees the fleet", 2026-12-25, at the end of this file.** A partner token of the
> newer application does see the cars; the statement below that it sees none is about the old one. Tesla is collected
> again since then, so "no page reads any of this" is about the September sign-in only.

> **No page reads any of this as of 2026-09-15.** `#tesla` was removed on the
> operator's instruction: the stored access token expired on 2026-09-10 and this
> server cannot mint a new one, because Tesla's auth edge refuses DigitalOcean
> egress (measured — see the block section below). The API routes, the OAuth
> handshake and the partner public key are all still in place and still answer;
> only the view is gone. The 82 Teslas remain in the vehicle register and are
> unaffected. Everything below describes what the integration WOULD serve once a
> token is renewed from a machine Tesla answers, via `bin/tesla-token.mjs`.


Checked against Tesla's own documentation, not recalled. An earlier note in
`FIX-STATUS.md` said there was "no per-trip, drive or odometer history at all";
that was wrong about the odometer and wrong about charging, and it is corrected
there.

**Per car, live** (`GET /api/1/vehicles/{vin}/vehicle_data`, or streamed):

| what | field | note |
|---|---|---|
| State of charge | `BatteryLevel`, `Soc` | the percentage and the *usable* percentage differ; the usable one is what a driver has |
| Energy | `EnergyRemaining` (kWh), `EstBatteryRange` | |
| Charge state | `ChargeState`, `DetailedChargeState` | the granular one needs firmware 2024.38+ |
| Energy in / used | `ACChargingEnergyIn`, `DCChargingEnergyIn`, `LifetimeEnergyUsed` | cost per km per car, measured rather than modelled |
| **Odometer** | `Odometer` | a live reading, not a series — but two reads a day apart bound a day's distance |
| Movement | `Location`, `GpsHeading`, `VehicleSpeed`, `Gear` | a second opinion on CABMAN and FMS, not a replacement |
| Tyres | `TpmsPressureFl/Fr/Rl/Rr`, `TpmsHardWarnings`, `TpmsSoftWarnings` | **nothing in this product reports tyre pressure today** |
| Software | version and update status | |
| Closures | locked, sentry, doors, boot | |

**Historical, and the one place Tesla gives us the past:**

- `GET /api/1/dx/charging/history` — paginated past sessions.
- `GET /api/1/dx/charging/sessions` — pricing and energy; **business fleet
  owners only**, which this fleet is.
- `GET /api/1/dx/charging/invoice/{id}` — the invoice PDF.

**Genuinely absent:** a per-DRIVE history. Tesla will not say where a car went
last Tuesday.

### The two access routes are opposites, not alternatives

- **Polling `vehicle_data`.** Tesla's own docs: regularly polling it "is not
  recommended and will be expensive". Rate limit 60/min per device. Worse for a
  working fleet, **a parked car is asleep**, and waking it needs the
  `vehicle_cmds` scope this application deliberately does not request — so a
  sleeping car cannot be read at all. (The old application, 2026-09. The newer
  one can: "Tesla: commands".) Wakes are capped at 3/min regardless.
  On firmware 2023.38+ reading location **shows a sharing icon on the car's own
  screen**, which is a thing drivers will ask about.
- **Fleet Telemetry**, which Tesla recommends. The car pushes fields to our
  server over mTLS, up to every 500ms, no polling and no waking. The cost is a
  **virtual key paired per vehicle**, and Model 3 and Model Y both require the
  Vehicle Command Protocol — so that is 82 manual pairings; automatic pairing
  does not cover them.

### The traps

- **The default spend limit is $0** and can only be raised after a payment
  method is added — and the **UAE is not on Tesla's payment-supported country
  list**. That check gates everything else.
- **Every response below a 500 is billable, including refusals.** Only Tesla's
  own server errors are free.
- **Exceeding the limit deletes the Fleet Telemetry configuration**, and
  Tesla's documentation says it "will not be restored". An overrun therefore
  costs the 82 pairings, not just the month.
- **A partner token is not an account grant.** `client_credentials` authenticates
  the APPLICATION; it answers `GET /api/1/vehicles` with HTTP 200 and count 0.
  Only an `authorization_code` grant from the account that owns the cars reads a
  fleet. Measured, and the single most misread result here.
- **Tesla's auth edge refuses some callers before OAuth sees them**, answering
  HTTP 403 with an HTML "Access Denied" page rather than a JSON error. An HTML
  body on an auth endpoint means the CALLER was refused, not the credential —
  do not go and rotate a secret over it.

### The block, measured rather than inferred — `/api/probe/tesla/egress`, 2026-09-10

Production's egress address is **164.92.186.179** (agreed by two independent
services). From it:

| host | answer | reading |
|---|---|---|
| `fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3/token` | **403, HTML block page**, Akamai ref `#18.ccd5ce17.1789035013.1637d0b9` | refused at the edge |
| `fleet-api.prd.eu.vn.cloud.tesla.com/api/1/vehicles` | **401**, no block page | reached Tesla normally |

**The auth host is blocked and the data host is not.** That is the specific
shape that decides the design, and all three readings were live before it was
taken:

- Tokens **cannot be minted or refreshed** from this server — `authorization_code`
  and `refresh_token` both post to the blocked host.
- Tokens **can be used** from this server, because the data host answers.
- So a one-time exchange elsewhere does **not** solve it: an access token lasts
  about eight hours and the refresh that renews it is also blocked. Anything
  built on this needs the refresh to happen somewhere Tesla accepts, with the
  token written back into `app_setting`.

### It is the ADDRESS, not the request — and the address does not hold still

Two follow-up measurements, both of which changed the answer.

**The request shape is not the rule.** The comparison that first suggested "the
egress address" changed two variables at once: the request that reached OAuth
came from a different network AND a different client. Akamai scores both. So
the same invalid grant was sent four ways from production itself — ours, no
user-agent at all, curl-like, and a full browser header set with `sec-ch-ua`,
`origin` and `referer`. **All four came back 403 with the block page.** No
header set clears it, and the fingerprint theory is dead.

**The egress address is per-container and changes on every deploy.** Measured
`164.92.186.179`, then `165.232.77.209` after a redeploy, then that same second
address five times in a row. Both are DigitalOcean ranges. So the address is
stable within a container's life and not across deploys — which means
**asking Tesla to allow one IP is useless**: the next deploy moves off it. The
whole provider range is the thing being refused, which is ordinary Akamai
policy for datacentre ranges.

That retires the advice this file carried an hour earlier ("ask Tesla to allow
164.92.186.179"). What is left:

**And it is not the hostname either.** Tesla documents two auth hosts —
`auth.tesla.com/oauth2/v3` for the authorize step and
`fleet-auth.prd.vn.cloud.tesla.com/oauth2/v3` for the token exchange — and both
answer a token POST identically off-network. From production **both are 403
with the block page**. Three variables have now been eliminated by measurement:
the request shape (four header sets), the hostname (both documented hosts), and
any single address (three different egress IPs across three deploys —
164.92.186.179, 165.232.77.209, 165.22.66.25, all DigitalOcean).

**The conclusion, and it is the range.** Tesla's edge refuses DigitalOcean's
address space on the auth hosts. That is ordinary Akamai policy for datacentre
ranges and it is not something a header, a hostname or an allowlist request for
one IP will move.

| way out | what it needs | catch |
|---|---|---|
| A **stable dedicated egress** for the app, then ask Tesla to allow that one address | a DO feature on a paid tier, plus Tesla acting | still needs Tesla to move, but now there is a durable address to ask about |
| **Route only the auth calls** through a host Tesla accepts | somewhere to run it that is not in a blocked range | most cloud ranges are blocked for the same reason |
| **A token-keeper off this server** — refresh where Tesla answers, write the token into `app_setting` | the same non-blocked host, plus a schedule under 8h | the data host answers from here, so only the auth half has to move |

The third is the smallest, because the measurement above says the DATA host is
reachable from production: only token minting and refreshing have to happen
elsewhere.

**The lesson worth keeping:** an HTML body where JSON belongs is a fact about
the CALLER, and it took a page saying so, then a probe measuring it, to stop
this reading as a credential problem. Both now exist; neither did when the
integration was written.


**Traps the safety review found (2026-12-29).** (1) A limit checked with `(SELECT sum(...)) + price <= limit` inside the
UPDATE of another row does not hold: each statement sums its own snapshot. Add the price and check the limit in one UPDATE
of ONE row. (2) `?fleet=` must never fall back to "every fleet" when it looks wrong: fleet ids made in Settings have
hyphens. (3) A timer that writes belongs to the server's boot, not to a GET: a one-fleet reader's GET runs in a read-only
scope (`src/fleet_scope.js`). (4) Tesla's `is_user_present` is about a user, not about a child or an animal.

## Tesla: the fleet is not reachable because the APPLICATION is personal

Measured 2026-09-10, and this is the root cause under every other Tesla
symptom in this file.

**The partner token — the application's own identity, minted from
`client_credentials` with no human involved — carries `account_type: "person"`.**

```
sub           9cafefcf-37b1-4c49-8735-3112f8cf1db8
gty           client-credentials
account_type  person          ← this
```

A partner token is documented as being for "managing a partner's account or
**devices they own**". Ours owns no devices, because the developer application
was created under a personal Tesla account (`Ecosine transporta LLC`,
mamoon@egari.ae) rather than under the Tesla **Business** account
(`Ecosine Transports LLC`) that holds the 82 cars.

| what was tested | result |
|---|---|
| Third-party token (a human signs in) | 200, **0 vehicles**, `account_type: person` |
| Partner token (the app itself) | 200, **0 vehicles**, `account_type: person` |
| Partner registration | valid — Tesla returns our public key |
| Region | correct — the NA host redirects to EU |

Both token types reach Tesla and both see an empty fleet. That rules out
tokens, scopes, region, and the edge block as the reason the cars are missing:
those were all real problems and none of them was this one.

**Why per-car virtual-key pairing is not the answer here.** It is a real
mechanism and it would attach cars one at a time to an application — 82 taps on
82 phones, and Model 3 and Model Y both require the Vehicle Command Protocol so
none of it can be automated. That is a workaround for an app that belongs to
the wrong account, not a fleet integration.

**The fleet-level fix is account ownership**: the developer application has to
belong to the Tesla Business account that owns the vehicles. Tesla's own
best-practices page points at the same place — *"Ensure all email addresses are
registered as an App Developer or Admin on application accounts. To Add/modify
contacts navigate to the Account → User Management section of the Tesla
business portal."*

**Not proven, and stated as such:** that re-registering the application under
the business account flips `account_type` to `business` and exposes the fleet.
It is the only lever that operates at fleet level and it explains every
measurement above, but Tesla's public documentation does not describe the
business-fleet association step at all, and only Tesla can confirm it.
`docs/tesla-support-request.md` is the question to ask them, with every
identifier already filled in.


## Completed trips with a fare and no distance — measured, 2026-09-10

`/api/probe/zero-distance?days=30`, fleet-wide. Two different things wear the
same shape, and the split by platform is what tells them apart:

| platform | trips | drivers | money | cash | under a minute |
|---|---|---|---|---|---|
| hotel | 17 | 4 | AED 4,310 | 0 | 2 |
| yango | 10 | **1** | AED 76 | **10** | **10** |
| uber | 2 | 2 | AED 30 | 0 | 0 |

**The hotel rows are a coverage gap, not an anomaly.** Seventeen trips across
four drivers averaging AED 253, none in cash, only two under a minute. The
hotel channel does not report distance; these are real journeys with a column
missing. Worth naming on the page as absent-with-a-reason, not worth
investigating.

**The Yango rows are one person.** Ten trips, ONE driver, every one in cash,
every one under a minute — 10 to 24 seconds between `created_at` and
`ended_at`, 0.0000 mileage, 6–12 AED, all marked `complete`. If Yango simply
failed to report distance on short cash orders this would appear across its
drivers; it does not, and Yango has 109 bookings in the window. One driver
carrying the entire pattern is what makes it a question rather than a
coverage note.

**It is a note, not a page.** Twenty-nine trips fleet-wide over thirty days
does not earn a view. What it earns is a named finding — see
`docs/FIXLIST-2026-09-05.md` — and the probe, so the same question can be
re-asked cheaply rather than re-derived.

**Stated as a pattern, not a verdict.** Nothing here establishes intent, and a
dashboard should not imply one. What is established: ten completed cash
bookings, one driver, zero distance, all under a minute, over thirty days. That
is a thing for a person to look at, and the naming is so somebody can.

### The trap underneath it

- **A discard rule can hide a whole shape.** `api/analytics_routes.js`'s
  `TRIP_SECONDS` drops any trip whose end precedes its request, calling it "a
  clock artefact" — correctly, in isolation. But Yango's `requested_at` was
  mapped from `booked_at`, that provider's CLOSING stamp, so EVERY Yango trip
  fell inside the discard and nothing derived from durations ever saw one. The
  bug and the guard concealed each other: the mapping error made the data look
  like the exact thing the guard was written to ignore. When a guard silently
  drops a whole source, that is a finding about the source, not hygiene —
  count what a discard removes, per source, or it will keep something from you.

## The live driver status was arriving every two minutes and being discarded — measured 2026-09-14

The operator, from an Uber FleetHub screenshot: *"some drivers are apparently
online and it shows online on uber as well, but not on our site."* The driver on
the screen read **Hours Online 5.16, Trips Taken 0**.

The obvious explanation was the one that was wrong. Our online times come from
`supplier.uber.com/chronicle` (`src/sources/uber_timeline.js`), one request per
driver on `17 */3 * * *` — so the page can be three hours behind a screen that
is live, and a driver with **no trips** is never selected for it at all, because
selection is made from `trip`. Both true, and neither is the cause.

**The cause: we already had it.** `pullLiveOrg` in `src/sources/uber.js` calls
`/v1/vehicle-suppliers/drivers/actions` every `LIVE_STATUS_SECONDS` (120) and
has done since the live map was built. Each driver in that response carries:

```
statusEntries  [{ status: DRIVER_STATUS_ONLINE | OFFLINE | ONTRIP,
                  timestamp: 2026-09-04T17:07:17.859Z }]
driverInfo     { firstName, lastName, email, phone, driverUuid }
onboardingStatus
```

Every one of those fields was discarded. The only row written was a
`telemetry_snapshot` keyed on **plate**, filtered `plate !== 'UNKNOWN'` — so the
driver's own status survived attached to a car rather than to a person, and only
for drivers who had a car attached. Measured on production 2026-09-14 through
`/api/live`: **11 rows carried an Uber status (ONLINE 5, ONTRIP 4, OFFLINE 2)
out of a roster of 152.** A driver with no vehicle attached is precisely the
person an operator is looking for when they ask who is online and not working.

This feed beats the chronicle timeline on every axis that matters: live rather
than three-hourly, every driver rather than every driver with a trip, and it
carries **the instant the status changed** rather than the instant we asked.

**What was added.** `sql/schema_v70.sql` — `driver_status_now` (one row per
platform account, overwritten) and `driver_status_event` (append-only, keyed on
the provider's own timestamp, so re-reading the same entries is idempotent).
`driverStatusFrom()` in `src/sources/uber.js` is the pure function that shapes
both, plus the contact rows. Served by `api/status_routes.js` at
`/api/status/driver` and `/api/status/fleet`, both under a prefix on
`api/cache.js`'s NEVER list — a cached live status is a wrong live status.

**Contacts, as a side effect worth naming.** The same response carries a phone
**and an email** for every Uber account. Before this, contact details came only
from the per-driver portal pull, and `src/identity_link.js`'s phone rule reached
433 of 808 accounts. Email is now a second conclusive key (`emailLinks`), with
the same two guards the phone rule keeps: an address on three records is a
shared mailbox, and an address twice inside one channel is a duplicate account.

### Names that look like one person, and the queue that does not merge them

The operator asked for automatic merging across feeds, *"and if you need human
involvement create a page in people"*. The split between those two halves is the
safety property:

| evidence | what happens |
|---|---|
| shared phone, shared email | **identifier** — merges with nobody asked |
| one name is a strict token subset of the other | **proposal** — folds nothing until a person answers |

A similar name is not an identifier. `MUHAMMAD SHAFIQ` is a strict subset of
`MUHAMMAD SHAFIQ UMAR RAZIQ` and equally of `MUHAMMAD SHAFIQ AHMED`; one of
those is the same man and nothing in the strings says which. CLAUDE.md forbids
the shortcut in as many words — who is one person is *"a hand-reviewed LIST of
verified pairs — never a name rule"*.

So `nameCandidates()` writes **proposals**, and `api/identity_links.js` applies a
link only where `basis IN ('shared_phone','shared_email') OR confirmed_at IS NOT
NULL`. That one predicate is the whole enforcement. `#same-person` (People) is
where a human answers; `POST /api/same-person/decide` records the verdict and
refuses a conclusive basis with 409, because rejecting a phone merge belongs to
the links page that shows the phone evidence.

The rule is a **strict token subset with at least two shared tokens**, not a
similarity score: a trigram score proposes `Muhammad Khalid`/`Muhammad Khalifa`
(two men, refused by hand in `api/identity_map.js`) at a high score and misses
`Shafiq`/`Shafiq Umar Raziq` at a low one. Two tokens minimum because one is
`Muhammad` and this fleet has forty. Cross-channel only. A pair whose two records
carry a **simultaneous trip in two different cars** is disproved and never
reaches the queue — the same observation that holds back five pairs in the
register.

### The report-types probe books a RATE LIMIT as "invalid" — 2026-09-14

**Correction, written the same day, before this note was a day old.** The first
draft of this section claimed the standing "only four report types are valid"
belief came from the rate limit described below. It did not, and saying so
would have overwritten a diagnosis this codebase had already made correctly.

The real history is at `api/probe.js:48` and `src/sources/uber.js:233`: the
probe used to ask about **sixteen INVENTED report names**, only four of which
happened to be real — "true of what it asked, and read by everybody as a fact
about Uber". That was found, fixed, and documented before this session;
`CANDIDATE_REPORTS` now carries Uber's published list, and
`REPORT_TYPE_PAYMENTS_ORDER` has been **collected** ever since
(`src/sources/uber.js:605`, `csvToPayments`, `test/uber_payments_order.test.mjs`).

What is genuinely new below is narrower, and is about the probe as it stands
today rather than about how the old belief arose. Both are worth holding: a
correct diagnosis can be overwritten by a plausible later one, and the note
that replaces it reads just as confidently.

Measured on production 2026-09-14, `/api/probe/uber/report-types?fleet=ecosine`,
window 2026-09-11..14. Sixteen candidate types, asked in list order:

* the first **four** — `TRIP_ACTIVITY`, `DRIVER_ACTIVITY`, `DRIVER_QUALITY`,
  `DRIVER_PERFORMANCE` — came back `accepted`
* the remaining **twelve** came back
  `Code: rate-limited, Message: too many ongoing and in progress reports, please
  wait for reports to complete. Limit: 3`

That is the list order, not a fact about Uber — and the probe booked
`valid: false` for all twelve. So the probe that exists to answer "does this
provider expose something we are not collecting?" reports twelve UNKNOWNS as
twelve NOs, which is the failure mode it was rewritten once already to avoid:
a diagnostic whose wrong answer is plausible is worse than no diagnostic.

**Shown directly.** `/api/probe/uber/report-columns?type=REPORT_TYPE_PAYMENTS_ORDER`
— a type the report-types probe calls invalid, and one this product has been
collecting for weeks — returned **399 rows** over the
same window, with a per-transaction column set including `transaction UUID`,
`Driver UUID`, **`Trip UUID`** (joins straight onto `trip.external_id`),
`Paid to you : Your earnings : Fare`, `… : Trip balance : Payouts : Cash
collected`, `… : Service fee`, `… : Tax on Service Fee`, `… : Fare :
Cancellation` and toll refunds, and `Description` taking four values
(`trip completed order`, `trip fare adjust order`, and the two Business Order
forms). The type is valid, and the "invalid" verdict beside it was the throttle.

Asked again after the fix with `?only=REPORT_TYPE_PAYMENTS_ORDER,REPORT_TYPE_DRIVER_STATUS`
— two types, so no throttle — **both answered `accepted`**, `limit_note: null`.
`REPORT_TYPE_DRIVER_STATUS` is the one of those two this product does **not**
collect; whether it says anything the live `drivers/actions` feed does not is
not yet measured.

`api/probe/uber/report-types` now answers `valid: null, throttled: true` for a
throttled type with a `limit_note` saying how many were never actually tested,
and takes `?only=REPORT_TYPE_…` so one type can be asked about without spending
the budget of three on the eleven ahead of it.

### Traps this added to the list

- **Uber allows THREE reports in flight at once, and refuses the fourth before
  it looks at the type.** Any loop that asks about N report types in order will
  report the tail as broken. A rate-limited answer is *unknown*, never *invalid*
  — booking it as invalid is a reason that is not the true one, which is the one
  thing this product's principle forbids.
- **A correct diagnosis already in the tree can be overwritten by a plausible
  later one.** The first draft of this section attributed the old "only four
  types are valid" belief to this rate limit. The true cause — sixteen invented
  names — was already written down in two files, and the replacement would have
  read just as confidently to the next person. Before writing WHY something was
  believed, grep for whether the tree already says why.
- **`driver_ext_id` is unique WITHIN a provider and nowhere else.** Uber issues a
  UUID, the hotel channel a short numeric id, CABMAN another; two providers can
  name different people with the same string. The simultaneous-trip disproof
  matched on the id alone and so could pull a third person's trips in under one
  side of a pair and manufacture an overlap — suppressing a valid proposal
  silently, and for a reason that is not the true one. Match on
  `(platform, driver_ext_id)`, always. `test/identity_proposals.test.mjs` holds
  it; reverting the platform predicate fails three assertions.
- **A test can assert the right sentence about the wrong row and prove nothing.**
  The assertion that a name proposal folds nothing named an alias that had been
  *rejected* earlier in the same file — so `NOT rejected` excluded it and the
  test passed with the fold gate deleted. It was caught only by reverting the
  fix and watching the suite stay green. When a guard has several exclusion
  paths, assert first that the row under test is excluded by **none** of the
  others.
- **A live figure that fails to load must say so, not render blank.** A status
  strip whose fetch rejects is indistinguishable from a driver who genuinely has
  no live status, and those are different facts — one is about the driver and
  one is about us.

### The row that exists and says nothing — measured on production 2026-09-14

Found within the hour of deploying the section above, by looking at production
rather than at the fixtures, and it is worth writing down because **the fix for
a false figure introduced a new false figure of exactly the same kind.**

`/v1/vehicle-suppliers/drivers/actions` returns a record for every driver Uber
LISTS, whether or not it reports a status for them. Measured 2026-09-14 at
13:47 UTC: **158 rows, of which 66 carried `statusEntries: []`** — a row
present, `status` null.

| | before the fix | after |
|---|---|---|
| rows carrying an Uber driver status | 13 (via the plate-keyed row) | 158 |
| …of those, with a status Uber actually stated | 13 | 92 |
| …with **no plate**, so invisible before | 0 | 66 |
| working right now | not answerable | 63 (26 on a trip, 37 waiting) |

`/api/status/driver` set `absent` only when there was **no row**. So those 66
answered `status: null, absent: null`, and the strip's guard
(`if (!st || st.absent)`) fell through to a word ladder whose last rung is
`Offline` — reporting sixty-six drivers Uber had said nothing about as offline,
confidently, on a page whose entire premise is the opposite.

The two absences are different facts and now carry different sentences: *Uber
does not list this driver* (no row — they work another channel) versus *Uber
lists this driver and has reported no status* (a row, empty). Neither is
"offline".

The fleet totals had the matching defect one level up: `drivers` counted all
158 while `online + ontrip + offline` summed to 92, so a reader closing that
gap would read the 66 as offline. `with_status` and `unknown` are now reported
beside them, with `unknown_note` saying it in words.

### Traps this added to the list

- **An absence flag must key on the FIGURE being null, not on the row being
  missing.** A provider that lists everyone it knows about will hand you rows
  with nothing in them, and "we have a record" is not "we have an answer". The
  guard `if (!st || st.absent)` had two ways to be true and neither of them was
  the one that mattered; it now also checks `!st.status`, because the branch it
  falls through to makes a confident claim and being wrong there is silent.
- **`ORDER BY x = 'y' DESC` sorts NULL FIRST in Postgres.** A boolean
  comparison against a NULL column is NULL, not false, so the fleet list opened
  with the 66 rows that say nothing and buried the people actually working.
  `DESC NULLS LAST` on every such expression.
- **Totals that do not sum to their own denominator get summed by the reader
  anyway**, and the gap gets read as whichever bucket is nearest. Either report
  the remainder as its own named figure or do not report the denominator.
- **Fixtures written from a spec certify the spec, not the provider.** Every
  case in `mockapi.mjs` and `test/status_routes.test.mjs` was a case somebody
  imagined; the 66 empty rows were not, and no amount of green suite would have
  found them. The first production read after a deploy is not a formality.

### "not_completed" contains "completed" — 2026-09-14

Reported by the operator from one driver's day (Hammad Ahmad Ahmad, 14 Sept):
thirteen jobs, **every one badged COMPLETED**. Five were.

The other eight — 00:12 to 01:18, all `status: rider_cancelled`,
`outcome: not_completed`, no distance, no drop-off time — came from
`api/public/driverday.js`:

```js
const done = /completed/i.test(t.outcome || '')   // TRUE for 'not_completed'
```

A substring match on a value whose negative form contains its positive form.
Everywhere else in this product `outcome` is compared with `=` against
`'completed'` / `'not_completed'` — `src/analyst.js`, `api/driver_routes.js`,
`api/cancellation_sql.js` — and only this one line used a regex.

**Why it survived.** Two lines above in the same file the row's COLOUR class is
decided by `/not_completed|cancel/i`, which tests the negative first and is
correct. So the row was styled as a cancellation and badged as a success
simultaneously, and neither half looked broken on its own. The page's own
cancellation counter was right too — it reads the same correct predicate.

**Three separate lies came out of the one regex**, and all three are fixed:

1. the badge said COMPLETED;
2. the **drop-off** printed the pick-up address. Uber echoes the pick-up into
   the drop-off column when a trip never ran, so the page asserted where a
   passenger was taken on a row with no drop-off time and no distance;
3. the badge for a genuine cancellation printed the raw token `not_completed`
   — machine-speak, and the least informative word available, since `status`
   carries `rider_cancelled` and "who cancelled" is the whole question.

`test/driver_day_outcome.test.mjs` holds all three against the real production
row. `jobCompleted()` and `outcomeWord()` are exported so the predicate can be
tested directly — the original was a regex nobody could exercise without
rendering a page, which is most of why it lasted.

### Two "online today" figures on one page, three hours apart — 2026-09-14

Found in the same read, and caused by what shipped that morning. The driver
page carried the new live strip's **"1h 40m online today"** directly beside the
availability feed's **"00:12 to 18:57, online 4h 48m of it"** — same driver,
same day, both unqualified.

Neither is wrong. `driver_status_event` began at 13:41 UTC on 2026-09-14
because that is when the collector started writing it, so the strip's figure is
a **floor measured over a shorter record**, not a day total. `/api/status/driver`
now reports `history_from`, `partial` and `partial_why`, and the strip reads
"2h 53m online **since 16:30**" with the reason beneath it rather than
"online today".

### Traps this added to the list

- **Never test a status with a substring when its negative contains its
  positive.** `not_completed`, `not_found`, `unconfirmed`, `disabled` — a
  regex that matches the happy word matches the unhappy one too. Compare the
  whole value, and prefer the comparison the rest of the codebase already
  uses on that column.
- **A predicate that can only be exercised by rendering a page will not be
  tested, and will be wrong for longer.** Export it.
- **Two correct-looking derivations of the same fact in one file is a smell,
  not redundancy.** The colour class and the badge disagreed for months; had
  either been the single source the other read from, there would have been
  nothing to disagree.
- **A new feed's "today" is not the day's total until the feed has covered a
  whole day.** Any figure derived from a history that starts part-way through
  a period must say what it is measured over, especially when an older,
  longer-running feed is reporting the same quantity on the same screen.

## An empty window is a fact about the work, not a failure of the page

MEASURED on production 2026-09-16, read-only, window pinned
`from=2026-09-01&to=2026-09-16`, for Muhammad Nadeem Ajmal (Uber
`e3cd308b2b5f48e19877b924b48bbb9d`):

| endpoint | what it answers |
|---|---|
| `/api/driver/profile` | `span` {trips 0, days_worked 0, vehicles 0, first_trip null, last_trip null}; `accounts[0]` uber, trips 1203, first_trip 2025-10-17, last_trip 2026-03-29T16:02:28Z; `platforms` ["uber","yango"] |
| `/api/driver/kpis` | trips 0, days_worked 0, bookings 0, priced_trips 0, outcome_n 0, revenue null, km null, avg_fare null, completion_pct null, cash_earnings null, day_money 0 over day_money_days 13 |
| `/api/driver/mix` | `{distance:[], product:[], payment:[], status:[], platform:[]}` — **payment is EMPTY**, not cash-free |
| `/api/driver/earnings` | components `[{payouts 0.00}, {your_earnings 0.00}]`; 2 Uber periods, `earnings "0.00"`, **`counted` null on both**; statement_days 13 |
| `/api/driver/daily` | 13 rows, trips 0 on every one, **`first_hour` null on all 13** |

None of that is wrong: the person did not work in September and their last trip
was in March. Every blank on that page was the read layer behaving correctly.

### Traps this added to the list

- **`Number(null) === 0`, and `0` is finite — so `Number.isFinite(+row.x)` is
  NOT a null guard.** `api/public/driver.js` `startScatter()` filtered its days
  that way, so all thirteen days carrying no first trip passed, and the Overview
  tab drew thirteen dots along the 00:00 line with a quartile band computed from
  thirteen zeros, captioned "the middle half of start times (00:00–00:00). Each
  dot is one working day" — under a DAYS WORKED tile reading 0. A fabricated
  PATTERN, on the landing tab, for a man who did not work. `ui.js:moneyParts`
  already documents this trap by name; this is that trap landed. **Test
  `x != null` BEFORE the coercion, every time.**
- **`+x || 0` and `x ?? 0` destroy an absence the server went to trouble to
  report.** `charts.js hbars()` does `+d[value] || 0` internally and prints the
  literal string `0`, so every caller that hands it a money or rate column
  inherits the collapse: a row the platform NAMED WITHOUT VALUING and a row it
  valued at nought draw identically — no bar, the text "0". The caller must
  split the rows before handing them over; `gapBars()` is the chart that already
  has the right shape (an explicit `gapKey`).
- **A second `??` hides the absence the first one exposed.** The statement total
  read `Number(r.counted ?? r.earnings ?? 0)`. `counted` null is the server
  saying it resolved nothing onto a day in the window; the first fallback
  silently swapped in a DIFFERENT measurement (the un-clamped period figure the
  paragraph below it says must not be added down the page), and the second
  turned that into zero. The caption then asserted the two columns "agree".
- **A true reason can still be the wrong reason.** "no cash booking in this
  window" beside the Cash collected tile is true and NARROW when what actually
  happened is that no booking of any kind was in the window. The sentence has to
  name the wider fact when the wider fact is what happened, or it implies a
  measurement (we looked at their bookings; none were cash) that was never taken.
- **A count of nought is a measurement and must stay a nought.** TRIPS 0, DAYS
  WORKED 0, HARSH EVENTS 0 for a person who did not work are true counts.
  Turning counts into dashes alongside the money would be the same defect facing
  the other way, and harder to see. Only figures that were never MEASURED become
  absences.
- **`period=month` is resolved by `api/window.js`, and no driver endpoint returns
  the resolved dates.** So a client-side sentence cannot say "156 days before
  this window opens" without a second implementation of the calendar. The
  empty-window banner states the gap against TODAY, which the browser genuinely
  knows, and names the window with `windowLabel()`. A true smaller fact beats a
  fabricated larger one.

### What the second pass over that page found, and the traps it added

Two verifiers re-read the first repair against production through
`bin/live-ui.mjs`, window pinned `from=2026-09-01&to=2026-09-16`. Seven of their
findings are traps rather than one-off slips, and they are the ones worth
looking up later.

- **A reason can be new, confident, and still not the true one — and the
  second half of the house rule is the half that gets missed.** The first
  repair gave the `Counted` column and the statement caption the sentence "the
  server resolved no part of these statements onto a day this window covers".
  `api/driver_routes.js` builds `periods` from `driver_payout_day` under
  `WHERE ... day BETWEEN $1::date AND $2::date` and then selects
  `count(*) AS days_used` **and** `round(sum(earnings),2) AS counted` over
  exactly those rows. So `days_used` IS the count of days that resolved INSIDE
  the window, and `counted` is null only when those days exist and every one of
  them carries a NULL `earnings`. MEASURED: the operator's driver returns
  days_used 7 and 6, and the table printed "7" and "6 of 7" in its Days column
  while the sentence beneath it said none of them had resolved. It is not
  confined to an empty window either — 8 of the 136 drivers WITH trips in that
  window carry `counted` null on every period. **Branch on the field the
  payload carries; never assert an outcome the same payload disproves.**
- **`if (v)` on the end of a `??` chain throws away the distinction the chain
  exists to preserve.** The repaired Cash tile read
  `const v = a ?? b ?? c; if (v) return money(v);` — so `v === 0`, a figure the
  platform PUBLISHED at nought, fell through and printed "not reported". Uber
  files 0.00 components for this fleet routinely. **`!= null`, not truthiness,
  at the point where an absence and a nought are being told apart.**
- **A POPULATION is not COVERAGE, and `cashTrips === 0` has three causes.**
  `/api/driver/mix` builds the payment breakdown as
  `coalesce(payment_type,'unknown') label`, so a booking whose method nobody
  recorded still produces a row — it just never matches `CASH_LABEL`. Gating
  the tile on whether the driver WORKED separates "nothing measured" from
  "nothing was cash" and leaves the third case, "nobody recorded how any of it
  was paid", reading as a measured AED 0 over 84 bookings. `unknown` is real
  here: over `from=2025-09-17&to=2026-09-16`, three of six sampled drivers
  carry `unknown:1` or `unknown:2` payment rows. The fleet twin on
  `#finance` had the same fault and worse — it named `k.trips` as the
  denominator while the settlement caption four panels lower says 402 of 2,043
  trips record no payment type at all. **`/api/settlement/mix` returns
  `unlabelled_trips` beside its classes precisely so a page can subtract it.**
- **`cancel_daily.trips` is `count(*) FILTER (WHERE outcome IS NOT NULL)`, not
  a count of work.** `trip_norm.outcome` is NULL for every `platform='fms'`
  row and for every row with a NULL status (`sql/schema_v18.sql`). So an empty
  `cancel_daily` means "no row carries a normalised outcome", and the repaired
  copy read it as "this driver worked no day in this window" — a statement
  about a person's month, printed on the Quality tab while Overview said Days
  worked 19. Latent on today's data (all 136 working drivers have rows) and
  live the moment a channel files a booking with no status.
- **`telematics_journeys` is the field that says whether a custody population
  exists at all.** `/api/driver/quality` sets it to null when `plate_days` is
  0. Harsh-event attribution is a JOIN of `alert` against `vehicle_driver_day`,
  so with no custody row the count is 0 for a reason that has nothing to do
  with driving — and the tile printed that 0 beside a Per 100 km tile correctly
  reading "not measured". A numerator asserting and its denominator refusing,
  on one row.
- **A "did we measure any money" test has to be over every money figure the
  page RENDERS.** `moneyMeasured` on the Earnings tab listed the KPI money, the
  mix, the tips, the components and the periods' `earnings` — and never
  `e.fare`, `e.statement_cash`, `e.statement_gross` or the periods' own
  `cash_earnings`, all four of which the same function prints lower down. The
  payout-period feed and the day-level statement feed are different tables, so
  "no statement covers a day of this window" was too wide a denial for a panel
  drawn from one of them.
- **`charts.js:empty()` prints "Nothing to show / No data for this range yet",
  and that is the shape of a sentence where a reason should be.** Every chart
  and `tableFrom()` falls through to it on an empty input. Where a panel's
  siblings now state their reasons, the generic line reads as a different and
  worse failure sitting beside them — and on `percentileBars` the page printed
  the box AND the true sentence underneath it, so the reader met the false-
  sounding one first. Worse is the case `empty()` never reaches: `barChart`
  drew a 1090x327 axis holding 13 zero-height rects for a driver with no trips,
  because the ROWS existed and it was the VALUES that were nought.

### The noughts on that page that are real, and stay digits

Re-confirmed against production, because over-correcting is the same defect
facing the other way:

- Statement column `AED 0` on both Uber periods, the day-level `AED 0 net`
  line, and the two `0.00` components — Uber published every one of them.
- `day_money` 0 over `day_money_days` 13 behind the Overview **MONEY IN** tile.
  `moneyParts` returns NaN when `day_money` is null and the tile already
  renders that as an absence, so a zero there means rows existed and summed to
  nought. The figure was never the defect; the sentence beside it was, because
  both halves of its `parts` list test their value for TRUTH and a nought
  dropped out of both, leaving the tile on a fallback that describes the tile
  rather than the window.
- The identity card's "IN THIS WINDOW 0 trips over 0 days", Overview TRIPS and
  DAYS WORKED, and the day table's TRIPS and CANCELLED columns. True counts.
- `rating_change.change` 0. Uber published 4.97 on five readings between
  2026-08-31 and 2026-09-14; the delta between two published figures is a
  measurement. What was missing was `over_trips === 0` — no trip fell between
  the readings, which is what makes a nought delta readable.

### Trap: `trip.raw` is written by TWO passes, and the second used to destroy the first

Measured on production 2026-09-22. The Uber trip export writes `raw: r`
(`src/sources/uber.js:202`) — the ride. The payments walk then MERGES the money
into the same column (`uber.js:641-644`, `raw = coalesce(raw,'{}'::jsonb) ||
$4::jsonb`), adding `uber_payments` with per-trip `earnings`, `service_fee`,
`cash_collected`, `tip` and `commission_pct`.

`upsertMany` built `raw=EXCLUDED.raw`, so the next export replaced the merged
blob wholesale and the money was gone. The symptom: person 202's two cash trips
on 2026-09-18 returned `trip_money: null` through `/api/trip` while every
sampled trip to 2026-09-16 returned a full blob. **The gap sat on the most
recent days and MOVED rather than healed** — the next walk restored the figures
and the next export destroyed them again, so anyone checking a week later found
different days empty and concluded it was flaky ingestion.

Fixed by `JSONB_MERGE = { trip: ['raw'] }` in `src/db.js`, applied by BOTH
`upsert()` and `upsertMany()` so all five trip writers get it (uber, bolt,
yango, hotel, fms). `EXCLUDED` still wins on a key it carries, so a restated
ride value corrects as before; only keys the incoming blob never mentions
survive.

**The half a naive fix gets wrong:** the dead-tuple guard must compare the
MERGED expression, not `EXCLUDED`. Comparing against `EXCLUDED` is true on
every re-export of an enriched row — the stored blob legitimately holds a key
the incoming one lacks — so a no-op UPDATE fires on every tick, which is the
exact cost the guard exists to prevent. `test/trip_raw_merge.test.mjs` pins it.

**And a harness trap it exposed:** `test/upsert.test.mjs` re-creates
`upsertMany` from the shipped source by slicing at `export async function
upsertMany`. The new helpers sit ABOVE that marker, so the first run died with
`ReferenceError: nextValue is not defined` before any assertion. Same shape as
`test/mount.mjs` slicing `api/server.js`: **a harness that cuts a file at a
marker owns every symbol above the cut that the cut code uses.** Both test
files now slice a `PRELUDE` from the source as well.

### Trap: nothing is deleting receipts, so "it expired" was never the true reason

Measured 2026-09-22. `grep -rn "DELETE FROM driver_ledger_receipt"` over `src/`,
`api/` and `bin/` returns **nothing**. Retention is declared on the column
(`expires_on`, twelve months) and enforced at READ — `GET
/api/ledger/receipt/:sha` answers 410 past the date — but no sweep ever removes
the bytes. Two consequences, both of which had shipped:

1. **An entry whose `receipt_sha` has no receipt row was described as having
   "passed its twelve-month retention and been removed."** It cannot have been
   removed; nothing removes anything. Such a digest is one whose bytes were
   **never stored**. The distinction matters operationally: "it expired" sends
   somebody looking for a retention policy to argue with, "it was never saved"
   sends them to re-take the photograph.

2. **`receipt_held` was `(r.sha256 IS NOT NULL)`,** so a receipt past its
   retention came back `held: true, absent_reason: null` and
   `api/public/driverledger.js` rendered a live "photograph" link for a file
   the API refuses with 410. `held` now means *there and servable*, which gives
   **four** states, not the three the file's header claimed: served; held until
   a date and now refused; recorded by digest but never stored; never attached.

`test/ledger_register.test.mjs` pinned the false sentence and had no case at
all for a genuinely expired receipt — which is how it shipped. It now carries
both.

### Trap: `/api/ledger/*` reads `?ext_id=`, and `?id=` used to mean the whole fleet

Measured on production 2026-09-22:

```
GET /api/ledger/exposure?id=6616272      -> people: 347   (every driver)
GET /api/ledger/exposure?ext_id=6616272  -> people: 1, person 202
```

`personFor()` reads `person_id` or `ext_id`. **Every other route in this product
spells an account id `?id=`.** Both call sites guarded the resolved-to-NOBODY
case and neither guarded the never-asked case, because from inside the helper
they look identical — no person id, therefore no filter. So a mistyped
parameter answered with every driver's balance under a URL naming one driver.

An unrecognised identifying parameter (`id`, `person`, `driver`, `driver_id`,
`ext`, `external_id`, `account`) is now an absence-with-a-reason naming both the
parameter it could not use and the two it can. A call naming nobody **at all**
is still the fleet-wide register — `#advances` depends on it.

---

## Bolt: the portal does not rotate, and nothing we do spends a token — measured 2026-09-22

The operator supplied two working browser captures and two raw refresh tokens,
and the standing suspicion was that our request differed from the browser's in
a way that mattered. **It does not. Our request was already correct.** What was
wrong was every sentence the product said about *why* a token dies.

### The mint request: what is load-bearing and what is not

Bisected live, one change at a time, same token, same minute. **Nine variants,
all `code: 0 / OK` with an access token:**

| variant | result |
|---|---|
| ours exactly as shipped — `version=FO.3.856`, `language=en-us`, one header | **OK** |
| ours + `version=FO.3.2312` (the browser's) | OK |
| ours + `language=en` (the browser's) | OK |
| ours + all thirteen browser headers | OK |
| the browser request verbatim | OK |
| the browser request with the version rolled back to `FO.3.856` | OK |
| `version=FO.3.2312` with `content-type` as the only header | OK |

So **the version string is not load-bearing** and **the twelve missing browser
headers are not load-bearing** — not `origin`, not `referer`, not `sec-ch-ua*`,
not the user-agent. A second control settles the headers beyond argument: the
two working captures are one Chrome and one Firefox, and they **disagree with
each other** on `sec-ch-ua*`, `priority`, `accept-encoding` and the user-agent.
A header two working requests disagree on cannot be one the server requires.

### What IS load-bearing: the `company` object the browser does not send

This is the trap, because the obvious move on reading the operator's curl is to
make our body match it — and that body is `{"refresh_token": …}` and nothing
else. Same token, same day:

```
mint {refresh_token} only        -> code 0, OK, access_token issued
  then orderHistory/getTable     -> code 503 NOT_AUTHORIZED, no rows
mint {refresh_token, company}    -> code 0, OK, access_token issued
  then orderHistory/getTable     -> code 0, OK, 70 orders
```

**The mint call reports success either way.** The access token is scoped to the
company named *at mint time*; an unscoped one reads nothing. The browser gets
away with the bare body because the console picks its company up in a later
call. We have no later call.

### `company_id` in the `getTable` URL is decorative

One access token minted for company 142897, then `getTable` asked with
`company_id=142897` and with `company_id=142868`: **byte-identical responses,
70 rows both times, Egari's rows both times.** The URL parameter selects
nothing. Anyone who mints one access token and reuses it across both fleets
writes **Egari's trips into Ecosine's fleet with no refusal anywhere to say
so.** `url(c)` and `portalToken(c)` must stay paired on the same company.

### Rotation: fifteen exchanges, no successor, ever

The same Egari refresh token was exchanged **fifteen times in a row**. Every one
answered `code 0 / OK`. **No response carried a `refresh_token` field at any
depth** — `data`'s keys are exactly `access_token`, `expires_timestamp`,
`expires_in_seconds`, `next_update_in_seconds`, `next_update_give_up_timestamp`.
The token was still good after all fifteen. **Nothing is spent by using it.**

### Tokens die early, unchanged, and not because of anything we do

Three tokens died on 2026-09-22 across both fleet owners, every one of them
days from its own `exp`, none of them touched by this deployment between
working and not:

* the Ecosine token captured 09-21T13:13Z — `code 0` on its first exchange,
  `code 210 REFRESH_TOKEN_INVALID` minutes later;
* a **different** Ecosine token that production held at that moment — another
  capture, another exp (2026-09-26T08:40:27Z) — refused identically;
* the Egari token captured 09-22T04:59Z — `code 0` about **twenty times over
  thirty-five minutes**, then refused, with nothing here touching it in between.

So: **using a token does not kill it, and expiry is not what kills it.** That
is the half that decides the errand, and it is settled.

### The `error_hint` uuid is a CONSTANT — it names nothing

This is the finding that cost a draft, because the reading it replaces is so
inviting that both the old repo comment and the first version of the new test
suite asserted it. The old claim was that the uuid is "the portal naming the
token that superseded ours". Measured:

```
dead Ecosine token (owner 173999) -> error_hint 5099637b-cfb0-48da-…
dead Egari   token (owner 174036) -> error_hint 5099637b-cfb0-48da-…   SAME
```

**One uuid cannot be two different owners' successors.** It is a fixed marker
meaning "a token we issued, no longer valid" — stable across repeated calls,
across hours, and across both fleets.

The words-vs-uuid distinction is still real and still worth making. Only the
uuid's *meaning* was invented:

| `error_hint` | means | errand |
|---|---|---|
| `Invalid refresh token`, in words | the portal does not recognise the value at all. Confirmed three ways: a real token with its signature reversed, and forged JWTs for each owner | paste it again, **whole** — this is what a truncated paste looks like |
| a uuid (shape, not value) | the portal **issued** this token and has since **invalidated** it | capture from the session signed in **now**, paste, then **stop** |

Match the uuid on **shape**, never on its value — the constant is Bolt's to
change, and pinning it would turn that day into a silent misreading.

### What kills them: the likeliest cause, and the open question

**Not established, and the product does not pretend it is.** The available
explanation is a portal sign-in: the portal appears to keep one live refresh
token and to invalidate the older one when a new session mints another. Every
capture *is* a sign-in, so an operator re-capturing is performing the suspected
cause. That fits every observation and nothing contradicts it — and it is why
"capture a fresh one from the portal", which is what the panel said, is exactly
the wrong instruction on its own.

> **OPEN — and it matters more than anything else here.** The Egari token died
> in the window in which a new **Ecosine** token was captured — *a different
> fleet owner*. If the invalidation is per **account** rather than per **owner**,
> then capturing one fleet's token kills the other's, **the two fleets can never
> both be live**, and that alone explains an operator re-pasting several times a
> day and never getting both.
>
> **One action settles it:** capture Egari's token, then immediately try
> Ecosine's stored one. If Ecosine's is dead at that instant, the invalidation
> is account-wide.

Until that is answered, the working procedure is: capture one fleet, paste it,
**then check the other fleet straight away.**

### Two more portal codes, now named

* **`900101 FLEET_OWNER_NOT_AUTHORIZED_COMPANY`** — the portal's own refusal at
  mint time when the token's owner does not hold the company. Measured by
  minting Egari's owner-174036 token against Ecosine's company 142868. It is an
  entitlement verdict, not a broken credential, and is now filed `unentitled`.
  It also means the portal **agrees with** the owner guard: a token really
  cannot be lent between the fleets, and the cross-fleet case fails at the mint
  rather than silently serving the wrong fleet's rows.
* **`503 NOT_AUTHORIZED` on the read path** is not only access-token age. An
  access token minted without a `company` returns it too.

### Ecosine: proved end to end, with no code change to the request

The first pair of credential files supplied were **the same token** — identical
sha256, same `jti`, `fleet_owner_id: 174036`, which is **Egari's** owner. So
Ecosine's slot held Egari's token, and no code change could make it read company
142868; the mint refuses it at the portal with `900101`.

A correctly-owned Ecosine token (`fleet_owner_id: 173999`) was then supplied and
**the collector's request works against it unmodified** — `version=FO.3.856`,
`language=en-us`, `content-type` plus our own user-agent, `company` in the body:

```
mint  -> code 0 OK, access_token issued, no successor returned
read  -> orderHistory/getTable company_id 142868 -> code 0 OK, 146 orders
```

Nothing in `src/http.js` or the request shape needed changing for either fleet.
The Bolt problem was never the request.

---

### What the paste flow now carries, so the day is not repeated — 2026-09-22

`/api/settings/paste` takes `{ files: [{ name, text }], apply }` as well as
`{ text, apply }`. It is the **same queue**: one `recognise()` pass per file
rather than per blob, one `proposeKeys()` over the combined leftovers, one
`checkAll()`, one apply gate, unchanged. What the file boundary adds is three
things nothing else could see, all of them measured above:

| the set says | what the page does | why |
|---|---|---|
| two files hold the same bytes | folded to **one** candidate and **one** write, with both names on it, and an error-toned finding saying *"that is one capture, not two"* | two identical candidates would be two live Bolt exchanges of one token seconds apart; and the operator believed they had captured two credentials |
| a file's name declares a fleet its contents cannot serve | error-toned finding naming **both** owner ids — the one the token carries and the one the claimed fleet needs — and stating outright that the claimed fleet **has been given nothing** | this is the whole of what went wrong on 2026-09-22 |
| anything Bolt was pasted | warn-toned finding: **check the other fleet now**, the open question is open, and *never* "capture a fresh one" | a capture IS a sign-in, which is the suspected cause; the follow-up costs nothing and would settle per-owner vs per-account |

The credential is still filed under the fleet **it** names, never the fleet the
filename claims — a token names its owner and a filename is a human's memory.
Refusing a good token to punish a wrong filename would throw away the one
working credential in the upload. The claim is what gets refused, loudly.

Two files claiming one key with **different** values still refuse each other,
in `recognise()`'s own words ("neither is applied"), because nothing here can
tell which of the two is the stale one.

Bounds, because `api/server.js` parses a 256kb body and a 413 arrives at the
page as "the server took too long": 12 files, 64k characters each, 180k over
the upload, 20 characters minimum — enforced in `src/credfiles.js` and again in
the browser so the refusal can name the file instead of dying in body-parser.

**Not verifiable from here.** `/api/settings/paste` is `requireAdmin` and no
agent on this work holds an admin token, so none of the above has been
exercised against production. It is proven against PGlite through
`test/mount.mjs` (`test/paste_multifile.test.mjs`, 43 assertions) and against
the real recogniser in a browser (`test/paste_files_page.test.mjs`, 19), with
the revert results recorded in both file headers.

## Yango: the console 403 is the caller's address — settled 2026-09-22 with the same cookie bytes

The standing note said the 403 was "entitlement, or origin — the same call has
been measured returning 200 from a different network". That is now proven with
the strongest control available: **the identical cookie.**

`/api/probe/yango` on production reports its stored cookie as `len 1605, head
"pi=O", tail "dd=0"`, park `a23a…478b`. The cookie the operator supplied is
`len 1605`, starts `pi=O`, ends `dd=0`, same park. **Production already holds
this exact session.** Same minute, same path, same method, same body:

| caller | `/api/reports-api/v2/summary/drivers/list` |
|---|---|
| the deployed app | **HTTP 403**, HTML page from a Yandex CDN edge |
| another network | **HTTP 200**, the fleet's real driver rows |

Nothing about the credential differs. **No re-paste changes a caller's
address.** The remedy is egress, not a credential.

### Our four headers were never the problem

Bisected against the collector's own endpoint with the fresh cookie. **Every
variant 200:** all seventeen browser headers; our four; ours + `origin` +
`referer`; ours + `x-client-version`; ours + the browser user-agent. Removing
the **cookie** is the only change that breaks it (401). So `x-client-version`,
`origin` and `referer` are **not** load-bearing on this host — the Bolt-shaped
hypothesis does not transfer.

### `X-API-Key` is inert on the console, and naming it was misdirection

Three requests, a second apart: real key → 200; `junk-not-a-real-key` → 200,
**byte-identical body**; no `X-API-Key` header at all → 200, byte-identical.
The console does not read it. It has been removed from the console request, from
the cookie-free comparison probe, and from the advice — a credential a host
ignores cannot be why it refused, and naming it sent operators on an errand that
could never work. `YANGO_API_KEY` keeps its own host, `fleet-api.yango.tech`,
where it is load-bearing and proven every run.

### The operator's curl does not contain the orders request

Worth stating because it looks like it does. The only request in `YANGO_CURL.txt`
is `POST /api/fleet/fleet-tutorials/v1/scenarios/list`. The
`/reports/orders?date_from=…&plain_date_from=…&time_from=…&date_type=booked_at`
URL that appears alongside it is the **`referer`** — the SPA route the operator
was on. It is a browser history entry, not an API contract, and the four ways it
spells a window are the front end's URL state. **Do not derive the orders
request shape from it.**

### Two shapes on the console summary that will mislead a reader

* **The response's `date_from`/`date_to` are NOT the window you asked for.**
  Asking `2026-09-14..09-20` and `2026-08-03..08-10` returns **different items**
  — the body window *is* honoured — while both echo
  `date_from 2026-06-13T03:00:00+03:00`, `date_to 2026-09-21T17:00:00+03:00`.
  That echo looks like the park's data-availability range. `pullDrivers` keys on
  the window it asked for, which is correct; anything that starts trusting the
  echo will smear.
* **`total` is an OBJECT of fleet aggregates, not a row count.** Both sibling
  walks in this file do `Number(data.total)` for paging. That would be
  `NaN` here.

## Dubai's visitor numbers — the only regressor here that we cannot collect

Added 2026-09-22 for `#forecast`, which the operator asked to take account of
"total tourist coming in dubai, how that changed the number of trips last
year". Lives in `src/dubai_tourism.js`.

**There is no feed and no credential.** Nothing in this system can reach
Dubai's Department of Economy and Tourism; DET publishes to its newsroom and
its Tourism Performance Reports, and `dubaidet.gov.ae` answers this
platform's egress with **HTTP 403**. So the series is hand-transcribed, and
what makes a hand-transcribed table usable is that it reconciles to totals the
same authority published separately:

| check | from the months | published | delta |
|---|---|---|---|
| H1 2025 | 9,880,000 | 9.88m | **0** |
| Jan–Nov 2025 | 17,548,000 | ~17.5m | −2,000 |
| Full year 2025 | 19,588,000 | 19.59m | −2,000 |

`reconcile()` recomputes these on every request and `test/seasonal.test.mjs`
fails if they stop agreeing. A table that hits all three on the nose is DET's
series or an extraordinary coincidence.

**February to July 2026 are deliberately absent.** DET published the year to
date and August by itself; those six months were released only inside that
total. They are kept as ONE aggregate — 4.106m, being the published 6.97m
January–August less January's 1.995m and August's 869k — and each month renders
absent with that reason. **Dividing a total by six would be the
"reason that is not the true one" `CLAUDE.md` forbids**, and the assertion that
stops a future hand tidying the gap away is in `test/seasonal.test.mjs`.

**What it explains, measured over the 11 months carrying both a published
visitor figure and a booking count on the channels the fleet runs now:**

| | r² |
|---|---|
| visitors → bookings per active vehicle | **0.668** |
| visitors → bookings | 0.641 |
| visitors → number of active vehicles | **0.281** |

The third is the one that matters and it is published precisely because it is
supposed to be weak: **tourism explains most of what each car does and little
of how many cars there are**, which is right — fleet size is an operator's
decision, not the city's. If it ever fits as well as the first, something is
wrong with the first.

**The fit is destroyed by the months that are a different business.** Including
2025-01..03 — a Bolt-only fleet — against a full year of Dubai's visitors takes
r² from **0.668 to 0.135**, and the page would then have reported "tourism
explains 14% of the movement": wrong about the relationship as well as about the
number. Proved by reverting the filter.

**The March 2026 break has a cause, and it is not a fleet event.** Regional
conflict from late February 2026 closed airspace across the Gulf.

| | |
|---|---|
| Dubai hotel occupancy, March 2025 | over 71% |
| Dubai hotel occupancy, March 2026 | about 36% |
| Dubai hotel occupancy, August 2026 | 66% — DET put it at 89% of August 2025 |
| Dubai airport passengers, Q1 2025 | 23.4m |
| Dubai airport passengers, Q1 2026 | 18.6m |

This fleet lost 77% of its bookings in the same month. **The recovery the
forecast is fitting is therefore a recovery to a level the city sets**, not
open-ended growth — which is the single most useful thing to know before
rostering to it.

## A language model may name an event and may not move a number

`#forecast` carries a demand calendar — Ramadan, the Eids, DSF, GITEX, ATM,
Gulfood, the Dubai World Cup, the summer exodus — for the twelve months it
forecasts. It is there because a regression over six post-break months
genuinely cannot know that **Ramadan moves about eleven days earlier each
Gregorian year**, so the month that held it last year will not hold it next
year. That is knowledge, not scatter, and it is the one thing on this page
worth paying a model for.

**It annotates months. It never multiplies a number**, and `test/seasonal.
test.mjs` asserts that no calendar entry carries a numeric field at all, so
a later hand looking for an uplift factor cannot find one.

**The reason the label is not boilerplate, measured 2026-09-22.** The same
calendar was generated on two providers:

| | Ramadan 1448 begins | Eid al-Fitr 1448 |
|---|---|---|
| MiniMax M3 | "~Feb 17 2027" | "~Mar 19 2027" |
| GLM 5.2 (`glm-5-2-260617`, ModelArk) | "~8 Feb 2027" | "~9–11 Mar 2027" |
| UAE press, Sept 2026, from the astronomical calculation | **8 February 2027** | **9 or 10 March 2027** |

MiniMax returned **1447's dates** — a year stale, nine days out, and delivered
with exactly the same confidence as everything else in the reply. Two models,
one of them wrong, and **nothing in the output to say which**. GLM 5.2 is used
and the dates were checked against a published source before the calendar was
allowed on the page.

Two practical notes for the next person reaching for either. ModelArk's text
surface is real and the skill's own `SKILL.md` does not mention it — it is
`POST https://ark.ap-southeast.bytepluses.com/api/v3/chat/completions` with
`model: "glm-5-2-260617"`, documented in that skill's `references/models.md`,
and **`scripts/ark.py` has no `chat` subcommand**, so the call is plain HTTP.
GLM 5.2 reasons by default and bills it. MiniMax's `minimax.py code --extract`
writes **an empty file** when the reply contains no fenced code block, with a
success message; ask for a fenced block explicitly or omit `--extract`.

* **A CUMULATIVE FIGURE UNDER A HEADING THAT NAMED NO WINDOW.** The driver
  statement's "Cash taken" tile read AED 47,526.31 "over 831 cash trips since
  2025-01-11" while the toolbar said September. Measured on production
  2026-09-22 for person 114: the cash for 1–22 September is **AED 1,082.10**
  — the tile was **44× larger** and moved for no window the operator chose.
  Two separate causes, and only the second is a bug:
    1. `api/public/driverledger.js` reads `/api/ledger/exposure` through a
       **bare `api()`**, deliberately unwindowed, so no `from`/`to` ever
       reaches it. That is correct for the POSITION tiles beside it.
    2. even windowed, it would not have helped: `$1` (`from`) binds **exactly
       one CTE** in that route, `rev` — the revenue denominator. `book`,
       `taken`, `collected` and `handed` bind only `$2` (`to`). Proved on
       production: `from=2025-06-01&to=2025-12-31` and `to=2025-12-31` with no
       `from` at all return the identical `cash_taken 27876.89 / 535 trips`.
       And `cash_taken_from` is the person's FIRST CASH TRIP EVER, never the
       window's start — which is where the misleading "since 2025-01-11" came
       from.
  The fix does not window the positions — the ratio against the policy line
  would move with them. Flows moved to their own panel, fed by
  `/api/driver/register`, which resolves the window through `winDays()` and so
  honours `period=month` (this product's DEFAULT state) where exposure
  silently ignores it and answers all-time. **Before sending a window to
  `/api/ledger/exposure`, note it accepts only `from`/`to` as `YYYY-MM-DD` and
  ignores `period=` without saying so.**

* **A DEPOSIT IS ALREADY NEGATIVE, SO "LESS DEPOSITS" IS AN ADDITION.**
  `driver_ledger`'s sign convention (`sql/schema_v78.sql:30-41`) is that a
  row's `direction` IS its sign, and `cash_deposit` is `direction -1`. The
  operator's formula "cash trip amount + cash advance − cash deposited" is
  therefore written `fares + advance + deposit` in SQL and in JS. Writing the
  minus literally adds the deposits back and **overstates what the driver is
  holding**, which is the dangerous direction, and it looks entirely plausible
  — 767.13 where the answer is 467.13. Pinned by revert in
  `test/driver_register.test.mjs`.

* **`book = 'advance'` IS NOT "ADVANCES GIVEN".** It is a NET over seven type
  codes — `cash_advance`, `salary_advance`, `charging_advance`,
  `opening_balance`, `repayment`, `writeoff`, `refund` — the last three of
  which are `direction -1`. A "cash advance" is `type_code = 'cash_advance'`.
  Summing the book folds a charging advance and a debt write-off into a cash
  figure. A fixture needs a NON-cash advance inside the window or the two
  readings give the same answer and a wrong implementation passes: that is
  exactly what happened here on the first attempt.

* **`/api/ledger/people`'s `on_the_ledger: true` DOES NOT MEAN "HAS LEDGER
  ROWS".** It means the person is on the spine. Measured 2026-09-22:
  347 of 347 people carry it, and `driver_ledger` holds **zero rows
  fleet-wide** — 0 advance, 0 deduction, 0 cash, 0 `cash_opening`, 0 pay.
  Anything reading that flag as "has a ledger" is wrong for every person on
  production.

* **`/api/ledger/exposure` WITHOUT `person_id` TAKES ~60 SECONDS** and returns
  ~700 KB for 347 people. With `person_id` it answers in a few seconds at
  ~3 KB. Never call the fleet-wide form from a per-driver surface.

* **`driver_payout_day.earnings` IS THE BANK SIDE, NOT WHAT THE WORK EARNED.**
  It is Uber's `netOutstanding` — the amount Uber **wires to the bank**, net of
  commission *and* of the cash the driver already pocketed. `api/income_sql.js`
  demoted it product-wide for exactly this reason ("the two differ by the cash
  the drivers already hold — 16.9% to 18.8% of the money across three measured
  windows"), and every money surface was moved onto `driver_day.money` —
  statement net where a channel filed one, summed per-trip fares where it did
  not. The driver statement's INCOME tile was written afterwards and
  reintroduced the demoted column. Measured fleet-wide 2026-09-01..09-22 it ran
  **AED 130,121.19 (19.9%) under `/api/revenue`'s own `accounted`** for the
  identical window, decomposing to the fil:

  ```
  uber statement_net − uber payout    51,827.78
  bolt fares   (no payout feed EVER)  21,829.40
  hotel fares  (no payout feed EVER)  56,464.01
                                     ──────────
                                     130,121.19
  ```
  **Sum `driver_day.money`. `sql/schema_v41.sql` calls it "the column to sum at
  any grain" and requires `money_source` be shown beside it — "a page that
  shows money must show this too, or it is guessing on the reader's behalf."**

* **ONLY UBER AND YANGO HAVE EVER FILED A PER-DRIVER PAYOUT ROW.** Measured
  2026-09-22 from `/api/coverage`: `driver_payout_day` holds uber (15,647 rows,
  from 2026-02-06) and yango (855 rows, 2026-05-11 to **2026-09-06**, frozen
  when `YANGO_CONSOLE` was blocked). **bolt and hotel have zero rows, ever** —
  against 48,832 bolt bookings and 2,220 hotel bookings. All **85 of 85**
  drivers with Bolt trips in the last thirty days carry `payout: null`. Bolt
  and hotel money exists only as fleet-level `statement_import` rows with
  `drivers: 0` — no per-driver attribution at all. A per-driver figure built on
  the payout table therefore counts a driver's entire Bolt and Hotel work as
  nothing.

* **TRIPS AND MONEY FAIL SEPARATELY, AND THE TRIP SIDE WAS FINE.** The obvious
  theory — the broken Bolt/Yango credentials are eating the trips — was tested
  and **refuted**: Bolt logged 858 trips in the last 30 days, Yango 101. Person
  114's zero Bolt in September is genuine; they stopped driving Bolt on
  2026-08-20, 32 days before their own fleet's last Bolt trip. **Check the
  money feed and the trip feed separately before blaming a credential.**

* **A SMALLER NUMBER AND SILENCE IS THE FAILURE MODE.** Before this fix, a
  search of every `*reason*`, `*why*`, `*note*`, `*detail*`, `*means*` and
  `*basis*` field across `/api/driver/register`, `/api/ledger/exposure` and
  `/api/driver/earnings` for the words "bolt", "yango", "collector", "stale" or
  "credential" returned **zero hits on every payload**, while the tile said
  "what the platforms say this driver generated" — plural — for a person whose
  `earning_accounts` was 1 of 4. The house rule broken in its SECOND clause:
  not absent-rendered-as-zero, but **present under a reason that is not the
  true one**. `/api/day` already carries the right sentence
  (`collection.{silent,thin,warning}`) and it exists only on the fleet day view.

* **`/api/driver/earnings` CAPS ITS PERIODS AT `LIMIT 120`** (`api/driver_routes.js:3199`),
  so `counted_total` silently answers about the most recent 120 periods
  whatever window is asked. Measured: `?id=6610938` with no window, with
  `from=2026-05-26`, and with `from=2026-02-01` all return **43,541.93 over
  120 periods spanning 2026-05-26..09-22** — AED 36,224.05 (45%) short of the
  same person's real window figure. The INCOME tile is NOT affected (it sums in
  SQL, unlimited). Two different defects — do not conflate them.

* **THE ACCOUNT FOLD DEPENDED ON WHICH ACCOUNT YOU ENTERED BY.**
  `resolve()` (`api/driver_routes.js`) ran `mergedIds` over the seeds and THEN
  `linkedIds` over the result — one pass of each — so an id the LINK table
  introduces was never offered back to the REGISTER. The two sources chain, and
  a single pass only reads them in one order.
  Measured 2026-09-22, person 249: the register pairs hotel `67483c64…012f`
  with uber `ba5e864f…`, and the link table holds `{hotel, bolt}` separately.
  `?id=<uber>` returned four accounts; **`?person=249` — the canonical address,
  which seeds on the lowest-platform account — returned two**, hiding 198.4
  online hours and 140 trips from that person's own page.
  **The broken direction is entering from the ALIAS side.** Seeded on uber the
  old code works (register first, then link). Seeded on bolt it returns
  `[bolt, hotel]` and stops. A test that only enters by the register side
  **passes against the unfixed code** — measured, that exact mistake was made
  here first. A fixture must use the link-alias account as its door, and that
  account needs a `driver_compliance` row or `resolve()` 404s it for want of a
  name.

* **`api/identity_links.js` CACHES THE LINK TABLE FOR 30 SECONDS** (`TTL_MS`).
  A link row written after a suite's first request is invisible to every
  request inside that window. Seed link fixtures BEFORE the first HTTP call, or
  the assertion fails for a reason unrelated to what it tests.

* **REFUSED HAS TWO KINDS OF ENTRY AND THEY ARE NOT INTERCHANGEABLE.** Two are
  refused on MEASUREMENT — 241 and 77 simultaneous trips in two different cars
  — and no ruling should move them, because the data says they are two men. The
  third (Sana Ullah Sher Zamin) was refused on the ABSENCE of measurement: the
  hotel record carried 0 trips, 0 custody rows and 0 money, so no simultaneity
  could be computed in either direction, and its own entry said "Settled by a
  phone call, not by this file." The operator ruled on 2026-09-22 and it became
  `HAND_MERGES[0]`. **When reading REFUSED, check which kind an entry is before
  proposing anything about it.**

* **THE SPINE'S PHONE RULE IS A THIRD, UNGUARDED COPY.** `src/persons.js`
  (`PHONE_PAIRS_SQL`) merges any two `driver_compliance` rows sharing a 9-digit
  phone tail, with no `REFUSED`/`PENDING` guard and no cross-platform check,
  while `src/identity_link.js` has both. Its own comment claims "the two rules
  cannot disagree about what a phone proves"; that sentence is false. It merged
  Sana's refused pair (now moot — the pair is a merge) and still merges p181
  Tariq Afzal, a PENDING pair held back for a contradiction on 2026-06-10.
  **Unresolved. There is also no detach path shipped at all:** `detached_at` is
  read in four places and written by nothing in `api/`, `src/` or `bin/`, and
  the comment at `src/persons.js:49` points at an `api/person_merge_routes.js`
  route that does not exist.

* **THE REGISTER IS NOT THE DRIVERS PAGE.** Applying a pair in
  `api/identity_map.js` (and regenerating v53) folds `person_key`, so every
  rollup joins them — and the Drivers page can still show two rows. The
  directory, the driver page, the ledger and the texts group by the PERSON
  SPINE (`driver` + `driver_platform_id`); `src/persons.js` folds two person
  rows from the register only while NEITHER carries a `driver_ledger` or
  `driver_ledger_audit` row, and otherwise logs `needs_merge` every pass and
  waits. Found on the Ali Abbas ruling, 2026-09-29: two rows were persons 101
  and 115. **After any register change for people who may carry money, check
  the person ids, not the key**, and make the merge a recorded one
  (`sql/schema_v93.sql` is the pattern; `POST /api/person/merge` is the route,
  which does exist now).

* **A NEW `HAND_MERGES` ENTRY DOES NOT MOVE v53's LAST-ALIAS PROBE.**
  `sql/schema_v53.sql` skips a table whose `person_key` "already carries the
  register", judged by the LAST alias id in `MERGES` plus the count of WHEN
  clauses. `MERGES` is `[...HAND_MERGES, ...CANDIDATES, ...FROM_ROSTER]`, so a
  hand merge lands in the MIDDLE and the last id stays FROM_ROSTER's tail
  (`b14f2b04…`). Only the count (168 → 170 on 2026-09-29) makes production
  rebuild. A fresh-database test cannot see this — every fresh column rebuilds
  — so `test/identity_ruling_ali_abbas.test.mjs` replays v53 over a column
  built from the previous register. **Unguarded:** an edit that SWAPS one alias
  id for another in HAND_MERGES or CANDIDATES keeps both the count and the tail,
  and the stored column would silently keep the old register.

* **A PAIR CAN LEAVE PENDING ONLY THE WAY SANA LEFT REFUSED.** A ruling moves
  it to the end of `HAND_MERGES`, dated the ruling day, carrying the sweep's
  figures, its `contradictions` and a `ruling: { by, on, words, over }`.
  `assertRegister()` refuses an applied entry with a contradiction that no
  `ruling.over` names — the `CANDIDATES` filter is not what keeps contradicted
  pairs out of `HAND_MERGES`. Deleting the contradiction date to make the
  filter let it through would be erasing the evidence the ruling was made over.

---

## Seat sensor and FMS, per car active on Uber — measured 2026-09-23

The `#feeds` tab (Fleet section; `api/feed_routes.js`, `GET /api/vehicles/feeds`,
`api/public/feeds.js`). Measured on production at 10:52Z through GET endpoints
only — `/api/vehicle/profile` for all 273 plates, `/api/track` for a week of
every active car, `/api/status/fleet`, `/api/schema/raw-values`,
`/api/sensor-health` — because the route itself was not yet deployed.

**Active on Uber is Uber's own vehicle list.** `vehicle_profile.compliance_status`
from `getSupplierVehicles` (`src/sources/uber_fleet.js`), both orgs, every
30-minute incremental: **ACTIVE 130, INACTIVE 8** of 138 Uber records; 95
Ecosine, 35 Egari. The other per-car status Uber sends,
`gigBaseTypeStatuses[].gigUnifiedStatus`, reads `INVALID` on all 138, active or
not — it separates nothing.

| over the 130 active cars | Ecosine (95) | Egari (35) |
|---|---|---|
| seat sensor (CABMAN) receiving, 24 h | 30 | 0 — no CABMAN account |
| seat sensor not receiving | 65 | 35 |
| FMS receiving, 24 h | 47 | 28 |
| FMS not receiving | 48 | 7 |
| both feeds | 2 | 0 |
| neither feed | 20 | 7 |

The two trackers are mostly on DIFFERENT cars: only 2 cars carry both.
CABMAN had a fix in the week for 97 plates, and **65 of them are on no Uber
list at all** — only 32 are active Uber cars. Plate matching is plain equality
on the stored plate (`normPlate`, `src/config.js:203`, applied by every
collector): every Uber, CABMAN and FMS plate seen was the same `L` + five
digits, and no CABMAN-only plate shares its digits with an Uber plate.

**Reporting cadence is not polling cadence.** CABMAN is polled every 5 min
and FMS every 2 min, but both trackers file on movement. Over 2026-09-16..23:
CABMAN reports every 5 min moving and about hourly parked — 90% of gaps
≤ 60 min, 99.9% ≤ 2 h, longest 3.8 h; healthy trackers' newest fix ≤ 69 min
old, the two dead ones 58 h and 163 h. FMS reports every ~6 min moving and can
go quiet most of a night parked — 84 gaps over 6 h and 10 over a day across 78
cars; 7 cars went more than a day silent and 4 of them came back, so past a
day a car off the road and a dead unit look the same until it moves, and the
cell prints the last reading's time for exactly that reason. So "receiving" is
**a reading in the last 24 h**, the same line
`stale_tracker` (`src/insights.js`), `DORMANT_MIN` (`src/sources/cabman.js`) and
the Live page's "Silent over a day" already draw.

**Who drives it.** Uber's vehicle list carries `assignments[]`; 38 of 138
records assign nobody and at least 8 assign two. Of the 63 assigned records the
raw-value sample covers (101 of 138), 54 had every assigned driver attached to
one and the same car in Uber's live roster the same minute, 7 had the driver on
no car, 2 named drivers in different cars. (The sample carries no plate beside
the array, so whether that one car was THIS car could not be checked from a GET
— the route does it by construction, reading the array off the car's own row.) Where Uber assigns nobody the page
falls back to `vehicle_current_driver` (custody), which agreed with Uber's live
roster on all 90 cars where both answered. Phones: of the 122 driver accounts
custody or the live roster put in an active car, 113 carry one on the account
itself and 120 once the person's other accounts are read (counted through
`/api/driver/profile`'s fold; the route reads the spine, `driver_platform_id`).

### Traps this added to the list

* **`vehicle_profile` rows are never re-stamped and never deleted.**
  `upsertMany` updates only the columns it is given and `updated_at` is not one
  of them, so it is the INSERT time forever — and nothing removes a car Uber
  stops listing. A car dropped from an org keeps its last `compliance_status`
  here indefinitely, and there is no column that can say "Uber last listed this
  at". `#feeds` therefore means "ACTIVE in the last list that included it".
* **`vehicle_profile.assigned_driver_ext_id` is `assignments[0]` only.** Cars
  with two assigned drivers lose the second, and which one is "first" is
  Uber's order. Read `raw -> 'assignments'` when the question is who drives
  the car.
* **The shell stamps a BOOKINGS provenance line under every page that writes
  none** (`stampSource` in `api/public/app.js`: "Built from the whole record —
  Uber N · Hotel N …"). A page not built from bookings — `#feeds` reads a
  vehicle list and two tracker feeds — must write its own `.srcline`, or it is
  captioned with sources it never read.
* **A phone found through the person spine is only as good as the spine's
  merge**, and the spine's phone rule is unguarded (see above). For `#feeds`
  the practical effect is small — a pair merged BY a shared phone yields that
  same phone — but a register-merged pair lends its sibling's number, which is
  right only while the merge is.


### FMS is a second seat-sensor provider — 2026-09-23

The operator: "FMS and CABMAN is two separate providers each should provide
seat sensor data." So the tab now shows the seat sensor per provider, and each
feed cell names where its reading came from ("from CABMAN DT", "from FMS
(InfoTrack), seat count per trip", "from FMS (InfoTrack), live").

- **What FMS sends on seats.** A `Seat Count` (1–4) on every journey in
  `GetTripPassenger`, which is already collected into `trip.seat_count` for
  platform `fms`. The live call the collector polls, `GetVehicleStatus`, has no
  seat field. `GetVehicleCurrentDetails` does carry a live `Seatcount`, but
  nothing calls it.
- **"Receiving from FMS"** means an FMS trip whose seat count is not null and
  which ended in the window. A count of 0 is a reading. A car that makes no trip
  sends no seat count, and the page says so.
- **TRAP — a wrong reason.** "No seat-sensor account for Egari" was the red
  reason on every Egari car. It became false the moment FMS counts, because
  Egari's FMS sends seat counts. The true reason is "no CABMAN account for
  Egari". The same applied to the line "CABMAN, the only feed with a seat
  sensor", which the page and this file both carried.
- **Not changed here** — since done, the same day: unauthorized-trip
  detection reads FMS too. See "FMS in unauthorized-trip detection" below.

### FMS's live seat count, collected — 2026-09-23

The operator: "we should collect seat count too."

- **What changed.** `fms.pullLive` (every 120 s) now also calls
  `GetVehicleCurrentDetails` with `username`, `Password` and `vehicleno=ALL`, and
  stores `Seatcount` in `telemetry_snapshot.seat_count` (schema_v84) on that
  poll's row for the plate. The Fleet tab's "Seat sensor — FMS" column takes
  whichever is newer: this live count or the per-journey count.
- **Kept as it was.** CABMAN's boolean `seat_occupied` is not set from FMS's
  count. The reconciler now reads FMS's count as well, but in memory (1 or
  more is occupied) — `seat_occupied` on an FMS row stays NULL. See "FMS in
  unauthorized-trip detection" below.
- **TRAP: the probe was calling this operation wrong.** It sent no `vehicleno`
  (src/probe.js), so FMS answered `{"error":"Authentication failed"}` every
  night on both fleets. The surface read as a dead login while the same login
  served `GetTripPassenger`. Fixed. Whether `vehicleno=ALL` was the whole cause
  is proven only by the first real poll after the deploy (FIX-STATUS F1).
- **TRAP: a refusal of this one operation must not reach the banner.** Login
  and `GetVehicleStatus` have already succeeded by the time the seat count is
  asked for. So a refusal here is logged, and `noteFmsRefusal` is not called.
  Calling it would paint a working `FMS_<FLEET>_PASS` red.

### What treating FMS as a seat sensor would change elsewhere — measured 2026-09-23

An analysis only, requested by the operator; nothing below is implemented.
Production GETs, about 12:10Z.

- **FMS's per-journey `Seat Count` is never 0.** It is filled on 234,824 of
  234,824 FMS journeys: 1 on 158,109, 2 on 57,973, 3 on 14,047, 4 on 4,637,
  5 on 57, 6 on 1. The API doc says 1–4. The distribution is the same inside a
  booking, outside one and next to one (a 70-journey sample per group). So the
  count alone does not show a passenger was aboard. Whether it counts the
  driver, or leaves out empty journeys, is a question for InfoTrack.
- **CABMAN's `SeatSensorValue` is a count too (0–5).** It is flattened to
  occupied/empty when stored: 0 on 70,352 readings, 1 on 21,757, 2 on 4,355,
  3 on 546, 4 on 36, 5 on 26.
- **TRAP: on the only two cars with both trackers (L44251, L45243), the two
  devices are in different places.** At the same minute (±2 min), CABMAN and
  FMS put them a median 12.7 km and 25.6 km apart. Only 22 of 3,019 paired
  fixes are within 0.5 km, and shifting the clocks by 1–4 h does not help.
  FMS's own journeys agree with FMS's own live fixes. So a CABMAN device may be
  filed under the wrong plate, and some CABMAN unauthorized-trip verdicts may be
  about another car. Check the plates with both providers before combining
  them.
- **FMS is not a booking source.** docs/unauthorized-trips.md still lists
  "hotel → uber → yango → bolt → fms". The reconciler loads bookings through
  `is_booking`, which is false for FMS (sql/schema_v18.sql), and
  `blockingChannels` excludes it. If FMS counts as a seat sensor, it is only
  ever what is judged.
- **Coverage.** Of the 130 Uber-active cars, 66 had FMS seat data in the last
  24 h and no CABMAN reading. 27 had neither an FMS journey in 30 days nor a
  CABMAN reading in 24 h.
- **Leakage, as an upper bound.** FMS journeys of at least 1 km and 5 minutes
  with no booking in 30 days: 723 (9,848 km) on Ecosine and 700 (6,364 km) on
  Egari. Today's CABMAN figure is 132 (2,737 km), Ecosine only. The FMS
  numbers skip the reconciler's pending, unverifiable and channel checks.
- **Where CABMAN-only is assumed** (as measured; all of it since changed —
  see "FMS in unauthorized-trip detection" below). The reconciler (src/reconcile.js reads
  `source='cabman'`); `occupancy_segment`, which has no source column, so two
  providers on one plate would delete each other's rows; sensor health
  (server.js); the coverage and absence wording on #unauthorized, #segments,
  #live, #map, the driver and vehicle pages and the phone screens; the probe;
  the docs; and the tests that seed only CABMAN seat fixtures. The full table
  is in the analysis handed to the operator.

### FMS in unauthorized-trip detection — built 2026-09-23, NOT ON PRODUCTION

The operator's rulings (final, 2026-09-23): FMS and CABMAN are two separate
seat-sensor providers and both are used for unauthorized-trip detection; FMS's
Seat Count counts **passengers** (1 or more is aboard); FMS is used twice over —
its live seat count and its per-journey Seat Count; and on the two cars with
both trackers (L44251, L45243) both providers' segments are kept, each with its
own source and timestamps, nothing merged or dropped. The earlier measurement
above ("the count alone does not show a passenger was aboard") stands as a
measurement; the ruling settles how it is read.

**Three sources of segment**, `occupancy_segment.source` (sql/schema_v85.sql,
now part of the primary key):

| source | built from | rules |
|---|---|---|
| `cabman` — "CABMAN DT" | CABMAN's seat pad, 5-min fixes | unchanged |
| `fms_live` — "FMS live seat count" | `telemetry_snapshot.seat_count` on FMS fixes, occupied at 1+ **in memory only** | the same `buildSegments`/`classifySegment`; no threshold changed (below) |
| `fms_trip` — "FMS trip seat count" | each FMS journey with `trip.seat_count >= 1` | `classifyJourney`: stationary under 5 min / 1 km / an average of 5 km/h; sensor_suspect over 8 h; **never partial**; unverifiable only with no end or no usable distance |

- **FMS is only ever judged, never authorizes.** Bookings are read through
  `trip_norm.is_booking` (false for FMS, sql/schema_v18.sql); `blockingChannels`
  and `channels_checked` exclude it. All three sources are matched by one
  function, `judgeSegment()`.
- **Writes are per (source, plate).** `writeWindow()` deletes and sweeps only
  the provider it is writing; the containment sweep is off for FMS journeys.
- **Clock skew is measured per provider** (CABMAN from its fixes, FMS from its
  live fixes, which also stamp its journeys), and the attribution ladder's
  "unverifiable neighbour" and "constant offset" evidence is read per provider.
- **Combined totals count a ride once** (`occCountsOnce`, api/occupancy_sql.js):
  segments from different providers on the same car that overlap in time and
  reached the same verdict are one ride, counted by the first of FMS trip → CABMAN
  → FMS live, with that segment's distance. Each provider's own figures count
  every segment. Every page that shows a combined total shows the per-provider
  figures and the rule. Rows carry `counts_once` so a page that sums rows itself
  (per person, per car) sums only those.
- **Sensor health per provider** (`/api/sensor-health`): CABMAN dead = at least
  20 fixes and none occupied (unchanged). FMS never reads 0 on a journey, so
  FMS trip dead = live FMS fixes and bookings but no journey with a seat count;
  FMS live dead = fixes with a count and bookings but never 1. No bookings →
  not judged, and the row says so.

**Measured on production 2026-09-23 (GETs, counts only):**

- *FMS's stored live fixes are a ~6-minute series, not a 2-minute one.* Over ten
  FMS plates and three days: 4,422 gaps between stored fixes, median 6.2 min;
  884 while moving, median 6.1, p90 6.6, 22 over 10 min, 11 over 15. The poll
  asks every 2 min but the row is keyed on FMS's tracktime, which advances about
  every 6 minutes. So no threshold was changed for FMS (the reasoning is in
  src/reconcile.js above `fmsLiveFixes`): bridgeGapMin 10 means one dropped FMS
  fix splits a ride rather than bridging it (11 of 884 moving gaps fall in
  10–15 min), and both halves are still judged. The live seat count itself has
  been collected for less than a day.
- *FMS journeys:* 0 of 3,000 sampled lack an end time, 0 lack a distance, 0 are
  500 km or more; 4 are longer than 8 h; 91 average under 5 km/h (84 of them
  over 1 km and 5 min).
- *How many FMS journey records each existing schedule will judge* (from
  `/api/trips/list?kind=telematics`), and the rides once FMS's provisional
  duplicates (next trap) are resolved:

  | pass | window | FMS journey records | ≈ rides |
  |---|---|---|---|
  | incremental, every 30 min | 3 days | 2,655 (Ecosine 1,633, Egari 1,022) | ≈ 1,730 |
  | catch-up, 21:00 daily | 30 days | 21,549 (12,850 / 8,699) | ≈ 13,800 |
  | backfill, 22:00 Sundays | `BACKFILL_MONTHS`, default 12 | 130,722 (81,631 / 49,091) | ≈ 122,500 |
  | (if 24 months) | | 234,834 (151,046 / 83,788) | ≈ 226,600 |

  The production value of `BACKFILL_MONTHS` is stored in Settings and is blanked
  to a non-admin read, so 12 is the code default, not a confirmed setting.
- *The weekly backfill's reconcile, measured locally* (PGlite, synthetic plates,
  production volume: 130,722 journeys, 261,384 bookings — the 365-day booking
  count `/api/platforms` reports — over 130 cars): **17–19 s end to end**
  (journeys read 2.3 s, bookings 4.6 s, matching ~0.7 s, writing 130,722 rows
  9.4 s). The matching loop alone was ~320–340 s of synchronous work with
  `findMatch()` as it was, 100 s with booking windows computed once, and about
  0.5 s with the per-plate time index (`findMatchIndexed`, identical answers —
  FIX-STATUS F9). A combined-total read over those rows costs 17 / 108 /
  650 ms over 3 / 30 / 365 days.
- *Bounded queries.* Every read the reconciler added is bounded by the pass's
  window (FMS live fixes by `captured_at`, journeys by `requested_at` with one
  day of margin before `from`). The one unbounded read is the pre-existing
  "which channels have EVER produced a booking" count, unchanged and asked once
  per pass.

**Not proven:** nothing here is on production. The first incremental after a
deploy will write FMS segments for three days; the first weekly backfill writes
~122,500 `fms_trip` rows. Whether FMS still serves a provisional journey record
once it has filed the final one is not known from here (next trap).

## The operator's HR roster export — what it gives, measured 2026-09-23

The HR system exports `active-drivers-YYYY-MM-DD.xlsx`: one sheet, `Drivers`,
44 columns in a fixed order (`HR_HEADERS` in `src/hr_roster.js`). The export of
2026-09-23 carries **143 rows, Ecosine 100 and Egari 43**. It is the ONLY source
this product has for passport, Emirates ID, visa and RTA-permit expiry, and a
second source of licence expiry beside Yango's. Imported by `#hr-roster`
(People), admin-gated preview then commit; each upload is an immutable snapshot
(`sql/schema_v83.sql`).

**The house xlsx reader against openpyxl on this file: 4,243 non-empty cells,
0 differing.** This is the differential check the traps section asks of
`src/salary/xlsx.js` ("A GREEDY ATTRIBUTE RUN…"), re-run on this file before
anything was built on it.

### What it carries, and what is kept

| column(s) | on the 2026-09-23 export | kept? |
|---|---|---|
| Employee ID | 143 distinct: `D###` 52, `EMP-`+13-digit stamp 51, `EG###` 19, `IND###` 17, `EGIN###` 4 | yes — with the fleet, as the key |
| Company Name | 2 values; `/ecosine/i` → Ecosine 100, `/egari/i` → Egari 43, none ambiguous | as the fleet |
| Full Name, Phone, Email | 143 / 143 / 143 filled | yes |
| Compliance Status | 2 values, HR's own label | yes, shown as HR's |
| Passport No. / Expiry | 143 / 143 | yes / yes |
| Emirates ID No. / Expiry | 143 / 143; 142 are fifteen digits starting 784, 1 is not (kept as typed, counted) | yes / yes |
| Visa No. / Expiry | 108 / 93. The number equals the Emirates ID on 107 of 108 | **number not stored at all** / expiry yes |
| UAE licence No. / Expiry | 143 / 143 | yes / yes |
| RTA permit No. / Expiry | 141 / 141 | yes / yes |
| Uber / Bolt / Yango / YAY / Careem ids | 112 / 106 / 59 / 6 / 0 | yes, all, matched or not |
| Active, Vehicle Assigned, Violations, Complaints | "Yes", "No", 0, 0 on every row — defaults, not data | no |
| Gender, Nationality, DOB, Marital, Address, Emergency contact, First/Last name, Bank, IBAN, Notes, Contract dates, Joining Date, Hired At, Scores, Last Test Result | — | no, by the operator's decision |

Phones are written three ways on this one file — `+9715…` (95), `9715…` (47)
and one 13-digit — so they are compared on the last nine digits
(`phoneKey()` in `src/identity_link.js`), never as strings.

### Where the numbers may leave — the operator's decision

| number | stored | returned by |
|---|---|---|
| passport, RTA permit | yes | **no route** |
| Emirates ID, UAE licence | yes | **`/api/driver/profile` only**, under `hr` — the driver page shows them |
| visa | **no** | — |

`api/redact.js` carries the table (`HR_NUMBER_COLUMNS`, `HR_NUMBERS_SERVED`).
Every other HR read selects `x IS NOT NULL` instead of `x`, and
`test/hr_roster_numbers.test.mjs` sweeps every declared GET route, the
raw-values sampler, the CSV export and both write routes for synthetic numbers
BY VALUE. Note what this is: the Emirates ID and licence number are served to
any caller who can reach `/api/driver/profile` — this product has no sign-in —
which is a deliberate exception to Batch 1 for HR-sourced numbers, on its own
key. The compliance record's `emirates_id`/`licence_no` still go through
`stripIdentity()` unchanged.

### The dry run — the real file against production's accounts, 2026-09-23

A local PGlite seeded from production's public reads (437 compliance records,
810 spine accounts over 347 people, 433 links), the real file through the real
preview and commit routes. Counts only.

| | |
|---|---|
| rows accepted | 143, 0 refusals |
| matched by platform id | **112** |
| matched by phone (no id held) | **22** |
| not matched | **9** |
| fleet disagreements (id filed under the other fleet) | 0 |
| Uber ids held | 112 of 112 |
| Yango ids held | 59 of 59 |
| Bolt ids held | **29 of 106**: Egari 29 of 29, **Ecosine 0 of 77** |
| YAY ids held | 0 of 6 — nothing collects YAY |
| same-person proposals | **20 pairs over 20 employees** — 12 Uber+Yango, 8 Uber+Bolt (the pre-build analysis wrote "18", from its own 12 + 8) |
| pairs HR groups that are already one person | 68 |
| contradictions with a link already held | **1** (below) |
| HR licence vs Yango, compared | 63 (59 by Yango id, 4 by phone): agree 24, differ 39 |
| — Yango's date older by more than a year | **37** (35 by id, 2 by phone); Yango later 2 |
| — HR says valid, Yango says expired | 37 |
| `/api/compliance/drivers` people expired, before → after | **88 → 50**: of the 88, 39 are valid on HR's date and 49 are not on HR's list |
| people with a licence disagreement shown | 41 |
| person rows carrying HR documents | 155, plus 9 HR-only rows (see below) |
| anything expiring within 90 days | 60 of 143 |

Document expiry on the file, against 2026-09-23 in Dubai:

| document | expired | ≤30 | 31–45 | 46–90 | over 90 | no date |
|---|---|---|---|---|---|---|
| passport | 4 | 1 | 0 | 4 | 134 | 0 |
| Emirates ID | 2 | 3 | 2 | 2 | 134 | 0 |
| licence | 1 | 2 | 0 | 3 | 137 | 0 |
| visa | 2 | 3 | 3 | 2 | 83 | 50 |
| RTA permit | 6 | 18 | 15 | 13 | 89 | 2 |

**The one contradiction.** A `same_name` link carrying a `confirmed_at` and NO
`confirmed_by` — stamped, not reviewed by anybody the table names, which is why
the pre-build analysis called it unconfirmed — joins a Yango account to an Uber
account that HR lists under two different employees; and HR files that Yango
account with the other member of a pair this product has REFUSED (simultaneous
trips in two cars). It surfaces in the preview, in the `#same-person` queue
beside the link's own card, and in the queue's list of contradictions.

**155 person rows from 134 matched employees** because an employee HR files
with two accounts the spine keeps apart (the 20 proposals, and one phone match
spanning two people) attaches HR's documents to BOTH person rows — HR says they
are one person, and each row then carries HR's licence date. The `hr.employees`
count on the row says when more than one HR row attached.

**By value over every response of the dry run:** preview, commit, roster and
same-person carried none of the file's document numbers. The compliance body
carried ONE apparent hit, and it was a coincidence: a 6-digit HR licence number
is a substring of a 13-character phone number already on a compliance record.
The driver page for five matched people showed the Emirates ID and the licence
number (5 and 5), and never a passport or RTA number.

### What this export does not give

- **No hotel id.** The file has no hotel column, so hotel accounts are reached
  by phone only.
- **No Ecosine Bolt match**, and there cannot be one until Bolt grants the
  Ecosine fleet-integration roster: the only source that files Bolt's user
  UUID is that roster, which Bolt refuses for 142868 (the Bolt section above).
  The page says so per id, measured (`unheldReasons()`).
- **No visa number** worth keeping (it is the Emirates ID), and the operator
  ruled it is not stored.
- **Nothing about who is ONE person that this product applies.** Its groupings
  are proposals; a verdict on one is recorded and folds nobody.

## Phone PWA redesign — traps, 2026-09-24 (NOT ON PRODUCTION)

The redesigned phone (operator ruling 2026-09-24; `docs/UI-REDESIGN-PLAN.md`,
"Phone PWA — redesign"; rows P0 onwards in `docs/FIX-STATUS.md`) is tested by
a hermetic harness, `test/phone_harness.mjs`: every static file from disk,
every `/api/` answer from a recording (`test/fixtures/phone_api.json.gz`,
made by `bin/phone-fixture.mjs record` against the MOCK, never production),
and the clock frozen at the recording's instant. The old phone is held
byte-identical by `test/phone_classic.test.mjs` against a DOM oracle taken
from the base commit's tree. Each of these cost a run or more to find.

- **A routed response leaves no resource-timing entry.** `route.fulfill()`
  answers before the network stack, so `performance.getEntriesByType('resource')`
  is empty and `renderBlockingStatus` cannot be read. Whether a sheet blocks
  the first paint is measured by HOLDING it (`phonePage({hold: {path: ms}})`)
  and reading first-contentful-paint.
- **A frozen clock records no paint entries at all.** With
  `page.clock.setFixedTime()` the paint timeline is an empty list; the same
  page unfrozen records first-contentful-paint. `phonePage({frozen: false})`
  for any check that reads paint timing.
- **A lazy `<img>` makes a DOM oracle pass on alternate runs.** Left to the
  sandbox's network (no route out), a driver's photograph turned into "could
  not be loaded" at whatever moment the load gave up — measured 1 run in 6
  different. The harness answers every off-origin request with a 1px PNG at
  once, so the photograph always loads and the DOM is the same every run.
- **A quiet network is not a finished action.** `api()` in `data.js` awaits
  before its request leaves, so `settle()` right after a click can find the
  network idle before the POST exists and return at once (measured once, on
  a loaded machine: Credentials' "Stored" line read as absent). After an
  action, wait for what it DRAWS, then settle.
- **The phone scrolls the deck, not the window.** `window.scrollTo()` does
  nothing on `/?ui=phone` — the old Every-trip pager's defect (P19). And a
  scroll check against an UNCACHED page proves nothing: the skeleton
  shortens the deck and the browser clamps the scroll to the top anyway.
  Test it against a page the stale-while-revalidate store already holds.
- **A negative margin meant for the deck's gap draws through a card.** The
  00 head's −8px pulls the statement up to it inside the deck; inside a card
  body or a host div (Every trip, Online time) the same margin drew the next
  block's rule through the head. Negative margins apply to `.m-deck >`
  children only, and the §9 sweep of `test/phone_arkiv.test.mjs` fails any
  section head overlapped by its next block.
- **`innerText` drops the section number and returns capitals.** The 01, 02
  … are a CSS counter on `::before`, and mono heads are `text-transform:
  uppercase`. Compare words case-insensitively, read the numbering from
  `getComputedStyle(h2, '::before').content`, and use `textContent` for the
  words the old screen printed.
- **arkiv.css's global focus ring lands on the bare input inside a box.**
  `:root[data-skin="arkiv"] :focus-visible` draws 2px ink on whatever holds
  focus — inside `.m-search` that is the borderless input, so the ring sat
  inside the box's own edge. `m/arkiv-m.css` moves it to the box with
  `:focus-within`. Any composite control added later needs the same.
- **`--ink-2` is not allowed in `m/arkiv-m.css`.** `test/tokens.test.mjs`
  holds an allow-list of files that may use it; the phone sheet is not on it,
  and the second ink is not needed on a phone.
- **The old phone's oracle comes from the BASE tree, never the working
  tree.** `node bin/phone-fixture.mjs oracle <tree> <label>` against the
  working tree would bless whatever it now draws. Take it from a
  `git archive` of the base commit, as the header of that file says.

## Arkiv page phase — desktop: traps (2026-09-24)

* **`.hbars` IS A GRID UNDER THE ARKIV SKIN, NOT A LIST.** app.css draws
  `.hbars` as a flex column; arkiv.css makes it hbars' three-column grid
  (label, bar, value) with each `.hb` a subgrid row. #insights used
  `el('div', 'hbars')` as the container of its ranked rows, and under the
  skin they fell into the grid three to a line. Anything that is not a `.hb`
  row needs its own container class (#insights' is `.insight-list`).
* **A shared column in hbars is sized by its widest entry, in every row.**
  Under the skin `.hb` is a subgrid, so a sentence in one row's value slot
  (#insights' "No cost model exists for these kinds") widens the value
  column for all of them and squeezes every bar to a stub at 390px. Give
  such a sentence a max width.
* **The old skin is held byte for byte by `test/arkiv_classic_frozen`.** A
  page converted under `contract()` must leave the classic branch's output
  untouched, INCLUDING a truth defect found there: fix it under the contract
  and name it, or ask the lead for a both-skins commit that re-records the
  fixture (the test's header says how). A mock change that alters what an
  old page renders fails it too — re-record from the base tree, never from
  the working tree.
* **RE-INDENTING CODE THAT HOLDS A MULTI-LINE TEMPLATE LITERAL CHANGES THE
  DOM.** The whitespace between the backticks is part of the string. Moving
  #analyst's card builder into a shared function and dedenting it by two
  spaces changed every card's `innerHTML` in the old skin by whitespace text
  nodes alone — invisible on screen, and exactly what
  `test/arkiv_classic_frozen` exists to catch (it failed four routes). When a
  block moves, move its template literals byte for byte.

* **A PRUNED COLUMN'S REASON IS READ UNDER ONE TABLE, NOT THE WINDOW.**
  `tableFrom` drops a column that declares `absent` when every row of THAT
  table lacks it, and prints the reason under it. #unit's ranked lists are
  four tables over one window: the bottom ten drivers had no measured hours
  while 100 people did, and the reason — written about the window, "not
  collected for anyone" — was false under that list. Write an `absent`
  reason that is true of any subset the column can be shown for.

* **`tableFrom` RE-ORDERS THE CALLER'S ARRAY IN PLACE.** A sort writes the new
  order back onto the array the page passed (so row handlers index the rows
  on screen). Anything else the page later draws from that same array sees
  the reader's sort order, not the server's. Copy it first if the order
  matters elsewhere.
* **A verdict's figure is chosen at run time, so it can equal a tile's.**
  #revenue's verdict is a dark-booking count on one window and the accounted
  total on another; #playbook's is the measured total or the action count.
  Pass the figure given to `verdict()` through `notRepeated()` (ruling 7)
  rather than choosing a hero that is only right on today's data.

* **`.leak` IS `flex:1 1 132px` IN app.css.** In the row flow it was built for
  that is a width; turned into a column (#corporate/leakage's ranked list) it
  is a 132px HEIGHT. A reused flex item needs `flex:none` in its new flow.
* **stackedBar folds a segment under 1.5% into "Other (n)".** Where the small
  segment is the one the chart is about (#corporate's booked-ahead share, 2
  of 719), the fold draws the subject without its name. Use named bars.

* **The ledger pages were in no route list.** `test/routes_list.mjs` (and so
  smoke_views, render-audit and the golden test) walked none of #opening,
  #salary, #advances, #charging, #policy, #deposits or #import-sheet. The
  golden test now holds them through its `EXTRA` list; a new page the lists
  do not name needs adding there before "the old skin is unchanged" means
  anything for it.
* **The credential banner moves every page's fold.** On the mock it is 332px
  tall, on production two credentials' worth; a check that a form is "above
  the fold" measures the banner, not the page. Measure the page's own
  geometry (one row of tiles, the form directly under the band).

* **`/api/ledger/entries` read only `from`/`to` until 2026-09-24.** A page
  that called it through `qAll()` sent `period=month` and got the whole
  record back, silently. It resolves named periods now (S5). A new route
  that takes a window should take it through `api/window.js`, never by
  reading `from`/`to` alone — the client sends a period name by design.

* **A bar marked after drawing is marked by position, and position is not
  the row.** gapBars draws NO bar for a day nothing reported (a hole is
  never a nought), so on #finance 31 rows drew 29 bars; the first draft
  hatched the open week by walking the SVG's bars beside the rows, and
  would have hatched the wrong days. Ask the datum (`hatchIf`, S6), never
  the index.
* **`test/type_scale.test.mjs` admits a token, a `clamp()` or an em as a
  font size — `min()` is a literal by its rule.** Prove a CSS change
  against the full suite, not only the test written for it.

* **`/api/finance/receipts` `first_seen` is the money register's last
  rebuild, not a document's arrival.** Measured on production 2026-09-24:
  230 of 230 rows this month share one stamp (08:45). Any page that prints
  "when it reached us" off this field prints the rebuild time. Test for one
  stamp across the rows before using it; keeping the true ingest time across
  rebuilds is a collector change.

* **`hbars(..., { signed: true })` prints the minus itself and passes
  `valueFmt` the MAGNITUDE.** A valueFmt that adds its own sign prints
  "−+AED 103.05" on every negative bar. Format the magnitude only.
* **The golden test holds only `routes_list.mjs` plus its EXTRA list.**
  #payouts was in neither, so its old skin was held by nothing until P19.
  Before converting a page, check it is in one of the two; if not, add it
  to EXTRA and record it from the base tree (`RECORD=1 PUBLIC_DIR=… ONLY=`).

* **On `/api/reconcile`, "has a delta" is not "comparable".** A row is
  reconciled only when `delta != null && !statement_partial && !period_cut`
  (api/reconcile_routes.js). September 2026 carries delta_pct +20.2% and is
  period_cut; February and March carry deltas and are statement_partial.
  Any "latest gap" or trend must filter with the endpoint's rule.
* **`statement_horizon` on `/api/reconcile` is an object, `{ days, from }`.**
  `String()` of it prints "[object Object]".

* **A driver handing cash to the fleet (`cash_deposit` in the ledger) is not
  cash BANKED.** No bank statement is read by this product. A "Cash banked"
  figure built from the hand-in record would be a reason that is not the
  true one; say what the hand-in record holds, and leave banked absent.
* **mockapi's `/api/settlement/receivables` counts more priced bookings
  than bookings** (84 against 180), so `total_trips - priced_trips` is
  negative there. Production is consistent (352 of 352). A page subtracting
  the two must guard, not print a negative count.

* **`/api/money/sources` lists no call of the kind Uber's headline is built
  on.** `/api/revenue` gives Uber the basis `statement`; the money-sources
  rows on production this month are of kinds fare, component, payout and
  ledger only. A page saying the headline is "built from" or "chosen from"
  the listed calls is saying something the rows do not support.
* **`hbars` draws its "added / deducted" legend whenever a value is
  negative**, even when `colorFor` makes the colour mean something else.
  Pass `legend` whenever colour carries a different meaning.

* **`/api/trips/daily`'s `sources_silent` is not "no data".** A day one
  source was silent on still carries every other source's bookings, in the
  daily row and in `/api/trips/heatmap`. Only `uncollected` takes a day out
  of a per-day denominator.

* **`.vdct-fig` holds the verdict's figure AND its unit and meta.** The
  figure alone is `.vdct-fig > b`. A test comparing tile values with
  `.vdct-fig`'s text can never find a match and passes whatever the page
  does.

* **`/api/trip`'s `telemetry` mixes three kinds of row.** FMS fixes carry a
  seat COUNT in `seat_count` (occupied at 1 or more) and a null
  `seat_occupied`; CABMAN DT fixes carry `seat_occupied`; and Uber's
  driver-status rows arrive as fixes too — `source: 'uber'`, status
  "ONLINE", no position, no speed, no seat. A page reading `seat_occupied`
  alone calls every FMS fix unread; a page treating every row as a tracker
  fix explains Uber's missing speed with the tracker's rule. FMS and CABMAN
  send a speed only while the vehicle moves.
* **`/api/trip`'s `segments` are one row per PROVIDER's reading.** FMS live
  and FMS trip each report the same occupied interval, so the row count is
  not a ride count.
* **`segSourceLabel` takes a segment ROW, not a source key.** Given a
  string it prints "provider not recorded". A fix's feed is a plain key and
  is named with `sourceLabel`, as the fixes table's Feed column does.
* **`trip_money` on `/api/trip` is Uber's payments report only**
  (`raw.uber_payments`, api/trip_routes.js). Every other channel reports a
  price and no breakdown, so its absence there is not "no row in the
  payments report".
* **`test/trip_raw_redaction` slices `trip.js` from "What the provider
  actually sent" to the END of the file** and asserts no `panel(` in that
  slice. Helpers appended at the module end read as a new panel inside the
  raw block; put them above `renderTrip` (declarations hoist).

* **Ruling 2 cannot be checked in the source.** A whole-dirham amount hides
  in a string literal (a worked example in a caption), in a unit appended
  to fmt() ("116 AED"), or in a histogram caption — none of them a money()
  call. Scan the RENDERED text of the page, titles and SVG `<title>`s
  included, for "AED" and a number with no fils: `test/arkiv_fils.test.mjs`
  does it for every converted page against the mock. A page converted
  after it belongs in its ROUTES list.

* **The #drivers directory's licence tile IS the verdict on the expired
  branch.** driversVerdict's figure is the expired count there, so under
  ruling 7 the tile folds into the statement; a test that looks for a
  "Licence expired" tile on the mock (2 expired) will not find one.

* **`/api/driver/standing`'s trips value and `/api/driver/kpis`'s trips are
  two counts.** On the mock they differ (268 against 251); a gap printed
  under the kpis tile must be computed from the kpis figure, with the
  standing supplying only the median and percentile.
* **`test/driver_standing.test.mjs` pins `const tone = sn.tied ? '--s1'` in
  driver.js.** A skin-dependent fill has to be a second variable, not a
  rewrite of that expression.

* **`/api/driver/shift` is the expensive read on production, and it can
  stall the whole API.** Three concurrent loads of #driver/activity for the
  busiest driver (6,925 trips on record) held it for 480 s, and for several
  minutes nothing else on the API answered (a one-row /api/trips/list timed
  out at 20 s; the droplet is basic-xxs). The same call for a lighter
  driver answered in 3.4 s once the queue drained. Screenshot driver pages
  one load at a time (`CONC=1`), and not for the fleet's busiest person.

* **`stackedBar`'s share labels take their ink from `--on-cat-N`,
  measured for the categorical slots.** A `colorFor` returning `--seq-N`
  gets a label ink computed for a different fill, and prints dark on dark.
  Under Arkiv the categorical slots already ARE the achromatic ramp; for a
  non-channel composition, pass no `colorFor`.

* **A tile's sub-line is not always its reason.** bandTiles() turns a bare
  dash into an absence whose reason is the sub-line unless the caller names
  one. On #driver/money two sub-lines are DEFINITIONS ("tolls, fines,
  damage"); the true reason is /api/ledger/exposure's
  `owes.books_absent_reason`. Read every sub-line of a converted row before
  trusting it as a reason.

* **`notRepeated()` folds the FIRST tile whose value equals the verdict's
  figure.** Where several tiles can share a value it folds the wrong one: on
  the #roster mock "1" is the idle, the never-driven and the stopped count at
  once, and the fold took "Able to earn, earning nothing" out of a band whose
  verdict was about the stopped. On a page where that can happen, fold the
  tile the verdict IS by its label; and where the figure is a sum no tile
  prints (#roster's "not earning"), fold nothing.

* **A chart drawn into a host that is not on the page yet redraws itself
  once it is laid out — and a redraw clears its host.** `whenLaidOut` in
  charts.js re-runs the helper when a host narrower than 240px grows, and
  every helper starts with `host.innerHTML = ''`. So a caption or table
  appended into the SAME host after the call vanishes a frame later (the
  #roster standings' counts did; the test saw an empty caption list). Draw a
  chart into its own box whenever anything else goes in that body.

* **`/api/same-person` is heavy on production too.** Eight concurrent loads
  of #same-person (four in the old skin, which renders all 365 answered
  cards) left it answering in 38 s and /api/kpis timing out at 20 s for a
  couple of minutes. Screenshot it one load at a time (`CONC=1`), like
  #driver/activity.

* **`glance()` always crowns a hero, and a glance host is a grid.** A band with a second row of tiles (#vehicles' register) cannot build that row with a second `glance()` call. Each call makes its first tile a hero, so the page drew two. Build the row with `kpiTiles(…map(t => ({ ...t, glance: true, hero: false })))` in a `.kpis.glance` of its own, and place it with `tilesHost.after(…)`. Do not append it into the tiles host: anything appended there becomes one more grid cell, and glance() then overwrites the caption.

* **`/api/vehicle/daily`'s `revenue` is every booking's fare on every channel.** It is `sum(price) FILTER (WHERE has_fare)`, Uber included, so it is k.revenue's basis. It is neither Money in (payout-basis channels by their payout) nor the Fares tile's `accounted_fares` (fare-basis channels only). On one production car that was AED 24,064.90 against AED 15,375.18 and AED 932.00. A chart of it must say which it is. Separately, a 00 band's hero spans two of the six glance columns, so a first row carries five tiles, not six.

* **`/api/unauthorized/attributed` takes ~30 s on production** (29.0 s and 32.1 s cache-busted on 2026-09-24). A page must never await it with the rest. #unauthorized fetches it alongside, draws the table on custody first, and adds the rung-and-name column when it lands. #segments already awaits it with /api/segments. That is a known cost of that page and was not changed here.
* **A chart drawn into a box of its own leaves the panel's `loading()` skeleton behind** unless the panel body is cleared first. The chart helpers clear their own host, not its parent. The first #unauthorized draft kept two skeletons for good, and `bin`-style shooting waited 120 s for them. `pagephase/skelsweep.mjs` (scratch) sweeps every arkiv route on the mock for this.

* **`/api/unauthorized/attributed` → `distribution.by_tier` names its rung `key`, not `tier`, and its `km` is a numeric string** (`{"key":"last_trip","n":625,"km":"9137.7","segments":640}` on production). A test that reads the same wrong field as the page passes on zeros. Require a non-zero value, or a sum that meets another figure, before trusting the match.
* **`/api/segments` rows are the newest and capped** (`truncated`, `total`). Anything counted off them about age, such as "before the status-feed history began", is a floor and must say so.

* **A ruling-7 fold must go by LABEL on #live.** In the mock, the one stale car and the one car silent over a day are both "1": two different measures that happen to agree. A value-equality fold (or test) would take the wrong tile. This is the same trap as the roster fold (P50), met again.

* **#map's live view waits on `/api/map/days` before `/api/live`, and on production the markers land ~20 s after load** (/api/live answered in 3.7 s on its own). Shooting it with the usual few-second wait gives an empty map in both skins, so shoot it at 25 s. Separately, the mock's `/api/map/journey` points carry no `source`; production's do (api/server.js). A test of feed colours on replay must supply one.

* **FMS files its refused windows as "refused: <endpoint> failed"**, which carries no reason (81 of 236 refusals on production, 2026-09-24). A reason class read from provider wording must say "refused, with no reason given" for it, never file it under a guessed cause. Uber's rate limit reads "rate-limited, will retry next run", and Bolt's short read reads "collected N of M declared".

* **Bolt refuses with a 200 whose body is `{code, error_hint, message}`** (ecosine:getDrivers on production, 2026-09-24, 0 records). providers.js `answered()` recognises error-only bodies by the key list `error|message|fault|status|code`, which misses `error_hint`, so the surface is counted as answering. A probe count of "answering" that trusts the status code alone reads a Bolt refusal as a success.

### Trap: `hbars` prints a zero as a literal "0", whatever `valueFmt` says (2026-09-24)

`charts.js` hbars renders the value slot as `${v === 0 ? '0' : valueFmt(...)}`, so a `valueFmt` that returns `''` for zero does nothing. A row whose zero means "not applicable" still prints "0" beside its words. On #settings, an expired key read "0 expired 28 d ago". The page rewrites that row's `.v` after drawing, row for row against the data it passed. The shared chart was not taught a special case, because a true zero printing "0" is right everywhere else.

### Trap: a requestAnimationFrame timestamp can be EARLIER than performance.now() at the call (2026-09-24)

`requestAnimationFrame(cb)` hands `cb` the time the frame STARTED. Code that reads `t0 = performance.now()` and then computes `(now − t0) / dur` in the callback can see a negative progress on the first frame. Under load the gap measured about 106 ms. Clamp progress to [0, 1], not just at 1. app.js countUp() did not, and a KPI briefly printed a negative figure ("-176" for 289). A stalled frame can hold that figure for hundreds of milliseconds, so a DOM read that waits for "two equal reads" can accept it. `test/countup_clock.test.mjs` shifts the frame clock by 150 ms to make the case certain rather than load-dependent.

## What each platform calls the fleets — measured 2026-09-26

Gathered for the fleet-naming design (docs/ULM-DESIGN.md §3), where the fleet's
display name is derived from these, never typed.

| platform | Ecosine | Egari | where it comes from |
|---|---|---|---|
| Uber | "ECOSINE TRANSPORTS" | "Egari Luxury Cars Transport LLC" | `/v1/vehicle-suppliers/orgs` → `name`; called on paste (src/credcheck.js:450-473), not stored |
| Yango | "ECOSINE TRANSPORTS LLC" | no park | console `parks/users/profile` (api/probe.js:2299); 403 since 2026-09-06 |
| CABMAN | "Ecosine Transports LLC" | no interface | `CompanyName` on every vehicle in `telemetry_snapshot.raw`; never read into a column |
| Bolt fleet-integration | company 142868, no name | company 142897, no name | `getCompanies` answers 404; ids are literals in src/config.js:175-178 |
| Bolt fleet-owner portal | — | — | `getCompanyDetails` / `getProfile` never called |
| FMS | — | — | `GetVehicleList` → `ClientName` never called; nothing name-like in its raw snapshot |
| Hotel channel | no name | — | `x-domain` only; hard-wired to Ecosine (src/config.js:163) |

The common part across Ecosine's three names is "Ecosine Transports" once the
legal form is dropped. Egari is named by one platform only.

### Trap this adds

- **CABMAN's Ecosine interface carries a second company's vehicles.** In the
  week to 2026-09-26, `/api/schema/raw-values?table=telemetry_snapshot&platform=cabman&key=CompanyName`
  returned two values:
  - "Ecosine Transports LLC" on 25,183 snapshots;
  - "Sahalat" on 64.

  Every snapshot is filed as Ecosine, because the interface is configured to
  that fleet (src/config.js:70). Two consequences:
  - Anything that counts CABMAN cars as Ecosine's counts Sahalat's too.
  - A fleet name taken from CABMAN has to be read per vehicle, from linked
    vehicles only.

### Fleets named from the platforms — built 2026-09-28

- **Discovery** (`src/sources/discovery.js`, run by the collector ten
  minutes after it starts and nightly at 02:35; `node src/index.js discover`
  by hand) records every account each platform reports in
  `platform_account` (sql/schema_v87.sql) with the name it gives, and
  derives each fleet's brand from its linked accounts (`src/fleet_names.js`):
  Ecosine's three names give "Ecosine", Egari's one gives "Egari", "Sahalat"
  stays "Sahalat". About a dozen read calls a night; CABMAN costs none (it is
  read from our own stored snapshots, by id watermark, 200k ids a slice).
- **Not measured yet:** the response shapes of the Yango park profile, Bolt
  `getCompanyDetails`/`getProfile` and FMS `GetVehicleList`. The extractors
  read only a park- or company-shaped field and otherwise record "no field
  read as a name (top-level keys: …)"; the first production run says which.
- **All-time CABMAN CompanyNames** on the Ecosine interface
  (docs/audit/verdicts-2026-09-05.json): Ecosine Transports LLC, Sahalat,
  Star Skyline Luxury Transport LLC, VOLYA LIMOUSINE SERVICES L.L.C. — so the
  interface carries more than one company, and each waits for an Owner to
  link it rather than being filed as Ecosine's.
- **Trap: a fleet's name reaches the pages only when the platforms gave it
  or an admin chose it.** `fleet.name` holds the name schema.sql typed until
  the first discovery run, and "Unnamed fleet — …" when no linked account
  names the fleet. Neither is printed in a masthead: `/api/auth/me` sends
  `name: null` for them and the pages fall back to the fleet's own id
  (api/access/service.js `allFleets`, api/public/access.js `fleetLabel`).
- **A link records ownership; it moves no stored rows.** Collectors still
  file rows by src/config.js; rows already filed under the wrong fleet (the
  Sahalat snapshots) are listed on #fleet-names/accounts, not moved.


## SMSala (SMS) — measured 2026-09-28

An SMS gateway, not a data source. It sends a staff member's reset code (one
per 5 minutes, 3 tries, 10 minutes' life — the operator: "simply reset code")
and the two driver messages below ("Driver messages by SMS"). src/smsala.js is
the only file that calls it. The token is `SMSALA_API_TOKEN`, a SECRET
environment variable on both DigitalOcean services, never in the repo.

- **Base URL** `https://api2.smsala.com`. Reference: the vendor's PDF
  (smsala.com/wp-content/uploads/api-integration-documentation-for-smsala.pdf).
  Every call carries `apiToken` (query string on GET, a body field on POST).
- **The account has an IP allowlist.** Until the operator added an entry, every
  call answered HTTP 200 with `{"IsSuccess":false,"ErrorCode":43,
  "ErrorDescription":"IpAddress Not Allowed"}` — a 200, so a caller that
  checks only the status sees success. The sandbox's egress is a pool
  (160.79.106.128, .137, .142 seen in ten minutes) and the App Platform app has
  no dedicated egress IP, so an allowlist of specific addresses cannot hold;
  the operator added `0.0.0.0`, after which calls from the pool succeeded.
- **`GET /sender/List`** lists sender IDs. On 2026-09-28 only `VOLT` and
  `AD-VOLT` were **Approved**; `ECOSINE` (Transactional, OTP),
  `AD-Ecosine` (Promotional) and `PowerDrive` (OTP) had been **Requested**
  since 2025-02-04 and never approved — and yet `ECOSINE` DELIVERS: a type-3
  OTP sent from it at 11:08:56Z was "Delivered" at 11:08:59Z, and the
  portal's own Send form offers ECOSINE, AD-ECOSINE, AD-VOLT, VOLT and
  POWERDRIVE. `/sender/List`'s status is not a verdict on whether a sender
  can send; a real send and its delivery report are. The sender is a
  setting, not a literal — `ECOSINE` by the operator's choice.
- **`POST /SendSmsV2` takes a JSON ARRAY, even for one message.** A single
  object is a 400 whose body is a .NET deserialiser error ("requires a JSON
  array"). Fields: `messageType` "1" promotional / "2" transactional / "3"
  OTP; `messageEncoding` "0" default (8 = UCS2 for Arabic);
  `destinationAddress` as `9715XXXXXXXX` (country code, no plus);
  `sourceAddress` the sender; `messageText`; optional `userReferenceId`,
  `callBackUrl`. Answer: an array of `{MessageId, OperationCode:0,
  Status:"Success", Remarks:"Message Submitted", …}`.
- **`MessageId` is a 19-digit integer** (`2026092810584614800`) — above
  2^53, so `JSON.parse` in Node silently rounds it. Read it as text (or from
  the raw body) before it is stored or used to look up a delivery report.
- **`GET /Dlr/GetDetails?messageId=`** answers `DlrStatus` as a WORD
  ("Delivered"), not the numeric code the PDF lists, with `SentDateTime`
  (UTC, measured: submitted 10:58:46Z, "2026-09-28T10:58:48"),
  `MessageParts`, `CustomerCost` (0.095 for one 75-character OTP part) and
  `TextReceived` — the full message text, so a delivery report of a sign-in
  code carries the code: never log it. Two of eight polls ten seconds apart
  came back with an empty body; retry rather than read absence as failure.
- **Delivered in two to three seconds** to a UAE mobile as type 3 (OTP),
  from `VOLT` and from `ECOSINE`.

## Driver messages by SMS — built 2026-09-28

Two texts, both asked for in the operator's own words (src/driver_sms.js;
the Messages page, `#messages`; switches in Access → Settings):

- **05:00 Dubai, cash to deposit:** "Please deposit AED X of cash you
  received yesterday. Talk to your supervisor on WhatsApp."
- **A journey with no booking:** "Please Register your trip from X to Y -
  z km with your supervisor - ADMIN." — a request to register it, never the
  word "unauthorized" (the operator: "NOT that it was unauthorized").

Every decision is one row in `sms_outbox` (sql/schema_v88.sql), sent or held,
with a unique `dedupe_key`, so every run is safe to repeat. What was measured
on production before the rules were written (read-only, 2026-09-28):

- **The cash figure.** `trip_cash` (sql/schema_v80.sql) is the one
  definition: Uber's own `cash_collected` where the payments report has it,
  the fare elsewhere. On 2026-09-27 the 73 Uber cash trips had fares of
  4,446.67 and cash collected of 5,001.96 — **11.1% above the fare, on 73 of
  73 trips** (62 differ by 5.00 + n×4.20: a booking fee plus toll gates). The
  driver holds what the rider handed over, so the message uses cash_collected.
  `/api/driver/register` for the same day agreed with the trip-level sum for
  every person.
- **When yesterday is complete.** Uber prices trips only on the catch-up
  (21:00 UTC = 01:00 Dubai) and the Sunday backfill; on the day measured the
  catch-up finished at 01:18 Dubai. Weekdays were not observable (the running
  week can be throttled). So the run asks every 15 minutes from 05:00 and
  sends the moment (a) every fleet with Uber cash yesterday has an ok
  catch-up that finished after the day ended and (b) no Uber cash trip is
  without Uber's figure; at 09:00 it gives up for the day and says so.
- **Placing the money on a person.** All 53 of yesterday's cash accounts sat
  on the spine as 49 people (4 with two accounts). 5 accounts belonged to the
  identity register's PENDING pairs — hence `HELD_IDS` below.
- **The phone number.** No code designated an authoritative phone. Over the 7
  days 2026-09-21..27, 113 people had a trip: 109 have a number, all valid
  9715… mobiles; **29 have more than one different number** (24 two, 5
  three); 6 numbers are each on two people. HR and Uber disagree on the same
  account 29 times in 112. The operator's ruling: **Uber's number wins, HR's
  second.** Held, never guessed: two different Uber numbers (or two HR ones),
  no number, a number also on another person's record or on an HR employee
  matched to nobody, and any account in a REFUSED or PENDING pair of
  `api/identity_map.js` — REFUSED #1's spine person holds a Yango account
  whose number is the OTHER man's.
- **Who a journey is pinned on.** Nothing is stored: the attribution ladder
  runs at read time (api/unauthorized_attribution.js). Last 8 days, 274 rides
  counted once: bracketed 35, last_trip 150 (110 within 24.9 h), sole
  custodian 53, ambiguous 28, unknown 8. The operator chose the STRICT filter:
  exactly one candidate on bracketed, sole-custodian, or last-trip ≤ 24.9 h
  (`FRESH_BAND_MIN` 1494); 2 km or more; no booking within 30 minutes;
  both ends with a readable place name; no clock skew; not a CABMAN reading on
  a car carrying both trackers; every booking channel the car used in 14 days
  collected for its fleet after the journey; at most 3 per person per day.
- **Place names.** No geocoder; the 0.005° grid names cells from past trip
  addresses. Of 548 ends: 317 neighbourhood names, 102 street codes
  (`93 D65`, `16 9 St`), 76 road names, 30 comma-joined strings.
  `readablePlace()` takes the first comma part and refuses a name that does
  not start with a letter.
- **Backlog.** 1,221 unauthorized rides were on file (2026-08-21 onwards).
  `sms_state.trip_since` is set when schema_v88 is applied and only journeys
  that END after it are ever texted, so go-live texts nobody about August.
- **Night.** 78 of 274 (28%) verdicts first appear between 23:00 and 07:00.
  Found then, a trip message is queued with `not_before` = the next 07:00,
  and the 07:00 flush re-reads the journey first: if a later pass found the
  booking, it is held as `no_longer_unauthorized` instead of sent.
- **Cost.** 0.095 per part; all 266 fully-named messages measured were
  GSM-7 at 90–144 characters, one part each.

**Two rulings on 2026-09-29, after the first morning.** The first 05:00 run
(for 28 September) decided 61 drivers: 27 texted, 34 held — **29 of them
`channel_not_collected`**. That hold fired if ANY channel the driver had
worked in the last 30 days failed to collect after the day ended, and Bolt
for Ecosine had failed all night, so drivers with perfectly countable Uber
cash got nothing. The operator: "send even if bolt doesn't work. At least uber
is there. write Uber as well in case you want to be clear." Now:

- the amount is built **per channel**. A channel is left out of it — and only
  it — when it did not collect for that fleet after the day ended, when one of
  the driver's cash trips on it has no amount yet, or when it is a hotel
  account matched by name. The rest is sent;
- the message **names the channels it covers**: "Please deposit AED 110.50 of
  Uber cash you received yesterday. Talk to your supervisor on WhatsApp.",
  "…of Uber and Yango cash…". Always named, so the words never mean
  different things on different mornings;
- a driver is held only when nothing certain is left (all their cash on
  channels left out), with that channel's reason;
- the outbox row records `channels` and `left_out` (platform, fleets, trips,
  AED seen, why), and the Messages page prints what each message left out.

Over the same hours the trip run held several journeys as `last_trip_stale`.
The operator, over that row: "this is fine. We send to the last driver of the
vehicle. But keep 4 km minimum to send text." So a driver named by their last
Uber trip on the car is texted whatever that trip's age — within the
attribution ladder's own 21.97-day reach — and **nothing under 4 km** is
texted (it was 2 km). Messages held under the old reason keep it, worded as
held before 29 September.

The routes (`GET /api/sms/log`, `GET /api/sms/preview`) answer only a
signed-in person, whatever the sign-in mode: the research counted 13 CT
routes that already serve a phone to an anonymous caller in open mode, and
these two would have added every driver's number beside what they were told.

### Traps this added to the list

26, 27 and 28 in "Traps that have cost time more than once".

## The money workbook (Excel) — built 2026-09-28

`GET /api/export/money.xlsx` (api/money_export_routes.js, sheets in
api/money_workbook.js, the file format in src/xlsx_write.js), from an
"Excel ⤓" button beside the dates on every Money and Finance page with a date
range, on Drivers, and — as that driver's own file — on a driver's page. The
operator's rulings (2026-09-28): the reader is a SUPERVISOR CHASING CASH;
payouts and every-trip detail were left to us; "not measurable is not
acceptable" for cash on hand; anyone may download it ("it's operations");
plain numbers, no formulas.

Measured on production before it was built:

- **No hand-in, no starting count, no cash advance is recorded** —
  `driver_ledger` answered zero `cash_deposit`, `cash_opening` and
  `cash_advance` rows for 2024-01-01..2026-09-28. So the figure chased is the
  operator's own definition of cash taken (2026-09-22): cash trip amounts +
  cash advances − cash handed in, **over the chosen dates**. It is always a
  number. Until hand-ins are recorded on Money → Cash handed in, it equals
  every dirham taken, and the file's notes say exactly that.
- **The cash on a trip** is `trip_cash.cash_amount`: Uber's cash-collected
  where its payments report has arrived (11.1% above the fare on 73 of 73
  trips measured — booking fee and tolls), the fare otherwise. A cash trip
  with no amount yet is COUNTED in its own column ("Not priced yet") and
  named on the notes sheet, never added as 0.
- **The first download from production** (1..27 September, both fleets):
  2.2 MB in 6–8 s; 2,919 completed cash trips, AED 181,249.08, 108 drivers
  (105 with a mobile), every one valued — 2,524 on Uber's cash-collected
  figure, 395 on the fare. The cash page's 3,891 for the same dates is not
  the same count: it includes cancelled cash bookings, which put no cash in
  anybody's hand. Checked against the pages for the same dates: 12 payouts
  totalling AED 516,746.06 and 21,190 bookings with AED 1,165,365.94 in
  fares — identical to #payouts and to the daily trip CSV to the fils.
- **Payouts** exist only for Uber and Bolt (September: 3 Uber and 4 Bolt
  transfers per fleet). Yango publishes no transfer; the hotel channel has none
  collected. Listed by ARRIVAL date with the week an Uber wire pays for;
  Bolt does not state one.

What it does not do: it is not a balance from the beginning of time. Cash
taken before the first chosen date is outside the file, and the notes say to
choose earlier dates to bring it in. A year (366 days) is the longest range;
every booking is its own sheet only up to 31 days (the trip CSV streams any
length).

### Traps this added to the list

29 in "Traps that have cost time more than once".

## Yango's console cookie — why it "doesn't work all the time" (investigated 2026-09-29)

The operator uploaded a fresh "copy as cURL" from fleet.yango.com and asked
why the cookie keeps failing. Read-only investigation; no request was made
to Yango with it.

- **What the cookie is for.** One surface only: the weekly per-driver summary
  at `fleet.yango.com/api/reports-api/v2/summary/drivers/list`
  (src/sources/yango.js). Trips, roster, cars and the ledger come from the
  keyed `fleet-api.yango.tech`, which needs no cookie and is healthy
  (YANGO_API_KEY and YANGO_PARK_ID read `ok` on 2026-09-29).
- **What production shows.** `YANGO_CONSOLE` is `blocked`: HTTP 403 as an
  **HTML page** with the cookie, JSON 401 without it. Its last success was
  **2026-09-12 11:31Z**; it failed from 09-06, recovered for a while
  between 09-07 and 09-12, and has failed ever since. Per the API and worker logs, the paste saved at 09:19Z
  on 2026-09-29 was refused within seconds from the API container and again
  from the collector at 09:31.
- **Why re-pasting cannot fix it.** On 2026-09-22 the same session answered
  HTTP 200 from another network (yango.js, the measurement above the
  console headers) while production got the HTML 403. Every refusal from
  Yango's own API is JSON; this one is an edge's page, and it comes before
  the session is checked. The refusal is of production's network address
  (DigitalOcean, no dedicated egress IP, a new container on every deploy),
  not of the cookie. The 09-29 upload is the same account and park as the
  stored one, and its `Session_id`/`sessionid2` are stamped 2026-08-10 — the
  same login session production already held.
- **What the dashboard says that is not earned.** `YANGO_COOKIE` reads `ok`
  because "403 with the cookie, 401 without" shows only that the edge reacts
  to a cookie, not that the session is valid. The Settings hint for it says
  "Expires — re-paste", which sends the operator on an errand that cannot
  help. Runs that wrote thousands of rows from the keyed host are marked
  `error` because the console window failed (src/db.js logRun).
- **Volume.** About 1,000 refused console requests a week from production:
  every 30 minutes, the daily 30-day catch-up, the Sunday backfill (~210 in
  one burst), the daily probe and discovery, and the check on every paste.

What would settle the remaining question (whether Yandex refuses the
address, or a replayed browser jar from a non-browser client) is one pass
from the production collector with four variants — the request unchanged, a
junk session (the control for the `ok` row), only the session cookies, and
the paste's full browser headers — which needs the operator's approval.

### Traps this added to the list

31 in "Traps that have cost time more than once".

### What was changed (2026-09-29, the operator's "1 do it")

No live Yango request was made to test any of this; the four-variant probe
above was not approved and was not run.

- **Asked once a Dubai day.** src/sources/yango.js consoleGate: the console
  is asked at most once per Dubai day — or once more after a new session is
  saved on Settings — for the closed weeks holding no console row, newest
  first, stopping at the first refusal; up to 8 weeks on a day it answers.
  The gate is YANGO_CONSOLE's `checked_at`, so it survives redeploys. The
  cookie-free copy is gone. From about 1,000 refused requests a week to
  about 7. A run that skipped the console because it refused earlier that
  day is `partial` with "not asked — N closed weeks missing; …".
- **The daily probe and discovery.** src/probe.js asks trips and the ledger
  on fleet-api.yango.tech (where the collector reads them) instead of the
  console's abandoned v1 paths, and asks the weekly summary only if the
  collector has not asked today. Discovery skips the park-profile call on a
  day the console already refused and keeps the name the park last gave.
  sql/schema_v89.sql drops the probe row for the abandoned ledger path.
- **The panel.** Each console answer is read once (readConsoleAnswer):
  HTML page → YANGO_CONSOLE `blocked`, YANGO_COOKIE `unknown` ("not checked
  — Yandex's edge refused this server (address) before Yango read the
  session …"); JSON 401 or a sign-in redirect → both `expired`; JSON 403 →
  console `unentitled`; a 200 driver list → both `ok`, the only way the
  cookie turns green. The paste check (src/credcheck.js) shares the reading
  and stores an edge-refused paste as "saved, not tested". The banner's
  `blocked` errand no longer says the credential authenticates.
- **The address.** Each refused console answer is filed with the egress
  address it left from (src/egress.js — ipify, then checkip.amazonaws.com,
  cached per process), and the edge page's whole text is logged
  ("console refused at the edge", up to 4,000 characters) instead of the
  first 600 characters of markup.
- **Runs.** Yango runs that wrote key-host rows are `partial`, not `error`
  (trap 33); a run whose trips failed is still `error`.
- **The Settings hint** for YANGO_COOKIE now says what it is used for and
  that re-pasting cannot help while the edge refuses this server.

## Yango's weekly summary, rebuilt from the API key (2026-09-29, the operator's "2. OK")

The console's weekly per-driver summary stops at the week ending 2026-09-06
(855 driver-weeks from 2026-05-11). Everything in it except online time is
in what fleet-api.yango.tech already delivers: completed trips and their
mileage (`trip`), and cash, cashless and the platform's fees per driver
(`ledger_entry`, v2, `driver_profile_id`). src/yango_rebuild.js rebuilds
it on Dubai Monday-to-Sunday weeks; the ledger's groups are read through
the collector's own LEDGER_GROUPS (cash_collected → cash; card, corporate,
promotions, other earnings and tips → cashless; platform and partner fees
and mandatory taxes → commission). Earnings are net, as the console row's
are.

**Online hours cannot be rebuilt.** Yango publishes online time only in the
console summary. A rebuilt row has `hours_online` NULL and carries the reason
in `raw.hours_online_absent`. Pages that divide money by online hours
(economics "AED per hour online") already divide every channel's money by
Yango's hours alone. Once rebuilt rows are written, a window that mixes
console weeks and rebuilt weeks adds Yango money with no Yango hours for the
rebuilt part, so that rate runs HIGH over such a window; over rebuilt weeks
alone it is absent. Not fixed with the rebuild — recorded here so the next
person to touch that rate knows.

**Measured on production, 2026-09-29** (`/api/probe/yango/weekly-rebuild`,
2026-05-11 to 2026-09-21; the console's weeks are **112 driver-weeks over 17
weeks** — the "855" quoted earlier in this file is /api/coverage's n for
Yango per-driver earnings, which is not a count of console weeks):

| figure | rule | driver-weeks agreeing |
|---|---|---|
| trips | completed key-host trips | 106 / 112 (94.6%) |
| cash | ledger `cash_collected` | 107 / 112 (95.5%) |
| cashless | ledger card, corporate, promotions, other earnings, tips | 106 / 112 (94.6%) |
| commission | ledger platform + partner fees, **without** the mandatory fee | 102 / 112 (91.1%) — with the fee, 63 (56.3%) |
| (trip fares by payment type) | — | cash 64 (57.1%), non-cash 85 (75.9%): the ledger, not the fare, is what the console summed |

15 of the 17 weeks agree exactly on trips and cash; the two that do not are
the console's first (05-11: 4 trips against 22) and last (08-31: 7 against
20). Three findings came with it:

- **The console's commission leaves the mandatory fee out** (AED −740 over
  the period), so the rebuild does too: `ledger_fees_only`.
- **Distance was never stored from the console.** Yango's field is
  `distance`, in metres; the mapper read `sum_distance`, so `distance_km` is
  NULL on every console row (3,088 km sat unread in `raw`). The mapper is
  fixed; the comparison reads `raw.distance`.
- **Every stored console row's `earnings` is the GROSS** (AED 18,229 =
  cash 6,318 + cashless 11,911), stored before the collector's net fix and
  never restated because the console stopped answering. Rebuilt rows are
  net, as the column is defined. **Restated by sql/schema_v92.sql** at the
  operator's word ("yes correct them", 2026-09-29): each console row's
  earnings recomputed from its own raw cash + cashless + commission where the
  stored figure is still exactly the gross, lowering Yango's May–September
  earnings by the AED 4,053.09 commission, and its distance filled from
  Yango's `distance`. Rebuilt rows are never touched; a replay is a no-op.

  **Measured on production after deploy 59b00cea, 2026-09-29 13:14Z.** The
  112 weekly rows moved by exactly the amount stated: the console's weekly
  earnings in `/api/probe/yango/weekly-rebuild` went from 18,229.00 to
  14,175.91, and the rebuild's agreement with them on earnings rose from
  43.8% to 90.2% of driver-weeks. **v92 also reached rows beyond those
  weeks** (trap 35): the console had been asked over 4-day windows (22 rows,
  starting 18–21 August) and 31-day windows (starting 23–24 July) with the
  same fields, and v92's condition matches any row whose earnings were
  still exactly the gross, whatever its length. The 4-day rows now total
  1,112.37 = raw cash 303.00 + cashless 1,175.70 − commission 366.33; how
  the 199.81 below splits between them and the 31-day rows cannot be read
  from outside the database, because no earlier snapshot of those windows
  was taken. Yango earnings as every page sums them
  (`/api/coverage`, `driver_payout_day`) went from **18,680.82 to
  14,715.59 (−3,965.23)**: −3,765.42 from the weeks, which is 4,053.09 less
  the 287.67 falling on 18–24 August where each driver-day belongs to a
  4-day row, and −199.81 from the older windows on the days they are the
  finest. The shadowing measures to the fils: the weekly money on those
  days is 961.91 × 6/7 + 889.68 × 1/7 = 951.59, exactly the gap between the
  weekly rows' 15,067.80 and their 14,116.21 in the per-day table.

Writing went on (`REBUILD_WRITES = true`) in the commit that recorded this.

**Checked before written.** `GET /api/probe/yango/weekly-rebuild` puts the
rebuild beside every console week (default: from the first console week to
the last closed week) and reports, per figure and per candidate formula, how
many driver-weeks agree, with totals and a few examples — database only, no
provider call, no driver id or name in the answer. The collector writes
rebuilt rows only when `REBUILD_WRITES` in src/yango_rebuild.js is on, which
it is NOT in the commit that introduced it: it goes on in a commit of its
own, with the production comparison recorded here (above). Rebuilt rows are only
written for closed weeks with no console row and inside the ledger's
history, carry `raw.rebuilt_from = 'fleet-api.yango.tech'`, and are deleted
for a week the moment the console delivers that week.

## Yango cut to its main functions — 2026-10-11/12

The operator, 2026-10-12: "yango is still messing up", with a fresh "copy as
cURL" from fleet.yango.com (a `cars-catalog` GET carrying a session for
`muzammil16075`, `Session_id` stamped 2026-10-12 03:50Z). Measured that
morning, read-only:

**What production showed.** Every Yango run since at least 2026-10-11
21:24Z is `error` with three refusals: `trips: /v1/parks/orders/list
refused: HTTP 403 — Method not allowed`, `ledger: /v2/parks/transactions/list
refused: HTTP 429 — Limit exceeded.`, and the console blocked at the edge as
before. The banner said YANGO_API_KEY had "stopped working and has to be
replaced". The last Yango trip held was booked 2026-10-11 02:07Z; ledger and
Yango earnings stop at 2026-10-11. /api/probe/yango/keyapi, live: the same
key and client id answered driver-profiles 200 (146) and cars 200 (104), and
orders/list 403 `{"code":"403","message":"Method not allowed"}`.

**What the console said, with the operator's session, from this sandbox**
(not production's address — production's is still refused at the edge):

- The session is good: the console answered JSON, not the edge's page.
- `POST /api/reports-api/v2/summary/drivers/list` (the weekly summary) →
  403 `{"code":"no_permissions","message":"No permissions"}` — Yango's API,
  after reading the session.
- `GET /api/fleet/ui/v1/parks/users/profile`: the account is
  `is_superuser: true` with 495 permissions, and **none** of
  `report_summary_view`, `report_orders_view`, `report_transactions_view`,
  `report_quality_view`, nor any orders grant; `report_payouts_view`,
  driver, car and payout grants are all there.
- `POST /api/fleet/uapi-keys/v1/list` + `GET /api/fleet/uapi-keys/v1/key`:
  the park has four API keys (ids 43431296, 473163, 465912, 465911; the
  newest edited 2026-08-29), and **every one** still lists
  `fleet-api:v1-parks-orders-list:POST`, `fleet-api:v2-parks-transactions-
  list:POST`, driver-profiles, cars and
  `fleet-api:v2-parks-contractors-supply-hours:GET`. Nobody at the park
  changed a key.
- `GET /api/fleet/offers/v2/agreements`: taxi terms and taxi marketing
  terms signed (only the delivery ones are not — irrelevant to a taxi
  park), so no unsigned agreement is holding anything back.
- `POST /api/fleet/notifications/v3/notifications/fetch` (what the console
  polls every 5 minutes): one notice, created **2026-10-11 20:53:32Z** —
  **"Only main functions of the fleetroom are available at the moment.
  We’re already working on it."**

**So:** Yango is running the park in a reduced mode — orders, reports and
the transaction list switched off for it, everything else up. Not the key,
not the cookie, not anything on this side; re-pasting either changes
nothing. The orders gap backfills on its own once Yango restores them: the
half-hourly run asks 3 days back and the nightly catch-up 30.

**What was changed.** The banner was giving a reason that is not the true
one (trap 48): a 403 other than Yango's own bad-key wording is now
`unentitled` ("authenticates and is refused what it asks for … a permission
to grant rather than a secret to replace"), with the detail line saying a
new key changes nothing. The `unentitled` wording on the page and in the
headline now reads "company, park or method" — it was written for Bolt's
company refusal and did not cover a refused method.

**A lead, not built:** `fleet-api:v2-parks-contractors-supply-hours:GET`
("Get contractor time online") is grantable and on all four keys. The
weekly rebuild (above) has no online hours because only the console summary
carried them; this method may. Not asked, not measured.

## Who is a hotel driver — measured 2026-10-12

Asked for a report of the 45 lowest earners "who don't mostly work in
hotels". Measured over 12 Sep – 11 Oct 2026 from production (read-only):

- **The split is clean.** Of the 117 people with a trip, 2 drove only for
  the hotel channel, 12 did 81–100% of their trips there, and every other
  driver did **19% or less** (most 0–3%). "Mostly hotel" (over half the
  trips) and any threshold between 20% and 80% pick the same 14 people.
- **`/api/drivers/directory`'s `platforms` is not the window.** It lists
  every channel a person has ever driven; KASHAN MALIK, M MAEN M ALAA
  SHEKFA, Kazi Fuad Ahmed and others list Uber and Bolt and were 100% hotel
  in the window. The in-window share is `/api/driver/mix` (platform counts),
  which agreed with the directory's trip totals for every person.
- **One person on two directory rows.** Binu Abdul Rehman Kunju appears as
  a Bolt row (1 trip) and an Uber row (11 trips); `/api/driver/kpis` and
  `/api/driver/mix`, addressed by either account, resolve both to one
  person (12 trips, AED 298.29). Anything built from the directory must
  count a person once — key on the per-person answer, not the row.
- **The report's basis:** earnings = fares (`revenue`, before commission,
  every channel — the daily report's basis); cash % =
  `kpis.cash_bookings / kpis.trips` (`trip_ext.driver_holds_cash`). The
  middle of the 103 non-hotel drivers: AED 13,209 over 30 days, AED 490 a
  day worked, 28 days, 19% of trips in cash. The 45th and 46th were AED
  61.39 apart.

## The daily report email — built 2026-09-29

The operator: every morning at 07:00, yesterday's drivers' performance, cash
trips, total revenue, active cars, cars that earned, drivers who earned and
the average per driver and per car, styled as Arkiv, to three addresses; an
admin adds more after signing in. GLM 5.2 writes the opening; Resend sends.
src/daily_report.js has the whole account.

- **Where every number comes from.** Fares, bookings, channels and the
  comparison with recent days are `buildDay()` — the #day page's own
  computation, lifted out of api/day_routes.js so both say the same thing.
  Cash is `trip_cash` (the figure the 05:00 SMS asks each driver to
  deposit). Active cars: plates with a booking or telematics journey that
  Dubai day. Cars and drivers that earned: at least one priced booking. The
  averages are fares over those. Bookings without a fare are counted and
  named; a channel that did not deliver the day is named at the top.
- **What the model sees.** GLM 5.2 (`glm-5-2-260617`, ModelArk,
  `thinking: disabled`) gets the day's figures, the comparison and the
  findings **with drivers by name and cars by plate** — the operator's
  ruling, 2026-09-29: "GLM 5.2 always sees a person". (The first version sent
  tokens instead; the operator overruled it. Phone numbers are not sent —
  nothing in the analysis needs them.) Every number in its reply must be one
  it was given, and in an action one from that action's own finding; every
  driver or car an action names must be that finding's own. Otherwise its
  text is dropped and the findings' own sentences stand in, the email saying
  why. Measured 2026-09-29: a live call with reasoning off returned in one
  short reply, 0 reasoning tokens.
- **Why GLM 5.2.** Chosen on measured results, not on where it comes from:
  on this dashboard's own check it gave the 2027 Ramadan and Eid dates the
  UAE press published, where MiniMax M3 gave the year before's ("A language
  model may name an event…", above).
- **Sending.** One email per address (no recipient sees the others), with a
  Resend idempotency key `daily-report/<day>/<address>`. The day is composed
  once (`report_run`), so a retry sends what 07:00 composed. The collector
  asks at 07:00 Dubai and every 15 minutes to 09:45 for anyone not yet sent
  — a failed send is retried, and somebody added at 08:00 still gets that
  day. `report_send` holds what Resend said per address.
- **Recipients.** `report_recipient`, managed on Access → Settings → "Daily
  report email" by the Owner and Access admins (access.manage), each change
  audited with the address hashed. Seeded ONCE from `REPORT_RECIPIENTS` (the
  app spec, never the repo) the first time the list is found empty; a
  removal is kept as a row so an emptied list is not re-seeded. The panel
  links a preview of yesterday's email (no commentary, nothing sent).
- **By hand.** `node src/index.js report [YYYY-MM-DD] [address]` composes and
  sends a day, optionally to one address (recorded, so that address is not
  sent the day twice).
- **Settings.** `RESEND_API_KEY` and `REPORT_MODEL_API_KEY` (secrets),
  `REPORT_FROM` (default `Ecosine Fleet <reports@ecosine.ae>`),
  `REPORT_RECIPIENTS`, `REPORT_MODEL`, `REPORT_MODEL_BASE_URL`, and
  `PUBLIC_URL` for the "open this day" link. Set on both components.

**Resend, measured 2026-09-29.** The account has one domain, **ecosine.ae**,
created 09:24Z that day and **pending**: the two SPF records verified, DKIM
pending. The DKIM TXT at `resend._domainkey.ecosine.ae` is published on all
five of the domain's name servers (SiteGround and 101domain both) and matches
Resend's expected value byte for byte (218 characters); a verify was
requested through the API. Until Resend marks the domain verified, every send
is refused ("domain is not verified") and recorded as failed with that
reason, and the next quarter-hour retries it.

### The analysis (2026-09-29, the operator: "not just a preliminary report")

src/report_findings.js measures; GLM 5.2 ranks and phrases. One email for
everyone (the operator's call; per-role emails can follow).

- **The comparison.** Yesterday against the same weekday last week and the
  usual range of the four same weekdays before it, for bookings, completed,
  fares, active cars, cars and drivers that earned, cash trips and cash. A
  figure is **unusual** only outside all four AND ≥10% from their median; a
  prior day with no bookings is a collection gap and leaves the norm.
- **The findings**, each with evidence, an owner and a severity: a channel's
  completion ≥15 points under its usual (with the drivers behind it); the
  3-hour window furthest from its usual; regulars (≥3 of the last 4 same
  weekdays) earning half or less of their own usual, or absent; drivers with
  ≥5 bookings and ≥30% uncompleted; cars with a booking in the last 14 days
  and none for ≥2; Uber drivers online ≥4 h under half the fleet's median
  AED per online hour (`driver_day.online_min` — Uber only); cash to hand in
  ≥ AED 500 over 7 days (`cashToCollect`, the workbook's own rule, now
  shared); unregistered journeys per driver (`sms_outbox` trip rows); cars
  with ≥3 safety alerts; channels that did not deliver. Thresholds in
  `THRESHOLDS`, stated so they can be changed.
- **Cash owed cannot be measured today** — `/api/ledger/exposure` measured
  0 of 349 people on 2026-09-29 (no opening balances) — so the email uses the
  7-day "to hand in" and says how many hand-ins were recorded, because an
  empty hand-in book makes every cash driver look as if they owe it all.
- **GLM 5.2** gets the comparison and the findings with drivers by name and
  cars by plate, and answers `{summary, actions[]}`. Refused and replaced by
  the findings' own sentences if: it is not that JSON; a number in the
  summary is not measured; **an action uses a number not in its own
  finding** (checked across all findings, one car's "3 days" could sit on a
  car idle for 7 — every number real, the sentence false); or an action
  names a driver or car who belongs to another finding. A finding the model
  left out keeps its own action after the model's. With no model at all, the
  email still carries every action.
- **"Send me yesterday's report now"** on the panel composes and sends the
  real email to the signed-in admin only (audited); the preview shows the
  findings' own actions.

### Traps this added to the list

34 in "Traps that have cost time more than once".


**The first real run, 2026-09-30 07:00 Dubai (the 29th's report).** Sent to all
three recipients at 03:00:27Z, none failed — with the findings' own actions,
because GLM 5.2's reply was dropped as not the agreed JSON. That path logged
nothing, so how it failed cannot be read back. The same prompt through the same
code on the test fixture (13 findings, 2,178 prompt tokens) answered cleanly in
408 tokens with `finish_reason: stop`; real findings are longer, and a full
answer — a 700-character summary and eight 400-character actions — is about
4,000 characters, more than max_tokens 1,400 reliably holds. Now 3,000, a reply
wrapped in words is read, a cut-off one is named as such, and every drop logs
its finish reason and length (FIX-STATUS RPT-8). Read the next run's
`commentary` in the collector log before calling the analysis proven.

## The 08:00 cash email — built 2026-09-30

The operator: "send emails to [the cash desk] every morning at 8 am with all
the drivers who were supposed to deposit cash yesterday. Specifically the ones
who got SMS. He should get name, phone number, amount of cash that needs to be
deposited and from which specific platform." `src/cash_sms_email.js`.

- **Which day.** The 05:00 text says "…cash you received yesterday", so the
  email at 08:00 on the 1st lists the drivers texted that morning about the
  cash they took on the 30th — their `sms_outbox.business_day`. That is who
  should be coming in to deposit, and how much, that same morning.
- **Everything comes from the texts, nothing is recomputed.** A row is a
  `cash_deposit` message the gateway accepted (`status = 'sent'`): the name is
  `driver.full_name`, the mobile the one it went to, the amount the one in the
  text. `trip_cash` is not read again: a late fare moves that table and never
  the message, and the cash desk holds the driver to what the driver was told.
- **The split by platform was not being kept.** Before 2026-09-30 the 05:00
  run worked out each driver's cash per channel in memory and stored only the
  total and the list of channels (`detail.amount`, `detail.channels`). It now
  also stores `detail.by_channel` — platform, amount, trips, fleets — for the
  channels the text named. For an older text on one platform the whole amount
  is that platform's; on two, the email names both and says the split was not
  recorded, rather than guessing one.
- **What it says about what it cannot show.** Cash on a channel the text left
  out (did not collect, no fare yet, hotel account keyed by a name) is named
  under the driver and is not in the amount. A text the gateway later reported
  as not delivered says so, as does one with no report yet. Drivers with cash
  who were NOT texted (no mobile, a shared mobile, a held identity, the
  gateway refused) are counted by reason at the foot, not listed — the
  operator asked for the ones who got the text.
- **When.** The cash text waits, every quarter hour until 09:00, for Uber's
  figures for the day to be complete. The email waits for that run to finish
  (its `cash-run:<day>` row has `finished`), checks every quarter hour from
  08:00, and at 09:15 goes whatever the state, saying why the list is short or
  empty (still waiting, gave up at 09:00, switched off, or no run at all).
  Uber's catch-up was measured finishing by 01:18 Dubai ("Driver messages by SMS"), so on a normal
  morning the run has finished long before 08:00 and the email goes at 08:00.
- **Who.** `CASH_REPORT_RECIPIENTS`, comma-separated, on the Settings page
  (Daily report group) or in the collector's environment — never in the
  repository. The email carries drivers' mobile numbers, so it goes only to
  the addresses on that setting, not to the daily report's list. Each address
  gets a day's list once (`cash_email_send`, `sql/schema_v95.sql`); a failed
  send is retried on the next quarter hour. By hand, to one address, again:
  `node src/index.js cash-email [YYYY-MM-DD] address`.
- **Logged as counts only**: day, sent, failed, drivers, whether the run had
  finished — never a name, a number or an amount.

## The 08:00 low-trips email — built 2026-09-30

The operator: "email [four addresses] any active driver who didn't have
minimum 10 trips yesterday at 8 am Dubai time. This number of trips will
change so we should be able to set it up in admin panel as well."
`src/low_trips_email.js`.

- **The two words, as the operator answered them.** ACTIVE: at least one
  completed trip, on any platform, in the eight Dubai days up to and including
  yesterday. A TRIP: a completed booking (`trip_ext.outcome = 'completed'`) on
  Uber, Bolt, Yango or the hotel channel; a cancelled booking is not one, and
  neither is a telematics journey. There is no one "active driver" definition
  in this codebase to reuse — the Performance page calls a DAY active when it
  has an accepted booking — so this one is stated in the email's own footer.
- **One person, one row**, grouped by `personKey()` over `trip_ext`, the way
  the #day page and the 07:00 report group drivers: a driver on Uber and Bolt
  is summed, with the split shown.
- **Listed when yesterday's completed trips are under the minimum** — ten is
  enough, nine is listed — including an active driver with none at all, who
  is shown with the last day they drove. Beside each: the seven days before
  (trips, days driven, trips a day), so a short day reads against the driver's
  own week.
- **The minimum** is `low_trips_min` in the Access page's company settings
  (default 10, whole numbers 1–100), changed by the Owner like the other
  company settings there, re-confirmed and audited. The collector reads it at
  08:00; the day's list is composed once, at the first send, and kept
  (`low_trips_email_send.detail`), so a retry or a second address gets the
  same list even if the minimum changed in between.
- **A platform that had not delivered yesterday** (the 07:00 report's own
  test, `channelsCollected`) is named at the top, and every listed driver who
  worked it in the window is marked "the count may be short" — a quiet Bolt
  and an unfetched Bolt draw the same four trips.
- **Who.** `LOW_TRIPS_RECIPIENTS`, on the Settings page (Daily report group)
  or the collector's environment, never the repository. One send per address
  per day, retried each quarter hour to 09:45. By hand, to one address,
  recounted: `node src/index.js low-trips [YYYY-MM-DD] address`. Logged as
  counts only (min, active, below, sent, failed), never a name.
- **The first run, 2026-10-01 (for 30 September):** minimum 10, 120 active
  drivers, **84 under it**, sent to all four. That is the fleet as it is, not a
  fault: August 2026 was 12,340 completed trips by 113 drivers — 109.2 a driver
  for the month, about three and a half a day — and the busiest driver that
  month averaged about eight a day (247 trips). At 10 the list is most of the
  fleet; the Owner sets the minimum on the Access page.

## The monthly report email — built 2026-09-30

The operator: a monthly performance email comparing the month with the month
before and the same month last year — vehicle by vehicle, driver by driver,
active vehicles, average earning per vehicle and per active driver, trips per
driver, total revenue, and revenue, bank payout and cash to drivers by
company — with GLM 5.2's summary, Arkiv-styled, to five addresses kept on the
Settings page. `src/monthly_report.js`.

### Trap: last year's money and this year's are not the same measure

Measured on production 2026-09-30, `/api/revenue` per month and company:

| month | company | Uber basis | Uber fares | Uber statement | Uber payout |
|---|---|---|---|---|---|
| Aug 2025 | Ecosine | fares | 470,625.43 | — | — |
| Aug 2025 | Egari | fares | 177,500.56 | — | — |
| Jul 2026 | Ecosine | statement | 362,362.08 | 269,527.79 | 232,104.35 |
| Aug 2026 | Ecosine | statement | 451,386.96 | 338,359.93 | 282,403.18 |
| Aug 2026 | Egari | statement | 200,016.56 | 152,041.62 | 122,393.91 |

A year back Uber's money exists only as FARES (what riders paid): the
earnings surface that files statements and payouts reaches back about 192
days. This year the dashboard's "money in" counts Uber on its STATEMENT, net
of Uber's 25% commission. Set side by side, August 2026's money in reads about
a quarter below August 2025's in a year where fares moved a few percent. So:

- **Fares are the year-on-year line** — present in every month, on every
  platform, priced trip by trip — for the totals, the per-vehicle and
  per-driver averages, and every vehicle and driver row.
- **Earned after commission** (`fleetIncome().accounted`, assembled exactly as
  `/api/kpis` does, open-week fill included) is shown for every month but
  compared only where both months count each platform on the same basis; the
  email names the platform and the two bases where they differ.
- **Paid into the bank** (`reported_payouts`: Uber and Yango) is absent for a
  month nothing was collected for, with the 192-day reason where it applies.
- **Fares are compared only where both months price 95% of the trips that
  could carry a fare** — Apr–Aug 2025 was 60–97% priced for Ecosine in the
  table at the top of this file.
- **Cash** (`trip_cash`) is not compared against a month where more than 5% of
  the cash trips have no amount.

### What else is in it

- Active vehicles and active drivers: at least one completed trip that month;
  a driver is `personKey()`, one person across platforms. Trips per driver is
  completed trips over active drivers.
- Every vehicle and every driver with a completed trip that month, by fares,
  with the change on the month before and on the year before (or "new").
  Capped at 150 vehicles and 200 drivers to stay under Gmail's ~102 KB clip,
  the rest counted.
- GLM 5.2 is given every figure with each percentage already worked out, the
  biggest risers and fallers, and the comparisons that cannot be made; it
  writes a summary and up to five points. Every number it writes must be one
  it was given (without its sign, at 0–2 decimals); one that is not and the
  summary is dropped for one built from the figures, and the email says so.
- **When.** Hourly from 10:05 Dubai on the 1st to the 3rd: sent once last
  month is complete — every platform delivered its last day and 99% of trips
  priced — and at the latest on the 3rd at 10:00, saying what is short. The
  report (figures and summary) is composed once and kept in
  `monthly_report_send.detail`, so every address gets the same email and the
  model is asked once a month.
- **Who.** `MONTHLY_REPORT_RECIPIENTS` on the Settings page or the collector's
  environment, never the repository. A one-off test is
  `MONTHLY_REPORT_TEST="YYYY-MM address"` in the environment (the collector has
  no shell to run a command from); it sends once per month and address, a
  minute after the collector starts, and the send log keeps a restart from
  repeating it. By hand where there is a shell:
  `node src/index.js monthly-report [YYYY-MM] address`.

### The first real runs, and what they changed (2026-10-01)

- **The August 2026 test** went to the one address at 2026-09-30T13:51:25Z,
  65,265 bytes, the month complete (`ready: true`). Its figures agree with
  `/api/revenue` to the fils — Ecosine's August fares 539,507.74 are Uber
  451,386.96 + hotel 67,469.98 + Bolt 14,437.80 + Yango 6,213.00; Egari's bank
  122,393.91 is its Uber payout. GLM 5.2's summary was **dropped**: it wrote
  `24.8` and `14000`, a percentage it worked out and a figure it rounded, and
  the email carried the figures' own summary with that reason.
- **The 07:00 daily report** for 30 September (2026-10-01T03:00:22Z) was sent
  to all three and its analysis dropped the same way, over one `3.4` the model
  computed — the first run since the parse fix, and the reply now parsed.
- So both now give the model **one second chance**: a reply that strays is
  answered, in the same conversation, with the numbers (or names) that were not
  in the data, and asked to rewrite with only the given ones; the rewrite meets
  the same guard, and a second stray drops it as before, the email saying so.
- Reading the test email also showed two faults, fixed: the year-ago "earned"
  cell printed August 2025's FARES under "after platform commission" (a value
  on a different basis is now not printed, only the reason); and a vehicle or
  driver row printed +56,761.2% against a month with one trip (a change is now
  a percentage only against a month with at least 20 of that row's trips;
  otherwise that month's trips are shown).
- The email showed several people twice under spellings the register does not
  join — "Tariq Afzal Afzal" / "Tariq Afzal Said Afzal", "Umer Naveed Qadir" /
  "Umer Naveed Abdul Qadir", "Wisal Muhammad Muhammad" / "WISAL MUHAMMAD
  IRSHAD MUHAMMAD", "Soaieed Alom Ali" / "SOAIEED ALOM MIHIN JINNAT ALI".
  Recorded, not merged: who is one person is the hand-reviewed register's
  question (api/identity_map.js), not this email's.
- **September's first scheduled try (2026-10-01 10:05 Dubai) waited**, as
  designed, and a waiting run logs nothing — measured from the API instead:
  September's fares were 99.9% priced (21,610 of 21,621), so the hold was the
  other test, a platform that had not delivered the last day: Bolt · Ecosine,
  whose every run since 2026-09-28 fails on the portal's
  `REFRESH_TOKEN_INVALID` (and the Fleet Integration client is not entitled to
  that company). It sends the hour Bolt Ecosine delivers again, or on the 3rd
  at 10:00 Dubai saying Bolt · Ecosine is short.

## Trip messages: why every held row said "nobody", and Bolt coming back (2026-10-01)

The operator, over the Messages page: "unauthorized trips text needs to be
worked on. it still finds the car, but can't find the driver for some reason.
Understand why. Also, if and when bolt collects, and the trip is verified as
unauthorized do let those drivers know."

**Measured on production**, `/api/unauthorized/attributed` for 29 Sep – 1 Oct,
the 58 rides that count once:

| | rides |
|---|---|
| the evidence names one driver — bracketed / last Uber trip / sole custodian | 9 / 33 / 9 |
| it names several, or nobody — ambiguous / unknown | 6 / 1 |

And replaying the trip message's checks over them, in their order:
places_unreadable 13, short 11, driver_not_certain 7, near_booking 6,
clock_skew 6, same_place 1 — and 14 through to the channel, register, phone
and daily-cap checks.

- **"Nobody the evidence names" was a recording fault, not an attribution
  one.** `tripRegisterRun` looked the driver up only after every other check
  had passed, so a journey held for being short, near a booking, unreadable or
  skewed was filed with no person — 51 of 58 named a driver, and every held row
  said nobody. The person is now resolved whenever the evidence names one;
  where it names several (or one not on the register) the names go into the
  row's `detail.candidates`, and the page prints "A or B — 2 people, the
  evidence does not settle which".
- **The real "cannot find the driver" cases** are the 7: a tracker whose clock
  is off (CABMAN L46706, 21–134 min behind) turns off the time-based rules and
  leaves day-custody, which on that car is two people; and on L45243 the three
  candidates include "Zain Hassan Raja Nasrullah Khan" and "Zain Raja" — very
  likely one man on two records, which only the identity register can join.
- **The place rule refused addresses.** 13 rides — the largest single reason —
  were held for "no readable place", most of them a building number in front
  of a road ("33 Sheikh Rashid Rd", "352 Al Rasheed Road") or a numbered street
  ("30th St"). `readablePlace` now drops the building number and accepts an
  ordinal street; a bare road code ("D65") and a number with a street ("16 9
  St") are still refused.
- **A channel that comes back.** A journey on a car that works a channel that
  had not collected is held as `booking_channel_down` — a booking nobody
  fetched may explain it — and was never looked at again; Bolt Ecosine was
  down 28 Sep – 1 Oct. Each half-hourly pass now re-checks those holds for 7
  days: released only once every channel the car used has collected that day
  AND the journey has been judged again since (its segment was rewritten by a
  reconcile after the channel's run finished — without that test the fixture
  texted a driver whose journey the newly-fetched Bolt booking explains). Still
  unexplained: texted, naming the day ("Please Register your trip on 28 Sep
  from …"); explained: held as `no_longer_unauthorized`.
- **The rows already on the page.** A journey is filed once and skipped by every
  later pass, so the rows held before the fix (29 Sep – 1 Oct, the operator's
  screenshots) would have read "nobody" for ever. Each pass now names the driver
  — or the candidates — on held rows from the last 7 days that carry neither,
  from the same judgement, and changes nothing else: same hold, same text,
  nothing sent. A row the evidence names nobody on gets an empty candidate
  list, so it is looked at once.
- **"Booking channel down" was mostly not Bolt.** Watching the first pass after
  the deploy (11:12Z: `rechecked 0` though every channel had collected) found
  the reason: the car's channels were read from every platform in `trip`,
  which includes the FMS tracker's own journeys (`fms`), never "collected" —
  so every journey on an FMS car that passed the other checks was held under
  that name, Bolt up or down. Trap 41. The channels are now the four booking
  channels, and a day counts as collected (and re-judged) only by a run whose
  window covers it. The journeys held this way in the last 7 days go through
  the re-check: each is judged again on every rule, and a driver is texted
  — naming the day — only if it still passes all of them.
  The first pass on production after it (11:42Z, 2026-10-01): 16 re-checked,
  11 released and texted, 4 explained by a booking the new data held
  (no_longer_unauthorized), 1 still waiting. That pass's log could not say
  whether the gateway took the 11 — a released text was not counted, and a
  pass that only re-checked or polled delivery reports wrote no line — so the
  re-check now reports `late_sent` / `late_failed` and those passes log.
  The 12:00Z delivery poll then checked 11 texts — it reads only rows the
  gateway accepted (status sent, with a gateway message id) — and had 5
  delivery reports back: the 11 drivers' texts went out.

## The monthly revenue target — built 2026-10-02

The operator, 2026-10-02: "Every month, the admin will set a specific revenue
target. the first page will show how much every day we need to earn and
yesterday were we over or under … The revenue target will be gross income
(before the platform commissions) and it will automatically change the rest of
the days target if one day it has not been met … 10 vehicles mean each car
needs to make 10AED … if 5 more cars get activated … instead of 100 per day,
then it would be 150 per day, and accordingly the initial month's target will
change too." Asked the same day: ONE target for both fleets; a car counts when
it earned in the last 7 days; the month split EQUALLY over its days; a day over
lowers the rest as a day under raises it; the trips target is the 08:00 email's
minimum per active driver, raised to 12; and 3,000 at 10 cars over 30 days
becoming 3,800 when 5 cars join on day 15 is right. Then: "set the target to 12
trips per day, per active driver, and 1.6M gross income divided to whatever it
comes. Make sure from the today dashboard an excel can be downloaded as well."
And, before it went out: "set october target to 1.705 Million not 1.6"

- **SUPERSEDED 2026-10-11: the month is now shared BY WEEKDAY**, on the
  operator's word — see "The target shared by weekday" below. What follows
  is the equal split as built, which every save made before that day keeps.
- **The arithmetic** (api/revenue_target.js). AED a car a day is fixed at the
  save: target ÷ (days in the month × cars that earned in the 7 days before
  it) — 1,705,000 ÷ (31 × 101) = 544.55. A day's plan = that rate × the cars
  that earned in the 7 days before the day; the month target is the sum of the
  plans, so a car that joins adds its share of the days left. What a day needs
  = its plan + the shortfall so far ÷ the days left (that day included), never
  below zero. Days before the first save are planned at the cars counted at it
  (so the month reads what was typed); a later save keeps every day gone at its
  plan and re-spreads only what is left (so editing never re-scores history).
  A same-day correction replaces the earlier figure, for the days before it too.
- **What counts.** Gross = fares (platformFares' sum; /api/day's revenue): AED
  52,103.03 on 1 October, Ecosine 36,314.10 and Egari 15,788.93. A car earned
  when one of its bookings carries a fare above zero. An active driver is the
  08:00 email's own rule (a completed trip in the 8 days to the day), pinned
  equal in the test.
- **Measured on production before building it** (/api/kpis per day, /api/day,
  /api/forecast, 2026-10-02): 91 cars earned on 1 October and 101 in the 7
  days to it (85–93 on any one day of that week); drivers did 5.7–8.5
  completed trips a day that week (843 by 107 on the 1st, 7.9 each), so 12
  per active driver is well above where the fleet is — the trips line will
  read red until it moves. Over 8 weeks Sundays carried 25% fewer bookings
  than an average day and Thursdays 17% more; the operator chose the EQUAL
  split knowingly, so a Sunday under target and a Thursday over it partly
  record the weekday, not the performance.
- **Settled, or not.** A day is judged once every booking channel that has
  been collecting delivered it (a run whose window covers it, trap 41) and
  99% of its chargeable bookings carry a fare (the monthly report's
  readiness). Uber prices a day overnight, so today is never judged. An
  unsettled day already over its need is over ("at least"); one still short
  says what it waits for. Behind for the month with a day unsettled is said in
  ink, not red.
- **On Today** (api/public/target.js, both shells): first on every Today page,
  above the live strip — yesterday over or under (green or red, always with
  ▲/▼ and the word), what today needs and per car with today's estimate so far,
  the month so far, the month target, and the month day by day (each day gone
  a link to its day page on the desktop; on the phone a square is eleven
  pixels wide, a quarter of a thumb, so there it is a chart and links nowhere).
  On the phone, first on the Today screen. The colours are each skin's
  semantic pair (--good, --critical), so dark mode and Classic keep their own
  checked values.
- **The trips chart** — the operator, the same day, once the revenue chart was
  built: "There should also be a minimum 12 trips per day per active driver.
  there should be a similar chart for that too." The same four cells and the
  same strip, under the revenue (a second card on the phone): yesterday over
  or under in trips, what today asks (its active drivers × 12) and what is
  done so far, the month's trips a driver a day, and the minimum itself. A day
  is OVER when the fleet's completed trips reach its active drivers × the
  minimum; how many drivers did 12 or more is said beside it. A FLOOR, not a
  quota: a day short is not carried into the next (nothing to re-spread), and
  "a driver a day" for the month is its trips ÷ its active driver-days, so a
  thin day does not weigh as much as a full one. Judged by the same settled
  rule as the revenue; there whether or not a revenue target is set (the
  minimum always exists); withheld whole, with the reason, from a role
  without booking counts (every trip figure is declared BK in
  api/access/manifest.json — an undeclared one rides through the shaper).
  Measured on production once it went out (2026-10-02): 1 October, 843
  trips by 126 active drivers (104 of them drove that day) — 6.69 a driver,
  1,512 needed, under by 669; 20 drivers did 12 or more. Today asked 124 ×
  12 = 1,488.
- **Set up › Access** (Owner only, re-confirmed): the month, the gross, and
  before Save what it comes to — AED a car a day, a day's share, and whether
  the trips target agrees at last month's fare; every save kept with who and
  when. The trips setting is now titled as the Today trips target too.
- **The first page, rebuilt the same day.** Put first above the live strip on
  every Today page, the operator said: "I asked you to change the page TODAY.
  You changed the LIVE TODAY", then "where's the monthly and overall view on
  the main page? first ops get the full view and THEN the tasks", then "it
  needs to be a bit more granular with more data. After that you can put in
  today's target, what target they should achieve within the specific hour
  of the day today … and how much left for today … The first page simply
  aligns the operations and everyone live updates", and "every hour if they
  are on target or not based on hourly income of the day and possibilities.
  Including number of trips. These are separate panels each." Asked where the
  findings list goes, the operator took it off Today. So: the Today section
  opens on **Target** (#target, the landing; api/public/targetpage.js) — 00
  the month (the cells and day strips above, then the month in figures: what
  every day left must bring, the average day, where the month lands at this
  pace, best and worst day, each fleet's part); 01 today (target, done, left,
  right now, this hour); 02 revenue hour by hour; 03 trips hour by hour —
  refreshed every minute. The live strip carries no target. The Action list
  is under Work, unchanged, at #insights.
- **The phone's Today, 2026-10-05.** The operator: "change the phone's today
  screen too. But keep more information like unauthorized trips and who did it
  in one single page." Audited first: it held the month's two target cards,
  today so far, the month window, cancellations, a count of unauthorized trips
  that only linked away, and its absences — no hour, no "right now", no names.
  Now, after the month's two cards: today against target (the desktop's five
  cells), revenue and trips hour by hour (the day at 360px and the six hours
  around now; all 24 on #target), and who drove the journeys no booking
  explains since yesterday — each ride once, the people named most (each a link
  to the driver), the latest eight (each to its car) with the rule that named
  them and the fare forgone at the fleet's rate, and that every name is an
  inference (/api/unauthorized/attributed). The hourly cards redraw every
  minute while the screen is open. The rest of the screen is unchanged.
- **An hour's target** (api/target_hours.js, GET /api/target/hours): today's
  target × the share of a day's fares (revenue) or completed trips (trips)
  that Dubai hour carried over the last 28 days, the hour's usual beside it.
  The day so far against what the usual day had REPORTED by the cut's clock
  (trap 47), at the cut (trap 46); an hour that has ended is over as soon as
  it reaches its target, still arriving — judged so far — while the usual
  day would add more of it within the hour, and after that judged against
  what the usual day had in of it by now; what is left shared over the rest of the day
  in the same proportions ("to land the day"); an hour that asked nothing and
  did nothing is neither. Revenue today
  is the live strip's own estimate spread by each channel's unpriced bookings
  per hour, so the hours add to the strip's figure exactly, marked ≈. Under 7
  days of history, or no target: absent with the reason. The answer is kept
  30 seconds across screens (every open page asks every minute).
- **On production, 2026-10-02.** The seed applied once (api log, 06:34:37Z):
  AED 1,705,000 over 101 cars = AED 544.55 a car a day, AED 55,000.00 a day
  flat; 1 October earned 52,103.03 — under by 2,896.97 (94.7%), settled — so
  today needs 55,096.57 (545.51 a car over 101). docs/FIX-STATUS.md TGT.
- **The seed.** `TARGET_SEED="2026-10 1705000 trips=12"` on the api service:
  applied once at boot (the way BOOTSTRAP_OWNER_* made the first Owner), on the
  audit chain as `target.seed` by `system:seed`; it never overwrites a month
  that has a target and a restart never undoes the Owner's later change. It
  is how the operator's own figures went in without anybody signing in as
  them.
- **The Today workbook** (GET /api/export/today.xlsx; "Excel ⤓ today" on every
  Today page, "Download today as Excel" on the phone): Target, Days, Cars
  yesterday, Drivers yesterday, Action list (the page's own query, moved to
  api/insights_sql.js and proved byte-identical), Today so far. Days carries
  the trips chart's columns (trips needed, over or under, its verdict) and
  Target its summary, whether or not a revenue target is set; Drivers
  yesterday carries each driver's id beside the name. A class a signed-in
  role does not hold in full is written "(withheld)"; without driver identity
  the Action list is withheld whole.
- **Never cached** (api/cache.js NEVER): a save and the trips setting move it
  and neither moves the cache's version.


## Egari hotel bookings were never read (2026-10-05)

Reported: Egari L-64172, FMS journey 05:30–05:54 UTC, "unauthorized — no
booking … across bolt, hotel, uber, yango"; the operator holds the hotel
booking (05:31–06:08, a named driver). Measured the same day:

| | |
|---|---|
| hotel bookings stored, a year | 2,568 |
| on any of the 40 Egari plates | **0** |
| distinct `company` id on them | 1 (Ecosine's, `688f…664b`) |
| L-64172 bookings, a year | uber 501, bolt 16, hotel 0 |
| Egari journeys "unauthorized" in October to the 5th | 78 of 215 |

`HOTEL_TOKEN` is the Ecosine operations manager on `hotel.ecosine.ae`.
`hotel.egari.ae` is a live portal behind the same SiteGround front, so the
platform is multi-company and Egari is a tenant we never asked.

### Traps this added to the list

- **"Checked" was fleet-wide.** `channels_checked` and the "across …" reason
  came from channels that produced a booking for ANY fleet. Hotel always had
  — Ecosine's — so every Egari journey claimed a hotel check that never
  happened. Now judged per fleet (`uncollectedByFleet`, src/reconcile.js): a
  channel read for one fleet and never for another makes the other's
  no-booking journeys **unverifiable**, with that reason. It lifts on the
  first booking stored for the fleet.
- **Egari's hotel is a separate operator user, not a second x-domain on
  Ecosine's.** The operator supplied the Egari operations manager's bearer
  (2026-10-05). With it, `x-domain: hotel.egari.ae` answers get-trip-report
  with company `688f12af…` (Ecosine's is `688f0f1a…`): 11 bookings on the
  5th, among them **L-64172 05:31:37–06:08:33, finished, Mohammed Fazlul
  Karim Imran Abu Bakar Siddique, AED 125** — the reported journey — and 153
  in October 2025. Set as `HOTEL_EGARI_TOKEN` (DO secret, api + collector);
  x-domain defaults to `hotel.egari.ae`. Its JWT carries `iat` and no `exp`.
- **An upsert on (platform, external_id) relabels.** Two accounts write one
  table; a token pasted into the wrong slot would hand one fleet's bookings
  to the other's pass, which would refile them. A booking already stored under another fleet is dropped and
  counted (`other_fleet` on the run's window).
- `collect()`'s `let total` sat inside the try; the catch's
  `rows_written: total` threw its own ReferenceError, so a failed hotel run
  was never logged.

- **A hotel bearer names no fleet; the tenant does.** The JWT is
  `{id, role: "operation_manager", iat}`, with no exp and no company. Each
  fleet's bearer is refused on the other's tenant with 401 "You are not
  registered with this company" (measured, both bearers, both domains). So
  the Settings paste box (src/credkit.js) files a hotel bearer by the x-domain
  beside it: a curl, a header pair, or a Postman collection with both fleets
  in one block, which is how the operator's arrived. A bare bearer is filed
  by checkHotel() (src/credcheck.js), under whichever tenant answers 200. Both
  hotel keys are live-checked on save. Before this, no hotel key had a check.

### Load-time sweep (SPD, 2026-10-05)

After 72cf0816 and the warm pass, all 126 routes timed cold through the
mirror: the page floor is ~4 s (auth + status + mirror hop, each 0.4–0.8 s),
so "over 4 s" counts 83 routes that are not slow. Requests over 3 s, by
endpoint: attributed list at a 180-day window 42 s; kpis / economics assets
/ economics drivers at 90 days, one fleet or platform, 17–20 s; schema
raw-fields at a year 17 s; driver/unauthorized 7 s; trips/daily 90 days 7 s;
target/hours 6.8 s; day 5 s. Default (month) windows are all under 3 s.

### Unauthorized list: where the time went (SPD round 2, 2026-10-05)

Cold on production: `/api/unauthorized/attributed` at a month 18.7 s, at six
months 41.4 s; the driver's unauthorized tab 16.7 s. EXPLAIN ANALYZE at a
month (211 journeys, 31 s under EXPLAIN):

| node | per loop | loops | total |
|---|---|---|---|
| `hist`: aggregate over every trip on the car (~3,200) | 85 ms | 211 | 18.0 s |
| candidate status: backward walk of `dse_at_idx`, each event tested against the person's ~2,200 trips | 36 ms | 211 | 7.6 s |
| newest non-Uber trip in a window, on `trip_plate_idx` (6,914 rows filtered) | 30 ms | 107 | 3.2 s |

#### Traps this added to the list

- **An aggregate the row never reads still runs.** `hist` feeds only
  `no_last_reason` / WHY_NO_LAST, which are read only where `last_ppl` is
  empty. It is now gated with `AND NOT EXISTS (SELECT 1 FROM last_ppl)`.
  That condition doesn't reference `t`, so Postgres plans it as a one-time
  filter and skips the scan. An aggregate with no GROUP BY still returns one
  row, of zeros, which nothing reads.
- **`IN (subquery)` over an event log walks the log.** The status lookup was
  `FROM driver_status_event WHERE at <= started_at AND driver_ext_id IN (…)`,
  which the planner ran as a backward walk of `dse_at_idx`. The ids are now
  a derived table, each probed on `dse_driver_idx (driver_ext_id, at DESC)`.
- **An index on `plate` does not serve a window on
  `coalesce(ended_at, requested_at)`.** schema v99 adds that exact
  expression, plus `(person_key, driver_ext_id)` for the id lookup.
- **Only one route had EXPLAIN.** Now any statement over `PLAN_QUERY_MS` (5 s)
  logs `slow query plan` beside its `slow query` line. It is plain EXPLAIN,
  logged once per statement head per process.

- **Do not put `trip.person_key` in a view.** Tried 2026-10-05 (deda811,
  reverted in the next commit): rebuilding `trip_norm` so its `t.*` carries
  person_key, so that `JOIN_TRIP` could stop joining `trip` back by primary
  key (/api/kpis at 90 days 19 s). The suite caught it.
  `sql/schema_v53.sql` drops and re-adds `person_key` whenever the identity
  register changes, and a view that depends on the column makes that DROP
  fail. On production, the next register edit would have failed at boot.
  The same attempt also put one view in two schema files, which route_smoke
  refuses. The primary-key join stays until it can be removed without a view
  depending on person_key.

## Goal texts to drivers, 13:00 and 18:00 (2026-10-06, src/target_sms.js)

The operator's rules: one fixed daily goal for every driver, the same text
whatever app they drive on, nothing to a driver on pace, the text points at
AREAS, English only, a dry run first.

- **Goal** = `low_trips_min` (Access page; 12). It is the same per-driver
  minimum the Target page asks of each active driver. Trips are counted
  across every app a person drives on (`driver_platform_id`).
- **Why trips, not AED:** Uber prices its trips only on the nightly
  catch-up, so a midday revenue figure for an Uber driver is an estimate,
  and we do not text a driver an estimate of their own earnings.
- **On pace** comes from `targetHours()` (api/target_hours.js): the share of
  a usual day's trips reported by the last collection is
  `need_by_now ÷ target`, and a driver's need-by-now is goal × that share.
  A driver at 85% of it or more gets nothing, so the text and the Target page
  cannot disagree.
- **Left alone, every reason counted:**
  - not started (no booking today, never online on Uber);
  - at the goal;
  - on pace;
  - an app used in the last 8 days not collected in the last 90 minutes
    (held `channel_not_fresh`);
  - the phone book's holds;
  - collection more than 45 minutes old (the slot waits, and at :30 gives up
    as `data_stale`).
- **Areas:** booked pickups at the slot's hours (13–16 or 18–21 Dubai) over
  28 days. These are FMS journeys matched to a booking, counted once,
  named by `place_cell` with at least 3 votes and cleaned by
  `readablePlace()`; the busiest two are named.
- **Switch:** `sms_target` (Access → Settings): `dry` by default, `on` or
  `off`. In dry mode every message is decided and written to the outbox as
  held `dry_run`, so the Messages page shows exactly what would have gone.
  At most 300 messages are sent in one run.
- **Commands:** `node src/index.js sms-target` runs the job by hand;
  `sms-preview` now also prints the goal texts.

### Traps this added to the list

- **`sms_outbox.kind` has a CHECK.** A new message kind needs a schema file
  that replaces `sms_outbox_kind_check` (v100). An insert under an unlisted
  kind fails at run time, not at boot.

## Egari's CABMAN cars are never asked for (2026-10-06, measured, no code changed)

The operator: Egari's CABMAN portal shows these five cars connected:
L16308, L10595, L12377, L64998 and L27976 (all Tesla Model Y).
In our data they are Egari cars, active on Uber. We hold no CABMAN reading
and no FMS reading for any of them, ever; the only thing we have is Uber's
driver status. They are 5 of the 7 "never sent anything" cars on #feeds.

- **Cause: we only ask CABMAN as Ecosine.** `config.cabman.fleets` has one
  entry: InterfaceUniqueId 81, user `admin_ecosine`. Egari's entry is a
  placeholder comment ("Egari DT credentials can be added here once
  provided"), and Settings has only the `CABMAN_ECOSINE_*` keys. The
  GetIVDData interface returns the vehicles of the interface it is asked as.
- **Ecosine's interface does not carry Egari.** On 2026-10-06 our CABMAN
  feed held 175 plates:
  - 38 on Ecosine's Uber list;
  - 137 on neither Uber list;
  - **0 of Egari's 36** Uber-active cars.
  Its `CompanyName` over a year is Ecosine Transports LLC, Sahalat, Star
  Skyline Luxury Transport LLC and VOLYA LIMOUSINE SERVICES, never Egari.
  So Egari's cars sit behind a different CABMAN interface.
- **What is needed:** Egari's own CABMAN DT interface credentials, the same
  three Ecosine has: Interface Unique ID, Interface username and Interface
  password, for `dtcabmanrestservice/api/trackingServices/GetIVDData`. A
  portal login is not the same thing.
- **Trap, before wiring it — CABMAN sends no VIN.** The feed's fields are
  VehicleID, device_id, CompanyName, VehicleType, FuelTypeName, Status,
  SeatSensorStatus/Value, state, gmt, lat, lng, speed, odometer,
  LastReported*. So a car is matched on `VehicleID` alone. Ecosine's
  interface files it as `L46706`. If Egari's files it as `16308`, the way
  the portal list reads, `normPlate` keeps `16308` and it will never meet
  Uber's `L16308` (`reconcilePlate` exists but CABMAN does not use it). Read
  the first payload before trusting the match.

### Fixed the same day — Egari's own CABMAN login is read (2026-10-06)

- **Supplied:** InterfaceUniqueId 81 (the same as Ecosine's), user
  `Egari_Luxury_Cars_Integration`, and a password held only in the DO app
  spec (`CABMAN_EGARI_PASS`, SECRET, on `api` and `collector`) and Settings.
- **First payload, read before wiring:** 5 vehicles, all CompanyName
  `EGARI LUXURY CARS TRANSPORT L.L.C`, VehicleID already `L16308`-shaped, so
  `normPlate` meets Uber's plate with no `reconcilePlate`. All five listed,
  L16308 reporting `Engaged` with a seat value of 1. None of them is on
  Ecosine's login, so the shared upsert key `(source, plate, captured_at)`
  cannot re-file one fleet's car under the other.
- **Code:** one entry in `config.cabman.fleets`; `CABMAN_EGARI_ID/_USER/_PASS`
  in Settings (the Ecosine labels now say Ecosine). The collector, roster,
  probe and discovery already loop per fleet. `feedAccounts()` reads the
  config, so #feeds judges Egari's cars on their readings from the first poll.
  A car is written on its third consecutive listing (`ADMIT_POLLS`), so the
  five appear about fifteen minutes after the first poll.
- **The notes that said "Ecosine only":** `api/occupancy_sql.js` now gives
  the true reason by window. An Egari window before 2026-10-06 has no CABMAN
  reading because the login was first read after it; it is no longer
  "no account". The no-evidence sentence names both logins and their dates.
- **What it changes downstream:** the five Teslas now produce CABMAN
  seat-pad segments, so they enter unauthorized-trip judgment like Ecosine's
  CABMAN cars. Egari's channels are judged per fleet (`uncollectedByFleet`),
  so a channel never read for Egari makes those segments unverifiable, not
  unauthorized.
- **Tests:**
  - `test/cabman_egari.test.mjs` (11): each login is asked with its own user
    and password; rows are filed under the login's fleet; each fleet keeps its
    own roster; a login with no password is not asked and is named missing.
    Against the old config and settings it fails 8.
  - `vehicle_feeds`: the no_account path is still proved, by one read under
    Ecosine's login alone. 3 checks fail against the old config.
  - `occupancy_sources`: fails 1 against the old notes.
  - `credential_silence` now refuses both logins.

## The Month target page — built 2026-10-08

`#month-target` (api/public/targetmonth.js) sits in TODAY next to Target.
The operator asked for "a page for monthly view of the target, per day …
daily targets, gross revenue from all platforms, how much was missed every
day on one graph", "drivers who didn't earn target gross fare, or trip
numbers, 30 of them, downloadable as an excel", and "what our current
trajectory would mean for the end of the month". It reads
`GET /api/target/month` (api/target_month.js) and the file
`GET /api/export/target-month.xlsx`.

**The days are the Target page's, not a second computation.** `monthView`
runs `computeMonth` over the same span of days (`monthSpan`, now shared by
both routes), so a day's target, gross and verdict cannot differ between the
two pages. `test/target_month.test.mjs` compares the two routes field by
field against a real schema.

**A driver's target. This is a rule, not a measurement, so it is written
here:**
- **Money.** Each COUNTED day's PLAN is shared equally among that day's
  active drivers. Active means a completed trip in the 8 Dubai days up to
  and including the day, the 08:00 email's rule (`driversActiveOn`). A
  driver's target is the sum of their shares. The targets therefore add up
  to the fleet's plan for those days: every driver reaching theirs is the
  fleet reaching its plan.
- **Why the plan and not `needed`.** `needed` adds the month's shortfall
  spread over the days left. Charging that shortfall to drivers on top of
  the fleet would count it twice.
- **Gross.** A driver's gross is their fares on every platform, before
  commission, on the same days. That includes a charged cancellation,
  because it is money the fleet earned through them.
- **Trips.** The minimum (12) for every counted day the driver was active.
- **An active driver who drove none of the counted days** still has a
  target and shows as behind, with 0. That is the point of the list.
- **Counted days are finished days that have SETTLED.** A day still waiting
  is left out and named with its own reason; counting it would make every
  driver look short by fares not yet published.
- **One person on two platforms is one row.** Rows group by the stored
  person key (`personKeyStored`), the same fold every other driver count
  uses.
- **Fares on a booking that names no driver** belong to nobody's row. They
  are printed as "fares on no named driver", so the drivers' total and the
  fleet's total reconcile.

**The trajectory has two paces, and both are said as AED short of or over
the target:**
- **The average day so far × the days in the month.** This is exactly the
  Target page's "At this pace" (`summary.month_end_pace`).
- **The last 7 SETTLED days' average, carried over the days left (today
  included) on top of what is earned.** This is the "current trajectory",
  which a slow start or a recent change moves.
- A past day not settled yet counts at what is on record, as on the Target
  page, so both paces may read low until it settles. The page says so, with
  that day's reason.
- **A month that is over has no pace.** It shows what it came to, its days
  on target, and its best and worst day. Its rate is described over the
  cars of its own save, because today's fleet says nothing about August.

**What this page does NOT know:**
- A driver's hours online, so a target is per day ACTIVE, not per hour
  driven.
- Which of a driver's active days they were rostered off. A driver on
  leave inside their 8-day window is asked for a full share.
- Cash a driver collected but has not handed in. Gross is fares, not money
  received.

## Duplicate drivers: the review of 2026-10-08

The operator: "There are still drivers who are the same drivers working on
different platforms but counted as two. it's time we go through it together
to fix it."

**What was measured, on production that morning:**
- **The spine and the counts disagreed.** The Drivers page folded 830
  accounts into 348 people. Of the 458 identity links, 163 were promoted
  into the register and 295 were not (see the trap above).
- **Look-alikes nothing had joined.** 123 pairs of people share two
  distinctive name words. After normalising Muhammad/Mohammad,
  Ahmad/Ahmed and glued "-ullah", "-uddin", 88 of them sit on different
  channels.
- **How each pair was measured.** All completed trips of both people, the
  smaller record's whole history against the larger's over the same dates:
  - days in the same car;
  - days whose trips interleave inside the day in that car (one man with two
    apps open, not a handover);
  - completed trips at the same moment in two different cars (two men).
- **The result.**

  | Group | Pairs | Evidence |
  |---|---|---|
  | Strong | 27 | Passed the 2026-09-05 sweep's own tests |
  | Weak | 4 | Too thin to call |
  | No trips on one side | 52 | No trip can settle it; 4 stand on the other's exact car |
  | Two cars at once | 30 | Two men; left apart |
  | Never the same car | 10 | Left apart |

  The sweep's tests: same car on at least a quarter of the smaller record's
  working days, interleaving on at least one of them, and two cars at once on
  at most 1 day in 50.
- **The 184 link-joined people, re-checked on completed trips.** 168 never
  drove two cars at once, 9 did on one day, and 7 did on 2 to 7 days, with at
  most 7 trips.

**What the operator ruled, on a sheet that showed every pair with these
figures:**
- **Part 1, the 184 already joined:** "Yes, all 184".
- **Part 2, the 27 strong pairs:** "All 27 are the same".
- **Part 3, the 4 weak pairs:** all four ticked as the same person.
- **Part 4:** "Join those 4, leave the rest".
- **Two accounts, asked by name:**
  - the Bolt "ZAHID KHAN ISMAIL" (6633205): "Not sure — leave it". It is left
    out, and its trips stay with Zahid Khan Ismail Ismail by name.
  - the Yango "MUHAMMAD KHALID" (8089d680…): "HR is right". The HR roster
    files it under D034 Muhammad Khalid Younas Gul, so it stays out of
    Muhammad Khalifa Afzal Khalid, and the pair is in REFUSED.

**What the register now holds:** 460 entries over 237 people, none held
back.
- 324 entries in FROM_REVIEW, one per alias account.
- The four pairs PENDING held back over a contradiction date, now at the end
  of HAND_MERGES with the date and the ruling.
- Amshid Khan, whom the register itself had filed under two keys, re-keyed
  onto the key his trips carry.
- Every one of the 219 ruled people and pairs resolves to one key.

**Afterwards, the same day — the Yango "MUHAMMAD KHALID" unlinked.** The
operator: "unlink these two and put it back in queue". The link (basis
`same_name`, confirmed 2026-09-21 with no reviewer recorded) was set back to
unanswered through the page's own door, `POST /api/same-person/decide`
`{verdict:'undecided'}` — that route takes no sign-in (see "IS
UNAUTHENTICATED" above). It is in the queue now, pending. Nothing withdraws
it: `src/name_proposals.js` never deletes a `same_name` row, and
`src/identity_link.js` withdraws only the bases it writes. The register keeps
the two apart in every total (REFUSED). The Drivers page row is split by
`sql/schema_v101.sql`, because the spine never detaches (trap above).

**And the Drivers page, for the ruled people with money on two rows.** The
register fixed every `person_key` total, but 35 ruled people still sat on two
person rows, nearly all carrying ledger money (trap above).
`sql/schema_v102.sql` folds each of the 192 ruled people onto one row the way
v93 folded Ali Abbas Ahmed: ledger, accounts, audit and SMS rows moved, one
audit row per fold. It refuses a person whose two rows both hold an opening of
the same kind, or whose second row holds somebody else's account; those stay
apart with a REFUSED audit row and a warning.

**Measured on production after the deploy (0317d3c), the same day:**
- Drivers page: 348 → 314 people. 35 person rows folded by v102 and one split
  off by v101; no ruled person is on two rows, and no fold was refused.
- Month target: 137 → 116 active drivers, with the gross unchanged at AED
  346,145.25 and nothing on no named driver. Trips needed to Wed 7 Oct:
  10,992 → 9,624. Target page, yesterday's active drivers: 132 → 115.
- Confirmed links not in the register: 295 → 1, the Bolt "ZAHID KHAN
  ISMAIL" the operator was not sure about.

**Not done here, and why:**
- **The 48 other trip-less roster names, and the 30 pairs seen in two cars
  at once,** were left apart.
- **Spelling-only look-alikes were not swept.** The sweep paired people who
  share two distinctive name words, so a pair spelled differently in each word
  is invisible to it. Noticed while choosing a test control: Uber
  "Maimaitiyiming Abduduhaibaier" (369c8442…) and Bolt "Maimaitiyiming
  Abuduhaibaier" (6997355) are on no entry together. Unmeasured; a question
  for the next review, not a merge.


### One more, ruled 2026-10-12: Shajahan Machilakath

The bottom-45 driver report (12 Sep – 11 Oct) listed the Bolt "shajahan Mk"
(#3, AED 823.00) and the Uber "Shajahan Machilakath Machilakath" (#33, AED
11,077.76) and flagged them rather than merging on a name. The operator:
"the duplicate is a duplicate". Measured on production first
(/api/driver/trips, whole history): both begin 2026-09-02, every trip on both
is on L19262 (Egari), all 13 Bolt days are Uber days on that car, 12 of them
interleaved, and never in two cars at once.

- **Re-keyed, not added.** The two Bolt accounts were the review's
  `shajahan mk` key (FROM_REVIEW, a same-name link). They moved to the last
  HAND_MERGES entry on the Uber record's key, `shajahan machilakath` — the
  Amshid Khan precedent — so only the Bolt account's 19 trips change key.
  The register stays 460 entries over 237 people (HAND 10 → 11, FROM_REVIEW
  324 → 323); v53 is regenerated (504 → 505 WHEN lines, because the Bolt
  survivor 9585892 is now an alias), and the WHEN count is what makes
  production rebuild the column: the entry sits mid-register, so the
  last-alias probe alone would not fire.
- **A ruling can re-key a person a frozen migration listed.** v102's list is
  a snapshot of 2026-10-08 and is never edited; its drift check now excuses
  exactly the re-keyed person, and only while every id v102 named for him is
  on the new key.
- **The spine needs its own recorded merge.** The Uber row carries his
  statements, so the spine would not fold it; `sql/schema_v105.sql` runs
  v102's statements for this one person (refusals and audit row included),
  test/identity_shajahan_merge.test.mjs (12; v105 a no-op → 6 fail, keyed the
  old way → 2 fail).
- **Not done:** Binu Abdul Rehman Kunju also shows as two Drivers-page rows —
  the register joins his Uber 06e30918 and Bolt 808537b4, but his Bolt
  numeral 9770175 (the account his one Bolt trip is filed under) is in no
  entry. Left for the operator to rule.

### And another, ruled 2026-10-15: Mohammad Shahin Mohammad Shahazanan

The next bottom-45 report (14 Sep – 13 Oct) listed the Bolt "Mohammad Shahin
Mohammad Shahazan" (#1, 6628697, AED 504.00) and the Uber "Mohammad Shahin
Mohammad Shahazanan" (#42, 47f7edb9, AED 12,163.14), both on L77059, and
flagged them. The operator: "Yes merge". Measured on production first over
both whole histories (675 Bolt bookings, 2,417 Uber):

- **Five cars, one order, one set of dates.** L44286 → L76101 → L75122 (one
  day, 2025-10-02, on both) → L44305 (2025-10-03 to 2026-04-25 on both, to the
  day) → L77059 (from 2026-08-29 on both). 227 of the Bolt record's 302 days
  are days the Uber record worked the same car, 179 interleaved, the nearest
  bookings 0.1 minutes apart; completed trips within ten minutes of each other
  in two different cars: none. Measuring a pair on its shared CAR alone would
  have missed the strongest evidence here — the order of the cars over two
  years — and the contradiction check must run over every car either record
  drove, not only the shared one: the Bolt record's 283 trips on L44305 were
  the trips that could have proved two men, and did not.
- **Added, not re-keyed — onto a key the roster already held.** FROM_ROSTER
  had joined his hotel record and the Uber account on 2026-09-07; the Bolt
  account was in no entry. The new HAND_MERGES entry keeps the roster's
  survivor (the hotel record): the register is flat, and `assertRegister`
  refuses an id that is kept in one entry and merged in another — the first
  draft, keeping the Uber account, failed it at import. 461 entries over 237
  people (HAND 11 → 12), 161 keys with more than one entry, v53 506 WHENs.
- **The spine's survivor is not the register's.** On production he was person
  99 (Uber + hotel) and person 223 (Bolt). `sql/schema_v108.sql` keeps the row
  holding the Uber account and folds any other row holding his accounts into
  it; test/identity_shahazan_merge.test.mjs checks that v108 names exactly the
  register's ids for the key (13; v108 a no-op → 6 fail; the register entry
  removed → 3 fail).

## The chat assistant — built 2026-10-09

The operator asked for "an AI agent powered by … seed 2.0 pro where users can
chat and get data". It should understand context, never invent data, build
Excel files, combine and analyse figures, understand date ranges and names,
ask for clarification, and correct itself. Their rulings:
- it is read-only ("Read only. Absolutely.");
- anyone who can open the dashboard can use it;
- English only;
- all memory goes after 24 hours, generated files included;
- names go to BytePlus like everything else;
- GLM 5.2 is not a fallback ("extremely slow");
- it is a chat button at the bottom, not a page: a window on desktop, the
  whole screen on a phone, with a minimise button.

**Where it lives.**

| file | what it holds |
|---|---|
| `api/agent_routes.js` | the turn loop, memory, routes, system prompt |
| `api/agent_tools.js` | the tools |
| `api/agent_guard.js` | the number guard and the placeholder fill |
| `api/agent_period.js` | the calendar |
| `api/agent_people.js` | name and plate matching |
| `api/where_routes.js` | where a car was at a moment or over a stretch (2026-10-13) |
| `api/agent_model.js` | the model and its fallback |
| `api/public/agentchat.{js,css}` | the widget |
| `sql/schema_v103.sql` | three tables: conversation, message, result |

**How a figure reaches the screen.**
1. Every data tool is a GET to the dashboard's own route over the loopback,
   carrying the asker's cookie. So the access layer judges it exactly as it
   judges the page (trap above).
2. Each result is stored whole as `r1`, `r2`… on the conversation. The model
   sees the first 12 rows.
3. The model answers with placeholders. The server fills them, formatted the
   way the pages format them.
4. Before the reply is shown, the guard refuses:
   - any number that is in no result and was not typed by the person;
   - a sentence saying "on Bolt" or "Egari" over a figure that is not;
   - a driver named over a result about somebody else;
   - any other text in double braces.

   A refused reply goes back once with what was wrong. A second refusal is
   replaced by the figures as measured, said plainly.
5. A withheld route comes back as the gate's own sentence and is shown under
   the answer. It is never a zero.

**What it can read.** These routes as built on 2026-10-09, plus the eleven
of "The second reach" below (2026-10-13), and nothing else:
- `/api/kpis` (fleet totals);
- `/api/trips/daily`;
- `/api/drivers/directory`;
- `/api/driver/trips`;
- `/api/vehicles/directory`;
- `/api/settlement/cash-exposure` (cash trips);
- `/api/target/month`;
- `/api/target` (yesterday against target);
- `/api/unauthorized/summary`.

On top of these it can summarise (sort, top N), compare two results, combine
results, and build an Excel file. Since 2026-10-13 it also reads hours, live
positions and statuses, the money ledger, platform statements and payouts,
and where a car was at a time — "The second reach" below. It still has
nothing for SMS or Yango's weekly summary. The prompt tells it to say plainly
that it cannot see data no tool gives, and never to answer from a nearby
figure.

**Measured with the tools, thinking off (2026-10-09).**
- Time per step: Pro 1.9–3.1 s, Lite 1.6–3.1 s.
- Thinking on took the first tool call from 2.4 s to 6.8 s, so it is off.
- Offered two Khalids, both models asked "which one?". Both wrote placeholders
  rather than digits.
- Rehearsed through the widget against production's data with the real model:
  - yesterday's completed trips (1,005, Thu 8 Oct) against the same day last
    week;
  - the top 5 drivers last week;
  - an Excel of Egari's September cash trips;
  - the month against target;
  - "How did Khalid do this month?", which asked which Khalid and, after the
    button, answered 134 completed trips and AED 8,036.36.

**The model.**
- Order: `seed-2-0-pro-260328`, Pro again, then `seed-2-0-lite-260428`, 45 s
  each.
- An answer not written by Pro says so.
- A 401/403 is the shared key: it is reported as the key and not retried.
- When neither model answers, the chat says it cannot reach its model; it
  does not answer without one.
- Key: `AGENT_API_KEY`, else the report's `REPORT_MODEL_API_KEY`, else
  `ARK_API_KEY`. It can also be set on Settings → Assistant.

**Memory.**
- Every message and result is deleted 24 hours after it was written, and a
  conversation 24 hours after its last message. The sweep runs hourly and at
  every turn.
- "New chat" deletes the person's conversations at once.
- An Excel file is built from the stored results when it is downloaded, so
  it goes with them.
- A visitor (sign-in optional) is told apart by a random one-day `fm_agent`
  cookie.
- 400 turns a day per person (`AGENT_DAILY_TURNS`).
- The log carries counts, tool names, the model and the time. It never
  carries what anybody typed or what a tool returned.

**On production, 2026-10-09 (`cb5c5e5`).**
- Production's model key reaches Seed 2.0 Pro: 5.7 s for a one-tool answer,
  and 12–24 s for a comparison, an Excel file, or a name question with its
  follow-up.
- A chat answer cannot be shown through `bin/prod-mirror.mjs`, which answers
  GET only and forwards no header. It was verified through a scratch
  pass-through that adds exactly `POST /api/agent/chat|new` and the
  `fm_agent` cookie. FIX-STATUS "AG" has what each conversation returned.

**Not done, and why.**
- No streaming of the model's own words. A reply is held until the guard has
  read it, which is the point of the guard. The widget shows what the
  assistant is doing step by step instead.
- No other language, on the operator's ruling.

### The second reach — hours, live, money, places (2026-10-13)

The operator: "let the chat have access to Driver online hours, logged in
time, shift durations or break times · Live car positions or real-time driver
status · Full ledger balances, driver statement line items, payment
settlement history · historical location based on time".

Eleven tools, each a GET to a route a page already reads, so a figure is the
page's figure and the gate judges it as it judges the page:

| tool | reads | answers |
|---|---|---|
| `driver_hours` | `/api/driver/daily` | one driver's online, on-job and waiting hours per day, first and last trip; totals over the days that HAVE hours (the hours tile's rule) |
| `driver_shift` | `/api/driver/day` | one day's log-in sessions, the breaks between them, shift span, longest break, where they went online |
| `fleet_hours` | `/api/economics/drivers` | every driver's measured online hours, waiting, money per online hour |
| `start_times` | `/api/online-time` | who came online when; late against a start time read by the server |
| `live_cars` | `/api/live` | each car's latest position as an area name, live or stale, moving, passenger, driver; a driver's car via Uber's live record |
| `driver_status` | `/api/status/driver`, `/api/status/fleet` | live Uber status, today's online/on-trip/waiting minutes, fleet counts |
| `whereabouts` | `/api/where`, `/api/where/fleet` (new) | where a car (or a driver's car) was at a moment or over a stretch: nearest fix, fixes either side, who was driving, stops and areas |
| `ledger_balances` | `/api/ledger/exposure` | advances and deductions owed, cash held (only with a stated opening), cash taken (a ceiling), exposure against the line |
| `ledger_entries` | `/api/ledger/entries` | the driver money statement's lines, verification rows left out |
| `platform_statements` | `/api/driver/earnings` | the platforms' statements: gross, fees, net, tips, cash, Salik; line items or periods |
| `payouts` | `/api/finance/payouts` | bank transfers from each platform to the company |
| `charging_wallets` (2026-11-23) | `/api/charging/wallets`, `/api/charging/driver` | PowerDrive wallet balance and hold per linked driver, fleet-wallet use and limit left, last charge, charges in 30 days; for one driver the last 30 days (charges, kWh, cost) and the latest 20 sessions. A position as of PowerDrive's last read, never a period's figure; no link → "no wallet linked", never AED 0; a fleet-wallet-only customer has no personal balance (empty, said); a newer failed read is said. CASH-class, so a role without driver cash is refused in the gate's words. Since AG-17 each wallet also carries the driver's `phones` (the number on their PowerDrive account first; the rest as `other_phones`), and the gate shows them to whoever may see the wallet, at that reader's level of driver cash (manifest `lift`, ULM-DESIGN "As built, 2026-11-23"). A reload of the chat shapes each stored table by its source route (`sourcedTables`), so the numbers survive it for exactly those readers |
| `driver_contacts` (2026-11-23) | `/api/compliance/drivers` | every person's main phone and email and each platform account's phone (the platforms' own driver records, as the Compliance page shows them); one driver by driver_id. (`charging_wallets` read its phones from this list until AG-17; it now reads them from the wallet routes, where wallet access decides.) Contact fields are class CT, shaped by the gate per role: withheld (null) for a role without CT — said as withheld, never "no phone" — and masked to the last two digits for CT:M (the Auditor). A driver is matched by their own platform account ids first, then the person id (class MRG, which most roles do not hold), then a name exactly one person carries |

**Decisions, and why.**
- **The model never reads a clock.** "3pm" goes to `resolveClock`
  (api/agent_period.js), as "last week" goes to `resolvePeriod`. A bare "3"
  is asked back with 03:00 and 15:00 as buttons; "evening" is read as
  17:00–21:00 and the reading is said.
- **A break is time logged OUT between two sessions.** Waiting while logged
  in is not a break; it is counted inside the logged-in time. Two spans one
  floored minute apart are one session (12:00:30 off, 12:01:10 on reads as
  minutes 720 and 721).
- **Where, in words.** /api/where answers with the gazetteer's area names
  (api/place_sql.js), the nearest fix within 30 minutes (the tolerance
  /api/driver/day already uses), and refuses past it with the gap said.
  Stops are by displacement (10 minutes within 250 m), because FMS fixes
  often carry no speed. Who was driving comes from the trip in progress in
  that car, or the same person's trips either side; two different people
  either side is a handover, said, not chosen.
- **New route, new manifest entries.** `/api/where` is subject LOC, 'mixed'
  like /api/track (a one-fleet reader is refused with that reason);
  `/api/where/fleet` is 'param', so the gate's rewrite narrows its totals.
  Both are on the cache's NEVER list with /api/live: "where is it now"
  answered from a cache is the live-map error again. /api/live gained
  `place`, classed LOC (the trap above).
- **Hours and minutes read as people say them:** kind `hours` prints
  "11h 15m" and `min` prints "45 min" in the sentence, the chat table and
  the Excel header's unit, so 9.07 hours is never read as nine hours and
  seven minutes.

**Measured on production before building (2026-10-13), the shapes the tools
read:** `/api/driver/daily` gives hours_online with its basis per day;
`/api/driver/day` gave 3 online spans and 168 named fixes for one driver on
11 Oct, with a zero-length span (801–801) the tool drops; `/api/status/fleet`
162 drivers, 96 with a status, 66 with none; `/api/online-time` 161 people on
12 Oct, 93 with a log-in; `/api/economics/drivers` 309 people, 98 with
measured hours; `/api/ledger/entries` for a driver with no lines answers an
empty register with a person, not an error.

**The review (2026-10-13).** An independent read of the change before it
shipped found thirteen faults, all fixed, each held by a check in
agent_reach §7:
- **Absences read as zeros.** A role holding bookings as totals only (BK:A)
  had `days_worked: 0` from blanked trips; `driver_status` said "0 min
  online" for a driver with no day on record; `whereabouts` said "0 stops"
  over a stretch with a single position. Each figure is now left out with
  the reason said.
- **Refusals read as absences.** `live_cars` read the gate's refusal of
  /api/status/driver as "no car on record"; `start_times` read a withheld
  late/on-time verdict as "not judged". Both now say "withheld from your
  role".
- **A sentence carrying a class past the gate.** `driver_at_why` (the
  handover sentence) names the trip times either side, so it is classed BK
  as well as ID. A Fleet technician gets the place and no booking times.
- **One person read as two.** /api/where compared the trips either side by
  account (`driver_ext_id`), so a man ending an Uber trip at 15:05 and
  starting a Bolt one at 16:00 was "a handover". It compares by
  `coalesce(person_key, driver_ext_id)`.
- **Midnight.** A session past midnight is cut at the day's edge by
  /api/driver/day; the tool said a log-out at "24:00" and, next day, a
  log-in at "00:00". Both edges are now said as what they are ("still logged
  in at midnight", "already online at midnight").
- **The pay book's sign.** In /api/ledger/exposure the pay book is the
  ledger's signed sum, and salary, commission, incentive and reimbursement
  are written −1 (owed TO the driver) while pay_out is +1. So a negative
  pay book is money the company owes. `pay_owed_to_driver_aed` is
  max(0, −pay_book), and a positive one is `paid_beyond_recorded_pay_aed`.
- **"10 at night"** was read as 10:00 + 12 with the afternoon's rule;
  "night" now adds 12 only from 6 upward, and 12 at night is midnight.
- **The guard refusing true sentences.** The platform and fleet checks
  matched a key by prefix, so `fleet_hours`' `fleet_id` read as a fleet's
  name; they now match a key's whole words. "11h 15m hours" doubled the
  unit; a unit word after an hours figure is absorbed.
- **Cash lines past a role without CASH** — the shaper gap in the traps
  above; the tool drops them.

**On production with the real model (2026-10-13, deployment 580fd57d,
`4ee1675`).** Nine questions; five answers were wrong or fell back to plain
figures, and each cause is fixed and held in agent_reach §8:
- "Where is car L19262 right now?" — "no tracker position is on record",
  while FMS had it on Al Khaleej Rd eight minutes earlier: Uber's status row
  hides the fix (the trap above).
- The shift question fell back: the guard refused "Uber's record has him
  logged in …" because the shift result did not say it was Uber's. The
  shift, start-time and live-status results now carry `platform: 'uber'` —
  they are Uber's timeline and status feed and nothing else — and the
  prompt no longer forbids saying so.
- "How many drivers are online?" fell back on "Ecosine has
  {{rN.rows[0].count}}": a grouped row whose own fleet cell is ecosine. And
  the car question fell back on "an Egari car" citing a one-row result whose
  row is Egari's. The guard now accepts a cited row (or a result's only
  row) whose own fleet or platform cell EQUALS the word; a cell listing
  "bolt, uber" is not about Uber alone.
- "What does he owe?" said "76 cash trips last week" when his week held 68
  trips in all: the balance route counts every cash trip up to the as-of
  date (positions are not windowed; only `earned` is), and the tool had
  labelled the result with the period asked. It now says "as of", gives the
  first and last cash trip's dates, and `earned_over` on its own.
- The plain-figures fallback printed "fares aed AED 208.39" and "logged in
  minutes 8h 31m"; a label no longer repeats the unit its value carries.

**The second run (deployment b40712cc, `14942d0`)** answered six of nine
in sentences, and the car now read "last seen in Al Garhoud … 36 minutes
old (stale)" — the true state. Two still fell back, both fixed:
- "Show me his working hours day by day" — "logged in to Uber for 72h
  47m" was refused because the week's result also carries every platform's
  trips, so the platform cannot be the whole result's. A result can now
  name which of its figures are one platform's (`figure_platform`); the
  hours tools mark their hours figures Uber's — driver_hours only when
  every measured day is Uber's log-in record (a platform-reported day would
  make the total no longer Uber's alone).
- "How many drivers are online right now?" — the model wrote a sum inside
  a placeholder, because the figure that answers it was called `working`.
  It is `online_now` (waiting for a job + on a trip).

**Proved by revert** (test/agent_reach.test.mjs, 74 checks; each count is
in its header): the manifest's `[].place` removed hands a Finance manager
area names; `live_cars` ignoring x-fm-withheld says "no tracker" to the
same person; the raw "3pm" sent to the route loses the moment; the
one-minute join removed makes a blip a break and the chat says "2 breaks";
verification rows kept show the production ritual's row as a debt; the hours
format removed prints 11.25; /api/live without the gazetteer names nothing;
and each of the review's thirteen fixes, reverted alone, fails its check.

## One driver's day as the car saw it — #driver/…/day, 2026-10-13

The operator, about Kashif Ali Ayyub Khan's day page: "kashif was online for 4
hours today since the morning, it didn't show. We need to see when he was
online, from where, and where he moved on a granular level … his whole day's
movement as reported by cabman or fms and potentially with a passenger or not.
and you've not used the colors that is set for uber yango bolt hotel for the
bars."

**Measured on production that morning (11:4x Dubai).** `/api/driver/day` for
13 Oct: 0 trips (Uber files a trip about half an hour after it; the trip feed
runs half-hourly), 3 log-in spans ending 10:17 (the timeline collector runs
every three hours), 0 fixes — the car was found only through bookings. Uber's
live status feed had him online from 07:04 and on a trip at 11:38 in L27045,
whose FMS tracker held 74 fixes that day (26.7 km, four stops, a passenger
reading on every fix). The page printed "No booking on 13 Oct for this driver"
and nothing else. 12 Oct (one trip at 01:22) drew a black job bar and a grey
online bar — no channel colour anywhere.

**What the route answers now** (api/driver_routes.js, arithmetic in
api/day_movement.js, test/driver_day_movement.test.mjs):
- `status_spans` — Uber's live feed for the day on /api/status/driver's own
  query (api/status_routes.js SPANS_SQL), heartbeat ONLINEs merged into one
  spell, each working spell placed where it began (the tracker's fix nearest
  in time, 30 minutes at most). A day with no event before midnight opens
  UNKNOWN, never "offline".
- `movement.windows` — which car was his, and when: his own evidence in each
  car (bookings; Uber's status rows naming him, ONLINE/ONTRIP only),
  stretched to the edges of the online spell it sits in, never across another
  driver's evidence in the same car; another driver's evidence INSIDE his is
  returned as `shared`, said, never given to either; two cars at once is
  `overlap`. Today a window stops at now.
- `fixes` — only inside those windows, each with its `source` and `passenger`
  (the operator's seat rule: CABMAN's flag, FMS's count at 1 or more; null is
  no reading, never an empty seat). `movement.outside_fixes` counts the rest,
  which the page says are not his.
- `movement.runs` (passenger aboard / moving / stopped, nothing across a
  silence over 20 minutes), `movement.segments` (stops by /api/where's rule —
  10 minutes within 250 m — drives with from, to, via, km and the minutes a
  passenger was in, silences with how far the car moved while unseen),
  `movement.totals` (km split by seat, summing to the total on /api/where's
  step rule).

**The page** (api/public/driverday.js): yesterday · today · tomorrow; a day with
no booking draws everything else and says why the booking is missing; one clock
for every row — jobs in their platform's colour, Uber's log-in record and live
status in Uber's ramp, the car in its tracker's ramp; the custody sentence, the
distances, a map of the track split at silences, and a log with Uber's status
changes in their place. The driver page's live strip links to today. The
absence band's "Distance with a rider in" is now MEASURED where the tracker
reads the seat.

**What the independent review changed (2026-10-13, 33 findings, each proved by
revert in test/driver_day_movement.test.mjs and test/driver_day_page.test.mjs):**
- **Custody is built spell by spell.** Evidence is grouped by online spell and
  car, so a driver who worked 07:00–10:00 and 15:00–18:00 in the same car is
  not handed the afternoon gap between. Inside a spell, another driver's
  evidence lying wholly between two of his cuts the window. Windows sort by
  their core (his own evidence), not by the stretched edge.
- **The spells come from the live feed first,** then log-in spans that began
  before the live feed's first row. A log-in span closed only by the day's end
  (`closed_by: 'day'`) counts from its start alone — it says when he logged
  in, not that he stayed.
- **A stale live feed closes the last span.** When `driver_status_now` is older
  than 8 minutes (`STALE_AFTER_MIN`, api/status_routes.js), the open span stops
  at the last observation and the route says `status_stale`; the page says
  the feed went quiet rather than drawing him online to now.
- **Two trackers in one car:** the source with more fixes that day is drawn;
  the other is named in `windows[].second_tracker`, never summed (CABMAN and
  FMS on L30002 on 7 Oct each walked the same road).
- **Distance never crosses cars or trackers.** A step between two fixes counts
  only when both are the same car and the same source; the total is the sum of
  the rounded parts, so the parts add up on the page.
- **A spell carried in from the night before** is marked `carried_in`; the page
  writes "already online when the day began" and never logs a change at 00:00
  or places it.
- **No car, no place.** A status change with no window within 30 minutes says
  why it has no place ("no car is on record as his at that moment").
- **Today is never cached** (api/cache.js `neverToday`): a day still running
  goes stale in minutes. A past day caches as before.
- **What each role reads.** The page renders against the real shaper for every
  role: Cash desk and HR are told bookings, the car and positions are not shown
  to them; Finance is told "Where the car went: Not shown to your role" and
  never "No tracker fix reached this day".
- **Words around now:** "to now" only for a silence that runs to the present;
  "to the end of his hours in it" otherwise. "so far" on the log-in record only
  while today's record is behind the live feed. A car whose tracker sent
  nothing has its reason, never "0.0 km".

## Vehicles off the road — what the data says, measured 2026-10-14

The operator: "A lot of vehicles can stay in garage, which is out of sanction
for the day. Garage management can be a key to operations - and what work is
being done, and when it is back to work. Audit, research and report. don't code
yet." Then: "none of the platforms has it. it will be here." The plan is
`docs/GARAGE-PLAN.md`; this section holds what was measured (30 Dubai days
2026-09-14..10-13, production's read API only, each figure re-derived by a
second pass; corrected figures are the ones given).

- **The fleet:** 139 VIN cars (one more than 2026-09-07), 128 Uber-ACTIVE, 11
  INACTIVE. 92.2 of the 128 took a booking on an average day (81–97); idle
  share 24.2–36.7%, mean 28.0%, Sundays idlest. 25,805 of 25,836 bookings carry
  a VIN plate.
- **Idle:** 21 Uber-ACTIVE cars took no booking in 30 days (630 of 1,075 idle
  active car-days); the rest is a rotation of about 15 cars a day, mostly
  one-day gaps. 29 of the 31 cars with neither a booking nor an FMS journey
  all window, and all 11 INACTIVE cars, are Teslas (79 of 139).
- **Where idle cars stand** (street names from the gazetteer, never a
  business): 26-28 Al Doha St (≥15 Ecosine cars, all parked — a lay-up yard by
  behaviour); Production City Plot C23 (a hub and a configured charging site;
  cars staged there before returning to work); 93 Manama St / 208 Ras Al Khor
  St (Ras Al Khor Industrial); Al Quoz Industrial Area 2 (one car's every
  night). None is proven to be a garage. Cars are moved between these places
  with no booking — a measurable transfer.
- **Provider flags:** Yango car `status` documents `repairing`, collected every
  30 min, all 104 read `working`. Bolt `getVehicles` (active / deactivated /
  suspended + reason) is not collected. Uber compliance ACTIVE 128 / INACTIVE
  11 follows ONE document, the Vehicle Registration Form; the 11 INACTIVE are
  exactly the 11 EXPIRED registrations with a null expiry. FMS `GetVehicleStats`
  (`outofservice`) is not collected; `GetGeofenceInfo` answered
  "Authentication failed". No feed carries a reason, a workshop, a cost or an
  expected return.
- **Odometer:** CABMAN on every fix. FMS sends Odometer/DeviceOdometer in
  `GetVehicleCurrentDetails` (polled every 2 min) but only `Seatcount` is kept
  (`src/sources/fms.js:546-587`); raw `previousDistance` (100% fill) carries
  odometer-sized values on some cars, meaning undocumented — one question for
  InfoTrack before an odometer collector is written.
- **Registration expiry** is the only dated document: 8 cars due within 7 days,
  28 within 45 (on 2026-10-14).
- **Trackers:** 7 of the 15 cars dark all window had trackers that died while
  the car still worked; CABMAN's missed working days sit on 7 units, FMS's on
  8. "Main Power Lost": 7,193 alerts on 12 cars in 30 days, mostly cars that
  work daily — a wiring fault, not a garage signal.
- **Not measured:** what a day off the road costs. `VEHICLE_DAY_COST_AED`
  (AED 120) is a setting; fares exist on 981 of 2,765 working car-days, so a
  car's day needs its attributed payout, not its fares.

## The target shared by weekday — built 2026-10-11

The operator: "I think the target distribution makes more sense hourly and
daily based on previous performance. A historically bad day on a Sunday can't
be expected to perform the same way as weekday. Plan. Audit. Execute." This
replaces the equal split of 2026-10-02, which was chosen knowing Sundays ran
25% under an average day.

**Measured on production that morning** (/api/trips/daily and
/api/trips/hourly, 467 days held, July 2025 to 10 October 2026):

- **The weekday shape.** Each day was read against the average day of its
  own Monday–Sunday week, then averaged by weekday:

  | Window | Mon | Tue | Wed | Thu | Fri | Sat | Sun |
  |---|---|---|---|---|---|---|---|
  | Sep 2025 – Feb 2026, fares | 0.98 | 1.00 | 1.07 | 1.14 | 1.09 | 0.95 | 0.77 |
  | 8 weeks to 4 Oct 2026, fares | 0.94 | 1.03 | 1.04 | 1.13 | 1.13 | 0.95 | 0.78 |
  | 8 weeks to 4 Oct 2026, completed trips | 0.93 | 1.04 | 1.04 | 1.13 | 1.13 | 0.94 | 0.80 |

  March–July 2026 ran Friday and Saturday higher (1.16, 1.03). It also held
  a fifth of the trips of the months either side: collected trips fell from
  about 700 a day to about 200 on 1 March 2026, Yango silent that day.
- **Back-test, days.** For every week, each day's share of the week was
  predicted from the N weeks before it.

  | Prediction | Oct 2025 – Jan 2026 | Aug – Sep 2026 |
  |---|---|---|
  | Equal split | 10.5–11.0% wrong | 10.6–11.2% wrong |
  | Weights from 4 weeks | 6.6–6.8% | 6.2–6.3% |
  | Weights from 8 weeks | 5.9–6.0% | 6.6% |
  | Weights from 26 weeks | 5.8–6.0% | 6.1–6.4% |

  Eight weeks was chosen: inside 4–26 weeks the length barely matters. The
  worst weeks, up to 84% wrong, are holiday weeks (National Day, New Year),
  which no weekday rule foresees.
- **Back-test, hours.** 40 days (17 Aug – 9 Oct 2026), the share of the day
  put in the wrong hours:

  | Hour shape | Wrong |
  |---|---|
  | Pooled 28 days (the old rule) | 10.7% |
  | Same weekday, last 4 weeks | 9.3% |
  | Same weekday, last 8 weeks | 10.3% |
  | Half and half | 9.9% |

  The largest gains were Saturday (12.1% → 9.6%) and Sunday (13.9% → 11.5%).
- **The gap rule.** Over the year the quietest days against their week were
  Sun 1 Feb 2026 (0.54) and late-Ramadan days near 0.6. The one day under 0.4
  was 1 Mar 2026 (0.27), the break above. So a week with any day under 0.4
  is left out. The same rule keeps an empty week out: without it the weights
  divide by zero.

**The rule** (api/target_weights.js; the arithmetic in api/revenue_target.js):

- **A day's plan** = AED a car on an average day × its cars × its weekday's
  weight. The rate makes the plans of the days a save spreads over add up to
  what was typed.
- **A shortfall** is caught up over the days left in the same proportions.
- **Each save stores its weights,** so a day is always judged against what it
  was asked. With fewer than 4 usable weeks a save stores none, the split
  stays equal, and the page says why.
- **The trips minimum** (12) is the minimum on an average day. Each day asks
  round(12 × its weekday's trips weight) of each active driver: Mon 11, Tue
  12, Wed 12, Thu 14, Fri 14, Sat 11, Sun 10, which is 84 a week. A month's
  trips weights are frozen in target_weights. The same number goes to the
  Target and Month target pages, the 13:00/18:00 goal texts and the 08:00
  email.
- **An hour's share** comes from the same weekday over the last 4 weeks. With
  fewer than 3 of those days on record, the pooled 28 days are used and the
  panel says so. When a trip reaches us (seenCurve) stays pooled.
- **October 2026, in progress, was re-shaped once at boot** by a recorded
  system save (target.reweight, system:reweight). It keeps the month target
  to the fils and every day gone. The row holds the month as it stands and
  the cars it spreads over; "set at" on every page stays the Owner's typed
  figure and cars, read from the last save that is not the system's. The
  same boot keeps October's trips weights, so the money and the minimum both
  start on the deploy day. Simulated on production's figures before building: Sunday 11 Oct goes
  from AED 62,230.20 needed to 48,740.97 (468.66 a car); Thursday from
  62,230.20 to 70,509.58. Over 1–10 Oct, read the same way, Sun 4 Oct would
  have been 84.0% of what it was asked rather than 65.0%, and Thu 8 Oct
  103.4% rather than 113.5%.

- **Where the weeks end.** A day learns from the 8 whole Monday–Sunday weeks
  that ended at least 2 days before it (SETTLE_DAYS): a Sunday 11 Oct learns
  to 4 Oct, a Monday 1 Feb 2027 to 24 Jan.
- **Where the rule starts.** The first month kept in target_weights sets the
  start (min(from_day)); before anything is kept, the later of 11 Oct 2026
  and the real Dubai day. A month is kept only once the real day reaches its
  first weighted day — a page read "as of" a later day learns but keeps
  nothing.
- **Pace.** Weighted, a month's end is earned + (earned ÷ planned) × the
  plans left; the Month target page's recent pace is the recent days'
  earning per average day × the weights left.

**Independent review, 2026-10-11, before deploy.** One high finding (a day
already gone re-scored by a later save's weights — fixed, see the trap
above), six medium (freezing by the page's day rather than the clock; a
Monday learning from a Sunday seconds old; the rule's start vs the deploy
day; the month pace unweighted on a weighted month; three pages still
saying "12 a day" and "a car a day"; the re-shape's bookkeeping — car counts
and the money kept — handed to the pages in weights_basis, now cut to
weeks/used/from/to/before/skipped/why/cutover by publicBasis), and three low
(the re-shape's row not multiplying out; the trips panel's title; the hourly
basis saying "last 3 Sundays" when 3 of the last 4 were on record). All
fixed and each proven by revert in test/target_weights (22 reverts, 46
checks).

**On production, 2026-10-11 (deploy 9c1bc473, 600694a).** Compared with a
snapshot of /api/target taken before the deploy: the month target
AED 1,795,786.01 before and after; none of 1–10 Oct moved (plan, need or
verdict); Sun 11 Oct needs AED 48,739.39 (was 62,230.20), Thu 15 Oct
70,507.83; the trips minimum Sun 10 … Thu/Fri 14, today 115 drivers × 10 =
1,150; both hourly panels "on the last 4 Sundays (13 Sep – 4 Oct)"; the month
paced at 85.07% of plan. One sentence was wrong there and nowhere in a test:
the Month target page called the 13,764 trips needed to 10 Oct "each weekday
its share" when all ten days were asked a flat 12. A span that began before
the rule must say where the rule began; it now does (test/target_weights §8,
the 23rd revert).

**Not done, and why:**
- **Public holidays.** No calendar of them is held. A holiday reads under or
  over its weekday for that reason, and a test of it would need the calendar
  first.
- **No per-fleet weights.** The target is one figure for both fleets.


## Low performers and watch lists — built 2026-10-19

`#low-performers` names everyone below their target over a period, and
`#watchlist/<id>` follows a list saved from it (api/lowperf.js). What it
holds, and what it does not:

* **The target is the Month target page's**, rule for rule: each settled
  day's plan divided among the drivers active that day (a completed trip in
  the 8 Dubai days to it). A driver active on a day they did not drive is
  still asked that day's share (the operator's ruling, 2026-10-19: "Count
  it"). For the same days the two pages name the same people with the same
  gross and target to the fils — `test/lowperf.test.mjs` holds them side by
  side. A day that is not settled, or in a month with no target, counts for
  nobody and is named with its reason.
* **Gross** is fares on every platform before commission (`has_fare`), the
  same measure as the bottom-45 reports and the Month target page — not the
  statement income the old Low performers tab ranked on.
* **Hours online are Uber's only.** Availability comes from one source,
  `src/sources/uber_timeline.js` → `driver_timeline_event` →
  `driver_day.online_min`; no other channel files it. A person with two Uber
  accounts is credited the longer of the two each day (two apps open at once
  are one shift); an account whose trips name two people is credited to
  nobody. "No Uber hours" is said, never 0.
* **Cash rides** are `trip_ext.driver_holds_cash` (payment `cash` or
  `cash-driver`), the predicate #settlement and the driver page count.
* **Hotel share** is bookings on the `hotel` channel over the period and the
  7 days before it — the active rule's own reach.
* **Watch-list members** are stored person keys plus every platform account
  they held when saved: a later ruling in the identity register re-keys a
  person (`person_key` is generated from the register), and the list finds
  them again by account. A member found on no day shown is named, not dropped.
* **Who saved a list is not shown** (a staff email is not part of a figure,
  the target routes' rule); the access audit log holds the request.
* **The Month target page lists one more person than Low performers
  measures** (120 against 119 on 2026-10-19): someone with fares on a counted
  day but no completed trip in the 8 days to it is not active, so is asked
  nothing; the Month target page lists them "on target" against a target of
  0, Low performers leaves them out. Below target, the two agree exactly.
* **September 2026 has no target saved**, so any period reaching into it
  counts only its October days; each September day is named "No target was
  set for September 2026".
* **Two front-end traps met building it.** A CSS named page (`page:` +
  `@page name`) makes Chromium start a new sheet wherever the page name
  changes, including between the shell and the page — print one page in
  landscape by adding a plain `@page` in a `<style>` while that page is open
  instead (api/public/lowperf.js `landscape()`). And the router clones
  `#view`'s attributes onto the next page's root (app.js `freshView`): a
  class put on `#view` by one page follows the reader to the next; put it on
  an element of the page's own.
* **What a driver's day holds, measured 2026-10-19** (the 30 people of the
  bottom-45 list, 14 Sep – 13 Oct, 699 days driven): first request and last
  drop-off on 100% of days, minutes on jobs on ~100% (a booking without an
  `ended_at` is not timed; a day with none timed has no hours, not 0), km on
  100% of days with a completed trip, **Uber hours online on 93%** — the only
  channel that files availability, so a Bolt- or hotel-only day has none and
  says so. Hours on jobs are request to drop-off summed per person (the
  rollup's `on_job_min`, per person rather than per account); they are not
  hours online and must never be read as them.
* **Abandoned and declined are different things** (api/cancellation_sql.js):
  abandoned is a job the driver accepted and then cancelled (Uber
  `driver_cancelled`, Bolt `driver_cancelled_after_accept`); declined is an
  offer turned down, which only Bolt logs. The "abandoned jobs" cause is
  judged on abandoned over accepted (bookings less declined), never on
  declined, or every Bolt driver would read worse than every Uber driver.
* **The causes are held against a middle value, not a fixed bar.** Everyone
  else's median over the same days and settings moves with the season and
  the hotel switch; a cause is named only past a margin (three-quarters of
  the hours or trips, 85% of the rate, two hours later AND short days, a
  quarter of active days off AND twice everyone else's share, 3 abandons AND
  5% AND twice everyone else's rate). A rate needs 3 days driven.

## CABMAN's seat pad held against movement and bookings — measured 2026-10-20

Asked for by the operator over `#feeds` ("since there are some discrepancies
let's add a separate seat sensor table for cabman as well where we can see
seat sensor data and cabman movement data"). Built as the second table on
`#feeds`, `GET /api/vehicles/feeds/cabman` (api/feed_routes.js `cabmanSeat`).
Everything below was measured on production through the API, cache-busted,
over the 7 Dubai days 14–20 Oct, unless it says otherwise.

* **CABMAN's list is 46 cars: 41 Ecosine and 5 Egari.** That is the plates in
  the latest poll (05:45Z). `telemetry_snapshot` holds 178 CABMAN plates, and
  132 of them are no longer listed:
  - 65 were last listed at **2026-10-14 12:35Z**, moving and Engaged up to
    12:33.
  - 41 were last listed at 2026-10-07 16:25Z.
  - 26 had gone earlier: 22 last listed 2026-08-30 and 4 on 2026-09-04.

  **Not one of the 106 that went in October has ever had a booking with
  either fleet**: `last_trip_ever` is null on all of them in
  `/api/vehicles/directory`. They are the other companies' cars the Ecosine
  interface carried (Sahalat, Star Skyline, VOLYA; see "Egari's CABMAN cars
  are never asked for"). CABMAN dropped them, and the roster in
  `source_state` has marked them departed. Every one of the 46 that remain
  has bookings.
* **CABMAN's `Status` is the pad.** Over the 7 days, 22,265 readings:
  - `SeatSensorStatus` "Active" 6,304 and `Status` "Engaged" 6,304.
  - `SeatSensorStatus` "Not Active" 15,961 and `Status` "Active" 15,961.

  "Engaged" is not a meter or trip flag independent of the pad; it is the
  pad's own state. It is never a second witness for a passenger. Per
  reading it still disagrees with `SeatSensorValue > 0` on 758 of 20,631
  readings. L46706 read occupied 206 times and was never Engaged; L27976
  was Engaged 16 times and never occupied.
* **`SeatSensorValue` is a count, 0–4 this week.** The counts were 0 on 16,245
  readings, 1 on 4,671, 2 on 1,062, 3 on 272 and 4 on 15. It is stored
  flattened as `seat_occupied` (1 or more), and the count survives only in
  `raw`.
* **The pad against the bookings.** 781 completed bookings ran on the 46 cars,
  counting Uber, Bolt, Yango and hotel, and not FMS journeys. 752 had a
  CABMAN seat reading between 2 minutes before pickup and 2 minutes after
  drop-off, and **the seat read occupied during 512 of them (68%)**. An
  independent count of the same data gave 513; the one booking between them
  is a chained Uber request whose span the table clips at the previous
  drop-off, so it does not count the last ride's passenger.
  - Working pads: L64921 56/56, L75125 46/46, L44271 27/27, L77062 38/39
    and L44305 46/47.
  - Pads that read nobody all week while the car drove its bookings:
    L44295 (52 Uber, 1,415 km), L44259 (46), L45227 (34), L64998 (4) and
    L27976 (6 hotel).
  - L44286 read occupied 20 times in the week, never once during any of its
    35 bookings.
  - Pads that miss most passengers: L77059 6/17, L12615 5/16, L76092 16/23.
    L12615's full week, 13–20 Oct, was delivered to the operator as a
    workbook.
* **Fourteen of the 46 have sent nothing for a day or more.**
  - L76099 completed 17 hotel bookings this week; its unit last reported on
    **2024-04-16**.
  - The other thirteen are on cars with no booking either, mostly silent for
    months.
* **L45243's CABMAN unit does not move with the car.** It stood still through
  13 of the 36 of its 44 Uber bookings that were long enough to measure
  (10 minutes or more, with 3 or more readings inside). This is the car whose two trackers sit
  25.6 km apart at the same minute (trap below; "TRAP: on the only two cars
  with both trackers").

### Traps this added to the list

* **`/api/map/journey`'s `distance_km` walks every provider's fixes in one
  line.** On a car with two trackers it steps between them every reading:
  L45243 came to **26,528.8 km in a week**. Its own CABMAN readings measure
  1,024.7 km. The route's per-provider `occupancy_by_source` is right; the
  day's `distance_km` and `moving_km` are not, on L44251 and L45243. Measure
  movement on one provider's own fixes (api/feed_routes.js does).
* **An FMS journey sits in `trip` and is not a booking.** A per-car "bookings"
  count from `/api/vehicle/trips` includes `platform = 'fms'` rows: 57 of
  L45243's 101 that week. Read `trip_norm.is_booking`.
* **A pad is judged on seat readings, not on readings.** A CABMAN reading with
  no seat value inside a booking says where the car was, not who sat in it.
  Counting it as "seat empty" would call a unit that reports no pad "a pad
  reading nobody".
* **A short booking cannot show a car standing still.** Booking times on the
  hotel channel are loose (a 13.41 km booking completed in six minutes), and
  a 5-minute poll catches a short job twice at best. Judge "standing still"
  only on bookings of 10 minutes or more with 3 or more readings inside. A
  looser rule named L78465, a working car, "not moving with the car".
* **A hotel booking's start is not its ride's start either.** On airport
  pickups the car waits at the terminal for its guest: L27976 on 15 Oct
  "started" 10:47 and stood at Garhoud, seat empty, for an hour, and the
  booking closed 13:58. Never judge a hotel booking for standing still. Judge
  its seat from start to close, at least the distance estimate and at most
  3 hours, but let only the estimate decide where the next booking's span
  may open (api/feed_routes.js `bookingEnd` / `clipEnd`).
* **A hotel booking's span is its start plus the distance estimate, never its
  `ended_at`.** The close can come 55 hours later (L27976, 16 Oct) or 0.3
  minutes after a 42 km ride. Use the reconciler's estimate
  (`src/reconcile.js bookingWindow`). A span built on the close swallowed
  every ride after it, and a clip at the previous booking's end then
  emptied them.
* **A count over the window is not a count "since" anything older.** A unit
  last heard from in December 2025 has had more bookings since then than the
  7 days hold. Say "in the last 7 days" unless the event is inside the
  window.
* **CABMAN keeps listing a dead unit.** L76099's last reading is 2024-04-16
  and it is in the current poll. "On CABMAN's list" is not "reporting";
  judge receiving on the newest reading, as `#feeds` does.

## CABMAN vs FMS against 60 days of bookings — measured 2026-10-21

Asked for by the operator: "audit between cabman and fms about location tracking and seat sensor data for
the last 60 days. Match it with trip data and find out accuracy for both". Delivered as a PDF
(CABMAN-vs-FMS-audit.pdf). Window: Dubai days 22 Aug – 20 Oct 2026, 41,113 completed
bookings on 113 cars. Everything was read through the production read API. The numbers were then re-derived
from the raw data by an independent check, which found two defects that moved headlines; both were fixed
before release. The method mirrors `#feeds` (api/feed_routes.js `cabmanSeat`) and is applied to each
provider's own fixes.

| | CABMAN (33 cars) | FMS (77 cars) |
|---|---|---|
| bookings judged | 8,142 | 32,357 |
| a fix inside the booking | 92.7% | 95.3% |
| path ≤ 1 km of both booked ends, hotel | 62.4% of 950 | 48.7% of 788 |
| …hotel, ≥ 6 fixes (equal sampling) | 58.8% of 590 | 57.1% of 380 |
| …Yango (exact times) | — | 88.9% of 135 |
| moved with the car | 99.9% of 5,042 | 99.3% of 22,568 |
| seat read a passenger (FMS from 23 Sep) | 72.2% of 7,544 | 76.6% of 15,483 |
| seat readings with no booking that read empty | 81.6% | 97.5% |
| occupied drives ≥ 2 km with no booking | 2,477 (31,087 km) | 501 (6,149 km) |
| pads accurate both ways | 6 (+13 over-read) | 37 (+1 over-reads) |

* **Position is equal once sampling is equal.** CABMAN logs a median 5 fixes per booking and FMS 4. The
  ends test measures position and sampling together. Hotel times are loose, which caps it near 60% for
  both.
* **CABMAN's seat problem is false readings, not only misses.** 13 of its
  33 pads read passengers on at least 80% of bookings, yet read occupied on 14–61% of their
  readings when no booking holds the car. FMS has 2 units above 10%.
* **L45243's CABMAN unit is in L26356.** It sits a median 133 m from
  L26356's FMS unit over 2,977 same-minute pairs, and 17.1 km from L45243's.
  This settles the 2026-09-23 trap below ("the two devices are in different places"): on L45243 the
  CABMAN unit is misfiled. L44251's CABMAN unit is a median 12.9 km from its FMS unit and near no tracked
  car; that FMS unit moved with 500 of 501 bookings. L44289's CABMAN unit sent 3 readings in 60 days.
* FMS L59829 stood still through 27% of 286 measurable bookings, and L46185 through 10% of 560, spread
  over the whole window. Either the unit or the plate on those bookings is wrong; not settled.

### Traps this added to the list

* **A pad's detection rate alone flatters it.** A pad stuck on "occupied" catches every passenger.
  Judge a seat sensor both ways: the share of bookings in which it read a passenger, AND the share of
  readings with no booking in which it read empty. L64921 is 593 of 613 on detection and occupied on
  52% of its readings with no booking.
* **The drop-off must be looked for after the pickup.** An unbounded "closest approach to the drop-off"
  matched the drive to the rider, or a hotel car's next job up to the 3-hour close. On its own, the fix
  took CABMAN from 65.0% to 61.8% (62.4% once the misfiled units were also left out).
* **Leave a misfiled unit out of its provider's totals.** L45243's and L44251's CABMAN readings
  describe other cars. Kept in, they moved CABMAN's seat detection from 72.2% to 69.2%.
* **Only a documented collection gap is excluded.** CABMAN's Egari login was first read on 6 Oct (761
  bookings before it). A unit that simply had not reported yet counts as not reporting.
* **Uber and Bolt bookings carry no coordinates and no pickup time through the API.**
  `/api/export/trips.csv` withholds addresses and carries no FMS journeys. `/api/trip` returns
  coordinates for hotel and Yango. Uber's job stages (DJ_PICKUP etc., `driver_timeline_event`) would
  give exact pickup times, but no read endpoint serves them in bulk.
* **This sandbox cannot reach the database.** Raw TCP to `fleet-dashboard-db`:25060 times out, because
  only HTTPS leaves the box. Audits go through the read API: `/api/track` for 60 days per plate is 1–3.5 MB
  and about 2 s, and `/api/map/journey` per plate-day is the only bulk source of FMS's live seat count.

## Wires month by month — measured 2026-10-21

Built as "Month by month" on `#payouts` (FIX-STATUS MON). Production at 03:40Z, whole record:
**349 transfers**, Uber and Bolt both fleets, 23 Dec 2024 – 19 Oct 2026.

* **Two bases, never one passed off as the other.**
  - **Reached the bank** is by the date the money arrived. A Monday wire pays the Mon–Sun week
    before it, so a month's last days arrive in the next month: September's last week arrived on
    5 October.
  - **Earned** is `driver_payout_day.earnings` over the month's own days. That is Bank
    reconciliation's "bank payout". For October it was AED 562,135 over all 21 days to date.
* **Our figure exists from 2026-02-06 (Uber), and the first two settled weeks are not
  comparable.** The 9 Feb wire's week has rows on 3 of 7 days. The 16 Feb wire's week has rows
  on 7 of 7 days and 1,078 driver-days, yet sums to AED 36,289 against a wire of AED 184,724.
  From the week settled on 23 Feb, every week is within about 1.5%. A sum over all comparable
  rows is therefore dominated by February: the totals line under the wire table reads
  +AED 362,986 over the record.
* **Uber's wires by arrival month**, AED: Sep 2025 900,056 · Dec 2025 1,065,793 · Mar 2026 290,690 ·
  Jun 2026 395,213 · Sep 2026 696,932 · Oct 2026 (to the 21st) 572,963. Bolt wires were
  AED 3,000–26,000 a month. Yango publishes no transfer, so it is in neither column.

### Traps this added to the list

* **"Days with rows = days in the period" does not mean a week is fully covered.** The 16 Feb
  2026 week passes that test and holds about 20% of the money. A coverage test on days alone
  would have counted it.
* **A month built from wires and a month built from earnings differ by a week of money at every
  month end.** Comparing them as if they were one quantity makes every month look short or long.
  Compare a wire only with the week it settles, and show the earned month beside it as its own
  column.

## What the fleet receives from Uber and Bolt — measured 2026-10-22

Asked by the operator after a table of gross fares: "what does the fleet receive?" Read from
production through `/api/finance/payouts/reconcile` (every transfer), `/api/trend/monthly`
(gross) and `/api/settlement/mix?platform=` per month (the `cash` class).

* **Two flows, never one.** The bank gets the weekly transfer. The cash a rider hands the
  driver never passes through Uber's or Bolt's books; it sits with the driver until handed in.
  "Received" is bank + cash, and the two have different month bases: the bank month is the
  month a transfer ARRIVED, the cash month is the month of the trip.
* **Whole record, per AED 100 of gross:** Uber 61.6 to the bank + 15.4 cash with drivers;
  Bolt 30.0 to the bank + 49.0 cash. Bolt's take is therefore about 21. Bolt publishes its
  commission only in the balance ledger (`commissions_in_app`, `commissions_cash`), stored
  since 2026-09-23 and served by no read route, so that 21 is a remainder, not a reading.
  Totals: bank AED 11,573,840 (Uber 11,169,503 · Bolt 404,337) = the reconcile route's own
  `totals.wire`; cash AED 3,453,275 (Uber 2,793,897 · Bolt 659,378).
* **Uber, three closed statement weeks 7–27 Sep 2026, both fleets:** statement fare
  842,722.45 against trip gross 845,885.30 (99.6%); service fee −210,774.95 (25.0 per 100);
  tax on the fee −10,815.13 (1.3); tips +4,835.70; cash collected −121,415.96 (14.4);
  transfers of 14, 21 and 28 Sep 542,595.21 (64.4). The transfers exceed
  fare − fee − tax + tips − cash by about 35,700 (4.2 per 100): the reimbursements
  (Salik, Sharjah surcharge, airport fees) that `api/reconcile_routes.js` already names as
  the floor under the Uber gap. Repaid costs, not income.

### Traps this added to the list

* **The trip-level `cash` class understates Uber's cash by about 10%.** Same three weeks:
  `settlement/mix` cash AED 109,862.95 against the statement's `cash_collected` 121,415.96.
  The statement is Uber's own figure; quote the trip figure as a floor for Uber.
* **`/api/earnings/components` counts only statement periods wholly inside the window.** Ask
  it for September and it answers 7–27 Sep (`first_period`/`last_period`), not a month. Read
  those two fields before calling anything from it monthly.
* **The dashboard's Bolt "money" is the gross.** `/api/finance/daily?platform=bolt` reports
  `money_source: "fares"`, because no Bolt payout is tied to a period. Bolt's bank share is
  30% of that figure; nothing that reads "money" for Bolt is what reached the fleet.

## Gross per car by month — measured 2026-10-23

Asked for: every Tesla's revenue by month for a year, with its model year. 80 Teslas in the
register (Model Y 2023 ×54, Model Y 2024 ×10, Model 3 2024 ×10, Model Y 2025 ×6; make, model and
year from `vehicle_plate`, Uber's profile first). Nov 2025 – 22 Oct 2026: AED 4,304,508 gross,
AED 383 per day worked; Model Y 2025 501 a day, Model Y 2023 379, Model Y 2024 376, Model 3 2024
283. Three Model Y 2023 (L25970, L44279, L45199) had no booking in the twelve months.

* **Per-car gross is `/api/vehicle/earnings` `daily[].fares`, summed by month.** Every booking
  carries its plate (278,153 of 278,390 over Oct 2025 – Oct 2026), so the plates hold the whole
  fleet's fares.

* **Per-car distance is the directory's `km`, month by month** — booked km, pickup to drop-off,
  over bookings that carry a distance (78–90% of bookings; the rest are cancellations). The
  income rule does not touch it, and its `days` equals the days with a booking in the earnings
  route's `daily` (0 mismatches over 80 cars × 13 months). It is not odometer distance: empty
  km between trips exists only for cars with an FMS tracker. Nov 2025 – 22 Oct 2026, per day
  worked: Teslas 84 km, the 60 other registered cars 113 (BYD Han EV 115, Polestar 4 111,
  Lexus ES 78, Toyota Highlander 69); the Teslas ran 26–36% less every month. Gross per km is
  flat across the Teslas (AED 4.44–4.61), so their lower takings are distance, not price.

* **The car or the driver** (asked the same day). Read per car from `/api/vehicle/drivers`
  (`vehicle_driver_day`: plate × day × account × channel; its revenue is within about 2% of the
  trip fares per car-month), folded to one person per `ALIAS_KEY` / `foldName` exactly as
  `personKey()` folds, into person-days in one kind of car (94 of 28,974 split across a Tesla
  and another car, left out); each day indexed to the fleet's mean person-day in its month.
  Tesla days index 0.85 against 1.10. 69% of Tesla person-days are by 87 people who never drove
  another car (index 0.77); the 60 who also drove another car 10+ days ran 1.05 in the Tesla
  against 1.06 in their other cars. The 48 with 10+ days in each: −3% in the Tesla
  (days-weighted, bootstrap 95% −9% to +3%). Ranked split-half (odd days rank, even days
  compare, so luck does not pass for skill), the top half ran −2% in a Tesla. So the Tesla gap
  is mostly the lineup, not the car.
* **…and where that stops, measured the same day by an independent recompute and an adversarial
  review.** Utilisation is the larger gap: 39% vs 74% of calendar car-days, 56% vs 78% between
  each car's first and last booking, 77–81% vs 91% among cars that worked in Sep/Oct; 28 Teslas
  had no booking 1 Sep – 22 Oct (18 last booked before June) against 3 other cars, and in most
  idle Tesla spells the car's last driver kept working in another car. Teslas carry 1.04 drivers
  per working car-day against 1.12, 14% of trips on Bolt against 9%, AED 51.55 per Uber trip
  against 53.88. Same driver by model, pooled over days, people with 10+ other-car days:
  Model Y 2023 1.00 (0.94–1.06, 50 people), Model Y 2024 0.89 (0.77–0.98, 16), Model Y 2025 1.01
  (6), Model 3 2024 0.98 (4 — untestable). Same driver within one month (41 driver-months, 32
  people): median 0.81 (0.76–0.96), pooled 0.88. So: operational for the Model Y 2023 and for
  utilisation; not settled for the parked cars (the data holds bookings, not why a car stopped),
  the Model Y 2024, or a car effect up to ~15%. Age and make are mixed: 56 of the 60 other cars
  are 2025, 54 of the 80 Teslas 2023. The idle-capacity figure that survives (Teslas in service
  to the other cars' rate plus the 7 parked since Jul–Aug, 1 Sep – 22 Oct) is AED 277k gross;
  673k needs every parked car drivable and ~31 more drivers a day.

### Traps this added to the list

* **Ranking drivers on the days you then compare them on manufactures the result.** Ranked on
  all their other-car days, the top quarter "fell" 8% in a Tesla and the bottom quarter "rose"
  7% — regression to the mean. Ranked on odd-dated days and compared on even-dated ones, the
  top quarter is −2% and the bottom +2%.
* **The Vehicles directory's `revenue` is not gross from February 2026.** It follows the income
  rule one channel at a time, so once Uber payouts exist it carries Uber as the drivers' net
  payout (`attributed`) and drops Uber's fares. Summed over all plates it equals the fleet's gross
  to the dirham for Oct 2025 – Jan 2026 (e.g. 1,779,338 of 1,779,452 trip value in Oct 2025), then
  falls to 9% (Feb), 4–5% (Apr–Jun) and 9–17% (Jul–Oct) of it. For gross per car use the earnings
  route above; for the Teslas the two agree exactly through January (883,551 in Oct 2025).

## Uber money before 5 Apr 2025 — not in the product, not at Uber, in the company ledger — measured 2026-11-04

Asked for a two-year performance report, the first draft printed Dec 2024 – Mar 2025 as "Bolt
only — Uber not collected" and Period A's gross as AED 7.84m. The operator: *"there's uber gross
income data fix it."* There is — just not anywhere the product or Uber's API can reach any more.

**What the product holds** (`/api/money/sources`, `/api/finance/payouts`, `/api/coverage`): no Uber
money of any kind before 2025-04-05. Trip fares (`uber_trips`) start 2025-04-05; Uber's
organisation report (`platform_account_day`) and the wire register (`platform_payout`) start the
same week; components 2026-02-09; the GraphQL breakdown 2026-02-06; the workbook import
(`statement_import`) 2025-09-01; REST payments 2026-08-17. The payout walk's floor is the earliest
Uber TRIP (`src/sources/uber_payout.js`, "THE WALK REACHES BACK AS FAR AS THE FLEET HAS WORKED"),
so the days before it were never asked for, although the fleet was earning on Uber throughout.

**What Uber still serves:** nothing for those months.
`/api/probe/uber/report-columns?type=REPORT_TYPE_PAYMENTS_ORGANIZATION` answered *"invalid date
range"* for the one-day windows 2024-12-02, 2025-04-04 and 2025-05-01. `/api/probe/uber/window`
found 0 GraphQL earner rows and 0 REST earner-payments for 2–8 Dec 2024 and 3–9 Mar 2025. The ~17.6-
month horizon above holds; on this date it starts after 2025-05-01.

**What does exist:** the operator's Drive ledger, `Ecosine_Consolidated_Ledger` (consolidated again
in `ARKS_Master_Ecosystem_Ledger`), category "Limousine Revenue". It records every weekly Uber wire,
as "uber payment emirates nbd till …" for Ecosine (from 2023-10-30) and "… adcb till …" for Egari
(from 2024-11-11; Emirates NBD before April 2025).
* **It is exact.** Of the 110 Uber credits since 2025-04-07, 108 equal Uber's own register to the
  fils, 104 of them on the same date. The two misses are a rounding (20,995.00 against 20,995.11)
  and one entry booked at 74,602 against Uber's 70,451.88 (Egari, 2025-11-10).
* **Use its DATE, not its label.** The date is the wire's Monday, or one or two days after it.
  Egari's "till …" label lags that date by a week from mid-December 2024. Each wire pays the
  Mon–Sun week before its Monday.
* **One week of true gross exists too.** `Copy of UBER Report 1-22` in the same Drive is Uber's
  raw transaction export for Ecosine: 3,366 rows, 15 Dec 05:30 – 23 Dec 03:48 Dubai. Work week
  16–22 Dec 2024: fares 157,220.28, service fee −39,308.15 (25.0%), cash −30,679.11. It nets to
  97,069.22, which is the 23 Dec wire in the ledger to the fils. The 16 Dec wire, 122,069.56, is its
  `so.payout` row.

**Gross ÷ wire is measurable and is NOT a constant.** Over the 82 settled weeks 2025-04-07 …
2026-11-01, trip fares (`/api/finance/daily?platform=uber&fleet=…`) were divided by the register's
wire for the same Mon–Sun period:

| fleet | pooled | weekly p10–p90 | monthly range |
|---|---|---|---|
| Ecosine | 1.609 | 1.52–1.71 | 1.51–1.77 |
| Egari | 1.642 | 1.52–1.80 | 1.52–1.80 |

The ratio drifts: about 1.77 in summer 2025 and 1.51–1.59 through 2026. In-period, for the Ecosine
week above, it was 1.620. Anything built on it is an ESTIMATE and must be printed as one.

**Used once, in the report and not in the product.** Uber gross for 4 Nov 2024 – 4 Apr 2025 was
estimated as AED 5.40m (5.06–5.94m at the lowest and highest monthly ratio). By month: Nov (4–30)
944.8k, Dec 969.6k, Jan 1,161.7k, Feb 1,366.4k, Mar 846.5k, 1–4 Apr 116.0k. The in-period check
(16–22 Dec) estimated 156,157 against 157,220 actual (−0.7%). With it, Uber + Bolt for the whole
year is AED 13.23m (2024–25) against 12.29m (2025–26), ≈ −7%. That is ≈ +17% to 4 April and
−26% after. The method: each ledger wire × its fleet's pooled ratio, spread evenly over the seven
days of the week it pays. For 31 Mar – 6 Apr, the fares measured on 5–6 Apr are subtracted first,
so nothing is counted twice.

## ntfy phone alerts — built 2026-10-20

The credential banner's verdicts (`/api/auth`, `authHealth` in
api/auth_routes.js), pushed to the operator's phone through ntfy when a row
changes. api/alerts.js runs in the API every 5 minutes, and src/ntfy.js posts
the alert. FIX-STATUS NTFY has what is sent, at which priority, and why.

* **Setup.** In the ntfy app (Android or iOS), subscribe to the topic held in
  `NTFY_TOPIC`, on server `NTFY_URL` (default https://ntfy.sh). Set it on the
  Settings page under "ntfy (phone alerts)" or as an app env secret. Empty
  means off. The first pass after a topic is set sends "Fleet dashboard alerts
  are on", listing everything currently wrong. That message is the
  end-to-end proof.
* **The topic is the lock.** On ntfy.sh anyone who knows the topic name can
  read every message and post to it. Treat it as a credential: long, random,
  never in the repository. Messages carry credential KEY names, fleets and the
  banner's reason ("refresh token expired …"), never a value. For a private
  channel, use a self-hosted server or a reserved topic with `NTFY_TOKEN`.
* **Timing.** A change is pushed once the source has been observed again and
  still says it: a later run of that source, or a re-check of the credential.
  So a real stop reaches the phone one run after it is recorded — about 10
  minutes for CABMAN, about 35 for the half-hourly sources — and a refusal
  that the next run clears is never sent. A pure stall is pushed after two
  passes (the silence is the evidence), anything else after an hour at most,
  and a credential is told at most once per 30 minutes. **Do not confirm by
  watcher passes:** a half-hourly source's verdict from one failed run
  survives every pass until its next run (found by review, 2026-10-20).
* **One row per credential, not per surface.** `credential_state` keeps one
  row per provider|fleet|credential and overwrites `surface` on every write
  (a healthy Bolt run ends on getPayouts; an expired token is written on
  orderHistory). Anything that remembers a banner row must key on the
  credential, or a recovery and the next fault land on different keys.
* **Re-announcing.** `alert_state` (schema_v110) holds what was last TOLD.
  To make the watcher say hello again (for example after changing the topic),
  `DELETE FROM alert_state`. The next pass sends the "alerts are on" summary.
* **What it does not watch.** Sources with no credential row: `events`
  (GDELT, routinely throttled), `external` (weather) and `ledger` (manual).
  It also cannot see the API's own death. The worker's death shows through
  the stall clocks.
* **ntfy.sh limits** (docs.ntfy.sh/publish, read 2026-10-20): a message over
  4,096 bytes is sent as an attachment (clipped at 3,900 here). Requests are
  limited per visitor and refill at one per 5 seconds, and **ntfy.sh allows
  250 messages a day**. The watcher sends at most one message per 5-minute
  pass (288 a day at the very worst, and only if a row changed on every
  pass), and the 30-minute quiet gap per row keeps real traffic far below
  that.
* Reachable from this sandbox through the proxy (`GET https://ntfy.sh/v1/health`
  → `{"healthy":true}`, 2026-10-20).

## What the system audit of 2026-11-12 measured: providers, platform, load

Measured 01:20–02:20Z on 2026-11-12 against production `52cbf9d`. The
report and its priorities are in HANDOFF 0.16. This section records only what
is new here, or what contradicts a line above, so that nobody has to measure
it again.

**Providers**

- **Bolt's `getCompanyEarnings` does not exist.**
  - The gateway answers `404 "Route POST:/fleetIntegration/v1/getCompanyEarnings not found"`.
  - The nightly probe asks for it (`src/probe.js:581`) and files the answer as "the money this channel has never delivered". The route is absent, not empty.
- **Bolt's portal `getFleetBalanceDetails` rate-limits.** It returned HTTP 429, retried once after 1 s, 15 times in four hours of worker log.
- **FMS `GetAlertData` answers HTTP 400 for some windows, with an IIS HTML error page.**
  - This happened 22 times in four hours of worker log.
  - Over the same hours the collector's alert count kept rising (Ecosine 18,296 → 21,842).
  - This is separate from H96's "Authentication failed" for windows past retention.
- **Every driver's Uber profile was refused on 11-09.**
  - 119 of 119 for Ecosine and 46 of 46 for Egari (`/api/status`). The last rating stored is from 10-26.
  - Meanwhile `/api/auth` reads the credential `ok`, and `/api/probe/uber/driver` answers.
  - The probe leaves out the personal-data fields the collector asks for (`src/sources/uber_profile.js:84-87`), so a green probe does not prove the collector's query.
  - The cause is unverified. The next run is 11-16 00:20Z.
- **YoCharge has a rate limit.**
  - It answered 429 on `/open/v1/users/` during the wallet refresh at 11-11 23:18Z, and 0 rows were stored.
  - The client retries only on 502–504 (`src/sources/yocharge.js:115`).
  - The YoCharge section above says no rate-limit headers were seen; the limit exists all the same.
- **The analyst's model plan is exhausted.**
  - It answered "The Token Plan usage limit has been reached" (HTTP 402) at 11-11 23:10Z.
  - The desktop #analyst page says so. The phone says "has not run yet" (`api/public/m/screens.js:2360`).
- **GDELT throttles most runs, with HTTP 429.**
- **The Hijri cross-check times out on every run, with an AbortError.**

**Platform** (DigitalOcean API, read-only)

- **The live commit.** `active_deployment.services[].source_commit_hash` names it; see HANDOFF §9.
- **The build.** Both components build from `collector/Dockerfile`, which:
  - uses `node:20-slim` (`node:22-slim` from the 2026-11-12 batch);
  - copies `package.json` only, with no lockfile (the lockfile and `npm ci` from the same batch);
  - has no `.dockerignore`.
- **Alerts and logs.**
  - There are no app alerts, no uptime checks and no `log_destinations`.
  - Run logs cover only the current container. The worker restarted at 21:44Z on 11-02 and on 11-09 with no deploy, and nothing records why.
- **The database, `fleet-dashboard-db`.**
  - PG 16, `db-s-2vcpu-4gb`, one node, 60 GiB, 8 daily backups (the newest 5.95 GB). *Resized 2026-12-18 11:05 UTC to
    `db-s-4vcpu-8gb`, 140 GiB — see "The database was too small" below.*
  - **No trusted sources**: it accepts connections from any address that has the password.
  - DigitalOcean's default CPU, memory and disk alerts are on.
- **Memory over 14 days.** The API peaked at 81.9% of 512 MB and did not restart. The worker peaked at 34.8%.
- **October cost of this app's resources: $74.90 before VAT.**
  - Database $48, plus $12.90 for its disk.
  - Two basic-xxs containers, $10.
  - The `fleet-egress` droplet, $4. Nothing in the code or the git history references it.

**Load** (19 hours of API log, 11-11 07:00Z → 11-12 01:44Z)

- 4,502 queries ran at or over `SLOW_QUERY_MS` (2,500 ms): median 4.6 s, p90 12.7 s, max 71 s.
  - 720 of them took 10 s or more, and 36 took 30 s or more.
- The most frequent slow queries:
  - the per-person day roll-up (245);
  - the per-source percentile (176);
  - platform bookings (167);
  - the five dataset-coverage counts (154 each). These are one per `/api/coverage` computation, roughly every 7.4 min.
- `/api/coverage` measured 16.9 s, 19.3 s and 32.7 s cold.

## Operations basics — health, client address, deploy, CI (2026-11-12, branch fix/ops)

What the OPS workstream learned that is not written down above. FIX-STATUS "OPS" has the rows.

### Traps this added to the list

* **A memory-only route is only as fast as the middleware in front of it.**
  `/api/health` never touched the database, yet it waited on it: it was
  registered below `app.use(access.identify)`, and identify() runs
  `svc.getConfig(db)` for every `/api` path before any route. Anything that
  must answer while the pool is full (the platform's probe above all) has to
  be registered ABOVE the access layer — it now is, in api/server.js — and a
  test of it must stand a stuck identify() behind it
  (test/ops_health_budget.test.mjs), because a test with a fast database
  cannot tell the two orders apart.
* **On production `req.ip` is not the reader.** Responses carry
  `server: cloudflare` and `cf-ray` (measured 2026-11-12), so a request passes
  Cloudflare and then App Platform's router before it reaches the container,
  and `trust proxy` 1 makes `req.ip` the address the nearest proxy reported —
  possibly a Cloudflare edge shared by unrelated readers. The request budget
  keys on `do-connecting-ip`, then `cf-connecting-ip`, then `req.ip`.
  **Assumed, not verified:** that App Platform sets `do-connecting-ip` to the
  reader's address and overwrites a client-sent one. Nothing reachable from
  the sandbox echoes request headers. `/api/health`'s `rate_limit` block
  reports, by header NAME only, which source keyed the last request
  (`key_source_last`), this one (`key_source_this_request`) and every request
  since boot (`key_sources_since_boot`): after the deploy, read it through the
  public URL. A stream of `req.ip` means neither header arrives.
* **Express routes case-insensitively and ignores one trailing slash,** so
  anything that classifies a request by its path (a budget, a gate) must
  lower-case it and drop the slash first: `/api/Probe/uber/rest/` reaches the
  probe handler. The access gate refuses a capitalised `/API` prefix and a
  trailing slash, but not capitals after the prefix.
* **The live spec now has a record and a check.**
  `collector/deploy/app-spec.redacted.yaml` is the spec as measured on
  2026-11-12, with every value replaced by `<set in DigitalOcean>`; it cannot
  be applied as it stands (it would blank every variable). `node
  bin/app-spec.mjs --check` (DO_APP_ID + DIGITALOCEAN_TOKEN, or `--token-file`
  outside the repo) says whether production still matches it. Until
  `COMMIT_SHA` is added in DigitalOcean the check reports that drift on each
  component — plus anything the audit brief got wrong (`source_dir` and
  `dockerfile_path` were stated by it, not read from a raw spec dump).
* **`/api/health`'s `commit` needs `COMMIT_SHA = ${_self.COMMIT_HASH}`.**
  `_self` is the component the variable sits on; `COMMIT_HASH` is the commit
  DigitalOcean built it from. A reference that is not resolved can reach the
  process as its literal text (not observed here; assumed, defensively), so
  the API refuses any value containing `${` and says so (`commit_reason`)
  rather than print it as a commit. Adding the
  variable is a spec change, so it redeploys the last BUILT commit (trap 25):
  add it, then `node bin/deploy.mjs`.
* **`process.exit()` straight after a burst of `console.log` truncates output
  read through a pipe.** stdout to a pipe is asynchronous in Node here: the
  runner's `--list` printed 300 lines and exited, and a reader on the other end
  of a pipe got 8,806 bytes — half the list, differently cut on every run.
  CI reads every log through a pipe. Write long output in one piece and wait
  for it to drain (`process.stdout.write('', cb)`) before exiting; the runner
  now does so for `--list` and for its final summary.
* **A test can need a browser without importing one.**
  `numbers_audit_identity` imports nothing of playwright; it spawns
  `bin/numbers-audit.mjs`, which launches Chromium through `test/browser.mjs`.
  Any rule for "which tests need a browser" must follow spawned bin/ scripts
  as well as imports (test/run_all_lib.mjs does). 88 of 397 files need one.
* **CI on GitHub: what it can and cannot run.** `.github/workflows/ci.yml`
  runs on pull requests into the production branch and by hand. A manual run
  (`workflow_dispatch`) is only offered once the workflow file is on the
  repository's DEFAULT branch — GitHub's rule, not this file's. The runner's
  default parallelism is CPUs − 1, which is ONE on a two-CPU runner (GitHub's
  standard runner for a private repository), so CI passes `--jobs=2` and splits the
  suite in four shards. Not allow-listed, and liable to fail CI at certain
  hours for reasons of the clock rather than the code: `payout_scope` (20:00–
  24:00 UTC) and `forecast_yoy` (a month boundary) — system audit 2026-11-12.
* **`trust proxy` is still 1 with Cloudflare in front.** api/server.js's own
  comment says the hop count must be counted, never guessed, if a CDN is put in
  front. Cloudflare now is (above). Whether App Platform's router already
  folds Cloudflare's hop into the one it reports is not measured, so the count
  was left alone: `req.ip` feeds the sign-in throttle and the ledger's audit
  column, and a wrong count there is a forgeable address recorded as fact.
  The request budget does not depend on it unless neither connecting-ip
  header arrives.
* **Production's `/api/health` before this branch** (GET, 2026-11-12 04:2xZ,
  production `52cbf9d`): `{"ok":true,"migrating":false}` and nothing else —
  no commit, no front end — served `cache-control: private` through
  Cloudflare (`server: cloudflare`, a `cf-ray`). `/sw.js` served
  `const VERSION = 'fleet-714b035d76ad'`: `fleet-` + 12 hex, the string the
  new `frontend` field reports from the same `shellHash`. After the deploy,
  health should carry `commit`, `frontend`, `started_at`, `uptime_s` and
  `rate_limit`, with `cache-control: no-store`.
  Re-measured by the review, 2026-11-12 ~05:40Z: the same two answers
  (`{"ok":true,"migrating":false}`, `cache-control: private`, and
  `fleet-714b035d76ad`).

### What the review of fix/ops added (2026-11-12)

* **A loopback caller is not necessarily "the system".** The assistant's
  tool calls (`api/agent_routes.js`, `fetchApi`) come from 127.0.0.1 carrying
  the ASKER's cookie and no internal token, so a budget that exempts only
  token-bearing loopback calls (isInternal) puts every conversation on the
  server under one `127.0.0.1` key, and — worse for the deploy check —
  counts every tool call as `req.ip`, the source whose presence means "the
  platform sends neither connecting-ip header". `selfCall()` in api/ops.js
  (a loopback socket and none of X-Forwarded-For, Forwarded, X-Real-IP,
  do-/cf-connecting-ip) is the rule; health counts self-calls apart, as
  `self_calls_since_boot`. Anything that classifies callers by address has to
  know about this path: a per-asker loopback fetch is not a reader and not
  the warmer either.
* **The house's own tools reach production from ONE address, and after this
  deploy they share one budget.** `bin/live-ui.mjs`, `bin/prod-mirror.mjs`,
  `bin/page-audit.mjs` and `bin/live-audit.mjs` all fetch production from the
  sandbox's egress address, so together they get 600 reads a minute. A full
  render audit through live-ui is "something over a thousand upstream
  requests" (its own header); run sequentially that has stayed well under the
  budget, but parallel browser contexts can pass it, and the page then shows
  the 429's reason ("too many requests from this address — try again in N
  seconds") — a refusal, not a product defect. Run audits one context at a
  time, or set `RATE_LIMIT_READS_PER_MIN` higher for the pass (a spec change:
  it redeploys the last built commit, trap 25).
* **Production runs Node 20; CI and this sandbox run Node 22.**
  `collector/Dockerfile` is `FROM node:20-slim`; `.github/workflows/ci.yml`
  uses Node 22 (as its brief specified) and the sandbox has v22.22.0. A green
  run therefore does not prove the code runs on production's runtime: an API
  that exists only from Node 21/22 (`Object.groupBy`, `Promise.withResolvers`,
  the new `Set` methods) passes `node --check` and every test here and throws
  on production. None is used in src/, api/ or bin/
  today (grep, 2026-11-12). Either move the Dockerfile to Node 22 or give CI a
  Node 20 leg before relying on CI for this.
  **Resolved at integration (2026-11-12):** the Dockerfile is now
  `FROM node:22-slim` and installs with `npm ci --omit=dev` from the committed
  lockfile, so production, CI and the sandbox run one major version and one
  dependency tree. Node 20 had left support on 2026-04-30.
## Data retention and restore — built 2026-11-12 (FIX-STATUS RET)

**What the big tables held**, read off production `/api/coverage` at 03:36Z on 2026-11-12 (one
request, 16.5 s):

| table | rows | span | median per day |
|---|---|---|---|
| telemetry_snapshot, cabman | 281,758 | collected from 2026-08-21 (captured_at back to 2024-04-16: dormant units' last fixes) | 3,450 |
| telemetry_snapshot, fms | 1,010,548 | collected from 2026-08-21 | 12,327 |
| telemetry_snapshot, uber (status rows) | 156,574 | from 2026-08-16 | 1,992 |
| alert | 905,818 | 2026-05-22 → now, 174 days with data | 5,136 |
| driver_timeline_event (`timeline:uber`) | 633,225 | from 2026-08-16 | — |
| trip | 704,884 (bolt 50,416 · fms 279,929 · hotel 4,644 · uber 367,600 · yango 2,295) | — | — |

The "447,543 alert rows" earlier in this file (Two feeds nobody reads) was the whole table on
2026-09-07, not one day's rows: the table doubled in about two months, consistent with ~5k a day.

**What retention does** (src/data_retention.js; docs/BACKUP-RESTORE.md for restores): telemetry
tracker fixes are thinned — never emptied — past max(400 days, the weekly backfill's window + 7 days);
alerts are kept unless `RETENTION_ALERT_DAYS` opts in (floor 365); timelines, trips and the run log
are kept. `RETENTION_MODE` is dry_run until the operator says on. With the defaults nothing collected
is thinned before the pass of 2027-09-26 (2027-08-29 at the earliest if `RETENTION_TELEMETRY_DAYS` is
lowered to the backfill floor); computed with `telemetryCutoff`, not estimated.

### Traps this added to the list

- **Anything that deletes telemetry inside BACKFILL_MONTHS rewrites the unauthorized-journey
  record.** `reconcile()` runs at the end of EVERY collection window — the 3-day incremental, the
  30-day catch-up and the Sunday backfill over 12 months — and `writeWindow` DELETES the window's
  occupancy segments and re-derives them from the fixes it reads (src/reconcile.js). Thin a fix the
  backfill still reads and next Sunday's segments come from coarser data, verdicts included. The
  retention floor exists for this; raising `BACKFILL_MONTHS` after a thinning pass walks reconcile back
  into thinned days, and the pass warns about it every night until it stops being true.
- **The full rollup re-derives online hours from every timeline event, and deletes what it did not
  recompute.** `refreshOnlineHours` / `refreshDriverDays` with `since = null` (22:40 UTC daily and at
  every boot) read the whole of driver_timeline_event; `DELETE FROM driver_online_hour WHERE
  computed_at < t0` has no day bound on that pass. Uber serves 31 days of timeline, so deleting old
  events would erase the derived history the next night. Do not prune this table without first
  bounding those two passes.
- **Two identical indexes: the planner picked the NEWER one on a tie** (PGlite, EXPLAIN with seq and
  bitmap scans off). The first draft of v115 assumed the older. And `pg_stat_user_indexes.idx_scan`
  is history, not preference: telem_plate_time_idx served every scan alone until v7 created its
  twin, so only a ZERO beside a non-zero count proves which one the planner does not use.
- **A new route that reads telemetry fixes or alerts over a window the reader picks must be added to
  `READERS` in api/data_retention_notes.js**, or once retention has run "on" it shows a thinned range
  as complete. The test checks every listed path exists; it cannot find the route you forgot.
- **The schedule-collision check used to see literal "M H" crons only**; steps and lists hid real
  collisions (payout walk `20 */2` on the 22:20 probe and the Monday 00:20 profile pull; the Saturday
  roster sweep on the 23:40 payout audit). test/collector_invariants.test.mjs now expands every cron
  and prints them; it fails only on the retention minute, since the others are not this change's to
  move.
- **A cron expression inside a JS block comment closes it**: `20 */2 * * *` contains `*/`. The whole
  test file then fails to parse with "Unexpected token '*'". Write "minute 20 of every second hour".
- **`VACUUM` cannot run inside a PGlite multi-statement `exec`** — the string is one implicit
  transaction. Give it an `exec` of its own.
- **A restore changes DATABASE_URL; SETTINGS_KEY must not change.** src/settings.js:11-13 derives
  the AES-GCM key from SETTINGS_KEY, falling back to DATABASE_URL. Production sets SETTINGS_KEY on
  both components, which is the only reason a restore would not silently turn every stored
  credential into "not configured". `bin/restore-drill.mjs` proves the key against the stored
  secrets without printing one.
- **The Arkiv focus pass folds any block over 15 words** (api/public/focus.js LEAD_WORDS), including
  a panel's most important sentence. The retention panel's "dry run — removes nothing" was folded
  into "2 notes" on its first render; facts that must be read go one short line each.
- **A retention boundary that says only where the policy stopped lies about the range before it**
  (review of 2026-11-12). The first draft wrote the alert boundary on any "on" pass with nothing
  left before the cutoff — removed or not — and pages compared only the window's START with it, so a
  window before the first row ever collected was told its rows were removed. Keep the cursor
  (`done_before`, where the next pass resumes) apart from the claim (`[removed_from,
  removed_before)`, written only for rows really removed) and test a window's BOTH ends against the
  claim.
- **A header-borne note does not survive the browser's stale-while-revalidate copy.** data.js
  `api()` paints from `swr` before the live answer arrives, and redraws only when the BODY changed,
  so a note sent as a response header (x-fm-retention; x-fm-withheld has the same shape) is missing
  on every repeat visit unless it is stored with the copy. And a slow answer that lands after the
  reader moved on notes onto the next page unless the note is tied to the render that asked
  (`retentionGen`).
- **Node's connection errors print the host bare.** `getaddrinfo ENOTFOUND <host>` and `connect
  ECONNREFUSED <ip>:<port>` carry no `postgres://` and no `host "…"`, so a scrub keyed on those
  patterns leaks the address. Redact the URL's own parts (bin/restore-drill.mjs `urlParts`).
## Passkeys and single sign-on — built 2026-11-12 (PKY)

Not a provider feed: two more ways to sign in (docs/FIX-STATUS.md section PKY, ULM-DESIGN "As built,
2026-11-12"). Both are off until the Owner turns them on. The single sign-on provider is configured
from the environment only (`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, optional
`OIDC_NAME`), and passkeys and the return address follow `PUBLIC_URL`, also from the environment.

### Traps this added to the list

* **`Buffer.from(s, 'base64url')` skips characters outside the alphabet without a word.** Measured:
  `'ab$$cd'` decodes as `'abcd'`. Two different strings then name the same credential, or a value
  that is not base64url at all passes as one. Check the alphabet first (api/access/webauthn.js
  fromB64url).
* **WebAuthn will not use an IP address as the RP id.** A harness on `http://127.0.0.1:…` cannot
  make or use a passkey; `http://localhost:…` can (a secure context, and a valid RP id). The browser
  test runs on `http://localhost:8310` for that reason, and `PUBLIC_URL` on the platform must be the
  site's https host, never an address.
* **Three two-step codes per person per thirty seconds, in tests.** The server accepts the step
  either side of now and refuses a step it has already seen (the replay rule), so a test that signs
  a person in and re-confirms several times in a few seconds runs out of codes and fails with "that
  code is not right" — a test fault that looks like a server fault. Track the last step per person,
  and re-confirm only when the session's own ten minutes have run out
  (test/access_passkey_sso.test.mjs `code`, `freshStepUp`).
* **A passkey removed on the server stays on the device.** The authenticator keeps offering it, and
  with no email typed it may offer it first; the server then refuses it as not registered (and now
  says it may have been removed, and to delete it from the device too). The browser test deletes it
  from its virtual authenticator, as a person would: before that, 2 runs in 3 failed a later passkey
  sign-in. (WebAuthn L3's `signalUnknownCredential` could tell the device; not used yet.)
* **A harness page that renders one module must load `who` first.** app.js loads it at boot; the
  "confirm it is you" dialog reads `who.user.totp` to ask for a code or a password, and without it
  asked an Owner with two-step for a password.
* **Unlinking single sign-on re-opens the account to the next holder of its address** (review,
  2026-11-12). The provider's subject decides only while a link exists; with none, the first verified
  sign-on for an address links by the address. So for a mailbox the company gave to somebody else the
  link is the protection (the new holder is refused, `other_identity`) and the right action is to
  offboard the old account; unlinking is for the provider ACCOUNT changing hands. The same holds for
  anyone who never used single sign-on at all: offboard people whose mailbox is reassigned.
* **A new refusal code must also go on api/public/data.js's withheld list.** The page shows a 403 as
  "not shown to your role" with the server's reason only for the codes listed there; any other code
  is "Could not load this view", and every `unlessWithheld()` panel throws. `no_access` (PKY9) was
  missed and found in review (PKY23).
* **`password_changed_at` is not "finished setting up" any more.** An account single sign-on opened
  never has a password; `reinstate` sent such accounts back to `invited` until review (PKY22). Ask
  `otherWayIn` (api/access/signin_methods.js) as well.
* **A passkey counter regression is seen by the SECOND copy to sign in**, so the session the first
  one opened may be the attacker's: disabling the credential alone leaves it signed in. Every session
  of the person ends (PKY20).
## Bolt's fleet-integration orders (getFleetOrders) — collected from 2026-11-12 (BFO)

Bolt's trips now come from two surfaces: the portal's orderHistory (seven-day refresh token, both
fleets) and the fleet-integration client's `getFleetOrders` (no expiry, Egari only). The code is
`src/sources/bolt_orders.js`; what each order became is in `bolt_fi_order` (`sql/schema_v116.sql`);
FIX-STATUS BFO has the rows. This section is what was learned about the provider.

**Bolt's own spec.** `https://apidocs.bolt.eu/fleetIntegration/fleetIntegrationGatewayAuth/open-api.json`
is public (no credential; 40.6 KB, read 2026-11-12). It is the authority for this gateway:

- Six paths: `test`, `getFleetOrders`, `getFleetStateLogs`, `getDrivers`, `getVehicles` (POST) and
  `getCompanies` (**GET**). There is no `getCompanyEarnings` — the audit's 404 is a route that
  does not exist, not an empty one.
- `getFleetOrders` takes `company_ids` (required, an ARRAY), `company_id` (optional), `offset`,
  `limit` (1–1000), `start_ts`/`end_ts` (unix seconds) and `time_range_filter_type` (`created`, the
  default, or `price_review` — filter by when the fare was finalised). It answers
  `{code, message, data: {company_id, company_name, total_orders, orders[]}}`, sorted by creation
  time. Its own refusals: **498805** INVALID_START_DATE (before what Bolt keeps), **498806**
  INVALID_DATE_RANGE (getDrivers words it "maximum allowed date range is 31 days"), **498809**
  COMPANY_NOT_ACTIVE, **498810** COMPANY_NOT_ALLOWED.
- An order: `order_reference` (Bolt's order id — the portal sends none), `driver_uuid` and
  `partner_uuid` (the roster's ids, not the portal's numeric driver id), `driver_name`,
  `driver_phone`, `vehicle_license_plate`, `vehicle_model`, `pickup_address`,
  `destination_address`, `order_stops[]` (`type` pickup|dropoff|waypoint|change_point, `address`,
  `lat`/`lng`, nullable `real_lat`/`real_lng`), `order_status` (the portal's own vocabulary:
  finished, client_cancelled, driver_did_not_respond, driver_rejected, client_did_not_show,
  driver_cancelled_after_accept, the in-progress states …), eight timestamps (created, accepted,
  pickup, drop_off, finished, payment_confirmed, cancelled, no_show), `ride_distance`,
  `predicted_ride_distance`, `road_distance_at_matching`, `order_price` (`ride_price`,
  `booking_fee`, `toll_fee`, `cancellation_fee`, `tip`, `net_earnings`, `cash_discount`,
  `in_app_discount`, `commission` — all nullable), `is_scheduled`, `is_optional`,
  `category_info` (`name`, `seats`, `vehicle_type`).
- `getFleetStateLogs` (not collected) gives each driver's state (inactive / waiting_orders /
  has_order / busy) with a position and the active order — Bolt's online hours, which nothing
  collected from Bolt supplies today.
- `getCompanies` is a **GET** returning the `company_ids` the client may read. The table above
  ("`getCompanies` answers 404") is what a POST gets; untested here (no credential reaches Bolt
  from this sandbox), but it is the one call that would say which companies the client is entitled
  to without a refusal.

**What production returned.** The nightly probe (2026-11-11 22:20Z, a three-day window): Egari 24
orders — statuses finished, driver_cancelled_after_accept, client_cancelled, driver_did_not_respond;
payment in_app and cash; categories Comfort and Bolt; `order_price.*`, `ride_distance` and
`order_finished_timestamp` filled on 50% (the finished rides), `order_stops` on every order.
Timestamps are unix seconds (the narrow sample shows `order_cancelled_timestamp` 1794370437 =
2026-11-10). Ecosine: `503 NOT_AUTHORIZED, error_hint COMPANIES_NOT_ALLOWED` — the same refusal
`getDrivers` gets; the client is not entitled to company 142868 for orders either.

**Traps:**

* **The two Bolt trip feeds share no key.** The portal sends no order id, so its trip key is
  synthesised as `<numeric driver id>|<created>`; this feed's driver id is a uuid. The same ride is
  recognised by what both carry: the same fleet, the same creation second, and the same car (plate
  digits — the portal drops the letter code) or the same driver (`partner_identifier` against
  `partner_uuid`/`driver_uuid`, or a portal id learned from an earlier match). One candidate
  exactly, or nothing: a missed match costs an empty column, a wrong one writes one ride's
  coordinates onto another. A second-level key on any new feed has to say how it meets the
  portal's.
* **"No match" is not "a new ride".** An order the portal answered for and did not return could be
  a duplicate the rule failed to see, so it is HELD (in `bolt_fi_order`, not in `trip`). Only an
  order created after the portal last answered for the fleet (`source_state`
  `portal_answered_through`, moved by the portal harvest on every window it answers) becomes a row
  of its own, and the portal's next answer for that day retires it. A source that inserts
  everything it cannot match doubles a fleet's trips the day its match rule stops holding.
* **A short answer is still an answer, for retiring stand-ins.** The first draft retired them
  only on windows the portal answered in full (no shortfall against `total_rows`), which reads
  as caution. It is the opposite: the portal's rows for a short window are written anyway, so
  a stand-in it does not retire sits beside the portal's own row for the same ride — two rows,
  for as long as no later window answers in full, whenever the match rule is not there to tidy
  up (`bolt_fi_orders_db` G proves it: `fi:ref-g` beside `900001|…`). Retiring on a short
  answer costs only what the shortfall already costs. When deciding which of two feeds stands,
  ask which failure is a double count.
* **The portal is not asked for Dubai's today between 20:00Z and 24:00Z.** `harvestPortal` ends
  its windows at the UTC date of the scheduler's Date (`midnight()` reads `iso()`), clamped to
  Dubai's today; from 20:00Z the UTC date is Dubai's yesterday, so rides created 00:00–04:00 Dubai
  are not fetched until the 00:00Z run. Measured on production `/api/status` (2026-11-12): the
  catch-up that finished 21:30Z (01:30 Dubai on the 12th) had its newest window ending
  2026-11-11. `getFleetOrders` is asked up to now, so it stands in for those hours. The portal
  harvest itself is unchanged.
* **The portal's date clock is not established — and cannot be from outside.** For the same
  reason, the portal is never handed a date that is in the future on one clock and not the other.
  The retirement of stand-ins assumes Dubai days, and every answered window is checked: a row
  created after the window's last Dubai day ended is evidence of UTC days, and the run says so
  (`portalDayEvidence`).
* **`ride_distance` has no unit in the spec.** The portal's `distance` is kilometres (10.7 on a
  48-dirham ride in `test/fixtures/bolt_order_table.json`). The unit is decided per batch: against
  the portal's kilometres on matched rides, else from the magnitude of finished rides (a median of
  12,000 is metres, of 12 kilometres); undecided is a NULL distance with the value in raw.
* **Null and zero mean different things on the two feeds.** This feed writes NULL for money a ride
  did not carry (50% fill, finished rides only) — a stated 0 commission is a real zero. The portal
  writes 0 for "did not happen" (`portalRow`'s `money()`), and that 0 must become NULL. Read each
  feed's absence in its own convention.
* **jsonb hands keys back in its own order** (shorter keys first), so comparing a stored jsonb
  object with a JS object by `JSON.stringify` reads every row as changed and rewrites it on every
  pass. Compare key-order-free (`canon` in `src/sources/bolt_orders.js`).
* **A stand-in row is told apart by `raw ? 'created'`.** Every portal row's raw carries `created`
  (its key is built from it); a stand-in's raw carries only `fleet_integration`. Nothing may write
  a top-level `created` into a stand-in's raw.
* **A cancelled order still carries a pick-up and a drop-off stamp** (independent review,
  2026-11-12). The probe's fill rates on the 24 Egari orders: `order_drop_off_timestamp` 71%,
  `order_pickup_timestamp` 75%, `order_accepted_timestamp` 71%, against `order_finished_timestamp`,
  `payment_confirmed_timestamp`, `order_price.*` and `ride_distance` at 50% — the finished rides.
  So the orders accepted and then not finished (driver_cancelled_after_accept is among the four
  statuses seen) carry both stamps. Read as an end, that gave a cancelled portal row (the portal
  writes no end for one) an `ended_at` and a `duration_s`, and reconcile's `bookingWindow()` reads
  `ended_at` before it asks whether the booking was cancelled. An end or a duration is now taken
  only from `finished` / `arrived_to_destination` (`RAN_STATUSES`). A test that cancels an order by
  nulling its stamps first tests a shape production does not send — build fixtures from the
  probe's fill rates, not from what a field's name suggests.
* **`total_orders` has no stated meaning.** The spec types it as a number; whether it counts the
  window or the page is not measured, and the probe's 24-order window cannot tell the two apart.
  Stopping the page walk when offset reaches it cuts every window at one full page on the second
  reading, with the shortfall check reading "1,000 of 1,000" — silent. A short page ends a window on
  either reading; `total_orders` only feeds the shortfall report (FIX-STATUS BFO12).
* **A verdict computed per batch is gone exactly when a lapse needs it.** The ride_price agreement
  check needs matched rides, and a batch has none when the portal token is dead. The verdict of
  the last batch that could measure (≥5 matched rides priced on both feeds) is kept in
  `source_state` (`bolt`, fleet, `fi_price_agreement`), used by thinner batches with its date, and
  replaced only by a measurement over newer rides (FIX-STATUS BFO13). Any check that compares the
  two feeds has the same shape: decide what it falls back to when one feed is dark.

**Open — to measure once deployed** (no credential reaches Bolt from this sandbox):

- Whether the two APIs stamp the same creation second — the match rule's premise. Every run logs
  `fleet-integration orders egari … matched_of_answered: N/M`, and the run row says so when fewer
  than half of at least ten match.
- Whether `partner_identifier` is the order's `partner_uuid` or its `driver_uuid` (both are
  accepted), and what `real_lat`/`real_lng` are (read as where the stop happened; each row records
  `pickup_basis` real or requested).
- The gateway's rate limit and how far back it keeps orders: 429 is waited out; the walk logs
  `too_old_from` the first time Bolt refuses a start date.
- What `total_orders` counts (the window or the page), and what Bolt means by a pick-up and a
  drop-off stamp on an order that did not finish. Neither changes what is written now.
- After the tokens lapse (2026-11-14 15:06Z): `/api/status` bolt/egari should read `partial` with
  "fleet-integration getFleetOrders answered …" and its windows `kind: fleet-integration`, and
  Egari's Bolt trips keep arriving; Ecosine's stop, and its row says it is not entitled.
## Uber's live per-trip feed, collected — 2026-11-12 (FIX-STATUS UTX)

`POST /v1/vehicle-suppliers/transactions` is now collected (`src/sources/uber_transactions.js`)
and asked by all three probes with POST. The "Uber's live per-trip feed WORKS" section above still
holds; the table above it that says "all three of our probes issued it as a GET" is history now.

**Re-measured on production 2026-11-12 04:33Z** through `/api/probe/uber/realtime`, structure
only (nothing personal printed): 1 of 7 shapes answered — POST, `timeRange`,
`FILTER_OPERATOR_IN_RANGE`, epoch milliseconds as strings. Seconds, ISO and RFC3339 still draw
`invalid start time`; no filters still draws `No Time Range provided in request`; the GET control
still draws `404 page not found`. Two months on, nothing about the shape had moved.

**What a row carries, measured:**

```
driverInfo      { driverUuid, firstName, lastName }          ← names: not stored
transactionInfo { transactionUuid, tripUuid, processedAt (ISO, 24 chars),
                  description: "TRIP",
                  breakDowns: [ { categoryName, categoryLabel,
                                  amount: { amountE5: <integer NUMBER>, currencyCode: "AED" },
                                  children: [ ... ] | null } ] }
```

`amountE5` arrives as a JSON **number**, not a string (the collector reads both). A leaf's
`children` is `null`, not `[]`. The tree in the sampled row:

```
paid_to_you
├── your_earnings
│   ├── fare                ← the BRANCH: trip.price
│   │   ├── little_fare
│   │   └── wait_time
│   ├── service_fee
│   └── taxes_earnings
│       └── tax_on_service_fee
└── trip_balance
    └── refunds
        └── toll
```

The response's top level held two keys of 12 and 16 characters — read as `transactions` and
`paginationResult`, the envelope Uber's other REST surfaces here use. The inner cursor key is
inferred (`nextPageToken`, as `drivers/actions` answers), not seen: a 14-minute window has not been
observed above 50 rows. The collector stops on a repeated page and reports it if the page was full.
`cash_collected`'s path (`trip_balance > payouts > cash_collected`) is inferred from the payments
report's column; the sampled row was not a cash trip.

**How it is collected.** Every quarter hour at 7, 22, 37 and 52 past; per fleet, the 15-minute
windows of the last 6 hours (`UBER_TXN_HOURS`, capped at 24), aligned to the quarter hour, each
15 min − 1 ms, ending at least 6 minutes ago, newest first, every page, one request per 1.1 s. That
is 24 requests per fleet per run, about 53 seconds of paced requests for both fleets, ~4,600 a day.
Re-asking six hours every pass is what makes a restart, a throttled tick or a late-processed
transaction cost nothing. It cannot backfill: nothing older than 24 hours is reachable.

**How it fills.** `trip.price` (the rider fare, the same node the payments report states) where the
price is NULL or the feed's own; `trip.price_source` says `uber_live`. The fare walk now stamps
`uber_payments` when it states a fare and replaces the provisional figure. `GET /api/status/uber-live-money`
measures, on trips both have priced, whether the two agree — the check that the feed is reading the
node this product thinks it is.

### Traps this added to the list

- **A 429 handed to `authFailure` reads as an expired session.** `authFailure` (src/auth_state.js)
  files a text body as "answered with text, not JSON" — kind `expired` — and a rate limit's body is
  often plain text ("Too Many Requests"). Passed through `noteUberRest`, every throttle would turn
  the Uber credential banner red. Note the credential from a 2xx or a 401/403 only, never a 429 or
  a 5xx.
- **A collector of Uber money must not log under source `uber`.** The banner's run clock
  (`api/auth_routes.js`) and the ntfy watcher's "observed again" (`api/alerts.js`) key Uber's
  freshness on `source` alone: a quarter-hourly run under `uber` would read as Uber collecting while
  the trip export was dead. Its own source (`uber_transactions`) and a `SOURCE_LABEL` entry, so
  `#sources` never prints the database key.
- **A tick every quarter hour must not move the response-cache version.** `api/cache.js` moves every
  cached answer on any `collection_run` finish except mode `realtime`; CABMAN's five-minute tick was
  most of the database's load until it was excluded (2026-09-29). This feed logs `realtime` too, and a
  rollup or incremental starts eight minutes after each of its runs to carry the price to cached
  pages (pinned in `test/uber_transactions.test.mjs`).
- **A NULL `price_source` means "not the live feed", not "unknown, overwrite me".** It is every price
  written before v117 (the payments walk) and every channel's own price. The live fill writes only a
  NULL price or its own; do not backfill the column — the rule needs no backfill and the rewrite would
  double `trip`'s heap.
- **The fare walk must stamp `uber_payments`, or the live feed undoes it.** The feed may correct its
  own provisional price; without the stamp the row kept reading `uber_live` under the statement's
  figure and the next live pass put the provisional one back (shown by reverting it in the test:
  47.50 → 46.94).
- **An empty window may come back as `{}`.** proto3 JSON omits an empty repeated field, so "no
  `transactions` key" is an empty quarter hour, not a shape change. A non-empty answer that yields
  no readable row is the shape change, and fails the run.
- **A probe that starts answering starts storing what it describes.** `describe()` (src/probe.js)
  prints a field's values whenever it has a dozen or fewer, and the nightly probe keeps that in
  `provider_probe.fields`. While this surface 404'd it stored nothing; answering, a quiet quarter
  hour's two or three drivers' first and last names would have been kept every night. Fixing a
  probe's verb is also deciding what its answer may leave behind — `withholdNames` keeps the keys
  and drops the values.

### Traps the independent review added (2026-11-12, FIX-STATUS UTX15–16)

- **"Nothing stored" is a zero only if somebody got an answer.** The live feed's table holds no
  transaction for a fleet after a quiet day AND after a day of refused runs (a 403 on the org, an
  expired client, a throttle on every pass). `/api/status/uber-live-money` printed `0` and "Uber
  reported no transaction" for both. Ask `collection_run` whether any run in the window got an
  answer (`ok`/`partial`: for this source every asked window refused is `error`) before calling an
  empty table a measurement.
- **Detecting an ignored cursor is not detecting an unread one.** A page repeated for the next
  cursor catches a token we SEND that Uber ignores. A token Uber SENDS under a key we do not read
  ends the loop after page one with the window marked answered — silent truncation. With the cursor
  key still inferred, a FULL page and no cursor read is examined: a cursor-like key carrying a value
  fails the window and names the key; an empty `paginationResult` is the last page.
## The history endpoint's two roll-ups — built 2026-11-12 (SPK)

`/api/history` (`api/history_routes.js`) draws the hero sparklines from roll-ups only. Two series
had none, so `sql/schema_v119.sql` adds them, built by `src/history_rollup.js` inside the ordinary
rollup pass: `driver_first_online` (each Uber account's first ONLINE event per Dubai day) and
`cash_fare_day` (cash fares by account, channel and day, from the `trip_cash` view).

### Traps this added to the list

* **driver_online_hour's first hour is not when somebody came online.** Its spans merge ONLINE
  heartbeats with job spans (`api/online_span_sql.js`), so its first minute can be a trip's start.
  `/api/online-time` judges Late on the first ONLINE *status event* only. A Late line built from
  the hours would disagree with the Late tile above it; that is why `driver_first_online` exists.
* **A Late line must use the page's people, not every account with an event.** The page judges
  the roster's Uber accounts plus whoever drove Uber that day, folded to the person: one person
  with two accounts is judged on the earlier, and an account that came online but is on neither
  list is on no call list. Counted per account, 5 Oct in the test fixture reads 3 late where the
  page says 1.
* **A day's Late is final only when every fleet's timeline has been read past it.** Uber's
  timeline is fetched every three hours, two days at a time; the evening of the last day can still
  be arriving. The line takes the earliest fleet's last read before the roll-up ran.
* **`cash_fare_day` can trail the live ceiling by up to a day.** Uber's weekly payments report
  re-prices cash trips weeks or months after the fact, which changes `trip_cash.cash_amount`; the
  quarter-hourly pass rebuilds only the last 14 days, and the nightly full pass catches the rest.
  The ceiling line's last point is "as of the last build" and says so (`as_of`).
* **A running total from a part-built table is wrong at every point, not just the early ones.**
  The ceiling and carrier lines are drawn only once `history_rollup_build.built_from` is
  1900-01-01 — after the first full pass (boot, or 22:40).
* **`/api/cancellations` ignored `platform` and `fleet` until 2026-12-25.** The page showed the
  chips and sent them, and the route read the window alone. It now narrows by both, and the page's
  sparkline asks `/api/history` with the same chips, so the line and its figure cover the same
  bookings. The same answer carries `all`, the counts over every driver with a booking: a rate
  divided by the listed drivers' bookings alone (only drivers with a cancellation are listed) read
  11.5% where the fleet's was 11.1%.
* **A glance tile whose value is a bare dash keeps nothing but its label and reason.**
  `bandTiles()` (`api/public/ui.js`) rebuilds such a tile as `{label, na}` (plus key and hero), so a
  `spark`, a `delta` or a `sub` attached to it is dropped without a word. That is what keeps a line
  off a Late that cannot be judged — and it is why a line, or a delta, put on a tile that might be
  bare must not be relied on to appear.
* **A sparkline's end mark is not round unless it is a stroke.** `spark()` stretches a 100-unit
  box to its host (`preserveAspectRatio="none"`); a `<circle>` stretches with it — 14.7 × 4.0 px on
  a hero tile. The glance tiles ask for `dot: 'cap'`, a zero-length path with a round,
  non-scaling cap. The phone's lines keep the circle, held byte for byte by
  `test/page_contract.test.mjs` §3b.
* **A route that serves several pages needs a subject every one of those pages' readers holds.**
  The gate refuses a route outright to a role without its `subject`, so `/api/history` as built
  (subject BK) was refused to the Cash desk (`ID CASH SYS`) on #deposits, its own page, and to the
  HR officer on #online-time and #cancellations — and each page said its line "did not load".
  Subject SYS, with each series masked by its own class in `fields`, is the shape that works;
  `test/history_routes.test.mjs` §6 checks every role template against every line's page subject
  (`api/public/access.js` VIEW_SUBJECT) so a new series or a new role cannot reopen it (review of
  SPK, 2026-11-12).
* **A withheld value arrives as `null`, which is also what an unmeasured one looks like.** The gate
  names the class in `_withheld`; a page that does not read it captions the nulls with whatever
  real reason is left over ("No weekly line. No valued cash fare is on record…"). Each history
  series carries its `class` so `api/public/history.js` can ask first. And a sentence is nobody's
  class: a count inside a `why` reaches every reader of the route, so one person's weekly booking
  count is its own field (`series.money.points[].bookings`, BK).
## The CABMAN roster, read by the API — measured 2026-11-12 (WIRE)

What production served that morning, before `api/fleet_roster.js` was wired in (GET, counts only):

- `/api/live`: 268 rows — 177 CABMAN, 76 FMS, 15 Uber. The CABMAN `polled_at` takes five values:
  45 plates on the current poll, 43 at 2026-11-10 23:20Z, 65 at 10-14 12:35Z, 2 at 09-04 and 22 at
  08-30. 132 CABMAN plates have a last poll more than a day old; 153 of the 177 are stale.
  - CABMAN now answers for two fleets: 172 rows carry `fleet_id` ecosine and 5 egari.
  - Moving (speed > 3 km/h) 60, of which 29 are those 132 plates; Engaged 36 → 14 without them.
- `/api/kpis?days=30`: tracked_vehicles 268, silent_vehicles 162, live_vehicles 92.
- `/api/vehicles/directory?days=30`: 273 rows, 110 with a booking. All 132 plates are in it, and
  not one has a trip in the window or ever, a VIN, a make, a document or another tracker — the
  predicate the register now sets aside on (they all have `fleet_id` null there, too).
- The 43 plates last polled 11-10 23:20Z are newer than the cohorts FIXLIST C18 measured in
  September: the provider's list keeps changing, which is what the roster is for.

### Traps this added to the list

* **`plate = ANY($1)` with a NULL list is NULL, not false.** `excludedPlates()` returns null when
  nothing is set aside, and `NOT (source = 'cabman' AND plate = ANY(NULL))` is NULL for every CABMAN
  row — the plain form would have dropped the whole CABMAN fleet the day the roster was empty or
  missing. `ROSTER_KEEP` (api/telemetry_sql.js) coalesces the comparison to false;
  `fleet_roster_wiring` §5 and §7 hold it.
* **`/api/live` and `/api/vehicles/directory` must stay bare arrays.** The access manifest shapes
  them by path (`[].lat`, `[].lng`, `[].place` withheld from a role without locations; rows
  filtered by `[]`.fleet_id for a one-fleet reader). Wrapping either in `{rows, note}` to carry a
  sentence would have handed every role every position. A sentence that belongs beside a bare
  array goes on its own route (`/api/fleet/roster`).
* **A clause on a verdict's sub-line is not on the page under the contract.** focus.js folds a
  long `.vdct-sub` out of sight; a `.note.warn` is flagged (one line on the face). An exclusion
  that must be read goes in a warn note.
* **The Classic skin is byte-frozen against the mock.** A page change that draws nothing for the
  mock's answer leaves `arkiv_classic_frozen` green; one that changes what the mock's data draws
  (for example "Moving" requiring a fresh fix: the mock's stale row 7 moves at 35 km/h) needs a
  re-record and a sentence in the commit.

## The wage-sheet reader as an upload path — measured 2026-11-12 (WIRE)

`src/salary/xlsx.js` was written for files the operator chose. `POST /api/wage-sheet/preview` is
its first caller that takes a file from a browser, and two of its properties matter there:

- **Its cell pattern is quadratic over unclosed tags.** The pattern is lazy and correct (trap 7 in
  the file's own header), but from every `<c` it scans forward for a `>` or `</c>`. A sheet of
  repeated `<c r="A1" ` with nothing closing them: 5,000 / 10,000 / 20,000 repeats (50 / 100 /
  200 KB of XML, under 1.2 KB zipped) took 85 / 348 / 1,545 ms; 40,000 took about 6 s. Linear
  input, quadratic time — in the API's thread that is every page waiting.
- **`unzip` inflated with no limit.** Deflate packs a run of one byte about a thousand to one, so
  a 4 MB body could unpack to gigabytes, allocated outside the V8 heap where a worker's heap limit
  cannot see it. `maxBytes` (zlib's `maxOutputLength`, member by member) refuses it mid-way: a
  31 KB file of 30 MB of zeros is refused at the 24 MB cap.

### Traps this added to the list

* **A worker thread does not bound Buffer memory.** `resourceLimits` caps the worker's V8 heap;
  `inflateRawSync` output is external memory. Bound the inflation itself (`maxOutputLength`).
* **A same-process test cannot see a blocked event loop from inside it.** The client and the
  server share the loop, so a ping sent after a timer is never late — the timer itself waits. Time
  the ping from the START of the slow request (`wage_sheet_preview` §3 does).
* **`/api/hr-roster/preview` and `/commit` have both properties today**: `src/hr_roster.js:332`
  calls `readWorkbook(bytes)` in-thread with no cap, behind an admin gate that is open while
  `ADMIN_TOKEN` is unset. Recorded in FIX-STATUS WIRE as found, not fixed.
* **The classifier reads an explicit range as `kind: 'range'`**, even when it is the first half of
  a month ("01 November 2025 to 15 November 2025"); `first-half`/`second-half` come only from the
  half-month spellings after "Salary Sheet -" or "month of" ("Salary Sheet - April 1-15, 2025",
  "for the month of January Dated 16 to 31, 2025"), and a bare "April 1-15, 2025" is refused as
  not understood. A page or import that files by `kind` must allow all three.

### The review of WIRE — traps it added (2026-11-12)

* **`a + b.toLowerCase().includes(t)` is a string plus a boolean.** A member call binds tighter
  than `+`, so `` `${plate} ${model} ` + `${driver}`.toLowerCase().includes(t) `` is
  `"L45235 Tesla Y false"` — truthy for every row and every term. The #vehicles search box kept
  the whole register for every search from 2026-08-21 to this review, and nothing failed: a filter
  that never filters looks like a filter on every row that should match. Join the haystack first,
  search it once, and test a term that must match NOTHING.
* **A worker thread's heap is the API's memory.** `resourceLimits` bounds the worker, not the
  container: the worker lives in the API's process, on a basic-xxs whose API alone peaked at 81.9%
  of 512 MB (93 MB left). Size the worker against that headroom, never against 512 MB — the first
  draft of the wage-sheet preview allowed ~210 MB, enough to OOM-kill the whole API on one upload.
  Measured: a real wage tab (500 × 30) costs the worker +23 MB; 5,000 rows +45 MB.
* **A count printed beside a list must be the list's own drop.** `/api/fleet/roster` first said
  "132 plates set aside" above `/api/live` while some of the 132 were still on it (a departed
  CABMAN plate keeps its FMS fix; a pending plate was never written). `n` is now what the list
  lost — the same predicate as `/api/kpis` `tracked_set_aside`; `held` is the roster's own count.
* **Under the contract a plain `.note` can leave the face after render.** The focus pass folds it
  within a second or two (the register's "No vehicle matches" note is in the DOM and not visible);
  a browser test that reads `innerText` for a plain note passes or fails on timing. Read the
  note's `textContent` when the wording is the question, and use a warn note when it must be seen.
### Traps this added to the list (ARK, the Arkiv leftovers, 2026-11-12)

- **The first screen is at 19 of its 20 modules.** `test/lazy_pages.test.mjs` fails when
  app.js's static import graph reaches 20 modules; at `90d76da` it was 19. A new shared helper
  that a first-screen module must import (here: the page contract's token, wanted by the sign-in
  page without ui.js) cannot be a new file. It went into `pagemeta.js`, which imports nothing and
  is already on the first screen; code that is not first-screen code goes behind a dynamic
  `import()` (themecolor.js), which the test does not count.
- **Chromium serialises an inset box-shadow colour first**: `rgb(35, 98, 211) 3px 0px 0px 0px
  inset`. A test matching `/inset 3px/` never matches; match both orders.
- **A service worker that answers GETs from its cache but lets HEAD through blinds the deploy
  check.** app.js `deployOf` asks `X-FM-Build` with `HEAD` + `cache: 'no-store'`; sw.js returned
  early for every non-GET, so under a cache-first worker the check compared the server's build
  with the server's build while the tab ran a cached app.js. sw.js now answers HEAD for shell
  paths from the copy it would serve, and keeps only its own deploy's code (ARK7).
- **`clients.claim()` fires `controllerchange` on a page no worker served.** A "reload on
  controllerchange" policy therefore reloads every first visit a few seconds in (the phone still
  does), and a guard read once at load ("was there a controller?") misses a later takeover in the
  same visit — the page stays on the old code. Track it: the first change is the first claim, any
  later one is a deploy (swreg.js, ARK5).
- **The worker's offline answer is a 503.** data.js treated it as a slow gateway: it waited
  1.2 s, retried, and told the reader "the server took too long", which is false — the server was
  never reached. Detect `x-sw-cache: miss` before the gateway rule (ARK8).
- **Absence in a service-worker cache is only evidence after a put that should happen has had its
  chance.** The worker keeps a response after answering the page, so "not in the cache" read at
  once passes whether or not the code would have kept it — the first draft of
  `test/sw_desktop.test.mjs` passed with the build guard deleted. Fetch a positive control that
  must be kept, wait for it, then look for the one that must not be.
- **A size bound on a Cache Storage cache needs its own ledger.** `Cache.keys()` order is not
  something to evict by, and reading every entry's headers on every write is a scan per answer.
  sw.js keeps `[storedAt, bytes]` per address in an entry of the same cache, so it dies with the
  cache (sign-out, scope change) and survives the worker being stopped when idle (ARK6).
- **index.html's pre-paint script is one function full of `var`s.** `var` is function-scoped, so
  a block that declares a name the script already uses reassigns it: the first draft of the
  theme-colour collapse declared `var pick`, which is the phone/desktop choice a few lines up. It
  was harmless only because nothing read `pick` after it. Give a new block its own names.

#### …and what the ARK review added (2026-11-12)

- **A service-worker test that never opens the page with the server gone proves nothing about
  offline.** Every check of the first draft ran on a page already open and listening. Opened
  offline — reload with every socket refused, `test/sw_desktop.test.mjs` §5 — the desktop showed
  two faults no other check could see: a blank page, and kept figures with no offline line.
- **Skipping the reload on the first claim also skips filling the cache.** A page's first-screen
  modules load before any worker controls it, so they never pass through it; the phone's reload is
  what sends them through, and its own modules are precached besides. A build that skips the reload
  must send what it loaded through the worker some other way (swreg.js `warmShell`), or its first
  offline open is index.html with no app.js — a blank white page.
- **A worker's `postMessage` to a page with no listener is lost.** The browser holds them only
  until the document has parsed; after that, a message with no listener is dropped. A listener in a
  module loaded on demand misses everything said before it arrived — on an offline open, all of the
  first page's answers. Listen while the shell boots and hand the messages over (app.js `swHeld`).
- **A queued Cache Storage write must check whose data it is when it runs, not when the answer
  arrived.** A keep that waits its turn can run after another reader's first answer has emptied
  the cache for them, and open the NEW cache. Carry the scope with the keep, re-check it just
  before the put, and name the new scope before emptying the old (sw.js `keepOne`, `startScope`).
- **A count of "texts" from the SMS outbox must name its kinds.** The 05:00 cash run and the
  trip-goal runs (`cash_run`, `target_run`) write their own lines into `sms_outbox` with status
  `sent` and no text, so "status = sent" counts them as texts with no delivery report. Use the
  server's own list: cash_deposit, trip_register, target_nudge.

## ANS — traps found building the answer line (2026-11-12)

* **`ui.js panel(title, cap, key)` stamps `key` as `data-panel`, not as a class.** A selector
  `.payout-diff` finds nothing; `[data-panel="payout-diff"]` finds the panel. Hand-built bands
  (`section.cband.tp-month`, `.lp-head`) DO carry their key as a class. The first in-page actions
  of the answer strip used the class form and scrolled nowhere on every page;
  `answerline.js findTarget()` now tries `data-panel` first, then the class, and a heading by its
  opening words.
* **A module on the phone's static import graph cannot statically import a new module** without
  that module joining `sw.js`'s precache list (`test/tokens.test.mjs` §8 walks the graph from
  `/m/app.js`). `targetpage.js` and `lowperf.js` are on it (m/screens.js imports them for the Today
  card and the low-performer screens), so their answer hooks load `answers.js` with `import()`,
  which the walker does not follow and the phone never runs.
* **Anything placed between `.topbar` and `#view` changes `arkiv_shell` §3's main-column order**
  — it names every child of `.main` in order. The answer host is there by design; that check now
  includes `pageAnswer`. Anything placed INSIDE `#view` before the page's first band breaks
  `page_contract` §7, `arkiv_pages` and `arkiv_money`, which read `#view.firstElementChild`.
* **`ui.js`'s formatters print an unread figure as "—"** — right in a table cell, wrong in a
  sentence, and no pattern can tell it from the house's punctuation dash. Sentences built from
  `fmt`/`money`/`countOf`/`pct` need a strict wrapper that refuses a non-number (answers.js `F`,
  `M`, `C`, `P`); `Math.abs(null)` is 0, so an absolute value needs the same guard.
* **`payout_routes.js` answers an empty register over 2000-01-01 → 2100-01-01** with
  `scope:'window'`. Any sentence that prints the response's `window` must treat that range as "the
  whole record".
* **`pkill -f test/preview.mjs` matches every worktree's preview server**, not only one's own — on
  a machine shared by several builders, stop a server by the PID it started with.
* **A field withheld from the reader's role arrives as null, and a page that counts rows by it
  counts zero.** `api/access/shape.js` nulls a withheld value (and masks an `M` one: a number
  becomes "•••", a boolean null); `#drivers` then counted "0 drove … 330 never have" for a reader
  without bookings. Ask before counting: an OBJECT body carries `_withheld` ({ class: level }); an
  ARRAY body cannot, and only the `x-fm-withheld` header says it — gathered per render by data.js
  `api()` into `access.js withheldNow()`. **But `api()` hands back a stale-while-revalidate copy
  without reading that header** (it notes the header only when the live answer lands), so on a
  revisit `withheldNow()` can be empty for a storable route. A route carrying a NO_STORE class
  (CT, DOC, CASH, HR, MRG, PAX, AUDIT, RAW, CRED — `access/middleware.js`) is never stored, so its
  header is always read first; for any other route, rely on the body's own `_withheld`.
* **A "nothing to act on" sentence is a claim.** Built as a constant, it names checks whether or
  not their data arrived: #payouts said "every transfer is checked" under its own "the comparison
  … did not load". Build it from the checks made and passed (answers.js `noneOf()`).
* **A page that catches a failed call into an empty answer** (`.catch(() => ({ rows: [] }))`) turns
  the failure into a zero for everything downstream of it. Keep the failure beside the empty answer
  (`_err`) so a sentence can tell "no rows" from "no answer" (`V.compliance`, ANS16).
## Traps found bringing focus and motion to the phone (2026-11-12, FIX-STATUS MOB)

These belong with "Traps that have cost time more than once"; they are written here, at the end of
the file, so the batch that found them merges without moving that list.

* **Assigning `textContent` is a mutation even when the words do not change** (MOB4). The setter
  replaces the element's text node every time, and inside a subtree a MutationObserver watches that
  is a childList record. focus.js relabelled every "ⓘ notes" toggle on every pass, so its observer
  scheduled the next pass 120 ms later, for as long as a page was open: 144 rewrites of six toggles
  in 3 s on the desktop's #target at rest, on every page with a toggle since FOCUS went live
  (2026-10-22). On the phone, whose pass runs inside the observer callback, the same write was an
  endless microtask loop — the first browser probe never returned. Compare before writing
  (`if (el.textContent !== t) el.textContent = t`), and in an observer that writes into the subtree
  it watches, skip the records its own writes made.

* **Headless Chromium in a touch context never applies `:active`.** Neither `page.mouse.down()` nor a
  held CDP `Input.dispatchTouchEvent` touchStart made a phone button match `:active` (read at 50,
  200 and 600 ms). To test a pressed style, force the state — CDP
  `CSS.forcePseudoState({ nodeId, forcedPseudoClasses: ['active'] })`, as
  test/phone_focus_motion.test.mjs §11 does. On a real iOS Safari `:active` needs a touch listener on
  the element or an ancestor; m/motion-m.js registers one, passive, on the document.

* **app.css already stills every transition and animation for reduced motion.** Its global reset
  (`*,*::before,*::after{animation-duration:.001ms !important;…;transition-duration:.001ms
  !important}`) wins over any rule and over an inline `style.transition`, so a new reduced-motion
  rule for a transition or an animation adds nothing. A computed `transitionDuration` of `1e-06s`
  under emulated reduced motion is that reset, not a fault. What it cannot reach is
  `scroll-behavior: smooth`, which is not a transition: the phone's deck scrolled smoothly for that
  reader until MOB13.

* **A rule that stills an old animation can out-rank the new one on the same element** (MOB10).
  m/motion-m.css switches off m.css's 14 px slide with `… .m-deck.push > * {animation:none}`, at
  (0,6,0); the arrival fade `… .fx-arrive` was (0,5,0), so every block of the deck that landed after
  a watched skeleton got the class and no animation. A test that only looked for the class passed.
  Assert the animation — `el.getAnimations()` on the frame the class goes on — not the class.

* **The phone's deck outlives every screen** (MOB9). The desktop builds a fresh `#view` per render;
  the phone empties and refills one `.m-deck`. A class put on the deck with a timer to take it off
  (an entrance) needs that timer cleared at the next render, or the old timer strips the new
  screen's class halfway; and "content replaced a skeleton" is two mutation records (the parent
  emptied, then refilled), never one record holding both as on the desktop.

* **A recount that starts from the marks never visits a host with none left** (MOB17, found by the
  review). focus.js and m/focus-m.js gave a toggle to every host they found by walking up from a
  mark, so a host whose body was refilled inside the same element with nothing left to fold was
  never visited again and kept its "ⓘ 1 note" over nothing. It shows only where a renderer keeps
  the host element and refills its body — a panel replaced whole takes its toggle with it — and the
  phone keeps its cards and refills their bodies (Today's hour cards, every minute). Recount from the TOGGLES as well as from the marks: every host still
  holding one.

* **The phone's refresh paints this phone's copy, not the new answer** (found 2026-11-12, not
  changed). m/app.js `refresh()` re-renders, and `api()` answers from the SWR store at once while
  the live request runs behind; the desktop redraws on `data:refreshed` when that answer differs,
  and the phone has no listener. So a pull-to-refresh shows what the phone already had, and the
  fresh figures appear on the NEXT render. Do not cure it with a bare `data:refreshed` listener on
  the phone: on the mock that event fires every 300–500 ms after a navigation (the trap above).

## What the deploy of 2026-11-12 measured (production, `6ccbea25`, deployment `aaed1564`)

* **Uber's live per-trip feed (`POST /v1/vehicle-suppliers/transactions`) answers on the existing
  OAuth clients.** First run 09:07Z: Ecosine 24 of 24 fifteen-minute windows, 165 transactions over
  159 trips; Egari 24 of 24, 97 over 91. The newest transaction was 8 minutes old — the feed is
  minutes behind, where the trip-walk fares are hours behind.
* **Bolt's fleet-integration `getFleetOrders` matches the portal's rides one for one** — the
  premise BFO's enrichment rests on. First pass: Egari 28 orders, 28 matched a portal row
  ("28/28"), none inserted, none ambiguous. Ecosine 0: company 142868 is still not on the
  fleet-integration app (the open request), so its trips still depend on the portal token that
  expires 2026-11-14 15:06Z.
* **The rate-limit key header is set by App Platform.** `/api/health` reports
  `key_source_this_request: do-connecting-ip` for a request from outside; the request budget keys
  on the reader's address, not on the proxy's.
* **`${_self.COMMIT_HASH}` binds on a service** (the api's `/api/health` names the deployed
  sha). On the worker the variable was accepted and nothing reads it, so its value there is not
  observed.
* **The app's database user can create roles.** v124's boot pass created `fleet_request` itself:
  "row-level security in use: 54 fleet tables carry the policy and all 12 views run as the
  reader", 137 objects, 0 failed. No administrator step was needed.
* **`ALTER TABLE trip ADD COLUMN` waited 37.5 s for its lock** (v117, at boot, while the API's
  warmer was reading `trip`). Catalogue-only, but a migration on `trip` holds the boot that long.
* **The two history roll-ups build in seconds at boot** — `cash_fare_day` 39,930 rows in 6.8 s,
  `driver_first_online` 9,001 rows in 7.8 s, covering 2024-10-01 onward — and a page opened in
  the minutes before that showed "the roll-up has not been built yet", the true reason.


## The analyst on ModelArk (2026-11-16)

**Why it moved.** Every analyst pass failed from 2026-11-11 23:10Z: MiniMax answered 402, "Token Plan
usage limit reached". ModelArk had been the analyst's endpoint before MiniMax and was dropped because
every pass timed out there (`This operation was aborted` after 242 s — the 120-second limit, twice).

**What the timeouts were.** The model reasoning before it answered. ModelArk's hybrid chat models take
`{thinking: {type: 'disabled'}}` on `/chat/completions`, as MiniMax does; the analyst only sent it to
MiniMax. `src/config.js` `thinkingSwitch` now names both providers by hostname, and both callers of
`config.analystModel` (the analyst, and the paste box's `credmodel.js`) ask it.

**Which models the skill's key can call** (`ark.py models --verify`, free): `deepseek-v4-pro-260425`,
`deepseek-v4-pro-ga-260813`, `seed-2-0-pro-260328` and their flash/lite/mini siblings all OK;
`deepseek-v3-1-250821` NO ACCESS. Production's key is `ARK_API_KEY` on both components (it was already
there; `config.analystModel` falls back to it when `ANALYST_API_KEY` is unset).

**Production's real 30-day brief (`GET /api/analyst/brief`, 6.2 KB) through the analyst's own
`propose()`, thinking off, twice per model:**

| model | seconds | proposals kept | rejected | dimensions it explored |
|---|---|---|---|---|
| `deepseek-v4-pro-ga-260813` | 20.9, 18.8 | 12, 10 | 0, 2 (tautology: premium_pct by tier) | platform, daypart, settlement, tier, weekday, hour, vehicle, driver |
| `seed-2-0-pro-260328` | 18.0, 17.2 | 12, 12 | 0, 0 | platform, daypart, settlement — only the breakdowns the brief tabulates |
| `deepseek-v4-pro-260425` | 23.4, 24.7 | 11, 11 | 1, 1 (the same tautology) | five to seven |

All well inside the 120-second limit. Well-formed is not the test, though: the analyst proposes and the
measurement decides, so the model that works best is the one whose claims SURVIVE production's
measurement.

**On production (2026-11-16, deployment of `6418daec`, one pass each over the same 30 days, the model set
by `ANALYST_MODEL` for the A/B):**

| model | seconds | proposed → measured | confirmed | immaterial | refuted |
|---|---|---|---|---|---|
| `deepseek-v4-pro-ga-260813` (run `an-20261116060412`) | 34 | 12 → 9 (3 dropped before measuring) | 5 | 3 | 1 |
| `seed-2-0-pro-260328` (run `an-20261116060707`) | 28 | 12 → 12 | **7** | 5 | 0 |
| MiniMax-M3, the last pass that worked (2026-10-17) | — | 11 measured | 4 | 4 | 3 |

Both ModelArk models confirmed the same four strong signals (night cancellations 17.1% against 9.9%;
Hotel completing 99.8%; Bolt completing about half its trips; on-account fares AED 95.6 against 63.0).
DeepSeek's extra claims went to hours and weekdays and came back refuted (15:00 pays more) or
immaterial; Seed's extras were smaller but real (longer trips in the morning, on Uber, and from Hotel).
**The default is Seed 2.0 Pro.** One pass per model is a small sample — the nightly passes will tell more;
`ANALYST_MODEL` in DigitalOcean overrides the default without a code change.

## Uber's per-driver cash block — documented, and whether we are approved — 2026-11-16

The operator asked whether the Uber API can stop or allow cash trips for specific drivers. **It can, on paper,
through two documented endpoints. Uber has to grant each one first, and the page says "Privileged and
Confidential … still under development and is subject to change without notice".**

| | write | read |
|---|---|---|
| endpoint | `POST /v1/vehicle-suppliers/cash-block-action` | `POST /v1/vehicle-suppliers/query-cash-block-actions` |
| scope | `vehicle_suppliers.cash_block.write` | `vehicle_suppliers.cash_block.read` |
| grant | Authorization Code (not client credentials) | Authorization Code |
| body | `{supplier_uuid, earner_cash_block_actions:[{earner_uuid, action}], effective_at}`; several drivers per call; `effective_at` schedules an unblock | `{supplier_uuid, earner_uuids[]}` |
| answer | `cash_block_overrides[] {supplier_uuid, earner_uuid, effective_at, expires_at, override_activity, block_type}` | the overrides in force; a driver with none is left out |

Sources: developer.uber.com/docs/vehicles/references/api/v1/driver-management/cash-block-action and
…/query-cash-block-actions; supplier types "Fleets"; 2000 requests an hour.

- **Uber's page contradicts itself on what the actions mean.** Its enum table says `CASH_BLOCK_ACTION_ENABLE`
  "Enables block on cash trips to the fleet driver". Its notes say "Suppliers can CASH_BLOCK_ACTION_DISABLE
  cash dispatch for fleet drivers with outstanding cash arrears", and to use ENABLE once they have paid. The
  sample ENABLE answer comes back `OVERRIDE_ACTIVITY_BLOCK`, which sides with the table. Ask Uber before building
  a switch on it.
- `block_type` says who set a block: `BLOCK_TYPE_ADHOC` (by hand in the Supplier Portal), `BLOCK_TYPE_CONFIG`
  (automatic, by an Uber rule we cannot see) or `BLOCK_TYPE_API`. So a per-driver block exists in the portal today.
- **Uber documents no per-driver cash balance or arrears field.** `netOutstanding` is net earnings, not cash held.
  We have cash per trip (`uber_live_transaction.cash_collected`) but no remittance event, so who is over a cash limit
  stays unmeasurable (see the cash-position note above).
- Both fleets already have their own OAuth client (`UBER_CLIENT_ID[_EGARI]` on the collector). Neither asks for a
  cash-block scope (`src/config.js`, `config.uber.oauth.scope`), and nothing calls either endpoint.
- Uber's authorization guide says the scopes an app holds are listed in the developer dashboard, in the app's
  settings, as "Scopes Authorized" under Access Token. It does not say whether issuing a new client-credentials
  token retires older ones.

**Checked from production.** The nightly provider probe (`src/probe.js`, `cashScopeCheck`) asks each distinct client
for each cash-block scope at the token endpoint, alone, and calls neither cash-block endpoint. It runs at every
collector boot and at 22:20 UTC; the answer is the `uber / cash-block-scope:<fleet>` row of `/api/probe/results`:
`granted` yes / no / unknown and Uber's short code. "yes" is conclusive. "no" with `invalid_scope` means the client
cannot get the scope by client credentials, and because Uber documents these scopes on the Authorization Code
grant, that is not proof Uber refused the app. A check that was issued a token forgets the process's cached Uber
grants (`forgetUberTokens`), because nothing recovers a retired token from a 401.

**Measured on production, 2026-11-16 10:56Z (deploy of `01a8b65`, the boot probe):** both fleets' clients asked
for `vehicle_suppliers.cash_block.read` and `.write`, each alone, and Uber answered **`invalid_scope` to all four**.
No token was issued, so no cached grant was touched, and every other Uber surface in the same pass answered (drivers,
driver-actions, vehicles, earner-payments, transactions, both earner-history windows, the trip-report session).
What that settles: **the dashboard's logins cannot be given the cash block today.** What it does not: whether Uber would
grant it to the app by the Authorization Code grant — the developer dashboard's scope list is the place that says, and
asking Uber to enable the scopes (and that grant) for both apps is the operator's step.

**Asked again, 2026-12-29 07:40Z:** still `invalid_scope` for `.read` and `.write` on both clients. Uber's pages were read
again: the same contract, the same ENABLE/DISABLE contradiction, still "Privileged and Confidential", and silent on a trip
in progress, on countries, on a sandbox and on how to get access. No documented call suspends, activates or sets a driver
offline: `drivers/actions` reads, Driver Status Change and Realtime Driver Actioning are webhooks, and the other write is
Transfer Driver (between organizations under one root).

**The operator's limit, 2026-12-29: AED 1,000 of cash HELD, not a number of trips, and set by hand.** Until Uber opens the
scope, the app keeps the list and Operations sets the block in Uber's portal (FIX-STATUS CASHSTOP, `api/cash_stop.js`).
Measured over 30 Nov to 29 Dec: 101 drivers took cash on Uber and held AED 152,401 of all their cash between them; 73 of them
are above AED 1,000 and 74 also take cash on Bolt, Yango or the hotel, which an Uber block does not stop. The 73 are the price
of no hand-in ever having been recorded: were the cash handed in every week, AED 1,000 would have been passed 10 times by 9
drivers in the same 30 days (AED 500: 103 times by 58). A driver takes one cash trip a day at the median, AED 64 on average.

**Trap: a 30-day figure forgives.** Cash held starts 30 days back for a driver nobody has counted, so a blocked driver who
hands nothing in falls under the limit by the calendar alone. A blocked driver is counted from the 30 days before the block
(`heldSince`, `api/cash_held.js`).

## OpenSky Network — flights landing at DXB and DWC (2026-11-16)

The eighth upstream, and the first that is not about the fleet: the operator asked for "flight
details and flights actually landing, and how that impacts the airport trips. use api - any free
api", and supplied an OpenSky Network API client (a free account). Collector
`src/sources/flights.js`, tables in `sql/schema_v125.sql`, read by `GET /api/airport`, shown on
`#airport` (FIX-STATUS FLT). Everything below was measured on 2026-11-16 with the operator's client
from another session; the responses are saved, credential-free, in
`collector/test/fixtures/opensky/` (the arrivals gzipped).

**Credential shape and lifetime.** An API client: `OPENSKY_CLIENT_ID` + `OPENSKY_CLIENT_SECRET`,
exchanged by OAuth2 client credentials — `POST
https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token` with
`grant_type=client_credentials&client_id=…&client_secret=…` as a form → `{access_token,
expires_in: 1800}` (30 minutes), sent as `Authorization: Bearer`. **Basic auth (username and
password on the REST API) was removed by OpenSky on 2026-03-18**; an old snippet that sends one
gets nothing. The client does not expire that we know of; the token does, and the collector
re-mints it a minute before. Both endpoints are settings ending in `_URL`, so environment-only.

**Credits: two allowances, both 4,000 a day on the free account.** Read from the
`X-Rate-Limit-Remaining` header on every answer (the collector records it on each coverage row);
a 429 carries `X-Rate-Limit-Retry-After-Seconds`.

| endpoint | what | cost, measured |
|---|---|---|
| `GET /api/flights/arrival?airport=OMDB&begin=<unix>&end=<unix>` | arrivals at one airport over one UTC day | **30 credits a query** (3970 → 3940 → 3910) |
| `GET /api/states/all?lamin=24.70&lomin=54.95&lamax=25.45&lomax=55.65&extended=1` | live state vectors over Dubai | **1 credit**, from a SEPARATE pool (3999 → 3998) |

So the first run's backfill of 30 days at two airports is 60 queries, 1,800 credits; a day after
that is 2 queries, 60 credits; the live watch every two minutes is 720 of the other pool.
`OPENSKY_CREDIT_FLOOR` (600) stops an arrivals run before it spends the day.

**The nightly batch — the trap here.** `/flights/*` is published by a batch process after the UTC
day ends: the same arrivals query for the CURRENT UTC day answered **404** while yesterday's held
438 landings at OMDB. And a 404 is also what OpenSky answers for "no flights in that interval".
So a 404 is an answer, not an error, and what it means depends on the day: for yesterday, "not
published yet" (retried at every slot); for an older day, "none returned" (asked three times, then
left, the reason kept). Today's landings can only be ESTIMATED, from the live feed. When exactly
the batch lands is not measured — 11-15 was complete by 09:26Z on 11-16 — so the collector tries at
01:41Z and every third hour after, asking only for what is still missing.

**What an arrival carries** (438 at OMDB and 74 at OMDW for 2026-11-15): `icao24` (the
transponder, lower-case hex), `callsign` (space-padded), `firstSeen`, `lastSeen` (unix seconds;
**lastSeen is the landing, to within minutes** — the last position report near the field),
`estArrivalAirport`, `estDepartureAirport` (**null for 163 of 438** at OMDB: OpenSky could not
tell where the flight started; 182 of the 512 at both), `estArrivalAirportHorizDistance` /
`…VertDistance` (metres from the field at the last report), `estDepartureAirport…Distance`, and the
two candidate counts. The departure airport is an ESTIMATE from where OpenSky first saw the
aircraft: 16 OMDB arrivals at OMDB "came from OMDB" (a go-around, a test or positioning flight, or
the estimate), and some codes are not ICAO at all (`KE-6029`, an OurAirports ident).

**What it does NOT give us.** No aircraft type, seat count, airline name or passenger number — so
landings cannot be turned into passengers, and the page says so. No gate, terminal or scheduled
time (no "delayed"). Not every landing: **438 seen at DXB against roughly 550–600 a day by public
traffic figures** — about three in four, an ESTIMATE that varies by day; the page says "landings
OpenSky's receivers saw", never "all landings". No ground traffic at Dubai: the live snapshot had
about four aircraft within 8 nm of DXB and **none on the ground**, so a live landing is inferred
from the final approach (FIX-STATUS FLT3), never watched. No departures are collected (not asked
for).

**The state vector** (`/states/all`, arrays): 0 icao24, 1 callsign, 2 origin_country,
3 time_position, 4 last_contact, 5 lon, 6 lat, 7 baro_altitude (m), 8 on_ground, 9 velocity (m/s),
10 true_track (deg), 11 vertical_rate (m/s), 12 sensors, 13 geo_altitude, 14 squawk, 15 spi,
16 position_source, 17 category. The box is under one square degree (0.53), OpenSky's cheapest
area band. An empty box is `{"time": …, "states": null}` (OpenSky's documented empty answer, not
yet seen live) — that is an answered poll that saw nothing. Anything else — a 404, a 200 with no
`states` field — is a FAILED poll and is recorded as one (review of 2026-11-16, FIX-STATUS
FLT-R4): the collector's client resolves every 404 because on `/flights/*` a 404 is an answer, and
the live poll used to inherit that and draw an unmeasured hour as "0 landings, live estimate".

**Sharjah is in the box.** OMSJ (25.3286, 55.5172) is about 9.5 nm north-east of DXB (25.2528,
55.3644) with a runway parallel to DXB's (12/30); DWC is 24.8960, 55.1610. The two fields' extended
centre lines are about 8 nm apart laterally, so the cross-track test (≤ 1.5 nm) cannot give one
aircraft to both — and OMSJ is in the rule as a decoy so its arrivals are named and dropped. The
saved snapshot holds one: ABY739 (Air Arabia, based at Sharjah), 267 m, descending, 3.2 nm out on
OMSJ's 30.

**When it runs.** Arrivals `41 1,4,7,10,13,16,19,22 * * *` UTC and 12 minutes after the worker
starts; live every two minutes. Status rows under source `opensky` (modes `arrivals`, `realtime`)
on `/api/status`. The live watch is `realtime` ON PURPOSE (review of 2026-11-16, FIX-STATUS
FLT-R6): the response cache's version moves on any other mode, each move restarts the warmer, and a
two-minute tick that wrote `live` moved it at least every half hour and on every ok↔error flip.
Today's `/api/airport` is read uncached instead (`api/cache.js` neverToday). No `credential_state`
row is written: OpenSky is not one of the fleet's channels, and the banner and the ntfy alerts
should not page anyone about a flight feed.

**The fleet's airport trips, measured against it** (production `/api/trips/list`, 17 Oct – 15 Nov
2026, every booking whose address mentions airport, terminal, Maktoum, DWC, DXB or مطار — 2,995
bookings): the word "airport" alone matched **1,455 pickups and 1,825 drop-offs**; the strict rule
(`api/airport_sql.js`) keeps **391 pickups at DXB** (Uber 240, the hotel channel 151, **Bolt 0,
Yango 0**) and 2 at DWC, and **1,314 drop-offs at DXB** (Uber 986, hotel 284, Bolt 42, Yango 2)
and 26 at DWC. That is **13.0 DXB pickups a day (6 to 19)** — enough for a relationship over a
week or more, and few enough per HOUR (about half a pickup) that an hourly correlation is noisy.
Bolt and Yango drop passengers at the airport and pick none up there in this month.


**Measured on production, 2026-11-16 (deploy of `6ad5d00`, 11:25Z).** The OpenSky client was set on the
collector as two SECRET variables at about 11:00Z. The first arrivals run (11:36Z, twelve minutes after the worker
started) collected 30 UTC days at both airports and stored **16,248 landings**, about 60 airport-days at 30 credits
each — roughly 1,800 of the 4,000-credit flights allowance. The live watch's first poll answered at 11:26Z. For the
Dubai day of 15 Nov `/api/airport` gives 428 landings at DXB (the UTC day held 438); over 19 Oct – 15 Nov, 28 complete
days, airport pickups follow landings most closely **2 hours later, and weakly: r 0.19, 0.3 pickups per 10 landings**,
and airport pickups are **1.4%** of the fleet's bookings (361 of 25,859). The 28-day answer takes 7–13 s uncached.

**Reading a live hour that started mid-hour.** "the live watch answered 13 of 27 polls" is answered polls against the
polls the hour should have had SO FAR (one every two minutes since the hour began) — not failures. The watch began at
15:26 Dubai, so 15:00 could not be watched for two thirds of its polls and stays "not measured"; full hours count.

## Events by web search: ModelArk's built-in tool (2026-11-16)

What the events layer's web tier (`src/sources/events_web.js`, FIX-STATUS EVW) depends on,
measured on 2026-11-16 against `https://ark.ap-southeast.bytepluses.com/api/v3` with the ModelArk
skill's key — not production's `ARK_API_KEY`, which may belong to another account:

| request | answer |
|---|---|
| `POST /responses` `{"model":"seed-2-0-pro-260328","input":"…","tools":[{"type":"web_search"}],"thinking":{"type":"disabled"}}` | **HTTP 403** `{"error":{"code":"AccessDenied","message":"The request failed because you do not have access to the built in tool. Request id: …","type":"Forbidden"}}` |
| `POST /chat/completions` with `tools: [{"type":"web_search"}]` | **HTTP 400** `MissingParameter` `tools.function` |

* **The built-in web search exists on the Responses API only.** Chat completions treats any tool
  as a function tool and asks for its `function` — so the web tier is the one caller in the
  collector on `/responses`, and every other model call stays on `/chat/completions`.
* **It is refused until it is switched on for the account in the BytePlus console.** The refusal
  names the tool ("built in tool"); an `AccessDenied` that does not name it is something else
  (an unactivated model reads the same code) and is reported verbatim, not as the switch.
* **Whether production's key has it is unknown** until the first run: the switch is per
  account, and the account behind production's `ARK_API_KEY` was not the one measured.
* **Cost per call: not measurable yet** — no account tried has the tool. Each web row's
  `raw.call.usage` keeps the response's token counts, and the run log prints them, so the first
  real run gives the figure. The tier asks once a Dubai day (four times on a day of failures).
* **"4,000 credits per day" and `X-Rate-Limit-Remaining` are OpenSky's, not ModelArk's.** A note
  relayed with this task ("your daily allowance, not the number of credits remaining; live usage
  is returned in the X-Rate-Limit-Remaining response header") was first recorded here as
  ModelArk's budget. That is OpenSky's documented REST allowance for a registered user and its
  header (the flights work, `fix/flights`); nothing measured on ModelArk shows either. The tier
  keeps the header in `raw.call` if a response ever carries one; it enforces no credit budget.
* **Request shape is held to what was measured**: no `max_output_tokens`, no tool options
  (`limit`, `user_location`, …). A field never sent to that endpoint is a field that might 400.
* Citations are read from `output[].content[].annotations[]` entries of type `url_citation`
  (the OpenAI Responses form). A lead's url is kept only when it is one of those pages.
* **"The last JSON array that parses" is a citation marker in a search-grounded answer** (EVW
  review, 2026-11-16). An answer ending "Sources: [1] … [2] …" hands `lastJsonArray` the array
  `[2]`; the web tier passes `accept` (an array of objects, or `[]`) so the marker is skipped.
  Any new caller that reads a search-grounded answer needs the same.
* **A web lead is not the record's event.** `detectBreaks` copies `source` and `url` into each
  break's candidates and ranks web leads after every other source, so a month of leads cannot
  push Ramadan or a season out of the eight slots; the break card labels them "web search".

**Measured on production, 2026-11-16 11:28Z (deploy of `6ad5d00`).** Production's `ARK_API_KEY` account refuses the
built-in tool too: `POST /responses` with `tools:[{type:"web_search"}]` answered **403 AccessDenied** ("you do not have
access to the built in tool"). The tier recorded "ModelArk's built-in web search is not enabled for this account — an
account owner switches it on in the BytePlus console" on `/api/status` (events / web) and on #causes, and retries every
six hours. Nothing about the answer's shape, its citations or its cost is measured until the tool is on.

## Trap: a cancelled booking's missing end time is not a missing dropoff (2026-11-16, FIX-STATUS CXA)

Belongs with "Traps that have cost time more than once". `ended_at IS NULL` on a booking means two different things:
the channel did not send a dropoff for a ride that happened, or the ride never happened. Measured on production, 4,371
of the 4,427 cancelled bookings since 1 October carry no `ended_at` (the 56 that do: 47 Yango `cancelled`, 5 Bolt
`client_cancelled`, 4 Bolt `client_did_not_show`). Any count or drawing keyed on `ended_at IS NULL` alone — "N with no
dropoff reported" — counts every cancellation as a gap in the record. Split on `outcome = 'not_completed'` first, and say
who ended it with `api/cancellation_sql.js` (CANCEL_CASE, DECLINED_SQL), never a second reading of the status words.

## What a driver actually earned, against what the platform paid — 2026-11-16 (FIX-STATUS ERN)

Measured for the Earnings tab's Actual earnings tile, `GET /api/driver/kpis?from=2026-10-01&to=2026-10-31`
on production, three of the busiest drivers in `/api/drivers/directory?days=30` (numbers only):

| | booked revenue | Platform earnings (`reported_earnings`) | Actual earnings (`day_money`) | statement net | priced, no statement | statement cash | `accounted` |
|---|---|---|---|---|---|---|---|
| driver 1 | 28,184.56 | 18,177.30 | 21,699.83 | 20,951.83 | 748.00 | 3,945.01 | 21,699.82 |
| driver 2 | 28,510.79 | 19,181.28 | 21,680.86 | 20,726.86 | 954.00 | 3,120.79 | 21,680.90 |
| driver 3 | 21,194.60 | 13,758.13 | 15,570.80 | 14,997.80 | 573.00 | 2,233.80 | 15,570.84 |

* **Platform earnings is Uber's bank side, every time.** `reported_payout_platforms` is `["uber"]` on all
  three, and the payout sits AED 1,812.67 to 3,522.53 under `day_money`. It is the transfer, not the
  earnings.
* **Payout + statement cash still overshoots the statement**, by AED 422.48, 621.21 and 421.13 — the
  non-closure recorded above ("`gross = bank + cash` does not hold") is still true on October's data.
  Never build a figure as Platform earnings + Cash collected.
* **`day_money` and fleetIncome's `accounted` agree to within AED 0.04** on all three (rounding: one is
  summed per day, the other per platform). They part only on Yango, which `accounted` counts on its
  payout and `day_money` on its fares.
* **Uber's statement reached every day of the month** (`day_stmt_days` 31 of 31), and for
  2026-11-01..16 it reached all 16 days although the last closed statement week ended on the 15th
  (`statement_fare_to` 2026-11-15): the open week is already spread across its days.

### Trap: an unpriced booking is not missing money where a statement covers its day

`moneyInTile` (ui.js) prints "at least" and "this is a floor rather than the total — Uber files its fares
in a weekly payments report" whenever `k.trips > k.priced_trips`. On driver 1 above that is 30 unpriced of
502 — with 43 bookings never completed (a ride nobody took has no fare and never will), the Uber statement
on 31 of 31 days (an unpriced Uber booking's money is INSIDE the statement's net), and fleetIncome's
`dark_bookings` **0**. So the Overview's Money in reads "at least" with a reason that is not the true one.
The honest floor is `dark_bookings` — bookings on a channel that reports no money for them at all
(`api/income_sql.js` darkOf) — which is what `api/public/actualearnings.js` gates on. The Overview tile
itself is unchanged by ERN and is a separate fix. **Fixed the same day (FIX-STATUS MIF):** both tiles gate on
`/api/driver/kpis` `unpriced_unstated` — completed bookings with no fare that no statement covers.

## SearchInfinity — BytePlus's web search API (measured 2026-11-16, FIX-STATUS EVW2)

The operator said "Searchinfinity is already active in modelark". It is not ModelArk's Responses-API `web_search` tool
(still 403 AccessDenied on production's `ARK_API_KEY` account) but a separate API on another host:

| | |
|---|---|
| endpoint | `POST https://torchlight.byteintlapi.com/search_api/web_search` |
| auth | `Authorization: Bearer <API key>` — the key alone; the console's numeric "API key ID" is not sent |
| body | `{"Query": "...", "Count": 10, "TimeRange": "OneMonth"}` (also `Filter: {Sites, BlockHosts}`; TimeRange OneDay/OneWeek/OneMonth/OneYear) |
| answer | `{ResponseMetadata: {RequestId, …}, Result: {ResultCount, WebResults[], SearchContext, TimeCost, LogId, Choices, Usage}}`; each result `{Id, Title, Url, Snippet, Summary, SiteName, LogoUrl, PublishTime, PublishTimeUnix, SortId}` |
| refusal | HTTP 200 with `ResponseMetadata.Error {Code, CodeN, Message}`: 700901 invalid key, 700429 rate, 10403 forbidden or quota, 10400 bad request, 10500 server |
| speed | 1.3–2.8 s a search, measured; no rate-limit header was returned. Third-party integrations cite 5 QPS and a monthly free quota (unverified here) |
| where the key lives | DigitalOcean, collector component, `SEARCHINFINITY_API_KEY` (SECRET). Never in the repository |

Measured with the operator's key: "Dubai events concerts exhibitions November December 2026", OneMonth → 10 current pages
(Time Out Dubai 9 Nov, Gulf News 1 Nov, What's On, The National, few.ae on National Day, Travel and Tour World). The
tier's seven searches for 16 Nov – 6 Dec returned 57 distinct pages, among them the Government of Dubai Media Office on
DWTC's 20 November exhibitions and Dubai Week's sports calendar.

## Where the car was, all day — measured 2026-11-16 (FIX-STATUS WHR)

The operator: "whether pick up or drop off, we should ideally know where the car was at all times. currently we just
focus on trips, but if we can figure out where the car is at all time that would be great too."
`GET /api/vehicle/whereabouts?plate=&day=` (or `from`/`to`, a week at most) accounts for every minute of a Dubai day of
one car; the arithmetic is `api/whereabouts.js`, the page is the vehicle's **Where it was** tab.

### What each segment kind means

Every interval between two consecutive fixes of ONE tracker is judged by its two ends — how far apart, how long apart:

| kind | when | basis |
|---|---|---|
| **stay** | two fixes within 150 m, inside the tracker's parked rhythm (CABMAN 70 min, FMS 30 min); a run of them lasting 10 min or more | watched (`fixes`) |
| **drive** | two fixes at different spots within 20 min (`GAP_MIN`, the journey map's step); a same-spot pause under 10 min stays inside the drive. km from the fixes, or FMS's own journey distance where a journey lies inside the drive (±10 min) | watched |
| **quiet: parked** | two fixes within 150 m with a gap past the rhythm: "parked, tracker quiet" | **inferred** |
| **quiet: booking** | a completed booking's span inside a quiet stretch; its drop-off (and its pickup, where `ended_at − duration_s` places it) anchors the car's area AT THAT MINUTE, "from a booking, not a tracker fix". The minutes between the two pins are not placed: the job says what the car was doing, not where it was at 12:40 (independent review, 2026-11-16 — it was counted inferred, which moved a whole job from unknown to inferred on the headline). A booking inside a parked-and-quiet stretch breaks the inference: the rest becomes "moved" | unknown (its two ends pinned) |
| **quiet: moved** | different spots, gap over 20 min: "moved while the tracker was silent — route not known", with both ends and how far apart they are in a straight line | unknown |
| **quiet: before_first / after_last** | no fix of the tracker before (after) the stretch at all; after the last fix only while the silence, measured to NOW, is under a day — past that it is **silent** (review, 2026-11-16) | unknown |
| **quiet: silent** | any gap over 24 h, whatever its two ends say: "no reading since …" | unknown |
| **quiet: no_tracker** | the car has never sent a position | unknown |

The trackers file on movement, so two fixes at one spot with nothing between, inside the tracker's own parked rhythm, are
the tracker saying the car stood there. Past the rhythm the report that should have come did not, so whether the unit was
alive in between is not known: that is why parked-and-quiet is inferred and counted apart. The two trackers on one car
are never mixed (the one with more fixes that day is read; the other is named in `tracker.second`). Bookings are laid in
only in `with_bookings` (manifest class BK), so a role that sees bookings as totals gets the tracker's own account.

### The thresholds, measured

40 cars drawn at random from `/api/live`'s roster (20 listed FMS, 20 CABMAN), 9 days each (8–16 Nov), fixes from
`/api/map/journey` (GET), 42,168 consecutive-fix intervals:

| | CABMAN | FMS |
|---|---|---|
| same-spot (≤ 150 m) gaps ≤ 20 min | 52.8% | 97.7% |
| ≤ 30 min | 54.9% | 99.3% |
| ≤ 60 min | 62.0% | 99.7% |
| ≤ 67 min | 97.9% (the heartbeat sits at 65–67 min) | 99.8% |
| ≤ 70 min | 98.2% | 99.8% |
| over 6 h | 0.12% | 0.08% |
| different-spot gaps ≤ 20 min | 95.4% | 99.4% |
| parked pairs within 50 m / 150 m / 250 m | 91.8% / 94.6% / 95.6% (pairs 55–70 min apart) | 99.3% / 99.65% / 99.78% (stopped pairs 8–30 min apart) |

So the parked rhythm is 70 min for CABMAN and 30 min for FMS, and the stay radius is 150 m: widening it to 250 m (the
radius `/api/where`'s stop rule uses) gains one point on CABMAN and a tenth on FMS, and makes a car crawling through a jam
"one place". FMS in November kept reporting every ~6–13 minutes while parked, unlike the September measurement above
("can go quiet most of a night parked"); its long silences are still there, just rare.

### Coverage per tracker, measured on production

The same sample, 9–15 Nov (7 whole days, each read with its neighbours' fixes), grouped by the tracker actually read:

| | cars | car-days | positioned | inferred | unknown |
|---|---|---|---|---|---|
| FMS, every car-day | 19 | 133 | **81.4%** | 5.6% | 13.0% |
| FMS, car-days with at least one fix | | 121 | **89.5%** | 6.1% | 4.4% |
| CABMAN, every car-day (all had a fix) | 15 | 105 | **82.8%** | 5.1% | 12.1% |
| no fix at all 8–16 Nov | 6 | 42 | 0% | 0% | 100% |

The median car-day was 95.7% positioned on FMS and 87.1% on CABMAN (10th percentile 57.3% and 58.6%). The unknown minutes
are different in kind: FMS's are mostly whole days a unit was silent (7,711 of 24,991 minutes silent, 12,129 before a
unit's first fix of the week) — on days it reported, only 4.4% is unknown; CABMAN's are almost all "moved while the
tracker was silent" (18,353 of 18,353 minutes): 372 stretches, 347 of them (93%) lasting 20–70 min and 307 (83%) with
ends under 2 km apart — short hops CABMAN did not report, between two places it did. 6 of the 40 sampled cars (15%) sent no fix in the nine days; on production the route reads their last fix ever and
says "no reading since …" (the journey sample cannot tell that from never). Measured with the module itself on the
fetched fixes; the area names were not part of this measurement (the journey route returns none).

### Traps this added to the list

* The same gap means different things per tracker: an hour at one spot is CABMAN's parked heartbeat (watched) and past
  FMS's rhythm (inferred). A single "quiet after N minutes" for both would call every parked CABMAN hour inferred or every
  parked FMS hour watched.
* A gap over a day is never "parked", even when both ends are the same spot: past a day a parked car and a dead unit look
  the same until the car moves.
* **A stay's "since" is only as early as the earliest fix the day was read with** (independent review, 2026-11-16). The
  route reads six hours before midnight and the one fix before that, so a CABMAN car parked since 10:00 reaches the
  segmenter from its 17:05 heartbeat. A run that begins on that earliest fix says "since at least" (`since_at_least`); a
  run that begins after a drive or a silence began where it says.
* **A silence with no fix after it is measured to now, not to the end of the day** (same review). The interval rule calls
  a gap over a day "silent" as soon as a next fix closes it; measured to 24:00, a unit dark for six days drew its last day
  as "after the last fix of the day" and the † band said "Silent over a day: No".

### Independent review, 2026-11-16 — what changed and what did not

Three corrections, each revert-proven (FIX-STATUS WHR-R1–R3): a booking's minutes in a silence are unknown with two
pinned ends, not inferred; "since" is "since at least" when the stay begins on the earliest fix read; a silence after the
last fix is measured to now. None of them moves the coverage measured above: that measurement ran on the trackers' fixes
alone (no bookings), and "after the last fix" and "silent" are both unknown. What the first changes is
`coverage_with_bookings`, which can now only move minutes from inferred to unknown (a booking breaking a parked
inference), never from unknown to inferred.


## Where each car spent the night — the definition and its limits (2026-11-16, FIX-STATUS OVN)

The operator: "also add the overnight parking table on the fleet page also in drivers activity list and drivers day
page". `GET /api/overnight` answers; `api/overnight.js` owns the definition and the words; the fleet page (#vehicles),
the driver's Activity rows and the driver's day draw it (`api/public/overnight.js`).

### The definition

* The **night of D** is the evening of D into the morning of D+1; its **window** is 00:00–05:00 Dubai on D+1. A night is
  named by the evening it begins on, so the Activity row for Monday carries the night of Monday.
* The car's place is the **WHR stay** (`whereaboutsDay()` for D+1) with the most minutes inside the window — from the
  **tracker alone** (no booking is read: a booking laid into a quiet stretch is BK detail and would change which stretches
  are "moved" and which "parked"). The day is read from 18:00 on D to 12:00 on D+1 plus the nearest fix either side per
  tracker, and judged with now held at 12:00 — so a car driven off at 07:30 says 07:30.
* **parked**: that stay holds MORE than half the window's minutes (exactly half is not). Its basis is the window's own —
  a stay watched all evening and quiet from 23:00 is, for the night, **inferred**, and the fleet table counts it so.
* Otherwise the largest of **silent** (no reading for over a day), **unknown** (moved while the tracker was silent, before
  its first fix, after its last) and **moving** (drives, plus stays at more than one place), ties to the less certain;
  **no_tracker** when no position was ever recorded. Each carries `reason`, the WHR stretch's own sentence where one
  stretch decides it. Unnamed ground (no `place_cell` name) is `area: null` with "ground the fleet has never driven near
  has no name" — the position is kept, a name is never guessed.
* Fleet-wide, the **population** is every plate × tracker with a positioned fix (never `uber`, never 0,0) in the seven
  days to the window's end; CABMAN's listed cars that sent nothing that week are counted in the population sentence. FMS
  keeps no list here, so an FMS car silent all week is simply not in the table, and the sentence says so.
* The driver pages ask about the car the person drove LAST that day (Activity, the night after; the day page's night
  after) and FIRST (the day page's night before) — the latest booking that ran, else the latest booking with a plate,
  else (day page) the custody window. The car's night is the car's: nobody is said to have parked it.

### Measured on production fixes, the night of 15 Nov (GET only)

40 cars of `/api/live`'s 136 (20 CABMAN, 20 FMS, evenly spaced), fixes from `/api/map/journey` for 15 and 16 Nov, run
through the module itself (`carNight` via `sliceNight`). 7 of the 40 had no fix on either day (on production the route
reads their last fix ever: silent, or not in the week's population). Of the 33 with fixes:

| | cars | parked, seen | parked, inferred | unknown | moving |
|---|---|---|---|---|---|
| CABMAN | 15 | 11 | 1 | 1 | 2 |
| FMS | 18 | 10 | 1 | 5 | 2 |
| all | 33 | **21** | **2** | 6 | 4 |

So 23 of 33 (70%) are placed for the night; the median parked car's stay covered all 300 window minutes. FMS's unknowns
are the night's real gaps: an FMS unit quiet overnight whose fixes either side are 500 m apart is "moved", not parked
(WHR's 150 m rule), and a unit whose first fix of the 16th came at 08:27 is "before the first fix". The area names were not
part of this measurement (the journey route returns none), and the journey sample cannot see a fix before the 15th.

### Cost

~80 fixes a car in the 18-hour read (0–181 over 16 sampled cars), so the fleet-wide read is about 11,000 rows placed on
`place_cell` by its primary key, plus one LATERAL probe each side per plate × tracker. Plates mode is one range query for
up to 10 cars × 31 nights. Cached once the night's READ has ended at 12:00 on D+1 (not the window's 05:00 — trap above,
review OVN9), so the default table (last night) is computed on every request until noon.

Review, 2026-11-16 (GET only): a whole day is heavier than the night sample says — `/api/vehicle/whereabouts` gave
229–241 FMS fixes a car-day for 9–15 Nov on one car (every 6 min, all day) and 129 CABMAN fixes by 21:55 on another. So
the fleet-wide population step (7 days of `telemetry_snapshot` on `telemetry_captured_idx`, every source scanned, `uber`
filtered after) reads on the order of 200,000+ rows; not timed on production (the route is not deployed). A month of
plates mode at 240 a car-day is 7,400 fixes a car: the first draft re-sorted each car's month for every night and took
4.6 s of synchronous arithmetic for 10 cars × 31 nights on the review machine (0.76 s for two); `carNights` sorts once
and takes ~0.19 s (OVN10). `/api/vehicle/whereabouts` itself answered in 0.77–1.08 s end to end.

### Limits, stated

* Not who parked it, and not more than the window: a car parked 00:00–03:00 and driven 03:00–05:00 is parked; the from–to
  says the rest.
* "Since" and "until" are bounds where they are bounds: "by 17:05" when the stay began on the earliest fix read (WHR's
  rule), "still there at 12:20" when it was still there at the first fix after the read — and "still there at 06:50"
  whenever what follows the stay's last fix is a stretch the tracker did not watch (no fix since, moved while silent):
  the last fix is then when it was last SEEN there, not when it left (review OVN11 — a CABMAN car read at 06:30 between
  hourly heartbeats said "22:10–06:00" as if it left at 06:00). Only a watched drive after it makes the end a departure.
  Not done for the start: a stay entered after a moved-while-silent gap began "by" its first fix, but is printed as
  beginning there (the common case — arriving on a watched drive — is exact).
* A one-fleet reader is refused the route (`mixed`): the by-area line and the counts are over both fleets, and the
  driver pages read cars by plate whatever fleet their tracker reports under (the reason says both since review OVN13).
* A shift that runs past midnight: `/api/driver/shift` files each booking under the Dubai day of its REQUEST, so "the car
  driven last on D" is the last car of the evening, and its night is often "on the move" — the person drove on. True,
  and said; measured on one production driver, 6 of 12 days in 4–15 Nov had a first booking between 00:05 and 00:58.
* An Activity day with no plate on any booking says "no booking that day names a car"; the day page falls back to the
  custody window. True on both, not yet the same (review, not fixed).
* A plate outside `^[A-Z0-9]{2,12}$` refuses the whole call it rides in (up to 10 cars × 31 nights). Every plate on
  production passes (136 of 136 on `/api/live`, 120 of 120 on `/api/vehicles` since August, 2026-11-16).

## Network International card-machine payments — the team's sheet, measured 2026-11-23 (FIX-STATUS CARD)

Drivers take real cash and card payments on card machines. The operator's team keeps a Google Sheet
("view: Network Data") of every card payment. The operator: "This shows how much was in card machine. The
rest is real cash still left in the driver." `src/sources/network_cards.js` reads it hourly at :33 Dubai,
signed in as a Google service account (`src/google_sheets.js`). `api/card_routes.js` serves it, and
`sql/schema_v127.sql` holds it.

**What a row carries:** an Emirates ID, a day, the fleet (in a column headed "Platform"), the terminal id
and the amount. That is all. There is **no time, no transaction reference and no card type**, so:
- identical rows cannot be told from a double entry; there were 413 on the sheet, and they are counted as
  separate payments, as the sheet's own total counts them;
- a payment cannot be matched to a trip by time.

The operator can get Network International's own report, but it carries no terminal id, so the sheet stays
the source ("in driver's history, the terminal ID should be there so that we can trace back").

**Measured on the sheet (read through the Drive connector, 2026-11-23):**
- 8,034 payments from 2025-12-13 to 2026-11-22, totalling AED 542,744.80.
- 146 Emirates IDs and 119 terminals.
- Monthly totals:

| Month | AED | Drivers |
|---|---|---|
| Jan | 87.8k | 71 |
| Feb | 77.2k | 68 |
| Mar | 25.0k | |
| Apr | 17.0k | |
| Sep | 62.3k | |
| Oct | 66.0k | 83 |
| Nov (to the 22nd) | 62.2k | 83 |

- 17 negative amounts, down to −700, totalling −AED 1,409. These are **chargebacks** (the operator: "the
  calculations are correct"; "fare isn't lost. it usually comes back"). They are kept signed.
- 7 amounts are over AED 1,000, the largest 7,789. The operator: "the amounts are real".

**The Emirates ID is the sheet keeper's mapping of terminal to driver** (Network International knows
terminals, not drivers).
- Terminals move between drivers. The operator: "they aren't fixed, terminals change". 57 of 113 mapped
  terminals passed between drivers, and none ever had two drivers on one day.
- So a payment is placed by its ID, **never by the car**.
- 572 payments (AED 67,306, 12%) say "Not Found" (368) or "N/A" (204), meaning no driver was mapped that day.
  - The terminal's own history places only 3 of them, the cases where the same driver held it on both sides.
  - 349 (AED 55,952) are on terminals the sheet has **never** mapped to anyone. Those can only be fixed where
    terminals are handed out.

**Placing an ID on a driver** goes through the `card_id_person` view:
- a person's link (`card_id_link`) comes first;
- then the HR export: the newest upload carrying the ID, through its matched platform accounts and the person
  spine;
- an ID the export ties to two driver records is placed on neither.

Measured against the HR export of 23 Sep (via each HR driver's `/api/driver/profile`, 133 GETs): **101 of 146
IDs, 81% of the ID'd money**. Of the 45 unplaced IDs, 28 stopped before the export. The other 17 are still
active and account for AED 23k of the AED 140k since then.

**Credential:** **the sheet's link** (CARD-1b). The sheet is shared as "anyone with the link can view";
measured 2026-11-23, its CSV export answered without a sign-in. One GET of
`…/spreadsheets/d/<id>/export?format=csv&gid=<tab>` reads it, with no account. That makes the link the
credential, because anyone holding it reads every driver's Emirates ID. It is the SECRET
`NETWORK_SHEET_LINK` on the collector in DigitalOcean, and is not in the code; the sheet id once sat in the
code's defaults and remains in git history. If the owner restricts the link, the reader says "not open to
anyone with it any more". The fallback is a Google Cloud service account: its JSON key goes in
`GOOGLE_SERVICE_ACCOUNT_JSON` (Settings → Card machines) and the sheet is shared with its `client_email` as
Viewer. That path is used whenever a key is set. With neither set, the hourly tick logs "skipped" and the
pages say the sheet has not been read. The worker also reads once three minutes after it starts.

### Traps
* **A read is the WHOLE sheet and replaces everything stored; it never appends.** The first build replaced
  only the days between a read's first and last payment. Then a row dated 2026-12-01 by mistake, once
  corrected, stayed stored forever, and a last-day row re-dated a day earlier was kept twice (the review of
  2026-11-23).
  - **When a read is held:** if it keeps under 90% of all stored payments; if any month holding 20 or more
    loses more than a tenth (a deleted month is about 9% of a year, which the overall share alone let
    through); or if it is empty or every row is unreadable.
  - **Locking:** the write takes `pg_advisory_xact_lock` and counts only after holding it. Two processes
    (a by-hand run, or a deploy overlap at :33) would otherwise each keep their own insert under READ
    COMMITTED, doubling every payment, and the guard would then hold every later read.
  - **Writing a held read:** `node src/index.js network-cards --accept-shrink` writes it once a person has
    looked.

  Test: `test/network_cards.test.mjs` §3.
* **The sheet has two columns headed "Date"**, and only the first is filled. Columns are found by header name,
  never by position, and the first match wins. Through the Sheets API, dates are asked for as **serial
  numbers** (`dateTimeRenderOption=SERIAL_NUMBER`). Through the link, the CSV carries a date **as displayed**
  ("1-Jan-2026" today), and serials cannot be had. So a slash date is read only when the column itself proves
  the order: a first part over 12 means day-first, a second part over 12 means month-first. Otherwise it is
  counted out with that reason. As formatted text, a sheet in a US locale writes 11/5/2026, and a fixed
  day-first reading would silently swap every day 1–12.
* **"Not in `card_id_person`" does not mean "not on the HR export".** The view leaves out an HR row that
  matches no live account. A route that took absence from the view as "not on the export" served the HR
  document number with a false reason. Ask `hr_roster_row` directly (`/api/card/review` `on_hr`). Since the
  fix, `test/hr_roster_numbers.test.mjs` sweeps the card routes over payments under every seeded HR number.
* **A ref for an Emirates ID must be keyed.** About 10^8 candidates, or ~10^5 for a reader shown the last
  four digits, is reversed from an unkeyed hash in under a second. `refOf` is an HMAC under a server-held key.
* **Two 403s from Sheets.** "Not shared with the account" is one. The Sheets API not enabled in the project
  (SERVICE_DISABLED) is the other, and the usual first-setup failure. They are said apart, with Google's own
  words, and only the first marks the key.
* **An ID the HR export carries is an HR document number.** `/api/driver/profile` is the only route allowed to
  serve one (`api/redact.js` HR_NUMBERS_SERVED). So the review list shows the number only for IDs the export
  does **not** carry. An ID the export puts on two records is listed without it, with the fix: fold the
  records.
* **Card reads must not be served from the response cache.** `api/cache.js` keys on a version that only a
  collection run or a rollup advances. A link on the review list advances neither, so production served
  `/api/card/review` x-cache: stale (45 minutes old), and a link click would have redrawn the ID as still
  unplaced. `/api/card/` is on NEVER, as `/api/charging/` and `/api/same-person` are, for the same reason
  (CARD-2).
* **The cross-check against cash trips (CARD-2):** a card payment settles a cash trip, so a driver-day's card
  total is checked against that day's `trip_cash`. The cash trips are placed by the whole account key and
  dated by the Dubai day requested.
  - **Covered:** within AED 5 for tips and rounding.
  - **Covered with the day before:** using the day before's leftover, for a fare taken before midnight and
    paid after.
  - **Over, or no cash trips:** either the sheet put the payment on the wrong driver, or a ride on no platform
    was paid by card.

  A window starting mid-month reads the day before's card payments too. Without them, the day before's whole
  cash would count as leftover and an over day would read as covered (test §9).
* **The hotel channel files a card-machine fare as `pos-driver`, never `cash`** (CARD-2b, measured
  2026-11-23). Its payment types:
  - `pos-driver`: the driver's own card machine;
  - `pos-supervisor`: the supervisor's card machine;
  - `cash-driver` and `cash-supervisor`: cash held by the driver or by the supervisor;
  - `room-charge`, `hotel-charge` and `posted-for-salary`: on account;
  - `foc-complimentary`: free.

  A cross-check against `trip_cash` alone called 24.6% of driver-days "no cash trip at all" (AED 113,760),
  most of it hotel drivers whose card payments were their pos-driver fares, matching to the fils. Card
  payments are therefore measured against cash trips **plus** pos-driver fares.
  **For the cash position (CARD-3):** pos-driver fares were never counted as cash held (`driver_holds_cash`
  is `cash` and `cash-driver` only). Subtracting every card payment from cash would take those twice;
  subtract only what settles cash trips.
* **Read trips for a set of people by their account ids, not by joining the views.** `trip_cash` →
  `trip_ext` → `trip_norm` runs a LATERAL per trip. Joined to `driver_platform_id`, the whole year read every
  trip and took 4.5–6.6 s on production. Asking with `driver_ext_id = ANY(…)` rides
  `trip_driver_requested_idx`; map back by (platform, id), so the same id on another platform is not
  counted.
* **There is no cash position to subtract from** (measured 2026-11-24). No driver has a cash opening and there
  is no cash deposit, so "cash still held" is absent for everyone. The only cash figure is the cash-fare
  ceiling. The operator chose "net card off cash fares": **cash in notes** = cash fares − the part card
  payments paid (CARD-3).
  - **The rule:** chargebacks are left out. Card pays pos-driver fares first, then that day's cash, then the
    day before's leftover (one day back). The rest is "not taken off", never deducted.
  - **Book what card paid on the FARE's day, not the card's** (the review of 2026-11-24). Booked on the card's
    day, a window starting the day after a carry showed more paid by card than there was cash (200%), because
    the cut in notes had landed on the day outside the window. On the fare's day, cash − paid by card = in notes
    over any window. Card that paid the day before is a figure of its own (`paid_prev_day`,
    `paid_before_window`).
  - **Any allocation over a window needs the card of the day before the window**, not only its cash (the same
    trap as CARD-2's cross-check, test §9). Without it that day's whole cash looks free to carry. The driver
    route made this mistake once, through its 90-row LIMIT. Read the day before for the carry only: a driver
    whose only card payment falls there is not in the window.
  - **Status:** the operator approved it **from August** on 2026-11-24 (CARD-3b). What card settled of cash
    fares on fare days from 2026-08-01 comes off the ceiling, the driver's two cash-taken tiles and the
    ceiling's weekly line. The rule lives in ONE place, `src/card_notes.js`. The cash text (CARD-4) asks for
    the day's cash less card.
  - **Measured on production, month by month (2026-11-24; AED, rounded):**

    | month | drivers | cash fares | card | settled cash | hotel machine | not taken off | in notes |
    |---|---|---|---|---|---|---|---|
    | 2026-01 | 48 | 128,751 | 61,542 | 43,697 | 0 | 17,646 (29%) | 85,054 |
    | 2026-02 | 48 | 105,969 | 63,210 | 41,970 | 0 | 21,138 (33%) | 63,998 |
    | 2026-03 | 35 | 18,889 | 13,614 | 5,786 | 0 | 7,752 (57%) | 13,102 |
    | 2026-04 | 23 | 14,712 | 14,785 | 6,058 | 0 | 8,726 (59%) | 8,654 |
    | 2026-05 | 31 | 26,911 | 19,253 | 7,449 | 0 | 11,799 (61%) | 19,462 |
    | 2026-06 | 33 | 33,407 | 23,155 | 11,175 | 0 | 11,979 (52%) | 22,232 |
    | 2026-07 | 43 | 50,072 | 26,163 | 13,286 | 3,990 | 8,887 (34%) | 36,787 |
    | 2026-08 | 49 | 64,317 | 26,378 | 16,190 | 6,285 | 3,902 (15%) | 48,127 |
    | 2026-09 | 50 | 88,540 | 43,300 | 31,203 | 7,270 | 4,827 (11%) | 57,337 |
    | 2026-10 | 66 | 133,870 | 50,044 | 36,734 | 8,345 | 4,708 (9%) | 97,136 |
    | 2026-11 | 66 | 111,888 | 47,283 | 31,978 | 10,335 | 4,917 (10%) | 79,910 |

    The hotel's card-machine fares first appear in July: there is no pos-driver fare in what we hold before
    then. Cash fares fall from 106k in February to 19k in March (Uber's own trip count fell the same way:
    the table at the top of this file). So January to July carry card money with no fare to set it against,
    29–61% a month. It is not taken off, so it never lowers notes. From August the fares explain 85–91%.
* **`card_fare_day` is as fresh as the last card read, not the last trip** (CARD-3). It is refreshed after
  each read, hourly at :33, whether the sheet answered or not: the last 14 days, and once a day in full. A
  trip collected after a read shows at the next one. A trip more than 14 days back shows at the next full
  rebuild. Until the first full rebuild sets `fares_full_at`, the pages read the trip views live (19 s for
  a year).
  - **The table covers `fares_from` (the day before the first card payment at the last full rebuild)
    onwards, no earlier.** A range starting before it is read live. A first card payment that moves earlier
    forces a full rebuild at the next read.
  - **A cash trip with no fare on record** (`trip_cash.cash_amount` NULL) is counted in `cash_unvalued`,
    never valued as 0. Where there are any, the cash shown is a floor, and the page says so.
  - **In tests:** any `collect()` call sums the fares and sets `fares_full_at`. A suite that seeds trips
    afterwards must clear the table and that state, or call `refreshFares` (test §9 vs §10).
  - **The cash text reads the trips live** (`notesByPerson({ live: true })`), because its amount comes from
    live `trip_cash`. The table can be an hour behind a catch-up that lifted a fare to Uber's cash figure.
* **The four cash words, defined once (CARD-3c, the operator, 2026-11-24):**
  - Cash Trips (including POS) = the cash trips + the hotel's fares on the driver's own card machine.
  - POS payments = those hotel fares + the card payments that paid cash trips (from 1 Aug 2026).
  - Cash in hand = Cash Trips (including POS) − POS payments.
  - Bank Collection = what the platforms wired + POS payments ("that comes into the bank").
  - Finance uses the same definitions summed over the fleet (CARD-3d, CARD-3e). Cash Trips (including POS),
    POS payments and Cash in hand sit in a row, and the first minus the second is the third. The old
    "measured portion" (the settlement class, supervisor cash included) is gone from the tiles.
* **Traps from CARD-3b/CARD-4 (the review of 2026-11-24):**
  - **The driver page asks by ACCOUNT.** `/api/driver/kpis?id=<account>` never carries `?person=`, so
    `d.person_id` is null on every real page. Look the person up on the spine (`driver_platform_id` over
    `d.ids`), as the register does. A test that calls only `?person=` proves nothing about the page.
  - **A window needs the day AFTER its end**, for the card just past midnight that paid its last fares.
    Without it, October and November each asked alone take that card off neither (`notesByPerson` reads
    to+1, never past today).
  - **"The sheet has the day"** is: payments dated the day, and the sheet's last real day at or after it.
    Rows dated after the Dubai day of the read are not counted, because the sheet is typed by hand and one
    row dated a month ahead would open the text's gate every morning. **A day pasted only in part cannot be
    told from here.** The text then asks for what it can see.
  - **The card part is unknown, never 0**, in these cases: no Emirates ID is known for the driver; the
    window is before August or in the future; the sheet was never read, or its read failed. `cardPartFor`
    returns `{card: null, absent}`. Days after the sheet's last day are not netted, and the means says so.
  - **A card ID link moves the netted figures without a run**, so `card_id_link` is in the response cache's
    version key (`api/cache.js`).


## Network International's emailed POS reports — measured 2026-11-26 (FIX-STATUS NIR)

Network International emails each merchant account a **MERCHANT TRANSACTION ACTIVITY** PDF for the day before. It
comes from NI Merchant HD (`nifax@network.ae`) to the accounts address at about 09:20 Dubai, and on 26 Nov it was
forwarded at 12:05 to the mailbox the collector reads. The mailbox's address and password are DigitalOcean variables
(`NI_MAIL_USER`, the secret `NI_MAIL_PASS`, env-only `NI_MAIL_HOST`), never the repository. There is one email per
merchant: Ecosine is 200600866495, Egari is 200601523517.

**What a report row carries:**

| field | example |
|---|---|
| the bank's date | DD/MM, no year; the year is the report's, and a date after the report's span is the year before |
| terminal | 10389535 |
| masked card | `529782XXX5583` |
| type | SALES; no other type seen yet |
| acquirer reference (ACQ_REF_NBR) | **unique per transaction** |
| auth code | 632203 |
| amounts | transaction, MSF (the bank's fee), fee, VAT on the fee, net paid |
| card class | E/I, E/D/C/CN |

A report ends with its grand totals: count, value, commission, VAT, NET PAYABLE.

**It does not carry** a driver or the time of day.

**Measured on the first two reports (25 Nov):** Ecosine 35 payments (AED 2,130.65 gross, 2,067.79 net) and Egari 13
(AED 969.32 / 938.20). That is 48 payments and AED 3,099.97: exactly the sheet's 25 Nov, one for one by terminal and
amount. Each payment took its driver from the sheet's row for the same terminal, day and amount; no driver's total
changed. One payment the bank dates 24 Nov came in the 25 Nov report, and the sheet files it under the 25th.

**How it is used** (`src/sources/ni_reports.js`, `network_cards.js mergeBank`):
- **Amounts:** the bank's, for a fleet-day a usable report covers **and the sheet already has**. Until the team types
  the day in, the bank's rows wait and nothing about the day changes, so the cash texts (which wait for the sheet's
  day, CARD-4) wait exactly as before.
- **Drivers:** only from the sheet's own row for that payment, never guessed:
  1. the same terminal and amount (`sheet_same_payment`), on the report's day or, for a late payment the team typed
     under the bank's own date, on that date;
  2. else an unmatched sheet row on that terminal that day, when every such row is one driver's, paired smallest
     difference first across the terminal-day and only within AED 5 or 5% (`sheet_same_terminal_day`);
  3. else, when several drivers' rows are unmatched there, **that terminal-day stays as the sheet has it**
     (`sheet_held`): writing the bank's payments with nobody would drop each driver's sheet row, and each would be
     texted for a card payment they did make;
  4. else nobody (`none`), with the reason on the row: nobody mapped to the terminal that day, or a payment the sheet
     does not list. Nobody's credit changes. Exception, one payment and two rows: a payment of exactly the amount of a
     row kept that day in the same fleet (on a terminal no report has carried, i.e. a mistyped terminal, or a pending
     row) is held, so it is counted once.
  - A sheet row the bank did not take on day D:
    - **dropped at once** when it exactly repeats a row the bank did take (the same terminal, day, amount and driver):
      a double entry. The sheet has 413 identical rows that only the bank can tell apart;
    - otherwise kept (`sheet_pending`) while D+1, whose report carries D's late payments, is not covered, and dropped
      only after.

    When a day's text is computed, D+1 is never covered yet, so this rule decides what the text sees.
- **Day:** a bank row stays on the sheet's day (the day the cash texts and the allocation use); the bank's own date is
  kept as `bank_day`. Filing it under the bank's date left a driver's text a credit short.
- **Fleet:** the merchant the terminal settles to, as the bank's reports show it; the sheet's Platform cell only for a
  terminal no report has carried. A sheet row on a terminal no report has ever carried is kept (the bank's silence
  about a terminal it never shows proves nothing). A chargeback (a sheet row of zero or less) is always kept: the
  report carries sales only.
- **Provenance:** every `card_payment` row says where it came from (`source`, `bank_ref`, `id_basis`).
- **When a report is used at all:** only when every transaction row was read and they reproduce the report's count
  and grand total to the fil, the merchant number is on `NI_MERCHANTS`, the report covers one day, and every type is
  SALES. Otherwise it is stored with the reason and the sheet's rows stay. An unusable copy never replaces a usable
  report already held.
- **Who it is believed from:**
  - exactly one copy of each header the reader uses (From, To, Subject, Date, Message-ID, Content-Type,
    MIME-Version), every one covered by the filter's signature, and the signed To naming this mailbox
    (`NI_MAIL_USER`). On the real reports the filter's signature covers all seven, and To names the mailbox. Without
    this rule, a genuine seal on mail to another of the filter's customers would pass, and so would an unsigned
    Content-Type added on top, which chooses the MIME boundary;
  - exactly one From header, naming **accounts@arks.ae and no other address**. That is the operator's ruling of
    2026-11-26: "you will only check emails from THAT specific address. not any other address." It is a constant in
    the code (`SENDER`), not a setting, so the settings page cannot widen it. The mailbox search asks the server only
    for that sender's messages (`UID SEARCH … FROM`), so other mail is never fetched. Each fetched message is still
    checked in full, because the server's FROM match reads header text anyone can write;
  - the newest ARC set is the receiving filter's (`d=` under `NI_MAIL_AUTHSERV`), and both its message signature
    (covering From and the whole body, PDF included) and its seal **verify against the key the filter publishes in
    DNS**;
  - in that sealed verdict, every DMARC result is a pass for the From domain and an aligned SPF or DKIM pass is there;
    unsealed `Authentication-Results` headers carrying the filter's id may veto, never vouch.

  Measured on the real reports: arks.ae does not DKIM-sign (Microsoft: "message not signed"), so DMARC passes on SPF.
  The filter `incoming.instance-us-west1-*.prod.antispam.mailspamprotection.com` seals i=2 over Microsoft's i=1
  (selector `arckey`, rsa-sha256, `c=relaxed`), with `spf=pass smtp.mailfrom=arks.ae; dmarc=pass header.from=arks.ae`.
  Both reports verify. One changed PDF byte, a changed From, an extra Content-Type on top, the same email addressed to
  another mailbox, or the seal removed are each rejected. Anything that fails is recorded as `rejected` in
  `ni_mail_message` and never opened. ANY failed lookup of the filter's own key (a "no such record" answer included) is
  an `error`, retried up to three times. Keys under 1024 bits are refused.
- **One message cannot stop the rest:**
  - each attempt is counted before the message is fetched;
  - a message over 5 MB, judged by its size alone (`RFC822.SIZE`), is recorded `too_large` and never fetched;
  - a body over that limit ends the session unread, whatever size the server claimed;
  - a session that fails on one message is replaced by a fresh one for the next, at most twice a tick.
- **The limit of that check:** it proves arks.ae sent the mail, not that the bank did. The 12:05 forward looked manual
  (three hours after the bank's 09:20). If the accounts team ever automates it, anyone who emails accounts@arks.ae a
  made-up PDF passes every check. **The operator's ruling (2026-11-26): "arks.ae is fine"** — the accounts team's
  forward is the trusted path; do not raise it again unless the forward is known to have been automated.
- **Not read again:** a message recorded `rejected`, `unreadable` or `ok` is never fetched again, even after a settings or
  parser fix. To re-read one, delete its `ni_mail_message` row.
- **Each message once:** `ni_mail_message` records every fetched UID with its outcome (`ok`, `no_report`,
  `rejected`, `unreadable`, `error`). Only an `error` is fetched again, up to three attempts, so one bad message
  blocks nothing and two versions of a report cannot take turns.

**Read-only:** the mailbox is opened with EXAMINE and every fetch is a BODY.PEEK. Nothing is marked read, moved or
deleted.

### Traps this added to the list

- **This sandbox cannot reach a mail server.** A direct connection to 993 is refused, and the agent proxy tunnels the
  CONNECT but resets the TLS handshake. Test IMAP from the DigitalOcean collector container instead, through App
  Platform's console:
  - `GET /v2/apps/{app}/components/collector/exec` returns a `wss://` URL with a token;
  - send `{"op":"stdin","data":…}` and read `{"op":"stdout",…}` frames;
  - the websocket must be opened **without an Origin header** (websocket-client sends one by default and gets a bare
    403; doctl's Go dialer sends none);
  - the sandbox's proxy port changes between sessions, so read it from `HTTPS_PROXY`.
- **A bank amount must never arrive ahead of the sheet's day.** The cash texts wait until the sheet has a day
  (CARD-4). A first draft wrote the bank's rows as soon as the report came, naming drivers by each terminal's last known
  driver, and that opened the cash texts on a guess. The bank's rows are now used only on a fleet-day the sheet already
  has.
- **An Authentication-Results header can be written by the sender, and the filter can be bypassed.** The mailbox's own
  server (Exim) names the filter only by its HELO, which a sender chooses, so nothing in the headers
  proves the filter saw a message, except the filter's ARC seal, verified against its DNS key. The filter publishes
  one per instance at `arckey._domainkey.<instance host>`. This sandbox's own DNS returns ENODATA for it; DNS-over-HTTPS
  through the proxy works, which is how the real seals were verified locally.
- **Read an Authentication-Results header by its grammar, not by pattern.** The filter echoes sender-chosen values, such
  as a DKIM selector `s=dmarc=pass.header.from=arks.ae`. A regex for `dmarc=…header.from=` matched that and skipped the real
  `dmarc=fail`. A result is only an entry whose first token is `method=result`, after comments are removed and `;` is
  split outside quotes; every DMARC entry must pass.
- **After an IMAP timeout, the session is finished.** The late reply sits at the front of the buffer, and the next fetch
  takes it as its own. A timeout destroys the socket, the read stops, and `fetchRaw` refuses an answer naming another
  UID, read from that message's own FETCH line (an unsolicited flag update for another message is not it).
- **Fetch the size first, and grow the buffer by doubling.** Appending each chunk to a fresh copy was quadratic: 40 MB
  took 22 s and about 415 MB of memory, on a worker with 512 MB shared by every collector.
- **An IMAP reply is complete at the line that starts with its tag**, and that line can be the first thing in the
  buffer. A reader that only looks for "\r\n" + tag hangs on a short reply. Literals (`{n}\r\n` then n bytes) must be
  skipped whole, or a message body containing the tag ends the read early.

### Traps learned 2026-12-18 — Uber's fee, Bolt's and Yango's commission (FIX-STATUS UNS, TIERNET, EBD-OPEN)

These belong with "Traps that have cost time more than once".

- **Uber's statements begin on 9 February 2026.** Before that date no Uber day has a filed statement; since then Uber files
  a row for every account every day (net 0.00 with gross and fee NULL on a day of no work). So "an Uber day with no
  statement" means every day before 9 Feb 2026 plus the running week's REST tail. Every priced Uber trip since April 2025
  carries Uber's own fee in `raw.uber_payments.service_fee` (negative, always a JSON number — 356,674 of 356,674), so those
  days are valued EXACTLY at fare + fee, never at a rate (UNS).
- **`trip.raw` in a request-path aggregate puts raw in the row width.** A sort under `count(DISTINCT …)` or GROUPING SETS
  then carries 755–807-byte rows and spills (platformFares over 365 days 3.4–4.2 s → 10–16 s, 195 MB to disk), and a
  covering-index scan (`trip_econ_day_idx`) turns into heap reads (vehicle directory 3.3 → 12.2 s). Read it in the
  roll-up, or in a narrow second query; an `OFFSET 0` subquery that computes the scalar keeps raw out of the sort.
- **`raw -> 'a' -> 'b'` builds a jsonb value at every step.** Use `#>` / `#>>`: over 207k rows the fee read fell from
  about +4.5 s to +0.3–0.9 s.
- **"Yango sends no money field since 12 Oct" is true of the weekly summary only.** Its payment ledger (`ledger_entry`,
  platform `yango`) still carries the commission per order: `raw.order_id` = `trip.external_id`, group `platform_fees` =
  `platform_ride_fee` + `platform_ride_vat`. The `platform_mandatory_fee` (−5 on a cash order) is offset by a +5
  `cash_collected` and sits outside the trip price — it is not commission.
- **`bolt_fi_order`'s NUMERIC(12,2) columns are rounded from Bolt's 3–4-decimal raw values.** At 2 decimals `ride_price −
  commission ≠ net_earnings` on 216 of 899 finished orders (Jun–Dec 2026) from rounding alone; on raw values it holds on
  3,880 of 3,899. On a fee-only order `ride_price − commission` gives −4.10 where Bolt paid 11.51: take Bolt's own
  `net_earnings`.
- **A Bolt trip price is ride + booking fee + cancellation fee − tip** (all 64 tipped orders on production). So price less
  Bolt's net is commission + booking fee − tip, not "what Bolt kept"; "Bolt keeps ~25%" is of the RIDE price, and of the
  trip price we hold it is 30–32% — and it moved (≈20% of the ride price Jul–Aug 2025, ≈25% from Oct 2025): measure it
  per month.
- **Every hotel booking now carries `computedPrice`**, plus `platformFees`, `netEarnings` and `netEarningsRate`. The
  comment in `src/sources/hotel.js` that `computedPrice` "across 1,254 bookings it never has" is stale.
- **"No filed statement" must be read on the rows the total itself sums.** The breakdown read the statements per Uber
  account (`driver_statement_day`) and the unfiled days off `driver_day.stmt_net` on the tile's match set, which lands a
  person's whole day on one account — so a filed day whose person-day sat on another account was in both (EBD-OPEN).
- **`test/fixtures/arkiv_classic_frozen.json` holds hashes, not text.** A text search for a changed sentence finds
  nothing in it and proves nothing; run the frozen suite and compare its failing set with the parent commit's.
- **CI never runs `test/lazy_pages`** (it needs a browser; CI's four shards are "no browser, no external Postgres"),
  so the first-screen cap — 20 modules and 1.3 MB from `app.js`'s static graph — can be crossed with CI green. It was:
  `254faa2` sat at 1,300,122 bytes, 122 over, and the UNS wording took it to 1,303,461. Anything added to a first-screen
  module (`app.js`, `ui.js`, `data.js`, `shell.js`, `today.js`, `pagemeta.js`, …) costs every page; a helper only some
  pages call belongs in its own module (LAZY10 moved the driver money tiles to `moneytiles.js`). Run `lazy_pages` locally
  before merging a front-end change.

### Trap learned 2026-12-18 — one OR across an id and computed names reads the whole of trip (FIX-STATUS DRVQ)

- **An OR between an indexed column and computed expressions cannot use any index.** `personKeysForDriver`
  (`api/unauthorized_sql.js`) matched `driver_ext_id = ANY(keys) OR 'name:'||person_key = ANY(keys) OR
  'name:'||<plain fold of driver_name> = ANY(keys)` in one scan. Postgres read the whole `trip_econ_day_idx` each
  time: 764,238 trips (2.3 GB), and 33.6 s for one driver's 6 keys on 2026-12-18. Write each way in as its own
  branch under UNION ALL, and give each computed one an index on the EXACT expression the query spells
  (`trip_name_fold_idx`, `sql/schema_v146.sql`).
- **The API has 8 database connections per process (`src/db.js` `max: 8`).** One slow statement that a common page
  fires several times — the driver page's Overview and Trips tabs ran that lookup three times per request — fills
  the pool after a few page opens, and every page in the product then waits for a connection. "The whole dashboard
  is slow" can be ONE route. Look at the `slow query` lines in the API's run log first
  (`GET /v2/apps/$APP_ID/components/api/logs?type=RUN`; DigitalOcean keeps no logs for superseded deployments), and
  group them by statement head.
- **Deploy outside Dubai business hours.** A deploy restarts the collector, whose boot runs a FULL roll-up over all
  history while the API's warm pass and the day's page traffic share the same 2-vCPU database. At 04:01 UTC on
  2026-12-18 every step finished. At 10:19 UTC the same day, five steps (`rollup_day`, `rollup_month`, `rollup_week`,
  `rollup_person_month`, `driver_online_hour`) hit the 120 s `statement_timeout` and recorded `error`. Prefer
  roughly 22:00–04:00 UTC, which is also clear of the PowerDrive read windows at :17–:40 past 02, 08, 14 and 20.
  **Again on 2026-12-25**, after the deploy of 10:24 UTC and on the bigger database: `driver_online_hour` alone was
  cancelled, and its next narrow pass took 4 s and turned the row green, so only `/api/rollups` read at the right
  minute shows it. Its full pass has the 600 s allowance now (`refreshOnlineHours`), as `driver_day` had.

### The database was too small, and was resized (2026-12-18)

- **`fleet-dashboard-db` is `db-s-4vcpu-8gb`, 140 GiB, one node, since 2026-12-18 11:05 UTC** (it was `db-s-2vcpu-4gb`,
  60 GiB). The operator chose it after DRVQ, saying "Resize the database". On 2 vCPU / 4 GB the `trip` table alone (2.3 GB) did not stay in
  memory, so any few heavy statements at once saturated it. `SELECT min(at) FROM driver_status_event`, an index read,
  averaged 6.3 s, and the boot roll-up's steps hit the 120 s timeout at 10:19 UTC.
- **A 4 vCPU plan needs 140–280 GiB of disk.** `PUT /v2/databases/$ID/resize` with the old 60 GiB returns 422 and
  names the range. The disk grows to 140 GiB and **cannot be shrunk**, so the cluster cannot go back to the 2 vCPU
  plan, and a restore needs a size that takes 140 GiB (docs/BACKUP-RESTORE.md).
- **The resize took 12 minutes (10:53–11:05 UTC) and the dashboard stayed up.** Every 30-second `/api/health` check
  returned 200. The collector kept collecting: every source ran at 11:01–11:04. The roll-up pass at 10:45–10:53 was all
  `ok`. One API statement timed out during it (`/api/economics/drivers`, 10:51).
- **Before → after** (same requests, cache-busted, quiet database each time; 10:36 → 11:05 UTC):

  | Request | Before | After |
  |---|---|---|
  | `/api/driver/unauthorized`, 30 days | 14.5 s | 2.8–4.9 s |
  | `/api/driver/unauthorized`, last month | 33.4 s | 3.6–4.0 s |
  | `/api/kpis`, 30 days | 18.4 s | 4.2–4.8 s |
  | `/api/revenue` | 5.0 s | 1.4–2.4 s |
  | `/api/vehicles/directory` | 17.4 s | 3.0–6.3 s |
  | `/api/drivers/directory` | 8.2 s | 1.6 s |
  | `/api/trend/monthly` | 6.6 s | 1.3–1.8 s |

### Traps learned 2026-12-25 — Stage 1 (FIX-STATUS STAGE1)

- **TWO ANSWERS ON ONE PAGE CAN BE MINUTES APART.** Each route caches on its own, so a tile and the statement under it
  can count different trips. Do not "fix" one of them: ask the set again with one stamp (`overview.js` `apart()`).
- **A REVERT PROOF THAT PRINTS "NO PROOF" MAY NOT HAVE RUN.** Copies of the tree lacked the root `*.mjs` files, so the
  suite died on import. Check that the suite ran before reading its verdict.
- **A CHECK CAN FAIL ON A CORRECT PAGE.** Three did in one day (AUDIT "Stage 1 sweep"). Read the page before the code.
- **CABMAN: 0 of 123 cars sending since about 11 December 2026.** Unauthorized-trip counts after that date are low
  because fewer can be seen, not because fewer happen.

### Traps learned 2026-12-25 — findings and hidden text (FIX-STATUS STAGE1)

These belong with "Traps that have cost time more than once".

- **`put()` in `src/insights.js` replaces on (code, entity_type, entity_id).** The fleet is not in the key. A rule that
  writes once per fleet must put the fleet in `entity_id`, or the second fleet's finding overwrites the first's without
  a word. Three rules had it: the acceptance target, the cancellation target, and the cancellation rate.
- **`focus.js` folds any line of prose over 15 words.** A chart key, or "Showing 30 of 91", can be in the source and
  never on the screen. A test that reads the module's HTML passes; look at the page.
- **`telemetry_snapshot` is not only trackers.** Uber's driver app writes there too (source `uber`), while a driver is
  signed in. A car whose newest row is Uber's may have no tracker at all.
- **"Today up to now" stops at the last booking run, not at the clock.** Bookings arrive on the half-hourly run. At 12:13
  today held nothing after 12:01 while `/api/compare?cut=auto` counted yesterday to 12:15 (it rounds the clock up to the
  quarter hour): 11 extra bookings and AED 413.75 for yesterday, so the change read −18.8% where it was −13.3%. #compare
  asks again with `cut` = the minute of the last run. Any new caller must do the same.
- **A share of a whole number is not whole.** Judge it on the figure the page prints, or it says "under by 0".

### Traps learned 2026-12-25 — people pages (side stage)

These belong with "Traps that have cost time more than once".

- **Two ways of counting people give two headcounts.** `person_key` (the register in `api/identity_map.js`) counts a
  record HR linked, or one merged on the person list, as a second person. The person list (`driver` +
  `driver_platform_id`, what the Drivers page shows) does not. Production, 25 December 2026: 341 records on
  `/api/roster` were 305 people; the last 30 days had 126 drivers by `/api/kpis` and 121 by the Drivers page; of
  November's eight "new drivers" three were one man and three more had 900 to 4,500 bookings behind them. Headcount and
  Joiners now fold by the person list (`api/roster_people.js`, `byPerson` in `api/retention_routes.js`).
  **`/api/kpis` still counts by `person_key`**, so its driver count is higher than the Drivers page's.
- **HR's own label is as old as its export.** "Compliant" in HR's file means on the day it was exported. On 25 December
  2026 the newest export was 93 days old: 71 of its 86 expired documents had expired after it. Compare the label with a
  document date only as of the export day (4 real contradictions, not 15).
- **`hbars()` and `donut()` empty the element they are given.** Anything put there before them is gone without a word.
  Give each chart its own element.
- **A driver's daily cash text and "Cash held by Drivers" are two figures.** The text asks for ONE day's cash, less that
  day's card payments; the money pages show everything still held. Link from the first to the second, never print one
  under the other's name.

## Hotel bookings: the hotel itself is no longer in the feed (measured 2026-12-25)

- **No hotel booking since July 2026 says which hotel it was for.** The booking's `hotel` field is gone and `partner_id`
  is empty on every one. `hotelOperator` is still sent: it is the person who took the booking, not the hotel. So a hotel's
  payment is recorded against bookings, not against a hotel (`sql/schema_v147.sql`), and the Property column of the
  Hotels pages says why it is empty.

## Tesla: a business key that sees the fleet — measured 2026-12-25, collected since

**This replaces the September finding that "a partner token sees no cars".** That was the old application. The operator
holds a newer application's key, whose partner token answers `account_type: business`. The key is held outside the
repository. `src/sources/tesla.js` collects the free reads, `api/tesla_fleet_routes.js` serves them (Tesla health and
the car page's Garage tab), and `api/tesla_range.js` predicts the range.

- **It sees 79 cars; 78 match our 79 Tesla VINs** (60 Ecosine, 18 Egari). One of ours is not on the account, one on the
  account matches no VIN of ours, and four are marked in service.
- **The token** lasts 8 hours and comes from `client_credentials`; there is no refresh token. Scopes: `openid
  vehicle_device_data vehicle_location`. ~~Exactly those: Tesla refuses the whole request for one more.~~ **Measured
  2026-12-29: it does not.** The same key is also given the rights to send commands ("Tesla: commands" below).
- **What the free reads give:** battery level and Tesla's own range, tyre pressures and warnings, charging state and
  energy added, what stands open, software, car alerts, warranty, service visits with cost, and Supercharger sessions in
  AED. They say whether somebody is in the driver's seat. **They do not say whether a passenger is aboard**, so they
  cannot settle an unauthorized trip. **They carry no odometer and no position**: those are paid live reads.
- **Cost for 79 cars a month:** the free endpoints, nothing; an odometer reading a day, $4.74; streaming with location
  every 30 seconds, $47.40 and a small server; polling for location, $682.56, so never that way.
- **The allowance is shared with the charging company, which uses the same application.** Going over it suspends access
  and deletes the streaming set-up. ~~The UAE is not on Tesla's list of countries for payment.~~ It is on it (read
  2026-12-29). So the collector has one
  network function with a list of the free addresses, and counts its requests a day in `tesla_call_day`.
- ~~**Not known:** whether production can fetch a token.~~ **Measured 2026-12-25: it cannot, and it does not need to.**
  From production, both sign-in addresses still answer 403 from Tesla's edge, and the data address answers normally. A
  GitHub runner reached the sign-in 8 times of 8. So a GitHub job asks, and production uses the answer (below).
- **Match a Tesla to a plate only through `PLATE_BY_VIN`** (`api/tesla_range.js`). Yango's VIN column is wrong often (58
  VINs over 104 cars, above), and read row by row it put one car's battery and tyre warning on another car's plate. A
  plate has the VIN the register gives it: the vehicle table, then Uber, then Yango. Found on made-up rows on
  2026-12-25; how many cars it would have moved on production was not measured.
- **`charge_energy_added` can be missing from a reading.** A charge is then only proved by the next reading that has it,
  so a stretch for the range ends at the last reading that carried the old figure.

### What 79 cars answered on 2026-12-25

- **79 of 79 answered the cached read** (`vehicle_data_cached`), asleep and offline cars included. It never wakes a car:
  it is what the car last told Tesla, stamped with the CAR's own time in milliseconds on each block.
- **That time is old more often than it looks: 3.1 hours at the middle car, over a day for 27, over a week for 21.** So
  52 were fresh. Every reading is stored under the car's own time and every page shows its age.
- **Tyres: 62 of 79 carried a soft warning and 13 a hard one.** Among the 52 fresh cars it was 41 soft. The usual cold
  pressure is about 2.9 bar. A soft warning is therefore counted, never listed as something to do.
- **A warning addressed to `service-fix` is not a request for service.** Of 75 such warnings in one week, 48 told the
  driver what to do: "Unable to charge / Disconnect and retry" 36 times, "Charge port door must be closed to drive" 11
  times. And one belt fault warns once for each seat, so 25 real ones sat on 17 cars. The rule is `alertAsksService()`
  (`api/tesla_fleet_routes.js`): the sentence decides, and the address counts only when no driver's remedy is named.
- **`in_service` comes with the list of cars, so it is of now even when the car's own reading is 338 days old.** Four cars
  carried it on 2026-12-25, all four without a booking for days or months.
- **The level on the screen is not always the level the car can use:** `usable_battery_level` was 1 or 2 points lower on
  6 cars, and Tesla's range follows the usable one. Range is learned and predicted on that one.
- **Warranties show as EXPIRED years before their date**, because the 80,000 km was reached first. `expirationDate` is
  still 2027 or 2028 and `warrantyExpiredOn` says when it really ended. Read the list a warranty is in, not its date.
- **Service visits are finished ones only**, and Tesla's own: an outside garage never appears. Work and cost come from a
  second read of each visit, and only once its final invoice exists.
- **Supercharger sessions: 5,368, at most 50 a page** whatever is asked for (`limit=1000` gave 50); the total is in the
  `x-total-count` header. 32 of the newest 50 stated no cost. That is unknown, not free, and is stored as null.

### How it runs, and what a deploy needs

- **The key is saved in FleetMirror**, Settings → Tesla (the operator, 2026-12-25: "do it in fleetmirror"), and nowhere
  on GitHub. A new secret from Tesla is pasted there and nothing else changes.
- **Token:** `.github/workflows/tesla-token.yml` runs `node bin/tesla-token.mjs keep` at 23 past every fourth hour and by
  hand. GitHub signs a statement of which repository, branch, workflow file and event the run is (OIDC, `id-token:
  write`); `api/tesla_keeper_routes.js` checks it against GitHub's published keys and gives that one job the key, once
  per statement, and takes the token back the same way. `source_state` tesla/keeper says when each last happened, and
  with which run. No key saved: the job ends green with a notice. The repository and its logs are public, so it prints no
  value. GitHub runs a schedule only from the default branch, often late, and stops it after 60 days without a commit.
  **Rename the workflow file, move the repository to another owner or change the production branch, and `KEEPER` in that
  module must change too**, or every run is refused. It goes on working when sign-in is made compulsory (`enforced`):
  the two addresses do not use an account.
- **A GitHub statement lives 6 hours;** we take one only in its first 15 minutes, so a run asks for a new one each time.
- **TESLA_REGION is one of three words** (`eu`, `na`, `cn`). It becomes part of the address the token is sent to, and
  until 2026-12-25 any text in it was used: `x@somebody.example/#` sent the token to somebody.example. Found by the
  review of the keeper, proved with made-up keys. **Any setting that becomes part of an address needs a list like that.**
- **Collector, Dubai time:** readings at :13 and :43; alerts at :29 past 01, 04, 07 … 22; service visits, warranties,
  Superchargers and the learned range at 03:19. All of it once, 14 minutes after a first start. The half-hourly pass logs
  mode `realtime`, so it does not empty the API's cache twice an hour. By hand: `node src/index.js tesla [read|alerts|night]`.
- **Requests a day for 79 cars:** about 3,840 cached reads and lists, 632 alert reads, and 160 or so at night. All free.
- **401, 402 and 429 end a pass at once**; any other failure costs one car. `source_state` (`tesla`, `status`) holds how
  the connection stands and the last good read; `range` the learned rates; `sessions` how far the first walk has got.

### The range prediction, and what it can and cannot learn from

- Tesla's `battery_range` is a rating: 2.28 to 5.32 km for each 1% over the 79 cars, whatever the driving. Ours is what
  the car really drove for each 1% it really used, over stretches with no charge inside, in the last 60 days.
- **Kilometres come from the tracker's odometer** (`telemetry_snapshot.odometer`), the same tracker at both ends. Lines
  between fixes miss the corners, journeys are filed twice, bookings miss empty driving. CABMAN has carried one on every
  fix but has been silent since about 11 December 2026; FMS on live fixes since 2026-11-24. **So most Teslas cannot be
  learned today.** On 2026-12-25, of 77 Teslas on the live map, 14 had an FMS fix from the last day, 12 an older FMS
  one, 18 only CABMAN's old one, and 33 no tracker that counts kilometres. Those keep Tesla's figure and say why. One
  paid odometer reading a car a day ($4.74 a month) would give every car its own kilometres.
- **PowerDrive's end-of-charge level has never been filled (0 of 1,234)**, so a stretch from one PowerDrive charge to the
  next cannot be measured yet. Its plug-in level is used as the end of a stretch that starts at a Tesla reading. So
  learning starts with the first Tesla readings, and a car needs about a week of driving before it has 5 stretches.
- Until then the figure shown is Tesla's and is called Tesla's. `range_check` on `/api/tesla/fleet` is the middle error
  when each stretch is predicted from the car's others. It is null until 10 can be tested. **Nothing may call the
  prediction accurate before that number exists.**

## Tesla: commands — measured 2026-12-29 with free, read-only calls

**No command, wake-up or paid read has been sent to a car yet.** What a command really does to one of our cars is
therefore not proven: Tesla's documentation is the source for everything marked (doc).

- **Our key may send commands.** A `client_credentials` request that also asks for `vehicle_cmds` and
  `vehicle_charging_cmds` answers 200, and the token's own list (`scp`, in its middle part) holds both. **A right the key
  does not have, or a word Tesla does not know, is left out of the token without an error**, so read `scp`; never trust
  the 200.
- **Which cars take one:** `POST /api/1/vehicles/fleet_status` with `{"vins": [...]}` is free and answers for all 79 at
  once. 72 hold our key and need no signing. 5 answer `vehicle_command_protocol_required`: they take only commands signed
  with the application's private key, which the charging company holds. 2 need no signing and do not have our key: a
  person with the car opens `https://tesla.com/_ak/<the application's domain>` on the phone that has the car.
- **Prices** (doc): a command $0.001, a live read $0.002, a wake-up $0.02, with $10 a month free for each Tesla account.
  **Every answer below 500 is billed, 408 (asleep) included**, except 301, 302, 401, 403, 404 and 429. The allowance is
  one for the whole application, so the charging company's use counts in it. When the account's limit is reached (0 after
  the $10, unless somebody raises it) Tesla stops the application and removes the streaming set-up of every car.
- **Rate** (doc), per car and minute: 60 live reads, 3 wake-ups, 30 commands.
- **What an answer means** (doc): 408, the car is asleep or has no signal and nothing happened. 403 with "Vehicle Command
  Protocol required", signed commands only. 200 with `result: false` and a `reason`, the car refused. No answer at all:
  nobody knows. `actuate_trunk` opens AND shuts a powered boot with the same command, so it is sent only to a shut one.
- **Free and never waking a car:** the list of cars, one car's state, `vehicle_data_cached`, `fleet_status`.
- **Where a car is** comes only with the live read (`location_data`), and the car shows its driver a sharing sign (doc).

## Records and set-up pages — what was measured on production, 2026-12-25 (side stage, lane SD)

### Provider facts

- **FMS serves about 90 days of safety alerts, and refuses an older date with
  "Authentication failed".** The full-history run of 20 December asked 131 alert
  ranges per fleet with one login: the 41 before 22 September were refused with
  that sentence, the 90 from 22 September on were answered. The login is fine;
  do not change it. `source_health.js refusedAsTooOld()` tells the two apart by
  the evidence (later ranges of the same kind came back), not by the sentence.
- **CABMAN stopped sending positions on 11 December 2026, 09:55 Dubai**, while
  its collector kept running and finishing; the daily check cannot connect to
  either fleet's endpoint (timeout).
- **Bolt's `getCompanyEarnings` answers 404 for both fleets**, and its
  `getDrivers` / `getFleetOrders` answer "not entitled" for Ecosine INSIDE a
  200. An answer whose only keys are error words is a refusal
  (`src/provider_fields.js isErrorOnly`).
- **Yango's 23 empty trip days were asked for and answered with nothing.** The
  weekly full-history run re-reads them without an error. The same for FMS on
  28 December 2024 and 4 January 2025.
- **Yango's statements carry an amount up to 11 October 2026.** Weekly rows after
  that arrive with no amount in them, and a row with no money is not a day of
  earnings.

### Traps

- **"Is either record in the merge register" is not "do the totals count them
  as one".** A record can be in the register as part of ANOTHER pair. By the key
  both records carry (`personOf`), 463 of 543 merged pairs are one driver in the
  totals; the register test said 499, and was wrong in both directions (51 and
  15 pairs). `api/merge_words.js countsAsOne()` is the one test.
- **The spine folds and never detaches, so "Different drivers" on a pair already
  folded separates nothing by itself.** The answer says so now and names who has
  to act; a split is a recorded change like `sql/schema_v101.sql`.
- **A run that finishes is not data that arrives.** Judge a source by its newest
  row as well as by its runs, and count a daily feed's missing days up to
  yesterday, not up to its last row: CABMAN read "113 of 113" for a fortnight.
- **A source that writes its whole sheet again on every run has "written"
  just now, always.** The card sheet does (9,046 rows a run). Its age is its
  newest PAYMENT day (`/api/coverage` `cards.to_day`), never
  `last_wrote_at` of `network_cards`.
- **Tesla's access token is always about to expire.** It lasts eight hours and a
  GitHub job saves a new one every four, so it is not a person's work until it
  has lapsed (`src/settings.js RENEWS_ITSELF`). `BOLT_REFRESH_TOKEN` lapsed long
  ago and is not needed: each fleet has its own (`MAY_BE_EMPTY`).
- **A page test that reloads to see a failed read sees the saved answer
  instead.** `swr.js` keeps the last answers; clear `localStorage` and
  `sessionStorage` before the reload (`test/records_edges.test.mjs`).
- **`focus.js` folds any `p`, `li` or `.sub` over fifteen words.** Text a person
  must read to answer a question goes in short sentences, table cells, or a
  container on its keep list (`.sp-pair`, `.sp-said`, `.err`, `[role="alert"]`).
- **`bandTiles` prints `na` even when a value is given.** Pass `na` only when the
  value is null.
- **Tests that read `app.js` as text fail when a page moves to its own file.**
  Four did on 2026-12-25 without a word on screen having changed; test what the
  page draws.

### Traps learned 2026-12-25 — the review of the cost book (Stage 3)

- **An absent cost has to be on the "missing" list too.** Driver pay with nothing
  ever recorded had a true reason on the Income Statement and no item on What is
  missing, so that page said "Gross Profit has everything it needs" and the month
  could be closed. The practice server's made-up answer did list it, so every
  picture looked right. Compare the made-up answer with the real route's before
  believing a screen (`test/cost_pages_real.test.mjs` does it).
- **A month's figure is judged month by month, never over the window.** Pay entered
  for November made October and November "complete"; half of November carried the
  whole month's pay (`payEntries` in `api/cost_statement.js`).
- **"At most" is only true when every day is in.** Charging is an upper limit because
  a driver may have paid a session himself. With a day not read it is no limit at all.
- **A closed month moves through the back door.** Voiding a garage invoice drops its
  lines to the day the car went in; undoing a policy or dating a rule back changes
  what an older month needs. Ask the month lock about the date the money lands ON
  after the change, not only the date of the row being changed.
- **A unique index on "undone once" must leave out an undoing that was turned down,**
  or the first refusal keeps a wrong total for ever.
- **A script that puts a line back must not be stopped half way.** A reversion proof
  killed by the two-minute limit left the reversion in the source file. Look at
  `git diff` after every such run.
## Traps found by the review of Stage 2 (2026-12-25)

These belong with "Traps that have cost time more than once".

- **`person_key` alone is not one person.** It is the merge register's stored key; the person spine
  (`driver_platform_id`) joins accounts the register never will. Fold in this order: the spine, `person_key`, the
  account. In SQL use `PERSON_SPINE` (`api/person_names.js`), in JavaScript `personKeyer` (`api/net_split.js`). Week on
  week folded on `person_key` and counted 108 drivers for 14 to 20 December 2026 where Drivers counted 106; the hours
  between drivers called one man's two accounts a change of driver. Counts of drivers per car (`api/custody_sql.js`
  `personKey`, `/api/vehicles/directory` `drivers`) still fold on `person_key`.
- **`platform_commission` already holds the VAT on it**, on every answer that has both. `vat_on_commission` says how much
  of it is VAT and is never added to it. Cars did, and its commission came out above the whole fleet's.
- **A sum over the measured platforms is not a total.** When no Bolt order (or no Yango fee) has arrived for the dates,
  the fleet has no Net Revenue, and neither has any total, rate or ranking made from it: null with
  `fleet.absent_reason`. The test for it is one Bolt trip on a day with no `bolt_fi_order`.
- **A correlated subquery over a CTE is run once a row.** `/api/economics/drivers` took 24.9 s on a year of made-up trips
  (324,870 trips, 1,429 accounts) because its platform list was one; grouped once and joined it takes 4.7 s.

### Traps found while building the phone (2026-12-25)

- **A page can fit the screen and still be crushed.** Two parts of the phone shared the class `.m-day`; Today's tiles stood
  30 px wide, one letter a line, while the checks of width, text size and tap size all passed. A picture showed it.
  `test/phone_menu.test.mjs` now measures how wide a figure is, not only how wide the page is.
- **A first visit to the phone reloads itself once**, when its service worker takes control (`m/app.js`). A browser test that
  reads the page during it fails with "Execution context was destroyed": open the context with `serviceWorkers: 'block'`.
- **A second tap is a second record unless the server knows it is the same one.** A form sends through `sendOnce()`
  (`api/public/data.js`), which gives each press one id; `api/once_only.js` answers a repeat with the first answer.

### Traps found while joining stages 2 to 4 (2026-12-25)

- **A suite that CI allows to fail hides real defects.** `access_pages` had 6 to 8 failures for days, put down to the
  missing Postgres. With one running they were real: headings over folded text. Run an allowed suite by hand before trusting
  the allowance: `/usr/lib/postgresql/16/bin/pg_ctl` and port 55432 are all it needs.
- **The fold rule (`focus.js`) takes any sentence over fifteen words.** It has now emptied a Tesla panel, a role card and a
  level list. A text that is the CONTENT of its box needs `data-fx="keep"` or one of the kept places (`dd`, `.acx-list`,
  `.acx-link`, `.acx-msg`, `.acx-flash`); a text that explains a figure does not.
- **"ON CONFLICT DO UPDATE command cannot affect row a second time" is a grouping fault, never a data fault.** Every step of
  a roll-up keyed on (account, day) has to group by exactly that; grouping by the name as well makes two rows of one
  account the day a provider changes its spelling.
- **A pre-load that names a bare path warms nothing.** The response cache keys on the whole address: the page asked with its
  dates and the pre-load without, so each deploy's first reader waited in full.
- **A month lock covers corrections too.** A second entry dated in a closed month changes it as much as a first one.
- **`:where(…)` is the same scope at no weight.** The skin's scope checks accept both spellings; without the zero-weight one
  a phone rule beats the page's own.

### Traps found on a database at production's size (2026-12-25)

Every address was timed on a made-up database as large as production's (460,000 bookings, 312,000 FMS journeys, 1.15
million alerts, 243,000 occupancy segments, 1.7 million fixes), the live code beside the new. Held by
`test/reads_at_size.test.mjs`.

- **A CTE named once is folded into its reader; named twice it is built whole.** `COMMISSION_CTES` filtered every
  booking of the window for the 5% that are Bolt's or Yango's, because `jb` had two readers: 1.5 s of a year, four
  times a page. Its own read of the two platforms takes 0.2 s. Taking the second reader away then folded `jb` into
  `own` and made the tier pass 4 times slower, so it is MATERIALIZED. After changing a shared CTE, time every
  statement that uses it.
- **`x = a OR y = b` in a LATERAL reads the whole table once per row.** Who holds cash asked `driver_statement_day`
  for a name or an account, 577 people, 577 full reads, 8.6 s. Two joins and a UNION ALL, the second leaving out what
  the first met, give the same rows from one read.
- **Count first, then join, then match the text.** The alert lists carried 1.15 million events through a join, a sort
  and eight patterns; there are five kinds of event. Grouped by car, day and kind first, the year went from 7.3 to
  1.5 s, and the KPIs' one regular expression from 2.2 to 0.3 s.
- **To ask which days have a row, look for one row a day.** Grouping the window to list its dates took 1.1 s.
- **`trip_norm` cannot show `person_key`; `JOIN_TRIP` can.** The computed fold is a CASE of 506 branches and two
  regular expressions, 17 µs a row: 1.4 s for twelve weeks of bookings.
- **An answer that depends on row order needs an order.** `toFils` gives a column's spare fils to the first of equal
  remainders, and a float sum depends on the order it is added in. Two reads of the same year printed Net Revenue
  3 fils apart. Sort before sharing, and add decimals, not floats, before rounding.
- **Do not round before adding.** The split rounded each day's kilometres to 100 m, so 20 of 140 cars were 1 km out
  over 30 days and a platform's total up to 16 km.
- **A day alone can differ from the same day inside a month by some fils, or read "not measured".** A Bolt trip whose
  order has not come is valued at the share Bolt kept over the dates asked for, and one day may hold no order. The
  Income Statement, Where the money is and the split always agree with each other for the same dates.
- **PGlite answers a whole request before the next one is read.** A test of what two requests share needs a turn of
  the event loop before each statement.

### Traps learned 2026-12-25 — the garage, accidents and the old records (Stage 8)

- **The team's log writes the day first and its spreadsheet reads the month first.** From row 288 on, 37 date cells of
  the exported .xlsx are stored month-first (11/08/2026 is held as 8 November) and 211 are right; nothing in a cell says
  which. A CSV keeps the date as it is written, so the reader refuses a sheet that holds both kinds and asks for the CSV
  (`readLog` in `src/garage_history.js`).
- **Two neighbouring rows that look the same are not always one job.** Of four such pairs in the real log, three are one
  job (rows 53, 109, 126) and one is two (289 and 290). The page shows them and a person ticks.
- **The log has 12 rows with no car, not 11, and one month's total (row 255):** 373 − 13 − 3 = 357 jobs, the plan's count.
- **"It still counts" and "it is an open visit" are two questions.** Five queries asked `voided_at IS NULL` and meant "our
  own record of today": work done twice, the garage's usual stay, a car's state by day, Tesla's unanswered warnings and
  the suggestions. Each now leaves out `import_id IS NOT NULL`; the cost queries keep it, because an old invoice is a cost.
- **A list joined to the car list loses the cars that left it.** Garage › Costs was `JOIN`ed and the Income Statement
  `LEFT JOIN`ed, so an invoice of a car no longer listed was in one total and not in the other.

- **A time read into JavaScript and sent back does not equal its own row on the real database.** Postgres keeps
  microseconds and a JS `Date` keeps milliseconds, so `added_at <> $1` was true of every line of a load: each read as
  added to by hand, and no load of the old records could be undone. PGlite's clock stops at the millisecond, so the
  suite was green. Compare inside SQL, and prove such a query on PostgreSQL (`test/garage_pg.test.mjs`).
- **A driver's or a car's km counts for the alert rate only in a car the feed watched.** The fleet's rate left the 36
  unwatched cars out and the drivers' rates did not, so a driver of two cars looked safer than he was. One list decides:
  `WATCHED_PLATES_SQL` in `api/alert_coverage_sql.js`.

### Where the cars are, and the driving alerts — measured on production 2026-12-25 (Stage 7, GET only)

- **`/api/live` is a list of what each feed said last, not a list of positions.** 136 rows: FMS 75, Uber 40, CABMAN 21.
  Uber's rows never carry a position (0 of 40): the feed gives a driver's status. The page called them "no satellite
  lock"; one tracker had none, and it wrote 0,0. The answer took the NEWEST row of each car, so an Uber status written
  a minute after a tracker's report also hid that car's place. Each row now carries `position`, `tracker` and
  `platform_status`, each with its own age, and `api/public/live_model.js` alone counts them.
- **A feed that is down looks like many silent cars.** All 21 CABMAN cars were silent, and nobody had read the feed for
  20,789 minutes (14 days). `checked_min` (when WE last read it) tells our side from theirs: over an hour, look at the
  connection and not at the cars.
- **A tracker sends speeds no car reaches** (about 300 km/h, for one report). Above 200 km/h is left out of the top speed
  and counted beside it (`max_plausible_kmh`). Distance is the straight lines between reports, so it is "at least", and
  a gap of over 20 minutes is said and is nobody's trip.
- **Uber's status is indexed by plate now** (`telemetry_uber_status_idx`, schema v170): the newest per car read every row
  of the feed before.
- **The alert feed watches only some cars, and a fleet rate over every car is too low.** In 30 days, 138,922 driving
  alerts came from 74 cars that drove 227,053 booked km on the covered days; 36 more drove 63,080 km that the feed
  never saw. Over all of them the rate read 47.9 per 100 km, over the watched ones 61.2. The rates of a driver and of a
  car use booked km too (6,335 = 6,335 for one driver and the only car he drove), so all three now share one base.
- **Sharp turns are 70% of the driving alerts** (97,941 of 138,922; harsh braking 38,545, harsh acceleration 1,769, over
  speed 667). One kind that large says the box's limit is low before it says the drivers are bad: ask FMS for it.
  "Main power lost" (4,856) is the box losing power and is no driving alert.
- **Traps.** `api/server.js /api/alerts/by-driver` answers people with no km (`per_100km` null) beside rated ones: a rate
  under 200 km is a dash with its reason, never a worst driver. A chart whose bars are weeks must say
  `bucketNoun: 'weeks'`, or its caption calls them days.

### Traps learned 2026-12-27 — the first morning of stages 2 to 10 on real data

- **Network International prints its fee and its VAT as what they take off: with a minus.** `ni_card_txn.msf` and `vat`
  are below nought for a sale. A cost is `-(msf + vat)`. A made-up report in a test must carry the sign the bank prints.
- **`fleet.name` is not a name while `name_basis` is `disagree`:** it is every platform's name joined with " / ". Print it
  only for `brand` or `chosen` (`api/access/service.js`, `api/cost_statement.js`).
- **Two answers on one page can be minutes apart.** An answer is kept until the collector next writes, and Uber's live
  fares do not count as a write. With today in the dates, two correct figures of the same name differ.
- **A parameter typed after `href()` is lost** as soon as a period is chosen: the address then has two question marks. Pass
  it as `href(view, param, sub, { key })`; `test/interlinking.test.mjs` holds it.
- **The API's memory is set in the image:** `--max-semi-space-size=4` and `MALLOC_ARENA_MAX=2`. Without them a year of every
  page came within 3% of the 512 MB the service has.
- **FMS stopped answering on 26 December 2026 at 19:37 in Dubai** (its server gives no reply; the credential is good), nine
  hours before the deploy. CABMAN has sent nothing since about 11 December. Until one is back no car has a live position, and
  no unauthorized trip can be seen.
- **A test must look for an error's words, not its digits.** `!/404/` over a whole page failed one run in forty, when a
  made-up car had 404 journeys. And a query's shape is read by the sample server too: `fleetNames()` answers `id`, `name`
  and `name_basis` as plain columns, because `mock_company.mjs` answers it with `id` and `name`.
- **The `*_pg`, `access_pages` and `signin_page` suites need a Postgres at 127.0.0.1:55432** (`ACCESS_PAGES_PG`). Without
  it the first kind pass with nothing checked; `rls_pg` also wants a throwaway cluster (`RLS_PG`). Read the count, not the
  tick.

### Who had a card machine, and what the paper taught — 2026-12-28

- **A card payment that names nobody can be placed by its machine.** The Google Sheet stays the first word: a payment with
  an Emirates ID is that person's, always. For one without, `card_machine_hold` says "this machine was with this driver from
  day to day" (typed on Cash hand-in or Same person), and `src/card_holder.js` is the one place that reads it: `HOLDER` for
  the machine alone, `ON_PERSON` for either. Every reader joins through it (the cash a driver holds, the card notes, the
  driver's card list, the car's statement), so nothing is copied and taking a line back puts its payments back at once.
  Two people cannot have one machine on one day; the save refuses the overlap.
- **`@page { size: A6 }` does nothing in Chromium.** A6 is no page size that CSS names (A5, A4, A3, B5, B4, letter, legal and
  ledger are), and the browser prints a full letter page without a word. Write `105mm 148mm`.
- **A PDF made in a test takes the media the test left on.** `page.emulateMedia({ media: 'screen' })` before `page.pdf()`
  prints the screen; put it back with `media: null`.
- **`api/public/receipts.js` is the platforms' statements, `cash_receipt.js` the paper of a hand-in.** The second was
  written over the first once, on 2026-12-28; `test/endpoint_coverage.test.mjs` is what noticed.
- **A count of a driver's cash stands at the end of its day** (`api/cash_held.js`): a hand-in of the same day is before it
  and lowers nothing. On a first day, when every driver is counted, Cash of one day says so beside each name.
- **The practice server's `/api/history` stamps the time of the answer.** A page that reads it beside real routes never comes
  to rest, because each fresh answer differs from the kept one: send it to the real route too.

### What the money review taught — 2026-12-28

- **How an advance was given decides whose cash it is.** `driver_ledger.settles_via` on a `cash_advance`: cash adds to the
  cash the driver holds, `cash_in_hand` comes off it, a bank transfer does neither. Read `ADVANCE_AS`, never the type alone.
- **A limit tested on one entry is no limit.** Test the sum of the day, inside the lock, and leave out what a second person saw.
- **A line that waits has effects elsewhere.** A supplier payment, parts on a shelf and a bank match hang on a cost entry.
  Whoever turns one down undoes them in the same transaction (`dropWithIt`).

### What signing in as each role taught — 2026-12-28

- **Hiding a total does not hide it when its parts are answered beside it.** A driver's cash collected was withheld from the
  Analyst, and "platform payouts" (cash collected plus bank transfer) was not, with the bank transfer on the next line. When
  a rule is written for a class, ask what else in the same answer adds up to it (`components[category=payouts]`).
- **A figure withheld arrives as nothing, and nothing reads as nought.** Every page that adds up, sorts or counts must ask
  first whether its rows may be read: `hides(...)`, `NOT_SHOWN`, `trueWhy`, `trueTile`, `hiddenColumns` (api/public/access.js).
  A driver was called "no longer driving" and a month "0 trips" for a role that sees no trips.
- **A refusal is not a failure.** "could not be read: Not shown to your role" says that something broke. `trueWhy` drops the
  first half when the second is a refusal, and `note()` does not draw it in the alarm colour.
- **The phone calls a page with `null` where the computer passes nothing.** `render(root, { saved } = {})` throws on `null`;
  Papers due broke on every phone. A page's last argument is read as `opts?.saved`.
- **`Clear-Site-Data` at sign-out also forgets light or dark, and phone or computer.** `signOut()` keeps those five choices
  (`LOOKS`) and puts them back; nothing that was read is among them.
- **`test/run-all.mjs` uses whatever answers on port 8099.** A practice server of another copy left there makes a hundred
  browser suites test the wrong code. Look at the port first.

### What renaming every figure taught — 2026-12-28

- **A word changed by a script is also a link code and a lookup key.** "vehicle" to "car" broke `entity('vehicle', …)` on one
  page and a table looked up by its own heading on another. Count the code tokens per file before and after, not only the words.
- **`makeWhereStatement(...).top` is not the Income Statement.** It calls the figure `earned` and still holds the investor
  drivers' part. Who wants Net Revenue asks `makeIncomeStatement`. The Today workbook asked the first and caught the
  difference as "could not be read" on every day: a `catch(() => null)` beside a reason is a reason nobody checked. Log it.
- **A label can be built from two parts**, `${T.NET_REVENUE} per trip`, and a test that reads whole strings does not see it.
  `test/terms.test.mjs` puts the names in before it reads.
- **Two answers asked one after the other are not from the same minute.** Six answers hold the time to the minute (Airport's
  "now", "as of" on two pages, the stamp on three workbooks). `rls_routes` compared a pair of them across a turning minute
  and called row-level security at fault, on a commit of notes only. A test that compares two answers asks the first again
  before it judges.
- **A test's last line can be lost in a pipe, and the last line is its result.** A test prints and calls `process.exit`;
  what the runner has not read by then is thrown away. With the runner busy, 171 lines of about a hundred characters arrived
  out of 237, 300 or 1,000 (measured 2026-12-28), so a test of 237 passing checks was "NO TALLY REPORTED" on CI and fine
  everywhere else. The runner now gives each test a file to write to (`captured`, `test/run_all_lib.mjs`). Read a child
  process's result from a file, or make the child wait for its output to drain.
- **"Outside its span" is also what a source looks like while it is down.** A day is judged against a source's first and last
  day; during an outage the day is always after the last one. The day page therefore warned of nothing on 27 December 2026,
  the first whole day without the tracker, and printed "Tracker journeys 0". `/api/day` now marks such a row `stopped`, with
  the last day it sent anything, and says what the silence touches: the tracker carries no booking and no money.
- **The tracker (FMS) does not answer our server, and did answer another network.** Measured 2026-12-28. From production,
  12:29 to 13:02 UTC, every call in the collector's log to `103.185.74.197` ended in `UND_ERR_CONNECT_TIMEOUT`: no connection
  is made, so the credential plays no part. From the development sandbox, 13:06 UTC, five calls of five to the same address
  answered 200 in about half a second. The last fix arrived on 26 December at 15:33 UTC, and three containers started since
  were refused alike. **It is the road, not our hosting's
  addresses — measured 2026-12-29, 07:05 UTC, bare connections with no login from check-host.net:** `103.185.74.197:80`
  could not be reached from any of three German networks, nor from two Dutch ones, Milan, Bucharest or Vancouver, and could from Vienna, Warsaw,
  Stockholm, Istanbul, Tel Aviv, Mumbai, Tokyo and three American cities, among others. Our app runs in Frankfurt (`region: fra`). So the
  fixed address DigitalOcean sells ("dedicated egress IP", up to USD 25 a month), which this note recommended the day before, would
  **not** help by itself: it would still leave from Frankfurt. What would: the tracker company repairs the route or lifts a rule on
  those countries, or our calls leave from a place that connects. Both FMS logins are good (same day, 554 and 303 journeys of
  27 to 29 December, live positions a minute old), and the journeys of the missing days are there to be fetched; the live positions of
  those days are not.
  **Set up the same day: our own relay in Bangalore** (`deploy/fms-relay.mjs`, made with `bin/fms-relay.mjs`; App Platform app
  `fms-relay`, region `blr`, USD 5 a month). `FMS_BASE` on both components of the live app points at it. From there FMS connects in
  7 ms, and the answers are byte for byte the ones FMS gives directly. It passes on only the reads the collector makes, for our own
  accounts, and logs no address, because FMS takes the password in the address. A 15-day read of the larger fleet took 33 s through it;
  it gives up at 115 s, five seconds before the collector does.
- **CABMAN's server answers India, and nobody else we could ask.** 2026-12-29: `app.cabman.ae:443` refused or timed out for all 60 places
  asked in 33 countries (none in the Emirates), for the sandbox and for production. From the relay in Bangalore it connects in about
  100 ms, and **both logins are good**: 46 and 6 cars, the newest record under two minutes old. So the silence since 11 December was the
  road here too, not the login. `CABMAN_URL` names the relay since 07:40Z that day, and the first run wrote all 52 cars. CABMAN gives only
  each car's present record, so nothing from 11 to 29 December can be fetched.
- **A tracker that comes back texts drivers.** The trip message (`tripRegisterRun`, at :12 and :42) judges every unauthorized trip that
  ended in the last 24 hours. FMS came back on 2026-12-29 at 07:17Z with those hours refilled, and the next run, 07:42Z, weighed 34 trips
  at once: 10 texts sent, 21 held with a reason, 3 already dealt with. Older days cannot send any. The text names no date, so
  a trip of the day before reads like one of today. Before reconnecting a tracker, say so to the operator, or switch the trip texts
  off for that hour (Access settings, `sms_trip`).
- **A ready-made image on App Platform gets its run command as plain words, no shell.** `echo … | base64 -d > file && exec node file`
  printed itself, ended with 0, and the deployment failed with "container exited early with a zero exit code". Write `sh -c '…'`.
- **`telemetry_snapshot` is not a table of tracker positions.** Uber files a driver's status in it every few minutes, under the
  car's plate and without a position. Anything the page calls "tracker" must read `source IN ${TRACKER_SOURCES_SQL}`
  (`api/telemetry_sql.js`). While the trackers work nobody sees the difference; it showed on 28 December 2026, two days into an
  outage, when "Cars reporting" and every car's page still looked live.

### What moving the menu taught — 2026-12-29

- **A width rule in a stylesheet asks the WINDOW.** Beside a 244 px menu the page is narrower than the window, so every
  `@media (max-width:1080px)` fired too late: two charts in room for one, a figure broken over two lines. The page's own room is
  written on `<html data-room="1180 1100 …">` (`index.html` `roomNow()`), and each such rule in `app.css` and `arkiv.css` has a
  second half that reads it. **A new rule between 820 and 1180 px needs both halves.**
- **The phone loads `shell.js`, so whatever `shell.js` imports is on every phone.** The desktop's menu is handed in by
  `app.js` (`buildShell(menu)`); `lazy_pages` fails if it is imported.
- **`history.replaceState(null, …)` wipes what the way back wrote on the entry.** Five places did it. Always
  `history.replaceState(history.state, …)`; `way_back` reads the sources for it.
- **A page is drawn twice when the server's answer differs from this browser's copy**, and the fixtures' answers carry the time of day, so on
  them it always is: the row somebody was on is another element half a second later. Hold a place by what the row says or
  links to, never by the element.
- **Everything that moves is in ONE block of `motion.css`** (`prefers-reduced-motion:no-preference`), each selector behind
  `[data-motion="on"]`, each keyframe named `ak-…`; `arkiv.css` may hold none. `arkiv_motion` and `arkiv_skin` read the files.
- **The menu is on every page, so a check that searches the whole document finds the menu.** Its sections are buttons named
  "Record", "Drivers", "Finance"; its lines are links to most pages. A wait for a button beginning with "Record" was
  over before the form had one, and failed only on a busy machine. Search inside `#view`, or leave out `#rail`.
- **A thing fetched on first use loses what is typed at it meanwhile.** The search box (`finder.js`) arrives a few hundred
  milliseconds after `/`, and the letters of that time went nowhere. Every test waited for the box before typing, on a
  machine where the file arrives in 5 ms, so none saw it; the first picture of production did. Hold the keys from the moment it is asked
  for, and in a test hold the FILE back (`page.route`), never the typing.
- **An old rule outlives the frame it was written for.** `#app` still eased its columns from the sidebar of 2025, so the page
  crept to its new width while the new slide ran against it. Look for `transition` on the parent before writing a motion.

### What reviewing the daily work of Operations taught — 2026-12-30

- **`if (!sha) sha = await put(…)` keeps the wrong picture.** Choose a second one while the first uploads and the first one's name
  comes back last. A form that checks itself uploads as soon as it is complete, so a signature was kept as its first stroke. Upload
  through `keepOne` (`deposit_core.js`) only; `kept_picture` fails on any other uploader.
- **A list narrowed to one fleet does not narrow the write beside it.** The gate puts the fleet into the address, and a route that
  takes a driver or a row by number has to ask again: `notInFleet` (`src/person_fleet.js`), before the name is in any answer.
- **A nought is a claim.** While a feed is behind, "nobody is late" and "every car is free" are both what no data looks like. A To do
  source that cannot tell calls `unsure(words)`: the words stand where the number would, and the log stays quiet.
- **The mask keeps the last signs of a value**, right for a phone number, wrong for a sentence. A field of words takes
  `"hide": true` in the access manifest, and is then left out for whoever has the class masked.
- **A page draws itself again when an answer it was drawn from has changed**, whoever asked: the search box over a half-written form
  was enough. `typedHere` (`access.js`) holds it. Anything drawn over a page asks with `cache: 'no-store'`.
- **`allow_duplicate` answers every question asked with it.** Two doubts on one entry go into one question, or the second is
  never read.

## Where a car was on a past day: what can be proven — measured 2026-12-29

Asked for 72 garage visits of August and September 2026, once; nothing was added to the app. What the next question of
this kind needs to know:

- **Positions start on 21 August 2026** and hold about 100 cars a day (August 149,615, September 462,896). Nothing is thinned
  before the pass of 2027. FMS `GetVehicleActivity` answers for today only, so an earlier day cannot be fetched again.
- **Before that day two sources still place an FMS car.** (1) `alert` holds 98,704 rows for 1 to 20 August with a time and an
  ADDRESS (about 57 cars), no coordinates. The address becomes a place by pairing alerts of later days with an FMS position
  within 20 s: one street address had 317 such points: half within 38 m of the garage standing there, 95% within 186 m, the worst
  558 m. (2) FMS journeys carry coordinates at both ends. CABMAN cars have neither.
- **An FMS journey is a trip with somebody in a seat**, not engine on to engine off, so its ends do not list the car's stops.
- **`/api/vehicle/safety` gives the latest 100 alerts of the window.** Ask a day at a time; on a busy day the morning is still cut
  (`recent_total` above `recent_shown`). "No alert at the place" is then not "not there".
- **Is the tracker in the car the app says?** Hold the bookings against it: at the minute of a pick-up at the airport the car must be at
  the airport. Eleven cars: 396 of 403. Two cars carry both trackers and the two disagree by more than 10 km; the one
  that follows its bookings is right.
- **"Not there" needs the gaps.** Between two positions a stop can hide only if the silence is longer than the drive there and back.
  Many CABMAN units report once an hour while parked, and on some nights several units at once
  were silent for about two hours around midnight.
- **Fast reads for one car:** `/api/track?plate&from&to` (a month at once), `/api/vehicle/trips?plate&from&to&limit=1000`.
  `/api/trips/list?q=` is slow. The car's day page lists 90 days; a link with `?day=` opens an older one.
- **Google Maps short links** resolve to a listing whose page carries the coordinates; trackers standing at both garages clustered within
  50 to 150 m of them.

## Salik and fine files as they are really downloaded — measured 2026-12-29 on the operator's own four files

Two Salik files (1–24 December, one account a fleet, 9,280 crossings, 102 cars) and two fine files (49 fines). No plate,
account or traffic-file number is written here. The first real ones this product has been shown.

**The Salik file.** An old Excel `.xls` (BIFF8), one sheet `ViewTrips`, up to 2.5 MB. Above the table: `Account No: …`,
`Trip(s) From dd-mm-yyyy To dd-mm-yyyy`, `Trip(s) Type: Charged trips`. The header is on row 15: `Transaction ID`,
`Trip Date` (`20 Dec 2026`), `Trip Time` (`11:13:21 PM`), `Transaction Post Date`, `Toll Gate`, `Direction`, `Tag Number`,
`Country`, `Emirate`, `Category`, `Code` (the plate letter), `Number` (the plate digits), `Amount (AED)`,
`5% VAT Amount (AED)`, `Total Amount (AED) (Incl. VAT)`; the last row holds the totals.
- `Transaction ID` is different on every line: it is the key a second download is recognised by.
- One tag per plate and one plate per tag. Every crossing is 4.20 or 6.30 with VAT, and the lines add up to the printed totals.
- **A crossing reaches the file up to 8 days late.** The days are when the car passed; the file holds only what was charged by
  the day it was made. One of the two said "to 24 December" and its last crossing was on the 20th, while its cars kept working.
  Charges also arrive in lumps (a week at once), so the likely cause is the account's balance: not proven.
  So the days a file SAYS it covers are not the days it is complete for.
- The clock is Dubai's: 69.9% of crossings fall inside a booking as written, and 33–43% when moved a quarter of an hour.

**The fine file.** Also `.xls`, sheet `Detect Traffic Violations`. Rows 1–2 hold the traffic file number, the count and the
total; the header is on row 3: `Plate Number`, `Plate Category`, `Plate Code`, `License Number`, `License From`,
`Ticket Number`, `Ticket Date` (`dd/mm/yyyy`), `Ticket Time`, `Fines source`, `Ticket Fee`, `Ticket Status`,
`The terms of the offense`.
- **It never names a driver**: `License Number` is empty on all 49.
- The printed total is not the sum of the fees: it is the fines whose `Ticket Status` is yes, each less the 20.00 that a
  fee ending in 20 or 70 carries. That gives the printed total to the fils in 15 files of 15, so the status says whether
  the fine is in the total to pay. It can change from no to yes (2 did).

**What the app did with them until the build of the same day** (FIX-STATUS SALFINE; `src/known_files.js` reads both now). It refused all four (`readTable`: "old Excel file"). Saved again as `.xlsx`:
- Salik: the plate is not found (the header says `Number`, not plate), the letter has no field, and the amount proposed is
  the one WITHOUT VAT, so the total cannot agree. With the columns chosen by hand the total agrees, and still every
  crossing is "nobody": the digits alone never equal a plate with its letter.
- Fines: read, and the car is found because the digits are ours only once; `Plate Category` is taken for the plate letter
  (the field's pattern meets it first). 8 of 49 are filed under "Other": `PTA -TAM-` and `Bus Lanes Fines` are RTA's, and
  Abu Dhabi, Ajman and Ras Al Khaimah Traffic have no name in `AUTHORITIES`.

**Who had the car: `whoHad` run on every line with production's bookings.** All 102 cars are on our list and every car's
fleet is its account's.

| answer | crossings | fines |
|---|---|---|
| a booking was running | 6,483 | 8 |
| the same driver before and after, a day apart at most | 2,076 | 28 |
| the same driver before and after, further apart (suggested) | 443 | 12 |
| only one driver that day (suggested) | 61 | 0 |
| two or more, a person chooses | 167 | 0 |
| nobody had a booking on the car that day | 50 | 1 |

(Measured before Bolt's and Yango's words for a completed ride were known here, see the trap at the end of this section; the
set of 35 files below has the corrected figures.) 92.2% of crossings are sure. Tested by hiding the running booking and asking again: "same driver before and after" named the
right one 6,137 times of 6,141 (99.9%); **"only one driver that day" 23 of 32 (72%)**, so that step must stay a suggestion.

**Thirty-five downloads of the same month, read without their names** (the operator's zip, 2026-12-29: 20 Salik, 15 fine
files; 76,080 toll lines, 10,768 different ones; 1,470 fine lines, 318 different ones).
- **The content says which company, which car and which day; the file name is not needed and is not to be trusted.** The
  account or traffic-file number at the top names the company, and every car in every file is on our list under that same
  company (35 of 35). One file named for one company holds the other's account; one names none.
- **`Transaction ID` and `Ticket Number` hold**: loaded in five random orders the result is the same to the fils, no line of a
  later Salik download changed or left, and no number is shared by the two companies. The very same list came under three
  different names twice, so the same file again is ordinary and must be taken quietly, not refused as an error.
- **A Salik file is complete up to its last crossing, not to the day it says.** Up to its last crossing the worst file lacked
  14 lines; up to the day it says, 1,670. Charging stops for four to six days at a time in both accounts while the cars
  work, then the arrears arrive at once. A last crossing days before the day of the download is worth a warning.
- **A fine leaves the file and does not come back** (255 did; one company's whole list of 248 between two downloads): they
  were paid (the operator, 2026-12-29, of the 248), which the file never says. A fine that comes and goes between two downloads is never seen. New fines reach the
  file late: one of 10 October first showed on 28 December.
- The fine file holds no date of its own. The file's save time (the browser sends it as `lastModified`) came after the newest
  line in 35 of 35, so it can order the downloads; a copy may change it, so it is only a hint.
- Who had the car over the whole set, by the operator's rules and with every platform's word for a completed ride: tolls 10,376
  sure (96.4%), 153 suggested (105 of them the right driver, where a hotel job with no end on record may have been going, so
  the company may be the one who pays), 239 for a person; fines 305 sure of 318 (95.9%), 3 suggested, 10 for a person. The
  hidden-booking test: "same driver before and after" named the right one 7,451 times of 7,461 (99.9%) and put 211 to a person;
  "only one driver that day" 22 of 34, so it stays a suggestion.

**The operator's rule on fines** (2026-12-29): "the fine should be shifted to the vehicle that was driven by the driver on that
day. Except tinting, the rest of the fines need to be on the driver." Built (`src/fine_rule.js`); on the 318, through the app's own routes:
- 301 go to a driver: 266 where one person had bookings on that car that day, 11 where two did and the minute says which, and
  24 with no booking that day but the same driver before and after (ruled the same day: "Yes, that driver").
- 7 are tinting (`2-14 Shading or tinting`, sometimes with Arabic first): the company's.
- 10 need a person: 5 with two drivers that day and no answer from the minute, 5 with nobody near.
- **The rest of the operator's answers, 2026-12-29.** Salik: a hotel driver's is the company's, and so is a commission driver's
  toll during a hotel job; an investor pays his own Salik (less the refund) and all his fines, tinting too; with the same
  driver before and after, any gap, the toll is that driver's; no clear driver, a person chooses. Who is a hotel driver is
  what operations enters as the driver's category (Company, Fixed Salary): none was entered on that day. Fines: charged when
  they first appear in an uploaded file, at the full fee as printed (with the 20.00 the file's own total leaves out).
- "That day" and "that minute" never named two different people. Three of the 301 rest on "only one driver that day" alone,
  the answer that was right in 22 of 34 on tolls.

**TRAP: a driver's Uber toll refund is almost entirely missing, so "cost less refund" would overcharge him.**
`driver_statement_day.salik` is the `toll` line of the per-driver REST tree. For 7–20 December it holds about 5% of the
toll refund in Uber's own fleet statement. That statement's refunds, less the Sharjah and airport
fees the driver lines name, come within 3% of the crossings matched to Uber bookings, in both fleets, so the matching and the fleet's refund support each other and the per-driver line is the wrong one.
For the six Ecosine drivers with the most tolls during Uber bookings, the app holds under 2% of those tolls as refunded.
**The right source is already downloaded**: `REPORT_TYPE_PAYMENTS_ORDER` carries `Paid to you:Trip balance:Refunds:Toll` on
each transaction, with the trip and the driver (seen on one day of 391 rows), and `PAY_COLS` in `src/sources/uber.js` does
not read it. `uber_live_transaction.categories` keeps the same line since 2026-11-12, for 90 days. Until one of them feeds
the refund, no driver may be charged for tolls. The commission base is not touched: what no driver's statement names stays
on the piece that belongs to nobody (`api/net_split.js`).
**Built 2026-12-29** (`src/pay/toll_refund.js`): `csvToPayments` adds the column up per trip, `uber_toll_refund` keeps it by
trip and week, `uber_payments_week` says which weeks were read and up to which day. Pay and the Salik page read it from
there; Net Revenue and the statements keep Uber's own line. A driver with a toll waits while a week of his month is not
read, or came without the column. **Seen on real data 2026-12-30, and it holds:** the catch-up of 21:00 UTC read every week from
23 November with the column. For the three whole weeks of 7 to 27 December the refunds are **101.6%** of the tolls on the 35 real
files that were crossed while an Uber booking ran (99.7% to 102.9% for each week and fleet), and the rides are as many: 4,064
with a refund, 4,009 with a toll. Measured by fleet and week, not by driver: the drivers' own figures are behind the sign-in
gate. The week of 30 November reads high (120% and 135%) only because the files begin on 1 December and could not be
used. An older month comes with the Sunday backfill
(22:00 UTC, `BACKFILL_MONTHS`, 12): the checkpoint key changed with the column, so no week is skipped. A week counts
from 09:00 Dubai of the day after its last day, because Uber prices the late trips of a day overnight.

**TRAP: "the booking before" must be looked for as far back as it is.** `whoHad` was given the bookings seven days around
whatever was asked TOGETHER, so the answer for a crossing depended on what else was in its file. The 35 real files loaded
in another order gave 12 crossings of 10,768 another answer. `around()` in `src/toll_match.js` now adds each car's nearest
completed booking on either side. Load a set in a random order twice before believing any result of a match.

**TRAP: Uber says "completed", Bolt "finished" and Yango "complete".** `trip.status` keeps each platform's own word. The matcher
tested `= 'completed'` and saw no Bolt and no Yango ride, so on the 35 real files 11 crossings named the Uber driver around the
ride, 14 more were called sure and should have asked, and 14 asked for nothing. No fine changed. Nine older queries had the same
test: who drives a car the garage bills, the month's close, the handover, the leave book, the cost statement, pay. All ask
`COMPLETED_SQL` (`api/income_sql.js`) now, and `test/completed_sql.test.mjs` refuses the word written by hand in `src/` or `api/`.
**Why no test saw it: every made-up trip said "completed" whatever its platform.** Made-up data must use the words the provider sends.
A completed hotel job may also have NO end (170 did: the portal closed them hours late): it says who had the car when it began,
and is running at no other minute.

**TRAP: a toll refund can come weeks after the ride.** Uber then names the ride in a later week's report. If it counted in the month
of the ride, and that month was paid, nobody would ever get it: it counts in the month of the report week
(`src/pay/toll_refund.js`). One about a ride of before the first month paid by the rules is dropped, since its toll was never charged.

## A remembered answer is stamped before it is read (2026-12-29)

Belongs with "Traps that have cost time more than once". Anything kept with a version ("drop it when the counter moves") takes the counter BEFORE the
reads that make the answer. Taken after them, a change that lands in between is kept as if it had been seen: `api/access/middleware.js` went on answering
somebody whose session had just been ended, for up to 30 seconds. It showed as one check failing once in a full run and passing alone, which reads as "the
machine was busy" and was not. To prove one, end the thing between the read and the keeping (`test/signin_client.test.mjs` part 6b), not by waiting for it.

## A form that clears its answer on `change` loses the press on Save (2026-12-30)

Belongs with "Traps that have cost time more than once". A box that was typed in fires `input` at every letter and `change` once, when it is LEFT. Pressing
Save leaves it: the `change` comes first, and a form that takes its own answer away on `change` has hidden the button before the press reaches it. The first
press does nothing, the second saves, and nobody reports it as a fault. Since a form checks itself (`api/public/cost_ui.js` checkLine) every form had it. A
text box has said everything with its last `input`; only a list, a tick or a file says something new with `change`. Test it with typing as the LAST thing done
before the press: Playwright's `fill()` on another field in between hides it.

**TRAP: a page that reads through `api()` right after its own save draws itself twice.** The browser's old copy is painted first and
the page draws itself again when the new answer comes, so the sentence "Saved" is gone before it is read, and for a moment the row that
was just answered is back with its button. After a save, read with `api(path, { method: 'GET' })`, which goes past the kept copy
(`api/public/cashtaken.js`, 2026-12-30).

**What the trackers' counters are, measured 2026-12-30.** CABMAN sends a counter for 50 cars (33 of them read within a day) and FMS for 85
(67). Neither has been compared with a dashboard: nobody has typed a car's kilometers yet. `api/km_trackers.js` keeps a tracker closed
until ten cars agree within 50 km.

### Trap learned 2026-12-30 — a date nobody filed, in the one place that was missed

The hotel channel writes **2026-01-01** as the licence end date of a driver when nobody filled the field in (95 of its
accounts). One date is a filler when it is at least half of **one platform's** dated rows, over at least five. Never
measure that share across all platforms: Yango's real dates took it to 39% and the test switched itself off.
Four places decide this: `/api/compliance/drivers`, `src/insights.js`, `api/licence_out.js` (all three per platform
since 2026-12-25) and `fillerLicences` in `api/driver_routes.js`, which was still counting everybody until 2026-12-30.
A fifth reader should call `fillerLicences`. In a merged driver a filler is always the sooner date, so take the dates
somebody filed first and only then the soonest.

## A clock-shaped fault shows on two days a month — 2026-12-31

Belongs with "Traps that have cost time more than once". A page that asks "is this month whole" of the record alone is right on 29 days and wrong on the
last one, when the last day has its first booking. Ask the clock too: `monthPartial` in `api/window.js`, the only place the question is answered. The same for
"so far" on the 1st, when no day is whole yet. A suite that builds its data from today sees these days only when it runs on them: GitHub's checks passed at
19:35 UTC on 30 December and failed at 20:23, over changes that had nothing to do with it (Dubai's day starts at 20:00 UTC). To see such a day early, move the
test's clock: a small file that replaces `Date`, given to node with `--import` (and in `NODE_OPTIONS` for the whole suite), Postgres in the test included.

The whole suite without the browser was run that way with the clock at 09:00 on 1 January 2027. Ten test files failed there with nothing wrong in the app, and
would have kept GitHub's checks red: on the 1st `driver_page`, `km_trackers`, `public_api` and `accidents`; the first days of any month `leavers`; all of
January `leave_service`, `pay_by_hand` and `pay_known` (they pay "last month", and December 2026 is the trial month the app refuses to pay); from January on
`driver_glance` and `garage_pages` (a day of another year is written with its year). All ten hold on any date now. Two rules for the next one: a test whose
people left "four days ago" starts with `import './clock_midmonth.mjs'`, and a test that pays December 2026 gives it a rule version of its own, as
`mock_pay.mjs` does.
The browser files were not in that run, and 30 of them failed on the day itself (FIX-STATUS JAN1). A check that reads a date takes it with and without its year; a file about a month under way imports
`test/clock_midmonth.mjs` first, which moves its browser pages' clock too.

## `waitForLoadState('networkidle')` waits once — 2026-12-31

Belongs with "Traps that have cost time more than once". In a browser test it is a state of the page's FIRST load. After a press it answers at once, so
"wait until the network is quiet, then half a second" is half a second, and fails when the machine is busy. Count the requests instead, as
`test/leavers_page.test.mjs` settle does. To tell a late answer from a fault in the page, hold every answer to a press back by 0.9 s (`context.route`) and run it.
