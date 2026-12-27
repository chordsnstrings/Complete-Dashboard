/* FINANCE › CHECKS › PAYOUT CHECK (#reconcile) — did each platform pay out
   what its own statement says it owed, after the cash the drivers kept?
   ─────────────────────────────────────────────────────────────────────
   The identity is api/reconcile_routes.js's, and no figure of it is worked out
   again here:

       Payout per Uber report ≈ net fare revenue + tips + Salik refunded
                                − cash kept by drivers

   WHAT THE AUDIT OF 2026-12-24 FOUND (reconcile 1–12). The page was called
   "Bank reconciliation" and its columns "Bank payout", and no bank statement
   is read: the paid side is Uber's own payout report. January 2026 showed a
   "bank payout" of AED 7,433.44 beside a month of AED 889,563.12 on Payouts,
   because that small figure was Yango's weekly statements alone: Uber's report
   is held from February 2026. The headline sum over five months was captioned
   "28 months on record". Months that cannot be checked were counted three
   ways on one screen (23, 17 and 6), the three columns the page exists for
   were off the right edge at 1440 px, and the variance, 3 to 6% every month,
   was called "usually timing".

   WHAT THE VARIANCE IS (measured 2026-12-25 over the five months). Expected
   payout leaves out two things Uber's daily report files: the refunds and
   adjustments it pays back (tolls, airport and city fees), and the VAT on its
   own fee. July to November 2026 the two together explain the variance to
   within 0.5 to 1.1% of the expected payout each month. So the statement for
   a month lists them, from the same Net Revenue answer the Income Statement
   prints, and what is left over is called "Not explained".

   Two rules carried over from the page before, each of which cost a wrong
   figure on production once:
     · the headline variance and its months are the endpoint's own totals
       (totals.delta, totals.reconciled_rows), never a sum over the rows here;
     · a month outside Uber's 192-day window, or still open, is not a
       discrepancy: it is named as not checkable, with the reason. */
import { empty, gapBars, hbars } from './charts.js';
import { el, esc, panel, loading, tableFrom, money, fmt, pct, countOf, plural, verdict, sourceLabel, dateStr, dayStr,
  glance, glanceBand, bandTiles, absenceBand, pageFoot, statement, legendHtml, foldRows, signedMoney as signed, signedPct } from './ui.js';
import { qChan, href, state } from './data.js';
import { T, NO_BANK_FEED } from './terms.js';
import { platformName, fleetName } from './finlines.js';

const FARES_NET = 'Net fare revenue, after commission';
const CASH_KEPT = 'Cash kept by drivers';
const SALIK = 'Salik refunded';
const DASH = '<span class="dim">—</span>';
const cell = (v) => (v == null ? DASH : esc(money(v)));
const sentence = (s) => { const t = String(s || ''); return t ? `${t[0].toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? '' : '.'}` : ''; };

/* Consecutive days with the same figure are one weekly report cut into days.
   `same` needs both values: two blank days repeat nothing, they are two
   absences. Exported so the rule is checked directly (test/reconcile). */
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
const labelOf = (r, month) => (month ? dayStr(r.d) : MONTH_LABEL(r.m));

/* ── can this month (or day) be checked, and if not, the one reason why ────
   One rule for the Status column, the count on the tile and the † band, so
   they cannot give three counts again (reconcile 6). The order matters: a day
   that has not happened, then a period still open, then a statement Uber will
   no longer serve, then a side nobody reported.
   LARGE is a word, not a color. Where the statement carries no Salik line the
   expected side is short by money the payout holds, so the line sits higher:
   above it the missing Salik no longer explains the difference. */
