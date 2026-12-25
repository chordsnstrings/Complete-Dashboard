/* The corporate / hotel channel — five pages, not one panel.
   ──────────────────────────────────────────────────────────────────────────
   This channel is the richest source in the fleet and was the least read. It
   is the only one that reports, per booking: what the ride COST as well as what
   it sold for, which property booked it, which guest travelled, which room they
   were in, whether an authorisation was attached, whether an hourly charter ran
   over, and — uniquely — where the driver set off FROM, which is the only place
   in the whole dataset that the unpaid approach leg is measurable.

     #corporate              overview   — the channel in one screen
     #corporate/properties   properties — who books, and what they are worth
     #corporate/guests       guests     — repeat business
     #corporate/leakage      leakage    — every booking that cost money and should not
     #corporate/approach     approach   — the unpaid kilometres, cut five ways
     #property/<id>          one property

   Each page is an address. Nothing here opens in a modal, because the useful
   thing to do with "the eleven bookings that were given away last month" is to
   send somebody the link. */

import { donut, hbars, areaChart, empty, fmt } from './charts.js';
import { el, esc, panel, loading, tableFrom, kpiRow, tabBar, note, entity,
  dayStr, dateStr, money, pct, tripTime, countOf, plural, noneChosen, verdict, glance, secHead, absenceBand, pageFoot, notRepeated, andList } from './ui.js';
import { landsCell, methodCols, methodFoot, ageingTable, formLink, formLine, onlyWords } from './money_parts.js';
import { q, qAll, href, state, currentGen, alive, windowLabel } from './data.js';
/* In pagemeta.js: the header names the tab before this module has loaded. */
import { PROPERTY_TABS } from './pagemeta.js';

/* Why a whole column is empty, in the words the page prints under it. Shared
   so that the four tables carrying a Cost or a Room say the same thing — four
   wordings for one absence read as four separate problems. */
const COST = 'no booking in this group carries a cost — the hotel channel reports one on the '
  + 'bookings it prices, and a complimentary ride is priced at nothing by definition';
const ROOM = 'no booking in this group names a room — the hotel channel writes an empty string '
  + 'into roomNumber more often than a number, and a blank is not a room';

/* Measured on production, 2026-12-25: no hotel booking since July carries the
   hotel (`partner_id` empty on all of them; the feed's `hotel` field went, and
   `hotelOperator`, the person who took the booking, is what it sends). The
   column stood there as 300 dashes and said nothing. */
const HOTEL_NAME = 'the hotel portal stopped sending the hotel\u2019s name in July 2026';

export const CORP_TABS = [
  { id: 'overview', label: 'Overview', ic: '◱' },
  { id: 'properties', label: 'Hotels', ic: '❑' },
  { id: 'guests', label: 'Passengers', ic: '◧' },
  { id: 'leakage', label: 'Revenue leakage', ic: '⚠' },
  { id: 'approach', label: 'Empty km', ic: '◍' },
];

const grid = (cls = 'grid') => el('div', cls);
const add = (host, title, cap, render) => {
  const { panel: p, body } = panel(title, cap);
  host.append(p); loading(body);
  Promise.resolve(render(body)).catch((e) => { body.innerHTML = ''; body.append(note(`Could not load: ${e.message}`)); });
  return body;
};

export async function renderCorporate(root, tab = 'overview') {
  root.innerHTML = '';
  const to = (id) => href('corporate', id === 'overview' ? null : id);
  let bar = tabBar(CORP_TABS, tab, to);
  root.append(bar);
  /* No booking names a hotel: the Hotels tab would open on one unnamed row, so
     it is offered only to a reader already on it. */
  q('/api/corporate/properties').then((props) => {
    if (tab === 'properties' || !allUnnamed(props) || !bar.isConnected) return;
    const next = tabBar(CORP_TABS.filter((t) => t.id !== 'properties'), tab, to);
    bar.replaceWith(next); bar = next;
  }).catch(() => {});
  const host = el('div', 'stack chat-gutter'); root.append(host);
  const page = { overview: corpOverview, properties: corpProperties,
    guests: corpGuests, leakage: corpLeakage, approach: corpApproach }[tab] || corpOverview;
  await page(host);
}

/* ── properties ───────────────────────────────────────────────────────── */
async function corpProperties(host) {
  loading(host);
  const rows = await q('/api/corporate/properties');
  host.innerHTML = '';
  if (!rows.length) return empty(host, 'No property booked in this window');
  const totalB = rows.reduce((a, r) => a + r.bookings, 0);
  const totalR = rows.reduce((a, r) => a + (+r.revenue || 0), 0);
  /* The widest table on the page began with no heading of any kind. */
  const pp = panel(`Every hotel that books: ${countOf(rows.length, 'hotel')}`,
    `${countOf(totalB, 'booking')}, Gross Revenue ${money(totalR)}. The largest is first.`);
  host.append(pp.panel);
  pp.body.append(tableFrom(rows, [
    { label: 'Hotel', key: 'name', render: (r) => (r.partner_id == null
      ? `<span class="ent-off" title="no booking names its hotel">${esc(r.name)}</span>`
      : entity('property', r.partner_id, r.name)) },
    { label: 'Bookings', key: 'bookings', num: true, render: (r) => `${fmt(r.bookings)} <small class="dim">${pct((r.bookings / totalB) * 100, 1)}</small>` },
    { label: 'Gross Revenue', key: 'revenue', num: true, render: (r) => money(r.revenue) },
    /* Revenue divided by Bookings does not give Avg fare, because avg fare is
       over the bookings that CARRY a fare — 766 booked, 755 priced. Without
       the divisor on screen the column looked like an arithmetic error. */
    { label: 'With a fare', key: 'priced', num: true,
      render: (r) => (r.priced == null ? '—'
        : `${fmt(r.priced)}${r.priced < r.bookings
          ? ` <small class="dim">of ${fmt(r.bookings)}</small>` : ''}`) },
    { label: 'Avg fare', key: 'avg_fare', num: true, render: (r) => money(r.avg_fare, 'AED', 2) },
    ...(rows.some((r) => r.cost != null && r.cost !== r.revenue) ? [
      { label: 'Cost', key: 'cost', num: true, absent: COST, render: (r) => money(r.cost) },
      { label: 'Gross Profit', key: 'm', num: true, render: (r) => { const f = r.costed_revenue ?? r.revenue; return (f != null && r.cost != null
        ? `${money(f - r.cost)} <small class="dim">${pct(((f - r.cost) / f) * 100, 0)}</small>` : '—'); } },
    ] : []),
    { label: 'AED/km', key: 'revenue_per_km', num: true, render: (r) => money(r.revenue_per_km, 'AED', 2) },
    { label: 'Guests', key: 'guests', num: true },
    { label: 'Bookings/guest', key: 'bookings_per_guest', num: true, render: (r) => fmt(r.bookings_per_guest, 2) },
    { label: 'Empty km to pickup, average', key: 'avg_deadhead_km', num: true, render: (r) => (r.avg_deadhead_km == null ? '—' : `${fmt(r.avg_deadhead_km, 2)} km`) },
    { label: 'Booked in advance', key: 'scheduled_pct', num: true, render: (r) => pct(r.scheduled_pct, 0) },
    { label: 'Hourly', key: 'hourly', num: true },
    { label: 'Complimentary', key: 'foc', num: true },
    { label: 'Last booking', key: 'last_at', render: (r) => dateStr(r.last_at) },
    /* Plan §4 corporate/properties: "Hotel row marker" — every row is the
       hotel channel's, so every row carries its mark under the contract. */
  ], { sortable: true, sortId: 'props', defaultSort: { key: 'revenue', dir: 'desc' }, rowMark: () => 'hotel' }));
  pp.body.append(el('p', 'cap',
    'The average fare is over the bookings that have a fare. AED/km is over the distance of every booking.'));
  /* The reason on an unnamed row is a title under the contract, and a title
     is read by a pointer, not by a phone — so it is also said. */
  const nameless = rows.filter((r) => r.partner_id == null);
  if (nameless.length) {
    pp.body.append(el('p', 'cap', esc(`${andList(nameless.map((r) => r.name))}: no booking names its hotel, `
      + `so ${nameless.length === 1 ? 'this row has' : 'these rows have'} no page to open.`)));
  }
  host.append(note(rows.some((r) => r.cost != null && r.cost !== r.revenue)
    ? 'Gross Profit is taken over the bookings with a real cost.'
    : 'No Gross Profit column: the hotel system files the price of the ride as its cost. Some rows are not '
      + 'hotels: the booking system also names office transport and self-managed rides here.'));
}

