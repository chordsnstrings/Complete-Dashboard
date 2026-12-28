/* ── the other half of the market ─────────────────────────────────────────
   Every page in this product measures demand. Nothing measured supply, because
   until the availability collector landed there was nothing to measure it
   with — and the number turns out to be the largest in the business: across
   the six busiest drivers on production, 78–83% of their online time was spent
   available with no booking.

   The page answers one question — how much of the time drivers are online on
   Uber carries a trip, and when is the rest lost? — and is laid out as the
   audit's mockup of 2026-12-24 draws it (side stage, 2026-12-25):

     the answer line and what to do about it (answers.js)
     00  Utilization (with the online hours under it), Idle Time, Bookings per
         Online Hour, the driver wait, and the cost of idle time — which
         nothing records
     01  bookings per online hour, by weekday and hour
     02  online hours against hours on a trip, by hour of day
     03  the same rate, by hour of day alone
     04  where drivers wait after a drop-off
     05  how all of this is measured
     †   what the page cannot say

   WHEN is this page's half. WHERE, per car, is #optimise's ("Where cars
   wait"), which drew the same heat map until 2026-12-25 and now links here.
   The two pages also printed a wait under one name with two values —
   13,874.7 h here (per driver, gaps under 6 h) and 5,811 h there (per car,
   gaps up to 4 h). They are two measures, so terms.js gives them two names
   and each page says which it is and links to the other. */
import { el, esc, panel, loading, note, tableFrom, fmt, empty, foldRows,
  plural, countOf, dayStr, sourceLabel, glance, secHead, absenceBand, pageFoot, legendHtml } from './ui.js';
import { unread } from './access.js';
import { gapBars } from './charts.js';
import { q, href, windowLabel, state } from './data.js';
import { OPS, OPS_DEF, areaName } from './terms.js';
import { hourEnds } from './hourrates.js';
/* ANS: the page's answer line and Act-on strip (answers.js). */
import { answer } from './answers.js';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const hh = (h) => `${String(h).padStart(2, '0')}:00`;

/* The grid. Not the existing heatmap with a second colour bolted on: this
   draws the RATIO — bookings per online hour — because that is the thing a
   shift plan can act on, and because the two raw counts are on scales that
   cannot share a legend (driver-hours run to hundreds, bookings to tens).

   A cell with no supply data is not a cell with no supply. Uber serves 31 days
   of availability; before the collector started there is demand and nothing to
   compare it against, and those cells are left blank rather than drawn as an
   infinitely under-supplied hour.

   ROUND BANDS (side stage, 2026-12-25). The cuts were the quintiles of the
   window's own hours, so the legend read "< 0.48 < 0.65 < 0.74 < 0.83": exact,
   different in every window, and nothing a person can hold in his head. The
   quintiles existed because 0.5 and 1 times the median had drawn the grid in
   one colour, at a spread of 0.21 to 0.73. The spread is wider now: production,
   26 Nov to 25 Dec 2026, runs 0.13 to 1.24 with quarters at 0.54, 0.68 and
   0.81, so four fixed bands split the week and mean the same thing in every
   window. */
