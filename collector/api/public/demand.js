/* #demand, When bookings come in: by hour, by weekday, by day, and does the
   weather move them?
   ─────────────────────────────────────────────────────────────────────────
   Rebuilt 2026-12-25 to the approved mockup (the audit, Demand 0 to 10), and
   moved out of app.js: a page's code loads when it is opened, and app.js
   loads with the first screen. What was wrong, as measured on production:

   1. TWO LEADS. The sentence named the busiest hour and the big figure beside
      it was "773 bookings a day". The hour is the answer; the average is a tile.
   2. "Temp vs volume 0.16" with no unit and no explanation. It says "no clear
      link" now, and the number is on its hover text.
   3. SUMMER TILES IN DECEMBER: "Trips per 42°C+ day —" and "0 days at or
      above 42°C". They are drawn when a day reached 42°C and not otherwise.
   4. "FARES" WAS GROSS REVENUE under another name, with the coverage printed
      in the cell and no total. Two money columns, an average day and a total.
   5. TODAY HEADED THE TABLE as if it were a whole day: 500 bookings above 688.
   6. THE WEEKDAY FIGURES VANISHED ON A LONG WINDOW, with a false reason. Past
      three months the daily answer comes in weeks; a week has no weekday, so
      every weekday was "no whole collected day behind it", and the weather
      panel set a WEEK of bookings against the temperature of its Monday. The
      page asks for the days themselves whenever the series is bucketed. */
import { el, esc, sentence, sourceLabel, panel, loading, tableFrom, note, pill, money, pct, countOf, hourStr, dayStr,
  verdict, andList, glance, glanceBand, bandTiles, kpiRow, absenceBand, pageFoot, exportRow, foldRows } from './ui.js';
import { gapBars, hbars, heatmap, fmt, empty } from './charts.js';
import { api, q, params, href, state, windowLabel, currentGen, alive } from './data.js';
import { dubaiClock, dubaiDay, dayMonth } from './tz.js';
import { T } from './terms.js';

const DASH = '\u2014';
const DOW_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKEND = new Set([0, 6]);
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const key = (v) => String(v ?? '').slice(0, 10);
const hh = (x) => `${String(x).padStart(2, '0')}:00`;
const off = (why, words = DASH) => `<span class="ent-off" title="${esc(why)}">${esc(words)}</span>`;
const keep = (node) => { node.dataset.fx = 'keep'; return node; };
const cap = (words) => keep(el('p', 'cap', esc(words)));

/* TODAY IS NOT A WHOLE DAY, and four figures were wrong because of it.
   ──────────────────────────────────────────────────────────────────────────
   One root cause. The window is Sep 1–2 on production 2026-09-02, where Sep 1
   is a whole Tuesday of 662 bookings and Sep 2 is today. Read back from the
   live endpoints at 17:19 Dubai:

     the headline      "The busiest hour is 08:00 — 9% of the day's work".
        /api/trips/hourly sums the whole window, so 08:00's 91 is Tue 47 +
        Wed 44 while 18:00's 59 is Tue 59 plus a Wednesday that had not reached
        18:00. On the day that finished, 18:00 is the busiest hour (59) and
        08:00 (47) is fifth. The page then contradicted itself 1,400px lower,
        where its own heatmap named Tue 18:00.
     the daily rate    "512 bookings a day · over 2 days" — (662 + 361) / 2, a
        24-hour day averaged with a 17-hour one, 300px above a panel that
        already drew that bar as unfinished.
     the weather       "Temp vs volume −1.00 · hotter days run quieter" —
        Pearson's r over TWO points, one of them the part-day. r over n = 2 is
        exactly ±1 for any two distinct points, so the magnitude carried no
        information and the sign was set by the clock, not by the weather.
     #corridors        fixed server-side; see api/analytics_routes.js.

   The knowledge already existed in ONE place — gapBars() in charts.js draws
   the last bar as unfinished when `isToday(d[x])`. These figures read the same
   rule, so a sentence and the chart under it cannot disagree about which day
   is finished.

   Both ends of the clock have to stay right. At 23:59 Dubai today is a minute
   short of whole and is still held out of the AVERAGE. At 00:05 it is five
   minutes long, which is the case that would halve a two-day window's rate.
   Nothing is thrown away in either case: today's own hours still carry the
   curve, and where today IS the subject — a today-only window — the figures
   say "so far today" and name the Dubai minute they stop at. */

/* Split a day series into the rows that are whole observations and the one
   that is not.

   Two shapes of unfinished, because the series has two: at week or month grain
   the SERVER says which bucket the window cut short (`partial`, with `days` of
   `of_days`), and at day grain the unfinished row is today in Dubai. Both are
   the same fact to a reader — this row covers less time than the ones beside
   it — and charts.js already draws them identically.

   `days` counts the days that both FINISHED and were collected: a day nobody
   collected contributed no trips, so it must not sit in a denominator either. */
