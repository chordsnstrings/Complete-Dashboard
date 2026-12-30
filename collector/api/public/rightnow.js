/* FLEET RIGHT NOW: every car, where it is, and one car's day.
   ─────────────────────────────────────────────────────────────────────────
     #live                       the list: every car a feed reports, and its state
     #live/map                   the same cars on the map
     #live/day[/<plate>]?day=    where one car went on one day

   One page since 2026-12-25 (the UI audit, S7B). The list and "Map and replay"
   were two pages that answered one question with two sets of counts: 59 stale
   cars on one, 37 on the other. The three tabs read one answer (/api/live)
   through one set of rules (live_model.js), so a count cannot differ between
   them. #map and #map/replay/<plate>?day= still open: parseHash in data.js sends them here.

   HOW OLD EACH POSITION IS stands on every row, every mark's hover and in the
   counts. A position is the tracker's; Uber sends a driver's status and never a
   place, so a car only Uber reports has a status here and no mark on the map,
   and the page says that is why. */
import { el, esc, panel, note, loading, tableFrom, entity, countOf, plural, andList, dayStr, dtStr, timeStr, sourceLabel, sourceToken,
  tabBar, glance, glanceBand, verdict, absenceBand, pageFoot, foldRows, bandTiles } from './ui.js';
import { fmt, hbars, gapBars } from './charts.js';
import { api, state, href, currentGen, alive, parseHash } from './data.js';
import { dubaiDay } from './tz.js';
import { OPS } from './terms.js';
import { answer } from './answers.js';
import { mustRead } from './cost_ui.js';
import { reach } from './reach.js';
import { isTesla, maySend, teslaControl, teslaLine, teslaQuick } from './tesla_quick.js';
import { asideSay, carsOf, countsOf, byFeed, byState, rankOf, feedsDown, downWhy, noPlaceWhy, oldPlace, ageText, stateLabel, jobOf, jobLabel, jobMinutes, JOBS,
  FRESH_MIN, MOVING_KMH, untracked } from './live_model.js';
import { RIGHT_NOW_TABS } from './pagemeta.js';

const REFRESH_MS = 60000;
const none = (t, why = null) => `<span class="ent-off"${why ? ` title="${esc(why)}"` : ''}>${esc(t)}</span>`;
const SEAT = 'CABMAN\u2019s seat pad and FMS\u2019s live seat count';

export async function renderRightNow(root) {
  const tab = RIGHT_NOW_TABS.some((t) => t.id === state.param) ? state.param : 'list';
  root.innerHTML = '';                        // the phone hands over a box with its waiting blocks in it
  root.append(tabBar(RIGHT_NOW_TABS, tab, (id) => href('live', id === 'list' ? null : id)));
  if (tab === 'day') return oneDay(root);
  return tab === 'map' ? theMap(root) : theList(root);
}

/* The cars, and what the tracker list has set aside. Every plate the tracker
   has stopped listing is left out by the server; its own sentence says how
   many (FIXLIST C18). */
async function readCars() {
  const rosterP = api('/api/fleet/roster').catch((e) => ({ failed: String(e?.message || e) }));
  const cars = carsOf(await api('/api/live'));
  const r = await rosterP;
  const aside = r?.failed ? `Whether any tracker plate was set aside could not be read: ${r.failed}` : asideSay(r);
  return { cars, k: countsOf(cars), aside, asideLost: !!r?.failed };
}

/* ── the figures both tabs share ──────────────────────────────────────────── */
function tilesFor(k, { map = false } = {}) {
  const onTrip = k.uber.by.find((x) => x.label === 'On a trip')?.n || 0;
  const online = onTrip + (k.uber.by.find((x) => x.label === 'Online, waiting')?.n || 0);
  const passenger = k.seats ? { key: 'passenger', label: 'Passenger on board', value: `${fmt(k.passenger)} of ${fmt(k.seats)}`, sub: 'cars whose seat sensor reported in the last 30 minutes' }
    : { key: 'passenger', label: 'Passenger on board', na: 'no car with a seat sensor reported in the last 30 minutes' };
  const why = untracked(k); const told = (t) => (why && t.value != null ? { key: t.key, label: t.label, hero: t.hero, na: why } : t);
  const moving = { key: 'moving', label: 'Moving now', value: fmt(k.moving), sub: `above ${MOVING_KMH} km/h, of the ${fmt(k.reporting)} reporting` };
  if (map) {
    return [{ key: 'shown', label: 'Shown on the map', value: `${fmt(k.onMap)} of ${fmt(k.cars)}`, sub: k.noPlace ? `${countOf(k.noPlace, 'car')} with no position` : 'every car has a position', hero: true },
      passenger, moving,
      { key: 'old', label: 'Old position', value: fmt(k.oldPlace), sub: k.oldPlace ? `${fmt(k.oldPlace - k.dayOldPlace)} from 30 minutes to 24 hours old, ${fmt(k.dayOldPlace)} older; drawn hollow` : 'every position is under 30 minutes old' }].map(told);
  }
  const uber = online ? { key: 'uber', label: 'Uber drivers on a trip', value: `${fmt(onTrip)} of ${fmt(online)}`, sub: `online in the last ${FRESH_MIN} minutes, ${Math.round((onTrip / online) * 100)}%` }
    : { key: 'uber', label: 'Uber drivers on a trip', na: `Uber has reported no driver online in the last ${FRESH_MIN} minutes` };
  return [{ key: 'reporting', label: 'Reporting now', value: `${fmt(k.reporting)} of ${fmt(k.cars)}`, sub: `the tracker reported in the last ${FRESH_MIN} minutes`, hero: true },
    passenger, moving, uber,
    { key: 'stale', label: 'Tracker late', value: fmt(k.stale), sub: 'last reported 30 minutes to 24 hours ago' },
    { key: 'silent', label: 'Tracker silent over 24 h', value: fmt(k.silent), sub: k.longest ? `the longest is ${k.longest.plate}, ${ageText(k.longest.age)}` : 'every tracker reported in the last day' }].map((t) => (t === uber ? t : told(t)));
}
/* A feed that has gone quiet, in red, above everything it makes wrong. */
function feedLines(host, cars) {
  for (const f of feedsDown(cars)) {
    host.append(note(`${sourceLabel(f.source)}: no position from any of its ${countOf(f.n, 'car')} since ${dtStr(f.at)}, ${ageText(f.age)} ago. ${downWhy(f)}`, 'err'));
  }
}
const failedRead = (host, e, again) => {
  host.innerHTML = '';
  host.append(note(`The live feed could not be read: ${e.message}`, 'err'));
  const b = el('button', 'btn sec', 'Try again'); b.type = 'button'; b.onclick = again; host.append(b);
};

