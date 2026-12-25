// Fleet Dashboard — a multipage app behind a hash router.
// Views live in this file; the per-driver detail pages live in driver.js, and
// everything shared between them (panels, tables, modals, routing, fetching)
// lives in ui.js and data.js so the two cannot drift apart.
import { barChart, gapBars, donut, hbars, scatter, fmt, empty } from './charts.js';
import { channelKey, CHANNEL_ORDER } from './tokens.js';
import { $, el, esc, panel, loading, tableFrom, kpiRow, tabBar, pill, note, entity,
  dayStr, dateStr, dtStr, timeStr, hourStr, money, pct, custody, custodyAsOf,
  sourceLabel, sourceToken, tierLabel, plural, countOf, UBER_FARE, sentence,
  verdict, foldRows, sourceLine, andList,
  markTallTables, kpiTile, kpiTiles, fitKpis, UBER_FARE_WHY, glance, secHead, absenceBand, pageFoot, clearPageFoot, swatch, notRepeated,
  glanceBand, bandTiles, FEED_BRINGS } from './ui.js';
import { dubaiDay, dubaiClock, TZ, dayMonth, monthYear } from './tz.js';
import { todayLive, FARES_LAG, tripValue, wiredNote, keptShare, netEstimate } from './today.js';
import { state, api, params, q, qAll, qChan, href, parseHash, store, setFilter,
  windowDates, windowLabel, newRender, currentGen, alive, hidesRange, hidesChannel,
  applyWindow, MONTH_SHORT, resetRetention, retentionNow } from './data.js';
/* The answer line (answers.js, answerline.js) loads with the first page that
   draws one, not with the first screen: test/lazy_pages.test.mjs holds the
   first screen under 20 modules and 1.3 MB, and the batch of 2026-11-12 had
   put both there, beside retention_note.js — 22 modules, 1,326 KB. A late
   load never paints one page's answer on the next: the render that asked
   must still be current (alive), and answers.js reads that page's state when
   it runs. A failed load draws no box and is retried with the next page
   (the page itself is unaffected).
   Clearing removes the box itself, by answerline.js's HOST_ID: lowperf.js and
   targetpage.js load answers.js on their own (they are on the phone's static
   graph), so a box can stand on the page when this loader never ran — the
   first version asked the loaded module to clear it, and #low-performers'
   box stayed on #settings (test/answers.test.mjs pins the id to HOST_ID). */
let answerMods = null;
const ANSWER_HOST = 'pageAnswer';
const loadAnswer = () => (answerMods ||= Promise.all([import('./answers.js'), import('./answerline.js')])
  .catch((e) => { answerMods = null; throw e; }));
const answer = (view, page, data) => {
  const g = currentGen();
  loadAnswer().then(([a]) => { if (alive(g)) a.answer(view, page, data); }).catch(() => {});
};
const clearAnswer = () => document.getElementById(ANSWER_HOST)?.remove();
import { volatilePath } from './swr.js';
import { rangePanel } from './daterange.js';
import { shareOf } from './verdicts.js';
import { buildShell, shellFrame, whenStyled } from './shell.js';
import { startFocus } from './focus.js';
/* MOTION (motion.js): the Arkiv skin's movement — inert unless index.html
   stamped data-motion="on" (Arkiv, desktop, not under automation). */
import { startMotion, motionView, motionEntered } from './motion.js';
/* ANS (answers.js, answerline.js): each page's answer line and Act-on strip,
   above #view under the Arkiv skin — the rules in answers.js, the box in
   answerline.js, emptied by render() on every navigation. */
/* Sign-in and access (collector/docs/ULM-DESIGN.md). The server decides; these
   only draw what it decided — which pages open, and the true reason where
   something is not shown. */
import { mountAssistant } from './agentchat.js';
import { who, loadWho, gated, canOpenView, closedBlock, withheldBanner, resetWithheld,
  WithheldError, toSignIn, signOut, roleNames, post as accessPost, installFetchGuard,
  unlessWithheld, closingClass, VIEW_CAP, VIEW_CAP_WHY, fleetLabel, fleetList, allFleetsLabel } from './access.js';
import { COHORTS } from './cohorts.js';
import { peopleCards, peopleResolved } from './people.js';
/* The payout register. Separate from #receipts, which lists every figure a
   provider FILED: this one lists only the money that actually moved, on the
   date it moved, which is a strictly smaller and differently-sourced set. */
/* Every active driver for one period on both bases, and — the part the two
   ranking pages cannot show — who is doing something different from what they
   themselves usually do. */
/* The pairs no rule can settle, and a person's verdict on them. */
/* What the header needs before a page has loaded (pages load when opened: PAGE_OF below). */
import { DRIVER_TABS, VEHICLE_TABS, PROPERTY_TABS, UNIT_TABS, isWeek, workbookUrl as monthWorkbookUrl } from './pagemeta.js';

/* Postgres sends a DATE over JSON as a full ISO timestamp, so `d.d` is
   "2026-08-21T00:00:00.000Z" and not "2026-08-21". Passing that straight back
   as a filter produced a zero-width range — every "click a day" drill opened an
   empty modal titled with a raw timestamp. */
const dayKey = (v) => String(v ?? '').slice(0, 10);

/* Where an EMPTY address goes.
   ─────────────────────────────────────────────────────────────────────────
   Named rather than inlined in the router, because two things need to agree
   about it: applyRoute below, and the test that proves an empty address is not
   treated as a mistyped one. That test used to assert the landing page's TITLE
   — so it forbade ever renaming the page it was not actually about.

   The worklist, not the ledger. Two reasons, and the second is the one that
   settles it.

   The design this shell is being rebuilt against argues that a fleet's home
   screen is a worklist rather than a report: you should land on what needs a
   decision today, not on a summary of last month. That is a matter of taste
   until you time it. Measured on production on 2026-09-06, over the window the
   page actually opens on: /api/insights answers in 0.8s and returns 101 open
   findings; /api/economics/drivers takes 4.8s, /api/kpis 40s cold, and
   /api/economics/assets 35s — and the ledger fires the last three in parallel,
   so the first thing anybody saw was eight grey skeletons.

   The worklist is also smaller than its count suggests: those 101 findings are
   twelve distinct rules, of which 27 are one dormant-vehicle rule and 25 are
   one expiring-document rule. Twenty-seven dormant cars is one decision, not
   twenty-seven — which is the next thing to fix on that page, and a better
   problem to have on a home screen than a two-minute wait.

   THEN THE OPERATOR SET A TARGET, and the home screen became the target
   (2026-10-02): "The first page simply aligns the operations and everyone
   live updates" — the month, today, and every hour on target or not, for
   revenue and for trips (./targetpage.js). Asked where the findings list
   should go, the operator chose to take it off Today: it is under Work now,
   unchanged, at the same address. */
export const LANDING = 'target';

const VIEWS = [
  /* ── Today ───────────────────────────────────────────────────────────── */
  { id: 'target', label: 'Today', ic: '◎', sec: 'Today', sub: 'The month, today and every hour — on target or not, live for everyone' },
  /* The operator, 2026-10-08: "next to target there should be a page for
     monthly view of the target, per day" — every day against its target on
     one chart, where the month lands at today's pace, and the 30 drivers
     furthest behind their share (./targetmonth.js). */
  { id: 'month-target', label: 'Month target', ic: '▦', sec: 'Today', sub: 'Every day of the month against its target, where the month lands, and the drivers behind' },
  { id: 'compare', label: 'Today vs yesterday', ic: '⧉', sec: 'Today', sub: 'Two days side by side, both counted up to the same Dubai minute' },
  { id: 'playbook', label: 'Action list', ic: '☑', sec: 'Today', sub: 'What to do next to earn more, each job with the sums behind it' },
  { id: 'insights', label: 'Findings', ic: '✦', sec: 'Today', twin: 'playbook', sub: 'What needs doing, most urgent first' },
  /* ── Finance ─────────────────────────────────────────────────────────── */
  /* The Income Statement, Finance's first page (REV1, docs/REVAMP-PLAN.md). */
  { id: 'income', label: 'Income Statement', ic: '≡', sec: 'Finance', grp: 'Statements', sub: 'Gross Revenue to Net Revenue, Cost of Revenue and Gross Profit, by platform' },
  { id: 'revenue', label: 'Revenue by platform', ic: '◇', sec: 'Finance', grp: 'Statements', sub: 'What each platform reports about money, and which ones report nothing' },
  { id: 'unit', label: 'Revenue per car and driver', ic: '◆', sec: 'Finance', grp: 'Statements', sub: 'What each car and driver earned per day, per km and per trip, including zero earners' },
  { id: 'charging', label: 'Charging', ic: '⚡', sec: 'Finance', grp: 'Statements', sub: 'What charging costs, by wallet, by car and by day, from PowerDrive' },
  { id: 'finance', label: 'Income and cash', ic: '◈', sec: 'Finance', grp: 'Statements', sub: 'What came in, what the platforms kept, what the fleet made, and where the money is now' },
  { id: 'where', label: 'Where the money is', ic: '⊜', sec: 'Finance', grp: 'Cash and balances', sub: 'Net Revenue, and where every dirham of it is now: settled, in cash, still owed, or not reconciled' },
  { id: 'settlement', label: 'How riders paid', ic: '◫', sec: 'Finance', grp: 'Cash and balances', sub: 'What riders paid with, the cash drivers hold, and what hotels and staff still owe' },
  { id: 'corporate', label: 'Hotel and corporate accounts', ic: '❖', sec: 'Finance', grp: 'Cash and balances', sub: 'What hotel and company rides earn, who pays for them, and what is still owed' },
  { id: 'advances', label: 'Advances', ic: '⊖', sec: 'Finance', grp: 'Cash and balances', sub: 'What each driver owes the fleet, and how that stands against the advance limit' },
  /* ABOVE Bank reconciliation, deliberately, and this is not a cosmetic
     ordering. Reconciliation's "bank payout" is the sum of what drivers earned
     over a period — a month on that page, built from the same daily figures
     used below — which is a real quantity and is not a transfer. This page
     holds the transfers themselves, and a reader who meets the derived figure
     first will read the measured one as contradicting it. THAT ARGUMENT IS
     UNCHANGED, and it is the whole of why this row sits where it sits.

     ── THE NUMBER THIS COMMENT USED TO CITE WAS THE WRONG WEEK ────────────
     It read: "Measured on Ecosine's closed week of 7–13 Sep 2026:
     reconciliation says AED 110,962.09 and Uber's own books say the wire was
     AED 103,567.54." That is a gap of AED 7,394.55, and 7,394.55 / 103,567.54
     = 7.14% — which is where the "7.1% apart" the product printed came from.
     The division was right. The pairing was not.

     AED 103,567.54 was wired on MONDAY 2026-09-07, and a Monday wire settles
     the Mon–Sun week that ENDED THE DAY BEFORE — 31 Aug – 6 Sep. So the
     sentence set one week's driver earnings beside the wire for the week
     BEFORE it. The 7.1% was an artefact of the mismatch: large, stable,
     reproducible and about nothing.

     The wire that settles 7–13 Sep is the one paid on Monday 2026-09-14.
     Beside the right wire, read from production on 2026-09-17:

       ours — the seven daily bank_payout figures /api/reconcile prints for
       7–13 Sep, each sum(driver_payout_day.earnings) for that day:
         14,324.61 + 15,770.41 + 17,192.37 + 16,612.39
         + 17,532.04 + 15,726.00 + 13,804.27              = 110,962.09
       Uber's wire, Mon 2026-09-14                        = 111,179.66
       difference                                              217.57  (0.20%)

     The two registers agree to a fifth of one percent. They still count
     different events — a week of per-driver earnings is not a transfer — and
     that difference in KIND, not a seven-percent disagreement in SIZE, is the
     reason the measured page is read first. The ordering survives its evidence
     being corrected; the operator no longer gets told their books are out by
     seven percent. See api/public/payouts.js for the per-transfer comparison
     that now does this arithmetic against the week each wire names, rather
     than by hand in a comment against whichever wire was nearest. */
  { id: 'payouts', label: 'Settlements received', ic: '⇛', sec: 'Finance', grp: 'Checks', sub: 'Every transfer a platform reports making to the company, on the date it reports' },
  { id: 'reconcile', label: 'Payout check', ic: '⇌', sec: 'Finance', grp: 'Checks', sub: 'Month by month: the payout Uber reports against the payout we expected' },
  /* The register the finance team asked for in as many words: "how much got
     into the account, which date, from the source exactly". Above Bank
     reconciliation because it is what reconciliation is done AGAINST. */
  { id: 'receipts', label: 'Provider statements', ic: '⑉', sec: 'Finance', grp: 'Checks', sub: 'Every amount a provider sent us: the dates it covers, what it is, and whether it is counted' },
  { id: 'provenance', label: 'Audit trail', ic: '⌗', sec: 'Finance', grp: 'Checks', sub: 'How Net Revenue is built, feed by feed' },
  /* ── Record ──────────────────────────────────────────────────────────── */
  { id: 'deposits', label: 'Cash hand-in', ic: '⇩', sec: 'Record', sub: 'Record cash a driver hands to the office. Each hand-in reduces what he holds' },
  { id: 'advance', label: 'Advance or deduction', ic: '⊕', sec: 'Record', sub: 'Record money a driver now owes the fleet, or has paid back' },
  { id: 'salary', label: 'Monthly payroll', ic: '⊞', sec: 'Record', sub: 'One salary per driver per month, as the payroll decided it' },
  { id: 'monthly-totals', label: 'Payroll and Salik totals', ic: '⊠', sec: 'Record', sub: 'One total a fleet for what the drivers were paid and one for Salik: the two figures Gross Profit waits for' },
  { id: 'salik-statement', label: 'Salik statement', ic: '⊝', sec: 'Record', sub: 'Load the statement as a file: every crossing kept, and the file refused if its lines do not add up to its own total' },
  { id: 'record-cost', label: 'Cost or supplier bill', ic: '⊡', sec: 'Record', sub: 'What we spent, on which car, person or office, and who pays for it, with the bill as proof' },
  { id: 'recovered-trip', label: 'Recovered trip', ic: '↩', sec: 'Record', sub: 'Money received for a trip that was on no booking. It is not a cash hand-in, and it changes no cash balance' },
  { id: 'hotel-payment', label: 'Hotel payment', ic: '❑', sec: 'Record', sub: 'Record money a hotel, a company or the payroll paid for rides it was billed for' },
  { id: 'opening', label: 'Opening cash balances', ic: '⊙', sec: 'Record', sub: 'Count the cash each driver holds on one day. His cash held starts from there' },
  { id: 'policy', label: 'Advance limit', ic: '⊨', sec: 'Record', sub: 'The most a driver may owe the fleet, as a share of his Net Revenue' },
  /* Beside it, because it is the other half of the same subject: that page
     shows what a rule PROVED, this one asks about what it cannot. */
  { id: 'import-sheet', label: 'Import a sheet', ic: '⇪', sec: 'Record', sub: 'Bring in opening balances, salaries and tolls from a spreadsheet' },
  { id: 'missing', label: 'What is missing', ic: '⌀', sec: 'Record', sub: 'What each month still needs, whose job it is, and closing the month' },
  /* ── Drivers ─────────────────────────────────────────────────────────── */
  { id: 'drivers', label: 'Drivers', ic: '◧', sec: 'Drivers', sub: 'Who drove, and what each one brought in' },
  { id: 'roster', label: 'Headcount and status', ic: '☰', sec: 'Drivers', sub: 'Every driver on the books, who is working, and who is idle, new or blocked' },
  { id: 'retention', label: 'Joiners and leavers', ic: '⇅', sec: 'Drivers', sub: 'Whether the driver count fell because people left or because nobody joined' },
  { id: 'top-performers', label: 'Top earners', ic: '▲', sec: 'Drivers', sub: 'The last complete week, and what the best did differently' },
  { id: 'low-performers', label: 'Below target', ic: '▼', sec: 'Drivers', sub: 'Gross Revenue against each driver’s own Gross Revenue target, and who is improving' },
  /* Beneath the two ranking pages because it is the question they cannot
     answer. They rank a week; this one measures each driver against their OWN
     record, so a steadily excellent driver never appears on it and one in the
     middle who has quietly halved does. */
  { id: 'performance', label: 'Week on week', ic: '◲', sec: 'Drivers', sub: 'Trips and Gross Revenue per driver, against the week before and against their own normal' },
  /* Beside Compliance, because it is where most of that page's documents now
     come from: the operator's HR export is the only source for passport,
     Emirates ID, visa and RTA-permit expiry, and HR's licence date leads. */
  { id: 'driver-category', label: 'Category', ic: '⌸', sec: 'Drivers', sub: 'What each driver’s contract with the company is, and the tier (A, B or C) they reached last month' },
  { id: 'online-hours', label: 'Online hours', ic: '◷', sec: 'Drivers', sub: 'Uber accounts online in each hour of a day. Uber keeps 31 days; FleetMirror keeps every day since 28 Jul 2026.' },
  { id: 'online-time', label: 'Late starts', ic: '◔', sec: 'Drivers', sub: 'Who came online on Uber after the start time you set. Where Uber has no online time, a booking before it counts as on time.' },
  { id: 'cancellations', label: 'Cancellations', ic: '⊘', sec: 'Drivers', sub: 'Every driver with a cancelled booking, and whether they or the rider called it off' },
  /* Because the fold is now partly a RULE, and a rule that joins two humans
     has to be readable by the person who knows them. Under People rather than
     under Sources: it is a claim about who somebody is, not about a feed. */
  /* The texts drivers are sent on their own — the 05:00 cash reminder and
     the request to register a trip — and every one held back, with why.
     Under People: each row is a message to a person. */
  { id: 'messages', label: 'SMS log', ic: '✉', sec: 'Drivers', sub: 'Every text sent to a driver, and every one held back with its reason' },
  /* ── Fleet ───────────────────────────────────────────────────────────── */
  { id: 'live', label: 'Fleet right now', ic: '◉', sec: 'Fleet', sub: 'Positions from the FMS and CABMAN trackers and Uber\u2019s driver status, checked every few minutes' },
  { id: 'vehicles', label: 'Cars', ic: '▤', sec: 'Fleet', sub: 'How much each car is used, and how much money it brings in' },
  /* The garage (docs/GARAGE-PLAN.md) and Tesla's own record of our cars. */
  { id: 'off-road', label: 'Off the road', ic: '⊖', sec: 'Fleet', sub: 'Every car that is not working, why, since when, and when it is expected back' },
  { id: 'garage', label: 'Garage', ic: '⚒', sec: 'Fleet', sub: 'Every garage visit, what was done, what it cost, and work that was done twice' },
  { id: 'accidents', label: 'Accidents', ic: '⚠', sec: 'Fleet', sub: 'What happened, who pays, and whether the insurer has paid' },
  { id: 'car-health', label: 'Tesla health', ic: '♡', sec: 'Fleet', sub: 'Battery, range, tyres, warnings, warranty and service visits, as each Tesla reports them' },
  { id: 'compliance', label: 'Papers due', ic: '❑', sec: 'Fleet', sub: 'Driver licences and vehicle papers, and when each one expires' },
  { id: 'safety', label: 'Driving safety', ic: '△', sec: 'Fleet', sub: 'Harsh braking, speeding and sharp turns from the car trackers, plus tracker faults' },
  /* Asked for as "a tab on fleet with the vehicles numbers active on uber but
     not receiving any seat sensor or FMS data and which one's receiving". One
     row per car Uber lists as active, green or red per feed, and who to ring.
     Every rule behind it is in api/feed_routes.js. */
  { id: 'feeds', label: 'Tracker data', ic: '◌', sec: 'Fleet', sub: 'Which cars active on Uber are sending seat-sensor and FMS data, and which are not, with each driver and their phone' },
  /* ── Unauthorized trips ──────────────────────────────────────────────── */
  { id: 'unauthorized', label: 'Unauthorized trips', ic: '⚠', sec: 'Unauthorized trips', sub: 'Trips where the seat sensor saw a rider but no platform has a booking' },
  /* Each such trip followed until a person has decided it, and the money that
     comes back (docs/COMPANY-SYSTEM-PLAN.md section 5A). */
  { id: 'to-review', label: 'To review', ic: '☑', sec: 'Unauthorized trips', sub: 'Each trip with no booking, followed until somebody has decided what it was' },
  { id: 'money-recovered', label: 'Money recovered', ic: '⊕', sec: 'Unauthorized trips', sub: 'What drivers paid back for trips with no booking, and where every one of those trips went' },
  /* THE LIST ITSELF, WITH AN ADDRESS. Asked for as "another tab of all
     unauthorized trips" — and until now there was no way to ask for one. The
     page above folds its segment list to eight of N and has no tab bar;
     #segments has always held the full filterable list and was reachable only
     by clicking a donut slice or a verdict chip, which is not a destination
     anybody can be sent to. It is the same page, not a second one: it now
     carries the attribution — who the evidence names beside each journey, on
     which rung, and how much of the list cannot be narrowed to one person at
     all. DRILL_PAGE already mapped `segments` into this section, so the strip
     lit correctly before this row existed and still does. */
  { id: 'segments', label: 'Full list', ic: '≣', sec: 'Unauthorized trips', sub: 'Every trip that carried a passenger nobody booked, with the likely driver and how sure we are' },
  /* ── Operations ──────────────────────────────────────────────────────── */
  { id: 'overview', label: 'Fleet activity', ic: '◱', sec: 'Operations', sub: 'How many trips the fleet ran, on which platforms, and how they ended' },
  /* The record itself, browsable. Every other page here aggregates it; this
     one lists it, which is what an operator wants when they remember a job
     and not a statistic. */
  { id: 'trips', label: 'Every booking', ic: '≣', sec: 'Operations', sub: 'One row per booking, completed or not, newest first' },
  { id: 'platforms', label: 'Platforms', ic: '◨', sec: 'Operations', sub: 'Uber, Bolt, Yango and the hotel channel side by side: bookings, money, completion and offers accepted' },
  { id: 'demand', label: 'When bookings come in', ic: '◷', sec: 'Operations', sub: 'Bookings by hour, weekday and day for the chosen dates' },
  /* The other half of the market, and the only page in the product that
     measures supply. It sits beside Demand because it is the same axes with
     the other series on them. */
  { id: 'supply', label: 'Online time', ic: '◑', sec: 'Operations', sub: 'When and where drivers on Uber are online without a trip' },
  { id: 'optimise', label: 'Where cars wait', ic: '◎', sec: 'Operations', sub: 'Where cars wait for their next booking, and which cars to move' },
  { id: 'corridors', label: 'Routes', ic: '⇄', sec: 'Operations', sub: 'Which pickup areas feed which drop-off areas, and what each route earns' },
  /* The operator, 2026-11-16: "add flight details and flights actually
     landing, and how that impacts the airport trips" — landings at DXB and
     DWC from the OpenSky Network beside the fleet's airport pickups, hour by
     hour, and the relationship over a window (./airport.js, /api/airport). */
  { id: 'airport', label: 'Airport', ic: '✈', sec: 'Operations', sub: 'Flights landing at DXB and DWC hour by hour, the fleet’s airport pickups, and how the two move together' },
  { id: 'forecast', label: 'Forecast', ic: '◠', sec: 'Operations', sub: 'Expected bookings for the next three months, and how sure that is' },
  { id: 'capacity', label: 'Driver cover', ic: '◫', sec: 'Operations', sub: 'Which hours of the week need more drivers next month than work them now' },
  { id: 'causes', label: 'Why bookings changed', ic: '◔', sec: 'Operations', sub: 'Sharp changes from month to month, split into more or fewer drivers and more or less work for each' },
  { id: 'analyst', label: 'Automated findings', ic: '◑', sec: 'Operations', sub: 'Patterns a model finds in the bookings each night, and which of them the data confirms' },
  /* ── Records and set-up ──────────────────────────────────────────────── */
  { id: 'hr-roster', label: 'HR documents', ic: '⊟', sec: 'Records and set-up', sub: 'Whose passport, Emirates ID, licence, visa or RTA driver permit has expired by HR’s dates, and the upload of a new HR export' },
  { id: 'identity', label: 'Driver records', ic: '⧉', sec: 'Records and set-up', sub: 'Platform records joined into one driver, and the evidence for each' },
  { id: 'same-person', label: 'Possible duplicates', ic: '⩸', sec: 'Records and set-up', twin: 'identity', sub: 'Pairs of records only a person can settle: one driver, or two' },
  { id: 'sources', label: 'Collection health', ic: '⛁', sec: 'Records and set-up', sub: 'Whether each source is still collecting, and how far back it goes' },
  { id: 'coverage', label: 'Missing days', ic: '▦', sec: 'Records and set-up', sub: 'Which days each source collected, and which days are missing' },
  { id: 'providers', label: 'Provider fields', ic: '⌗', sec: 'Records and set-up', sub: 'What each provider sends, where we keep it, and what no page uses' },
  { id: 'settings', label: 'Settings', ic: '⚙', sec: 'Records and set-up', sub: 'The logins each provider needs, when each runs out, and re-collecting days' },
];

