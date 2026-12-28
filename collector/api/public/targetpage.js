/* THE FIRST PAGE — the month, today, and today hour by hour.
   ═════════════════════════════════════════════════════════════════════════
   The operator, 2026-10-02, on what the first page is for: "this needs to be
   there so that they know what their today's target is, and what monthly
   target is and what they are moving towards. In fact it needs to be a bit
   more granular with more data. After that you can put in today's target,
   what target they should achieve within the specific hour of the day today
   to make sure we achieve the target in real time, and how much left for
   today. These are actionable data … The first page simply aligns the
   operations and everyone live updates." And: "every hour if they are on
   target or not based on hourly income of the day and possibilities.
   Including number of trips. These are separate panels each."

   So, top to bottom (re-ordered 2026-12-25, docs/MASTER-PLAN.md stage 1: the
   audit found eight tiles, two strips and a 13-row table before "today"):
     TODAY SO FAR  Gross Revenue, today's target, against its pace, what this
                   hour needs, trips; and how the target is made up — the plan
                   as set plus the catch-up, which were two unnamed "plans".
     THE MONTH     where it lands, the target, so far, against the plan, what
                   each day left must bring; the month day by day; and, folded,
                   how the target is shared out, best and worst day, each fleet.
     THE HOURS     revenue then trips, one under the other (side by side, the
                   24-row tables overflowed by 82 px at 1440): each hour's
                   target, what it usually does, what it did
                   (/api/target/hours, api/target_hours.js).
     BY CLASS      the plan as set, class by class.

   EVERYONE LIVE: the page asks again every minute and redraws in place, so
   every screen that has it open says the same thing. Today is judged at the
   data's own cut — the last intraday collection that finished today, not the
   nightly catch-up and not the clock (docs/COVERAGE.md trap 46) — and says
   so; the clock only says when it last asked.

   Green and red: an hour that has ENDED is over or under its target, and the
   day so far is ahead or behind; the hour in progress and the hours to come
   are ink. An hour that has ended but whose trips are still being filed
   (Uber files a trip about half an hour after it is requested — trap 47) is
   STILL ARRIVING: its bar is grey, and its words say how it stands SO FAR
   against what the usual day had reported of it by now. Every coloured
   figure carries ▲ or ▼ and a word. Revenue today is an estimate until Uber
   publishes the day's fares (hours behind the ride; fetched hourly), and is marked est.: in
   the label of a tile, in the head of a column, after the amount in a
   sentence — one mark for an estimate, never a sign to decode. */
import { api, alive, currentGen, href } from './data.js';
import { el, esc, money, countOf, sourceLabel, panel, secHead, loading, glance, statement, legendHtml, dayStr } from './ui.js';
import { fmt } from './charts.js';
import { targetLive, targetView, classesHtml, daysVsPlan } from './target.js';
import { todayLive } from './today.js';
import { dubaiClock, dubaiDay } from './tz.js';

export const REFRESH_MS = 60000;

/** /api/target/hours, live. */
export async function targetHoursLive() {
  const minute = Math.floor(Date.now() / 60000);
  return api(`/api/target/hours?t=${minute}`, { cache: 'no-store', quiet: true });
}

const sign = (v, f) => (v >= 0 ? `▲ ${f(v)} ahead` : `▼ ${f(-v)} behind`);
/* A difference that rounds to no trip is no difference: "▼ 0 trips behind" was a
   down mark over nothing. */
const pace = (v) => (Math.round(v) ? sign(v, trips) : 'on the pace');
const paceTone = (v) => (v == null || Math.round(v) ? tone(v) : null);
const tone = (v) => (v == null ? null : v >= 0 ? 'over' : 'under');
const trips = (v) => { if (v == null) return '—'; const n = Math.round(v) || 0; return `${fmt(n)} ${n === 1 ? 'trip' : 'trips'}`; };
const aed = (v) => (v == null ? '—' : money(v));
/* "Active drivers" is a count over a window, and the header strip beside this
   page counts the ones out today (63 there, 107 here, 2026-12-25): so the
   window is in the name, as on the Month target page. */
const activeDrivers = (v, d = 0) => (v == null ? '—' : `${fmt(v, d)} active ${v === 1 ? 'driver' : 'drivers'} (8-day)`);
/* The revenue hours' people and gross per person (api/target_hours.js
   withPeople). Today's count is whole; the usual is an average over days, to
   one place. A person's gross is MONEY, and printed as every other money
   figure is, to the fils through money(): it was whole dirhams by hand
   (`AED ${fmt(Math.round(v))}`), which test/money_precise.test.mjs holds
   against — found by the full suite on 2026-10-27, five days after it went
   live (FIX-STATUS DRVH6). */
const drivers = (v) => (v == null ? '—' : `${fmt(v, 1)} ${v === 1 ? 'driver' : 'drivers'}`);
const each = (v) => (v == null ? '—' : money(v));
const hasPeople = (x) => !!x?.hours?.some((r) => r.usual_drivers != null);
/* Today's gross per driver, or why there is none: an hour whose completed
   trips are not all priced (and not estimated) has a headcount and only part
   of its money, so it says what is missing rather than dividing. */
const eachToday = (r, est) => (r.per_driver != null ? `${each(r.per_driver)}${est ? ' (est.)' : ''}`
  : r.fares_pending > 0 ? `${countOf(r.fares_pending, 'fare')} not in yet` : '—');