/* ═══ THE LIST ═══════════════════════════════════════════════════════════ */
async function theList(root) {
  const B = glanceBand(root, null); loading(B.tilesHost);
  const p = panel('Cars now', 'On a trip first, then moving, standing and silent. Open a car to see where it went.', 'live-cars'); root.append(p.panel); loading(p.body);
  /* Which cars are Teslas one may lock, find or cool: our own record, never a
     reason for the list to wait long or to fail. */
  const teslas = maySend() ? Promise.race([teslaControl().catch(() => null), new Promise((r) => { setTimeout(r, 4000, null); })]) : null;
  const gen = currentGen(); let d; let ctl = null;
  try { d = await readCars(); ctl = await teslas; } catch (e) {
    if (e?.name === 'WithheldError') throw e;
    if (!alive(gen)) return;
    B.tilesHost.innerHTML = ''; failedRead(p.body, e, () => { root.innerHTML = ''; renderRightNow(root); });
    answer(root, 'live', { err: e }); return;
  }
  if (!alive(gen)) return;
  const { cars, k, aside, asideLost } = d;
  answer(root, 'live', { k, down: feedsDown(cars) });
  feedLines(B.vHost, cars);
  glance(B.tilesHost, bandTiles(tilesFor(k)).tiles);
  const drawn = timeStr(new Date()); const when = el('div', 'sechd-note', `${drawn} Dubai, refreshed every minute`); B.band.querySelector('.sechd').append(when);
  /* An open Call, text or Tesla command holds the refresh (app.js): the list then
     is as old as this line says, and it says why. */
  const held = () => { if (!when.isConnected) { window.removeEventListener('page:held', held); return; } when.textContent = `${drawn} Dubai. Refreshes again when you close the form.`; };
  window.addEventListener('page:held', held);
  p.body.innerHTML = '';
  /* Plates the tracker retired are a plain fact; a list that could not be read is a warning. */
  if (aside) p.body.append(asideLost ? note(aside, 'warn') : mustRead(esc(aside)));
  if (!cars.length) { p.body.append(mustRead(`No feed reports any car right now. Positions come from the FMS and CABMAN trackers. <a class="lnk" href="${href('sources')}">Which feeds are answering</a>`)); pageFoot({ basis: null, colophon: ['Fleet right now'] }, root); return; }
  const line = teslaLine(ctl, cars.map((c) => c.plate)); if (line) p.body.append(line);
  carsTable(p.body, cars, line ? null : ctl);
  if (teslas && !ctl) p.body.append(mustRead('Whether the Teslas can be controlled could not be read, so Lock, Find and Cool are not here now.'));
  p.body.append(mustRead(`Positions come from the FMS and CABMAN trackers, and driver status from Uber. Each feed is read every few minutes. Moving means above ${MOVING_KMH} km/h.`));

  /* One picture of what is silent, in place of five numbers that never added up. */
  const f = byFeed(cars); const fp = panel('Tracked cars by feed and position age', 'Every car once, under the feed its tracker is on.', 'live-fresh'); root.append(fp.panel);
  const feedName = (r) => (r.label === 'uber' ? 'Uber (status only, no position)' : sourceLabel(r.label));
  const cols = [{ label: 'Data from', key: 'label', render: (r) => esc(feedName(r)) },
    { label: 'Reporting now', key: 'now', num: true, render: (r) => (r.label === 'uber' ? '\u2014' : fmt(r.now)) },
    { label: 'Late, 30 min to 24 h', key: 'late', num: true, render: (r) => (r.label === 'uber' ? '\u2014' : fmt(r.late)) },
    { label: 'Silent over 24 h', key: 'silent', num: true, render: (r) => (r.label === 'uber' ? '\u2014' : fmt(r.silent)) },
    ...(f.total.none ? [{ label: 'No tracker', key: 'none', num: true, render: (r) => (r.none ? fmt(r.none) : '\u2014') }] : []),
    { label: 'Cars', key: 'total', num: true, render: (r) => fmt(r.total) }];
  fp.body.append(tableFrom(f.rows, cols, { compact: true, foot: { now: fmt(f.total.now), late: fmt(f.total.late), silent: fmt(f.total.silent), ...(f.total.none ? { none: fmt(f.total.none) } : {}), total: fmt(f.total.total) } }));

  uberPanel(root, k);
  sendsPanel(root, cars);

  const abs = el('div'); root.append(abs); const filled = cars.filter((c) => c.fuel != null).length;
  absenceBand(abs, [
    { label: 'Where a silent car is', hl: k.silent > 0, fig: k.silent ? fmt(k.silent) : null, none: 'None silent', why: 'A car silent for over a day is shown where it last reported. Nothing says where it is now.' },
    { label: 'Cars with no position', fig: k.noPlace ? fmt(k.noPlace) : null, none: 'None', why: k.noPlace ? noPlaceSays(k) : 'Every car here has a position from its tracker.' },
    /* Said from the rows: the day a feed starts to send a level, the words that it sends none would be false. */
    { label: 'Fuel or charge level', fig: filled ? `${fmt(k.cars - filled)}` : null, none: k.cars > filled ? 'Not reported' : 'None', why: filled ? 'Cars whose feed sent no level. A zero from FMS is an empty reading and not an empty battery.' : 'FMS sends zero for every car, which is an empty reading and not an empty battery. CABMAN and Uber send none.' },
    { label: 'A passenger on board', fig: null, none: 'Two feeds only', why: `${SEAT} can say so. Uber\u2019s rows carry driver status only (online, on a trip, offline): no position, no speed, no seat.` },
  ]);
  pageFoot({ basis: 'The newest reading of each car\u2019s own tracker, beside the newest status Uber gave its driver. Each carries its own age.', colophon: ['Fleet right now', countOf(k.cars, 'car'), 'Dubai time'] }, root);
}
/* Why cars are missing from the map, each reason with its own count. */
const noPlaceSays = (k) => {
  const w = k.why; const bits = [];
  if (w.uber) bits.push(`${fmt(w.uber)} with Uber\u2019s driver status only and no tracker`);
  if (w.lock) bits.push(`${fmt(w.lock)} whose tracker has no satellite lock`);
  if (w.hidden) bits.push(`${fmt(w.hidden)} whose place your role is not shown`);
  if (w.other) bits.push(`${fmt(w.other)} whose tracker sent no position`);
  return `${andList(bits)}.${k.noLock > w.lock ? ` ${countOf(k.noLock - w.lock, 'more tracker')} ${plural(k.noLock - w.lock, 'has', 'have')} no lock now and ${plural(k.noLock - w.lock, 'is', 'are')} shown at ${plural(k.noLock - w.lock, 'its', 'their')} last place.` : ''}`;
};