/* ─────────── shell ─────────── */
/* Six rows in the rail, not thirty-six.
   ─────────────────────────────────────────────────────────────────────────
   Thirty-six destinations do not fit any laptop's sidebar, and the answer to
   that was seven collapsible groups — which is a way of hiding the problem
   from whoever is not currently looking at it. On a 13-inch browser with a
   toolbar #nav gets 522px, so a third of the product sat below a fold that
   landed in the middle of a group, and the reader's only cure was to shut the
   parts of the product they were not using.

   Six sections fit. Each one is a destination that lands on its first page,
   and the pages inside it become a tab bar under the title — so a reader sees
   the whole product in the rail and the whole SECTION in one strip, instead of
   thirty-six rows of which they can hold about six.

   The group names went with the mechanism. "Assets" is an accountant's word
   for the things every other page calls cars, and the phone build has shipped
   the same tab as Fleet since it was written — two shells naming one thing two
   ways is the disagreement this product spends its time removing. "Decide"
   named the reader's INTENT rather than the page's subject, which is why it
   could absorb seven unlike pages and did. "Trust" is an abstraction over
   three pages that answer one literal question: which collector ran, what it
   got, and what it sends. Nobody says "let me check trust"; they say "is the
   Uber feed up". And "Set up" was a group of one, which is a naming failure
   rather than a category — Settings moves to the footer beside the theme
   button. */
/* EIGHT SECTIONS, by what the reader came to do (docs/MASTER-PLAN.md section 4,
   approved by the operator 2026-12-25).
   ─────────────────────────────────────────────────────────────────────────
   The seven before these (Today, Money, Finance, Work, People, Fleet, Sources)
   split by subject, and the audit of 2026-12-24 found what that cost: money
   sat under two headings with seven pages each, five forms that RECORD money
   were filed among the reports that read it, and unauthorized trips — money
   nobody has yet — were two of seven tabs under Fleet. So: Finance is every
   report about money, Record is every form, and Unauthorized trips is a job
   of its own. Every address is what it was; only its place and name moved,
   and the pages the plan adds take their places here as each is built. */
const SECTIONS = [
  { id: 'Today', ic: '◉', to: 'target' },
  { id: 'Finance', ic: '⑆', to: 'income' },
  { id: 'Record', ic: '⊕', to: 'deposits' },
  { id: 'Drivers', ic: '◧', to: 'drivers' },
  { id: 'Fleet', ic: '▤', to: 'live' },
  { id: 'Unauthorized trips', ic: '⚠', to: 'unauthorized' },
  { id: 'Operations', ic: '◱', to: 'overview' },
  { id: 'Records and set-up', ic: '⛁', to: 'hr-roster' },
];
/* Pages that are a tab of another page's address (#settlement/cash) and have a
   place of their own in the menu: how much cash drivers hold, and what hotels
   owe, are two of the first questions Finance is asked. */
const SUB_PAGES = {
  settlement: [{ param: 'cash', label: 'Cash held by drivers' }, { param: 'receivables', label: 'Hotels owed' }],
};

/* Which section a view belongs to — EVERY view, including the ones with no
   VIEWS row.
   ─────────────────────────────────────────────────────────────────────────
   This replaces PARENT, which mapped a detail page to the top-level page it
   sits within so the rail could light it. PARENT had entries for driver,
   vehicle, property, day, performer, action, slot, segments and segment — and
   none for `trip` or `cohort`, so #trip/<id> and #cohort/<key> lit nothing at
   all and forced no group open: exactly the defect the comment it carried said
   had been fixed for the other three.

   Keyed on the section rather than on a parent page, because that is what the
   rail now shows, and covered by a test that walks every key of V and every
   VIEWS id — so the next view added cannot repeat it. */
const DRILL_SECTION = {
  driver: 'Drivers', performer: 'Drivers', cohort: 'Drivers', watchlist: 'Drivers',
  vehicle: 'Fleet', 'garage-visit': 'Fleet', accident: 'Fleet', segment: 'Unauthorized trips',
  property: 'Finance',
  day: 'Operations', slot: 'Operations', trip: 'Operations',
  action: 'Today',
  access: 'Records and set-up', approvals: 'Records and set-up', 'fleet-names': 'Records and set-up',
};
/* A cohort is reached from six different pages, so its key says where it came
   from and the rail follows it home rather than guessing. */
const COHORT_SECTION = { unit: 'Finance', settlement: 'Finance', tiers: 'Operations',
  vehicles: 'Fleet', safety: 'Fleet', roster: 'Drivers', retention: 'Drivers' };
const sectionOf = (view, param) => {
  if (view === 'cohort') {
    return COHORT_SECTION[String(param || '').split('-')[0]] || DRILL_SECTION.cohort;
  }
  return (VIEWS.find((v) => v.id === view) || {}).sec || DRILL_SECTION[view] || null;
};
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* `fleet.nav.open` is not read any more. Six rows need no collapsing, so the
   stored set of open groups, the toggle that wrote it, and the group headings
   it controlled are all gone. The key is deliberately not cleaned out of
   anybody's localStorage: it costs nothing to leave, and a reader who goes
   back to an older build of this page still finds their groups as they left
   them. */
/* The first page of a section this reader may open, or null when none —
   a section with nothing open to the role is left out of the rail entirely,
   rather than leading to a door that says "not shown to your role". */
const openIn = (secId) => VIEWS.find((v) => v.sec === secId && canOpenView(v.id)) || null;
export const firstOpenView = () => (VIEWS.find((v) => canOpenView(v.id)) || { id: 'account' }).id;
function renderNav() {
  const nav = $('#nav'); nav.innerHTML = '';
  const here = sectionOf(state.view, state.param);
  SECTIONS.forEach((sec) => {
    const first = openIn(sec.id);
    if (!first) return;
    const a = el('a', sec.id === here ? 'on' : '',
      /* The label in its own element rather than as a bare text node: a text
         node cannot be selected, and the icons-only rail below needs to hide
         the words without hiding the mark. */
      `<span class="ic">${sec.ic}</span><span class="lb">${esc(sec.id)}</span>`);
    a.href = href(canOpenView(sec.to) ? sec.to : first.id);
    /* Every page in the section, named. This was the one place the 36 subtitle
       sentences were reachable, one at a time, by hovering — they are the best
       one-line descriptions in the product and they now also appear under the
       title of the page they describe. */
    a.title = `${sec.id}: ${VIEWS.filter((v) => v.sec === sec.id && canOpenView(v.id)).map((v) => v.label).join(' · ')}`;
    a.setAttribute('aria-label', sec.id);
    nav.append(a);
  });
}

/* The pages inside the section you are in, as a strip under the title.
   ─────────────────────────────────────────────────────────────────────────
   The rail says which of six parts of the product you are in; this says which
   page of that part, and shows the others without making the reader open a
   drawer to find them. Rendered into its own element outside #view, because
   every view replaces #view wholesale and the strip must not blink on each
   navigation.

   Settings has no section and no strip: it is reached from the footer. */
function renderSectionTabs() {
  const host = $('#sectabs');
  if (!host) return;
  const here = sectionOf(state.view, state.param);
  const open = VIEWS.filter((v) => v.sec === here && canOpenView(v.id));
  if (!here || open.length < 2) { host.innerHTML = ''; host.hidden = true; return; }
  host.hidden = false;
  /* TWO PAGES THAT ANSWER ONE QUESTION are one entry here, with a switch
     between them under it (`twin`): the audit found each pair filed as two
     neighbours with two sets of counts. A twin whose partner the role may not
     open stands on its own. */
  const twinOf = (v) => (v?.twin && open.some((x) => x.id === v.twin) ? v.twin : null);
  const cur = open.find((v) => v.id === state.view);
  /* A detail page keeps its own page lit: #driver/<id> is a page WITHIN
     Drivers, and the strip should say so rather than lighting nothing. */
  const lit = cur ? (twinOf(cur) || cur.id) : (DRILL_PAGE[state.view] || null);
  const link = (v, on, to) => `<a class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''} href="${to}" title="${esc(v.sub || v.label)}">${esc(v.label)}</a>`;
  const draw = (v) => {
    const subs = SUB_PAGES[v.id] || [];
    const onSub = subs.find((x) => state.view === v.id && state.param === x.param);
    return link(v, v.id === lit && !onSub, href(v.id)) + subs.map((x) => link({ ...v, label: x.label }, x === onSub, href(v.id, x.param))).join('');
  };
  const shown = open.filter((v) => !twinOf(v));
  const groups = [...new Set(shown.map((v) => v.grp).filter(Boolean))];
  const row = groups.length > 1
    ? groups.map((g) => `<div class="tabs-grp"><span class="tabs-g">${esc(g)}</span>${shown.filter((v) => v.grp === g).map(draw).join('')}</div>`).join('')
    : shown.map(draw).join('');
  const pair = open.filter((v) => v.id === lit || twinOf(v) === lit);
  host.innerHTML = `<nav class="tabs${groups.length > 1 ? ' tabs-grouped' : ''}" aria-label="${esc(here)}">${row}</nav>`
    + (pair.length > 1 && cur ? `<nav class="tabs tabs-twin" aria-label="${esc(pair[0].label)}">${pair.map((v) => link(v, v.id === state.view, href(v.id))).join('')}</nav>` : '');
}
/* Which page inside the section a drill-down belongs to. Only for lighting the
   strip — the section itself comes from sectionOf, which covers more keys. */
const DRILL_PAGE = { driver: 'drivers', performer: 'top-performers', watchlist: 'low-performers', vehicle: 'vehicles',
  property: 'corporate', day: 'demand', slot: 'demand', trip: 'trips',
  segment: 'segments', action: 'playbook',
  access: 'settings', approvals: 'settings', 'fleet-names': 'settings' };
