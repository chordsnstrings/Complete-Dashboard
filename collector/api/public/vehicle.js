/* Per-vehicle detail — the asset's own pages.
   ──────────────────────────────────────────────────────────────────────────
     #vehicle/<plate>            overview   the car's whole file: what it made, how it is held, its papers
     #vehicle/<plate>/drivers    drivers    who has held it, day by day
     #vehicle/<plate>/movement   movement   where it goes, and where it sits
     #vehicle/<plate>/earnings   the Overview, with the money in detail open (the tab was merged, Stage 7)
     #vehicle/<plate>/safety     safety     harsh driving, attributed to a person
     #vehicle/<plate>/file       the Overview too: the phone's own car screen links to it here
     #vehicle/<plate>/compliance papers     registration, insurance, permit, and what the car is
     #vehicle/<plate>/trips      trips      the underlying records

   The question a fleet actually asks of a vehicle is "is this asset earning,
   and is it legal to be on the road" — and no single source answers it. The
   platforms know the trips, the telematics box knows the movement, the fleet
   portal knows the papers. These pages put the three next to each other. */

import { barChart, gapBars, areaChart, hbars, empty } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, tabBar, pill, note, entity,
  dayStr, dateStr, dtStr, timeStr, money, pct, fmt, tripTime,
  custodyAsOf, sourceLabel, plural, countOf, asList, UBER_FARE, UBER_FARE_WHY,
  noneChosen, foldRows,
  trackerState, trackerSpeed, stillNote, alertRateFigure, splitAlerts,
  segSourceLabel, glance, glanceBand, bandTiles, absenceBand, pageFoot, kpiTiles, kpiCols, sourceToken, swatch,
  verdict } from './ui.js';
import { unread, NOT_SHOWN } from './access.js';
import { qAll, href, parseHash, currentGen, alive, windowLabel, personAddr } from './data.js';
import { dubaiDay, dayMonth } from './tz.js';
import { makeMap, fitTo, renderJourney, dayLegend } from './map.js';
/* The tabs live in pagemeta.js: the header names the tab before this module
   has loaded (app.js PAGE_OF). */
import { VEHICLE_TABS } from './pagemeta.js';
import { T, OPS } from './terms.js';
import { typeLabel } from './safety_model.js';
import { verdictLabel } from './unauthorized_words.js';
import { paidBy } from './bookingwords.js';
import { carType } from './cartypes.js';
import { firstLine, historyPanel, ownershipPanel, papersPanel, paperWords, revenueByDay, statementPanel } from './vehfile.js';
import { lineOf, low, dueWords, dayY, aed, PAPER } from './car_ui.js';
import { reach } from './reach.js';

/* The name Papers due gives the same paper: Uber calls a registration a
   "Vehicle Registration Form". A paper we have no name for keeps its own. */
const paperName = (t) => (/insur/i.test(t) ? PAPER.insurance : /permit|rta/i.test(t) ? PAPER.rta_permit : /regist/i.test(t) ? PAPER.registration : esc(paperWords(t)));


const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const docTone = (d) => (d == null ? null : d < 0 ? 'bad' : d < 30 ? 'warn' : 'ok');

/* ── identity header ─────────────────────────────────────────────────────── */
/* Everything in `span` moves with the range selector, and only one of it was
   drawn — as a bare "Drivers 3", which reads as how many people have ever held
   this car. Measured on L36397:

     days=7     trips   87   journeys  47   days_worked   7   first_trip 2026-08-19
     days=365   trips 3987   journeys 986   days_worked 342   first_trip 2025-08-26

   So the count changed under a label that promised it would not, and the four
   figures beside it — including the telematics journey count, which is the
   only place on the page the twin feed is quantified — were fetched on every
   visit and shown nowhere. They are drawn together now, under a heading that
   names the window they belong to. */
/* WHERE IT WAS LAST SEEN, AND WHEN IT LAST EARNED (FIXLIST V9, V10).
   The area of the newest fix that carried a real position, in the fleet's own
   words, with its age — a car parked nine days ago in Al Quoz is not "in Al
   Quoz" in the present tense. And the last booking on any channel, unwindowed,
   because "no booking for 41 days" is the question a 30-day window cannot
   answer. Each says what is missing when it is missing. */
const daysAgo = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5));
const agoWords = (iso) => { const d = daysAgo(iso); return d === 0 ? 'today' : d === 1 ? 'yesterday' : `${fmt(d)} days ago`; };
export function seenLine(p) {
  const w = p.last_position;
  const seen = w
    ? `<span><b>Last seen</b> ${w.place?.area ? esc(w.place.area)
      : '<span class="ent-off" title="no trip in the fleet\u2019s history has named this half-kilometre cell">an unnamed area</span>'}`
      + ` <span class="dim">${dateStr(w.at)} ${timeStr(w.at)} · ${agoWords(w.at)}</span></span>`
    : '<span><b>Last seen</b> <span class="ent-off" title="no tracker fix for this car has ever carried a real position">no position on record</span></span>';
  const b = p.last_booking_ever;
  const booked = b
    ? `<span><b>Last booking</b> ${dateStr(b)} <span class="dim">· ${agoWords(b)}</span></span>`
    : '<span><b>Last booking</b> <span class="ent-off" title="no channel has ever filed a booking in this car">none on record</span></span>';
  return seen + booked;
}

function identityCard(p) {
  const s = p.spec || {}, t = p.telemetry;
  const soonest = (p.documents || []).find((d) => d.days_left != null);
  const wrap = el('div', 'idcard');
  wrap.innerHTML = `
    <div class="platetag">${esc(p.plate)}</div>
    <div class="idmeta">
      <h2>${esc([s.year, s.make, s.model].filter(Boolean).join(' ') || p.plate)}</h2>
      <div class="idsub">
        ${s.fleet_id ? pill(s.fleet_id, 'plat') : ''}
        ${s.fuel_type ? pill(s.fuel_type, 'plat') : ''}
        ${/* The tracker's state in one vocabulary — moving, standing, quiet —
              never Uber's driver status or a device's own word (FIXLIST V6). */''}${t
    ? `<span title="${esc(`${(t.source || 'tracker').toUpperCase()} last said ${t.device_status || 'nothing'}`)}">${pill(t.stale ? `no tracker signal since ${dayMonth(t.last_fix)}` : (t.tracker_state || 'tracked'), t.stale ? 'warn' : 'ok')}</span>`
    : pill('no tracker', 'warn')}
        ${soonest ? pill(`${paperName(soonest.doc_type)} ${soonest.days_left < 0 ? `expired ${countOf(Math.abs(soonest.days_left), 'day')} ago` : `runs out in ${countOf(soonest.days_left, 'day')}`}`, docTone(soonest.days_left)) : ''}
      </div>
      <div class="idfacts">
        ${/* With the as-of day. "Driver: Mohammed Alsous" in the present tense
              over a custody record from last September is how somebody rings
              the wrong person; custodyAsOf was written for exactly this. */
  ''}<span><b>Last driver</b> ${custodyAsOf(p.current_driver
    ? { name: p.current_driver.driver_name, id: p.current_driver.driver_ext_id, day: p.current_driver.as_of }
    : null)}${p.current_driver?.driver_ext_id ? reach({ account: p.current_driver.driver_ext_id, name: p.current_driver.driver_name || '', about: 'car' }) : ''}</span>
        ${s.colour ? `<span><b>Color</b> ${esc(s.colour)}</span>` : ''}
        ${s.vin ? `<span><b>VIN</b> ${esc(s.vin)}</span>` : ''}
        ${t?.odometer ? `<span><b title="The tracker counts by itself. It is not the number on the dashboard: that one is on Service due.">Tracker’s counter</b> ${fmt(t.odometer)} km</span>` : ''}
        ${/* 0 is what the FMS feed sends when it has nothing to report, and it
              rendered as "Charge 0%" on cars doing 68 km/h. A flat battery and
              a feed with no battery reading are different facts. */
  t?.fuel_level != null && !(Number(t.fuel_level) === 0 && /fms/i.test(t.source || ''))
    ? `<span><b>Charge</b> ${fmt(t.fuel_level)}%</span>`
    : '<span><b>Charge</b> <span class="ent-off" title="this car’s feed reports no fuel or charge level — a 0 here is an absent reading, not an empty tank">not reported</span></span>'}
        <span><b>Last position</b> ${t?.last_fix ? `${dateStr(t.last_fix)} ${timeStr(t.last_fix)}` : '—'}</span>
        ${seenLine(p)}
        ${/* first_trip stays INSIDE the window sentence. Given its own heading
              it read as the day the car entered service, and it is not: at
              days=30 it says 27 July 2026 and at days=365 it says 26 August
              2025 — the same defect one line up, moved down a line. Nothing in
              this payload knows when the car started; saying so is better than
              printing a date that quietly means something else. */''}
        <span><b>In these dates</b> ${countOf(p.span?.trips ?? 0, 'booking')}${
  p.span?.days_worked != null ? ` over ${fmt(p.span.days_worked)} day${p.span.days_worked === 1 ? '' : 's'}` : ''
}${p.span?.drivers != null ? ` · ${fmt(p.span.drivers)} driver${p.span.drivers === 1 ? '' : 's'}` : ''}${
  p.span?.telematics_journeys != null
    ? ` · ${countOf(p.span.telematics_journeys, 'journey')} filed by FMS`
    : ''}${p.span?.first_trip ? `<span class="dim" title="the earliest booking inside these dates, not the day the car entered service"> from ${dateStr(p.span.first_trip)}</span>` : ''}</span>
      </div>
    </div>`;
  return wrap;
}

/* ── tab: overview ───────────────────────────────────────────────────────── */
/* CHARGING — PowerDrive's sessions put on this car (api/charging_routes.js).
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-11-03: "we can track how many times each vehicles are
   charging". PowerDrive files a charge against a customer, rarely against a
   car, so each one is put on a car by its own plate, else by the only car the
   driver drove within 12 hours of it, else by the nearest booking — and each row says
   which. A car whose drivers have no linked wallet, or a charge on another
   network, is not here; the empty state says so rather than reading nought. */
const PD_BASIS = { session_plate: 'its own plate', only_car: 'the only car driven within 12 hours', nearest_trip: 'the nearest booking' };
/* DAY BY DAY — this car's line of /api/charging/car-days: a day it charged,
   or took bookings with no PowerDrive charge on it ("none on record", which
   is not "charged nothing": the charge may be on another network, or by a
   driver whose wallet is not linked). A battery reading of 0 is the
   charger's "did not read the car" and reads "no reading" (CCD). */
