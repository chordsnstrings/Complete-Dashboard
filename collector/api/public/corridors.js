/* Routes — where the work starts and ends, which routes repeat, and what each
   one earns.
   ──────────────────────────────────────────────────────────────────────────
   Four platforms return a formatted address for pickup and drop-off. Rolled up
   to the area, they answer the dispatch question: given a car free at 07:00,
   where should it be sitting? The area is READ OUT OF the address text — the
   platforms return a string, not a place — so this is evidence of a pattern,
   not a map.

   Rebuilt on 2026-12-25 (side stage). What the audit found, with production's
   figures of that day:
     · seven totals (1,374 routes, 7,467 pairs, 119 "the server sent", 59 "the
       server returned", 14 drawn, 651 areas, 19,300 pickups) under six tiles,
       so no reader could tell what a percentage was of. There is ONE base now,
       the pickups with a known area, and it is the first tile;
     · routes were ranked by count only. The server sends each route's Gross
       Revenue and Revenue per km (api/analytics_routes.js) and the table sorts
       by either;
     · "never leaves the area" was said of Al Garhoud to Al Garhoud, which
       averages 21 km. It says what is known: both ends name the same area;
     · mornings are 5 hours and evenings 6, and the raw counts were set side by
       side, so nearly every area leaned to the evening before anything was
       measured. Both are pickups AN HOUR.
   The bar chart of the busiest routes went: it drew the first rows of the
   table under it. */

import { hbars, scatter, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, note, money, pct, plural,
  countOf, sourceLabel, foldRows, verdict, UBER_FARE_WHY, glance, glanceBand, bandTiles, absenceBand, pageFoot } from './ui.js';
import { q, hrefFilter, state, currentGen, alive, windowLabel } from './data.js';
import { areaName } from './terms.js';
import { dayMonth } from './tz.js';

/* How many areas each panel shows before its fold. */
const SHOWN = 14;
const UNNAMED = '(unrecorded)';
const isNamed = (r) => r.from_area !== UNNAMED && r.to_area !== UNNAMED;
const routeName = (r) => `${areaName(r.from_area)} \u2192 ${areaName(r.to_area)}`;
const hrs = (pair, dflt) => (Array.isArray(pair) && pair.length === 2
  ? `${String(pair[0]).padStart(2, '0')}:00\u2013${String(pair[1]).padStart(2, '0')}:59` : dflt);
const hoursIn = (pair, dflt) => (Array.isArray(pair) && pair.length === 2 ? pair[1] - pair[0] + 1 : dflt);

