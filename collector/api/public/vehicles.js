/* Vehicles: use and revenue per car (#vehicles).
   ──────────────────────────────────────────────────────────────────────────
   Which cars earn, which stand idle, and what a kilometre brings in.

   ONE FLEET SIZE. The page counted the fleet five ways: 139 cars by VIN, 141
   vehicles, 135 tracked, 273 plates, "the other 261". It counts CARS IN
   SERVICE now: a plate with a VIN on the register. Everything else is in its
   own panel, Register clean-up, with the plates listed and what to do about
   each: plates the tracker no longer lists, plates with no VIN, and plates on
   which two providers filed two different VINs.

   ONE MONEY. The page printed the payout that reached a car (after Uber's
   commission) and beside it the fares of the other platforms (before theirs):
   AED 777,413.86 and AED 133,002.40, which nobody could add. Every car's
   money is now its share of the fleet's Net Revenue, from the split all pages
   read (/api/money/split/cars, api/net_split.js), so the cars, the plates with
   no VIN and "Revenue not linked to a car" add up to the Income Statement.

   ONE RULE FOR A QUIET TRACKER: Live fleet's. Late today is past the tracker's
   own rhythm; silent is no position for 24 hours or more. */

import { hbars, scatter, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, foldRows, note, pill, entity, statement, custody, custodyAsOf,
  money, sourceLabel, tierLabel, countOf, plural, alertRateFigure, glance, bandTiles, glanceBand,
  absenceBand, pageFoot, dtStr, dateStr } from './ui.js';
import { T } from './terms.js';
import { q, qAll, href, currentGen, alive, windowLabel } from './data.js';
import { membersOf } from './cohorts.js';
import { answer } from './answers.js';
import { chargingOn, otherCostLines, chargingNote } from './carcosts.js';
import { hides } from './access.js';

const absent = (why) => `<span class="ent-off" title="${esc(why)}">—</span>`;
const amt = (v) => money(v).replace('AED ', '');
const sum = (rows, f) => rows.reduce((a, r) => a + (Number(f(r)) || 0), 0);
const names = (r) => [r.year, r.make, r.model].filter(Boolean).join(' ');
const openCar = (r) => { location.hash = href('vehicle', r.plate); };
/** Live fleet's three states of a tracker. */
const trackerAge = (r) => (!r.last_fix ? 'none' : r.fix_age_min != null && r.fix_age_min >= 1440 ? 'silent' : r.stale ? 'late' : 'live');
const TRACKER = { live: ['Reporting', 'ok'], late: ['Late today', 'warn'], silent: ['Silent over 24 h', 'bad'], none: ['No tracker', 'dim'] };
const ago = (min) => (min == null ? '' : min < 60 ? `${fmt(min)} min ago` : min < 1440 ? `${fmt(min / 60)} h ago` : `${countOf(Math.floor(min / 1440), 'day')} ago`);

/* The two lists over the table, and the state of a tracker, are drawn from
   Live fleet's rule; the figures from cohorts.js, so a count and the list it
   opens cannot differ. */
