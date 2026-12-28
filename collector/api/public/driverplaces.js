/* The driver page's Territory tab: where they work and park.
   ──────────────────────────────────────────────────────────────────────────
   REBUILT IN STAGE 5 (2026-12-25). What the UI audit found on it, and what
   was measured again before anything moved:

     the tab said "Online 80 h, 80 h of it on a job" while Activity, for the
     same driver and dates, said the hours online are not measured and 24 h
     were spent on trips. Two readings of one idea under one word. The tab no
     longer prints an online figure at all: it prints HOURS IN THE CAR, which
     is what a tracker can see, and the hours on a trip come from the same
     answer Activity reads (/api/driver/kpis).
     six tiles overlapped and added up to nothing. One bar now, whose parts
     add up to the total written under it.
     a day the tracker was silent showed "0 km" on its button. It is a day
     nobody measured, so it is a dash, and the first line of the page says on
     how many of the days worked the tracker reported.
     one area took eight rows, because stops are grouped by 150 metres. The
     table is by area now and each area opens into its spots.

   Two sources, never mixed in one figure: AREAS OF PICKUP AND DROP-OFF come
   from the bookings and cover all of them (/api/driver/territory); TIME AND
   KM come from the car's tracker and cover only the days it reported
   (/api/driver/movement and /movement/track). */
import { hbars, stackedBar } from './charts.js';
import { el, esc, panel, loading, tableFrom, money, pct, fmt, countOf, glance, glanceBand, verdict, pageFoot, UBER_FARE, UBER_FARE_WHY } from './ui.js';
import { say, inDates } from './drivermoney.js';
import { hides, NOT_SHOWN } from './access.js';
import { qAll, href, windowLabel, windowNote } from './data.js';
import { T, OPS } from './terms.js';
import { dayMonth } from './tz.js';
import { makeMap, fitTo } from './map.js';

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const dash = (why) => `<span class="ent-off" title="${esc(why)}">\u2014</span>`;
/* Ground the tracker saw and no address has ever named: the position is
   known and the name is not (terms.js OPS.UNNAMED_AREA). */
const NO_NAME = 'the position is known, and no trip address has ever named this ground';
const areaCell = (a) => (a ? esc(a) : `<span class="ent-off" title="${NO_NAME}">${OPS.UNNAMED_AREA}</span>`);