const BANDS = [[0.5, 'under 0.5'], [0.75, '0.5 to 0.75'], [1, '0.75 to 1'], [Infinity, '1 or more']];
const bandOf = (r) => (r === 0 ? 0 : 1 + BANDS.findIndex(([top]) => r < top));
function balanceGrid(host, cells) {
  const by = new Map(cells.map((c) => [`${c.dow}|${c.h}`, c]));
  if (!cells.some((c) => c.jobs_per_online_h != null && c.online_h >= 1)) {
    return empty(host, 'No hour of the week has an online hour on a typical day in these dates.');
  }
  const wrap = el('div', 'sup-grid');
  const head = el('div', 'sup-row sup-head');
  head.innerHTML = '<i></i>' + Array.from({ length: 24 }, (_, h) =>
    `<b>${h % 3 === 0 ? String(h).padStart(2, '0') : ''}</b>`).join('');
  wrap.append(head);
  /* b1..b4 are the ramp's four steps after "none"; b5 is its darkest. */
  const step = [0, 1, 2, 3, 5];
  for (let d = 0; d < 7; d++) {
    const row = el('div', 'sup-row');
    row.innerHTML = `<i>${DOW[d]}</i>` + Array.from({ length: 24 }, (_, h) => {
      const c = by.get(`${d}|${h}`);
      /* Two blanks, two reasons: nobody was recorded online in this hour, or
         too little for a rate. Both said "no availability collected". */
      if (!c || c.online_h < 1) {
        return `<span class="sup-c none" title="${DOW[d]} ${hh(h)}: ${c && c.online_h > 0 ? `${fmt(c.online_h, 1)} of an online hour on a typical one, too little for a rate`
          : 'no online time recorded'}"></span>`;
      }
      const r = c.jobs_per_online_h ?? 0;
      return `<span class="sup-c b${step[bandOf(r)]}"${bandOf(r) === 0 ? ' aria-label="no bookings"' : ''} data-slot="${d}/${h}" title="${DOW[d]} ${hh(h)}: ${Number(r).toFixed(2)} bookings per online hour. `
        + `On a typical one, ${fmt(c.online_h, 1)} hours online, ${fmt(c.jobs, 1)} bookings, ${fmt(c.idle_h, 1)} hours idle `
        + `(over ${c.occurrences} ${plural(c.occurrences, 'week')})"></span>`;
    }).join('');
    wrap.append(row);
  }
  /* A cell opens the hour itself (#slot), as the heat map this replaced on
     #optimise did. One listener on the grid, not 168. */
  wrap.addEventListener('click', (e) => {
    const c = e.target.closest?.('[data-slot]');
    if (c) location.hash = href('slot', ...c.dataset.slot.split('/'));
  });
  host.append(wrap);
  const lg = el('div', 'lgnd sup-lgnd');
  lg.innerHTML = '<span><i class="sw b0"></i>none (▾)</span>'
    + BANDS.map(([, words], i) => `<span><i class="sw b${step[i + 1]}"></i>${words}</span>`).join('')
    + '<span><i class="sw none"></i>under one online hour</span>';
  host.append(lg);
}

const NO_WAITS = (areas) => (areas.failed ? 'The waits by area did not load.'
  : 'No area has five waits in these dates. A wait runs from a drop-off to the same driver account\u2019s next request, under six hours later.');

