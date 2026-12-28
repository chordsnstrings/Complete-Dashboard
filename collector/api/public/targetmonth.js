/* THE MONTH TARGET PAGE — every day of the month against its target, where
   the month lands, and the drivers behind.
   ═════════════════════════════════════════════════════════════════════════
   The operator, 2026-10-08, beside the Target page: "next to target there
   should be a page for monthly view of the target, per day. I understand you
   can see it on top with red or green, but ops team can get a better view.
   That should have daily targets, gross revenue from all platforms, how much
   was missed every day on one graph … At the bottom, let's keep drivers who
   didn't earn target gross fare, or trip numbers, 30 of them, downloadable as
   an excel … In the same page, we should also focus on what our current
   trajectory would mean for the end of the month and how short or more we
   would be from the target."

   So, top to bottom:
     00  THE MONTH — the target, what is earned, and where the month lands:
         at the average day so far (the Target page's "At this pace") and at
         the last 7 settled days' pace, each said as AED short of or over the
         target; and what every day left must bring.
     01  DAY BY DAY — one chart: each day's target as an outline, its gross
         as a bar (green over, red under, grey while it waits for fares), and
         the amount over or missed printed above it. Under it, the same days
         in figures, each finished day a link to its day page.
     02  WHERE THE MONTH LANDS — the month added up day by day: the target's
         path, what was earned, and both paces carried to the month's end.
     03  DRIVERS BEHIND TARGET — the 30 furthest below their money target or
         their trips, a switch between the two lists, and every driver in the
         Excel file.

   Every figure is the server's (api/target_month.js). The days, their
   targets and their verdicts are computeMonth's, so this page and the Target
   page cannot disagree about a day. A driver's money target is each settled
   day's plan shared among the drivers active that day; their trips target is
   the minimum for every such day.

   Green and red follow ./target.js: only a finished, settled day is
   coloured, and every coloured figure carries ▲ or ▼ and a word, for the one
   reader in twelve who cannot tell the two colours apart and for a printout.
   Absent, never zero: no target, a class withheld from the reader's role, a
   day still waiting for fares — each is said in words where its figure would
   have been. */
import { api, alive, currentGen, href, parseHash } from './data.js';
import { el, esc, money, countOf, sourceLabel, panel, secHead, loading, glance, statement } from './ui.js';
import { fmt } from './charts.js';
import { withheldSentence } from './access_model.js';
import { downloadFile, classesHtml, dayVsPlan, daysVsPlan } from './target.js';
/* In pagemeta.js: the shell's Excel button points at the month's workbook
   before this module has loaded. Still exported from here, as it was. */
import { isMonth, workbookUrl } from './pagemeta.js';
/* ANS: the page's answer line and Act-on strip (answers.js 'month-target'). */
import { answer } from './answers.js';
export { workbookUrl };

/* The operator's number, and the server's (api/target_month.js SHOW_BEHIND). */
export const SHOW_BEHIND = 30;
/* The month moves when fares arrive — hourly at most — not by the minute
   like the Target page's hours. */
export const REFRESH_MS = 5 * 60000;


/** /api/target/month for `month` (null: this Dubai month), live — a target
    saved on the Access page shows at once; the server never caches it. */
export async function monthTargetLive(month = null) {
  const minute = Math.floor(Date.now() / 60000);
  return api(`/api/target/month?${isMonth(month) ? `month=${month}&` : ''}t=${minute}`, { cache: 'no-store' });
}


const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];
const monthWord = (m) => MONTHS[Number(String(m).slice(5, 7)) - 1] || m;
/** The month `k` months from `m`, 'YYYY-MM'. */
export const shiftMonth = (m, k) => {
  const [y, mo] = String(m).split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1 + k, 15)).toISOString().slice(0, 7);
};

const aed = (v) => (v == null ? '—' : money(v));
/* '2026-12-24' → 'Thu 24 Dec 2026': one way to write a date. */
const dayWord = (d) => { const x = new Date(`${d}T12:00:00Z`); return Number.isNaN(+x) ? String(d || '') : `${WD3[x.getUTCDay()]} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()].slice(0, 3)} ${x.getUTCFullYear()}`; };
const n0 = (v) => (v == null ? '—' : fmt(v));
/* The trips minimum as a driver's target counts it: by weekday when the month
   is weighted (api/target_weights.js), the flat number — word for word as
   before — when it is not. */
const WD3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const weekdayMinimums = (min, w) => [1, 2, 3, 4, 5, 6, 0].map((i) => `${WD3[i]} ${Math.max(1, Math.round(min * Number(w[i])))}`).join(', ');
const tripsMinWord = (v, min) => (v.trips_summary?.weighted ? 'the day’s minimum' : `${min}`);
const pc = (v) => (v == null ? '—' : `${fmt(v, 1)}%`);
const tone = (v) => (v == null ? null : v >= 0 ? 'over' : 'under');
const said = (cls, lvl) => withheldSentence(cls, { level: lvl === 'A' || lvl === 'M' ? lvl : '' });
/* The chart's own figures, in thousands: 12,400 → 12.4k, 9,960 → 10k. The
   key says the unit; the table under the chart has every figure to the fils. */
export const kilo = (v) => {
  const a = Math.abs(Number(v) || 0);
  return a >= 9950 ? `${Math.round(a / 1000)}k` : a >= 1000 ? `${(a / 1000).toFixed(1)}k` : `${Math.round(a)}`;
};
/* Whole thousands, for a column too narrow for a decimal: 1,900 → 2k. */
const kilo0 = (v) => { const a = Math.abs(Number(v) || 0); return a >= 1000 ? `${Math.round(a / 1000)}k` : `${Math.round(a)}`; };
const big = (v) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : kilo(v));
/* Gridlines at round figures: about `lines` of them up to `hi`. */
const niceStep = (hi, lines = 4) => {
  const raw = Math.max(1, hi) / lines;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].find((x) => x * p >= raw) * p;
};
/** The over-or-missed words every coloured figure here carries. */
export const gapWords = (v, { over = 'over', short = 'short' } = {}) => (v == null ? '—'
  : v >= 0 ? `▲ ${money(v)} ${over}` : `▼ ${money(-v)} ${short}`);