export async function renderVehicles(root) {
  const gen = currentGen();
  const B = glanceBand(root, windowLabel());
  const tiles = el('div'); B.tilesHost.append(tiles); loading(tiles);
  const pair = (...ps) => { const g = el('div', 'grid g2'); root.append(g); g.append(...ps.map((p) => p.panel)); };
  const st = panel('Revenue and running cost of the cars', 'The same Net Revenue as the Income Statement, and each cost FleetMirror holds against it.', 'veh-money');
  const docs = panel('Documents due', 'Expired, or expiring within 30 days: the car, the document and the date.', 'veh-docs');
  pair(st, docs);
  const dots = panel('Distance (km) against Net Revenue', 'One dot per car. Below the line, a car brings in less per km than the fleet does.', 'veh-scatter');
  const perKm = panel(`${T.NET_PER_KM}: the twelve lowest cars`, 'Cars with 100 booked km or more.', 'veh-perkm');
  pair(dots, perKm);
  const tbl = panel('Every car in service', 'Click a column to rank by it. Click a row to open the car.', 'veh-list');
  tbl.panel.classList.add('wide-list');
  root.append(tbl.panel);
  const ho = panel('Idle time between drivers', 'How long a car stood still between one driver’s last drop-off and the next driver’s first pickup.', 'veh-handover');
  root.append(ho.panel);
  /* Fetched and drawn on its own (OVN, 2026-11-16): it reads a night of every
     car's positions, and the figures above never wait for it. */
  const ovn = panel('Where cars spent the night', 'Where each car stood longest between 00:00 and 05:00 Dubai, from its tracker.', 'veh-ovn');
  root.append(ovn.panel);
  const spread = panel('Bookings per car', 'The busiest cars. A long tail means cars with little work.', 'veh-spread');
  const booked = panel('Booked against tracked distance', 'One dot per car with both. On the line the two agree.', 'veh-booked');
  pair(spread, booked);
  const tier = panel('Trips by Uber product, per car', 'Which cars take the Uber products that pay more per trip.', 'veh-products');
  root.append(tier.panel);
  const clean = panel('Register clean-up', 'Plates that are not counted as cars, and plates whose identity needs a person to check it.', 'veh-register');
  root.append(clean.panel);
  const absHost = el('div'); root.append(absHost);
  const all = [st, docs, dots, perKm, tbl, ho, ovn, spread, booked, tier, clean];
  all.forEach((p) => loading(p.body));
  import('./overnight.js').then((m) => m.fleetOvernight(ovn.body)).catch((e) => {
    if (!ovn.body.isConnected) return;
    ovn.body.innerHTML = '';
    ovn.body.append(note(`Where cars spent the night could not be drawn: ${e?.message || e}`, 'warn'));
  });
  const hoP = qAll('/api/vehicles/handover').catch((e) => ({ _err: e }));
  const byTierP = q('/api/product/by-vehicle').catch(() => []);

  const [rows, S, inc, ch, dueP, roster] = await Promise.all([
    qAll('/api/vehicles/directory'),
    qAll('/api/money/split/cars').catch((e) => ({ _err: e })),
    qAll('/api/finance/income-statement').catch(() => null),
    qAll('/api/charging/sessions').catch(() => null),
    qAll('/api/compliance/vehicles').catch((e) => ({ _err: e })),
    qAll('/api/fleet/roster').catch(() => null),
  ]);
  if (!alive(gen)) return;
  answer(root, 'vehicles', { rows });
  const net = new Map((S.rows || []).map((r) => [r.plate, r]));
  const charge = new Map((ch?.vehicles || []).map((v) => [v.plate, v]));
  const splitWhy = S._err ? `Net Revenue per car did not load: ${S._err.message}` : null;
  for (const r of rows) {
    const m = net.get(r.plate) || {};
    Object.assign(r, { net_revenue: m.net_revenue ?? null, gross_revenue: m.gross_revenue ?? null,
      net_why: splitWhy || m.net_revenue_absent_reason || 'no paid trip on this car in these dates',
      trips_done: m.trips ?? 0, booked_km: m.km ?? null, net_per_km: m.net_revenue != null && m.km > 0 ? m.net_revenue / m.km : null,
      charging: charge.get(r.plate)?.cost ?? null, charge: charge.get(r.plate) || null });
  }
  const cars = rows.filter((r) => r.vin);
  const others = rows.filter((r) => !r.vin);
  const n = (k) => membersOf(k, rows).length;
  const moved = n('vehicles-moved-no-booking'), still = n('vehicles-still'), due = n('vehicles-docs-due'), silent = n('vehicles-stale');
  const took = cars.length - moved - still;
  /* One platform's commission not measured leaves the fleet with no Net
     Revenue, so no total and no rate here: "AED 0.00 of 0 cars" stood over 26
     cars with fares. The reason is the server's, the same one on every row. */
  const netWhy = splitWhy || S.fleet?.absent_reason || null;
  const paid = netWhy ? [] : cars.filter((r) => r.net_revenue != null && r.net_revenue !== 0);
  const total = netWhy ? null : sum(cars, (r) => r.net_revenue);
  const km = sum(paid, (r) => r.booked_km);
  const perKmFleet = total != null && km ? sum(paid, (r) => r.net_revenue) / km : null;

  /* ── at a glance ───────────────────────────────────────────────────── */
  /* No statement of its own in this band: the answer line above it
     (answers.js vehicles) already says how many took a booking. */
  tiles.remove();
  glance(B.tilesHost, bandTiles([
    { label: 'Cars that took a booking', value: `${cars.length ? fmt(took / cars.length * 100, 1) : 0}%`, sub: `${fmt(took)} of ${countOf(cars.length, 'car')}`, hero: true },
    { label: 'Cars in service', value: fmt(cars.length), sub: `with a VIN${others.length ? ` · ${countOf(others.length, 'more plate')} not counted` : ''}` },
    { label: 'Never moved', needs: 'BK', value: fmt(still), sub: 'no booking and no journey', cohort: still ? 'vehicles-still' : null },
    { label: 'Moved with no booking', value: fmt(moved), sub: 'the tracker saw it drive', cohort: moved ? 'vehicles-moved-no-booking' : null },
    { label: T.NET_REVENUE, ...(total == null ? { na: netWhy, sub: 'after commission' } : { value: money(total), sub: `of ${countOf(paid.length, 'car')}, after commission` }) },
    { label: `${T.NET_PER_KM}`, ...(perKmFleet == null ? { na: netWhy || 'no car has both revenue and a booked distance' } : { value: money(perKmFleet), sub: `${fmt(km)} booked km of ${countOf(paid.length, 'car')}` }) },
    { label: 'Tracker silent over 24 h', value: fmt(silent), sub: `${fmt(cars.filter((r) => trackerAge(r) === 'late').length)} more late today · ${fmt(cars.filter((r) => !r.last_fix).length)} with no tracker`, cohort: silent ? 'vehicles-stale' : null },
    { label: 'Documents due', value: fmt(due), sub: `${plural(due, 'car', 'cars')} · expired or within 30 days`, cohort: due ? 'vehicles-docs-due' : null },
  ]).tiles);

  all.forEach((p) => { if (![ho, ovn, tier].includes(p)) p.body.innerHTML = ''; });
  statementPanel(st.body, { S, cars, others, paid, inc, ch, splitWhy });
  documentsPanel(docs.body, dueP, cars);
  moneyCharts(dots.body, perKm.body, paid, perKmFleet, netWhy);
  if (perKmFleet != null) { const c = dots.panel.querySelector('p.cap'); if (c) c.textContent = `One dot per car. The line is the fleet’s ${money(perKmFleet)} per booked km: below it, a car brings in less.`; }

  /* ── trips per car, and booked against tracked ─────────────────────── */
  const busy = cars.filter((r) => r.trips > 0).sort((a, b) => b.trips - a.trips);
  if (!busy.length) empty(spread.body, 'No car took a booking in these dates.');
  else {
    hbars(spread.body, busy.slice(0, 14).map((r) => ({ label: r.plate, n: +r.trips })), { color: '--mk-fill', signed: false, onClick: (d) => { location.hash = href('vehicle', d.label); } });
    spread.body.append(el('p', 'cap', esc(`Top ${fmt(Math.min(14, busy.length))} of the ${countOf(busy.length, 'car')} that took a booking.`)));
  }
  const both = cars.filter((r) => r.km > 0 && r.telematics_km > 0).map((r) => ({ plate: r.plate, km: Number(r.km), tkm: Number(r.telematics_km) }));
  if (!both.length) empty(booked.body, 'No car has both a booked and a tracked distance in these dates.');
  else {
    scatter(booked.body, both, { x: 'km', y: 'tkm', label: 'plate', xLabel: 'Distance (km)', yLabel: 'Tracked km', xFmt: (v) => fmt(v), yFmt: (v) => fmt(v), refLine: { slope: 1 }, onClick: openCar });
    const b = sum(both, (r) => r.km), t = sum(both, (r) => r.tkm);
    booked.body.append(el('p', 'cap', esc(`${countOf(both.length, 'car')}: ${fmt(b)} km booked, ${fmt(t)} km tracked. ${t >= b ? `${fmt(t - b)} km were driven with no booking behind them.` : `${fmt(b - t)} km more were booked than the tracker saw.`}`)));
  }

  /* The table waits for the hours between drivers, which are a column of it;
     a refusal or a failure there leaves the column out with its reason. */
  const h = await hoP;
  if (!alive(gen)) return;
  handover(ho.body, h);
  const idle = new Map((h._err ? [] : h.plates || []).map((x) => [x.plate, x.idle_h]));
  for (const r of cars) r.idle_h = idle.get(r.plate) ?? null;
  carTable(tbl, cars, others, { inc, perKmFleet, ch, idleWhy: h._err ? 'the time between drivers did not load' : 'no car changed drivers inside a day in these dates' });
  cleanUp(clean.body, rows, others, roster);
  const byTier = await byTierP;
  if (!alive(gen)) return;
  products(tier.body, byTier);

  absenceBand(absHost, [
    { label: 'Costs of the cars', none: 'On another page', html: true,
      why: `Charging is in the statement above. Driver pay, Salik, lease, insurance and garage work are taken off on <a href="${href('profit-car')}">Profit per car</a>, car by car.` },
    { label: 'Cars that never moved', hl: still > 0, fig: still ? `${fmt(still)} of ${fmt(cars.length)}` : 'None in these dates', why: still ? 'No booking and no journey. The car may be off the road, or its tracker may be dead: the record cannot say which.' : 'Every car took a booking or made a journey.' },
    { label: 'Which distance is right', none: 'Neither alone', why: 'Distance (km) runs from pickup to drop-off. The tracker counts every km the car drove.' },
  ]);
  pageFoot({ colophon: [windowLabel(), `${countOf(cars.length, 'car')} in service`] }, root);
}

