/* Revenue per car and driver (#unit).
   ──────────────────────────────────────────────────────────────────────────
     #unit            what a car earns on a day it works, which cars and
                      people bring it in, and which bring in nothing
     #unit/assets     every car, sortable, with a rate on every row
     #unit/drivers    every driver, the same way

   ONE FIGURE (docs/MASTER-PLAN.md stage 2). Until 2026-12-25 this page added
   Uber's weekly payout (after its fee) to Bolt's, Yango's and the hotel's
   fares (before theirs) and called the sum "Net earnings". It was neither
   Gross nor Net Revenue, and it matched no finance page: AED 910,416.26 here,
   AED 1,063,226.48 and AED 1,031,946.29 on two others over the same thirty
   days. The ledgers now answer in Net Revenue (api/net_ledgers.js): every
   dirham is the fleet's own Net Revenue, placed on the trip it came from, and
   the cars plus "Revenue not linked to a car" ARE the Income Statement's
   figure. The page prints that sum, so it can be checked on the spot.

   PER CAR-DAY divides by the days that car had a fare, never the calendar;
   its idle days are their own number beside it. PER KM is the same basis on
   every platform now, so two platforms can be compared.

   WHAT IT DOES NOT HOLD. Charging is held per car and is joined here. Lease,
   insurance and garage work are on Vehicle costs and Profit per car, car by
   car: the line says so, and the profit figure is there and not here. */

import { areaChart, hbars, scatter, barChart, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, tabBar, note, pill, entity, statement,
  dayStr, money, pct, sourceLabel, sourceToken, countOf, plural, verdict, chanChip,
  alertRateFigure, glance, secHead, absenceBand, pageFoot, highlight } from './ui.js';
import { T, OPS } from './terms.js';
import { chargingOn, otherCostLines, chargingNote, carCostsElsewhere } from './carcosts.js';
import { q, href, state, currentGen, alive, windowLabel } from './data.js';
/* In pagemeta.js: the header names the tab before this module has loaded. */
import { UNIT_TABS } from './pagemeta.js';
import { hides } from './access.js';

/* A row's band is read from money; a role that is not shown that money gets
   the band withheld too, and the cell says so. */
const WITHHELD_CELL = '<span class="dim" title="Not shown to your role">—</span>';
/* The counts of cars in service (net_ledgers.js), and the plates outside them that earned. */
const fleetOf = (t) => t.in_service || { ...t, others: 0, others_earning: 0, idle_days_unpriced: (t.idle_vehicle_days || 0) - (t.idle_days_priced || 0) };
const alsoEarned = (c) => (c.others_earning ? ` · ${countOf(c.others_earning, 'plate')} with no VIN earned too` : '');
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/* Status, not identity: each carries its word as well as its colour. */
const BAND = {
  earning: { label: 'Earned', tone: 'ok' },
  moved_unpaid: { label: 'Moved, no revenue', tone: 'bad' },
  still: { label: 'Never moved', tone: 'warn' },
};
const PBAND = {
  earning: { label: 'Earned', tone: 'ok' },
  drove_unpaid: { label: 'Drove, no fare', tone: 'bad' },
  idle: { label: 'No completed trip', tone: 'warn' },
};
const absent = (why) => `<span class="ent-off" title="${esc(why)}">—</span>`;
/* Under a heading that already says AED. */
const amt = (v) => money(v).replace('AED ', '');
const carCell = (r) => entity('vehicle', r.plate, r.plate);
const carDriver = (r) => (r.current_driver_id ? entity('driver', r.current_driver_id, r.current_driver)
  : absent('no custody row names a driver for this car'));
const bandCell = (B) => (r) => (B[r.band] ? pill(B[r.band].label, B[r.band].tone) : WITHHELD_CELL);
/* The first document to run out, whichever it is. The audit asked for
   "Registration": the record is the soonest of every document held (licence,
   insurance, permit), so the page says documents. */
const docCell = (r) => (r.doc_days_left == null ? absent('no document with an expiry date on file')
  : pill(r.doc_days_left < 0 ? 'Expired' : r.doc_days_left === 0 ? 'Expires today' : `Expires in ${countOf(r.doc_days_left, 'day')}`,
    r.doc_days_left < 0 ? 'bad' : r.doc_days_left < 30 ? 'warn' : 'ok'));

/* The same under a heading that already says "valid for". */
const docLeft = (r) => (r.doc_days_left == null ? absent('no document with an expiry date on file')
  : pill(r.doc_days_left < 0 ? 'Expired' : countOf(r.doc_days_left, 'day'), r.doc_days_left < 0 ? 'bad' : r.doc_days_left < 30 ? 'warn' : 'ok', 'until the first of its documents runs out'));

/* A ledger table: sortable by any column, absences last, a click opens the row. */
function ledger(host, rows, cols, { initial, dir = 'desc', onRow, foot = null } = {}) {
  let key = initial || cols.find((c) => c.num)?.key;
  let down = dir === 'desc';
  const draw = () => {
    host.innerHTML = '';
    const col = cols.find((c) => c.key === key);
    const sorted = [...rows];
    if (col) {
      const val = (r) => (col.sortVal ? col.sortVal(r) : r[col.key]);
      sorted.sort((a, b) => {
        const x = val(a), y = val(b);
        const xn = x == null || x === '', yn = y == null || y === '';
        if (xn && yn) return 0;
        if (xn) return 1;                       // absence sinks, either direction
        if (yn) return -1;
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
        return down ? -c : c;
      });
    }
    const t = tableFrom(sorted, cols.map((c) => ({ ...c, label: c.key === key ? `${c.label} ${down ? '▾' : '▴'}` : c.label })), { foot });
    t.querySelectorAll('thead th').forEach((th) => {
      const c = cols.find((x) => x.key === th.dataset.key);
      if (!c || c.nosort) return;
      th.style.cursor = 'pointer';
      th.title = `Sort by ${c.label}`;
      th.onclick = () => { if (key === c.key) down = !down; else { key = c.key; down = true; } draw(); };
    });
    if (onRow) {
      t.querySelectorAll('tbody tr').forEach((tr, i) => {
        tr.style.cursor = 'pointer';
        tr.onclick = (ev) => { if (ev.target.tagName !== 'A') onRow(sorted[i]); };
      });
    }
    host.append(t);
  };
  draw();
}

export async function renderEconomics(root) {
  const tab = UNIT_TABS.some((t) => t.id === state.param) ? state.param : 'overview';
  root.innerHTML = '';
  root.append(tabBar(UNIT_TABS, tab, (id) => href('unit', id === 'overview' ? null : id)));
  const host = el('div', 'stack'); root.append(host);
  if (tab === 'assets') return assetsTab(host);
  if (tab === 'drivers') return driversTab(host);
  return overviewTab(host);
}

/* Trips whose fare never reached us: in the counts, in no figure. Said once,
   and only when there are some. */
function noFareNote(host, t) {
  if (!t.no_fare_trips) return;
  host.append(note(`${countOf(t.no_fare_trips, 'completed trip')} ${plural(t.no_fare_trips, 'carries', 'carry')} no fare from the platform. `
    + 'They are in the trip counts and their money is in no figure here.', 'warn'));
}
/* An axis of a bar or area chart, named in words above and below it. */
const axes = (host, y, x) => {
  host.prepend(el('p', 'cap ax-t', esc(y)));
  const b = el('p', 'cap ax-t', esc(x));
  b.style.textAlign = 'center';
  host.append(b);
};
/* The panel's own line under its title: the one place the reading of a chart
   is always on screen (a caption under the chart folds into a note). */
