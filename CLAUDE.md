# Fleet dashboard — read this before you touch anything

A live analytics dashboard over the Ecosine and Egari fleets. Eight upstream
providers (Uber, a hotel corporate channel, Yango, Bolt, FMS/InfoTrack
telematics, CABMAN, PowerDrive charging, Tesla), one Postgres, one collector worker,
one read API, one static front end. Everything of consequence lives under `collector/`.

This file exists because the same questions were being re-measured every
session and the same traps were being re-discovered. **Read the standing notes
below before starting work, and write down anything new you learn about a
provider's API or about this codebase, in the file that owns that subject.**
A finding nobody can look up later is a finding that gets found again.

## The standing notes, and what each one owns

| file | what it answers |
|---|---|
| `collector/docs/HANDOFF.md` | **Start here.** Where everything stands as of the last handoff: what is live vs. HEAD, what was left mid-way, what waits on the operator, and which lines of the notes below are stale. Reconciled against code, git and production. Keep it current: strike a row in the same commit that finishes it. |
| `collector/docs/COVERAGE.md` | What we actually hold per provider, measured — coverage by month, what each provider does **not** give us, credential shapes and lifetimes, when each collector runs, and a **"Traps that have cost time more than once"** section. **Read the traps section first.** |
| `collector/docs/AUDIT.md` | Every view at every width: what each rendering pass found and what was done. How to reproduce a pass. |
| `collector/docs/FIX-STATUS.md` | What is written vs. what is on production vs. what is *proven*, per fix. "Fixed" is four different states here. |
| `collector/docs/FIXLIST-2026-09-05.md` | The standing defect list — what is wrong. |
| `collector/README.md` | What each source gives, how to run the collector locally. |
| `collector/docs/DRIVER-CATEGORY-PLAN.md` | Driver category (Company · New/Commissioned/Fixed Salary, Investor, Cancelled) and Tier A/B/C: the agreed plan, and what each phase built (FIX-STATUS DCT and TIER). |
| `collector/docs/WHERE-THE-MONEY-PLAN.md` | "Where the money is": the plan for the fleet money page, the driver Money and Earnings tabs and recording hand-ins — what was measured first, the phases, and the operator's open decisions (D1–D7). |
| `collector/docs/MASTER-PLAN.md` | **The one build order**, joining the company system, the UI overhaul and the garage: stages 1–10 plus a side stage, every one of the 83 audited screens (873 issues) assigned to a stage once, the menu, the operator's questions 1–10. Where the plans below disagree on order, this one wins. A PLAN: nothing is built until the operator approves it. |
| `collector/docs/COMPANY-SYSTEM-PLAN.md` | One app that runs the whole company: every cost attributed to a driver, vehicle management, live driver salary with the operator's share bands, how each input is kept right, phases C0–C9 and the open questions (P1–P13, decisions 1–11). A PLAN: nothing is built until the operator approves it. |
| `collector/docs/GARAGE-PLAN.md` | The garage: visits, invoices, downtime, the operator's rulings. Built 2026-12-25 (FIX-STATUS GAR); its first lines say what is still to build. |
| `collector/docs/REVAMP-PLAN.md` | The revamp: one vocabulary (api/public/terms.js), one number per idea, the Income Statement; phases R1–R9 and the operator's decisions RD1–RD6. Read before renaming any figure. |
| `collector/docs/RUN-PLAN.md` | What was missing so that the company runs through this app alone: the audit of 2026-12-28 (73 jobs tried as each role), the shared base, the parts built and what is assumed. |
| `collector/docs/ULM-DESIGN.md` | Sign-in and access: the design, what is built, and **section 17: the audit of 2026-12-28, what is decided and the day sign-in starts**. |
| `collector/docs/UAEPASS-PLAN.md` | UAE PASS sign-in: PARKED. The audit (what UAE PASS requires, onboarding, the build list) and the operator's open decisions. |
| `docs/*.md` | Upstream API references (fleet tracking, analytics/reporting, unauthorized trips). |

