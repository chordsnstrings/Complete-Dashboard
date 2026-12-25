/* Per-driver detail — six pages, not one.
   ──────────────────────────────────────────────────────────────────────────
   A driver is the unit most operational decisions are made about: who to coach,
   who to give the better car to, whose licence is about to lapse. One scrolling
   page can't carry that, so this splits into addressable sub-pages:

     #driver/<id>            overview   — who they are and how they stand
     #driver/<id>/activity   activity   — when they work, and how consistently
     #driver/<id>/territory  territory  — where they work, and where they wait
     #driver/<id>/earnings   earnings   — what the work paid
     #driver/<id>/quality    quality    — completion, cancellations, driving
     #driver/<id>/record     record     — their own week-by-week and month-by-month
     #driver/<id>/trips      trips      — the underlying records

   Every panel here answers over *all* of a person's platform accounts, because
   the server folds Uber/Yango/Bolt ids that share a name into one identity. */

import { barChart, stackBars, gapBars, donut, hbars, heatmap, empty } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, tabBar, pill, note, entity,
  dayStr, dateStr, dtStr, timeStr, hourStr, money, pct, fmt, tripTime,
  sourceLabel, plural, countOf, signed, UBER_FARE, UBER_HOURS, NO_DURATION, noneChosen,
  avatar,
  alertRateFigure, splitAlerts, standingNote,
  tierLabel, dialable, segSourceLabel, TIER_LABEL, glance, glanceBand, bandTiles, absenceBand, verdict, statement, legendHtml, pageFoot, sourceToken, chanChip } from './ui.js';
/* The driver money tiles left ui.js for the first screen's sake (FIX-STATUS LAZY10). */
import { say, readDriverMoney, personRecord, splitAbsent, notMeasured, drawIncome, drawWhere, noTripsOn } from './drivermoney.js';
import { T, OPS } from './terms.js';
/* personAddr/personIdOf/rewriteParam: the person id as an address, and the
   in-place rewrite that leaves the reader holding the canonical one. See the
   block above rewriteParam in data.js — the rewrite must not be a navigation,
   and it must not rebuild the query string, because #driver/<id>/day carries
   the replayed day in it. */
import { qAll, href, currentGen, alive, windowLabel, windowNote,
  personAddr, personIdOf, rewriteParam } from './data.js';
import { renderDriverDay } from './driverday.js';
/* One driver against their own record, week by week and month by month. Its
   own module for the same reason driverday.js is: this file is already the
   longest view in the product. */
import { renderDriverRecord } from './driverrecord.js';
/* The operator's sixth requirement: "All advance repayment will be logged into
   the system in the drivers page preferrably in a new tab within the driver
   profile page". Its own module, like record and day, because this file is
   already the longest view in the product. */
import { renderDriverLedger } from './driverledger.js';
/* The Earnings tab's Actual earnings tile (the operator, 2026-11-16) was
   imported here from ./actualearnings.js. It left the tab's At a glance in
   WTM1b, when Earned became the money statement's (./earnglance.js): its
   figure, driver_day.money, is still the Overview's Net earnings tile
   (moneyInTile), and the module keeps its tests. */

/* Why a whole column is empty, in the words the page prints under it.
   ─────────────────────────────────────────────────────────────────────────
   Shared constants rather than a sentence per table, because the SAME absence
   shows up on the directory, the daily table, the statement table and the trip
   ledger — and four differently-worded explanations of one missing field read
   as four separate problems. Each was verified against the live database
   before it was written here; none of them says "no data". */
/* Moved to ui.js. Nine tables in five other files render the same columns and
   explained none of them; a sentence that lives in one view is a sentence the
   other views do not say. */
import { dubaiDay, dayMonth } from './tz.js';
import { unlessWithheld } from './access.js';
import { catBadge, noCategories, catFailure, tierBadge } from './category.js';
import { drawPlatformStatements, hasPlatformStatements } from './earnwhere.js';
import { payLines } from './bookingwords.js';
import { uberLines } from './finlines.js';
/* The Earnings tab's At a glance, from the money statement (FIX-STATUS WTM1b). */
import { moneyTile, statementCarriesMoney, FARES_LATER } from './earnglance.js';
import { tabUnauthorized } from './driver_unauthorized.js';
import { ridesOf, rideWords, coverageWords, readable, truncationWords, clockOf } from './unbooked.js';
import { makeMap, fitTo } from './map.js';
/* The tabs live in pagemeta.js: the header names the tab before this module
   has loaded (pages load when opened, app.js PAGE_OF). */
import { DRIVER_TABS } from './pagemeta.js';


const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

/* ── percentile bars: where this driver sits in the fleet ─────────────────
   A bar is the driver's percentile, and the tick is the fleet median (always
   the 50th percentile — drawn so the bar has something to be read against). */
/* The ordinal suffix was hardcoded "th", so every bar read "72th", "93th",
   "91th". And the tooltip carried a bare number with no unit — "Distance
   driven: 1,963.7" of what — while the cancellation metric is inverted on the
   server (low is good) with nothing on screen to say so, which put "0 —  fleet
   median 11" beside a 100th percentile and read as a contradiction. */
const ordinal = (n) => {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return '';
  const t = v % 100;
  if (t >= 11 && t <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][v % 10] || 'th';
};
const METRIC_UNIT = { km: 'km', distance: 'km', revenue: 'AED', earnings: 'AED',
  fare: 'AED', trips: 'trips', bookings: 'bookings', days: 'days', hours: 'h',
  rate: '%', pct: '%', completion: '%', cancellation: '%', acceptance: '%', rating: '★' };
/* And never the word the label already said. The unit exists to disambiguate a
   bare number, so "Bookings (bookings)" disambiguates nothing — and at 1440px
   the longer one clipped to "Bookings a working day (b…", an ellipsis earned
   by a word the row had already used. Both appeared the moment the trips row
   was renamed from "Trips completed" to what it actually counts. */
const unitFor = (m) => {
  const l = String(m.label || '').toLowerCase();
  const u = m.unit || Object.entries(METRIC_UNIT).find(([k]) => l.includes(k))?.[1] || '';
  return u && l.includes(String(u).toLowerCase()) ? '' : u;
};

/* THIS DRIVER BESIDE THE FLEET, AS A TABLE (driver-overview 8). Eight bars said
   "96th" and a line under each said it again with the median. A reader wants
   three things on one line: his figure, the middle driver's, and how many
   drivers he is ahead of. The bar stays, in ink and grey on a tie, because a
   tie is not a rank: colour here has never meant good or bad. */
const AHEAD = { completion: 'Better than', cancel: 'Better than' };
function compareTable(host, metrics) {
  host.innerHTML = '';
  const figOf = (m, v) => { const u = unitFor(m); return u === 'AED' ? money(v) : `${fmt(v, 1)}${u === '%' ? '%' : u ? ` ${u}` : ''}`; };
  host.append(tableFrom(metrics.map((m) => ({ ...m, _sn: standingNote(m) })), [
    { label: 'Measure', key: 'label', render: (m) => esc(m.key === 'revenue' ? `${T.GROSS_REVENUE}, trips with a fare` : m.label) },
    { label: 'This driver', key: 'value', num: true, render: (m) => `<b>${esc(figOf(m, m.value))}</b>` },
    { label: 'Fleet median', key: 'median', num: true, render: (m) => esc(figOf(m, m.median)) },
    { label: 'Beside the other drivers', key: 'percentile', num: true, render: (m) => {
      const p = Math.max(0, Math.min(100, m.percentile));
      const sn = m._sn;
      const fill = sn.tied ? '--grey' : '--ink';
      const why = sn.tied ? `${fmt(m.tied)} of the ${fmt(m.population)} compared hold this same value, so the place is a tie and not a rank.`
        : m.key === 'cancel' ? `${p}% of the drivers compared cancel more often.` : `${p}% of the drivers compared are below this.`;
      return `<span class="cmp-c" title="${esc(why)}"><span class="cmp-t"><i style="width:${p}%;background:var(${fill})"></i></span>`
        + `<span>${sn.tied ? 'tied' : `${AHEAD[m.key] || 'More than'} ${p}%`}</span></span>`;
    } },
  ], { compact: true, cards: true, cardLead: 'label' }));
}


/* ── first trip of each day, plotted as a clock ───────────────────────────
   The mockup's "first login" scatter. Consistency is the signal: a tight band
   is a driver on a shift, a scattered column is someone working ad hoc. */
function startScatter(host, days) {
  host.innerHTML = '';
  /* A PATTERN NOBODY MEASURED, PLOTTED ON THE TAB THE PAGE OPENS ON.
     ═══════════════════════════════════════════════════════════════════════
     The filter was `Number.isFinite(+d.first_hour)`. `+null` is 0 and
     Number.isFinite(0) is true, so every day carrying NO first trip passed it
     and was plotted at midnight.

     MEASURED on production for e3cd308b2b5f48e19877b924b48bbb9d over
     2026-09-01..09-16: /api/driver/daily returns 13 rows, trips 0 and
     first_hour null on all 13. All 13 passed this guard. The Overview tab drew
     thirteen dots along the 00:00 line, computed a quartile band from thirteen
     zeros, and captioned it "the middle half of start times (00:00–00:00). Each
     dot is one working day" — under a DAYS WORKED tile reading 0. Every tooltip
     read "first trip 00:00 · 0 trips".

     That is worse than a zero in a money column: a zero is one wrong figure,
     and this is a fabricated shift pattern for a man who did not work. It is
     the same Number(null) === 0 trap ui.js:moneyParts already documents by
     name; this is that trap landed.

     Null-tested BEFORE the coercion, and the two absences are told apart
     underneath: a driver with one working day has too little to show a pattern,
     and a driver whose days carry no start time at all has nothing measured. */
  const pts = days.filter((d) => d.first_hour != null && Number.isFinite(+d.first_hour))
    .map((d) => ({ ...d, first_hour: +d.first_hour }));
  if (pts.length < 2) {
    const worked = days.filter((d) => +d.trips > 0).length;
    /* note(), not empty(). charts.js:empty() prints a bold "NOTHING TO SHOW"
       above whatever message it is given, and on a tab where every other panel
       now states its reason as a plain sentence this one read as a different
       and worse failure — the heading is the generic line the rest of the page
       has just stopped printing. The reason is the whole answer. */
    host.append(say(!days.length
      ? 'No booking in these dates, so there is no start time.'
      : !pts.length
        ? (worked
          ? 'No day in these dates records the hour of the first trip, so there is no start time to show.'
          : 'No booking in these dates, so there is no start time.')
        : 'Only one day in these dates records a first trip: one point, not a habit.'));
    return;
  }
  const W = 760, H = 240, P = { l: 46, r: 12, t: 14, b: 26 };
  const xs = pts.map((d) => +new Date(d.day));
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  // Scale to the hours actually used, with at least a 4-hour window: a driver
  // who always starts between 06:20 and 07:10 has a real pattern, and plotting
  // it against a full 24-hour axis flattens that into a single line.
  const hs = pts.map((d) => d.first_hour);
  // Clamp to the clock: a driver whose first trip is at 00:20 must not produce
  // a "-1:00" gridline, and one finishing at 23:50 must not produce "25:00".
  let lo = Math.max(0, Math.floor(Math.min(...hs) - 0.6));
  let hi = Math.min(24, Math.ceil(Math.max(...hs) + 0.6));
  if (hi - lo < 4) {
    const mid = (hi + lo) / 2;
    lo = Math.max(0, Math.min(20, mid - 2));
    hi = Math.min(24, lo + 4);
  }
  const X = (t) => P.l + ((+new Date(t) - x0) / Math.max(1, x1 - x0)) * (W - P.l - P.r);
  const Y = (h) => P.t + ((h - lo) / (hi - lo)) * (H - P.t - P.b);
  const step = (hi - lo) <= 6 ? 1 : (hi - lo) <= 12 ? 2 : 4;
  const svg = ['<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img">'];
  for (let h = Math.ceil(lo); h <= hi; h += step) {
    svg.push(`<line x1="${P.l}" x2="${W - P.r}" y1="${Y(h)}" y2="${Y(h)}" stroke="var(--rule)" stroke-width="1"/>`);
    svg.push(`<text x="4" y="${Y(h) + 4}" font-size="10" fill="var(--grey)">${String(h).padStart(2, '0')}:00</text>`);
  }
  // the band containing the middle half of start times — the "usual" shift start
  const sorted = pts.map((d) => d.first_hour).sort((a, b) => a - b);
  const qa = sorted[Math.floor(sorted.length * 0.25)], qb = sorted[Math.floor(sorted.length * 0.75)];
  svg.push(`<rect x="${P.l}" y="${Y(qa)}" width="${W - P.l - P.r}" height="${Math.max(2, Y(qb) - Y(qa))}"
    fill="var(--accent-soft)" data-fade/>`);
  pts.forEach((d, i) => {
    svg.push(`<circle cx="${X(d.day).toFixed(1)}" cy="${Y(d.first_hour).toFixed(1)}" r="4.5"
      fill="var(--s1)" fill-opacity=".78" stroke="var(--surface)" stroke-width="1.2" data-rise
      style="animation-delay:${i * 16}ms"><title>${dayStr(d.day)} · first trip ${hourStr(d.first_hour)} · ${d.trips} trips</title></circle>`);
  });
  svg.push(`<text x="${P.l}" y="${H - 8}" font-size="10" fill="var(--grey)">${dayStr(pts[0].day)}</text>`);
  svg.push(`<text x="${W - P.r}" y="${H - 8}" font-size="10" fill="var(--grey)" text-anchor="end">${dayStr(pts[pts.length - 1].day)}</text>`);
  svg.push('</svg>');
  host.innerHTML = svg.join('');
  /* A median with a wide spread is not a start time (driver-overview 11): a
     driver whose first trip runs from 02:00 to 22:00 read "Typical start
     12:16, ±9.4 h". Three hours between the quarters is where it stops being
     a habit. */
  const words = qb - qa > 3 ? `No regular start time: the first trip ranges from ${hourStr(sorted[0])} to ${hourStr(sorted.at(-1))}.`
    : `Usually starts between ${hourStr(qa)} and ${hourStr(qb)}; the middle day at ${hourStr(sorted[Math.floor(sorted.length / 2)])}.`;
  host.prepend(el('p', 'cap', words));
  host.append(el('p', 'cap', `Each dot is one working day (${countOf(pts.length, 'day')}). The shaded band holds the middle half of them.`));
}

/* ── the day as it was actually spent, one row per day ────────────────────
   This was one solid bar per day from the first trip to the last, captioned
   "the working window". A span is not a working window: eight trips spread
   across 05:19–23:10 drew exactly the same bar as eight done back to back,
   and on this fleet the difference is most of the day. Measured live on six
   drivers for 25 August, the share of the span spent NOT carrying anyone ran
   from 51% to 92% — the single largest fact about how a shift is spent, and
   the old bar hid all of it behind one colour.

   Now the bar is the day itself: each job drawn at its real position, the gaps
   between them left as the track behind. Three states, three colours, stated
   in a legend:

     on job     request → dropoff, solid blue
     waiting    between one dropoff and the next request, amber
     no dropoff a booking whose end time the channel never sent, hatched

   The third exists so that missing data is never quietly rendered as idleness.
   Uber reports a dropoff on most trips and none on the others, and folding
   those into the gaps would invent waiting that nobody can verify. */
/* UNBOOKED JOURNEYS ON THE ACTIVITY BARS (the operator, 2026-10-14:
   "unauthorized trips should show on activity tab and daily pages").
   ───────────────────────────────────────────────────────────────────────
   /api/driver/unauthorized over the same window the bars are drawn from,
   folded into rides by api/public/unbooked.js (the server's own ride rule),
   and marked on each day's 24-hour track at its real time: solid where this
   person is NAMED beside the ride, hollow where they are one of several who
   held the car. The rung is in each mark's title and the counts by rung are
   in the sentence under the bars, because the strengths are different claims
   and a single tally of them is the number that would get quoted (see the
   long note on total_basis in api/unauthorized_routes.js). None of it is
   drawn as the person's trip, and the working behind each ride is on the
   Unauthorized trips tab, linked.

   A failed request says so and claims nothing; a role without ACCUSE is told
   its role does not see this; a day the seat sensor did not watch is said. */
async function unbookedOnBars(barsHost, host, id, prof) {
  host.innerHTML = '<p class="cap dim">Looking for unauthorized trips on the cars this person held…</p>';
  let res;
  try {
    res = await unlessWithheld(qAll('/api/driver/unauthorized', { id }), (e) => ({ withheld: e.message }));
  } catch {
    res = null;
  }
  if (!host.isConnected) return;
  host.innerHTML = '';
  if (res && res.withheld) {
    host.append(el('p', 'cap dim', esc(`Unauthorized trips: not shown to your role. ${res.withheld}`)));
    return;
  }
  if (!readable(res)) {
    host.append(note('The unauthorized trips could not be loaded, so none is marked on these days. That does not mean there are none.', 'warn'));
    return;
  }
  const rides = ridesOf(res);
  const clock = clockOf;
  const pct = (m) => (m / 1440) * 100;
  let marked = 0;
  const unmarkedDays = new Set();
  const drawn = new Set();
  for (const r of rides) {
    const w = rideWords(r, { clock });
    for (const piece of r.pieces) {
      const track = barsHost.querySelector(`.shift[data-day="${piece.day}"] .sh-track`);
      if (!track) { unmarkedDays.add(piece.day); continue; }
      const i = document.createElement('i');
      i.className = r.named ? 'x' : 'xc';
      i.style.left = `${pct(piece.s)}%`;
      i.style.width = `${pct(Math.max(6, piece.e - piece.s))}%`;
      /* A cancelled booking on THIS car inside the journey (or in the ten
         minutes before it) is named in the mark's title. It explains
         nothing — src/reconcile.js matches completed bookings only, rightly:
         a ride nobody took is not the journey — but a reader looking at a
         red bar with a cancellation marker on it should be told what the
         two are, not left to assume the bar IS the cancellation (the
         operator's reading, 2026-11-16). Measured on production: 21 of the
         latest 300 unbooked journeys had a cancelled booking on the same
         car from 45 minutes before to their end. */
      const inside = [...track.querySelectorAll('i.c')].filter((c) => c.dataset.plate === String(r.plate || '')
        && Number(c.dataset.s) <= piece.e && Number(c.dataset.e) >= piece.s - 10).map((c) => c.dataset.what);
      i.title = w.line + (inside.length
        ? ` — on this car during it: ${inside.join('; ')}. A cancelled booking is not a ride, so it does not explain this journey.`
        : '');
      track.append(i);
      drawn.add(i.className);
      marked += 1;
    }
  }
  /* The key names only the marks actually drawn: a legend entry for a form
     nowhere on the chart sends the reader looking for something absent (seen
     on the mock, where every ride fell on a day with no bar). */
  const legendHost = barsHost.querySelector('.lgnd');
  if (legendHost) {
    if (drawn.has('x')) legendHost.insertAdjacentHTML('beforeend', '<span><i class="sw x"></i>unauthorized trip, this person named</span>');
    if (drawn.has('xc')) legendHost.insertAdjacentHTML('beforeend', '<span><i class="sw xc"></i>unauthorized trip, several people held the car</span>');
  }
  const named = rides.filter((r) => r.named);
  const cand = rides.filter((r) => !r.named);
  const mixed = named.filter((r) => r.mixed).length;
  const link = `<a class="lnk" href="${href('driver', addressOf(prof, id), 'unauthorized')}">See each one ↗</a>`;
  /* One line on a time page, and the page that owns the journeys behind the
     link (driver-activity 9: eighty words on inference and seat sensors sat
     here). What it cannot see rides under it, behind the note mark. */
  const p = el('p', 'cap');
  p.dataset.fx = 'keep';
  p.innerHTML = !rides.length ? 'No unauthorized trip names this person, or a car they shared, in these dates.'
    : `Unauthorized trips on the cars this person held: ${[named.length ? `${fmt(named.length)} where they are named` : '',
      cand.length ? `${fmt(cand.length)} where several people held the car` : ''].filter(Boolean).join(', ')}. ${link}`;
  host.append(p);
  host.append(el('p', 'cap', esc([coverageWords(res.coverage),
    rides.length ? 'Each is worked out from the booking record. None is a record of who drove.' : '',
    mixed ? `${countOf(mixed, 'trip')} named by one sensor reading and one of several by the other.` : '',
    unmarkedDays.size ? `${countOf(unmarkedDays.size, 'day')} with one ${unmarkedDays.size === 1 ? 'has' : 'have'} no row above, so ${unmarkedDays.size === 1 ? 'it is' : 'they are'} only in the list.` : '',
    truncationWords(res) || ''].filter(Boolean).join(' '))));
  host.dataset.rides = String(rides.length);
  host.dataset.marked = String(marked);
}

/* WHERE THE CAR SPENT THE NIGHT AFTER EACH DAY (OVN, 2026-11-16).
   The operator asked for the overnight parking "in drivers activity list".
   Each drawn day's row carries one more line, `.sh-n` (drawn by shiftBars,
   in EVERY row, so the rows stay one height from the first paint — the CXA
   fix made them uniform and test/activity_cancellations.test.mjs holds it):
   where the car this person drove LAST that day stood from 00:00 to 05:00
   the next morning, from that car's tracker. The last car is the one on the
   day's latest booking that ran; a day whose only bookings were cancelled
   falls back to the latest booking at all (the person was in that car), and
   a day with no plate on any booking says so. "(car L…)" when they drove
   more than one. One read for all the rows (api/public/overnight.js), not
   awaited: the bars are true without it. */
function overnightOnBars(barsHost, days) {
  const byDay = new Map((days || []).map((d) => [String(d.day).slice(0, 10), d]));
  const drawn = [...barsHost.querySelectorAll('.shift[data-day]')].map((r) => r.dataset.day);
  const perDay = drawn.map((day) => {
    const jobs = (byDay.get(day)?.jobs || []).filter((j) => j.plate);
    const ran = jobs.filter((j) => !cancelOf(j));
    const pool = ran.length ? ran : jobs;
    const lastJob = [...pool].sort((a, b) => a.s - b.s).pop();
    return { day, plate: lastJob?.plate || null, plates: new Set(pool.map((j) => j.plate)).size };
  });
  import('./overnight.js').then((m) => m.activityNights(barsHost, perDay)).catch((e) => {
    barsHost.querySelectorAll('.sh-n[data-state="wait"]').forEach((n) => {
      n.textContent = `Overnight: could not be drawn — ${e?.message || e}`;
      n.classList.add('ent-off');
    });
  });
}

/* WHO ENDED A BOOKING THAT DID NOT RUN, said the way an operator says it
   (the operator, 2026-11-16: "the specific rider cancelled or driver
   cancelled on the activity doesn't show properly … give users better
   information"). /api/driver/shift now names the party from the one
   definition of it, api/cancellation_sql.js; a response from before that (a
   cached copy, an older fixture) still says outcome 'not_completed', and is
   read as "cancelled, not said by whom" rather than as a missing dropoff —
   the false reason this replaces. */
export function cancelOf(j) {
  if (j?.cancel_by) return j.cancel_by;
  return String(j?.outcome || '').trim().toLowerCase() === 'not_completed' ? 'unattributed' : null;
}
export function cancelKind(j) {
  const by = cancelOf(j);
  if (!by) return null;
  if (by === 'rider') return 'cr';
  if (by === 'driver') return j.declined ? 'co' : 'cd';
  return 'cu';
}
export function cancelWord(j) {
  const k = cancelKind(j);
  const st = String(j?.status || '').toLowerCase().replace(/^optional_ride_/, '');
  if (k === 'cr') return st === 'client_did_not_show' ? 'the rider did not show' : 'rider cancelled';
  if (k === 'cd') return 'driver cancelled after accepting';
  if (k === 'co') return st === 'driver_did_not_respond' ? 'offer not answered by the driver' : 'offer declined by the driver';
  if (k === 'cu') return 'cancelled, the platform does not say by whom';
  return null;
}
const CANCEL_LEGEND = {
  cr: 'cancelled by the rider',
  cd: 'cancelled by the driver after accepting',
  co: 'an offer the driver declined or let pass',
  cu: 'cancelled, the platform does not say by whom',
};
/* "15 by the rider, 4 by the driver, 1 not said by whom" — the parts in a
   fixed order, only the ones that happened. */
export function cancelParties(jobs) {
  const n = { cr: 0, cd: 0, co: 0, cu: 0 };
  for (const j of jobs || []) { const k = cancelKind(j); if (k) n[k] += 1; }
  const parts = [];
  if (n.cr) parts.push(`${n.cr} by the rider`);
  if (n.cd) parts.push(`${n.cd} by the driver after accepting`);
  if (n.co) parts.push(`${n.co} ${n.co === 1 ? 'offer' : 'offers'} the driver declined`);
  if (n.cu) parts.push(`${n.cu} not said by whom`);
  return { n, total: n.cr + n.cd + n.co + n.cu, words: parts.join(', ') };
}