/* A cell, in the Target page's shape (app.css / arkiv.css .targetnow .tg-*). */
const cell = (key, label, value, subs, t2 = null) => `<div class="tg-cell${t2 ? ` tg-${t2}` : ''}" data-mt="${esc(key)}">`
  + `<span class="tg-l">${esc(label)}</span><b class="tg-v">${esc(value)}</b>`
  + subs.filter(Boolean).map((x) => `<span class="tg-sub${x.tone ? ` tg-${x.tone}` : ''}">${esc(x.text ?? x)}</span>`).join('')
  + '</div>';

/* ── where the month lands ─────────────────────────────────────────────── */
/** The month's figures: where it ends first, then what that is short of the
    target, the same at the recent run-rate, and what each day left must
    bring. A month that is over has landed: what it came to, and its days. */
export function monthTiles(v) {
  const s = v.summary;
  const tj = v.trajectory;
  if (!s || s.month_target == null) return [];
  const past = v.days.filter((d) => d.state === 'past');
  const vp = daysVsPlan(v.days);
  if (s.days_left === 0 && past.length) {
    const end = s.earned - s.month_target;
    return [
      { label: 'Gross Revenue for the month', value: money(s.earned), hero: true, key: 'mt-end', sub: `${pc((100 * s.earned) / s.month_target)} of the target` },
      { label: end >= 0 ? 'Over the target' : 'Short of the target', value: money(Math.abs(end)), tone: tone(end), arrow: end >= 0 ? '▲' : '▼', key: 'mt-gap', sub: `target ${money(s.month_target)}` },
      { label: 'Days on plan', value: `${n0(vp.over)} of ${n0(vp.gone)}`, key: 'mt-days-on', sub: vp.unsettled ? `${countOf(vp.unsettled, 'day')} not settled yet` : null },
      { label: 'Average day', value: aed(s.avg_day), key: 'mt-avg', sub: null },
      s.best ? { label: 'Best day', value: money(s.best.earned), key: 'mt-best', sub: `${s.best.label}; worst ${s.worst.label}` } : null,
    ].filter(Boolean);
  }
  const a = tj?.avg; const r = tj?.recent;
  const none = 'no day of the month has finished yet';
  return [
    a ? { label: 'Month-end forecast', value: money(a.month_end), hero: true, key: 'mt-end', sub: `${pc(a.pct)} of the target, at the pace so far` }
      : { label: 'Month-end forecast', na: none, hero: true, key: 'mt-end' },
    a ? { label: a.vs_target >= 0 ? 'Forecast over target' : 'Forecast shortfall', value: money(Math.abs(a.vs_target)), tone: tone(a.vs_target), arrow: a.vs_target >= 0 ? '▲' : '▼', key: 'mt-gap', sub: `target ${money(s.month_target)}` } : null,
    r ? { label: 'Forecast at recent run-rate', value: money(r.month_end), key: 'mt-recent', sub: `last ${countOf(r.days, 'settled day')}, ${pc(r.pct)}` } : null,
    s.per_day_left != null ? { label: 'Needed a day from here', value: money(s.per_day_left), key: 'mt-need',
      sub: r && r.per_day > 0 ? `${fmt(s.per_day_left / r.per_day, 1)}× the last ${countOf(r.days, 'day')}` : null } : null,
    { label: 'Days left', value: n0(s.days_left), key: 'mt-left', sub: 'today included' },
  ].filter(Boolean);
}
/** The month in lines that add up. Null when a figure is withheld. */
export function monthBridge(v) {
  const s = v.summary; const a = v.trajectory?.avg;
  if (!s || s.month_target == null || s.earned == null || !(s.days_gone > 0)) return null;
  const past = v.days.filter((d) => d.state === 'past');
  const span = `${Number(past[0].day.slice(8))} to ${past[past.length - 1].label}`;
  const open = s.days_left > 0 && a;
  const end = open ? a.vs_target : s.earned - s.month_target;
  return statement([
    { label: `Plan as set, ${span}`, value: money(s.planned) },
    { label: `Gross Revenue, ${span}`, value: money(s.earned), note: s.unsettled ? `${countOf(s.unsettled, 'day')} not settled yet` : null },
    { label: `${s.ahead >= 0 ? 'Ahead of plan' : 'Behind plan'}${s.days_left > 0 ? ' so far' : ''}`, value: money(s.ahead), kind: 'sub', note: s.planned > 0 ? `${pc((100 * s.earned) / s.planned)} of plan` : null },
    { label: 'Month target', value: money(s.month_target), note: s.cars_at_set ? `set over ${countOf(s.cars_at_set, 'car')}` : null },
    open ? { label: `Still to bring in, ${countOf(s.days_left, 'day')}`, value: money(s.to_go), kind: 'of' } : null,
    open ? { label: 'Forecast for those days', value: money(a.month_end - s.earned), kind: 'of', note: 'at the pace so far, each weekday as planned' } : null,
    { label: open ? (end >= 0 ? 'Forecast over target at month end' : 'Forecast shortfall at month end') : (end >= 0 ? 'Over target' : 'Short of target'), value: money(end), kind: 'total' },
  ]);
}

/* What there is to decide, once the days left need over twice what the recent
   days brought: the page said "2.4× the last 7 days" and left it there (the
   audit, 2026-12-24). Measured, not judged: what each day left needs, what the
   last days and the best day brought, the gap to find — and the two ways to
   close it. Null when the target is still within that, or a figure withheld. */
export const DECIDE_AT = 2;
export function decision(v) {
  const s = v.summary; const r = v.trajectory?.recent;
  if (!s || !(s.days_left > 0) || s.per_day_left == null || !r || !(r.per_day > 0)) return null;
  const times = s.per_day_left / r.per_day;
  if (!(times > DECIDE_AT)) return null;
  return { times, need: s.per_day_left, recent: r.per_day, days: r.days, gap: s.per_day_left - r.per_day,
    best: s.best?.earned != null ? s.best : null, bestDoes: s.best?.earned != null ? s.best.earned >= s.per_day_left : null };
}
function decisionEl(v) {
  const d = decision(v);
  if (!d) return null;
  const box = el('div'); box.dataset.mt = 'decide';
  box.append(el('h3', 'sub-h', 'To decide: a new target, or more revenue a day'), statement([
    { label: 'Needed a day from here', value: money(d.need), note: `${fmt(d.times, 1)}× the last ${countOf(d.days, 'settled day')}` },
    { label: `Average of the last ${countOf(d.days, 'settled day')}`, value: money(d.recent) },
    { label: 'More to find a day, on average', value: money(d.gap), kind: 'sub', note: `for ${countOf(v.summary.days_left, 'day')}, today included` },
    d.best ? { label: 'Best day this month', value: money(d.best.earned), note: `${d.best.label}${d.bestDoes ? '' : '; no day has brought what each day left needs'}` } : null,
  ]), el('p', 'cap', `Set a new target in <a href="${esc(href('access'))}">Settings › Access</a>, or close the gap from the <a href="${esc(href('playbook'))}">Action list</a>.`));
  return box;
}

