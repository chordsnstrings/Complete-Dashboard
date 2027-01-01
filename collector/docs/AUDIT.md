# Page audit — every view, every width

A running log of what each audit pass found and what was done about it. Kept in
the repository rather than in a chat window, because a finding nobody can look
up later is a finding that gets found again.

## How to reproduce a pass

```bash
node bin/live-ui.mjs &                  # bridges the local UI to the production API
node bin/render-audit.mjs               # every route, three widths, DOM-level checks
node bin/page-audit.mjs                 # every endpoint behind every view, five windows
node bin/live-audit.mjs                 # every arithmetic invariant
node bin/numbers-audit.mjs              # every figure fetched reached the screen
node bin/cap-audit.mjs                  # every server LIMIT that is biting
node bin/slice-audit.mjs                # every list the PAGE cut
node bin/link-audit.mjs                 # every internal link is a well-formed address
node test/smoke_views.mjs               # every route renders at all
```

`bin/render-audit.mjs` writes `docs/audit/render-<date>.json` — the raw
findings, so two passes can be diffed rather than re-read.

## What each harness can and cannot see

| harness | proves | blind to |
|---|---|---|
| `test/smoke_views.mjs` | the page renders without throwing | a page of empty panels |
| `bin/page-audit.mjs` | the endpoints answer | what the page does with the answer |
| `bin/live-audit.mjs` | the numbers add up | numbers that are absent |
| `bin/render-audit.mjs` | the page is legible and complete | whether the figures are right |
| `bin/numbers-audit.mjs` | a figure the page fetched reached the screen | a figure nothing fetched |
| `bin/cap-audit.mjs` | a server `LIMIT` is or is not biting | a cut the PAGE made |
| `bin/slice-audit.mjs` | a list the page cut says so | a cut made in the query |
| `bin/link-audit.mjs` | every link is a well-formed address | whether it leads anywhere useful |

All eight are needed. A view can pass the first three and still be a bad page:
four panels of which three say "no data", a table silently capped at forty rows
out of nine hundred, a column of dashes where money should be, or nine columns
running off the edge of a half-width panel.

## The checks `render-audit` applies

1. **bad-value** — `NaN`, `undefined`, `[object Object]`, `Invalid Date` reaching the screen as text.
2. **stuck-loading** — a panel still on its skeleton after the page settled.
3. **mostly-empty** / **empty-panel** — how much of a page has nothing in it.
4. **dead-column** / **sparse-column** — a table column that is em-dashes in every row.
5. **silent-cap** — a table ending on exactly a round number with no caption saying whether that is all of them.
6. **overflow** / **page-overflow** — content wider than the box holding it; the padding class of bug.
7. **clipped-text** — text cut off by its own box with no `title` to recover it.
8. **chartless-panel** — a panel named for a chart with no chart in it.
9. **silent-panel** — a heading with neither data nor an empty state under it.
10. **wrong-title** — a view titled after another view: the router failing while rendering perfectly.
11. **js-error** / **api-error** — thrown exceptions and 4xx/5xx from the page's own fetches.
12. **blank-page** — no KPI, no table, no chart, no panel.
13. **slow-panel** — a skeleton that fills only after a second settle: not broken, but the reader waits.
14. **index-pinned** — a scrolling table whose pinned first column is a rank rather than the row's identity (`bin/numbers-audit.mjs`).
15. **window-drift** — an identity fact that changes with the range selector under a label that does not name a window (`bin/numbers-audit.mjs`).

---

## 2026-12-24 — understandability, in accounting terms (every page)

**Asked:** the operator: "do a complete UI audit and let me know how we can make things more understandable by users.
Go through every page, create mockups … Use Accounting Terms as standard like Gross Revenue COGS etc. Audit
comprehensively."

**How.** Eight auditors, one per menu section (plus the driver tabs, the vehicle page and the phone app), rendered
every screen through `bin/prod-mirror.mjs` (production bytes, live data, GET only) at 1440 px and 390 px between 15:20
and 15:45 UTC, read each view's module, and wrote per page: purpose, readers, verdict, every issue with a fix, the
labels renamed to a standard, and a mockup in up to six blocks. An editor pass unified the terms (110 in a glossary,
501 label replacements), listed the problems that span pages and proposed a menu. Driver names were replaced
("Driver A"), contact data and plates left out. The result is a Design canvas for the operator (claude.ai artifact
"FleetMirror UI audit: every page, in accounting terms") — not in this repository.

**Found.** 83 screens: 36 confusing, 47 need work, none yet clear without explanation; 873 issues, 216 high.
The single worst: the fleet's revenue after commission has eight names and five values across pages ("Earned",
"Net earnings", "Accounted for", "Money placed on cars", …), and the header strip's "Net earnings" is mixed-basis
(Uber after its fee, Bolt/Yango/hotel before commission). Worst pages by high-severity issues:
- `revenue` (Money by platform): 6 high of 14.
- `finance` (Money in and out): 6 high of 17.
- `reconcile` (Bank reconciliation): 5 high of 12.
- `forecast` (Forecast): 5 high of 13.
- `compliance` (Compliance): 5 high of 15.
- `sources` (Data sources): 5 high of 12.
- `target` (Target): 4 high of 15.
- `overview` (Fleet activity): 4 high of 14.

**The 15 changes, in the editor's order** (each with its pages on the canvas):
1. Compute Net Revenue once (/api/money/where top.earned: Gross Revenue − Platform Commission for every platform + Tips + Tolls (Salik) + Refunds & Reimbursements + Platform Adjustments) and show that figure under that name on every page.
2. Rebuild the shared today strip.
3. Turn Money in and out into an Income Statement: Gross Revenue → Platform Commission (by platform, VAT as a sub-line) → Net Fares → Tips / Tolls (Salik) / Refunds / Adjustments → Net Revenue → Cost of Revenue (Charging cost AED; Driver pay, Salik paid and vehicle costs absent with true reasons) → Gross Profit '—' with its reason.
4. One Cash held by Drivers figure with its build (Cash fares collected + Advances − Card-machine settlements − Hand-ins), a stated start date and 'Holding since', used on every page.
5. Make Accounts Receivable — Hotels & Corporate a single as-of-today balance: ageing buckets that sum to it, recorded hotel payments subtracted, named debtors, and hotel accounts kept apart from staff salary deductions with subtotals.
6. Stop claiming a bank check that is never made.
7. Enforce absent-not-zero everywhere.
8. Correct every false absence reason at its source: Bolt and Yango commission on Money by platform (income_sql.js chooseBasis), 'no satellite lock' on Live and Map, 'revenue channel unreadable' on Unbooked journeys, 'no cost feed', 'every figure typed by a person' on Charging, 'Uber sends no online hours' on Top performers, 'not in this data' on Receivables, and the retired Bolt row as the stalest feed.
9. Fix the operations vocabulary: Bookings (all) vs Trips Completed; Completion, Cancellation and Driver Cancellation Rate % on accepted bookings; Offers declined per platform; Active Drivers and Active Cars always with their window; one headcount (Drivers on the books) and one car denominator (Cars in service), with a reconciliation line wherever pages differ.
10. On Target and Month target, name the two plans: 'Plan as set' (sums to the month target; variance measured against it) and 'Catch-up target' (with the bridge between them).
11. Restructure the menu: Finance split into Statements, Cash & Receivables, Driver balances, Reconciliation & audit, and Record (all forms, one per act).
12. Apply one display-name map and remove code from the UI: raw payment and outcome codes, Uber statement field names, database and file names, provider and endpoint identifiers, and statistics notation.
13. Make the date window honest.
14. Separate estimates from measurements visually and in words.
15. Make every table and tile readable at a glance.

**Not built.** These are findings and mockups only; nothing in the product changed for this audit. The audit ran just
before TIPS went live (15:50 UTC), so its tips findings are already addressed.

## Pass log

### Pass 1 — 25 Aug 2026, infrastructure

Not a page finding, but the most visible error in the product: **every deploy
included five to six minutes of a dashboard that does not load.**

The API answers 503 while `migrate()` runs, and `migrate()` replayed all
thirty-one schema files in full on every boot. Three of them contain
`DELETE FROM insight a USING insight b` — a self-join over a table holding
thirty thousand rows, which is roughly nine hundred million row comparisons.
Each hit the two-minute statement timeout, failed, was logged, and was
swallowed. Every boot. For months.

That cost twice over:

- **Four to six minutes of 503 per deploy**, which is what the operator sees as
  "the site is broken again".
- **The de-duplication never once completed.** The `insight` table stayed 99.3%
  duplicates (29,634 rows describing 204 findings) while three separate places
  in this codebase claimed to be pruning it — and the unique indexes
  `schema_v15` creates immediately after its purge could never be built,
  because the rows they forbid were still there.

| # | finding | fix |
|---|---|---|
| 1 | `sql/schema_v15.sql` de-duplication is a quadratic self-join; times out every boot | rewritten as an anti-join against a `DISTINCT ON` keep-set — O(n log n) |
| 2 | `sql/schema_v31.sql` same statement, same outcome | same rewrite, same tiebreak so the two cannot disagree |
| 3 | `src/insights.js` prunes after every generation with the same self-join — so the prune that was supposed to stop the duplicates accumulating never ran | same rewrite |
| 4 | every schema file replayed in full on every boot, successful or not | `schema_applied` ledger keyed on the SHA-256 of each file's contents; a matching hash is skipped, an edited file re-runs exactly once, a failed file is not recorded and retries |
| 5 | `test/schema.mjs` recovered the schema list by regex over `src/db.js`'s `for (const f of [...])` — changing that loop's shape would have failed every database-backed test at once | list moved to `src/schema_files.js` and **imported** by both |
| 6 | `route_smoke` banned any test naming a schema file, which also banned asserting *about* one | narrowed to what it means: an array literal holding two or more schema filenames — that is a hand-maintained list; naming one file to assert about its SQL is not |

Guarded by `test/migrate.test.mjs` (16 assertions): no schema file or collector
path deletes a table by joining it to itself; the anti-join keeps exactly one
row per `(code, entity_type, entity_id)` and it is the newest; it is idempotent;
the unique indexes it exists to make possible are creatable afterwards; and the
ledger is keyed on content, writes only after success, and degrades to full
replay if the ledger table cannot be created.

### Pass 2 — 25 Aug 2026, two pages that had been 500ing in production

Probing every list endpoint against the live database for fields that are null
in **every** row turned up something worse than a null: two endpoints returning
`{"error":"internal"}`.

```
/api/insights   → 500      the Action list
/api/retention  → 500      Joiners & leavers
```

Both are the same root cause as Pass 1, and neither would have been found by a
harness that only checks whether a page renders — the page renders, it renders
its error box.

`sql/schema_v31.sql` adds three columns:

- `rollup_person_month.fleets` — which `/api/retention` filters on
- `insight.refs` — which `/api/insights` selects
- `provider_probe.described_n`

and it contains, between them, the quadratic `DELETE` from Pass 1. **A
migration file is one implicit transaction.** The `DELETE` hit the statement
timeout, the transaction aborted, and every `ALTER` in the file rolled back with
it. So the columns never existed, the two routes that read them 500ed on every
request, and `src/rollup.js` — which writes `fleets` — was failing the same way.

The two pages were not broken by anything on the pages. They were broken by a
`DELETE` seventy lines above the `ALTER` they depend on, in a file that reported
its own failure to a log nobody reads and carried on booting.

| # | finding | fix |
|---|---|---|
| 7 | `/api/insights` 500s — `insight.refs` does not exist | Pass 1's rewrite lets `schema_v31` commit |
| 8 | `/api/retention` 500s — `rollup_person_month.fleets` does not exist | same |
| 9 | `src/rollup.js` writes `fleets` into a column that is not there | same |

**The general lesson, worth stating because it will happen again:** a data
statement and a structural statement in the same migration file are coupled by
the transaction. A slow `DELETE` does not merely fail — it takes every `ALTER`
in the file down with it, silently, and the damage shows up somewhere else
entirely as a 500 on an unrelated page.

### Pass 3 — 25 Aug 2026, columns that are empty in every row

Probing the live endpoints for fields that are null in **every** row:

```
/api/drivers/directory   360 rows   rating   null on all 360
/api/roster              279 people rating, acceptance_rate, cancellation_rate,
                                    completion_rate, hours_online, earnings — all 0% filled
/api/compliance/drivers  114 rows   rating   null on all 114
```

**Why they are empty**, which is the part the page could not say: `stateRow()`
in `src/roster.js` — the builder every source writes `driver_platform_state`
through — sets state, reason, plate, vehicle and `can_earn`, and no score.
Uber's roster endpoint (`/v1/vehicle-suppliers/drivers/actions`) returns
onboarding status and a vehicle; its earnings breakdown returns trips, distance
and money. Nothing in the collector writes a rating because no channel this
fleet is connected to reports one.

360 em-dashes under a heading that says "Rating" is worse than no column. A dash
could mean this driver has no rating, or the fleet has none, or the collector is
broken, or the page is — and a column that is empty in every row has nothing to
compare against, so the reader cannot tell which.

| # | finding | fix |
|---|---|---|
| 10 | `rating` is null for all 360 drivers; the column renders 360 dashes | `tableFrom` columns may declare `absent`: the column is dropped and the reason printed under the table |
| 11 | six roster metrics (`rating`, three rates, `hours_online`, `earnings`) are structurally unwritable — `stateRow()` has no field for them | recorded below as collector work; the UI now states it rather than implying it |

The mechanism is **opt-in on purpose**. Dropping any column that happens to be
empty would hide a collection failure the day a source stops reporting; a column
with no `absent` keeps its dashes, because the caller has not said what an
absence there would mean. Zero is never empty — a rating of zero is a rating and
a count of zero is a finding.

Guarded by `test/absent_columns.test.mjs` (18 assertions, run in Chromium
against the real module rather than a DOM shim).

**Follow-up, not done here:** filling those six columns is collector work
against endpoints we have not proven exist. `REPORT_TYPE_PAYMENTS_ORDER` and
`analytics-data/query` are the two candidates already identified for fares and
hours. Until one is proven, the honest thing is the sentence, not a dash.

### Pass 4 — 25 Aug 2026, the full render sweep

`bin/render-audit.mjs` against production: **104 routes × 3 widths = 312
page-renders**, 471 findings.

```
page-overflow 105 · dead-column 85 · silent-cap 75 · sparse-column 53
bad-value 48 · empty-panel 44 · blank-page 18 · mostly-empty 15
clipped-text 8 · overflow 7 · js-error 6 · api-error 6 · stuck-loading 1
```

#### 12 — every page scrolled sideways on a phone

At an 820px viewport the document was **3,836px wider than the window** on 105
of the 312 renders — effectively the whole product. One cause: below 820px the
sidebar becomes a horizontal strip and `#nav` lays twenty-nine destinations out
in a `nowrap` row, 4,641px of it.

A grid item and a flex item both default to `min-width:auto` — "never narrower
than my content" — so that measurement propagated straight up: `.side` took
4,658px, the grid column took 4,658px, the body took 4,658px. The `overflow-x:auto`
already on `#nav` could not help, because `#nav` itself was never asked to be
narrow.

Fixed with `min-width:0` on `#app > *`, `.side` and `#nav`. Verified: `overview`,
`drivers`, `unit`, `day`, `reconcile` and `providers` all measure exactly 820 now.

#### 13 — `fleet=undefined`, and three panels of a healthy-looking lie

`#compare` reported **"No booking on either day"** across three panels, over a
database holding 293 bookings that day.

`URLSearchParams` stringifies whatever it is handed, so
`{ fleet: state.fleet || undefined }` went over the wire as `fleet=undefined`.
A route reading `req.query.fleet || null` sees a non-empty string and filters on
a fleet by that name. Nothing matches. Every layer below behaved correctly — the
request was well-formed, the query ran, the answer was an honest zero for the
filter it was given — and the page rendered a perfectly healthy empty state with
no error and no warning.

The worst class of front-end bug: no stack trace, no red, a page that looks like
an answer. Only a DOM-level audit finds it.

`params()` and `unfiltered()` now drop empty values once, rather than two hundred
call sites each remembering to. A legitimate zero survives — `offset=0` is the
first page, not "no offset".

| # | finding | fix |
|---|---|---|
| 12 | body 3,836px wider than an 820px window on 105 renders | `min-width:0` on the shell's grid and flex items |
| 13 | `fleet=undefined` emptied `#compare` | `params()`/`unfiltered()` drop null and empty; `#compare` stopped passing it |
| 14 | no test could catch a third occurrence | `test/query_params.test.mjs` bans `x \|\| undefined` inside any `q()`/`qAll()` argument |
| 15 | `/api/driver/trips` and `/api/vehicle/trips` returned a bare array capped at `limit` with no total — "the server sent the 500 newest" is unusable when the reader cannot know 500 of how many | both return `{rows, total, shown, offset, limit, truncated}`; both tabs say "500 of 1,247 loaded" and offer **Load the next 500** |

### Pass 5 — 25 Aug 2026, the page that could never find anything

`#unauthorized` and all seven `#segments/*` routes rendered the panel **"Vehicles
with unexplained occupancy"** empty. The empty state was honest — "No vehicle
carries an unexplained segment in this range" — and the reason it was empty was
not.

Live, over thirty days:

```
authorized   149      partial      232
stationary    61      unverifiable  41
unauthorized   0
```

Zero, on the page whose entire subject is unauthorized trips. That zero reads as
"no leakage". It was **the verdict being unreachable**, twice over.

**The channel guard.** A journey may only be called unauthorized once every
booking channel has been consulted, so channels that reported nothing in the
window block the verdict. It was computed against a hardcoded
`['uber','yango','bolt','hotel']` — and this fleet has **never had a single bolt
booking**: 0 bookings, 0 rows, ever. So `bolt` was permanently unavailable, the
guard fired on every segment, and the branch below it never ran.

**The clock guard.** Telemetry whose clock disagrees with wall time cannot be
matched against bookings, so a skewed feed refuses to judge. It measured
`now - captured_at` — which is how **old** a fix is, and every fix in a
thirty-day window is days old by construction. The median came out around a
fortnight, sailed past the sixty-minute threshold, and the second half of the
test ("the window ends near now") is true of every window ending today. So every
recent window declared the fleet's clock suspect.

Both are plausible expressions measuring the wrong thing, and both fail the same
way: an empty page rather than an error.

| # | finding | fix |
|---|---|---|
| 16 | `unavailable` computed from a hardcoded channel list; bolt has never produced a booking, so the unauthorized verdict was unreachable | `blockingChannels(everSeen, inWindow)` — a channel the fleet has never used is not a channel; one it has used but that is silent this window still blocks |
| 17 | clock skew measured as data age, condemning every window that ends today | `clockSkewMin(fixes)` — `polled_at − captured_at`, the device's clock against ours at the moment we asked |
| 18 | `channels_checked` reported bolt as consulted on a fleet with no bolt | reports the set the verdict was actually reached against |
| 19 | neither guard was testable — `reconcile()` needs a database, so "can this branch be reached" could only be read | both are pure exported functions; `test/verdict_guards.test.mjs` (17 assertions) |

The clock guard keeps the failure it was written for: a tracker running four
hours behind still reads as 240 minutes of skew and still refuses verdicts, and
it is a **median**, so one broken tracker cannot stop the fleet being judged.

### Pass 6 — 25 Aug 2026, the second sweep

Re-ran `bin/render-audit.mjs` against production after the first five passes.

| code | pass 1 | pass 2 | |
|---|---:|---:|---|
| page-overflow | 105 | 2 | −103 |
| dead-column | 85 | 27 | −58 |
| silent-cap | 75 | **0** | −75 |
| bad-value | 48 | **0** | −48 |
| mostly-empty | 15 | **0** | −15 |
| clipped-text | 8 | **0** | −8 |
| empty-panel | 44 | 21 | −23 |
| overflow | 7 | 3 | −4 |
| sparse-column | 53 | 54 | +1 |
| blank-page | 18 | 18 | 0 |
| js/api-error | 12 | 12 | 0 |
| **total** | **471** | **138** | **−333** |

Routes with any finding: **103 → 33**.

#### What the second pass found

| # | finding | fix |
|---|---|---|
| 20 | `#retention`'s cohort grid used `.tbl-wrap`, a class **defined nowhere in app.css** — so twelve month-columns pushed the panel 60px past its edge and the document 137px past the window | `.tscroll`, which is the class that actually scrolls, and the one every `tableFrom` table already gets |
| 21 | `.kpi .s` carries identifiers like `ecosine:getCompanyEarnings` — no spaces to break at, so it ran 18px past the tile and was clipped | `overflow-wrap:anywhere`; half an endpoint name is not an endpoint name |
| 22 | `over_15km` and `telematics_journeys` are counts of **zero**, rendered as em-dashes. On a column whose neighbours are all measurements, a dash reads "not measured" — the opposite of what a zero means | zero renders as `0`; `absent` never fires on it, deliberately |
| 23 | `Hrs online` on Platform performance records — null on all 300 | `absent`, naming the 9-of-241 measurement |
| 24 | `Avg fare`, `Fare`, `Cost`, `Room`, slot `Fares` still bare | `absent` with the reason each was empty |
| 25 | `V.sources` had **no `alive(gen)` guard** — the longest view in the product, five panels and six fetches, and an abandoned render went on writing into panels the reader had left | guarded after every await, like every other long view |
| 26 | the field-inventory panel is the heaviest read on the page and sat on a bare skeleton | says what it is doing after 1.2s, so a slow answer looks slow rather than broken |

#### Three findings that were the auditor's own fault

Worth recording, because a harness that cries wolf gets ignored:

- **`blank-page` ×18** — `#day/not-a-date`, `#slot/9/99`, `#action/nope/-` and friends render one explanation and nothing else. That is the page *working*. The check now passes when the page explains itself.
- **`js-error` / `api-error` ×12** — the `#segment/<plate>/<at>` address needs both halves from the *same* row, and the substitution took the plate from one row and the timestamp from another. Six findings of the auditor's own making, every pass.
- **`silent-cap` on 10- and 12-row tables** — twelve months and ten categories are far more often complete than a `LIMIT`. Twenty false positives were burying the real caps.

#### One finding that is the *harness's* fault, not the product's

`test/smoke_views.mjs` reports `#sources` — and sometimes `#providers` and
`#settings` — as "still loading after 20s". **The failing set moves between
runs** (3, then 1), and all four pages are clean in isolation at a 20-second
settle with zero findings. `bin/live-ui.mjs` proxies every request to production
through one Node process; 104 routes at roughly six requests each saturate it,
and whichever page is in flight at the tail is the one that reports slow.

`#sources` is genuinely the heaviest page — six fetches including a scan over
every stored raw record — so it is the first to suffer. That is why the slow
panel now says so, and why the missing `alive()` guard was worth fixing on its
own merits. But the smoke failure is the bridge, not the page.

### Pass 7 — 25 Aug 2026, columns that are *mostly* empty

`sparse-column` was the largest remaining category (54), and between "every row"
and "most rows" there is no difference to the reader: **330 dashes under Fares
out of 361 drivers looks exactly as broken as 361 would.**

But the column has to stay — thirty-one people *do* have a fare, and which ones
(the hotel and Yango drivers) is the finding. So the same `absent` sentence a
dead column prints is now printed with the count in front of it:

> **Fares** — 31 of 361 rows carry one; Uber's trip export carries no fare
> column at all, and Uber is most of this fleet's work.

One declaration serves both states. A quarter is the line: above it a column
reads as populated with gaps, which is ordinary; below it the gaps are the
story. A table of fewer than eight rows says nothing at all — one of five is not
a pattern.

| # | finding | fix |
|---|---|---|
| 27 | 18 distinct mostly-empty columns, each a wall of dashes with no explanation | `tableFrom` counts what is filled and prints "N of M rows carry one" plus the reason |
| 28 | `Licence` (220 of 247 empty), `Rain` (28 of 30), `Standing` (37 of 40), and reconciliation's `Tips` / `Salik` / `Cash collected` / `Δ bank − expected` (12 of 13 months each) | each declares why — the money columns share one constant, because four wordings for one absence read as four separate problems |

#### 29 — two database enums in a row of product names

The tier table on `#vehicles` builds its columns from whatever the channels call
their products, and the channels do not agree on a convention. Uber sends
`Comfort` and `Black`; the hotel channel sends `drop_off` and `pick_and_drop`.
The header row read:

```
Electric · UberX · Comfort · Black · pick_and_drop · drop_off
```

Four product names and two database enum values, side by side. `tierLabel()`
touches **only the raw shape** — re-casing `UberX` to `Uberx` would be the same
mistake in the other direction. The same enums reached the `#day` tier legend,
and `#day` and `#slot` were labelling their platform donuts with raw keys rather
than `sourceLabel()`.

### Pass 8 — 25 Aug 2026, the third sweep

| code | pass 1 | pass 3 |
|---|---:|---:|
| page-overflow | 105 | **0** |
| dead-column | 85 | **0** |
| silent-cap | 75 | **0** |
| bad-value | 48 | **0** |
| empty-panel | 44 | **3** |
| blank-page | 18 | **0** |
| mostly-empty | 15 | **0** |
| clipped-text | 8 | **0** |
| overflow | 7 | **0** |
| js-error / api-error | 12 | **0** |
| sparse-column | 53 | 54 |
| stuck-loading | 1 | 1 |
| **total** | **471** | **58** |

Routes with any finding: **103 → 15**. Ten of thirteen categories are at zero.

The 54 remaining `sparse-column` findings are from a pass that ran *before* the
sparse disclosure shipped — every one of those columns now prints "N of M rows
carry one" and the reason. The next sweep measures that.

| # | finding | fix |
|---|---|---|
| 30 | `#vehicle/<plate>/movement` — an empty segment table fell through to `tableFrom`'s default, "No data for this range yet", on a page that has just drawn a map of that vehicle's parking | says what IS held: "5 days of fixes are stored and 44 stationary periods were found — the tracker was reporting; it never saw a run of fixes with the seat occupied" |
| 31 | `/api/live` picked one row per plate with `ORDER BY plate, polled_at DESC`. CABMAN returns the last known position of **every** vehicle on **every** cycle, so all 130 rows in a cycle tie on `polled_at` — and which one Postgres keeps under a tie is arbitrary. The map could show a position older than one already in the table, and the staleness banner would agree with it, because it read the chosen row's own `captured_at` | orders on `captured_at`, the only column that orders *positions*; a fix captured in the future is a tracker whose clock runs ahead rather than a newer position, so those sort last; `polled_at` breaks the remaining ties so the result is deterministic. `test/live_fix.test.mjs`, 10 assertions |

#### The one finding that stays unreproducible

`stuck-loading` on `#driver/<id>/earnings` at 820px — one render out of 312, and
not reproducible standalone in two attempts at a 9-second settle. Same shape as
the `#sources` smoke failure in Pass 6: a single late render in a long run
through a bridge that proxies every request to production. Recorded rather than
"fixed", because there is nothing to fix until it reproduces.

### Pass 9 — 25 Aug 2026, the fourth sweep: zero errors

```
312 page-renders across 3 widths, 13 routes with findings
sparse-column 54
exit code 0
```

**Every error category is at zero.** The auditor exits 0 for the first time —
it returns 1 if any finding is severity `error`, and none is.

What is left is 54 `sparse-column` warnings across 13 routes, and those are the
columns the sparse disclosure was built for. Working through them:

| # | finding | fix |
|---|---|---|
| 32 | the drivers directory's own `Fares` column (330 of 361 empty) never declared `absent` — the one I had added was on a different table | declared; it now reads **"Fares — 72 of 361 rows carry one; Uber's trip export carries no fare column at all, and Uber is most of this fleet's work — the money for these trips is in the weekly statement under Earnings"** |
| 33 | `Km` on the roster pipeline (111 of 113), `Room` on property guests (35 of 40), `Fare` on vehicle trips (391 of 400) and on corporate trips, and every product-tier column on `#vehicles` | each declares why |
| 34 | the auditor flagged a sparse column **even when the table already explained it** — a harness that reports the product doing the right thing is a harness people learn to ignore | `sparse-column` is suppressed when the table's own `.tabsent` line names that column; an unexplained empty column is still reported |

Measured on production, the drivers directory now prints three sentences under
its table where it used to print several hundred em-dashes.

### Where the four sweeps ended up

| code | pass 1 | pass 4 |
|---|---:|---:|
| page-overflow | 105 | **0** |
| dead-column | 85 | **0** |
| silent-cap | 75 | **0** |
| sparse-column | 53 | 54 → disclosed |
| bad-value | 48 | **0** |
| empty-panel | 44 | **0** |
| blank-page | 18 | **0** |
| mostly-empty | 15 | **0** |
| clipped-text | 8 | **0** |
| overflow | 7 | **0** |
| js-error | 6 | **0** |
| api-error | 6 | **0** |
| stuck-loading | 1 | **0** |
| **total** | **471** | **54 warnings, 0 errors** |

### Pass 10 — 25 Aug 2026, the fifth sweep: the last twelve

```
312 page-renders across 3 widths, 3 routes with findings
sparse-column 12 · 0 errors
```

Three routes left, and two of them were the same bug in a third place.

| # | finding | fix |
|---|---|---|
| 35 | `#demand`'s Rain column — **28 of 30 days are zero, not null.** Zero millimetres IS the measurement, and rendering it as an em-dash reads as "not recorded" on a column sitting beside a temperature and a wind speed | `0 mm`, dimmed. The `absent` sentence stays for the case where the *weather feed* is missing — every value null rather than zero — and now says that instead |
| 36 | `#day`'s two Fares columns (drivers and vehicles) never declared `absent` | one shared constant, because both tables have the same answer |
| 37 | `#property/<id>/guests` Room, and a `{ absent: ROOM, absent: ROOM }` duplicate from an over-eager patch | declared once |

**The zero-rendered-as-a-dash bug has now appeared four times** — `over_15km`,
`telematics_journeys`, `fuel_level` and `precipitation`. Each time the pattern
is `value ? render : '—'`, which is correct for a null and wrong for a zero, and
each time the column sat beside other columns that *were* measurements, so the
dash read as "not measured". It is the single most common defect this audit
found, and it is invisible without rendering the page: the API is right, the
formatter is right in isolation, and only the column in context is wrong.

### Pass 11 — 25 Aug 2026, a confident total over an arbitrary subset

Not from the render sweep — from working the money model that the sweep's
`silent-cap` check pointed at.

`/api/earnings/components` returned one row per (driver, category) and kept the
**four hundred largest by absolute value**. Production returned exactly 400
rows, which is what a cap looks like when it is cutting.

Three things compounded:

- The cut was by `|amount|` **across every driver at once**, so a top-level
  component for one driver could survive while its own children were cut, and a
  child of another could survive without its parent.
- `componentTree()` then sums the roots and prints *"the N top-level components
  above net to AED …"* — a fleet total, stated plainly, over whatever fitted.
- And the per-driver granularity **was never used**: `componentTree` folds on
  `(parent, category)` the moment the rows arrive and throws the driver away.

