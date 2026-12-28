/* FINANCE › CHECKS › SETTLEMENTS RECEIVED (#payouts) — what each platform says
   it paid the company, on which date, for which week, and whether an Uber
   payout agrees with Uber's own payout report for that week.
   ═══════════════════════════════════════════════════════════════════════════
   WHAT THE AUDIT OF 2026-12-24 FOUND (payouts 1–13), AND WHAT CHANGED.
     · The selector read "Last 30 days" and every figure was the whole record.
       The page now leads with the last 30 days, or with one month
       (#payouts/2026-11, from the month table), and says which. It still asks
       for no window: the endpoint answers the whole record, and the month
       table is that record (test/payout_scope: a thirty-day window once showed
       6 transfers of 217).
     · "Has reached the bank", "Transferred to the bank". No bank account was
       read. Every row is a platform's own payout record, so it is called a
       settlement the platform reports. Since Stage 9 a person can load the
       bank's statement and match its lines (#bank-match): the column "The bank"
       then says "has it" for a matched line and for nothing else, and until a
       first statement is loaded the † band says that none is.
     · One number, one name. "Our figure" and "Earned in the month" were both
       the sum of Uber's payout report by driver, which Payout check calls
       Payout per Uber report. It has that name here too (REPORT_COL). So the
       check on this page sets one Uber document against another; it is not our
       books against theirs, and the page says so.
     · THE TOTAL VARIANCE WAS WRONG. "+AED 365,202.48 over 91 transfers" summed
       the endpoint's totals, and one of the 91 (Ecosine, paid 9 Feb 2026,
       AED 163,093.27) sets a whole week's payout against a report that holds 3
       of its 7 days. That is AED 141,572.75 of the 365,202.48. The month table
       never counted it. `checkable()` is now the one rule for both: a week the
       report covers whole.
     · "930 days checked" against Uber's transaction report added up 30
       overlapping windows. The days are counted once each (auditSpan).
     · Three charts of the same transfers are one; "Asked live" is gone; the
       days Uber was never asked about, and the buttons that ask, moved to
       #payouts/ask (payout_ask.js).

   ── what must not be lost from the page before ──────────────────────────
   THE "7.1% APART" THIS FILE ONCE PRINTED WAS THE WRONG WEEK. A Monday payout
   settles the Monday-to-Sunday week that ENDED THE DAY BEFORE. Measured on
   2026-09-17: for 7–13 Sep 2026 Uber's payout report adds up to 110,962.09 and
   the payout of Monday 14 Sep was 111,179.66, a difference of 217.57 (0.20%).
   The old sentence set that week against the payout of 7 Sep, which settles
   the week before. So each settlement is compared with the week it names.

   THE PAYOUT IS NOT EQUAL TO THE OPENING BALANCE "to the fils", which this
   page also once claimed. Three Ecosine Mondays:
     2026-08-17  opening  57,791.73   payout  57,810.41   18.68 above
     2026-09-07  opening 103,567.54   payout 103,567.54   exact
     2026-09-14  opening 111,279.92   payout 111,179.66   100.26 below
   So the balance is shown as a variance to look at, never as a check that
   should come out at zero.

   YANGO PUBLISHES NO PAYOUT TO THE COMPANY. A Yango row of AED 0 would be a
   figure nobody measured, so it is a sentence with the reason instead; and
   "publishes, and none is held" (a gap to fix) is never written as "does not
   publish" (a fact about the platform). */
import { el, esc, panel, loading, tableFrom, note, sourceLabel, money, fmt, countOf, plural, dateStr, dtStr, pill, pct,
  signedMoney as signedMoneyOf, signedPct as signedPctOf, foldRows, glance, glanceBand, bandTiles, absenceBand, pageFoot } from './ui.js';
import { empty, gapBars } from './charts.js';
import { qChan, currentGen, alive, href } from './data.js';
/* ANS: the page's answer line and Act-on strip (answers.js). */
import { answer } from './answers.js';
import { monthYear, dubaiDay } from './tz.js';
import { T } from './terms.js';

/* A settlement is money ARRIVING, so it is shown positive whatever sign the
   platform files it under. */
const amt = (v) => Math.abs(+v || 0);
const dayOf = (v) => String(v || '').slice(0, 10);
const M2 = (v) => money(v, 'AED', 2);

