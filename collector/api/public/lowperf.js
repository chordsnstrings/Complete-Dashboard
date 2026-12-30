/* THE LOW PERFORMERS PAGE, AND A WATCH LIST FOLLOWED.
   ═════════════════════════════════════════════════════════════════════════
   The operator, 2026-10-19, after the bottom-45 PDFs: "I want reports like
   this for the low performer on the platform … more comprehensive like this
   so that we can check their performance improvement as well" — and "don't
   keep drivers who only drives in hotel, or let us filter it out", and who
   belongs: "anyone who is earning less than the target per day".

   #low-performers[/FROM..TO[/HOTEL[.FLEET]]], top to bottom:
     00  GROSS REVENUE AGAINST TARGET — a statement (the target, what was
         achieved, the total shortfall), then who is below, by how far, the
         on-target drivers beside them, and who moved last week. The period,
         the hotel switch and the fleet are this page's own controls, carried
         in its address.
     01  WHY — each measured cause, how many carry it, its rule and the median
         of the on-target drivers.
     02  THE LIST — furthest behind first, grouped by how far, with a totals
         row; ten columns, the rest behind "More columns"; "Days ▸" opens one
         driver: the causes in words, the figures, a line a day, weekdays and
         hours against the fleet.
     03  DAY BY DAY — the bottom-45 report's grid, closed until asked for
         (109 drivers × 23 days was most of the page's height) and opened by
         itself for a print: every day's gross revenue, shaded against THAT
         day's own target; "off" for a day available and not worked; the row's
         two averages; every figure a link to that driver's day.
     04  WHEN — the list and the on-target drivers by weekday and by hour.
     05  WEEK BY WEEK — whole weeks, Monday to Sunday, each saying whether
         every platform has delivered and priced it.
     06  WATCH LISTS — save this list on a day and follow it (#watchlist/ID).

   ONE BASIS, ON EVERY FIGURE (the audit of 2026-12-24): this page is Gross
   Revenue against Gross Revenue target — fares before commission. Drivers and
   Top earners rank Net Revenue, after it. Both are right and they are not the
   same figure, so each says which it is.

   "AVAILABLE" is the target's own rule, not a platform's permission: a driver
   with a completed trip in the 8 days up to that day is asked a share of it,
   whether they drive or not.

   #watchlist/ID[/A_B]: one list followed — the members before and after the
   save (or any two days or spans), each against everyone else's move, and
   the same grid with a line on the save day.

   Every figure is the server's (api/lowperf.js): the targets are the Month
   target page's, rule for rule, and the page adds nothing up that it was
   not sent. Absent, never zero: a class withheld from the reader's role, a
   day not settled, a week too short to judge — each is said in words.

   PRINT. "Print / PDF" prints the page as a landscape A4: the controls fall
   away and the grid fits the width; the browser's own "Save as PDF" makes the
   file. The landscape @page lives in a <style> this page adds while it is on
   screen and takes away when it is not (landscape() below). A CSS named page
   was tried first and Chromium broke the sheet wherever the name changed —
   the first PDF was the shell's header and the credentials banner stretched
   over a whole page, the list starting on the second. */
import { api, alive, currentGen, href } from './data.js';
import { el, esc, money, fils, countOf, sourceLabel, panel, secHead, loading, dateStr, statement, dayFields } from './ui.js';
import { fmt } from './charts.js';
import { monthName } from './cost_ui.js';
import { T } from './terms.js';
import { withheldSentence } from './access_model.js';
import { downloadFile } from './target.js';
import { who, canDo, post } from './access.js';
import { dubaiDay } from './tz.js';
import { reach } from './reach.js';