/* A crumb names a page by the name the menu gives it, never a second one. */
const viewLabel = (id) => (VIEWS.find((v) => v.id === id) || {}).label || id;
function setHeader(detail) {
  const crumb = $('#crumb');
  if (state.view === 'driver') {
    /* `day` is a destination, not a tab, so it is not in DRIVER_TABS and the
       lookup fell back to Overview — the page read "Overview — every platform
       this person works on" while showing one date. A subtitle that names the
       wrong thing is worse on this page than most, because the whole point of
       it is that you are looking at ONE day. */
    const on = state.sub === 'day'
      ? new URLSearchParams(location.hash.split('?')[1] || '').get('on') : null;
    const tab = DRIVER_TABS.find((t) => t.id === (state.sub || 'overview')) || DRIVER_TABS[0];
    $('#viewTitle').textContent = detail?.name || 'Driver';
    $('#viewSub').textContent = on
      ? `${dayStr(`${on}T12:00:00`)} — every job, and the waiting between them`
      : `${tab.label} — every platform this person works on, combined`;
    crumb.innerHTML = `<a href="${href('drivers')}">Drivers</a><span>/</span>`
      + (on
        ? `<a href="${href('driver', state.param, 'activity')}">${esc(detail?.name || state.param || '')}</a>`
          + `<span>/</span><b>${esc(dayStr(`${on}T12:00:00`))}</b>`
        : `<b>${esc(detail?.name || state.param || '')}</b>`);
    crumb.style.display = 'flex';
  } else if (state.view === 'vehicle') {
    const tab = VEHICLE_TABS.find((t) => t.id === (state.sub || 'overview')) || VEHICLE_TABS[0];
    const spec = detail?.spec || {};
    $('#viewTitle').textContent = detail?.name || state.param || 'Vehicle';
    $('#viewSub').textContent = `${tab.label} — ${[spec.year, spec.make, spec.model].filter(Boolean).join(' ') || 'every source that describes this asset'}`;
    crumb.innerHTML = `<a href="${href('vehicles')}">${esc(viewLabel('vehicles'))}</a><span>/</span><b>${esc(detail?.name || state.param || '')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'action') {
    $('#viewTitle').textContent = detail?.title || 'Finding';
    $('#viewSub').textContent = 'One finding, its evidence, and what to do about it';
    crumb.innerHTML = `<a href="${href('insights')}">${esc(viewLabel('insights'))}</a><span>/</span><b>${esc(state.param || '')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'day') {
    const label = /^\d{4}-\d{2}-\d{2}$/.test(state.param || '')
      ? dayMonth(`${state.param}T12:00:00Z`, { weekday: true, year: true })
      : 'Day';
    $('#viewTitle').textContent = label;
    $('#viewSub').textContent = 'Every source that saw this day — including whether each one was collecting';
    crumb.innerHTML = `<a href="${href('demand')}">${esc(viewLabel('demand'))}</a><span>/</span><b>${esc(state.param || '')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'trip') {
    /* Named, because the fall-through at the bottom of this chain takes the
       first entry of VIEWS — which is how one person's week came to be titled
       "Unit economics" and would have retitled every booking the same way. */
    const t = detail?.trip;
    $('#viewTitle').textContent = t
      ? `${sourceLabel(t.platform)} booking, ${dayStr(t.local_day)}` : 'One booking';
    /* Both ends, or a named one — a lone address joined by nothing reads as
       the pickup when it is usually the drop-off, and this channel reports one
       end far more often than the other. */
    $('#viewSub').textContent = t
      ? (t.pickup_addr && t.dropoff_addr ? `${t.pickup_addr} → ${t.dropoff_addr}`
        : t.dropoff_addr ? `Dropped at ${t.dropoff_addr}`
          : t.pickup_addr ? `Picked up at ${t.pickup_addr}`
            : 'Everything the record holds about this booking')
      : 'Everything the record holds about one booking';
    crumb.innerHTML = t?.driver_ext_id
      ? `<a href="${href('driver', t.driver_ext_id, 'trips')}">${esc(t.driver_name || 'Driver')}</a>`
        + `<span>/</span><b>booking</b>`
      : `<a href="${href('drivers')}">Drivers</a><span>/</span><b>booking</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'performer') {
    /* Without this the drill-down fell through to the final else, VIEWS has no
       'performer' entry, and `|| VIEWS[0]` retitled one person's week as "Unit
       economics" — the wrong page name in the largest type on the screen, on
       every visit. */
    $('#viewTitle').textContent = detail?.name || 'One person’s week';
    $('#viewSub').textContent = 'Day by day: what they drove, where they picked up, how long they '
      + 'carried someone and how long they waited between jobs';
    /* Back to the ranking of the SAME week. Without the week the crumb walked
       the reader out of March and into the current week, which is a different
       list of people from the one they arrived through. */
    crumb.innerHTML = `<a href="${href('top-performers', isWeek(state.sub) ? state.sub : null)}">`
      + `Top earners</a><span>/</span>`
      + `<b>${esc(detail?.name || state.param || '')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'watchlist') {
    /* A saved list from Low performers, followed (./lowperf.js). Its name is
       only known once the list is read. */
    $('#viewTitle').textContent = detail?.name || 'Watch lists';
    $('#viewSub').textContent = state.param
      ? 'The people saved below target on a day, followed from then on, beside everyone else'
      : 'Lists saved from Below target, each followed from the day it was saved';
    crumb.innerHTML = `<a href="${href('low-performers')}">${esc(viewLabel('low-performers'))}</a><span>/</span>`
      + `<b>${esc(state.param ? (detail?.name || '') : 'Watch lists')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'compare') {
    /* The default is today against yesterday, but the page takes any two days,
       and a header that still said "Today vs yesterday" over a comparison of
       the 3rd and the 10th would be a lie in the largest type on the screen. */
    const named = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '')
      ? dayMonth(`${v}T12:00:00Z`)
      : null);
    const A = named(state.param), B = named(state.sub);
    $('#viewTitle').textContent = A && B ? `${A} vs ${B}`
      : A ? `${A} vs the day before` : 'Today vs yesterday';
    $('#viewSub').textContent = 'Both days counted up to the same Dubai minute, so a day that '
      + 'has not finished is not read as a fall';
    crumb.style.display = 'none';
  } else if (state.view === 'slot') {
    const dow = Number(state.param), hour = Number(state.sub);
    const named = Number.isInteger(dow) && dow >= 0 && dow <= 6
      && Number.isInteger(hour) && hour >= 0 && hour <= 23;
    $('#viewTitle').textContent = named ? `${DOW_LONG[dow]} ${hourStr(hour)}` : 'One hour of the week';
    $('#viewSub').textContent = 'Who covers this hour, how reliably the work turns up, and where it starts';
    crumb.innerHTML = `<a href="${href('demand')}">${esc(viewLabel('demand'))}</a><span>/</span><b>${
      esc(named ? `${DOW_LONG[dow]} ${hourStr(hour)}` : state.param || '')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'segments' || state.view === 'segment') {
    /* The title, the sub-line and the last word of the path all say the page's
       own name. The path ended in the address's own code, "unauthorized" in
       lower case (audit of 2026-12-24); before that it said "all segments" over
       a list of ten. A filtered list says what it is filtered to. */
    const one = state.view === 'segment';
    const everything = state.param === 'verdict' && state.sub === 'all';
    $('#viewTitle').textContent = one ? (state.param || 'One journey')
      : everything ? 'Every journey' : 'Full list';
    $('#viewSub').textContent = one
      ? 'One journey the seat sensor recorded, and everything around it'
      : everything
        ? 'Every journey a seat sensor recorded, and how each one was classified'
        : VIEWS.find((x) => x.id === 'segments').sub;
    crumb.innerHTML = `<a href="${href('unauthorized')}">Unauthorized trips</a><span>/</span>`
      + (one ? `<a href="${href('segments')}">Full list</a><span>/</span><b>${esc(state.param || '')}</b>`
        : `<b>${everything ? 'Every journey' : `Full list${['plate', 'driver', 'day'].includes(state.param) ? `: ${esc(state.sub || '')}` : ''}`}</b>`);
    crumb.style.display = 'flex';
  } else if (['account', 'access', 'approvals', 'fleet-names'].includes(state.view)) {
    /* The masthead pages have no VIEWS row, so without this branch they fell
       through to the final else and were titled "Action list". Each page
       returns its own title and sub-line. */
    const FALLBACK = { account: 'Your account', access: 'Access', approvals: 'Approvals', 'fleet-names': 'Fleet names' };
    $('#viewTitle').textContent = detail?.title || FALLBACK[state.view];
    $('#viewSub').textContent = detail?.sub || '';
    crumb.style.display = 'none';
  } else if (state.view === 'property') {
    const tab = PROPERTY_TABS.find((t) => t.id === (state.sub || 'overview')) || PROPERTY_TABS[0];
    $('#viewTitle').textContent = detail?.name || 'Property';
    $('#viewSub').textContent = `${tab.label} — every booking this property placed, with its cost as well as its price`;
    crumb.innerHTML = `<a href="${href('corporate', 'properties')}">${esc(viewLabel('corporate'))}</a><span>/</span><b>${esc(detail?.name || state.param || '')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'unit') {
    /* Three tabs of one page, so the subtitle names which of the three is on
       screen. The title does not change: a reader who followed a link to the
       full vehicle ledger is still on Unit economics, and retitling the page
       per tab would make the two read as separate destinations. */
    const tab = UNIT_TABS.find((t) => t.id === (state.param || 'overview')) || UNIT_TABS[0];
    const v = VIEWS.find((x) => x.id === 'unit');
    $('#viewTitle').textContent = v.label;
    $('#viewSub').textContent = state.param
      ? `${tab.label} — every row carries a rate, and every column ranks by it`
      : v.sub;
    crumb.style.display = 'none';
  } else if (state.view === 'cohort') {
    /* Named here for the same reason #performer and #trip are: without a
       branch this falls through to VIEWS[0] and every drill-down on the
       product is titled "Unit economics" in the largest type on the screen. */
    const c = COHORTS[state.param];
    $('#viewTitle').textContent = c ? c.label : 'Who exactly?';
    $('#viewSub').textContent = c ? c.question
      : 'The set behind a number, with every source that holds anything about it';
    crumb.innerHTML = c
      ? `<a href="${href(c.from)}">${esc(c.fromLabel)}</a><span>/</span><b>${esc(c.label)}</b>`
      : `<b>Who exactly?</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'to-review' && /^\d+$/.test(state.param || '')) {
    $('#viewTitle').textContent = 'One trip to review';
    $('#viewSub').textContent = 'What the app saw, what the driver said, and what was decided';
    crumb.innerHTML = `<a href="${href('to-review')}">${esc(viewLabel('to-review'))}</a><span>/</span><b>Case ${esc(state.param)}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'garage-visit') {
    /* No entry in VIEWS: without this branch one visit was titled "Today". */
    const name = detail?.title || 'Garage visit';
    $('#viewTitle').textContent = name;
    $('#viewSub').textContent = state.param === 'new' ? 'Where the car goes, for what, and when it is expected back'
      : 'What is being done, what it costs, and when the car is back';
    crumb.innerHTML = `<a href="${href('garage')}">${esc(viewLabel('garage'))}</a><span>/</span><b>${esc(name)}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'accident') {
    const name = detail?.title || 'Accident';
    $('#viewTitle').textContent = name;
    $('#viewSub').textContent = state.param === 'new' ? 'When, where and who drove. The rest can follow'
      : 'What happened, the claim, and who bears the cost';
    crumb.innerHTML = `<a href="${href('accidents')}">${esc(viewLabel('accidents'))}</a><span>/</span><b>${esc(name)}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'notfound') {
    /* Named here for the same reason #performer and #trip are, and for a
       sharper one: the fall-through below takes VIEWS[0], so an address that
       does not exist would announce itself as "Unit economics" in the largest
       type on the screen — which is precisely the failure this state was added
       to end. */
    $('#viewTitle').textContent = 'Page not found';
    $('#viewSub').textContent = `#${String(state.missing || '').split('?')[0]} is not a `
      + 'destination in this product';
    crumb.style.display = 'none';
  } else {
    const v = VIEWS.find((x) => x.id === state.view) || VIEWS[0];
    /* A tab with a menu entry of its own (#settlement/cash) is titled by it. */
    const tab = (SUB_PAGES[v.id] || []).find((x) => x.param === state.param);
    $('#viewTitle').textContent = tab?.label || v.label; $('#viewSub').textContent = v.sub;
    crumb.style.display = 'none';
  }
  /* Which controls this view actually offers.
     ───────────────────────────────────────────────────────────────────────
     Three separate decisions, and they used to be one. The forecast fits whole
     months since the last regime change, so the window selector does not
     control it; the playbook DOES respect the window, because "idle this month"
     is a different list from "idle this year"; reconciliation needs the fleet
     filter and not the range, because its rows are months and a thirty-day
     window touches two partial ones. And a detail page answers "everything
     about this person" through qAll(), so a platform chip reading "egari" above
     a card reading ECOSINE described nothing at all.

     The lists live in data.js because href() has to agree with them: an
     address must not carry a filter its destination hides. See hidesRange /
     hidesChannel there.

     Each control is hidden individually rather than the whole #filters row —
     the refresh button and the "Dubai time" chip live inside it, and hiding
     the row took them off exactly the three pages that consist almost entirely
     of timestamps and whose subject is how current the data is. */
  const setDisp = (sel, hidden) => { const n = $(sel); if (n) n.style.display = hidden ? 'none' : ''; };
  /* A window and two channel chips over "page not found" are controls for a
     query nothing is running. NO_FILTER lives in data.js and lists real views;
     this state is not one, so it is excluded here rather than there. */
  const lost = state.view === 'notfound';
  setDisp('#fRange', lost || hidesRange(state.view));
  setDisp('#fPlatform', lost || hidesChannel(state.view));
  setDisp('#fFleet', lost || hidesChannel(state.view));
  /* The grain select buckets a WINDOW, so it governs exactly nothing on a page
     that has no window — and it was shown on all sixteen of them. #live,
     #sources, #day, #trip, #segment, #map, #compliance, #online-time and the
     rest each carried an "Auto grouping / By day / By week / By month" control
     that changed nothing they render, and — the part that costs more than the
     clutter — it rode along into every link leaving those pages, which is the
     documented reason #capacity's fleet chip and #causes' range chip were
     hidden. hidesRange() is already the question "does this page have a
     window": grain has no separate answer to it.

     Still set BOTH ways rather than only hidden, so a reader who passes
     through a windowless page does not lose the control everywhere after. */
  setDisp('#fGrain', lost || hidesRange(state.view));
  $('#filters').style.display = 'flex';
}
/* ─────────── views ─────────── */
const V = {};

/* PAGES LOAD WHEN THEY ARE OPENED (2026-10-27, docs/FIX-STATUS.md LAZY).
   ─────────────────────────────────────────────────────────────────────────
   Every page's module used to be imported at the top of this file, so the
   first screen waited for all of them: 76 modules and 1,185,372 bytes on the
   wire from production, of which #overview ran 24% (V8 coverage, measured
   2026-10-27). Each handler below now asks page() for its own module the
   first time its page opens; the page the address names is fetched early,
   while the shell is still asking who is signed in (the bottom of this
   file). What the header must know before then — tab names, whether a week
   is a Monday, the month's workbook — is in pagemeta.js. The shell, the strip
   and the pages written in this file load as before.

   Safe because none of the 61 modules that left the first screen does
   anything at load: no top-level call but two constants (checked with a
   parser, 2026-10-27). A page module that ever DOES something at load will
   now do it only when its page opens — keep them that way.

   NEVER TWO DEPLOYS IN ONE TAB (server.js "THE MODULE GRAPH MUST NOT RUN
   MIXED VERSIONS"). A tab opened before a deploy that opens a page after it
   would get the NEW module on top of the old ui.js and data.js it booted
   with — two programs on one screen, the 2026-09-06 failure server.js
   records. So page() reads the deploy (X-FM-Build) of the module it is
   loading and of this tab's own app.js, and reloads rather than run the two
   together. Read by a HEAD alongside the module's own fetch, so it costs no
   time; a server that does not say (the local tools, the mock) is not
   second-guessed.

   A module that will not load says why, in words, in render's failure box.
   The browser remembers a failed fetch for the life of the page — the same
   address fails again at once without asking — so one retry goes under a
   fresh address; a link error (a module asking the old ui.js for a name it
   has not got) is a deploy, and reloads, as does a second failure while the
   server still answers (the module has gone or changed). Every reload is
   once a minute at most per module, only for the page the reader is still
   on, never offline or with the server silent (a reload there is the
   browser's error page instead of ours), and only once the mark that stops
   the next one is written — so never a loop.

   A page left before its module arrived is dropped when it does, not drawn
   into the view that has replaced it (where its timers would poll for ever).

   While a module is on its way the view shows the ordinary skeleton (ui.js
   loading()'s markup), so a first visit on a slow line is a page loading,
   not a blank one: the old static imports had every page's code in hand, and
   a handler put its own skeletons up at once. A module already in hand is
   returned at once, with no placeholder and no task in between — a redraw of
   the page (data:refreshed) stays one task, as it was before. A re-import of
   a loaded module is NOT that: measured in Chromium 141, it resolves after
   an already-queued timer, and a frame was painted in between 18 times in
   300 (the review of 2026-10-27). */
const PAGE_OF = {
  'driver-category': './drivercategory.js',
  'car-health': './carhealth.js',
  'garage-visit': './garagevisit.js',
  accidents: './accidents.js',
  live: './rightnow.js',
  safety: './safety.js',
  accident: './accidents.js',
  'off-road': './offroad.js',
  'hotel-payment': './hotelpayment.js',
  'hr-roster': './hrroster.js',
  'import-sheet': './importsheet.js',
  'low-performers': './lowperf.js',
  'month-target': './targetmonth.js',
  'online-hours': './onlinehours.js',
  'online-time': './onlinetime.js',
  'money-recovered': './recovered.js',
  'recovered-trip': './recovered.js',
  'same-person': './sameperson.js',
  'to-review': './to_review.js',
  'top-performers': './topearners.js',
  advance: './advance.js',
  advances: './advances.js',
  airport: './airport.js',
  analyst: './analyst.js',
  cancellations: './cancellations.js',
  capacity: './capacity.js',
  causes: './causes.js',
  charging: './charging.js',
  cohort: './cohort.js',
  compare: './compare.js',
  corporate: './corporate.js',
  corridors: './corridors.js',
  coverage: './coverage.js',
  day: './day.js',
  deposits: './deposits.js',
  where: './where.js',
  income: './income.js',
  insights: './insights.js',
  driver: './driver.js',
  drivers: './drivers.js',
  feeds: './feeds.js',
  finance: './finance.js',
  forecast: './forecast.js',
  garage: './garage.js',
  identity: './identity.js',
  messages: './messages.js',
  opening: './opening.js',
  optimise: './optimise.js',
  payouts: './payouts.js',
  demand: './demand.js',
  platforms: './platforms.js',
  performance: './performance.js',
  performer: './performers.js',
  overview: './overview.js',
  playbook: './playbook.js',
  policy: './policy.js',
  property: './corporate.js',
  provenance: './provenance.js',
  providers: './providers.js',
  receipts: './receipts.js',
  reconcile: './reconcile.js',
  retention: './retention.js',
  revenue: './revenue.js',
  roster: './roster.js',
  salary: './salary.js',
  'monthly-totals': './monthlytotals.js',
  'salik-statement': './salikstatement.js',
  'record-cost': './recordcost.js',
  missing: './missing.js',
  segment: './segments.js',
  segments: './segments.js',
  settings: './settings.js',
  settlement: './settlement.js',
  slot: './slot.js',
  sources: './sources.js',
  supply: './supply.js',
  target: './targetpage.js',
  trip: './trip.js',
  trips: './trips.js',
  unauthorized: './unauthorized.js',
  unit: './economics.js',
  vehicle: './vehicle.js',
  vehicles: './vehicles.js',
  watchlist: './lowperf.js',
};
const loaded = new Map();            // module address → the module, once in hand
const fetchPage = (url) => import(url).then((m) => { loaded.set(url, m); return m; });
/* Which deploy a piece of code is from (server.js X-FM-Build), and whether
   the server answered at all — a fetch that failed where the server still
   answers is a module that has gone or changed, not a dropped line. */
const deployOf = (url) => fetch(url, { method: 'HEAD', cache: 'no-store' })
  .then((r) => ({ reached: true, build: r.headers.get('x-fm-build') }), () => ({ reached: false, build: null }));
const bootDeploy = deployOf('/app.js');
const SUPERSEDED = 'superseded';
const UPDATED = 'The dashboard has been updated since this tab was opened. Reload the page to open this one on the new version.';
/* The reason a page's code did not run, in words (render's failure box). */
const why = (e, reached) => {
  if (navigator.onLine === false) return 'This page’s code did not arrive: this browser is offline. It opens once the connection is back.';
  if (e === UPDATED || e instanceof SyntaxError) return UPDATED;
  if (e instanceof TypeError) {
    return reached ? 'This page’s code could not be loaded from the server. Reload the page.'
      : 'This page’s code could not be fetched: the server did not answer. Try again in a moment.';
  }
  return `This page’s code failed to start: ${e?.message || e}`;
};
/* Reload once a minute at most for this module — the mark written first, so
   a store that will not take it never reloads at all. */
const reloadOnce = (url) => {
  if (navigator.onLine === false) return;
  try {
    const k = `fleet.reload:${url}`;
    if (Date.now() - (Number(sessionStorage.getItem(k)) || 0) <= 60000) return;
    sessionStorage.setItem(k, String(Date.now()));
    location.reload();
  } catch { /* no storage: no reload */ }
};
const page = async (view) => {
  const url = PAGE_OF[view];
  if (loaded.has(url)) return loaded.get(url);
  const gen = currentGen();
  const wait = document.createElement('div');
  wait.className = 'skel'; wait.textContent = 'Loading…'; wait.dataset.wait = 'module';
  document.querySelector('#view')?.append(wait);
  try {
    const [got, now, boot] = await Promise.all([
      fetchPage(url).catch((e) => {
        if (!(e instanceof TypeError) || navigator.onLine === false) throw e;
        return import(`${url}?r=${Date.now()}`).then((x) => { loaded.set(url, x); return x; });
      }).then((m) => ({ m }), (e) => ({ e })),
      deployOf(url), bootDeploy]);
    if (!alive(gen)) throw new Error(SUPERSEDED);
    let e = got.e;
    if (!e && now.build && boot.build && now.build !== boot.build) { loaded.delete(url); e = UPDATED; }
    if (!e) return got.m;
    if (e === UPDATED || e instanceof SyntaxError || (e instanceof TypeError && now.reached)) reloadOnce(url);
    throw Object.assign(new Error(why(e, now.reached)), { cause: e });
  } finally {
    wait.remove();
  }
};

/* An address that names no destination.
   ─────────────────────────────────────────────────────────────────────────
   applyRoute() used to send every unrecognised hash to `unit`, so #hotels and
   #zzznotarealpage each drew the whole Unit economics page under the Unit
   economics title with nothing saying the address had not been understood —
   verified live on 2026-09-02, where that page leads on AED 56,437. A reader
   following a stale money link therefore read a real figure off a page they
   had not asked for. This one renders instead: no data, the address quoted
   back, and the nearest real destinations. */
/* The first page: the month, today, and today hour by hour (./targetpage.js). */
V.target = async (root) => { await (await page('target')).targetPage(root); };
V['month-target'] = async (root) => { await (await page('month-target')).monthTargetPage(root, state.param); };

V.notfound = async (root) => {
  const addr = String(state.missing || '');
  const typed = addr.split('?')[0].split('/')[0];
  /* Cheap and good enough to catch the two cases that actually happen: a page
     renamed since the link was written (#hotels → Corporate & hotels) and a
     typo close to a real id. Matched on the LABEL as well as the id, which is
     what gets #hotels to the page that holds the hotel channel, and one hotel
     or two is the same word: the label is "Hotel and corporate accounts". */
  const needle = typed.toLowerCase().replace(/(..)s$/, '$1');
  const near = needle.length >= 3
    ? VIEWS.filter((v) => v.id.includes(needle) || needle.includes(v.id)
      || v.label.toLowerCase().includes(needle)).slice(0, 4)
    : [];
  const p = el('div', 'panel');
  /* Under the page contract (plan §4 #notfound) the notice is ink, not the
     error note: a missing page is an absence, not a worse number, so it
     wears no red. The sentence, the closest destinations and the fallback
     link are the same in both skins. */
  p.innerHTML = `<div class="note"><b>#${esc(typed || '')}</b> is not a page in this `
    + 'product, so there is nothing below to read. Nothing has been filtered out and no figure '
    + 'here has been withheld — the address simply does not name a destination.</div>'
    + (near.length
      ? `<p class="cap">Closest ${near.length === 1 ? 'destination' : 'destinations'}: `
        + near.map((v) => `<a class="ent" href="${href(v.id)}">${esc(v.label)}</a>`).join(' · ')
        + '</p>'
      : '')
    + `<p class="cap">Or start at <a class="ent" href="${href('unit')}">Revenue per car and driver</a>, `
    + 'or pick a page from the list on the left.</p>';
  root.append(p);
};

/* The set behind a number. Reached from a tile or a verdict, never from the
   nav: it is a drill-down, and it only means anything with a key. */
V.cohort = async (root) => (await page('cohort')).renderCohort(root, state.param);

V.overview = async (root) => (await page('overview')).renderOverview(root);

V.supply = async (root) => (await page('supply')).renderSupply(root);

// When bookings come in: by hour, weekday and day, and the weather (demand.js).
V.demand = async (root) => (await page('demand')).renderDemand(root);

/* Subscripted, because the id carries a hyphen and V.online-time is not a
   property access. bin/page-audit.mjs matches both forms. */
V['online-time'] = async (root) => (await page('online-time')).renderOnlineTime(root);
/* Uber drivers online by hour (2026-10-14): the day is in the address,
   #online-hours/2026-10-01, so a day can be sent to somebody. */
V['online-hours'] = async (root) => (await page('online-hours')).renderOnlineHours(root, state.param);
V.cancellations = async (root) => (await page('cancellations')).renderCancellations(root);

/* The page is its own module (drivers.js), its split with the drivers' own
   pages made on 2026-12-25 when it moved to Net Revenue. */
V.drivers = async (root) => (await page('drivers')).renderDriverDirectory(root);

// The per-driver pages themselves. `state.param` is the platform driver id and
// `state.sub` is the tab — both come straight from the URL.
V.driver = async (root) => (await page('driver')).renderDriver(root, state.param, state.sub || 'overview');

// Why the numbers moved: breaks decomposed into supply vs demand, coverage
// gaps drawn as gaps, and the outside events that overlap them.
V.causes = async (root) => (await page('causes')).renderCauses(root);

/* The commercial pages. Each is a tabbed multipage view whose tab is part of
   the address, so "the eleven bookings we gave away last month" is a link. */
V.corporate = async (root) => {
  const { renderCorporate, CORP_TABS } = await page('corporate');
  return renderCorporate(root, CORP_TABS.some((t) => t.id === state.param) ? state.param : 'overview');
};
V.property = async (root) => {
  const { renderProperty } = await page('property');
  let detail = null;
  await renderProperty(root, state.param, PROPERTY_TABS.some((t) => t.id === state.sub) ? state.sub : 'overview',
    (d) => { detail = d; });
  return detail;
};
V.settlement = async (root) => {
  const { renderSettlement, SETTLE_TABS } = await page('settlement');
  return renderSettlement(root, SETTLE_TABS.some((t) => t.id === state.param) ? state.param : 'mix');
};
V.coverage = async (root) => (await page('coverage')).renderCoverage(root);
V.corridors = async (root) => (await page('corridors')).renderCorridors(root);

/* One finding, as an address. It was a modal, so the evidence trail for a
   specific problem could not be sent to the person who has to fix it — and the
   entity it named was plain text, so a finding about a vehicle dead-ended at
   the vehicle's name. */
/* One finding, as a page (#action/<code>/<entity>). Two orders until the
   operator flips the default skin: the old skin's (actionClassic) and the
   page contract (actionContract). The narrowed fetch, the not-open states,
   the tiles, the people panel and the sibling columns are shared below. */
V.action = async (root) => (actionContract(root));

const ACTION_ENTITY_VIEW = { vehicle: 'vehicle', driver: 'driver', partner: 'property' };
/* Ask for THIS rule, not for the whole list.
   /api/insights is capped at 200 over 204 findings, and this page fetched
   all of them on every load and then filtered client-side — so four genuinely
   open findings fell off the end and their pages announced "that finding is
   no longer open", which is the opposite of true. The narrowed request is
   also two hundred rows lighter on every action-page load. Falls back to the
   unfiltered list where the endpoint does not accept `code` yet. */
async function actionRows(code, entityId) {
  let page = await api(`/api/insights?code=${encodeURIComponent(code || '')}`).catch(() => null);
  const narrowed = !!page && (page.insights || []).every((r) => r.code === code);
  if (!narrowed) { page = await api('/api/insights').catch(() => ({ insights: [] })); }
  const ofCode = (page.insights || []).filter((r) => r.code === code);
  const rows = ofCode.filter((r) => entityId == null || String(r.entity_id) === String(entityId));
  return { page, narrowed, ofCode, rows };
}
function actionNotOpen(root, page, narrowed, code, entityId) {
  /* Absent from a TRUNCATED list is not the same as closed. */
  const cut = page.truncated && !narrowed;
  root.append(note(cut
    ? `This finding is not in the first ${fmt(page.limit)} findings the list returns, and the list is `
      + 'capped — so it may well still be open. It could not be looked up directly because the '
      + 'endpoint does not yet accept a rule name.'
    : 'That finding is no longer open. Either it was resolved and the engine has stopped '
      + 'raising it, or the collection window it was computed over has moved on.', cut ? 'warn' : null));
  root.append(el('p', 'cap', `Looking for ${esc(code || '?')}${entityId ? ` on ${esc(entityId)}` : ''}.`));
  const back = el('p', 'cap');
  back.innerHTML = `<a class="lnk" href="${href('insights')}">Back to the action list</a>`;
  root.append(back);
  return { title: 'Finding' };
}
const actionModelled = (r) => r.impact_kind === 'modelled' || r.code === 'idle_vehicle' || r.code === 'cancellation_rate';
const modelledWhy = (r) => (r.code === 'cancellation_rate' ? 'an estimate: 30% of the average fare for each job lost'
  : 'a modelled holding cost, not a measurement');
function actionTiles(r, view) {
  return [
    /* These arrive as the rule engine's own enum values — critical, compliance,
       vehicle — and were printed as tile VALUES, the largest text on the page,
       in lowercase. */
    { label: 'Severity', value: sentence(r.severity),
      tone: { critical: 'critical', warning: 'warn', good: 'good' }[r.severity] },
    { label: 'Category', value: sentence(r.category) },
    /* A finding about a FEED, not a thing on the road. Its id carries the
       moment the feed went quiet as well as its name — cabman:2026-08-31T07 —
       which is the right key and the wrong sentence, so the tile prints the
       feed the way every other page names it and the detail below carries the
       moment. */
    { label: 'About', html: view && r.entity_id
      ? entity(view, r.entity_id, `${sentence(r.entity_type)} ${r.entity_id}`)
      : (r.entity_type === 'source' || r.entity_type === 'platform') && r.entity_id
        ? `${esc(sourceLabel(String(r.entity_id).split(':')[0]))}${r.entity_type === 'source' ? ' <span class="dim">feed</span>' : ''}`
        : esc(`${sentence(r.entity_type || 'fleet')} ${r.entity_id || ''}`) },
    { label: 'Computed', value: r.computed_at ? dtStr(r.computed_at) : '—',
      sub: r.window_start ? `over ${dayStr(r.window_start)} → ${dayStr(r.window_end)}` : 'current state' },
    r.impact_aed
      ? { label: 'Sized at', value: money(r.impact_aed),
          sub: actionModelled(r)
            ? modelledWhy(r)
            : 'as measured',
          tone: actionModelled(r) ? 'warn' : null }
      : null,
    r.metric != null ? { label: 'Measured at', value: fmt(r.metric, 2),
      sub: 'the figure the rule fired on' } : null,
    r.fleet_id ? { label: 'Fleet', value: sourceLabel(r.fleet_id) } : null,
  ];
}
/* The people the finding is about, immediately under the instruction that
   asks somebody to contact them. Above the sibling table deliberately: "who
   do I ring" is the question this page is opened with, and it was answering
   it with a number. */
function actionPeople(r, key = null) {
  const refs = Array.isArray(r.refs) ? r.refs.filter((x) => x && x.driver_ext_id) : [];
  if (!refs.length) return null;
  const resolved = peopleResolved(refs);
  const who = panel(countOf(refs.length, 'driver') + ' named by this finding',
    resolved === refs.length
      ? 'Everything needed to make the call, from the record we already hold.'
      : resolved
        ? `${fmt(resolved)} of ${fmt(refs.length)} could be resolved to a person — the rest are `
          + 'accounts the rule saw that no channel has filed a name or a contact for.'
        : 'The rule named these accounts; no channel has filed a name or a contact for any of '
          + 'them, so what follows is what we hold and no more.', key);
  who.body.append(peopleCards(refs));
  return who;
}
function siblingCols() {
  return [
    { label: 'About', key: 'entity_id',
      render: (x) => (ACTION_ENTITY_VIEW[x.entity_type]
        ? entity(ACTION_ENTITY_VIEW[x.entity_type], x.entity_id, x.entity_id)
        : x.entity_type === 'platform' ? esc(sourceLabel(String(x.entity_id || '').split(':')[0])) : esc(x.entity_id || '—')) },
    { label: 'Finding', key: 'title',
      render: (x) => `<a class="ent" href="${href('action', x.code, x.entity_id || '-')}">${esc(x.title)}</a>` },
    { label: 'Severity', key: 'severity', render: (x) => pill(x.severity, { critical: 'bad', warning: 'warn' }[x.severity]) },
    { label: 'Sized at', key: 'impact_aed', num: true,
      render: (x) => (x.impact_aed
        ? `${money(x.impact_aed)}${actionModelled(x)
          ? '<span class="dim" title="a modelled figure, not a measurement"> modelled</span>' : ''}`
        : '<span class="ent-off" title="this rule does not size its findings in money">—</span>') },
    { label: 'Computed', key: 'computed_at', render: (x) => dtStr(x.computed_at) },
  ];
}

/* ── #action under the page contract (plan §4 #action) ─────────────────────
     00  AT A GLANCE — the size as the hero where the rule sizes one (a
         modelled size carries the hatch swatch and says it is modelled),
         otherwise the figure the rule fired on — now saying WHAT it is,
         per rule, from the metric each rule writes (src/insights.js); a
         tile for the same rule elsewhere (count, money, fleets).
     01  What we found / What to do — verbatim, side by side.
     —   the people it names, directly under "what to do" (who to ring).
     02  The same rule on every entity — the rule's figure per entity, this
         one marked, where the figure varies between them.
     03  The same rule elsewhere — the table, every sibling, sortable.
     †   four cells.
   The severity tile keeps its tone: under the skin that is ruling 1's dot
   (critical solid, warning hollow) beside ink digits — the plan's "becomes
   ink". NOT ADOPTED: the fleet-wide rule and cost charts (#insights owns
   them); the idle car's days-since-trip, lifetime trips and tracker hours
   (the rule writes them only into its sentence, and parsing prose was
   rejected — src/insights.js would have to write them into refs); "Who it
   is written for"; "more than 200 open" (false: ?code= is the complete set). */
const ACTION_METRIC = {
  idle_vehicle: ['bookings in the last 14 days', (v) => fmt(v)],
  vehicle_dormant: ['days since the car last sent a signal', (v) => fmt(v)],
  stale_tracker: ['hours since the tracker last filed a position', (v) => `${fmt(v)} h`],
  licence_expired: ['days to the licence date — negative is past', (v) => fmt(v)],
  licence_expiring: ['days to the licence date', (v) => fmt(v)],
  vehicle_doc_expired: ['days to the document\'s date — negative is past', (v) => fmt(v)],
  vehicle_doc_expiring: ['days to the document\'s date', (v) => fmt(v)],
  cancellation_rate: ['share of jobs cancelled', (v) => `${fmt(v * 100, 1)}%`],
  tracker_feed_dark: ['trackers on the feed that stopped together', (v) => fmt(v)],
  volume_trend: ['change on the base month', (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v) * 100, 1)}%`],
  unsafe_driving: ['harsh events per 100 km', (v) => fmt(v, 1)],
  low_utilisation: ['share of online hours spent on a trip', (v) => `${fmt(v * 100, 1)}%`],
  drivers_online_no_trips: ['drivers online who completed nothing', (v) => fmt(v)],
  below_target_acceptance: ['drivers Uber named', (v) => fmt(v)],
  above_target_cancellation: ['drivers Uber named', (v) => fmt(v)],
  low_tip_rate: ['tips as a share of fares', (v) => `${fmt(v * 100, 1)}%`],
  partner_concentration: ['the leading partner\'s share of partner trips', (v) => `${fmt(v * 100, 1)}%`],
};
const ACTION_NOT = {
  idle_vehicle: 'The rule writes 0 for every car it flags: it is the booking count that fired it, not a measurement '
    + 'of how long the car has stood. Days since its last trip and its tracker\'s last report are in the sentence '
    + 'above, not in a field.',
  stale_tracker: 'Hours since the TRACKER filed — not hours the car was off the road. A car can be working with a dead tracker.',
  vehicle_dormant: 'Days since any signal — not proof the car left the fleet; a repair or a lay-up looks the same.',
  licence_expired: 'Days to the date on the record — not proof the driver drove on it after it passed.',
  vehicle_doc_expired: 'Days to the date on the record — not proof the car worked after it passed.',
  cancellation_rate: 'A share of jobs — not who ended them. Rider and driver cancellations are counted together here.',
};
const hasFig = (v) => v != null && v !== '' && Number.isFinite(Number(v));
/* How each rule that sets impact_aed sizes it (src/insights.js). A "measured"
   figure that does not say this is claiming three different things are one. */
const INSIGHT_COST_BASIS = {
  cancellation_rate: 'cancellations × the average fare × an assumed 30%',
  low_utilisation: 'hours online without a fare × the car\'s own earnings per hour',
  partner_concentration: 'the leading partner\'s fares — revenue at risk, not a loss',
};
async function actionContract(root) {
  const gen = currentGen();
  const code = state.param, entityId = state.sub === '-' ? null : state.sub;
  root.innerHTML = '';
  loading(root);
  const { page, narrowed, ofCode, rows } = await actionRows(code, entityId);
  if (!alive(gen)) return { title: 'Finding' };
  root.innerHTML = '';
  if (!rows.length) return actionNotOpen(root, page, narrowed, code, entityId);
  const r = rows[0];
  const view = ACTION_ENTITY_VIEW[r.entity_type];
  const siblings = ofCode.filter((x) => x !== r
    && !(entityId != null && String(x.entity_id) === String(entityId)));
  const metric = ACTION_METRIC[r.code];

  /* ── 00 ──────────────────────────────────────────────────────────────── */
  const band = el('section', 'cband');
  const tiles = el('div');
  band.append(secHead('00', 'At a glance', r.window_start
    ? `over ${dayStr(r.window_start)} → ${dayStr(r.window_end)}` : 'the current state — not windowed'), tiles);
  root.append(band);
  const base = Object.fromEntries(actionTiles(r, view).filter(Boolean).map((t) => [t.label, t]));
  const sized = base['Sized at'] && { ...base['Sized at'], tone: null, hero: true,
    html: `${actionModelled(r) ? '<i class="sw sw-proj" style="background:var(--ink)" aria-hidden="true"></i>' : ''}${esc(money(r.impact_aed))}` };
  const measured = base['Measured at'] && { ...base['Measured at'], hero: !sized,
    value: metric ? metric[1](Number(r.metric)) : fmt(r.metric, 2),
    sub: metric ? metric[0] : 'the figure the rule fired on' };
  const sibAed = siblings.reduce((a, x) => a + (Number(x.impact_aed) || 0), 0);
  const sibModelled = siblings.some((x) => actionModelled(x));
  const fleets = [...siblings.reduce((m, x) => m.set(x.fleet_id || '—', (m.get(x.fleet_id || '—') || 0) + 1), new Map())];
  glance(tiles, [
    sized, measured,
    base.Severity, base.Category, base.About, base.Computed, base.Fleet,
    { label: 'The same rule elsewhere', value: fmt(siblings.length),
      sub: siblings.length ? [sibAed ? `${money(sibAed)} ${sibModelled ? 'modelled' : 'as measured'}` : 'none sized in money',
        fleets.map(([f, n]) => `${f === '—' ? 'no fleet' : sourceLabel(f)} ${fmt(n)}`).join(' · ')].join(' · ')
        : 'no other open finding from this rule' },
  ]);

  /* ── 01 · what we found, what to do — verbatim ───────────────────────── */
  const g = el('div', 'grid g2'); root.append(g);
  const why = panel('What we found', 'The evidence behind this flag.', 'act-found');
  why.body.innerHTML = `<p style="margin:0">${esc(r.detail || '')}</p>`;
  const act = panel('What to do', 'The smallest useful next step.', 'act-do');
  act.body.innerHTML = `<p style="margin:0">${esc(r.action || '')}</p>`;
  g.append(why.panel, act.panel);
  /* Who is on it — take, give, close, reopen (ULM §8 finding.own;
     api/public/findingowner.js). Its own module, loaded beside the page:
     a failed load leaves the page as it was rather than breaking it. */
  const ownerSlot = el('div');
  root.append(ownerSlot);
  import('/findingowner.js').then((m) => ownerSlot.replaceWith(m.ownerPanel(r))).catch(() => {});
  const who = actionPeople(r, 'act-people');
  if (who) root.append(who.panel);
  if (view && r.entity_id) {
    root.append(note(`Open the ${r.entity_type} to see everything else known about it — this finding `
      + 'is one reading, and the page beside it is the rest of them.'));
  }

  /* ── 02 · the same rule on every entity ──────────────────────────────── */
  const figs = ofCode.filter((x) => hasFig(x.metric));
  if (new Set(figs.map((x) => Number(x.metric))).size > 1) {
    const every = panel('The same rule on every entity', null, 'act-every');
    root.append(every.panel);
    const sorted = [...figs].sort((a, b) => Math.abs(Number(b.metric)) - Math.abs(Number(a.metric)));
    const SHOW = 24;
    hbars(every.body, sorted.slice(0, SHOW).map((x) => ({ label: `${x.entity_id || '—'}${x === r ? ' · this finding' : ''}`,
      n: Number(x.metric), x })), { valueFmt: (v) => (metric ? metric[1](v) : fmt(v, 2)),
      legend: sorted.some((x) => Number(x.metric) < 0) ? [['--mk-fill', 'ahead'], ['--mk-neg', 'past']] : null,
      onClick: (d) => { location.hash = href('action', d.x.code, d.x.entity_id || '-'); } });
    every.body.append(el('p', 'cap', esc(`${metric ? sentence(metric[0]) : 'The figure the rule fired on'}, for every open finding `
      + `of this rule — ${countOf(figs.length, 'finding')}${figs.length > SHOW ? `, the ${SHOW} largest drawn` : ''}. Click a bar for its page.`)));
  }

  /* ── 03 · the same rule elsewhere ────────────────────────────────────── */
  if (siblings.length) {
    const more = panel('The same rule elsewhere',
      `${countOf(siblings.length, 'other open finding')} from this rule — one bad asset and a fleet-wide `
      + 'pattern need different responses, and the count is how you tell them apart.', 'act-siblings');
    more.body.append(tableFrom(siblings, siblingCols(), { sortable: true, sortId: 'sibling' }));
    root.append(more.panel);
  }

  /* ── † ───────────────────────────────────────────────────────────────── */
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    r.entity_type === 'vehicle'
      ? { label: 'Whether the car is parked on purpose', fig: null, none: 'Not recorded',
        why: 'A workshop visit or a car held in reserve is recorded nowhere this product reads, so a car standing '
          + 'on purpose cannot be told from one nobody is using.' }
      : null,
    r.impact_aed
      ? { label: 'Where the AED comes from', fig: null, none: actionModelled(r) ? 'An assumption' : 'The rule\'s own arithmetic',
        why: actionModelled(r)
          ? 'A holding cost per day the server is configured with (VEHICLE_DAY_COST_AED), times the 14 days the rule '
            + 'looks back — a constant, not a measurement of what this car costs.'
          : INSIGHT_COST_BASIS[r.code] ? `${sentence(INSIGHT_COST_BASIS[r.code])}.` : 'As the rule computes it; see What we found.' }
      : { label: 'What it would cost', fig: null, none: 'Not priced',
        why: 'This rule does not size its findings in money, and the page never invents a number to rank it by.' },
    /* Who took and closed it is recorded now (Who is on it, above; ULM §8
       finding.own, 2026-11-12) — what still is not, is whether the fact
       itself changed because of it. */
    { label: 'Whether the fix worked', fig: null, none: 'Not recorded',
      why: 'Who took this finding and how they closed it is recorded under Who is on it, for signed-in people. '
        + 'Whether the fact itself changed is read only from the rule: the finding leaves the list when its rule stops finding it.' },
    r.metric != null
      ? { label: 'What the figure is not', fig: null, none: metric ? sentence(metric[0]) : 'The rule\'s figure',
        why: ACTION_NOT[r.code] || 'The figure the rule fired on, as it computed it — not a measure of what the finding costs.' }
      : null,
  ]);
  pageFoot({ colophon: [r.code, r.entity_id ? `${r.entity_type} ${r.entity_id}` : r.entity_type || 'fleet',
    r.computed_at ? `computed ${dtStr(r.computed_at)}` : null] }, root);
  return { title: r.title };
}
/* A day is a page. It was a modal titled "Trips on 14 August" that contained a
   driver leaderboard, and could not be linked to. */
/* Occupancy segments. `#segments/<kind>/<value>` where kind is one of
   verdict|plate|day|driver, and `#segment/<plate>/<started_at>` for one
   interval. These replaced four separate modals that opened the same body. */
V.segments = async (root) => {
  const { renderSegments } = await page('segments');
  const KINDS = ['verdict', 'plate', 'day', 'driver'];
  const kind = KINDS.includes(state.param) ? state.param : null;
  await renderSegments(root, kind, kind ? state.sub : null);
};
V.segment = async (root) => (await page('segment')).renderSegment(root, state.param, state.sub);
/* A booking as an address: #trip/<channel>/<the provider's own id>. Every
   trip table in the product opens into this, and the id is the provider's
   so a link survives a re-collection. */
V.trip = async (root) => (await page('trip')).renderTrip(root, state.param, state.sub);

/* The two pages an operations lead opens on the first of the month: what is
   coming, and what to do about it. */
V.playbook = async (root) => (await page('playbook')).renderPlaybook(root);
V.forecast = async (root) => (await page('forecast')).renderForecast(root);
V.retention = async (root) => (await page('retention')).renderRetention(root);
V.optimise = async (root) => (await page('optimise')).renderOptimise(root);
V.capacity = async (root) => (await page('capacity')).renderCapacity(root);
V.trips = async (root) => (await page('trips')).renderTrips(root);
V.receipts = async (root) => (await page('receipts')).renderReceipts(root);
V.feeds = async (root) => (await page('feeds')).renderFeeds(root);
V['off-road'] = async (root) => (await page('off-road')).renderOffRoad(root);
V.garage = async (root) => (await page('garage')).renderGarage(root, state.param);
/* #garage-visit/<id>, #garage-visit/new and #garage-visit/new/<plate>. */
V['garage-visit'] = async (root) => (await page('garage-visit')).renderGarageVisit(root, state.param, state.sub);
/* #accidents; #accident/<id>, #accident/new and #accident/new/<plate>. */
V.accidents = async (root) => (await page('accidents')).renderAccidents(root);
V.accident = async (root) => (await page('accident')).renderAccident(root, state.param, state.sub);
/* #to-review/<case>, #to-review/<list> and #to-review/setup. */
V['to-review'] = async (root) => (await page('to-review')).renderToReview(root, state.param);
V['money-recovered'] = async (root) => (await page('money-recovered')).renderMoneyRecovered(root, state.param);
V['recovered-trip'] = async (root) => (await page('recovered-trip')).renderRecoveredTrip(root, state.param);
V['car-health'] = async (root) => (await page('car-health')).renderCarHealth(root);
V.messages = async (root) => (await page('messages')).renderMessages(root, state.param, state.sub);
V.payouts = async (root) => (await page('payouts')).renderPayouts(root, state.param);
V.identity = async (root) => (await page('identity')).renderIdentity(root);
V.provenance = async (root) => (await page('provenance')).renderProvenance(root);
/* The first screen: the fleet as a ledger rather than as a trip count. */
V.unit = async (root) => (await page('unit')).renderEconomics(root);
V['top-performers'] = async (root) => (await page('top-performers')).renderTopEarners(root, state.param);
/* The Low performers page (./lowperf.js, 2026-10-19): everyone below their
   target over a period — the Month target page's targets — day by day, and
   whether they are improving; #watchlist/<id> follows a list saved from it. */
V['low-performers'] = async (root) => (await page('low-performers')).lowPerformersPage(root, state.param, state.sub);
V.watchlist = async (root) => (await page('watchlist')).watchListPage(root, state.param, state.sub);
/* `#performance` is the latest complete period; `#performance/<YYYY-MM-DD>` is
   the period starting that day, so a reader can send somebody the exact week
   they are looking at rather than "the one that was showing". */
V.performance = async (root) => (await page('performance')).renderPerformance(root, state.param);
V['same-person'] = async (root) => (await page('same-person')).renderSamePerson(root);
V['hr-roster'] = async (root) => (await page('hr-roster')).renderHrRoster(root, state.param);
V['driver-category'] = async (root) => (await page('driver-category')).renderDriverCategory(root, state.param, state.sub);
V.deposits = async (root) => (await page('deposits')).renderDeposits(root);
V.where = async (root) => (await page('where')).renderWhere(root);
V.income = async (root) => (await page('income')).renderIncome(root);
V.advance = async (root) => (await page('advance')).renderAdvance(root);
V['hotel-payment'] = async (root) => (await page('hotel-payment')).renderHotelPayment(root);
V.advances = async (root) => (await page('advances')).renderAdvances(root);
V.salary = async (root) => (await page('salary')).renderSalary(root);
V['monthly-totals'] = async (root) => (await page('monthly-totals')).renderMonthlyTotals(root);
V['salik-statement'] = async (root) => (await page('salik-statement')).renderSalikStatement(root);
V['record-cost'] = async (root) => (await page('record-cost')).renderRecordCost(root);
V.missing = async (root) => (await page('missing')).renderMissing(root);
V.opening = async (root) => (await page('opening')).renderOpening(root);
V['import-sheet'] = async (root) => (await page('import-sheet')).renderImport(root);
V.policy = async (root) => (await page('policy')).renderPolicy(root);
V.charging = async (root) => (await page('charging')).renderCharging(root);
/* Flights landing at Dubai and the fleet's airport trips (./airport.js):
   the day in the address, the airport after it (#airport/2026-11-15/both). */
V.airport = async (root) => (await page('airport')).renderAirport(root, state.param, state.sub);
/* Sign-in and access (collector/docs/ULM-DESIGN.md): my account, Set up →
   Access, and the fleets as the platforms name them. Loaded on demand — most
   readers never open them, and none of their code belongs on the path to a
   first chart. */
V.account = async (root) => (await import('/account.js')).accountPage(root, state.param, state.sub);
V.access = async (root) => (await import('/accessadmin.js')).accessPage(root, state.param, state.sub);
V['fleet-names'] = async (root) => (await import('/fleetsadmin.js')).fleetsPage(root, state.param, state.sub);
V.approvals = async (root) => (await import('/approvals.js')).approvalsPage(root);
/* `#performer/<id>/<monday>` — the week the reader was ranking when they
   clicked, so the drill-down shows the week they came from. */
V.performer = async (root) => (await page('performer')).renderPerformer(root, state.param, state.sub);
V.revenue = async (root) => (await page('revenue')).renderRevenue(root);
// `#reconcile` is every month; `#reconcile/<YYYY-MM>` is that month's days.
V.reconcile = async (root) => (await page('reconcile')).renderReconcile(root, state.param);

/* One weekday-hour cell of the demand heatmap: `#slot/<dow>/<hour>`. */
V.slot = async (root) => {
  const { renderSlot } = await page('slot');
  const dow = Number(state.param), hour = Number(state.sub);
  if (!Number.isInteger(dow) || dow < 0 || dow > 6 || !Number.isInteger(hour) || hour < 0 || hour > 23) {
    return empty(root, 'A slot address is #slot/<weekday 0-6>/<hour 0-23>.');
  }
  await renderSlot(root, dow, hour);
};

/* Two days beside each other. `#compare/<a>/<b>`, both optional: with neither
   it is today against yesterday, which is the question this page exists for. */
V.compare = async (root) => {
  const { renderCompare } = await page('compare');
  await renderCompare(root, state.param, state.sub);
};

V.day = async (root) => {
  const { renderDay } = await page('day');
  let detail = null;
  await renderDay(root, state.param, (d) => { detail = d; });
  return detail;
};
/* `#providers` is the inventory; `#providers/<provider>/<surface>/<key>` is one
   raw field's actual values. The router carries three segments, so the field
   name — which can contain a slash in "Trip distance (miles)" style keys — is
   taken from the tail of the address rather than from `state.sub`. */
V.providers = async (root) => {
  const { renderProviderField, renderProviders } = await page('providers');
  const provider = state.param;
  const rest = state.sub;
  if (provider && rest) {
    const path = location.hash.slice(1).split('?')[0].split('/').slice(1).map(decodeURIComponent);
    const [, surface, ...keyParts] = path;
    const key = keyParts.join('/');
    if (surface && key) return renderProviderField(root, provider, surface, key);
  }
  return renderProviders(root);
};
V.roster = async (root) => (await page('roster')).renderRoster(root);
V.analyst = async (root) => (await page('analyst')).renderAnalyst(root);

V.vehicles = async (root) => (await page('vehicles')).renderVehicles(root);

// The per-vehicle pages. `state.param` is the plate, `state.sub` is the tab.
V.vehicle = async (root) => (await page('vehicle')).renderVehicle(root, state.param, state.sub || 'overview');

// Platforms: the booking channels compared, their car types, the offers accepted (platforms.js).
V.platforms = async (root) => (await page('platforms')).renderPlatforms(root);

/* #finance is its own page (finance.js): the Income Statement, the cash
   position and what the platforms' own statements say (Stage 3, 2026-12-25). */
V.finance = async (root) => (await page('finance')).renderFinance(root);

/* Safety — three pages, because "which car" and "which person" and "what kind
   of event" are three different questions and the page answered only the first.

   Four things were wrong here and they compounded: the endpoint fetched a
   driver and the view rendered only the plate, so the safety page named nobody;
   the driver it fetched was whoever holds the car TODAY, so a year-old event
   was attributed to the current holder; the four category columns did not add
   up to the Total beside them, with no residual column to explain the gap; and
   a device power fault was charted as harsh driving. */
V.safety = async (root) => (await page('safety')).renderSafety(root);
V.unauthorized = async (root) => (await page('unauthorized')).renderUnauthorized(root);

/* #live, #live/map and #live/day/<plate>; #map is an old address for the last
   two (data.js parseHash). */
V.live = async (root) => (await page('live')).renderRightNow(root);

V.insights = async (root) => (await page('insights')).renderInsights(root);

/* Compliance is the one place where the data is unambiguous: a date, and a vehicle
   that is either legal or not. Sorted by urgency, not by plate. */
V.compliance = async (root) => {
  /* Under the page contract (plan §4 compliance): the verdict as the 00
     statement with the PEOPLE tiles, "Drivers who cannot legally work" the
     hero (unless it IS the verdict's figure, which then folds into it — ruling
     7); the record-level tiles (a default date, no date at all) move to the †
     band as the size of what is missing, with the person-basis, caveat and
     withheld-number notes. New: the expired people by when each last drove,
     the licence records by channel and what each channel files, the
     checkable dates past and future, and the vehicle papers by the month
     they run out. Both tables unchanged in their columns, sorts and folds —
     drivers first, the order of the question — their Due tags words
     ("expired · −12 d" in the negative colour, due within 45 days in ink at
     weight, in date grey) and their State tags ink. */
  const AKB = glanceBand(root, null);
  const vHost = AKB.vHost;
  const kh = el('div', 'kpis'); (AKB.tilesHost).append(kh); loading(kh);
  const dueAk = (n) => (n < 0
    ? `<span style="color:var(--sem-neg);white-space:nowrap" title="expired ${fmt(Math.abs(n))} days ago">expired · −${fmt(Math.abs(n))} d</span>`
    : n <= 45 ? `<b style="white-space:nowrap">${fmt(n)} d</b>` : `<span class="dim">${fmt(n)} d</span>`);
  /* Each failure is kept (`_err`) beside the empty answer the page draws
     from: the answer line must not read a call that never answered as a
     record with nothing in it (answers.js compliance; review, 2026-11-12). */
  const [vehPage, drvPage] = await Promise.all([
    api('/api/compliance/vehicles').catch((e) => ({ rows: [], totals: {}, _err: e })),
    api('/api/compliance/drivers').catch((e) => ({ drivers: [], totals: {}, _err: e })),
  ]);
  const veh = vehPage.rows || [];
  const drv = drvPage.drivers || [];
  /* null stays null: Number(null) is 0, and a registration Uber calls EXPIRED
     with no date would read "0 d" — due today rather than already expired. */
  const dl = (r) => (r.days_left == null ? null : Number(r.days_left));
  /* Counted in the database, not by filtering the list on screen. Both lists
     are capped — 300 documents, 300 licences — and every tile on this page was
     a .filter().length over whichever rows arrived, under captions like
     "cannot legally work" and "stand down until renewed". They agree today
     because expired rows sort first; they stop agreeing the day the fleet
     crosses the cap, silently. */
  const vt = vehPage.totals || {};
  const vExpired = vt.expired ?? veh.filter((r) => r.expired_undated || (dl(r) != null && dl(r) < 0)).length;
  const vWeek = vt.within_7 ?? veh.filter((r) => dl(r) != null && dl(r) >= 0 && dl(r) <= 7).length;
  const vMonth = vt.within_45 ?? veh.filter((r) => dl(r) != null && dl(r) > 7 && dl(r) <= 45).length;
  /* A licence date shared by most of the roster is what this source writes when
     the field was never filled in. Counted as expiries it read "77 drivers must
     stand down" — while the insight engine, which runs the same check, was
     already refusing to accuse any of them. The two halves of the product
     disagreed about whether 77 people could legally drive. */
  const placeholder = drvPage.placeholder_date;
  /* Which identity columns the API refused to send, and the sentence it gave
     for refusing. An anonymous caller — which every browser is, this product
     having no sign-in — gets ['licence_no','emirates_id'] here and an empty
     cell where the number was. Without this the two renderers below caption
     that cell "this channel publishes no licence number", which is a false
     statement about the provider and precisely the confusion between "never
     sent" and "not shown" the rest of the page exists to prevent. */
  const withheld = new Set(drvPage.identity_withheld || []);
  const withheldWhy = drvPage.identity_withheld_reason
    || 'withheld from an unauthenticated response';
  const dt = drvPage.totals || {};
  /* ── PEOPLE, NOT RECORDS ────────────────────────────────────────────────
     ═════════════════════════════════════════════════════════════════════
     THE DEFECT. Every driver figure on this page was a count of
     driver_compliance ROWS. Measured on production 2026-09-21,
     /api/compliance/drivers returned 437 of them over 810 platform accounts
     belonging to ~349 people, and this page put "140 drivers cannot legally
     work — the licence has expired" above them. A man with a hotel record and
     an Uber record was two of that 140; every other surface in this product
     had by then moved onto the person spine, so this page — the one printing
     the most consequential sentence the product has — was the last one
     disagreeing with all of them.

     `people` is one row per human, carrying each of their accounts' documents
     within it, and `people_totals` counts humans. The account-level `totals`
     are still read, but only where the subject really is a RECORD: how many
     records carry a date at all, how many carry the source's default. The two
     are never mixed in one sentence, and every tile built from `people_totals`
     says "people" in as many words. */
  const ppl = drvPage.people || [];
  const pt = drvPage.people_totals || {};
  /* WHAT THE COUNT IS A COUNT OF. The API answers this in four states and the
     page must not paper over three of them — an empty spine would otherwise
     put one row per ACCOUNT under a heading saying "people", which is the
     exact defect being fixed, wearing the new label. */
  const basis = drvPage.person_basis || null;
  const byPerson = basis === 'spine' || basis === 'spine-partial';
  const dExpired = pt.expired ?? 0;
  /* Records, not people: these two describe the state of the PAPERWORK, and
     the roster has more records than it has drivers. */
  const dPlaceholder = drvPage.placeholder_rows || 0;
  const dNoDate = dt.no_date_at_all || 0;
  /* The people the paperwork cannot answer for, as against the records. */
  const pUnknown = pt.unknown ?? 0;
  const pConflict = pt.with_conflicts ?? 0;
  /* Ruling 7, by NAME: the tile the verdict's figure is, and only when its
     value agrees — a value match alone folds the first equal tile, which is
     not always the right one (COVERAGE, notRepeated). */
  let complFig = null, complFigLabel = null;

  /* Compliance is the one page where the data is unambiguous — a date, and a
     vehicle either legal or not — and it opened on eight tiles with no ranking
     between them, above 235 rows. Expired outranks expiring outranks unknown:
     the first stops a car today, the second stops it this week, the third
     means nobody can say. */
  {
    const soon = vWeek + (dt.within_7 || 0);
    let claim, figure, unit, tone = null, recommend = null;
    if (vExpired || dExpired) {
      tone = 'bad';
      /* "N driver licences have expired" counted RECORDS and read as people.
         It is a count of human beings now, and the noun says so — a driver
         holding a hotel record and an Uber record is one person to stand
         down, not two. */
      const bits = [vExpired ? `${countOf(vExpired, 'vehicle document')}` : '',
        dExpired ? `${countOf(dExpired, 'driver')} ${dExpired === 1 ? 'has' : 'have'} `
          + 'a licence that' : ''].filter(Boolean).join(' and ');
      claim = `${bits} ${vExpired + dExpired === 1 ? 'has' : 'have'} already expired`;
      figure = fmt(vExpired + dExpired); unit = 'expired';
      recommend = 'Those cars and those people cannot legally work today. Both tables below are '
        + 'sorted soonest-first, so they are the rows at the top.'
        /* The distinction the whole change is about, stated where the reader
           already is: the driver figure is people and the licence figures
           below it are records, and the two are different numbers. */
        + (byPerson ? ` The driver figure counts ${countOf(pt.total || 0, 'person')}, not `
          + `${fmt(drvPage.counts?.accounts_on_this_roster ?? drv.length)} platform records — `
          + 'one person can hold several.' : '');
    } else if (soon) {
      tone = 'warn';
      claim = `${fmt(soon)} ${plural(soon, 'document')} ${soon === 1 ? 'expires' : 'expire'} within a week`;
      figure = fmt(soon); unit = 'due this week';
      recommend = 'Nothing has lapsed yet — this is the week to renew rather than the week after.';
    } else {
      claim = 'Nothing has expired and nothing expires this week';
      figure = fmt(vMonth + (dt.within_45 || 0)); unit = 'due in 45 days';
    }
    complFig = figure;
    complFigLabel = (vExpired || dExpired)
      ? (!vExpired ? (byPerson ? 'Drivers who cannot legally work' : 'Expired licence records') : !dExpired ? 'Vehicle docs expired' : null)
      : soon ? (!(dt.within_7 || 0) ? 'Expiring in 7 days' : null)
        : (!(dt.within_45 || 0) ? 'Expiring in 45 days' : null);
    const blind = dPlaceholder + dNoDate;
    const numBlind = drvPage.placeholder_number_rows || 0;
    verdict(vHost, {
      claim, figure, unit, tone, recommend,
      sub: blind
        ? `${fmt(blind)} ${plural(blind, 'licence record')} cannot be checked at all — `
          + `${fmt(dPlaceholder)} carry the source's default date and ${fmt(dNoDate)} carry no date. `
          + 'They are not counted as expired, because an absent date is not an expiry.'
          /* And what that is in PEOPLE, which is the unit the claim above is
             in. A person is only unanswerable when EVERY record they hold is,
             so the two numbers differ and a reader comparing them needs both. */
          + (byPerson && pUnknown ? ` ${countOf(pUnknown, 'person')} `
            + `${pUnknown === 1 ? 'has' : 'have'} no checkable licence date on any record they `
            + 'hold, so whether they can legally drive cannot be answered from what we have.' : '')
          /* The number, not only the date. A roster where every licence number
             is the same string cannot be checked against anything, and the
             verdict is where a reader looks before the table. */
          + (numBlind ? ` The same ${fmt(numBlind)} carry the source's default licence NUMBER `
            + 'as well, so there is nothing on those rows to verify against.' : '')
        : 'Every licence and document on the books carries a real date.',
    });
  }

  answer(root, 'compliance', { vExpired, vWeek, dExpired, dWeek: dt.within_7 || 0, byPerson, dNoDate, pConflict,
    vErr: vehPage._err || null, dErr: drvPage._err || null });
  const COMP_TILES = [
    ['Vehicle docs expired', fmt(vExpired), 'cannot legally work', vExpired ? 'err' : 'ok'],
    ['Expiring in 7 days', fmt(vWeek), 'renew now', vWeek ? 'err' : 'ok'],
    ['Expiring in 45 days', fmt(vMonth), 'start the paperwork', vMonth ? 'warn' : 'ok'],
    /* PEOPLE, AND THE LABEL SAYS SO. This tile read "Driver licences expired /
       stand down until renewed" over a count of driver_compliance rows — 140
       of them on production 2026-09-21, over ~349 people. A reader took it for
       a headcount because every word on it invited them to. Both the label and
       the sub-line now name the unit, and the sub-line carries the record
       count beside it so the two can never again be read as the same number.

       When the spine could not be read, or has not placed these accounts yet,
       the figure is NOT a headcount and the tile must not claim to be one —
       it renders the true unit instead of a number under a false noun. */
    byPerson
      ? ['Drivers who cannot legally work', fmt(dExpired),
        `people — ${countOf(dt.expired ?? 0, 'expired licence record')}`
          + `${placeholder ? ', excluding the default date' : ''}`,
        dExpired ? 'err' : 'ok', 'compliance-expired-people']
      : ['Expired licence records', fmt(dt.expired ?? 0),
        'records, not people — see the note below', (dt.expired ?? 0) ? 'err' : 'ok',
        'compliance-expired-records'],
    /* Vehicles get three horizon tiles and drivers got one. A licence expiring
       in six weeks is a car that stops earning in six weeks, and the number
       was in `totals` and shown nowhere. */
    ...(byPerson && pt.expiring_45 != null
      ? [['Drivers expiring in 45 days', fmt(pt.expiring_45),
        `people — ${countOf(dt.within_45 ?? 0, 'record')}`, pt.expiring_45 ? 'warn' : 'ok']]
      : dt.within_45 != null ? [['Licences expiring in 45 days', fmt(dt.within_45),
        'records, not people', dt.within_45 ? 'warn' : 'ok']] : []),
    /* TWO ACCOUNTS OF ONE PERSON THAT DISAGREE ABOUT A DOCUMENT. Either the
       filing is wrong or the merge is, and both are things this page should
       raise rather than resolve by taking whichever record sorted first. */
    ...(byPerson && pConflict ? [['Drivers whose records disagree', fmt(pConflict),
      'a filing error, or a wrong merge', 'warn']] : []),
    ...(dPlaceholder ? [['Licence dates that are a default', fmt(dPlaceholder),
      'records — a data problem, not an expiry', 'warn']] : []),
    /* The people we hold no expiry date for at all. They were invisible: not
       expired, not expiring, not a placeholder — simply absent from every tile
       on a page whose subject is whether the roster can legally drive. */
    ...(dNoDate ? [['No licence date on file', fmt(dNoDate),
      'records we cannot say are valid', 'warn']] : []),
    /* The fifth element is a handle a test can read the figure off without
       matching the label, which is prose and has to stay improvable. */
  ];
  {
    kh.remove();
    const REC = ['Licence dates that are a default', 'No licence date on file'];
    const list = COMP_TILES.filter(([l, n]) => !REC.includes(l) && !(l === complFigLabel && n === complFig))
      .map(([l, n, d, , k]) => ({ label: l, value: n, sub: d, key: k || null,
        hero: l === 'Drivers who cannot legally work' || l === 'Expired licence records' }));
    /* When the people tile IS the verdict and folds into it, the next most
       urgent figure that is not a nought leads — never a "0" at display size. */
    if (!list.some((x) => x.hero)) {
      const next = ['Vehicle docs expired', 'Expiring in 7 days', 'Drivers expiring in 45 days', 'Licences expiring in 45 days', 'Expiring in 45 days']
        .map((l) => list.find((x) => x.label === l)).find((x) => x && x.value !== '0');
      if (next) next.hero = true;
    }
    glance(AKB.tilesHost, bandTiles(list).tiles);
    /* A TILE THAT FOLDS INTO THE VERDICT KEEPS WHAT IT SAID (as revenue.js
       does, ruling 7). The people tile's sub-line is the only place the
       EXPIRED RECORD count is printed — "people — 3 expired licence records"
       — and the verdict carries the people figure alone. While Classic
       existed its row of tiles still printed it; with Classic removed
       (2026-12-25) a folded tile left the record count nowhere on the page. */
    const folded = COMP_TILES.find(([l, n]) => l === complFigLabel && n === complFig);
    if (folded?.[2]) {
      const c = el('p', 'cap rev-dropped');
      c.innerHTML = `<b>${esc(folded[0])}</b> — ${esc(folded[2])}`;
      AKB.band.append(c);
    }
    complianceExpired(root, ppl, byPerson);
    complianceChannels(root, ppl, placeholder, drvPage);
    complianceDates(root, ppl);
  }

  /* WHAT THE HEADCOUNT IS A COUNT OF — printed, always, not only when it is
     bad news. `person_basis_note` is the API's own sentence and it has four
     states: a clean spine, a spine that has placed only some of these
     accounts, a spine holding none of them, and a spine that could not be
     read at all. The last two mean the figures above are records rather than
     people, and a page that renders them silently under the new label would
     ship the same defect wearing a better noun. */

  /* Said once, above the table, so the Emirates ID column's dashes read as a
     statement about the channels rather than as missing paperwork. */
  /* The licence NUMBER's default, said beside the date's rather than left for a
     reader to notice that every row shows the same digits. */
  /* HR'S ROSTER, AND THAT ITS LICENCE DATE LEADS. Said above the table, with
     how many people it reaches and how many disagree with a platform, so a
     reader comparing this page with yesterday's knows why "cannot legally
     work" moved. Absent with its reason when nothing has been uploaded. */
  if (drvPage.hr_roster) {
    const hrR = drvPage.hr_roster;
    root.append(note(`HR’s roster (the export of ${dateStr(hrR.export_date)}) is attached to `
      + `${countOf(hrR.attached, 'person', 'people')} here`
      + `${hrR.hr_only ? `, ${fmt(hrR.hr_only)} of them on HR’s list with no platform account matched` : ''}. `
      + `${drvPage.licence_precedence || ''}`
      + `${pt.licence_disagreements ? ` ${countOf(pt.licence_disagreements, 'person', 'people')} `
        + `${pt.licence_disagreements === 1 ? 'has' : 'have'} a platform licence date that differs from HR’s.` : ''}`));
  } else if (drvPage.hr_absent_reason) {
    root.append(el('p', 'cap', `HR documents: ${drvPage.hr_absent_reason}`));
  }

  // The data holds registration only; naming three document types implied a
  // completeness this page does not have.
  // From the whole table, not from the rows on screen — the same reason the
  // tiles above stopped counting the array they had just been handed.
  const docTypes = (vehPage.doc_types || []).map((d) => d.doc_type).filter(Boolean);
  const vp = panel('Vehicle documents', docTypes.length
    ? `${docTypes.join(', ')} — the document types this source actually publishes`
    : 'documents with an expiry date');
  root.append(vp.panel);
  if (!veh.length) empty(vp.body, 'No vehicle documents collected yet');
  else foldRows(vp.body, tableFrom(veh.slice(0, 120), [
    { label: 'Due', key: 'days_left', num: true, render: (r) => {
      const d = dl(r);
      if (r.expired_undated) {
        return '<span style="color:var(--sem-neg);white-space:nowrap" title="the source marks it EXPIRED and publishes no date">expired · no date</span>';
      }
      if (d == null) return '—';
      return dueAk(d); } },
    { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    // A description, not an identity — the plate beside it is the link.
    { label: 'Make & model', key: 'make', render: (r) => esc([r.make, r.model, r.year].filter(Boolean).join(' ') || '—') },
    { label: 'Document', key: 'doc_type' },
    { label: 'Status', key: 'status',
      render: (r) => (r.status
        ? pill(r.status, null)
        : '<span class="ent-off" title="this source publishes no status for the document">—</span>') },
    { label: 'Expires', key: 'expires_at', render: (r) => dateStr(r.expires_at) },
    { label: 'VIN', key: 'vin',
      render: (r) => (r.vin ? `<span class="plate">${esc(r.vin)}</span>`
        : '<span class="ent-off" title="no VIN on this vehicle’s record">—</span>') },
    /* "Held by", in the present tense, over a custody record that can be nine
       months old — 33 of 97 rows named somebody who last held the car before
       June. `custodyAsOf` was written for exactly this, with a comment saying
       that hiding the date invites somebody to ring the wrong person. */
    { label: 'Last held by', key: 'driver_name', render: (r) => {
      const html = custodyAsOf({ name: r.driver_name, id: r.driver_ext_id, day: r.driver_as_of });
      const ageD = r.driver_as_of ? Math.floor((Date.now() - Date.parse(r.driver_as_of)) / 864e5) : null;
      return html + (ageD != null && ageD > 14
        ? (` <span class="pill" title="the custody record is ${fmt(ageD)} days old — confirm before ringing">stale</span>`)
        : '');
    } },
  ], { sortable: true, sortId: 'vdocs', defaultSort: { key: 'days_left', dir: 'asc' } }),
    { shown: 12, total: Math.min(120, veh.length), noun: 'document', key: 'compl-veh' });
  if (veh.length) vp.body.append(el('p', 'cap',
    `Showing ${fmt(Math.min(120, veh.length))} of ${fmt(vt.total ?? veh.length)} documents with an expiry date`
    + `${vt.vehicles ? ` across ${fmt(vt.vehicles)} vehicles` : ''}, soonest first. `
    + 'The counts above are over all of them, not over this list. "Last held by" is the most recent '
    + 'custody record we hold, which is not necessarily today — the date beside the name says which.'));

  /* ── ONE ROW PER PERSON, THEIR RECORDS' DOCUMENTS WITHIN IT ─────────────
     ═════════════════════════════════════════════════════════════════════
     This table was one row per driver_compliance RECORD, and a person holding
     a hotel record and an Uber record was two rows of it — under tiles that
     called the row count a count of drivers. It is now one row per human,
     headed by the SOONEST expiry across everything they hold, because one
     lapsed licence stands a person down whichever of their records carries
     it; the records themselves are listed inside the row, each with its own
     documents, so a reader can still see which record carries which paper.

     The per-record document cells below are the SAME renderers the old
     per-record table used, moved rather than rewritten: each of them carries
     a finding about telling "never sent" from "not shown" apart, and a
     re-implementation would have been a second place for that to go wrong. */

  /* Two absences, and the second one used to print as a licence.
     ─────────────────────────────────────────────────────────────────────
     An em-dash with nothing behind it read as a licence nobody had filed; the
     number comes from the same record as the expiry, so a blank is the fact
     the Expires cell is already stating. And on production every one of the 94
     numbers on this roster is the identical string "123456" — one distinct
     value across all of them, the same 94 records whose expiry is this
     source's 2026-01-01 default. The date was marked and the number was
     printed as though somebody could check it.

     Withheld before absent, because a withheld column is empty for EVERYBODY
     and would otherwise read as a roster with no licences filed — the
     strongest possible version of the wrong story. BUT ONLY FOR A RECORD THAT
     HAS ONE: identity_withheld names the COLUMN and the column is removed for
     every row, so this branch once printed "withheld" in all 289 cells,
     telling a reader that this product is holding back a licence number for
     the 195 people no channel has ever filed one for. identity_held is
     counted per record on the server before the values are dropped, so it says
     what the record holds and never what it is. */
  const licenceCell = (a) => {
    const held = new Set(a.identity_held || []);
    const notFilled = '<span class="tag dim" title="every licence number on this roster is this '
      + 'same string — the source’s own default, written when the field was never filled '
      + 'in">not filled in</span>';
    if (withheld.has('licence_no') && held.has('licence_no')) {
      return a.licence_no_placeholder ? notFilled
        : `<span class="tag dim" title="${esc(withheldWhy)}">withheld</span>`;
    }
    if (!a.licence_no) {
      return '<span class="ent-off" title="this channel publishes no licence number">—</span>';
    }
    return a.licence_no_placeholder ? notFilled : `<span class="plate">${esc(a.licence_no)}</span>`;
  };
  /* The one government identity number this fleet holds. A blank is a fact
     about the CHANNEL, not the person: the hotel channel is the only one that
     reports an identity number at all. Uber names emiratesId, nationalId,
     passportNumber and licenseNumber absent on every type it exposes — probed
     2026-09-04 — and Bolt files no compliance record. Withheld only for a
     record that HAS one, for the same reason as the licence cell above. */
  const emiratesCell = (a) => {
    if (withheld.has('emirates_id') && new Set(a.identity_held || []).has('emirates_id')) {
      return `<span class="tag dim" title="${esc(withheldWhy)}">withheld</span>`;
    }
    return (a.emirates_id
      ? `<span class="plate">${esc(a.emirates_id)}</span>`
      : `<span class="ent-off" title="${esc(sourceLabel(a.platform))} reports no identity number `
        + '— only the hotel channel does, so this is about which channel onboarded this person '
        + 'and not about their documents">—</span>');
  };
  /* One record's expiry, as it renders INSIDE a person's row. The person's own
     Due cell carries the soonest of these; this is the per-record detail that
     says which one it came from. */
  const acctExpiry = (a) => {
    const d = String(a.licence_expires || '').slice(0, 10);
    if (!d) return '<span class="ent-off" title="this platform publishes no expiry date for the licence">—</span>';
    if (placeholder && d === placeholder) {
      return `<span class="tag dim" title="the source’s own default date, written when the `
        + 'field was never filled in — not an expiry">not filled in</span>';
    }
    const n = dl(a);
    return `${esc(dateStr(a.licence_expires))} ${dueAk(n)}`;
  };

  const dp = panel(byPerson ? 'Driver licences, by person' : 'Driver licences, by record',
    (byPerson
      ? 'One row per person, with every platform record they hold listed inside it. The Due '
        + 'column is the soonest expiry across all of their records. '
      : 'One row per platform record — the person spine could not group these. ')
    + (placeholder
      ? `From the platforms that publish an expiry date. Records carrying ${placeholder} are the `
        + 'source’s default and are marked as such rather than counted as expired.'
      : 'From the platforms that publish an expiry date.'),
  /* A handle a test can find that is not the heading. Four browser tests once
     located their panel by matching prose against the <h3>, and a pass over
     the copy broke all four at once — see panel() in api/public/ui.js. */
  'compliance-people');
  root.append(dp.panel);
  if (!ppl.length) empty(dp.body, 'No driver licence dates collected yet — Hotel publishes these, Uber does not expose them to this role');
  else foldRows(dp.body, tableFrom(ppl.slice(0, 120), [
    { label: 'Due', key: 'days_left', num: true,
      /* A person with no checkable date sorts to the BOTTOM whichever way you
         order, exactly as a placeholder record did before: they are not an
         expiry, and ranking them among real ones puts rows that mean "this
         field was never filled in" above the person who genuinely stops
         working next week. */
      sortValue: (p) => (p.licence_status === 'unknown' ? null : p.days_left),
      render: (p) => {
        if (p.licence_status === 'unknown') {
          /* ABSENT WITH A REASON, AND THE REASON IS THE TRUE ONE — never a
             zero, never "valid". The API computes which of the three it is
             from the records themselves. */
          return `<span class="ent-off" title="${esc(p.licence_unknown_reason
            || 'no licence expiry date on any record this person holds')}">cannot be checked</span>`;
        }
        const n = Number(p.days_left);
        /* HR's date leads where HR has one; the platform's is kept beside it
           when the two differ, never dropped. */
        const src = p.licence_source === 'hr'
          ? '<div class="dim" title="HR’s roster date — it leads wherever HR has one">HR’s date</div>' : '';
        const dis = p.licence_disagreement
          ? `<div>${pill(`${sourceLabel(p.licence_disagreement.platform)} says ${dateStr(p.licence_disagreement.platform_expires)}`,
            'warn', `HR files ${p.licence_disagreement.hr_expires}; ${sourceLabel(p.licence_disagreement.platform)} files `
            + `${p.licence_disagreement.platform_expires} — ${fmt(Math.abs(p.licence_disagreement.days_apart))} days apart. `
            + 'HR’s date is the one counted.')}</div>` : '';
        return `${dueAk(n)}${src}${dis}`;
      } },
    { label: 'Driver', key: 'name',
      render: (p) => entity('driver', p.driver_ext_id, p.name)
        /* HOW MANY RECORDS ARE FOLDED INTO THIS ROW, said on the row itself.
           Without it a reader cannot tell a person from a record and the page
           is back where it started — and an account the spine has not placed
           is not a headcount of one, so it says that instead. */
        + (p.hr_only
          ? '<div class="dim" title="on HR’s roster, and none of HR’s platform ids or the phone matched an account this product holds">on HR’s list only — no account matched</div>'
          : !p.person_placed
          ? '<div class="dim" title="the person spine has not attached this platform account to '
            + 'anybody yet, so this row is one ACCOUNT and not a confirmed person">unplaced account</div>'
          : p.account_count > 1
            ? `<div class="dim">${countOf(p.account_count, 'record')} · ${esc(p.platforms.map(sourceLabel).join(', '))}</div>`
            : '') },
    /* WHICH RECORD CARRIES WHICH PAPER. The whole reason the grouping is safe
       to do: folding the rows would otherwise hide the evidence it was folded
       from. Each record names its channel, its own expiry, and the two
       identity documents in the same three states the per-record table drew
       them in. */
    { label: 'Records and their documents', key: 'accounts',
      render: (p) => (p.accounts || []).map((a) => `<div class="idsub">`
        + `<span class="tag">${esc(sourceLabel(a.platform))}</span>`
        + entity('driver', a.driver_ext_id, a.full_name || a.driver_ext_id)
        + `${a.fleet_id ? `<span class="tag dim">${esc(a.fleet_id)}</span>` : ''}`
        + '</div>'
        + '<div class="idfacts">'
        + `<span><b>Expires</b>${acctExpiry(a)}</span>`
        + `<span><b>Licence</b>${licenceCell(a)}</span>`
        + `<span><b>Emirates ID</b>${emiratesCell(a)}</span>`
        + '</div>').join('') },
    /* HR'S DOCUMENTS — the only source this product has for passport,
       Emirates ID, visa and RTA-permit expiry. Each with its date, how soon,
       and whether HR filed a number; the number itself never reaches this
       page (the driver page is where the Emirates ID and licence number are
       shown). */
    { label: 'HR documents', key: 'hr',
      absent: 'nobody on this list is on HR’s roster — either no HR export has been uploaded, or '
        + 'none of its rows matched these people by platform id or phone',
      sortValue: (p) => (p.hr ? Math.min(...Object.values(p.hr.documents)
        .map((d) => (d.days_left == null ? Infinity : d.days_left))) : null),
      render: (p) => {
        if (!p.hr) {
          return '<span class="ent-off" title="no row on HR’s latest roster matched this person by platform id or phone">not on HR’s list</span>';
        }
        const W = { expired: ['expired', 'err'], d30: ['≤30d', 'err'], d45: ['≤45d', 'warn'],
          d90: ['≤90d', 'warn'], ok: ['ok', 'ok'], missing: ['no date', 'dim'] };
        const L = { passport: 'Passport', emirates_id: 'Emirates ID', licence: 'Licence', visa: 'Visa', rta_permit: 'RTA permit' };
        return `<div class="dim">${esc(fleetLabel(p.hr.fleet_id))} `
          + `<span class="mono">${esc(p.hr.employee_id)}</span>`
          + `${p.hr.hr_compliance_status ? ` · <span title="HR’s own label, not this product’s verdict">HR: ${esc(p.hr.hr_compliance_status)}</span>` : ''}</div>`
          + '<div class="idfacts">' + Object.entries(L).map(([k, label]) => {
            const d = p.hr.documents[k] || {};
            const [w, tone] = W[d.status] || ['—', 'dim'];
            /* Under the contract the HR status is a word, as the Due column's
               is: expired in the negative colour, due soon in ink at weight,
               the rest grey. */
            const word = d.status === 'expired' ? `<span style="color:var(--sem-neg)">${w}</span>`
              : /^d(30|45|90)$/.test(d.status || '') ? `<b>${w}</b>`
                : `<span class="dim"${d.status === 'missing' ? ` title="${esc(d.absent_reason || '')}"` : ''}>${w}</span>`;
            return `<span><b>${label}</b>${d.expires ? esc(dateStr(d.expires)) : ''} ${word || `<span class="tag ${tone}"`
              + `${d.status === 'missing' ? ` title="${esc(d.absent_reason || '')}"` : ''}>${w}</span>`}`
              + `${d.number_on_file === true ? '<span class="dim"> · number on file</span>'
                : d.number_on_file === false ? '<span class="dim"> · no number on file</span>' : ''}</span>`;
          }).join('') + '</div>';
      } },
    /* TWO RECORDS OF ONE PERSON THAT DISAGREE ABOUT A DOCUMENT.
       ─────────────────────────────────────────────────────────────────────
       Either the filing is wrong or the merge is, and both are things this
       page should raise rather than resolve by taking whichever record sorted
       first. The API compares the withheld values SERVER-SIDE and reports only
       that they differ, so this cell can say so without any number reaching
       the browser — which is what lets the check exist at all on a response
       that withholds licence numbers and Emirates IDs. */
    { label: 'Records agree?', key: 'conflict_fields',
      absent: 'no person on this roster holds two records that disagree about a licence number, '
        + 'an identity number or an expiry date — so either the filing is consistent or nobody '
        + 'here holds two records carrying the same document',
      sortValue: (p) => (p.conflicts || []).length,
      render: (p) => {
        const c = p.conflicts || [];
        if (!c.length) {
          return p.account_count > 1
            ? '<span class="ent-off" title="every record this person holds carries the same documents, where they carry them at all">agree</span>'
            : '<span class="ent-off" title="this person holds one record, so there is nothing to compare it against">—</span>';
        }
        const WORD = { licence_no: 'licence number', emirates_id: 'identity number',
          licence_expires: 'expiry date' };
        return c.map((x) => pill(`${WORD[x.field] || x.field} differs`, 'warn',
          `${x.distinct} different values across ${x.accounts.length} of this person’s `
          + `records — a filing error, or evidence the merge is wrong. The values themselves are `
          + 'compared on the server and never sent.')).join(' ');
      } },
    /* The vehicle. A licence expiring in six days is a CAR that stops earning
       in six days, and the row names it rather than leaving it to be worked
       out by hand. */
    { label: 'Vehicle', key: 'vehicle',
      sortValue: (p) => p.vehicle?.plate || null,
      render: (p) => (p.vehicle?.plate
        ? entity('vehicle', p.vehicle.plate, p.vehicle.plate)
          + (p.vehicle.day ? `<span class="dim" title="last custody record"> ${esc(dayStr(`${String(p.vehicle.day).slice(0, 10)}T12:00:00`))}</span>` : '')
        : '<span class="ent-off" title="no custody record attaches a vehicle to any of this person’s records">none attached</span>') },
    { label: 'Phone', key: 'phone',
      render: (p) => (p.phone ? `<span class="plate">${esc(p.phone)}</span>`
        : '<span class="ent-off" title="no record this person holds carries a phone number">—</span>') },
    { label: 'State', key: 'state', render: (p) => (`<span class="pill">${esc(p.state || '—')}</span>`)
      + (p.suspension_reason ? `<div class="dim">${esc(String(p.suspension_reason).slice(0, 90))}</div>` : '') },
    /* WHETHER THE EXPIRY MATTERS.
       ─────────────────────────────────────────────────────────────────────
       "Licence expired — stand down until renewed" is the most consequential
       sentence this product prints, and this list gave no way to tell an
       expiry that matters from one that does not. All 132 production records
       read State "offline" — the hotel channel's own word for every account it
       holds, whether the person drove last night or has never driven — so 243
       days past expiry read identically for a filing job and for a car that
       has to come off the road this morning.

       Across ALL of the person's records, because a man whose hotel account
       is idle and whose Uber account worked last night is a man who drove
       last night. The count is over the whole record, not the window: a
       lapsed licence is not a question about the last thirty days. */
    { label: 'Still driving?', key: 'last_ever',
      sortValue: (p) => (p.last_ever ? Date.parse(p.last_ever) : null),
      absent: 'no driving is recorded for anybody on this list under any of their platform ids '
        + 'or their name, so none of these expiries can be read as urgent or not',
      render: (p) => {
        if (!p.last_ever) {
          return p.lifetime_trips === 0
            ? '<span class="ent-off" title="this person has never taken a booking on any channel we collect">never has</span>'
            : '<span class="ent-off" title="we hold no trip history matching this person by id or by name">not observed</span>';
        }
        const d = p.days_since_last_trip;
        const tone = d != null && d <= 7 ? 'warn' : null;
        return `${dateStr(p.last_ever)}<span class="dim">`
          + `${d != null ? ` · ${fmt(d)}d ago` : ''}`
          + `${p.lifetime_trips != null ? ` · ${fmt(p.lifetime_trips)} trips` : ''}`
          /* Matched on the name rather than on the platform id, which is how
             most of these records resolve — and how two people sharing one
             name would merge. Marked, so a reader can weigh it. */
          + `${p.activity_by_name ? '<span title="matched to this person by name, not by platform id — two people sharing a name would merge here">†</span>' : ''}`
          + '</span>'
          + (tone ? ` ${pill('drove this week', 'warn')}` : '');
      } },
  ], { sortable: true, sortId: 'licences', defaultSort: { key: 'days_left', dir: 'asc' } }),
    { shown: 12, total: Math.min(120, ppl.length),
      noun: byPerson ? 'person' : 'record', key: 'compl-drv' });
  /* THE SENTENCE UNDER THE TABLE, IN BOTH UNITS AT ONCE. It read "N driver
     records" while the tiles above it said "drivers", which is how the two
     came to be read as the same number. Now it names the people, the records
     behind them, and what the records alone can answer. */
  if (ppl.length) dp.body.append(el('p', 'cap',
    `Showing ${fmt(Math.min(120, ppl.length))} of ${countOf(pt.total ?? ppl.length, byPerson ? 'person' : 'record')}`
    + (byPerson ? `, holding ${countOf(pt.accounts ?? dt.total ?? drv.length, 'platform record')} between them` : '')
    + `. ${fmt(dt.with_date ?? 0)} of those records carry an expiry date at all`
    + (dPlaceholder ? `, and ${fmt(dPlaceholder)} of THOSE carry the source's default date rather than a real one` : '')
    + (byPerson && (pt.multi_account || 0)
      ? `. ${countOf(pt.multi_account, 'person')} here ${pt.multi_account === 1 ? 'holds' : 'hold'} more than one record`
      : '')
    + '. The counts above are over all of them, not over this list. Every column here can be sorted.'));
  /* Drivers first, then the papers by month, then the vehicle table — the
     order of the question; the vehicle panel is moved, not rebuilt. */
  complianceMonths(root, veh, vt);
  root.append(vp.panel);
  complianceAbsence(root, { drvPage, dPlaceholder, dNoDate, byPerson, withheldWhy, docTypes, ppl });
};

/* ── #compliance under the page contract ─────────────────────────────────── */
/* The expired people by when each last drove — the question an expiry is
   read with: a lapsed licence on somebody who drove this week is a car to
   take off the road this morning. last_ever, not days_since_last_trip (the
   plan's note on the server). */
function complianceExpired(root, ppl, byPerson) {
  const p = panel('Expired, and when each last drove', byPerson ? 'People whose soonest licence has lapsed, by their last booking on any channel' : 'Expired licence records, by the last booking under them', 'compl-expired');
  root.append(p.panel);
  const exp = ppl.filter((x) => x.licence_status !== 'unknown' && Number(x.days_left) < 0);
  if (!exp.length) { p.body.append(note('Nobody on this list holds a lapsed licence.')); return; }
  const now = Date.now();
  const days = (x) => (x.last_ever ? Math.floor((now - Date.parse(x.last_ever)) / 864e5) : null);
  const B = [['this week', 0, 7], ['within 30 days', 7, 30], ['within 90 days', 30, 90], ['longer ago', 90, Infinity]];
  const bars = B.map(([label, lo, hi]) => ({ label, n: exp.filter((x) => { const d = days(x); return d != null && d >= lo && d < hi; }).length }));
  const never = exp.filter((x) => !x.last_ever && x.lifetime_trips === 0).length;
  const unseen = exp.filter((x) => !x.last_ever && x.lifetime_trips !== 0).length;
  if (never) bars.push({ label: 'never drove', n: never });
  if (unseen) bars.push({ label: 'no driving we can see', n: unseen });
  const box = el('div'); p.body.append(box);
  hbars(box, bars, { signed: false, color: '--mk-fill' });
  p.body.append(el('p', 'cap', `${countOf(exp.length, byPerson ? 'person' : 'record')} with a lapsed licence`
    + (bars[0].n ? `; ${fmt(bars[0].n)} drove this week — those are the cars to stop first` : '') + '.'));
}
/* The licence records by channel, and what each channel files: dated, the
   source's default, no date; a licence number; an Emirates ID (counted from
   identity_held — which record HOLDS one — never from a value, which an
   anonymous response does not carry). */
function complianceChannels(root, ppl, placeholder, drvPage) {
  const p = panel('Licence records, by channel', 'What each channel files against the people on this list', 'compl-chan');
  root.append(p.panel);
  const by = new Map();
  ppl.forEach((x) => (x.accounts || []).forEach((a) => {
    const k = String(a.platform || '').toLowerCase();
    const r = by.get(k) || { platform: k, records: 0, dated: 0, def: 0, none: 0, lic: 0, eid: 0 };
    const d = String(a.licence_expires || '').slice(0, 10);
    r.records++;
    if (!d) r.none++; else if (placeholder && d === placeholder) r.def++; else r.dated++;
    const held = new Set(a.identity_held || []);
    if (held.has('licence_no') || a.licence_no) r.lic++;
    if (held.has('emirates_id') || a.emirates_id) r.eid++;
    by.set(k, r);
  }));
  const rows = [...by.values()].sort((a, b) => (CHANNEL_ORDER.indexOf(a.platform) + 1 || 99) - (CHANNEL_ORDER.indexOf(b.platform) + 1 || 99));
  if (!rows.length) { p.body.append(note('No licence record on this list.')); return; }
  p.body.append(tableFrom(rows, [
    { label: 'Channel', key: 'platform', render: (r) => `<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>` },
    { label: 'Records', key: 'records', num: true },
    { label: 'A real expiry', key: 'dated', num: true },
    { label: 'The default date', key: 'def', num: true },
    { label: 'No date', key: 'none', num: true },
    { label: 'Licence number', key: 'lic', num: true },
    { label: 'Emirates ID', key: 'eid', num: true },
  ], { compact: true }));
  p.body.append(el('p', 'cap', 'Counts of records, not people. A number counts where the record holds one — shown or withheld alike.'
    + (drvPage.emirates_id_by_platform ? '' : '')));
}
/* The checkable dates, past and future: only people whose date can be
   checked; the rest are in the † band. */
function complianceDates(root, ppl) {
  const p = panel('Checkable licence dates, past and future', 'People with a real expiry date, by how far it is from today', 'compl-dates');
  root.append(p.panel);
  const ok = ppl.filter((x) => x.licence_status !== 'unknown' && x.days_left != null).map((x) => Number(x.days_left));
  if (!ok.length) { p.body.append(note('Nobody on this list has a licence date that can be checked.')); return; }
  const B = [['over a year ago', -Infinity, -365], ['3–12 months ago', -365, -90], ['in the last 90 days', -90, 0],
    ['within 45 days', 0, 46], ['46 days to 6 months', 46, 183], ['6–12 months', 183, 366], ['over a year away', 366, Infinity]];
  const bars = B.map(([label, lo, hi]) => ({ label, n: ok.filter((d) => d >= lo && d < hi).length, past: hi <= 0 }));
  const box = el('div'); p.body.append(box);
  hbars(box, bars, { signed: false, colorFor: (x) => (x.past ? '--mk-neg' : '--mk-fill'),
    legend: [['--mk-fill', 'still to come'], ['--mk-neg', 'already lapsed']] });
  p.body.append(el('p', 'cap', `${countOf(ok.length, 'person')} with a date that can be checked.`));
}
/* The vehicle papers by the month they run out, the current month hatched
   as a month still in progress. Over the documents listed (capped), and
   said so. */
function complianceMonths(root, veh, vt) {
  const p = panel('Vehicle papers, by the month they run out', 'Documents with an expiry date, counted by month', 'compl-months');
  root.append(p.panel);
  const ms = veh.map((r) => String(r.expires_at || '').slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  if (!ms.length) { p.body.append(note('No vehicle document carries an expiry date.')); return; }
  const cur = dubaiDay(new Date()).slice(0, 7);
  const count = new Map(); ms.forEach((m) => count.set(m, (count.get(m) || 0) + 1));
  const series = [];
  for (let t = Date.parse(`${ms[0]}-15T12:00:00Z`); ; t += 30 * 864e5) {
    const m = new Date(t).toISOString().slice(0, 7);
    if (series.length && series[series.length - 1].m === m) continue;
    series.push({ m, label: monthYear(m, { short: true }),
      n: count.get(m) || 0, partial: m === cur });
    if (m >= ms[ms.length - 1] || series.length > 120) break;
  }
  const box = el('div'); p.body.append(box);
  gapBars(box, series, { x: 'label', y: 'n', label: 'documents running out', inProgress: false, aria: 'Vehicle documents by the month they expire' });
  p.body.append(el('p', 'cap', `Over the ${countOf(ms.length, 'document')} listed below`
    + (vt.total && vt.total > ms.length ? `, of ${fmt(vt.total)} on file` : '') + '; the month in progress is drawn as unfinished.'));
}
function complianceAbsence(root, { drvPage, dPlaceholder, dNoDate, byPerson, withheldWhy, docTypes, ppl }) {
  const plats = new Set(ppl.flatMap((x) => (x.accounts || []).map((a) => String(a.platform || '').toLowerCase())));
  const cells = [
    { label: 'Licence dates that are a default', hl: dPlaceholder > 0, fig: dPlaceholder ? countOf(dPlaceholder, 'record') : null, none: 'None',
      why: dPlaceholder ? 'The source writes one default date when the field was never filled in — a data problem, not an expiry, and not counted as one.' : 'No record carries the default date.' },
    { label: 'No licence date on file', fig: dNoDate ? countOf(dNoDate, 'record') : null, none: 'None',
      why: dNoDate ? 'Records we cannot say are valid: no date on them at all.' : 'Every record carries a date.' },
    { label: 'Who is a person', fig: null, none: byPerson ? 'Counted' : 'Records only',
      why: drvPage.person_basis_note || (byPerson ? 'Counted in people through the person register.' : 'The person register could not group these records.') },
    { label: 'Licence and ID numbers', fig: null, none: 'Withheld',
      why: [drvPage.emirates_id_caveat, drvPage.licence_no_caveat, withheldWhy].filter(Boolean).join(' ') },
  ];
  if (!plats.has('bolt')) cells.push({ label: 'Bolt', fig: null, none: 'Files nothing',
    why: 'Bolt files no compliance record for any driver, so nobody working Bolt alone can be checked here.' });
  if (docTypes.length === 1) cells.push({ label: 'Insurance, permits, tests', fig: null, none: 'Not filed',
    why: `The one vehicle document type this source files is ${docTypes[0]}; there is no insurance, permit or test paper to check.` });
  if (drvPage.caveat) cells.push({ label: 'What a record can say', fig: null, none: 'See the note', why: drvPage.caveat });
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, cells);
  pageFoot({ colophon: ['licences and documents', byPerson ? 'counted in people' : 'counted in records'] }, root);
}

/* Collection health, ./sources.js; what each run says, ./source_health.js. */
V.sources = async (root) => (await page('sources')).renderSources(root);

/* Settings, ./settings.js: it redraws this page after a save and the banner after a paste. */
V.settings = async (root) => (await page('settings')).renderSettings(root, { render, authBanner });

/* ─────────── motion: settle, don't slam ───────────
   Numbers count up, sections stagger in, charts draw themselves. All of it is
   decoration on top of content that is already correct and readable — and all of
   it collapses to nothing under prefers-reduced-motion (handled in CSS). */
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Honours prefers-reduced-motion on its own rather than relying on the single
   guard in animateView.
   ─────────────────────────────────────────────────────────────────────────
   For 620ms after a page paints, every KPI on screen shows a number that is
   not its value. Three separate audit passes read the DOM inside that window
   and filed "the tile disagrees with the table beneath it" as a finding; all
   three were wrong and each cost a person an afternoon. A media query makes
   every KPI screenshot trustworthy, and the people most likely to be reading
   this product on a screen recording are the ones who set that preference. */
function countUp(node) {
  if (REDUCED) return;
  /* A tile's value is not always a bare number, and this used to assume it was.
     ─────────────────────────────────────────────────────────────────────────
     The animation lands by assigning node.textContent, which replaces
     everything inside the element — so a KPI whose value carries markup lost
     it the moment the count-up ran. The rating tile is the case that found
     this: it renders the number, a sparkline of the readings behind it and a
     coloured delta chip, and all three were parsed into the DOM and then
     silently flattened to text a frame later. Nothing threw; the tile simply
     rendered as "4.83▼ −0.06" with no line and no colour.

     So a composed value is animated at the one element that holds its number,
     marked data-count, and left alone entirely when there is nothing marked.
     A bare number is unaffected, which is every other tile in the product. */
  if (node.firstElementChild) {
    const inner = node.querySelector('[data-count]');
    if (inner) countUp(inner);
    return;
  }
  const raw = node.textContent.trim();
  const m = raw.match(/^([^\d-]*)(-?[\d,]*\.?\d+)(.*)$/);   // prefix, number, suffix
  if (!m) return;
  const [, pre, numStr, post] = m;
  const target = parseFloat(numStr.replace(/,/g, ''));
  if (!isFinite(target) || Math.abs(target) > 1e12) return;
  const decimals = (numStr.split('.')[1] || '').length;
  const hasComma = numStr.includes(',');
  const fmtN = (v) => {
    const f = v.toFixed(decimals);
    return hasComma ? Number(f).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : f;
  };
  const dur = 620, t0 = performance.now();
  /* p is clamped at 0 as well as at 1. A requestAnimationFrame timestamp is
     the START of the frame, which can be earlier than the performance.now()
     read above when countUp is called partway through a frame. Under load that
     gap reached about 100 ms, so p went below zero and the cubic went
     negative: the idle-days tile read "-176" where its value is 289, and the
     per-earning-day tile read "AED -178.65" where it is AED 293.71. Both are
     the same fraction, −0.61, of the true figure. A stalled frame then held
     that number long enough for test/money_contradictions to read it twice,
     and the final full suite of the page phase failed on it (2026-09-24). */
  const tick = (now) => {
    const p = Math.max(0, Math.min(1, (now - t0) / dur));
    const eased = 1 - Math.pow(1 - p, 3);                 // ease-out cubic
    node.textContent = pre + fmtN(target * eased) + post;
    if (p < 1) requestAnimationFrame(tick);
    else node.textContent = raw;                          // land exactly on the real value
  };
  requestAnimationFrame(tick);
}

/* Entrance motion.
   ──────────────────────────────────────────────────────────────────────────
   None of this was firing. The selectors had drifted from the markup: it looked
   for `.hb .bar-cell > i` while charts.js emits `.hb .track > .fill`, and for
   `[data-draw]` / `[data-rise]` / `[data-fade]` attributes that were never set
   on anything. The keyframes existed, the CSS was correct, and no element ever
   matched — so the dashboard had no motion at all and the failure was silent.

   The rule the motion follows: it should carry meaning, not decorate. A bar
   growing from its baseline shows magnitude. A number counting up shows scale.
   A line drawing itself shows direction over time. Anything that does not say
   something is left still. */
function animateView(root) {
  if (REDUCED) return;

  // Stagger the top-level groups so the page assembles rather than appearing.
  root.classList.add('stagger');
  root.querySelectorAll('.kpis, .grid, .hbars, .pbars, .shifts, .dircards, .tscroll tbody')
    .forEach((g) => g.classList.add('stagger'));

  // Headline numbers count up to their value.
  root.querySelectorAll('.kpi .n').forEach(countUp);

  // Horizontal bars grow from their origin, in reading order.
  root.querySelectorAll('.hb .fill').forEach((b, i) => { b.style.animationDelay = `${i * 45}ms`; });
  root.querySelectorAll('.pbar .pb-track > i').forEach((b, i) => { b.style.animationDelay = `${i * 45}ms`; });
  root.querySelectorAll('.shift .sh-track > i').forEach((b, i) => { b.style.animationDelay = `${Math.min(i * 22, 700)}ms`; });

  // Lines draw themselves along their own length.
  root.querySelectorAll('svg path[data-draw]').forEach((path) => {
    try {
      const len = path.getTotalLength();
      if (!len) return;
      path.style.setProperty('--len', Math.ceil(len));
      path.classList.add('draw');
    } catch { /* non-path geometry */ }
  });

  // Bars rise from the axis; areas and slices fade in behind them.
  root.querySelectorAll('svg [data-rise]').forEach((r, i) => {
    r.classList.add('rise');
    r.style.animationDelay = `${Math.min(i * 22, 600)}ms`;
  });
  root.querySelectorAll('svg [data-fade]').forEach((r, i) => {
    r.classList.add('fade');
    r.style.animationDelay = `${Math.min(i * 40, 400)}ms`;
  });

  // Cards that carry a claim settle in rather than snapping.
  root.querySelectorAll('.breakcard, .idcard').forEach((c, i) => {
    c.classList.add('settle');
    c.style.animationDelay = `${Math.min(i * 60, 500)}ms`;
  });
}

/* ─────────── render loop ─────────── */
/* The generation token lives in data.js so a page module can guard its own
   awaits without importing the shell. See the comment there for what it is
   for: a superseded render does nothing at all, including reporting its own
   failure — its errors belong to a page the reader has already left. */
/* A FRESH #view FOR EVERY RENDER — the stale-render guard, in one place.
   ─────────────────────────────────────────────────────────────────────────
   This emptied the ONE #view element and handed it to the next page, so a
   render the reader had already left still held a live reference to the page
   they had moved to. Every module that awaits and then appends to `root`
   wrote into the NEW page. The generation token below (data.js) lets a module
   refuse to, and six did (app, corridors, coverage, driver, driverrecord,
   payouts); supply, causes, forecast, optimise, capacity, day, slot, trip and
   trips never checked, and coverage.js awaited /api/coverage with no check at
   all (the plan review, docs/UI-REDESIGN-PLAN.md §3 "Also required").
   Measured on the mock: #supply held on /api/supply/balance, the reader moves
   to #settings, the answer lands — and #settings grows #supply's closing
   "Demand shows when the work arrives…" paragraph at its foot.

   Each render now gets its own element: the old #view is REPLACED by an
   empty copy of itself (same id, same classes, so every #view rule and every
   test that queries it still finds it), and an abandoned render keeps writing
   into the element it was given, which is no longer on the page. That covers
   every view without asking each one to remember, which is the only kind of
   guard that stays true as views are added and reordered (the page phase
   reorders nearly all of them). The token is still the right tool for a
   module that reaches OUTSIDE its root — the shell, a scroll, a hash. */
function freshView() {
  const old = $('#view');
  const root = old.cloneNode(false);
  old.replaceWith(root);
  return root;
}

/* Links to pages this reader's role does not open are drawn as plain text —
   still readable, not a door (ULM-DESIGN §7 rule 6). Run after each render
   and each refresh; the click guard below catches anything drawn later. */
function markShutLinks(host) {
  if (!gated() || !host) return;
  for (const a of host.querySelectorAll('a[href^="#"]')) {
    const r = parseHash(a.getAttribute('href').slice(1));
    if (!r.view || canOpenView(r.view, r.sub || '', r.param || '')) continue;
    a.classList.add('access-shut');
    a.setAttribute('aria-disabled', 'true');
    a.title = 'Not shown to your role';
  }
}
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="#"]');
  if (!a || !gated()) return;
  const r = parseHash(a.getAttribute('href').slice(1));
  if (r.view && !canOpenView(r.view, r.sub || '', r.param || '')) { e.preventDefault(); }
}, true);
window.addEventListener('data:refreshed', () => markShutLinks($('#view')));

