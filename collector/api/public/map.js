/* The maps: where every car is now, and where one car went on a given day.
   Tiles come from OpenStreetMap; positions come from the CABMAN 5-minute poll and
   FMS live feed already in telemetry_snapshot.

   The honest bit: a 5-minute sample is a sequence of sightings, not a traced route.
   We draw straight lines between consecutive fixes and break the line wherever the
   gap is long enough that a straight line would be a lie (handled server-side in
   /api/map/journey), so the map never invents a road the car may not have taken. */
import { timeStr, esc, sourceLabel } from './ui.js';
import { channelKey } from './tokens.js';
import { ageText, stateLabel, framed, oldPlace, JOBS, jobOf, jobLabel } from './live_model.js';

/* One host, no {s} subdomains: OpenStreetMap retired a/b/c.tile in favour of
   tile.openstreetmap.org over HTTP/2, and the subdomains only split the
   browser's connection for nothing. */
const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
/* THE TILE SERVERS REFUSE A REQUEST THAT CARRIES NO REFERER.
   ─────────────────────────────────────────────────────────────────────────
   Every map in the product rendered as a wall of "Access blocked — App is not
   following the tile usage policy of OpenStreetMap's volunteer-run servers"
   (HTTP 403), from 2026-09-28. That day's hardening (073c243) set
   `Referrer-Policy: same-origin` on every response, which is right for the
   product — a URL here can carry a driver id or a date — and which also means
   a cross-origin image request goes out with no Referer at all. OSM's policy
   requires one from a browser, and blocks the tile otherwise.
   So the tile images, and only they, send the ORIGIN — the site's address and
   nothing after it, never the page path or query — which is what the policy
   asks for and all it gets. The page-wide header stays as it is.
   test/map_tiles_referrer.test.mjs. */
const OSM_REFERRER = 'strict-origin';
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const DUBAI = [25.2048, 55.2708];

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
/* Under the page contract (plan §4 #map) a mark is its FEED's colour, and
   what the car is doing is a step of that feed's own ramp — engaged (a
   passenger aboard) the identity, moving the middle step, stopped the light
   end (tokens.js RAMP; --c-<feed>-<state>, which follow the theme). A feed
   this product cannot name is neutral grey, never a borrowed hue. */
export const rampOf = (source, state) => {
  const k = channelKey(String(source || ''));
  return k ? css(`--c-${k}-${state}`) : css('--grey');
};

/* Leaflet, fetched the first time a map is actually drawn.
   ─────────────────────────────────────────────────────────────────────────
   It was loaded by index.html on every page: 44kb of script and 4kb of CSS
   downloaded, parsed and executed on the overview, the roster, the settlement
   page and every other view with no map on it — which is most of them. Three
   views draw a map.

   Loaded here instead, once, and shared: the promise is cached so two panels on
   one page do not each fetch it, and a failure is not cached, so a map that
   failed to load because the connection dropped can be retried by opening the
   page again.

   Still vendored locally rather than from a CDN — the reason for that has not
   changed, only when it is fetched. */
let leafletReady = null;
export function ensureLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletReady) return leafletReady;
  leafletReady = new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = '/vendor/leaflet.css';
    document.head.append(link);
    const js = document.createElement('script');
    js.src = '/vendor/leaflet.js';
    js.onload = () => {
      if (!window.L) return reject(new Error('leaflet loaded but L is undefined'));
      // Leaflet works out where its marker images live by reading a background-image
      // off a probe element styled by leaflet.css. Injected together, the script can
      // win the race against the stylesheet and the probe comes back empty, which
      // gives a broken-image marker for the first fix. Stating the path removes the
      // race entirely — we know where we put the files.
      window.L.Icon.Default.imagePath = '/vendor/images/';
      resolve(window.L);
    };
    js.onerror = () => reject(new Error('leaflet failed to load'));
    document.head.append(js);
  }).catch((e) => {
    // Not cached: a dropped connection should not disable maps for the session.
    leafletReady = null;
    throw e;
  });
  return leafletReady;
}