function shiftBars(host, days, meta = {}, shiftId = null) {
  host.innerHTML = '';
  const all = (days || []).filter((d) => d.first_min != null);
  /* Twenty-eight bars, because a 24-hour axis in half a page gives each hour
     about eight pixels and a month of them is a smear. The cap is fine; the
     cap being SILENT was not. Since the window predicate was fixed, "this
     month" is 31 days, so this drew 28 of them and totalled 405 h online in
     its caption — directly above a chart totalling 449 h over all 31, and a
     line saying 31 days are held as a stored record. Three numbers for one
     driver's August, none of them wrong, and nothing on the page explaining
     why they differ. `dropped` says so now. */
  const rows = all.slice(-28);
  const dropped = all.length - rows.length;
  if (!rows.length) return empty(host);

  /* A header row, because five numeric columns with no labels is a puzzle.
     It uses the same grid as a shift row so the columns cannot drift apart. */
  const wrap = el('div', 'shifts');
  const hd = el('div', 'shift sh-head');
  hd.innerHTML = '<div class="sh-d"></div><div></div><div class="sh-v">first–last</div>'
    + '<div class="sh-j">on a trip</div><div class="sh-o">online</div>'
    + '<div class="sh-w">gap</div><div class="sh-t">trips</div><div class="sh-n">night after</div>';
  wrap.append(hd);
  const drawnCancel = new Set();
  rows.forEach((d, i) => {
    const pctOf = (m) => (m / 1440) * 100;
    /* Drawn in ascending order of start so a later job paints over an earlier
       overlapping one rather than under it. An overlap is real on this fleet —
       the next rider assigned before the current is dropped — and the count is
       shown rather than the geometry being fudged. */
    const segs = [...d.jobs].sort((a, b) => a.s - b.s).map((j) => {
      /* A cancellation is drawn as what it was — a booking that did not run,
         marked at its request by who ended it — and never as the hatched
         "no dropoff reported", which is a claim about the channel's record
         that is not true of a ride nobody took. Drawn above the unbooked-
         journey marks (z-index in app.css): a cancelled request inside a red
         bar is the single most useful fact about that bar. */
      const ck = cancelKind(j);
      if (ck) {
        drawnCancel.add(ck);
        const spans = j.e != null && j.e > j.s;
        const w = spans ? Math.max(j.e - j.s, 6) : 10;
        const what = cancelWord(j);
        const t = `${hhmm(j.s)}${spans ? `–${hhmm(j.e)}` : ''}${j.platform ? ' · ' + j.platform : ''} · ${what}`
          + (spans ? '. The platform sent an end time, so it counts as time on a trip'
            : '. No ride, so no fare');
        return `<i class="c ${ck}" data-s="${j.s}" data-e="${spans ? j.e : j.s}" data-plate="${esc(j.plate || '')}" `
          + `data-what="${esc(`${hhmm(j.s)}${j.platform ? ' ' + j.platform : ''} booking, ${what}`)}" `
          + `style="left:${pctOf(j.s)}%;width:${pctOf(w)}%;animation-delay:${i * 18}ms" title="${esc(t)}"></i>`;
      }
      const known = j.e != null;
      /* A floor, so a two-minute job is still visible — and a wider one for the
         unknowns, which are a MARKER rather than a duration: drawn at their
         real width they were four pixels of hatching that read as an artifact
         of the track rather than as a booking. */
      const w = known ? Math.max(j.e - j.s, 4) : 14;
      return `<i class="${known ? 'j' : 'u'}" style="left:${pctOf(j.s)}%;width:${pctOf(w)}%;`
        + `animation-delay:${i * 18}ms" title="${esc(hhmm(j.s))}–${known ? esc(hhmm(j.e)) : 'no drop-off time'}`
        + `${j.platform ? ' · ' + esc(j.platform) : ''}"></i>`;
    }).join('');
    /* The span, drawn behind the jobs. What shows through it IS the waiting,
       which is why waiting needs no segments of its own — it is the part of
       the shift nothing else covers. */
    const span = `<i class="w" style="left:${pctOf(d.first_min)}%;`
      + `width:${pctOf(Math.max(4, (d.last_min ?? d.first_min) - d.first_min))}%"></i>`;

    /* ONLINE, drawn between the span and the jobs.
       ─────────────────────────────────────────────────────────────────────
       The waiting band was 81% of this panel and could not tell a driver
       sitting at a rank with the app on from one who logged off and went home.
       One is supply the fleet is paying for and failing to sell.

       Layered the same way waiting already works: what a job does not cover of
       the online band IS the idle-online time, so it needs no arithmetic and
       cannot disagree with the bars above it. It is deliberately NOT clamped
       to first–last: a driver online for two hours before their first job is
       exactly the case worth seeing, and clipping it to the job span would
       hide the only evidence of it. */
    const onlineSegs = (d.online || []).map((o) =>
      `<i class="o" style="left:${pctOf(o.s)}%;width:${pctOf(Math.max(2, o.e - o.s))}%" `
      + `title="online ${esc(hhmm(o.s))}–${esc(hhmm(o.e))}"></i>`).join('');
    const onlineMin = (d.online || []).reduce((a, o) => a + (o.e - o.s), 0);
    /* Idle-online is the online time NOT on a job, and it is the number this
       panel exists to produce. Floored at zero: the two series come from
       different providers' clocks and a job can overhang its own online span
       by a few seconds, which must not render as negative idle time. */
    const idleMin = d.online ? Math.max(0, onlineMin - (d.on_job_min || 0)) : null;

    /* Counted from the jobs themselves, so a response from before the server
       named the party still splits cancellations from missing dropoffs. */
    const dayCx = cancelParties(d.jobs);
    const dayNoEnd = (d.jobs || []).filter((j) => j.e == null && !cancelOf(j)).length;
    /* A row is an address now. The month view could total a day's waiting and
       never say what happened inside it; the day page answers that, and the
       bar for that day is the obvious way in. */
    const dayKeyStr = String(d.day).slice(0, 10);
    const to = shiftId ? href('driver', shiftId, 'day') : null;
    const r = el(to ? 'a' : 'div', `shift${to ? ' clickable' : ''}`);
    r.dataset.day = dayKeyStr;
    if (to) r.href = `${to}${to.includes('?') ? '&' : '?'}on=${encodeURIComponent(dayKeyStr)}`;
    r.innerHTML = `<div class="sh-d">${dayStr(d.day)}</div>
      <div class="sh-track">${span}${onlineSegs}${segs}</div>
      <div class="sh-v num">${hhmm(d.first_min)}–${d.last_min != null ? hhmm(d.last_min) : '—'}</div>
      <div class="sh-j num">${d.on_job_min ? `${fmt(d.on_job_min / 60, 1)}h` : '<span class="dim">—</span>'}</div>
      <div class="sh-o num">${d.online ? `${fmt(onlineMin / 60, 1)}h` : '<span class="dim">—</span>'}</div>
      <div class="sh-w num">${d.wait_min ? `${fmt(d.wait_min / 60, 1)}h` : '<span class="dim">—</span>'}</div>
      <div class="sh-t num">${d.bookings - dayCx.total}${dayCx.total
        ? ` <span class="dim" title="${esc(`${dayCx.total} cancelled: ${dayCx.words}`)}">+${dayCx.total}✕</span>` : ''}</div>
      <div class="sh-n dim" data-state="wait" data-fx="keep">reading\u2026</div>`;
    r.title = `${dayStr(d.day)} · ${d.bookings} bookings`
      + (dayCx.total ? `: ${countOf(d.bookings - dayCx.total, 'trip')} and ${dayCx.total} cancelled (${dayCx.words})` : '')
      + ` · on a trip ${fmt(d.on_job_min / 60, 1)} h`
      + ` · gap between trips ${fmt(d.wait_min / 60, 1)} h`
      + (d.online ? ` · online ${fmt(onlineMin / 60, 1)} h, of which ${fmt(idleMin / 60, 1)} h with no trip` : '')
      + (d.overlaps ? ` · ${d.overlaps} overlapping` : '')
      + (dayNoEnd ? ` · ${dayNoEnd} with no drop-off time` : '');
    wrap.append(r);
  });

  const anyOnline = rows.some((d) => d.online);
  host.append(legend([
    ['j', 'on a trip, request to drop-off'],
    /* Only when there is some. A legend entry for a band that is nowhere on
       the chart is an instruction to go looking for something that is not
       there. */
    ...(anyOnline ? [['o', 'online, no trip']] : []),
    ['w', anyOnline ? 'not online' : 'gap between trips'],
    /* Only the marks drawn: a completed booking with no end, and each kind of
       cancellation that happened in these rows. */
    ...(rows.some((d) => (d.jobs || []).some((j) => j.e == null && !cancelOf(j))) ? [['u', 'no drop-off time']] : []),
    ...['cr', 'cd', 'co', 'cu'].filter((k) => drawnCancel.has(k)).map((k) => [`c ${k}`, CANCEL_LEGEND[k]]),
  ]));
  host.append(wrap);

  const allCx = cancelParties(rows.flatMap((d) => d.jobs || []));
  if (allCx.total) {
    host.append(el('p', 'cap', esc(`${countOf(allCx.total, 'booking')} cancelled: ${allCx.words}. Each is marked where it was requested and is not counted as a trip.`)));
  }
  if (dropped) {
    host.append(el('p', 'cap', esc(`The latest 28 days are drawn. ${countOf(dropped, 'earlier day')} ${plural(dropped, 'is', 'are')} in the table above.`)));
  }
}

/* A legend that uses the SAME classes the bars do, so a colour can never be
   changed in one place and explained in another. */
function legend(items) {
  const l = el('div', 'lgnd');
  l.innerHTML = items.map(([cls, text]) =>
    `<span><i class="sw ${esc(cls)}"></i>${esc(text)}</span>`).join('');
  return l;
}

/* Minutes since Dubai midnight, as a clock. The value is already Dubai-local —
   the API converted it — so this must NOT go through a Date, which would
   reintroduce the viewer's own timezone into the one chart whose entire
   subject is when somebody worked in Dubai. */
function hhmm(min) {
  if (min == null || !Number.isFinite(+min)) return '—';
  const m = Math.max(0, Math.min(1440, Math.round(+min)));
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/* Minutes a job ran, from whichever pair of timestamps the row has.
   duration_s first because it is the provider's own figure where one exists;
   nothing writes it today, but a channel that starts to should win over our
   subtraction. Null rather than zero when the trip has no dropoff: "we do not
   know how long this took" is not "it took no time". */
function tripMinutes(r) {
  if (r.duration_s) return Math.round(r.duration_s / 60);
  if (!r.requested_at || !r.ended_at) return null;
  const ms = Date.parse(r.ended_at) - Date.parse(r.requested_at);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.round(ms / 60000);
}

/* A rating, its direction, and the readings behind it.
   ─────────────────────────────────────────────────────────────────────────
   A rating on its own is a fact nobody can act on. 4.71 tells an operator
   nothing; 4.71 down from 4.86 over five weeks tells them to have a
   conversation, and 4.71 up from 4.55 tells them to have the opposite one with
   the same person. So the tile carries the number, the direction, and the
   readings it is drawn from.

   Three rules the house style already sets and this obeys:

     COLOUR IS NEVER THE ONLY CARRIER. app.css says so where severity chips are
     defined, and it is right: the direction is in the arrow and in the signed
     number before it is in the hue. A reader who cannot see the green still
     reads "up 0.04 over 7 days".

     MOTION IS DECORATION. The line draws and the chip rises because a change
     that appears fully formed is easy to miss on a page of twelve tiles — but
     the whole thing is legible with animation off, and app.css:630 turns it
     off globally for anyone who asks.

     A SINGLE READING IS NOT A FLAT LINE. One point draws no sparkline and says
     "first reading". Flat and unmeasured must not look the same. */
function ratingTrend(k) {
  const v = Number(k.rating);
  if (!Number.isFinite(v)) return null;
  const c = k.rating_change;
  const pts = (k.rating_series || []).filter((r) => Number.isFinite(+r.rating));
  const dir = c == null ? 'flat' : c.change > 0 ? 'up' : c.change < 0 ? 'down' : 'flat';

  /* The sparkline, scaled to the readings and not to 0–5: a rating lives in
     the top few hundredths of its range and drawn against the full scale every
     driver is a straight line at the ceiling. Padded so a flat run sits in the
     middle rather than on an edge. */
  let spark = '';
  if (pts.length >= 2) {
    const W = 180, H = 14, P = 2;
    const ys = pts.map((r) => +r.rating);
    const lo = Math.min(...ys), hi = Math.max(...ys);
    const pad = (hi - lo) < 0.02 ? 0.01 : (hi - lo) * 0.15;
    const y0 = lo - pad, y1 = hi + pad;
    const X = (i) => P + (i / (pts.length - 1)) * (W - P * 2);
    const Y = (y) => H - P - ((y - y0) / Math.max(1e-9, y1 - y0)) * (H - P * 2);
    const d = pts.map((r, i) => `${X(i).toFixed(1)},${Y(+r.rating).toFixed(1)}`).join(' L ');
    const last = pts[pts.length - 1];
    spark = `<svg class="rt-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"`
      + ` aria-label="${esc(`${pts.length} readings, ${(+pts[0].rating).toFixed(2)} to ${(+last.rating).toFixed(2)}`)}">`
      + `<path d="M ${d}" fill="none" stroke="currentColor" stroke-width="1.5"`
      + ` stroke-linecap="round" stroke-linejoin="round" class="rt-line"/>`
      + `<circle class="rt-dot" cx="${X(pts.length - 1).toFixed(1)}" cy="${Y(+last.rating).toFixed(1)}" r="2.1" fill="currentColor"/>`
      + '</svg>';
  }

  const arrow = dir === 'up' ? '\u25b2' : '\u25bc';
  /* No chip where nothing moved: "\u2013 0" beside a rating is a mark nobody can
     read (driver-quality 3). The sentence says it did not change, and why. */
  const chip = c == null || dir === 'flat' ? '' : `<span class="rt-chip rt-${dir}" title="${esc(`${(+c.from).toFixed(2)} on the previous reading, `
      + `${(+c.to).toFixed(2)} now`)}"><span class="rt-g">${arrow}</span> ${signed(c.change, { d: 2 })}</span>`;

  return {
    label: 'Rating',
    /* Two rows, not one line. Value and chip first, the readings beneath as a
       full-width line: a tile is ~200px and a number, a 68px sparkline and a
       chip do not fit across it — the first version clipped the chip at the
       tile's right edge, which is the one part a reader most needs. Stacked,
       the line also gets the full width to say something with. */
    html: `<span class="rt" data-dir="${dir}"><span class="rt-top">`
      /* toFixed, not fmt: a rating is always two decimals. fmt trims a trailing
         zero, so 4.90 rendered as "4.9" beside 4.83 and the two looked like
         different precisions of the same scale. */
      + `<span class="rt-v" data-count>${v.toFixed(2)}</span>${chip}</span>${spark}</span>`,
    sub: c == null
      ? `${sourceLabel(k.rating_platform)}\u2019s own${k.platform_lifetime_trips ? `, over ${countOf(+k.platform_lifetime_trips, 'trip')}` : ''} \u00b7 one reading so far, so no change to show`
      /* The delta is real — it is the difference between two figures the
         platform published, and on the driver in this defect both readings are
         4.97 — but "over 7 days" left out the fact that makes a nought delta
         readable: the platform's own rated-trip counter did not move between
         the two readings, so nothing happened that could have shifted it.

         NOT "no trip of theirs": `over_trips` is the difference between the
         platform's lifetime trip counts on the two rating rows
         (api/driver_routes.js), which is the population the RATING is taken
         over and not this person's work. MEASURED on production for
         68e368e3ff76a73626e0720e, who did 96 trips in this window: Uber's
         counter reads 792 on all five readings, so over_trips is 0 while the
         fleet recorded 96 bookings across three channels. The sentence names
         the counter, because that is the thing that did not move. A measured 0
         is stated; a missing over_trips is not. */
      : `${sourceLabel(k.rating_platform)}\u2019s own \u00b7 ${dir === 'flat' ? 'no change' : dir} over ${countOf(c.over_days, 'day')}`
        + (c.over_trips ? ` and ${countOf(+c.over_trips, 'trip')}` : c.over_trips === 0 ? `; ${sourceLabel(k.rating_platform)} counted no new rated trip in them` : ''),
    tone: v >= 4.8 ? 'good' : v >= 4.5 ? 'warn' : 'critical',
  };
}

/* ── online vs on-trip, one chart ─────────────────────────────────────────
   Two areas on the same axis: total hours logged in, and the part of that with
   a passenger aboard. The gap between them is the idle time being paid for. */
function dualSeries(host, days) {
  host.innerHTML = '';
  const W = 760, H = 230, P = { l: 34, r: 10, t: 14, b: 24 };
  const max = Math.max(1, ...days.map((d) => +d.hours_online || 0));
  const X = (i) => P.l + (i / Math.max(1, days.length - 1)) * (W - P.l - P.r);
  const Y = (v) => H - P.b - (v / max) * (H - P.t - P.b);
  const area = (key) => {
    const top = days.map((d, i) => `${X(i).toFixed(1)},${Y(+d[key] || 0).toFixed(1)}`).join(' L ');
    return `M ${X(0).toFixed(1)},${(H - P.b).toFixed(1)} L ${top} L ${X(days.length - 1).toFixed(1)},${(H - P.b).toFixed(1)} Z`;
  };
  const line = (key) => 'M ' + days.map((d, i) => `${X(i).toFixed(1)},${Y(+d[key] || 0).toFixed(1)}`).join(' L ');
  const svg = [`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img">`];
  for (let g = 0; g <= 4; g++) {
    const v = (max / 4) * g;
    svg.push(`<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--rule)" stroke-width="1"/>`);
    svg.push(`<text x="2" y="${Y(v) + 4}" font-size="10" fill="var(--grey)">${v.toFixed(0)}h</text>`);
  }
  svg.push(`<path d="${area('hours_online')}" fill="var(--s1)" fill-opacity=".16" data-fade/>`);
  svg.push(`<path d="${line('hours_online')}" fill="none" stroke="var(--s1)" stroke-width="2" data-draw/>`);
  svg.push(`<path d="${area('hours_on_job')}" fill="var(--s3)" fill-opacity=".26" data-fade/>`);
  svg.push(`<path d="${line('hours_on_job')}" fill="none" stroke="var(--s3)" stroke-width="2" data-draw/>`);
  days.forEach((d, i) => {
    svg.push(`<circle cx="${X(i).toFixed(1)}" cy="${Y(+d.hours_online || 0).toFixed(1)}" r="7" fill="transparent">` +
      `<title>${dayStr(d.day)} · ${fmt(d.hours_online, 1)} h online, ${fmt(d.hours_on_job, 1)} h on a trip</title></circle>`);
  });
  svg.push('</svg>');
  host.innerHTML = svg.join('');
  const online = days.reduce((a, d) => a + (+d.hours_online || 0), 0);
  const onTrip = days.reduce((a, d) => a + (+d.hours_on_job || 0), 0);
  /* "On a trip" is request to drop-off, so it holds the drive to the rider and
     the wait for them: no platform sends a pickup time. */
  host.append(el('div', 'legend', `
    <span><i style="background:var(--s1)"></i>online, ${fmt(online, 1)} h</span>
    <span><i style="background:var(--s3)"></i>on a trip, request to drop-off, ${fmt(onTrip, 1)} h</span>`));
}

/* ── identity header, shown above every tab ──────────────────────────────── */
/* A licence date shared by most of the roster is what this source writes when
   the field was never filled in — 77 people carry licence number 123456 and
   the same expiry. Counted as an expiry it accuses them of driving illegally,
   which is what the directory toolbar and this pill both did while the
   compliance page, running the same check, reported `expired: 0`. Two halves
   of one product disagreeing about whether 77 people can legally drive.

   Recognised from the row where the endpoint says so, and from the tell-tale
   placeholder licence number until it does, so this reads correctly both
   before and after the server grows the field. */
const isPlaceholderLicence = (c) => !!(c.licence_placeholder
  || (c.placeholder_date && String(c.licence_expires || '').slice(0, 10) === String(c.placeholder_date).slice(0, 10))
  || /^0*123456$/.test(String(c.licence_no || '')));

/* ── IS THIS PERSON ONLINE RIGHT NOW ──────────────────────────────────────
   The operator's question, from a FleetHub screenshot: a driver Uber reports
   as online for five hours, reading as nothing here. The status was arriving
   every two minutes all along and being discarded — sql/schema_v70.sql carries
   the measurement — and this is where it surfaces, at the top of the page
   about that person.

   Three things on the strip and all three are needed. WHAT the status is;
   WHEN the provider says it changed, because "online" without "since 06:14" is
   not actionable; and when the FEED last answered, because a status read off a
   dead feed looks exactly like a live one and is a claim about the past. */
/* A link from the live strip to TODAY's day page (2026-10-13): a driver
   online all morning had no way in, because the Activity tab draws only the
   days the stored record holds and today's online hours with no booking yet
   were on none of them. Dubai's calendar. */
function todayLink(box, id, st) {
  if (!id || !(st?.today?.online_minutes || st?.status === 'online' || st?.status === 'ontrip')) return;
  const today = dubaiDay();
  const a = el('a', 'lstat-day', 'today, minute by minute →');
  /* href's own query: it already carries the shell's period. */
  a.href = href('driver', id, 'day', { on: today });
  box.append(a);
}
function statusStrip(st, id = null) {
  const box = el('div', 'lstat');
  /* `!st.status` as well as `st.absent`, and not only because the endpoint now
     always sets one alongside the other. The last rung of the word ladder
     below is "Offline", so ANY future shape that reaches it without a status
     prints a confident claim about a driver nobody has measured — the failure
     found on production the hour this shipped, when 66 of 158 rows came back
     with a row present and no status. Two guards for one fact, deliberately:
     this is the branch where being wrong is silent. */
  if (!st || st.absent || !st.status) {
    box.classList.add('off');
    box.innerHTML = `<span class="lstat-dot"></span><b>No live status</b>`;
    box.append(el('span', 'lstat-why', st?.absent
      || 'Uber is the only channel that reports one to this fleet.'));
    /* Even with no status of their own, the day may hold events — and if it
       does, saying nothing about them would be its own small lie. */
    if (st?.today?.online_minutes) {
      const h = Math.floor(st.today.online_minutes / 60), m = st.today.online_minutes % 60;
      box.append(el('span', 'lstat-sum',
        `${h}h ${String(m).padStart(2, '0')}m online earlier today`));
    }
    todayLink(box, id, st);
    return box;
  }
  const tone = st.stale ? 'stale' : st.status === 'ontrip' ? 'ontrip'
    : st.status === 'online' ? 'on' : 'off';
  box.classList.add(tone);
  const word = st.status === 'ontrip' ? 'On a trip'
    : st.status === 'online' ? 'Online' : 'Offline';
  box.innerHTML = `<span class="lstat-dot"></span><b>${esc(word)}</b>`;
  /* SINCE, not AT. The provider gives the instant the status changed, so the
     honest phrasing is a duration with the clock time behind it. */
  if (st.status_at) {
    box.append(el('span', 'lstat-since', `since ${timeStr(st.status_at)}`));
  }
  const t = st.today || {};
  if (t.online_minutes) {
    const h = Math.floor(t.online_minutes / 60), m = t.online_minutes % 60;
    /* "online today" only where the record covers today. Where it starts
       part-way through, the same page was carrying this figure beside the
       availability feed's larger one for the same driver and the same day,
       both unqualified — so the shorter one has to say what it is measured
       over, or it reads as a contradiction of the longer one. */
    box.append(el('span', 'lstat-sum',
      `${h}h ${String(m).padStart(2, '0')}m online ${t.partial ? `since ${t.online_since_local || 'the feed began'}` : 'today'}`
      + (t.on_trip_minutes ? ` · ${Math.round(t.on_trip_minutes / 60 * 10) / 10}h on trips` : '')
      + (t.online_since_local && !t.partial ? ` · from ${t.online_since_local}` : '')));
    if (t.partial_why) box.append(el('span', 'lstat-why', t.partial_why));
  } else if (t.absent) {
    box.append(el('span', 'lstat-why', t.absent));
  }
  /* The staleness sentence is never optional when it applies: this is the one
     line that stops a reader acting on a status the feed stopped confirming. */
  if (st.stale && st.stale_why) box.append(el('span', 'lstat-why', st.stale_why));
  todayLink(box, id, st);
  return box;
}

/* THE WHOLE-PERSON FIGURES, DERIVED IN EXACTLY ONE PLACE.
   ──────────────────────────────────────────────────────────────────────────
   /api/driver/profile answers with TWO spans — `span` is the window on the
   toolbar and `accounts[].trips` is everything on record — and three things now
   read the second one: the identity card, the empty-window banner under the tab
   bar, and the Earnings tab's coverage fraction. They were about to be three
   copies of the same four lines.

   That matters here more than it usually would. The banner's whole content is
   "this person has 1,203 trips and none of them is in this window"; if it
   derived `lastEver` differently from the card six inches above it, the page
   would print two different dates for the same person's last trip and the
   reader would have no way to tell which one to believe. One derivation is the
   only way the card and the banner cannot disagree.

   `accounts` is deliberately the MAX of three lists, not the length of one: a
   driver with a Bolt account and no Bolt trip has an entry in `platforms` and
   none in `accounts`, and the card has printed "ACCOUNTS 0" beside a Bolt pill
   for exactly that reason before. */
/** The address this page should LINK by: the person id where the spine has
 *  placed the account, the provider account id where it has not. Never the
 *  thing to ASK an endpoint about — see renderDriver's header for why the two
 *  are kept apart. */
export { personRecord };
export const addressOf = (prof, accountId) =>
  (prof?.person_id != null ? personAddr(prof.person_id) : accountId);


function identityCard(p) {
  const c = p.compliance?.[0] || {};
  /* The identity documents the API refused to send, and — separately — whether
     this person's record actually HOLDS one. Both facts are needed: the two
     lines below render only when their value is truthy, so a withheld number
     would simply vanish from the card, which is the one thing this product is
     not allowed to do with a value it has. `identity_held` is counted on the
     server before the values are dropped, so "withheld" is printed for a
     person who has papers on file and nothing at all for a person whose
     channel never filed any — the same two states the row rendered before. */
  const idWithheld = new Set(p.identity_withheld || []);
  const idHeld = new Set(p.identity_held || []);
  const idNote = esc(p.identity_withheld_reason || 'withheld from an unauthenticated response');
  const idFact = (col, label) => (idWithheld.has(col)
    ? (idHeld.has(col)
      ? `<span><b>${label}</b> <span class="dim" title="${idNote}">withheld</span></span>`
      : '')
    : (c[col] ? `<span><b>${label}</b> ${esc(c[col])}</span>` : ''));
  const wrap = el('div', 'idcard');
  /* WHAT HR FILES FOR THIS PERSON — the operator's decision, 2026-09-23: this
     page shows the Emirates ID number, the UAE driving licence number and the
     licence expiry, HR's date first. /api/driver/profile is the only route
     that returns the two numbers (api/redact.js, HR_NUMBERS_SERVED). Where HR
     supplies a number, the compliance record's "withheld" line for the same
     document is not printed beside it: two lines about one document, one
     saying withheld and one showing it, read as a contradiction. */
  const hr = p.hr || null;
  const L = p.licence || null;
  const hrLeads = L && L.source === 'hr';
  const lic = hrLeads ? L.days_left : c.licence_days_left;
  const placeholder = !hrLeads && isPlaceholderLicence(c);
  const licTone = placeholder ? null : lic == null ? null : lic < 0 ? 'bad' : lic < 30 ? 'warn' : 'ok';
  /* Accounts, counted from the accounts the profile RETURNS. It was the length
     of `p.accounts`, which is derived from trip rows — so a Bolt driver who
     plainly has an account and has taken no trip read "ACCOUNTS 0" on their
     own page, beside a Bolt pill. */
  const accN = (p.accounts || []).length;
  const idN = (p.ids || []).length;
  const platN = (p.platforms || []).length;
  const accounts = Math.max(accN, idN, platN);

  /* Two spans on one card, and they were being read as one.
     ───────────────────────────────────────────────────────────────────────
     /api/driver/profile answers with BOTH: `span` is the selected window and
     `accounts[].trips` is everything on record. Measured on one driver:

       days=7    span.trips    54    first_trip 2026-08-19
       days=30   span.trips   266    first_trip 2026-07-27
       days=365  span.trips  3280    first_trip 2025-08-27
       accounts[0].trips      3295   first_trip 2025-08-24   (unmoved)

     The card printed span.first_trip under the heading "First seen" — so a
     driver who has been on Uber since August 2025 was introduced as first seen
     in July 2026, and moving the range selector changed the date they were
     hired. On the page that identifies a person, that is the wrong fact under
     the right word.

     So the two are separated and both are drawn. First and last trip come from
     the ACCOUNT record, which does not move; trips, days worked and cars held
     are the window's, and say so. Every tab below is a slice of this person,
     and none of those slices meant anything without the whole to divide by. */
  const { evTrips, firstEver, lastEver } = personRecord(p);

  /* WHO THIS PAGE IS, AND WHICH RECORDS IT FOLDS.
     ═══════════════════════════════════════════════════════════════════════
     Until now this card named a person and listed the CHANNELS they work on,
     and the page itself was addressed by one of their provider account ids —
     `#driver/64686123-8389-4a9e-82f1-0287e936239b`. So the one identity that
     does not move (the person id, which driver_ledger already keys money on)
     appeared nowhere on the page about that person, and the one that does
     move was the address in the reader's bookmark.

     Measured on production 2026-09-21: 810 platform accounts over ~349
     people. Which account represents somebody is decided by the spine and
     changes when a merge is reviewed or undone; a reader looking at this card
     had no way to see that the page they were on folds three records, which
     three, or under which id to file the person in a message to somebody
     else. Both facts go here, in the card that already exists, rather than in
     a second card beside it saying a different half of the same thing.

     THE ABSENCE IS A SENTENCE, NOT A BLANK. An account the spine has not
     placed renders exactly the page it always did — it has trips, money and a
     licence that expires — and says which of the three not-placed states it
     is in, in the server's own words (see api/driver_routes.js, which is
     where the distinction is known). A card that simply omitted the line
     would leave a reader unable to tell an unreviewed account from a failed
     read from a register that has never been built. */
  const pid = p.person_id ?? null;
  const pAccounts = p.person_accounts || [];
  /* A UUID is 36 characters and three of them would wrap the header onto four
     lines. The whole id is on the pill's title, and the pill is a label rather
     than a thing to copy — the address bar carries the id worth copying. */
  const shortId = (x) => (String(x || '').length > 14 ? `${String(x).slice(0, 8)}…` : String(x || ''));
  /* chanChip, not pill: each account names its channel, so under the page
     contract it carries that channel's swatch (ui.js chanChip). The old skin
     keeps the pill it drew — 'plat' only on the account the address named. */
  const accountPills = pAccounts.map((a) => chanChip(a.platform, {
    label: `${sourceLabel(a.platform)} ${shortId(a.ext_id)}`,
    tone: a.asked ? 'plat' : null,
    title: `${sourceLabel(a.platform)} account ${a.ext_id}`
    + (a.display_name ? ` — filed as ${a.display_name}` : '')
    + (a.basis ? ` · joined to this person by ${a.basis}` : '')
    + (a.asked ? ' · this is the account the address named' : '') })).join('');

  wrap.innerHTML = `
    ${avatar(p.name, c.picture_url, '', c.photo_absent_reason)}
    <div class="idmeta">
      <h2>${esc(p.name || 'Unnamed driver')}</h2>
      <div class="idsub">
        ${(p.platforms || []).map((x) => chanChip(x)).join('')}
        ${p.span?.fleet_id ? pill(p.span.fleet_id, 'plat') : ''}
        ${c.state ? pill(c.state, c.state === 'active' ? 'ok' : 'warn') : ''}
        ${placeholder
    ? '<span class="pill" title="This source writes 2026-01-01 with licence number 123456 when the field was never filled in. It is a gap in the record, not an expiry.">licence date not filled in</span>'
    : lic != null ? pill(`licence ${lic < 0 ? `expired ${Math.abs(lic)}d ago` : `${lic}d left`}${hrLeads ? ' · HR' : ''}`, licTone,
      hrLeads ? 'HR’s roster date — it leads wherever HR has one' : null) : ''}
        ${hrLeads && L.disagree && L.platform ? pill(`${sourceLabel(L.platform.platform)} says ${dateStr(L.platform.expires)}`, 'warn',
    `HR files ${L.expires}; ${sourceLabel(L.platform.platform)} files ${L.platform.expires}. HR’s date is the one counted — the other is kept here, not dropped.`) : ''}
      </div>
      <div class="idfacts">
        ${c.phone ? `<span><b>Phone</b> <a class="lnk" href="tel:${esc(dialable(c.phone))}">${esc(dialable(c.phone))}</a></span>` : ''}
        ${c.email ? `<span><b>Email</b> <a class="lnk" href="mailto:${esc(c.email)}">${esc(c.email)}</a></span>` : ''}
        ${hr?.emirates_id ? `<span data-hr="emirates_id"><b>Emirates ID</b> <span class="mono">${esc(hr.emirates_id)}</span><span class="dim" title="${esc(hr.source)}"> HR</span></span>` : idFact('emirates_id', 'Emirates ID')}
        ${hr?.licence_no ? `<span data-hr="licence_no"><b>Licence</b> <span class="mono">${esc(hr.licence_no)}</span><span class="dim" title="${esc(hr.source)}"> HR</span></span>` : idFact('licence_no', 'Licence')}
        ${hr?.licence_expires ? `<span data-hr="licence_expires"><b>Licence expires</b> ${dateStr(hr.licence_expires)}<span class="dim" title="${esc(hr.source)}"> HR</span></span>` : ''}
        ${c.device_brand ? `<span><b>Device</b> ${esc(c.device_brand)} ${esc(c.device_model || '')}</span>` : ''}
        <span><b>First booking</b> ${dateStr(firstEver)}</span>
        <span><b>Last booking</b> ${lastEver ? `${dateStr(lastEver)} ${timeStr(lastEver)}` : '\u2014'}</span>
        ${evTrips ? `<span><b>Bookings we hold</b> ${fmt(evTrips)}${p.platform_lifetime_trips
    ? ` \u00b7 ${esc(sourceLabel(p.rating_platform || 'uber'))}\u2019s own lifetime count: ${fmt(p.platform_lifetime_trips)}` : ''}</span>` : ''}
        ${p.span?.trips != null ? `<span><b>In these dates</b> ${countOf(p.span.trips, 'booking')}${
  p.span.days_worked != null ? ` over ${countOf(p.span.days_worked, 'day')}` : ''}${
  p.span.vehicles ? ` in ${countOf(p.span.vehicles, 'car')}` : ''}</span>` : ''}
        <span><b>Accounts</b> ${fmt(accounts)}${accN !== accounts
    ? `<span class="dim" title="${accN} of them have taken a booking we hold"> \u00b7 ${accN} with bookings</span>` : ''}</span>
        ${pid != null
    ? `<span><b>Driver ID</b> <span class="mono" title="The address of this page. It is the person, not one platform account, so it stays the same when accounts are joined.">p${esc(String(pid))}</span></span>`
    : '<span><b>Driver ID</b> <span class="dim">not placed on a person yet</span></span>'}
        ${p.rating != null ? `<span><b>Rating</b> ${Number(p.rating).toFixed(2)}<span class="dim" title="${
  esc(sourceLabel(p.rating_platform))}'s own rating, read ${p.rating_at ? dateStr(p.rating_at) : 'daily'}"> ${
  esc(sourceLabel(p.rating_platform))}</span></span>` : ''}
      </div>
      ${accountPills ? `<div class="idsub">${accountPills}</div>` : ''}
      ${pid != null && !pAccounts.length
    ? '<p class="cap">This person holds no platform account, so there is no work to measure. '
      + 'Money can still be recorded for them.</p>' : ''}
      ${pid == null && p.person_absent_reason
    ? `<p class="cap">${esc(p.person_absent_reason)}</p>` : ''}
      ${(() => { const no = standingLines(p).filter((l) => l.yes === false);
    return no.length ? `<div class="idsub">${no.map((l) => pill(`${l.label.replace('Can take work on', 'Cannot take work on')}`, 'bad', l.short)).join('')}</div>` : ''; })()}
    </div>`;
  return wrap;
}