/* Who is signed in, in the corner of every page: the name leading to the
   account page and a sign-out — or, while signing in is optional and nobody
   is, a quiet "Sign in". An Owner previewing a role sees a band saying so. */
function accountBox() {
  let box = $('#acctBox');
  const host = document.querySelector('.mast-r') || document.querySelector('.side-foot');
  if (!host) return;
  if (!box) { box = el('div', 'acct-box'); box.id = 'acctBox'; host.prepend(box); }
  else if (box.parentElement !== host) host.prepend(box);
  if (who.signedIn && who.kind === 'user') {
    const name = who.user?.name || who.user?.email || 'Account';
    const caps = who.access?.caps || [];
    const admin = caps.includes('access.manage');
    /* Approvals is for whoever prepares or commits a four-eyes change (a cash
       sheet, a merge) — a Finance manager who commits is not an Access admin,
       and had no way to reach the page that waits for them. */
    const fourEyes = ['cash.import', 'cash.import.commit', 'identity.merge'].some((c) => caps.includes(c));
    box.innerHTML = `<a href="#account" class="acct-name" title="${esc(roleNames().join(', '))}">${esc(name)}</a>`
      + (admin ? '<a href="#access" class="acct-link">Access</a>' : '')
      + (fourEyes ? '<a href="#approvals" class="acct-link">Approvals</a>' : '')
      + '<button type="button" class="acct-out">Sign out</button>';
    box.querySelector('.acct-out').onclick = () => signOut();
  } else if (who.signedIn && who.kind === 'device') {
    box.innerHTML = `<span class="acct-name">${esc(who.device?.name || 'Screen')}</span>`;
  } else if (who.loaded) {
    box.innerHTML = '<a href="/signin" class="acct-link">Sign in</a>';
  }
  let band = $('#previewBand');
  if (who.preview) {
    if (!band) { band = el('div', 'access-preview'); band.id = 'previewBand'; document.body.prepend(band); }
    band.innerHTML = `Previewing the ${esc(roleNames()[0] || who.preview)} role — read-only, exactly what they see. <button type="button">End preview</button>`;
    band.querySelector('button').onclick = async () => { await accessPost('/api/auth/preview', { role: null }); location.reload(); };
  } else if (band) band.remove();
}