export async function renderCorridors(root) {
  root.innerHTML = '';
  const gen = currentGen();
  /* The panels are laid out first, so the page has a shape while the one
     answer it reads arrives. */
  const AKB = glanceBand(root, windowLabel());
  loading(AKB.vHost);
  const pTop = panel('Top routes', 'Bookings from one area to another. Press a heading to sort by it.', 'corr-table');
  root.append(pTop.panel); loading(pTop.body);
  const g = el('div', 'grid g2'); root.append(g);
  const pStart = panel('Where bookings start', `Pickup area, ${state.platform ? `${sourceLabel(state.platform)} only` : 'every platform together'}.`, 'corr-start');
  const pWave = panel('Morning and evening pickups, by area', 'Pickups an hour in each part of the day.', 'corr-wave');
  g.append(pStart.panel, pWave.panel); loading(pStart.body); loading(pWave.body);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const pScatter = panel('Route length against Revenue per Trip', 'One dot per route with a fare.', 'corr-scatter');
  const pSame = panel('Starts and ends in the same area', 'Bookings whose pickup and drop-off name one area.', 'corr-same');
  g2.append(pScatter.panel, pSame.panel); loading(pScatter.body); loading(pSame.body);

  let c;
  try { c = await q('/api/geo/corridors'); } catch (e) {
    if (!alive(gen)) return;
    root.innerHTML = '';
    return empty(root, `The routes could not be worked out: ${e.message}`);
  }
  if (!alive(gen)) return;

  if (!c.corridors.length && !c.origins.length) {
    root.innerHTML = '';
    /* A filter that matches nothing is not an empty date range. */
    const box = el('div', 'empty');
    box.innerHTML = state.platform
      ? `<b>No ${esc(sourceLabel(state.platform))} booking in these dates carries an address</b>`
        + 'Not every platform sends one, and a platform with no bookings sends nothing at all.'
      : '<b>No booking in these dates carries an address</b>The pickup and drop-off text comes from the '
        + 'platform; without it there is no area to add up.';
    if (state.platform) {
      const link = el('p', 'cap');
      link.innerHTML = `<a class="lnk" href="${hrefFilter('corridors', { platform: '' })}">Every platform</a>`;
      box.append(link);
    }
    root.append(box);
    return;
  }

  /* ONE BASE. Every share on the page is of the pickups whose address names an
     area, counted by the server over the whole window. The areas and routes the
     page is sent are the busiest 60 and 120: a share of those rows was a share
     of a smaller fleet (52.4% "for the top five areas" was of sixty areas). */
  const t = c.totals || {};
  const unnamed = c.origins.find((o) => o.area === UNNAMED);
  const areas = c.origins.filter((o) => o.area !== UNNAMED);
  const listed = areas.reduce((a, o) => a + o.trips, 0);
  const all = +t.pickups_all || (listed + (unnamed?.trips || 0));
  const base = +t.pickups_named || listed;
  const noArea = all - base;
  const share = (n) => pct((n / base) * 100, 1);
  const between = c.corridors.filter((r) => isNamed(r) && r.from_area !== r.to_area);
  const same = c.corridors.filter((r) => isNamed(r) && r.from_area === r.to_area);
  const topRoute = [...between].sort((a, b) => b.trips - a.trips)[0];
  const top = areas[0];
  const repeat = t.corridors_3plus ?? c.corridors.length;

  /* ── the first line ─────────────────────────────────────────────────────
     How many pickups name an area at all decides whether any of the rest can
     be trusted, so from one in five missing it is said first. The address is
     usually there: it is the area name inside it that is missing. */
  AKB.vHost.innerHTML = '';
  const said = top
    ? `${top.area} is the busiest pickup area, with ${countOf(top.trips, 'pickup')} (${share(top.trips)})`
      + (topRoute ? `. ${routeName(topRoute)} is the busiest route between two areas, with ${countOf(topRoute.trips, 'booking')}` : '')
    : 'No pickup in these dates names an area';
  const poor = all && noArea / all >= 0.2;
  verdict(AKB.vHost, {
    claim: poor ? `${pct((noArea / all) * 100, 0)} of pickup addresses name no area. Of the rest, ${top ? said : 'none is listed'}` : said,
  });

  glance(AKB.tilesHost, bandTiles([
    { label: 'Pickups with a known area', value: fmt(base), hero: true,
      sub: `${pct((base / all) * 100, 1)} of ${fmt(all)}; every share is of these` },
    { label: 'Top 5 pickup areas', value: areas.length ? share(areas.slice(0, 5).reduce((a, o) => a + o.trips, 0)) : null,
      sub: `of ${countOf(t.origins_all ?? areas.length, 'pickup area')}` },
    { label: 'Routes that repeat (3+ bookings)', value: fmt(repeat),
      sub: repeat > c.corridors.length ? `the busiest ${fmt(c.corridors.length)} are listed` : 'all listed below' },
    topRoute ? { label: 'Busiest route between two areas', key: 'top-route', html: esc(routeName(topRoute)), value: routeName(topRoute),
      sub: `${countOf(topRoute.trips, 'booking')}${topRoute.priced ? `, ${money(topRoute.avg_fare, 'AED', 2)} each` : ''}` }
      : { label: 'Busiest route between two areas', na: 'no route between two named areas repeats in these dates' },
    t.same_area == null
      ? { label: 'Start and end in one area', na: 'this server does not count them' }
      : { label: 'Start and end in one area', value: fmt(t.same_area),
        sub: `${share(t.same_area)}${t.same_area_km != null ? `, ${fmt(t.same_area_km, 1)} km on average` : ''}` },
  ], { reasons: { 'Top 5 pickup areas': 'no pickup in these dates names an area' } }).tiles);

  routesTable(pTop.body, c, repeat);
  startsBars(pStart.body, areas, t, noArea, all);
  waveTable(pWave.body, areas, c.wave || {});
  lengthAndFare(pScatter.body, c, t);
  sameArea(pSame.body, same, t);
  notKnown(root, c, t, noArea, all);
}