/* "28 Nov to 27 Dec 2026". */
const span = (x) => `${String(x.from).slice(0, 4) === String(x.to).slice(0, 4) ? dayMonth(`${x.from}T12:00:00Z`, { year: false }) : dateStr(x.from)} to ${dateStr(x.to)}`;
const cdDay = (d) => dayMonth(`${d}T12:00:00Z`, { weekday: true });
function vehChargingDays(host, d) {
  if (!d || d._err || !d.totals) {
    host.append(note(`This car's charging by day could not be read: ${d?._err?.message || 'the answer was not the shape this page reads'}`, 'warn'));
    return;
  }
  /* A field withheld from this reader arrives null and is named in
     `_withheld` (api/access/shape.js): say so, never "none". */
  const hidden = (cls) => !!(d._withheld && Object.prototype.hasOwnProperty.call(d._withheld, cls));
  const days = [...d.rows.map((r) => ({ ...r, worked_only: false })),
    ...d.worked_only.map((w) => ({ ...w, worked_only: true, charges: 0 }))].sort((a, b) => (a.day < b.day ? 1 : -1));
  if (!days.length) return;
  host.append(el('h4', 'cd-head', esc('Day by day')));
  if (d.capped) host.append(el('p', 'cap', esc(`The last ${d.capped.max_days} days of the window: ${span(d)}.`)));
  foldRows(host, tableFrom(days, [
    { label: 'Day', key: 'day', render: (r) => esc(cdDay(r.day)) },
    { label: 'Charges', key: 'charges', num: true,
      render: (r) => (r.worked_only ? '<span class="ent-off" title="Bookings that day and no PowerDrive charge put on this car — it may have charged elsewhere, or by a driver whose wallet is not linked">none on record</span>' : esc(fmt(r.charges))) },
    { label: 'kWh', key: 'kwh', num: true, render: (r) => (r.worked_only ? '' : esc(fmt(r.kwh))) },
    { label: 'Paid', key: 'cost', num: true,
      render: (r) => (r.worked_only ? '' : r.cost == null
        ? `<span class="ent-off" title="${hidden('CASH') ? 'Not shown to your role' : 'PowerDrive states no amount for these charges'}">—</span>`
        : esc(money(r.cost)) + (r.cost_unknown ? ` <span class="ent-off" title="PowerDrive states no amount for ${r.cost_unknown === 1 ? 'one of these charges' : `${fmt(r.cost_unknown)} of these charges`}">+${fmt(r.cost_unknown)} unstated</span>` : '')) },
    { label: 'Minutes', key: 'minutes', num: true, render: (r) => (r.worked_only ? '' : esc(fmt(r.minutes))) },
    { label: 'Lowest at plug-in', key: 'soc_min', num: true,
      render: (r) => (r.worked_only ? '' : r.soc_known ? esc(`${fmt(r.soc_min)}%`) : '<span class="ent-off" title="The charger sent 0 — it did not read the car">no reading</span>') },
    { label: 'Bookings', key: 'trips', num: true, render: (r) => (r.trips ? esc(fmt(r.trips)) : '<span class="ent-off">none</span>') },
    { label: 'Charged by',
      render: (r) => (r.worked_only ? '' : hidden('ID') ? esc('not shown to your role') : (r.driver_refs || []).length
        ? r.driver_refs.map((x) => entity('driver', personAddr(x.person_id), x.name)).join(', ') : esc('no linked driver')) },
  ], { cards: true, cardLead: 'day' }), { shown: 10, total: days.length, noun: 'day', key: 'veh-charging-days' });
  const t = d.totals;
  host.append(el('p', 'cap', esc(`Took bookings on ${fmt(t.worked_car_days)} ${t.worked_car_days === 1 ? 'day' : 'days'} from ${span(d)}, `
    + `with a PowerDrive charge on ${fmt(t.worked_car_days_charged)} of them${t.charged_without_booking ? `; charged on ${fmt(t.charged_without_booking)} more with no booking that day` : ''}.`)));
}
function vehCharging(root, plate) {
  const p = panel('Charging — PowerDrive', 'Charges put on this car in this window, and how each was put on it', 'veh-charging');
  root.append(p.panel);
  loading(p.body);
  (async () => {
    /* Its days too (CCD, 2026-12-14): the per-car-per-day read, this car
       only — every day in the window it charged or took bookings. Read
       beside the totals; a failure here costs this table, not the panel. */
    const [c, cd] = await Promise.all([qAll('/api/charging/vehicle', { plate }),
      qAll('/api/charging/car-days', { plate }).catch((e) => ({ _err: e }))]);
    p.body.innerHTML = '';
    if (c?.why) { p.body.append(note(c.why, 'warn')); return; }
    if (c?.failed) {
      p.body.append(note(c.failed.status === 'partial'
        ? `The last PowerDrive read, at ${dtStr(c.failed.at)} Dubai, was incomplete — ${c.failed.error}.`
        : `The last PowerDrive read failed at ${dtStr(c.failed.at)} Dubai — ${c.failed.error}. `
          + `${c.synced_at ? `This is as of the last good read, ${dtStr(c.synced_at)}.` : 'Nothing has been read successfully yet.'}`, 'warn'));
    }
    if (c?.charges == null) { p.body.append(note('Charging could not be read: the answer was not the shape this page reads.', 'bad')); return; }
    if (!c.charges) {
      p.body.append(el('p', 'cap', esc(`No PowerDrive charge was put on ${c.plate} from ${span(c)}. A charge reaches a car `
        + 'through its own plate, the only car its driver drove within 12 hours of it, or the nearest booking — so a charge by a driver with no '
        + 'linked wallet, or on another network, is not counted here.')));
      vehChargingDays(p.body, cd);   // its worked days still list, as "none on record"
      return;
    }
    const b = c.basis;
    p.body.append(kpiRow([
      { label: 'Charges', value: fmt(c.charges), sub: span(c) },
      { label: 'Energy', value: `${fmt(c.kwh)} kWh`, sub: `last charged ${dtStr(c.last_at)}` },
      { label: 'Paid', value: c.cost == null ? '—' : money(c.cost),
        sub: `AED, VAT included${c.cost_unknown ? ` · ${fmt(c.cost_unknown)} without an amount` : ''}` },
    ]));
    /* How each charge was put on the car was a headline tile, "By its own
       plate 0 of 7" (the audit of 2026-12-25, vehicle 7). It is the evidence
       under the figures, in a line. */
    p.body.append(el('p', 'cap', esc(`Matched to this car: by the nearest booking ${fmt(b.nearest_trip)}, by the only car its driver drove within 12 hours ${fmt(b.only_car)}, by its own plate ${fmt(b.session_plate)}.`)));
    p.body.append(tableFrom(c.recent, [
      { label: 'When', key: 'started_at', render: (r) => esc(dtStr(r.started_at)) },
      { label: 'kWh', key: 'kwh', num: true, render: (r) => esc(fmt(r.kwh)) },
      { label: 'Paid', key: 'cost', num: true, render: (r) => (r.cost == null ? '<span class="ent-off" title="PowerDrive states no amount for this charge">—</span>' : esc(money(r.cost))) },
      { label: 'Site', key: 'site', render: (r) => esc(r.site || '—') },
      { label: 'Driver', key: 'driver', render: (r) => (r.person_id ? entity('driver', personAddr(r.person_id), r.driver || `person ${r.person_id}`)
        : '<span class="ent-off">no linked driver</span>') },
      { label: 'Put on this car by', key: 'plate_basis', render: (r) => esc(PD_BASIS[r.plate_basis] || '—') },
    ], { cards: true, cardLead: 'started_at' }));
    if (c.recent.length < c.charges) {
      p.body.append(el('p', 'cap', esc(`The ${fmt(c.recent.length)} most recent of the ${fmt(c.charges)} charges in these dates.`)));
    }
    vehChargingDays(p.body, cd);
  })().catch((e) => { p.body.innerHTML = ''; p.body.append(note(`Charging could not be read: ${e.message}`, 'bad')); });
}

/* ── tab: overview — the car's whole file ───────────────────────────────── */
/* MASTER-PLAN Stage 7 and the audit of 2026-12-25 (vehicle 1 to 12). The money
   of a car had three names on three tabs (Net earnings, Fares, Attributed pay)
   and no cost was ever set against it. The page is now, in this order: whether
   the car is working and what it made (one line), the band, its own statement
   from Gross Revenue to Car Profit, how it is held and paid for, its papers,
   its history; then its use, its drivers, its days, its platforms, its
   journeys, its harsh driving and its charging, as before.

   NET REVENUE IS THE STATEMENT'S. The hero was `k.accounted`: fares on some
   channels and a share of a driver's payout on others, a total on no other
   page. The car's Net Revenue is the Income Statement's own split of the same
   bookings (api/car_statement.js), so the cars add up to the company.

   THE EARNINGS TAB IS HERE NOW, folded, under "The money in detail": what each
   platform and each driver's payout put on this car, and both day series. Its
   old address opens this page with that part open. */
async function tabOverview(root, plate, prof, tab) {
  const AKB = glanceBand(root, windowLabel());
  loading(AKB.tilesHost);
  const fileHost = el('div', 'stack'); root.append(fileHost); loading(fileHost);
  const useP = panel('Use and targets', 'What the car was asked for, and how much of its time it was used', 'veh-use'); root.append(useP.panel);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const earnP = panel(`${T.GROSS_REVENUE} by day`, 'A column a day; a day with no booking is a gap', 'veh-earned');
  const whoP = panel('Drivers of this car', 'By bookings in these dates. A name opens that driver', 'veh-who');
  g2.append(earnP.panel, whoP.panel);
  const g1 = el('div', 'grid g2'); root.append(g1);
  const bookP = panel('Bookings by day', 'Outlined: a day the tracker saw the car and nothing was booked', 'veh-bookings');
  const fixP = panel('What the tracker saw', 'Positions a day, on their own scale', 'veh-fixes');
  g1.append(bookP.panel, fixP.panel);
  const g5 = el('div', 'grid g2'); root.append(g5);
  const chanP = panel('By platform', 'Bookings on each platform, and the kind of ride or car asked for', 'veh-chan');
  const paidP = panel('How riders paid', 'By booking, with what those bookings were charged', 'veh-paid');
  g5.append(chanP.panel, paidP.panel);
  const g3 = el('div', 'grid g2'); root.append(g3);
  const verdP = panel('Journeys vs bookings', 'Each journey with somebody in the seat, checked against our bookings', 'veh-verdicts');
  const hourP = panel('When it works', 'Bookings and tracked journeys by the hour they started, Dubai time', 'veh-hours');
  g3.append(verdP.panel, hourP.panel);
  const g4 = el('div', 'grid g2'); root.append(g4);
  const kindP = panel('Driving alerts, by kind', 'What the tracker flagged; its own faults kept apart', 'veh-kinds');
  const personP = panel('Driving alerts, by driver', 'Per 100 booked km on this car; the Safety tab has the detail', 'veh-persons');
  g4.append(kindP.panel, personP.panel);
  vehCharging(root, plate);
  moneyInDetail(root, plate, tab === 'earnings');
  [useP.body, earnP.body, bookP.body, fixP.body, whoP.body, chanP.body, paidP.body, verdP.body, hourP.body, kindP.body, personP.body].forEach(loading);

  /* Each read draws when it lands and holds nothing else up: the statement
     works out every car of the fleet, and the band must not wait for it. */
  const gen = currentGen(); const on = () => alive(gen) && root.isConnected;
  const soft = (p) => p.catch((e) => ({ _err: e }));
  const stP = soft(qAll('/api/cars/statement', { plate })); const fileP = soft(qAll('/api/cars/file', { plate }));
  const tgP = soft(qAll('/api/target/car', { plate })); const movP = qAll('/api/vehicle/movement', { plate }).catch(() => null);
  const safP = qAll('/api/vehicle/safety', { plate }).catch(() => null);
  const [k, daily, dd, mix, fleet] = await Promise.all([
    qAll('/api/vehicle/kpis', { plate }), qAll('/api/vehicle/daily', { plate }),
    qAll('/api/vehicle/drivers-detail', { plate }), qAll('/api/vehicle/mix', { plate }),
    qAll('/api/kpis').catch(() => null),
  ]);
  if (!on()) return;
  vovTiles(AKB, k, fleet, { daily });
  vovIdentityLine(root, k);
  vovDays(bookP.body, fixP.body, daily);
  vovWho(whoP.body, dd);
  vovChannels(chanP.body, mix);
  vovPaid(paidP.body, mix);
  vovHours(hourP.body, mix);
  const drawFile = async (again) => {
    const [st, f] = again ? await Promise.all([soft(qAll('/api/cars/statement', { plate })), soft(qAll('/api/cars/file', { plate }))]) : await Promise.all([stP, fileP]);
    if (!on()) return null;
    fileHost.innerHTML = '';
    statementPanel(fileHost, st); ownershipPanel(fileHost, f, () => drawFile(true)); papersPanel(fileHost, f, () => drawFile(true));
    historyPanel(fileHost, f, st?.from ? st : null);
    revenueByDay(earnP.body, st);
    const tg = await tgP; if (!on()) return null;
    vovTiles(AKB, k, fleet, { daily, st, f, tg }); vovUse(useP.body, k, tg, daily);
    AKB.vHost.innerHTML = '';
    if (!st?._err) verdict(AKB.vHost, firstLine({ prof, st, f: f?._err ? null : f, when: windowLabel() }));
    return st;
  };
  const [st, mv, sf] = await Promise.all([drawFile(false), movP, safP]);
  if (!on()) return;
  vovVerdicts(verdP.body, mv, k);
  vovSafety(kindP.body, personP.body, sf, plate);
  vovAbsence(root, k, mv, dd);
}
/* The name Driving safety prints for the same figure. */
const RATE = 'Driving alerts per 100 km';
const allNull = (k) => ['utilisation', 'hours_online', 'hours_on_trip', 'earnings_per_hour', 'trips_per_online_hour'].every((f) => k[f] == null);
/* WHY the utilisation figures are absent — the true reason, of three (CAL-T9,
   2026-12-17). The tile said "no utilisation report in this window covers this
   vehicle" for every car on every window, which says a report exists for other
   windows. None does: vehicle_utilisation has held no row ever on production
   (measured 2026-12-17), because nothing the collector reads writes it. The
   route now says whether the table holds anything at all (utilisation_feed),
   and only when it does is the window the reason. */
const utilAbsent = (k) => (k.utilisation_feed === false ? 'no source reports a car\u2019s online hours'
  : allNull(k) ? 'no report in these dates covers this car' : 'the report for this car has hours and no share');
/* Idle days are counted from the tracker's own days, so where it reported on
   11 days of 24 the figure is at least that many (audit, vehicle 11). */