async function render() {
  const gen = newRender();
  /* The Arkiv shell (reskin STEP 4, shell.js) is built on the first render
     its token asks for it, and filled on every one; under the old skin both
     calls return at once and the DOM is index.html's. */
  const ruled = buildShell();
  renderNav(); renderSectionTabs(); setHeader(); tzNote(); shellFrame(); xlsxButton();
  /* FOCUS (focus.js): once, after the first shell build so its button lands
     in the control bar beside the theme; its observer then marks every page. */
  startFocus({ section: () => sectionOf(state.view, state.param) });
  startMotion();
  const root = freshView();
  /* A new address is a page arriving; the same one is a redraw (motion.js).
     true or false only while the Arkiv motion layer is on; undefined otherwise. */
  const arriving = motionView(root);
  /* The shell footer's basis and colophon belong to the page that wrote them
     (ui.js pageFoot); the principle line is the shell's and stays. */
  clearPageFoot();
  /* …and so does the answer line above it (answerline.js): the arriving page
     draws its own, and a page with no rule, a closed page or a failed one
     shows none rather than the last page's. */
  clearAnswer();
  resetWithheld();
  resetRetention();
  accountBox();
  /* A new page starts at its top. Under the old shell that is #view: the
     title sits in the sticky topbar above it. Under the new one the title
     block is ABOVE #view, after the masthead, the rows, the banner and the
     strip — scrolling #view to the top would hide the page's own name, and
     at 390px, where that chrome is taller than the screen, it did. */
  if (ruled) window.scrollTo?.(0, 0);
  else root.scrollIntoView?.({ block: 'start' });
  /* A page the reader's role does not open: said so, with the reason and a
     way to ask — never a blank page, never someone else's data, never a 404
     (ULM-DESIGN §7 rule 7). The server refuses the data regardless; this is
     the page telling the truth about it before asking. */
  /* An action page (#access) says why it is closed itself — signed out,
     previewing a role, or not an admin are three different reasons — so the
     router leaves it to the page; the menu still hides it (canOpenView). */
  if (gated() && !VIEW_CAP[state.view] && !canOpenView(state.view, state.sub || '', state.param || '')) {
    const cls = closingClass(state.view, state.sub || '', state.param || '');
    const label = (VIEWS.find((v) => v.id === state.view) || {}).label;
    root.append(closedBlock({ cls, view: location.hash.replace(/^#/, ''), detail: VIEW_CAP_WHY[state.view] || null,
      title: label ? `${label} is not open to your role` : 'This page is not open to your role' }));
    setHeader({ title: label || 'Not open to your role' });
    if (alive(gen)) { freshness(); authBanner(); }
    return;
  }
  try {
    const detail = await (V[state.view] || V.unit)(root);
    if (!alive(gen)) return;
    setHeader(detail);                      // detail pages only know their title after fetching
    /* What this page's answers left out for this role, said once at the top. */
    const wb = withheldBanner();
    if (wb) root.prepend(wb);
    /* And what retention has thinned out of the range it read — drawn by
       retention_note.js, loaded only when an answer said so (the capture is
       data.js's; see the answer line's note above for the budget). */
    if (retentionNow().length) {
      const { retentionBanner } = await import('./retention_note.js');
      if (!alive(gen)) return;
      const rb = retentionBanner();
      if (rb) root.prepend(rb);
    }
    markShutLinks(root);
    await stampSource(root, gen);
    /* Before the animation, because it only adds a class. A table long enough
       to lose its column headings gets a scrollport so the headings can stay;
       see markTall in ui.js for why the sticky rule never fired without one. */
    markTallTables(root);
    fitKpis(root);
    /* Under the Arkiv motion layer a REDRAW of the page already on screen —
       a background refresh that found the data moved — keeps still: the
       entrance below replayed every count-up from zero and every line from
       nothing, so a refresh that moved one figure moved all of them, and the
       one that changed could not be told from the rest. motion.js marks the
       ones that changed instead. Everywhere else (the Classic skin, a reader
       with the layer off, automation) this is exactly as it was. */
    if (arriving !== false) { animateView(root); motionEntered(root); }
  } catch (e) {
    if (!alive(gen)) return;                // superseded: not this reader's error
    root.innerHTML = '';
    root.append(failureBox(e, () => render()));
  }
  if (alive(gen)) { freshness(); authBanner(); todayNow(); }
}

/* ── every page says what it was built from ───────────────────────────────
   An audit of production found page after page showing money and counts with
   nothing on them naming which feeds those numbers came from. On a fleet that
   is 93% one channel that cuts both ways: a reader takes a figure to cover the
   business when it covers Uber alone, and takes a thin number for a bad week
   when it is a channel that stopped answering.

   Stamped here rather than in thirty page modules, so a page cannot be added
   without one. Three rules keep it honest:

     · pages with no window and no channel filter are skipped — a provenance
       line about "this window" under a settings form is noise, and worse,
       it would be describing a window the page does not use.
     · a page that already writes its own source line keeps it. Optimise and
       Capacity say something specific about how their feeds are used, and a
       generic line under it would be a second, blander answer to the same
       question.
     · /api/platforms is fetched ONCE per render and reused. It is the same
       call the Data sources page makes, and it is cheap, but a page that
       already fetched it should not fetch it twice. */
const NO_SOURCE_STAMP = new Set([
  /* No numbers of their own to attribute: a form, a credential screen, a
     health board that IS the source list, and the two pages whose whole
     subject is which collector is broken. */
  'settings', 'sources', 'providers', 'coverage',
  /* …and an address that named no page. "Built from Uber 1,127 · Hotel 63 ·
     Yango 7" under "Page not found" attributes figures that are not on the
     screen to feeds that were never queried for it. */
  'notfound',
  /* The masthead pages: a person's account, who may see what, changes
     waiting for a second person, and the fleets' names. None has a figure
     built from a provider, so "Built from Uber …" under them was false. */
  'account', 'access', 'approvals', 'fleet-names',
]);

async function stampSource(root, gen) {
  if (!root || NO_SOURCE_STAMP.has(state.view)) return;
  if (root.querySelector('.srcline')) return;      // the page wrote its own
  /* Nothing to attribute. A "no such driver" page, or any view that resolved
     to a single empty state, has no numbers on it — and a full provenance
     line under "Nothing in the record matches this id" is noise attached to
     an answer that came from no source at all. */
  if (!root.querySelector('.kpi, .panel, table, .card')) return;
  try {
    /* Unfiltered where the PAGE is unfiltered. A detail page answers
       "everything about this person or car" through qAll(), and the channel
       chips are hidden on it — but state.platform can still be set from the
       page the reader came from, and q() applies it unconditionally. The
       provenance line would then describe one channel under a page showing
       all of them. */
    /* Two independent questions, so four cases rather than two.
       ─────────────────────────────────────────────────────────────────────
       This branched on the channel filters alone and sent the reader's window
       either way. On a page that hides the RANGE — #settings, #capacity,
       #sources — that is a window the reader cannot see or change riding on
       every request, and sourceLine() below is already told `whole` and reads
       the all-time column instead, so the parameter was never used: it only
       gave the response cache one entry per window for an identical answer.
       Now each request carries exactly the filters its page offers. */
    const plats = hidesRange(state.view)
      ? (hidesChannel(state.view)
        ? await api('/api/platforms')
        : await qChan('/api/platforms'))
      : (hidesChannel(state.view)
        ? await qAll('/api/platforms')
        : await q('/api/platforms'));
    if (!alive(gen)) return;
    /* A page with no range selector is not answering about a window — #causes
       is a monthly trend over the whole record, #map is one day's replay — so
       its provenance is the whole record rather than the default thirty days
       the request happened to carry. */
    const line = sourceLine(plats, {
      whole: hidesRange(state.view),
      /* The page's own filters, applied to its provenance. A filtered page
         that names every channel is describing a different page. */
      only: !hidesChannel(state.view) && state.platform ? [state.platform] : null,
      fleet: !hidesChannel(state.view) && state.fleet ? state.fleet : null,
    });
    /* The provenance line is the footer's BASIS paragraph, above the principle
       line, on every page (plan §3 "Page contract": "sourceLine() output moves
       into the basis and keeps .srcline"). */
    if (line) {
      pageFoot({ basis: line });
    }
  } catch { /* provenance is an addition to the page, never a reason it fails */ }
}

/* A dead end with a way out. The generic catch printed the message and left
   the reader with a page they could only escape by editing the address —
   including for a 504, which is usually a race the retry wins because the
   server finishes the query and caches it. */
function failureBox(e, retry) {
  /* Not a failure: the page's data is not shown to this role, and the reader
     is told so — with the server's own reason — rather than "could not load". */
  if (e instanceof WithheldError || e?.name === 'WithheldError') {
    const w = e.withheld || {};
    return closedBlock({ cls: w.class || null, view: location.hash.replace(/^#/, ''),
      title: 'This is not shown to your role', detail: e.message });
  }
  const box = el('div', 'empty');
  const migrating = /migrat/i.test(String(e.message || ''));
  box.innerHTML = `<b>Could not load this view</b>${esc(e.message)}`;
  if (migrating) {
    box.append(el('p', 'cap', 'The database is migrating. Nothing is lost — the pages come back when it finishes.'));
  }
  const b = el('button', 'btn sec', 'Try again');
  b.style.marginTop = '12px';
  b.onclick = () => retry();
  box.append(b);
  return box;
}

/* One panel failing must not take the page with it.
   ─────────────────────────────────────────────────────────────────────────
   A 504 on /api/live replaced the whole of #map — map, controls and legend —
   with an error box, because showLive()'s fetch had no catch of its own and the
   throw reached render(). Wrap a panel's fill in this and the failure stays
   inside the panel that owns it, with a button to ask again. The day page has
   done this since it was built (day.js add()); everything else inherited the
   all-or-nothing behaviour. */
function fill(body, gen, run) {
  const go = () => {
    loading(body);
    Promise.resolve()
      .then(run)
      .catch((e) => {
        if (!alive(gen)) return;
        body.innerHTML = '';
        const migrating = /migrat/i.test(String(e.message || ''));
        body.append(note(migrating
          ? 'The database is migrating, so this panel could not be computed. It comes back when it finishes.'
          : `Could not load this panel: ${e.message}`, 'err'));
        const b = el('button', 'btn sec', 'Try again');
        b.onclick = go; body.append(b);
      });
  };
  go();
  return body;
}
/* A held answer turned out to be stale — redraw, without stealing the reader's
   place.
   ─────────────────────────────────────────────────────────────────────────
   api() paints from what we last knew and revalidates behind it, firing this
   only when the fresh answer actually differs. Three things make the redraw
   unobtrusive:

     - it is debounced. A page issues up to fifteen requests and several may
       come back changed within the same moment; redrawing once is enough.
     - it is dropped if the reader has navigated since. The event belongs to the
       page that asked, not to whatever is on screen when it arrives.
     - the scroll position is restored. Redrawing a long table and returning the
       reader to the top would be a worse cost than the wait being saved, which
       is the whole reason nothing redraws when the data has not moved. */
let refreshTimer = null;
let refreshPaths = [];
window.addEventListener('data:refreshed', (ev) => {
  const at = `${state.view}/${state.param}/${state.sub}/${state.days}/${state.platform}/${state.fleet}`;
  refreshPaths.push(ev.detail?.path || '');
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    const paths = refreshPaths; refreshPaths = [];
    const now = `${state.view}/${state.param}/${state.sub}/${state.days}/${state.platform}/${state.fleet}`;
    if (now !== at) return;                 // they have moved on; this is not their page any more
    /* Nothing moved that a reader would notice. /api/map/days carries a fix
       count that ticks with the five-minute tracker poll, so it differs on
       almost every load — and a redraw re-issues every request the view makes,
       including the realtime ones nothing caches. That is why #map fetched
       /api/live, /api/status and /api/map/days three times per visit. */
    if (paths.length && paths.every(volatilePath)) return;
    const y = window.scrollY;
    render().then(() => window.scrollTo({ top: y }));
  }, 250);
});