/* ── the routes ─────────────────────────────────────────────────────────── */
function routesTable(host, c, repeat) {
  host.innerHTML = '';
  if (!c.corridors.length) return void empty(host, 'No route was booked three times in these dates');
  /* An average over 2% of a route's bookings is not the route's average. The
     star is the mark, the words are under the table, and the exact count is on
     hover: the audit asked for "261 of 422" to leave the cell, and a thin
     average must not look like a full one on a screen that has no hover. */
  const half = (n, r) => r.trips > 0 && n / r.trips < 0.5;
  const cell = (text, n, r, what) => `<span${half(n, r) ? ' class="dim"' : ''} title="over the ${fmt(n)} of ${fmt(r.trips)} bookings ${what}">${esc(text)}${half(n, r) ? '\u00a0*' : ''}</span>`;
  const noFare = `<span class="ent-off" title="no booking on this route has a fare yet: mostly Uber, and ${esc(UBER_FARE_WHY)}">\u2014</span>`;
  const anyMin = c.corridors.some((r) => r.avg_min != null);
  /* Request to drop-off CONTAINS the drive to the rider and the wait. The
     header says so unless a platform filed every one of the durations. */
  const filed = c.duration_reported || 0;
  const derived = (c.duration_measured || 0) > filed;
  const area = (a) => (a === UNNAMED ? `<span class="dim">${esc(areaName(a))}</span>` : esc(a));
  const T = tableFrom(c.corridors, [
    { label: 'From', key: 'from_area', render: (r) => area(r.from_area) },
    { label: 'To', key: 'to_area', render: (r) => (isNamed(r) && r.from_area === r.to_area
      ? `${esc(r.to_area)} <span class="dim">(same area)</span>` : area(r.to_area)) },
    { label: 'Bookings', key: 'trips', num: true },
    { label: 'Average trip distance (km)', key: 'avg_km', num: true, sortValue: (r) => (r.avg_km == null ? null : +r.avg_km),
      render: (r) => (r.avg_km == null ? '\u2014' : (+r.avg_km).toFixed(1)) },
    { label: 'Gross Revenue', key: 'gross', num: true, sortValue: (r) => (r.gross == null ? null : +r.gross),
      render: (r) => (r.priced && r.gross != null ? cell(money(r.gross, 'AED', 2), r.priced, r, 'that have a fare') : noFare) },
    { label: 'Revenue per Trip', key: 'avg_fare', num: true, sortValue: (r) => (r.avg_fare == null ? null : +r.avg_fare),
      render: (r) => (r.priced ? cell(money(r.avg_fare, 'AED', 2), r.priced, r, 'that have a fare') : noFare) },
    { label: 'Revenue per km', key: 'revenue_per_km', num: true, sortValue: (r) => (r.revenue_per_km == null ? null : +r.revenue_per_km),
      render: (r) => (r.revenue_per_km == null ? noFare : cell(money(r.revenue_per_km, 'AED', 2), r.rate_n, r, 'that have a fare and a distance')) },
    { label: 'With a fare', key: 'priced', num: true, sortValue: (r) => (r.trips ? r.priced / r.trips : null),
      render: (r) => `<span title="${fmt(r.priced)} of ${fmt(r.trips)} bookings">${pct(r.trips ? (r.priced / r.trips) * 100 : 0, 0)}</span>` },
    ...(anyMin ? [{ label: derived ? 'Request to drop-off (includes waiting)' : 'Average minutes', key: 'avg_min', num: true,
      sortValue: (r) => (r.avg_min == null ? null : +r.avg_min),
      render: (r) => (r.avg_min == null ? '<span class="ent-off" title="no booking on this route records both a request and an end time">\u2014</span>'
        : cell(`${fmt(r.avg_min, 0)} min`, r.min_n, r, 'that record both times')) }] : []),
    { label: 'Platforms', key: 'platforms', render: (r) => esc((r.platforms || []).map(sourceLabel).join(', ')) },
  ], { sortable: true, sortId: 'corr', defaultSort: { key: 'trips', dir: 'desc' } });
  foldRows(host, T, { shown: 12, total: c.corridors.length, noun: 'route', key: 'corridors' });

  const say = (html) => { const p = el('p', 'cap'); p.innerHTML = html; host.append(p); };
  if (c.corridors.some((r) => (r.priced && half(r.priced, r)) || (r.avg_min != null && half(r.min_n, r)))) {
    say('* over fewer than half of the route\u2019s bookings.');
  }
  if (repeat > c.corridors.length) {
    say(`Sorting by money sorts these ${fmt(c.corridors.length)} routes, not all ${fmt(repeat)}: they are the ones booked most often.`);
  }
  const blank = c.corridors.filter((r) => !r.priced).length;
  /* The reason belongs to the routes it is said of: "mostly Uber" is counted
     here, from the platforms of the very rows with no fare. */
  if (blank) {
    const uber = c.corridors.filter((r) => !r.priced && (r.platforms || []).includes('uber')).length;
    say(esc(`${countOf(blank, 'route')} ${plural(blank, 'has', 'have')} no fare yet.${uber ? ` ${uber === blank ? 'All' : fmt(uber)} had Uber bookings, whose fares arrive weekly.` : ''}`));
  }
  if (!anyMin) say('There is no time column: no booking in these dates records both a request and an end time.');
  else if (derived) {
    say('The time contains the approach and the rider\u2019s wait.');
    say(`It runs from the request to the drop-off. ${fmt(c.duration_measured || 0)} bookings record both times`
      + (filed ? `; on ${fmt(filed)} of them the platform sent the length of the ride itself.` : '. None of them came with the length of the ride itself.'));
  }
  say('A booking counts here whether or not it was completed. Gross Revenue is the fares of the bookings that have one.');
}