const trackedDays = (daily) => (daily || []).filter((d) => +d.fixes > 0).length;
function vovTiles(AKB, k, fleet, { daily = null, st = undefined, f = null, tg = null } = {}) {
  AKB.tilesHost.innerHTML = '';
  const a = alertRateFigure(k);
  const seen = trackedDays((daily || []).filter((d) => String(d.day).slice(0, 10) < dubaiDay()));
  const fr = fleet?.revenue_per_km != null ? Number(fleet.revenue_per_km) : null;
  const profit = lineOf(st?.car, 'profit'); const net = lineOf(st?.car, 'net');
  const waits = st?.car?.so_far?.missing?.length || 0;
  const pr = f?.papers ? Object.values(f.papers.papers) : null;
  const next = (pr || []).filter((x) => x.to && !x.exception).sort((x, y) => (x.to < y.to ? -1 : 1))[0] || null;
  const tt = tg && !tg._err && !tg.why ? tg.totals : null;
  const tiles = [
    st === undefined ? { label: T.NET_REVENUE, hero: true, na: 'being worked out' }
      : profit?.value != null ? { label: T.CAR_PROFIT, hero: true, value: aed(profit.value), sub: `of ${aed(net.value)} ${T.NET_REVENUE}` }
        : net?.value != null ? { label: T.NET_REVENUE, hero: true, value: aed(net.value), sub: waits ? `${T.CAR_PROFIT} waits for ${countOf(waits, 'line')} below` : st.car && !st.car.lines ? `${T.CAR_PROFIT}: ${NOT_SHOWN}` : `${T.CAR_PROFIT} is not known yet` }
          : { label: T.NET_REVENUE, hero: true, na: st?._err ? unread('/api/cars/statement', 'the statement could not be read') : st?.absent_reason || net?.absent_reason || (st?.car && !st.car.lines ? 'not shown to your role' : null) || 'no booking of this car carries money in these dates' },
    { label: 'Bookings', value: fmt(k.trips), sub: `on ${countOf(k.days_earning ?? k.days_worked ?? 0, 'day')} with money`
      + (k.telematics_journeys ? ` \u00b7 ${countOf(k.telematics_journeys, 'journey')} filed by FMS` : '') },
    k.measured_trips
      ? { label: 'Distance', value: `${fmt(k.km)} km`, sub: `${fmt(k.avg_km, 1)} km on average over ${countOf(k.measured_trips, 'booking')} with a distance` }
      : { label: 'Distance', na: 'no booking of this car carries a usable distance' },
    k.revenue_per_km != null
      ? { label: T.REVENUE_PER_KM, value: money(k.revenue_per_km),
        sub: `over the ${fmt(k.priced_km)} km of the bookings that carry both a fare and a distance`,
        ...(fr != null ? { delta: { value: Number(k.revenue_per_km) - fr, kind: 'gap', d: 2, of: `against the fleet's ${money(fr)}` } } : {}) }
      : { label: T.REVENUE_PER_KM, na: 'no booking of this car carries both a fare and a distance' },
    a.measured
      ? { label: 'Driving alerts per 100 km', value: a.text, sub: `${countOf(k.alerts, 'alert')}` + (k.alert_coverage?.basis ? ` \u00b7 ${k.alert_coverage.basis}` : '') }
      : { label: 'Driving alerts per 100 km', na: a.title || 'not measured in these dates' },
    /* ── the second row ── */
    f?._err || !f?.papers ? { label: 'Next paper due', na: !f ? 'being read' : f._err ? 'its papers could not be read' : f.end ? 'the car has left us' : 'the plate is not on our list of cars' }
      : next ? { label: 'Next paper due', value: dayY(next.to), sub: `${next.label}: ${low(dueWords(next))}` }
        : { label: 'Next paper due', na: 'no paper of this car has a date on record' },
    tt && tt.pct != null ? { label: 'Target attainment, last 7 days', value: pct(tt.pct, 1), sub: `${money(tt.earned)} of ${money(tt.plan)} over ${countOf(tt.days, 'settled day')}` }
      : { label: 'Target attainment, last 7 days', na: !tg ? 'being read' : tg._err ? unread('/api/target/car', 'the target could not be read') : tg.why || 'no settled day of the last 7 asked anything of it' },
    seen ? { label: 'Idle days', value: fmt(k.idle_days), sub: `of the ${countOf(seen, 'finished day')} the tracker reported: seen, and nothing booked` }
      : { label: 'Idle days', na: 'the tracker reported on no finished day of these dates' },
    k.completion_pct != null
      ? { label: 'Completion Rate', value: pct(k.completion_pct, 1), sub: `${fmt(k.completed)} of ${countOf(k.outcome_n, 'booking')} whose platform reports an outcome` }
      : { label: 'Completion Rate', na: 'no platform of this car reports an outcome' },
    k.utilisation != null
      ? { label: OPS.UTILIZATION, value: pct(k.utilisation * 100, 1), sub: 'share of its online time on a trip, as the platform reports it' }
      : { label: OPS.UTILIZATION, na: utilAbsent(k) },
  ];
  /* Two rows of five: the hero spans two of the band's six columns, so a sixth
     tile would wrap onto a line of its own. */
  const t = bandTiles(tiles).tiles;
  glance(AKB.tilesHost, t.slice(0, 5));
  AKB.band.querySelector('.vov-row2')?.remove();
  bandSecondRow(AKB, t.slice(5), 'vov-row2', null);
}
/* Use and targets: the class's target, the last seven settled days one by one,
   and the hours a report would carry. The band has the total. */
function vovUse(host, k, tg, daily) {
  host.innerHTML = '';
  if (!tg || tg._err) host.append(note(unread('/api/target/car', 'The daily target could not be read.', 'The daily target is not shown to your role.'), 'warn'));
  else if (tg.why) host.append(note(tg.why));
  else {
    const days = tg.days || [];
    if (days.length) host.append(tableFrom(days, [
      { label: 'Day', key: 'day', render: (r) => esc(r.label) }, { label: 'Target', key: 'plan', num: true, render: (r) => (r.counted ? esc(money(r.plan)) : '<span class="ent-off">not counted</span>') },
      { label: 'Made', key: 'earned', num: true, render: (r) => (r.earned == null ? '\u2014' : esc(money(r.earned))) },
      { label: 'Against the target', key: 'pct', num: true, render: (r) => (r.why ? `<span class="ent-off">${esc(r.why)}</span>` : r.pct == null ? '\u2014' : `${r.verdict === 'under' ? '\u25bc' : '\u25b2'} ${esc(pct(r.pct, 1))}`) },
    ], { cards: true, cardLead: 'day' }));
    host.append(el('p', 'cap', `The target counts what each platform paid for the day as the <a class="lnk" href="${href('target')}">Target page</a> does. It is not ${T.NET_REVENUE}.`));
  }
  const seen = trackedDays(daily);
  host.append(el('p', 'cap', esc(k.utilisation != null ? `${OPS.UTILIZATION} ${pct(k.utilisation * 100, 1)}: ${fmt(k.hours_on_trip, 1)} hours on a trip of ${fmt(k.hours_online, 1)} hours online; ${k.earnings_per_hour != null ? `${money(k.earnings_per_hour)} an online hour, ` : ''}${k.trips_per_online_hour != null ? `${fmt(k.trips_per_online_hour, 2)} bookings an online hour.` : ''}`
    : `Hours online, hours on a trip and money an online hour are not known: ${utilAbsent(k)}.`)
    + (seen ? ` The tracker reported on ${countOf(seen, 'day')} of these dates.` : '')));
}
/* The card's line gains what the two dropped tiles carried and it did not. */
function vovIdentityLine(root, k) {
  const facts = root.parentElement?.querySelector('.idcard .idfacts');
  if (!facts) return;
  const x = el('span');
  x.className = 'vov-range';
  /* hours_since_fix is the tracker's newest fix EVER, not the range's last
     (CAL-T7): said so, beside the range's count. */
  x.innerHTML = `<b>Tracker</b> ${fmt(k.fixes)} positions in these dates${k.hours_since_fix != null ? ` · the newest ${k.hours_since_fix < 48 ? `${fmt(k.hours_since_fix, 1)} hours` : countOf(Math.floor(k.hours_since_fix / 24), 'day')} ago` : ''}`
    + ` · ${countOf(k.drivers || 0, 'driver')} across ${countOf(k.platforms || 0, 'platform')}`;
  facts.append(x);
}
function vovDays(bookHost, fixHost, daily) {
  const byDay = new Map(daily.map((d) => [String(d.day).slice(0, 10), d]));
  const keys = daily.map((d) => String(d.day).slice(0, 10)).sort();
  if (!keys.length) { [bookHost, fixHost].forEach((h) => empty(h, 'Nothing on this car in these dates')); return; }
  const series = [];
  for (let t = Date.parse(`${keys[0]}T12:00:00Z`); t <= Date.parse(`${keys[keys.length - 1]}T12:00:00Z`); t += 864e5) {
    const key = dubaiDay(new Date(t));
    const d = byDay.get(key);
    const trips = d ? +d.trips || 0 : 0;
    const fixes = d ? +d.fixes || 0 : 0;
    series.push({ d: key, label: dayStr(key), trips, fixes, idle: !trips && fixes > 0 && key < dubaiDay(), none: !d });
  }
  bookHost.innerHTML = ''; fixHost.innerHTML = '';
  const b = el('div'); bookHost.append(b);
  gapBars(b, series, { x: 'd', y: 'trips', label: 'bookings', gapKey: 'idle', gapLabel: 'the tracker saw it and nothing was booked',
    color: '--mk-fill', onClick: (r) => { location.hash = href('day', r.d); } });
  const idle = series.filter((r) => r.idle);
  if (idle.length) {
    const c = el('p', 'cap');
    c.innerHTML = `${countOf(idle.length, 'day')} seen by the tracker with no booking on any platform: `
      + idle.map((r) => `<a class="lnk" href="${href('day', r.d)}">${esc(dayStr(r.d))}</a>`).join(', ')
      + '. That is the figure the Idle days tile counts. Today is not counted, it is not finished.';
    bookHost.append(c);
  }
  const f = el('div'); fixHost.append(f);
  gapBars(f, series, { x: 'd', y: 'fixes', label: 'positions', gapKey: 'none', gapLabel: 'no record of this car on this day',
    color: sourceToken('fms') || '--mk-fill' });
  fixHost.append(el('p', 'cap', `${fmt(series.reduce((a, r) => a + r.fixes, 0))} positions over ${countOf(series.filter((r) => r.fixes).length, 'day')}. `
    + 'The Movement tab draws them on a map.'));
}
function vovWho(host, dd) {
  host.innerHTML = '';
  if (!dd.totals.length) { host.append(note('Nobody had a booking in this car in these dates.')); return; }
  const box = el('div'); host.append(box);
  hbars(box, dd.totals.slice(0, 8).map((t) => ({ label: t.driver_name || t.driver_ext_id, n: t.trips, t })),
    { signed: false, color: '--mk-fill',
      shareOf: (x) => `${countOf(x.t.days || 0, 'day')}${x.t.revenue ? ` · ${money(x.t.revenue)}` : ''}`,
      onClick: (x) => { if (x.t.driver_ext_id) location.hash = href('driver', x.t.driver_ext_id); } });
  const sum = (f) => dd.totals.reduce((a, t) => a + (+f(t) || 0), 0);
  host.append(el('p', 'cap', esc(`${countOf(dd.totals.length, 'driver')}, ${countOf(sum((t) => t.trips), 'booking')} and ${fmt(sum((t) => t.km))} km in all${dd.totals.length > 8 ? '. These are the 8 with the most bookings; the Drivers tab has everyone' : ''}.`)));
}
/* Each platform's bookings and what they were charged, then the kind of ride
   in one set of names: "drop_off" and "pick_and_drop" were printed as the hotel
   spells them (audit, vehicle 4). */