/* The credential banner, on every page.
   ─────────────────────────────────────────────────────────────────────────
   The failure this exists for was invisible. An expired Uber web session
   redirects to auth.uber.com and answers 404, which the collector parsed as
   neither JSON nor an error and recorded as a week in which nobody drove —
   run status 'ok', sidebar green, every earnings figure quietly frozen. The
   detection is in src/auth_state.js and the classification in
   api/auth_routes.js; this is the part a person sees.

   Above the title rather than inside the view, because a stopped credential
   makes every number below it stale and a view render would replace it.
   Rendered on every route change, so there is no page on which this is
   missing — which was the whole request.

   Silent unless something is true. No banner is the normal state, an amber
   banner is a surface that has stalled while its credential still works, and
   a red one is a credential that was refused and has to be replaced. Nothing
   here is driven by a predicted expiry: the one dated token in the Uber cookie
   jar was measured NOT to be the session (api/auth_routes.js records the
   experiment), and a banner that goes amber on a working fleet is one nobody
   reads twice. */
/* The short forms the banner uses, keyed on the same state names
   api/auth_routes.js scores. Its `errands` array carries the long sentences
   for a caller with room; a banner has one line, so these are the same claims
   at banner length. Missing key -> the generic sentence, never a wrong one. */
/* Written for one row and for several, because the banner shows both and a
   sentence that says "1 call are being refused" is a sentence nobody finishes
   reading. Keyed on the same state names api/auth_routes.js scores; a state
   missing here falls to the generic lead, which is wrong but never garbled. */