/* ANCHORED AT NOON UTC. This parsed `${d}T00:00:00+04:00`, which is 20:00 on
   the PREVIOUS UTC day, so Monday 7 Sep 2026 was printed "Sunday" on the page
   whose main finding is that Uber pays on Mondays. Midday is far enough from
   either midnight that no offset can move the date. */
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (d) => {
  const t = Date.parse(`${dayOf(d)}T12:00:00Z`);
  return Number.isFinite(t) ? WEEKDAY[new Date(t).getUTCDay()] : null;
};
const addDays = (d, n) => new Date(Date.parse(`${dayOf(d)}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/* Uber's payout report, summed over the days a settlement pays for. */
export const REPORT_COL = `${T.PAYOUT_REPORT}, same days`;

/* Every signed figure goes through signed(): the two-sign bug ("−+AED …") came
   from building the sign twice. */
export const signedMoney = (v) => signedMoneyOf(v, 2);
const signedN = (v) => signedMoney(v).replace('AED ', '');
const N2 = (v) => M2(v).replace('AED ', '');
export const signedPct = (v) => signedPctOf(v, 2);
export const absent = (short, why) => `<span class="ent-off"${why ? ` title="${esc(why)}"` : ''}>${esc(short)}</span>`;
export const periodRange = (a, b) => `${esc(dateStr(a))} – ${esc(dateStr(b))}`;

/* How far apart is worth a word. 1% is the spread the checked weeks show since
   March 2026 (the widest is 2.64%); 5% is far outside it. */
export const WIDE_PCT = 5;

/** Is the week this settlement pays for held WHOLE in Uber's payout report?
    A part week is a comparison of seven days of money with three. */
export const checkable = (r) => r != null && r.delta != null
  && (r.days_with_rows == null || r.period_days == null || Number(r.days_with_rows) >= Number(r.period_days));

/** The one reason a settlement cannot be checked, in a few words. */
export const whyNot = (r) => {
  if (r.delta != null) return `Uber’s payout report holds ${fmt(r.days_with_rows)} of the ${fmt(r.period_days)} days`;
  if (r.calculated_absent === 'provider_states_no_period' || !r.period_start) return `${sourceLabel(r.platform)} states no period`;
  if (r.calculated_absent === 'uber_period_not_derived') return 'the week it pays for is not known';
  return 'Uber’s payout report is not held for that week';
};
const WHY_MONTH = {
  provider_states_no_period: 'Bolt does not say which week a payout covers',
  uber_period_not_derived: 'the week the payout covers is not known',
  no_driver_day_rows: 'Uber’s payout report is not held for the week',
  part_week: 'Uber’s payout report holds only part of the week',
};

/** Sum over the settlements that can be checked, and nothing else. */
export function checkedTotals(rows) {
  const ok = rows.filter(checkable);
  const sum = (k) => Math.round(ok.reduce((a, r) => a + Number(r[k] || 0), 0) * 100) / 100;
  const wire = sum('wire'); const delta = sum('delta');
  return { rows: rows.length, n: ok.length, wire, report: sum('calculated'), delta: ok.length ? delta : null,
    delta_pct: ok.length && wire ? Math.round((delta / wire) * 10000) / 100 : null };
}

/** The newest payout date with a checked Uber settlement, both fleets added. */
export function latestChecked(rows) {
  const ok = rows.filter((r) => checkable(r) && r.platform === 'uber');
  if (!ok.length) return null;
  const on = ok.map((r) => dayOf(r.paid_on)).sort().at(-1);
  const mine = ok.filter((r) => dayOf(r.paid_on) === on);
  return { on, period_start: mine[0].period_start, period_end: mine[0].period_end, fleets: mine.length, ...checkedTotals(mine) };
}

/** Days checked against Uber's transaction report, each counted once per
    fleet. Thirty nightly windows of 31 days overlap; added up they read 930. */
export function auditSpan(windows) {
  const by = new Map();
  for (const w of windows || []) {
    const s = by.get(w.fleet_id) || by.set(w.fleet_id, new Set()).get(w.fleet_id);
    for (let d = dayOf(w.period_start), i = 0; d <= dayOf(w.period_end) && i < 4000; d = addDays(d, 1), i += 1) s.add(d);
  }
  const all = [...by.values()].flatMap((s) => [...s]).sort();
  return { fleets: by.size, days: by.size ? Math.min(...[...by.values()].map((s) => s.size)) : 0, from: all[0] || null, to: all.at(-1) || null };
}

/* The checked settlements far outside the others, newest first. */
const wideOf = (all) => all.filter((r) => checkable(r) && Math.abs(r.delta_pct || 0) >= WIDE_PCT).sort((a, b) => (a.paid_on < b.paid_on ? 1 : -1));
/* Days no Uber statement is held for, both fleets; null when the platform
   filter took Uber out of the question. */
const missingDays = (rec) => (rec.filters?.platform && rec.filters.platform !== 'uber' ? null
  : (rec.unchecked || []).reduce((a, u) => a + (u.count != null ? +u.count : (u.days || []).length), 0));

const isMonth = (p) => /^\d{4}-\d{2}$/.test(String(p || ''));
const joinAnd = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

export async function renderPayouts(root, param = null) {
  if (param === 'ask') return (await import('./payout_ask.js')).renderPayoutAsk(root);
  root.innerHTML = '';
  loading(root);
  const gen = currentGen();
  const [d, rec] = await Promise.all([
    qChan('/api/finance/payouts').catch(() => null),
    qChan('/api/finance/payouts/reconcile').catch((e) => ({ __error: String(e && e.message ? e.message : e) })),
  ]);
  if (!alive(gen)) return undefined;

  root.innerHTML = '';
  if (!d) {
    answer(root, 'payouts', {});
    empty(root, 'The settlements did not load', 'Load the page again. If it still fails, Missing days says which feeds ran.');
    return undefined;
  }

  const ok = Boolean(rec) && !rec.__error;
  const recBy = new Map((ok ? rec.rows || [] : []).map((r) => [`${r.platform}|${r.fleet_id}|${dayOf(r.paid_on)}|${amt(r.wire).toFixed(2)}`, r]));
  /* One row per settlement: the register's own row (when it was collected and
     from which book) with the comparison's columns beside it. */
  const all = (d.payouts || []).map((p) => {
    const r = recBy.get(`${p.platform}|${p.fleet_id}|${dayOf(p.paid_on)}|${amt(p.amount).toFixed(2)}`);
    return { ...p, ...(r || {}), paid_on: dayOf(p.paid_on), wire: amt(p.amount), period_start: dayOf(p.period_start) || null, period_end: dayOf(p.period_end) || null, source: p.source };
  });
  const today = dubaiDay();
  const month = isMonth(param) ? param : null;
  const span = month
    ? { from: `${month}-01`, to: addDays(`${month}-28`, 4).slice(0, 8) + '01', label: monthYear(month), words: `in ${monthYear(month)}` }
    : { from: addDays(today, -29), to: addDays(today, 1), label: 'last 30 days', words: 'in the last 30 days' };
  const rows = all.filter((r) => r.paid_on >= span.from && r.paid_on < span.to);
  const lastDay = addDays(span.to, -1) > today ? today : addDays(span.to, -1);
  const dates = `${dateStr(span.from)} – ${dateStr(lastDay)}`;

  /* ANS: the answer first, from the same sums the page prints below it. */
  answer(root, 'payouts', { d, v: { ok, n: rows.length, total: rows.reduce((a, r) => a + r.wire, 0), words: span.words, record: all.length,
    latest: ok ? latestChecked(rows) : null, wide: wideOf(all), uncheckable: ok ? all.filter((r) => !checkable(r)).length : null, missing: ok ? missingDays(rec) : null } });

  glanceOf(root, { d, rec, ok, all, rows, span, dates, month });
  registerPanel(root, { d, rec, ok, rows, all, span, dates, month });
  exceptionsPanel(root, { ok, all });
  chartPanel(root, { ok, all });
  if (ok) monthsPanel(root, rec);
  everyPanel(root, all);
  platformsPanel(root, d);
  booksPanel(root, d.days || []);
  if (ok) disagreePanel(root, rec.audit);
  absencePanel(root, { d, rec, ok, all });
  return undefined;
}

/* ── 00 ──────────────────────────────────────────────────────────────── */
function glanceOf(root, { d, rec, ok, all, rows, span, dates, month }) {
  const g = glanceBand(root, `${month ? span.label : 'Last 30 days'}: ${dates}`);
  const sum = (list) => list.reduce((a, r) => a + r.wire, 0);
  const by = new Map();
  rows.forEach((r) => by.set(r.platform, (by.get(r.platform) || 0) + r.wire));
  const split = [...by.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${sourceLabel(k)} ${M2(v)}`).join(' · ');
  const failed = 'the comparison with Uber’s payout report did not load';
  const c = checkedTotals(rows);
  const last = ok ? latestChecked(rows) : null;
  const bolt = (d.coverage || []).find((x) => x.platform === 'bolt');
  const next = (bolt?.balance || []).filter((b) => b.next_payout_on);
  /* A date that has passed is not the next payout: Bolt was last read before it. */
  const ahead = next.filter((b) => String(b.next_payout_on).slice(0, 10) >= dubaiDay());
  const silent = (d.coverage || []).filter((x) => !x.publishes_payouts);
  const first = all.map((r) => r.paid_on).sort()[0];
  glance(g.tilesHost, bandTiles([
    rows.length ? { label: T.SETTLEMENTS_RECEIVED, value: M2(sum(rows)), hero: true, sub: `${countOf(rows.length, 'settlement')} ${span.words}, as the platforms report them · ${split}` }
      : { label: T.SETTLEMENTS_RECEIVED, hero: true, na: `no platform reports a settlement ${span.words}` },
    last ? { label: 'Latest Uber settlement', value: M2(last.wire), sub: `${dateStr(last.on)}, for ${dateStr(last.period_start)} – ${dateStr(last.period_end)}${last.fleets > 1 ? ', both fleets' : ''} · variance ${signedMoney(last.delta)} (${signedPct(last.delta_pct)})` }
      : { label: 'Latest Uber settlement', na: ok ? `no Uber settlement ${span.words} can be checked` : failed },
    ok && c.n ? { label: 'Variance on checkable settlements', value: signedMoney(c.delta), sub: `${signedPct(c.delta_pct)} over the ${fmt(c.n)} of ${fmt(c.rows)} that can be checked` }
      : { label: 'Variance on checkable settlements', na: ok ? `no settlement ${span.words} can be checked` : failed },
    ahead.length ? { label: 'Next Bolt payout', value: joinAnd([...new Set(ahead.map((b) => dateStr(b.next_payout_on)))]),
      sub: `Bolt balance: ${bolt.balance.map((b) => `${sourceLabel(b.fleet_id)} ${b.current_balance == null ? 'not stated' : M2(b.current_balance)}`).join(', ')} · as Bolt stated it at ${dtStr(bolt.balance[0].checked_at)}` }
      : next.length ? { label: 'Next Bolt payout', na: `Bolt last named ${joinAnd([...new Set(next.map((b) => dateStr(b.next_payout_on)))])}, which has passed. Its balance was last read on ${dateStr(next[0].checked_at)}` }
      : bolt ? { label: 'Next Bolt payout', na: 'Bolt has not stated its next payout date' } : null,
    ...silent.map((x) => ({ label: `${sourceLabel(x.platform)} settlements`, na: `${sourceLabel(x.platform)} publishes no payout to the company` })),
    all.length ? { label: 'On record, all time', value: M2(sum(all)), sub: `${countOf(all.length, 'settlement')} since ${dateStr(first)}. The month table below is the whole record.` } : null,
  ]).tiles);
}