const say = (p, text) => { const c = p.panel.querySelector('p.cap'); if (c) c.textContent = text; };
/* Equal bands across the range, so the crowded part of the spread is seen. */
const histogram = (vals, step) => {
  const v = vals.filter((x) => x != null && Number.isFinite(Number(x))).map(Number);
  if (!v.length) return [];
  const low = Math.min(0, Math.floor(Math.min(...v) / step) * step);
  const top = Math.max(low + step, Math.ceil(Math.max(...v) / step) * step);
  const out = [];
  for (let lo = low; lo < top; lo += step) {
    out.push({ band: `${fmt(lo)}–${fmt(lo + step)}`, lo, hi: lo + step, n: v.filter((x) => x >= lo && (x < lo + step || (lo + step >= top && x <= top))).length });
  }
  return out;
};
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const insuredIdle = (r) => r.band !== 'earning' && r.band != null && r.doc_days_left != null && r.doc_days_left >= 0;

/* A platform whose commission is not measured leaves the fleet with no Net
   Revenue for these dates, and so with no total, no rate and no ranking. The
   page said "A car brings in AED 0.00 on a day it earns" and "No car had a
   paid trip in these dates" over 1,433 trips, because a sum over nothing is
   nought. Every place now gives the one true reason, from the server. */
const netWhy = (t, otherwise) => (t.money_absent_reason ? `${T.NET_REVENUE} is not measured for these dates: ${t.money_absent_reason}` : otherwise);
const unmeasured = (r) => r.gross_revenue > 0 && r.money == null;
const rowWhy = (otherwise) => (r) => (unmeasured(r) ? r.money_absent_reason : otherwise);

/* What each part of the "not linked" line is, in the statement's own words. */
const PART = { no_car: 'trips with no car named', no_car_that_day: 'tips and tolls with no car that day', no_driver: 'trips with no driver named', no_driver_line: 'tips and tolls with no driver',
  gross: 'fares', fee: 'commission', vat: 'VAT on the commission', tips: 'tips', tolls: 'tolls', refunds: 'refunds and expenses', rounding: 'rounding' };
/* ── how the cars add up to the fleet ───────────────────────────────────── */
function addsUp(host, t, inc) {
  const np = t.not_placed || { parts: [] };
  const all = inc?.investors ? T.NET_REVENUE_ALL : T.NET_REVENUE;
  if (t.fleet_net_revenue == null) return empty(host, `${T.NET_REVENUE} is not measured for these dates: ${t.fleet_net_revenue_absent_reason || 'no reason was given'}.`);
  host.append(statement([
    { label: `${T.NET_REVENUE} attributed to cars`, value: money(t.money), note: `${countOf(t.earning, 'car')} with a paid trip` },
    { label: 'Revenue not linked to a car', value: money(np.net_revenue), note: np.parts.length ? 'made of the lines below' : '' },
    ...np.parts.map((x) => ({ kind: 'of', label: `${x.platform ? `${sourceLabel(x.platform)}: ` : ''}${PART[x.line] || x.line}`, value: money(x.amount), note: x.why })),
    { kind: 'total', label: all, value: money(t.fleet_net_revenue), note: 'the same figure as the Income Statement and Where the money is' },
    ...(inc?.investors ? [
      { label: T.INVESTOR_REVENUE, value: inc.investors.net_revenue == null ? null : money(-inc.investors.net_revenue), na: inc.investors.net_revenue == null ? inc.net_revenue_absent_reason : null, note: 'they keep it' },
      { kind: 'total', label: T.NET_REVENUE, value: money(inc.net_revenue), na: inc.net_revenue == null ? inc.net_revenue_absent_reason : null, note: 'the company’s, as on the Income Statement' }] : []),
  ]));
  return null;
}
/* ── the same day, less what running the car costs ─────────────────────── */
function perCarDay(host, A, inc, ch) {
  const t = A.totals, days = t.earning_vehicle_days;
  const own = new Set(A.rows.filter((r) => !r.not_on_this_fleet).map((r) => r.plate));
  const c = chargingOn(ch, own);
  const charging = c.na ? { na: c.na } : !days ? { na: 'no car earned in these dates, so there is no day to spread it on' }
    : { value: money(-c.spent / days), note: `${chargingNote(c)}, over the same ${countOf(days, 'day')}. Charges on no car are on the Charging page` };
  host.append(statement([
    { label: 'Net Revenue per Car-Day', ...(t.aed_per_earning_day == null ? { na: netWhy(t, 'no car had a paid trip in these dates') } : { value: money(t.aed_per_earning_day), note: `${T.NET_REVENUE}, over ${countOf(days, 'day')} a car earned` }) },
    { label: `Less ${T.CHARGING_COST.toLowerCase()}`, ...charging },
    ...otherCostLines(inc, days),
    { kind: 'total', label: `${T.CAR_PROFIT} per Car-Day`, na: 'not worked out here. Profit per car takes off every cost, car by car' },
  ]));
}

/* ── how few cars bring it in ───────────────────────────────────────────── */
function drawConcentration(conc, A) {
  const t = A.totals;
  if (t.money_absent_reason) return empty(conc.body, `${netWhy(t)}.`);
  const ranked = A.rows.filter((r) => (r.money ?? 0) > 0);
  if (!ranked.length) return empty(conc.body, 'No car had a paid trip in these dates.');
  const all = ranked.reduce((a, r) => a + Number(r.money), 0);
  let run = 0;
  const curve = ranked.map((r, i) => {
    run += Number(r.money) || 0;
    return { label: String(i + 1), share: Math.round((run / all) * 1000) / 10, plate: r.plate };
  });
  const top = Math.min(20, curve.length);
  const half = curve.findIndex((c) => c.share >= 50) + 1;
  const eighty = curve.findIndex((c) => c.share >= 80) + 1;
  areaChart(conc.body, curve, { x: 'label', y: 'share', max: 100, valueFmt: (v) => `${fmt(v, 1)}%`,
    onClick: (d) => { location.hash = href('vehicle', d.plate); } });
  axes(conc.body, `Share of ${T.NET_REVENUE}, running total`, 'Cars, highest revenue first');
  say(conc, `The top ${fmt(top)} ${plural(top, 'car brings', 'cars bring')} in ${pct(curve[top - 1].share, 1)} of the ${T.NET_REVENUE} on cars.`);
  conc.body.append(el('p', 'cap', `Half of it comes from ${fmt(half)} and 80% from ${fmt(eighty)}, of ${countOf(ranked.length, 'car')} that earned. The ${fmt(A.rows.length - ranked.length)} other plates on record brought in nothing and are not on the curve. `
    + 'Click a point to open that car.'));
  return null;
}