/* ── passengers ───────────────────────────────────────────────────────── */
async function corpGuests(host) {
  loading(host);
  const g = await q('/api/corporate/guests');
  host.innerHTML = '';

  if (g.id_is_per_booking) {
    // The honest version of this page. A repeat rate of 0% here would be a
    // statement about the identifier, and displaying it as a KPI would be a
    // statement about the customers — which is not the same thing and is not
    // supported by anything in this data.
    host.append(kpiRow([
      { label: 'Passenger records', value: fmt(g.total_guests), sub: `across ${fmt(g.total_bookings)} bookings` },
      { label: 'Bookings with a room number', value: fmt(g.bookings_with_room),
        sub: g.total_bookings ? pct((g.bookings_with_room / g.total_bookings) * 100, 1) + ' of bookings' : null },
      /* With the denominator. "21 rooms seen more than once" is a different
         claim depending on whether the channel has ever named 25 rooms or
         2,500, and distinct_rooms has been in this payload all along. */
      { label: 'Rooms seen more than once', value: g.distinct_rooms
        ? `${fmt(g.repeat_rooms ?? g.rooms.length)} of ${fmt(g.distinct_rooms)}`
        : fmt(g.repeat_rooms ?? g.rooms.length),
        sub: [g.repeat_bookings ? `${fmt(g.repeat_bookings)} bookings between them` : null,
          g.distinct_rooms ? `${fmt(g.distinct_rooms)} distinct rooms named in this window` : null]
          .filter(Boolean).join(' · ') || null,
        tone: (g.repeat_rooms ?? g.rooms.length) ? 'good' : null },
      /* A tile reading "not measurable" with nothing beside it is a tile that
         looks broken. The reason is one line down in `g.caveat` and belongs
         here: this channel issues a NEW passenger id per booking, so two rides
         by the same person are two strangers and no repeat rate can be
         computed from them at all. */
      { label: 'Repeat travel', value: 'not measurable', tone: 'warn',
        sub: `this channel issues a new passenger id per booking — ${fmt(g.total_guests)} ids `
          + `across ${fmt(g.total_bookings)} rides, so the same person twice is two strangers` },
    ]));
    host.append(note(g.caveat));
    if (g.rooms.length) {
      const { panel: p, body } = panel('Rooms that travelled more than once',
        'The only thing on this channel that recurs. A room is not a person — a returning guest and two '
        + 'different guests in the same room look identical here — but a room booking cars repeatedly is '
        + 'still worth knowing about.');
      if (g.rooms_truncated) {
        body.append(note(`Showing the ${fmt(g.rooms.length)} busiest of ${fmt(g.repeat_rooms)} rooms `
          + 'that travelled more than once. The tile above counts all of them.'));
      }
      body.append(tableFrom(g.rooms, [
        { label: 'Room', key: 'room_no', absent: ROOM },
        { label: 'Hotel', key: 'property', absent: HOTEL_NAME,
          render: (r) => entity('property', r.partner_id, r.property)
            + (r.properties > 1 ? ` <span class="dim">+${r.properties - 1} more</span>` : '') },
        { label: 'Bookings', key: 'bookings', num: true },
        { label: 'Revenue', key: 'revenue', num: true, render: (r) => money(r.revenue) },
        { label: 'First', key: 'first_at', render: (r) => dateStr(r.first_at) },
        { label: 'Last', key: 'last_at', render: (r) => dateStr(r.last_at) },
      ], { sortable: true, sortId: 'rooms', defaultSort: { key: 'bookings', dir: 'desc' } }));
      host.append(p);
    }
    const { panel: p2, body: b2 } = panel('Every passenger record',
      'One row per booking, because that is what this channel issues.');
    b2.append(tableFrom(g.guests, GUEST_COLS,
      { sortable: true, sortId: 'guests', defaultSort: { key: 'bookings', dir: 'desc' },
        capped: g.total_guests > g.guests.length ? `all ${fmt(g.total_guests)} records` : null }));
    if (g.total_guests > g.guests.length) {
      b2.append(el('p', 'cap',
        `Showing ${fmt(g.guests.length)} of ${countOf(g.total_guests, 'passenger record')}, busiest first. `
        + 'The tiles above are over all of them.'));
    }
    const pn2 = purposeNote(g.guests);
    if (pn2) b2.append(pn2);
    host.append(p2);
    return;
  }

  host.append(kpiRow([
    { label: 'Guests', value: fmt(g.total_guests), sub: `across ${fmt(g.total_bookings)} bookings` },
    { label: 'Booked more than once', value: fmt(g.repeat_guests), sub: pct(g.repeat_rate_pct, 1) + ' of guests' },
    { label: 'Bookings from repeat guests', value: pct(g.bookings_from_repeat_pct, 1),
      tone: g.bookings_from_repeat_pct > 40 ? 'good' : null },
    { label: 'Bookings per guest', value: g.total_guests ? fmt(g.total_bookings / g.total_guests, 2) : '—',
      sub: g.total_guests ? `${fmt(g.total_bookings)} rides across ${fmt(g.total_guests)} guests` : null },
  ]));
  host.append(note('A short window understates repeat business by construction: a guest who books once a '
    + 'quarter looks like a stranger inside a 30-day range. Widen the range above to see the real pattern.'));
  if (!g.guests.length) return empty(host, 'No passenger identified in this window');
  host.append(tableFrom(g.guests, GUEST_COLS,
    { sortable: true, sortId: 'guests2', defaultSort: { key: 'bookings', dir: 'desc' },
      capped: g.total_guests > g.guests.length ? `all ${fmt(g.total_guests)} guests` : null }));
  if (g.total_guests > g.guests.length) {
    host.append(el('p', 'cap',
      `Showing ${fmt(g.guests.length)} of ${countOf(g.total_guests, 'guest')}, busiest first.`));
  }
  const pn = purposeNote(g.guests);
  if (pn) host.append(pn);
}

/* Why most of the Purpose column is blank, counted and attributed.
   ─────────────────────────────────────────────────────────────────────────
   bin/render-audit.mjs: "Purpose is empty in 24 of 27 rows". A purpose is free
   text somebody types when they raise the booking, and only one of the sources
   on this list has anywhere to type it — the hotel channel's booking form
   carries no such field. So the blanks are not entries somebody failed to
   make, they are the channel the ride came through.

   Which sources those are is read from the rows rather than named here: a
   hard-coded "the hotels record none" would be wrong the day one of them adds
   the field, and would go on reading correctly for months first.

   `absent` cannot prune the column, for the usual reason — some rows do carry
   a purpose — so the explanation goes under the table, once. */
/* Under the contract (plan §4 corporate/guests): when no row names its
   property the sentence had no subject — "Purpose is empty on 250 of these
   300 rows. are the only booking sources that record one" — and its reason
   (the channel the ride came through) was unsupported. It then says so. */
