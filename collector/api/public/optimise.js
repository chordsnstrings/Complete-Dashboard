/* Where cars wait, and what to move.
   ─────────────────────────────────────────────────────────────────────────
   Every other page here reports what happened. This one exists to be acted on
   before the next shift, against one objective the operator stated plainly:
   the most trips for the least downtime.

   Rebuilt in the side stage (2026-12-25) from the audit's mockup, because the
   page measured everything and told nobody what to do. Its order now:

     00  the median wait, the hours waited, the ones near a charger, the best
         and the weakest hour, the bookings with no car freed nearby
     01  the longest waits, by area and hour
     02  free cars against bookings, by area — two labelled columns and a word,
         where "Ink runs short; grey piles up" had left it to the colour
     03  suggested moves: this hour, from here to there
     04  the two tables the moves are read from
     05  drop-offs by weekday and hour, and how often against how long
     †   what the page cannot say

   WHEN to be online is #supply's question ("Online time"). This page drew the
   same heat map until 2026-12-25; it keeps the best and the weakest hour, off
   the same rule (hourrates.js), and links to the map.

   Two measurements, and the page is careful which it leads with.

     The CAR's own wait — the minutes between one drop-off and that car's next
     request — is name-proof. It follows a plate, so it does not care what the
     two addresses were called.

     The AREA arithmetic — bookings starting where no car had just finished —
     is easier to act on and is wrong in a specific way this page has to say
     out loud: Terminal 3 is written both "Dubai Int'l Airport" and "Al
     Garhoud", so one ranks as short of cars and the other as full of them. The
     pair is marked in its rows, and no move is suggested between the two.

   Nothing on this page is generated: the sentences are composed from the same
   figures the tables show, so a reader can check any claim against the row
   under it. */
import { el, esc, panel, loading, tableFrom, note, verdict, plural, countOf,
  sourceLine, sourceLabel, money, glance, glanceBand, bandTiles, absenceBand, pageFoot, foldRows } from './ui.js';
import { unread } from './access.js';
import { fmt, empty, heatmap, scatter } from './charts.js';
import { q, href, windowLabel, state } from './data.js';
import { OPS, areaName } from './terms.js';
import { hourEnds, medianGain } from './hourrates.js';

const NO_WAITS = 'No area and hour in these dates has three waits of up to four hours';
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const D3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const hh = (h) => `${String(h).padStart(2, '0')}:00`;
const when = (r) => `${D3[r.dow]} ${hh(r.h)}`;
/* A sort key for "Day and hour": Mon 09:00 before Mon 10:00 before Tue. */
const whenKey = (r) => r.dow * 24 + r.h;

/* Which other names an area goes by. charging_aliases is the one list the
   server holds of a place written more than one way: the airport's charger is
   addressed as "Al Garhoud" and as "Dubai Int'l Airport". */
export function twinsOf(aliases) {
  const m = new Map();
  for (const a of aliases || []) for (const w of a.written || []) m.set(String(w).toLowerCase(), a.written.filter((x) => x !== w));
  return (area) => m.get(String(area).toLowerCase()) || [];
}

/* THE MOVES: in one hour of one weekday, the area with cars to spare and the
   area short of them, the pair that can move the most cars first. Per
   occurrence, because that is what a dispatcher sends: "4 cars", not "18 over
   the month". Each area gives or takes once an hour, two names of one place
   are never paired, and less than one whole car a time is not a move. Distance
   is not known (no feed gives an area a position), and the page says so beside
   the list. */
export function suggestMoves(slots, twins, { most = 6 } = {}) {
  const per = (r) => Math.abs(r.gap) / Math.max(1, r.occurrences || 1);
  const short = slots.filter((r) => r.gap > 0 && r.pickups >= 4 && per(r) >= 1);
  const spare = slots.filter((r) => r.gap < 0 && r.arrivals >= 4 && per(r) >= 1);
  const pairs = [];
  for (const to of short) {
    for (const from of spare) {
      if (from.dow !== to.dow || from.h !== to.h
        || twins(to.area).some((t) => t.toLowerCase() === String(from.area).toLowerCase())) continue;
      pairs.push({ to, from, cars: Math.min(per(from), per(to)) });
    }
  }
  pairs.sort((a, b) => b.cars - a.cars || per(b.to) - per(a.to));
  const used = new Set();
  const out = [];
  for (const x of pairs) {
    if (out.length >= most) break;
    if (used.has(x.to) || used.has(x.from)) continue;
    used.add(x.to); used.add(x.from);
    out.push({ dow: x.to.dow, h: x.to.h, from: x.from.area, spare: per(x.from), to: x.to.area, short: per(x.to), cars: Math.floor(x.cars) });
  }
  return out;
}