export function splitLive(rows, { key: k = 'd', now = new Date() } = {}) {
  const today = dubaiDay(now);
  const bucket = (r) => +r.of_days > 1;
  /* The day-grain test is charts.js's isToday(), which takes both the
     "2026-09-02" the daily series sends and the ISO timestamp other callers
     do. Not imported only because this one has to be answerable at a GIVEN
     instant rather than at whatever instant the suite happens to run. */
  const unfinished = (r) => (bucket(r)
    ? r.partial === true && +r.days < +r.of_days
    : key(r[k]) === today);
  const live = rows.filter(unfinished);
  const done = rows.filter((r) => !unfinished(r));
  const last = live[live.length - 1] || null;
  return {
    done,
    live: last,
    /* Whether that unfinished row is TODAY or a week/month bucket the window
       cut short. Both are incomplete and neither belongs in an average, but
       only one of them can be described as "still being collected". */
    liveIsToday: !!last && !bucket(last) && key(last[k]) === today,
    /* Does the window run INTO today? That, and not the shape of the last row,
       is what makes the hours after the current Dubai hour one day short — it
       is true of a today row at day grain and of a month bucket whose last day
       is today. */
    runsIntoToday: rows.some((r) => (bucket(r) ? key(r.last_day) : key(r[k])) === today),
    bookings: done.reduce((a, r) => a + (+r.trips || 0), 0),
    /* Days that finished AND were collected. `uncollected_days` rather than the
       row flag, because a bucket is only flagged uncollected when EVERY day in
       it was — two silent days inside a seven-day week would otherwise sit in
       the denominator having contributed nothing. */
    days: done.reduce((a, r) => a + Math.max(0,
      (Number.isFinite(+r.days) ? +r.days : 1)
      - (Number.isFinite(+r.uncollected_days) ? +r.uncollected_days : (r.uncollected ? 1 : 0))), 0),
  };
}

/* The hour-of-day shape, each hour over the days that actually reached it.
   ──────────────────────────────────────────────────────────────────────────
   A windowed sum gives every hour the same denominator, which is only true
   when every day in the window finished. With today in it, hours before the
   current Dubai hour have one more day of data than hours after it — 08:00 got
   two Septembers and 18:00 got one — and comparing those sums is comparing a
   two-day total with a one-day total. Divided by its own denominator each hour
   is a rate on the same footing as every other, and no data is thrown away.

   The hour IN PROGRESS is drawn but never ranked. Its total already contains
   part of today and there is no way to subtract that back out of a windowed
   sum, so calling it the busiest hour would be asserting something this
   response cannot support. */
export function hourProfile(hours, { days = 0, runsIntoToday = false, hour = 0 } = {}) {
  /* Every hour, not only the ones that held a booking: the answer leaves an
     empty hour out, so on one channel the chart skipped it and the "quietest"
     hour was the quietest of the others (review of 2026-12-25). */
  const got = new Map((hours || []).map((r) => [+r.h, +r.trips || 0]));
  const rows = !got.size ? [] : Array.from({ length: 24 }, (_, h) => {
    const trips = got.get(h) || 0;
    const over = days + (runsIntoToday && h < hour ? 1 : 0);
    return { h, trips, days: over, rate: over ? trips / over : null,
      running: runsIntoToday && h === hour };
  });
  const ranked = rows.filter((r) => r.rate != null && !r.running);
  /* The SHARE's denominator keeps the in-progress hour, because a percentage
     "of the day's work" over 23 hours is not of a day. That hour's rate is
     the one figure here computed over a denominator short of the part of today
     inside it, so the share is understated by at most one hour of one day —
     stated rather than hidden, and it never decides which hour is the peak. */
  const total = rows.reduce((a, r) => a + (r.rate || 0), 0);
  const peak = ranked.length ? ranked.reduce((b, r) => (r.rate > b.rate ? r : b)) : null;
  return { rows, ranked, peak, total,
    share: peak && total ? Math.round((peak.rate / total) * 100) : 0 };
}

/* Per-occurrence rates off the heatmap: each (weekday, hour) cell over the
   collected whole days of that weekday in the daily series, plus today for
   the hours it has already had — hourProfile's rule, cell by cell. */
export function weekdayCells(grid, w, clock) {
  const occ = Array(7).fill(0);
  const dowOf = (day) => new Date(`${key(day)}T12:00:00Z`).getUTCDay();
  for (const r of w.done) {
    if (+r.of_days > 1) continue;                 // a bucket is not a day
    /* Only a day nobody collected leaves the denominator. A day where one
       source was silent still put the other sources' bookings in the
       heatmap's row — counted out, it made production's Sunday 850 a day
       over "2 days" in a month holding three (2026-09-24). */
    if (r.uncollected) continue;
    occ[dowOf(r.d)] += 1;
  }
  const todayDow = w.runsIntoToday ? dowOf(dubaiDay()) : null;
  const reached = (dow, h) => occ[dow] + (todayDow === dow && h < clock.hour ? 1 : 0);
  /* EVERY hour of the week, not only the ones in the answer (review of
     2026-12-25). /api/trips/heatmap sends an hour only when it held a booking,
     so an hour with none left its days out of the average along with its
     nought: over 551 bookings in 24 whole days "Average weekend day" was 24
     where the Saturdays were 23 and the Sundays 22. A busy fleet hides it; one
     channel, or one fleet, does not. */
  const got = new Map((grid || []).map((c) => [`${+c.dow}:${+c.h}`, +c.trips || 0]));
  const cells = !grid ? [] : Array.from({ length: 168 }, (_, i) => {
    const dow = Math.floor(i / 24), h = i % 24;
    return { dow, h, trips: got.get(`${dow}:${h}`) || 0, days: reached(dow, h), running: todayDow === dow && h === clock.hour };
  });
  return { occ, cells, todayDow };
}