/* ── tab: overview ───────────────────────────────────────────────────────── */
/* WHAT IS LEFT TO CHARGE WITH, on the overview (driver-overview 9).
   Two different things, and one name covered both: a driver on the company's
   PowerDrive wallet has a LIMIT left, which is the company's money; one with a
   wallet of his own has a BALANCE. The tile said "Charging wallet" for either. */
function chargingLine(c, prof, to) {
  const link = (v) => `<a class="lnk" href="${esc(to)}" title="the charges behind it, on the Money tab">${esc(v)}</a>`;
  const na = (why, label = 'Charging credit left') => ({ label, na: why });
  if (prof?.person_id == null) return na('this account is not placed on a person, and a PowerDrive wallet is linked to a person');
  if (!c || c._err) return na(`PowerDrive could not be read here${c?._err ? `: ${c._err.message}` : ''}`);
  if (c.why) return na(c.why.replace(/\.$/, ''));
  const ws = c.wallets || [];
  const fleet = ws.filter((w) => w.using_fleet_wallet);
  const left = fleet.filter((w) => w.fleet_limit_available != null);
  const own = ws.filter((w) => !w.using_fleet_wallet && w.balance != null);
  const when = c.synced_at ? `PowerDrive, read ${dtStr(c.synced_at)}` : 'as PowerDrive holds it';
  if (fleet.length) {
    return left.length
      ? { label: 'Charging credit left', html: link(money(left.reduce((a, w) => a + w.fleet_limit_available, 0))), note: `of the company\u2019s limit \u00b7 ${when}` }
      : na('on the company\u2019s wallet, and PowerDrive states no limit left');
  }
  if (!own.length) return na('the linked PowerDrive account carries no wallet of its own', 'Charging wallet balance');
  const bal = own.reduce((a, w) => a + w.balance, 0);
  return { label: 'Charging wallet balance', html: link(money(bal)), note: bal < 0 ? `below zero: owing PowerDrive for charging done \u00b7 ${when}` : when };
}


/* SUMMARY: what this driver did and brought in, in these dates.
   ─────────────────────────────────────────────────────────────────────────
   In statement order: the work, the money it brought in, the cash still with
   him, then how that compares and when he works. The old page had fifteen
   tiles: the same amount as Net earnings and as Fares, a "Bank deposit" that
   was a subtraction no bank had seen, and "Trips" over every booking including
   the cancelled ones (the UI audit, driver-overview 2, 3, 7). Money comes from
   the one statement (drivermoney.js), Trips are completed trips, and what is
   not measured is in one band at the end. */
async function tabOverview(root, id, prof) {
  const AKB = glanceBand(root, whenOf(prof));
  loading(AKB.vHost);
  const g1 = el('div', 'grid g23'); root.append(g1);
  const stand = panel('Compared with the fleet', 'The middle driver of the same dates beside this one', 'driver-compare'); g1.append(stand.panel);
  const now = panel('Status', 'As of the last reading of each', 'driver-status'); g1.append(now.panel);
  const vol = panel('Trips per day', null, 'driver-trips-day'); root.append(vol.panel);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const start = panel('When the day starts', 'First trip of each working day'); g2.append(start.panel);
  const hm = panel('Which days and hours they work', 'By the hour each trip was requested'); g2.append(hm.panel);
  const veh = panel('Cars they have held', 'All dates, newest first'); root.append(veh.panel);
  const absHost = el('div'); root.append(absHost);
  [stand.body, now.body, veh.body, start.body, hm.body, vol.body].forEach(loading);

  const pdP = prof?.person_id != null
    ? qAll('/api/charging/driver', { person: prof.person_id }).catch((e) => ({ _err: e })) : Promise.resolve(null);
  const [D, st, daily, hmap, pd] = await Promise.all([
    readDriverMoney(id, prof), qAll('/api/driver/standing', { id }),
    qAll('/api/driver/daily', { id }), qAll('/api/driver/heatmap', { id }), pdP]);
  const { k, M, worked, bookingsN } = D;
  const F = M.figs;

  /* 00. The verdict is the page's answer; its figure is not a tile again. */
  AKB.vHost.innerHTML = '';
  const done = k.outcome_n ? +k.completed : null;
  verdict(AKB.vHost, !worked
    ? { claim: `No booking in ${windowLabel().toLowerCase()}`, sub: F.cash.v ? `${T.CASH_DRIVER}: ${F.cash.text} (${F.cash.note}).` : null }
    : { claim: `${done == null ? countOf(bookingsN, 'booking') : countOf(done, 'trip')} over ${countOf(+k.days_worked, 'day')}${
      F.net.na ? `, and ${T.NET_REVENUE} is not measured` : ' brought in this Net Revenue'}`,
    figure: F.net.na ? null : F.net.text, unit: F.net.na ? null : T.NET_REVENUE,
    sub: F.net.na ? `${F.net.na.charAt(0).toUpperCase()}${F.net.na.slice(1)}.`
      : `${T.GROSS_REVENUE} ${F.gross.text}, less ${T.PLATFORM_COMMISSION} ${F.commission.na ? 'not measured' : money(Math.abs(F.commission.v))}`
        + `${F.tips.na && F.tolls.na ? '' : `, plus tips ${F.tips.na ? 'not reported' : F.tips.text} and tolls ${F.tolls.na ? 'not reported' : F.tolls.text}`}.` });

  const none = 'no booking in these dates';
  const { shown, absent } = splitAbsent([
    done == null ? { label: 'Trips Completed', na: worked ? 'no platform here says how a booking ended' : none }
      : { label: 'Trips Completed', hero: true, value: fmt(done), who: false, sub: `of ${countOf(bookingsN, 'booking')} \u00b7 ${fmt(k.trips_per_day, 1)} bookings a day worked` },
    moneyTile(F.gross), moneyTile(F.commission),
    moneyTile(F.cash, { to: F.cash.na ? undefined : href('driver', addressOf(prof, id), 'money') }),
    ...unitTiles(k, worked),
    k.completion_pct == null ? { label: 'Completion Rate', na: worked ? 'no platform here says how a booking ended' : none }
      : { label: 'Completion Rate', value: pct(k.completion_pct, 1), sub: `${countOf(+k.not_completed, 'booking')} did not complete \u00b7 target 95%` },
    k.hours_online == null ? { label: OPS.ONLINE_HOURS, na: k.hours_online_absent || 'no platform this driver works on reports when a driver is online' }
      : { label: OPS.ONLINE_HOURS, value: `${fmt(k.hours_online, 1)} h`, sub: `Uber, over ${countOf(+k.hours_days, 'day')} \u00b7 ${fmt(k.hours_on_job, 1)} h on a trip on those days` },
    k.utilisation_pct == null ? { label: OPS.UTILIZATION, na: k.hours_online == null ? (k.hours_online_absent || 'no platform this driver works on reports when a driver is online') : 'it needs both the hours online and the hours on a trip' }
      : { label: OPS.UTILIZATION, value: pct(k.utilisation_pct), sub: 'hours on a trip, of the hours online' },
  ]);
  if (shown.length) glance(AKB.tilesHost, shown);

  /* Compared with the fleet. */
  stand.body.innerHTML = '';
  const metrics = st.metrics || [];
  if (metrics.length) {
    compareTable(stand.body, metrics);
    stand.body.append(el('p', 'cap', `Beside ${countOf(st.n_peers || 0, 'driver')} with ${st.peer_floor ? fmt(st.peer_floor) : 'five'} or more bookings in these dates.`));
    if (metrics.some((m) => m.key === 'revenue')) {
      stand.body.append(el('p', 'cap', `${T.GROSS_REVENUE} ranks only trips with a fare. ${FARES_LATER}, so a driver whose fares all come at once can rank higher than the work.`));
    }
  } else {
    const n = st.trips_in_window ?? k.trips;
    stand.body.append(say(n
      ? `${countOf(n, 'booking')} in these dates: too few to compare. A driver is compared from ${st.peer_floor ? fmt(st.peer_floor) : 'five'} bookings up.`
      : 'No booking in these dates, so there is nothing to compare.'));
  }

  /* Status: each fact with the day it was read. */
  now.body.innerHTML = '';
  const { evTrips } = personRecord(prof);
  const rt = ratingTrend(k);
  now.body.append(statement([
    ...standingLines(prof),
    rt ? { label: rt.label, html: rt.html, note: rt.sub } : { label: 'Rating', na: 'no platform has sent a rating for this driver' },
    chargingLine(pd, prof, href('driver', addressOf(prof, id), 'money')),
    { label: 'Trips on record, all dates', value: evTrips ? fmt(evTrips) : '0', note: k.platform_lifetime_trips
      ? `${sourceLabel(k.rating_platform || 'uber')}\u2019s own count is ${fmt(k.platform_lifetime_trips)}, from before FleetMirror too` : 'cancelled bookings included' },
  ]));

  /* Trips per day: completed and not completed, one bar. */
  vol.body.innerHTML = '';
  const rows = (daily || []).filter((d) => +d.trips > 0);
  if (!rows.length) vol.body.append(say(worked ? 'No day of these dates carries a trip that can be placed on it.' : 'No booking in these dates, so there is no bar to draw.'));
  else {
    const parts = rows.map((d) => ({ label: dayStr(d.day), done: d.outcome_n ? +d.completed || 0 : 0, off: +d.cancelled || 0,
      unsaid: Math.max(0, +d.trips - (d.outcome_n ? (+d.completed || 0) + (+d.cancelled || 0) : 0)) }));
    const some = (key) => parts.some((d) => d[key] > 0);
    stackBars(vol.body, parts, { x: 'label', parts: [
      { key: 'done', name: 'Completed', color: '--ink' }, { key: 'off', name: 'Not completed', color: '--ink', hatch: true },
      ...(some('unsaid') ? [{ key: 'unsaid', name: 'Outcome not reported', color: '--grey' }] : [])],
    aria: 'Bookings per day, completed and not completed' });
    vol.body.insertAdjacentHTML('beforeend', legendHtml([['lg-ink', 'Completed'], ['lg-hatch', 'Not completed'], some('unsaid') ? ['lg-grey', 'Outcome not reported'] : null]));
  }

  startScatter(start.body, daily);
  hm.body.innerHTML = '';
  if ((hmap || []).length) heatmap(hm.body, hmap);
  else hm.body.append(say(worked ? 'No trip of these dates carries a time, so there is no pattern to draw. This is a gap in the feeds, not a driver who did not work.' : 'No booking in these dates, so there is no pattern to draw.'));

  /* Cars held. Sorted here: the server returns them by days held, and nothing
     on screen said so (a car last held in June sat above the one held today). */
  veh.body.innerHTML = '';
  const heldRows = [...(prof.vehicles || [])].sort((a, b) => String(b.last_day || '').localeCompare(String(a.last_day || '')));
  if (!heldRows.length) veh.body.append(say('No booking of this driver names a car, so no car can be placed here. That is not the same as a driver who never had one.'));
  else {
    const all = foldRowsNote(heldRows, 8);
    veh.body.append(tableFrom(heldRows.slice(0, 8), [
      { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Last held', key: 'last_day', render: (r) => dateStr(r.last_day) },
      { label: 'Main driver', key: 'ever_primary', render: (r) => (r.ever_primary ? 'Yes, on some day' : 'No') },
      { label: 'Days', key: 'days', num: true },
      { label: 'Bookings', key: 'trips', num: true },
      { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km) },
    ], { compact: true, sortable: true, sortId: 'held', defaultSort: { key: 'last_day', dir: 'desc' } }));
    if (all) veh.body.append(el('p', 'cap', all));
  }

  notMeasured(absHost, [...absent, ...nothingWithheld(prof),
    { label: 'When the rider got in', why: 'the platforms send when a trip was requested and when it ended, never the pickup itself' }]);
  pageFoot({ colophon: [windowLabel(), prof.person_id != null ? `p${prof.person_id}` : 'account not placed'] }, root);
}
/* The window by name and by its days, from the dates the server answered over
   (driver-overview 10): "This month" alone leaves "Dec to date or 30 days?". */
const whenOf = (prof) => windowNote(prof.window?.from, prof.window?.to);
/* Revenue per Trip and per km, the same two tiles on Overview and Earnings. */
function unitTiles(k, worked) {
  const why = worked ? `no booking in these dates reports a fare. ${FARES_LATER}` : 'no booking in these dates';
  return [
    k.avg_fare == null ? { label: T.REVENUE_PER_TRIP, na: why }
      : { label: T.REVENUE_PER_TRIP, value: money(k.avg_fare, 'AED', 2), sub: `over the ${countOf(+k.priced_trips || 0, 'booking')} with a fare` },
    Number(k.priced_km) > 0 && k.priced_measured_revenue != null
      ? { label: T.REVENUE_PER_KM, value: money(Number(k.priced_measured_revenue) / Number(k.priced_km), 'AED', 2), sub: `${fmt(k.priced_km)} km over the ${countOf(+k.priced_measured_trips || 0, 'trip')} with a fare and a distance` }
      : { label: T.REVENUE_PER_KM, na: k.avg_fare == null ? why : 'no booking reports both a fare and a distance' },
  ];
}
/* CAN THIS DRIVER TAKE WORK, platform by platform (driver-overview 5). Three
   rows of pills answered it: a state, a "papers" pill and a bar, with no date,
   and the reader had to work out which one stopped him. One line a platform
   account now, with the reason and the day it was read. */