/* THE FOOTER, TRUE OF EVERY FIGURE ABOVE IT (FIX-STATUS SIB3, 2026-12-17).
   ─────────────────────────────────────────────────────────────────────────
   It said "Every figure on this page is over the window and channels
   selected above". With no platform chip that is false of everything this
   page takes from /api/supply/balance: online hours come from the one
   availability feed there is (Uber's driver timeline), and since CAL-T3 the
   time on a job and the jobs set against them are that feed's own channels
   too — so the idle share in the verdict, the online and on-job hours, the
   best and worst hour, the upside and the "Best hours to be online" heatmap
   are Uber's alone while the waits and the place-hours below are every
   channel's. The route names those channels in job_platforms; the sentence
   now names them as the exception, and over the days the feed covers when
   that is less than the window. Under a chip that IS the feed's one channel
   there is no exception to state; under a chip with no feed the balance
   figures are absent with their own reason and job_platforms is empty. */
function optimiseFoot(opt, bal, chip) {
  const jp = (bal && bal.job_platforms) || [];
  const own = jp.length > 0 && !(chip && jp.length === 1 && jp[0] === String(chip).toLowerCase());
  const narrow = bal && bal.measured && bal.measured.narrower_than_window;
  return 'Every figure on this page is over the dates and platforms selected above'
    + (own
      ? `, except what is measured against drivers\u2019 online hours (the idle share, the best and the weakest hour `
        + 'and the bookings gained at the median rate), which are over '
        + `${jp.map(sourceLabel).join(' and ')} alone, the ${jp.length === 1 ? 'platform that reports' : 'platforms that report'} `
        + `when a driver is online, and ${jp.length === 1 ? 'its' : 'their'} bookings`
        + (narrow ? `, over the ${countOf(bal.measured.days, 'day')} that feed covers` : '')
      : '')
    + '. '
    + `${countOf(opt.areas_seen || 0, 'area')} were read, in ${countOf(opt.slots_seen || 0, 'pair')} of an area and an hour.`;
}

