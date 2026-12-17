/* Reconciliation: does what the platforms wired match what they said we earned?
   ─────────────────────────────────────────────────────────────────────────
   One row per month, with both sides of the identity the July 2026 ledger
   reconciliation proved to 0.7%:

       bank payout  ≈  on-trip net + tips + salik − cash collected

   The point of the page is the delta column: within a couple of percent the
   platform's numbers check out; beyond that, somebody has a question to ask.
   A month a statement surface no longer reaches shows a dash, never a zero —
   an expected payout of AED 0 would accuse the platform of not paying for
   work it simply never reported on.

   Two things every figure on this page depends on, and the page says both out
   loud rather than leaving them to be inferred.

   The SCOPE is the whole record. These rows are months; a thirty-day window
   spans two partial ones, and reconciling six days of July against July's bank
   payout is the very mismatch the delta column exists to catch. So the range
   selector is hidden here (see setHeader in app.js) and the span the numbers
   cover is printed where it used to sit — every tile and every row describes
   that same span.

   The COMPARISON is over driver-days, not months. The statement surface names
   some of the fleet's drivers and the bank figure names all of them, so the
   two figures the delta is made of are printed beside it rather than left to
   be assumed from the columns further left.

   Clicking a month opens the same table at day grain, because "August is 9%
   off" is only actionable once you can see WHICH days carry the gap — cash
   timing shows up as paired over/under days, a missing statement week as a
   run of dashes. */
import { empty, gapBars, hbars } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, note, pill, money, fmt, pct,
  countOf, plural, verdict, sourceLabel, dateStr, dayStr, contract, glance, secHead, absenceBand, pageFoot } from './ui.js';
import { qChan, href, state } from './data.js';

/* Why a money column can be empty for a whole year of months.
   ─────────────────────────────────────────────────────────────────────────
   The first version of this sentence said "the ledger only carries money from
   6 February 2026", which is true of the BANK side and wrong for these four
   columns. Measured on the live database:

     bank payout          6 Feb 2026 → 30 Aug 2026, 206 days, AED 2,105,263
     earnings components  August 2026 only — 0 rows for Feb–Jul

   driver_statement_day, which every on-trip figure here reads, is built by
   src/rollup.js from driver_earnings_component. So on-trip net, tips, Salik
   and cash collected exist for exactly the months whose payout BREAKDOWN was
   pulled, and that is one of thirteen. The bank column beside them is filled
   for seven, which is why the two sides disagree about how much history this
   page has — and why saying "the ledger starts in February" over a column
   that starts in August was worse than saying nothing. */
/* Two absences, opposite actions — and this sentence named the wrong one.
   ─────────────────────────────────────────────────────────────────────────
   It said a blank was "a month whose statement was never pulled", which reads
   as a backfill somebody forgot to run. It is not: Uber's earnings surface
   serves a ROLLING window of about 192 days that moves forward daily, so the
   months before it can never be fetched again by anyone. The page already says
   so correctly two hundred pixels further down; this sentence sat directly
   under the table and contradicted it, and proximity wins.

   It was also stale on its own terms — "collected for August 2026" while eight
   months carry a statement. Written from the record's own edge instead, so it
   cannot go out of date again. */
const MONEY_FROM = 'these figures come from Uber\u2019s payout breakdown, and that surface serves a '
  + 'rolling window of about 192 days which moves forward every day — so a blank here is a month '
  + 'the platform can no longer be asked about, not one whose statement nobody pulled. Earlier '
  + 'months are unknowable rather than zero.';

/* Counted here rather than inline so the rule can be checked directly: a
   caption that under-fires is invisible in a rendered page and obvious in a
   list of rows. `same` requires both values to exist — two days that are both
   blank repeat nothing, they are two absences. */
export function spreadRuns(rows) {
  const same = (a, b) => a != null && b != null && Number(a) === Number(b);
  let expected = 0; let bank = 0; let either = 0;
  for (let i = 1; i < rows.length; i += 1) {
    const e = same(rows[i].expected_payout, rows[i - 1].expected_payout);
    const b = same(rows[i].bank_payout, rows[i - 1].bank_payout);
    if (e) expected += 1;
    if (b) bank += 1;
    if (e || b) either += 1;
  }
  return { expected, bank, either };
}

