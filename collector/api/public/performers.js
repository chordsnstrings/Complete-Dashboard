/* One person's week, day by day (#performer/<id>/<monday>).
   ──────────────────────────────────────────────────────────────────────────
   The page a click on Top earners (topearners.js) opens. A rank is a claim;
   this is the evidence for it. The ranking itself lived in this file until
   2026-12-25, when it moved to Net Revenue and to a file of its own. */
import { hbars, gapBars, barChart } from './charts.js';
import { el, esc, panel, loading, tableFrom, pill, entity, money,
  fmt, empty, noneChosen, dateStr, countOf,
  UBER_FARE_WHY, glance, glanceBand, bandTiles, absenceBand, pageFoot, dayStr, chanChip } from './ui.js';
import { T } from './terms.js';
import { TZ } from './tz.js';
import { q } from './data.js';
/* In pagemeta.js, with why only a Monday is a week: the header checks it
   before this module has loaded. */
import { isWeek, weekName } from './pagemeta.js';

/* Anchored at NOON, not midnight. Adding six days to a midnight and reading
   the UTC date back is one boundary away from returning the wrong day; from
   noon, no offset any calendar uses can cross either midnight. test/timezone
   .test.mjs enforces exactly this and caught the midnight version. */
const weekEnd = (mon) => {
  if (!mon) return null;
  const d = new Date(`${mon}T12:00:00Z`);
  return new Date(d.getTime() + 6 * 864e5).toISOString().slice(0, 10);
};

/* One person's week. This is the page the two lists exist to reach: a rank is
   a claim, and this is the evidence for it.

   The three clocks are kept apart on purpose. ON TRIP is measured, from
   request to dropoff, over the bookings that carry an end time. ELAPSED is
   first request to last dropoff and contains every gap — it is not a shift and
   is never called one. ONLINE is Uber's own timeline of the account, a third
   measurement, and is shown as that. */