export async function renderOptimise(root) {
  root.innerHTML = '';
  loading(root);
  const [opt, bal, plats] = await Promise.all([
    q('/api/optimise').catch((e) => ({ error: e.message })),
    q('/api/supply/balance').catch(() => null),
    q('/api/platforms').catch(() => []),
  ]);
  root.innerHTML = '';
  if (opt?.error) { root.append(note(unread('/api/optimise', `Could not compute this: ${opt.error}`, opt.error), 'err')); return; }
  const AKB = glanceBand(root, windowLabel());

  /* A cell of /api/supply/balance is PER OCCURRENCE of its weekday, so every
     absolute figure comes from the route's own totals or is multiplied back
     out by its occurrences (hourrates.js). */
  const T = bal?.covered ? bal.totals : null;
  const { best, worst } = hourEnds(bal?.cells);
  const gain = medianGain(bal?.cells);
  const jobsSeen = T ? Number(T.jobs) : 0;
  const med = opt.median_wait_overall;
  const top0 = (opt.waits || [])[0];
  const feed = (bal?.job_platforms || []).map(sourceLabel).join(' and ') || 'Uber';

  /* WHAT TO DO, THEN WHAT IT IS WORTH. "Recommendation: if every hour below the
     median rate had reached it…" was an estimate and no advice (review of
     2026-12-26). The first of the moves worked out below is the advice; with no
     move there is no recommendation, and the estimate stands by itself. */
  const move = suggestMoves(opt.slots || [], twinsOf(opt.charging_aliases))[0] || null;
  const gained = gain.bookings >= 1 && jobsSeen
      ? `If every weak hour had done as well as a normal hour, the same online hours would have brought about ${fmt(Math.round(gain.bookings))} more `
        + `${plural(Math.round(gain.bookings), 'booking')} in these dates (${Math.round((gain.bookings / jobsSeen) * 100)}% on the ${fmt(Math.round(jobsSeen))} `
        /* Which channel's bookings those are (CAL-T3): the route counts the
           availability feed's own channels, not every channel this page's
           footer speaks of (review, 2026-12-17). */
        + `${feed} bookings counted against online time). No extra driver and no extra car.`
      : null;

  /* The headline was "73% of the hours this fleet pays for are idle": the cost
     of an online hour is not recorded, so nobody knows which hours are paid
     for, and the 73% is #supply's figure. This page's own is the median wait. */
  verdict(AKB.vHost, {
    claim: med != null
      ? `After a drop-off, a car waits more than ${med} minutes for its next request half of the time`
      : `${NO_WAITS}, so there is no wait to state`,
    sub: [top0 ? `The most hours are lost at ${areaName(top0.area)} on ${DOW[top0.dow]} at ${hh(top0.h)}: ${fmt(top0.idle_h)} hours over ${countOf(top0.handovers, 'wait')}.` : null,
      T && T.idle_pct != null ? `On ${feed}, ${fmt(T.idle_pct)}% of online hours were idle.` : null, move ? null : gained].filter(Boolean).join(' ') || null,
    recommend: move ? `move ${countOf(move.cars, 'car')} from ${move.from} to ${move.to} on ${DOW[move.dow]}s at ${hh(move.h)}.${gained ? ` ${gained}` : ''}` : null,
  });

  /* What to do stays on the page: focus.js folds a sentence over fifteen words
     behind the panel's notes, and this one is the point of the first screen. */
  const rec = AKB.vHost.querySelector('.vdct-rec');
  if (rec) rec.dataset.fx = 'keep';

  /* WHY THERE IS NO FIGURE, the true reason of each (review, 2026-12-25). An
     area and hour is counted from its third wait, so "no car took two bookings
     within four hours" was said of a fleet that had 136 of them; and "no hour
     has enough online time" was said under a Bolt chip, where no online time is
     collected at all, and of a request that had failed. */
  const few = 'no area and hour has three waits in these dates';
  const noRank = !bal ? 'the online time did not load'
    : !T ? (state.platform && bal.uncovered?.reason === 'no-feed' ? `${sourceLabel(state.platform)}\u2019s online times are not collected here` : 'no online time was collected for these dates')
      : 'no hour has enough online time to rank';
  const mean = opt.handovers ? Math.round((opt.idle_h_between_jobs * 60) / opt.handovers) : null;
  glance(AKB.tilesHost, bandTiles([
    { label: OPS.MEDIAN_WAIT, hero: true, value: med != null ? `${med} min` : '\u2014', sub: `${countOf(opt.handovers || 0, 'wait')}, counted per car` },
    { label: OPS.CAR_WAIT, value: opt.handovers ? `${fmt(opt.idle_h_between_jobs)} h` : '\u2014',
      sub: mean != null ? `average ${mean} min, gaps up to 4 h` : null },
    { label: 'Waits near a charger, at most', value: opt.handovers && opt.idle_h_at_charging_sites != null && (opt.charging_sites || []).length
      ? `${fmt(opt.idle_h_at_charging_sites)} h` : '\u2014',
      sub: opt.idle_h_charging_pct != null ? `${opt.idle_h_charging_pct}%, matched by address; may be charging` : null },
    { label: 'Best hour', value: best ? when(best) : '\u2014',
      sub: best ? `${Number(best.jobs_per_online_h).toFixed(2)} bookings per online hour (3+ hours online)` : null },
    { label: 'Weakest hour with drivers online', value: worst ? when(worst) : '\u2014',
      sub: worst ? `${Number(worst.jobs_per_online_h).toFixed(2)}, with ${fmt(Math.round(worst.idle_h))} idle hours each time` : null },
    { label: 'Bookings gained at the median rate', value: gain.bookings >= 1 ? `+${fmt(Math.round(gain.bookings))}` : '\u2014',
      sub: `over ${countOf(gain.below, 'weaker hour')} of the week` },
    opt.placed_bookings ? { label: 'Bookings with no car just freed nearby', value: `${opt.empty_arrival_pct}%`,
      sub: `${fmt(opt.empty_arrivals)} of ${fmt(opt.placed_bookings)} with a known area` }
      : { label: 'Bookings with no car just freed nearby', na: 'no booking in these dates has an area' },
  ], { reasons: {
    [OPS.MEDIAN_WAIT]: few, [OPS.CAR_WAIT]: few,
    'Waits near a charger, at most': opt.handovers ? 'no charging site is named in the areas of these dates' : few,
    'Best hour': noRank, 'Weakest hour with drivers online': noRank,
    'Bookings gained at the median rate': T && gain.median != null ? 'no hour sits below the fleet\u2019s own median' : T ? 'no hour has more than five online hours each time' : noRank,
  } }).tiles);
  const whenLine = el('p', 'cap');
  whenLine.dataset.fx = 'keep';
  whenLine.innerHTML = `<a class="lnk" href="${href('supply')}">Online time</a> shows every hour of the week, and the wait per driver account. `
    + 'That wait counts gaps under 6 hours and drop-offs with no area, so the two figures differ.';
  AKB.band.append(whenLine);

  waitTable(root, opt);
  areaTable(root, opt);
  movesTable(root, opt);
  areaDetail(root, opt);
  hourAndSpread(root, opt);
  optimiseAbsence(root, opt);

  root.append(el('p', 'cap', optimiseFoot(opt, bal, state.platform)));
  /* Which feeds these numbers came from. An audit of production found this
     page naming no source at all — and on a fleet that is 93% one channel,
     a reader has no way to tell whether an area ranking covers the business
     or covers Uber. */
  const src = sourceLine(plats, {
    note: 'Online time is Uber\u2019s record of each driver; the waits follow each car through its own '
      + 'bookings, so a platform that reports no trips contributes no waits either',
  });
  if (src) root.append(src);
  pageFoot({ colophon: [windowLabel(), countOf(opt.areas_seen || 0, 'area')] }, root);
}

