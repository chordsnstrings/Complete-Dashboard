/* Fleet right now, in a browser: the list (#live), the map (#live/map) and one
   car's day (#live/day), and the old addresses that open them.
   ═════════════════════════════════════════════════════════════════════════
   One page since 2026-12-25; it was two that gave two sets of counts. Each
   figure on the screen is compared with the answer the page itself was sent,
   and the marks and lines with what Leaflet drew. Made-up data only (the
   practice server, and fixtures built here).

   REVERSIONS, run 2026-12-25 with this file (each put back at once):
     - map.js markOf(): every car drawn as a standing one → 2 checks fail;
     - rightnow.js: the day in the address not read, so the newest day opens
       → 1 fails;
     - map.js renderLive(): the first view holding every car → 2 fail;
     - rightnow.js: the position's age left out of the list → 1 fails;
     - rightnow.js: then() giving the bare word → 1 fails;
     - rightnow.js: "Not reported" said whatever the cars carry → 1 fails;
     - rightnow.js: feedLines() saying nothing → 1 fails;
     - live_model.js untracked() always null → 2 fail ("0 of 0" and "every
       tracker reported in the last day" with no tracker at all);
     - swr.js: the tracker list off NEVER → 1 fails: the page is drawn again and
       the map is back at its first view;
     - rightnow.js theMap(): the lines under a map that failed not cleared → 1
       fails, the sentence is there 8 times;
     - rightnow.js: the day in the address counted with the 90 days → 1 fails;
     - map.js renderJourney(): the job ignored, the seat alone drawn → the route
       check fails and the file stops there;
     - data.js parseHash(): the old address left alone → the page is "not
       found" and 2 checks fail. */
import { harness, shape } from './arkiv_pages.mjs';

const { check, start, open, done } = harness('Fleet right now — the list, the map, one car’s day');
await start();
const n = (v) => (+v || 0).toLocaleString('en-US');
const txt = (page, sel) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(), sel);
const fresh = (r) => r.tracker && r.tracker.age_min < 30;
const table = (page, key) => page.evaluate((k) => { const t = document.querySelector(`[data-panel="${k}"] table`); if (!t) return null;
  const c = (r) => [...r.cells].map((x) => x.textContent.replace(/\s+/g, ' ').trim());
  return { heads: [...t.querySelectorAll('thead th')].map((h) => h.textContent.replace(/[↑↓]/g, '').trim()), rows: [...t.querySelectorAll('tbody tr')].map(c), foot: c(t.querySelector('tfoot tr') || { cells: [] }) }; }, key);