/* Under the cells: the trips, and each day not settled yet with its OWN
   reason — a channel still to deliver it reads as that, not as Uber's fares
   (the house rule: absent with the true reason or not at all). */
export function monthNotes(v, wh = v._withheld || {}) {
  const gonePast = (v.days || []).filter((d) => d.state === 'past');
  const lastPast = gonePast.length ? gonePast[gonePast.length - 1].label : null;
  const notes = [];
  const ts = v.trips_summary;
  const closed = v.summary && v.summary.days_left === 0;
  if (ts && ts.trips != null && ts.needed) {
    /* Say "each weekday its share" only of the days that were asked it: on
       production October's 1–10 were asked a flat 12 (the rule started on
       the 11th), and the first build said "each weekday its share" of all
       ten (seen on production, 2026-10-11). */
    const gone = (v.days || []).filter((d) => d.state === 'past');
    const wFrom = ts.weighted ? ts.weights_from : null;
    const firstW = wFrom ? gone.find((d) => d.day >= wFrom) : null;
    const how = !firstW ? '' : gone[0].day >= wFrom ? ' on an average day, each weekday its share'
      : ` on an average day — each weekday its share from ${firstW.label}, the same every day before`;
    notes.push(`Trips: ${fmt(ts.trips)} completed of ${fmt(ts.needed)} needed to ${lastPast} — ${v.trips_min} a day per active driver${how}; `
      + `${fmt(ts.per_active, 1)} a driver a day ${closed ? 'over the month' : 'so far'}.`);
  } else if (wh.BK != null) notes.push(said('BK', wh.BK));
  const un = v.trajectory?.unsettled || [];
  if (un.length) {
    notes.push(`${un.map((d) => `Not settled yet, ${d.label}: ${d.why || `${pc(d.coverage)} of its bookings priced.`}`).join(' ')} `
      + `${un.length === 1 ? 'It counts' : 'They count'} at what is on record so far, so Gross Revenue${closed ? '' : ' and both paces'} may read low until ${un.length === 1 ? 'it settles' : 'they settle'}.`);
  }
  return notes;
}

/* ── 01 · day by day ────────────────────────────────────────────────────── */
/* A day's colour: green over and red under only once finished and settled,
   grey while it waits for fares, ink for today, nothing filled to come. */
const dayState = (d) => (d.state === 'today' ? 'now' : d.state === 'future' ? 'future'
  : ({ over: 'over', under: 'under' })[dayVsPlan(d)?.verdict] || 'wait');
const dayTip = (d) => {
  if (d.state === 'future') return `${d.label}: plan as set ${aed(d.plan)}`;
  if (d.state === 'today') return `${d.label}, today: plan as set ${aed(d.plan)}, catch-up target ${aed(d.needed)}, ${aed(d.earned)} on record so far`;
  const p = dayVsPlan(d);
  const base = `${d.label}: Gross Revenue ${aed(d.earned)}, plan as set ${aed(d.plan)}`;
  if (p?.verdict === 'over') return `${base}, over by ${money(p.diff)}${p.provisional ? ' at least, not settled yet' : ''}`;
  if (p?.verdict === 'under') return `${base}, under by ${money(-p.diff)} (${pc(p.pct)} of plan)`;
  return `${base}, not settled yet${d.why ? `: ${d.why}` : ''}`;
};

/* The gap's figure is printed over a day from ~26px a column; narrower, it is
   left to the table and the tooltip rather than printed over its neighbour —
   and the key does not explain labels that are not there. */
const DAYS_PL = 40, DAYS_PR = 4;
const labelsFit = (v, W) => (W - DAYS_PL - DAYS_PR) / Math.max(1, (v.days || []).length) >= 26;
/** The month in one chart: each day's target, its gross and the gap. Drawn
    at the width it is shown at, so its figures stay at reading size. */
export function dayChart(v, { W = 1300 } = {}) {
  const days = v.days || [];
  const n = Math.max(1, days.length);
  const H = W < 700 ? 210 : 270;
  const pl = DAYS_PL, pr = DAYS_PR, pt = 20, pb = 22;
  const iw = W - pl - pr, ih = H - pt - pb, step = iw / n, bw = step * 0.62;
  const hi = Math.max(1, ...days.map((d) => Math.max(d.plan || 0, d.earned || 0)));
  const st = niceStep(hi);
  const top = Math.ceil(hi / st) * st;
  const y = (val) => pt + ih - (ih * Math.max(0, val || 0)) / top;
  const parts = [];
  for (let g = st; g <= top + 1e-6; g += st) {
    parts.push(`<line class="mc-grid" x1="${pl}" x2="${W - pr}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}"/>`
      + `<text class="mc-y" x="${pl - 6}" y="${(y(g) + 4).toFixed(1)}" text-anchor="end">${kilo(g)}</text>`);
  }
  const labels = labelsFit(v, W);
  const compact = step < 36;
  const every = step >= 18 ? 1 : step >= 9 ? 2 : 5;
  days.forEach((d, i) => {
    const k = dayState(d);
    const bx = pl + step * i + (step - bw) / 2;
    const g = [`<g class="mc-d mc-${k}"><title>${esc(dayTip(d))}</title>`];
    if (d.earned != null && d.earned > 0) {
      g.push(`<rect class="mc-done" x="${bx.toFixed(1)}" y="${y(d.earned).toFixed(1)}" width="${bw.toFixed(1)}" height="${(pt + ih - y(d.earned)).toFixed(1)}"/>`);
    }
    if (d.plan > 0) {
      g.push(`<rect class="mc-need" x="${bx.toFixed(1)}" y="${y(d.plan).toFixed(1)}" width="${bw.toFixed(1)}" height="${(pt + ih - y(d.plan)).toFixed(1)}"/>`);
    }
    const p = dayVsPlan(d);
    if (labels && p && p.verdict !== 'unsettled') {
      const ty = Math.min(y(d.plan), y(d.earned)) - 5;
      const txt = `${p.diff >= 0 ? '▲' : '▼'}${compact ? kilo0(p.diff) : kilo(p.diff)}`;
      g.push(`<text class="mc-lab tg-${p.verdict}" x="${(bx + bw / 2).toFixed(1)}" y="${Math.max(10, ty).toFixed(1)}" text-anchor="middle">${txt}</text>`);
    }
    if (i % every === 0 || d.state === 'today') {
      g.push(`<text class="mc-x${d.state === 'today' ? ' mc-xnow' : ''}" x="${(bx + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${Number(d.day.slice(8))}</text>`);
    }
    g.push('</g>');
    parts.push(g.join(''));
  });
  return `<svg class="mc" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${v.month_name}, day by day: each day’s plan as set, its Gross Revenue, and how far over or under it came`)}">`
    + `<line class="mc-base" x1="${pl}" x2="${W - pr}" y1="${pt + ih}" y2="${pt + ih}"/>${parts.join('')}</svg>`;
}