const fleetCol = { label: 'Fleet', key: 'fleet_id', render: (r) => esc(sourceLabel(r.fleet_id) || '—') };
const platformCol = { label: 'Platform', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) };
const arrivedCol = { label: 'Paid on', key: 'paid_on', render: (r) => `<b>${esc(dateStr(r.paid_on))}</b><span class="dim"> · ${esc((weekdayOf(r.paid_on) || '').slice(0, 3))}</span>` };
const periodCol = { label: 'Period settled', key: 'period_start', render: (r) => (r.period_start && r.period_end ? periodRange(r.period_start, r.period_end) : '<span class="dim">—</span>') };
/* THE BANK HAS IT only when a person matched a line of a loaded statement to
   this settlement (api/bank_book.js bankHas). Where a loaded statement reaches
   past the day and no line is matched, it says that and not "not found": the
   line can be there and wait on Bank match for a person to confirm it. */
const bankCell = (r) => (!r.bank ? '<span class="dim">—</span>' : r.bank.has
  ? `${pill('has it', 'good', `The bank shows it on ${dateStr(r.bank.on)}`)} <span class="dim">${esc(dateStr(r.bank.on))}${Math.abs(r.bank.difference || 0) >= 0.005 ? `, ${esc(signedMoney(r.bank.difference))}` : ''}</span>`
  : r.bank.looked ? pill('not matched yet', 'warn', 'A bank statement for these days is loaded. Nobody has matched a line of it to this settlement yet: see Bank match') : absent('—', 'no bank statement is loaded for these days'));