/* ── per km, by platform: one basis on every row ────────────────────────── */
function drawYields(chan, A) {
  const t = A.totals, rows = A.by_platform || [];
  const known = rows.filter((p) => p.aed_per_km != null);
  if (!rows.length) return empty(chan.body, 'No platform has a trip on a car in these dates.');
  if (known.length) {
    hbars(chan.body, known.map((p) => ({ ...p, label: sourceLabel(p.platform), n: p.aed_per_km })),
      { colorFor: (d) => sourceToken(d.platform), color: '--b500', valueFmt: (v) => money(v), onClick: () => { location.hash = href('revenue'); } });
  }
  chan.body.append(tableFrom(rows.map((r) => ({ ...r })), [
    { label: 'Platform', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) },
    { label: `${T.NET_REVENUE} (AED)`, key: 'net_revenue', num: true, render: (r) => (r.net_revenue == null ? absent(r.absent_reason || 'not measured') : amt(r.net_revenue)) },
    { label: 'Distance (km)', key: 'km', num: true, render: (r) => fmt(r.km) },
    { label: `${T.NET_PER_KM} (AED)`, key: 'aed_per_km', num: true, render: (r) => (r.aed_per_km == null ? absent(r.absent_reason || 'no trip carries a distance') : amt(r.aed_per_km)) },
  ], { compact: true, foot: { net_revenue: t.money == null ? absent(netWhy(t)) : amt(t.money), km: fmt(t.km), aed_per_km: t.aed_per_km == null ? '' : amt(t.aed_per_km) } }));
  return null;
}

/* ── best and worst, over a floor of days ───────────────────────────────── */
function rankCars({ best, worst, pbest, pworst }, A) {
  /* The figure a list is ranked on stands beside the name. It was the fourth
     or fifth column, so at 390 px every one of the four lists showed a cut-off
     "50" of it and its order could not be read. */
  const cols = [
    { label: 'Car', key: 'plate', render: carCell },
    { label: 'Driver', key: 'current_driver', render: (r) => (r.current_driver_id ? entity('driver', r.current_driver_id, r.current_driver) : carDriver(r)) },
    { label: `${T.NET_PER_CAR_DAY} (AED)`, key: 'aed_per_earning_day', num: true, render: (r) => amt(r.aed_per_earning_day) },
    { label: `${T.NET_REVENUE} (AED)`, key: 'money', num: true, render: (r) => amt(r.money) },
    { label: 'Days', key: 'days_earning', num: true, render: (r) => fmt(r.days_earning) },
    { label: `${T.NET_PER_KM} (AED)`, key: 'aed_per_km', num: true, render: (r) => (r.aed_per_km == null ? absent('no trip on this car carries a distance') : amt(r.aed_per_km)) },
  ];
  const days = A.window_days || 30;
  const gate = Math.max(1, Math.min(10, Math.ceil(days / 3)));
  const nDays = (n, noun) => `${n === 1 ? 'one' : n} ${noun}${n === 1 ? '' : 's'}`;
  const short = gate < 10 ? ` These dates are only ${nDays(days, 'day')}, so the usual ten would rank nobody.` : '';
  say(best, `Cars with at least ${nDays(gate, 'earning day')}, so one good fare does not lead the list.${short}`);
  say(worst, `The same cars from the bottom: ${nDays(gate, 'earning day')} or more, and the least for each.`);
  say(pbest, `Drivers with at least ${nDays(gate, 'day')} driven.${short}`);
  say(pworst, `At least ${nDays(gate, 'day')} driven. They worked the days; the revenue per day is what is low.`);
  const rated = A.rows.filter((r) => r.days_earning >= gate && r.aed_per_earning_day != null)
    .sort((a, b) => b.aed_per_earning_day - a.aed_per_earning_day);
  const open = (r) => { location.hash = href('vehicle', r.plate); };
  if (!rated.length || A.totals.money_absent_reason) {
    const why = netWhy(A.totals, `No car has ${nDays(gate, 'earning day')} in these ${nDays(days, 'day')}`);
    empty(best.body, why); empty(worst.body, why);
  } else {
    ledger(best.body, rated.slice(0, 10), cols, { initial: 'aed_per_earning_day', onRow: open });
    ledger(worst.body, rated.slice(-10).reverse(), cols, { initial: 'aed_per_earning_day', dir: 'asc', onRow: open });
  }
  return { gate, days, nDays, open };
}
function rankPeople({ pbest, pworst }, D, { gate, days, nDays }) {
  const dt = D.totals;
  /* Six short columns: the list fits its half of the page without scrolling
     sideways. Trips a day and revenue per trip are on Every driver. */
  const cols = [
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
    { label: `${T.NET_PER_DAY} (AED)`, key: 'aed_per_day_worked', num: true, render: (r) => amt(r.aed_per_day_worked) },
    { label: `${T.NET_REVENUE} (AED)`, key: 'money', num: true, render: (r) => amt(r.money) },
    { label: 'Days', key: 'days_worked', num: true, render: (r) => fmt(r.days_worked) },
    { label: 'Online Hours', key: 'measured_hours_online', num: true, render: (r) => (r.measured_hours_online == null ? absent('no online hours measured for this driver in these dates') : fmt(r.measured_hours_online)) },
    { label: `${T.NET_PER_HOUR} (AED)`, key: 'aed_per_measured_hour', num: true,
      absent: (+dt.people_with_availability || 0) > 0
        ? `none of the drivers on this list has measured online hours — they are measured for ${fmt(dt.people_with_availability)} of ${fmt(dt.people)} drivers in these dates`
        : 'online hours were not collected for anyone in these dates — Uber serves the last 31 days and nothing older',
      render: (r) => (r.aed_per_measured_hour == null ? absent('no online hours measured for this driver in these dates') : amt(r.aed_per_measured_hour)) },
  ];
  const rated = D.rows.filter((r) => r.days_worked >= gate && r.aed_per_day_worked != null)
    .sort((a, b) => b.aed_per_day_worked - a.aed_per_day_worked);
  const open = (r) => { location.hash = href('driver', r.driver_ext_id); };
  if (!rated.length || dt.money_absent_reason) {
    const why = netWhy(dt, `Nobody has ${nDays(gate, 'day')} driven and a paid trip in these ${nDays(days, 'day')}`);
    empty(pbest.body, why); empty(pworst.body, why);
    return;
  }
  ledger(pbest.body, rated.slice(0, 10), cols, { initial: 'aed_per_day_worked', onRow: open });
  ledger(pworst.body, rated.slice(-10).reverse(), cols, { initial: 'aed_per_day_worked', dir: 'asc', onRow: open });
  if (dt.drove_unpaid) {
    pworst.body.append(el('p', 'cap', `${countOf(dt.drove_unpaid, 'more driver')} completed trips with no fare on any of them, and ${plural(dt.drove_unpaid, 'is', 'are')} on neither list. See Every driver.`));
  }
}