function carsTable(host, cars, ctl = null) {
  const today = dubaiDay();
  /* What an old report said is not what the car does now: on production every
     CABMAN box had been silent for 14 days, and "60 km/h" and a passenger still
     stood in their rows of a page called right now. The word stays, dated. */
  const then = (c, html) => (c.fresh ? html : `${html}<div class="dim">at its last report</div>`);
  const stateCell = (c) => `<span class="lv-st" data-s="${c.state}">${esc(stateLabel(c.state))}</span>`;
  const t = tableFrom([...cars].sort(byState), [
    { label: 'Car', key: 'plate', render: (c) => `${entity('vehicle', c.plate, c.plate)}${c.fleet ? `<div class="dim">${esc(sourceLabel(c.fleet))}</div>` : ''}` },
    /* The state and how old the place is stand beside the plate: at 390 px
       they are the two columns a thumb reaches without scrolling. */
    { label: 'Now', key: 'state', sortValue: rankOf, render: stateCell },
    { label: 'Position age', key: 'age', num: true, sortValue: (c) => c.position?.age ?? c.age ?? null, render: (c) => (!c.position ? none('no position', noPlaceWhy(c))
      : `${oldPlace(c) ? `${esc(ageText(c.position.age))}, old` : esc(ageText(c.position.age))}<div class="dim">${esc(c.position.age < 1440 ? timeStr(c.position.at) : dayStr(c.position.at))}</div>`) },
    /* Who is in it. The date only where the record is not today's: on a live
       page "as of Dec 24" on every row was noise (the audit). */
    { label: 'Driver', key: 'driver', render: (c) => (!c.driver ? none('nobody on record', 'no custody record for this plate')
      : `${c.driverId ? entity('driver', c.driverId, c.driver) : esc(c.driver)}${c.driverDay && String(c.driverDay).slice(0, 10) < today ? `<div class="dim">as of ${esc(dayStr(c.driverDay))}</div>` : ''}<div class="lv-reach">${reach({ person: c.person, account: c.driverId, name: c.driver, about: 'live' })}</div>`) },
    /* A Tesla on our account, where the reader's role may send it something. */
    ...(cars.some((c) => isTesla(ctl, c.plate)) ? [{ label: 'Tesla', key: '_c', sortValue: (c) => +isTesla(ctl, c.plate), render: (c) => (isTesla(ctl, c.plate) ? teslaQuick(c.plate) : none('\u2014', 'not a Tesla on our account')) }] : []),
    { label: 'Uber status', key: 'uberWord', sortValue: (c) => c.uberWord || '', render: (c) => (!c.uberWord ? none('\u2014', 'Uber lists no driver in this car')
      : `${esc(c.uberWord)}${c.uberFresh ? '' : `<div class="dim">${esc(ageText(c.uberAge))} ago</div>`}`) },
    { label: 'Tracker says', key: '_t', sortValue: (c) => c.tracker?.status || '', render: (c) => (!c.tracker ? none('no tracker', noPlaceWhy(c))
      : `${esc(c.tracker.status || 'no status')}<div class="dim">${esc(sourceLabel(c.source))}${c.fresh ? '' : ', last report'}</div>`) },
    { label: 'Speed', key: 'speed', num: true, render: (c) => (c.speed == null ? '\u2014' : then(c, `${fmt(c.speed)} km/h`)) },
    /* Named by the fleet's own trips (api/place_sql.js). Ground no trip has
       named stays unnamed, with the reason, rather than borrow a neighbor. */
    { label: 'Area', key: '_area', sortValue: (c) => c.position?.place?.area || '', render: (c) => (!c.position ? none('\u2014', noPlaceWhy(c)) : c.position.place?.area ? esc(c.position.place.area)
      : none(OPS.UNNAMED_AREA, 'no trip in the fleet\u2019s history has named this half-kilometre cell')) },
    { label: 'Passenger on board', key: 'seat', sortValue: (c) => (c.seat == null ? -1 : +c.seat), render: (c) => (c.seat == null ? none('not read', `this report carries no reading from ${SEAT}`)
      : `<span title="${esc(`${sourceLabel(c.source)}${c.seatCount != null ? `: ${c.seatCount}` : ''}`)}">${then(c, !c.seat ? 'No' : c.fresh ? '<b>Yes</b>' : 'Yes')}</span>`) },
    /* When WE last asked, beside when the tracker last saw it. An old position
       with a recent check means the feed still lists the car and says nothing
       new; both old means our reading of it stopped. */
    { label: 'Last checked', key: 'checked', num: true, render: (c) => (c.checked == null ? none('\u2014')
      : `<span title="${esc(c.checked >= 60 ? 'Nobody has read this feed for over an hour. That is our side, not the car.' : c.age - c.checked >= 1440 ? 'The feed was read a moment ago and gave a report over a day old.' : 'When this feed was last read')}">${esc(ageText(c.checked))}</span>`) },
    { label: 'Odometer', key: 'odometer', num: true, render: (c) => (c.odometer ? `${fmt(c.odometer)} km` : none('\u2014', 'this feed does not report an odometer')) },
    { label: 'Charge', key: 'fuel', num: true, absent: cars.some((c) => c.fuel != null) ? 'only some cars\u2019 feeds send a level' : 'no feed sends a fuel or charge level', render: (c) => (c.fuel == null ? '\u2014' : `${fmt(c.fuel)}%`) },
    { label: 'A/C', key: 'ac', render: (c) => (c.ac == null ? none('\u2014', 'not reported by this feed') : then(c, c.ac ? 'on' : 'off')) },
    { label: 'Its day', key: '_d', render: (c) => (c.position ? `<a class="lnk" href="${href('live', 'day', c.plate)}">route</a>` : none('\u2014', noPlaceWhy(c))) },
  ], { sortable: true, sortId: 'live', onRow: (c) => { location.hash = href('vehicle', c.plate, 'movement'); } });
  foldRows(host, t, { shown: 12, total: cars.length, noun: 'car', key: 'live' });
}