const MONTH_LABEL = (m) => {
  const [y, mm] = String(m).split('-');
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+mm - 1]} ${y}`;
};

/* A figure that was not reported is an em-dash with the reason dimmed beside
   it, never 0 — absence and zero are different facts, and on a money page the
   difference is an accusation. */
const orDash = (v, why) => (v == null
  ? `<span class="dim">— ${esc(why)}</span>`
  : money(v));

/* The delta toned by how far the two sides sit apart: within ±2% is the
   agreement the July reconciliation achieved, ±10% is worth a look (usually
   cash banked in a different month), beyond that something is actually wrong
   or missing. */
/* Exported for the same reason spreadRuns is: the tone is a pure function of
   one row, and a rule about colour that can only be checked by driving a
   browser is a rule that goes unchecked. */
export const deltaPill = (r) => {
  if (r.delta == null) return '<span class="dim">—</span>';
  const off = r.delta_pct == null ? null : Math.abs(r.delta_pct);
  const sign = r.delta > 0 ? '+' : r.delta < 0 ? '−' : '±';
  const body = `${sign}${money(Math.abs(r.delta))}${off == null ? '' : ` · ${pct(off, 1)}`}`;
  /* A row Uber will no longer answer about in full is not a row with a
     discrepancy — it is a row with half a measurement, and colouring it red
     tells an operator to go and investigate a month that was fine.
     ─────────────────────────────────────────────────────────────────────
     The earner-payments surface serves a rolling ~192-day window. Measured on
     production 2026-09-02, where that edge falls on 22 February, the expected
     side steps at exactly that date: 3,687/day before the 15th, 8,894 for
     16–22, 19,571 from the 23rd — against a bank side flat at ~25,000 and the
     SAME 216 drivers throughout. February read +81.4% beside settled months
     at +13%, and nothing said why. Nothing can re-fetch those statements, so
     the only honest thing the page can do is stop calling it a discrepancy. */
  if (r.statement_partial) {
    return pill(body, 'dim', `${r.days_in_horizon} of ${r.days_total} days here are still inside `
      + 'Uber\u2019s rolling statement window, so the expected side is part of a month measured '
      + 'against a whole one — not a gap to investigate');
  }
  /* Where a known component of the gap could not be measured, the gap cannot
     be judged at the ordinary thresholds.
     ─────────────────────────────────────────────────────────────────────
     The endpoint's own note states the floor: Uber's supplier breakdown does
     not itemise the reimbursements — Salik, surcharges, airport fees — that
     the payout already contains, so on a month served only by GraphQL the
     expected side is missing money the bank side has, and the note puts that
     at 12-14%. A row whose salik column is empty is exactly such a month.

     Read from production 2026-09-02, every settled month was red: 12.8, 13.4,
     14.0, 14.2, 21.2, 28.2 per cent. Four of those six sit inside the band the
     page itself calls a floor, so red was carrying no information — the one
     thing a colour has to do is separate rows.

     The boundary sits just above the documented band rather than inside it, so
     a month at the top of the floor is not coloured as a fault. Beyond it the
     floor no longer explains the gap and the ordinary judgement resumes. */
  /* The compared span cuts a report period, so one side of this delta is an
     average and the other a measurement.
     ─────────────────────────────────────────────────────────────────────
     Measured on production 2026-09-02: the statement side for 1-6 September is
     one weekly report spread evenly — an identical AED 7,144 expected on every
     day — while the bank side measured 19,612 on the 1st and 12,409 on the
     2nd. The month tile compares the settled days, which is right, but that is
     53% of the week's bank total against two sevenths of the same week's
     statement. It read +111.2% over driver-days where both sides describe the
     same 229 people. Nothing is missing and nothing disagrees. */
  /* THE RUNNING UBER WEEK IS LEFT OUT, NOT SPREAD (CAL-M1b review). Since
     /api/reconcile takes only FILED statements, the open week's REST rows are
     no longer on the expected side as a weekly figure spread across its days
     — they are not on it at all, and its days are not compared. The sentence
     below said the opposite of what the row now holds, so a month carrying
     the running week says what it does hold. Counted days are not printed:
     the week's rows run to its Sunday, so the count includes days that have
     not happened. */
  if (r.period_cut && r.running_days) {
    return pill(body, 'dim',
      'This month holds the Uber week not filed yet. '
      + `${r.running_why || 'Uber has not filed a statement for this week yet'}, so its days are left `
      + 'out of the expected side and are not compared: the gap here is over the days Uber has filed. '
      + 'It settles when Uber files the week.');
  }
  if (r.period_cut) {
    return pill(body, 'dim',
      'This month is still inside an open report period. One side of it is a weekly report '
      + 'spread evenly across its days and the other has measured the days that have happened, '
      + 'so cutting both at today compares an average against a measurement. It settles when '
      + 'the period closes.');
  }
  const FLOOR_PCT = 15;
  const floorApplies = r.salik == null;
  if (floorApplies && off != null && off <= FLOOR_PCT) {
    return pill(body, off <= 2 ? 'ok' : 'warn',
      'This month has no salik figure, so the toll and surcharge reimbursements Uber pays but '
      + 'does not itemise are missing from the expected side and present in the bank side. The '
      + `note below puts that floor at 12-14%, and this gap is inside it.`);
  }
  const tone = off == null ? 'warn' : off <= 2 ? 'ok' : off <= 10 ? 'warn' : 'bad';
  return pill(body, tone, floorApplies && off != null
    ? 'This month has no salik figure, so part of this gap is the reimbursement floor the note '
      + 'below describes — but at this size the floor does not account for it.'
    : null);
};

/* The report window the money on this side was measured over.
   ─────────────────────────────────────────────────────────────────────────
   Both money tables spread a provider's report evenly across its days and
   record the divisor (sql/schema_v23.sql, sql/schema_v44.sql), and until now
   the page printed the quotient with nothing to say it was one. February 2026
   is what that hides: the payout column there is a WEEKLY report over 9-14
   February — AED 3,799.61 on each of six days — and then AED 25,998.71 on the
   15th, because the collector asks day by day only as far back as
   EARNER_DAY_HORIZON (src/sources/uber.js) and 2026-09-02 less 200 days is
   2026-02-14. The seam is the collection grid, to the day, and the row that
   straddles it was reading as a 194% overpayment.

   So a row says which basis it used: one report spread across its days, or —
   the case that matters — a column that mixes a measured day with a seventh
   of a week and cannot be added up as if it were either. */
const basis = (min, max, side) => {
  if (max == null || max <= 1) return '';
  const what = min !== max && min != null
    ? `${fmt(min)}- and ${fmt(max)}-day reports mixed`
    : `a ${fmt(max)}-day report spread`;
  return `<span class="dim" title="The provider filed this ${side} money on a report `
    + `window of ${min === max ? `${fmt(max)} days` : `${fmt(min)} to ${fmt(max)} days`}, `
    + 'and the table spreads a report evenly across the days it covers, so a figure at this '
    + 'grain is an allocation rather than a measurement of the row it sits on."> '
    + `· ${what}</span>`;
};

/* A full-period figure, with the part of it the comparison actually used shown
   beside it when the two differ. Without the second number a partly-matched
   row reads as a wild discrepancy instead of a partial answer. */
const withCompared = (full, compared, why) => {
  if (full == null) return orDash(null, why);
  const show = compared != null && Math.abs(compared - full) > 1;
  return `${money(full)}${show ? `<span class="dim"> · ${money(compared)} compared</span>` : ''}`;
};

/* Why nothing could be compared in this row. Three different absences, and
   they call for three different actions — chase the statement, chase the
   payout, or look at who is missing from one of them. */
const noMatchReason = (r) => {
  /* CAL-M1b: a day of the running Uber week has a REST figure and no filed
     statement, which is not the same absence as nothing at all. */
  if (r.ontrip_net == null) return r.running_days ? 'not filed by Uber yet' : 'no statement';
  if (r.bank_payout == null) return 'no payout reported';
  return 'no driver-day on both sides';
};