export async function makeMap(node, { zoom = 10 } = {}) {
  await ensureLeaflet();
  // zoomSnap:0 is what actually makes "fit the points" fit. By default Leaflet
  // rounds the fitted zoom DOWN to a whole number, so a spread needing z=11.9
  // renders at z=11 and the markers sit in the middle of a half-empty panel.
  // Fractional zoom lets fitBounds use the level the data really needs; the
  // +/- buttons then step by a half so they still feel like zoom controls.
  const map = L.map(node, {
    zoomControl: true, attributionControl: true, zoomSnap: 0, zoomDelta: 0.5, wheelPxPerZoomLevel: 90,
  }).setView(DUBAI, zoom);
  L.tileLayer(OSM, { attribution: OSM_ATTR, maxZoom: 19, referrerPolicy: OSM_REFERRER }).addTo(map);
  /* The shell needs a handle on the live map. Leaflet caches the container's
     size and does not observe it, so when the full-page view removes the
     236px rail the map keeps the old width and renders grey down one side.
     The ResizeObserver below covers the panel settling on first paint; this
     covers a change the shell makes later. */
  window.__fleetMap = map;

  // Leaflet sizes itself — and its SVG overlay — from the container at creation time.
  // We build the map inside a panel that is still being laid out, so without this the
  // SVG pane ends up 0×0: polylines exist in the DOM with correct coordinates but are
  // clipped to nothing, which looks exactly like "the map is broken". A single
  // setTimeout is a race; observing the container is not.
  const nudge = () => {
    if (!node.clientWidth || !node.clientHeight) return;
    map.invalidateSize({ animate: false });
    // Re-frame after the size settles: a fit computed against a 0-height panel
    // leaves the markers clustered in the middle at the wrong zoom.
    if (map._fitAgain) map._fitAgain();
  };
  requestAnimationFrame(nudge);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(nudge);
    ro.observe(node);
    map.once('unload', () => ro.disconnect());
  }
  setTimeout(nudge, 250);      // belt and braces for slow font/layout settles
  return map;
}


/* Frame a set of points as tightly as the container allows.
   `fitBounds(bounds.pad(n))` was wrong twice over: `pad` inflates the bounds in
   *degrees*, so the framing loosened as the spread grew, and a fit computed
   before the panel finished laying out picked a zoom for the wrong container
   size. This keeps the padding in pixels, caps the zoom so a lone point doesn't
   land on a rooftop, and re-fits whenever the container is resized. */
export function fitTo(map, points, { maxZoom = 15, padding = [28, 28] } = {}) {
  /* A tracker reporting 0,0 has no satellite lock; it is not sitting in the
     Gulf of Guinea. One such point in a Dubai fleet stretches the bounds
     across two continents and renders every real position as a single pixel —
     which looks exactly like a map that failed to load. Excluded from the
     FRAMING here, where every map in this product passes: a caller that has
     already dropped the bad fix loses nothing, and one that has not keeps a
     usable map. */
  const pts = (points || []).filter((p) => p && p[0] != null && p[1] != null &&
    isFinite(p[0]) && isFinite(p[1]) && !(Math.abs(p[0]) < 0.5 && Math.abs(p[1]) < 0.5));
  if (!pts.length) { map.setView(DUBAI, 10); return; }
  const b = L.latLngBounds(pts);
  const apply = () => {
    if (!map.getContainer().clientWidth) return;
    // A single point (or several at the same spot) has no extent to fit, so
    // fitBounds would zoom to maximum. Centre it at a readable scale instead.
    if (b.getNorthEast().equals(b.getSouthWest())) map.setView(b.getCenter(), Math.min(maxZoom, 14));
    else map.fitBounds(b, { padding, maxZoom, animate: false });
  };
  apply();
  map._fitAgain = apply;                 // re-run once the container settles
  requestAnimationFrame(apply);
  setTimeout(apply, 300);
}

