/* One booking, and everything the record knows about it.
   ──────────────────────────────────────────────────────────────────────────
   Every trip table in this product ended in a row nobody could open. That is
   nine columns of a row that has twenty-odd, and the ones it dropped are the
   ones somebody asks for when a trip looks wrong: where exactly it started,
   how many seats, which fleet booked it, and what the provider actually sent.

   The money is the reason this is a page rather than a wider table. Uber's
   export carries no fare at all and its money arrives weekly as a payout for a
   DAY; the hotel channel prices every booking. Both fleets run both. A fare
   column alone is blank for most of this fleet's work, and a payout printed
   beside a trip reads as what the trip earned — which on a nine-trip day is
   nine times what it was. So the two sit in one panel that says which is
   which, and neither is shown without the other's caveat. */
import { empty, fmt, gapBars } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, note, entity, pill, money, pct,
  dayStr, dtStr, timeStr, sourceLabel, tierLabel, countOf, plural, noneChosen,
  trackerState, trackerSpeed, UBER_FARE_WHY, segSourceLabel, contract, glance, glanceBand, bandTiles, absenceBand, pageFoot } from './ui.js';
import { api, href } from './data.js';

const OUTCOME_TONE = { completed: 'ok', not_completed: 'warn' };
const coord = (a, b) => (a == null || b == null ? null
  : `${Number(a).toFixed(5)}, ${Number(b).toFixed(5)}`);

/* WHICH SURFACE FILED THE DAY'S FIGURES.
   ─────────────────────────────────────────────────────────────────────────
   /api/trip has returned `statement_day.source` since the day statement was
   added and this page has never read it — the only `.source` it touched was
   the telemetry Feed column below. So four money rows captioned "what the
   channel says" named no surface at all, and a caption that cannot be traced
   to a feed is not checkable: it was exactly that untraceability that let
   Uber's book print itself on Yango and Bolt pages for as long as it did.
   src/rollup.js:829 writes 'uber_rest' as the only non-ledger source today,
   and api/reconcile_routes.js:23 calls that surface Uber's earner-payments
   components, so the two agree on the words.

   A source this map does not know is printed as its own key rather than
   dropped or smoothed over. A database key at a reader is a small ugliness;
   a figure whose provenance the page quietly declined to state is the thing
   this whole panel exists to prevent. */
const STMT_SURFACE = {
  uber_rest: 'Uber’s earner-payments components',
  ledger: 'the operator’s imported ledger',
};
const stmtSurface = (s) => STMT_SURFACE[String(s || '').toLowerCase()]
  || (s ? `the ${s} feed` : 'a surface the record does not name');

/* ── #trip under the page contract ───────────────────────────────────────── */
/* These sit ABOVE renderTrip, not at the module end as on every other page:
   test/trip_raw_redaction slices this file from "What the provider actually
   sent" to the end and asserts no panel( call in that slice (the redaction
   note must stay one caption line). A contract helper placed after it reads
   as a new panel inside the raw block. Function declarations hoist, so the
   order changes nothing at run time. */
/* A fix's seat reading, by the rule the fixes table below already applies:
   FMS sends a live seat COUNT (occupied at 1 or more) and leaves
   seat_occupied null; CABMAN DT's pad sends seat_occupied. Reading only
   seat_occupied — the first draft — called every FMS fix "no seat reading"
   on a booking whose table showed "occupied · 1" beside it (measured on a
   production hotel booking, 2026-09-24). null = this fix carries neither. */
const seatOf = (f) => (f.source === 'fms' && f.seat_count != null ? Number(f.seat_count) >= 1
  : f.seat_occupied == null ? null : !!f.seat_occupied);
function tripGlance(AKB, tiles, d) {
  const t = d.trip, tm = d.trip_money;
  const by = Object.fromEntries(tiles.map((x) => [x.label, x]));
  const fixes = (d.telemetry || []).filter((f) => seatOf(f) != null);
  const occ = fixes.filter((f) => seatOf(f)).length;
  const route = [t.product ? tierLabel(t.product) : null, t.payment_type ? String(t.payment_type).replace(/_/g, ' ') : null].filter(Boolean).join(' · ');
  glance(AKB.tilesHost, bandTiles([
    /* An unpriced fare is ABSENT with the tile's own reason, and the tier
       and payment route stay the sub — joined, the first draft printed
       "Electric · braintree — Uber prices no trip — …" as one reason. */
    t.price != null ? { ...by.Fare, hero: true, sub: [route, by.Fare.sub].filter(Boolean).join(' — ') }
      : { label: 'Fare', hero: true, na: by.Fare.sub, sub: route || null },
    tm && tm.earnings != null ? { label: 'The driver earned', value: money(tm.earnings, 'AED', 2),
      sub: [tm.service_fee != null ? `service fee ${money(Math.abs(tm.service_fee), 'AED', 2)}` : null,
        tm.commission_pct != null ? `${fmt(tm.commission_pct)}% commission` : null].filter(Boolean).join(' · ') || 'from the payments report' }
      : { label: 'The driver earned', na: earnedWhy(t) },
    by.Distance, by.Time, by.Status, by.Product,
    fixes.length ? { label: 'Rider in the car', value: `${fmt(occ)} of ${fmt(fixes.length)}`, sub: 'tracker fixes with the seat sensor reading occupied' }
      : { label: 'Rider in the car', na: 'no tracker fix around this booking carries a seat reading' },
  ], { reasons: { Distance: 'this channel reported none', Time: 'no duration and no end time', Status: 'the channel sent no status' } }).tiles);
}
/* Why a booking has no per-booking earnings — the TRUE reason, by channel.
   /api/trip's trip_money is read off Uber's payments report (raw.uber_payments,
   api/trip_routes.js) and is "absent for every other channel, which report a
   price and no breakdown". The first draft said "the payments report carries
   no row for this booking" on a hotel booking, where there is no such report
   to carry one (production, 2026-09-24). */
