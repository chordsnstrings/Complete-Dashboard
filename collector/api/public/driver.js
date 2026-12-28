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

import { barChart, stackBars, gapBars, heatmap, empty } from './charts.js';
import { el, esc, panel, loading, tableFrom, tabBar, pill, note, entity, dayStr, dateStr, dtStr, timeStr,
  hourStr, money, pct, fmt, sourceLabel, plural, countOf, signed, noneChosen, avatar, alertRateFigure,
  splitAlerts, standingNote, tierLabel, dialable, glance, glanceBand, glanceGroups, verdict, statement, legendHtml,
  pageFoot, chanChip } from './ui.js';
/* The driver money tiles left ui.js for the first screen's sake (FIX-STATUS LAZY10). */
import { say, inDates, readDriverMoney, personRecord, splitAbsent, notMeasured, drawIncome, drawWhere, noTripsOn } from './drivermoney.js';
import { T, OPS } from './terms.js';
import { carTiles, doorsOf, GROUP, moneyTiles, peopleTiles, readRest, seesTarget, targetTile, workTiles } from './driver_glance.js';
/* personAddr/personIdOf/rewriteParam: the person id as an address, and the
   in-place rewrite that leaves the reader holding the canonical one. See the
   block above rewriteParam in data.js — the rewrite must not be a navigation,
   and it must not rebuild the query string, because #driver/<id>/day carries
   the replayed day in it. */