/* ── insured, and earning nothing ───────────────────────────────────────── */
function deadList(dead, A, open) {
  const idle = A.rows.filter(insuredIdle).sort((a, b) => (a.doc_days_left ?? 0) - (b.doc_days_left ?? 0));
  dead.body.innerHTML = '';
  if (!idle.length) return empty(dead.body, 'Every car whose documents are in date had a paid trip in these dates.');
  ledger(dead.body, idle, [
    { label: 'Car', key: 'plate', render: carCell },
    { label: 'Make and model', key: 'model', nosort: true, render: (r) => esc([r.year, r.make, r.model].filter(Boolean).join(' ') || '—') },
    { label: 'Driver', key: 'current_driver',
      render: (r) => (r.current_driver_id ? `${entity('driver', r.current_driver_id, r.current_driver)}<span class="dim"> since ${esc(dayStr(r.driver_as_of))}</span>` : carDriver(r)) },
    { label: 'Days not moved', key: 'idle_days', num: true, render: (r) => fmt(r.idle_days) },
    { label: 'Bookings', key: 'bookings', num: true, render: (r) => fmt(r.bookings) },
    { label: 'Tracker journeys', key: 'telematics_journeys', num: true, render: (r) => (r.telematics_journeys ? `<b>${fmt(r.telematics_journeys)}</b>` : fmt(0)) },
    { label: 'Last booking', key: 'last_booking_ever',
      sortVal: (r) => (r.last_booking_ever ? Date.parse(r.last_booking_ever) : null),
      absent: 'no car on this list has ever taken a booking on any platform',
      render: (r) => {
        if (r.last_trip) return dayStr(r.last_trip);
        if (!r.last_booking_ever) return absent('no booking on this car in the whole record we hold');
        return `${dayStr(r.last_booking_ever)}<span class="dim" title="before these dates — ${fmt(r.bookings_ever)} bookings on this car in the whole record"> ${countOf(r.days_since_last_booking, 'day')} ago</span>`;
      } },
    { label: 'First document to expire', key: 'doc_days_left', num: true, render: docCell },
    { label: 'State', key: 'band', render: bandCell(BAND) },
  ], { initial: 'idle_days', onRow: open });
  const never = idle.filter((r) => !r.last_booking_ever && !r.last_trip).length;
  dead.body.append(el('p', 'cap', `${countOf(idle.length, 'car')}. ${never ? `${fmt(never)} ${plural(never, 'has', 'have')} never taken a booking on any platform. ` : ''}`
    + 'Tracker journeys are drives the car’s own tracker recorded, booked or not: a car with journeys and no booking was driven and nothing paid for it.'));
  return null;
}

/* ── where each car was last seen, by whether it earned: folded away ────── */
const PIN = (band) => (band === 'earning'
  ? { radius: 5, color: css('--paper'), weight: 2, fillColor: css('--ink'), fillOpacity: 1 }
  : band === 'moved_unpaid'
    ? { radius: 7, color: css('--paper'), weight: 2, fillColor: css('--sem-neg'), fillOpacity: 1 }
    : { radius: 6, color: css('--abs-outline'), weight: 1.5, fill: false });
const SW = { earning: ['sw ak-sw-round', 'background:var(--ink)'], moved_unpaid: ['sw ak-sw-round', 'background:var(--sem-neg)'], still: ['sw ak-sw-round ak-sw-out', ''] };
async function assetMap(host, rows) {
  host.innerHTML = '';
  const pts = rows.map((r) => {
    const lat = num(r.lat), lng = num(r.lng);
    return lat == null || lng == null ? null : { ...r, lat, lng };
  }).filter(Boolean);
  if (!pts.length) return empty(host, 'No car on this list has a position on record.');
  const node = el('div');
  node.style.height = '460px'; node.style.width = '100%';
  host.append(node);
  const { makeMap, fitTo } = await import('./map.js');
  const map = await makeMap(node);
  const layer = L.layerGroup().addTo(map);
  for (const r of pts) {
    const b = BAND[r.band] || BAND.still;
    const m = L.circleMarker([r.lat, r.lng], PIN(r.band)).addTo(layer);
    m.bindTooltip(`<b>${esc(r.plate)}</b> — ${esc(b.label)}<br>`
      + `${unmeasured(r) ? `${T.NET_REVENUE} not measured: ${esc(r.money_absent_reason)}` : r.money ? `${money(r.money)} over ${countOf(r.days_earning, 'earning day')}` : `${countOf(r.idle_days, 'day')} not moved, no revenue`}<br>`
      + `${r.current_driver ? esc(r.current_driver) : 'nobody on record'}`
      + `<br><span class="dim">last position ${esc(dayStr(r.last_fix))}${r.stale ? ' — the tracker has gone quiet' : ''}</span>`, { direction: 'top' });
    m.on('click', () => { location.hash = href('vehicle', r.plate); });
  }
  fitTo(map, pts.map((r) => [r.lat, r.lng]), { maxZoom: 13 });
  const counts = {};
  pts.forEach((r) => { counts[r.band] = (counts[r.band] || 0) + 1; });
  const leg = el('div', 'legend');
  leg.innerHTML = Object.entries(BAND).map(([k, b]) => `<span><i class="${SW[k][0]}" style="${SW[k][1]}"></i>${esc(b.label)} · <b class="num">${fmt(counts[k] || 0)}</b></span>`).join('');
  host.append(leg);
  const missing = rows.length - pts.length;
  if (missing > 0) host.append(el('p', 'cap', `${fmt(missing)} of ${fmt(rows.length)} have no position on record and are not drawn.`));
  return null;
}