export const LARGE_PCT = 10, LARGE_NO_SALIK_PCT = 15;
export function statusOf(r) {
  if (r.accrual) return { key: 'future', word: 'Not happened yet', why: 'the day is still to come; Uber writes a whole week of its report when the week opens' };
  if (r.period_cut && r.running_days) {
    return { key: 'open', word: 'Open: an Uber week is not filed yet',
      why: `${r.running_why || 'Uber has not filed a statement for this week yet'}. Its days are left out of both sides and are not compared` };
  }
  if (r.period_cut) return { key: 'open', word: 'Open: the month is not over', why: 'one side is a weekly report cut at today, so its last week is an average and not a measurement' };
  if (r.statement_partial && r.delta != null) {
    return { key: 'partial', word: 'Not checkable: part of the statement is missing', why: 'Uber shows its statement for the last 192 days only. This month is outside them now, and what was collected of it is less than the whole statement' };
  }
  if ((r.expected_payout ?? r.ontrip_net) == null) {
    if (r.running_days) return { key: 'open', word: 'Open: Uber has not filed it yet', why: r.running_why || 'Uber has not filed a statement for this week yet' };
    return r.statement_partial
      ? { key: 'none', word: 'Not checkable: no Uber statement', why: 'it is older than the 192 days Uber’s statement can be asked for' }
      : { key: 'none', word: 'Not checkable: no statement', why: 'no platform statement is held for it' };
  }
  if (r.bank_payout == null) return { key: 'nopayout', word: 'Not checkable: no payout reported', why: 'the platform reported no payout for it' };
  if (r.delta == null) return { key: 'nopair', word: 'Not checkable: no driver-day on both sides', why: 'the statement and the payout report name no driver on the same day' };
  const off = r.delta_pct == null ? null : Math.abs(r.delta_pct);
  if (off != null && off > (r.salik == null ? LARGE_NO_SALIK_PCT : LARGE_PCT)) {
    return { key: 'large', checked: true, word: 'Checked: large variance', why: 'more than the refunds and the VAT on Uber’s fee explain in other months' };
  }
  return { key: 'ok', checked: true, word: 'Checked', why: r.salik == null ? 'the statement has no Salik line, so the variance includes the Salik Uber paid back' : '' };
}

/* The page's headline, from the endpoint's own totals. The variance is
   totals.delta over totals.reconciled_rows months and nothing here sums rows:
   the band once added back two months the endpoint had left out and read
   AED 400,594 over a tile of 117,564 (production, 2026-09-05). What the rows
   are read for is WHY the rest cannot be checked, by statusOf above. */
/* Two causes, counted apart (the review of 2026-12-25): 13 months read "no Uber
   statement (Uber shows the last 192 days only)" when six of them were inside
   those 192 days and simply not held. */
const REASON = { old: (n, u) => `${countOf(n, u)} with no Uber statement (Uber shows the last 192 days only)`, none: (n, u) => `${countOf(n, u)} with no statement held`, partial: (n, u) => `${countOf(n, u)} with part of one`,
  open: (n, u) => `${countOf(n, u)} still open`, nopayout: (n, u) => `${countOf(n, u)} with no payout reported`,
  nopair: (n, u) => `${countOf(n, u)} with no driver-day on both sides`, future: (n, u) => `${countOf(n, u)} not happened yet` };
export function headlineVerdict(d, month = null) {
  const t = (d && d.totals) || {};
  const rows = (d && d.rows) || [];
  const periods = rows.length;
  const unit = month ? 'day' : 'month';
  const comparable = Number(t.reconciled_rows) || 0;
  const gap = comparable && t.delta != null ? Number(t.delta) : null;
  const excluded = Number(t.not_comparable_rows) || 0;
  const accrued = Number(t.accrual_rows) || 0;
  const left = periods - comparable;
  const counts = {};
  for (const r of rows) { const s = statusOf(r); const k = s.key === 'none' && r.statement_partial ? 'old' : s.key; if (!s.checked) counts[k] = (counts[k] || 0) + 1; }
  const why = Object.keys(REASON).filter((k) => counts[k]).map((k) => REASON[k](counts[k], unit));
  const cmp = rows.filter((r) => statusOf(r).checked);
  const span = cmp.length ? (cmp.length === 1 ? labelOf(cmp[0], month) : `${labelOf(cmp[0], month)} to ${labelOf(cmp[cmp.length - 1], month)}`) : null;
  return {
    claim: comparable ? `${countOf(comparable, unit)} of ${fmt(periods)} can be checked` : `Nothing here can be checked`,
    figure: gap != null ? signed(gap) : `0 of ${fmt(periods)}`,
    unit: gap != null ? (gap >= 0 ? 'paid above expected' : 'paid below expected') : `${unit}s that can be checked`,
    tone: gap != null ? null : 'warn',
    meta: gap != null ? [span, t.delta_pct != null ? `${signedPct(t.delta_pct)} of ${T.EXPECTED_PAYOUT}` : null].filter(Boolean).join(' · ') : null,
    sub: left > 0 ? `${comparable ? 'The other' : 'All'} ${fmt(left)} cannot be checked: ${why.join(', ')}.` : 'Every one of them can be checked.',
    gap, comparable, excluded, accrued, left, counts, why, span,
  };
}

