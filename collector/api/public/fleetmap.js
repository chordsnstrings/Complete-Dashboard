/* THE MAP AND ONE CAR'S DAY (#map, #map/replay/<plate>).
   ─────────────────────────────────────────────────────────────────────
   Moved out of app.js on 2026-12-25 with not one line of the page changed:
   app.js builds the desktop shell when it is imported, so the phone could not
   draw this page and said "Built for a bigger screen" instead. */
import { empty, fmt, gapBars, hbars } from './charts.js';
import { api, href, parseHash, state } from './data.js';
import { hasFix, FIX_FRESH_MIN, rosterSentence, rosterRead } from './fixes.js';
import { CHANNEL_ORDER, channelKey } from './tokens.js';
import { dubaiDay } from './tz.js';
import { $, andList, countOf, dayStr, el, entity, esc, kpiTile, kpiTiles, loading, note, panel, plural, sourceLabel } from './ui.js';

export async function renderMap(root) {
  /* Under the page contract (plan §4 #map, #map/replay): restyle only for the
     live map — toggle, map, markers, marker-click replay, the four tiles, the
     legend, the no-lock note and the permalink kept; the marks take their
     feed's colour with the occupancy state as that feed's ramp, stale an
     outline (map.js), and the legend says so per feed. In replay mode the
     tiles are untoned and an unmeasured one is ABSENT WITH ITS REASON; the
     Distance tile says when the day's fixes came from more than one feed,
     because the straight-line sum then crosses between interleaved devices
     (the plan's owner-ruling defect — flagged, not ruled); and, only in
     replay and only BELOW the map so nothing above it moves, what the fixes
     say: the gaps between them, their status words, the speeds, and this
     car's days. */
  const { makeMap, renderLive, renderJourney } = await import('/map.js');

  // ── controls ──
  const ctl = el('div', 'panel');
  ctl.innerHTML = `
    <div class="btnrow" style="justify-content:space-between">
      <div class="btnrow">
        <button class="btn primary" id="mLive">Fleet right now</button>
        <button class="btn" id="mReplay">Day replay</button>
      </div>
      <div class="btnrow" id="mReplayCtl" style="display:none">
        <select id="mPlate" class="btn"></select>
        <input id="mDay" type="date" class="btn" />
        <button class="btn" id="mGo">Show route</button>
      </div>
    </div>`;
  root.append(ctl);

  const stat = el('div', 'kpis'); root.append(stat);
  const wrap = el('div', 'panel mapwrap');   // mapwrap opts out of the chart svg rule
  wrap.style.padding = '0'; wrap.style.overflow = 'hidden';
  const node = el('div'); node.style.height = '560px'; node.style.width = '100%';
  wrap.append(node); root.append(wrap);
  const legend = el('div', 'legend'); root.append(legend);

  const map = await makeMap(node);
  let layer = null;
  // Assigned once the day list exists, below; the live-map click handler is
  // defined before that and calls it through this binding.
  let refillDays = null;
  const clear = () => { if (layer) { map.removeLayer(layer); layer = null; } };

  /* The mode toggle is state, and it has to move with the map.
     Clicking a live marker drew one vehicle's replay while the toggle still
     read "Live fleet", #mReplayCtl stayed hidden and nothing on screen named
     the car or the day — the reader saw one route on a page claiming to show
     the fleet. Extracted so the marker callback and the button set the same
     thing. */
  const setMode = (mode) => {
    $('#mLive').classList.toggle('primary', mode === 'live');
    $('#mReplay').classList.toggle('primary', mode === 'replay');
    $('#mReplayCtl').style.display = mode === 'replay' ? 'flex' : 'none';
  };

  /* The address follows the map. Written with replaceState, so restoring the
     state does not re-render the view that just produced it. */
  const perma = el('p', 'cap'); root.append(perma);
  /* The replay marks' host is on the page under the contract only: the old
     skin's DOM is held byte for byte by the golden. */
  /* A stack, so its panels are spaced from each other: as a plain div the
     day list sat flush under the three-panel grid (spacing.test, 0px, once
     Arkiv became the default look and this host was drawn by default). */
  const marks = el('div', 'stack'); root.append(marks);
  const showPerma = (mode, plate, day) => {
    const addr = mode === 'replay' && plate
      ? `#map/replay/${encodeURIComponent(plate)}${day ? `?day=${encodeURIComponent(day)}` : ''}`
      : '#map';
    const deeper = plate ? `<a class="lnk" href="${href('vehicle', plate, 'movement', day ? { day } : null)}">`
      + 'the same day with its parked clusters and segment table</a>' : '';
    perma.innerHTML = mode === 'replay' && plate
      ? `Showing <b>${esc(plate)}</b>${day ? ` on ${esc(dayStr(`${day}T12:00:00`))}` : ''}. `
        + `<a class="lnk" href="${esc(addr)}">A link to this replay</a> · ${deeper}.`
      : 'Showing every vehicle reporting a position now. Click a marker to replay that car’s day — '
        + 'the address follows, so the replay can be sent to somebody.';
    try { history.replaceState(null, '', addr); } catch { /* sandboxed frame */ }
  };

  const showLive = async () => {
    clear();
    marks.innerHTML = '';
    let rows;
    /* The plates the tracker has stopped listing are not drawn — /api/live
       leaves them out (FIXLIST C18) — and the legend says so below. */
    const rosterP = rosterRead();
    /* One slow endpoint must not take the page. A 504 here replaced the whole
       of #map — map, controls, legend — with an error box, because this fetch
       had no catch and the throw reached render(). */
    try { rows = await api('/api/live'); } catch (e) {
      stat.innerHTML = '';
      stat.append(note(`The live feed could not be read: ${e.message}`, 'err'));
      const b = el('button', 'btn sec', 'Try again');
      b.onclick = () => showLive(); stat.append(b);
      return;
    }
    const aside = rosterSentence(await rosterP);
    const withGps = rows.filter(hasFix);
    const noLock = rows.length - withGps.length;
    const sensed = withGps.filter((r) => r.seat_occupied != null);
    stat.innerHTML = [
      // Same test as #live, so the two pages stop disagreeing by three markers.
      ['On the map', fmt(withGps.length),
        `of ${fmt(rows.length)} reporting${noLock ? ` · ${fmt(noLock)} with no satellite lock` : ''}`],
      ['Engaged', sensed.length
        ? `${fmt(withGps.filter((r) => r.seat_occupied === true || /engag/i.test(r.status || '')).length)} of ${fmt(sensed.length)}`
        : fmt(withGps.filter((r) => /engag/i.test(r.status || '')).length),
        sensed.length ? 'of those carrying a seat reading — CABMAN DT or FMS'
          : 'no vehicle here carries a seat reading from CABMAN DT or FMS'],
      ['Moving', fmt(withGps.filter((r) => +r.speed > 3).length), 'above 3 km/h'],
      ['Stale', fmt(withGps.filter((r) => r.stale).length), `no fix in ${FIX_FRESH_MIN} min`],
    ].map(([l, n, d]) => kpiTile({ label: l, html: n, sub: d })).join('');
    /* A fourth colour, because "Moving, empty" was asserted for the 82
       vehicles whose feed carried no seat reading at all. renderJourney has
       been tri-state for a while; renderLive and this legend had not caught
       up. A seat reading is CABMAN DT's pad or FMS's live seat count. */
    /* One row per feed on the map: its three ramp steps, named. */
    const feeds = CHANNEL_ORDER.filter((f) => withGps.some((r) => channelKey(String(r.source || '')) === f));
    const unnamed = withGps.some((r) => !channelKey(String(r.source || '')));
    legend.innerHTML = feeds.map((f) => `<span>${['engaged', 'available', 'idle'].map((st) => `<i class="sw" style="background:var(--c-${f}-${st})"></i>`).join('')}`
      + `<b>${esc(sourceLabel(f))}</b>: passenger aboard · moving · stopped</span>`).join('')
      + '<span><i class="sw" style="background:transparent;box-shadow:inset 0 0 0 1.5px var(--ink);outline:1px dashed var(--ink);outline-offset:-1px"></i>Moving — no seat reading on this fix</span>'
      + '<span><i class="sw" style="background:transparent;box-shadow:inset 0 0 0 2px var(--abs-outline)"></i>Stale fix</span>'
      + (unnamed ? '<span><i class="sw" style="background:var(--grey)"></i>A feed this product cannot name</span>' : '');
    if (noLock) {
      legend.innerHTML += `<span class="dim">${countOf(noLock, 'tracker')} `
        + `${plural(noLock, 'is', 'are')} reporting 0,0 — no satellite lock — and ${
          plural(noLock, 'is', 'are')} not drawn.</span>`;
    }
    if (aside) legend.innerHTML += `<span class="dim">${esc(aside)}</span>`;
    /* Set the plate BEFORE asking for the replay. `.click()` synchronously ran
       the replay handler, whose first statement reads the select — so it
       fetched whichever vehicle was previously chosen and drew that one's day
       under the plate you clicked. */
    layer = renderLive(map, withGps, (r) => {
      const sel = $('#mPlate');
      if (sel) {
        if (![...sel.options].some((o) => o.value === r.plate)) sel.append(new Option(r.plate, r.plate));
        sel.value = r.plate;
      }
      /* Refill the day list for the newly-chosen plate BEFORE replaying, or the
         replay reads a date that belongs to the previous vehicle — the same
         race the comment above already describes for the plate itself. */
      refillDays?.();
      // The page is now showing one vehicle's day. Say so.
      setMode('replay');
      showReplay(r.plate);
    });
    if (!withGps.length) {
      empty(stat, rows.length
        ? `${countOf(rows.length, 'vehicle')} reported in, and none of them with a usable position — `
          + 'every fix is missing coordinates or reporting 0,0.'
        : 'No GPS fixes stored yet — CABMAN populates this every 5 minutes');
    }
  };

  /* `plate` is passed explicitly rather than re-read from the DOM, so a caller
     that has just set it cannot race the read. */
  const showReplay = async (plateArg) => {
    const plate = plateArg || $('#mPlate').value, day = $('#mDayList')?.value;
    showPerma('replay', plate, day);
    if (!day) { clear(); return empty(stat, `No stored trail for ${plate || 'this vehicle'} — the replay list is built from days that have fixes.`); }
    if (!plate || !day) return;
    clear();
    let j;
    try { j = await api(`/api/map/journey?plate=${encodeURIComponent(plate)}&day=${day}`); }
    catch (e) {
      stat.innerHTML = '';
      stat.append(note(`That day's trail could not be read: ${e.message}`, 'err'));
      const b = el('button', 'btn sec', 'Try again');
      b.onclick = () => showReplay(plate); stat.append(b);
      return;
    }
    const REPLAY_TILES = [
      ['Fixes', fmt(j.fixes), `on ${day}`],
      ['Distance', fmt(j.distance_km) + ' km', 'between fixes'],
      /* Null, not zero, when no fix this day carried a seat reading. When FMS
         had no seat reading, every FMS-tracked plate showed a hard "0 km · 0%
         of distance" — a positive claim that it drove empty all day, on days
         it ran fifteen bookings. The figure now names the provider that
         measured it, and when two did (the two cars with both trackers) each
         is shown under its own name rather than added. */
      j.occupancy_reported && j.occupied_km != null
        ? ['With passenger', fmt(j.occupied_km) + ' km',
          (j.occupancy_measured_km ? Math.round(j.occupied_km / j.occupancy_measured_km * 100) + '% of measured distance' : '—')
            + (j.occupancy_source ? ` · ${j.occupancy_source}` : '')]
        : j.occupancy_reported
          ? ['With passenger', 'per provider',
            (j.occupancy_by_source || []).map((o) => `${o.label} ${fmt(o.occupied_km)} km`).join(' · ')]
          : ['With passenger', 'not measured', 'no fix this day carried a seat reading from CABMAN DT or FMS'],
      /* The name is a link. This tile named the person who drove the route on
         screen and led nowhere, on the page most likely to raise a question
         about them. */
      ['Driver', j.driver ? entity('driver', j.driver_id, j.driver) : '—',
        j.driver_trips != null ? j.driver_trips + ' trips that day' : 'from the trip record'],
    ];
    const jFeeds = [...new Set((j.segments || []).flatMap((sg) => sg.points).map((pt) => pt.source).filter(Boolean))];
    /* Untoned, and an unmeasured tile ABSENT WITH ITS REASON — a glance row
       with no hero (kpiTile prints a reason only on a glance tile). */
    stat.classList.add('glance');
    stat.innerHTML = kpiTiles(REPLAY_TILES.map(([l, n, d]) => {
      if (l === 'With passenger' && n === 'not measured') return { label: l, na: d, glance: true };
      if (l === 'Driver' && !j.driver) return { label: l, na: 'no custody record names who held the car that day', glance: true };
      if (l === 'Distance' && jFeeds.length > 1) {
        return { label: l, html: n, glance: true, sub: `between fixes from ${countOf(jFeeds.length, 'feed')} (${andList(jFeeds.map(sourceLabel))}), interleaved — `
          + 'a straight line drawn from one device\u2019s fix to the other\u2019s can overstate it; which figure is right awaits an owner\u2019s ruling' };
      }
      return { label: l, html: n, sub: d, glance: true };
    }));
    legend.innerHTML = j.occupancy_reported
      ? jFeeds.map((f) => `<span><i class="sw" style="background:var(--c-${channelKey(f) || 'x'}-engaged, var(--grey))"></i>${esc(sourceLabel(f))}: passenger aboard</span>`
        + `<span><i class="sw" style="background:var(--c-${channelKey(f) || 'x'}-available, var(--grey))"></i>${esc(sourceLabel(f))}: running empty (dashed)</span>`).join('')
        + '<span><i class="sw" style="background:var(--grey)"></i>No seat reading on the fix (dotted)</span>'
        + '<span class="dim">Lines join consecutive 5-minute fixes; a gap over 20 minutes breaks the line '
        + 'rather than guessing the route.</span>'
      : (j.occupancy_reported
      ? [['--s3', 'Passenger aboard'], ['--s1', 'Running empty (dashed)']]
      : [['--grey', 'No seat reading from CABMAN DT or FMS']])
      .map(([c, t]) => `<span><i class="sw" style="background:var(${c})"></i>${t}</span>`).join('')
      + '<span class="dim">Lines join consecutive 5-minute fixes; a gap over 20 minutes breaks the line '
      + 'rather than guessing the route.</span>';
    if (!j.fixes) { empty(stat, `No GPS fixes stored for ${plate} on ${day}`); marks.innerHTML = ''; return; }
    layer = renderJourney(map, j);
    mapReplayMarks(marks, j, plate, day, jFeeds, (d2) => { dayList.value = d2; showReplay(plate); });
  };

  /* Populate the replay pickers from days that actually have a trail.
     A free date input let you pick any day at all, most of which have no fixes,
     so the commonest outcome of using this control was an empty map and no
     explanation. The day list is now per-plate and names who held the car that
     day — which is only correct because /api/map/days stopped joining
     vehicle_current_driver, a view whose whole definition is "whoever has it
     NOW", and started joining custody on the day itself. */
  const days = await api('/api/map/days').catch(() => []);
  const byPlate = new Map();
  days.forEach((d) => {
    const k = d.plate; if (!byPlate.has(k)) byPlate.set(k, []);
    byPlate.get(k).push({ ...d, day: String(d.day).slice(0, 10) });
  });
  const plates = [...byPlate.keys()].sort();
  $('#mPlate').innerHTML = plates.map((p) => `<option>${esc(p)}</option>`).join('')
    || '<option value="">no trails yet</option>';

  const dayList = el('select', 'btn'); dayList.id = 'mDayList';
  const dayNote = el('span', 'cap'); dayNote.id = 'mDayNote';
  $('#mDay').replaceWith(dayList);
  dayList.after(dayNote);
  const fillDays = () => {
    const rows = byPlate.get($('#mPlate').value) || [];
    dayList.innerHTML = rows.map((r) => {
      const who = r.driver_name ? ` · ${r.driver_name}` : '';
      return `<option value="${esc(r.day)}">${esc(dayStr(r.day))} · ${r.fixes} fixes${esc(who)}</option>`;
    }).join('') || '<option value="">no stored days for this vehicle</option>';
    const cur = rows[0]?.current_driver_name;
    /* The API says whether its own list was cut — total/shown/truncated ride on
       every row — and this note ignored it. The picker reached exactly 400 rows
       in production, and the rows are grouped by plate here, so a vehicle whose
       days fell past the cap shows a SHORT menu or an empty one with nothing to
       distinguish that from a car that was never tracked. The day a reader is
       looking for is simply absent. */
    const cut = rows[0]?.truncated ? rows[0] : null;
    dayNote.textContent = rows.length
      ? `${countOf(rows.length, 'replayable day')}` + (cur ? ` · held today by ${cur}` : '')
        + (cut ? ` · the picker holds the ${fmt(cut.shown)} newest days across the fleet of `
          + `${fmt(cut.total)} — narrow the range to reach older ones` : '')
      : (cut
        ? `No day for this vehicle is in the picker. It holds the ${fmt(cut.shown)} newest days `
          + `across the whole fleet, of ${fmt(cut.total)} — narrow the range to reach this one.`
        : 'This vehicle has no stored trail.');
  };
  refillDays = fillDays;
  fillDays();
  $('#mPlate').addEventListener('change', fillDays);

  $('#mLive').onclick = () => { setMode('live'); showPerma('live'); stat.classList.remove('glance'); showLive(); };
  $('#mReplay').onclick = () => { setMode('replay'); showReplay(); };
  $('#mGo').onclick = () => showReplay();
  $('#mPlate').addEventListener('change', () => showReplay());
  dayList.onchange = () => showReplay();

  /* Open on what the address asked for. `#map/replay/<plate>?day=…` is a real
     destination now — this view's state lived only in the DOM, so the one
     screen an operator would most want to send to a colleague could not be
     sent, on a product whose whole design is that every destination is a URL. */
  const askedPlate = state.param === 'replay' ? state.sub : null;
  if (askedPlate && byPlate.has(askedPlate)) {
    $('#mPlate').value = askedPlate;
    fillDays();
    const askedDay = parseHash().day;
    if (askedDay && (byPlate.get(askedPlate) || []).some((d) => d.day === askedDay)) dayList.value = askedDay;
    setMode('replay');
    await showReplay(askedPlate);
    return;
  }
  setMode('live');
  showPerma('live');
  await showLive();
}