/* ── the page ───────────────────────────────────────────────────────────── */
async function overviewTab(root) {
  const gen = currentGen();
  const band = el('section', 'cband');
  const vuHost = el('div'), covHost = el('div'), tiles = el('div');
  band.append(secHead('00', 'At a glance', windowLabel()), vuHost, covHost, tiles);
  root.append(band);
  loading(tiles);
  const pair = (cls, ...ps) => { const g = el('div', `grid ${cls}`); root.append(g); g.append(...ps.map((p) => p.panel)); };
  const sums = panel('From the cars to the fleet’s Net Revenue', 'Every dirham of the fleet’s figure, on a car or named below it.', 'unit-adds');
  const cost = panel('Net Revenue per Car-Day, less running cost', 'What a car brings in on a day it earns, and each cost FleetMirror holds against it.', 'unit-cost');
  pair('g2', sums, cost);
  const hist = panel(`Cars by ${T.NET_PER_CAR_DAY}`, null, 'unit-hist'); root.append(hist.panel);
  const conc = panel('How few cars bring in the revenue', 'A steep line means a few cars bring in most of it.', 'unit-conc');
  const chan = panel(`${T.NET_PER_KM}, by platform`, 'After every platform’s commission, so the platforms can be compared.', 'unit-chan');
  pair('g23', conc, chan);
  const best = panel(`Cars with the highest ${T.NET_PER_CAR_DAY}`, 'Enough earning days to carry a rate.', 'unit-cars-top');
  const worst = panel(`Cars with the lowest ${T.NET_PER_CAR_DAY}`, 'The same threshold.', 'unit-cars-bottom');
  pair('g2', best, worst);
  const pbest = panel(`Drivers with the highest ${T.NET_PER_DAY}`, 'Enough days driven to carry a rate.', 'unit-drivers-top');
  const pworst = panel(`Drivers with the lowest ${T.NET_PER_DAY}`, 'The same threshold.', 'unit-drivers-bottom');
  pair('g2', pbest, pworst);
  const phist = panel(`Drivers by ${T.NET_PER_DAY}`, null, 'unit-phist');
  const sc = panel('Days earned against revenue per day, one dot per car', null, 'unit-scatter');
  pair('g2', phist, sc);
  const cars = panel('What the cars did', 'Every car in service.', 'unit-cars-did');
  const ppl = panel('What the drivers did', 'Drivers who drove or were in a payout file.', 'unit-people-did');
  const hrs = panel('Utilization of online hours', null, 'unit-hours');
  pair('g3', cars, ppl, hrs);
  const dead = panel('Insured cars with no revenue', 'Every document still in date, and no paid trip in these dates.', 'unit-dead');
  root.append(dead.panel);
  const mapBox = el('details', 'fold');
  mapBox.dataset.panel = 'unit-map';
  mapBox.innerHTML = '<summary>Map: where each car was last seen, by whether it earned</summary>';
  const mapHost = el('div'); mapBox.append(mapHost); root.append(mapBox);
  const absHost = el('div'); root.append(absHost);
  [sums, cost, hist, conc, chan, best, worst, pbest, pworst, phist, sc, cars, ppl, hrs, dead].forEach((p) => loading(p.body));

  const [A, D, inc, ch] = await Promise.all([q('/api/economics/assets'), q('/api/economics/drivers'),
    q('/api/finance/income-statement').catch(() => null), q('/api/charging/sessions').catch(() => null)]);
  if (!alive(gen)) return;
  const t = A.totals, dt = D.totals, np = t.not_placed || {};
  const c = fleetOf(t);
  const earned = (n, of, noun) => `${fmt(n)} of ${fmt(of)} ${noun}`;
  verdict(vuHost, t.earning && t.aed_per_earning_day != null
    ? { claim: `A car brings in ${money(t.aed_per_earning_day)} on a day it earns`,
      sub: `${earned(c.earning, c.vehicles, 'cars in service')} had a paid trip. ${fmt(c.moved_unpaid)} moved and brought in nothing, ${fmt(c.still)} never moved. ${c.others_earning ? `${countOf(c.others_earning, 'plate')} with no VIN earned too. ` : ''}`
        + `That is ${T.NET_REVENUE} after every platform’s commission, before any running cost.` }
    : t.money_absent_reason ? { claim: `${T.NET_REVENUE} is not measured for these dates`, sub: `${t.money_absent_reason}. ${earned(c.earning, c.vehicles, 'cars in service')} had a paid trip.` }
      : { claim: 'No car had a paid trip in these dates', sub: '' });
  noFareNote(covHost, t);
  glance(tiles, [
    { key: 'unit-aed-per-earning-day', label: 'Net Revenue per Car-Day', ...(t.aed_per_earning_day == null ? { na: netWhy(t, 'no car had a paid trip') } : { value: money(t.aed_per_earning_day) }), sub: `over ${countOf(t.earning_vehicle_days, 'day')} a car earned`, hero: true },
    { label: 'Cars that earned', value: `${fmt(c.earning)} of ${fmt(c.vehicles)}`, sub: `in service · ${fmt(c.moved_unpaid)} moved, no revenue · ${fmt(c.still)} never moved`,
      cohort: c.moved_unpaid ? 'unit-moved-unpaid' : c.still ? 'unit-still' : null },
    { label: `${T.NET_REVENUE} attributed to cars`, ...(t.money == null ? { na: netWhy(t, 'not measured in these dates') } : { value: money(t.money) }), sub: t.fleet_net_revenue == null ? '' : `of the fleet’s ${money(t.fleet_net_revenue)}` },
    { label: 'Revenue not linked to a car', ...(np.net_revenue == null ? { na: np.net_revenue_absent_reason || 'the split did not load' } : { value: money(np.net_revenue) }), sub: 'named line by line below' },
    { label: T.NET_PER_KM, ...(t.aed_per_km == null ? { na: netWhy(t, 'no trip carries a distance') } : { value: money(t.aed_per_km) }), sub: `over ${fmt(t.km)} booked km` },
    { label: 'Net Revenue per Trip', ...(t.aed_per_trip == null ? { na: netWhy(t, 'no completed trip on a car') } : { value: money(t.aed_per_trip) }), sub: `over ${countOf(t.trips, 'trip')} with a known car` },
    { label: 'Net Revenue per Online Hour', ...(dt.aed_per_measured_hour == null ? { na: dt.measured_hours_online > 0 ? netWhy(dt, 'no online hours were measured in these dates') : 'no online hours were measured in these dates' } : { value: money(dt.aed_per_measured_hour) }),
      sub: `${fmt(dt.people_with_availability || 0)} of ${countOf(dt.people, 'driver')} measured` },
    { label: 'Drivers who earned', value: `${fmt(dt.earning)} of ${fmt(dt.people)}`, sub: dt.drove_unpaid ? `${fmt(dt.drove_unpaid)} drove with no fare` : 'had a paid trip',
      cohort: dt.drove_unpaid ? 'unit-drove-unpaid' : dt.idle ? 'unit-earned-nothing' : null },
    { key: 'unit-idle-days', label: 'Idle Car-Days', value: fmt(c.idle_vehicle_days), sub: 'days a car in service did not move' },
    { label: 'Revenue forgone', ...(t.forgone_at_own_rate == null ? { na: netWhy(t, 'no idle day belongs to a car that earned') } : { value: money(t.forgone_at_own_rate) }),
      sub: `over ${countOf(t.idle_days_priced || 0, 'day')} of cars that earn` },
    { label: 'Insured cars with no revenue', value: fmt(t.idle_but_documented), sub: 'documents in date, no paid trip', cohort: t.idle_but_documented ? 'unit-idle-documented' : null },
  ]);
  sums.body.innerHTML = ''; cost.body.innerHTML = '';
  addsUp(sums.body, t, inc);
  perCarDay(cost.body, A, inc, ch);

  const perDay = A.rows.map((r) => num(r.aed_per_earning_day)).filter((x) => x != null);
  if (!perDay.length || t.money_absent_reason) empty(hist.body, netWhy(t, 'No car had a paid trip in these dates, so there is no daily rate to spread.'));
  else {
    const h = histogram(perDay, 50);
    barChart(hist.body, h, { x: 'band', y: 'n', color: '--ink', label: 'cars', aria: `Number of cars in each band of ${T.NET_PER_CAR_DAY}` });
    axes(hist.body, 'Number of cars', `${T.NET_PER_CAR_DAY} (AED)`);
    const top = h.reduce((m, x) => (x.n > m.n ? x : m), h[0]);
    const stats = el('p', 'cap');
    stats.innerHTML = `${countOf(perDay.length, 'car')} that earned on at least one day. The middle car brings in <b>${esc(money(median(perDay)))}</b> a day; `
      + `most sit between <b class="unit-top">${esc(money(top.lo))} and ${esc(money(top.hi))}</b> (${countOf(top.n, 'car')}). The fleet’s rate is ${esc(money(t.aed_per_earning_day))}.`;
    hist.body.append(stats);
    highlight(stats.querySelector('.unit-top'), 'ink');
  }
  drawConcentration(conc, A);
  drawYields(chan, A);
  const rk = rankCars({ best, worst, pbest, pworst }, A);
  rankPeople({ pbest, pworst }, D, rk);

  const pDay = D.rows.map((r) => num(r.aed_per_day_worked)).filter((x) => x != null);
  if (!pDay.length || dt.money_absent_reason) empty(phist.body, netWhy(dt, 'Nobody had a paid trip in these dates.'));
  else {
    barChart(phist.body, histogram(pDay, 50), { x: 'band', y: 'n', color: '--ink', label: 'drivers', aria: 'Number of drivers in each band of Net Revenue per day worked' });
    axes(phist.body, 'Number of drivers', `${T.NET_PER_DAY} (AED)`);
    phist.body.append(el('p', 'cap', esc(`${countOf(pDay.length, 'driver')} with a paid trip. The middle driver brings in ${money(median(pDay))} a day driven; the fleet’s rate is ${money(dt.aed_per_day_worked)} over ${countOf(dt.worked_days, 'driver-day')}.`)));
  }
  const dots = A.rows.filter((r) => num(r.days_earning) > 0 && num(r.aed_per_earning_day) != null);
  if (!dots.length || t.money_absent_reason) empty(sc.body, netWhy(t, 'No car earned on any day in these dates.'));
  else {
    scatter(sc.body, dots, { x: 'days_earning', y: 'aed_per_earning_day', label: 'plate', xLabel: 'days earned', yLabel: `${T.NET_PER_CAR_DAY} (AED)`, yFmt: (v) => money(v),
      onClick: (r) => { location.hash = href('vehicle', r.plate); } });
    sc.body.append(el('p', 'cap', esc(`${countOf(dots.length, 'car')}. Right and high works often and well; left and high earned well on few days. Click a dot to open the car.`)));
  }

  /* Rows of the same class, so the three counts share one ink. */
  const share = (n, of) => (of ? `${(n / of * 100).toFixed(1)}%` : null);
  say(cars, `Every car in service: ${fmt(c.vehicles)}`);
  say(ppl, `Drivers who drove or were in a payout file: ${fmt(dt.people)}`);
  hbars(cars.body, Object.entries(BAND).map(([k, b]) => ({ label: b.label, n: +c[k] || 0 })), { signed: false, shareOf: (d) => share(d.n, +c.vehicles || 0) });
  cars.body.append(el('p', 'cap', esc(`In service is a plate with a VIN, as on Cars.${c.others ? ` ${countOf(c.others, 'more plate')} on record ${plural(c.others, 'has', 'have')} no VIN and ${plural(c.others, 'is', 'are')} not counted here${c.others_earning ? `; ${fmt(c.others_earning)} of them earned, and that money is in the figures above` : ''}.` : ''}`)));
  hbars(ppl.body, Object.entries(PBAND).map(([k, b]) => ({ label: b.label, n: +dt[k === 'earning' ? 'earning' : k] || 0 })), { signed: false, shareOf: (d) => share(d.n, +dt.people || 0) });
  ppl.body.append(el('p', 'cap', esc(`${countOf(dt.people, 'driver')}: everybody who drove in these dates, or whose platform account was in a payout file for them. `
    + 'Uber lists every account it holds, so most of those with no completed trip did not work here in these dates.')));
  const onH = num(dt.measured_hours_online), idleH = num(dt.measured_idle_h);
  if (!onH) empty(hrs.body, 'No online hours were collected in these dates: Uber serves the last 31 days and nothing older, so an older period has no hourly rate.');
  else {
    hbars(hrs.body, [{ label: OPS.HOURS_ON_TRIP, n: Math.max(0, onH - (idleH || 0)) }, { label: 'Idle Time', n: idleH || 0 }],
      { signed: false, valueFmt: (v) => `${fmt(v)} h`, shareOf: (d) => share(d.n, onH) });
    hrs.body.append(el('p', 'cap', esc(`Utilization ${pct(((onH - (idleH || 0)) / onH) * 100, 1)}: hours on a trip, of ${fmt(onH)} hours online. `
      + `Measured for ${fmt(dt.people_with_availability || 0)} of ${countOf(dt.people, 'driver')}${dt.measured_money == null ? '' : `, who brought in ${money(dt.measured_money)} in them`}.`)));
  }
  deadList(dead, A, rk.open);
  mapBox.addEventListener('toggle', () => { if (mapBox.open && !mapHost.childNodes.length) assetMap(mapHost, A.rows); });

  absenceBand(absHost, [
    { label: 'Costs of a car-day', none: 'Not all recorded',
      why: `Charging is in the statement above. Driver pay: ${esc((inc?.cost_of_revenue?.lines || []).find((l) => l.key === 'driver_pay')?.absent_reason || 'see the Income Statement')}. `
        + `${carCostsElsewhere()}`, html: true },
    { label: 'What the idle days would have earned', fig: t.forgone_at_own_rate == null ? null : money(t.forgone_at_own_rate), none: 'Not priced',
      why: `Only the ${countOf(t.idle_days_priced || 0, 'day')} of cars that did earn, each at its own daily rate. The other ${fmt(c.idle_days_unpriced)} Idle Car-Days belong to cars that earned nothing here, so they have no rate.` },
    { label: 'Drivers with online hours', hl: true, fig: `${fmt(dt.people_with_availability || 0)} of ${fmt(dt.people)}`,
      why: 'Net Revenue per Online Hour covers only them. Uber serves the last 31 days of online hours, so an older period measures fewer.' },
    { label: 'Completed trips with no fare', fig: t.no_fare_trips ? fmt(t.no_fare_trips) : 'None in these dates',
      why: 'The platform sent the trip and no fare. The trip is counted; its money is not in any figure here.' },
  ]);
  pageFoot({ colophon: [windowLabel(), `${fmt(c.earning)} of ${fmt(c.vehicles)} cars in service earned`, t.money == null ? `${T.NET_REVENUE} not measured` : `${money(t.money)} on cars`] }, root);
}