/* "26 Nov – 25 Dec 2026": the dates themselves, once, on the page's first
   line. "Last 30 days" and "over 29 whole days" were the only two things that
   said which days these were. */
const rangeOf = (days) => {
  if (!days.length) return '';
  const a = key(days[0].d), b = key(days[days.length - 1].last_day || days[days.length - 1].d);
  return a === b ? dayMonth(b, { year: true })
    : `${dayMonth(a, { year: a.slice(0, 4) !== b.slice(0, 4) })} \u2013 ${dayMonth(b, { year: true })}`;
};

export async function renderDemand(root) {
  const { band, vHost, tilesHost } = glanceBand(root, windowLabel());
  const heatP = panel('Bookings by weekday and hour', 'Choose an hour to see who covers it and where the work starts', 'demand-heat');
  const shapeP = panel('Bookings by hour, on an average day', 'Each hour over the days that reached it', 'demand-day');
  const dailyP = panel('Bookings by day', 'Choose a day to open it', 'demand-daily');
  const tableP = panel('Day by day', 'Every Dubai day of these dates, newest first', 'demand-days');
  const g1 = el('div', 'grid g2');
  const weekP = panel('Bookings by weekday, on an average day', null, 'demand-week');
  const splitP = panel('A weekday against a weekend day', 'Bookings an hour on an average day of each, on one scale', 'demand-weekend');
  g1.append(weekP.panel, splitP.panel);
  const weatherP = panel('Weather and calendar', 'Whether heat, rain or a holiday goes with a busy or a quiet day', 'demand-weather');
  const absHost = el('div');
  root.append(heatP.panel, shapeP.panel, dailyP.panel, tableP.panel, g1, weatherP.panel, absHost);
  [tilesHost, heatP.body, shapeP.body, dailyP.body, tableP.body, weekP.body, splitP.body, weatherP.body].forEach(loading);

  const gen = currentGen();
  const fail = (body, e) => {
    body.innerHTML = '';
    body.append(note(/migrat/i.test(String(e.message || ''))
      ? 'The database is being updated, so this could not be worked out. Try again in a minute.'
      : `This did not load: ${e.message}`, 'err'));
    return null;
  };
  const [h, d, grid, ctx] = await Promise.all([
    q('/api/trips/hourly').catch((e) => fail(shapeP.body, e)),
    q('/api/trips/daily').catch((e) => fail(dailyP.body, e)),
    q('/api/trips/heatmap').catch((e) => fail(heatP.body, e)),
    q('/api/context').catch(() => null),
  ]);
  if (!alive(gen)) return;
  if (!d) {
    [tilesHost, tableP.body, weekP.body, splitP.body, weatherP.body].forEach((b) => { b.innerHTML = ''; });
    empty(tilesHost, 'The daily figures did not load, so nothing on this page can be worked out.');
    return;
  }
  /* The days themselves, for everything that is about a day: a weekday, a
     day's weather, a row of the table. The chart keeps the grain the reader
     chose. */
  const days = d.some((r) => +r.of_days > 1) ? await byDayGrain().catch(() => []) : d;
  if (!alive(gen)) return;
  const bookings = d.reduce((a, r) => a + (+r.trips || 0), 0);
  const clock = dubaiClock();
  const w = splitLive(days.length ? days : d);
  const prof = hourProfile(h, { ...w, hour: clock.hour });
  const wk = weekShape(grid, w, clock);
  const dates = rangeOf(days.length ? days : d);
  const when = band.querySelector('.sechd-note');
  if (when && dates && !windowLabel().includes('\u2013')) when.textContent = `${windowLabel()}, ${dates}`;

  if (state.platform && !bookings) noBookings(root);
  demandGlance({ vHost, tilesHost }, { days: days.length ? days : d, w, prof, wk, clock, bookings, h, grid });
  /* No booking at all: the two hour charts said "No data for this range yet"
     over days that were collected and quiet, with a line under each about the
     hours today has not reached. */
  if (!bookings && w.days) {
    [heatP.body, shapeP.body].forEach((b) => { b.innerHTML = ''; empty(b, `No booking in these dates${scope()}.`); });
  } else {
    heatBlock(heatP.body, grid, w, clock);
    hourBlock(shapeP.body, h, prof, w);
  }
  dailyBlock(dailyP.body, d, bookings);
  tableP.body.innerHTML = ''; dayTable(tableP.body, days, ctx, w);
  weekBlock(weekP.body, grid, wk);
  splitBlock(splitP.body, grid, wk);
  weatherBlock(weatherP.body, days, ctx, w);

  const filled = new Set((grid || []).filter((c) => +c.trips > 0).map((c) => `${c.dow}:${c.h}`)).size;
  absenceBand(absHost, [
    { label: 'Unserved requests', hl: true, fig: null, none: 'Not measured',
      why: 'No feed reports it. \u201cCancelled\u201d counts only bookings one of our cars was offered.' },
    { label: 'Hours of the week with no booking', fig: grid ? `${fmt(168 - filled)} of 168` : null, none: 'Not loaded',
      why: grid ? 'Counted over these dates. A week has 168 hours.' : 'The bookings by weekday and hour did not load.' },
    { label: 'Why an hour is busy', fig: null, none: 'Not held',
      why: 'Weather is held per day, not per hour, and no feed gives surge prices.' },
  ]);
  pageFoot({ colophon: [windowLabel(), countOf(bookings, 'booking')] }, root);
}