/* ── the statement for one month ──────────────────────────────────────────
   Expected to paid, line by line, then what the variance is made of. `inc` is
   the Income Statement answer for the same dates and Uber alone; its refunds
   line holds the Salik already in Expected Payout, so that part is taken out
   once. Exported: the arithmetic is held in test/payout_check.test.mjs. */
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
export function varianceItems(r, inc) {
  const b = (inc?.by_platform || []).find((x) => x.platform === 'uber');
  if (!b || b.refunds == null || r.delta == null) return null;
  const vat = b.commission_parts?.vat_on_fee ?? null;
  const refunds = r2(Number(b.refunds) - (Number(r.salik) || 0));
  const left = r2(Number(r.delta) - refunds - (Number(vat) || 0));
  return { refunds, vat, left, left_pct: r.expected_covered ? Math.round((left / r.expected_covered) * 1000) / 10 : null };
}
function checkStatement(host, r, inc, name) {
  const items = r.whole === false ? null : varianceItems(r, inc);
  const whole = Math.abs((r.expected_covered ?? 0) - (r.expected_payout ?? 0)) < 1;
  host.append(statement([
    { label: FARES_NET, value: money(r.ontrip_net), note: 'from Uber’s statement' },
    { label: `Plus ${T.TIPS}`, ...(r.tips == null ? { na: 'the statement has no tips line' } : { value: money(r.tips) }) },
    { label: `Plus ${SALIK}`, ...(r.salik == null ? { na: 'the statement held for this month has no Salik line, so it is not in the expected side' } : { value: money(r.salik) }) },
    { label: `Less ${CASH_KEPT}`, ...(r.cash_collected == null ? { na: 'the statement has no cash line' } : { value: money(-Math.abs(r.cash_collected)), note: 'Uber takes it off the payout' }) },
    { label: T.EXPECTED_PAYOUT, value: money(r.expected_payout), kind: 'sub' },
    ...(whole ? [] : [{ label: 'of it, on the driver-days both sides name', value: money(r.expected_covered), kind: 'of' }]),
    { label: T.PAYOUT_REPORT, value: money(r.bank_covered), note: `the same ${countOf(r.matched_pairs, 'driver-day')}, by the day the work was done` },
    { label: T.PAYOUT_VARIANCE, value: `${signed(r.delta)}${r.delta_pct == null ? '' : ` (${signedPct(r.delta_pct)})`}`, kind: 'total' },
    ...(items ? [
      { label: 'Refunds and adjustments Uber paid back', value: signed(items.refunds), kind: 'of', note: `tolls, airport and city fees, from Uber’s daily report${r.salik == null ? '' : `, less the ${SALIK} above`}` },
      ...(items.vat == null ? [] : [{ label: 'VAT on Uber’s fee', value: signed(items.vat), kind: 'of', note: 'from Uber’s daily report' }]),
      { label: 'Not explained', value: signed(items.left), kind: 'of', note: `${items.left_pct == null ? '' : `${pct(Math.abs(items.left_pct), 1)} of ${T.EXPECTED_PAYOUT}: `}timing, and items no report itemizes` },
    ] : [{ label: 'What it is made of', na: r.whole === false ? 'not listed, because part of this month cannot be checked and Uber’s refunds are for the whole of it'
      : inc?.failed ? 'Uber’s daily report could not be read' : 'Uber’s daily report has no refunds line for this month', kind: 'of' }]),
    { label: T.BANK_STATEMENT, na: NO_BANK_FEED, kind: 'of' },
  ], { caption: items ? `${name}. The lines under the variance are what it is made of.` : name }));
}