export async function renderPerformer(root, id, week) {
  /* Addressed with no id — a typed URL, a stale bookmark, a link whose id
     never got filled in. It went to the endpoint and printed the API's own
     complaint. #day has always answered this properly; these four did not. */
  if (!id) return noneChosen(root, 'person', 'drivers', 'Every driver');
  /* Under the page contract (plan §4 #performer): a 00 band — the week's
     money the hero, set against the mean of everybody who earned that week,
     then the five live tiles, then the three rates against the fleet — with
     the facts the economics row carries under it; the week as a chart above
     the day-by-day table (which keeps its eleven columns and gains Fares);
     fares per day; areas without "(unrecorded)" drawn as a place; a † band.
     One extra request, the same /api/economics/drivers the ranking makes. */
  const AKB = glanceBand(root, null);
  const kh = el('div', 'kpis'); (AKB.tilesHost).append(kh);
  const weekP = panel('The week, as carrying and waiting', 'Hours carrying someone each day, with the hours waiting between jobs drawn over them', 'perf-week');
  if (weekP) root.append(weekP.panel);
  /* Full width. Ten columns of a day — including the two waiting columns —
     do not fit in 2fr of a 2:1 split, and the ones pushed off the edge were
     the vehicle and the longest gap: exactly the columns that explain a day
     that went badly. */
  const dayP = panel('The week, day by day',
    'Bookings, distance, time carrying someone and time waiting — one row per Dubai day');
  root.append(dayP.panel);
  const g = el('div', 'grid g2'); root.append(g);
  const platP = panel('Where the work came from', 'Per channel, with what each one reports');
  g.append(platP.panel);
  const areaP = panel('Where they picked up',
    'Areas parsed from the address text each channel returns — a grouping, not a coordinate');
  g.append(areaP.panel);
  const statusP = panel('What the platform said',
    'Uber driver status, polled every five minutes — present only where the fleet has it');
  root.append(statusP.panel);
  [kh, dayP.body, platP.body, areaP.body, statusP.body].forEach(loading);

  const p = await q('/api/performer', isWeek(week) ? { id, week } : { id });
  const days = p.days || [];
  const onTrip = p.on_trip_min || 0;
  const elapsed = days.reduce((a, d) => a + (d.elapsed_min || 0), 0);

  const PERF_TILES = [
    /* The week the SERVER answered for, not the one this page asked for: the
       two differ the moment a hand-typed address names a week the endpoint
       declines, and the tile must name the days actually counted below it.
       The raw ISO string was the sub-line here — "week of 2026-08-24" — in a
       product that writes "Aug 24, 2026" in every date column it owns. */
    { label: 'Days worked', value: fmt(days.length),
      sub: (p.week || [])[0]
        ? `week of ${esc(dateStr(p.week[0]))} to ${esc(dateStr(p.week[1] || weekEnd(p.week[0])))}`
        : 'week unknown' },
    { label: 'Bookings', value: fmt(p.bookings), sub: `${fmt(days.reduce((a, d) => a + (d.completed || 0), 0))} completed` },
    { label: 'Carrying someone', value: onTrip ? `${fmt(onTrip / 60, 1)} h` : '—',
      sub: p.duration_coverage_pct != null
        ? `measured over ${p.duration_coverage_pct}% of bookings that report an end`
        : 'no booking reports an end time' },
    { label: 'Of time on the road', value: elapsed ? `${Math.round((onTrip / elapsed) * 100)}%` : '—',
      sub: 'on-trip against first request to last dropoff — the rest is waiting or repositioning' },
    { label: 'Waiting between jobs', value: p.wait_min ? `${fmt(p.wait_min / 60, 1)} h` : '—',
      sub: elapsed && p.wait_min
        ? `${Math.round((p.wait_min / elapsed) * 100)}% of the road time, summed gap by gap`
        : 'measured from each dropoff to the next request' },
  ];
  let econ = null;
  kh.remove();
  econ = await performerGlance(AKB, PERF_TILES, p, id);
  performerWeek(weekP.body, days);

  dayP.body.innerHTML = '';
  if (!days.length) {
    /* Which week, in words. "No booking in this week" over a page whose only
       other mention of the week is a KPI sub-line reads as "this person does
       not drive" — and the reader who arrived from a ranking of March has no
       way to tell that from a week they did not mean to ask for. */
    empty(dayP.body, (p.week || [])[0]
      ? `No booking in the week of ${dateStr(p.week[0])} to ${dateStr(p.week[1] || weekEnd(p.week[0]))}.`
      : 'No booking in this week.');
  } else {
    dayP.body.append(tableFrom(days, [
      { label: 'Day', key: 'day', render: (r) => dateStr(`${String(r.day).slice(0, 10)}T12:00:00`) },
      { label: 'Bookings', key: 'bookings', num: true },
      { label: 'Cancelled', key: 'cancelled', num: true },
      { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km) },
      { label: 'First', key: 'first_trip', render: (r) => hhmm(r.first_trip) },
      { label: 'Last', key: 'last_trip', render: (r) => hhmm(r.last_trip) },
      { label: 'On trip', key: 'on_trip_min', num: true,
        render: (r) => (r.on_trip_min ? `${fmt(r.on_trip_min / 60, 1)} h` : '—') },
      { label: 'Elapsed', key: 'elapsed_min', num: true,
        render: (r) => (r.elapsed_min ? `${fmt(r.elapsed_min / 60, 1)} h` : '—') },
      /* Waiting is the sum of the gaps BETWEEN bookings, not elapsed minus on
         trip: the two differ whenever a day's bookings overlap, and on this
         fleet they overlap often enough that the subtraction goes negative. */
      { label: 'Waiting', key: 'wait_min', num: true,
        render: (r) => (r.wait_min
          ? `${fmt(r.wait_min / 60, 1)} h<span class="dim"> · ${r.elapsed_min
            ? `${Math.round((r.wait_min / r.elapsed_min) * 100)}%` : '—'}</span>`
          : '—') },
      { label: 'Longest gap', key: 'longest_wait_min', num: true,
        render: (r) => (r.longest_wait_min
          ? `${fmt(r.longest_wait_min / 60, 1)} h<span class="dim"> · med ${
            r.median_wait_min != null ? `${fmt(r.median_wait_min)}m` : '—'}</span>`
          : '—') },
      { label: 'Vehicle', key: 'plates',
        render: (r) => (r.plates || []).map((x) => entity('vehicle', x, x)).join(', ') || '—' },
      /* Under the contract the day's fares, which the live table never had. */
      ...([{ label: 'Fares', key: 'fares', num: true,
        render: (r) => (r.fares ? money(r.fares)
          : `<span class="ent-off" title="no booking of theirs on this day carries a fare — ${UBER_FARE_WHY}">—</span>`) }]),
    ]));
    /* An overlap is a real dispatch, not dirty data — the next request came in
       before the current dropoff — so it is stated rather than smoothed away.
       It is also why waiting is summed from the positive gaps only. */
    if (p.overlaps) {
      dayP.body.append(el('p', 'cap', esc(`${p.overlaps} booking${p.overlaps === 1 ? '' : 's'} `
        + 'started before the previous one ended, so waiting is summed over the positive gaps only.')));
    }
    if (p.note) dayP.body.append(el('p', 'cap', esc(p.note)));
  }

  platP.body.innerHTML = '';
  const plats = p.platforms || [];
  const pays = p.payouts || [];
  if (!plats.length) empty(platP.body, 'No booking in this week.');
  else {
    platP.body.append(tableFrom(plats.map((x) => {
      const pay = pays.find((y) => y.platform === x.platform);
      return { ...x, payout: pay ? pay.payout : null, period: pay ? `${dateStr(pay.period_start)} – ${dateStr(pay.period_end)}` : null };
    }), [
      /* A channel chip in both skins' week table: the old skin's plain pill
         exactly (tone null), its channel's swatch under the contract. */
      { label: 'Channel', key: 'platform', render: (r) => chanChip(r.platform, { tone: null }) },
      { label: 'Bookings', key: 'bookings', num: true },
      { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km) },
      { label: 'Fares', key: 'fares', num: true,
        render: (r) => (r.fares ? `${money(r.fares)}<span class="dim"> · ${fmt(r.priced)}</span>`
          : `<span class="ent-off" title="no trip of theirs here carries a fare — ${UBER_FARE_WHY}">—</span>`) },
      { label: 'Settled by platform', key: 'payout', num: true,
        render: (r) => (r.payout != null ? money(r.payout)
          : '<span class="ent-off" title="no payout statement covers this week for this channel">—</span>') },
      { label: 'Statement covers', key: 'period', render: (r) => (r.period ? esc(r.period) : '—') },
    ]));
    platP.body.append(el('p', 'cap',
      'A fare is what the rider or property was charged; a payout is what reached the fleet after '
      + 'the channel took its commission and after any cash the driver already holds. They are not '
      + 'added together, and a statement period is quoted whole because no channel reports a day.'));
  }

  areaP.body.innerHTML = '';
  const areasAll = (p.areas || []).filter((a) => a.picked_up > 0);
  /* "(unrecorded)" is not a place: under the contract it is counted in the
     caption rather than drawn as a bar beside the real ones. */
  const unrec = areasAll.filter((a) => /^\(?unrecorded\)?$/i.test(String(a.area || '').trim()));
  const areas = areasAll.filter((a) => !unrec.includes(a));
  if (!areas.length) empty(areaP.body, 'No pickup address on any booking this week.');
  else {
    hbars(areaP.body, areas.slice(0, 12).map((a) => ({ label: a.area, n: a.picked_up })),
      { valueFmt: (v) => `${fmt(v)} pickups`, signed: false, color: '--mk-fill' });
    if (unrec.length) {
      areaP.body.append(el('p', 'cap', `${fmt(unrec.reduce((a, x) => a + x.picked_up, 0))} pickups carry no recorded address and are not drawn as a place.`));
    }
    areaP.body.append(el('p', 'cap',
      'Parsed from free text by taking the second dash-separated segment, which is why some rows '
      + 'are roads or a country. The raw address on each trip is the record; this is a grouping.'));
  }

  statusP.body.innerHTML = '';
  const st = p.platform_status || [];
  if (!st.length) {
    empty(statusP.body, 'No Uber driver-status row covers this person this week. '
      + 'Uber writes status against the car, for one of the two fleets only. Hours online come from '
      + 'Uber\u2019s timeline instead, at the foot of this page.');
  } else {
    statusP.body.append(tableFrom(st, [
      { label: 'Day', key: 'day', render: (r) => dateStr(`${String(r.day).slice(0, 10)}T12:00:00`) },
      { label: 'Status', key: 'status', render: (r) => pill(r.status) },
      { label: 'Observations', key: 'n', num: true },
      { label: 'First seen', key: 'first_seen', render: (r) => hhmm(r.first_seen) },
      { label: 'Last seen', key: 'last_seen', render: (r) => hhmm(r.last_seen) },
    ]));
    statusP.body.append(el('p', 'cap',
      'A five-minute poll, not an event log: a session shorter than the interval leaves no trace, '
      + 'and the earliest observation is the first time we looked and saw them, not the moment '
      + 'they logged in.'));
  }
  performerAbsence(root, p, econ, days);
  /* The shell titles a detail page from what its view RETURNS — see render()
     in app.js. Returning the name is what stops this page being titled after
     whatever happens to be first in the nav. */
  return { name: p.name || id };
}