/* q() puts the reader's own "Group charts by" over anything passed to it, so
   the grain is set on the finished query. */
function byDayGrain() {
  const p = new URLSearchParams(params());
  p.set('grain', 'day');
  return api(`/api/trips/daily?${p}`);
}

/* What the page's own filters narrow it to, in words, for a sentence that
   would otherwise say it of the whole business. */
const scope = () => `${state.platform ? ` on ${sourceLabel(state.platform)}` : ''}${state.fleet ? ` in ${sentence(state.fleet)}` : ''}`;

/* Each weekday, and the two kinds of day, per occurrence. */
export function weekShape(grid, w, clock) {
  const { occ, cells, todayDow } = weekdayCells(grid, w, clock);
  const perDow = DOW_NAME.map((name, dow) => {
    const mine = cells.filter((c) => c.dow === dow && c.days > 0);
    return { dow, name, days: occ[dow], rate: occ[dow] ? mine.reduce((a, c) => a + c.trips / c.days, 0) : null };
  });
  const byType = (weekend) => Array.from({ length: 24 }, (_, hr) => {
    const mine = cells.filter((c) => c.h === hr && WEEKEND.has(c.dow) === weekend);
    const days = mine.reduce((a, c) => a + c.days, 0);
    return { h: hr, x: hh(hr), rate: days ? mine.reduce((a, c) => a + c.trips, 0) / days : null,
      none: !days, running: mine.some((c) => c.running) };
  });
  const total = (rows) => (rows.every((r) => r.rate == null) ? null : rows.reduce((a, r) => a + (r.rate || 0), 0));
  const wkend = byType(true), wkday = byType(false);
  return { perDow, todayDow, wkend, wkday, we: total(wkend), wd: total(wkday),
    ranked: perDow.filter((x) => x.rate != null).sort((a, b) => b.rate - a.rate) };
}

/* ── the first line and the figures ────────────────────────────────────── */
function demandGlance({ vHost, tilesHost }, { days, w, prof, wk, clock, bookings, h, grid }) {
  tilesHost.innerHTML = '';
  const { peak } = prof, { ranked, we, wd } = wk;
  const lost = days.reduce((a, x) => a + (Number.isFinite(+x.uncollected_days) ? +x.uncollected_days : (x.uncollected ? 1 : 0)), 0);
  const perDay = w.days ? Math.round(w.bookings / w.days) : null;
  const soFar = w.live ? (+w.live.trips || 0) : 0;
  const top = ranked[0], low = ranked[ranked.length - 1];
  if (bookings) {
    /* "On Fridays" is a habit and needs more than one Friday. */
    const habit = top && ranked.length > 1 && ranked.every((x) => x.days > 1);
    const claim = !peak ? `${countOf(bookings, 'booking')} in these dates.`
      : !w.days && w.liveIsToday ? `So far today the busiest hour is ${hh(peak.h)}.`
        : `Bookings peak at ${hh(peak.h)}${habit ? ` and on ${top.name}s` : ''}.`;
    const says = [];
    if (perDay != null) says.push(`Over ${countOf(w.days, 'whole day')} the fleet averaged ${countOf(perDay, 'booking')} a day${scope()}.`);
    else if (w.liveIsToday) says.push(`${countOf(soFar, 'booking')} so far today, to ${clock.hhmm} in Dubai.`);
    if (w.days && w.liveIsToday) says.push(`Today is not counted: ${fmt(soFar)} so far, to ${clock.hhmm}.`);
    if (lost) says.push(`${countOf(lost, 'day')} of these dates ${lost === 1 ? 'was' : 'were'} never collected and ${lost === 1 ? 'is' : 'are'} left out.`);
    const v = verdict(vHost, { claim, sub: says.join(' ') || null });
    const s = v.querySelector('.vdct-sub'); if (s) keep(s);
  }
  /* A quiet day is a whole day. With none booked, "no whole day in these dates
     yet" stood beside "0 a day, over 24 whole days". */
  const noDay = w.days ? 'no booking in these dates' : 'no whole day in these dates yet';
  const { tiles } = bandTiles([
    { label: 'Busiest hour', value: peak ? hh(peak.h) : null, hero: true,
      sub: peak ? `${fmt(peak.rate, 1)} bookings on an average day, ${prof.share}% of the day` : null,
      spark: prof.rows.map((r) => (r.rate == null ? null : r.rate)) },
    perDay != null ? { label: 'Average bookings per day', value: fmt(perDay), sub: `over ${countOf(w.days, 'whole day')}${w.liveIsToday ? ', today excluded' : ''}` }
      : w.liveIsToday ? { label: 'Bookings so far today', value: fmt(soFar), sub: `to ${clock.hhmm} in Dubai` } : { label: 'Average bookings per day', value: null },
    { label: 'Busiest weekday', value: top?.rate ? top.name : null,
      sub: top?.rate ? `${fmt(Math.round(top.rate))} a day${ranked.length > 1 ? `; quietest ${low.name}, ${fmt(Math.round(low.rate))}` : ''}` : null },
    { label: 'Average weekend day', value: we != null && wd != null ? fmt(Math.round(we)) : null,
      sub: we != null && wd != null ? `Monday to Friday: ${fmt(Math.round(wd))}` : null },
    { label: 'Unserved requests', na: 'no feed reports a request that no car took' },
  ], { reasons: { 'Busiest hour': h ? noDay : 'the bookings by hour did not load', 'Average bookings per day': noDay,
    'Busiest weekday': grid ? noDay : 'the bookings by weekday did not load',
    'Average weekend day': grid ? 'needs a whole weekday and a whole weekend day' : 'the bookings by weekday did not load' } });
  glance(tilesHost, tiles);
}