const share = (n0, all) => (all ? pct((100 * n0) / all, 1) : '\u2014');
function named(rows, name) {
  const by = new Map();
  for (const r of rows) { if (!(+r.bookings > 0)) continue; const l = name(r.label); const x = by.get(l) || { label: l, n: 0, fares: null }; x.n += +r.bookings; if (r.revenue != null) x.fares = (x.fares || 0) + +r.revenue; by.set(l, x); }
  return [...by.values()].sort((a, b) => b.n - a.n);
}
const mixTable = (rows, what) => { const all = rows.reduce((a, r) => a + r.n, 0); const money0 = rows.reduce((a, r) => a + (r.fares || 0), 0);
  return tableFrom([...rows, ...(rows.length > 1 ? [{ label: 'Total', n: all, fares: money0 || null, total: true }] : [])], [
    { label: what, key: 'label', render: (r) => (r.total ? '<b>Total</b>' : esc(r.label)) }, { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Share', key: 'share', num: true, render: (r) => share(r.n, all) },
    { label: T.GROSS_REVENUE, key: 'fares', num: true, absent: 'none of these bookings reports a fare', render: (r) => (r.fares == null ? '<span class="ent-off">none reported</span>' : esc(money(r.fares))) },
  ], { cards: true, cardLead: 'label' }); };
function vovChannels(host, mix) {
  host.innerHTML = '';
  const plat = (mix.platform || []).filter((r) => (+r.bookings || 0) > 0);
  const tracked = (mix.platform || []).filter((r) => !(+r.bookings > 0)).reduce((a, r) => a + (+r.n || 0), 0);
  if (!plat.length) { host.append(note('No booking on any platform in these dates.')); return; }
  const box = el('div'); host.append(box);
  hbars(box, plat.map((r) => ({ label: sourceLabel(r.label), n: +r.bookings, plat: r.label, fares: r.revenue })), {
    signed: false, colorFor: (x) => sourceToken(x.plat) || '--mk-fill',
    shareOf: (x) => (x.fares != null && +x.fares > 0 ? `${money(x.fares)} ${T.GROSS_REVENUE}` : 'no fare reported') });
  if (tracked) host.append(el('p', 'cap', `${countOf(tracked, 'journey')} the tracker filed ${tracked === 1 ? 'is not a booking and is' : 'are not bookings and are'} counted on no platform here.`));
  const kinds = named(mix.product || [], (l) => (l === 'unknown' ? 'Not reported' : carType(null, l)));
  host.append(el('h4', 'sub', 'The kind of ride or car'));
  if (kinds.length) host.append(mixTable(kinds, 'Kind')); else host.append(note('No booking reports a kind of ride.'));
}
function vovPaid(host, mix) {
  host.innerHTML = '';
  const paid = named(mix.payment || [], (l) => (l === 'unknown' ? 'No payment method given' : paidBy(null, l)));
  if (!paid.length) { host.append(note('No booking on this car in these dates.')); return; }
  host.append(mixTable(paid, 'Paid by'), el('p', 'cap', `${T.GROSS_REVENUE} here is the fares these bookings report. A booking that reports none is in the count and not in the amount.`));
}
function vovHours(host, mix) {
  host.innerHTML = '';
  const hs = mix.hours || [];
  if (!hs.length) { empty(host, 'No trip record in this window'); return; }
  const by = new Map(hs.map((h) => [+h.h, +h.trips || 0]));
  const box = el('div'); host.append(box);
  barChart(box, Array.from({ length: 24 }, (_, h) => ({ h: String(h).padStart(2, '0'), n: by.get(h) || 0 })),
    { x: 'h', y: 'n', label: 'bookings and journeys', color: '--mk-fill' });
  host.append(el('p', 'cap', 'Bookings and the tracker\u2019s journeys together. This count does not split them.'));
}
/* THE TWO RECORDS OF JOURNEYS. The card said "0 telematics journeys" while this
   panel counted 71 (audit, vehicle 3): FMS files journeys of its own, and the
   app works out journeys from the seat sensor of either tracker. Said here in
   one line, with both counts. */
function vovVerdicts(host, mv, k) {
  host.innerHTML = '';
  const bv = mv?.by_verdict || [];
  if (!mv) { host.append(note(unread('/api/vehicle/movement', 'The movement record could not be read.', 'The movement record is not shown to your role.'))); return; }
  if (!bv.length) { host.append(note('No journey with somebody in the seat was seen on this car in these dates.')); return; }
  const box = el('div'); host.append(box);
  hbars(box, bv.map((r) => ({ label: verdictLabel(r.verdict), n: +r.n || 0, km: r.km, min: r.minutes, v: r.verdict })), {
    signed: false, color: '--mk-fill', shareOf: (x) => `${fmt(x.km)} km \u00b7 ${fmt(x.min)} min`,
    onClick: (x) => { location.hash = href('segments', 'verdict', x.v); } });
  const sum = (f) => bv.reduce((a, r) => a + (+f(r) || 0), 0);
  const filed = k?.telematics_journeys;
  host.append(el('p', 'cap', esc(`${countOf(sum((r) => r.n), 'journey')}, ${fmt(sum((r) => r.km))} km in all. They are worked out from the seat sensor, and a ride two trackers saw is counted once.`
    + (filed != null ? ` FMS files journeys of its own as well: ${fmt(filed)} on this car in these dates. The two are separate records.` : ''))));
}
function vovSafety(kindHost, personHost, sf, plate) {
  kindHost.innerHTML = ''; personHost.innerHTML = '';
  if (!sf) { kindHost.append(note(unread('/api/vehicle/safety', 'The safety record could not be read.', 'The safety record is not shown to your role.'))); personHost.append(note(unread('/api/vehicle/safety', 'The safety record could not be read.', 'The safety record is not shown to your role.'))); return; }
  const types = sf.by_type || [];
  if (!types.length) kindHost.append(note('No driving alert on this car in these dates.'));
  else {
    const box = el('div'); kindHost.append(box);
    hbars(box, types.map((r) => ({ label: r.device === true ? `${typeLabel(r.alert_type)} (tracker fault)` : typeLabel(r.alert_type), n: +r.n || 0, device: r.device === true })), {
      signed: false, colorFor: (x) => (x.device ? '--ink' : (sourceToken('fms') || '--mk-fill')),
      onClick: () => { location.hash = href('vehicle', plate, 'safety'); } });
  }
  /* Rated as #safety rates people: over at least 200 booked km, worst
     first. On production one person here read 287.7 per 100 km over 57 km,
     drawn longest of three — a rate over so little means nothing, and
     #safety would not have rated it. They are counted in words below. */
  const KM = 200;
  const all = (sf.by_driver || []).filter((r) => r.per_100km != null && r.driver_ext_id);
  const ppl = all.filter((r) => +(r.booked_km ?? r.km) >= KM).sort((a, b) => +b.per_100km - +a.per_100km);
  const under = all.length - ppl.length;
  if (!ppl.length) personHost.append(note(all.length ? `Nobody on this car drove ${fmt(KM)} booked km or more, so nobody is rated — a rate over so little means nothing.`
    : 'No person on this car has a rate to show — no driving event, or no booked distance to rate it over.'));
  else {
    const box = el('div'); personHost.append(box);
    hbars(box, ppl.map((r) => ({ label: r.driver_name, n: +r.per_100km, id: r.driver_ext_id, km: r.booked_km ?? r.km })), {
      signed: false, color: '--mk-fill', valueFmt: (v) => fmt(v, 1), shareOf: (x) => `over ${fmt(x.km)} km`,
      onClick: () => { location.hash = href('vehicle', plate, 'safety'); } });
  }
  if (under && ppl.length) personHost.append(el('p', 'cap', `${countOf(under, 'person', 'people')} under ${fmt(KM)} booked km on this car ${under === 1 ? 'is' : 'are'} not rated; the Safety tab lists everyone.`));
}
function vovAbsence(root, k, mv, dd) {
  /* `partial` is the reconciler's word for a journey whose telemetry has a
     hole, so it cannot be judged (api/server.js); counted once per ride from
     by_verdict, not from the capped segment list. */
  const bv = mv?.by_verdict || [];
  const allJ = bv.reduce((a, r) => a + (+r.n || 0), 0);
  const cut = +(bv.find((r) => r.verdict === 'partial')?.n || 0);
  const cells = [
    ...(k.drivers ? [{ label: 'Whether its drivers are that many people', fig: null, none: `${fmt(k.drivers)} counted`,
      why: `Two accounts the person register has joined are one driver; two it has not joined count twice. The list of drivers holds ${countOf((dd.totals || []).length, 'account')}.` }] : []),
  ];
  if (allJ) cells.push({ label: 'Journeys cut by a gap in the tracker', hl: cut > 0, fig: cut ? `${fmt(cut)} of ${fmt(allJ)}` : null, none: 'None',
    why: cut ? 'The tracker went quiet during the journey, so it could not be judged either way.' : 'The tracker followed every journey to its end.' });
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, cells);
  pageFoot({ colophon: [windowLabel(), 'one car'] }, root);
}

/* ── tab: drivers ────────────────────────────────────────────────────────── */
/* Under the page contract (plan §4 #vehicle/drivers): restyled only — both
   custody tables, every column and sort kept; a platform is a swatch beside
   an ink label, never coloured text. */
const chanCell = (p) => (`<span class="pchip">${swatch(p)}${esc(sourceLabel(p))}</span>`);
/* The rule is the custody fold's own (sql/schema_v137.sql, is_primary). */
const MAIN_RULE = 'The driver with the most bookings in this car that day. If two had the same number, the one whose first booking came first.';
async function tabDrivers(root, plate) {
  const tot = panel('Drivers of this car', 'Totals for these dates. Click a name to open that driver.'); root.append(tot.panel);
  const tl = panel('Who had it, day by day', 'More than one row on a day means the car changed hands.'); root.append(tl.panel);
  [tot.body, tl.body].forEach(loading);
  const dd = await qAll('/api/vehicle/drivers-detail', { plate });

  tot.body.innerHTML = '';
  if (!dd.totals.length) { tot.body.append(note('Nobody had a booking in this car in these dates.')); }
  else {
    const t = tableFrom(dd.totals, [
      { label: 'Driver', key: 'driver_name',
        render: (r) => entity('driver', r.driver_ext_id, r.driver_name || r.driver_ext_id) },
      /* One human, several platform accounts. This table used to list Muhammad
         Khalid twice — once per provider id — with his work split between the
         rows and neither of them right. It folds by person now, and says how
         many accounts the row stands for so the fold is visible rather than
         something the reader has to take on trust. */
      { label: 'Accounts', key: 'driver_ids',
        render: (r) => ((r.driver_ids || []).length > 1
          ? `<span title="${esc((r.driver_ids || []).join(', '))}">${fmt(r.driver_ids.length)}`
            + (` · ${(r.platforms || []).map(chanCell).join(' ')}</span>`)
          : (r.platforms || []).length ? (r.platforms || []).map(chanCell).join(' ')
            : `<span class="dim">${esc((r.platforms || []).map(sourceLabel).join(', ')) || '1'}</span>`) },
      { label: 'Days', key: 'days', num: true },
      { label: 'Days as main driver', key: 'primary_days', num: true, hint: MAIN_RULE },
      { label: 'Bookings', key: 'trips', num: true },
      { label: 'Distance (km)', key: 'km', num: true, render: (r) => fmt(r.km) },
      { label: T.GROSS_REVENUE, key: 'revenue', num: true, absent: UBER_FARE,
        render: (r) => (r.revenue ? money(r.revenue) : '—') },
      { label: 'From and to', key: 'last_day',
        sortValue: (r) => (r.last_day ? Date.parse(r.last_day) : null),
        render: (r) => `${dateStr(r.first_day)} to ${dateStr(r.last_day)}` },
    ], { sortable: true, sortId: 'vcust', defaultSort: { key: 'trips', dir: 'desc' } });
    tot.body.append(t);
  }

  tl.body.innerHTML = '';
  tl.body.append(tableFrom(dd.days.slice(0, 120), [
    { label: 'Day', key: 'day', render: (r) => dayStr(r.day) },
    { label: 'Driver', key: 'driver_name',
      render: (r) => entity('driver', r.driver_ext_id, r.driver_name || r.driver_ext_id) },
    { label: 'Platform', key: 'platform', render: (r) => (chanCell(r.platform)) },
    { label: 'Bookings', key: 'trips', num: true },
    { label: 'Distance (km)', key: 'km', num: true, render: (r) => fmt(r.km) },
    { label: 'First', key: '_a', render: (r) => timeStr(r.first_trip_at) },
    { label: 'Last', key: '_b', render: (r) => timeStr(r.last_trip_at) },
    { label: 'Main driver that day', key: 'is_primary', hint: MAIN_RULE, render: (r) => (r.is_primary ? 'Yes' : '<span class="dim">no</span>') },
  ], { sortable: true, sortId: 'vcustdays', defaultSort: { key: 'day', dir: 'desc' } }));
  /* A table that ends on exactly 120 rows is a table somebody cut, and nothing
     here said so — on a car with a year of custody that is four months of days
     silently missing from the bottom of the list. */
  if (dd.days.length > 120) {
    tl.body.append(el('p', 'cap',
      `The 120 most recent of ${countOf(dd.days.length, 'day')} on which somebody had this `
      + 'car. Sort by Day ascending to reach the earliest of them.'));
  }
  tl.body.append(el('p', 'cap', esc(`Main driver that day: ${MAIN_RULE.charAt(0).toLowerCase()}${MAIN_RULE.slice(1)}`)));
  pageFoot({ colophon: [windowLabel(), countOf(dd.totals.length, 'driver')] }, root);
}

/* ── tab: movement ───────────────────────────────────────────────────────── */
/* Under the page contract (plan §4 #vehicle/movement): restyled only — the
   map, the day picker and its ?day= address, the four day tiles, the verdict
   bars and all three tables kept. The verdict bars go to the job token (a
   verdict is not a channel); a verdict is an outline chip, and only
   "unauthorized" keeps the negative token, as text; the seat and confidence
   tags are outline chips. The map's line colours are map.js's and change
   with #map. */
const verdictChip = (v) => (v === 'unauthorized'
  ? `<span class="pill" style="color:var(--sem-neg)">${esc(verdictLabel(v))}</span>` : pill(esc(verdictLabel(v))));