function standingLines(prof) {
  const papers = new Map((prof.platform_compliance || []).map((c) => [c.platform, c.status]));
  const barred = new Set(prof.banned_on || []);
  const several = (p) => (prof.standing || []).filter((x) => x.platform === p).length > 1;
  const lines = (prof.standing || []).map((s) => {
    const banned = s.is_banned || barred.has(s.platform);
    barred.delete(s.platform);
    const active = /^active$/i.test(s.state || '');
    const yes = banned ? false : s.can_earn != null ? s.can_earn : s.state ? active : null;
    const doc = s.compliance_status || papers.get(s.platform);
    const why = [banned ? 'barred by the platform' : !active && s.state ? tierLabel(s.state).toLowerCase() : null,
      !yes && s.state_reason ? s.state_reason : null,
      doc && !/active|valid|compliant/i.test(doc) ? `papers: ${tierLabel(String(doc).toLowerCase()).toLowerCase()}` : null,
      s.plate ? `car ${s.plate}` : null, s.observed_at ? `read ${dtStr(s.observed_at)}` : null].filter(Boolean).join(' \u00b7 ');
    return { label: `Can take work on ${sourceLabel(s.platform)}${several(s.platform) && s.fleet_id ? ` (${tierLabel(s.fleet_id)})` : ''}`,
      ...(yes == null ? { na: why || 'the platform does not say' } : { value: yes ? 'Yes' : 'No', note: why }), yes, short: why };
  });
  for (const p of barred) lines.push({ label: `Can take work on ${sourceLabel(p)}`, value: 'No', note: 'barred by the platform', yes: false, short: 'barred by the platform' });
  return lines.length ? lines : [{ label: 'Can take work', na: 'no platform this driver has an account on says' }];
}
const foldRowsNote = (rows, n) => (rows.length > n ? `The ${fmt(n)} most recent of ${fmt(rows.length)} cars.` : '');
/* The identity card shows the papers of whoever may read them. Only a value
   that IS withheld is said to be (driver-overview 1: "None withheld" was
   printed under a card that showed the numbers). */
const nothingWithheld = (prof) => ((prof.identity_withheld || []).length
  ? [{ label: 'Licence and ID numbers', why: prof.identity_withheld_reason || 'withheld for your role' }] : []);



/* ── tab: activity ───────────────────────────────────────────────────────── */
/* WORKING TIME, DAY BY DAY.
   ─────────────────────────────────────────────────────────────────────────
   The tab used to lead with "Waiting between jobs 194.1 h, 83%": the span from
   a day's first request to its last drop-off, less the trips, read by everyone
   as hours idle on the clock (the UI audit, driver-activity 1). It counted
   Online over the last 28 days drawn while the Overview counted the whole
   window (2). So the hours now come from /api/driver/kpis, the reading the
   Overview prints, and the gap is named for what it is, without a percentage.
   Idle Time is only shown where a platform measured the hours online. */
async function tabActivity(root, id, prof) {
  const AKB = glanceBand(root, whenOf(prof));
  loading(AKB.vHost);
  const tbl = panel('Day by day', null, 'driver-days'); root.append(tbl.panel);
  const sh = panel('How each day was spent', 'Trips on a 24-hour line, one row a day', 'driver-ribbon'); root.append(sh.panel);
  const g0 = el('div', 'grid g2'); root.append(g0);
  const hrs = panel('Hours online and on a trip', 'Days with a reading of the hours online'); g0.append(hrs.panel);
  const dist = panel('Distance per day', 'Km of the trips, by the day they were requested'); g0.append(dist.panel);
  const cust = panel('Cars, day by day', null, 'driver-custody'); root.append(cust.panel);
  const absHost = el('div'); root.append(absHost);
  [sh.body, hrs.body, dist.body, tbl.body, cust.body].forEach(loading);

  /* Custody is a permission of its own (page:custody): a role may hold Drivers
     without it, and one refused read inside a Promise.all must not take the
     whole tab with it. */
  const [k, daily, custody, shift, kept] = await Promise.all([
    qAll('/api/driver/kpis', { id }), qAll('/api/driver/daily', { id }),
    unlessWithheld(qAll('/api/driver/custody', { id }), (e) => ({ withheld: e.message, rows: [] })),
    qAll('/api/driver/shift', { id }),
    qAll('/api/driver/days', { id }).catch(() => null)]);

  const days = shift.days || [];
  const drawn = days.filter((d) => d.first_min != null);
  const gap = drawn.reduce((a, d) => a + (d.wait_min || 0), 0) / 60;
  const cx = cancelParties(drawn.flatMap((d) => d.jobs || []));
  const noDrop = drawn.reduce((a, d) => a + (d.jobs || []).filter((j) => j.e == null && !cancelOf(j)).length, 0);
  const worked = +k.trips > 0;
  const none = 'no booking in these dates';
  const w = prof.window || {};
  const inDates = w.from && w.to ? Math.round((Date.parse(`${w.to}T12:00:00Z`) - Date.parse(`${w.from}T12:00:00Z`)) / 864e5) + 1 : 0;
  const onTrip = k.hours_on_job_all_days ?? k.hours_on_job;
  const noOnline = k.hours_online_absent || 'no platform this driver works on reports when a driver is online';
  AKB.vHost.innerHTML = '';
  verdict(AKB.vHost, !worked ? { claim: `No booking in ${windowLabel().toLowerCase()}` }
    : { claim: `${countOf(+k.days_worked, 'day')} worked${onTrip == null ? '' : `, ${fmt(onTrip, 1)} hours of them on a trip`}`,
      sub: k.hours_online == null ? null : `${fmt(k.hours_online, 1)} hours online over ${countOf(+k.hours_days, 'day')} with a reading.` });
  const { shown, absent } = splitAbsent([
    worked ? { label: 'Days worked', hero: true, who: false, value: fmt(k.days_worked), sub: inDates >= k.days_worked ? `of ${countOf(inDates, 'day')}` : 'days with a booking' } : { label: 'Days worked', na: none },
    k.outcome_n ? { label: 'Trips Completed', value: fmt(k.completed), sub: `of ${countOf(+(k.bookings ?? k.trips), 'booking')}${cx.total ? ` \u00b7 ${cx.words}` : ''}` }
      : { label: 'Trips Completed', na: worked ? 'no platform here says how a booking ended' : none },
    onTrip == null ? { label: OPS.HOURS_ON_TRIP, na: worked ? 'no trip carries both a request and a drop-off time' : none }
      : { label: OPS.HOURS_ON_TRIP, value: `${fmt(onTrip, 1)} h`, sub: `request to drop-off${noDrop ? ` \u00b7 ${countOf(noDrop, 'trip')} with no drop-off time left out` : ''}` },
    drawn.length ? { label: 'Gap between trips', value: `${fmt(gap, 1)} h`, sub: 'first to last trip of each day, less the trips. Not time online' }
      : { label: 'Gap between trips', na: worked ? 'no trip carries a start time' : none },
    k.hours_online == null ? { label: OPS.ONLINE_HOURS, na: noOnline }
      : { label: OPS.ONLINE_HOURS, value: `${fmt(k.hours_online, 1)} h`, sub: `Uber, over ${countOf(+k.hours_days, 'day')}` },
    k.hours_online == null || k.hours_idle_online == null ? { label: OPS.IDLE_TIME, na: noOnline }
      : { label: OPS.IDLE_TIME, value: `${fmt(k.hours_idle_online, 1)} h`, sub: 'online with no trip' },
    k.utilisation_pct == null ? { label: OPS.UTILIZATION, na: k.hours_online == null ? noOnline : 'it needs both the hours online and the hours on a trip' }
      : { label: OPS.UTILIZATION, value: pct(k.utilisation_pct), sub: 'hours on a trip, of the hours online' },
  ]);
  if (shown.length) glance(AKB.tilesHost, shown);

  dayTable(tbl.body, daily, worked);

  if (drawn.length) {
    shiftBars(sh.body, days, shift, addressOf(prof, id));
    overnightOnBars(sh.body, days);
  } else {
    sh.body.innerHTML = '';
    sh.body.append(say(worked ? 'No trip of these dates carries a start time, so there is no day to draw.' : 'No booking in these dates, so there is no day to draw.'));
  }
  const unbookedHost = el('div', 'unbooked-note');
  sh.panel.append(unbookedHost);
  unbookedOnBars(sh.body, unbookedHost, id, prof);

  const withHours = (daily || []).filter((d) => d.hours_online != null);
  hrs.body.innerHTML = '';
  if (!withHours.length) hrs.body.append(say(`No reading of the hours online: ${noOnline}.`));
  else {
    dualSeries(hrs.body, withHours);
    const plat = withHours.filter((d) => d.hours_online_basis === 'platform').length;
    if (plat && plat < withHours.length) hrs.body.append(el('p', 'cap', `${countOf(plat, 'day')} from Uber\u2019s daily figure, ${countOf(withHours.length - plat, 'day')} added up from its online periods.`));
    if (withHours.length < daily.length) hrs.body.append(el('p', 'cap', `${countOf(daily.length - withHours.length, 'day')} of these dates have no reading.`));
  }

  dist.body.innerHTML = '';
  const kmDays = (daily || []).filter((d) => d.km != null);
  const workedDays = (daily || []).filter((d) => +d.trips > 0);
  if (!kmDays.length) {
    dist.body.append(say(workedDays.length
      ? `No trip on any of the ${countOf(workedDays.length, 'day')} worked reports a distance. Nobody measured it: that is not zero kilometres.`
      : 'No booking in these dates, so there is no distance.'));
  } else {
    barChart(dist.body, daily.map((d) => ({ label: dayStr(d.day), km: d.km == null ? 0 : +d.km, measured: d.km != null, worked: +d.trips > 0 })),
      { x: 'label', y: 'km', colorFor: (d) => (d.measured ? '--ink' : d.worked ? '--surface-3' : '--surface-2'), valueFmt: (v) => `${fmt(v)} km` });
    const dark = workedDays.filter((d) => d.km == null).length;
    dist.body.append(el('p', 'cap', `${countOf(kmDays.length, 'day')} with a distance, ${fmt(kmDays.reduce((a, d) => a + +d.km, 0))} km in all.${dark ? ` ${countOf(dark, 'day')} worked with no distance reported, left empty.` : ''}`));
  }

  drawCustody(cust, custody, workedDays.length);

  notMeasured(absHost, [...absent,
    ...(shift.unknown_end ? [{ label: `Drop-off time of ${countOf(shift.unknown_end, 'booking')}`, why: 'the platform sent no end time, or one hours past any drive the booking could have been. They are hatched above and in neither total' }] : []),
    { label: 'When the rider got in', why: 'the platforms never send the pickup time, so hours on a trip include the drive to the rider' },
    { label: 'Online time older than 31 days', why: `Uber gives 31 days and nothing older.${kept?.online_days ? ` FleetMirror kept ${countOf(kept.online_days, 'day')} of these dates` : ' FleetMirror holds only the days it read in time'}` },
    { label: 'Why a day had no trip', why: 'leave, a blocked account and a car in the garage look the same here' }]);
  pageFoot({ colophon: [windowLabel(), 'working time'] }, root);
}

/* ONE ROW A DAY, with a total (driver-activity 3 and 5). There was a Fares
   column and a Money column beside it with tags like "AED 0.00 \u00b7 1/7": the
   day's share of a week's statement. Gross Revenue is the one money column.
   Where the platform has sent no fare the cell is a dash, and the hover says
   what the statement holds for that day. */
function dayTable(host, daily, worked) {
  host.innerHTML = '';
  const rows = [...(daily || [])].reverse();
  if (!rows.length) { host.append(say(worked ? 'No day of these dates carries a trip that can be placed on it.' : 'No booking in these dates.')); return; }
  const dash = (why) => `<span class="dash" title="${esc(why)}">\u2014</span>`;
  const idle = (r) => !(+r.trips > 0);
  const fareWhy = (r) => {
    const n = r.money_period_days;
    if (idle(r)) return `no trip this day${r.money != null && n > 1 ? `. The platform\u2019s ${n}-day statement puts ${money(r.money)} on it, a share of the whole period` : ''}`;
    return `${FARES_LATER}${r.money != null ? `. ${n > 1 ? `A share of the platform\u2019s ${n}-day statement` : 'The day\u2019s own statement'} puts ${money(r.money)} after commission on it` : ''}`;
  };
  const sum = (key) => { const v = rows.filter((r) => r[key] != null); return v.length ? v.reduce((a, r) => a + +r[key], 0) : null; };
  const has = (f) => rows.some(f);
  const off = (r) => (r.outcome_n ? +r.cancelled || 0 : null);
  const cars = (r) => String(r.plates || '').split(',').map((x) => x.trim()).filter(Boolean);
  const t = { done: sum('completed'), km: sum('km'), rev: sum('revenue'), on: sum('hours_online'), job: sum('hours_on_job'), off: rows.reduce((a, r) => a + (off(r) || 0), 0) };
  host.append(tableFrom(rows, [
    { label: 'Day', key: 'day', render: (r) => entity('day', String(r.day).slice(0, 10), dayStr(r.day)) },
    { label: 'First\u2013last trip', key: 'first_hour', render: (r) => (r.first_hour == null ? dash(idle(r) ? 'no trip this day' : 'no trip this day carries a time')
      : `${hourStr(r.first_hour)}\u2013${r.last_hour == null ? '?' : hourStr(r.last_hour)}${r.span_h ? ` <span class="dim" title="from the first request to the last drop-off">${fmt(r.span_h, 1)} h</span>` : ''}`) },
    { label: 'Trips Completed', key: 'completed', num: true, render: (r) => (idle(r) ? dash('no booking this day') : r.outcome_n ? fmt(r.completed) : dash(`${countOf(+r.trips, 'booking')}: the platform does not say how they ended`)) },
    ...(t.off ? [{ label: 'Not completed', key: 'cancelled', num: true, render: (r) => (off(r) == null ? dash('no outcome reported') : off(r) ? fmt(off(r)) : '0') }] : []),
    { label: 'Km', key: 'km', num: true, render: (r) => (r.km == null ? dash(idle(r) ? 'no trip this day' : 'no trip this day reports a distance') : fmt(r.km)) },
    { label: T.GROSS_REVENUE, key: 'revenue', num: true, render: (r) => (+r.revenue ? esc(money(r.revenue)) : dash(fareWhy(r))) },
    ...(t.on != null ? [{ label: OPS.ONLINE_HOURS, key: 'hours_online', num: true, render: (r) => (r.hours_online == null ? dash('no reading of the hours online this day') : `${fmt(r.hours_online, 1)} h`) }] : []),
    { label: OPS.HOURS_ON_TRIP, key: 'hours_on_job', num: true, render: (r) => (r.hours_on_job ? `${fmt(r.hours_on_job, 1)} h` : dash(idle(r) ? 'no trip this day' : 'no trip this day carries both a request and a drop-off time')) },
    ...(has((r) => r.plates) ? [{ label: 'Car', key: 'plates', render: (r) => cars(r).map((pl) => entity('vehicle', pl, pl)).join(', ') || dash('no booking this day names a car') }] : []),
    ...(has((r) => r.temp_max != null || r.precipitation > 0 || r.is_ramadan) ? [{ label: 'Weather and calendar', key: 'temp_max', render: (r) => [r.temp_max != null ? `${Math.round(r.temp_max)}\u00b0C` : null,
      r.precipitation > 0 ? 'rain' : null, r.is_ramadan ? 'Ramadan' : null].filter(Boolean).join(' \u00b7 ') || '' }] : []),
  ], { sortable: true, sortId: 'drvdays', defaultSort: { key: 'day', dir: 'desc' }, foot: {
    day: `Total, ${countOf(rows.filter((r) => !idle(r)).length, 'day')} worked`, completed: t.done == null ? '\u2014' : fmt(t.done), cancelled: fmt(t.off),
    km: t.km == null ? '\u2014' : fmt(t.km), revenue: t.rev == null ? '\u2014' : esc(money(t.rev)), hours_online: t.on == null ? '' : `${fmt(t.on, 1)} h`,
    hours_on_job: t.job == null ? '\u2014' : `${fmt(t.job, 1)} h`, first_hour: '', plates: '', temp_max: '' } }));
  /* A date with no row is a date no feed reached: not a day off. */
  const ds = rows.map((r) => String(r.day).slice(0, 10)).sort();
  const missing = Math.round((Date.parse(`${ds.at(-1)}T12:00:00Z`) - Date.parse(`${ds[0]}T12:00:00Z`)) / 864e5) + 1 - rows.length;
  if (missing > 0) host.append(el('p', 'cap', `${countOf(missing, 'day')} between ${dayStr(ds[0])} and ${dayStr(ds.at(-1))} ${missing === 1 ? 'has' : 'have'} no row: no platform reported anything, so nobody can say whether it was a day off.`));
}

/* Cars, day by day. One car all along is one sentence, not the day table over
   again (driver-activity 8). */