const approx = (v, est) => (v == null ? '—' : `${money(v)}${est ? ' (est.)' : ''}`);
/* Weekday weights (index 0 Sunday) as the fleet reads a week, Monday first. */
const WD3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dm = (d) => (d ? `${Number(d.slice(8, 10))} ${MON3[Number(d.slice(5, 7)) - 1]}` : '');
const weightsLine = (w) => [1, 2, 3, 4, 5, 6, 0].map((i) => `${WD3[i]} ${Number(w[i]).toFixed(2)}`).join(' · ');
const weekdayMinimums = (min, w) => [1, 2, 3, 4, 5, 6, 0].map((i) => `${WD3[i]} ${Math.max(1, Math.round(min * Number(w[i])))}`).join(', ');

/* ── 00 · the month in figures ─────────────────────────────────────────── */
/** The month's detail under the cells: label | revenue | trips. */
export function monthFiguresHtml(t) {
  const s = t.summary;
  const ts = t.trips_summary;
  const rows = [];
  const row = (label, rev, tr, cls = '') => rows.push(`<tr${cls ? ` class="${cls}"` : ''}><th scope="row">${esc(label)}</th>`
    + `<td>${rev}</td><td>${tr}</td></tr>`);
  const b = (v, t2 = null) => `<b${t2 ? ` class="tg-${t2}"` : ''}>${esc(v)}</b>`;
  const dim = (v) => `<span class="mf-dim">${esc(v)}</span>`;
  if (s) {
    row('Target for the month', `${b(money(s.month_target))} ${dim(s.kind === 'class'
      ? `daily targets by vehicle class, set ${dm(s.rates_set_day)} — ${money(s.rate)} a car on average over ${countOf(s.cars_now, 'car')}`
      : `${money(s.rate)} a car ${s.weighted ? 'on an average day' : 'a day'} over ${countOf(s.cars_now, 'car')}`)}`,
      ts ? `${b(`${t.trips_min} ${ts.weighted ? 'on an average day' : 'a day'}`)} ${dim(`for each driver with a completed trip in the last 8 days: ${fmt(ts.today_active)} today`)}` : '—');
    /* The operator, 2026-10-11: "A historically bad day on a Sunday can't be
       expected to perform the same way as weekday." What each weekday is
       asked, and the weeks it was learned from — or why every day is asked
       the same (api/target_weights.js). */
    const wb = s.weights_basis;
    row('Shared by weekday', s.weighted
      ? `${b(weightsLine(s.weights))} ${dim(`of an average day, from the ${countOf(wb?.used, 'whole week')} ${dm(wb?.from)} – ${dm(wb?.to)}; a day under is caught up in the same proportions`)}`
      : dim(wb?.why || 'Every day is asked the same: this month’s target was set before targets were shared by weekday.'),
    ts && ts.weighted ? `${b(weekdayMinimums(t.trips_min, ts.weights))} ${dim('trips a driver')}`
      : dim(ts?.weights_basis?.why || 'the same every day'));
    /* A car in a garage or out of service is not one of the day's cars
       (GARAGE-PLAN ruling 13, api/off_road.js). */
    const off = t.off_road;
    if (off) {
      row('Cars off the road', `${off.today == null ? b(countOf(off.car_days, 'car-day')) : `${b(`${countOf(off.today, 'car')} today`)} ${dim(`and ${countOf(off.car_days, 'car-day')} so far this month`)}`} ${
        dim(`in a garage or out of service, so not asked for a share. Counted this way since ${dm(off.from)}.${off.late_car_days
          ? ` ${countOf(off.late_car_days, 'car-day')} recorded after the month ended ${off.late_car_days === 1 ? 'is' : 'are'} not in it: a finished month keeps its target.` : ''}`)}`, '—');
    }
    row('Done so far', `${b(money(s.earned))} ${dim(`of ${money(s.planned)} planned to yesterday`)}`,
      ts && ts.trips != null ? `${b(fmt(ts.trips))} ${dim(`of ${fmt(ts.needed)} needed to yesterday`)}` : '—');
    row('Ahead or behind', b(sign(s.ahead, money), s.ahead >= 0 ? 'over' : (s.unsettled ? 'wait' : 'under')),
      ts && ts.trips != null ? b(sign(ts.trips - ts.needed, (v) => trips(v)), ts.trips >= ts.needed ? 'over' : (ts.unsettled ? 'wait' : 'under')) : '—');
    row('Still to go', `${b(money(s.to_go))} ${dim(`in ${countOf(s.days_left, 'day')}, today included`)}`, dim('a floor each day, not a sum'));
    row('Every day left must bring', s.per_day_left != null ? `${b(money(s.per_day_left))} ${dim('on average')}` : '—',
      ts && ts.today_target != null ? `${b(fmt(ts.today_target))} ${dim(`today — ${activeDrivers(ts.today_active)} × ${ts.today_min ?? t.trips_min}`)}` : '—');
    row('The average day so far', s.avg_day != null ? `${b(money(s.avg_day))} ${dim(`over ${countOf(s.days_gone, 'day')}`)}` : dim('nothing gone yet'),
      ts && ts.avg_trips_day != null ? `${b(`${fmt(ts.avg_trips_day, 1)} trips`)} ${dim(`by ${activeDrivers(ts.avg_active, 1)} — ${fmt(ts.per_active, 1)} each`)}` : dim('nothing gone yet'));
    row('At this pace the month ends at', s.month_end_pace != null
      ? `${b(`${s.pace_pct >= 100 ? '▲' : '▼'} ${money(s.month_end_pace)}`, s.pace_pct >= 100 ? 'over' : 'under')} ${dim(`${s.pace_pct >= 100 ? 'on target' : 'under target'}, ${fmt(s.pace_pct, 1)}% of it`)}` : dim('nothing gone yet'), '—');
    if (s.best && s.days_gone > 1) {
      row('Best day, worst day', `${b(`${s.best.label} ${money(s.best.earned)}`)} ${dim('·')} ${b(`${s.worst.label} ${money(s.worst.earned)}`)}`, '—');
    }
  } else if (ts && ts.trips != null) {
    row('Trips so far', dim(t.why || ''), `${b(fmt(ts.trips))} ${dim(`of ${fmt(ts.needed)} needed`)}`);
  }
  for (const f of t.fleets || []) {
    row(sourceLabel(f.fleet), `${b(money(f.earned))} ${dim(`this month to yesterday · ${money(f.earned_yday)} yesterday`)}`,
      `${b(fmt(f.trips))} ${dim(`trips · ${fmt(f.trips_yday)} yesterday · ${countOf(f.cars_week, 'car')} earned this week`)}`, 'mf-fleet');
  }
  if (!rows.length) return '';
  return '<table class="mf"><thead><tr><th></th><th scope="col">Gross Revenue</th><th scope="col">Trips Completed</th></tr></thead>'
    + `<tbody>${rows.join('')}</tbody></table>`;
}