/* ── where bookings start ───────────────────────────────────────────────── */
function startsBars(host, areas, t, noArea, all) {
  if (!areas.length) return void empty(host, 'No pickup in these dates names an area');
  const base = +t.pickups_named || areas.reduce((a, o) => a + o.trips, 0);
  hbars(host, areas.slice(0, SHOWN).map((o) => ({ label: o.area, n: o.trips })), { signed: false, color: '--mk-fill',
    shareOf: (d) => pct((d.n / base) * 100, 1) });
  if (areas.length > SHOWN) host.append(el('p', 'cap', `The ${fmt(SHOWN)} busiest of ${countOf(t.origins_all ?? areas.length, 'pickup area')}.`));
  /* Taking the unnamed pickups out of a CHART is right — "nowhere" is not a
     place — and doing it silently is not: on production it is more pickups
     than the busiest area has. */
  if (noArea > 0) {
    host.append(el('p', 'cap', esc(`${countOf(noArea, 'further pickup')}, ${pct((noArea / all) * 100, 1)} of all ${fmt(all)}, `
      + `${plural(noArea, 'has', 'have')} no area name in the address and ${plural(noArea, 'is', 'are')} in no bar and no share here.`)));
  }
}

/* ── morning against evening ────────────────────────────────────────────────
   WHICH DAYS THE COMPARISON IS OVER. The server holds a day out of BOTH parts
   until its evening closes at 22:00 Dubai: at 15:17 on 2026-09-02 a today-only
   window had evening = 0 for every area and this page called the whole fleet a
   morning fleet. The page names the day left out.

   PICKUPS AN HOUR, because the morning is 5 hours and the evening 6. */
function waveTable(host, areas, wv) {
  host.innerHTML = '';
  const mH = hrs(wv.morning, '05:00\u201309:59'), eH = hrs(wv.evening, '16:00\u201321:59');
  const mN = hoursIn(wv.morning, 5), eN = hoursIn(wv.evening, 6);
  const rows = areas.filter((o) => o.morning + o.evening >= 3).map((o) => {
    const m = o.morning / mN, e = o.evening / eN;
    return { ...o, m: wv.days ? m / wv.days : m, e: wv.days ? e / wv.days : e, lean: e && m ? (e >= m ? e / m : -(m / e)) : (e ? Infinity : -Infinity) };
  });
  if (!rows.length) {
    if (wv.live_day && !(wv.days ?? 0)) {
      return void empty(host, `Today is the only day in these dates, and its evening (${esc(eH)}) is not over: it is ${esc(wv.as_of || '')} in Dubai now. `
        + 'One morning alone cannot say which part of the day is busier, so nothing is shown until a day has had both.');
    }
    return void empty(host, 'Not enough pickups with an area in either part of the day');
  }
  const word = (r) => {
    const k = Math.abs(r.lean);
    if (k < 1.1) return 'about even';
    const w = r.lean > 0 ? 'evening' : 'morning';
    return Number.isFinite(k) ? `${w}, ${k.toFixed(1)} times` : `${w} only`;
  };
  /* "0.01 against 0.01, 1.7 times" on a small channel: a third figure there. */
  const per = (v) => v.toFixed(rows.every((r) => r.m < 0.1 && r.e < 0.1) ? 3 : 2);
  const T = tableFrom(rows, [
    { label: 'Pickup area', key: 'area' },
    { label: 'Busier part of the day', key: 'lean', render: (r) => esc(word(r)) },
    { label: `Morning, ${mH}`, key: 'm', num: true, render: (r) => `<span title="${fmt(r.morning)} pickups">${per(r.m)}</span>` },
    { label: `Evening, ${eH}`, key: 'e', num: true, render: (r) => `<span title="${fmt(r.evening)} pickups">${per(r.e)}</span>` },
    { label: 'All pickups', key: 'trips', num: true },
  ], { compact: true, sortable: true, sortId: 'corr-wave', defaultSort: { key: 'trips', dir: 'desc' } });
  foldRows(host, T, { shown: SHOWN, total: rows.length, noun: 'area', key: 'corr-wave' });
  /* `days` missing means an older server answered: the hours are still true and
     the number of days is not claimed. */
  host.append(el('p', 'cap', esc(wv.days == null
    ? `Pickups in the whole period divided by the hours in each part: ${fmt(mN)} in the morning, ${fmt(eN)} in the evening.`
    : `Pickups an hour, over ${countOf(wv.days, 'day')}${wv.window_days && wv.window_days > wv.days ? ` of the ${fmt(wv.window_days)} in these dates` : ''}.`)));
  if (wv.live_day) {
    host.append(el('p', 'cap', esc(`${dayMonth(wv.live_day)} is today, so it is in neither part: its evening ends at ${wv.closes || '22:00'}.`)));
  }
  if (areas.length > rows.length) {
    host.append(el('p', 'cap', `${countOf(areas.length - rows.length, 'area')} with fewer than three pickups in the two parts ${plural(areas.length - rows.length, 'is', 'are')} left out.`));
  }
}