/* What Uber's drivers are doing: a status, with no place and no speed. */
function uberPanel(root, k) {
  if (!k.uber.listed) return;
  const p = panel('What Uber\u2019s drivers are doing', `The status Uber gave each driver in the last ${FRESH_MIN} minutes.`, 'live-uber'); root.append(p.panel);
  if (k.uber.fresh) hbars(p.body, k.uber.by, { signed: false, color: sourceToken('uber') || '--mk-fill', shareOf: (x) => `${Math.round((x.n / k.uber.fresh) * 100)}%` });
  else p.body.append(note(`Uber has sent no driver status in the last ${FRESH_MIN} minutes.`));
  if (k.uber.old) p.body.append(mustRead(`${countOf(k.uber.old, 'more car')} ${plural(k.uber.old, 'has', 'have')} an older Uber status, which says nothing about now.`));
}

/* What each feed's rows carry, measured on the rows, and the trackers' own
   words for what a car is doing. */
function sendsPanel(root, cars) {
  const p = panel('What each feed sends', 'The share of its cars that carry each reading.', 'live-fields'); root.append(p.panel);
  const share = (rs, f) => (rs.length ? `${Math.round((rs.filter(f).length / rs.length) * 100)}%` : '\u2014');
  const srcs = [...new Set(cars.map((c) => c.source).filter(Boolean))].sort();
  const rows = srcs.map((s) => ({ s, rs: cars.filter((c) => c.source === s) })).concat(cars.some((c) => c.uber) ? [{ s: 'uber', rs: cars.filter((c) => c.uber) }] : []);
  const isU = (r) => r.s === 'uber';
  const col = (label, key, f) => ({ label, key, num: true, render: (r) => (isU(r) ? '0%' : share(r.rs, f)) });
  p.body.append(tableFrom(rows, [
    { label: 'Data from', key: 's', render: (r) => esc(isU(r) ? 'Uber driver status' : sourceLabel(r.s)) },
    { label: 'Cars', key: '_n', num: true, render: (r) => fmt(r.rs.length) },
    col('Position', '_p', (c) => c.position), col('Speed', '_s', (c) => c.speed != null), col('Odometer', '_o', (c) => c.odometer),
    col('Seat', '_st', (c) => c.seat != null), col('A/C', '_a', (c) => c.ac != null), col('Fuel or charge', '_f', (c) => c.fuel != null),
    { label: 'Driver on record', key: '_d', num: true, render: (r) => share(r.rs, (c) => c.driver) },
  ], { compact: true }));
  const words = panel('The trackers\u2019 own words', 'The last status word each tracker sent, counted. An old word is still counted here.', 'live-status'); root.append(words.panel);
  const by = new Map(); for (const c of cars) if (c.tracker) { const w = `${sourceLabel(c.source)}: ${c.tracker.status || 'no status'}`; by.set(w, (by.get(w) || 0) + 1); }
  if (by.size) hbars(words.body, [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([label, n]) => ({ label, n })), { signed: false, color: '--mk-fill' });
  else words.body.append(note('No tracker has reported on any car here.'));
}