const COLS = (keyCol) => [
  keyCol,
  { label: 'Trips', key: 'trips', num: true,
    render: (r) => (r.trips == null ? '<span class="dim">—</span>' : fmt(r.trips)) },
  { label: 'On-trip net', key: 'ontrip_net', num: true,
    render: (r) => orDash(r.ontrip_net, r.running_days ? 'not filed by Uber yet' : 'no statement') },
  { label: 'Tips', key: 'tips', num: true, absent: MONEY_FROM, render: (r) => orDash(r.tips, '') },
  { label: 'Salik', key: 'salik', num: true, absent: MONEY_FROM, render: (r) => orDash(r.salik, '') },
  { label: 'Cash collected', key: 'cash_collected', num: true, absent: MONEY_FROM,
    render: (r) => orDash(r.cash_collected, '') },
  { label: 'Expected payout', key: 'expected_payout', num: true,
    /* "needs the statement" read as a task somebody could do. For every month
       before the retention edge there is nothing to do. */
    render: (r) => withCompared(r.expected_payout, r.expected_covered,
      'outside Uber\u2019s 192-day window')
      + basis(r.expected_period_days_min, r.expected_period_days, 'on-trip') },
  { label: 'Bank payout', key: 'bank_payout', num: true,
    /* The part of an open month that has not happened yet, named. Uber writes
       a whole weekly period's rows the moment the period opens, so the current
       month's bank figure carries days still in the future — on production
       AED 26,398 of September's 54,227, which is why clicking the row showed
       half the money. The day view already excludes those days; the month row
       now says how much of itself they are. */
    render: (r) => withCompared(r.bank_payout, r.bank_covered, 'no payout reported')
      + basis(r.bank_period_days_min, r.bank_period_days, 'bank')
      + (r.bank_accrued
        ? `<span class="dim" title="${countOf(r.accrual_days, 'day')} of this month dated after today — Uber `
          + `writes a whole weekly period when it opens, so this much of the month is a forward `
          + `projection rather than money already wired"> · ${money(r.bank_accrued)} not yet paid</span>`
        : '') },
  { label: 'Δ bank − expected', key: 'delta', num: true, absent: MONEY_FROM, render: deltaPill },
  /* The column that explains the one before it. A delta drawn over 53 of the
     189 drivers the bank paid that day is a different claim from one drawn
     over all of them, and the number is the difference between "the platform
     underpaid" and "we hold a third of the statement". */
  { label: 'Compared over', key: 'matched_pairs',
    render: (r) => (r.matched_pairs
      ? `<span class="dim">${fmt(r.matched_drivers)} of ${fmt(r.bank_drivers)} drivers`
        + ` · ${fmt(r.matched_days)} day${r.matched_days === 1 ? '' : 's'}</span>`
      : `<span class="dim">— ${esc(noMatchReason(r))}</span>`) },
];

/* The page's headline, as a pure function of the endpoint's answer.
   ─────────────────────────────────────────────────────────────────────────
   The verdict band used to re-derive its own gap from the rows: every row
   carrying both an expected_covered and a bank_covered was summed, and the
   difference became the first and largest number on the page. That predicate
   is not the endpoint's. api/reconcile_routes.js:594 reconciles a row only
   when `r.delta != null && !r.statement_partial && !r.period_cut` — a row can
   carry both halves and still be marked not comparable, because Uber will no
   longer serve part of that month's statement (statement_partial) or because
   the compared span cuts an open report period so one side is a weekly
   average and the other a measurement (period_cut). The page greys exactly
   those rows in the table, and the banner above them added them back.

   Measured on production 2026-09-05, /api/reconcile over every month on
   record: totals.delta 117,563.54 over totals.reconciled_rows 6, against a
   locally re-derived 400,593.74 over 8 rows. So the banner read AED 400,594
   and "8 months of 24 can be reconciled at all" roughly 150 pixels above a
   Gap tile reading +AED 117,564 over "6 months" — the same screen, the same
   quantity, 3.4x apart, with the banner overstating platform variance by
   re-adding the two months the page itself greys out. An operator would have
   been chasing Uber for AED 283k of apparent overpayment that is entirely
   this product's own collection horizon.

   This is the second time this band has drifted from the tile beneath it. The
   first was the same mistake one step earlier — it subtracted whole-month
   bank_payout from statement-limited expected_payout and read AED 664,898
   against a Gap tile showing AED 625,589, the 39,309 being money wired on days
   the statement never reached, AED 21,520 of it from 6-8 February alone. That
   round moved the band onto the covered halves and stopped there, which fixed
   the arithmetic and left the row SET wrong. Deriving anything here is the
   defect; the endpoint is the only place that knows which rows it reconciled.

   That first round is also where this page's oldest measurement comes from,
   and it is worth keeping in front of whoever edits this function next. The
   comment at api/reconcile_routes.js:118 records what deriving a gap from
   two differently-scoped columns cost the last time: a whole-month statement
   compared against a whole-month bank payout — "a month whose statement held
   one week read as the platform overpaying by 1,449%". Every drift this band
   has had is the same shape, one level up: two figures over two different row
   sets, subtracted anyway.

   The fix is to stop deriving: the gap is t.delta, the count is
   t.reconciled_rows, and the two halves are t.bank_covered and
   t.expected_covered — which is what the Gap tile a few lines below already
   reads, so the two can no longer drift. And the rows the endpoint excluded
   are named in the sub-line rather than silently dropped, because a headline
   that quietly leaves two months out is the same failure pointing the other
   way — the reader has to be told which months are missing from it and why.

   Exported because the branch is the thing worth testing: nothing in a
   rendered band distinguishes "the page computed this" from "the page
   computed the wrong set and printed a plausible number". */