/* Fifteen words or fewer: focus.js folds a longer block away as prose, and at
   21 this key was, leaving red and green bars with nothing to say which is
   which (production, 2026-12-25). Every figure in full is on hover and in the
   table. */
const dayKey = (labels) => '<p class="hp-key"><span class="hk hk-done-over"></span>▲ over plan'
  + '<span class="hk hk-done-under"></span>▼ under plan<span class="hk hk-done-arriving mt-hk-wait"></span>not settled yet'
  + '<span class="hk hk-done-now"></span>today<span class="hk hk-need"></span>plan as set'
  + (labels ? '<span class="hk"></span>labels: AED thousands' : '') + '</p>';

/** The days in figures: target, gross, over or missed, trips.
    A month with no target set has no plan to print: its four plan columns
    were a dash in each of August's 31 rows (production, 2026-12-25). The
    line above the table says no target is set; the columns are left out. */
export function daysTable(v) {
  const plan = v.summary != null;
  const wh = v._withheld || {};
  const s = v.summary;
  const tripsHidden = wh.BK != null && v.days.every((d) => d.trips == null);
  const rows = v.days.map((d) => {
    const cls = d.state === 'today' ? ' class="mt-today"' : d.state === 'future' ? ' class="mt-future"' : '';
    const day = d.state === 'past' ? `<a href="${esc(href('day', d.day))}">${esc(d.label)}</a>`
      : `${esc(d.label)}${d.state === 'today' ? ' <span class="mt-dim">· today</span>' : ''}`;
    const gross = d.state === 'future' ? '<span class="mt-dim">to come</span>'
      : `${esc(aed(d.earned))}${d.state === 'today' ? ' <span class="mt-dim">so far</span>' : ''}`;
    const p = dayVsPlan(d);
    const gapCell = !p ? '<span class="mt-dim">—</span>'
      : p.verdict === 'over' ? `<span class="tg-over">▲ ${esc(money(p.diff))} over</span>${p.provisional ? ' <span class="mt-dim">at least</span>' : ''}`
        : p.verdict === 'under' ? `<span class="tg-under">▼ ${esc(money(-p.diff))} under</span>`
          /* Its true reason in short — fares still arriving, or a channel
             still to deliver it — and the whole of it on hover. */
          : `<span class="mt-dim"${d.why ? ` title="${esc(d.why)}"` : ''}>Not settled yet · ${d.coverage != null && d.coverage < 99
            ? `${esc(pc(d.coverage))} priced` : 'a channel still to deliver it'}</span>`;
    const trips = tripsHidden || d.state === 'future' ? '<span class="mt-dim">—</span>'
      : `${esc(n0(d.trips))} <span class="mt-dim">/ ${esc(n0(d.trips_target))}</span>`;
    const tv = d.state !== 'past' || tripsHidden ? '<span class="mt-dim">—</span>'
      /* The arrow AND the word, and the count unsigned: "▼ -736" printed a
         sign twice, in an ASCII hyphen, and no word (seen on production,
         2026-10-08). */
      : d.trips_verdict === 'over' ? `<span class="tg-over">▲ ${d.trips_diff ? `${esc(n0(d.trips_diff))} over` : 'met'}</span>`
        : d.trips_verdict === 'under' ? `<span class="tg-under">▼ ${esc(n0(-d.trips_diff))} under</span>`
          : d.trips_verdict === 'unsettled' ? '<span class="mt-dim">not settled</span>' : '<span class="mt-dim">—</span>';
    return `<tr${cls}><th scope="row" class="l">${day}</th>${plan ? `<td>${esc(aed(d.plan))}</td>` : ''}<td>${gross}</td>`
      + (plan ? `<td>${gapCell}</td><td>${p ? esc(pc(p.pct)) : '<span class="mt-dim">—</span>'}</td>`
        + `<td><span class="mt-dim">${esc(aed(d.needed))}</span></td>` : '')
      + `<td>${trips}</td><td class="l">${tv}</td></tr>`;
  }).join('');
  const past = v.days.filter((d) => d.state === 'past');
  const foot = s && past.length
    ? `<tfoot><tr><th scope="row" class="l">To ${esc(past[past.length - 1].label)}</th><td>${esc(aed(s.planned))}</td>`
      + `<td>${esc(aed(s.earned))}</td><td><span class="tg-${s.ahead >= 0 ? 'over' : (s.unsettled ? 'wait' : 'under')}">${esc(s.ahead == null ? '—' : `${s.ahead >= 0 ? '▲' : '▼'} ${money(Math.abs(s.ahead))} ${s.ahead >= 0 ? 'over' : 'under'}`)}</span></td>`
      + `<td>${s.planned ? esc(pc((100 * s.earned) / s.planned)) : '—'}</td><td><span class="mt-dim">does not add up</span></td>`
      + `<td>${tripsHidden || !v.trips_summary ? '—' : `${esc(n0(v.trips_summary.trips))} <span class="mt-dim">/ ${esc(n0(v.trips_summary.needed))}</span>`}</td><td></td></tr></tfoot>`
    : '';
  return '<div class="tablewrap"><table class="mt-t mt-days"><thead><tr><th scope="col" class="l">Day</th>'
    + `${plan ? '<th scope="col">Plan as set</th>' : ''}<th scope="col">Gross Revenue</th>`
    + (plan ? '<th scope="col">Variance to plan</th><th scope="col">% of plan</th><th scope="col">Catch-up target</th>' : '')
    + `<th scope="col">Trips / needed</th><th scope="col" class="l">Against the minimum</th></tr></thead><tbody>${rows}</tbody>${foot}</table></div>`;
}