export async function renderSupply(root) {
  root.innerHTML = '';
  /* The 00 band holds tiles and no statement: the answer line above #view is
     the page's sentence, and printing "77% of the hours drivers are online,
     nobody is in the car" under "3,103 of 4,036 online driver-hours carried
     nobody (77%)" said it twice before any figure (the audit's second row).
     Where nothing was collected the reason stands here in full. */
  const band = el('section', 'cband');
  band.append(secHead('00', 'At a glance', `${windowLabel()} \u00b7 Uber`)); root.append(band);
  const vHost = el('div'); band.append(vHost);
  const tilesHost = el('div');
  band.append(tilesHost);
  const gridP = panel('Bookings per Online Hour, by weekday and hour',
    'The stronger the shade, the more bookings an online hour brought.', 'supply-grid');
  root.append(gridP.panel);
  const weekP = panel('Online Hours and Hours on a trip, by hour of day', 'The space above the line is idle time.', 'supply-week');
  const buyP = panel('Bookings per 100 online hours, by hour of day', 'Each hour against the average of all these dates.', 'supply-buys');
  const g = el('div', 'grid g2'); g.append(weekP.panel, buyP.panel); root.append(g);
  const areaP = panel('Where drivers wait after a drop-off',
    /* The wait follows the chips like everything else; "all platforms" was
       printed over Bolt's waits alone (review, 2026-12-25). */
    `From the drop-off to the next request on the same driver account, ${state.platform ? `${sourceLabel(state.platform)} only` : 'all platforms'}.`, 'supply-areas');
  root.append(areaP.panel);
  [gridP.body, areaP.body].forEach(loading);

  const [bal, areas] = await Promise.all([
    q('/api/supply/balance'),
    /* A request that failed is not a fleet that waited nowhere. */
    q('/api/supply/areas').catch(() => ({ areas: [], failed: true })),
  ]);
  answer(root, 'supply', { bal, areas });

  /* ── two different nothings, and they need two different sentences ──────
     This note used to say one thing whatever the reason: that Uber serves the
     last 31 days and nothing older, so the page fills in going forward and
     cannot be backfilled past that. That is true of a window that predates the
     collector and it is false of #supply?platform=bolt, which is the case the
     chip fix on /api/supply/balance made reachable. Bolt is not waiting for a
     backfill: driver_timeline_event carries platform 'uber' and nothing else
     (src/sources/uber_timeline.js writes SRC = 'uber' at :29 and stamps it on
     every row at :143), so there is no Bolt availability feed to be inside or
     outside a window of, and there will not be one until somebody writes a
     Bolt collector. An operator reading the old sentence under a Bolt chip
     would have waited for data that is never coming.

     The route now says which of the two it is — `uncovered.reason`, either
     'outside-window' or 'no-feed' — and names the platforms the feed does
     carry, read from the table rather than asserted here, so this page cannot
     drift from what was actually collected. A false reason is worse than a
     bare dash, because a reader acts on it. */
  const why = bal.uncovered || null;
  /* Through sourceLabel, because these are database keys — the platform column
     stores 'uber', and a sentence printed at an operator says Uber. */
  const feeds = (why?.platforms || []).map(sourceLabel);
  const feedList = feeds.length === 0 ? 'no platform at all'
    : feeds.length === 1 ? feeds[0]
      : `${feeds.slice(0, -1).join(', ')} and ${feeds[feeds.length - 1]}`;
  /* Four reasons, because there are four ways to have no denominator and each
     one sends an operator somewhere different. Two of them were a single
     sentence about Uber's 31-day retention: a window in the FUTURE was told its
     days "cannot be backfilled past that", and so was a window holding events
     that simply never closed a span. Neither is a retention fact.

     The empty-feed case gets its own wording too. `feedList` renders an empty
     list as "no platform at all", which inside "the availability feed carries
     no platform at all and nothing else" reads as a rendering fault rather
     than as the true and quite different statement that no channel has ever
     filed availability to this instance. */
  const uncoveredWhy = why?.reason === 'no-feed'
    ? (why.feed_empty
      ? 'Driver availability has never been collected on this instance. No channel files it, so '
        + 'there are no online hours to measure: the window is not quiet, it was not recorded. The '
        + 'bookings on the other pages are real; the hours they would be divided by were never '
        + 'recorded.'
      : 'Driver availability is not collected for this selection at all. The availability feed '
        + `carries ${feedList} and nothing else, so there is no supply here to be busy or idle — `
        + 'this is an unmeasured window rather than a quiet one, and no backfill will fill it in. '
        + 'The jobs on the other pages are real; the online hours they would be divided by were '
        + 'never recorded.')
    : why?.reason === 'not-yet'
      ? 'These dates are in the future, so there is nothing collected for it yet — not a gap in '
        + 'the record, just days that have not happened.'
      : why?.reason === 'no-span'
        ? 'Availability events were recorded in these dates but none of them close a shift — a '
          + 'driver who went online and has not gone offline, or a single event with nothing to '
          + 'pair it with. There is no online-hours figure to divide the bookings by, and widening '
          + 'the range is what usually resolves it.'
        : 'Driver availability has not been collected for these dates. Uber serves the last 31 '
          + 'days and nothing older, so this page fills in from the day collection '
          + 'started and cannot reach further back.';
  if (!bal.covered) vHost.append(note(uncoveredWhy, 'warn'));
  /* The span the rate is actually over. Uber serves about 31 days of
     availability and nothing older, so on a 12-month range these figures
     describe a month of it — and said without that, widening the range looked
     like the fleet getting busier. */
  else if (bal.measured && bal.measured.narrower_than_window) {
    vHost.append(note(`Uber reports online time only from ${dayStr(bal.measured.from)}, so every figure in hours here `
      + `covers ${countOf(bal.measured.days, 'day')}, not the whole range chosen above.`));
  }

  gridP.body.innerHTML = '';
  balanceGrid(gridP.body, bal.cells);
  /* Ranked on the RATIO, not on idle hours: the most idle hours are on
     Thursday evening, which is also the busiest of the week, and telling an
     operator to cut his peak is the wrong instruction. */
  const { best, worst } = hourEnds(bal.cells);
  if (best && worst && best !== worst) {
    const ends = el('p', 'cap', esc(`Best, of hours with 3 or more online hours on a typical day: ${DOW[best.dow]} ${hh(best.h)}, ${Number(best.jobs_per_online_h).toFixed(2)} bookings per online hour. `
      + `Weakest: ${DOW[worst.dow]} ${hh(worst.h)}, ${Number(worst.jobs_per_online_h).toFixed(2)}. `
      + 'Click an hour to see who worked it.'));
    ends.dataset.fx = 'keep'; gridP.body.append(ends);
  }
  supplyBlocks({ bal, areas, tilesHost, weekP, buyP });

  areaP.body.innerHTML = '';
  const A = areas.areas || [];
  if (!A.length) {
    empty(areaP.body, NO_WAITS(areas));
  } else {
    /* The waits whose drop-off names no area were the table's TOP row
       ("(unrecorded)", 1,232.2 h): the largest place on the list was no place.
       They are still counted, in the table's foot, under the named areas and
       above the total they belong to. */
    const named = A.filter((r) => areaName(r.area) !== OPS.NO_AREA);
    const un = A.find((r) => areaName(r.area) === OPS.NO_AREA);
    const S = (k) => A.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const cell = (r) => ({ waits: fmt(r.waits), median_wait_min: `${fmt(r.median_wait_min)} min`,
      mean_wait_min: `${fmt(r.mean_wait_min)} min`, waiting_h: `${fmt(r.waiting_h, 1)} h` });
    const tbl = tableFrom(named.length ? named : A, [
      { label: 'Area', key: 'area', render: (r) => esc(areaName(r.area)) },
      { label: 'Waits', key: 'waits', num: true },
      { label: 'Median wait', key: 'median_wait_min', num: true, render: (r) => `${fmt(r.median_wait_min)} min` },
      { label: 'Average wait', key: 'mean_wait_min', num: true, render: (r) => `${fmt(r.mean_wait_min)} min` },
      { label: 'Hours waited', key: 'waiting_h', num: true, render: (r) => `${fmt(r.waiting_h, 1)} h` },
    ], { sortable: true, sortId: 'suparea', defaultSort: { key: 'waiting_h', dir: 'desc' },
      foot: [un && named.length ? { area: OPS.NO_AREA, ...cell(un) } : null,
        { area: `All ${countOf(named.length || A.length, 'area')}${un && named.length ? ' and the unnamed' : ''}`, waits: fmt(S('waits')),
          /* The average of all of them is their hours over their count; a
             median of medians is not a median, so that cell stays empty. */
          median_wait_min: '', mean_wait_min: S('waits') ? `${fmt((S('waiting_h') * 60) / S('waits'))} min` : '',
          waiting_h: `${fmt(S('waiting_h'), 1)} h` }] });
    foldRows(areaP.body, tbl, { shown: 12, total: named.length || A.length, noun: 'area', key: 'supply-areas' });
  }

  const how = panel('How this is measured', null, 'supply-how');
  root.append(how.panel);
  how.body.append(...[
    `${OPS.UTILIZATION}: ${OPS_DEF[OPS.UTILIZATION]}`, `${OPS.IDLE_TIME}: ${OPS_DEF[OPS.IDLE_TIME]}`,
    `${OPS.PER_ONLINE_HOUR}: ${OPS_DEF[OPS.PER_ONLINE_HOUR]}`, bal.basis,
    A.length ? `${OPS.DRIVER_WAIT}: ${areas.basis}` : null,
  ].filter(Boolean).map((t) => el('p', 'cap', esc(t))));

  supplyAbsence(root, bal, areas);
  const links = el('p', 'cap');
  links.dataset.fx = 'keep';
  links.innerHTML = `See also: <a class="lnk" href="${href('optimise')}">Where cars wait</a>, per car and with moves to make; `
    + `<a class="lnk" href="${href('demand')}">When bookings come in</a>; `
    + `<a class="lnk" href="${href('capacity')}">Driver cover</a> for next month.`;
  root.append(links);
  pageFoot({ colophon: [windowLabel(), bal.covered ? `${fmt(bal.totals.online_h)} online hours` : 'no availability collected'] }, root);
}

