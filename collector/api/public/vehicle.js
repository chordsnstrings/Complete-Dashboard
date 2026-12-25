/* Per-vehicle detail — the asset's own pages.
   ──────────────────────────────────────────────────────────────────────────
     #vehicle/<plate>            overview   what it is, and whether it earns
     #vehicle/<plate>/drivers    drivers    who has held it, day by day
     #vehicle/<plate>/movement   movement   where it goes, and where it sits
     #vehicle/<plate>/earnings   earnings   what it made, and how we know
     #vehicle/<plate>/safety     safety     harsh driving, attributed to a person
     #vehicle/<plate>/compliance compliance documents with an expiry date
     #vehicle/<plate>/trips      trips      the underlying records

   The question a fleet actually asks of a vehicle is "is this asset earning,
   and is it legal to be on the road" — and no single source answers it. The
   platforms know the trips, the telematics box knows the movement, the fleet
   portal knows the papers. These pages put the three next to each other. */

import { barChart, gapBars, areaChart, donut, hbars, empty } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, tabBar, pill, note, entity,
  dayStr, dateStr, dtStr, timeStr, money, pct, fmt, tripTime,
  custodyAsOf, sourceLabel, plural, countOf, asList, UBER_FARE, UBER_FARE_WHY,
  noneChosen, foldRows,
  trackerState, trackerSpeed, stillNote, alertRateFigure, splitAlerts,
  segSourceLabel, glance, glanceBand, bandTiles, absenceBand, pageFoot, kpiTiles, kpiCols, sourceToken, swatch,
  inFaresWord } from './ui.js';
import { qAll, href, parseHash, currentGen, alive, windowLabel, personAddr } from './data.js';
import { dubaiDay, dayMonth } from './tz.js';
import { makeMap, fitTo, renderJourney, dayLegend } from './map.js';
/* The tabs live in pagemeta.js: the header names the tab before this module
   has loaded (app.js PAGE_OF). */