const ERRAND_HEAD = {
  moved: {
    one: 'moved — the surface behind it is collecting nothing, and the credential is not what '
      + 'is wrong: the URL is',
    many: 'moved — the surfaces behind them are collecting nothing, and the credential is not '
      + 'what is wrong: the URL is',
  },
  unentitled: {
    one: 'authenticates and is refused the company, park or method it asks for — this is access '
      + 'for the provider to allow, not a secret to replace',
    many: 'authenticate and are refused the company, park or method they ask for — this is access '
      + 'for the provider to allow, not a secret to replace',
  },
  /* "The credential authenticates" was dropped from both on 2026-09-29: the
     one surface in this state is Yango's console, where the edge turns this
     server away BEFORE the API reads the session — so whether it would
     authenticate is exactly what cannot be told (src/sources/yango.js,
     readConsoleAnswer). */
  blocked: {
    one: 'is being refused before the request reaches the provider — something in front of the '
      + 'API is turning this server away before any credential is read',
    many: 'are being refused before the request reaches the provider — something in front of '
      + 'the API is turning this server away before any credential is read',
  },
};
/* The noun each errand counts, so the lead reads "2 endpoints" and not
   "2 credentials" when the credential is not what is wrong. */
const NOUN_OF = { moved: 'endpoint', unentitled: 'credential', blocked: 'surface' };
const ERRAND_PART = {
  moved: 'because the endpoint moved, not the credential',
  unentitled: 'not permitted that company, park or method, which is a permission to grant rather than a '
    + 'secret to replace',
  blocked: 'refused in front of the API, where no credential is being read',
};

/* "saved 12:30" today, "saved 22 Sep 12:30" on any other day: a bare time
   under a pending line that has sat there since yesterday reads as this
   afternoon. Dubai's calendar, like every other time on these pages. */
/* The house month names (data.js), not the browser's: en-GB prints "Sept",
   and every other date on these pages says "Sep". */
const savedWhen = (iso, now = new Date()) => {
  const at = new Date(iso);
  const clock = dubaiClock(at).hhmm;
  const day = dubaiDay(at);
  if (day === dubaiDay(now)) return clock;
  const [, m, d] = day.split('-').map(Number);
  return `${d} ${MONTH_SHORT[m - 1]} ${clock}`;
};

/* Which route's banner the reader opened; see FOLDED TO ONE LINE below. */
let bannerFold = { route: null, open: false };
async function authBanner() {
  const host = $('#authBanner');
  if (!host) return;
  let d;
  try { d = await api('/api/auth'); } catch { host.innerHTML = ''; return; }
  const stopped = (d?.rows || []).filter((r) => r.severity === 'stopped');
  const risk = (d?.rows || []).filter((r) => r.severity === 'at-risk');
  /* WHICH platform login failed, and why, is credential detail (ULM-DESIGN §7
     rule 9): a role without it is told one true line — something needs
     attention and who has been told — never a row whose names were withheld. */
  if (gated() && who.access?.levelsAny?.CRED !== 'F') {
    const n = stopped.length + risk.length;
    host.className = n ? 'auth-banner warn' : '';
    host.innerHTML = n ? `<div class="auth-line">Some data sources need attention — the Connections admin has been told. `
      + 'Figures that depend on them may be behind.</div>' : '';
    return;
  }
  /* ONE SURFACE REFUSED, THE CHANNEL STILL DELIVERING — and it is neither an
     emergency nor nothing.
     ─────────────────────────────────────────────────────────────────────────
     This banner said "the surfaces behind them are collecting nothing" and
     "never authenticated" over Bolt Ecosine, which had 34,897 bookings and 158
     drivers in the table at the time — measured 2026-09-10. BOLT_CLIENT_ID is
     refused company 142868, so the fleet-integration ROSTER collects nothing;
     the portal collects the trips on the same run. A credential covers a
     surface, and this page was reporting a surface as if it were the channel.
     api/auth_routes.js scores those rows 'degraded' now, against evidence that
     the channel is still writing rows.

     They are kept ON the banner rather than dropped, because a feed that is
     genuinely not arriving should not go quiet — but below the fold, in their
     own sentence, and never colouring the banner red. */
  const degraded = (d?.rows || []).filter((r) => r.severity === 'degraded');
  /* SAVED, NOT YET TESTED — said quietly, and never as the fault it replaced.
     ─────────────────────────────────────────────────────────────────────────
     On 2026-09-23 a working Egari Uber cookie was saved and this banner went
     on showing it stopped for up to half an hour: the only verdict on record
     was about the cookie it replaced. A save now tests the value and rewrites
     the rows (api/save_check.js). What that cannot settle comes back as
     'pending': a key nothing can test until the collector runs, or a row
     about a value that has since been replaced. Neither is a fault and
     neither is a clean bill, so it is listed below the fold like degraded
     and never colours the banner. */
  const pending = (d?.rows || []).filter((r) => r.severity === 'pending');
  const show = stopped.length ? stopped : risk;
  if (!show.length) delete document.documentElement.dataset.feedDown;
  if (!show.length && !degraded.length && !pending.length) { host.innerHTML = ''; return; }

  /* Degraded alone never turns the banner red or amber: nothing is being lost
     and an operator who is shown red for it learns to ignore red. */
  const tone = stopped.length ? 'stopped' : risk.length ? 'at-risk'
    : degraded.length ? 'degraded' : 'pending';
  const fleetOf = (r) => (r.fleet_id && r.fleet_id !== '*'
    ? ` · ${sourceLabel(r.fleet_id)}` : '');
  /* "last worked 2h ago" is the half that makes the other half actionable:
     it separates "this broke this morning" from "this has been dead a week". */
  const since = (r) => {
    const h = r.last_ok_age_h;
    if (h == null) return 'never authenticated';
    return h < 1 ? `last worked ${Math.round(h * 60)} min ago`
      : h < 48 ? `last worked ${Math.round(h)}h ago`
        : `last worked ${Math.round(h / 24)} days ago`;
  };
  /* THE ERRAND, not just the count.
     ─────────────────────────────────────────────────────────────────────────
     Three states stop collection as completely as a dead credential and need
     three completely different actions, and the headline was telling an
     operator to do the wrong one for two of them:

       moved       somebody changes a URL — the days lost when
                   supplier.uber.com became fleethub.uber.com
       unentitled  the credential authenticates and is refused the company;
                   somebody grants it in the provider's portal. BOLT_CLIENT_ID
                   reads Egari's 142897 and is refused Ecosine's 142868, so a
                   new secret would have exactly the same entitlement.
       blocked     something in front of the API refuses this caller. Yango's
                   console answers 403 from a CDN edge while the park itself
                   returns 200; there is nothing to re-paste.

     The clauses come from api/auth_routes.js as `errands`, so this file and
     that one cannot describe the same state two ways — and a state added there
     without a clause simply does not claim to be a replacement here. */
  /* Derived from the ROWS, with the API's list as a cross-check rather than as
     the only source. `errands` was read straight off d.errands, which made the
     page silent about an errand whenever the API predated this field — a
     browser holding a newer app.js against an older /api/auth would have gone
     back to telling somebody to replace a URL. The rows carry `state`, which
     is all this needs. */
  const errandsOf = (rows) => Object.keys(ERRAND_HEAD)
    .map((state) => ({ state, count: rows.filter((r) => r.state === state).length }))
    .filter((e) => e.count > 0);
  const errands = errandsOf(stopped);
  /* Every stopped row accounted for by ONE errand, not "there happens to be a
     single errand present".
     ─────────────────────────────────────────────────────────────────────────
     This required errands.length === 1, and production's own two rows on
     2026-09-07 are two DIFFERENT errands — Bolt unentitled and Yango blocked —
     so the page fell to the generic lead and told an operator to replace two
     credentials, neither of which can be replaced. That is the banner this
     whole change exists to fix, failing on the only case it was written for. */
  const covered = errands.reduce((a, e) => a + e.count, 0);
  const sole = errands.length === 1 && errands[0].count === stopped.length ? errands[0] : null;
  const nth = (n, state) => ERRAND_HEAD[state]?.[n === 1 ? 'one' : 'many'];
  const head = stopped.length
    ? (sole
      ? `${countOf(stopped.length, sole.noun || NOUN_OF[sole.state] || 'credential')} ${nth(stopped.length, sole.state)}`
      /* Every stopped row has an errand and there are several: name each one
         rather than leading with a verb that is wrong for all of them. */
      : covered === stopped.length
        ? `${countOf(stopped.length, 'surface')} ${stopped.length === 1 ? 'is' : 'are'} collecting `
          + `nothing, and ${stopped.length === 1 ? 'it is' : 'none of them is'} a credential to `
          + `replace — ${errands.map((e) => `${fmt(e.count)} ${ERRAND_PART[e.state]}`).join('; ')}`
        /* A genuine mix: some rows ARE dead credentials. The lead is true of
           those and each other errand names itself. */
        : `${countOf(stopped.length, 'credential')} stopped working — `
          + 'the surfaces behind ' + (stopped.length === 1 ? 'it is' : 'them are')
          + ' collecting nothing until ' + (stopped.length === 1 ? 'it is' : 'they are') + ' replaced'
          + (errands.length
            ? `; ${errands.map((e) => `${fmt(e.count)} ${ERRAND_PART[e.state]}`).join(', ')}`
            : ''))
    : risk.length
      ? `${countOf(risk.length, 'source')} ${risk.length === 1 ? 'has' : 'have'} not collected recently`
      /* Degraded only. The sentence leads with what is NOT wrong, because the
         thing this row is most likely to cause is a hunt for missing data
         that is already in the table. */
      : degraded.length
        ? `${countOf(degraded.length, 'feed')} ${degraded.length === 1 ? 'is' : 'are'} refused, and `
          + `the ${degraded.length === 1 ? 'channel behind it is' : 'channels behind them are'} `
          + 'still collecting — no bookings are missing'
        /* Pending only: counted by CREDENTIAL, because one saved cookie has a
           row per surface it feeds and "4 credentials" for one paste is a
           count the operator cannot reconcile with what they did. */
        : (() => {
          const n = new Set(pending.map((r) => r.credential)).size;
          return `${countOf(n, 'saved credential')} ${n === 1 ? 'has' : 'have'} not been tested yet — `
            + 'each surface tests it the next time it runs';
        })();

  const detailOf = (r) => (r.severity === 'stopped' || r.severity === 'pending'
    ? (r.detail || (r.severity === 'pending' ? 'saved, not tested yet' : 'the credential was refused'))
    /* A degraded row is COLLECTING. The at-risk sentence — "no completed
       run in Xh" — would be false on it, and the stall clock it quotes is
       the very clock that proved the channel alive. So it says what is
       refused and, in the same breath, that nothing is being lost. */
    : r.severity === 'degraded'
      ? `${r.detail || 'this feed is refused'} — the rest of this channel is still `
        + 'collecting, so no bookings are missing'
      : `no completed run in ${r.run_age_h}h, against a ${r.stall_limit_h}h expectation`);
  /* "never authenticated" is true of the CREDENTIAL and false about the
     channel, which is the whole confusion this row existed to cause. On a
     degraded row the useful clock is the one that shows it working. */
  const whenOf = (r) => (r.severity === 'degraded'
    ? (r.run_age_h != null ? `channel last collected ${Math.round(r.run_age_h)}h ago`
      : 'the channel is collecting')
    /* When it was SAVED, which is what the operator did and can check.
       "last worked 2h ago" would be about the value it replaced. */
    : r.severity === 'pending'
      ? (r.saved_at ? `saved ${savedWhen(r.saved_at)}` : 'waiting for the collector')
      : since(r));
  const listed = show.concat(degraded, pending);

  host.className = `authbanner ${tone}`;
  /* WHICH FEED IS DOWN AND SINCE WHEN, in one line (MASTER-PLAN stage 1). The
     bar led with "3 credentials stopped working — the surfaces behind them are
     collecting nothing until they are replaced", which names neither the feed
     nor what is missing. The sentence about what to DO about it is unchanged
     and opens the details, where the person who can fix it reads. */
  const byFeed = new Map();
  show.forEach((r) => {
    const f = byFeed.get(r.provider) || { provider: r.provider, fleets: new Set(), age: null };
    if (r.fleet_id && r.fleet_id !== '*') f.fleets.add(r.fleet_id);
    if (r.last_ok_age_h != null) f.age = f.age == null ? r.last_ok_age_h : Math.min(f.age, r.last_ok_age_h);
    byFeed.set(r.provider, f);
  });
  const sinceWhen = (h) => (h == null ? 'nothing received yet'
    : `no data since ${h < 24 ? timeStr(new Date(Date.now() - h * 3600e3)) : dayStr(new Date(Date.now() - h * 3600e3))}`);
  const downWords = [...byFeed.values()].map((f) => `${sourceLabel(f.provider)}${f.fleets.size === 1 ? ` (${sourceLabel([...f.fleets][0])})` : ''}: ${sinceWhen(f.age)}`);
  const missing = [...byFeed.values()].map((f) => FEED_BRINGS[f.provider]).filter(Boolean);
  const line = show.length ? `${downWords.join('; ')}.${missing.length ? ` Out of date: ${andList(missing)}.` : ''}` : head;
  /* A feed that is down for the whole fleet greys the panels that come from
     it alone (data-feed on the panel, arkiv.css "feed down"). One fleet's
     login failing does not: the other fleet's cars are still in them. */
  document.documentElement.dataset.feedDown = [...byFeed.values()].filter((f) => f.fleets.size !== 1).map((f) => f.provider).join(' ');
  /* THE SAME BANNER, ON A GRID, under the Arkiv shell (reskin STEP 4,
     plan §3 CREDENTIAL BANNER; the mockups' authbar.css). The rows, the
     severity, the errand sentence and every class above are unchanged; each
     row becomes four cells — who (with the channel's swatch beside the word,
     never a tint on it), the key with the SURFACE it feeds under it (on
     /api/auth all along, e.g. "fleet-integration getDrivers", and printed
     nowhere), what was said, and when — and a meta cell says when these
     verdicts were recorded and where they are fixed. "As of" is the latest
     checked_at among the rows shown, not the page's clock: the banner is
     about when the credentials were last looked at, and a clock reading the
     reader's own minute would claim a check nobody made. */
  const latest = listed.map((r) => r.checked_at).filter(Boolean).sort().pop();
  const rows = listed.map((r) => `<li><span class="ab-who">${swatch(r.provider)}`
      + `${esc(sourceLabel(r.provider))}${esc(fleetOf(r))}</span>`
      + `<span class="ab-key"><code>${esc(r.credential)}</code>`
      + `${r.surface ? `<small>${esc(r.surface)}</small>` : ''}</span>`
      + `<span class="ab-what">${esc(detailOf(r))}</span>`
      + `<span class="ab-when">${esc(whenOf(r))}</span></li>`).join('');
  const meta = `<div class="ab-meta">${latest ? `<span>as of ${esc(savedWhen(latest))} Dubai</span>` : ''}`
      + `<a href="#settings">Settings \u2192 credentials</a></div>`;
  /* FOLDED TO ONE LINE UNTIL ASKED (the operator, 2026-09-30: "show the red
     bar on every page but start minimised so that it doesn't take so much
     space. Once clicked, it opens up and shows details").
     ─────────────────────────────────────────────────────────────────────────
     With three Bolt and Yango rows the banner stood 200px tall above every
     page, every day, for faults only an admin can fix. It still shows on
     every page, in its own colour, with the whole errand sentence — the
     thing that says what kind of fault this is — and folds the rows, the
     "as of" and the link behind a native <details>, so the one line is a
     keyboard control with nothing to wire up.
     Every page starts folded. A banner opened on a page stays open while that
     page redraws — this runs on every refresh, and a panel that snapped shut
     under the reader's cursor would be worse than one that never opened. The
     state is remembered per route in memory only: the next page, or a
     reload, starts folded again. test/arkiv_shell.test.mjs §4. */
  const route = (location.hash || '#').split('?')[0];
  const open = bannerFold.route === route && bannerFold.open;
  host.innerHTML = `<details class="ab-fold"${open ? ' open' : ''}>`
    + `<summary class="ab-sum"><span class="ab-dot"></span>`
    + `<span class="ab-head">${esc(line)}</span>`
    + `<span class="ab-toggle"><span class="ab-show">Show details</span>`
    + `<span class="ab-hide">Hide details</span></span></summary>`
    + `<div class="ab-body"><div>${line === head ? '' : `<p class="ab-why">${esc(head)}.</p>`}<ul class="ab-list ab-detail">${rows}</ul></div>${meta}</div></details>`;
  host.querySelector('.ab-fold').addEventListener('toggle', (e) => {
    bannerFold = { route, open: e.target.open };
  });
}

/* The sidebar freshness block.
   ─────────────────────────────────────────────────────────────────────────
   Two things were wrong and they pointed the same way — everything always
   looked fresher and healthier than it was.

   "4 source(s) need attention" counted ROWS of /api/status, which carries one
   row per source per mode: four bad rows across two distinct sources read as
   four broken collectors. And "updated 11:25" was the newest finished_at across
   every row — which is always CABMAN's five-minute poll, so the timestamp said
   "a moment ago" on a morning when the Uber trip collector had not run since
   the previous night. The realtime feed is excluded from the headline and the
   oldest batch source is named beside it, because that is the number that
   decides whether the page in front of you is worth reading. */
