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

import { barChart, gapBars, areaChart, donut, hbars, empty, scatter } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, tabBar, pill, note, entity,
  dayStr, dateStr, dtStr, timeStr, money, pct, fmt, tripTime,
  custodyAsOf, sourceLabel, plural, countOf, asList, UBER_FARE, UBER_FARE_WHY,
  noneChosen, verdict, foldRows,
  trackerState, trackerSpeed, stillNote, alertRateFigure, splitAlerts,
  segSourceLabel, contract, glance, glanceBand, bandTiles, absenceBand, pageFoot, kpiTiles, kpiCols, sourceToken, swatch,
  carFaresNetOfUberFee, inFaresWord } from './ui.js';
import { qAll, href, parseHash, currentGen, alive, windowLabel, personAddr } from './data.js';
import { membersOf } from './cohorts.js';
import { dubaiDay } from './tz.js';
import { makeMap, fitTo, renderJourney } from './map.js';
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
const cdDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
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
  if (contract()) return tabOverviewAk(root, plate, prof);
  const kpiHost = el('div'); root.append(kpiHost); loading(kpiHost);
  const g1 = el('div', 'grid g23'); root.append(g1);
  const vol = panel('Trips and idle days', 'A bar per day. Days with a tracker fix but no trip are the ones that cost money.'); g1.append(vol.panel);
  const who = panel('Who has driven it', 'By trips in this window'); g1.append(who.panel);
  const g2 = el('div', 'grid g3'); root.append(g2);
  const prod = panel('Service type', 'Which service this car works'); g2.append(prod.panel);
  const plat = panel('Platform', 'Where its work comes from'); g2.append(plat.panel);
  const pay = panel('Payment', 'Card vs cash'); g2.append(pay.panel);
  const rev = panel('Revenue by day', 'Booked fare value'); root.append(rev.panel);
  vehCharging(root, plate);
  [vol.body, who.body, prod.body, plat.body, pay.body, rev.body].forEach(loading);

  const [k, daily, dd, mix] = await Promise.all([
    qAll('/api/vehicle/kpis', { plate }), qAll('/api/vehicle/daily', { plate }),
    qAll('/api/vehicle/drivers-detail', { plate }), qAll('/api/vehicle/mix', { plate }),
  ]);

  kpiHost.replaceWith(kpiRow([
    /* Bookings, not bookings-plus-their-telematics-twins. This tile counted
       both and captioned it "trips", so a vehicle whose tracker was reporting
       looked like it did two to three times the work of one whose tracker was
       not — a difference in what we collect, presented as a difference in how
       hard the car worked. */
    { label: 'Bookings', value: fmt(k.trips),
      sub: `${fmt(k.days_earning ?? k.days_worked)} earning days`
        + (k.telematics_journeys ? ` · ${fmt(k.telematics_journeys)} tracked journeys behind them` : '') },
    { label: 'Distance', value: `${fmt(k.km)} km`,
      sub: k.measured_trips
        ? `avg ${fmt(k.avg_km, 1)} km over ${fmt(k.measured_trips)} measured bookings`
        : 'no booking on this vehicle carries a usable distance' },
    /* Revenue, with the share of bookings it was actually measured over.
       This card read "AED 525 · AED 0.14 per km" against 277 bookings, and both
       numbers are true of the eleven trips that carry a fare and of nothing
       else. Uber's trip export has no fare column at all, so on a car that
       works mostly Uber this figure covers a few per cent of its work — and
       presented bare it reads as what the vehicle earned. The fleet page has
       carried this caveat for a while; the vehicle page had not. */
    /* Both halves. The card above showed fares alone, and this page is the one
       somebody opens to ask what a car is worth: a vehicle working mostly Uber
       led with the price of its handful of hotel bookings while the platform
       paid for the rest of its work by the week. That money was already on the
       page, three panels down, under "attributed". */
    { label: 'Net earnings', value: k.accounted ? money(k.accounted) : '—',
      sub: k.accounted
        ? [k.accounted_statements ? `${money(k.accounted_statements)} in statement net` : null,
          k.accounted_fares ? `${money(k.accounted_fares)} ${inFaresWord(k)}` : null,
          k.accounted_payouts
            ? `${money(k.accounted_payouts)} attributed from platform payouts` : null,
        ].filter(Boolean).join(' · ')
          + ` · ${(k.accounted_platforms || []).map(sourceLabel).join(', ')}`
        : 'no fare and no payout reaches this vehicle in this range' },
    { label: 'Fares', value: k.priced_trips ? money(k.accounted_fares) : '—',
      sub: !k.priced_trips
        ? 'no booking on this vehicle carries a fare'
        : `${k.accounted_fares_uber_fee != null ? 'Uber\u2019s less Uber\u2019s own fee on each trip \u00b7 ' : ''}`
          + `over ${fmt(k.priced_trips)} of ${fmt(k.trips)} bookings (${pct(100 * k.priced_trips / k.trips, 0)}) that report one`
          + (k.revenue_per_km ? ` · ${money(k.revenue_per_km, 'AED', 2)} per km over those` : ''),
      tone: k.priced_trips && k.trips && k.priced_trips / k.trips < 0.5 ? 'warn' : null },
    { label: 'Utilisation', value: k.utilisation != null ? pct(k.utilisation * 100, 1) : '—',
      sub: k.utilisation != null ? 'platform-reported, share of online time earning' : utilAbsent(k),
      tone: k.utilisation == null ? null : k.utilisation >= 0.5 ? 'good' : k.utilisation >= 0.3 ? 'warn' : 'critical' },
    /* Zero records is not zero idle days. A vehicle with nothing at all on it
       in this window scored "Idle days 0" and was painted GREEN — the best
       possible reading of a car we know nothing about. */
    (() => {
      const known = (k.fixes || 0) > 0 || (k.trips || 0) > 0;
      if (!known) {
        return { label: 'Idle days', value: '—',
          sub: 'no booking and no tracker fix in this window — nothing to judge either way' };
      }
      return { label: 'Idle days', value: fmt(k.idle_days), sub: 'reported a position, earned nothing',
        tone: k.idle_days === 0 ? 'good' : k.idle_days <= 3 ? 'warn' : 'critical' };
    })(),
    { label: 'Drivers', value: fmt(k.drivers), sub: `across ${countOf(k.platforms, 'platform')}` },
    /* Completion, which the endpoint has always returned and this page never
       drew. A car with a normal booking count and a poor completion rate is a
       different problem from an idle one, and the vehicle page was the only
       view of the fleet that could not tell them apart. Reported with its
       numerator, so the rate can be checked against the trips it came from. */
    { label: 'Completion', value: pct(k.completion_pct, 1),
      sub: k.outcome_n
        ? `${fmt(k.completed)} of ${fmt(k.outcome_n)} bookings whose platform reports an outcome`
        : 'no platform on this vehicle reports an outcome',
      tone: k.completion_pct == null ? null
        : Number(k.completion_pct) >= 95 ? 'good' : Number(k.completion_pct) >= 85 ? 'warn' : 'critical' },
    /* The rate, and the days it was measured over.
       ─────────────────────────────────────────────────────────────────────
       The sub-label read "N per 100 km" with nothing to say which days that
       covered, and it covered whichever ones the alert feed happened to be
       running for. On production 2026-09-02 the identical arithmetic made the
       fleet figure fall from 69.7 at 16 days to 41.5 at 30 across the feed's
       73-day hole, so a reader widening the range watched safety improve.
       The window is on the tile now, and a window the feed was dark for reads
       "not measured" rather than an em-dash the reader has to interpret. */
    /* alertRateFigure, not fmt(v, 1). One alert over three thousand kilometres
       is 0.033 per 100 km and prints as "0.0" at one decimal — the same false
       clean sheet an unmeasured car used to show, arrived at from the other
       side. It reads "<0.1" with the exact value in the tooltip. */
    (() => {
      const a = alertRateFigure(k);
      return { label: 'Harsh events', value: fmt(k.alerts),
        sub: a.measured
          ? `${a.text} per 100 km`
            + (k.alert_coverage?.basis ? ` · ${k.alert_coverage.basis}` : '')
          : a.title,
        tone: !a.measured ? null : a.value <= 5 ? 'good' : a.value <= 15 ? 'warn' : 'critical' };
    })(),
    { label: 'Last fix', value: k.hours_since_fix != null ? `${fmt(k.hours_since_fix, 1)}h ago` : '—', sub: `${fmt(k.fixes)} fixes in range`,
      tone: k.hours_since_fix == null ? null : k.hours_since_fix < 1 ? 'good' : k.hours_since_fix < 24 ? 'warn' : 'critical' },
  ]));

  vol.body.innerHTML = '';
  /* A day the endpoint omits is drawn as a HOLE, not as a touching bar.
     18 rows over a 31-day window were drawn as 18 adjacent bars, so a car that
     sat still from the 12th to the 18th looked like it worked every day at a
     lower rate. gapBars exists for exactly this: absent days are hatched,
     tracker journeys are drawn behind the bookings, and a car that moved
     without earning is visible instead of being a footnote. */
  const byDay = new Map(daily.map((d) => [String(d.day).slice(0, 10), d]));
  const keys = daily.map((d) => String(d.day).slice(0, 10)).sort();
  const series = [];
  if (keys.length) {
    for (let t = Date.parse(`${keys[0]}T12:00:00Z`); t <= Date.parse(`${keys[keys.length - 1]}T12:00:00Z`); t += 864e5) {
      const key = dubaiDay(new Date(t));
      const d = byDay.get(key);
      series.push({ d: key, trips: d ? +d.trips || 0 : 0, fixes: d ? +d.fixes || 0 : 0,
        uncollected: !d });
    }
  }
  gapBars(vol.body, series, { x: 'd', y: 'trips', label: 'bookings', secondary: 'fixes',
    secondaryLabel: 'tracker fixes', gapLabel: 'no record for this vehicle on this day',
    onClick: (r) => { location.hash = href('day', r.d); } });
  const idle = daily.filter((d) => !d.trips && d.fixes);
  if (idle.length) {
    const c = el('p', 'cap');
    c.innerHTML = `${countOf(idle.length, 'day')} with a tracker fix and no booking on any platform: `
      + idle.map((d) => `<a class="lnk" href="${href('day', String(d.day).slice(0, 10))}">${esc(dayStr(d.day))}</a>`).join(', ')
      + '. That is the figure the Idle days tile counts.';
    vol.body.append(c);
  }

  who.body.innerHTML = '';
  if (!dd.totals.length) who.body.append(note('No custody records for this vehicle in this window.'));
  else {
    hbars(who.body, dd.totals.slice(0, 8).map((t) => ({ label: t.driver_name || t.driver_ext_id, n: t.trips })),
      { label: 'label', value: 'n', seq: true,
        onClick: (d) => { const t = dd.totals.find((x) => (x.driver_name || x.driver_ext_id) === d.label);
          if (t) location.hash = href('driver', t.driver_ext_id); } });
    who.body.append(el('p', 'cap', 'Click a driver to open their pages.'));
  }

  donut(prod.body, mix.product.slice(0, 6));
  donut(plat.body, mix.platform.slice(0, 6));
  donut(pay.body, mix.payment.slice(0, 6));

  rev.body.innerHTML = '';
  const withRev = daily.filter((d) => d.revenue != null && +d.revenue > 0);
  if (!withRev.length) rev.body.append(note('No fare values on this vehicle’s trips in this window — the Uber trip export omits fares, so revenue only appears where the hotel or telematics feed supplied one.'));
  else areaChart(rev.body, withRev.map((d) => ({ label: dayStr(d.day), v: +d.revenue })), { x: 'label', y: 'v', valueFmt: (v) => money(v) });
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
const chanCell = (p) => (contract() ? `<span class="pchip">${swatch(p)}${esc(sourceLabel(p))}</span>` : esc(sourceLabel(p)));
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
            + (contract() ? ` · ${(r.platforms || []).map(chanCell).join(' ')}</span>`
              : ` <span class="dim">· ${esc((r.platforms || []).map(sourceLabel).join(', '))}</span></span>`)
          : contract() && (r.platforms || []).length ? (r.platforms || []).map(chanCell).join(' ')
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
    { label: 'Platform', key: 'platform', render: (r) => (contract() ? chanCell(r.platform) : sourceLabel(r.platform)) },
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
  if (contract()) pageFoot({ colophon: [windowLabel(), countOf(dd.totals.length, 'driver')] }, root);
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
  const ak = contract();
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
        : r.seat_occupied ? (ak ? pill('occupied') : '<span class="tag ok">occupied</span>') : '<span class="tag">empty</span>') },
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
      if (!ak) return kpiRow(tiles);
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
      ak ? { label: 'label', value: 'n', signed: false, color: '--mk-fill' } : { label: 'label', value: 'n', seq: true });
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
        + 'been judged, so nothing could be built. Collection gaps says whether CABMAN DT and FMS '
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
    { label: 'Verdict', key: 'verdict', render: (r) => (ak ? verdictChip(r.verdict) : pill(r.verdict || 'unknown',
      r.verdict === 'unauthorized' ? 'bad' : r.verdict === 'authorized' ? 'ok' : 'warn')) },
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
        return `<span class="${ak ? 'pill' : 'tag warn'}" title="${esc(out.length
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
  if (ak) pageFoot({ colophon: [windowLabel(), countOf(mv.days.length, 'replayable day')] }, root);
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
  const ak = contract();
  const AKB = ak ? glanceBand(root, windowLabel()) : null;
  const kpiHost = el('div'); (ak ? AKB.tilesHost : root).append(kpiHost); loading(kpiHost);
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
  if (ak) {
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
  } else kpiHost.replaceWith(kpiRow(EARN_TILES));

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
    { label: 'Channel', key: 'platform', render: (r) => (ak ? `<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>` : pill(sourceLabel(r.platform))) },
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
      { label: 'Channel', key: 'platform', render: (r) => (ak ? `<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>` : pill(sourceLabel(r.platform))) },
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
        render: (r) => pill(r.any_even_split ? 'even split' : 'by trips', ak ? null : r.any_even_split ? 'warn' : 'ok') },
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
    areaChart(a, e.daily, { x: 'day', y: 'attributed', valueFmt: (v) => money(v), ...(ak ? { color: '--mk-fill' } : {}) });
    barChart(b, e.daily, { x: 'day', y: 'fares', label: 'Measured fares', valueFmt: (v) => money(v), ...(ak ? { color: '--mk-fill' } : {}) });
  }
  if (ak) pageFoot({ colophon: [windowLabel(), countOf(e.by_platform.length, 'channel')] }, root);
}

/* Under the page contract (plan §4 #vehicle/safety): the tiles as the 00
   band, the per-100-km rate set against the fleet's (a worded delta, up is
   worse); the event bars in the FMS/InfoTrack identity — every event comes
   from that alert feed — with the tracker's own faults in ink, kept apart;
   the per-driver and recent-event tables unchanged. */
async function tabSafety(root, plate) {
  const ak = contract();
  const AKB = ak ? glanceBand(root, windowLabel()) : null;
  const kpiHost = el('div'); (ak ? AKB.tilesHost : root).append(kpiHost); loading(kpiHost);
  const g = el('div', 'grid g2'); root.append(g);
  const types = panel('Event types', 'What the tracker flagged'); g.append(types.panel);
  const drv = panel('Which driver was holding it', 'The person who held the car on the day of the event'); g.append(drv.panel);
  const line = panel('Events by day', ''); root.append(line.panel);
  const recent = panel('Recent events', 'Newest first, with location where the device reported one'); root.append(recent.panel);
  [types.body, drv.body, line.body, recent.body].forEach(loading);

  const [sf, k, fleetK] = await Promise.all([qAll('/api/vehicle/safety', { plate }), qAll('/api/vehicle/kpis', { plate }),
    ak ? qAll('/api/kpis').catch(() => null) : null]);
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
  if (ak) {
    kpiHost.remove();
    const a = alertRateFigure(k);
    const fr = fleetK?.alerts_per_100km != null ? Number(fleetK.alerts_per_100km) : null;
    glance(AKB.tilesHost, bandTiles(SAFE_TILES.map((x) => {
      if (x.label !== 'Per 100 km') return x;
      if (!a.measured) return { label: x.label, na: a.title || 'not measured in this window' };
      return { ...x, hero: true, ...(fr != null ? { delta: { value: a.value - fr, kind: 'gap', invert: true, d: 1, of: `against the fleet's ${fmt(fr, 1)}` } } : {}) };
    })).tiles);
  } else kpiHost.replaceWith(kpiRow(SAFE_TILES));

  types.body.innerHTML = '';
  if (!sf.by_type.length) types.body.append(note('No harsh-driving events for this vehicle in this window.'));
  else {
    /* Marked in the bar's own label. This chart is headed "harsh driving" and
       drew Main Power Lost as its longest bar on a car whose tracker was
       dying — the biggest thing on the page being the one thing nobody did. */
    hbars(types.body, sf.by_type.map((r) => ({
      label: r.device === true ? `${r.alert_type} (tracker fault)` : r.alert_type, n: r.n, device: r.device === true,
    })), ak ? { label: 'label', value: 'n', signed: false, colorFor: (x) => (x.device ? '--ink' : (sourceToken('fms') || '--mk-fill')) }
      : { label: 'label', value: 'n', seq: true });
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
  else barChart(line.body, sf.daily.map((d) => ({ label: dayStr(d.day), alerts: d.alerts })), { x: 'label', y: 'alerts', color: ak ? (sourceToken('fms') || '--mk-fill') : '--s2' });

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
  if (ak) pageFoot({ colophon: [windowLabel(), `${fmt(ev.total)} alerts`] }, root);
}