When you fix something or learn something new about an upstream API, append it
to the right file **in the same commit as the fix**. Traps go in COVERAGE.md.

## Layout

```
collector/
  src/           collectors, one module per source under src/sources/
  api/           server.js (read API) + public/ (the front end, plain ESM)
  api/public/    one file per view; ui.js = shared components; charts.js = SVG
  sql/           schema_vNN.sql, replayed in order on every boot
  test/          625 .test.mjs files, run with `npm test` (CI: .github/workflows/ci.yml)
  bin/           audit + local-serving tools
  docs/          the standing notes above
```

## Hard rules

**Never edit an existing `sql/schema_vNN.sql`.** Migrations replay from the
start on every boot and the ledger skips shas it has already seen, so an edit
to an old file silently does nothing on production. Add a new numbered file
**and** register it in `src/schema_files.js`.

*The one exception:* `sql/schema_v53.sql` is **generated** from
`api/identity_map.js` by `bin/gen-schema-v53.mjs` and is meant to be
regenerated whenever the merge register changes — it drops and re-adds the
`person_key` generated column and recreates its indexes, and its guard probes
the LAST alias id plus the WHEN count, so a column built from an older
register rebuilds instead of being skipped. Edit the register, run
`node bin/gen-schema-v53.mjs`, and never hand-edit the .sql.

**Who is one person lives in `api/identity_map.js`,** a hand-reviewed LIST of
verified pairs — never a name rule. It applies 461 entries over 237 people
(12 hand-checked or hand-ruled, 45 from a shared-custody sweep, 81 on a phone
number the roster filed against both records, 323 from the operator's review of
2026-10-08) and holds back none: the last pairs that carried a simultaneous
trip in two cars were ruled on 2026-10-08. Nine of the twelve hand entries are
operator rulings (2026-09-22, 2026-09-29, 2026-10-08, 2026-10-12, 2026-10-15): a ruling moves the pair
to the END of `HAND_MERGES` with its evidence and any contradiction date kept,
never deleted. A link confirmed on the Same person page folds the Drivers page
but NOT `person_key` — every total counts the two records apart until the link
is promoted into the register (the review of 2026-10-08 found 295 such links).
`docs/COVERAGE.md` carries the measurements. The register is NOT the whole
answer for the Drivers page: that groups by the person spine (`driver` +
`driver_platform_id`, `src/persons.js`), which folds two person rows only while
neither carries money, and never detaches — see `sql/schema_v93.sql` and
`sql/schema_v102.sql` for recorded merges, `sql/schema_v101.sql` for a split.
`mergedIds`/`canonicalName` union across every entry on a key: 161 people
carry more than one entry. **These counts are asserted in
`test/identity_register_counts.test.mjs`** — they went stale once, at 93 over
90, and prose nobody checks is prose that lies.

**`test/mount.mjs` slices `api/server.js` and injects globals.** Any new import
added to `server.js` must be added there too, or the whole API test suite dies
with an unhelpful error.

**A figure that cannot be measured renders ABSENT WITH A REASON** — never as
zero, and never with a reason that is not the true one. This is the house
principle the dashboard exists to uphold. If you cannot prove a number, say
what is missing and why, in the UI, in plain English.

**Credentials never enter the repository.** Not in code, not in tests, not in
docs, not in a commit message. Real tokens live outside the checkout. Quote at
most a few characters of one in any report.

**Verify on production before claiming a deployment works.** Screenshots, every
modal filled. The production API caches — always append `&_=$RANDOM`.

## Verifying

**Test extremely comprehensively.** The operator, 2026-12-25: "be extremely comprehensive when you test. this will
allow us to create complete system. remember that." Each edit is still checked with its own suites as it is made;
at every milestone — before a PR is called ready, and after every deploy — the WHOLE product is tested, not only
the screens a change touched:
- the full suite once, browser included (`node test/run-all.mjs --jobs=2`), every failure either fixed or shown to
  fail on the commit before the work began (COVERAGE trap: not the last commit — the one before everything
  unshipped);