/* FLEET RIGHT NOW: one mark a car, and its SHAPE says what the car is doing.
   ─────────────────────────────────────────────────────────────────────
   The state used to be a step of the feed's own color: three purples for
   CABMAN, three more for FMS, told apart by nobody (UI audit S7B, 2026-12-25).
   Now a full disc has a passenger on board, a ring is moving, a small dot is
   standing and an outline with nothing in it is an old position. The color is
   the feed's identity alone, and the hover names it in words.

   `cars` are live_model.js carOf() rows, so the map, the list and the counts
   above them read one answer. The mark sits at the last place the TRACKER put
   the car, however new Uber's status is: 40 of 136 cars on production had an
   Uber status as their newest row, which carries no place, and any of them
   with a tracker was left off the map with "no satellite lock". */
export const markOf = (c) => {
  const colour = rampOf(c.position?.source || c.source, 'engaged');
  const old = oldPlace(c) || c.state === 'stale' || c.state === 'silent' || c.state === 'none';
  if (old) return { radius: 5.5, color: css('--abs-outline') || css('--grey'), weight: 2, fillColor: colour, fillOpacity: 0 };
  if (c.state === 'trip') return { radius: 7.5, color: css('--pin-ring'), weight: 1.5, fillColor: colour, fillOpacity: 0.95 };
  if (c.state === 'moving') return { radius: 5.5, color: colour, weight: 3, fillColor: css('--pin-ring'), fillOpacity: 1 };
  return { radius: 4, color: css('--pin-ring'), weight: 1, fillColor: colour, fillOpacity: 0.95 };
};
export function renderLive(map, cars, onPick, { frame = true } = {}) {
  const layer = L.layerGroup().addTo(map);
  const pts = [];
  /* Two vehicles at the same rank round to the same pixel, and the one
     underneath cannot be clicked at all — a click on the fourth marker timed
     out because a different vehicle's shape was intercepting the pointer.
     Co-located markers are pushed onto a small deterministic spiral: the same
     plate lands in the same place on every load, and every one of them can be
     reached. A cluster plugin would be better and we do not vendor one. */
  const seen = new Map();
  const nudge = (lat, lng) => {
    const key = `${(+lat).toFixed(4)},${(+lng).toFixed(4)}`;
    const n = seen.get(key) || 0;
    seen.set(key, n + 1);
    if (!n) return [+lat, +lng];
    const a = n * 2.399963;                          // golden angle, so the ring fills evenly
    const rad = 0.00016 * Math.sqrt(n);              // ≈18m per step at this latitude
    return [+lat + rad * Math.cos(a), +lng + rad * Math.sin(a)];
  };
  /* Old positions first, so a car that is working is never under one that has
     been silent since the spring. */
  for (const c of [...cars].filter((x) => x.position).sort((a, b) => (b.position.age ?? 0) - (a.position.age ?? 0))) {
    const at = nudge(c.position.lat, c.position.lng);
    const m = L.circleMarker(at, { ...markOf(c), className: `lv-${c.state}` }).addTo(layer);
    /* Speed and seat are the tracker's words at its last report, so they are
       printed only with the age of that report beside them. */
    const doing = [oldPlace(c) ? 'Old position' : null, c.fresh ? stateLabel(c.state) : 'Tracker late', c.fresh && c.speed != null ? `${Math.round(c.speed)} km/h` : null].filter(Boolean).join(', ');
    const seat = !c.fresh ? null : c.seat == null ? 'no seat reading' : c.seat ? null : 'seat empty';
    m.bindTooltip([`<b>${esc(c.plate)}</b>`, c.driver ? esc(c.driver) : null, c.position.place?.area ? esc(c.position.place.area) : null,
      esc([doing, seat].filter(Boolean).join(', ')), c.uberWord ? esc(`Uber: ${c.uberWord}, ${ageText(c.uberAge)} ago`) : null,
      esc(`Position ${ageText(c.position.age) || 'of unknown age'} old, from ${sourceLabel(c.position.source)}`)].filter(Boolean).join('<br>'),
      // Sticky, so a marker under the pointer keeps its label while you aim.
      { direction: 'top', sticky: true });
    if (onPick) m.on('click', () => onPick(c));
    pts.push(at);
  }
  /* The first view fits the middle 95% of the cars; the page says how many are
     outside it (live_model.js framed). A refresh keeps the reader's own view. */
  const f = framed(pts);
  layer.outside = f.outside;
  layer.showAll = () => fitTo(map, pts, { maxZoom: 14 });
  layer.showMost = () => fitTo(map, f.inside, { maxZoom: 14 });
  if (frame) layer.showMost();
  return layer;
}