/* ── the statement ──────────────────────────────────────────────────────── */
function statementPanel(host, { S, cars, others, paid, inc, ch, splitWhy }) {
  if (splitWhy) { empty(host, splitWhy); return; }
  const np = S.not_placed || { parts: [] };
  const g = (f) => sum(paid, (r) => f(S.rows.find((x) => x.plate === r.plate) || {}));
  const noVin = sum(others, (r) => r.net_revenue);
  const off = S.fleet?.absent_reason || null;
  /* A plate that is in the money and not in the directory (the directory
     lists every plate with any record, so this is nought unless a trip landed
     between the two answers). */
  const known = new Set([...cars, ...others].map((r) => r.plate));
  const missing = sum((S.rows || []).filter((r) => !known.has(r.plate)), (r) => r.net_revenue);
  const c = chargingOn(ch, known, { platform: null });
  /* The table lists the cars in service only, so its charging total is smaller
     by what stands on plates with no VIN: named here, or the two never agree. */
  const offCar = sum((ch?.vehicles || []).filter((v) => others.some((r) => r.plate === v.plate)), (v) => v.cost);
  const offCars = (ch?.vehicles || []).filter((v) => v.cost > 0 && others.some((r) => r.plate === v.plate)).length;
  const onNone = ch?.totals?.cost != null && !c.na ? ch.totals.cost - c.spent : 0;
  /* platform_commission already holds the VAT on it (splitRow). The note added
     vat_on_commission to it again, so on a made-up month the cars' commission
     read AED 17,557.44 beside a fleet's of 17,537.10; and it named neither tips
     nor tolls, so nobody could add the line up to its own figure. */
  host.append(statement([
    { label: `${T.NET_REVENUE} of the cars in service`, ...(off ? { na: off } : { value: money(sum(cars, (r) => r.net_revenue)) }),
      note: off ? '' : `${countOf(paid.length, 'car')}. ${T.GROSS_REVENUE} ${money(g((x) => x.gross_revenue))}, less ${T.PLATFORM_COMMISSION} ${money(Math.abs(g((x) => x.platform_commission)))} with its VAT, plus ${money(g((x) => (x.tips || 0) + (x.tolls || 0)))} of tips and tolls` },
    ...(noVin && !off ? [{ label: 'On plates with no VIN', value: money(noVin), note: 'listed in Register clean-up' }] : []),
    ...(Math.abs(missing) >= 0.01 && !off ? [{ label: 'On plates not on the register', value: money(missing), note: 'a trip names them and no register does' }] : []),
    { label: 'Revenue not linked to a car', ...(off ? { na: off } : { value: money(np.net_revenue) }), note: 'line by line on Revenue per car and driver' },
    { kind: 'sub', label: inc?.investors ? T.NET_REVENUE_ALL : T.NET_REVENUE, ...(S.fleet?.net_revenue == null ? { na: off || 'not measured in these dates' } : { value: money(S.fleet.net_revenue) }), note: 'the same figure as the Income Statement' },
    { label: `Less ${T.CHARGING_COST.toLowerCase()}`, ...(c.na ? { na: c.na } : { value: money(-c.spent), note: `${chargingNote(c)}${offCar >= 0.01 ? `. ${money(offCar)} of it is on ${countOf(offCars, 'plate')} with no VIN, listed in Register clean-up` : ''}${onNone >= 0.01 ? `. ${money(onNone)} more is on no car: see Charging` : ''}` }) },
    ...otherCostLines(inc),
    { kind: 'total', label: `${T.CAR_PROFIT} of the cars`, na: 'not worked out here. Profit per car takes off every cost, car by car' },
  ]));
}