/* ── the tiles and the two hour-of-day charts ──────────────────────────────
   Every tile built on online hours is ABSENT with the reason when none were
   collected. The charts read the same per-occurrence cells the heat map does,
   summed by hour of day: 02's online hours are bars and the hours on a trip a
   line over them, because charts.js has no stacked column. */
function supplyBlocks({ bal, areas, tilesHost, weekP, buyP }) {
  const t = bal.totals || {};
  const A = areas.areas || [];
  const waited = A.reduce((a, r) => a + (+r.waiting_h || 0), 0);
  const waits = A.reduce((a, r) => a + (+r.waits || 0), 0);
  const off = 'no online time was collected for this selection; the reason is above';
  /* A tenth where a whole hour would round a figure away: 4 of 27 hours was 3.6 of 27.1. */
  const hrs = (v) => `${fmt(v, +t.online_h < 100 ? 1 : 0)} h`;
  const ok = bal.covered && t.online_h != null;
  /* On-job over online, one decimal: the server's idle_pct is rounded to a
     whole number, and 100 less a rounded share is not the share. */
  const util = ok && +t.online_h > 0 && t.on_job_h != null ? (100 * t.on_job_h) / t.online_h : null;
  glance(tilesHost, [
    util != null ? { label: OPS.UTILIZATION, value: `${util.toFixed(1)}%`, hero: true, sub: `${hrs(t.on_job_h)} on a trip of ${hrs(t.online_h)} online` }
      : { label: OPS.UTILIZATION, hero: true, na: off },
    ok && t.idle_h != null ? { label: OPS.IDLE_TIME, value: hrs(t.idle_h), sub: util != null ? `${(100 - util).toFixed(1)}% of the hours online` : null }
      : { label: OPS.IDLE_TIME, na: off },
    ok && t.jobs_per_online_h != null ? { label: OPS.PER_ONLINE_HOUR, value: Number(t.jobs_per_online_h).toFixed(2), sub: `${fmt(t.jobs)} Uber bookings` }
      : { label: OPS.PER_ONLINE_HOUR, na: off },
    A.length ? { label: OPS.DRIVER_WAIT, value: `${fmt(waited, 1)} h`, sub: `${countOf(waits, 'wait')} under 6 hours each` }
      : { label: OPS.DRIVER_WAIT, na: areas.failed ? unread('/api/supply/areas', 'the waits did not load') : 'no area has five waits in these dates' },
    { label: 'Cost of idle time', na: 'no wage, fuel or charging cost per online hour is recorded' },
  ]);
  const cells = bal.cells || [];
  const byHour = Array.from({ length: 24 }, (_, h) => {
    const mine = cells.filter((c) => +c.h === h);
    const online = mine.reduce((a, c) => a + (+c.online_h || 0), 0);
    const job = mine.reduce((a, c) => a + (+c.on_job_h || 0), 0);
    const jobs = mine.reduce((a, c) => a + (+c.jobs || 0), 0);
    return { x: hh(h), online: online || null, job, none: !online, per100: online >= 1 ? (100 * jobs) / online : null };
  });
  if (!bal.covered || !cells.length) {
    empty(weekP.body, 'No online time was collected for this selection, so there are no hours to draw.');
    empty(buyP.body, 'No online time was collected for this selection, so there is nothing to divide by.');
    return;
  }
  gapBars(weekP.body, byHour, { x: 'x', y: 'online', label: 'hours online', color: '--grey', gapKey: 'none',
    gapLabel: 'no online time collected for this hour', bucketNoun: 'hours', inProgress: false,
    secondary: 'job', secondaryLabel: 'hours on a trip', secondaryLine: { color: '--ink', label: 'on a trip' },
    valueFmt: (v) => `${fmt(v, 1)} h` });
  weekP.body.insertAdjacentHTML('beforeend', legendHtml([['lg-grey', 'hours online'], ['lg-ink', 'hours on a trip']]));
  const gap = byHour.filter((r) => r.online).sort((a, b) => (b.online - b.job) - (a.online - a.job))[0];
  weekP.body.append(el('p', 'cap', esc(`One typical week, its seven days added together.${gap
    ? ` Most idle time at ${gap.x}: ${fmt(gap.online, 1)} hours online, ${fmt(gap.job, 1)} on a trip.` : ''}`)));
  const mean = t.jobs_per_online_h != null ? 100 * t.jobs_per_online_h : null;
  gapBars(buyP.body, byHour.map((r) => ({ ...r, per100: r.per100 == null ? null : +r.per100.toFixed(1), mean, gone: r.per100 == null })),
    { x: 'x', y: 'per100', label: 'bookings per 100 online hours', color: '--ink', gapKey: 'gone',
      gapLabel: 'fewer than one online hour, so no rate', bucketNoun: 'hours', inProgress: false,
      secondary: mean != null ? 'mean' : null, secondaryLabel: 'average of these dates', secondaryLine: mean != null ? { color: '--grey', label: 'average' } : null,
      valueFmt: (v) => fmt(v, 1) });
  if (mean != null) {
    buyP.body.insertAdjacentHTML('beforeend', legendHtml([['lg-ink', 'bookings per 100 online hours'], ['lg-grey', `average of these dates, ${fmt(mean, 1)}`]]));
  }
}
function supplyAbsence(root, bal, areas) {
  const unnamed = (areas.areas || []).find((r) => areaName(r.area) === OPS.NO_AREA);
  const feeds = (bal.uncovered?.platforms || []).map(sourceLabel);
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Idle time off Uber', hl: true, fig: null, none: 'Not collected',
      /* Not "only Uber reports it": Bolt's state log says when a driver goes on
         and off too (COVERAGE, getFleetStateLogs), and nothing here reads it. */
      why: `Only ${feeds.length ? feeds.join(', ') : 'Uber'}\u2019s online times are collected here.` },
    { label: 'Why a driver was idle', fig: null, none: 'Not reported',
      why: 'No platform says whether a trip was offered and refused.' },
    { label: 'Waits with no area', fig: unnamed ? `${fmt(+unnamed.waiting_h, 1)} h` : (areas.areas || []).length ? 'None' : null, none: 'No wait to count',
      why: unnamed ? `${countOf(unnamed.waits, 'wait')}. The drop-off address names no area. Counted in the table.`
        : (areas.areas || []).length ? 'Every wait counted in these dates has an area.' : NO_WAITS(areas) },
  ]);
}