const bankCol = { label: 'The bank', key: 'bank', render: bankCell };
const varianceCell = (r) => (checkable(r)
  ? `<b class="dl">${esc(signedMoney(r.delta))}</b>${r.delta_pct == null ? '' : `<span class="dim"> (${esc(signedPct(r.delta_pct))})</span>`}${Math.abs(r.delta_pct || 0) >= WIDE_PCT ? ` ${pill('check', 'warn', 'Far outside the other weeks')}` : ''}`
  : `<span class="ent-off" style="white-space:normal">Not checkable: ${esc(whyNot(r))}</span>`);

/* ── 01 the settlements of the period ───────────────────────────────── */
function registerPanel(root, { d, rec, ok, rows, all, span, dates, month }) {
  const p = panel(month ? `Settlements paid in ${span.label}` : 'Settlements paid in the last 30 days',
    'One row for each payout a platform reports. The variance is the settlement less Uber’s payout report, driver by driver, for the days it pays for.', 'payout-reconcile');
  root.append(p.panel);
  if (month) {
    const b = el('p', 'cap', `${esc(dates)} · <a href="${href('payouts')}">Show the last 30 days</a>`);
    b.dataset.fx = 'keep'; p.body.append(b);
  }
  if (!ok) {
    p.body.append(note(`The comparison with Uber’s payout report did not load${rec?.__error ? `: ${rec.__error}` : ''}. No variance is shown, and none is shown as zero. The settlements themselves are as the platforms filed them.`, 'err'));
  }
  if (!rows.length) {
    p.body.append(note(all.length ? `No platform reports a settlement ${span.words}. That is about these dates, not about the platforms: the month table holds every one on record.`
      : 'No settlement has been collected from any platform yet. That is about collection, not about the platforms.'));
    return;
  }
  const c = checkedTotals(rows);
  const table = tableFrom(rows, [arrivedCol, platformCol, fleetCol,
    { label: 'Settlement amount', key: 'wire', num: true, render: (r) => `<b>${M2(r.wire)}</b>` },
    periodCol,
    { label: REPORT_COL, key: 'calculated', num: true, render: (r) => (r.calculated == null ? '<span class="dim">—</span>' : M2(r.calculated)) },
    { label: 'Variance', key: 'delta', num: true, render: (r) => (ok ? varianceCell(r) : '<span class="ent-off">not loaded</span>') },
    ...(d.bank_statements ? [bankCol] : []),
  ], { sortable: true, sortId: 'payout-reconcile', cards: true, cardLead: 'paid_on',
    foot: { paid_on: `Total, ${esc(countOf(rows.length, 'settlement'))}`, wire: M2(rows.reduce((a, r) => a + r.wire, 0)),
      delta: c.n ? `${esc(signedMoney(c.delta))} <span class="dim">over the ${fmt(c.n)} checkable</span>` : '<span class="dim">none checkable</span>', ...(d.bank_statements ? { bank: `${fmt(rows.filter((r) => r.bank?.has).length)} of ${fmt(rows.length)}` } : {}) } });
  foldRows(p.body, table, { shown: 20, total: rows.length, noun: 'settlement', key: 'payout-reconcile' });
  if (ok && c.n < rows.length) p.body.append(note('“Not checkable” is not a variance of zero: nothing was compared. A variance either way needs the same check.'));
  else p.body.append(note('A variance either way needs the same check.'));
}