const earnedWhy = (t) => (t.platform === 'uber'
  ? 'Uber\u2019s payments report carries no row for this booking'
  : `${sourceLabel(t.platform)} reports a price and no breakdown, so nothing says what the driver kept of it`);
function tripSpeed(root, d) {
  const T = d.telemetry || [];
  const sources = [...new Set(T.map((f) => f.source || 'tracker'))];
  const p = panel('The booking, and the trackers that watched it', 'Speed at each tracker fix, one chart per feed — two feeds are never interleaved.', 'trip-speed');
  root.append(p.panel);
  const t = d.trip;
  /* The occupancy rows are one per PROVIDER's reading, not one per ride:
     FMS live and FMS trip each report the same interval, so "2 occupied
     intervals" would count one ride twice. Name who reported instead. */
  const segBy = [...new Set((d.segments || []).map((r) => (r.source || r.source_label ? segSourceLabel(r) : 'a provider the row does not name')))];
  p.body.append(el('p', 'cap', esc(`Booked ${t.requested_at ? timeStr(t.requested_at) : 'at an unrecorded time'}`
    + ` · ended ${t.ended_at ? timeStr(t.ended_at) : 'at no recorded time'}`
    + (segBy.length ? ` · occupancy reported by ${segBy.join(' and ')}` : ' · no seat sensor reported occupancy around it'))));
  if (!T.length) { empty(p.body, 'No tracker fix falls around this booking.'); return; }
  /* segSourceLabel takes a segment ROW; a fix's feed is a plain source key
     and is named by sourceLabel, as the table's Feed column names it. The
     first draft passed the key to segSourceLabel and printed "provider not
     recorded" over both charts. And a tracker sends a speed only while the
     vehicle MOVES (ui.js trackerSpeed): an empty bar is a stationary fix, and
     a feed with no speed at all gets a sentence, not a chart of outlines.
     That sentence names the tracker rule only for the two trackers it is
     true of: production's /api/trip also returns Uber's driver-status rows
     as fixes ("ONLINE", no position, no speed) — a feed that never sends a
     speed, stationary or not. */
  for (const src of sources) {
    const mine = T.filter((f) => (f.source || 'tracker') === src);
    const rows = mine.map((f) => ({ x: timeStr(f.captured_at), v: f.speed == null ? null : +f.speed, none: f.speed == null }));
    const name = src === 'tracker' ? 'Feed not named' : sourceLabel(src);
    if (!rows.some((r) => r.v != null)) {
      p.body.append(el('p', 'cap', `<b>${esc(name)}</b> — ${esc(countOf(rows.length, 'fix', 'fixes'))}, none carrying a speed: `
        + (src === 'fms' || src === 'cabman' ? 'this tracker reports one only while the vehicle moves.'
          : 'this feed sends a status, not a speed.')));
      continue;
    }
    p.body.append(el('p', 'cap', `<b>${esc(name)}</b> — ${esc(countOf(rows.length, 'fix', 'fixes'))}`));
    const host = el('div'); p.body.append(host);
    gapBars(host, rows, { x: 'x', y: 'v', label: 'km/h', color: '--ink', gapKey: 'none',
      gapLabel: 'stationary — the tracker sends a speed only while moving',
      bucketNoun: 'fixes', inProgress: false, valueFmt: (v) => `${fmt(v)} km/h` });
  }
}
function tripAbsence(root, d) {
  const t = d.trip, tm = d.trip_money;
  const resid = tm && tm.fare != null && tm.earnings != null
    ? +(tm.fare + (tm.service_fee || 0) - tm.earnings).toFixed(2) : null;
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'Where the booking went', fig: t.pickup_lat != null ? 'Coordinates' : null, none: 'Address only',
      why: t.pickup_lat != null ? 'The channel sent coordinates for the ends of this booking.'
        : 'The channel sent address text and no coordinates, so the ends cannot be placed on a map.' },
    { label: 'How long the ride took', fig: t.duration_s != null ? `${fmt(Math.round(t.duration_s / 60))} min` : null, none: 'Not sent',
      why: t.duration_s != null ? 'The channel reported the duration.'
        : `${sourceLabel(t.platform)} sent no duration for this booking; request to end holds the approach and the wait.` },
    { label: 'How many rode', fig: t.seat_count ? countOf(t.seat_count, 'seat') : null, none: 'Not sent',
      why: t.seat_count ? 'The channel named the seats booked.' : 'No seat count on this booking.' },
    { label: 'Why the fare and the earnings do not meet', hl: resid != null && resid !== 0, fig: resid == null ? null : money(resid, 'AED', 2), none: 'Not computable',
      why: resid == null ? `${earnedWhy(t)}.`
        : 'Fare plus the service fee, less the earnings: what the platform\u2019s report does not itemise on this row.' },
  ]);
  pageFoot({ colophon: [sourceLabel(t.platform), t.local_day ? dayStr(t.local_day) : 'no day'] }, root);
}