export function headlineVerdict(d, month = null) {
  const t = (d && d.totals) || {};
  const rows = (d && d.rows) || [];
  const periods = rows.length;
  const unit = month ? 'day' : 'month';
  const withExpected = rows.filter((r) => r.expected_payout != null).length;
  const withBank = rows.filter((r) => r.bank_payout != null).length;

  /* The endpoint's own figures, verbatim. `comparable` is how many periods it
     reconciled and `gap` is the delta it measured over exactly those; when it
     reconciled nothing, delta is null and there is no gap to print. */
  const comparable = Number(t.reconciled_rows) || 0;
  const gap = comparable && t.delta != null ? Number(t.delta) : null;
  const excluded = Number(t.not_comparable_rows) || 0;
  const reasons = Array.isArray(t.not_comparable_reasons) ? t.not_comparable_reasons : [];
  /* The third exclusion, which this band named for nobody.
     ─────────────────────────────────────────────────────────────────────
     api/reconcile_routes.js:544 splits the rows before it splits them into
     comparable and not: `settled = rows.filter((r) => !r.accrual)`, and only
     the settled ones are counted into reconciled_rows and
     not_comparable_rows. An accrual row is a DAY dated after today — Uber
     writes a whole weekly payout period the moment it opens, so a period
     running to the 30th writes rows for the 26th onward on the 25th. Both
     halves of such a day are the same forward projection, which is why
     api/reconcile_routes.js:536 nulls its delta outright.

     So an accrual row is dropped BEFORE the not-comparable bookkeeping ever
     sees it, and totals.accrual_rows is the only place it is counted. This
     band read the other two counters and not that one, which made the
     sub-line's arithmetic unresolvable on the exact view the drill-down
     opens. Measured on production 2026-09-05, /api/reconcile?month=2026-09:

       rows 30   reconciled_rows 5   not_comparable_rows 0   accrual_rows 25
       6 days carry an expected payout, 6 carry a bank payout

     The band claimed "5 days of 30 can be reconciled at all" over a sentence
     saying six days carry each side and that both sides are what it takes —
     six against five, with nothing on screen accounting for the sixth. That
     sixth is 6 September, AED 14,061.78 expected against AED 12,673.86 bank,
     a day that has not happened. Twenty-five rows in the table below it were
     in the same position and the page said nothing about any of them: the
     rule this round is built on is that an excluded row is SHOWN as excluded,
     and half of it had been applied. */
  const accrued = Number(t.accrual_rows) || 0;

  /* Named, not counted away. The endpoint hands back one reason per distinct
     cause; joined into the sentence they read as the two sentences an
     operator needs — "we cannot fetch it" and "it is not finished yet" — and
     neither of them is a discrepancy anybody can act on.

     "left out of the figure above" was the wording here, and it is false in
     the state below where there is no figure above — when nothing reconciles,
     the band prints "0 of 24 comparable" rather than a gap. A reason that is
     wrong in one of the two states it renders in is the failure this round is
     about, so the clause names the comparison instead, which is true in
     both. */
  const why = reasons.length
    ? ` ${plural(excluded, 'It is', 'They are')} left out of the comparison because `
      + `${reasons.join(', and ')} — `
      + `${reasons.length === 1 ? 'which is not' : 'none of which is'} a discrepancy to chase.`
    : '';
  /* "A further" counts on from a figure that has to exist. With
     reconciled_rows 0 and not_comparable_rows 2 the sentence read "Nothing in
     this range can be reconciled … A further 2 months carry both sides and
     still cannot be compared" — further than the nothing, which invites the
     reader to look for the periods the further ones are further than. In that
     state the excluded rows are not an addition to the comparison, they ARE
     the whole of what could have been compared, so the clause says so. */
  const held = excluded
    ? (comparable
      ? ` A further ${countOf(excluded, unit)} ${plural(excluded, 'carries', 'carry')} both sides `
        + `and still cannot be compared.${why}`
      : ` Even the ${countOf(excluded, unit)} that ${plural(excluded, 'carries', 'carry')} both `
        + `sides cannot be compared.${why}`)
    : '';
  /* The accrual rows, in the same shape the not-comparable ones are named in:
     how many, and the reason, said as the reason it is rather than as a gap
     nobody measured. They are always the tail of a day-grain range — the
     predicate is `k > TODAY` — and always absent at month grain, where an
     open month carries its accrual inside the row instead. */
  const ahead = accrued
    ? ` The last ${countOf(accrued, unit)} of the range ${plural(accrued, 'has', 'have')} not `
      + `happened yet — Uber writes a whole weekly payout period the moment it opens, so both `
      + `sides of ${plural(accrued, 'that one', 'those')} are the same forward projection rather `
      + `than a measurement. ${plural(accrued, 'It is', 'They are')} shown in the table below and `
      + `left out of every total above.`
    : '';

  return {
    claim: comparable
      ? `${countOf(comparable, unit)} of ${fmt(periods)} can be reconciled at all`
      : 'Nothing in this range can be reconciled',
    figure: gap != null ? money(gap) : `0 of ${fmt(periods)}`,
    unit: gap != null ? (gap >= 0 ? 'more wired than owed' : 'less wired than owed') : 'comparable',
    tone: gap != null ? (Math.abs(gap) > 1000 ? 'warn' : null) : 'warn',
    meta: `${fmt(periods)} ${plural(periods, unit)} on record`,
    /* Said once. This read "only where both exist is there anything to
       compare" and then, one clause later, "A further 2 months carry both
       sides and still cannot be compared" — defensible only if you are
       already reading the first as a necessary condition rather than a
       sufficient one, and a flat contradiction to anybody who is not. The
       first clause now states the necessity it meant. */
    sub: `${fmt(withExpected)} ${plural(withExpected, unit)} carry an expected payout and `
      + `${fmt(withBank)} carry a bank payout — the two are collected from different surfaces, `
      + `and a ${unit} needs both sides before it can be compared at all.${held}${ahead}`,
    /* The two numbers the band is made of, so a test can assert the band
       against the endpoint rather than against the sentence it renders. */
    gap,
    comparable,
    excluded,
    accrued,
  };
}