/* The four marks, drawn the way the map draws them, for the legend. */
export function liveLegend(sources) {
  const one = sources[0];
  const dot = (state) => { const m = markOf({ state, source: one }); return `<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="${m.radius}" fill="${m.fillColor}" fill-opacity="${m.fillOpacity}" stroke="${m.color}" stroke-width="${m.weight}"/></svg>`; };
  return `<p class="legend lg lg-map">${[['trip', 'Passenger on board'], ['moving', 'Moving'], ['standing', 'Standing'], ['stale', 'Old position (30 min or more)']]
    .map(([s, w]) => `<span class="lg-i">${dot(s)}${w}</span>`).join('')}${sources.length > 1 ? sources.map((s) => `<span class="lg-i"><i class="sw" style="background:${rampOf(s, 'engaged')}"></i>${esc(sourceLabel(s))}</span>`).join('') : ''}</p>`;
}

/* ── one car, one day, by what it was doing ────────────────────────────────
   The server says of each report whether the passenger on board had a booking
   (api/server.js /api/map/journey, `job`). Color AND pattern say it, so the
   route reads the same to somebody who cannot tell red from violet. */
const LINE = {
  booking: () => ({ weight: 5, opacity: 0.95 }),
  no_booking: () => ({ weight: 6, opacity: 1, color: css('--critical'), ladder: true }),
  undecided: () => ({ weight: 4, opacity: 0.95, dashArray: '14,6', color: css('--ink') }),
  to_pickup: () => ({ weight: 3, opacity: 0.9, dashArray: '9,5' }),
  empty: () => ({ weight: 2.5, opacity: 0.9, dashArray: '3,5' }),
  booking_unread: () => ({ weight: 2.5, opacity: 0.9 }),
  unread: () => ({ weight: 2, opacity: 0.8, dashArray: '1,5', color: css('--grey') }),
};
const lineOf = (job, source) => ({ color: rampOf(source, 'engaged'), dashArray: null, ...(LINE[job] || LINE.unread)() });
/** Whether an answer says what each report was doing, or only the seat. */
export const hasJobs = (j) => (j?.segments || []).some((s) => s.points.some((p) => p.job));
export function dayLegend(j) {
  const pts = (j.segments || []).flatMap((s) => s.points); const src = pts[0]?.source;
  const line = (l, w) => `<span class="lg-i"><svg width="34" height="10" viewBox="0 0 34 10" aria-hidden="true"><path d="M1 5H33" fill="none" stroke="${l.color}" stroke-width="${l.weight}"${l.dashArray ? ` stroke-dasharray="${l.dashArray}"` : ''}/>${l.ladder ? `<path d="M1 5H33" fill="none" stroke="${css('--pin-ring')}" stroke-width="2.5" stroke-dasharray="2,5"/>` : ''}</svg>${esc(w)}</span>`;
  const items = hasJobs(j) ? JOBS.filter((k) => pts.some((p) => jobOf(p) === k.id)).map((k) => line(lineOf(k.id, src), k.label))
    : [[(p) => p.occupied === true, 'engaged', 4, null, 'Passenger on board'], [(p) => p.occupied === false, 'available', 3, '5,6', 'Seat empty'], [(p) => p.occupied == null, null, 3, '2,4', 'No seat reading']]
      .filter(([is]) => pts.some(is)).map(([, st, weight, dashArray, w]) => line({ color: st ? rampOf(src, st) : css('--grey'), weight, dashArray }, w));
  return `<p class="legend lg lg-map">${items.join('')}</p>`;
}

/* One vehicle, one day: each segment, and what the car was doing along it. An
   answer that carries the seat reading alone (the driver's day page builds its
   own) is drawn from that, as it always was. */