/* ── 02 the weeks far outside the others ────────────────────────────── */
function exceptionsPanel(root, { ok, all }) {
  if (!ok) return;
  const wide = wideOf(all);
  if (!wide.length) return;
  const rest = checkedTotals(all.filter((r) => !wide.includes(r)));
  const widest = Math.max(...all.filter((r) => checkable(r) && !wide.includes(r)).map((r) => Math.abs(r.delta_pct || 0)), 0);
  const p = panel(`${countOf(wide.length, 'settlement')} far from Uber’s payout report`,
    rest.n ? `The other ${countOf(rest.n, 'checkable settlement')} on record are within ${pct(widest, 2)}, ${signedMoney(rest.delta)} together.` : null, 'payout-diff');
  root.append(p.panel);
  p.body.append(tableFrom(wide, [arrivedCol, platformCol, fleetCol,
    { label: 'Settlement amount', key: 'wire', num: true, render: (r) => M2(r.wire) }, periodCol,
    { label: REPORT_COL, key: 'calculated', num: true, render: (r) => M2(r.calculated) },
    { label: 'Variance', key: 'delta', num: true, render: varianceCell },
  ], { sortId: 'payout-diff', cards: true, cardLead: 'paid_on' }));
  p.body.append(note('To check: whether Uber’s payout report for these days is complete. The settlement is what Uber says it paid; the report is the same money listed driver by driver, and it may have been read before Uber finished it.', 'warn'));
}

/* ── 03 one chart: Uber, by payout date ─────────────────────────────── */
function chartPanel(root, { ok, all }) {
  const p = panel('Uber settlements by payout date, and its payout report', 'Each bar is one payout date, both fleets. The line is Uber’s payout report for the week it pays.', 'payout-dates');
  root.append(p.panel);
  const by = new Map();
  all.filter((r) => r.platform === 'uber').forEach((r) => { (by.get(r.paid_on) || by.set(r.paid_on, []).get(r.paid_on)).push(r); });
  const series = [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([on, rs]) => ({ d: on, wire: Math.round(rs.reduce((a, r) => a + r.wire, 0) * 100) / 100,
    report: ok && rs.every(checkable) ? Math.round(rs.reduce((a, r) => a + Number(r.calculated), 0) * 100) / 100 : null }));
  if (!series.length) { empty(p.body, 'No Uber settlement is on record.'); return; }
  const host = el('div'); const sc = el('div', 'chartscroll'); sc.append(host); p.body.append(sc);
  gapBars(host, series, { x: 'd', y: 'wire', label: 'settled', color: '--c-uber', inProgress: false, secondary: 'report',
    secondaryLabel: 'in Uber’s payout report', secondaryLine: { color: '--ink', label: 'payout report' }, valueFmt: (v) => money(v) });
  const n = series.filter((x) => x.report != null).length;
  p.body.append(el('p', 'cap', esc(`${fmt(n)} of ${countOf(series.length, 'payout date')} can be checked; the line breaks where Uber’s payout report is not held for the whole week. `
    + 'Bolt is not drawn: it states no period, so there is nothing to set beside it. Its amounts are in the month table.')));
  p.body.append(el('p', 'cap phone-only', 'Every payout date is drawn. On a narrow screen the chart scrolls sideways.'));
}