/** Panel 01's body: the sentence, the chart, its key, the table. */
export function daysHtml(v, { W = 1300 } = {}) {
  /* No target: nothing to draw a day against — but the trips minimum always
     exists, so the days still list their trips under the reason. */
  if (!v.summary) return `<p class="tg-absent">${esc(v.why || `No target is set for ${v.month_name}.`)}</p>${daysTable(v)}`;
  const wh = v._withheld || {};
  if (v.summary.month_target == null && wh.REV != null) return `<p class="tg-absent">${esc(said('REV', wh.REV))}</p>${daysTable(v)}`;
  const n = daysVsPlan(v.days);
  const lede = n.gone
    ? `${countOf(n.over, 'day')} on plan, ${countOf(n.under, 'day')} under${n.unsettled ? `, ${countOf(n.unsettled, 'day')} not settled yet` : ''}. `
      + 'A day’s plan as set is its share of the month target. Its catch-up target adds a share of what the days before it fell short by, so that column does not add up.'
    : 'No day of the month has finished yet. A day is judged the morning after it.';
  return `<p class="mt-lede">${esc(lede)}</p>${dayChart(v, { W })}${dayKey(labelsFit(v, W))}${daysTable(v)}`;
}

/* ── 02 · where the month lands ─────────────────────────────────────────── */
/** The month added up day by day: the target's path, what was earned, and
    the two paces from the last finished day to the month's end. */
export function pathChart(v, { W = 1300 } = {}) {
  const tj = v.trajectory;
  const sr = tj.series;
  const n = Math.max(1, sr.length);
  const H = W < 700 ? 220 : 260;
  const pl = 52, pr = 10, pt = 14, pb = 22;
  const iw = W - pl - pr, ih = H - pt - pb;
  const hi = Math.max(1, tj.target || 0, ...sr.map((p) => Math.max(p.plan_to_date || 0, p.earned_to_date || 0, p.at_avg || 0, p.at_recent || 0)));
  const st = niceStep(hi);
  const top = Math.ceil(hi / st) * st;
  /* A point is the END of its day: day 1's total sits at its right edge and
     the line starts from nothing at the month's first moment. */
  const x = (i) => pl + (iw * (i + 1)) / n;
  const y = (val) => pt + ih - (ih * Math.max(0, val || 0)) / top;
  const parts = [];
  for (let g = st; g <= top + 1e-6; g += st) {
    parts.push(`<line class="mp-grid" x1="${pl}" x2="${W - pr}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}"/>`
      + `<text class="mp-y" x="${pl - 6}" y="${(y(g) + 4).toFixed(1)}" text-anchor="end">${big(g)}</text>`);
  }
  const line = (cls, pts) => (pts.length > 1
    ? `<polyline class="${cls}" points="${pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ')}"/>` : '');
  const plan = [[pl, y(0)], ...sr.map((p, i) => [x(i), y(p.plan_to_date)])];
  const earned = [[pl, y(0)], ...sr.flatMap((p, i) => (p.earned_to_date == null ? [] : [[x(i), y(p.earned_to_date)]]))];
  const from = sr.findIndex((p) => p.at_avg != null || p.at_recent != null);
  const proj = (k) => sr.flatMap((p, i) => (p[k] == null ? [] : [[x(i), y(p[k])]]));
  if (tj.target) {
    parts.push(`<line class="mp-target" x1="${pl}" x2="${W - pr}" y1="${y(tj.target).toFixed(1)}" y2="${y(tj.target).toFixed(1)}"/>`
      + `<text class="mp-tl" x="${pl + 6}" y="${(y(tj.target) - 5).toFixed(1)}">${esc(`target ${money(tj.target)}`)}</text>`);
  }
  const ti = sr.findIndex((p) => p.state === 'today');
  if (ti >= 0) {
    /* Over today's own number: every point and every day number sits at the END of
       its day, and this line stood at the start, over yesterday's. */
    const tx = x(ti), late = tx > W - pr - 48;
    parts.push(`<line class="mp-today" x1="${tx.toFixed(1)}" x2="${tx.toFixed(1)}" y1="${pt}" y2="${pt + ih}"/>`
      + `<text class="mp-tl" x="${(late ? tx - 4 : tx + 4).toFixed(1)}" y="${pt + ih - 6}"${late ? ' text-anchor="end"' : ''}>today</text>`);
  }
  parts.push(line('mp-plan', plan));
  if (from >= 0) {
    parts.push(line('mp-avg', proj('at_avg')), line('mp-recent', proj('at_recent')));
  }
  parts.push(line('mp-earned', earned));
  const dot = (pts, cls) => {
    const p = pts[pts.length - 1];
    return pts.length > 1 ? `<circle class="${cls}" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.5"/>` : '';
  };
  parts.push(dot(earned, 'mp-dot'), dot(proj('at_avg'), 'mp-dot mp-dot-avg'), dot(proj('at_recent'), 'mp-dot mp-dot-recent'));
  const every = n > 20 && W < 900 ? 5 : n > 20 ? 2 : 1;
  sr.forEach((p, i) => {
    if ((i + 1) % every === 0 || i === 0) {
      parts.push(`<text class="mp-x" x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${Number(p.day.slice(8))}</text>`);
    }
  });
  return `<svg class="mp" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${v.month_name} added up day by day: the plan as set, Gross Revenue so far, and where the month ends at each pace`)}">`
    + `<line class="mp-base" x1="${pl}" x2="${W - pr}" y1="${pt + ih}" y2="${pt + ih}"/>${parts.join('')}</svg>`;
}