- every revert proof: take the fix out, watch its test fail, put it back;
- after a deploy, production itself, read-only, through `bin/prod-mirror.mjs` (:8200) for the browser and the
  production origin for the API: `bin/render-audit.mjs` on every page at desktop, tablet and phone widths, light
  AND dark (`THEME=dark`), and in the phone shell (`UI=phone`); `bin/numbers-audit.mjs` (every figure against the
  API answer the page was sent) at phone and desktop width; `bin/page-audit.mjs` (every endpoint behind every view,
  five windows); `bin/live-audit.mjs` (the suite's invariants on the live database); `bin/link-audit.mjs`;
  `bin/slice-audit.mjs`; nothing thrown in the console; screenshots of every changed screen. Gently: watch
  `/api/health` `started_at` and stop if it changes; long windows and downloads only outside Dubai's working day;
- each finding written down where it belongs (AUDIT.md, FIX-STATUS, the fix list) and either fixed or reported
  with the evidence — never left in a log.

```bash
cd collector
npm test                        # all 625 suites; ONE run at a time (see traps)
node bin/live-ui.mjs            # :8100 — working-tree UI against production data
node bin/prod-mirror.mjs        # :8200 — production bytes, exactly as deployed
npm run audit:pages             # every endpoint behind every view, five windows
```

Chromium in this sandbox **has no route to the internet**. Point it at :8100 or
:8200 and launch with `executablePath: '/opt/pw-browsers/chromium'`.

## Deploying

DigitalOcean App Platform. `POST
https://api.digitalocean.com/v2/apps/$APP_ID/deployments`, then poll the
deployment's `phase` until `ACTIVE`. The app id and token are held outside the
repo. Both services are `basic-xxs` with ephemeral disk — nothing may be
written to local disk and expected to survive.

Production builds from `claude/ecosine-egari-tracking-apis-rf9ong`; nothing
deploys on push. `node bin/deploy.mjs` sends `{"force_build":true}` and polls
the deployment it started to ACTIVE (the token from `DIGITALOCEAN_TOKEN` or
`--token-file`, a file OUTSIDE the repository) — an app-spec update redeploys
the last *built* commit (COVERAGE trap 25). The spec is recorded, redacted,
in `deploy/app-spec.redacted.yaml`; `node bin/app-spec.mjs --check` says
whether production still matches it. `/api/health` names the live `commit`
and `frontend` (since 2026-11-12). The image is `node:22-slim` and installs
with `npm ci` from the lockfile. A scratchpad is not storage: the old deploy
script was lost with one on 2026-10-19.

## Working style here

- Long explanatory block comments are the house style: state the defect, the
  measurement that proved it, and the reasoning. Not "fixes bug".
- Prove a fix by reverting it and watching the test fail. A test that passes
  against the unchanged file has proved nothing — this has produced a false
  "fixed" claim more than once.
- Before believing a green suite, `grep` the source to confirm the edit landed.
- **Only spawn the agents the work actually needs.** One per genuinely
  independent question, and only where the question cannot be answered inline
  — a grep, a curl against production, or reading the file yourself is the
  first choice, not the fallback. Parallel agents are for questions that do not
  share an answer; running several over the same files buys nothing and costs
  real money. Do not fan out to look thorough. The standing instruction from
  the operator is "only use the agents that are necessary", said three times
  before it was written down here.
- **Ultracode does not suspend the rule above.** Being told that cost is not a
  constraint is not being told to spend it: it raises the ceiling on what the
  work may cost, it does not lower the bar for what the work needs. So the
  question stays the same one — is there a question here that a grep or a curl
  cannot answer, and is it independent of the others? Where the honest answer
  is no, the honest number of agents is none, whatever mode is on. The
  operator said this in as many words: "even with ultracode make sure you only
  use agents wherever necessary."