/* ── 04 month by month, the whole record ────────────────────────────── */
function monthsPanel(root, rec) {
  const months = Array.isArray(rec.months) ? rec.months : [];
  if (!months.length) return;
  const p = panel('Month by month, the whole record',
    'Amounts in AED, by the date they were paid. A Monday payout pays the week before it, so the last days of a month are paid in the next one.', 'payout-monthly');
  root.append(p.panel);
  const rows = months.map((m) => ({ ...m, wire_uber: m.wire_by_platform?.uber ?? null, wire_bolt: m.wire_by_platform?.bolt ?? null,
    checked: m.compared?.rows || 0, calculated: m.compared ? m.compared.calculated : null, delta: m.compared ? m.compared.delta : null, delta_pct: m.compared ? m.compared.delta_pct : null }));
  const reasonOf = (m) => (m.not_compared ? Object.entries(m.not_compared.why).map(([k, v]) => `${countOf(v.rows, 'settlement')} (${M2(v.wire)}): ${WHY_MONTH[k] || 'no reason was given'}`).join('; ') : 'nothing was paid');
  const dash = (why) => absent('—', why);
  const tot = (f) => rows.reduce((a, m) => a + (Number(f(m)) || 0), 0);
  const all = rows.filter((m) => m.compared);
  const wireCmp = all.reduce((a, m) => a + Number(m.compared.wire || 0), 0);
  const dl = tot((m) => m.delta);
  const now = months.find((m) => m.to_date);
  const table = tableFrom(rows, [
    { label: 'Month', key: 'month', render: (m) => `<span style="white-space:nowrap"><a href="${href('payouts', m.month)}"><b>${esc(monthYear(m.month))}</b></a>${m.to_date ? ' *' : ''}</span>` },
    { label: 'Settlements', key: 'transfers', num: true, render: (m) => esc(fmt(m.transfers)) },
    { label: 'Uber', key: 'wire_uber', num: true, absent: 'no Uber settlement is in this selection.', render: (m) => (m.wire_uber == null ? dash('no Uber settlement this month') : N2(m.wire_uber)) },
    { label: 'Bolt', key: 'wire_bolt', num: true, absent: 'no Bolt settlement is in this selection.', render: (m) => (m.wire_bolt == null ? dash('no Bolt settlement this month') : N2(m.wire_bolt)) },
    { label: 'Total received', key: 'wire', num: true, render: (m) => (m.transfers ? `<b>${N2(m.wire)}</b>` : dash('nothing was paid in this month')) },
    { label: 'Checkable', key: 'checked', num: true, render: (m) => (m.transfers ? `<span title="${esc(reasonOf(m))}">${fmt(m.checked)} of ${fmt(m.transfers)}</span>` : dash('nothing was paid in this month')) },
    { label: REPORT_COL, key: 'calculated', num: true, render: (m) => (m.compared ? N2(m.compared.calculated) : dash(`Not checkable: ${reasonOf(m)}`)) },
    { label: 'Variance', key: 'delta', num: true, render: (m) => (m.compared
      ? `<b class="dl">${esc(signedN(m.delta))}</b><span class="dim"> (${esc(signedPct(m.delta_pct))})</span>${m.compared.unusual ? `<br>${pill('check', 'warn', 'Far outside the other months')}` : ''}`
      : dash(`Not checkable: ${reasonOf(m)}`)) },
    { label: `${T.PAYOUT_REPORT}, the month’s own days`, key: 'earned', num: true, absent: `${T.PAYOUT_REPORT} is not held for the platforms in this selection: Bolt files none.`,
      render: (m) => (m.earned == null ? dash('Uber’s payout report is not held for this month') : `<span title="${esc(`${fmt(m.earned_days)} days of the month are held`)}">${N2(m.earned)}</span>`) },
  ], { sortable: true, sortId: 'payout-monthly', cards: true, cardLead: 'month',
    foot: { month: '<span style="white-space:nowrap">All months</span>', transfers: fmt(tot((m) => m.transfers)), wire_uber: N2(tot((m) => m.wire_uber)), wire_bolt: N2(tot((m) => m.wire_bolt)), wire: N2(tot((m) => m.wire)),
      checked: `${fmt(tot((m) => m.checked))} of ${fmt(tot((m) => m.transfers))}`,
      ...(all.length ? { calculated: N2(tot((m) => m.calculated)), delta: `${esc(signedN(dl))}${wireCmp ? ` <span class="dim">(${esc(signedPct((dl / wireCmp) * 100))})</span>` : ''}` } : {}),
      earned: N2(tot((m) => m.earned)) } });
  foldRows(p.body, table, { shown: 12, total: rows.length, noun: 'month', key: 'payout-monthly' });

  const pend = (Array.isArray(rec.pending) ? rec.pending : []).filter((x) => x.earned != null && x.days);
  if (now) {
    const s = note(`* ${monthYear(now.month)} is counted to ${dateStr(now.through)}${now.earned_through ? `, and Uber’s payout report to ${dateStr(now.earned_through)}` : ''}.`);
    s.dataset.fx = 'keep'; p.body.append(s);
  }
  if (pend.length) {
    p.body.append(note(`Not paid yet: ${pend.map((x) => `${sourceLabel(x.platform)} · ${sourceLabel(x.fleet_id)} ${M2(x.earned)} for ${dateStr(x.from)} – ${dateStr(x.through)}`).join('; ')}. `
      + 'This is Uber’s payout report for the days after the last settled week. The next Monday payout is expected to bring it.'));
  }
  for (const m of months.filter((x) => x.compared && x.compared.unusual)) {
    const weeks = m.compared.unusual_weeks.map((w) => `${sourceLabel(w.platform)} · ${sourceLabel(w.fleet_id)} paid ${dateStr(w.paid_on)} (${signedPct(w.delta_pct)})`);
    p.body.append(note(`${monthYear(m.month)}: the settlements are ${signedPct(m.compared.delta_pct)} from Uber’s payout report, far outside the other months. `
      + `It comes from ${weeks.length ? joinAnd(weeks) : 'its weeks taken together'}.`, 'warn'));
  }
  const why = new Map();
  for (const m of months) for (const [k, v] of Object.entries(m.not_compared?.why || {})) {
    const w = why.get(k) || why.set(k, { rows: 0, wire: 0 }).get(k);
    w.rows += v.rows; w.wire += v.wire;
  }
  if (why.size) {
    p.body.append(note(`Counted in Total received and not checkable, which is not a variance of zero: ${[...why.entries()]
      .map(([k, v]) => `${countOf(v.rows, 'settlement')} (${M2(v.wire)}), ${WHY_MONTH[k] || 'no reason was given'}`).join('; ')}.`));
  }
}

/* ── 05 every settlement, with where it was read ────────────────────── */
const SOURCE = [[/PAYMENTS_ORGANIZATION/, 'Uber payment statement, one day at a time'], [/PAYMENTS_TRANSACTION|audit/i, 'Uber transaction report'],
  [/BalanceDetails|LEDGER/, 'Bolt balance statement'], [/getPayouts/, 'Bolt payout list'], [/^uber/i, 'Uber payment statement'], [/^bolt/i, 'Bolt payout list']];