const COLS = (month) => [
  month ? { label: 'Day', key: 'd', render: (r) => `<a class="lnk" href="${href('day', r.d)}" title="Everything recorded on this day">${esc(dateStr(r.d))}</a>` }
    : { label: 'Month', key: 'm', render: (r) => `<a class="lnk" href="${href('reconcile', r.m)}" title="This month, day by day">${esc(MONTH_LABEL(r.m))}</a>` },
  { label: `${T.EXPECTED_PAYOUT}, days compared`, key: 'expected_covered', num: true, render: (r) => cell(shown(r) ? r.expected_covered : null) },
  { label: T.PAYOUT_REPORT, key: 'bank_covered', num: true, render: (r) => cell(shown(r) ? r.bank_covered : null) },
  { label: T.PAYOUT_VARIANCE, key: 'delta', num: true, render: (r) => (shown(r) ? esc(signed(r.delta)) : DASH) },
  { label: 'Variance %', key: 'delta_pct', num: true, render: (r) => (shown(r) && r.delta_pct != null ? esc(signedPct(r.delta_pct)) : DASH) },
  { label: 'Status', key: '_s', render: (r) => { const s = statusOf(r); return `<span${s.why ? ` title="${esc(sentence(s.why))}"` : ''}>${esc(s.word)}</span>`; } },
];
/* An open month has both sides over the days filed so far: shown, and named
   open. A month whose statement is partly gone has not: a dash, never a small
   number that reads as a finding (reconcile 2). */
const shown = (r) => { const s = statusOf(r); return Boolean(s.checked) || (s.key === 'open' && r.delta != null); };

/* Everything the two sources hold for each month, nothing taken out, so a
   month that cannot be checked still shows what is known of it. */
const heldCols = (month) => [
  COLS(month)[0],
  { label: 'Bookings', key: 'trips', num: true, render: (r) => (r.trips == null ? DASH : fmt(r.trips)) },
  { label: FARES_NET, key: 'ontrip_net', num: true, render: (r) => cell(r.ontrip_net) },
  { label: T.TIPS, key: 'tips', num: true, render: (r) => cell(r.tips) },
  { label: SALIK, key: 'salik', num: true, render: (r) => cell(r.salik) },
  { label: CASH_KEPT, key: 'cash_collected', num: true, render: (r) => cell(r.cash_collected) },
  { label: `${T.EXPECTED_PAYOUT}, whole ${month ? 'day' : 'month'}`, key: 'expected_payout', num: true, render: (r) => cell(r.expected_payout) },
  { label: `Payout reported, whole ${month ? 'day' : 'month'}`, key: 'bank_payout', num: true, render: (r) => `${cell(r.bank_payout)}${r.bank_accrued
    ? `<div class="dim">${esc(money(r.bank_accrued))} of it is for days still to come</div>` : ''}` },
  { label: 'Reported by', key: '_p', render: (r) => (r.bank_payout == null ? DASH : esc((r.payout_platforms || []).map(platformName).join(', ') || '—')) },
  { label: 'Driver-days compared', key: 'matched_pairs', num: true, render: (r) => (r.matched_pairs ? fmt(r.matched_pairs) : DASH) },
];