function noBookings(root) {
  const fms = state.platform === 'fms';
  const box = el('div', 'panel');
  box.append(note(fms
    ? 'The GPS tracker follows the cars, not the bookings, so it has no bookings to draw. Its journeys are the same trips the booking channels already count.'
    : `No booking${esc(scope())} in these dates, so there is nothing to draw. Check that the channel is still being collected before calling it a quiet month.`, 'warn'));
  const links = el('p', 'cap');
  links.innerHTML = fms
    ? `<a class="lnk" href="${href('overview')}">Fleet activity</a> counts the journeys · <a class="lnk" href="${href('live', 'day')}">One car\u2019s day</a> shows where a car went.`
    : `<a class="lnk" href="${href('sources')}">Collection health</a> says which feed is failing and why · <a class="lnk" href="${href('revenue')}">Revenue by platform</a> shows what this channel does report.`;
  box.append(links);
  root.insertBefore(box, root.firstChild);
}

/* ── weekday × hour ────────────────────────────────────────────────────────
   A cell opens that hour as a rostering question: who holds it, how reliably
   it comes, and what happens if that person is off. */
function heatBlock(host, grid, w, clock) {
  if (!grid) return;
  host.innerHTML = '';
  heatmap(host, grid, { unit: 'bookings in that hour, added up over these dates',
    onClick: (c) => { location.hash = href('slot', String(c.dow), String(c.h)); } });
  /* The cells of today's weekday after the current hour are not quiet cells,
     they are cells a day short. An understated cell cannot be mistaken for the
     busiest one, so they are drawn and not held back. */
  if (w.runsIntoToday) host.append(cap(`${DOW_NAME[new Date(`${dubaiDay()}T12:00:00Z`).getUTCDay()]} is one day short from ${hh(clock.hour)} on: today has not got there yet.`));
  /* A chart handler is not a link: no new tab, no keyboard. The busiest hours
     are listed as addresses, shut, because the shading already says which they
     are. */
  const hot = [...grid].sort((a, b) => (+b.trips || 0) - (+a.trips || 0)).slice(0, 10).filter((c) => +c.trips > 0);
  if (!hot.length) return;
  const f = el('details', 'fold');
  f.append(el('summary', null, `The ${hot.length} busiest hours of the week, as links`));
  const list = el('p', 'cap');
  list.innerHTML = hot.map((c) => `<a class="lnk" href="${href('slot', String(c.dow), String(c.h))}">${DOW_NAME[c.dow]} ${hourStr(c.h)}</a>`
    + `<span class="dim"> ${fmt(c.trips)}</span>`).join(' · ');
  f.append(keep(list)); host.append(f);
}

function hourBlock(host, h, prof, w) {
  if (!h) return;
  host.innerHTML = '';
  gapBars(host, prof.rows.map((r) => ({ x: hh(r.h), rate: r.rate == null ? null : +r.rate.toFixed(2),
    none: r.rate == null, running: r.running })),
  { x: 'x', y: 'rate', label: 'bookings an hour', color: '--ink', gapKey: 'none', gapLabel: 'no day in these dates reached this hour',
    bucketNoun: 'hours', inProgress: false, hatchIf: (r) => r.running,
    hatchNote: 'the hour in progress: part of today is in it, so it is never named the busiest',
    valueFmt: (v) => fmt(v, 1) });
  const quiet = prof.ranked.length ? prof.ranked.reduce((b, r) => (r.rate < b.rate ? r : b)) : null;
  if (prof.peak && quiet) {
    host.append(cap(`${hh(prof.peak.h)} is the busiest, ${fmt(prof.peak.rate, 1)} bookings; ${hh(quiet.h)} is the quietest, ${quiet.rate >= 0.05 ? fmt(quiet.rate, 1) : quiet.rate > 0 ? 'under 0.1' : 'none'}.`));
  }
  const now = prof.rows.find((r) => r.running);
  if (w.days && now) host.append(cap(`${hh(now.h)} is hatched: that hour is still running today, so it is not ranked.`));
  if (w.days && w.runsIntoToday) host.append(cap('Today is counted for the hours it has already had.'));
}