export const HOTEL_MODES = ['hide', 'mostly', 'show'];
export const HOTEL_WORD = {
  hide: 'Hotel-only drivers not counted',
  mostly: 'Mostly-hotel drivers not counted',
  show: 'Hotel drivers counted',
};
const HOTEL_CHIP = { hide: 'Hide hotel-only', mostly: 'Hide mostly hotel', show: 'Show everyone' };
const FLEETS = ['ecosine', 'egari'];
const BAND_WORD = { lt50: 'Under half of target', lt80: 'Half to 80% of target', lt100: '80% of target or more' };
const TREND = {
  improving: { mark: '▲', word: 'up', tone: 'tg-over' },
  slipping: { mark: '▼', word: 'down', tone: 'tg-under' },
  steady: { mark: '', word: 'steady', tone: '' },
};
/* The name every figure on this page carries. */
const ACHIEVED = `${T.GROSS_REVENUE} achieved`;
const TARGET = `${T.GROSS_REVENUE} target`;
/** "−1.6 pts": a move in points of target, its sign always said. */
export const pts = (x) => (x == null ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${fmt(Math.abs(x), 1)} pts`);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (d) => DAY_RE.test(String(d || ''));
const aed = (v) => (v == null ? '—' : money(v));
const n0 = (v) => (v == null ? '—' : fmt(v));
const pc = (v) => (v == null ? '—' : `${fmt(v, 1)}%`);
const said = (cls, lvl) => withheldSentence(cls, { level: lvl === 'A' || lvl === 'M' ? lvl : '' });
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDay = (d) => {
  const t = new Date(`${d}T12:00:00Z`);
  return `${WD[t.getUTCDay()]} ${t.getUTCDate()} ${MON[t.getUTCMonth()]}`;
};
/** "1–23 Dec 2026", "28 Nov – 4 Dec 2026": a span of days, its year said once. */
export function spanWords(a, b) {
  if (!isDay(a) || !isDay(b)) return '';
  if (a === b) return dateStr(`${a}T12:00:00`);
  const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
  const left = y1 !== y2 ? `${d1} ${MON[m1 - 1]} ${y1} – ` : m1 !== m2 ? `${d1} ${MON[m1 - 1]} – ` : `${d1}–`;
  return `${left}${d2} ${MON[m2 - 1]} ${y2}`;
}
/* The page's content sits in its own stack: the router clones #view's
   attributes onto the next page's root (app.js freshView), so a class put on
   #view itself would follow the reader to the next page. */
const pageBox = (root) => {
  const box = el('div', 'stack lp-page');
  root.append(box);
  return box;
};
export const PRINT_ID = 'lp-print';
export const PRINT_CSS = '@media print{@page{size:A4 landscape;margin:9mm}}';
/** A landscape A4 for printing, in the document only while `host` is on it:
    removed on the next navigation, and checked again before any print. */
export function landscape(host) {
  if (typeof document === 'undefined' || !document.head) return;
  if (!document.getElementById(PRINT_ID)) {
    const st = document.createElement('style');
    st.id = PRINT_ID;
    st.textContent = PRINT_CSS;
    document.head.append(st);
  }
  const off = () => {
    if (host.isConnected) return;
    document.getElementById(PRINT_ID)?.remove();
    window.removeEventListener('hashchange', later);
    window.removeEventListener('beforeprint', off);
    window.removeEventListener('beforeprint', fit);
  };
  const later = () => setTimeout(off, 250);
  const fit = () => fitGrids(host);
  window.addEventListener('hashchange', later);
  window.addEventListener('beforeprint', off);
  window.addEventListener('beforeprint', fit);
}
/* The grid fitted to the printed page's width, however many days it holds.
   ─────────────────────────────────────────────────────────────────────────
   The averages close each row, on the right — the first thing a page too
   narrow cuts off. With the fares to the fils the mock's 22-day grid printed
   1,206 px wide on a landscape A4 of 1,054 px (297 mm less two 9 mm margins
   at 96 px an inch); in whole dirhams it had fitted to the pixel, so a
   31-day month overflowed even then. Before a print the grid is measured
   under the print rule's own type and padding (.lp-measure, app.css), at
   its own width rather than the frame's it stretches to, and given the zoom
   that brings it inside the page, as --lp-fit, which only the print rule
   reads — the screen never changes. */
export const PRINT_W = Math.floor(((297 - 2 * 9) / 25.4) * 96);
export const fitOf = (w, page = PRINT_W) => (w > page ? Math.floor((page / w) * 1000) / 1000 : 1);
export function fitGrids(host) {
  if (!host?.isConnected) return;
  document.body.classList.add('lp-measure');
  for (const g of host.querySelectorAll('.lp-grid')) g.style.setProperty('--lp-fit', String(fitOf(g.scrollWidth)));
  document.body.classList.remove('lp-measure');
}
/* Today in Dubai, by the shared clock rule (./tz.js), never the UTC day. */
const dubaiToday = () => dubaiDay(new Date());

/* ── the address ─────────────────────────────────────────────────────────── */
/** #low-performers[/FROM..TO[/HOTEL[.FLEET]]] → the request. */
export function parseParam(param, sub) {
  const m = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(String(param || ''));
  const [h, f] = String(sub || '').split('.');
  return {
    from: m && m[1] <= m[2] ? m[1] : null,
    to: m && m[1] <= m[2] ? m[2] : null,
    hotel: HOTEL_MODES.includes(h) ? h : 'hide',
    fleet: FLEETS.includes(f) ? f : null,
  };
}
export const pageHref = ({ from = null, to = null, hotel = 'hide', fleet = null } = {}) => {
  const p = from && to ? `${from}..${to}` : null;
  const s = hotel !== 'hide' || fleet ? `${hotel}${fleet ? `.${fleet}` : ''}` : null;
  return href('low-performers', p || (s ? 'month' : null), s);
};
const query = (o) => Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
export const listUrl = (r) => `/api/lowperf?${query({ from: r.from, to: r.to, hotel: r.hotel, fleet: r.fleet })}`;
export const listXlsx = (r) => `/api/export/lowperf.xlsx?${query({ from: r.from, to: r.to, hotel: r.hotel, fleet: r.fleet })}`;

/** The period chips: each a from–to the server would also choose. */
export function presets(today = dubaiToday()) {
  const y = addDays(today, -1);
  const first = `${y.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(first, -1);
  return [
    { key: 'month', label: 'Month so far', from: null, to: null },
    { key: 'last-month', label: 'Last month', from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
    { key: '14', label: 'Last 14 days', from: addDays(y, -13), to: y },
    { key: '7', label: 'Last 7 days', from: addDays(y, -6), to: y },
  ];
}

/* ── 00 the head ─────────────────────────────────────────────────────────── */
const cell = (key, label, value, subs, t2 = null) => `<div class="tg-cell${t2 ? ` tg-${t2}` : ''}" data-lp="${esc(key)}">`
  + `<span class="tg-l">${esc(label)}</span><b class="tg-v">${esc(value)}</b>`
  + (subs || []).filter(Boolean).map((s) => (typeof s === 'string' ? `<span class="tg-sub">${esc(s)}</span>`
    : `<span class="tg-sub${s.tone ? ` tg-${s.tone}` : ''}">${esc(s.text)}</span>`)).join('')
  + '</div>';

/** The period in words, for the caption and the print header. */
export function periodWords(v) {
  return `${spanWords(v.from, v.to)} · ${v.fleet ? sourceLabel(v.fleet) : 'both fleets'} · ${HOTEL_WORD[v.hotel] || ''}`;
}
/** What the listed drivers were asked, brought in and are short by. Counted
    from the rows this reader was sent where a fleet is withheld, so a
    one-fleet reader never reads a total the list under it cannot add up to. */
export function sumsOf(v) {
  const rows = v.rows || [];
  const t = v.totals || {};
  const scoped = Number(v._withheld?.FLEET) > 0;
  const sum = (k) => Math.round(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0) * 100) / 100;
  const target = scoped ? sum('gross_target') : t.below_target ?? null;
  const achieved = scoped ? sum('gross') : t.below_gross ?? null;
  return { scoped, target, achieved, short: target == null || achieved == null ? null : Math.round((target - achieved) * 100) / 100,
    pct: target ? Math.round((1000 * achieved) / target) / 10 : null,
    hotel: (t.hidden_hotel_only || 0) + (t.hidden_mostly_hotel || 0) };
}
/** The last week against the one before it, and why it cannot be read if one
    of them has not settled. */
const lastTwo = (v) => {
  const [, a, b] = v.weeks || [];
  return a && b ? { a, b, open: [b, a].find((w) => w.provisional) || null } : { a: null, b: null, open: null };
};

export function headHtml(v) {
  if (v.why) return `<p class="tg-absent">${esc(v.why)}</p>`;
  const rows = v.rows || [];
  const n = rows.length;
  const band = (k) => rows.filter((r) => r.band === k).length;
  const tr = (k) => rows.filter((r) => r.trend?.verdict === k).length;
  const t = v.totals || {};
  const S = sumsOf(v);
  const rest = v.yardstick?.rest;
  const { a, b, open } = lastTwo(v);
  const few = rows.filter((r) => !r.trend?.verdict).length;
  return '<div class="targetnow tg-page"><div class="tg-cells">' + [
    cell('below', 'Below target', S.scoped ? n0(n) : `${n0(n)} of ${n0(t.population)}`, [
      `${countOf(v.counted_days, 'day')} counted${S.hotel ? ` · ${countOf(S.hotel, 'hotel driver')} not counted` : ''}`]),
    cell('half', 'Under half of target', n0(band('lt50')), [
      `${n0(band('lt80'))} half to 80% · ${n0(band('lt100'))} at 80% or more`]),
    cell('rest', 'On-target drivers', rest?.pct == null ? '—' : pc(rest.pct), [
      rest ? `${countOf(rest.people, 'driver')} on or over target` : null,
      'of their own targets, the same days']),
    open ? cell('trend', 'Last week, own change', 'Not compared', [`${open.label} is provisional`, open.provisional])
      : cell('trend', 'Last week, own change', `${n0(tr('improving'))} ▲ up · ${n0(tr('slipping'))} ▼ down`, [
        a && b ? `by 10 points of target or more, ${b.label} against ${a.label}` : null,
        `${countOf(tr('steady'), 'steady', 'steady')}${few ? ` · ${n0(few)} too few days to judge` : ''}`]),
  ].join('') + '</div></div>';
}
/** The page's statement: the target, what came in, what is missing. */
export function statementOf(v) {
  if (v.why || !v.rows?.length) return null;
  const S = sumsOf(v);
  const said_ = v._withheld?.EARN != null ? said('EARN', v._withheld.EARN) : null;
  const val = (x) => (x == null ? { na: said_ || 'not measured' } : { value: money(x) });
  return statement([
    { label: TARGET, ...val(S.target), note: `each driver’s own daily targets, added up over ${countOf(v.counted_days, 'day')}` },
    { label: ACHIEVED, ...val(S.achieved), note: S.pct == null ? '' : `${pc(S.pct)} of target` },
    { label: 'Total shortfall', kind: 'total', ...val(S.short), note: `${countOf(v.rows.length, 'driver')} below target` },
  ]);
}

/* ── 01 the list ─────────────────────────────────────────────────────────── */
/** A person's written line: what the columns beside it do not say — the
    days not worked, and their own move last week, then the on-target
    drivers' move over the same two weeks. */
export function readingOf(r) {
  const out = [];
  if (r.days_off) out.push(`${countOf(r.days_off, 'available day')} not worked`);
  else if (r.days_active) out.push('worked every available day');
  const t = r.trend || {};
  if (t.verdict && t.change != null) {
    const me = t.change === 0 ? 'no change' : `${t.change > 0 ? 'up' : 'down'} ${fmt(Math.abs(t.change), 1)} points`;
    const them = t.rest_change == null ? '' : ` (on-target drivers ${t.rest_change === 0 ? 'no change' : `${t.rest_change > 0 ? 'up' : 'down'} ${fmt(Math.abs(t.rest_change), 1)}`})`;
    out.push(`last week ${me}${them}`);
  } else if (t.why) out.push(/provisional/.test(t.why) ? 'last week is provisional' : 'too few days to judge last week');
  const s = out.join('; ');
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}

const who_ = (r) => (r.name ? (r.driver_ext_id ? `<a href="${esc(href('driver', r.driver_ext_id))}">${esc(r.name)}</a>` : esc(r.name))
  : '<span class="mt-dim">(withheld)</span>');
/* A name nobody filed is no use alone: the platform account says which record
   to put a name on. */
const accountOf = (r) => (r.name === 'Name not on roster' ? `account ${r.driver_ext_id || (r.ids || [])[0] || 'not given'}` : '');
/** Their OWN change first, the arrow on it; the on-target drivers' second. */
const trendCell = (t) => {
  const k = TREND[t?.verdict];
  if (!k) return `<span class="mt-dim" title="${esc(t?.why || '')}">${/provisional/.test(t?.why || '') ? 'Provisional' : 'Too few days'}</span>`;
  return `<span class="${k.tone}">${k.mark ? `${k.mark} ` : ''}${esc(pts(t.change))}</span>`
    + `<span class="lp-meta">${k.word === 'steady' ? 'steady · ' : ''}${t.rest_change == null ? '' : `on-target ${esc(pts(t.rest_change))}`}</span>`;
};

/* The list's columns. The first ten are the answer; `more` ones are behind the
   button. One number a cell, its unit in the head — "85.7% / no Uber hours"
   and "2 · 0 · 4" were two and three figures in one. */
const COLS = (v) => {
  const wk = v.weeks || [];
  const Y = v.yardstick?.below;
  const S = sumsOf(v);
  const rows = v.rows || [];
  const sum = (k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const dash = '<span class="mt-dim">—</span>';
  const f = (x) => (x == null ? dash : esc(fils(x)));
  const n = (x, d) => (x == null ? dash : esc(fmt(x, d)));
  const cash = rows.filter((r) => r.cash_bookings != null && r.bookings != null);
  const cashB = cash.reduce((s, r) => s + r.bookings, 0);
  const hasH = rows.some((r) => r.online_h != null);
  return [
    /* Everybody on this list is below target, so red on every row said
       nothing the list's own name had not, and said it in colour alone. */
    { h: `% of ${TARGET}`, cell: (r) => `<b>${esc(pc(r.gross_pct))}</b><span class="lp-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, r.gross_pct || 0))}%"></i></span>`, foot: esc(pc(S.pct)) },
    { h: `${ACHIEVED} (AED)`, cell: (r) => f(r.gross), foot: f(S.achieved) },
    { h: `${TARGET} (AED)`, cell: (r) => `${f(r.gross_target)}${r.own_target ? '<br><small class="mt-dim">set for this driver</small>' : ''}`, foot: f(S.target) },
    { h: 'Shortfall (AED)', cell: (r) => f(r.gross_short), foot: f(S.short) },
    { h: 'Days available', t: 'Counted days with a completed trip in the 8 days up to them: each asks its share', cell: (r) => n(r.days_active), foot: n(sum('days_active')) },
    { h: 'Days worked', t: 'Available days with a completed trip', cell: (r) => n(r.days_driven), foot: n(sum('days_driven')) },
    ...wk.map((w, i) => ({ h: `${w.label}, %`, t: `% of ${TARGET} in this week${w.provisional ? `. Provisional: ${w.provisional}` : ''}`, sub: w.provisional ? 'provisional' : null,
      cell: (r) => (r.weeks?.[i]?.pct == null ? dash : esc(pc(r.weeks[i].pct))), foot: S.scoped ? dash : esc(pc(Y?.weeks?.[i]?.pct)) })),
    { h: 'Own change last week', t: 'Points of target, the last week against the one before', cell: (r) => trendCell(r.trend),
      foot: S.scoped || lastTwo(v).open || Y?.weeks?.[1]?.pct == null || Y.weeks[2]?.pct == null ? dash : esc(pts(Math.round((Y.weeks[2].pct - Y.weeks[1].pct) * 10) / 10)) },
    { more: 1, h: `${T.GROSS_REVENUE} per day worked (AED)`, cell: (r) => f(r.per_day_driven), foot: sum('days_driven') && S.achieved != null ? f(S.achieved / sum('days_driven')) : dash },
    { more: 1, h: 'Target per day (AED)', cell: (r) => f(r.per_day_target), foot: sum('days_active') && S.target != null ? f(S.target / sum('days_active')) : dash },
    { more: 1, h: 'Trips Completed', cell: (r) => n(r.trips), foot: rows.some((r) => r.trips != null) ? n(sum('trips')) : dash },
    { more: 1, h: 'Trips target', cell: (r) => n(r.trips_target), foot: n(sum('trips_target')) },
    { more: 1, h: 'Hours on a trip, per day worked', t: 'From the request to the drop-off, added up', cell: (r) => n(r.job_h_day, 1), foot: dash },
    { more: 1, h: 'Online Hours (Uber)', t: 'Only Uber sends Online Hours', cell: (r) => n(r.online_h, 1), foot: hasH ? n(sum('online_h'), 1) : dash },
    { more: 1, h: 'Cash share of bookings, %', cell: (r) => (r.cash_pct == null ? dash : esc(pc(r.cash_pct))), foot: cashB ? esc(pc(Math.round((1000 * cash.reduce((s, r) => s + r.cash_bookings, 0)) / cashB) / 10)) : dash },
    { more: 1, h: 'In words', cls: 'l lp-read', cell: (r) => esc(readingOf(r)), foot: '' },
  ];
};
export function listHtml(v, { more = false } = {}) {
  const wh = v._withheld || {};
  if (v.why) return `<p class="tg-absent">${esc(v.why)}</p>`;
  const rows = v.rows || [];
  if (!rows.length) return `<p class="tg-absent">${esc(`Every driver measured over ${periodWords(v)} reached their target.`)}</p>`;
  const notes = [];
  if (v.left_out?.length) {
    notes.push(`Not counted — a driver is measured only on settled days in a month with a target: ${v.left_out.map((d) => `${d.label}${d.why ? ` (${d.why.replace(/\.$/, '')})` : ''}`).join('; ')}.`);
  }
  if (Number(wh.FLEET) > 0) notes.push(`${countOf(Number(wh.FLEET), 'driver')} of a fleet your role does not see ${Number(wh.FLEET) === 1 ? 'is' : 'are'} not listed.`);
  for (const c of ['ID', 'CASH', 'COND', 'BK', 'VEH']) if (wh[c] != null) notes.push(said(c, wh[c]));
  const cols = COLS(v).filter((c) => more || !c.more);
  let i = 0;
  const body = ['lt50', 'lt80', 'lt100'].map((b) => {
    const list = rows.filter((r) => r.band === b);
    if (!list.length) return '';
    return `<tr class="lp-band"><th scope="rowgroup" colspan="${cols.length + 2}" class="l">${esc(BAND_WORD[b])} <span class="mt-dim">· ${esc(countOf(list.length, 'driver'))}</span></th></tr>`
      + list.map((r) => {
        i += 1;
        const meta = [accountOf(r), r.fleet ? sourceLabel(r.fleet) : '', r.plate || '', (r.platforms || []).map(sourceLabel).join(', '),
          r.hotel_share ? `hotel ${fmt(r.hotel_share, 0)}%` : ''].filter(Boolean).join(' · ');
        return `<tr data-pk="${esc(r.pk || '')}"><td class="mt-dim">${i}<button type="button" class="lp-open lp-noprint" data-open="${esc(r.pk || '')}" aria-expanded="false"`
          + ' title="Each day, the causes, the weekdays and the hours">Days ▸</button></td>'
          + `<th scope="row" class="l">${who_(r)}<span class="lp-meta">${esc(meta)}</span>${r.causes ? `<span class="lp-chips">${causeChips(r)}</span>` : ''}${reachOf(r)}</th>`
          + cols.map((c) => `<td${c.cls ? ` class="${c.cls}"` : ''}>${c.cell(r)}</td>`).join('') + '</tr>';
      }).join('');
  }).join('');
  const head = '<thead><tr><th scope="col">#</th><th scope="col" class="l">Driver</th>'
    + cols.map((c) => `<th scope="col"${c.cls ? ` class="${c.cls}"` : ''}${c.t ? ` title="${esc(c.t)}"` : ''}>${esc(c.h)}${c.sub ? `<span class="lp-meta">${esc(c.sub)}</span>` : ''}</th>`).join('') + '</tr></thead>';
  const foot = `<tfoot><tr class="lp-total"><td></td><th scope="row" class="l">All ${esc(fmt(rows.length))} below target</th>${cols.map((c) => `<td${c.cls ? ` class="${c.cls}"` : ''}>${c.foot}</td>`).join('')}</tr></tfoot>`;
  return `<p class="lp-noprint lp-morebar"><button type="button" class="chip${more ? ' on' : ''}" data-more="1" aria-pressed="${more}">${more ? 'Fewer columns' : 'More columns'}</button></p>`
    + `${notes.map((x) => `<p class="mt-note">${esc(x)}</p>`).join('')}`
    + `<div class="tablewrap"><table class="mt-t lp-t">${head}<tbody>${body}</tbody>${foot}</table></div>`
    + `<p class="cap mt-rule">${esc(RULE(v))}</p>`;
}
const RULE = (v) => `Every figure here is ${T.GROSS_REVENUE} against ${TARGET}: fares on every platform, before commission. `
  + 'A day’s target is its share of the month’s target, divided among the drivers available that day (a completed trip in the 8 days up to it). '
  + `A day available and not worked still asks its share. Trips target: the day’s minimum (${v.trips_min} on an average day). `
  + 'Up or down means 10 points of their own target or more, one whole week against the week before.';

/* ── 02 day by day ──────────────────────────────────────────────────────── */
/** One grid cell: the day's fares, shaded against that day's own target. The
    shade is always the fares' verdict, whatever the cell is set to print. */
export function cellClass(c) {
  if (c.share == null) return c.fares ? 'lp-c-none' : 'lp-c-blank';
  if (!c.trips && !c.fares) return 'lp-c-off';
  if (c.fares >= c.share - 0.005) return 'lp-c-over';
  if (c.fares >= c.share / 2) return 'lp-c-mid';
  return 'lp-c-low';
}
/** Minutes from Dubai midnight as a clock: 1440 is a drop-off after midnight. */
export const hhmm = (m) => (m == null ? '—' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
/* What a grid cell can print. The shade stays the fares' verdict in every one,
   so a short day reads short whatever is printed in it. */
export const GRID_METRICS = [
  { key: 'fares', label: `${T.GROSS_REVENUE}, AED` },
  { key: 'pct', label: '% of that day’s target' },
  { key: 'trips', label: 'Trips Completed' },
  { key: 'hours', label: 'Hours on a trip' },
  { key: 'start', label: 'First request' },
];
/* The grid's fares are to the fils, like every other money figure (ruling 2).
   ─────────────────────────────────────────────────────────────────────────
   The day cells, the row averages and the rows under the head printed whole
   dirhams — fmt(Math.round(x)) — while the opened driver, the phone and the
   Excel sheets printed the same figures with their fils. LPG put "Asked of
   each, AED" at the head of a row of those rounded figures, and arkiv_fils
   read "AED 457 457 457…" off the rendered page on e542bdb: 79 passed, 1
   failed, alone and in the full run. The cells print the figure alone, by
   fils(), because the row or the switch already names the currency. */
export function cellText(c, metric = 'fares') {
  const k = cellClass(c);
  if (k === 'lp-c-off') return 'off';
  if (k === 'lp-c-blank') return '';
  if (metric === 'pct') return c.share ? `${Math.round((100 * c.fares) / c.share)}%` : '—';
  if (metric === 'trips') return fmt(c.trips);
  if (metric === 'hours') return c.job_min == null ? '—' : fmt(Math.round(c.job_min / 6) / 10, 1);
  if (metric === 'start') return hhmm(c.first);
  return c.fares == null ? '—' : fils(c.fares);
}
/** The days a row's averages are taken over: counted, active, and (for the
    second) driven — the same days the gross and the target are counted on. */
const activeCells = (r) => (r.days || []).filter((c) => c.share != null);
const drivenCells = (r) => activeCells(r).filter((c) => c.trips > 0);
const mean = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
/** The row-end figures for a metric: per active day, and per day driven. */
export function rowAverages(r, metric = 'fares') {
  const A = activeCells(r);
  const D = drivenCells(r);
  if (metric === 'trips') return [mean(A.map((c) => c.trips)), mean(D.map((c) => c.trips))].map((x) => (x == null ? '—' : fmt(Math.round(x * 10) / 10, 1)));
  if (metric === 'hours') {
    const h = D.filter((c) => c.job_min != null).map((c) => c.job_min / 60);
    return ['', h.length ? fmt(Math.round(mean(h) * 10) / 10, 1) : '—'];
  }
  if (metric === 'start') {
    const f = D.map((c) => c.first).filter((x) => x != null).sort((x, y) => x - y);
    return ['', f.length ? hhmm(f[Math.floor((f.length - 1) / 2)]) : '—'];
  }
  if (metric === 'pct') return [r.avg_active_pct, r.avg_driven_pct].map((x) => (x == null ? '—' : `${fmt(x, 1)}%`));
  return [r.avg_active, r.avg_driven].map((x) => (x == null ? '—' : fils(x)));
}
/** Under the fares averages, each as a share of the target a day. */
const avgPct = (r, metric) => (metric !== 'fares' ? ['', ''] : [r.avg_active_pct, r.avg_driven_pct]
  .map((x) => (x == null ? '' : `<small>${esc(fmt(Math.round(x)))}%</small>`)));
/** Call the driver from the row, and the answer kept on it (./reach.js). */
export const reachOf = (r) => reach({ account: r.driver_ext_id || (r.ids || [])[0] || null, name: r.name || '', about: 'target' }).replace('<reach-call', '<reach-call class="lp-noprint"');
const dayHref = (r, day) => (r.driver_ext_id ? href('driver', r.driver_ext_id, 'day', { on: day }) : null);
export function gridHtml(v, { saved = null, metric = 'fares' } = {}) {
  const rows = v.rows || [];
  if (!rows.length || !v.days?.length) return '';
  const days = v.days;
  const col = (d) => `${d.counted ? '' : 'lp-nc'}${saved && d.day === saved ? ' lp-saved' : ''}`.trim();
  const avgHead = metric === 'hours' || metric === 'start'
    ? '<th scope="col" class="lp-avg"></th><th scope="col" class="lp-avg">Typical day worked</th>'
    : '<th scope="col" class="lp-avg">Average per day available</th><th scope="col" class="lp-avg">Average per day worked</th>';
  /* The rows under the head print the same figure as the cells: what each
     driver was asked, then the list's and everyone else's day (the server's
     list_* and rest_*), so a quiet day for everyone reads as one. */
  const unit = { fares: 'AED', pct: '% of target', trips: 'trips', hours: 'h on trip', start: 'start' }[metric] || 'AED';
  const refOf = (d, who) => {
    if (who === 'ask') {
      if (metric === 'fares') return d.share;
      if (metric === 'pct') return d.share == null ? null : 100;
      if (metric === 'trips') return d.share == null ? null : d.trips_min;
      return null;
    }
    if (metric === 'fares') return d[`${who}_avg`];
    if (metric === 'pct') return d[`${who}_avg`] == null || !d.share ? null : (100 * d[`${who}_avg`]) / d.share;
    if (metric === 'trips') return d[`${who}_trips`];
    if (metric === 'hours') return d[`${who}_job_h`];
    return d[`${who}_first`];
  };
  const refText = (x) => {
    if (x == null) return '—';
    if (metric === 'start') return hhmm(Math.round(x));
    if (metric === 'pct') return `${fmt(Math.round(x))}%`;
    if (metric === 'trips' || metric === 'hours') return fmt(Math.round(x * 10) / 10, 1);
    return fils(x);
  };
  const refEnd = (who) => {
    const xs = days.filter((d) => d.counted).map((d) => refOf(d, who)).filter((x) => x != null);
    if (!xs.length) return '—';
    if (metric === 'start') return refText([...xs].sort((p, q) => p - q)[Math.floor((xs.length - 1) / 2)]);
    return refText(mean(xs));
  };
  const endCols = (who) => (metric === 'hours' || metric === 'start'
    ? `<td class="lp-avg"></td><td class="lp-avg">${esc(refEnd(who))}</td>` : `<td class="lp-avg">${esc(refEnd(who))}</td><td class="lp-avg"></td>`);
  const refRow = (label, who, cls) => `<tr class="lp-ref ${cls}"><th scope="row" class="l lp-who">${esc(`${label}, ${unit}`)}</th>`
    + days.map((d) => `<td class="${col(d)}">${esc(refText(refOf(d, who)))}</td>`).join('') + `${endCols(who)}</tr>`;
  const asks = metric === 'fares' || metric === 'pct' || metric === 'trips';
  const head = '<thead><tr><th scope="col" class="l lp-who">Driver</th>'
    + days.map((d) => `<th scope="col" class="${col(d)}" title="${esc(d.counted ? `${d.label}: target per driver ${money(d.share)} on average — each by the class of car they drove, under daily targets by vehicle class` : `${d.label}: not counted — ${d.why || ''}`)}">`
      + `${esc(d.label.split(' ')[0].slice(0, 2))}<br>${esc(d.label.split(' ')[1])}</th>`).join('') + `${avgHead}</tr>`
    + (asks ? `<tr class="lp-share"><th scope="row" class="l lp-who">${esc(`Target per driver, ${unit}`)}</th>`
      + days.map((d) => `<td class="${col(d)}">${esc(refText(refOf(d, 'ask')))}</td>`).join('') + `${endCols('ask')}</tr>` : '')
    + (days.some((d) => d.list_avg != null) ? refRow(v.watch ? 'This list, average' : 'Below target, average', 'list', 'lp-ref-list') : '')
    + (days.some((d) => d.rest_avg != null) ? refRow(v.watch ? 'Everyone else, average' : 'On-target drivers, average', 'rest', 'lp-ref-rest') : '')
    + '</thead>';
  const body = rows.map((r) => {
    const avgs = rowAverages(r, metric);
    const pcs = avgPct(r, metric);
    return `<tr><th scope="row" class="l lp-who">${who_(r)}</th>`
      + (r.days || []).map((c, i) => {
        const t = cellText(c, metric);
        const link = t && t !== '' ? dayHref(r, days[i].day) : null;
        const tip = c.share != null || c.fares ? ` title="${esc(`${days[i].label}: ${money(c.fares)}${c.share != null ? ` of ${money(c.share)}` : ''}, ${c.trips} trips completed`
          + `${c.job_min != null ? `, ${fmt(Math.round(c.job_min / 6) / 10, 1)} h on trip` : ''}${c.first != null ? `, ${hhmm(c.first)}–${hhmm(c.last)}` : ''}`)}"` : '';
        return `<td class="${cellClass(c)} ${col(days[i])}"${tip}>${link ? `<a href="${esc(link)}">${esc(t)}</a>` : esc(t)}</td>`;
      }).join('')
      + `<td class="lp-avg">${esc(avgs[0])}${pcs[0]}</td><td class="lp-avg">${esc(avgs[1])}${pcs[1]}</td></tr>`;
  }).join('');
  const key = '<p class="lp-key"><span class="lp-k lp-c-over">812.40</span>at or above that day’s target'
    + '<span class="lp-k lp-c-mid">402.15</span>half to target<span class="lp-k lp-c-low">96.80</span>under half'
    + '<span class="lp-k lp-c-off">off</span>available, not worked<span class="lp-k lp-c-blank"></span>not available: no target that day'
    + (saved ? '<span class="lp-k lp-k-saved"></span>the day the list was saved' : '')
    + '<span>The shade is always the day’s Gross Revenue against its target. A figure opens that driver’s day.</span></p>';
  const pick = `<div class="chips lp-metric lp-noprint" role="group" aria-label="What each day shows">${GRID_METRICS.map((m) => `<button type="button" class="chip${m.key === metric ? ' on' : ''}" data-metric="${m.key}" aria-pressed="${m.key === metric}">${esc(m.label)}</button>`).join('')}</div>`;
  const rule = '<p class="cap mt-rule">Average per day available: their Gross Revenue over the counted days they were available, a day not worked counting as nothing. '
    + 'Average per day worked: over the days they worked. The two average rows take the drivers available on each day in the same way; '
    + 'Hours on a trip and the first request are over those who worked it, the first request as the middle value. '
    + 'Hours on a trip: from the request to the drop-off, added up. First request: the day’s first booking.</p>';
  return `${pick}${key}<div class="tablewrap lp-gridwrap"><table class="lp-grid">${head}<tbody>${body}</tbody></table></div>${rule}`;
}

/* ── why below target ─────────────────────────────────────────────────────── */
const CAUSE_LABEL = { days_off: 'Days off', short_days: 'Short days', low_rate: 'Low revenue per hour on a trip', late_start: 'Late starts', few_trips: 'Few trips', abandons: 'Driver cancellations after accepting' };
/** One cause in words: their figure and the on-target median. */
export function causeWords(key, c, r) {
  const n1 = (x) => fmt(x, 1);
  if (key === 'days_off') return r.days_driven === 0 ? `worked none of their ${countOf(r.days_active, 'available day')}`
    : `${r.days_off} of ${countOf(r.days_active, 'available day')} not worked (${n1(c.value)}%; on-target median ${c.rest == null ? '—' : `${n1(c.rest)}%`})`;
  if (key === 'short_days') return `${n1(c.value)} h on trip per day worked; on-target median ${n1(c.rest)} h`;
  if (key === 'low_rate') return `${money(c.value)} per hour on a trip; on-target median ${money(c.rest)}`;
  if (key === 'late_start') return `first request typically ${hhmm(c.value)}; on-target median ${hhmm(c.rest)}`;
  if (key === 'few_trips') return `${n1(c.value)} trips per day worked; on-target median ${n1(c.rest)}`;
  if (key === 'abandons') return `${countOf(r.abandoned, 'booking')} cancelled after accepting (${n1(c.value)}%); on-target median ${c.rest == null ? '—' : `${n1(c.rest)}%`}`;
  return '';
}
/** The causes this reader may read. One kept from their role comes without its
    figures: Finance, who sees no conduct, had a chip saying which driver cancels
    after accepting, and the page then crashed reading the missing figure (2026-12-28). */
export const causesOf = (r) => Object.keys(r?.causes || {}).filter((k) => r.causes[k]);
const causeChips = (r) => {
  const ks = causesOf(r);
  if (!r.causes) return '';
  return ks.map((k) => `<span class="lp-chip" title="${esc(causeWords(k, r.causes[k], r))}">${esc(CAUSE_LABEL[k] || k)}</span>`).join('');
};
export function causesHtml(v) {
  const t = v.totals || {};
  if (!t.causes || !v.rows?.length) return '';
  const md = v.medians || {};
  const restOf = { days_off: md.off_share == null ? '—' : `${fmt(md.off_share, 1)}% of available days off`,
    short_days: md.job_h_day == null ? '—' : `${fmt(md.job_h_day, 1)} h on trip per day worked`,
    low_rate: md.aed_per_job_h == null ? '—' : `${money(md.aed_per_job_h)} per hour on a trip`,
    late_start: md.start_med == null ? '—' : `first request ${hhmm(md.start_med)}`,
    few_trips: md.trips_day == null ? '—' : `${fmt(md.trips_day, 1)} trips per day worked`,
    abandons: md.abandon_pct == null ? '—' : `${fmt(md.abandon_pct, 1)}% of accepted bookings` };
  const rows = (v.cause_rules || []).map((c) => `<tr><th scope="row" class="l">${esc(c.label)}</th><td>${esc(fmt(t.causes[c.key] || 0))}</td>`
    + `<td class="l">${esc(c.rule)}</td><td class="l">${esc(restOf[c.key])}</td></tr>`).join('');
  return `<p class="mt-lede">${esc(`Each cause is measured against the median of the ${countOf(md.people ?? 0, 'on-target driver')}.`)}</p>`
    + '<div class="tablewrap"><table class="mt-t lp-causes"><thead><tr><th scope="col" class="l">Cause</th><th scope="col">Drivers</th>'
    + '<th scope="col" class="l">Named when</th><th scope="col" class="l">Median of on-target drivers</th></tr></thead>'
    + `<tbody>${rows}</tbody></table></div>`
    + `<p class="cap">${esc(`A driver can carry several. ${countOf(t.no_cause || 0, 'driver')} carr${(t.no_cause || 0) === 1 ? 'ies' : 'y'} none.`)}</p>`;
}

/* ── one driver in detail ─────────────────────────────────────────────────── */
const heat = (xs) => {
  const hi = Math.max(1, ...xs);
  return xs.map((x) => (x ? Math.min(4, 1 + Math.floor((3.999 * x) / hi)) : 0));
};
/** Twenty-four hours as shaded cells, each with its count on hover. */
export function hoursStrip(rowsOf) {
  return '<div class="tablewrap"><table class="lp-hours"><thead><tr><th scope="col" class="l"></th>'
    + Array.from({ length: 24 }, (_, h) => `<th scope="col">${h % 3 ? '' : String(h).padStart(2, '0')}</th>`).join('') + '</tr></thead><tbody>'
    + rowsOf.map(([label, xs, unit]) => {
      const lv = heat(xs);
      return `<tr><th scope="row" class="l">${esc(label)}</th>${xs.map((x, h) => `<td class="lp-h${lv[h]}" title="${esc(`${String(h).padStart(2, '0')}:00 — ${fmt(x)} ${unit}`)}"></td>`).join('')}</tr>`;
    }).join('') + '</tbody></table></div>';
}
export function weekdayBars(list, rest = null) {
  return '<div class="tablewrap"><table class="mt-t lp-wd"><thead><tr><th scope="col" class="l"></th>'
    + list.map((w) => `<th scope="col">${esc(w.label)}</th>`).join('') + '</tr></thead><tbody>'
    + `<tr><th scope="row" class="l">${esc(rest ? 'Below target' : '% of target')}</th>${list.map((w) => `<td>${w.pct == null ? '—' : `<b>${esc(fmt(Math.round(w.pct)))}%</b>`}${w.days != null ? `<span class="lp-meta">${esc(countOf(w.days, 'day'))}</span>` : ''}</td>`).join('')}</tr>`
    + (rest ? `<tr><th scope="row" class="l">On-target drivers</th>${rest.map((w) => `<td>${w.pct == null ? '—' : `${esc(fmt(Math.round(w.pct)))}%`}</td>`).join('')}</tr>` : '')
    + '</tbody></table></div>';
}
export function detailHtml(r, v) {
  const days = v.days || [];
  const ks = causesOf(r);
  const causes = r.causes ? `<ul class="lp-why">${ks.length ? ks.map((k) => `<li><b>${esc(CAUSE_LABEL[k] || k)}</b> — ${esc(causeWords(k, r.causes[k], r))}</li>`).join('')
    : '<li>No single cause stands out against the on-target drivers.</li>'}</ul>` : '';
  const cancelled = r.abandoned == null ? '—' : `${fmt(r.abandoned)}${r.abandon_pct != null ? ` (${fmt(r.abandon_pct, 1)}% of accepted)` : ''}`;
  const facts = [
    [`${T.GROSS_REVENUE} per day available`, r.avg_active == null ? '—' : `${money(r.avg_active)} (${pc(r.avg_active_pct)} of target)`],
    [`${T.GROSS_REVENUE} per day worked`, r.avg_driven == null ? '—' : `${money(r.avg_driven)} (${pc(r.avg_driven_pct)} of target)`],
    ['Target per day', aed(r.per_day_target)],
    ...(r.own_target ? [['Target set for this driver', `${money(r.own_target.amount)} a month from ${monthName(r.own_target.from)}. ${r.own_target.why}`]] : []),
    ['Hours on a trip, per day worked', r.job_h_day == null ? '—' : `${fmt(r.job_h_day, 1)} h`],
    [`${T.GROSS_REVENUE} per hour on a trip`, aed(r.aed_per_job_h)],
    [T.REVENUE_PER_TRIP, r.trips && r.gross != null ? money(r.gross / r.trips) : '—'],
    ['Trips Completed per day worked', r.trips_day == null ? '—' : fmt(r.trips_day, 1)],
    ['First request, last drop-off', r.start_med == null ? '—' : `${hhmm(r.start_med)} – ${hhmm(r.finish_med)} typically`],
    ['Online Hours (Uber), per day', r.online_h_day == null ? 'none sent by Uber' : `${fmt(r.online_h_day, 1)} h`],
    ['Distance (km) per day worked', r.km_day == null ? '—' : fmt(r.km_day, 1)],
    ['Driver cancellations after accepting', cancelled],
    ['Offers declined (Bolt sends these)', r.declined == null ? '—' : fmt(r.declined)],
  ];
  const factList = `<dl class="lp-facts">${facts.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${esc(x)}</dd></div>`).join('')}</dl>`;
  const lines = (r.days || []).map((c, i) => ({ c, d: days[i] })).filter(({ c }) => c.share != null || c.trips || c.bookings);
  const table = '<div class="tablewrap"><table class="mt-t lp-dt"><thead><tr><th scope="col" class="l">Day</th><th scope="col">Target per day (AED)</th>'
    + `<th scope="col">${T.GROSS_REVENUE} (AED)</th><th scope="col">% of target</th><th scope="col">Trips Completed</th><th scope="col">Bookings</th>`
    + '<th scope="col">First request</th><th scope="col">Last drop-off</th><th scope="col">Hours on a trip</th><th scope="col">Online Hours (Uber)</th><th scope="col">Distance (km)</th>'
    + `<th scope="col">${T.GROSS_REVENUE} per hour on a trip (AED)</th><th scope="col">${T.REVENUE_PER_TRIP} (AED)</th><th scope="col">Cancelled after accepting</th><th scope="col">Declined</th>`
    + '<th scope="col" class="l">Platforms</th><th scope="col" class="l">Car</th></tr></thead><tbody>'
    + lines.map(({ c, d }) => {
      const link = dayHref(r, d.day);
      const dim = '<span class="mt-dim">—</span>';
      const f = (x) => (x == null ? dim : esc(fils(x)));
      const h = (m) => (m == null ? dim : esc(fmt(Math.round(m / 6) / 10, 1)));
      return `<tr class="${cellClass(c)}-row"><th scope="row" class="l">${link ? `<a href="${esc(link)}">${esc(d.label)}</a>` : esc(d.label)}${d.counted ? '' : ' <span class="mt-dim">not counted</span>'}</th>`
        + `<td>${f(c.share)}</td>`
        + `<td class="${cellClass(c)}">${c.share != null && !c.trips && !c.fares ? 'off' : f(c.fares)}</td>`
        + `<td>${c.share && c.fares != null ? esc(`${Math.round((100 * c.fares) / c.share)}%`) : dim}</td>`
        + `<td>${c.trips == null ? dim : esc(fmt(c.trips))}</td><td>${c.bookings == null ? dim : esc(fmt(c.bookings))}</td>`
        + `<td>${c.first == null ? dim : esc(hhmm(c.first))}</td><td>${c.last == null ? dim : esc(hhmm(c.last))}</td>`
        + `<td>${h(c.job_min)}</td><td>${h(c.online_min)}</td>`
        + `<td>${c.km == null ? dim : esc(fmt(c.km, 1))}</td><td>${c.job_min && c.fares != null ? f(c.fares / (c.job_min / 60)) : dim}</td><td>${c.trips && c.fares != null ? f(c.fares / c.trips) : dim}</td>`
        + `<td>${c.abandoned == null ? dim : esc(fmt(c.abandoned))}</td><td>${c.declined == null ? dim : esc(fmt(c.declined))}</td>`
        + `<td class="l">${esc((c.platforms || []).map(sourceLabel).join(', ') || '—')}</td><td class="l">${esc(c.plate || '—')}</td></tr>`;
    }).join('') + '</tbody></table></div>';
  const fleetH = v.hours?.fleet || Array(24).fill(0);
  return `<div class="lp-detail">${causes}${factList}${table}`
    + `<p class="lp-sub">% of target by weekday, over the counted days</p>${weekdayBars(r.weekdays || [])}`
    + `<p class="lp-sub">When they work, against when the fleet is booked</p>${hoursStrip([['Their completed trips', r.hours || Array(24).fill(0), 'trips'], ['Fleet bookings', fleetH, 'bookings']])}</div>`;
}

/* ── when: weekdays and hours, the list against everyone else ─────────────── */
export function patternsHtml(v) {
  if (!v.weekdays || !v.rows?.length) return '';
  const h = v.hours || {};
  return `<p class="lp-sub">% of their own ${esc(TARGET)} by weekday, over the counted days</p>${weekdayBars(v.weekdays.below, v.weekdays.rest)}`
    + `<p class="lp-sub">Trips Completed by the hour they were requested, against the fleet’s bookings</p>`
    + hoursStrip([['Below target', h.below || [], 'trips'], ['On-target drivers', h.rest || [], 'trips'], ['Fleet bookings', h.fleet || [], 'bookings']])
    + '<p class="cap mt-rule">Each row is shaded against its own busiest hour. Hover an hour for its count.</p>';
}

/* ── the weeks, below target beside on target ────────────────────────────
   Each week's share, and under it the two figures the share is made of: the
   on-target drivers went from 138.2% to 102.4% in one week, and nothing said
   whether fewer fares had arrived or fewer had been earned. The row under the
   head answers the first half: every platform delivered and priced, or not. */
export function weeksHtml(v) {
  const y = v.yardstick;
  if (!y || !v.weeks?.length) return '';
  const { open } = lastTwo(v);
  const move = (s) => (open || s.weeks[1].pct == null || s.weeks[2].pct == null ? null : Math.round((s.weeks[2].pct - s.weeks[1].pct) * 10) / 10);
  const row = (label, s) => `<tr><th scope="row" class="l">${esc(label)}</th>`
    + s.weeks.map((w) => `<td>${esc(pc(w.pct))}${w.gross == null || !w.target ? '' : `<span class="lp-meta">${esc(money(w.gross))} of ${esc(money(w.target))}</span>`}</td>`).join('')
    + `<td>${move(s) == null ? (open ? '<span class="mt-dim">Provisional</span>' : '—') : esc(pts(move(s)))}</td></tr>`;
  /* One late day says its reason. Several say which days, or a week that
     nothing priced filled its cell with seven copies of one sentence. */
  const late = (w) => (w.open_days || []);
  const state = (w) => (w.provisional ? (late(w).length > 1 ? `Provisional. ${late(w).length} days are not fully priced or not over: ${late(w).join(', ')}` : `Provisional. ${w.provisional}`)
    : w.counted_days < 7 ? `${countOf(w.counted_days, 'day')} of 7 counted: no target was set for the others` : 'Yes, all 7 days');
  return `<div class="tablewrap"><table class="mt-t lp-weeks"><thead><tr><th scope="col" class="l">% of their own ${esc(TARGET)}</th>`
    + v.weeks.map((w) => `<th scope="col">${esc(w.label)}</th>`).join('')
    + '<th scope="col">Change, last week</th></tr></thead><tbody>'
    + row(`Below target (${fmt(y.below.people)})`, y.below) + row(`On target (${fmt(y.rest.people)})`, y.rest)
    + `<tr class="lp-settled"><th scope="row" class="l">Every platform delivered and priced</th>${v.weeks.map((w) => `<td${late(w).length > 1 ? ` title="${esc(w.provisional)}"` : ''}>${esc(state(w))}</td>`).join('')}<td></td></tr>`
    + '</tbody></table></div><p class="cap">Weeks run Monday to Sunday.</p>';
}

/* ── the page ────────────────────────────────────────────────────────────── */
function controlsHtml(r, v) {
  const ps = presets(v?.today || dubaiToday());
  const on = (p) => (p.from === r.from && p.to === r.to) || (!p.from && !r.from);
  const chip = (h, label, pressed) => `<a class="chip${pressed ? ' on' : ''}" href="${esc(h)}" aria-current="${pressed ? 'true' : 'false'}">${esc(label)}</a>`;
  return '<div class="lp-ctl lp-noprint">'
    + `<div class="chips" role="group" aria-label="Period">${ps.map((p) => chip(pageHref({ ...r, from: p.from, to: p.to }), p.label, on(p))).join('')}`
    + `<form class="lp-range"><label>From <input type="date" name="from" value="${esc(v?.from || '')}"></label>`
    + `<label>to <input type="date" name="to" value="${esc(v?.to || '')}"></label><button class="btn sec" type="submit">Show</button></form></div>`
    + `<div class="chips" role="group" aria-label="Hotel drivers">${HOTEL_MODES.map((h) => chip(pageHref({ ...r, hotel: h }), HOTEL_CHIP[h], r.hotel === h)).join('')}</div>`
    + `<div class="chips" role="group" aria-label="Fleet">${[null, ...FLEETS].map((f) => chip(pageHref({ ...r, fleet: f }), f ? sourceLabel(f) : 'Both fleets', r.fleet === f)).join('')}</div>`
    + '<div class="chips lp-acts"><button type="button" class="btn sec" data-act="xlsx">Excel ⤓</button>'
    + '<button type="button" class="btn sec" data-act="print">Print / PDF</button>'
    + '<button type="button" class="btn sec" data-act="print-all" title="Every driver opened to their days, then printed">Print with every driver</button>'
    + '<span class="mt-xmsg" role="status" hidden></span></div></div>';
}

/** Open or close one driver's days under their row in the list. */
function toggleDetail(btn, v, byPk, open = null) {
  const tr = btn.closest('tr');
  const next = tr?.nextElementSibling;
  const isOpen = next?.classList.contains('lp-drow');
  const want = open == null ? !isOpen : open;
  if (want === isOpen) return false;
  btn.setAttribute('aria-expanded', String(want));
  btn.textContent = want ? 'Days ▾' : 'Days ▸';
  if (!want) { next.remove(); return true; }
  const r = byPk.get(btn.dataset.open);
  if (!r) return false;
  const d = document.createElement('tr');
  d.className = 'lp-drow';
  d.innerHTML = `<td colspan="${tr.children.length}">${detailHtml(r, v)}</td>`;
  tr.after(d);
  /* The list is wider than a narrow screen and scrolls inside its frame; the
     detail is held to the frame's width and pinned to its left edge, so it
     reads without scrolling the list sideways. Print lets it go (app.css). */
  const wrap = tr.closest('.tablewrap');
  const box = d.querySelector('.lp-detail');
  if (wrap && box) box.style.width = `${wrap.clientWidth}px`;
  return true;
}

/** The saved lists, and saving this one. */
export function watchListsHtml(lists, v, { editor = canEditWatch() } = {}) {
  const items = (lists || []).map((l) => `<li><a href="${esc(href('watchlist', String(l.id)))}">${esc(l.name)}</a>`
    + ` <span class="mt-dim">· saved ${esc(shortDay(l.saved_day))} · ${esc(countOf(l.members, 'person', 'people'))}`
    + `${l.period_from ? ` · from ${esc(shortDay(l.period_from))} – ${esc(shortDay(l.period_to))}` : ''}</span></li>`).join('');
  const save = !v?.rows?.length ? ''
    : editor ? `<form class="lp-save lp-noprint"><label>Save these ${esc(countOf(v.rows.length, 'person', 'people'))} as a watch list `
      + `<input name="name" maxlength="120" required value="${esc(`Below target ${shortDay(v.from)} – ${shortDay(v.to)}`)}"></label>`
      + '<button class="btn" type="submit">Save watch list</button><span class="mt-xmsg" role="status" hidden></span></form>'
      : `<p class="mt-note lp-noprint">${esc(who.signedIn ? 'Watch lists are kept by the Owner and the Operations managers.'
        : 'Sign in as the Owner or an Operations manager to save this list and follow it from today.')}</p>`;
  return `${items ? `<ul class="lp-lists">${items}</ul>` : '<p class="mt-note">No watch list has been saved yet.</p>'}${save}`;
}
/** The grid's cell switch: redraw the grid with the chosen figure in it. */
function metricSwitch(host, draw) {
  host.addEventListener('click', (e) => {
    const b = e.target.closest('[data-metric]');
    if (!b) return;
    const x = host.querySelector('.lp-gridwrap')?.scrollLeft || 0;
    host.innerHTML = draw(b.dataset.metric);
    const w = host.querySelector('.lp-gridwrap');
    if (w) w.scrollLeft = x;
  });
}
export const canEditWatch = () => who.signedIn === true && who.kind === 'user' && !who.preview && canDo('watchlist.edit');

export async function lowPerformersPage(outer, param = null, sub = null) {
  const gen = currentGen();
  const root = pageBox(outer);
  landscape(root);
  const r = parseParam(param === 'month' ? null : param, sub);
  const note = el('span');
  const head = el('div');
  const ctl = el('div');
  const band = el('section', 'cband lp-head');
  band.append(secHead('00', `${T.GROSS_REVENUE} against ${TARGET}`, note), ctl, head);
  root.append(band);
  const why = panel('Why they are below target', null, 'lp-why');
  const list = panel('Furthest behind first', null, 'lp-list');
  const grid = panel('Day by day, against each day’s own target', null, 'lp-grid');
  const when = panel('When they work, beside the on-target drivers', null, 'lp-when');
  const weeks = panel('Week by week', null, 'lp-weeks');
  const saved = panel('Watch lists', null, 'lp-watch');
  saved.panel.classList.add('lp-noprint');
  root.append(why.panel, list.panel, grid.panel, when.panel, weeks.panel, saved.panel);
  [head, why.body, list.body, grid.body, when.body, weeks.body, saved.body].forEach((b) => loading(b));
  ctl.innerHTML = controlsHtml(r, null); dayFields(ctl);

  const [v, lists] = await Promise.all([
    api(listUrl(r)).catch((e) => ({ _err: e })),
    api('/api/lowperf/watch').catch(() => ({ lists: [] })),
  ]);
  if (!alive(gen)) return null;
  /* ANS — the answer line and Act-on strip (answers.js 'low-performers'),
     from the list just fetched, its failure included. Imported when used:
     this module is on the phone's static import graph (m/screens.js), which
     never draws an answer (see targetpage.js for the whole argument). */
  import('./answers.js').then((m) => m.answer(outer, 'low-performers', { v, hotelWord: HOTEL_WORD[v.hotel] || null, span: spanWords(v.from, v.to) })).catch(() => {});
  if (v._err) {
    const msg = `<p class="tg-absent">${esc(`The list could not be read: ${v._err.message || 'no answer'}`)}</p>`;
    head.innerHTML = msg; list.body.innerHTML = msg;
    for (const b of [why.body, grid.body, when.body, weeks.body, saved.body]) b.innerHTML = '';
    return null;
  }
  note.textContent = `${periodWords(v)} · read on ${dateStr(`${v.today}T12:00:00`)}`;
  ctl.innerHTML = controlsHtml(r, v) + (v.notes || []).map((x) => `<p class="mt-note">${esc(x)}</p>`).join(''); dayFields(ctl);
  head.innerHTML = headHtml(v);
  const st = statementOf(v);
  if (st) head.prepend(st);
  why.body.innerHTML = causesHtml(v) || '<p class="mt-note">Nobody below target to explain.</p>';
  let more = false;
  list.body.innerHTML = listHtml(v);
  /* Closed until asked for: 109 drivers by 23 days was most of the page. The
     same days are one driver at a time under "Days ▸". */
  let metric = 'fares';
  const drawGrid = (open) => {
    grid.body.innerHTML = !v.rows?.length ? '<p class="mt-note">Nobody to show.</p>'
      : open ? `<p class="lp-noprint"><button type="button" class="btn sec" data-grid="0">Hide the days</button></p>${gridHtml(v, { metric })}`
        : `<p><button type="button" class="btn sec" data-grid="1">Show ${esc(countOf(v.days.length, 'day'))} for ${esc(countOf(v.rows.length, 'driver'))}</button></p>`;
  };
  drawGrid(false);
  /* On paper there is nothing to click, so a print opens the days and closes
     them again after it. */
  let forPrint = false;
  const before = () => {
    if (!root.isConnected) { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); return; }
    if (v.rows?.length && !grid.body.querySelector('.lp-grid')) { forPrint = true; drawGrid(true); fitGrids(root); }
  };
  const after = () => { if (forPrint) { forPrint = false; drawGrid(false); } };
  window.addEventListener('beforeprint', before);
  window.addEventListener('afterprint', after);
  when.body.innerHTML = patternsHtml(v) || '<p class="mt-note">Nobody to show.</p>';
  weeks.body.innerHTML = weeksHtml(v);
  saved.body.innerHTML = watchListsHtml(lists?.lists, v);
  const byPk = new Map((v.rows || []).map((x) => [x.pk, x]));
  list.body.addEventListener('click', (e) => {
    if (e.target.closest('[data-more]')) {
      const open = [...list.body.querySelectorAll('.lp-open[aria-expanded="true"]')].map((x) => x.dataset.open);
      more = !more;
      list.body.innerHTML = listHtml(v, { more });
      for (const x of list.body.querySelectorAll('[data-open]')) if (open.includes(x.dataset.open)) toggleDetail(x, v, byPk, true);
      list.body.querySelector('[data-more]')?.focus();
      return;
    }
    const b = e.target.closest('[data-open]');
    if (b) toggleDetail(b, v, byPk);
  });
  grid.body.addEventListener('click', (e) => {
    const g = e.target.closest('[data-grid]');
    if (g) { drawGrid(g.dataset.grid === '1'); return; }
    const b = e.target.closest('[data-metric]');
    if (!b) return;
    const x = grid.body.querySelector('.lp-gridwrap')?.scrollLeft || 0;
    metric = b.dataset.metric;
    drawGrid(true);
    const w = grid.body.querySelector('.lp-gridwrap');
    if (w) w.scrollLeft = x;
  });

  ctl.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const from = String(f.get('from') || ''), to = String(f.get('to') || '');
    if (isDay(from) && isDay(to) && from <= to) location.hash = pageHref({ ...r, from, to }).slice(1);
  });
  ctl.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    if (b.dataset.act === 'print') { window.print(); return; }
    if (b.dataset.act === 'print-all') {
      /* Every driver opened for the printout, and the ones this opened
         closed again after it, so the screen is left as it was. */
      const opened = [...list.body.querySelectorAll('[data-open]')].filter((x) => toggleDetail(x, v, byPk, true));
      window.print();
      for (const x of opened) toggleDetail(x, v, byPk, false);
      return;
    }
    const msg = ctl.querySelector('.lp-acts .mt-xmsg');
    const was = b.textContent;
    b.disabled = true; b.textContent = 'Preparing…';
    try {
      await downloadFile(listXlsx(r), `low-performers-${v.from}-to-${v.to}.xlsx`);
      if (msg) { msg.textContent = ''; msg.hidden = true; }
    } catch (err) { if (msg) { msg.textContent = err.message; msg.hidden = false; } } finally { b.disabled = false; b.textContent = was; }
  });
  saved.body.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = saved.body.querySelector('.mt-xmsg');
    const name = String(new FormData(e.target).get('name') || '').trim();
    try {
      const out = await post('/api/lowperf/watch', { name, from: v.from, to: v.to, hotel: v.hotel, fleet: v.fleet });
      location.hash = href('watchlist', String(out.list.id)).slice(1);
    } catch (err) { if (msg) { msg.textContent = err.message; msg.hidden = false; } }
  });
  return null;
}

/* ── a watch list followed ───────────────────────────────────────────────── */
/** #watchlist/ID/A_B — the spans, each FROM or FROM..TO. */
export function parseSpans(sub) {
  const ok = (s) => /^\d{4}-\d{2}-\d{2}(\.\.\d{4}-\d{2}-\d{2})?$/.test(s || '');
  const [a, b] = String(sub || '').split('_');
  return ok(a) && ok(b) ? { a, b } : { a: null, b: null };
}
export const watchUrl = (id, s = {}) => `/api/lowperf/watch/${encodeURIComponent(id)}${s.a && s.b ? `?${query({ a: s.a, b: s.b })}` : ''}`;
const moveCell = (m) => {
  const k = TREND[m?.verdict];
  if (!k) return `<span class="mt-dim">${esc(m?.why || '—')}</span>`;
  return `<span class="${k.tone}">${k.mark ? `${k.mark} ` : ''}${esc(pts(m.change))}</span> <span class="mt-dim">${k.word === 'steady' ? 'steady · ' : ''}${m.rest_change == null ? '' : `everyone else ${esc(pts(m.rest_change))}`}</span>`;
};

export function watchHeadHtml(w) {
  const ch = (x) => (x == null ? '—' : `${x >= 0 ? '+' : '−'}${fmt(Math.abs(x), 1)} points`);
  return '<div class="targetnow tg-page"><div class="tg-cells">' + [
    cell('members', 'On the list', n0(w.rows.length), [`saved ${shortDay(w.watch.saved_day)}`,
      w.missing.length ? `${countOf(w.missing.length, 'person', 'people')} not found` : null]),
    cell('list', 'The list', `${pc(w.list.a.pct)} → ${pc(w.list.b.pct)}`, [`${w.a.label} → ${w.b.label}`,
      { text: ch(w.list.change), tone: w.list.change == null ? null : w.list.change >= 0 ? 'over' : 'under' }]),
    cell('rest', 'Everyone else', `${pc(w.rest.a.pct)} → ${pc(w.rest.b.pct)}`, [countOf(w.rest.people, 'driver'), ch(w.rest.change)]),
    cell('moves', 'Own change', `${n0(w.moves.improving)} ▲ up · ${n0(w.moves.slipping)} ▼ down`,
      ['by 10 points of target or more', `${n0(w.moves.steady)} steady · ${n0(w.moves.unknown)} too few days to judge`]),
  ].join('') + '</div></div>';
}

export function membersHtml(w, { editor = false } = {}) {
  const rows = w.rows || [];
  const notes = [];
  if (w.missing.length) notes.push(`Not found on any day shown: ${w.missing.map((m) => m.name || '(withheld)').join(', ')} — no booking under them or any account they held when saved.`);
  if (Number(w._withheld?.FLEET) > 0) notes.push(`${countOf(Number(w._withheld.FLEET), 'member')} of a fleet your role does not see ${Number(w._withheld.FLEET) === 1 ? 'is' : 'are'} not listed.`);
  const body = rows.map((r) => `<tr data-pk="${esc(r.pk || '')}"><th scope="row" class="l">${who_(r)}`
    + `<span class="lp-meta">${esc(r.fleet ? sourceLabel(r.fleet) : '—')}${r.plate ? ` · ${esc(r.plate)}` : ''}${r.rekeyed ? ' · found by an account' : ''}</span></th>`
    + `<td>${r.at_save?.pct == null ? '<span class="mt-dim">joined later</span>' : esc(pc(r.at_save.pct))}</td>`
    + `<td>${esc(pc(r.a.pct))}<span class="lp-meta">${esc(aed(r.a.gross))} of ${esc(aed(r.a.target))} · ${esc(countOf(r.a.days_active, 'day'))} available</span></td>`
    + `<td>${esc(pc(r.b.pct))}<span class="lp-meta">${esc(aed(r.b.gross))} of ${esc(aed(r.b.target))} · ${esc(countOf(r.b.days_active, 'day'))} available</span></td>`
    + `<td class="l">${moveCell(r.move)}</td>`
    + (editor ? `<td class="lp-noprint"><button type="button" class="btn sec lp-rm" data-rm="${esc(r.pk || '')}">Remove</button></td>` : '')
    + '</tr>').join('');
  return notes.map((x) => `<p class="mt-note">${esc(x)}</p>`).join('')
    + '<div class="tablewrap"><table class="mt-t lp-t"><thead><tr><th scope="col" class="l">Driver</th><th scope="col">At the save</th>'
    + `<th scope="col">% of target, ${esc(w.a.label)}</th><th scope="col">% of target, ${esc(w.b.label)}</th><th scope="col" class="l">Own change, and everyone else’s</th>`
    + (editor ? '<th scope="col" class="lp-noprint"></th>' : '') + `</tr></thead><tbody>${body}</tbody></table></div>`;
}

function spanControls(id, w) {
  const y = addDays(w.today, -1);
  const opts = [
    { label: 'Before and after the save', a: null, b: null },
    { label: 'The last two days', a: addDays(y, -1), b: y },
    { label: 'The last two weeks', a: `${addDays(y, -13)}..${addDays(y, -7)}`, b: `${addDays(y, -6)}..${y}` },
  ];
  const cur = w.default_spans ? null : `${w.a.from}${w.a.to !== w.a.from ? `..${w.a.to}` : ''}_${w.b.from}${w.b.to !== w.b.from ? `..${w.b.to}` : ''}`;
  return '<div class="lp-ctl lp-noprint"><div class="chips" role="group" aria-label="Compare">'
    + opts.map((o) => {
      const s = o.a ? `${o.a}_${o.b}` : null;
      return `<a class="chip${s === cur ? ' on' : ''}" href="${esc(href('watchlist', String(id), s))}">${esc(o.label)}</a>`;
    }).join('')
    + `<form class="lp-range" data-spans="1"><label>Compare <input type="date" name="a1" value="${esc(w.a.from)}"></label>`
    + `<label>to <input type="date" name="a2" value="${esc(w.a.to)}"></label><label>with <input type="date" name="b1" value="${esc(w.b.from)}"></label>`
    + `<label>to <input type="date" name="b2" value="${esc(w.b.to)}"></label><button class="btn sec" type="submit">Compare</button></form></div>`
    + '<div class="chips lp-acts"><button type="button" class="btn sec" data-act="xlsx">Excel ⤓</button>'
    + '<button type="button" class="btn sec" data-act="print">Print / PDF</button><span class="mt-xmsg" role="status" hidden></span></div></div>';
}

/** #watchlist — every saved list; #watchlist/ID — one followed. */
export async function watchListPage(outer, param = null, sub = null) {
  const gen = currentGen();
  const root = pageBox(outer);
  landscape(root);
  if (!param) {
    const p = panel('Watch lists', 'Lists saved from the Below target page, each followed from the day it was saved.', 'lp-watch');
    root.append(p.panel);
    loading(p.body);
    const lists = await api('/api/lowperf/watch?archived=1').catch((e) => ({ _err: e }));
    if (!alive(gen)) return null;
    p.body.innerHTML = lists._err ? `<p class="tg-absent">${esc(lists._err.message)}</p>`
      : watchListsHtml((lists.lists || []).filter((l) => !l.archived), null)
        + `<p class="mt-note"><a href="${esc(href('low-performers'))}">Back to Below target</a> to save a new one.</p>`;
    return { name: 'Watch lists' };
  }
  const spans = parseSpans(sub);
  const note = el('span');
  const head = el('div');
  const ctl = el('div');
  const band = el('section', 'cband lp-head');
  band.append(secHead('00', 'The list, followed', note), ctl, head);
  root.append(band);
  const mem = panel('Each member, before and after', null, 'lp-members');
  const grid = panel('Day by day, from two weeks before the save', null, 'lp-grid');
  root.append(mem.panel, grid.panel);
  [head, mem.body, grid.body].forEach((b) => loading(b));
  const w = await api(watchUrl(param, spans)).catch((e) => ({ _err: e }));
  if (!alive(gen)) return null;
  if (w._err) {
    const msg = `<p class="tg-absent">${esc(`The watch list could not be read: ${w._err.message || 'no answer'}`)}</p>`;
    head.innerHTML = msg; mem.panel.remove(); grid.panel.remove();   // two headings with nothing under them (2026-12-27)
    return { name: 'Watch list' };
  }
  const editor = canEditWatch() && !w.watch.archived;
  note.textContent = `${w.watch.name} · saved ${shortDay(w.watch.saved_day)} · ${HOTEL_WORD[w.watch.hotel] || ''} · `
    + `${w.watch.fleet ? sourceLabel(w.watch.fleet) : 'both fleets'}${w.watch.archived ? ' · archived' : ''}`;
  ctl.innerHTML = spanControls(param, w); dayFields(ctl);
  head.innerHTML = watchHeadHtml(w);
  mem.body.innerHTML = membersHtml(w, { editor });
  grid.body.innerHTML = gridHtml(w, { saved: w.watch.saved_day });
  metricSwitch(grid.body, (metric) => gridHtml(w, { saved: w.watch.saved_day, metric }));
  if (editor) {
    const m = el('form', 'lp-save lp-noprint');
    m.innerHTML = `<label>Name <input name="name" maxlength="120" value="${esc(w.watch.name)}"></label>`
      + '<button class="btn sec" type="submit">Rename</button><button class="btn sec" type="button" data-archive="1">Archive this list</button>'
      + '<span class="mt-xmsg" role="status" hidden></span>';
    mem.body.append(m);
  }
  const say = (host, text) => { const x = host.querySelector('.mt-xmsg'); if (x) { x.textContent = text; x.hidden = !text; } };
  const change = async (body) => {
    try { await post(`/api/lowperf/watch/${encodeURIComponent(param)}`, body); window.dispatchEvent(new HashChangeEvent('hashchange')); }
    catch (err) { say(mem.body, err.message); }
  };
  mem.body.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { change({ remove: [rm.dataset.rm] }); return; }
    if (e.target.closest('[data-archive]')) change({ archive: true });
  });
  mem.body.addEventListener('submit', (e) => { e.preventDefault(); change({ name: String(new FormData(e.target).get('name') || '') }); });
  ctl.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const g = (k) => String(f.get(k) || '');
    const sp = (a, b) => (a === b ? a : `${a}..${b}`);
    if ([g('a1'), g('a2'), g('b1'), g('b2')].every(isDay) && g('a1') <= g('a2') && g('b1') <= g('b2')) {
      location.hash = href('watchlist', String(param), `${sp(g('a1'), g('a2'))}_${sp(g('b1'), g('b2'))}`).slice(1);
    }
  });
  ctl.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    if (b.dataset.act === 'print') { window.print(); return; }
    const was = b.textContent;
    b.disabled = true; b.textContent = 'Preparing…';
    try {
      const q = query({ id: param, a: spans.a, b: spans.b });
      await downloadFile(`/api/export/lowperf-watch.xlsx?${q}`, 'watch-list.xlsx');
      say(ctl, '');
    } catch (err) { say(ctl, err.message); } finally { b.disabled = false; b.textContent = was; }
  });
  return { name: w.watch.name };
}
