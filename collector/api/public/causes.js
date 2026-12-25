/* #causes, Why bookings changed: the months bookings rose or fell sharply,
   and whether that was more drivers or more work for each of them.
   ──────────────────────────────────────────────────────────────────────────
   Rebuilt 2026-12-25 to the approved mockup (the audit, Causes 0 to 10). The
   measurements that decided it, on production:

   1. THE HEADLINE WAS A DATA START. "The largest real move is +1,029%, Mar 25
      to Apr 25": Uber's first booking in the record is on 5 April 2025, and
      88% of that April is Uber. The server compares the CHANNELS of the two
      months now (src/seasonal.js sameChannels, the rule #forecast already
      used), and such a pair stays in the table with its reason and out of the
      headline.
   2. "Fewer drivers, or less work?" averaged January to March 2025, when only
      Bolt was collected, against the last months, when four channels were.
      It starts where the channels are the same.
   3. THIRTY-TWO CARDS, a channel each, ordered by size, each with headlines in
      Chinese and Turkish, and "supply" and "demand" as the names of two
      figures that measure neither: bookings per driver is how much each
      driver did, not how much work there was. One table now, newest first;
      the channels and the tracker's journeys are shut below it.
   4. The same festival 28 times. One row an event (src/event_fold.js).

   Three rules stay:
   · a month we hold no data for is drawn as an outline, never as zero;
   · tracker journeys name no driver, so they are never split;
   · an event at the time is a candidate. Nothing here says it was the cause. */
import { empty, gapBars } from './charts.js';
import { el, esc, sentence, panel, loading, tableFrom, note, fmt, money, dtStr, dayStr, sourceLabel, countOf, plural, signed, andList,
  verdict, glance, glanceBand, bandTiles, absenceBand, pageFoot, foldRows } from './ui.js';
import { api, qChan, href, hrefFilter, state } from './data.js';
import { dayMonth, dubaiDay, monthYear } from './tz.js';

const DASH = '\u2014', ARROW = '\u2192';
const keep = (n) => { n.dataset.fx = 'keep'; return n; };
const cap = (words) => keep(el('p', 'cap', esc(words)));
const off = (why, words = DASH) => `<span class="ent-off" title="${esc(why)}">${esc(words)}</span>`;
const MONTH = (m) => monthYear(m) || String(m);
/* "Feb to Mar 2026", "Dec 2025 to Jan 2026". */
const pair = (a, b) => (String(a).slice(0, 4) === String(b).slice(0, 4) ? `${MONTH(a).split(' ')[0]} to ${MONTH(b)}` : `${MONTH(a)} to ${MONTH(b)}`);
const day10 = (v) => String(v ?? '').slice(0, 10);

/* How much of a partial month is in the record: arithmetic on the month's own
   string, so no clock and no timezone is read. */
const daysInMonth = (m) => {
  const [y, mm] = String(m || '').split('-').map(Number);
  return (y && mm) ? new Date(Date.UTC(y, mm, 0)).getUTCDate() : null;
};
const lastDay = (m) => `${m}-${String(daysInMonth(m)).padStart(2, '0')}`;
const partialDays = (m) => (m?.days_in_record == null ? '' : `${fmt(m.days_in_record)} of its ${fmt(daysInMonth(m.m))} days`);

/* ── what moved ────────────────────────────────────────────────────────────
   The split is exact: ΔT = ΔD·p₀ + D₁·Δp, with p bookings per driver. */
export function splitBreak(b) {
  if (!b.drivers_from || !b.drivers_to) return null;
  const t0 = +b.trips_from, t1 = +b.trips_to, d0 = +b.drivers_from, d1 = +b.drivers_to;
  const p0 = t0 / d0, p1 = t1 / d1;
  return { head: (d1 - d0) * p0, per: d1 * (p1 - p0), total: t1 - t0, p0, p1 };
}
/* …and in words. Two thirds or more of the change is "mostly". Where the two
   parts pull apart, the one that went the other way is named. */