async function tabMovement(root, plate) {
  const ctl = el('div', 'toolbar');
  ctl.innerHTML = `<label class="cap" for="vDay">Replay a day</label>
    <select id="vDay" class="btn"></select>
    <span class="cap" id="vDayNote"></span>`;
  root.append(ctl);
  const mapP = panel('Where it went', 'Straight lines join consecutive fixes; a long gap breaks the line rather than inventing a route.');
  mapP.panel.classList.add('mapwrap'); root.append(mapP.panel);
  const node = el('div', 'mapnode'); mapP.body.append(node);
  const stat = el('div'); mapP.body.append(stat);
  const g = el('div', 'grid g2'); root.append(g);
  /* The four tiles above are ONE replayed day; these four panels are the whole
     window. They sat on one screen with nothing to say the periods differ. */
  const verd = panel('Journeys vs bookings (all the dates above)',
    'Each journey with somebody in the seat, checked against our bookings. Not only the day on the map.');
  g.append(verd.panel);
  const park = panel('Where it parks (whole window)',
    'Places the car stood still: depot, rank, or somebody’s street.');
  g.append(park.panel);
  const seg = panel('Movement periods (whole window)', 'Newest first'); root.append(seg.panel);
  [verd.body, park.body, seg.body].forEach(loading);

  const mv = await qAll('/api/vehicle/movement', { plate });
  const map = await makeMap(node, { zoom: 10 });

  /* The replay dropdown is built from days that already have stored fixes, so
     the day currently in progress is either missing or half-there. An operator
     asking "where is this car" needs the newest fixes regardless of which day
     they fall on — this is what the Live page's breadcrumb modal used to give
     and had no other home. */
  const now = panel('Most recent fixes', 'Newest first, whatever day they fall on — the replay above is by completed day');
  root.append(now.panel); loading(now.body);
  qAll('/api/track', { plate }).then((track) => {
    now.body.innerHTML = '';
    if (!track.length) {
      const tripsTab = plate ? href('vehicle', plate, 'trips') : null;
      const n = el('div', 'note');
      n.innerHTML = 'No GPS fix has ever been stored for this plate — this car carries no tracker we '
        + 'can read, which is a different thing from a tracker that has gone quiet.'
        + (tripsTab ? ` Its bookings are still on the <a class="lnk" href="${tripsTab}">Trips tab</a>.` : '');
      return now.body.append(n);
    }
    const recent = track.slice(-40).reverse();
    const age = Math.round((Date.now() - Date.parse(recent[0].captured_at)) / 60000);
    now.body.append(el('p', 'cap', age < 60
      ? `Last position ${countOf(age, 'minute')} ago — CABMAN polls every five minutes.`
      : `Last position ${dtStr(recent[0].captured_at)}. This tracker is not currently reporting.`));
    now.body.append(tableFrom(recent, [
      { label: 'Time', key: 'captured_at', render: (r) => `${dateStr(r.captured_at)} ${timeStr(r.captured_at)}` },
      /* The tracker's own word for the fix, which the payload has always
         carried and this table threw away. It is also the answer to the column
         beside it — see trackerState in ui.js. */
      trackerState, trackerSpeed,
      { label: 'Seat', key: 'seat_occupied', render: (r) => (r.seat_occupied == null
        ? '<span class="tag dim">not reported</span>'
        : r.seat_occupied ? (pill('occupied')) : '<span class="tag">empty</span>') },
      { label: 'Ignition', key: 'ignition', render: (r) => (r.ignition == null ? '—' : r.ignition ? 'on' : 'off') },
      /* Six decimals, not sixteen — the same precision the parked-cluster
         table three panels down uses, so two tables on one page stop printing
         the same coordinate two different ways. Six decimals is about 11cm,
         which is finer than any of these feeds can resolve. */
      { label: 'Position', key: 'lat', num: true,
        render: (r) => (r.lat == null ? '—'
          : `<span class="plate">${(+r.lat).toFixed(6)}, ${(+r.lng).toFixed(6)}</span>`) },
      { label: 'Source', key: 'source', render: (r) => esc(sourceLabel(r.source)) },
    ], { compact: true, sortable: true, sortId: 'track', defaultSort: { key: 'captured_at', dir: 'desc' } }));
    const sn = stillNote(recent);
    if (sn) now.body.append(sn);
  }).catch(() => { now.body.innerHTML = ''; now.body.append(note('Telemetry could not be read.')); });
  let layer = null;

  const sel = ctl.querySelector('#vDay');
  /* "119 fixes" here against "108" on the replay KPI for the same day: this
     count is every stored row and the replay counts the ones with coordinates,
     because a fix with no lock cannot be drawn. Named as stored rows so the two
     read as the different things they are. */
  sel.innerHTML = mv.days.map((d) => `<option value="${esc(String(d.day).slice(0, 10))}">${
    esc(dateStr(d.day))} · ${fmt(d.fixes)} stored fixes</option>`).join('')
    || '<option value="">no replayable days</option>';

  const showParking = () => {
    if (layer) { map.removeLayer(layer); layer = null; }
    layer = L.layerGroup().addTo(map);
    const pts = [];
    mv.parked.forEach((s) => {
      L.circleMarker([s.lat, s.lng], { radius: 5 + Math.min(10, Math.sqrt(s.fixes)), color: css('--s5'),
        weight: 1.5, fill: false, dashArray: '3,3', opacity: .7 }).addTo(layer)
        .bindTooltip(`Stationary across ${s.fixes} fixes`, { direction: 'top' });
      pts.push([s.lat, s.lng]);
    });
    fitTo(map, pts, { maxZoom: 14 });
    stat.innerHTML = '';
    stat.append(el('p', 'cap', mv.parked.length
      ? `${mv.parked.length} places this car stood still. Pick a day above to replay its route instead.`
      : 'No stationary clusters recorded. Pick a day above to replay a route.'));
  };

  const showDay = async (day) => {
    if (!day) return showParking();
    if (layer) { map.removeLayer(layer); layer = null; }
    stat.innerHTML = '<div class="skel">Loading…</div>';
    const j = await qAll('/api/map/journey', { plate, day });
    stat.innerHTML = '';
    if (!j.fixes) { stat.append(note(`No GPS fixes stored for ${plate} on ${day}.`)); return showParking(); }
    layer = renderJourney(map, j);
    stat.append(el('div', '', dayLegend(j)));   // the line says passenger, booking or empty (map.js)
    // Headed with the day, because these four tiles are one date and the four
    // panels below them are the whole window.
    stat.append(el('p', 'cap', `Everything in these four tiles is ${dateStr(`${day}T12:00:00`)} alone.`));
    /* Under the page contract a tile that could not be measured is ABSENT
       WITH ITS REASON, not a bare dash: "With passenger" when no fix carried
       a seat reading, and "Driver" when no custody record names anybody that
       day (/api/map/journey reads vehicle_driver_day). Untoned. A reason
       prints in the value slot only on a glance tile (kpiTile gates `na` on
       the flag), so the row is one — with no hero: it is not the 00 band. */
    const dayRow = (tiles) => {
      const row = el('div', 'kpis glance');
      row.innerHTML = kpiTiles(bandTiles(tiles.map((t) => (t.label === 'Driver' && !j.driver
        ? { label: 'Driver', na: 'no custody record names who held the car that day' } : t))).tiles
        .map((t) => ({ ...t, glance: true, hero: false })));
      return row;
    };
    stat.append(dayRow([
      { label: 'Fixes with a position', value: fmt(j.fixes),
        sub: 'five-minute samples that carry coordinates — the picker above counts stored rows, '
          + 'including any with no satellite lock' },
      { label: 'Distance', value: `${fmt(j.distance_km)} km`, sub: 'between consecutive fixes' },
      /* Null, not zero, where no fix carried a seat reading. When FMS had no
         seat reading, an FMS-tracked plate showed "0 km · 0% of the day" — a
         positive claim that it drove empty — on days it ran fifteen bookings.
         Since 2026-09-23 FMS's live seat count is a reading, so the figure
         names the provider that measured it; on the two cars with both
         trackers each provider's figure is shown under its own name and the
         two are not added, for the reason the response states. */
      j.occupancy_reported && j.occupied_km != null
        ? { label: 'With passenger', value: `${fmt(j.occupied_km)} km`,
          sub: (j.occupancy_measured_km
            ? `${Math.round((j.occupied_km / j.occupancy_measured_km) * 100)}% of the distance where occupancy was measured`
            : 'measured')
            + (j.occupancy_source ? ` · by ${j.occupancy_source}` : '') }
        : j.occupancy_reported
          ? { label: 'With passenger', value: 'per provider',
            sub: `${(j.occupancy_by_source || []).map((o) => `${o.label} ${fmt(o.occupied_km)} km`).join(' · ')}. `
              + (j.occupancy_note || '') }
          : { label: 'With passenger', value: '—',
            sub: 'no fix this day carried a seat reading from CABMAN DT or FMS, so occupancy was never measured' },
      { label: 'Driver', html: j.driver ? entity('driver', j.driver_id, j.driver) : '—',
        sub: j.driver_trips != null ? `${fmt(j.driver_trips)} trips that day` : 'from the trip record' },
    ]));
  };

  sel.onchange = (e) => showDay(e.target.value);
  /* Every trip row in the app deep-links here with ?day= — the replay of THIS
     vehicle on THAT trip's day. Honoured only when the day is actually
     replayable; an address asking for a day with no stored fixes falls back to
     the newest one, exactly as if no day had been asked for. */
  const asked = parseHash().day;
  if (asked && mv.days.some((d) => String(d.day).slice(0, 10) === asked)) sel.value = asked;
  if (mv.days.length) await showDay(sel.value); else showParking();

  verd.body.innerHTML = '';
  if (!mv.by_verdict.length) verd.body.append(note('No movement periods derived yet. These come from the occupancy analysis, which needs a seat reading — CABMAN DT’s pad, FMS’s live seat count or FMS’s journeys — alongside the trip feed.'));
  else {
    /* Each bar counts a ride once across providers (the server's rule, stated
       under the bars); each provider's own segment count follows. */
    hbars(verd.body, mv.by_verdict.map((v) => ({ label: verdictLabel(v.verdict), n: v.n, km: v.km, min: v.minutes })),
      { label: 'label', value: 'n', signed: false, color: '--mk-fill', shareOf: (x) => `${fmt(x.km)} km \u00b7 ${fmt(x.min)} min` });
    verd.body.append(el('p', 'cap', esc(`${countOf(mv.by_verdict.reduce((a, v) => a + (+v.n || 0), 0), 'journey')}, ${fmt(mv.by_verdict.reduce((a, v) => a + (+v.km || 0), 0))} km in all.`)));
    const un = mv.by_verdict.find((v) => v.verdict === 'unauthorized');
    if (un) {
      const bs = un.by_source || {};
      verd.body.append(el('p', 'cap',
        `${countOf(un.n, 'period')} covering ${fmt(un.km)} km had the seat occupied and the `
        + 'car moving with no booking on any channel, a ride counted once across providers. '
        + `Segments by provider: CABMAN DT ${fmt(bs.cabman || 0)}, FMS live seat count `
        + `${fmt(bs.fms_live || 0)}, FMS trip seat count ${fmt(bs.fms_trip || 0)}.`));
    }
    if (mv.dedupe_rule) verd.body.append(el('p', 'cap', mv.dedupe_rule));
  }

  park.body.innerHTML = '';
  const parkShown = mv.parked.slice(0, 12);
  park.body.append(tableFrom(parkShown, [
    /* The area first (FIXLIST V10); the coordinates stay, smaller, because
       two spots in one area are told apart only by them. */
    { label: 'Area', key: '_area', sortValue: (r) => r.place?.area || '',
      render: (r) => (r.place?.area ? esc(r.place.area)
        : '<span class="ent-off" title="no trip in the fleet\u2019s history has named this half-kilometre cell">not named</span>') },
    // Six decimals, matching the fix table above — the two printed the same
    // kind of coordinate at three decimals and at sixteen on one page.
    { label: 'Location', key: 'lat', num: true,
      render: (r) => `<span class="plate dim">${(+r.lat).toFixed(6)}, ${(+r.lng).toFixed(6)}</span>` },
    { label: 'Fixes', key: 'fixes', num: true },
    /* Measured from the gap to the next fix, not fixes × 5 min (FIXLIST V5):
       a parked CABMAN car reports about hourly and read 21 h for ~277. */
    { label: 'Hours', key: 'hours', num: true, render: (r) => (r.hours == null ? '—' : fmt(r.hours, 1)) },
  ], { compact: true, sortable: true, sortId: 'parked', defaultSort: { key: 'hours', dir: 'desc' } }));
  park.body.append(el('p', 'cap',
    'Hours are the time between a fix here and the car\'s next one, counted in full when the next fix is still '
    + 'standing at the same spot and at most five minutes when it is not — so a gap the car may have spent '
    + 'elsewhere is never claimed. A car can stand longer than this says, not shorter.'
    + (mv.parked.length > parkShown.length
      ? ` Showing the ${fmt(parkShown.length)} longest of ${countOf(mv.parked.length, 'spot')}.`
      : '')));

  seg.body.innerHTML = '';
  /* Every row here is an accusation or an exoneration, and until now it was
     dead text: the verdict pill said "unauthorized" and there was nowhere to
     go to find out why. The start time is the segment's address. */
  const segShown = mv.segments.slice(0, 60);
  const anyReason = mv.segments.some((r) => r.verdict_reason);
  /* An empty table here fell through to tableFrom's default, "No data for this
     range yet" — which on a page that has just drawn a map of this vehicle's
     parking is simply confusing. A segment is built from a RUN of fixes with
     the seat occupied; a car that was tracked all month and never carried
     anybody produces none, and that is the answer rather than a gap. It says
     what IS held instead, so the reader can tell the two apart. */
  if (!mv.segments.length) {
    empty(seg.body, mv.days.length
      ? `No occupancy interval was built for ${plate} in this window. `
        + `${countOf(mv.days.length, 'day')} of fixes ${plural(mv.days.length, 'is', 'are')} stored and `
        + `${countOf(mv.parked.length, 'stationary period')} `
        + `${plural(mv.parked.length, 'was', 'were')} found — the tracker was reporting; `
        + 'it never saw a run of fixes with the seat occupied, and FMS filed no journey with a '
        + 'seat count here that the reconciler has judged.'
      : `No telemetry at all is stored for ${plate} in this window, and no FMS journey here has `
        + 'been judged, so nothing could be built. Missing days says whether CABMAN DT and FMS '
        + 'were running.');
  } else seg.body.append(tableFrom(segShown, [
    { label: 'Started', key: 'started_at',
      render: (r) => `<a href="${href('segment', plate, r.started_at, r.source ? { source: r.source } : null)}">${esc(`${dateStr(r.started_at)} ${timeStr(r.started_at)}`)}</a>` },
    { label: 'Ended', key: 'ended_at', render: (r) => timeStr(r.ended_at) },
    /* Which provider saw it. From 2026-09-23 one ride on an FMS car is
       normally two rows — FMS's live count and FMS's journey — each with its
       own start and end. */
    { label: 'Provider', key: 'source', render: (r) => esc(segSourceLabel(r))
      + (r.passengers != null ? `<span class="dim"> · ${fmt(r.passengers)} aboard</span>` : '') },
    { label: 'Minutes', key: 'duration_min', num: true },
    { label: 'Distance (km)', key: 'distance_km', num: true, render: (r) => fmt(r.distance_km, 1) },
    { label: 'Top speed', key: 'top_speed', num: true, render: (r) => (r.top_speed ? `${fmt(r.top_speed)} km/h` : '—') },
    { label: 'Matched to', key: 'verdict', render: (r) => (verdictChip(r.verdict)) },
    /* The reason. Without it a verdict is an assertion, and this table was
       strictly poorer than the SAME rows on #segments, which has carried the
       reason and the unreadable-channel list since it was built. */
    ...(anyReason ? [{ label: 'Why', key: 'verdict_reason',
      render: (r) => (r.verdict_reason
        ? `<span class="wrap dim" title="${esc(r.verdict_reason)}">${esc(String(r.verdict_reason).slice(0, 90))}${
          String(r.verdict_reason).length > 90 ? '…' : ''}</span>`
        : '<span class="ent-off" title="judged by a version of the reconciler that did not write one down">no reason recorded</span>') }] : []),
    { label: 'Matched', key: 'matched_platform',
      render: (r) => (r.matched_platform ? esc(sourceLabel(r.matched_platform))
        : '<span class="ent-off" title="no booking on any collected channel overlaps this interval">no booking matched</span>') },
    { label: 'Confidence', key: 'low_confidence',
      render: (r) => {
        if (!r.low_confidence) return '<span class="tag dim">ok</span>';
        const out = asList(r.unavailable_sources).map(sourceLabel);
        return `<span class="pill" title="${esc(out.length
          ? `unreadable when this was judged: ${out.join(', ')}`
          : 'a revenue channel was unreadable when this was judged')}">blind${
          out.length ? ` · ${esc(out.join(', '))}` : ''}</span>`;
      } },
  ], { sortable: true, sortId: 'vsegs', defaultSort: { key: 'started_at', dir: 'desc' } }));
  if (mv.segments.length > 60) seg.body.append(el('p', 'cap',
    `Showing 60 of ${fmt(mv.segments.length)} movement periods. `
    + `<a href="${href('segments', 'plate', plate)}">All of them, one kind at a time</a>.`));
  else if (mv.segments.length) seg.body.append(el('p', 'cap',
    `<a href="${href('segments', 'plate', plate)}">The same journeys, with the evidence for each</a>.`));
  pageFoot({ colophon: [windowLabel(), countOf(mv.days.length, 'replayable day')] }, root);
}