/* ── 01 · today ────────────────────────────────────────────────────────── */
/** Today's five cells: target, done, left, right now, this hour. */
export function todayHtml(h) {
  const R = h.revenue || {};
  const P = h.trips || {};
  const rOk = !R.absent;
  const pOk = !P.absent;
  const est = rOk && R.estimate;
  const cell = (label, value, subs, t2 = null) => `<div class="tg-cell${t2 ? ` tg-${t2}` : ''}">`
    + `<span class="tg-l">${esc(label)}</span><b class="tg-v">${esc(value)}</b>`
    + subs.filter(Boolean).map((x) => `<span class="tg-sub${x.tone ? ` tg-${x.tone}` : ''}">${esc(x.text || x)}</span>`).join('') + '</div>';
  const cut = h.cut_by === 'collection' ? `counted to ${h.clock}, the last collection`
    : h.cut_by === 'received' ? `counted to ${h.clock}, the newest data received`
      : h.cut_by === 'last_booking' ? `counted to the last booking, ${h.clock}` : `as of ${h.clock}`;
  const cells = [
    cell('Today’s target', rOk ? aed(R.target) : trips(P.target), [
      rOk && pOk ? `${trips(P.target)} — ${activeDrivers(P.active)} × ${P.min}` : null,
      !rOk ? R.absent : null]),
    cell('Done so far', rOk ? approx(R.done, est) : trips(P.done), [
      rOk && pOk ? trips(P.done) : null, cut,
      est ? 'Revenue is an estimate until Uber publishes the day’s fares (fetched every hour)' : null]),
    cell('Left for today', rOk ? approx(R.left, est) : trips(P.left), [rOk && pOk ? trips(P.left) : null]),
    cell(`Right now, ${h.clock}`, rOk ? sign(R.ahead, (v) => approx(v, est)) : pace(P.ahead), [
      rOk ? { text: `today’s target pace is ${money(R.need_by_now)} by now` } : null,
      pOk ? { text: `${pace(P.ahead)} — ${trips(P.need_by_now)} due by now`, tone: paceTone(P.ahead) } : null],
    tone(rOk ? R.ahead : P.ahead)),
    (() => {
      const th = (rOk ? R : P).this_hour || {};
      const end = (th.label || '').split('–')[1] || '';
      const more = (x, f) => `${f(x.this_hour?.catch_up ?? x.this_hour?.need)} more by ${end}`;
      return cell(`This hour, ${th.label || ''}`, rOk ? more(R, aed) : more(P, trips), [
        rOk && pOk ? `${more(P, trips)} — what the rest of the hour must bring to stay on today’s target` : 'what the rest of the hour must bring to stay on today’s target',
        rOk ? `its own target ${money(R.this_hour?.need)} · ${approx(R.this_hour?.done, est)} so far · usually ${money(R.this_hour?.usual)}` : null,
        pOk ? `its own target ${trips(P.this_hour?.need)} · ${trips(P.this_hour?.done)} so far · usually ${trips(P.this_hour?.usual)}` : null]);
    })(),
  ];
  return `<div class="tg-cells tg-cells5">${cells.join('')}</div>`;
}

/* ── 02 / 03 · hour by hour ────────────────────────────────────────────── */
/* Each hour: its target as an outline, what the hour usually does as a
   tick, and what it did as a bar — green over, red under once the hour has
   ended and settled, grey while its trips are still arriving, ink while it
   runs. The hours to come carry their catch-up as a dashed outline where it
   asks more than the plan. */