/** Panel 02's body: the two paces in words, the chart, its key. */
export function pathHtml(v, { W = 1300 } = {}) {
  const tj = v.trajectory;
  const wh = v._withheld || {};
  if (!tj) return `<p class="tg-absent">${esc(v.why || `No target is set for ${v.month_name}.`)}</p>`;
  if (tj.target == null && wh.REV != null) return `<p class="tg-absent">${esc(said('REV', wh.REV))}</p>`;
  const lines = [];
  if (tj.days_left === 0 && tj.avg) {
    /* A month that is over has landed: one sentence, no pace. */
    const end = tj.earned - tj.target;
    lines.push(`<b class="tg-${tone(end)}">${esc(gapWords(end, { over: 'over the target', short: 'short of the target' }))}</b> ${esc(`— the month ended at ${money(tj.earned)}, ${pc((100 * tj.earned) / tj.target)} of it.`)}`);
  }
  if (tj.days_left > 0 && tj.avg) {
    lines.push(`<b class="tg-${tone(tj.avg.vs_target)}">${esc(gapWords(tj.avg.vs_target))}</b> ${esc(tj.avg.basis === 'plan'
      ? `at the month’s pace so far (${pc(tj.avg.share_of_plan)} of plan over ${countOf(tj.avg.days, 'day')}, carried over each weekday as planned): the month ends at ${money(tj.avg.month_end)}.`
      : `at the average day so far (${money(tj.avg.per_day)} over ${countOf(tj.avg.days, 'day')}): the month ends at ${money(tj.avg.month_end)}.`)}`);
  }
  if (tj.days_left > 0 && tj.recent) {
    lines.push(`<b class="tg-${tone(tj.recent.vs_target)}">${esc(gapWords(tj.recent.vs_target))}</b> ${esc(`at the last ${countOf(tj.recent.days, 'settled day')}${tj.recent.days === 1 ? '’s' : '’'} pace (${tj.recent.per_average_day != null ? `${money(tj.recent.per_average_day)} an average day, by weekday` : `${money(tj.recent.per_day)} a day`}): the month ends at ${money(tj.recent.month_end)}.`)}`);
  }
  if (tj.days_left > 0 && tj.per_day_left != null) {
    lines.push(esc(`To land the target, every day left — ${countOf(tj.days_left, 'day')}, today included — must bring ${money(tj.per_day_left)} on average.`));
  }
  if (!lines.length) lines.push(esc('Nothing of the month has finished yet, so there is no pace to carry forward.'));
  /* Each line's end is in the tiles and the sentences above; the key only says
     which line is which, short enough to stay on the page (see dayKey). */
  const open = tj.days_left > 0;
  const key = '<p class="hp-key"><span class="hk mt-hk-plan"></span>plan as set<span class="hk mt-hk-earned"></span>Gross Revenue'
    + (tj.avg && open ? '<span class="hk mt-hk-avg"></span>at the pace so far' : '')
    + (tj.recent && open ? `<span class="hk mt-hk-recent"></span>at the last ${countOf(tj.recent.days, 'day')}` : '')
    + '</p>';
  return `<div class="mt-paces">${lines.map((l) => `<p>${l}</p>`).join('')}</div>${pathChart(v, { W })}${key}`;
}

/* ── 03 · drivers behind target ─────────────────────────────────────────── */
/** The drivers furthest behind, by money or by trips — api/target_month.js
    behind(), in the same order (test/target_month.test.mjs holds the two
    to the same answer). */
export function behindList(rows, by = 'money', limit = SHOW_BEHIND) {
  const pool = by === 'trips' ? rows.filter((r) => !r.trips_on) : rows.filter((r) => r.money_on === false);
  const sorted = [...pool].sort(by === 'trips'
    ? (a, b) => b.trips_short - a.trips_short || (b.gross_short ?? 0) - (a.gross_short ?? 0) || a.name.localeCompare(b.name)
    : (a, b) => (b.gross_short ?? 0) - (a.gross_short ?? 0) || b.trips_short - a.trips_short || a.name.localeCompare(b.name));
  return sorted.slice(0, limit);
}