/* ── the two full lists ─────────────────────────────────────────────────── */
/* One toolbar: a search box, a chip per band, and how many rows are shown. */
function listTools(host, { id, placeholder, noun, rows, bands, matches, draw }) {
  const bar = el('div', 'toolbar');
  bar.innerHTML = `<input id="${id}q" type="search" placeholder="${esc(placeholder)}"><span class="chips" id="${id}b"></span><span class="cap" id="${id}n"></span>`;
  host.replaceWith(bar);
  let band = '', text = '';
  const run = () => {
    const list = rows.filter((r) => (!band || r.band === band) && (!text || matches(r).toLowerCase().includes(text)));
    bar.querySelector(`#${id}n`).textContent = `${fmt(list.length)} of ${countOf(rows.length, noun)}`;
    draw(list);
  };
  const chips = bar.querySelector(`#${id}b`);
  chips.innerHTML = [['', 'All', rows.length], ...Object.entries(bands).map(([k, b]) => [k, b.label, rows.filter((r) => r.band === k).length])]
    .map(([k, label, n]) => `<button class="chip" data-b="${k}">${esc(label)} ${fmt(n)}</button>`).join('');
  chips.querySelectorAll('button').forEach((btn) => {
    btn.onclick = () => {
      band = btn.dataset.b;
      chips.querySelectorAll('button').forEach((x) => { x.classList.toggle('warn', x === btn && !!band); x.setAttribute('aria-pressed', String(x === btn)); });
      run();
    };
  });
  bar.querySelector(`#${id}q`).oninput = (e) => { text = e.target.value.trim().toLowerCase(); run(); };
  run();
}
const alertCell = (r) => {
  const a = alertRateFigure(r);
  return a.measured ? `<span${a.title ? ` title="${esc(a.title)}"` : ''}>${a.text}</span>` : absent(a.title);
};
const orWhy = (key, why, d = null) => (r) => (r[key] == null ? absent(typeof why === 'function' ? why(r) : why) : d == null ? amt(r[key]) : fmt(r[key], d));
/* The total row: what the rows shown add up to, and the fleet's own rate only
   when every row is shown. A rate of a filtered list is its own sum over sum. */