export function movedBy(sp) {
  if (!sp || !sp.total) return null;
  const drivers = sp.head < 0 ? 'fewer drivers worked' : 'more drivers worked';
  const work = sp.per < 0 ? 'each driver did less' : 'each driver did more';
  if (Math.sign(sp.head) !== Math.sign(sp.per) && sp.head && sp.per) {
    return Math.sign(sp.per) === Math.sign(sp.total) ? `${work}, while ${drivers}` : `${drivers}, while ${work}`;
  }
  const share = Math.abs(sp.head) / (Math.abs(sp.head) + Math.abs(sp.per));
  return share >= 2 / 3 ? `mostly because ${drivers}` : share <= 1 / 3 ? `mostly because ${work}` : `${drivers} and ${work}`;
}
/* Is this step two readings of one business? The reason, where it is not. */
function notBusiness(b, byMonth) {
  if (b.boundary_artifact) {
    const m = byMonth.get(b.partial_side), d = partialDays(m);
    return `${MONTH(b.partial_side)} ${d ? `holds only ${d}` : 'is not a whole month in the record'}`;
  }
  if (b.comparable !== 'no') return null;
  const at = (b.started || [])[0] || (b.stopped || [])[0];
  if (!at) return 'the two months hold different channels';
  return (b.started || []).length
    ? `${sourceLabel(at.platform)}\u2019s ${at.first ? `data starts in ${MONTH(b.to)}` : `bookings are held for ${MONTH(b.to)} and not for ${MONTH(b.from)}`}`
    : `${sourceLabel(at.platform)}\u2019s bookings are held for ${MONTH(b.from)} and not for ${MONTH(b.to)}`;
}

/* ── the events of the time ────────────────────────────────────────────────
   What was on in both months from end to end cannot explain a change between
   them, so it is not offered. Dated facts first, then what was found by
   search; one headline a subject; three at most. */
const RANK = { calendar: 0, manual: 1, seasonal: 2, web: 3, news: 4 };
const FROM_WHERE = { calendar: 'religious calendar', manual: 'added by hand', seasonal: 'yearly calendar', web: 'found by web search', news: 'news' };
export function eventsAt(b, events, max = 3) {
  const a = `${b.from}-01`, z = lastDay(b.to), seen = new Set();
  return (events || []).filter((e) => {
    const s = day10(e.starts_on), f = day10(e.ends_on) || s;
    return s <= z && f >= a && !(s <= a && f >= z);
  }).sort((x, y) => (RANK[x.source] ?? 5) - (RANK[y.source] ?? 5) || day10(x.starts_on).localeCompare(day10(y.starts_on)))
    .filter((e) => {
      const k = e.source === 'news' ? `news:${e.code || e.category}` : `${e.source}:${e.title}`;
      return seen.has(k) ? false : seen.add(k);
    }).slice(0, max);
}
/* Only an http(s) address becomes a link: the collector keeps one only when
   the search cited it, and this is the page's own guard as well. */
