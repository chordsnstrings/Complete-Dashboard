// Fleet Dashboard — a multipage app behind a hash router.
// Views live in this file; the per-driver detail pages live in driver.js, and
// everything shared between them (panels, tables, modals, routing, fetching)
// lives in ui.js and data.js so the two cannot drift apart.
import { barChart, gapBars, areaChart, donut, hbars, heatmap, scatter, stackedBar, fmt, empty, showTip, hideTip,
  drawnAs, isToday, markForm } from './charts.js';
import { channelKey, CHANNEL_ORDER } from './tokens.js';
import { $, el, esc, panel, loading, tableFrom, kpiRow, tabBar, pill, note, entity,
  dayStr, dateStr, dtStr, timeStr, hourStr, money, pct, custody, custodyAsOf,
  sourceLabel, sourceToken, tierLabel, plural, countOf, UBER_FARE, sentence, exportRow,
  verdict, dominantBar, foldRows, foldChildren, sourceLine, andList,
  markTallTables, kpiTile, kpiTiles, fitKpis, UBER_FARE_WHY,
  contract, glance, secHead, absenceBand, pageFoot, clearPageFoot, highlight, swatch, delta, notRepeated,
  glanceBand, bandTiles,
  SEG_SOURCES, SEG_SOURCE_LABEL, bySourceLine } from './ui.js';
import { dubaiDay, dubaiClock, TZ, TZ_LABEL } from './tz.js';
import { todayLive, todayLede, FARES_LAG, tripValue, moneyHalves, wiredNote } from './today.js';
import { state, api, params, q, qAll, qChan, href, parseHash, navigate, store, setFilter,
  windowDates, windowLabel, newRender, currentGen, alive, hidesRange, hidesChannel, hrefFilter,
  applyWindow, MONTH_SHORT, dayLabel, resetRetention, retentionNow } from './data.js';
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
import { fleetVerdict, shareOf } from './verdicts.js';
import { shellContract, buildShell, shellFrame, whenStyled } from './shell.js';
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
import { who, loadWho, gated, canOpenView, subjectOf, closedBlock, withheldBanner, resetWithheld,
  WithheldError, toSignIn, signOut, roleNames, post as accessPost, installFetchGuard,
  unlessWithheld, closingClass, VIEW_CAP, VIEW_CAP_WHY, fleetLabel, fleetList, fleetNames, allFleetsLabel } from './access.js';
import { COHORTS, membersOf } from './cohorts.js';
import { peopleCards, peopleResolved, namesLine } from './people.js';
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

/* Uber publishes these as fractions (0.79 against a 0.85 target), and the table
   rendered the raw number beside a column headed "Target". */
const pctOf = (v) => (v == null || !Number.isFinite(Number(v)) ? '—'
  : Number(v) <= 1 ? `${(Number(v) * 100).toFixed(1)}%` : fmt(v, 1));

/* Whether a published target is being missed. `flagged` is a JSON array of the
   drivers Uber named, so testing it for truthiness marked every row — empty
   array included — as below target. Cancellation is the one metric where LOWER
   is better, so the direction is read from the rule name. */
function missingTarget(r) {
  const org = Number(r.org_value), target = Number(r.target_value);
  if (!Number.isFinite(org) || !Number.isFinite(target)) return null;
  const lowerIsBetter = /cancel/i.test(String(r.rec_type || ''));
  return lowerIsBetter ? org > target : org < target;
}

/* A breakdown that quietly drops the rows a provider never labelled reads as a
   complete picture of a subset. Telematics trips carry no payment type at all,
   so the old donut was 80% "unknown" — and once that bucket was removed the
   chart became honest about the categories but silent about the coverage. This
   draws the labelled rows and states what is missing underneath. */
/* `as` passes straight to donut() (ruling 6: each donut is replaced on its
   own page, as its plan entry says). The old skin's #overview and #finance
   call this with no option and draw the ring as they always have. */
/* `atRide` (#finance under the page contract, plan §4): the bars are ink
   for the two routes settled AT the ride (card, wallet) and grey for every
   route where the money is somewhere else first, and each label carries
   what the route earned — or says no fare was reported, never AED 0.00 for
   a route nobody priced. The old skin passes neither and draws what it drew. */
function paymentDonut(host, detail, { as = 'ring', atRide = false } = {}) {
  host.innerHTML = '';
  const groups = (detail && detail.groups) || [];
  if (!groups.length) { empty(host, 'No trip in this range records how it was paid'); return; }
  /* Grouped by SETTLEMENT ROUTE, not by the processor's name. Charted raw this
     was a nineteen-slice donut whose largest slice was `braintree` — the name
     of a payment integration, sitting beside `zaakpay` and `kcp_pg` as if the
     three were different kinds of business, while `room-charge` and
     `posted-for-salary` (money somebody owes us) were folded away past the
     eighth slice. The classes are the same ones the Settlement page uses, so
     the two pages cannot disagree. */
  const CLASS = {
    cash: 'Cash', 'cash-driver': 'Cash', 'cash-supervisor': 'Cash',
    'pos-driver': 'Card', 'pos-supervisor': 'Card', braintree: 'Card', zaakpay: 'Card',
    kcp_pg: 'Card', card: 'Card', credit_card: 'Card',
    apple_pay: 'Wallet', google_pay: 'Wallet', paypal: 'Wallet', alipay2: 'Wallet',
    digital: 'Wallet', wallet: 'Wallet', cashless: 'Wallet',
    'room-charge': 'On account', 'hotel-charge': 'On account', company: 'On account',
    corporate: 'On account', invoice: 'On account',
    'posted-for-salary': 'Salary deduction', salary: 'Salary deduction',
    'foc-complimentary': 'Complimentary', foc: 'Complimentary', complimentary: 'Complimentary',
    offline: 'Settled off-platform', derivative: 'Adjustment',
  };
  const folded = new Map();
  groups.forEach((g) => {
    const k = CLASS[String(g.label || '').toLowerCase()] || 'Other';
    const cur = folded.get(k) || { label: k, n: 0, revenue: 0, priced: 0, labels: [] };
    cur.n += g.n; cur.revenue += Number(g.revenue) || 0; cur.priced += g.priced_n || 0;
    cur.labels.push(g.label);
    folded.set(k, cur);
  });
  const rows = [...folded.values()].sort((a, b) => b.n - a.n);
  /* Each class opens the tab that answers it. Every slice used to open the
     bare #settlement mix page, which is the one page the reader was already
     looking at a version of — the useful destinations are "where that cash
     currently sits" and "what is outstanding, and from whom". */
  const CLASS_TAB = {
    Cash: ['settlement', 'cash'], 'On account': ['settlement', 'receivables'],
    'Salary deduction': ['settlement', 'receivables'], Card: ['settlement'],
    Wallet: ['settlement'], Complimentary: ['corporate', 'leakage'],
  };
  donut(host, atRide ? rows.map((r) => ({ ...r, disp: `${r.label} · ${r.priced
    ? `${money(r.revenue)} over ${fmt(r.priced)} priced` : 'no fare reported'}` })) : rows, {
    as,
    ...(atRide ? { label: 'disp', colorFor: (d) => (['Card', 'Wallet'].includes(d.label) ? '--ink' : '--grey') } : {}),
    clickable: (d) => !!CLASS_TAB[d.label],
    onClick: (d) => { const t = CLASS_TAB[d.label]; if (t) location.hash = href(...t); },
  });
  const owed = rows.filter((r) => ['On account', 'Salary deduction'].includes(r.label));
  const cap = el('p', 'cap');
  cap.innerHTML = [
    detail.unlabelled_trips
      ? `${fmt(detail.unlabelled_trips)} of ${fmt(detail.total_trips)} trips record no payment type`
        + `${detail.unlabelled_platforms?.length ? ` (${esc(detail.unlabelled_platforms.map(sourceLabel).join(', '))})` : ''}`
        + ' and are left out rather than counted as cash.'
      : '',
    owed.length
      ? `${fmt(owed.reduce((a, r) => a + r.n, 0))} settled after the ride — `
        + `<a class="lnk" href="${href('settlement', 'receivables')}">what is outstanding, and from whom</a>.`
      : '',
    'Cash, on account and salary deduction each open their own page; card and wallet carry no exposure.',
  ].filter(Boolean).join(' ');
  host.append(cap);
}

/* ── the payout tree, drawn as a tree ─────────────────────────────────────
   A payout breakdown is nested: `net fare` is INSIDE `earnings`, `cash
   collected` is inside `payouts`, `toll` and `airport fee` are inside
   `refunds`. Charted as siblings, every amount appeared twice — "net fare
   34,199" beside "earnings 33,905", "cash collected −10,248" beside "payouts
   −10,248" — and the bars summed to roughly double the payout while looking
   like a decomposition of it. `parent` was carried into a title attribute and
   nowhere else.

   Roots are bars and total to the payout. Children are listed under the root
   they belong to, with their own share of it. Deductions keep their sign,
   because a clawback drawn as a magnitude is a credit. */
function componentTree(components) {
  const host = el('div');
  const agg = new Map();
  for (const c of components) {
    const key = `${c.parent || ''}|${c.category}`;
    const cur = agg.get(key)
      || { label: String(c.category).replace(/_/g, ' '), parent: c.parent || null,
        amount: 0, currency: c.currency, drivers: null, measured: false };
    /* AGGREGATED FROM A ZERO SEED, SO A CATEGORY NOBODY VALUED CAME OUT AT
       NOUGHT. Every contributing row carrying a null amount left `cur.amount`
       at its seed, and the category was then drawn as a zero-length bar and
       added into the "net to" caption below — a component that does not exist,
       presented as one that netted out. `measured` records whether ANY row
       behind this category carried a figure, which is the same shape the
       `drivers` line two below already uses for the same reason. */
    if (c.amount != null) { cur.amount += +c.amount || 0; cur.measured = true; }
    /* How many people a component covers. The endpoint aggregates to the fleet
       now, so this is the one thing the fold would otherwise destroy — and it
       is the difference between a deduction everybody carries and one that
       applies to three drivers. The max, not a sum, because the endpoint
       returns one row per component already. */
    if (c.drivers != null) cur.drivers = Math.max(cur.drivers ?? 0, +c.drivers || 0);
    agg.set(key, cur);
  }
  const all = [...agg.values()];
  const roots = all.filter((c) => !c.parent).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const kids = all.filter((c) => c.parent);
  /* Only the categories something actually valued reach a bar. An unmeasured
       category is named in words underneath instead, because a bar of zero
       length and a bar drawn from nothing are indistinguishable on screen and
       one of them is a claim. */
  const say = (list) => list.map((c) => c.label).join(', ');
  if (!roots.length) {
    /* Every row names a parent we were not given: chart them flat rather than
       drawing nothing, and say that the nesting is missing. */
    const kmeas = kids.filter((c) => c.measured);
    if (!kmeas.length) {
      host.append(note(`No top-level component was returned for this window, and not one of the `
        + `${countOf(kids.length, 'component')} that were carries an amount. Nothing is drawn: these `
        + 'are components the statements named without valuing, not components worth nothing.'));
      return host;
    }
    hbars(host, kmeas.map((c) => ({ label: `${c.parent} · ${c.label}`, n: c.amount })),
      { valueFmt: (v) => money(v),
        legend: [['--mk-fill', 'added to the payout'], ['--mk-neg', 'deducted (cash already taken, fees)']] });
    host.append(el('p', 'cap', 'No top-level component was returned for this window, so these are drawn '
      + 'flat. They are parts of a payout, not the payout.'
      + (kmeas.length < kids.length
        ? ` ${countOf(kids.length - kmeas.length, 'further component')} carries no amount at all and `
          + `${plural(kids.length - kmeas.length, 'is', 'are')} left off rather than drawn at nought.`
        : '')));
    return host;
  }
  const rmeas = roots.filter((c) => c.measured);
  if (!rmeas.length) {
    host.append(note(`The statements for this window name ${countOf(roots.length, 'top-level component')} `
      + `— ${say(roots)} — and put an amount on none of them. Nothing is charted, because a bar would `
      + 'be a length nobody measured, and there is no net to state over figures that were never taken.'));
    return host;
  }
  hbars(host, rmeas.map((c) => ({ label: c.label, n: c.amount })), {
    valueFmt: (v) => money(v),
    legend: [['--mk-fill', 'added to the payout'], ['--mk-neg', 'deducted (cash already taken, fees)']],
  });
  const net = rmeas.reduce((a, c) => a + c.amount, 0);
  host.append(el('p', 'cap',
    `The ${countOf(rmeas.length, 'top-level component')} above net to ${money(net)}. `
    + 'Everything below is inside one of them and is not added again.'
    + (rmeas.length < roots.length
      ? ` ${countOf(roots.length - rmeas.length, 'further top-level component')} — `
        + `${say(roots.filter((c) => !c.measured))} — ${plural(roots.length - rmeas.length, 'carries', 'carry')} `
        + 'no amount and is not drawn, so this net is over the components that were valued.'
      : '')));
  if (kids.length) {
    const byParent = new Map();
    kids.forEach((c) => {
      if (!byParent.has(c.parent)) byParent.set(c.parent, []);
      byParent.get(c.parent).push(c);
    });
    /* The parent may be a child itself.
       ───────────────────────────────────────────────────────────────────────
       This looked the parent up in `roots` alone, so a GRANDCHILD never found
       one and its share came out null. Uber's supplier tree is three deep —
       `little_fare` inside `fare` inside `your_earnings` — and `fare` is not a
       root, so on production 17 of the 31 rows on this table were blank,
       including the largest component the fleet has. Looked up across every
       component instead, at whatever depth it sits. */
    const byLabel = new Map();
    for (const c of [...roots, ...kids]) {
      /* Summed: one category can hang under two parents — Uber reports
         `taxes_earnings` inside both `earnings` and `your_earnings` — and
         last-write-wins would measure a share against half its denominator. */
      byLabel.set(c.label, (byLabel.get(c.label) || 0) + (c.amount || 0));
    }
    const rows = [];
    for (const [p, list] of byParent) {
      const parentAmt = byLabel.get(String(p).replace(/_/g, ' ')) ?? byLabel.get(p);
      /* THE HALF OF THE FIX THAT STOPPED AT THE CHART.
         ───────────────────────────────────────────────────────────────────
         `measured` was introduced above so an unmeasured category could be
         kept off the bars and named in words instead — and this table, built
         from the same objects eighty lines later, went on reading `c.amount`,
         which is seeded at 0 and left there when every contributing row
         carried a null. So one category was described two ways on one panel:
         "carries no amount and is not drawn" in the caption, and AED 0.00 in a
         column of measured amounts directly beneath it, with a share computed
         against its parent. Carried through as null here, the same way
         api/public/driver.js's children table already does it, with the same
         `absent:` sentence so the column prunes rather than printing dashes. */
      list.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).forEach((c) => {
        rows.push({ within: String(p).replace(/_/g, ' '), label: c.label,
          amount: c.measured ? c.amount : null,
          drivers: c.drivers,
          share: parentAmt && c.measured ? (c.amount / parentAmt) * 100 : null });
      });
    }
    host.append(tableFrom(rows, [
      { label: 'Within', key: 'within' },
      { label: 'Component', key: 'label' },
      // money() writes the sign now; this used to do it by hand.
      { label: 'Amount', key: 'amount', num: true,
        absent: 'the statements name these components and put an amount on none of them, so there is '
          + 'nothing to put in this column — they are components nobody valued, not components '
          + 'worth nothing',
        render: (r) => (r.amount == null ? '—' : money(r.amount, 'AED', 2)) },
      { label: 'Share of its parent', key: 'share', num: true,
        render: (r) => (r.share == null
          ? `<span class="ent-off" title="${r.amount == null
            ? 'this component carries no amount, so it has no share of anything'
            : 'the parent component was not returned for this window'}">—</span>`
          : pct(r.share, 1)) },
      /* A component everybody carries and one that applies to three drivers
         are different findings, and the amount alone cannot tell them apart. */
      { label: 'Drivers', key: 'drivers', num: true,
        absent: 'this window predates the per-component driver count',
        render: (r) => (r.drivers == null ? '—' : fmt(r.drivers)) },
    ], { compact: true, sortable: true, sortId: 'comp' }));

    /* The same explanation #revenue carries, because this is the same table.
       ─────────────────────────────────────────────────────────────────────
       Two pages render the payout breakdown and both print "net fare — 100.9%
       of its parent". Explaining it on one of them and not the other is how a
       reader concludes the OTHER page is the broken one. Measured here:
       earnings is AED 33,905.19 against children summing to 34,126.23, so a
       positive child exceeds a net parent and AED 221.04 is not itemised at
       all. */
    const gaps = [...byParent.entries()].map(([p, list]) => {
      const root = roots.find((r) => r.label === String(p).replace(/_/g, ' '));
      if (!root || !root.amount) return null;
      const diff = root.amount - list.reduce((a, c) => a + (Number(c.amount) || 0), 0);
      return Math.abs(diff) < 1 ? null : { name: String(p).replace(/_/g, ' '), diff };
    }).filter(Boolean);
    const anyOver = rows.some((r) => r.share != null && Math.abs(r.share) > 100);
    if (anyOver || gaps.length) {
      host.append(el('p', 'cap',
        (anyOver
          ? 'A share above 100% is not an error: a parent here is a NET of its children, so a '
            + 'positive component can exceed it once a negative sibling — a tax, a clawback — is '
            + 'taken off. '
          : '')
        + (gaps.length
          ? `${gaps.map((g) => `<b>${esc(g.name)}</b> is ${money(Math.abs(g.diff))} `
            + `${g.diff > 0 ? 'more' : 'less'} than the components listed under it`).join('; ')}. `
            + 'The platform reports the parent and the parts separately and does not itemise the '
            + 'difference, so the column will not add up to the row above it.'
          : '')));
    }
  }
  return host;
}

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
  { id: 'target', label: 'Target', ic: '◎', sec: 'Today', sub: 'The month, today and every hour — on target or not, live for everyone' },
  /* The operator, 2026-10-08: "next to target there should be a page for
     monthly view of the target, per day" — every day against its target on
     one chart, where the month lands at today's pace, and the 30 drivers
     furthest behind their share (./targetmonth.js). */
  { id: 'month-target', label: 'Month target', ic: '▦', sec: 'Today', sub: 'Every day of the month against its target, where the month lands, and the drivers behind' },
  { id: 'playbook', label: 'To-do list', ic: '☑', sec: 'Today', sub: 'Jobs to do this month to earn more, each with the sums behind it' },
  { id: 'overview', label: 'Fleet activity', ic: '◱', sec: 'Today', sub: 'How many trips the fleet ran, on which platforms, and how they ended' },
  { id: 'compare', label: 'Today vs yesterday', ic: '⧉', sec: 'Today', sub: 'Two days side by side, both counted up to the same Dubai minute' },
  /* The operator, 2026-11-16: "add flight details and flights actually
     landing, and how that impacts the airport trips" — landings at DXB and
     DWC from the OpenSky Network beside the fleet's airport pickups, hour by
     hour, and the relationship over a window (./airport.js, /api/airport). */
  { id: 'airport', label: 'Airport', ic: '✈', sec: 'Today', sub: 'Flights landing at DXB and DWC hour by hour, the fleet’s airport pickups, and how the two move together' },
  { id: 'analyst', label: 'Analyst', ic: '◑', sec: 'Today', sub: 'Claims the model made, checked against the database, with the numbers behind each' },
  { id: 'where', label: 'Where the money is', ic: '⊜', sec: 'Money', sub: 'Every dirham riders paid, and where it is now: the bank, the office, drivers, platforms and hotels' },
  { id: 'unit', label: 'Money per car and driver', ic: '◆', sec: 'Money', sub: 'What each car and driver earned per day, per km and per trip, including zero earners' },
  { id: 'revenue', label: 'Money by platform', ic: '◇', sec: 'Money', sub: 'What each platform reports about money, and which ones report nothing' },
  { id: 'corporate', label: 'Corporate & hotels', ic: '❖', sec: 'Money', sub: 'Hotel and company bookings, with the cost of each ride as well as its price' },
  /* The Income Statement, Finance's first page (REV1, docs/REVAMP-PLAN.md). */
  { id: 'income', label: 'Income Statement', ic: '≡', sec: 'Finance', sub: 'Gross Revenue to Net Revenue, Cost of Revenue and Gross Profit, by platform' },
  { id: 'finance', label: 'Money in and out', ic: '◈', sec: 'Finance', sub: 'Net Revenue, how riders paid, and every fee, bonus and adjustment on record' },
  /* The register the finance team asked for in as many words: "how much got
     into the account, which date, from the source exactly". Above Bank
     reconciliation because it is what reconciliation is done AGAINST. */
  { id: 'receipts', label: 'What landed, and when', ic: '⑉', sec: 'Finance', sub: 'Every figure a provider filed — the dates it covers, what it was for, and when it reached us' },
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
  { id: 'payouts', label: 'Payouts to the bank', ic: '⇛', sec: 'Finance', sub: 'Every transfer a platform actually made to the company account, on the date it arrived' },
  { id: 'reconcile', label: 'Bank reconciliation', ic: '⇌', sec: 'Finance', sub: 'For each month, what the platforms paid us against what their statements say they owed' },
  { id: 'settlement', label: 'Cash and unpaid', ic: '◫', sec: 'Finance', sub: 'Who pays for the ride, how much cash drivers hold, and what is still unpaid' },
  { id: 'provenance', label: 'Where each figure came from', ic: '⌗', sec: 'Finance',
    sub: 'Every API call that returned money, and whether the headline figure uses it' },
  { id: 'demand', label: 'Demand', ic: '◷', sec: 'Work', sub: 'When trips happen, by day, hour and weekday' },
  /* The record itself, browsable. Every other page here aggregates it; this
     one lists it, which is what an operator wants when they remember a job
     and not a statistic. */
  { id: 'trips', label: 'Every trip', ic: '≣', sec: 'Work', sub: 'One row per booking, searchable' },
  /* The other half of the market, and the only page in the product that
     measures supply. It sits beside Demand because it is the same axes with
     the other series on them. */
  { id: 'supply', label: 'Idle hours', ic: '◑', sec: 'Work', sub: 'When and where cars are online with nobody in them' },
  { id: 'platforms', label: 'Platforms', ic: '◨', sec: 'Work', sub: 'How Uber, Yango and Bolt compare on share, car tier and jobs accepted' },
  { id: 'corridors', label: 'Popular routes', ic: '⇄', sec: 'Work', sub: 'Which pickup areas feed which drop-off areas' },
  { id: 'drivers', label: 'Drivers', ic: '◧', sec: 'People', sub: 'Trips, quality and platform activity for every driver' },
  { id: 'online-hours', label: 'Online by hour', ic: '◷', sec: 'People', sub: 'How many Uber drivers were online in each hour of any day kept, and who — the hours are stored, so the days Uber has forgotten are still here' },
  { id: 'online-time', label: 'Online time', ic: '◔', sec: 'People', sub: 'When each driver came online on Uber — or, where Uber has no timeline for them, when they were first given a job on another channel — against the time you expect them to start' },
  { id: 'cancellations', label: 'Cancellations', ic: '⊘', sec: 'People', sub: 'Every driver with a cancelled booking, and whether they or the rider called it off' },
  { id: 'roster', label: 'Driver roster', ic: '☰', sec: 'People', sub: 'Every driver on the books on each platform, and who is earning nothing' },
  { id: 'top-performers', label: 'Top performers', ic: '▲', sec: 'People', sub: 'The best drivers of the last complete week, and what they did differently' },
  { id: 'low-performers', label: 'Low performers', ic: '▼', sec: 'People', sub: 'Everyone below their target over a period, day by day, and whether they are getting better' },
  /* Beneath the two ranking pages because it is the question they cannot
     answer. They rank a week; this one measures each driver against their OWN
     record, so a steadily excellent driver never appears on it and one in the
     middle who has quietly halved does. */
  { id: 'performance', label: 'Better or worse', ic: '◲', sec: 'People', sub: 'Every active driver ranked on jobs and on gross revenue separately, and who is doing something different from what they usually do' },
  { id: 'retention', label: 'Joiners & leavers', ic: '⇅', sec: 'People', sub: 'Whether the driver count fell because people left or because nobody joined' },
  { id: 'compliance', label: 'Compliance', ic: '❑', sec: 'People', sub: 'Driver licences and vehicle papers, and when each one expires' },
  /* Beside Compliance, because it is where most of that page's documents now
     come from: the operator's HR export is the only source for passport,
     Emirates ID, visa and RTA-permit expiry, and HR's licence date leads. */
  { id: 'driver-category', label: 'Driver category', ic: '⌸', sec: 'People', sub: 'Who each driver is to the company — Company (New, Commissioned, Fixed Salary), Investor or Cancelled — set by HR or Operations, every change kept with its date and who made it' },
  { id: 'hr-roster', label: 'HR roster', ic: '⊟', sec: 'People', sub: 'The HR system’s driver export — every person’s passport, Emirates ID, licence, visa and RTA permit expiry, and the upload that brings a new export in' },
  /* Because the fold is now partly a RULE, and a rule that joins two humans
     has to be readable by the person who knows them. Under People rather than
     under Sources: it is a claim about who somebody is, not about a feed. */
  /* The texts drivers are sent on their own — the 05:00 cash reminder and
     the request to register a trip — and every one held back, with why.
     Under People: each row is a message to a person. */
  { id: 'messages', label: 'Driver messages', ic: '✉', sec: 'People', sub: 'Every text sent to a driver — the 05:00 cash reminder and the request to register a trip — and every one held back, with the reason' },
  { id: 'identity', label: 'One person, two records', ic: '⧉', sec: 'People', sub: 'Records the roster proves belong to the same driver, and the evidence for each' },
  /* Beside it, because it is the other half of the same subject: that page
     shows what a rule PROVED, this one asks about what it cannot. */
  { id: 'import-sheet', label: 'Bring a sheet in', ic: '⇪', sec: 'Money', sub: 'History from a spreadsheet — read on this machine, matched against the roster locally, and written only against people a person chose' },
  { id: 'opening', label: 'Starting balances', ic: '⊙', sec: 'Money', sub: 'What each driver was holding on the day it was counted — the one figure this ledger cannot derive, and the one that turns an exposure from not-measurable into a number' },
  { id: 'salary', label: 'Salary', ic: '⊞', sec: 'Money', sub: 'One entry per driver per month, all in — what payroll decided, recorded here rather than derived' },
  { id: 'advances', label: 'Advances', ic: '⊕', sec: 'Money', sub: 'What each driver owes against what they generate, the line they are kept within, and the form that records a new advance, a repayment or a deduction' },
  { id: 'charging', label: 'Charging', ic: '⚡', sec: 'Money', sub: 'PowerDrive\u2019s wallets and every car\u2019s charging, day by day \u2014 and the charging advances recorded by hand, which no meter checks' },
  { id: 'policy', label: 'The lending line', ic: '⊨', sec: 'Money', sub: 'The percentage of what a driver generates that this fleet keeps their obligations within — stored and effective-dated rather than compiled in, with every line it has ever had and who moved it' },
  { id: 'deposits', label: 'Cash handed in', ic: '⇩', sec: 'Money', sub: 'Record a driver handing cash back, and see who is carrying the most — the leg that turns cash in hand from a guess into a balance' },
  { id: 'same-person', label: 'Same person?', ic: '⩸', sec: 'People', sub: 'Pairs whose names look like one driver, waiting for somebody to confirm or deny it — a phone or an email merges on its own and never appears here' },
  { id: 'vehicles', label: 'Vehicles', ic: '▤', sec: 'Fleet', sub: 'How much each car is used, and how much money it brings in' },
  { id: 'unauthorized', label: 'Unauthorized trips', ic: '⚠', sec: 'Fleet', sub: 'Trips where the seat sensor saw a rider but no platform has a booking' },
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
  { id: 'segments', label: 'All unauthorized trips', ic: '≣', sec: 'Fleet', sub: 'Every unexplained journey in the fleet, with who the evidence can name beside it, how firmly, and how many cannot be narrowed to one person' },
  { id: 'safety', label: 'Safety', ic: '△', sec: 'Fleet', sub: 'Harsh braking, speeding and sharp turns from the car trackers, plus tracker faults' },
  { id: 'live', label: 'Live fleet', ic: '◉', sec: 'Fleet', sub: 'Live vehicle positions, refreshed by CABMAN every 5 minutes' },
  /* Asked for as "a tab on fleet with the vehicles numbers active on uber but
     not receiving any seat sensor or FMS data and which one's receiving". One
     row per car Uber lists as active, green or red per feed, and who to ring.
     Every rule behind it is in api/feed_routes.js. */
  { id: 'feeds', label: 'Seat sensor & FMS', ic: '◌', sec: 'Fleet', sub: 'Which cars active on Uber are sending seat-sensor and FMS data, and which are not, with each driver and their phone' },
  { id: 'map', label: 'Map & replay', ic: '◍', sec: 'Fleet', sub: 'Where every vehicle is now, and where it went on any given day' },
  { id: 'causes', label: 'Why trips changed', ic: '◔', sec: 'Work', sub: 'When trips changed sharply, and whether supply or demand moved with it' },
  { id: 'forecast', label: 'Forecast', ic: '◠', sec: 'Work', sub: 'Expected trips for next month, day by day, and how uncertain each day is' },
  { id: 'optimise', label: 'Cut waiting time', ic: '◎', sec: 'Work', sub: 'Which online hours sell, and where drivers wait for the next job' },
  { id: 'capacity', label: 'Rota gaps', ic: '◫', sec: 'Work', sub: 'Which hours next month need more drivers than the rota covers today' },
  { id: 'insights', label: 'Action list', ic: '✦', sec: 'Work', sub: 'What needs doing, ranked by what it costs to ignore' },
  { id: 'sources', label: 'Data sources', ic: '⛁', sec: 'Sources', sub: 'Whether each source is still collecting, and how far back it goes' },
  { id: 'coverage', label: 'Collection gaps', ic: '▦', sec: 'Sources', sub: 'Which days each source collected, and which days are missing' },
  { id: 'providers', label: 'What each API offers', ic: '⌗', sec: 'Sources', sub: 'Every field each source sends, and the ones we do not store yet' },
  { id: 'settings', label: 'Settings', ic: '⚙', sec: 'Set up', sub: 'Credentials and collection schedule' },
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
/* MONEY AND FINANCE ARE TWO QUESTIONS, and one strip of seven tabs was hiding
   the second of them.
   ─────────────────────────────────────────────────────────────────────────
   Nothing was deleted when the rail went to six rows — all thirty-six pages
   are still reachable, and test/routes.test.mjs proves it. What went was the
   ability to FIND them: seven pages sat under Money, and "Paid vs owed" and
   "Cash and unpaid" are not things a reader looks for under a heading about
   what each car earns. A tab strip that long reads as a list to skim rather
   than a set of places to go.

   The split is by the question each page answers, not by whether it has money
   in it. Money is operations — what the fleet EARNED, per car, per driver, per
   channel — and it is read to decide who to roster and which car to move.
   Finance is the books: what was invoiced against what arrived, what is still
   owed, what cash a driver is holding, and where each figure came from. It is
   read to close a month.

   That second set is also the one this fleet will forecast from, which is the
   other reason it wants a place of its own rather than four tabs deep in a
   strip about utilisation. */
const SECTIONS = [
  { id: 'Today', ic: '◉', to: 'target' },
  { id: 'Money', ic: '◆', to: 'where' },
  { id: 'Finance', ic: '⑆', to: 'income' },
  { id: 'Work', ic: '◱', to: 'demand' },
  { id: 'People', ic: '◧', to: 'drivers' },
  { id: 'Fleet', ic: '▤', to: 'vehicles' },
  { id: 'Sources', ic: '⛁', to: 'sources' },
];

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
  driver: 'People', performer: 'People', cohort: 'People', watchlist: 'People',
  vehicle: 'Fleet', segments: 'Fleet', segment: 'Fleet',
  property: 'Money',
  day: 'Work', slot: 'Work', trip: 'Work',
  action: 'Today',
};
/* A cohort is reached from six different pages, so its key says where it came
   from and the rail follows it home rather than guessing. */
const COHORT_SECTION = { unit: 'Money', settlement: 'Finance', tiers: 'Work',
  vehicles: 'Fleet', safety: 'Fleet', roster: 'People', retention: 'People' };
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
  const items = VIEWS.filter((v) => v.sec === here && canOpenView(v.id));
  if (!here || items.length < 2) { host.innerHTML = ''; host.hidden = true; return; }
  host.hidden = false;
  const lit = items.some((v) => v.id === state.view)
    ? state.view
    /* A detail page keeps its own page lit: #driver/<id> is a page WITHIN
       Drivers, and the strip should say so rather than lighting nothing. */
    : (DRILL_PAGE[state.view] || null);
  host.innerHTML = `<div class="tabs">${items.map((v) =>
    `<a class="${v.id === lit ? 'on' : ''}" href="${href(v.id)}" title="${esc(v.sub || v.label)}">`
    + `<span class="ic">${v.ic}</span>${esc(v.label)}</a>`).join('')}</div>`;
}
/* Which page inside the section a drill-down belongs to. Only for lighting the
   strip — the section itself comes from sectionOf, which covers more keys. */
const DRILL_PAGE = { driver: 'drivers', performer: 'top-performers', watchlist: 'low-performers', vehicle: 'vehicles',
  property: 'corporate', day: 'demand', slot: 'demand', trip: 'trips',
  segments: 'unauthorized', segment: 'unauthorized', action: 'insights' };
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
    crumb.innerHTML = `<a href="${href('vehicles')}">Vehicles</a><span>/</span><b>${esc(detail?.name || state.param || '')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'action') {
    $('#viewTitle').textContent = detail?.title || 'Finding';
    $('#viewSub').textContent = 'One finding, its evidence, and what to do about it';
    crumb.innerHTML = `<a href="${href('insights')}">Action list</a><span>/</span><b>${esc(state.param || '')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'day') {
    const label = /^\d{4}-\d{2}-\d{2}$/.test(state.param || '')
      ? new Date(`${state.param}T12:00:00Z`).toLocaleDateString(undefined,
        { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ })
      : 'Day';
    $('#viewTitle').textContent = label;
    $('#viewSub').textContent = 'Every source that saw this day — including whether each one was collecting';
    crumb.innerHTML = `<a href="${href('demand')}">Demand</a><span>/</span><b>${esc(state.param || '')}</b>`;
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
      + `Top performers</a><span>/</span>`
      + `<b>${esc(detail?.name || state.param || '')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'watchlist') {
    /* A saved list from Low performers, followed (./lowperf.js). Its name is
       only known once the list is read. */
    $('#viewTitle').textContent = detail?.name || 'Watch lists';
    $('#viewSub').textContent = state.param
      ? 'The people saved below target on a day, followed from then on — each against everyone else'
      : 'Lists saved from Low performers, each followed from the day it was saved';
    crumb.innerHTML = `<a href="${href('low-performers')}">Low performers</a><span>/</span>`
      + `<b>${esc(state.param ? (detail?.name || '') : 'Watch lists')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'compare') {
    /* The default is today against yesterday, but the page takes any two days,
       and a header that still said "Today vs yesterday" over a comparison of
       the 3rd and the 10th would be a lie in the largest type on the screen. */
    const named = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '')
      ? new Date(`${v}T12:00:00Z`).toLocaleDateString(undefined,
        { day: 'numeric', month: 'long', timeZone: TZ })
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
    crumb.innerHTML = `<a href="${href('demand')}">Demand</a><span>/</span><b>${
      esc(named ? `${DOW_LONG[dow]} ${hourStr(hour)}` : state.param || '')}</b>`;
    crumb.style.display = 'flex';
  } else if (state.view === 'segments' || state.view === 'segment') {
    /* THE THREE LABELS FOLLOW WHAT THE ADDRESS NOW MEANS.
       ─────────────────────────────────────────────────────────────────────
       This branch was written when #segments meant verdict=all, and it was not
       updated when the bare address became the fleet-wide unauthorized list.
       The rail row registered above calls it "All unauthorized trips"; the h1
       said "Occupancy segments", the sub-line said "Every interval the seat
       sensor called occupied, and how each one resolved", and the breadcrumb
       tail said "all segments" — three labels describing a different page from
       the one on screen, over a body that says "Showing every unexplained
       journey". The breadcrumb was also the only thing in the product calling
       a ten-row unauthorized list "all segments". */
    const one = state.view === 'segment';
    const everything = state.param === 'verdict' && state.sub === 'all';
    $('#viewTitle').textContent = one ? (state.param || 'Occupancy segment')
      : everything ? 'Occupancy segments' : 'All unauthorized trips';
    $('#viewSub').textContent = one
      ? 'One interval the seat sensor called occupied, and everything around it'
      : everything
        ? 'Every interval the seat sensor called occupied, and how each one resolved'
        : 'Every journey the seat sensor recorded that no booking explains, and who the '
          + 'evidence names — every name on it an inference, with the rule that produced it';
    crumb.innerHTML = `<a href="${href('unauthorized')}">Unauthorized trips</a><span>/</span>`
      + `<b>${esc(one ? state.param || ''
        : [state.param, state.sub].filter(Boolean).join(' ') || 'unauthorized')}</b>`;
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
    crumb.innerHTML = `<a href="${href('corporate', 'properties')}">Corporate &amp; hotels</a><span>/</span><b>${esc(detail?.name || state.param || '')}</b>`;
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
    $('#viewTitle').textContent = v.label; $('#viewSub').textContent = v.sub;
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
  'hr-roster': './hrroster.js',
  'import-sheet': './importsheet.js',
  'low-performers': './lowperf.js',
  'month-target': './targetmonth.js',
  'online-hours': './onlinehours.js',
  'online-time': './onlinetime.js',
  'same-person': './sameperson.js',
  'top-performers': './performers.js',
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
  driver: './driver.js',
  drivers: './driver.js',
  feeds: './feeds.js',
  forecast: './forecast.js',
  identity: './identity.js',
  messages: './messages.js',
  opening: './opening.js',
  optimise: './optimise.js',
  payouts: './payouts.js',
  performance: './performance.js',
  performer: './performers.js',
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
  segment: './segments.js',
  segments: './segments.js',
  settlement: './settlement.js',
  slot: './slot.js',
  supply: './supply.js',
  target: './targetpage.js',
  trip: './trip.js',
  trips: './trips.js',
  unauthorized: './segments.js',
  unit: './economics.js',
  vehicle: './vehicle.js',
  vehicles: './vehicle.js',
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
     what gets #hotels to the page that holds the hotel channel. */
  const needle = typed.toLowerCase();
  const near = needle.length >= 3
    ? VIEWS.filter((v) => v.id.includes(needle) || needle.includes(v.id)
      || v.label.toLowerCase().includes(needle)).slice(0, 4)
    : [];
  const p = el('div', 'panel');
  /* Under the page contract (plan §4 #notfound) the notice is ink, not the
     error note: a missing page is an absence, not a worse number, so it
     wears no red. The sentence, the closest destinations and the fallback
     link are the same in both skins. */
  p.innerHTML = `<div class="${contract() ? 'note' : 'note err'}"><b>#${esc(typed || '')}</b> is not a page in this `
    + 'product, so there is nothing below to read. Nothing has been filtered out and no figure '
    + 'here has been withheld — the address simply does not name a destination.</div>'
    + (near.length
      ? `<p class="cap">Closest ${near.length === 1 ? 'destination' : 'destinations'}: `
        + near.map((v) => `<a class="ent" href="${href(v.id)}">${esc(v.label)}</a>`).join(' · ')
        + '</p>'
      : '')
    + `<p class="cap">Or start at <a class="ent" href="${href('unit')}">Money per car and driver</a>, `
    + 'or pick a page from the list on the left.</p>';
  root.append(p);
};

/* The set behind a number. Reached from a tile or a verdict, never from the
   nav: it is a drill-down, and it only means anything with a key. */
V.cohort = async (root) => (await page('cohort')).renderCohort(root, state.param);

/* Two orders of one page, until the operator flips the default skin.
   ─────────────────────────────────────────────────────────────────────────
   Reskin STEP 3 pilots the page contract here (docs/UI-REDESIGN-PLAN.md §4,
   #overview, with the review's corrections and the operator's rulings): 00 at
   a glance, the hero chart, the supporting marks, the † band, the footer.
   Production keeps today's page until the flip, so which one is built is
   asked of the TOKEN each skin declares (ui.js contract()), the way the
   charts ask their form — never of the skin attribute. The figures come from
   the same helpers in both: the tiles (overviewTiles), the verdict
   (overviewVerdict) and the Top drivers table (topDrivers). */
V.overview = async (root) => (contract() ? overviewContract(root) : overviewClassic(root));

async function overviewClassic(root) {
  /* The verdict goes in FIRST, before anything it summarises, and is filled
     once the figures land. This page opened with six unlabelled tiles and
     three charts and never said what it found — a reader did the interpreting
     themselves on the product's front door. */
  const vHost = el('div'); root.append(vHost);
  const kpiHost = el('div', 'kpis'); root.append(kpiHost);
  const g1 = el('div', 'grid g23'); root.append(g1);
  /* The title has to follow the grain. Left as "Trips per day" over weekly
     bars it is not a stale label, it is a wrong one: a reader takes the bar
     height for a daily figure and it is seven days of work. */
  const GRAIN_WORD = { day: 'day', week: 'week', month: 'month' };
  /* On `auto` the SERVER chooses, so the title cannot be written from the
     client's state — it is filled in below from what the response actually
     came back bucketed at. Anything else labels weekly bars "per day" on
     exactly the setting most readers leave it on. */
  let per = GRAIN_WORD[state.grain] || 'day';
  const trend = panel(`Trips per ${per}`,
    'Bookings only. Telematics journeys are drawn behind them in grey — the same physical trips, seen '
    + `by the trackers. A ${per} nobody collected is ${drawnAs('absent')}, not zero.`
    + (per === 'day' ? ' Click a bar to open that day.' : ''));
  g1.append(trend.panel);
  const mix = panel('Platform share',
    'Bookings by channel. Telematics rows are excluded: they are the same journeys, and adding them '
    + 'made this ring total four times the Trips figure above.');
  g1.append(mix.panel);
  const g2 = el('div', 'grid g3'); root.append(g2);
  const prod = panel('Product mix', 'Which service tiers the fleet runs'); g2.append(prod.panel);
  const pay = panel('How fares settle',
    'Grouped by settlement route rather than by the processor\'s name — click for the detail.');
  g2.append(pay.panel);
  const out = panel('Trip outcome',
    'Every platform’s own status word folded to the outcome it means — Bolt’s '
    + '"finished" and Uber’s "completed" are one thing, and three spellings of cancelled are another.');
  g2.append(out.panel);
  const lead = panel('Top drivers', 'Click for detail'); root.append(lead.panel);
  [kpiHost, trend.body, mix.body, prod.body, pay.body, out.body, lead.body].forEach(loading);

  const [k, daily, byPlat, byProd, payDetail, byStatus, drivers, cmp, inc] = await Promise.all([
    q('/api/kpis'), q('/api/trips/daily'), q('/api/mix', { by: 'platform' }), q('/api/mix'),
    q('/api/mix/detail', { by: 'payment' }), q('/api/mix', { by: 'status' }), leaderboardOrWhy(q('/api/drivers/leaderboard')),
    /* Only when a calendar period is selected. A rolling window compared
       against the rolling window before it is two overlapping spans and the
       "change" is mostly the overlap — the comparison is meaningful for
       "August against the same span of July" and misleading for "the last 30
       days against the 30 before". So it is fetched where it means something
       and absent where it does not. */
    state.period ? q('/api/compare/period').catch(() => null) : Promise.resolve(null),
    /* NET REVENUE, FROM THE ONE SOURCE (REV1, docs/REVAMP-PLAN.md): the
       Income Statement's figure, which is Where the money is's. The names
       are api/public/terms.js's, written out because this file may not
       import another module on the first screen (test/lazy_pages.test.mjs). */
    q('/api/finance/income-statement').catch((e) => ({ failed: String(e.message || e) })),
  ]);

  kpiHost.innerHTML = overviewTiles(k, inc).map(kpiTile).join('');

  verdict(vHost, overviewVerdict(k, daily, byPlat, cmp, inc));

  /* What the response actually IS, which on `auto` the client did not choose.
     A bucketed row carries its own grain; a daily one does not. */
  per = GRAIN_WORD[daily[0]?.grain] || per;
  trend.panel.querySelector('h3').textContent = `Trips per ${per}`;
  gapBars(trend.body, daily, { x: 'd', y: 'trips', label: 'bookings', secondary: 'telematics_journeys',
    gapLabel: `nothing was collected in this ${per}`,
    /* A day is an address; a week is not — #day takes one date, and handing it
       the Monday of a bucket would open one seventh of what the bar showed.
       So the drill-through is offered only at the grain it is true at. */
    onClick: per === 'day' ? (d) => { location.hash = href('day', dayKey(d.d)); } : null });
  /* The slice carries which platform it is, and the click threw it away —
     every slice opened the same unfiltered #platforms. */
  /* Both of these charted the endpoint's raw label — a donut legend reading
     "uber · hotel · yango" and bars reading "uber: Electric", "uber: UberX" —
     which are the only places on this page a channel is not written the way
     the product writes it everywhere else. The raw value is kept on the row so
     the click still filters by it. */
  /* Each slice in its channel's own colour — Uber's near-black, Bolt's green,
     Yango's red — so the ring is read before its legend is. `key` holds the
     raw platform, which is what the token map is keyed on; a channel with no
     colour of its own falls through to the categorical palette. */
  const mixForm = donut(mix.body, byPlat.map((r) => ({ ...r, key: r.label, label: sourceLabel(r.label) })),
    { colorFor: (d) => sourceToken(d.key),
      aria: 'Bookings by channel',
      onClick: (d) => setFilter({ platform: d.key ?? d.label, view: 'platforms', param: null, sub: null }) });
  /* donut() says which form it drew: under the Arkiv skin a ring whose
     slices could not be told apart is drawn as bars (charts.js ringDistinct),
     and "click a slice" under bars is an instruction nobody can follow. */
  mix.body.append(el('p', 'cap', `Click a ${mixForm === 'ring' ? 'slice' : 'row'} to filter the dashboard to that channel and open it.`));
  hbars(prod.body, byProd.slice(0, 6).map((r) => {
    const [plat, tier] = String(r.label || '').split(/:\s*/);
    return { ...r, plat, label: tier ? `${sourceLabel(plat)} · ${tierLabel(tier)}` : sourceLabel(r.label) };
  }), { signed: false, colorFor: (d) => sourceToken(d.plat) });
  paymentDonut(pay.body, payDetail);
  /* Folded to OUTCOMES before charting. Charted raw, `completed` and
     `complete` were two slices of the same thing and three spellings of
     cancelled were three more — then `.slice(0, 5)` dropped whatever fell off
     the end and stackedBar renormalised the rest to 100%, so the shares were
     over a subset while reading as the whole. */
  const OUTCOME = [
    [/^(completed?|finished|complete|delivered|dropped_?off)$/i, 'Completed'],
    [/cancel|no_?show|did_?not_show|reject|no_?response|expired|declin/i, 'Did not complete'],
  ];
  const outcomeOf = (s) => (OUTCOME.find(([re]) => re.test(String(s || '')))?.[1]) || 'Other / not reported';
  const folded = new Map();
  byStatus.forEach((r) => {
    const k = outcomeOf(r.label);
    const cur = folded.get(k) || { label: k, n: 0, raw: [] };
    cur.n += r.n; cur.raw.push(`${r.label} ${fmt(r.n)}`); folded.set(k, cur);
  });
  const outRows = [...folded.values()].sort((a, b) => b.n - a.n);
  stackedBar(out.body, outRows);
  out.body.append(el('p', 'cap', outRows.map((r) => `${esc(r.label)}: ${esc(r.raw.join(', '))}`).join(' · ')
    || 'No platform in this window reports how a trip ended.'));
  topDrivers(lead.body, drivers);
}

/* ── #overview under the page contract (reskin STEP 3, the pilot) ─────────
   docs/UI-REDESIGN-PLAN.md §4 "overview", with the review's corrections and
   the operator's rulings (§1). In SPEC §1's order:

     00  AT A GLANCE — the verdict as the page's statement (ruling 7: its
         figure is not repeated as a tile), then all seven tiles with Trips
         as the hero, each with a delta and a sparkline where the data has
         one, and the one caption that says what the deltas are measured on.
     01  Bookings per day/week — the hero chart, in INK: the bookings span
         every channel, and Uber's blue on them would claim the rest are
         Uber's. Telematics journeys are an FMS-identity step line with a
         direct label. The caption carries the day count, the total, the mean
         per complete day, today so far and the busiest day (the one label
         on the hero chart that takes the highlight).
     02  Cancellations a day — complete days only: a part-day is not a day.
     03  Which channel the work came through — ranked bars in each channel's
         identity (ruling 6: this page's donut becomes bars), click-to-filter
         kept.
     04  How every booking ended — the /api/kpis buckets the Completion tile
         and #cancellations use, in ink (outcomes are not channels), with
         every provider's raw status word kept under it.
     05  What the fleet drove — every tier, not six of eighteen, the tail
         folded into a sentence that counts it.
     06  How fares settle — ranked ink bars, the same routes and links.
     07  Top drivers — the same table, a swatch beside each channel's name.
     †   What this page does not know — four cells, live figures, true reasons.

   NOT BUILT, by ruling 5: "AED per km per tier" (the plan's §06). Uber's
   fares arrive from a weekly walk of its payments report and cover some weeks
   of some tiers; a per-tier rate cannot say "priced n of N" yet.

   Everything a figure is computed from is the same fetch the old skin makes,
   and the tiles, the verdict and the table come from the same helpers, so
   the two orders of this page cannot disagree about a number. */
/* Short enough to stand beside a bar at 390px; "unsaid" is the Completion
   tile's own word for a cancellation nobody attributed. */
const OUT_BUCKETS = [
  ['Completed', 'completed_trips'], ['Rider cancelled', 'cancelled_by_rider'],
  ['Driver cancelled', 'cancelled_by_driver'], ['Offer not taken', 'declined_offers'],
  ['Cancelled, unsaid', 'cancelled_unsaid'], ['Other outcome', 'other_outcome'],
  ['No outcome filed', 'no_outcome'],
];
/* "9–31 Aug", "25 Aug – 23 Sep", or both years when they differ: the span a
   delta is measured against, short enough to sit in the delta slot. */
const spanLabel = (a, b) => {
  const A = dayLabel(a).split(' '), B = dayLabel(b).split(' ');
  if (A.length < 3 || B.length < 3) return `${dayLabel(a)} – ${dayLabel(b)}`;
  if (A[2] !== B[2]) return `${A.join(' ')} – ${B.join(' ')}`;
  return A[1] === B[1] ? `${A[0]}–${B[0]} ${B[1]}` : `${A[0]} ${A[1]} – ${B[0]} ${B[1]}`;
};
async function chargingYesterday(host, gen) {
  const y = dubaiDay(new Date(Date.now() - 864e5));
  let d;
  try { d = await qAll('/api/charging/car-days', { from: y, to: y }); } catch (e) {
    if (gen !== currentGen()) return;
    host.innerHTML = '';
    host.append(note(e?.name === 'WithheldError' ? `Charging is not shown to your role: ${e.message}` : `Charging could not be read: ${e.message}`,
      e?.name === 'WithheldError' ? null : 'bad'));
    return;
  }
  if (gen !== currentGen()) return;
  host.innerHTML = '';
  if (d?.why) { host.append(note(d.why, 'warn')); return; }
  const t = d?.totals;
  if (!t) { host.append(note('Charging could not be read: the answer was not the shape this page reads.', 'bad')); return; }
  host.append(kpiRow([
    { label: `Cars charged, ${y}`, value: fmt(t.cars_charged), sub: `${fmt(t.charges)} charges, ${fmt(t.kwh)} kWh` },
    { label: 'Worked, no PowerDrive charge', value: fmt(t.cars_worked_never_charged),
      sub: `of ${fmt(t.cars_worked)} cars that took bookings \u2014 charged elsewhere, or by a driver whose wallet is not linked` },
    { label: 'Under 20% at plug-in', value: t.soc_known ? fmt(t.soc_low) : '\u2014',
      sub: t.soc_known ? `of ${fmt(t.soc_known)} ${t.soc_known === 1 ? 'charge' : 'charges'} with a battery reading` : 'no charge carried a battery reading' },
    { label: 'On no car', value: t.off_car == null ? '\u2014' : fmt(t.off_car),
      /* Every reason with its count, so they add up to the figure (on
         production, 15 read "6 by a customer linked to none of our drivers"
         while 8 more were waiting to be put on cars). */
      sub: t.off_car_reasons ? [
        t.off_car_reasons.no_link ? `${fmt(t.off_car_reasons.no_link)} by a customer linked to none of our drivers` : null,
        t.off_car_reasons.no_trip ? `${fmt(t.off_car_reasons.no_trip)} by a driver who drove no car within 12 hours` : null,
        t.off_car_reasons.not_yet ? `${fmt(t.off_car_reasons.not_yet)} not yet worked out` : null,
      ].filter(Boolean).join(', ') : '' },
  ]));
  const go = el('p', 'cap');
  go.innerHTML = `<a href="${href('charging')}">Every car\u2019s charging, day by day \u203a</a>`;
  host.append(go);
}

async function overviewContract(root) {
  const gen = currentGen();
  const GRAIN_WORD = { day: 'day', week: 'week', month: 'month' };
  let per = GRAIN_WORD[state.grain] || 'day';
  /* One channel chosen: its marks may wear its identity. Otherwise every
     series here spans channels and is drawn in ink (plan §3 "Charts"). */
  const ch = state.platform ? channelKey(state.platform) : null;
  const ink = ch ? `--c-${ch}` : '--ink';

  const band = el('section', 'cband');
  const head = secHead('00', 'At a glance', windowLabel());
  const vHost = el('div');
  const tiles = el('div');
  const gcap = el('p', 'cap');
  band.append(head, vHost, tiles, gcap);
  root.append(band);
  /* YESTERDAY'S CHARGING, a way into the per-car-per-day tracking from the
     page the day starts on (the operator, 2026-12-14). A fixed day, not the
     window, so the panel names it; read from the Charging page's own route
     and drawn on its own, so a refusal or a failure costs this panel only. */
  const chg = panel('Charging yesterday \u2014 PowerDrive', null, 'ov-charging'); root.append(chg.panel);
  loading(chg.body);
  chargingYesterday(chg.body, gen);
  const trend = panel(`Bookings per ${per}`, null, 'ov-trend'); root.append(trend.panel);
  const canc = panel(`Cancellations a ${per}`, null, 'ov-cancel'); root.append(canc.panel);
  const g1 = el('div', 'grid g2'); root.append(g1);
  const mix = panel('Which channel the work came through',
    'Bookings by channel. Telematics journeys are not bookings — they are the same trips seen by the '
    + 'trackers — so they are not counted here. Click a bar to filter the dashboard to that channel and open it.',
    'ov-channel');
  const out = panel('How every booking ended',
    'The same buckets the Completion tile and Cancellations count, from one set of expressions, so '
    + 'none of them can disagree.', 'ov-outcome');
  g1.append(mix.panel, out.panel);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const prod = panel('What the fleet drove', 'Bookings by service tier, every tier the channels filed.',
    'ov-tiers');
  const pay = panel('How fares settle',
    'Grouped by settlement route rather than by the processor\'s name — click for the detail.', 'ov-settle');
  g2.append(prod.panel, pay.panel);
  const lead = panel('Top drivers', 'Click for detail', 'ov-drivers'); root.append(lead.panel);
  const absHost = el('div'); root.append(absHost);
  [tiles, trend.body, canc.body, mix.body, out.body, prod.body, pay.body, lead.body].forEach((b) => loading(b));

  /* The comparison, where the page makes one: a calendar period, and no
     channel filter — /api/compare/period sums driver_day, one row per PERSON
     per day across every channel, and answers a channel filter with a 400
     that says so (api/server.js). Asked only where it can answer. */
  const wantCmp = !!state.period && !state.platform;
  const [k, daily, byPlat, byProd, payDetail, byStatus, drivers, cmp, inc] = await Promise.all([
    q('/api/kpis'), q('/api/trips/daily'), q('/api/mix', { by: 'platform' }), q('/api/mix'),
    q('/api/mix/detail', { by: 'payment' }), q('/api/mix', { by: 'status' }), leaderboardOrWhy(q('/api/drivers/leaderboard')),
    wantCmp ? q('/api/compare/period').catch(() => ({ failed: true })) : Promise.resolve(null),
    /* NET REVENUE, FROM THE ONE SOURCE (REV1, docs/REVAMP-PLAN.md): the
       Income Statement's figure, which is Where the money is's. The names
       are api/public/terms.js's, written out because this file may not
       import another module on the first screen (test/lazy_pages.test.mjs). */
    q('/api/finance/income-statement').catch((e) => ({ failed: String(e.message || e) })),
  ]);
  /* The reader may have left while the nine answers were in flight. Every
     write below targets nodes of THIS render — and the colophon at the end
     targets the shell's #pageFoot, which the next page owns — so nothing is
     drawn for a render that is no longer current (the reskin review's
     finding 1; pageFoot() refuses a detached host as a second guard). */
  if (!alive(gen)) return;

  per = GRAIN_WORD[daily[0]?.grain] || per;
  const pers = per === 'day' ? 'days' : `${per}s`;
  const last = daily[daily.length - 1];
  const live = last && !last.uncollected && isToday(last.d);
  if (live) head.querySelector('.sechd-note').textContent = `${windowLabel()} · today still filling`;
  /* Complete buckets: not today (still filling), not a bucket the window
     clips (a part-week), and an uncollected one is a GAP (null), never 0. */
  const complete = daily.filter((d, i) => !(i === daily.length - 1 && live)
    && !(d.partial === true && +d.days > 0 && +d.days < +d.of_days));
  const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const series = (key) => complete.map((d) => (d.uncollected ? null : num(d[key])));

  /* ── the deltas, and the true reason when there is none ──────────────── */
  const why = !state.period
    ? 'not compared: this page sets a calendar period against the same span before it, and this window is not one'
    : state.platform
      ? 'not compared: the comparison is counted per driver-day, and a driver-day spans every channel — clear the channel filter'
      : !cmp || cmp.failed ? 'not compared: the comparison did not load' : null;
  const of = cmp?.previous ? `against ${spanLabel(cmp.previous.from, cmp.previous.to)}` : '';
  /* Which side is empty decides the reason. The endpoint answers null when
     EITHER side carries no figure (api/server.js /api/compare/period), and
     this used to blame the previous span every time — so a window whose own
     figure was missing read "‹previous span› holds nothing to compare
     against", a reason that is not the true one (reskin review, finding 6). */
  const prevLabel = cmp?.previous ? spanLabel(cmp.previous.from, cmp.previous.to) : 'the span before';
  const emptySide = (a, b, noun) => (a == null
    ? `not compared: this window holds no ${noun} to compare`
    : b == null ? `not compared: ${prevLabel} holds no ${noun} to compare against`
      : 'not compared: the span before holds zero, and a change against zero is not a percentage');
  const dl = (key, extra = {}) => {
    if (why) return { value: null, na: why };
    const v = cmp.change_pct?.[key];
    return v == null
      ? { value: null, na: emptySide(num(cmp.now?.[key]), num(cmp.before?.[key]), 'figure') }
      : { value: v, unit: '%', of, ...extra };
  };
  const rate = (s) => (num(s?.trips) ? (num(s.completed) / num(s.trips)) * 100 : null);
  const completionDelta = why ? { value: null, na: why }
    : rate(cmp.now) == null || rate(cmp.before) == null
      ? { value: null, na: emptySide(rate(cmp.now), rate(cmp.before), 'bookings') }
      : { value: rate(cmp.now) - rate(cmp.before), unit: 'points', of, d: 2 };

  /* ── 00 · the statement, then the tiles ──────────────────────────────── */
  verdict(vHost, overviewVerdict(k, daily, byPlat, cmp, inc));
  answer(root, 'overview', { k, daily, byPlat, cmp });
  const base = Object.fromEntries(overviewTiles(k, inc).map((t) => [t.label, t]));
  const trips = { ...base.Trips, hero: true, channel: ch, hl: ch || 'ink', spark: series('trips'), delta: dl('trips') };
  /* Telematics journeys are the trackers', not a channel's: under a channel
     filter the endpoint answers 0, which is a filter, not a count. */
  if (state.platform && ch !== 'fms') {
    trips.sub = `${fmt(k.drivers)} drivers · telematics journeys are not a channel's, so the channel filter leaves them out`;
  } else if (k.telematics_journeys == null) {
    trips.sub = `${fmt(k.drivers)} drivers · the trackers reported no journey count`;
  }
  const distance = k.km == null
    ? { ...base.Distance, na: 'no booking in this range carries a distance', sub: null }
    : { ...base.Distance, spark: series('km'), delta: dl('km') };
  const value = k.revenue == null || !k.priced_trips
    ? { ...base['Gross Revenue'], na: 'no booking in this range carries a price', sub: null }
    : { ...base['Gross Revenue'], spark: series('revenue'), delta: dl('fares') };
  /* Net Revenue, not the mixed-basis "Net earnings" (Uber after its fee
     beside Bolt, Yango and the hotel before theirs). No delta: the compare
     endpoint's money change is on the mixed basis, and a delta of another
     basis beside this figure would be a reason that is not the true one. */
  const moneyIn = inc?.net_revenue == null
    ? { ...base['Net Revenue'], na: base['Net Revenue'].sub, sub: null }
    : { ...base['Net Revenue'], spark: 'No daily line here: the Income Statement is over the dates chosen.' };
  const completion = k.completed_trips == null
    ? { ...base.Completion, na: 'no channel in this range reports how its bookings ended', sub: null }
    : { ...base.Completion, spark: series('completed'), delta: completionDelta };
  /* A channel's swatch on every tile the channel filter narrows; not on
     Safety alerts, which come from the tracker and no filter touches. */
  glance(tiles, [trips, distance, value, moneyIn, completion, base.Vehicles,
    { ...base['Safety alerts'], channel: null }]
    .map((t) => ({ ...t, channel: 'channel' in t ? t.channel : ch })));
  gcap.innerHTML = [
    why ? '' : `Each change sets ${esc(windowLabel().toLowerCase())} against ${esc(spanLabel(cmp.previous.from, cmp.previous.to))}, `
      + 'the same number of days immediately before, summed from the per-driver day table (driver_day) — '
      + `<b>${fmt(cmp.now?.trips)}</b> bookings there against the <b>${fmt(k.trips)}</b> the tiles count from the booking table, `
      + 'so read a change as a direction and a size, not as the difference between two tiles.'
      /* Not driver_day alone where an Uber week is open (CAL-R3, review):
         /api/compare/period now moves Net earnings onto the tile's own basis
         for those days, and a caption saying every change is summed from
         driver_day would be untrue of exactly that one. */
      + (cmp.now?.open_week_delta != null || cmp.before?.open_week_delta != null
        ? ' The money change counts the days of the Uber week not yet filed as the statement does — '
          + 'each day’s own fares less Uber’s measured commission — rather than as driver_day’s share of a partial statement.'
        : '')
      /* …and where driver_day already holds the trips for those days
         (CAL-M1b): the change is then on driver_day's own basis, which is
         not the tile's, and the caption says which. */
      + (cmp.now?.open_week_trip_days || cmp.before?.open_week_trip_days
        ? ' The money change counts the days of the Uber week not yet filed as driver_day does — '
          + 'each trip’s own fare less Uber’s fee on it — while the tile values the same days at Uber’s '
          + 'measured commission, so the two are close but not the same figure.'
        : ''),
    complete.length
      ? `Each line is ${complete.length} complete ${complete.length === 1 ? per : pers}${live ? '; today is left out, still filling' : ''}.`
      : '',
  ].filter(Boolean).join(' ');

  /* ── 01 · the hero chart ─────────────────────────────────────────────── */
  trend.panel.querySelector('h3').textContent = `Bookings per ${per}`;
  const journeys = !(state.platform && ch !== 'fms');
  gapBars(trend.body, daily, { x: 'd', y: 'trips', label: 'bookings', color: ink,
    ...(journeys ? { secondary: 'telematics_journeys', secondaryLabel: 'telematics journeys (FMS)',
      secondaryLine: { color: '--c-fms', label: 'FMS journeys' } } : {}),
    gapLabel: `nothing was collected in this ${per}`,
    aria: `Bookings per ${per}`,
    onClick: per === 'day' ? (d) => { location.hash = href('day', dayKey(d.d)); } : null });
  const tcap = el('p', 'cap');
  tcap.textContent = [
    `Bookings in ${ch ? `${sourceLabel(ch)}'s colour` : 'ink'}, every channel${ch ? '' : ' together'}.`,
    journeys ? 'The line is the trackers\' telematics journeys (FMS), the same trips seen from the car.' : '',
    `A ${per} nobody collected is ${drawnAs('absent')}, not zero.`,
    per === 'day' ? 'Click a bar to open that day.' : '',
  ].filter(Boolean).join(' ');
  trend.panel.insertBefore(tcap, trend.body);
  const measured = complete.filter((d) => !d.uncollected && num(d.trips) != null);
  if (measured.length) {
    const top = measured.reduce((a, d) => (num(d.trips) > num(a.trips) ? d : a));
    const mean = measured.reduce((a, d) => a + num(d.trips), 0) / measured.length;
    const stats = el('p', 'cap ov-stats');
    stats.innerHTML = [
      `${fmt(daily.length)} ${daily.length === 1 ? per : pers}`,
      `<b>${fmt(k.trips)}</b> bookings`,
      `mean <b>${fmt(mean, 1)}</b> per complete ${per}`,
      live ? `today so far <b>${fmt(last.trips)}</b>` : '',
      `busiest ${per} <b class="ov-top">${fmt(top.trips)}</b> on ${esc(dayLabel(dayKey(top.d)))}`,
    ].filter(Boolean).join(' · ');
    trend.body.append(stats);
    highlight(stats.querySelector('.ov-top'), ch || 'ink');
  }

  /* ── 02 · cancellations, complete days only ──────────────────────────── */
  canc.panel.querySelector('h3').textContent = `Cancellations a ${per}`;
  const cRows = complete.map((d) => ({ d: d.d, cancelled: d.uncollected ? null : num(d.cancelled) }));
  if (cRows.filter((r) => r.cancelled != null).length < 2) {
    empty(canc.body, `Fewer than two complete ${pers} in this window${live ? ' — today is still filling, and a part-day is not a day' : ''}.`);
  } else {
    areaChart(canc.body, cRows, { x: 'd', y: 'cancelled', color: ink, aria: `Cancellations a ${per}` });
    const cN = complete.reduce((a, d) => a + (d.uncollected ? 0 : num(d.cancelled) || 0), 0);
    const tN = complete.reduce((a, d) => a + (d.uncollected ? 0 : num(d.trips) || 0), 0);
    canc.body.append(el('p', 'cap', esc(`${fmt(cN)} cancelled of ${fmt(tN)} bookings over ${fmt(cRows.length)} complete `
      + `${cRows.length === 1 ? per : pers}${tN ? ` (${(cN / tN * 100).toFixed(1)}%)` : ''}.`
      + (live ? ' Today is left out: a part-day rate is not a day rate.' : ''))));
  }

  /* ── 03 · which channel ──────────────────────────────────────────────── */
  donut(mix.body, byPlat.map((r) => ({ ...r, key: r.label, label: sourceLabel(r.label) })),
    { as: 'bars', colorFor: (d) => sourceToken(d.key), aria: 'Bookings by channel',
      onClick: (d) => setFilter({ platform: d.key ?? d.label, view: 'platforms', param: null, sub: null }) });

  /* ── 04 · how every booking ended ────────────────────────────────────── */
  const buckets = OUT_BUCKETS.map(([label, key]) => ({ label, key, n: num(k[key]) }));
  const filed = buckets.filter((b) => b.n != null && b.n > 0);
  const none = buckets.filter((b) => b.n === 0).map((b) => b.label.toLowerCase());
  const unsplit = buckets.filter((b) => b.n == null).map((b) => b.label.toLowerCase());
  const counted = filed.reduce((a, b) => a + b.n, 0);
  if (!filed.length) empty(out.body, 'No channel in this range reports how its bookings ended.');
  else {
    hbars(out.body, filed, { signed: false, shareOf: (d) => (k.trips ? `${(d.n / k.trips * 100).toFixed(1)}%` : null) });
    out.body.append(el('p', 'cap', esc([
      counted === num(k.trips) ? `All ${fmt(k.trips)} bookings accounted for.`
        : `${fmt(counted)} of ${fmt(k.trips)} bookings fall in these buckets.`,
      none.length ? `None filed as ${andList(none)}.` : '',
      unsplit.length ? `Not reported: ${andList(unsplit)}.` : '',
    ].filter(Boolean).join(' '))));
  }
  const RAW = [
    [/^(completed?|finished|complete|delivered|dropped_?off)$/i, 'Completed'],
    [/cancel|no_?show|did_?not_show|reject|no_?response|expired|declin/i, 'Did not complete'],
  ];
  const rawOf = (s) => (RAW.find(([re]) => re.test(String(s || '')))?.[1]) || 'Other / not reported';
  const rawBy = new Map();
  (byStatus || []).forEach((r) => {
    const b = rawOf(r.label);
    if (!rawBy.has(b)) rawBy.set(b, []);
    rawBy.get(b).push(`${r.label} ${fmt(r.n)}`);
  });
  out.body.append(el('p', 'cap', rawBy.size
    ? `Every provider's own word: ${[...rawBy.entries()].map(([b, w]) => `${esc(b)}: ${esc(w.join(', '))}`).join(' · ')}`
    : 'No platform in this window reports how a trip ended.'));

  /* ── 05 · what the fleet drove: every tier ───────────────────────────── */
  const SHOW = 12;
  const tierRows = byProd.map((r) => {
    const [plat, tier] = String(r.label || '').split(/:\s*/);
    return { ...r, plat, label: tier ? `${sourceLabel(plat)} · ${tierLabel(tier)}` : sourceLabel(r.label) };
  });
  hbars(prod.body, tierRows.slice(0, SHOW), { signed: false, colorFor: (d) => sourceToken(d.plat) });
  const rest = tierRows.slice(SHOW);
  prod.body.append(el('p', 'cap', esc(`${fmt(tierRows.reduce((a, r) => a + (num(r.n) || 0), 0))} bookings over `
    + `${fmt(tierRows.length)} ${tierRows.length === 1 ? 'tier' : 'tiers'}`
    + (rest.length ? `; ${fmt(rest.length)} more ${rest.length === 1 ? 'tier' : 'tiers'}, `
      + `${fmt(rest.reduce((a, r) => a + (num(r.n) || 0), 0))} bookings, are not drawn: `
      + `${rest.map((r) => `${r.label} ${fmt(r.n)}`).join(', ')}.` : '.'))));

  /* ── 06 · how fares settle ───────────────────────────────────────────── */
  paymentDonut(pay.body, payDetail, { as: 'bars' });

  /* ── 07 · top drivers ────────────────────────────────────────────────── */
  topDrivers(lead.body, drivers, { swatches: true });

  /* ── † what this page does not know ──────────────────────────────────── */
  const v = fleetVerdict({ kpis: k, daily, byPlatform: byPlat });
  const noKm = num(k.trips) != null && num(k.trips_with_distance) != null ? num(k.trips) - num(k.trips_with_distance) : null;
  const unpriced = num(k.trips) != null && num(k.priced_trips) != null ? num(k.trips) - num(k.priced_trips) : null;
  absenceBand(absHost, [
    { label: 'Bookings not yet priced', fig: unpriced == null ? null : fmt(unpriced), hl: true,
      none: 'Not counted',
      why: unpriced == null ? 'The kpis answer carries no priced count for this window.'
        : `${fmt(k.priced_trips)} of ${fmt(k.trips)} bookings carry a price, and Gross Revenue is over those alone. `
          + `${UBER_FARE_WHY}, so the newest Uber bookings are priced only after it; a booking cancelled `
          + 'without a fee has no price to carry.' },
    { label: 'Bookings carrying no distance', fig: noKm == null ? null : fmt(noKm), none: 'Not counted',
      why: noKm == null ? 'The kpis answer carries no count of bookings with a distance.'
        : `The channel filed these bookings with no distance on them. The Distance tile's mean is over the `
          + `${fmt(k.trips_with_distance)} that carry one, never over all ${fmt(k.trips)}.`
          + (num(k.trips_without_vehicle) ? ` A further ${fmt(k.trips_without_vehicle)} name no plate, so they `
            + 'can appear on no per-car page.' : '') },
    { label: `${pers[0].toUpperCase()}${pers.slice(1)} with a silent source`,
      fig: `${fmt(v.uncollected + v.partial)} of ${fmt(v.days)}`,
      why: v.uncollected + v.partial
        ? [v.uncollected ? `${fmt(v.uncollected)} had nothing collected at all, drawn ${drawnAs('absent')}.` : '',
          v.partial ? `${fmt(v.partial)} had at least one source silent, so their bars are understated.` : '',
          'Collection gaps names which source and when.'].filter(Boolean).join(' ')
        : 'Every source filed on every day in this window.' },
    { label: 'Net Revenue, day by day', fig: null, none: 'No series',
      why: 'Net Revenue comes from the Income Statement over the dates chosen, which has no day-by-day series on this page; '
        + 'Gross Revenue, what riders paid per booking, is the daily money line.' },
  ]);

  /* The money check (WTM3): one line from /api/money/where, after Today has
     drawn; a failed read leaves it out. Over the LAST 4 WEEKS, not yesterday:
     cash held longer than 3 days and a late platform payment can only be found
     in days that old (review of 2026-12-24 — over one day "N to look at" could
     never count them). The page's own fleet and platform chips, in the fetch
     and in the link, so both show the same figures. Inline: the first screen
     is at its module cap (test/lazy_pages.test.mjs). */
  const wc = el('div');
  root.append(wc);
  if (canOpenView('where')) {
    const wq = new URLSearchParams({ days: '28' });
    if (state.platform) wq.set('platform', state.platform);
    if (state.fleet) wq.set('fleet', state.fleet);
    api(`/api/money/where?${wq}`).then((d) => {
      const P = Object.fromEntries((d.places || []).map((p) => [p.key, p]));
      const f = (p) => (p?.value == null ? 'not measured' : `${p.at_most ? 'at most ' : p.at_least ? 'at least ' : ''}${money(p.value)}`);
      const n = (d.flags || []).filter((x) => x.key !== 'no_handins').length;
      const earned = d.top?.earned == null
        ? `Net Revenue not measured (${esc(d.top?.earned_absent_reason || 'no reason given')})`
        : `Net Revenue <b class="num">${esc(money(d.top.earned))}</b>`;
      wc.append(el('p', 'cap where-check-line', `The last 4 weeks’ money: ${earned}`
        + ` · in the bank <b class="num">${esc(f(P.bank))}</b> · with drivers <b class="num">${esc(f(P.drivers))}</b> · owed <b class="num">${esc(f(P.owed_platforms))}</b>`
        + `${n ? ` · <b>${n} to look at</b>` : ''} — <a href="#where?${esc(wq.toString())}">Where the money is →</a>`));
    }).catch(() => {});
  }

  /* ── the footer's colophon (the basis is the provenance line, which the
     shell's stampSource writes under the contract) ──────────────────────── */
  pageFoot({ colophon: [
    `${windowLabel()} · Dubai time`,
    `${fmt(k.trips)} bookings counted`,
    [k.revenue != null ? money(k.revenue) : null, k.km != null ? `${fmt(k.km)} km` : null,
      k.completion_pct != null ? `${k.completion_pct}% completed` : null].filter(Boolean).join(' · '),
  ] }, root);
}

/* #overview's seven tiles, as data: the old skin draws them with kpiTile in a
   kpiRow, the page contract (reskin STEP 3) with glance(). One list, so the two
   skins cannot disagree about a figure, a sub-line or an address. */
function overviewTiles(k, inc = null) {
  /* The tiles are addresses. "Money in" is the most misread number in this
     product and #revenue exists to explain it, and until now the two were
     joined by nothing at all — a reader who doubted the figure had to find the
     page in the sidebar and hope it was the right one. */
  const GO = {
    Trips: href('demand'), Distance: href('vehicles'), 'Net Revenue': href('income'),
    'Gross Revenue': href('revenue'),
    Completion: href('platforms'), Vehicles: href('vehicles'), 'Safety alerts': href('safety'),
  };
  return [
    ['Trips', fmt(k.trips),
      `${fmt(k.drivers)} drivers · ${fmt(k.telematics_journeys || 0)} telematics journeys`],
    /* avg_km divides by the trips that REPORT a distance, not by every trip,
       and that count was nowhere on the tile: 146,249 over 11,758 is 12.44,
       and the tile said 14.02. Over the 10,434 that carry a distance it is
       14.02 exactly. */
    ['Distance', fmt(k.km) + ' km', k.trips_with_distance
      ? `avg ${k.avg_km ?? '—'} km over the ${fmt(k.trips_with_distance)} trips reporting one`
      : `avg ${k.avg_km ?? '—'} km/trip`],
    /* Both channels, because one of them alone is not this fleet's money.
       This card showed sum(price) over the trip table, and the Uber export
       carries no fare column — so on a normal month it was 651 of 7,356 trips,
       the hotel channel by itself, and a fleet that took in AED 257,000 in July
       read as AED 58,185 here. The Revenue page has added the two together
       since it was built; this card is what most people actually look at.

       The parts stay named underneath. A fare is what a rider paid for a trip
       and a payout is a weekly statement net of the platform's commission —
       they are both money in, and a reader comparing this month to last needs
       to know which half moved. */
    /* TRIP VALUE, BESIDE MONEY IN AND NOT INSTEAD OF IT.
       ──────────────────────────────────────────────────────────────────────
       `revenue` is sum(trip.price), and every note in this file about it said
       the Uber export carries no fare column so it covers a tenth of the work.
       That has stopped being true: src/sources/uber.js:563 walks Uber's weekly
       PAYMENTS report and UPDATEs trip.price to the RIDER FARE, and measured on
       production 2026-09-08 it covers 12,567 of August's 13,993 bookings
       (89.8%) and 9,610 of July's 10,780 (89.1%) — the tenth left over is very
       nearly the cancellations that took no fee.

       So the card can now answer the question it never could: what the fleet's
       work was worth. August 2026, AED 744,136 of trip value against AED
       585,058 of money in — the difference is the platforms' commission and the
       bookings nobody priced. The two tiles are not two opinions about one
       number, and the sub-lines say which is which. */
    ['Gross Revenue', money(k.revenue),
      k.priced_trips
        ? `what riders paid · ${fmt(k.priced_trips)} of ${fmt(k.trips)} bookings`
          + ` carry a price (${pct(k.priced_pct, 1)})`
        : 'no booking in this range carries a price'],
    /* THE PARTS NAME THE WHOLE (CAL-R4). /api/kpis moves the open Uber
       week's derived money out of accounted_statements into accounted_derived
       (api/server.js, "NAME THE HALF THAT IS NOT A STATEMENT") and no page
       read it, so this caption named statements and fares only: on
       2026-12-17 at days=7 its parts added to 58% of the value beside them
       and AED 98,329.58 went unnamed; on period=week 88% did, under "AED
       −0.01 in statement net". The derived half is named for what it is,
       and a part under half a fils is a rounding remainder, never printed. */
    /* NET REVENUE (REV1): the Income Statement's figure — Gross Revenue less
       every platform's commission, plus tips, tolls and refunds — in place of
       the mixed-basis "Net earnings" (k.accounted: Uber after its fee beside
       Bolt, Yango and the hotel before theirs), which leaves this tile. */
    ['Net Revenue', inc?.net_revenue != null ? money(inc.net_revenue) : '—',
      inc?.net_revenue != null ? 'Gross Revenue less Platform Commission, plus tips, tolls and refunds — the Income Statement'
        : inc?.failed ? `the Income Statement could not be read (${String(inc.failed).slice(0, 80)})`
          : (inc?.net_revenue_absent_reason || 'not measured for these dates')],
    /* THE COUNT LEADS, and the rate explains it. This tile was "88.7%" over
       "11.2% cancelled" — two comparisons and not one of the things being
       compared, on a screen already showing 789 bookings. The operator asked
       for the counts by name. The split under it is the same four buckets the
       Cancellations page draws, from the same expressions in
       api/cancellation_sql.js, so the tile and the page cannot disagree; the
       page is one click away for the per-driver detail. */
    ['Completion', k.completed_trips != null
      ? `${fmt(k.completed_trips)} of ${fmt(k.bookable_trips)}` : '—',
      [k.completion_pct != null ? `${k.completion_pct}% completed` : null,
        k.cancelled_trips != null ? `${fmt(k.cancelled_trips)} cancelled` : null,
        k.cancelled_by_rider != null
          ? `${fmt(k.cancelled_by_rider)} by the rider · ${fmt(k.cancelled_by_driver)} by the driver`
            + (k.declined_offers ? ` · ${fmt(k.declined_offers)} offers not taken` : '')
            + (k.cancelled_unsaid ? ` · ${fmt(k.cancelled_unsaid)} unsaid` : '')
          : null,
      ].filter(Boolean).join(' · ')],
    /* Booking-scoped, and the tracker-only cars named rather than absorbed.
       This tile read "102 · with a trip in this range" while the Vehicles page
       read "97 took a booking" — the same window, the same fleet, two numbers
       and no way to tell which was the fleet's. The five between them moved
       with nothing paying for it, which is worth a clause of its own. */
    ['Vehicles', fmt(k.vehicles), (() => {
      const extra = (k.vehicles_seen ?? k.vehicles) - k.vehicles;
      return extra > 0
        ? `took a booking · ${fmt(extra)} more moved with nothing paying for it`
        : 'took a booking in this range';
    })()],
    /* Harsh-driving events come from the telematics box on the car, not from a
       booking channel, so the platform chip at the top of the page cannot
       narrow them. The tile used to print the same figure under every platform
       filter with nothing to say why. */
    ['Safety alerts', fmt(k.alerts),
      state.platform
        ? `harsh-driving events · not filtered by ${esc(state.platform)} — these come from the tracker, not a channel`
        : `harsh-driving events${k.tracked_vehicles ? ` across ${fmt(k.tracked_vehicles)} tracked vehicles` : ''}`
          /* The tracked count leaves out the plates the tracker has stopped
             listing (FIXLIST C18); said, so the smaller number is not a mystery. */
          + (k.fleet_roster?.n ? ` · ${fmt(k.fleet_roster.n)} the tracker has stopped listing are left out` : '')],
  ].map(([l, n, d]) => ({ label: l, html: n, sub: d, to: GO[l] || null, who: false }));

}

/* ── the verdict ────────────────────────────────────────────────────────
   Written from the figures already fetched, so it cannot disagree with the
   tiles beneath it. It states the ONE thing this window is about, chosen by
   what is furthest out of line rather than by a fixed sentence: a fleet with
   a collection hole has a different headline from one with a cancellation
   spike, and a page that always says the same thing is a caption. */
function overviewVerdict(k, daily, byPlat, cmp, inc = null) {
  const v = fleetVerdict({ kpis: k, daily, byPlatform: byPlat });
  const moneyIn = k.accounted || 0;
  let claim, figure, unit, recommend = null, meta = null;
  if (v.branch === 'gap') {
    claim = `${v.uncollected} of these ${v.days} days were never collected`;
    figure = fmt(v.uncollected); unit = plural(v.uncollected, 'day missing', 'days missing');
    recommend = 'Read every rate on this page as an average over the days that WERE collected — '
      + `the missing ones are drawn ${drawnAs('absent')} rather than as zero, and Collection gaps names which source failed.`;
  } else if (v.branch === 'cancellations') {
    claim = `${k.cancel_pct}% of bookings did not complete`;
    figure = `${k.completion_pct}%`; unit = 'completed';
    recommend = 'Open Platforms for the acceptance funnel — an offer refused and a rider cancelling '
      + 'are different failures and only one of them is the fleet’s.';
  } else {
    claim = v.branch === 'single-channel'
      ? `This is a single-channel fleet — ${sourceLabel(v.lead.label)} is ${v.leadPct}% of the work`
      : v.branch === 'multi-channel'
        ? `${fmt(k.trips)} bookings across ${v.others + 1} channels that matter`
        : `${fmt(k.trips)} bookings across ${fmt(k.vehicles)} vehicles`;
    figure = fmt(v.perDay); unit = 'bookings a day';
    meta = `${fmt(k.drivers)} drivers · ${fmt(k.vehicles)} vehicles`;
    if (v.branch === 'single-channel') {
      recommend = `Every rate on this page is ${sourceLabel(v.lead.label)}'s rate wearing the fleet's `
        + 'name. Money by platform shows what each one actually reports.';
    }
  }
  /* What changed, when there is a like-for-like span to compare against.
     The server picks the same NUMBER of days immediately before the window,
     so a month-to-date is measured against the same slice of the month
     before rather than against a whole one. */
  const move = (key, noun) => {
    const d = cmp?.change_pct?.[key];
    if (d == null || !Number.isFinite(+d)) return '';
    const dir = +d >= 0 ? 'up' : 'down';
    return `${noun} ${dir} ${Math.abs(+d).toFixed(1)}%`;
  };
  const shifts = [move('trips', 'bookings'), move('money', 'money')].filter(Boolean);
  const compareLine = shifts.length && cmp?.previous
    ? `Against ${cmp.previous.from} – ${cmp.previous.to}, the same span before this one: `
      + `${shifts.join(', ')}.`
    : '';
  const sub = [
    `${fmt(k.trips)} bookings over ${v.days} ${plural(v.days, 'day')}, `
    + `${inc?.net_revenue != null ? `${money(inc.net_revenue)} Net Revenue` : 'Net Revenue not measured for this window'}.`,
    v.partial ? `${v.partial} more ${plural(v.partial, 'day')} had at least one source silent, so those bars are understated.` : '',
    k.telematics_journeys
      ? `The trackers saw ${fmt(k.telematics_journeys)} journeys behind these bookings — the same cars, counted by a different feed.`
      : '',
    compareLine,
  ].filter(Boolean).join(' ');
  return { claim, figure, unit, sub, tone: v.tone, recommend, meta };
}

/* #overview's Top drivers table, shared by both skins (reskin STEP 3).
   `swatches`: each channel named with its swatch beside it (the page
   contract; SPEC L5.6, identity beside the word, never on it). */
/* The leaderboard names people. A role that sees bookings only as totals
   and no driver names — the wall screen — was refused it, and the refusal
   closed the whole overview, which is the page a wall screen shows (sweep,
   2026-09-28). The panel says why it is empty; the page draws the rest. */
const leaderboardOrWhy = (p) => unlessWithheld(p, (e) => ({ withheldWhy: e.message }));
function topDrivers(host, drivers, { swatches = false } = {}) {
  host.innerHTML = '';
  if (drivers?.withheldWhy) {
    host.append(el('p', 'note', `Not shown to your role: ${drivers.withheldWhy}`));
    return;
  }
  /* One row per person now, not per platform account — a person working two
     apps used to appear twice with half their work on each row, and therefore
     rank below somebody who did less. Tolerant of the old bare-array shape so
     a stale cached bundle does not blank the panel. */
  const lbRows = Array.isArray(drivers) ? drivers : (drivers.rows || []);
  /* Rank stamped on the row, not counted from its position: tableFrom sorts
     the array in place, so a number derived from indexOf() renumbers itself
     the moment a reader sorts by Km and stops meaning anything. */
  const top = lbRows.slice(0, 12).map((r, i) => ({ ...r, _rank: i + 1 }));
  /* The ranking the panel is actually showing, named honestly. The endpoint
     ranks by total bookings; when it starts returning `completed_trips` and
     ordering by it (the fix is on the server list) this says so instead of
     going on claiming something that had not been true. */
  const ranksByCompleted = top.some((r) => r.completed_trips != null);
  host.append(tableFrom(top, [
    /* Name first, rank inside it. The first column is the one that stays put
       when a wide table scrolls sideways, and a frozen column of 1, 2, 3 names
       nobody — the reader ends up with every number on screen and no idea
       whose they are. The rank is a property of the row's position, not a fact
       about the driver, so it does not earn a column of its own. */
    { label: 'Driver', key: 'driver_name',
      render: (r) => `<span class="rk">${r._rank}</span>`
        + entity('driver', r.driver_ext_id, r.driver_name) },
    { label: 'Channels', key: 'platforms',
      render: (r) => (swatches
        ? (r.platforms || (r.platform ? [r.platform] : []))
          .map((p) => `<span class="chn">${swatch(p)}${esc(sourceLabel(p))}</span>`).join(', ')
        : esc((r.platforms || (r.platform ? [r.platform] : [])).map(sourceLabel).join(', '))) },
    { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Trips', key: 'trips', num: true },
    ...(ranksByCompleted
      ? [{ label: 'Completed', key: 'completed_trips', num: true, render: (r) => fmt(r.completed_trips) }]
      : []),
    { label: 'Km', key: 'km', num: true },
    { label: 'Completion', key: 'completion_pct', num: true, render: (r) => r.completion_pct != null ? r.completion_pct + '%' : '—' },
  ], { sortable: true, sortId: 'lead' }));
  host.append(el('p', 'cap',
    (ranksByCompleted
      ? 'Ranked by completed trips. '
      : 'Ranked by bookings taken, not by bookings completed — the two orders differ where a '
        + 'busy driver cancels more. Sort by Completion to see which. ')
    + (drivers.truncated
      ? `The 12 busiest of ${fmt(drivers.people)} people who drove in this window.`
      : '')));
}

V.supply = async (root) => (await page('supply')).renderSupply(root);

/* ── A DAY THAT HAS NOT FINISHED IS NOT AN OBSERVATION ─────────────────────
   ────────────────────────────────────────────────────────────────────────────
   One root cause, four figures. The window is Sep 1–2 on production 2026-09-02,
   where Sep 1 is a whole Tuesday of 662 bookings and Sep 2 is today. Read back
   from the live endpoints at 17:19 Dubai:

     #demand headline  "The busiest hour is 08:00 — 9% of the day's work".
        /api/trips/hourly sums the whole window, so 08:00's 91 is Tue 47 +
        Wed 44 while 18:00's 59 is Tue 59 plus a Wednesday that had not reached
        18:00 — /api/trips/heatmap over the same window returns hours 0–23 for
        Tuesday and 0–16 for Wednesday. On the day that finished, 18:00 is the
        busiest hour (59) and 08:00 (47) is fifth. The page then contradicted itself
        1,400px lower, where its own heatmap caption read "Busiest slots:
        Tue 18:00 59 · Tue 16:00 55 · Tue 17:00 50".
     #demand figure    "512 bookings a day · over 2 days" — (662 + 361) / 2, a
        24-hour day averaged with a 17-hour one, 300px above a panel that
        already drew that bar as unfinished and wrote "still being collected". (The
        audit caught the same figure reading 502 at 15:17, when today was 341.)
     #demand tile      "Temp vs volume −1.00 · hotter days run quieter" —
        Pearson's r over TWO points, one of them the part-day. r over n = 2 is
        exactly ±1 for any two distinct points, so the magnitude carried no
        information and the sign was set by the clock, not by the weather: the
        hotter of the two days was the shorter one.
     #corridors        fixed server-side; see api/analytics_routes.js.

   The knowledge already existed in ONE place — gapBars() in charts.js draws
   the last bar as unfinished when `isToday(d[x])` and captions it "still being
   collected … as of HH:MM Dubai". These three figures now read the same rule
   instead of each deciding for themselves, so a sentence and the chart under
   it cannot disagree about which day is finished.

   Both ends of the clock have to stay right. At 23:59 Dubai today is a minute
   short of whole and is still held out of the AVERAGE — a minute is not much,
   but "a day" is either a day or it is not, and the rate has to mean the same
   thing at 23:59 as it does at 08:00. At 00:05 it is five minutes long, which
   is the case that would halve a two-day window's rate. Nothing is thrown
   away in either case: today's own hours still carry the curve, and where
   today IS the subject — a today-only window — the figures re-label themselves
   "so far today" and name the Dubai minute they stop at. */

/* Split a day series into the rows that are whole observations and the one
   that is not.

   Two shapes of unfinished, because the series has two: at week or month grain
   the SERVER says which bucket the window cut short (`partial`, with `days` of
   `of_days`), and at day grain the unfinished row is today in Dubai. Both are
   the same fact to a reader — this row covers less time than the ones beside
   it — and charts.js already draws them identically.

   `days` counts the days that both FINISHED and were collected: a day nobody
   collected contributed no trips, so it must not sit in a denominator either. */
export function splitLive(rows, { key = 'd', now = new Date() } = {}) {
  const today = dubaiDay(now);
  const day = (v) => String(v ?? '').slice(0, 10);
  const bucket = (r) => +r.of_days > 1;
  /* The day-grain test is charts.js's isToday(), which takes both the
     "2026-09-02" the daily series sends and the ISO timestamp other callers
     do. Not imported only because this one has to be answerable at a GIVEN
     instant rather than at whatever instant the suite happens to run. */
  const unfinished = (r) => (bucket(r)
    ? r.partial === true && +r.days < +r.of_days
    : day(r[key]) === today);
  const live = rows.filter(unfinished);
  const done = rows.filter((r) => !unfinished(r));
  const last = live[live.length - 1] || null;
  return {
    done,
    live: last,
    /* Whether that unfinished row is TODAY or a week/month bucket the window
       cut short. Both are incomplete and neither belongs in an average, but
       only one of them can be described as "still being collected". */
    liveIsToday: !!last && !bucket(last) && day(last[key]) === today,
    /* Does the window run INTO today? That, and not the shape of the last row,
       is what makes the hours after the current Dubai hour one day short — it
       is true of a today row at day grain and of a month bucket whose last day
       is today. */
    runsIntoToday: rows.some((r) => (bucket(r) ? day(r.last_day) : day(r[key])) === today),
    bookings: done.reduce((a, r) => a + (+r.trips || 0), 0),
    /* Days that finished AND were collected. `uncollected_days` rather than the
       row flag, because a bucket is only flagged uncollected when EVERY day in
       it was — two silent days inside a seven-day week would otherwise sit in
       the denominator having contributed nothing. */
    days: done.reduce((a, r) => a + Math.max(0,
      (Number.isFinite(+r.days) ? +r.days : 1)
      - (Number.isFinite(+r.uncollected_days) ? +r.uncollected_days : (r.uncollected ? 1 : 0))), 0),
  };
}

/* The hour-of-day shape, each hour over the days that actually reached it.
   ──────────────────────────────────────────────────────────────────────────
   A windowed sum gives every hour the same denominator, which is only true
   when every day in the window finished. With today in it, hours before the
   current Dubai hour have one more day of data than hours after it — 08:00 got
   two Septembers and 18:00 got one — and comparing those sums is comparing a
   two-day total with a one-day total. Divided by its own denominator each hour
   is a rate on the same footing as every other, and no data is thrown away.

   The hour IN PROGRESS is drawn but never ranked. Its total already contains
   part of today and there is no way to subtract that back out of a windowed
   sum, so calling it the busiest hour would be asserting something this
   response cannot support. */
export function hourProfile(hours, { days = 0, runsIntoToday = false, hour = 0 } = {}) {
  const rows = (hours || []).map((r) => {
    const h = +r.h;
    const trips = +r.trips || 0;
    const over = days + (runsIntoToday && h < hour ? 1 : 0);
    return { h, trips, days: over, rate: over ? trips / over : null,
      running: runsIntoToday && h === hour };
  });
  const ranked = rows.filter((r) => r.rate != null && !r.running);
  /* The SHARE's denominator keeps the in-progress hour, because a percentage
     "of the day's work" over 23 hours is not of a day. That hour's rate is
     the one figure here computed over a denominator short of the part of today
     inside it, so the share is understated by at most one hour of one day —
     stated rather than hidden, and it never decides which hour is the peak. */
  const total = rows.reduce((a, r) => a + (r.rate || 0), 0);
  const peak = ranked.length ? ranked.reduce((b, r) => (r.rate > b.rate ? r : b)) : null;
  return { rows, ranked, peak, total,
    share: peak && total ? Math.round((peak.rate / total) * 100) : 0 };
}

/* Two orders of #demand until the operator flips the default skin: the old
   skin's, and the page contract (plan §4 demand). Both draw from the parts
   below, moved verbatim out of the one function they lived in. */
V.demand = async (root) => (contract() ? demandContract(root) : demandClassic(root));

/* The verdict, as data, for both orders of #demand (moved verbatim). */
function demandVerdict(d, w, prof, clock, bookings) {
  {
    /* Days, not rows — see fleetVerdict in verdicts.js. A bucketed series
       carries `days` per row and this page divides by it to get a daily rate,
       so counting rows would multiply that rate by the bucket size. */
    const spanDays = d.reduce((a, x) => a + (Number.isFinite(+x.days) ? +x.days : 1), 0);
    const uncollected = d.reduce((a, x) => a
      + (Number.isFinite(+x.uncollected_days) ? +x.uncollected_days : (x.uncollected ? 1 : 0)), 0);
    const peak = prof.peak;
    const soFar = w.live ? (+w.live.trips || 0) : 0;
    /* Today is not averaged in. Production printed "502 bookings a day · over
       2 days" for (662 + 341) / 2 — a whole Tuesday and fifteen hours of a
       Wednesday — while the panel 300px below it already said "still being
       collected". When today is the ONLY day in the window it is not dropped,
       because then it is the entire question: the figure becomes what it has
       taken so far and says which minute it stopped at. */
    const perDay = w.days ? Math.round(w.bookings / w.days) : null;
    /* Only when there is something for today to be excluded FROM. On a
       today-only window today is the entire answer, the figure says so, and
       "today is not in it" beside a figure that is today is a contradiction of
       exactly the kind this whole change exists to remove. */
    const todayLine = !w.days || !w.live ? ''
      : w.liveIsToday
        ? `Today is not in it: ${fmt(soFar)} ${plural(soFar, 'booking')} so far, `
          + `as of ${clock.hhmm} Dubai, against whole days. It is still being `
          + `collected, and the daily panel below draws its bar ${drawnAs('unfinished')} for the same reason.`
        : `The last ${esc(w.live.grain || 'bucket')} is not in it: the window cuts it to `
          + `${countOf(+w.live.days || 0, 'day')} of ${fmt(w.live.of_days)}, and a part-week beside `
          + 'whole ones is shorter for a reason that is the calendar, not the fleet.';
    return {
      claim: uncollected
        ? `${uncollected} of these ${spanDays} days were never collected`
        : peak
          ? `The busiest hour ${w.days || !w.liveIsToday ? 'is' : 'so far today is'} `
            + `${String(peak.h).padStart(2, '0')}:00 — ${prof.share}% of the day's work`
          : `${fmt(bookings)} bookings over ${spanDays} days`,
      figure: perDay != null ? fmt(perDay) : fmt(soFar),
      unit: perDay != null ? 'bookings a day'
        : w.liveIsToday ? 'bookings so far today' : 'bookings in this bucket',
      tone: uncollected ? 'bad' : null,
      meta: uncollected
        ? `over the ${spanDays - uncollected} days collected`
        : perDay != null
          ? `over ${countOf(w.days, 'whole day')}`
            + (w.liveIsToday ? ', today excluded' : w.live ? ', the clipped bucket excluded' : '')
          : w.liveIsToday ? `today only, to ${clock.hhmm} Dubai`
            : 'no whole day in this window',
      sub: uncollected
        ? 'The hourly curve and the heatmap below are over the days that WERE collected — a missing '
          + `day is drawn ${drawnAs('absent')} rather than as zero. ` + todayLine
        : (todayLine ? `${todayLine} ` : '')
          + 'The heatmap below splits this by weekday, which is what a rota is actually built against.',
    };
  }
}

function demandNoBookings(root) {
  {
    const why = state.platform === 'fms'
      ? 'FMS is a telematics feed: it reports where the cars went, not what anybody booked. '
        + 'It has no demand curve of its own — its journeys are the same physical trips the '
        + 'revenue channels already count, seen by the tracker.'
      : `No booking on ${esc(state.platform)} landed in this window, so there is no demand to draw. `
        + 'That is a collection question, not a quiet month.';
    const box = el('div', 'panel');
    box.innerHTML = `<div class="note warn">${why}</div>`;
    const links = el('p', 'cap');
    links.innerHTML = state.platform === 'fms'
      ? `<a class="lnk" href="${href('overview')}">Fleet activity</a> counts the journeys behind the `
        + `bookings · <a class="lnk" href="${href('map')}">Map &amp; replay</a> shows where they went.`
      : `<a class="lnk" href="${href('sources')}">Data sources</a> names which collector is failing and why `
        + `· <a class="lnk" href="${href('revenue')}">Money by platform</a> shows what this channel does report.`;
    box.append(links);
    root.insertBefore(box, root.firstChild);
  }
}

function demandDaily(daily, d, bookings) {
  gapBars(daily.body, d, { x: 'd', y: 'trips', label: 'bookings', secondary: 'telematics_journeys',
    onClick: (r) => { location.hash = href('day', dayKey(r.d)); } });
  /* A chart handler is not a link: no middle-click, no new tab, no hover URL,
     no keyboard route — on the product's main entrance to its two deepest
     pages. The addresses are listed beneath the marks that carry them. */
  const busiest = [...d].sort((a, b) => (+b.trips || 0) - (+a.trips || 0)).slice(0, 8);
  if (busiest.length) {
    const jump = el('p', 'cap');
    jump.innerHTML = 'Busiest days in this window: '
      + busiest.map((r) => `<a class="lnk" href="${href('day', dayKey(r.d))}">${esc(dayStr(r.d))}</a>`
        + `<span class="dim"> ${fmt(r.trips)}</span>`).join(' · ');
    daily.body.append(jump);
  }
  /* The way out of the page. Placed on the daily series because that IS the
     export's day grain — the same window, the same chips, the same Dubai
     days — so what downloads is the chart above it, in a spreadsheet. */
  daily.body.append(exportRow(bookings));
}

/* `plain` (the contract): a hot day is not "worse", so Max temp is a plain
   figure, not a green/amber/red pill; a day where more than 15% did not
   complete carries a ▼ in the negative token instead of an amber pill
   (plan §4 demand, L3). */
function demandWeather(ctxP, d, ctx, w, clock, { plain = false } = {}) {
  /* Join the day's trips to that day's weather and calendar. Both sides are
     keyed on the calendar date, so a missing weather row leaves the trip row
     intact rather than dropping the day. */
  ctxP.body.innerHTML = '';
  const day = (v) => String(v).slice(0, 10);
  const byDay = new Map(ctx.map((c) => [day(c.day), c]));
  const rows = d.map((r) => ({ ...r, ...(byDay.get(day(r.d)) || {}) }));
  /* Only days that are BOTH weather-covered and fully collected.
     weather_daily holds about the last month, so over a 12-month selection this
     panel described one month while labelling nothing — "Days with rain: 1"
     read as a statement about the year. And a day nobody collected has zero
     trips, which dragged every hot-versus-cool average toward whichever side
     the collection gap happened to fall on. */
  /* …and that FINISHED. A day still being collected has a day's weather
     against a part-day's trips, which is not a point on this scatter: on
     production 2026-09-02 the window held exactly two of them, Sep 1 whole at
     662 bookings and 40.2°C and Sep 2 fifteen hours long at 341 and 44.1°C,
     and the tile read "Temp vs volume −1.00 · hotter days run quieter". The
     −1.00 is arithmetic — r over two distinct points is ±1 whatever they are —
     and the sign was the clock, because the hotter day was the shorter one. */
  const liveKey = w.live ? day(w.live.d) : null;
  const settled = rows.filter((r) => day(r.d) !== liveKey);
  const usable = settled.filter((r) => !r.uncollected && !r.sources_silent);
  const withWeather = usable.filter((r) => r.temp_max != null);
  const weatherDays = rows.filter((r) => r.temp_max != null).length;
  if (!withWeather.length) {
    ctxP.body.append(note('No weather rows for this range yet. The collector pulls Dubai daily observations and forecasts each cycle.'));
  } else {
    ctxP.body.append(note(`${fmt(withWeather.length)} of the ${fmt(rows.length)} days in this window have `
      + `both weather and a complete collection, and everything below is over those days only`
      + (weatherDays < rows.length
        ? ` — weather is stored for about the last month, so a longer selection describes a shorter period than its title.`
        : '.')
      + (liveKey
        ? ` Today (${dayStr(liveKey)}) is not one of them: it stops at ${clock.hhmm} Dubai, so a `
          + 'day of weather would be sitting against a part-day of trips.'
        : '')));
    // Correlation between temperature and volume, stated plainly with its own
    // caveat — a month of days is not enough to call this causal.
    const n = withWeather.length;
    const mx = withWeather.reduce((a, r) => a + r.temp_max, 0) / n;
    const my = withWeather.reduce((a, r) => a + r.trips, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (const r of withWeather) {
      const dx = r.temp_max - mx, dy = r.trips - my;
      sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
    }
    const rho = sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
    const hot = withWeather.filter((r) => r.temp_max >= 42);
    const mild = withWeather.filter((r) => r.temp_max < 42);
    const avg = (a) => (a.length ? a.reduce((s, r) => s + r.trips, 0) / a.length : null);
    /* Averages, so the part-day is out of these too — "averaging 341 trips" over
       a rainy day that is fifteen hours old is the same fault in another
       dress. `settled`, not `usable`: an uncollected day is a different
       omission and the caption above already names it. */
    const wet = settled.filter((r) => r.precipitation > 0);
    const hol = settled.filter((r) => r.is_holiday);
    const ram = settled.filter((r) => r.is_ramadan);

    ctxP.body.append(kpiRow([
      { label: 'Hottest day', value: `${Math.max(...withWeather.map((r) => r.temp_max)).toFixed(1)}°C`,
        sub: `${fmt(withWeather.filter((r) => r.temp_max >= 42).length)} days at or above 42°C` },
      /* An AVERAGE, said so. `avg(hot)` is trips per hot day, and the label
         "Trips on 42°C+ days" reads as the total: 363 against eighteen such
         days, where the total is 6,534. The comparison beside it only works if
         both halves are known to be per-day. */
      { label: 'Trips per 42°C+ day', value: hot.length ? fmt(Math.round(avg(hot))) : '—',
        sub: mild.length
          ? `on average, over ${countOf(hot.length, 'hot day')} — against `
            + `${fmt(Math.round(avg(mild)))} a day on the ${fmt(mild.length)} cooler ones`
          : 'no cooler days to compare' },
      /* toFixed emits an ASCII hyphen; every other number on this page uses a
         true minus. A correlation is the one figure here whose sign is read
         first. */
      /* Two points are not a correlation. r over n = 2 is exactly ±1 for ANY
         two distinct points — the line goes through both — so the magnitude
         says nothing about the weather and the sign is decided by whichever
         point happens to be higher. Production printed "−1.00 · hotter days
         run quieter" over precisely that, and the point that made it negative
         was a day fifteen hours long. Three is the smallest n at which the
         figure can fail to be ±1, so it is the smallest n worth printing. */
      n < 3
        ? { label: 'Temp vs volume', value: '\u2014',
          sub: `${countOf(n, 'complete day')} with weather in this window — a correlation over `
            + 'fewer than three is \u00b11 whatever the days are, so there is no figure to give' }
        : { label: 'Temp vs volume', value: rho.toFixed(2).replace(/^-/, '\u2212'),
          sub: `over ${countOf(n, 'complete day')}. `
            + (Math.abs(rho) < 0.3 ? 'No meaningful relationship in this window'
              : rho < 0 ? 'Hotter days run quieter' : 'Hotter days run busier'),
          tone: plain || Math.abs(rho) < 0.3 ? null : 'warn' },
      { label: 'Days with rain', value: fmt(wet.length),
        sub: wet.length ? `averaging ${fmt(Math.round(avg(wet)))} trips` : 'none in this range' },
      hol.length ? { label: 'Holidays', value: fmt(hol.length),
        sub: `averaging ${fmt(Math.round(avg(hol)))} trips` } : null,
      ram.length ? { label: 'Ramadan days', value: fmt(ram.length),
        sub: `averaging ${fmt(Math.round(avg(ram)))} trips` } : null,
    ]));

    /* Stamped onto the row rather than computed in the column's render:
       tableFrom prunes a column no row carries a key for, so a value derived
       purely inside render() vanishes from the table it was added to. */
    const ctxRows = [...rows].reverse().slice(0, 45).map((r) => ({
      ...r,
      open_yet: (r.completed == null && r.cancelled == null) ? null
        : Math.max(0, (+r.trips || 0) - (+r.completed || 0) - (+r.cancelled || 0)),
    }));
    ctxP.body.append(tableFrom(ctxRows, [
      /* A day is an address, and this column was the one place on the page it
         was plain text. */
      { label: 'Day', key: 'd', render: (r) => `<a class="ent" href="${href('day', dayKey(r.d))}">${esc(dayStr(r.d))}</a>` },
      { label: 'Trips', key: 'trips', num: true, render: (r) => fmt(r.trips) },
      /* Completed and cancelled were both in this payload and neither was
         drawn — cancellations are the only unserved-demand signal the fleet
         has, on the page about demand. */
      { label: 'Completed', key: 'completed', num: true,
        render: (r) => (r.completed == null
          ? '<span class="ent-off" title="no platform on this day reports an outcome">—</span>'
          : fmt(r.completed)) },
      { label: 'Did not complete', key: 'cancelled', num: true,
        render: (r) => (r.cancelled == null
          ? '<span class="ent-off" title="no platform on this day reports an outcome">—</span>'
          : r.cancelled
            ? (plain ? (r.trips && r.cancelled / r.trips > 0.15
              ? `<span class="dlt dlt-negative" title="more than 15% of the day did not complete"><span class="dlt-g" aria-hidden="true">▼</span>${fmt(r.cancelled)}</span>`
              : fmt(r.cancelled))
              : `<span class="pill ${r.trips && r.cancelled / r.trips > 0.15 ? 'warn' : ''}">${fmt(r.cancelled)}</span>`)
            : '0') },
      /* The residual. Completed and Did-not-complete sat beside Trips and did
         not add up to it — 85 and 5 against 93 on the day this was found,
         which is today, so three of them had not finished yet. A column that
         does not reconcile with the one beside it reads as an error in the
         data rather than a trip still running. */
      { label: 'Neither yet', key: 'open_yet', num: true,
        render: (r) => (r.open_yet == null ? '—'
          : (r.open_yet > 0
            ? `<span title="still running, or a status no channel maps to either outcome">${fmt(r.open_yet)}</span>`
            : '0')) },
      { label: 'Drivers', key: 'drivers', num: true,
        render: (r) => (r.drivers == null
          ? '<span class="ent-off" title="this day’s rows carry no driver id — a telematics-only day">—</span>'
          : fmt(r.drivers)) },
      { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km) },
      /* The fare column with the denominator it was computed over: on a
         mostly-Uber day this is a handful of bookings, not the day. */
      { label: 'Fares', key: 'revenue', num: true, absent: UBER_FARE,
        render: (r) => (r.revenue
        ? `${money(r.revenue)}${r.priced_trips != null
          ? `<span class="dim"> · ${fmt(r.priced_trips)} of ${fmt(r.trips)} priced</span>` : ''}`
        : `<span class="ent-off" title="no booking on this day reports a fare — ${UBER_FARE_WHY}">—</span>`) },
      { label: 'Max temp', key: 'temp_max', num: true, render: (r) => (r.temp_max != null
        ? (plain ? `${r.temp_max.toFixed(1)}°C`
          : `<span class="pill ${r.temp_max >= 44 ? 'bad' : r.temp_max >= 41 ? 'warn' : 'ok'}">${r.temp_max.toFixed(1)}°C</span>`) : '—') },
      /* Zero millimetres IS the measurement, and on this fleet it is 28 of 30
         days. Rendered as an em-dash it read as "not recorded", which on a
         column beside a temperature and a wind speed is the opposite of what a
         dry day means. The `absent` stays for the case the weather feed itself
         is missing, where every value would be null rather than zero. */
      { label: 'Rain', key: 'precipitation', num: true,
        absent: 'no weather was recorded for these days — the daily feed is loaded per year from '
          + 'a public source, so a whole column of blanks means it has not run for this range',
        render: (r) => (r.precipitation ? `${r.precipitation} mm`
          : (r.precipitation === 0 ? '<span class="dim">0 mm</span>' : '—')) },
      { label: 'Wind', key: 'wind_max', num: true, render: (r) => (r.wind_max != null ? `${Math.round(r.wind_max)} km/h` : '—') },
      /* Holidays and Ramadan come from calendar_day, which is loaded per year
         from a public source. A window with no marked day in it is the normal
         case, not a gap — said in one line rather than in thirty dashes. */
      { label: 'Calendar', key: '_c',
        absent: 'no public holiday, Ramadan day or forecast day falls in this window',
        render: (r) => [
        r.is_holiday ? pill(r.holiday_name || 'holiday', 'warn') : null,
        r.is_ramadan ? pill('Ramadan', 'warn') : null,
        r.is_forecast ? pill('forecast', null) : null,
      ].filter(Boolean).join(' ') || '—' },
    ]));
    ctxP.body.append(el('p', 'cap',
      'A correlation over a few weeks of days is a hint, not a finding — Dubai\'s temperature barely varies within a month, ' +
      'so the seasonal effect only becomes visible across a longer window. Rows marked forecast have not happened yet.'));
  }
}

function demandHeatmap(hm, grid, w, clock) {
  /* A cell used to open a modal that showed the driver ranking for the WHOLE
     range — identically whichever cell you clicked, under a title naming the
     slot. It is now a page about that slot: who covers it, on how many of the
     weekdays it could have covered, from where, and what happens if that person
     is off. */
  if (grid) {
    heatmap(hm.body, grid, { unit: 'bookings',
      onClick: (c) => { location.hash = href('slot', String(c.dow), String(c.h)); } });
    hm.body.append(el('p', 'cap',
      'A cell opens that hour as a rostering question — who holds it, how reliably it fires, '
      + 'and where the work starts. The shading is against this window’s own busiest hour, so the '
      + 'same cell darkens when you narrow the range; the legend gives the scale it is on.'
      /* Said here because the cells for today’s weekday after the current hour
         are not quiet cells — they are cells a day short. Unlike the headline
         above, an understated cell cannot be mistaken for the busiest one, so
         they are still drawn rather than held back. */
      + (w.runsIntoToday
        ? ` Today is ${dayStr(dubaiDay())} and this window runs to ${clock.hhmm} Dubai, so that `
          + 'weekday’s row is one day short from that hour on.'
        : '')));
    /* The heatmap is a chart handler, so its cells cannot be middle-clicked,
       opened in a tab or reached from a keyboard. The busiest slots are listed
       as real addresses beneath it. */
    const hot = [...grid].sort((a, b) => (+b.trips || 0) - (+a.trips || 0)).slice(0, 8);
    if (hot.length) {
      const jump = el('p', 'cap');
      jump.innerHTML = 'Busiest slots: ' + hot.map((c) =>
        `<a class="lnk" href="${href('slot', String(c.dow), String(c.h))}">`
        + `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][c.dow]} ${hourStr(c.h)}</a>`
        + `<span class="dim"> ${fmt(c.trips)}</span>`).join(' · ');
      hm.body.append(jump);
    }
  }
}

async function demandClassic(root) {
  const vdHost = el('div'); root.append(vdHost);
  const g = el('div', 'grid g2'); root.append(g);
  /* Not "trip requests by hour of day", which is what the panel said while the
     curve was a windowed SUM: with today in the window that gave every hour
     before now one more day of bookings than the hours after it. */
  const hourly = panel('Hourly demand curve',
    'Bookings an hour, each hour over the days that actually reached it');
  g.append(hourly.panel);
  const daily = panel('Daily volume',
    'Bookings per Dubai-local day, with telematics journeys behind them. A day nobody collected is '
    + `${drawnAs('absent')} rather than drawn as zero. Click a bar to open that day.`);
  g.append(daily.panel);
  const ctxP = panel('Trips against weather and holidays',
    'Heat, rain and Ramadan all move Dubai demand. This puts trips and weather side by side so a dip has a possible reason.');
  root.append(ctxP.panel);
  /* "Darker = busier" was true on a light page only: in dark mode the ramp
     runs the other way in both skins, and the busiest cell is the lightest. */
  const hm = panel('Busiest hours of the week', 'The stronger the shade, the busier the hour. Click a cell for that hour');
  root.append(hm.panel);
  [hourly.body, daily.body, ctxP.body, hm.body].forEach(loading);

  const gen = currentGen();
  /* Each request carries its own failure. Three of these four were in a bare
     Promise.all, so one slow endpoint replaced the entire page — chart,
     heatmap and all — with a single error box. A panel that cannot be
     computed says so where it is, and the rest of the page still answers. */
  const fail = (body, e) => {
    body.innerHTML = '';
    body.append(note(/migrat/i.test(String(e.message || ''))
      ? 'The database is migrating, so this panel could not be computed.'
      : `Could not load this panel: ${e.message}`, 'err'));
    return null;
  };
  const [h, d, grid, ctx] = await Promise.all([
    q('/api/trips/hourly').catch((e) => fail(hourly.body, e)),
    q('/api/trips/daily').catch((e) => fail(daily.body, e)),
    q('/api/trips/heatmap').catch((e) => fail(hm.body, e)),
    q('/api/context').catch(() => []),
  ]);
  if (!alive(gen)) return;
  if (!d) return;                          // the series every panel below reads
  /* A filter that removes every booking is not an empty date range.
     `#demand?platform=fms` drew four blank panels reading "No data for this
     range yet" about a telematics feed that HAS no demand of its own, and
     `?platform=bolt` said the same about a channel whose collector is refused
     at the door. Both are answers; neither is a missing month. */
  const bookings = d.reduce((a, r) => a + (+r.trips || 0), 0);
  /* Read once, so every figure on this page is stated as of the same minute,
     and split once, so the headline, the curve, the daily rate and the weather
     correlation cannot disagree about which day is finished. */
  const clock = dubaiClock();
  /* The one place this page decides what a finished day is. The rate, the
     busiest hour, the weather correlation and the curve the three of them sit
     beside all divide by this same answer. */
  const w = splitLive(d);
  const prof = hourProfile(h, { ...w, hour: clock.hour });
  /* Fields are /api/trips/daily's: d, trips, completed, cancelled,
     telematics_journeys, km, revenue, uncollected, sources_silent. Demand is a
     shape question, so the headline is WHEN rather than how much — the busiest
     hour is what a rota is built against. */
  if (bookings) verdict(vdHost, demandVerdict(d, w, prof, clock, bookings));
  if (state.platform && !bookings) demandNoBookings(root);
  /* Plotted as a RATE, not as a windowed sum.
     ─────────────────────────────────────────────────────────────────────────
     With today in the window the sum gives 08:00 two days of bookings and
     18:00 one, so the curve's own peak moved to whichever hour today had
     already had — and it would then have disagreed with the headline above it,
     which is the contradiction this page was fixed for. Each hour over the
     days that reached it is the same shape on one footing. */
  if (h) {
    areaChart(hourly.body, prof.rows.map((r) => ({
      label: String(r.h).padStart(2, '0') + ':00', trips: r.rate == null ? 0 : +r.rate.toFixed(2) })),
    { x: 'label', y: 'trips', valueFmt: (v) => fmt(v, 1) });
    const running = prof.rows.find((r) => r.running);
    hourly.body.append(el('p', 'cap',
      (w.days
        ? `Bookings an hour on an average day, over the ${countOf(w.days, 'whole day')} in this window`
        : 'Bookings an hour, over the hours today has already had')
      + (w.runsIntoToday
        ? (w.days
          ? ', plus today for the hours it has already had — so the curve is a rate rather than the '
            + 'window\u2019s total, which would give every hour before now one more day of bookings '
            + 'than the hours after it. '
          : '. ')
          + `${String(running ? running.h : clock.hour).padStart(2, '0')}:00 is the hour in progress `
          + `(this window runs to ${clock.hhmm} Dubai): it is drawn, but it is never named the `
          + 'busiest hour, because part of today is inside it and cannot be taken back out.'
        : '.')));
  }
  demandDaily(daily, d, bookings);

  demandWeather(ctxP, d, ctx, w, clock);

  demandHeatmap(hm, grid, w, clock);
}

/* ── #demand under the page contract (plan §4 demand) ───────────────────────
     00  the verdict (demandVerdict, unchanged: today out of the daily rate,
         the today-only fallback, the uncollected claim) as the statement —
         its figure, bookings a day, is not repeated as a tile (ruling 7) —
         then: the busiest hour (the hero: its rate, its share of the day,
         how many times the quietest hour), a weekend day against a weekday,
         the busiest weekday PER OCCURRENCE, and demand nobody served ABSENT.
     01  every hour of every weekday — the heatmap, promoted, its cells still
         opening #slot, its busiest slots still listed as addresses.
     02  the shape of a day — the same per-day RATE the old curve drew, as 24
         columns, the hour in progress hatched and never named the peak.
     03  the shape of a week — bookings per occurrence of each weekday: the
         heatmap's row sum over the number of that weekday's collected whole
         days (plus today, for the hours it has had), never a raw weekday sum.
     04  a weekend day against a weekday — two 24-column charts on one scale.
     05  daily volume, 06 weather and holidays — shared with the old page;
         the weather table's temperature pills and 15% pill made plain / ▼.
     †   demand nobody served, cells with no reading, why an hour is busy.
   DEVIATION: the plan splits "Sun–Thu vs Fri–Sat". The UAE weekend has been
   Saturday and Sunday since January 2022, so the split here is Monday to
   Friday against Saturday and Sunday, and each chart names its days. */
const DOW_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKEND = new Set([0, 6]);
/* Per-occurrence rates off the heatmap: each (weekday, hour) cell over the
   collected whole days of that weekday in the daily series, plus today for
   the hours it has already had — hourProfile's rule, cell by cell. */
function demandCells(grid, w, clock) {
  const occ = Array(7).fill(0);
  const dowOf = (day) => new Date(`${String(day).slice(0, 10)}T12:00:00Z`).getUTCDay();
  for (const r of w.done) {
    if (+r.of_days > 1) continue;                 // a bucket is not a day
    /* Only a day nobody collected leaves the denominator. A day where one
       source was silent still put the other sources' bookings in the
       heatmap's row — counted out, it made production's Sunday 850 a day
       over "2 days" in a month holding three (2026-09-24). */
    if (r.uncollected) continue;
    occ[dowOf(r.d)] += 1;
  }
  const todayDow = w.runsIntoToday ? dowOf(dubaiDay()) : null;
  const reached = (dow, h) => occ[dow] + (todayDow === dow && h < clock.hour ? 1 : 0);
  const cells = (grid || []).map((c) => ({ dow: +c.dow, h: +c.h, trips: +c.trips || 0,
    days: reached(+c.dow, +c.h), running: todayDow === +c.dow && +c.h === clock.hour }));
  return { occ, cells, todayDow };
}
async function demandContract(root) {
  const band = el('section', 'cband');
  const vdHost = el('div');
  const tilesHost = el('div');
  band.append(secHead('00', 'At a glance', windowLabel()), vdHost, tilesHost);
  root.append(band);
  const hm = panel('Every hour of every weekday', 'Bookings in each hour of each weekday over this window. Click a cell for that hour.', 'demand-heat');
  root.append(hm.panel);
  const shape = panel('The shape of a day', 'Bookings an hour on an average day.', 'demand-day');
  root.append(shape.panel);
  const g1 = el('div', 'grid g2'); root.append(g1);
  const week = panel('The shape of a week', 'Bookings on an average day of each weekday — per occurrence, never a raw weekday sum.', 'demand-week');
  const split = panel('A weekend day is a different day', 'Bookings an hour on an average day of each kind, on one scale.', 'demand-weekend');
  g1.append(week.panel, split.panel);
  const daily = panel('Daily volume',
    'Bookings per Dubai-local day, with telematics journeys behind them. A day nobody collected is '
    + `${drawnAs('absent')} rather than drawn as zero. Click a bar to open that day.`, 'demand-daily');
  root.append(daily.panel);
  const ctxP = panel('Trips against weather and holidays',
    'Heat, rain and Ramadan all move Dubai demand. This puts trips and weather side by side so a dip has a possible reason.', 'demand-weather');
  root.append(ctxP.panel);
  const absHost = el('div'); root.append(absHost);
  [tilesHost, hm.body, shape.body, week.body, split.body, daily.body, ctxP.body].forEach(loading);

  const gen = currentGen();
  const fail = (body, e) => {
    body.innerHTML = '';
    body.append(note(/migrat/i.test(String(e.message || ''))
      ? 'The database is migrating, so this panel could not be computed.'
      : `Could not load this panel: ${e.message}`, 'err'));
    return null;
  };
  const [h, d, grid, ctx] = await Promise.all([
    q('/api/trips/hourly').catch((e) => fail(shape.body, e)),
    q('/api/trips/daily').catch((e) => fail(daily.body, e)),
    q('/api/trips/heatmap').catch((e) => fail(hm.body, e)),
    q('/api/context').catch(() => []),
  ]);
  if (!alive(gen)) return;
  if (!d) { tilesHost.innerHTML = ''; empty(tilesHost, 'The daily series did not load, so nothing on this page can be computed.'); return; }
  const bookings = d.reduce((a, r) => a + (+r.trips || 0), 0);
  const clock = dubaiClock();
  const w = splitLive(d);
  const prof = hourProfile(h, { ...w, hour: clock.hour });
  if (bookings) verdict(vdHost, demandVerdict(d, w, prof, clock, bookings));
  if (state.platform && !bookings) demandNoBookings(root);
  const hh = (x) => `${String(x).padStart(2, '0')}:00`;

  /* ── the per-occurrence arithmetic ────────────────────────────────────── */
  const { occ, cells, todayDow } = demandCells(grid, w, clock);
  const perDow = DOW_NAME.map((name, dow) => {
    const mine = cells.filter((c) => c.dow === dow && c.days > 0);
    return { dow, name, days: occ[dow], rate: occ[dow] ? mine.reduce((a, c) => a + c.trips / c.days, 0) : null };
  });
  const byType = (weekend) => Array.from({ length: 24 }, (_, hr) => {
    const mine = cells.filter((c) => c.h === hr && WEEKEND.has(c.dow) === weekend);
    const days = mine.reduce((a, c) => a + c.days, 0);
    return { h: hr, x: hh(hr), rate: days ? mine.reduce((a, c) => a + c.trips, 0) / days : null,
      none: !days, running: mine.some((c) => c.running) };
  });
  const wkend = byType(true), wkday = byType(false);
  const dayTotal = (rows) => (rows.every((r) => r.rate == null) ? null : rows.reduce((a, r) => a + (r.rate || 0), 0));

  /* ── 00 ───────────────────────────────────────────────────────────────── */
  tilesHost.innerHTML = '';
  const peak = prof.peak;
  const quiet = prof.ranked.length ? prof.ranked.reduce((b, r) => (r.rate < b.rate ? r : b)) : null;
  const ranked = perDow.filter((x) => x.rate != null).sort((a, b) => b.rate - a.rate);
  const we = dayTotal(wkend), wd = dayTotal(wkday);
  glance(tilesHost, [
    peak ? { label: 'The busiest hour', value: hh(peak.h), hero: true,
      sub: `${fmt(peak.rate, 1)} bookings in it on an average day, ${prof.share}% of the day's work`
        + (quiet && quiet.rate > 0 ? ` · ${(peak.rate / quiet.rate).toFixed(1)}× the quietest hour, ${hh(quiet.h)}`
          : quiet ? ` · the quietest hour, ${hh(quiet.h)}, had no booking at all` : ''),
      spark: prof.rows.map((r) => (r.rate == null ? null : r.rate)) }
      : { label: 'The busiest hour', hero: true, na: h ? 'no hour in this window has a whole day behind it yet' : 'the hourly series did not load' },
    we != null && wd != null
      ? { label: 'A weekend day', value: fmt(Math.round(we)),
        sub: `bookings on an average Saturday or Sunday, against ${fmt(Math.round(wd))} on a Monday to Friday` }
      : { label: 'A weekend day', na: grid ? 'this window holds no whole weekend day and weekday to set side by side' : 'the heatmap did not load' },
    ranked.length
      ? { label: 'Busiest weekday', value: ranked[0].name,
        sub: `${fmt(Math.round(ranked[0].rate))} bookings on an average ${ranked[0].name}, over ${countOf(ranked[0].days, ranked[0].name, `${ranked[0].name}s`)}`
          + (ranked.length > 1 ? ` · the quietest, ${ranked[ranked.length - 1].name}, ${fmt(Math.round(ranked[ranked.length - 1].rate))}` : '') }
      : { label: 'Busiest weekday', na: grid ? 'no weekday in this window has a whole collected day behind it' : 'the heatmap did not load' },
    { label: 'Demand nobody served', na: 'no feed reports a request that no car took — the Did-not-complete column below is the only unserved-demand signal held' },
  ]);

  /* ── 01 · the heatmap, promoted ──────────────────────────────────────── */
  if (grid) {
    demandHeatmap(hm, grid, w, clock);
    hm.body.append(el('p', 'cap', 'The shade is magnitude, not identity: grey from the quietest hour to the busiest, whatever the channel.'));
  }

  /* ── 02 · the shape of a day, as 24 columns ──────────────────────────── */
  if (h) {
    shape.body.innerHTML = '';
    gapBars(shape.body, prof.rows.map((r) => ({ x: hh(r.h), rate: r.rate == null ? null : +r.rate.toFixed(2),
      none: r.rate == null, running: r.running })),
    { x: 'x', y: 'rate', label: 'bookings an hour', color: '--ink', gapKey: 'none', gapLabel: 'no day in this window reached this hour',
      bucketNoun: 'hours', inProgress: false, hatchIf: (r) => r.running,
      hatchNote: 'the hour in progress — part of today is inside it, so it is drawn and never named the busiest',
      valueFmt: (v) => fmt(v, 1) });
    shape.body.append(el('p', 'cap', esc((w.days
      ? `Each hour over the ${countOf(w.days, 'whole day')} in this window that reached it${w.runsIntoToday ? ', and today for the hours it has had' : ''}`
      : 'Each hour over the hours today has already had')
      + (peak ? `. The peak is ${hh(peak.h)}.` : '.'))));
  }

  /* ── 03 · the shape of a week, per occurrence ────────────────────────── */
  week.body.innerHTML = '';
  if (!grid) empty(week.body, 'The heatmap did not load.');
  else if (!ranked.length) empty(week.body, 'No weekday in this window has a whole collected day behind it.');
  else {
    hbars(week.body, perDow.filter((x) => x.rate != null).sort((a, b) => b.rate - a.rate)
      .map((x) => ({ label: `${x.name} · ${countOf(x.days, 'day')}`, n: Math.round(x.rate) })),
    { signed: false, color: '--mk-fill' });
    const none = perDow.filter((x) => x.rate == null).map((x) => x.name);
    week.body.append(el('p', 'cap', esc('A window of a month holds five of some weekdays and four of others, so each is its own sum over its own count of days.'
      + (todayDow != null ? ` ${DOW_NAME[todayDow]} counts today for the hours it has had.` : '')
      + (none.length ? ` Not drawn: ${andList(none)} — no collected whole day in this window.` : ''))));
  }

  /* ── 04 · a weekend day against a weekday ────────────────────────────── */
  split.body.innerHTML = '';
  if (!grid || we == null || wd == null) empty(split.body, grid ? 'This window holds no whole weekend day and weekday to set side by side.' : 'The heatmap did not load.');
  else {
    const top = Math.max(...wkend.concat(wkday).map((r) => r.rate || 0));
    const pair = el('div', 'grid g2'); split.body.append(pair);
    for (const [title, rows] of [['Monday to Friday', wkday], ['Saturday and Sunday', wkend]]) {
      const box = el('div'); pair.append(box);
      box.append(el('p', 'cap', `<b>${esc(title)}</b>`));
      const c = el('div'); box.append(c);
      gapBars(c, rows, { x: 'x', y: 'rate', label: 'bookings an hour', color: '--ink', gapKey: 'none',
        gapLabel: 'no day of this kind reached this hour', bucketNoun: 'hours', inProgress: false, max: top,
        hatchIf: (r) => r.running, hatchNote: 'the hour in progress', valueFmt: (v) => fmt(v, 1) });
      const pk = rows.filter((r) => r.rate != null && !r.running).reduce((b, r) => (!b || r.rate > b.rate ? r : b), null);
      if (pk) box.append(el('p', 'cap', `Peak ${esc(pk.x)}, ${esc(fmt(pk.rate, 1))} an hour.`));
    }
  }

  /* ── 05 · daily volume, 06 · weather (shared) ────────────────────────── */
  daily.body.innerHTML = '';
  demandDaily(daily, d, bookings);
  demandWeather(ctxP, d, ctx, w, clock, { plain: true });

  /* ── † ────────────────────────────────────────────────────────────────── */
  const filled = new Set((grid || []).filter((c) => +c.trips > 0).map((c) => `${c.dow}:${c.h}`)).size;
  absenceBand(absHost, [
    { label: 'Demand nobody served', hl: true, fig: null, none: 'Not measured',
      why: 'No feed reports a request that no car took. The Did-not-complete column in the weather table is the only unserved-demand signal held, and it counts bookings a car did take and did not finish.' },
    { label: 'Cells with no reading', fig: grid ? `${fmt(168 - filled)} of 168` : null, none: 'Not loaded',
      why: grid ? 'Weekday-hours the heatmap answer holds no cell for: no booking landed in them in this window.'
        : 'The heatmap did not load.' },
    { label: 'Why an hour is busy', fig: null, none: 'Not held per hour',
      why: 'Weather is held per DAY, not per hour, and there is no surge or event feed — so this page can say when demand comes, not why it comes then.' },
  ]);
  pageFoot({ colophon: [windowLabel(), `${fmt(bookings)} bookings`] }, root);
}

/* Subscripted, because the id carries a hyphen and V.online-time is not a
   property access. bin/page-audit.mjs matches both forms. */
V['online-time'] = async (root) => (await page('online-time')).renderOnlineTime(root);
/* Uber drivers online by hour (2026-10-14): the day is in the address,
   #online-hours/2026-10-01, so a day can be sent to somebody. */
V['online-hours'] = async (root) => (await page('online-hours')).renderOnlineHours(root, state.param);
V.cancellations = async (root) => (await page('cancellations')).renderCancellations(root);

V.drivers = async (root) => {
  const gen = currentGen();
  const { renderDriverDirectory, driversConcentration, driversAbsence } = await page('drivers');
  /* The directory's rows are REUSED rather than re-fetched.
     /api/drivers/directory is the slowest request on this page — 7.5s cold at
     365 days — and it was issued twice per load, once by the directory and
     again in the Promise.all below, under the same URL. The request log showed
     it as DUPLICATE x2 and the page took 18s cold where half of that was
     asking the same question twice. */
  const dir = await renderDriverDirectory(root);
  if (!alive(gen)) return;
  /* Under the page contract the scatter sits beside "How the work
     concentrates" (§04, new, from the directory rows already held) and the
     cross-platform table takes the full width below them. */
  const ak = contract();
  const g = el('div', 'grid g2'); root.append(g);
  const sc = panel('Trips vs distance', 'Each dot is a driver — spot high-trip/low-km and vice versa'); g.append(sc.panel);
  const cc = ak ? panel('How the work concentrates', 'Share of the window\u2019s bookings run by the busiest people, busiest first.', 'drivers-conc') : null;
  if (cc) g.append(cc.panel);
  const xp = panel('Cross-platform activity', 'The same person working more than one app'); (ak ? root : g).append(xp.panel);
  /* Named for what the endpoint returns. It carries no acceptance field at all
     — the column below reads it from the row and finds nothing — and
     hours_online is non-null on five rows in three hundred. A caption that
     promises three things and delivers one teaches the reader to distrust the
     page rather than the caption. */
  const perf = panel('Platform performance records',
    'The reporting periods each platform published for a driver: trips, the statement total, and — where '
    + 'the platform publishes it, which is rarely — hours online.');
  root.append(perf.panel);
  [sc.body, xp.body, perf.body].forEach(loading);
  const [cross, pf] = await Promise.all([
    q('/api/drivers/cross-platform'), q('/api/drivers/performance')]);
  if (!alive(gen)) return;

  /* Plotted from the DIRECTORY, not the leaderboard.
     The caption says "each dot is a driver" and the leaderboard is one row per
     ACCOUNT — grouped by (name, id, platform) — so a person working two apps
     was two dots, each showing a fraction of their work, and the dot you
     clicked opened a page whose totals did not match it. The leaderboard is
     also capped at 100 accounts, which on a fleet this size is a sample of the
     roster presented as the roster. The directory is one row per person and
     covers everyone. */
  const dots = (Array.isArray(dir) ? dir : [])
    .filter((r) => (r.trips || 0) > 0)
    .map((r) => ({ ...r, driver_ext_id: r.ids?.[0] || r.driver_ext_id,
      trips: +r.trips, km: +(r.km || 0) }))
    .sort((a, b) => b.trips - a.trips);
  scatter(sc.body, dots.slice(0, 80),
    { x: 'trips', y: 'km', label: 'driver_name', xLabel: 'trips', yLabel: 'km',
      onClick: (r) => { location.hash = href('driver', r.driver_ext_id); } });
  if (cc) driversConcentration(cc.body, dots);
  sc.body.append(el('p', 'cap', dots.length > 80
    ? `The 80 busiest of ${fmt(dots.length)} people who drove in this window. One dot per person: `
      + 'platform accounts are folded, so somebody working two apps is one dot carrying both.'
    : 'One dot per person: platform accounts are folded, so somebody working two apps is one '
      + 'dot carrying both.'));
  xp.body.innerHTML = '';
  /* This read `cross.filter(...)`. The endpoint returns
     `{platforms, drivers, multi_platform, note}` and has since it was rewritten
     to fold accounts by person — so `.filter` was being called on an object and
     threw, which the view's catch-all turned into "Could not load this view"
     across the WHOLE Drivers page, directory included. It went unnoticed
     because the mock API had no fixture for this route and the catch-all
     returned `[]`, on which `.filter` works.

     The columns come from `cross.platforms` rather than a hardcoded list, which
     is the same fix the endpoint itself already carries: the hardcoded list had
     no `hotel`, one of only three platforms with trip data, so a driver working
     Uber and the hotel channel scored one platform and this panel printed the
     flat denial below — on a page whose own directory had just listed them. */
  const people = cross.drivers || (Array.isArray(cross) ? cross : []);
  /* Under the contract the platform columns run in the fixed channel order
     (SPEC L5.1), not the payload's. */
  const plats = ak ? [...(cross.platforms || [])].sort((a, b) => {
    const o = (p) => { const i = CHANNEL_ORDER.indexOf(String(p).toLowerCase()); return i < 0 ? 99 : i; };
    return o(a) - o(b);
  }) : (cross.platforms || []);
  const col = (pl) => `${pl}_trips`;
  const multi = people.filter((r) => plats.filter((pl) => (r[col(pl)] || 0) > 0).length > 1);
  /* The headline counts come from the endpoint, which computes them over every
     person in the window. `people` is capped at 150 rows, so counting them here
     printed "N of 150" for a fleet of 240 — a sentence that is simply false,
     and false in the direction that makes the fleet look smaller than it is. */
  const popN = cross.people ?? people.length;
  const multiN = cross.multi_platform ?? multi.length;
  if (!multiN) {
    xp.body.append(el('div', 'note', plats.length
      ? `No driver in this window has trips on more than one of: ${plats.map(sourceLabel).join(', ')}.`
      : 'No platform has trips in this window, so there is nothing to compare.'));
  } else {
    xp.body.append(tableFrom(multi.slice(0, 15), [
      { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
      /* The only place in the product where a raw platform token was a column
         HEADING: hotel | uber | yango, beside headings reading Bookings and
         Accounts. */
      ...plats.map((pl) => ({ label: sourceLabel(pl), key: col(pl), num: true })),
      /* Zero is a number, and here it is the whole finding: this person's work
         is all bookings and no unexplained journeys. Rendered as an em-dash it
         read as "not measured", which on a column beside three trip counts is
         the opposite of what a zero means. */
      { label: 'Telematics', key: 'telematics_journeys', num: true,
        render: (r) => (r.telematics_journeys ? fmt(r.telematics_journeys)
          : (r.telematics_journeys === 0 ? '<span class="dim">0</span>' : '—')) },
      { label: 'Bookings', key: 'booking_trips', num: true },
      { label: 'Accounts', key: 'accounts', num: true },
      /* The car. The endpoint's own comment says why it computes this — "a
         person working three platforms is usually working them from ONE car,
         and that was the fact this table could not show" — and then the table
         still did not show it. main_plate is the one they drove most in the
         window; plate_n is how many they touched. */
      { label: 'Mainly drives', key: 'main_plate',
        absent: 'no trip on these people carries a plate',
        render: (r) => (r.main_plate
          ? entity('vehicle', r.main_plate, r.main_plate)
            + (r.plate_n > 1 ? `<span class="dim" title="${esc((r.plates || []).join(', '))}${
              r.plate_n > (r.plates || []).length ? ' and others' : ''}"> +${fmt(r.plate_n - 1)} more</span>` : '')
          : '<span class="ent-off" title="no trip of theirs in this window records a plate">—</span>') },
      { label: 'Km', key: 'km', num: true,
        absent: 'no trip on these people carries a usable distance',
        render: (r) => (r.km == null ? '<span class="ent-off">—</span>' : fmt(r.km)) },
    ], { sortable: true, sortId: 'cross', defaultSort: { key: 'booking_trips', dir: 'desc' } }));
    xp.body.append(el('p', 'cap',
      `${fmt(multiN)} of ${fmt(popN)} people in this window work more than one channel`
      /* Two different cuts, and the sentence named neither of the numbers on
         screen. The endpoint sends the 150 busiest people, and this TABLE then
         shows the 15 busiest of the multi-channel ones — so a reader counting
         fifteen rows was reading a sentence about a hundred and fifty. */
      + (multi.length > 15 ? `, and the ${fmt(Math.min(15, multi.length))} busiest of them are `
        + 'listed below' : '')
      + (cross.truncated ? `, drawn from the ${fmt(people.length)} busiest people in the window. ` : '. ')
      + 'Columns cover every platform with data, so the booking total is the sum of what is shown; '
      + 'telematics journeys are counted apart because they are the same physical trips seen by the tracker.'));
  }
  perf.body.innerHTML = '';
  /* {rows, periods, totals, shown, truncated} — a bare array before. The cap
     started to bite the moment the Uber collector was fixed: a weekly period
     used to hold ten drivers because that was all the collector could see, and
     now holds a hundred and fifty, so the first 300 rows are two periods rather
     than a year of them. Tolerant of the old shape so a stale bundle still
     draws something. */
  const pfRows = Array.isArray(pf) ? pf : (pf.rows || []);
  const pfTot = (Array.isArray(pf) ? null : pf.totals) || {};
  perf.body.append(tableFrom(pfRows.slice(0, 25), [
    { label: 'Platform', key: 'platform', render: (r) => sourceLabel(r.platform) },
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
    { label: 'Period', key: 'period_start', render: (r) => dayStr(r.period_start) },
    { label: 'Trips', key: 'trips', num: true },
    /* Measured: null on all 300 records. The caption above already warns that
       hours are published "rarely"; on this fleet the honest word is never, so
       the column steps aside for the ones that carry figures. */
    { label: 'Hrs online', key: 'hours_online', num: true,
      absent: 'no channel published hours for any of these periods — Uber reports hours_online '
        + 'for 9 of 241 people and none of them appear here, and the other channels report none '
        + 'at all',
      render: (x) => (x.hours_online ? (+x.hours_online).toFixed(1) : '—') },
    /* Statement and Counted, for the same reason as the driver page: these are
       report windows and they overlap, so the platform's own figure and the
       part of it that has not already been counted elsewhere are two different
       numbers. Only the second one adds up. */
    { label: 'Statement', key: 'earnings', num: true, render: (x) => money(x.earnings) },
    { label: 'Counted', key: 'counted', num: true, render: (x) => money(x.counted ?? x.earnings) },
  ], { sortable: true, sortId: 'perf', defaultSort: { key: 'period_start', dir: 'desc' },
    capped: pfTot.total > pfRows.length ? `all ${fmt(pfTot.total)} records` : null,
    /* Plan §4 #drivers: "§06 performance records get a 3px channel row
       marker in the gutter" — each record is one platform's statement. */
    rowMark: (r) => r.platform }));
  if (pfTot.total) {
    perf.body.append(el('p', 'cap',
      `Showing 25 of ${fmt(pfTot.total)} records — ${fmt(pfTot.people)} people across `
      + `${fmt(pfTot.periods)} reporting periods on ${(pfTot.platforms || []).map(sourceLabel).join(', ') || 'no platform'}, `
      + `${money(pfTot.earnings)} over ${countOf(pfTot.payout_days, 'paid day')}. `
      + 'The total counts each day once: report windows overlap where a backfill '
      + 'and a catch-up describe the same week, and adding the statements would '
      + 'count those days twice.'
      + (pf.truncated ? ' The list is the most recent periods, not all of them.' : '')));
  }
  if (ak) {
    driversAbsence(root, dir);
    pageFoot({ colophon: [windowLabel(), `${fmt(Array.isArray(dir) ? dir.length : 0)} on the books`] }, root);
  }
};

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
V.action = async (root) => (contract() ? actionContract(root) : actionClassic(root));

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
const actionModelled = (r) => r.impact_kind === 'modelled' || r.code === 'idle_vehicle';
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
      : r.entity_type === 'source' && r.entity_id
        ? `${esc(sourceLabel(String(r.entity_id).split(':')[0]))} <span class="dim">feed</span>`
        : esc(`${sentence(r.entity_type || 'fleet')} ${r.entity_id || ''}`) },
    { label: 'Computed', value: r.computed_at ? dtStr(r.computed_at) : '—',
      sub: r.window_start ? `over ${dayStr(r.window_start)} → ${dayStr(r.window_end)}` : 'current state' },
    r.impact_aed
      ? { label: 'Sized at', value: money(r.impact_aed),
          sub: actionModelled(r)
            ? 'a modelled holding cost, not a measurement'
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
        ? entity(ACTION_ENTITY_VIEW[x.entity_type], x.entity_id, x.entity_id) : esc(x.entity_id || '—')) },
    { label: 'Finding', key: 'title',
      render: (x) => `<a class="ent" href="${href('action', x.code, x.entity_id || '-')}">${esc(x.title)}</a>` },
    { label: 'Severity', key: 'severity', render: (x) => pill(x.severity, { critical: 'bad', warning: 'warn' }[x.severity]) },
    { label: 'Sized at', key: 'impact_aed', num: true,
      render: (x) => (x.impact_aed
        ? `${money(x.impact_aed)}${x.impact_kind === 'modelled' || x.code === 'idle_vehicle'
          ? '<span class="dim" title="a modelled figure, not a measurement"> modelled</span>' : ''}`
        : '<span class="ent-off" title="this rule does not size its findings in money">—</span>') },
    { label: 'Computed', key: 'computed_at', render: (x) => dtStr(x.computed_at) },
  ];
}

async function actionClassic(root) {
  const code = state.param, entityId = state.sub === '-' ? null : state.sub;
  root.innerHTML = '';
  loading(root);
  const { page, narrowed, ofCode, rows } = await actionRows(code, entityId);
  root.innerHTML = '';
  if (!rows.length) return actionNotOpen(root, page, narrowed, code, entityId);
  const r = rows[0];
  const view = ACTION_ENTITY_VIEW[r.entity_type];
  root.append(kpiRow(actionTiles(r, view)));
  const why = panel('What we found', 'The evidence behind this flag.');
  why.body.innerHTML = `<p style="margin:0">${esc(r.detail || '')}</p>`;
  root.append(why.panel);
  const act = panel('What to do', 'The smallest useful next step.');
  act.body.innerHTML = `<p style="margin:0">${esc(r.action || '')}</p>`;
  root.append(act.panel);
  const who = actionPeople(r);
  if (who) root.append(who.panel);
  if (view && r.entity_id) {
    root.append(note(`Open the ${r.entity_type} to see everything else known about it — this finding `
      + 'is one reading, and the page beside it is the rest of them.'));
  }
  /* Siblings come from the CODE, not from code-and-entity.
     This was gated on `rows.length > 1` after filtering by both, so on a page
     addressed to a specific vehicle `rows` was always exactly one and the
     panel could never render — the one place that answers "is this a fleet
     pattern or one bad car" never appeared. */
  const siblings = ofCode.filter((x) => x !== r
    && !(entityId != null && String(x.entity_id) === String(entityId)));
  if (siblings.length) {
    const more = panel('The same rule elsewhere',
      `${countOf(siblings.length, 'other open finding')} from this rule — one bad asset and a fleet-wide `
      + 'pattern need different responses, and the count is how you tell them apart.');
    more.body.append(tableFrom(siblings, siblingCols(), { sortable: true, sortId: 'sibling' }));
    root.append(more.panel);
  }
  return { title: r.title };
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
V.messages = async (root) => (await page('messages')).renderMessages(root, state.param, state.sub);
V.payouts = async (root) => (await page('payouts')).renderPayouts(root);
V.identity = async (root) => (await page('identity')).renderIdentity(root);
V.provenance = async (root) => (await page('provenance')).renderProvenance(root);
/* The first screen: the fleet as a ledger rather than as a trip count. */
V.unit = async (root) => (await page('unit')).renderEconomics(root);
V['top-performers'] = async (root) => (await page('top-performers')).renderPerformers(root, 'top');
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
V['hr-roster'] = async (root) => (await page('hr-roster')).renderHrRoster(root);
V['driver-category'] = async (root) => (await page('driver-category')).renderDriverCategory(root, state.param, state.sub);
V.deposits = async (root) => (await page('deposits')).renderDeposits(root);
V.where = async (root) => (await page('where')).renderWhere(root);
V.income = async (root) => (await page('income')).renderIncome(root);
V.advances = async (root) => (await page('advances')).renderAdvances(root);
V.salary = async (root) => (await page('salary')).renderSalary(root);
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

V.vehicles = async (root) => {
  const gen = currentGen();
  const { renderVehicleDirectory, vdirTail } = await page('vehicles');
  /* /api/vehicles is not fetched at all any more.
     ───────────────────────────────────────────────────────────────────────
     It cost 12.2s cold at a 365-day window — of a 43.7s page — and everything
     this view took from it (plate, trips, and a total) is already on
     /api/vehicles/directory, which the directory above has just fetched for
     all 140 vehicles. The two were also awaited in sequence, so the second
     request did not start until the first finished. The directory's rows are
     reused and the tier request now runs alongside it. */
  const dirP = renderVehicleDirectory(root);
  const tierP2 = q('/api/product/by-vehicle').catch(() => []);
  const rows = (await dirP) || [];
  if (!alive(gen)) return;
  answer(root, 'vehicles', { rows });
  const spread = panel('Fleet spread', 'How trips are spread across the fleet. A long tail means cars carrying no work.');
  root.append(spread.panel); loading(spread.body);
  const tierP = panel('Which assets serve which tier',
    'Uber Black and Comfort earn several times what UberX does per trip, so tier is an allocation decision. This is which cars are actually taking that work.');
  root.append(tierP.panel); loading(tierP.body);

  const byTier = await tierP2;
  if (!alive(gen)) return;
  const earning = rows.filter((r) => (+r.trips || 0) > 0)
    .sort((a, b) => (+b.trips || 0) - (+a.trips || 0));
  /* A vehicle is not a channel: ink bars under the page contract. */
  hbars(spread.body, earning.slice(0, 14).map((r) => ({ label: r.plate, n: +r.trips || 0 })), { ...(contract() ? { color: '--mk-fill' } : { seq: true }), signed: false,
    onClick: (d) => { location.hash = href('vehicle', d.label); } });
  /* Out of the CARS, not every plate with a record (FIXLIST V2). */
  const carsN = rows.filter((r) => r.vin).length;
  spread.body.append(el('p', 'cap', earning.length > 14
    ? `The 14 busiest of ${fmt(earning.length)} vehicles with a booking in this range; the fleet is `
      + `${fmt(carsN)} cars. Every one of them is in the directory above.`
    : `Every one of the ${fmt(earning.length)} vehicles with a booking in this range; the fleet is `
      + `${fmt(carsN)} cars.`));

  tierP.body.innerHTML = '';
  if (!byTier.length) {
    tierP.body.append(note('No product tier recorded against vehicles in this range. Uber names the tier on each trip, so this fills in with the Uber feed.'));
  } else {
    // Pivot to one row per plate, one column per tier — the shape that answers
    // "is the premium work concentrated, and on which cars".
    const tiers = [...new Set(byTier.map((r) => r.product))]
      .sort((a, b) => byTier.filter((x) => x.product === b).reduce((s, x) => s + x.trips, 0)
                    - byTier.filter((x) => x.product === a).reduce((s, x) => s + x.trips, 0))
      .slice(0, 6);
    const byPlate = new Map();
    for (const r of byTier) {
      const cur = byPlate.get(r.plate) || { plate: r.plate, total: 0 };
      cur[r.product] = r.trips; cur.total += r.trips;
      // Custody comes back on every row for the plate; keep the first.
      if (!cur.driver_refs) { cur.driver_refs = r.driver_refs; cur.driver_n = r.driver_n; }
      byPlate.set(r.plate, cur);
    }
    /* The concentration sentence is computed over ALL vehicles; the slice is
       for the table only. Computing it over the visible 30 made both the count
       and the share wrong, and wrong in the direction that makes the fleet look
       more concentrated than it is — which is that sentence's whole point. */
    const allPlates = [...byPlate.values()].sort((a, b) => b.total - a.total);
    const pivot = allPlates.slice(0, 30);
    tierP.body.append(tableFrom(pivot, [
      { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Driven by', key: 'driver_refs', render: (r) => custody(r)
        + (r.driver_n > (r.driver_refs || []).length
          ? ` <span class="dim">+${fmt(r.driver_n - (r.driver_refs || []).length)}</span>` : '') },
      /* tierLabel, not the raw key: the hotel channel's product names are
         database enums (drop_off, pick_and_drop) and they were sitting in the
         header row beside Uber's Comfort and Black. */
      ...tiers.map((t) => ({ label: tierLabel(t), key: t, num: true,
        absent: `no vehicle in this table took a ${tierLabel(t)} booking in this window — the `
          + 'column is here because some vehicle on the fleet did',
        render: (r) => (r[t] ? `${fmt(r[t])}<span class="dim"> · ${Math.round((r[t] / r.total) * 100)}%</span>` : '—') })),
      { label: 'Total', key: 'total', num: true, render: (r) => fmt(r.total) },
    ], { sortable: true, sortId: 'vtier', defaultSort: { key: 'total', dir: 'desc' } }));
    if (allPlates.length > pivot.length) {
      tierP.body.append(el('p', 'cap',
        `Showing the ${fmt(pivot.length)} busiest of ${fmt(allPlates.length)} vehicles.`));
    }
    // Concentration is the actionable part: a premium tier served by two cars
    // is a single point of failure for the fleet's best-earning work.
    const premium = tiers.find((t) => /black|lux|premier|comfort/i.test(t));
    if (premium) {
      const serving = allPlates.filter((r) => r[premium]).sort((a, b) => (b[premium] || 0) - (a[premium] || 0));
      const total = serving.reduce((a, r) => a + r[premium], 0);
      const topTwo = serving.slice(0, 2).reduce((a, r) => a + r[premium], 0);
      tierP.body.append(el('p', 'cap',
        `${countOf(serving.length, 'vehicle')} took ${esc(premium)} work. ` +
        (serving.length && total
          ? `The top two carried ${Math.round((topTwo / total) * 100)}% of it` +
            (serving.length <= 3 ? ' — losing one of those cars takes most of the tier with it.' : '.')
          : '')));
    }
  }
  if (contract()) vdirTail(root, rows);
};

// The per-vehicle pages. `state.param` is the plate, `state.sub` is the tab.
V.vehicle = async (root) => (await page('vehicle')).renderVehicle(root, state.param, state.sub || 'overview');

/* Platforms — three pages, because "which channel" and "which product on that
   channel" and "how much demand we turned away" are three different questions
   and only the first was being asked. */
const PLATFORM_TABS = [
  { id: 'share', label: 'Share', ic: '◨' },
  { id: 'tiers', label: 'Product tiers', ic: '◆' },
  { id: 'funnel', label: 'Acceptance funnel', ic: '⌁' },
];
V.platforms = async (root) => {
  const tab = PLATFORM_TABS.some((t) => t.id === state.param) ? state.param : 'share';
  root.append(tabBar(PLATFORM_TABS, tab, (id) => href('platforms', id === 'share' ? null : id)));
  const host = el('div', 'stack'); root.append(host);
  if (tab === 'tiers') return platformTiers(host);
  if (tab === 'funnel') return platformFunnel(host);
  return platformShare(host);
};

async function platformShare(root) {
  /* Under the page contract (plan §4 platforms/share): a 00 band (the
     verdict, its sub corrected, and tiles); the dominance bar — still the
     dashboard's channel filter — as 01; completion and trip length by
     channel; the fleet split as a two-part bar in ink and grey; the coverage
     table unchanged; a † band. */
  const ak = contract();
  const band = ak ? el('section', 'cband') : null;
  if (ak) { band.append(secHead('00', 'At a glance', windowLabel())); root.append(band); }
  const vHost = el('div'); (ak ? band : root).append(vHost);
  const shareTiles = ak ? el('div') : null;
  if (ak) band.append(shareTiles);
  const barP = ak ? panel('Every booking, by channel', 'Choose a channel to filter the whole dashboard to it.', 'plat-share') : null;
  const doneP = ak ? panel('Completion by channel, against the fleet', 'Each channel\u2019s completed share of its own bookings, in points against the fleet\u2019s.', 'plat-done') : null;
  const kmP = ak ? panel('How far a booking goes, by channel', 'Mean km per booking that carries a distance.', 'plat-km') : null;
  if (ak) { root.append(barP.panel); const g = el('div', 'grid g2'); g.append(doneP.panel, kmP.panel); root.append(g); }
  /* There is no "Trips by platform" panel any more. It held a donut of the
     same byPlat the dominant bar in vHost above already draws, under a caption
     — "Share of total volume" — that is a description of the bar. Two pictures
     of one number, a hand's width apart. */
  const fleetMix = panel('Trips by fleet', `${esc(fleetNames(' vs '))} — the businesses on these credentials`);
  root.append(fleetMix.panel);
  const cov = panel('Coverage & history depth', 'What each source has actually delivered'); root.append(cov.panel);
  [fleetMix.body, cov.body].forEach(loading);
  /* qAll, not api and not q.
     ─────────────────────────────────────────────────────────────────────────
     Bare api() sent no range, and /api/platforms is explicit about what that
     means: `windowed` comes back false and window_bookings is the OPEN window,
     identical to the all-time figure — "a page that drew it as this month would
     be wrong". So the range selector above this table governed nothing a reader
     could see, and the per-window count the endpoint has always returned could
     not be drawn.

     q() would send the window AND the platform/fleet chips, which would cut
     this table down to the one channel selected — on the page whose subject is
     which channels exist and what each carries. qAll sends the window and not
     the chips, which is exactly the shape this table needs. */
  const [byPlat, byFleet, plats] = await Promise.all([q('/api/mix', { by: 'platform' }), q('/api/mix', { by: 'fleet' }), qAll('/api/platforms')]);
  /* The contract's extra reads: the fleet's kpis and one per channel for its
     completion (plan: "one call per channel, no new endpoint"). */
  const [shareK, perK] = ak ? await Promise.all([
    q('/api/kpis').catch(() => null),
    Promise.all(byPlat.map((r) => q('/api/kpis', { platform: r.label }).then((k) => [r.label, k]).catch(() => [r.label, null]))),
  ]) : [];
  /* Clicking a slice used to open a modal listing that platform's drivers. It
     now sets the platform filter and goes to the driver directory — the same
     answer, on a page with the search box, the compliance columns and an
     address that carries the filter with it. */
  /* ── one bar, not a ring ────────────────────────────────────────────────
     The shape of this fact is "one of these is almost all of it", and a
     six-colour donut makes a reader measure angles to discover that. The bar
     names the leader inside itself and lists what every other channel is
     worth underneath, with the ones that report NOTHING kept in the list —
     a channel absent from a chart reads as a channel that does not exist,
     and Bolt existing and delivering nothing is a fact about this fleet. */
  {
    const v = fleetVerdict({ kpis: { trips: byPlat.reduce((a, r) => a + shareOf(r), 0) }, daily: [], byPlatform: byPlat });
    const total = v.charted;
    const dead = plats.filter((r) => !byPlat.some((b) => b.label === r.platform)
      && !(+r.window_bookings));
    const deadNames = [...new Set(dead.map((r) => sourceLabel(r.platform)))];
    const vd = {
      claim: v.branch === 'single-channel'
        ? `This is a single-channel fleet — ${sourceLabel(v.lead.label)} is ${v.leadPct}% of the work`
        : `${fmt(total)} bookings across ${byPlat.length} ${plural(byPlat.length, 'channel')}`,
      figure: v.branch === 'single-channel' ? `${v.leadPct}%` : fmt(total),
      unit: v.branch === 'single-channel' ? `on ${sourceLabel(v.lead.label)}` : 'bookings',
      meta: `${fmt(total)} bookings this window`,
      /* BY CHANNEL, not by row. `plats` has one row per platform PER FLEET, so
         a feed configured on both businesses is two rows with one name and the
         sentence read "FMS telematics, FMS telematics are configured and have
         delivered nothing". A reader is being told which channels are silent;
         which of the two companies each is silent on is a different question
         and the table below answers it. */
      sub: deadNames.length
        ? `${andList(deadNames)} `
          + `${deadNames.length === 1 ? 'is configured and has' : 'are configured and have'} delivered nothing `
          + 'in this window — every rate computed "per platform" for those is arithmetic over no rows.'
        : 'Every configured channel delivered bookings in this window.',
      recommend: v.branch === 'single-channel'
        ? `Any figure this product reports "per platform" is ${sourceLabel(v.lead.label)}'s figure for `
          + `${v.leadPct}% of its weight. Read the others as samples, not as rates.`
        : null,
    };
    /* THE PLAN'S FIX, under the contract: "configured and has delivered
       nothing" is not the true reason for FMS — `dead` is keyed on
       window_bookings, and the tracker files journeys, not bookings (21,354
       of them over thirty days, /api/kpis). The old skin keeps its sentence. */
    if (ak) vd.sub = shareSub(dead, shareK);
    verdict(vHost, vd);
    if (ak) shareGlance(shareTiles, { v, total, vd, K: shareK, perK, byPlat });
    /* One bar, and it is the control. This page used to draw the same byPlat
       twice — this bar, and a donut immediately under it — with the bar's own
       caption reading "click a slice below", sending the reader past the
       better picture to the one that happened to be clickable. The bar shows
       what this page is about (one channel carries almost all of the work) at
       a glance, where a donut asks somebody to compare arc lengths; so the bar
       became the control and the donut went. */
    dominantBar(ak ? barP.body : vHost, byPlat.map((r, i) => ({
      label: sourceLabel(r.label), key: r.label, value: shareOf(r), cls: `c${i + 1}`,
      token: sourceToken(r.label),
      note: r.revenue ? `${money(r.revenue)} reported` : 'reports no money on the trip',
    })).concat([...new Map(dead.map((r) => [r.platform, r])).values()].map((r) => ({
      label: sourceLabel(r.platform), key: r.platform, value: 0, cls: 'dead',
      note: 'no booking in this window',
    }))), {
      total,
      unitLabel: `${fmt(total)} bookings this window · choose a channel to filter the whole dashboard to it`,
      /* A channel that delivered nothing in this window is still a real
         filter — "show me Bolt" answering "Bolt did nothing here" is the
         answer, and it is one an operator chasing a dead credential wants. */
      onClick: (d) => setFilter({ platform: d.key, view: 'drivers', param: null, sub: null }),
    });
  }

  /* The donut that used to sit here has gone. It drew the same byPlat as the
     dominant bar above, in the same window, on the same screen — the page's
     one main fact stated twice — and it was the weaker telling of it: this
     fleet is 93% one channel, which a full-width bar shows instantly and a
     donut turns into a comparison of arc lengths. It survived only because it
     was the sole thing on the page a reader could click. The bar carries that
     now, so the duplicate has nothing left to justify it. */
  if (ak) {
    /* Two fleets are not two channels: a two-part bar in ink and grey. */
    donut(fleetMix.body, byFleet, { as: 'bar100', colorFor: (d, i) => (i === 0 ? '--ink' : '--grey') });
    shareCharts(doneP, kmP, { K: shareK, perK, byPlat });
  } else donut(fleetMix.body, byFleet);
  cov.body.innerHTML = '';
  /* Two different counts, kept apart. This table's number is over the WHOLE
     record and over raw rows — telematics twins of bookings already counted
     under Uber included — while the bar above it is bookings in the window.
     They were both headed "Trips": 166,579 against 11,092 on one screen, with
     41,809 of the difference being the same journeys counted twice. */
  const hasSplit = plats.some((r) => r.bookings != null || r.rows_seen != null);
  cov.body.append(tableFrom(plats, [
    { label: 'Platform', key: 'platform',
      render: (r) => `<a class="ent" href="${hrefFilter('revenue', { platform: r.platform })}">${esc(sourceLabel(r.platform))}</a>` },
    { label: 'Fleet', key: 'fleet_id', render: (r) => esc(sourceLabel(r.fleet_id)) },
    ...(hasSplit
      ? [{ label: 'Bookings, all time', key: 'bookings', num: true,
        render: (r) => (r.bookings == null
          ? '<span class="ent-off" title="this source reports no bookings — it is a telematics feed">—</span>'
          : fmt(r.bookings)) },
      { label: 'Rows stored', key: 'rows_seen', num: true, render: (r) => fmt(r.rows_seen ?? r.trips) }]
      : [{ label: 'Rows stored, all time', key: 'trips', num: true, render: (r) => fmt(r.trips) }]),
    /* …and what the channel did in the window the reader chose.
       ─────────────────────────────────────────────────────────────────────
       Every column here is all-time and says so, which is honest — and it left
       the range selector above governing nothing a reader could see. Narrow to
       seven days and Uber/Ecosine still read 166,814. /api/platforms has
       returned window_bookings all along (7,571 against those 166,814 over
       thirty days); this is the column that makes the control mean something,
       and the one that lets the table be compared with the bar above it,
       which has always been the window. */
    /* Only when a range was actually supplied. `windowed` false means the
       endpoint answered over the open window and this column would be the
       all-time figure under a heading claiming otherwise — the server says so
       in its own comment, and it was right. */
    ...(plats.some((r) => r.windowed && r.window_bookings != null)
      ? [{ label: 'Bookings in this window', key: 'window_bookings', num: true,
        absent: 'this endpoint reports no per-window count',
        render: (r) => (r.window_bookings == null
          ? '<span class="ent-off" title="this source reports no bookings in any window — it is a telematics feed">—</span>'
          : `${fmt(r.window_bookings)}${r.bookings
            ? `<span class="dim"> · ${pct((r.window_bookings / r.bookings) * 100, 1)} of all time</span>` : ''}`) }]
      : []),
    /* Raw ISO strings in a product that writes dates as "Aug 21, 2025"
       everywhere else, including the columns immediately beside these. */
    { label: 'Earliest', key: 'earliest', render: (r) => dateStr(r.earliest) },
    { label: 'Latest', key: 'latest', render: (r) => dateStr(r.latest) },
  ], { sortable: true, sortId: 'cov', defaultSort: { key: hasSplit ? 'bookings' : 'trips', dir: 'desc' } }));
  cov.body.append(note((hasSplit
    ? 'The all-time columns are over the whole record and do not match the bar above, which is this '
      + 'window; the window column beside them does. '
    : 'Counts are over the whole record, not this window, and they count stored ROWS — an FMS row is '
      + 'the telematics twin of a booking another channel already reported, so adding this column up '
      + 'double-counts every tracked journey. That is why it does not match the bar above. ')
    + 'A source that stopped mid-window still shows its full count here; Collection gaps shows which '
    + 'days it actually collected.'));
  const configured = ['uber', 'yango', 'bolt', 'hotel', 'fms'];
  const seen = new Set(plats.map((r) => r.platform));
  const dark = configured.filter((p) => !seen.has(p));
  if (dark.length) {
    /* A channel with no row is invisible in a table built from the rows. It is
       also the most important row on the page: it is the one that says a
       collector is refused rather than that a channel is quiet. */
    cov.body.append(note(`${dark.map(sourceLabel).join(', ')} ${plural(dark.length, 'has', 'have')} `
      + 'no stored row at all — not a quiet channel, a collector that is not getting in. '
      + 'Data sources names the refusal.', 'warn'));
  }
  if (ak) shareAbsence(root, { dark, K: shareK, plats });
}

/* ── #platforms under the page contract ────────────────────────────────────
   share: 00 the verdict, then bookings across every channel (the hero), the
   leading channel's share, the best and the worst channel's completion
   against the fleet (in points, signed), work turned down; any tile that
   repeats the verdict's figure is not drawn (ruling 7). 01 the dominance bar
   (still the control), 02 completion by channel, 03 mean km by channel, 04
   the fleets as a two-part bar, 05 coverage unchanged, †. */
function shareSub(dead, K) {
  const tracker = [...new Set(dead.filter((r) => r.platform === 'fms').map((r) => r.platform))];
  const quiet = [...new Set(dead.filter((r) => r.platform !== 'fms').map((r) => sourceLabel(r.platform)))];
  const bits = [];
  if (quiet.length) {
    bits.push(`${andList(quiet)} ${quiet.length === 1 ? 'is configured and has' : 'are configured and have'} delivered no booking `
      + 'in this window — every rate computed "per platform" for those is arithmetic over no rows.');
  }
  if (tracker.length) {
    bits.push(`FMS telematics files journeys, not bookings${K?.telematics_journeys != null ? ` — ${fmt(K.telematics_journeys)} of them in this window` : ''}; `
      + 'it is the tracker behind the channels, not a channel of its own.');
  }
  return bits.length ? bits.join(' ') : 'Every configured channel delivered bookings in this window.';
}
function shareGlance(host, { v, total, vd, K, perK, byPlat }) {
  const fleet = K?.completion_pct != null ? +K.completion_pct : null;
  const rates = (perK || []).filter(([, k]) => k?.completion_pct != null && +k.bookable_trips > 0)
    .map(([p, k]) => ({ p, r: +k.completion_pct, n: +k.bookable_trips })).sort((a, b) => b.r - a.r);
  const best = rates[0], worst = rates[rates.length - 1];
  const vs = (x) => (fleet == null ? null : { value: x.r - fleet, unit: 'points', of: 'against the fleet', d: 1 });
  const tiles = [
    { label: 'Bookings across every channel', value: fmt(total), hero: true,
      sub: `${countOf(byPlat.length, 'channel')}${K?.telematics_journeys != null ? ` · the tracker's ${fmt(K.telematics_journeys)} journeys are not bookings` : ''}` },
    v.lead ? { label: `${sourceLabel(v.lead.label)}'s share`, value: `${v.leadPct}%`, sub: `${fmt(shareOf(v.lead))} of the bookings` } : null,
    best && rates.length > 1 ? { label: 'Best completion', value: pct(best.r, 1), sub: `${sourceLabel(best.p)}, over ${fmt(best.n)} bookings`, delta: vs(best) }
      : { label: 'Best completion', na: K ? 'fewer than two channels report an outcome in this window' : 'the window\u2019s figures did not load' },
    worst && rates.length > 1 ? { label: 'Worst completion', value: pct(worst.r, 1), sub: `${sourceLabel(worst.p)}, over ${fmt(worst.n)} bookings`, delta: vs(worst) }
      : { label: 'Worst completion', na: K ? 'fewer than two channels report an outcome in this window' : 'the window\u2019s figures did not load' },
    K?.declined_offers != null ? { label: 'Work turned down', value: fmt(K.declined_offers), sub: 'offers a driver declined, from the channels that file offers' }
      : { label: 'Work turned down', na: K ? 'no channel in this window files an offer it could decline' : 'the window\u2019s figures did not load' },
  ].filter(Boolean);
  const { tiles: shown } = notRepeated(tiles, vd.figure);
  if (shown.length && !shown.some((t) => t.hero)) shown[0] = { ...shown[0], hero: true };
  glance(host, shown);
}
function shareCharts(doneP, kmP, { K, perK, byPlat }) {
  const fleet = K?.completion_pct != null ? +K.completion_pct : null;
  const rows = (perK || []).filter(([, k]) => k?.completion_pct != null && +k.bookable_trips > 0);
  if (fleet == null || !rows.length) empty(doneP.body, 'No channel reports an outcome in this window.');
  else {
    hbars(doneP.body, rows.map(([p, k]) => ({ label: `${sourceLabel(p)} · ${pct(+k.completion_pct, 1)}`, n: +(+k.completion_pct - fleet).toFixed(1) }))
      .sort((a, b) => b.n - a.n), { signed: true, color: '--mk-fill', negColor: '--mk-neg', valueFmt: (x) => `${fmt(x, 1)} pts`,
        legend: [['--mk-fill', 'above the fleet'], ['--mk-neg', 'below the fleet']] });
    doneP.body.append(el('p', 'cap', esc(`The fleet completes ${pct(fleet, 1)} of its bookings.`)));
  }
  const km = byPlat.filter((r) => r.avg_km != null);
  if (!km.length) empty(kmP.body, 'No booking in this window carries a distance.');
  else hbars(kmP.body, [...km].sort((a, b) => b.avg_km - a.avg_km).map((r) => ({ label: sourceLabel(r.label), n: +r.avg_km, plat: r.label })),
    { signed: false, colorFor: (d) => sourceToken(d.plat), valueFmt: (x) => `${fmt(x, 1)} km` });
}
function shareAbsence(root, { dark, K, plats }) {
  const tracker = plats.filter((r) => r.platform === 'fms');
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Feeds refusing to collect', fig: dark.length ? andList(dark.map(sourceLabel)) : 'None',
      why: dark.length ? 'No stored row at all — a collector that is not getting in, not a quiet channel. Data sources names the refusal.'
        : 'Every configured channel has stored rows.' },
    { label: 'Car tier off Uber', fig: null, none: 'Not filed',
      why: 'Only Uber files the tier a rider asked for; the hotel files a booking type, not a car tier.' },
    { label: 'Offers nobody files', fig: null, none: 'Not filed',
      why: 'Only the channels whose driver report carries offered and accepted counts can say what was turned down; the rest file the booking and nothing before it.' },
    { label: 'The tracker as a channel', fig: K?.telematics_journeys != null ? `${fmt(K.telematics_journeys)} journeys` : (tracker.length ? 'Journeys' : 'None'),
      why: 'FMS telematics sees where the cars went, not what anybody booked, so it carries no booking and no share.' },
  ]);
  pageFoot({ colophon: [windowLabel(), 'every channel'] }, root);
}

/* Uber's consumer tier is this fleet's limousine product mix. The export
   carries no fare, so this page deliberately holds no money: a tier table with
   invented revenue would be worse than no tier table. */
async function platformTiers(root) {
  /* Under the page contract (plan §4 platforms/tiers): the four tiles as a
     00 band, premium share the hero; 01 which car the rider asked for (one
     more read, /api/mix?by=product); the daypart table, the gap bars in ink
     and the vehicle table unchanged; the deliberate no-revenue note kept. */
  const ak = contract();
  loading(root);
  const [t, mix, prodMix] = await Promise.all([q('/api/tiers/by-vehicle'), q('/api/tiers/mix', { by: 'daypart' }),
    ak ? q('/api/mix', { by: 'product' }).catch(() => null) : null]);
  root.innerHTML = '';
  if (!t.vehicles.length) return empty(root, 'No Uber trip with a vehicle in this range');
  /* The registry's predicate, not a second copy of it. A tile and the list
     behind it agreeing today because both were written from the same sentence
     is not the same as their being unable to disagree. */
  const under = membersOf('tiers-behind', t)
    .sort((a, b) => b.premium_gap_pct - a.premium_gap_pct);
  const TIER_TILES = [
    { label: 'Premium share', value: pct(t.fleet_premium_pct, 1), sub: 'Black and Comfort, fleet-wide' },
    { label: 'Vehicles carrying Uber work', value: fmt(t.vehicles.length) },
    /* Benchmarked against the BEST car of the model, so by construction almost
       everybody is behind it — one car per model defines the bar and every
       other one falls short of it. That is a distance, not a shortfall, and
       painting it amber turned an arithmetic identity into 58 findings. */
    { label: 'Behind the best car of their own model', value: fmt(under.length),
      sub: `of ${fmt(t.vehicles.length)} carrying Uber work — the benchmark is one car per model, `
        + 'so most are behind it by construction',
      cohort: under.length ? 'tiers-behind' : null },
    { label: 'Largest shortfall', value: under.length ? pct(under[0].premium_gap_pct, 1) : '—',
      sub: under.length ? `${under[0].plate} · ${under[0].model_key}` : null },
  ];
  if (ak) tiersGlance(root, TIER_TILES, under, prodMix);
  else root.append(kpiRow(TIER_TILES));
  const g = el('div', 'grid g2'); root.append(g);
  /* The daypart was fetched and then rolled away.
     The panel is titled "Tier by time of day" and drew a plain tier donut with
     the daypart summed out of it — the one dimension the request exists to
     ask for. It is a matrix now: one row per daypart, the tier split inside
     it, and the average trip length that decides whether a tier is worth
     chasing in that hour. */
  const tp = panel('Tier by time of day',
    'Which tiers run in which part of the day. Reading across a row says what a shift is made of; '
    + 'reading down a column says when a tier actually happens.');
  const dayparts = [...new Set(mix.map((r) => r.label))];
  const tiers2 = [...new Set(mix.map((r) => r.tier))]
    .sort((a, b) => mix.filter((x) => x.tier === b).reduce((s, x) => s + x.n, 0)
                  - mix.filter((x) => x.tier === a).reduce((s, x) => s + x.n, 0));
  if (!mix.length) empty(tp.body, 'No Uber trip in this range carries both a tier and an hour');
  else {
    const rows2 = dayparts.map((dp) => {
      const cells = mix.filter((r) => r.label === dp);
      const total = cells.reduce((a, r) => a + r.n, 0);
      const km = cells.reduce((a, r) => a + (+r.avg_km || 0) * r.n, 0);
      const row = { label: dp, total, avg_km: total ? km / total : null };
      tiers2.forEach((t2) => { row[t2] = cells.find((r) => r.tier === t2)?.n || 0; });
      return row;
    }).sort((a, b) => b.total - a.total);
    tp.body.append(tableFrom(rows2, [
      /* The endpoint returns 'evening', 'morning' — lowercase keys, printed raw
         in a column whose every neighbour is a sentence-cased heading. */
      { label: 'Time of day', key: 'label',
        render: (r) => esc(String(r.label || '').replace(/^./, (c) => c.toUpperCase())) },
      ...tiers2.map((t2) => ({ label: t2, key: t2, num: true,
        render: (r) => (r[t2]
          ? `${fmt(r[t2])}<span class="dim"> · ${Math.round((r[t2] / r.total) * 100)}%</span>`
          : '<span class="ent-off" title="no trip of this tier in this part of the day">—</span>') })),
      { label: 'Trips', key: 'total', num: true, render: (r) => fmt(r.total) },
      { label: 'Avg trip', key: 'avg_km', num: true,
        render: (r) => (r.avg_km ? `${fmt(r.avg_km, 1)} km`
          : '<span class="ent-off" title="no trip here carries a usable distance">—</span>') },
    ], { compact: true, sortable: true, sortId: 'tiermix', defaultSort: { key: 'total', dir: 'desc' } }));
    const best = {};
    mix.filter((r) => /black|comfort|lux|premier/i.test(r.tier))
      .forEach((r) => { best[r.label] = (best[r.label] || 0) + r.n; });
    const top = Object.entries(best).sort((a, b) => b[1] - a[1])[0];
    tp.body.append(el('p', 'cap', top
      ? `Premium work concentrates in ${esc(top[0])} (${fmt(top[1])} trips). Tier is an allocation `
        + 'decision, and this is the hour to make it in.'
      : 'No premium tier ran in this window, in any part of the day.'));
  }
  g.append(tp.panel);
  const gp = panel('Gap to the best car of the same model',
    'Not a shortfall against a standard — the benchmark IS one of these cars, so the leader is at zero '
    + 'and everybody else is behind by definition. Useful as a spread, not as a list of failures.');
  if (under.length) {
    hbars(gp.body, under.slice(0, 12).map((v) => ({ label: `${v.plate} · ${v.model_key}`, n: v.premium_gap_pct })),
      { valueFmt: (v) => `${fmt(v, 1)} pts`, signed: false, ...(ak ? { color: '--mk-fill' } : {}),
        onClick: (d) => { location.hash = href('vehicle', String(d.label).split(' · ')[0]); } });
  } else empty(gp.body, 'Every car is carrying as much premium work as its model does elsewhere');
  g.append(gp.panel);

  const tvp = panel(`Every vehicle carrying Uber work — ${countOf(t.vehicles.length, 'vehicle')}`,
    'Premium is Black plus Comfort as a share of that car\u2019s own Uber trips. The benchmark is the '
    + 'best-performing car of the same model, so most cars are behind it by construction — the size of '
    + 'the shortfall is the number worth reading, not its sign.');
  root.append(tvp.panel);
  tvp.body.append(tableFrom(t.vehicles, [
    { label: 'Vehicle', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    /* Who ran the car over this window. A shortfall against the same model
       elsewhere is a finding about how the car is being dispatched and driven,
       and until this column existed the row named only the asset — so acting
       on it meant opening the vehicle page to work out who to talk to. */
    { label: 'Driven by', key: 'driver_refs', render: (r) => custody(r)
      + (r.driver_n > (r.driver_refs || []).length
        ? ` <span class="dim">+${fmt(r.driver_n - (r.driver_refs || []).length)} more</span>` : '') },
    { label: 'Model', key: 'model_key', render: (r) => esc([r.year, r.make, r.model].filter(Boolean).join(' ') || '—') },
    { label: 'Trips', key: 'trips', num: true },
    { label: 'Black', key: 'black', num: true },
    { label: 'Comfort', key: 'comfort', num: true },
    { label: 'Electric', key: 'electric', num: true },
    { label: 'UberX', key: 'uberx', num: true },
    { label: 'Premium', key: 'premium_pct', num: true, render: (r) => pct(r.premium_pct, 1) },
    /* BOTH OF THESE REST ON A TRIP FLOOR, AND SAY SO WHEN NOBODY CLEARS IT.
       ─────────────────────────────────────────────────────────────────────
       A share over three trips is not a share, so the benchmark is taken over
       cars with at least `premium_min_trips` of them. That is a sample-size
       guard rather than a windowed one — but this page's default window is the
       calendar month, and on its first days no car has twenty Uber trips yet,
       so BOTH columns were empty on every row with nothing saying why.
       bin/render-audit.mjs reported them as dead columns over 69 rows.

       The floor and the count that cleared it come from the endpoint now
       rather than being written into a tooltip here, so the sentence cannot
       drift from the arithmetic it describes. */
    { label: 'Best of this model', key: 'model_best_pct', num: true,
      absent: `no car has the ${fmt(t.premium_min_trips || 20)} Uber trips this comparison needs `
        + 'in this window — a share over a handful of trips is not a share',
      render: (r) => (r.model_best_pct == null
        ? `<span class="ent-off" title="no car of this model has ${fmt(t.premium_min_trips || 20)} trips in this window">—</span>`
        : pct(r.model_best_pct, 1)) },
    // Not painted as a warning: the leader defines the benchmark, so a gap is
    // a distance from the front of the field and not a failure to meet a bar.
    { label: 'Behind by', key: 'premium_gap_pct', num: true,
      absent: `no car is measurably behind the best of its own model — either none has the `
        + `${fmt(t.premium_min_trips || 20)} trips this needs in this window, or no model has two `
        + 'cars far enough apart to report',
      render: (r) => (r.premium_gap_pct == null
        ? `<span class="ent-off" title="fewer than ${fmt(t.premium_min_trips || 20)} trips, or no other car of this model">—</span>`
        : `${pct(r.premium_gap_pct, 1)} pts`) },
    { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km) },
    { label: 'Avg km', key: 'avg_km', num: true, render: (r) => fmt(r.avg_km, 1) },
  ], { sortable: true, sortId: 'tiers', defaultSort: { key: 'trips', dir: 'desc' } }));
  root.append(note(`No revenue column here is deliberate. ${UBER_FARE_WHY}, so until every week is `
    + 'collected a per-tier revenue figure would cover some tiers and not others — and the mix itself '
    + 'is the lever anyway: the same car, the same hour, a different tier.'));
  if (ak) pageFoot({ colophon: [windowLabel(), `${fmt(t.vehicles.length)} vehicles`] }, root);
}
/* tiers: the old tiles in a band (premium share the hero, no "—": the
   largest shortfall is ABSENT with its reason when no car is behind), then
   01 which car the rider asked for — Uber bookings per tier, with the mean
   km a trip of that tier runs. */
function tiersGlance(root, TIER_TILES, under, prodMix) {
  const band = el('section', 'cband');
  const tiles = el('div');
  band.append(secHead('00', 'At a glance', windowLabel()), tiles);
  root.append(band);
  glance(tiles, TIER_TILES.map((x, i) => (x.label === 'Largest shortfall' && !under.length
    ? { label: x.label, na: 'no car is measurably behind the best of its own model in this window' }
    : { ...x, tone: null, hero: i === 0 })));
  const p = panel('Which car the rider asked for', 'Bookings per tier, with the mean km a trip of that tier runs.', 'tiers-asked');
  root.append(p.panel);
  const rows = (Array.isArray(prodMix) ? prodMix : []).filter((r) => +r.n > 0);
  if (!rows.length) { empty(p.body, prodMix ? 'No booking in this window names a tier.' : 'The tier mix did not load.'); return; }
  hbars(p.body, [...rows].sort((a, b) => b.n - a.n).map((r) => {
    const [plat, tier] = String(r.label || '').split(/:\s*/);
    return { label: `${tier ? `${sourceLabel(plat)} · ${tierLabel(tier)}` : sourceLabel(r.label)}${r.avg_km != null ? ` · ${fmt(r.avg_km, 1)} km` : ''}`, n: +r.n };
  }), { signed: false, color: '--mk-fill' });
}

/* Yango and Bolt report what a trip table cannot: how many jobs were offered
   and who turned them down. It is the only place lost demand is visible. */
async function platformFunnel(root) {
  /* Under the page contract (plan §4 platforms/funnel): the five tiles as a
     00 band, what any channel says about work turned down as 01 (from
     /api/kpis), the table and its reasons unchanged. */
  const ak = contract();
  loading(root);
  const [res, funK] = await Promise.all([q('/api/funnel/drivers'), ak ? q('/api/kpis').catch(() => null) : null]);
  // {rows,total,shown,truncated} when the endpoint says so; a bare array before.
  const rows = Array.isArray(res) ? res : (res.rows || []);
  const total = Array.isArray(res) ? null : res.total;
  root.innerHTML = '';
  const live = rows.filter((r) => r.offered != null);
  if (!live.length) {
    root.append(note('No channel in this window reported an offer count. Only Yango and Bolt publish '
      + 'one, and they publish it per period rather than per trip — widen the range, or check that '
      + 'those collectors are running.'));
    return;
  }
  const sum = (k) => live.reduce((a, r) => a + (+r[k] || 0), 0);
  const offered = sum('offered'), accepted = sum('accepted'), completed = sum('completed');
  const FUNNEL_TILES = [
    { label: 'Jobs offered', value: fmt(offered) },
    { label: 'Accepted', value: fmt(accepted), sub: offered ? pct((accepted / offered) * 100, 1) : null,
      tone: offered && accepted / offered < 0.7 ? 'warn' : null },
    { label: 'Completed', value: fmt(completed), sub: accepted ? pct((completed / accepted) * 100, 1) + ' of accepted' : null },
    { label: 'Lost before it started', value: fmt(offered - accepted),
      sub: 'offered and not accepted', tone: offered - accepted > 0 ? 'warn' : null },
    /* `money(sum('commission_cost'))` over a reduce seeded at 0 with `+r[k] || 0`.
       The guard above only proves every row reports an OFFER COUNT — Yango and
       Bolt publish offers and commission on different surfaces, so
       commission_cost can be null on every row of a `live` list that is not
       empty, and the tile then read "AED 0" under "what the channel kept". That
       is a claim that the channel kept nothing, made from rows that say nothing
       about what it kept. Tested for presence the same way driver.js's
       statement table drops a structurally empty column. */
    (() => {
      const withCost = live.filter((r) => r.commission_cost != null);
      return { label: 'Platform commission',
        value: withCost.length ? money(sum('commission_cost')) : '\u2014',
        sub: withCost.length
          ? `what the channel kept, over the ${fmt(withCost.length)} of ${fmt(live.length)} records `
            + 'that report it'
          : 'no record in this window reports what the channel kept — the offer counts above and the '
            + 'commission are published on different surfaces, so this is absent rather than nought' };
    })(),
  ];
  if (ak) funnelGlance(root, FUNNEL_TILES, funK, live);
  else root.append(kpiRow(FUNNEL_TILES));
  const fnp = panel(`Jobs offered and completed, per driver — ${countOf(live.length, 'record')}`,
    'One row per driver per reporting period, as the channel published it. Rates within a row are '
    + 'sound; the periods overlap, so a column does not add up across rows.');
  root.append(fnp.panel);
  fnp.body.append(tableFrom(live, [
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
    { label: 'Channel', key: 'platform', render: (r) => sourceLabel(r.platform) },
    { label: 'Period', key: 'period_start', render: (r) => `${dayStr(r.period_start)} → ${dayStr(r.period_end)}` },
    { label: 'Offered', key: 'offered', num: true, render: (r) => fmt(r.offered) },
    { label: 'Accepted', key: 'accepted', num: true, render: (r) => fmt(r.accepted) },
    { label: 'Accept %', key: 'accept_pct', num: true, render: (r) => pct(r.accept_pct, 1) },
    { label: 'Completed', key: 'completed', num: true, render: (r) => fmt(r.completed) },
    { label: 'Complete %', key: 'complete_pct', num: true, render: (r) => pct(r.complete_pct, 1) },
    { label: 'They cancelled', key: 'cancelled_driver', num: true, render: (r) => fmt(r.cancelled_driver) },
    { label: 'Rider cancelled', key: 'cancelled_client', num: true, render: (r) => fmt(r.cancelled_client) },
    { label: 'Hours', key: 'hours', num: true, render: (r) => fmt(r.hours, 1) },
    { label: 'Gross', key: 'gross', num: true, render: (r) => money(r.gross) },
    { label: 'Cash share', key: 'cash_pct', num: true, render: (r) => pct(r.cash_pct, 0) },
    { label: 'Commission', key: 'commission_cost', num: true, render: (r) => money(r.commission_cost) },
    /* Null on every row with metrics, because the endpoint returns state rows
       and metric rows as disjoint sets and this view filters to the metric
       ones. Said out loud rather than printing a column of dashes that reads
       as "we asked and nobody is suspended". */
    { label: 'State', key: 'state', render: (r) => (r.state
      ? pill(r.state, r.state === 'active' ? 'ok' : 'warn')
      /* Named for the measured reason. This said "the roster page holds the
         state", and for the only channel on this page it does not: Yango
         publishes no standing at all for its drivers — /api/roster/states
         reports them under no_state_reported, 11 of 11 — so the sentence sent
         a reader to a page with nothing on it either. */
      : '<span class="ent-off" title="this channel publishes no standing for its drivers, so neither this report nor the roster holds one">no standing published</span>') },
  ], { sortable: true, sortId: 'funnel', defaultSort: { key: 'offered', dir: 'desc' },
    capped: total && total > rows.length ? `all ${fmt(total)} rows` : null }));
  /* Three columns of dashes, and the reason is a fact worth reading.
     ─────────────────────────────────────────────────────────────────────
     bin/render-audit.mjs: "Accept %", "Complete %" and "Cash share" empty in
     5 of 6 rows. All three are rates over the offers a driver-period received,
     and those rows received none — there is no rate to take, and `absent`
     cannot prune the columns because the remaining rows do carry one.

     What makes it worth a sentence rather than a tooltip is what sits beside
     the zero: hours. A driver logged in for three hundred hours and offered
     nothing is not a missing measurement, it is the measurement. */
  const idle = live.filter((r) => !Number(r.offered));
  if (idle.length && idle.length < live.length) {
    const idleHours = idle.reduce((a, r) => a + (+r.hours || 0), 0);
    fnp.body.append(el('p', 'cap',
      `Accept %, Complete % and Cash share are empty on ${fmt(idle.length)} of these `
      + `${countOf(live.length, 'row')}: those driver-periods were offered nothing at all, so there `
      + 'is no rate to take. The hours beside them are the channel\u2019s own figure — '
      + `${fmt(idleHours, 1)} hours logged on across those rows without a single job sent, which is `
      + 'the finding rather than a gap in one.'));
  }
  if (total && total > rows.length) {
    root.append(el('p', 'cap',
      `Showing ${fmt(rows.length)} of ${fmt(total)} driver-period records, the ones the server ranked highest.`));
  } else if (rows.length >= 200) {
    root.append(el('p', 'cap',
      `Showing ${fmt(rows.length)} records — the endpoint caps at 200 and returned exactly that, so there `
      + 'are almost certainly more. The tiles above are over what came back, not over the window.'));
  }
  root.append(note('These counts come from each channel’s own driver report, not from our trip table, '
    + 'and they are per reporting period rather than per day — so they answer "is this driver turning '
    + 'work away", not "what happened on Tuesday". Reporting periods OVERLAP where a backfill and a '
    + 'catch-up describe the same week, so a driver with several rows here has not been offered the sum '
    + 'of them; the rates in each row are sound, the totals across rows are not.'));
  if (state.platform && !['yango', 'bolt'].includes(state.platform)) {
    root.append(note(`Only Yango and Bolt publish an offer count. The ${sourceLabel(state.platform)} `
      + 'filter cannot narrow this page because that channel reports no funnel at all.', 'warn'));
  }
  if (ak) pageFoot({ colophon: [windowLabel(), `${fmt(live.length)} driver-period records`] }, root);
}
/* funnel: the five tiles, untoned (a level is not better or worse; the
   commission ABSENT with its reason rather than a dash), then 01 — what any
   channel says about work turned down, each bar naming who files it. */
function funnelGlance(root, FUNNEL_TILES, K, live) {
  const band = el('section', 'cband');
  const tiles = el('div');
  band.append(secHead('00', 'At a glance', windowLabel()), tiles);
  root.append(band);
  glance(tiles, FUNNEL_TILES.map((x, i) => (x.value === '\u2014' ? { label: x.label, na: x.sub }
    : { ...x, tone: null, hero: i === 0 })));
  const p = panel('What any channel says about work turned down', 'Over the window, from each channel\u2019s own outcome codes.', 'funnel-down');
  root.append(p.panel);
  if (!K) { empty(p.body, 'The window\u2019s figures did not load.'); return; }
  const chans = andList([...new Set(live.map((r) => sourceLabel(r.platform)))]);
  const rows = [
    ['Cancelled by the rider', K.cancelled_by_rider, 'every channel that reports an outcome'],
    ['Declined the offer', K.declined_offers, `only ${chans || 'the channels that file offers'}`],
    ['Dropped after accepting', K.cancelled_by_driver, 'every channel that reports an outcome'],
    ['Nobody said who', K.cancelled_unsaid, 'an outcome with no side named'],
  ].filter(([, n]) => n != null);
  if (!rows.length) { empty(p.body, 'No channel in this window reports a turned-down job.'); return; }
  hbars(p.body, rows.map(([label, n, who]) => ({ label: `${label} · ${who}`, n: +n })), { signed: false, color: '--mk-fill' });
}

/* Two orders of #finance until the operator flips the default skin: the old
   skin's, and the page contract (plan §4 finance). Both draw from the same
   parts below, moved verbatim out of the one function they lived in. */
V.finance = async (root) => (contract() ? financeContract(root) : financeClassic(root));

/* The verdict, as data, for both orders of #finance. */
function financeVerdict(cash, k, settle = null) {
    /* What has to be handed in is the cash in drivers' hands: their cash
       trips less what card payments paid of them (CARD-3d; the operator,
       2026-11-24: Finance uses the driver page's definition). The settlement
       class only when the read predates it. */
    const ch = settle?.cash_in_hand || null;
    const held = ch ? (+(ch.value ?? ch.cash) || 0) : (+cash?.revenue || 0);
    const accounted = +k?.accounted || 0;
    const pct = accounted ? Math.round((held / accounted) * 100) : 0;
    /* AT MOST, said in the headline as well as on the tile (the review of the
       cash fixes, 2026-12-17): card that could not be placed came off nobody
       (CAL-C6), or the card part could not be read at all. */
    const atMost = Boolean(ch && (ch.at_most || (ch.value == null && ch.cash != null)));
    return {
      claim: held
        ? `${atMost ? 'At most ' : ''}${money(held)} of cash is in drivers’ hands and has to be handed in`
        : accounted ? `${money(accounted)} accounted for, none of it in cash`
          : 'No money accounted for in this window',
      figure: held ? `${pct}%` : (accounted ? money(accounted) : '—'),
      unit: held ? 'of the money, in a driver’s hand' : 'accounted for',
      tone: pct >= 25 ? 'warn' : null,
      meta: accounted ? `${money(accounted)} in total` : null,
      sub: held
        ? (atMost
          ? (ch.value != null && ch.card_unplaced
            ? `${money(ch.card_unplaced.amount)} of card payments in these days could not be placed on a driver, so none of it is taken off. `
            : `Card payments are not taken off: ${ch.absent || 'the card part is not known'}. `)
          : '')
          + 'Cash in hand names who holds it. Every other settlement route lands in the bank on its own.'
        : 'Payment mix below splits what is left by how it settles.',
    };
}

/* The eight tiles, as data, for both orders of #finance. */
function financeTiles({ k, settle, cash, tipAll, tipTotal, fareTotal, coverage, inc = null }) {
  return [
    /* The fleet's whole income leads, with the two channels it is made of
       beside it. Revenue alone led here, and revenue is sum(price) over the
       trip table — which for this fleet is the hotel and Yango channels and
       nothing else, because the Uber export has no fare column. A page titled
       Finance opened on a number covering 9% of the work. */
    /* NET REVENUE leads (REV1, docs/REVAMP-PLAN.md): the Income Statement's
       figure. The page's own total — platform payouts plus fares, Uber after
       its fee beside Bolt, Yango and the hotel before theirs — keeps its true
       name, Mixed-basis revenue, because its halves and its daily line add up
       to it and to nothing else; R5 rebuilds this page around the statement. */
    inc?.net_revenue != null
      ? { label: 'Net Revenue', value: money(inc.net_revenue), to: href('income'),
        sub: 'Gross Revenue less Platform Commission, plus tips, tolls and refunds — the Income Statement' }
      : { label: 'Net Revenue', value: '—', to: href('income'),
        sub: inc?.failed ? `the Income Statement could not be read (${String(inc.failed).slice(0, 80)})` : (inc?.net_revenue_absent_reason || 'not measured for these dates') },
    { label: 'Mixed-basis revenue', value: money(k.accounted),
      sub: (k.payout_coverage_pct != null && k.payout_coverage_pct < 90
        ? `fares plus platform payouts — payouts cover ${pct(k.payout_coverage_pct, 0)} of the window`
        : 'fares plus platform payouts') + ': Uber after its fee, Bolt, Yango and the hotel before commission — not Net Revenue',
      tone: k.payout_coverage_pct != null && k.payout_coverage_pct < 60 ? 'warn' : null },
    /* The halves of Money in, not the raw reported sums. A channel that reports
       both fares and payouts contributes only the one it is counted on — the
       payout is what is left of those same fares after commission — so these
       two tiles add to the one above them and the raw sums do not. */
    { label: 'Fares', value: money(k.accounted_fares),
      /* Uber's part is its fares less Uber's own fee where it filed no
         statement (FIX-STATUS UNS): said, or the tile reads as the gross. */
      sub: k.accounted_fares_uber_fee != null
        ? ['Uber\u2019s less Uber\u2019s own fee on each trip', coverage].filter(Boolean).join(' \u00b7 ') : coverage,
      tone: k.priced_pct != null && k.priced_pct < 40 ? 'warn' : null },
    /* The caption named two platforms over a figure containing one.
       ─────────────────────────────────────────────────────────────────────
       `accounted_payouts` (api/income_sql.js:222) sums only the rows whose
       chosen basis is payout or partial_payout. On production 2026-09-02,
       /api/revenue?days=365 puts uber on basis partial_payout (AED
       2,404,065.68) and yango on basis `fares` — yango's AED 17,611.22 payout
       is deliberately left out, because yango is already counted on its AED
       1,812 of fares and adding its payout beside them would count the same
       work twice. That exclusion is correct. But `payout_platforms`,
       `payout_days` and `payout_drivers` (api/server.js:506-508) are computed
       over EVERY platform holding a payout row, so the tile read
       "AED 2,404,066 — Uber, Yango · 209 days of statements, 246 drivers"
       where 246 is uber's 234 plus yango's 12 and the figure is uber's alone.
       Until the server reports the counted set separately (see the report),
       the page can still be honest with what it has: those three fields
       describe the STATEMENTS HELD, and the gap between the statements and the
       figure is k.payouts − k.accounted_payouts, which is exactly the money
       being counted somewhere else. */
    /* THE TILE SAYS "PLATFORM PAYOUTS", SO IT MUST SHOW THE PAYOUTS.
       ─────────────────────────────────────────────────────────────────────
       This showed accounted_payouts — the payouts of the channels COUNTED on
       their payout — which was nearly all of them until api/income_sql.js
       started preferring a channel's statement net. After that change Uber
       leaves the payout-basis set and this tile would have read AED 267 where
       it read AED 155,889, under a label that promises the opposite, with a
       plausible-looking number rather than a dash to give it away.

       The value is reported_payouts now: every row's payout, whatever basis
       that row was counted on, which is what "what the platforms wired" has
       always meant. The counted share is the sentence underneath, and the
       reason a payout is not counted as income is named from the basis rather
       than assumed to be fares. */
    (() => {
      const wired = k.reported_payouts == null ? null : +k.reported_payouts;
      const counted = k.accounted_payouts == null ? 0 : +k.accounted_payouts;
      /* Not Math.round()ed: money() prints the fils, and a whole-dirham
         figure printed with ".00" after it claims a precision it threw away. */
      const elsewhere = k.uncounted_payouts != null ? +k.uncounted_payouts
        : (wired != null && wired - counted >= 1 ? wired - counted : 0);
      /* Named from the server's own answer, not inferred. The page cannot work
         out which channel the excluded payout belongs to from the totals — a
         fleet with uber on its statement and yango on its fares has two kinds
         of excluded payout at once, and guessing "uber's statement" for money
         that was yango's fares is a caption stating a reason that is not the
         true one. income_sql.js returns the platforms and their bases. */
      const bases = k.uncounted_payout_bases || [];
      const who = (k.uncounted_payout_platforms || []).map(sourceLabel).join(', ');
      const how = bases.length === 0 ? 'counted on another basis'
        : bases.every((b) => /statement/.test(b))
          ? 'counted on its own statement of what the work earned'
          : bases.every((b) => /fares/.test(b)) ? 'counted on their fares instead'
            : 'counted on their own statements and fares instead';
      const on = who ? `${who} being ${how}` : how;
      /* POS PAYMENTS COME INTO THE BANK TOO (the operator, 2026-11-24: "Bank
         Collection should add POS payment as well"): the hotel's card-machine
         fares and the card payments that paid cash trips (from 1 Aug 2026),
         both from /api/settlement/mix. */
      const posFares = settle?.pos_driver?.revenue != null ? +settle.pos_driver.revenue : 0;
      const posCard = settle?.pos_card?.on_cash != null ? +settle.pos_card.on_cash : 0;
      const posAll = posFares + posCard;
      const posWords = posAll
        ? ` · plus ${money(posAll)} of POS payments: ${money(posFares)} hotel fares on the card machine`
          + `${settle?.pos_card?.on_cash != null ? ` and ${money(posCard)} of card payments that paid cash trips (fares from ${settle.pos_card.from})` : ''}`
        : '';
      const posWhy = settle?.pos_card?.absent ? ` · card payments not added: ${settle.pos_card.absent}` : '';
      return { label: 'Bank collection', value: wired == null && !posAll ? money(wired) : money((wired || 0) + posAll),
        sub: (k.payout_days
          ? `wired by ${(k.payout_platforms || []).map(sourceLabel).join(', ')} · `
            + `${countOf(k.payout_days, 'day')}, ${countOf(k.payout_drivers, 'driver')}`
            + (elsewhere
              ? ` — ${money(elsewhere)} of it is not counted as income here, ${on}, `
                + 'so the same work is not counted twice'
              : '')
          : (posAll ? 'at least: no payout statement covers this range, so only the POS payments are here' : 'no payout statement covers this range'))
          + posWords + posWhy };
    })(),
    /* The statement view beside the bank view. What the fleet EARNED on trip
       (gross minus commission, from the platform's statement reports) vs what
       REACHED the bank (the payout — net of the cash drivers already hold,
       plus tips and tolls). Reconciled to 0.7% on July 2026; a payout below
       the on-trip figure is drivers holding cash, not missing money. */
    { label: 'On-trip revenue', value: money(k.statement_net),
      sub: k.statement_net != null
        ? `gross − commission, from platform statements · ${(k.statement_platforms || []).map(sourceLabel).join(', ')}`
        : 'not collected for this range yet' },
    /* Over priced BOOKINGS, and said so (CAL-R10): a cancellation that
       charged a fee is one of them — 576 of November 2026's 25,181 — and
       "priced trips" called those trips. */
    { label: 'Average fare', value: money(k.avg_fare, 'AED', 2),
      sub: k.priced_trips
        ? `over ${fmt(k.priced_trips)} priced bookings`
          + (+k.priced_fee_bookings
            ? `, ${fmt(k.priced_fee_bookings)} of them a cancellation that carried only a fee`
            : '')
        : 'no fares in this range' },
    /* The server divides priced_measured_revenue by priced_km — the fares of
       trips reporting BOTH a fare and a distance — and reports that numerator
       so the ratio can be checked. This tile printed only the denominator, so
       the reader divided the Fares tile above (AED 65,708) by 14,895 km, got
       4.41, and had no way to reach 3.91 from anything on screen. */
    { label: 'Revenue per km', value: money(k.revenue_per_km, 'AED', 2),
      sub: k.priced_km
        ? `${money(k.priced_measured_revenue)} over ${fmt(k.priced_km)} km — the `
          + `${fmt(k.priced_measured_trips)} trips reporting both a fare and a distance`
        : 'no priced distance' },
    /* Named for the part of it that was measured. This tile printed
       "AED 23,964" against "45,734 cash bookings; 509 of them report a fare"
       and was read as the cash the fleet is holding — it is the value of 1.1%
       of those bookings. The coverage moved into the label, where it cannot be
       skipped, and the tile links to the page that lists who holds it. */
    /* THE FLEET-LEVEL TWIN OF api/public/driver.js's cash tile, and the same
       collapse.
       ═══════════════════════════════════════════════════════════════════════
       It read `cash ? … : money(0)`. `cash` is the cash settlement class from
       /api/settlement, and its absence has TWO causes the expression cannot
       separate:

         (a) this range HAS bookings and none of them settled in cash. AED 0 is
             a measurement of the cash taken, and is correct.
         (b) this range has no booking of any kind. Nothing was measured, and
             AED 0 asserts a count that was never taken.

       The distinguishing fact was already in scope: `k` is /api/kpis for this
       same range and carries the range's own booking count. The sub-line has
       the same fault — "no cash booking in this range" is true in case (b) and
       narrower than what happened, because no booking of ANY kind was in it. */
    /* THE DENOMINATOR HAS TO BE THE POPULATION THE ANSWER WAS TAKEN OVER.
       ───────────────────────────────────────────────────────────────────────
       The repair above gated on `k.trips` and then named `k.trips` as the
       population: "none of the 2,043 bookings in this range was paid in cash".
       /api/settlement/mix classifies a trip only where it can — it returns
       `unlabelled_trips` beside the classes for exactly this reason — and the
       settlement caption four panels below this row already says so in as many
       words: "402 of 2,043 trips record no payment type (FMS telematics) and
       are left out rather than counted as cash". So the sentence quoted a
       denominator the same page calls the wrong one.

       Three states, not two. Bookings with a settlement route and none of them
       cash is a measurement and stays AED 0. Bookings none of which carries a
       route is an absence with its own reason. No booking at all is the third,
       and keeps the sentence the first repair gave it. */
    /* CASH TRIPS (INCLUDING POS), the driver page's definition summed over
       the fleet (the operator, 2026-11-24: "yes, use the driver page's
       definition on Finance"): the drivers' completed cash trips (trip_cash,
       the platform's own cash figure where it filed one) plus the hotel's
       completed fares paid on the driver's own card machine — so on Finance,
       as on a driver's page, Cash trips (including POS) − POS payments = Cash
       in hand. It was the settlement class 'cash': every priced cash booking,
       cash a supervisor collected included. */
    (() => {
      const label = 'Cash trips (including POS)';
      const ch = settle?.cash_in_hand || null;
      const pos = settle?.pos_driver || null;
      const posRev = pos && pos.revenue != null ? +pos.revenue : 0;
      if (!ch) return { label, na: 'the settlement read did not carry the drivers’ cash trips' };
      /* None: three states, not two (the house rule, kept from the tile this
         replaced). AED 0 only over bookings whose settlement route was
         recorded; a booking that records none cannot be said not to be cash;
         and a range with no booking at all measured nothing. */
      if (!ch.trips && !(pos && pos.trips)) {
        const total = Number(settle.total_trips);
        const unl = Number(settle.unlabelled_trips) || 0;
        const classified = Number.isFinite(total) ? total - unl : (settle.classes || []).reduce((a, c) => a + (+c.trips || 0), 0);
        const any = +k.trips > 0 || classified > 0;
        return { label, value: classified > 0 ? money(0) : '\u2014',
          sub: classified > 0
            ? `none of the ${fmt(classified)} bookings in this range whose settlement route is recorded was a completed cash trip `
              + 'or a fare on the driver’s card machine' + (unl ? `; the other ${fmt(unl)} record none and are left out rather than counted as not-cash` : '')
            : any
              ? `not one of the ${fmt(total || k.trips)} bookings in this range records how it was settled, so whether any of it was cash is not something anybody measured`
              : 'no booking of any kind falls in this range, so no cash was measured either way' };
      }
      if (ch.trips && ch.cash == null && !posRev) return { label, value: 'not reported', sub: `${fmt(ch.trips)} completed cash trips, none valued yet` };
      return { label, value: money((ch.cash || 0) + posRev),
        sub: `${money(ch.cash || 0)} from ${countOf(ch.trips, 'completed cash trip')} (the platform’s own cash figure where it filed one)`
          + (pos && pos.trips ? ` · plus ${money(posRev)} from ${fmt(pos.trips)} hotel fares paid on the driver’s card machine (POS)` : '')
          + (ch.unvalued ? ` · ${fmt(ch.unvalued)} not valued yet` : ''),
        tone: ch.unvalued ? 'warn' : null };
    })(),
    /* POS PAYMENTS, the fleet's (as the driver page's tile): the hotel's
       card-machine fares plus the card payments (Network International) that
       paid cash trips, from 1 Aug 2026. They go straight to the bank, and are
       in Bank collection. */
    (() => {
      const label = 'POS payments';
      const pos = settle?.pos_driver || null; const pc = settle?.pos_card || null;
      if (!pos && !pc) return { label, na: 'the settlement read did not carry them' };
      const posRev = pos && pos.revenue != null ? +pos.revenue : 0;
      const card = pc && pc.on_cash != null ? +pc.on_cash : null;
      return { label, value: money(posRev + (card || 0)),
        sub: [pos && pos.trips ? `${money(posRev)} from ${fmt(pos.trips)} hotel fares on the driver’s card machine` : null,
          card != null ? `${money(card)} of card payments (Network International) that paid cash trips, fares from ${pc.from}${pc.to ? ` to ${pc.to}` : ''}`
            : (pc?.absent ? `card payments not added: ${pc.absent}` : null)].filter(Boolean).join(' · ')
          + ' · they go straight to the bank, and are in Bank collection',
        tone: card == null && pc?.absent ? 'warn' : null };
    })(),
    /* CASH IN HAND, the fleet's (the operator, 2026-11-24: "add Cash In Hand
       to the Finance page too"): the drivers' own cash trips less what card
       payments (POS) paid of them, from 1 Aug 2026 — the driver page's tile,
       summed (/api/settlement/mix cash_in_hand): Cash trips (including POS)
       less POS payments, the two tiles beside it. */
    (() => {
      const ch = settle?.cash_in_hand || null;
      if (!ch) return { label: 'Cash in hand', na: 'the settlement read did not carry it' };
      if (!ch.trips) {
        return { label: 'Cash in hand', value: +k.trips > 0 ? money(0) : '\u2014',
          sub: +k.trips > 0 ? 'no completed cash trip in a driver’s hand in this range' : 'no booking of any kind falls in this range, so no cash was measured either way' };
      }
      if (ch.cash == null) return { label: 'Cash in hand', value: 'not reported', sub: `${fmt(ch.trips)} completed cash trips, none valued yet` };
      return { label: 'Cash in hand', value: money(ch.value != null ? ch.value : ch.cash),
        sub: (ch.value != null
          ? `${money(ch.cash)} of drivers’ cash trips (${fmt(ch.trips)} completed, the platform’s own cash figure where it filed one) `
            + `less ${money(ch.card)} that card payments (POS) paid of them, fares from ${ch.card_from}${ch.card_to ? ` to ${ch.card_to}` : ''}`
          : `at most this: ${money(ch.cash)} of drivers’ cash trips, card payments (POS) not taken off — ${ch.absent}`)
          /* AT MOST, said, when card in the same days could not be placed on
             a driver and so came off nobody (CAL-C6). */
          + (ch.value != null && ch.at_most && ch.card_unplaced
            ? ` · at most: ${money(ch.card_unplaced.amount)} of card payments (${fmt(ch.card_unplaced.payments)}) in those days could not `
              + 'be placed on a driver, so none of it is taken off — Deposits lists them to place'
            : '')
          + (ch.unvalued ? ` · ${fmt(ch.unvalued)} not valued yet` : '')
          + ' · the hotel’s card-machine fares were never cash',
        tone: ch.value == null || ch.unvalued || ch.at_most ? 'warn' : null };
    })(),
    { label: 'Tips', value: tipTotal ? money(tipTotal) : '—',
      sub: (fareTotal
        ? `${((tipTotal / fareTotal) * 100).toFixed(2)}% of net fare`
          + (tipAll?.drivers
            ? `, over all ${fmt(tipAll.drivers)} drivers with a statement in this range`
              + (tipAll.tipped_drivers ? ` — ${fmt(tipAll.tipped_drivers)} of them were tipped` : '')
            : '')
        /* Not "no tip data collected yet" where the only statement in range
           is the running Uber week (CAL-M1b review): its REST tips WERE
           collected and are left out on purpose, and the clause below says
           why — leading with a reason that is not true would contradict it. */
        : (tipAll?.running_week || []).length ? 'no filed statement in this range' : 'no tip data collected yet')
        /* The running Uber week is left out of both sides (CAL-M1b): its
           REST figures are only what is unpaid since the last daily payout. */
        + ((tipAll?.running_week || []).length
          ? ` — not counted: ${tipAll.running_week.map((w) => `${sourceLabel(w.platform)} ${dayStr(w.from)} to ${dayStr(w.to)}`).join(', ')}, because ${tipAll.running_week[0].why}`
          : ''),
      tone: fareTotal ? (tipTotal / fareTotal >= 0.03 ? 'good' : 'warn') : null },
  ];
}

/* Money in per day, for both orders of #finance (`color`: the old skin's
   --s3; the contract's ink. `hatchIf`/`hatchNote`: the contract hatches the
   open week's derived days; the old skin passes neither, and gapBars draws
   exactly what it drew). */
function financeDaily(rev, fin, { color = '--s3', hatchIf = null, hatchNote = '' } = {}) {
  {
    const fr = (fin && fin.rows) || [];
    if (!fr.length) {
      /* No day series at all: say which figure is missing rather than drawing
         the fares line under a title about money. */
      rev.body.innerHTML = '';
      rev.body.append(note('The daily money series did not load, so this panel cannot say what '
        + 'came in on each day. The totals above are unaffected — they come from /api/kpis.'));
    } else {
      gapBars(rev.body, fr, { x: 'd', y: 'money', label: 'in', color, hatchIf, hatchNote,
        gapKey: 'nothing_recorded', gapLabel: 'nothing has reported money for this day yet',
        valueFmt: (v) => money(v) });
      /* What the bars are MADE of, and at what grain — both required, and for
         opposite reasons. Without the composition a reader assumes this is
         fares and reconciles it against the meter; without the grain they read
         a seventh of a weekly statement as a day that was measured. */
      const t = fin.totals || {};
      const grain = fr.reduce((a, r) => Math.max(a, r.money_period_days || 0), 0);
      const unknownGrain = fin.unknown_grain
        || fr.some((r) => r.money != null && r.money_period_days == null);
      const fareShare = t.money > 0 && t.money_fares_part != null
        ? Math.round((t.money_fares_part / t.money) * 100) : null;
      const parts = [];
      if (t.money != null) {
        /* Named from the basis the endpoint actually applied, not guessed from
           the shape of the numbers. A channel counted on its payout does not
           also contribute its fares — see api/income_sql.js — so this says
           which channel each half of the bar came from. */
        const onFares = (fin.money_basis || []).filter((b) => /fares/.test(b.basis || ''))
          .map((b) => sourceLabel(b.platform));
        /* Anchored, not a substring test. /payout/ also matches the new
           `zero_payout` basis — a channel whose payout summed to nothing and
           whose fares were therefore set aside — so a channel that was paid
           NOTHING was being named among those that "reported paying" money.
           The three bases that mean money actually arrived are payout,
           partial_payout and the ledger's own; zero_payout is not one of them. */
        const onPayout = (fin.money_basis || []).filter((b) => /^(partial_)?payout$/.test(b.basis || ''))
          .map((b) => sourceLabel(b.platform));
        /* The basis api/income_sql.js now prefers, and on this fleet the
           largest of the three. Without this the bar's biggest segment — AED
           158,185 of AED 182,778 over 2026-09-01..09-07 — had no sentence
           under it at all, while the two smaller ones were each named. */
        const onStatement = (fin.money_basis || [])
          .filter((b) => /^(partial_)?statement$/.test(b.basis || ''))
          .map((b) => sourceLabel(b.platform));
        const bits = [];
        /* STATEMENTS ONLY. money_statement_part carries the open period's
           derived money too — the endpoint puts it there so the bars add up —
           and a sentence reading "what Uber reported earning on its own
           statements" over a figure that includes money Uber has not filed
           would be the house rule's own failure: a reason that is not the true
           one. The derived half gets its own clause. */
        const filed = t.money_statement_part == null ? null
          : +(t.money_statement_part - (t.money_derived_part || 0)).toFixed(2);
        if (filed != null && filed > 0) {
          bits.push(`${money(filed)} is what ${andList(onStatement)} `
            + 'reported earning on its own statements, after its commission');
        }
        if (t.money_derived_part) {
          bits.push(`${money(t.money_derived_part)} is the open week, worked out from those `
            + 'days\u2019 own fares because its statement has not been filed yet');
        }
        if (t.money_fares_part != null) {
          bits.push(`${money(t.money_fares_part)}`
            + (fareShare != null ? ` (${fareShare}%)` : '')
            + ` is metered fares from ${andList(onFares)}`
            /* Uber's less Uber's own fee where it filed no statement
               (FIX-STATUS UNS): the bars take it off, so the words do. */
            + (t.accounted_fares_uber_fee != null ? ', Uber\u2019s less Uber\u2019s own fee on each trip' : ''));
        }
        if (t.money_payout_part != null) {
          bits.push(`${money(t.money_payout_part)} is what ${andList(onPayout)} reported paying, `
            + 'on a channel that publishes no per-trip fare at all');
        }
        parts.push(`${bits.join('; ')}. Across the whole window ${fmt(t.priced_trips)} of `
          + `${fmt(t.bookings)} bookings carry a fare of their own.`);
      }
      /* WHICH DAYS ARE NOT THE STATEMENT'S, said before the grain sentence
         rather than after it. A reader who has just been told the bars are
         weekly allocations will read the last three as allocations too, and
         they are the opposite — each is that day's own trips. The endpoint
         builds the sentence (api/statement_fill_sql.js) so this shell and the
         phone cannot word the same fact differently. */
      for (const o of fin.open_statement || []) {
        if (o.why) parts.push(o.why);
      }
      if (unknownGrain) {
        parts.push('Part of this cannot say what period it was reported over, so it is drawn '
          + 'on the day it was filed against and nothing here can promise that day is where '
          + 'it was earned.');
      } else if (grain > 1) {
        parts.push(`Up to ${countOf(grain, 'day')} of it is a single statement divided across `
          + 'its days — an allocation at this grain, not a measurement of that day.');
      }
      if (parts.length) rev.body.append(el('p', 'cap', parts.join(' ')));
      /* The bars must add up to the tile above them, and the endpoint returns
         the tile's own figure so this can be checked rather than assumed. A
         drift here is the defect this panel was rebuilt for: the first version
         summed driver_day.money and came to AED 56,917 where /api/kpis said
         AED 81,385 over the same three days, because driver_day is built from
         the trip table and holds the 138 people who drove while the statements
         pay 230. */
      if (t.accounted != null && t.money != null
          && Math.abs(t.accounted - t.money) > Math.max(1, t.accounted * 0.005)) {
        rev.body.append(note(`These bars total ${money(t.money)} and the accounted figure above `
          + `is ${money(t.accounted)}. They are built from the same per-channel rule, so a gap `
          + 'means one of the two is reading a day this window does not contain — trust neither '
          + 'until it is explained.', 'warn'));
      }
    }
  }
}

function financeTiers(tier, byProd, bySvc) {
  /* Tier economics: the count alone hides the point, which is that a tier can
     be a small share of trips and a large share of revenue, or the reverse. */
  tier.body.innerHTML = '';
  /* Per-trip revenue must divide by the PRICED trips, not by all of them. The
     API already returns `priced_n` and `revenue_per_trip` for exactly this, and
     the page was recomputing `revenue / n` instead — so a tier where 40 of
     4,000 trips carried a fare reported AED 0.30 per trip against a real
     AED 30, and the derived sentence claimed one tier earned 666x another. */
  const perTrip = (r) => (r.revenue_per_trip != null ? +r.revenue_per_trip
    : r.priced_n ? +r.revenue / r.priced_n : null);
  const withRev = byProd.filter((r) => perTrip(r) != null);
  if (!withRev.length) {
    tier.body.append(note(`No fares attached to any product tier in this range. Uber's trip export names the tier but carries no fare of its own, so an Uber tier appears here only once its week has been collected from the payments report — ${UBER_FARE_WHY}. Until then this table fills from the hotel, Yango and Bolt channels.`));
    /* The cut, said out loud. This is the one table on the page that sliced to
       ten and disclosed nothing — bin/slice-audit.mjs found it as the last of
       27 — and it is the branch a reader reaches precisely when the money is
       missing, so a silently shortened list is the second thing withheld from
       them in the same panel. */
    if (byProd.length) tier.body.append(tableFrom(byProd.slice(0, 10), [
      { label: 'Tier', key: 'label' }, { label: 'Trips', key: 'n', num: true, render: (r) => fmt(r.n) },
    ], { compact: true, sortable: true, sortId: 'tiersnorev', defaultSort: { key: 'n', dir: 'desc' },
      capped: byProd.length > 10 ? `all ${fmt(byProd.length)} tiers` : null }));
  } else {
    const totalTrips = withRev.reduce((a, r) => a + r.n, 0);
    const totalRev = withRev.reduce((a, r) => a + (+r.revenue || 0), 0);
    tier.body.append(tableFrom(withRev.slice(0, 10), [
      { label: 'Tier', key: 'label' },
      { label: 'Trips', key: 'n', num: true, render: (r) => fmt(r.n) },
      { label: 'Priced', key: 'priced_n', num: true, render: (r) => `${fmt(r.priced_n)} of ${fmt(r.n)}` },
      { label: 'Fares', key: 'revenue', num: true, absent: UBER_FARE,
        render: (r) => money(r.revenue) },
      { label: 'Share of revenue', key: '_sr', num: true, render: (r) => pct(((+r.revenue || 0) / totalRev) * 100, 1) },
      { label: 'Per priced trip', key: '_pt', num: true,
        sortValue: (r) => perTrip(r),
        render: (r) => money(perTrip(r), 'AED', 2) },
    ], { compact: true, sortable: true, sortId: 'tierrev', defaultSort: { key: 'revenue', dir: 'desc' } }));
    /* Compare only within one platform. An Uber tier and a hotel booking type
       are not alternatives an operator can choose between, so a ratio across
       them is not a finding — it is a category error with a number attached. */
    const byPlatform = new Map();
    for (const r of withRev) {
      const list = byPlatform.get(r.platform) || [];
      list.push(r); byPlatform.set(r.platform, list);
    }
    const comparable = [...byPlatform.entries()].filter(([, list]) => list.length > 1)
      .sort((a, b) => b[1].length - a[1].length)[0];
    if (comparable) {
      const [platform, list] = comparable;
      const sorted = [...list].sort((a, b) => perTrip(b) - perTrip(a));
      const best = sorted[0], worst = sorted[sorted.length - 1];
      const ratio = perTrip(worst) > 0 ? perTrip(best) / perTrip(worst) : null;
      const strip = (l) => String(l).replace(/^[^:]+:\s*/, '');
      tier.body.append(el('p', 'cap',
        `On ${esc(platform)}, ${esc(strip(best.label))} earns ` +
        (ratio ? `${ratio.toFixed(1)}x per priced trip what ${esc(strip(worst.label))} does ` : 'more per priced trip ') +
        `(${money(perTrip(best), 'AED', 2)} vs ${money(perTrip(worst), 'AED', 2)}). ` +
        `Trip length differs between tiers, so compare per-kilometre before reallocating vehicles. ` +
        `Tiers are only compared within one platform — an Uber tier and a hotel booking type are not alternatives.`));
    } else {
      tier.body.append(el('p', 'cap',
        'Only one priced tier per platform in this range, so there is nothing to compare against.'));
    }
  }

  /* Uber's own personal-vs-business split. Worth stating even when it is
     one-sided: "no business work at all" is a finding, and an empty panel
     reads as a missing feature rather than an absent revenue line. */
  const named = bySvc.filter((r) => r.label && r.label !== 'unknown');
  if (named.length) {
    const biz = named.filter((r) => /business|corporate|u4b/i.test(r.label));
    const total = named.reduce((a, r) => a + r.n, 0);
    tier.body.append(el('p', 'cap', biz.length
      ? `Uber splits these into ${named.map((r) => `${esc(r.label.replace(/_/g, ' '))} ${fmt(r.n)}`).join(', ')} — ` +
        `business work is ${pct((biz.reduce((a, r) => a + r.n, 0) / total) * 100, 1)} of trips.`
      : `Uber labels every one of these ${fmt(total)} trips “${esc(named[0].label.replace(/_/g, ' '))}”. ` +
        `There is no Uber for Business work in the record — that channel is either not enabled for this org or unused.`));
  }
}

function financeComponents(comp, components) {
  /* Components arrive signed: fares and tips add, cash already collected and
     fees subtract. Drawing them all one way would show a deduction as income. */
  comp.body.innerHTML = '';
  // {rows, overlapping, first_period, last_period}; a bare array before.
  const compRows = components.rows || components;
  if (!compRows.length) {
    /* Two empties, two different actions. The breakdown is reported per PAYOUT
       PERIOD — a week at a time — and only a period the range holds ENTIRELY is
       counted, because counting one that straddles the edge would report part
       of a week as the whole of it. On a seven-day range that empties the panel
       while the database is full, and this note said "not collected yet",
       sending a reader to the collector for data already held. */
    comp.body.append(note(components.overlapping
      ? `No payout period fits inside this range. Uber reports this breakdown a week at a time, and `
        + `${countOf(components.overlapping, 'component')} of it ${components.overlapping === 1 ? 'overlaps' : 'overlap'} `
        + 'the range without being contained by it — counting those would report part of a week as if '
        + `it were the whole of one. The record runs ${dateStr(components.first_period)} to `
        + `${dateStr(components.last_period)}; widen the range to hold a whole period and it appears.`
      : 'No payout breakdown collected yet. Uber publishes components per payout period; they appear '
        + 'once a period covering this range has been pulled.'));
  } else {
    comp.body.append(componentTree(compRows));
  }
}

/* `plainRate` (the contract): a tip rate is a LEVEL, so it is a plain
   figure and not a green/amber/red pill (plan §4 #finance). */
function financeTips(tips, tipRows, tipList, tipAll, rankedTips, { plainRate = false } = {}) {
  /* Tips are the one quality signal riders pay for directly. */
  tips.body.innerHTML = '';
  if (!tipList.length) {
    tips.body.append(note('No tip data yet. Tips never appear in the trip feed — they come from the Uber payout breakdown, which fills in per payout period.'));
  } else {
    /* A rate over a tiny base is not a ranking.
       The top row was AED 10 of tips on AED 63 of fare — 15.75%, a green pill,
       first place — above a driver who took AED 30 on AED 506. A ratio needs
       a base before it means anything, so the tone is withheld below a floor
       and the row says why rather than disappearing. */
    /* The floor is the SERVER'S, and it excludes rather than merely untoning.
       ─────────────────────────────────────────────────────────────────────
       /api/earnings/tips has `HAVING sum(net_fare) >= 300`, so a driver below
       the floor never reaches this page at all. It returns fare_floor,
       excluded_n and total so the page can say so — its own comment asks for
       exactly the sentence below — and the page instead hardcoded 300 again
       and counted the received rows that fall under it. That count is always
       ZERO, because the server already removed them, so the branch explaining
       a short list could never fire and the seven drivers it dropped were
       invisible. One filter, applied twice, disclosed at neither end. */
    const FARE_FLOOR = tipRows?.fare_floor ?? 300;
    const excluded = tipRows?.excluded_n ?? 0;
    const rankedTotal = tipRows?.total ?? tipList.length;
    const ranked = [...tipList].sort((a, b) => {
      const af = +a.fare >= FARE_FLOOR, bf = +b.fare >= FARE_FLOOR;
      if (af !== bf) return af ? -1 : 1;
      return (+b.tip_pct || 0) - (+a.tip_pct || 0);
    });
    tips.body.append(tableFrom(ranked.slice(0, 30), [
      { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name || r.driver_ext_id) },
      { label: 'Tips', key: 'tips', num: true, render: (r) => money(r.tips, 'AED', 2) },
      { label: 'Net fare', key: 'fare', num: true, render: (r) => money(r.fare) },
      { label: 'Tip rate', key: 'tip_pct', num: true, render: (r) => {
        if (r.tip_pct == null) return '<span class="ent-off" title="no net fare recorded for this driver">—</span>';
        const enough = +r.fare >= FARE_FLOOR;
        return enough
          ? (plainRate ? `${(+r.tip_pct).toFixed(2)}%`
            : `<span class="pill ${+r.tip_pct >= 3 ? 'ok' : +r.tip_pct >= 1 ? 'warn' : 'bad'}">${(+r.tip_pct).toFixed(2)}%</span>`)
          : `<span class="dim" title="only ${esc(money(r.fare))} of net fare — too small a base to rank on">`
            + `${(+r.tip_pct).toFixed(2)}%</span>`;
      } },
    ], { sortable: true, sortId: 'tips' }));
    const SHOWN = Math.min(30, ranked.length);
    tips.body.append(el('p', 'cap',
      `Tip rate is tips as a share of net fare. ${plainRate ? 'It is a plain figure — a level is not better or worse — dimmed below'
        : 'It is only toned above'} ${money(FARE_FLOOR)} of net fare, `
      + 'because a 15% rate on AED 63.00 outranks a 6% rate on AED 506.00 while meaning less. '
      + 'It reflects the ride experience more than the route, which is what makes it coachable.'
      + (rankedTotal > SHOWN
        ? ` Showing the ${fmt(SHOWN)} highest of ${countOf(rankedTotal, 'ranked driver')}.` : '')
      + (excluded
        ? ` ${countOf(excluded, 'driver')} took less than ${money(FARE_FLOOR)} of net fare in this `
          + `window and ${plural(excluded, 'is', 'are')} not ranked at all — the rate would be a `
          + 'ratio over a base too small to compare.'
        : '')
      /* Why this table adds up to less than the tile above it. It is the same
         arithmetic that made the tile wrong for as long as it was derived from
         these rows: a ranking's total is not the population's. */
      + (tipAll?.tips != null && rankedTips < +tipAll.tips - 0.5
        ? ` These rows carry ${money(rankedTips)} of the fleet's ${money(+tipAll.tips)} — the rest was `
          + 'tipped to drivers below the floor or outside the top of the ranking, which is why the '
          + 'tile above is the larger number.'
        : '')));
  }
}

function financeLedger(led, ledger) {
  led.body.innerHTML = '';
  if (ledger.length) {
    /* Signed. Math.abs() made platform fees and VAT — money going out — read
       as credits in the same colour as the bonuses beside them, and dropped
       the net total that says whether the ledger is a cost or an income. */
    /* `n: +r.amount || 0` drew a ledger category whose amount is NULL as a
       zero-length bar labelled with the category name and the literal text "0"
       — reading as a category that netted to nothing, beside categories that
       genuinely did. charts.js hbars() cannot tell the two apart (it repeats
       the same coercion), so the split is made here: only categories carrying
       an amount are charted, and the rest are named underneath. `r.n` is
       already on the row as the number of ledger lines behind the category, so
       a category with lines and no amount can be described exactly. */
    const priced = ledger.filter((r) => r.amount != null);
    const unpriced = ledger.filter((r) => r.amount == null);
    if (!priced.length) {
      /* Rows exist and not one of them carries a figure. hbars() handed an
         empty list would print the generic "Nothing to show", which is the
         wrong fact — the ledger is not empty, it is unvalued. */
      led.body.append(note(`The ledger holds ${countOf(ledger.length, 'category', 'categories')} for `
        + 'this range and no amount on any line of any of them. Nothing is charted, because a bar '
        + 'would be a length nobody measured; this is a ledger nobody valued, not a ledger of '
        + 'noughts.'));
      return;
    }
    const ledRows = priced.slice(0, 12);
    hbars(led.body, ledRows.map((r) => ({ label: String(r.category).replace(/_/g, ' '), n: +r.amount, n_rows: r.n })), {
      valueFmt: (v) => money(v),
      legend: [['--mk-fill', 'paid to the fleet'], ['--mk-neg', 'taken from the fleet']] });
    const net = priced.reduce((a, r) => a + (+r.amount || 0), 0);
    const plats = [...new Set(ledger.map((r) => r.platform).filter(Boolean))];
    led.body.append(el('p', 'cap',
      `Net across ${countOf(priced.length, 'category', 'categories')}: `
      + `${net < 0 ? '−' : ''}${money(Math.abs(net))}`
      + (plats.length ? ` · reported by ${plats.map(sourceLabel).join(', ')}` : '')
      + '. Negative rows are deductions — commission, VAT, adjustments — and are drawn as deductions '
      + 'rather than as magnitudes.'
      + (unpriced.length
        ? ` ${countOf(unpriced.length, 'further category', 'further categories')} `
          + `${plural(unpriced.length, 'appears', 'appear')} in the ledger with no amount on any of `
          + `${plural(unpriced.length, 'its', 'their')} lines, and ${plural(unpriced.length, 'is', 'are')} `
          + 'left off this chart rather than drawn at nought — a category nobody valued is not a '
          + 'category that netted to nothing.'
        : '')));
  } else empty(led.body, 'Ledger fills once Yango/Bolt credentials are set');
}

async function financeClassic(root) {
  const vfHost = el('div'); root.append(vfHost);
  const kh = el('div'); root.append(kh); loading(kh);
  const g = el('div', 'grid g2'); root.append(g);
  /* Money in per day — all of it, not the metered eighth.
     ─────────────────────────────────────────────────────────────────────────
     This drew sum(trip.price) and captioned it "Metered fares only", which was
     an honest label on a dishonest panel: on this fleet the metered half is
     almost nothing. Measured on production for 1–3 Sept 2026, the series
     totalled AED 12,313 against AED 81,385 actually accounted for over the
     same three days — 15% of the money, on the page whose subject is the
     money. And the missing 85% is not spread evenly: 2,073 of the window's
     2,293 bookings are Uber's, and Uber's supplier trip export carries no fare
     column at all, so every one of them arrives with price NULL. The channels
     that do price per trip are the small ones — hotel 110 of 112 bookings,
     Yango 7 of 7, Bolt 53, which is every completed order it had.

     driver_day.money is the resolution the collector already makes: the
     statement's net where a channel filed one, its fares where it did not,
     at Dubai-day grain. That is what this draws, with the metered share and
     the grain said underneath rather than left for a reader to assume. */
  const rev = panel('Mixed-basis revenue per day',
    'Everything the fleet was paid, by the day it was earned — the platforms\u2019 own '
    + 'statements where they file one, and the metered fare where they do not'); g.append(rev.panel);
  const pay = panel('Payment mix', 'Cash vs card vs wallet — cash is money the fleet has to collect'); g.append(pay.panel);
  const g2 = el('div', 'grid g2'); root.append(g2);
  /* The old caption named Uber Black and Comfort over a table that can never
     contain them: the Uber trip export has no fare column, so the only rows
     that can ever appear here are the hotel and Yango ones. The honest
     sentence already existed twenty lines down and only fired when the table
     was completely empty. */
  /* This ended "no Uber tier can reach this table however much it earned",
     printed directly above a table whose top four rows are now Uber tiers with
     real per-trip fares. It was the flattest never-will sentence left in the
     product and the guard test written to stop exactly that did not match it —
     both are fixed, and test/fare_reason_shared.test.mjs now reads the server
     files too. */
  const tier = panel('What each priced tier earns',
    `A tier appears here once its rides carry a fare. ${UBER_FARE_WHY}, so an Uber tier fills in `
    + 'behind that walk while the hotel and Yango bookings, which are priced on the trip itself, '
    + 'have always been here.');
  g2.append(tier.panel);
  const comp = panel('What makes up a payout', 'Fares, tips, promotions and what the platform deducts'); g2.append(comp.panel);
  const tips = panel('Tips by driver', 'Service quality expressed in money. Riders tip the experience, not the route.'); root.append(tips.panel);
  const led = panel('Ledger by category', 'Platform fees, bonuses and adjustments'); root.append(led.panel);
  [rev.body, pay.body, tier.body, comp.body, tips.body, led.body].forEach(loading);

  const [k, daily, payDetail, byProd, ledger, components, tipRows, bySvc, fin, inc] = await Promise.all([
    q('/api/kpis'), q('/api/trips/daily'), q('/api/mix/detail', { by: 'payment' }), q('/api/mix'),
    q('/api/finance/ledger'),
    q('/api/earnings/components').catch(() => []),
    q('/api/earnings/tips').catch(() => []),
    q('/api/mix', { by: 'service' }).catch(() => []),
    /* The day series that carries the payout half as well as the fares. */
    q('/api/finance/daily').catch(() => null),
    /* NET REVENUE, FROM THE ONE SOURCE (REV1): the Income Statement's. */
    q('/api/finance/income-statement').catch((e) => ({ failed: String(e.message || e) })),
  ]);

  /* Cash is three labels on this fleet — `cash` (Uber), `cash-driver` and
     `cash-supervisor` (hotel) — and /api/mix/detail returns them ordered by
     count, so `.find` always landed on the Uber one, whose revenue is null
     because that export has no fare column. The tile rendered "—" while the
     fleet was holding real money. Read from the settlement endpoint instead, so
     this and the Settlement page cannot disagree about what cash is. */
  const settle = await q('/api/settlement/mix').catch(() => ({ classes: [] }));
  const cash = (settle.classes || []).find((c) => c.settlement_class === 'cash');

  /* Finance's headline is not how much came in — Revenue by channel answers
     that. It is how much of it the fleet is still CHASING: cash a driver
     collected is money the fleet has not got yet, and it is the one figure on
     this page that is a task rather than a fact. */
  verdict(vfHost, financeVerdict(cash, k, settle));
  /* Tolerant of both shapes. The backend audit gave /api/earnings/tips the
     {rows, total, shown, truncated} envelope every other list route carries —
     the same change it made to /api/driver/custody and /api/funnel/drivers.
     Two of those three were covered here and this one was not, so #finance
     died on `tipRows.reduce is not a function` the moment the two halves of
     the audit were merged. Neither half was wrong on its own; nobody ran the
     smoke on the merge. */
  const tipList = Array.isArray(tipRows) ? tipRows : (tipRows?.rows || []);
  /* The FLEET's tips, not the ranked list's.
     ───────────────────────────────────────────────────────────────────────
     These two lines added up `tipList`, which is /api/earnings/tips — ranked
     by tip rate, capped at 200 rows and filtered to drivers with at least
     AED 300 of net fare. The Tips tile then printed that sum as the fleet's
     tips — and this page opens on a two-day window, where 60 of 85 drivers are
     under the floor: measured on production 2026-09-02 at ?days=2, AED 68.96
     on the tile against a real AED 168.09, 59% of the fleet's tips missing.
     Over 365 days the same floor removes 0.2%, so the figure is wrong when the
     page is opened and right by the time anybody checks it. The endpoint now
     selects the population total separately; `totals.ranked_tips` is what the
     table below still adds up to. */
  const tipAll = tipRows?.totals || null;
  const rankedTips = tipList.reduce((a, r) => a + (+r.tips || 0), 0);
  const rankedFare = tipList.reduce((a, r) => a + (+r.fare || 0), 0);
  const tipTotal = tipAll?.tips != null ? +tipAll.tips : rankedTips;
  const fareTotal = tipAll?.fare != null ? +tipAll.fare : rankedFare;

  /* Every money figure here covers only the trips that carry a fare. The Uber
     trip export has no fare column at all and telematics trips have none
     either, so on this fleet that is roughly a fifth of the rows. Dividing by
     everything showed an average fare of AED 6.98 against a real figure near
     AED 125. Each tile now names the base it was computed over. */
  const coverage = k.priced_pct != null
    ? `${fmt(k.priced_trips)} of ${fmt(k.trips)} trips carry a fare (${pct(k.priced_pct, 1)})`
    : 'no priced trips in this range';

  const kpis = kpiRow(financeTiles({ k, settle, cash, tipAll, tipTotal, fareTotal, coverage, inc }));
  kh.replaceWith(kpis);

  // Say the coverage out loud once, under the tiles, so nobody reads the
  // revenue line as the fleet's whole income.
  if (k.priced_pct != null && k.priced_pct < 90) {
    kpis.after(note(
      `Fares cover ${pct(k.priced_pct, 1)} of trips — the other ${fmt(k.trips - k.priced_trips)} ` +
      `carry no fare at all, because Uber's trip export omits them and telematics trips have none. ` +
      `That work is paid for, and the money arrives as weekly platform statements rather than per-trip ` +
      `fares, which is what Bank collection counts. The two are different measurements — a fare is what ` +
      `a rider paid, a payout is a statement net of the platform's commission — so Mixed-basis revenue is their sum ` +
      `and every tile below it is over fares only.`));
  }

  /* gapBars, not areaChart: a day whose statement has not arrived yet must be a
     HOLE, not a bar at zero. The current week's Uber statement lands on the
     following Monday, so the newest days in any window reaching to today have
     no payout half yet — drawn as an area that would be a cliff the fleet did
     not have, which is the same defect the landing page's trend chart was
     fixed for. */
  financeDaily(rev, fin);
  paymentDonut(pay.body, payDetail);

  financeTiers(tier, byProd, bySvc);

  financeComponents(comp, components);

  financeTips(tips, tipRows, tipList, tipAll, rankedTips);

  financeLedger(led, ledger);
}

/* ── #finance under the page contract (plan §4 finance) ──────────────────────
     00  AT A GLANCE — the verdict as the claim line (ruling 7: a tile that
         would print its figure is not drawn), then six tiles: Money in (the
         hero, every channel on its chosen basis), Platform payouts (its
         counted-elsewhere sentence kept), On-trip revenue, Cash collected —
         measured portion (its three states kept), Trip value booked and The
         open week (both new, from /api/finance/daily). Money in, Platform
         payouts and Trip value carry a week-on-week change over whole days
         and a sparkline; Money in's over closed statement weeks only.
     01  Money in, day by day — full width, one ink series, the open-week
         days hatched as what they are: derived from that day's own fares.
     02  Trip value a day | 03 Platform payouts a day.
     04  How the rider paid — ranked bars, one per settlement class, each
         still opening its own page.
     05  What each priced tier earns — full width, headed by Fares, Average
         fare and Revenue per km (the three tiles over priced trips only).
     06  What makes up a payout — full width, added in ink, deducted in grey.
     07  Tips by driver — headed by the fleet's Tips tile; the rate a plain
         figure (a level is not better or worse), the order unchanged.
     08  What the operator ledger added | 09 what it took out; the net line
         and the unvalued categories beneath the pair.
     †   fares coverage (the old note, word for word), money out (computed
         from the operator ledger, never hard-coded), payouts counted
         elsewhere.
   NOT ADOPTED: Money in as Uber's statement alone (live counts every
   channel); "every document a provider filed" and "over how many days each
   runs" (#receipts' job, and an 11th fetch here); "superseded filings" (also
   #receipts'); "ledger days 0 of 30" as fixed text (the rows carry ledger
   amounts); a hard-coded "no cost feed". */
function wholeDays(rows) {
  const today = dubaiDay(new Date());
  return rows.filter((r) => r.d < today);
}
/* The last seven whole days against the seven before them. Null — with the
   true reason — when the window does not hold two whole weeks of the series
   (derived open-week days are not the statement's and are left out of
   Money in's comparison). */
function finWow(rows, key, { skip = () => false } = {}) {
  const days = wholeDays(rows).filter((r) => !skip(r) && r[key] != null && !r.nothing_recorded);
  if (days.length < 14) {
    return { value: null, na: `not compared: this window holds ${days.length} whole ${days.length === 1 ? 'day' : 'days'} of it, and a week against a week needs fourteen` };
  }
  const sum = (a) => a.reduce((x, r) => x + (+r[key] || 0), 0);
  const now = sum(days.slice(-7)), before = sum(days.slice(-14, -7));
  if (!before) return { value: null, na: 'not compared: the week before holds nothing, and a change against nothing is not a percentage' };
  const a = days[days.length - 14].d, b = days[days.length - 8].d;
  return { value: ((now - before) / before) * 100, unit: '%', of: `against ${dayStr(a)} – ${dayStr(b)}` };
}
async function financeContract(root) {
  const gen = currentGen();
  const band = el('section', 'cband');
  const vHost = el('div');
  const tilesHost = el('div');
  band.append(secHead('00', 'At a glance', windowLabel()), vHost, tilesHost);
  root.append(band);
  loading(tilesHost);
  const rev = panel('Mixed-basis revenue, day by day',
    'Everything the fleet was paid, by the day it was earned — the platforms’ own '
    + 'statements where they file one, and the metered fare where they do not', 'fin-money');
  root.append(rev.panel);
  const g1 = el('div', 'grid g2'); root.append(g1);
  const tv = panel('Gross Revenue a day', 'Gross fare on every priced booking — what riders were charged, the top line of the Income Statement.', 'fin-tripvalue');
  const po = panel('Bank collection a day', 'What the platforms wired, by the day the work was done.', 'fin-payouts');
  g1.append(tv.panel, po.panel);
  const pay = panel('How the rider paid', 'Cash vs card vs wallet — cash is money the fleet has to collect', 'fin-paymix');
  root.append(pay.panel);
  const tier = panel('What each priced tier earns',
    `A tier appears here once its rides carry a fare. ${UBER_FARE_WHY}, so an Uber tier fills in `
    + 'behind that walk while the hotel and Yango bookings, which are priced on the trip itself, '
    + 'have always been here.', 'fin-tiers');
  root.append(tier.panel);
  const comp = panel('What makes up a payout', 'Fares, tips, promotions and what the platform deducts', 'fin-components');
  root.append(comp.panel);
  const tips = panel('Tips by driver', 'Service quality expressed in money. Riders tip the experience, not the route.', 'fin-tips');
  root.append(tips.panel);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const ladd = panel('What the operator ledger added', 'Bonuses and credits, largest first.', 'fin-led-add');
  const ltook = panel('What it took out', 'Fees, VAT and adjustments, largest first — each a deduction.', 'fin-led-took');
  g2.append(ladd.panel, ltook.panel);
  const ledNote = el('div'); root.append(ledNote);
  const absHost = el('div'); root.append(absHost);
  [rev.body, tv.body, po.body, pay.body, tier.body, comp.body, tips.body, ladd.body, ltook.body].forEach(loading);

  const [k, payDetail, byProd, ledger, components, tipRows, bySvc, fin, settle, reg, inc] = await Promise.all([
    q('/api/kpis'), q('/api/mix/detail', { by: 'payment' }), q('/api/mix'),
    q('/api/finance/ledger'),
    q('/api/earnings/components').catch(() => []),
    q('/api/earnings/tips').catch(() => []),
    q('/api/mix', { by: 'service' }).catch(() => []),
    q('/api/finance/daily').catch(() => null),
    q('/api/settlement/mix').catch(() => ({ classes: [] })),
    /* The operator ledger, for Money out. Through qAll so the window goes
       with it; the answer's own from/to say what it covered (the route read
       only from/to until S5, and answered a named period with everything). */
    qAll('/api/ledger/entries').catch(() => null),
    /* NET REVENUE, FROM THE ONE SOURCE (REV1): the Income Statement's. */
    q('/api/finance/income-statement').catch((e) => ({ failed: String(e.message || e) })),
  ]);
  if (!alive(gen)) return;
  const cash = (settle.classes || []).find((c) => c.settlement_class === 'cash');
  const tipList = Array.isArray(tipRows) ? tipRows : (tipRows?.rows || []);
  const tipAll = tipRows?.totals || null;
  const rankedTips = tipList.reduce((a, r) => a + (+r.tips || 0), 0);
  const rankedFare = tipList.reduce((a, r) => a + (+r.fare || 0), 0);
  const tipTotal = tipAll?.tips != null ? +tipAll.tips : rankedTips;
  const fareTotal = tipAll?.fare != null ? +tipAll.fare : rankedFare;
  const coverage = k.priced_pct != null
    ? `${fmt(k.priced_trips)} of ${fmt(k.trips)} trips carry a fare (${pct(k.priced_pct, 1)})`
    : 'no priced trips in this range';

  /* ── 00 ──────────────────────────────────────────────────────────────── */
  const vd = financeVerdict(cash, k, settle);
  verdict(vHost, vd);
  const base = Object.fromEntries(financeTiles({ k, settle, cash, tipAll, tipTotal, fareTotal, coverage, inc })
    .map((t) => [t.label, t]));
  const fr = (fin && fin.rows) || [];
  const ft = fin?.totals || {};
  const opens = (fin?.open_statement || []).filter((o) => o);
  const spark = (key, skip = () => false) => wholeDays(fr).map((r) => (r.nothing_recorded || skip(r) ? null : (r[key] == null ? null : +r[key])));
  const derived = (r) => !!r.money_derived;
  const { tiles: shown, dropped } = notRepeated([
    { ...base['Net Revenue'], hero: true },
    { ...base['Mixed-basis revenue'], delta: fr.length ? finWow(fr, 'money', { skip: derived }) : null,
      spark: fr.length ? spark('money', derived) : null },
    { ...base['Bank collection'], delta: fr.length ? finWow(fr, 'payout') : null, spark: fr.length ? spark('payout') : null },
    base['On-trip revenue'],
    base['Cash trips (including POS)'],
    base['POS payments'],
    base['Cash in hand'],
    fin ? { label: 'Gross Revenue', value: money(ft.fares),
      sub: `gross fare on ${fmt(ft.priced_trips)} priced of ${fmt(ft.bookings)} bookings — what riders were charged, the top line of the Income Statement`,
      delta: finWow(fr, 'revenue'), spark: spark('revenue') }
      : { label: 'Gross Revenue', na: 'the daily money series did not load' },
    fin && +ft.money_derived_part > 0 && opens.length
      ? { label: 'The open week', value: money(ft.money_derived_part),
        sub: opens.map((o) => `${sourceLabel(o.platform)} ${dayStr(o.open_start)} – ${dayStr(o.open_end)}, `
          + `worked out at ${(o.rate * 100).toFixed(1)}% of that week's own fares over ${countOf(o.days, 'closed statement day')}`).join(' · ') }
      : { label: 'The open week', na: fin ? 'no week in this window is waiting for its statement' : 'the daily money series did not load' },
  ], vd.figure);
  /* No tile keeps a tone: every one is a level, not a change (plan §4:
     "these are levels"). Cash collected's warn and Money in's coverage warn
     are said in their sub-lines, which are kept word for word. */
  for (let i = 0; i < shown.length; i++) if (shown[i].tone) shown[i] = { ...shown[i], tone: null };
  /* With no cash held the verdict's figure IS Money in, so ruling 7 drops
     the hero tile; the next tile leads rather than a band with no hero. */
  if (shown.length && !shown.some((t) => t.hero)) shown[0] = { ...shown[0], hero: true };
  glance(tilesHost, shown);
  if (dropped?.sub) {
    const c = el('p', 'cap');
    c.innerHTML = `<b>${esc(dropped.label)}</b> — ${esc(dropped.sub)}`;
    band.append(c);
  }

  /* ── 01–03 · the day series ─────────────────────────────────────────── */
  /* The open week's days are hatched — the form gapBars gives a day that
     is not finished — because each is that day's own fares less the
     platform's commission, not the platform's statement. */
  financeDaily(rev, fin, { color: '--ink', hatchIf: derived,
    hatchNote: 'the open week: this day\u2019s own fares less the platform\u2019s commission, not its statement' });
  if (fr.some(derived)) {
    rev.body.append(el('p', 'cap fin-derived-key', 'Hatched bars are the open week: each is that day’s own fares less '
      + 'the platform’s commission at the rate measured over its closed weeks, because its statement has not been filed.'));
  }
  if (!fr.length) {
    empty(tv.body, 'The daily money series did not load.');
    empty(po.body, 'The daily money series did not load.');
  } else {
    gapBars(tv.body, fr.map((r) => ({ ...r, tv_gap: r.revenue == null })), { x: 'd', y: 'revenue', label: 'gross revenue',
      color: '--ink', gapKey: 'tv_gap', gapLabel: 'no priced booking on this day', valueFmt: (v) => money(v) });
    tv.body.append(el('p', 'cap', esc(`${money(ft.fares)} over the window, on ${fmt(ft.priced_trips)} of ${fmt(ft.bookings)} bookings that carry a fare of their own.`)));
    gapBars(po.body, fr.map((r) => ({ ...r, po_gap: r.payout == null })), { x: 'd', y: 'payout', label: 'payouts',
      color: '--ink', gapKey: 'po_gap', gapLabel: 'no payout statement covers this day yet', valueFmt: (v) => money(v) });
    po.body.append(el('p', 'cap', esc(`${money(ft.payout)} over the window. A weekly payout is divided across its days here — an allocation, not a measurement of the day.`)));
  }

  /* ── 04 · how the rider paid ────────────────────────────────────────── */
  paymentDonut(pay.body, payDetail, { as: 'bars', atRide: true });

  /* ── 05 · tiers, headed by the three tiles over priced trips ─────────── */
  financeTiers(tier, byProd, bySvc);
  tier.body.prepend(kpiRow([base.Fares, base['Average fare'], base['Revenue per km']]));

  /* ── 06 · the payout ────────────────────────────────────────────────── */
  financeComponents(comp, components);

  /* ── 07 · tips, headed by the fleet's tips ──────────────────────────── */
  financeTips(tips, tipRows, tipList, tipAll, rankedTips, { plainRate: true });
  tips.body.prepend(kpiRow([base.Tips]));

  /* ── 08 | 09 · the operator ledger, each way ────────────────────────── */
  ladd.body.innerHTML = ''; ltook.body.innerHTML = '';
  if (!ledger.length) {
    empty(ladd.body, 'Ledger fills once Yango/Bolt credentials are set');
    empty(ltook.body, 'Ledger fills once Yango/Bolt credentials are set');
  } else {
    const priced = ledger.filter((r) => r.amount != null);
    const unpriced = ledger.filter((r) => r.amount == null);
    const addR = priced.filter((r) => +r.amount > 0).sort((a, b) => b.amount - a.amount);
    const tookR = priced.filter((r) => +r.amount < 0).sort((a, b) => a.amount - b.amount);
    const lab = (r) => String(r.category).replace(/_/g, ' ');
    if (addR.length) hbars(ladd.body, addR.slice(0, 12).map((r) => ({ label: lab(r), n: +r.amount })), { signed: false, color: '--mk-fill', valueFmt: (v) => money(v) });
    else empty(ladd.body, priced.length ? 'No category added money in this range.' : 'No category carries an amount.');
    if (tookR.length) hbars(ltook.body, tookR.slice(0, 12).map((r) => ({ label: lab(r), n: Math.abs(+r.amount) })), { signed: false, color: '--mk-neg', valueFmt: (v) => money(-v) });
    else empty(ltook.body, priced.length ? 'No category took money out in this range.' : 'No category carries an amount.');
    const net = priced.reduce((a, r) => a + (+r.amount || 0), 0);
    const plats = [...new Set(ledger.map((r) => r.platform).filter(Boolean))];
    ledNote.append(el('p', 'cap', esc(!priced.length
      ? `The ledger holds ${countOf(ledger.length, 'category', 'categories')} for this range and no amount on any line of any of them — a ledger nobody valued, not a ledger of noughts.`
      : `Net across ${countOf(priced.length, 'category', 'categories')}: ${net < 0 ? '−' : ''}${money(Math.abs(net))}`
        + (plats.length ? ` · reported by ${plats.map(sourceLabel).join(', ')}` : '') + '.'
        + (unpriced.length ? ` ${countOf(unpriced.length, 'further category', 'further categories')} `
          + `${plural(unpriced.length, 'appears', 'appear')} with no amount on any line and ${plural(unpriced.length, 'is', 'are')} left off `
          + 'rather than drawn at nought.' : ''))));
  }

  /* ── † ───────────────────────────────────────────────────────────────── */
  const wired = k.reported_payouts == null ? null : +k.reported_payouts;
  const counted = k.accounted_payouts == null ? 0 : +k.accounted_payouts;
  const elsewhere = k.uncounted_payouts != null ? +k.uncounted_payouts
    : (wired != null && wired - counted >= 1 ? wired - counted : 0);
  const rows = reg?.totals?.rows;
  const span = reg && (reg.from || reg.to) ? `between ${reg.from || 'the first entry'} and ${reg.to || 'today'}` : 'over the whole record';
  absenceBand(absHost, [
    { label: 'Trips that carry a fare', hl: true, fig: k.priced_pct != null ? pct(k.priced_pct, 1) : null, none: 'None',
      why: k.priced_pct != null && k.priced_pct < 90
        ? `Fares cover ${pct(k.priced_pct, 1)} of trips — the other ${fmt(k.trips - k.priced_trips)} `
          + 'carry no fare at all, because Uber’s trip export omits them and telematics trips have none. '
          + 'That work is paid for, and the money arrives as weekly platform statements rather than per-trip '
          + 'fares, which is what Bank collection counts. The two are different measurements — a fare is what '
          + 'a rider paid, a payout is a statement net of the platform’s commission — so Mixed-basis revenue is their sum '
          + 'and every tile below it is over fares only.'
        : k.priced_pct != null ? 'Nearly every trip in this range carries a fare of its own.' : 'No trip in this range carries a fare.' },
    { label: 'Money out', fig: null, none: 'No cost feed',
      why: 'No provider feed reports what the fleet spends. '
        + (reg ? `The operator ledger — charging, salary, advances — holds ${countOf(rows || 0, 'entry', 'entries')} ${span}; `
          + 'it records what a person typed, not a cost feed.'
          : 'The operator ledger did not answer, so what it holds is not known here.') },
    { label: 'Payouts counted elsewhere', fig: elsewhere ? money(elsewhere) : 'None',
      why: elsewhere ? 'Wired by the platforms and not counted as income here, because the same work is already counted on the '
        + 'channel’s own statement or fares — adding both would count it twice.'
        : 'Every payout wired in this range is counted as income.' },
  ]);
  pageFoot({ colophon: [windowLabel(), inc?.net_revenue != null ? `${money(inc.net_revenue)} Net Revenue` : null] }, root);
}

/* Safety — three pages, because "which car" and "which person" and "what kind
   of event" are three different questions and the page answered only the first.

   Four things were wrong here and they compounded: the endpoint fetched a
   driver and the view rendered only the plate, so the safety page named nobody;
   the driver it fetched was whoever holds the car TODAY, so a year-old event
   was attributed to the current holder; the four category columns did not add
   up to the Total beside them, with no residual column to explain the gap; and
   a device power fault was charted as harsh driving. */
const SAFETY_TABS = [
  { id: 'people', label: 'By driver', ic: '◧' },
  { id: 'vehicles', label: 'By vehicle', ic: '▤' },
  { id: 'events', label: 'By event type', ic: '△' },
];
V.safety = async (root) => {
  const tab = SAFETY_TABS.some((t) => t.id === state.param) ? state.param : 'people';
  root.append(tabBar(SAFETY_TABS, tab, (id) => href('safety', id === 'people' ? null : id)));
  const host = el('div', 'stack'); root.append(host);
  loading(host);
  const gen = currentGen();
  const [byType, vehPage, drvPage, fleetK] = await Promise.all([
    q('/api/alerts/summary'), q('/api/alerts/by-vehicle'),
    /* The driver ranking is conduct: a role that sees vehicles but not
       conduct (Finance, Technician, a wall screen) still gets the Vehicles
       and Events tabs, and the banner says the drivers were left out. */
    unlessWithheld(q('/api/alerts/by-driver'), { rows: [], totals: {} }),
    q('/api/kpis').catch(() => ({}))]);
  if (!alive(gen)) return;
  // Both now return {rows, totals}; the arrays are capped at 100 and the tiles
  // that used to be their lengths read as fleet facts.
  const byVeh = vehPage.rows || vehPage;
  const byDrv = drvPage.rows || drvPage;
  const vTot = vehPage.totals || {};
  const dTot = drvPage.totals || {};
  host.innerHTML = '';

  const total = byType.reduce((a, r) => a + r.n, 0);
  if (!total) {
    host.append(note('No harsh-driving event landed in this window. These come from the FMS '
      + 'telematics layer — check Collection gaps before reading that as good news.'));
    return;
  }
  /* Under the page contract (plan §4 #safety, all three tabs): one 00 band
     shared by the tabs — the verdict as its statement, the worst rate on the
     road the hero against the fleet's (up is worse), the fleet rate with the
     median driver, then the four existing figures with both cohort links;
     "events nobody held the car for" goes to the band's note with its
     figure. People: the rate bars in the FMS/InfoTrack identity (every event
     is from that alert feed), with the fleet rate named, and the spread of
     rates; Vehicles: the worst-vehicle bars in that identity; Events: one
     ranked list, driving kinds in the identity and the tracker's own faults
     in ink. The tables, the 200 km floor and the tabs unchanged; a † band. */
  const ak = contract();
  const safUnattr = (drvPage.totals || {}).unattributed ?? byVeh.reduce((a, r) => a + (r.unattributed || 0), 0);
  const AKB = ak ? glanceBand(host, safUnattr ? `${fmt(safUnattr)} events on a plate-day nobody held the car for` : 'every event has a driver') : null;

  /* Verified against /api/alerts/summary: it returns [{alert_type, n}] and
     nothing else, so every rate on this page has to come from the vehicle and
     driver totals beside it rather than from this array. */
  {
    const top = [...byType].sort((a, b) => b.n - a.n)[0];
    const tracked = +fleetK?.tracked_vehicles || vTot.vehicles || 0;
    const per = tracked ? Math.round(total / tracked) : null;
    const worst = (byDrv || [])[0];
    verdict(ak ? AKB.vHost : host, {
      claim: top
        ? `${top.alert_type} is ${Math.round((top.n / total) * 100)}% of every event the trackers raised`
        : `${fmt(total)} harsh-driving events`,
      figure: per != null ? fmt(per) : fmt(total),
      unit: per != null ? 'events per tracked vehicle' : 'events',
      tone: null,
      meta: tracked ? `${fmt(tracked)} tracked vehicles` : null,
      sub: `${fmt(total)} events across ${fmt(byType.length)} ${plural(byType.length, 'type')}.`
        /* Not when the top row is the unattributed bucket. The telematics feed
           raises an event against a VEHICLE, and where no custody record puts
           somebody in it that hour the row is "(unattributed)" — which is a
           bucket, not a person, and naming it in a sentence about whose
           driving is worst is an accusation against nobody. */
        + (worst?.driver_name && !/^\(|unattributed|unknown/i.test(worst.driver_name)
          ? ` The highest rate belongs to ${worst.driver_name}; a rate is only comparable per 100 km, `
            + 'which is what the table below ranks on.'
          : ' A rate is only comparable per 100 km, which is what the table below ranks on.')
        + ' These come from the telematics box, so no channel filter narrows them.',
    });
    /* The tracked count this rate is divided by leaves out the plates the
       tracker has stopped listing (FIXLIST C18) — it was 268 on production
       2026-11-12 with 132 of them frozen CABMAN listings, which halved the
       rate. The server's sentence names how many this figure dropped. Its own
       warn note rather than a clause on the verdict's sub-line, which the
       focus pass folds out of sight under the contract (focus.js decide()). */
    const asideS = rosterSentence(fleetK?.fleet_roster);
    if (asideS) (ak ? AKB.vHost : host).append(note(`Tracked vehicles: ${asideS}`, 'warn'));
  }
  /* A tracker losing power is a hardware fault, not a driving style. Charted
     together they were one number under a heading about harsh driving. */
  const DEVICE = /power|battery|tamper|disconnect|gps/i;
  const device = byType.filter((r) => DEVICE.test(r.alert_type));
  const driving = byType.filter((r) => !DEVICE.test(r.alert_type));
  const drivingN = driving.reduce((a, r) => a + r.n, 0);
  // Over the whole window, not over the returned rows.
  const unattributed = dTot.unattributed ?? byVeh.reduce((a, r) => a + (r.unattributed || 0), 0);

  /* Harsh driving comes from the box bolted to the car. There is no channel on
     it at all, so the platform chip at the top of the page narrows nothing —
     and /api/alerts/summary returned a byte-identical body under every value
     of it, which reads as "Uber drivers brake exactly as hard as everyone
     else" rather than as "this control does not apply here". */
  if (state.platform) {
    host.append(note(`The platform filter does not apply on this page. A harsh-braking event comes from `
      + `the telematics box on the vehicle, not from a booking channel, so there is no ${
        esc(sourceLabel(state.platform))} subset of it — every figure below is the whole fleet.`, 'warn'));
  }
  const fleetVehicles = fleetK.tracked_vehicles ?? fleetK.vehicles;
  const SAF_TILES = [
    { label: 'Driving events', value: fmt(drivingN), sub: 'harsh braking, acceleration, turns, speed' },
    { label: 'Device faults', value: fmt(total - drivingN),
      sub: 'power loss and similar — a tracker problem, not a driver one',
      tone: total - drivingN ? 'warn' : null },
    /* With a denominator. "Vehicles involved 63" is half the fleet or most of
       it depending on a number this page did not print. */
    { label: 'Vehicles involved', value: fleetVehicles
      ? `${fmt(vTot.vehicles ?? byVeh.length)} of ${fmt(fleetVehicles)}`
      : fmt(vTot.vehicles ?? byVeh.length),
      cohort: byVeh.length ? 'safety-vehicles' : null,
      sub: fleetVehicles
        ? `${pct(((vTot.vehicles ?? byVeh.length) / fleetVehicles) * 100, 0)} of the tracked fleet`
        : (vehPage.truncated ? `${fmt(byVeh.length)} shown` : 'every one of them listed below') },
    { label: 'Drivers named', value: fmt(dTot.drivers
      ?? byDrv.filter((r) => r.driver_name !== '(unattributed)').length),
      sub: 'people custody could attribute an event to',
      cohort: byDrv.length ? 'safety-drivers' : null },
    { label: 'Events nobody held the car for', value: fmt(unattributed),
      sub: unattributed ? 'no custody record for that plate on that day' : 'every event has a driver',
      tone: unattributed ? 'warn' : null },
  ];
  if (ak) safetyGlance(AKB, SAF_TILES, byDrv, fleetK);
  else host.append(kpiRow(SAF_TILES));

  if (tab === 'events' && ak) {
    const p = panel('The kinds of alert', 'Driving events first, in the alert feed\u2019s identity; the tracker\u2019s own faults after, in ink', 'saf-kinds');
    host.append(p.panel);
    const rows = [...driving.map((r) => ({ label: r.alert_type, n: r.n, dev: false })).sort((a, b) => b.n - a.n),
      ...device.map((r) => ({ label: `${r.alert_type} (fault in the tracker box)`, n: r.n, dev: true })).sort((a, b) => b.n - a.n)];
    const box = el('div'); p.body.append(box);
    hbars(box, rows, { signed: false, colorFor: (x) => (x.dev ? '--ink' : (sourceToken('fms') || '--mk-fill')) });
    p.body.append(el('p', 'cap', `${fmt(drivingN)} driving events (${pct((drivingN / total) * 100, 1)} of every alert) are behaviour the fleet can coach; `
      + `${fmt(total - drivingN)} device faults (${pct(((total - drivingN) / total) * 100, 1)}) are a hardware ticket — the two are never one total.`));
    safetyAbsence(host, { unattributed, byDrv, KM: 200 });
    return;
  }
  if (tab === 'events') {
    const g = el('div', 'grid g2'); host.append(g);
    const dp = panel('Driving events', 'Behaviour the fleet can coach.');
    donut(dp.body, driving.map((r) => ({ label: r.alert_type, n: r.n })));
    g.append(dp.panel);
    const fp = panel('Device faults', 'A tracker losing power is a hardware ticket, not a coaching conversation.');
    if (device.length) donut(fp.body, device.map((r) => ({ label: r.alert_type, n: r.n })));
    else empty(fp.body, 'No device fault in this window');
    g.append(fp.panel);
    host.append(note('These were one donut, totalled as a single figure under a heading about harsh '
      + 'driving. They are two different problems with two different owners.'));
    return;
  }

  if (tab === 'vehicles') {
    const vp = panel('Worst vehicles', 'Click a bar to open that vehicle.');
    hbars(vp.body, byVeh.slice(0, 12).map((r) => ({ label: r.plate, n: r.alerts })), {
      color: ak ? (sourceToken('fms') || '--mk-fill') : '--s8', ...(ak ? { signed: false } : {}),
      onClick: (d) => { location.hash = href('vehicle', d.label, 'safety'); } });
    host.append(vp.panel);
    /* Under the contract (plan §4 #safety/vehicles §05): the raw count ranks a
       busy car worst, so beside it each car's events per 100 km the alert
       feed covered (/api/vehicles/directory alerts_per_100km over alert_km —
       the vehicle Safety tab's basis), over the same 200 km floor #safety
       rates people on, the fleet's rate named. A second fetch that holds
       nothing up. */
    if (ak) {
      const rp = panel('Above the fleet rate, car by car', 'Events per 100 km the alert feed covered, for cars over 200 km of it', 'saf-veh-rate');
      host.append(rp.panel); loading(rp.body);
      q('/api/vehicles/directory').then((dir) => {
        if (!alive(gen)) return;
        rp.body.innerHTML = '';
        const rows = (Array.isArray(dir) ? dir : dir.rows || []).filter((r) => r.alerts_per_100km != null && Number(r.alert_km) >= 200)
          .sort((x, y) => Number(y.alerts_per_100km) - Number(x.alerts_per_100km));
        const fr = fleetK?.alerts_per_100km != null ? Number(fleetK.alerts_per_100km) : null;
        if (!rows.length) { rp.body.append(note('No car carries a rate over 200 km of the alert feed in this window.')); return; }
        const box = el('div'); rp.body.append(box);
        hbars(box, rows.slice(0, 12).map((r) => ({ label: r.plate, n: Number(r.alerts_per_100km), km: Number(r.alert_km) })), {
          signed: false, color: sourceToken('fms') || '--mk-fill', valueFmt: (v) => fmt(v, 1),
          shareOf: (x) => `over ${fmt(x.km)} km`, onClick: (x) => { location.hash = href('vehicle', x.label, 'safety'); } });
        const above = fr == null ? null : rows.filter((r) => Number(r.alerts_per_100km) > fr).length;
        rp.body.append(el('p', 'cap', (fr != null ? `The fleet runs at ${fmt(fr, 1)} per 100 km; ${countOf(above, 'car')} of the ${fmt(rows.length)} rated ${above === 1 ? 'is' : 'are'} above it. ` : 'The fleet\u2019s own rate was not measured in this window. ')
          + (rows.length > 12 ? `The 12 highest of ${fmt(rows.length)}. ` : '') + 'A car under 200 km of the feed is not rated here.'));
      }).catch(() => { rp.body.innerHTML = ''; rp.body.append(note('The per-car rates could not be loaded.')); });
    }
    /* Sixty-three rows starting straight under a chart of the worst twelve,
       with nothing saying what they were or how many. */
    const vtab = panel(`Every vehicle with an event — ${countOf(byVeh.length, 'vehicle')}`,
      'The four named categories and Other add up to Total. Drivers that window counts everyone who '
      + 'held the car on a day one of these happened.');
    host.append(vtab.panel);
    vtab.body.append(tableFrom(byVeh, [
      { label: 'Vehicle', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Total', key: 'alerts', num: true },
      { label: 'Harsh brake', key: 'harsh_brake', num: true },
      { label: 'Harsh accel', key: 'harsh_accel', num: true },
      { label: 'Sharp turn', key: 'sharp_turn', num: true },
      { label: 'Overspeed', key: 'overspeed', num: true },
      // The residual, so the columns and the total reconcile instead of
      // silently disagreeing by however many event types are not in the four.
      { label: 'Other', key: 'other', num: true },
      { label: 'Drivers that window', key: 'drivers', num: true },
      { label: 'Most often', key: 'top_driver',
        render: (r) => (r.top_driver ? entity('driver', r.top_driver_id, r.top_driver)
          : '<span class="ent-off" title="no custody record on the days these events happened">unattributed</span>') },
    ], { sortable: true, sortId: 'safetyveh', defaultSort: { key: 'alerts', dir: 'desc' } }));
    if (vehPage.truncated) {
      vtab.body.append(el('p', 'cap',
        `Showing ${fmt(byVeh.length)} of ${fmt(vTot.vehicles ?? byVeh.length)} vehicles with an event, `
        + 'the worst first. Sorting re-orders those rows and does not reach the rest.'));
    }
    vtab.body.append(note('Each event is attributed to whoever held the car ON THE DAY it happened, not to '
      + 'whoever holds it now — and vehicle_driver_day carries one row per platform, so custody is '
      + 'collapsed to one driver per plate-day before counting. Joining it directly once showed 584 '
      + 'events twice under two spellings of one name.'));
    if (ak) safetyAbsence(host, { unattributed, byDrv, KM: 200 });
    return;
  }

  // people
  const named = byDrv.filter((r) => r.driver_name !== '(unattributed)');
  const dp = panel('Who drives hardest', 'Events per 100 km of booked distance, where that distance is known.');
  /* SORTED by the rate the bars are drawn from, and only then cut to twelve.
     The rows arrive ordered by raw event count, so the bars — whose length is
     the per-100km rate — descended and then jumped, and a sequential ramp was
     painted down them reinforcing an order the lengths contradicted. A driver
     with 40 events over 3,000 km sat above one with 12 over 90.
     A rate also needs a small-sample floor: three events over 40 km is 7.5 per
     100 km and means nothing. */
  const KM_FLOOR = 200;
  /* alert_km, not booked_km — the distance the rate is actually divided by.
     The two differ whenever the alert feed was dark for part of the window,
     and the endpoint now measures the rate over the days the feed covered (see
     api/alert_coverage_sql.js). Filtering and labelling on the whole-window
     distance while dividing by the covered one would put a floor on one number
     and print it beside another: a driver could be excluded for "too little
     distance" on kilometres the rate never used, and the km beside each bar
     would not be the km the bar was computed from. */
  const rateKm = (r) => +(r.alert_km ?? r.booked_km);
  const rated = named.filter((r) => r.per_100km != null && rateKm(r) >= KM_FLOOR)
    .sort((a, b) => Number(b.per_100km) - Number(a.per_100km)).slice(0, 12);
  const thinKm = named.filter((r) => r.per_100km != null && rateKm(r) < KM_FLOOR).length;
  if (rated.length) {
    hbars(dp.body, rated.map((r) => ({
      label: `${r.driver_name} · ${fmt(rateKm(r))} km`, n: Number(r.per_100km), id: r.driver_ext_id })), {
      color: ak ? (sourceToken('fms') || '--mk-fill') : '--s8', valueFmt: (v) => `${fmt(v, 2)} / 100km`, signed: false,
      onClick: (d) => { if (d.id) location.hash = href('driver', d.id, 'quality'); } });
    dp.body.append(el('p', 'cap', 'Ordered by the rate the bars measure, with the distance it was '
      + `computed over beside each name. Drivers under ${fmt(KM_FLOOR)} booked km are left out`
      + (thinKm ? ` (${countOf(thinKm, 'driver')})` : '')
      + ' — a handful of events over a few kilometres produces a large rate and no finding. '
      + 'The distance is BOOKED kilometres: dividing by every trip in the table would count each '
      + 'journey twice, once as a booking and once as its telematics twin.'
      + (ak && fleetK?.alerts_per_100km != null ? ` The fleet as a whole runs at ${fmt(fleetK.alerts_per_100km, 2)} per 100 km.` : '')));
  } else {
    empty(dp.body, named.some((r) => r.per_100km != null)
      ? `No driver in this window has both events and at least ${fmt(KM_FLOOR)} km of booked distance to `
        + 'rate them over.'
      : 'No driver in this window has both events and a known distance');
  }
  host.append(dp.panel);
  if (ak) safetySpread(host, named.filter((r) => r.per_100km != null && rateKm(r) >= KM_FLOOR));
  /* The longest table on the page carried no heading — sixty-two rows of names
     and event counts that began immediately under a chart about something
     else, with nothing saying what the rows were or how many there were. */
  /* "Every" only when it is every. /api/alerts/by-driver caps its list, says so
     in `truncated`, and this heading claimed totality regardless — so on any
     window wide enough to reach the cap the page would have promised the whole
     fleet above the worst hundred of it. The vehicle table beside this one has
     read its own truncated flag since it was written; this one never did. */
  const dTrunc = drvPage.truncated;
  const dAll = dTot.drivers ?? byDrv.length;
  const dtab = panel(dTrunc
    ? `Drivers with an event — ${countOf(byDrv.length, 'row')} of ${fmt(dAll)}`
    : `Every driver with an event — ${countOf(byDrv.length, 'row')}`,
    'One row per person, plus a row for the events no custody record could attribute. '
    + 'The four named categories and Other add up to Events.');
  host.append(dtab.panel);
  dtab.body.append(tableFrom(byDrv, [
    { label: 'Driver', key: 'driver_name',
      render: (r) => (r.driver_ext_id ? entity('driver', r.driver_ext_id, r.driver_name)
        : `<span class="ent-off">${esc(r.driver_name)}</span>`) },
    /* Driving events, with the hardware said beside them rather than folded in.
       This page is a coaching list: it is read to choose a person to sit down
       with. A tracker losing power is not something you can coach, and on the
       worst-affected cars it was a quarter to a half of the number the reader
       was ranking on. The total is still there, in the tooltip and in the
       Other column, so nothing is hidden — it is just no longer the figure
       that decides the order. */
    { label: 'Events', key: 'driving_alerts', num: true,
      sortValue: (r) => +(r.driving_alerts ?? r.alerts) || 0,
      render: (r) => {
        const drive = r.driving_alerts != null ? +r.driving_alerts : +r.alerts || 0;
        const dev = +r.device_alerts || 0;
        return fmt(drive) + (dev
          ? `<span class="dim" title="and ${fmt(dev)} device faults — the tracker reporting its own power loss, which is a workshop ticket rather than a driving style. ${fmt(drive + dev)} alerts in total."> ·&nbsp;+${fmt(dev)} dev</span>`
          : '');
      } },
    { label: 'Harsh brake', key: 'harsh_brake', num: true },
    { label: 'Harsh accel', key: 'harsh_accel', num: true },
    { label: 'Sharp turn', key: 'sharp_turn', num: true },
    { label: 'Overspeed', key: 'overspeed', num: true },
    /* Which cars, not just how many. "18 events across 4 vehicles" is not
       something anybody can look into until they know which 4, and a count is
       not a thing you can click. */
    { label: 'Vehicles', key: 'plate_list', render: (r) => {
      const list = r.plate_list || [];
      if (!list.length) return `<span class="dim">${fmt(r.plates)}</span>`;
      return list.map((pl) => entity('vehicle', pl, pl)).join(' ')
        + (r.plates > list.length ? ` <span class="dim">+${fmt(r.plates - list.length)}</span>` : '');
    } },
    { label: 'Booked km', key: 'booked_km', num: true, render: (r) => fmt(r.booked_km) },
    /* The residual. by-vehicle carries an `other` column so its four categories
       reconcile with the Total beside them; by-driver did not, so six rows in
       sixty printed four numbers that did not add up to the fifth with nothing
       to explain the difference — 1,201 events shown as 703. Rendered from the
       endpoint's own column when it grows one, and computed here in the
       meantime so the arithmetic is visible either way. */
    { label: 'Other', key: 'other', num: true, render: (r) => {
      const four = (+r.harsh_brake || 0) + (+r.harsh_accel || 0) + (+r.sharp_turn || 0) + (+r.overspeed || 0);
      const rest = r.other != null ? +r.other : (+r.alerts || 0) - four;
      return rest > 0
        ? `<span title="event types outside the four columns — device faults and anything the tracker names differently">${fmt(rest)}</span>`
        : '0';
    } },
    { label: 'Per 100 km', key: 'per_100km', num: true,
      render: (r) => (r.per_100km == null
        ? `<span class="ent-off" title="${esc(r.per_100km_absent
          || 'no booked distance on the days these events happened')}">not measured</span>`
        : `${fmt(r.per_100km, 2)}${+(r.alert_km ?? r.booked_km) < 200
          ? '<span class="dim" title="under 200 km on the days the alert feed covered — too small a base to compare on"> ·  thin</span>' : ''}`) },
  ], { sortable: true, sortId: 'safetydrv', defaultSort: { key: 'driving_alerts', dir: 'desc' },
    capped: dTrunc ? `all ${fmt(dAll)} drivers with an event` : null }));
  if (dTrunc) {
    dtab.body.append(el('p', 'cap',
      `Showing ${fmt(byDrv.length)} of ${fmt(dAll)} drivers with an event, the worst first. `
      + 'Sorting re-orders those rows and does not reach the rest.'));
  }
  if (byDrv.some((r) => r.driver_name === '(unattributed)')) {
    dtab.body.append(note('"(unattributed)" is not a person. It is every event on a plate-day with no '
      + 'custody record — shown rather than folded into somebody else\'s total.'));
  }
  if (ak) safetyAbsence(host, { unattributed, byDrv, KM: KM_FLOOR });
};

/* ── #safety under the page contract ─────────────────────────────────────── */
function safetyGlance(AKB, SAF_TILES, byDrv, fleetK) {
  const rateKm = (r) => +(r.alert_km ?? r.booked_km);
  const rated = (byDrv || []).filter((r) => r.driver_name !== '(unattributed)' && r.per_100km != null && rateKm(r) >= 200)
    .sort((a, b) => Number(b.per_100km) - Number(a.per_100km));
  const fr = fleetK?.alerts_per_100km != null ? Number(fleetK.alerts_per_100km) : null;
  const rs = rated.map((r) => Number(r.per_100km)).sort((a, b) => a - b);
  const med = rs.length ? (rs.length % 2 ? rs[(rs.length - 1) / 2] : (rs[rs.length / 2 - 1] + rs[rs.length / 2]) / 2) : null;
  const worst = rated[0];
  const tiles = [
    worst ? { label: 'Worst rate on the road', value: `${fmt(worst.per_100km, 2)} / 100 km`, hero: true,
      sub: `${worst.driver_name} · over ${fmt(rateKm(worst))} km`,
      ...(fr != null ? { delta: { value: Number(worst.per_100km) - fr, kind: 'gap', invert: true, d: 2, of: `against the fleet's ${fmt(fr, 2)}` } } : {}) }
      : { label: 'Worst rate on the road', hero: true, na: 'no driver has events and at least 200 km of booked distance to rate them over' },
    fr != null ? { label: 'Fleet events per 100 km', value: fmt(fr, 2), sub: med != null ? `the median rated driver ${fmt(med, 2)}` : 'no driver rated over 200 km' }
      : { label: 'Fleet events per 100 km', na: 'the fleet rate was not measured in this window' },
    ...SAF_TILES.filter((x) => x.label !== 'Events nobody held the car for'),
  ];
  glance(AKB.tilesHost, bandTiles(tiles).tiles);
}
function safetySpread(host, rated) {
  const p = panel('The shape of the rated drivers', 'People over 200 km, by events per 100 km', 'saf-spread');
  host.append(p.panel);
  if (!rated.length) { p.body.append(note('Nobody is rated in this window.')); return; }
  /* Six equal bins from nought to a round ceiling over the worst rate. Fixed
     bins (0–5 … 80 or more) were drawn first and on production, where the
     median rated driver runs at 94 per 100 km, all but nine people fell in
     the last one — a histogram with one bar. */
  const top = Math.max(...rated.map((r) => +r.per_100km));
  const raw = top / 6;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || 10 * mag;
  const B = Array.from({ length: Math.max(1, Math.ceil(top / step + 1e-9)) }, (_, i) => [i * step, (i + 1) * step]);
  const box = el('div'); p.body.append(box);
  hbars(box, B.map(([lo, hi], i) => ({ label: `${fmt(lo, lo % 1 ? 1 : 0)}–${fmt(hi, hi % 1 ? 1 : 0)}`,
    n: rated.filter((r) => +r.per_100km >= lo && (i === B.length - 1 ? +r.per_100km <= hi : +r.per_100km < hi)).length })),
  { signed: false, color: sourceToken('fms') || '--mk-fill' });
}
function safetyAbsence(host, { unattributed, byDrv, KM }) {
  const named = (byDrv || []).filter((r) => r.driver_name !== '(unattributed)');
  const unrated = named.filter((r) => r.per_100km == null || +(r.alert_km ?? r.booked_km) < KM).length;
  const absHost = el('div'); host.append(absHost);
  absenceBand(absHost, [
    { label: 'What counts as harsh', fig: null, none: 'The tracker\u2019s call',
      why: 'The alert feed files an event when its own threshold trips; this product holds no threshold and cannot say how hard a brake was.' },
    { label: 'Events nobody could place', hl: unattributed > 0, fig: unattributed ? fmt(unattributed) : null, none: 'None',
      why: unattributed ? 'No custody record puts anybody in the car that day, so these are counted and never given to a person.' : 'Every event falls on a day somebody held the car.' },
    { label: 'Drivers who cannot be rated', fig: unrated ? `${fmt(unrated)} of ${fmt(named.length)}` : null, none: 'None',
      why: `Under ${fmt(KM)} booked km on the days the feed covered, or no booked distance at all — a rate over so little means nothing.` },
    { label: 'What actually happened', fig: null, none: 'Not recorded', why: 'No feed records an outcome — a collision, a complaint, a near miss. These are the box\u2019s own events, nothing more.' },
  ]);
  pageFoot({ colophon: [windowLabel(), 'the FMS/InfoTrack alert feed'] }, host);
}

V.unauthorized = async (root) => {
  const { segmentTable, withAttribution } = await page('unauthorized');
  /* Under the page contract (plan §4 #unauthorized): the verdict as the 00
     statement with the tiles — the one printing its figure folded into it by
     name (ruling 7), untoned, a mean a day over the last seven days against
     the seven before (down is better), Revenue forgone exact and ABSENT with
     the endpoint's own reason when there is no rate; the unexplained per day
     on its OWN axis (every interval seen beside it flattened the unexplained
     to the baseline), days the sensor did not collect as outlines; what the
     matcher decided as ranked bars that still open #segments/verdict; the
     vehicles with km beside the count; then, new, off the rows this page
     already holds — the nearest booking by channel, when they start, where
     they start, how long and how far; the flagged table and the seat-sensor
     health tables unchanged; a † band. */
  const ak = contract();
  const AKB = ak ? glanceBand(root, windowLabel()) : null;
  const vuHost = ak ? AKB.vHost : el('div');
  if (!ak) root.append(vuHost);
  const kh = el('div', 'kpis'); (ak ? AKB.tilesHost : root).append(kh);
  const g = el('div', 'grid g23'); root.append(g);
  const trend = panel('Unexplained trips per day', ak ? 'Journeys with no booking behind them, on their own axis' : 'Trips with no booking, against every trip the seat sensor saw'); g.append(trend.panel);
  const verdicts = panel(ak ? 'What the matcher decided' : 'What each flagged trip turned out to be', 'Every trip the seat sensor saw, and what explains it'); g.append(verdicts.panel);
  const veh = panel('Vehicles with unexplained trips', 'Ranked by count — click to inspect'); root.append(veh.panel);
  const list = panel('Flagged segments', 'Click a row for the full evidence trail'); root.append(list.panel);
  const health = panel('Seat-sensor health', 'A dead or stuck pad makes the numbers above unreliable'); root.append(health.panel);
  [kh, trend.body, verdicts.body, veh.body, list.body, health.body].forEach(loading);

  const gen = currentGen();
  /* Under the contract only: the attribution ladder, for the rung and the
     name beside "Driver that day" in the flagged table. NOT awaited with the
     rest: on production it answered in 29–32 s against a page that otherwise
     draws in five, and the first draft that put it in this Promise.all held
     the whole page for 129 s. The table draws on custody at once and gains
     the column when the ladder lands. Caught — a table with no attribution
     is the table as it was, and says so. */
  const attP = ak ? qAll('/api/unauthorized/attributed', { verdict: 'unauthorized', limit: 500 }).catch(() => null) : null;
  const [sum, daily, byVeh, rows, sensors] = await Promise.all([
    q('/api/unauthorized/summary'), q('/api/unauthorized/daily'), q('/api/unauthorized/by-vehicle'),
    q('/api/unauthorized/list', { verdict: 'unauthorized' }), q('/api/sensor-health'),
  ]);
  /* The reader has navigated. Everything below writes into panels that are no
     longer on the page — including root.insertBefore, which throws "not a
     child of this node" and whose catch replaces the whole view with an error
     box that only a reload clears. */
  if (!alive(gen)) return;
  // {rows, total, shown, truncated} — tolerant of the old bare array.
  const vehRows = byVeh.rows || (Array.isArray(byVeh) ? byVeh : []);
  const t = sum.totals || {};

  /* Verified against /api/unauthorized/summary on production before writing
     the sentence: totals carries unauthorized, authorized, unverifiable,
     pending, partial, stationary, segments, unauth_km, needs_a_human. */
  {
    const unauth = +t.unauthorized || 0;
    const human = +t.needs_a_human || 0;
    const segs = +t.segments || 0;
    const km = +t.unauth_km || 0;
    /* `partial` is NOT a partial match. This sentence said it was, twelve
       pixels above a tile reading "INCONCLUSIVE 71 — telemetry gaps — cannot
       judge" built from the identical field, so one number carried two
       incompatible meanings on one screen. The dictionary the product ships
       settles it (api/public/segments.js VERDICT_MEANS.partial: "A telemetry
       gap falls inside this window, so we cannot claim to have observed the
       whole interval"), and so does the reconciler: src/reconcile.js
       NON_CANDIDATE_REASON.partial is "the journey is cut off by the edge of
       available telemetry", and classifySegment() returns `partial` BEFORE
       findMatch() is ever called — so no booking was compared against these at
       all, let alone one that covered part of the movement.
       And their distance belongs beside the headline's: production
       /api/unauthorized/summary?days=2 on 2026-09-02 answers unauth_km 154
       against 2,227 km under the 71 partials, so the km the page led with was
       6% of the km it could not account for. */
    const partialN = +t.partial || 0;
    const partialRow = (sum.byVerdict || []).find((v) => v.verdict === 'partial');
    const partialKm = partialRow && partialRow.km != null && Number.isFinite(+partialRow.km)
      ? +partialRow.km : null;
    verdict(vuHost, {
      claim: unauth
        ? `${countOf(unauth, 'journey')} moved a car with no booking behind it`
        : segs ? 'Every journey in this window has a booking behind it'
          : 'No telematics journey in this window',
      figure: unauth ? fmt(unauth) : fmt(+t.authorized || 0),
      unit: unauth ? 'unauthorized' : 'accounted for',
      tone: unauth ? 'bad' : null,
      meta: segs ? `${fmt(segs)} journeys examined` : null,
      sub: `${fmt(km)} km ran under those journeys.`
        + (human ? ` ${fmt(human)} more ${plural(human, 'journey')} cannot be decided by the `
          + 'data alone and are waiting on a person.' : '')
        + (partialN ? ` A further ${fmt(partialN)} ${plural(partialN, 'journey')}`
          + (partialKm == null ? '' : ` carrying ${fmt(partialKm)} km, against the ${fmt(km)} above,`)
          + ' had a telemetry gap fall inside the interval, so we cannot claim to have observed the '
          + 'whole of it — no booking was compared against them either way.' : ''),
      recommend: unauth
        ? 'Each one opens its own segment page with the trace and the bookings it was compared against.'
        : null,
    });
  }
  const segTotal = (sum.byVerdict || []).reduce((a, r) => a + (+r.n || 0), 0);

  /* The seat-pad verdicts are computed HERE rather than beside the table at the
     bottom of this page, because the KPI row has to say what the table says.
     ─────────────────────────────────────────────────────────────────────────
     "NEVER TRIGGERS" needs enough fixes to be a claim. A plate with 0 occupied
     of 2 fixes was tagged red beside one with 0 of 213 — the second is a
     finding and the first is two samples. */
  const FIX_FLOOR = 20;
  /* {rows, total, shown, truncated} — tolerant of the old bare array, the same
     read /api/unauthorized/by-vehicle already gets a few lines above. */
  const sensorRows = sensors.rows || (Array.isArray(sensors) ? sensors : []);
  /* PER PROVIDER. /api/sensor-health returns CABMAN DT's pads, FMS's live
     seat counts and FMS's journey seat counts, each row naming its source; a
     row with no source is CABMAN's (the shape before FMS was a seat sensor).
     CABMAN's rule is unchanged and still computed here: at least FIX_FLOOR
     fixes and none occupied is a dead pad. The two FMS rules are the server's,
     carried on the row as `state`, `dead` and `reason`, because "dead" means
     something different for a count that never reads 0 on a journey. */
  const cabRows = sensorRows.filter((r) => !r.source || r.source === 'cabman');
  const fmsLiveRows = sensorRows.filter((r) => r.source === 'fms_live');
  const fmsTripRows = sensorRows.filter((r) => r.source === 'fms_trip');
  const sensorTotal = sensors.by_source?.cabman?.total ?? (sensors.by_source ? cabRows.length
    : (sensors.total ?? sensorRows.length));
  const flagged = cabRows.map((s2) => ({ ...s2,
    ratio: s2.total_fixes ? +(s2.occupied_fixes / s2.total_fixes * 100).toFixed(1) : null,
    verdict: s2.sensor_suspect_segments > 0 ? 'suspect'
      : s2.occupied_fixes > 0 ? 'ok'
        : s2.total_fixes >= FIX_FLOOR ? 'never triggers' : 'too few fixes to judge' }));
  const deadPads = flagged.filter((f) => f.verdict === 'never triggers').length;
  const deadLive = fmsLiveRows.filter((r) => r.dead).length;
  const deadTrip = fmsTripRows.filter((r) => r.dead).length;
  answer(root, 'unauthorized', { sum, vehicles: vehRows.length,
    stuck: +t.sensor_suspect || 0, dead: deadPads + deadLive + deadTrip });
  /* Five tiles accounted for 299 of 382 segments. `stationary` and
     `unverifiable` were in the donut beside them and had no tile, so the
     numbers on the page did not add up to the page — and `needs_a_human`, a
     field NAMED for an operator action, was displayed nowhere at all. */
  const UN_TILES = [
    /* A ride once across providers — see sum.dedupe_rule, printed under the
       per-provider table below. */
    ['Unexplained trips', fmt(t.unauthorized || 0),
      segTotal ? `of ${fmt(segTotal)} occupancy intervals, a ride counted once across providers — no booking on any channel`
        : 'no booking on any channel'],
    /* A null distance is not zero km. The tile printed a confident "0 km" for
       segments whose distance was never measured. */
    ['Unexplained km', t.unauth_km == null ? '—' : fmt(t.unauth_km) + ' km',
      t.unauth_km == null ? 'no distance was measured on these segments' : 'distance carried off-book'],
    /* THE SAME DISTANCE, IN THE UNIT PEOPLE ESCALATE ON.
       ─────────────────────────────────────────────────────────────────────
       A kilometre count is a statistic and nobody takes one to a conversation.
       The endpoint now prices it at the window's own revenue-per-km — the same
       definition /api/kpis publishes, over bookings carrying BOTH a fare and a
       distance — and the sub-line states that rate, because a money figure
       whose rate is unstated is what this product spent a month removing from
       its money pages.

       Forgone, not cost: these are kilometres that could have been sold and
       were not. The fuel and wear behind them is a different, smaller number
       nothing here measures, and calling this a cost would be the kind of
       reason-that-is-not-the-true-one the house rule forbids. */
    ['Revenue forgone', sum.value?.forgone_aed == null ? '—' : money(sum.value.forgone_aed),
      sum.value?.basis || 'no rate to value the unexplained distance at'],
    ['Matched to a booking', fmt(t.authorized || 0), 'legitimate, reconciled'],
    ['Occupied but stationary', fmt(t.stationary || 0), 'seat occupied, the vehicle never really moved'],
    /* Two counts, because one of them can never see the fault the tile is
       captioned for. `sensor_suspect` counts occupancy SEGMENTS whose reading
       was implausible — a pad stuck ON. A DEAD pad emits no occupancy segment
       at all, so it can never be counted here: on production
       /api/unauthorized/summary?days=2 (2026-09-02) sensor_suspect is 0 while
       /api/sensor-health over the same window puts 12 of 33 trackers on "never
       triggers". "0 — excluded, likely hardware" sat directly above that table.
       The units differ — segments against trackers — so both are named.
       data-count marks the figure countUp() may animate; see countUp(). */
    ['Seat-pad faults',
      `<span data-count>${fmt(t.sensor_suspect || 0)}</span> stuck · ${fmt(deadPads + deadLive + deadTrip)} dead`,
      `${fmt(t.sensor_suspect || 0)} occupancy ${plural(+t.sensor_suspect || 0, 'interval')} read as `
        + `implausible and excluded; ${fmt(deadPads)} of ${fmt(flagged.length)} CABMAN DT `
        + `${plural(flagged.length, 'tracker')} below never reported an occupied seat — a dead pad `
        + 'produces no interval to exclude'
        + (fmsLiveRows.length ? `; ${fmt(deadLive)} of ${fmt(fmsLiveRows.length)} FMS live seat counts `
          + 'never read 1 on a car that carried bookings' : '')
        + (fmsTripRows.length ? `; ${fmt(deadTrip)} of ${fmt(fmsTripRows.length)} FMS-tracked cars `
          + 'carried bookings with no FMS journey seat count' : '')],
    ['Inconclusive', fmt(t.partial || 0), 'telemetry gaps — cannot judge'],
    ['Could not be verified', fmt(t.unverifiable || 0), 'a revenue channel was unreadable at the time'],
    ['Needs a human', fmt(t.needs_a_human ?? ((t.unverifiable || 0) + (t.partial || 0))),
      'segments no rule can settle — somebody has to look'],
  /* Same one-line rule kpiRow() applies, measured on the TEXT so a value
     carrying markup is judged by what the reader sees. Without it .kpi .n's
     white-space:nowrap clips "0 stuck · 12 dead" at the card edge — the tile
     is overflow:hidden, so a cut figure gets not even an ellipsis. */
  ];
  if (ak) {
    kh.remove();
    unauthGlanceFleet(AKB, UN_TILES, t, sum, daily);
  } else kh.innerHTML = UN_TILES.map(([l, n, d]) => kpiTile({ label: l, html: n, sub: d })).join('');

  /* EACH PROVIDER'S OWN FIGURES, BESIDE THE COMBINED ONES ABOVE.
     ─────────────────────────────────────────────────────────────────────────
     Two seat-sensor providers and three sources since 2026-09-23: CABMAN DT,
     FMS's live seat count and FMS's journeys. The tiles above count a ride
     once across them; this table counts every segment each provider produced,
     and the sentence under it is the rule that relates the two — without it a
     reader who adds the providers up gets more than the tile and has no way to
     find out why. A provider with nothing here reads "no evidence", with its
     true reason as the title, never 0. */
  if (sum.by_source) {
    const bp = panel('By seat-sensor provider',
      'Each provider’s own figures — every segment it produced, before a ride is counted once');
    root.insertBefore(bp.panel, g);
    const srcRows = SEG_SOURCES.map((s) => ({ source: s, ...(sum.by_source[s] || {}) }));
    const none = (r) => `<span class="ent-off" title="${esc(r.absent || 'no segment from this provider')}">no evidence</span>`;
    bp.body.append(tableFrom(srcRows, [
      { label: 'Provider', key: 'source', render: (r) => esc(r.label || SEG_SOURCE_LABEL[r.source]) },
      { label: 'Segments', key: 'segments', num: true, render: (r) => (r.segments ? fmt(r.segments) : none(r)) },
      { label: 'Unexplained', key: 'unauthorized', num: true,
        render: (r) => (r.unauthorized == null ? none(r) : fmt(r.unauthorized)) },
      { label: 'Unexplained km', key: 'unauth_km', num: true,
        render: (r) => (r.unauthorized == null ? none(r) : r.unauth_km == null ? '—' : `${fmt(r.unauth_km)} km`) },
      { label: 'Matched to a booking', key: 'authorized', num: true,
        render: (r) => (r.authorized == null ? none(r) : fmt(r.authorized)) },
      { label: 'Days with evidence', key: 'days_with_data', num: true,
        render: (r) => (r.days_with_data == null ? none(r)
          : `${fmt(r.days_with_data)}${r.first_day ? ` <span class="dim">${esc(dateStr(r.first_day))} – ${esc(dateStr(r.last_day))}</span>` : ''}`) },
    ], { compact: true }));
    if (sum.dedupe_rule) bp.body.append(el('p', 'cap', sum.dedupe_rule));
  }

  /* What the figures above actually cover.
     When CABMAN was the only seat sensor its evidence spanned about three
     days, and the page reported "0 unexplained trips" over a thirty-day
     window on that basis — right about three days, presented as an answer
     about thirty. Three sources now reach back three different distances, so
     the note names each provider's days. */
  const cov = sum.coverage;
  if (cov && !cov.complete) {
    const w = el('div', 'panel');
    const per = cov.by_source
      ? ` By provider: ${SEG_SOURCES.map((s) => `${esc(SEG_SOURCE_LABEL[s])} ${fmt(cov.by_source[s]?.days_with_data || 0)}`
        + ` ${plural(cov.by_source[s]?.days_with_data || 0, 'day')}`).join(', ')}.`
      : '';
    w.innerHTML = `<div class="note warn">Seat-occupancy evidence covers `
      + `<b>${fmt(cov.days_with_data)} of the ${fmt(cov.days_in_window)} days</b> in this window.${per} `
      + `The other ${fmt(cov.days_in_window - cov.days_with_data)} have no seat evidence from any provider, so nothing `
      + `on them could be judged either way — the figures below describe the days that do, not the range you picked. `
      + 'CABMAN DT’s pad and FMS’s live seat count are polls with no history behind them; FMS journeys '
      + 'reach back about two years but are judged only over the windows the reconciler has run.</div>';
    root.insertBefore(w, g);
  }

  if (t.low_confidence) {
    const w = el('div', 'panel');
    w.innerHTML = `<div class="note err">⚠ ${countOf(t.low_confidence, 'flagged segment')} `
      + `${plural(t.low_confidence, 'was', 'were')} assessed while a revenue channel was unavailable `
      + '— a booking may exist that we could not read. Fix the source in Settings before acting on '
      + 'these.</div>';
    root.insertBefore(w, g);
  }

  /* Every click here used to open a modal. A flag against a named driver is
     the most serious claim this product makes, and it needs an address you can
     paste into a message — so each of these now navigates to a page. */
  /* The unexplained count against every occupancy interval seen that day.
     This plotted `unauthorized` alone under a title promising "unauthorized vs
     booked", and unauthorized is zero on every day — so a page holding 136
     segments drew an empty chart on an axis of 0 to 1, and read as "we looked
     and there is nothing". The truth is that 68 of those 136 could not be
     judged at all, which is a different statement entirely.

     gapBars rather than barChart, because a day with no seat-occupancy data and
     a day where the sensor saw nobody are different facts and only one of them
     is a zero. */
  if (ak) {
    /* Into boxes of their own (a chart drawn into a host not laid out yet
       redraws and clears it), so the panels' loading skeletons go first —
       left in place, they sat under the charts for good. */
    trend.body.innerHTML = ''; verdicts.body.innerHTML = '';
    const tb = el('div'); trend.body.append(tb);
    gapBars(tb, daily, { x: 'd', y: 'unauthorized', color: '--mk-fill', label: 'unexplained',
      gapLabel: 'no seat-occupancy data',
      onClick: (d) => { location.hash = href('segments', 'day', dayKey(d.d)); } });
    const seen = daily.reduce((a, d) => a + (+d.segments || 0), 0);
    trend.body.append(el('p', 'cap', `${fmt(daily.reduce((a, d) => a + (+d.unauthorized || 0), 0))} unexplained of the `
      + `${fmt(seen)} occupancy intervals seen over these days, each counted once across providers. An outline is a day with `
      + 'no seat-occupancy data. Click a day for its segments.'));
    const vb = el('div'); verdicts.body.append(vb);
    hbars(vb, (sum.byVerdict || []).map((r) => ({ label: String(r.verdict).replace(/_/g, ' '), n: +r.n || 0, v: r.verdict })),
      { signed: false, color: '--mk-fill', onClick: (d) => { location.hash = href('segments', 'verdict', d.v); } });
  } else {
  gapBars(trend.body, daily, { x: 'd', y: 'unauthorized', secondary: 'segments',
    color: '--s8', label: 'unexplained', secondaryLabel: 'occupancy intervals seen',
    gapLabel: 'no seat-occupancy data',
    onClick: (d) => { location.hash = href('segments', 'day', dayKey(d.d)); } });
  trend.body.append(el('p', 'cap', 'The pale bar is every occupancy interval seen that day; the solid one is the '
    + 'unexplained share. Both count a ride once across providers. Click for that day’s segments — the day’s '
    + 'full picture, every source and platform, is on its own page.'));
  donut(verdicts.body, (sum.byVerdict || []).map((r) => ({ label: r.verdict, n: r.n })),
    { onClick: (d) => { location.hash = href('segments', 'verdict', d.label); } });
  }

  veh.body.innerHTML = '';
  // Show who was driving, not just which plate — a flag against a car nobody can
  // name is not something anyone can act on.
  if (vehRows.length) {
    hbars(veh.body, vehRows.slice(0, 12).map((r) => ({
      label: r.drivers ? `${r.plate} · ${r.drivers}` : `${r.plate} · driver unknown`,
      plate: r.plate, n: r.unauthorized, km: r.unauth_km })), ak
      ? { signed: false, color: '--mk-fill', shareOf: (d) => (d.km != null ? `${fmt(d.km)} km` : 'no distance'),
        onClick: (d) => { location.hash = href('segments', 'plate', d.plate || d.label); } }
      : { color: '--s8', onClick: (d) => { location.hash = href('segments', 'plate', d.plate || d.label); } });
    const vcap = el('p', 'cap');
    vcap.innerHTML = esc(byVeh.total > 12
      ? `The 12 worst of ${fmt(byVeh.total)} vehicles with an unexplained trip in this range.`
      : 'Every vehicle with an unexplained trip in this range.')
      + ' Each bar counts a ride once across providers.'
      + (byVeh.by_source ? ` Unexplained segments by provider: ${bySourceLine(byVeh.by_source, 'unauthorized')}.` : '');
    veh.body.append(vcap);
  } else empty(veh.body, 'No unexplained trips detected in this range');

  /* The evidence table lives in segments.js now. This page and that one were
     two implementations of the same table and had drifted: this one printed a
     hardcoded English sentence keyed on the verdict, with no entry for
     `unverifiable` or `pending`, so eight of fifty-two segments opened a blank
     "Why this verdict". Every row is a link to that segment's own page. */
  list.body.innerHTML = '';
  /* 33 flagged segments render 6,505px — each row carries an evidence trail,
     which is right for the ones being examined and wrong for all of them at
     once. */
  if (!ak) foldRows(list.body, segmentTable(rows), { shown: 8, total: rows.length, noun: 'segment', key: 'unauth-seg' });
  else {
    const tHost = el('div'); const tCap = el('p', 'cap');
    list.body.append(tHost, tCap);
    const drawFlagged = (rs, opts) => { tHost.innerHTML = ''; foldRows(tHost, segmentTable(rs, opts), { shown: 8, total: rows.length, noun: 'segment', key: 'unauth-seg' }); };
    drawFlagged(rows, {});
    if (rows.length) {
      tCap.textContent = 'Who the evidence names is still loading — until it lands, the table carries day-grain custody: who held the car that day, not a narrowed name.';
      attP.then((attRaw) => {
        if (!alive(gen)) return;
        const wa = withAttribution(rows, attRaw);
        if (wa.att) { drawFlagged(wa.rows, { withCustody: true }); tCap.remove(); }
        else tCap.textContent = 'Who the evidence names could not be loaded for this window, so the table carries day-grain custody alone — the driver who held the car that day, not a narrowed name.';
      });
    } else tCap.remove();
  }
  if (ak) unauthFleetMarks(root, list.panel, rows, +t.unauthorized || 0);

  health.body.innerHTML = '';
  /* One table per provider, because each provider's "dead" is a different
     test and a single column of states would read them as one. CABMAN DT's
     table is the one this panel always had. */
  health.body.append(el('p', 'cap', 'CABMAN DT — seat pad, dead when it reports at least '
    + `${FIX_FLOOR} fixes and never an occupied seat.`));
  const TONE = { ok: 'ok', suspect: 'warn', 'never triggers': 'bad', 'too few fixes to judge': 'dim' };
  health.body.append(tableFrom(flagged, [
    { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Occupied fixes', key: 'occupied_fixes', num: true },
    { label: 'Total fixes', key: 'total_fixes', num: true },
    { label: 'Occupied %', key: 'ratio', num: true,
      render: (r) => (r.ratio == null
        ? '<span class="ent-off" title="no fix at all from this tracker in this window">—</span>'
        : `${r.ratio}%`) },
    { label: 'Sensor', key: 'verdict',
      render: (r) => `<span class="${ak ? 'pill' : `tag ${TONE[r.verdict]}`}" title="${
        r.verdict === 'too few fixes to judge'
          ? `only ${fmt(r.total_fixes)} fix(es) — under ${FIX_FLOOR} nothing can be concluded`
          : 'over this window'}">${esc(r.verdict)}</span>` },
  ], { sortable: true, sortId: 'sensors', defaultSort: { key: 'total_fixes', dir: 'desc' },
    /* The endpoint returns the hundred furthest from a plausible occupancy
       band. Sorting this table re-orders those hundred and does not reach the
       rest, which is the thing a reader has no way to know from the arrows. */
    capped: sensorTotal > flagged.length
      ? `all ${fmt(sensorTotal)} trackers that reported`
      : null }));
  const unjudged = flagged.filter((r) => r.verdict === 'too few fixes to judge').length;
  health.body.append(el('p', 'cap',
    (sensorTotal > flagged.length
      ? `Showing ${fmt(flagged.length)} of ${fmt(sensorTotal)} CABMAN DT trackers that reported in this window, `
        + 'the furthest from a plausible occupancy band first'
      : `${countOf(flagged.length, 'CABMAN DT tracker')} reported at all in this window`)
    + (unjudged
      ? `, ${fmt(unjudged)} of them with fewer than ${FIX_FLOOR} fixes — those are shown as unjudged `
        + 'rather than as sensors that never fire.'
      : '.')
    + ' A dead pad and a pad on a car that did not move look identical in a ratio; only the fix count '
    + 'separates them.'));

  /* FMS's two seat sources. FMS never reports 0 on a journey, so "never
     occupied" cannot find a dead FMS count; the server's rule is ABSENCE on a
     car that demonstrably carried people (bookings), and each row carries the
     rule's own figures and its reason in plain words. */
  const FMS_TONE = { ok: 'ok', 'never reports a passenger': 'bad', 'no journey seat count': 'bad',
    'no bookings to judge against': 'dim' };
  const fmsTable = (rows, label, cols, rule, capWord) => {
    health.body.append(el('p', 'cap', `${label} — ${rule}.`));
    if (!rows.length) {
      health.body.append(note(`No FMS-tracked car carried a ${capWord} in this window.`));
      return;
    }
    health.body.append(tableFrom(rows, [
      { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      ...cols,
      { label: 'Bookings', key: 'bookings', num: true },
      { label: 'Sensor', key: 'state',
        render: (r) => `<span class="${ak ? 'pill' : `tag ${FMS_TONE[r.state] || 'dim'}`}" title="${esc(r.reason || '')}">${esc(r.state)}</span>` },
    ], { sortable: true, sortId: `sensors-${capWord.replace(/\W+/g, '-')}` }));
  };
  if (sensors.by_source) {
    fmsTable(fmsLiveRows, SEG_SOURCE_LABEL.fms_live, [
      { label: 'Fixes reading 1+', key: 'occupied_fixes', num: true },
      { label: 'Fixes with a count', key: 'counted_fixes', num: true },
    ], sensors.by_source.fms_live?.rule || 'dead when the car carried bookings and the count never reached 1',
    'live seat count');
    fmsTable(fmsTripRows, SEG_SOURCE_LABEL.fms_trip, [
      { label: 'Journeys with a seat count', key: 'journeys', num: true },
      { label: 'Live fixes', key: 'live_fixes', num: true },
    ], sensors.by_source.fms_trip?.rule || 'dead when the car carried bookings and FMS filed no journey seat count',
    'live FMS fix');
  }
  if (ak) unauthFleetAbsence(root, { t, cov: sum.coverage, rows,
    examined: t.segments != null ? +t.segments : (sum.byVerdict || []).reduce((a, r) => a + (+r.n || 0), 0) });
};

/* ── #unauthorized under the page contract ───────────────────────────────── */
function unauthGlanceFleet(AKB, UN_TILES, t, sum, daily) {
  const vf = AKB.vHost.querySelector('.vdct-fig > b')?.textContent.trim() || null;
  const figLabel = (+t.unauthorized || 0) ? 'Unexplained trips' : 'Matched to a booking';
  /* The mean over the last seven days that have seat data, against the seven
     such days before them; fewer unexplained is the better direction. */
  const withData = daily.filter((d) => !d.uncollected);
  const mean = (a) => (a.length ? a.reduce((x, d) => x + (+d.unauthorized || 0), 0) / a.length : null);
  const last7 = withData.slice(-7), prev7 = withData.slice(-14, -7);
  const m = mean(last7), pm = prev7.length === 7 ? mean(prev7) : null;
  const meanTile = m == null ? { label: 'Mean a day', na: 'no day in this window carries seat-occupancy data' }
    : { label: 'Mean a day', value: fmt(m, 1), sub: `unexplained, over the last ${countOf(last7.length, 'day')} with seat data`,
      ...(pm != null ? { delta: { value: m - pm, kind: 'change', invert: true, d: 1, of: 'on the seven days before' } } : {}) };
  const by = Object.fromEntries(UN_TILES.map(([l, v, d]) => [l, { label: l, html: v, value: v, sub: d }]));
  const plain = (l) => { const x = by[l]; return x && !/</.test(x.value) ? { label: x.label, value: x.value, sub: x.sub } : x; };
  const fold = (l) => !(l === figLabel && by[l]?.value === vf);
  const forg = sum.value?.forgone_aed == null
    ? { label: 'Revenue forgone', na: sum.value?.basis || 'no rate to value the unexplained distance at' }
    : { ...plain('Revenue forgone') };
  const km = t.unauth_km == null ? { label: 'Unexplained km', na: 'no distance was measured on these segments' } : plain('Unexplained km');
  const row = [plain('Unexplained trips'), km, forg, meanTile, plain('Inconclusive'),
    plain('Matched to a booking'), plain('Occupied but stationary'), by['Seat-pad faults'], plain('Could not be verified'), plain('Needs a human')]
    .filter((x) => x && (x.na || fold(x.label)));
  glance(AKB.tilesHost, bandTiles(row).tiles);
}
/* Four marks off the flagged rows this page already fetched. */
function unauthFleetMarks(root, after, rows, total) {
  const g1 = el('div', 'grid g2'); const g2 = el('div', 'grid g2');
  after.after(g1); g1.after(g2);
  /* /api/unauthorized/list stops at 300 rows, newest first. When the window
     holds more, the four marks below are of the newest 300 and say so. */
  if (total > rows.length) g1.before(el('p', 'cap', `The four charts below are drawn from the ${fmt(rows.length)} newest of the ${fmt(total)} unexplained journeys — the list this page reads stops at ${fmt(rows.length)}.`));
  const near = panel('The nearest booking, by channel', 'For each unexplained journey, the channel of the closest booking on that plate', 'un-near');
  const hours = panel('When they happen', 'Unexplained journeys by the Dubai hour they started', 'un-hours');
  const where = panel('Where they start', 'The named area each journey started in', 'un-where');
  const size = panel('How long, how far', 'One dot per journey: minutes against kilometres', 'un-size');
  g1.append(near.panel, hours.panel); g2.append(where.panel, size.panel);
  if (!rows.length) { [near, hours, where, size].forEach((p) => p.body.append(note('No unexplained journey in this window.'))); return; }
  const nb = new Map();
  rows.forEach((r) => { const k = r.nearest_platform || ''; nb.set(k, (nb.get(k) || 0) + 1); });
  const none = nb.get('') || 0; nb.delete('');
  const b1 = el('div'); near.body.append(b1);
  if (nb.size) hbars(b1, [...nb.entries()].sort((a, b) => b[1] - a[1]).map(([p, k]) => ({ label: sourceLabel(p), n: k, plat: p })),
    { signed: false, colorFor: (x) => sourceToken(x.plat) || '--mk-fill' });
  const gaps = rows.map((r) => +r.nearest_gap_min).filter(Number.isFinite).sort((a, b) => a - b);
  near.body.append(el('p', 'cap', (none ? `${countOf(none, 'journey')} had no booking at all on that plate to measure against. ` : '')
    + (gaps.length ? `The median gap to the nearest booking was ${fmt(gaps[Math.floor(gaps.length / 2)])} minutes.` : '')));
  const hb = el('div'); hours.body.append(hb);
  const byH = Array.from({ length: 24 }, () => 0);
  rows.forEach((r) => { if (!r.started_at) return; const h = +new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: TZ }).format(new Date(r.started_at)); if (Number.isFinite(h)) byH[h]++; });
  barChart(hb, byH.map((k, h) => ({ h: String(h).padStart(2, '0'), n: k })), { x: 'h', y: 'n', label: 'journeys', color: '--mk-fill' });
  const areas = new Map(); let noArea = 0;
  rows.forEach((r) => { const a = r.start_place?.area; if (a) areas.set(a, (areas.get(a) || 0) + 1); else noArea++; });
  const wb = el('div'); where.body.append(wb);
  if (areas.size) hbars(wb, [...areas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([label, k]) => ({ label, n: k })), { signed: false, color: '--mk-fill' });
  where.body.append(el('p', 'cap', noArea ? `${countOf(noArea, 'journey')} started where no area is named — never drawn as a place.` : 'Every journey started in a named area.'));
  const dots = rows.filter((r) => +r.duration_min > 0 && +r.distance_km > 0).map((r) => ({ ...r, duration_min: +r.duration_min, distance_km: +r.distance_km, lab: `${r.plate} ${timeStr(r.started_at)}` }));
  const sb = el('div'); size.body.append(sb);
  if (dots.length) scatter(sb, dots, { x: 'duration_min', y: 'distance_km', label: 'lab', xLabel: 'minutes', yLabel: 'km',
    xFmt: (v) => fmt(v), yFmt: (v) => fmt(v), onClick: (r) => { location.hash = href('segment', r.plate, r.started_at); } });
  else sb.append(note('No journey carries both a duration and a distance.'));
}
function unauthFleetAbsence(root, { t, cov, rows, examined }) {
  const dark = cov && cov.days_in_window != null && cov.days_with_data != null ? cov.days_in_window - cov.days_with_data : null;
  const noDriver = rows.filter((r) => !r.drivers || (Array.isArray(r.drivers) && !r.drivers.length)).length;
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Days with no seat data', hl: !!dark, fig: dark ? `${fmt(dark)} of ${fmt(cov.days_in_window)}` : null, none: dark === 0 ? 'None' : 'Not stated',
      why: dark ? 'No seat-occupancy provider filed anything on these days, so nothing on them could be judged either way.'
        : dark === 0 ? 'Every day in this window carries seat evidence from at least one provider.' : 'The endpoint did not say which days it covered.' },
    { label: 'Journeys nobody could judge', fig: +t.partial ? fmt(t.partial) : null, none: 'None',
      why: 'A telemetry gap falls inside each of these, so the whole journey was never observed and no booking was compared against it.' },
    { label: 'Journeys with no driver on record', fig: noDriver ? `${fmt(noDriver)} of ${fmt(rows.length)}` : null, none: 'None',
      why: noDriver ? 'No custody record names who held the car that day.' : 'Every unexplained journey has somebody on the custody record that day.' },
    { label: 'Why the car moved', fig: null, none: 'Not recorded', why: 'Nothing this product reads records the purpose of a journey — only that a seat was occupied and no booking covered it.' },
  ]);
  pageFoot({ colophon: [windowLabel(), `${fmt(examined)} journeys examined`] }, root);
}

/* A tracker reporting 0,0 has no satellite lock; it is not in the Gulf of
   Guinea. map.js already excludes those from the framing — the same test
   belongs to anything that COUNTS a fix. */
const hasFix = (r) => r.lat != null && r.lng != null
  && Number.isFinite(+r.lat) && Number.isFinite(+r.lng)
  && !(Math.abs(+r.lat) < 0.5 && Math.abs(+r.lng) < 0.5);

/* One car's area, or the reason there is none — used wherever a row carries
   the gazetteer's `place` beside its coordinates. A role without locations
   has lat/lng withheld with it, so it reads as no position, not as a name. */
function areaCell(r) {
  if (!hasFix(r)) return '<span class="ent-off" title="no usable position on this fix">—</span>';
  const a = r.place?.area;
  return a ? esc(a)
    : '<span class="ent-off" title="no trip in the fleet\u2019s history has named this half-kilometre cell">not named</span>';
}

/* /api/live flags a fix stale at FIX_FRESH — thirty minutes. Kept here so the
   tiles that count that flag can name the rule that produced it. */
const FIX_FRESH_MIN = 30;

/* THE PLATES THE TRACKER HAS STOPPED LISTING, said where they stopped
   counting (FIXLIST C18, wired 2026-11-12).
   /api/live leaves out the CABMAN fixes of every plate the collector's roster
   has set aside — 132 of 177 CABMAN plates on production that morning, frozen
   at a last fix days old, 29 of them counted as Moving. The route is a bare
   array (the access manifest shapes it by path), so the sentence comes from
   GET /api/fleet/roster beside it, in the server's own words. Nothing is
   printed when the roster was read and set nothing aside; the server's
   sentence when it set plates aside or cannot yet say; and the failure,
   named, when it could not be asked — never silence that reads as "none". */
function rosterSentence(r) {
  if (!r) return null;
  if (r.failed) return `Whether any tracker plate was set aside could not be read: ${r.failed}`;
  if (r.known && !r.n) return null;
  return r.reason || null;
}
const rosterRead = () => api('/api/fleet/roster').catch((e) => ({ failed: String(e?.message || e) }));

V.live = async (root) => {
  /* Under the page contract (plan §4 #live): the verdict as the 00 statement
     — its figure, the cars not reporting, is not repeated as a tile (ruling
     7) — with Fresh, Silent over a day, Moving and Engaged beside it and the
     count tracked in the band's note; the Live vehicles table directly under
     the band, every column, sort, fold and row click kept, its status, seat
     and poll chips outline chips and the fix age ink; then, below it so the
     table does not move, the feeds by freshness, what a live row carries, and
     what the cars say they are doing, one channel per plot; a † band. */
  const ak = contract();
  const AKB = ak ? glanceBand(root, null) : null;
  const vHost = ak ? AKB.vHost : el('div');
  if (!ak) root.append(vHost);
  const kh = el('div', 'kpis'); (ak ? AKB.tilesHost : root).append(kh);
  /* Three feeds, not one. 80 of these rows are FMS, 48 are CABMAN and 2 are
     Uber — and only CABMAN polls every five minutes. The caption named the
     cadence of a minority as the cadence of the page. */
  const p = panel('Live vehicles',
    'Positions from every feed that reports one. Click a row for that vehicle’s movement page.');
  root.append(p.panel);
  [kh, p.body].forEach(loading);
  const gen = currentGen();
  let rows;
  const rosterP = rosterRead();
  try { rows = await api('/api/live'); } catch (e) {
    if (!alive(gen)) return;
    kh.innerHTML = ''; p.body.innerHTML = '';
    p.body.append(note(`The live feed could not be read: ${e.message}`, 'err'));
    answer(root, 'live', { err: e });
    return;
  }
  const aside = rosterSentence(await rosterP);
  if (!alive(gen)) return;
  const fresh = rows.filter((r) => !r.stale).length;
  const moving = rows.filter((r) => +r.speed > 3).length;
  /* The threshold behind `stale`, written once so the label cannot drift from
     the number again. /api/live sets the flag at FIX_FRESH — thirty minutes —
     while this tile was headed "Fresh (<11 min)" and the map's read "no fix in
     11 min", both counting the same flag. Eleven is the rule the vehicle and
     economics endpoints use for their own telemetry columns, and it had been
     copied onto a figure it does not describe: 82 of 130 fresh at thirty
     minutes is 65 at eleven. Verified against production — `stale` and
     `fix_age_min >= 30` agreed on all 130 rows, none excepted. */
  /* Denominators, and the right population.
     "Engaged 4 · passenger on board" mixed a CABMAN status STRING with a seat
     SENSOR reading and printed the result against nothing — then, 82 of these
     vehicles carried no seat reading at all, so 4 was out of 48 and not out of
     130. Since 2026-09-23 FMS's live seat count is a seat reading too (the API
     sends it as seat_occupied, read as occupied at 1 or more, with
     seat_source naming whose it is), so `sensed` is every row carrying either
     provider's reading.
     "Vehicles tracked 130 · with a GPS fix" counted two rows with no
     coordinates and three parked on the null island. */
  const sensed = rows.filter((r) => r.seat_occupied != null);
  const engaged = rows.filter((r) => r.seat_occupied === true || /engag/i.test(r.status || '')).length;
  const located = rows.filter(hasFix);
  const noLock = rows.length - located.length;
  answer(root, 'live', { rows, fixed: located.length });
  const feeds = [...new Set(rows.map((r) => r.source).filter(Boolean))];
  /* "Fresh 80 of 130" invites the reading that the other fifty are a few
     minutes behind. Measured live, 23 of them last reported more than a DAY
     ago and the worst has been dark for weeks — which is a different problem
     with a different owner. The API has returned a silent count since the
     freshness query was written ("so a page can say which vehicles have gone
     quiet instead of quietly dropping them") and no page ever used it; this is
     the same measurement taken from the rows on screen, so the tile and the
     table cannot disagree. */
  const DAY_MIN = 1440;
  const silent = rows.filter((r) => r.fix_age_min != null && r.fix_age_min >= DAY_MIN);
  const worstDays = silent.length
    ? Math.floor(Math.max(...silent.map((r) => r.fix_age_min)) / DAY_MIN) : 0;
  const LIVE_TILES = [
    ['Vehicles tracked', fmt(located.length),
      `with a usable fix${noLock ? ` · ${fmt(noLock)} reporting no satellite lock` : ''}`],
    [`Fresh (<${FIX_FRESH_MIN} min)`, fmt(fresh), `of ${fmt(rows.length)} reporting at all`],
    /* Not the same fact as "not fresh". A car in a basement is minutes behind;
       these have stopped reporting altogether. */
    ['Silent over a day', fmt(silent.length),
      silent.length
        ? `last fix more than 24h ago · the quietest ${worstDays >= 1 ? `${fmt(worstDays)} day${worstDays === 1 ? '' : 's'} ago` : 'today'}`
        : 'every tracker has reported in the last 24 hours'],
    ['Moving', fmt(moving), 'speed > 3 km/h'],
    ['Engaged', sensed.length ? `${fmt(engaged)} of ${fmt(sensed.length)}` : fmt(engaged),
      sensed.length
        ? `of the ${fmt(sensed.length)} vehicles carrying a seat reading — CABMAN DT or FMS`
        : 'no vehicle here carries a seat reading from CABMAN DT or FMS'],
  ];
  if (!ak) kh.innerHTML = LIVE_TILES.map(([l, n, d]) => kpiTile({ label: l, html: n, sub: d })).join('');
  p.body.innerHTML = '';
  /* Above the table and before the empty state: every tile above counts the
     rows the roster left, so the sentence is about all of them. */
  if (aside) p.body.append(note(aside, 'warn'));
  if (!rows.length) { empty(p.body, 'Positions appear once a tracker feed — CABMAN or FMS — has credentials saved in Settings'); return; }
  if (feeds.length) {
    /* Two seat readings now, from two providers: CABMAN DT's pad (every five
       minutes) and FMS's live seat count (asked every two minutes). Uber's
       rows report position only. */
    p.body.append(el('p', 'cap',
      `${feeds.map((f) => `${sourceLabel(f)} ${fmt(rows.filter((r) => r.source === f).length)}`).join(' · ')}. `
      + 'CABMAN DT reports its seat pad every five minutes and FMS its live seat count every two; '
      + `${fmt(sensed.length)} of these rows carry a seat reading. Uber reports position and speed only.`));
  }
  const t = tableFrom(rows, [
    // A plate that is only text is a dead end on the one page an operator has
    // open all day. Every vehicle here has a page.
    { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    /* Who is in it. The endpoint returns this and only the MAP tooltip used it
       — on the page an operator has open all day to decide who to ring. */
    { label: 'Driver', key: 'current_driver',
      render: (r) => (r.current_driver
        ? custodyAsOf({ name: r.current_driver, id: r.current_driver_id, day: r.driver_as_of })
        : '<span class="ent-off" title="no custody record for this plate">nobody on record</span>') },
    { label: 'Fleet', key: 'fleet_id', render: (r) => esc(sourceLabel(r.fleet_id)) },
    { label: 'Feed', key: 'source', render: (r) => esc(sourceLabel(r.source)) },
    { label: 'Status', key: 'status', render: (r) => (ak ? `<span class="pill">${esc(r.status || '—')}</span>`
      : `<span class="tag ${/engag/i.test(r.status || '') ? 'ok' : 'dim'}">${esc(r.status || '—')}</span>`) },
    { label: 'Speed', key: 'speed', num: true, render: (r) => r.speed != null ? fmt(r.speed) + ' km/h' : '—' },
    /* The area the car is in, named by the fleet's own trip history
       (api/place_sql.js). The server has sent it on every row since
       2026-10-13 and no page printed it (FIXLIST V10). A cell no trip has ever
       named stays unnamed, with the reason, rather than borrowing a neighbour. */
    { label: 'Area', key: '_area', render: (r) => areaCell(r), sortValue: (r) => r.place?.area || '' },
    /* The only place in the product an odometer appears at all. */
    { label: 'Odometer', key: 'odometer', num: true,
      render: (r) => (r.odometer ? `${fmt(r.odometer)} km`
        : '<span class="ent-off" title="this feed does not report an odometer">—</span>') },
    /* 0 is what the FMS feed sends when it has nothing to say, and it was
       rendered as a flat battery on cars doing 68 km/h. */
    /* The API nulls an FMS zero now — it is an absent reading, not an empty
       tank — so a column that is empty for every vehicle drops out with one
       sentence instead of showing 130 explained dashes. */
    { label: 'Charge', key: 'fuel_level', num: true,
      absent: 'no tracker on this fleet reports a fuel or charge level: the FMS feed sends a '
        + 'zero for every vehicle, which is an absent reading rather than an empty tank, and '
        + 'CABMAN and Uber send no level at all',
      render: (r) => (r.fuel_level == null
        ? '<span class="ent-off" title="this feed reports no fuel or charge level">—</span>'
        : `${fmt(r.fuel_level)}%`) },
    { label: 'A/C', key: 'ac_on',
      render: (r) => (r.ac_on == null
        ? '<span class="ent-off" title="not reported by this feed">—</span>'
        : r.ac_on ? '<span class="tag">on</span>' : '<span class="tag dim">off</span>') },
    { label: 'Seat', key: 'seat_occupied', /* Three states, not two. A row carries CABMAN DT's pad reading
   or FMS's live seat count (seat_source says which), or neither — Uber sends
   none, and an FMS fix may arrive without a count — so collapsing NULL into
   "empty" would assert a measurement that does not exist. The title names the
   provider and, for FMS, the count it read. */
      render: (r) => {
        if (r.seat_occupied === null || r.seat_occupied === undefined) {
          return '<span class="tag dim" title="this fix carries no seat reading from CABMAN DT or FMS">not reported</span>';
        }
        const who = esc(`${r.seat_source || 'seat reading'}${r.seat_count != null ? `: ${r.seat_count}` : ''}`);
        return r.seat_occupied ? `<span class="${ak ? 'pill' : 'tag ok'}" title="${who}">occupied</span>`
          : `<span class="tag" title="${who}">empty</span>`;
      } },
    { label: 'Fix age', key: 'fix_age_min', num: true,
      render: (r) => (ak ? `<span${r.stale ? '' : ' class="dim"'}>${r.fix_age_min != null ? `${fmt(r.fix_age_min)} min` : (r.stale ? 'stale' : 'live')}</span>`
        : `<span class="tag ${r.stale ? 'warn' : 'ok'}">${
        r.fix_age_min != null ? `${fmt(r.fix_age_min)} min` : (r.stale ? 'stale' : 'live')}</span>`) },
    { label: 'Last fix', key: 'captured_at', render: (r) => timeStr(r.captured_at) },
    /* When WE last asked, beside when the tracker last SAW it.
       ─────────────────────────────────────────────────────────────────────
       These two answer different questions and only one of them was on screen.
       A fix two weeks old with a poll one minute old means the provider is
       still listing the vehicle and still handing back the same ancient
       reading — the failure the freshness query in api/server.js was rewritten
       to expose, because polled_at satisfies a dormant vehicle forever. A fix
       and a poll that are BOTH old means our collector stopped asking. One is
       the fleet's problem and one is ours, and the page could not tell them
       apart. */
    { label: 'Last polled', key: 'poll_age_min', num: true,
      absent: 'no feed here records when it was last polled',
      render: (r) => {
        if (r.poll_age_min == null) return '<span class="ent-off">—</span>';
        const stalePoll = r.poll_age_min >= 60;
        const gap = r.fix_age_min != null && r.fix_age_min - r.poll_age_min >= 1440;
        return `<span class="${ak ? (stalePoll ? '' : 'dim') : `tag ${stalePoll ? 'warn' : 'dim'}`}" title="${stalePoll
          ? 'nothing has asked this feed for over an hour — that is our collector, not the vehicle'
          : gap ? 'we asked a moment ago and got back a fix that is over a day old — the provider is still listing this vehicle and reporting nothing new about it'
            : 'when this feed was last polled'}">${fmt(r.poll_age_min)} min</span>`;
      } },
    /* 129 markers with no clustering means the ones underneath cannot be
       clicked at all — a click on the fourth marker timed out because a
       different vehicle's path was on top of it. A row here is the reliable
       way in, so it carries the address the map cannot offer. */
    { label: 'On the map', key: '_m', render: (r) => (hasFix(r)
      ? `<a class="lnk" href="${href('vehicle', r.plate, 'movement')}" title="Where this vehicle went">route ↗</a>`
      : '<span class="ent-off" title="no usable fix, so nothing to show on a map">—</span>') },
  ], { sortable: true, sortId: 'live', defaultSort: { key: 'fix_age_min', dir: 'asc' },
    /* The breadcrumb used to be a modal titled after the plate. It is now the
       vehicle's own Movement tab, which has the map, the parked clusters and
       the replayable days the modal never had — and an address you can send.
       Bound through onRow so re-sorting cannot open the wrong vehicle. */
    onRow: (r) => { location.hash = href('vehicle', r.plate, 'movement'); } });
  /* The page an operator has open all day, and it opened on 130 rows. The
     question it is open FOR is which vehicles have stopped reporting. */
  {
    const stale = rows.filter((r) => r.stale).length;
    const noFix = rows.filter((r) => !hasFix(r)).length;
    const moving = rows.filter((r) => (+r.speed || 0) > 5).length;
    let claim, figure, unit, tone = null, recommend = null;
    if (stale) {
      tone = stale > rows.length / 4 ? 'bad' : 'warn';
      claim = `${countOf(stale, 'vehicle')} ${stale === 1 ? 'has' : 'have'} a stale fix`;
      figure = fmt(stale); unit = 'not reporting';
      recommend = 'Sort by Fix age to bring them together. A fix that is old while the poll is '
        + 'recent means the provider is still listing the vehicle and telling us nothing new '
        + 'about it — a different fault from our collector having stopped asking.';
    } else {
      claim = `${fmt(moving)} of ${fmt(rows.length)} vehicles are moving right now`;
      figure = fmt(moving); unit = 'moving';
    }
    verdict(vHost, {
      claim, figure, unit, tone, recommend,
      meta: `${fmt(rows.length)} reporting`,
      sub: `${feeds.map((f) => `${sourceLabel(f)} ${fmt(rows.filter((r) => r.source === f).length)}`).join(' · ')}`
        + `${noFix ? ` · ${fmt(noFix)} with no usable fix at all` : ''}. `
        + 'CABMAN DT reports its seat pad every five minutes and FMS its live seat count every two; '
        + 'Uber reports position only.',
    });
  }
  foldRows(p.body, t, { shown: 12, total: rows.length, noun: 'vehicle', key: 'live' });
  p.body.append(el('p', 'cap',
    'Click a row for that vehicle’s movement page — the map, the replayable days and every stationary cluster.'));
  if (ak) {
    /* The tile the verdict IS folds into it, by name. */
    const figLabel = rows.some((r) => r.stale) ? null : 'Moving';
    glance(AKB.tilesHost, bandTiles(LIVE_TILES.filter(([l]) => l !== 'Vehicles tracked' && l !== figLabel)
      .map(([l, n, d]) => ({ label: l, html: n, value: n, sub: d }))).tiles);
    AKB.band.querySelector('.sechd').append(el('div', 'sechd-note', `${fmt(located.length)} tracked with a usable fix${noLock ? ` · ${fmt(noLock)} reporting no satellite lock` : ''}`));
    liveMarks(root, rows);
  }
};

/* ── #live under the page contract ───────────────────────────────────────── */
function liveMarks(root, rows) {
  const feeds = CHANNEL_ORDER.filter((f) => rows.some((r) => r.source === f))
    .concat([...new Set(rows.map((r) => r.source).filter((f) => f && !CHANNEL_ORDER.includes(f)))]);
  const of = (f) => rows.filter((r) => r.source === f);
  /* Every tracked car by feed and freshness, one channel per plot. */
  const p1 = panel('Every tracked car, by feed and freshness', 'Reporting now (under 30 min), late today, and silent over a day — one plot per feed', 'live-fresh');
  root.append(p1.panel);
  const g1 = el('div', 'grid g3'); p1.body.append(g1);
  feeds.forEach((f) => {
    const rs = of(f); const box = el('div'); box.append(el('p', 'cap', `<b>${esc(sourceLabel(f))}</b> · ${fmt(rs.length)}`)); g1.append(box);
    const b = el('div'); box.append(b);
    hbars(b, [
      { label: 'reporting now', n: rs.filter((r) => !r.stale).length },
      { label: 'late today', n: rs.filter((r) => r.stale && (r.fix_age_min == null || r.fix_age_min < 1440)).length },
      { label: 'silent over a day', n: rs.filter((r) => r.fix_age_min != null && r.fix_age_min >= 1440).length },
    ], { signed: false, color: sourceToken(f) || '--mk-fill' });
  });
  /* What a live row carries, per feed — measured on the rows, never assumed. */
  const p2 = panel('What a live row carries', 'The share of each feed\u2019s rows that carry each field', 'live-fields');
  root.append(p2.panel);
  const share = (rs, f) => (rs.length ? `${Math.round((rs.filter(f).length / rs.length) * 100)}%` : '—');
  p2.body.append(tableFrom(feeds.map((f) => ({ feed: f, rs: of(f) })), [
    { label: 'Feed', key: 'feed', render: (r) => `<span class="pchip">${swatch(r.feed)}${esc(sourceLabel(r.feed))}</span>` },
    { label: 'Rows', key: '_n', num: true, render: (r) => fmt(r.rs.length) },
    { label: 'Position', key: '_p', num: true, render: (r) => share(r.rs, hasFix) },
    { label: 'Speed', key: '_s', num: true, render: (r) => share(r.rs, (x) => x.speed != null) },
    { label: 'Odometer', key: '_o', num: true, render: (r) => share(r.rs, (x) => !!x.odometer) },
    { label: 'Seat', key: '_st', num: true, render: (r) => share(r.rs, (x) => x.seat_occupied != null) },
    { label: 'Named driver', key: '_d', num: true, render: (r) => share(r.rs, (x) => !!x.current_driver) },
    { label: 'A/C', key: '_a', num: true, render: (r) => share(r.rs, (x) => x.ac_on != null) },
    { label: 'Fuel', key: '_f', num: true, render: (r) => share(r.rs, (x) => x.fuel_level != null) },
  ], { compact: true }));
  /* What the cars say they are doing, one small panel per feed. */
  const p3 = panel('What the live cars say they are doing', 'Each feed\u2019s own status words, counted', 'live-status');
  root.append(p3.panel);
  const g3 = el('div', 'grid g3'); p3.body.append(g3);
  feeds.forEach((f) => {
    const by = new Map(); of(f).forEach((r) => { const k = r.status || 'no status'; by.set(k, (by.get(k) || 0) + 1); });
    const box = el('div'); box.append(el('p', 'cap', `<b>${esc(sourceLabel(f))}</b>`)); g3.append(box);
    const b = el('div'); box.append(b);
    hbars(b, [...by.entries()].sort((a, c) => c[1] - a[1]).slice(0, 8).map(([label, n]) => ({ label, n })), { signed: false, color: sourceToken(f) || '--mk-fill' });
  });
  const silent = rows.filter((r) => r.fix_age_min != null && r.fix_age_min >= 1440).length;
  const noPos = rows.filter((r) => !hasFix(r)).length;
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Where a silent car is', hl: silent > 0, fig: silent ? fmt(silent) : null, none: 'None silent',
      why: 'A car silent for over a day is still drawn where it last reported; nothing says where it is now.' },
    { label: 'Fuel in the tank', fig: null, none: 'Not reported', why: 'No feed fills it: FMS sends a zero for every car (an absent reading), CABMAN and Uber send none.' },
    { label: 'Cars with no position', fig: noPos ? fmt(noPos) : null, none: 'None',
      why: 'No satellite lock, or a feed row with no coordinate — counted, never placed on a map.' },
    { label: 'A passenger on board', fig: null, none: 'Two feeds only', why: 'Only CABMAN DT\u2019s seat pad and FMS\u2019s live seat count can say so; Uber\u2019s rows carry position and speed only.' },
  ]);
  pageFoot({ colophon: ['live positions', `${fmt(rows.length)} reporting`] }, root);
}


V.map = async (root) => {
  /* Under the page contract (plan §4 #map, #map/replay): restyle only for the
     live map — toggle, map, markers, marker-click replay, the four tiles, the
     legend, the no-lock note and the permalink kept; the marks take their
     feed's colour with the occupancy state as that feed's ramp, stale an
     outline (map.js), and the legend says so per feed. In replay mode the
     tiles are untoned and an unmeasured one is ABSENT WITH ITS REASON; the
     Distance tile says when the day's fixes came from more than one feed,
     because the straight-line sum then crosses between interleaved devices
     (the plan's owner-ruling defect — flagged, not ruled); and, only in
     replay and only BELOW the map so nothing above it moves, what the fixes
     say: the gaps between them, their status words, the speeds, and this
     car's days. */
  const ak = contract();
  const { makeMap, renderLive, renderJourney } = await import('/map.js');

  // ── controls ──
  const ctl = el('div', 'panel');
  ctl.innerHTML = `
    <div class="btnrow" style="justify-content:space-between">
      <div class="btnrow">
        <button class="btn primary" id="mLive">Live fleet</button>
        <button class="btn" id="mReplay">Day replay</button>
      </div>
      <div class="btnrow" id="mReplayCtl" style="display:none">
        <select id="mPlate" class="btn"></select>
        <input id="mDay" type="date" class="btn" />
        <button class="btn" id="mGo">Show route</button>
      </div>
    </div>`;
  root.append(ctl);

  const stat = el('div', 'kpis'); root.append(stat);
  const wrap = el('div', 'panel mapwrap');   // mapwrap opts out of the chart svg rule
  wrap.style.padding = '0'; wrap.style.overflow = 'hidden';
  const node = el('div'); node.style.height = '560px'; node.style.width = '100%';
  wrap.append(node); root.append(wrap);
  const legend = el('div', 'legend'); root.append(legend);

  const map = await makeMap(node);
  let layer = null;
  // Assigned once the day list exists, below; the live-map click handler is
  // defined before that and calls it through this binding.
  let refillDays = null;
  const clear = () => { if (layer) { map.removeLayer(layer); layer = null; } };

  /* The mode toggle is state, and it has to move with the map.
     Clicking a live marker drew one vehicle's replay while the toggle still
     read "Live fleet", #mReplayCtl stayed hidden and nothing on screen named
     the car or the day — the reader saw one route on a page claiming to show
     the fleet. Extracted so the marker callback and the button set the same
     thing. */
  const setMode = (mode) => {
    $('#mLive').classList.toggle('primary', mode === 'live');
    $('#mReplay').classList.toggle('primary', mode === 'replay');
    $('#mReplayCtl').style.display = mode === 'replay' ? 'flex' : 'none';
  };

  /* The address follows the map. Written with replaceState, so restoring the
     state does not re-render the view that just produced it. */
  const perma = el('p', 'cap'); root.append(perma);
  /* The replay marks' host is on the page under the contract only: the old
     skin's DOM is held byte for byte by the golden. */
  /* A stack, so its panels are spaced from each other: as a plain div the
     day list sat flush under the three-panel grid (spacing.test, 0px, once
     Arkiv became the default look and this host was drawn by default). */
  const marks = el('div', 'stack'); if (ak) root.append(marks);
  const showPerma = (mode, plate, day) => {
    const addr = mode === 'replay' && plate
      ? `#map/replay/${encodeURIComponent(plate)}${day ? `?day=${encodeURIComponent(day)}` : ''}`
      : '#map';
    const deeper = plate ? `<a class="lnk" href="${href('vehicle', plate, 'movement', day ? { day } : null)}">`
      + 'the same day with its parked clusters and segment table</a>' : '';
    perma.innerHTML = mode === 'replay' && plate
      ? `Showing <b>${esc(plate)}</b>${day ? ` on ${esc(dayStr(`${day}T12:00:00`))}` : ''}. `
        + `<a class="lnk" href="${esc(addr)}">A link to this replay</a> · ${deeper}.`
      : 'Showing every vehicle reporting a position now. Click a marker to replay that car’s day — '
        + 'the address follows, so the replay can be sent to somebody.';
    try { history.replaceState(null, '', addr); } catch { /* sandboxed frame */ }
  };

  const showLive = async () => {
    clear();
    marks.innerHTML = '';
    let rows;
    /* The plates the tracker has stopped listing are not drawn — /api/live
       leaves them out (FIXLIST C18) — and the legend says so below. */
    const rosterP = rosterRead();
    /* One slow endpoint must not take the page. A 504 here replaced the whole
       of #map — map, controls, legend — with an error box, because this fetch
       had no catch and the throw reached render(). */
    try { rows = await api('/api/live'); } catch (e) {
      stat.innerHTML = '';
      stat.append(note(`The live feed could not be read: ${e.message}`, 'err'));
      const b = el('button', 'btn sec', 'Try again');
      b.onclick = () => showLive(); stat.append(b);
      return;
    }
    const aside = rosterSentence(await rosterP);
    const withGps = rows.filter(hasFix);
    const noLock = rows.length - withGps.length;
    const sensed = withGps.filter((r) => r.seat_occupied != null);
    stat.innerHTML = [
      // Same test as #live, so the two pages stop disagreeing by three markers.
      ['On the map', fmt(withGps.length),
        `of ${fmt(rows.length)} reporting${noLock ? ` · ${fmt(noLock)} with no satellite lock` : ''}`],
      ['Engaged', sensed.length
        ? `${fmt(withGps.filter((r) => r.seat_occupied === true || /engag/i.test(r.status || '')).length)} of ${fmt(sensed.length)}`
        : fmt(withGps.filter((r) => /engag/i.test(r.status || '')).length),
        sensed.length ? 'of those carrying a seat reading — CABMAN DT or FMS'
          : 'no vehicle here carries a seat reading from CABMAN DT or FMS'],
      ['Moving', fmt(withGps.filter((r) => +r.speed > 3).length), 'above 3 km/h'],
      ['Stale', fmt(withGps.filter((r) => r.stale).length), `no fix in ${FIX_FRESH_MIN} min`],
    ].map(([l, n, d]) => kpiTile({ label: l, html: n, sub: d })).join('');
    /* A fourth colour, because "Moving, empty" was asserted for the 82
       vehicles whose feed carried no seat reading at all. renderJourney has
       been tri-state for a while; renderLive and this legend had not caught
       up. A seat reading is CABMAN DT's pad or FMS's live seat count. */
    /* The stale swatch is drawn as the map draws the pin: a hollow ring
       under --mk-stale: hollow (the Arkiv skin), where the stale grey and
       --b300 are the same lightness (map.js renderLive, reskin review
       finding 2); a fill everywhere else. */
    const hollowStale = markForm().stale === 'hollow';
    if (ak) {
      /* One row per feed on the map: its three ramp steps, named. */
      const feeds = CHANNEL_ORDER.filter((f) => withGps.some((r) => channelKey(String(r.source || '')) === f));
      const unnamed = withGps.some((r) => !channelKey(String(r.source || '')));
      legend.innerHTML = feeds.map((f) => `<span>${['engaged', 'available', 'idle'].map((st) => `<i class="sw" style="background:var(--c-${f}-${st})"></i>`).join('')}`
        + `<b>${esc(sourceLabel(f))}</b>: passenger aboard · moving · stopped</span>`).join('')
        + '<span><i class="sw" style="background:transparent;box-shadow:inset 0 0 0 1.5px var(--ink);outline:1px dashed var(--ink);outline-offset:-1px"></i>Moving — no seat reading on this fix</span>'
        + '<span><i class="sw" style="background:transparent;box-shadow:inset 0 0 0 2px var(--abs-outline)"></i>Stale fix</span>'
        + (unnamed ? '<span><i class="sw" style="background:var(--grey)"></i>A feed this product cannot name</span>' : '');
    } else legend.innerHTML = [['--s3', 'Passenger aboard'], ['--s1', 'Moving — seat reading says empty'],
      ['--s5', 'Stopped'], ['--b300', 'Moving — no seat reading on this fix'], ['--grey', 'Stale fix', hollowStale]]
      .map(([c, t, ring]) => `<span><i class="sw" style="${ring
        ? `background:transparent;box-shadow:inset 0 0 0 2px var(${c})` : `background:var(${c})`}"></i>${t}</span>`).join('');
    if (noLock) {
      legend.innerHTML += `<span class="dim">${countOf(noLock, 'tracker')} `
        + `${plural(noLock, 'is', 'are')} reporting 0,0 — no satellite lock — and ${
          plural(noLock, 'is', 'are')} not drawn.</span>`;
    }
    if (aside) legend.innerHTML += `<span class="dim">${esc(aside)}</span>`;
    /* Set the plate BEFORE asking for the replay. `.click()` synchronously ran
       the replay handler, whose first statement reads the select — so it
       fetched whichever vehicle was previously chosen and drew that one's day
       under the plate you clicked. */
    layer = renderLive(map, withGps, (r) => {
      const sel = $('#mPlate');
      if (sel) {
        if (![...sel.options].some((o) => o.value === r.plate)) sel.append(new Option(r.plate, r.plate));
        sel.value = r.plate;
      }
      /* Refill the day list for the newly-chosen plate BEFORE replaying, or the
         replay reads a date that belongs to the previous vehicle — the same
         race the comment above already describes for the plate itself. */
      refillDays?.();
      // The page is now showing one vehicle's day. Say so.
      setMode('replay');
      showReplay(r.plate);
    });
    if (!withGps.length) {
      empty(stat, rows.length
        ? `${countOf(rows.length, 'vehicle')} reported in, and none of them with a usable position — `
          + 'every fix is missing coordinates or reporting 0,0.'
        : 'No GPS fixes stored yet — CABMAN populates this every 5 minutes');
    }
  };

  /* `plate` is passed explicitly rather than re-read from the DOM, so a caller
     that has just set it cannot race the read. */
  const showReplay = async (plateArg) => {
    const plate = plateArg || $('#mPlate').value, day = $('#mDayList')?.value;
    showPerma('replay', plate, day);
    if (!day) { clear(); return empty(stat, `No stored trail for ${plate || 'this vehicle'} — the replay list is built from days that have fixes.`); }
    if (!plate || !day) return;
    clear();
    let j;
    try { j = await api(`/api/map/journey?plate=${encodeURIComponent(plate)}&day=${day}`); }
    catch (e) {
      stat.innerHTML = '';
      stat.append(note(`That day's trail could not be read: ${e.message}`, 'err'));
      const b = el('button', 'btn sec', 'Try again');
      b.onclick = () => showReplay(plate); stat.append(b);
      return;
    }
    const REPLAY_TILES = [
      ['Fixes', fmt(j.fixes), `on ${day}`],
      ['Distance', fmt(j.distance_km) + ' km', 'between fixes'],
      /* Null, not zero, when no fix this day carried a seat reading. When FMS
         had no seat reading, every FMS-tracked plate showed a hard "0 km · 0%
         of distance" — a positive claim that it drove empty all day, on days
         it ran fifteen bookings. The figure now names the provider that
         measured it, and when two did (the two cars with both trackers) each
         is shown under its own name rather than added. */
      j.occupancy_reported && j.occupied_km != null
        ? ['With passenger', fmt(j.occupied_km) + ' km',
          (j.occupancy_measured_km ? Math.round(j.occupied_km / j.occupancy_measured_km * 100) + '% of measured distance' : '—')
            + (j.occupancy_source ? ` · ${j.occupancy_source}` : '')]
        : j.occupancy_reported
          ? ['With passenger', 'per provider',
            (j.occupancy_by_source || []).map((o) => `${o.label} ${fmt(o.occupied_km)} km`).join(' · ')]
          : ['With passenger', 'not measured', 'no fix this day carried a seat reading from CABMAN DT or FMS'],
      /* The name is a link. This tile named the person who drove the route on
         screen and led nowhere, on the page most likely to raise a question
         about them. */
      ['Driver', j.driver ? entity('driver', j.driver_id, j.driver) : '—',
        j.driver_trips != null ? j.driver_trips + ' trips that day' : 'from the trip record'],
    ];
    const jFeeds = [...new Set((j.segments || []).flatMap((sg) => sg.points).map((pt) => pt.source).filter(Boolean))];
    if (ak) {
      /* Untoned, and an unmeasured tile ABSENT WITH ITS REASON — a glance row
         with no hero (kpiTile prints a reason only on a glance tile). */
      stat.classList.add('glance');
      stat.innerHTML = kpiTiles(REPLAY_TILES.map(([l, n, d]) => {
        if (l === 'With passenger' && n === 'not measured') return { label: l, na: d, glance: true };
        if (l === 'Driver' && !j.driver) return { label: l, na: 'no custody record names who held the car that day', glance: true };
        if (l === 'Distance' && jFeeds.length > 1) {
          return { label: l, html: n, glance: true, sub: `between fixes from ${countOf(jFeeds.length, 'feed')} (${andList(jFeeds.map(sourceLabel))}), interleaved — `
            + 'a straight line drawn from one device\u2019s fix to the other\u2019s can overstate it; which figure is right awaits an owner\u2019s ruling' };
        }
        return { label: l, html: n, sub: d, glance: true };
      }));
    } else stat.innerHTML = REPLAY_TILES.map(([l, n, d]) => kpiTile({ label: l, html: n, sub: d })).join('');
    legend.innerHTML = ak && j.occupancy_reported
      ? jFeeds.map((f) => `<span><i class="sw" style="background:var(--c-${channelKey(f) || 'x'}-engaged, var(--grey))"></i>${esc(sourceLabel(f))}: passenger aboard</span>`
        + `<span><i class="sw" style="background:var(--c-${channelKey(f) || 'x'}-available, var(--grey))"></i>${esc(sourceLabel(f))}: running empty (dashed)</span>`).join('')
        + '<span><i class="sw" style="background:var(--grey)"></i>No seat reading on the fix (dotted)</span>'
        + '<span class="dim">Lines join consecutive 5-minute fixes; a gap over 20 minutes breaks the line '
        + 'rather than guessing the route.</span>'
      : (j.occupancy_reported
      ? [['--s3', 'Passenger aboard'], ['--s1', 'Running empty (dashed)']]
      : [['--grey', 'No seat reading from CABMAN DT or FMS']])
      .map(([c, t]) => `<span><i class="sw" style="background:var(${c})"></i>${t}</span>`).join('')
      + '<span class="dim">Lines join consecutive 5-minute fixes; a gap over 20 minutes breaks the line '
      + 'rather than guessing the route.</span>';
    if (!j.fixes) { empty(stat, `No GPS fixes stored for ${plate} on ${day}`); marks.innerHTML = ''; return; }
    layer = renderJourney(map, j);
    if (ak) mapReplayMarks(marks, j, plate, day, jFeeds, (d2) => { dayList.value = d2; showReplay(plate); });
  };

  /* Populate the replay pickers from days that actually have a trail.
     A free date input let you pick any day at all, most of which have no fixes,
     so the commonest outcome of using this control was an empty map and no
     explanation. The day list is now per-plate and names who held the car that
     day — which is only correct because /api/map/days stopped joining
     vehicle_current_driver, a view whose whole definition is "whoever has it
     NOW", and started joining custody on the day itself. */
  const days = await api('/api/map/days').catch(() => []);
  const byPlate = new Map();
  days.forEach((d) => {
    const k = d.plate; if (!byPlate.has(k)) byPlate.set(k, []);
    byPlate.get(k).push({ ...d, day: String(d.day).slice(0, 10) });
  });
  const plates = [...byPlate.keys()].sort();
  $('#mPlate').innerHTML = plates.map((p) => `<option>${esc(p)}</option>`).join('')
    || '<option value="">no trails yet</option>';

  const dayList = el('select', 'btn'); dayList.id = 'mDayList';
  const dayNote = el('span', 'cap'); dayNote.id = 'mDayNote';
  $('#mDay').replaceWith(dayList);
  dayList.after(dayNote);
  const fillDays = () => {
    const rows = byPlate.get($('#mPlate').value) || [];
    dayList.innerHTML = rows.map((r) => {
      const who = r.driver_name ? ` · ${r.driver_name}` : '';
      return `<option value="${esc(r.day)}">${esc(dayStr(r.day))} · ${r.fixes} fixes${esc(who)}</option>`;
    }).join('') || '<option value="">no stored days for this vehicle</option>';
    const cur = rows[0]?.current_driver_name;
    /* The API says whether its own list was cut — total/shown/truncated ride on
       every row — and this note ignored it. The picker reached exactly 400 rows
       in production, and the rows are grouped by plate here, so a vehicle whose
       days fell past the cap shows a SHORT menu or an empty one with nothing to
       distinguish that from a car that was never tracked. The day a reader is
       looking for is simply absent. */
    const cut = rows[0]?.truncated ? rows[0] : null;
    dayNote.textContent = rows.length
      ? `${countOf(rows.length, 'replayable day')}` + (cur ? ` · held today by ${cur}` : '')
        + (cut ? ` · the picker holds the ${fmt(cut.shown)} newest days across the fleet of `
          + `${fmt(cut.total)} — narrow the range to reach older ones` : '')
      : (cut
        ? `No day for this vehicle is in the picker. It holds the ${fmt(cut.shown)} newest days `
          + `across the whole fleet, of ${fmt(cut.total)} — narrow the range to reach this one.`
        : 'This vehicle has no stored trail.');
  };
  refillDays = fillDays;
  fillDays();
  $('#mPlate').addEventListener('change', fillDays);

  $('#mLive').onclick = () => { setMode('live'); showPerma('live'); stat.classList.remove('glance'); showLive(); };
  $('#mReplay').onclick = () => { setMode('replay'); showReplay(); };
  $('#mGo').onclick = () => showReplay();
  $('#mPlate').addEventListener('change', () => showReplay());
  dayList.onchange = () => showReplay();

  /* Open on what the address asked for. `#map/replay/<plate>?day=…` is a real
     destination now — this view's state lived only in the DOM, so the one
     screen an operator would most want to send to a colleague could not be
     sent, on a product whose whole design is that every destination is a URL. */
  const askedPlate = state.param === 'replay' ? state.sub : null;
  if (askedPlate && byPlate.has(askedPlate)) {
    $('#mPlate').value = askedPlate;
    fillDays();
    const askedDay = parseHash().day;
    if (askedDay && (byPlate.get(askedPlate) || []).some((d) => d.day === askedDay)) dayList.value = askedDay;
    setMode('replay');
    await showReplay(askedPlate);
    return;
  }
  setMode('live');
  showPerma('live');
  await showLive();
};

/* ── #map/replay under the page contract: what the fixes say ───────────── */
/* Below the map, replay only. Off the journey this page already fetched,
   and this car's own days (/api/map/days?plate= — the unfiltered list is
   capped at 400 rows across the fleet, so the plate is passed). */
async function mapReplayMarks(host, j, plate, day, feeds, openDay) {
  host.innerHTML = '';
  const pts = (j.segments || []).flatMap((sg) => sg.points).filter((pt) => pt.t)
    .sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const one = feeds.length === 1 ? feeds[0] : null;
  const tone = (st) => (one ? `--c-${channelKey(one) || 'x'}-${st}` : '--mk-fill');
  const g1 = el('div', 'grid g3'); host.append(g1);
  /* How long between one fix and the next. */
  const gp = panel('How long between one fix and the next', `${countOf(Math.max(0, pts.length - 1), 'gap')} on ${dayStr(`${day}T12:00:00`)}`, 'map-gaps');
  g1.append(gp.panel);
  const gaps = pts.slice(1).map((pt, i) => (Date.parse(pt.t) - Date.parse(pts[i].t)) / 60000);
  const GB = [[0, 3, 'under 3 min'], [3, 6, '3–6 min'], [6, 10, '6–10 min'], [10, 20, '10–20 min'], [20, 60, '20–60 min, the line broken'], [60, Infinity, 'an hour or more, broken']];
  if (gaps.length) {
    const b = el('div'); gp.body.append(b);
    hbars(b, GB.map(([lo, hi, label]) => ({ label, n: gaps.filter((x) => x >= lo && x < hi).length, broken: lo >= 20 })),
      { signed: false, colorFor: (x) => (x.broken ? '--grey' : tone('engaged')) });
    gp.body.append(el('p', 'cap', `The longest silence was ${fmt(Math.max(...gaps))} minutes. A gap over 20 minutes breaks the line rather than inventing a route.`));
  } else gp.body.append(note('One fix, so no gap to measure.'));
  /* What each fix said it was doing — the feed's own status words. */
  const sp = panel('What each fix said it was doing', 'The status word on each fix, counted', 'map-status');
  g1.append(sp.panel);
  const by = new Map(); pts.forEach((pt) => { const k = pt.status || 'no status'; by.set(k, (by.get(k) || 0) + 1); });
  const sb = el('div'); sp.body.append(sb);
  hbars(sb, [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, n]) => ({ label, n })), { signed: false, color: tone('available') });
  /* How fast it was going — moving fixes only; a fix with no speed is not a stop. */
  const vp = panel('How fast it was going', 'Fixes above 3 km/h, by speed', 'map-speed');
  g1.append(vp.panel);
  const moving = pts.filter((pt) => pt.speed != null && +pt.speed > 3).map((pt) => +pt.speed);
  const noSpeed = pts.filter((pt) => pt.speed == null).length;
  const SB = [[3, 20], [20, 40], [40, 60], [60, 80], [80, 100], [100, 120], [120, Infinity]];
  if (moving.length) {
    const b = el('div'); vp.body.append(b);
    hbars(b, SB.map(([lo, hi]) => ({ label: hi === Infinity ? `${lo} km/h or more` : `${lo}–${hi} km/h`, n: moving.filter((v) => v >= lo && v < hi).length })),
      { signed: false, color: tone('engaged') });
  } else vp.body.append(note('No fix this day reported the car above 3 km/h.'));
  vp.body.append(el('p', 'cap', `Top speed ${moving.length ? `${fmt(Math.max(...moving))} km/h` : 'not reached above 3 km/h'}`
    + (noSpeed ? `; ${countOf(noSpeed, 'fix')} carried no speed and ${noSpeed === 1 ? 'is' : 'are'} not counted.` : '.')));
  /* This car's days: fixes a day and the top speed, today drawn unfinished. */
  const dp = panel('This car\u2019s days', 'Fixes a day, and the top speed each day; click a day to replay it', 'map-days');
  host.append(dp.panel); loading(dp.body);
  let rows = [];
  try { rows = (await api(`/api/map/days?plate=${encodeURIComponent(plate)}`)) || []; } catch { rows = null; }
  dp.body.innerHTML = '';
  if (rows == null) { dp.body.append(note('This car\u2019s days could not be read.')); return; }
  const got = rows.map((r) => ({ d: String(r.day).slice(0, 10), fixes: +r.fixes || 0, top: r.max_speed != null ? +r.max_speed : 0,
    trips: r.driver_trips })).sort((a, b) => (a.d < b.d ? -1 : 1));
  if (!got.length) { dp.body.append(note('No stored trail for this car in this window.')); return; }
  /* Every day from the first trail to the last, a day with none drawn as an
     outline rather than left out, and today drawn unfinished (gapBars). */
  const byD = new Map(got.map((r) => [r.d, r]));
  const series = [];
  for (let t = Date.parse(`${got[0].d}T12:00:00Z`); t <= Date.parse(`${got[got.length - 1].d}T12:00:00Z`); t += 864e5) {
    const k = dubaiDay(new Date(t));
    series.push(byD.get(k) || { d: k, fixes: 0, top: 0, trips: null, none: true });
  }
  const g2 = el('div', 'grid g2'); dp.body.append(g2);
  const a = el('div'); const b = el('div'); g2.append(a, b);
  a.append(el('h4', 'sub', 'Fixes a day'));
  const a1 = el('div'); a.append(a1);
  gapBars(a1, series, { x: 'd', y: 'fixes', label: 'fixes', gapKey: 'none', gapLabel: 'no stored trail this day', color: tone('engaged'), onClick: (r) => { if (!r.none) openDay(r.d); } });
  b.append(el('h4', 'sub', 'Top speed a day'));
  const b1 = el('div'); b.append(b1);
  gapBars(b1, series, { x: 'd', y: 'top', label: 'top speed', gapKey: 'none', gapLabel: 'no stored trail this day', color: '--mk-fill', valueFmt: (v) => `${fmt(v)} km/h`, onClick: (r) => { if (!r.none) openDay(r.d); } });
  const trips = got.filter((r) => r.trips != null);
  dp.body.append(el('p', 'cap', `${countOf(got.length, 'day')} with a trail`
    + (trips.length ? `; on those days the driver who held the car filed ${fmt(trips.reduce((x, r) => x + (+r.trips || 0), 0))} bookings.` : '.')
    + (rows[0]?.truncated ? ` The list holds the ${fmt(rows[0].shown)} newest of ${fmt(rows[0].total)}.` : '')));
}


/* The action list. Everything here is something a person could do today, ordered by
   what it costs to leave alone. Severity is a claim, so each row shows the evidence
   that produced it — a dashboard that asserts without showing its working gets
   ignored the first time it is wrong. */
/* Two orders of one page until the operator flips the default skin (the page
   phase, plan §4 #insights): the old skin's page, and the page contract under
   the skin. Everything a figure, a row or a link is built from is shared —
   the tiles (insightsTiles), the chips (insightsChips), the verdict
   (insightsVerdict), each ranked row (insightRow) and the targets table's
   columns (recColumns) — so the two cannot disagree about a number. */
V.insights = async (root) => (contract() ? insightsContract(root) : insightsClassic(root));

/* A modelled figure and a measured one do not belong in one total. The old
   "Quantified cost" tile summed impact_aed across the whole table, and the
   only rule that sets it sets a constant — fourteen days at an assumed AED
   120 — so the headline was (number of runs) x (idle vehicles) x 1,680. It
   read AED 1,424,592. */
const insightsMoney = (sum) => ({ measured: Number(sum?.total?.measured_impact || 0), modelled: sum?.modelled || {} });
const insightsFacet = () => {
  const kind = state.param === 'severity' ? 'severity' : (state.param ? 'category' : null);
  return { kind, value: kind === 'severity' ? state.sub : state.param };
};
/* The two severity tiles are the shortest route to "show me the critical
   ones", and the endpoint has always accepted `severity`. They were plain
   divs, so the only way to that list was to know the query string. */
function insightsTiles(sum, all, bySev) {
  const { measured, modelled } = insightsMoney(sum);
  return [
    /* Two different suppressions, and merging them told the reader the wrong
       one: a duplicate is a copy of a finding that is still true, and a
       resolved finding is one the rule has stopped emitting since it last
       wrote it. After the freshness rule shipped, 145 of the 145 "duplicates"
       this tile reported were the second kind. */
    ['Open actions', fmt(sum?.total?.n ?? all.length),
      [sum?.resolved_since_last_run
        ? `${fmt(sum.resolved_since_last_run)} cleared since the rules last ran`
        : null,
      sum?.duplicates_suppressed ? `${fmt(sum.duplicates_suppressed)} duplicate rows suppressed` : null,
      ].filter(Boolean).join(' · ') || 'across every source'],
    ['Critical', fmt(bySev.critical || 0), 'act today', bySev.critical ? 'err' : 'ok', '#insights/severity/critical'],
    ['Warnings', fmt(bySev.warning || 0), 'act this week', bySev.warning ? 'warn' : 'ok', '#insights/severity/warning'],
    ['Measured cost', measured ? money(measured) : '—',
      'only findings that carry a real figure'],
    ['Idle capital, modelled', modelled.aed ? money(modelled.aed) : '—',
      modelled.assumption || 'an assumption, not a measurement', 'warn'],
  ].map(([l, n, d, cls, link]) => ({ label: l, html: n, sub: d, tone: cls || null, to: link || null, who: false }));
}
/* Category chips from the SUMMARY, not from the page. Built from the visible
   rows they offered exactly two buttons — "All (200)" and one category —
   because 200 duplicates of a single rule had consumed every slot, and the
   operator had no way to know the other categories existed. */
/* The chips are ADDRESSES. They were buttons that mutated the panel and left
   the hash alone, so a filtered list — a 29-row safety list, say — could not
   be sent to the safety lead. `#insights/<category>` and
   `#insights/severity/<level>` are real destinations. */
function insightsChips(sum, all, bySev, kind, value) {
  const catCounts = Object.fromEntries((sum?.by_category || []).map((r) => [r.category, r.n]));
  const cats = Object.keys(catCounts).length
    ? Object.keys(catCounts).sort()
    : [...new Set(all.map((r) => r.category))].sort();
  const bar = el('div', 'panel');
  bar.innerHTML = '<div class="btnrow">'
    + `<a class="btn${value ? '' : ' primary'}" href="${href('insights')}">All (${fmt(sum?.total?.n ?? all.length)})</a>`
    + cats.map((c) => `<a class="btn${kind === 'category' && value === c ? ' primary' : ''}" `
      + `href="${href('insights', c)}">${esc(c)} `
      + `(${fmt(catCounts[c] ?? all.filter((r) => r.category === c).length)})</a>`).join('')
    + ['critical', 'warning'].filter((s2) => bySev[s2]).map((s2) =>
      `<a class="btn${kind === 'severity' && value === s2 ? ' primary' : ''}" `
      + `href="${href('insights', 'severity', s2)}">${esc(s2)} (${fmt(bySev[s2])})</a>`).join('')
    + '</div>';
  return bar;
}
const insightsFiltered = (kind, value) => {
  const clr = el('p', 'cap');
  clr.innerHTML = `Filtered to <b>${esc(kind)} = ${esc(value)}</b> — this address carries the filter, `
    + `so it can be sent. <a class="lnk" href="${href('insights')}">Show everything</a>`;
  return clr;
};
const insightsTruncated = (page, sum) => note(`Showing the first ${fmt(page.limit)} of ${fmt(sum?.total?.n ?? '?')} findings, `
  + 'most severe first. Use a category above to narrow it rather than scrolling.');
/* Fields read off /api/insights on production: {insights, truncated, limit,
   filter}, and a row carries severity, category, title, action, impact_aed
   and impact_kind. */
function insightsVerdict(all, sum, measured, page) {
  const bySev2 = all.reduce((a, r) => ((a[r.severity] = (a[r.severity] || 0) + 1), a), {});
  const crit = bySev2.critical || 0;
  const top = all.find((r) => r.severity === 'critical') || all[0];
  return {
    claim: crit
      ? `${countOf(crit, 'thing')} ${crit === 1 ? 'needs' : 'need'} doing today`
      : all.length ? `${countOf(all.length, 'open action')}, none of them urgent`
        : 'Nothing is flagged',
    figure: measured ? money(measured) : fmt(all.length),
    unit: measured ? 'a month, quantified' : 'open actions',
    tone: crit ? 'bad' : (bySev2.warning ? 'warn' : null),
    meta: `${fmt(sum?.total?.n ?? all.length)} open`,
    sub: (top ? `The one at the top: ${top.title}. ` : '')
      + (measured
        ? 'Only the items with arithmetic behind them are in that figure — the rest are real and unpriced.'
        : 'None of the open items carry a size, so there is nothing to total.')
      + (page?.truncated ? ` The list is capped at ${fmt(page.limit)}.` : ''),
  };
}
const INSIGHT_SEV = { critical: 'err', warning: 'warn', info: 'info', good: 'ok' };
// A finding names an entity; the entity has a page. Every row leads there.
const INSIGHT_ENTITY_VIEW = { vehicle: 'vehicle', driver: 'driver', partner: 'property' };
/* One ranked row. The old skin colours the AED by kind (--warn modelled,
   --critical measured); under the contract a figure's digits stay ink (SPEC
   L4) and a modelled one keeps its star and gains the hatch swatch that
   means "projected" everywhere else on the page. */
function insightRow(r, { ink = false } = {}) {
  const view = INSIGHT_ENTITY_VIEW[r.entity_type];
  const item = el('a', 'insight-row');
  // An address, so the evidence for one finding can be sent to somebody.
  item.href = href('action', r.code, r.entity_id || '-');
  const modelled = r.impact_kind === 'modelled' || r.code === 'idle_vehicle';
  const aed = !r.impact_aed ? ''
    : ink
      ? `<span class="num ins-aed" title="${modelled ? 'a modelled figure, not a measurement' : 'measured'}">`
        + `${modelled ? '<i class="sw sw-proj" style="background:var(--ink)" aria-hidden="true"></i>' : ''}`
        + `${money(r.impact_aed)}${modelled ? ' *' : ''}</span>`
      : `<span class="num" style="color:var(${modelled ? '--warn' : '--critical'});font-weight:600" `
        + `title="${modelled ? 'a modelled figure, not a measurement' : 'measured'}">`
        + `${money(r.impact_aed)}${modelled ? ' *' : ''}</span>`;
  item.innerHTML = `
        <div class="insight-sev"><span class="tag ${INSIGHT_SEV[r.severity] || ''}">${esc(r.severity)}</span></div>
        <div class="insight-main">
          <div class="insight-title">${esc(r.title)}</div>
          <div class="insight-action">${esc(r.action || '')}</div>
          ${namesLine(r)}
        </div>
        <div class="insight-meta">
          ${view && r.entity_id ? `<span class="tag">${esc(r.entity_type)} ${esc(r.entity_id).slice(0, 14)}</span>`
            : r.entity_type === 'source' && r.entity_id
              ? `<span class="tag">${esc(sourceLabel(String(r.entity_id).split(':')[0]))} feed</span>`
              : `<span class="tag">${esc(r.category)}</span>`}
          ${r.fleet_id ? `<span class="tag dim">${esc(sourceLabel(r.fleet_id))}</span>` : ''}
          ${r.metric != null ? `<span class="dim num" title="the figure this rule fired on">${fmt(r.metric, 2)}</span>` : ''}
          ${aed}
        </div>`;
  return item;
}
/* The ranked list, refetched per facet rather than filtered client-side: the
   page holds at most 200 rows, so filtering them locally showed a category's
   first few findings and called it the category. */
/* `cls` is the list's container. The old skin's is `.hbars`, which is a flex
   column there; under the skin `.hbars` is hbars' three-column grid (label,
   bar, value), and the ranked rows fell into it three to a line — so the
   contract gives the list its own block container. */
async function insightsList(listPanel, all, kind, value, { ink = false, cls = 'hbars' } = {}) {
  loading(listPanel.body);
  let rows = all;
  if (value) {
    const qs = kind === 'severity'
      ? `severity=${encodeURIComponent(value)}` : `category=${encodeURIComponent(value)}`;
    try { rows = (await api(`/api/insights?${qs}`)).insights || []; }
    catch { rows = all.filter((r) => (kind === 'severity' ? r.severity : r.category) === value); }
  }
  listPanel.body.innerHTML = '';
  if (!rows.length) {
    return empty(listPanel.body, value
      ? `No open finding with ${kind} “${value}”. That is a real answer — nothing is being hidden by `
        + 'a date range, because this list is over the current state of the fleet rather than a window.'
      : 'Nothing to action');
  }
  const list = el('div', cls);
  rows.forEach((r) => list.append(insightRow(r, { ink })));
  /* 24,270px of cards. Each carries a claim, a size, the arithmetic behind
     the size and a link to the evidence — right for the ones being acted on,
     and unreadable for all of them at once. The list is ranked, so the first
     few ARE the ones to act on. */
  foldChildren(listPanel.body, list,
    { shown: 6, total: rows.length, noun: 'action', key: 'insights' });
  if (rows.some((r) => r.impact_kind === 'modelled' || r.code === 'idle_vehicle')) {
    listPanel.body.append(el('p', 'cap',
      '* a modelled figure — what it would cost if an assumption holds — never a measurement, and '
      + 'never added to the measured ones.'));
  }
}
/* The targets table's columns. `strict` is the contract's "Against the
   target" column in place of the pill: a signed gap with its reference named
   (ruling 4), and "no target published" whenever EITHER figure is missing —
   missingTarget() reads a null through Number() as 0, so a row carrying no
   figures at all printed "on target" (plan §4 #insights, FIX rule 4). */
function recColumns({ strict = false } = {}) {
  return [
    { label: 'Platform', key: 'platform', render: (r) => (strict ? `<span class="chn">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>`
      : sourceLabel(r.platform)) },
    /* Two columns were both headed "Target": the name of the measure and the
       number to beat. And the name arrived as Uber's own enum, so the cell
       read RECOMMENDATION TYPE ORG ACCEPTANCE RATE — the protobuf constant
       with its underscores swapped for spaces, which is not English. */
    { label: 'Measure', key: 'rec_type', render: (r) => {
      const raw = String(r.rec_type || '');
      if (!raw) return '—';
      const t = raw.replace(/^RECOMMENDATION_TYPE_/, '').replace(/^ORG_/, '')
        .toLowerCase().replace(/_/g, ' ');
      return esc(t.charAt(0).toUpperCase() + t.slice(1));
    } },
    { label: 'Period', key: '_p', render: (r) => (r.period_start
      ? `${dayStr(r.period_start)} → ${dayStr(r.period_end)}` : 'current') },
    { label: 'Fleet is at', key: 'org_value', num: true, render: (r) => pctOf(r.org_value) },
    { label: 'Uber wants', key: 'target_value', num: true, render: (r) => pctOf(r.target_value) },
    /* `flagged` is a JSON ARRAY of the drivers Uber named. `r.flagged ? …`
       is therefore true for every row, including an empty array — so every
       target was marked "below target", including the ones being met. The
       comparison has to be between the two numbers. */
    strict
      ? { label: 'Against the target', key: '_gap', num: true, sortValue: (r) => targetGap(r)?.value ?? null,
        render: (r) => {
          const g = targetGap(r);
          return g == null ? pill('no target published', '')
            : delta(g.value, { kind: 'gap', of: 'against the target', unit: g.unit, d: g.d, invert: g.invert });
        } }
      : { label: 'Meeting it', key: 'm', render: (r) => {
        const behind = missingTarget(r);
        return behind == null ? pill('no target published', '')
          : behind ? pill('below target', 'bad') : pill('on target', 'ok');
      } },
    { label: 'Drivers named', key: 'flagged_count', num: true,
      render: (r) => (r.flagged_count != null ? fmt(r.flagged_count) : '—') },
  ];
}
/* A target's gap, or null when either side is missing. A fraction pair is a
   gap in percentage POINTS; a rating is a gap in its own units. */
const hasFig = (v) => v != null && v !== '' && Number.isFinite(Number(v));
function targetGap(r) {
  if (!hasFig(r.org_value) || !hasFig(r.target_value)) return null;
  const org = Number(r.org_value), target = Number(r.target_value);
  const frac = org <= 1 && target <= 1;
  return { value: frac ? (org - target) * 100 : org - target, unit: frac ? 'points' : '',
    d: frac ? 1 : 2, invert: /cancel/i.test(String(r.rec_type || '')) };
}

async function insightsClassic(root) {
  const kh = el('div', 'kpis'); root.append(kh); loading(kh);

  const [sum, page] = await Promise.all([
    api('/api/insights/summary').catch(() => null),
    api('/api/insights').catch(() => ({ insights: [] })),
  ]);
  const all = page.insights || [];

  const bySev = Object.fromEntries((sum?.by_severity || []).map((r) => [r.severity, r.n]));
  const { measured } = insightsMoney(sum);
  kh.innerHTML = insightsTiles(sum, all, bySev).map(kpiTile).join('');

  if (!all.length) {
    const p0 = panel('Nothing to do right now', 'The engine runs after each collection'); root.append(p0.panel);
    empty(p0.body, 'No findings yet — either the fleet is clean, or the collectors have not completed a cycle.');
    return;
  }

  const { kind, value } = insightsFacet();
  root.append(insightsChips(sum, all, bySev, kind, value));
  if (value) root.append(insightsFiltered(kind, value));
  if (page.truncated) root.append(insightsTruncated(page, sum));

  verdict(root, insightsVerdict(all, sum, measured, page));

  const listPanel = panel('Ranked actions', 'Biggest first. Click any row for the evidence behind it');
  root.append(listPanel.panel);
  insightsList(listPanel, all, kind, value);

  /* What the platform itself is asking for. These are Uber's own targets for
     the org — acceptance, cancellation, ratings — and they carry weight the
     fleet's internal rules do not: falling short of them affects allocation. */
  const rec = panel('What Uber is asking the fleet to fix',
    'Targets the platform sets for the org. Falling short affects trip allocation, so these are not advisory.');
  root.append(rec.panel); loading(rec.body);
  /* The endpoint returns {rows, shown, history} now — it used to return a bare
     array of the most recent thirty rows across all platforms, and the sentence
     below counted over that cap. Tolerant of both shapes so a stale cached
     bundle does not blank the panel. */
  const recRes = await api('/api/recommendations').catch(() => ({ rows: [] }));
  const recs = Array.isArray(recRes) ? recRes : (recRes.rows || []);
  rec.body.innerHTML = '';
  if (!recs.length) {
    rec.body.append(note('No platform recommendations collected. Uber publishes these per org; they appear once the fleet-portal collector has run against an account that can see them.'));
  } else {
    rec.body.append(tableFrom(recs, recColumns(), { sortable: true, sortId: 'recs' }));
    const behind = recs.filter((r) => missingTarget(r) === true);
    // One row per platform and target type — the live one — so this count is
    // over the whole population rather than over a page of it.
    rec.body.append(el('p', 'cap', behind.length
      ? `${behind.length} of ${recs.length} current targets are not being met. Each names the drivers behind it — `
        + `open a driver's Quality page to see their own acceptance and cancellation figures.`
      : `All ${recs.length} current targets are being met.`));
  }
}

/* ── #insights under the page contract (plan §4 #insights) ─────────────────
   In SPEC §1's order, keeping every working part of the old page (rules 1, 3):

     00  AT A GLANCE — the verdict as the page's statement (ruling 7), then
         the five tiles: Open actions the hero (with the stored count beside
         what was cleared, in ink — nothing records whether a PERSON cleared
         anything), Critical and Warnings still addresses of their filtered
         lists, Measured cost saying which rules priced it and on what
         assumption (the plan's FIX: cancellation_rate is an assumed 30% of
         the average fare, src/insights.js), Idle capital with its assumption.
     —   the chip row, the filter line and the truncation note, unchanged:
         they are the addresses of every filtered list.
     01  Ranked actions — row for row the old list (the operator's work
         queue), the AED in ink with the modelled star and a hatch swatch.
     02  By category, over ALL open findings (/api/insights/summary), each
         bar the address of its list.
     03  What is open, by kind — per rule over all open findings
         (/api/insights/summary .by_code, added for this page), a channel's
         marker where every finding of the kind names that one channel.
     04  What it costs to ignore — modelled HATCHED, each measured rule
         solid, the never-priced OUTLINED with its reason
         (.by_code, .modelled, .total.priced_n).
     05  Cars off the road, by date (/api/compliance/vehicles).
     06  How old the licence backlog is (/api/insights?code=licence_expired,
         against the people #compliance counts).
     07  The cars nobody can see (/api/insights?code=stale_tracker).
     08  What Uber is asking — the same table, the pill a signed gap against
         the target, and a missing figure "no target published" (FIX).
     †   four cells, each with its true reason.

   NOT ADOPTED, each for its reason: the mockup's charts-only page (the list
   is the work queue); folding Critical/Warnings into a sub-line (it loses
   two one-click lists); the "Trip volume" tile (one finding, its counts only
   in prose — it belongs on #demand); a green "better" chip on cleared
   findings (a closure is not known to be good news); colouring 07 by feed
   (the feed is only in the detail sentence, and parsing prose was rejected
   by the plan — src/insights.js would have to write it into refs). */
const INSIGHT_CODE_LABEL = {
  idle_vehicle: 'Car reporting but not earning', vehicle_dormant: 'Car dormant — no booking at all',
  utilisation_not_measured: 'Utilisation cannot be measured', low_utilisation: 'Car earning in few of its online hours',
  licence_data_unreliable: 'Licence dates unreliable', licence_expired: 'Driving licence expired',
  licence_expiring: 'Driving licence expiring', unsafe_driving: 'Harsh driving',
  deadhead_waste: 'Driving empty between jobs', volume_trend: 'Trip volume changing',
  tracker_feed_dark: 'A whole tracker feed went dark', stale_tracker: 'Tracker silent',
  cancellation_rate: 'A channel cancels above 10%', weather_rain: 'Rain ahead', weather_heat: 'Extreme heat ahead',
  partner_concentration: 'One partner carries the revenue', vehicle_doc_expired: 'Vehicle document expired',
  vehicle_doc_expiring: 'Vehicle document expiring', drivers_online_no_trips: 'Online, nothing completed',
  below_target_acceptance: 'Under the acceptance target', above_target_cancellation: 'Over the cancellation target',
  low_tip_rate: 'Low tip rate',
};
const insightCodeLabel = (c) => INSIGHT_CODE_LABEL[c] || sentence(String(c || '').replace(/_/g, ' '));
/* How each rule that sets impact_aed sizes it (src/insights.js). A "measured"
   total that does not say this is claiming three different things are one. */
const INSIGHT_COST_BASIS = {
  cancellation_rate: 'cancellations × the average fare × an assumed 30%',
  low_utilisation: 'hours online without a fare × the car\'s own earnings per hour',
  partner_concentration: 'the leading partner\'s fares — revenue at risk, not a loss',
};
const INSIGHT_CAT_GLOSS = {
  compliance: 'papers, licences', data: 'a feed or a tracker is dark', utilisation: 'a car not working',
  safety: 'driving events', revenue: 'cancels, partners', demand: 'volume, weather', cost: 'empty driving',
};
async function insightsContract(root) {
  const gen = currentGen();
  const band = el('section', 'cband');
  const vHost = el('div');
  const tiles = el('div');
  band.append(secHead('00', 'At a glance', 'The fleet as it stands — not windowed'), vHost, tiles);
  root.append(band);
  loading(tiles);

  const [sum, page] = await Promise.all([
    api('/api/insights/summary').catch(() => null),
    api('/api/insights').catch(() => ({ insights: [] })),
  ]);
  if (!alive(gen)) return;
  const all = page.insights || [];
  const bySev = Object.fromEntries((sum?.by_severity || []).map((r) => [r.severity, r.n]));
  const { measured, modelled } = insightsMoney(sum);
  const total = Number(sum?.total?.n ?? all.length);
  /* Per rule, from the summary (over every open finding). A server without
     .by_code — production until this branch is deployed — gets the same
     shape counted from the rows the list serves, and `partial` says whether
     those rows are all of them: the list is capped at 200, and a count over
     the first 200 that does not say so is a partial figure dressed as the
     fleet (plan §4 #insights). */
  const kindsOf = (rows) => {
    const m = new Map();
    rows.forEach((r) => {
      const c = m.get(r.code) || { code: r.code, category: r.category, n: 0, priced: 0, impact: null, channels: new Set() };
      c.n += 1;
      if (hasFig(r.impact_aed)) { c.priced += 1; c.impact = (c.impact || 0) + Number(r.impact_aed); }
      if ((r.entity_type === 'platform' || r.entity_type === 'source') && r.entity_id) c.channels.add(String(r.entity_id).split(':')[0]);
      m.set(r.code, c);
    });
    return [...m.values()].map((c) => ({ ...c, channels: [...c.channels] }))
      .sort((a, b) => b.n - a.n || String(a.code).localeCompare(String(b.code)));
  };
  const byCode = Array.isArray(sum?.by_code) ? sum.by_code : kindsOf(all);
  const partial = !Array.isArray(sum?.by_code) && !!page.truncated;
  const servedWord = `the ${fmt(all.length)} rows the list serves, of ${fmt(total)} open`;
  const pricedN = sum?.total?.priced_n != null ? Number(sum.total.priced_n)
    : partial ? null : byCode.reduce((a, r) => a + (Number(r.priced) || 0), 0);
  const measuredRules = byCode.filter((r) => r.code !== 'idle_vehicle' && Number(r.impact) > 0);

  /* ── 00 · the statement, then the tiles ──────────────────────────────── */
  verdict(vHost, insightsVerdict(all, sum, measured, page));
  const t = Object.fromEntries(insightsTiles(sum, all, bySev).map((x) => [x.label, x]));
  const open = { ...t['Open actions'], hero: true,
    sub: [t['Open actions'].sub, sum?.stored_rows != null ? `${fmt(sum.stored_rows)} findings stored` : null]
      .filter(Boolean).join(' · ') };
  const measuredTile = measured
    ? { ...t['Measured cost'], sub: measuredRules.length
      ? measuredRules.map((r) => `${insightCodeLabel(r.code)}: ${INSIGHT_COST_BASIS[r.code] || 'as the rule prices it'}`).join(' · ')
        + (partial ? ` (the rules read off ${servedWord})` : '')
      : t['Measured cost'].sub }
    : { ...t['Measured cost'], na: sum ? 'no open finding carries a measured cost' : 'the summary did not load', sub: null };
  const idleTile = modelled.aed
    ? t['Idle capital, modelled']
    : { ...t['Idle capital, modelled'], na: 'no idle car carries a modelled cost', sub: modelled.assumption || null };
  glance(tiles, [open, t.Critical, t.Warnings, measuredTile, idleTile]);

  if (!all.length) {
    const p0 = panel('Nothing to do right now', 'The engine runs after each collection'); root.append(p0.panel);
    empty(p0.body, 'No findings yet — either the fleet is clean, or the collectors have not completed a cycle.');
    return;
  }

  /* ── the chips, the filter line, the cap — the list's addresses ───────── */
  const { kind, value } = insightsFacet();
  root.append(insightsChips(sum, all, bySev, kind, value));
  if (value) root.append(insightsFiltered(kind, value));
  if (page.truncated) root.append(insightsTruncated(page, sum));

  /* ── 01 · the work queue ─────────────────────────────────────────────── */
  const listPanel = panel('Ranked actions', 'Most severe first. Click any row for the evidence behind it', 'ins-list');
  root.append(listPanel.panel);
  const g1 = el('div', 'grid g2'); root.append(g1);
  const cat = panel(`By category, over all ${fmt(total)}`, 'Click a bar for its list. The only cut on this page the 200-row cap does not touch.', 'ins-cat');
  const code = panel('What is open, by kind', null, 'ins-kind');
  g1.append(cat.panel, code.panel);
  const cost = panel('What it costs to ignore', null, 'ins-cost'); root.append(cost.panel);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const docs = panel('Cars off the road, by date', null, 'ins-docs');
  const lic = panel('How old the licence backlog is', null, 'ins-lic');
  g2.append(docs.panel, lic.panel);
  const dark = panel('The cars nobody can see', null, 'ins-dark'); root.append(dark.panel);
  const rec = panel('What Uber is asking the fleet to fix',
    'Targets the platform sets for the org. Falling short affects trip allocation, so these are not advisory.', 'ins-recs');
  root.append(rec.panel);
  const absHost = el('div'); root.append(absHost);
  [code.body, docs.body, lic.body, dark.body, rec.body].forEach((b) => loading(b));
  insightsList(listPanel, all, kind, value, { ink: true, cls: 'insight-list' });

  /* ── 02 · by category ────────────────────────────────────────────────── */
  const cats = (sum?.by_category || []).filter((r) => Number(r.n) > 0);
  if (!cats.length) empty(cat.body, 'The summary carries no count by category.');
  else {
    hbars(cat.body, cats.map((r) => ({ ...r, label: INSIGHT_CAT_GLOSS[r.category]
      ? `${sentence(r.category)} — ${INSIGHT_CAT_GLOSS[r.category]}` : sentence(r.category) })),
    { signed: false, shareOf: (d) => (total ? `${(d.n / total * 100).toFixed(1)}%` : null),
      onClick: (d) => { location.hash = href('insights', d.category); } });
  }

  const [recRes, cv, licRes, staleRes, drv] = await Promise.all([
    api('/api/recommendations').catch(() => ({ rows: [] })),
    api('/api/compliance/vehicles').catch(() => null),
    api('/api/insights?code=licence_expired').catch(() => null),
    api('/api/insights?code=stale_tracker').catch(() => null),
    api('/api/compliance/drivers').catch(() => null),
  ]);
  if (!alive(gen)) return;

  /* ── 03 · what is open, by kind ──────────────────────────────────────── */
  if (!byCode.length) empty(code.body, 'No open finding.');
  else {
    const one = (r) => (Array.isArray(r.channels) && r.channels.length === 1 ? r.channels[0] : null);
    hbars(code.body, byCode.map((r) => ({ ...r, label: insightCodeLabel(r.code), ch: one(r) })),
      { signed: false, colorFor: (d) => (d.ch ? sourceToken(d.ch) : null) });
    const named = byCode.filter((r) => one(r)).length;
    const counted = byCode.reduce((a, r) => a + (Number(r.n) || 0), 0);
    code.body.append(el('p', 'cap', esc(`${countOf(byCode.length, 'kind')}, ${fmt(counted)} findings, `
      + (partial ? `counted over ${servedWord} — this server does not count by kind, so the chart is partial. `
        : 'over every open finding. ')
      + (named ? `A marker where every finding of the kind names one channel (${fmt(named)} of them); `
        + 'the rest are about a car, a driver or the fleet and name none.' : 'No kind here names a channel.'))));
  }

  /* ── 04 · what it costs to ignore ────────────────────────────────────── */
  {
    const rows = [];
    if (Number(modelled.aed) > 0) {
      rows.push({ label: `Modelled · ${countOf(modelled.idle_vehicles || 0, 'car')} not earning`, aed: Number(modelled.aed), form: 'hatch' });
    }
    if (!partial) {
      measuredRules.forEach((r) => rows.push({ label: `Measured · ${insightCodeLabel(r.code)}`, aed: Number(r.impact),
        form: 'solid', ch: Array.isArray(r.channels) && r.channels.length === 1 ? r.channels[0] : null }));
    } else if (measured) rows.push({ label: 'Measured, every rule', aed: measured, form: 'solid' });
    const unpriced = pricedN == null ? null : total - pricedN;
    if (unpriced) rows.push({ label: `The other ${fmt(unpriced)} open findings`, aed: null, form: 'outline' });
    const max = Math.max(...rows.map((r) => r.aed || 0), 1);
    const wrap = el('div', 'hbars ins-costbars');
    rows.forEach((r) => {
      const row = el('div', 'hb');
      const w = r.aed == null ? 24 : Math.max(r.aed / max * 100, 0.6);
      const mk = r.ch ? `<i class="hb-mk" style="background:var(--c-${channelKey(r.ch)})"></i>` : '';
      row.innerHTML = `${mk}<div class="k">${esc(r.label)}</div>
        <div class="track"><div class="fill hb-${r.form}" style="width:${w.toFixed(1)}%;${r.form === 'outline' ? ''
    : `background:var(${r.ch ? `--c-${channelKey(r.ch)}` : '--ink'})`}"></div></div>
        <div class="v num">${r.aed == null ? '<span class="ak-why">No cost model exists for these kinds</span>' : esc(money(r.aed))}</div>`;
      wrap.append(row);
    });
    if (!rows.length) empty(cost.body, pricedN == null ? 'The summary carries no priced count.' : 'No open finding carries a cost.');
    else {
      cost.body.append(wrap);
      const key = el('div', 'legend');
      key.innerHTML = [
        rows.some((r) => r.form === 'hatch') ? '<span><i class="sw sw-proj" style="background:var(--ink)"></i>modelled — a projection</span>' : '',
        rows.some((r) => r.form === 'solid') ? '<span><i class="sw" style="background:var(--ink)"></i>priced by the rule</span>' : '',
        rows.some((r) => r.form === 'outline') ? '<span><i class="sw ins-sw-outline"></i>never priced</span>' : '',
      ].join('');
      cost.body.append(key);
      cost.body.append(el('p', 'cap', esc(pricedN == null
        ? 'This server does not count how many open findings carry a cost, so the unpriced ones are not drawn.'
        : `${fmt(pricedN)} of ${fmt(total)} open findings carry a cost. Modelled and priced are never added together: `
          + 'one is a constant times a count, the other is what each rule measured and assumed.')));
    }
  }

  /* ── 05 · cars off the road, by date ─────────────────────────────────── */
  if (!cv || !Array.isArray(cv.rows)) empty(docs.body, 'The vehicle documents did not load.');
  else {
    const dl = (r) => (hasFig(r.days_left) ? Number(r.days_left) : null);
    const ahead = cv.rows.map(dl).filter((d) => d != null && d >= 0 && d <= 45);
    if (!ahead.length) empty(docs.body, 'No vehicle document expires inside 45 days.');
    else {
      const line = Array.from({ length: 46 }, (_, i) => ({ d: `${i}d`, n: ahead.filter((x) => x <= i).length }));
      areaChart(docs.body, line, { x: 'd', y: 'n', color: '--ink', aria: 'Vehicle documents expiring by days from today' });
      const vt = cv.totals || {};
      const first = Math.min(...ahead);
      docs.body.append(el('p', 'cap', esc([
        `Days from today, counting up: the first document lapses in ${countOf(first, 'day')}; `
          + `${fmt(ahead.filter((x) => x <= 7).length)} by day 7, ${fmt(ahead.length)} by day 45.`,
        vt.expired ? `${fmt(vt.expired)} have already expired and are off the road now — not on this line.` : '',
        cv.truncated ? `Drawn from the ${fmt(cv.shown ?? cv.rows.length)} documents the list serves, of ${fmt(vt.total)}; `
          + `the database counts ${fmt((vt.within_7 || 0) + (vt.within_45 || 0))} inside 45 days.` : '',
      ].filter(Boolean).join(' '))));
    }
  }

  /* ── 06 · how old the licence backlog is ─────────────────────────────── */
  {
    const rows = (licRes?.insights || []).filter((r) => r.code === 'licence_expired');
    const past = rows.map((r) => (hasFig(r.metric) ? -Number(r.metric) : null)).filter((d) => d != null && d >= 0);
    if (!licRes) empty(lic.body, 'The licence findings did not load.');
    else if (!rows.length) empty(lic.body, 'No open finding says a driving licence has expired.');
    else {
      const B = [['0–30 days', 0, 30], ['31–90', 31, 90], ['91–180', 91, 180], ['181–365', 181, 365], ['Over a year', 366, Infinity]];
      barChart(lic.body, B.map(([label, a, b]) => ({ label, n: past.filter((d) => d >= a && d <= b).length })),
        { x: 'label', y: 'n', color: '--ink', label: 'licences', aria: 'Expired licences by days past expiry' });
      const people = drv?.people_totals?.expired;
      lic.body.append(el('p', 'cap', esc([
        `Days past expiry, ${countOf(rows.length, 'expired-licence finding')}`
          + (past.length ? `: the newest lapsed ${countOf(Math.min(...past), 'day')} ago, the oldest ${countOf(Math.max(...past), 'day')}.` : '.'),
        past.length < rows.length ? `${fmt(rows.length - past.length)} carry no day count and are not drawn.` : '',
        people != null ? `#compliance counts ${countOf(people, 'person', 'people')} with an expired licence — one person `
          + 'with two platform accounts is one there and can be two findings here.' : '',
        licRes.truncated ? `The rule's list is capped at ${fmt(licRes.limit)}.` : '',
      ].filter(Boolean).join(' '))));
    }
  }

  /* ── 07 · the cars nobody can see ────────────────────────────────────── */
  {
    const rows = (staleRes?.insights || []).filter((r) => r.code === 'stale_tracker');
    const timed = rows.filter((r) => hasFig(r.metric)).sort((a, b) => Number(b.metric) - Number(a.metric));
    if (!staleRes) empty(dark.body, 'The silent-tracker findings did not load.');
    else if (!rows.length) empty(dark.body, 'Every tracked car has reported recently — no silent-tracker finding is open.');
    else {
      /* Cleared here, not by hbars(): with no finding carrying an hour count
         nothing is drawn, and the loading skeleton sat above the caption. */
      dark.body.innerHTML = '';
      if (timed.length) {
        hbars(dark.body, timed.map((r) => ({ label: r.entity_id, n: Number(r.metric), plate: r.entity_id })),
          { signed: false, valueFmt: (v) => `${fmt(v)} h`,
            onClick: (d) => { location.hash = href('vehicle', d.plate); } });
      }
      dark.body.append(el('p', 'cap', esc([
        `Hours since the tracker last filed a position, ${countOf(rows.length, 'car')}`
          + (timed.length ? `; the longest ${fmt(Number(timed[0].metric))} h.` : '.'),
        rows.length > timed.length ? `${fmt(rows.length - timed.length)} carry no hour count and are not drawn.` : '',
        'Which feed each car reports through is written only in the finding\'s sentence, not in a field, so the bars '
          + 'are ink rather than a channel\'s colour.',
      ].filter(Boolean).join(' '))));
    }
  }

  /* ── 08 · what Uber is asking ────────────────────────────────────────── */
  const recs = Array.isArray(recRes) ? recRes : (recRes.rows || []);
  rec.body.innerHTML = '';
  if (!recs.length) {
    rec.body.append(note('No platform recommendations collected. Uber publishes these per org; they appear once the fleet-portal collector has run against an account that can see them.'));
  } else {
    rec.body.append(tableFrom(recs, recColumns({ strict: true }), { sortable: true, sortId: 'recs' }));
    const both = recs.filter((r) => targetGap(r) != null);
    const behind = both.filter((r) => missingTarget(r) === true);
    rec.body.append(el('p', 'cap', esc([
      both.length
        ? (behind.length ? `${behind.length} of the ${both.length} targets with both figures are not being met. Each names the drivers `
          + 'behind it — open a driver\'s Quality page to see their own acceptance and cancellation figures.'
          : `All ${both.length} targets with both figures are being met.`)
        : 'No target carries both figures, so none can be judged.',
      recs.length > both.length ? `${fmt(recs.length - both.length)} carry no published figure on one side and are not judged.` : '',
    ].filter(Boolean).join(' '))));
  }

  /* ── † what this page does not know ──────────────────────────────────── */
  const canc = byCode.find((r) => r.code === 'cancellation_rate');
  const cancKnown = Number(canc?.impact) > 0 || !partial;
  const cleared = Number(sum?.resolved_since_last_run || 0);
  absenceBand(absHost, [
    { label: 'Findings carrying a cost', hl: true,
      fig: pricedN == null ? null : `${fmt(pricedN)} of ${fmt(total)}`, none: 'Not counted',
      why: pricedN == null ? 'This server does not count how many open findings carry a cost.'
        : 'The rest are real and unpriced: no cost model exists for their kinds, so the list is ranked by '
          + 'severity and never by a number invented to sort on.' },
    /* A person's taking and closing is recorded on each finding's own page
       since 2026-11-12 (ULM §8 finding.own); the rule's own clearing — what
       this count is — still names nobody. */
    { label: cleared ? `Who cleared the ${fmt(cleared)}` : 'Who clears a finding', fig: null, none: 'Not recorded',
      why: 'A finding leaves the list when its rule stops finding it at the next run, and that names nobody. '
        + 'A person who takes and closes a finding is recorded on the finding\'s own page, under Who is on it, for signed-in people.' },
    { label: 'Which feed raised a compliance item', fig: null, none: 'None',
      why: 'A compliance item is raised by a date passing, not by a feed: the dates come from the roster and the '
        + 'vehicle documents, so such an item names no channel.' },
    { label: 'The assumption inside Measured cost', fig: Number(canc?.impact) > 0 ? money(canc.impact) : null,
      none: cancKnown ? 'None open' : 'Not counted',
      why: Number(canc?.impact) > 0
        ? 'Of the Measured cost, this is cancellation_rate\'s: each cancelled job priced at an assumed 30% of the '
          + 'average fare (src/insights.js) — an assumption inside a figure the tile calls measured.'
          + (partial ? ` Read off ${servedWord}.` : '')
        : cancKnown
          ? 'No open cancellation finding carries a cost. When one does, it is an assumed 30% of the average fare '
            + '(src/insights.js), and this cell sizes it.'
          : `This server does not total cost by rule, and none of ${servedWord} is a priced cancellation finding. `
            + 'When one is, its cost is an assumed 30% of the average fare (src/insights.js).' },
  ]);

  pageFoot({ colophon: [
    'Not windowed · the fleet as it stands',
    `${fmt(total)} open · ${fmt(bySev.critical || 0)} critical · ${fmt(bySev.warning || 0)} warnings`,
    [measured ? `${money(measured)} priced` : null, Number(modelled.aed) > 0 ? `${money(modelled.aed)} modelled` : null]
      .filter(Boolean).join(' · '),
  ] }, root);
}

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
  const ak = contract();
  const AKB = ak ? glanceBand(root, null) : null;
  const vHost = ak ? AKB.vHost : el('div');
  if (!ak) root.append(vHost);
  const kh = el('div', 'kpis'); (ak ? AKB.tilesHost : root).append(kh); loading(kh);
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
  if (ak) {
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
  } else kh.innerHTML = COMP_TILES.map(([l, n, d, cls, k]) => kpiTile({ label: l, html: n, sub: d, tone: cls || null, key: k || null })).join('');

  /* WHAT THE HEADCOUNT IS A COUNT OF — printed, always, not only when it is
     bad news. `person_basis_note` is the API's own sentence and it has four
     states: a clean spine, a spine that has placed only some of these
     accounts, a spine holding none of them, and a spine that could not be
     read at all. The last two mean the figures above are records rather than
     people, and a page that renders them silently under the new label would
     ship the same defect wearing a better noun. */
  if (drvPage.person_basis_note && !ak) {
    root.append(note(drvPage.person_basis_note, byPerson ? null : 'warn'));
  }

  if (drvPage.caveat && !ak) root.append(note(drvPage.caveat));
  /* Said once, above the table, so the Emirates ID column's dashes read as a
     statement about the channels rather than as missing paperwork. */
  if (drvPage.emirates_id_caveat && !ak) root.append(note(drvPage.emirates_id_caveat));
  /* The licence NUMBER's default, said beside the date's rather than left for a
     reader to notice that every row shows the same digits. */
  if (drvPage.licence_no_caveat && !ak) root.append(note(drvPage.licence_no_caveat, 'warn'));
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
        return ak ? '<span style="color:var(--sem-neg);white-space:nowrap" title="the source marks it EXPIRED and publishes no date">expired · no date</span>'
          : '<span class="tag err" title="the source marks it EXPIRED and publishes no date">expired · no date</span>';
      }
      if (d == null) return '—';
      if (ak) return dueAk(d);
      const cls = d < 0 ? 'err' : d <= 7 ? 'err' : d <= 45 ? 'warn' : 'ok';
      return `<span class="tag ${cls}">${d < 0 ? Math.abs(d) + 'd ago' : d + 'd'}</span>`; } },
    { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    // A description, not an identity — the plate beside it is the link.
    { label: 'Make & model', key: 'make', render: (r) => esc([r.make, r.model, r.year].filter(Boolean).join(' ') || '—') },
    { label: 'Document', key: 'doc_type' },
    { label: 'Status', key: 'status',
      render: (r) => (r.status
        ? pill(r.status, ak ? null : /active|valid/i.test(r.status) ? 'ok' : 'warn')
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
        ? (ak ? ` <span class="pill" title="the custody record is ${fmt(ageD)} days old — confirm before ringing">stale</span>`
          : ` <span class="tag warn" title="the custody record is ${fmt(ageD)} days old — confirm before ringing">stale</span>`)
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
    if (ak) return `${esc(dateStr(a.licence_expires))} ${dueAk(n)}`;
    return `${esc(dateStr(a.licence_expires))} <span class="tag ${n < 0 ? 'err' : n <= 45 ? 'warn' : 'ok'}">`
      + `${n < 0 ? Math.abs(n) + 'd ago' : n + 'd'}</span>`;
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
        if (ak) return `${dueAk(n)}${src}${dis}`;
        return `<span class="tag ${n < 0 ? 'err' : n <= 45 ? 'warn' : 'ok'}">`
          + `${n < 0 ? Math.abs(n) + 'd ago' : n + 'd'}</span>${src}${dis}`;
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
            const word = !ak ? null : d.status === 'expired' ? `<span style="color:var(--sem-neg)">${w}</span>`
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
    { label: 'State', key: 'state', render: (p) => (ak ? `<span class="pill">${esc(p.state || '—')}</span>`
      : `<span class="tag ${/suspend|deact/i.test(p.state || '') ? 'warn' : 'ok'}">${esc(p.state || '—')}</span>`)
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
  if (ak) {
    /* Drivers first, then the papers by month, then the vehicle table — the
       order of the question; the vehicle panel is moved, not rebuilt. */
    complianceMonths(root, veh, vt);
    root.append(vp.panel);
    complianceAbsence(root, { drvPage, dPlaceholder, dNoDate, byPerson, withheldWhy, docTypes, ppl });
  }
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
    series.push({ m, label: new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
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

/* ── what is actually still owed, in days ─────────────────────────────────
   Both panels that talk about collection debt counted rows of
   `failed_windows` and called the total "windows outstanding". Measured on
   production 2026-09-02 that total was 111, and it was wrong in four
   independent ways at once:

     14 of the 111 are the same window asked again in a second mode — the
        catch-up and the incremental both fail on 2026-08-30..2026-09-02, and
        both rows were counted.
      7 are past Uber's retention horizon (uber/backfill/egari,
        2024-08-31 → 2025-04-04, "outside retention: … invalid date range").
        The provider cannot serve those days to anybody, ever; they are re-asked
        every Sunday and re-counted every time.
      8 have a `to` LATER than the run's own finished_at — 2026-08-31..2026-09-06
        against a run that finished on 2026-09-01. weekChunks widens to whole
        weeks on purpose (src/util.js:37-55) and the provider answers
        "endDate is too late". Nothing is missing from a future that has not
        happened.
     44 describe ONE cause, a dead Uber web session, over 31 distinct days, at
        1-day, 7-day and 31-day granularity — because each retry re-asks at a
        different chunk size and each attempt appends its own rows.

   Meanwhile the largest real hole on the fleet, 113 days of FMS alerts per
   fleet, is six rows. So the headline over-counted one dead session 44x and
   under-counted the worst outage 19x, and re-sorting the list could not fix it
   because the unit was wrong: a window is a RETRY, not a quantity of missing
   data. The unit here is the distinct (source, fleet, day) — 362 of them, of
   which 226 are the FMS alert hole.

   `from` and `to` are bare ISO days, and they are stepped and compared as
   such — anchored only to walk the calendar, and turned back into ISO days
   before anything is counted. Comparing them as local instants would move
   every boundary by the four hours of the Dubai offset, and the run that
   finished at 19:25 on the 31st would stop owning the 31st.

   The anchor is NOON, not midnight, which is the convention the rest of this
   codebase uses and the one test/timezone.test.mjs enforces: 16:00 in Dubai is
   far enough from both midnights that adding days and reading the UTC date
   back cannot cross one. Midnight happens to be exact here — UTC has no DST
   and the step is exactly 864e5 — but "happens to be exact" is the argument
   every off-by-one day in this product was originally shipped with. */
const dayMs = (d) => new Date(`${d}T12:00:00Z`).getTime();
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
// Every calendar day a window covers, ends included. Bounded because a
// malformed window must not spin the browser on the panel whose whole job is
// to say what is broken.
const daysIn = (from, to, into, key = (d) => d) => {
  const end = dayMs(to);
  for (let t = dayMs(from); t <= end && into.size < 4000; t += 864e5) into.add(key(dayOf(t)));
  return into;
};
// A window nobody will ever be able to fetch again, whatever we do to the
// credentials. Uber's own wording for it is the retention horizon.
const UNSERVABLE = /outside retention/i;
export function collectionDebt(status) {
  const entries = (Array.isArray(status) ? status : []).flatMap((r) => (r.failed_windows || [])
    .map((w) => ({ source: r.source, mode: r.mode, fleet: r.fleet_id, finished_at: r.finished_at, ...w })));
  const unservable = entries.filter((e) => UNSERVABLE.test(String(e.error || '')));
  /* Not a hole: the collector asked for days that did not exist yet. Compared
     as ISO day strings so a run that finished at 19:25 Dubai still owns its own
     last day. */
  const invented = entries.filter((e) => !UNSERVABLE.test(String(e.error || ''))
    && e.finished_at && dayKey(e.to) > dayKey(e.finished_at));
  const set = new Set([...unservable, ...invented]);
  const owed = entries.filter((e) => !set.has(e));
  let duplicates = 0;
  const seen = new Set();
  const by = new Map();
  for (const e of owed) {
    const k = `${e.source}|${e.fleet}|${e.from}|${e.to}`;
    if (seen.has(k)) duplicates++;
    seen.add(k);
    const g = by.get(`${e.source}|${e.fleet}`) || { source: e.source, fleet: e.fleet, days: new Set(), why: new Map() };
    by.set(`${e.source}|${e.fleet}`, g);
    g.why.set(String(e.error || ''), (g.why.get(String(e.error || '')) || 0) + 1);
    daysIn(e.from, e.to, g.days);
  }
  const groups = [...by.values()].map((g) => {
    const days = [...g.days].sort();
    return { source: g.source, fleet: g.fleet, days: days.length, from: days[0], to: days[days.length - 1],
      error: [...g.why.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '' };
  }).sort((a, b) => b.days - a.days);
  const lost = new Set();
  for (const e of unservable) daysIn(e.from, e.to, lost, (d) => `${e.source}|${e.fleet}|${d}`);
  return { entries: entries.length,
    days: groups.reduce((s, g) => s + g.days, 0),
    groups,
    duplicates,
    invented: invented.length,
    unservable: unservable.length,
    unservableDays: lost.size,
    unservableFrom: unservable.map((e) => e.from).sort()[0] || null,
    unservableTo: unservable.map((e) => e.to).sort().pop() || null };
}
/* "FMS telematics · Egari" — the fleet is half the identity of a hole. The live
   sentence printed "FMS telematics 14 Aug 2026 → 31 Aug 2026" twice in a row
   and read as a rendering bug; they are two different fleets.

   `uber_fleet` is a collector /api/status reports; SOURCE_LABEL in ui.js had no
   entry for it, so sourceLabel() fell through to the database key and this
   sentence printed "uber_fleet · Ecosine" at a reader. It now sits in ui.js
   beside the other seven, so the #sources tables pick it up too. */
export const feedLabel = (source, fleet) => sourceLabel(source)
  + (fleet ? ` · ${sourceLabel(fleet)}` : '');

V.sources = async (root) => {
  /* Under the page contract (plan §4 #sources): the verdict as the 00
     statement — its "need attention" figure not repeated as a tile (ruling
     7) — with what failed, the days still owed, the rows on record and the
     stalest scheduled feed; then why the windows were lost and when, per
     provider; the collector-health and coverage tables unchanged but for
     their status words (outline chips; red only for an error, with its "!");
     when each feed last wrote and the rows on record by source; the windows
     that did not land (unfolded — folding them is the operator's call) with
     the pre-built summaries after them; the coordinates and the field census
     (with what each field is stored as); a † band. */
  const ak = contract();
  const AKB = ak ? glanceBand(root, null) : null;
  const vsHost = ak ? AKB.vHost : el('div');
  if (!ak) root.append(vsHost);
  /* Guarded like every other long view. This one was not, and it is the
     longest: five panels, six fetches and a nested draw. An abandoned render
     goes on writing into panels the reader has already left — which is how the
     browser smoke, navigating a hundred routes in one context, caught #sources
     showing "Loading…" twenty seconds after it had been asked for, while the
     same page opened on its own resolves in under a second every time.
     See the comment on currentGen() in data.js for the whole hazard. */
  const gen = currentGen();
  /* "partial" does NOT promise that rows were written.
     ─────────────────────────────────────────────────────────────────────
     This caption said '"partial" means the run wrote rows AND left windows
     unfetched' — and on production 2026-09-02 two of the fifteen partials had
     written nothing at all: uber/catchup on both fleets, rows=0, 44 of 44
     chunks failed, 74 of those 88 windows saying the web session is no longer
     signed in. A caption that guarantees rows painted the total death of the
     supplier session as a run that mostly worked. Say what the status
     actually means, and count the blank ones separately.

     And name the status, not a colour. This (and the verdict below) said a
     dead source wore "the same amber" as a working one. The Status column
     draws every non-ok run as the same `tag bad`, which was crimson in the
     old skin and is a solid negative dot in the Arkiv one, where no amber
     exists at all (UI-REDESIGN-PLAN §1, ruling 1). The word "partial" is
     what the two rows share under either skin. */
  const st = panel('Collector health',
    'Last run per source. "partial" means the run left windows unfetched — usually beside rows it did '
    + 'write, which is how a 299-day hole in the Uber trip history survived for months behind a run '
    + 'that said ok. It does not promise rows were written: read the Rows column, because a partial '
    + 'that wrote none is a dead source wearing the same "partial" as a run that mostly worked.');
  root.append(st.panel);
  const cv = panel('Data coverage',
    'What has actually landed — and, for each dated source, how many days of the window it covered. '
    + 'A row count between two dates says nothing about the days in between.');
  root.append(cv.panel);
  /* The background work, made visible. Four pages read precomputed aggregates
     instead of grouping the whole trip history on every request — which is only
     an acceptable trade while the rollups are actually running. A stale number
     served instantly is worse than a slow one, because nothing about it looks
     wrong, so the age of each is on the page. */
  const ru = panel('Pre-built summaries',
    'Trend, Forecast and Retention read these rather than aggregating every trip on each load. '
    + 'Rebuilt after every collection and every fifteen minutes.');
  root.append(ru.panel);
  /* The coverage panel says how long it expects to be a skeleton.
     /api/coverage groups the entire trip history with no window at all — its
     own warmer comment calls it a twenty-second query and names it as the
     cause of a 504 on this page — and eleven seconds of an anonymous grey bar
     is indistinguishable from a panel that will never fill. */
  const whyP = ak ? panel('Why the windows were lost', 'Every refused window, by what the provider said — and by provider', 'src-why') : null;
  const whenP = ak ? panel('When each provider lost a window', 'Refused windows by the month they start in, one plot per provider on one ruler', 'src-when') : null;
  if (ak) { st.panel.before(whyP.panel, whenP.panel); loading(whyP.body); loading(whenP.body); }
  [st.body, ru.body].forEach((h) => loading(h));
  loading(cv.body, 'Reading the whole record — every trip, every alert, every fix, with no date '
    + 'window at all. This is the slowest question the product asks and takes about ten seconds.');
  // This page hides the global range filter, so the coverage question is asked
  // over the full observed history rather than over an invisible window.
  // The Dubai day, not the UTC one — see api/public/tz.js.
  const [from, to] = ['2000-01-01', dubaiDay()];
  const [status, coverage, rollups, cacheStats] = await Promise.all([
    api('/api/status'), api('/api/coverage'), api('/api/rollups').catch(() => []),
    api('/api/cache-stats').catch(() => null)]);
  if (!alive(gen)) return;

  /* Fields read off /api/status on production: one row per (source, fleet,
     mode) with status, rows_written, finished_at, error, chunks_failed. The
     question this page is open for is which collector has stopped — a source
     that says "ok" and wrote nothing is the failure the whole page exists to
     surface, and "partial" is how a 299-day Uber hole survived for months. */
  {
    const rows = Array.isArray(status) ? status : [];
    const bad = rows.filter((r) => r.status === 'error' || r.error);
    const partial = rows.filter((r) => r.status === 'partial' || (+r.chunks_failed || 0) > 0);
    const quietOk = rows.filter((r) => r.status === 'ok' && !(+r.rows_written));
    /* The partials that wrote NOTHING. Two of the fifteen on production
       2026-09-02 — uber/catchup on each fleet, rows=0, 44 of 44 chunks failed
       — and the claim above called all fifteen runs that "wrote rows". */
    const blank = partial.filter((r) => !(+r.rows_written));
    /* The stalest SCHEDULED source. The operator ledger has no schedule to be
       behind — see its cadence — and being the oldest row on the table is its
       normal resting state, so it won this line permanently and named a
       non-fault as the headline age. It gets its own sentence below instead. */
    const unscheduled = rows.filter((r) => r.cadence && r.cadence.scheduled === false);
    const oldest = rows
      .filter((r) => r.finished_at && !(r.cadence && r.cadence.scheduled === false))
      .sort((a, b) => new Date(a.finished_at) - new Date(b.finished_at))[0];
    const ageH = oldest ? Math.round((Date.now() - new Date(oldest.finished_at)) / 36e5) : null;
    verdict(vsHost, {
      claim: bad.length
        ? `${countOf(bad.length, 'collector')} failed on ${bad.length === 1 ? 'its' : 'their'} last run`
        : partial.length
          ? `${countOf(partial.length, 'run')} left windows unfetched`
            + (blank.length ? `, ${fmt(blank.length)} of them writing nothing at all` : '')
          : quietOk.length
            ? `${countOf(quietOk.length, 'collector')} reported success and wrote nothing`
            : `All ${fmt(rows.length)} collectors last ran clean`,
      figure: fmt(bad.length + partial.length + quietOk.length),
      unit: 'need attention',
      tone: bad.length ? 'bad' : (partial.length || quietOk.length) ? 'warn' : null,
      meta: `${fmt(rows.length)} runs on record`,
      sub: (ageH != null
        ? `The stalest source last finished ${fmt(ageH)} h ago${oldest?.source ? ` (${sourceLabel(oldest.source)})` : ''}. `
        : '')
        + 'A "partial" run is one that left windows unfetched. Most also wrote rows — which is how a '
        + '299-day hole in the Uber trip history survived for months behind a run that said ok — but '
        + (blank.length
          ? `${fmt(blank.length)} of these wrote nothing whatever: every window refused, which is a dead `
            + 'source wearing the same "partial" as a run that mostly worked.'
          : 'a partial that wrote nothing whatever is a dead source, not a run that mostly worked.')
        + (unscheduled.length
          ? ` ${unscheduled.map((r) => `${sourceLabel(r.source)}: ${r.silence?.sentence || 'nothing schedules it'}`).join(' ')}`
          : ''),
      recommend: bad.length || partial.length
        ? 'Collection gaps shows which DAYS each source actually covered, which a row count between '
          + 'two dates cannot.'
        : null,
    });
    if (ak) sourcesGlance(AKB, { rows, bad, partial, quietOk, oldest, ageH, coverage, status });
    answer(root, 'sources', { rows, bad, partial, quietOk, blank, oldest, ageH, debt: collectionDebt(status) });
  }
  if (ak) sourcesWhy(whyP.body, whenP.body, status);

  ru.body.innerHTML = '';
  if (!rollups.length) {
    ru.body.append(note('No rollup has run yet. The pages that read them fall back to computing '
      + 'the same aggregate live — correct, but slow, until the next rebuild.'));
  } else {
    ru.body.append(tableFrom(rollups, [
      { label: 'Rollup', key: 'name' },
      { label: 'Status', key: 'status',
        render: (r) => (ak ? srcState(r.status) : `<span class="tag ${r.status === 'ok' ? 'ok' : 'bad'}">${esc(r.status || '—')}</span>`) },
      /* Age, not a timestamp. "18 minutes ago" answers the question a reader
         actually has; a timestamp makes them do the subtraction. */
      { label: 'Age', key: 'age_min', num: true,
        render: (r) => (r.age_min == null ? '—'
          : r.age_min < 60 ? `${fmt(r.age_min)} min ago`
            : `${fmt(Math.round(r.age_min / 60))} h ago`) },
      { label: 'Rows', key: 'rows_written', num: true },
      { label: 'Took', key: 'duration_ms', num: true,
        render: (r) => (r.duration_ms == null ? '—' : `${fmt(Math.round(r.duration_ms / 100) / 10, 1)}s`) },
      /* With the year. The rollup that covers 369 days printed
         "Aug 21 → Aug 25", two dates a year apart rendered identically, on the
         row whose whole job is to say how far back it reaches. */
      { label: 'Covers', key: 'covers_from',
        render: (r) => (r.covers_from
          ? `${dateStr(r.covers_from)} → ${dateStr(r.covers_to)}`
            + (r.covers_days != null ? `<span class="dim"> · ${fmt(r.covers_days)}d</span>` : '')
          : '—') },
    ], { compact: true, sortable: true, sortId: 'rollups' }));
    /* Read responses are also cached against the same data version, so a page
       opened twice runs its aggregates once. Shown here because a cache nobody
       can see the hit rate of is one nobody can tell has stopped working — the
       symptom being pages that are merely slow again, which reads as the
       database having a bad day. */
    if (cacheStats) {
      const served = cacheStats.hit + (cacheStats.stale || 0);
      const total = served + cacheStats.miss;
      /* `skip` is outside the denominator, so "346 of 1,412 (25%)" was a share
         of the requests that were ELIGIBLE, printed as a share of the requests.
         245 more were never eligible at all — a realtime feed is never cached —
         and leaving them out of both halves made the cache look worse than it
         is while hiding a fifth of the traffic. */
      const skip = cacheStats.skip || 0;
      ru.body.append(el('p', 'cap',
        `Response cache: ${fmt(served)} of ${fmt(total)} cacheable requests answered without re-running `
        + `the query${total ? ` (${Math.round((served / total) * 100)}%)` : ''}`
        + (skip ? `; ${fmt(skip)} more were never eligible — a realtime feed must not be served from a cache` : '')
        + '. '
        + (cacheStats.version
          ? `Keyed to ${esc(String(cacheStats.version))}, so a new collection invalidates everything at `
            + 'once rather than on a timer. ' : '')
        + `${fmt(cacheStats.entries)} entries`
        + `${cacheStats.bytes != null ? ` (${fmt(Math.round(cacheStats.bytes / 1048576))} of `
          + `${fmt(Math.round(cacheStats.bytes_cap / 1048576))} MB)` : ''} held. `
        + `${fmt(cacheStats.stale || 0)} were served from the previous collection while the `
        + 'new one was computed behind the reader — so a page never waits for a refresh, and is '
        + 'at most one collection cycle behind. Nothing is cached on a timer.'));
    }
    const stale = rollups.filter((r) => r.age_min != null && r.age_min > 45);
    const broken = rollups.filter((r) => r.status !== 'ok');
    if (broken.length) {
      ru.body.append(note(`${broken.map((r) => r.name).join(', ')} failed: `
        + `${esc(broken[0].error || 'no reason recorded')}. Those pages are computing live instead.`, 'err'));
    } else if (stale.length) {
      ru.body.append(note(`${stale.map((r) => r.name).join(', ')} has not rebuilt in over 45 minutes, `
        + 'which is longer than the fifteen-minute schedule allows. The collector may not be running.', 'warn'));
    }
  }
  st.body.innerHTML = '';
  const TAG = { ok: 'ok', partial: 'warn', error: 'bad' };
  st.body.append(tableFrom(status, [
    { label: 'Source', key: 'source', render: (r) => esc(sourceLabel(r.source)) },
    /* The two fleets are separate businesses with separate credentials on the
       same providers, and each writes its own run. Without this column two
       rows read as a duplicate of one source rather than as one fleet
       collecting and the other not. */
    { label: 'Fleet', key: 'fleet_id',
      absent: 'these runs predate per-fleet collection and cover the whole account',
      render: (r) => (r.fleet_id ? sourceLabel(r.fleet_id) : '—') },
    { label: 'Mode', key: 'mode' },
    { label: 'Status', key: 'status', render: (r) => (ak ? srcState(r.status) : `<span class="tag ${TAG[r.status] || 'bad'}">${esc(r.status || '—')}</span>`) },
    // With separators, on a screen where the table below it has them.
    { label: 'Rows', key: 'rows_written', num: true, render: (r) => fmt(r.rows_written) },
    { label: 'Windows', key: 'chunks_total', num: true, render: (r) => (r.chunks_total == null ? '—'
      : `${fmt(r.chunks_total - (r.chunks_failed || 0))} of ${fmt(r.chunks_total)}`) },
    { label: 'Last run', key: 'finished_at', render: (r) => (r.finished_at ? dtStr(r.finished_at) : '—') },
    /* The whole error, on hover. Truncated at 90 characters, a two-part
       failure — "COMPANIES_NOT_ALLOWED: the company is not…" — lost the half
       that says what to do about it, on the one page whose subject is why a
       collector is failing. */
    /* "healthy" is a verdict about a source that has a schedule to keep. The
       operator ledger has none — nothing schedules an import — so its row wore
       a green word for being 218 hours old beside incrementals fourteen
       minutes old. /api/status now carries the source's own declaration; where
       there is one, print what its silence MEANS instead of a verdict it
       cannot earn. See src/sources/ledger.js. */
    { label: 'Detail', key: 'error', render: (r) => (r.error
      ? `<span class="note err" title="${esc(String(r.error))}">${esc(String(r.error).slice(0, 90))}${
        String(r.error).length > 90 ? '…' : ''}</span>`
      : r.chunks_failed
        ? `<span class="note warn">${countOf(r.chunks_failed, 'window')} did not land — see below</span>`
        : r.cadence && r.cadence.scheduled === false
          ? `<span class="note" title="${esc(String(r.cadence.note || ''))}">${
            esc(r.silence?.sentence || 'nothing schedules this source')}</span>`
          : ak ? '<span class="dim">healthy</span>' : '<span class="note ok">healthy</span>') },
  ], { sortable: true, sortId: 'status' }));
  /* The dates of the windows that failed. Without them a gap is visible but not
     fixable — you can see the hole and not know what to re-fetch. */
  const holes = status.flatMap((r) => (r.failed_windows || [])
    .map((w) => ({ source: r.source, mode: r.mode, fleet: r.fleet_id, finished_at: r.finished_at, ...w })));
  if (holes.length) {
    const debt = collectionDebt(status);
    const hp = panel('Windows that did not land',
      'Each of these is one ASK that was refused, not one hole. The same days appear here several times '
      + 'over — a catch-up and an incremental refused on the same dates, and every retry re-asking at a '
      + 'different chunk size. The count that matters is the distinct days, under the table.');
    /* What this row is worth chasing FOR. Two of the three answers here mean
       "do not bother": a range past the provider's retention will refuse for
       ever, and a range ending after the run itself was never real. */
    const standing = (h) => (ak ? srcStanding(h) : UNSERVABLE.test(String(h.error || ''))
      ? '<span class="tag bad" title="past the provider\u2019s retention horizon — it cannot serve these days to anybody, and every backfill re-asks and is refused again">gone for good</span>'
      : h.finished_at && dayKey(h.to) > dayKey(h.finished_at)
        ? '<span class="ent-off" title="the window runs past the moment the run finished — weekChunks widens to whole weeks on purpose, so this is a future that had not happened, not a hole">not yet due</span>'
        : '<span class="tag warn" title="still owed — this one is worth re-running">outstanding</span>');
    hp.body.append(tableFrom(holes, [
      { label: 'Source', key: 'source', render: (r) => sourceLabel(r.source) },
      /* The fleet, on the table as well as in the sentence. Ecosine and Egari
         fail the same window separately and the two rows were identical. */
      { label: 'Fleet', key: 'fleet',
        absent: 'these runs cover the whole account rather than one fleet',
        render: (r) => (r.fleet ? sourceLabel(r.fleet) : '—') },
      { label: 'Standing', key: '_st', render: standing },
      { label: 'Mode', key: 'mode' },
      { label: 'From', key: 'from', render: (r) => dateStr(r.from) },
      { label: 'To', key: 'to', render: (r) => dateStr(r.to) },
      { label: 'What came back', key: 'error',
        render: (h) => `<span class="wrap" title="${esc(String(h.error))}">${esc(String(h.error).slice(0, 140))}${
          String(h.error).length > 140 ? '…' : ''}</span>` },
    ], { sortable: true, sortId: 'holes' }));
    /* The arithmetic between the two numbers, said out loud. 111 rows, 362
       days: neither is the other's total and the page used to print only the
       111 under the word "outstanding". */
    hp.body.append(el('p', 'cap',
      `${countOf(holes.length, 'refusal')} on record, describing ${countOf(debt.days, 'day')} still owed`
      + (debt.duplicates ? `. ${countOf(debt.duplicates, 'row')} here ${plural(debt.duplicates, 'is', 'are')} the `
        + 'same window asked again in another mode' : '')
      + (debt.unservable ? `, ${countOf(debt.unservable, 'row')} cannot be served again at any point in `
        + 'the future' : '')
      + (debt.invented ? `, and ${countOf(debt.invented, 'row')} end after the run that asked for them had `
        + 'already finished' : '')
      + '.'));
    const fix = el('div', 'note');
    fix.innerHTML = 'Re-run a backfill from <a class="lnk" href="' + href('settings') + '">Settings</a> to '
      + 'attempt these again. If the same window keeps failing, the reason in this table is the thing to '
      + 'fix — usually a credential, or a range past the provider’s retention.';
    hp.body.append(fix);
    root.append(hp.panel);
  }
  /* The plan's order: the windows owed before the pre-built summaries. */
  if (ak) root.append(ru.panel);
  cv.body.innerHTML = '';
  /* "Rows / From / Latest" reads as an unbroken span. Every hole between those
     two dates — the exact failure mode the rest of this codebase is written
     around — was invisible: a source that collected 56 days of a year was
     presented as having covered it. The calendar endpoint that answers this
     correctly already existed and was not called from here. */
  const cal = await api(`/api/coverage/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
    .catch(() => ({ sources: [] }));
  if (!alive(gen)) return;
  const byCal = Object.fromEntries((cal.sources || []).map((s2) => [s2.source, s2]));
  const cov = [
    ...(coverage.trips || []).map((r) => ({ what: `trips · ${sourceLabel(r.platform)}`, src: r.platform,
      n: r.n, from: r.from_ts, to: r.to_ts })),
    /* The EARNINGS dataset, on a product where money exists only in the payout
       tables. /api/coverage returns it — uber 42,841 rows worth AED 2,096,301,
       yango 568 worth AED 11,750 — and this table, which inventories what has
       landed, left it out entirely. */
    /* from_day/to_day are what this query actually returns — it reads
       driver_payout_day, whose column is `day`. Reading from_ts/first_period
       left both of these rows with no dates at all, on the two rows about the
       money. */
    /* The LATEST day that has happened, not the latest row stored.
       ─────────────────────────────────────────────────────────────────────
       A payout period runs to the following Sunday, so driver_payout_day
       legitimately holds rows for days ahead of today — production 2026-09-02
       held four, and this cell printed "6 Sep 2026" as the end of the record
       on the page whose subject is what is missing from it. The endpoint now
       returns to_day_settled and accrual_days; the accrual is real money and
       is named rather than dropped. */
    ...(coverage.earnings || []).map((r) => ({ what: `earnings · ${sourceLabel(r.platform || r.source)}`,
      key: `earnings:${r.platform || r.source}`, src: null, n: r.n,
      from: r.from_day || r.from_ts || r.first_period,
      to: r.to_day_settled || r.to_day || r.to_ts || r.last_period,
      accrual_days: r.accrual_days || 0,
      accrual_to: r.accrual_days ? r.to_day : null,
      value: r.earnings ?? r.amount ?? r.total ?? null })),
    /* from_ts on all three now. The endpoint selected only a LAST timestamp
       for these, so seven of the eleven rows on a table headed "what has
       actually landed" had no start date at all — including the telemetry
       feed, which is the longest record the product holds. */
    /* `key` is the machine name the calendar is keyed on; `what` is what the
       reader sees. They were the same string once and it matched two rows of
       nine — sourceLabel() renders 'cabman' as 'CABMAN', so every telemetry
       row failed to join and kept reporting itself as undated. */
    /* `collected_from` — min(polled_at), when WE started asking — not the
       oldest fix we hold. A dormant tracker's last fix is from April 2024 on
       this fleet, so `from_ts` printed 2024 in the From column beside "6 of 6
       days collected" in the next one: two clocks under one heading, saying
       different things about the same feed. */
    ...(coverage.telemetry || []).map((r) => ({ what: `telemetry · ${sourceLabel(r.source)}`,
      key: `telemetry:${r.source}`, src: null, n: r.n,
      from: r.collected_from || r.from_ts, to: r.last_poll })),
    ...(coverage.alerts || []).map((r) => ({ what: 'safety alerts', key: 'alerts',
      src: null, n: r.n, from: r.from_ts, to: r.latest })),
    ...(coverage.ledger || []).map((r) => ({ what: 'ledger entries', key: 'ledger',
      src: null, n: r.n, from: r.from_ts, to: r.latest })),
    /* Trips are keyed by platform in source_day_coverage; everything else has
       its continuity computed by /api/coverage under the label this table
       already prints, so the join is on what the reader sees. Nine of the
       eleven rows here used to say "not a dated source" about feeds that are
       dated — including telemetry, the longest record the product holds. */
  ].map((r) => ({ ...r, cal: (r.src ? byCal[r.src] : null)
    || (coverage.dataset_calendar || {})[r.key] || null }));
  const anyValue = cov.some((r) => r.value != null);
  const priced = cov.filter((r) => r.value != null).map((r) => r.what);
  cv.body.append(tableFrom(cov, [
    { label: 'Dataset', key: 'what' },
    { label: 'Rows', key: 'n', num: true, render: (r) => fmt(r.n) },
    ...(anyValue ? [{ label: 'Value', key: 'value', num: true,
      render: (r) => (r.value == null
        ? '<span class="ent-off" title="this dataset carries no money">—</span>'
        : money(r.value)) }] : []),
    { label: 'From', key: 'from', render: (r) => dateStr(r.from) },
    /* The accrual, said beside the date rather than folded into it. A payout
       period that has not closed carries days ahead of today; printing the
       last of them as "Latest" claimed a record that runs into next week. */
    { label: 'Latest', key: 'to',
      render: (r) => (r.to
        ? dtStr(r.to) + (r.accrual_days
          ? `<span class="dim" title="a payout period that has not closed yet — the money is accrued, not collected on those days">`
            + ` + ${fmt(r.accrual_days)} accrued to ${esc(dateStr(r.accrual_to))}</span>`
          : '')
        : '—') },
    { label: 'Days collected', key: '_d', render: (r) => (r.cal
      ? `${fmt(r.cal.days_with_data)} of ${fmt(r.cal.days_with_data + r.cal.missing_days)}`
      : '<span class="ent-off" title="this dataset has no per-day calendar behind it">not a dated source</span>') },
    /* The link carries the range and the anchor. It was a bare `#coverage`,
       which opens on the default thirty days — a page that then reports
       "MISSING DAYS 1" and denies the 152-day gap the link was named after. */
    /* An event-driven dataset has no missing days. Safety alerts happen when
       something happens and the ledger arrives when somebody imports one —
       neither promises a row every day, so counting the quiet ones as gaps
       describes a calm fortnight as a collection failure. */
    { label: 'Missing', key: '_m', render: (r) => (!r.cal ? '—'
      : r.cal.event_driven
        ? '<span class="ent-off" title="this dataset records events, not a daily feed — a day with nothing on it is a quiet day, not a gap">not a daily feed</span>'
        : r.cal.missing_days
        /* The anchor rides in the QUERY, not as a second '#'.
           ─────────────────────────────────────────────────────────────────
           This built `#coverage?days=365#src-fms`, and parseHash splits the
           hash on its first '?' and hands the rest to URLSearchParams — so
           `days` came out as the string "365#src-fms", failed the
           [7,30,90,180,365] check, and fell back to the default. The link
           promised the whole record and delivered thirty days, silently, on
           the page whose subject is what is missing from the record. One hash,
           one query, and `days` parses. */
        ? `<a class="lnk" href="${href('coverage', null, null, { days: 365, at: `src-${r.src}` })}">`
          + `${countOf(r.cal.missing_days, 'day')}</a>`
        : pill('none', ak ? null : 'ok')) },
    { label: 'Largest gap', key: '_g', render: (r) => {
      if (r.cal?.event_driven) {
        return '<span class="ent-off" title="this dataset records events, not a daily feed">—</span>';
      }
      const g = r.cal && r.cal.gaps && r.cal.gaps[0];
      return g ? `${dateStr(g.from)} → ${dateStr(g.to)} <small class="dim">${g.days}d</small>`
        : (r.cal ? '<span class="ent-off">none</span>' : '—');
    } },
  ], { sortable: true, sortId: 'covrows' }));
  /* Which of these datasets money can even be asked about. Nine of the eleven
     carry none — telemetry fixes, harsh-braking events, a document register —
     and each printed a dash with a per-cell tooltip nobody hovers, so the
     column read as nine gaps in a table about coverage. `absent` cannot help
     here because two rows DO carry money; the sentence goes under the table
     where the reader already is. */
  if (anyValue && priced.length < cov.length) {
    cv.body.append(el('p', 'cap',
      `Value is empty on ${fmt(cov.length - priced.length)} of these ${countOf(cov.length, 'row')}: `
      + `only ${priced.map((x) => esc(String(x))).join(' and ')} `
      + `${priced.length === 1 ? 'carries' : 'carry'} a money value at all. The `
      + `${cov.length - priced.length === 1 ? 'other one records' : 'others record'} movement, events `
      + 'or documents, so a dash there is what those feeds are, not something missing from them.'));
  }
  /* The footnote has to agree with the column above it.
     ───────────────────────────────────────────────────────────────────────
     Two faults in one line. It counted every row with missing_days, including
     the event-driven ones the Missing column had just labelled "not a daily
     feed" — so the alerts row, 73 missing days on a dataset where a quiet day
     is not a gap, was named as a hole four cells below the sentence saying it
     was not one. And it printed sourceLabel(r.src) on rows whose `src` is
     null: alerts, ledger and telemetry all carry their calendar under `key`,
     not under a platform, and sourceLabel(null) returns '—'. The live footnote
     read "— is missing 73 days". The row already carries the name the reader
     saw in the first column; use that. */
  if (ak) sourcesFeeds(cv.panel, status, coverage);
  const holed = cov.filter((r) => r.cal && r.cal.missing_days && !r.cal.event_driven);
  if (holed.length) {
    const h = el('div', 'note');
    h.innerHTML = holed.map((r) => `${esc(r.what || sourceLabel(r.src))} is missing `
      + `${countOf(r.cal.missing_days, 'day')}`).join(', ')
      + '. A row count between two dates says nothing about what is in between — '
      + `<a class="lnk" href="${href('coverage', null, null, { days: 365 })}">Collection gaps</a> draws it `
      + 'over the whole record.';
    cv.body.append(h);
  }

  /* ── which of those rows carry a coordinate ──────────────────────────────
     The demand map keys its areas off a parsed pickup ADDRESS — split on
     ' - ' — which is why a fifth of pickups belong to no area and why the
     busiest area on the page can come out as the airport against itself. The
     honest fix is geometry, and geometry is only available for the rows that
     shipped with it.

     So this says which those are, per feed, instead of leaving it to be
     rediscovered. Uber and Yango send text addresses and always will; FMS and
     the hotel channel send coordinates. The row that is genuinely open is
     timeline:uber — driver_timeline_event has lat and lon columns and nothing
     in this product has ever read them, so whether Uber populates them for
     this organisation is a question only production can answer. It is on the
     page rather than in somebody's notes so that the answer is visible on the
     day it changes. */
  if (Array.isArray(coverage.geo) && coverage.geo.length) {
    const geo = coverage.geo.filter((g) => g.n > 0);
    if (geo.length) {
      const gp = panel('Coordinates on the record',
        'Areas on the demand map are parsed out of address text. These are the feeds that '
        + 'could be mapped by geometry instead.');
      root.append(gp.panel);
      const pct = (v) => (v >= 95 ? 'ok' : v > 0 ? 'warn' : 'ent-off');
      gp.body.append(tableFrom(geo.map((g) => ({ ...g,
        feed: g.dataset.replace(':', ' · ') })), [
        { label: 'Feed', key: 'feed' },
        { label: 'Rows', key: 'n', num: true, render: (r) => fmt(r.n) },
        { label: 'With a start coordinate', key: 'pickup_pct', num: true,
          render: (r) => `<span class="${pct(r.pickup_pct)}">${r.pickup_pct}%</span>`
            + `<span class="dim"> ${fmt(r.with_pickup)}</span>` },
        { label: 'With an end coordinate', key: 'dropoff_pct', num: true,
          render: (r) => `<span class="${pct(r.dropoff_pct)}">${r.dropoff_pct}%</span>`
            + `<span class="dim"> ${fmt(r.with_dropoff)}</span>` },
      ], { sortable: true, sortId: 'geocov' }));
      /* De-duplicated under the contract: timeline:uber and trip:uber both
         name Uber, and the sentence read "uber and bolt and uber" (plan §4
         #sources). The old skin's words are held by the golden. */
      const none = geo.filter((g) => g.pickup_pct === 0);
      const noneNames = ak ? [...new Set(none.map((g) => sourceLabel(g.dataset.split(':')[1] || g.dataset)))]
        : none.map((g) => g.dataset.split(':')[1] || g.dataset);
      gp.body.append(el('p', 'cap', none.length
        ? `${noneNames.map((x) => esc(x)).join(' and ')} `
          + `${noneNames.length === 1 ? 'sends' : 'send'} addresses as text and no coordinate, so `
          + `${noneNames.length === 1 ? 'its' : 'their'} pickups can only ever be grouped by parsing `
          + 'the address. That parse is where the demand map\u2019s missing areas come from.'
        : 'Every feed on the record carries a coordinate, so the demand map can be keyed off '
          + 'geometry rather than parsed address text.'));
    }
  }

  /* What each provider actually sends, versus what we keep. Every collector
     stores the original record in `raw`; this reads it back, so "does Uber
     segregate business trips?" is answerable from the dashboard instead of by
     hand-querying the database. It is the difference between knowing what a
     source gives us and guessing from the columns we happened to map. */
  const rawP = panel('What each source actually sends',
    'Fields present in the provider\'s original record, how often they are filled, and whether we already keep them as a column. A field with few distinct values is a dimension worth charting; a wide one is an identifier or free text.');
  root.append(rawP.panel);
  /* This panel OWNS its window.
     ───────────────────────────────────────────────────────────────────────
     It used q(), which injects the global range — and this page hides the
     range control, so the caption "over the selected date range" pointed at a
     select nobody could see. Arriving here from a 365-day page asked for a
     year of raw records and arriving from the default asked for thirty days:
     a 21x change of scope with no control and no statement of which one you
     got. The dates it actually used are printed underneath. */
  const rawBar = el('div', 'toolbar');
  rawBar.innerHTML = `<select id="rawSrc" class="btn">
      <option value="uber">Uber trips</option><option value="fms">FMS trips</option>
      <option value="hotel">Hotel trips</option><option value="yango">Yango trips</option>
      <option value="bolt">Bolt trips</option><option value="">All platforms</option>
    </select>
    <label class="cap" for="rawWin">over</label>
    <select id="rawWin" class="btn">
      <option value="30">the last 30 days</option>
      <option value="90">the last 90 days</option>
      <option value="365" selected>the last 12 months</option>
      <option value="0">the whole record</option>
    </select>`;
  rawP.body.append(rawBar);
  const rawHost = el('div'); rawP.body.append(rawHost);
  const drawRaw = async (platform, days) => {
    loading(rawHost);
    /* The field inventory over twelve months is the heaviest read on this
       page. Said out loud after a second, so a slow answer looks like a slow
       answer rather than a broken panel. Cleared by every path below. */
    /* This is where the pattern started — a hand-rolled deferred message that
       swapped the skeleton's innerHTML after 1.2s. It set `.skel` without
       `.says`, so the sentence went into a 13px shimmer bar and no reader has
       ever seen it. loading(host, message) does the same thing with the
       styling, and every slow panel now behaves identically. */
    loading(rawHost, 'Reading the field inventory — this one is a scan over every stored record '
      + 'in the window, so it is the slowest panel here.');
    const to = dubaiDay();
    const from = +days ? dubaiDay(new Date(Date.now() - (+days - 1) * 864e5)) : '2000-01-01';
    try {
      const qs = new URLSearchParams({ from, to, ...(platform ? { platform } : {}) });
      const d = await api(`/api/schema/raw-fields?${qs}`);
      if (!alive(gen)) return;
      rawHost.innerHTML = '';
      if (!d.fields?.length) {
        rawHost.append(note(`No stored record from ${sourceLabel(platform) || 'any platform'} between `
          + `${dateStr(from)} and ${dateStr(to)}. That is a statement about this window, not about the `
          + 'source — widen it, or check Collector health above.'));
        return;
      }
      rawHost.append(tableFrom(d.fields, [
        { label: 'Field', key: 'key' },
        { label: 'Filled', key: 'fill_pct', num: true, render: (r) => pct(r.fill_pct) },
        { label: 'Distinct values', key: 'distinct_values', num: true, render: (r) => fmt(r.distinct_values) },
        { label: 'Kept as a column', key: 'already_a_column', render: (r) => (r.already_a_column
          ? pill('yes', ak ? null : 'ok') : pill('raw only', ak ? null : 'warn')) },
        /* What the collector stores it as — the payload's mapped_to, fetched
           and never shown, while the caption below apologised that matching
           by name can miss a renamed column. */
        ...(ak && d.fields.some((f) => f.mapped_to) ? [{ label: 'Stored as', key: 'mapped_to',
          render: (r) => (r.mapped_to ? `<code>${esc(String(r.mapped_to))}</code>` : '<span class="ent-off">not stored</span>') }] : []),
        { label: 'Examples', key: '_e', render: (r) => esc((r.examples || []).slice(0, 3).join(' · ')) },
      ], { sortable: true, sortId: 'rawf' }));
      const unkept = d.fields.filter((f) => !f.already_a_column).length;
      rawHost.append(el('p', 'cap',
        `${fmt(d.rows_with_raw)} stored records between ${dateStr(from)} and ${dateStr(to)}, `
        + `${fmt(d.sampled)} sampled. ${fmt(unkept)} of ${fmt(d.fields.length)} fields are marked "raw `
        + 'only": they arrive from the provider and are not promoted to a column. Matching is by '
        + 'normalised name, so a field the collector stores under a different name — "Trip request '
        + 'time" against `requested_at` — can be listed here and already be kept.'));
    } catch (e) {
      if (!alive(gen)) return;
      rawHost.innerHTML = '';
      rawHost.append(note(`Could not read the field inventory: ${e.message}`));
    }
  };
  const rawWin = () => rawBar.querySelector('#rawWin').value;
  if (ak) sourcesAbsence(root, status, coverage);
  await drawRaw('uber', rawWin());
  rawBar.querySelector('#rawSrc').onchange = (e) => drawRaw(e.target.value, rawWin());
  rawBar.querySelector('#rawWin').onchange = () => drawRaw(rawBar.querySelector('#rawSrc').value, rawWin());
};

/* ── #sources under the page contract ────────────────────────────────────── */
/* A run's status as a word: an error in the negative colour with its "!"
   (it says worse), a partial an ink outline chip, ok plain grey. */
const srcState = (st) => (st === 'error' ? pill('error', 'bad')
  : st === 'ok' ? '<span class="dim">ok</span>' : pill(st || '—'));
const srcStanding = (h) => (UNSERVABLE.test(String(h.error || ''))
  ? '<span class="pill" title="past the provider\u2019s retention horizon — it cannot serve these days to anybody, and every backfill re-asks and is refused again">gone for good</span>'
  : h.finished_at && dayKey(h.to) > dayKey(h.finished_at)
    ? '<span class="ent-off" title="the window runs past the moment the run finished — weekChunks widens to whole weeks on purpose, so this is a future that had not happened, not a hole">not yet due</span>'
    : '<span class="pill" style="color:var(--sem-neg)" title="still owed — this one is worth re-running">outstanding</span>');
/* Why a window was lost, from the provider's own sentence. A class is an
   inference from the wording, named as such in the caption. */
const LOST_WHY = [
  ['past the provider\u2019s retention', UNSERVABLE],
  ['the credential was refused', /\b40[13]\b|unauthori[sz]ed|not_authorized|forbidden|signed in|session|token|credential|cookie|log ?in|expired|not entitled|companies_not_allowed/i],
  ['the host never answered', /time ?out|timed out|econn|enotfound|eai_again|socket|network|\b50[234]\b|fetch failed|aborted/i],
  ['the provider rate-limited the run', /rate.?limit|throttl|\b429\b/i],
  ['fewer rows than asked for', /fewer|incomplete|truncat|short of|collected \d[\d,]* of \d/i],
  /* FMS's own sentence on production is "refused: <endpoint> failed" — a
     refusal with no reason in it (81 of 236 windows, 2026-09-24). Said so,
     rather than guessed into a class. */
  ['refused, with no reason given', /^refused:/i],
];
const lostWhy = (e) => (LOST_WHY.find(([, re]) => re.test(String(e || ''))) || ['another reason'])[0];
function sourcesGlance(AKB, { rows, bad, partial, quietOk, oldest, ageH, coverage, status }) {
  const debt = collectionDebt(status);
  const sched = rows.filter((r) => r.finished_at && !(r.cadence && r.cadence.scheduled === false));
  const fresh = sched.sort((a, b) => new Date(b.finished_at) - new Date(a.finished_at))[0];
  const fm = fresh ? Math.round((Date.now() - new Date(fresh.finished_at)) / 6e4) : null;
  const sets = ['trips', 'earnings', 'telemetry', 'alerts', 'ledger'].map((k) => coverage?.[k] || []);
  const rowsOn = sets.flat().reduce((a, r) => a + (+r.n || 0), 0);
  const tiles = [
    { label: 'Failed on the last run', value: fmt(bad.length), hero: true,
      sub: `${fmt(partial.length)} more left windows unfetched · ${fmt(quietOk.length)} reported success and wrote nothing` },
    debt.entries
      ? { label: 'Days still owed', value: fmt(debt.days), sub: `from ${countOf(debt.entries, 'refused window')}`
        + (debt.unservable ? `; ${fmt(debt.unservable)} past retention, never to be served` : '') }
      : { label: 'Days still owed', na: 'no window was refused on any run on record' },
    { label: 'Rows on record', value: fmt(rowsOn), sub: `across ${countOf(sets.flat().length, 'dataset')}` },
    ageH != null
      ? { label: 'Stalest scheduled feed', value: `${fmt(ageH)} h`, sub: `${sourceLabel(oldest.source)}${oldest.fleet_id ? ` · ${sourceLabel(oldest.fleet_id)}` : ''}`
        + (fm != null ? `; the freshest, ${sourceLabel(fresh.source)}, ${fmt(fm)} min ago` : '') }
      : { label: 'Stalest scheduled feed', na: 'no scheduled collector has finished a run on record' },
  ];
  glance(AKB.tilesHost, bandTiles(tiles).tiles);
}
function sourcesWhy(whyHost, whenHost, status) {
  whyHost.innerHTML = ''; whenHost.innerHTML = '';
  const holes = (Array.isArray(status) ? status : []).flatMap((r) => (r.failed_windows || []).map((w) => ({ source: r.source, ...w })));
  if (!holes.length) {
    whyHost.append(note('No window was refused on any run on record.'));
    whenHost.append(note('No window was refused on any run on record.'));
    return;
  }
  const g = el('div', 'grid g2'); whyHost.append(g);
  const a = el('div'); const b = el('div'); g.append(a, b);
  a.append(el('h4', 'sub', 'By what the provider said'));
  const by = new Map(); holes.forEach((h) => { const k = lostWhy(h.error); by.set(k, (by.get(k) || 0) + 1); });
  const a1 = el('div'); a.append(a1);
  hbars(a1, [...LOST_WHY.map(([k]) => k), 'another reason'].filter((k) => by.has(k)).map((k) => ({ label: k, n: by.get(k) })),
    { signed: false, color: '--mk-fill' });
  b.append(el('h4', 'sub', 'By provider'));
  const bp = new Map(); holes.forEach((h) => bp.set(h.source, (bp.get(h.source) || 0) + 1));
  const b1 = el('div'); b.append(b1);
  hbars(b1, [...bp.entries()].sort((x, y) => y[1] - x[1]).map(([src, n]) => ({ label: sourceLabel(src), n, src })),
    { signed: false, colorFor: (x) => sourceToken(x.src) || '--mk-fill' });
  whyHost.append(el('p', 'cap', `${countOf(holes.length, 'refused window')}. The reason is read from the provider\u2019s own sentence `
    + 'in the table below — an inference from its wording, not a code the provider sent.'));
  /* When: one small plot per provider, on one ruler. */
  const months = [...new Set(holes.map((h) => String(h.from).slice(0, 7)))].sort();
  const provs = [...bp.keys()];
  const counts = provs.map((src) => months.map((m) => holes.filter((h) => h.source === src && String(h.from).slice(0, 7) === m).length));
  const top = Math.max(1, ...counts.flat());
  const gg = el('div', 'grid g3'); whenHost.append(gg);
  provs.forEach((src, i) => {
    const box = el('div'); gg.append(box);
    box.append(el('p', 'cap', `<b>${esc(sourceLabel(src))}</b> · ${fmt(counts[i].reduce((x, y) => x + y, 0))}`));
    const c = el('div'); box.append(c);
    barChart(c, months.map((m, j) => ({ m: MONTH_SHORT[+m.slice(5, 7) - 1] + ` ${m.slice(2, 4)}`, n: counts[i][j] })),
      { x: 'm', y: 'n', label: 'refused windows', color: sourceToken(src) || '--mk-fill', max: top });
  });
}
/* When each feed last wrote, and the rows on record by source — after the
   coverage table they summarise. */
function sourcesFeeds(after, status, coverage) {
  const g = el('div', 'grid g2'); after.after(g);
  const a = panel('When each feed last wrote', 'Hours since the newest finished run of each collector', 'src-age');
  const b = panel('Rows on record, by source', 'Every dataset the record holds, by the source that wrote it', 'src-rows');
  g.append(a.panel, b.panel);
  const newest = new Map();
  (Array.isArray(status) ? status : []).filter((r) => r.finished_at).forEach((r) => {
    const cur = newest.get(r.source);
    if (!cur || new Date(r.finished_at) > new Date(cur.finished_at)) newest.set(r.source, r);
  });
  const ages = [...newest.values()].map((r) => ({ label: sourceLabel(r.source), src: r.source,
    n: Math.round(((Date.now() - new Date(r.finished_at)) / 36e5) * 10) / 10, unsched: r.cadence && r.cadence.scheduled === false }))
    .sort((x, y) => y.n - x.n);
  const a1 = el('div'); a.body.append(a1);
  if (ages.length) {
    hbars(a1, ages, { signed: false, colorFor: (x) => (x.unsched ? '--grey' : '--mk-fill'), valueFmt: (v) => `${fmt(v, 1)} h` });
    if (ages.some((x) => x.unsched)) a.body.append(el('p', 'cap', 'Grey: a source nothing schedules — its age is its resting state, not a fault.'));
  } else a1.append(note('No collector has finished a run on record.'));
  const rows = [
    ...(coverage.trips || []).map((r) => ({ label: `${sourceLabel(r.platform)} trips`, src: r.platform, n: +r.n || 0 })),
    ...(coverage.earnings || []).map((r) => ({ label: `${sourceLabel(r.platform || r.source)} earnings`, src: r.platform || r.source, n: +r.n || 0 })),
    ...(coverage.telemetry || []).map((r) => ({ label: `${sourceLabel(r.source)} telemetry`, src: r.source, n: +r.n || 0 })),
    ...(coverage.alerts || []).map((r) => ({ label: 'safety alerts', src: 'fms', n: +r.n || 0 })),
    ...(coverage.ledger || []).map((r) => ({ label: 'ledger entries', src: null, n: +r.n || 0 })),
  ].filter((r) => r.n > 0).sort((x, y) => y.n - x.n);
  const b1 = el('div'); b.body.append(b1);
  if (rows.length) hbars(b1, rows.slice(0, 14), { signed: false, colorFor: (x) => sourceToken(x.src) || '--mk-fill' });
  else b1.append(note('The record holds no rows yet.'));
}
function sourcesAbsence(root, status, coverage) {
  const debt = collectionDebt(status);
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'What a provider holds and never sent', fig: null, none: 'Not reported',
      why: 'No provider says how many rows it holds, so nothing here can count what a run never asked for — only what it asked for and was refused.' },
    { label: 'Days no provider will serve again', hl: !!debt.unservableDays, fig: debt.unservableDays ? countOf(debt.unservableDays, 'day') : null, none: 'None',
      why: debt.unservableDays ? `Past the provider\u2019s retention horizon (${dateStr(debt.unservableFrom)} → ${dateStr(debt.unservableTo)}): every backfill re-asks and is refused again.`
        : 'No refused window is past a provider\u2019s retention.' },
    { label: 'Why a provider refused', fig: null, none: 'Its own words',
      why: 'The reasons above are read from the provider\u2019s sentence; no provider sends a code this product could count on.' },
  ]);
  pageFoot({ colophon: ['collector runs and the whole record', `${countOf((Array.isArray(status) ? status : []).length, 'run')}`] }, root);
}

/* ── #settings under the page contract ───────────────────────────────────── */
function settingsBand(AKB, leftHost, defs, unset) {
  AKB.tilesHost.innerHTML = '';
  const expired = defs.filter((d) => d.expiry?.expired);
  const live = defs.filter((d) => d.expiry && !d.expiry.expired && d.expiry.days_left != null)
    .sort((a, b) => a.expiry.days_left - b.expiry.days_left);
  const held = defs.filter((d) => d.configured || (d.seen_by || []).length).length;
  const env = defs.filter((d) => d.source === 'environment' || d.source === 'elsewhere');
  const left = (x) => (x < 1 ? `${Math.max(0, Math.round(x * 24))} h` : `${fmt(x, 1)} d`);
  glance(AKB.tilesHost, bandTiles([
    { label: 'Credentials expired', value: fmt(expired.length), hero: true,
      sub: expired.length ? `${expired.map((d) => d.label).slice(0, 3).join(', ')}${expired.length > 3 ? ` and ${fmt(expired.length - 3)} more` : ''} — the collector is being refused`
        : 'none has passed its expiry' },
    { label: 'Keys configured', value: `${fmt(held)} of ${fmt(defs.length)}`, sub: 'held here or by the collector that uses them' },
    live.length
      ? { label: 'Next to expire', value: left(live[0].expiry.days_left), sub: `${live[0].label} · ${live[0].key}` }
      : { label: 'Next to expire', na: 'no credential still in force carries an expiry this page can read' },
    { label: 'Keys not set', value: fmt(unset), sub: 'neither here nor on the collector' },
    { label: 'Held in the environment', value: fmt(env.length), sub: 'changing one needs a redeploy, not this form' },
  ]).tiles);
  leftHost.innerHTML = '';
  const withExp = defs.filter((d) => d.expiry);
  if (!withExp.length) { leftHost.append(note('No credential here carries an expiry this page can read.')); return; }
  const ago = (d) => (d.expiry.expires_at ? (Date.now() - Date.parse(d.expiry.expires_at)) / 864e5 : null);
  const b = el('div'); leftHost.append(b);
  const rows = withExp.sort((x, y) => (x.expiry.expired ? -1e9 : x.expiry.days_left) - (y.expiry.expired ? -1e9 : y.expiry.days_left))
    .map((d) => ({ label: d.label, n: d.expiry.expired ? 0 : Math.max(0, +d.expiry.days_left || 0), expired: !!d.expiry.expired, ago: ago(d) }));
  hbars(b, rows, { signed: false, color: '--mk-fill', valueFmt: (v) => `${fmt(v, 1)} d` });
  /* An expired key has no days left: no bar, and in the value slot how long
     ago it died (plan §4 #settings: "an expired key draws no bar and prints
     '18.8 d ago'"). hbars prints a zero as a literal "0", which beside an
     expired key reads as a count of something, so the slot is rewritten here,
     row for row, rather than teaching the shared chart a special case. */
  [...b.querySelectorAll('.hb')].forEach((row, i) => {
    const r = rows[i];
    const v = row.querySelector('.v');
    if (r?.expired && v) v.textContent = r.ago != null ? `expired ${fmt(r.ago, 1)} d ago` : 'expired';
  });
  leftHost.append(el('p', 'cap', `${countOf(withExp.length, 'credential')} carry an expiry; the rest are keys with none, or none this page can read.`));
}

/* The per-file upload, and the browser's half of the bound the route enforces.
   ─────────────────────────────────────────────────────────────────────────
   These four numbers are src/credfiles.js's MAX_FILES, MAX_CHARS,
   MAX_TOTAL_CHARS and MIN_CHARS. They are written twice because the browser
   cannot import from src/, and the copy here exists for one reason: the API
   parses a 256kb body, and an upload over that is refused by body-parser with
   a 413 that data.js renders as "the server took too long" — an invitation to
   retry that can only fail the same way. Refusing here instead names the file
   and says what to do. The server still enforces its own, so a stale copy of
   these numbers is a worse message, never a hole. */
const PASTE_MAX_FILES = 12;
const PASTE_MAX_CHARS = 64000;
const PASTE_MAX_TOTAL = 180000;
const PASTE_MIN_CHARS = 20;

/* Paste whatever the provider gave you — or drop the files you copied it into.
   ─────────────────────────────────────────────────────────────────────────
   The thirty-four boxes below this panel are the right thing to HAVE and the
   wrong thing to use: the operator arrives holding a cookie jar copied out of
   devtools, and matching it to a key by hand is a step that adds nothing and
   goes wrong quietly — this fleet is two businesses on the same providers, and
   the pairs of keys that separate them differ by a suffix.

   So this reads the paste instead, shows what it found and what each one
   answered when it was tried against its own provider, and applies only what
   passed. The dry run is not an extra click for its own sake: it is the
   difference between an operator seeing "this cookie is for the Egari org"
   before it lands and finding out from a dashboard that stopped updating.

   ── AND WHY THE FILES GO UP AS FILES ────────────────────────────────────
   The operator captures one provider at a time into one .txt each and hands
   the set over together — five at once on 2026-09-22. Reading them here and
   joining them into the textarea would be four lines of code and would throw
   away the only evidence that mattered that day: two of those files held the
   SAME Bolt token, and the single thing that revealed it was that one of them
   was called ECOSINE_BOLT.txt while the token inside carried Egari's
   fleet_owner_id. Concatenated, that is one credential, filed correctly,
   reported clean — with Ecosine still holding a token the portal refuses at
   mint time. docs/COVERAGE.md records the measurement.

   So each file is sent with its name, the name rides all the way to the
   verdict, and this panel prints what happened PER FILE as well as per key. */
function pastePanel(root) {
  /* The panel KEY, so a browser test can wait for this panel rather than for
     the first `table` on the page — the shell paints one before the settings
     view has fetched anything, and an unscoped wait resolves on it. */
  const p = panel('Paste a credential, or drop the files',
    'A cookie jar, a token, the whole curl command — or several .txt files at once, each one '
    + 'keeping its own name. Nothing is stored until it has been tried against the provider it '
    + 'claims to be from.', 'paste');
  root.append(p.panel);

  const ta = el('textarea');
  ta.placeholder = 'Paste here. A browser’s "Copy as cURL" works as-is, Windows form included — '
    + 'the command is read and only the credential inside it is kept. Several at once is fine; '
    + 'separate them with a blank line.\n\n'
    /* Named because it is the one credential that is not a session and does
       not look like one: two opaque strings that mean nothing apart, which an
       operator has no reason to think this page would understand. */
    + 'An Uber OAuth application goes in as its two lines — the application id and the '
    + 'client secret, in either order. The grant is performed here, and the organisation it '
    + 'reaches is what names the fleet.';
  ta.rows = 6;
  ta.style.cssText = 'width:100%;background:var(--paper);border:1px solid var(--rule-strong);'
    + "border-radius:var(--r-sm);padding:10px 12px;font-family:'IBM Plex Mono',monospace;"
    + 'font-size:.78rem;line-height:1.5;resize:vertical;color:var(--ink)';
  p.body.append(ta);

  /* ── the drop zone ────────────────────────────────────────────────────
     `.empty` is the dashed-border box this stylesheet already defines for "a
     place where something should be". No new class is invented here: one was
     invented on this page once before and shipped as an unstyled div. */
  const staged = [];
  const drop = el('div', 'empty');
  drop.style.marginTop = '10px';
  drop.style.cursor = 'pointer';
  const DROP_IDLE = '<b>Drop credential files here</b>'
    + 'Several at once — one per provider is how they are captured, and each keeps its own '
    + 'name. The name is read: a file called ECOSINE_BOLT.txt holding Egari’s token is the '
    + 'mistake this page exists to catch, and it cannot be caught without it.';
  drop.innerHTML = DROP_IDLE;
  p.body.append(drop);

  const chips = el('div', 'chips');
  chips.style.marginTop = '10px';
  p.body.append(chips);

  const status = el('span', 'note');
  const drawChips = () => {
    chips.innerHTML = '';
    if (!staged.length) return;
    staged.forEach((f, i) => {
      const c = el('span', 'chip');
      /* The size is on the chip because a 0-byte file and a 40kb one look
         identical as a name, and "nothing was read from it" is a sentence the
         operator should be able to predict before pressing anything. */
      c.innerHTML = `${esc(f.name)} <span class="dim">${fmt(f.text.length)} ch</span> ✕`;
      c.style.cursor = 'pointer';
      c.title = 'remove this file';
      c.onclick = () => { staged.splice(i, 1); drawChips(); };
      chips.append(c);
    });
    const clear = el('span', 'chip', 'clear all');
    clear.style.cursor = 'pointer';
    clear.onclick = () => { staged.length = 0; drawChips(); };
    chips.append(clear);
  };

  /* Read the files the operator handed over, and refuse the ones that cannot
     be sent — by name, with the true reason, before anything leaves the
     browser. A file silently dropped here is indistinguishable from a file
     the server read and understood, which is the whole failure this feature
     is about. */
  const take = async (list) => {
    const refused = [];
    for (const f of [...list]) {
      if (staged.length >= PASTE_MAX_FILES) {
        refused.push(`${f.name}: more than ${PASTE_MAX_FILES} files — not sent`);
        continue;
      }
      if (staged.some((s) => s.name === f.name && s.size === f.size)) continue;
      let text = '';
      try { text = await f.text(); } catch (e) { refused.push(`${f.name}: could not be read (${e.message})`); continue; }
      if (text.trim().length < PASTE_MIN_CHARS) {
        refused.push(`${f.name}: under ${PASTE_MIN_CHARS} characters — there is nothing in it to read`);
        continue;
      }
      if (text.length > PASTE_MAX_CHARS) {
        refused.push(`${f.name}: ${fmt(text.length)} characters, and this route reads at most `
          + `${fmt(PASTE_MAX_CHARS)} in one file`);
        continue;
      }
      const total = staged.reduce((a, s) => a + s.text.length, 0);
      if (total + text.length > PASTE_MAX_TOTAL) {
        refused.push(`${f.name}: the files already staged come to ${fmt(total)} characters and `
          + `this route reads at most ${fmt(PASTE_MAX_TOTAL)} in one upload — send it in a second batch`);
        continue;
      }
      staged.push({ name: f.name, size: f.size, text });
    }
    drawChips();
    status.className = refused.length ? 'note err' : 'note';
    status.textContent = refused.length ? refused.join(' · ')
      : `${staged.length} file${staged.length === 1 ? '' : 's'} ready.`;
  };

  drop.ondragover = (e) => { e.preventDefault(); drop.style.borderColor = 'var(--accent)'; };
  drop.ondragleave = () => { drop.style.borderColor = ''; };
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.style.borderColor = '';
    if (e.dataTransfer?.files?.length) take(e.dataTransfer.files);
  };

  const bar = el('div', 'btnrow');
  bar.style.marginTop = '10px';
  const fileBtn = el('label', 'btn sec');
  fileBtn.textContent = 'Choose .txt files';
  fileBtn.style.cursor = 'pointer';
  const file = el('input');
  file.type = 'file';
  /* MULTIPLE. This was a single-file picker that overwrote the textarea, so
     the operator's actual gesture — select all five, open — silently kept one
     of them and dropped four with nothing on screen to say so. */
  file.multiple = true;
  file.accept = '.txt,.json,.log,.curl,text/plain';
  file.style.display = 'none';
  file.onchange = async () => {
    if (file.files?.length) await take(file.files);
    file.value = '';
  };
  fileBtn.append(file);
  drop.onclick = () => file.click();
  const readBtn = el('button', 'btn');
  readBtn.textContent = 'Read and test';
  /* `status`, not `note`.
     ─────────────────────────────────────────────────────────────────────────
     This was `const note = el('span', 'note')`, which shadowed the imported
     note() helper for the whole of this function — so every message the paste
     page has to give threw "note is not a function" instead of rendering.
     Including the one that matters most: the confirmation after applying a
     credential. An operator pasting a working session saw the row go green,
     clicked Apply, and got a blank panel and a console error over a write that
     had actually succeeded. */
  bar.append(fileBtn, readBtn, status);
  p.body.append(bar);

  const out = el('div');
  out.style.marginTop = '14px';
  p.body.append(out);

  /* `ok`/`bad`, not `good`/`critical`.
     ─────────────────────────────────────────────────────────────────────
     pill() writes its tone straight into the class attribute, and the only
     pill tones app.css defines are .pill.ok, .pill.warn, .pill.bad and
     .pill.dim. This map named `good` and `critical` — which are kpiRow's
     tone words, not a pill's — so every verdict in this table has rendered
     as the same untoned grey since the panel shipped: "accepted", "refused"
     and "could not ask" indistinguishable at a glance, in the one column an
     operator scans. Checked against app.css rather than assumed, which is
     the rule that was broken when it was written. */
  const TONE = { pass: 'ok', fail: 'bad', unknown: 'warn' };
  const post = async (apply) => {
    const text = ta.value.trim();
    /* Files win where there are files, and the textarea is sent on its own
       otherwise — never both concatenated, which is how a name gets lost. */
    const sending = staged.length
      ? { files: staged.map((f) => ({ name: f.name, text: f.text })), apply }
      : { text, apply };
    if (!staged.length && text.length < PASTE_MIN_CHARS) {
      status.className = 'note';
      status.textContent = 'Nothing to read yet.';
      return;
    }
    readBtn.disabled = true;
    status.className = 'note';
    status.textContent = apply ? 'Applying…' : 'Reading, and asking each provider…';
    out.innerHTML = '';
    let d;
    try {
      d = await api('/api/settings/paste', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(state.admin ? { 'x-admin-token': state.admin } : {}) },
        body: JSON.stringify(sending),
      });
    } catch (e) {
      status.textContent = '';
      out.append(note(`Could not read that: ${e.message}`, 'err'));
      readBtn.disabled = false;
      return;
    }
    readBtn.disabled = false;
    status.textContent = '';
    out.innerHTML = '';

    /* ── what the SET said, first and loudest ──────────────────────────────
       Ahead of the table, because the two findings that cost this fleet real
       time are both about the upload as a whole rather than about any one
       row: the same token in two files, and a file whose name claims a fleet
       its contents cannot serve. A reader who only looks at the verdict
       column sees "accepted" for both of those and learns nothing. The
       server orders them worst-first; this prints them in that order. */
    for (const f of d.findings || []) {
      out.append(note(f.text, f.tone === 'err' ? 'err' : f.tone === 'warn' ? 'warn' : 'ok'));
    }
    for (const f of d.files_refused || []) {
      out.append(note(`${f.name}: ${f.reason}`, 'warn'));
    }

    /* ── per file, because "3 stored" over five files is not checkable ──── */
    const named = (d.files || []).filter((f) => f.name);
    if (named.length) {
      out.append(el('p', 'sec', 'What each file did'));
      out.append(tableFrom(named, [
        { label: 'File', key: 'name', render: (r) => `<code>${esc(r.name)}</code>` },
        { label: 'Size', key: 'chars', num: true, render: (r) => `${fmt(r.chars)} ch` },
        { label: 'Name says', key: 'declares_provider',
          render: (r) => (r.declares_provider || r.declares_fleet
            ? esc([r.declares_provider, r.declares_fleet].filter(Boolean).join(' · '))
            : '<span class="dim">nothing</span>') },
        { label: 'Read from it', key: 'read', num: true,
          render: (r) => (r.read
            ? `${fmt(r.read)}`
            /* ABSENT WITH A REASON, not a zero. A file that yielded nothing
               has a finding above saying so in words; this cell must not read
               as a measured quantity of zero credentials. */
            : '<span class="ent-off">nothing recognised</span>') },
        { label: 'Stored', key: '_s',
          render: (r) => (r.stored.length
            ? r.stored.map((k) => `<code>${esc(k)}</code>`).join('<br>')
            : '<span class="dim">—</span>') },
        { label: 'Refused, and why', key: '_r',
          render: (r) => (r.refused.length
            ? r.refused.map((x) => `${x.key ? `<code>${esc(x.key)}</code> — ` : ''}${esc(x.reason || '')}`).join('<br>')
            : r.untested.length
              ? r.untested.map((x) => `${x.key ? `<code>${esc(x.key)}</code> — ` : ''}${esc(x.reason || '')}`).join('<br>')
              : '<span class="dim">—</span>') },
        { label: 'Same bytes as', key: '_a',
          render: (r) => (r.also_in.length
            ? `<span class="pill bad">${esc(r.also_in.join(', '))}</span>`
            : '<span class="dim">—</span>') },
      ]));
    }

    if (!d.proposals.length) {
      out.append(note('Nothing in that upload looked like a credential this dashboard stores.', 'warn'));
      return;
    }
    out.append(el('p', 'sec', 'What each credential was, and what its provider said'));
    out.append(tableFrom(d.proposals, [
      { label: 'Provider', key: 'provider' },
      /* Which file it came out of — plural, because two files holding
         identical bytes are folded into one row and both names belong on it.
         Absent rather than blank for the textarea, which has no name. */
      { label: 'From', key: 'file',
        render: (r) => (r.files?.length
          ? r.files.map((f) => `<code>${esc(f)}</code>`).join('<br>')
          : '<span class="dim">the paste box</span>') },
      /* One credential usually means one key. An Uber OAuth application means
         three — the client id, its secret, and the organisation the grant
         revealed it is registered under — and showing only the first would
         hide the two that make it work. */
      { label: 'Goes to', key: 'key',
        render: (r) => (r.keys?.length
          ? r.keys.map((k) => `<code>${esc(k)}</code>`).join('<br>')
          : r.key ? `<code>${esc(r.key)}</code>`
            : '<span class="ent-off">could not be named</span>') },
      { label: 'Fleet', key: 'fleet',
        render: (r) => esc(r.fleet || '—')
          + (r.account ? `<span class="dim"> · ${esc(r.account)}</span>` : '') },
      { label: 'Read from', key: 'source',
        render: (r) => (r.source !== 'recognised'
          ? `<span title="a model's guess, tested like any other">the model · ${esc(r.confidence || '')}</span>`
          /* An OAuth pair is the one credential that carries no identity of
             its own: the provider is asked which organisation it reaches, and
             THAT names the fleet. Worth distinguishing from a credential that
             said so itself. */
          : r.keys?.length ? 'the provider, when asked'
            : 'the credential itself') },
      { label: 'Provider says', key: 'verdict',
        render: (r) => pill(r.verdict === 'pass' ? 'accepted'
          : r.verdict === 'unknown' ? 'could not ask' : 'refused', TONE[r.verdict] || null) },
      { label: 'Expires', key: 'expires_at', render: (r) => (r.expires_at ? dtStr(r.expires_at) : '—') },
      { label: 'Detail', key: 'detail', render: (r) => esc(r.detail || r.why || '') },
    ]));

    const good = d.proposals.filter((r) => r.verdict === 'pass');
    if (d.applied?.length) {
      out.append(note(`Stored ${d.applied.join(', ')}. The banner above now shows what each provider `
        + 'said when they were saved, and the collector uses them from its next run — no redeploy.', 'ok'));
      /* Redrawn now, from the verdicts the save just recorded. Nothing else on
         this page re-reads the banner after an Apply, so without this it went
         on showing the credential the paste had just replaced as stopped. */
      authBanner();
      /* Saved on the operator's word with nothing confirming it works. Said
         here as well as in the row, because the green confirmation above is
         what a reader stops at. */
      const untested = d.proposals.filter((r) => r.saved_untested).map((r) => r.key);
      if (untested.length) {
        out.append(note(`${untested.join(', ')} ${untested.length === 1 ? 'was' : 'were'} saved `
          + 'because you named the key, not because a provider confirmed it — there is no live '
          + 'check for it here. It will be tested by the next collector run.', 'warn'));
      }
    } else if (good.length) {
      const go = el('button', 'btn');
      go.textContent = `Apply the ${good.length} the provider accepted`;
      go.style.marginTop = '12px';
      go.onclick = () => post(true);
      out.append(go);
      if (good.length < d.proposals.length) {
        out.append(note(`${d.proposals.length - good.length} will not be applied — a credential the `
          + 'provider refused would replace one that works.', 'warn'));
      }
    } else {
      out.append(note('None of these were accepted, so nothing has been changed.', 'err'));
    }
    if (d.unread) {
      out.append(note(`${d.unread} block${d.unread > 1 ? 's' : ''} could not be identified at all.`, 'warn'));
    }
  };
  readBtn.onclick = () => post(false);
}

V.settings = async (root) => {
  /* Under the page contract (plan §4 #settings): the band and the days left
     on each expiring credential sit ABOVE the paste box, one screen at most;
     everything below keeps its order and its structure — the paste box, the
     admin token, the credentials form, the four run buttons, the runs table
     — restyled only: an expired credential in the negative colour with its
     "!", days left in ink, every source and state an outline chip. The form's
     own four-tile row is the band now, so it is not printed twice. */
  const ak = contract();
  const AKB = ak ? glanceBand(root, 'credentials, from /api/settings') : null;
  const leftP = ak ? panel('Days left on each credential that expires', 'The ones that carry an expiry; an expired one draws no bar and says how long ago', 'set-left') : null;
  if (ak) { root.append(leftP.panel); loading(AKB.tilesHost); loading(leftP.body); }
  pastePanel(root);
  /* THE SUBTITLE WAS TELLING A TRUE-SOUNDING LIE. api/admin_gate.js:63 runs the
     write gate OPEN when ADMIN_TOKEN is unset — it warns once and calls next()
     — which is the state this deployment is deliberately in. So "changes
     require the admin token" is false here, and an operator who believed it
     would think a paste had been rejected for want of a token when it had in
     fact been applied. The panel now says which state the server is actually
     in, and the API is the one that knows. */
  const auth = panel('Admin access', null, 'adminmode'); root.append(auth.panel);
  api('/api/admin-mode').then((m) => {
    auth.body.prepend(el('p', 'cap', m?.open
      ? 'This server has no admin token configured, so write endpoints are OPEN — a paste or a '
        + 'save applies without one. Setting ADMIN_TOKEN closes them; the box below is then '
        + 'what unlocks writing from this browser.'
      : 'Writes require the admin token configured on the server. Enter it here and it is kept '
        + 'in this browser only.'));
  }).catch(() => {
    auth.body.prepend(el('p', 'cap', 'Whether this server requires an admin token could not be '
      + 'read just now, so this page cannot say which state it is in.'));
  });
  const tokRow = el('div', 'btnrow');
  tokRow.innerHTML = `<input id="admTok" type="password" placeholder="admin token" style="flex:1;min-width:220px;background:var(--paper);border:1px solid var(--rule-strong);border-radius:3px;padding:8px 10px;font-family:'IBM Plex Mono';font-size:.8rem" value="${esc(state.admin)}">
    <button class="btn sec" id="saveTok">Remember</button><span class="note" id="tokNote"></span>`;
  auth.body.append(tokRow);
  tokRow.querySelector('#saveTok').onclick = () => {
    state.admin = tokRow.querySelector('#admTok').value.trim();
    store.set('adminToken', state.admin);
    tokRow.querySelector('#tokNote').className = 'note ok';
    tokRow.querySelector('#tokNote').textContent = 'saved in this browser';
  };

  const credP = panel('Credentials', 'Stored encrypted in the database. Leave blank to keep the current value; the collector picks changes up within 30 seconds.', 'credentials');
  root.append(credP.panel); loading(credP.body);
  /* Credentials that expire on a schedule nobody watches fail silently — the
     source writes zero rows while the page still shows a healthy "settings"
     tag. Where the stored value is a JWT it says when it dies, so show that
     rather than making the supervisor infer it from a flat chart. */
  /* Where a credential actually lives.
     The API and the collector are separate components with separate
     environments: UBER_WEB_COOKIE and YANGO_COOKIE are set on the collector
     worker and nowhere else, which is right, because only the collector calls
     those providers. This page is served by the API, and it showed both as
     "unset" — so an operator would go and capture a new Uber session while the
     collector had a working one. A credential held by the process that uses it
     is not missing. */
  const sourceTag = (d) => {
    /* `configured` now means "some component holds this", which is the honest
       thing for an API field to mean — the row used to say configured:false
       directly above a seen_by naming the collector that held it. But the
       useful sentence on THIS page is which component, so 'elsewhere' falls
       through to the branch below that names it rather than rendering the word
       "elsewhere" in a dim tag, which says less than what was here before. */
    if (d.configured && d.source !== 'elsewhere') {
      return ak ? pill(d.source) : `<span class="tag ${d.source === 'settings' ? 'ok' : 'dim'}">${esc(d.source)}</span>`;
    }
    const others = d.seen_by || [];
    if (others.length) {
      const where = others.map((o) => o.component).join(', ');
      return `<span class="${ak ? 'pill' : 'tag ok'}" title="Not in this service's environment, but held by ${esc(where)} — `
        + `which is the process that uses it.">on ${esc(where)}</span>`;
    }
    if (ak) return pill('unset');
    return '<span class="tag warn">unset</span>';
  };
  /* Three tiers, not two.
     `days_left <= 2 ? 'warn' : 'dim'` put a credential with 2.2 days left —
     fifty-three hours — in the DIMMEST tone on the page, quieter than the
     healthy ones, because 2.2 is not <= 2. A credential dying this week is the
     thing this page exists to catch. */
  const expiryTag = (d) => {
    const e = d.expiry;
    if (!e) return '';
    if (e.expired) return ak ? ` <span title="${esc(e.expires_at)}">${pill('expired', 'bad')}</span>`
      : ` <span class="tag bad" title="${esc(e.expires_at)}">expired</span>`;
    const cls = e.days_left <= 2 ? 'bad' : e.days_left <= 7 ? 'warn' : 'dim';
    const left = e.days_left < 1
      ? `${Math.max(0, Math.round(e.days_left * 24))}h left`
      : `${Math.round(e.days_left)}d left`;
    /* Days left are ink under the contract — weight for this week, grey after. */
    if (ak) return ` <span title="expires ${esc(e.expires_at)}">${e.days_left <= 7 ? `<b>${left}</b>` : `<span class="dim">${left}</span>`}</span>`;
    return ` <span class="tag ${cls}" title="expires ${esc(e.expires_at)}">${left}</span>`;
  };
  const defs = await api('/api/settings');
  credP.body.innerHTML = '';
  /* A headline row, because this page had none: forty rows of tags, and
     whether anything on it needs doing today was a scanning exercise. */
  const expired = defs.filter((d) => d.expiry?.expired).length;
  const soon = defs.filter((d) => d.expiry && !d.expiry.expired && d.expiry.days_left <= 7).length;
  const unset = defs.filter((d) => !d.configured && !(d.seen_by || []).length).length;
  if (ak) settingsBand(AKB, leftP.body, defs, unset);
  else credP.body.append(kpiRow([
    { label: 'Credentials', value: fmt(defs.length), sub: 'across every provider' },
    { label: 'Expired', value: fmt(expired), sub: 'the collector is being refused',
      tone: expired ? 'critical' : 'good' },
    { label: 'Expiring within 7 days', value: fmt(soon), sub: 're-capture before it fails silently',
      tone: soon ? 'warn' : 'good' },
    { label: 'Not set anywhere', value: fmt(unset),
      sub: 'neither here nor on the collector', tone: unset ? 'warn' : 'good' },
  ]));
  const wrap = el('div', 'setgrid'); credP.body.append(wrap);
  /* A GROUP IS A CARD THAT CONTAINS ITS ROWS, not a heading beside them.
     ─────────────────────────────────────────────────────────────────────
     THE DEFECT. This appended `el('div','setgroup', grp)` as a SIBLING of the
     rows and then appended the rows to `wrap`. But app.css:957 styles
     .setgroup as a card — surface, border, radius, padding, shadow — so every
     provider name got a bordered box of its own with nothing in it, and the
     rows it names sat outside and below, unboxed, running edge to edge. Forty
     credentials rendered as forty loose rows punctuated by empty cards, which
     is what the operator saw and called the structure being broken.

     The CSS was always right about the intent; the DOM never matched it. */
  let grp = null;
  let groupEl = null;
  defs.forEach((d) => {
    if (d.group !== grp) {
      grp = d.group;
      groupEl = el('div', 'setgroup');
      groupEl.append(el('h4', 'setgroup-h', grp));
      wrap.append(groupEl);
    }
    const row = el('div', 'setrow');
    /* `data-orig` is what the box was PRE-FILLED with, so the collector below
       can tell an edit from a value it wrote there itself. Eleven non-secret
       inputs arrive pre-filled from the environment, and the collector took
       "anything non-empty" — so clicking Save with no edits at all posted all
       eleven, promoting environment-sourced config into database rows that
       shadow the environment permanently. The proof was that Save on an
       untouched page answered "enter the admin token first" rather than
       "nothing changed": the payload was non-empty after zero edits. */
    /* THREE THINGS, THREE LINES. The key and the hint were joined with ' · '
       inside one <small>, which monospaced the hint — it is prose, not an
       identifier — and made the pair wrap to three cramped lines in a 220px
       column beside a full-width input. The key is what an operator matches
       against a provider's own documentation and wants to copy; the hint is a
       sentence telling them where to get it. They are not the same kind of
       thing and they no longer share a line or a typeface. */
    /* A destination (UBER_TOKEN_URL, AGENT_BASE_URL…) is read-only here, with
       the server's own sentence: the save routes refuse it and get() ignores
       a stored copy (src/settings.js ENV_ONLY_KEYS, system audit 2026-11-12).
       No data-k, so the save below never collects it. */
    const box = d.env_only
      ? `<input readonly aria-readonly="true" value="${esc(d.value)}" title="${esc(d.env_only_reason || '')}">`
      : `<input data-k="${esc(d.key)}" data-orig="${d.secret ? '' : esc(d.value)}" type="${d.secret ? 'password' : 'text'}" placeholder="${d.configured ? esc(d.value) : 'not set'}" ${d.secret ? '' : `value="${esc(d.value)}"`}>`;
    row.innerHTML = `<div class="lab">${esc(d.label)}<small>${esc(d.key)}</small>${
      d.hint ? `<span class="labhint">${esc(d.hint)}</span>` : ''}${
      d.env_only ? `<span class="labhint">${esc(d.env_only_reason || '')}</span>` : ''}</div>
      <div>${box}</div>
      <div>${sourceTag(d)}${expiryTag(d)}</div>`;
    (groupEl || wrap).append(row);
  });
  /* What a backfill would actually be for. The Data sources page lists the
     windows that failed and tells the reader to "Re-run a backfill from
     Settings"; Settings then offered a button with nothing to say which
     windows were outstanding, so the two halves of one action lived on two
     pages and neither named the other. */
  const holesHost = el('div'); credP.body.append(holesHost);
  api('/api/status').then((st2) => {
    /* What a backfill would actually recover, and what it never will.
       ──────────────────────────────────────────────────────────────────────
       This counted rows of failed_windows: 111 on production 2026-09-02, under
       the words "did not land and are still outstanding". See collectionDebt()
       above for why that number was wrong four ways over. Two of them are
       visible right here. The sentence listed the first six raw rows, which
       printed "FMS telematics 14 Aug 2026 → 31 Aug 2026" twice in a row and
       read as a rendering bug — they were two different fleets, and the fleet
       was never printed. And seven of the 111 are past Uber's retention
       horizon, so the button this sentence sits above cannot recover them
       however many times it is pressed; they are re-asked every Sunday. */
    const debt = collectionDebt(st2);
    if (!debt.days && !debt.unservable) {
      holesHost.append(el('p', 'cap', 'Every collection window on record landed. A backfill now would '
        + 're-fetch what is already held.'));
      return;
    }
    if (debt.days) {
      const box = el('div', 'note warn');
      box.innerHTML = `${countOf(debt.days, 'day')} of collection ${plural(debt.days, 'is', 'are')} `
        + `outstanding across ${countOf(debt.groups.length, 'feed')}, `
        + `asked for and refused ${countOf(debt.entries, 'time')}: `
        /* Fleet and day count, largest first. The window bounds arrive as ISO
           days and were written into the sentence unchanged, so this also read
           "FMS telematics 2026-01-27→2026-02-26". */
        + `${debt.groups.slice(0, 6).map((g) => `<b>${esc(feedLabel(g.source, g.fleet))}</b> `
          + `${esc(fmt(g.days))} ${esc(plural(g.days, 'day'))} `
          + `(${esc(dateStr(g.from))} → ${esc(dateStr(g.to))})`).join(', ')}`
        + `${debt.groups.length > 6 ? `, and ${fmt(debt.groups.length - 6)} more` : ''}. `
        + `<a class="lnk" href="${href('sources')}">What each one came back with</a>.`;
      holesHost.append(box);
    }
    if (debt.unservable) {
      const gone = el('div', 'note');
      gone.innerHTML = `A further ${countOf(debt.unservableDays, 'day')} `
        + `(${esc(dateStr(debt.unservableFrom))} → ${esc(dateStr(debt.unservableTo))}, `
        + `${countOf(debt.unservable, 'window')}) ${plural(debt.unservable, 'is', 'are')} past the `
        + 'provider’s retention horizon: the provider cannot serve these again, so no backfill started '
        + 'here will recover them. They are re-asked on every run and refused every time.';
      holesHost.append(gone);
    }
  }).catch(() => { /* the panel is an aid, not the page */ });

  const actions = el('div', 'btnrow'); actions.style.marginTop = '16px';
  actions.innerHTML = `<button class="btn" id="saveAll">Save credentials</button>
    <button class="btn sec" id="runInc">Run incremental now</button>
    <button class="btn sec" id="runBack">Run 12-month backfill</button>
    <button class="btn sec" id="runProbe">Describe every provider API</button>
    <button class="btn sec" id="runAnalyst">Run the analyst</button>
    <button class="btn sec" id="runFares">Fetch Uber fares (last 2 days)</button>
    <button class="btn sec" id="runCharging">Read PowerDrive charging now</button>
    <span class="note" id="setNote"></span>`;
  credP.body.append(actions);
  const note = actions.querySelector('#setNote');
  const post = async (path, body) => {
    if (!state.admin) { note.className = 'note err'; note.textContent = 'enter the admin token first'; return null; }
    try {
      const r = await fetch(path, { method: path.endsWith('trigger') ? 'POST' : 'PUT',
        headers: { 'content-type': 'application/json', 'x-admin-token': state.admin }, body: JSON.stringify(body) });
      const j = await r.json();
      // A refused duplicate is not an error to hide — it is the answer.
      if (r.status === 409) { note.className = 'note warn'; note.textContent = j.detail || 'already queued'; return null; }
      if (!r.ok) throw new Error(j.error || j.detail || r.status);
      note.className = 'note ok'; return j;
    } catch (e) { note.className = 'note err'; note.textContent = String(e.message); return null; }
  };
  actions.querySelector('#saveAll').onclick = async () => {
    const payload = {};
    // Only what somebody actually typed. See data-orig above.
    wrap.querySelectorAll('input[data-k]').forEach((i) => {
      const v = i.value.trim();
      if (v && v !== (i.dataset.orig || '')) payload[i.dataset.k] = v;
    });
    if (!Object.keys(payload).length) { note.className = 'note'; note.textContent = 'nothing changed'; return; }
    const j = await post('/api/settings', payload);
    if (j) { note.textContent = `saved ${countOf(j.updated.length, 'setting')}`; render(); }
  };
  const RUN = {
    runInc: ['incremental', 'incremental queued — the collector claims it within ~20s'],
    runBack: ['backfill', 'backfill queued — this pulls up to 12 months and takes a while'],
    runProbe: ['probe', 'probe queued — it describes every provider surface and stores the shape'],
    runAnalyst: ['analyst', 'analyst queued — it costs one model call and judges its own claims'],
    /* PowerDrive's customers, wallets and sessions (src/sources/yocharge.js),
       outside its six-hourly schedule — the first read after its key and
       client id are saved, above all. */
    runCharging: ['charging', 'PowerDrive read queued — every customer and wallet, then the sessions; a full read takes about twenty minutes'],
  };
  /* Its own route, with no admin token (the operator, 2026-10-07): see
     POST /api/uber/fares/run in api/server.js. */
  actions.querySelector('#runFares').onclick = async () => {
    const j = await post('/api/uber/fares/run', {});
    if (j) { note.textContent = `Uber fares queued — yesterday and the day before, asked again; prices land in about 10 minutes (job ${j.job_id})`; jobs(); }
  };
  Object.entries(RUN).forEach(([id, [mode, msg]]) => {
    actions.querySelector('#' + id).onclick = async () => {
      const j = await post('/api/settings/trigger', { mode });
      if (j) { note.textContent = `${msg} (job ${j.job_id})`; jobs(); }
    };
  });

  /* What has actually been asked for, and what happened to it.
     On-demand runs used to be a single row that the next request overwrote —
     silently, while the API answered "queued" to a job it was about to discard.
     A queue nobody can see is a queue nobody can trust. */
  const jp = panel('Requested runs', 'Every on-demand run, and what became of it.');
  root.append(jp.panel);
  /* The nightly data-retention pass: what it considered, would remove and
     removed, and why each table is kept (api/data_retention_routes.js). */
  /* The Data retention panel, from retention_note.js — loaded with this page,
     not the first screen. Its place is held so the panels keep their order;
     a failed load says so there rather than leaving a gap. */
  const retHold = document.createElement('div');
  root.append(retHold);
  import('./retention_note.js')
    .then(({ retentionPanel }) => retHold.replaceWith(retentionPanel({ panel, tableFrom, loading, empty, pill, dtStr, api })))
    .catch(() => retHold.replaceWith(panel('Data retention',
      'This panel’s code could not be loaded, so nothing is shown here; reload the page to try again.').panel));
  const jobs = async () => {
    loading(jp.body);
    try {
      const d = await api('/api/settings/jobs');
      jp.body.innerHTML = '';
      if (!d.jobs.length) { empty(jp.body, 'Nothing has been requested by hand'); return; }
      const TONE = { queued: 'info', running: 'warn', done: 'ok', failed: 'err' };
      jp.body.append(tableFrom(d.jobs, [
        /* What the run WAS, with its serial number inside the cell. This table
           is nine columns wide and scrolls on a phone, and the first column is
           the one that stays pinned — so leading with the id froze 11, 10, 9 on
           screen while the two facts a reader opens this panel for, what ran
           and whether it worked, scrolled out of sight. A job id identifies the
           row to the database; it does not identify it to a person. */
        { label: 'What', key: 'mode',
          render: (r) => `<span class="rk" title="job ${esc(String(r.id))}">${esc(String(r.id))}</span>`
            + esc(r.mode ?? '—') },
        { label: 'State', key: 'status', render: (r) => pill(r.status, ak ? (r.status === 'failed' ? 'bad' : null) : TONE[r.status]) },
        /* Who asked. Every row on this fleet reads "unauthenticated", which is
           a finding about the admin gate rather than about the run — and it was
           returned and never shown, so nobody could see it. */
        { label: 'Asked by', key: 'requested_by',
          render: (r) => (r.requested_by
            ? `<span class="${ak ? 'pill' : `tag ${r.requested_by === 'unauthenticated' ? 'warn' : 'dim'}`}" `
              + `title="${r.requested_by === 'unauthenticated'
                ? 'this run was triggered without an admin token' : 'from the admin token used'}">`
              + `${esc(r.requested_by)}</span>`
            : '<span class="ent-off">not recorded</span>') },
        { label: 'Requested', key: 'requested_at', render: (r) => dtStr(r.requested_at) },
        /* '—' here means "not recorded", not "never". The requeue nulls
           started_at on rows it marks failed — see the Waited cell below. */
        { label: 'Started', key: 'started_at',
          render: (r) => (r.started_at ? dtStr(r.started_at)
            : `<span class="ent-off" title="${r.status === 'queued'
              ? 'not claimed by the collector yet'
              : 'no start time on this row \u2014 the requeue clears it when it abandons a job'}">—</span>`) },
        /* How long it sat in the queue before anything picked it up. One job
           here waited four hours and another seven; the row said "done" and
           gave no hint that the answer was that old. */
        { label: 'Waited', key: '_w', num: true, sortValue: (r) => (r.started_at && r.requested_at
          ? (Date.parse(r.started_at) - Date.parse(r.requested_at)) / 60000 : null),
        render: (r) => {
          if (!r.requested_at) return '—';
          if (!r.started_at) {
            if (r.status === 'queued') {
              return `<span class="dim" title="still waiting for the collector to claim it">${
                fmt(Math.round((Date.now() - Date.parse(r.requested_at)) / 60000))} min so far</span>`;
            }
            /* A null started_at is not proof that nothing ran.
               ───────────────────────────────────────────────────────────────
               The requeue clears started_at on rows it marks failed, so job 8
               on production 2026-09-02 read "never started" in this cell beside
               "Restarts: 5" and "uber … 35,829 rows so far" in the two cells to
               its right — three cells of one row contradicting each other, and
               the one a reader believes is the plain English one. Job 1 does
               the same with 4 restarts. Where the row carries evidence of a
               run, say the wait is unknown; only a row with no evidence at all
               gets to claim it never started. */
            const ran = (+r.attempts || 0) > 1 || r.progress?.current || (+r.progress?.done || 0) > 0
              || (+r.progress?.steps || 0) > 0 || (+r.progress?.step?.rows_so_far || 0) > 0
              || r.seconds != null || r.running_seconds != null || r.finished_at;
            return ran
              ? '<span class="ent-off" title="this run was claimed and made progress, but the requeue '
                + 'cleared its start time when it marked the job failed, so how long it waited is not '
                + 'recorded">not recorded</span>'
              : '<span class="ent-off" title="nothing on this row shows it was ever claimed">never started</span>';
          }
          const m = Math.round((Date.parse(r.started_at) - Date.parse(r.requested_at)) / 60000);
          return m >= 60
            ? (ak ? `<b>${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m</b>`
              : `<span class="pill warn">${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m</span>`)
            : `${fmt(m)} min`;
        } },
        { label: 'Took', key: 'seconds', num: true,
          render: (r) => (r.seconds != null
            ? (r.seconds > 90 ? `${Math.round(r.seconds / 60)} min` : `${r.seconds}s`)
            : r.running_seconds != null
              ? `<span class="dim">${Math.round(r.running_seconds / 60)} min so far</span>` : '—') },
        /* Which of the eight sources the run is actually on. A backfill's FMS
           step takes four and a half hours; without this the row said 'running'
           all afternoon and a working job looked exactly like a wedged one. */
        { label: 'On', key: 'progress', render: (r) => {
          const p2 = r.progress;
          if (!p2?.current) return p2?.total ? `<span class="dim">all ${p2.total} done</span>` : '';
          // The window within the source, where the source reports one. Uber
          // and FMS each take hours, and "uber (1 of 8)" held still for all of
          // it while eleven monthly reports landed behind it.
          const st = p2.step;
          return `${esc(p2.current)} <span class="dim">(${p2.done + 1} of ${p2.total})</span>`
            + (st?.window
              ? `<br><span class="dim">${esc(st.window)} — window ${st.index + 1} of ${st.of}`
                + `${st.rows_so_far ? `, ${fmt(st.rows_so_far)} rows so far` : ''}</span>`
              : '');
        } },
        { label: 'Restarts', key: 'attempts', num: true,
          render: (r) => (r.attempts > 1
            ? `<span class="pill ${r.attempts >= 3 ? 'bad' : 'warn'}">${r.attempts}</span>` : '') },
        /* Empty for every run that worked, which is most of them — and a
           column of nine blanks under the heading "Detail" reads as a page
           that failed to load something rather than as nine runs with nothing
           to report. */
        { label: 'Detail', key: 'error',
          absent: 'these runs finished without an error, so there is nothing to detail — this '
            + 'column fills in when one fails',
          render: (r) => (r.error
          ? `<span class="note err" title="${esc(String(r.error))}">${esc(String(r.error).slice(0, 110))}${
            String(r.error).length > 110 ? '…' : ''}</span>` : '') },
      ], { sortable: true, sortId: 'jobs', defaultSort: { key: 'id', dir: 'desc' },
        /* The endpoint returns the 40 most recent of however many there are.
           Sorting this table re-orders those 40 and does not reach the rest —
           which on the page an operator opens to ask "did that job run" is the
           difference between "it is not here" and "it is not on this page". */
        capped: d.truncated ? `all ${fmt(d.total)} jobs on record` : null }));
      if (d.truncated) {
        jp.body.append(el('p', 'cap', `Showing the ${fmt(d.shown)} most recently requested of `
          + `${fmt(d.total)} jobs. Older ones are on record and not on this page.`));
      }
      // `note` is a DOM element in this scope — the settings status line — so
      // the shared helper of the same name is unreachable here. Build the
      // element directly rather than shadowing something on purpose.
      const live = d.jobs.find((j) => j.status === 'running');
      if (live) {
        const rem = live.progress?.remaining || [];
        jp.body.append(el('div', 'note', esc(
          (live.progress?.current
            ? `Currently collecting ${live.progress.current}`
              + (live.progress.step?.of
                ? ` (window ${live.progress.step.index + 1} of ${live.progress.step.of})` : '')
              + (rem.length ? `, then ${rem.join(', ')}.` : ', the last of the sequence.')
            : 'A run is in progress.')
          + ' Only one runs at a time, so anything queued behind it starts when this finishes.'
          + (live.attempts > 1
            ? ` This job has been restarted ${countOf(live.attempts - 1, 'time')} by a container restart — each restart`
              + ' begins the sequence again, so a long run may never reach its later sources.'
            : ''))));
      }
    } catch (e) {
      jp.body.innerHTML = '';
      jp.body.append(el('div', 'note err', esc(`Could not load: ${e.message}`)));
    }
  };
  jobs();
  if (ak) {
    const absHost = el('div'); root.append(absHost);
    absenceBand(absHost, [
      { label: 'Whether a set key is accepted', fig: null, none: 'Not known here',
        why: 'A key being set is not a key being accepted: only the collector\u2019s next run with it proves that, and Data sources shows what it came back with.' },
      { label: 'When a key with no token date expires', fig: null, none: 'Not readable',
        why: 'An expiry is read only from a value that carries one (a JWT); a cookie or an API key that dies on the provider\u2019s schedule says nothing until it is refused.' },
    ]);
    pageFoot({ colophon: ['credentials and on-demand runs', countOf(defs.length, 'key')] }, root);
  }
};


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
    /* Under the page contract (the Arkiv skin, read as a TOKEN, ui.js
       contract()) the provenance line is the footer's BASIS paragraph, above
       the principle line, on every page (plan §3 "Page contract": "sourceLine()
       output moves into the basis and keeps .srcline"). The old skin keeps it
       at the foot of #view, where production prints it. */
    if (line) {
      if (contract()) pageFoot({ basis: line });
      else root.append(line);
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
  const rows = shellContract()
    ? listed.map((r) => `<li><span class="ab-who">${swatch(r.provider)}`
      + `${esc(sourceLabel(r.provider))}${esc(fleetOf(r))}</span>`
      + `<span class="ab-key"><code>${esc(r.credential)}</code>`
      + `${r.surface ? `<small>${esc(r.surface)}</small>` : ''}</span>`
      + `<span class="ab-what">${esc(detailOf(r))}</span>`
      + `<span class="ab-when">${esc(whenOf(r))}</span></li>`).join('')
    : listed.map((r) => `<li><strong>${esc(sourceLabel(r.provider))}${esc(fleetOf(r))}</strong> `
      + `<code>${esc(r.credential)}</code> — `
      + esc(detailOf(r))
      + ` <span class="ab-when">· ${esc(whenOf(r))}</span></li>`).join('');
  const meta = shellContract()
    ? `<div class="ab-meta">${latest ? `<span>as of ${esc(savedWhen(latest))} Dubai</span>` : ''}`
      + `<a href="#settings">Set up \u2192 credentials</a></div>`
    : '';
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
    + `<span class="ab-head">${esc(head)}</span>`
    + `<span class="ab-toggle"><span class="ab-show">Show details</span>`
    + `<span class="ab-hide">Hide details</span></span></summary>`
    + `<div class="ab-body"><ul class="ab-list ab-detail">${rows}</ul>${meta}</div></details>`;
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
/* Today, live, above every page — see api/public/today.js for which money
   figure this shows and why it is not the other one.

   Rendered on every view rather than on one, because "what is happening now"
   is not a page: an operator who navigates to Drivers has not stopped caring
   what the fleet has taken since midnight. It is the only thing in this shell
   that is not about the reader's window, and it says so.

   Never a row of noughts. Before the first booking of the day lands, every
   figure here is genuinely unmeasured, and the band says that in a sentence
   with the minute it is speaking at — the same house rule as alertRate in
   api/alert_coverage_sql.js, on the surface a reader sees first. */
async function todayNow() {
  const host = $('#todayNow');
  if (!host) return;
  try {
    /* quiet: the strip is the shell's, not the page's. A role not shown
       today's bookings gets no strip (it hides below), and that refusal is not
       written into the page's own "not shown to your role" line. */
    const t = await todayLive({ quiet: true });
    const f = [];
    let lag = false;
    /* The livebar (reskin STEP 4, plan §3 TODAY STRIP): under the Arkiv shell
       each figure is a cell of TWO lines — the value with its mono label
       beside it, and the sub-line under — so the label is an element the
       stylesheet can set in capitals, where the old band printed it as a bare
       word after the value. Same figures, same order, same .tn-f / .tn-sub. */
    const lb = shellContract();
    const fact = (label, value, sub, cls = '') => {
      if (value == null) return;
      if (lb) {
        f.push(`<span class="tn-f${cls}"><span class="lb-line"><b>${esc(String(value))}</b>`
          + `<span class="lb-l">${esc(label)}</span></span>`
          + (sub ? `<span class="tn-sub">${esc(sub)}</span>` : '') + '</span>');
        return;
      }
      f.push(`<span class="tn-f"><b>${esc(String(value))}</b>${esc(label)}`
        + (sub ? ` <span class="tn-sub">${esc(sub)}</span>` : '') + '</span>');
    };
    if (t.started) {
      /* Not the booking count again — the lede above already carries it, and
         a band that says 21 twice in eight words reads as a rendering fault. */
      fact('completed', fmt(t.completed),
        t.cancelled ? `${fmt(t.cancelled)} cancelled` : null);
      /* TRIP VALUE FIRST, then the part of it that is on record.
         ───────────────────────────────────────────────────────────────────
         This band led with the fares, which is a measurement of what we have
         been TOLD a price for and not of what the fleet did: at 20:07 Dubai
         on 2026-09-08 it stood at AED 2,874 over 664 bookings because 0 of
         the day's 596 Uber bookings had reached the weekly report yet, while
         7 September, walked overnight, stood at AED 35,965 over 675. The
         estimate that fills the gap, its rounding and the word "estimated"
         all live in ./today.js so this band and the phone cannot word it
         differently. */
      {
        const tv = tripValue(t, fmt, sourceLabel);
        if (tv.amount != null) {
          /* ' lb-hl': the strip's one emphasis, drawn locally (a rule and a
             weight step, no wash), so it does not count against the page's
             highlight budget (plan §3). The old band ignores the class. */
          fact('gross revenue', tv.estimated ? `\u2248 ${money(tv.amount)}` : money(tv.amount), tv.sub, ' lb-hl');
        }
      }
      /* The measured fares kept beside the estimate rather than replaced by
         it — an estimate with nothing to check it against is a number taken
         on faith. Dropped on a settled day, where it is the tile above. */
      if (t.expected != null && t.fares != null && t.priced) {
        fact('priced so far', money(t.fares), `on ${fmt(t.priced)} of ${fmt(t.bookings)} bookings`);
      } else if (t.expected == null && t.fares != null && t.priced) {
        fact('in fares', money(t.fares), `on ${fmt(t.priced)} of ${fmt(t.bookings)} priced so far`);
      }
      /* Money in, beside the fares rather than instead of them. The two differ
         because a fare is what the rider was charged and money in is what the
         fleet is credited with — Uber pays a net payout and its gross fares
         are not counted into this — so the sub-line names the halves instead
         of leaving a reader to wonder why one figure disagrees with the one
         next to it. Measured 5 September: AED 24,118 in, AED 6,110 of fares. */
      /* Still the mixed-basis figure: the strip moves to Net Revenue (est.)
         in R4 together with the phone's Today cell (docs/REVAMP-PLAN.md),
         because test/today_band.test.mjs holds the two shells to one module
         and the phone's move waits on decision RD6. */
      if (t.money != null) {
        fact('net earnings', money(t.money), moneyHalves(t) || null);
      }
      /* Why that ratio is low at breakfast and high by lunch — a schedule, not
         a hole. See FARES_LAG. */
      lag = t.priced != null && t.bookings != null && t.priced < t.bookings;
      fact('km', fmt(t.km));
      if (t.drivers != null) fact('out', fmt(t.drivers), `${fmt(t.vehicles)} cars`);
      /* A time, not a measure: no bold value in the old band, and in the
         livebar a cell whose figure is set a step quieter. */
      if (t.lastAt) {
        if (lb) fact('latest booking', timeStr(t.lastAt), null, ' lb-ts');
        else f.push(`<span class="tn-f tn-sub">latest booking ${esc(timeStr(t.lastAt))}</span>`);
      }
    } else {
      f.push('<span class="tn-quiet">no booking has landed yet on any channel</span>');
    }
    /* The other half of "live", and true whether or not a booking has landed:
       a fleet with no trips yet at 06:00 still has cars reporting. */
    if (t.fresh != null && t.tracked) {
      if (lb) fact('reporting now', fmt(t.fresh), `of ${fmt(t.tracked)} tracked`);
      else {
        f.push(`<span class="tn-f"><b>${fmt(t.fresh)}</b>reporting now`
          + ` <span class="tn-sub">of ${fmt(t.tracked)} tracked</span></span>`);
      }
    }
    const links = `<span class="tn-links"><a href="${href('day', t.day)}">the whole day \u2192</a>`
      + `<a href="#compare">against yesterday \u2192</a>`
      + `<a href="#live">live map \u2192</a></span>`;
    /* Whole fleet, both channels: /api/day takes a day and nothing else, so
       this cannot honour the chips above it and must not pretend to. */
    const fixed = 'Fares are the price on the bookings taken since midnight, not a share of a '
      + 'weekly statement.';
    const notes = [fixed, lag ? FARES_LAG : null,
      t.projectionBasis ? `Gross revenue is ${t.projectionBasis}.` : null,
      wiredNote(t, sourceLabel)].filter(Boolean);
    if (lb) {
      /* THE LIVEBAR. What the old band keeps in host.title — where a
         screenshot never shows it and a reader who does not hover never sees
         it — is set on the face of the strip: the scope caption beside the
         lede, because it is the one honesty note every other figure on the
         page does not need (they all follow the controls above; these do
         not), and the notes in a <details> that starts CLOSED, because four
         sentences open under the strip push "At a glance" past the fold at
         1440×900 (plan §3 Risks, THE FOLD). */
      host.innerHTML = `<div class="lb-top"><span class="tn-now"><span class="tn-dot" aria-hidden="true"></span>`
        + `${esc(todayLede(t))}</span>`
        + `<span class="lb-scope">${esc(allFleetsLabel())}, every channel \u2014 this strip does not follow the `
        + 'filters above.</span>'
        + `${links}</div><div class="lb-figs">${f.join('')}</div>`
        + `<details class="lb-notes"><summary>${countOf(notes.length, 'note')} on these figures</summary>`
        + notes.map((n) => `<p class="lb-note">${esc(n)}</p>`).join('') + '</details>';
    } else {
      host.innerHTML = `<span class="tn-now"><span class="tn-dot" aria-hidden="true"></span>`
        + `${esc(todayLede(t))}</span>${f.join('')}${links}`;
    }
    host.title = 'Today so far, across both fleets and every channel \u2014 this band '
      + 'does not follow the filters above it. Fares are the price on the bookings taken '
      + 'since midnight, not a share of a weekly statement.'
      + (lag ? `\n\n${FARES_LAG}` : '')
      + (t.projectionBasis ? `\n\nGross revenue is ${t.projectionBasis}.` : '')
      + (wiredNote(t, sourceLabel) ? `\n\n${wiredNote(t, sourceLabel)}` : '');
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
    const parts = newest ? [
      `updated ${timeStr(newest)}`,
      bad.length
        ? `<span style="color:var(--warn)">${countOf(bad.length, 'source')} need`
          + `${bad.length === 1 ? 's' : ''} attention</span>`
        : 'all sources healthy',
      oldest
        ? `<span class="dim">oldest: ${esc(sourceLabel(oldest[0]))}, ${
          ageH < 1 ? `${Math.round(ageH * 60)} min` : `${Math.round(ageH)}h`} ago</span>`
        : '',
    ] : null;
    host.innerHTML = !parts ? 'awaiting first collection'
      : shellContract()
        ? parts.filter(Boolean).join('<span class="fr-sep" aria-hidden="true"> \u00b7 </span>')
        : `${parts[0]}<br>${parts[1]}<br>${parts[2]}`;
    host.title = bad.length ? `Not ok: ${bad.map(sourceLabel).join(', ')}` : 'Every collector reported ok';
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
const XLSX_SECTIONS = new Set(['Money', 'Finance']);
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
const THEME_LABEL = { light: '☀ light', dark: '☾ dark', system: '◐ system' };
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
setInterval(() => { if (state.view === 'live') render(); }, 60000);