export async function renderTrip(root, platform, id) {
  root.innerHTML = '';
  if (!platform || !id) {
    return noneChosen(root, 'trip', 'drivers', 'Every driver');
  }
  loading(root);
  let d;
  try {
    d = await api(`/api/trip?platform=${encodeURIComponent(platform)}&id=${encodeURIComponent(id)}`);
  } catch (e) {
    root.innerHTML = '';
    return empty(root, `No ${sourceLabel(platform)} trip with that id is on record. `
      + 'A trip is addressed by the provider’s own id, so a link survives a re-collection — '
      + 'but not a trip the provider has since withdrawn.');
  }
  root.innerHTML = '';
  const t = d.trip;
  const n = d.notes || {};

  /* The two ends of the journey, which is what a person means by "which
     trip". Addresses where the channel reports them, coordinates where it
     reports only those, and said plainly when it reports neither. */
  /* Under the page contract (plan §4 trip): a 00 band first — the fare the
     hero with its tier and payment route, the driver's earnings, distance,
     request to end, and the rider in the car from the seat sensor where one
     reported (ABSENT where none did) — then the header facts line, the speed
     each tracker saw over the booking (per source: FMS and CABMAN must not
     interleave), the money table and every table below unchanged, a † band. */
  const ak = contract();
  const AKB = ak ? glanceBand(root, t.local_day ? dayStr(t.local_day) : null) : null;
  const head = el('div', 'note');
  head.innerHTML = `<b>${esc(t.pickup_addr || coord(t.pickup_lat, t.pickup_lng) || 'pickup not reported')}</b>`
    + ' → '
    + `<b>${esc(t.dropoff_addr || coord(t.dropoff_lat, t.dropoff_lng) || 'drop-off not reported')}</b>`
    + `<br>${esc(sourceLabel(t.platform))}`
    + (t.fleet_id ? ` · ${esc(sourceLabel(t.fleet_id))}` : '')
    + (t.local_day ? ` · <a href="${href('day', t.local_day)}">${esc(dayStr(t.local_day))}</a>` : '')
    + (t.driver_ext_id
      ? ` · driven by ${entity('driver', t.driver_ext_id, t.driver_name || 'this driver')}` : '')
    + (t.plate ? ` · ${entity('vehicle', t.plate, t.plate)}` : '');
  root.append(head);

  const mins = t.duration_s == null ? null : Math.round(Number(t.duration_s) / 60);
  const TRIP_TILES = [
    { label: 'Status', value: t.status || '—', tone: OUTCOME_TONE[t.outcome] || null,
      sub: t.outcome && t.outcome !== t.status ? `normalised: ${t.outcome}` : 'as the channel words it' },
    { label: 'Distance', value: t.distance_km == null ? '—' : `${fmt(t.distance_km, 1)} km`,
      sub: t.distance_km == null ? 'this channel reported none' : 'as the channel reported it' },
    /* No source fills trip.duration_s on this fleet, so this is usually the
       gap between the two timestamps — and that is a different measurement,
       which the tile says rather than presenting one as the other. */
    { label: 'Time', value: mins != null ? `${fmt(mins)} min`
      : (t.requested_at && t.ended_at
        ? `${fmt(Math.round((new Date(t.ended_at) - new Date(t.requested_at)) / 60000))} min` : '—'),
      sub: mins != null ? 'reported by the channel'
        : (t.requested_at && t.ended_at ? 'requested to ended — the channel reports no duration'
          : 'no duration and no end time') },
    /* The sub is about SEATS. Written as "no tier reported" it contradicted
       the tier printed directly above it whenever a channel named the product
       and not the seat count — which the hotel channel always does. */
    { label: 'Product', value: t.product ? tierLabel(t.product) : '—',
      sub: t.seat_count ? countOf(t.seat_count, 'seat')
        : (t.product ? 'no seat count reported' : 'this channel names no tier') },
    { label: 'Fare', value: t.price != null ? money(t.price, t.currency || 'AED', 2) : '—',
      sub: t.price != null ? 'priced on this booking'
        : (n.platform_prices_trips ? 'no fare on this booking'
          : `${sourceLabel(t.platform)} prices no trip — see the day’s payout below`),
      tone: t.price == null && !n.platform_prices_trips ? 'warn' : null },
  ];
  if (ak) tripGlance(AKB, TRIP_TILES, d);
  else root.append(kpiRow(TRIP_TILES));

  if (!t.is_booking) {
    root.append(note('This is a telematics journey, not a booking. The tracker recorded the vehicle '
      + 'moving; no channel sold it. It appears here because the same table holds both.', 'warn'));
  }

  if (ak) tripSpeed(root, d);
  /* ── the money ────────────────────────────────────────────────────────── */
  const tm = d.trip_money;
  const mp = panel('What this trip earned',
    tm
      ? 'The first rows are measurements of THIS booking, from the platform’s payments report. '
        + 'The rest are measurements of the whole DAY, and the two must not be added.'
      : `A fare is a measurement of THIS booking. A payout is a measurement of the whole DAY. `
        + `${UBER_FARE_WHY}, so on an Uber trip whose week is not collected the payout is the only `
        + 'money there is.');
  root.append(mp.panel);
  const pd = d.payout_day;
  const sd = d.statement_day;
  /* Cash comes from the STATEMENT, not the payout.
     ───────────────────────────────────────────────────────────────────────
     driver_payout_day is built from the performance feed, and Uber's reports
     no cash at all — so this row was a dash for a fleet whose drivers collect
     thousands of dirhams a week. The earnings components carry it, and
     api/trip_routes.js now reads the resolved day beside the payout. The
     payout figure is left alone: it is what reached the bank, and that is a
     different question from what the day was made of. */
  const cash = sd?.cash != null ? Number(sd.cash) : null;
  /* One sentence, written once and used in all four "that day" rows — the
     same grouping argument tableFrom's own absent-note makes: four columns
     sharing one answer, printed four times in four different wordings, read
     as four separate faults.

     ONE SENTENCE, BUT NOT ONE REASON. It used to be a single string, "no <X>
     statement covers this day", printed whatever the cause. There are five,
     the route now names which (statement_absent), and the string it deserves
     differs: a telematics journey names no driver to look a statement up by,
     a day before the components walk begins is our gap and not the channel's
     silence, and only a day inside the collected span is the channel itself
     having filed nothing. The old wording was the last of those five, written
     over all of them — and on a GPS feed it read as though the tracker owed
     us an earnings statement. */
  const A = d.statement_absent;
  const chWin = d.statement_window?.channel || null;
  const ledWin = d.statement_window?.ledger || null;
  const span = (w) => `${dayStr(w.first_day)} → ${dayStr(w.last_day)}`;
  const noStmt = A === 'week_running'
    /* CAL-M1b: the running Uber week's REST figure is not its statement. */
    ? 'Uber has not filed a statement for this week yet'
    : A === 'no_driver_named'
    ? 'this record names no driver, and a day statement is filed per driver'
    : A === 'no_day_on_record'
      ? 'this record carries no Dubai day to look a statement up by'
      : A === 'channel_files_none'
        ? `${sourceLabel(t.platform)} files no day statement of its own`
        : A === 'before_channel_window' || A === 'after_channel_window'
          ? `outside the ${sourceLabel(t.platform)} statements collected so far`
          : `no ${sourceLabel(t.platform)} statement covers this driver on this day`;
  mp.body.append(tableFrom([
    { what: 'Fare on this booking', v: t.price != null ? money(t.price, t.currency || 'AED', 2) : null,
      basis: t.price != null
        ? (tm ? 'the gross the rider was charged, from the payments report'
          : 'the channel priced this trip')
        : (n.platform_prices_trips ? 'this channel prices trips, and priced none for this one'
          : `${sourceLabel(t.platform)} reports no fare on any trip`) },
    /* The booking's OWN breakdown, where the provider files one. This panel
       used to jump from the fare straight to the day, so a reader asking what
       a single ride made was answered with a figure for twelve of them — while
       the commission, the net and the cash for this exact ride sat unread in
       the row. Only rendered where trip_money exists; a channel that reports a
       price and no breakdown shows the day rows alone, as before. */
    ...(tm ? [
      { what: 'What the platform kept on this booking',
        v: tm.service_fee == null ? null : money(Math.abs(tm.service_fee), t.currency || 'AED', 2),
        basis: tm.commission_pct != null
          ? `its commission on this ride — ${pct(tm.commission_pct, 2)} of the fare above`
          : 'its commission on this ride' },
      { what: 'Earned on this booking',
        v: tm.earnings == null ? null : money(tm.earnings, t.currency || 'AED', 2),
        basis: 'the fare less the commission and the tax on it, plus any tip — '
          + 'this ride’s share of what reaches the fleet' },
      { what: 'Cash collected on this booking',
        v: tm.cash_collected == null ? null : money(Math.abs(tm.cash_collected), t.currency || 'AED', 2),
        basis: !tm.cash_collected
          ? 'the rider paid in the app, so the driver held nothing'
          : 'handed to the driver, so the platform keeps it back from the payout' },
      ...(tm.tip ? [{ what: 'Tip on this booking',
        v: money(tm.tip, t.currency || 'AED', 2),
        basis: 'on top of the fare, and already inside the earnings above' }] : []),
      ...(tm.adjustment ? [{ what: 'Adjusted afterwards',
        v: money(tm.adjustment, t.currency || 'AED', 2),
        basis: 'a correction filed against this ride after it ran, and not part of its fare' }] : []),
    ] : []),
    { what: 'Paid to the driver that day', v: pd ? money(pd.earnings, 'AED', 2) : null,
      basis: pd
        ? `over ${countOf(pd.trips == null ? 0 : Math.round(Number(pd.trips)), 'trip')} that day`
          + `, from a ${countOf(Number(pd.period_days) || 1, 'day')} payout period`
          + ` (${dayStr(pd.period_start)} → ${dayStr(pd.period_end)})`
        : 'no payout statement covers this day' },
    /* The day, as the channel itself breaks it down. Each row is null rather
       than zero where the statement does not reach the day, because a driver
       who was not paid and a day nobody reported on look identical at 0. */
    /* AND "THE CHANNEL" IS NAMED, because for months it was the wrong one.
       ───────────────────────────────────────────────────────────────────────
       api/trip_routes.js folded the day statement by driver and date and not
       by platform, so a Yango, Bolt or hotel trip was answered with the same
       person's UBER statement and these four rows printed it under "what the
       channel says". Measured on production 2026-09-05: the Yango page for
       Aliyan Khalil on 2026-09-01 showed AED 342.05 of net against a Yango day
       its own booking table lists as AED 48.00 + 12.00 + 6.00 = AED 66.00.
       The route now filters on the trip's platform, so `sd` is this channel's
       statement or it is nothing — and the captions here say WHOSE, because a
       caption that says "the channel" is unfalsifiable in exactly the way that
       let the wrong book sit there unnoticed.

       The absent sentence is per CAUSE, and the causes are not alike. A
       channel that files no day statement of its own, a record that names no
       driver to file one against, a date before or after the span we have
       collected, and a driver-day inside that span with nothing filed for it
       are four different facts, and the route names which (statement_absent)
       rather than leaving the page to read one meaning into a null. Whichever
       it is, the cell is a dash with a reason beside it and never a zero. */
    /* AND A TERM THE STATEMENT DID NOT CARRY IS NOT A ZERO EITHER.
       ─────────────────────────────────────────────────────────────────────
       Each of these three read `Number(sd.tips) ? … : "no rider tipped this
       driver that day"`, and Number(null) is 0 — so a statement that carried
       a net and no toll line printed the em dash of an absent figure beside
       the sentence "no toll was reimbursed that day", which is a measured
       zero asserted about a number nobody measured. Not a corner case:
       /api/trip on three Uber bookings sampled from 2026-02-15 came back with
       salik null on all three and tips null on one of them, all three
       carrying a net — and every Uber page for those driver-days said no toll
       was reimbursed. src/rollup.js builds these with `sum(amount) FILTER
       (WHERE category = 'toll')`, which is null when the period's component
       tree has no toll line at all, and that is a different fact from a zero.

       Three states each, then, the way the cash row below has had three since
       it was written: a figure, a real zero the statement filed, and a line
       the statement did not carry. */
    { what: 'Net fare that day', v: sd?.net != null ? money(sd.net, 'AED', 2) : null,
      basis: !sd ? noStmt
        : (sd.net == null ? 'the statement covering this day carries no net-fare line'
          : `what ${sourceLabel(t.platform)} says the day’s trips earned, after its commission`) },
    { what: 'Tips that day', v: sd?.tips != null ? money(sd.tips, 'AED', 2) : null,
      basis: !sd ? noStmt
        : (sd.tips == null ? 'the statement covering this day carries no tip line'
          : Number(sd.tips) ? 'riders’ tips, on top of the fares'
            : 'no rider tipped this driver that day') },
    { what: 'Salik reimbursed that day', v: sd?.salik != null ? money(sd.salik, 'AED', 2) : null,
      basis: !sd ? noStmt
        : (sd.salik == null ? 'the statement covering this day carries no toll line'
          : Number(sd.salik) ? 'tolls the channel paid back'
            : 'no toll was reimbursed that day') },
    /* The basis has to describe what is in the cell, not what would be there.
       Written unconditionally it said "part of the figure above" beside an
       em dash, which describes a number that is not on the page. */
    { what: 'Cash the driver held that day', v: cash != null ? money(cash, 'AED', 2) : null,
      basis: !sd ? noStmt
        : (cash === null ? 'the statement for this day reports no cash collected'
          : cash === 0 ? 'every fare that day was paid in the app'
            : 'already in their hand, so the channel keeps it back from the payout') },
  ], [
    { label: 'Figure', key: 'what' },
    { label: 'Amount', key: 'v', num: true, render: (r) => (r.v == null
      ? '<span class="ent-off">—</span>' : r.v) },
    { label: 'What it measures', key: 'basis' },
  ], { compact: true }));
  /* …and where those four rows came from, in the caption style this page
     already uses for provenance. The route returns `statement_day.source` and
     nothing rendered it, so the reader could see a figure attributed to "the
     channel" and had no way to ask which of that channel's surfaces filed it —
     the gap that hid Uber's book on three other channels' pages. Stated
     either way round: which surface filed it, or that this channel filed
     nothing and the figures are therefore absent rather than borrowed. */
  const dayName = t.local_day ? dayStr(t.local_day) : 'this trip’s day';
  /* AND THE CAPTION SAYS WHICH OF THE FIVE ABSENCES IT IS, AND AT WHAT GRAIN.
     ───────────────────────────────────────────────────────────────────────
     The first version of this caption said, on every null, "<channel> filed no
     statement covering <day> … this driver may well have a statement
     elsewhere". That is a claim about the PROVIDER'S behaviour, and it is
     false on the largest population this page serves. driver_statement_day's
     non-ledger slice is rebuilt from the earnings components, and
     /api/money/sources reports those beginning 2026-02-09 on both fleets —
     209 statement days out of the 400 /api/revenue serves. Checked on the
     boundary on 2026-09-05: two Uber bookings on 2026-02-08 answer
     statement_day null, two on 2026-02-09 answer rows, and one driver with
     nothing on the 8th has AED 116.32 of net on the 9th. /api/trips/list
     counts 175,105 Uber bookings between 2025-08-01 and 2026-02-08. Uber
     filed for those weeks; we have not walked back that far. The caption also
     pointed the reader at other channels when the missing book is Uber's own.

     The second falsehood was the grain. src/rollup.js's resolved CTE divides
     each report by the days it covers, sql/schema_v44.sql records the divisor
     for exactly this reason, and uber_components reports max_period_days 7 —
     so "a figure for the whole day" was, on the usual Uber row, a seventh of a
     week presented as a measurement of one day, contradicting the note
     directly below this caption which says so in as many words. period_days
     now comes back on the row and the caption states the window it was spread
     from, or says the window is unrecorded where the row predates the column.

     Nothing about the panel's shape changes: one caption in the class this
     page already uses for provenance, in the same place. */
  const pDays = sd && sd.period_days != null ? Number(sd.period_days) : null;
  const grain = pDays === 1
    ? `${esc(sourceLabel(t.platform))} filed ${esc(dayName)} as a day of its own, so these are `
      + 'figures for the whole day and not for this booking.'
    : pDays > 1
      ? `filed as a report covering ${esc(countOf(pDays, 'day'))} and divided evenly across them, so `
        + `each of these is that period’s total divided by ${esc(String(pDays))} rather than `
        + `anything measured on ${esc(dayName)} — and a figure for a whole day, never for this `
        + 'booking.'
      : 'the report window behind it is not recorded, so whether it was measured on this day or '
        + 'spread from a longer period is not known. Either way it is a figure for a whole day, '
        + 'not for this booking.';
  mp.body.append(el('p', 'cap', sd
    ? `The “that day” figures above are ${esc(sourceLabel(t.platform))}’s own statement covering `
      + `${esc(dayName)}, filed by ${esc(stmtSurface(sd.source))} — ${grain}`
    : A === 'no_driver_named'
      ? 'This record names no driver, so no statement was looked up: a day statement is filed per '
        + 'driver and per day, and there is nobody here to file one against. '
        + (chWin
          ? `The ${esc(sourceLabel(t.platform))} statements collected run ${esc(span(chWin))}, and `
            + 'none of them can be tied to a record with no driver on it.'
          : `${esc(sourceLabel(t.platform))} files no day statement to this fleet at all, so there `
            + 'would have been nothing to find.')
      : A === 'no_day_on_record'
        ? 'This record carries no Dubai day, and a day statement is filed per day — so there is no '
          + 'date to look one up by and the four figures are absent rather than nil.'
        : A === 'channel_files_none'
          ? `${esc(sourceLabel(t.platform))} files no day statement of its own to this fleet, so the `
            + '“that day” figures are absent rather than taken from another channel’s book. '
            + (ledWin
              /* NOT "#reconcile is where the two are put side by side". It is
                 not: api/reconcile_routes.js filters `source <> 'ledger'` on
                 all three of its statement reads, and says at :26 exactly why
                 — comparing the operator's import against the bank would be
                 checking the ledger against itself. Pointing a reader at a
                 comparison no page performs is the same defect as a figure
                 with a false reason, one indirection further out. */
              ? `The operator’s imported ledger does hold ${esc(sourceLabel(t.platform))} figures `
                + `for ${esc(span(ledWin))}; this panel reads the channel’s own filing and not `
                + 'that import, and no page compares the two — #reconcile deliberately excludes '
                + 'the ledger, because it is the bank side of its own sum.'
              : 'No other surface files one for this channel either.')
          : chWin && A === 'before_channel_window'
            ? `The ${esc(sourceLabel(t.platform))} statements collected so far begin `
              + `${esc(dayStr(chWin.first_day))} and ${esc(dayName)} is before that, so these are `
              + 'absent because our collection does not reach this date — not because '
              + `${esc(sourceLabel(t.platform))} filed nothing for it. `
              + (ledWin
                /* Same correction, and one more: the branch opens "our
                   collection does not reach this date" and then names an
                   import that does reach it, which reads as a contradiction.
                   It is not one — the ledger is a different record from the
                   channel's own filing, and this panel is about the filing —
                   so the sentence says that rather than leaving the reader to
                   reconcile the two halves themselves. */
                ? `The operator’s imported ledger does cover ${esc(span(ledWin))} for this `
                  + 'channel, but it is the operator’s own record rather than the channel’s '
                  + 'filing, and this panel reports the filing.'
                /* Not "the week has not been walked", which reads as a backfill
                   somebody forgot to run. Uber's earnings surface serves a
                   rolling window that moves forward daily, so a date before it
                   is one the provider no longer answers for — nothing will
                   fetch it later. */
                : 'The provider serves a rolling window that has since moved past this date, '
                  + 'so no later collection will reach it.')
            : A === 'week_running' && d.statement_absent_why
              ? `${esc(d.statement_absent_why)}. So the day’s figures are absent rather than taken from it.`
            : chWin && A === 'after_channel_window'
              ? `The ${esc(sourceLabel(t.platform))} statements collected so far end `
                + `${esc(dayStr(chWin.last_day))} and ${esc(dayName)} is after that — the report `
                + 'covering it has not been collected yet, so these are absent rather than nil.'
              : chWin && A === 'in_channel_window'
                ? `${esc(sourceLabel(t.platform))} statements covering ${esc(span(chWin))} are `
                  + `collected and not one of them covers this driver on ${esc(dayName)}. That is `
                  + 'the channel having filed nothing for them that day, and the figures are absent '
                  + 'rather than taken from another channel’s book.'
                /* A reason this page has not been taught. Written to be true
                   of whatever it turns out to be — a claim about our records,
                   which is the only thing the page can check — rather than
                   letting an unrecognised code fall into the sentence that
                   says the channel filed nothing. */
                : `no ${esc(sourceLabel(t.platform))} statement we hold covers this driver on `
                  + `${esc(dayName)}, so the figures are absent rather than taken from another `
                  + 'channel’s book.'));
  /* The identity, checked on the page rather than asserted in a caption.
     ───────────────────────────────────────────────────────────────────────
     #reconcile proves `bank ≈ net + tips + salik − cash` month by month, to
     0.7% on July 2026. With both sides of it now on this panel a reader can
     add the four rows up and compare — so the page does the addition and says
     how close it came, which is the difference between a table of numbers and
     a table that can be checked.

     Only when every term is present: a sum with a missing term is not a
     smaller gap, it is a different equation, and printing it would report
     absent data as a discrepancy. */
  if (pd && sd && pd.earnings != null
      && sd.net != null && sd.tips != null && sd.salik != null && sd.cash != null) {
    const expect = Number(sd.net) + Number(sd.tips) + Number(sd.salik) - Number(sd.cash);
    const bank = Number(pd.earnings);
    const gap = bank - expect;
    const pctOff = expect ? Math.abs(gap / expect) * 100 : null;
    /* Stated, not flagged. On a SINGLE day these two are on different grains
       by construction: the payout is measured for the day, while the statement
       figures come from whatever period covered it — usually a week, divided
       evenly across its seven days. So a per-day gap is the normal state and
       colouring it a warning would cry wolf on every trip in the fleet. The
       arithmetic is still worth printing, because it is what the reader would
       otherwise do by hand and get wrong. */
    mp.body.append(note(`The four figures above are the payout's own parts: `
      + `${money(sd.net, 'AED', 2)} + ${money(sd.tips, 'AED', 2)} tips `
      + `+ ${money(sd.salik, 'AED', 2)} Salik − ${money(sd.cash, 'AED', 2)} cash `
      + `= ${money(expect, 'AED', 2)}, against ${money(bank, 'AED', 2)} paid`
      + (Math.abs(gap) < 0.01 ? ' — they agree exactly.'
        : `, a gap of ${money(Math.abs(gap), 'AED', 2)}`
          + (pctOff == null ? '.' : ` (${pctOff.toFixed(1)}%).`)
          + ' Uber states the payout per day and the statement per period, so on'
          + ' one day these are a measurement against a week’s average spread'
          + ' across it. #reconcile is where the two are compared at a grain'
          + ' where they should agree.')));
  }

  if (pd && Number(pd.period_days) > 1) {
    mp.body.append(note(`The payout above covers ${countOf(Number(pd.period_days), 'day')} and has been `
      + 'divided evenly across them. It is the finest measurement Uber served for this period — a day '
      + 'collected day-by-day would show what that day actually earned.', 'warn'));
  }

  /* ── the driver's day ─────────────────────────────────────────────────── */
  if (d.same_day?.length) {
    const dp = panel(`The rest of that day — ${countOf(d.same_day.length, 'booking')}`,
      'Every booking this driver took on this Dubai day, across every channel. This one is marked.');
    root.append(dp.panel);
    dp.body.append(tableFrom(d.same_day.map((x) => ({
      ...x, _this: x.platform === t.platform && x.external_id === t.external_id,
    })), [
      { label: '', key: '_this', render: (r) => (r._this ? pill('this trip', 'ok') : '') },
      { label: 'Time', key: 'requested_at', render: (r) => timeStr(r.requested_at) },
      { label: 'Channel', key: 'platform', render: (r) => sourceLabel(r.platform) },
      { label: 'Vehicle', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Km', key: 'distance_km', num: true, render: (r) => fmt(r.distance_km, 1) },
      { label: 'Product', key: 'product', render: (r) => (r.product ? tierLabel(r.product) : '—') },
      { label: 'Status', key: 'status', render: (r) => pill(r.status || '—', OUTCOME_TONE[r.outcome] || null) },
      { label: 'Fare', key: 'price', num: true,
        absent: `no booking in this day carries a fare — most of this fleet’s work is Uber, and `
          + `${UBER_FARE_WHY}`,
        render: (r) => (r.price != null ? money(r.price, r.currency || 'AED', 2)
          : '<span class="ent-off">—</span>') },
    ], { compact: true,
      onRow: (r) => { location.hash = href('trip', r.platform, r.external_id); } }));
  }

  /* ── what the trackers saw ────────────────────────────────────────────── */
  const tp = panel(`What the trackers saw — ${countOf(d.telemetry?.length || 0, 'fix', 'fixes')}`,
    'Every position reported for this vehicle while the booking was running, ten minutes either side. '
    + 'A booking with no fixes behind it is a booking the trackers did not see.');
  root.append(tp.panel);
  if (d.telemetry?.length) {
    tp.body.append(tableFrom(d.telemetry, [
      { label: 'At', key: 'captured_at', render: (r) => timeStr(r.captured_at) },
      trackerState, trackerSpeed,
      /* CABMAN DT's pad, or FMS's live seat count (occupied at 1 or more,
         collected since 2026-09-23). A fix carrying neither is not an empty
         seat. */
      { label: 'Seat', key: 'seat_occupied',
        absent: 'no fix here carries a seat reading from CABMAN DT or FMS',
        render: (r) => {
          if (r.source === 'fms' && r.seat_count != null) {
            return pill(Number(r.seat_count) >= 1 ? `occupied · ${fmt(r.seat_count)}` : 'empty · 0',
              Number(r.seat_count) >= 1 ? 'ok' : null);
          }
          return r.seat_occupied == null ? '—' : pill(r.seat_occupied ? 'occupied' : 'empty',
            r.seat_occupied ? 'ok' : null);
        } },
      { label: 'Ignition', key: 'ignition',
        render: (r) => (r.ignition == null ? '—' : (r.ignition ? 'on' : 'off')) },
      { label: 'Position', key: '_p', render: (r) => esc(coord(r.lat, r.lng) || '—') },
      { label: 'Feed', key: 'source', render: (r) => sourceLabel(r.source) },
    ], { compact: true, capped: d.telemetry.length >= 300 ? 'the first 300 fixes' : null }));
  } else {
    empty(tp.body, t.plate
      ? `No tracker reported ${t.plate} while this booking was running. That is a gap in the `
        + 'telemetry, not evidence the trip did not happen.'
      : 'This booking names no vehicle, so there is nothing to look up.');
  }

  /* ── occupancy ────────────────────────────────────────────────────────── */
  if (d.segments?.length) {
    const sp = panel(`Occupancy around this booking — ${countOf(d.segments.length, 'interval')}`,
      'The seat-sensor analysis runs independently of the trip feed. An interval matched to this trip '
      + 'is the two records agreeing; an unmatched one overlapping it is worth a look. Each names its '
      + 'provider — two providers’ readings of one ride are two rows.');
    root.append(sp.panel);
    sp.body.append(tableFrom(d.segments, [
      { label: 'Started', key: 'started_at', render: (r) => timeStr(r.started_at) },
      { label: 'Provider', key: 'source', render: (r) => esc(segSourceLabel(r)) },
      { label: 'Minutes', key: 'duration_min', num: true },
      { label: 'Km', key: 'distance_km', num: true, render: (r) => fmt(r.distance_km, 1) },
      { label: 'Verdict', key: 'verdict', render: (r) => pill(r.verdict || '—',
        r.verdict === 'unauthorized' ? 'bad' : r.verdict === 'authorized' ? 'ok' : 'warn') },
      { label: 'Matched this trip', key: '_m',
        render: (r) => (r.matched_trip_id === t.external_id ? pill('yes', 'ok')
          : (r.matched_trip_id ? `another ${sourceLabel(r.matched_platform)} trip` : 'no')) },
      { label: 'Why', key: 'verdict_reason' },
    ], { compact: true,
      onRow: (r) => { location.hash = href('segment', r.plate, r.started_at, r.source ? { source: r.source } : null); } }));
  }

  /* ── custody ──────────────────────────────────────────────────────────── */
  if (d.custody?.length) {
    const cp = panel(`Who held ${esc(t.plate)} that day — ${countOf(d.custody.length, 'person', 'people')}`,
      'Custody is resolved per plate per day, so a car that changed hands names everyone who had it.');
    root.append(cp.panel);
    cp.body.append(tableFrom(d.custody, [
      { label: 'Driver', key: 'driver_name',
        render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
      { label: 'Channel', key: 'platform', render: (r) => sourceLabel(r.platform) },
      { label: 'Bookings', key: 'trips', num: true },
      { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km, 1) },
      { label: 'First', key: 'first_trip_at', render: (r) => timeStr(r.first_trip_at) },
      { label: 'Last', key: 'last_trip_at', render: (r) => timeStr(r.last_trip_at) },
      { label: 'Primary', key: 'is_primary', render: (r) => (r.is_primary ? pill('yes', 'ok') : '') },
    ], { compact: true }));
  }

  /* ── the provider's own record ────────────────────────────────────────── */
  const raw = el('details', 'act-basis');
  raw.innerHTML = '<summary>What the provider actually sent</summary>'
    + '<p class="cap">The record as it arrived, before this product mapped it into columns. '
    + 'Every figure above is derived from this; a field here with nowhere to go is what '
    + '“What each API offers” is for.</p>';
  /* The record below is now the record MINUS whatever api/redact.js refused to
     serve — on a hotel booking that is the embedded driver's bcrypt password,
     Emirates ID and Expo push token, which /api/trip handed to anonymous
     callers on all 12 of 12 hotel trips sampled on 2026-09-05. A field that
     just vanished from this dump would be indistinguishable from a field the
     provider never sent, and this panel exists precisely to tell those apart,
     so the withheld paths are named. Nothing when the record carried none:
     an empty line under every uber trip would only teach a reader to skip it. */
  const withheld = d.raw_redacted || [];
  if (withheld.length) {
    raw.append(el('p', 'cap', `${countOf(withheld.length, 'field')} withheld: `
      + withheld.map((p) => `<code>${esc(p)}</code>`).join(', ')
      + ' — identity documents and credentials are not served. Everything else the provider sent is below.'));
  }
  const pre = el('pre', 'wrap');
  pre.style.cssText = 'overflow:auto;max-height:26rem;font-size:.72rem;line-height:1.5';
  pre.textContent = JSON.stringify(t.raw ?? {}, null, 2);
  raw.append(pre);
  root.append(raw);

  root.append(el('p', 'cap',
    `Ingested ${t.ingested_at ? dtStr(t.ingested_at) : 'at an unrecorded time'} · `
    + `provider id <code>${esc(t.external_id)}</code> on ${esc(sourceLabel(t.platform))}`
    + (t.plate ? ` · <a href="${href('vehicle', t.plate, 'trips')}">this vehicle’s trips</a>` : '')
    + (t.driver_ext_id ? ` · <a href="${href('driver', t.driver_ext_id, 'trips')}">this driver’s trips</a>` : '')));
  if (ak) tripAbsence(root, d);
  return d;
}
