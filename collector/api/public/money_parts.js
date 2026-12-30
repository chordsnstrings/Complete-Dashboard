/* WHAT THE CASH, RECEIVABLES AND RECORD PAGES DRAW THE SAME WAY.
   ─────────────────────────────────────────────────────────────────────
   "How much cash do drivers hold?" had six answers on 2026-12-24 because
   each page worked it out. The figure has one read now (api/cash_held.js,
   GET /api/money/cash-held) and this file is its one drawing: the build line
   by line, the reasons it is "at most", and a driver's own row. A page that
   shows cash held takes both from here and does no sum of its own. */
import { el, esc, statement, money, countOf, dateStr, tableFrom, sourceLabel } from './ui.js';
import { fmt } from './charts.js';
import { href, personAddr, state } from './data.js';
import { canOpenView } from './access.js';
import { T } from './terms.js';

/** " on Bolt", " in Egari", " on Bolt in Egari", or nothing with no filter.
    A balance read with a filter on is that part's balance. Filtered to Bolt
    the hotels page said "Nobody owes the fleet for a ride" while the hotels
    owed AED 360.00 (review of 2026-12-25), so each headline says its part. */
export const onlyWords = () => `${state.platform ? ` on ${sourceLabel(state.platform)}` : ''}${state.fleet ? ` in ${sourceLabel(state.fleet)}` : ''}`;

/** "at most AED 168,984.94", or the plain figure when nothing is missing. */
export const heldText = (a) => `${a.at_most ? 'at most ' : ''}${money(a.value)}`;

/** Cash Operations took from a driver and Accounts has not accepted yet
    (api/cash_taken.js). It is said beside every figure of cash held and is in
    none of them: the driver still holds it until somebody accepts it. */
export const takenWords = (t) => (t ? `${t.amount == null ? 'Cash' : money(t.amount)} taken by Operations, waits for Accounts` : '');
export const takenHtml = (t) => (t ? `<div class="dim ct-waits" data-fx="keep">${esc(takenWords(t))}</div>` : '');

/* The build: opening counts + cash fares + advances − card − hand-ins. A line
   nobody has recorded prints a dash and the reason, never a nought. */
export const heldStatement = (a) => statement([
  ...(a.lines || []).map((l) => ({ label: l.label, ...(l.value == null ? { na: `${l.absent_reason || 'not recorded'}.` }
    : { value: money(l.value), note: l.note || '' }) })),
  { label: T.CASH_DRIVERS, value: money(a.value), kind: 'total', note: a.at_most ? 'at most: see why under this table' : '' },
]);

/** The day the figure starts, in one line a reader sees without opening a note. */
export const heldFrom = (a) => (a.counted
  ? `Counted from each driver’s opening count, or from ${dateStr(a.from)} without one.`
  : `Counted from ${dateStr(a.from)}. Cash from before that day is not in it.`);

/* Why the figure is a ceiling, one short line each. */
export function heldReasons(a) {
  const box = el('div', 'held-why');
  (a.at_most_reasons || []).forEach((w) => box.append(el('p', 'cap', `At most, because ${esc(w)}.`)));
  if (a.unplaced_cash) box.append(el('p', 'cap', `${esc(money(a.unplaced_cash))} of it was taken on accounts no driver is named for.`));
  if (a.note) box.append(el('p', 'cap', `${esc(a.note)}.`));
  return box;
}

export const driverLink = (id, name, tab = null) => (id != null && canOpenView('driver')
  ? `<a class="ent" href="${esc(href('driver', personAddr(id), tab))}">${esc(name || 'Driver')}</a>` : esc(name || 'Driver'));

/* A date a driver has held cash since, and for how many days. Over the limit
   it says so in words, not only in a colour. */
export const daysText = (n) => (n == null ? '—' : countOf(n, 'day'));
export const heldDays = (r, stale = 3) => (r.days_held == null ? '<span class="dim">—</span>'
  : r.days_held > stale ? `<span class="tag warn">${esc(daysText(r.days_held))}</span>` : esc(daysText(r.days_held)));
export const sinceCell = (r) => (r.oldest_open_day ? esc(dateStr(r.oldest_open_day)) : '<span class="dim">—</span>');
export const lastHandIn = (r) => (r.last_hand_in ? `${esc(money(r.last_hand_in.amount))} <span class="dim">${esc(dateStr(r.last_hand_in.on))}</span>`
  : '<span class="dim">none recorded</span>');