/* ── 01 · the longest waits ────────────────────────────────────────────────
   Where the downtime is, measured on the car. The charger is marked in the
   row: a reader who acts on the top rows without knowing a charger stands in
   two of them would move cars away from the only place this largely electric
   fleet can refuel. */
function waitTable(root, opt) {
  const w = panel('Longest waits, by area and hour',
    'Each car followed from a drop-off to its next request.', 'opt-waits');
  root.append(w.panel);
  const top = (opt.waits || []).slice(0, 20);
  if (!top.length) { empty(w.body, `${NO_WAITS}.`); return; }
  foldRows(w.body, tableFrom(top.map((r) => ({ ...r, _when: whenKey(r) })), [
    { label: 'Day and hour', key: '_when', render: (r) => esc(when(r)) },
    { label: 'Area of the drop-off', key: 'area',
      render: (r) => `${esc(areaName(r.area))}${r.charging_site ? ' <span class="tag">near a charger</span>' : ''}` },
    { label: 'Hours waited', key: 'idle_h', num: true, render: (r) => `${fmt(r.idle_h)} h` },
    { label: 'Waits', key: 'handovers', num: true, render: (r) => fmt(r.handovers) },
    { label: 'Median wait', key: 'median_wait_min', num: true, render: (r) => `${fmt(r.median_wait_min)} min` },
  ], { compact: true, sortable: true, sortId: 'optwaits', defaultSort: { key: 'idle_h', dir: 'desc' } }), { shown: 10, total: top.length, noun: 'row', key: 'opt-waits' });
  /* One slice, counted and shown: the line totals the rows printed. */
  const left = waitsLeft(opt);
  const hours = top.reduce((a, r) => a + Number(r.idle_h || 0), 0);
  w.body.append(el('p', 'cap', esc(`These ${countOf(top.length, 'row')} hold ${fmt(Math.round(hours))} of the ${fmt(opt.idle_h_between_jobs)} hours waited `
    + `(${Math.round((hours / Math.max(1, opt.idle_h_between_jobs)) * 100)}%).`
    + ((opt.waits || []).length > top.length || left ? ` This table lists the ${fmt(top.length)} longest and the chart below shows ${fmt((opt.waits || []).length)}.${left ? ` ${fmt(left)} shorter waits are on neither.` : ''}` : ''))));
  if ((opt.charging_sites || []).length) {
    const alias = (opt.charging_aliases || []).map((a) => `${a.site} is written ${a.written.map((n) => `\u201c${n}\u201d`).join(' and ')}`).join('; ');
    w.body.append(el('p', 'cap', esc(`\u201cNear a charger\u201d means the address names an area with a charging site (${opt.charging_sites.join(' and ')}). `
      + 'It does not show that the car was plugged in, so some of that time is charging and not waiting. '
      + `Check the charging plan before moving cars out of those rows.${alias ? ` ${alias}.` : ''}`)));
  }
}

