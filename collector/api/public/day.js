/* One day, as an address.
   ──────────────────────────────────────────────────────────────────────────
   Clicking a bar on the demand chart used to open a modal titled "Trips on
   14 August" containing a driver leaderboard — not trips, and not linkable.
   For the one artefact somebody actually wants to send a colleague — "look at
   what happened on the 14th" — a modal is the wrong shape entirely.

   The first thing on the page is not a number. It is whether every source was
   collecting, because a quiet Tuesday and a Tuesday nobody fetched produce the
   same chart, and every figure below is computed over whatever landed. */
import { TZ } from './tz.js';

import { barChart, donut, hbars, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, note, pill, entity,
  dayStr, dtStr, timeStr, money, pct, custody, sourceLabel, tierLabel, payRoute, signed,
  UBER_FARE, segSourceLabel, sourceToken, contract, glance, glanceBand, bandTiles, absenceBand, pageFoot, inFaresWord } from './ui.js';
import { api, href, state } from './data.js';

/* Why a fare column on this page can be almost entirely empty. Shared between
   the drivers table and the vehicles table, which have the same answer — and
   now shared with the rest of the product too: this was a second copy of
   UBER_FARE that had already drifted from it by a clause, which is how one of
   the two comes to outlive the fact and the other does not. */
const FARE_ABSENT = UBER_FARE;