function drawCustody(p, custody, workedDays) {
  p.body.innerHTML = '';
  if (custody?.withheld) { p.body.append(say(custody.withheld, 'warn')); return; }
  const rows = Array.isArray(custody) ? custody : (custody.rows || []);
  const total = Array.isArray(custody) ? null : custody.total;
  if (!rows.length) { p.body.append(say('No booking of these dates places this driver in a car.')); return; }
  const cars = [...new Set(rows.map((r) => r.plate))];
  const more = total && total > rows.length;
  if (cars.length === 1 && !more) {
    const n = new Set(rows.map((r) => String(r.day).slice(0, 10))).size;
    const line = el('p', 'body');
    line.innerHTML = `${entity('vehicle', cars[0], cars[0])} on ${n >= workedDays && workedDays ? `every day worked (${countOf(n, 'day')})` : `${countOf(n, 'day')} of these dates`}. No other car.`;
    p.body.append(line);
    return;
  }
  const shown = rows.slice(0, 60);
  p.body.append(tableFrom(shown, [
    { label: 'Day', key: 'day', render: (r) => entity('day', String(r.day).slice(0, 10), dayStr(r.day)) },
    { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Platform', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) },
    { label: 'Bookings', key: 'trips', num: true },
    { label: 'Km', key: 'km', num: true, render: (r) => (r.km == null ? '\u2014' : fmt(r.km)) },
    { label: 'First', key: 'first_trip_at', render: (r) => timeStr(r.first_trip_at) },
    { label: 'Last', key: 'last_trip_at', render: (r) => timeStr(r.last_trip_at) },
    { label: 'Main car that day', key: 'is_primary', render: (r) => (r.is_primary ? 'Yes' : 'No') },
  ], { sortable: true, sortId: 'custody', defaultSort: { key: 'day', dir: 'desc' } }));
  if (rows.length > shown.length || more) p.body.append(el('p', 'cap', `The ${fmt(shown.length)} most recent of ${fmt(total ?? rows.length)} days with a car.`));
}



/* ── tab: territory ──────────────────────────────────────────────────────── */
/* One table for both ends of a trip (FIX-STATUS PLC). A row the ladder could
   not place is named by its REASON, never "(unparsed)"; a placed row whose
   trips did not all come from the address says so on hover, and the caption
   under the table says how every trip in the window was placed — the words
   come from the API, which has them from src/place_resolve.js, so one wording
   serves every surface. `end` is 'pickup' or 'dropoff'. */
function areaTable(body, rows, placement, end) {
  const word = end === 'dropoff' ? 'drop-off' : 'pickup';
  const basisTip = (r) => Object.entries(r.by_basis || {})
    .map(([b, n]) => `${fmt(n)} ${(placement?.by_basis || []).find((x) => x.basis === b)?.label || b}`).join(' · ');
  body.append(tableFrom(rows.slice(0, 12), [
    { label: 'Area', key: 'area',
      render: (r) => (r.unplaced ? `<span class="ent-off">${esc(r.label || 'Not placed')}</span>`
        : r.by_basis && Object.keys(r.by_basis).some((b) => b !== 'address')
          ? `<span title="${esc(basisTip(r))}">${esc(r.area)}</span>` : esc(r.area)) },
    { label: end === 'dropoff' ? 'Drop-offs' : 'Pickups', key: 'n', num: true },
    { label: 'Avg trip', key: 'avg_km', num: true, render: (r) => (r.avg_km ? `${fmt(r.avg_km, 1)} km` : '—') },
    { label: 'Avg fare', key: 'avg_fare', num: true, absent: UBER_FARE,
      render: (r) => (r.avg_fare ? money(r.avg_fare)
        : `<span class="ent-off" title="no ${word} in this area carries a fare — ${UBER_FARE_WHY}">—</span>`) },
  ], { compact: true, sortable: true, sortId: end === 'dropoff' ? 'dropoff-areas' : 'areas', defaultSort: { key: 'n', dir: 'desc' } }));
  if (rows.length > 12) {
    body.append(el('p', 'cap',
      `The 12 busiest of ${countOf(rows.length, 'area')} this driver ${end === 'dropoff' ? 'dropped off' : 'picked up'} in.`));
  }
  const pl = placement;
  if (pl && pl.total) {
    const parts = (pl.by_basis || []).map((b) => `${fmt(b.n)} ${b.label}`)
      .concat((pl.unplaced || []).map((u) => `${fmt(u.n)} not placed: ${u.label}`));
    body.append(el('p', 'cap', `How the ${countOf(pl.total, end === 'dropoff' ? 'completed drop-off' : 'pickup')} were placed: ${esc(parts.join(', '))}.`));
  }
}

/* Minutes as hours and minutes, for a sentence or a tile. */
const durWords = (m) => {
  if (m == null || !Number.isFinite(Number(m))) return '—';
  const v = Math.round(Number(m)); const h = Math.floor(v / 60); const r = v % 60;
  return h ? `${h} h ${String(r).padStart(2, '0')} min` : `${r} min`;
};
/* How each pickup or drop-off was placed, in the reader's words. */
const POINT_BASIS = {
  uber_stage: 'Uber’s own pickup or drop-off moment, placed by the car’s tracker',
  booking: 'the booking’s own coordinates',
  seat: 'the first or last tracker fix with the seat occupied',
  trip_end: 'the booking’s end time, placed by the car’s tracker',
};

async function tabTerritory(root, id) {
  /* WHERE THE TIME WENT (2026-11-24, the operator: "doesn't show where the
     driver spent time or roamed around … complete view for the duration
     selected"). Read from the movement rollup (/api/driver/movement): the day
     page's own reading of each day — the car that was theirs and when, one
     tracker per car — kept per day and summed over the window. */
  const timeP = panel('Where the time went', 'Inside this driver’s own hours in the car, from the tracker — online, waiting, moving, with a passenger');
  root.append(timeP.panel); loading(timeP.body);
  /* THE GRANULAR VIEW (2026-11-24, the operator: "in territory let's focus
     on granular view. we need to see territory where they move around, where
     they park everything"). Full width, because a route needs the room: the
     car's own path inside this driver's hours, every stop with its times and
     what the driver was doing, and the places the stops group into — over
     every day of the window, or one day followed in order. Read from
     /api/driver/movement/track (api/movement_track.js). Under the page
     contract a place the car stood is MEASURED, so it is always a filled mark,
     never the hollow ring SPEC §5 keeps for "not measured". */
  const mapP = panel('Where they move and park', 'The car’s own route and every stop, inside this driver’s hours in it. Choose a day to follow it in order; the layers can be shown together.');
  mapP.panel.classList.add('mapwrap', 'terr-big'); root.append(mapP.panel);
  const dayBar = el('div', 'chips terr-days'); mapP.body.append(dayBar);
  const layerBar = el('div', 'chips terr-layers'); mapP.body.append(layerBar);
  const node = el('div', 'mapnode'); mapP.body.append(node);
  const gP = el('div', 'grid g2'); root.append(gP);
  const parkP = panel('Where they park', 'Stops of ten minutes or more, grouped where they fall within 150 m of each other, longest first'); gP.append(parkP.panel);
  const stopP = panel('Stops', 'Every stop in order for the day chosen above; over all days, the longest'); gP.append(stopP.panel);
  const g1 = el('div', 'grid g2'); root.append(g1);
  const byArea = panel('Time by area', 'Minutes in each area inside this driver’s hours, from the tracker, busiest first'); g1.append(byArea.panel);
  const byDay = panel('Day by day', 'What the tracker saw of each day this driver worked'); g1.append(byDay.panel);
  /* Not "from the address" any more (FIX-STATUS PLC): where the address names
     no area, a name in its text, a plus code, the booking's coordinates or the
     car's own tracker places the pickup. Drop-offs the same way (the
     operator, 2026-11-16: "also show dropoff areas the same way"). */
  const g2 = el('div', 'grid g2'); root.append(g2);
  const areas = panel('Busiest pickup areas', 'From the address the platform recorded, or the car\'s tracker where it named no area'); g2.append(areas.panel);
  const drops = panel('Busiest drop-off areas', 'Completed trips, from the address the platform recorded, or the car\'s tracker where it named no area'); g2.append(drops.panel);
  const dmix = panel('Trip distance mix', 'Short hops or long runs'); root.append(dmix.panel);
  [areas.body, drops.body, dmix.body, byArea.body, byDay.body, parkP.body, stopP.body].forEach(loading);

  const [terr, mix, mv, tk] = await Promise.all([qAll('/api/driver/territory', { id }), qAll('/api/driver/mix', { id }),
    qAll('/api/driver/movement', { id }).catch(() => null), qAll('/api/driver/movement/track', { id }).catch(() => null)]);
  const cov = mv?.coverage || {};
  const tot = mv?.totals || null;

  /* The tiles. A figure the tracker could not see is absent with its reason,
     never a zero; online minutes it did not see are their own tile. */
  timeP.body.innerHTML = '';
  if (!mv) {
    timeP.body.append(note('The movement for this window could not be read from the server, so where the time went cannot be shown. The rest of this page does not depend on it.'));
  } else if (!tot || !tot.days_moving) {
    timeP.body.append(note(cov.absent ? `No movement to show: ${cov.absent}.` : 'No movement to show for this window.'));
  } else {
    const moving = tot.moving_empty_min + tot.moving_seat_unknown_min;
    timeP.body.append(kpiRow([
      { label: 'Online', value: durWords(tot.online_min), sub: `${durWords(tot.ontrip_min)} of it on a job · ${countOf(tot.days, 'day')} worked` },
      { label: 'Waiting online', value: durWords(tot.wait_min), key: 'move-wait',
        sub: 'the car stopped, the driver online and on no job' },
      { label: 'Moving without a passenger', value: durWords(moving),
        sub: tot.moving_seat_unknown_min ? `${durWords(tot.moving_seat_unknown_min)} of it with the seat not reported — never counted as empty`
          : 'the seat reported empty' },
      { label: 'With a passenger', value: durWords(tot.with_passenger_min), sub: `${fmt(tot.km_with_passenger, 1)} km of ${fmt(tot.km, 1)} km driven` },
      { label: 'Parked, not working', value: durWords(tot.parked_offline_min), sub: 'stopped inside their hours in the car with no working status' },
      { label: 'Online, not seen', value: durWords(tot.unseen_online_min), tone: tot.online_min && tot.unseen_online_min / tot.online_min > 0.25 ? 'warn' : null,
        sub: 'online minutes the tracker did not cover — no car on record as theirs, or the tracker quiet' },
    ]));
    const capBits = [`${countOf(tot.days_moving, 'day')} with positions`];
    if (cov.days_not_built) capBits.push(`${countOf(cov.days_not_built, 'day')} of this window not built yet`);
    if (cov.days_before_floor) capBits.push(`${countOf(cov.days_before_floor, 'day')} before ${cov.floor}, when live collection began`);
    if (tot.parked_quiet_min) capBits.push(`${durWords(tot.parked_quiet_min)} of the stops inferred from a parked tracker’s quiet heartbeat`);
    timeP.body.append(el('p', 'cap', esc(`${capBits.join(' · ')}. ${mv.basis || ''}`)));
  }

  /* The map is drawn either way. An empty map of the emirate still tells you
     "we have no positions for this person", which a paragraph in place of the
     map does not — and it keeps the page from reflowing between drivers. */
  {
    const map = await makeMap(node, { zoom: 10 });
    const hhmm = (m) => (m == null ? '—' : `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
    const dayWord = (d) => dayMonth(`${d}T12:00:00Z`, { weekday: true });
    /* What the driver was doing while the car stood, in words and in colour:
       the larger of waiting online, on a job and no working status. */
    const what = (x) => {
      const parts = [['waiting online', x.wait_min || 0], ['on a job', x.ontrip_min || 0], ['parked, not working', x.offline_min || 0]];
      const top = parts.slice().sort((a, b) => b[1] - a[1])[0];
      return { word: top[1] ? top[0] : 'stopped', key: top[0], detail: parts.filter(([, n]) => n).map(([w, n]) => `${w} ${durWords(n)}`).join(' · ') };
    };
    const STILL = { 'waiting online': '--ink', 'on a job': '--s2', 'parked, not working': '--grey', stopped: '--grey' };
    const ROUTE = { passenger: '--ink', empty: '--grey', seat_unknown: '--grey' };
    const days = (tk?.days || []).slice().reverse();
    let chosen = null;      // null = every day of the window
    const on = { routes: true, stops: false, parking: true, points: false, booked: false };
    const groups = { routes: L.layerGroup(), stops: L.layerGroup(), parking: L.layerGroup(), points: L.layerGroup(), booked: L.layerGroup() };
    const pts = { routes: [], stops: [], parking: [], points: [], booked: [] };
    const legend = el('div', 'legend'); const capNote = el('p', 'cap');
    mapP.body.append(legend, capNote);

    /* The booked addresses do not change with the day chosen: the booking
       coordinates are per booking, not per position. */
    const maxB = Math.max(1, ...terr.pickups.map((p) => p.n));
    terr.pickups.forEach((p) => {
      L.circleMarker([p.lat, p.lng], { radius: 4 + 11 * Math.sqrt(p.n / maxB), color: css('--pin-ring'), weight: 1.2,
        fillColor: css('--ink'), fillOpacity: 0.55 }).addTo(groups.booked).bindTooltip(
        `<b>${esc(p.addr || 'pickup')}</b><br>${p.n} pickup${p.n > 1 ? 's' : ''}`
        + `<br>avg ${fmt(p.avg_km, 1)} km${p.avg_fare ? ` · ${money(p.avg_fare)}` : ''}`, { direction: 'top' });
      pts.booked.push([p.lat, p.lng]);
    });
    terr.dropoffs.slice(0, 150).forEach((d) => {
      L.circleMarker([d.lat, d.lng], { radius: 3, color: css('--s3'), weight: 1, fillColor: css('--s3'), fillOpacity: .4 })
        .addTo(groups.booked).bindTooltip(`Drop-off · ${esc(d.addr || '')} (${d.n})`, { direction: 'top' });
    });

    const draw = () => {
      ['routes', 'stops', 'parking', 'points'].forEach((k) => { groups[k].clearLayers(); pts[k] = []; });
      const inDay = (x) => chosen == null || x.day === chosen;
      /* The route: one line per stretch of one state, never across a silence. */
      (tk?.routes || []).filter(inDay).forEach((r) => {
        L.polyline(r.points, { color: css(ROUTE[r.state] || '--grey'), weight: chosen ? 4 : 2.5, opacity: chosen ? 0.9 : 0.5,
          dashArray: r.state === 'seat_unknown' ? '4,4' : null, className: 'terr-route' }).addTo(groups.routes)
          .bindTooltip(`${esc(dayWord(r.day))} ${hhmm(r.s)}–${hhmm(r.e)} · ${r.state === 'passenger' ? 'a passenger aboard'
            : r.state === 'empty' ? 'no passenger' : 'seat not reported'} · ${fmt(r.km, 1)} km`, { sticky: true });
        r.points.forEach((pt) => pts.routes.push(pt));
      });
      /* Every stop, numbered in the day's order when one day is chosen. */
      const dayStops = (tk?.stops || []).filter(inDay);
      const maxS = Math.max(1, ...dayStops.map((x) => x.minutes));
      dayStops.forEach((x, i) => {
        const w = what(x);
        L.circleMarker([x.lat, x.lng], { radius: 4 + 10 * Math.sqrt(x.minutes / maxS), weight: 1.2, color: css('--pin-ring'),
          fillColor: css(STILL[w.key] || '--grey'), fillOpacity: 0.85, className: 'terr-still' }).addTo(groups.stops)
          .bindTooltip(`<b>${chosen ? `Stop ${i + 1} · ` : `${esc(dayWord(x.day))} · `}${esc(x.area || 'Unnamed ground')}</b><br>`
            + `${hhmm(x.s_min)}–${hhmm(x.e_min)} · ${durWords(x.minutes)}${x.inferred ? ' (tracker quiet, inferred)' : ''}`
            + `${w.detail ? `<br>${esc(w.detail)}` : ''}${x.plate ? `<br>${esc(x.plate)}` : ''}`, { direction: 'top' });
        pts.stops.push([x.lat, x.lng]);
      });
      /* The places they park, over the window (one day: that day's spots). */
      const spots = chosen == null ? (tk?.parking || []) : parkingOf(dayStops);
      const maxP = Math.max(1, ...spots.map((x) => x.minutes));
      spots.forEach((x) => {
        const w = what(x);
        L.circleMarker([x.lat, x.lng], { radius: 5 + 13 * Math.sqrt(x.minutes / maxP), weight: x.nights ? 2.5 : 1.2,
          color: css(x.nights ? '--ink' : '--pin-ring'), fillColor: css(STILL[w.key] || '--grey'), fillOpacity: 0.7, className: 'terr-still' })
          .addTo(groups.parking).bindTooltip(`<b>${esc(x.area || 'Unnamed ground')}</b><br>${countOf(x.visits, 'stop')} · ${durWords(x.minutes)} in all`
            + `${x.nights ? ` · ${countOf(x.nights, 'night')}` : ''}<br>${esc(w.detail)}`
            /* "usually" only over a range; one day's spot says its own times. */
            + `${x.usual_from_min != null ? `<br>${chosen ? '' : 'usually '}${hhmm(x.usual_from_min)}–${hhmm(x.usual_to_min)}` : ''}`, { direction: 'top' });
        pts.parking.push([x.lat, x.lng]);
      });
      (mv?.points || []).filter(inDay).forEach((x) => {
        L.circleMarker([x.lat, x.lng], { radius: 4, weight: 1.2, color: css('--pin-ring'),
          fillColor: css(x.kind === 'pickup' ? ('--ink') : '--s3'), fillOpacity: 0.8 })
          .addTo(groups.points).bindTooltip(`<b>${x.kind === 'pickup' ? 'Pickup' : 'Drop-off'}</b> · ${esc(x.day || '')}`
            + `<br>${esc(POINT_BASIS[x.basis] || x.basis)}${x.gap_s != null ? ` (${fmt(x.gap_s)} s away)` : ''}`, { direction: 'top' });
        pts.points.push([x.lat, x.lng]);
      });
      Object.entries(groups).forEach(([k, g]) => (on[k] ? g.addTo(map) : g.remove()));
      const counts = { routes: (tk?.routes || []).filter(inDay).length, stops: pts.stops.length, parking: pts.parking.length,
        points: pts.points.length, booked: terr.pickups.length };
      layerBar.querySelectorAll('button').forEach((b) => {
        b.classList.toggle('on', !!on[b.dataset.layer]);
        const n = b.querySelector('.dim'); if (n) n.textContent = fmt(counts[b.dataset.layer]);
      });
      dayBar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.day || null) === chosen));
      /* Frame what is shown, capped so one street is not rooftops. */
      fitTo(map, Object.keys(on).filter((k) => on[k]).flatMap((k) => pts[k]), { maxZoom: chosen ? 15 : 14 });
      legend.innerHTML = [
        on.routes ? `<span><i style="background:var(${ROUTE.passenger})"></i>route with a passenger</span><span><i style="background:var(${ROUTE.empty})"></i>route without</span><span><i style="background:none;border-top:2px dashed var(--grey);height:0"></i>seat not reported</span>` : '',
        on.stops || on.parking ? `<span><i style="background:var(${STILL['waiting online']});border-radius:50%"></i>waiting online</span><span><i style="background:var(--s2);border-radius:50%"></i>stopped on a job</span><span><i class="terr-still-key" style="background:var(--grey);border-radius:50%"></i>parked, not working</span>` : '',
        on.parking ? '<span>a dark ring: parked overnight</span>' : '',
        on.points ? `<span><i style="background:var(--ink)"></i>pickups</span><span><i style="background:var(--s3)"></i>drop-offs</span>` : '',
      ].join('');
      const day = chosen ? (tk?.days || []).find((x) => x.day === chosen) : null;
      /* Every sentence from what was checked (review, 2026-11-24): a day the
         tracker never saw says the day page's own reason, a day over the read
         limit says so, and only days with a line drawn count as "with a route". */
      const routed = (tk?.days || []).filter((x) => x.pieces > 0);
      const notDrawn = tk?.not_drawn_days || [];
      capNote.textContent = !tk ? 'The routes and stops could not be read from the server; the tables below do not depend on them.'
        : !(tk.days || []).length || (tk.absent && !routed.length && !(tk.stops || []).length) ? `No route or stop to show: ${tk.absent || cov.absent || 'nothing was built for this window'}.`
          : day ? (day.absent ? `${dayWord(day.day)}: nothing to draw — ${day.absent}.`
            : day.not_drawn ? `${dayWord(day.day)}: the route is not drawn over a window this long (more than ${fmt(40000)} positions) — choose a shorter window to see it.`
              : `${dayWord(day.day)}: ${countOf(day.drives, 'drive')} (${fmt(day.km, 1)} km), ${countOf(day.stops, 'stop')} (${durWords(day.stopped_min)} stopped)`
              + `${day.silences ? `, ${countOf(day.silences, 'silence')} in the tracker` : ''}, from ${hhmm(day.first_min)} to ${hhmm(day.last_min)}${day.plates.length ? ` in ${day.plates.join(', ')}` : ''}. ${tk.basis}`)
            : `${countOf(routed.length, 'day')} with a route drawn`
              + `${notDrawn.length ? `; ${countOf(notDrawn.length, 'older day')} not drawn (over ${fmt(40000)} positions — choose a shorter window)` : ''}`
              + `${(tk.days || []).filter((x) => x.absent).length ? `; ${countOf(tk.days.filter((x) => x.absent).length, 'day')} the tracker did not see` : ''}`
              + `${(tk.pre_granular_days || []).length ? `; ${countOf(tk.pre_granular_days.length, 'day')} built before this view, rebuilt by the rollup (today within the hour, older days overnight)` : ''}. ${tk.basis}`;
      renderStops();
    };
    /* One day's spots, grouped the server's way (api/movement_track.js
       parkingSpots), for the day chosen: within 150 m, longest first. */
    function parkingOf(stops) {
      const out = [];
      stops.filter((x) => x.minutes >= 10).slice().sort((a, b) => b.minutes - a.minutes).forEach((x) => {
        const near = out.find((sp) => Math.hypot((sp.lat - x.lat) * 111, (sp.lng - x.lng) * 101) <= 0.15);
        if (near) { near.visits += 1; near.minutes += x.minutes; near.wait_min += x.wait_min || 0; near.ontrip_min += x.ontrip_min || 0; near.offline_min += x.offline_min || 0; }
        else out.push({ lat: x.lat, lng: x.lng, area: x.area, visits: 1, minutes: x.minutes, wait_min: x.wait_min || 0, ontrip_min: x.ontrip_min || 0,
          offline_min: x.offline_min || 0, night_min: 0, usual_from_min: x.s_min, usual_to_min: x.e_min });
        const sp = near || out[out.length - 1];
        sp.night_min += Math.max(0, Math.min(x.e_min, 300) - Math.max(x.s_min, 0));
      });
      /* One day: a night there if its stops cover an hour of 00:00–05:00, as
         the server counts it (api/movement_track.js NIGHT_MIN). */
      return out.map((sp) => ({ ...sp, nights: sp.night_min >= 60 ? 1 : 0 }));
    }
    /* The stops table: the chosen day in order, or the longest over the window. */
    function renderStops() {
      stopP.body.innerHTML = '';
      const all = (tk?.stops || []).filter((x) => chosen == null || x.day === chosen);
      if (!all.length) {
        const d = chosen ? (tk?.days || []).find((x) => x.day === chosen) : null;
        stopP.body.append(note(!tk ? 'The stops could not be read from the server.'
          : d?.absent ? `No stop to list for this day: ${d.absent}.`
            : chosen ? 'The car did not stop for ten minutes or more in this driver’s hours on this day.'
              : !(tk.days || []).length || tk.absent ? `No stop to list: ${tk.absent || cov.absent || 'nothing was built for this window'}.`
                : 'The car did not stop for ten minutes or more in this driver’s hours in this window.'));
        return;
      }
      const rows = chosen ? all : all.slice().sort((a, b) => b.minutes - a.minutes).slice(0, 40);
      stopP.body.append(tableFrom(rows.map((x, i) => ({ ...x, n: i + 1 })), [
        /* The stop's number — the one on its map marker — rides inside the
           time cell as a rank stamped on the row (test/pinned_identity: a
           column that is only a position spends the pinned column on a
           counter, and a number taken from the array renumbers on a sort). */
        ...(chosen ? [] : [{ label: 'Day', key: 'day', render: (x) => esc(dayWord(x.day)) }]),
        { label: 'From–to', key: 's_min', render: (x) => `${chosen ? `<span class="rk">${x.n}</span> ` : ''}${hhmm(x.s_min)}–${hhmm(x.e_min)}` },
        { label: 'For', key: 'minutes', num: true, render: (x) => `${durWords(x.minutes)}${x.inferred ? ' <span class="dim" title="the tracker was quiet; the stop is inferred from two positions at one place">inferred</span>' : ''}` },
        { label: 'Where', key: 'area', render: (x) => (x.area ? esc(x.area) : '<span class="ent-off">Unnamed ground</span>') },
        { label: 'Doing', key: 'wait_min', render: (x) => { const w = what(x); return `<span title="${esc(w.detail)}">${esc(w.word)}</span>`; } },
      ], { compact: true }));
      if (!chosen && all.length > rows.length) stopP.body.append(el('p', 'cap', `The 40 longest of ${fmt(all.length)} stops in this window. Choose a day above to see every stop in order.`));
    }

    const chip = (label, sub, dayKey) => {
      const b = el('button', 'chip', `${esc(label)}${sub ? ` <span class="dim">${esc(sub)}</span>` : ''}`);
      b.type = 'button'; if (dayKey) b.dataset.day = dayKey;
      b.addEventListener('click', () => {
        chosen = dayKey || null;
        /* One day: follow it — route, numbered stops, its pickups. All days:
           the routes faint, and where the stops group. */
        Object.assign(on, chosen ? { stops: true, parking: false, points: true } : { stops: false, parking: true, points: false });
        draw();
      });
      return b;
    };
    if (days.length) {
      dayBar.append(chip('All days', `${days.length}`, null));
      days.slice(0, 31).forEach((d) => dayBar.append(chip(dayWord(d.day), `${fmt(d.km, 0)} km`, d.day)));
    }
    [['routes', 'Routes'], ['stops', 'Stops'], ['parking', 'Parking spots'], ['points', 'Pickups and drop-offs'], ['booked', 'Booked addresses']].forEach(([k, label]) => {
      const b = el('button', 'chip', `${esc(label)} <span class="dim"></span>`);
      b.type = 'button'; b.dataset.layer = k;
      b.addEventListener('click', () => { on[k] = !on[k]; draw(); });
      layerBar.append(b);
    });
    /* With no route and no stop in the window, open on whatever there is. */
    if (!(tk?.routes || []).length && !(tk?.parking || []).length) Object.assign(on, { points: !!(mv?.points || []).length, booked: !(mv?.points || []).length });
    draw();

    /* The denominator the booked layer is drawn over (FIX-STATUS PLC,
       2026-11-16, on production): the pickup table is over EVERY pickup —
       `placement.total` — so a layer of a few clusters beside it must say how
       few of them carry a position. A response from before PLC falls back to
       the table's rows. */
    const areaTrips = Number(terr.placement?.total) || (terr.areas || []).reduce((a, x) => a + (+x.n || 0), 0);
    const plotted = terr.pickups.reduce((a, x) => a + (+x.n || 0), 0);
    if (pts.booked.length && areaTrips > plotted) {
      mapP.body.append(el('p', 'cap',
        `${fmt(plotted)} of ${fmt(areaTrips)} pickups carry coordinates and are on the Booked addresses layer. The other `
        + `${fmt(areaTrips - plotted)} have no booking position — the pickup table is over all of them, placed by their `
        + 'address or the car\'s tracker, so it will name areas the layer does not show. Only hotel, Yango and Bolt-order '
        + 'bookings carry the platform\'s own coordinates; Uber\'s carry none through the API.'));
    }
    /* The map is drawn with nothing on it rather than replaced by a
       paragraph: an empty map of the emirate reads as "nothing to plot",
       and the page keeps its shape between drivers. */
    if (!Object.values(pts).some((x) => x.length)) {
      mapP.body.append(note('Nothing to plot for this driver in this window: the tracker saw no car of theirs '
        + 'in their own hours, and no booking of theirs carries the platform’s own coordinates.'));
    }

    /* Where they park, over the window. */
    parkP.body.innerHTML = '';
    const spots = tk?.parking || [];
    if (!spots.length) {
      parkP.body.append(note(!tk ? 'The stops could not be read from the server.'
        : `No parking spot to list: ${tk.absent || 'the car did not stop for ten minutes or more in this driver’s hours'}.`));
    } else {
      parkP.body.append(tableFrom(spots.slice(0, 20), [
        { label: 'Where', key: 'area', render: (x) => (x.area ? esc(x.area) : '<span class="ent-off">Unnamed ground</span>') },
        { label: 'Stops', key: 'visits', num: true },
        { label: 'Time', key: 'minutes', num: true, render: (x) => durWords(x.minutes) },
        { label: 'Waiting online', key: 'wait_min', num: true, render: (x) => durWords(x.wait_min) },
        { label: 'Parked, not working', key: 'offline_min', num: true, render: (x) => durWords(x.offline_min) },
        { label: 'Nights', key: 'nights', num: true, render: (x) => (x.nights ? fmt(x.nights) : '—') },
        { label: 'Usually', key: 'usual_from_min', render: (x) => (x.usual_from_min != null ? `${hhmm(x.usual_from_min)}–${hhmm(x.usual_to_min)}` : '—') },
      ], { compact: true, sortable: true, sortId: 'park-spots', defaultSort: { key: 'minutes', dir: 'desc' } }));
      if (spots.length > 20) parkP.body.append(el('p', 'cap', `The 20 longest of ${fmt(spots.length)} places this driver stopped.`));
    }
  }

  /* Time by area: where the minutes went, named from the gazetteer. */
  byArea.body.innerHTML = '';
  if (!(mv?.areas || []).length) {
    byArea.body.append(note(cov.absent ? `Nothing to list: ${cov.absent}.` : 'Nothing to list for this window.'));
  } else {
    byArea.body.append(tableFrom(mv.areas.slice(0, 15), [
      { label: 'Area', key: 'area', render: (r) => (r.area ? esc(r.area) : '<span class="ent-off" title="no trip address has ever named this ground">Unnamed ground</span>') },
      { label: 'Waiting online', key: 'wait_min', num: true, render: (r) => durWords(r.wait_min) },
      { label: 'Parked, not working', key: 'parked_offline_min', num: true, render: (r) => durWords(r.parked_offline_min) },
      { label: 'Driving', key: 'moving_empty_min', num: true, render: (r) => durWords(r.moving_empty_min + r.moving_seat_unknown_min + r.with_passenger_min) },
      { label: 'With passenger', key: 'with_passenger_min', num: true, render: (r) => durWords(r.with_passenger_min) },
      { label: 'km', key: 'km', num: true, render: (r) => fmt(r.km, 1) },
    ], { compact: true, sortable: true, sortId: 'move-areas', defaultSort: { key: 'wait_min', dir: 'desc' } }));
    /* The 15 shown are a cut list and must say so (bin/slice-audit.mjs,
       2026-12-25): "Time by area" read as every area the driver was in. */
    if (mv.areas.length > 15) byArea.body.append(el('p', 'cap', `15 of the ${fmt(mv.areas.length)} areas this driver was in; the rest are not listed.`));
  }

  /* Day by day. A day the tracker never saw is said with the day page's own
     reason; today is marked partial. */
  byDay.body.innerHTML = '';
  if (!(mv?.days || []).length) {
    byDay.body.append(note(cov.absent ? `No day to list: ${cov.absent}.` : 'No day to list for this window.'));
  } else {
    byDay.body.append(tableFrom(mv.days.slice().reverse(), [
      { label: 'Day', key: 'day', render: (r) => `<a href="${esc(href('driver', id, 'day', { on: r.day }))}">${esc(r.day)}</a>${r.partial ? ' <span class="dim">so far</span>' : ''}` },
      { label: 'Online', key: 'online_min', num: true, render: (r) => durWords(r.online_min) },
      { label: 'Waiting', key: 'wait_min', num: true, render: (r) => (r.fixes ? durWords(r.wait_min) : '<span class="ent-off">—</span>') },
      { label: 'With passenger', key: 'with_passenger_min', num: true, render: (r) => (r.fixes ? durWords(r.with_passenger_min) : '<span class="ent-off">—</span>') },
      { label: 'km', key: 'km', num: true, render: (r) => (r.fixes ? fmt(r.km, 1) : `<span class="ent-off" title="${esc(r.absent || 'no position in their hours')}">${r.failed ? 'not built' : '—'}</span>`) },
      { label: 'Pickups placed', key: 'pickups_placed', num: true, render: (r) => (r.pickups ? `${fmt(r.pickups_placed)} of ${fmt(r.pickups)}` : '—') },
    ], { compact: true }));
  }

  areas.body.innerHTML = '';
  /* "No data for this range yet" under a heading promising the areas this
     person picks up in. An area list is built from pickup ADDRESSES, so an
     empty one means either no pickup or no address on the pickups there were,
     and those are different facts about different feeds. */
  if (!(terr.areas || []).length) {
    areas.body.append(note(terr.pickups.length
      ? `This driver has ${countOf(terr.pickups.length, 'pickup cluster')} in this window and not one `
        + 'of the pickups behind them carries an address, so there is no area to name. The map beside '
        + 'this has the positions; only the words are missing.'
      : 'No pickup of this driver\'s in this window carries an address, so there is no area to name. '
        + 'Uber records the pickup address; an FMS telematics journey is not a booking and carries '
        + 'no pickup address, so a window with only telematics journeys in it has nothing here.'));
  } else {
    areaTable(areas.body, terr.areas, terr.placement, 'pickup');
  }

  /* The drop-off table is the pickup table's reader over the other end, over
     completed bookings only — a booking nobody rode has no drop-off, and a row
     saying so would be true and tell the reader nothing about where this
     driver ends up. Absent with its reason when there is nothing to name. */
  drops.body.innerHTML = '';
  if (!(terr.dropoff_areas || []).length) {
    drops.body.append(note(terr.dropoff_areas
      ? 'No completed trip of this driver\'s in this window has a drop-off to place — no address, no '
        + 'position, and no tracker fix near the drop-off time — so there is no area to name.'
      : 'The drop-off areas are not in this answer: the server that sent it predates them. Reload once it '
        + 'has been redeployed.'));
  } else {
    areaTable(drops.body, terr.dropoff_areas, terr.dropoff_placement, 'dropoff');
  }

  dmix.body.innerHTML = '';
  /* The distance mix carried an average fare per bucket and the chart threw it
     away — "short hops or long runs" is only half the question, and the other
     half is whether the short ones pay. */
  const dist = (mix.distance || []).map((d) => ({ ...d }));
  if (!dist.length) {
    dmix.body.append(note('No trip of this driver\'s in this window reports a distance, so there is no '
      + 'length to sort them by. A bucket chart of nothing is not a driver who only did short hops — '
      + 'it is a window in which nobody measured how far anything went.'));
  } else {
    hbars(dmix.body, dist, { label: 'label', value: 'n', seq: true, signed: false,
      valueFmt: (v) => `${fmt(v)} trips` });
    if (dist.some((d) => d.avg_fare != null)) {
      dmix.body.append(tableFrom(dist, [
        { label: 'Trip length', key: 'label' },
        { label: 'Trips', key: 'n', num: true },
        { label: 'Avg fare', key: 'avg_fare', num: true, absent: UBER_FARE,
          render: (r) => (r.avg_fare != null ? money(r.avg_fare, 'AED', 2)
            : '<span class="ent-off" title="no trip in this bucket reports a fare">—</span>') },
      ], { compact: true }));
    }
  }
  pageFoot({ colophon: [windowLabel(), `${countOf((terr.pickups || []).length, 'pickup cluster')}`] }, root);
}

/* THE FARE THE PLATFORM DOES REPORT.
   ─────────────────────────────────────────────────────────────────────────
   Uber's trip export carries no fare column, so sum(trip.price) is null for an
   Uber-only driver and this tile read "—" under the sentence "where the
   platform reports fares" — for people who had billed six figures. The
   platform does report them: not per trip, but as the `fare` line of the
   weekly statement, which this page already draws under Earnings.

   Two rules, and the second is the important one.

   1. The trip record wins where it has anything. A hotel driver's fares are
      per-booking facts and this tile has always shown them.

   2. The statement figure is NEVER added to anything, and says so. `fare` is
      the gross the rider was charged; the payout on the tile beside it is what
      reached the fleet out of exactly that money, after the platform's
      commission. They are the same money seen twice, so the tile names the
      figure as the platform's own and the sub-line says it already contains
      the payout rather than sitting beside it. /api/driver/kpis returns it
      under its own key for the same reason — fleetIncome() never sees it. */

/* INCOME STATEMENT: what this driver's work brought in, line by line.
   ─────────────────────────────────────────────────────────────────────────
   Gross Revenue, less the platforms' commission, plus tips and tolls, is Net
   Revenue; then where that Net Revenue is now, as a list that adds up to it.
   The tab used to be twelve tiles, a check line, a donut whose legend printed
   the database's codes and a table with ninety words under it (the UI audit,
   driver-earnings 1-10). Every figure comes from the money statement
   (drivermoney.js), the one the Overview, the Money tab and the Drivers page
   read, so none of them needs a sentence about why it differs. */
async function tabEarnings(root, id, prof) {
  const AKB = glanceBand(root, whenOf(prof));
  loading(AKB.vHost);
  const inc = panel('Income statement', 'From what riders paid to what the fleet keeps', 'earn-income'); root.append(inc.panel);
  const now = panel('Where the Net Revenue is now', 'Each line is a place. Together they are the Net Revenue above', 'earn-now'); root.append(now.panel);
  const line = panel('Gross Revenue by day', null, 'earn-days'); root.append(line.panel);
  const pay = panel('How riders paid', 'Every booking of these dates, by the way it was paid', 'earn-paid'); root.append(pay.panel);
  const where = panel('What the platforms\u2019 own statements say', null, 'earn-where'); root.append(where.panel);
  const comp = panel('What Uber\u2019s pay was made of', 'As Uber itemizes it, for the weeks inside these dates', 'earn-parts'); root.append(comp.panel);
  const per = panel('Payout reports', 'One line for each report a platform sent about this driver', 'earn-periods'); root.append(per.panel);
  const absHost = el('div'); root.append(absHost);
  [inc.body, now.body, line.body, pay.body, where.body, comp.body, per.body].forEach(loading);

  const [e, daily, D, bw] = await Promise.all([
    qAll('/api/driver/earnings', { id }), qAll('/api/driver/daily', { id }), readDriverMoney(id, prof),
    qAll('/api/driver/money-breakdown', { id }).catch((err) => ({ _err: err }))]);
  const { k, mix, S, M, ctx, worked, bookingsN } = D;
  const F = M.figs;

  /* The verdict is Net Revenue; the tiles are the work behind it. */
  AKB.vHost.innerHTML = '';
  const kept = !F.gross.na && !F.net.na && F.gross.v ? (F.net.v / F.gross.v) * 100 : null;
  verdict(AKB.vHost, F.net.na
    ? { claim: worked ? `${T.NET_REVENUE} is not measured for these dates` : 'No booking in these dates', sub: `${F.net.na.charAt(0).toUpperCase()}${F.net.na.slice(1)}.` }
    : { claim: 'What this driver\u2019s trips brought in, after the platforms\u2019 commission', figure: F.net.text, unit: T.NET_REVENUE,
      sub: `Of ${F.gross.text} ${T.GROSS_REVENUE}${kept != null && kept <= 100 ? `, ${pct(kept, 1)} is the fleet\u2019s` : ''}. ${noTripsOn(M.rows) || ''}`.trim() });
  const { shown, absent } = splitAbsent([
    { label: 'Trips Completed', hero: true, who: false, ...(k.outcome_n ? { value: fmt(k.completed), sub: `of ${countOf(bookingsN, 'booking')}${k.days_worked ? ` over ${countOf(+k.days_worked, 'day')}` : ''}` }
      : { na: worked ? 'no platform here says how a booking ended' : 'no booking in these dates' }) },
    ...unitTiles(k, worked),
    e.tip_pct == null ? { label: 'Tips, % of fares', na: F.tips.na || 'Uber has filed no statement for these dates, and the share is worked out from it' }
      : { label: 'Tips, % of fares', value: pct(e.tip_pct, 1), sub: `${money(e.tips)} on Uber\u2019s statements` },
  ]);
  if (shown.length) glance(AKB.tilesHost, shown);
  /* Worked, and no figure anywhere: said once, above everything. */
  if (worked && k.day_money == null && k.statement_fares == null && k.revenue == null && !(e.periods || []).length && !statementCarriesMoney(S, prof, ctx)) {
    root.prepend(note(`${countOf(bookingsN, 'booking')} in these dates and no money on any of them: no fare, no statement and no payout has arrived. Every amount below is missing, not zero.`));
  }

  drawIncome(inc.body, M);
  drawWhere(now.body, M);
  if (M.where && prof?.person_id != null) {
    const p = el('p', 'cap'); p.innerHTML = `<a class="lnk" href="${href('driver', addressOf(prof, id), 'money')}">Cash position, day by day</a>`; now.body.append(p);
  }

  /* Revenue by day. A day worked with no fare is an open outline, not a bar of
     nothing: it is money not reported yet. */
  line.body.innerHTML = '';
  const byDay = new Map((daily || []).map((d) => [String(d.day).slice(0, 10), d]));
  const keys = [...byDay.keys()].sort();
  const series = [];
  if (keys.length) {
    for (let t = Date.parse(`${keys[0]}T12:00:00Z`); t <= Date.parse(`${keys.at(-1)}T12:00:00Z`); t += 864e5) {
      const key = dubaiDay(new Date(t)); const d = byDay.get(key);
      const has = d && d.revenue != null && +d.revenue > 0;
      series.push({ day: key, label: dayStr(`${key}T12:00:00`), v: has ? +d.revenue : 0, nofare: Boolean(d && +d.trips > 0 && !has) });
    }
  }
  const withRev = series.filter((d) => d.v > 0);
  if (!withRev.length) line.body.append(say(worked ? `No booking in these dates reports a fare. ${FARES_LATER}.` : 'No booking in these dates.'));
  else {
    gapBars(line.body, series, { x: 'label', y: 'v', label: T.GROSS_REVENUE, color: '--ink', valueFmt: (v) => money(v), axisFmt: (v) => fmt(v),
      gapKey: 'nofare', gapLabel: 'worked, no fare reported yet', inProgress: false, aria: 'Gross Revenue per day' });
    line.body.insertAdjacentHTML('beforeend', legendHtml([['lg-ink', T.GROSS_REVENUE], series.some((d) => d.nofare) ? ['lg-gap', 'Worked, no fare reported yet'] : null]));
    line.body.append(el('p', 'cap', `${countOf(withRev.length, 'day')} with a fare, ${money(series.reduce((a, d) => a + d.v, 0))} in all. A blank day is a day with no booking.`));
  }

  /* How riders paid, in words (driver-earnings 6). */
  pay.body.innerHTML = '';
  const pays = mix.payment || [];
  const unl = pays.filter((p) => /^unknown$/i.test(String(p.label || '')));
  const P = payLines({ groups: pays.filter((p) => !unl.includes(p)), unlabelled_trips: unl.reduce((a, p) => a + (+p.n || 0), 0),
    unlabelled_revenue: unl.some((p) => p.revenue != null) ? unl.reduce((a, p) => a + (+p.revenue || 0), 0) : null });
  if (!P.rows.length) pay.body.append(say(worked ? 'No booking in these dates records how it was paid.' : 'No booking in these dates, so there is no payment to list.'));
  else {
    pay.body.append(tableFrom(P.rows, [
      { label: 'Paid by', key: 'label', render: (r) => esc(r.label) },
      { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
      { label: 'Share', key: '_s', num: true, sortValue: (r) => r.n, render: (r) => pct((r.n / P.total.n) * 100, 1) },
      { label: T.GROSS_REVENUE, key: 'revenue', num: true, render: (r) => (r.revenue == null ? '<span class="dash" title="no fare is reported on these bookings yet">\u2014</span>' : esc(money(r.revenue))) },
      { label: 'Where the money goes', key: 'where', render: (r) => `<span class="dim">${esc(r.where)}</span>` },
    ], { compact: true, sortable: true, sortId: 'drvpaid', cards: true, cardLead: 'label',
      foot: { label: 'Total', n: fmt(P.total.n), _s: '100%', revenue: P.total.revenue == null ? '\u2014' : esc(money(P.total.revenue)), where: '' } }));
  }

  /* The platforms' own statements: drawn where there is one. */
  if (bw?._err) {
    if (/^404\b/.test(String(bw._err.message || ''))) where.panel.remove();
    else { where.body.innerHTML = ''; where.body.append(say(`The platforms\u2019 statements could not be read: ${bw._err.message || 'no answer'}`, 'bad')); }
  } else if (!hasPlatformStatements(bw)) where.panel.remove();
  else drawPlatformStatements(where.body, bw);

  /* What Uber's pay was made of. A payout report that names its parts and puts
     no amount on any is not a breakdown, and noughts are not one either. */
  const parts = uberLines((e.components || []).filter((c) => c.amount != null));
  if (!parts.lines.length || (e.components || []).every((c) => !Number(c.amount))) {
    comp.panel.remove();
    if (bookingsN && M.rows.some((r) => r.platform === 'uber' && Number(r.riders_paid))) {
      absent.push({ label: 'What Uber\u2019s pay was made of', why: (e.components || []).length
        ? 'Uber\u2019s report for these dates puts no amount on any of its lines' : 'Uber sends the parts once a week has closed, and no week inside these dates has one yet' });
    }
  } else {
    comp.body.innerHTML = '';
    comp.body.append(statement(parts.lines));
    if (parts.unvalued.length) comp.body.append(el('p', 'cap', esc(`Named by Uber with no amount: ${parts.unvalued.join(', ')}.`)));
  }

  drawPeriods(per, e, k, absent);
  notMeasured(absHost, [F.gross, F.commission, F.tips, F.tolls].filter((f) => f.na && M.income === null).map((f) => ({ label: f.label, why: f.na })).concat(absent));
  pageFoot({ colophon: [windowLabel(), 'income statement'] }, root);
}

/* PAYOUT REPORTS, one row a report. "Paid for the period" is the platform's own
   total over its whole period; "In these dates" is the part of it on days
   inside the window that no other report covers, which is the only column that
   may be added up. A report over a period of no work reads "\u2014": the platform
   filed a nought about work that did not happen (driver-earnings 8). */
function drawPeriods(per, e, k, absent) {
  const rows = e.periods || [];
  if (!rows.length) {
    per.panel.remove();
    if (e.statement_days == null || !e.statement_days) absent.push({ label: 'Payout reports', why: 'no platform has sent a payout report covering a day of these dates' });
    return;
  }
  per.body.innerHTML = '';
  const idle = (r) => !Number(r.earnings) && !Number(r.trips);
  const amount = (r, v, why) => (v == null || idle(r) ? `<span class="dash" title="${esc(idle(r) ? 'no work in this period' : why)}">\u2014</span>` : esc(money(v)));
  const counted = rows.filter((r) => r.counted != null);
  const h = (v) => (Number(v) ? `${fmt(v, 1)} h` : '\u2014');
  const has = (key) => rows.some((r) => r[key] != null);
  per.body.append(tableFrom(rows, [
    { label: 'Platform', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) },
    { label: 'Period', key: 'period_start', render: (r) => `${dayStr(r.period_start)} \u2013 ${dateStr(r.period_end)}` },
    { label: 'Days in these dates', key: 'days_used', num: true, render: (r) => (r.days_used == null ? '\u2014' : r.days_used === r.period_days ? String(r.period_days)
      : `<span class="tag warn" title="the other ${countOf(r.period_days - r.days_used, 'day')} fall outside these dates or in another report">${r.days_used} of ${r.period_days}</span>`) },
    { label: 'Trips', key: 'trips', num: true, render: (r) => (r.trips == null ? '\u2014' : fmt(r.trips)) },
    ...(rows.some((r) => Number(r.hours_online)) ? [{ label: OPS.ONLINE_HOURS, key: 'hours_online', num: true, render: (r) => h(r.hours_online) },
      { label: OPS.HOURS_ON_TRIP, key: 'hours_on_trip', num: true, render: (r) => h(r.hours_on_trip) }] : []),
    ...(has('acceptance_rate') ? [{ label: 'Acceptance Rate', key: 'acceptance_rate', num: true, render: (r) => (r.acceptance_rate != null ? pct(r.acceptance_rate * 100) : '\u2014') }] : []),
    { label: 'Paid for the period', key: 'earnings', num: true, render: (r) => amount(r, r.earnings, 'the report names no amount') },
    { label: 'In these dates', key: 'counted', num: true, render: (r) => amount(r, r.counted, 'no day of this report inside these dates carries an amount') },
    ...(has('cash_earnings') ? [{ label: 'Cash already taken', key: 'cash_earnings', num: true, render: (r) => amount(r, r.cash_earnings, 'the report does not split out the cash') }] : []),
    ...(has('rating') ? [{ label: 'Rating', key: 'rating', num: true, render: (r) => (r.rating ? Number(r.rating).toFixed(2) : '\u2014') }] : []),
  ], { sortable: true, sortId: 'periods', cards: true, cardLead: 'period_start', defaultSort: { key: 'period_start', dir: 'desc' },
    foot: rows.length > 1 ? { platform: 'Total', trips: fmt(rows.reduce((a, r) => a + (+r.trips || 0), 0)),
      earnings: '', counted: counted.length ? `<b>${esc(money(counted.reduce((a, r) => a + Number(r.counted), 0)))}</b>` : '\u2014', _s: '' } : null }));
  per.body.append(el('p', 'cap', 'Reports can overlap, so only \u201cIn these dates\u201d is added up. It is what the platform paid after its commission, not the Net Revenue above.'));
  if (e.running_week?.days) {
    per.body.append(el('p', 'cap', esc(`${dayStr(e.running_week.from)} to ${dayStr(e.running_week.to)} are not in Uber\u2019s reports yet: ${e.running_week.why}.`)));
  }
}


/* ── tab: quality ────────────────────────────────────────────────────────── */
async function tabQuality(root, id) {
  /* Under the page contract (plan §4 #driver/quality, restyle only): the six
     tiles as a 00 band, untoned — completion carries its gap to 95% with
     glyph and sign, and the rate per 100 km its gap to the fleet median as a
     delta where LOWER is better; the non-completed bars in the colour of the
     channel each one names; cancellations by day in ink. */
  const AKB = glanceBand(root, whenOf(prof));
  const kpiHost = el('div'); (AKB.tilesHost).append(kpiHost); loading(kpiHost);
  const g = el('div', 'grid g2'); root.append(g);
  const cx = panel('Non-completed trips', 'Who cancelled, and how often'); g.append(cx.panel);
  const ev = panel('Harsh driving', 'From the tracker, on the days this driver held the car'); g.append(ev.panel);
  const line = panel('Cancellations by day', 'One bar per day — hover for the day’s total'); root.append(line.panel);
  [cx.body, ev.body, line.body].forEach(loading);

  const [qy, k] = await Promise.all([qAll('/api/driver/quality', { id }), qAll('/api/driver/kpis', { id })]);
  /* Split, not summed. Main Power Lost is the tracker reporting its own power
     loss, and summed into this total it reads on the tile as something the
     driver did. The server marks each row; ui.js:splitAlerts reads the flag so
     no page keeps a copy of the word list. */
  const harsh = splitAlerts(qy.alerts || []);
  const totalAlerts = harsh.drivingN;

  const Q_TILES = [
    /* A null completion used to paint red. `null >= 95` is false, so every
       driver whose platforms report no outcome at all scored 'critical' — the
       page accused them of a 0% completion rate it had never measured. */
    { label: 'Completion', value: pct(k.completion_pct, 1),
      sub: k.outcome_n
        ? `${fmt(k.completed)} of ${fmt(k.outcome_n)} trips whose platform reports an outcome`
        : 'no platform reported an outcome',
      tone: k.completion_pct == null ? null : k.completion_pct >= 95 ? 'good' : k.completion_pct >= 85 ? 'warn' : 'critical' },
    { label: 'Did not complete', value: pct(k.cancel_pct, 1),
      sub: 'cancelled, rejected, no-show — normalised across platforms',
      tone: k.cancel_pct == null ? null : k.cancel_pct <= 5 ? 'good' : k.cancel_pct <= 12 ? 'warn' : 'critical' },
    { label: 'Acceptance', value: k.acceptance_rate != null ? pct(k.acceptance_rate * 100) : '\u2014',
      sub: k.acceptance_rate != null ? 'platform-reported'
        : 'no channel here publishes an acceptance rate' },
    /* Uber's own rating, and it says whose and when.
       ─────────────────────────────────────────────────────────────────────
       This tile read a column of driver_performance that nothing writes, so it
       has been a dash on every driver since the page was built. Uber answers
       recognitionRating on GetDriver; the collector now asks (src/sources/
       uber_profile.js). A rating is the platform's standing view of a person,
       not a measurement over the window on the toolbar, so the sub-label names
       the platform rather than the dates. */
    ratingTrend(k) || { label: 'Rating', value: '\u2014',
      sub: 'not yet collected for this driver' },
    /* alert_km is this person's custody distance on the days the ALERT FEED
       was up, not their distance over the window. The two differ by every
       kilometre driven while the feed was dark, and putting the window's
       distance under a count of events the feed collected reads as one
       population when it is two. */
    /* A COUNT OF NOUGHT OVER A POPULATION THAT DOES NOT EXIST IS NOT A COUNT.
       ═══════════════════════════════════════════════════════════════════════
       This tile read 0 under the sub "no matched distance" while the tile
       immediately to its right — Per 100 km, the same numerator over a
       denominator — correctly read "not measured". A numerator printing a
       confident nought beside a denominator refusing to print at all, on one
       row.

       Attribution here is a JOIN: alert rows against vehicle_driver_day rows
       for the same plate and day (api/driver_routes.js). With no custody row in
       the window there is nothing on the right of that join, so the count comes
       back 0 for a reason that has nothing to do with how this person drove —
       the panel below this tile says exactly that ("Attribution needs both a
       telematics alert and a custody record for the same day"), and the tile
       above it contradicted it with a digit.

       `telematics_journeys` is the field that separates the two: the endpoint
       sets it to null when plate_days is 0 — no custody row places this driver
       in a car at all — and to a number otherwise. MEASURED on production for
       e3cd308b2b5f48e19877b924b48bbb9d over 2026-09-01..09-16:
       telematics_journeys null, alerts [], alert_km null. Tested with === so an
       older API that omits the field leaves the count exactly as it was: a
       missing field is not a proof of absence. A driver who DID hold a car and
       triggered nothing still reads 0, because that is a measurement. */
    (qy.telematics_journeys === null && !totalAlerts
      ? { label: 'Harsh events', value: '\u2014',
        sub: 'no custody record places this driver in a car on any day of this window, so there was '
          + 'nothing for a tracker alert to be attributed to — this is not a clean record, it is an '
          + 'unmeasured one' }
      : { label: 'Harsh events', value: fmt(totalAlerts),
        sub: !harsh.classified && harsh.total
          ? 'not split from tracker faults — this feed does not mark them'
          : (qy.alert_km ? `over ${fmt(qy.alert_km)} km the feed covered` : 'no matched distance') }),
    /* Against the FLEET, where the fleet figure exists, rather than against a
       hardcoded 5/15 scale. 29.5 per 100 km was painted critical under a
       sub-label reading "comparable across drivers" with nothing on the page
       to compare it to — and on a fleet whose own rate is 30, critical is the
       wrong word for average. Falls back to the constant scale, saying so, so
       this reads correctly before the fleet baseline is returned. */
    (() => {
      /* Through the shared figure, so a measured 0.033 prints "<0.1" rather
         than the "0.0" an unmeasured rate would show, and so the absence
         sentence is the server's — it knows which of its three reasons
         applies and this page cannot. */
      const a = alertRateFigure(qy);
      const v = a.measured ? a.value : null;
      const base = qy.fleet_alerts_per_100km;
      const cov = qy.alert_coverage;
      /* WHICH DAYS, on the tile. Both figures are measured over the days the
         alert feed covered — a rate over 16 of a window's 30 days is a
         different statement from one over all 30, and printed without saying
         so it made a driver appear to improve whenever their window widened
         across the feed's 73-day hole. */
      const over = cov?.basis ? ` · ${cov.basis}` : '';
      /* Not measured, in words. A window the feed was dark for the whole of
         has no rate at all — not a dash the reader has to interpret, and
         certainly not a zero. */
      if (v == null) {
        return { label: 'Per 100 km', value: 'not measured', sub: a.title };
      }
      if (base == null) {
        return { label: 'Per 100 km', value: a.text,
          sub: 'against a fixed 5 / 15 scale — the fleet\'s own rate is not published on this endpoint'
            + over,
          tone: v <= 5 ? 'good' : v <= 15 ? 'warn' : null };
      }
      const ratio = base > 0 ? v / base : null;
      return { label: 'Per 100 km', value: a.text,
        /* The baseline is measured over the same days as the driver — same
           module, same day set — so the comparison is like against like. */
        sub: `fleet median ${fmt(base, 1)}`
          + (ratio ? ` — ${ratio >= 1 ? `${fmt(ratio, 1)}x it` : `${fmt(1 / ratio, 1)}x better`}` : '')
          + over,
        tone: ratio == null ? null : ratio <= 0.7 ? 'good' : ratio <= 1.3 ? null : ratio <= 2 ? 'warn' : 'critical' };
    })(),
  ];
  kpiHost.remove(); qualityGlance(AKB, Q_TILES, k, qy);

  cx.body.innerHTML = '';
  /* Each platform has its own word for the same thing — Bolt reports
     'client_did_not_show' where Uber reports 'rider_canceled' — so the label
     carries the platform. Without it the bars read as five different problems. */
  if (!qy.cancels.length) {
    cx.body.append(note(k.outcome_n
      ? `None of the ${fmt(k.outcome_n)} trips whose platform reported an outcome failed to complete.`
      : 'No platform this driver works on reported how any of these trips ended, so there is nothing to break down.'));
  } else {
    hbars(cx.body, qy.cancels.map((c) => ({
      label: `${c.status.replace(/_/g, ' ')}${c.platform ? ` · ${c.platform}` : ''}`, n: c.n, plat: c.platform,
    })), { label: 'label', value: 'n', signed: false, colorFor: (x) => (x.plat ? sourceToken(x.plat) : '--mk-fill') });
    cx.body.append(el('p', 'cap',
      'Raw provider strings, deliberately — what counts as “did not complete” is decided by the normalised '
      + 'outcome, but the word each platform uses for it is worth seeing.'));
  }

  ev.body.innerHTML = '';
  if (!qy.alerts.length) ev.body.append(note('No harsh-driving events on the vehicles this driver held. Attribution needs both a telematics alert and a custody record for the same day, so a gap in either shows as nothing here.'));
  else {
    ev.body.append(tableFrom(qy.alerts, [
      /* The row says which of the two it is. A table headed by a tab called
         Quality that lists Main Power Lost beside Harsh Braking, unmarked,
         reads as five things this person did — and on a car with a failing
         tracker the biggest row is the one they did not do. */
      { label: 'Event', key: 'alert_type',
        render: (r) => esc(r.alert_type)
          + (r.device === true ? ` ${pill('tracker fault', 'warn')}` : '') },
      { label: 'Count', key: 'n', num: true },
      { label: 'Most recent', key: 'latest', render: (r) => dtStr(r.latest) },
    ]));
    if (harsh.deviceN) {
      ev.body.append(el('p', 'cap',
        `${fmt(harsh.deviceN)} of these ${fmt(harsh.total)} events are the tracker reporting its `
        + 'own power loss rather than anything done at the wheel, so the tile above counts '
        + `${fmt(harsh.drivingN)} and the rate is taken over those.`));
    }
  }

  line.body.innerHTML = '';
  const cd = qy.cancel_daily.filter((d) => d.trips > 0);
  /* THE EMPTY BRANCH ASSERTED A FACT THE REST OF THE PAGE DENIES.
     ═══════════════════════════════════════════════════════════════════════
     The first repair replaced "No cancellations on any of the 0 days this
     driver worked in this window" — awkward, but hedged — with the confident
     "This driver worked no day in this window". It is confident about the
     wrong thing.

     `cd` is cancel_daily filtered to `trips > 0`, and cancel_daily.trips is
     `count(*) FILTER (WHERE outcome IS NOT NULL)` over trip_norm
     (api/driver_routes.js), whose `outcome` is NULL for every platform='fms'
     row and for every row with a NULL status (sql/schema_v18.sql). So
     `cd.length === 0` means NO ROW IN THIS WINDOW CARRIES A NORMALISED
     OUTCOME. It does not mean nobody worked.

     Driven through this file with kpis {trips:84, days_worked:19,
     outcome_n:0} and quality {cancel_daily: []}, the Quality tab printed "This
     driver worked no day in this window ... it is a window with no work in
     it", while the Overview tab of the same profile printed Days worked 19 and
     Trips 84 and the Earnings tab printed Booked revenue AED 12,400. An
     operator screenshotting Quality would circulate a statement that a person
     did not work in a month they were paid for. Not on screen on the current
     production window — all 136 working drivers on 2026-09-01..09-16 have
     cancel_daily rows with trips > 0 — and live the moment a channel files a
     booking with no status, or an FMS journey is attributed to a driver.

     Two causes, two sentences, and the population test is the same one the
     Earnings tab already derives from /api/driver/kpis. */
  const workedQ = (+k.bookings || +k.trips || 0) > 0 || +k.days_worked > 0;
  if (!cd.length && !workedQ) {
    line.body.append(note('This driver worked no day in this window, so there is no day on which they '
      + 'could have cancelled anything. This is not a clean cancellation record — it is a window with '
      + 'no work in it.'));
  } else if (!cd.length) {
    line.body.append(note(
      `This driver worked in this window — ${countOf(k.trips, 'trip')}`
      + (k.days_worked ? ` over ${countOf(k.days_worked, 'day')}` : '')
      + ' — and no day of it carries a trip whose outcome any platform reported, so there is nothing '
      + 'to chart. The telematics feed publishes no outcome at all, and a booking filed without a '
      + 'status carries none either; both leave a day in this window with work on it and no way to '
      + 'say whether anything was cancelled. This is not a clean record — it is an unreported one.'));
  } else if (!cd.some((d) => d.cancelled > 0)) {
    line.body.append(note(`No cancellations on any of the ${countOf(cd.length, 'day')} this driver `
      + 'worked in this window.'));
  } else {
    barChart(line.body, cd.map((d) => ({
      label: `${dayStr(d.day)} · ${d.cancelled} of ${d.trips}`, cancelled: d.cancelled,
    })), { x: 'label', y: 'cancelled', color: '--ink', valueFmt: (v) => fmt(v) });
    const tot = cd.reduce((a, d) => a + d.trips, 0), cx = cd.reduce((a, d) => a + d.cancelled, 0);
    line.body.append(el('p', 'cap', `${cx} cancelled out of ${tot} requested across ${cd.length} working days.`));
  }
  pageFoot({ colophon: [windowLabel(), 'quality'] }, root);
}

/* ── #driver/quality under the page contract ─────────────────────────────── */
/* The tiles the old row drew, untoned, with the two comparisons the plan
   asks for as worded deltas (ruling 4): completion against the house's 95%
   and the alert rate against the fleet median, lower being better. A tile
   that printed "not measured" in the value slot becomes ABSENT with the
   reason it already carried. */
function qualityGlance(AKB, tiles, k, qy) {
  const out = tiles.filter(Boolean).map((t) => {
    if (t.label === 'Completion' && k.completion_pct != null) {
      return { ...t, hero: true, delta: { value: Number(k.completion_pct) - 95, kind: 'gap', of: 'to 95%, the house threshold', unit: 'pts', d: 1 } };
    }
    if (t.label === 'Per 100 km') {
      if (t.value === 'not measured') return { label: t.label, na: t.sub || 'the alert feed did not cover these days' };
      const base = qy.fleet_alerts_per_100km;
      const v = Number(String(t.value).replace(/[^0-9.]/g, ''));
      if (base != null && Number.isFinite(v)) {
        return { ...t, delta: { value: v - Number(base), kind: 'gap', invert: true, d: 1, of: `against the fleet median ${fmt(base, 1)}` } };
      }
    }
    return t;
  });
  glance(AKB.tilesHost, bandTiles(out).tiles);
}

/* ── tab: trips ──────────────────────────────────────────────────────────── */
async function tabTrips(root, id) {
  const p = panel('Trip records',
    'The underlying rows, newest first — every platform this driver appears on, and the '
    + 'journeys on their cars that no platform booked');
  root.append(p.panel); loading(p.body);
  /* A page, not a ceiling. The endpoint returns {rows, total, offset,
     truncated}, so "500 newest" can become "500 of 1,247" and the reader can
     ask for the next 500 instead of being told the rest is unreachable. */
  const PAGE = 500;
  /* THE UNEXPLAINED JOURNEYS ARE FETCHED BESIDE THE BOOKINGS, NOT AFTER THEM.
     ───────────────────────────────────────────────────────────────────────
     Asked for in these words: "on driver's trip page we should also keep
     unauthorized trips". A car's day is one sequence of events and the
     operator's question is what the car did, so the two lists have to be sorted
     together — which means the table cannot be drawn once without the journeys
     and then again with them, or the first paint is an answer that is missing
     the thing the page was opened for.

     The catch is not laziness. The bookings are the SUBJECT of this tab and the
     journeys are an addition to it: if the attribution endpoint is down, a
     driver's trip list must still render, and the toolbar says plainly that the
     other half could not be loaded rather than showing a number that silently
     excludes it. */
  const [res0, unRaw] = await Promise.all([
    qAll('/api/driver/trips', { id, limit: PAGE }),
    qAll('/api/driver/unauthorized', { id }).catch(() => null),
  ]);
  /* A 200 CARRYING THE WRONG BODY IS A FAILURE, NOT AN EMPTY ANSWER.
     ───────────────────────────────────────────────────────────────────────
     `.catch(() => null)` stops a thrown request and nothing else. A bare `[]`
     from a mock's catch-all, or from a proxy or cache that rewrote the body,
     is TRUTHY — so every `!un` branch below went unreached and the page said,
     in three separate places, things it had never measured: the toolbar read
     "500 of 640 bookings loaded · 0 with no booking", and the caption read "No
     journey with no booking against it has this person as one of several
     candidates in this window — every one that touches them is in the list
     above, named." The wording written for exactly this failure ("a failure of
     the request, not a finding about this driver") never fired. */
  const un = unRaw && unRaw.attributed && unRaw.attributed.rows ? unRaw : null;
  /* Minutes computed onto the row rather than in the renderer, and that is
     not a style choice: tableFrom prunes a column whose declared key is blank
     on every row (api/public/ui.js:186), so a Minutes column keyed on
     duration_s is dropped before its renderer ever runs — which is how the
     column disappeared instead of showing the span both timestamps describe.
     Keyed on a real field, it also sorts by duration rather than by end time. */
  const bookings = (res0.rows || []).map((r) => ({ ...r, kind: 'booking', minutes: tripMinutes(r) }));
  let total = res0.total ?? bookings.length;
  /* ONLY THE ATTRIBUTED JOURNEYS ARE INTERLEAVED, AND THAT RESTRAINT IS THE
     WHOLE CARE OF THIS CHANGE.
     ───────────────────────────────────────────────────────────────────────
     /api/driver/unauthorized returns two lists. `attributed` holds the journeys
     the ladder NAMED this person beside — their own Uber trips bracket the
     window, or they are the only person the record shows holding the car that
     day. `also_a_candidate` holds journeys where two or more people held the
     car and nothing separates them.

     The second list must never appear in this person's own trip ledger. A row
     sitting in somebody's list of trips is read as something they did, and on a
     page that mixes them a maybe becomes an accusation the moment anybody
     screenshots it. They are one click away, under their own heading and their
     own count, on the Unauthorized trips tab — and the caption under this table
     says how many there are so the number is never hidden, only kept out of a
     list it would change the meaning of.

     Each field below is mapped onto the column a booking already uses, so ONE
     sort by time interleaves the two. Every mapped field is the same KIND of
     fact as the one it lands in; the two that are not — a place-cell area name
     is not a street address, a distance nobody was charged for is not a fare —
     render through their own branch in the column list and carry the difference
     in the cell, where the reader is, rather than in the key, where nobody
     looks. */
  const unrows = ((un && un.attributed && un.attributed.rows) || []).map((r) => ({
    ...r,
    kind: 'unexplained',
    requested_at: r.started_at,
    minutes: r.duration_min,
    pickup_addr: r.start_place?.area || null,
    dropoff_addr: r.end_place?.area || null,
    /* Left null on purpose, all five. An unexplained journey has no platform,
       no product, no payment type, no provider status and no booking id —
       because no channel booked it, which is the entire definition. Writing a
       placeholder into any of them would make a journey look like a booking in
       precisely the column a reader uses to tell the two apart. */
    platform: null, product: null, payment_type: null, status: null, external_id: null,
  }));
  const rows = bookings.concat(unrows);
  /* What an unpriced trip is nevertheless part of — see api/driver_routes.js.
     Keyed the way each row keys itself, so a lookup either hits or misses and
     never half-matches across platforms on the same date. */
  const dayMoney = new Map();
  const addDays = (r) => (r.days || []).forEach((d) => dayMoney.set(d.platform + '|' + d.day, d));
  addDays(res0);
  /* Whether the Fare column has anything to say beyond a dash — a day that
     reports money, or one that reports why it is withholding it. A day list
     of nothing but nulls is the same absence as no day list at all. */
  const dayMoneyKnown = [...dayMoney.values()]
    .some((d) => d.earnings != null || d.grain_reason);
  p.body.innerHTML = '';
  if (!rows.length) {
    /* Both absences, because they are different facts and one of them is about
       us. "No booking" is measured across every channel; "no unexplained
       journey" is only as good as the seat sensor's coverage, which on this
       fleet is partial by construction — so an empty table must not be allowed
       to read as a clean record on a window nothing watched. */
    const cov = un && un.coverage;
    return empty(p.body, 'No trip on any channel for this driver in this window. Widen the range above '
      + '— this person may simply not have worked in it. '
      + (!un
        ? 'The list of unauthorized trips could not be loaded, so nothing here says whether there '
        + 'were any.'
        : cov && cov.days_with_data === 0
          ? 'No seat-occupancy evidence from CABMAN DT or FMS covers this window either, so this is '
          + 'not a record of no unauthorized trips: no sensor was there that would '
          + `find them. ${cov.note || ''}`
          : 'No journey with no booking against it is attributed to them here either.'));
  }
  const bar = el('div', 'toolbar');
  bar.innerHTML = `<input id="tq" type="search" placeholder="Filter by address, plate, status or product…">
    <span class="cap" id="tn"></span>`;
  p.body.append(bar);
  const host = el('div'); p.body.append(host);
  const cols = [
    /* THE MARKER, AND WHERE IT ENDED UP IS A MEASUREMENT RATHER THAN A TASTE.
       ─────────────────────────────────────────────────────────────────────
       A booking and a journey with no booking against it are different kinds
       of thing, and once the two are sorted together by time nothing else in
       the row says which is which: an unexplained journey has a plate, a clock
       time, a distance and two place names, exactly like a trip. It needs a
       marker that survives a screenshot, a greyscale print and a colour-blind
       reader, so it is `.pill.bad` — 600 weight with a "!" glyph in front of
       the text (api/public/app.css) — and not a tint on the row.

       It went in a column of its own at the left edge first, which is where
       a marker belongs. Measured at 1,440px on a driver who has one: the
       scroller is 1,090px and the table became 1,127, so FARE fell off the
       right edge and drew a sideways-scroll cue — on precisely the drivers
       with an unexplained journey and on no others, which hides a money column
       exactly where somebody came to look at it. Moving the pill into Platform
       cost 39px of that same 37px overflow, for the same reason: both columns
       were narrower than the pill.

       REQUESTED is already 100px wide because it carries "Aug 24 11:45", and
       the pill is about 80. So the marker sits above the timestamp in a cell
       that was already paying for the width, the table is exactly as wide as
       it was before this change, and the marker is still the leftmost thing in
       the row. */
    /* …AND THE FORGONE FIGURE RIDES HERE TOO, for a measured reason.
       ─────────────────────────────────────────────────────────────────────
       It was rendered only in Fare, which is the LAST column of a table that
       already overflows its scroller. Measured in Chromium on a driver with
       one unexplained journey: at 1,440px the table is 1,186px inside a
       1,090px .tscroll and only about 30px of the 111px "AED 55 forgone" span
       fell inside it — the reader saw the literal string "AED" and no number,
       which reads as a figure the page failed to produce rather than as a
       hidden column. At 1,280px none of it was on screen. The unexplained row
       also widens the table by a further 45px (Requested 100→117 for the pill,
       Status 150→170), so the change made the clipping worse on exactly the
       drivers this feature is about.

       Requested is already paying for the pill's width, so the figure goes
       under it, where it cannot scroll away. It stays in Fare as well: that is
       where a reader sorting on money looks, and a duplicated figure on one
       row is cheaper than a money column that is invisible at every width an
       operator uses. */
    { label: 'Requested', key: 'requested_at', render: (r) => (r.kind === 'unexplained'
      ? `<span style="display:block;margin-bottom:3px">${pill('no booking', 'bad',
        `${segSourceLabel(r)} saw a passenger aboard and no channel booked the journey. The name `
        + 'beside it is an inference, not a trip record — open the Unauthorized trips tab for the '
        + 'rule that named this person and the measurement behind it.')}</span>`
        + tripTime(r.plate, r.requested_at)
        /* Which provider saw it, and when it ended by that provider's clock:
           a ride two providers saw is two rows here, each its own reading. */
        + `<span class="dim" style="display:block;font-size:11px">${esc(segSourceLabel(r))}`
        + `${r.ended_at ? ` · to ${esc(timeStr(r.ended_at))}` : ''}</span>`
        + (r.forgone_aed == null ? ''
          : `<span class="ent-off" style="display:block;margin-top:2px;font-size:11px" title="${
            esc(`This journey earned nothing: no channel booked it. Its distance would have been `
              + `worth this much had it been sold — ${r.rate_basis || ''}`)}">${
            esc(money(r.forgone_aed, 'AED', 0))} forgone</span>`)
      : tripTime(r.plate, r.requested_at)) },
    /* "none", dim, rather than a dash. A dash in this column on a row that
       otherwise looks like a trip reads as a channel we failed to record; the
       absence here IS the finding, and it is measured against every channel
       the reconciler checks. Kept to one short word because the column is
       sized by its own heading and anything longer widens the table. */
    { label: 'Platform', key: 'platform', render: (r) => (r.kind === 'unexplained'
      ? '<span class="ent-off" title="no channel booked this journey — that is what makes it '
        + 'unauthorized, and it is measured against bolt, hotel, uber and yango alike">none</span>'
      : sourceLabel(r.platform)) },
    { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    /* A BOOKING'S ADDRESS AND A SEGMENT'S PLACE ARE NOT THE SAME CLAIM.
       A booking carries the address the channel recorded. An unexplained
       journey carries only a coordinate, and the name beside it comes from the
       fleet's own history — `place_cell` folds past trips into ~0.5 km cells
       holding the modal area name (api/place_sql.js). So the two render
       differently: segPlace() dims a cell fewer than five trips agree on and
       puts the vote count in its title, and a cell nothing has ever named
       falls back to the coordinate rather than to the nearest thing it has. */
    { label: 'From', key: 'pickup_addr', render: (r) => (r.kind === 'unexplained'
      ? segPlace(r.start_place, r.start_lat, r.start_lng) : esc(r.pickup_addr ?? '—')) },
    { label: 'To', key: 'dropoff_addr', render: (r) => (r.kind === 'unexplained'
      ? segPlace(r.end_place, r.end_lat, r.end_lng) : esc(r.dropoff_addr ?? '—')) },
    { label: 'Km', key: 'distance_km', num: true, render: (r) => fmt(r.distance_km, 1) },
    /* Read from the two timestamps the row already carries.
       ─────────────────────────────────────────────────────────────────────
       This keyed on duration_s, which nothing writes, so the column was a
       dash on every trip of every driver — under a caption saying no channel
       reports a trip's duration. The endpoint has selected ended_at all along
       (api/driver_routes.js), and requested-to-dropoff is present on 85% of
       these rows; api/public/trip.js and api/public/driverday.js both already
       derive it this way. It is not the same measure as duration_s — it
       contains the drive to the rider — and NO_DURATION now says so. */
    { label: 'Minutes', key: 'minutes', num: true, absent: NO_DURATION,
      render: (r) => (r.minutes == null ? '\u2014' : fmt(r.minutes)) },
    { label: 'Product', key: 'product' },
    { label: 'Pay', key: 'payment_type' },
    /* The pill used to be green unless the word "cancel" appeared, so Bolt's
       client_did_not_show, driver_did_not_respond and driver_rejected all
       showed as successes. The colour comes from the normalised outcome; the
       text stays the provider's own word. */
    { label: 'Status', key: 'status', render: (r) => {
      /* The reconciler's verdict standing in for a provider's status, because
         that is the analogous fact: what the record concluded about this
         journey. The tier that named THIS person rides in the tooltip
         alongside the evidence sentence — and the caption under the table
         sends the reader to the tab where that sentence is on the screen
         rather than under a cursor, which is where an accusation belongs. */
      /* THE STRENGTH OF THE CLAIM IS ON THE SCREEN, NOT IN A TOOLTIP.
         ─────────────────────────────────────────────────────────────────
         This is the one surface where an unexplained journey is sorted into
         the person's OWN trip ledger by time, so it reads most strongly as
         something they did — and the tier and the evidence existed only inside
         the pill's `title`. The row showed "!NO BOOKING" and "!UNAUTHORIZED"
         and nothing at all about how strong the claim behind them is. This
         file's own header quotes the house rule against exactly that: a fact a
         reader has to hover to find is a fact most readers never see. A
         manager screenshots the tab and circulates a list of somebody's trips
         with one flagged UNAUTHORIZED in red, and nothing on the image says
         the flag rests on "they were the only person holding the car that
         day". The column already carries a pill; the rung goes under it. */
      if (r.kind === 'unexplained') {
        return pill(r.verdict || 'unauthorized', 'bad',
          `${TIER_LABEL[r.attribution_tier] || r.attribution_tier}: ${r.attribution_evidence || ''}`)
          + `<span class="dim" style="display:block;margin-top:3px;font-size:11px" title="${
            esc(r.attribution_evidence || '')}">${esc(TIER_LABEL[r.attribution_tier]
            || r.attribution_tier || 'no rung reached')}</span>`;
      }
      /* Under the page contract an outcome is not better or worse: the
         status is an ink pill (plan §4 #driver/trips). */
      return pill(r.status || '—', null);
    } },
    /* A trip with no fare is not a trip with no money.
       ──────────────────────────────────────────────────────────────────────
       This cell was an em-dash on four rows in five, because Uber's trip
       export carries no fare column — true, and the least useful true thing
       available. Uber publishes the money per driver per DAY, and the row
       already knows its own local day, so the cell can say what the trip was
       part of instead of only what it is not.

       Never divided by the day's trip count. A per-trip figure Uber has not
       stated is a figure this product must not invent, and an eight-minute
       ride and an airport run are not the same fraction of a day. The rule is
       the one sql/schema_v58.sql turns on: a figure that cannot be measured at
       this grain renders absent with a reason, and the reason here is a real
       number at the grain that does exist. */
    /* `absent` is declared only when there is nothing to put in the cell at
       all, and that is load-bearing rather than tidy. tableFrom drops a column
       whose declared key is blank in every row IF it declares `absent` — which
       is right for a Rating nothing reports, and would be exactly wrong here:
       on an Uber-only driver every `price` is null, so the column carrying the
       day's money would be pruned before its renderer ever ran and the reader
       would be told the fare is unknowable while the server was holding it.

       Keyed on `price` and not on a computed fallback, so the sort stays a
       sort on FARES. Sorting unpriced rows by their day's money would rank a
       trip from a busy day above a priced trip worth less, which is a
       different ordering wearing the same column heading. */
    /* …and `absent` is withheld for a SECOND reason now.
       tableFrom prunes a column that declares `absent` and whose declared key
       is blank on every row, and it tests the RAW key — `price` — not what the
       renderer produces. An unexplained journey has no price and never will,
       so on a driver whose bookings are all unpriced Uber the column would be
       dropped while carrying a real figure: the revenue forgone on the rows
       this change added, pruned out from under the reader on exactly the page
       that put them there. */
    { label: 'Fare', key: 'price', num: true,
      absent: (dayMoneyKnown || unrows.some((r) => r.forgone_aed != null)) ? undefined : UBER_FARE,
      render: (r) => {
        /* NOT A FARE, AND THE CELL SAYS SO IN ITS OWN WORDS.
           ───────────────────────────────────────────────────────────────
           An unexplained journey earned nothing — that is the point of it —
           but its distance was worth something, and the whole reason the
           operator wanted these rows was to see what. Printing that figure
           plainly under a heading that says Fare would report revenue forgone
           as revenue taken, which is the exact error api/place_sql.js was
           written to prevent. So it renders dim, with the word "forgone" on
           the screen and not in a tooltip, and the rate it was computed at in
           the title. */
        if (r.kind === 'unexplained') {
          if (r.forgone_aed == null) {
            return `<span class="ent-off" title="${esc(r.rate_basis
              || 'no distance was measured across this journey')}">earned nothing</span>`;
          }
          /* TWO WORDS, AND THEY ARE ALLOWED TO WRAP.
             ─────────────────────────────────────────────────────────────
             The column is declared `num`, and api/public/app.css sets
             `td.num { white-space: nowrap }` — right for a figure, wrong for a
             figure with a noun after it. Measured at 1,440px: nowrap took this
             column from 84px to 139px and pushed the table 37px past its
             scroller, so the money column drew a sideways-scroll cue on
             exactly the rows this change added. Allowed to wrap it sets its
             own width from the longest word and the table is as wide as it was
             before.

             "AED 18 forgone" and not "nothing · AED 18 forgone" for the same
             reason. The word `forgone` is what stops the figure being read as
             revenue, so that is the word that stays; the rest of the sentence
             is in the title. */
          return `<span class="ent-off" style="white-space:normal;display:inline-block" `
            + `title="This journey earned nothing: no channel booked it. Its distance would have `
            + `been worth this much had it been sold — ${esc(r.rate_basis || '')}`
            + `">${esc(money(r.forgone_aed, 'AED', 0))} forgone</span>`;
        }
        if (r.price) return money(r.price, r.currency);
        const d = dayMoney.get(r.platform + '|' + r.local_day);
        const own = r.platform === 'uber'
          ? UBER_FARE_WHY
          : 'no fare is recorded on this booking';
        /* The day WAS reported, and superseded: a finer report already stated
           this money, and the server wrote the sentence saying so. */
        if (d && d.grain_reason) {
          return `<span class="ent-off" title="${esc(own)} — ${esc(d.grain_reason)}">—</span>`;
        }
        const paid = d && d.earnings != null ? +d.earnings : null;
        if (paid == null) {
          return `<span class="ent-off" title="${esc(own)}, and no statement covers this day either">—</span>`;
        }
        const n = d.trips || 1;
        /* NAMED, because it is not the same quantity as the column it sits in.
           ─────────────────────────────────────────────────────────────────
           driver_payout_day.earnings is what the platform PAID — net of its
           commission. The Fare column is the GROSS a rider was charged, and on
           Uber those differ by a quarter. This cell first read "part of AED
           326.15" under a heading saying Fare, which invites the reader to
           take a net figure for a gross one; the two words that fix it are
           "earned that day", and the tooltip says the rest.

           Two decimals, not the money() default of none. This is a figure a
           reader reconciles against a bank line, and AED 73.78 shown as
           AED 74 is a figure that can no longer be checked. */
        return `<span class="ent-off" title="${esc(own)}. What this platform does report meanwhile `
          + `is the day: it paid ${esc(money(paid, r.currency, 2))} for ${fmt(n)} `
          + `${plural(n, 'trip')} on ${esc(dateStr(r.local_day))}. That is the money AFTER the `
          + `platform's commission, so it is not this trip's fare and not a share of one — the `
          + `trips of a day are not equal, and Uber has never stated a per-trip figure.`
          + `">part of ${money(paid, r.currency, 2)} earned that day</span>`;
      } },
  ];
  const DRAW = 400;
  /* The toolbar said 500 and the table drew 400 of them, out of roughly 1,200
     the driver actually has — three different numbers, one of them stated and
     none of them the truth. Every count is over the same list now, and the
     sentence names both ceilings. */
  /* THE CAP IS APPLIED TO A LIST IN TIME ORDER NOW, AND WHAT IT DROPS IS NAMED.
     ─────────────────────────────────────────────────────────────────────────
     THE DEFECT, MEASURED IN CHROMIUM. `rows` is `bookings.concat(unrows)` —
     the server's page of bookings, newest first, with the unexplained
     journeys appended AFTER all of them — and the draw was
     `list.slice(0, DRAW)` over that raw concatenation. So on any driver with
     DRAW or more bookings in the window every unexplained journey sits past
     index 400 and NONE of them is drawn, while the toolbar three lines above
     counts them.

     Rendered on the mock at 1,440px: the table drew 400 rows, 0 of them
     unexplained, under a toolbar reading "500 of 640 bookings loaded · 3 with
     no booking" and a caption reading "drawing the 400 newest of 503
     matching". Every one of those three statements is separately defensible
     and together they are a lie: the drawn set was the 400 newest BOOKINGS,
     the three journeys were dropped for their position in an array rather than
     for their age, and the reader is told a count of rows the table does not
     contain and cannot be made to contain by sorting — the header sort runs
     over the 400 already drawn.

     This is not a tidy-up. 1,200 trips a quarter is an ordinary driver on this
     fleet, so DRAW is reached routinely, and the interleave is the whole of
     the operator's first request ("on driver's trip page we should also keep
     unauthorized trips"). It failed silently on precisely the busy drivers the
     feature is about.

     Two changes, and the second is the honesty half. The list is put in time
     order BEFORE the cap, so "the 400 newest" is true of what is on screen;
     and where the cap still drops an unexplained journey — an old one, on a
     driver with 400 newer rows — the caption SAYS SO and points at the tab
     that holds it, rather than leaving a counted row invisible. A count
     without its rows is the shape of defect this whole tab exists to refuse. */
  const byTime = (a, b) => (Date.parse(b.requested_at) || 0) - (Date.parse(a.requested_at) || 0);
  const draw = (unordered, term) => {
    const list = [...unordered].sort(byTime);
    host.innerHTML = '';
    /* A row opens the booking. The endpoint has always returned external_id
       and the table never used it, so the one artefact somebody wants to look
       into — "which trip was that, exactly" — was the one thing here that led
       nowhere. Clicks on the plate link still go to the vehicle.

       An unexplained journey has no booking to open, so it opens the SEGMENT —
       api/public/segments.js renderSegment, where the case for and against the
       verdict is argued in full. A row carrying a name has to lead somewhere a
       reader can argue with it, and href('trip', null, null) leads nowhere. */
    host.append(tableFrom(list.slice(0, DRAW), cols,
      { sortable: true, sortId: 'dtrips', defaultSort: { key: 'requested_at', dir: 'desc' },
        /* Plan §4 #driver/trips: SPEC §4's channel row marker. A journey no
           platform booked has no channel, so it is left unmarked — which is
           also how it reads apart from the bookings around it. */
        rowMark: (r) => (r.kind === 'unexplained' ? null : r.platform),
        onRow: (r) => {
          location.hash = r.kind === 'unexplained'
            ? href('segment', r.plate, r.started_at, r.source ? { source: r.source } : null)
            : href('trip', r.platform, r.external_id);
        } }));
    if (!list.length) {
      host.innerHTML = '';
      host.append(note(`No trip here matches “${term}”. That is a filter over the `
        + `${fmt(rows.length)} rows loaded on this page`
        + (bookings.length < total ? `, not over all ${fmt(total)} bookings in the window.` : '.')));
      return;
    }
    const caps = [];
    if (list.length > DRAW) caps.push(`drawing the ${fmt(DRAW)} newest of ${fmt(list.length)} matching`);
    /* …and if the cap took an unexplained journey with it, name the number.
       See the block on `draw` above: these rows are the reason this table
       interleaves anything at all, and one falling off the bottom without a
       word is the same defect as a count with no rows behind it. */
    const droppedUn = list.slice(DRAW).filter((r) => r.kind === 'unexplained').length;
    if (droppedUn) {
      caps.push(`${fmt(droppedUn)} of the journeys with no booking against them are older than `
        + `the ${fmt(DRAW)} rows drawn here and are NOT in this table — they are on the `
        + 'Unauthorized trips tab, in full, with the rule that named this person on each');
    }
    /* Both numbers, always: how many are loaded, and how many exist. "The
       server sent the 500 newest" is true and unusable — 500 of how many?
       Counted over the BOOKINGS, because that is the list the server is paging:
       the unexplained journeys arrive whole, and folding them into this
       arithmetic would make "500 of 1,247 loaded" wrong by however many there
       were. */
    if (bookings.length < total) {
      caps.push(`${fmt(bookings.length)} of ${fmt(total)} bookings in this window are loaded`);
    }
    if (caps.length) host.append(el('p', 'cap', `${caps.join('; ')}.`));

    /* THE COUNT THAT IS DELIBERATELY NOT IN THE TABLE, STATED UNDER IT.
       ─────────────────────────────────────────────────────────────────────
       The journeys this person is merely ONE CANDIDATE for are kept out of
       this ledger on purpose — a row in somebody's trip list is read as
       something they did. But keeping them out and saying nothing would hide
       them, so the number is stated here with the reason and the address of
       the page that holds them. Printed whether or not there are any: a zero a
       reader can see is worth something, and a silence is not. */
    if (un) {
      const amb = un.also_a_candidate?.total || 0;
      host.append(el('p', 'cap', amb
        ? `${fmt(amb)} further ${plural(amb, 'journey', 'journeys')} with no booking happened on a `
          + 'car this person held that day, alongside somebody else — nothing in the record says '
          + 'which of them was driving, so they are not in this list. They are on the Unauthorized '
          + 'trips tab, under their own heading.'
        : 'No journey with no booking against it has this person as one of several candidates in '
          + 'this window — every one that touches them is in the list above, named.'));
    } else {
      host.append(el('p', 'cap', 'The list of unauthorized trips could not be loaded, so this table is '
        + 'bookings only. That is a failure of the request, not a finding about this driver.'));
    }

    if (bookings.length < total) {
      const more = el('button', 'btn', `Load the next ${fmt(Math.min(PAGE, total - bookings.length))}`);
      more.onclick = async () => {
        more.disabled = true; more.textContent = 'Loading…';
        try {
          const next = await qAll('/api/driver/trips', { id, limit: PAGE, offset: bookings.length });
          const more0 = (next.rows || []).map((r) => ({ ...r, kind: 'booking', minutes: tripMinutes(r) }));
          bookings.push(...more0);
          rows.push(...more0);
          addDays(next);
          total = next.total ?? total;
          const t = bar.querySelector('#tq').value.trim().toLowerCase();
          const l = t ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(t)) : rows;
          count(l.length); draw(l, t);
        } catch (e) {
          more.disabled = false;
          more.textContent = 'Could not load more — try again';
        }
      };
      host.append(more);
    }
  };
  /* BOTH NUMBERS, ALWAYS.
     ───────────────────────────────────────────────────────────────────────
     "47 trips" when three of them are journeys nobody booked is a figure that
     hides the thing the operator opened this page for — and it is the figure
     that gets quoted, because it is the one at the top of the tab. So the
     toolbar states the split rather than the total, and states it when the
     unexplained count is zero as well: a zero a reader can see is the only
     zero worth anything on a tab that now claims to carry both. */
  const count = (n) => {
    const nb = bookings.length, nu = unrows.length;
    const loaded = nb < total
      ? `${fmt(nb)} of ${fmt(total)} bookings loaded`
      : `${fmt(nb)} ${plural(nb, 'booking')}`;
    const unsaid = !un
      ? 'unauthorized trips could not be loaded'
      : `${fmt(nu)} with no booking`;
    const filtered = n === rows.length ? '' : `${fmt(n)} of ${fmt(rows.length)} shown · `;
    bar.querySelector('#tn').textContent = `${filtered}${loaded} · ${unsaid}`;
  };
  count(rows.length);
  draw(rows, '');
  bar.querySelector('#tq').oninput = (e) => {
    const t = e.target.value.trim().toLowerCase();
    const list = t ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(t)) : rows;
    count(list.length);
    draw(list, t);
  };
  pageFoot({ colophon: [windowLabel(), `${fmt(bookings.length)} ${plural(bookings.length, 'booking')}`] }, root);
}