import { qAll, api, href, currentGen, alive, windowLabel, windowNote,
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
import { dubaiDay } from './tz.js';
import { unlessWithheld, hides, NOT_SHOWN } from './access.js';
import { catBadge, noCategories, catFailure, tierBadge } from './category.js';
import { drawPlatformStatements, hasPlatformStatements } from './earnwhere.js';
import { payLines, outcomeWord } from './bookingwords.js';
import { uberLines } from './finlines.js';
/* The Earnings tab's At a glance, from the money statement (FIX-STATUS WTM1b). */
import { statementCarriesMoney, FARES_LATER } from './earnglance.js';
import { renderDriverTrips } from './drivertrips.js';
import { tabUnauthorized } from './driver_unauthorized.js';
import { ridesOf, rideWords, coverageWords, readable, truncationWords, clockOf } from './unbooked.js';
import { renderDriverPlaces } from './driverplaces.js';
import { driverTarget } from './driver_target.js';
/* The tabs live in pagemeta.js: the header names the tab before this module
   has loaded (pages load when opened, app.js PAGE_OF). */
import { DRIVER_TABS } from './pagemeta.js';
import { unitFor } from './metric_unit.js';
import { typeLabel } from './safety_model.js';

/* ── percentile bars: where this driver sits in the fleet ─────────────────
   A bar is the driver's percentile, and the tick is the fleet median (always
   the 50th percentile — drawn so the bar has something to be read against). */
/* THIS DRIVER BESIDE THE FLEET, AS A TABLE (driver-overview 8). Eight bars said
   "96th" and a line under each said it again with the median. A reader wants
   three things on one line: his figure, the middle driver's, and how many
   drivers he is ahead of. The bar stays, in ink and grey on a tie, because a
   tie is not a rank: colour here has never meant good or bad. */
const AHEAD = { completion: 'Better than', cancel: 'Better than' };
/* The two ends in words, as on the Record tab: the first of 60 read "More
   than 100%" and the last "Better than 0%". */
const ENDS = { completion: ['Best', 'Lowest'], cancel: ['Best', 'Highest'] };
function compareTable(host, metrics) {
  host.innerHTML = '';
  const figOf = (m, v) => { const u = unitFor(m); return u === 'AED' ? money(v) : `${fmt(v, 1)}${u === '%' ? '%' : u ? ` ${u}` : ''}`; };
  host.append(tableFrom(metrics.map((m) => ({ ...m, _sn: standingNote(m) })), [
    { label: 'Measure', key: 'label', render: (m) => esc(m.key === 'revenue' ? `${T.GROSS_REVENUE}, trips with a fare` : m.label) },
    /* A line whose figure this role is not shown keeps its name (api/access/shape.js). */
    { label: 'This driver', key: 'value', num: true, render: (m) => (m.value == null ? `<span class="dim">${esc(NOT_SHOWN)}</span>` : `<b>${esc(figOf(m, m.value))}</b>`) },
    { label: 'Fleet median', key: 'median', num: true, render: (m) => (m.median == null ? '' : esc(figOf(m, m.median))) },
    { label: 'Beside the other drivers', key: 'percentile', num: true, render: (m) => {
      if (m.percentile == null) return '';
      const p = Math.max(0, Math.min(100, m.percentile));
      const sn = m._sn;
      const fill = sn.tied ? '--grey' : '--ink';
      const why = sn.tied ? `${fmt(m.tied)} of the ${fmt(m.population)} compared hold this same value, so the place is a tie and not a rank.`
        : m.key === 'cancel' ? `${p}% of the drivers compared cancel more often.` : `${p}% of the drivers compared are below this.`;
      return `<span class="cmp-c" title="${esc(why)}"><span class="cmp-t"><i style="width:${p}%;background:var(${fill})"></i></span>`
        + `<span>${sn.tied ? 'tied' : p === 100 || p === 0 ? `${(ENDS[m.key] || ['Most', 'Least'])[p ? 0 : 1]} of ${fmt(m.population)}` : `${AHEAD[m.key] || 'More than'} ${p}%`}</span></span>`;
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
     the same Number(null) === 0 trap the old money tiles documented by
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
    : hourStr(qa) === hourStr(qb) ? `Usually starts at ${hourStr(qa)}.` : `Usually starts between ${hourStr(qa)} and ${hourStr(qb)}; the middle day at ${hourStr(sorted[Math.floor(sorted.length / 2)])}.`;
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
  /* A day whose trips are not shown to this role has no line to draw. */
  if (hides('BK')) return empty(host, 'No trips to draw.');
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
    const segs = [...(d.jobs || [])].sort((a, b) => a.s - b.s).map((j) => {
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
  /* Number(null) is 0: a driver nobody has rated read "Rider rating 0.00" on
     Quality and on Overview, over the real routes (driver_tabs_agree). */
  const v = k.rating == null ? NaN : Number(k.rating);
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
    label: 'Rider rating',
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
  /* Whole, always (2026-12-28): Focus took the strip for a paragraph, cut it to
     a lead, and its words ran together ("Onlinesince 02:55"); worse, it folded
     the sentence that says the status is out of date. */
  box.dataset.fx = 'keep';
  const whole = (n) => { n.dataset.fx = 'keep'; return n; };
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
    box.append(whole(el('span', 'lstat-why', st?.absent
      || 'Uber is the only channel that reports one to this fleet.')));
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
    if (t.partial_why) box.append(whole(el('span', 'lstat-why', t.partial_why)));
  } else if (t.absent) {
    box.append(whole(el('span', 'lstat-why', t.absent)));
  }
  /* The staleness sentence is never optional when it applies: this is the one
     line that stops a reader acting on a status the feed stopped confirming. */
  if (st.stale && st.stale_why) box.append(whole(el('span', 'lstat-why', st.stale_why)));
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
  /* The later of HR's date and one typed here (api/papers_of_people.js): `by`
     says whose it is, because a renewed licence is on no list yet. */
  const hrLeads = L && (L.source === 'hr' || L.source === 'typed'); const by = L?.source === 'typed' ? 'typed here' : 'HR';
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
        ${placeholder
    ? '<span class="pill" title="This source writes 2026-01-01 with licence number 123456 when the field was never filled in. It is a gap in the record, not an expiry.">licence date not filled in</span>'
    : lic != null ? pill(`licence ${lic < 0 ? `expired ${Math.abs(lic)}d ago` : `${lic}d left`}${hrLeads ? ` · ${by}` : ''}`, licTone,
      L?.source === 'typed' && L.says ? L.says : hrLeads ? 'HR’s roster date — it leads wherever HR has one' : null) : ''}
        ${hrLeads && L.disagree && L.platform ? pill(`${sourceLabel(L.platform.platform)} record: licence ${String(L.platform.expires).slice(0, 10) < dubaiDay() ? 'expired' : 'expires'} ${dateStr(L.platform.expires)}`, 'warn',
    `${by === 'HR' ? 'HR files' : 'Typed here:'} ${L.expires}; ${sourceLabel(L.platform.platform)} files ${L.platform.expires}. ${by === 'HR' ? 'HR’s date' : 'The one typed here'} is the one counted — the other is kept here, not dropped.`) : ''}
      </div>
      <div class="idfacts">
        ${c.phone ? `<span><b>Phone</b> <a class="lnk" href="tel:${esc(dialable(c.phone))}">${esc(dialable(c.phone))}</a></span>` : ''}
        ${c.email ? `<span><b>Email</b> <a class="lnk" href="mailto:${esc(c.email)}">${esc(c.email)}</a></span>` : ''}
        ${hr?.emirates_id ? `<span data-hr="emirates_id"><b>Emirates ID</b> <span class="mono">${esc(hr.emirates_id)}</span><span class="dim" title="${esc(hr.source)}"> HR</span></span>` : idFact('emirates_id', 'Emirates ID')}
        ${hr?.licence_no ? `<span data-hr="licence_no"><b>Licence</b> <span class="mono">${esc(hr.licence_no)}</span><span class="dim" title="${esc(hr.source)}"> HR</span></span>` : idFact('licence_no', 'Licence')}
        ${hr?.licence_expires ? `<span data-hr="licence_expires"><b>Licence expires</b> ${dateStr(hr.licence_expires)}<span class="dim" title="${esc(hr.source)}"> ${by}</span>${L?.hr_disagrees ? `<span class="dim"> HR\u2019s list still says ${dateStr(L.hr_expires)}</span>` : ''}</span>` : ''}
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
        ${p.rating != null ? `<span><b>Rider rating</b> ${Number(p.rating).toFixed(2)}<span class="dim" title="${
  esc(sourceLabel(p.rating_platform))}'s own rating, read ${p.rating_at ? dateStr(p.rating_at) : 'daily'}"> ${
  esc(sourceLabel(p.rating_platform))}</span></span>` : ''}
      </div>
      ${accountPills ? `<div class="idsub">${accountPills}</div>` : ''}
      ${pid != null && !pAccounts.length && !accounts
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
  /* Asked once, for the tiles at the top and for the panels under them. */
  const once = firstAnswer(); const person = prof?.person_id ?? null;
  const target = person == null ? null : once(`/api/target/driver?person=${person}`).catch((e) => ({ _err: e }));
  const tgHost = el('div'); root.append(tgHost); if (person != null) driverTarget(tgHost, person, once);
  const vol = panel('Trips per day', null, 'driver-trips-day'); root.append(vol.panel);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const start = panel('When the day starts', 'First trip of each working day'); g2.append(start.panel);
  const hm = panel('Which days and hours they work', 'By the hour each trip was requested'); g2.append(hm.panel);
  const veh = panel('Cars they have held', 'All dates, newest first'); root.append(veh.panel);
  /* The driver's papers and what is written about them (people_ui.js), for who
     may read either. Fetched after the page: most readers may read neither. */
  const people = el('div', 'stack'); root.append(people);
  import('./people_ui.js').then((m) => { if (people.isConnected) m.personPanels(people, { person: prof?.person_id ?? null, name: prof?.person_name || prof?.name || 'this driver', read: once,
    /* A renewed licence is on the card at the top as well: the card is written
       again, and nothing else of the page is. */
    changed: async () => { const p = await api(`/api/driver/profile?person=${encodeURIComponent(prof.person_id)}`, { method: 'GET' }).catch(() => null); const card = document.querySelector('.idcard'); if (p && card && people.isConnected) card.replaceWith(identityCard({ ...prof, hr: p.hr, licence: p.licence })); } }); });
  const absHost = el('div'); root.append(absHost);
  [stand.body, now.body, veh.body, start.body, hm.body, vol.body].forEach(loading);

  const rest = readRest(id, prof, { ...prof._asked, ...(person == null ? {} : { papers: () => once(`/api/hr/papers?person=${person}`), notes: () => once(`/api/driver-notes?person=${person}`) }) });
  const pdP = prof?.person_id != null
    ? qAll('/api/charging/driver', { person: prof.person_id }).catch((e) => ({ _err: e })) : Promise.resolve(null);
  const [D, st, daily, hmap, pd] = await Promise.all([
    readDriverMoney(id, prof), qAll('/api/driver/standing', { id }),
    qAll('/api/driver/daily', { id }), qAll('/api/driver/heatmap', { id }), pdP]);
  const { k, M, worked, bookingsN } = D;
  const F = M.figs;

  /* 00. The verdict is the page's answer; its figure is not a tile again. */
  AKB.vHost.innerHTML = '';
  /* Finished trips are the driver's conduct, which Finance is not shown: null read as "0 trips over 27 days brought in this". */
  const done = k.outcome_n && k.completed != null ? +k.completed : null;
  verdict(AKB.vHost, !worked
    ? { claim: `No booking ${inDates()}`, sub: F.cash.v ? `${T.CASH_DRIVER}: ${F.cash.text} (${F.cash.note}).` : null }
    : { claim: `${done == null ? countOf(bookingsN, 'booking') : countOf(done, 'trip')} over ${countOf(+k.days_worked, 'day')}${
      F.net.na ? `, and ${T.NET_REVENUE} is not measured` : ' brought in this Net Revenue'}`,
    figure: F.net.na ? null : F.net.text, unit: F.net.na ? null : T.NET_REVENUE,
    sub: F.net.na ? `${F.net.na.charAt(0).toUpperCase()}${F.net.na.slice(1)}.`
      : `${T.GROSS_REVENUE} ${F.gross.text}, less ${T.PLATFORM_COMMISSION} ${F.commission.na ? 'not measured' : money(Math.abs(F.commission.v))}`
        + `${F.tips.na && F.tolls.na ? '' : `, plus tips ${F.tips.na ? 'not reported' : F.tips.text} and tolls ${F.tolls.na ? 'not reported' : F.tolls.text}`}.` });

  /* Every team's figures, in four groups (driver_glance.js). The work and the
     money are here; the car and the papers wait for slower answers and are
     filled when they come. What is not measured goes to the foot of the page. */
  const doors = doorsOf(addressOf(prof, id)); const absent = [];
  const split = (tiles) => { const x = splitAbsent(tiles); absent.push(...x.absent); return x.shown; };
  const money1 = moneyTiles(D, { to: doors.money, pd });
  const G = glanceGroups(AKB.tilesHost, [
    { key: 'work', name: GROUP.work, tiles: split(workTiles(D, { days: prof.window, to: doors, completedTo: doors.trips })) },
    { key: 'money', name: GROUP.money, tiles: split(money1) },
    { key: 'car', name: GROUP.car, wait: 'Reading the car, the alerts, the fines and the accidents.' },
    { key: 'people', name: GROUP.people, wait: prof?.person_id == null ? null : 'Reading the papers, the notes and the complaints.' }]);
  const footNow = () => { if (!absHost.isConnected) return; absHost.innerHTML = ''; notMeasured(absHost, [...absent, ...nothingWithheld(prof),
    { label: 'When the rider got in', why: 'the platforms send when a trip was requested and when it ended, never the pickup itself' }]); };
  const late = (key, answer, make) => answer.then((x) => { if (!AKB.band.isConnected) return; G.fill(key, split(make(x))); footNow(); });
  late('car', rest.car, (x) => carTiles({ ...x, prof, k, to: doors }));
  late('people', rest.people, (x) => peopleTiles({ ...x, prof, to: { ...doors, status: null, papers: null, notes: null } }));
  if (target && seesTarget()) target.then((d) => { const t = targetTile(d); if (t && AKB.band.isConnected) { G.fill('money', splitAbsent([...money1, t]).shown); if (t.na) { split([t]); footNow(); } } });

  /* Compared with the fleet. */
  stand.body.innerHTML = '';
  const metrics = st.metrics || [];
  if (metrics.length) {
    compareTable(stand.body, metrics);
    stand.body.append(el('p', 'cap', `Beside ${countOf(st.n_peers || 0, 'driver')} with ${st.peer_floor ? fmt(st.peer_floor) : 'five'} or more bookings in these dates.${(st.unmeasured || []).length ? ` Not compared: ${st.unmeasured.map((u) => `${u.label} (${u.why})`).join('; ')}.` : ''}`));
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
    rt ? { label: rt.label, html: rt.html, note: rt.sub } : { label: 'Rider rating', na: 'no platform has sent a rating for this driver' },
    chargingLine(pd, prof, href('driver', addressOf(prof, id), 'money')),
    { label: 'Bookings on record, all dates', value: evTrips ? fmt(evTrips) : hides('BK') ? null : '0', note: k.platform_lifetime_trips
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
  if (!heldRows.length) veh.body.append(say(+prof.span?.vehicles ? `Bookings of these dates name ${countOf(+prof.span.vehicles, 'car')}, but the record of who held which car is not worked out for this driver yet.` : 'No booking of this driver names a car, so no car can be placed here. That is not the same as a driver who never had one.'));
  else {
    const all = foldRowsNote(heldRows, 8);
    veh.body.append(tableFrom(heldRows.slice(0, 8), [
      { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Last held', key: 'last_day', render: (r) => dateStr(r.last_day) },
      { label: 'Main driver', key: 'ever_primary', render: (r) => (r.ever_primary ? 'Yes, on some day' : 'No') },
      { label: 'Days', key: 'days', num: true },
      { label: 'Bookings', key: 'trips', num: true },
      { label: 'Distance (km)', key: 'km', num: true, render: (r) => fmt(r.km) },
    ], { compact: true, sortable: true, sortId: 'held', defaultSort: { key: 'last_day', dir: 'desc' } }));
    if (all) veh.body.append(el('p', 'cap', all));
  }

  footNow();
  pageFoot({ colophon: [windowLabel(), prof.person_id != null ? `p${prof.person_id}` : 'account not placed'] }, root);
}
/* The window by name and by its days, from the dates the server answered over
   (driver-overview 10): "This month" alone leaves "Dec to date or 30 days?". */
const whenOf = (prof) => windowNote(prof.window?.from, prof.window?.to);
/* A read two parts of the page need. The second asker of a path gets the answer
   the first one is waiting for, once; every ask after that, a save's redraw, is
   read again. */
function firstAnswer() {
  const held = new Map(); const asked = new Set();
  return (path) => {
    if (held.has(path)) { const p = held.get(path); held.delete(path); return p; }
    const p = api(path, { method: 'GET' });
    if (!asked.has(path)) held.set(path, p);
    asked.add(path); return p;
  };
}
/* CAN THIS DRIVER TAKE WORK, platform by platform (driver-overview 5). Three
   rows of pills answered it: a state, a "papers" pill and a bar, with no date,
   and the reader had to work out which one stopped him. One line a platform
   account now, with the reason and the day it was read. */
function standingLines(prof) {
  /* A role that may not read documents is sent an empty line for each: the whole
     Overview stopped on the first one, for Management (RUN, 2026-12-28). */
  const papers = new Map((prof.platform_compliance || []).filter(Boolean).map((c) => [c.platform, c.status]));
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
  ? [{ label: 'Licence and ID numbers', why: 'kept private: only the expiry dates are shown here' }] : []);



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
  const hrs = panel('Online Hours and Hours on a trip', 'Days with a reading of the hours online'); g0.append(hrs.panel);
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
  const daysAsked = w.from && w.to ? Math.round((Date.parse(`${w.to}T12:00:00Z`) - Date.parse(`${w.from}T12:00:00Z`)) / 864e5) + 1 : 0;
  const onTrip = k.hours_on_job_all_days ?? k.hours_on_job;
  const noOnline = k.hours_online_absent || 'no platform this driver works on reports when a driver is online';
  AKB.vHost.innerHTML = '';
  verdict(AKB.vHost, !worked ? { claim: `No booking ${inDates()}` }
    : { claim: `${countOf(+k.days_worked, 'day')} worked${onTrip == null ? '' : `, ${fmt(onTrip, 1)} hours of them on a trip`}`,
      sub: k.hours_online == null ? null : `${fmt(k.hours_online, 1)} hours online over ${countOf(+k.hours_days, 'day')} with a reading.` });
  const { shown, absent } = splitAbsent([
    worked ? { label: 'Days worked', hero: true, who: false, value: fmt(k.days_worked), sub: daysAsked >= k.days_worked ? `of ${countOf(daysAsked, 'day')}` : 'days with a booking' } : { label: 'Days worked', na: none },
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
      : { label: OPS.UTILIZATION, value: pct(k.utilisation_pct), sub: 'Hours on a trip, of Online Hours' },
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
      ? `No trip on any of the ${countOf(workedDays.length, 'day')} worked reports a distance. Nobody measured it: that is not zero kilometers.`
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
      : `${hourStr(r.first_hour)}\u2013${r.last_end_hour == null ? '?' : hourStr(r.last_end_hour)}${r.first_to_last_h ? ` <span class="dim" title="from the first request to the last drop-off">${fmt(r.first_to_last_h, 1)} h</span>` : ''}`) },
    { label: 'Trips Completed', key: 'completed', num: true, render: (r) => (idle(r) ? dash('no booking this day') : r.outcome_n ? fmt(r.completed) : dash(`${countOf(+r.trips, 'booking')}: the platform does not say how they ended`)) },
    ...(t.off ? [{ label: 'Not completed', key: 'cancelled', num: true, render: (r) => (off(r) == null ? dash('no outcome reported') : off(r) ? fmt(off(r)) : '0') }] : []),
    { label: 'Distance (km)', key: 'km', num: true, render: (r) => (r.km == null ? dash(idle(r) ? 'no trip this day' : 'no trip this day reports a distance') : fmt(r.km)) },
    { label: T.GROSS_REVENUE, key: 'revenue', num: true, render: (r) => (+r.revenue ? esc(money(r.revenue)) : dash(fareWhy(r))) },
    ...(t.on != null ? [{ label: OPS.ONLINE_HOURS, key: 'hours_online', num: true, render: (r) => (r.hours_online == null ? dash('no reading of the hours online this day') : `${fmt(r.hours_online, 1)} h`) }] : []),
    { label: OPS.HOURS_ON_TRIP, key: 'hours_on_job', num: true, render: (r) => (r.hours_on_job ? `${fmt(r.hours_on_job, 1)} h` : dash(idle(r) ? 'no trip this day' : 'no trip this day carries both a request and a drop-off time')) },
    ...(has((r) => r.plates) ? [{ label: 'Car', key: 'plates', render: (r) => cars(r).map((pl) => entity('vehicle', pl, pl)).join(', ') || dash('no booking this day names a car') }] : []),
    ...(has((r) => r.temp_max != null || r.precipitation > 0 || r.is_ramadan) ? [{ label: 'Weather and calendar', key: 'temp_max', render: (r) => [r.temp_max != null ? `${Math.round(r.temp_max)}\u00b0C` : null,
      r.precipitation > 0 ? 'rain' : null, r.is_ramadan ? 'Ramadan' : null].filter(Boolean).join(' \u00b7 ') || '' }] : []),
  ], { sortable: true, sortId: 'drvdays', defaultSort: { key: 'day', dir: 'desc' }, foot: {
    day: hides('BK') ? 'Total' : `Total, ${countOf(rows.filter((r) => !idle(r)).length, 'day')} worked`, completed: t.done == null ? '\u2014' : fmt(t.done), cancelled: fmt(t.off),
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
    { label: 'Distance (km)', key: 'km', num: true, render: (r) => (r.km == null ? '\u2014' : fmt(r.km)) },
    { label: 'First', key: 'first_trip_at', render: (r) => timeStr(r.first_trip_at) },
    { label: 'Last', key: 'last_trip_at', render: (r) => timeStr(r.last_trip_at) },
    { label: 'Main car that day', key: 'is_primary', render: (r) => (r.is_primary ? 'Yes' : 'No') },
  ], { sortable: true, sortId: 'custody', defaultSort: { key: 'day', dir: 'desc' } }));
  if (rows.length > shown.length || more) p.body.append(el('p', 'cap', `The ${fmt(shown.length)} most recent of ${fmt(total ?? rows.length)} days with a car.`));
}



/* ── tab: territory ──────────────────────────────────────────────────────── */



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
  const inc = panel(T.INCOME_STATEMENT, 'From what riders paid to what the fleet keeps', 'earn-income'); root.append(inc.panel);
  const now = panel('Where the Net Revenue is now', 'Each line is a place. Together they are the Net Revenue above', 'earn-now'); root.append(now.panel);
  const line = panel('Gross Revenue by day', null, 'earn-days'); root.append(line.panel);
  const pay = panel('How riders paid', 'Every booking of these dates, by the way it was paid', 'earn-paid'); root.append(pay.panel);
  const where = panel('What the platforms\u2019 own statements say', null, 'earn-where'); root.append(where.panel);
  const comp = panel('What Uber\u2019s pay was made of', 'As Uber itemizes it, for the weeks inside these dates', 'earn-parts'); root.append(comp.panel);
  const per = panel('Payout reports', 'One line for each report a platform sent about this driver', 'earn-periods'); root.append(per.panel);
  const absHost = el('div'); root.append(absHost);
  [inc.body, now.body, line.body, pay.body, where.body, comp.body, per.body].forEach(loading);

  const person = prof?.person_id ?? null;
  const target = person == null || !seesTarget() ? null : api(`/api/target/driver?person=${person}`).catch((err) => ({ _err: err }));
  const [e, daily, D, bw, pd] = await Promise.all([
    qAll('/api/driver/earnings', { id }), qAll('/api/driver/daily', { id }), readDriverMoney(id, prof),
    qAll('/api/driver/money-breakdown', { id }).catch((err) => ({ _err: err })),
    person == null ? null : qAll('/api/charging/driver', { person }).catch((err) => ({ _err: err }))]);
  const { k, mix, S, M, ctx, worked, bookingsN } = D;
  const F = M.figs;

  /* The verdict is Net Revenue; the tiles are the work behind it. */
  AKB.vHost.innerHTML = '';
  const kept = !F.gross.na && !F.net.na && F.gross.v ? (F.net.v / F.gross.v) * 100 : null;
  verdict(AKB.vHost, F.net.na
    ? { claim: worked ? `${T.NET_REVENUE} is not measured for these dates` : 'No booking in these dates', sub: `${F.net.na.charAt(0).toUpperCase()}${F.net.na.slice(1)}.` }
    : { claim: 'What this driver\u2019s trips brought in, after the platforms\u2019 commission', figure: F.net.text, unit: T.NET_REVENUE,
      sub: `Of ${F.gross.text} ${T.GROSS_REVENUE}${kept != null && kept <= 100 ? `, ${pct(kept, 1)} is the fleet\u2019s` : ''}. ${noTripsOn(M.rows) || ''}`.trim() });
  const doors = doorsOf(addressOf(prof, id)); const absent = [];
  const split = (tiles) => { const x = splitAbsent(tiles); absent.push(...x.absent); return x.shown; };
  const money1 = moneyTiles(D, { to: doors.money, pd, tipPct: e.tip_pct ?? null });
  const G = glanceGroups(AKB.tilesHost, [
    { key: 'work', name: GROUP.work, tiles: split(workTiles(D, { days: prof.window, to: doors, completedTo: doors.trips })) },
    { key: 'money', name: GROUP.money, tiles: split(money1) }]);
  if (target) target.then((d) => { const t = targetTile(d, `${href('driver', addressOf(prof, id))}`); if (t && !t.na && AKB.band.isConnected) G.fill('money', splitAbsent([...money1, t]).shown); });
  /* Worked, and no figure anywhere: said once, above everything. */
  if (worked && k.day_money == null && k.statement_fares == null && k.revenue == null && !(e.periods || []).length
    && e.fare == null && e.statement_cash == null && !statementCarriesMoney(S, prof, ctx)) {
    root.prepend(note(`${countOf(bookingsN, 'booking')} in these dates and no money on any of them: no fare, no statement and no payout has arrived. Every amount below is missing, not zero.`));
  }

  drawIncome(inc.body, M);
  /* An account on no person has no statement of ours, and Uber's own daily one
     may still say what it earned: said here, or the page would deny it. */
  if (F.net.na && Number(e.fare)) {
    inc.body.append(say(`Uber\u2019s own daily statements cover ${countOf(+e.statement_days, 'day')} of these dates: ${money(e.fare)} after its commission${Number(e.statement_cash) ? `, ${money(e.statement_cash)} of it already taken in cash` : ''}.`));
  }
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
    if (bw._err.status === 404) where.panel.remove();
    else { where.body.innerHTML = ''; where.body.append(say(`The platforms\u2019 statements could not be read: ${bw._err.message || 'no answer'}`, 'bad')); }
  } else if (!hasPlatformStatements(bw)) where.panel.remove();
  else drawPlatformStatements(where.body, bw);

  /* What Uber's pay was made of. A payout report that names its parts and puts
     no amount on any is not a breakdown, and noughts are not one either. */
  const parts = uberLines((e.components || []).filter((c) => c.amount != null));
  if (!parts.lines.length || (e.components || []).every((c) => !Number(c.amount))) {
    comp.panel.remove();
    if ((e.components || []).length || (bookingsN && M.rows.some((r) => r.platform === 'uber' && Number(r.riders_paid)))) {
      absent.push({ label: 'What Uber\u2019s pay was made of', why: (e.components || []).length
        ? ((e.components || []).some((c) => c.amount != null) ? 'Uber\u2019s report for these dates has AED 0.00 on every line it names' : 'Uber\u2019s report for these dates puts no amount on any of its lines') : 'Uber sends the parts once a week has closed, and no week inside these dates has one yet' });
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
    ...(has('rating') ? [{ label: 'Rider rating', key: 'rating', num: true, render: (r) => (r.rating ? Number(r.rating).toFixed(2) : '\u2014') }] : []),
  ], { sortable: true, sortId: 'periods', cards: true, cardLead: 'period_start', defaultSort: { key: 'period_start', dir: 'desc' },
    foot: rows.length > 1 ? { platform: 'Total', trips: rows.some((r) => r.trips != null) ? fmt(rows.reduce((a, r) => a + (+r.trips || 0), 0)) : '\u2014',
      earnings: '', counted: counted.length ? `<b>${esc(money(counted.reduce((a, r) => a + Number(r.counted), 0)))}</b>` : '\u2014', _s: '' } : null }));
  per.body.append(el('p', 'cap', 'Reports can overlap, so only \u201cIn these dates\u201d is added up. It is what the platform paid after its commission, not the Net Revenue above.'));
  if (e.running_week?.days) {
    per.body.append(el('p', 'cap', esc(`${dayStr(e.running_week.from)} to ${dayStr(e.running_week.to)} are not in Uber\u2019s reports yet: ${e.running_week.why}.`)));
  }
}


/* SERVICE QUALITY: does this driver complete the work, and drive safely?
   ─────────────────────────────────────────────────────────────────────────
   Rebuilt in Stage 5 (the UI audit, driver-quality 1-5). What it got wrong:

     "Harsh events 0" for a car whose tracker recorded no journey. The feed
     that raises the events never saw it driven, so 0 is not a measurement. The
     count and the rate per 100 km are both absent now, with one reason. Two
     different facts stay two: null journeys means no car was on record as this
     driver's, 0 means their cars were and the tracker recorded nothing.
     "+5.0 pts to 95%, the house threshold" read as "towards 95%". It says how
     far above or below the 95% target the rate is.
     "Did not complete, normalised across platforms" is the Cancellation Rate,
     and the reasons are the words every other page uses (bookingwords.js),
     with the platform's own code on hover.
     three panels saying "none" in three ways are one line. */
async function tabQuality(root, id, prof) {
  const AKB = glanceBand(root, whenOf(prof));
  loading(AKB.vHost);
  const g = el('div', 'grid g2'); root.append(g);
  const cx = panel('Bookings not completed, by reason', null, 'driver-not-completed'); g.append(cx.panel);
  const ev = panel('Driving alerts', 'From the tracker, on the days this driver held the car', 'driver-harsh'); g.append(ev.panel);
  const line = panel('Cancellations by day', null, 'driver-cancel-days'); root.append(line.panel);
  [cx.body, ev.body, line.body].forEach(loading);

  const [qy, k] = await Promise.all([qAll('/api/driver/quality', { id }), qAll('/api/driver/kpis', { id })]);
  /* Split, not summed. Main Power Lost is the tracker reporting its own power
     loss, and summed into this total it reads as something the driver did. The
     server marks each row; ui.js:splitAlerts reads the flag so no page keeps a
     copy of the word list. */
  const harsh = splitAlerts(qy.alerts || []);
  const worked = (+k.bookings || +k.trips || 0) > 0 || +k.days_worked > 0;
  const none = 'no booking in these dates';
  const known = +k.outcome_n || 0;
  const noOutcome = worked ? 'no platform here says how a booking ended' : none;
  const vsTarget = (v) => { const d = +(Number(v) - 95).toFixed(1); return d === 0 ? 'on the 95% target' : `${fmt(Math.abs(d), 1)} ${Math.abs(d) === 1 ? 'point' : 'points'} ${d > 0 ? 'above' : 'below'} the 95% target`; };

  /* Harsh driving: measured only where the tracker saw a car of theirs driven.
     An event with no journey is still an event, so a count above nought
     stands whatever the journeys say. */
  const rate = alertRateFigure(qy);
  const blind = harsh.drivingN ? null
    : qy.telematics_journeys === null ? 'no car is on record as this driver\u2019s on any day of these dates, so no driving alert could be tied to them. That is not a clean record'
      : qy.telematics_journeys === 0 ? 'the tracker recorded no journey of this driver\u2019s cars in these dates' : null;
  const base = qy.fleet_alerts_per_100km;
  const times = rate.measured && base > 0 ? rate.value / base : null;
  const rt = ratingTrend(k);
  const { shown, absent } = splitAbsent([
    k.completion_pct == null ? { label: 'Completion Rate', na: noOutcome }
      : { label: 'Completion Rate', hero: true, who: false, value: pct(k.completion_pct, 1), sub: `${fmt(k.completed)} of ${countOf(known, 'booking')} \u00b7 ${vsTarget(k.completion_pct)}` },
    k.cancel_pct == null ? { label: 'Cancellation Rate', na: noOutcome }
      : { label: 'Cancellation Rate', value: pct(k.cancel_pct, 1), sub: `${fmt(+k.not_completed || 0)} of ${countOf(known, 'booking')}` },
    rt ? { label: rt.label, html: rt.html, sub: rt.sub } : { label: 'Rider rating', na: 'no platform has sent a rating for this driver' },
    k.acceptance_rate == null ? { label: 'Acceptance Rate', na: 'no platform here says how many offers this driver took' }
      : { label: 'Acceptance Rate', value: pct(k.acceptance_rate * 100), sub: 'the platform\u2019s own figure' },
    blind ? { label: 'Driving alerts', na: blind }
      : { label: 'Driving alerts', value: fmt(harsh.drivingN), sub: !harsh.classified && harsh.total ? 'this feed does not mark tracker faults, so some may be among them' : qy.alert_km ? `over ${fmt(qy.alert_km)} km` : 'braking, acceleration, cornering and speed' },
    blind || !rate.measured ? { label: 'Driving alerts per 100 km', na: blind || String(rate.title || '').replace(/^Not measured\. /, '') || 'nothing says how far these cars drove while the tracker was reporting' }
      : { label: 'Driving alerts per 100 km', value: rate.text, sub: base == null ? 'the fleet\u2019s own rate is not known' : `fleet ${fmt(base, 1)}${times == null ? '' : times >= 1.05 ? ` \u00b7 ${fmt(times, 1)} times the fleet` : times <= 0.95 ? ` \u00b7 ${pct((1 - times) * 100)} below the fleet` : ' \u00b7 level with the fleet'}` },
  ]);
  AKB.vHost.innerHTML = '';
  verdict(AKB.vHost, k.completion_pct == null
    ? { claim: worked ? `How the ${countOf(+(k.bookings ?? k.trips), 'booking')} ended is not known` : `No booking ${inDates()}`,
      sub: worked ? 'No platform here says whether a booking was completed or cancelled.' : 'Nothing here can be measured. That is not a clean record.' }
    : { claim: `${+k.not_completed || !known ? `${pct(k.completion_pct, 1)} of bookings completed` : `Every one of ${countOf(known, 'booking')} completed`}, ${vsTarget(k.completion_pct)}` });
  if (shown.length) glance(AKB.tilesHost, shown);

  /* WHY THEY DID NOT COMPLETE. One line an ending, in the words the register
     of bookings uses, over the bookings whose platform says how they ended. */
  const cancels = qy.cancels || [];
  const lost = cancels.reduce((a, c) => a + (+c.n || 0), 0);
  if (!cancels.length) cx.panel.remove();
  else {
    const by = new Map();
    cancels.forEach((c) => {
      const w = outcomeWord(c.status) || 'Reason not given';
      if (!by.has(w)) by.set(w, { why: w, n: 0, plats: new Set(), raw: [] });
      const r = by.get(w); r.n += +c.n || 0; r.plats.add(c.platform); r.raw.push(`${sourceLabel(c.platform)}: ${c.status}`);
    });
    const rows = [...by.values()].sort((a, b) => b.n - a.n);
    cx.body.innerHTML = '';
    cx.body.append(tableFrom(rows, [
      { label: 'Reason', key: 'why', render: (r) => `<span title="${esc(`the platform\u2019s own word: ${r.raw.join(', ')}`)}">${esc(r.why)}</span>` },
      { label: 'Platform', key: 'plats', render: (r) => [...r.plats].map((p) => chanChip(p)).join(' ') },
      { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
      ...(known ? [{ label: 'Of all bookings', key: '_s', num: true, render: (r) => pct((r.n / known) * 100, 1) }] : []),
    ], { compact: true, foot: { why: 'Total', plats: '', n: fmt(lost), ...(known ? { _s: pct((lost / known) * 100, 1) } : {}) } }));
  }

  if (!(qy.alerts || []).some((r) => r.n)) ev.panel.remove();
  else {
    ev.body.innerHTML = '';
    const rows = qy.alerts.filter((r) => r.n);
    ev.body.append(tableFrom(rows, [
      /* A device-side type is badged on its own row rather than dropped: it
         happened to this person's car, it is worth seeing, and it is not one
         of the harsh events counted above. */
      { label: 'Alert', key: 'alert_type', render: (r) => esc(typeLabel(r.alert_type)) + (r.device === true ? ` ${pill('tracker fault', 'warn')}` : '') },
      { label: 'Events', key: 'n', num: true },
      { label: 'Last one', key: 'latest', render: (r) => dtStr(r.latest) },
    ], { compact: true, foot: { alert_type: harsh.deviceN ? 'Driving alerts, tracker faults left out' : 'Total', n: fmt(harsh.drivingN), latest: '' } }));
  }

  /* Which day, only where a day has one to show. */
  const cd = (qy.cancel_daily || []).filter((d) => d.trips > 0);
  const bad = cd.filter((d) => d.cancelled > 0);
  if (!bad.length) line.panel.remove();
  else {
    line.body.innerHTML = '';
    barChart(line.body, cd.map((d) => ({ label: dayStr(d.day), cancelled: d.cancelled })),
      { x: 'label', y: 'cancelled', color: '--ink', valueFmt: (v) => fmt(v) });
    line.body.append(el('p', 'cap', `${countOf(cd.reduce((a, d) => a + d.cancelled, 0), 'booking')} not completed, on ${fmt(bad.length)} of ${countOf(cd.length, 'day')} worked.`));
  }
  /* What there is nothing of is one line, and it says measured nothings only. */
  const clean = [];
  if (!cancels.length && known && cd.length) clean.push(`No booking was cancelled, declined or missed on any of the ${countOf(cd.length, 'day')} worked.`);
  if (!blind && !harsh.drivingN) clean.push('The tracker raised no driving alert.');
  if (clean.length) root.append(say(clean.join(' ')));
  if (!g.children.length) g.remove(); else if (g.children.length === 1) g.classList.remove('g2');
  notMeasured(root, absent);
  pageFoot({ basis: 'Rates are over the bookings whose platform says how they ended. Driving alerts are counted only on the days this driver held the car.', colophon: [windowLabel()] }, root);
}

/* ── #driver/quality under the page contract ─────────────────────────────── */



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
  pay: 'This tab reads a whole month, not the dates chosen.',
};

export function emptyWindowNote(prof, tab) {
  const span = prof?.span;
  /* Only a MEASURED nought. A profile with no span at all is a different
     fault, and saying "no trip" about it would be a guess. */
  if (!span || span.trips == null || +span.trips > 0) return null;
  const { evTrips, lastEver, accounts } = personRecord(prof);
  const tail = EMPTY_WINDOW_TAIL[tab] ? ` ${EMPTY_WINDOW_TAIL[tab]}` : '';
  /* Never worked anywhere is a different fact from quiet in this window, and
     the reader's next step differs: widen the dates, or look at the accounts. */
  if (!evTrips && !lastEver) {
    return `No platform has ever reported a booking for this driver, in these dates or before. They hold ${countOf(accounts, 'platform account')}.${tail}`;
  }
  const t = lastEver ? Date.parse(lastEver) : NaN;
  const ago = Number.isFinite(t) ? Math.floor((Date.now() - t) / 864e5) : null;
  const when = lastEver ? `The last was on ${dateStr(lastEver)}${ago != null && ago > 0 ? `, ${countOf(ago, 'day')} ago` : ''}` : 'No booking on record carries a date';
  return `No booking of this driver ${inDates()}. ${when}${evTrips ? `, of ${countOf(evTrips, 'booking')} on record` : ''}. Choose wider dates to see the work.${tail}`;
}

const TABS = { overview: tabOverview, activity: tabActivity, territory: renderDriverPlaces,
  earnings: tabEarnings,
  /* Complaints about this driver, last on Quality (RUN, 2026-12-28): their own
     module, read when the tab is opened. */
  quality: async (root, id, prof) => { const out = await tabQuality(root, id, prof); if (prof?.person_id != null && root.isConnected) await (await import('./complaints.js')).complaintsPanel(root, { person: prof.person_id }); return out; }, record: renderDriverRecord,
  money: renderDriverLedger, trips: renderDriverTrips,
  /* Read when it is opened: the pay page brings its own parts, and nine tabs
     of ten do not need them. */
  pay: async (...a) => (await import('./driverpay.js')).renderDriverPayTab(...a),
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
    /* The mobile HR set, the fleet and which accounts are whose: Add drivers,
       "One driver's record" (RUN, 2026-12-28). It had no way in from here. */
    const record = ` \u00b7 <a class="lnk" href="${href('driver-sheet', 'one', String(prof.person_id))}">mobile, fleet and accounts</a>`;
    prof._asked = { category: qAll(`/api/driver-category/${encodeURIComponent(prof.person_id)}/history`) };
    prof._asked.category.then((h) => put(h.current?.category
        ? `Category ${catBadge(h.current, { next: h.next })} ${h.tier !== undefined ? tierBadge(h.tier) : ''} \u00b7 <a class="lnk" href="${href('driver-category')}">every driver\u2019s category</a>${record}`
        : `Category: not set. <a class="lnk" href="${href('driver-category')}">Set it on Driver category</a>${record}`))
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
  prof._asked = { ...prof._asked, live: qAll('/api/status/driver', { id }) };
  prof._asked.live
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
    /* "Uber 0 bookings" was printed over the null a role without bookings gets. */
    const each = accs.map((a) => `${sourceLabel(a.platform)}${a.trips == null && hides('BK') ? '' : ` ${countOf(+a.trips || 0, 'booking')}`}`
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