const shift = (day, n) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export async function renderDay(root, day, onDetail) {
  root.innerHTML = '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) {
    root.append(note('That is not a date. A day page is addressed as #day/YYYY-MM-DD.'));
    return null;
  }
  loading(root);
  let d;
  try { d = await api(`/api/day?day=${encodeURIComponent(day)}`); }
  catch (e) { root.innerHTML = ''; root.append(note(`Could not load: ${e.message}`)); return null; }
  root.innerHTML = '';
  onDetail?.(d);

  // Previous / next, so a day can be walked rather than searched for.
  const nav = el('div', 'daynav');
  nav.innerHTML = `<a href="${href('day', shift(day, -1))}">← ${esc(dayStr(shift(day, -1)))}</a>
    <b>${esc(new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined,
      { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }))}</b>
    <a href="${href('day', shift(day, 1))}">${esc(dayStr(shift(day, 1)))} →</a>`;
  root.append(nav);

  /* Before any number: was everything collecting? */
  if (d.collection.warning) {
    const w = el('div', 'note err'); w.textContent = d.collection.warning;
    root.append(w);
  }

  /* Under the page contract (plan §4 day — restyle through the foundation):
     the tiles as a 00 band, bookings the hero with its fortnight change; the
     channel ring as a 100% bar in channel colour and the tier ring as ranked
     bars; every panel, table and click-through kept; a † band built from the
     page's own per-source collection verdicts. */
  const ak = contract();
  const h = d.headline;
  const vs = d.versus_neighbours;
  const DAY_TILES = [
    { label: 'Bookings', value: fmt(h.bookings),
      sub: vs.delta_pct == null ? null
        : `${signed(vs.delta_pct, { unit: '%' })} on the fortnight median of ${fmt(vs.median_bookings)}`,
      tone: vs.delta_pct == null ? null : vs.delta_pct < -30 ? 'critical' : vs.delta_pct < -10 ? 'warn' : null },
    { label: 'Completed', value: fmt(h.completed),
      sub: h.completion_pct == null ? null : `${pct(h.completion_pct, 1)} of bookable`,
      tone: h.completion_pct != null && h.completion_pct < 85 ? 'warn' : null },
    /* Both channels. This tile was the fares on the day's trips, and Uber
       prices nothing per trip — so a day the fleet ran nine hundred bookings
       showed the price of the handful of hotel ones. The payout half is a share
       of the weekly statements covering this day, which is an estimate, and the
       sub-line says so rather than letting an exact-looking number imply it was
       measured on the day. */
    /* And the ledger, where neither a fare nor a payout reaches the day.
       ─────────────────────────────────────────────────────────────────────
       The payout series is built from the Uber earner breakdown, which reaches
       back about 192 days; before that this tile said "no fare and no payout
       statement reaches this day" over a day the operator had imported a
       statement for. /api/day?day=2025-09-01 answered accounted null while
       AED 31,510.86 sat in driver_statement_day for that date.

       Shown as its own figure and named as one, never folded into "Money in":
       a statement is the operator's own import and the tile above it is what
       the platforms reported, and a reader who cannot tell which is which
       cannot reconcile either. */
    { label: 'Net earnings', value: h.accounted ? money(h.accounted) : '—',
      sub: h.accounted
        ? [h.accounted_statements ? `${money(h.accounted_statements)} in statement net` : null,
          /* A day of the Uber week not filed yet (CAL-M1b review): /api/day
             now values it as the Overview does and names that part
             accounted_derived. Unread, the parts here stopped adding up to
             the figure above them — 15 Dec 2026 on production: 27,252.86 of
             29,935.51 unnamed. */
          h.accounted_derived
            ? `${money(h.accounted_derived)} worked out from the Uber week not filed yet — the day’s `
              + 'own fares less the commission measured on the weeks before'
            : null,
          h.accounted_fares ? `${money(h.accounted_fares)} ${inFaresWord(h)}` : null,
          h.accounted_payouts
            ? `${money(h.accounted_payouts)} `
              + (h.payout_basis ? 'estimated from the weekly platform statements' : 'in payouts')
            : null,
        ].filter(Boolean).join(' · ')
        /* h.ledger_net, not h.statement_net. The two used to be the same field
           on this endpoint; they are not any more, because the countable
           statement became the basis of the money and the operator's imported
           workbook must never be that (api/day_routes.js, and
           api/income_sql.js:154 for why). This sentence has always been about
           the workbook. */
        : h.ledger_net
          ? 'no fare and no platform payout reaches this day — see the imported statement beside this'
          : 'no fare and no payout statement reaches this day' },
    ...(h.statement_net ? [{
      label: 'Imported statement',
      value: money(h.statement_net),
      sub: `the operator's own ledger for this day${(h.statement_platforms || []).length
        ? ` · ${(h.statement_platforms || []).map(sourceLabel).join(', ')}` : ''}`
        + (h.accounted ? ' — beside the platform figure, not added to it'
          : ' — the only money that reaches this day'),
    }] : []),
    { label: 'Fares', value: money(h.revenue),
      sub: h.priced ? `over ${fmt(h.priced)} priced bookings` : 'no booking that day reports a fare' },
    /* Both counts, with what they are a rate over. "84 drivers" and "80
       vehicles" on their own are two numbers with no shape; the interesting
       fact on a day page is how hard each of them worked, and both figures
       needed for that are already in this payload. */
    { label: 'Drivers out', value: fmt(h.drivers),
      sub: h.drivers && h.bookings
        ? `${fmt(h.bookings / h.drivers, 1)} bookings each on average` : null },
    { label: 'Vehicles used', value: fmt(h.vehicles),
      sub: h.vehicles && h.booked_km
        ? `${fmt(Math.round(h.booked_km / h.vehicles))} booked km each on average` : null },
    { label: 'Telematics journeys', value: fmt(h.telematics),
      sub: `${fmt(h.telematics_km)} km — the same physical trips, seen by the trackers` },
    { label: 'First / last booking', value: h.first_at ? `${timeStr(h.first_at)} – ${timeStr(h.last_at)}` : '—' ,
      sub: 'Dubai time — the working day this page describes'},
  ];
  if (ak) {
    const AKB = glanceBand(root, dayStr(day));
    /* The fortnight change is the hero's delta, so it is not also its sub. */
    glance(AKB.tilesHost, bandTiles(DAY_TILES.map((x, i) => (i === 0 ? { ...x, hero: true, sub: vs.delta_pct == null ? x.sub : null,
      delta: vs.delta_pct == null ? null : { value: +vs.delta_pct, unit: '%', of: `on the fortnight median of ${fmt(vs.median_bookings)}`, d: 1 } } : x)),
    { reasons: { 'First / last booking': 'no booking on this day carries a time' } }).tiles);
  } else root.append(kpiRow(DAY_TILES));

  if (!h.bookings && !h.telematics) {
    /* Before the record began is not "the fleet did not move". A date earlier
       than anything collected has every coverage row outside its span, and the
       page told the reader the fleet stood still. */
    const outside = (d.coverage || []).length && (d.coverage || []).every((r) => !r.inside_span);
    root.append(note(outside
      ? 'This date is before anything was collected. No source has history reaching back here, so there '
        + 'is nothing to show and nothing to conclude — it is not a day the fleet stood still.'
      : 'Nothing at all is recorded for this day. If a source is listed below as silent, that is the '
        + 'reason; otherwise the fleet did not move.', outside ? 'warn' : null));
    if (outside) {
      const link = el('p', 'cap');
      const first = (d.coverage || []).map((r) => r.first_day).filter(Boolean).sort()[0];
      link.innerHTML = (first ? `The record starts on ${esc(dayStr(first))}. ` : '')
        + `<a class="lnk" href="${href('coverage')}">Which days each source actually collected</a>.`;
      root.append(link);
    }
  }

  /* `grid` alone is not a grid: app.css:537 sets display and gap and leaves
     the columns to `.g2`/`.g3`/`.g23`. Every other analytical view in the
     product passes one of those; this page and #corridors were the only two
     that did not, so seven chart panels sat in a single 1,132px track. That
     is what made the day page look the way it did — a nine-bar chart drawn
     1,090px wide, a 234px donut with 416px of empty panel on either side of
     it, and a page 1,173px taller than it needs to be.

     Measured in Chromium at four widths: with `g2` the columns become
     557px + 557px at 1440, the bar chart drops from 1,090px to 515px, the
     body height goes 8,161 -> 6,988, and 1024 and 900 are byte-for-byte
     unchanged because app.css:541 already collapses g2 to one column below
     1080px. */
  const g = el('div', 'grid g2'); root.append(g);

  const add = (title, cap, render) => {
    const { panel: p, body } = panel(title, cap);
    g.append(p);
    try { render(body); } catch (e) { body.innerHTML = ''; body.append(note(String(e.message))); }
    return body;
  };

  /* The weekday of the day being read, so an hour bar can open the slot it
     belongs to. `day` is already a Dubai calendar date; anchoring it at noon
     UTC (16:00 in Dubai) puts the instant far enough from both midnights that
     the UTC weekday and the Dubai weekday cannot disagree. */
  const dowOf = new Date(`${day}T12:00:00Z`).getUTCDay();

  add('Through the day', 'Bookings by Dubai-local hour, with the telematics journeys behind them.', (b) => {
    if (!d.hours.length) return empty(b, 'No trip carries an hour on this day');
    /* `#demand/hour/14` is not a page. V.demand reads neither state.param nor
       state.sub, so clicking the 14:00 bar rendered the ordinary thirty-day
       Demand view with the day and the hour both discarded — the reader's
       click was silently thrown away. `#slot/<dow>/<hour>` is the real page,
       and it is the one the demand heatmap already opens. */
    barChart(b, d.hours, { x: 'hour', y: 'bookings',
      valueFmt: (v) => `${fmt(v)} bookings`,
      onClick: (r) => { location.hash = href('slot', String(dowOf), String(r.hour)); } });
    const peak = d.hours.reduce((a, r) => (r.bookings > (a?.bookings ?? -1) ? r : a), null);
    const cancelled = d.hours.reduce((a, r) => a + r.cancelled, 0);
    const cap = el('p', 'cap');
    cap.innerHTML = [
      peak ? `Busiest hour <a class="lnk" href="${href('slot', String(dowOf), String(peak.hour))}">`
        + `${String(peak.hour).padStart(2, '0')}:00</a> with ${fmt(peak.bookings)} bookings.` : null,
      cancelled ? `${fmt(cancelled)} bookings did not complete.` : null,
      'An hour opens as a rostering question — who covers it every week, not only on this day.',
    ].filter(Boolean).join(' ');
    b.append(cap);
  });

  add('Against the fortnight around it', 'The same day of the previous and next week, so this one has something to be read against.', (b) => {
    if (vs.series.length < 3) return empty(b, 'Not enough neighbouring days');
    barChart(b, vs.series, { x: 'day', y: 'bookings',
      // The day being read has to be findable among its neighbours; without
      // this the chart is fifteen identical bars and says nothing.
      colorFor: (r) => (r.day === day ? '--accent' : '--b300'),
      onClick: (r) => { location.hash = href('day', r.day); } });
    b.append(el('p', 'cap', vs.delta_pct == null
      ? 'Not enough neighbouring days to compare against.'
      : `This day is highlighted. It ran ${vs.delta_pct > 0 ? 'above' : 'below'} the median of the `
        + `fortnight around it by ${pct(Math.abs(vs.delta_pct), 1)}.`));
  });

  add('Which channel', null, (b) => {
    if (!d.platforms.length) return empty(b);
    donut(b, d.platforms.map((r) => ({ label: sourceLabel(r.platform), n: r.n, plat: r.platform })), {
      ...(ak ? { as: 'bar100', colorFor: (x) => sourceToken(x.plat) } : {}),
      onClick: (x) => { location.hash = href('platforms'); } });
  });

  if (d.settlement.length) {
    add('How the fares settled', 'Only the channels that report a payment route appear.', (b) => {
      hbars(b, d.settlement.map((r) => ({ label: payRoute(r.settlement_class), n: r.n })), {
        onClick: () => { location.hash = href('settlement'); } });
    });
  }
  if (d.tiers.length) {
    /* tierLabel: the same raw enums that reached the #vehicles header row
       reach this legend — "drop_off" beside "Comfort". */
    add('Uber product tier', null, (b) => (ak
      ? hbars(b, [...d.tiers].sort((x, y) => y.n - x.n).map((r) => ({ label: tierLabel(r.tier), n: r.n })), { signed: false, color: '--mk-fill' })
      : donut(b, d.tiers.map((r) => ({ label: tierLabel(r.tier), n: r.n })))));
  }
  if (d.alerts.length) {
    add('Harsh-driving events', 'From the telematics layer, on this day only.', (b) => {
      hbars(b, d.alerts.map((r) => ({ label: r.alert_type, n: r.n })), {
        onClick: () => { location.hash = href('safety'); } });
      b.append(el('p', 'cap', `${fmt(d.alerts.reduce((a, r) => a + r.n, 0))} events across `
        + `${fmt(new Set(d.alerts.flatMap((r) => r.on_plates || [])).size)} vehicles.`));
    });
  }
  if (d.corridors.length) {
    add('Where the work ran', 'Areas parsed from the address text each provider returns.', (b) => {
      hbars(b, d.corridors.slice(0, 8).map((r) => ({ label: `${r.from_area} → ${r.to_area}`, n: r.trips })), {
        onClick: () => { location.hash = href('corridors'); } });
    });
  }

  /* Unexplained occupancy on this day — the evidence, not a count. */
  if (d.segments.length) {
    const sp = panel('Seat occupied, no booking found',
      'A seat was occupied and the vehicle moved. Only `unauthorized` is an accusation; the rest are '
      + 'journeys the evidence cannot settle either way.');
    sp.body.append(tableFrom(d.segments, [
      { label: 'Vehicle', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      /* The plate alone is not something anyone can act on. This is the day's
         most serious claim and it used to name a car and no person, so the
         reader's next move was to open the vehicle page and work backwards to
         who had it. Custody is per day, so the name here is who held that car
         on THIS day — naming today's custodian against a flag from March
         accuses the wrong person. */
      { label: 'Driver that day', key: 'drivers',
        render: (r) => custody(r, { title: 'This driver’s other flagged segments',
          hrefFor: (dr) => href('segments', 'driver', dr.name) }) },
      { label: 'From', key: 'started_at', render: (r) => timeStr(r.started_at) },
      { label: 'To', key: 'ended_at', render: (r) => timeStr(r.ended_at) },
      /* Which provider saw it — CABMAN DT, FMS's live seat count or an FMS
         journey. From 2026-09-23 one ride on an FMS car is normally two rows
         here, each with its own From and To. */
      { label: 'Provider', key: 'source', render: (r) => esc(segSourceLabel(r)) },
      { label: 'Minutes', key: 'duration_min', num: true },
      { label: 'Km', key: 'distance_km', num: true, render: (r) => fmt(r.distance_km, 1) },
      { label: 'Verdict', key: 'verdict',
        render: (r) => pill(r.verdict, r.verdict === 'unauthorized' ? 'err'
          : r.verdict === 'authorized' ? 'ok' : 'warn') },
      { label: 'Why', key: 'verdict_reason', render: (r) => esc(String(r.verdict_reason || '').slice(0, 120)) },
      /* Plan §4 day: "a 3px channel row marker where a row is one channel". A
         segment is one provider's reading — CABMAN, or FMS live / an FMS
         journey (both the FMS channel) — so it carries that channel's mark. */
    ], { rowMark: (r) => (String(r.source || '').startsWith('fms') ? 'fms' : r.source) }));
    /* A table that ends on exactly sixty rows is a table somebody cut. Without
       this, a day with 140 flagged intervals rendered identically to a day
       with 60, and the reader would take the last row as the last one there
       is. */
    const segTotal = d.capped?.segments;
    if (segTotal && segTotal > d.segments.length) {
      sp.body.append(el('p', 'cap', esc(
        `Showing ${fmt(d.segments.length)} of ${fmt(segTotal)} occupancy intervals on this day, `
        + 'unauthorized and unverifiable ones first.')));
    }
    /* What the list is made of, per provider: every provider's segments are
       rows, so a ride two providers saw appears twice, once per reading. */
    const bs = d.capped?.segments_by_source;
    if (bs) {
      sp.body.append(el('p', 'cap', esc(`Every provider’s segments are listed: CABMAN DT ${fmt(bs.cabman || 0)}, `
        + `FMS live seat count ${fmt(bs.fms_live || 0)}, FMS trip seat count ${fmt(bs.fms_trip || 0)}. `
        + 'A ride two providers both saw is two rows, one per reading.')));
    }
    root.append(sp.panel);
  }

  /* The same events, against the person who was driving.
     A bar chart of "38 harsh brakes" tells an operations manager the shape of
     the day and nothing they can do about it tomorrow. Broken out per vehicle
     and attributed to whoever held that vehicle on this day, it is a list of
     conversations — which is what the page is for. */
  if ((d.alertsByVehicle || []).length) {
    const ap = panel('Harsh driving, by vehicle and driver',
      'Telematics events on this day, against whoever held the car that day.');
    ap.body.append(tableFrom(d.alertsByVehicle, [
      { label: 'Vehicle', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
      { label: 'Driver that day', key: 'drivers', render: (r) => custody(r) },
      { label: 'Events', key: 'n', num: true },
      { label: 'Braking', key: 'harsh_brake', num: true },
      { label: 'Acceleration', key: 'harsh_accel', num: true },
      { label: 'Turns', key: 'sharp_turn', num: true },
      { label: 'Speeding', key: 'overspeed', num: true },
    ], { sortable: true, sortId: 'dayAlerts', defaultSort: { key: 'n', dir: 'desc' } }));
    const alertTotal = d.capped?.alerts_by_vehicle;
    if (alertTotal && alertTotal > d.alertsByVehicle.length) {
      ap.body.append(el('p', 'cap', esc(
        `Showing the ${fmt(d.alertsByVehicle.length)} vehicles with the most events, of `
        + `${fmt(alertTotal)} that recorded any on this day.`)));
    }
    root.append(ap.panel);
  }

  /* One row per PERSON, not per platform account — api/day_routes.js folds on
     the merge register now, so a man with an Uber and a Bolt record appears
     once with his whole day rather than twice with it split. The caption says
     so, because a reader who knows this fleet will notice the list got shorter
     and is owed the reason. */
  const dp = panel('Who drove',
    'Every driver with a booking on this day, across all channels. One row per person: '
    + 'somebody holding several platform accounts is folded into a single row, with their '
    + 'whole day on it.');
  dp.body.append(tableFrom(d.drivers, [
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
    { label: 'Trips', key: 'trips', num: true },
    { label: 'Did not complete', key: 'cancelled', num: true },
    { label: 'Fares', key: 'revenue', num: true, absent: FARE_ABSENT,
      render: (r) => money(r.revenue) },
    { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km) },
    { label: 'Channels', key: 'platforms',
      render: (r) => esc((r.platforms || []).map(sourceLabel).join(', ')) },
    { label: 'Vehicles', key: 'plates',
      render: (r) => (r.plates || []).slice(0, 3).map((p2) => entity('vehicle', p2, p2)).join(' ') },
    { label: 'On the road', key: 'first_trip',
      render: (r) => `${timeStr(r.first_trip)} – ${timeStr(r.last_trip)}` },
  ], { sortable: true, sortId: 'dayDrivers', defaultSort: { key: 'trips', dir: 'desc' },
    capped: h.drivers > d.drivers.length ? `all ${fmt(h.drivers)} who drove` : null }));
  /* The list is capped; the headline counts are measured over the whole day.
     A table that shows 120 of 180 people and says nothing reads as the roster. */
  if (h.drivers > d.drivers.length) {
    dp.body.append(el('p', 'cap',
      `Showing the ${fmt(d.drivers.length)} busiest of ${fmt(h.drivers)} people who drove on this day.`));
  }
  root.append(dp.panel);

  const vp = panel('Which cars moved', 'Bookings and tracker journeys per car. A car with journeys and no bookings drove with no fare behind it.');
  vp.body.append(tableFrom(d.vehicles, [
    { label: 'Vehicle', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Bookings', key: 'bookings', num: true },
    { label: 'Telematics journeys', key: 'telematics', num: true },
    { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km) },
    /* Named, not counted. "This car did 1 journey and 0 bookings" is the row on
       this page most likely to start a conversation, and "drivers: 2" is not
       somebody you can ring. */
    { label: 'Driver that day', key: 'driver_refs', render: (r) => custody(r) },
    { label: 'Fares', key: 'revenue', num: true, absent: FARE_ABSENT,
      render: (r) => money(r.revenue) },
  ], { sortable: true, sortId: 'dayVeh', defaultSort: { key: 'bookings', dir: 'desc' } }));
  if (h.vehicles > d.vehicles.length) {
    vp.body.append(el('p', 'cap',
      `Showing the ${fmt(d.vehicles.length)} busiest of ${fmt(h.vehicles)} vehicles that moved.`));
  }
  root.append(vp.panel);

  /* Context and coverage last: the reader has the day by now, and these say how
     much of it to believe. */
  const cp = panel('Weather, and what was collected', 'The weather and calendar for this day, and what each source sent.');
  const c = d.context || {};
  const bits = [
    c.temp_max != null ? `${fmt(c.temp_max)}°C high, ${fmt(c.temp_min)}°C low` : null,
    c.precipitation ? `${fmt(c.precipitation, 1)} mm of rain` : null,
    c.wind_max ? `wind to ${fmt(c.wind_max)} km/h` : null,
    c.is_ramadan ? 'Ramadan' : null,
    c.is_holiday ? `public holiday — ${c.holiday_name || 'unnamed'}` : null,
    c.hijri_date ? `${c.hijri_date}` : null,
  ].filter(Boolean);
  cp.body.append(el('p', 'cap', bits.length ? bits.join(' · ')
    : 'No weather or calendar context was collected for this day.'));
  cp.body.append(tableFrom(d.coverage, [
    { label: 'Source', key: 'source', render: (r) => sourceLabel(r.source) },
    { label: 'Rows this day', key: 'rows', num: true },
    { label: 'Normally', key: 'median_rows', num: true, render: (r) => fmt(r.median_rows) },
    { label: 'Against normal', key: 'x', num: true,
      render: (r) => (Number(r.median_rows) > 0
        ? `${(r.rows / Number(r.median_rows)).toFixed(1)}×` : '—') },
    /* This asked "was everything collected?" and only ever looked downwards, so
       531 FMS rows against a median of 174 came back "normal". A day carrying
       three times its usual volume is as much a collection event as one
       carrying none — a backfill that ran twice looks exactly like this. */
    { label: 'Verdict', key: 'v', render: (r) => (!r.inside_span
      ? pill('no history here', '')
      : r.rows === 0 && Number(r.median_rows) > 0 ? pill('collected nothing', 'err')
        : Number(r.median_rows) > 0 && r.rows < Number(r.median_rows) * 0.3 ? pill('far below normal', 'warn')
          : Number(r.median_rows) > 0 && r.rows > Number(r.median_rows) * 3 ? pill('far above normal', 'warn')
            : pill('normal', 'ok')) },
    /* One feed per row: a channel's own feed is marked, a feed that is no
       channel (the payout walk, the timelines) is not (ui.js tableFrom). */
  ], { rowMark: (r) => r.source }));
  cp.body.append(el('p', 'cap',
    '"Normally" is the median row count for that source across every day it has collected. A day is '
    + 'flagged below three tenths of it or above three times it; between those the variation is '
    + 'ordinary. A high day is not necessarily wrong — it is worth knowing about.'));
  root.append(cp.panel);
  if (ak) dayAbsence(root, d, day);
  return d;
}