export async function renderReconcile(root, month) {
  root.innerHTML = '';
  if (month != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return empty(root, 'A month page address looks like #reconcile/2026-08.');
  }
  const host = el('div', 'stack'); root.append(host); loading(host);

  /* The window selector does not apply here — the whole record is the point of
     a reconciliation — but the platform and fleet filters do, and the endpoint
     answers for one platform when one is chosen. */
  /* Through qChan, which is where the platform and fleet chips already come
     from and — the part that matters here — omits the '?' when there is
     nothing after it. This built its own query string, so with no chip chosen
     it asked for "/api/reconcile?": one character away from the key
     api/warm.js fills, and therefore a guaranteed cache miss on the page's own
     default view, of the heaviest read in the product. api/cache.js keys on
     the whole originalUrl; data.js has had this guard since the same bug cost
     /api/coverage its warm entry. */
  /* The last day of a 'YYYY-MM' month, without a Date. new Date(y, m, 0) would
     answer in the reader's timezone, and every day key in this product is
     Dubai's — the exact class of bug test/server_day_keys.test.mjs forbids on
     the server side. */
  const monthEnd = (m) => {
    const [y, mo] = String(m).split('-').map(Number);
    const len = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28,
      31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    return `${m}-${String(len).padStart(2, '0')}`;
  };
  const d = await qChan('/api/reconcile', month ? { month } : {});
  host.innerHTML = '';

  if (month) {
    host.append(el('p', 'cap',
      `<a class="lnk" href="${href('reconcile')}">← All months</a> · ${esc(MONTH_LABEL(month))}, day by day`));
  }
  if (!d.rows.length) {
    return empty(host, month
      ? `Nothing recorded in ${MONTH_LABEL(month)} — no trips, no statement, no payout.`
      : 'Nothing to reconcile yet: no trips, statements or payouts on record.');
  }

  /* The span every figure below covers, said once, in the words the rows are
     keyed in. This is the sentence the range selector used to contradict. */
  const span = month ? MONTH_LABEL(month)
    : d.rows.length === 1 ? MONTH_LABEL(d.rows[0].m)
      : `${MONTH_LABEL(d.rows[0].m)} → ${MONTH_LABEL(d.rows[d.rows.length - 1].m)}`;
  const over = `over ${span}`;

  const t = d.totals;
  /* Each of these two totals covers a different part of the window, and both
     tiles said "over Aug 2025 -> Aug 2026". Expected payout needs a collected
     payout BREAKDOWN and exists for one month of thirteen; Bank payout needs
     only a statement and exists for seven. So AED 24,500 sat beside
     AED 2,108,697 under identical captions, inviting a comparison of one month
     against seven. Each tile now states its own coverage. */
  const periods = d.rows.length;
  const unit = month ? 'day' : 'month';
  const withExpected = d.rows.filter((r) => r.expected_payout != null).length;
  const withBank = d.rows.filter((r) => r.bank_payout != null).length;
  const coverage = (n) => (periods && n < periods
    ? `over the ${countOf(n, unit)} of ${fmt(periods)} that ${plural(n, 'carries', 'carry')} one`
    : over);
  /* Reconciliation compares what the platforms WIRED against what their own
     statements say they owed — and the honest headline is how many of the
     periods can be compared at all. Expected payout needs a collected payout
     breakdown and exists for one month of thirteen; bank payout needs only a
     statement and exists for seven. A page that leads with a variance computed
     over the overlap invites it to be read as the whole year's.

     Every number in the band comes from headlineVerdict above, which reads the
     endpoint's own totals rather than re-deriving them from the rows — see the
     block comment there for the 3.4x overstatement that cost. */
  /* Under the page contract (plan §4 reconcile, and the review's
     correction): 00 holds the verdict and the tiles; the gap's judgement
     (deltaPill — the salik floor, a partial statement, a cut period) is its
     opening line; charts 01–04 before the tables; the notes as a † band. */
  const ak = contract();
  const AKB = ak ? el('section', 'cband') : null;
  if (ak) { AKB.append(secHead('00', 'At a glance', span)); host.append(AKB); }
  verdict(ak ? AKB : host, headlineVerdict(d, month));
  if (ak) reconcileGlance(AKB, d, month, over);

  if (!ak) host.append(kpiRow([
    { label: 'Trips', value: t.trips != null ? fmt(t.trips) : '—',
      sub: `bookings ${over}` },
    { label: 'Expected payout', value: t.expected_payout != null ? money(t.expected_payout) : '—',
      sub: `on-trip net + tips + salik − cash, ${coverage(withExpected)}` },
    { label: 'Bank payout', value: t.bank_payout != null ? money(t.bank_payout) : '—',
      sub: `what the platforms report having paid, ${coverage(withBank)}` },
    /* The two figures the gap is the difference of, and how much of the record
       they cover. The Gap tile used to sit beside a bank total spanning every
       month while measuring one — two scopes in one row of tiles, with nothing
       on screen to tell them apart. */
    { label: 'Compared over', value: t.matched_pairs ? fmt(t.matched_pairs) : '—',
      sub: t.matched_pairs
        ? `${plural(t.matched_pairs, 'driver-day')} both sides describe, in `
          + `${countOf(t.reconciled_rows, month ? 'day' : 'month')}`
        : 'no driver-day is described by both sides' },
    { label: 'Gap', html: t.delta == null ? '<span class="dim">—</span>' : deltaPill(t),
      sub: t.delta == null
        ? 'nothing reconcilable: the two sides never describe the same driver on the same day'
        : `${money(t.bank_covered)} banked against ${money(t.expected_covered)} expected, `
          + 'on those driver-days alone' },
  ]));

  const mp = month
    ? panel(`${MONTH_LABEL(month)}, day by day`,
      'The same identity at day grain. A dash is a day the source in question reported nothing.')
    : panel('Month by month',
      `Every month on record — ${span} — all platforms combined unless the platform filter `
      + 'narrows it. The date range at the top of the page does not apply to a table of months, '
      + 'so it is not offered here. Click a month for its days.');

  const keyCol = month
    ? { label: 'Day', key: 'd',
      render: (r) => `<a class="lnk" href="${href('day', r.d)}" title="Everything recorded on this day">${esc(r.d)}</a>` }
    : { label: 'Month', key: 'm',
      render: (r) => `<a class="lnk" href="${href('reconcile', r.m)}" title="This month, day by day">${esc(MONTH_LABEL(r.m))}</a>` };

  // Newest first for the monthly view — reconciliation starts from the latest
  // statement — and calendar order inside a month, which is how a month reads.
  const rows = month ? d.rows : [...d.rows].reverse();
  if (ak) reconcileCharts(host, d, month, { coverage, withExpected, withBank });
  mp.body.append(tableFrom(rows, COLS(keyCol),
    { sortable: true, sortId: month ? 'recon-days' : 'recon-months' }));
  /* Why consecutive days are byte-identical, and why this used to say so far
     too rarely.
     ─────────────────────────────────────────────────────────────────────────
     A report period is weekly and the day grain spreads it evenly across its
     days, so seven rows carrying the same figures are ONE report, not seven
     days that happened to match, and a reader reconciling them one at a time
     is checking the same number seven times.

     The test for that demanded the bank column AND the on-trip column repeat
     together — and the two sides are collected on different grids, so the
     moment the payout side gains a daily measurement the statement beside it
     is still a seventh of a week and the caption goes silent on exactly the
     rows that need it. Measured on production 2026-09-02: February 2026
     carries seventeen days whose expected side repeats the day before and six
     whose bank side does, eighteen days in all, and the caption said six;
     September carries five and the caption said three. Either side repeating
     is one report wearing several hats, so each is counted and named. */
  if (month) {
    const runs = spreadRuns(rows);
    if (runs.either) {
      mp.body.append(el('p', 'cap',
        `${countOf(runs.either, 'day')} here `
        + `${plural(runs.either, 'repeats', 'repeat')} the figures of the day before — `
        + `${fmt(runs.expected)} on the expected side, ${fmt(runs.bank)} on the bank side. `
        + 'That is not a coincidence: a platform reports by the WEEK, and a weekly report spread '
        + 'across its days gives every day in the period the same numbers. Reconcile a period, '
        + 'not a day.'));
    }
  }
  host.append(mp.panel);

  /* ── the statements themselves, undivided ───────────────────────────────
     Everything above this point is monthly, and a month cannot be checked
     against a bank statement. Uber's weeks run Monday to Sunday and are wired
     the following Monday, so August 2026's five credits pay for work from 27
     July to 30 August. Reconciling the August 2026 ENBD (Ecosine) and ADCB
     (Egari) statements against this product: asked for calendar August the
     day-spread total is AED 428,084 against AED 440,445 actually received, the
     dashboard 2.8% LOW; asked for 27 Jul – 30 Aug it is AED 465,924 against
     the same AED 440,445, now 5.8% HIGH. Same data, opposite conclusions,
     because both windows cut through a statement at each end.

     sql/schema_v23.sql is explicit that the even day-spread "is exact whenever
     the window contains whole periods" — so this panel shows the periods
     whole, marks the ones the window cuts, and totals only the ones it does
     not. That total is the number a bank line can be put against. */
  {
    const rp = await qChan('/api/reconcile/periods', month
      ? { from: `${month}-01`, to: monthEnd(month) } : {}).catch(() => null);
    if (rp && rp.rows && rp.rows.length) {
      const sp = panel('What each statement said',
        'The provider\u2019s own figure for each pay period, undivided \u2014 this is what a bank '
        + 'line matches against. A month never does: the period runs Monday to Sunday and is wired '
        + 'the following week.');
      const rt = rp.totals || {};
      sp.body.append(tableFrom(rp.rows, [
        { label: 'Period', key: 'period_start',
          render: (r) => `${esc(r.period_start)} \u2192 ${esc(r.period_end)}`
            + (r.period_days !== 7
              ? `<span class="dim" title="not a full week — a caller assuming seven days would `
                + `mis-align this one"> ${esc(String(r.period_days))}d</span>` : '') },
        { label: 'Channel', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) },
        { label: 'Fleet', key: 'fleet_id',
          render: (r) => (r.fleet_id ? esc(r.fleet_id)
            : '<span class="ent-off" title="this statement is not attributed to a fleet">—</span>') },
        { label: 'Drivers', key: 'drivers', num: true, render: (r) => fmt(r.drivers) },
        { label: 'Net', key: 'net', num: true, render: (r) => money(r.net) },
        { label: 'Of which cash', key: 'cash', num: true,
          render: (r) => (r.cash == null
            ? '<span class="ent-off" title="this statement reports no cash split">—</span>'
            : money(r.cash)) },
        /* The whole point of the column: a period the window cuts contributes a
           fraction of itself to every monthly figure above, and cannot be put
           against a bank line at all. */
        { label: 'Complete', key: 'whole',
          render: (r) => (r.whole ? pill('whole', 'ok')
            : `<span class="tag warn" title="this pay period is cut by the edge of the window, so `
              + `only part of it is inside any total above — it cannot be matched to a bank line">`
              + 'cut by the window</span>') },
      ], { compact: true, sortable: true, sortId: 'stmtperiods',
        defaultSort: { key: 'period_start', dir: 'desc' } }));
      /* The provider reports the same money at more than one grain, and the
         panel has to say which one the total is over — otherwise a reader
         adds the two tables in their head, which is exactly the arithmetic
         that produced AED 832,911 against a bank month of AED 440,445. */
      if ((rp.grains || []).length > 1) {
        sp.body.append(note(
          `This channel reports the same money at ${countOf(rp.grains.length, 'grain')}: `
          + rp.grains.map((g) => `${countOf(g.periods, 'period')} of `
            + `${countOf(g.period_days, 'day')} totalling ${money(g.net)}`).join(', ')
          + `. They describe the same drivers over the same days, so they do not add. `
          + `Everything below is over the finest of them (${countOf(rp.finest_grain, 'day')}), `
          + 'which is the one the payout tables themselves prefer.', 'warn'));
      }
      sp.body.append(el('p', 'cap',
        `${countOf(rt.whole_periods || 0, 'pay period')} `
        + `${plural(rt.whole_periods || 0, 'falls', 'fall')} entirely inside this window and `
        + `${plural(rt.whole_periods || 0, 'totals', 'total')} `
        + `<b>${esc(money(rt.net_whole_periods))}</b>. That is the figure to check a bank `
        + 'statement against.'
        + (rt.cut_periods
          ? ` ${countOf(rt.cut_periods, 'other period')} `
            + `${plural(rt.cut_periods, 'is', 'are')} cut by the window edge; `
            + `counting ${plural(rt.cut_periods, 'it', 'them')} would add `
            + `${money((rt.net || 0) - (rt.net_whole_periods || 0))} of work the window only `
            + 'partly contains.'
          : '')));
      host.append(sp.panel);
    }
  }

  host.append(el('p', 'cap', esc(d.note)));
  /* The horizon this note described was the REST feed's, and Uber has two.
     ─────────────────────────────────────────────────────────────────────────
     "answers for the CURRENT payment period and returns an empty list for
     every older window" was true of api.uber.com's earner-payments surface,
     and it is still true of it. It stopped describing this page the day the
     supplier GraphQL breakdown started filling the same table: that surface
     answers for as far back as Uber retains, which is a rolling window of
     about 192 days, and it is why seven months now carry an on-trip figure on
     both fleets where six did not before. A note claiming the column "grows a
     week at a time from here" sat directly beneath thirteen months of it. */
  host.append(note(
    'A gap between bank and expected is usually timing, not theft: cash a driver banked in the '
    + 'neighbouring month, and per-trip surcharges the statement mapping deliberately leaves '
    + 'unguessed. The on-trip side reaches only as far back as the platform statement surfaces '
    + 'do. Uber’s reaches about 192 days — a rolling retention window that moves forward daily, '
    + 'so the oldest month on this table loses its statement a little at a time and can never '
    + 'get it back. Earlier months show “—”, which means unknowable, not zero.'));
  if (ak) reconcileAbsence(host, d, month);
}