/* ═══ THE MAP ════════════════════════════════════════════════════════════ */
const mapBox = (root) => { const wrap = el('div', 'panel mapwrap lv-wrap'); const node = el('div', 'lv-map'); wrap.append(node); root.append(wrap); return node; };
async function theMap(root) {
  const B = glanceBand(root, null); loading(B.tilesHost);
  const chips = el('div', 'lv-chips'); root.append(chips);
  const node = mapBox(root);
  const under = el('div', 'lv-under'); root.append(under);
  /* On a phone the four tiles are a screen tall, and this tab is the map. */
  if (window.innerWidth < 600) root.append(B.band);
  const gen = currentGen();
  let mod, map, layer = null, first = true;
  try { mod = await import('./map.js'); map = await mod.makeMap(node); } catch (e) {
    if (!alive(gen)) return;
    node.replaceWith(note(`The map could not be drawn: ${e.message}`, 'err')); map = null;
  }
  const draw = async () => {
    let d;
    try { d = await readCars(); } catch (e) {
      if (e?.name === 'WithheldError') throw e;
      if (!alive(gen) || !root.isConnected) return;
      if (first) { B.tilesHost.innerHTML = ''; failedRead(B.vHost, e, () => { B.vHost.innerHTML = ''; draw(); }); answer(root, 'live', { err: e }); }
      return;                                  // a later read that failed leaves the last one standing, with its time
    }
    if (!alive(gen) || !root.isConnected) return;
    const { cars, k, aside } = d;
    if (first) answer(root, 'live', { k, down: feedsDown(cars) });
    B.vHost.innerHTML = ''; feedLines(B.vHost, cars);
    glance(B.tilesHost, bandTiles(tilesFor(k, { map: true })).tiles);
    B.band.querySelector('.sechd-note')?.remove();
    B.band.querySelector('.sechd').append(el('div', 'sechd-note', `${timeStr(new Date())} Dubai, refreshed every minute`));
    if (map) {
      if (layer) map.removeLayer(layer);
      layer = mod.renderLive(map, cars, (c) => { location.hash = href('live', 'day', c.plate); }, { frame: first });
      chips.innerHTML = '';
      if (layer.outside) {
        const b = el('button', 'btn sec'); b.type = 'button'; let all = false;
        const say = () => { b.textContent = all ? 'Back to where most cars are' : `${countOf(layer.outside, 'car')} outside the view: show ${plural(layer.outside, 'it', 'them')}`; };
        b.onclick = () => { all = !all; if (all) layer.showAll(); else layer.showMost(); say(); }; say(); chips.append(b);
      }
      const srcs = [...new Set(cars.filter((c) => c.position).map((c) => c.position.source).filter(Boolean))].sort();
      under.innerHTML = srcs.length ? mod.liveLegend(srcs) : '';
    } else under.innerHTML = '';               // or each minute adds the two lines below again
    under.append(mustRead(`Each mark is the last place the car\u2019s tracker put it; point at it for how old that is. Press a mark to see the car\u2019s day.${k.noPlace ? ` Not drawn: ${noPlaceSays(k)}` : ''}`));
    if (aside) under.append(mustRead(esc(aside)));
    if (!k.onMap) under.append(note(k.cars ? `${countOf(k.cars, 'car')} listed, and no tracker gives a position for ${plural(k.cars, 'it', 'any of them')}.` : 'No feed reports any car right now.', 'warn'));
    first = false;
  };
  await draw();
  if (!alive(gen)) return;
  pageFoot({ basis: 'Straight from each car\u2019s own tracker. The map is OpenStreetMap\u2019s, and its place names are in the local language.', colophon: ['Fleet right now', 'the map', 'Dubai time'] }, root);
  const timer = setInterval(() => { if (!root.isConnected) clearInterval(timer); else if (!document.hidden) draw(); }, REFRESH_MS);
}