const sumOf = (rows, k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
const over = (a, b) => (b > 0 ? amt(a / b) : '');
/* One row without its Net Revenue leaves the list without its total. */
const netFoot = (rows, cells) => {
  const off = rows.find(unmeasured);
  return off ? Object.fromEntries(Object.keys(cells).map((k) => [k, absent(off.money_absent_reason)])) : cells;
};

function band00(root) {
  const band = el('section', 'cband');
  const cov = el('div'), tiles = el('div');
  band.append(secHead('00', 'At a glance', windowLabel()), cov, tiles);
  root.append(band);
  return { cov, tiles };
}

async function assetsTab(root) {
  const gen = currentGen();
  const { cov, tiles } = band00(root);
  const sc = panel('Distance (km) against Net Revenue', 'One dot per car. Below the line, a car drives km that bring in less than the fleet’s rate. Click to open it.');
  root.append(sc.panel);
  const bar = el('div', 'toolbar'); root.append(bar);
  const tblP = panel('Every car', 'Every plate on record, the ones not in service too. Click a column to rank by it. Click a row to open the car.');
  tblP.panel.classList.add('wide-list');
  root.append(tblP.panel);
  [sc.body, tblP.body].forEach((b) => loading(b));
  const A = await q('/api/economics/assets');
  if (!alive(gen)) return;
  const t = A.totals, c = fleetOf(t);
  noFareNote(cov, t);
  glance(tiles, [
    { label: `${T.NET_REVENUE} attributed to cars`, ...(t.money == null ? { na: netWhy(t, 'not measured in these dates') } : { value: money(t.money) }), sub: t.fleet_net_revenue == null ? '' : `of the fleet’s ${money(t.fleet_net_revenue)}`, hero: true },
    { label: 'Net Revenue per Car-Day', ...(t.aed_per_earning_day == null ? { na: netWhy(t, 'no car had a paid trip') } : { value: money(t.aed_per_earning_day) }), sub: `${fmt(t.earning_vehicle_days)} earning days · ${fmt(fleetOf(t).idle_vehicle_days)} Idle Car-Days` },
    { label: 'Cars that earned', value: fmt(c.earning), sub: `of ${fmt(c.vehicles)} in service${alsoEarned(c)}` },
    { label: 'Moved, no revenue', value: fmt(c.moved_unpaid), sub: 'the tracker saw it drive', cohort: c.moved_unpaid ? 'unit-moved-unpaid' : null },
    { label: 'Never moved', value: fmt(c.still), sub: 'no booking and no journey', cohort: c.still ? 'unit-still' : null },
    { label: 'Insured cars with no revenue', value: fmt(t.idle_but_documented), sub: 'documents in date, no paid trip', cohort: t.idle_but_documented ? 'unit-idle-documented' : null },
  ]);
  pageFoot({ colophon: [windowLabel(), countOf(A.rows.length, 'car'), t.money == null ? `${T.NET_REVENUE} not measured` : `${money(t.money)} on cars`] }, root);
  const withKm = A.rows.filter((r) => (r.km ?? 0) > 0 && (r.money ?? 0) > 0);
  if (!withKm.length || t.money_absent_reason) empty(sc.body, netWhy(t, 'No car has both distance and revenue in these dates.'));
  else {
    scatter(sc.body, withKm, { x: 'km', y: 'money', label: 'plate', xLabel: 'Distance (km)', yLabel: `${T.NET_REVENUE} (AED)`, yFmt: (v) => money(v),
      ...(num(t.aed_per_km) != null ? { refLine: { slope: num(t.aed_per_km) } } : {}), onClick: (r) => { location.hash = href('vehicle', r.plate); } });
    sc.body.append(el('p', 'cap', esc(`${fmt(withKm.length)} of ${countOf(A.rows.length, 'car')} have both. The fleet brings in ${money(t.aed_per_km)} per km (the line).`)));
  }
  const cols = [
    { label: 'Car', key: 'plate', render: (r) => `${carCell(r)}<br><span class="dim">${esc([r.year, r.make, r.model].filter(Boolean).join(' '))}</span>` },
    /* Beside the car: behind Fleet and Driver it was cut off at 390 px. */
    { label: `${T.NET_REVENUE} (AED)`, key: 'money', num: true, render: orWhy('money', (r) => r.money_absent_reason || 'not measured') },
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? pill(sourceLabel(r.fleet_id), 'plat')
      : absent(r.not_on_this_fleet ? 'registered to the other fleet; it took this fleet’s trips' : 'no source names a fleet for this car')) },
    { label: 'Driver', key: 'current_driver', render: (r) => `<span class="wl-name">${r.current_driver_id ? entity('driver', r.current_driver_id, r.current_driver) : carDriver(r)}</span>` },
    { label: `${T.NET_PER_CAR_DAY} (AED)`, key: 'aed_per_earning_day', num: true, render: orWhy('aed_per_earning_day', rowWhy('no paid trip on this car in these dates')) },
    { label: `${T.NET_PER_KM} (AED)`, key: 'aed_per_km', num: true, render: orWhy('aed_per_km', rowWhy('no revenue, or no trip carrying a distance')) },
    { label: `${T.NET_PER_TRIP} (AED)`, key: 'aed_per_trip', num: true, render: orWhy('aed_per_trip', rowWhy('no completed trip on this car in these dates')) },
    { label: 'Trips Completed', key: 'trips', num: true, render: (r) => fmt(r.trips) },
    { label: 'Bookings', key: 'bookings', num: true, render: (r) => fmt(r.bookings) },
    { label: 'Distance (km)', key: 'km', num: true, render: orWhy('km', 'no trip carries a usable distance', 0) },
    { label: 'Earning days', key: 'days_earning', num: true, render: (r) => fmt(r.days_earning) },
    { label: 'Idle days', key: 'idle_days', num: true, render: (r) => fmt(r.idle_days) },
    { label: 'Driving alerts per 100 km', key: 'alerts_per_100km', num: true, sortVal: (r) => alertRateFigure(r).value, render: alertCell },
    { label: 'Documents valid for', key: 'doc_days_left', num: true, render: docLeft },
    { label: 'State', key: 'band', render: bandCell(BAND) },
  ];
  listTools(bar, { id: 'ue', placeholder: 'Search by plate, make, model or driver…', noun: 'car', rows: A.rows, bands: BAND,
    matches: (r) => `${r.plate} ${r.make} ${r.model} ${r.current_driver}`,
    draw: (rows) => {
      tblP.body.innerHTML = '';
      if (!rows.length) { empty(tblP.body, 'No car matches this filter.'); return; }
      const m = sumOf(rows, 'money'), d = sumOf(rows, 'days_earning'), k = sumOf(rows, 'km'), n = sumOf(rows, 'trips');
      ledger(tblP.body, rows, cols, { initial: 'money', onRow: (r) => { location.hash = href('vehicle', r.plate); },
        foot: { label: rows.length === A.rows.length ? 'All cars' : `${countOf(rows.length, 'car')} shown`, ...netFoot(rows, { money: amt(m), aed_per_earning_day: over(m, d), aed_per_km: over(m, k), aed_per_trip: over(m, n) }),
          trips: fmt(n), bookings: fmt(sumOf(rows, 'bookings')), km: fmt(k), days_earning: fmt(d), idle_days: fmt(sumOf(rows, 'idle_days')) } });
    } });
}