function dailyBlock(host, d, bookings) {
  host.innerHTML = '';
  /* Past three months the bars are weeks, then months, and the title says so. */
  const per = d.find((r) => +r.of_days > 1)?.grain;
  const p = host.closest('.panel');
  if (per && p) {
    p.querySelector('h3, .sechd-name').textContent = `Bookings by ${per}`;
    const c = p.querySelector('.cap'); if (c && !host.contains(c)) c.textContent = `Each bar is a whole ${per}; choose one to open its first day`;
  }
  gapBars(host, d, { x: 'd', y: 'trips', label: 'bookings', secondary: 'telematics_journeys', secondaryLabel: 'GPS tracker journeys',
    onClick: (r) => { location.hash = href('day', key(r.d)); } });
  if (d.some((r) => +r.telematics_journeys > 0)) {
    const p = keep(el('p', 'cap'));
    p.innerHTML = '<i class="sw" style="background:var(--ink)" aria-hidden="true"></i> Bookings. '
      + '<i class="sw" style="background:var(--grey)" aria-hidden="true"></i> Behind them: GPS tracker journeys, which are not bookings.';
    host.append(p);
  }
  /* The way out of the page: the same dates, the same chips, as a file. */
  host.append(exportRow(bookings));
}

/* ── the days, one row each ────────────────────────────────────────────────
   What came in, how it ended, what it was charged, and the weather. The
   newest first; today says it is unfinished and stays out of the average. */
function dayTable(host, days, ctx, w) {
  if (!days.length) { empty(host, 'The days of these dates did not load.'); return; }
  const weather = new Map((ctx || []).map((c) => [key(c.day), c]));
  const today = w.liveIsToday ? key(w.live.d) : null;
  const rows = [...days].reverse().map((r) => {
    const t = num(r.trips) || 0;
    return { ...r, ...(weather.get(key(r.d)) || {}), day: key(r.d),
      other: r.completed == null && r.cancelled == null ? null : Math.max(0, t - (+r.completed || 0) - (+r.cancelled || 0)),
      rate: r.cancelled == null || !t ? null : (100 * +r.cancelled) / t,
      per: num(r.revenue) != null && +r.priced_trips > 0 ? +r.revenue / +r.priced_trips : null };
  });
  const whole = rows.filter((r) => r.day !== today && !r.uncollected);
  const add = (list, k) => (list.some((r) => num(r[k]) != null) ? list.reduce((a, r) => a + (num(r[k]) || 0), 0) : null);
  /* A day nobody collected holds noughts in the answer; printed, they said the
     fleet did nothing on a day nobody asked about. */
  const GONE = 'this day was not collected';
  const lost = (r) => (r.uncollected ? GONE : 'no platform says how the bookings of this day ended');
  const noFare = (r) => (+r.priced_trips > 0 ? 'amounts are not shown to your role' : r.uncollected ? GONE : !num(r.trips) ? 'no booking on this day' : 'no booking of this day has a fare');
  const f0 = (v) => (v == null ? DASH : fmt(Math.round(v)));
  const line = (label, list, over) => {
    const t = add(list, 'trips'), rev = add(list, 'revenue'), priced = add(list, 'priced_trips'), gone = add(list, 'cancelled');
    const per = (v) => (v == null ? null : v / over);
    return { d: label, trips: f0(per(t)), completed: f0(per(add(list, 'completed'))), cancelled: f0(per(gone)), other: f0(per(add(list, 'other'))),
      rate: t > 0 && gone != null ? pct((100 * gone) / t, 1) : DASH, km: f0(per(add(list, 'km'))),
      revenue: rev == null ? DASH : money(per(rev)), per: rev != null && priced > 0 ? money(rev / priced) : DASH };
  };
  /* A holiday or a Ramadan day is a mark on the day, not a column that is
     empty on every other row. */
  const marks = (r) => [r.is_holiday ? pill(r.holiday_name || 'Holiday', 'warn') : '', r.is_ramadan ? pill('Ramadan', 'warn') : '',
    r.is_forecast ? '<span class="dim">weather is a forecast</span>' : ''].filter(Boolean).map((x) => ` ${x}`).join('');
  const table = tableFrom(rows, [
    { label: 'Day', key: 'd', render: (r) => `<a class="ent" style="white-space:nowrap" href="${href('day', r.day)}">${esc(dayMonth(r.day, { weekday: true }))}</a>`
      + `${r.day === today ? ' <span class="dim">today, so far</span>' : r.uncollected ? ' <span class="dim">not collected</span>' : ''}${marks(r)}` },
    { label: 'Bookings', key: 'trips', num: true, render: (r) => (r.uncollected ? off(GONE) : fmt(r.trips)) },
    { label: 'Trips Completed', key: 'completed', num: true, render: (r) => (r.completed == null || r.uncollected ? off(lost(r)) : fmt(r.completed)) },
    { label: 'Cancelled', key: 'cancelled', num: true, render: (r) => (r.cancelled == null || r.uncollected ? off(lost(r)) : fmt(r.cancelled)) },
    /* Completed and Cancelled do not add up to the bookings on a day with a
       trip still under way or a split fare in it, and a row that does not add
       up reads as an error in the data. */
    { label: 'Under way or other', key: 'other', num: true,
      render: (r) => (r.other == null || r.uncollected ? off(lost(r)) : r.other ? `<span title="still under way, a split fare, or no outcome filed">${fmt(r.other)}</span>` : '0') },
    { label: 'Cancellation Rate', key: 'rate', num: true, render: (r) => (r.rate == null ? off(!r.uncollected && !num(r.trips) ? 'no booking on this day' : lost(r))
      : r.rate > 15 ? `<span class="dlt dlt-negative" aria-hidden="true">▼</span> ${pct(r.rate, 1)}<span class="sr"> above 15%</span>` : pct(r.rate, 1)) },
    { label: 'Drivers', key: 'drivers', num: true, render: (r) => (r.drivers == null || r.uncollected ? off(r.uncollected ? GONE : 'no booking of this day names its driver') : fmt(r.drivers)) },
    { label: 'Distance (km)', key: 'km', num: true, render: (r) => (r.uncollected ? off(GONE) : fmt(r.km)) },
    { label: T.GROSS_REVENUE, key: 'revenue', num: true, absent: 'no booking in these dates has a fare',
      /* A day with only part of its fares says so in the cell: 78% of a day's
         fares beside whole days reads as a bad day. */
      render: (r) => (num(r.revenue) == null ? off(noFare(r))
        : `<span title="${esc(`${fmt(r.priced_trips)} of ${fmt(r.trips)} bookings have a fare`)}">${money(r.revenue)}</span>`
          + `${+r.completed > 0 && +r.priced_trips < 0.95 * +r.completed ? ' <span class="dim">in part</span>' : ''}`) },
    { label: 'Revenue per Trip', key: 'per', num: true, absent: 'no booking in these dates has a fare', render: (r) => (r.per == null ? off(noFare(r)) : money(r.per)) },
    { label: 'Max temp', key: 'temp_max', num: true, absent: 'no weather is held for these dates', render: (r) => (r.temp_max == null ? off('no weather held for this day') : `${Number(r.temp_max).toFixed(1)}\u00b0C`) },
    /* Zero millimetres IS the measurement, and on this fleet it is 28 of 30
       days. Rendered as a dash it read as "not recorded". */
    { label: 'Rain', key: 'precipitation', num: true, absent: 'no weather is held for these dates',
      render: (r) => (r.precipitation ? `${r.precipitation} mm` : r.precipitation === 0 ? '<span class="dim">0 mm</span>' : off('no weather held for this day')) },
    { label: 'Wind', key: 'wind_max', num: true, render: (r) => (r.wind_max != null ? `${Math.round(r.wind_max)} km/h` : DASH) },
  ], { compact: true,
    foot: [whole.length > 1 ? line(`Average of ${countOf(whole.length, 'whole day')}`, whole, whole.length) : null,
      line(rows.length === 1 ? 'Total' : `All ${countOf(rows.length, 'day')}`, rows, 1)] });
  foldRows(host, table, { shown: 31, total: rows.length, noun: 'day', key: 'demand-days' });
  if (rows.some((r) => r.rate > 15)) host.append(cap('▼ More than 15 in every 100 bookings of that day were cancelled.'));
}