/* ── a place on the Trips tab's unbooked rows ─────────────────────────────
   A journey no platform booked carries only a coordinate, and the area name
   beside it comes from the fleet's own trip endpoints (api/place_sql.js).
   The tab that lists these journeys, with the rule behind each name, is
   ./driver_unauthorized.js. */
const segPlace = (place, lat, lng) => {
  if (place && place.area) {
    const votes = place.votes == null ? '' : ` · ${fmt(place.votes)} of ${fmt(place.seen ?? place.votes)}`
      + ' trips here call it that';
    /* A cell one trip named is not the same claim as a cell four hundred trips
       agree on, and on this tab it sits beside an accusation. */
    const thin = place.votes != null && place.votes < 5;
    const short = place.area.length > 18 ? `${place.area.slice(0, 17)}…` : place.area;
    return `<span class="${thin ? 'dim' : ''}" title="${esc(place.area
      + ` — from the fleet’s own trip endpoints${votes}`)}">`
      + `${esc(short)}${thin ? ' <span class="dim">?</span>' : ''}</span>`;
  }
  if (lat == null || lng == null) {
    return '<span class="ent-off" title="no position was recorded for this end">—</span>';
  }
  return '<span class="ent-off" title="the fleet has never driven near enough to this spot '
    + `to have a name for it">${esc(Number(lat).toFixed(3))}, ${esc(Number(lng).toFixed(3))}</span>`;
};