export function hourChart(x, { isMoney, W = 1300, every = 3 }) {
  /* Drawn at the width it is shown at (a full-width panel, ~1,300px at a
     1440 screen; the phone's card, 360), so the hour labels stay at reading
     size — the phone labels every sixth hour.
     Hovering over an hour of the revenue chart says the drivers a usual day
     has at work in it and what each brings in (the operator, 2026-10-22:
     "show average active driver that hour as well, with average per driver
     gross earning"). They were two rows of 48 small figures under the bars
     until the audit of 2026-12-24 found them hard to read; the table under
     the chart has the same figures in columns of their own. */
  const ppl = isMoney && hasPeople(x);
  const H = W < 600 ? 120 : 190, pl = 6, pr = 6, pt = 10, pb = 22;
  const iw = W - pl - pr, ih = H - pt - pb, step = iw / 24, bw = step * 0.62;
  const hi = Math.max(1, ...x.hours.map((r) => Math.max(r.need || 0, r.done || 0, r.usual || 0, r.catch_up || 0)));
  const y = (v) => pt + ih - (ih * (v || 0)) / hi;
  const f = isMoney ? (v) => money(v) : (v) => trips(v);
  const parts = [];
  x.hours.forEach((r, i) => {
    const bx = pl + step * i + (step - bw) / 2;
    const tip = `${r.label}: target ${f(r.need)}, usually ${f(r.usual)}`
      + (r.done != null ? `, done ${f(r.done)}${isMoney && x.estimate ? ' (est.)' : ''}` : '')
      + (r.state === 'arriving' ? ` so far — still arriving; the usual day had ${f(r.expect)} of it reported by now` : '')
      + (r.catch_up != null ? `, to stay on today’s target ${f(r.catch_up)}` : '')
      + (ppl && (r.usual_drivers > 0 || r.drivers > 0) ? `; usually ${drivers(r.usual_drivers)}${r.usual_per_driver != null ? `, ${each(r.usual_per_driver)} each` : ''}`
        + (r.drivers != null ? `, today ${drivers(r.drivers)}, ${eachToday(r, isMoney && x.estimate)}${r.per_driver != null ? ' each' : ''}` : '') : '');
    const g = [`<g class="hc-h hc-${r.state}"><title>${esc(tip)}</title>`];
    if (r.done != null && r.done > 0) g.push(`<rect class="hc-done" x="${bx.toFixed(1)}" y="${y(r.done).toFixed(1)}" width="${bw.toFixed(1)}" height="${(pt + ih - y(r.done)).toFixed(1)}"/>`);
    if (r.need > 0) g.push(`<rect class="hc-need" x="${bx.toFixed(1)}" y="${y(r.need).toFixed(1)}" width="${bw.toFixed(1)}" height="${(pt + ih - y(r.need)).toFixed(1)}"/>`);
    if (r.catch_up != null && r.catch_up > (r.need || 0) + 1e-6) g.push(`<rect class="hc-catch" x="${bx.toFixed(1)}" y="${y(r.catch_up).toFixed(1)}" width="${bw.toFixed(1)}" height="${(pt + ih - y(r.catch_up)).toFixed(1)}"/>`);
    if (r.usual > 0) g.push(`<line class="hc-usual" x1="${(bx - 2).toFixed(1)}" x2="${(bx + bw + 2).toFixed(1)}" y1="${y(r.usual).toFixed(1)}" y2="${y(r.usual).toFixed(1)}"/>`);
    g.push('</g>');
    parts.push(g.join(''));
    /* The first label starts at its bar, so the edge does not clip it. */
    if (i % every === 0) parts.push(`<text class="hc-x" x="${(i ? bx + bw / 2 : bx).toFixed(1)}" y="${pt + ih + 16}" text-anchor="${i ? 'middle' : 'start'}">${r.label}</text>`);
  });
  return `<svg class="hc" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Each hour today: ${isMoney ? 'Gross Revenue' : 'trips'} against its target and what it usually ${isMoney ? 'brings' : 'does'}`)}">`
    + `<line class="hc-base" x1="${pl}" x2="${W - pr}" y1="${pt + ih}" y2="${pt + ih}"/>${parts.join('')}</svg>`;
}

/** An hour's verdict in words: the same on the desktop table and the phone. */
export function statusHtml(r, plain) {
  /* Over, below its printed target: the hour has settled at or above what
     the usual day has in of it by now, and the rest of a usual hour reaches
     us later (trap 47) — said in those words, not as a bare tick. */
  return r.state === 'over' ? (r.diff < 0 && r.reported != null
    ? `<span class="tg-over">▲ On pace</span> <span class="hp-dim">· a usual day has ${Math.round(r.reported * 100)}% of it in by now</span>`
    : `<span class="tg-over">▲ On target${r.diff > 0 ? ` +${esc(plain(r.diff))}` : ''}</span>`)
    : r.state === 'under' ? `<span class="tg-under">▼ Under by ${esc(plain(-r.diff))}</span>`
      : r.state === 'arriving' ? (r.so_far === 'over' ? `<span class="tg-over">▲ On pace so far${r.diff > 0 ? ` +${esc(plain(r.diff))}` : ''}</span>`
        : `<span class="tg-under">▼ Short by ${esc(plain(-r.diff))} so far</span>`) + ' <span class="hp-dim">· still arriving</span>'
        : r.state === 'now' ? '<span class="hp-now">In progress</span>'
          : r.state === 'idle' ? '<span class="hp-dim">— nothing asked</span>' : '<span class="hp-dim">To come</span>';
}

/* The panel's first paragraph: the day so far, what is left, this hour. */
function ledeHtml(x, h, { isMoney }) {
  const est = isMoney && x.estimate;
  const f = isMoney ? (v) => approx(v, est) : (v) => trips(v);
  const plain = isMoney ? (v) => money(v) : (v) => trips(v);
  return `<p class="hp-lede"><b class="tg-${tone(x.ahead)}">${esc(isMoney ? sign(x.ahead, f) : pace(x.ahead))}</b> `
    + `${esc(`at ${h.clock} — ${f(x.done)} done, ${plain(x.need_by_now)} due by now to stay on today’s target.`)} `
    + `${esc(`Left for today: ${f(x.left)}.`)}`
    + (x.arriving ? ` ${esc(`${x.arriving === 1 ? 'The hour just gone is' : `${x.arriving} hours just gone are`} still arriving — a trip reaches us about half an hour after it is requested, so an hour is called under only once it has settled.`)}` : '')
    + (x.this_hour ? ` ${esc(`This hour, ${x.this_hour.label}: ${plain(x.this_hour.catch_up ?? x.this_hour.need)} in what is left of it to stay on today’s target (its own  ${plain(x.this_hour.need)}).`)}` : '')
    + (isMoney && x.this_hour?.drivers != null
      ? ` ${esc(`At work in it so far: ${drivers(x.this_hour.drivers)}${x.this_hour.drivers ? (x.this_hour.per_driver != null ? `, ${eachToday(x.this_hour, est)} each`
        : x.this_hour.fares_pending > 0 ? ` (${eachToday(x.this_hour, est)}, so nothing each yet)` : '') : ''}; `
        + (x.this_hour.usual_drivers > 0 ? `a usual day has ${drivers(x.this_hour.usual_drivers)} at ${each(x.this_hour.usual_per_driver)} each.` : 'a usual day has nobody at work in it.'))}` : '')
    + '</p>';
}