/* ── the week ──────────────────────────────────────────────────────────── */
function weekBlock(host, grid, { ranked, perDow, todayDow }) {
  host.innerHTML = '';
  if (!grid) { empty(host, 'The bookings by weekday did not load.'); return; }
  if (!ranked.length) { empty(host, 'No weekday in these dates has a whole collected day behind it yet.'); return; }
  if (!ranked[0].rate) { empty(host, `No booking in these dates${scope()}.`); return; }
  hbars(host, ranked.map((x) => ({ label: `${x.name} · ${countOf(x.days, 'day')}`, n: Math.round(x.rate) })), { signed: false, color: '--mk-fill' });
  const some = ranked.map((x) => x.days), lo = Math.min(...some), hi = Math.max(...some);
  host.append(cap(`Average bookings per day. Each weekday comes ${lo === hi ? countOf(lo, 'time') : `${fmt(lo)} to ${fmt(hi)} times`} in these dates.`));
  if (todayDow != null && perDow[todayDow].rate != null) host.append(cap(`${DOW_NAME[todayDow]} also counts today, for the hours it has had.`));
  const none = perDow.filter((x) => x.rate == null).map((x) => x.name);
  if (none.length) host.append(cap(`Not drawn: ${andList(none)}. No whole collected day in these dates.`));
}

function splitBlock(host, grid, { wkend, wkday, we, wd }) {
  host.innerHTML = '';
  if (!grid || we == null || wd == null) { empty(host, grid ? 'These dates hold no whole weekend day and weekday to set side by side.' : 'The bookings by weekday did not load.'); return; }
  if (!we && !wd) { empty(host, `No booking in these dates${scope()}.`); return; }
  const top = Math.max(...wkend.concat(wkday).map((r) => r.rate || 0));
  const pair = el('div', 'grid g2'); host.append(pair);
  /* The UAE weekend has been Saturday and Sunday since January 2022, and each
     chart names its days. */
  for (const [title, rows] of [['Monday to Friday', wkday], ['Saturday and Sunday', wkend]]) {
    const box = el('div'); pair.append(box);
    box.append(el('p', 'cap', `<b>${esc(title)}</b>`));
    const c = el('div'); box.append(c);
    gapBars(c, rows, { x: 'x', y: 'rate', label: 'bookings an hour', color: '--ink', gapKey: 'none',
      gapLabel: 'no day of this kind reached this hour', bucketNoun: 'hours', inProgress: false, max: top,
      hatchIf: (r) => r.running, hatchNote: 'the hour in progress', valueFmt: (v) => fmt(v, 1) });
    const pk = rows.filter((r) => r.rate != null && !r.running).reduce((b, r) => (!b || r.rate > b.rate ? r : b), null);
    if (pk) box.append(el('p', 'cap', `Busiest at ${esc(pk.x)}: ${esc(fmt(pk.rate, 1))} an hour.`));
  }
}