export async function renderReconcile(root, month) {
  root.innerHTML = '';
  if (month != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return empty(root, 'A month page address looks like #reconcile/2026-08.');
  const host = el('div', 'stack'); root.append(host); loading(host);
  /* The last day of a 'YYYY-MM' month, without a Date: every day key in this
     product is Dubai's, and new Date(y, m, 0) answers in the reader's zone. */
  const monthEnd = (m) => {
    const [y, mo] = String(m).split('-').map(Number);
    const len = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    return `${m}-${String(len).padStart(2, '0')}`;
  };
  /* The dates at the top do not apply: a month is checked whole. The platform
     and fleet filters do, through qChan. */
  const d = await qChan('/api/reconcile', month ? { month } : {});
  host.innerHTML = '';
  if (month) host.append(el('p', 'cap', `<a class="lnk" href="${href('reconcile')}">← All months</a> · ${esc(MONTH_LABEL(month))}, day by day`));
  if (!d.rows.length) {
    return empty(host, month ? `Nothing recorded in ${MONTH_LABEL(month)}: no trips, no statement, no payout.`
      : 'Nothing to check yet: no trips, statements or payouts on record.');
  }
  const unit = month ? 'day' : 'month';
  const t = d.totals || {};
  const span = month ? MONTH_LABEL(month) : d.rows.length === 1 ? MONTH_LABEL(d.rows[0].m) : `${MONTH_LABEL(d.rows[0].m)} to ${MONTH_LABEL(d.rows[d.rows.length - 1].m)}`;

  /* ── 00 ─────────────────────────────────────────────────────────── */
  const AKB = glanceBand(host, span);
  const v = headlineVerdict(d, month);
  verdict(AKB.vHost, v);
  const cmp = d.rows.filter((r) => statusOf(r).checked);
  const last = cmp[cmp.length - 1] || null, prev = cmp[cmp.length - 2] || null;
  const pairs = cmp.reduce((a, r) => a + (r.matched_pairs || 0), 0);
  const noneWhy = `no ${unit} here can be checked: ${v.why.join(', ')}`;
  const tiles = [
    month ? null : last ? { label: `${T.PAYOUT_VARIANCE}, ${labelOf(last, month)}`, value: signed(last.delta), hero: true, who: false, key: 'rc-last',
      sub: `${signedPct(last.delta_pct)} of expected${prev ? `; ${labelOf(prev, month)} was ${signedPct(prev.delta_pct)}` : ''}` }
      : { label: T.PAYOUT_VARIANCE, value: null, na: noneWhy, hero: true, who: false },
    { label: T.EXPECTED_PAYOUT, value: t.expected_covered == null ? null : money(t.expected_covered), na: t.expected_covered == null ? noneWhy : null, who: false, key: 'rc-expected', hero: Boolean(month),
      sub: `from the statements, ${v.span || ''}` },
    { label: T.PAYOUT_REPORT, value: t.bank_covered == null ? null : money(t.bank_covered), na: t.bank_covered == null ? noneWhy : null, who: false, key: 'rc-paid', sub: `the same ${unit}s` },
    { label: `${cap1(unit)}s that cannot be checked`, value: v.left ? `${fmt(v.left)} of ${fmt(d.rows.length)}` : 'None', who: false, key: 'rc-left', sub: v.left ? 'the reasons are above' : `every ${unit} is checked` },
    /* Of the checked months alone. totals.matched_pairs counts every month,
       so 75,040 stood beside a variance measured over 36,720 (2026-12-25). */
    { label: 'Driver-days compared', value: pairs ? fmt(pairs) : null, na: pairs ? null : noneWhy, who: false, key: 'rc-pairs', sub: 'named by the statement and by the payout report' },
  ].filter(Boolean);
  glance(AKB.tilesHost, bandTiles(tiles, { figure: v.figure, reasons: Object.fromEntries(tiles.filter((x) => x.na).map((x) => [x.label, x.na])) }).tiles);

  /* ── 01 the newest month that can be checked, line by line ───────── */
  const which = month || (last && last.m);
  const one = state.platform || null;
  const whole = month ? monthRow(d, month) : last;
  if (which && whole && whole.delta != null && (!one || one === 'uber')) {
    const p = panel(`${MONTH_LABEL(which)}: expected against paid`, month ? 'The days that can be checked, added up.' : 'The newest month that can be checked. Click a month below for its days.', 'recon-statement');
    host.append(p.panel); loading(p.body);
    const inc = whole.whole === false ? null
      : await qChan('/api/finance/income-statement', { from: `${which}-01`, to: monthEnd(which), platform: 'uber' }).catch((e) => ({ failed: String(e?.message || e) }));
    p.body.innerHTML = '';
    checkStatement(p.body, whole, inc, MONTH_LABEL(which));
  }

  /* ── 02 the table ───────────────────────────────────────────────── */
  const rows = month ? d.rows : [...d.rows].reverse();
  const pT = panel(month ? 'Day by day' : 'Month by month', month
    ? 'Uber files its statement by the week, so each day here is a seventh of its week. Check the week, not the day.' : 'The newest first. Click a month for its days.', 'recon-table');
  const foot = { [month ? 'd' : 'm']: v.comparable ? `${countOf(v.comparable, unit)} checked` : 'None checked', expected_covered: cell(t.expected_covered), bank_covered: cell(t.bank_covered),
    delta: t.delta == null ? '—' : esc(signed(t.delta)), delta_pct: esc(signedPct(t.delta_pct)) };
  const table = tableFrom(rows, COLS(month), { compact: true, sortable: true, sortId: month ? 'recon-days' : 'recon-months', foot, cards: true, cardLead: month ? 'd' : 'm' });
  if (month) pT.body.append(table); else foldRows(pT.body, table, { shown: 13, total: rows.length, noun: 'month', key: 'reconmonths' });
  host.append(pT.panel);

  /* ── 03 the picture of it: only months with both sides ───────────── */
  const drawn = d.rows.filter((r) => r.bank_covered != null && r.expected_covered != null);
  const p3 = panel(`Expected and paid, ${unit} by ${unit}`, `Bars are the ${T.PAYOUT_REPORT}; the line is the ${T.EXPECTED_PAYOUT} for the same driver-days. In AED.`, 'recon-pair');
  host.append(p3.panel);
  if (!drawn.length) empty(p3.body, `No ${unit} here has both sides.`);
  else {
    gapBars(p3.body, drawn.map((r) => ({ x: `${labelOf(r, month)}${statusOf(r).checked ? '' : ' †'}`, bank: r.bank_covered, expected: r.expected_covered, open: !statusOf(r).checked })),
      { x: 'x', y: 'bank', label: 'paid', color: one ? `--c-${String(one).toLowerCase()}` : '--ink', bucketNoun: `${unit}s`, inProgress: false, secondary: 'expected', secondaryLabel: 'expected',
        hatchIf: (r) => r.open, secondaryLine: { color: '--grey', label: 'expected' }, valueFmt: (x) => money(x), axisFmt: (x) => fmt(x) });
    const marked = drawn.filter((r) => !statusOf(r).checked);
    p3.body.append(el('div', 'legend', legendHtml([['lg-ink', T.PAYOUT_REPORT], ['lg-grey', T.EXPECTED_PAYOUT],
      ...(marked.length ? [['lg-hatch', `† not checkable: ${[...new Set(marked.map((r) => (statusOf(r).key === 'open' ? 'still open' : 'part of the statement is missing')))].join(', or ')}`]] : [])])));
    const no = d.rows.length - drawn.length;
    if (no) p3.body.append(el('p', 'cap', esc(`${countOf(no, unit)} with only one side ${plural(no, 'is', 'are')} not drawn.`)));
  }
  if (month) {
    const runs = spreadRuns(d.rows);
    if (runs.either) {
      p3.body.append(el('p', 'cap', esc(`${countOf(runs.either, 'day')} ${plural(runs.either, 'repeats', 'repeat')} the figure of the day before `
        + `(${fmt(runs.expected)} on the expected side, ${fmt(runs.bank)} on the paid side): one weekly report cut into days, not days that happened to match.`)));
    }
  } else {
    const p4 = panel('Is the variance closing?', `${T.PAYOUT_VARIANCE} as a share of ${T.EXPECTED_PAYOUT}, in the months that can be checked.`, 'recon-trend');
    host.append(p4.panel);
    if (!cmp.length) empty(p4.body, 'No month here can be checked.');
    else {
      hbars(p4.body, cmp.map((r) => ({ label: labelOf(r, month), n: +r.delta_pct })), { signed: true, color: '--mk-fill', negColor: '--mk-neg', valueFmt: (x) => pct(x, 1),
        legend: [['--mk-fill', 'paid above expected'], ['--mk-neg', 'paid below expected']] });
      const up = cmp.every((r) => r.delta > 0), down = cmp.every((r) => r.delta < 0);
      if (cmp.length > 1) p4.body.append(el('p', 'cap', esc(`From ${signedPct(cmp[0].delta_pct)} in ${labelOf(cmp[0], month)} to ${signedPct(last.delta_pct)} in ${labelOf(last, month)}.`
        + `${up ? ' Every month was paid above the expected payout.' : down ? ' Every month was paid below the expected payout.' : ''}`)));
    }
  }

  /* ── 05 everything held ──────────────────────────────────────────── */
  const pH = panel(`What is held for each ${unit}`, `Every ${unit}, checkable or not. The two payout columns differ by the days and the platforms only one side names.`, 'recon-held');
  const sum = (k) => cell(t[k]);
  const held = tableFrom(rows, heldCols(month), { compact: true, sortable: true, sortId: month ? 'recon-held-days' : 'recon-held',
    foot: { [month ? 'd' : 'm']: 'All of them', trips: t.trips == null ? '—' : fmt(t.trips), ontrip_net: sum('ontrip_net'), tips: sum('tips'), salik: sum('salik'), cash_collected: sum('cash_collected'),
      expected_payout: sum('expected_payout'), bank_payout: sum('bank_payout'), matched_pairs: t.matched_pairs ? fmt(t.matched_pairs) : '—' } });
  foldRows(pH.body, held, { shown: 6, total: rows.length, noun: unit, key: 'reconheld' });
  const only = month ? [] : d.rows.filter((r) => r.bank_payout != null && (r.payout_platforms || []).length && !(r.payout_platforms || []).includes('uber'));
  if (only.length && (!one || one === 'uber')) {
    pH.body.append(el('p', 'cap', esc(`${MONTH_LABEL(only[0].m)} to ${MONTH_LABEL(only[only.length - 1].m)}: Uber’s payout report is not held, so the payout there is ${
      [...new Set(only.flatMap((r) => r.payout_platforms))].map(platformName).join(' and ')} only and is not compared with anything.`)));
  }
  host.append(pH.panel);

  /* ── 06 the platforms' statements, undivided ─────────────────────── */
  const rp = await qChan('/api/reconcile/periods', month ? { from: `${month}-01`, to: monthEnd(month) } : {}).catch(() => null);
  if (rp && rp.rows && rp.rows.length) periodsPanel(host, rp, month);

  /* ── † ──────────────────────────────────────────────────────────── */
  const absHost = el('div'); host.append(absHost);
  const noSalik = d.rows.filter((r) => r.ontrip_net != null && r.salik == null).length;
  absenceBand(absHost, [
    { label: `${cap1(unit)}s that cannot be checked`, hl: v.left > 0, fig: v.left ? `${fmt(v.left)} of ${fmt(d.rows.length)}` : null, none: 'None', why: v.left ? sentence(v.why.join('; ')) : `Every ${unit} here can be checked.` },
    { label: T.BANK_STATEMENT, none: 'Not read', why: sentence(NO_BANK_FEED) },
    { label: SALIK, fig: noSalik ? `not reported for ${countOf(noSalik, unit)}` : null, none: 'Reported throughout', why: noSalik
      ? `The statements held for ${plural(noSalik, 'it', 'them')} have no Salik line, so the ${T.EXPECTED_PAYOUT} there is without it. It is not counted as nought.` : `Every statement here has a Salik line.` },
    { label: 'How far back Uber’s statement goes', fig: d.statement_horizon?.days ? countOf(d.statement_horizon.days, 'day') : null, none: 'Not stated',
      why: d.statement_horizon?.from ? `Nothing before ${dateStr(d.statement_horizon.from)} can be asked for today. Months before the first statement held are unknown, not zero.` : 'The answer did not say how far back the statement goes.' },
  ]);
  pageFoot({ colophon: [month ? MONTH_LABEL(month) : 'The whole record', `${countOf(d.rows.length, unit)}, ${fmt(v.comparable)} checked`] }, host);
}
const cap1 = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;

/* A month opened by day: its own line of the statement is its days added up,
   over the days that can be checked and only where every one of them can, so
   the reconciling items (which are for the whole month) stand beside a whole
   month. */
function monthRow(d, month) {
  const t = d.totals || {};
  if (t.delta == null) return null;
  return { m: month, ontrip_net: t.ontrip_net, tips: t.tips, salik: t.salik, cash_collected: t.cash_collected, expected_payout: t.expected_payout,
    expected_covered: t.expected_covered, bank_covered: t.bank_covered, delta: t.delta, delta_pct: t.delta_pct, matched_pairs: t.matched_pairs,
    whole: t.reconciled_rows === d.rows.length };
}

/* The statements themselves, by the period each covers. Uber files the same
   money by the day and by the week; adding the two printed AED 832,911 against
   a month of 440,445 once, so each length has its own row and one total. */
function periodsPanel(host, rp, month) {
  const p = panel('Platform statements, by pay period', 'What each platform put on each statement, not divided into days.', 'recon-periods');
  const at = el('p', 'cap', `To check them against the bank, load its statement on <a class="lnk" href="${href('bank-match')}">Bank match</a>.`); at.dataset.fx = 'keep'; p.body.append(at);
  const groups = new Map();
  for (const r of rp.rows) {
    const k = `${r.platform}|${r.period_days}`;
    const g = groups.get(k) || { platform: r.platform, period_days: r.period_days, n: 0, net: 0, from: r.period_start, to: r.period_end };
    g.n += 1; g.net = r2(g.net + Number(r.net || 0));
    if (r.period_start < g.from) g.from = r.period_start;
    if (r.period_end > g.to) g.to = r.period_end;
    groups.set(k, g);
  }
  const LEN = (n) => (n === 1 ? 'one day' : n === 7 ? 'one week' : countOf(n, 'day'));
  if (groups.size > 1) {
    p.body.append(tableFrom([...groups.values()].sort((a, b) => b.net - a.net), [
      { label: 'Platform', key: 'platform', render: (g) => esc(sourceLabel(g.platform)) },
      { label: 'Each covers', key: 'period_days', render: (g) => esc(LEN(g.period_days)) },
      { label: 'Statements', key: 'n', num: true, render: (g) => fmt(g.n) },
      { label: 'First day', key: 'from', render: (g) => esc(dateStr(g.from)) },
      { label: 'Last day', key: 'to', render: (g) => esc(dateStr(g.to)) },
      { label: 'Net payable', key: 'net', num: true, render: (g) => esc(money(g.net)) },
    ], { compact: true }));
    p.body.append(el('p', 'cap', 'These rows are not added together: a platform that files by the day and by the week files the same money twice.'));
  }
  const list = [...rp.rows].sort((a, b) => (a.period_start < b.period_start ? 1 : -1));
  const table = tableFrom(list, [
    { label: 'Period', key: 'period_start', render: (r) => esc(r.period_start === r.period_end ? dateStr(r.period_start) : `${dateStr(r.period_start)} to ${dateStr(r.period_end)}`) },
    { label: 'Platform', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) },
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? esc(fleetName(r.fleet_id)) : '<span class="dim">not named</span>') },
    { label: 'Drivers', key: 'drivers', num: true, render: (r) => fmt(r.drivers) },
    { label: 'Net payable', key: 'net', num: true, render: (r) => esc(money(r.net)) },
    { label: CASH_KEPT, key: 'cash', num: true, render: (r) => (r.cash == null ? '<span class="dim">not on it</span>' : esc(money(r.cash))) },
    { label: 'Covers', key: 'whole', render: (r) => (r.whole ? 'Full period' : `<span title="${esc(`Part of it falls outside ${month ? MONTH_LABEL(month) : 'these dates'}, so it cannot be matched whole.`)}">Cut by the edge of the month</span>`) },
  ], { compact: true, sortable: true, sortId: 'stmtperiods' });
  foldRows(p.body, table, { shown: 10, total: list.length, noun: 'statement', key: 'reconperiods' });
  if (list.some((r) => r.cash == null)) p.body.append(el('p', 'cap', 'Uber’s payout report does not say how much cash the drivers kept, so that column is empty for it. The cash is on Uber’s weekly statement, in the lines above.'));
  const rt = rp.totals || {};
  if (month && rt.whole_periods) p.body.append(el('p', 'cap', esc(`${countOf(rt.whole_periods, 'statement')} ${plural(rt.whole_periods, 'falls', 'fall')} entirely inside ${MONTH_LABEL(month)}, ${money(rt.net_whole_periods)} in all${
    rt.cut_periods ? `; ${fmt(rt.cut_periods)} more ${plural(rt.cut_periods, 'crosses', 'cross')} its edge` : ''}.`)));
  host.append(p.panel);
}