/* ── the window said out loud, once, above every tab ──────────────────────
   THE DEFECT THIS EXISTS FOR.
   ═══════════════════════════════════════════════════════════════════════════
   MEASURED on production for Muhammad Nadeem Ajmal (Uber
   e3cd308b2b5f48e19877b924b48bbb9d) over 2026-09-01..2026-09-16:

     /api/driver/profile   span.trips 0, span.days_worked 0, span.last_trip null
                           accounts[0] uber, trips 1203, last_trip 2026-03-29
     /api/driver/kpis      trips 0, days_worked 0, priced_trips 0, revenue null
     /api/driver/mix       {distance:[], product:[], payment:[], status:[], platform:[]}

   Nothing there is wrong. The person genuinely did not work in September; their
   last trip was in March. But the page rendered as a wall of em dashes with one
   bold "AED 0" in the middle of it, and the operator who opened it asked what
   had broken — because NINE panels each said a different narrow thing about
   their own missing figure and not one of them said the single fact that
   explains all nine.

   So it is said ONCE, here, and the panels underneath are left exactly as they
   are. Three reasons this is the shell and not the tabs:

     · the fact is already on the wire. renderDriver has awaited
       /api/driver/profile before it paints anything, and `span` + `accounts`
       carry the whole sentence — no second request, no waiting on a tab.
     · `prof` already reaches all eight tabs (`await fn(body, id, prof)`), so a
       per-tab variant needs no plumbing. Writing it eight times is exactly how
       the fleet pages and this page came to disagree about money in the first
       place; the tab only chooses a tail clause.
     · it is an APPEND into an empty container. Nothing below is deleted, so an
       operator who widens the range still has their page.

   TWO CASES, TWO SENTENCES, deliberately. "A quiet month" and "no work on
   record at all" are different facts about a person, and one sentence covering
   both would be a sentence that is vague about which of them is true — which is
   the same defect as a zero nobody measured, in prose.

   WHAT IT DOES NOT SAY. It does not compute the window's start date to print
   "156 days before it opens". The client is not allowed a second implementation
   of the calendar — `period=month` is resolved by api/window.js and nothing in
   this payload carries the resolved dates — so the gap is stated against TODAY,
   which is a date the browser genuinely knows, and the window is named with
   windowLabel() rather than dated. A true smaller fact beats a fabricated
   larger one. */