const purposeNote = (rows) => {
  const named = (rows || []).filter((r) => (r.purpose || '').trim());
  if (!named.length || named.length === rows.length) return null;
  if (!named.some((r) => r.property)) {
    return el('p', 'cap', `Purpose is empty on ${fmt(rows.length - named.length)} of these `
      + `${countOf(rows.length, 'row')}. No row here names its property, so which booking sources record a `
      + 'purpose cannot be said from these rows.');
  }
  const records = [...new Set(named.map((r) => r.property).filter(Boolean))];
  const silent = [...new Set(rows.filter((r) => !(r.purpose || '').trim())
    .map((r) => r.property).filter(Boolean))].filter((x) => !records.includes(x));
  const list = (xs) => (xs.length > 3
    ? `${xs.slice(0, 3).map((x) => esc(x)).join(', ')} and ${xs.length - 3} more`
    : xs.map((x) => esc(x)).join(xs.length === 2 ? ' and ' : ', '));
  return el('p', 'cap',
    `Purpose is empty on ${fmt(rows.length - named.length)} of these ${countOf(rows.length, 'row')}. `
    + `${list(records)} ${records.length === 1 ? 'is the only booking source that records one'
      : 'are the only booking sources that record one'}`
    + (silent.length ? `; ${list(silent)} publish no purpose with a booking at all` : '')
    + ', so a blank here is the channel the ride came through rather than an entry somebody failed '
    + 'to make.');
};

const GUEST_COLS = [
  { label: 'Record', key: 'guest_id', render: (r) => `<code>${esc(String(r.guest_id).slice(-8))}</code>` },
  { label: 'Hotel', key: 'property', absent: HOTEL_NAME, render: (r) => entity('property', r.partner_id, r.property) },
  { label: 'Room', key: 'room_no', absent: ROOM },
  { label: 'Bookings', key: 'bookings', num: true },
  { label: 'Revenue', key: 'revenue', num: true, render: (r) => money(r.revenue) },
  { label: 'Km', key: 'km', num: true, render: (r) => fmt(r.km) },
  { label: 'When', key: 'first_at', render: (r) => dayStr(r.first_at) },
  { label: 'Purpose', key: 'purpose', render: (r) => esc((r.purpose || '').replace(/\s+/g, ' ').slice(0, 40) || '—') },
];