/** The phone's hourly card: the summary, the day at 360px, and the hours
    around now — the three just gone, this one, the two to come. Every hour
    is on the desktop's #target; the phone holds the ones a shift acts on. */
export function hoursNearHtml(x, h, { isMoney }) {
  if (!x || x.absent) return `<p class="tg-absent">${esc(x?.absent || 'Not measured.')}</p>`;
  const est = isMoney && x.estimate;
  const f = isMoney ? (v) => approx(v, est) : (v) => trips(v);
  const plain = isMoney ? (v) => money(v) : (v) => trips(v);
  const cur = h.hour ?? 0;
  const near = x.hours.filter((r) => r.h >= cur - 3 && r.h <= cur + 2);
  const rows = near.map((r) => `<tr${r.state === 'now' ? ' class="hp-cur"' : ''}><th scope="row">${r.label}</th>`
    + `<td>${r.done == null ? '<span class="hp-dim">—</span>' : esc(f(r.done))} <span class="hp-dim">/ ${esc(plain(r.need))}</span></td>`
    + `<td>${r.catch_up != null && r.state !== 'now' ? `<span class="hp-dim">${esc(plain(r.catch_up))} to stay on target</span>` : statusHtml(r, plain)}</td></tr>`).join('');
  return `${ledeHtml(x, h, { isMoney })}${hourChart(x, { isMoney, W: 360, every: 6 })}`
    + `<table class="hp hp-near"><thead><tr><th scope="col">Hour</th><th scope="col">Done / target</th><th scope="col">On target?</th></tr></thead>`
    + `<tbody>${rows}</tbody></table>`;
}

/** One hourly panel's body: the summary, the chart, the key, the hours. */
export function hoursHtml(x, h, { isMoney, W = 1300 }) {
  if (!x || x.absent) return `<p class="tg-absent">${esc(x?.absent || 'Not measured.')}</p>`;
  const est = isMoney && x.estimate;
  const plain = isMoney ? (v) => money(v) : (v) => trips(v);
  const head = ledeHtml(x, h, { isMoney });
  /* Fifteen words or fewer: focus.js folds a longer block away as prose, and
     this key was 30 words, so the chart stood on colour alone (2026-12-25). */
  const key = '<p class="hp-key"><span class="hk hk-done-over"></span>▲ on target'
    + '<span class="hk hk-done-under"></span>▼ under<span class="hk hk-done-arriving"></span>still arriving'
    + '<span class="hk hk-done-now"></span>this hour<span class="hk hk-need"></span>target'
    + '<span class="hk hk-catch"></span>to stay on target<span class="hk hk-usual"></span>usual</p>';
  /* Drivers and gross per driver, today beside the usual day (revenue only:
     api/target_hours.js withPeople). An hour to come has only the usual. */
  const ppl = isMoney && hasPeople(x);
  /* A column that is empty in every row says nothing (render-audit, 2026-12-25:
     "Fares pending", 24 dashes): it is there only while a fare is outstanding. */
  const owed = ppl && x.hours.some((r) => r.fares_pending > 0);
  /* One figure a cell: "8 usually 12" and "AED 123.48 usually AED 78.67" put
     words and two figures in a column of numbers (the audit, 2026-12-24). */
  const dash = '<span class="hp-dim">—</span>';
  const usualTd = (v) => `<td>${v == null ? dash : `<span class="hp-dim">${esc(v)}</span>`}</td>`;
  const peopleTds = (r) => {
    if (!ppl) return '';
    /* A head count is a whole number to a reader, the usual one included; an
       hour nobody works, today or usually, is a dash and not a count. */
    const none = !r.usual_drivers && !r.drivers;
    return `<td>${none || r.drivers == null ? dash : esc(fmt(r.drivers))}</td>${usualTd(none || r.usual_drivers == null ? null : fmt(Math.round(r.usual_drivers)))}`
      + `<td>${r.per_driver == null ? dash : esc(each(r.per_driver))}</td>${usualTd(none || r.usual_per_driver == null ? null : each(r.usual_per_driver))}`
      + (owed ? `<td>${r.fares_pending > 0 ? esc(fmt(r.fares_pending)) : dash}</td>` : '');
  };
  const rows = x.hours.map((r) => {
    const status = statusHtml(r, plain);
    const quiet = !r.need && !r.done && !r.usual ? ' class="hp-quiet"' : (r.state === 'now' ? ' class="hp-cur"' : '');
    return `<tr${quiet}><th scope="row">${r.label}</th><td>${esc(plain(r.usual))}</td><td>${esc(plain(r.need))}</td>`
      + `<td>${r.done == null ? '<span class="hp-dim">—</span>' : esc(plain(r.done))}</td>${peopleTds(r)}<td class="hp-st">${status}</td>`
      + `<td>${r.catch_up == null ? '<span class="hp-dim">—</span>' : esc(plain(r.catch_up))}</td>`
      + `<td>${r.cum_done == null ? '<span class="hp-dim">—</span>' : esc(`${plain(r.cum_done)} / ${plain(r.cum_need)}`)}</td></tr>`;
  }).join('');
  const timing = x.timing?.why ? ` ${x.timing.why}`
    : x.timing?.days ? ` “Due by now” is what the usual day had reported by this time of day — a trip reaches us after it is over — over the ${countOf(x.timing.days, 'day')} collected live; an hour gone is still arriving while the usual day would add more of it within the hour.` : '';
  const basis = `<p class="cap hp-basis">${esc(`Each hour’s target is today’s ${plain(x.target)} × the share of a day’s ${isMoney ? 'fares' : 'completed trips'} that hour carried ${x.basis?.text || `over the last ${countOf(x.basis?.days, 'day')} (${dayStr(x.basis?.from)} to ${dayStr(x.basis?.to)})`}.${x.basis?.why ? ` ${x.basis.why}` : ''} “To stay on today’s target” shares what is still to do over the hours left in the same proportions.${timing}`)}`
    + (est ? ` ${esc('Today’s revenue is the live strip’s estimate — fares on record plus each channel’s unpriced bookings at its settled per-booking rate — until Uber publishes the day’s fares, which are fetched every hour.')}` : '')
    + (ppl ? ` ${esc(`Drivers are the people who took a booking requested in that hour, on any channel, each counted once however many accounts they drive; the usual is their average over the same days the hour’s share is learned from, and the gross per driver is the hour’s fares over them${est ? ' — today’s carries the same estimate as the hour’s revenue' : ''}. A driver on a long trip counts in the hour it was requested. While some of an hour’s completed trips have no fare yet (Uber prices a trip hours after it) and no estimate stands in for them, the hour has its drivers and only part of its money, so it says how many fares are still to come instead of a figure each.`)}` : '')
    + '</p>';
  return `${head}${hourChart(x, { isMoney, W, every: W < 600 ? 6 : 3 })}${key}`
    + `<div class="tablewrap"><table class="hp"><thead><tr><th scope="col">Hour</th><th scope="col">Usually</th><th scope="col">Target</th>`
    + `<th scope="col">Done${est ? ' (est.)' : ''}</th>${ppl ? `<th scope="col">Drivers</th><th scope="col">Usual drivers</th><th scope="col">Per driver${est ? ' (est.)' : ''}</th><th scope="col">Usual per driver</th>${owed ? '<th scope="col">Fares pending</th>' : ''}` : ''}<th scope="col" class="hp-st">On target?</th><th scope="col">To stay on today’s target</th><th scope="col">Cumulative: actual / target</th></tr></thead>`
    + `<tbody>${rows}</tbody></table></div>${basis}`;
}