/* ── 02 · free cars against bookings, by area ──────────────────────────────
   Bookings that started in the area less cars that finished there. It was one
   signed bar per area whose side was told by its shade alone; two columns now,
   one filled per row, and the reading in words. The fourteen areas furthest
   from even, as before. */
function areaTable(root, opt) {
  const p = panel('Free cars against bookings, by area', 'Bookings that started in an area, against cars that finished a trip there.', 'opt-pile');
  root.append(p.panel);
  const twins = twinsOf(opt.charging_aliases);
  const by = new Map();
  (opt.slots || []).forEach((r) => {
    const c = by.get(r.area) || { area: r.area, pickups: 0, arrivals: 0 };
    c.pickups += +r.pickups || 0; c.arrivals += +r.arrivals || 0; by.set(r.area, c);
  });
  if (!by.size) { empty(p.body, 'No area and hour in these dates has three bookings and drop-offs together.'); return; }
  /* The other name is flagged only where it is on the list too: "partly the
     same place as Dubai Int'l Airport" was printed in a window that had no
     booking under that name. */
  const seen = new Set([...by.keys()].map((a) => String(a).toLowerCase()));
  const rows = [...by.values()].map((r) => ({ ...r, net: r.pickups - r.arrivals }))
    .filter((r) => r.net && areaName(r.area) !== OPS.NO_AREA)
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net)).slice(0, 14).sort((a, b) => b.net - a.net)
    .map((r) => ({ ...r, short: r.net > 0 ? r.net : null, spare: r.net < 0 ? -r.net : null, twin: twins(r.area).filter((t) => seen.has(String(t).toLowerCase())) }));
  if (!rows.length) { empty(p.body, 'Every area had as many cars finish as bookings start in these dates.'); return; }
  p.body.append(tableFrom(rows, [
    { label: 'Area', key: 'area' },
    { label: 'Bookings started', key: 'pickups', num: true, render: (r) => fmt(r.pickups) },
    { label: 'Cars freed', key: 'arrivals', num: true, render: (r) => fmt(r.arrivals) },
    { label: 'More bookings than cars', key: 'short', num: true, render: (r) => (r.short == null ? '' : fmt(r.short)) },
    { label: 'More cars than bookings', key: 'spare', num: true, render: (r) => (r.spare == null ? '' : fmt(r.spare)) },
    { label: 'Reading', key: 'net', render: (r) => `${r.net > 0 ? 'short of cars' : 'cars to spare'}${
      r.twin.length ? `; partly the same place as ${esc(r.twin.join(', '))}` : ''}` },
  ], { compact: true, sortable: true, sortId: 'optpile' }));
  p.body.append(el('p', 'cap', esc(`The ${rows.length} areas furthest from even, of ${fmt(by.size)}. An area is a name read from the address, so one place written two ways is two rows here.`)));
}

/* ── 03 · suggested moves ────────────────────────────────────────────────── */
function movesTable(root, opt) {
  const p = panel('Suggested moves', 'Same weekday and hour, from an area with cars to spare to one short.', 'opt-moves');
  root.append(p.panel);
  const twins = twinsOf(opt.charging_aliases);
  const moves = suggestMoves(opt.slots || [], twins);
  if (!moves.length) empty(p.body, 'No hour had one area at least a car short and another with a car to spare.');
  else {
    const one = (v) => fmt(v, v < 10 ? 1 : 0);
    p.body.append(tableFrom(moves.map((r) => ({ ...r, _when: whenKey(r) })), [
      { label: 'Day and hour', key: '_when', render: (r) => esc(when(r)) },
      { label: 'Move from', key: 'from' },
      { label: 'Cars to spare', key: 'spare', num: true, render: (r) => one(r.spare) },
      { label: 'Move to', key: 'to' },
      { label: 'Cars short', key: 'short', num: true, render: (r) => one(r.short) },
      { label: 'Cars to move', key: 'cars', num: true, render: (r) => fmt(r.cars) },
    ], { compact: true, sortable: true, sortId: 'optmoves' }));
    /* Kept whole: the page's one warning on its one instruction to send cars. */
    const care = el('p', 'cap', 'Cars are for one such day, not for all these dates. How far apart the two areas are is not known here: check before sending a car.');
    care.dataset.fx = 'keep';
    p.body.append(care);
  }
  /* Two rows of the waiting table that are advice rather than a move: the
     longest median near a charger, and the longest away from one. */
  const W = (opt.waits || []).slice(0, 20).filter((r) => r.median_wait_min != null).sort((a, b) => b.median_wait_min - a.median_wait_min);
  const at = W.find((r) => r.charging_site), off = W.find((r) => !r.charging_site);
  const say = (r, tail) => `${areaName(r.area)}, ${DOW[r.dow]} ${hh(r.h)}: half of the ${countOf(r.handovers, 'wait')} are longer than ${fmt(r.median_wait_min)} minutes. ${tail}`;
  const list = [at && say(at, 'A charger is nearby: check whether the cars were charging before moving them.'),
    off && say(off, 'Avoid leaving cars there at that hour.')].filter(Boolean);
  if (list.length) {
    const ul = el('ul', 'sp-list');
    list.forEach((t) => { const li = el('li', 'cap', esc(t)); li.dataset.fx = 'keep'; ul.append(li); });
    p.body.append(ul);
  }
}