/* ── tab: safety ─────────────────────────────────────────────────────────── */
/* ── earnings ──────────────────────────────────────────────────────────────
   This car showed AED 525 against 266 trips and 3,586 km, and the number was
   not wrong — it was the sum of the fares on ten hotel bookings, the only
   trips in the set that carry a price. The other 256 were Uber, which reports
   no fare per trip and pays the DRIVER weekly instead, so the money existed
   and simply had no route to a vehicle page.

   Two columns, never one. The fares are measured: a rider paid that, for that
   trip. The attributed figure is a share of a driver's net payout, after the
   platform's commission, split across the vehicles that driver was holding.
   They are different quantities and adding them would produce a third that
   means nothing — so the page shows both, says which is which, and shows what
   share of the bookings each one covers. */
/* THE MONEY IN DETAIL — the Earnings tab, folded at the end of the Overview
   (audit, vehicle 1). Every tile, table and chart of it is kept. The names are
   the shared ones: Fares, and Share of driver payouts for what was "Attributed
   pay". Read when it is opened, or at once from the tab's old address. */
function moneyInDetail(root, plate, open) {
  const f = el('details', 'fold panel'); f.dataset.panel = 'veh-money';
  f.append(el('summary', null, 'The money in detail: fares and the share of driver payouts, by platform, by driver and by day'));
  const body = el('div', 'stack'); f.append(body); root.append(f);
  let asked = false;
  const read1 = () => { if (asked) return; asked = true; loading(body); drawMoney(body, plate).catch((e) => { asked = false; body.innerHTML = ''; body.append(note(`These figures could not be read: ${e.message}`, 'warn')); }); };
  f.addEventListener('toggle', () => { if (f.open) read1(); });
  if (open) { f.open = true; read1(); }
}
const SHARE = 'Share of driver payouts';
async function drawMoney(root, plate) {
  const e = await qAll('/api/vehicle/earnings', { plate });
  const t = e.totals;
  root.innerHTML = '';
  const kpiHost = el('div'); root.append(kpiHost);
  const g = el('div', 'grid g2'); root.append(g);
  const chP = panel(`${T.GROSS_REVENUE} and payouts, by platform`, 'Fares are filed booking by booking; a payout is one amount for a driver and a period', 'veh-money-plat'); g.append(chP.panel);
  const drvP = panel('Share of driver payouts, by driver', 'Whose payout, and how much of it falls on this car', 'veh-money-drv'); g.append(drvP.panel);
  const dayP = panel(`${T.GROSS_REVENUE} and payouts, by day`, 'Two separate measures. A gap in one is not a gap in the other', 'veh-money-day'); root.append(dayP.panel);
  /* Which platforms' payouts are in the figure is said: a platform that prices
     each trip and also pays out is left out of it, or its bookings would be
     counted twice. "AED 0.00" is no measurement when nothing was there to
     measure, so those tiles say why instead. */
  const from = (t.attributed_platforms || e.attributed_platforms || []).map(sourceLabel).join(', ');
  kpiHost.append(tileRow([
    e.attributed.length ? { label: SHARE, value: money(t.attributed), sub: `${from ? `from ${from}, ` : ''}after the platform\u2019s commission` }
      : { label: SHARE, na: 'no driver payout overlaps this car in these dates: its platforms price each trip, or the payouts are not collected yet' },
    t.priced_bookings ? { label: T.GROSS_REVENUE, value: money(t.fares), sub: `on ${fmt(t.priced_bookings)} of ${countOf(t.bookings, 'booking')}` }
      : { label: T.GROSS_REVENUE, na: `none of its ${countOf(t.bookings, 'booking')} reports a fare` },
    t.fare_coverage_pct != null ? { label: 'Bookings with a fare', value: pct(t.fare_coverage_pct), sub: `${fmt(t.priced_platforms)} of ${countOf(t.platforms, 'platform')} price each trip` }
      : { label: 'Bookings with a fare', na: 'no booking of this car reports a fare' },
    { label: 'Drivers paid', value: fmt(e.attributed.length), sub: 'whose payout falls partly on this car' },
  ]));
  /* The sentence that stops the two columns being read as one. */
  if (e.caveat) root.insertBefore(note(e.caveat), g);

  chP.body.innerHTML = '';
  const byChannel = e.by_platform.map((r) => ({
    ...r,
    attributed: e.attributed.filter((a) => a.platform === r.platform)
      .reduce((a, x) => a + Number(x.attributed || 0), 0),
  }));
  if (!byChannel.length) chP.body.append(note('No booking on this car in these dates.'));
  else chP.body.append(tableFrom(byChannel, [
    { label: 'Platform', key: 'platform', render: (r) => (`<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>`) },
    { label: 'Bookings', key: 'bookings', num: true },
    { label: T.GROSS_REVENUE, key: 'fares', num: true,
      render: (r) => (r.fares != null ? money(r.fares) : '—') },
    { label: SHARE, key: 'attributed', num: true,
      render: (r) => (r.attributed > 0 ? money(r.attributed) : '—') },
    { label: 'Distance (km)', key: 'km', num: true, render: (r) => (r.km ? fmt(r.km) : '—') },
  ], { compact: true, sortable: true, sortId: 'vchan', defaultSort: { key: 'bookings', dir: 'desc' } }));
  chP.body.append(el('p', 'cap',
    'A platform with bookings and no fares files no price for each trip. Its money is in the payout column, or not in yet.'));

  drvP.body.innerHTML = '';
  if (!e.attributed.length) {
    drvP.body.append(note('No driver payout overlaps this car in these dates. '
      + 'Either its platforms price each trip, or the payouts are not collected yet.'));
  } else {
    drvP.body.append(tableFrom(e.attributed, [
      { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
      { label: 'Platform', key: 'platform', render: (r) => (`<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>`) },
      { label: 'Share of it on this car', key: 'attributed', num: true, render: (r) => money(r.attributed) },
      /* Named for the period it counts. "Trips here 288" was the trip count of
         the whole PAYOUT PERIOD, not of the window — the Drivers tab said 171
         for the same car and the same range, and neither number was labelled. */
      { label: 'Bookings in the payout period', key: 'trips', num: true },
      { label: 'Period', key: 'period_start',
        absent: 'no payout on this car says which days it covers',
        render: (r) => (r.period_start
          ? `${dateStr(r.period_start)} → ${dateStr(r.period_end)}`
          : '<span class="ent-off" title="the payout does not say which days it covers">—</span>') },
      { label: 'Days', key: 'days', num: true },
      /* An even split means the payout period recorded no trips to weight by,
         so the share is the weakest kind of inference this page makes. Marking
         it is the difference between a number and a number you can act on. */
      { label: 'How it was split', key: 'any_even_split',
        render: (r) => pill(r.any_even_split ? 'split evenly' : 'by bookings', null) },
    ], { compact: true, sortable: true, sortId: 'vattr', defaultSort: { key: 'attributed', dir: 'desc' } }));
    drvP.body.append(el('p', 'cap',
      'A payout is split over the cars the driver had, by bookings. A payout period is a week and can start before the dates above, '
      + 'so "Bookings in the payout period" does not match the Drivers tab, which counts these dates only.'));
  }

  dayP.body.innerHTML = '';
  if (!e.daily.length) dayP.body.append(note('Nothing to draw for these dates.'));
  else {
    /* Two hosts, not one: both chart helpers clear the element they are given,
       so drawing the second into the same node erases the first — and the
       panel would silently show one series while claiming to show two. */
    const a = el('div'); const b = el('div');
    dayP.body.append(el('p', 'cap', `${SHARE}, by day`), a,
      el('p', 'cap', `${T.GROSS_REVENUE}: what riders were charged on this car\u2019s own bookings`), b);
    areaChart(a, e.daily, { x: 'day', y: 'attributed', valueFmt: (v) => money(v), color: '--mk-fill' });
    barChart(b, e.daily, { x: 'day', y: 'fares', label: T.GROSS_REVENUE, valueFmt: (v) => money(v), color: '--mk-fill' });
  }
}

/* Under the page contract (plan §4 #vehicle/safety): the tiles as the 00
   band, the per-100-km rate set against the fleet's (a worded delta, up is
   worse); the event bars in the FMS/InfoTrack identity — every event comes
   from that alert feed — with the tracker's own faults in ink, kept apart;
   the per-driver and recent-event tables unchanged. */
async function tabSafety(root, plate) {
  const AKB = glanceBand(root, windowLabel());
  const kpiHost = el('div'); (AKB.tilesHost).append(kpiHost); loading(kpiHost);
  const g = el('div', 'grid g2'); root.append(g);
  const types = panel('Event types', 'What the tracker flagged'); g.append(types.panel);
  const drv = panel('Which driver was holding it', 'The person who held the car on the day of the event'); g.append(drv.panel);
  const line = panel('Events by day', ''); root.append(line.panel);
  const recent = panel('Recent events', 'Newest first, with location where the device reported one'); root.append(recent.panel);
  [types.body, drv.body, line.body, recent.body].forEach(loading);

  const [sf, k, fleetK] = await Promise.all([qAll('/api/vehicle/safety', { plate }), qAll('/api/vehicle/kpis', { plate }),
    qAll('/api/kpis').catch(() => null)]);
  /* Split, not summed. See ui.js:splitAlerts — the server marks which types are
     the tracker's own fault and this page must not count them as driving. */
  const ev = splitAlerts(sf.by_type || []);
  const total = ev.total;

  const SAFE_TILES = [
    /* alert_km, not km. The events counted here happened on the days the alert
       feed was up; the vehicle's km runs to the edge of the window whether the
       feed was up or not, and "1,436 events over 12,400 km" put those two
       populations in one sentence. */
    { label: 'Driving alerts', value: fmt(ev.drivingN),
      sub: k.alert_km != null ? `over ${fmt(k.alert_km)} km the feed covered` : 'no matched distance' },
    (() => {
      const a = alertRateFigure(k);
      return { label: RATE, value: a.measured ? a.text : 'not measured',
        /* Which days, because the number is meaningless without them: the same
           car reads twice as safe over a window that reaches into a feed
           outage. */
        sub: a.measured ? (k.alert_coverage?.basis || 'comparable across the fleet') : a.title,
        tone: !a.measured ? null : a.value <= 5 ? 'good' : a.value <= 15 ? 'warn' : 'critical' };
    })(),
    /* The worst thing the DRIVER did. Main Power Lost is the tracker reporting
       its own power loss, and on L38439 and L39421 — 100% device fault — it was
       named here as the vehicle's worst kind of harsh driving. The server marks
       each row now and splitAlerts reads the flag; when a car's only events are
       device faults this tile says so instead of naming one. */
    (ev.driving[0]
      ? { label: 'Worst type', value: typeLabel(ev.driving[0].alert_type),
          sub: countOf(ev.driving[0].n, 'alert') }
      : { label: 'Worst type', value: '—',
          sub: ev.deviceN ? `nothing a driver did — all ${fmt(ev.deviceN)} events on this `
            + 'car are its tracker reporting its own power loss'
            : 'no driving alert on this car in these dates' }),
    /* The person who drove worst, not the person whose car has the worst
       wiring. by_driver's `n` now counts only what somebody did; a row with
       device_alerts and no driving events is not a candidate for this tile. */
    (() => {
      const worst = (sf.by_driver || []).find((r) => (+r.n || 0) > 0);
      return { label: 'Most events', value: worst?.driver_name || '—',
        sub: worst ? `${fmt(worst.n)} events`
          : (ev.deviceN ? 'nobody — every event here is the tracker, not a driver'
            : 'no driving alert to put on a driver') };
    })(),
  ];
  {
    kpiHost.remove();
    const a = alertRateFigure(k);
    const fr = fleetK?.alerts_per_100km != null ? Number(fleetK.alerts_per_100km) : null;
    glance(AKB.tilesHost, bandTiles(SAFE_TILES.map((x) => {
      if (x.label !== RATE) return x;
      if (!a.measured) return { label: x.label, na: a.title || 'not measured in this window' };
      return { ...x, hero: true, ...(fr != null ? { delta: { value: a.value - fr, kind: 'gap', invert: true, d: 1, of: `against the fleet's ${fmt(fr, 1)}` } } : {}) };
    })).tiles);
  }

  types.body.innerHTML = '';
  if (!sf.by_type.length) types.body.append(note('No driving alert on this car in these dates.'));
  else {
    /* Marked in the bar's own label. This chart is headed "harsh driving" and
       drew Main Power Lost as its longest bar on a car whose tracker was
       dying — the biggest thing on the page being the one thing nobody did. */
    hbars(types.body, sf.by_type.map((r) => ({
      label: r.device === true ? `${typeLabel(r.alert_type)} (tracker fault)` : typeLabel(r.alert_type), n: r.n, device: r.device === true,
    })), { label: 'label', value: 'n', signed: false, colorFor: (x) => (x.device ? '--ink' : (sourceToken('fms') || '--mk-fill')) });
    if (ev.deviceN) {
      types.body.append(el('p', 'cap',
        `${fmt(ev.deviceN)} of these ${fmt(ev.total)} events are the tracker reporting its own `
        + 'power loss rather than anything done at the wheel. They are a wiring job, and the '
        + 'rate above is taken over the other '
        + `${fmt(ev.drivingN)}.`));
    }
  }

  drv.body.innerHTML = '';
  if (!sf.by_driver.length) drv.body.append(note('Nothing to attribute yet.'));
  else {
    /* The residual, so the two panels reconcile. by_type summed 1,436 and
       by_driver 1,381 on the same car, with the 55 events attributed to nobody
       simply absent — under a caption explaining what "(unattributed)" means,
       on a table that never showed one. Synthesised here until the endpoint
       returns the bucket the fleet-level route already does. */
    /* Over the DRIVING events, not over every row the box emitted. `total` now
       includes the tracker's own power-loss events, and by_driver's `n` no
       longer does — so subtracting one from the other on the all-device-fault
       plates invented an "(unattributed)" row for 87 events that are perfectly
       well attributed and simply are not driving. The residual this panel
       exists to show is the one the LIMIT cut off, which is a driving figure on
       both sides. */
    const attributed = sf.by_driver.reduce((a, r) => a + (+r.n || 0), 0);
    const rows = [...sf.by_driver];
    const missing = ev.drivingN - attributed;
    if (missing > 0 && !rows.some((r) => /unattributed/i.test(r.driver_name || ''))) {
      rows.push({ driver_name: '(unattributed)', driver_ext_id: null, n: missing, km: null });
    }
    drv.body.append(tableFrom(rows, [
      { label: 'Driver', key: 'driver_name',
        render: (r) => (r.driver_ext_id
          ? entity('driver', r.driver_ext_id, r.driver_name)
          : `<span class="ent-off" title="no custody record for this car on the day of these events">${esc(r.driver_name)}</span>`) },
      { label: 'Events', key: 'n', num: true },
      /* Beside the count, never inside it. A driver holding a car with a
         failing tracker is not a hazard, and the two numbers under one heading
         made them one. */
      { label: 'Tracker faults', key: 'device_alerts', num: true,
        render: (r) => (r.device_alerts == null
          ? '<span class="ent-off" title="this feed does not mark which events are the tracker\u2019s own">—</span>'
          : (r.device_alerts ? `<span class="dim">${fmt(r.device_alerts)}</span>` : '0')) },
      /* The driver's BOOKED km on this plate, which is what the fleet safety
         page divides by. This column used a different distance, so the same
         driver read 215.3 per 100 km here and 34 on the vehicle rate beside
         it — the ratio of two figures nobody could see were different. */
      { label: 'Distance (km) here', key: 'booked_km', num: true,
        sortValue: (r) => (r.booked_km ?? r.km ?? null),
        render: (r) => ((r.booked_km ?? r.km)
          ? fmt(r.booked_km ?? r.km)
          : '<span class="ent-off" title="no booking of theirs on this plate carries a distance">—</span>') },
      { label: RATE, key: '_r', num: true,
        /* The server computes and blanks this now — a person whose only events
           were the tracker's own rated 0.00 here and sorted to the top as the
           safest driver on the car. Falls back to the local divide only where
           an older payload carries no rate at all. */
        sortValue: (r) => {
          if (r.per_100km != null) return +r.per_100km;
          if (r.per_100km_absent) return null;
          const km = r.booked_km ?? r.km;
          return km > 0 ? (r.n / km) * 100 : null;
        },
        render: (r) => {
          if (r.per_100km_absent) return `<span class="ent-off" title="${esc(r.per_100km_absent)}">—</span>`;
          const km = r.booked_km ?? r.km;
          if (!(km > 0)) return '<span class="ent-off" title="no distance to rate over">—</span>';
          const a = alertRateFigure({ alerts_per_100km: r.per_100km != null
            ? +r.per_100km : (r.n / km) * 100 });
          return `${a.text}${a.title ? '' : ''}`
            + (km < 200 ? '<span class="dim" title="under 200 km — too small a base to compare on"> · thin</span>' : '');
        } },
    ], { compact: true, sortable: true, sortId: 'vsafe', defaultSort: { key: 'n', dir: 'desc' } }));
    drv.body.append(el('p', 'cap',
      '“unattributed” means the event landed on a day with no custody record — a trip gap, not an '
      + 'unknown driver. Rates are over BOOKED kilometers on this plate, which is the same basis the '
      + 'fleet safety page uses, so the two are comparable.'
      + (missing > 0 ? ` ${countOf(missing, 'event')} on this car could not be attributed to anybody.` : '')));
  }

  line.body.innerHTML = '';
  if (!sf.daily.length) empty(line.body, 'No events in this range');
  else barChart(line.body, sf.daily.map((d) => ({ label: dayStr(d.day), alerts: d.alerts })), { x: 'label', y: 'alerts', color: sourceToken('fms') || '--mk-fill' });

  recent.body.innerHTML = '';
  /* Columns that can never have a value are dropped rather than drawn as sixty
     dashes. This device reports neither a position nor a clip on any event, so
     "Position" and "Clip" were two empty columns under a caption promising
     "with location where the device reported one" — which reads as a device
     that stopped reporting rather than one that never did. */
  const anyPos = sf.recent.some((r) => r.lat != null);
  const anyClip = sf.recent.some((r) => r.video_url);
  const shown = sf.recent.slice(0, 60);
  recent.body.append(tableFrom(shown, [
    { label: 'When', key: 'occurred_at', render: (r) => `${dateStr(r.occurred_at)} ${timeStr(r.occurred_at)}` },
    { label: 'Alert', key: 'alert_type', render: (r) => esc(typeLabel(r.alert_type)) },
    // The device's own trailing comma and unit code are noise on every row.
    { label: 'Location', key: 'location',
      render: (r) => esc(String(r.location || '').replace(/\s*,\s*$/, '').replace(/\s+[A-Z0-9]{6,}$/, '') || '—') },
    ...(anyPos ? [{ label: 'Position', key: 'lat', num: true,
      render: (r) => (r.lat ? `${(+r.lat).toFixed(4)}, ${(+r.lng).toFixed(4)}` : '—') }] : []),
    ...(anyClip ? [{ label: 'Clip', key: 'video_url',
      render: (r) => (r.video_url ? `<a class="lnk" href="${esc(r.video_url)}" target="_blank" rel="noopener">view</a>` : '—') }] : []),
  ], { sortable: true, sortId: 'vrecent', defaultSort: { key: 'occurred_at', dir: 'desc' } }));
  const caps = [];
  if (!anyPos) caps.push('This tracker attaches no coordinates to an event, so there is no position column');
  if (!anyClip) caps.push('and no camera is fitted, so there is no clip');
  if (sf.recent.length > shown.length || sf.recent.length >= 100) {
    caps.push(`showing the ${fmt(shown.length)} most recent of ${fmt(sf.recent.length)} the server returned`
      + (sf.recent.length >= 100 ? ', which is itself the newest 100' : ''));
  }
  if (caps.length) recent.body.append(el('p', 'cap', `${caps.join(' — ')}.`));
  pageFoot({ colophon: [windowLabel(), `${fmt(ev.total)} alerts`] }, root);
}

/* ── tab: papers ─────────────────────────────────────────────────────────── */
/* MASTER-PLAN Stage 7; audit of 2026-12-25, vehicle 9. The tab listed what Uber
   had sent and nothing else, so a car with no insurance on record looked
   complete. It now leads with the three papers a car needs, each with its state
   or "not recorded in FleetMirror", from the car's file; what the platforms
   sent follows, as they sent it. The platform's own id of the car is off the
   page: nobody can use it. */
async function tabPapers(root, plate, prof) {
  const host = el('div', 'stack'); root.append(host); loading(host);
  const draw = async () => { const f = await qAll('/api/cars/file', { plate }).catch((e) => ({ _err: e })); if (!host.isConnected) return; host.innerHTML = ''; papersPanel(host, f, draw); };
  await draw();
  const p = panel('Sent by the platforms', 'What each platform holds for this car, as it sent it', 'veh-docs'); root.append(p.panel);
  const docs = prof.documents || [];
  p.body.innerHTML = '';
  if (!docs.length) {
    p.body.append(note('No platform has sent a paper for this car. Uber sends the registration of the cars on its fleet account; the others send none.'));
  } else {
    p.body.append(tableFrom(docs, [
      { label: 'Document', key: 'doc_type' },
      { label: 'Platform', key: 'platform', render: (r) => (chanCell(r.platform)) },
      { label: 'Status there', key: 'status', render: (r) => pill(r.status ? esc(r.status.charAt(0).toUpperCase() + r.status.slice(1).toLowerCase()) : '\u2014', null) },
      { label: 'Expires', key: 'expires_at', render: (r) => (r.expires_at ? dayStr(r.expires_at) : '\u2014') },
      { label: 'Days left', key: 'days_left', num: true, render: (r) => (r.days_left == null
        ? (/^expired$/i.test(r.status || '') ? ('<span style="color:var(--sem-neg);white-space:nowrap">expired, no date sent</span>') : '\u2014')
        : (r.days_left < 0 ? `<span style="color:var(--sem-neg);white-space:nowrap">expired ${esc(countOf(Math.abs(r.days_left), 'day'))} ago</span>`
          : r.days_left < 30 ? pill(countOf(r.days_left, 'day')) : `<span class="dim">${esc(countOf(r.days_left, 'day'))}</span>`)) },
    ], { sortable: true, sortId: 'vdocs2', defaultSort: { key: 'days_left', dir: 'asc' } }));
  }

  const s = prof.spec || {};
  const spec = panel('What the car is', 'From the car list and the platform\u2019s own record', 'veh-spec'); root.append(spec.panel);
  spec.body.innerHTML = '';
  const cap0 = (x) => (x ? x.charAt(0).toUpperCase() + x.slice(1) : x);
  const rows = [['Plate', prof.plate], ['Make', s.make], ['Model', s.model], ['Year', s.year],
    ['Color', s.colour], ['VIN', s.vin], ['Fuel', cap0(s.fuel_type)], ['Company', cap0(s.fleet_id)],
    ['Listed by', s.platform ? sourceLabel(s.platform) : null],
    ['Status there', s.compliance_status ? cap0(s.compliance_status.toLowerCase()) : null]].filter(([, v]) => v != null && v !== '');
  spec.body.append(el('div', 'kv', rows.map(([k, v]) =>
    `<div class="kv-k">${esc(k)}</div><div class="kv-v">${esc(v)}</div>`).join('')));
  if (s.image_url) {
    /* The picture is hosted by the PLATFORM, not by us — tb-static.uber.com —
       so it is the one thing on this page that can fail for reasons nothing
       here controls. Ad blockers block that host as a matter of course, and a
       failed <img> renders as a broken-image icon with the plate beside it,
       which reads as a broken page rather than as a picture we do not have.
       On failure the image removes itself and says where it came from. */
    const img = el('img');
    img.alt = `${prof.plate}`;
    img.style.cssText = 'max-width:320px;border-radius:var(--r-sm);margin-top:14px';
    /* Handler BEFORE src, and no lazy loading. A cached failure can dispatch
       error before the next statement runs, and `loading="lazy"` defers the
       request until the image scrolls into view — which on a panel below the
       fold means the fallback appears late or not at all. Both would leave the
       broken-image icon this exists to replace. */
    img.onerror = () => {
      img.replaceWith(el('p', 'cap',
        `The photograph for this car is served by ${esc(sourceLabel(s.platform) || 'the platform')} `
        + 'and could not be loaded. Nothing else on this page depends on it.'));
    };
    img.src = s.image_url;
    spec.body.append(img);
  }
  pageFoot({ colophon: ['papers', countOf(docs.length, 'document')] }, root);
}

/* ── tab: trips ──────────────────────────────────────────────────────────── */
/* Under the page contract (plan §4 #vehicle/trips): restyled only — paging,
   columns, newest-first order and the trip links kept; the platform a swatch
   and an ink label, the status an outline chip, fares exact. */
async function tabTrips(root, plate) {
  const p = panel('Trip records', 'Every platform, newest first'); root.append(p.panel); loading(p.body);
  /* A page, not a ceiling — the twin of the driver trip ledger. The endpoint
     returns {rows, total, offset, truncated}, so the table can say how many of
     the window's trips are actually on screen and the reader can ask for the
     rest instead of silently seeing four hundred of twelve hundred. */
  const PAGE = 500;
  const res0 = await qAll('/api/vehicle/trips', { plate, limit: PAGE });
  const rows = res0.rows || [];
  let total = res0.total ?? rows.length;
  p.body.innerHTML = '';
  if (!rows.length) return empty(p.body);
  const bar = el('div', 'toolbar');
  bar.innerHTML = `<input id="vq" type="search" placeholder="Filter by driver, address, product or status…">
    <span class="cap" id="vn"></span>`;
  p.body.append(bar);
  const host = el('div'); p.body.append(host);
  const cols = [
    { label: 'Requested', key: 'requested_at', render: (r) => tripTime(plate, r.requested_at) },
    { label: 'Driver', key: 'driver_name', render: (r) => (r.driver_ext_id
      ? `<a class="lnk" href="${href('driver', r.driver_ext_id)}">${esc(r.driver_name || r.driver_ext_id)}</a>`
      : esc(r.driver_name || '—')) },
    { label: 'Platform', key: 'platform', render: (r) => (`<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>`) },
    { label: 'From', key: 'pickup_addr' },
    { label: 'To', key: 'dropoff_addr' },
    { label: 'Distance (km)', key: 'distance_km', num: true, render: (r) => fmt(r.distance_km, 1) },
    { label: 'Product', key: 'product' },
    { label: 'Status', key: 'status', render: (r) => pill(r.status || '—', null) },
    { label: 'Fare', key: 'price', num: true,
      absent: `${UBER_FARE_WHY}, and Uber is most of what this car carries — until a week has `
        + 'been collected the money for those trips is in the weekly statement alone',
      render: (r) => (r.price ? money(r.price, r.currency) : '—') },
  ];
  const DRAW = 400;
  const count = (n) => {
    bar.querySelector('#vn').textContent = rows.length < total
      ? `${fmt(n)} of ${fmt(rows.length)} loaded · ${fmt(total)} in this window`
      : `${fmt(n)} of ${fmt(rows.length)} trips`;
  };
  const draw = (list) => {
    host.innerHTML = '';
    // A row opens the booking; the driver link inside it still opens the driver.
    host.append(tableFrom(list.slice(0, DRAW), cols,
      { onRow: (r) => { location.hash = href('trip', r.platform, r.external_id); } }));
    const caps = [];
    if (list.length > DRAW) caps.push(`drawing the ${fmt(DRAW)} newest of ${fmt(list.length)} matching`);
    if (rows.length < total) caps.push(`${fmt(rows.length)} of ${fmt(total)} trips in this window are loaded`);
    if (caps.length) host.append(el('p', 'cap', `${caps.join('; ')}.`));
    if (rows.length < total) {
      const more = el('button', 'btn', `Load the next ${fmt(Math.min(PAGE, total - rows.length))}`);
      more.onclick = async () => {
        more.disabled = true; more.textContent = 'Loading…';
        try {
          const next = await qAll('/api/vehicle/trips', { plate, limit: PAGE, offset: rows.length });
          rows.push(...(next.rows || []));
          total = next.total ?? total;
          const t = bar.querySelector('#vq').value.trim().toLowerCase();
          const l = t ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(t)) : rows;
          count(l.length); draw(l);
        } catch {
          more.disabled = false; more.textContent = 'Could not load more — try again';
        }
      };
      host.append(more);
    }
  };
  count(rows.length);
  draw(rows);
  pageFoot({ colophon: [windowLabel(), `${fmt(total)} trip records`] }, root);
  bar.querySelector('#vq').oninput = (e) => {
    const t = e.target.value.trim().toLowerCase();
    const list = t ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(t)) : rows;
    count(list.length);
    draw(list);
  };
}