const REALTIME_SOURCE = /cabman|live|track/i;
/* TODAY, IN ONE LINE, above the pages that are about the fleet (docs/MASTER-PLAN.md
   stage 1; the audit's second priority). It carried eight cells over two rows
   on every page — "gross revenue AED 29,209.80" beside "in fares AED
   29,209.80", kilometres, the time of the last booking — including pages where
   the question is one driver, one car or a form being filled in. Four figures
   say how the day is going: trips, Gross Revenue, Net Revenue, who is out.
   Everything it dropped is on the day's own page, one click away.

   Net Revenue is the Income Statement's own figure asked for today alone, so
   the strip cannot disagree with Finance; it is an estimate until Uber prices
   the day, and is marked as one. The phone's Today still shows the mixed-basis
   "Net earnings" under that name until its own rebuild (stage 6).

   Not shown where it answers nothing the reader asked (NO_STRIP): one driver,
   car, hotel, trip or journey, and every page that records or sets something
   up. Never a row of noughts: before the first booking lands the line says so
   with the minute it is speaking at. */
const NO_STRIP_SECTIONS = new Set(['Record', 'Records and set-up']);
const NO_STRIP = new Set(['driver', 'vehicle', 'property', 'trip', 'segment', 'performer', 'account', 'notfound']);
async function todayNow() {
  const host = $('#todayNow');
  if (!host) return;
  if (NO_STRIP.has(state.view) || NO_STRIP_SECTIONS.has(sectionOf(state.view, state.param))) { host.hidden = true; host.innerHTML = ''; return; }
  try {
    /* quiet: the strip is the shell's, not the page's. A role not shown
       today's bookings gets no strip (it hides below), and that refusal is not
       written into the page's own "not shown to your role" line. */
    const t = await todayLive({ quiet: true });
    const kept = t.started ? await keptShare(t.day, { quiet: true }) : null;
    const f = [];
    const fact = (label, value, why, cls = '') => { if (value != null) f.push(`<span class="tn-f${cls}"${why ? ` title="${esc(why)}"` : ''}><b>${esc(String(value))}</b> <span class="lb-l">${esc(label)}</span></span>`); };
    if (t.started) {
      fact(plural(t.completed, 'trip', 'trips'), fmt(t.completed), t.cancelled ? `${fmt(t.cancelled)} more were cancelled` : null);
      /* The estimate, its rounding and the word "estimated" all live in
         ./today.js, so this line and the phone cannot word it differently. */
      const tv = tripValue(t, fmt, sourceLabel);
      if (tv.amount != null) fact(tv.estimated ? 'Gross Revenue (est.)' : 'Gross Revenue', money(tv.amount), tv.sub);
      /* On the Gross beside it, never on the priced part alone (today.js
         keptShare says why). Nobody who may not see the statement sees it. */
      const net = netEstimate(tv.amount, kept);
      if (kept) fact('Net Revenue (est.)', net == null ? '\u2014' : money(net), net == null
        ? (tv.amount == null ? tv.sub : `Not estimated: ${kept.why}`)
        : `${pct(100 * kept.share)} of Gross Revenue: what the fleet kept from ${dayStr(kept.from)} to ${dayStr(kept.to)}, after each platform\u2019s commission and with tips and tolls`);
      if (t.drivers != null) fact(plural(t.drivers, 'active driver', 'active drivers'), fmt(t.drivers), `in ${fmt(t.vehicles)} cars`);
    } else f.push('<span class="tn-quiet">no booking has landed yet on any channel</span>');
    /* Whole fleet, every channel: /api/day takes a day and nothing else, so
       this cannot honour the chips above it and must not pretend to. */
    const lag = t.priced != null && t.bookings != null && t.priced < t.bookings;
    const notes = [`${allFleetsLabel()}, every channel: this line does not follow the filters above it.`,
      lag ? `${fmt(t.priced)} of ${fmt(t.bookings)} bookings are priced so far. ${FARES_LAG}` : null,
      t.projectionBasis ? `Gross Revenue is ${t.projectionBasis}.` : null, wiredNote(t, sourceLabel)].filter(Boolean);
    host.innerHTML = `<span class="tn-now"><span class="tn-dot" aria-hidden="true"></span>Whole fleet today, ${esc(t.asOf)}</span>`
      + `<span class="lb-figs">${f.join('')}</span>`
      + `<span class="tn-links"><a href="${href('day', t.day)}">the whole day \u2192</a><details class="lb-notes"><summary aria-label="${countOf(notes.length, 'note')} on these figures">\u24d8</summary><div class="lb-pop">`
      + notes.map((n) => `<p class="lb-note">${esc(n)}</p>`).join('') + '</div></details></span>';
    host.title = '';
    host.hidden = false;
  } catch {
    /* A band that cannot be built is removed, not left saying something
       wrong: every page below it is still correct. */
    host.hidden = true; host.innerHTML = '';
  }
}

async function freshness() {
  const host = $('#freshness');
  try {
    const s = await api('/api/status');
    const bad = [...new Set(s.filter((r) => r.status !== 'ok').map((r) => r.source))];
    const batch = s.filter((r) => r.finished_at && !REALTIME_SOURCE.test(r.source || ''));
    const newest = batch.map((r) => r.finished_at).sort().pop()
      || s.map((r) => r.finished_at).filter(Boolean).sort().pop();
    // The oldest source is the ceiling on how current any page can be.
    const perSource = new Map();
    batch.forEach((r) => {
      const cur = perSource.get(r.source);
      if (!cur || r.finished_at > cur) perSource.set(r.source, r.finished_at);
    });
    const oldest = [...perSource.entries()].sort((a, b) => (a[1] < b[1] ? -1 : 1))[0];
    const ageH = oldest ? (Date.now() - Date.parse(oldest[1])) / 3600e3 : null;
    /* Three lines in the rail; one line, in three parts, in the Arkiv shell's
       section row (reskin STEP 4), where a <br> would stack them into a block
       taller than the row and a bare join would run "23:04all sources
       healthy" together. Same parts, same words, same order; the old rail's
       markup is byte-for-byte what it was. */
    /* One phrase and one time, on the control bar's own line: how many sources
       are late is a link to which, and the oldest one is in its title. */
    const known = new Set(s.map((r) => r.source)).size;
    host.innerHTML = !newest ? 'awaiting first collection'
      : `<span class="fr-n">${bad.length ? `${fmt(bad.length)} of ${countOf(known, 'data source')} need${bad.length === 1 ? 's' : ''} attention` : 'every data source is collecting'}</span>`
        + `<span class="fr-sep" aria-hidden="true"> \u00b7 </span>updated ${timeStr(newest)} Dubai`;
    host.title = (bad.length ? `Not collecting: ${bad.map(sourceLabel).join(', ')}` : 'Every collector reported ok')
      + (oldest ? `. Oldest: ${sourceLabel(oldest[0])}, ${ageH < 1 ? `${Math.round(ageH * 60)} min` : `${Math.round(ageH)} h`} ago` : '');
  } catch { host.textContent = 'status unavailable'; }
}

/* A filter change rewrites the address rather than re-rendering in place, so
   the URL always describes what is on screen and the back button undoes it.
   `hashchange` does the render. */
/* One control, two kinds of window. A calendar period is prefixed `p:` in the
   option value so the two cannot be confused for one another — and choosing
   either CLEARS the other, because a page showing "this month" over a rolling
   thirty days would be labelled with a window it is not using. */
/* The range control opens a calendar rather than dropping a list.
   ─────────────────────────────────────────────────────────────────────────
   Three kinds of window, and picking any one of them CLEARS the other two —
   a page headed "August 2026" while showing the 3rd to the 19th is the whole
   class of bug this product exists to have removed. The clearing happens here,
   once, rather than inside the panel: the phone commits the same choice a
   different way, and a picker that knew which host it was in would be two
   pickers. */
let rangeOpen = null;
function closeRange() {
  if (!rangeOpen) return;
  rangeOpen.remove(); rangeOpen = null;
  $('#fRange').setAttribute('aria-expanded', 'false');
  document.removeEventListener('keydown', onRangeKey);
}
const onRangeKey = (e) => { if (e.key === 'Escape') closeRange(); };
$('#fRange').onclick = () => {
  if (rangeOpen) { closeRange(); return; }
  const btn = $('#fRange');
  const scrim = el('div', 'rp-scrim');
  const panel = rangePanel({
    onPick: (pick) => setFilter({
      period: pick.period || '',
      days: pick.days || state.days,
      from: pick.from || '', to: pick.to || '',
    }),
    close: () => closeRange(),
  });
  scrim.onclick = (e) => { if (e.target === scrim) closeRange(); };
  scrim.append(panel);
  document.body.append(scrim);
  rangeOpen = scrim;
  /* Anchored under the button and kept on screen: near the right edge of a
     narrow window the panel would otherwise open off it.

     Viewport coordinates, with no scroll offset added: the scrim is
     position:fixed, so it is the containing block for the panel inside it and
     `top` is already measured from the viewport. Adding scrollY put the panel
     one page-scroll below the button on any page that had been scrolled. */
  const r = btn.getBoundingClientRect();
  panel.style.top = `${Math.round(Math.min(r.bottom + 6, window.innerHeight - 40))}px`;
  const w = panel.offsetWidth;
  panel.style.left = `${Math.round(Math.max(12,
    Math.min(r.left, window.innerWidth - w - 12)))}px`;
  btn.setAttribute('aria-expanded', 'true');
  document.addEventListener('keydown', onRangeKey);
  panel.querySelector('button, input')?.focus();
};
$('#fGrain').onchange = (e) => setFilter({ grain: e.target.value });
$('#fPlatform').onchange = (e) => setFilter({ platform: e.target.value });
$('#fFleet').onchange = (e) => setFilter({ fleet: e.target.value });
$('#refreshBtn').onclick = (e) => {
  const b = e.currentTarget; b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin');
  render();
};

/* THE MONEY WORKBOOK — "download the combined money and bank payouts and cash
   on hand etc every detail, every platform as a downloadable excel file based
   on the range" (the operator, 2026-09-28). One button beside the dates, on
   the pages whose subject is money and on Drivers; on a driver's own page it
   is that driver's file. The file follows the dates and the fleet and
   platform chips exactly as the page does, through the same params().

   FETCHED, NOT NAVIGATED TO. A refusal (a range over a year, a role without
   cash) comes back as JSON with a reason; a plain link would open that JSON
   as a page and take the reader out of the product. So the file is fetched,
   saved from a blob, and a refusal is said in words beside the button. */
const XLSX_SECTIONS = new Set(['Finance', 'Record']);
function xlsxTarget() {
  const v = state.view;
  if (v === 'driver' && state.param) {
    const id = String(state.param);
    return { extra: /^p\d+$/i.test(id) ? { person: id } : { account: id }, label: 'Excel ⤓ this driver' };
  }
  /* Only beside a date range the reader can see and change: on a page that
     hides the range (Payouts, Reconciliation) the file would follow dates the
     page gives no way to choose. */
  /* THE TODAY WORKBOOK (the operator, 2026-10-02: "Make sure from the today
     dashboard an excel can be downloaded as well"). Today follows no range,
     so it is asked before the range test below, and the file is the page's:
     the target, the month day by day, yesterday's cars and drivers, the
     Action list and the strip (api/today_workbook.js). */
  /* The Month target page's own workbook — the month on screen, its days and
     every driver against their target — asked before the Today branch it
     would otherwise fall into. */
  if (v === 'month-target') return { url: monthWorkbookUrl(state.param), label: 'Excel ⤓ month', name: 'month-target.xlsx' };
  if (sectionOf(v, state.param) === 'Today') return { url: '/api/export/today.xlsx', label: 'Excel ⤓ today' };
  if (hidesRange(v)) return null;
  if (v === 'drivers' || XLSX_SECTIONS.has(sectionOf(v, state.param))) return { extra: {}, label: 'Excel ⤓' };
  return null;
}
function xlsxButton() {
  const b = $('#xlsxBtn');
  if (!b) return;
  const t = xlsxTarget();
  b.hidden = !t;
  if (t && !b.disabled) b.textContent = t.label;
  const m = $('#xlsxMsg');
  if (m && !t) { m.hidden = true; m.textContent = ''; }
}
$('#xlsxBtn').onclick = async () => {
  const t = xlsxTarget();
  if (!t) return;
  const b = $('#xlsxBtn');
  const m = $('#xlsxMsg');
  const say = (text) => { m.textContent = text; m.hidden = !text; };
  b.disabled = true; b.textContent = 'Preparing…'; say('');
  try {
    const r = await fetch(t.url || `/api/export/money.xlsx?${params(t.extra)}`, { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) {
      let why = '';
      try { why = (await r.json()).detail || ''; } catch { /* not json */ }
      say(why || `The file could not be made (HTTP ${r.status}).`);
      return;
    }
    const blob = await r.blob();
    const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || t.name || (t.url ? 'today.xlsx' : 'cash-and-money.xlsx');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch (e) {
    say(`The file could not be downloaded: ${e.message}`);
  } finally {
    b.disabled = false;
    b.textContent = t.label;
  }
};

/* Which clock, and which days. Every calendar key the API computes is Dubai's
   and every formatter here now renders in Dubai — but a reader in another zone
   has no way to know that from a bare "17:00", and the difference is the whole
   meaning of a peak-hour chart. Shown only when it could be misread, so it is
   silent for the people it does not concern. */
function tzNote() {
  const host = $('#tzNote');
  if (!host) return;
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  /* Under a calendar period the client does not compute the boundaries — the
     server's calendar does, so that "this month" is the same month here, in
     the export and in the reconciliation. Naming the period is therefore the
     honest tooltip; printing a rolling window's dates under it would state a
     window the page is not using. */
  host.title = state.period
    ? `${windowLabel()}, Dubai days`
    : `${windowDates().join(' → ')}, Dubai days`;
  host.textContent = local === TZ ? '' : 'Dubai time';
}
tzNote();
/* Three states, and the control says which one it is in.
   ─────────────────────────────────────────────────────────────────────────
   It read "◐ theme" whatever it was about to do, and it was one-way: once a
   choice was stored there was no path back to following the operating system,
   which is the setting most people actually want. It cycles system → light →
   dark → system, and the label names the state it is in now. */
const THEME_LABEL = { light: '☀ Light theme', dark: '☾ Dark theme', system: '◐ Auto theme' };
const THEME_NEXT = { system: 'light', light: 'dark', dark: 'system' };
function applyTheme(mode, { boot = false } = {}) {
  const r = document.documentElement;
  if (mode === 'system') { r.removeAttribute('data-theme'); store.set('theme', ''); }
  else { r.setAttribute('data-theme', mode); store.set('theme', mode); }
  const b = $('#themeBtn');
  if (b) {
    b.textContent = THEME_LABEL[mode];
    b.title = `Theme: ${mode === 'system' ? 'following your device' : mode}. `
      + `Click for ${THEME_NEXT[mode]}.`;
  }
  /* The browser's bar follows the paper this choice resolves to
     (themecolor.js; loaded on demand — test/lazy_pages.test.mjs keeps the
     first screen under 20 modules, and a bar colour is not a first-screen
     need: index.html's pre-paint script has already set a chosen theme's).
     At boot it is not loaded at all unless the bar is wrong (themeBarWrong,
     after the first render): for the default reader — Arkiv, following the
     device — the static metas already carry the paper for each scheme, and
     the browser switches them itself (integration, 2026-11-12: #overview
     fetched 23 modules against the test's 22). */
  if (!boot) import('./themecolor.js').then((m) => m.followThemeColor()).catch(() => { /* the static metas stand */ });
}
/* Does the bar the browser shows differ from the paper the page is drawn on?
   Read once the stylesheets are in (the first render waits for them): the
   Classic skin's linen, or a chosen theme the OS scheme does not match. */
const themeBarWrong = () => {
  try {
    const paper = String(getComputedStyle(document.documentElement).getPropertyValue('--paper')).trim().toLowerCase();
    const shown = [...document.querySelectorAll('meta[name="theme-color"]')]
      .find((m) => !m.media || matchMedia(m.media).matches)?.getAttribute('content')?.trim().toLowerCase();
    return Boolean(paper && shown && paper !== shown);
  } catch { return true; }
};
applyTheme(['light', 'dark'].includes(store.get('theme')) ? store.get('theme') : 'system', { boot: true });
$('#themeBtn').onclick = () => {
  const cur = document.documentElement.getAttribute('data-theme') || 'system';
  applyTheme(THEME_NEXT[cur] || 'system');
};

/* ── the full page ─────────────────────────────────────────────────────────
   A per-browser chrome preference, like the theme, and deliberately NOT part
   of the address: the same URL opened by two people must show the same page,
   or a link somebody sends is a link to a different thing. The one exception
   is ?zen=1/?zen=0, read in the pre-paint script in index.html — that is how a
   wall display or a screenshot run gets a clean shell without a human. */
const ZEN_KEY = 'fleet.zen';
function applyZen(on) {
  const r = document.documentElement;
  if (on) r.dataset.zen = '1'; else delete r.dataset.zen;
  try { localStorage.setItem(ZEN_KEY, on ? '1' : '0'); } catch { /* private window */ }
  const b = $('#zenBtn');
  if (b) {
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'Show the sidebar and header (Esc)' : 'Hide everything but the page (f)';
  }
  /* Leaflet holds its own idea of the container's size and will not reflow on
     its own, so a map inside a grid track whose width just changed stays the
     old width with grey tiles down one side. Fired after the transition rather
     than during it. */
  setTimeout(() => window.__fleetMap?.invalidateSize?.(), 260);
}
applyZen(document.documentElement.dataset.zen === '1');
$('#zenBtn').onclick = () => applyZen(document.documentElement.dataset.zen !== '1');
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  /* Every real input in the product is a place where `f` means the letter f —
     the driver search box and the map's day picker are both on pages this
     shortcut is most useful on. */
  const t = e.target;
  if (/^(input|textarea|select)$/i.test(t.tagName) || t.isContentEditable) return;
  if (e.key === 'f') { e.preventDefault(); applyZen(document.documentElement.dataset.zen !== '1'); }
  else if (e.key === 'Escape' && document.documentElement.dataset.zen === '1') applyZen(false);
});
/* Routes are `#<view>[/<param>[/<sub>]][?days=&platform=&fleet=]`.
   An unknown view falls back to the overview rather than rendering nothing. */
function applyRoute() {
  const r = parseHash();
  /* `notfound` is a state, not an address: V.notfound exists, so without this
     the `!!V[r.view]` test below would make #notfound a known destination and
     the panel would have no address to quote back. */
  const known = r.view !== 'notfound'
    && (VIEWS.some((v) => v.id === r.view) || !!V[r.view]);
  /* An EMPTY address lands on the ledger, not on the activity page. This is
     the whole point of the reshuffle: somebody opening the product with no
     address in mind should be looking at what earns.

     An address that was typed and not recognised is a different event, and it
     used to be indistinguishable from that landing: `known ? r.view : 'unit'`
     rendered Unit economics under the Unit economics title with no banner and
     nothing naming the address. Verified live on 2026-09-02: #hotels and
     #zzznotarealpage both drew the full Unit economics page — and so did
     `#unauthorized` typed with one hash too many, which is how a screenshot
     run in this very session came back titled "Unit economics". A stale or
     mistyped money link therefore landed a reader on a DIFFERENT money page
     showing a real figure as though they had arrived at the one they asked
     for. `notfound` keeps the address so the page can name it; the correct
     destination for #hotels, for the record, is #corporate. */
  state.view = known ? r.view : (r.view ? 'notfound' : LANDING);
  state.missing = known || !r.view ? null : location.hash.replace(/^#/, '');
  state.param = r.param; state.sub = r.sub;
  // The address is the authority. A link with no filter in it means the
  // defaults, not "whatever the last page happened to be showing" — otherwise
  // clicking a plain link would silently carry a 365-day window into a page
  // whose caption claims 30.
  applyWindow(r);
  const rng = $('#fRange'), plt = $('#fPlatform'), flt = $('#fFleet'), grn = $('#fGrain');
  /* A value the control does not offer must be VISIBLE, not blank. `?days=180`
     is accepted by the router and linked from the repo's own smoke list, and
     the select had no 180 option — so `rng.value = '180'` left selectedIndex at
     -1 and the control rendered empty above a page genuinely using six months.
     180 now has an option; anything else that ever slips through gets one made
     for it rather than silently showing nothing. */
  /* The control says what the page is showing, in the same words the header
     uses for it — a named month with its year, two dates, or a day count. */
  const rlab = $('#fRangeLabel');
  if (rlab) { rlab.textContent = windowLabel(); rng.title = `Date range — ${windowLabel()}`; }
  if (grn) grn.value = state.grain;
  if (plt) plt.value = state.platform;
  if (flt) flt.value = state.fleet;
}
applyRoute();
window.addEventListener('hashchange', () => { applyRoute(); render(); });
/* The page the address names, fetched now — while loadWho() below asks the
   server who is signed in — rather than after it (PAGE_OF). A failure here is
   its handler's to report. */
if (PAGE_OF[state.view]) fetchPage(PAGE_OF[state.view]).catch(() => { /* page() retries and says why */ });
/* The Arkiv boot sheet says what the wait is (motion.css §1): the code is in
   and running, so from here it is the server's answer. */
if (document.documentElement.dataset.boot === 'code') document.documentElement.dataset.boot = 'who';
/* The first render waits for the stylesheets, because the shell and the page
   contract are both TOKENS in them (shell.js whenStyled: a script-inserted
   module can run before a parser-inserted <link> has loaded). When every
   sheet is already in — the old skin, and nearly every load — this is a
   microtask. A sheet slower than the wait's cap renders the page without it,
   and again when it lands (the second argument). */
/* Who is signed in, before the first page is drawn: the nav, the landing page
   and every "not shown to your role" depend on it. One small request, in
   parallel with the stylesheets. A signed-in person's chosen look follows
   them to any browser; sign-in required and nobody signed in goes to /signin. */
/* THE WORKER'S WORD ON WHERE AN ANSWER CAME FROM, held until swreg.js is
   here to read it.
   ─────────────────────────────────────────────────────────────────────────
   sw.js tells the page each time it answers /api/ from its kept copy (an
   "fm-sw" message), and swreg.js turns that into the one line above #view
   saying the figures are not live. But swreg.js loads on demand, after the
   first render is under way, and a message nobody is listening for is
   dropped. Measured (the ARK review, 2026-11-12, the server unreachable, the
   worker's caches filled by two visits): a desktop opened from the cache
   painted #overview's kept figures with NO such line in 6 opens of 6, and
   #trips in 2 of 3 — the first page's answers had all come back before
   swreg.js was listening, so a week-old page read as live, the one thing
   the line exists to prevent. So the shell listens while it boots — the
   worker's messages are held by the browser until the document has
   finished parsing, which is after this module has run, so none is missed
   — keeps what arrives, and hands it over when swreg.js registers
   (registerWorker({ held })), which takes the listener away. */
const swHeld = (() => {
  const got = [];
  let sw = null;
  try { sw = navigator.serviceWorker || null; } catch { /* a browser that refuses workers */ }
  if (!sw) return () => got.splice(0);
  const keep = (ev) => { if (ev?.data?.type === 'fm-sw') got.push(ev); };
  sw.addEventListener('message', keep);
  return () => { sw.removeEventListener('message', keep); return got.splice(0); };
})();
installFetchGuard();
const whoReady = loadWho().then(() => {
  if (who.mode === 'enforced' && !who.signedIn) { toSignIn('required'); return false; }
  if (who.restricted) { toSignIn('setup'); return false; }
  /* The fleet control lists the fleets the server names (fleet.name, from what
     the platforms call each fleet), not the two index.html was written with. */
  const fsel = $('#fFleet');
  if (fsel && who.fleets?.length) {
    const cur = fsel.value;
    fsel.replaceChildren(new Option(allFleetsLabel(), ''), ...fleetList().map((f) => new Option(f.name, f.id)));
    fsel.value = cur;
  }
  /* The landing page, or a page this role cannot open: go to the first one it can. */
  if (gated() && !location.hash && !canOpenView(state.view)) { location.replace(`#${firstOpenView()}`); return false; }
  return true;
});
whoReady.then((go) => {
  if (!go) return;
  /* whenStyled resolves when the sheets are in; the first render is the
     .then — `first` settles when that page is drawn. */
  const first = whenStyled(4000, render).then(render);
  /* The chat assistant's button and window (agentchat.js), on <body> so it
     outlives every view. Mounted only once sign-in is settled. */
  mountAssistant();
  /* After the first page is drawn, and not before (integration, 2026-11-12):
     the bar colour, only if it is wrong (themeBarWrong above); and the
     service worker on the desktop build (swreg.js, HANDOFF §4.5), loaded on
     demand like themecolor.js, two seconds after the first render. Neither
     is first-screen work — an installed worker controls the page from the
     navigation, whenever register() is called, and what it says before then
     is held (swHeld above) — and fetching both while the page and its data
     load put #overview at 23 modules against test/lazy_pages.test.mjs's 22. */
  first.finally(() => {
    if (themeBarWrong()) import('./themecolor.js').then((m) => m.followThemeColor()).catch(() => { /* the static metas stand */ });
    setTimeout(() => {
      import('./swreg.js').then((m) => m.registerWorker({ held: swHeld })).catch(() => { /* no worker: the page works as before */ });
    }, 2000);
  });
});
/* The list alone: the map and a car's day keep their own place on the screen,
   and the map refreshes itself (rightnow.js). */
setInterval(() => { if (state.view === 'live' && !state.param) render(); }, 60000);