const EMPTY_WINDOW_TAIL = {
  earnings: 'The money that reached them for these dates, if any, is below.',
  money: 'The balances below are as of today and stand whatever dates are chosen.',
  record: 'This tab reads whole weeks and months, not the dates chosen.',
};

export function emptyWindowNote(prof, tab) {
  const span = prof?.span;
  /* Only a MEASURED nought. A profile with no span at all is a different
     fault, and saying "no trip" about it would be a guess. */
  if (!span || span.trips == null || +span.trips > 0) return null;
  const { evTrips, lastEver, accounts } = personRecord(prof);
  const win = windowLabel();
  const tail = EMPTY_WINDOW_TAIL[tab] ? ` ${EMPTY_WINDOW_TAIL[tab]}` : '';
  /* Never worked anywhere is a different fact from quiet in this window, and
     the reader's next step differs: widen the dates, or look at the accounts. */
  if (!evTrips && !lastEver) {
    return `No platform has ever reported a booking for this driver, in these dates or before. They hold ${countOf(accounts, 'platform account')}.${tail}`;
  }
  const t = lastEver ? Date.parse(lastEver) : NaN;
  const ago = Number.isFinite(t) ? Math.floor((Date.now() - t) / 864e5) : null;
  const when = lastEver ? `The last was on ${dateStr(lastEver)}${ago != null && ago > 0 ? `, ${countOf(ago, 'day')} ago` : ''}` : 'No booking on record carries a date';
  return `No booking of this driver falls in ${win}. ${when}${evTrips ? `, of ${countOf(evTrips, 'booking')} on record` : ''}. Choose wider dates to see the work.${tail}`;
}

const TABS = { overview: tabOverview, activity: tabActivity, territory: tabTerritory,
  earnings: tabEarnings, quality: tabQuality, record: renderDriverRecord,
  money: renderDriverLedger, trips: tabTrips,
  unauthorized: tabUnauthorized };

/* ── page shell ──────────────────────────────────────────────────────────── */
/* THE ADDRESS IS THE PERSON; THE ACCOUNT IS A DOOR INTO IT.
   ═══════════════════════════════════════════════════════════════════════════
   `addr` is the second slot of the hash and it is now one of two things:

     #driver/p412          a PERSON id — the canonical address.
     #driver/<ext_id>      a PROVIDER ACCOUNT id — every link ever made.

   The second still works and always will: there are links to it in this
   product, in bookmarks, and in messages sent to people who are not reading
   this. It resolves to the person and renders the identical page, then the
   address in the bar is rewritten to the canonical form (in place — see
   rewriteParam in api/public/data.js for why it is not a navigation), so what
   the reader copies from here is the id that does not move.

   TWO IDS ARE IN PLAY AFTER THE PROFILE LANDS, and conflating them would have
   been the easy mistake:

     `id`   the provider account every OTHER endpoint on this page keys on.
            /api/driver/kpis, /daily, /territory and the rest take ?id= and
            mean an account; that is unchanged and deliberately so, because a
            person id and a Yango account id are both bare digits and a route
            that guessed between them would one day answer the wrong person.
     `canon` what the page LINKS by — the tab bar, the day rows, the record
            tab's grain switch. The person address where the spine has placed
            the account, the account id where it has not, and what `addr` is
            rewritten to once the profile has landed.

   An account the spine has not placed is NOT an error and does not lose its
   page: it keeps its provider address, renders exactly as it did before, and
   the identity card states which of the three not-placed states it is in. */
export async function renderDriver(root, addr, tab = 'overview') {
  /* Addressed with no id — a typed URL, a stale bookmark, a link whose id
     never got filled in. It went to the endpoint and printed the API's own
     complaint. #day has always answered this properly; these four did not. */
  if (!addr) return noneChosen(root, 'driver', 'drivers', 'Every driver');
  const askedPerson = personIdOf(addr);
  const gen = currentGen();
  const head = el('div'); root.append(head); loading(head);
  const body = el('div', 'stack'); root.append(body);

  let prof;
  try {
    prof = await qAll('/api/driver/profile',
      askedPerson != null ? { person: askedPerson } : { id: addr });
  }
  catch (e) {
    /* Two different misses, two different sentences. "Nothing matches this id"
       under a person address sends the reader looking for a provider record
       that was never what they asked for. */
    head.innerHTML = askedPerson != null
      ? `<div class="empty"><b>No such person</b>The person register holds no p${esc(String(askedPerson))}.
        A person id is not a provider account id — if this link came from somewhere else it may be
        naming an account, which goes in the address without the p.
        <a class="lnk" href="${href('drivers')}">Back to all drivers</a></div>`
      : `<div class="empty"><b>No such driver</b>Nothing in the record matches this id.
      <a class="lnk" href="${href('drivers')}">Back to all drivers</a></div>`;
    return;
  }
  /* The account the tab endpoints are asked about. `prof.id` is the account
     the server resolved — the canonical one when the address named a person,
     the one in the address when it named an account — so both addresses ask
     every panel below the identical question. */
  const id = prof.id || (askedPerson != null ? null : addr);
  /* And the address the reader should end up with. */
  const canon = prof.person_id != null ? personAddr(prof.person_id) : (prof.id || addr);
  if (canon !== addr) rewriteParam(canon);
  head.innerHTML = '';
  head.append(identityCard(prof));
  /* THE DRIVER CATEGORY BADGE (FIX-STATUS DCT): "Company · Commissioned",
     "Cancelled · 12 Dec · Resigned", "Not yet set". Read beside the page and
     never blocking it. A 404 is a server with no categories: nothing drawn.
     Read-only here; the Driver category page sets it. */
  if (prof.person_id != null) {
    /* Placed after the card when it answers — never a placeholder first, which
       would be DOM the old skin's frozen record never had. */
    const card = head.lastElementChild;
    const put = (html) => { if (alive(gen) && card?.isConnected) card.after(el('p', 'cap dcat-badge', html)); };
    qAll(`/api/driver-category/${encodeURIComponent(prof.person_id)}/history`)
      .then((h) => put(h.current?.category
        ? `Category ${catBadge(h.current, { next: h.next })} ${h.tier !== undefined ? tierBadge(h.tier) : ''} \u00b7 <a class="lnk" href="${href('driver-category')}">every driver\u2019s category</a>`
        : `Category: not set. <a class="lnk" href="${href('driver-category')}">Set it on Driver category</a>`))
      .catch((e) => { if (!noCategories(e)) put(`Category: ${catFailure(e)}`); });
  }
  /* A PERSON WITH NO LIVE PLATFORM ACCOUNT stops here, and the card has
     already said why. Every endpoint below keys on a provider account id;
     there is none, so asking them would put nine "could not load this panel"
     strips under a card that has just explained, correctly, that there is
     nothing on a provider's side to load. The register is the only thing that
     knows this person, and it is in the card. */
  if (!id) return prof;
  /* The live strip, fetched separately and never blocking the page.
     /api/status/driver is on api/cache.js's NEVER list — a cached live status
     is a wrong live status — so it is its own request rather than a field on
     the profile, which IS cached and should stay that way. */
  const live = el('div'); head.append(live);
  qAll('/api/status/driver', { id })
    .then((st) => { if (alive(gen)) { live.innerHTML = ''; live.append(statusStrip(st, id)); } })
    /* ABSENT WITH A REASON, not a blank. A strip that silently fails to load
       is indistinguishable from a driver with no live status, and those are
       different facts — one is about the driver and one is about us. */
    .catch(() => { if (alive(gen)) { live.innerHTML = ''; live.append(statusStrip(
      { absent: 'The live status could not be loaded just now. This says nothing about '
        + 'whether the driver is online — the request for it failed.' })); } });
  /* The tab bar links by the CANONICAL address, not by the account that
     happened to open the page. This is the one place in the product that
     always knows the person id, so a reader who arrives on an account link
     and clicks a tab leaves with the stable address in their bar. */
  head.append(tabBar(DRIVER_TABS, tab, (t) => href('driver', canon, t === 'overview' ? null : t)));
  /* The SPLIT between accounts, which the identity card cannot show.
     ─────────────────────────────────────────────────────────────────────────
     The card now carries the whole-person figures — trips ever, first trip,
     last trip — so a single-account driver needs nothing here: the line would
     restate the card in a longer sentence. What the card cannot say is which
     channel the work came from when there is more than one, and that is what
     changes how everything below is read. */
  const accs = (prof.accounts || []).filter((a) => a.platform);
  if (accs.length > 1) {
    const each = accs.map((a) => `${sourceLabel(a.platform)} ${countOf(+a.trips || 0, 'booking')}`
      + (a.first_trip ? ` since ${dateStr(a.first_trip)}` : '')).join(' · ');
    head.append(el('p', 'cap', `${fmt(accs.length)} platform accounts: ${each}. Every figure below is all of them together.`));
  }

  /* `day` carries its date in the query string rather than in the path,
     because the router's three slots are already view/param/sub and the sub is
     the tab. It is reached by clicking a bar on Activity; typed cold with no
     date it says so rather than rendering an empty timeline. */
  if (tab === 'day') {
    const on = new URLSearchParams(location.hash.split('?')[1] || '').get('on');
    await renderDriverDay(body, id, on);
    return prof;
  }
  /* FIRST CHILD OF THE SCROLLING COLUMN, above the KPI row, on every tab.
     `body` is still empty here, so this lands directly under the tab bar and is
     the first thing read after the tab that was clicked — and every panel below
     it renders exactly as it did before. See emptyWindowNote for why the
     sentence lives in one place rather than in eight tabs.

     NO TONE. `.note.warn` on this page means "we failed" (the live-status catch
     below) or "nobody is accused here" (the unexplained-journeys panel). A
     person who took six months off is neither, and painting their page amber
     would make the honest answer look like an incident. */
  const ew = emptyWindowNote(prof, tab);
  if (ew) body.append(note(ew));
  const fn = TABS[tab] || tabOverview;
  await fn(body, id, prof);
  return prof;
}