/* ── weather and calendar ──────────────────────────────────────────────── */
const HOT = 42;
function weatherBlock(host, days, ctx, w) {
  host.innerHTML = '';
  const byDay = new Map((ctx || []).map((c) => [key(c.day), c]));
  /* Whole days only. A day still being collected has a day's weather against a
     part-day's bookings; a day nobody collected has none and would drag every
     average toward whichever side the hole fell on. */
  const live = w.live ? key(w.live.d) : null;
  const settled = days.map((r) => ({ ...r, ...(byDay.get(key(r.d)) || {}) })).filter((r) => key(r.d) !== live && !r.uncollected);
  const seen = settled.filter((r) => r.temp_max != null && !r.sources_silent);
  if (!seen.length) {
    /* Three different nothings: the answer never came, there is no weather in
       it, or there is weather and no day it can fairly be set against. */
    host.append(note(!ctx ? 'The weather and the calendar did not load.'
      : settled.some((r) => r.temp_max != null) ? 'A feed was silent on every whole day of these dates, so their bookings are short and are not set against the weather.'
        : 'No weather is held for the whole days of these dates.'));
    return;
  }
  const avg = (a) => a.reduce((s, r) => s + (+r.trips || 0), 0) / a.length;
  const rho = link(seen);
  const hottest = seen.reduce((b, r) => (r.temp_max > b.temp_max ? r : b));
  const hot = seen.filter((r) => r.temp_max >= HOT), mild = seen.filter((r) => r.temp_max < HOT);
  const wet = settled.filter((r) => r.precipitation > 0), hol = settled.filter((r) => r.is_holiday), ram = settled.filter((r) => r.is_ramadan);
  const each = (a) => (a.length === 1 ? `${fmt(a[0].trips)} bookings that day` : `${fmt(Math.round(avg(a)))} bookings a day`);
  const tiles = kpiRow([
    { label: 'Hottest day', value: `${Number(hottest.temp_max).toFixed(1)}\u00b0C`,
      sub: hot.length ? `on ${dayStr(hottest.d)}` : `on ${dayStr(hottest.d)}; no day reached ${HOT}\u00b0C` },
    /* A summer figure, in summer. */
    hot.length ? { label: `Bookings on a ${HOT}\u00b0C day`, value: fmt(Math.round(avg(hot))),
      sub: mild.length ? `average of ${countOf(hot.length, 'day')}; cooler days ${fmt(Math.round(avg(mild)))}` : `average of ${countOf(hot.length, 'day')}` } : null,
    /* Two points are not a correlation: r over two is exactly ±1 whatever the
       days are, so production printed "−1.00 · hotter days run quieter" over a
       day fifteen hours long. Three is the smallest number at which it can fail
       to be ±1. */
    rho == null ? { label: 'Temperature and bookings', value: 'Not known', sub: `needs three whole days; these dates have ${fmt(seen.length)}` }
      : { label: 'Temperature and bookings', value: Math.abs(rho) < 0.3 ? 'No clear link' : rho < 0 ? 'Hotter was quieter' : 'Hotter was busier',
        sub: `over ${countOf(seen.length, 'whole day')}` },
    { label: 'Days with rain', value: fmt(wet.length), sub: wet.length ? each(wet) : 'none in these dates' },
    { label: 'Ramadan days', value: fmt(ram.length), sub: ram.length ? each(ram) : 'none in these dates' },
    /* NOT "none in these dates". Nothing has ever written a public holiday
       into calendar_day (driver.js says so of the same two columns), and the
       approved mockup's "Holidays: none" was over a month that held 2 and 3
       December, the UAE's National Day. */
    hol.length ? { label: 'Public holidays', value: fmt(hol.length), sub: each(hol) }
      /* One is marked in the table above, on today or on a day not collected. */
      : [...byDay.values()].some((c) => c.is_holiday) ? { label: 'Public holidays', value: '0', sub: 'one marked above, not a whole day' }
      : { label: 'Public holidays', value: 'Not held', sub: 'no list of them is collected' },
  ]);
  if (rho != null) {
    const t = [...tiles.children].find((x) => /Temperature and bookings/.test(x.textContent));
    if (t) t.title = `Correlation ${rho.toFixed(2).replace(/^-/, '\u2212')}, on a scale from \u22121 to 1. Near 0 means no link.`;
  }
  host.append(tiles);
  if (rho != null) {
    host.append(cap(Math.abs(rho) < 0.3 ? 'Hotter days were neither busier nor quieter in these dates.'
      : 'This is a hint, not a cause: the season, the cars and the drivers changed over the same dates.'));
  }
  const missing = settled.length - seen.length;
  if (missing > 0) host.append(cap(`${countOf(missing, 'whole day')} of these dates ${missing === 1 ? 'has' : 'have'} no weather held, or a feed that was silent, and ${missing === 1 ? 'is' : 'are'} left out.`));
}
/* Pearson's r, or null under three days. */
function link(rows) {
  const n = rows.length;
  if (n < 3) return null;
  const mx = rows.reduce((a, r) => a + +r.temp_max, 0) / n, my = rows.reduce((a, r) => a + (+r.trips || 0), 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (const r of rows) { const dx = +r.temp_max - mx, dy = (+r.trips || 0) - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}