/* ═══ ONE CAR'S DAY ══════════════════════════════════════════════════════ */
const FAST = [[MOVING_KMH, 20], [20, 40], [40, 60], [60, 80], [80, 100], [100, 120], [120, Infinity]];
async function oneDay(root) {
  const ctl = panel('Which car, which day', null, 'live-pick'); root.append(ctl.panel);
  const form = el('div', 'lv-ctl'); ctl.body.append(form);
  const field = (label, id) => { const w = el('label', 'lv-f'); w.append(el('span', 'lv-l', esc(label))); const s = el('select', 'btn'); s.id = id; w.append(s); form.append(w); return s; };
  const carSel = field('Car', 'lvCar'), driverSel = field('Driver that day', 'lvDriver'), daySel = field('Date', 'lvDay');
  const hint = el('p', 'cap'); hint.dataset.fx = 'keep'; ctl.body.append(hint);
  const B = glanceBand(root, null);
  const node = mapBox(root);
  const under = el('div', 'lv-under'); root.append(under);
  const line = panel('The day, minute by minute', 'Drag to move the car along its route, or press play.', 'live-line'); root.append(line.panel);
  const more = el('div', 'stack'); root.append(more);
  const gen = currentGen(); let mod, map = null, layer = null, timer = null, turn = 0;
  const [cars] = await Promise.all([api('/api/live').then((r) => carsOf(r).sort(byState)).catch(() => []),
    import('./map.js').then(async (m) => { mod = m; map = await m.makeMap(node); }).catch((e) => { if (alive(gen)) node.replaceWith(note(`The map could not be drawn: ${e.message}`, 'err')); })]);
  if (!alive(gen)) return;
  const asked = state.sub; const plates = [...new Set([...(asked ? [asked] : []), ...cars.filter((c) => c.tracker).map((c) => c.plate).sort()])];
  let plate = asked || cars.find((c) => c.position)?.plate || plates[0] || null; let askedDay = parseHash().day; let days = [];
  carSel.innerHTML = plates.map((p) => `<option>${esc(p)}</option>`).join('') || '<option value="">no car has a tracker</option>'; if (plate) carSel.value = plate;

  const fillDays = (keep) => {
    const who = driverSel.value; const rows = days.filter((d) => !who || d.driver_name === who);
    daySel.innerHTML = rows.map((d) => `<option value="${esc(d.day)}">${esc(dayStr(d.day))}${d.outside ? '' : `, ${countOf(d.fixes, 'position report')}`}</option>`).join('') || '<option value="">no day on record</option>';
    if (keep && rows.some((d) => d.day === keep)) daySel.value = keep;
  };
  const blank = (why) => { stop(); if (layer) { map.removeLayer(layer); layer = null; } B.vHost.innerHTML = ''; B.tilesHost.innerHTML = ''; B.vHost.append(note(why)); under.innerHTML = ''; line.panel.hidden = true; more.innerHTML = ''; };
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };

  /* This car's own days. The list of the whole fleet's days stops at 400, so a
     car whose days fell past the end had a short menu or none: ask for the car. */
  const loadCar = async () => {
    const my = ++turn; plate = carSel.value; if (!plate) { blank('No car has a tracker that reported a position.'); return; }
    hint.textContent = ''; loading(B.tilesHost); let rows;
    try { rows = await api(`/api/map/days?plate=${encodeURIComponent(plate)}&days=90`); } catch (e) { if (my === turn && alive(gen)) blank(`This car\u2019s days could not be read: ${e.message}`); return; }
    if (my !== turn || !alive(gen)) return;
    const seen = new Set(); days = (rows || []).filter((r) => r.plate === plate).map((r) => ({ ...r, day: String(r.day).slice(0, 10), fixes: Number(r.fixes) || 0 })).filter((r) => (seen.has(r.day) ? false : seen.add(r.day)));
    /* A day asked for by its address and outside the last 90 is still opened. */
    if (askedDay && !seen.has(askedDay)) days.push({ day: askedDay, plate, fixes: 0, driver_name: null, outside: true });
    const names = [...new Set(days.map((d) => d.driver_name).filter(Boolean))].sort();
    driverSel.innerHTML = `<option value="">anyone</option>${names.map((x) => `<option>${esc(x)}</option>`).join('')}`; driverSel.parentElement.hidden = !names.length;
    fillDays(askedDay);
    hint.textContent = seen.size ? `${countOf(seen.size, 'day')} with a route in the last 90 days.` : '';
    await showDay();
  };

  const showDay = async () => {
    const my = ++turn; const day = daySel.value; stop();
    const addr = href('live', 'day', plate, day ? { day } : null); try { history.replaceState(history.state, '', addr); } catch { /* sandboxed frame */ }
    if (!day) { blank(`${plate} has no position report in the last 90 days, so there is no route to show.`); return; }
    loading(B.tilesHost); let j;
    try { j = await api(`/api/map/journey?plate=${encodeURIComponent(plate)}&day=${day}`); } catch (e) { if (my === turn && alive(gen)) { blank(`That day could not be read: ${e.message}`); } return; }
    if (my !== turn || !alive(gen)) return;
    if (!j.fixes) { blank(`${plate} sent no position on ${dayStr(day)}.`); return; }
    if (layer) { map.removeLayer(layer); layer = null; }
    dayGlance(B, j, plate, day);
    if (map) layer = mod.renderJourney(map, j);
    under.innerHTML = map ? mod.dayLegend(j) : '';
    under.append(mustRead(`Lines join one position report to the next. A gap in the route is ${fmt(j.gap_min ?? 20)} minutes or more with no report: the car may have driven in it, and nothing says where. <a class="lnk" href="${href('vehicle', plate, 'movement', { day })}">The same day on the car\u2019s own page</a> has its parked places and every trip.`));
    line.panel.hidden = false; timer = null;
    timeline(line.body, j, () => map, () => layer, (t) => { stop(); timer = t; }, stop);
    more.innerHTML = ''; dayPanels(more, j, days, day, (d2) => { driverSel.value = ''; fillDays(d2); askedDay = null; showDay(); });
  };
  carSel.onchange = () => { askedDay = null; loadCar(); };
  driverSel.onchange = () => { fillDays(daySel.value); showDay(); };
  daySel.onchange = () => showDay();
  await loadCar();
  if (alive(gen)) pageFoot({ basis: 'The position reports this car\u2019s trackers stored that day, joined to its bookings and to the verdicts on trips with no booking.', colophon: ['Fleet right now', 'one car\u2019s day', 'Dubai time'] }, root);
}