/* ── #reconcile under the page contract ────────────────────────────────────
   00: the verdict's claim and figure (headlineVerdict, unchanged), the
   gap's judgement as the opening line — deltaPill, with the salik floor and
   the partial-statement and cut-period rules — then the gap in the latest
   comparable period (the hero), the bank side that period, compared over,
   trips. 01 what the statement expects and what the bank paid, per period
   (the two totals and their coverage in its caption) · 02 is the gap
   closing · 03 what the expectation is built from · 04 every period on
   record, a period that filed no money row outlined and a period the window
   cuts hatched · the tables, unchanged · † months that cannot be compared,
   what "bank" means here, salik not seen, the statement horizon.
   DEVIATION: the plan's hero "bank paid over statement" is the verdict's own
   figure, so under ruling 7 it is the band's opening line and not a tile;
   the bank side's change is said in words (a bigger payout is not better on
   a page whose question is agreement). NOT BUILT: "channels answering" (the
   plan marks it as needing a new endpoint). */
const labelOf = (r, month) => (month ? dayStr(r.d) : MONTH_LABEL(r.m));
/* COMPARABLE by the endpoint's own rule (api/reconcile_routes.js reconciles
   a row only when delta != null && !statement_partial && !period_cut), not
   by "has a delta". The first draft took the latest row with a delta_pct and
   led the band with September's +20.2% — a month the window cuts, which the
   endpoint itself leaves out, and which headlineVerdict says "cannot be
   compared" one line above (production, 2026-09-24). */