/* ── tab: compliance ─────────────────────────────────────────────────────── */
/* Under the page contract (plan §4 #vehicle/compliance): restyled only — the
   documents table and its days-left sort, the specification and the photo
   note kept. Days left is a word, as on #compliance: expired in the negative
   colour with its minus, under 30 days in ink at weight (amber is not a
   token) in an ink outline chip, the rest grey; the platform a swatch and
   an ink label, its status an outline chip. */
async function tabCompliance(root, plate, prof) {
  const ak = contract();
  const p = panel('Documents', 'Everything with an expiry date attached to this vehicle'); root.append(p.panel);
  const docs = prof.documents || [];
  p.body.innerHTML = '';
  if (!docs.length) {
    p.body.append(note('No documents collected for this vehicle. Uber publishes these per vehicle; they appear once the fleet-portal collector has run against an account that can see them.'));
  } else {
    p.body.append(tableFrom(docs, [
      { label: 'Document', key: 'doc_type' },
      { label: 'Platform', key: 'platform', render: (r) => (ak ? chanCell(r.platform) : sourceLabel(r.platform)) },
      { label: 'Status', key: 'status', render: (r) => pill(r.status || '—', ak ? null : r.status === 'ACTIVE' ? 'ok' : 'warn') },
      { label: 'Expires', key: 'expires_at', render: (r) => dayStr(r.expires_at) },
      { label: 'Days left', key: 'days_left', num: true, render: (r) => (r.days_left == null
        ? (/^expired$/i.test(r.status || '') ? (ak ? '<span style="color:var(--sem-neg);white-space:nowrap">expired · no date</span>' : pill('expired · no date', 'bad')) : '—')
        : ak ? (r.days_left < 0 ? `<span style="color:var(--sem-neg);white-space:nowrap">expired · −${fmt(Math.abs(r.days_left))} d</span>`
          : r.days_left < 30 ? pill(`${fmt(r.days_left)} d`) : `<span class="dim">${fmt(r.days_left)} d</span>`)
          : pill(r.days_left < 0 ? `expired ${Math.abs(r.days_left)}d ago` : `${r.days_left}d`, docTone(r.days_left))) },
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
  if (ak) pageFoot({ colophon: ['documents and specification', countOf(docs.length, 'document')] }, root);
}

/* ── tab: trips ──────────────────────────────────────────────────────────── */
/* Under the page contract (plan §4 #vehicle/trips): restyled only — paging,
   columns, newest-first order and the trip links kept; the platform a swatch
   and an ink label, the status an outline chip, fares exact. */
async function tabTrips(root, plate) {
  const ak = contract();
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
    { label: 'Platform', key: 'platform', render: (r) => (ak ? `<span class="pchip">${swatch(r.platform)}${esc(sourceLabel(r.platform))}</span>` : sourceLabel(r.platform)) },
    { label: 'From', key: 'pickup_addr' },
    { label: 'To', key: 'dropoff_addr' },
    { label: 'Km', key: 'distance_km', num: true, render: (r) => fmt(r.distance_km, 1) },
    { label: 'Product', key: 'product' },
    { label: 'Status', key: 'status', render: (r) => pill(r.status || '—', ak ? null : /cancel/i.test(r.status || '') ? 'warn' : 'ok') },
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
  if (ak) pageFoot({ colophon: [windowLabel(), `${fmt(total)} trip records`] }, root);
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
  earnings: tabEarnings, safety: tabSafety, compliance: tabCompliance, trips: tabTrips };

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
      : `${esc(`not counted today — it has not earned in the 7 days before, so today asks nothing of it`)}`);
  }
  const tt = r.totals;
  if (tt) {
    const ok = tt.earned >= tt.plan - 0.005;
    parts.push(`last ${esc(countOf(tt.days, 'settled day'))}: <b class="num ${ok ? 'tg-over' : 'tg-under'}">${esc(money(tt.earned))}</b> of ${esc(money(tt.plan))}`
      + `${tt.pct != null ? ` (${esc(fmt(tt.pct, 1))}%)` : ''}, at or over target on ${esc(countOf(tt.over, 'day'))}`);
  } else parts.push(esc('no settled day in the last 7 asked anything of it yet'));
  host.innerHTML = `${parts.join(' · ')} · <a class="lnk" href="${href('target')}">Target page</a>`;
}

/* ── the directory that links into the pages above ───────────────────────── */

/* ── the hours between drivers ────────────────────────────────────────────
   The tiles above answer "is this car earning". This answers the question
   underneath it: on a car two people share, how long does it stand still
   between them? Every per-day number in this product calls that car used on
   both days, so the change-over is the one cost of a shared asset that no
   other view can show.

   Rendered after the directory rather than beside it: the table above is what
   the page is for, and this query walks custody stint by stint. Loading it in
   the same Promise.all would hold the whole page on the slower of the two. */
async function handoverPanel(host) {
  let h;
  try { h = await qAll('/api/vehicles/handover'); } catch (e) { empty(host, 'Could not load handovers'); return; }
  const t = h?.totals || {};
  const rows = h?.plates || [];
  /* The skeleton is REPLACED. Everything below appends, so leaving it renders
     a finished panel with a spinner still turning above it — which a reader,
     and the smoke test, both read as "this never loaded". */
  host.innerHTML = '';
  if (!t.handovers) {
    empty(host, 'No car changed hands inside a day in this range');
    return;
  }
  const hrs = (v, d = 1) => (v == null ? '—' : `${fmt(v, d)} h`);

  /* The reading, first — the numbers below it are the detail. "Car-days" is
     the unit an operator prices: 8.6 hours across the fleet is a third of a
     car, and 260 hours is eleven cars that could have been rented out. */
  host.append(el('p', 'cap',
    `<b>${fmt(t.handovers)}</b> ${plural(t.handovers, 'change-over')} on `
    + `<b>${fmt(t.plates)}</b> ${plural(t.plates, 'car')} left the fleet standing for `
    + `<b>${hrs(t.handover_h, 0)}</b> — ${fmt(t.handover_days, 1)} car-days. `
    + `Half of them turn round inside <b>${hrs(t.median_h)}</b>`
    + (t.p90_h != null ? `, one in ten takes more than ${hrs(t.p90_h)}` : '') + '. '
    + (t.recoverable_h
      ? `The quickest quarter already manage ${hrs(t.quick_h)}; every change-over at that speed `
        + `would give back <b>${hrs(t.recoverable_h, 0)}</b>.`
      : '')));

  /* Ranked by hours lost, not by count: a car handed over twice with a
     six-hour gap each time costs more than one handed over ten times in
     twenty minutes, and sorting on the count says the opposite. */
  const top = rows.slice(0, 12);
  if (top.length > 2) {
    const bars = el('div'); host.append(bars);
    /* One measure across named cars, so one hue: the bar length already
       carries the magnitude and six colours would imply six categories. */
    hbars(bars, top.map((r) => ({ label: r.plate, n: r.idle_h, plate: r.plate })), {
      value: 'n', valueFmt: (v) => `${fmt(v, 1)} h`, signed: false, color: contract() ? '--mk-fill' : '--b500',
      onClick: (d) => { location.hash = href('vehicle', d.plate); },
    });
  }

  const cols = [
    { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Change-overs', key: 'handovers', num: true },
    { label: 'Hours idle', key: 'idle_h', num: true, render: (r) => hrs(r.idle_h) },
    { label: 'Median gap', key: 'median_h', num: true, render: (r) => hrs(r.median_h) },
    { label: 'Worst', key: 'worst_h', num: true, render: (r) => hrs(r.worst_h) },
    /* Named, because the fix is a conversation with two people and a table of
       plates does not say who to have it with. */
    /* Both people, both openable. A plate is not actionable — shortening a
       change-over is a conversation with the person who finished and the
       person who started, and this is the only column that names them. */
    { label: 'That one was', key: 'worst_from',
      render: (r) => {
        const [out, inc] = r.driver_refs || [];
        if (!out && !inc) return '';
        return `${out ? entity('driver', out.id, out.name) : '<span class="dim">—</span>'}`
          + ` → ${inc ? entity('driver', inc.id, inc.name) : '<span class="dim">—</span>'}`;
      },
      absent: 'No custody row behind these gaps names a driver.' },
    { label: 'Free from', key: 'worst_at', render: (r) => dtStr(r.worst_at) },
  ];
  foldRows(host, tableFrom(rows, cols, { compact: true, sortable: true, sortId: 'ho' }),
    { shown: 8, total: rows.length, noun: 'car', key: 'vehicles-handover' });

  /* What this measure cannot see, said where the numbers are.
     ─────────────────────────────────────────────────────────────────────
     A stint is one person's whole day on the car — first job to last — so two
     drivers who alternate INSIDE a day produce no gap here at all: the second
     person's stint sits inside the first's, and a car handed back and forth
     over one afternoon reads as no change-over. It errs downwards on purpose;
     nothing here is a gap the car did not actually have. */
  host.append(note('A stint is one person\'s whole day on the car, so two drivers who alternate '
    + 'within a single day produce no gap here. The measure is conservative — it never invents a '
    + 'change-over, and it misses the ones that happen inside a day.'));

  /* A car parked for a day or more between drivers is a different business to
     a slow change-over, and averaging the two lets one long-term-off-road
     vehicle set the fleet's handover time. Counted, named, and kept out. */
  if (t.parked) {
    host.append(note(`${countOf(t.parked, 'gap')} of a day or more `
      + `${plural(t.parked, 'is', 'are')} excluded — ${fmt(t.parked_days, 1)} car-days where the car went `
      + 'out of service between drivers rather than changing hands. Those are the idle assets the '
      + 'tiles above count.'));
  }
  /* …and the ones that have not come back (FIXLIST V12). The figure above is
     gaps that ENDED — a car still off the road at the window's end was in
     neither it nor the handovers, so the longest absences read as none. */
  if (t.still_out) {
    const named = (h.still_out || []).slice(0, 6)
      .map((r) => `${entity('vehicle', r.plate, r.plate)} (${fmt(r.days, 1)} d)`).join(', ');
    /* Built as markup, not through note(), which escapes its text: the
       plates are links to the cars, and escaped they printed as raw <a> tags. */
    host.append(el('div', 'note', esc(`${countOf(t.still_out, 'car')} ${plural(t.still_out, 'was', 'were')} still out of service `
      + `at the end of the window — no booking for a day or more since ${plural(t.still_out, 'its', 'their')} last driver, `
      + `${fmt(t.still_out_days, 1)} car-days so far, and not in the figure above: `)
      + named + esc(`${t.still_out > 6 ? `, and ${fmt(t.still_out - 6)} more` : ''}.`)));
  }
  /* The gap starts at the outgoing driver's DROP-OFF. Where a channel sends no
     drop-off time the request time stands in, and that gap is one trip too
     long — said here rather than quietly folded into the median. */
  if (t.custody_rows && t.timed_rows < t.custody_rows) {
    host.append(note(`${fmt(t.custody_rows - t.timed_rows)} of ${fmt(t.custody_rows)} custody records carry no `
      + 'drop-off time, so the gap after them is measured from the last request instead and reads one '
      + 'trip too long.', 'warn'));
  }
}

export async function renderVehicleDirectory(root) {
  /* Under the page contract (plan §4 #vehicles): the verdict as the 00
     statement, and the tiles in two rows — the operational six first (moved
     with no booking, the money the cars brought in, what a kilometre returns,
     took a booking, did not move, tracker gone quiet), then the register —
     untoned, every cohort link kept, the one printing the verdict's figure
     folded into it (ruling 7). Then money against distance and the lowest
     returns per kilometre, above the idle-hours list and the search and the
     full table, both unchanged; after #vehicles' own spread and tier panels,
     booked against tracked distance and a † band. */
  const ak = contract();
  const AKB = ak ? glanceBand(root, windowLabel()) : null;
  const vHost = ak ? AKB.vHost : el('div');
  if (!ak) root.append(vHost);
  const bar = el('div', 'toolbar');
  bar.innerHTML = `<input id="vdq" type="search" placeholder="Search by plate, make, model or driver…">
    <span class="cap" id="vdn"></span>`;
  if (!ak) root.append(bar);
  const kpiHost = el('div'); (ak ? AKB.tilesHost : root).append(kpiHost); loading(kpiHost);
  const moneyP = ak ? panel('Money against distance', 'One dot per car: the payout that reached it, against the kilometres it was booked for', 'veh-money') : null;
  const perKmP = ak ? panel('What a kilometre returned', 'The twelve lowest-returning cars, over a floor of 100 booked km', 'veh-perkm') : null;
  if (ak) { const g = el('div', 'grid g2'); g.append(moneyP.panel, perKmP.panel); root.append(g); loading(moneyP.body); loading(perKmP.body); }
  const hoP = panel('Idle hours between drivers',
    'Hours a car stood still between one driver dropping off and the next picking up'); root.append(hoP.panel);
  loading(hoP.body);
  /* WHERE CARS SPENT THE NIGHT (OVN, 2026-11-16). The operator: "add the
     overnight parking table on the fleet page". One night of every car the
     trackers reported that week — by area, the counts, a sortable table —
     from /api/overnight, drawn by api/public/overnight.js. Not awaited and
     its module fetched only now: the directory's figures above never wait
     for it (it reads a night of every car's fixes), and a refusal or a
     failure is said in this panel, never thrown at the page. */
  const ovnP = panel('Where cars spent the night',
    'The stay that held each car longest between 00:00 and 05:00 Dubai, from its tracker alone', 'veh-ovn');
  root.append(ovnP.panel);
  loading(ovnP.body);
  import('./overnight.js').then((m) => m.fleetOvernight(ovnP.body)).catch((e) => {
    if (!ovnP.body.isConnected) return;
    ovnP.body.innerHTML = '';
    ovnP.body.append(note(`Where cars spent the night could not be drawn: ${e?.message || e}`, 'warn'));
  });
  const tblP = panel('Every vehicle', 'Includes cars with no trips in this window. Those are the ones worth finding.');
  /* The search sits on the table it searches under the contract. */
  if (ak) root.append(bar);
  root.append(tblP.panel);
  loading(tblP.body);

  const [rows, fleet, roster, pd] = await Promise.all([
    qAll('/api/vehicles/directory'), qAll('/api/kpis').catch(() => ({})),
    /* Why a row is set aside, in the server's words (FIXLIST C18). */
    qAll('/api/fleet/roster').catch(() => null),
    /* Each car's PowerDrive charges in the window (CCD, 2026-12-14: a way
       into the per-car charging from the car list). The redesign only — the
       old skin's table is held byte for byte (arkiv_classic_frozen). */
    ak ? qAll('/api/charging/sessions').catch((e) => ({ _err: e })) : Promise.resolve(null),
  ]);
  /* null on every row when PowerDrive could not be read (or is not this
     reader's): the column then takes itself off with that reason. 0 is a car
     PowerDrive was read for and put no charge on. */
  const pdOk = pd && !pd._err && !pd.why && Array.isArray(pd.vehicles);
  const pdOf = new Map(pdOk ? pd.vehicles.map((v) => [v.plate, v]) : []);
  if (ak) for (const r of rows) r.pd_charges = pdOk ? (pdOf.get(r.plate)?.charges ?? 0) : null;
  const pdWhy = !pd || pdOk ? null : pd._err ? (pd._err.name === 'WithheldError' ? 'PowerDrive charging is not shown to your role'
    : `PowerDrive charging could not be read: ${pd._err.message}`) : pd.why || 'PowerDrive charging could not be read';
  /* THE PLATES THE TRACKER HAS STOPPED LISTING, and nothing else knows
     (FIXLIST C18, wired 2026-11-12). The directory flags each one with
     `set_aside` (api/vehicle_routes.js): on production that morning, 132 of
     the 273 rows were CABMAN plates whose last poll was days old, with no
     booking ever, no VIN, no document and no other feed. They stay in the
     table, marked, and stop counting in the figures above it — the Vehicles
     tile and this count read 141, not 273, and say why. */
  const asideN = rows.filter((r) => r.set_aside).length;
  const asideWhy = roster?.why || 'the tracker has stopped listing them';
  bar.querySelector('#vdn').textContent = asideN
    ? `${fmt(rows.length - asideN)} vehicles · ${fmt(asideN)} set aside` : `${rows.length} vehicles`;

  /* `trips` used to include telematics journeys, so a car that drove all month
     with no booking behind it counted as "Earning" — inverting the exact
     question the tile exists to answer. Three states now, and the middle one is
     the operationally interesting bucket that was hidden inside the first. */
  /* Counted through the registry, so the tile and the page behind it cannot
     drift apart — see api/public/cohorts.js. `earning` has no drill-down of
     its own (it is the whole point of the fleet, not an exception), so it
     stays a subtraction and the three still sum to the fleet. */
  /* THE FLEET IS THE CARS (FIXLIST V2, 2026-10-14). Every count below was
     over every plate with any record — 273 on production, 132 of them plates
     the CABMAN feed once reported and stopped listing — so the headline read
     "62% of the fleet took no booking" when the real figure was 35 of the 139
     cars. A car is a plate with a VIN; the rest stay in the table and are
     named as set aside, never silently dropped. The cohorts behind these
     tiles apply the same test (api/public/cohorts.js), so a tile and its list
     cannot disagree. */
  const cars = rows.filter((r) => r.vin);
  const setAside = rows.length - cars.length;
  const movedOnly = membersOf('vehicles-moved-no-booking', rows).length;
  const still = membersOf('vehicles-still', rows).length;
  const earning = cars.length - movedOnly - still;
  const tracked = cars.length - membersOf('vehicles-untracked', rows).length;
  const staleN = membersOf('vehicles-stale', rows).length;
  const expiring = membersOf('vehicles-docs-due', rows).length;

  /* The question this page answers is which cars are NOT working, and it opened
     on a search box and 170 rows sorted by the ones that are. */
  {
    const idle = cars.length - earning;
    const idlePct = cars.length ? Math.round((idle / cars.length) * 100) : 0;
    let claim, figure, unit, tone = null, recommend = null;
    if (movedOnly) {
      tone = 'bad';
      claim = `${countOf(movedOnly, 'vehicle')} moved with nothing paying for it`;
      figure = fmt(movedOnly); unit = 'moved, no money';
      recommend = 'The tracker logged the kilometres and no channel reported a booking against them. '
        + 'Unauthorized trips lists the journeys themselves.';
    } else if (idlePct >= 25) {
      tone = 'warn';
      claim = `${idlePct}% of the fleet took no booking in this window`;
      figure = fmt(idle); unit = 'standing still';
      recommend = expiring
        ? `${countOf(expiring, 'vehicle')} of the fleet also has a document expiring within 30 days.`
        : 'Sort by Idle to bring the longest-standing cars together.';
    } else {
      claim = `${fmt(earning)} of ${fmt(cars.length)} cars earned this window`;
      figure = fmt(earning); unit = 'earning';
    }
    verdict(vHost, {
      claim, figure, unit, tone, recommend,
      cohort: movedOnly ? 'vehicles-moved-no-booking' : idle ? 'vehicles-still' : null,
      meta: `${fmt(cars.length)} cars`,
      sub: `${fmt(earning)} took a booking, ${fmt(movedOnly)} moved without one, ${fmt(still)} did not move at all.`
        + (tracked < cars.length ? ` ${fmt(cars.length - tracked)} carry no tracker fix, so nothing can say where they are.` : '')
        /* The no-VIN plates, less the ones the tracker roster set aside —
           those are said apart, with the roster's reason, because "a record
           that is not a car we can identify" and "a listing the tracker has
           withdrawn, which nothing else ever knew" are different facts. Every
           set-aside row has no VIN (nothing but the tracker knew it), so the
           subtraction cannot go below nought. */
        + (setAside - asideN ? ` ${fmt(setAside - asideN)} other ${plural(setAside - asideN, 'plate', 'plates')} with no VIN — tracker or booking records that are not a car this fleet can identify — are in the table below and not counted here.` : '')
        + (staleN ? ` ${fmt(staleN)} have a tracker that has gone quiet.` : ''),
    });
    /* Its own warn note, under the verdict, rather than a clause on the
       verdict's sub-line — the focus pass folds a long sub-line out of sight
       under the contract (focus.js decide()), and this is the sentence that
       explains why the register is a third smaller than it was. */
    if (asideN) {
      vHost.append(note(`${fmt(asideN)} ${plural(asideN, 'plate is', 'plates are')} set aside: ${asideWhy}, and `
        + `nothing else holds a record of ${plural(asideN, 'it', 'them')} — marked in the table below and not `
        + 'counted anywhere on this page.', 'warn'));
    }
  }

  /* HOW MANY CARS, which is not the same question as how many plates.
     ─────────────────────────────────────────────────────────────────────────
     A plate is the fleet's working name for a car and is reassigned; a VIN is
     the car. This page has always counted plates and called them Vehicles, and
     the VIN — held since sql/schema_v5.sql — was reachable only one car at a
     time through /api/vehicle/profile. So "we do not have 273 cars" was
     established by fetching 273 pages by hand and writing the answer down in a
     chat, where it could not be checked and did not survive.

     Both numbers, side by side, with the gap named. The gap is the honest part:
     a plate with no VIN is not a car this can identify, and calling the VIN
     count "the fleet" would be the same overclaim in the other direction. */
  const vins = new Set(rows.map((r) => r.vin).filter(Boolean));
  const noVin = rows.filter((r) => !r.vin).length;
  /* Two channels that BOTH FILED A VIN, and filed the same one. This counted
     rows whose vin_channels had two entries, which was every plate two channels
     held a record for — including plates where only one of them, or neither,
     had a VIN at all. "Confirmed by two channels" over a car one channel has
     never identified is the overclaim this tile exists to replace. */
  const agreed = rows.filter((r) => (r.vin_channels || []).length > 1 && r.distinct_vins === 1).length;
  /* And the opposite, which must never be quietly resolved: two channels that
     filed DIFFERENT VINs against one plate. Either the plate moved between two
     cars or a provider has it wrong, and both want a person's attention. */
  const disputed = rows.filter((r) => (r.distinct_vins || 0) > 1);
  /* The set-aside plates are ruled out, so they are not among the no-VIN
     plates this tile calls "neither counted nor ruled out". */
  const openNoVin = noVin - asideN;
  const VDIR_TILES = [
    { label: 'Vehicles', value: fmt(rows.length - asideN),
      sub: asideN ? `plates with a record · ${fmt(asideN)} more set aside` : 'plates with any record at all' },
    { label: 'Cars, by VIN', value: fmt(vins.size),
      /* Never "and the rest are duplicates". A plate with no VIN might be a
         car nobody filed one for or a plate that is not a car at all; this
         says which question is open rather than answering it. */
      sub: openNoVin
        ? `${fmt(openNoVin)} ${plural(openNoVin, 'plate carries', 'plates carry')} no VIN, so `
          + `${plural(openNoVin, 'it is', 'they are')} neither counted here nor ruled out`
        : asideN ? 'every plate still counted carries one' : 'every plate on the list carries one',
      tone: openNoVin ? 'warn' : 'good' },
    agreed
      ? { label: 'Confirmed by two channels', value: fmt(agreed),
          sub: 'two providers filed the same VIN against this plate, so its identity is not '
            + 'one feed\u2019s word',
          tone: 'good' }
      : null,
    disputed.length
      ? { label: 'Two channels disagree', value: fmt(disputed.length),
          sub: 'two providers filed DIFFERENT VINs against one plate — either the plate moved '
            + 'between cars or one of them is wrong, and nothing here can say which',
          tone: 'critical' }
      : null,
    { label: 'Took a booking', value: fmt(earning), sub: `of ${fmt(cars.length)} cars, earned in this window`,
      tone: earning === cars.length ? 'good' : cars.length - earning > cars.length / 4 ? 'critical' : 'warn' },
    { label: 'Moved, no booking', value: fmt(movedOnly),
      sub: 'a tracker saw it drive (an FMS journey, or CABMAN above walking pace) and nothing paid for it',
      tone: movedOnly ? 'critical' : 'good',
      cohort: movedOnly ? 'vehicles-moved-no-booking' : null },
    { label: 'Did not move', value: fmt(still), sub: 'no booking and no journey',
      tone: still ? 'warn' : 'good',
      cohort: still ? 'vehicles-still' : null },
    /* Named, because the product carries two rules for the word "stale" and
       this page uses the other one. /api/vehicles flags a fix stale after 11
       minutes; /api/live flags it after 30, which is what #live and #map show.
       On the same fleet at the same moment that read 65 here and 50 there,
       with neither tile saying which rule it applied.

       They are not obviously reconcilable: measured on production, an FMS
       vehicle reports every ~5 minutes (median fix age 7 min across 83
       vehicles) while a CABMAN one sits at a median of 43. Eleven minutes
       calls most healthy CABMAN vehicles stale; thirty calls a silent FMS one
       fresh. Picking one number for both feeds is a decision about what the
       word should mean, so both tiles now state the rule they used instead. */
    { label: 'Tracked', value: fmt(tracked),
      sub: `${fmt(staleN)} quiet — no fix in 30 min (FMS) or 2 h (CABMAN)`,
      tone: staleN === 0 ? 'good' : 'warn' },
    /* Its own tile rather than a link on the one above: a tile whose number
       counts the cars that ARE tracked cannot lead to the ones that are not,
       and a reader who clicks 65 and lands on a list of 12 has been told two
       things at once. Whichever blind spot exists is the one named. */
    staleN
      ? { label: 'Tracker gone quiet', value: fmt(staleN), tone: 'warn',
          sub: 'reported a position once and has stopped',
          cohort: 'vehicles-stale' }
      : tracked < cars.length
        ? { label: 'No tracker fix', value: fmt(cars.length - tracked), tone: 'warn',
            sub: 'nothing can say where these are', cohort: 'vehicles-untracked' }
        : null,
    { label: 'Documents due', value: fmt(expiring), sub: 'expiring within 30 days',
      tone: expiring === 0 ? 'good' : 'critical',
      cohort: expiring ? 'vehicles-docs-due' : null },
  ];
  if (ak) {
    kpiHost.remove();
    vdirGlance(AKB, VDIR_TILES, rows);
    vdirMoney(moneyP.body, perKmP.body, rows);
  } else kpiHost.replaceWith(kpiRow(VDIR_TILES));
  /* Bookings with no vehicle recorded appear on no vehicle page, so this table
     sums to fewer trips than the fleet does. Said plainly, because a reader who
     adds the column up and gets a different number to the overview has no way
     to tell which of the two is wrong.

     Appended to the PANEL and not to its body: draw() clears the body on every
     search keystroke, so this caveat existed for exactly as long as it took the
     table to render and was then destroyed by the very next call. */
  if (fleet.trips_without_vehicle) {
    tblP.panel.append(note(`${countOf(fleet.trips_without_vehicle, 'booking')} in this window `
      + `${plural(fleet.trips_without_vehicle, 'carries', 'carry')} no vehicle at all, so they appear on `
      + 'no row here — this table sums to that many fewer trips than the fleet total on the overview.'));
  }

  const anyFleet = rows.some((r) => r.fleet_id);
  const cols = [
    { label: 'Plate', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    // Not the vehicle's identity — that is the plate beside it. A column
    // labelled "Vehicle" that prints a make and model and links nowhere reads
    // as a dead end when it is really a description.
    { label: 'Make & model', key: '_v', render: (r) => esc([r.year, r.make, r.model].filter(Boolean).join(' ') || '—') },
    ...(anyFleet ? [{ label: 'Fleet', key: 'fleet_id',
      render: (r) => (r.fleet_id ? pill(sourceLabel(r.fleet_id), 'plat') : '—') }] : []),
    /* With the as-of day. 28 of these rows named somebody whose custody record
       predates June, in the present tense, on the page an operator scans to
       decide who to ring about a car. */
    { label: 'Last held by', key: 'current_driver',
      sortValue: (r) => (r.current_driver || '').toLowerCase() || null,
      render: (r) => custodyAsOf(r.current_driver
        ? { name: r.current_driver, id: r.current_driver_id, day: r.current_driver_as_of || r.driver_as_of }
        : null) },
    { label: 'Bookings', key: 'trips', num: true, render: (r) => fmt(r.trips) },
    { label: 'Journeys seen', key: 'telematics_journeys', num: true,
      render: (r) => fmt(r.telematics_journeys) },
    { label: 'Days', key: 'days', num: true },
    { label: 'Days moved', key: 'days_moved', num: true,
      render: (r) => (r.days_moved == null
        ? '<span class="ent-off" title="no tracker on this vehicle">—</span>'
        : `${fmt(r.days_moved)}${r.cab_days_moved ? `<span class="dim" title="${fmt(r.cab_days_moved)} of them seen by CABMAN positions above walking pace"> · CABMAN ${fmt(r.cab_days_moved)}</span>` : ''}`) },
    { label: 'Booked km', key: 'km', num: true, render: (r) => fmt(r.km) },
    /* The column behind the "Moved, no booking" tile. The tile is painted
       critical off telematics_km and the table had no column carrying it, so
       fourteen vehicles whose tracker saw 20% more distance than their
       bookings account for could not be found from this page. */
    { label: 'Tracked km', key: 'telematics_km', num: true,
      render: (r) => {
        /* CABMAN reports positions, not journeys, so a CABMAN car has no
           tracked distance here even though it has a tracker (FIXLIST V3). */
        if (r.telematics_km == null) {
          return r.last_fix
            ? '<span class="ent-off" title="this car\'s tracker reports positions, not journeys, so it has no tracked distance">—</span>'
            : '<span class="ent-off" title="no tracker has reported this car">—</span>';
        }
        const over = r.km > 0 && r.telematics_km > r.km * 1.2;
        return `${fmt(r.telematics_km)}${over
          ? `<span class="dim" title="the tracker saw ${fmt(Math.round((r.telematics_km / r.km - 1) * 100))}% more distance than the bookings account for"> · +${
            Math.round((r.telematics_km / r.km - 1) * 100)}%</span>` : ''}`;
      } },
    /* The fares of the channels counted ON their fares, and the count of the
       bookings behind exactly that figure. Both halves were wider than the
       money they describe until the endpoint applied the income rule: a
       channel believed on its payout lends neither its fares nor its priced
       bookings to this cell. */
    { label: 'Fares', key: 'revenue', num: true, absent: UBER_FARE,
      render: (r) => (r.revenue
        ? `${money(r.revenue)}${r.priced_trips != null
          ? `<span class="dim" title="bookings behind this figure${asList(r.fares_platforms).length
            ? ` — the ones on ${asList(r.fares_platforms).map(sourceLabel).join(', ')}, the channel(s) counted on the fare they charge`
            : ', on the channels counted on the fare they charge'}"> · ${fmt(r.priced_trips)}</span>` : ''}`
        : `<span class="ent-off" title="no booking on this vehicle reports a fare — ${UBER_FARE_WHY}">—</span>`) },
    /* The money column this page was missing. Fares alone left 108 of 140
       vehicles blank on production, because Uber's export has no fare column
       and Uber is most of the work — on the page whose job is to rank assets
       by what they earn. This is the driver's payout attributed to the car
       they were in (api/attribution_sql.js), which is what the single-vehicle
       page and #economics have always shown.

       Its own column, never merged with the fares beside it: a fare is what a
       rider was charged for one trip, and this is a share of a net weekly
       payout after commission.

       And it is the CHOSEN payout, not the raw attribution. This cell held
       sum(attributed) over every channel, including Yango — which prices every
       booking it reports AND pays out weekly, so its money sat in this cell
       and in the Fares cell of the same row. On production 2026-09-02 the two
       readings of L36397 over the same two days were 1,899.58 here against the
       1,823.58 #economics chose, and fleet-wide 60,157.28 against 59,893.28.
       The raw figure is still worth having — it is the one that reconciles
       against what the platforms paid — so it rides in the tooltip under its
       own name rather than in the column. */
    { label: 'Payout', key: 'payout', num: true,
      absent: 'no payout period in this window reaches any of these vehicles',
      render: (r) => (r.payout == null
        ? `<span class="ent-off" title="${r.attributed != null
          ? `every channel that paid for this vehicle prices its own bookings, so its money is in the Fares column — the raw attribution is ${money(r.attributed)}`
          : 'no driver payout in this window is attributable to this vehicle'}">—</span>`
        : `${money(r.payout)}${r.payout_days
          ? `<span class="dim" title="days this payout covers${asList(r.payout_platforms).length
            ? ` on ${asList(r.payout_platforms).map(sourceLabel).join(', ')}` : ''}"> · ${fmt(r.payout_days)}d</span>` : ''}`
          + (r.payout_even_split
            ? '<span class="dim" title="at least one period had no trip counts to weight by, so it was split evenly across the days the driver held cars"> ·&nbsp;~</span>'
            : '')
          /* Named only where it differs, which is where a reader comparing
             this page with a payout statement would otherwise be short. */
          + (r.attributed != null && Math.abs(Number(r.attributed) - Number(r.payout)) >= 0.01
            ? `<span class="dim" title="every payout attributed to this vehicle is ${money(r.attributed)}; the difference is the pay of channels already counted on the fares beside this, which must not be added twice">&nbsp;*</span>`
            : '')) },
    ...(ak ? [{ label: 'PowerDrive charges', key: 'pd_charges', num: true, absent: pdWhy,
      render: (r) => (r.pd_charges == null ? ''
        : r.pd_charges ? `<a href="${href('vehicle', r.plate)}" title="${esc(`${fmt(pdOf.get(r.plate)?.kwh)} kWh in this window \u2014 day by day on the car's page`)}">${fmt(r.pd_charges)}</a>`
          : '<span class="ent-off" title="no PowerDrive charge put on this car in this window \u2014 it may charge elsewhere, or its drivers\u2019 wallets are not linked">\u2014</span>') }] : []),
    { label: 'Alerts', key: 'alerts', num: true },
    /* A count beside a Km column and no rate between them: a car doing 6,000km
       with 40 events and one doing 400km with 12 read as the first being
       worse.

       Read from the endpoint now, not divided here. Computed in the browser as
       alerts / km it was a numerator that stops at the alert feed's last good
       day over a denominator that runs to the edge of the window — the same
       arithmetic that made the fleet figure fall from 69.7 per 100 km at 16
       days to 41.5 at 30 on production 2026-09-02, across the feed's 73-day
       hole. The server measures it over the days the feed covered and says how
       many of the window's days those were. */
    { label: 'Per 100 km', key: 'alerts_per_100km', num: true,
      sortValue: (r) => alertRateFigure(r).value,
      render: (r) => {
        const a = alertRateFigure(r);
        /* The absence reason was unescaped straight into a title attribute — a
           quote in a server sentence would have broken out of it. */
        if (!a.measured) return `<span class="ent-off" title="${esc(a.title)}">—</span>`;
        return `<span${a.title ? ` title="${esc(a.title)}"` : ''}>${a.text}</span>`
          + `<span class="dim" title="the alert feed covered `
          + `${esc(String(r.alert_days))} of the ${esc(String(r.alert_window_days))} days in this `
          + 'window; distance from a day the feed was dark is in neither half of the rate">'
          + ` ·&nbsp;${esc(String(r.alert_days))}d</span>`;
      } },
    { label: 'Drivers', key: 'drivers', num: true,
      render: (r) => (r.drivers == null ? '—' : fmt(r.drivers)) },
    /* The VIN, and which channels filed it. Absent with a reason rather than
       blank: a car nobody has filed a VIN for is a car this product cannot
       identify, and an empty cell says nothing about why. */
    { label: 'VIN', key: 'vin',
      render: (r) => (r.vin
        ? `<code title="${esc(
          (r.distinct_vins || 0) > 1
            ? `${(r.vin_channels || []).map(sourceLabel).join(' and ')} filed DIFFERENT VINs `
              + 'against this plate. One of them is shown; nothing here can say which is the car.'
            : (r.vin_channels || []).length > 1
              ? `filed by ${(r.vin_channels || []).map(sourceLabel).join(' and ')} — two providers `
                + 'naming the same car, which is the strongest identity this fleet has'
              : `filed by ${(r.vin_channels || []).map(sourceLabel).join('') || 'one channel'} only`)}">`
          + `${esc(r.vin)}</code>`
        : '<span class="ent-off" title="no channel has filed a VIN for this plate, so nothing '
          + 'here can say whether it is a car the fleet already counts under another plate">—</span>') },
    /* The pill took its colour from staleness and its text from the provider's
       status word, so a tracker whose status string is "OFFLINE" rendered
       GREEN as long as the fix was recent. Both halves decide the tone now. */
    { label: 'Tracker', key: '_t',
      sortValue: (r) => (!r.last_fix ? 0 : r.stale ? 1 : 2),
      /* Under the page contract (plan §4 #vehicles) the tracker state is an
         outline chip: the word carries it, never a wash of colour. */
      render: (r) => {
        /* Set aside by the tracker roster (FIXLIST C18): "quiet" would say the
           tracker went silent on a car we have, which is not what happened. */
        if (r.set_aside) {
          return `<span title="${esc(`set aside: ${asideWhy}, and nothing else holds a record of this plate`)}">${pill('set aside', ak ? null : 'warn')}</span>`;
        }
        if (!r.last_fix) return pill('none', ak ? null : 'warn');
        /* status is the tracker's state in one vocabulary (moving / standing /
           quiet); the device's own word is a tooltip (FIXLIST V6). */
        const label = r.stale ? 'quiet' : (r.status || 'live');
        return `<span title="${esc(`${(r.tracker_source || 'tracker').toUpperCase()} last said ${r.device_status || 'nothing'}`)}">${pill(label, ak ? null : r.stale ? 'warn' : 'ok')}</span>`
          + (r.fix_age_min != null ? `<span class="dim" title="minutes since the last fix"> ${fmt(r.fix_age_min)}m</span>` : '');
      } },
    { label: 'Documents', key: 'doc_days_left', num: true,
      render: (r) => (r.doc_days_left == null
        ? '<span class="ent-off" title="no document with an expiry date on this vehicle">—</span>'
        /* Under the contract, as on #compliance: EXPIRED keeps the negative
           colour as text with its word, under 30 days is ink at weight, the
           rest grey — no fill. */
        : ak ? (r.doc_days_left < 0 ? '<span style="color:var(--sem-neg);white-space:nowrap">expired</span>'
          : r.doc_days_left < 30 ? `<b>${fmt(r.doc_days_left)}d</b>` : `<span class="dim">${fmt(r.doc_days_left)}d</span>`)
        : pill(r.doc_days_left < 0 ? 'expired' : `${r.doc_days_left}d`, docTone(r.doc_days_left))) },
    /* "never" only when there is no booking on record at all (FIXLIST V4): a
       car whose last booking falls before this window shows that date. */
    { label: 'Last trip', key: 'last_trip',
      sortValue: (r) => { const t = r.last_trip || r.last_trip_ever; return t ? Date.parse(t) : null; },
      render: (r) => (r.last_trip ? dateStr(r.last_trip)
        : r.last_trip_ever ? `<span class="dim" title="no booking in this window; this is its last booking on record">${dateStr(r.last_trip_ever)}</span>`
          : '<span class="ent-off" title="no booking on record for this plate">never</span>') },
  ];
  const draw = (list, term) => {
    tblP.body.innerHTML = '';
    if (!list.length) {
      /* The set-aside plates are searched too (they are in the table), but
         they are not "vehicles on the books" — the count says them apart. */
      tblP.body.append(note(`No vehicle matches “${term}”. Searching plate, VIN, make, model and driver `
        + `across the ${fmt(rows.length - asideN)} vehicles on the books`
        + (asideN ? ` and the ${fmt(asideN)} ${plural(asideN, 'plate', 'plates')} set aside` : '')
        + ' — every one is loaded, so this is the whole fleet and not a page of it.'));
      return;
    }
    const tbl = tableFrom(list, cols, {
      sortable: true, sortId: 'vdir', defaultSort: { key: 'trips', dir: 'desc' },
      onRow: (r) => { location.hash = href('vehicle', r.plate); },
    });
    foldRows(tblP.body, tbl, { shown: 12, total: list.length, noun: 'vehicle', key: 'vehicles-dir' });
  };
  draw(rows, '');
  bar.querySelector('#vdq').oninput = (e) => {
    const t = e.target.value.trim().toLowerCase();
    /* The VIN is searchable, because the sentence above says it is — and
       because a VIN is the one identifier that survives a plate change, so
       "which car was this" is a question only this field can answer. */
    /* THE BOX NEVER FILTERED (found in the review of WIRE, 2026-11-12; the
       line dates from 2026-08-21). It read `${plate} … ${model} ` +
       `${current_driver}`.toLowerCase().includes(t) — and a member call binds
       tighter than +, so that is a string plus a BOOLEAN: "L45235  Tesla Y
       false", truthy for every row and every term. Any search kept the whole
       register, and "No vehicle matches" below could never be reached. The
       haystack is joined first and searched once; a missing make or driver
       is left out rather than searched as the word "null". */
    const hay = (r) => [r.plate, r.vin, r.make, r.model, r.current_driver].filter(Boolean).join(' ').toLowerCase();
    const list = t ? rows.filter((r) => hay(r).includes(t)) : rows;
    /* THE SAME COUNT AS THE ONE ABOVE IT (review, 2026-11-12). This line
       counted every row, set-aside plates included, so the first keystroke
       turned "141 vehicles · 132 set aside" back into "273 of 273 vehicles"
       — the very figure the roster wiring took down, back on the page the
       moment anyone searched, and still there after the box was cleared. */
    const hitAside = list.filter((r) => r.set_aside).length;
    bar.querySelector('#vdn').textContent = `${fmt(list.length - hitAside)} of ${fmt(rows.length - asideN)} vehicles`
      + (hitAside ? ` · ${fmt(hitAside)} set aside` : '');
    draw(list, t);
  };
  await handoverPanel(hoP.body);
  return rows;
}

/* ── #vehicles under the page contract ───────────────────────────────────── */
/* THE MONEY THE CARS BROUGHT IN is each plate's CHOSEN payout summed
   (vehicle_payout_basis: a channel believed on its payout lends neither its
   fares nor its priced bookings to the row) — never added to the fares of the
   fare-basis channels, which are a rider's charge before commission and are
   named beside it. A KILOMETRE RETURNS is that payout over the booked km of
   the cars it reached, sum over sum; their km include any fare-basis bookings
   those cars also took, and the sub-line says whose km they are. */
const med = (a) => { const v = [...a].sort((x, y) => x - y); const n = v.length;
  return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : null; };
function vdirGlance(AKB, tiles, rows) {
  const paid = rows.filter((r) => Number(r.payout) > 0);
  const payout = paid.reduce((a, r) => a + Number(r.payout), 0);
  const km = paid.reduce((a, r) => a + (Number(r.km) || 0), 0);
  const fares = rows.filter((r) => Number(r.revenue) > 0).reduce((a, r) => a + Number(r.revenue), 0);
  /* Uber's part of that figure is its fares LESS Uber's own fee on the days
     Uber filed no statement for (FIX-STATUS UNS, ui.js
     carFaresNetOfUberFee), so it is not "a rider's charge" there. */
  const netUber = carFaresNetOfUberFee(rows);
  const moneyTile = paid.length
    ? { label: 'Money the cars brought in', value: money(payout),
      sub: `the payout of ${countOf(paid.length, 'earning car')}, the median ${money(med(paid.map((r) => Number(r.payout))))}`
        + (fares ? ` · ${money(fares)} of fares on fare-basis channels${netUber ? ' (Uber\u2019s less Uber\u2019s own fee)' : ''} beside it, not added` : '') }
    : { label: 'Money the cars brought in',
      na: fares
        ? (netUber
          ? `no payout reaches any car in this window; ${money(fares)} on fare-basis channels is counted from the fares \u2014 Uber\u2019s less Uber\u2019s own fee on each trip, any other channel\u2019s a rider\u2019s charge before its commission \u2014 and is not a payout`
          : `no payout reaches any car in this window; ${money(fares)} of fares on fare-basis channels is a rider's charge, not what the fleet kept`)
        : 'no payout and no fare reaches any car in this window' };
  const perKm = paid.length && km
    ? { label: 'A kilometre returns', value: money(payout / km), sub: `that payout over the ${fmt(km)} booked km of the cars it reached` }
    : { label: 'A kilometre returns', na: paid.length ? 'no car with a payout carries a booked distance' : 'no payout reaches any car in this window' };
  const by = Object.fromEntries(tiles.filter(Boolean).map((t) => [t.label, t]));
  const ops = [by['Moved, no booking'] && { ...by['Moved, no booking'], hero: true }, moneyTile, perKm,
    by['Took a booking'], by['Did not move'], by['Tracker gone quiet'] || by['No tracker fix']];
  const reg = ['Vehicles', 'Cars, by VIN', 'Confirmed by two channels', 'Two channels disagree', 'Tracked', 'Documents due']
    .map((l) => by[l]);
  const vf = AKB.vHost.querySelector('.vdct-fig > b')?.textContent.trim() || null;
  const { tiles: t1, dropped } = bandTiles(ops, { figure: vf });
  glance(AKB.tilesHost, t1);
  bandSecondRow(AKB, bandTiles(reg, { figure: dropped ? null : vf }).tiles, 'vdir-reg', 'The register');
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
function vdirMoney(host1, host2, rows) {
  host1.innerHTML = ''; host2.innerHTML = '';
  const go = (r) => { location.hash = href('vehicle', r.plate); };
  const dots = rows.filter((r) => Number(r.payout) > 0 && Number(r.km) > 0)
    .map((r) => ({ plate: r.plate, payout: Number(r.payout), km: Number(r.km) }));
  if (!dots.length) empty(host1, 'No car in this window carries both a payout and a booked distance.');
  else {
    const box = el('div'); host1.append(box);
    scatter(box, dots, { x: 'km', y: 'payout', label: 'plate', xLabel: 'booked km', yLabel: 'payout',
      yFmt: (v) => money(v), xFmt: (v) => fmt(v), onClick: go });
  }
  /* A car paid only on fare-basis channels has a fare and no payout, and the
     two are not the same money: its own chart, in its own unit, never on the
     payout axis above. */
  const fareOnly = rows.filter((r) => !(Number(r.payout) > 0) && Number(r.revenue) > 0 && Number(r.km) > 0)
    .map((r) => ({ plate: r.plate, fares: Number(r.revenue), km: Number(r.km) }));
  const chans = [...new Set(rows.flatMap((r) => [...asList(r.payout_platforms), ...asList(r.fares_platforms)]))];
  host1.append(el('p', 'cap', `${countOf(dots.length, 'car')} with a payout and a distance`
    + (chans.length ? `; the working cars file on ${chans.map(sourceLabel).join(', ')}` : '') + '.'));
  if (fareOnly.length) {
    host1.append(el('h4', 'sub', 'Cars paid only on the fare they charge'));
    const box = el('div'); host1.append(box);
    scatter(box, fareOnly, { x: 'km', y: 'fares', label: 'plate', xLabel: 'booked km', yLabel: 'fares',
      yFmt: (v) => money(v), xFmt: (v) => fmt(v), onClick: go });
    /* Uber's fares there are less Uber's own fee (FIX-STATUS UNS). */
    const netUber = carFaresNetOfUberFee(rows.filter((r) => fareOnly.some((x) => x.plate === r.plate)));
    host1.append(el('p', 'cap', `${countOf(fareOnly.length, 'car')} earning on fare-basis channels only: `
      + (netUber ? 'the fares, Uber\u2019s less Uber\u2019s own fee on each trip and any other channel\u2019s before its commission'
        : 'a rider\'s fare before commission')
      + ', drawn apart so it is never read as a payout.'));
  }
  const floor = 100;
  const per = dots.filter((r) => r.km >= floor).map((r) => ({ plate: r.plate, label: r.plate, n: Math.round((r.payout / r.km) * 100) / 100 }))
    .sort((a, b) => a.n - b.n).slice(0, 12);
  if (!per.length) { empty(host2, `No car booked ${floor} km or more with a payout behind it.`); return; }
  hbars(host2, per, { signed: false, color: '--mk-fill', valueFmt: (v) => `${money(v)}/km`, onClick: go });
  host2.append(el('p', 'cap', `The lowest, ${per[0].plate}, returned ${money(per[0].n)} a booked kilometre.`));
}
/* Called by V.vehicles after its own spread and tier panels. */
export function vdirTail(root, rows) {
  const p = panel('Booked against tracked distance', 'One dot per car that has both; the dashed line is where the two agree', 'veh-booked');
  root.append(p.panel);
  const dots = rows.filter((r) => Number(r.km) > 0 && Number(r.telematics_km) > 0)
    .map((r) => ({ plate: r.plate, km: Number(r.km), tkm: Number(r.telematics_km) }));
  if (!dots.length) empty(p.body, 'No car carries both a booked and a tracked distance in this window.');
  else {
    const box = el('div'); p.body.append(box);
    scatter(box, dots, { x: 'km', y: 'tkm', label: 'plate', xLabel: 'booked km', yLabel: 'tracked km',
      xFmt: (v) => fmt(v), yFmt: (v) => fmt(v), refLine: { slope: 1 }, onClick: (r) => { location.hash = href('vehicle', r.plate); } });
    const b = dots.reduce((a, r) => a + r.km, 0), t = dots.reduce((a, r) => a + r.tkm, 0);
    p.body.append(el('p', 'cap', `Over these ${countOf(dots.length, 'car')}: ${fmt(b)} km booked and ${fmt(t)} km tracked — `
      + (t >= b ? `${fmt(t - b)} km the tracker saw that no booking accounts for.` : `${fmt(b - t)} km booked beyond what the tracker saw.`)));
  }
  const still = membersOf('vehicles-still', rows).length;
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'What a car costs', fig: null, none: 'Not held',
      why: 'No lease, fuel, insurance or Salik feed reaches this product, so no car here has a cost to set against what it brought in.' },
    { label: 'Plates that never moved', hl: still > 0, fig: still ? `${fmt(still)} of ${fmt(rows.length)}` : null, none: 'None',
      why: still ? 'No booking and no journey in this window. The list is a tracker and register roster, not the working fleet, so a plate here may be a car off the road or no car at all.'
        : 'Every plate on the list took a booking or made a journey in this window.' },
    { label: 'Which distance is right', fig: null, none: 'Neither alone',
      why: 'Booked kilometres run from pickup to dropoff on a booking; the tracker counts every kilometre the car drove. The chart above is the gap between them.' },
  ]);
  pageFoot({ colophon: [windowLabel(), countOf(rows.length, 'vehicle')] }, root);
}