/** Panel 03's body. `by` is 'money' or 'trips'. */
export function driversHtml(v, by = 'money') {
  const dr = v.drivers;
  const wh = v._withheld || {};
  if (!dr) return '<p class="tg-absent">The drivers could not be read.</p>';
  if (dr.why) return `<p class="tg-absent">${esc(dr.why)}</p>`;
  const rows = (dr.rows || []).map((r) => ({ ...r, name: r.name ?? '' }));
  const dayOf = (d) => v.days.find((x) => x.day === d)?.label || d;
  const N = rows.length;
  /* Counted from the rows this reader was sent, so a reader shown one fleet
     reads that fleet's drivers, not a total the list under it cannot add up to. */
  const moneyKnown = rows.some((r) => r.money_on != null);
  const mOn = rows.filter((r) => r.money_on === true).length;
  const mOff = rows.filter((r) => r.money_on === false).length;
  const tKnown = rows.some((r) => r.trips_on != null);
  const tOn = rows.filter((r) => r.trips_on === true).length;
  const tOff = rows.filter((r) => r.trips_on === false).length;
  const tt = dr.totals || {};
  const perDay = rows.filter((r) => r.days_driven > 0 && r.trips != null).map((r) => r.trips / r.days_driven).sort((a, b) => a - b);
  const medianTrips = perDay.length ? perDay[Math.floor(perDay.length / 2)] : null;
  /* No money target to be behind (none set, or withheld): the trips list,
     which always has one. */
  if (by === 'money' && !moneyKnown && tKnown) by = 'trips';
  const cells = [
    cell('active', 'Active Drivers (8-day)', n0(N), [`a completed trip in the 8 days to a counted day`,
      `${countOf(dr.counted_days, 'day')} counted: ${dayOf(dr.from)} to ${dayOf(dr.through)}`]),
    cell('money', 'On their Gross Revenue target', moneyKnown ? `${n0(mOn)} of ${n0(N)}` : '—', [
      moneyKnown ? { text: `▼ ${countOf(mOff, 'driver')} behind`, tone: mOff ? 'under' : null }
        : (dr.money_why || (wh.EARN != null ? said('EARN', wh.EARN) : 'Not measured.')),
      tt.targets != null ? `their targets add up to ${money(tt.targets)}${tt.own_targets ? `, ${countOf(tt.own_targets, 'driver')} with a target of their own` : ', the plan for the counted days'}` : null]),
    cell('trips', `At the trip minimum, ${dr.min} ${v.trips_summary?.weighted ? 'on an average day' : 'a day'}`, tKnown ? `${n0(tOn)} of ${n0(N)}` : '—', [
      tKnown ? { text: `▼ ${countOf(tOff, 'driver')} behind`, tone: tOff ? 'under' : null }
        : (wh.BK != null ? said('BK', wh.BK) : 'Not measured.'),
      /* Is the minimum within reach? The figure that says it: what a driver
         does on a day they drive. */
      medianTrips != null ? `half of them do ${fmt(medianTrips, 1)} trips or more on a day driven` : null,
      tKnown && rows.some((r) => r.trips_pct != null) ? `${n0(rows.filter((r) => r.trips_pct >= 50).length)} of ${n0(N)} did at least half of their trip target` : null]),
    !tt.unattributed ? null : cell('none', 'Gross Revenue on no named driver', aed(tt.unattributed), [
      'bookings that name no driver: in the fleet’s total, in nobody’s row',
      tt.fleet_gross != null ? `of ${money(tt.fleet_gross)} on the counted days` : null]),
  ].filter(Boolean);
  const list = behindList(rows, by);
  const pool = by === 'trips' ? tOff : mOff;
  const pick = '<div class="chips mt-pick" role="group" aria-label="Which list">'
    + ['money', 'trips'].map((k) => `<button type="button" class="chip${by === k ? ' on' : ''}" data-by="${k}" aria-pressed="${by === k}">`
      + `${k === 'money' ? 'Behind on Gross Revenue' : 'Behind on trips'} (${n0(k === 'money' ? mOff : tOff)})</button>`).join('')
    + '<button type="button" class="btn sec mt-xlsx" data-xlsx="1">Excel ⤓ every driver</button>'
    + '<span class="mt-xmsg" role="status" hidden></span></div>';
  /* How much of the list is on the page, in a line short enough to stay on it:
     "the 30 furthest … 61 more" was 24 words, so focus.js folded it and the
     table ended at 30 without saying so (production, 2026-12-25). */
  const order = `most ${by === 'trips' ? 'trips' : 'AED'} short first`;
  const head = !pool ? '' : `<p class="mt-lede" data-mt="shown">${esc(pool > list.length
    ? `Showing ${n0(list.length)} of ${countOf(pool, 'driver')} behind, ${order}. Excel has them all.`
    : `${pool === 1 ? 'The one driver' : `All ${countOf(pool, 'driver')}`} behind, ${order}.`)}</p>`;
  const notes = [];
  if (tt.unattributed === 0) notes.push('Every fare on the counted days is on a named driver.');
  if (dr.left_out?.length) {
    notes.push(`Not counted yet — a driver is measured only on settled days: ${dr.left_out.map((d) => `${d.label}${d.why ? ` (${d.why.replace(/\.$/, '')})` : ''}`).join('; ')}.`);
  }
  if (wh.FLEET) notes.push(`${countOf(Number(wh.FLEET), 'driver')} of a fleet your role does not see ${Number(wh.FLEET) === 1 ? 'is' : 'are'} not listed.`);
  if (wh.ID != null) notes.push(said('ID', wh.ID));
  if (wh.EARN != null && moneyKnown) notes.push(said('EARN', wh.EARN));
  /* The same three columns, for the same reason (daysTable). */
  const goal = v.summary != null || list.some((r) => r.gross_target != null);
  const table = !list.length
    ? `<p class="tg-absent">${esc(by === 'trips' ? (tKnown ? `Every active driver reached ${tripsMinWord(v, dr.min)} trips for each counted day they were active.` : 'Trips are not measured for your role.')
      : (moneyKnown ? 'Every active driver reached their money target.' : (dr.money_why || 'Money targets are not measured for your role.')))}</p>`
    : '<div class="tablewrap"><table class="mt-t mt-drv"><thead><tr><th scope="col">#</th><th scope="col" class="l">Driver</th>'
      + '<th scope="col" class="l">Fleet</th><th scope="col">Days in target window</th><th scope="col">Days worked</th><th scope="col">Gross Revenue</th>'
      + (goal ? '<th scope="col">Target</th><th scope="col">Short by</th><th scope="col">% of target</th>' : '')
      + '<th scope="col">Trips / target</th><th scope="col">Trips short</th></tr></thead><tbody>'
      + list.map((r, i) => {
        const who = r.name ? (r.driver_ext_id ? `<a href="${esc(href('driver', r.driver_ext_id))}">${esc(r.name)}</a>` : esc(r.name))
          : '<span class="mt-dim">(withheld)</span>';
        const plat = (r.platforms || []).map(sourceLabel).join(', ');
        return `<tr><td class="mt-dim">${i + 1}</td><th scope="row" class="l">${who}${plat ? ` <span class="mt-dim">· ${esc(plat)}</span>` : ''}</th>`
          + `<td class="l">${esc(r.fleet ? sourceLabel(r.fleet) : '—')}</td>`
          + `<td>${esc(n0(r.days_active))}</td><td>${esc(n0(r.days_driven))}</td>`
          + `<td>${esc(aed(r.gross))}</td>`
          + (goal ? `<td>${esc(aed(r.gross_target))}${r.own_target ? '<br><span class="mt-dim">set for this driver</span>' : ''}</td><td>${r.gross_short ? `<span class="tg-under">▼ ${esc(money(r.gross_short))} short</span>` : (r.money_on ? '<span class="tg-over">▲ on target</span>' : '—')}</td>`
            + `<td>${esc(pc(r.gross_pct))}</td>` : '')
          + `<td>${esc(n0(r.trips))} <span class="mt-dim">/ ${esc(n0(r.trips_target))}</span></td>`
          + `<td>${r.trips_short ? `<span class="tg-under">▼ ${esc(n0(r.trips_short))} short</span>` : (r.trips_on ? '<span class="tg-over">▲ on target</span>' : '—')}</td></tr>`;
      }).join('')
      + '</tbody></table></div>';
  const rule = `<p class="cap mt-rule">${esc(`How a driver’s target is set. Money: each counted day’s plan — its share of the month’s target — is divided among the drivers active that day (a completed trip in the 8 days to it)${v.summary?.kind === 'class' ? ', in proportion to the daily target of the class of car each drove that day (on a day off, the car they last drove) — a day under one rate for every car is divided equally' : ' equally'}; a driver’s target is the sum of their shares, so every driver reaching theirs is the fleet reaching its plan. Gross Revenue is their fares on every platform, before commission, on the same days. Trips: ${tripsMinWord(v, dr.min)} for every counted day they were active.${v.trips_summary?.weighted ? ` Each weekday asks its share of ${dr.min} on an average day: ${weekdayMinimums(dr.min, v.trips_summary.weights)}.` : ''} A counted day is a finished day whose fares are all in — every channel delivered and 99% of its bookings priced.`)}</p>`;
  return `<div class="targetnow tg-page"><div class="tg-cells">${cells.join('')}</div></div>`
    + `${pick}${head}${notes.map((x) => `<p class="mt-note">${esc(x)}</p>`).join('')}${table}${rule}`;
}