const comparableRow = (r) => r.delta != null && r.delta_pct != null && !r.statement_partial && !r.period_cut;
function reconcileGlance(band, d, month, over) {
  const t = d.totals || {};
  const unit = month ? 'day' : 'month';
  const cmp = d.rows.filter(comparableRow);
  const last = cmp[cmp.length - 1] || null;
  const prev = cmp[cmp.length - 2] || null;
  if (t.delta != null) {
    const line = el('p', 'cap rc-gapline');
    line.innerHTML = `<b>Bank paid over statement</b> ${deltaPill(t)} · ${esc(money(t.bank_covered))} banked against `
      + `${esc(money(t.expected_covered))} expected, on the driver-days both sides describe`;
    band.append(line);
  }
  const tiles = el('div'); band.append(tiles);
  glance(tiles, [
    last ? { label: `The gap in ${labelOf(last, month)}`, value: `${last.delta_pct > 0 ? '+' : last.delta_pct < 0 ? '−' : ''}${pct(Math.abs(last.delta_pct), 1)}`, hero: true,
      sub: `${money(last.bank_covered)} banked against ${money(last.expected_covered)} expected`,
      delta: prev ? { value: Math.abs(last.delta_pct) - Math.abs(prev.delta_pct), invert: true, unit: 'points',
        of: `against ${labelOf(prev, month)}`, d: 1 } : { value: null, na: `not compared: no earlier ${unit} can be reconciled` },
      spark: cmp.map((r) => Math.abs(+r.delta_pct)) }
      : { label: 'The gap', hero: true, na: `no ${unit} here has both sides describing the same driver-days` },
    last ? { label: `Bank paid in ${labelOf(last, month)}`, value: money(last.bank_covered),
      sub: prev ? `${last.bank_covered >= prev.bank_covered ? '+' : '−'}${money(Math.abs(last.bank_covered - prev.bank_covered))} against ${labelOf(prev, month)} — neither better nor worse`
        : 'the only period both sides describe' }
      : { label: 'Bank paid', na: `no ${unit} here can be compared` },
    { label: 'Compared over', value: t.matched_pairs ? fmt(t.matched_pairs) : null,
      ...(t.matched_pairs ? { sub: `${plural(t.matched_pairs, 'driver-day')} both sides describe, in ${countOf(t.reconciled_rows, unit)}` }
        : { na: 'no driver-day is described by both sides' }) },
    { label: 'Trips', value: t.trips != null ? fmt(t.trips) : null,
      ...(t.trips != null ? { sub: `bookings ${over}` } : { na: 'no trip is on record' }) },
  ]);
}
function reconcileCharts(host, d, month, { coverage, withExpected, withBank }) {
  const t = d.totals || {};
  const unit = month ? 'day' : 'month';
  const one = state.platform || null;
  const col = one ? `--c-${String(one).toLowerCase()}` : '--ink';
  const p1 = panel(`What the statement expects, and what the bank paid, ${month ? 'day' : 'month'} by ${unit}`,
    'Bars are the bank side on the driver-days both sides describe; the line is what the statement says was owed on those same days.', 'recon-pair');
  host.append(p1.panel);
  gapBars(p1.body, d.rows.map((r) => ({ x: `${labelOf(r, month)}${r.statement_partial || r.period_cut ? ' †' : ''}`,
    bank: r.bank_covered, expected: r.expected_covered, gap: r.bank_covered == null || r.expected_covered == null })),
  { x: 'x', y: 'bank', label: 'banked', color: col, gapKey: 'gap', gapLabel: 'the two sides do not describe the same driver-days here',
    bucketNoun: `${unit}s`, inProgress: false, secondary: 'expected', secondaryLabel: 'expected',
    secondaryLine: { color: '--grey', label: 'expected' }, valueFmt: (v) => money(v) });
  p1.body.append(el('p', 'cap', esc(`Expected payout ${t.expected_payout != null ? money(t.expected_payout) : '—'} `
    + `(on-trip net + tips + salik − cash, ${coverage(withExpected)}) · bank payout ${t.bank_payout != null ? money(t.bank_payout) : '—'} `
    + `(what the platforms report having paid, ${coverage(withBank)}). † a statement that is partial, or a period the window cuts.`)));
  if (month) {
    const runs = spreadRuns(d.rows);
    if (runs.either) {
      p1.body.append(el('p', 'cap', esc(`Plateaus are the grain: ${countOf(runs.either, 'day')} repeat the day before `
        + `(${fmt(runs.expected)} expected, ${fmt(runs.bank)} bank) because a weekly report is spread evenly across its days — `
        + 'a run of equal bars is one report, not days that happened to match.')));
    }
    return;
  }

  const g = el('div', 'grid g2'); host.append(g);
  const p2 = panel('Is the gap closing?', `Bank over expected, per comparable ${unit}.`, 'recon-trend');
  const p3 = panel('What the expectation is built from', 'Over the whole record here — the four netted.', 'recon-built');
  g.append(p2.panel, p3.panel);
  const cmp = d.rows.filter(comparableRow);
  if (!cmp.length) empty(p2.body, `No ${unit} here can be compared.`);
  else hbars(p2.body, cmp.map((r) => ({ label: labelOf(r, month), n: +r.delta_pct })),
    { signed: true, color: '--mk-fill', negColor: '--mk-neg', valueFmt: (v) => pct(v, 1) });
  const held = d.rows.filter((r) => r.delta != null && !comparableRow(r));
  if (held.length) {
    p2.body.append(el('p', 'cap', esc(`Left out, as the endpoint leaves them out: ${held.map((r) => `${labelOf(r, month)} `
      + `(${r.period_cut ? (r.running_days ? 'the Uber week in it is not filed yet' : 'the window cuts it')
        : 'its statement is partial'})`).join(', ')}.`)));
  }
  const parts = [['On-trip net', t.ontrip_net], ['Tips', t.tips], ['Salik', t.salik],
    ['Cash already taken', t.cash_collected == null ? null : -Math.abs(t.cash_collected)]].filter(([, v]) => v != null);
  if (!parts.length) empty(p3.body, 'No statement figure is on record here.');
  else {
    hbars(p3.body, parts.map(([label, n]) => ({ label, n: +n })), { signed: true, color: '--mk-fill', negColor: '--mk-neg', valueFmt: (v) => money(v) });
    p3.body.append(el('p', 'cap', esc(`Netted: ${t.expected_payout != null ? money(t.expected_payout) : 'not computable'} expected.`)));
  }
  const p4 = panel(`Every ${unit} on record`, `The bank side, ${unit} by ${unit}. An outline is a ${unit} no payout was reported for; a hatched bar is a period the window cuts.`, 'recon-all');
  host.append(p4.panel);
  gapBars(p4.body, d.rows.map((r) => ({ x: labelOf(r, month), bank: r.bank_payout, none: r.bank_payout == null, cut: !!r.period_cut })),
    { x: 'x', y: 'bank', label: 'bank payout', color: col, gapKey: 'none', gapLabel: 'no payout reported', bucketNoun: `${unit}s`,
      inProgress: false, hatchIf: (r) => r.cut, hatchNote: 'a period the window cuts — part of it only', valueFmt: (v) => money(v) });
}
function reconcileAbsence(host, d, month) {
  const t = d.totals || {};
  const unit = month ? 'day' : 'month';
  const reasons = Array.isArray(t.not_comparable_reasons) ? t.not_comparable_reasons : [];
  const noCmp = d.rows.filter((r) => r.delta == null).length;
  const noSalik = d.rows.filter((r) => r.salik == null).length;
  const absHost = el('div'); host.append(absHost);
  absenceBand(absHost, [
    { label: `${unit[0].toUpperCase()}${unit.slice(1)}s that cannot be compared`, hl: true, fig: `${fmt(noCmp)} of ${fmt(d.rows.length)}`,
      why: reasons.length ? reasons.map((r) => (typeof r === 'string' ? r : `${r.n ?? r.count ?? ''} ${r.reason ?? r.why ?? ''}`.trim())).join('; ')
        : 'A period is compared only where both sides describe the same driver on the same day.' },
    { label: 'What "bank" means here', fig: 'The platform\u2019s report',
      why: 'The bank side is the platform\u2019s own payout report, not a bank-statement feed — no bank account is read by this product.' },
    { label: 'Salik', fig: noSalik ? `not seen in ${fmt(noSalik)}` : 'Seen throughout', why: noSalik
      ? `${countOf(noSalik, unit)} carry no salik figure, so the expectation there leaves tolls out rather than counting them as nought.`
      : 'Every period here carries a salik figure.' },
    /* The endpoint's own horizon ({ days, from }), never a hard-coded one. */
    { label: 'The statement horizon', fig: d.statement_horizon?.days ? countOf(d.statement_horizon.days, 'day') : null,
      none: 'Not stated',
      why: d.statement_horizon?.from ? `Nothing before ${dateStr(d.statement_horizon.from)} can be asked for now: ${MONEY_FROM}`
        : `The answer carried no horizon; ${MONEY_FROM}` },
  ]);
  pageFoot({ colophon: ['The whole record', month ? MONTH_LABEL(month) : `${fmt(d.rows.length)} months`] }, host);
}