/* A link to a form that lives under Record, only for a reader who may open it. */
export const formLink = (view, words, ...rest) => (canOpenView(view)
  ? `<a class="lnk" href="${esc(href(view, ...rest))}">${esc(words)}</a>` : '');
export const formLine = (...links) => {
  const p = el('p', 'cap form-link');
  links.filter(Boolean).forEach((x) => { if (typeof x === 'string') p.insertAdjacentHTML('beforeend', x); else p.append(x); });
  return p;
};

/* What a rider paid with goes somewhere first; the words for each place. */
export const LANDS = {
  platform: ['The platform, then the bank', null],
  cash_drivers: [T.CASH_DRIVERS, ['settlement', 'cash']],
  cash_office: [T.CASH_OFFICE, ['where']],
  bank: ['The bank', null],
  receivable: ['Hotels owed', ['settlement', 'receivables']],
  nothing: ['Nothing to collect', null],
  unknown: ['Not known', null],
};
export const landsCell = (m) => {
  const [name, to] = LANDS[m.lands_in] || LANDS.unknown;
  const words = m.method === 'salary' ? 'Owed from staff salaries' : name;
  return to && canOpenView(to[0]) ? `<a class="lnk" href="${esc(href(...to))}">${esc(words)}</a>` : esc(words);
};

/** How riders paid, one row per way of paying, with the total in the foot. */
export function methodCols(total) {
  return [
    { label: 'How the rider paid', key: 'label', render: (m) => `<b>${esc(m.label)}</b><br><span class="dim">${esc(m.meaning || '')}</span>` },
    { label: T.GROSS_REVENUE, key: 'revenue', num: true, render: (m) => (m.revenue == null
      ? `<span class="dim">${m.method === 'complimentary' ? 'no fare' : 'no fare yet'}</span>` : esc(money(m.revenue))) },
    { label: 'Share', key: 'share', num: true, sortValue: (m) => m.revenue || 0,
      render: (m) => (m.revenue == null || !total?.revenue ? '—' : `${fmt(m.revenue / total.revenue * 100, 1)}%`) },
    { label: 'Bookings', key: 'trips', num: true, render: (m) => fmt(m.trips) },
    { label: 'With a fare', key: 'priced_trips', num: true, render: (m) => fmt(m.priced_trips) },
    { label: 'Revenue per Trip', key: 'avg_fare', num: true, render: (m) => (m.avg_fare == null ? '—' : esc(money(m.avg_fare, 'AED', 2))) },
  ];
}
export const methodFoot = (total) => ({ label: 'Total', revenue: esc(money(total.revenue)), share: total.revenue ? '100.0%' : '—',
  trips: fmt(total.trips), priced_trips: fmt(total.priced_trips),
  avg_fare: total.priced_trips ? esc(money(total.revenue / total.priced_trips, 'AED', 2)) : '—' });

/** What is owed as of today, by who owes it and how old: the four ages add up to the balance. */
export function ageingTable(r) {
  const buckets = r.ageing?.buckets || [];
  return tableFrom((r.groups || []).filter((x) => x.balance > 0), [
    { label: 'Who owes it', key: 'label', render: (x) => esc(x.label) },
    ...buckets.map((k, i) => ({ label: k.label, key: `a${i}`, num: true, sortValue: (x) => x.ageing[i], render: (x) => esc(money(x.ageing[i])) })),
    { label: 'Balance', key: 'balance', num: true, render: (x) => `<b>${esc(money(x.balance))}</b>` },
  ], { compact: true, cards: true, cardLead: 'label', foot: { label: 'Total', balance: esc(money(r.total)),
    ...Object.fromEntries(buckets.map((k, i) => [`a${i}`, esc(money(k.amount))])) } });
}

/* Why a driver has no figure is the server's answer for him, and there is more
   than one: no trip at all is not a platform that sent no commission. Advances
   and Advance limit gave the first reason for everybody, and Monthly payroll
   said "had no trip in this month" beside a last trip of yesterday (review of
   2026-12-25). `key` names the figure: <key> is null and <why> is the reason. */
export const whyNot = (rows, key = 'exposure_pct', why = 'exposure_absent_reason') => {
  const by = new Map();
  for (const r of rows) if (r[key] == null) by.set(r[why], (by.get(r[why]) || 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${countOf(n, 'driver')}: ${w || 'the reason was not sent'}.`).join(' ');
};