/* ── #performer under the page contract ──────────────────────────────────── */
const meanOf = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
/* The money, and where this person stood. The economics row is found by the
   account id the page is addressed by; the fleet means are over the people
   who carry the figure that week, and say how many that is. A week the
   endpoint will not answer leaves the five live tiles standing alone. */
async function performerGlance(AKB, tiles, p, id) {
  const wk = (p.week || [])[0];
  let d = null;
  /* The same answer the ranking reads (Net Revenue, ?net=1), so the figure at
     the head of this page is the one the reader clicked. A twelve-week line
     stood on this tile, drawn from driver_day.money: a payout where a platform
     files one and a fare where it does not. It came off with that basis. */
  try { d = await q('/api/economics/drivers', wk ? { net: 1, from: String(wk).slice(0, 10), to: weekEnd(wk) } : { net: 1 }); } catch { d = null; }
  const rows = (d?.rows || []);
  const me = rows.find((r) => r.driver_ext_id === id || (r.ids || []).includes(id)) || null;
  const earners = rows.filter((r) => Number(r.money) > 0);
  const mean = meanOf(earners.map((r) => Number(r.money)));
  const moneyTile = me && me.money != null
    ? { label: T.NET_REVENUE, value: money(me.money), hero: true, sub: 'in this week, every platform',
      ...(mean != null ? { delta: { value: Number(me.money) - mean, kind: 'gap', d: 2,
        of: `against ${money(mean)}, the average of the ${fmt(earners.length)} who brought in revenue` } } : {}) }
    : { label: T.NET_REVENUE, hero: true, na: me?.money_absent_reason || (d ? 'no paid trip by this driver in this week' : 'the week\u2019s money could not be read just now') };
  const rate = (label, key, unit) => {
    const v = me?.[key];
    const fleet = meanOf(rows.filter((r) => r[key] != null).map((r) => Number(r[key])));
    return v == null ? { label, na: 'not measured for this driver in this week' }
      : { label, value: money(v), sub: unit,
        ...(fleet != null ? { delta: { value: Number(v) - fleet, kind: 'gap', d: 2, of: `against the drivers’ average ${money(fleet)}` } } : {}) };
  };
  glance(AKB.tilesHost, bandTiles([moneyTile, ...tiles,
    rate(`${T.NET_REVENUE} per day worked`, 'aed_per_day_worked', 'over the days they drove'),
    rate(`${T.NET_REVENUE} per hour online`, 'aed_per_measured_hour', 'over the hours online on Uber'),
    rate(`${T.NET_REVENUE} per trip`, 'aed_per_trip', 'over their completed trips'),
  ], { reasons: { 'Carrying someone': 'no booking reports an end time', 'Of time on the road': 'no day with a first and last trip', 'Waiting between jobs': 'measured from each dropoff to the next request — none this week' } }).tiles);
  if (me) {
    const ranked = [...earners].sort((a, b) => Number(b.money) - Number(a.money));
    const pos = ranked.findIndex((r) => r === me);
    const facts = [
      pos >= 0 ? `${fmt(pos + 1)} of ${fmt(ranked.length)} by ${T.NET_REVENUE} in this week` : `not ranked by ${T.NET_REVENUE}: none reaches them in this week`,
      me.alerts != null && Number(me.alert_km) > 0 ? `${fmt(me.alerts)} alerts, ${fmt(Number(me.alerts) / Number(me.alert_km) * 100, 1)} per 100 km` : null,
      me.telematics_journeys != null ? `${countOf(me.telematics_journeys, 'tracker journey')} beside ${countOf(p.bookings, 'booking')}` : null,
    ].filter(Boolean);
    AKB.band.append(el('p', 'cap', esc(facts.join(' · '))));
  }
  return { d, me };
}
function performerWeek(host, days) {
  host.innerHTML = '';
  if (!days.length) { empty(host, 'No booking in this week.'); return; }
  gapBars(host, days.map((d) => ({ x: dayStr(d.day), v: d.on_trip_min ? +(d.on_trip_min / 60).toFixed(2) : 0,
    w: d.wait_min ? +(d.wait_min / 60).toFixed(2) : 0, none: false })), {
    x: 'x', y: 'v', label: 'hours carrying someone', color: '--ink', gapKey: 'none', bucketNoun: 'days', inProgress: false,
    secondary: 'w', secondaryLabel: 'hours waiting between jobs', secondaryLine: { color: '--grey', label: 'waiting' },
    valueFmt: (v) => `${fmt(v, 1)} h` });
  const f = days.filter((d) => d.fares);
  if (f.length) {
    host.append(el('p', 'cap', 'Fares each day, on the bookings that carry one:'));
    const fh = el('div'); host.append(fh);
    barChart(fh, days.map((d) => ({ x: dayStr(d.day), v: Number(d.fares) || 0 })), { x: 'x', y: 'v', color: '--ink',
      valueFmt: (v) => money(v), axisFmt: (v) => money(v) });
  }
}
function performerAbsence(root, p, econ, days) {
  const me = econ?.me;
  const noEnd = days.reduce((a, d) => a + (d.bookings || 0), 0) && p.duration_coverage_pct != null
    ? Math.round(p.bookings * (1 - p.duration_coverage_pct / 100)) : null;
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'What a second account would hide', fig: me && (me.ids || []).length > 1 ? `${fmt(me.ids.length)} accounts` : null, none: 'One account',
      why: 'This page reads one account\u2019s bookings; the Net Revenue above is the person\u2019s. Where a person drives on two, the day table shows only this one.' },
    { label: 'Hours online (Uber)', fig: me?.measured_hours_online ? `${fmt(me.measured_hours_online, 1)} h` : null, none: 'Not measured',
      why: me?.measured_hours_online ? 'From Uber\u2019s own timeline of the account. Bolt, Yango and the hotel channel send none, so time online on those is not known.'
        : 'Uber\u2019s timeline has no online time for this driver in this week, so the first trip is not a login and the waiting is not time online.' },
    { label: 'Bookings with no end time', hl: !!noEnd, fig: noEnd ? `${fmt(noEnd)} of ${fmt(p.bookings)}` : null, none: 'None',
      why: noEnd ? 'They are left out of carrying someone rather than counted as a ride of no length.' : 'Every booking this week reports an end.' },
    { label: 'Whether a gap was waiting or rest', fig: null, none: 'Not recorded',
      why: 'A gap between a dropoff and the next request reads the same whether the driver was online or asleep.' },
  ]);
  pageFoot({ colophon: [weekName(String((p.week || [])[0] || '').slice(0, 10))?.text || 'week unknown', `${fmt(p.bookings)} bookings`] }, root);
}

const hhmm = (ts) => {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
};