/* "Where it was" (WHR, 2026-11-16): every minute of one day, as stays, drives
   and quiet stretches. Its own module, fetched only when the tab opens, so
   the other six tabs do not carry it (test/lazy_pages.test.mjs). */
const tabWhereabouts = async (root, plate, prof) => (await import('./whereabouts.js')).tabWhereabouts(root, plate, prof);
const TABS = { overview: tabOverview, drivers: tabDrivers, movement: tabMovement, whereabouts: tabWhereabouts,
  earnings: tabOverview, file: tabOverview,
  /* Complaints about this car, last on Safety (RUN, 2026-12-28). */
  safety: async (root, plate, prof) => { const out = await tabSafety(root, plate, prof); if (root.isConnected) await (await import('./complaints.js')).complaintsPanel(root, { plate }); return out; }, compliance: tabPapers, trips: tabTrips,
  /* The car's visits, costs and, for a Tesla, what the car says of itself. */
  garage: async (root, plate, prof) => (await import('./vehgarage.js')).renderCarGarage(root, plate, prof) };

/* A TRACKER THAT WENT QUIET, SAID AT THE TOP (audit, vehicle 3). Thirteen days
   of silence was a small grey pill, while every movement and harsh-driving
   figure below it had stopped. After a day of silence it is a banner on every
   tab, with what the silence does to the page. A parked car is quiet for a few
   hours; a day is a fault. */