console.log('\n1 · the list');
{
  const { ctx, page, answer } = await open('arkiv', 'live');
  const s = await shape(page); const live = answer('/api/live');
  const now = live.filter(fresh); const seats = now.filter((r) => r.tracker.seat_occupied != null);
  const silent = live.filter((r) => r.tracker && r.tracker.age_min >= 1440); const stale = live.filter((r) => r.tracker && r.tracker.age_min >= 30 && r.tracker.age_min < 1440);
  check('the count of cars reporting leads, of every car a feed lists', s.hero === 'Reporting now' && s.values['Reporting now'] === `${n(now.length)} of ${n(live.length)}`, JSON.stringify(s.values));
  check('passengers are counted of the cars with a seat reading, and moving of the cars reporting', s.values['Passenger on board'] === `${seats.filter((r) => r.tracker.seat_occupied).length} of ${seats.length}`
    && s.values['Moving now'] === n(now.filter((r) => r.tracker.speed > 3).length), JSON.stringify(s.values));
  check('stale and silent are two figures, neither inside the other', s.values['Tracker late'] === n(stale.length) && s.values['Tracker silent over 24 h'] === n(silent.length), JSON.stringify(s.values));
  const line = await txt(page, '#pageAnswer');
  check('the first line and the tiles are one count', line.includes(`${now.length} of ${live.length} cars reported in the last 30 minutes: ${s.values['Moving now']} `), line.slice(0, 200));
  const t = await table(page, 'live-cars'); const col = (h) => t.heads.indexOf(h);
  check('a row per car, the state and the position’s age beside the plate', t.rows.length === live.length && JSON.stringify(t.heads.slice(0, 4)) === JSON.stringify(['Car', 'Now', 'Position age', 'Driver']), JSON.stringify(t.heads));
  const by = new Map(t.rows.map((r) => [r[0].slice(0, 6), r]));
  check('every car with a place says how old it is; a car with none says so', live.every((r) => { const c = by.get(r.plate.slice(0, 6))[col('Position age')];
    return r.position ? /min|h|days/.test(c) && !/no position/.test(c) : c === 'no position'; }), JSON.stringify(t.rows.map((r) => r[col('Position age')])));
  const uberOnly = live.find((r) => !r.tracker);
  check('a car only Uber reports is "No tracker" with Uber’s status, not a silent one', by.get(uberOnly.plate)[col('Now')] === 'No tracker' && by.get(uberOnly.plate)[col('Uber status')] === 'Online, waiting', JSON.stringify(by.get(uberOnly.plate)));
  const why = await page.evaluate((p) => [...document.querySelectorAll('[data-panel="live-cars"] tbody tr')].find((r) => r.cells[0].textContent.includes(p)).cells[2].querySelector('[title]')?.title, uberOnly.plate);
  check('…and the reason is that one, never "no satellite lock"', why === 'Uber status only, no position from a tracker', why);
  const f = await table(page, 'live-fresh'); const num = (v) => (v === '—' ? 0 : +v.replace(/,/g, ''));
  check('by feed: every car once, the total row the sum of the rows', num(f.foot.at(-1)) === live.length && f.heads.slice(1).every((_h, i) => f.rows.reduce((a, r) => a + num(r[i + 1]), 0) === num(f.foot[i + 1])), JSON.stringify(f));
  const ab = Object.fromEntries(s.abs.map((a) => [a.label, a]));
  check('what the page does not know: where a silent car is, the cars with no position with their reasons, fuel', ab['Where a silent car is']?.fig === n(silent.length)
    && ab['Cars with no position']?.fig === n(live.filter((r) => !r.position).length) && ab['Fuel or charge level']?.fig === n(live.filter((r) => r.fuel_level == null).length), JSON.stringify(s.abs));
  check('no word of the old page is left', !/Engaged \(|Not reporting|usable fix|plates set aside|ONTRIP|OFFLINE/.test(await txt(page, '#view')));
  await ctx.close();
}
{
  /* CABMAN silent in every car, as on production on 2026-12-25 (made up here). */
  const dead = (q, real) => real.map((r) => (r.tracker?.source === 'cabman' ? { ...r, tracker: { ...r.tracker, age_min: 20800, checked_min: 20790 }, position: r.position && { ...r.position, age_min: 20800 } } : r));
  const { ctx, page, answer } = await open('arkiv', 'live', { fixtures: { '/api/live': dead } });
  const c = answer('/api/live').filter((r) => r.tracker?.source === 'cabman').length;
  const said = await page.evaluate(() => [...document.querySelectorAll('#view .note.err')].filter((x) => x.offsetParent !== null).map((x) => x.textContent.replace(/\s+/g, ' ')).join(' '));
  check('a feed silent in every car is said in red, with how many cars and which side stopped', said.includes(`CABMAN: no position from any of its ${c} cars since`) && /check the connection, not the cars/.test(said), said);
  const t = await table(page, 'live-cars'); const at = (h) => t.heads.indexOf(h); const mine = new Map(answer('/api/live').map((r) => [r.plate, r]));
  const old = (r) => mine.get(r[0].slice(0, 6))?.tracker?.source === 'cabman'; const says = (r) => ['Speed', 'Passenger on board', 'A/C', 'Tracker says'].map((h) => r[at(h)]);
  check('what a silent tracker last said is dated, never read as now; a car that reports is not', t.rows.filter(old).length === c && t.rows.filter(old).every((r) => says(r).every((v) => /last report$|^not read$|^\u2014$/.test(v)))
    && t.rows.some((r) => /km\/h$/.test(r[at('Speed')])), JSON.stringify(t.rows.map(says)));
  await ctx.close();
}
{
  const none = (q, real) => real.map((r) => ({ ...r, fuel_level: null }));
  const { ctx, page } = await open('arkiv', 'live', { fixtures: { '/api/live': none } });
  const a = (await shape(page)).abs.find((x) => x.label === 'Fuel or charge level');
  check('no level from any car: not reported, and why', a?.none && a.fig === 'Not reported' && /FMS sends zero for every car/.test(a.why), JSON.stringify(a));
  await ctx.close();
}

/* Nothing to count: a reason, and never "every tracker reported" of none. */
for (const [name, rows, why] of [['no feed reports any car', [], /no feed reports any car/], ['Uber’s status only', [{ plate: 'T10001', fleet_id: 'ecosine', source: 'uber', status: 'online', trackers: [], uber: { status: 'online', age_min: 1 } }], /no car here has a tracker/]]) {
  const { ctx, page } = await open('arkiv', 'live', { fixtures: { '/api/live': rows } });
  const list = await txt(page, '#view'); await ctx.close();
  const M = await open('arkiv', 'live/map', { fixtures: { '/api/live': rows } }); const map = await txt(M.page, '#view'); await M.ctx.close();
  check(`${name}: the reason, on the list and on the map`, [list, map].every((t) => why.test(t) && !/0 of [01]\b(?!on)|every tracker reported|every car has a position|credentials saved/.test(t.replace(/Uber drivers on a trip0 of 1/, ''))), [list.slice(0, 700), map.slice(0, 500)]);
}

console.log('\n2 · the map');
const paths = (page) => page.evaluate(() => [...document.querySelectorAll('.leaflet-overlay-pane path')].map((p) => ({ cls: p.getAttribute('class') || '', fo: p.getAttribute('fill-opacity'), d: p.getBoundingClientRect().width,
  fill: p.getAttribute('fill'), stroke: p.getAttribute('stroke'), sw: p.getAttribute('stroke-width'), dash: p.getAttribute('stroke-dasharray') })));
/* The practice server puts the cars and speeds at random: fixed here, so a mark
   is never under another and at least one car moves. */
const still = (q, real) => real.map((r, i) => ({ ...r, tracker: r.tracker && { ...r.tracker, speed: i % 3 ? 20 + i : 0 },
  position: r.position && { ...r.position, lat: 25.06 + i * 0.025, lng: 55.15 + ((i * 5) % 8) * 0.03 } }));
{
  const { ctx, page, answer } = await open('arkiv', 'live/map', { fixtures: { '/api/live': still } });
  const live = answer('/api/live'); const s = await shape(page); const m = (await paths(page)).filter((p) => /lv-/.test(p.cls));
  const placed = live.filter((r) => r.position);
  check('a mark for every car with a place, and the tile says how many', m.length === placed.length && s.values['Shown on the map'] === `${placed.length} of ${live.length}`, JSON.stringify([m.length, s.values]));
  /* A passenger car whose PLACE is old is hollow too, so the sizes are read off
     the marks drawn as current, and every old place is counted hollow. */
  const of = (st) => m.filter((p) => p.cls.includes(`lv-${st}`) && (st === 'silent' || p.fo !== '0'));
  check('every place 30 minutes old or more is hollow, and the tile says how many', String(m.filter((p) => p.fo === '0').length) === s.values['Old position'], JSON.stringify([m.map((p) => p.fo), s.values['Old position']]));
  check('the state is the shape: a passenger is the largest disc, a car standing still the smallest, an old place hollow', of('trip').length && of('standing').length && of('silent').length
    && of('trip')[0].d > of('moving')[0].d && of('standing')[0].d < of('moving')[0].d && of('silent').every((p) => p.fo === '0'), JSON.stringify(m.map((p) => [p.cls, p.d, p.fo])));
  check('a moving car is a ring of its feed’s color, so no two states differ by color alone', of('moving').every((p) => p.sw === '3' && p.fill !== p.stroke) && of('standing').every((p) => p.sw === '1'), JSON.stringify(of('moving')));
  const leg = await page.evaluate(() => [...document.querySelectorAll('#view .lv-under .lg-i')].map((x) => x.textContent.trim()));
  check('the legend names the four marks and each feed on the map', JSON.stringify(leg.slice(0, 4)) === JSON.stringify(['Passenger on board', 'Moving', 'Standing', 'Old position (30 min or more)'])
    && new Set(placed.map((r) => r.position.source)).size === leg.length - 4, JSON.stringify(leg));
  check('who is not drawn, and why', /Not drawn: 1 with Uber’s driver status only and no tracker\./.test(await txt(page, '.lv-under')), await txt(page, '.lv-under'));
  await page.evaluate(() => document.querySelector('.lv-map').scrollIntoView({ block: 'center' })); await page.waitForTimeout(200);
  const at = await page.evaluate(() => { const r = document.querySelector('.leaflet-overlay-pane path.lv-trip').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.move(...at); await page.waitForTimeout(300);
  const tip = await txt(page, '.leaflet-tooltip');
  check('point at a car: its plate, what it is doing and how old the position is', placed.some((r) => tip.includes(r.plate)) && /Passenger on board/.test(tip) && /Position .+ old, from /.test(tip), tip);
  await page.mouse.click(...at); await page.waitForTimeout(1500);
  check('press it: that car’s day opens', /^#live\/day\/[^/?]+/.test(new URL(page.url()).hash), page.url());
  await ctx.close();
}
{
  /* Twelve cars in town and one in Sohar (made up): the first view is the town's. */
  const far = (q, real) => { const b = real.find((r) => r.position && r.tracker.age_min < 30); const mk = (i, lat, lng) => ({ ...b, plate: `X${i}`, tracker: { ...b.tracker, lock: true }, position: { ...b.position, lat, lng } });
    return [...Array.from({ length: 24 }, (_, i) => mk(i, 25.1 + (i % 6) * 0.01, 55.2 + (i % 4) * 0.01)), mk(99, 24.35, 56.7)]; };
  const { ctx, page } = await open('arkiv', 'live/map', { fixtures: { '/api/live': far } });
  const wide = () => page.evaluate(() => { const b = [...document.querySelectorAll('.leaflet-overlay-pane path')].map((p) => p.getBoundingClientRect().x); return Math.max(...b) - Math.min(...b.slice(0, -1)); });
  const spread = () => page.evaluate(() => { const v = [...document.querySelectorAll('.leaflet-overlay-pane path')].map((p) => p.getBoundingClientRect().x).sort((a, b) => a - b); return v[23] - v[0]; });
  const before = await spread(); const btn = await txt(page, '.lv-chips .btn');
  check('one car far from the rest is left outside the first view, and the page says so', btn === '1 car outside the view: show it' && before > 100, JSON.stringify([btn, before, await wide()]));
  await page.click('.lv-chips .btn'); await page.waitForTimeout(700);
  check('…pressed, the view holds them all, and the way back is offered', (await txt(page, '.lv-chips .btn')) === 'Back to where most cars are' && (await spread()) < before / 4, JSON.stringify([await spread(), before]));
  await ctx.close();
}

console.log('\n3 · one car’s day');
{
  /* A newer day than the one asked for (made up): the address wins. */
  const days = (q, real) => (real || []).flatMap((r) => [{ ...r, day: '2026-08-23' }, r]);
  const { ctx, page, answers, answer } = await open('arkiv', 'live/day/L45235?day=2026-08-21', { fixtures: { '/api/map/days': days } });
  const j = answer('/api/map/journey'); const s = await shape(page);
  check('the car’s own days are asked for, not a list of the whole fleet that stops at 400', answers.some((a) => a.path === '/api/map/days' && a.query.plate === 'L45235') && !answers.some((a) => a.path === '/api/map/days' && !a.query.plate));
  check('car, driver and date are three controls, set to the address', JSON.stringify(await page.evaluate(() => ['lvCar', 'lvDriver', 'lvDay'].map((i) => document.getElementById(i)?.value))) === JSON.stringify(['L45235', '', '2026-08-21'])
    && answers.filter((a) => a.path === '/api/map/journey').every((a) => a.query.day === '2026-08-21'), JSON.stringify(answers.filter((a) => a.path === '/api/map/journey').map((a) => a.query)));
  check('the distance is "at least", with how many gaps', s.values['Tracked km (at least)'] === `${n(Math.round(j.distance_km))} km` && /straight lines between reports; 1 gap over 20 minutes/.test(s.subs['Tracked km (at least)']), JSON.stringify([s.values, s.subs]));
  check('the top speed leaves out the readings no car reaches, and says how many', s.values['Top speed'] === `${n(j.top_speed)} km/h` && /1 implausible reading above 200 km\/h excluded/.test(s.subs['Top speed']), JSON.stringify(s.subs));
  const lines = (await paths(page)).filter((p) => /jb-/.test(p.cls));
  const jobs = new Set(j.segments.flatMap((x) => x.points).map((p) => p.job));
  check('the route is drawn by what the car was doing: a booking, a passenger with none, empty', ['booking', 'no_booking', 'empty', 'to_pickup'].every((x) => jobs.has(x) && lines.some((p) => p.cls.includes(`jb-${x}`))), JSON.stringify(lines.map((l) => l.cls)));
  const one = (x) => lines.find((p) => p.cls.includes(`jb-${x}`));
  check('…each its own pattern, so it reads without color', new Set(['booking', 'to_pickup', 'empty'].map((x) => `${one(x).dash}|${one(x).sw}`)).size === 3 && one('no_booking').sw === '6', JSON.stringify(['booking', 'to_pickup', 'empty', 'no_booking'].map((x) => [x, one(x).dash, one(x).sw])));
  const leg = await txt(page, '.lv-under .legend');
  check('the legend names the lines that are on the map', /Passenger on a booking/.test(leg) && /Passenger with no booking/.test(leg) && /Empty/.test(leg) && !/not judged/.test(leg), leg);
  const jt = await table(page, 'map-jobs'); const mins = (v) => { const h = /(\d+) h/.exec(v)?.[1] || 0; const m = /(\d+) min/.exec(v)?.[1] || 0; return h * 60 + +m; };
  check('the minutes of each job add up to their total', jt.rows.reduce((a, r) => a + mins(r[1]), 0) === mins(jt.foot[1]) && mins(jt.foot[1]) > 0, JSON.stringify(jt));
  const says = async (v) => { await page.evaluate((x) => { const r = document.querySelector('.lv-range'); r.value = x; r.dispatchEvent(new Event('input', { bubbles: true })); }, v); await page.waitForTimeout(120); return txt(page, '.lv-now'); };
  const a = await says(0), b = await says(60), g = await says(115);
  check('the slider says the time and what the car was doing then', /^10:00: /.test(a) && /^11:00: Passenger on a booking/.test(b), JSON.stringify([a, b]));
  check('…and in a gap it says nobody knows', /gap|no report/i.test(g), g);
  await page.click('.lv-say .btn'); await page.waitForTimeout(900);
  check('Play moves the car along the route', +(await page.evaluate(() => document.querySelector('.lv-range').value)) !== 115 && (await txt(page, '.lv-say .btn')) !== 'Play');
  await ctx.close();
}
for (const [old, want] of [['map', /^live\/map$/], ['map/replay/L45235?day=2026-08-21', /^live\/day\/L45235$/]]) {
  const { ctx, page } = await open('arkiv', old);
  const got = await page.evaluate(() => ({ tab: document.querySelector('#viewShow .on, #view .tabs .on, #view [aria-current="page"], #view [aria-selected="true"]')?.textContent.replace(/^[^A-Za-z]+/, '').trim() || '', title: document.querySelector('#title, h1')?.textContent, map: document.querySelectorAll('.leaflet-pane').length }));
  check(`the old address #${old} opens it`, got.map > 0 && got.tab === (String(want).includes('map') ? 'Map' : 'One car’s day'), JSON.stringify(got));
  await ctx.close();
}
{
  /* The minute's refresh moves the marks and leaves the page alone: the reader's
     own view of the map stays. The tracker list counts its reads, so its answer
     differs every time. */
  let polls = 0; const tick = (q, real) => ({ ...real, fleets: [{ fleet: 'ecosine', polls: (polls += 1), updated_at: null, departed: 0, pending: 0, listed: 40 }] });
  const { ctx, page, answers } = await open('arkiv', 'live', { fixtures: { '/api/fleet/roster': tick } });
  await page.evaluate(() => { const real = window.setInterval; window.setInterval = (f, ms) => real(f, ms === 60000 ? 700 : ms); location.hash = 'live/map'; });
  await page.waitForSelector('.leaflet-overlay-pane path'); await page.waitForTimeout(500);
  await page.evaluate(() => { document.querySelector('.lv-map').dataset.mine = '1'; window.__fleetMap.setView([25.05, 55.1], 13); });
  const n0 = answers.filter((a) => a.path === '/api/live').length; await page.waitForTimeout(3000);
  const at = await page.evaluate(() => ({ same: document.querySelector('.lv-map')?.dataset.mine === '1', zoom: window.__fleetMap.getZoom(), marks: document.querySelectorAll('.leaflet-overlay-pane path').length }));
  check('the minute\u2019s refresh reads the cars again and keeps the reader\u2019s own view of the map', answers.filter((a) => a.path === '/api/live').length >= n0 + 2 && at.same && at.zoom === 13 && at.marks > 0, JSON.stringify([n0, answers.filter((a) => a.path === '/api/live').length, at]));
  await ctx.close();
}
{
  /* A map that cannot be drawn, through the page's own refresh (each minute; a
     third of a second here): the words under it are said once, not once a minute. */
  const { ctx, page } = await open('arkiv', 'live', { fixtures: { '/vendor/leaflet.js': '' } });
  await page.evaluate(() => { const real = window.setInterval; window.setInterval = (f, ms) => real(f, ms === 60000 ? 300 : ms); location.hash = 'live/map'; });
  await page.waitForTimeout(2500);
  const u = await txt(page, '.lv-under'); const v = await txt(page, '#view');
  check('no map: the page says so, and its sentence stands once however long it is open', /The map could not be drawn/.test(v) && (u.match(/Each mark is/g) || []).length === 1, JSON.stringify([(u.match(/Each mark is/g) || []).length, u.slice(0, 160)]));
  await ctx.close();
}
{
  /* A day from last year, opened by its address: it opens, and it is not one of
     the days with a route in the last 90. */
  const { ctx, page, answer } = await open('arkiv', 'live/day/L45235?day=2025-01-05');
  const had = new Set((answer('/api/map/days') || []).filter((r) => r.plate === 'L45235').map((r) => r.day)).size;
  const cap = await txt(page, '[data-panel="live-pick"] .cap');
  check('a day outside the last 90 is not counted among them', had > 0 && cap.startsWith(`${had} day`) && (await page.evaluate(() => document.getElementById('lvDay').value)) === '2025-01-05', JSON.stringify([had, cap]));
  await ctx.close();
}
for (const h of ['live', 'live/map', 'live/day']) {
  const { ctx, page } = await open('arkiv', h, { width: 390 });
  check(`#${h} at 390: nothing scrolls sideways`, (await shape(page)).overflowX <= 0);
  await ctx.close();
}
await done();