/* ── leakage ──────────────────────────────────────────────────────────── */
async function corpLeakage(host, kind = state.sub) {
  loading(host);
  const [l, s0] = await Promise.all([q('/api/corporate/leakage', kind ? { kind } : {}),
    q('/api/corporate/summary').catch(() => null)]);
  host.innerHTML = '';
  const strip = el('div', 'leaks ak-rank');
  /* Under the contract: the authorisation check with no booking in scope is
     not a measured nought (plan §4 corporate/leakage) — 1 of 6 properties
     requires approval and no booking was at it. It reads "nothing in scope",
     as an outline, with the reason on it. */
  const noScope = (k) => k.kind === 'unauthorized' && !k.disabled && s0?.approval_required_bookings === 0;
  /* And the counters are a RANKED check list under the contract (plan §4):
     the largest first, a measured nought after every count, and a check
     that cannot fire or had nothing in scope last — each still the address
     of its bookings. The old skin keeps the server's order. */
  const rank = (k) => (k.disabled || noScope(k) ? -1 : +k.n || 0);
  const kinds = [...l.kinds].sort((a, b) => rank(b) - rank(a));
  kinds.forEach((k) => {
    // A category that CANNOT fire is not the same as one that found nothing,
    // and must not read as a clean bill of health.
    const a = el(k.disabled ? 'div' : 'a', `leak${k.kind === kind ? ' on' : ''}${k.n ? '' : ' zero'}${k.disabled ? ' off' : ''}${noScope(k) ? ' leak-noscope' : ''}`);
    if (!k.disabled) a.href = href('corporate', 'leakage', k.kind === kind ? null : k.kind);
    a.innerHTML = `<b class="num">${k.disabled ? 'n/a' : noScope(k) ? 'none in scope' : fmt(k.n)}</b><span>${esc(k.label)}</span>`;
    if (k.disabled) a.title = k.disabled;
    if (noScope(k)) {
      a.title = `${fmt(l.summary.properties_requiring_approval)} of ${fmt(l.summary.properties)} properties require an `
        + 'authorisation and no booking in this window was at one — this check had nothing to look at.';
    }
    strip.append(a);
  });
  host.append(strip);
  const ns = l.kinds.find(noScope);
  if (ns) {
    host.append(el('p', 'cap leak-why', esc(`${ns.label}: nothing in scope, not a measured nought — `
      + `${fmt(l.summary.properties_requiring_approval)} of ${fmt(l.summary.properties)} properties require an authorisation `
      + 'and no booking in this window was at one.')));
  }
  const off = l.kinds.filter((k) => k.disabled);
  if (off.length) off.forEach((k) => host.append(note(`${k.label}: ${k.disabled}`)));

  const sum = l.summary;
  host.append(kpiRow([
    { label: 'Bookings in window', value: fmt(sum.total) },
    /* What a free ride would have been charged is on the booking; what it cost
       to run is not. The first is money, so it is the figure; the distance and
       the hours are what the second can be judged by. */
    { label: 'Complimentary rides, not charged', value: money(sum.foc_fare),
      sub: [sum.foc_km != null ? `${fmt(sum.foc_km, 1)} km` : null, sum.foc_hours ? `${fmt(sum.foc_hours, 1)} driver hours` : null].filter(Boolean).join(', ') || 'no distance or time on record',
      tone: sum.foc_fare ? 'warn' : null },
    { label: 'Value of hourly overruns', value: money(sum.overrun_value),
      sub: 'billed or not is not on record' },
    { label: 'Km to reach shorter rides', value: sum.wasted_km == null ? '—' : `${fmt(sum.wasted_km, 1)} km` },
    { label: 'Hotels that need an approval', value: `${fmt(sum.properties_requiring_approval)} of ${fmt(sum.properties)}`,
      sub: 'a missing approval counts only there' },
  ]));

  if (!kind) {
    host.append(note('Choose one above to see its bookings, each with its driver and car.'));
    return;
  }
  const meta = l.kinds.find((k) => k.kind === kind);
  const { panel: p, body } = panel(meta?.label || kind, meta?.why || null);
  host.append(p);
  if (!l.rows.length) { empty(body, 'Nothing in this category for this window'); return; }
  body.append(tableFrom(l.rows, [
    { label: 'When', key: 'requested_at', render: (r) => tripTime(r.plate, r.requested_at) },
    { label: 'Hotel', key: 'property', absent: HOTEL_NAME, render: (r) => entity('property', r.partner_id, r.property) },
    { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
    { label: 'Vehicle', key: 'plate', render: (r) => entity('vehicle', r.plate, r.plate) },
    { label: 'Type', key: 'product', render: (r) => esc(String(r.product || '—').replace(/_/g, ' ')) },
    { label: 'Paid by', key: 'payment_type', render: (r) => esc(r.payment_type || '—') },
    { label: 'Fare', key: 'price', num: true,
      absent: 'no booking in this group reports a fare — the hotel channel prices the bookings it '
        + 'charges a property for, and a complimentary ride is not one of them',
      render: (r) => money(r.price) },
    { label: 'Cost', key: 'cost', num: true, absent: COST, render: (r) => money(r.cost) },
    { label: 'Km', key: 'distance_km', num: true, render: (r) => fmt(r.distance_km, 1) },
    { label: 'Empty km to pickup', key: 'deadhead_km', num: true, render: (r) => (r.deadhead_km == null ? '—' : `${fmt(r.deadhead_km, 1)} km`) },
    { label: 'Room', key: 'room_no', absent: ROOM },
    /* A green "yes" for a stub nobody has approved. has_authorization was
       object existence, so every one of the 225 Office bookings — raised for
       approval, approver null, never answered — painted `tag ok` on the leakage
       table. It reads GRANTED now, and the two ways of not being
       granted are told apart rather than collapsed into one word: a booking
       with an authorisation on file shows the provider's own status, so a
       rejected approval is never labelled pending. */
    { label: 'Approved', key: 'has_authorization',
      render: (r) => (r.has_authorization
        ? '<span class="tag ok">yes</span>'
        : r.authorization_pending
          ? `<span class="tag warn">${esc(r.authorization_status || 'raised, not granted')}</span>`
          : '<span class="tag bad">none on file</span>') },
  ], { sortable: true, sortId: `leak-${kind}`, defaultSort: { key: 'requested_at', dir: 'desc' } }));
}

/* ── approach legs ────────────────────────────────────────────────────── */
const APPROACH_BY = [
  { id: 'property', label: 'By hotel' }, { id: 'daypart', label: 'By time of day' },
  { id: 'driver', label: 'By driver' }, { id: 'type', label: 'By booking type' },
  { id: 'zone', label: 'By zone' },
];
async function corpApproach(host) {
  const by = APPROACH_BY.some((b) => b.id === state.sub) ? state.sub : 'property';
  host.append(tabBar(APPROACH_BY, by, (id) => href('corporate', 'approach', id)));
  const body = el('div', 'stack'); host.append(body); loading(body);
  const [rows, strandRes] = await Promise.all([
    q('/api/corporate/approach', { by }),
    q('/api/corporate/stranding').catch(() => []),
  ]);
  // {rows, total, shown, truncated} when the endpoint says so; a bare array before.
  const stranding = strandRes.rows || strandRes;
  body.innerHTML = '';
  if (!rows.length) return empty(body, 'No booking in this range records where the driver set off from');

  /* This page reported the approach leg alone and called it deadhead. That is
     half the empty running, and the forgivable half — sending a car to collect
     somebody is the cost of doing the job. The expensive half is where the
     driver is LEFT, and the hotel API has been reporting it all along. */
  const anyReturn = rows.some((r) => r.measured_return > 0);
  const tot = rows.reduce((a, r) => ({
    approach: a.approach + (+r.deadhead_km || 0),
    ret: a.ret + (+r.return_km || 0),
    both: a.both + (+r.both_km || 0),
    bothN: a.bothN + (r.measured_both || 0),
    stranded: a.stranded + (r.stranded_15km || 0),
  }), { approach: 0, ret: 0, both: 0, bothN: 0, stranded: 0 });

  body.append(kpiRow([
    { label: 'Empty km to pickup', value: `${fmt(tot.approach, 1)} km`,
      sub: 'driver to pickup, unpaid' },
    { label: 'Empty km after drop-off',
      value: anyReturn ? `${fmt(tot.ret, 1)} km` : '—',
      sub: anyReturn ? 'after the guest got out, unpaid' : 'the hotel system reports no end position',
      tone: tot.ret > tot.approach ? 'critical' : tot.ret > 0 ? 'warn' : null },
    { label: 'Both, where both were measured',
      value: tot.bothN ? `${fmt(tot.both, 1)} km` : '—',
      sub: tot.bothN ? `over ${fmt(tot.bothN)} bookings that report both ends` : 'nothing reports both' },
    { label: 'More than 15 km empty after the drop', value: fmt(tot.stranded),
      sub: 'bookings', tone: tot.stranded ? 'warn' : null },
  ]));
  if (anyReturn && tot.ret > tot.approach) {
    body.append(note(`More empty km after the drop than before the pickup: ${fmt(tot.ret, 1)} km against ${fmt(tot.approach, 1)} km.`));
  }

  /* Titled for what it draws. "Unpaid kilometres, both directions" sat over a
     chart of one leg, corrected by a caption underneath — a heading that has
     to be walked back by the sentence below it is a heading that is wrong. */
  const { panel: p, body: chart } = panel(`Empty km to pickup, ${APPROACH_BY.find((b) => b.id === by).label.toLowerCase()}`,
    'Driver to pickup only. Empty km after the drop are in the table below.');
  hbars(chart, rows.slice(0, 15).map((r) => ({ label: by === 'daypart' ? withHours(r.label) : r.label, n: +r.deadhead_km || 0 })),
    { valueFmt: (v) => `${fmt(v, 1)} km`, color: '--c-hotel', signed: false });
  chart.append(el('p', 'cap', rows.length > 15
    ? `The 15 largest of ${countOf(rows.length, 'group')}, by total km.`
    : `All ${countOf(rows.length, 'group')}, by total km.`));
  body.append(p);
  /* The per-BOOKING column. Ranked by total, a property with 900 bookings at
     0.23 km each outranks one with 40 at 4.78 — and the second is the dispatch
     finding. `avg_deadhead_km` was returned and drawn nowhere. */
  const perBooking = [...rows].filter((r) => r.avg_deadhead_km != null)
    .sort((a, b) => (+b.avg_deadhead_km || 0) - (+a.avg_deadhead_km || 0));
  if (perBooking.length > 1) {
    const worst = perBooking[0], best = perBooking[perBooking.length - 1];
    if (+worst.avg_deadhead_km > +best.avg_deadhead_km * 2) {
      body.append(note(`Per booking rather than in total: ${worst.label} averages `
        + `${fmt(worst.avg_deadhead_km, 2)} km to the pickup against ${best.label}'s `
        + `${fmt(best.avg_deadhead_km, 2)} km — `
        + `${fmt((+worst.avg_deadhead_km) / Math.max(0.01, +best.avg_deadhead_km), 0)}x. The bars rank by total km.`));
    }
  }
  /* `'By property'.replace('By ', '')` gave a header reading "property" in a
     table where every other header is sentence case — and the same for "time
     of day", "booking type" and "zone". */
  const byLabel = (() => {
    const t = APPROACH_BY.find((b) => b.id === by).label.replace('By ', '');
    return t.charAt(0).toUpperCase() + t.slice(1);
  })();
  const ap = panel(`Empty km before and after each ride, ${APPROACH_BY.find((b) => b.id === by).label.toLowerCase()}`
    + `: ${countOf(rows.length, 'row')}`,
    'Averages are over the bookings that were measured.');
  body.append(ap.panel);
  ap.body.append(tableFrom(rows, [
    { label: byLabel, key: 'label', render: (r) => esc(r.label) },
    { label: 'Bookings', key: 'bookings', num: true },
    { label: 'Measured', key: 'measured', num: true, render: (r) => `${fmt(r.measured)} <small class="dim">${pct((r.measured / r.bookings) * 100, 0)}</small>` },
    { label: 'Empty km to pickup', key: 'deadhead_km', num: true, render: (r) => fmt(r.deadhead_km, 1) },
    { label: 'To pickup, a booking', key: 'avg_deadhead_km', num: true,
      render: (r) => (r.avg_deadhead_km == null
        ? '<span class="ent-off" title="no booking in this group reports where the driver set off from">—</span>'
        : `${fmt(r.avg_deadhead_km, 2)} km`) },
    { label: 'Empty km after drop', key: 'return_km', num: true,
      render: (r) => (r.measured_return ? fmt(r.return_km, 1) : '<span class="dim">not reported</span>') },
    { label: 'After drop, a booking', key: 'avg_return_km', num: true,
      render: (r) => (r.avg_return_km == null
        ? '<span class="ent-off" title="this channel reports no driver end position for this group">—</span>'
        : `${fmt(r.avg_return_km, 2)} km`) },
    { label: 'Both, a booking', key: 'avg_both_km', num: true,
      render: (r) => (r.measured_both
        ? `${fmt(r.avg_both_km, 2)} km <small class="dim">over ${fmt(r.measured_both)}</small>`
        : '<span class="dim">—</span>') },
    { label: 'Paid km', key: 'paid_km', num: true, render: (r) => fmt(r.paid_km, 1) },
    { label: 'To pickup ÷ paid km', key: 'ratio_pct', num: true, render: (r) => pct(r.ratio_pct, 1) },
    { label: 'Both ÷ paid km', key: 'both_ratio_pct', num: true,
      render: (r) => (r.measured_both ? pct(r.both_ratio_pct, 1) : '<span class="dim">—</span>') },
  ], { sortable: true, sortId: `approach-${by}`, defaultSort: { key: 'deadhead_km', dir: 'desc' } }));
  body.append(note('Nobody pays for these km. “Both” counts only bookings where both ends were measured.'));

  /* Where a job ends and leaves the driver with nothing: which drop-off
     points cost the most to drive away from. */
  if (stranding.length) {
    const { panel: sp, body: sb } = panel('Empty km after the drop, by area', 'Areas with three or more measured drops.');
    body.append(sp);
    strandTable(sb, strandRes);
  }
}

/* ── one property ─────────────────────────────────────────────────────── */
/* The overview's eight tiles, shared by both orders of the page. */
const propertyTiles = (pr) => [
  { label: 'Bookings', value: fmt(pr.bookings) },
  { label: 'Gross Revenue', value: money(pr.revenue), sub: `over ${countOf(pr.priced, 'booking')} with a fare` },
  { label: 'Average fare', value: money(pr.avg_fare, 'AED', 2) },
  { label: 'Guests', value: fmt(pr.guests) },
  { label: 'Drivers', value: fmt(pr.drivers) },
  { label: 'Vehicles', value: fmt(pr.vehicles) },
  { label: 'First booking', value: dayStr(pr.first_at) },
  { label: 'Last booking', value: dayStr(pr.last_at) },
];

export async function renderProperty(root, id, tab = 'overview', onDetail) {
  root.innerHTML = '';
  /* #property with nothing after it is reachable — from a typed URL, a stale
     bookmark, a link whose id never got filled in — and it went straight to the
     endpoint and printed "Could not load: 400 id required". A page has to say
     which property it wants and offer the list, not hand back the API's
     complaint about a missing query parameter. */
  if (!id) return noneChosen(root, 'property', 'corporate', 'Every property that books', 'properties');
  root.append(tabBar(PROPERTY_TABS, tab, (t) => href('property', id, t === 'overview' ? null : t)));
  const host = el('div', 'stack'); root.append(host); loading(host);
  let d;
  try { d = await qAll('/api/corporate/property', { id }); }
  catch (e) {
    host.innerHTML = '';
    /* A property that does not exist and a property that was quiet are
       different sentences. A 404 on an id means nothing in the record matches
       it at all — a merged partner, or a stale link — and telling the reader
       to widen the range sends them looking for something that is not there. */
    if (/404|not found/i.test(e.message)) {
      const box = el('div', 'empty');
      box.innerHTML = '<b>No property with that id</b>Nothing in the record matches it — it may have '
        + 'been merged into another partner, or the link may be stale. This is not a quiet window.';
      const back = el('p', 'cap');
      back.innerHTML = `<a class="lnk" href="${href('corporate', 'properties')}">Every property that books</a>`;
      box.append(back);
      host.append(box);
      return;
    }
    host.append(note(`Could not load: ${e.message}`, 'err'));
    return;
  }
  onDetail?.(d.profile);
  host.innerHTML = '';

  if (tab === 'guests') {
    /* The same caveat #corporate/guests carries. This channel's "guest id" is
       issued per BOOKING, so 40 hex ids under a heading reading "Passengers"
       are 40 bookings and not 40 people — and this page said nothing. */
    host.append(note('This channel issues a passenger id per BOOKING, not per person, so a row here is '
      + 'one booking. A returning guest appears as several rows and there is no way to tell them from '
      + 'several different guests. The room number is the only thing on this channel that recurs.'));
    host.append(tableFrom(d.guests, [
      { label: 'Record', key: 'guest_id', render: (r) => `<code>${esc(String(r.guest_id).slice(-8))}</code>` },
      { label: 'Room', key: 'room_no', absent: ROOM,
        render: (r) => (r.room_no ? esc(r.room_no)
          : '<span class="ent-off" title="this booking records no room number">—</span>') },
      { label: 'Bookings', key: 'bookings', num: true },
      { label: 'Revenue', key: 'revenue', num: true, render: (r) => money(r.revenue) },
      { label: 'First', key: 'first_at', render: (r) => dateStr(r.first_at) },
      { label: 'Last', key: 'last_at', render: (r) => dateStr(r.last_at) },
    ], { sortable: true, sortId: 'pguests', defaultSort: { key: 'bookings', dir: 'desc' },
      capped: ((d.guests_total ?? d.profile?.guests) > d.guests.length)
        ? `all ${fmt(d.guests_total ?? d.profile?.guests)} records` : null }));
    const gTotal = d.guests_total ?? d.profile?.guests;
    if (gTotal && gTotal > d.guests.length) {
      host.append(el('p', 'cap',
        `Showing ${fmt(d.guests.length)} of ${countOf(gTotal, 'passenger record')} this property placed, `
        + 'busiest first.'));
    }
    return;
  }
  if (tab === 'drivers') {
    host.append(tableFrom(d.drivers, [
      { label: 'Driver', key: 'driver_name', render: (r) => entity('driver', r.driver_ext_id, r.driver_name) },
      { label: 'Bookings', key: 'bookings', num: true },
      { label: 'Revenue', key: 'revenue', num: true, render: (r) => money(r.revenue) },
      { label: 'Empty km to pickup, average', key: 'avg_deadhead_km', num: true,
        render: (r) => (r.avg_deadhead_km == null
          ? '<span class="ent-off" title="none of their bookings here records where they set off from">—</span>'
          : `${fmt(r.avg_deadhead_km, 2)} km`) },
    ], { sortable: true, sortId: 'pdrivers', defaultSort: { key: 'bookings', dir: 'desc' } }));
    host.append(note('The empty km depend mostly on where a driver waits, not on who he is.'));
    return;
  }

  /* The overview under the page contract (plan §4 property/overview); the
     Passengers and Drivers tabs above are restyled only. */
  return propertyOverviewContract(host, d, id);
}

/* ── #corporate: what the channel earns, what is still owed, how guests paid ─
   Rebuilt 2026-12-25. The page led with seven free rides and a "margin" of
   AED 5,650.00 that was no margin: the hotel report files one money figure
   per booking, and the collector wrote it to both the fare and the cost. It
   now leads with Gross Revenue, what hotels, companies and staff owe as of
   today (the same answer as Hotels owed, api/receivables.js) and how guests
   paid with where each kind of money goes. Gross Profit prints only over
   bookings whose cost is a second, different figure, and says why otherwise.

   Three things that sound alike are each named once: COMPLIMENTARY (given free
   on purpose), ZERO-FARE (a fare of AED 0.00 not marked free) and UNPRICED (no
   fare at all). */
const tidy = (x) => String(x || '—').replace(/^hotel: /, '').replace(/_/g, ' ');
/* The five parts of a day as sql/schema_v62.sql cuts them. */
const HOURS = { night: '00–05', morning: '05–10', midday: '10–15', evening: '15–20', late: '20–24' };
const withHours = (l) => (HOURS[String(l).toLowerCase()] ? `${l[0].toUpperCase()}${l.slice(1)} ${HOURS[String(l).toLowerCase()]}` : l);
export const allUnnamed = (props) => Array.isArray(props) && props.length > 0 && props.every((r) => r.partner_id == null);
const NO_HOTEL = 'Revenue by hotel: not available. Bookings carry no hotel id.';

async function corpOverview(host) {
  const gen = currentGen();
  const band = el('section', 'cband');
  const vHost = el('div'); const tiles = el('div');
  band.append(secHead('00', 'At a glance', windowLabel()), vHost, tiles);
  host.append(band); loading(tiles);
  const [s, props, lk, guests, strandRes, recv, mix] = await Promise.all([
    q('/api/corporate/summary'),
    q('/api/corporate/properties').catch(() => null),
    q('/api/corporate/leakage').catch(() => null),
    q('/api/corporate/guests').catch(() => null),
    q('/api/corporate/stranding').catch(() => null),
    q('/api/settlement/receivables').catch(() => null),
    q('/api/settlement/mix', { platform: 'hotel' }).catch(() => null),
  ]);
  if (!alive(gen)) return;
  const unnamed = allUnnamed(props);
  const of = (k) => recv?.groups?.find((x) => x.key === k);
  const owed = of('on_account'); const staff = of('salary');
  const figure = s.revenue == null ? null : money(s.revenue);
  verdict(vHost, {
    claim: figure ? `Hotel and company rides earned ${figure}` : s.bookings ? 'No booking here has a fare yet' : `No hotel or company booking${onlyWords()} in these dates`,
    figure: figure || fmt(s.bookings), unit: figure ? 'Gross Revenue' : 'bookings', meta: countOf(s.bookings, 'booking'),
    sub: recv?.total != null ? `${money(recv.total)} is still owed${onlyWords() && ` for rides${onlyWords()}`} as of today.` : 'What is still owed could not be read.',
  });
  const owedTile = (label, x) => (x ? { label, value: money(x.balance), who: false, to: href('settlement', 'receivables'),
    sub: x.oldest_on ? `oldest ride ${dateStr(x.oldest_on)}` : 'nothing outstanding' }
    : { label, na: recv ? 'no ride has ever been charged this way' : 'the balance could not be read' });
  glance(tiles, notRepeated([
    { ...owedTile('Owed by hotels and companies, today', owed), hero: true },
    owedTile('Owed from staff salaries, today', staff),
    s.gross_profit == null ? { label: 'Gross Profit', na: (s.cost_absent_reason || 'No real cost is filed.').replace(/\.$/, '') }
      : { label: 'Gross Profit', value: money(s.gross_profit), sub: `after a cost of ${money(s.cost)}, ${countOf(s.costed_bookings, 'booking')}` },
    { label: 'Average fare', ...(s.avg_fare == null ? { na: 'no booking here has a fare' } : { value: money(s.avg_fare, 'AED', 2), sub: `over ${countOf(s.priced, 'booking')} with a fare` }) },
    { label: 'Gross Revenue per km', ...(s.revenue_per_km == null ? { na: 'no booking here has a fare and a distance' } : { value: money(s.revenue_per_km, 'AED', 2), sub: `over ${fmt(s.km)} km` }) },
    { label: 'Empty km to pickup (unpaid)', ...(s.deadhead_km == null ? { na: 'no booking here says where the driver set off' }
      : { value: `${fmt(s.deadhead_km)} km`, sub: `measured on ${pct(s.deadhead_measured_pct, 0)} of bookings` }) },
    { label: 'Complimentary rides', value: fmt(s.foc_trips), sub: lk?.summary?.foc_fare ? `${money(lk.summary.foc_fare)} not charged` : 'given free on purpose' },
  ], figure).tiles);
  if (!s.bookings) { host.append(note(onlyWords() ? `Only bookings${onlyWords()} are counted. Remove the filter to see the rest.`
    : 'No hotel or company booking in these dates. If that looks wrong, check Collection health.')); }

  /* ── what is owed, as of today ── */
  const ar = panel('What hotels, companies and staff owe', 'As of today, whatever dates are chosen. By the date of the ride.', 'corp-owed');
  host.append(ar.panel);
  if (!recv) ar.body.append(note('What is owed could not be read.', 'bad'));
  else if (!recv.total) empty(ar.body, recv.total_absent_reason || 'Nothing is owed.');
  else ar.body.append(ageingTable(recv));
  ar.body.append(formLine(formLink('settlement', 'Who owes it, and the payments recorded', 'receivables'), formLink('hotel-invoices', 'Hotel invoices, and who has not paid'), formLink('hotel-payment', 'Record a hotel payment')));
  if (!s.bookings) return;

  /* ── how guests paid, and where each kind goes ── */
  const paid = panel('How guests paid', 'What each way of paying came to, and where that money goes.', 'corp-paid');
  host.append(paid.panel);
  if (!mix?.methods?.length) empty(paid.body, mix ? 'No booking here says how it was paid.' : 'How guests paid could not be read.');
  else {
    paid.body.append(tableFrom(mix.methods, [...methodCols(mix.methods_total), { label: 'Where the money goes', key: 'lands_in', render: landsCell }],
      { cards: true, cardLead: 'label', foot: methodFoot(mix.methods_total) }));
  }

  /* ── what is booked, and what was lost ── */
  const g1 = el('div', 'grid g2'); host.append(g1);
  const what = panel('What is booked', 'The hotel system’s own ride types.', 'corp-types');
  const leaks = panel('Revenue leakage', 'Bookings that earned nothing, or cost extra. Click one to see them.', 'corp-leaks');
  g1.append(what.panel, leaks.panel);
  loading(what.body);
  q('/api/mix', { by: 'product', platform: 'hotel' }).then((rows) => {
    if (!alive(gen)) return;
    what.body.innerHTML = '';
    if (!rows.length) { empty(what.body, 'No booking here records a type.'); return; }
    hbars(what.body, rows.map((r) => ({ label: tidy(r.label), n: r.n })),
      { signed: false, color: '--c-hotel', shareOf: (x) => (s.bookings ? `${(x.n / s.bookings * 100).toFixed(1)}%` : null) });
    if (s.outside_dubai) what.body.append(el('p', 'cap', `${countOf(s.outside_dubai, 'ride')} ended outside Dubai.`));
  }).catch((e) => { what.body.innerHTML = ''; what.body.append(note(`Could not load: ${e.message}`)); });

  if (!lk) empty(leaks.body, 'The checks did not load.');
  else {
    /* A check that cannot fire is drawn as an outline with its reason: it is
       not a measured nought. */
    const outlineWhy = (k) => k.disabled || (k.kind === 'unauthorized' && s.approval_required_bookings === 0
      ? `${fmt(lk.summary.properties_requiring_approval)} of ${fmt(lk.summary.properties)} hotels need an approval, and no booking here was at one` : null);
    const max = Math.max(...lk.kinds.map((k) => (outlineWhy(k) ? 0 : +k.n || 0)), 1);
    const wrap = el('div', 'hbars');
    lk.kinds.forEach((k) => {
      const why = outlineWhy(k);
      const row = el('a', 'hb corp-leak');
      row.href = href('corporate', 'leakage', k.kind);
      const w = why ? 24 : (+k.n ? Math.max(k.n / max * 100, 0.6) : 0);
      row.innerHTML = `<div class="k">${esc(k.label)}</div>`
        + `<div class="track"><div class="fill${why ? ' hb-outline' : ''}" style="width:${w.toFixed(1)}%;${why ? '' : 'background:var(--ink)'}"></div></div>`
        + `<div class="v num">${why ? `<span class="ak-why" title="${esc(why)}">${esc(k.disabled ? 'cannot be checked' : 'nothing to check')}</span>` : fmt(k.n)}</div>`;
      if (why) row.title = why;
      wrap.append(row);
    });
    leaks.body.append(wrap);
    if (lk.summary.foc_fare) leaks.body.append(el('p', 'cap', `The free rides would have been charged ${money(lk.summary.foc_fare)}${lk.summary.foc_hours ? ` and took ${fmt(lk.summary.foc_hours, 1)} driver hours` : ''}.`));
    else if (lk.summary.foc_hours) leaks.body.append(el('p', 'cap', `The free rides took ${fmt(lk.summary.foc_hours, 1)} driver hours.`));
    if (s.authorized_pct != null) {
      const ap = el('p', 'cap', `Approvals: ${fmt(s.authorized_trips)} of ${fmt(s.approval_required_bookings)} bookings that need one have it (${pct(s.authorized_pct, 1)})`
      + (s.authorization_pending_trips ? `, ${fmt(s.authorization_pending_trips)} were asked for and never answered.` : '.'));
      ap.dataset.fx = 'keep';   // a measured figure is not folded behind a note
      leaks.body.append(ap);
    }
  }

  /* ── when, and who ── */
  const repeat = guests && !guests.id_is_per_booking ? guests.bookings_from_repeat_pct ?? null : null;
  const g2 = grid(); host.append(g2);
  add(g2, 'Empty km to pickup, by time of day', 'Kilometres to reach each pickup, on average. Nobody pays for them.', async (body) => {
    const rows = await q('/api/corporate/approach', { by: 'daypart' });
    body.innerHTML = '';
    if (!rows.length) return empty(body, 'No booking here says where the driver set off from');
    hbars(body, rows.map((r) => ({ label: withHours(r.label), n: r.avg_deadhead_km })), {
      valueFmt: (v) => `${fmt(v, 2)} km`, color: '--c-hotel',
      onClick: () => { location.hash = href('corporate', 'approach', 'daypart'); },
    });
    body.append(el('p', 'cap', 'A straight line, so the real road distance is longer.'));
  });
  add(g2, 'Booked ahead or on the day', null, async (body) => {
    body.innerHTML = '';
    hbars(body, [
      { label: 'Booked in advance', n: +s.scheduled_trips || 0 },
      { label: 'On demand', n: (+s.bookings || 0) - (+s.scheduled_trips || 0) },
    ], { signed: false, color: '--c-hotel', shareOf: (x) => (s.bookings ? `${(x.n / s.bookings * 100).toFixed(1)}%` : null) });
    if (repeat != null) body.append(el('p', 'cap', `${pct(repeat, 1)} of bookings came from a guest who booked more than once.`));
  });
  const who = panel('Gross Revenue by hotel', null, 'corp-hotels'); g2.append(who.panel);
  const named = (props || []).filter((r) => r.partner_id != null);
  if (!named.length) who.body.append(note(props == null ? 'The list of hotels did not load.' : NO_HOTEL));
  else {
    hbars(who.body, named.slice(0, 10).map((r) => ({ label: r.name, n: +r.revenue || 0, id: r.partner_id })), {
      color: '--c-hotel', signed: false, valueFmt: (v) => money(v), clickable: (d) => d.id != null, onClick: (d) => { location.hash = href('property', d.id); } });
    who.body.append(el('p', 'cap', `${countOf(named.length, 'hotel')} named. Click one to open its page.`));
    if (s.top_property) who.body.append(el('p', 'cap', esc(`${s.top_property} booked ${pct(s.top_property_share_pct, 0)} of the rides.`)));
  }

  /* ── where a driver is left after the drop: one table ── */
  const drop = panel('Empty km after the drop', 'Unpaid kilometres after the guest got out. Areas with three or more measured drops.', 'corp-strand');
  host.append(drop.panel);
  strandTable(drop.body, strandRes);

  /* ── † ── */
  const absHost = el('div'); host.append(absHost);
  const fh = lk?.summary?.foc_hours;
  /* Only what is NOT known. Four measured figures stood under "What this page
     does not know" (review of 2026-12-25): the hotels named, the guests who
     came back, the approvals and the hours on free rides now stand beside the
     table each belongs to, and come here only when they cannot be said. */
  const gaps = [
    unnamed ? { label: 'Which hotel', hl: true, fig: null, none: 'None named', why: 'The hotel system stopped sending the hotel’s name in July 2026.' }
      : props == null ? { label: 'Which hotel', fig: null, none: 'Not known', why: 'The list of hotels did not load.' } : null,
    s.unpriced_trips || s.zero_fare_trips ? { label: 'Fares not on record', fig: fmt(s.unpriced_trips),
      why: `${countOf(s.unpriced_trips, 'booking')} ${plural(s.unpriced_trips, 'has', 'have')} no fare at all. ${fmt(s.zero_fare_trips)} more ${plural(s.zero_fare_trips, 'has', 'have')} a fare of AED 0.00.` } : null,
    repeat == null ? { label: 'Repeat business', fig: null, none: 'Not measurable', why: !guests ? 'The passenger records did not load.'
      : guests.id_is_per_booking ? 'Each booking gets a new passenger id, so one guest twice looks like two.' : 'No booking here carries a passenger id.' } : null,
    s.authorized_pct == null ? { label: 'Approvals', fig: null, none: 'Not applicable', why: s.authorized_absent_reason || 'No hotel here needs an approval.' } : null,
    s.foc_trips && !fh ? { label: 'Hours on free rides', fig: null, none: 'Not filed', why: lk ? 'The hotel system files no duration for a free ride.' : 'The checks did not load.' } : null,
  ].filter(Boolean);
  if (gaps.length) absenceBand(absHost, gaps);
  pageFoot({ colophon: [windowLabel(), countOf(s.bookings, 'hotel booking'), figure ? `${figure} Gross Revenue` : null] }, host);
}

/* The drop-off areas that leave a driver furthest from the next job. A long
   map address is cut to its first part, with the whole of it on the cell. */
function strandTable(host, res) {
  const rows = res ? (res.rows || res) : [];
  if (!rows.length) { empty(host, res ? 'No area has three measured drops in these dates.' : 'The drop-off areas did not load.'); return; }
  host.append(tableFrom(rows, [
    { label: 'Drop-off area', key: 'place', render: (r) => { const t = String(r.place).split(/ - |،|,/)[0].trim(); return `<span title="${esc(r.place)}">${esc(t.length > 38 ? `${t.slice(0, 37)}…` : t)}</span>`; } },
    { label: 'Drops', key: 'drops', num: true, render: (r) => fmt(r.drops) },
    { label: 'Measured', key: 'measured', num: true, render: (r) => fmt(r.measured) },
    { label: 'Empty km', key: 'return_km', num: true, sortValue: (r) => r.return_km ?? r.avg_return_km * r.measured,
      render: (r) => `${fmt(r.return_km ?? r.avg_return_km * r.measured, 1)} km` },
    { label: 'Empty km a drop', key: 'avg_return_km', num: true, render: (r) => `${fmt(r.avg_return_km, 2)} km` },
    { label: 'Longest', key: 'worst_km', num: true, render: (r) => `${fmt(r.worst_km, 1)} km` },
    { label: 'Over 15 km', key: 'over_15km', num: true, render: (r) => (r.over_15km ? `<span class="pill warn">${fmt(r.over_15km)}</span>` : (r.over_15km === 0 ? '<span class="dim">0</span>' : '—')) },
    { label: 'Paid km a trip', key: 'avg_paid_km', num: true, render: (r) => (r.avg_paid_km == null ? '—' : `${fmt(r.avg_paid_km, 1)} km`) },
  ], { compact: true, sortable: true, sortId: 'strand', defaultSort: { key: 'avg_return_km', dir: 'desc' }, cards: true, cardLead: 'place' }));
  if (res.truncated) host.append(el('p', 'cap', `The ${fmt(rows.length)} longest of ${countOf(res.total, 'area')}.`));
}

/* ── #property/<id> under the page contract (plan §4 property/overview) ─────
     00  AT A GLANCE — KEPT ON THIS PROPERTY the hero, from the property's
         row on /api/corporate/properties (the per-property endpoint returns
         no cost), ABSENT with its reason where no cost is filed; then all
         eight of the old tiles.
     01  Billed, cost, kept — with what a billed km earned and the mean
         approach, from the same row.
     02  Bookings and revenue per day — two charts, never a dual axis, in the
         hotel channel's identity.
     03  The exceptions on this property's bookings — ran past the booked
         hours, given away, booked ahead (the same row).
     04… what they book (bars and the types table), how they settle (with the
         receivables link), when they travel (one 100% bar).
     †   what no per-property payload carries: rides ending outside Dubai,
         authorisations, repeat guests, and the cost where none is filed.
   NOT BUILT: the "unnamed booker" view (it needs a route key for a row with
   no partner id and /api/corporate/property to accept it — an API change);
   "unpaid approach ▼ −5.2%" (a level in the delta slot — printed as text). */
async function propertyOverviewContract(host, d, id) {
  const gen = currentGen();
  const pr = d.profile;
  const band = el('section', 'cband');
  const tiles = el('div');
  band.append(secHead('00', 'At a glance', windowLabel()), tiles);
  host.append(band);
  loading(tiles);
  const props = await q('/api/corporate/properties').catch(() => null);
  if (!alive(gen)) return;
  const row = (props || []).find((r) => String(r.partner_id) === String(id)) || null;
  /* Over the bookings that carry a real cost, and only those. */
  const costed = row ? row.costed_revenue ?? row.revenue : null;
  const hasCost = row && row.cost != null && row.cost !== costed;
  const kept = hasCost ? (+costed || 0) - (+row.cost || 0) : null;
  /* Three different reasons for no row, said as themselves: the list did
     not load; it loaded and this property is not on it for this window; or
     the row is there and files no cost. */
  const noRow = props == null ? 'the list of hotels did not load, so its cost is not known here'
    : 'this hotel is not on the list for these dates, so its cost is not known here';
  glance(tiles, [
    hasCost
      ? { label: 'Gross Profit at this hotel', value: money(kept), hero: true,
        sub: costed ? `${pct((kept / costed) * 100, 1)} of the fares of those rides` : null }
      : { label: 'Gross Profit at this hotel', hero: true,
        na: row ? 'the hotel system files the price of the ride as its cost, so there is no real cost to take off' : noRow },
    ...propertyTiles(pr),
  ]);

  const m = panel('Gross Revenue, cost and Gross Profit', null, 'prop-margin'); host.append(m.panel);
  if (!hasCost) empty(m.body, row ? 'No real cost is filed on this hotel’s bookings, so only the Gross Revenue is known.' : `${noRow[0].toUpperCase()}${noRow.slice(1)}.`);
  else {
    hbars(m.body, [{ label: 'Gross Revenue of rides with a cost', n: +costed || 0 }, { label: 'Cost of delivery (as filed)', n: +row.cost || 0 }, { label: 'Gross Profit', n: kept }],
      { signed: true, color: '--c-hotel', valueFmt: (v) => money(v) });
    m.body.append(el('p', 'cap', esc([
      row.revenue_per_km != null ? `${money(row.revenue_per_km, 'AED', 2)} a billed kilometre` : null,
      row.avg_deadhead_km != null ? `${fmt(row.avg_deadhead_km, 2)} empty km to each pickup, on average` : null,
    ].filter(Boolean).join(' · ') || 'Gross Revenue less the cost the hotel system files.')));
  }

  const daily = panel('Bookings and revenue per day', 'Two series, because a quiet day of expensive charters and a '
    + 'busy day of short hops are the same bar on a booking count.', 'prop-daily');
  host.append(daily.panel);
  {
    const a = el('div'); const b = el('div');
    daily.body.append(el('p', 'cap', 'Bookings'), a);
    areaChart(a, d.daily, { x: 'day', y: 'bookings', color: '--c-hotel', aria: 'Bookings per day' });
    if (d.daily.some((x) => x.revenue != null)) {
      daily.body.append(el('p', 'cap', 'Revenue'), b);
      areaChart(b, d.daily, { x: 'day', y: 'revenue', color: '--c-hotel', valueFmt: (v) => money(v), aria: 'Revenue per day' });
    }
  }

  const ex = panel('The exceptions on this property’s bookings', null, 'prop-exceptions'); host.append(ex.panel);
  if (!row) empty(ex.body, `${noRow.replace(/its cost/, 'its exceptions').replace(/^./, (c) => c.toUpperCase())}.`);
  else {
    hbars(ex.body, [
      { label: 'Hourly bookings', n: +row.hourly || 0 },
      { label: 'Complimentary', n: +row.foc || 0 },
      { label: 'Booked ahead', n: Math.round((+row.scheduled_pct || 0) * (+row.bookings || 0) / 100) },
    ], { signed: false, color: '--c-hotel', shareOf: (x) => (row.bookings ? `${(x.n / row.bookings * 100).toFixed(1)}%` : null) });
    ex.body.append(el('p', 'cap', esc(`Of ${countOf(row.bookings, 'booking')}. Booked ahead is the property row’s `
      + `scheduled share (${pct(row.scheduled_pct, 0)}) applied to its bookings.`)));
  }

  const g = grid(); host.append(g);
  add(g, 'What they book', 'Bookings by type, with what each type is worth.', (body) => {
    body.innerHTML = '';
    const rows = d.types.map((t) => ({ label: String(t.label || '—').replace(/_/g, ' '), n: t.n, revenue: t.revenue }));
    if (!rows.length) return empty(body, 'No booking type recorded');
    hbars(body, rows, { signed: false, color: '--c-hotel' });
    if (rows.some((r) => r.revenue != null)) {
      const tot = rows.reduce((a, r) => a + (+r.revenue || 0), 0);
      body.append(tableFrom(rows, [
        { label: 'Type', key: 'label' },
        { label: 'Bookings', key: 'n', num: true },
        { label: 'Revenue', key: 'revenue', num: true,
          render: (r) => (r.revenue == null
            ? '<span class="ent-off" title="no booking of this type reports a fare">—</span>'
            : `${money(r.revenue)}<span class="dim"> · ${pct(tot ? (r.revenue / tot) * 100 : 0, 1)}</span>`) },
      ], { compact: true, sortable: true, sortId: 'ptypes', defaultSort: { key: 'revenue', dir: 'desc' } }));
    }
  });
  add(g, 'How they settle', 'The provider’s own label, and what it means for us.', (body) => {
    body.innerHTML = '';
    const rows = d.payments.map((p2) => ({
      label: `${p2.label} — ${p2.label_class || 'unclassified'}`, n: p2.n,
      revenue: p2.revenue, cls: p2.label_class }));
    hbars(body, rows, { signed: false });
    const owed = rows.filter((r) => ['on_account', 'salary'].includes(r.cls));
    if (owed.length) {
      const amount = owed.reduce((a, r) => a + (+r.revenue || 0), 0);
      const line = el('p', 'cap');
      line.innerHTML = `${countOf(owed.reduce((a, r) => a + r.n, 0), 'booking')} settled AFTER the ride`
        + (amount ? `, worth ${esc(money(amount))}` : '')
        + ` — <a class="lnk" href="${href('settlement', 'receivables')}">what is outstanding across every `
        + 'counterparty</a>.';
      body.append(line);
    }
  });
  add(g, 'When they travel', null, (body) => {
    body.innerHTML = '';
    donut(body, d.dayparts.map((x) => ({ label: x.label, n: x.n })), { as: 'bar100' });
  });

  const absHost = el('div'); host.append(absHost);
  absenceBand(absHost, [
    { label: 'Rides that ended outside Dubai', fig: null, none: 'Not in this payload',
      why: 'The channel’s summary counts them for the whole channel; nothing per property carries the count yet.' },
    { label: 'Authorisations', fig: null, none: 'Not in this payload',
      why: 'Whether this property’s bookings carried a granted authorisation is counted for the channel, not per property.' },
    { label: 'Guests who came back', fig: null, none: 'Not measurable',
      why: 'This channel issues a passenger id per booking, so a returning guest is several strangers; only the room recurs.' },
    hasCost ? null : { label: 'The cost of a ride here', fig: null, none: 'Not filed',
      why: 'No booking at this property files a delivery cost, so billed is the only money figure.' },
  ]);
  pageFoot({ colophon: [windowLabel(), `${fmt(pr.bookings)} bookings`, pr.revenue != null ? `${money(pr.revenue)} Gross Revenue` : null] }, host);
}