async function driversTab(root) {
  const gen = currentGen();
  const { cov, tiles } = band00(root);
  const bar = el('div', 'toolbar'); root.append(bar);
  const tblP = panel('Every driver', 'Click a column to rank by it. Click a row to open the driver.');
  tblP.panel.classList.add('wide-list');
  root.append(tblP.panel);
  loading(tblP.body);
  const D = await q('/api/economics/drivers');
  if (!alive(gen)) return;
  const t = D.totals, np = t.not_placed || {};
  noFareNote(cov, t);
  glance(tiles, [
    { label: `${T.NET_REVENUE} attributed to drivers`, ...(t.money == null ? { na: netWhy(t, 'not measured in these dates') } : { value: money(t.money) }), sub: t.fleet_net_revenue == null ? '' : `of the fleet’s ${money(t.fleet_net_revenue)}`, hero: true },
    { label: 'Not placed on any driver', ...(np.net_revenue == null ? { na: np.net_revenue_absent_reason || 'the split did not load' } : { value: money(np.net_revenue) }), sub: 'trips that name no driver, and what Uber files for the whole fleet' },
    { label: T.NET_PER_DAY, ...(t.aed_per_day_worked == null ? { na: netWhy(t, 'nobody drove in these dates') } : { value: money(t.aed_per_day_worked) }), sub: countOf(t.worked_days, 'driver-day') },
    { label: 'Net Revenue per Trip', ...(t.aed_per_trip == null ? { na: netWhy(t, 'no completed trip') } : { value: money(t.aed_per_trip) }), sub: `over ${countOf(t.trips, 'completed trip')}` },
    { label: 'Drivers who earned', value: fmt(t.earning), sub: `of ${fmt(t.people)} who drove or were in a payout file` },
    { label: 'Drove, no fare', value: fmt(t.drove_unpaid), sub: 'completed trips, no fare on any', cohort: t.drove_unpaid ? 'unit-drove-unpaid' : null },
    { label: 'No completed trip', value: fmt(t.idle), sub: 'on the books, no trip completed', cohort: t.idle ? 'unit-earned-nothing' : null },
    { label: 'Net Revenue per Online Hour', ...(t.aed_per_measured_hour == null
      ? { na: 'no online hours were measured for anyone in these dates', sub: 'Uber serves the last 31 days and nothing older', ...(t.measured_hours_online > 0 ? { na: netWhy(t, 'no revenue to divide by those hours'), sub: '' } : {}) }
      : { value: money(t.aed_per_measured_hour), sub: `${fmt(t.people_with_availability || 0)} of ${countOf(t.people, 'driver')} measured, ${fmt(t.measured_hours_online)} hours` }) },
  ]);
  pageFoot({ colophon: [windowLabel(), countOf(D.rows.length, 'driver'), t.money == null ? `${T.NET_REVENUE} not measured` : `${money(t.money)} on drivers`] }, root);
  const cols = [
    { label: 'Driver', key: 'driver_name', render: (r) => `<span class="wl-name">${entity('driver', r.driver_ext_id, r.driver_name)
    }${r.accounts > 1 ? ` <span class="dim">${fmt(r.accounts)} accounts</span>` : ''}</span>` },
    { label: 'Platforms', key: 'platforms', nosort: true, render: (r) => ((r.platforms || []).length
      ? (r.platforms || []).map((p) => chanChip(p)).join(' ') : absent('no platform record for this driver in these dates')) },
    { label: `${T.NET_REVENUE} (AED)`, key: 'money', num: true, render: orWhy('money', (r) => r.money_absent_reason || 'not measured') },
    { label: `${T.NET_PER_DAY} (AED)`, key: 'aed_per_day_worked', num: true, render: orWhy('aed_per_day_worked', rowWhy('no paid trip, or no day driven in these dates')) },
    { label: `${T.NET_PER_TRIP} (AED)`, key: 'aed_per_trip', num: true, render: orWhy('aed_per_trip', rowWhy('no completed trip in these dates')) },
    { label: `${T.NET_PER_KM} (AED)`, key: 'aed_per_km', num: true, render: orWhy('aed_per_km', rowWhy('no revenue, or no trip carrying a distance')) },
    { label: 'Online Hours', key: 'measured_hours_online', num: true, render: orWhy('measured_hours_online', 'no online hours measured for this driver in these dates', 0) },
    { label: `${T.NET_PER_HOUR} (AED)`, key: 'aed_per_measured_hour', num: true, render: orWhy('aed_per_measured_hour', (r) => (r.measured_hours_online > 0 && unmeasured(r) ? r.money_absent_reason : 'no online hours measured for this driver in these dates')) },
    { label: 'Days worked', key: 'days_worked', num: true, render: (r) => fmt(r.days_worked) },
    { label: 'Trips Completed', key: 'trips', num: true, render: (r) => fmt(r.trips) },
    { label: 'Bookings', key: 'bookings', num: true, render: (r) => fmt(r.bookings) },
    { label: 'Bookings per day worked', key: 'bookings_per_day', num: true, render: orWhy('bookings_per_day', 'no day driven in these dates', 1) },
    { label: 'Completion Rate', key: 'completion_pct', num: true, render: (r) => (r.completion_pct == null ? absent('no booking of this driver carries an outcome') : pct(r.completion_pct, 0)) },
    { label: 'Cars', key: 'vehicles', num: true, render: (r) => ((r.plates || []).length
      ? (r.plates || []).map((x) => entity('vehicle', x.plate, x.plate)).join(' ') + (r.vehicles > r.plates.length ? `<span class="dim"> +${fmt(r.vehicles - r.plates.length)}</span>` : '')
      : absent('no custody row places this driver in a car in these dates')) },
    { label: 'Driving alerts per 100 km', key: 'alerts_per_100km', num: true, sortVal: (r) => alertRateFigure(r).value, render: alertCell },
    { label: 'Licence valid for', key: 'licence_days_left', num: true,
      absent: 'most of these drivers have no licence expiry on file: it comes from HR’s list, then from the platforms, and those report it for a minority',
      render: (r) => (hides('DOC', 'HR') ? WITHHELD_CELL : r.licence_days_left == null ? absent('no licence expiry on file')
        : pill(r.licence_days_left < 0 ? 'Expired' : countOf(r.licence_days_left, 'day'), r.licence_days_left < 0 ? 'bad' : r.licence_days_left < 30 ? 'warn' : 'ok')) },
    { label: 'State', key: 'band', render: bandCell(PBAND) },
  ];
  listTools(bar, { id: 'ud', placeholder: 'Search by name…', noun: 'driver', rows: D.rows, bands: PBAND, matches: (r) => String(r.driver_name || ''),
    draw: (rows) => {
      tblP.body.innerHTML = '';
      if (!rows.length) { empty(tblP.body, 'Nobody matches this filter.'); return; }
      const m = sumOf(rows, 'money'), d = sumOf(rows, 'days_worked'), k = sumOf(rows, 'km'), n = sumOf(rows, 'trips');
      const timed = rows.filter((r) => r.measured_hours_online > 0);
      ledger(tblP.body, rows, cols, { initial: 'money', onRow: (r) => { location.hash = href('driver', r.driver_ext_id); },
        foot: { label: rows.length === D.rows.length ? 'All drivers' : `${countOf(rows.length, 'driver')} shown`, ...netFoot(rows, { money: amt(m), aed_per_day_worked: over(m, d), aed_per_trip: over(m, n), aed_per_km: over(m, k), aed_per_measured_hour: over(sumOf(timed, 'money'), sumOf(timed, 'measured_hours_online')) }),
          measured_hours_online: fmt(sumOf(timed, 'measured_hours_online')),
          days_worked: fmt(d), trips: fmt(n), bookings: fmt(sumOf(rows, 'bookings')) } });
    } });
}