/* ── 04 · the two tables the moves are read from ───────────────────────────
   "AED 42.90 · 48 of 50" packed a rate and its coverage into one cell. The
   rate has its own column now, and how many of the bookings carry a fare is
   the column beside it: a cover told only on hover is not told on a phone. */
const fareCols = () => [
  { label: 'Revenue per Trip', key: 'avg_fare', num: true, absent: 'no booking in any of these areas and hours reports a fare',
    render: (r) => (r.avg_fare == null ? '<span class="dim">no fare reported</span>' : money(r.avg_fare)) },
  { label: 'With a fare', key: 'priced_pickups', num: true, render: (r) => fmt(Number(r.priced_pickups) || 0) },
];
function areaDetail(root, opt) {
  const m = panel('Bookings with no car just freed nearby',
    'Bookings in an area, against cars that finished a trip there in the hour before.', 'opt-short');
  root.append(m.panel);
  const moves = (opt.moves || []).slice(0, 15).map((r) => ({ ...r, _when: whenKey(r) }));
  if (moves.length) {
    foldRows(m.body, tableFrom(moves, [
      { label: 'Day and hour', key: '_when', render: (r) => esc(when(r)) },
      { label: 'Area', key: 'area' },
      { label: 'Bookings', key: 'pickups', num: true, render: (r) => fmt(r.pickups) },
      { label: 'Cars freed in the hour before', key: 'arrivals', num: true, render: (r) => fmt(r.arrivals) },
      { label: 'Cars short, each time', key: 'gap_per_occurrence', num: true, render: (r) => fmt(r.gap_per_occurrence, 1) },
      ...fareCols(),
    ], { compact: true, sortable: true, sortId: 'optshort' }), { shown: 8, total: moves.length, noun: 'row', key: 'opt-short' });
    m.body.append(el('p', 'cap', esc(`${fmt(opt.empty_arrivals)} of ${fmt(opt.placed_bookings)} bookings with a known area (${opt.empty_arrival_pct}%) `
      + 'were more than the cars freed there in the hour before. A car that had stood there longer than an hour is not counted, so some of them did have a car nearby. '
      + (opt.totals?.moves > moves.length ? `${countOf(opt.totals.moves, 'area and hour', 'areas and hours')} ran short; the ${moves.length} worst are listed.` : ''))));
  } else empty(m.body, 'No area and hour had four bookings and too few cars.');

  const sp = panel('Free cars with no booking', 'Cars that finished a trip in an area, against bookings there in the next hour.', 'opt-surplus');
  root.append(sp.panel);
  const sur = (opt.surplus || []).map((r) => ({ ...r, _when: whenKey(r) }));
  if (!sur.length) { empty(sp.body, 'No area and hour in these dates had more cars freed than bookings.'); return; }
  foldRows(sp.body, tableFrom(sur, [
    { label: 'Day and hour', key: '_when', render: (r) => esc(when(r)) },
    { label: 'Area', key: 'area' },
    { label: 'Bookings', key: 'pickups', num: true, render: (r) => fmt(r.pickups) },
    { label: 'Cars freed in the hour before', key: 'arrivals', num: true, render: (r) => fmt(r.arrivals) },
    { label: 'Cars to spare, each time', key: 'idle_per_occurrence', num: true, render: (r) => fmt(r.idle_per_occurrence, 1) },
    ...fareCols(),
  ], { compact: true, sortable: true, sortId: 'optsurplus' }), { shown: 8, total: sur.length, noun: 'row', key: 'opt-surplus' });
  sp.body.append(el('p', 'cap', esc(`The ${sur.length} with the most cars to spare, of ${fmt(opt.totals?.surplus || 0)} areas and hours with more cars freed than bookings.`)));
}