/* ── the page ──────────────────────────────────────────────────────────── */
const day3 = (d) => (d ? `${WD3[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${dm(d)}` : '');
const sum = (a) => a.reduce((n, v) => n + (Number(v) || 0), 0);
/** Where today's target comes from: the plan as set for the days left, plus
    what the days gone fell short by, shared over them. Two plans for one day
    sat on this page unnamed (AED 59,645.86 in the class table, 93,960.21 in
    the tile above it — the audit, 2026-12-24); this is the bridge. */
export function targetBridge(t) {
  const s = t.summary;
  const left = (t.days || []).filter((d) => d.state !== 'past');
  if (!s || !left.length || left.some((d) => d.plan == null) || s.to_go == null) return null;
  const planLeft = sum(left.map((d) => d.plan));
  const today = left.find((d) => d.state === 'today') || null;
  return { planLeft, catchUp: s.to_go - planLeft, todayPlan: today?.plan ?? null, todayNeeds: s.today_needs, days: left.length };
}
function bridgeEl(t) {
  const s = t.summary; const x = targetBridge(t);
  if (!x) return null;
  const gone = (t.days || []).filter((d) => d.state === 'past');
  const span = gone.length ? `, ${dm(gone[0].day)} to ${dm(gone[gone.length - 1].day)}` : '';
  return statement([
    { label: 'Month target', value: money(s.month_target), note: `set ${s.rates_set_day || t.target?.set_day ? `on ${dm(s.rates_set_day || t.target.set_day)} ` : ''}over ${countOf(s.cars_at_set ?? s.cars_now, 'car')}` },
    { label: `Less Gross Revenue${span}`, value: money(-s.earned) },
    { label: 'Still to bring in', value: money(s.to_go), kind: 'sub', note: `over ${countOf(x.days, 'day')}, today included` },
    { label: 'Plan as set for those days', value: money(x.planLeft), kind: 'of' },
    { label: x.catchUp >= 0 ? 'Catch-up on the days that fell short' : 'Less what the days gone brought over plan', value: money(x.catchUp), kind: 'of' },
    { label: 'Today’s target', value: money(x.todayNeeds), kind: 'total',
      note: x.todayPlan != null ? `plan as set ${money(x.todayPlan)}, ${x.catchUp >= 0 ? 'plus today’s share of the catch-up' : 'less today’s share of what is over plan'}` : 'today’s share of what is still to bring in' },
  ]);
}
/* The days the usual was learned from: the last Fridays on a Friday, else
   every day held (api/target_hours.js basis). */
const usualDay = (R) => (R.basis?.kind === 'weekday' && R.basis.weekday ? `a usual ${R.basis.weekday.replace(/s$/, '')}` : 'a usual day');
/** Today in five figures. The usual day's own takings by now are said beside
    the target pace: the page used to call the target pace "the usual day". */