export const sourceName = (s, platform) => (SOURCE.find(([re]) => re.test(String(s || ''))) || [])[1] || `${sourceLabel(platform)} records`;
function everyPanel(root, all) {
  if (!all.length) return;
  const p = panel('Every settlement on record', 'What each platform filed, where it was read and when. No date is inferred: a row exists because the platform named that date.', 'payout-rows');
  root.append(p.panel);
  const table = tableFrom(all, [arrivedCol, platformCol, fleetCol,
    { label: 'Settlement amount', key: 'wire', num: true, render: (r) => M2(r.wire) }, periodCol,
    { label: 'Variance vs Uber opening balance', key: 'balance_delta', num: true, absent: 'no opening balance is held for any of these days.',
      render: (r) => (r.balance_delta == null ? absent('—', r.platform === 'uber' ? 'Uber’s statement for that day is not held' : `${sourceLabel(r.platform)} publishes no opening balance`)
        : `<span title="${esc(`Uber’s opening balance that day was ${M2(r.opening_balance)}. The two are close and need not be equal.`)}">${esc(signedMoney(r.balance_delta))}</span>`) },
    { label: 'Read from', key: 'source', render: (r) => `${esc(sourceName(r.source, r.platform))}${r.listed_by_provider === false
      ? ` ${pill('not listed yet', null, 'Bolt’s balance statement shows this payout leaving. Bolt’s payout list does not show it yet; when it does, that row replaces this one and nothing is counted twice.')}` : ''}` },
    { label: 'Collected by FleetMirror at', key: 'collected_at', render: (r) => (r.collected_at ? esc(dtStr(r.collected_at)) : absent('—', 'The time was not recorded.')) },
  ], { sortable: true, sortId: 'payout-rows', cards: true, cardLead: 'paid_on' });
  foldRows(p.body, table, { shown: 8, total: all.length, noun: 'settlement', key: 'payout-rows' });
}

/* ── 06 what each platform reports ──────────────────────────────────── */
function platformsPanel(root, d) {
  const coverage = d.coverage || [];
  const p = panel('What each platform reports about its payouts', 'A platform with nothing here has either not been collected or publishes no payout. Each row says which.', 'payout-coverage');
  root.append(p.panel);
  p.body.append(tableFrom(coverage, [
    { label: 'Platform', key: 'platform', render: (c) => `<b>${esc(sourceLabel(c.platform))}</b>` },
    { label: 'Reports its payouts', key: 'publishes_payouts', render: (c) => (c.publishes_payouts ? 'Yes' : 'No') },
    { label: 'On record', key: 'in_window', num: true,
      render: (c) => ((c.in_window || []).length ? c.in_window.map((t) => `${esc(sourceLabel(t.fleet_id))} <b>${M2(t.total)}</b><span class="dim"> · ${countOf(t.transfers, 'settlement')}</span>`).join('<br>')
        : absent('—', c.publishes_payouts ? 'none collected yet' : 'none published')) },
    { label: 'From – to', key: 'record_span',
      render: (c) => ((c.record_span || []).length ? c.record_span.map((s) => `${esc(sourceLabel(s.fleet_id))}: ${periodRange(s.earliest, s.latest)}`).join('<br>') : absent('—', c.publishes_payouts ? 'none collected yet' : 'none published')) },
    { label: 'When it pays', key: 'cadence', render: (c) => (c.cadence ? `<span class="wrap">${esc(c.cadence)}</span>` : absent('—', c.publishes_payouts ? 'not known' : 'none published')) },
  ], { sortId: 'payout-coverage', cards: true, cardLead: 'platform' }));
  for (const c of coverage.filter((x) => x.absent)) p.body.append(note(`${sourceLabel(c.platform)}: ${c.absent}`, c.publishes_payouts ? 'warn' : null));
  /* An expected payout nobody has seen. Two different absences: Bolt's own
     statement was read and shows none, or that day has not been stored. */
  for (const c of coverage) for (const m of (c.expected_missing || [])) {
    p.body.append(note(`${sourceLabel(c.platform)} · ${sourceLabel(m.fleet_id)}: no payout is held for Monday ${dateStr(m.expected_on)}. ${m.ledger_read
      ? 'Bolt’s balance statement for that day was read and shows none, and its payout list does not show one either. Bolt has skipped a fleet on a Monday before.'
      : 'Bolt’s balance statement for that day has not been collected yet, so this is a gap in what is held and not a sign that Bolt skipped it.'}`, 'warn'));
  }
}

/* ── 07 the platforms' own account, day by day ──────────────────────── */
function booksPanel(root, days) {
  if (!days.length) return;
  const p = panel('Platform account statement, by day', 'Uber’s own balances, and Yango’s and Bolt’s dated entries added up for each day.', 'payout-days');
  root.append(p.panel);
  const m = (k, why) => (r) => (r[k] == null ? absent('—', typeof why === 'function' ? why(r) : why) : M2(amt(r[k])));
  const noBalance = (r) => `${sourceLabel(r.platform)} publishes no running balance`;
  const signedCell = (k, why) => (r) => (r[k] == null ? absent('—', why(r)) : M2(Number(r[k])));
  const none = (what) => (r) => `${sourceLabel(r.platform)} publishes no ${what}`;
  const table = tableFrom(days, [
    { label: 'Date', key: 'day', render: (r) => `<b>${esc(dateStr(r.day))}</b>` }, platformCol, fleetCol,
    { label: 'Kind', key: 'basis', render: (r) => (r.basis === 'statement' ? pill('statement', null, 'the platform’s own balances, which close against each other') : pill('added up', null, 'added up here from the platform’s dated entries; there is no balance to check it against')) },
    { label: 'Opening balance', key: 'opening_balance', num: true, render: signedCell('opening_balance', noBalance) },
    { label: 'Added by the platform', key: 'earnings', num: true, render: signedCell('earnings', none('earnings line')) },
    { label: CASH_KEPT, key: 'cash_collected', num: true, render: m('cash_collected', none('cash line')) },
    { label: 'Platform fee', key: 'commission', num: true, render: m('commission', () => 'taken out before the money reaches the account, so there is no fee line') },
    { label: 'Paid out', key: 'bank_transferred', num: true, render: m('bank_transferred', none('payout to the company')) },
    { label: 'Closing balance', key: 'closing_balance', num: true, render: signedCell('closing_balance', noBalance) },
  ], { sortable: true, sortId: 'payout-days', cards: true, cardLead: 'day' });
  foldRows(p.body, table, { shown: 14, total: days.length, noun: 'day', key: 'payout-days' });
  const st = days.filter((r) => r.basis === 'statement').length;
  p.body.append(note(`${countOf(st, 'day')} ${plural(st, 'comes', 'come')} from a platform statement and ${countOf(days.length - st, 'day')} ${plural(days.length - st, 'is', 'are')} added up here from dated entries. `
    + '— means the platform publishes no such figure; AED 0.00 means it published one and it was nothing.'));
}
const CASH_KEPT = 'Cash kept by drivers';