/* ── 05 · when cars come free, and how often against how long ──────────────
   ONE HOUR EARLIER THAN IT WAS DRAWN (side stage, 2026-12-25). A slot's
   arrivals are the cars that finished in the hour BEFORE it — the route shifts
   them forward so a 16:30 drop-off can meet a 17:00 booking — and this map
   summed them under the slot's own hour with the title "Drop-offs by weekday
   and hour". Every drop-off was shown an hour late, and a click opened the
   wrong hour. Moved back here, across midnight and across the week's end. */
export function dropoffHours(slots) {
  const cells = new Map();
  for (const r of slots || []) {
    const at = (r.dow * 24 + r.h + 167) % 168;
    cells.set(at, (cells.get(at) || 0) + (+r.arrivals || 0));
  }
  return [...cells.entries()].map(([k, n]) => ({ dow: Math.floor(k / 24), h: k % 24, trips: n }));
}
function hourAndSpread(root, opt) {
  const g = el('div', 'grid g2'); root.append(g);
  const free = panel('Drop-offs by weekday and hour', 'When cars come free. The stronger the shade, the more drop-offs.', 'opt-free');
  const wp = panel('How often cars wait, and how long', 'One dot per area and hour. High and right is the most time lost.', 'opt-scatter');
  g.append(free.panel, wp.panel);
  const cells = dropoffHours(opt.slots);
  if (!cells.length) empty(free.body, 'No drop-off in these dates has an area and an hour.');
  else {
    heatmap(free.body, cells, { unit: 'drop-offs', onClick: (c) => { location.hash = href('slot', String(c.dow), String(c.h)); } });
    free.body.append(el('p', 'cap', 'Areas and hours with fewer than three bookings and drop-offs together are left out.'));
  }
  const W = (opt.waits || []).filter((r) => r.handovers != null && r.median_wait_min != null);
  if (!W.length) empty(wp.body, `${NO_WAITS}.`);
  else {
    scatter(wp.body, W.map((r) => ({ name: `${areaName(r.area)}, ${when(r)}`, x: +r.handovers, y: +r.median_wait_min })),
      { x: 'x', y: 'y', label: 'name', xLabel: 'waits', yLabel: 'median wait (min)' });
    wp.body.append(el('p', 'cap', esc(`The ${W.length} areas and hours with the most hours waited, of ${fmt(opt.totals?.waits || 0)}.`)));
  }
}
/* How many areas and hours the answer counted and did not send. One count for
   the line under the table and the note at the foot, which said 260 and 240. */
const waitsLeft = (opt) => Math.max(0, (opt.totals?.waits || 0) - (opt.waits || []).length);
function optimiseAbsence(root, opt) {
  const absHost = el('div'); root.append(absHost);
  const left = waitsLeft(opt);
  absenceBand(absHost, [
    { label: 'Why a car waited', hl: true, fig: null, none: 'Not measured',
      why: 'No feed says whether a waiting car was offered a trip or was off shift.' },
    { label: 'Charging', fig: !opt.handovers ? null : (opt.charging_sites || []).length && opt.idle_h_at_charging_sites != null ? `${fmt(opt.idle_h_at_charging_sites)} h, at most` : 'None named', none: 'No wait to match',
      why: 'Matched on the address: a charger was nearby, nothing more.' },
    { label: 'Areas', fig: null, none: 'Names, not shapes',
      why: 'Read from the address. Two platforms can write one place two ways.' },
    { label: 'Shorter waits', fig: left ? `${fmt(left)} not listed` : opt.handovers ? 'All listed' : null, none: 'None counted',
      why: opt.handovers ? `The totals count all ${fmt(opt.totals?.waits || 0)}. An area and hour needs three waits.`
        : 'An area and hour is counted from its third wait.' },
  ]);
}
