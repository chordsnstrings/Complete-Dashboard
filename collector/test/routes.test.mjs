// Guards route ordering: the SPA catch-all (`app.get('*')`) must be registered
// after every /api route, otherwise it silently serves index.html for API calls
// and the dashboard shows empty panels with a 200 status.
import { readFileSync } from 'node:fs';

const src = readFileSync('api/server.js', 'utf8');
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };

const catchAll = src.indexOf("app.get('*'");
const staticAt = src.indexOf('express.static');
check('catch-all route exists', catchAll > -1);
check('static handler exists', staticAt > -1);

// every /api route declaration must appear before the catch-all
const apiRoutes = [...src.matchAll(/app\.(get|post)\((['"])(\/api\/[^'"]*)\2/g)]
  .map((m) => ({ path: m[3], at: m.index }));
check('api routes found', apiRoutes.length > 10, String(apiRoutes.length));

/* The trend endpoint must fill the calendar rather than returning only the
   months it observed: comparing adjacent ROWS across a three-month hole is how
   a "-82% collapse" that never happened reached the dashboard. */
check('the trend endpoint fills missing months', /no_data: true/.test(src));
check('the trend endpoint never breaks across a hole', /never step across a hole/.test(src));
check('the trend endpoint reports gaps as runs', /const gaps = \[\]/.test(src));

const shadowed = apiRoutes.filter((r) => r.at > catchAll).map((r) => r.path);
check('no /api route is shadowed by the catch-all', shadowed.length === 0, shadowed.join(', '));

// the catch-all must be the last route registered
const lastApi = Math.max(...apiRoutes.map((r) => r.at));
check('catch-all is registered after the last api route', catchAll > lastApi);

/* The window helper moved into api/window.js, and these two checks moved with
   it — from grepping server.js for a call to actually running the thing. The
   behaviour they guard is unchanged: a date-only `to` bound must be widened to
   the end of that day, or every trip on the window's last day disappears. It
   is exercised properly in test/window.test.mjs; this is the wiring check,
   that server.js takes its window from the shared module rather than growing
   another private copy. */
check('server.js takes its window from the shared helper',
  /from '\.\/window\.js'/.test(src) && /const \[from, to\] = winDays\(req\)/.test(src));
check('and no route reads from/to straight off the query string again',
  !/req\.query\.from \|\| '2000-01-01'/.test(src));


/* An /api path that matches nothing must be a 404, not the dashboard.
   app.get('*') serves index.html for anything unrouted — right for
   #vehicle/L40965, wrong for /api/rollups. An undeclared or misspelled API path
   came back 200 with a page of HTML, and the client's r.json() failed with
   "Unexpected token <", an error that says nothing about the real mistake. It
   also made a deploy that had not yet landed look exactly like one that had. */
{
  const guard = src.indexOf("app.use('/api', (req, res) => res.status(404)");
  check('an unrouted /api path is refused rather than served the dashboard', guard > -1);
  check('and that guard sits after every api route, or it would shadow them all',
    guard > lastApi, `${guard} vs ${lastApi}`);
  check('and before the catch-all, which would otherwise answer first',
    guard > -1 && guard < catchAll);
}

/* ── map/CSS regressions ──────────────────────────────────────────────────
   Two bugs that both produced a "broken map" with no error in the console:
   1. a blanket `svg{width:100%;height:auto}` collapsed Leaflet's overlay pane
      to 0×0, so polylines sat in the DOM invisibly;
   2. the same rule blew up Leaflet's attribution flag.
   Both are CSS-only, so they are checked by reading the stylesheet. */
const cssTxt = readFileSync('api/public/app.css', 'utf8');
const jsTxt = readFileSync('api/public/app.js', 'utf8');
const htmlTxt = readFileSync('api/public/index.html', 'utf8');
/* The menu is one list for both builds since 2026-12-25 (menu.js), and the live
   map a module of its own (fleetmap.js). */
const menuTxt = readFileSync('api/public/menu.js', 'utf8');

check('no blanket svg sizing rule', !/^svg\{[^}]*width:100%/m.test(cssTxt));
check('chart svg rule excludes the map panel', /\.panel:not\(\.mapwrap\) svg/.test(cssTxt));
check('map panel carries the opt-out class', /panel mapwrap/.test(readFileSync('api/public/rightnow.js', 'utf8')));
/* Leaflet moved out of index.html and into map.js, where it is fetched the
   first time a map is drawn — see test/assets.test.mjs, which is where the
   lazy-load half is checked. What has not changed is that it is served from
   this origin: a CDN outage must not take the map with it. */
const mapTxt = readFileSync('api/public/map.js', 'utf8');
check('leaflet is vendored, not CDN',
  /vendor\/leaflet\.js/.test(mapTxt) && !/unpkg\.com|cdnjs|jsdelivr/.test(mapTxt + htmlTxt));
/* `.grp` is gone with the collapsing groups it headed — six rail rows need no
   headings. The property this line is about is that the stylesheet targets the
   markup renderNav actually emits, so it is pinned to what that is now: an
   anchor, an icon, and a label span the icons-only rail can hide. */
check('nav css targets the real markup (a, .ic, .lb)',
  /#nav a\{/.test(cssTxt) && /#nav a \.ic\{/.test(cssTxt));
check('…and renderNav emits a label element rather than a bare text node',
  /<span class="lb">/.test(jsTxt));
/* The map has been a tab of Fleet right now since 2026-12-25; its old address
   is a link people sent each other, so it opens the same thing. */
{
  globalThis.location ||= { hash: '' };
  const { parseHash } = await import('../api/public/data.js');
  const p = (h) => { const r = parseHash(h.slice(1)); return [r.view, r.param, r.sub, r.day || null].join('|'); };
  check('the map is a tab of Fleet right now', /id: 'map', label: 'Map'/.test(readFileSync('api/public/pagemeta.js', 'utf8')) && !/id: 'map'/.test(jsTxt));
  check('#map opens it', p('#map') === 'live|map||', p('#map'));
  check('#map/replay/<plate>?day= opens that car and that day', p('#map/replay/T10001?day=2026-08-21') === 'live|day|T10001|2026-08-21', p('#map/replay/T10001?day=2026-08-21'));
  check('#map/replay alone opens the picker', p('#map/replay') === 'live|day||', p('#map/replay'));
}

/* ── the driver detail pages ──────────────────────────────────────────────
   Their routes are registered by driverRoutes(app, …) rather than inline, so
   the "no /api route after the catch-all" scan above cannot see them. Check the
   call site's position instead — registering it after app.get('*') would serve
   index.html for every /api/driver/* request. */
const driverAt = src.indexOf('driverRoutes(app');
const vehicleAt = src.indexOf('vehicleRoutes(app');
check('driver routes are registered', driverAt > -1);
check('driver routes register before the catch-all', driverAt > -1 && driverAt < catchAll);
check('vehicle routes are registered', vehicleAt > -1);
check('vehicle routes register before the catch-all', vehicleAt > -1 && vehicleAt < catchAll);

/* ── multipage shell ────────────────────────────────────────────────────── */
const driverJs = readFileSync('api/public/driver.js', 'utf8');
const dataJs = readFileSync('api/public/data.js', 'utf8');
const mapJs = readFileSync('api/public/map.js', 'utf8');
check('router parses view/param/sub', /export function parseHash/.test(dataJs));
check('app applies the parsed route', /applyRoute\(\)/.test(jsTxt));
/* Every detail page must light something in the rail, or opening it silently
   unlights the sidebar and the reader loses their place.

   These two lines were pinned to the literal text `const PARENT = {`, so they
   asserted the existence of one particular map rather than the property — and
   PARENT itself had no entry for `trip` or `cohort`, which meant both of them
   passed while two real addresses lit nothing at all. The exhaustive version
   now lives in test/nav_sections.test.mjs, which walks every V handler and
   every VIEWS id and fails on any that resolves to no section. What is kept
   here is the shape: a drill-down map exists, and it names a section rather
   than a page. */
check('a detail page resolves to a section', /const DRILL_SECTION = \{/.test(readFileSync('api/public/menu.js', 'utf8')));
check('…and the resolver is what the rail and the strip both read',
  /const sectionOf = \(view, param\)/.test(menuTxt)
  && /sectionOf\(state\.view, state\.param\)/.test(jsTxt));
check('breadcrumb element exists', /id="crumb"/.test(htmlTxt));

/* A view that shadows an imported helper passes `node --check` and then blanks
   the whole page at runtime — V.settings binds `note` to a DOM element, and a
   call to the shared note() helper inside it threw "note is not a function".
   Only the browser smoke test caught it, so the rule is written down here. */
{
  /* settings.js since 2026-12-25; the whole module is the page. */
  const body = readFileSync('api/public/settings.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const shadowed = ['note', 'panel', 'el', 'esc', 'fmt', 'pill', 'empty', 'tableFrom']
    .filter((n) => new RegExp(`const ${n}\\s*=`).test(body));
  // Where a name IS shadowed, the shared helper must not also be called by that
  // name in the same scope.
  const misuse = shadowed.filter((n) => new RegExp(`[^.\\w]${n}\\(`).test(
    body.replace(new RegExp(`const ${n}\\s*=[^;]*;`), '')));
  check('no view calls a shared helper it has shadowed with a local of the same name',
    misuse.length === 0, `shadowed: ${shadowed.join(', ')} | called anyway: ${misuse.join(', ')}`);
}
/* THE TAB BAR'S ADDRESS, PINNED ON THE CALL AND NOT ON A VARIABLE NAME.
   ─────────────────────────────────────────────────────────────────────────
   This read `href('driver', id, …)` literally, and went red the day the driver
   page stopped being addressed by a provider account: renderDriver now keeps
   two ids apart on purpose — `id` is the account every tab ENDPOINT is asked
   about, `canon` is what the page LINKS by (`#driver/p412` where the spine has
   placed the account, the account id where it has not). The rule this
   assertion exists for is unchanged — every tab is a real, linkable address —
   so it is written against the shape of the call. The second check is the new
   fact, and it is the one worth holding: a reader who arrives on an old
   account link and clicks a tab must leave with the stable address.
   test/person_address.test.mjs proves it end to end. */
check('every driver tab is a real route',
  /href\('driver', \w+, t === 'overview' \? null : t\)/.test(driverJs));
check('\u2026and the tab bar links by the page\u2019s canonical address, not the account id',
  /tabBar\(DRIVER_TABS, tab, \(t\) => href\('driver', canon,/.test(driverJs));
/* The tab lists moved to pagemeta.js on 2026-10-27 (pages load when opened,
   and the header names a tab before driver.js or vehicle.js has loaded);
   driver.js and vehicle.js import them from there. Read where they live. */
const pagemetaJs = readFileSync('api/public/pagemeta.js', 'utf8');
check('all six driver tabs registered', ['overview', 'activity', 'territory', 'earnings', 'quality', 'trips']
  .every((t) => new RegExp(`id: '${t}'`).test(pagemetaJs.slice(pagemetaJs.indexOf('DRIVER_TABS'), pagemetaJs.indexOf('VEHICLE_TABS'))))
  && /import \{ DRIVER_TABS \} from '\.\/pagemeta\.js'/.test(driverJs), 'DRIVER_TABS');
// Detail pages must ignore the platform/fleet filter: showing "everything about
// this person" while a platform filter silently hides half their work is a lie.
check('detail pages fetch unfiltered', !/[^A]\bq\('\/api\/driver\//.test(driverJs) && /qAll\('\/api\/driver\//.test(driverJs));

const vehicleJs = readFileSync('api/public/vehicle.js', 'utf8');
check('all six vehicle tabs registered', ['overview', 'drivers', 'movement', 'safety', 'compliance', 'trips']
  .every((t) => new RegExp(`id: '${t}'`).test(pagemetaJs.slice(pagemetaJs.indexOf('VEHICLE_TABS'), pagemetaJs.indexOf('PROPERTY_TABS'))))
  && /import \{ VEHICLE_TABS \} from '\.\/pagemeta\.js'/.test(vehicleJs), 'VEHICLE_TABS');
check('every vehicle tab is a real route', /href\('vehicle', plate, t === 'overview' \? null : t\)/.test(vehicleJs));
check('vehicle pages fetch unfiltered', !/[^A]\bq\('\/api\/vehicle\//.test(vehicleJs) && /qAll\('\/api\/vehicle\//.test(vehicleJs));

/* ── "why it moved" ────────────────────────────────────────────────────────
   The break decomposition and the world-event feed were built and then had no
   home in the UI for weeks. This pins that they are actually reachable. */
const causesJs = readFileSync('api/public/causes.js', 'utf8');
check('the causes view is registered in the nav', /id: 'causes'/.test(menuTxt));
check('the causes view is wired to a renderer', /V\.causes = /.test(jsTxt));
check('it reads the trend, break and event endpoints',
  ["/api/trend/monthly", "/api/breaks", "/api/events"].every((p) => causesJs.includes(p)));
// A month with no data must never be drawn as a zero-height bar.
check('months with no data are drawn as gaps', /none: m\.no_data/.test(causesJs) && /gapLabel: 'no booking is held for this month'/.test(causesJs));
/* The words for what moved, asked of the page's own functions. Same split,
   opposite meaning depending on direction: a rise once read "the work stopped
   arriving". And a step whose drivers are not known is not split at all. */
const { splitBreak, movedBy } = await import('../api/public/causes.js');
const said = (trips_from, trips_to, drivers_from, drivers_to) => movedBy(splitBreak({ trips_from, trips_to, drivers_from, drivers_to }));
check('break copy is direction-aware', said(1000, 200, 100, 95) === 'mostly because each driver did less'
  && said(200, 1000, 95, 100) === 'mostly because each driver did more' && said(1000, 500, 100, 50) === 'mostly because fewer drivers worked',
[said(1000, 200, 100, 95), said(200, 1000, 95, 100), said(1000, 500, 100, 50)].join(' | '));
check('…and names the part that pulled the other way', said(1000, 1500, 100, 80) === 'each driver did more, while fewer drivers worked', said(1000, 1500, 100, 80));
check('a break that names no driver is not split', splitBreak({ trips_from: 10, trips_to: 40, drivers_from: null, drivers_to: 3 }) === null);
check('candidate events are labelled as candidates, not causes',
  /At the time \(not proof\)/.test(causesJs) && /Nothing here shows that they caused the change/.test(causesJs));
/* The two detail views must link to each other, or the custody chain dead-ends.
   Checked for the DESTINATION, not for one spelling of it: this pinned the
   exact string `href('vehicle', r.plate)` and broke when those anchors became
   entity() calls — which was the improvement, since href() drops falsy parts
   and a null plate produced `#vehicle`, a link with empty text that silently
   opened the whole directory. A test that fails when the code gets better is
   testing the wrong thing. */
const linksTo = (src, view) => new RegExp(
  `entity\\(\\s*'${view}'|href\\(\\s*'${view}'`).test(src);
check('a vehicle page links to its drivers', linksTo(vehicleJs, 'driver'));
check('a driver page links to the vehicles they held', linksTo(driverJs, 'vehicle'));

/* ── map framing ───────────────────────────────────────────────────────────
   Leaflet rounds a fitted zoom DOWN to a whole level unless zoomSnap is 0, so
   points that need z=11.9 render at z=11 in the middle of a half-empty panel.
   Both of these are load-bearing for "the dots fill the map". */
check('fractional zoom is enabled', /zoomSnap: 0/.test(mapJs));
check('a shared fitTo helper exists', /export function fitTo/.test(mapJs));
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');
check('no bounds are framed with degree padding',
  !/fitBounds\([^)]*\.pad\(/.test(strip(mapJs)) && !/\.pad\(/.test(strip(driverJs)));
check('the fit is re-applied when the panel resizes', /_fitAgain/.test(mapJs));
/* 2026-11-24: the map has four layers (waiting, driving, placed pickups and
   drop-offs, booked addresses), so "no points" is no point on any of them. */
/* The Territory tab is a file of its own since Stage 5 (driverplaces.js). */
const placesJs = readFileSync('api/public/driverplaces.js', 'utf8');
check('the territory map renders even with no points', /if \(!Object\.values\(pts\)\.some\(\(x\) => x\.length\)\) \{/.test(placesJs)
  && placesJs.indexOf('await makeMap(') > 0 && !/\.pad\(/.test(strip(placesJs)));
check('no vehicle map frames bounds with degree padding', !/\.pad\(/.test(strip(vehicleJs)));

/* ── chart markup must match the stylesheet ───────────────────────────────
   charts.js emits .k/.track/.fill/.v; the CSS once styled .lab/.bar-cell, so
   every horizontal bar in the dashboard rendered as text with no bar. */
const chartsJs = readFileSync('api/public/charts.js', 'utf8');
const { niceTicks } = await import('../api/public/charts.js');
check('hbars emits the classes the CSS styles', /class="fill\$\{|class="fill"/.test(chartsJs) && /\.hb \.fill\{/.test(cssTxt));
check('bar tracks are styled', /\.hb \.track\{/.test(cssTxt));
check('legend swatches have a size', /\.legend i\{|\.sw,\.legend i\{/.test(cssTxt));
/* Pinned to the PROPERTY, not to a function name. This read
   `/function ticks\(/` — so it passed for as long as a function happened to be
   called `ticks`, and failed the moment the axis was rewritten to produce
   round numbers, while asserting nothing at all about deduping. What it is
   actually about is the integer branch: a maximum of 3 must not draw four
   evenly spaced ticks that round onto the same number twice. */
{
  /* hi=2 is the case that BITES. At hi=3 the general rule happens to land on
     0,1,2,3 too, so an assertion there passes with the integer branch deleted;
     at hi=2 the general rule gives a 0.5 step and prints "0, 0.5, 1, 1.5, 2"
     for a count of two things. */
  const marks = niceTicks(0, 2, 4);
  check('axis ticks dedupe on small integer ranges',
    marks.length === new Set(marks).size && marks.join(',') === '0,1,2', marks.join(','));
  const big = niceTicks(0, 999, 4);
  check('…and a large range snaps to numbers a reader can hold',
    big.every((v) => Number.isInteger(v / 250)), big.join(','));
  /* The top mark must CLEAR the peak, or the caller — which scales the plot to
     the last mark — draws the tallest bar outside its own plot. The first cut
     of this helper returned 0/250/500/750 for a peak of 999 and would have put
     that bar a third of the way past the top gridline. */
  for (const hi of [2, 3, 47.5, 999, 47842, 0.83, 145036, 88.3]) {
    const t = niceTicks(0, hi, 4);
    check(`the scale for ${hi} contains it rather than clipping it`,
      t[t.length - 1] >= hi, t.join(','));
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