/* ── #day under the page contract: † from the collection verdicts ─────────
   The same four readings the table's Verdict column makes, for the sources
   that are not "normal": a source that collected nothing is the day's
   largest absence, and a day far above normal is worth knowing about. */
function dayAbsence(root, d, day) {
  const rows = (d.coverage || []).map((r) => {
    const med = Number(r.median_rows) || 0;
    const v = !r.inside_span ? 'no history here'
      : r.rows === 0 && med > 0 ? 'collected nothing'
        : med > 0 && r.rows < med * 0.3 ? 'far below normal'
          : med > 0 && r.rows > med * 3 ? 'far above normal' : 'normal';
    return { ...r, v, med };
  }).filter((r) => r.v !== 'normal');
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, rows.length ? rows.slice(0, 4).map((r) => ({
    label: sourceLabel(r.source), hl: r.v === 'collected nothing', fig: r.v === 'collected nothing' ? null : r.v, none: 'Collected nothing',
    why: !r.inside_span ? 'This day is outside the span this source has ever collected, so it has no normal to be read against.'
      : `${fmt(r.rows)} rows this day against a usual ${fmt(r.med)}.`,
  })) : [{ label: 'Every source', fig: 'Normal', why: 'Every source collected within its ordinary range on this day.' }]);
  pageFoot({ colophon: [dayStr(day), `${fmt(d.headline?.bookings || 0)} bookings`] }, root);
}