export function todayTiles(h, t) {
  const R = h.revenue || {}, P = h.trips || {};
  const rOk = !R.absent, pOk = !P.absent, est = rOk && R.estimate;
  const x = t && !t._err ? targetBridge(t) : null;
  const usual = rOk && R.target > 0 && R.need_by_now != null ? (sum(R.hours.map((r) => r.usual)) * R.need_by_now) / R.target : null;
  const cut = h.cut_by === 'collection' ? `counted to ${h.clock}, the last collection` : `counted to ${h.clock}`;
  const th = (rOk ? R : P).this_hour || {};
  const end = (th.label || '').split('–')[1] || '';
  return [
    rOk ? { label: est ? 'Gross Revenue today (est.)' : 'Gross Revenue today', value: money(R.done), hero: true, key: 'tp-done',
      sub: usual != null ? `${usualDay(R)} has ${money(usual)} by now` : cut }
      : { label: 'Gross Revenue today', na: R.absent, hero: true, key: 'tp-done' },
    rOk ? { label: 'Today’s target', value: aed(R.target), sub: x?.todayPlan != null ? `plan as set ${money(x.todayPlan)}` : null, key: 'tp-target' } : null,
    rOk ? { label: 'Against target pace', value: sign(R.ahead, (v) => money(v)), cls: tone(R.ahead),
      sub: `the pace is ${money(R.need_by_now)} by now`, key: 'tp-pace' } : null,
    rOk ? { label: `Needed by ${end || 'the hour'}`, value: aed(R.this_hour?.catch_up ?? R.this_hour?.need),
      sub: `usually ${money(R.this_hour?.usual)}; its own target ${money(R.this_hour?.need)}`, key: 'tp-hour' } : null,
    pOk ? { label: 'Trips today', value: `${fmt(P.done)} of ${fmt(P.target)}`, sub: Math.round(P.ahead) ? `${pace(P.ahead)} the pace` : pace(P.ahead), key: 'tp-trips' }
      : { label: 'Trips today', na: P.absent, key: 'tp-trips' },
  ].filter(Boolean);
}
function monthTiles(t) {
  const s = t.summary;
  if (!s) return [];
  const gone = (t.days || []).filter((d) => d.state === 'past');
  const times = s.avg_day > 0 && s.per_day_left != null ? s.per_day_left / s.avg_day : null;
  return [
    s.month_end_pace != null ? { label: 'Month-end forecast', value: money(s.month_end_pace), hero: true, key: 'tm-end', sub: `${fmt(s.pace_pct, 1)}% of the target, at the average day so far` }
      : { label: 'Month-end forecast', na: 'no day of the month has finished yet', hero: true, key: 'tm-end' },
    { label: 'Month target', value: money(s.month_target), key: 'tm-target',
      sub: s.cars_at_set != null && s.cars_at_set !== s.cars_now ? `set over ${countOf(s.cars_at_set, 'car')}; ${fmt(s.cars_now)} earning now` : `over ${countOf(s.cars_now, 'car')}` },
    { label: 'Gross Revenue so far', value: money(s.earned), key: 'tm-done', sub: gone.length ? `to ${day3(gone[gone.length - 1].day)}` : 'nothing has finished yet' },
    { label: 'Against the plan as set', value: sign(s.ahead, money), cls: tone(s.ahead), key: 'tm-var', sub: gone.length ? `${fmt(daysVsPlan(t.days).over)} of ${countOf(gone.length, 'day')} on plan` : null },
    s.per_day_left != null ? { label: 'Needed a day from here', value: money(s.per_day_left), key: 'tm-need', sub: times == null ? null : Math.abs(times - 1) < 0.05 ? 'about the average day so far' : `${fmt(times, 1)}× the average day so far` } : null,
  ].filter(Boolean);
}
/* The month day by day: a square a day, green or red once it has settled, with
   the arrow in it so the colour is never alone, and its words on hover. */
const STRIP = { over: '▲', under: '▼' };
function stripHtml(view, name) {
  if (!view || view.absent || !(view.strip || []).length) return view?.absent ? `<p class="tg-absent">${esc(view.absent)}</p>` : '';
  return `<div class="tp-strip"><span class="tp-strip-l">${esc(name)}</span><div class="tg-strip" aria-label="${esc(name)}, day by day">${view.strip.map((d) => {
    const tag = d.past ? 'a' : 'span';
    return `<${tag} class="tg-d tg-${d.tone}"${d.past ? ` href="${esc(href('day', d.day))}"` : ''} title="${esc(d.title)}" aria-label="${esc(d.title)}">${d.n}<i aria-hidden="true">${STRIP[d.tone] || ''}</i></${tag}>`;
  }).join('')}</div></div>`;
}
const STRIP_KEY = legendHtml([['lg-over', '▲ on plan'], ['lg-under', '▼ under'], ['lg-now', 'today'], ['lg-todo', 'to come, or not settled yet']]);
/** Who did the day's minimum yesterday, and the way to the ones who did not.
    Every square of the Trips strip is red and says nothing about who to act
    on (the audit, 2026-12-24). Counted over the drivers who drove, not over
    everyone active in the 8 days: a day off is not a short day. Nothing where
    the count is withheld or nobody drove. */