const minutes = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`);
function dayGlance(B, j, plate, day) {
  const pts = (j.segments || []).flatMap((s) => s.points); const feeds = [...new Set(pts.map((p) => p.source).filter(Boolean))];
  const gaps = j.gaps ?? Math.max(0, (j.segments || []).length - 1); const gapMin = j.gap_min ?? 20;
  const m = jobMinutes(j.segments, gapMin); const bad = m.no_booking;
  B.vHost.innerHTML = '';
  verdict(B.vHost, { claim: `On ${dayStr(day)} ${plate} drove at least ${fmt(j.distance_km)} km${bad >= 1 ? `, and carried a passenger with no booking for ${minutes(bad)}` : ''}.`, tone: bad >= 1 ? 'warn' : null });
  const measured = j.occupancy_measured_km; const seat = !j.occupancy_reported ? { na: 'no report that day carried a seat reading' }
    : j.occupied_km != null ? { value: `${fmt(j.occupied_km)} km`, sub: `${measured ? `${Math.round((j.occupied_km / measured) * 100)}% of the distance with a seat reading` : 'with a seat reading'}${j.occupancy_source ? `, by ${j.occupancy_source}` : ''}` }
      /* Two trackers on one car are two answers: each under its own name, never added. */
      : { value: 'Two answers', sub: (j.occupancy_by_source || []).map((o) => `${o.label} ${fmt(o.occupied_km)} km`).join(', ') };
  glance(B.tilesHost, bandTiles([
    { label: 'Tracked km (at least)', value: `${fmt(j.distance_km)} km`, hero: true,
      sub: `straight lines between reports; ${countOf(gaps, 'gap')} over ${fmt(gapMin)} minutes${feeds.length > 1 ? `. ${andList(feeds.map(sourceLabel))} both track this car: this is the longer of the two, not their sum` : ''}` },
    { label: 'Position reports', value: fmt(j.fixes), sub: pts.length ? `${timeStr(pts[0].t)} to ${timeStr(pts[pts.length - 1].t)}` : dayStr(day) },
    { label: 'Distance with a passenger', ...seat },
    j.top_speed != null ? { label: 'Top speed', value: `${fmt(j.top_speed)} km/h`, sub: j.speed_excluded ? `${countOf(j.speed_excluded, 'implausible reading')} above ${fmt(j.max_plausible_kmh)} km/h excluded` : 'the fastest report of the day' } : null,
    /* The name is a link: this is the page most likely to raise a question about him. */
    j.driver ? { label: 'Driver', html: j.driver_id ? entity('driver', j.driver_id, j.driver) : esc(j.driver), value: j.driver, sub: j.driver_trips != null ? `${countOf(j.driver_trips, 'booking')} that day` : 'who held the car that day' }
      : { label: 'Driver', na: 'no record names who held the car that day' },
  ].filter(Boolean)).tiles);
}

/* THE SLIDER. A strip of the day, what the car was doing at each minute, and a
   mark on the map that follows. Inside a gap the mark is hollow and the words
   say when the car last reported, so the slider never invents a place. */
function timeline(host, j, mapOf, layerOf, keepTimer, stopTimer) {
  host.innerHTML = '';
  const pts = (j.segments || []).flatMap((s) => s.points).filter((p) => p.t).map((p) => ({ ...p, ms: Date.parse(p.t) })).sort((a, b) => a.ms - b.ms);
  if (pts.length < 2) { host.append(note('One position report, so there is nothing to play.')); return; }
  const t0 = pts[0].ms, t1 = pts[pts.length - 1].ms, gap = (j.gap_min ?? 20) * 6e4, span = Math.max(1, t1 - t0);
  const x = (ms) => ((ms - t0) / span) * 1000; const H = { booking: 26, no_booking: 26, undecided: 26, booking_unread: 18, to_pickup: 12, empty: 8, unread: 4 };
  const tone = { no_booking: 'var(--critical)', unread: 'var(--grey)', undecided: 'var(--ink)' };
  const bars = pts.slice(1).map((p, i) => { const a = pts[i]; if (p.ms - a.ms > gap) return ''; const k = jobOf(a); return `<rect x="${x(a.ms).toFixed(1)}" y="${30 - H[k]}" width="${Math.max(0.6, x(p.ms) - x(a.ms)).toFixed(1)}" height="${H[k]}" fill="${tone[k] || 'var(--mk-fill)'}"${['to_pickup', 'empty', 'booking_unread'].includes(k) ? ' opacity=".45"' : ''}/>`; }).join('');
  const strip = el('div', 'lv-strip', `<svg viewBox="0 0 1000 32" preserveAspectRatio="none" aria-hidden="true"><path d="M0 31H1000" stroke="var(--rule)" stroke-width="1"/>${bars}</svg>`); host.append(strip);
  const r = el('input', 'lv-range'); r.type = 'range'; r.min = 0; r.max = Math.round(span / 6e4); r.step = 1; r.value = 0; r.setAttribute('aria-label', 'Time of day'); host.append(r);
  const row = el('div', 'lv-say'); const b = el('button', 'btn', 'Play'); b.type = 'button'; const says = el('p', 'lv-now'); says.setAttribute('role', 'status'); row.append(b, says); host.append(row);
  let mark = null;
  const at = (min) => {
    const ms = Math.min(t1, t0 + min * 6e4); let i = 0; while (i + 1 < pts.length && pts[i + 1].ms <= ms) i++;
    const p = pts[i]; const next = pts[i + 1]; const inGap = !!next && next.ms - p.ms > gap && ms > p.ms;
    const clock = timeStr(new Date(ms).toISOString()); const speed = p.speed == null || p.speed > (j.max_plausible_kmh ?? 200) ? null : `${fmt(p.speed)} km/h`;
    says.textContent = inGap ? `${clock}: no report from ${timeStr(p.t)} to ${timeStr(next.t)}. The mark is where the car was last seen.`
      : `${clock}: ${[seatWords(j, p), speed].filter(Boolean).join(', ')}.`;
    r.setAttribute('aria-valuetext', says.textContent);
    const layer = layerOf(); const map = mapOf(); if (!map || !layer || !window.L) return;
    const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
    const style = { radius: 9, color: css('--ink'), weight: 3, fillColor: css('--ink'), fillOpacity: inGap ? 0 : 0.9, className: 'lv-here' };
    if (!mark) mark = window.L.circleMarker([p.lat, p.lng], style).addTo(layer); else { mark.setLatLng([p.lat, p.lng]); mark.setStyle(style); }
    mark.bringToFront();
  };
  const idle = () => { stopTimer(); b.textContent = 'Play'; };
  r.oninput = () => { idle(); at(Number(r.value)); };
  b.onclick = () => {
    if (b.textContent === 'Pause') { idle(); return; }
    if (Number(r.value) >= Number(r.max)) r.value = 0;
    b.textContent = 'Pause'; const step = Math.max(1, Math.round(Number(r.max) / 240));
    keepTimer(setInterval(() => { if (!host.isConnected) { stopTimer(); return; } r.value = Math.min(Number(r.max), Number(r.value) + step); at(Number(r.value)); if (Number(r.value) >= Number(r.max)) idle(); }, 100));
  };
  at(0);
}
/* The seat alone where the answer does not say what the passenger had booked. */
const seatWords = (j, p) => (p.job ? jobLabel(p.job) : p.occupied === true ? 'Passenger on board' : p.occupied === false ? 'Seat empty' : 'No seat reading');

function dayPanels(host, j, days, day, openDay) {
  const pts = (j.segments || []).flatMap((s) => s.points).filter((p) => p.t).sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const top = j.max_plausible_kmh ?? 200; const g = el('div', 'grid g2'); host.append(g);
  if (pts.some((p) => p.job)) {
    const m = jobMinutes(j.segments, j.gap_min ?? 20); const p = panel('What the car was doing', 'Minutes between reports, by what the report before them said.', 'map-jobs'); g.append(p.panel);
    const rows = JOBS.map((x) => ({ ...x, min: m[x.id] })).filter((x) => x.min > 0);
    const all = rows.reduce((s, x) => s + x.min, 0); const dark = Math.max(0, (Date.parse(pts[pts.length - 1].t) - Date.parse(pts[0].t)) / 6e4 - all);
    p.body.append(tableFrom(rows, [{ label: 'Doing', key: 'label', render: (r) => (r.id === 'no_booking' ? `<b>${esc(r.label)}</b>` : esc(r.label)) }, { label: 'Time', key: 'min', num: true, render: (r) => esc(minutes(r.min)) }], { compact: true, foot: { min: esc(minutes(all)) } }));
    if (dark >= 1) p.body.append(mustRead(`${minutes(dark)} more ${Math.round(dark) === 1 ? 'was' : 'were'} in gaps, with no report to read.`));
    if (m.no_booking >= 1) p.body.append(mustRead(`<a class="lnk" href="${href('segments', 'plate', j.plate || days[0]?.plate)}">This car\u2019s unauthorized trips</a>`));
  }
  const sp = panel('How fast it went', `Reports above ${MOVING_KMH} km/h, by speed.`, 'map-speed'); g.append(sp.panel);
  const moving = pts.filter((p) => p.speed != null && Number(p.speed) > MOVING_KMH && Number(p.speed) <= top).map((p) => Number(p.speed));
  const noSpeed = pts.filter((p) => p.speed == null).length, odd = pts.filter((p) => Number(p.speed) > top).length;
  if (moving.length) {
    sp.body.append(tableFrom(FAST.map(([lo, hi]) => ({ label: hi === Infinity ? `${lo} km/h or more` : `${lo} to ${hi} km/h`, n: moving.filter((v) => (lo === MOVING_KMH ? v > lo : v >= lo) && v < hi).length })),
      [{ label: 'Speed', key: 'label' }, { label: 'Position reports', key: 'n', num: true, render: (r) => fmt(r.n) }], { compact: true, foot: { n: fmt(moving.length) } }));
  } else sp.body.append(note(`No report that day put the car above ${MOVING_KMH} km/h.`));
  const left = [noSpeed ? `${countOf(noSpeed, 'report')} carried no speed` : null, odd ? `${countOf(odd, 'implausible reading')} above ${fmt(top)} km/h excluded` : null].filter(Boolean);
  if (left.length) sp.body.append(mustRead(`${left.join('; ')}.`));

  const gp = panel('How long between one report and the next', null, 'map-gaps'); g.append(gp.panel);
  const between = pts.slice(1).map((p, i) => (Date.parse(p.t) - Date.parse(pts[i].t)) / 6e4);
  if (between.length) {
    hbars(gp.body, [[0, 3, 'under 3 min'], [3, 6, '3 to 6 min'], [6, 10, '6 to 10 min'], [10, 20.0001, '10 to 20 min'], [20.0001, 60, '20 to 60 min, a gap in the route'], [60, Infinity, 'an hour or more, a gap']]
      .map(([lo, hi, label]) => ({ label, n: between.filter((v) => v >= lo && v < hi).length, broken: lo > 20 })), { signed: false, colorFor: (r) => (r.broken ? '--grey' : '--mk-fill') });
    gp.body.append(mustRead(`The longest was ${minutes(Math.max(...between))}.`));
  } else gp.body.append(note('One report, so no gap to measure.'));
  const wp = panel('What each report said', 'The tracker\u2019s own status word, counted.', 'map-status'); g.append(wp.panel);
  const by = new Map(); pts.forEach((p) => { const w = p.status || 'no status'; by.set(w, (by.get(w) || 0) + 1); });
  hbars(wp.body, [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, n]) => ({ label, n })), { signed: false, color: '--mk-fill' });

  /* This car's days: how often it reported and how fast it went, a day with no
     route drawn as an outline, today drawn unfinished (gapBars). */
  const got = days.filter((d) => !d.outside).sort((a, b) => (a.day < b.day ? -1 : 1)); if (!got.length) return;
  const dp = panel('This car\u2019s days', 'Position reports and top speed, day by day. Press a day to open it.', 'map-days'); host.append(dp.panel);
  const byD = new Map(got.map((r) => [r.day, r])); const series = [];
  for (let t = Date.parse(`${got[0].day}T12:00:00Z`); t <= Date.parse(`${got[got.length - 1].day}T12:00:00Z`); t += 864e5) { const d = dubaiDay(new Date(t)); const r = byD.get(d); series.push(r ? { d, reports: r.fixes, top: r.max_speed == null ? 0 : Number(r.max_speed) } : { d, reports: 0, top: 0, none: true }); }
  const two = el('div', 'grid g2'); dp.body.append(two);
  const chart = (title, y, label, o = {}) => { const b = el('div'); two.append(b); b.append(el('h4', 'sub', title)); const h = el('div'); b.append(h);
    gapBars(h, series, { x: 'd', y, label, gapKey: 'none', gapLabel: 'no route that day', color: '--mk-fill', onClick: (r) => { if (!r.none) openDay(r.d); }, ...o }); };
  chart('Position reports a day', 'reports', 'position reports'); chart('Top speed a day', 'top', 'top speed', { valueFmt: (v) => `${fmt(v)} km/h` });
  const skipped = got.reduce((s, r) => s + (Number(r.speed_excluded) || 0), 0); const trips = got.filter((r) => r.driver_trips != null).reduce((s, r) => s + Number(r.driver_trips), 0);
  dp.body.append(mustRead(`${countOf(got.length, 'day')} with a route${trips ? `, and ${countOf(trips, 'booking')} by the drivers who held the car` : ''}.${skipped ? ` ${countOf(skipped, 'implausible reading')} above ${fmt(top)} km/h excluded from the top speeds.` : ''}`));
}