/* ── documents due: car, document, date ─────────────────────────────────── */
function documentsPanel(host, d, cars) {
  if (d._err) { host.append(note(d._err.name === 'WithheldError' ? 'Documents are not shown to your role.' : `The documents could not be read: ${d._err.message}`)); return; }
  const mine = new Set(cars.map((r) => r.plate));
  const list = (d.rows || []).filter((r) => mine.has(r.plate) && (r.expired_undated || (r.days_left != null && Number(r.days_left) < 30)));
  if (!list.length) { empty(host, 'No document of a car in service has expired or expires within 30 days.'); return; }
  foldRows(host, tableFrom(list, [
    { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Document', key: 'doc_type', render: (r) => esc(r.doc_type || 'not named by its source') },
    { label: 'Expires', key: 'expires_at', render: (r) => (r.expires_at ? dateStr(r.expires_at) : absent('its source calls it expired and gives no date')) },
    { label: 'State', key: 'days_left', sortValue: (r) => (r.expired_undated ? -1e6 : Number(r.days_left)),
      render: (r) => (r.expired_undated || Number(r.days_left) < 0 ? pill('Expired', 'bad') : pill(Number(r.days_left) === 0 ? 'Expires today' : `In ${countOf(Number(r.days_left), 'day')}`, 'warn')) },
    { label: 'Driver', key: 'driver_name', render: (r) => (r.driver_name ? entity('driver', r.driver_ext_id, r.driver_name) : absent('no custody row names a driver for this car')) },
  ], { compact: true }), { shown: 8, total: list.length, noun: 'document', key: 'vehicles-docs' });
  host.append(el('p', 'cap', `${countOf(list.length, 'document')} on ${countOf(new Set(list.map((r) => r.plate)).size, 'car')}. <a href="${href('compliance')}">Every document and licence</a>`));
}

/* ── what a kilometre brings in ─────────────────────────────────────────── */
function moneyCharts(host1, host2, paid, perKmFleet, netWhy) {
  const dots = paid.filter((r) => r.booked_km > 0).map((r) => ({ plate: r.plate, km: r.booked_km, money: r.net_revenue }));
  if (!dots.length) { const why = netWhy ? `${T.NET_REVENUE} is not measured for these dates: ${netWhy}.` : 'No car has both revenue and a booked distance in these dates.'; empty(host1, why); empty(host2, why); return; }
  scatter(host1, dots, { x: 'km', y: 'money', label: 'plate', xLabel: 'Distance (km)', yLabel: `${T.NET_REVENUE} (AED)`, yFmt: (v) => money(v), xFmt: (v) => fmt(v),
    ...(perKmFleet != null ? { refLine: { slope: perKmFleet } } : {}), onClick: openCar });
  const per = dots.filter((r) => r.km >= 100).map((r) => ({ plate: r.plate, label: r.plate, n: Math.round(r.money / r.km * 100) / 100 })).sort((a, b) => a.n - b.n);
  if (!per.length) { empty(host2, 'No car with revenue has 100 booked km or more in these dates.'); return; }
  hbars(host2, per.slice(0, 12), { signed: false, color: '--mk-fill', valueFmt: (v) => money(v), onClick: openCar });
  host2.append(el('p', 'cap', esc(`AED per booked km. ${countOf(per.length, 'car')} qualify; the fleet’s rate is ${money(perKmFleet)}.`)));
}

/* ── every car, three views, one value in a cell ────────────────────────── */
let view = 'revenue';
const VIEWS = [['revenue', 'Revenue'], ['use', 'Use'], ['compliance', 'Compliance']];
function carTable(p, cars, others, { perKmFleet, ch, idleWhy }) {
  const bar = el('div', 'toolbar');
  bar.innerHTML = `<input id="vdq" type="search" placeholder="Search by plate, VIN, make, model or driver…">
    <span class="chips" role="group" aria-label="Which columns">${VIEWS.map(([k, l]) => `<button type="button" class="chip" data-v="${k}">${l}</button>`).join('')}</span>
    <span class="cap" id="vdn"></span>`;
  /* The body is emptied on every search, so the bar stands before it; the
     toolbar's own 2px left it touching the table (test/spacing.test.mjs). */
  bar.style.marginBottom = '12px';
  p.panel.insertBefore(bar, p.body);
  const car = { label: 'Car', key: 'plate', render: (r) => `${entity('vehicle', r.plate, r.plate)}<br><span class="dim">${esc(names(r))}</span>` };
  const driver = { label: 'Last driver', key: 'current_driver', sortValue: (r) => (r.current_driver || '').toLowerCase() || null,
    render: (r) => `<span class="wl-name">${custodyAsOf(r.current_driver ? { name: r.current_driver, id: r.current_driver_id, day: r.current_driver_as_of || r.driver_as_of } : null)}</span>` };
  const last = { label: 'Last booking', key: 'last_trip', sortValue: (r) => { const t = r.last_trip || r.last_trip_ever; return t ? Date.parse(t) : null; },
    render: (r) => (r.last_trip || r.last_trip_ever ? dateStr(r.last_trip || r.last_trip_ever) : absent('no booking on this car in the whole record')) };
  const v = (key, why, d = null) => (r) => (r[key] == null ? absent(typeof why === 'function' ? why(r) : why) : d == null ? amt(r[key]) : fmt(r[key], d));
  const chWhy = !ch ? 'the charging record did not load' : ch.why || null;
  const COLS = {
    /* The figure the list is ranked on stands beside the car: fifth, it was off
       the screen at 390 px and the order could not be read. */
    revenue: [car,
      { label: `${T.NET_REVENUE} (AED)`, key: 'net_revenue', num: true, render: v('net_revenue', (r) => r.net_why) },
      driver,
      { label: 'Trips Completed', key: 'trips_done', num: true, render: (r) => fmt(r.trips_done) },
      { label: 'Distance (km)', key: 'booked_km', num: true, render: v('booked_km', 'no trip on this car carries a distance', 0) },
      { label: `${T.GROSS_REVENUE} (AED)`, key: 'gross_revenue', num: true, render: v('gross_revenue', (r) => r.net_why) },
      { label: `${T.NET_PER_KM} (AED)`, key: 'net_per_km', num: true, render: v('net_per_km', (r) => (r.gross_revenue > 0 && r.net_revenue == null ? r.net_why : 'no revenue, or no booked distance')) },
      { label: `${T.CHARGING_COST} (AED)`, key: 'charging', num: true, absent: chWhy || 'no PowerDrive charge was put on any of these cars',
        render: (r) => (r.charging == null ? absent(chWhy || (r.charge ? 'PowerDrive has not said what these charges cost' : 'no PowerDrive charge on this car in these dates; it may charge elsewhere'))
          : `<span title="${esc(`${countOf(r.charge.charges, 'charge')}, ${fmt(r.charge.kwh, 1)} kWh`)}">${amt(r.charging)}</span>`) },
      last],
    use: [car,
      { label: 'Bookings', key: 'trips', num: true, render: (r) => fmt(r.trips) },
      { label: 'Days with a booking', key: 'days', num: true, render: (r) => fmt(r.days || 0) },
      { label: 'Days in use', key: 'days_moved', num: true, render: (r) => (r.days_moved == null ? absent('no tracker on this car')
        : r.cab_days_moved ? `<span title="${fmt(r.cab_days_moved)} of them seen by CABMAN positions">${fmt(r.days_moved)}</span>` : fmt(r.days_moved)) },
      { label: 'Tracker journeys', key: 'telematics_journeys', num: true, render: (r) => fmt(r.telematics_journeys || 0) },
      { label: 'Distance (km)', key: 'km', num: true, render: (r) => fmt(r.km || 0) },
      { label: 'Tracked km', key: 'telematics_km', num: true, render: (r) => (r.telematics_km == null
        ? absent(r.last_fix ? 'this car’s tracker sends positions, not journeys, so it has no tracked distance' : 'no tracker has reported this car') : fmt(r.telematics_km)) },
      { label: 'Tracked over booked', key: '_over', num: true, sortValue: (r) => (r.km > 0 && r.telematics_km != null ? r.telematics_km / r.km : null),
        render: (r) => (r.km > 0 && r.telematics_km != null ? `${fmt((r.telematics_km / r.km - 1) * 100)}%` : absent('needs both distances')) },
      { label: 'Hours idle between drivers', key: 'idle_h', num: true, absent: idleWhy, render: v('idle_h', 'no change of driver inside a day', 1) },
      { label: 'Drivers', key: 'drivers', num: true, render: (r) => (r.drivers == null ? absent('no booking names a driver') : fmt(r.drivers)) }],
    compliance: [car,
      { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? pill(sourceLabel(r.fleet_id), 'plat') : absent('no source names a fleet for this car')) },
      { label: 'First document to expire', key: 'doc_days_left', num: true, sortValue: (r) => (r.doc_expired_undated ? -1e6 : r.doc_days_left),
        render: (r) => (r.doc_expired_undated || (r.doc_days_left != null && r.doc_days_left < 0) ? pill('Expired', 'bad') : r.doc_days_left == null ? absent('no document with an expiry date on file')
          : pill(countOf(r.doc_days_left, 'day'), r.doc_days_left < 30 ? 'warn' : 'ok')) },
      { label: 'Driving alerts', key: 'alerts', num: true, render: (r) => fmt(r.alerts || 0) },
      { label: 'Driving alerts per 100 km', key: 'alerts_per_100km', num: true, sortValue: (r) => alertRateFigure(r).value,
        render: (r) => { const a = alertRateFigure(r); return a.measured ? `<span title="${esc(`${a.title ? `${a.title}. ` : ''}Alerts were collected on ${r.alert_days} of ${r.alert_window_days} days`)}">${a.text}</span>` : absent(a.title); } },
      { label: 'Tracker', key: '_t', sortValue: (r) => ['none', 'silent', 'late', 'live'].indexOf(trackerAge(r)), render: (r) => pill(...TRACKER[trackerAge(r)], r.last_fix ? `${(r.tracker_source || 'tracker').toUpperCase()} last said ${r.device_status || 'nothing'}` : 'no tracker has reported this car') },
      { label: 'Last position', key: 'fix_age_min', num: true, render: (r) => (r.last_fix ? esc(ago(r.fix_age_min)) : absent('no tracker has reported this car')) },
      { label: 'VIN', key: 'vin', render: (r) => `<code title="${esc((r.distinct_vins || 0) > 1 ? 'two providers filed different VINs: see Register clean-up' : `filed by ${(r.vin_channels || []).map(sourceLabel).join(' and ') || 'one provider'}`)}">${esc(r.vin)}</code>` },
      driver],
  };
  let term = '';
  const hay = (r) => [r.plate, r.vin, r.make, r.model, r.current_driver].filter(Boolean).join(' ').toLowerCase();
  const draw = () => {
    bar.querySelectorAll('.chip').forEach((b) => { const on = b.dataset.v === view; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const list = term ? cars.filter((r) => hay(r).includes(term)) : cars;
    const elsewhere = term ? others.filter((r) => hay(r).includes(term)) : [];
    bar.querySelector('#vdn').textContent = term ? `${fmt(list.length)} of ${countOf(cars.length, 'car')}` : countOf(cars.length, 'car');
    p.body.innerHTML = '';
    if (elsewhere.length) {
      p.body.append(el('div', 'note', `${countOf(elsewhere.length, 'plate')} in Register clean-up also ${plural(elsewhere.length, 'matches', 'match')}: ${elsewhere.slice(0, 8).map((r) => entity('vehicle', r.plate, r.plate)).join(', ')}${elsewhere.length > 8 ? ', …' : ''}.`));
    }
    if (!list.length) { p.body.append(note(`No car in service matches “${term}”. All ${fmt(cars.length)} are searched, by plate, VIN, make, model and driver.`)); return; }
    const S1 = (f) => fmt(sum(list, f));
    const withKm = list.filter((r) => r.net_per_km != null);
    /* A car with fares and no measured Net Revenue leaves the list without its total. */
    const off = list.find((r) => r.gross_revenue > 0 && r.net_revenue == null);
    const foot = view === 'revenue' ? { trips_done: S1((r) => r.trips_done), booked_km: S1((r) => r.booked_km), net_revenue: off ? absent(off.net_why) : amt(sum(list, (r) => r.net_revenue)), gross_revenue: amt(sum(list, (r) => r.gross_revenue)),
      net_per_km: off ? absent(off.net_why) : withKm.length ? amt(term ? sum(withKm, (r) => r.net_revenue) / sum(withKm, (r) => r.booked_km) : perKmFleet) : '', charging: list.some((r) => r.charging != null) ? amt(sum(list, (r) => r.charging)) : '' }
      : view === 'use' ? { trips: S1((r) => r.trips), days: S1((r) => r.days), days_moved: S1((r) => r.days_moved), telematics_journeys: S1((r) => r.telematics_journeys), km: S1((r) => r.km), telematics_km: S1((r) => r.telematics_km),
        idle_h: list.some((r) => r.idle_h != null) ? fmt(sum(list, (r) => r.idle_h), 1) : '' }
        : { alerts: S1((r) => r.alerts) };
    foldRows(p.body, tableFrom(list, COLS[view], { sortable: true, sortId: `vdir-${view}`,
      defaultSort: { key: view === 'revenue' ? 'net_revenue' : view === 'use' ? 'trips' : 'doc_days_left', dir: view === 'compliance' ? 'asc' : 'desc' },
      foot: { label: term ? `${countOf(list.length, 'car')} shown` : `All ${countOf(list.length, 'car')}`, ...foot }, onRow: openCar }),
    { shown: 12, total: list.length, noun: 'car', key: 'vehicles-dir' });
  };
  bar.querySelectorAll('.chip').forEach((b) => { b.onclick = () => { view = b.dataset.v; draw(); }; });
  bar.querySelector('#vdq').oninput = (e) => { term = e.target.value.trim().toLowerCase(); draw(); };
  draw();
}

/* ── the hours between drivers ──────────────────────────────────────────── */
function handover(host, h) {
  host.innerHTML = '';
  for (const r of h.plates || []) { r._out = r.driver_refs?.[0]?.name || null; r._in = r.driver_refs?.[1]?.name || null; }
  if (h._err) { host.append(note(h._err.name === 'WithheldError' ? 'The time between drivers is not shown to your role.' : `The time between drivers could not be read: ${h._err.message}`, 'warn')); return; }
  const t = h.totals || {}, rows = h.plates || [];
  const hrs = (v, d = 1) => (v == null ? '—' : `${fmt(v, d)} h`);
  if (!t.handovers) empty(host, 'No car changed drivers inside a day in these dates.');
  else {
    host.append(el('p', 'cap', `<b>${countOf(t.handovers, 'changeover')}</b> on ${countOf(t.plates, 'car')} left cars standing for <b>${hrs(t.handover_h, 0)}</b>, which is ${fmt(t.handover_days, 1)} car-days. `
      + `The middle one took ${hrs(t.median_h)}${t.p90_h != null ? `, and one in ten took more than ${hrs(t.p90_h)}` : ''}.`
      + (t.recoverable_h ? ` If every changeover took ${hrs(t.quick_h)}, as the quickest quarter do, <b>${hrs(t.recoverable_h, 0)}</b> would come back.` : '')));
    foldRows(host, tableFrom(rows, [
      { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Changeovers', key: 'handovers', num: true, render: (r) => fmt(r.handovers) },
      { label: 'Hours idle', key: 'idle_h', num: true, render: (r) => fmt(r.idle_h, 1) },
      { label: 'Middle gap (h)', key: 'median_h', num: true, render: (r) => fmt(r.median_h, 1) },
      { label: 'Longest gap (h)', key: 'worst_h', num: true, render: (r) => fmt(r.worst_h, 1) },
      { label: 'Longest gap started', key: 'worst_at', render: (r) => dtStr(r.worst_at) },
      /* Shortening a changeover is a conversation with two people: each has a
         column of his own. */
      { label: 'Driver before', key: '_out', absent: 'no custody row behind these gaps names a driver', render: (r) => { const d = r.driver_refs?.[0]; return d ? entity('driver', d.id, d.name) : ''; } },
      { label: 'Driver after', key: '_in', absent: 'no custody row behind these gaps names a driver', render: (r) => { const d = r.driver_refs?.[1]; return d ? entity('driver', d.id, d.name) : ''; } },
    ], { compact: true, sortable: true, sortId: 'ho', foot: { handovers: fmt(t.handovers), idle_h: fmt(t.handover_h, 1), median_h: fmt(t.median_h, 1) } }),
    { shown: 8, total: rows.length, noun: 'car', key: 'vehicles-handover' });
  }
  host.append(note('A changeover is counted between one driver’s whole day on the car and the next driver’s. Two drivers who swap inside one day leave no gap here, so the real total can be higher.'));
  if (t.parked) host.append(note(`${countOf(t.parked, 'gap')} of a day or more, ${fmt(t.parked_days, 1)} car-days, ${plural(t.parked, 'is', 'are')} not in these figures: the car was off the road, not changing hands.`));
  if (t.still_out) {
    const named = (h.still_out || []).slice(0, 6).map((r) => `${entity('vehicle', r.plate, r.plate)} (${countOf(Math.round(r.days), 'day')})`).join(', ');
    host.append(el('div', 'note', `${esc(countOf(t.still_out, 'car'))} ${plural(t.still_out, 'has', 'have')} had no booking for a day or more since the last driver, ${esc(fmt(t.still_out_days, 1))} car-days so far, and ${plural(t.still_out, 'is', 'are')} not in these figures: ${named}${t.still_out > 6 ? `, and ${fmt(t.still_out - 6)} more` : ''}.`));
  }
  if (t.custody_rows && t.timed_rows < t.custody_rows) {
    host.append(note(`${fmt(t.custody_rows - t.timed_rows)} of ${fmt(t.custody_rows)} driver-days end at a trip with no drop-off time. There the gap is counted from the pickup, so it reads one trip too long.`, 'warn'));
  }
}

/* ── which cars take which Uber product ─────────────────────────────────── */
function products(host, byTier) {
  host.innerHTML = '';
  if (hides('BK')) { empty(host, 'No trips to show.'); return; }
  if (!byTier.length) { host.append(note('No trip in these dates names a product. Uber names one on each trip.')); return; }
  const count = (p) => sum(byTier.filter((x) => x.product === p), (x) => x.trips);
  const tiers = [...new Set(byTier.map((r) => r.product))].sort((a, b) => count(b) - count(a)).slice(0, 6);
  const by = new Map();
  for (const r of byTier) {
    const cur = by.get(r.plate) || { plate: r.plate, total: 0 };
    cur[r.product] = r.trips; cur.total += r.trips;
    if (!cur.driver_refs) { cur.driver_refs = r.driver_refs; cur.driver_n = r.driver_n; }
    by.set(r.plate, cur);
  }
  const plates = [...by.values()].sort((a, b) => b.total - a.total);
  const shown = plates.slice(0, 30);
  /* The share is over every car, not the thirty on the table. */
  const premium = tiers.find((t) => /black|lux|premier|comfort/i.test(t));
  if (premium) {
    const take = plates.filter((r) => r[premium]).sort((a, b) => b[premium] - a[premium]);
    const all = sum(take, (r) => r[premium]);
    host.append(el('p', 'cap', esc(`${countOf(take.length, 'car')} took ${tierLabel(premium)} trips. The top two carried ${fmt(sum(take.slice(0, 2), (r) => r[premium]) / all * 100)}% of them.`)));
  }
  foldRows(host, tableFrom(shown, [
    { label: 'Car', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Drivers', key: 'driver_refs', render: (r) => custody(r) + (r.driver_n > (r.driver_refs || []).length ? ` <span class="dim">+${fmt(r.driver_n - (r.driver_refs || []).length)}</span>` : '') },
    ...tiers.map((t) => ({ label: tierLabel(t), key: t, num: true, absent: `no car in this table took a ${tierLabel(t)} trip in these dates; another car did`,
      render: (r) => (r[t] ? `<span title="${Math.round(r[t] / r.total * 100)}% of this car’s trips">${fmt(r[t])}</span>` : '—') })),
    { label: 'Total', key: 'total', num: true, render: (r) => fmt(r.total) },
  ], { sortable: true, sortId: 'vtier', defaultSort: { key: 'total', dir: 'desc' },
    foot: { label: `All ${countOf(plates.length, 'car')}`, ...Object.fromEntries(tiers.map((t) => [t, fmt(count(t))])), total: fmt(sum(plates, (r) => r.total)) } }),
  { shown: 12, total: shown.length, noun: 'car', key: 'vehicles-tier' });
  if (plates.length > shown.length) host.append(el('p', 'cap', `Top ${fmt(shown.length)} of ${fmt(plates.length)} cars. The total row counts all of them.`));
}

/* ── the plates that are not counted as cars, and those to check ────────── */
function cleanUp(host, rows, others, roster) {
  const retired = others.filter((r) => r.set_aside);
  const noVin = others.filter((r) => !r.set_aside);
  const twoVins = rows.filter((r) => (r.distinct_vins || 0) > 1);
  const agreed = rows.filter((r) => (r.vin_channels || []).length > 1 && r.distinct_vins === 1).length;
  const links = (list) => list.map((r) => entity('vehicle', r.plate, r.plate)).join(', ');
  const LINES = [
    [retired, 'Retired plates (not counted)', `${roster?.why ? `${roster.why[0].toUpperCase()}${roster.why.slice(1)}` : 'The tracker has stopped listing them'}, and nothing else holds a record of them. Nothing to do unless one is still a car.`],
    [noVin, 'Plates with no VIN (not counted)', 'No provider filed a VIN, so nobody can say whether it is a car already counted under another plate. Add the VIN on a platform, or ask for the plate to be removed.'],
    [twoVins, 'Two providers disagree on the VIN', 'Either the plate moved between two cars or one provider is wrong. The car is counted once. Check the VIN on the car and correct the provider that is wrong.'],
  ];
  if (LINES.every(([l]) => !l.length)) host.append(el('p', 'cap', 'Nothing to clean up: every plate has one VIN.'));
  for (const [list, title, what] of LINES) {
    if (!list.length) continue;
    const d = el('details', 'fold');
    d.innerHTML = `<summary>${esc(title)}: <b class="num">${fmt(list.length)}</b></summary><p class="cap">${esc(what)}</p>`;
    d.append(el('p', 'veh-plates', links(list)));
    if (list === noVin) {
      const worked = list.filter((r) => r.trips || r.net_revenue);
      if (worked.length) d.append(el('p', 'cap', esc(`${countOf(worked.length, 'of them', 'of them')} took ${countOf(sum(worked, (r) => r.trips), 'booking')} and brought in ${money(sum(worked, (r) => r.net_revenue))}.`)));
    }
    host.append(d);
  }
  host.append(el('p', 'cap', esc(`${countOf(rows.length, 'plate')} on the register: ${fmt(rows.length - others.length)} cars in service, ${fmt(others.length)} not counted. On ${fmt(agreed)} of the cars two providers filed the same VIN.`)));
}