export function renderJourney(map, journey) {
  const layer = L.layerGroup().addTo(map);
  const all = [];
  const jobs = hasJobs(journey);
  const kind = (p) => (jobs ? jobOf(p) : p.occupied);
  (journey.segments || []).forEach((seg) => {
    const pts = seg.points.filter((p) => p.lat != null).map((p) => [p.lat, p.lng]);
    if (pts.length < 2) {
      if (pts.length === 1) L.circleMarker(pts[0], { radius: 4, color: css('--grey'), fillOpacity: .7 }).addTo(layer);
      all.push(...pts); return;
    }
    // a segment can change occupancy mid-way; split so colour stays truthful
    let run = [seg.points[0]];
    const flush = () => {
      if (run.length < 2) { run = [run[run.length - 1]]; return; }
      if (jobs) {
        const job = jobOf(run[0]); const { ladder, ...style } = lineOf(job, run[0].source); const path = run.map((p) => [p.lat, p.lng]);
        const line = L.polyline(path, { ...style, className: `jb-${job}` }).addTo(layer);
        if (ladder) L.polyline(path, { color: css('--pin-ring'), weight: 2.5, dashArray: '2,5', interactive: false }).addTo(layer);
        line.bindTooltip(`${jobLabel(job)}<br>${timeStr(run[0].t)} to ${timeStr(run[run.length - 1].t)}`, { sticky: true });
        run = [run[run.length - 1]];
        return;
      }
      /* Tri-state: true, false, or null for "this feed does not report it".
         Coercing null to false drew the whole trail dashed in the running-empty
         colour with a "Running empty" tooltip — a claim, not an absence. */
      const occ = run[0].occupied;
      const occupied = occ === true, unknown = occ === null || occ === undefined;
      /* Under the contract the line is its feed's ramp: occupied the
         identity, running empty the middle step (dashed, as before); a fix
         with no seat reading stays grey and dotted. */
      L.polyline(run.map((p) => [p.lat, p.lng]), {
        color: unknown ? css('--grey') : occupied ? (rampOf(run[0].source, 'engaged'))
          : (rampOf(run[0].source, 'available')),
        weight: occupied ? 4 : 3, opacity: unknown ? .5 : occupied ? .95 : .65,
        dashArray: occupied ? null : unknown ? '2,4' : '5,6',
      }).addTo(layer).bindTooltip(
        `${unknown ? 'Occupancy not reported by this feed' : occupied ? 'Passenger on board' : 'Running empty'}<br>` +
        `${timeStr(run[0].t)} → ${timeStr(run[run.length - 1].t)}`,
        { sticky: true });
      run = [run[run.length - 1]];
    };
    for (let i = 1; i < seg.points.length; i++) {
      const p = seg.points[i];
      // A change BETWEEN the three states breaks the run, including into null.
      if (kind(p) !== kind(run[0])) { run.push(p); flush(); }
      run.push(p);
    }
    flush();
    all.push(...pts);
  });

  // start and end markers
  const first = (journey.segments || []).flatMap((s) => s.points)[0];
  const pointsFlat = (journey.segments || []).flatMap((s) => s.points);
  const last = pointsFlat[pointsFlat.length - 1];
  const endC = css('--ink');
  /* A ring where the day began, a filled mark where it was last seen: the
     library's own blue pin was the one color on the map that meant nothing. */
  if (first) L.circleMarker([first.lat, first.lng], { radius: 7, color: endC, weight: 3, fillColor: css('--pin-ring'), fillOpacity: 1 }).addTo(layer)
    .bindTooltip(`First report ${timeStr(first.t)}`, { direction: 'top' });
  if (last && last !== first) L.circleMarker([last.lat, last.lng], {
    radius: 8, color: endC, weight: 3, fillColor: endC, fillOpacity: .35,
  }).addTo(layer).bindTooltip(`Last report ${timeStr(last.t)}`, { direction: 'top' });

  fitTo(map, all, { maxZoom: 16 });
  return layer;
}