const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\/[^\s"<>]+$/i.test(u) ? u : null);
const sourceLink = (r) => (safeUrl(r.url)
  ? ` <a class="lnk" href="${esc(safeUrl(r.url))}" target="_blank" rel="noopener noreferrer"${r.source_title ? ` title="${esc(r.source_title)}"` : ''}>source</a>`
  : r.url_unverified ? ` ${off('the model named a page the search did not cite, so it is not linked', 'source not cited by the search')}` : '');
const D = (v) => dayMonth(`${day10(v)}T12:00:00Z`);
/* An event's days, said as what we know: the first day a search asked about is
   not the day a festival started. */
const when = (e) => {
  const s = day10(e.starts_on), f = day10(e.ends_on) || s;
  if (s === f) return D(s);
  if (e.start_open && e.end_open) return `on by ${D(s)}, still on ${D(f)}`;
  if (e.start_open) return `on by ${D(s)}, until ${D(f)}`;
  return `${D(s)} \u2013 ${D(f)}${e.end_open ? ' or later' : ''}`;
};
const EFFECT = { demand_up: 'busier', demand_down: 'quieter', supply_down: 'fewer cars out', supply_up: 'more cars out', risk_up: 'more risk', cost_up: 'higher costs' };
const effect = (r) => {
  const w = EFFECT[r.expected_effect];
  if (!w) return off('nobody has said which way it would move bookings', 'not known');
  /* The number beside it was "confidence 95%", which read as a measurement. */
  const sure = r.confidence == null ? '' : r.source === 'web' || r.source === 'news'
    ? ` title="The model that read the page put its own certainty at ${Math.round(r.confidence * 100)}%. It is not a measurement."` : ` title="Weight given to it: ${Math.round(r.confidence * 100)}%. It is not a measurement."`;
  return `<span${sure}>${esc(w)}</span>`;
};
const CATEGORY = { seasonal: 'season', geopolitical: 'regional', regulatory: 'rules' };

export async function renderCauses(root) {
  const { band, vHost, tilesHost } = glanceBand(root, 'Every month held: the date range does not apply here');
  const brk = panel('Sharp monthly changes, and what moved', 'Every step of more than 30% from one month to the next, newest first', 'causes-breaks');
  const trend = panel('Bookings per month', 'Choose a month for its figures', 'causes-trend');
  const g0 = el('div', 'grid g2');
  const drvP = panel('Drivers working', 'Drivers with at least one booking in the month', 'causes-drivers');
  const perP = panel('Bookings per driver', 'Bookings \u00f7 drivers working', 'causes-per');
  g0.append(drvP.panel, perP.panel);
  const thenP = panel('Then and now: fewer drivers, or less work each?', null, 'causes-then');
  const webP = panel('Coming up in Dubai', 'Public events in the next three weeks, found by web search', 'causes-web');
  const evP = panel('What was on in Dubai', 'Holidays, seasons and events over the months of this record', 'causes-events');
  const moreP = panel('The same changes, one channel at a time', 'Shut by default: the table at the top counts every channel together', 'causes-channels');
  root.append(brk.panel, trend.panel, g0, thenP.panel, webP.panel, evP.panel, moreP.panel);
  const bodies = [tilesHost, brk.body, trend.body, drvP.body, perP.body, thenP.body, webP.body, evP.body, moreP.body];
  bodies.forEach(loading);

  /* The fleet and platform chips are sent (qChan), the dates are not: these
     endpoints are whole-record, which is why this page hides the range. */
  const t = await qChan('/api/trend/monthly');
  const months = t.months || [], breaks = t.breaks || [];
  const held = months.filter((m) => !m.no_data).map((m) => m.m).sort();
  const last = held[held.length - 1];
  if (last) band.querySelector('.sechd-note').textContent = `${MONTH(held[0])} to ${MONTH(last)}, every month held: the date range does not apply here`;
  const [stored, events, web] = await Promise.all([
    qChan('/api/breaks').catch(() => null),
    api(`/api/events?from=${held.length ? `${held[0]}-01` : '2024-01-01'}&to=${last ? lastDay(last) : '2027-12-31'}`).catch(() => null),
    /* null, not [], on a failure: "could not be asked" is not "found nothing". */
    api('/api/events/web').catch(() => null),
  ]);
  bodies.forEach((b) => { b.innerHTML = ''; });
  const byMonth = new Map(months.map((m) => [m.m, m]));

  const rows = [...breaks].reverse().map((b) => ({ ...b, sp: splitBreak(b), not: notBusiness(b, byMonth), at: eventsAt(b, events) }));
  causesGlance({ vHost, tilesHost }, { t, months, rows, byMonth });
  breakTable(brk.body, rows, events, held.length);
  trendChart(trend.body, months, breaks);
  driverCharts(drvP.body, perP.body, months);
  thenAndNow(thenP, months, breaks);
  comingUp(webP.body, web);
  wasOn(evP.body, events, rows);
  channelTables(moreP.body, stored);
  causesAbsence(root, { months, breaks, rows });
}

/* What the page's filters narrow it to: "no booking is in the record" is not
   true of a business that has thousands on another channel. */
const scope = () => `${state.platform ? ` on ${sourceLabel(state.platform)}` : ''}${state.fleet ? ` in ${sentence(state.fleet)}` : ''}`;

/* ── the first line and the figures ────────────────────────────────────── */
function causesGlance({ vHost, tilesHost }, { t, months, rows, byMonth }) {
  const y = t.year_ago || null;
  const fair = rows.filter((r) => !r.not && r.change_pct != null);
  /* The largest by BOOKINGS. By percent a rise always wins: +108% on 14,234
     came before a fall of 23,785 bookings, because no fall can pass 100%. */
  const top = fair.reduce((b, r) => (!b || Math.abs(r.trips_to - r.trips_from) > Math.abs(b.trips_to - b.trips_from) ? r : b), null);
  const now = y ? MONTH(y.m) : null, then = y ? MONTH(y.ly_m) : null;
  const yes = y && y.ratio != null && y.comparable !== 'no';
  const pct = (r) => Math.round((r - 1) * 100);
  const fell = (p) => (p < 0 ? `${fmt(Math.abs(p))}% below` : p > 0 ? `${fmt(p)}% above` : 'level with');
  const claim = yes ? `Bookings in ${now} were ${fell(pct(y.ratio))} ${then}.`
    : top ? `The largest change was ${pair(top.from, top.to)}: bookings ${top.change_pct < 0 ? 'fell' : 'rose'} ${fmt(Math.abs(top.change_pct))}%.`
      : months.length > 1 ? `No month in ${countOf(months.length, 'month')} changed by more than 30% on the same channels.`
        /* One month has nothing before it: "No month in 1 month changed" was a
           finding about a comparison nobody could make. */
        : months.length ? `The record holds one month, ${MONTH(months[0].m)}, so there is no change to show yet.` : null;
  const says = [];
  if (yes) {
    says.push(`${fmt(y.trips)} against ${fmt(y.ly_trips)}.`);
    /* The channels both months carry, where one has started or stopped since. */
    const odd = [...(y.new_channels || []), ...(y.lost_channels || [])].map((c) => sourceLabel(c.platform));
    if (y.comparable === 'partly' && y.like_ratio != null && odd.length) {
      says.push(`Without the ${andList(odd)} ${plural(odd.length, 'channel')}, held in only one of the two months, it was ${fell(pct(y.like_ratio))}.`);
    }
  }
  if (top && yes) {
    says.push(`The largest change on the same channels was ${pair(top.from, top.to)}: bookings ${top.change_pct < 0 ? 'fell' : 'rose'} ${fmt(Math.abs(top.change_pct))}%`
      + `${movedBy(top.sp) ? `, ${movedBy(top.sp)}` : ''}.`);
  } else if (top && movedBy(top.sp)) says.push(`${fmt(top.trips_from)} to ${fmt(top.trips_to)}: ${movedBy(top.sp)}.`);
  if (claim) {
    const v = verdict(vHost, { claim, sub: says.join(' ') || null });
    const s = v.querySelector('.vdct-sub'); if (s) keep(s);
  }
  const lyRow = y ? byMonth.get(y.ly_m) : null;
  const whyNot = !y ? 'no whole month in the record yet'
    : y.ly_trips == null ? `no bookings are held for ${then}`
      : lyRow?.partial_month ? `${then} holds only ${partialDays(lyRow) || 'part of its days'}`
        : `most of one month is a channel the other does not have`;
  const per = (n, d) => (n != null && d ? n / d : null);
  const last = y || (() => { const m = [...months].reverse().find((x) => x.drivers_known && !x.partial_month && x.trips > 0); return m ? { m: m.m, trips: m.trips, drivers: m.drivers } : null; })();
  const lm = last ? MONTH(last.m) : 'the last whole month';
  const ly = (v, d = 0) => (y && v != null && !lyRow?.partial_month ? `${fmt(v, d)} in ${then}` : '');
  const { tiles } = bandTiles([
    { label: y ? `${now} against ${then}` : 'Against a year earlier', value: yes ? signed(pct(y.ratio), { unit: '%' }) : null, hero: true,
      sub: yes ? `${fmt(y.trips)} against ${fmt(y.ly_trips)} bookings` : null },
    { label: 'Largest change, same channels', value: top ? signed(top.change_pct, { unit: '%' }) : null,
      sub: top ? `${pair(top.from, top.to)}: ${fmt(top.trips_from)} to ${fmt(top.trips_to)}` : null },
    { label: `Drivers working, ${lm}`, value: last?.drivers ? fmt(last.drivers) : null, sub: ly(y?.ly_drivers) },
    { label: `Bookings per driver, ${lm}`, value: per(last?.trips, last?.drivers) == null ? null : fmt(per(last.trips, last.drivers)),
      sub: ly(per(y?.ly_trips, y?.ly_drivers)) },
    { label: 'Cause of a change', na: 'no feed says why a month moved' },
  ], { reasons: { [y ? `${now} against ${then}` : 'Against a year earlier']: whyNot,
    'Largest change, same channels': months.length > 1 ? 'no step of more than 30% on the same channels' : 'needs two months in the record',
    [`Drivers working, ${lm}`]: 'no whole month names its drivers', [`Bookings per driver, ${lm}`]: 'no whole month names its drivers' } });
  glance(tilesHost, tiles);
}

/* ── one table of changes ──────────────────────────────────────────────── */
function breakTable(host, rows, events, held) {
  if (!rows.length) {
    /* As the panel's own empty state: a note is folded behind a "1 note" link
       (focus.js), and the panel then showed nothing at all. */
    empty(host, !held ? `No booking${scope()} is in the record yet.`
      : held === 1 ? 'The record holds one month, so there is no month before it to compare with.'
        : 'No month in the record is more than 30% above or below the month before it.');
    return;
  }
  const n = (v) => esc(signed(Math.round(v)));
  const share = (part, sp) => (Math.sign(part) === Math.sign(sp.total) && Math.sign(sp.head) === Math.sign(sp.per)
    ? ` <span class="dim">${Math.round((100 * part) / sp.total)}%</span>` : '');
  const no = (r) => off(r.not ? `not split: ${r.not}` : 'one of the two months names no driver');
  host.append(tableFrom(rows, [
    { label: 'Months', key: 'to', render: (r) => `<span style="white-space:nowrap">${esc(pair(r.from, r.to))}</span>` },
    { label: 'Change in bookings', key: 'change_pct', num: true, render: (r) => `${n(r.trips_to - r.trips_from)} <span class="dim">${esc(signed(r.change_pct, { unit: '%' }))}</span>` },
    { label: 'From drivers working', key: '_h', num: true, render: (r) => (r.not || !r.sp ? no(r) : `${n(r.sp.head)}${share(r.sp.head, r.sp)}`) },
    { label: 'From bookings per driver', key: '_p', num: true, render: (r) => (r.not || !r.sp ? no(r) : `${n(r.sp.per)}${share(r.sp.per, r.sp)}`) },
    { label: 'Drivers working', key: 'drivers_to', num: true, render: (r) => (r.drivers_from == null ? off('one of the two months names no driver') : `${fmt(r.drivers_from)} ${ARROW} ${fmt(r.drivers_to)}`) },
    { label: 'Bookings per driver', key: '_b', num: true, render: (r) => (!r.sp ? off('one of the two months names no driver') : `${fmt(r.sp.p0)} ${ARROW} ${fmt(r.sp.p1)}`) },
    { label: 'At the time (not proof)', key: '_e', render: (r) => {
      if (r.not) return `<b>Not a business change:</b> ${esc(r.not)}.`;
      const small = (r.started || []).filter((c) => c.first).map((c) => `${sourceLabel(c.platform)}\u2019s data starts in ${MONTH(r.to)} (${countOf(c.trips, 'booking')})`);
      const city = (r.city || []).map((c) => `${esc(c.text)} <a class="lnk" href="${href('forecast')}">Forecast</a>`);
      const lines = [...city, ...r.at.map((e) => `${esc(e.title)}, ${esc(when(e))} <span class="dim">${esc(FROM_WHERE[e.source] || e.source || '')}</span>${sourceLink(e)}`)].slice(0, 3);
      return [...lines, ...small.map(esc)].map((x) => `<div>${x}</div>`).join('')
        || off(events ? 'no event in our calendar, the news or the web search touches these two months' : 'the events did not load', events ? 'nothing on record' : 'not loaded');
    } },
  ], { compact: true, cards: true, cardLead: 'to' }));
  host.append(cap('The two parts add up to the change. Bookings per driver is how much each driver did: it does not say why.'));
  host.append(cap('Events are what was on in those months. Nothing here shows that they caused the change.'));
}

/* ── the months, drawn ─────────────────────────────────────────────────── */
function trendChart(host, months, breaks) {
  if (!months.length) { empty(host, 'No month in the record.'); return; }
  const chart = el('div'), said = el('div');
  host.append(chart, said);
  const rows = months.map((m) => ({ ...m, x: MONTH(m.m), none: m.no_data || !!m.outside_booking_record || !(m.trips > 0), part: !!m.partial_month }));
  gapBars(chart, rows, { x: 'x', y: 'trips', label: 'bookings', color: '--ink', gapKey: 'none', gapLabel: 'no booking is held for this month',
    bucketNoun: 'months', inProgress: false, hatchIf: (r) => r.part, hatchNote: 'only part of this month is in the record',
    onClick: (r) => monthNote(said, r, breaks) });
  const part = rows.filter((r) => r.part);
  if (part.length) host.append(cap(`Hatched: only part of the month is held. ${part.map((r) => `${r.x} has ${partialDays(r)}`).join('; ')}.`));
}
/* The month a bar stands for, with every noun a way on. */
function monthNote(host, row, breaks) {
  host.innerHTML = '';
  const chans = row.booking_platforms || [];
  const near = breaks.filter((b) => b.from === row.m || b.to === row.m);
  const d = keep(el('div', 'note picked'));
  if (row.none) {
    /* Before the record, after it, or a hole in it: three different facts. */
    d.innerHTML = `${esc(MONTH(row.m))}: ${esc(row.outside_booking_record === 'before' ? 'the first booking we hold comes after it'
      : row.outside_booking_record === 'after' ? 'the last booking we hold comes before it' : 'nothing was collected for it')}`
      + `${row.telematics_journeys ? `. The GPS tracker recorded ${fmt(row.telematics_journeys)} journeys` : ''}.`;
    host.append(d);
    return;
  }
  d.innerHTML = [
    `<a class="lnk" href="${href('reconcile', row.m)}">${esc(MONTH(row.m))}</a>: ${countOf(row.trips, 'booking')}`
      + (chans.length ? ` on ${chans.map((p) => `<a class="lnk" href="${hrefFilter('revenue', { platform: p })}">${esc(sourceLabel(p))}</a>`).join(', ')}` : ''),
    row.drivers_known ? `<a class="lnk" href="${href('drivers')}">${countOf(row.drivers, 'driver')}</a> working` : 'no booking names its driver',
    row.earning_vehicles ? `${countOf(row.earning_vehicles, 'car')} with a booking` : null,
    row.measured_trips ? `${fmt(row.km / row.measured_trips, 1)} km a booking` : null,
    row.telematics_journeys ? `${countOf(row.telematics_journeys, 'GPS tracker journey')}, which are not bookings` : null,
    row.accounted ? `${money(row.accounted)} in` : null,
    /* Uber answers for about six months back, so an older month has work and
       no money that can ever be collected. Said, or the month reads as one
       the fleet earned nothing in. */
    row.income_missing ? 'no platform statement covers this month, and none can be collected now' : null,
    row.partial_month ? `only ${partialDays(row) || 'part of the month'} held, so do not set it beside a whole month` : null,
    near.length ? `${countOf(near.length, 'sharp change')} ${plural(near.length, 'touches', 'touch')} it` : null,
  ].filter(Boolean).join(' · ');
  host.append(d);
}

function driverCharts(drvHost, perHost, months) {
  if (!months.length) { empty(drvHost, 'No month in the record.'); empty(perHost, 'No month in the record.'); return; }
  const rows = months.map((m) => ({ m: MONTH(m.m), drivers: m.drivers_known ? +m.drivers : null,
    per: m.drivers_known && m.drivers ? +(m.trips / m.drivers).toFixed(1) : null, none: m.no_data || !m.drivers_known, part: !!m.partial_month }));
  const same = { x: 'm', color: '--ink', gapKey: 'none', gapLabel: 'no booking that names a driver is held', bucketNoun: 'months', inProgress: false,
    hatchIf: (r) => r.part, hatchNote: 'only part of this month is in the record' };
  gapBars(drvHost, rows, { ...same, y: 'drivers', label: 'drivers', valueFmt: (v) => fmt(v) });
  gapBars(perHost, rows, { ...same, y: 'per', label: 'bookings per driver', valueFmt: (v) => fmt(v) });
}

/* ── then and now ──────────────────────────────────────────────────────────
   The first third of the comparable months against the last. "Comparable"
   starts after the last month a channel's data began in: an average that
   mixes three Bolt-only months with four-channel months measures the
   collector. Whole months only. */
export function thirds(months, breaks) {
  const from = breaks.filter((b) => b.comparable === 'no').map((b) => b.to).sort().pop() || '';
  const use = months.filter((m) => !m.no_data && m.drivers_known && m.trips > 0 && !m.partial_month && m.m >= from);
  const k = Math.floor(use.length / 3);
  return use.length >= 6 ? { first: use.slice(0, k), last: use.slice(-k), from } : { first: [], last: [], from, have: use.length };
}
function thenAndNow(p, months, breaks) {
  const { first, last, from, have } = thirds(months, breaks);
  if (!first.length) {
    empty(p.body, `Needs six whole months on the same channels; the record holds ${fmt(have || 0)}${from ? ` since ${MONTH(from)}` : ''}.`);
    return;
  }
  const mean = (list, f) => { const v = list.map(f).filter((x) => x != null && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const range = (l) => `${MONTH(l[0].m)} \u2013 ${MONTH(l[l.length - 1].m)}`;
  const line = (k, f, d = 0) => { const a = mean(first, f), b = mean(last, f); return { k, a, b, d, move: a ? Math.round(((b - a) / a) * 100) : null }; };
  const L = [line('Bookings a month', (m) => m.trips), line('Drivers working', (m) => m.drivers), line('Cars with a booking', (m) => m.earning_vehicles),
    line('Bookings per driver', (m) => (m.drivers ? m.trips / m.drivers : null))];
  p.body.append(tableFrom(L, [
    { label: 'On an average month', key: 'k' },
    { label: range(first), key: 'a', num: true, render: (r) => (r.a == null ? DASH : fmt(r.a, r.d)) },
    { label: range(last), key: 'b', num: true, render: (r) => (r.b == null ? DASH : fmt(r.b, r.d)) },
    { label: 'Change', key: 'move', num: true, render: (r) => (r.move == null ? DASH : esc(signed(r.move, { unit: '%' }))) },
  ], { compact: true }));
  const [T, Dr, , P] = L.map((r) => r.move);
  const word = (v) => (v > 0 ? `rose ${v}%` : v < 0 ? `fell ${Math.abs(v)}%` : 'did not move');
  if (T != null && Dr != null && P != null) p.body.append(cap(`Bookings ${word(T)}. Drivers working ${word(Dr)}, and bookings per driver ${word(P)}.`));
  if (from) p.body.append(cap(`Counted from ${MONTH(from)}: before it the record holds fewer channels, so the months are not comparable.`));
}

/* ── coming up: the web search's findings (EVW) ────────────────────────────
   Three states, each said: the search has never run; its last try failed,
   with the run's own reason; it ran and found nothing. */
function comingUp(host, w) {
  if (!w || typeof w !== 'object' || !Array.isArray(w.events)) {
    empty(host, 'The web search findings could not be read from the server, so whether a search ran is not known here.');
    return;
  }
  const tier = w.tier || null, evs = w.events, on = w.running || [];
  const Cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
  const reason = tier?.status === 'error' ? Cap(tier.error || 'the last attempt recorded no reason') : null;
  const at = tier?.finished_at ? dtStr(tier.finished_at) : null;
  if (!evs.length && !on.length) {
    empty(host, !tier
      ? 'The web search has not run yet: it runs once a day with the events collection, and no run is on record.'
      : reason
        ? `The latest web search gave no leads. ${reason}.${at ? ` Last attempt ${at}.` : ''}`
        : `The search${at ? ` on ${at}` : ''} found no public event in Dubai between ${dayStr(tier.window_start)} and ${dayStr(tier.window_end)} that it expects to move ride demand.`);
    return;
  }
  if (reason) {
    host.append(note(`${reason}. The latest attempt${at ? ` (${at})` : ''} added nothing: what follows is from earlier searches.`, 'warn'));
  }
  if (evs.length) {
    foldRows(host, tableFrom(evs, [
      { label: 'When', key: 'starts_on', render: (r) => `<span style="white-space:nowrap">${esc(when(r))}</span>` },
      { label: 'Event', key: 'title', render: (r) => `${esc(r.title || DASH)}${sourceLink(r)}` },
      { label: 'Where', key: 'venue', absent: 'no finding names a place', render: (r) => esc([r.venue, r.area].filter(Boolean).join(', ')) || off('the search gave no place', 'not given') },
      { label: 'Kind', key: 'category', render: (r) => esc(CATEGORY[r.category] || r.category || DASH) },
      { label: 'Likely effect', key: 'expected_effect', render: effect },
      { label: 'Crowd expected', key: 'expected_attendance', num: true, absent: 'no source states a crowd',
        render: (r) => (r.expected_attendance != null ? fmt(r.expected_attendance) : off('no source states one', 'not stated')) },
      { label: 'Last found', key: 'found_on', render: (r) => (r.found_on ? D(r.found_on) : DASH) },
    ], { compact: true, cards: true, cardLead: 'title' }), { shown: 10, total: evs.length, noun: 'event', key: 'causes-web' });
    if (+w.total > evs.length) host.append(cap(`The first ${fmt(evs.length)} of ${fmt(w.total)} events, soonest first.`));
  } else host.append(cap('No event that has still to start was found.'));
  /* What is on already is not "coming up". It is one line, with what is known
     of its end. */
  if (on.length) {
    const p = el('p', 'cap');
    p.innerHTML = `<b>On already:</b> ${on.map((e) => `${esc(e.title)} (${e.end_open ? `still on ${esc(D(e.ends_on))}` : `until ${esc(D(e.ends_on))}`})${sourceLink(e)}`).join('; ')}.`;
    host.append(keep(p));
  }
  host.append(cap('Found by a web search once a day and read by a model. It is a lead, not a measurement: check the source before planning on it.'));
}

/* ── what was on, over the record ──────────────────────────────────────── */
function wasOn(host, all, rows) {
  if (!all) { empty(host, 'The events did not load.'); return; }
  /* What has started by today. The record's last month is asked for whole, so
     on 25 December the list opened with the fireworks of the 31st. */
  const today = dubaiDay(new Date()), events = all.filter((e) => day10(e.starts_on) <= today);
  /* Only changes that are about the business: "Dec holds 25 of its 31 days"
     is not something an event can have moved. */
  const breaks = rows.filter((r) => !r.not);
  if (!events.length) { empty(host, 'No event is held for the months of this record.'); return; }
  const touches = (e) => breaks.filter((b) => day10(e.starts_on) <= lastDay(b.to) && (day10(e.ends_on) || day10(e.starts_on)) >= `${b.from}-01`);
  foldRows(host, tableFrom(events, [
    { label: 'When', key: 'starts_on', render: (r) => `<span style="white-space:nowrap">${esc(when(r))}</span>` },
    { label: 'Event', key: 'title', render: (r) => `${esc(r.title || DASH)}${sourceLink(r)}` },
    { label: 'Kind', key: 'category', render: (r) => esc(CATEGORY[r.category] || r.category || DASH) },
    { label: 'Likely effect', key: 'expected_effect', render: effect },
    { label: 'Same months as a sharp change', key: '_o', render: (r) => touches(r).slice(0, 2).map((b) => `${esc(pair(b.from, b.to))} <span class="dim">${esc(signed(b.change_pct, { unit: '%' }))}</span>`).join('<br>')
      || off('no change of more than 30% falls in the months of this event', 'none') },
    { label: 'Detail', key: 'summary', absent: 'no detail is held for these', render: (r) => esc(r.summary || '') || DASH },
    { label: 'From', key: 'source', render: (r) => `<span class="dim">${esc(FROM_WHERE[r.source] || r.source || '')}</span>` },
  ], { compact: true, cards: true, cardLead: 'title' }), { shown: 10, total: events.length, noun: 'event', key: 'causes-events' });
  host.append(cap('One row an event, however often the search found it. A headline is listed only when it is in English and names Dubai or the UAE.'));
}

/* ── one channel at a time, and the tracker, both shut ─────────────────── */
function channelTables(host, stored) {
  if (!stored) { empty(host, 'The changes by channel did not load.'); return; }
  if (!stored.length) { empty(host, 'The changes by channel are worked out after each collection, and none is on record yet.'); return; }
  const m7 = (v) => String(v || '').slice(0, 7);
  const list = [...stored].map((b) => ({ ...b, from: m7(b.period_from), to: m7(b.period_to) }))
    .sort((a, b) => b.to.localeCompare(a.to) || Math.abs(b.value_to - b.value_from) - Math.abs(a.value_to - a.value_from));
  const step = (a, b) => (a == null || b == null ? off('no driver is named on one side') : `${fmt(a)} ${ARROW} ${fmt(b)}`);
  const of = (v) => (v == null ? off('no driver is named on one side') : esc(signed(Math.round(v * 100), { unit: '%' })));
  const base = [
    { label: 'Months', key: 'to', render: (r) => `<span style="white-space:nowrap">${esc(pair(r.from, r.to))}</span>` },
    { label: 'Channel', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) },
    { label: 'Change', key: 'change_pct', num: true, render: (r) => of(r.change_pct) }];
  const fold = (title, rows, cols, words) => {
    if (!rows.length) return;
    const f = el('details', 'fold');
    f.append(el('summary', null, esc(title)), tableFrom(rows, cols, { compact: true }), cap(words));
    host.append(f);
  };
  const book = list.filter((b) => b.platform !== 'fms'), gps = list.filter((b) => b.platform === 'fms');
  fold(`Bookings: ${countOf(book.length, 'change')} on one channel`, book, [...base,
    { label: 'Bookings', key: 'value_to', num: true, render: (r) => step(r.value_from, r.value_to) },
    { label: 'Drivers working', key: 'drivers_to', num: true, render: (r) => step(r.drivers_from, r.drivers_to) },
    { label: 'Change in bookings per driver', key: 'productivity_change_pct', num: true, render: (r) => of(r.productivity_change_pct) },
  ], 'A driver who works on two channels is counted once on each here, and once in the table at the top.');
  fold(`GPS tracker journeys: ${countOf(gps.length, 'change')}`, gps, [...base,
    { label: 'Journeys', key: 'value_to', num: true, render: (r) => step(r.value_from, r.value_to) },
  ], 'Journeys are not bookings, and the tracker names no driver, so these changes cannot be split.');
}

function causesAbsence(root, { months, breaks, rows }) {
  const seen = months.filter((m) => !m.no_data), named = seen.filter((m) => m.drivers_known).length;
  const gone = months.filter((m) => m.no_data || m.outside_booking_record);
  const data = rows.filter((r) => r.not);
  const NONE = 'No month is in the record yet.';
  const absHost = el('div'); root.append(absHost);
  absenceBand(absHost, [
    { label: 'What caused a change', fig: null, none: 'Not measured', why: 'No feed says why. An event beside a change is a candidate, not proof.' },
    { label: 'Months with no booking held', hl: !!gone.length, fig: `${fmt(gone.length)} of ${fmt(months.length)}`,
      why: gone.length ? `${andList(gone.slice(0, 4).map((m) => MONTH(m.m)))}${gone.length > 4 ? ' and more' : ''}. Not quiet months: we hold nothing.` : months.length ? 'Every month of the record holds bookings.' : NONE },
    { label: 'Changes that are only about the data', fig: `${fmt(data.length)} of ${fmt(breaks.length)}`,
      why: data.length ? 'A month we hold in part, or the month a channel\u2019s data starts. Left out of the first line.' : breaks.length ? 'None of the changes touches the start or end of a channel\u2019s data.' : 'No change of more than 30% is on record.' },
    { label: 'Months that name their drivers', fig: `${fmt(named)} of ${fmt(seen.length)}`,
      why: !seen.length ? NONE : named === seen.length ? 'Every month can be split into drivers and work per driver.' : 'The others hold tracker journeys only, and those name no driver.' },
  ]);
  pageFoot({ colophon: ['Whole history', countOf(months.length, 'month'), countOf(seen.reduce((a, m) => a + (+m.trips || 0), 0), 'booking')] }, root);
}