/* Minutes as hours and minutes, for a sentence or a cell. */
const durWords = (m) => {
  if (m == null || !Number.isFinite(Number(m))) return '\u2014';
  const v = Math.round(Number(m)); const h = Math.floor(v / 60); const r = v % 60;
  return h ? `${fmt(h)} h ${String(r).padStart(2, '0')} min` : `${r} min`;
};
const hhmm = (m) => (m == null ? '\u2014' : `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
/* One way to write a day on this tab: "Thu 24 Dec". It had three. */
const dayWord = (d) => dayMonth(`${d}T12:00:00Z`, { weekday: true });

/* How each pickup or drop-off was placed, in the reader's words. */
const POINT_BASIS = {
  uber_stage: 'Uber\u2019s own pickup or drop-off moment, placed by the car\u2019s tracker',
  booking: 'the booking\u2019s own coordinates',
  seat: 'the first or last tracker reading with the seat occupied',
  trip_end: 'the booking\u2019s end time, placed by the car\u2019s tracker',
};

/* THE HOURS IN THE CAR, SPLIT ONCE. Every minute the tracker measured is in
   exactly one part, so the parts add up to the total: moving by who was
   aboard, standing by what the driver was doing. `stopped_min` is the whole
   of the standing time (src/movement_rollup.js: a stop splits three ways and
   the three add up to it), so the part on a trip is what the other two leave. */
export function carTime(t) {
  if (!t) return null;
  const n = (v) => Number(v) || 0;
  const parts = [
    { key: 'pax', label: 'With a passenger', min: n(t.with_passenger_min), why: 'the seat sensor reported a passenger while the car moved' },
    { key: 'empty', label: 'Driving empty', min: n(t.moving_empty_min), why: 'the seat sensor reported nobody while the car moved' },
    { key: 'unknown', label: 'Driving, seat not reported', min: n(t.moving_seat_unknown_min), why: 'the car moved and nothing says whether anybody was aboard' },
    { key: 'ontrip', label: 'Stopped on a trip', min: Math.max(0, n(t.stopped_min) - n(t.wait_min) - n(t.parked_offline_min)), why: 'a red light, or waiting for the passenger' },
    { key: 'wait', label: 'Stopped, waiting for a trip', min: n(t.wait_min), why: 'the car stood, the driver was online and on no trip' },
    { key: 'off', label: 'Parked off-duty', min: n(t.parked_offline_min), why: 'the car stood, with no trip and no online status' },
  ].filter((p) => p.min > 0);
  const total = parts.reduce((a, p) => a + p.min, 0);
  /* The bar folds a part under 1.5% into one grey end (charts.js stackedBar),
     so its key does too: the swatch beside a name is the colour of its own
     piece of the bar, or the grey of the fold. */
  let slot = 0;
  parts.forEach((p) => { p.color = p.min / total >= 0.015 ? `--cat-${(slot += 1)}` : '--grey'; });
  return { parts, total };
}

/* One area table, for pickups and drop-offs (the operator, 2026-11-15: "also
   show dropoff areas the same way"). A row whose trips did not all come from
   the address says so on hover, and the note under the table says how every
   one was placed, in the API's words (src/place_resolve.js). `end` is
   'pickup' or 'dropoff'. */
function areaTable(body, rows, placement, end) {
  const word = end === 'dropoff' ? 'drop-off' : 'pickup';
  const tip = (r) => Object.entries(r.by_basis || {})
    .map(([b, n]) => `${fmt(n)} ${(placement?.by_basis || []).find((x) => x.basis === b)?.label || b}`).join(' \u00b7 ');
  const named = rows.filter((r) => !r.unplaced);
  const all = Number(placement?.total) || rows.reduce((a, r) => a + (+r.n || 0), 0);
  body.append(tableFrom(rows.slice(0, 12), [
    { label: 'Area', key: 'area',
      render: (r) => (r.unplaced ? `<span class="ent-off" title="${esc(r.label || '')}">${OPS.NO_AREA}</span>`
        : r.by_basis && Object.keys(r.by_basis).some((b) => b !== 'address') ? `<span title="${esc(tip(r))}">${esc(r.area)}</span>` : esc(r.area)) },
    { label: end === 'dropoff' ? 'Drop-offs' : 'Pickups', key: 'n', num: true },
    { label: 'Average trip distance (km)', key: 'avg_km', num: true, render: (r) => (r.avg_km ? fmt(r.avg_km, 1) : dash(`no ${word} here carries a distance`)) },
    { label: T.REVENUE_PER_TRIP, key: 'avg_fare', num: true, absent: UBER_FARE,
      render: (r) => (r.avg_fare ? money(r.avg_fare, 'AED', 2) : dash(`no ${word} in this area carries a fare: ${UBER_FARE_WHY}`)) },
  ], { compact: true, sortable: true, sortId: end === 'dropoff' ? 'dropoff-areas' : 'areas', defaultSort: { key: 'n', dir: 'desc' },
    foot: { area: `All ${end === 'dropoff' ? 'drop-offs' : 'pickups'}`, n: fmt(all), avg_km: '', avg_fare: '' } }));
  if (rows.length > 12) body.append(el('p', 'cap', `The 12 busiest of ${countOf(named.length, 'area')}.`));
  if (placement?.total) {
    const parts = (placement.by_basis || []).map((b) => `${fmt(b.n)} ${b.label}`)
      .concat((placement.unplaced || []).map((u) => `${fmt(u.n)} not placed: ${u.label}`));
    body.append(el('p', 'cap', `How the ${countOf(placement.total, end === 'dropoff' ? 'completed drop-off' : 'pickup')} were placed: ${esc(parts.join(', '))}.`));
  }
}

/* WHERE THEY PARK, BY AREA. The API groups stops into spots of 150 metres;
   an area with eight spots took eight rows. One row an area, opened into its
   spots by the button that counts them. */
function parkTable(body, spots) {
  const by = new Map();
  for (const s of spots) {
    const k = s.area || '';
    if (!by.has(k)) by.set(k, { area: s.area || null, spots: [], visits: 0, minutes: 0, wait_min: 0, ontrip_min: 0, offline_min: 0 });
    const a = by.get(k);
    a.spots.push(s); a.visits += s.visits; a.minutes += s.minutes; a.wait_min += s.wait_min || 0; a.ontrip_min += s.ontrip_min || 0; a.offline_min += s.offline_min || 0;
  }
  const rows = [...by.values()].sort((x, y) => y.minutes - x.minutes);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const node = tableFrom(rows, [
    { label: 'Area', key: 'area', render: (r) => areaCell(r.area) },
    { label: 'Spots', key: 'spots', num: true, render: (r) => `<button type="button" class="lnk park-open" aria-expanded="false" title="show each spot">${countOf(r.spots.length, 'spot')}</button>` },
    { label: 'Stops', key: 'visits', num: true },
    { label: 'Time', key: 'minutes', num: true, render: (r) => durWords(r.minutes) },
    { label: 'Waiting for a trip', key: 'wait_min', num: true, render: (r) => durWords(r.wait_min) },
    /* Waiting and parked came to 29 h 00 of a Time of 31 h 05: the rest was stops
       on a trip, which the server sends and this table left out. */
    { label: 'Stopped on a trip', key: 'ontrip_min', num: true, render: (r) => durWords(r.ontrip_min) },
    { label: 'Parked off-duty', key: 'offline_min', num: true, render: (r) => durWords(r.offline_min) },
  ], { compact: true, foot: rows.length > 1 ? { area: 'Total', spots: countOf(sum('visits') ? spots.length : 0, 'spot'), visits: fmt(sum('visits')), minutes: durWords(sum('minutes')),
    wait_min: durWords(sum('wait_min')), ontrip_min: durWords(sum('ontrip_min')), offline_min: durWords(sum('offline_min')) } : null });
  node.querySelectorAll('.park-open').forEach((b, i) => b.addEventListener('click', () => {
    const tr = b.closest('tr'); const open = b.getAttribute('aria-expanded') === 'true';
    b.setAttribute('aria-expanded', String(!open));
    if (open) { tr.nextElementSibling?.remove(); return; }
    const row = el('tr', 'park-spots');
    const cell = el('td'); cell.colSpan = 7; row.append(cell); tr.after(row);
    cell.append(el('ol', 'spotlist', rows[i].spots.map((s) => `<li>${countOf(s.visits, 'stop')} \u00b7 ${durWords(s.minutes)}`
      + `${s.usual_from_min != null ? ` \u00b7 usually ${hhmm(s.usual_from_min)}\u2013${hhmm(s.usual_to_min)}` : ''}${s.nights ? ` \u00b7 ${countOf(s.nights, 'night')}` : ''}`
      + ` \u00b7 <a class="lnk" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${s.lat},${s.lng}">map \u2197</a></li>`).join('')));
  }));
  body.append(node);
}