| # | finding | fix |
|---|---|---|
| 38 | a fleet payout breakdown computed over the 400 largest rows, with parents and children cut independently of each other | grouped by `(category, parent, currency)` in SQL — exact, no cap needed, ~20 rows instead of 400 |
| 39 | the fold destroyed the one thing the aggregation could have added | the endpoint returns `drivers` per component, and the table shows it: a deduction everybody carries and one that applies to three drivers are different findings, and the amount alone cannot tell them apart |

Guarded by `test/components.test.mjs` (12 assertions) against a fixture of 500
drivers × 2 components — 1,000 rows, which the old cap would have cut in half
and split parents from children.

### Pass 12 — 25 Aug 2026, the sixth sweep: clean

```
312 page-renders across 3 widths, 0 routes with findings
exit code 0
```

**471 findings across 103 routes → 0.**

### Pass 13 — the caps that were actually cutting

A LIMIT is not a bug. A LIMIT that is *biting* and says nothing is, because the
reader takes the last row as the last one there is — and any page that
aggregates the list then prints a fleet figure over whatever happened to fit.

That question cannot be answered from the source: `LIMIT 600` looks identical
whether the table holds four hundred rows or four thousand. The first draft of
this check was a source regex and it flagged **twenty handlers, seventeen of
them `LIMIT 1` lookups** — the third time in this audit a static check has cried
wolf, and the same lesson each time.

So `bin/cap-audit.mjs` asks the database instead. Measured against production:

```
45 handlers carry a LIMIT above 1
 7 are at their cap
 0 silently
```

| # | finding | fix |
|---|---|---|
| 40 | `/api/product/by-vehicle` returned exactly 600 rows, a bare array. The front end pivots these into one row per plate and computes the fleet's concentration sentence — *"the top N vehicles take X% of the work"* — over **every** plate, not the thirty it lists. Cutting the input made that sentence wrong in the direction that flatters the fleet | no LIMIT at all: (plate, product) pairs on a 140-vehicle fleet cannot exceed a few hundred, so the cap saved nothing and cost the tail |
| 41 | `/api/map/days` returned exactly 400 and **disclosed it on every row** — `total`, `shown`, `truncated` — and the day picker ignored all three. A vehicle whose days fell past the cap showed a short menu, or none, with nothing to distinguish that from a car that was never tracked | the picker reads them: *"the picker holds the 400 newest days across the fleet of 463 — narrow the range to reach older ones"* |
| 42 | three more endpoints were at their cap and already disclosing it (`corporate/guests`, `drivers/performance`, `settlement/cash-exposure`) — false positives of a probe that looked for a key literally named `total` | none needed; recorded so the next probe does not chase them |

`bin/cap-audit.mjs` joins the other four harnesses. Run it after any change that
adds a LIMIT.

## Where the audit ended

| harness | result |
|---|---|
| `bin/render-audit.mjs` | 312 renders, **0 findings** |
| `bin/cap-audit.mjs` | 45 capped handlers, **0 silent** |
| `npm test` | 69 files, **2,240 assertions, 0 failing** |
| `test/smoke_views.mjs` | 104 routes render against production |

Forty-two findings, every one logged above with what was measured, what was
changed, and why.

## The second question: does the page show the numbers it was given?

The render sweep passed 312 renders clean — and Reconciliation was still hiding
seven months of bank payouts totalling **AED 2.1M**. Nothing was wrong with the
render. The figures were fetched, they were rendered, and they were off the
right-hand edge of a table whose identity column had scrolled off the left.

That is a whole class of defect the render audit cannot see, and it is there
because of a decision *in* the render audit: `.tscroll` is allowed to scroll, so
its overflow check exempts it. The exemption hid this.

### Pass 14 — the layout that made correct numbers meaningless

| # | finding | fix |
|---|---|---|
| 43 | a wide table's FIRST column scrolled away with the numbers. Reconciliation showed thirteen rows of money with no month against any of them; Drivers showed distances and payouts with nobody's name in sight | the identity column is `position:sticky` — one DOM and one row height, rather than a second frozen table that drifts out of step |
| 44 | the absence notes were appended INSIDE the scroller, so on a phone the reader met a sentence beginning halfway through — *"rows carry one; the ledger only carries…"* — with its subject off the left edge | they sit outside it at panel width; `tableFrom` still returns one element, because two hundred call sites do `body.append(tableFrom(...))` |
| 45 | four columns sharing one reason printed it four times, which reads as four separate faults | grouped by reason with the columns named in front; the "N of M rows carry one" count is stated only when the reason covers exactly one column |
| 46 | **the reason itself was wrong** — "the ledger only carries money from 6 February 2026" is true of the BANK side and false for the four columns it sat under | measured: bank payouts 6 Feb → 30 Aug 2026 (206 days, AED 2,105,263); earnings components **August only**, zero rows Feb–Jul. The on-trip figures start in August and the bank column beside them starts in February |

**Verified on production**, not inferred: all seventeen deployed JS/CSS files
are byte-identical to the local tree, so a bridge render *is* the deployed site.
Chromium cannot reach the DigitalOcean host directly in this environment
(`bin/live-ui.mjs` records why), and the byte comparison is what closes that gap.

### `bin/numbers-audit.mjs`

Captures every `/api/` response a page fetches, walks the JSON for money and
counts, and checks the figures reached the screen. It flags a value only when
**all** of these hold:

1. the payload row carries an identity (a plate, a person, a month),
2. a table on the page is showing a row whose **first cell** is that identity,
3. that table has a column for the field — not a *derived* one,
4. and the value appears nowhere on the page, in any cell or chart label.

Every one of those four gates exists because the version without it was wrong:

| the check without it reported | why it was wrong |
|---|---|
| 196 of 197 figures missing on Drivers | the normaliser split `3,387` into `3 387` and matched neither |
| 267 of 302 missing on `#unit` | the page fetches the asset ledger for a tab it is not showing |
| `fix_age_min` and a tier's km missing | not every field in a payload is meant to be a column |
| six figures missing on `#revenue` | a platform name is not unique — `uber` has a row per fleet and per month |
| four more on `#revenue` | the top-level payout components are drawn as a **chart**, and a chart label is shown |
| `Alerts /100km should be 1507` | the column is a rate and the field is a count |
| `Bakht Zada Sharif · Money in should be 7898` | his name was in the **Held by** column of a *vehicle* row |

Stated plainly: the numbers audit has so far found **one** real defect — the
reconciliation one — and everything after it was tuning out false positives. A
harness that cries wolf gets switched off, so each gate is written down with the
finding that forced it.

### Pass 15 — the numbers sweep across all 104 routes

```
104 routes at 412px, 4 with findings
```

Three were the matcher, one was real.

#### 47 — a fifth of every pickup, dropped without a word

`#corridors` filters `(unrecorded)` out of its origins chart, which is right for
a chart: an unnamed bucket is not a place, and drawing it would say the fleet's
busiest pickup point is nowhere. On the live fleet that bucket is:

```
unrecorded pickups   1,915   22.6% of every pickup in the window
named pickups        6,553   across 59 areas
busiest named area   Al Garhoud, 1,696
```

**The dropped bucket is larger than the busiest area actually drawn.** And
removing it silently moves every share on the page: "Busiest pickup area — X% of
every addressed pickup" and "Top 5 areas" both divide by the named total, so
each percentage is overstated against the work that really happened.

It is still out of the chart, and it is now a KPI — *Pickups with no area:
1,915, 22.6% of every pickup* — toned as a warning when it exceeds the busiest
named area, with a line under the chart saying every share on the page is over
the addressed pickups only.

#### The three that were the matcher

| reported | why it was wrong |
|---|---|
| `(unrecorded) · Trips should be 1915` on the corridors *table* | the figure is from the `origins` list; the table renders `corridors`. Two lists, one identity string. The page-wide gate caught that it was nowhere at all — which is how the real finding above surfaced |
| `hotel · Priced should be 11595` | the tokeniser dropped two-letter words, so `priced_km` and `priced` looked identical. The column holds a count of bookings; the field is kilometres |
| `On trip should be 11762` | `on_trip_s` is seconds and the column prints hours off `on_trip_min`. The row carries both, and the page may render whichever reads better |

#### One known residual

`#driver/<id>/earnings` reports `uber · Trips should be 3294` from
`/api/driver/profile`. That is the driver's **lifetime** Uber trips; the column
holds trips **in a payout period**. Same identity, same column name, different
scope — and no generic rule separates them without knowing what each page means.
Recorded rather than suppressed, so the next reader knows it has been looked at.


## 2026-08-25 — the pinned column named nobody

A phone renders the drivers directory at 412px. The table is fourteen columns
wide, so it scrolls sideways inside `.tscroll`, and `app.css` pins the first
column so the reader keeps hold of which row they are reading.

Four tables led with a row number. On a phone that froze `1, 2, 3, 4 …` on
screen while the person each row is about scrolled away behind three narrow
columns — every figure visible, none of them attachable to anybody. It is the
defect behind *"drivers are not showing fares either. what did you audit?"*:
the fares were rendered, four columns to the right of a pinned row counter.

| Page | Table | Was pinned | Now pinned |
|---|---|---|---|
| `#drivers` | All drivers | `#` | Driver |
| `#overview` | Top drivers | `#` | Driver |
| `#top-performers`, `#low-performers` | Ranked highest / lowest | `#` | Driver |
| `#settings` | Requested runs | Job id | What ran |

The rank did not disappear — it moved inside the identity cell as
`<span class="rk">`. A rank is a property of the row's POSITION, and it was
costing the width of the one column that survives a scroll to say something a
reader can count.

Two things had to be true for that to be safe:

- **The rank must come from the row, not from `indexOf()`.** `tableFrom`
  re-orders the array it is handed IN PLACE on every sort, and the drivers
  directory hands it a *filtered copy* when the search box has text in it. A
  number derived from a position in that array renumbers itself 1..n on every
  sort and every keystroke. `_rank` is stamped once, on the order the endpoint
  returned, so "47th busiest of 361" stays attached to the person.
- **`.rk` needs a `min-width`.** Without it ranks 1 and 12 push their names to
  different columns and the list stops reading as a list.

`test/pinned_identity.test.mjs` (37 assertions) holds both rules against the
source, plus the sticky-column rule they exist for. Verified at 390px against
production through `bin/live-ui.mjs`: all four now pin a name.

### The harness was reading two answers at once

`bin/numbers-audit.mjs` reported eight drivers on `#unit/drivers` whose money
was "unshown". It was not. `data.js` is stale-while-revalidate: a warm cache
means one page load produces TWO responses for the same endpoint. The held copy
said Bakht Zada Sharif earned 7,898 and the fresh one 7,911; the page painted
the held figure, the revalidation came back changed, and the page redrew with
7,911 — working exactly as designed. The audit had walked both bodies and was
looking for a number that had been correct for about a second.

The audit now keeps only the LAST body per URL, because that is the one the
reader ends up looking at. Without it, this harness reports the product as
broken every time a cache warms up.

## 2026-08-25 — the identity card was a window in disguise

`/api/driver/profile` answers with two spans and the card was reading the wrong
one. Measured on one driver:

| | days=7 | days=30 | days=365 |
|---|---|---|---|
| `span.trips` | 54 | 266 | 3,280 |
| `span.first_trip` | 19 Aug 2026 | 27 Jul 2026 | 27 Aug 2025 |
| `accounts[0].trips` | 3,295 | 3,295 | 3,295 |
| `accounts[0].first_trip` | 24 Aug 2025 | 24 Aug 2025 | 24 Aug 2025 |

The card printed `span.first_trip` under the heading **First seen**. A driver
who had been on Uber since August 2025 was introduced as first seen in July
2026, and moving the range selector changed the date they were hired.

Now the two are separated and both drawn. **First trip**, **Last trip** and
**Trips … ever** come from the account record, which does not move.
**In this window** carries what the range selector governs — trips, days
worked, cars held — and names it.

Three figures were in the payload and drawn nowhere at all: lifetime trips,
days worked, cars held. Every tab below a driver card is a *slice* of that
person, and none of those slices meant anything without the whole to divide by.

The same shape on `#vehicle`: `span.drivers` was the only member of `span` on
screen, as a bare **Drivers 3** that reads as everyone who has ever held the
car. At 7 days it is 87 trips and 47 telematics journeys; at 365 it is 3,987
and 986. The vehicle payload has no lifetime source, so *everything* from
`span` is windowed and the card now says so — including the telematics journey
count, which is the only place on the page the twin feed is quantified.

On `#driver/<id>/earnings` the payout table now says what fraction of the
person's work the statements describe: **219 of 3,295 trips — 6.6%**. Uber's
earner-payments surface answers for the current payment period and returns an
empty list for every older window, so the rest is not unpaid, it is
unrecoverable. Without the fraction the table read as "this is what they
earned" instead of "this is what we can see of what they earned".

### The check that holds it

`bin/numbers-audit.mjs` gained **window-drift**: each entity route is loaded at
7 days, at 365, and at 7 again. The repeat matters — this is a live fleet, and a
two-load comparison reported `Trips: 3,295 at 7d, 3,296 at 365d` for a driver
who completed one trip during the fifteen seconds between the loads. Comparing
7d against 7d separates what MOVED from what the window CHANGED: only a fact
that held still across the identical pair and differs at 365 is windowed.

Verified it can fail: relabelling **In this window** to **Recent** makes it
report `"55 trips over 7 days in 3 cars" at 7d, "3,281 trips over 261 days in 6
cars" at 365d`. Restored, it is silent.

## 2026-08-25 — three filter controls that governed nothing

Every view either shows the date-range control or hides it, and `data.js` says
which. That list is a *claim* about the endpoints behind each page, and nothing
checked it. `bin/page-audit.mjs` now does, by comparing what each endpoint
answered at 7 days against 365.

Getting the check honest took two guards. The audit appends `from`/`to` to
everything it calls, so at first eight views looked like they had a hidden
window — and seven of them reach their endpoints through bare `api()` and send
no window at all. Only calls made through `q()`/`qAll()` carry the reader's
window, so only those are counted, and a call that passes its own `from`/`to`
(`#performer` picking its Monday-to-Sunday week) is windowed by the page rather
than by the selector. The second guard: an endpoint empty in *both* windows is
skipped. `/api/analyst/findings` returns every count at zero because no analyst
run has ever happened on this fleet — identical at 7 and at 365 says it has no
data, not that it ignores the window.

Eight findings became three, and all three were real:

| Page | What its endpoints take | Fix |
|---|---|---|
| `#causes` | `/api/trend/monthly`, `/api/breaks`, `/api/events` — whole record by construction | range hidden (`NO_RANGE`) |
| `#map` | `/api/live` takes nothing, `/api/map/days` takes a plate | all three hidden (`NO_FILTER`) |
| `#segment` | `/api/segment` takes a plate and an instant | all three hidden (`NO_FILTER`) |

A control that governs nothing is worse than a missing one: the reader moves it
from 30 days to a year, every number stays where it was, and concludes the fleet
did nothing in the other eleven months. It also rides along into every link
leaving the page.

### And a chip the server was already waiting for

`#causes` was the opposite failure. Both `/api/trend/monthly` and `/api/breaks`
bind `fleet` and `platform` — the handlers say so in their own comments, having
been fixed for exactly this — and the page called them through bare `api()`,
sending neither. So on a two-fleet operator, the page whose subject is *why the
numbers moved* described both businesses under one fleet's heading, and the chip
above it did nothing.

New `qChan()` in `data.js` sends the channel filters and no window, which is
what a whole-record page that is still one fleet's needs. Verified against
production: all fleets 237,778 trips; egari 69,585; ecosine 168,193 — which add
up exactly.

`test/warm.test.mjs` learned about `qChan`: with no chip set it produces the
bare path with no query string, so it counts as a bare call and
`/api/trend/monthly` keeps its warm key.

## 2026-08-25 — fields the API sent and no page drew

A probe over every endpoint the UI calls, comparing the field names in each
live payload against the names anywhere in `api/public`. Most hits were derived
values under another name; these were real.

**`/api/revenue` → `silent_platforms`.** The "Channels whose money is not
collected" panel is built from `d.platforms` filtered to `bookings > 0`, and the
endpoint returns a row only for a channel that *has* rows. So bolt — configured
on both fleets, `503 NOT_AUTHORIZED` on the ecosine roster and an invalid egari
token — was absent from the money page entirely. A reader saw three channels and
concluded the fleet has three. New panel, with the collector's own error text
and a link to Data sources.

**`/api/live` → `poll_age_min`, and the silent count.** Fix age and poll age
answer different questions and only one was on screen. A fix two weeks old under
a poll one minute old means the provider is still listing the vehicle and
handing back the same ancient reading — the exact failure `api/server.js`'s
freshness query was rewritten to expose, because `polled_at` satisfies a dormant
vehicle forever. Both old means we stopped asking. One is the fleet's problem
and one is ours. New **Last polled** column, and a **Silent over a day** tile:
**23 of 130, the quietest dark for 860 days** — matching the `silent_vehicles`
count the API has returned since that query was written, which the server's own
comment says exists "so a page can say which vehicles have gone quiet instead of
quietly dropping them". No page ever read it.

**`/api/platforms` → `window_bookings`.** The page called it through bare
`api()`. The endpoint is explicit about what that means: `windowed` comes back
false and `window_bookings` is the *open* window, identical to all-time — "a
page that drew it as this month would be wrong". So the range selector above the
table governed nothing visible, and the donut beside it (always the window)
could not be reconciled with the table (always all-time). Now fetched with
`qAll` — the window, without the channel chips, so the table stays an inventory
of every channel — and the new column is guarded on `windowed`. Uber/Ecosine:
166,814 all time, 7,571 in thirty days, 2,080 in seven. `/api/platforms` moved
from the warmer's bare list to its windowed one; `test/warm.test.mjs` caught
that in the same run.

**`/api/compare` → the completion split**, and a pluralisation bug. The tile row
read *"6 starteds"* — `countOf` pluralises a noun and "started" is a verb. And
the biggest relative move on the page was not on it: over the two days this was
written bookings moved 1% and cancellations 23%, and only the 1% was above the
fold. Completed and Cancelled are now tiles.

**`/api/segments` → `clock_skew`.** A tracker whose clock disagrees with wall
time cannot be matched against bookings, so the reconciler refuses to judge
those segments — correctly, and invisibly. This is the same shape as the bug
that made the Unauthorized page report zero for the life of the project: a guard
that fires, suppresses a verdict, and says nothing. It reads zero on this fleet
today, which is exactly when to wire it up.

**`/api/retention` → the other half of tenure**, and **`/api/corporate/guests` →
`distinct_rooms`** as the denominator for "21 rooms seen more than once".

## 2026-08-25 — "drivers are not showing fares either"

They were not, they cannot, and nothing on the page said so.

`bin/render-audit.mjs` reported 51 sparse columns — a Fares column empty in 330
of 361 rows on `#drivers`, 251 of 280 on `#roster`, 391 of 400 on a vehicle's
trips. Two separate faults were behind that number.

**The harness had gone blind.** `tableFrom` prints a `.tabsent` line under any
table whose columns declared why they can be empty, and the render audit looked
for it inside `.tscroll`. An earlier fix moved those notes OUT of the scroller —
a note is prose and has no business being as wide as a fourteen-column table —
into a `.tblock` wrapper, so the note became a *sibling* of `.tscroll`. The
audit found nothing and flagged columns that were explaining themselves one line
below the table, including all four reconciliation money columns, which share a
single sentence. It now looks in the block, then the panel, then the scroller.

**Five Fares columns genuinely had no explanation** — on `#day`, `#slot`,
`#vehicle`, and the platform breakdown. The sentence existed: `UBER_FARE` in
`driver.js`, used by four tables there while nine tables in five other files
rendered the same column silently. It moved to `ui.js` with `UBER_HOURS` and
`NO_DURATION`. A sentence that lives in one view is a sentence the other views
do not say.

## 2026-08-25 — the empty string is not a licence plate

`normPlate` returned `''` for anything that normalised away, so `trip.plate`
recorded "no vehicle" two ways and every guard downstream was written for one of
them. Over a year, 47 of 150 people on `/api/drivers/cross-platform` carried a
blank in their plate list. `array_agg(DISTINCT …)` sorts ascending, so `''`
sorted **first** and always took one of the three slots the query keeps — "the
three cars they drove" was two cars and a blank. `count(DISTINCT plate)` counted
it as a vehicle; `mode() WITHIN GROUP` could return it as the car somebody
mostly drives. `/api/kpis` guarded with `AND n.plate <> ''` and thirty other
aggregates did not, so two endpoints answering the same question about the same
day could disagree by one — each looking right on its own page.

Fixed at the one function all seven collectors pass a plate through, not at the
thirty aggregates that consume it. `sql/schema_v32.sql` nulls the history and
adds `CHECK (plate <> '')`. FMS's two synthetic `external_id`s coalesce to `''`
so their bytes stay identical and stored journeys are not re-inserted.

Verified on production after deploy: 47 rows with a blank → **0**. Wisal
Muhammad now reads two cars, not three.

The first version of the regression test demanded the guard at all thirty call
sites. That is the rule `trip_norm`'s own comment argues against — "a rule
applied in fifty places is applied in forty-nine" — so it tests the two things
that make the guards unnecessary instead.

## 2026-08-26 — one caption dragged the whole page sideways

`bin/render-audit.mjs` reported `page-overflow` on `#drivers`: **body 625px
inside a 412px window**. One rule:

```css
.toolbar .cap{margin:0;white-space:nowrap}
```

The summary beside the search box is short on a laptop. On this fleet it is
*"361 of 361 drivers · 117 drove in this window · 184 did not · 60 never have ·
77 with no real licence date on file"* — 607px of unbreakable text, clipped by
nothing. So the drivers view scrolled 213px sideways on every phone, on the page
the user reported fares missing from. Kept above 761px, dropped below, with
`min-width:0` for the other half of the mechanism — a flex item defaults to
`min-width:auto`, "never narrower than my content".

Measured after: body 625 → **412**, zero overflowing elements.

### Two harness findings that were about the harness

**`stuck-loading` on `#sources`.** A skeleton after one settle is a page that
has not answered *yet*. `/api/coverage` is the twenty-second query its own
warmer comment describes, and the panel fills at about eleven seconds — the
audit waited 4.5. It now gives a page one more settle and reports `slow-panel`
if the second wait fills it, which is worth knowing without being a failure.

**51 `js-error` lines, every one `ERR_CONNECTION_RESET`.** `bin/live-ui.mjs`
now retries a *thrown* upstream fetch (a non-2xx still passes straight through —
that is the answer). A page cannot retry; it has already rendered its error box.

Findings at 412px after both: `sparse-column` 51 → **1**, and that one — the
`Detail` column on `#settings`, blank for every run that succeeded — now says
so.

## 2026-08-26 — the cut a database audit cannot see

`bin/cap-audit.mjs` asks the database whether a handler's `LIMIT` is biting, and
it reports zero silent caps. It cannot see this class at all: a page that
receives every row and renders `rows.slice(0, 30)`.

New `bin/slice-audit.mjs` reads every `.slice(0, N)` handed to `tableFrom` and
looks for a disclosure near it. Seventeen tables cut a list; two said nothing:

- **`#drivers` cross-platform** — the endpoint sends the 150 busiest people, the
  table shows the 15 busiest multi-channel ones, and the caption named neither.
  A reader counting fifteen rows was reading a sentence about a hundred and
  fifty.
- **`#vehicle/<plate>/drivers`** — 120 custody days with no caption at all. On a
  car with a year of history that is four months silently missing from the
  bottom of the list.

Calibrating the check took one adjustment worth recording. A caption is appended
"right after" its table — on the far side of the column list, and a column list
is as long as the table is wide. The cross-platform table is nine columns with
four multi-line renders, putting the slice 34 lines from its sentence; at a
26-line window the check reported a table that discloses. Sixty is still local
enough that it cannot reach the next panel.

And `#finance`: `/api/earnings/tips` has `HAVING sum(net_fare) >= 300`, so seven
drivers never reach the page. The endpoint returns `fare_floor`, `excluded_n`
and `total` so the page can say so — its own comment asks for the sentence — and
the page hardcoded 300 again and counted the *received* rows below it. That
count is always zero, because the server already removed them, so the branch
explaining a short list could never fire. One filter, applied twice, disclosed
at neither end.

## 2026-08-26 — forty-nine broken pages that were map tiles

The render audit's last standing finding was `js-error 49`, every one reading
`Failed to load resource: net::ERR_CONNECTION_RESET`. Chromium's console line
for a dead request names nothing, so fifty of them said "fifty pages are
broken" and gave no way to find out what broke.

Listening to `requestfailed` as well as to the console gives the URL, and the
answer was immediate: **every one was an OpenStreetMap tile.** Chromium in this
sandbox cannot reach a host that is not 127.0.0.1, and OSM's tile servers fail
with `ERR_CONNECTION_RESET` rather than any of the proxy errors already in the
noise filter. They load perfectly in a reader's browser. Suppressed by HOST
rather than by error code, so a reset talking to the app itself is still a
finding — and the unnamed console duplicate is dropped, because every request
failure is now recorded with its URL and the bare line can only add something
unactionable.

**The `#segment` 404 was the audit's own.** `subSegment` writes the real
(plate, `started_at`) pair into the route and `sub1` then replaces date tokens
*anywhere* in the string — including inside the timestamp it had just written.
`SUB` maps `2026-08-25` to today, so a segment that began at
`2026-08-25T19:58:57.077Z` was requested at `…08-26T19:58:57.077Z` and the API
answered, correctly, "no segment starts at that instant for that plate". The
comment explaining the pair substitution described an order that defeats it.
`subSegment` replaces the whole route, so running it *last* makes it immune.

**`stuck-loading` on `#sources` was two panels and one invisible sentence.**
`#sources` had already hand-rolled the fix for its field inventory — a
`setTimeout` swapping in an explanation after 1.2s — and set `.skel` without any
class giving the box a height, so the sentence went into a 13px shimmer bar
where nobody could read it. That moved into `loading(host, message)`: the plain
bar goes up first (a warm load must not flash a paragraph), the sentence
replaces it only if the wait continues, and a panel that filled in the meantime
is not overwritten by its own loading state. `test/slow_skeleton.test.mjs`
holds all three in a real browser.

Findings at 412px across all 104 routes: **0**.

## 2026-08-26 — a photograph we do not host

The last js-error in the sweep was a vehicle photograph:
`tb-static.uber.com/prod/vehicles-importer/…/han-ev/….png`. Same shape as the
map tiles — an external host this sandbox cannot reach and a reader's browser
can — so it joins them in the noise filter.

The product bug underneath it is real, though. That `<img>` had no error
handler, and `tb-static.uber.com` is a host ad blockers block as a matter of
course. A failed image renders as a broken-image icon with the plate beside it,
which reads as a broken page rather than as a picture we do not have. It now
replaces itself: *"The photograph for this vehicle is served by Uber and could
not be loaded. Nothing else on this page depends on it."*

Two details decided whether that worked at all. The handler has to be attached
**before** `src` — a cached failure can dispatch `error` before the next
statement runs — and `loading="lazy"` had to go, because it defers the request
until the image scrolls into view and this panel is below the fold. Either one
leaves the broken-image icon in place.

Findings across all 104 routes at 412px: **1 js-error (this), 2 slow-panel** —
and slow-panel is the honest report the harness gained this pass, not a fault.

## 2026-08-26 — a link that promised a year and delivered a month

New `bin/link-audit.mjs` walks every route and reads every internal `href` for
the shapes a hash router builds by accident: a doubled `?` or `#`, a
stringified `undefined` or `null`, a doubled slash, `[object Object]`. A
malformed hash does not fail — it goes somewhere plausible and wrong.

One route had one. `#sources` linked to Collection gaps as
`#coverage?days=365#src-fms`: a query, then an anchor. `parseHash` splits the
hash on its **first** `?` and hands the rest to `URLSearchParams`, so `days`
came out as the string `"365#src-fms"`, failed the `[7,30,90,180,365]` check,
and fell back to thirty. The link said *over the whole record* and opened one
month of it — on the page whose entire subject is what is missing from the
record, where a month-shaped gap and a year-shaped gap are different findings.

Now `#coverage?days=365&at=src-fms`: one hash, one query, `days` parses, and
the page still scrolls to the source you came to look at. The old shape is
still read, so a bookmark from before this fix lands in the right place.

Worth recording because it nearly shipped: the first version of the fix named
its local `const q`, which is the query helper imported at the top of
`coverage.js`. Every earlier use of `q` in that function fell into the temporal
dead zone and the whole view rendered "Cannot access 'q' before
initialization". Caught by rendering the page rather than by reading the diff.

**All 104 routes now report zero on the numbers sweep**, and zero at 412px on
the render sweep apart from two `slow-panel` notices, which are the honest
report this pass added rather than faults.

## 2026-08-26 — the three-width sweep

Everything above was measured at 412px, where the reported bugs were. Running
all three widths found two more, both of the same kind: a number the page
showed incompletely and did not say so.

**`#compare`'s Distance tile clipped at 1500px.** `KPI_ONE_LINE` decides when a
value wraps instead of running off the card, and it was 14. The tile read
`44 vs 6,454 km` — fourteen characters exactly, so `> 14` was false, so nowrap,
so five pixels of the number lived outside an `overflow:hidden` card. Not even
an ellipsis to say it was incomplete.

A threshold tuned to the character fails on the next character, and it fails
*invisibly* — the tile looks like a tile and the number in it is wrong. Twelve
now, with margin. `.long` is not a punishment: it permits wrapping and drops the
font a step, and `white-space:normal` breaks only where it must, so a value that
fits still occupies one line. Everything the nowrap rule was written for
("AED 257,122", eleven) stays under the threshold.

**`#drivers` leaderboard cards** clipped a name to 133px of 247 with an ellipsis
and no `title`, so "Mohammed Selim Shafiqur Rahman" was unrecoverable without
opening the card. It carries its own name as a title now.

The rest of what the three widths reported is honest: six `slow-panel` notices,
which is the report this pass added rather than a fault, and one
`stuck-loading` on `#sources` at 1180px — `/api/coverage` cold, which is twenty
seconds of real work and now says so on its own skeleton.

### The pass, closed

Re-run after those two fixes, against production, with the deployed assets
byte-identical to the working tree:

```
312 page-renders across 3 widths, 0 routes with findings
```

| harness | result |
|---|---|
| `bin/numbers-audit.mjs` | 0 findings across 104 routes |
| `bin/render-audit.mjs` | 0 findings across 312 page-renders |
| `bin/live-audit.mjs` | 52 / 52 invariants |
| `bin/page-audit.mjs` | 785 calls over 5 windows, 0 failing |
| `bin/cap-audit.mjs` | 45 handlers, 7 at their cap, 0 silently |
| `bin/slice-audit.mjs` | 17 cut lists, 0 undisclosed |
| `bin/link-audit.mjs` | 104 routes, 0 malformed links |
| `npm test` | 72 files, 2,301 assertions |