/* ── length against fare ────────────────────────────────────────────────────
   An outlier with no name is a dot. The five busiest routes are numbered on
   the chart and named under it — five names of thirty letters do not fit
   beside dots that sit on one another at 4 km, and none fits on a phone — and
   every dot is named on hover. The line is the window's own Revenue per
   km, so "above the line" means more money for each kilometer than usual. */
function lengthAndFare(host, c, t) {
  host.innerHTML = '';
  const dots = c.corridors.filter((r) => isNamed(r) && r.avg_km != null && r.priced > 0 && r.avg_fare != null)
    .sort((a, b) => b.trips - a.trips)
    .map((r) => ({ name: routeName(r), km: +r.avg_km, fare: +r.avg_fare }));
  if (!dots.length) return void empty(host, 'No route in these dates has both a fare and a distance');
  const rate = +t.revenue_per_km || null;
  const five = dots.slice(0, 5);
  scatter(host, dots, { x: 'km', y: 'fare', label: 'name', xLabel: 'Average trip distance (km)', yLabel: 'Revenue per Trip, AED',
    xFmt: (v) => fmt(v, 1), yFmt: (v) => fmt(v, 0), refLine: rate ? { slope: rate } : null,
    tag: (d) => (five.includes(d) ? String(five.indexOf(d) + 1) : null),
    aria: 'Average kilometers against Revenue per Trip, one dot per route' });
  if (rate) host.append(el('p', 'cap', esc(`The line is ${money(rate, 'AED', 2)} per km, the average here. Dots above it earn more.`)));
  const key = el('p', 'cap');
  key.dataset.fx = 'keep';
  key.innerHTML = `The ${fmt(five.length)} booked most often: ${five.map((d, i) => `<b>${i + 1}</b>\u00a0${esc(d.name)}`).join(' \u00b7 ')}. ${countOf(dots.length, 'route')} in all.`;
  host.append(key);
}

/* ── the same area at both ends ─────────────────────────────────────────── */
function sameArea(host, same, t) {
  host.innerHTML = '';
  if (!same.length) {
    return void empty(host, 'No route in this list starts and ends in the same area');
  }
  hbars(host, same.slice(0, 12).map((r) => ({ label: r.from_area, n: +r.trips, km: r.avg_km })), { signed: false, color: '--mk-fill',
    shareOf: (d) => (d.km == null ? 'no distance' : `${(+d.km).toFixed(1)} km`) });
  host.append(el('p', 'cap', 'Bookings, then the average distance.'));
  host.append(el('p', 'cap', 'A long average means these are not short local trips: a round trip, or two places whose addresses name one area.'
    + (t.same_area != null ? ` ${countOf(t.same_area, 'booking')} in all.` : '')));
}

/* ── what the page cannot say ───────────────────────────────────────────── */
function notKnown(root, c, t, noArea, all) {
  const host = el('div'); root.append(host);
  absenceBand(host, [
    { label: 'Pickups with no area recorded', hl: true, fig: fmt(noArea),
      why: noArea ? `${pct((noArea / all) * 100, 1)} of all pickups. No area name in the address.` : 'Every pickup in these dates names an area.' },
    /* Bolt's order feed does send it (src/sources/bolt_orders.js, duration_s). */
    { label: 'Length of the ride', fig: null, none: 'Not shown',
      why: 'Only Bolt sends it. The minutes here include the wait.' },
    { label: 'Whether a route got busier', fig: null, none: 'Not compared',
      why: 'Every figure is for the chosen dates only.' },
  ]);
  note(root, 'An area is a name read out of the address each platform sends, so one place written two ways can appear as two areas.');
  pageFoot({ colophon: [windowLabel(), `${fmt(c.corridors.length)} routes listed`] }, root);
}