export function minimumLine(t) {
  const y = t.yesterday;
  if (!y || !(y.drove > 0) || y.reached == null) return '';
  /* On the 1st, yesterday's month is the one before. */
  const m = String(y.day).slice(0, 7);
  const to = href('month-target', m === t.month ? 'month' : m, 'trips');
  return `<p class="cap" data-tp="minimum">${esc(`Yesterday ${fmt(y.reached)} of the ${countOf(y.drove, 'driver')} out reached the ${y.trips_min ?? t.trips_min}-trip minimum${y.trips_verdict === 'unsettled' ? ' so far' : ''}.`)}`
    + `${y.reached < y.drove ? ` <a href="${esc(to)}">Who is behind →</a>` : ''}</p>`;
}
/* Verdict colour on a tile's figure, with its arrow and word already in it. */
const drawTiles = (host, tiles) => { glance(host, tiles.map(({ cls, ...x }) => x)); tiles.forEach((x) => { if (x.cls) host.querySelector(`[data-kpi="${x.key}"] .n`)?.classList.add(`tg-${x.cls}`); }); };

/** The first page, into `root`, redrawn every REFRESH_MS while it is open. */
export async function targetPage(root) {
  const gen = currentGen();
  const section = (name, key) => { const p = el('section', 'cband'); p.dataset.panel = key; const note = el('span'); p.append(secHead(null, name, note)); root.append(p); return { p, note }; };
  /* Today first: what the team can still change. Then the month, then how the
     target is made up, then the hours. */
  const today = section('Today so far', 'tp-today');
  const tToday = el('div'); const bridge = el('div'); today.p.append(tToday, bridge);
  const mon = section('The month', 'tp-month');
  const tMonth = el('div'); const strips = el('div'); const how = el('details', 'fold'); mon.p.append(tMonth, strips, how);
  const rev = panel('Gross Revenue, hour by hour', null, 'tp-rev');
  const tri = panel('Trips, hour by hour', null, 'tp-trips');
  const cls = panel('By vehicle class', null, 'tp-classes');
  root.append(rev.panel, tri.panel, cls.panel);
  [tToday, tMonth, cls.body, rev.body, tri.body].forEach((b) => loading(b));

  const draw = async () => {
    const [t, live, h] = await Promise.all([
      targetLive({ quiet: true }).catch((e) => ({ _err: e })),
      todayLive({ quiet: true }).catch(() => null),
      targetHoursLive().catch((e) => ({ _err: e })),
    ]);
    if (!alive(gen)) return false;
    const asked = dubaiClock().hhmm;
    today.note.textContent = `${day3(dubaiDay())} · both fleets${h._err ? '' : ` · ${h.cut_by === 'collection' ? `counted to ${h.clock}, the last collection` : `counted to ${h.clock}`}`} · updated ${asked}, again every minute`;
    bridge.innerHTML = '';
    if (t._err) {
      tMonth.innerHTML = `<p class="tg-absent">${esc(`The month could not be read: ${t._err.message || 'no answer'}`)}</p>`;
      strips.innerHTML = ''; how.hidden = true; cls.body.innerHTML = '';
    } else {
      cls.body.innerHTML = classesHtml(t);
      const vm = targetView(t, live);
      tMonth.innerHTML = '';
      const tiles = monthTiles(t);
      if (tiles.length) drawTiles(tMonth, tiles); else tMonth.innerHTML = `<p class="tg-absent">${esc(t.why || 'No target is set.')}</p>`;
      strips.innerHTML = `<div class="targetnow tp-strips">${stripHtml(vm, 'Gross Revenue') + stripHtml(vm?.trips, 'Trips Completed') + STRIP_KEY}</div>${minimumLine(t)}`;
      const more = monthFiguresHtml(t);
      how.hidden = !more;
      if (more) { const open = how.open; how.innerHTML = `<summary>How the target is shared out, best and worst day, and each fleet</summary>${more}`; how.open = open; }
      mon.note.textContent = `${t.month_name} · Gross Revenue, before platform commission`;
      const b = bridgeEl(t);
      if (b && !t.summary?.met) bridge.append(el('h3', 'sub-h', 'How today’s target is made up'), b);
      else if (t.summary?.met) bridge.append(el('p', 'cap', 'The month’s target is already met, so nothing more is asked of today.'));
    }
    tToday.innerHTML = '';
    if (h._err) {
      const msg = `<p class="tg-absent">${esc(`Today could not be read: ${h._err.message || 'no answer'}`)}</p>`;
      tToday.innerHTML = msg; rev.body.innerHTML = msg; tri.body.innerHTML = '';
    } else {
      drawTiles(tToday, todayTiles(h, t));
      /* Drawn at the panel's own width: at 412 px a chart drawn for 1,300 was
         shrunk to a third, its hour labels with it (2026-12-25). */
      const W = Math.max(320, Math.round(rev.body.getBoundingClientRect().width) || 1300);
      rev.body.innerHTML = hoursHtml(h.revenue, h, { isMoney: true, W });
      tri.body.innerHTML = hoursHtml(h.trips, h, { isMoney: false, W });
    }
    /* ANS — the page's answer line and Act-on strip (answers.js 'target'),
       from the three answers just drawn, again on every minute's redraw.
       Imported when used, not at the top: this module is on the PHONE's
       static import graph (m/screens.js takes the Today card from it), the
       phone never draws an answer, and every module that graph reaches must
       be on the service worker's precache list (test/tokens.test §8). On the
       desktop app.js has already loaded answers.js, so this resolves at once;
       a module that will not load draws nothing rather than a wrong line. */
    import('./answers.js').then((m) => m.answer(root, 'target', { t, h, live })).catch(() => {});
    return true;
  };
  await draw();
  /* Everyone live: ask again every minute while this page is the one open. */
  const timer = setInterval(async () => {
    if (!alive(gen) || document.hidden) { if (!alive(gen)) clearInterval(timer); return; }
    await draw().catch(() => {});
  }, REFRESH_MS);
}