One finding is deliberately left standing. `page-audit` reports that `#segments`
offers a range control whose endpoint does not move between 7 and 365 days, and
that is true: CABMAN's seat sensor has a few days of history, so however wide
the window those are the same segments. The page says so in its own caption.
Hiding the control would be wrong — it starts working the day that history
accumulates, and a control removed for today's data is a control nobody puts
back.

Two data limits remain, and each now says so on the page it affects: Uber's
earner-payments surface serves only the CURRENT payment period, so
reconciliation's statement side is August alone; and Bolt is configured on both
fleets and refused at the door, which was invisible on the money page and now
has a panel carrying the collector's own error text.

## 2026-09-17 — the two new Finance panels, at both widths

Payouts (`#payouts`) gained two panels: **Uber's wire against our own figure**
and **What we have not asked Uber about**. Rendered against `mockapi.mjs`
through Chromium at 1440 and 390, the widths this file has used since the
three-width sweep.

**What the pass found, and what was done.**

| finding | width | what was done |
|---|---|---|
| The difference is the column the panel exists for and it sat at the right-hand edge behind three columns nobody came for | 390 | `Asked live` and `Against the opening balance` are declared `absent`, so `tableFrom` drops a column that is empty in every row and prints its sentence under the table instead. On today's data every row's `checked_at` is null, so the column removes itself and Difference stays on screen. |
| `Against the opening balance` was computed by the route and rendered nowhere | both | Added as a column. It is deliberately NOT given the good/bad colouring Difference carries — a non-zero gap there is not known to be a fault, which is the whole point of the retraction it descends from. |
| Bolt's row states its absence twice, once in Our figure and once in Difference | 1440 | Left as it is. Each cell answering for itself is the rule the rest of this product follows, and a reader scanning the Difference column alone must not find a blank. |
| The unasked-days band asserted "Nobody has asked Uber about N days" | both | Corrected. A day the limiter refused also leaves no row, so the page now says it holds no statement and names both ways that happens. See COVERAGE traps. |

**Not re-shot after the last two changes.** The screenshots behind this entry
predate the `Against the opening balance` column and the corrected unasked-days
sentence. Both are asserted by `test/payout_page_reconcile.test.mjs` — including
against the RENDERED text, not just the source — but neither has been looked at
by eye at 390. That is owed on the production pass after the deploy, and it is
recorded here rather than left as a gap somebody else would have to find.

## Payouts, whole-record — 2026-09-17

**Reproduce:** `PORT=8099 node mockapi.mjs`, then Chromium at
`http://localhost:8099/#payouts` with `executablePath: '/opt/pw-browsers/chromium'`.
The mock's fixture declares `scope: 'window'` on purpose; to see the other
branch, rewrite the field in flight with `page.route()` —
`fulfill({ status, contentType, body: JSON.stringify(j) })`, **not**
`fulfill({ response, json })`, which serves the original body.

1440 × full page, both branches, no JS errors either way.

| what | before | after |
|---|---|---|
| range selector above the page | "This month" | **gone** — `payouts` on `NO_RANGE` |
| platform / fleet chips | present | present, unchanged |
| headline tile | `6 transfers on 2 dates in this window` | `… on record` |
| "the record starts" subtitle | `regardless of the window above` | `and this page covers all of it` |
| coverage table column | `In this window` | `On record` |
| unchecked heading | `N days nobody has asked about` | `N days with no statement stored` |
| unchecked list | every day in the window | 90 newest, **count unchanged**, cut named under the chips |

Owed on the next production pass: the same two shots at phone width, which the
previous payout pass also left outstanding.

### Same page, on production — 2026-09-17, deployment `9013a361`

`node bin/prod-mirror.mjs`, Chromium at `http://localhost:8200/#payouts`,
1440 px and 430 px, full page.

| | before the window came off | after |
|---|---|---|
| headline | `AED 319,015 · 6 transfers on 2 dates` | `AED 5,285,462 · 235 transfers on 91 dates on record` |
| notes under the reconcile table | 58, **50 of them identical** | 11, none repeated |
| page height | 10,125 px | 6,819 px |
| `"in this window"` on screen | — | **0**, against `"on record"` 7 (wide) / 9 (phone) |
| JS errors | — | none, either width |

Phone width shot at the same time, which the previous payout pass owed and did
not take.

## Payouts on a phone — 2026-09-18

**Reproduce:** `PORT=8099 node mockapi.mjs`, Chromium at 390×844 on
`http://localhost:8099/#payouts`. `test/payout_mobile.test.mjs` runs the same
pass with assertions instead of eyes, at 390px and again at 1280px.

Asked for in eight words — *"that specific page should have a mobile view"* —
and it did not have one. Measured at 390px before:

| | columns | table width | the window it sat in |
|---|---|---|---|
| Uber's wire against our own figure | 9 | 1,172px | 312px |
| the provider's own books, day by day | 10 | 1,007px | 312px |
| every transfer, by the date it arrived | 6 | 668px | 312px |
| what each platform publishes | 5 | 637px | 312px |

plus **document scrollWidth 413 against a 390 viewport** (the whole page slid
sideways), 724 table rows, and 10.1px as the smallest type on screen.

| | before | after |
|---|---|---|
| document scrollWidth at 390px | **413** | **390** — no sideways scroll |
| the four tables | squeezed, scrolled sideways | one card per row, each field under its own heading |
| rows rendered | 724 | 46, with three named fold buttons holding the rest |
| card height | — | one line per field; measured 298–470px under the stacked layout that preceded it |
| the 91-bar chart | 312px wide, 3.4px a bar | keeps its bar width, scrolls inside the panel, and says so |
| cells spilling out of their box | — | 0, asserted |

**Four layouts, three of them wrong, and only the browser could tell.** Flex
with bare content: a cell's content is an anonymous flex item, which cannot be
given `min-width:0`, so ten cells stuck out by up to 76px and the document went
to 419px. A two-track grid: the label track takes its max-content and "AGAINST
THE OPENING BALANCE" is most of a phone — 448px, worse. Label above value:
no overflow, and a line per field — cards 298–470px each and the page
**26,559px measured on production**, which is the version that shipped for
about an hour. What works is flex with the value in its own `<span>`: a real
flex item shrinks and wraps inside its own side, a short label keeps its value
beside it, a long one pushes it to the next line.

Desktop is unchanged and asserted to be: at 1280px the rows are `table-row`
again, the headings are back, the chart fills the panel and the
narrow-screen caption is not printed.

**PROVEN ON PRODUCTION 2026-09-18, deployment `22ee6ad8`**, through
`bin/prod-mirror.mjs`:

```
phone  390px: doc=390/390   height=21,008  visible rows 49  row display block
wide  1440px: doc=1440/1440 height= 7,270  visible rows 49  row display table-row
five fold buttons, no JS errors at either width
```

Two rounds were needed and the first one is the reason this table exists: the
stacked layout deployed clean at 390px and measured **26,559px**, worse than
the 10,611px it replaced. Only a render against production said so — the mock's
four payouts cannot show what 303 does.

One more thing that only a card could show: `td.v-good` and its siblings carry
their verdict as `inset 2px 0 0`, a rule on the column edge. In a table every
cell in the column shares that edge; in a card it is one marked field among
eight and the rule lands flush against the label's first letter, reading as a
rendering artifact rather than as the finding. Given a 9px gutter in card mode.


## Payouts in the PWA — 2026-09-18

**Reproduce:** `PORT=8099 node mockapi.mjs`, then Playwright with
`newContext({ ...devices['iPhone 13'] })` — the `hasTouch` is what makes
`index.html` load `/m/app.js`. A viewport alone gets the desktop bundle, and
`document.documentElement.dataset.ui` says which you have.

**What a phone got before:** `SCREENS` had no `payouts`, so `fallback()`
rendered *"Built for a bigger screen. This view is a wide table, and squeezing
it onto a phone would lose the row you are reading"* over a button to the
desktop build. Verified on production the same day.

The fallback's sentence is true of a nine-column table and untrue of the
subject: a transfer is a date, a platform, an amount, and whether it matched
what we say was earned. The screen is built from those:

| | |
|---|---|
| lede | the last wire, its date and channel, and the difference against our own figure — **to the fils**, because 217.57 against 111,179.66 is the claim |
| tiles | to the bank on record · dates money arrived · the record starts |
| rows | every transfer newest first, 25 with `cut()` naming the rest |
| comparison | the rows that can be checked, then **one sentence per kind of absence** — never one per row, and never a zero |
| unchecked | the count of days with no Uber statement and the true reason; no live-ask control, because that walk takes up to four minutes and a phone should not be held for it |
| coverage | what each platform publishes, and Yango's reason for publishing none |

Asserted in `test/payout_mobile.test.mjs` §4, including that the shell under
test really is the phone — without that check the section would silently
re-measure the desktop bundle, which is the mistake it exists to stop.

### And what the first deployed build of that screen showed — same day

Three sentences that were simply untrue, all read off the production phone and
none of them reachable from the mock, which holds four payouts against 303:

| printed | why it was wrong |
|---|---|
| `The 25 busiest of 303 transfers` | `cut()` says "busiest" unconditionally. The list is newest-first; nothing had ranked anything. It takes an order word now, defaulted so no existing caller changes. |
| `every one a Mon` | `D3M`'s three letters. The finding is that every transfer on record landed on a **Monday**. |
| `Uber · wire AED 111,179.66 · ours AED 110…` | `.m-row .k span` is `nowrap` + ellipsis. The sub ran **1,875px** past its line, and the half that got cut was the figure the row exists to compare. |

The third also applied to the coverage rows, which had a provider's whole
cadence sentence in a sub — cut mid-clause, with nothing on screen saying so.
Cadences moved under the rows as paragraphs, where they may wrap.

All three are asserted now, and the ellipsis one is measured
(`scrollWidth - clientWidth` on every row sub) rather than eyeballed.

## Settings, desktop, 1440×1400 — 2026-09-22

Reported as *"the page is broken padding and in general the structure"*. It
was not padding. Screenshotting the production bytes on `f8eef55` found three
defects, each a different kind of mistake.

**Reproduce:** `node bin/prod-mirror.mjs` (:8200) or the mock, `#settings`,
Playwright with `executablePath: '/opt/pw-browsers/chromium'`. Everything
below is now asserted in `test/settings_page_layout.test.mjs`, whose header
carries the per-fix revert measurements.

| printed | why it was wrong |
|---|---|
| a bordered empty box reading `Uber`, then a run of loose full-bleed rows | `V.settings` appended `el('div','setgroup', grp)` to `wrap` and then appended the rows to `wrap` **as well**. `app.css:957` styles `.setgroup` as a card — surface, border, radius, padding, shadow — so the provider name got a card to itself and the rows it names sat outside it. Forty credentials rendered as forty loose rows punctuated by empty cards. The CSS had always described the intent; the DOM never matched it. |
| `usernameFMS_ECOSINE_USER` | `.lab` and `.lab small` had **no rule anywhere in app.css**, and `<small>` is inline by default, so label and key concatenated into one word. The key is the string an operator matches against a provider's own docs, so it has to be separable by eye — and monospaced, because it is an identifier. |
| `UBER_WEB_COOKIE · Paste from a logged-in supplier.uber.com session` | key and hint were joined with `' · '` inside one `<small>`, which set a sentence in a monospace identifier's typeface and wrapped it to three cramped lines in a 220px column. They are different kinds of thing and no longer share a line or a face. |
| **Admin access — Changes require the admin token configured on the server** | flatly false here. `api/admin_gate.js:63` runs the write gate **OPEN** when `ADMIN_TOKEN` is unset — it warns once and calls `next()` — which is this deployment's deliberate state. An operator who believed that sentence and saw a paste fail would hunt for a token problem that does not exist. |

The fourth is the one that matters beyond this page. A figure that cannot be
measured renders absent with a reason, and a **reason that is not the true one
is worse than no reason at all** — the page was asserting a server behaviour
instead of asking about it. It asks now: `GET /api/admin-mode` reports the
mode (never the value), and deliberately does not sit behind the gate, because
a page that cannot say whether writes are open until it is authorised to write
cannot tell an operator why their write was refused.

The two panels also took `data-panel` keys (`adminmode`, `credentials`) for
the reason `ui.js:27` gives: a panel a test must find should not be found by
matching prose against its `<h3>`.

## Payouts, the morning Bolt's 21 Sep payout arrived — 2026-09-23

Production at `d8b77f3` (deployment `1276e564`), through `bin/prod-mirror.mjs`,
`node bin/prod-shot.mjs payouts` at 1440. The payout itself is right: Bolt ·
Ecosine AED 1,275.14 and Bolt · Egari AED 619.18 on Monday 21 Sep, marked
`ledger` and "first seen Sep 23 10:10" (Dubai), Bolt's own balance and next
payout (Mon 28 Sep) in the "Bolt says" box, no missing-Monday warning, the
cadence counted live at 179 of 179. Two things around it were wrong:

| printed | why it was wrong |
|---|---|
| first row of **Uber's wire against our own figure** = `Sep 21, 2026 · Bolt · Ecosine · AED 1,275.14` | the panel was named when only Uber rows reached it and kept the name after Bolt's did. Now **Each wire against our own figure** — the route's own name for itself. |
| `No comparison is made for 91 transfers (Bolt)` beside `…88 transfers (Bolt)` (and `45`/`44` for Uber) | the notes are grouped by platform **and fleet** and printed with the platform only, so two notes differed by a number nobody could attribute. Now `(Bolt · Ecosine)`, `(Bolt · Egari)`. |

Before either, the same morning's first deploy (`942f255`) had printed, for
both fleets: *"No Bolt payout … has been seen for Monday 2026-09-21, in either
of Bolt's books … check the bank statement"* — while Bolt's ledger held the
payout and the collector had failed to store it (a JS array bound to JSONB;
COVERAGE.md traps). A reason that was not the true one. The sentence now
consults the stored ledger day and names a collection gap as one.
`test/payout_page_reconcile.test.mjs` §5 and `test/bolt_ledger_payout.test.mjs`
carry the checks; each was run against the unfixed file and failed first.

## Reskin STEP 3 — the colour law in render-audit, and #overview under the contract — 2026-09-23

Branch `reskin-foundation`, not deployed. `bin/render-audit.mjs` gained the
four checks the plan names (docs/UI-REDESIGN-PLAN.md §3, "Tests that pin what
changes"), each SPEC §3A clause read from the COMPUTED style of what the
reader sees:

| code | SPEC | what it reports |
|---|---|---|
| `highlight-budget` | L4 | more than 3 `.hl` on a page or 1 in a band; a highlight inside an `<svg>`, a `<tbody>` or on an absent figure |
| `grey2-text` | L5.7 | text (HTML, SVG `<text>`, or a pseudo-element's text) painted in `--grey-2` (2.90:1) |
| `off-token-colour` | L1 | a painted colour (text, background, border, SVG fill/stroke, `::before`/`::after`) that no custom property on `:root` resolves to; a token at reduced alpha counts as the token |
| `semantic-no-glyph` | L3, L5.5 | text in `--sem-pos`/`--sem-neg` with no ▲/▼ and no sign on it or its `.dlt` chip; a semantic dot with no word (the `content: "" / "…"` alternative, a `.sr` child or an `aria-label`) |

The three colour checks run only where `--pg-contract` is 1 (the Arkiv skin);
the old skin predates the law. To reproduce:

    node bin/live-ui.mjs &
    SKIN=arkiv ONLY=overview WIDTHS=1440,390 node bin/render-audit.mjs

**The pass, production data through live-ui, under the skin.** #overview at
1440 and 390: 0 findings, 3 highlights (the hero, the busiest day, the
absence band's sized figure). #sources, #payouts, #unit, #safety, #drivers at
1440: none of the four. #insights: `semantic-no-glyph 14` — "AED 389.01",
"AED 1,680.00 *" and the other impact figures in the ranked list are painted
in the negative red (the old `--critical`/`--warn`, re-pointed) with no ▼ and
no sign. That is the #insights plan entry's "Row AED loses its
--critical/--warn colour", left for its page. `test/audit_tools_detect.test.mjs`
drives each check against a stub carrying the fault, a stub carrying the legal
form, and the faulty stub under `--pg-contract:0`.

Screenshots of #overview, both skins, at 1440 and 390, light (and dark under
the skin): scratchpad `reskin/step3/shots/`.

## Reskin STEP 4 — the shell under the colour law, and a pass under the new shell — 2026-09-24

Branch `reskin-foundation`, not deployed. The Arkiv shell (shell.js,
docs/UI-REDESIGN-PLAN.md §3 "Shell") put the masthead, the section and view
rows, the banner, the control bar, the livebar and the title block OUTSIDE
#view, and render-audit's colour checks read only #view and #pageFoot — so
none of the new chrome was being checked. The scope now includes every child
of `#app.ak-shell > .main` except #view and #pageFoot (the class shell.js
stamps once it has built the shell; the old skin's rail predates the law).
`test/audit_tools_detect.test.mjs` drives it with a masthead date in grey-2
(reported) and in grey (not); with the chrome taken out of the scope that
check fails.

    node bin/live-ui.mjs &
    SKIN=arkiv ONLY=overview,settings,payouts,drivers,live,unit WIDTHS=1440,390 node bin/render-audit.mjs

**The pass.** Production data through live-ui, six routes at 1440 and 390
(12 renders): no error, the chrome clean under `grey2-text`,
`off-token-colour`, `semantic-no-glyph` and the highlight budget; two warnings
that are page content (#settings' "Restarts" column empty in 39 of 40 rows,
#live's slow panel). The mock, all 125 routes at 1440 under the skin: no
js-error, no finding in the chrome; the in-page findings are the ones STEP 3
recorded (#compare's ▲/▼ with no sign ×5 routes, #coverage's red counts,
#receipts' "−AED" with no glyph, #insights' impact figure, the browser-grey
inputs on #online-time/#trips/#playbook, #retention's cell backgrounds) —
each page's own plan entry.

**Measured with the shell in place** (#overview, production data, 1440×900):
masthead 61px, section row 38, view row 38, the three-row banner production
carries 252, control bar 56, livebar 119, title block 71 — #view at 635px and
the first tile at 897. Without the banner, #view would be at ~383. The fold is
the banner's (FIX-STATUS "Arkiv reskin, STEP 4", NOT DONE).

Screenshots of #overview, #drivers, a driver's page, #payouts, #settings and
#live under the skin at 1440 and 390, light and dark: scratchpad
`reskin/step4/shots/`.

## Arkiv page phase — desktop — 2026-09-24

The page phase (plan STEP 6) converts each desktop page to the contract under
`?skin=arkiv`. Each page's pass is recorded below: the widths and themes it
was looked at in, against production data through `bin/live-ui.mjs` (on
:8611; the phone branch uses :8711), what was found and what was done.

**How the old skin is held.** `node test/arkiv_classic_frozen.test.mjs`
renders every route in the old skin with both clocks frozen and compares each
page's normalised DOM with the base's; a route whose hash moved has its HTML
written to `$TMPDIR` for a diff. It replaces the per-step pixel harness for
the DOM half of "the old skin did not move"; a pixel pass is still the proof
for CSS, and the page phase changes no old-skin CSS.

### #insights — 2026-09-24

Production data through live-ui :8611, `?skin=arkiv` and `?skin=classic`, at
1440 and 390, light and dark (8 full-page shots, scratchpad
`pagephase/shots/insights/`). No page error, no sideways scroll, two
highlights (the hero, the priced share). Found and fixed before commit: the
ranked rows three to a line under the skin (the list sat in `.hbars`, which
the skin makes hbars' grid); at 390 the "No cost model exists" sentence in
the cost chart's value column squeezed every bar to a stub (the column is
shared by every row); and against a server without `.by_code` the absence
band said "None open" about a cancellation cost it could not see — a reason
that was not the true one. On production today the list is not capped (197
open), so the by-kind and cost charts are complete even before the server
change deploys; the page says so either way.

### #playbook — 2026-09-24

Production data, both skins, 1440 and 390, light and dark (scratchpad
`pagephase/shots/playbook/`): no error, no sideways scroll, two highlights.
Found by looking and fixed before commit: the 01 caption printed "(0 journeys
in the window)" against a server that does not send the count yet — a figure
that was never measured, printed as 0; it now prints the count only when the
answer carries one. The caveat said "expect roughly a third of the ceiling"
directly after "about 5% of it" (production: 12 bookings against a median of
224): the contract's copy prints the measured share.

### #compare — 2026-09-24

Production data (today against yesterday, cut at the Dubai minute), both
skins, 1440 and 390, light and dark (scratchpad `pagephase/shots/compare/`):
no error, no sideways scroll, two highlights. Found by looking and fixed
before commit: the hour chart kept its "Loading…" line above the drawn rows;
gapBars' caption counted the unreached hours as "17 of 24 days" (the shared
`bucketNoun`, S1); the driver table printed "— vs — – 0.0 h" for two
unmeasured waiting times; By channel's Trips column still used the old
unsigned arrow. The render-audit finding STEP 3 logged here ("▲/▼ with no
sign", ×5 routes) is the old delta, which the contract no longer draws.

### #analyst — 2026-09-24

Production data, the default tab and Rules in both skins at 1440 and 390,
light and dark; refuted, immaterial and unsupported at 1440 light (scratchpad
`pagephase/shots/analyst/`). No error, no sideways scroll, two highlights
(one on Rules). The old skin's default tab is 61,996 characters of text
against 20,293 under the contract: the same judgements, the older ones of
each claim folded into a closed disclosure. Found and fixed before commit:
segment labels printed the raw platform key ("bolt") where the cut is a
platform; they use the channel's name.

### #action — 2026-09-24

Production data, an idle-vehicle finding and a silent-tracker finding, both
skins, 1440 and 390, light and dark (scratchpad `pagephase/shots/action/`).
No error, no sideways scroll, one highlight (the hero; no † cell carries a
figure to size). The silent-tracker page draws all 17 open findings of its
rule with this one marked, which the old page could say only as a table.

### #unit — 2026-09-24

Production data, the three tabs in both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/unit/`). No error, no sideways scroll; three
highlights on Money in (the hero, the busiest band, the measured hours), one
on each list tab. Found by looking and fixed before commit: the hours bars'
first label ran out of its column ("Online, with someone in t…"); the
drivers-least list printed "availability has not been collected for anyone in
this window" beside a verdict counting 100 people with measured availability
(the pruned column's reason, now the list's own); the reference line on Every
vehicle, once drawn, had the wrong slope (S2).

### #playbook, again — 2026-09-24

Re-shot after P2a at 1440 and 390, light and dark (scratchpad
`pagephase/shots/playbook/`): the verdict carries the measured total, the
glance starts at Things to do, two highlights, no sideways scroll. The pass
that found it checked every converted page for a tile printing the verdict's
figure (#insights, #compare, #analyst, #action, #unit, #overview: none on the
mock; #playbook: always; #revenue: on production, where the verdict is the
accounted total).

### #revenue — 2026-09-24

Production data, both skins at 1440 and 390, light and dark (scratchpad
`pagephase/shots/revenue/`). No error, no sideways scroll, two highlights.
Found by looking and fixed before commit: the verdict's AED figure was
printed again by the Accounted for tile (ruling 7 — S4, and P2a for
#playbook, which had the same fault); the channel swatch in the table sat
flush against the name; at 390 the table's second line scrolled off with the
table, and now holds to the visible width.

### #corporate — 2026-09-24

Production data, all five tabs in both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/corporate/`, 40 shots): no error, no sideways
scroll; two highlights on the overview. Production has no named property
(the one booker carries no partner id), so the overview shows the index as
absent, the unnamed bar unlinked and "None named" in the † band. Found by
looking and fixed before commit: the verdict's AED figure repeated by the
Billed tile (ruling 7); booked ahead drawn as "Other (1)"; the leak list's
rows 132px tall; the no-scope reason only in a tooltip.

### #property — 2026-09-24

No property resolves on production (the one booker has no partner id, so
`#property` shows "No property chosen" in both skins, unchanged). Rendered
against the mock's `h-palm` at 1440 and 390 (scratchpad
`pagephase/shots/corporate/prop-mock*.png`): no error, no sideways scroll,
one highlight (the hero).

### #import-sheet — 2026-09-24

Production, both skins at 1440 and 390, light and dark (scratchpad
`pagephase/shots/importsheet/`): no error, no sideways scroll, no highlight
(a form has no figure to emphasise).

### #opening — 2026-09-24

Production (347 people across 810 accounts, 0 openings stated), both skins
at 1440 and 390, light and dark (scratchpad `pagephase/shots/opening/`): no
error, no sideways scroll, two highlights. The ceiling: AED 3,440,115.08 over
276 of 347 drivers, 71 with no cash fare, reaching back 644 days. Found by
looking and fixed before commit: the † "what each driver owes" cell's
fallback claimed everyone had a book row when none did; "347 of 347 unknown"
wrapped at 1440 (the word moved to the label).

### #salary — 2026-09-24

Production (347 on the payroll; no salary ever recorded; 149 with a
generated figure, 73 exactly 0.00, 125 none), both skins at 1440 and 390,
light and dark (scratchpad `pagephase/shots/salary/`): no error, no sideways
scroll, two highlights. Found by looking and fixed before commit: the
spread's band labels were cut ("30,000–40,…"); they are named by the lower
edge and the width is said in the caption.

### #advances — 2026-09-24

Production, both skins at 1440 and 390, light and dark (scratchpad
`pagephase/shots/advances/`): no error, no sideways scroll, two highlights.
215 of 347 people have both a cash fare and a generated figure; 61 have cash
fares and no generated figure; 71 have no cash fare.

### #charging — 2026-09-24

Production through live-ui (whose API is production's, so the register still
answers with the whole record until S5 deploys), both skins at 1440 and 390,
light and dark (scratchpad `pagephase/shots/charging/`): no error, no
sideways scroll. No charging advance has ever been recorded (0 of 347), so
the hero is absent with its reason and no highlight is drawn. Found by
looking and fixed before commit: the head note read "This month" over a
whole-record answer; the sessions row printed "0" for a count that does not
exist.

### #policy — 2026-09-24

Production (no line ever stored; 347 people, 0 measurable), both skins at
1440 and 390, light and dark (scratchpad `pagephase/shots/policy/`): no
error, no sideways scroll, one highlight. 215 people carry both halves of
the ratio, 61 cash only, 7 earnings only, 64 neither.

### #deposits — 2026-09-24

Production, both skins at 1440 and 390, light and dark (scratchpad
`pagephase/shots/deposits/`): no error, no sideways scroll, two highlights.
58 of 276 drivers carry half the ceiling; the last-cash-fare months show
cash still coming in this month for about a hundred drivers. Found by
looking and fixed before commit: "347 of 347 unknown" wrapped at 1440.

### #finance — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/finance/`): no error, no sideways scroll, two
highlights (the hero and the fare-coverage absence). The open week (Uber, 21
to 27 Sept) is three hatched bars at the end of 01, worked out at 74.7% of
that week's own fares; Money in's change (+20.7%) is over 14 to 20 Sept
against the week before — closed statement days only — while Platform
payouts' and Trip value's run to 16 Sept, each saying which week it
compared. The sixth tile (The open week) wraps to a second row at 1440; left
as it is, not reflowed.

### #receipts — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/receipts/`): no error, no sideways scroll. 230
filings from 9 source-and-channel combinations, 207 of them one day, 23 a
week; every row carries ONE stamp (24 Sept 08:45, the register's last
rebuild), so the arrival tile is absent and the First seen column is dropped
with its reason. 40 filings are superseded (AED 488,609.03 set aside, all
payout). The open Uber week (25 to 27 Sept) is claimed ahead of today and
drawn hatched in 01. Found by looking and fixed before commit: 03 drew a
zero axis in the middle of four positive sums (signed bars now only when a
kind nets negative).

### #payouts — 2026-09-24

Production (the whole record — the page takes no window), both skins at
1440 and 390, light and dark (scratchpad `pagephase/shots/payouts/`): no
error, no sideways scroll. AED 10,804,335.95 over 333 transfers on 92 dates,
every one a Monday, from 23 Dec 2024; 65 of 333 can be checked against our
own figure, +AED 362,992.41 over those, most of it three February
transfers (named in 02's caption). Found by looking and fixed before commit:
02 printed "−+AED 103.05" — hbars prints the minus itself and hands
valueFmt the magnitude.

### #reconcile, #reconcile/2026-08 — 2026-09-24

Production (the whole record), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/reconcile/`): no error, no sideways scroll.
5 months of 24 can be reconciled; AED 73,861.06 more wired than owed
(+4.7%, deltaPill); the latest comparable month is August (+4.5%, 1.1
points narrower than July). Sixteen months before February 2026 carry
neither side (outside the statement window) and draw as outlines;
September is hatched in 04 as a period the window cuts.

### #settlement, #settlement/cash, #settlement/receivables — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/settlement/`): no error, no sideways scroll.
Cash: 22% of 3,296 cash bookings carry no fare; the platforms report AED
111,974.42 against AED 139,366.61 we can see, so the tile now says "the
smaller of the two" where the old one said "the larger"; 116 of 196 rows
carry both readings and the scatter shows the two agreeing along a line
with a cluster of statement-heavy rows at low fare value. Receivables: AED
32,577.06 over 352 bookings, every one priced (no-fare 0), ageing 0–30 /
31–60 / 61–90 / over 90 with the last a measured nought.

### #provenance — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/provenance/`): no error, no sideways scroll.
AED 674,676.46 headline; 9 calls, 14 channel-and-kind combinations; 26,667
figures, 7.3% restating (all of them the two Uber GraphQL breakdown rows,
72–77%); 4 of 4 channels answering. 4 of 14 calls are counted; Uber's
statement basis matches none of the listed calls, which the hero's sub now
says.

### #demand — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/demand/`): no error, no sideways scroll. The
busiest hour is 15:00 (67.7 bookings on an average day, 9% of the day,
17.6× 03:00); Friday leads per occurrence at 856 a day over three Fridays;
an average Saturday or Sunday carries 754 against 832 on a weekday.

### #trips — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/trips/`): no error, no sideways scroll. 16,242
of 18,006 bookings carry a fare; 1,697 cancelled never charged, 90 completed
with the fare not filed yet, 8 recovered from earnings, none charged-but-
unpriced. The settlement bars list the 24 payment types the answer names.

### #supply — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/supply/`): no error, no sideways scroll. 70% of
23,036 online hours idle; 12,031.4 h of waiting between jobs over 12,224
waits in 214 areas; the week's online hours peak 16:00–19:00 while an hour
buys the most at 15:00.

### #platforms, /tiers, /funnel — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/platforms/`): no error, no sideways scroll.
Uber is 91% of 17,936 bookings; Hotel completes 99.4% (+11.0 points on the
fleet's 88.4%), Bolt 52.5% (−35.9); 168 offers declined. Found by looking
and fixed before commit: completion by channel carried hbars' "added /
deducted" legend over bars that mean above / below the fleet.

### #corridors — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/corridors/`): no error, no sideways scroll.
Al Garhoud → Dubai Int'l Airport leads at 279 trips; 1,742 trips (32.4% of
the 119 routes sent) never leave their area; 89 of 90 named routes carry a
priced trip, their fares rising with distance.

### #causes — 2026-09-24

Production (the whole record), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/causes/`): no error, no sideways scroll. The
largest real move is +1,029%, Mar → Apr 2025, and the headcount explains 6%
of it — bookings per driver the rest. Found by looking and fixed before
commit: 02 carried hbars' "added / deducted" legend; it says "added
bookings / took bookings away" now.

### #forecast — 2026-09-24

Production, both skins at 1440 and 390, light and dark (scratchpad
`pagephase/shots/forecast/`): no error, no sideways scroll. Oct 2026 is
16,000 – 31,900 — the straight line against the scaled year-ago month, 99%
apart with ranges that do not overlap; September is running at 23,377
against a 14,700 forecast, outside its range.

### #optimise — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/optimise/`): no error, no sideways scroll. Al
Garhoud runs +1,201 bookings over arrivals while Dubai Int'l Airport piles
up −483 — the same Terminal 3 written two ways, which the caption names.

### #capacity — 2026-09-24

Production (for Oct 2026), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/capacity/`): no error, no sideways scroll. 7
hours of the week are short, 4 driver-hours in a week; the weekday columns
now add to that. Wednesday 15:00 is the busiest single hour.

### #day/2026-09-23 — 2026-09-24

Production, both skins at 1440 and 390, light and dark (scratchpad
`pagephase/shots/day/`): no error, no sideways scroll. 895 bookings, +1.0%
on the fortnight median of 886. Found by looking and fixed before commit:
the hero printed its fortnight change twice (delta and sub).

### #slot/2/19 — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/slot/`): no error, no sideways scroll. 238
trips on Tuesdays at 19:00; per occurrence Tuesday carries 59.5 against a
50.2 mean of the other weekdays (+19%); the busiest person holds 7 (2.9%).