/* ── the caption: the month, its scope, the months either side ──────────── */
export function noteHtml(v) {
  const now = String(v.today || '').slice(0, 7);
  const prev = shiftMonth(v.month, -1);
  const next = shiftMonth(v.month, 1);
  const link = (m, text) => `<a href="${esc(m === now ? href('month-target') : href('month-target', m))}">${esc(text)}</a>`;
  return `${esc(`${v.month_name} · both fleets · Gross Revenue, before platform commission · as of ${v.days.find((d) => d.day === v.today)?.label || dayWord(v.today)}`)}`
    + ` <span class="mt-nav">${link(prev, `‹ ${monthWord(prev)}`)}${next <= now ? ` ${link(next, `${monthWord(next)} ›`)}` : ''}</span>`;
}

/* ── the page ──────────────────────────────────────────────────────────── */
/** The Month target page into `root`; `param` a month ('YYYY-MM') or none
    for this one. Redrawn every REFRESH_MS while it is the page open. */
export async function monthTargetPage(root, param = null) {
  const gen = currentGen();
  const month = isMonth(param) ? String(param) : null;
  const note = el('span');
  const head = el('div');
  const bridge = el('div');
  const notes = el('div');
  const band = el('section', 'cband mt-month');
  band.append(secHead(null, 'Where the month lands', note), head, bridge, notes);
  root.append(band);
  const path = panel('Gross Revenue against the plan', null, 'mt-path');
  const days = panel('Day by day', null, 'mt-days');
  const drv = panel('Drivers against target', null, 'mt-drivers');
  root.append(path.panel, days.panel, drv.panel);
  /* By class: on the Today page for this month (one table, one place); here
     for a month gone by, which that page does not show. */
  const cls = month ? panel('By vehicle class', null, 'mt-classes') : { body: el('div') };
  if (month) root.append(cls.panel);
  [head, cls.body, days.body, path.body, drv.body].forEach((b) => loading(b));

  /* #month-target/month/trips, or /2026-11/trips: the address the Target page's
     trip-minimum line gives, opened on the trips list. */
  const at = parseHash();
  let by = at.view === 'month-target' && at.sub === 'trips' ? 'trips' : 'money';
  let last = null;
  const paintDrivers = () => { if (last) drv.body.innerHTML = driversHtml(last, by); };
  drv.body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-by],[data-xlsx]');
    if (!b || b.disabled) return;
    if (b.dataset.by) { by = b.dataset.by === 'trips' ? 'trips' : 'money'; paintDrivers(); return; }
    const msg = drv.body.querySelector('.mt-xmsg');
    const was = b.textContent;
    b.disabled = true; b.textContent = 'Preparing…';
    try {
      await downloadFile(workbookUrl(month), `month-target-${month || 'this-month'}.xlsx`);
      if (msg) { msg.textContent = ''; msg.hidden = true; }
    } catch (err) {
      if (msg) { msg.textContent = err.message; msg.hidden = false; }
    } finally { b.disabled = false; b.textContent = was; }
  });

  const draw = async () => {
    const v = await monthTargetLive(month).catch((e) => ({ _err: e }));
    if (!alive(gen)) return false;
    answer(root, 'month-target', v);
    if (v._err) {
      const msg = `<p class="tg-absent">${esc(`The month could not be read: ${v._err.message || 'no answer'}`)}</p>`;
      head.innerHTML = msg; cls.body.innerHTML = msg; days.body.innerHTML = msg; path.body.innerHTML = msg; drv.body.innerHTML = msg;
      return true;
    }
    last = v;
    /* Drawn at the panel's own width, so a figure over a bar stays at the
       size the key is printed at — the hourly charts' rule. */
    const W = Math.max(320, Math.round(days.body.getBoundingClientRect().width) || 1300);
    note.innerHTML = noteHtml(v);
    head.innerHTML = ''; bridge.innerHTML = ''; notes.innerHTML = '';
    const wh = v._withheld || {};
    const tiles = monthTiles(v);
    if (tiles.length) {
      glance(head, tiles.map(({ tone: t2, arrow, ...x }) => (arrow ? { ...x, value: `${arrow} ${x.value}` } : x)));
      tiles.forEach((x) => { if (x.tone) head.querySelector(`[data-kpi="${x.key}"] .n`)?.classList.add(`tg-${x.tone}`); });
      const b = monthBridge(v); if (b) bridge.append(b);
      const d = decisionEl(v); if (d) bridge.append(d);
      notes.innerHTML = monthNotes(v, wh).map((x) => `<p class="mt-note">${esc(x)}</p>`).join('');
    } else {
      head.innerHTML = `<p class="tg-absent">${esc(v.summary && wh.REV != null ? said('REV', wh.REV) : v.why || `No target is set for ${v.month_name}.`)}</p>`;
    }
    cls.body.innerHTML = classesHtml(v);
    days.body.innerHTML = daysHtml(v, { W });
    path.body.innerHTML = pathHtml(v, { W });
    paintDrivers();
    return true;
  };
  await draw();
  if (by === 'trips' && last && alive(gen)) drv.panel.scrollIntoView({ block: 'start' });
  const timer = setInterval(async () => {
    if (!alive(gen) || document.hidden) { if (!alive(gen)) clearInterval(timer); return; }
    await draw().catch(() => {});
  }, REFRESH_MS);
}