function silenceBanner(p) {
  const t = p.telemetry; const d = t?.last_fix ? daysAgo(t.last_fix) : null;
  if (!t || !t.stale || d == null || d < 1) return document.createDocumentFragment();
  return note(`No tracker signal since ${dateStr(t.last_fix)} ${timeStr(t.last_fix)} (${countOf(d, 'day')}). Movement, driving alerts and idle days stop there; bookings and money do not.`, 'err');
}

/* ── page shell ──────────────────────────────────────────────────────────── */
export async function renderVehicle(root, plate, tab = 'overview') {
  /* Addressed with no id — a typed URL, a stale bookmark, a link whose id
     never got filled in. It went to the endpoint and printed the API's own
     complaint. #day has always answered this properly; these four did not. */
  if (!plate) return noneChosen(root, 'vehicle', 'vehicles', 'Every car');
  const head = el('div'); root.append(head); loading(head);
  const body = el('div', 'stack'); root.append(body);

  let prof;
  try { prof = await qAll('/api/vehicle/profile', { plate }); }
  catch (e) {
    /* Refused is not "no such vehicle": the Cash desk was told a car it had
       just clicked does not exist (2026-12-28). The shell says who can open it. */
    if (e?.name === 'WithheldError') throw e;
    head.innerHTML = `<div class="empty"><b>No such car</b>Nothing in the record matches this plate.
      <a class="lnk" href="${href('vehicles')}">Back to all cars</a></div>`;
    return;
  }
  head.innerHTML = '';
  head.append(silenceBanner(prof), identityCard(prof));
  const tgt = el('p', 'cap veh-target');
  head.append(tgt);
  head.append(tabBar(VEHICLE_TABS, tab === 'earnings' || tab === 'file' ? 'overview' : tab, (t) => href('vehicle', plate, t === 'overview' ? null : t)));
  targetLine(tgt, plate);

  const fn = TABS[tab] || tabOverview;
  await fn(body, plate, prof, tab);
  if (tab === 'earnings') body.querySelector('[data-panel="veh-money"]')?.scrollIntoView({ block: 'start' });
  return { name: prof.plate, spec: prof.spec };
}

/* ── the car against its class's daily target ──────────────────────────────
   The operator, 2026-10-29: "Let me set targets vehicle wise. Make model year
   - per day target, which will reflect everywhere." Under the card, on every
   tab: what this car's class is asked on an average day, today's weekday
   share of it, and the last 7 days against it (/api/target/car — the Target
   page's own arithmetic, read for one plate). Drawn when it lands; the page
   never waits for it. A car with no target says why. Its figures are marked
   .num, so the fold layer (focus.js decide) keeps the line whole: it is the
   car's figures, not an explanation — and it never says "no figure", which
   the fold layer reads as an absence and cuts to one line. */
async function targetLine(host, plate) {
  const gen = currentGen();
  let r;
  try { r = await qAll('/api/target/car', { plate }); } catch { host.remove(); return; }
  if (!alive(gen) || !host.isConnected) return;
  if (r.why) { host.innerHTML = `<b>Daily target</b> ${esc(r.why)}`; return; }
  const name = r.class ? r.class.label : 'No make or model on file';
  const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const wd = WD[new Date(`${r.today}T12:00:00Z`).getUTCDay()];
  const parts = [`<b>Daily target</b> ${esc(name)}: <b class="num">${esc(money(r.rate))}</b> a car on an average day`
    + (r.uses_other ? ` <span class="mf-dim">${esc(r.class ? '(the every-other-car figure: its class has none of its own)' : '(the every-other-car figure)')}</span>` : '')];
  if (r.today_rate != null) {
    parts.push(r.counted_today ? `${esc(wd)}s ask ${esc(money(r.today_rate))}`
      : esc(r.off_today === 'garage' ? 'not counted today: a garage has it, so today asks nothing of it'
        : r.off_today === 'out' ? 'not counted today: it is out of service, so today asks nothing of it'
          : 'not counted today: it has not earned in the 7 days before, so today asks nothing of it'));
  }
  const tt = r.totals;
  if (tt) {
    const ok = tt.earned >= tt.plan - 0.005;
    parts.push(`last ${esc(countOf(tt.days, 'settled day'))}: <b class="num ${ok ? 'tg-over' : 'tg-under'}">${ok ? '▲' : '▼'} ${esc(money(tt.earned))}</b> of ${esc(money(tt.plan))}`
      + `${tt.pct != null ? ` (${esc(fmt(tt.pct, 1))}%)` : ''}, ${ok ? 'on target' : 'under target'}; at or over it on ${esc(countOf(tt.over, 'day'))}`);
  } else parts.push(esc('no settled day in the last 7 asked anything of it yet'));
  host.innerHTML = `${parts.join(' · ')} · <a class="lnk" href="${href('target')}">Target page</a>`;
}

/* A second row of tiles in a 00 band, with no hero of its own: glance()
   always crowns one, and a page carries one hero, so the row is built from
   the same tiles without it. It sits BESIDE the tile grid, not in it — a
   child of the grid would be one more cell (docs/COVERAGE.md). */
function tileRow(tiles) {
  const row = el('div', 'kpis glance');
  row.innerHTML = kpiTiles(tiles.map((t) => ({ ...t, glance: true, hero: false })));
  row.style.setProperty('--kpi-n', String(kpiCols(row.children.length)));
  return row;
}
function bandSecondRow(AKB, tiles, cls, caption) {
  const host = el('div', cls);
  if (caption) host.append(el('p', 'cap', caption));
  host.append(tileRow(tiles));
  AKB.tilesHost.after(host);
  return host;
}