### #trip — 2026-09-24

Production, a hotel booking and an Uber booking of the day, both skins at
1440 and 390, light and dark (scratchpad `pagephase/shots/trip/`): no
error, no sideways scroll. The hotel booking: fare AED 108.96, 33.9 km, 40
min request to end, 6 of 10 fixes with the seat occupied; FMS telematics
drew 10 fixes (4 stationary), and Uber's driver-status feed contributed 2
rows with no speed and no position. The Uber booking: fare and earnings
absent with Uber's own reasons. Found by looking and fixed before commit:
both feeds labelled "provider not recorded"; every FMS fix read as no seat
reading; the occupancy count doubled by two FMS providers; the hotel
earnings' reason naming a payments report that channel does not have; the
Uber fare's reason drawn at display size at 390.

### #drivers — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/drivers/`): no error, no sideways scroll (the
roster scrolls inside its own frame). 146 cannot legally work — the verdict —
over 347 on the books (252 Ecosine, 95 Egari), 114 drove with a median of
163 bookings each, and the top 20 ran 30.0% of the work. Found by looking
and fixed before commit: in six columns the wrapped name ran into the trip
count on every card; the count now sits on its own line.

### #driver/overview — 2026-09-24

Production (This month), a busy multi-channel driver, both skins at 1440
and 390, light and dark (scratchpad `pagephase/shots/driver-overview/`): no
error, no sideways scroll. 288 trips, +131 against the fleet median of 157,
97th percentile of 121. Found by looking and fixed before commit: the rank
row's value line sat in the label's column and wrapped; it spans the row.

### #driver/activity — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/driver-activity/`): no error, no sideways
scroll. 206.5 h online and not dispatched — 70% of 296.8 h online over 24
days with availability — beside 90.3 h on job and 278 jobs, 23 with no
dropoff. The first attempt, on the busiest driver in the fleet with three
page loads at once, did not finish: see the trap in COVERAGE.md.

### #driver/day — 2026-09-24

Production, 23 Sept for a multi-channel driver, both skins at 1440 and 390,
light and dark (scratchpad `pagephase/shots/driver-day/`): no error, no
sideways scroll in the new skin. 4h 14m carrying someone, 33% of online
time; 11 trips, ▼ 0.6 against 11.6 a working day this month; 128.4 km, trip
value AED 695.45. The old skin scrolls 15px sideways at 390 on this page
(unchanged by this work — the frozen skin). The month comparison arrives
after the first paint, so a screenshot needs a longer settle (WAITMS=5000).

### #driver/day — 2026-10-13, the car's day

Against the mock first (production had no new fields yet), both skins at 1440
and the phone at 390 (scratchpad `dday/shots/`): no page error. Found by
looking and fixed before commit: the map drew no track and the Leaflet
attribution flag filled the corner — the movement panel lacked `mapwrap`, so
the charts' `.panel:not(.mapwrap) svg{width:100%}` collapsed Leaflet's overlay
(app.css says so; this page had not read it); the rows did not share a clock —
the jobs band ran the full width and the other rows began after a label column,
so 12:00 sat in two places; on the phone the ruler's five times collided until
each row's track went full-width under its label; the open-ended tail of the
log-in row was still the old neutral. Production pass below once deployed.

**The review's rendering pass, now a test.** An independent review rendered
the page in its head under every role and data shape and found it saying
things the data did not (a Fleet technician's page threw; a Cash desk officer
was told "No booking"; every day link landed on "addressed as"; the old skin
painted three states one colour; the "no seat reading" stripe never showed).
test/driver_day_page.test.mjs now renders the page in Chromium against the
mock, put through the REAL access shaper with each role's REAL levels — TEC,
CLK, FIN, HRO and an answer from before the movement record — and reads what
a person reads: links, words per role, the classic colours, the stripe, and
the words around midnight, now and absence. 17 checks, every one proved by
revert (the running-trip colour check passed with its fix removed until it
compared the running trip with a finished one, not with the online bar).

**Production pass, 2026-10-13 15:28 Dubai** (`87f5cca`, deployment ca1815a1;
bin/prod-mirror.mjs, both skins at 1440 and the phone at 390, Kashif Ali Ayyub
Khan, scratchpad `dday/prod_shots/`): no page error on any of six views. Today:
Uber's live feed online from 07:04, placed at Emirates Rd; three trips
11:36–12:16 in Uber's colour; L27045 his 07:04–now by Uber's vehicle record
and his bookings, 42 of the car's positions outside those hours said as not
his; 50.4 km driven — 5.1 with a passenger, 45.3 empty — 4h 49m stopped, 1h
09m unseen, and a log from "stopped 1h 38m at Emirates Rd" through Dubai
Silicon Oasis, Al Garhoud and Downtown Dubai to Rostamani Tower, with Uber's
six status changes in their place. 12 Oct: "00:00 already on a trip when the
day began", offline at 02:17, 37.2 km. The old skin draws Uber's blue and
FMS's own grey in three steps. Found by looking, NOT fixed (a data finding,
not the page's): L27045's FMS passenger count read the seat empty through the
whole of 12 Oct's 01:22–01:49 Uber trip, and registered a rider for 18 of
today's 36 minutes on trips — the page shows both, as it should; the seat
sensor in that car is worth checking. The phone header names the person by
the address id rather than the name — every phone person page, not this
view's change.

### #driver/territory — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/driver-territory/`): no error, no sideways
scroll. 84 waiting spots drawn filled and grey; 2 of 223 pickups carry
coordinates, the rest have an address and no position, which the caption
under the map already says. Found by looking and fixed before commit: the
key under the map still showed the dashed ring for waiting spots.

### #driver/earnings — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/driver-earnings/`): no error, no sideways
scroll. Booked revenue AED 14,113.32 over 253 of 278 trips; riders paid
38.1% braintree, 20.9% apple_pay, 16.5% offline, 14.0% cash. Found by
looking and fixed before commit: a hand-picked --seq-N ramp printed the
shares dark on dark (stackedBar's label ink is measured for the --cat-N
slots, not for the ramp); the bar now takes the slots.

### #driver/quality — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/driver-quality/`): no error, no sideways
scroll. Completion 91.7%, ▼ 3.3 pts to 95%; 94.8 alerts per 100 km, ▲ 26.6
against the fleet median of 68.2 (worse); acceptance absent — no channel
here publishes one.

### #driver/record — 2026-09-24

Production (week by week), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/driver-record/`): no error, no sideways
scroll. "Within their usual range", 82 jobs over 7 active days; 7th of 116
on jobs, 12th of 113 on value. The Trip value tile's sub-line says 0 of 82
completed trips priced beneath AED 4,923.29 — in both skins; recorded in
FIX-STATUS as found, not changed.

### #driver/money — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/driver-money/`): no error, no sideways scroll.
Every position absent with the ledger's own reasons (no opening cash
position; nothing on the advance or deduction books; no stored threshold);
over the month, income at least AED 9,448.85 and AED 1,636.82 of cash fares.
Found by looking and fixed before commit: the in-panel hero drew the income
at display size across two lines, and the advance and deduction tiles would
have printed their definitions as reasons.

### #driver/trips — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/driver-trips/`): no error, no sideways scroll;
the first cold load took 63 s (the trip list for a busy driver), later ones
4 s.

### #driver/unauthorized — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/driver-unauthorized/`): no error, no sideways
scroll. Named beside 4 journeys (2 by time, 2 by the car's last trip),
44.1 km, AED 199.95 forgone — AED 186.77 of it narrowed by time.

### #online-time — 2026-09-24

Production (today, start 06:00), both skins at 1440 and 390, light and
dark (scratchpad `pagephase/shots/online-time/`): no error, no sideways
scroll. 48 late, 29 on time, 83 cannot be judged, 71 drove of 134 allowed;
the median wait to a first job 47 min over 62 people, 11 online with none
yet. The latest starter came online at 10:09, ▲ 249 min late.

### #performer — 2026-09-24

Production (week of 14–20 Sept), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/performer/`): no error, no sideways scroll.
AED 3,669.89, ▲ 1,983.37 against AED 1,686.52 — the mean of the 151 who
earned; 11th of 151 by money; per day worked AED 524.27, ▲ 252.49 against
the fleet mean; 84 bookings, 31.9 h carrying someone, 49.3 h waiting.

### #cohort — 2026-09-24

Production, unit-licence-due and roster-blocked, both skins at 1440 and
390, light and dark (scratchpad `pagephase/shots/cohort/`): no error, no
sideways scroll. The truth fix on real data: 60 people, "licence expired or
expiring", every one of the 60 already lapsed and 0 due within 30 days —
where the old skin reads "Licences due 60 · expiring within 30 days". 44
of the 60 carry the same expiry date, 1 Jan 2026; 59 of 60 are still
marked able to earn; 235 of the 308 in the source have no licence date.

### #cancellations — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/cancellations/`): no error, no sideways scroll,
no whole-dirham amount in either skin. 2,092 cancellations, 11.9% of the
17,560 bookings the 117 drivers took; 124 dropped jobs (96 Uber after
accepting, 28 Bolt after accepting), 168 Bolt offers not taken, 1,781 by
the rider, 19 nobody said who — all 19 from one channel, so that bar wears
its colour. Dropped after accepting: 85 of 12,240 accepted (0.7%) by the 83
who work Bolt, 39 of 5,152 (0.8%) by the 34 who do not. 19 of 117 carry no
rating. Found by looking and fixed before commit: at 390 the bar labels were
cut off mid-word, so the four bars now carry the tiles' own short names; the
rank columns were drawn in --ink, and are now the job token.

### #roster, /pipeline, /idle, /blocked, /states — 2026-09-24

Production (This month), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/roster/`): no error, no sideways scroll on
any tab. 360 on the books, 128 drove, 98 able to earn and earning nothing,
91 recruited and never driven, 11 waiting to start, 32 stopped everywhere
(the verdict), 31 of them holding a car across 25 plates. Recency: 101
booked today, 21 within a week, 9 within a month, 21 within 90 days, 19
within 180, 92 longer ago; 97 never took one. Found by looking and fixed
before commit: the standings' counts caption was wiped by the bar's own
redraw on layout, and at an 18ch floor driver names still wrapped to three
lines — 24ch holds them to two.

### #top-performers, #low-performers — 2026-09-24

Production (week of 14–20 Sept), both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/performers/`): no error, no sideways scroll, no
whole-dirham amount. 98 ranked of 155 who drove (▲ +8 on the week before);
fleet AED 319.13 per day worked (▲ +44.91); the ends 4.4× apart, AED 638.60
at the top and AED 145.87 at the bottom; 75 of 155 worked all seven days;
the 39 who ran least ran 1.7% of the week's 5,865 bookings; the top 10 ran
16.2%, the top 20 29.7% against an even 12.9%. Found by looking and fixed
before commit: the concentration drawn as a scatter carried its even-fleet
line past 100%.

### #performance, #performance?grain=month — 2026-09-24

Production, both grains, both skins at 1440 and 390, light and dark
(scratchpad `pagephase/shots/performance/`): no error, no sideways scroll,
no whole-dirham amount. Week of 14 Sept: 116 active (the verdict), 5,193
jobs (▲ +722 on the week of 7 Sept), AED 331,057.35 of trip value
(▲ +57,330.47), 7.2 a day, 1 changed of 107 tested at 3.5σ; 113 drivers
placed on the scatter. August: 115 active, 12,340 jobs (▲ +2,854 on July
2026), 4 changed of 101. Found by looking and fixed before commit: the
month delta read "on the July 2026", and the period chips sat under the
band whose verdict they choose.

### #retention — 2026-09-24

Production, both skins at 1440 and 390, light and dark (scratchpad
`pagephase/shots/retention/`): no error, no sideways scroll, no whole-dirham
amount. 170 earning in Aug 2026 (▲ +16 on the month before), against the
peak of 265 in Oct 2025, the low 92 in Dec 2024; 20 stopped (▲ +6 on Jul
2026, read as worse), 8 started (▼ −1); 132 of 324 recruits still working;
a typical run of 8 months over 246 leavers, the 170 still working 14 months
in. Seen and not changed: the flow chart's axis text is drawn in a fixed
viewBox and scales up at 1440 in both skins.

### #compliance — 2026-09-24

Production, both skins at 1440 and 390, light and dark (scratchpad
`pagephase/shots/compliance/`): no error, no sideways scroll, no
whole-dirham amount. 50 people with a lapsed licence (the verdict; 275
people over 438 records): none drove this week, within 30 or 90 days; 15
longer ago; 35 with no driving we can see. 0 vehicle papers expired, 3 in
7 days (the hero), 23 in 45; 4 people expiring in 45 days; 2 whose records
disagree. By channel: Uber 160 records, none dated; Yango 146, all dated;
Hotel 132 — 94 on the default date, 38 undated. 232 people carry a date
that can be checked, 50 of them lapsed.

### #hr-roster — 2026-09-24

Production (the export of 23 Sept), both skins at 1440 and 390, light and
dark (scratchpad `pagephase/shots/hr-roster/`): no error, no sideways
scroll. 143 on HR's list (Ecosine 100, Egari 43), 60 with anything expiring
in 90 days, 134 matched to a platform account (112 by id, 22 by phone, 9
not matched), 0 off the list. The import form was not exercised (no upload
against production).

### #identity — 2026-09-24

Production, both skins at 1440 and 390, light and dark (scratchpad
`pagephase/shots/identity/`): no error, no sideways scroll. 433 links: 68
on a shared phone, 365 on a name (247 similar, 93 identical, 25 the same
car too); 155 in every total (78 of the similar-name links, 2 identical, 66
phone, 9 car). Channel pairs Hotel–Uber 106, Bolt–Uber 101, Bolt–Hotel 87,
Hotel–Yango 48, Uber–Yango 37, Bolt–Bolt 36, Bolt–Yango 18. The correctness
fix seen on real rows: a similar-name pair reads "SIMILAR NAMES" and "YES —
THE NAME IS THE EVIDENCE" where the old skin reads "phone ···" and "No".
The arkiv page is 8,908 characters of text against the old skin's 219,318.

### #same-person — 2026-09-24

Production, both skins at 1440 and 390, light and dark (scratchpad
`pagephase/shots/same-person/`): no error, no sideways scroll. 21 waiting,
365 confirmed one person, 0 ruled two people; 261,396 trips on the 577
records those 365 verdicts join, each record once. The arkiv page is 32,221
characters of text against the old skin's 314,188 (365 unfolded cards).
Twice during this pass production answered /api/same-person in 38 s and
/api/kpis not at all within 20 s, after eight concurrent loads of this page
(four of them the old skin's 314,188-character render): the shots were
retaken one at a time once it recovered — see the COVERAGE trap on
/api/driver/shift; this endpoint is a second one to load singly.

### #vehicles — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p58/`). No page error, no sideways scroll.

The verdict: 3 moved with nothing paying for it. Money the cars brought in: AED 584,322.60, the payout of 96 earning cars, with AED 91,098.83 of fares on fare-basis channels beside it and not added. A kilometre returns: AED 2.80 over 208,883 booked km. The register: 273 vehicles.

Booked against tracked covers 73 cars: 168,988 km booked and 184,296 km tracked, 15,308 km that the tracker saw and no booking accounts for. The lowest-returning car over 100 km returned AED 1.12 a kilometre.

The live fils scan is clean in both skins. The arkiv page is 11,440 characters of text against the old skin's 9,583.

### #vehicle/overview — 2026-09-24

Production through live-ui on :8611 on a busy plate, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p59/`). No page error, no sideways scroll, and the live fils scan is clean in both skins.

On that car:
* Money in: AED 15,375.18 (AED 932.00 in fares and AED 14,443.18 attributed from payouts).
* Fare per priced km: AED 4.14, 0.39 under the fleet's 4.53.
* Utilisation: absent. No utilisation report covers the car.
* Fares, day by day: AED 24,064.90 on every channel over the window. That is neither Money in nor the Fares tile; see FIX-STATUS P59.
* 307 tracker journeys are named in the channel caption and are no longer an "unknown" slice of service and payment.

This pass caught three things, all fixed before the commit:
* A sixth band tile wrapped alone onto its own line.
* A 57 km rate was drawn as the longest bar.
* The first draft's fares caption said something false.

### #vehicle/drivers — 2026-09-24

Production through live-ui on :8611, on the busy plate from P59, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p60/`). No page error, no sideways scroll, and the fils scan is clean in both skins.

Two people held the car across Bolt, Uber and Yango. Every platform cell is a swatch and an ink label.

### #vehicle/movement — 2026-09-24

Production through live-ui on :8611, on the P59 plate, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p61/`). No page error, no sideways scroll, and the fils scan is clean.

The day replayed is 24 Sept: 141 fixes with a position, 200 km between fixes, and 138 km with a passenger (69%, by FMS's live seat count). The map's lines are still map.js's grey and dashed; that changes with #map. The sandbox has no route to the map tiles, so the base map is blank.

### #vehicle/earnings — 2026-09-24

Production through live-ui on :8611, on the P59 plate, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p62/`). No page error, no sideways scroll, and the fils scan is clean.

* Attributed pay: AED 14,443.18, the same figure the overview's Money in names as attributed from payouts.
* Measured fares: AED 24,064.90 on 408 of 448 bookings. That is the same figure P59's day-by-day caption now names.
* Fare coverage: 91%. Drivers paid: 3.

### #vehicle/safety — 2026-09-24

Production through live-ui on :8611, on the P59 plate, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p63/`). No page error, no sideways scroll, and the fils scan is clean.

The car runs 75.9 events per 100 km, 7.8 above the fleet's 68.1, drawn in the negative colour with its ▲ and sign. It had 4,445 events over the 5,859 km the feed covered. The event bars are in the alert feed's violet.

### #vehicle/compliance — 2026-09-24

Production through live-ui on :8611, on the P59 plate, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p64/`). No page error, no sideways scroll. The car has one document, a Vehicle Registration Form (ACTIVE, 258 d, grey). The old skin's extra text over the arkiv page is the "scroll the table sideways" note, which a table that fits does not need.

### #vehicle/trips — 2026-09-24

Production through live-ui on :8611, on the P59 plate, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p65/`). No page error, no sideways scroll, and the fils scan is clean. The page has 75,700 characters of text against the old skin's 75,506: the same 400 rows.

### #unauthorized — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p66/`). No page error, no sideways scroll, and the fils scan is clean in both skins.

The first pass took 129 s to draw in the arkiv skin against the old skin's 5 s. Two causes were fixed before the commit: the page awaited a 30 s attribution request, and two loading skeletons were never cleared (the shooter waits for skeletons to go). The retake is below.

**The retake** (4 variants, `shots/p66/`) draws in 5–6 s. A 45 s shot (`shots/p66b/`) shows the ladder landed: the flagged table carries *Who the evidence names* beside *Driver that day*. The figures:
* The verdict: 801 journeys moved a car with no booking, out of 13,862 examined.
* Unexplained km: 11,344. Revenue forgone: AED 51,388.32 at the fleet's AED 4.53/km.
* Mean a day: 36, up 5.9 on the seven days before, drawn in the negative colour with its ▲ and sign.
* Inconclusive: 915.

The every-interval total (13,862) is named in the caption under the per-day chart, not drawn on its axis.

### #segments — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p67/`). No page error, no sideways scroll, and the fils scan is clean in both skins.

The verdict: 700 of 801 carry one name, 76 of them narrowed by time. The rungs in km are 1,358.5 / 6,736 / 1,771.4 / 1,050.6 / 427, summing to the band's 11,343.5 km. 59 people are narrowed to. Of the 282 journeys the list holds, all fall inside the status-feed history from 10 Sept; the caption now says that count is a floor.

The first pass drew zeros for the rungs in km and "before it began: 0". Both were fixed before the commit (FIX-STATUS P67).

### #segment — 2026-09-24

Production through live-ui on :8611, on one of the day's unexplained FMS live-seat journeys, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p68/`). No page error, no sideways scroll, and the fils scan is clean.

The journey carried 25.4 km with no booking, 35 min from the nearest (Uber), worth AED 115.50 at AED 4.54/km. Two people held the car that day. The attribution names one person by the last Uber trip on the car, and the page keeps the two apart. The telemetry was 6 fixes, observed fully, with a largest gap of 6 min.

### #safety (three tabs) — 2026-09-24

Production through live-ui on :8611, all three tabs in both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p69/`). No page error, no sideways scroll, and the fils scan is clean.

* Worst rate on the road: 184.77 per 100 km over 348 km, +116.67 on the fleet's 68.1, drawn in the negative colour with its ▲ and sign. The median rated driver is at 94.14.
* 5,272 events fell on a plate-day nobody held the car for; that figure is in the band's note.
* The rated drivers fall 9 / 34 / 26 / 4 across 0–200 in 50s.
* By car, 60 of the 71 cars rated over 200 km of the feed run above the fleet rate.

### #live — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p70/`). No page error, no sideways scroll, and the fils scan is clean.