import { VEHICLE_TABS } from './pagemeta.js';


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
    ? `<span title="${esc(`${(t.source || 'tracker').toUpperCase()} last said ${t.device_status || 'nothing'}`)}">${pill(t.stale ? 'tracker quiet' : (t.tracker_state || 'tracked'), t.stale ? 'warn' : 'ok')}</span>`
    : pill('no tracker', 'warn')}
        ${soonest ? pill(`${esc(soonest.doc_type)} ${soonest.days_left < 0 ? `expired ${Math.abs(soonest.days_left)}d ago` : `${soonest.days_left}d left`}`, docTone(soonest.days_left)) : ''}
      </div>
      <div class="idfacts">
        ${/* With the as-of day. "Driver: Mohammed Alsous" in the present tense
              over a custody record from last September is how somebody rings
              the wrong person; custodyAsOf was written for exactly this. */
  ''}<span><b>Last held by</b> ${custodyAsOf(p.current_driver
    ? { name: p.current_driver.driver_name, id: p.current_driver.driver_ext_id, day: p.current_driver.as_of }
    : null)}</span>
        ${s.colour ? `<span><b>Colour</b> ${esc(s.colour)}</span>` : ''}
        ${s.vin ? `<span><b>VIN</b> ${esc(s.vin)}</span>` : ''}
        ${t?.odometer ? `<span><b>Odometer</b> ${fmt(t.odometer)} km</span>` : ''}
        ${/* 0 is what the FMS feed sends when it has nothing to report, and it
              rendered as "Charge 0%" on cars doing 68 km/h. A flat battery and
              a feed with no battery reading are different facts. */
  t?.fuel_level != null && !(Number(t.fuel_level) === 0 && /fms/i.test(t.source || ''))
    ? `<span><b>Charge</b> ${fmt(t.fuel_level)}%</span>`
    : '<span><b>Charge</b> <span class="ent-off" title="this vehicle’s feed reports no fuel or charge level — a 0 here is an absent reading, not an empty tank">not reported</span></span>'}
        <span><b>Last fix</b> ${t?.last_fix ? `${dateStr(t.last_fix)} ${timeStr(t.last_fix)}` : '—'}</span>
        ${seenLine(p)}
        ${/* first_trip stays INSIDE the window sentence. Given its own heading
              it read as the day the car entered service, and it is not: at
              days=30 it says 27 July 2026 and at days=365 it says 26 August
              2025 — the same defect one line up, moved down a line. Nothing in
              this payload knows when the car started; saying so is better than
              printing a date that quietly means something else. */''}
        <span><b>In this window</b> ${fmt(p.span?.trips ?? 0)} trip${p.span?.trips === 1 ? '' : 's'}${
  p.span?.days_worked != null ? ` over ${fmt(p.span.days_worked)} day${p.span.days_worked === 1 ? '' : 's'}` : ''
}${p.span?.drivers != null ? ` · ${fmt(p.span.drivers)} driver${p.span.drivers === 1 ? '' : 's'}` : ''}${
  p.span?.telematics_journeys != null
    ? ` · ${fmt(p.span.telematics_journeys)} telematics journey${p.span.telematics_journeys === 1 ? '' : 's'}`
    : ''}${p.span?.first_trip ? `<span class="dim" title="the earliest trip inside the selected range, not the day the car entered service"> from ${dateStr(p.span.first_trip)}</span>` : ''}</span>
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
  if (d.capped) host.append(el('p', 'cap', esc(`The last ${d.capped.max_days} days of the window: ${d.from} to ${d.to}.`)));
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
  host.append(el('p', 'cap', esc(`Took bookings on ${fmt(t.worked_car_days)} ${t.worked_car_days === 1 ? 'day' : 'days'} between ${d.from} and ${d.to}, `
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
      p.body.append(el('p', 'cap', esc(`No PowerDrive charge was put on ${c.plate} between ${c.from} and ${c.to}. A charge reaches a car `
        + 'through its own plate, the only car its driver drove within 12 hours of it, or the nearest booking — so a charge by a driver with no '
        + 'linked wallet, or on another network, is not counted here.')));
      vehChargingDays(p.body, cd);   // its worked days still list, as "none on record"
      return;
    }
    const b = c.basis;
    p.body.append(kpiRow([
      { label: 'Charges', value: fmt(c.charges), sub: `${c.from} to ${c.to}` },
      { label: 'Energy', value: `${fmt(c.kwh)} kWh`, sub: `last charged ${dtStr(c.last_at)}` },
      { label: 'Paid', value: c.cost == null ? '—' : money(c.cost),
        sub: `AED, VAT included${c.cost_unknown ? ` · ${fmt(c.cost_unknown)} without an amount` : ''}` },
      { label: 'By its own plate', value: `${fmt(b.session_plate)} of ${fmt(c.charges)}`,
        sub: `${fmt(b.only_car)} the only car driven within 12 h, ${fmt(b.nearest_trip)} nearest booking` },
    ]));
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

async function tabOverview(root, plate, prof) {
  return tabOverviewAk(root, plate, prof);
}

/* ── tab: overview, under the page contract ──────────────────────────────── */
/* Plan §4 #vehicle/overview. The identity card and the tab bar stay first.
   00: Money in the hero (the reconciled figure — fares on fare-basis channels
   plus attributed payout, never both for one channel), Bookings, Distance,
   the fare per priced km against the fleet's, harsh events per 100 km,
   utilisation ABSENT WITH ITS TRUE REASON when no utilisation report covers
   the car (it printed "—" over a caption describing the metric); then Fares,
   Idle days, Completion. Drivers and Last fix are not tiles: the card carries
   the drivers, and the platform count, the fixes in range and the hours
   since the last fix join its line (the review's correction — the card had
   neither). Then: fares day by day, a gap where nothing was booked; bookings
   a day with the tracked-but-unbooked days as outlines, and the fixes as
   their own chart (on one axis ~400 fixes flattened 11 bookings); who held
   it, with each person's days and fares; by channel — bookings in channel
   colour, service and payment as 100% bars over BOOKINGS only (their
   "unknown" slice was the tracker's journeys); where its journeys stand;
   when it works; harsh driving by kind and by person; a † band. */
async function tabOverviewAk(root, plate, prof) {
  const AKB = glanceBand(root, windowLabel());
  loading(AKB.tilesHost);
  const earnP = panel('Fares on its bookings, day by day', 'A column a day; a day with no booking is a gap, and today is drawn unfinished', 'veh-earned');
  root.append(earnP.panel);
  const g1 = el('div', 'grid g2'); root.append(g1);
  const bookP = panel('Bookings, day by day', 'Outlined: a day the tracker saw the car and nothing was booked', 'veh-bookings');
  const fixP = panel('What the tracker saw', 'Fixes a day, on their own axis', 'veh-fixes');
  g1.append(bookP.panel, fixP.panel);
  const g2 = el('div', 'grid g2'); root.append(g2);
  const whoP = panel('Who held it', 'By bookings in this window, with their days and fares; a name opens that driver', 'veh-who');
  const chanP = panel('What it did, by channel', 'Bookings on each channel; service and payment over bookings only', 'veh-chan');
  g2.append(whoP.panel, chanP.panel);
  const g3 = el('div', 'grid g2'); root.append(g3);
  const verdP = panel('Where its journeys stand', 'Seat-occupancy journeys by what the matcher decided, whole window', 'veh-verdicts');
  const hourP = panel('When it works', 'Trip records by the Dubai hour they were requested', 'veh-hours');
  g3.append(verdP.panel, hourP.panel);
  const g4 = el('div', 'grid g2'); root.append(g4);
  const kindP = panel('Harsh driving, by kind', 'What the tracker flagged; its own faults kept apart', 'veh-kinds');
  const personP = panel('Harsh driving, by person', 'Per 100 booked km on this car; the Safety tab has the detail', 'veh-persons');
  g4.append(kindP.panel, personP.panel);
  vehCharging(root, plate);
  [earnP.body, bookP.body, fixP.body, whoP.body, chanP.body, verdP.body, hourP.body, kindP.body, personP.body].forEach(loading);

  const [k, daily, dd, mix, fleet] = await Promise.all([
    qAll('/api/vehicle/kpis', { plate }), qAll('/api/vehicle/daily', { plate }),
    qAll('/api/vehicle/drivers-detail', { plate }), qAll('/api/vehicle/mix', { plate }),
    qAll('/api/kpis').catch(() => null),
  ]);
  /* The two new fetches draw when they land and hold nothing up. */
  const movP = qAll('/api/vehicle/movement', { plate }).catch(() => null);
  const safP = qAll('/api/vehicle/safety', { plate }).catch(() => null);

  vovTiles(AKB, k, fleet);
  vovIdentityLine(root, k);
  vovDays(earnP.body, bookP.body, fixP.body, daily, k);
  vovWho(whoP.body, dd);
  vovChannels(chanP.body, mix);
  vovHours(hourP.body, mix);
  const [mv, sf] = await Promise.all([movP, safP]);
  vovVerdicts(verdP.body, mv);
  vovSafety(kindP.body, personP.body, sf, plate);
  vovAbsence(root, k, mv, dd);
}
const allNull = (k) => ['utilisation', 'hours_online', 'hours_on_trip', 'earnings_per_hour', 'trips_per_online_hour'].every((f) => k[f] == null);
/* WHY the utilisation figures are absent — the true reason, of three (CAL-T9,
   2026-12-17). The tile said "no utilisation report in this window covers this
   vehicle" for every car on every window, which says a report exists for other
   windows. None does: vehicle_utilisation has held no row ever on production
   (measured 2026-12-17), because nothing the collector reads writes it. The
   route now says whether the table holds anything at all (utilisation_feed),
   and only when it does is the window the reason. */
const utilAbsent = (k) => (k.utilisation_feed === false
  ? 'no per-vehicle utilisation feed is collected — nothing this product reads reports a car\u2019s online hours yet (Uber\u2019s fleet analytics report carries them and is not read), so utilisation, hours online, hours on trip, earnings per hour and trips per online hour are empty for every car'
  : allNull(k)
    ? 'no utilisation report in this window covers this vehicle — utilisation, hours online, hours on trip, earnings per hour and trips per online hour are all empty for it'
    : 'the utilisation report for this vehicle carries hours but no utilisation share');
function vovTiles(AKB, k, fleet) {
  AKB.tilesHost.innerHTML = '';
  const a = alertRateFigure(k);
  const known = (k.fixes || 0) > 0 || (k.trips || 0) > 0;
  const fr = fleet?.revenue_per_km != null ? Number(fleet.revenue_per_km) : null;
  const tiles = [
    k.accounted
      ? { label: 'Net earnings', value: money(k.accounted), hero: true,
        sub: [k.accounted_statements ? `${money(k.accounted_statements)} in statement net` : null,
          k.accounted_fares ? `${money(k.accounted_fares)} ${inFaresWord(k)}` : null,
          k.accounted_payouts ? `${money(k.accounted_payouts)} attributed from platform payouts` : null,
        ].filter(Boolean).join(' · ') + ` · ${(k.accounted_platforms || []).map(sourceLabel).join(', ')}` }
      : { label: 'Net earnings', hero: true, na: 'no fare and no payout reaches this vehicle in this range' },
    { label: 'Bookings', value: fmt(k.trips), sub: `${fmt(k.days_earning ?? k.days_worked)} earning days`
      + (k.telematics_journeys ? ` · ${fmt(k.telematics_journeys)} tracked journeys behind them` : '') },
    k.measured_trips
      ? { label: 'Distance', value: `${fmt(k.km)} km`, sub: `avg ${fmt(k.avg_km, 1)} km over ${fmt(k.measured_trips)} measured bookings` }
      : { label: 'Distance', na: 'no booking on this vehicle carries a usable distance' },
    k.revenue_per_km != null
      ? { label: 'Fare per priced km', value: money(k.revenue_per_km),
        sub: `over the ${fmt(k.priced_km)} km of the bookings that carry both a fare and a distance`,
        ...(fr != null ? { delta: { value: Number(k.revenue_per_km) - fr, kind: 'gap', d: 2, of: `against the fleet's ${money(fr)}` } } : {}) }
      : { label: 'Fare per priced km', na: 'no booking on this vehicle carries both a fare and a distance' },
    a.measured
      ? { label: 'Harsh events per 100 km', value: a.text, sub: `${fmt(k.alerts)} events` + (k.alert_coverage?.basis ? ` · ${k.alert_coverage.basis}` : '') }
      : { label: 'Harsh events per 100 km', na: a.title || 'not measured in this window' },
    k.utilisation != null
      ? { label: 'Utilisation', value: pct(k.utilisation * 100, 1), sub: 'platform-reported, share of online time earning' }
      : { label: 'Utilisation', na: utilAbsent(k) },
    /* The Fares tile is shown as the classic skin shows it (accounted_fares),
       under the caption the classic skin gives it. The plan found the caption
       describes k.revenue's basis and asks for an owner ruling; that ruling
       is not made here. */
    k.priced_trips
      ? { label: 'Fares', value: money(k.accounted_fares),
        sub: `${k.accounted_fares_uber_fee != null ? 'Uber\u2019s less Uber\u2019s own fee on each trip \u00b7 ' : ''}`
          + `over ${fmt(k.priced_trips)} of ${fmt(k.trips)} bookings (${pct(100 * k.priced_trips / k.trips, 0)}) that report one` }
      : { label: 'Fares', na: 'no booking on this vehicle carries a fare' },
    known ? { label: 'Idle days', value: fmt(k.idle_days), sub: 'reported a position, earned nothing' }
      : { label: 'Idle days', na: 'no booking and no tracker fix in this window — nothing to judge either way' },
    k.completion_pct != null
      ? { label: 'Completion', value: pct(k.completion_pct, 1), sub: `${fmt(k.completed)} of ${fmt(k.outcome_n)} bookings whose platform reports an outcome` }
      : { label: 'Completion', na: 'no platform on this vehicle reports an outcome' },
  ];
  /* Two rows, as the plan lays them out: the six that say what the car did,
     then Fares, Idle days and Completion. */
  const t = bandTiles(tiles).tiles;
  /* Five, not the plan's six, in the first row: the hero spans two of the
     band's six columns, so a sixth tile wrapped onto a line of its own —
     Utilisation, alone, under its reason. It opens the second row instead. */
  glance(AKB.tilesHost, t.slice(0, 5));
  AKB.band.querySelector('.vov-row2')?.remove();
  bandSecondRow(AKB, t.slice(5), 'vov-row2', null);
}
/* The card's line gains what the two dropped tiles carried and it did not. */
function vovIdentityLine(root, k) {
  const facts = root.parentElement?.querySelector('.idcard .idfacts');
  if (!facts) return;
  const x = el('span');
  x.className = 'vov-range';
  /* hours_since_fix is the tracker's newest fix EVER, not the range's last
     (CAL-T7): said so, beside the range's count. */
  x.innerHTML = `<b>In range</b> ${fmt(k.fixes)} fixes${k.hours_since_fix != null ? ` · the tracker\u2019s newest ${fmt(k.hours_since_fix, 1)} h ago` : ''}`
    + ` · ${countOf(k.drivers || 0, 'driver')} across ${countOf(k.platforms || 0, 'platform')}`;
  facts.append(x);
}
function vovDays(earnHost, bookHost, fixHost, daily, k) {
  const byDay = new Map(daily.map((d) => [String(d.day).slice(0, 10), d]));
  const keys = daily.map((d) => String(d.day).slice(0, 10)).sort();
  if (!keys.length) { [earnHost, bookHost, fixHost].forEach((h) => empty(h, 'Nothing on this vehicle in this window')); return; }
  const series = [];
  for (let t = Date.parse(`${keys[0]}T12:00:00Z`); t <= Date.parse(`${keys[keys.length - 1]}T12:00:00Z`); t += 864e5) {
    const key = dubaiDay(new Date(t));
    const d = byDay.get(key);
    const trips = d ? +d.trips || 0 : 0;
    const fixes = d ? +d.fixes || 0 : 0;
    series.push({ d: key, label: dayStr(key), trips, fixes, revenue: d && d.revenue != null ? +d.revenue : 0,
      nobook: !trips, idle: !trips && fixes > 0, none: !d });
  }
  earnHost.innerHTML = ''; bookHost.innerHTML = ''; fixHost.innerHTML = '';
  const e = el('div'); earnHost.append(e);
  gapBars(e, series, { x: 'd', y: 'revenue', label: 'fares', gapKey: 'nobook', gapLabel: 'no booking this day',
    valueFmt: (v) => money(v), color: '--mk-fill', onClick: (r) => { location.hash = href('day', r.d); } });
  const priced = series.filter((r) => r.revenue > 0);
  if (priced.length) {
    const best = priced.reduce((a, r) => (r.revenue > a.revenue ? r : a), priced[0]);
    const last = priced[priced.length - 1];
    /* /api/vehicle/daily's revenue is every booking's fare on EVERY channel
       (sum(price) FILTER has_fare) — Uber's included, though Uber is counted
       in Money in by its payout. The first draft of this caption said a
       channel paid by the week "puts its money in Money in, not here"; on
       production Uber's fares were most of this chart. The caption now says
       what the bars are, and that the Fares tile is on another basis — the
       plan's open question, not ruled here. */
    const sum = series.reduce((a, r) => a + r.revenue, 0);
    earnHost.append(el('p', 'cap', `The best day was ${dayStr(best.d)}, ${money(best.revenue)}; the last with a fare, ${dayStr(last.d)}, ${money(last.revenue)}. `
      + `These are the fares riders were charged on every channel, before commission — ${money(sum)} over the window. They are not Net earnings, which counts a channel believed on its payout by that payout; `
      + `and the Fares tile counts only the channels believed on their fares${k?.accounted_fares != null ? ` (${money(k.accounted_fares)})` : ''} — which of the two that tile should print is not yet ruled.`));
  } else earnHost.append(el('p', 'cap', 'No booking on this vehicle in this window reports a fare.'));
  const b = el('div'); bookHost.append(b);
  gapBars(b, series, { x: 'd', y: 'trips', label: 'bookings', gapKey: 'idle', gapLabel: 'the tracker saw it and nothing was booked',
    color: '--mk-fill', onClick: (r) => { location.hash = href('day', r.d); } });
  const idle = series.filter((r) => r.idle);
  if (idle.length) {
    const c = el('p', 'cap');
    c.innerHTML = `${countOf(idle.length, 'day')} with a tracker fix and no booking on any platform: `
      + idle.map((r) => `<a class="lnk" href="${href('day', r.d)}">${esc(dayStr(r.d))}</a>`).join(', ')
      + '. That is the figure the Idle days tile counts.';
    bookHost.append(c);
  }
  const f = el('div'); fixHost.append(f);
  gapBars(f, series, { x: 'd', y: 'fixes', label: 'tracker fixes', gapKey: 'none', gapLabel: 'no record for this vehicle on this day',
    color: sourceToken('fms') || '--mk-fill' });
  fixHost.append(el('p', 'cap', `${fmt(series.reduce((a, r) => a + r.fixes, 0))} fixes over ${countOf(series.filter((r) => r.fixes).length, 'day')}; `
    + 'every one with a position is on the Movement tab.'));
}
function vovWho(host, dd) {
  host.innerHTML = '';
  if (!dd.totals.length) { host.append(note('No custody records for this vehicle in this window.')); return; }
  const box = el('div'); host.append(box);
  hbars(box, dd.totals.slice(0, 8).map((t) => ({ label: t.driver_name || t.driver_ext_id, n: t.trips, t })),
    { signed: false, color: '--mk-fill',
      shareOf: (x) => `${countOf(x.t.days || 0, 'day')}${x.t.revenue ? ` · ${money(x.t.revenue)}` : ''}`,
      onClick: (x) => { if (x.t.driver_ext_id) location.hash = href('driver', x.t.driver_ext_id); } });
  if (dd.totals.length > 8) host.append(el('p', 'cap', `The 8 who held it most of ${fmt(dd.totals.length)}; the Drivers tab has everyone.`));
}
function vovChannels(host, mix) {
  host.innerHTML = '';
  const plat = (mix.platform || []).filter((r) => (+r.bookings || 0) > 0);
  const tracked = (mix.platform || []).filter((r) => !(+r.bookings > 0)).reduce((a, r) => a + (+r.n || 0), 0);
  if (!plat.length) { host.append(note('No booking on any channel in this window.')); return; }
  const box = el('div'); host.append(box);
  hbars(box, plat.map((r) => ({ label: sourceLabel(r.label), n: +r.bookings, plat: r.label, fares: r.revenue })), {
    signed: false, colorFor: (x) => sourceToken(x.plat) || '--mk-fill',
    shareOf: (x) => (x.fares != null && +x.fares > 0 ? money(x.fares) : 'no fare') });
  if (tracked) host.append(el('p', 'cap', `${countOf(tracked, 'tracker journey')} on this car ${tracked === 1 ? 'is' : 'are'} not bookings and ${tracked === 1 ? 'is' : 'are'} counted on no channel here.`));
  for (const [title, rows] of [['Service', mix.product || []], ['Payment', mix.payment || []]]) {
    const r2 = rows.filter((r) => (+r.bookings || 0) > 0).map((r) => ({ label: r.label === 'unknown' ? 'not reported' : r.label, n: +r.bookings }));
    host.append(el('h4', 'sub', title));
    const b = el('div'); host.append(b);
    if (r2.length) donut(b, r2, { as: 'bar100' });
    else b.append(note(`No booking carries a ${title.toLowerCase()} value.`));
  }
}
function vovHours(host, mix) {
  host.innerHTML = '';
  const hs = mix.hours || [];
  if (!hs.length) { empty(host, 'No trip record in this window'); return; }
  const by = new Map(hs.map((h) => [+h.h, +h.trips || 0]));
  const box = el('div'); host.append(box);
  barChart(box, Array.from({ length: 24 }, (_, h) => ({ h: String(h).padStart(2, '0'), n: by.get(h) || 0 })),
    { x: 'h', y: 'n', label: 'trip records', color: '--mk-fill' });
  host.append(el('p', 'cap', 'Bookings and the tracker\u2019s journeys together — this count does not split them.'));
}
function vovVerdicts(host, mv) {
  host.innerHTML = '';
  const bv = mv?.by_verdict || [];
  if (!mv) { host.append(note('The movement record could not be read.')); return; }
  if (!bv.length) { host.append(note('No seat-occupancy journey on this vehicle in this window.')); return; }
  const box = el('div'); host.append(box);
  hbars(box, bv.map((r) => ({ label: String(r.verdict).replace(/_/g, ' '), n: +r.n || 0, km: r.km, min: r.minutes, v: r.verdict })), {
    signed: false, color: '--mk-fill', shareOf: (x) => `${fmt(x.km)} km · ${fmt(x.min)} min`,
    onClick: (x) => { location.hash = href('segments', 'verdict', x.v); } });
  if (mv.dedupe_rule) host.append(el('p', 'cap', esc(mv.dedupe_rule)));
}
function vovSafety(kindHost, personHost, sf, plate) {
  kindHost.innerHTML = ''; personHost.innerHTML = '';
  if (!sf) { kindHost.append(note('The safety record could not be read.')); personHost.append(note('The safety record could not be read.')); return; }
  const types = sf.by_type || [];
  if (!types.length) kindHost.append(note('No harsh-driving event on this vehicle in this window.'));
  else {
    const box = el('div'); kindHost.append(box);
    hbars(box, types.map((r) => ({ label: r.device === true ? `${r.alert_type} (tracker fault)` : r.alert_type, n: +r.n || 0, device: r.device === true })), {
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
  /* Utilisation is a † cell only when it IS absent: a car the report covers
     prints its share in the band, and a cell saying "not reported" beside it
     would be a reason that is not the true one. */
  const cells = [
    ...(k.utilisation == null ? [{ label: 'Utilisation', fig: null, none: 'Not reported',
      why: k.utilisation_feed === false ? 'No per-vehicle utilisation feed is collected: nothing this product reads reports a car\u2019s online hours yet (Uber\u2019s fleet analytics report carries them and is not read), so these figures are empty for every car, not only this one.'
        : allNull(k) ? 'No utilisation report in this window covers this vehicle: utilisation, hours online, hours on trip, earnings per hour and trips per online hour are all empty for it.'
          : 'The utilisation report carries some hours for this vehicle and no utilisation share.' }] : []),
    { label: 'A channel statement for this car', fig: null, none: k.accounted_statements ? 'Counted' : 'None',
      why: k.accounted_statements ? `${money(k.accounted_statements)} of statement net reaches this car and is in Net earnings.`
        : 'No channel\u2019s statement net reaches this car in this window; its Net earnings is fares and attributed payouts.' },
    ...(k.drivers ? [{ label: 'Whether its drivers are that many people', fig: null, none: `${fmt(k.drivers)} counted`,
      why: `Counted through the person register: accounts it joins are one person, and two it has not joined count twice. The custody list holds ${countOf((dd.totals || []).length, 'account')}.` }] : []),
  ];
  if (allJ) cells.push({ label: 'Journeys with a hole in the telemetry', hl: cut > 0, fig: cut ? `${fmt(cut)} of ${fmt(allJ)}` : null, none: 'None',
    why: cut ? 'Their telemetry has a hole, so the matcher could not judge them either way.' : 'Every seat-occupancy journey on this car had unbroken telemetry.' });
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, cells);
  pageFoot({ colophon: [windowLabel(), 'one vehicle'] }, root);
}

/* ── tab: drivers ────────────────────────────────────────────────────────── */
/* Under the page contract (plan §4 #vehicle/drivers): restyled only — both
   custody tables, every column and sort kept; a platform is a swatch beside
   an ink label, never coloured text. */
const chanCell = (p) => (`<span class="pchip">${swatch(p)}${esc(sourceLabel(p))}</span>`);
async function tabDrivers(root, plate) {
  const tot = panel('Who has held this car', 'Totals for this window. Click a name to open that driver.'); root.append(tot.panel);
  const tl = panel('Who held it, day by day', 'More than one row on a day means the car changed hands.'); root.append(tl.panel);
  [tot.body, tl.body].forEach(loading);
  const dd = await qAll('/api/vehicle/drivers-detail', { plate });

  tot.body.innerHTML = '';
  if (!dd.totals.length) { tot.body.append(note('No custody records for this vehicle in this window.')); }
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
      { label: 'As primary', key: 'primary_days', num: true },
      { label: 'Trips', key: 'trips', num: true },
      { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km) },
      { label: 'Fares', key: 'revenue', num: true, absent: UBER_FARE,
        render: (r) => (r.revenue ? money(r.revenue) : '—') },
      { label: 'Held', key: 'last_day',
        sortValue: (r) => (r.last_day ? Date.parse(r.last_day) : null),
        render: (r) => `${dateStr(r.first_day)} → ${dateStr(r.last_day)}` },
    ], { sortable: true, sortId: 'vcust', defaultSort: { key: 'trips', dir: 'desc' } });
    tot.body.append(t);
  }

  tl.body.innerHTML = '';
  tl.body.append(tableFrom(dd.days.slice(0, 120), [
    { label: 'Day', key: 'day', render: (r) => dayStr(r.day) },
    { label: 'Driver', key: 'driver_name',
      render: (r) => entity('driver', r.driver_ext_id, r.driver_name || r.driver_ext_id) },
    { label: 'Platform', key: 'platform', render: (r) => (chanCell(r.platform)) },
    { label: 'Trips', key: 'trips', num: true },
    { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km) },
    { label: 'First', key: '_a', render: (r) => timeStr(r.first_trip_at) },
    { label: 'Last', key: '_b', render: (r) => timeStr(r.last_trip_at) },
    { label: 'Primary', key: 'is_primary', render: (r) => (r.is_primary ? '●' : '—') },
  ], { sortable: true, sortId: 'vcustdays', defaultSort: { key: 'day', dir: 'desc' } }));
  /* A table that ends on exactly 120 rows is a table somebody cut, and nothing
     here said so — on a car with a year of custody that is four months of days
     silently missing from the bottom of the list. */
  if (dd.days.length > 120) {
    tl.body.append(el('p', 'cap',
      `The 120 most recent of ${countOf(dd.days.length, 'day')} on which somebody held this `
      + 'vehicle. Sort by Day ascending to reach the earliest of them.'));
  }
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
  ? `<span class="pill" style="color:var(--sem-neg)">${esc(v)}</span>` : pill(v || 'unknown'));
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
  const verd = panel('Movement matched to a booking (whole window)',
    'Every period the car moved in this range, matched against a booking. Not the day above.');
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
      n.innerHTML = 'No GPS fix has ever been stored for this plate — this vehicle carries no tracker we '
        + 'can read, which is a different thing from a tracker that has gone quiet.'
        + (tripsTab ? ` Its bookings are still on the <a class="lnk" href="${tripsTab}">Trips tab</a>.` : '');
      return now.body.append(n);
    }
    const recent = track.slice(-40).reverse();
    const age = Math.round((Date.now() - Date.parse(recent[0].captured_at)) / 60000);
    now.body.append(el('p', 'cap', age < 60
      ? `Last fix ${countOf(age, 'minute')} ago — CABMAN polls every five minutes.`
      : `Last fix ${dtStr(recent[0].captured_at)}. This tracker is not currently reporting.`));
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
      ? `${mv.parked.length} places this vehicle stood still. Pick a day above to replay its route instead.`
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
    hbars(verd.body, mv.by_verdict.map((v) => ({ label: v.verdict.replace(/_/g, ' '), n: v.n })),
      { label: 'label', value: 'n', signed: false, color: '--mk-fill' });
    const un = mv.by_verdict.find((v) => v.verdict === 'unauthorized');
    if (un) {
      const bs = un.by_source || {};
      verd.body.append(el('p', 'cap',
        `${countOf(un.n, 'period')} covering ${fmt(un.km)} km had the seat occupied and the `
        + 'vehicle moving with no booking on any channel, a ride counted once across providers. '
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
    { label: 'Km', key: 'distance_km', num: true, render: (r) => fmt(r.distance_km, 1) },
    { label: 'Top speed', key: 'top_speed', num: true, render: (r) => (r.top_speed ? `${fmt(r.top_speed)} km/h` : '—') },
    { label: 'Verdict', key: 'verdict', render: (r) => (verdictChip(r.verdict)) },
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
    + `<a href="${href('segments', 'plate', plate)}">All of them, filterable by verdict</a>.`));
  else if (mv.segments.length) seg.body.append(el('p', 'cap',
    `<a href="${href('segments', 'plate', plate)}">The same periods with the verdict filter and the evidence trail</a>.`));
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
/* Under the page contract (plan §4 #vehicle/earnings): all tiles, both
   tables and both charts kept — the tiles as the 00 band, untoned (a fare
   coverage is a level), exact money; a channel is a swatch and an ink label,
   never a pill; the two day-by-day charts stay two charts. */
async function tabEarnings(root, plate) {
  const AKB = glanceBand(root, windowLabel());
  const kpiHost = el('div'); (AKB.tilesHost).append(kpiHost); loading(kpiHost);
  const g = el('div', 'grid g2'); root.append(g);
  const chP = panel('By channel', 'Fares are measured per trip; attributed pay is a share of a driver payout'); g.append(chP.panel);
  const drvP = panel('By driver', 'Whose payout, and how much of it this vehicle earned'); g.append(drvP.panel);
  const dayP = panel('Day by day', 'The two series side by side — a gap in one is not a gap in the other'); root.append(dayP.panel);
  [chP.body, drvP.body, dayP.body].forEach(loading);

  const e = await qAll('/api/vehicle/earnings', { plate });
  const t = e.totals;

  const EARN_TILES = [
    /* Which channels' payouts are IN this figure, and which are deliberately
       out. `attributed_earnings` and `accounted_payouts` differ by exactly
       Yango's payout, because Yango prices per trip AND pays out — counting
       both would count those bookings twice — and the exclusion was invisible,
       so the Overview tile and this one disagreed by AED 1,818 with nothing
       on either page to reconcile them. */
    { label: 'Attributed pay', value: money(t.attributed),
      sub: (t.attributed_platforms || e.attributed_platforms || []).length
        ? `share of driver payouts from ${(t.attributed_platforms || e.attributed_platforms).join(', ')}, `
          + 'net of commission'
        : 'share of driver payouts, net of commission',
      tone: t.attributed > 0 ? 'good' : null },
    { label: 'Measured fares', value: money(t.fares),
      sub: `on ${fmt(t.priced_bookings)} of ${fmt(t.bookings)} bookings` },
    { label: 'Fare coverage', value: t.fare_coverage_pct != null ? pct(t.fare_coverage_pct) : '—',
      sub: `${fmt(t.priced_platforms)} of ${fmt(t.platforms)} channels price per trip`,
      tone: t.fare_coverage_pct == null ? null : t.fare_coverage_pct >= 80 ? 'good' : t.fare_coverage_pct >= 30 ? 'warn' : 'critical' },
    { label: 'Drivers paid', value: fmt(e.attributed.length), sub: 'contributed pay to this asset' },
  ];
  kpiHost.remove();
  /* "AED 0.00" is not a measurement when nothing was there to measure: no
     payout overlapping this car, or no booking carrying a fare. Those two
     tiles go ABSENT with the reason the tables below give in words. */
  const why = {
    'Attributed pay': !e.attributed.length && 'no driver payout overlaps this vehicle in this window — its channels price per trip, or the payouts for these dates are not collected yet',
    'Measured fares': !t.priced_bookings && `none of its ${fmt(t.bookings)} bookings reports a fare`,
    'Fare coverage': t.fare_coverage_pct == null && 'no booking on this vehicle reports a fare',
  };
  glance(AKB.tilesHost, bandTiles(EARN_TILES.map((x) => (why[x.label] ? { label: x.label, na: why[x.label], ...(x.label === 'Attributed pay' ? { hero: true } : {}) } : x))).tiles);

  /* The sentence that stops the two columns being read as one. Without it the
     smaller number looks like the answer and the larger like a duplicate. */
  if (e.caveat) root.insertBefore(note(e.caveat), g);

  chP.body.innerHTML = '';
  const byChannel = e.by_platform.map((r) => ({
    ...r,
    attributed: e.attributed.filter((a) => a.platform === r.platform)
      .reduce((a, x) => a + Number(x.attributed || 0), 0),
  }));
  if (!byChannel.length) chP.body.append(note('No bookings for this vehicle in this window.'));
  else chP.body.append(tableFrom(byChannel, [
    { label: 'Channel', key: 'platform', render: (r) => (`<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>`) },
    { label: 'Bookings', key: 'bookings', num: true },
    { label: 'Measured fares', key: 'fares', num: true,
      render: (r) => (r.fares != null ? money(r.fares) : '—') },
    { label: 'Attributed pay', key: 'attributed', num: true,
      render: (r) => (r.attributed > 0 ? money(r.attributed) : '—') },
    { label: 'Km', key: 'km', num: true, render: (r) => (r.km ? fmt(r.km) : '—') },
  ], { compact: true, sortable: true, sortId: 'vchan', defaultSort: { key: 'bookings', dir: 'desc' } }));
  chP.body.append(el('p', 'cap',
    'A channel with bookings and no fares prices nothing per trip — its money is in the attributed column, or nowhere yet.'));

  drvP.body.innerHTML = '';
  if (!e.attributed.length) {
    drvP.body.append(note('No driver payout overlaps this vehicle in this window. '
      + 'Either the channels here price per trip, or the payout data has not been collected for these dates.'));
  } else {
    drvP.body.append(tableFrom(e.attributed, [
      { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
      { label: 'Channel', key: 'platform', render: (r) => (`<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>`) },
      { label: 'Attributed', key: 'attributed', num: true, render: (r) => money(r.attributed) },
      /* Named for the period it counts. "Trips here 288" was the trip count of
         the whole PAYOUT PERIOD, not of the window — the Drivers tab said 171
         for the same car and the same range, and neither number was labelled. */
      { label: 'Trips in the payout period', key: 'trips', num: true },
      { label: 'Period', key: 'period_start',
        absent: 'no statement attributed to this vehicle carries period bounds — the channel '
          + 'sent an amount and the days it covers without saying which days those are',
        render: (r) => (r.period_start
          ? `${dateStr(r.period_start)} → ${dateStr(r.period_end)}`
          : '<span class="ent-off" title="the statement carries no period bounds">—</span>') },
      { label: 'Days', key: 'days', num: true },
      /* An even split means the payout period recorded no trips to weight by,
         so the share is the weakest kind of inference this page makes. Marking
         it is the difference between a number and a number you can act on. */
      { label: 'Basis', key: 'any_even_split',
        render: (r) => pill(r.any_even_split ? 'even split' : 'by trips', null) },
    ], { compact: true, sortable: true, sortId: 'vattr', defaultSort: { key: 'attributed', dir: 'desc' } }));
    drvP.body.append(el('p', 'cap',
      'Attributed pay is a share of that driver’s payout for the period, split across the vehicles they '
      + 'held, weighted by trips. A payout period is weekly and straddles the edge of the window above, '
      + 'so "Trips in the payout period" is over the whole statement and will not match the Drivers tab, '
      + 'which counts this window.'));
  }

  dayP.body.innerHTML = '';
  if (!e.daily.length) dayP.body.append(note('Nothing to plot for this window.'));
  else {
    /* Two hosts, not one: both chart helpers clear the element they are given,
       so drawing the second into the same node erases the first — and the
       panel would silently show one series while claiming to show two. */
    const a = el('div'); const b = el('div');
    dayP.body.append(el('p', 'cap', 'Attributed pay — a share of driver payouts, by day'), a,
      el('p', 'cap', 'Measured fares — what riders paid on this vehicle’s own trips'), b);
    areaChart(a, e.daily, { x: 'day', y: 'attributed', valueFmt: (v) => money(v), color: '--mk-fill' });
    barChart(b, e.daily, { x: 'day', y: 'fares', label: 'Measured fares', valueFmt: (v) => money(v), color: '--mk-fill' });
  }
  pageFoot({ colophon: [windowLabel(), countOf(e.by_platform.length, 'channel')] }, root);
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
    { label: 'Harsh events', value: fmt(ev.drivingN),
      sub: k.alert_km != null ? `over ${fmt(k.alert_km)} km the feed covered` : 'no matched distance' },
    (() => {
      const a = alertRateFigure(k);
      return { label: 'Per 100 km', value: a.measured ? a.text : 'not measured',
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
      ? { label: 'Worst type', value: ev.driving[0].alert_type,
          sub: `${fmt(ev.driving[0].n)} events` }
      : { label: 'Worst type', value: '—',
          sub: ev.deviceN ? `nothing a driver did — all ${fmt(ev.deviceN)} events on this `
            + 'vehicle are its tracker reporting its own power loss'
            : 'no harsh-driving event on this vehicle in this window' }),
    /* The person who drove worst, not the person whose car has the worst
       wiring. by_driver's `n` now counts only what somebody did; a row with
       device_alerts and no driving events is not a candidate for this tile. */
    (() => {
      const worst = (sf.by_driver || []).find((r) => (+r.n || 0) > 0);
      return { label: 'Most events', value: worst?.driver_name || '—',
        sub: worst ? `${fmt(worst.n)} events`
          : (ev.deviceN ? 'nobody — every event here is the tracker, not a driver'
            : 'no harsh-driving event to attribute') };
    })(),
  ];
  {
    kpiHost.remove();
    const a = alertRateFigure(k);
    const fr = fleetK?.alerts_per_100km != null ? Number(fleetK.alerts_per_100km) : null;
    glance(AKB.tilesHost, bandTiles(SAFE_TILES.map((x) => {
      if (x.label !== 'Per 100 km') return x;
      if (!a.measured) return { label: x.label, na: a.title || 'not measured in this window' };
      return { ...x, hero: true, ...(fr != null ? { delta: { value: a.value - fr, kind: 'gap', invert: true, d: 1, of: `against the fleet's ${fmt(fr, 1)}` } } : {}) };
    })).tiles);
  }

  types.body.innerHTML = '';
  if (!sf.by_type.length) types.body.append(note('No harsh-driving events for this vehicle in this window.'));
  else {
    /* Marked in the bar's own label. This chart is headed "harsh driving" and
       drew Main Power Lost as its longest bar on a car whose tracker was
       dying — the biggest thing on the page being the one thing nobody did. */
    hbars(types.body, sf.by_type.map((r) => ({
      label: r.device === true ? `${r.alert_type} (tracker fault)` : r.alert_type, n: r.n, device: r.device === true,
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
          : `<span class="ent-off" title="no custody record for this vehicle on the day of these events">${esc(r.driver_name)}</span>`) },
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
      { label: 'Booked km here', key: 'booked_km', num: true,
        sortValue: (r) => (r.booked_km ?? r.km ?? null),
        render: (r) => ((r.booked_km ?? r.km)
          ? fmt(r.booked_km ?? r.km)
          : '<span class="ent-off" title="no booking of theirs on this plate carries a distance">—</span>') },
      { label: 'Per 100 km', key: '_r', num: true,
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
      + 'unknown driver. Rates are over BOOKED kilometres on this plate, which is the same basis the '
      + 'fleet safety page uses, so the two are comparable.'
      + (missing > 0 ? ` ${countOf(missing, 'event')} on this vehicle could not be attributed to anybody.` : '')));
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
    { label: 'Event', key: 'alert_type' },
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

/* ── tab: compliance ─────────────────────────────────────────────────────── */
/* Under the page contract (plan §4 #vehicle/compliance): restyled only — the
   documents table and its days-left sort, the specification and the photo
   note kept. Days left is a word, as on #compliance: expired in the negative
   colour with its minus, under 30 days in ink at weight (amber is not a
   token) in an ink outline chip, the rest grey; the platform a swatch and
   an ink label, its status an outline chip. */
async function tabCompliance(root, plate, prof) {
  const p = panel('Documents', 'Everything with an expiry date attached to this vehicle'); root.append(p.panel);
  const docs = prof.documents || [];
  p.body.innerHTML = '';
  if (!docs.length) {
    p.body.append(note('No documents collected for this vehicle. Uber publishes these per vehicle; they appear once the fleet-portal collector has run against an account that can see them.'));
  } else {
    p.body.append(tableFrom(docs, [
      { label: 'Document', key: 'doc_type' },
      { label: 'Platform', key: 'platform', render: (r) => (chanCell(r.platform)) },
      { label: 'Status', key: 'status', render: (r) => pill(r.status || '—', null) },
      { label: 'Expires', key: 'expires_at', render: (r) => dayStr(r.expires_at) },
      { label: 'Days left', key: 'days_left', num: true, render: (r) => (r.days_left == null
        ? (/^expired$/i.test(r.status || '') ? ('<span style="color:var(--sem-neg);white-space:nowrap">expired · no date</span>') : '—')
        : (r.days_left < 0 ? `<span style="color:var(--sem-neg);white-space:nowrap">expired · −${fmt(Math.abs(r.days_left))} d</span>`
          : r.days_left < 30 ? pill(`${fmt(r.days_left)} d`) : `<span class="dim">${fmt(r.days_left)} d</span>`)) },
    ], { sortable: true, sortId: 'vdocs2', defaultSort: { key: 'days_left', dir: 'asc' } }));
    const soon = docs.filter((d) => d.days_left != null && d.days_left < 30);
    if (soon.length) p.body.append(el('p', 'cap',
      `${countOf(soon.length, 'document')} ${plural(soon.length, 'expires', 'expire')} within 30 days. `
      + 'Renewal in the UAE is not same-day — leaving it to the final week risks losing the vehicle '
      + 'from service.'));
  }

  const s = prof.spec || {};
  const spec = panel('Specification', 'As the fleet register and the platform profile describe it'); root.append(spec.panel);
  spec.body.innerHTML = '';
  const rows = [['Plate', prof.plate], ['Make', s.make], ['Model', s.model], ['Year', s.year],
    ['Colour', s.colour], ['VIN', s.vin], ['Fuel', s.fuel_type], ['Fleet', s.fleet_id],
    ['Platform record', s.platform ? `${s.platform} · ${s.vehicle_ext_id}` : null],
    ['Platform compliance', s.compliance_status]].filter(([, v]) => v != null && v !== '');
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
        `The photograph for this vehicle is served by ${esc(sourceLabel(s.platform) || 'the platform')} `
        + 'and could not be loaded. Nothing else on this page depends on it.'));
    };
    img.src = s.image_url;
    spec.body.append(img);
  }
  pageFoot({ colophon: ['documents and specification', countOf(docs.length, 'document')] }, root);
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
    { label: 'Km', key: 'distance_km', num: true, render: (r) => fmt(r.distance_km, 1) },
    { label: 'Product', key: 'product' },
    { label: 'Status', key: 'status', render: (r) => pill(r.status || '—', null) },
    { label: 'Fare', key: 'price', num: true,
      absent: `${UBER_FARE_WHY}, and Uber is most of what this vehicle carries — until a week has `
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
  earnings: tabEarnings, safety: tabSafety, compliance: tabCompliance, trips: tabTrips,
  /* The car's visits, costs and, for a Tesla, what the car says of itself. */
  garage: async (root, plate, prof) => (await import('./vehgarage.js')).renderCarGarage(root, plate, prof) };

/* ── page shell ──────────────────────────────────────────────────────────── */
export async function renderVehicle(root, plate, tab = 'overview') {
  /* Addressed with no id — a typed URL, a stale bookmark, a link whose id
     never got filled in. It went to the endpoint and printed the API's own
     complaint. #day has always answered this properly; these four did not. */
  if (!plate) return noneChosen(root, 'vehicle', 'vehicles', 'Every vehicle');
  const head = el('div'); root.append(head); loading(head);
  const body = el('div', 'stack'); root.append(body);

  let prof;
  try { prof = await qAll('/api/vehicle/profile', { plate }); }
  catch {
    head.innerHTML = `<div class="empty"><b>No such vehicle</b>Nothing in the record matches this plate.
      <a class="lnk" href="${href('vehicles')}">Back to all vehicles</a></div>`;
    return;
  }
  head.innerHTML = '';
  head.append(identityCard(prof));
  const tgt = el('p', 'cap veh-target');
  head.append(tgt);
  head.append(tabBar(VEHICLE_TABS, tab, (t) => href('vehicle', plate, t === 'overview' ? null : t)));
  targetLine(tgt, plate);

  const fn = TABS[tab] || tabOverview;
  await fn(body, plate, prof);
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
function bandSecondRow(AKB, tiles, cls, caption) {
  const host = el('div', cls);
  if (caption) host.append(el('p', 'cap', caption));
  const row = el('div', 'kpis glance');
  row.innerHTML = kpiTiles(tiles.map((t) => ({ ...t, glance: true, hero: false })));
  row.style.setProperty('--kpi-n', String(kpiCols(row.children.length)));
  host.append(row);
  AKB.tilesHost.after(host);
  return host;
}