/* ── #map/replay under the page contract: what the fixes say ───────────── */
/* Below the map, replay only. Off the journey this page already fetched,
   and this car's own days (/api/map/days?plate= — the unfiltered list is
   capped at 400 rows across the fleet, so the plate is passed). */
async function mapReplayMarks(host, j, plate, day, feeds, openDay) {
  host.innerHTML = '';
  const pts = (j.segments || []).flatMap((sg) => sg.points).filter((pt) => pt.t)
    .sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const one = feeds.length === 1 ? feeds[0] : null;
  const tone = (st) => (one ? `--c-${channelKey(one) || 'x'}-${st}` : '--mk-fill');
  const g1 = el('div', 'grid g3'); host.append(g1);
  /* How long between one fix and the next. */
  const gp = panel('How long between one fix and the next', `${countOf(Math.max(0, pts.length - 1), 'gap')} on ${dayStr(`${day}T12:00:00`)}`, 'map-gaps');
  g1.append(gp.panel);
  const gaps = pts.slice(1).map((pt, i) => (Date.parse(pt.t) - Date.parse(pts[i].t)) / 60000);
  const GB = [[0, 3, 'under 3 min'], [3, 6, '3–6 min'], [6, 10, '6–10 min'], [10, 20, '10–20 min'], [20, 60, '20–60 min, the line broken'], [60, Infinity, 'an hour or more, broken']];
  if (gaps.length) {
    const b = el('div'); gp.body.append(b);
    hbars(b, GB.map(([lo, hi, label]) => ({ label, n: gaps.filter((x) => x >= lo && x < hi).length, broken: lo >= 20 })),
      { signed: false, colorFor: (x) => (x.broken ? '--grey' : tone('engaged')) });
    gp.body.append(el('p', 'cap', `The longest silence was ${fmt(Math.max(...gaps))} minutes. A gap over 20 minutes breaks the line rather than inventing a route.`));
  } else gp.body.append(note('One fix, so no gap to measure.'));
  /* What each fix said it was doing — the feed's own status words. */
  const sp = panel('What each fix said it was doing', 'The status word on each fix, counted', 'map-status');
  g1.append(sp.panel);
  const by = new Map(); pts.forEach((pt) => { const k = pt.status || 'no status'; by.set(k, (by.get(k) || 0) + 1); });
  const sb = el('div'); sp.body.append(sb);
  hbars(sb, [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, n]) => ({ label, n })), { signed: false, color: tone('available') });
  /* How fast it was going — moving fixes only; a fix with no speed is not a stop. */
  const vp = panel('How fast it was going', 'Fixes above 3 km/h, by speed', 'map-speed');
  g1.append(vp.panel);
  const moving = pts.filter((pt) => pt.speed != null && +pt.speed > 3).map((pt) => +pt.speed);
  const noSpeed = pts.filter((pt) => pt.speed == null).length;
  const SB = [[3, 20], [20, 40], [40, 60], [60, 80], [80, 100], [100, 120], [120, Infinity]];
  if (moving.length) {
    const b = el('div'); vp.body.append(b);
    hbars(b, SB.map(([lo, hi]) => ({ label: hi === Infinity ? `${lo} km/h or more` : `${lo}–${hi} km/h`, n: moving.filter((v) => v >= lo && v < hi).length })),
      { signed: false, color: tone('engaged') });
  } else vp.body.append(note('No fix this day reported the car above 3 km/h.'));
  vp.body.append(el('p', 'cap', `Top speed ${moving.length ? `${fmt(Math.max(...moving))} km/h` : 'not reached above 3 km/h'}`
    + (noSpeed ? `; ${countOf(noSpeed, 'fix')} carried no speed and ${noSpeed === 1 ? 'is' : 'are'} not counted.` : '.')));
  /* This car's days: fixes a day and the top speed, today drawn unfinished. */
  const dp = panel('This car\u2019s days', 'Fixes a day, and the top speed each day; click a day to replay it', 'map-days');
  host.append(dp.panel); loading(dp.body);
  let rows = [];
  try { rows = (await api(`/api/map/days?plate=${encodeURIComponent(plate)}`)) || []; } catch { rows = null; }
  dp.body.innerHTML = '';
  if (rows == null) { dp.body.append(note('This car\u2019s days could not be read.')); return; }
  const got = rows.map((r) => ({ d: String(r.day).slice(0, 10), fixes: +r.fixes || 0, top: r.max_speed != null ? +r.max_speed : 0,
    trips: r.driver_trips })).sort((a, b) => (a.d < b.d ? -1 : 1));
  if (!got.length) { dp.body.append(note('No stored trail for this car in this window.')); return; }
  /* Every day from the first trail to the last, a day with none drawn as an
     outline rather than left out, and today drawn unfinished (gapBars). */
  const byD = new Map(got.map((r) => [r.d, r]));
  const series = [];
  for (let t = Date.parse(`${got[0].d}T12:00:00Z`); t <= Date.parse(`${got[got.length - 1].d}T12:00:00Z`); t += 864e5) {
    const k = dubaiDay(new Date(t));
    series.push(byD.get(k) || { d: k, fixes: 0, top: 0, trips: null, none: true });
  }
  const g2 = el('div', 'grid g2'); dp.body.append(g2);
  const a = el('div'); const b = el('div'); g2.append(a, b);
  a.append(el('h4', 'sub', 'Fixes a day'));
  const a1 = el('div'); a.append(a1);
  gapBars(a1, series, { x: 'd', y: 'fixes', label: 'fixes', gapKey: 'none', gapLabel: 'no stored trail this day', color: tone('engaged'), onClick: (r) => { if (!r.none) openDay(r.d); } });
  b.append(el('h4', 'sub', 'Top speed a day'));
  const b1 = el('div'); b.append(b1);
  gapBars(b1, series, { x: 'd', y: 'top', label: 'top speed', gapKey: 'none', gapLabel: 'no stored trail this day', color: '--mk-fill', valueFmt: (v) => `${fmt(v)} km/h`, onClick: (r) => { if (!r.none) openDay(r.d); } });
  const trips = got.filter((r) => r.trips != null);
  dp.body.append(el('p', 'cap', `${countOf(got.length, 'day')} with a trail`
    + (trips.length ? `; on those days the driver who held the car filed ${fmt(trips.reduce((x, r) => x + (+r.trips || 0), 0))} bookings.` : '.')
    + (rows[0]?.truncated ? ` The list holds the ${fmt(rows[0].shown)} newest of ${fmt(rows[0].total)}.` : '')));
}