The verdict: 169 vehicles have a stale fix, of 267 reporting; 237 are tracked with a usable fix and 30 report no satellite lock (in the band's note). Fresh: 98. Silent over a day: 158. Moving: 63. Engaged: 44 of 240. The table sits directly under the band.

### #feeds — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p71/`). No page error, no sideways scroll, and the fils scan is clean.

126 cars are active on Uber (91 Ecosine, 35 Egari). CABMAN seat sensor not receiving: 96, 35 of them on Egari, which has no CABMAN account; that is the hero. FMS seat count not receiving: 52. FMS not receiving: 52. The receiving counts (30 / 74 / 74) are in the second row.

### #map, #map/replay — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p72/`). No page error, no sideways scroll.

**Live.** It needs about 20 s on production before the markers land; the shots were retaken at 25 s. 240 cars are on the map, of 267 reporting; 27 report 0,0 and are not drawn. Engaged: 42 of 240. Moving: 70. Stale: 165, drawn as hollow outlines. The markers are CABMAN violet and FMS lilac by ramp step, and the legend has one row per feed.

**Replay** (a busy plate, 23 Sept). 207 fixes, 339 km from one feed, so the Distance tile is unqualified. With passenger: 24 km (23%, FMS live seat count). Below the map: 206 gaps, the longest 181 min; status words Moving 115, Idle 74, Stopped 18; top speed 116 km/h, and 92 fixes carried no speed. The car has 35 days with a trail, today drawn unfinished.

The sandbox has no route to the map tiles, so the base map is blank.

### #sources — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p73/`). No page error, no sideways scroll, and the fils scan is clean.

The verdict: 17 collectors failed on their last run, with 37 needing attention of 54 runs. Days still owed: 2,052, from 236 refused windows, 44 of them past retention. Rows on record: 1,777,649 across 12 datasets. Stalest scheduled feed: Bolt, 419 h; the freshest, CABMAN, 4 min.

Refusals by provider: Yango 109, FMS 81, Uber 45, Bolt 1. By reason: credential 109, "refused, with no reason given" 81, past retention 44, and one each for a rate limit and a short collection.

### #coverage — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p74/`). No page error, no sideways scroll, and the fils scan is clean.

The verdict: 19 days are missing from the record, across 2 sources with a hole; the worst is Yango, with 17. In the window, 1 day is missing (Yango). The window holds 36,174 rows over 24 days, today unfinished.

The Uber check covers 34 windows at 100% agreement (246,337 on Uber's side, 247,074 on ours) with 0 never stored. The scatter sits on the line.

### #providers — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p75/`), and one field's page. No page error, no sideways scroll, and the fils scan is clean.

The verdict: 8 surfaces would not answer, of 28 probed across 6 providers. 20 answer. 192 fields are not kept (Bolt 71, Hotel 68, Uber 27, CABMAN 14, FMS 12). The refusals are Bolt 404 ×2, FMS 400 ×2, Uber 404 and Yango 403 ×3.

The pass found "Bolt · ecosine:getDrivers" counted as answering on an error-only 200 body (FIX-STATUS P75, not fixed).

### #settings — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p76/`). No page error. The fils scan is clean.

Production read: 2 credentials expired (the fleet-portal refresh token 28 d ago, and the access token the token keeper sets 13.7 d ago). 43 of 47 keys are configured. The next to expire is the Egari portal refresh token in 4.8 d. 4 keys are not set, and 15 are held in the environment. The days-left chart draws 4 credentials; the rest carry no readable expiry.

The old skin at 390 scrolls 2 px sideways on this page. That is pre-existing, and it is left because the old skin is frozen. The Arkiv skin at 390 does not scroll.

### #notfound — 2026-09-24

Production through live-ui on :8611, both skins at 1440 and 390, light and dark (scratchpad `pagephase/shots/p77/`), for `#zzz-not-a-page` and the renamed `#hotels`. No page error, no sideways scroll, and the fils scan is clean. The Arkiv notice is ink with no red dot. `#hotels` still offers Corporate & hotels.

## Page load times on production, and why they are slow — 2026-09-29

The operator: "the database for many pages are extremely slow. What happened?
find out the page load times and understand how we can optimize it."

**How it was measured.** Every view's endpoints, read from the front-end
source the way `bin/page-audit.mjs` reads them, requested all at once as a
browser does, 30-day default window, no cache-buster, anonymous, from this
sandbox (network floor ~0.36 s, measured on `/api/health`, which touches no
database). Two passes: 14:12–14:28Z and 14:43–14:48Z. Detail pages keyed on an
entity (one driver, one car) were not timed. The script is not in the tree; it
is `bin/page-audit.mjs`'s view→endpoint map plus a timer.

| page | pass 1 | pass 2 | slowest call |
|---|---|---|---|
| #live | 24.7 s | 57.1 s | `/api/live` (never cached) |
| #policy | 42.1 s | 0.5 s | `/api/ledger/exposure` (cold, then cached) |
| #same-person | 2.1 s | 24.8 s | `/api/same-person` (never cached) |
| #segments | 23.3 s | 0.5 s | `/api/unauthorized/attributed` |
| #hr-roster | 2.6 s | 18.5 s | `/api/hr-roster` |
| #feeds | 15.9 s | 13.8 s | `/api/vehicles/feeds` |
| #map | 9.7 s | 13.6 s | `/api/live` |
| #safety | 1.6 s | 11.4 s | `/api/alerts/summary` |

63 pages timed: median 2.3 s (the worse of the two passes), 24 over 3 s, 8
over 10 s. A page served from the cache answers in 0.2–0.5 s; the numbers
above are what a first visit, a new window, or a never-cached route costs, and
the second pass ran across the 14:45 rollup, which is why the uncached routes
doubled or worse.

**The API's own slow-query log** (`SLOW_QUERY_MS` 2,500) from the 13:06 boot to
14:08: 1,332 statements over 2.5 s, 14,424 s of query time in 62 minutes —
about four slow statements running at every moment. Median 6.1 s, p90 20 s. 633
of them fell in the five minutes after the 13:06 deploy: the response cache is
in process memory, so every restart serves every page cold. Steady state was
~45 slow statements per five minutes whether or not a rollup was running.
`/api/ledger/exposure` hit the 120 s statement timeout 15 times between 13:09
and 13:17; `/api/driver/unauthorized` three times at 14:03. The rollup's own
`money_event trip_price` step timed out at 13:16 and 14:03. Simple lookups
(the credential banner, `collection_run`) logged 5–7 s: queue time behind the
8-connection pool, not their own cost.

**What keeps the database busy — none of it is a reader:**

1. **The cache is invalidated every five minutes.** Its version is
   `max(collection_run.finished_at) | max(rollup_state.finished_at)`, and the
   CABMAN realtime tick (`*/5`) writes a collection_run. Observed:
   `x-data-version` moved at 14:15:02, the CABMAN tick.
2. **So the warmer never stops.** `api/warm.js` re-requests 89 aggregates
   (19 paths × 4 windows including 365 days, plus the bare ones) one after
   another on every version change. Passes took 1,050, 541, 525, 519 and 733
   s — its own comment expects about a minute — and a pass is always longer
   than the five minutes before the next version, so it runs continuously.
3. **The rollup runs six times an hour and rewrites whole tables.** Every
   quarter hour plus after each 30-minute collection; each pass took 149–313
   s (32% of the hour) and fully DELETEs and re-INSERTs `driver_payout_day`
   (350–675 k rows written per pass in total), `money_event` and
   `driver_lifetime`, then ANALYZEs `trip` and seven more tables.
4. **"Latest per car" is answered from the whole telemetry history.**
   `telemetry_snapshot` holds ~657 k rows (FMS alone ~12 k a day since 21 Aug)
   and grows without bound. `/api/live` sorts all of it with an ORDER BY the
   `(plate, captured_at DESC)` index cannot serve; `/api/kpis` runs `DISTINCT
   ON (plate)` over all of it for every window; `/api/vehicles/feeds` runs six
   correlated `max(captured_at)` sub-queries per car. These get slower every
   day without anyone changing them.
5. **A few routes are expensive on their own:** `/api/ledger/exposure` (42 s
   cold, timeouts at 120 s), `/api/unauthorized/attributed` (23 s; seven
   statements in `Promise.all`, i.e. seven of the pool's eight connections for
   one page), `/api/reconcile`, `/api/analyst/brief`, `/api/optimise`,
   `/api/geo/corridors` (5–6 s each).

The data is not large — ~625 k trips, ~597 k alerts, ~657 k telemetry rows on
a 2 vCPU / 4 GB database — which is why the ordering of the fix list is
"stop the background work, then the scans, then size", not the reverse.
Direct database access (pg_stat_statements, EXPLAIN, bloat) was not available
from this sandbox, so per-statement plans are inferred from the SQL, not read.

**What was done about it, the same day** (docs/FIX-STATUS.md "Page load times
and the map", traps 36–38 in docs/COVERAGE.md). No stored row is written,
moved or deleted by any of it:
the cache version skips the CABMAN realtime tick; the warmer does one full pass
at boot and then the 30- and 7-day windows at most every 30 minutes; stale
refreshes run two at a time; the safety-net rollup runs at :15/:45 only; the
live map and the KPI vehicle counts read each car's newest fix through the
index instead of sorting every fix; three partial indexes (schema_v94) serve
the feeds page's seat lookups. The map tiles, broken since 2026-09-28 by
`Referrer-Policy: same-origin`, send the site's origin.

**After the deploy (83374a15, f6a8aed, 2026-09-29), the same two passes.**
The first ran at 16:24 on a cache the boot warm pass had filled for its 89
keys and nothing else — so every other page was a cold first visit, the case
that matters. The second ran at 16:27–16:30, across the start of the 16:30
collection.

| | before (worse of 2 passes) | after, pass 1 (cold) | after, pass 2 |
|---|---|---|---|
| median page | 2.3 s | 0.9 s | 0.2 s |
| pages over 3 s | 24 | 13 | 0 |
| pages over 10 s | 8 | 2 | 0 |
| #live | 57.1 s | 1.0 s | under 1 s |
| #hr-roster / #same-person | 18.5 s / 24.8 s | 1.0 s / 4.0 s | 1.3 s at most |
| #feeds / #map / #safety | 15.9 / 13.6 / 11.4 s | 3.8 / 4.4 / 1.6 s | under 1 s |

A whole walk of the product took about two minutes instead of about fifteen.
Still slow on a COLD visit, and next: #policy (`/api/ledger/exposure`,
36.5 s — it sums every cash trip twice through the trip_cash view) and
#segments (`/api/unauthorized/attributed`, 16.2 s — seven statements at once);
then #supply 9.5 s, #performance 6.4 s, #optimise 6.3 s, #corridors 5.9 s.
Each is served from the cache in well under a second once visited. Rewriting
the first two properly wants their plans on production data.

## The credential banner folded to one line — 2026-09-30

Production's banner carried three stopped Bolt credentials and Yango's refused
console: 314 px above every page on desktop Arkiv, 887 px on a phone. At the
operator's word it now folds to one line on every page (46 px; Classic 45 px)
— the dot and the errand sentence, cut with an ellipsis — and "Show details"
opens the rows, the "as of" and the Set up link unchanged. Screens taken on
the working tree against production data (bin/live-ui.mjs), desktop 1440 in
both skins and phone 390, folded and open; the phone's open rows stack one
cell under another as before.

## The revenue target on Today — 2026-10-02

A pass before deploying, on the working tree: a scratch bridge on :8300 that
serves api/public and proxies every /api route to production, except
/api/target and /api/export/today.xlsx, answered from a local copy seeded to
production's measured 1 October (101 cars in the 7 days to it, AED 52,103.03,
843 trips) with a 1.6M target saved (the operator's figure then; October went out
at 1,705,000). Desktop 1440 (Arkiv light and dark,
Classic), desktop 960, phone 390, and #drivers. Every view: no page error, no
sideways scroll, no "undefined"/"NaN"/"null" in the panel; the panel on the
Today pages only; "Excel ⤓ today" on Today, the money workbook's "Excel ⤓"
on Drivers; the workbook downloaded from both buttons and read back.

Found and fixed in the pass:
- The panel landed UNDER the page title: the Arkiv shell (shell.js) prepends a
  fixed list of hosts and leaves any other where prepend() leaves strangers.
  It is named in that list now, above the strip; test/arkiv_shell.test.mjs
  pins the order with it (77 pass).
- A rule before the first cell, and down the phone's single column: arkiv.css
  restated the whole cell border at a higher specificity than app.css's
  width rules that remove it. Arkiv now sets the colour only; the frame is on
  the desktop host (#targetNow) and not on the phone card that shares the
  classes.
- The Set up preview divided a month's first save by the days LEFT (AED
  10,333.33 a car a day for a save that stored 10,000.00); the browser check in
  test/access_pages.test.mjs §11 caught it.

### The trips chart — 2026-10-02, the same bridge

"There should also be a minimum 12 trips per day per active driver. there
should be a similar chart for that too." Re-run with the target at 1,705,000
(AED 544.55 a car a day over 101 cars; 1 October planned at exactly 55,000.00).
The same six views, both bands drawn on every Today view and neither on
#drivers. Read off the panel at 1440, both skins, light and dark: revenue
yesterday "▼ Under by AED 2,896.97" (55,000 − 52,103.03), today "AED
55,096.57 to earn" (55,000 + 2,896.97 ÷ 30), the month AED 1,705,000.00;
trips yesterday "▼ Under by 525 trips" (843 of the bridge's 114 active × 12 =
1,368), today "1,380 trips to complete", the month "▼ 7.4 a driver a day" —
every red value the skin's --critical (#961111 Arkiv light, #D65044 dark,
#901D38 Classic), today in ink. One legend for both strips. No page error,
no sideways scroll, no "undefined"/"NaN"/"null" in either band or either
phone card.

Found and fixed:
- The phone strip's days were links 14px tall — test/phone_arkiv's 44px
  thumb rule failed on `a.tg-d` at 390 and 360. Thirty-one squares in 390px
  are eleven pixels wide whatever their height, so on the phone the strip is
  a chart and links nowhere; the desktop keeps its links.
- A day that met the minimum to the trip read "▲ Over by 0 trips"; it reads
  "▲ Met exactly".
- The strip's 10px day numbers, and `font-size:0` to hide them on a narrow
  screen, were literal sizes off the type scale (test/type_scale): --t2, and
  pushed out of the square with text-indent instead.
- On the Arkiv phone the target cards now lead Today, ahead of the live bar
  the redesign plan put first; test/phone_arkiv says so in the order it pins.

### On production — 2026-10-02, after the seed

The same six views through bin/prod-mirror.mjs (production's own bytes):
both bands on every Today view, "▼ Under by AED 2,896.97", "AED 55,096.57 to
earn", "AED 1,705,000.00", "▼ Under by 669 trips", "1,488 trips to complete",
"▼ 6.7 a driver a day", "12 trips a day"; red in each skin's token; no page
error, no sideways scroll, nothing undefined; neither band on #drivers; the
phone's two cards above Today so far.



### The first page — 2026-10-02, after the operator's correction

Re-run on the bridge (production's 1 October, the 1,705,000 target, today's
60 bookings unpriced as Uber's are, an intraday collection at 08:35): the
bare address and #target open Target; Today's tabs are Target, To-do list,
Fleet activity, Today vs yesterday, Analyst; #insights is under Work. Arkiv
1440 light and dark, Classic 1440, Arkiv 960: the month's cells and strips,
nine rows of the month in figures, five cells for today, both hourly panels
with 24 rows each; no page error, no sideways scroll, nothing undefined.

Found and fixed:
- Side by side, the two hourly tables ran into each other at 1440 (seven
  columns of money in half the width; Classic scrolled sideways 82px). One
  above the other, each the page's width.
- An hour that asked nothing and did nothing read "▲ On target"; it reads
  "— nothing asked".
- "−0 trips" from a rounded catch-up; zero is zero.
- "This hour" printed the catch-up with no word for what it was; it reads
  "AED 2,442.83 more by 09:00", with the hour's own target beside it.
- The hourly chart, drawn 720 wide and shown 1,300, doubled its labels; drawn
  at the width it is shown at.
- The cut: first the oldest last run of every channel that ran today, which
  the bridge pinned at 01:20 (the nightly catch-up) — trap 46.

On production the same day (29ffc19), the figures were right and one verdict
was not. At 12:08 the page called the 11:00 hour "▼ Under" and the day
AED 2,344.78 behind, while the 12:00 hour held 0 trips of a usual 40 after
a collection with every channel in. An hour holds the trips requested in
it, and Uber files a trip once it is over: 20 / 37 / 55 minutes after the
request (161 trips of 1 October; the same every one of the 28 days before)
— trap 47. Now each hour gone and "due by now" are read against what the
usual day had reported by the same clock; the hour just gone is "still
arriving", its bar grey, its words "▲ On pace so far" or "▼ Short by … so
far", and it turns over or under when it settles.

#target is not in test/routes_list.mjs, so the route sweeps (spacing, smoke,
render audit) have never walked it; adding it there would fail
arkiv_classic_frozen, which holds a pre-Arkiv recording of every listed route
and the page has none. Measured instead with spacing.test.mjs's own MEASURE
against the mock at Arkiv 1440, Classic 1440 and Arkiv 960: Classic put the
month's note as a bare span 3px above the panel body (minimum 10). It is the
panel's caption paragraph now; 0 pairs under 10px in all three.

On production after 31fce4c, at 12:31: "due by now" read like for like —
revenue ≈ 17,176.69 done against 16,065.14 the usual day had in by then
(1,111.55 ahead), trips 275 against 429.3 (154.3 behind) — and the hour
just gone (11:00) read still arriving. But so did 03:00 (trips 97.8% in),
and 08:00 to 10:00: the usual day had 95.3–100% of the hours 00:00–10:00 in
by 12:31, the rest arriving overnight or later, so a fixed 98% line never
let them settle. An hour now settles when the usual day stops adding to it
(under 2% more within the hour), and is judged against what the usual day
had in of it by then.

After 1a3f296, at 13:01: 00:00–10:00 settled, 11:00 still arriving on the
trips panel, 10:00's revenue "on pace" below its target. And one more lag:
the answer counted the 12:00 hour at 37 trips against 14 due — the 13:01
Uber run had stored trips ending 12:59 but not yet written its finish, so
the cut still read 12:41. The cut now follows the newest row stored.

### The phone's Today — 2026-10-05

Audited on production (390px) before changing: two month cards, today so
far, the month window, cancellations, "151 unauthorized trips" as a link, †
absences. Nothing about the hour, nothing about who drove. Added after the
month cards: today against target, revenue and trips by hour (six hours
around now, the day as a 360px chart), and who drove since yesterday. Found
on the mock: the hours table ran off the right edge (verdicts cut), the
chart's 00:00 label was clipped, in-card section heads were overlapped in
Arkiv (phone_arkiv's own check). Fixed: a wrapping three-column table, the
first label anchored at its bar, caption lines for the sub-lists.

## #feeds — a count of cars receiving no data at all (2026-10-06)

The operator: "it should also show a number of vehicle which is not receiving
any data whether fms or cabman". There is now a seventh count, **Receiving no
data at all**: no CABMAN seat sensor, no FMS seat count and no FMS reading in
the window.

- **Arkiv:** it is the hero of the "not receiving" row (two of six columns
  plus three tiles, one line at 1440).
- **Classic:** it is the first tile.
- **Sub-line:** the window, the split by fleet, and how many never sent
  anything at all (every feed `never`, or no account for the fleet).
- **Table:** each such car says "no data at all" or "no data ever" under its
  plate. The endpoint already lists these cars first, because it orders by
  how many feeds a car is receiving.
- **Data:** `/api/vehicles/feeds` gains `totals.no_data {vehicles, never,
  fleets}` and the per-row flags `no_data` and `no_data_ever`. The page
  works the count out from the rows when an older cached answer has no total.

Tests: arkiv_fleet 259 (the old page fails 256/3); vehicle_feeds 53 (the old
route fails 51/2).

**In both skins, by the operator's word ("put it in both", 2026-10-06).** The
old skin's frozen rendering of #feeds was re-recorded from the working tree
with `RECORD=1 ONLY=feeds` (test/arkiv_classic_frozen.test.mjs; only that
entry moved). test/vehicle_feeds_page.test.mjs reads the plate from the first
line of the Vehicle cell, because the cell now also carries the marker. It
asserts the Classic tile (2 on the mock, "1 never sent anything") and both
markers. The page from before the tile fails it 39/3.

## #month-target — built 2026-10-08

Rendered against the mock with both clocks frozen (2026-10-08T08:00Z):
Arkiv at 1440 and 390, classic at 1440, and `#month-target/2026-08` (a
finished month) at 1440.

- **Page errors and layout:** no page errors, no console errors. No
  horizontal scroll at 390: tables scroll inside `.tablewrap`.
- **Excel button:** "Excel ⤓ month" in the top bar. "Excel ⤓ every driver"
  downloads `month-target-2026-10-as-of-2026-10-08.xlsx`.
- **Money/trips switch:** works. `aria-pressed` follows the list.

What was seen and fixed before commit:
- A finished month said "over 0 cars" and showed paces over 0 days left.
- A day a channel had not delivered was put down to Uber's fares.

Details are in FIX-STATUS MT.

What the page shows that the Target page does not:
- Every day's target as an outline beside its gross, with the gap printed
  in thousands over each judged day.
- The month added up day by day, with both paces drawn to its end.
- Every active driver against their share.

At a 390px width, the chart drops the per-day figures rather than overprint
them. The table under it carries every figure to the fils.

### #month-target on production — 2026-10-08, 2ae61a4

Rendered through `bin/prod-mirror.mjs` (production's own bytes) in Arkiv and
classic at 1440:
- **No page errors.** Five cells, both paces, 30 rows in the list. The
  switch to trips works, and the top bar's button reads "Excel ⤓ month".
- **One fix (MT-4).** The days table's trips column printed "▼ -736": a
  coloured figure with no word, a doubled sign and an ASCII hyphen. It now
  reads "▼ 736 under".
- **One finding left to the operator.** Second person records of drivers
  who drove under another name sit at the top of the money list with
  AED 0. See FIX-STATUS MT.


## Driver Activity tab and day page — unbooked journeys (2026-10-14)

Rendered against the mock with `/api/driver/unauthorized` answered by
test/unbooked_marks.test.mjs's synthetic body (a ride two readings saw, a ride
its readings disagree about, a candidate-only ride), both skins, 1440 and 390:

- Activity: one mark per ride on its own day at its time, solid / hollow; the
  key gained the two forms. Found and fixed: the key listed both forms while
  the mock's own rides all fell on days with no bar — it now names only what
  is drawn.
- Day page: the "unbooked journeys" row sits above the ruler on the band; the
  rides are in the job list at their start, the 10:00 one after the
  "waiting 2h 44m" it happened inside. Found and fixed: the wait still read as
  plain waiting — it now names the ride inside it.
- 390 px: the day list ran sideways — classic 405 on the BASE tree already
  (`.dday-leg` floor of 19rem = 304 px), Arkiv 394 once the unbooked entries
  added 10 px of padding. Fixed in app.css; both measure 390. Activity at 390
  measured 390 in both skins.

To repeat: the script shape is test/unbooked_marks.test.mjs's `open()` with a
`page.screenshot` per element (`.unbooked-note`'s panel, `.dday-unrow`'s band,
`.dday-list`) and a scan for elements whose right edge passes `innerWidth`.

## #compare — people at work and revenue, hour by hour (2026-10-16)

Rendered against the mock (`/api/compare` gained the hourly fields and
`revenue_basis`; today cut at 13:15 with three hours holding an Uber estimate,
the earlier day settled), Arkiv at 1440 and 390, the old skin at 1440:

- Both panels draw two rows on one scale; the ten hours after the cut are the
  absence outline in Arkiv and the hatched band in the old skin, and the
  captions name the form ("drawn as an empty outline, not as zero").
- The three estimate hours are hatched in Arkiv and hollow-dashed in the old
  skin — two different marks from the absence in each skin, and the caption
  names whichever is drawn (`drawnNoun('unfinished')`).
- Found and fixed before commit: the first caption printed revenue in whole
  dirhams (AED 760) through a local helper; money is to the fils on this
  product (COVERAGE traps, 2026-09-23), so the axis and captions go through
  `money()` — "AED 760.00 — AED 430.00 on record and AED 330.00 estimated for
  6 Uber bookings not priced yet, at AED 55.00 a booking over 14 settled days".
- 390 px: the document measures 390 in Arkiv; the axis keeps four ticks.

To repeat: serve `mockapi.mjs`'s app, open
`/?ui=desktop[&skin=classic]#compare/2026-08-25/2026-08-24`, wait for a
`[data-rise]` bar inside the "Revenue, hour by hour" panel, and screenshot the
two panels found by their h3; `test/compare_hours.test.mjs` asserts the same
against the real route.

### On production — 2026-10-16

Through prod-mirror (production bytes, production API), #compare today
against yesterday, Arkiv at 1440 and 390, the old skin at 1440, and Egari
alone for 15 against 14 October in full:

- Both panels draw on all four; no page error; nothing undefined or NaN; the
  document measures its viewport (390 at 390).
- People: today peaked at 40 at 10:00 and yesterday at 64 at 18:00; the
  caption names both and links Online by hour.
- Revenue: the caption reads "By 14:30: AED 19,457.89 on Oct 16 against AED
  20,794.20 on Oct 15", the day split as on record and estimated, the settled
  day "all of it fares on record".
- Found: 00:00 and 01:00 today were hatched as holding an estimate, though
  their only unpriced bookings were rider cancellations — the estimate was
  spread over every unpriced booking. Fixed (FIX-STATUS CMP-H7): it lands on
  finished rides without a price, which were all at 13:00–14:00. Found on the
  API pass before it: Egari alone drew AED 26.07 on a settled day for two
  complimentary hotel rides (CMP-H6).


## #low-performers and #watchlist — rebuilt 2026-10-19

Rendered against the mock (`/api/lowperf` and the watch routes compute with
`lowperfOf`/`watchOf` over the Month target mock's fleet, with every eleventh
driver at AED 17 a trip so all three bands are filled, two hotel-only drivers,
one mostly-hotel and one who stops driving five days before the end), Arkiv
and the old skin at 1440 and 390, the phone app in both skins, and the print
view as a PDF:

- No page error, no request over 400, and the document measures its viewport
  at every width (horizontal overflow 0).
- Found and fixed before commit: five head cells wrapped the fifth onto a row
  of its own — the bands went into the first cell's line; the written line
  repeated the columns beside it ("Earned AED … of …, active 17 counted days,
  … trips") and read "up 0 points … moved +0" — it now says only the days off
  and the move in words ("improving last week: up 40 points, everyone else
  held"); at 390 the written line made every row a screen tall — it is hidden
  under 760 px (its trend is in the cell beside it).
- The grid reads like the bottom-45 day-by-day PDF: each day's fares shaded
  against that day's own share, "off" in words, an uncounted day's column
  hatched with its reason on hover, the save day ruled on a watch list.
- Print, found and fixed before deploy: the first PDF came out US-letter
  portrait, and with a CSS named page (`page: lp-land`) on the page's block,
  then on `:root:has(.lp-page)`, Chromium broke the sheet where the name
  changed — sheet one was the shell's header and the credentials banner
  stretched over the whole page, the list starting on sheet two (bisected by
  overriding `page:auto` on everything: the break went). The landscape A4 is
  now a `<style>@media print{@page{…}}</style>` the page adds while open and
  removes on the next navigation or before any print with the page gone:
  Low performers prints 9 landscape sheets with the head on the first, a
  watch list 3, and #month-target still prints as before.
- Also found: the router clones `#view`'s attributes onto the next page's
  root (`freshView`), so the first draft's `lp-page` class on `#view` would
  have followed the reader to every later page; the page's content now sits
  in its own `.stack.lp-page`.

To repeat: serve `mockapi.mjs`'s app, open
`/?skin=arkiv|classic#low-performers` and `#watchlist/1` (and
`/?ui=phone#low-performers`), wait four seconds, screenshot full page; print
with `emulateMedia('print')` and `page.pdf({ preferCSSPageSize: true })`.

### On production — 2026-10-19, 5cc44db

Through prod-mirror, #low-performers and #watchlist in Arkiv and the old skin
at 1440 and 390, the phone in both skins, and the print as a PDF: no page
error, no request over 400, document width equal to the viewport everywhere.
The head reads 69 of 105, 15 · 28 · 26, short AED 180,196.45, everyone else
124.1%; the print is 13 landscape A4 sheets with the head on the first. The
old-skin phone sat on its skeleton for the first 12 seconds of one shot —
the list takes 5–7 s to compute — and filled on a 30-second wait. Found: the
written line's "improving … down 7.1 points" (FIX-STATUS LP), reworded.

### More granular — 2026-10-19 (FIX-STATUS LPG)

Against the mock (its bundle now carries each day's first request, last
drop-off, minutes on jobs, km, bookings, abandons, Uber minutes and the hours,
with every eighth driver starting at 13:00), Arkiv and the old skin at 1440
and 390, the grid in each of its five figures, one driver opened, the phone in
both skins, and the print as shown and with every driver opened:

- Found and fixed before commit: at 390 the weekday and hour tables pushed
  the page 58 px (Arkiv) and 80 px (old skin) sideways — their frames now
  scroll; the opened driver inherited the list's right-aligned numbers, so
  the causes and figures hugged the right edge — left-aligned; in the old skin
  the opened driver was as wide as the list and scrolled with it — it is now
  held to the list frame's width and pinned to its left edge (released in
  print); the rows under the grid's head printed fares under a column of
  start times or hours — they now print the figure the cells print, and the
  "% of target" view printed an uncounted day's fares as if a share —
  now a dash; a "no single cause" chip on 18 of 37 rows was noise — the list
  shows only causes, the opened driver says why none stands out.
- The print as shown: 13 landscape A4 sheets, the head and the causes on the
  first; with every driver opened (37): 55 sheets, each driver's days kept
  whole where a line a day fits.
- No page error, no request over 400, no sideways scroll at either width;
  every figure in the grid links to `#driver/<id>/day?on=<day>`.

To repeat: the mock as above, `node lp_inter.mjs` (open the first driver,
click each figure, screenshot the frame) and print with `emulateMedia('print')`
before and after clicking every `[data-open]`.

### The grid to the fils, and fitted to the printed page — 2026-10-20 (FIX-STATUS LPG10, LPG11)

Against the mock (`PORT=8099 node mockapi.mjs`), Arkiv, after the fares in
the grid took their fils:

- 1440 wide: the grid is 1,368 px in a 1,368 px frame. The two averages are
  on screen with no sideways scroll, and every row label reads in full
  ("ASKED OF EACH, AED").
- 390 wide: the grid is 1,250 px in a 354 px frame (795 px in whole
  dirhams). The frame scrolls, as it did before; the page itself does not.
- Print, as a real PDF (`page.pdf({ preferCSSPageSize: true })` after a
  dispatched `beforeprint`):
  - 19 days print at zoom 0.872.
  - All of September (`#low-performers/2026-09-01..2026-09-30`, 30 days)
    prints at 0.593, small but whole.
  - On both, the averages column ends inside the sheet.
  - The rows under the head repeat on every sheet the grid runs onto.
  - Without the fit, the 19 days measured 1,206 px on a 1,054 px sheet. In
    whole dirhams they had fitted to the pixel.
- Found and fixed: in print the head's row labels were cut to "ASKED OF
  EACH, A…", losing the only place the unit is named. They now wrap.

To repeat: as above, then `pdftotext -layout` to find the sheet carrying
"Average a day" and `pdftoppm -r 110` to look at it.

### Speed — 2026-10-20 (FIX-STATUS LPS)

The page took 12.4 s on the desktop and 12.2 s on the phone from navigation
to the first row drawn; `/api/lowperf` was uncached and 6.2–7.7 s of that.
After `92779d9` (deployment `c358d4d8`): **4.96 s and 1.82 s**, every panel
filled, no page error, the same 70 of 105 at both widths.

The desktop's remaining time is the shell's, not this page's: the list is
asked 4.4 s in and answered 0.2–0.8 s later. Before it, ~90 ES modules load
(~2.7 s through the mirror) and `/api/auth/me` answers (1.9 s in this run).
HANDOFF §4.1 has what is known about that call.

To repeat: `node bin/prod-mirror.mjs`, then a fresh Playwright context per
width at `http://127.0.0.1:8200/?ui=desktop#low-performers` (1440×900,
wait for `#view .lp-grid, #view table tbody tr`) and `?ui=phone#low-performers`
(390×844, wait for `.m-row, .m-card, [data-pk]`), timing from `goto` to the
selector and recording the `/api/lowperf?` request's start and finish. The
mirror passes no `x-cache` header; read that with curl against production.

## #feeds — the CABMAN table, seat sensor and movement (2026-10-20)

Against the mock, which runs the route's own `cabmanSeat()` over a synthetic
week with one car per verdict, on Arkiv at 1440 and 390 wide and Classic at
1440:

- The panel sits under the table above at all three. It has eight rows, no
  page error and no sideways scroll; at 390 each car is a card with labelled
  lines.
- Found and fixed: the control bar said "judged on the last day", which is
  not true of a 7-day table, and now names both tables. The page's source
  line said no booking is read here; it now names the one table that reads
  bookings.
- On production data, through the function (not yet rendered on production,
  which is not deployed): 46 cars. 14 silent, 1 not moving with the car,
  6 pads reading nobody, 3 missing passengers, 1 too few, 5 with nothing to
  check, 16 working.

To repeat: `PORT=8099 node mockapi.mjs`, then `#feeds` at 1440 and 390 in
both skins (`?skin=classic`), screenshot `[data-panel="feeds-cabman"]`.

### On production — 2026-10-20, `6368228` (deployment `32850f02`)

Rendered through bin/prod-mirror.mjs, which serves production's own bytes and
was checked to serve `fleet-936fdefe51ad`, the shell hash of `6368228`:

- **What rendered:** `#feeds` in Arkiv and Classic at 1440 and Arkiv at 390,
  and `#low-performers` in the same three. No page error, no API response
  of 400 or more, no sideways scroll on any of them.
- **The CABMAN table:** 52 rows, 18 silent units first among the working
  cars. The verdict sentences are the corrected ones ("62 bookings in the
  last 7 days" for L45240, whose unit went quiet on 2025-12-07).
- **The Low performers grid:** prints fils; the print fit is 0.781 for 20
  days; a driver's detail opens.
- **Found on production and fixed in between:**
  - The "since its last reading" sentence (`bb96140`).
  - Hotel pickups read "not moving with the car" (L27976). The car was
    waiting at the terminal (`b2c1a56`).

  Both are in FIX-STATUS CST (N1, N2b).
- **First-paint times through the mirror:** `#feeds` 3.7–13 s, and
  `#low-performers` 3.3–10.7 s. The time is spent in `/api/lowperf`.

## Verbosity — 2026-10-22: a dashboard that read like a manuscript

The operator: *"audit every page. It feels the site is extremely verbose. People have to read
through everything to understand what is being shown and what the action points are … It's not
a dashboard, it's a manuscript."*

**How it was measured.** `bin/prose-audit.mjs` walked 141 routes on production through
`bin/prod-mirror.mjs`, at 1440×900, and classed every visible text node as prose, table cell,
tile figure, tile label, heading, control or chart. Hidden text and tooltips were not counted.
The 40 longest prose blocks per page (103,370 words) were then sorted by purpose with keyword
rules, so read those shares as proportions, not counts.

| measure, median page | before |
|---|---|
| visible prose | **620 words** (budget 120, docs/UI-REDESIGN-PLAN.md); 129 of 141 pages over it, 30 over 1,000 |
| first screen | 110 prose words against **5** figures; 30 pages show no figure there at all |
| prose before the first figure | 54 words |
| height | 3.9 screens; 46 pages over 5 |
| longest visible block | 74 words (157 on #payouts) |
| shell share of the first screen | 42% (375 of 900 px: masthead, two rows, banner, control bar, Today strip) |

What the long blocks were for: explanation 53%, method 17%, why a figure is absent 13%, scope and
filters 13%, **what to do 3%**, history of fixes 1%. The causes, each repeated across the site:
the same shell on every page; method above the data (2,092 caption paragraphs on 141 pages);
every absence explained in full where it occurs; table names on screen; glance paragraphs that
retell the tiles; cards where a table would do (1,362 tiles on one group page).

**The demo, then the build.** A demo of 106 pages was built from a production snapshot, with a
Now/Proposed switch: generic rules for every page, plus a hand-written answer line and Act-on
strip per page, checked by a second reviewer (171 corrections) and by a script that every number
on the page survived. The generic rules alone took the median page from 614 visible words to
194 and its longest visible block from 74 words to 15. The operator then asked for it live.

**What shipped (FIX-STATUS FOCUS).** The generic rules, as `api/public/focus.js` plus a block of
`arkiv.css`, under the Arkiv skin. Nothing is removed or moved: a long explanation is marked and
hidden until its panel's "ⓘ notes" opens it in place. The first caption under a panel's heading
and every warning stay visible, cut to one line; tile sub-lines over 8 words are cut to one
line; blocks of 15 words or fewer and blocks that are mostly figures stay as they are. The
masthead loses its second line, the control bar's "does not apply" sentence becomes its
tooltip, and the Today strip is one row of figures outside the Today pages. The ⓘ button in the
control bar shows every word again (fleet.focus). Never folded: errors, empty states, what a
role may not see, the identity card, phone-only lines; a statement that a figure is absent,
refused or missing, and a block that links somewhere, stay visible cut to one line; a panel
with no figure in it keeps its first line. Measured through `bin/live-ui.mjs` against
production data, folding off → on: #payouts 2,327 → 976 visible words, #overview 861 → 362,
#low-performers 508 → 148 (cut lines still counted whole).

**Not shipped yet:** the answer line and the Act-on strip computed per page from live data
(the demo's were written from one snapshot), tile values that are whole sentences, cards that
should be tables, and the phone build (`/m/`), which has its own stylesheet.

## Rows cut to one line — the focus pass on layout rows (2026-11-11)

The operator sent a screenshot of a driver's day: "unboooked journey in the drivers page are not
properly formatted and doesn't show actionable data. audit, fix." The rows read "16:40…", the end
time printed over "UNBOOKED JOURNEY · FROM", a "TO" with nothing after it — and the two jobs above
them the same, "PICK-UP" and "DROP-OFF" with no address.

**The cause, measured in the browser on production** (`bin/prod-mirror.mjs`, the day of 10 Nov 2026
for the driver on L59841): each row carried `data-fx="lead"`, and arkiv.css cuts every lead to one
line (`-webkit-line-clamp:1; overflow:hidden`) — 105 px of row shown as 50. focus.js judges text
with no prose block around it by the nearest div, and for a row's "open ↗" link that div is the
whole row: over 15 words, sparse in numbers, holding a link → "lead". Not the rows' own CSS.

**The sweep** — `bin/focus-rows-audit.mjs`, every route in test/routes_list.mjs plus the pages it
does not carry, 143 pages, Arkiv, focus on, every marked element that holds block children:

| page | marked | what it did |
|---|---|---|
| driver day (10 Nov, L59841) | 7 × `div.dday-job` lead — 5 completed jobs and both unbooked journeys | each cut 105 → 50 px: addresses, km, fare, outcome, places, links gone |
| `#segments` and its 6 filtered forms | 1 × `div.pbody` lead — the attribution chips | switched to the clamp's box model; nothing cut at 1440 |
| `#feeds` | 2 × `div.cap` (absent, fold) | **not this fault**: `.cap` is a BLOCK the selector names, folded by design |

Every other mark on every page was a real prose block. **Fixed** in focus.js ("A ROW IS NOT A
PARAGRAPH"): when the fallback climbs to an element holding blocks, it is a layout, not prose,
and is not judged; a BLOCK the selector names is judged as before. **After**, the same sweep on the
working tree (`bin/live-ui.mjs`): only `#feeds`' two captions, as designed. Mark counts per page
equal production's on every page but those eight, once slow pages are given the same settle (three
pages first read 2 → 15, 2 → 23, 20 → 24; side by side at `SETTLE=8000` both servers read 15, 23,
24 — the first read had caught them before their panels arrived).

**The rows themselves** (FIX-STATUS UBJ): an unbooked journey now prints, on its face, the seat
count, the fares forgone at the day's stated rate, the nearest booking (and whether it ever ran),
the rung beside the pill — each absent with its reason when the reading cannot give it — with the
car linked to its movement on the day and the journey as the way onward. An independent review
found six faults in the first version (UBJ7), all fixed. Screenshots at 1440 (Arkiv and Classic)
and 390, against production's own data: every row a grid, none clipped, no sideways scroll.

To repeat: `node bin/prod-mirror.mjs &` then `node bin/focus-rows-audit.mjs http://127.0.0.1:8200
/tmp/fx.json`; compare a working tree on :8100 with the same `SETTLE`.

## SPK — the hero sparklines, rendered at 1280 and 390, light and dark (2026-11-12)

**How.** `/api/history` is not on production yet, so `bin/live-ui.mjs` cannot show it (production
answers the path 404, which the pages turn into "No line. The history did not load for this tile
just now — the figure above is unaffected."). The pass ran instead against the REAL handlers
(`test/mount.mjs`) over PGlite: `test/fixture.mjs`'s fleet, plus 40 days of synthetic Uber roster,
timeline and trips and 95 days of cash and priced Bolt and hotel work on a named person spine, then
the real roll-up pass (`refreshRollups`), served on :8307 from a scratch script; Chromium through
`test/browser.mjs`, service workers blocked, `Asia/Dubai`, Arkiv. Pages: #online-time,
#performer/‹a Bolt account›/‹last Monday›, #deposits, #cancellations — 16 renders.

**What each drew.**

- Every page made exactly one `/api/history` request, beside its own, and drew its line in ink
  (rgb(10, 10, 11)) in light and near-white (rgb(240, 240, 241)) in dark. Nothing went sideways at
  390, and no page threw.
- #online-time: Late, 30 Oct – 12 Nov, 13 of 14 days drawn; today left out, with its reason in the
  line's caption.
- #performer: Money, the 12 weeks ending with the page's week, all 12 drawn, under the economics
  delta and above the basis line.
- #deposits: the ceiling and Drivers carrying a ceiling, 12 weeks each. The carriers' line is flat
  where the count did not move — a true line, not a missing one.
- #cancellations: 1 – 12 Nov, 11 of 12 days drawn (today out), on the Cancellations tile beside the
  Dropped-a-job hero.

**Found and fixed: the end mark of every glance-tile line was a dash** (FIX-STATUS SPK10). The svg
stretches with `preserveAspectRatio="none"` and a circle's radius is geometry, not stroke, so the
end "dot" measured 14.7 × 4.0 px on a hero tile at 1280, 13.4 × 4.0 at 390 and 6.6 × 4.0 on
#overview's tiles. It is now a round capped stroke on every glance line — these four pages and
#overview's, #finance's, #reconcile's, #demand's and #causes' — checked in a 3× close-up before and
after. The phone keeps its circle.

**Found, not fixed: #cancellations' chips govern nothing.** `/api/cancellations` reads the window
alone (COVERAGE, the SPK traps); the line therefore asks for the tile's own scope.

**A stale line in the audit.** "Only #overview draws one" — #demand, #finance, #reconcile and #causes
already drew a hero line from their own payloads; they keep it, and make no extra request.

To repeat the checks without a server: `node test/history_sparklines.test.mjs` (the mock, 57 checks:
one request per draw, the runs, the end mark, the caption, 390, dark, Classic, every absence) and
`node test/history_routes.test.mjs` (the route against `/api/online-time`, `/api/cancellations`,
`/api/trips/daily` and #deposits' own sum, 62 checks).

**The review's pass (2026-11-12).** The same four pages against `mockapi.mjs` on :8357, Chromium
through `test/browser.mjs`, Arkiv, 1280 and 390, light and dark — 16 renders on the builder's
head and 16 after the review's fixes, plus #deposits with its cash values withheld by the gate at
both widths. Every render: no page error, exactly one `/api/history` request, no sideways scroll,
no `NaN`, `undefined` or `null` in the text, no glance-band target under 44 px, the end mark round.
The withheld render prints the gate's sentence where the line would be ("No weekly line. Not shown
to your role: driver cash. …"), wrapping inside the tile at 390. Tile sub-lines clamped to one line
are the focus layer's long-sub rule (`focus.js`, with the full text as its title), not this
change. The two defects the review fixed were not visible to a reader with every class: the
history refused to the Cash desk and the HR officer, and a failed load of `history.js` holding
#online-time's tiles back (FIX-STATUS SPK15, SPK16). Now 64 checks in `history_sparklines` and 71 in
`history_routes`.
## ARK rendering pass — chips, row marks, theme colours, the five contract pages (2026-11-12)

What was rendered: the working tree against the mock (`mockapi.mjs`) in Chromium, Arkiv, desktop
1280 light and dark and the phone build at 390, `timezoneId` Asia/Dubai, service workers blocked
(the worker has its own pass below). "Before" is HEAD's `api/public` served by
`express.static` in front of the same mock (`git archive HEAD collector/api/public | tar -x -C
<dir>`). Signed-in pages used a synthetic Owner fixture (`@example.test`).

| Page | Width / theme | Found | Done |
|---|---|---|---|
| `#trips` | 1280 light, dark | every row a 3px rule in its channel's colour in the first cell's gutter (gold Hotel, blue Uber), beside the pinned column's 1px rule; the row untinted; the Channel words unchanged. Compact table: 10px of cell padding leaves 7px of air past the rule | ARK2 |
| `#trips` | 390 | the table is not a card table, so the mark stays on the first cell inside the sideways scroller; no page-level sideways scroll. **None of the five tables the plan marks is a card table**, so the card-edge rule was proven on a tableFrom table built in the page itself | ARK2 |
| `#driver/drv-0` | 1280 light, dark | the header's platforms (Uber, Yango) and both account pills carry their swatch at 8px; the fleet pill (Egari) stays neutral, no swatch; words ink in both themes | ARK1 |
| phone `#driver/drv-0` | 390 | **the phone's own driver screen draws no platform pill**: the chips reach the phone only through a driver TAB (`#driver/drv-0/overview` and on), which m/screens.js fallback() renders from the desktop module | ARK1; noted, not a defect |
| `#messages`, `#access`, `#approvals`, `#fleet-names` | 1280 light / dark | before: the old page (no 00, no †, no colophon; on #messages a green fill on a count and "none reported" in the charge's figure slot). After: 00 after the tab bar, panels numbered 01…, † with the true reasons, the colophon. **Two faults found in the first draft and fixed before commit**: the #messages † "Older messages" counted the 05:00 run's line with the messages (5 against the list's 4), and two band notes printed an API path to readers ("From GET /api/fleets…") | ARK10–13 |
| `#access`, `#fleet-names` | 1280 | six tiles with the hero spanning two of the band's six columns wrap the sixth to a second row — the house grid's behaviour, as on #trips; left as it is | — |
| `#messages` | 1280 | the focus layer folds the rules (the page's source line) behind "ⓘ 3 notes" — by design | — |
| phone `#fleet-names` | 390 dark | 00 inside the screen, the inline footer at the deck's end, no sideways scroll | ARK13 |
| sign-in | 1280 light, 390 dark | the footer is the contract's: basis, the principle verbatim in ink, the colophon in mono; under the card at 390 | ARK14 |
| every page | 1280 | the bar colour: white paper (light OS), grey paper (dark OS), the chosen theme from the first paint, Classic's linen under Classic | ARK3 |

Also measured for ARK4: the font request order and first-screen characters per face, preloads
stripped (FIX-STATUS ARK4). And a finding for the phone's owner, not changed here (m/ is another
workstream's): the phone's `rowMark` on the unexplained-occupancy list marks only CABMAN rows —
`channelKey('fms_live')` and `('fms_trip')` are null — where the desktop's #day maps both to the FMS
mark.

To repeat: `node test/arkiv_plumbing.test.mjs` (90 checks, the mock on a free port).

**The desktop service worker** (FIX-STATUS ARK5–8), rendered with service workers ALLOWED: the
mock wrapped as `api/server.js` wraps the worker (`/sw.js` with `VERSION` rewritten to a
fingerprint, every code response stamped `X-FM-Build`), desktop 1280, Arkiv light. Found: the page
is claimed without a reload on first visit; a second deploy's worker takes over and reloads it
once (the first draft never reloaded a page first claimed after load — fixed); with the server
unreachable, a kept answer paints and one line above #view says it is a kept copy, how old in
Dubai time, not live, and goes when the page is redrawn from live answers; a missing answer says
the browser is offline instead of "the server took too long". To repeat: `node
test/sw_desktop.test.mjs` (23 checks).

### The ARK review's pass (2026-11-12)

The mock on :8356, Chromium, Arkiv light and dark, `timezoneId` Asia/Dubai, a synthetic signed-in
Owner (`@example.test`). Desktop build at 1280 and 390: #trips, #driver/drv-0 (and its trips and
ledger tabs), #corporate/properties, #day/2026-08-14, #drivers, #unit/drivers, #hr-roster,
#messages, #access, #approvals, #fleet-names, sign-in; phone build at 390: #driver/drv-0/overview,
#fleet-names, #access, #messages, #approvals, sign-in. No page error; no NaN, `undefined` or
`null` in any page's text; no phone touch target under 44px inside a page; chips with swatches on
the driver header (Uber, Yango; the fleet Egari without), row marks on the five marked tables.

| Page | Width / theme | Found | Done |
|---|---|---|---|
| the offline line | 1280, 390 | ran edge to edge outside #view, its dot on the window's edge, 36px (18px at 390) left of every panel | ARK-R6a: #view's gutter |
| `#approvals` | 390 desktop build | sideways scroll 112px: the decided list, a nowrap table (the same 112px at `90d76da` in both skins, from the old layout) | ARK-R6b: scrolls in its own box under Arkiv |
| `#messages`, `#approvals` | phone 390 | "Built for a bigger screen", as before — the phone has no screen for either, so no contract there | — |
| desktop, offline after ONE online visit | 1280 | a blank white page | ARK-R1 |
| desktop, offline after two online visits | 1280 | #overview's kept figures with no offline line, 6 opens of 6 (#trips 2 of 3) | ARK-R2 |

To repeat the offline opens: `node test/sw_desktop.test.mjs` (§5: one online visit, then every
socket refused and the page reloaded; then three rounds of an online visit and an offline open).

## ANS — the answer line and Act-on strip, rendered (2026-11-12)

The per-page half of FOCUS (FIX-STATUS ANS). How the pass was done: Chromium (`test/browser.mjs`
launchChromium, service workers blocked, Asia/Dubai), desktop build, Arkiv, at 1280×900 and
390×900, light and dark — first against `mockapi.mjs` (the fourteen main pages and four more), then
against `test/preview.mjs` on :8309 (the real route handlers over the seeded fixture, August 2026),
then the rules alone over twelve production responses piped in one at a time (FIX-STATUS ANS,
"Checked against production's own data"). The scratch script reads each page's `#pageAnswer` and
prints the line, the basis, every action with its address and target, `#view`'s first child and
the page's scroll width.

| measure | result |
|---|---|
| where the box sits | between `.topbar` and `#view` on all 18 pages; never inside `#view`, whose first child is unchanged (`cband`, `cband tp-month`, `stack lp-page`, `toolbar`, `tabs` — whatever the page drew before) |
| absent lines | each with the server's own reason where it sent one — preview: #target and #month-target "No target is set for November 2026. The Owner sets it in Set up › Access."; #supply "This selection has no availability feed…"; #vehicles "None of the 5 plates on record carries a VIN…"; #retention the server's "Fewer than two complete months…"; #analyst "No model is configured…"; production: #analyst the model's own Token Plan error |
| actions | at most three on every page; every address a real route; every in-page action finds its panel (`answers` §4) |
| contrast | every text in the box at AA or better, light and dark (the test computes it against the colour each text sits on) |
| 390 | no page widened by the box (scroll width 390 on every page the box is on, except #target on the mock, which was already 985 — finding 3 below); every action 44px or taller |
| Classic | no box, no class: the old skin's DOM does not move |

Findings — not fixed here (outside this workstream), each with what the answer does about it:

1. **#live's Moving tile counts a stale car's last speed.** On the preview "0 of 5 cars reported
   within 30 minutes" sat above a tile reading Moving 5: all five were silent over a day, and the
   tile counts every row whose last fix had speed > 3. The verdict uses > 5 km/h, the tile > 3.
   The answer counts only cars whose fix is under 30 minutes old ("28 of them moving", production)
   and says so in its basis; the tile is unchanged.
2. **#payouts on an empty register answers over the sentinel range.** `payout_routes.js`
   `payoutRange` returns `scope:'window'` with `window:['2000-01-01','2100-01-01']` when the
   register is empty; a sentence built from it read "between 1 Jan 2000 and 1 Jan 2100". The answer
   treats the sentinel as the whole record ("No transfer has been collected from any platform yet").
3. **#target and #month-target at 390 are still 985–1012 px wide** (the audit of 2026-11-12,
   MEDIUM 3: `table.hp` in a non-scrolling `.tablewrap`). The answer box itself fits; the page does
   not.
4. **The preview server answers /api/auth/me with 404** on every page (one console error per
   load): `test/preview.mjs` does not mount the access routes. Harmless to the pages; it is noise in
   any error count taken there.
5. **#retention on the mock**: the last month's `flow.left` (0) and `stopped_last_month` (5)
   disagree — mockapi's two fields are independent. On production they agree (60 and 60), as the
   route computes both from the same months.

To repeat: `PORT=8309 node test/preview.mjs &`, then for each page read
`document.getElementById('pageAnswer')` (line, basis, `.ans-act-i` hrefs and `data-to`) at 1280 and
390 under `?ui=desktop&skin=arkiv`, in both colour schemes; `node test/answers.test.mjs` does the
same on mockapi and asserts it. Stop the preview by its PID.

### ANS — the review's rendering pass (2026-11-12)

Repeated independently of the builder's: Chromium (`test/browser.mjs` launchChromium, service
workers blocked, Asia/Dubai), `mockapi.mjs` on :8359, `?ui=desktop&skin=arkiv`, every page with a
rule × 1280 and 390 × light and dark — 72 loads. Per load the script read `#pageAnswer` (line,
basis, every action's height and address, the `none` sentence), the page's scroll width with the box
shown and with it hidden, any element in the box clipped or past the viewport's edge, and any
NaN/undefined/null in its text.

| measure | result |
|---|---|
| page errors | none on any of the 72 |
| the box widening a page | never: the scroll width is the same with and without the box everywhere; #target and #month-target at 390 are 985 px wide either way (finding 3 above) |
| clipped or off-screen inside the box | nothing, including on the two over-wide pages at 390 |
| touch targets at 390 | every action 44 px or taller, in all 34 boxes that carry actions (the other two are #unauthorized's absent line, R2) |
| NaN / undefined / null | none |

Findings — the defects behind R0 are fixed on the branch (FIX-STATUS ANS13–ANS20); R1 and R2 are not:

- **R0. The pass draws only what a full-access reader sees.** The defects the review found — zeros
  for withheld bookings on #drivers, a false no-rate reason on #unauthorized, a failed #compliance
  read as "nothing has lapsed", "Nothing to act on" naming checks never made — do not show on
  mockapi, which answers everything for everyone. They are proved in `answers` §1b and in two §4
  Chromium checks that replay the server's withheld rows and header (#drivers) and fail both
  compliance calls (#compliance).
- **R1. #compliance's own tiles read a failed call as zero.** `V.compliance` catches each call into
  an empty answer, and the tiles count it: "Vehicle docs expired 0", "Drivers who cannot legally
  work 0" over two calls that never answered. The answer line now says so (ANS16); the tiles are
  the page's and are unchanged. The same pattern holds on #drivers for a reader without bookings:
  the toolbar reads "0 drove in this window · 330 never have" (the answer line no longer repeats it,
  ANS13).
- **R2. mockapi's `/api/unauthorized/summary` has no `totals.segments`** (the server always sends
  it), so the §4 pass on #unauthorized only ever exercises an absent line. The present line is
  proved by §1 and by production's data (FIX-STATUS ANS review).
## Focus and motion on the phone — a rendering pass (2026-11-12, FIX-STATUS MOB)

The phone build had neither Arkiv layer (HANDOFF 0.9, 0.11). After bringing both to it, four passes
in Chromium at 390×844 with a coarse pointer, Arkiv, light and dark; nothing here touched
production (its read budget for this batch was 30 GETs, one at a time, which a page sweep through
`bin/live-ui.mjs` would spend on two screens).

**1 · Hermetic, every phone screen** (`test/phone_focus_motion.test.mjs` on
`test/phone_harness.mjs`: the recorded fixture, the clock fixed). 25 phone screens and the
fallback's two desktop tabs, each with the notes folded and with every word shown:

| measure | result |
|---|---|
| folds | 71 on 24 of 27 screens; 42 toggles, every one 44 px tall |
| deck height, all screens | 56,657 → 51,716 px (−8.7%); no screen taller folded than whole |
| rows | every `.m-row` exactly as tall folded as whole, on every screen; no mark on a row, a list, a tile's figure or label, a button or a link; no marked element holds a block |
| words | the deck's text identical folded and whole; every line the whole screen shows is shown once its toggles are open |
| absence | no `[data-absent]` value, empty state, error, stale warning, `.tg-absent` or absence-band reason folded or hidden |
| layout shift | 198 prose blocks on Today, To the bank and Online time watched frame by frame (answers held 500 ms): none on screen for a frame before its mark; Today and To the bank 0.0003 folded and whole |
| at rest | 0 mutations in 3 s on Today and To the bank with both layers on |

**2 · The sweep tool against the real handlers** (`bin/focus-rows-audit.mjs` with `PHONE=1`, served by
`test/preview.mjs` on :8308 from its seeded fleet): the default window (November — mostly empty
screens, so their absence reasons) and `WINDOW=from=2026-08-01&to=2026-08-31` (the seeded month):

| window | screens | faults | deck, whole → folded |
|---|---|---|---|
| default | 26 | 0 | 29,284 → 27,471 px |
| August 2026 | 26 | 0 | 44,303 → 42,012 px |

A fault is a mark on a row or a layout, a row cut, or a toggle under 44 px. In the August pass the
largest saving is To the bank (1,794 → 1,408 px: its long rule captions — one per platform, 55–85
words each in the hermetic pass — fold under their section's toggle); More and Credentials are
unchanged (nothing on them pays for a toggle);
Sources is 77 px shorter with no mark at all (the control sentence, which its bar's sheet carries).

**3 · Motion, frame by frame.** The boot sheet with `/m/app.js` held: the mark at 16, 17.77 px,
21.70 × 20.47 — the header wordmark's own box — in each theme's artwork; the rule at 56 px under it;
"Opening the dashboard" after its beat; "Still opening — the dashboard's code is still arriving."
at four seconds; "… waiting for the server to answer." with `/api/auth/me` held; "The dashboard
stopped opening" when the module throws. An arrival 160 ms in: the 00 band's rule half drawn by the
pen, the tiles 4 px low and fading up; at rest, every block where it stands with the layer off, to
the pixel (Today, Money, To the bank, a driver, More). A redraw (the refresh button) replays nothing;
content after a watched 1.8 s skeleton fades up; Today's minute refresh washes the one figure that
moved ("Done so far").

**4 · First paint, before and after.** The base tree (90d76da) and this one served side by side by
the harness, Today opened 11 times each, interleaved: 36 → 39 static files (40 with motion on —
the sheet, appended, never render-blocking), the shell at 90 / 94 / 110 ms and the first card at
189 / 185 / 204 ms (medians; before / after under automation / after with motion on). No API call is
added; Today's 10 s on production is its live calls, untouched.

**5 · The independent review's pass (same day).** Against `test/preview.mjs` on :8358 with the August
window: every phone screen and both fallback tabs at 390×844 (coarse pointer, motion on) and eleven
desktop pages at 1280×900 (overview, target, unauthorized, payouts, drivers, a driver, vehicles,
online time, demand, sources, month target), light and dark. No page error, no sideways scroll, no
NaN, undefined or null, no mark on a row, every toggle's label well formed, and 0 mutations in 2.5 s
at rest on every page of both builds. The only targets under 44 px are in the fallback tabs' desktop
markup ("Back to all drivers", a phone number, table headings: 15–37 px) and are the base commit's
exactly. Two defects, both fixed (FIX-STATUS MOB17, MOB18):

- **A toggle over nothing.** "Revenue, hour by hour" redrawn by the minute refresh with its
  revenue absent kept "ⓘ 1 note" under the absence line, with 0 marks in the card — neither pass
  ever revisited a host that had lost its last mark.
- **The pen drew the reach card's hairline in ink.** On a driver's screen the reach card's grey rule
  was black for the 1.6 s of the entrance, then snapped to grey: the only ruled block on any screen,
  in either theme, whose rule is not `--ink`.

**Found on the way, not changed:**

- **The control sentence shifts every screen it is on, with every word shown.** m/app.js
  `akApplies()` prepends "The date range, grouping, platform and fleet do not apply here — …" once a
  screen has drawn (the screens empty the deck after their fetch), so when the screen paints before
  it lands, everything below moves down by its two or three lines: layout shift 0.37 on Online time
  in one run, 0.07 in another. With the notes folded (the default) the sentence is not drawn and the
  shift does not happen; under the old skin and with every word shown it still does.
- **The phone's refresh shows the stored copy.** Pull-to-refresh and ⟳ re-render, and `api()`
  answers from this phone's stored copy while the live request runs behind it; the phone has no
  `data:refreshed` listener, so new figures appear on the NEXT render (COVERAGE, end).
- **The desktop's focus pass never rested** — fixed here (FIX-STATUS MOB4): 144 toggle rewrites in
  3 s on #target, before.

To repeat: `node test/phone_focus_motion.test.mjs` (hermetic; `ONLY=3` for the focus sweep alone),
and `PORT=8308 node test/preview.mjs &` then `PHONE=1 node bin/focus-rows-audit.mjs
http://127.0.0.1:8308 /tmp/fx-phone.json`, with `WINDOW=from=2026-08-01&to=2026-08-31` for the
seeded month. Against production data: `node bin/prod-mirror.mjs &` and the same with
`http://127.0.0.1:8200`, within that run's read budget.

## #airport — flights landing and the fleet's airport trips, rendered (2026-11-16, FIX-STATUS FLT)

A new page (Today › Airport, `api/public/airport.js`), rendered in Chromium against mockapi.mjs,
whose `/api/airport` is the route's own `airportShape` over the REAL OpenSky arrivals of
2026-11-15 shifted a day at a time; the states a clock decides (today's live hours, an hour the
watch half-missed, no client at all) are served by `page.route()` with `airportShape` at a fixed
clock (14:30 Dubai), so the pass does not depend on the hour it runs. `serviceWorkers: 'block'`,
`reducedMotion: 'reduce'` (the Arkiv motion layer raises bars and counts the hero up on arrival:
the first screenshots, taken mid-rise, showed half a chart and a hero reading "0 of 24").

**What was checked, every one passing** (`node test/airport_page.test.mjs`, 30/0):

| width · theme · skin | drawn | overflow | errors |
|---|---|---|---|
| 1280 · light · Arkiv | 00 band (5 tiles, landings hero), both charts, 24-hour table, impact (lead line, caveat, 4 lags, 28 days), 15 origins, 4 platforms, † band (4 cells) | 0 | none |
| 1280 · dark · Arkiv | the same | 0 | none |
| 390 · light · Arkiv | the same; tiles stack one per row, the controls wrap | 0 | none |
| 390 · dark · Arkiv | the same | 0 | none |
| 1280 · Classic | kpiRow tiles in the head panel, both charts, every table | 0 | none |
| 390 · Classic | the same | 0 | none |
| 390 · phone shell (`?ui=phone`, touch) | its fallback, "Built for a bigger screen … open it on the desktop version", headed **Airport** (m/screens.js names it; it read "airport", the router's word, before) | — | none |

- **Live estimates are labelled in all three places:** hatched bars (the projected mark, under
  Arkiv), "live estimate" pills in the hours table, and the hero's "N hours live estimate" with
  "so far" while the day runs.
- **An absent hour is a dash with its reason on hover** — for the half-watched hour, both halves
  ("not published yet — …; the live watch answered 9 of 30 polls"); with no client, all 24 say "no
  OpenSky client configured — set …", the chart says it in place of bars, and the hero says "No hour
  of this day has a landing figure: …" (words first: a leading number is counted up by the motion
  layer and read as a figure).
- **Focus layer.** `bin/focus-rows-audit.mjs` on `airport/<yesterday>` and `airport` (mock on
  :8321, SETTLE 2500): 0 marked layout elements. The impact's finding and the caveat were folded
  under ⓘ on the first draw (both over 15 words); they are now one short line each and stay on the
  face of the page (the test asserts both are rendered), the long sentence folding as explanation.

**Found on the way, not changed:** under the Classic skin the two charts are the same blue
(`--mk-fill` and `--b400` resolve alike there); they are two charts with their own titles, so
nothing reads as one series, and the Classic skin is held frozen.

To repeat: `SHOT_DIR=/tmp node test/airport_page.test.mjs` (screenshots of each pass to SHOT_DIR);
`PORT=8321 node mockapi.mjs &` then `ONLY='airport' node bin/focus-rows-audit.mjs
http://127.0.0.1:8321 /tmp/fx.json`. Against production once the client is set: `node
bin/prod-mirror.mjs &` and open `http://127.0.0.1:8200/#airport`.

**Review pass, 2026-11-16 (independent review of `fix/flights`, FIX-STATUS FLT-R3).** After the
page fixes (the head caption written from `d.fleet`; the lead's verb carrying the strength of r;
reasons handed to `empty()` unescaped; the chart's empty state no longer doubling its first
clause), `#airport` re-rendered against mockapi on :8321 with service workers blocked, Arkiv at 1280
and 390 in light and dark and Classic at 1280: `scrollWidth` equal to the viewport at every width
(the only boxes past the right edge at 390 are the off-canvas nav's links), no page error, no
console error. `airport_page` 36/0 covers the same set plus Classic at 390 and the phone shell, and
its new §5 drives the three stubbed cases (a one-fleet answer, a weak r, an error carrying
`<!DOCTYPE`). `ONLY='airport' node bin/focus-rows-audit.mjs http://127.0.0.1:8321 …`: 0 marked
layout elements, 0 errors.

### #airport and #causes on production (2026-11-16, deploy of `6ad5d00`)

Through `bin/prod-mirror.mjs` (:8200), Arkiv, service workers blocked, after the backfill: `#airport` at 1280 light
and dark renders every section (00 At a glance "63 so far · 4 of 16 hours measured", the two hour charts, the hours
table with each absent hour's reason, the relationship over 28 complete days, day by day, origins, platforms, the
† band), no horizontal overflow, no script errors; the first paint waits on `/api/airport` (7–13 s uncached). At 390
the phone shell shows the house "Built for a bigger screen" card for both pages. `#causes` at 1280 carries "Coming up
in Dubai" with the true reason the web search gave nothing (the tool is not enabled for the account). A probe that
waits a fixed five seconds photographs #airport still "Loading…" — wait on a figure, not a clock.

## #vehicle/…/whereabouts — "Where it was", rendered (2026-11-16, FIX-STATUS WHR)

A new tab on the vehicle page (`api/public/whereabouts.js`, fetched only when the tab opens), rendered in Chromium
against mockapi.mjs, whose `/api/vehicle/whereabouts` runs synthetic fixes, bookings and an FMS journey through the
REAL `whereaboutsBody` (api/whereabouts.js): a night at home with the tracker quiet, a drive with its journey, a stay at
work, a silence the car moved through with a Bolt booking inside it, an evening drive on an Uber booking, and a tracker
dead for days on L40971. Port 8325, `serviceWorkers: 'block'`, `reducedMotion: 'reduce'`, Dubai time zone.

| width · theme · skin | drawn | overflow | errors |
|---|---|---|---|
| 1280 · light · Arkiv | 00 (verdict with the three figures, 4 tiles, positioned hero), the strip (11 stretches), 2 booking pins, 4 area labels, ruler, legend, the stays table (4), the log (11), † band (4 cells), colophon | 0 | none |
| 1280 · dark · Arkiv | the same; stays read light on the dark paper, drives grey, both hatches and the dashed outline visible | 0 | none |
| 390 · light · Arkiv (desktop shell) | the same; tiles one per row, the day picker wraps, one area label ("Dubai Marina") ellipsed to its stay's width | 0 | none |
| 390 · dark · Arkiv | the same | 0 | none |
| 390 · phone shell (`?ui=phone`, touch) | the desktop tab inside m/screens.js's fallback, every section | 0 | none |
| 1280 · Classic | the same content: tile row, plain panels, the † reasons as a panel | 0 | none |
| L40971, a past day | one stretch, "No reading since …"; the tracker tile absent with that sentence; "Silent over a day: Yes" | 0 | none |
| today | "so far today", the day to now, the rest of the strip left empty | 0 | none |
| L12615 (CABMAN) | hourly stays watched, the 06:30–07:05 and noon silences "moved unseen" | 0 | none |

- **The three figures are never one:** the verdict states positioned, inferred and unknown; the hero is the positioned
  share and the two others are tiles beside it.
- **Hatched is inferred, outlined is not known, solid is watched** — the strip draws the coverage. A booking in a quiet
  stretch is outlined, dashed in the drive's colour (its route is not known; review 2026-11-16 — it was hatched, which
  read as inferred); its pickup and drop-off are pins above the strip, never marks inside it.
- **Found and fixed in this pass:** (1) the area labels repeated "Al Barsha 1" three times over one stay (a label per
  stretch); now one label per stay, from the stays table. (2) A tracker silent for days read "CABMAN · 0 fixes that day" —
  a tracker that worked and found nothing; now absent with its silence. (3) Booking pins drawn inside the strip were
  invisible on the hatch; now pins above it. (4) `--ink-2` (Arkiv emphasis) on the labels failed `tokens.test.mjs`; the
  old skin's secondary text is `--grey-strong`.
- **Focus layer.** `bin/focus-rows-audit.mjs` on `vehicle/L45235/whereabouts?day=…` and the CABMAN car (mock on :8325,
  SETTLE 2500): 2 pages, 0 marked layout elements, 0 errors; `PHONE=1`: 0 faults (13 marks, none on a row or a layout).
- **The classic skin.** Adding the tab changes the old skin's tab bar on the seven `vehicle/L45235…` routes of
  `test/arkiv_classic_frozen.test.mjs`. Each was captured from production's front end (`git archive` of
  `collector/api/public` at `72584d9`, equal to the deployed `4a95cd8`) and from the working tree, and the normalised HTML
  diffed: on all seven the difference is exactly four pieces — `<a href="#vehicle/L45235/whereabouts?period=month">`,
  `<span class="ic">◷`, `</span>Where it was`, `</a>`. The other vehicle routes (`vehicles`, `safety/vehicles`,
  `action/idle_vehicle/L45235`, `cohort/vehicles-moved-no-booking`) are identical. Those seven hashes were re-recorded
  (7 lines of the fixture); `ONLY=vehicle` then passes 12/0.

**Reversions, each caught by `test/whereabouts_page.test.mjs`:** no tab in the bar (2 fail); the module imported
statically (1); the verdict with one figure (2); a label per stretch (1); the withheld-bookings sentence dropped (2);
the dead tracker's tile as "0 fixes" (1); anchors not drawn (1); the strip from the tracker's account when bookings may
be seen (1); parked-quiet drawn solid (1); the strip 1,200 px wide (1).

**Independent review pass (2026-11-16, FIX-STATUS WHR-R1–R4).** Re-rendered against mockapi on :8325 with
`serviceWorkers: 'block'`: L45235 (FMS) and L12615 (CABMAN) at 1280 light (desktop), 390 dark (phone shell) and 390
light (desktop shell) — 0 page errors, `scrollWidth` 1280 / 390 / 390. After the fixes the noon booking is a dashed
outline (2 px, `--s3`) beside the 1.5 px moved-unseen outline, both "not known" in the log; the stays table reads
"00:00 (since 18:15 the day before)"; the † band's first cell reads "1 h 10 min" (35 min moved unseen + the 35-minute
job); the Inferred tile is parked-quiet alone (4 h). `test/whereabouts_page.test.mjs` 33/33.

To repeat: `node test/whereabouts_page.test.mjs` (port 8325); `PORT=8325 node mockapi.mjs &` then
`ONLY='vehicle/L45235/whereabouts?day=<yesterday>' SETTLE=2500 node bin/focus-rows-audit.mjs http://127.0.0.1:8325
/tmp/fx.json`. Against production once deployed: `node bin/prod-mirror.mjs &` and open
`http://127.0.0.1:8200/#vehicle/<plate>/whereabouts`.

## Full audit pass — 2026-11-25 (production at `7f1c220`), audit only

The operator asked for "a complete audit now … audit pass only", then "check everything else as well, do a thorough audit". Nothing was fixed. This entry records what was measured and how.

**How it was run.**
- The working tree at `7f1c220` (identical to production) was served by `node bin/live-ui.mjs` on :8100 against the production API.
- The harnesses ran one at a time, as in "How to reproduce a pass" above.
- Production was read directly with GETs, the DigitalOcean API (app, deployments, alerts, metrics, run logs, database, backups) and `bin/app-spec.mjs --check`.
- `npm test` ran once; `npm audit --omit=dev`; a repository-wide credential-pattern scan.
- The raw render report is `docs/audit/render-2026-11-25.json`.
- The numbers report was kept out of the repository: it carries a driver's name.

### What each harness found

| harness | result |
|---|---|
| `render-audit` (133 routes × 1500/1180/820) | 399 renders, findings on 98 routes. See the notes below the table. |
| `page-audit` (7 / 30 / 90 / 365 / all) | The 7- and 30-day windows finished: 74 views, 262 endpoint calls. Every "unreached" endpoint is POST-only or needs a parameter the harness does not send (`/api/history` page, `/api/corporate/property` id, `/api/charging/driver` person). Empty answers: `/api/earnings/components`, `/api/ledger/entries`, `/api/schema/raw-values`. **The 90-day window hit the harness's one-hour limit**, so 90, 365 and all were not measured. |
| `live-audit` | 47 passed, 6 failed. See the notes below the table. |
| `numbers-audit` (133 routes at 412) | One finding. On `#unit/drivers`, one driver's licence days-left (1437) is in `/api/economics/drivers` but missing from that row's Licence cell. |
| `slice-audit` | 29 tables render a cut list. One says nothing about the cut: Territory's "Time by area" (`driver.js`, `mv.areas.slice(0, 15)`), MOV-2's own. |
| `link-audit` | 133 of 133 routes walked, 0 malformed links. |
| `smoke_views` (`SMOKE_BASE`=:8100) | 124 of 133 render. Nine were still loading after 20 s: `#unit`, `#optimise`, both `#online-hours` routes, and five tabs of the driver it picked (overview, territory, quality, record, record by month). |
| `cap-audit` | **Not run.** It asks for every list over 365 days, and the API restarted twice under this pass's load (below). |
| `npm test` | 455 files, 17,967 assertions, 8 failing. Seven fail identically on the production branch. `phone_today_only` is new and **flaky**: rerun with its server up, it failed once at its second page load ("execution context was destroyed") and then passed 19 of 19. |
| `bin/checkjs.sh` | Every source file parses. |
| `bin/fare-vs-statement.mjs` (10–23 Nov) | On the one week priced in full, per-trip fares equal the statement's fare branch. The two surfaces agree. |

**The render findings, read.**
- **104 `js-error`, all `net::ERR_ABORTED` on `/app.js` or the view module.** Reproduced at rest, and against production's own bytes (`bin/prod-mirror.mjs`): every such page aborts one module fetch. Given nine seconds, every one renders fully (panels filled, no skeleton). So it is a cancelled duplicate fetch, harmless, not a broken page.
- **The 29 `stuck-loading` and 7 `blank-page` findings are pages slower than the 4.5 s settle**, not broken ones. The smoke test's 20 s timeouts are the same thing.
- **The 19 `api-error`s are fixture ids from the mock** (`h-palm`, `drv-3`, watchlist 1) that the harness did not substitute.
- **Real but minor:**
  - `page-overflow` on `#drivers` at 820 (87 px) and `#month-target` (199 px).
  - 250 `dead-column`, 216 of them the hour columns of `#online-hours` and `#low-performers`.
  - 42 `sparse-column`.
  - 116 `semantic-no-glyph` (a warning dot with no word).
  - 24 `off-token-colour` (form-control borders).
  - 23 `chartless-panel`.
  - 13 `silent-panel` (two on `#watchlist/1`).
  - 43 `slow-panel`.

**The invariant failures, read.**
- **Two counts of people disagree in every window.** The Drivers directory's active people and the leaderboard's population: 258 against 277 all time, 116 against 122 this month, 111 against 112 over 7 days. This is the recorded state: links confirmed on the Same person page fold the directory but not `person_key` until they are promoted into the register. The leaderboard's trips over its top rows differ the same way.
- `/api/forecast` `yoy[].split.*_pct` reach +383% to +632%. These are year-on-year growth (`(ratio − 1) × 100`) against thin months a year ago, so the invariant's 0–100 range is wrong for them.
- **"Every declared route answered": harness, not production.** The routes that failed it want a parameter or a sign-in (400/401/404 by design).

### Production, measured
- **Deploy and runtime.**
  - Active deployment `30bda2ce` at `7f1c220`, ACTIVE. The app spec matches `deploy/app-spec.redacted.yaml`.
  - Both components are `basic-xxs` ×1, and no alert rules are set.
  - Over three days: CPU p95 under 7%; collector memory p95 39%; API memory p95 78%.
- **The API restarted twice during this pass, at about 09:16 and 11:02 UTC.** Each time its memory had climbed steadily under the audit's load, 43→60% and 26→68% between five-minute samples, before it dropped. Each restart meant about a minute of 504s, which is what `bin/timings.mjs` met (61 endpoints 504 around 11:00). The same endpoints answered afterwards in 4–16 s for a 30-day window. Sustained heavy reading grows the 512 MB API until it is killed.
- **Slow queries:**
  - 5,002 slow-query warnings in 18 hours, 254 distinct statements.
  - The worst is `/api/coverage`'s telemetry dataset count: 147 times, 18 s average, 94 s maximum.
  - `/api/ledger/exposure` took 84 s.
- **Collectors.**
  - Every collector's latest run is within 15 minutes, except the weekly backfill (55 h) and the timeline-mode rows. Timeline mode is never run any more: both crons pass `roster: true`.
  - 29 of 30 credentials are ok. The other is BOLT_CLIENT_ID for Ecosine, unentitled (known; "add 142868 to this fleet-integration app in the Bolt portal").
  - Bolt Egari's `ride_price` disagrees with the portal (0–1 of 15–141 matched), so no price is taken from it.
  - YoCharge wallets: 429. The weekly Uber backfill: `getRecommendations: 3`. The Uber profile read: 15 of 119 and 5 of 46 drivers refused. Events: GDELT throttled or timing out.
- **Collector log errors** (21:38 → 08:48 UTC):
  - 109 `[cabman] telemetry clock skew`, all between 21:50 and 05:05 UTC (01:50–09:05 Dubai), on both fleets. They fire only while nearly every car is parked and stop once cars drive. So the check reads the parked fleet's hourly heartbeat as skew: a nightly false alarm logged at ERROR.
  - 29 statement timeouts in the `vehicle_dormant` (15) and `stale_tracker` (14) insights, every run, so those two insights are not refreshing.
  - One `driver_day` rollup statement timeout.
- **Movement rollup.**
  - Every person-day built, none failed: 18–103 people a day, ~90 s a pass.
  - The night backfilled 14 Sep to 24 Nov. One busy driver's range reads 73 days: 2,266 route pieces, 595 stops, 155 parking spots, none capped.
  - 21 Aug–13 Sep comes on the next night.
- **Texts.**
  - The cash text for 24 Nov went at 07:45 UTC, once the card sheet had the day: 59 people, 16 sent, 43 held (37 under AED 99, 5 shared number, 1 identity held).
  - Delivery receipts: 2 of 16 confirmed by 08:40.
- **Database.**
  - `fleet-dashboard-db`: PG 16, `db-s-2vcpu-4gb`, one node with no standby, 60 GB. *(Resized 2026-12-18 to
    `db-s-4vcpu-8gb`, 140 GiB; docs/BACKUP-RESTORE.md.)*
  - A maintenance update is pending (window Wednesday 04:29 UTC).
  - 8 daily backups; the newest is 24 Nov 19:09, 6.9 GB.
  - No connection pool; no trusted sources set.
  - Retention runs dry: telemetry 1.6 M rows, trip 0.73 M, alert 1.0 M, timeline 0.70 M; nothing would be deleted.

### The repository
- **`npm audit --omit=dev`: 7 vulnerabilities** (1 critical, 2 high, 4 moderate).
  - Fixable in place: `proxy-addr` (critical, via express), `body-parser` and `compression` (high), and `qs` (moderate).
  - Major-version fixes: `csv-parse` (to 7) and `node-cron` (to 4, through its `uuid`).
- **Two real Bolt tokens, expired 2026-08-27, are committed** as test fixtures: `test/bolt_refusals.test.mjs:72` and `test/credentials.test.mjs:40`. The house rule is "credentials never enter the repository … not in tests". No other credential pattern was found, in the tree or in the last five days of history.
- **Stale notes.**
  - CLAUDE.md says 452 test files; there are 455.
  - HANDOFF row 0.4 ("Production is at `d8935c3e`") is a month old, its title date is 2026-10-20, and row numbers 0.3 and 0.20 are each used twice.
  - Several FIX-STATUS section intros still say "not deployed" for work HANDOFF records as live (ERN, PLC, WHR, OVN).

**To repeat.**
- `node bin/live-ui.mjs &`, then each harness with `BASE=http://localhost:8100`. The smoke test reads `SMOKE_BASE`.
- Run them one at a time, and not at a busy hour: this pass restarted the API twice.
- Run `cap-audit` at a quiet hour, or with `DAYS=90`.

## Calculation audit — 2026-12-17 (production at `46ecd3a`), audit only

The operator: "can you check if all calculations are actually correct? go for comprehensive audit". Unlike the passes
above (does the page show what the API returned), this asked whether each figure is the RIGHT number for its label.

**How it was run.** After the BQP deploy and its full rollup. Five domains, each with an auditor that recomputed its
figures from the rawest production tables (read-only SQL through the collector container, `BEGIN READ ONLY`, one
savepoint per query) and compared them with the production API for November 2026, a 7-day window, and sampled
people (p80 and one Ecosine-Bolt, one hotel, one Yango driver), vehicles and plates; then an adversarial verifier per
domain re-derived every finding with its own queries. Eight of the findings were reproduced a third time by hand.
The raw report (it carries driver names) was kept out of the repository.

**Result.** 92 figures checked against raw data, 91 matched: fleet bookings, outcomes and rates, gross
revenue on all seven surfaces, revenue by platform and fleet, the Day and Compare pages, ISO-week rollups, the
leaderboard order and values, Uber's statement against its component tree, revenue per km, month-to-date. 42
discrepancies reported, **40 confirmed** (2 refuted: VAT on Uber's fee is not a defect of "net after fee";
`abs()` on Uber cash_collected does not turn a reversal into cash in hand). Nothing was fixed in this pass.

**Outside the calculations, the first thing to decide:** production runs access mode `open`, in which the gate passes
an anonymous visitor through unshaped (`api/access/middleware.js:359`). With the operator's 2026-09-23 decision to show
HR's numbers on the driver page, anyone with the URL reads a driver's Emirates ID and licence number (and phone, email,
earnings) from `/api/driver/profile` — while the same response says they are withheld (CAL-M9).

| id | kind | finding | where |
|---|---|---|---|
| CAL-M1 | wrong number | The running week's Uber 'statement net' is only what is still unpaid since the last daily payout, so Net earnings for the current week is 60-85% too low | `src/rollup.js:830` |
| CAL-M2 | wrong number | Yango payouts are stored as a measured AED 0.00 that was never measured: Paid shows 0.00 and Yango income is set aside for a reason that is not the true one | `src/sources/yango.js:881` |
| CAL-M3 | wrong number | Where the money went: the Uber section drops Uber statement days that the rollup filed on the person's Bolt, hotel or Yango account, and the explanation names the wrong cause | `api/earnings_breakdown_routes.js:87` |
| CAL-M4 | wrong number | Where the money went has no Yango part, so a Yango driver's total is short by all of his Yango money, with no reason given | `api/earnings_breakdown_routes.js:238` |
| CAL-M5 | wrong number | driver_day keeps rows the rollup no longer produces, so money is counted twice | `src/rollup.js:1438` |
| CAL-M6 | false label | Money made entirely of per-booking fares is labelled a 1/7 share of a weekly statement | `src/rollup.js:1283` |
| CAL-M7 | wrong number | The breakdown prints AED 0.00 for Uber gross, fees and bank payouts that were never reported | `api/earnings_breakdown_routes.js:115` |
| CAL-M8 | fragile | statement_fares adds Uber's REST net_fare to the GraphQL fare line for the same weeks | `api/driver_routes.js:1950` |
| CAL-M9 | false label | Outside the money domain: the profile says the Emirates ID and licence number are withheld while returning both | `api/driver_routes.js:1444` |
| CAL-R1 | wrong number | 'N drivers paid' counts every Uber account with a zero payout row: 240 shown, 102 paid | `api/income_sql.js:154` |
| CAL-R2 | wrong number | Top/Low performers and Unit economics fold people by name, not by the merge register: 67 of 125 November drivers split across rows | `api/economics_routes.js:1208` |
| CAL-R3 | wrong number | Overview Net-earnings delta compares unfilled driver_day.money while the tile shows the filled figure: −81.2% shown for the week, −32.2% on the tile's own basis | `api/server.js:1143` |
| CAL-R4 | false label | Net earnings tile sub-line omits the derived open-week money: the parts it names add to 58% of the figure | `api/public/app.js:1687` |
| CAL-R5 | false label | #causes says Nov and Dec 2026 have 'no platform statement … money not recoverable' although Uber statements cover every day | `api/server.js:5442` |
| CAL-R6 | pages disagree | vehicle_driver_day still holds AED 54,928.50 of the cleared Bolt quotes; the boot rollup does not rebuild it | `src/run.js:263` |
| CAL-R7 | pages disagree | vehicle_driver_day revenue includes complimentary rides, so the vehicle page's per-driver revenue disagrees with its daily revenue | `sql/schema_v19.sql:42` |
| CAL-R8 | pages disagree | /api/mix still counts complimentary rides as revenue (Platforms page vs Revenue page) | `api/server.js:1609` |
| CAL-R9 | false label | The payout tree ('The payout, broken down') covers only weeks wholly inside the window: November shows Nov 2–29 | `api/revenue_routes.js:532` |
| CAL-R10 | false label | 'Average fare over N priced trips' includes 576 cancelled bookings that carry only a cancellation fee | `api/server.js:770` |
| CAL-R11 | fragile | API-only inconsistencies (not rendered today): dark_bookings and paid_not_driving disagree with their definitions | `api/day_routes.js:428` |
| CAL-C1 | false label | Settlement 'Cash' panel (and the assistant's cash_trips tool) counts cancelled cash bookings, values Uber at the fare, and wrongly says the unpriced ones are a channel that reports no fare | `api/analytics_routes.js:300` |
| CAL-C2 | pages disagree | 'To hand in' on the money workbook and the 07:00 report ignores card (POS) payments, so it disagrees with Cash in hand in the same file | `api/money_workbook.js:162` |
| CAL-C3 | wrong number | Exposure denominator 'Generated' is Uber's payout report only: hotel, Bolt and Yango work reads as AED 0.00 or as absent with a false reason | `api/ledger_routes.js:1427` |
| CAL-C4 | pages disagree | Bolt cash: the same panel prints two different Bolt cash figures, and neither is what the rider paid | `api/earnings_breakdown_routes.js:185` |
| CAL-C5 | wrong number | Bolt cash in hand leaves out the toll the rider paid, unlike Uber's basis, which includes Salik | `sql/schema_v80.sql:95` |
| CAL-C6 | fragile | Finance Cash in hand is stated as a value, but card that could not be placed on a driver is not taken off and not mentioned | `api/analytics_routes.js:129` |
| CAL-T1 | wrong number | Driver Utilisation divides every channel's job time by Uber-only online time and reaches 246.6% | `api/driver_routes.js:1668` |
| CAL-T2 | wrong number | Hotel bookings whose end time is many hours late are counted as hours on a job | `src/rollup.js:1107` |
| CAL-T3 | wrong number | /api/supply/balance computes idle share and jobs per online hour from all channels' jobs over Uber-only online hours | `api/supply_routes.js:292` |
| CAL-T4 | wrong number | /api/supply/balance drops the last day of the window and shifts online hours to UTC days | `api/supply_routes.js:176` |
| CAL-T5 | wrong number | Driver km includes the quoted route distance of Bolt bookings that never ran | `src/sources/bolt.js:706` |
| CAL-T6 | pages disagree | Driver page's stored waiting time disagrees with the shift panel for anyone driving two accounts | `src/rollup.js:1141` |
| CAL-T7 | false label | Vehicle 'Last fix' tile measures a past window's last fix against now and colours it critical | `api/vehicle_routes.js:1073` |
| CAL-T8 | false label | Driver page says no channel publishes availability for a driver Yango reports 250 hours online for | `api/public/driver.js:1195` |
| CAL-T9 | false label | Vehicle Utilisation's absent reason implies a report exists for other windows; the table has never held a row | `api/public/vehicle.js:475` |
| CAL-K1 | wrong number | Charging is put on the car named on the driver's PowerDrive account even when he drove another car all day | `src/sources/yocharge.js:555` |
| CAL-K2 | wrong number | Retention and new-hire ramp read a person-month rollup that never deletes stale person keys | `src/rollup.js:220` |
| CAL-K3 | wrong number | The economics driver ledger folds people by spelling of name, not by the person spine, so one person is several rows | `api/economics_routes.js:1208` |
| CAL-K4 | pages disagree | The people ledger drops Yango fares on a zero payout; the asset ledger, the tiers and driver_day.money count them | `api/income_sql.js:473` |
| CAL-K5 | false label | The Tiers tab calls driver_day.money 'Net money in', but Bolt and Yango in it are before commission | `api/public/drivercategory.js:532` |

### Status after the fix branch (2026-12-17, `claude/practical-galileo-p92zg8`, NOT deployed)

Every finding below except CAL-M9 was fixed on branch `claude/practical-galileo-p92zg8` (draft PR
chordsnstrings/complete-dashboard#93): the six cash findings first (FIX-STATUS CASH, review follow-ups CASH7..13), then the
other 33 in four areas, each with a test that goes red with its fix reverted and an independent review per area
(FIX-STATUS "CAL – the calculation audit's other findings, in four areas"). **Nothing here is on production.** Most
figures move at the deploy's boot full roll-up, CAL-K1 at the first PowerDrive wallet pass after it; the "after deploy,
expect" column of each FIX-STATUS row is what to check then.

| id | status | how, or why not |
|---|---|---|
| CAL-M1 | fixed on branch (A) | `driver_statement_day.root_priced` (schema_v137); `driver_day` and the money breakdown leave the REST tail out and value the open week from its trips. Direct readers of `driver_statement_day` took the tail too — fixed on branch as CAL-M1b, and the week's turnover (a closed week Uber has not filed yet) as CAL-M1c. |
| CAL-M2 | fixed on branch (C) | NULL, not 0.00, in the collector and in the 70 stored rows (schema_v139); `PAYOUT_MONEY_DAY` on every payout_days that feeds a basis. |
| CAL-M3 | fixed on branch (B) | the breakdown's Uber weeks read `driver_statement_day` on every Uber account of the person. |
| CAL-M4 | fixed on branch (B) | a Yango part at the bookings' prices, as the tile adds them. |
| CAL-M5 | fixed on branch (A) | upsert then sweep in `refreshDriverDays`. |
| CAL-M6 | fixed on branch (A, and its review) | grain and label from the money-bearing terms per day, and from the days with money per window (`api/money_grain_sql.js`). |
| CAL-M7 | fixed on branch (B, and its review) | NULL where no week reported a term; unitemised weeks named (an idle 0.00 week is not); a week paid by one 7-day report read once. |
| CAL-M8 | fixed on branch (B) | `statement_fares` is category 'fare' only. |
| CAL-M9 | **not fixed — by the operator's instruction** | identity (the profile's Emirates ID and licence number, the identity fields, the access mode) stays exactly as it is. |
| CAL-R1 | fixed on branch (C, and its review) | `PAID_ROW` for people and accounts paid; statement drivers on a non-zero net or gross; #unit's captions say "had a platform payout row". |
| CAL-R2 | fixed on branch (C) | rows keyed on the person spine, then the stored person_key, never a name. |
| CAL-R3 | fixed on branch (C, and its review) | `/api/compare/period` applies `resolveOpenFill` per span; the change caption says so. |
| CAL-R4 | fixed on branch (C) | the caption names `accounted_derived`; a sub-fils remainder is no statement. |
| CAL-R5 | fixed on branch (C) | `income_missing` needs no payout AND no statement. |
| CAL-R6 | fixed on branch (A) | every full roll-up rebuilds `vehicle_driver_day` from `custody_live`. |
| CAL-R7 | fixed on branch (A) | `custody_live` on has_fare and has_distance (schema_v137, same thirteen columns). |
| CAL-R8 | fixed on branch (C) | `/api/mix` and `/api/mix/detail` on has_fare; per km from the same rows. FIXLIST-2026-09-05 #8, #21, #68 to be struck when deployed. |
| CAL-R9 | fixed on branch as a coverage label (C) | the tree says which weeks it covers; not prorated by day (it would need a day-grain component table). |
| CAL-R10 | fixed on branch by relabelling (C, and its review) | "priced bookings, N of them a cancellation that carried only a fee"; the value was right for bookings. |
| CAL-R11 | fixed on branch (C) | `/api/day` bookings from channels that take them; `rollup_*.chargeable_bookings` (schema_v139); `paid_not_driving` per person. |
| CAL-C1 | fixed on branch (CASH2, CASH11) | Settlement's cash panel reads `trip_cash`. |
| CAL-C2 | fixed on branch (CASH1, CASH7, CASH8, CASH9) | card comes off To hand in; at most where it cannot be placed. |
| CAL-C3 | fixed on branch (CASH5) | Generated is `driver_day.money` over every platform. |
| CAL-C4 | fixed on branch (CASH6) | Bolt's cash line is Bolt's own figure. |
| CAL-C5 | fixed on branch (CASH4, CASH10, CASH13) | Bolt cash is price − cash discount where Bolt's order is held, at most the price where not (schema_v136, v142); Bolt files no toll, so none is added. |
| CAL-C6 | fixed on branch (CASH3, CASH12) | Cash in hand says at most when card could not be placed. |
| CAL-T1 | fixed on branch (B) | the utilisation numerator is the Uber accounts' job time. |
| CAL-T2 | fixed on branch (A, and its blocking review) | hotel ends left open cleared at the source (schema_v138); readers that ask what a booking authorizes restore the recorded close (`authorizingEnd`). Hourly hires untouched — an operator question. |
| CAL-T3 | fixed on branch (E, and its review) | the job half is the feed's own channels, named wherever the basis is stated. The opposite error (another channel's job while logged into Uber counts as idle) is stated and bounded at about 2 points. |
| CAL-T4 | fixed on branch (E, and its review) | Dubai-midnight bounds; the same slip fixed in `/api/optimise`, capped at the hour under way. |
| CAL-T5 | fixed on branch (A) | Bolt distance only on a finished ride; 1,160 stored quotes cleared (schema_v138). |
| CAL-T6 | fixed on branch (B) | waiting partitioned by the person, not the account. |
| CAL-T7 | fixed on branch (E) | the plate's newest fix ever. |
| CAL-T8 | fixed on branch (B, and its review) | the server names the true reason the hours are absent. |
| CAL-T9 | fixed on branch (E) | `utilisation_feed`: no per-vehicle feed is collected, for every car. |
| CAL-K1 | fixed on branch (E) | the account's plate stands only where the driver's own bookings agree or none contradict it. **schema_v140 restates all history: 4,779 of 11,734 linked `session_plate` rows, 96,634.2 kWh, 13 accounts, Dec 2024 – Dec 2026** (COVERAGE trap). |
| CAL-K2 | fixed on branch (A) | `rollup_person_month` and the trip grains sweep what a pass no longer writes. |
| CAL-K3 | fixed on branch (C) | the people ledger and its standing fold on the spine (FIXLIST-2026-09-05 "#unit's person fold" to be struck when deployed). |
| CAL-K4 | fixed on branch (C) | follows from CAL-M2; a genuine zero payout is banded "Money unstated" with its set-aside fares. |
| CAL-K5 | fixed (B, live `254faa2`); netted on branch (TIERNET) | the column is "Money in", with its basis; the operator chose (2026-12-18) to net Bolt and Yango of their commission in the tier base — FIX-STATUS TIERNET. |

**Fixed on the same branch afterwards** (the reviewers' unfixed issues, each fixed and reviewed again; FIX-STATUS "CAL-M1b, CAL-M1c and SIB1..SIB8 — the follow-up", 2026-12-17). Also fixed there: CAL-M1c, the week's turnover — Monday until Uber files the week just closed, its tail was taken as the statement and the new week's commission measured over it:

- **CAL-M1b** — readers that query `driver_statement_day` directly still take the running week's REST tail as the week's
  statement: `/api/revenue` statement_net (`platformStatements`, then `chooseBasis` "Money in"), `/api/economics` fleet
  and per-driver statement_net, `/api/day`, the insights tip ratio, the analytics statement cash. Only `/api/kpis`, the
  daily series and `/api/compare/period` apply the open-period fill.
- **SIB1** (CAL-R8 sibling) — `/api/driver/mix` and `/api/driver/heatmap` sum `trip.price` including complimentary rides.
- **SIB2** — for a whole Uber week a NEGATIVE "Left over" (paid less than net less cash) is explained as "the payout
  carries tips, Salik and Uber's own adjustments", which can only raise a payout (about 58 daily-paid whole weeks since
  September below −1; 9 weeks where cash exceeded net carry the driver's debt to Uber under the same words). Predates
  this branch.
- **SIB3** — the #optimise footer says every figure is over the channels selected, while with no chip the supply-balance
  figures are Uber's only.
- **SIB4** — the `vehicle_driver_day` rebuild (CAL-R6) is upsert-only with no sweep (0 stale rows on production today).
- **SIB5** — `/api/supply/balance` counts occurrences per weekday by DAY, today included on a window ending today.
- **SIB6** — `payout_days` at `cohort_routes:70`, `performer_routes:149`, `server.js:1885/2102` ("N paid days") and
  `driver_routes:588` count days with any row, Yango's money-less days included (visible under a Yango-only filter).
- **SIB7** — `/api/revenue` `components_span.days` counts the calendar span, so a missing inner week would overstate it.
- **SIB8** (latent) — the kpis "unstated bookings" floor (`api/driver_routes.js` ~2110) checks `driver_day.stmt_net` on
  the booking's own account, CAL-M3's cause; matches 0 bookings on production today.

**Known remaining, not being fixed** (each with why):

- `/api/compare/period`'s `stmt_net` now carries the derived open-week money under that name (CAL-R3). Disclosed in the
  route's basis text; no page renders it.
- For a week paid by one 7-day report the breakdown's "paid" includes it once, while the Bank collection tile sums only
  `driver_payout_day.earnings`, NULL on days the fleet's daily grid ran (CAL-M7). On production that has differed once
  ever, by AED 27.18.
- `src/identity_link.js` `clashingPairs` and `carVerdict` read `trip.ended_at`, so a hotel booking left open no longer
  refutes a "two cars at once" pair and more pairs may reach #same-person (CAL-T2). Proposals only, never merges; toward
  fewer false refutations; identity is left as is by the operator's instruction.
- `test/page_contract.test.mjs` (94/2) and `test/truncation.test.mjs` (23/1) fail identically at `c4bf5fc`, before this
  branch; `arkiv_classic_frozen` fails 25 routes at `c4bf5fc` and `fd9e4d8`, for reasons outside this work. Not calculations.
- Left by decision, with the reason recorded in FIX-STATUS: Uber days with NO statement at all (Oct 2025 – Feb 2026,
  about 1.7M gross a month) are still valued at gross fares in `driver_day.money` (CAL-M1; an operator question) —
  *answered 2026-12-18: valued at each fare less Uber's own fee, FIX-STATUS UNS (on branch)*; hourly
  hotel hires that run far past their booked hours are not bounded (CAL-T2; an operator question) — *answered
  2026-12-18: kept at the booked amount, PINNED to revisit (HANDOFF 0.41)*; `only_car` ignores a
  session naming a non-fleet vehicle ("MODEL Y" is not a plate, CAL-K1); 24 person-days over 6 people where the spine
  folds two person_keys can still differ between stored waiting and the shift panel (a register gap, CAL-T6); Uber's own
  cancelled bookings still carry km (137 km in November, CAL-T5).
- Noticed by the implementers, not in a finding and not reviewed: the driver page's daily chart legend "gap … logged in
  with no job running" still subtracts every account's job time from Uber online time (`/api/driver/daily`, a CAL-T1
  sibling); the hotel part of the money breakdown counts completed bookings only, while the tile adds any priced hotel
  booking.
- Recorded by this note (was a review issue against the docs): CAL-K1's restatement of all history — FIX-STATUS CAL-K1
  and the COVERAGE trap "A POWERDRIVE ACCOUNT'S REGISTERED PLATE CAN BE A COLLEAGUE'S CAR".

## Stage 1 sweep — 2026-12-25

Read-only, on production before Stage 1 and on the new front end over production data.

**The tools were wrong four times, and are fixed.**
- `bin/render-audit.mjs` under `UI=phone` called 132 of 133 routes blank. It read `#view`; the phone draws in `#m`.
- It asked every coloured figure for an arrow **and a sign**. The target pages' rule is an arrow and a word
  ("▼ 736 under"), because "▼ -736" read as less than nothing. Either passes now.
- It called #compare's "Hour by hour, both days" chartless. Its four charts are the panels right under the heading.
- `phone_clock` failed on a clock that was right: it took a source's newest run, not its newest run without an error.

**The seven Stage 1 routes** have no finding left at 412 px on the mock. On production data `slow-panel` remains on
#target and #overview at 1500 px: figures are not in on the first look.

**Left on #compare:** the line under the title and At a glance both give the bookings of the two days. One should go
when the page is next touched.

**The phone, all 133 routes at 390 px, light and dark, on the mock:** no blank page, nothing wider than the screen, no
clipped text. Left: a colour with no arrow on the car page's target line, "unauthorized" pills told by colour, and two
sparse columns (#driver Territory "Nights", #vehicle Safety "Clip"). The errors it lists are pictures this machine
cannot fetch.

**On production, for the stage that rebuilds the page:**

| Page | Finding |
|---|---|
| #month-target, 1500 px | placeholders still up when the audit looked |
| #providers, 412 px | 53 px wider than the screen |
| #platforms | a panel 4 px too wide |
| #segments, #verdict, #unauthorized (180 days), 1500 px | placeholders still up |
| #low-performers, 412 px | clipped text |
| #forecast, #causes | end at exactly 25 and 100 rows and do not say whether there are more |
| #compliance, #feeds, #segments, #unauthorized, #sources, #coverage, #retention, #trips | red and green pills with no arrow or sign beside them |

**Numbers audit: 5 of 133 routes flagged "unshown" at 1440 px. No wrong figure in the rows looked at.** #top-performers
opens on last week and the tool compared it with the week before, which the page also loads. #unit/drivers prints the
licence days with a "d" ("1,153d"). #roster's Paid and Trips ever, and the statement column of #drivers for one fleet,
showed the row's own figures; why the tool expected others there was not traced.

**Link audit:** nothing broken.

## Production sweep after PR 103 — 2026-12-25

Read-only, through `bin/prod-mirror.mjs`, 09:08 to 10:00 UTC and on. Production was watched and did not restart.

| Pass | Result |
|---|---|
| Links, 133 routes | nothing broken |
| Live invariants (`live-audit`) | 47 hold, 6 do not: the same 6 as before Stage 1 |
| Endpoints (`page-audit`), 7 and 30 days | no failure of the product: the 40 listed are addresses that only take a POST, asked with GET |
| Figures against the API, 1440 px (133 routes) and 412 px (145) | **no wrong figure.** 5 pages flagged, all 5 the tool's mistake |
| Every page drawn, light, 1500 / 820 / 412 px | below |
| Every page drawn, dark, 1500 / 412 px | the same findings as light and nothing of its own |

**The tools were wrong three more times, and are fixed.**
- `numbers-audit`: one endpoint asked for two windows (#top-performers loads the week before for the change in its tiles)
  had the other week's money demanded of the row: 46 figures. Two records under one name, and "1,153d", were the rest.
- `render-audit` called a cell empty when it shows its figure as a shade and holds the words in its title: 228 times on
  the hour grids of #online-hours and #low-performers.

**Fixed in PR 104.**

| Page | What was wrong |
|---|---|
| #month-target/2026-08 | seven columns of dashes for a month with no target |
| #platforms/funnel | Gross, Cash share and Commission all dashes, with a reason for one of them |
| #corporate/guests, /leakage | Property all dashes and no reason (COVERAGE "Hotel bookings") |
| #causes | "Coming up in Dubai" ended at 100 events and did not say there were more |
| #providers, 412 px | 53 px wider than the screen: an error message quoting a long address |
| #platforms | a panel 4 px too wide |
| #overview | "Top drivers" did not say it was the top 12 of how many |

**Looked at, and right:** #forecast's 25 rows are 13 months seen and 12 forecast. #low-performers' day table has two
heading rows over the same 27 columns. #segments for 180 days is blank for some seconds on a cold first look and was
drawn in 2.6 s on the second.

**Left, for the stage that rebuilds the page:** colours with no arrow or word beside them (#trips, #compliance,
#unauthorized, #demand, #low-performers and the car page's target line); columns nearly all empty (#roster "Bolt score",
#corporate/guests "Purpose", a driver's Territory "Nights", #reconcile "Of which cash"); 14 pages at 1500 px where a
panel takes more than 4.5 s on a cold look. The six 404s are made-up ids the route list asks for.

The phone screens (`UI=phone`, 390 px, 145 pages) finished at 10:17 UTC with none broken. Seven car pages colour the target line without an arrow or a word. Two pages read as "blank" only because Fleet activity takes about 6 seconds to fill in on the live server (about 3 with PR 104). Three 404s were the audit's own made-up addresses. A driver's "Nights" table on Territory is mostly empty for a driver who parks in few places.

## Production sweep after PR 104 — 2026-12-25

Read-only, through `bin/prod-mirror.mjs`, 10:27 to 11:37 UTC, on `baff321`. Production was watched and did not restart.

| Pass | Result |
|---|---|
| Links, 145 routes | nothing broken |
| Figures against the API, 145 routes at 1440 px and at 412 px | **no finding at either width** |
| Live invariants (`live-audit`) | 46 hold, 7 do not: the same 6 as before Stage 1, and one new (below) |
| Endpoints (`page-audit`), 7 and 30 days, 616 calls | no failure of the product: the 46 listed take only a POST, or need an id or a sign-in |
| Every page drawn: light at 1500 / 820 / 412 px, dark at 1500 / 412 px, the phone shell at 390 px | 870 renders. 21 findings of the last sweep are gone, 9 are new, 2 of those 9 are real |

**Found and fixed (in PR 105, not deployed yet).**

| Where | What was wrong |
|---|---|
| `driver_online_hour` | its full pass was cancelled at 120 s after the deploy, as on 2026-12-18; it has the 600 s of the other full passes now |
| Garage costs and Who is responsible, phone | the month lists and the search drew in the browser's own grey: the rule that gives every field one look named `#view`, and the phone draws inside `#m`. The phone's search and note boxes were 15.2 px too, and an iPhone zooms in on anything under 16 |
| Off the road, Tesla health | FIX-STATUS TES: 135 questions, 48 of them the driver's own to fix; one line printed blank |

**New, and right:** three garage visits answer 404 because the route list asks for made-up numbers. A driver's Record by
month, a car's Trips and the map's replay took over 4.5 s once each on a cold look.

**Left, for the stage that rebuilds the page:** the list of the sweep before this one, less what PR 104 fixed.

## Stages 2, 3, 4 and the side stage — 2026-12-25

The audit's list was worked issue by issue in the copies, and each report was checked by somebody who had not written it.

| Stage | Issues in the plan | Closed or changed | Left, with the reason |
|---|---|---|---|
| 2 | 104, and the shared ones that touch it | all but the phone | the phone (Stage 6), the car page (Stage 7) |
| 3 | 192 | all but the parts in FIX-STATUS "Not done" | Salik on a real file, who paid a charge, the date a statement arrived |
| 4 | 42 | all but known places | nobody has given the pins of the yards and staff housing |
| Side | 268 | all but the parts named below | sign-in before an upload or an answer (security, postponed); an expected start time (no rota is held); a holiday list; offers from Uber and the hotels |

**The whole joined product, 2026-12-25, on the practice server:** 157 routes drawn at 1500 and 390 px in light and in dark
(628 drawings) and every figure compared with the answer it came from at 1440 and 412 px. Nothing real was found. What the
tools listed, and why it stands: the driver photos of the made-up data cannot load here (87 of the "errors"); a heat map's
see-through shade is read as a colour of its own (joiners, below target); online hours has twenty rows because twenty hours
of the day had passed; Today's Top drivers is a month beside `/api/day`'s one day.

Looked at in the browser on the practice server at 1500, 820 and 390 px, light and dark. **Not looked at on production:**
the pages read answers the live server does not give yet. After the deploy: every row of FIX-STATUS AUTO-AB's table of
moved figures, then the whole sweep.

## Production sweep after PR 105 — 2026-12-27

Read-only, through `bin/prod-mirror.mjs`, 00:40 to 02:00 UTC (before Dubai's working day), on `bb5753b`. Production was
watched and did not restart; the API stood at 36–58% of its memory throughout.

| Pass | Result |
|---|---|
| Main totals before and after the deploy | the same to the fils, but for new trips |
| Every GET address once, 287 | none failed; 49 need a parameter, 20 an id, 4 a sign-in |
| Endpoints (`page-audit`), 7, 30 and 90 days, 113 views | no failure of the product: the 46 listed take only a POST, or need an id |
| Live invariants (`live-audit`) | 46 hold, 5 do not, all of the known kinds |
| Figures against the API, 181 routes at 1500 and 390 px | no wrong figure. Phone numbers are printed with spaces; Top performers was compared with the week before (90 of 90 right by hand) |
| Every page drawn: 1500 px light, 390 px light, 820 px dark | 543 renders, none broken. The 404s are made-up ids in the route list |
| Links, 181 routes | one kind of broken link, on a car’s page: fixed (SWEEP105) |

**Found, fixed and deployed the same morning (`28ace52`):** FIX-STATUS SWEEP105. **Moved as expected:** alerts per 100 km went up, because km
driven with a silent tracker no longer count; Where the money is counts the cash carried in.

**Checked and right:** the round-number tables (20 and 30 rows) are whole, their total rows say so; a driver's Pay tab
says why it is closed.

### Swept again after PR 106 — 2026-12-27, 03:43 to 04:27 UTC, on `28ace52`

Read-only, no restart, the API at 32–49% of its memory.

| Pass | Result |
|---|---|
| Every page drawn: 1500 px light, 390 px light, 820 px dark | 543 renders, no page error. The phone's Unauthorized trips list was 33 px too wide and is right |
| Figures against the API, 181 routes at 1500 and 390 px | no wrong figure: the two pages named are the known false findings (Phone numbers with spaces; Top performers read against the week before) |
| Links, 181 routes | nothing broken; the car's "Record a handover" keeps the car |

**Slow, not stuck.** A driver's page (820 px) and Live day (phone) were still loading when their turn came, during the
collector's roll-up of 04:07 to 04:17. Alone they fill in 4 to 6 s. In the same minutes four reads over the tracker's
positions took 11 to 17 s; no query changed in PR 106. If a reader meets it, start there: `/api/live` and the coverage reads.

## The app walked as each role – 2026-12-28 (branch, practice copy, sign-in required)

Eleven roles, every page of each one's menu, at 1500 px and in the phone build at 390 px; then 164 steps of daily work,
each tried as the role whose job it is, on a practice database with sign-in required.

| Pass | Result |
|---|---|
| Pages of each menu, computer and phone | eight kinds of fault, all fixed: FIX-STATUS ULM |
| 164 steps of work | 156 go through; eight are refused on purpose (three of them a question to the operator) |
| Every answer searched for a figure no rule covers | 21 addresses had one; closed (`test/access_leaks.test.mjs`) |
| Signing in, signing out, a forgotten password, a new phone, a lost phone, the emergency code | each works to the end, on both builds |
| An independent reading of the sign-in code | twelve points, fixed |
| Every browser test file, on the joined code (160 files, 7,671 checks) | 158 files green. Two looked too soon on a busy machine and now wait for what they look at: `arkiv_motion` (the busy line, before the page had asked its first question) and `phone_menu` (a chart one frame before it is redrawn at its real width) |
| After the last join: the 164 steps again, and 78 openings of the pages the readings changed | the same eight refused on purpose; no page with a fault. "Ready for sign-in" said "Open missing" on a button and ran two Owners together in one sentence: fixed (`test/golive.test.mjs`) |

## Every linked page, as each role – 2026-12-28 (branch, practice copy, sign-in required)

The walk above opened menus. This one collected every link the app draws (121 views, 304 kinds of link), kept one of each
kind that opens a page or a tab with an address of its own (187), and opened all of them as each of the twelve roles, on
the computer at 1500 px and in the phone build: 4,488 openings. It looks for a page that breaks, an error on the page, a
question the role is refused, and "null", "undefined" or "NaN" where a person reads.

| Found | Done |
|---|---|
| One day's page broke for the Dispatcher: it counted driving alerts it had not been sent, and asked for Net Revenue as every role | lists that did not come are empty, money is asked only by a role that may see it. `roles_page`, by revert |
| One journey's page broke for HR: a list a role may not read arrives as `null`, and the page counted it | the bookings near the journey read "not shown to your role", never "no booking". `roles_page`, by revert |
| Nothing else, on either build | – |

The whole suite, browser included, once on the same day: 636 files, 26,559 checks. Thirteen files failed, twelve on a name
that had changed that day and one (`driver_day_page`) only while another walk was loading the machine; all thirteen pass.
Two faults were in the tests and not in the app (COVERAGE, traps): a comparison across a turning minute, and a runner that
lost the last lines of a test.

## Production sweep after PR 107 — 2026-12-28

Read-only, through `bin/prod-mirror.mjs`, 12:29 to 13:26 UTC, on `67639d1`. That is inside Dubai's working day, because the
operator asked for the deploy at that hour; so the 90-day run of `page-audit` was **not** made. Production did not restart, refused no
request, and the API stood at 38–55% of its memory.

| Pass | Result |
|---|---|
| Income Statement, November and 1–27 December, before and after the deploy | the same to the fils |
| Migrations v180–v193 | ran on the first boot, none failed |
| Endpoints (`page-audit`), 7 and 30 days, 126 views, 1,102 calls | no 5xx. The 404s take only a POST or need an id, the 400s need a parameter, two 401s are the SMS and sign-in addresses |
| Live invariants (`live-audit`) | 47 hold, 5 do not: people (twice) and trips a few apart, forecast percentages out of range, and addresses that need a parameter |
| Every page drawn: 1500 px light, 390 px light, 820 px dark, 181 routes each | none broken. Seven pages were still loading when their turn came; reopened, each filled in 3.5 to 18.5 s while other passes were running |
| Figures against the API, 181 routes at 1500 and 390 px | no wrong figure that the pass can see; see "false findings" below |
| Links, 181 routes | none malformed |
| Cut lists (`slice-audit`) | 15, one named: Where the money is, "Who is holding cash". It says "The 10 who have held cash longest" and links to all |

**Found, fixed and live the same afternoon (PR 108, `5420bed`, 14:02 UTC):**
- the day page did not notice a source that had stopped;
- "Page not found" linked to the wrong page;
- "Cars reporting" counted cars that only Uber had placed;
- Unauthorized trips and Segments gave an untrue reason for an empty list of cars, and Online time gave none for an empty column;
- a car's page counted Uber's driver-status rows as tracker positions. With no tracker reporting since 26 December, twelve
  cars of twelve asked said their newest was under two hours old. Idle days and the chart of what the tracker saw read the
  same rows.

**False findings of `numbers-audit`, so nobody measures them again.** The strip at the top of every page asks `/api/day` for
today, and the pass holds today's rows against any table on the page with the same car or platform: that gave one car's
Gross Revenue on yesterday's day page, and an "average trip distance" on Platforms that is today's total. Top performers is
still read against the week before (91 of 91 distances right against its own week). Phone numbers are printed with spaces.
"In these dates" does name a window.

**Slow.** In the minutes after the restart single lookups took up to 32 s; later about 2.5 to 2.8 s.

**Not caused by this release:** the tracker outage (COVERAGE, traps).

## 2026-12-29: finding your way on the desktop (built the same day)

**Asked:** the operator: "The UI with the nested links on desktop became too complicated for the users. How can we make
it easier whilst keeping the terminologies same? Audit only."

**How.** `api/public/menu.js` counted; 151 screens opened through `bin/prod-mirror.mjs` at 1440 × 900 (152 tried:
`approvals` draws nothing without a sign-in); the menu measured at 1280, 1366, 1536 and 1920; the menu of every role worked
out with `canOpenView`; Back tried from two long lists. The app keeps no record of which pages people open, so the
grouping below is judgement, not usage.

**Found.**

| what | measured |
|---|---|
| Names in the menu | 110 in 8 sections (107 pages and 3 sub pages); Finance alone 27 |
| Tabs inside pages | 112 on 27 pages, drawn like the menu rows above them |
| Deepest place | 5 levels: Finance, Cash and balances, Hotel and corporate accounts, Empty km, By hotel; six rows of choices before the first figure |
| Rows of choices above the content | four or more on 40 of 151 screens |
| Where a Finance page's content starts | 353 px of 900 (median, with the feed-down banner showing) |
| Drivers strip at 1366 px | five pages off the right edge (Online Hours, Late starts, Cancellations, SMS log, Send a text); six at 1280, three at 1536 |
| Finance strip at 1366 px | four rows |
| The same three names twice on one screen | How riders paid, Cash held by drivers, Hotels owed: in the strip and again as the page's tabs |
| Back from a driver | returns to the TOP of the list, not to the row (`settlement/cash`, `low-performers`): `render()` scrolls to 0 and nothing restores it |
| A driver or car opened from another section | the whole menu changes to Drivers or Fleet, and the crumb leads to that list, not to the page the reader came from; 40 kinds of page link to a driver |
| Finding a page by typing its name | not possible on the desktop |
| One role's daily pages | HR officer in 5 sections; Operations, Dispatcher and Safety in 4 |
| One name, several things | Today, Drivers (section and page), Unauthorized trips (section, page, driver tab), Record (section and driver tab) |

**Recommended, in this order, every name kept.** 1. Back returns to the row, and a detail page says "Back to" the page it
was opened from. 2. One menu on the left: the same eight sections, one open at a time, 40 lines in place of 110; related
pages share a line and become its tabs, six at most. 3. One row of tabs, never two: a page's own tabs become a "Show" list
where it is itself a tab. 4. Each desk's daily pages first, chosen on the computer while sign-in is optional, by role
after. 5. One box that finds a page, a driver or a plate, and knows everyday words. The working picture, with the place of
every page, is a private claude.ai page of the operator's ("Simpler menu, same names").

**Built the same day** (FIX-STATUS MENU), on the operator's "Let's complete the menu but remember the menu should be
retractable and with micro animations and preferably with icons that over the time will be easier to understand". All five,
every name and every address kept.

| what was found | before | now |
|---|---|---|
| Names in the menu | 111 (with the Tesla control page), 27 in Finance | 40 lines in the same 8 sections, one section open at a time |
| Rows of tabs above the content | up to six rows of choices | one row; a page's own tabs are its "Show" list. Only a driver's and a car's page keep their own row, and nothing stands above it |
| Off the right edge at 1366 | five Drivers pages | none: six tabs at most, a longer line has fewer |
| Back from a driver | the top of the list | the same row, at the same height, marked for a moment, also inside a table that scrolls by itself |
| Opened from another section | the menu changed and the crumb led elsewhere | "Back to Cash held by drivers", and that page stays lit |
| Finding a page by typing | not possible | `/`: a page by its name or an everyday word, a driver, a plate |
| Daily pages in 4 or 5 sections | everybody | My pages: a desk's list, by role once signed in, with pins |

**The pass.** Every kind of page at 1920, 1440, 1366, 1280, 1200, 1024, 1000, 820 and 390, light and dark, open, folded and as a drawer,
on the fixtures, and four pages on production's own answers. Found and fixed in it: beside the open menu a leading
figure broke over two lines ("AED / 13,460.00"), and two charts stood side by side in room for one, because the
stylesheet asked the window's width and not the page's (now `data-room`, COVERAGE traps); the Show list opened under the
sticky controls; on the phone's More list the arrow fell onto a line of its own; Escape shut a folded section's list and
the returning focus opened it again.

**Still to learn from use:** whether the 40 lines are the right ones. The operator lets a few of the staff try it; moving a page is one
line in `api/public/menu.js` LINES.

## Production sweep after PR 110 — 2026-12-29

Read-only, through `bin/prod-mirror.mjs`, 05:29 to 06:38 UTC, on `595f3dc`. Inside Dubai's working day, because the operator asked for the
deploy at that hour, so the 90-day run of `page-audit` was **not** made. Production did not restart and refused no request.

| Pass | Result |
|---|---|
| Endpoints (`page-audit`), 7 and 30 days, 1,110 calls | no 5xx. 118 answered 400, 401 or 404: a parameter or an id the pass does not have |
| Live invariants (`live-audit`) | 47 hold, 6 do not, the same kinds as after PR 107: people and trips a few apart between two reads, a ranking name twice, forecast percentages out of range, addresses that need a parameter |
| Every page drawn: 1500 px light, 1100 px light, 820 px dark, phone 390 px light, 183 routes each | none broken. Against the sweep after PR 107 the findings are the same but for a handful. Pages still loading at their turn (`overview`, `month-close`, `unit?days=90`, `segments/verdict/unauthorized?days=180`, a driver's Pay, `watchlist/1`) were reopened: each filled in 2 to 7 s |
| Figures against the API (`numbers-audit`), 183 routes at 1500 and 390 px | no wrong figure that the pass can see. Three pages named, all false: phone numbers are printed with spaces, Top performers is read against another week, and Tesla control prints "139 days ago" where the answer says 3,351 hours |
| Links, 183 routes | none malformed |
| Cut lists (`slice-audit`) | 15, one named: "Who is holding cash", which says so and links to all |

**New at 1100 px (never measured before, beside the open menu):** the leading tile is 3 px wider than its frame on a driver's record and on Compare, and
10 px on a driver's Territory. **At 390 px** a panel is 4 px too wide on 25 pages (28 after PR 107). Left: nothing is hidden by it.

## Production sweep after PR 112 and PR 113 — 2026-12-29

Read-only, through `bin/prod-mirror.mjs`, 18:20 to 19:26 UTC, on `b0d8968`. Outside Dubai's working day. Production did not restart.

**The walk is 231 addresses from this sweep on, not 183.** The list was kept by hand and had missed 48 of the menu's 109 pages; it is read from the
menu now (`test/routes_list.mjs`, FIX-STATUS SWP113).

| Pass | Result |
|---|---|
| Endpoints (`page-audit`), 7 and 30 days, 1,114 calls; 90 days, 545 calls | no 5xx in any of them. The ones that answered 400, 401 or 404 are the same addresses in every window: a parameter or an id the pass does not have, or an address that only takes a change |
| Live invariants (`live-audit`), 1–28 December | 4 do not hold, the kinds known since PR 107: people 116 against 121 (twice) and trips 20,191 against 20,222 between two reads, forecast percentages out of range |
| Every page drawn at 1500 px light, 820 px dark and phone 390 px light, 231 addresses each | none broken. Pages still loading at their turn were reopened alone: each filled in, in 2 to 19 s. The slowest of the new ones are `target`, `to-do` and `shift-plan` (2 to 7 s). Not found, and rightly: `watchlist/1`, and ids that exist only in the mock |
| Figures against the API (`numbers-audit`), 231 addresses at 1500 and 390 px | no wrong figure that the pass can see. Two pages named, both false: Document expiry prints phone numbers with spaces, Tesla control prints "139 days ago" where the answer gives hours |
| Links, 231 addresses | none malformed |
| Cut lists (`slice-audit`) | 15, one named: "Who is holding cash" (`where.js:176`), which says so and links to all |

**New from the 48 pages:** the boxes of "Driver questions" touched each other (fixed, SWP113). A panel is 4 px too wide at 390 px on `policy` and
`same-person` too, as on the 25 pages named after PR 110. `where` and `same-person` end their lists at 25 and 50 rows; whether more exist is not said in
the list itself. Left.

## Production sweep after PR 115 — 2026-12-30

Read-only, through `bin/prod-mirror.mjs`, from 10:23 UTC, on `7d44183`. Production did not restart. Released inside Dubai's working day on the operator's
word ("deploy now"), so by day only the 28 pages the release changed were walked, one pass at a time and over short windows. The walk of all 231
addresses waits for the evening.

| Pass | Result |
|---|---|
| The new addresses (`/api/calls`, `/api/shift-notes`, `/api/cash/taken`, `/api/contacts`, `/api/fleet/roster`, `/api/upkeep/km/trackers`, `/api/to-do`) | all 200. `/api/cars/known` without a plate 400, as meant. To do: 18 items, none failed, 2.3 s |
| 28 changed pages drawn at 1500 px light, 820 px dark and phone 390 px light | none broken. Named by the pass and looked at: minutes late and "Cannot go out" carry their meaning in words (no sign needed), the tick boxes of Block Uber cash trips read as an empty column, a shade of the heat map in Below target reads as a colour of its own, Access is closed without signing in. Three panels 3 to 4 px too wide at 390 px (`to-do`, `tesla-control`, `settlement`), the kind known since PR 110: gone when the page is opened alone |
| Figures against the API (`numbers-audit`), the same pages at 390 and 1500 px | no wrong figure. Two named, both false: Tesla control prints days where the answer gives hours, and "In these dates" on a driver changes with the dates, as it says |

## Production sweep after PR 116 and PR 117 — 2026-12-30

Read-only, through `bin/prod-mirror.mjs`, 18:04 to 19:02 UTC (22:04 to 23:02 in Dubai), on `f62e6e7`, in three lanes side by side. Production did not
restart; `/api/health` answered every 45 s, the slowest in 0.94 s. This is also the walk of every address promised after PR 115. The list is 233 now.

| Pass | Result |
|---|---|
| Endpoints (`page-audit`), 7 and 30 days, 1,124 calls | no 5xx. The 122 that answered 400, 401 or 404 need an id the pass does not have, or only take a change |
| Live invariants (`live-audit`), 1–29 December | 45 hold. The kinds known since PR 107 do not (people 116 against 121 twice, trips 21,006 against 21,037 between two reads, forecast percentages, addresses that need an id). Two more were the check's own fault, corrected in SWP117: `vehicle_driver_day` "209 min late" is on the nightly pass by design, and December's trend was compared with the 1st to the 28th only. Over the same days: 22,325 and 22,325 |
| Every page drawn at 1500 px light, 820 px dark and phone 390 px light, 233 addresses each | none broken. Pages still loading at their turn were opened again alone: each filled in, in 3 to 21 s, `month-close` (11 to 15 s) and a driver (6 to 9 s, once 21 s) the slowest |
| Figures against the API (`numbers-audit`), 233 addresses at 1500 and 390 px | no wrong figure. Named and false: Tesla control and Document expiry (known); Top earners at 390 px was compared with the week before, which it asks for as well; Airport with the whole day's Bolt revenue |
| Licences | Drivers 58 expired, Compliance 58, the same as after the deploy; Driver economics 20 |
| Links, 233 addresses | none malformed |
| Cut lists (`slice-audit`) | 15, one named, known: "Who is holding cash" |

**New, and corrected in SWP117:** the phone drew every first visit twice; the chevron of each row of More stood on a line of its own; an empty group read
"Nobody is drove, no fare in this window". **Known and left:** a panel 3 to 4 px too wide at 390 px, on 31 pages; "Unauthorized", "Expired" and minutes
late carry their meaning in words, not in a sign.

**Not covered, and why:** a hotel's own page (`property/…`) has no address with data to open. No booking held names its hotel (COVERAGE: the channel
stopped sending it), so the walk opens the mock's id and gets a rightful 404. The same holds for a handover, a hotel invoice and a garage visit: none is recorded yet.

## Production sweep after PR 118 — 2026-12-31

Read-only, through `bin/prod-mirror.mjs`, 02:49 to 03:47 UTC (06:49 to 07:47 in Dubai), on `35086e8`, in four lanes side by side. Production did not restart;
`/api/health` answered every 45 s, the slowest once in 1.99 s, otherwise within 0.9 s. Each pass was compared with the one of 30 December, finding by finding.

| Pass | Result |
|---|---|
| Endpoints (`page-audit`), 7 and 30 days, 1,124 calls | no 5xx; the same 122 as before that need an id or only take a change |
| Live invariants (`live-audit`), 1–30 December | 47 hold, two more than before: the two false alarms corrected in SWP117 are gone. The five known ones remain (people 116 against 121 twice, trips 21,939 against 21,971 between two reads, forecast percentages, addresses that need an id) |
| Every page drawn at 1500 px light, 820 px dark and phone 390 px light, 233 addresses each | none broken, nothing thrown (one page had crashed the pass on the phone the day before; not this time). More panels counted as slow (24, 22 and 17 against 11, 10 and 11): four lanes instead of three. The 18 still loading were opened again two at a time: each filled in, in 3 to 15 s, one driver page in 29 s; that page by itself takes 5 to 9 s, as before |
| Figures against the API (`numbers-audit`), 233 addresses at 1500 and 390 px | no wrong figure; the known false ones (Tesla control's days, Document expiry's phone numbers, Top earners at 390 px) |
| Links, 233 addresses | none malformed |
| Cut lists (`slice-audit`) | 15, one named, known: "Who is holding cash" |

**Nothing new.** Known and left: a panel 3 to 4 px too wide at 390 px, on 27 pages.

## The first day of a month and of a year, looked at on production — 2027-01-01

Read-only, through `bin/prod-mirror.mjs`, 04:10 to 04:31 UTC (08:10 to 08:31 in Dubai), on `35086e8`: 231 addresses at 1500 px and on the phone at 390 px, and `live-audit`.

| Pass | Result |
|---|---|
| Every page drawn | none broken, nothing thrown; `/api/health` within 0.73 s and no restart |
| Live invariants | 49 hold, two known ones do not |
| The pages that had changed most since the day before (17), opened alone | each fills in, and says why it is empty: the year is hours old. To do, Month target and Today read right; nothing was set back to zero wrongly |
| The month rules (SWP117) | right on Forecast, Capacity, Trends and Driver retention |

**Two findings**, both in FIX-STATUS JAN1: the first line of Finance and of Where the money is, and Forecast without a figure for January. Causes shows a steep fall from December to January and is
right: the row says January holds 1 of its 31 days and that it is no change in the business.