/* ── 08 where Uber's two documents disagree, only when they do ──────── */
function disagreePanel(root, a) {
  if (!a || !(a.disagreements || []).length) return;
  const p = panel(`${countOf(a.disagreements.length, 'settlement')} where Uber’s two reports disagree`, 'Both amounts are kept. Neither has replaced the other.', 'payout-audit');
  root.append(p.panel);
  p.body.append(tableFrom(a.disagreements, [arrivedCol, fleetCol,
    { label: 'Uber payment statement', key: 'register', num: true, render: (r) => M2(r.register) },
    { label: 'Uber transaction report', key: 'transaction_report', num: true, render: (r) => M2(r.transaction_report) },
    { label: 'Difference', key: 'difference', num: true, render: (r) => `<b class="dl">${esc(signedMoney(r.difference))}</b>` },
  ], { sortId: 'payout-audit-disagree', cards: true, cardLead: 'paid_on' }));
}

/* ── † ──────────────────────────────────────────────────────────────── */
function absencePanel(root, { d, rec, ok, all }) {
  const c = checkedTotals(all);
  const why = new Map();
  all.filter((r) => !checkable(r)).forEach((r) => { const k = whyNot(r).replace(/holds \d+ of the \d+ days/, 'holds only part of the week'); why.set(k, (why.get(k) || 0) + 1); });
  const missing = ok ? missingDays(rec) : null;
  const au = ok ? auditSpan(rec.audit?.windows) : null;
  const silent = (d.coverage || []).filter((x) => !x.publishes_payouts);
  const unread = all.filter((r) => r.bank && !r.bank.has && !r.bank.looked).length;
  const host = el('div'); root.append(host);
  absenceBand(host, [
    d.bank_statements ? { label: 'Settlements the bank has', fig: `${fmt(all.filter((r) => r.bank?.has).length)} of ${fmt(all.length)}`, html: true,
      why: `Only a settlement with a matched bank line counts. ${unread ? `For ${fmt(unread)} of them no bank statement is loaded. ` : ''}<a href="${href('bank-match')}">Open Bank match</a>` }
      : { label: T.BANK_STATEMENT, none: 'Not read', html: true, why: `No bank statement is loaded, so every settlement here is what a platform or the card company reports. <a href="${href('bank-match')}">Load one on Bank match</a>` },
    { label: 'Settlements that cannot be checked', fig: ok ? `${fmt(c.rows - c.n)} of ${fmt(c.rows)}` : null, none: 'Not loaded',
      why: ok ? ([...why.entries()].map(([k, n]) => `${fmt(n)}: ${k}`).join('; ') || 'Every settlement names its week and Uber’s payout report is held for it.') + (why.size ? '.' : '') : 'The comparison did not load.' },
    { label: 'Uber statement days not collected', fig: missing == null ? null : fmt(missing), none: ok ? 'Uber is filtered out' : 'Not loaded', html: true,
      why: `A day with no statement is not a day with no payout. <a href="${href('payouts', 'ask')}">Ask Uber about a day</a>` },
    au?.days ? { label: 'Days checked against Uber’s transaction report', fig: countOf(au.days, 'day'),
      why: `${dateStr(au.from)} – ${dateStr(au.to)}${au.fleets > 1 ? ', each fleet' : ''}: every payout Uber made on those days is here${rec.audit.wires_the_audit_added ? `, and ${countOf(rec.audit.wires_the_audit_added, 'payout')} came from that report` : ', and the two reports hold the same payouts'}. On other days only the likely payout dates were asked for.` }
      : ok ? { label: 'Days checked against Uber’s transaction report', none: 'None', why: 'Uber’s transaction report has not been read for these payouts, so only the likely payout dates were asked for.' } : null,
    silent.length ? { label: `${joinAnd(silent.map((x) => sourceLabel(x.platform)))} payouts`, none: 'Not published', why: `${joinAnd(silent.map((x) => sourceLabel(x.platform)))} ${plural(silent.length, 'publishes', 'publish')} no payout to the company, so ${silent.length === 1 ? 'its' : 'their'} money is not checked on this page.` } : null,
  ]);
  pageFoot({ basis: 'The settlement is Uber’s or Bolt’s own payout record. The payout report is Uber’s list of the same money, driver by driver. So this checks one Uber document against another; the variance does not check either against the bank.',
    colophon: ['The whole record', `${fmt(all.length)} settlements`] }, root);
}