export async function renderDriverPlaces(root, id, prof) {
  const w = prof?.window || {};
  const KB = glanceBand(root, windowNote(w.from, w.to));
  loading(KB.vHost);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const areas = panel('Busiest pickup areas', null, 'driver-pickup-areas'); g2.append(areas.panel);
  const drops = panel('Busiest drop-off areas', 'Trips Completed', 'driver-dropoff-areas'); g2.append(drops.panel);
  const timeP = panel('Hours in the car', 'From the car\u2019s tracker, inside the hours the car was this driver\u2019s', 'driver-car-time'); root.append(timeP.panel);
  const parkP = panel('Where they park', 'Stops of ten minutes or more', 'driver-parking'); root.append(parkP.panel);
  /* THE GRANULAR VIEW (2026-11-24, the operator: "in territory let's focus
     on granular view. we need to see territory where they move around, where
     they park everything"). Full width, because a route needs the room. A
     place the car stood is MEASURED, so it is always a filled mark, never the
     hollow ring SPEC §5 keeps for "not measured". */
  const mapP = panel('Map: where they drive and park', 'Choose a day to follow the car\u2019s own route in order', 'driver-map');
  mapP.panel.classList.add('mapwrap', 'terr-big'); root.append(mapP.panel);
  const dayBar = el('div', 'chips terr-days'); mapP.body.append(dayBar);
  const layerBar = el('div', 'chips terr-layers'); mapP.body.append(layerBar);
  const node = el('div', 'mapnode'); mapP.body.append(node);
  const stopP = panel('Stops', null, 'driver-stops'); root.append(stopP.panel);
  const byDay = panel('Day by day', 'What the tracker saw of each day worked', 'driver-tracker-days'); root.append(byDay.panel);
  const g1 = el('div', 'grid g2'); root.append(g1);
  const byArea = panel('Time by area', 'Hours in the car, by the area it was in', 'driver-time-areas'); g1.append(byArea.panel);
  const dmix = panel('Trip distance', 'Trips by length', 'driver-distance'); g1.append(dmix.panel);
  [timeP.body, areas.body, drops.body, dmix.body, byArea.body, byDay.body, parkP.body, stopP.body].forEach(loading);

  const [terr, mix, mv, tk, k] = await Promise.all([qAll('/api/driver/territory', { id }), qAll('/api/driver/mix', { id }),
    qAll('/api/driver/movement', { id }).catch(() => null), qAll('/api/driver/movement/track', { id }).catch(() => null),
    qAll('/api/driver/kpis', { id })]);
  const cov = mv?.coverage || {};
  const tot = mv?.totals || null;
  const inCar = tot?.days_moving ? carTime(tot) : null;
  const daysWorked = +k.days_worked || +tot?.days || 0;
  const seen = (mv?.days || []).filter((d) => d.fixes > 0);
  const lastSeen = seen.map((d) => d.day).sort().pop() || null;
  const lastWorked = (mv?.days || []).map((d) => d.day).sort().pop() || null;
  const onTrip = k.hours_on_job_all_days ?? k.hours_on_job;

  /* The first line: where this driver works from, and how much of it the
     tracker saw. */
  const pickups = Number(terr.placement?.total) || (terr.areas || []).reduce((a, x) => a + (+x.n || 0), 0);
  const top = (terr.areas || []).filter((a) => !a.unplaced)[0] || null;
  KB.vHost.innerHTML = '';
  const dim = seen.length && daysWorked > seen.length;
  verdict(KB.vHost, {
    claim: top ? `${2 * top.n >= pickups ? 'Works mostly from' : 'Picks up most often in'} ${top.area}: ${fmt(top.n)} of ${countOf(pickups, 'pickup')}`
      : `No pickup can be placed ${inDates()}`,
    tone: dim || (mv && !seen.length) ? 'warn' : null,
  });
  /* The days nobody measured are said in the open, never behind a note mark:
     every hour and km below is over the other days only. */
  const quiet = !mv ? null : !seen.length ? 'The car\u2019s tracker reported on none of the days worked, so hours and km are not measured.'
    : dim ? `The car\u2019s tracker reported on ${fmt(seen.length)} of the ${countOf(daysWorked, 'day')} worked${lastSeen && lastWorked && lastSeen < lastWorked ? `, and has sent nothing since ${dayWord(lastSeen)}` : ''}. Hours and km below cover only those days.` : null;
  if (quiet) KB.vHost.append(say(quiet, 'warn'));
  const pax = inCar?.parts.find((p) => p.key === 'pax')?.min || 0;
  const tiles = [
    top ? { label: 'Main pickup area', hero: true, who: false, value: top.area, sub: hides('BK') ? null : `${fmt(top.n)} of ${countOf(pickups, 'pickup')}${top.avg_fare ? ` \u00b7 ${money(top.avg_fare, 'AED', 2)} a trip` : ''}` } : null,
    onTrip == null ? null : { label: OPS.HOURS_ON_TRIP, value: `${fmt(onTrip, 1)} h`, sub: 'request to drop-off, as on Activity' },
    inCar ? { label: 'Hours in the car', value: `${fmt(inCar.total / 60, 1)} h`, sub: `tracker \u00b7 ${fmt(seen.length)} of ${countOf(daysWorked, 'day')} worked` } : null,
    inCar && tot.km ? { label: 'Km with a passenger', value: pct((tot.km_with_passenger / tot.km) * 100), sub: `${fmt(tot.km_with_passenger, 1)} of ${fmt(tot.km, 1)} km` } : null,
    inCar ? { label: 'Time with a passenger', value: `${fmt(pax / 60, 1)} h`, sub: `${pct((pax / inCar.total) * 100)} of the hours in the car` } : null,
  ].filter(Boolean);
  if (tiles.length) glance(KB.tilesHost, tiles);

  /* Hours in the car: one bar, its parts, their total. */
  timeP.body.innerHTML = '';
  if (!mv) timeP.body.append(say('The tracker\u2019s record could not be read from the server, so the hours in the car cannot be shown. The rest of this page does not depend on it.'));
  else if (!inCar) timeP.body.append(say(`Not measured: ${cov.absent || 'nothing in these dates'}.`));
  else {
    const bar = el('div', 'timebar'); timeP.body.append(bar);
    stackedBar(bar, inCar.parts, { label: 'label', value: 'min', valueFmt: durWords, aria: 'Hours in the car, by what the car was doing' });
    bar.querySelector('.legend')?.remove(); /* the table below names every colour */
    timeP.body.append(tableFrom(inCar.parts, [
      { label: 'What the car was doing', key: 'label', render: (p) => `<span title="${esc(p.why)}"><i class="sw" style="background:var(${p.color});margin-right:8px" aria-hidden="true"></i>${esc(p.label)}</span>` },
      { label: 'Time', key: 'min', num: true, render: (p) => durWords(p.min) },
      { label: 'Share', key: '_s', num: true, render: (p) => pct((p.min / inCar.total) * 100) },
    ], { compact: true, foot: { label: 'Hours in the car', min: durWords(inCar.total), _s: '100%' } }));
    if (tot.unseen_online_min) timeP.body.append(el('p', 'cap', `Not in the bar: ${durWords(tot.unseen_online_min)} online with no tracker reading.`));
    const miss = [];
    if (cov.days_not_built) miss.push(`${countOf(cov.days_not_built, 'day')} of these dates not worked out yet`);
    if (cov.days_before_floor) miss.push(`${countOf(cov.days_before_floor, 'day')} before ${dayWord(cov.floor)}, when the tracker record begins`);
    if (tot.parked_quiet_min) miss.push(`${durWords(tot.parked_quiet_min)} of the stops estimated, because the tracker was asleep`);
    timeP.body.append(el('p', 'cap', esc(`${inCar.parts.map((p) => `${p.label}: ${p.why}`).join('. ')}.`)));
    timeP.body.append(el('p', 'cap', esc(`${miss.length ? `${miss.join('. ')}. ` : ''}${mv.basis || ''}`)));
  }

  /* The areas the bookings name. */
  areas.body.innerHTML = '';
  if ((terr.areas || []).length) areaTable(areas.body, terr.areas, terr.placement, 'pickup');
  else areas.body.append(say(terr.pickups.length ? 'No pickup here carries an address, so there is no area to name. The map below has the positions.'
    : 'No pickup in these dates carries an address, so there is no area to name.'));
  drops.body.innerHTML = '';
  if ((terr.dropoff_areas || []).length) areaTable(drops.body, terr.dropoff_areas, terr.dropoff_placement, 'dropoff');
  else drops.body.append(say(terr.dropoff_areas ? 'No completed trip in these dates has a drop-off that can be placed: no address, no position, and no tracker reading near the drop-off time.'
    : 'The drop-off areas did not come with this answer. Load the page again.'));

  /* Where they park. */
  parkP.body.innerHTML = '';
  if (!(tk?.parking || []).length) {
    parkP.body.append(say(!tk ? 'The stops could not be read from the server.'
      : `No parking spot to list: ${tk.absent || 'the car did not stop for ten minutes or more in this driver\u2019s hours'}.`));
  } else parkTable(parkP.body, tk.parking);

  /* The map is drawn either way. An empty map of the emirate still says "no
     position for this person", which a paragraph in its place does not. */
  {
    const map = await makeMap(node, { zoom: 10 });
    /* What a stop was for, from its own split, by the largest part. */
    const what = (x) => {
      const parts = [['waiting for a trip', x.wait_min || 0], ['on a trip', x.ontrip_min || 0], ['parked off-duty', x.offline_min || 0]];
      const best = parts.slice().sort((a, b) => b[1] - a[1])[0];
      return { word: best[1] ? best[0] : 'stopped', key: best[0], detail: parts.filter(([, n]) => n).map(([t, n]) => `${t} ${durWords(n)}`).join(' \u00b7 ') };
    };
    const STILL = { 'waiting for a trip': '--ink', 'on a trip': '--s2', 'parked off-duty': '--grey', stopped: '--grey' };
    const ROUTE = { passenger: '--ink', empty: '--grey', seat_unknown: '--grey' };
    const days = (tk?.days || []).slice().reverse();
    let chosen = null;      // null = every day chosen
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
        `<b>${esc(p.addr || 'pickup')}</b><br>${countOf(p.n, 'pickup')}`
        + `<br>average ${fmt(p.avg_km, 1)} km${p.avg_fare ? ` \u00b7 ${money(p.avg_fare, 'AED', 2)} a trip` : ''}`, { direction: 'top' });
      pts.booked.push([p.lat, p.lng]);
    });
    terr.dropoffs.slice(0, 150).forEach((d) => {
      L.circleMarker([d.lat, d.lng], { radius: 3, color: css('--s3'), weight: 1, fillColor: css('--s3'), fillOpacity: .4 })
        .addTo(groups.booked).bindTooltip(`Drop-off \u00b7 ${esc(d.addr || '')} (${d.n})`, { direction: 'top' });
    });

    const inDay = (x) => chosen == null || x.day === chosen;
    const dayAbsent = (d) => d.absent || (!d.stops && !d.drives && !(d.km > 0) ? 'no tracker reading' : null);
    const draw = () => {
      ['routes', 'stops', 'parking', 'points'].forEach((g) => { groups[g].clearLayers(); pts[g] = []; });
      (tk?.routes || []).filter(inDay).forEach((r) => {
        L.polyline(r.points, { color: css(ROUTE[r.state] || '--grey'), weight: chosen ? 4 : 2.5, opacity: chosen ? 0.9 : 0.5,
          dashArray: r.state === 'seat_unknown' ? '4,4' : null, className: 'terr-route' }).addTo(groups.routes)
          .bindTooltip(`${esc(dayWord(r.day))} ${hhmm(r.s)}\u2013${hhmm(r.e)} \u00b7 ${r.state === 'passenger' ? 'with a passenger'
            : r.state === 'empty' ? 'no passenger' : 'seat not reported'} \u00b7 ${fmt(r.km, 1)} km`, { sticky: true });
        r.points.forEach((pt) => pts.routes.push(pt));
      });
      const dayStops = (tk?.stops || []).filter(inDay);
      const maxS = Math.max(1, ...dayStops.map((x) => x.minutes));
      dayStops.forEach((x, i) => {
        const t = what(x);
        L.circleMarker([x.lat, x.lng], { radius: 4 + 10 * Math.sqrt(x.minutes / maxS), weight: 1.2, color: css('--pin-ring'),
          fillColor: css(STILL[t.key] || '--grey'), fillOpacity: 0.85, className: 'terr-still' }).addTo(groups.stops)
          .bindTooltip(`<b>${chosen ? `Stop ${i + 1} \u00b7 ` : `${esc(dayWord(x.day))} \u00b7 `}${esc(x.area || OPS.UNNAMED_AREA)}</b><br>`
            + `${hhmm(x.s_min)}\u2013${hhmm(x.e_min)} \u00b7 ${durWords(x.minutes)}${x.inferred ? ' (estimated, tracker asleep)' : ''}`
            + `${t.detail ? `<br>${esc(t.detail)}` : ''}${x.plate ? `<br>${esc(x.plate)}` : ''}`, { direction: 'top' });
        pts.stops.push([x.lat, x.lng]);
      });
      const spots = chosen == null ? (tk?.parking || []) : parkingOf(dayStops);
      const maxP = Math.max(1, ...spots.map((x) => x.minutes));
      spots.forEach((x) => {
        const t = what(x);
        L.circleMarker([x.lat, x.lng], { radius: 5 + 13 * Math.sqrt(x.minutes / maxP), weight: x.nights ? 2.5 : 1.2,
          color: css(x.nights ? '--ink' : '--pin-ring'), fillColor: css(STILL[t.key] || '--grey'), fillOpacity: 0.7, className: 'terr-still' })
          .addTo(groups.parking).bindTooltip(`<b>${esc(x.area || OPS.UNNAMED_AREA)}</b><br>${countOf(x.visits, 'stop')} \u00b7 ${durWords(x.minutes)} in all`
            + `${x.nights ? ` \u00b7 ${countOf(x.nights, 'night')}` : ''}<br>${esc(t.detail)}`
            + `${x.usual_from_min != null ? `<br>${chosen ? '' : 'usually '}${hhmm(x.usual_from_min)}\u2013${hhmm(x.usual_to_min)}` : ''}`, { direction: 'top' });
        pts.parking.push([x.lat, x.lng]);
      });
      (mv?.points || []).filter(inDay).forEach((x) => {
        L.circleMarker([x.lat, x.lng], { radius: 4, weight: 1.2, color: css('--pin-ring'),
          fillColor: css(x.kind === 'pickup' ? '--ink' : '--s3'), fillOpacity: 0.8 })
          .addTo(groups.points).bindTooltip(`<b>${x.kind === 'pickup' ? 'Pickup' : 'Drop-off'}</b> \u00b7 ${esc(x.day ? dayWord(x.day) : '')}`
            + `<br>${esc(POINT_BASIS[x.basis] || x.basis)}${x.gap_s != null ? ` (${fmt(x.gap_s)} s away)` : ''}`, { direction: 'top' });
        pts.points.push([x.lat, x.lng]);
      });
      Object.entries(groups).forEach(([g, layer]) => (on[g] ? layer.addTo(map) : layer.remove()));
      const counts = { routes: (tk?.routes || []).filter(inDay).length, stops: pts.stops.length, parking: pts.parking.length,
        points: pts.points.length, booked: terr.pickups.length };
      layerBar.querySelectorAll('button').forEach((b) => {
        b.classList.toggle('on', !!on[b.dataset.layer]); b.setAttribute('aria-pressed', String(!!on[b.dataset.layer]));
        const n = b.querySelector('.dim'); if (n) n.textContent = fmt(counts[b.dataset.layer]);
      });
      dayBar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.day || null) === chosen));
      fitTo(map, Object.keys(on).filter((g) => on[g]).flatMap((g) => pts[g]), { maxZoom: chosen ? 15 : 14 });
      const dot = (c, words, cls = '') => `<span><i class="${cls}" style="background:var(${c});border-radius:50%"></i>${words}</span>`;
      legend.innerHTML = [
        on.routes ? `<span><i style="background:var(${ROUTE.passenger})"></i>route with a passenger</span><span><i style="background:var(${ROUTE.empty})"></i>route without</span><span><i style="background:none;border-top:2px dashed var(--grey);height:0"></i>seat not reported</span>` : '',
        on.stops || on.parking ? dot(STILL['waiting for a trip'], 'waiting for a trip') + dot('--s2', 'stopped on a trip') + dot('--grey', 'parked off-duty', 'terr-still-key') : '',
        on.parking ? '<span>a dark ring: parked overnight</span>' : '',
        on.points ? dot('--ink', 'pickups') + dot('--s3', 'drop-offs') : '',
      ].join('');
      const day = chosen ? (tk?.days || []).find((x) => x.day === chosen) : null;
      const routed = (tk?.days || []).filter((x) => x.pieces > 0);
      const notDrawn = tk?.not_drawn_days || [];
      const silent = (tk?.days || []).filter(dayAbsent).length;
      const waiting = (tk?.pre_granular_days || []).length;
      capNote.textContent = !tk ? 'The routes and stops could not be read from the server.'
        : !(tk.days || []).length || (tk.absent && !routed.length && !(tk.stops || []).length) ? `No route or stop to show: ${tk.absent || cov.absent || 'nothing in these dates'}.`
          : day ? (dayAbsent(day) ? `${dayWord(day.day)}: nothing to draw, ${dayAbsent(day)}.`
            : day.not_drawn ? `${dayWord(day.day)}: the route is not drawn over this many days. Choose fewer dates to see it.`
              : `${dayWord(day.day)}: ${countOf(day.drives, 'drive')}, ${fmt(day.km, 1)} km, ${countOf(day.stops, 'stop')} (${durWords(day.stopped_min)})`
              + `${day.silences ? `, ${countOf(day.silences, 'gap')} in the tracker\u2019s record` : ''}, ${hhmm(day.first_min)} to ${hhmm(day.last_min)}${day.plates.length ? ` in ${day.plates.join(', ')}` : ''}.`)
            : `${countOf(routed.length, 'day')} with a route drawn`
              + `${silent ? `; ${countOf(silent, 'day')} with no tracker reading` : ''}`
              + `${notDrawn.length ? `; ${countOf(notDrawn.length, 'older day')} not drawn, choose fewer dates to see them` : ''}`
              + `${waiting ? `; ${countOf(waiting, 'day')} still being worked out` : ''}.`;
      renderStops();
    };
    /* A chosen day's own parking spots, grouped from its stops the way the
       server groups the range (api/movement_track.js parkingSpots): 150 m. */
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
      /* One night whether it was one long stop or two split by a missed
         reading: an hour of 00:00\u201305:00 between them (NIGHT_MIN). */
      return out.map((sp) => ({ ...sp, nights: sp.night_min >= 60 ? 1 : 0 }));
    }

    function renderStops() {
      stopP.body.innerHTML = '';
      const all = (tk?.stops || []).filter(inDay);
      if (!all.length) {
        const d = chosen ? (tk?.days || []).find((x) => x.day === chosen) : null;
        stopP.body.append(say(!tk ? 'The stops could not be read from the server.'
          : d && dayAbsent(d) ? `No stop to list for ${dayWord(d.day)}: ${dayAbsent(d)}.`
            : chosen ? 'The car did not stop for ten minutes or more in this driver\u2019s hours on this day.'
              : !(tk.days || []).length || tk.absent ? `No stop to list: ${tk.absent || cov.absent || 'nothing in these dates'}.`
                : 'The car did not stop for ten minutes or more in this driver\u2019s hours.'));
        return;
      }
      const rows = chosen ? all : all.slice().sort((a, b) => b.minutes - a.minutes).slice(0, 10);
      stopP.body.append(tableFrom(rows.map((x, i) => ({ ...x, n: i + 1 })), [
        ...(chosen ? [{ label: 'Stop', key: 'n', num: true }] : [{ label: 'Day', key: 'day', render: (x) => `<span class="nb">${esc(dayWord(x.day))}</span>` }]),
        { label: 'From\u2013to', key: 's_min', render: (x) => `<span class="nb">${hhmm(x.s_min)}\u2013${hhmm(x.e_min)}</span>` },
        { label: 'Time', key: 'minutes', num: true, render: (x) => `${durWords(x.minutes)}${x.inferred ? ' <span class="dim" title="the tracker was asleep: the stop is worked out from two readings at one place">estimated</span>' : ''}` },
        { label: 'Area', key: 'area', render: (x) => areaCell(x.area) },
        { label: 'What for', key: 'wait_min', render: (x) => { const t = what(x); return `<span title="${esc(t.detail)}">${esc(t.word)}</span>`; } },
      ], { compact: true, foot: chosen && rows.length > 1 ? { n: 'Total', minutes: durWords(rows.reduce((a, x) => a + x.minutes, 0)) } : null }));
      stopP.body.append(el('p', 'cap', chosen ? `Every stop on ${dayWord(chosen)}, in order.`
        : `The ${rows.length < all.length ? `${fmt(rows.length)} longest of ${fmt(all.length)} stops` : countOf(all.length, 'stop')}. Choose a day on the map to see every stop in order.`));
    }

    const chip = (label, sub, dayKey, why) => {
      const b = el('button', 'chip', `${esc(label)}${sub ? ` <span class="dim">${esc(sub)}</span>` : ''}`);
      b.type = 'button'; if (dayKey) b.dataset.day = dayKey; if (why) b.title = why;
      b.addEventListener('click', () => {
        chosen = dayKey || null;
        /* One day is followed stop by stop; a range by where they park. */
        Object.assign(on, chosen ? { stops: true, parking: false, points: true } : { stops: false, parking: true, points: false });
        draw();
      });
      return b;
    };
    if (days.length) {
      dayBar.append(chip('All days', `${days.length}`, null));
      /* A day the tracker said nothing on is a dash, never "0 km": the driver
         worked it and drove it, and nobody measured how far. */
      days.slice(0, 31).forEach((d) => { const no = dayAbsent(d); dayBar.append(chip(dayWord(d.day), no ? '\u2014' : `${fmt(d.km, 0)} km`, d.day, no)); });
    }
    [['routes', 'Routes'], ['stops', 'Stops'], ['parking', 'Parking spots'], ['points', 'Pickups and drop-offs'], ['booked', 'Booked addresses']].forEach(([g, label]) => {
      const b = el('button', 'chip', `${esc(label)} <span class="dim"></span>`);
      b.type = 'button'; b.dataset.layer = g;
      b.addEventListener('click', () => { on[g] = !on[g]; draw(); });
      layerBar.append(b);
    });
    /* With no route and no stop, open on what there is. */
    if (!(tk?.routes || []).length && !(tk?.parking || []).length) Object.assign(on, { points: !!(mv?.points || []).length, booked: !(mv?.points || []).length });
    draw();

    /* The denominator the booked layer is drawn over (FIX-STATUS PLC): the
       pickup table is over EVERY pickup, so a layer of a few must say how few
       of them carry a position. */
    const plotted = terr.pickups.reduce((a, x) => a + (+x.n || 0), 0);
    if (pts.booked.length && pickups > plotted && !hides('BK')) {
      mapP.body.append(el('p', 'cap', `${fmt(plotted)} of ${fmt(pickups)} pickups carry coordinates and are on the Booked addresses layer. `
        + 'Hotel, Yango and Bolt bookings carry the platform\u2019s own position; Uber sends none, so its pickups are in the table and not on the layer.'));
    }
    if (!Object.values(pts).some((x) => x.length)) {
      mapP.body.append(say('Nothing to draw in these dates: no tracker saw a car of this driver\u2019s in their hours, and no booking carries a position.'));
    }
  }

  byArea.body.innerHTML = '';
  if (!(mv?.areas || []).length) byArea.body.append(say(`Not measured: ${cov.absent || 'no tracker reading in these dates'}.`));
  else {
    const drive = (r) => r.moving_empty_min + r.moving_seat_unknown_min + r.with_passenger_min;
    byArea.body.append(tableFrom(mv.areas.slice(0, 12).map((r) => ({ ...r, drive: drive(r) })), [
      { label: 'Area', key: 'area', render: (r) => areaCell(r.area) },
      { label: 'Stopped', key: 'stopped_min', num: true, render: (r) => `<span title="waiting for a trip ${esc(durWords(r.wait_min))} \u00b7 parked off-duty ${esc(durWords(r.parked_offline_min))}">${durWords(r.stopped_min ?? (r.wait_min + r.parked_offline_min))}</span>` },
      { label: 'Driving', key: 'drive', num: true, render: (r) => `<span title="with a passenger ${esc(durWords(r.with_passenger_min))}">${durWords(r.drive)}</span>` },
      { label: 'Distance (km)', key: 'km', num: true, render: (r) => fmt(r.km, 1) },
    ], { compact: true, sortable: true, sortId: 'move-areas', defaultSort: { key: 'stopped_min', dir: 'desc' } }));
    if (mv.areas.length > 12) byArea.body.append(el('p', 'cap', `12 of the ${fmt(mv.areas.length)} areas the car was in.`));
  }

  /* DAY BY DAY. A day whose tracker said nothing, or whose build failed, says
     which; a part of a day is never left out in silence. */
  byDay.body.innerHTML = '';
  if (!(mv?.days || []).length) byDay.body.append(say(`Not measured: ${cov.absent || 'no tracker reading in these dates'}.`));
  else {
    const why = (r) => (r.failed ? 'this day could not be worked out yet' : r.absent || 'no tracker reading in their hours');
    const cell = (r, v) => (r.fixes ? v : dash(why(r)));
    const rows = mv.days.slice().reverse().map((r) => ({ ...r, car: r.fixes ? carTime(r).total : null }));
    const s = (key) => rows.reduce((a, r) => a + (r.fixes ? +r[key] || 0 : 0), 0);
    byDay.body.append(tableFrom(rows, [
      { label: 'Day', key: 'day', render: (r) => `<a class="nb" href="${esc(href('driver', id, 'day', { on: r.day }))}">${esc(dayWord(r.day))}</a>${r.partial ? ' <span class="dim">so far</span>' : ''}` },
      { label: 'Hours in the car', key: 'car', num: true, render: (r) => cell(r, durWords(r.car)) },
      { label: 'With a passenger', key: 'with_passenger_min', num: true, render: (r) => cell(r, durWords(r.with_passenger_min)) },
      { label: 'Waiting for a trip', key: 'wait_min', num: true, render: (r) => cell(r, durWords(r.wait_min)) },
      { label: 'Distance (km)', key: 'km', num: true, render: (r) => cell(r, fmt(r.km, 1)) },
      { label: 'Pickup area known', key: 'pickups_placed', num: true, absent: hides('BK') ? NOT_SHOWN : undefined, render: (r) => (r.pickups ? `${fmt(r.pickups_placed)} of ${fmt(r.pickups)}` : dash('no pickup on this day')) },
    ], { compact: true, foot: rows.length > 1 ? { day: `Total, ${countOf(seen.length, 'day')} read`, car: durWords(s('car')), with_passenger_min: durWords(s('with_passenger_min')), wait_min: durWords(s('wait_min')),
      km: fmt(s('km'), 1), pickups_placed: hides('BK') ? '' : `${fmt(rows.reduce((a, r) => a + (+r.pickups_placed || 0), 0))} of ${fmt(rows.reduce((a, r) => a + (+r.pickups || 0), 0))}` } : null }));
  }

  dmix.body.innerHTML = '';
  const dist = (mix.distance || []).map((d) => ({ ...d }));
  if (!dist.length) dmix.body.append(say('No trip in these dates reports a distance, so there is no length to sort them by.'));
  else {
    hbars(dmix.body, dist, { label: 'label', value: 'n', seq: true, signed: false, valueFmt: (v) => countOf(v, 'booking') });
    if (dist.some((d) => d.avg_fare != null)) {
      dmix.body.append(tableFrom(dist, [
        { label: 'Trip length', key: 'label' },
        { label: OPS.BOOKINGS, key: 'n', num: true },
        { label: T.REVENUE_PER_TRIP, key: 'avg_fare', num: true, absent: UBER_FARE,
          render: (r) => (r.avg_fare != null ? money(r.avg_fare, 'AED', 2) : dash('no trip of this length reports a fare')) },
      ], { compact: true, foot: { label: 'Total', n: fmt(dist.reduce((a, r) => a + (+r.n || 0), 0)), avg_fare: '' } }));
    }
  }
  pageFoot({ basis: 'Areas come from the bookings and cover all of them. Hours and km come from the car\u2019s tracker and cover only the days it reported.',
    colophon: [windowLabel(), `${countOf((terr.pickups || []).length, 'pickup cluster')}`] }, root);
}
