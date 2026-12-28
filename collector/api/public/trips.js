/* #trips, Every booking: what happened on each one, who drove, where, how it
   ended, what it was charged and how it was paid?
   ─────────────────────────────────────────────────────────────────────────
   The record was always there and was never browsable. A trip could be
   reached only through something else (a driver's page, a vehicle's page, a
   single day) or downloaded as a CSV nobody opens to answer a question. So:
   one row per booking, newest first, searchable by the three things a person
   actually remembers: a plate, a name, a place.

   Rebuilt 2026-12-25 to the approved mockup (the audit, trips 0 to 11). What
   was wrong, as measured on production that day:

   1. THE PROVIDERS' CODES WERE ON THE SCREEN: rider_cancelled, braintree,
      derivative, posted-for-salary, and under the table "unpriced_but_charged",
      "fare_derived" and "the has_fare rule". Every code has a word now
      (bookingwords.js) and stays on the cell's hover text.
   2. THE LEAD FIGURE WAS A DATA-QUALITY COUNT, "Carrying a fare 20,839", and
      Gross Revenue was nowhere on the page.
   3. THE CANCELLED PARTS DID NOT ADD UP: 2,103 + 211 + 26 = 2,340 beside a
      total of 2,552. The missing 212 were offers Bolt drivers did not take.
      Every way a booking ended is one table with a total.
   4. A SEARCH HAD NO TOTAL. The last row of the table is now the total of
      everything the search matches, not only of the rows on the page.
   5. "Completed, fare not filed yet: 7" WAS SIX FREE RIDES AND ONE FARE ON ITS
      WAY; and a trip still under way was "cancelled, never charged". Each has
      its own line (api/server.js, unpriced_complimentary and unpriced_open).
   6. 23 PAYMENT CODES, two bookings short, with the money inside the label.
      They are a dozen lines a cashier would keep, each saying where the money
      is until it is paid over, and the total ties to Gross Revenue. */
import { el, esc, panel, loading, tableFrom, sourceLabel, tripTime, money, pct, countOf,
  verdict, glance, glanceBand, bandTiles, absenceBand, pageFoot } from './ui.js';
import { fmt, empty, gapBars } from './charts.js';
import { q, href, state, windowLabel, windowNote } from './data.js';
import { fleetLabel } from './access.js';
import { dubaiDay } from './tz.js';
import { carType } from './cartypes.js';
import { T } from './terms.js';
import { outcomeWord, underWay, paidBy, isFree, payLines } from './bookingwords.js';

const PAGE = 100;
const DASH = '\u2014';
const REV_PER_TRIP = 'Revenue per Trip';
const HIDDEN = 'amounts are not shown to your role';
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const share = (n, of) => (!(of > 0) ? DASH : n > 0 && n / of < 0.0005 ? '<0.1%' : pct((n / of) * 100, 1));
const dim = (words, why) => `<span class="dim"${why ? ` title="${esc(why)}"` : ''}>${esc(words)}</span>`;
const keep = (node) => { node.dataset.fx = 'keep'; return node; };

/* An address is long and the useful half is the community, which is also the
   half every other page in this product groups by. The full text stays in the
   title so nothing is lost. */
export const area = (addr) => {
  const s = String(addr || '');
  const part = s.split(' - ')[1];
  return (part || s).trim() || DASH;
};

const KINDS = [['bookings', 'Bookings'], ['telematics', 'Tracker journeys (GPS, not bookings)'], ['all', 'Both']];
const KIND_TITLE = { bookings: 'Bookings, newest first', telematics: 'Tracker journeys, newest first', all: 'Bookings and tracker journeys' };
/* What a list of this kind has none of. "No booking in these dates" answered a
   reader who had asked for the tracker's journeys. */
const NONE_OF = { bookings: 'No booking in these dates', telematics: 'No tracker journey in these dates', all: 'No booking and no tracker journey in these dates' };
/* Who can answer "how long was the ride". Bolt files when the rider got in and
   out (src/sources/bolt_orders.js), and nobody else does; "no channel sends it"
   stood under rows that carry it. */
const RIDE_TIME = () => (state.platform && state.platform !== 'bolt' ? `${sourceLabel(state.platform)} does not file it` : 'only Bolt files it, on its own trips');
const nounOf = (kind, n) => (kind === 'telematics' ? countOf(n, 'tracker journey')
  : kind === 'all' ? `${fmt(n)} bookings and tracker journeys` : countOf(n, 'booking'));

export async function renderTrips(root) {
  root.innerHTML = '';
  loading(root);

  let offset = 0, term = '', kind = 'bookings', outcome = '';
  /* #trips?named=none opens on the bookings that name no driver. */
  let named = new URLSearchParams(location.hash.split('?')[1] || '').get('named') === 'none' ? 'none' : '';
  const bar = el('div', 'toolbar');
  const host = el('div');
  const foot = el('div');

  /* Empty values are dropped by data.js's clean(), so they are passed as ''
     rather than as `|| undefined`, which URLSearchParams stringifies into the
     four-letter word "undefined" and a route reads as a real filter. */
  const fetchPage = () => q('/api/trips/list', {
    limit: PAGE, offset, q: term,
    kind: kind === 'bookings' ? '' : kind,
    outcome, named,
  });

  /* The window's own figures, from the answers the other pages read, so this
     page cannot disagree with them. The list's own answer drives the table. */
  const extra = Promise.all([
    q('/api/kpis').catch(() => null),
    q('/api/trips/daily').catch(() => null),
    q('/api/mix/detail', { by: 'payment' }).catch(() => null),
  ]);
  let d = await fetchPage();
  const [K, daily, pay] = await extra;
  /* The page is about these dates, not about the filter an address opens on. */
  const first = named ? await q('/api/trips/list', { limit: PAGE }) : d;
  root.innerHTML = '';
  tripsGlance(root, K, first);

  /* The table first, directly under the figures: operators come here to find a
     job (the plan's deliberate departure from a chart in that place). */
  const head = panel(KIND_TITLE.bookings,
    'Search a plate, a driver or a place. Choose a row to open that booking.', 'trips-list');
  root.append(head.panel);
  const said = el('p', 'cap trips-count');
  head.body.append(said, bar, host, foot);

  /* Search, kind and outcome are controls rather than links: this is a list
     somebody scans, not an address they send. The dates and the channel and
     fleet chips above the page still apply. */
  const box = el('input');
  box.type = 'search';
  box.placeholder = 'Plate, driver, pickup or drop-off';
  box.setAttribute('aria-label', 'Search the bookings');
  box.className = 'inp';
  box.value = term;
  let timer = null;
  box.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => { term = box.value.trim(); offset = 0; d = await fetchPage(); draw(); }, 260);
  };

  const sel = (label, opts, cur, onPick) => {
    const s = el('select');
    s.className = 'inp';
    s.title = label;
    s.setAttribute('aria-label', label);
    for (const [v, t] of opts) {
      const o = new Option(t, v);
      if (String(v) === String(cur)) o.selected = true;
      s.append(o);
    }
    s.onchange = async () => { onPick(s.value); offset = 0; d = await fetchPage(); draw(); };
    return s;
  };

  bar.append(box,
    sel('What to list', KINDS, kind, (v) => { kind = v; }),
    sel('How it ended', [['', 'Any outcome'], ['completed', 'Completed'], ['not_completed', 'Cancelled or not taken']],
      outcome, (v) => { outcome = v; }),
    sel('Who drove', [['', 'Any driver'], ['none', 'No driver named']], named, (v) => { named = v; }));
  if (first.no_driver) head.body.insertBefore(noDriverLine(first.no_driver, () => { named = 'none'; kind = 'bookings'; outcome = 'completed'; bar.querySelectorAll('select').forEach((s, i) => { s.value = [kind, outcome, named][i]; }); offset = 0; return fetchPage().then((x) => { d = x; draw(); }); }), bar);

  function draw() {
    host.innerHTML = ''; foot.innerHTML = '';
    head.panel.querySelector('h3').textContent = KIND_TITLE[kind];
    const narrowed = !!(term || outcome || named);
    /* What the search holds and what this page of it holds: two different
       numbers, in one line, before a hundred rows of scroll. */
    said.textContent = `${narrowed ? 'Matching this search' : 'In these dates'}: ${nounOf(kind, d.total)}`
      + `${d.total > d.shown ? `. Rows ${fmt(d.offset + 1)}\u2013${fmt(d.offset + d.shown)} are on this page` : ''}.`;
    if (!d.rows.length) {
      empty(host, narrowed ? 'Nothing matches that' : NONE_OF[kind]);
      return;
    }
    host.append(bookingTable(d, kind, narrowed));

    /* Paging, stated in rows rather than page numbers: a reader wants to know
       how much of the window they are looking at, not which page they are on. */
    const nav = el('div', 'btnrow');
    nav.style.marginTop = '10px';
    const back = el('button', 'btn sec', 'Newer');
    back.disabled = d.offset === 0;
    back.onclick = async () => { offset = Math.max(0, offset - PAGE); d = await fetchPage(); draw(); };
    const fwd = el('button', 'btn sec', 'Older');
    fwd.disabled = !d.truncated;
    fwd.onclick = async () => { offset += PAGE; d = await fetchPage(); draw(); };
    nav.append(back, fwd, el('span', 'note',
      `${fmt(d.offset + 1)}\u2013${fmt(d.offset + d.shown)} of ${fmt(d.total)}`));
    foot.append(nav);

    /* THE NUMBER, NOT THE REASSURANCE.
       ─────────────────────────────────────────────────────────────────────
       The note below used to tell a reader that a cancelled ride with no fare
       "charged nothing and never will". Measured on production 2026-09-08,
       that sentence was served over 8 rides in the trailing thirty days and 27
       in May 2026 whose stored payments record shows the provider billed AED
       15.00 to AED 90.00. The collector now recovers those (src/sources/
       uber.js deriveFare). Until the count is nought it is on the screen,
       because a reader cannot audit a reassurance. */
    if (d.unpriced_but_charged) {
      foot.append(keep(el('p', 'cap warn', esc(
        `${countOf(d.unpriced_but_charged, 'cancelled booking')} here ${d.unpriced_but_charged === 1 ? 'was' : 'were'} charged by the platform and `
        + `${d.unpriced_but_charged === 1 ? 'has' : 'have'} no fare here yet. The payments are read again every night for thirty days.`))));
    }
    (d.notes || []).forEach((line) => foot.append(keep(el('p', 'cap', esc(line)))));
    if (d.derived_fares) {
      foot.append(keep(el('p', 'cap', esc(
        `${countOf(d.derived_fares, 'fare')} here ${d.derived_fares === 1 ? 'was' : 'were'} taken from the driver statement: `
        + 'Uber leaves the fare empty on a cancellation fee.'))));
    }
  }

  draw();
  tripsBlocks(root, first, K, daily, pay);

  /* The CSV that already existed, linked from the page that made somebody
     want it. The same dates and channel filters as the screen. */
  const dl = keep(el('p', 'cap'));
  const qs = new URLSearchParams({ grain: 'trip', from: d.window.from, to: d.window.to });
  if (state.platform) qs.set('platform', state.platform);
  if (state.fleet) qs.set('fleet', state.fleet);
  dl.innerHTML = `<a class="lnk" href="/api/export/trips.csv?${qs}">Download every booking in these dates</a>`
    + ' (CSV, one row per booking, with the full addresses).';
  root.append(dl);
  pageFoot({ colophon: [windowLabel(), countOf(first.total, 'booking')] }, root);
}

/* ── the table ─────────────────────────────────────────────────────────────
   Why a fare is missing is on the row it is missing from: "awaiting Uber" is
   something to wait for, "no charge" is an answer. */
const DAYS = 864e5;
export function fareCell(r) {
  if (r.has_fare) {
    return r.price == null ? dim('not shown', HIDDEN)
      : `${money(r.price)}${r.outcome === 'not_completed' && +r.price > 0 ? ` ${dim('fee', r.fare_derived ? 'A cancellation fee, taken from the driver statement' : 'A cancellation fee')}` : ''}`;
  }
  if (r.is_booking === false) return dim(DASH, 'A tracker journey has no fare');
  if (isFree(r.payment_type)) return dim('free of charge', 'Nobody paid for this ride');
  if (r.outcome === 'not_completed') {
    if (r.charged_off_trip) return dim('charged, not in yet', 'The platform charged this booking and the amount has not reached us');
    const young = r.platform === 'uber' && Date.now() - new Date(r.requested_at) < 8 * DAYS;
    return dim('no charge', young ? 'No payment recorded so far. Uber can still send a cancellation fee.' : 'No payment recorded for this booking');
  }
  if (r.outcome === 'completed') {
    return r.platform === 'uber'
      ? dim('awaiting Uber', 'Uber sends the fare hours after the trip, in a separate payments report')
      : dim('no fare sent', `${sourceLabel(r.platform)} sent this booking without a fare`);
  }
  return underWay(r.status) ? dim('in progress', 'The trip has not ended') : dim(DASH, 'No fare on this booking');
}
const codeOf = (r, code) => `${sourceLabel(r.platform)} files this as \u201c${code}\u201d`;

function bookingTable(d, kind, narrowed) {
  const opens = (r) => r.external_id && r.is_booking !== false;
  const go = (r) => (opens(r) ? href('trip', r.platform, r.external_id) : null);
  /* Withheld (sent as null beside a count of fares) and never sent are two
     facts, and only the first is about the reader's role. */
  const money$ = num(d.revenue) != null ? money(d.revenue)
    : d.revenue === null && d.priced > 0 ? dim('not shown', HIDDEN)
      : dim(DASH, d.priced > 0 ? 'the total did not arrive' : 'no booking here has a fare');
  return tableFrom(d.rows, [
    /* tripTime, not a local formatter: every trips table in this product
       opens the car's replay of that day from the time. */
    { label: 'When', key: 'requested_at', render: (r) => tripTime(r.plate, r.requested_at) },
    /* The channel ON the row. A list that leaves it to a filter above looks
       like one channel's. */
    { label: 'Channel', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) },
    { label: 'Fleet', key: 'fleet_id', render: (r) => (r.fleet_id ? esc(fleetLabel(r.fleet_id)) : DASH) },
    { label: 'Driver', key: 'driver_name',
      render: (r) => (r.driver_ext_id
        ? `<a class="lnk" href="${href('driver', r.driver_ext_id)}"${r.filed_name ? ` title="${esc(`${sourceLabel(r.platform)} files this name as ${r.filed_name}`)}"` : ''}>${esc(r.driver_name || r.driver_ext_id)}</a>`
        : esc(r.driver_name || DASH)) },
    { label: 'Car', key: 'plate',
      render: (r) => (r.plate ? `<a class="lnk" href="${href('vehicle', r.plate)}">${esc(r.plate)}</a>` : DASH) },
    { label: 'From', key: 'pickup_addr',
      render: (r) => `<span title="${esc(r.pickup_addr || '')}">${esc(area(r.pickup_addr))}</span>` },
    { label: 'To', key: 'dropoff_addr',
      render: (r) => `<span title="${esc(r.dropoff_addr || '')}">${esc(area(r.dropoff_addr))}</span>` },
    { label: 'Km', key: 'distance_km', num: true,
      render: (r) => (r.distance_km == null ? DASH : Number(r.distance_km).toFixed(1)) },
    { label: 'Outcome', key: 'outcome', absent: kind === 'telematics' ? 'a tracker journey is a movement of the car, not a booking' : 'no channel says how these ended',
      /* The word is also the link: the whole row opens the booking, and a
         keyboard needs something to land on. A shape beside the word, never a
         colour alone. */
      render: (r) => {
        const w = outcomeWord(r.status, r.outcome);
        if (!w || r.is_booking === false) return dim(DASH, r.is_booking === false ? 'A tracker journey, not a booking' : 'No outcome filed');
        const words = `<span title="${esc(r.status ? codeOf(r, r.status) : '')}">${esc(w)}</span>`;
        const text = r.outcome === 'not_completed'
          ? `<span class="dlt dlt-negative" aria-hidden="true">▼</span> ${words}` : words;
        return opens(r) ? `<a class="lnk" href="${go(r)}">${text}</a>` : text;
      } },
    { label: 'Fare (gross)', key: 'price', num: true, absent: d.priced > 0 ? null : 'no booking here has a fare', render: fareCell },
    { label: 'Car type', key: 'product', absent: 'no row on this page names a car type',
      render: (r) => (r.product ? esc(carType(r.platform, r.product)) : dim(DASH, 'not filed')) },
    { label: 'Paid by', key: 'payment_type', absent: 'no row on this page says how it was paid',
      render: (r) => (r.payment_type ? `<span title="${esc(codeOf(r, r.payment_type))}">${esc(paidBy(r.platform, r.payment_type))}</span>` : dim(DASH, 'The booking says nothing about payment')) },
  ], { compact: true, rowMark: (r) => r.platform,
    onRow: (r) => { const to = go(r); if (to) location.hash = to; },
    foot: { requested_at: narrowed ? 'This search' : 'These dates', platform: esc(nounOf(kind, d.total)),
      distance_km: d.km == null ? DASH : `${fmt(Math.round(d.km))}`,
      outcome: kind === 'telematics' ? '' : `${fmt(d.completed)} completed`, price: money$ } });
}

/* How many finished bookings of these dates name no driver, by channel: their
   fare is in Gross Revenue and in nobody's pay until somebody finds out who
   drove. Said beside the list, because the way to them is the list's filter. */
export const noDriverWords = (x) => (x.n ? `${countOf(x.n, 'finished booking')} in these dates ${x.n === 1 ? 'names' : 'name'} no driver, so ${x.n === 1 ? 'its' : 'their'} money is in nobody\u2019s pay: ${x.by_channel.map((c) => `${sourceLabel(c.platform)} ${fmt(c.n)}`).join(', ')}.`
  : 'Every finished booking in these dates names its driver.');
function noDriverLine(x, show) {
  const p = keep(el('p', 'cap trips-nobody', esc(noDriverWords(x))));
  if (x.n) { const b = el('button', 'btn', 'Show them'); b.type = 'button'; b.onclick = show; p.append(' ', b); }
  return p;
}

/* ── the first line and the figures ────────────────────────────────────── */
function tripsGlance(root, K, d) {
  const { vHost, tilesHost } = glanceBand(root, windowNote(d.window?.from, d.window?.to));
  const failed = 'the figures for these dates did not load';
  const n = num(K?.trips) ?? d.total;
  const done = K ? num(K.completed_trips) : d.completed;
  const rev = num(K?.revenue), per = num(K?.avg_fare), priced = num(K?.priced_trips) ?? d.priced;
  const noFare = !K ? failed : priced > 0 ? HIDDEN : 'no booking in these dates carries a fare';
  const claim = !n ? 'No booking in these dates.'
    : `${countOf(n, 'booking')} in these dates; ${fmt(done)} became trips${K?.completion_pct != null ? ` (${pct(+K.completion_pct, 1)})` : ''}.`;
  const v = verdict(vHost, { claim,
    sub: rev != null && per != null ? `${T.GROSS_REVENUE} was ${money(rev)}: ${money(per)} for each booking that has a fare.` : n ? `${T.GROSS_REVENUE}: ${noFare}.` : null });
  const s = v.querySelector('.vdct-sub'); if (s) keep(s);
  if (!n) return;
  const { tiles } = bandTiles([
    { label: 'Bookings', value: fmt(n), sub: `${state.platform ? sourceLabel(state.platform) : 'every channel'}, however it ended`, hero: true },
    { label: 'Trips Completed', value: done == null ? null : fmt(done), sub: K?.completion_pct != null ? `${pct(+K.completion_pct, 1)} of bookings` : null },
    { label: 'Cancellation Rate', value: K?.cancel_pct == null ? null : pct(+K.cancel_pct, 1), sub: K ? `${fmt(K.cancelled_trips)} bookings` : null,
      to: href('cancellations'), who: false },
    { label: T.GROSS_REVENUE, value: rev == null ? null : money(rev), sub: `over ${fmt(priced)} bookings with a fare` },
    { label: REV_PER_TRIP, value: per == null ? null : money(per), sub: 'Gross Revenue ÷ bookings with a fare' },
    /* One figure a tile: "127 · 105" was two counts of two different things
       joined by a dot. "Active" always says of what and when. */
    { label: 'Active Drivers', value: K ? fmt(K.drivers) : null, sub: 'a booking in these dates' },
    { label: 'Active Cars', value: K ? fmt(K.vehicles) : null, sub: 'a booking in these dates' },
    { label: 'Bookings with a fare', value: fmt(d.priced), sub: `${share(d.priced, d.total)} of bookings` },
    { label: 'Average trip distance', value: num(K?.avg_km) == null ? null : `${Number(K.avg_km).toFixed(1)} km`,
      sub: K?.trips_with_distance != null ? `over ${fmt(K.trips_with_distance)} bookings` : null },
    { label: 'Tracker journeys', value: K?.telematics_journeys == null ? null : fmt(K.telematics_journeys), sub: 'seen by GPS, not bookings' },
    { label: 'Ride duration', na: RIDE_TIME() },
  ], { reasons: { 'Trips Completed': failed, 'Cancellation Rate': K ? 'no channel says how these ended' : failed,
    [T.GROSS_REVENUE]: noFare, [REV_PER_TRIP]: noFare, 'Active Drivers': failed, 'Active Cars': failed,
    'Average trip distance': K ? 'no booking carries a distance' : failed, 'Tracker journeys': K ? 'the tracker sent none in these dates' : failed } });
  glance(tilesHost, tiles);
}

/* ── the blocks under the table ────────────────────────────────────────── */
function tripsBlocks(root, d, K, daily, pay) {
  const g1 = el('div', 'grid g2'); root.append(g1);
  const endP = panel('Cancellations, by who ended the booking', 'Every booking that did not become a trip', 'trips-ended');
  const fareP = panel('Fare status', 'Whether each booking has a fare, and why not', 'trips-price');
  g1.append(endP.panel, fareP.panel);
  cancelledBy(endP.body, K);
  fareStatus(fareP.body, d);

  const payP = panel(`${T.GROSS_REVENUE} by payment method, and where that money sits`, 'Every booking of these dates, whether or not it was completed', 'trips-settle');
  root.append(payP.panel);
  byPayment(payP.body, pay);

  const g2 = el('div', 'grid g2'); root.append(g2);
  const p3 = panel('Bookings by day', 'Today is unfinished and drawn so', 'trips-daily');
  const p4 = panel('Cancellation Rate % by day', 'Cancelled bookings ÷ bookings, per Dubai day', 'trips-cancel');
  g2.append(p3.panel, p4.panel);
  const D = Array.isArray(daily) ? daily : [];
  /* Past three months the bars are weeks, then months; and a range that ended
     last month has no unfinished day in it. Both captions said otherwise. */
  const per = D.find((r) => +r.of_days > 1)?.grain;
  const says = (p, name, words) => { p.panel.querySelector('h3').textContent = name; const c = p.panel.querySelector('p.cap'); if (c) c.textContent = words; };
  const live = D.length && String(D[D.length - 1].last_day || D[D.length - 1].d).slice(0, 10) >= dubaiDay();
  says(p3, `Bookings by ${per || 'day'}`, live ? `${per ? `This ${per}` : 'Today'} is unfinished and drawn so` : `Every booking, on the ${per || 'day'} it was made`);
  says(p4, `Cancellation Rate % by ${per || 'day'}`, `Cancelled bookings ÷ bookings, per ${per || 'Dubai day'}`);
  if (!D.length) { empty(p3.body, 'The daily figures did not load.'); empty(p4.body, 'The daily figures did not load.'); }
  else {
    gapBars(p3.body, D, { x: 'd', y: 'trips', label: 'bookings', color: '--ink', gapKey: 'uncollected',
      gapLabel: 'not collected on this day', valueFmt: (v) => fmt(v) });
    const rate = D.map((r) => ({ d: r.d, rate: +r.trips && r.cancelled != null ? (100 * +r.cancelled) / +r.trips : null,
      none: !+r.trips || r.cancelled == null || r.uncollected }));
    gapBars(p4.body, rate, { x: 'd', y: 'rate', label: 'Cancellation Rate', color: '--grey', gapKey: 'none',
      gapLabel: 'no booking or no outcome on this day', valueFmt: (v) => pct(v, 1) });
    if (K && K.cancel_pct != null) p4.body.append(el('p', 'cap', esc(`${pct(+K.cancel_pct, 1)} over all these dates.`)));
  }

  const absHost = el('div'); root.append(absHost);
  /* Fifteen words at most in a cell: a longer reason is cut to its first
     words with the rest behind a button. */
  const onPage = (d.rows || []).length, timed = (d.rows || []).filter((r) => r.duration_s != null).length;
  absenceBand(absHost, [
    { label: 'Ride duration', hl: true, fig: null, none: 'Not totalled',
      why: timed ? `Only Bolt files it: ${fmt(timed)} of the ${fmt(onPage)} bookings on this page carry one.`
        : 'Only Bolt files it. Request to drop-off also counts the wait and the drive over.' },
    /* Late fares are Uber's. On another channel a completed trip with no fare
       is one nobody has promised. */
    state.platform && state.platform !== 'uber' ? { label: 'Completed trips with no fare', fig: fmt(Math.max(0, (num(d.unpriced_completed) || 0) - (num(d.unpriced_complimentary) || 0))),
      why: `${sourceLabel(state.platform)} filed the trip and no amount. Rides free of charge are not counted here.` }
    : { label: 'Fares on their way', fig: fmt(Math.max(0, (num(d.unpriced_completed) || 0) - (num(d.unpriced_complimentary) || 0))),
      why: 'Completed trips with no fare yet. Uber sends its fares hours after the trip.' },
    { label: `${T.NET_REVENUE} per booking`, fig: null, none: 'On its own page', html: true,
      why: `A fare here is before ${esc(T.PLATFORM_COMMISSION)}. What is left after it: <a class="lnk" href="${href('revenue')}">Revenue by platform</a>.` },
  ]);
}

/* The same five counts as Fleet activity, from the same answer. */
function cancelledBy(host, K) {
  if (!K) { empty(host, 'The outcomes of these dates did not load.'); return; }
  const n = num(K.trips) || 0, all = num(K.cancelled_trips) || 0;
  /* The rate's own denominator (api/server.js cancel_pct): the bookings that
     have an outcome. Divided by every booking, the foot of this table and the
     Cancellation Rate tile above it printed two shares of the same count. */
  const over = num(K.bookable_trips) ?? n;
  const rows = [
    ['Cancelled by rider', K.cancelled_by_rider], ['Offer not taken by the driver (Bolt)', K.declined_offers],
    ['Cancelled by driver', K.cancelled_by_driver], ['Cancelled, reason not given', K.cancelled_unsaid],
  ].map(([label, v]) => ({ label, n: num(v) || 0 })).filter((r) => r.n > 0);
  if (!all) { empty(host, n ? 'Every booking of these dates was completed or is under way.' : 'No booking in these dates.'); return; }
  const rest = all - rows.reduce((a, r) => a + r.n, 0);
  if (rest > 0) rows.push({ label: 'Not placed', n: rest });
  host.append(tableFrom(rows.sort((a, b) => b.n - a.n), [
    { label: 'Who ended it', key: 'label', render: (r) => esc(r.label) },
    { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: 'Share of bookings with an outcome', key: 'share', num: true, render: (r) => share(r.n, over) },
  ], { compact: true, cards: true, cardLead: 'label', foot: { label: 'Total cancelled', n: fmt(all), share: share(all, over) } }));
  const other = (num(K.other_outcome) || 0) + (num(K.no_outcome) || 0);
  if (other) host.append(el('p', 'cap', esc(`${countOf(other, 'more booking')} neither completed nor cancelled: under way, a split fare, or no outcome filed.`)));
  const p = el('p', 'cap');
  p.innerHTML = `<a class="lnk" href="${href('cancellations')}">Where and when bookings are cancelled</a>`;
  host.append(p);
}

/* Parts of a whole, and one part's own part indented under it. "Fare recovered
   from earnings 7" stood beside "Carries a fare 20,839" as if it were another
   group, when it is inside it. */
function fareStatus(host, d) {
  if (d.priced == null) { empty(host, 'The fare counts did not load.'); return; }
  const free = num(d.unpriced_complimentary) || 0;
  const rows = [
    { label: 'With a fare', n: d.priced },
    { label: 'of which taken from the driver statement', n: d.derived_fares, sub: true },
    { label: 'Cancelled, no charge', n: d.unpriced_cancelled },
    { label: 'Completed, fare not received yet', n: (num(d.unpriced_completed) || 0) - free },
    { label: 'Free of charge', n: free },
    { label: 'Cancelled and charged, amount not received yet', n: d.unpriced_but_charged },
    { label: 'Under way or another outcome, no fare', n: d.unpriced_open },
  ].filter((r) => num(r.n) > 0 || r.label === 'With a fare');
  host.append(tableFrom(rows, [
    { label: 'Fare', key: 'label', render: (r) => (r.sub ? `<span class="dim" style="padding-left:18px">${esc(r.label)}</span>` : esc(r.label)) },
    { label: 'Bookings', key: 'n', num: true, render: (r) => (r.sub ? dim(fmt(r.n)) : fmt(r.n)) },
    { label: 'Share', key: 'share', num: true, render: (r) => (r.sub ? '' : share(num(r.n), d.total)) },
  ], { compact: true, cards: true, cardLead: 'label', foot: { label: 'All bookings', n: fmt(d.total), share: d.total > 0 ? '100%' : DASH } }));
}

function byPayment(host, pay) {
  if (!pay) { empty(host, 'How riders paid did not load.'); return; }
  const { rows, total } = payLines(pay);
  if (!rows.length) { empty(host, 'No booking in these dates says how it was paid.'); return; }
  const why = (r) => (r.priced > 0 ? HIDDEN : 'no booking on this line has a fare');
  host.append(tableFrom(rows, [
    { label: 'Payment method', key: 'label', render: (r) => `<span${r.codes.length ? ` title="${esc(`Filed as ${r.codes.join(', ')}`)}"` : ''}>${esc(r.label)}</span>` },
    { label: 'Bookings', key: 'n', num: true, render: (r) => fmt(r.n) },
    { label: T.GROSS_REVENUE, key: 'revenue', num: true, absent: total.priced > 0 ? HIDDEN : 'no booking in these dates carries a fare',
      render: (r) => (r.revenue == null ? dim(DASH, why(r)) : money(r.revenue)) },
    { label: 'Where the money sits', key: 'where', render: (r) => esc(r.where) },
  ], { compact: true, cards: true, cardLead: 'label',
    foot: { n: fmt(total.n), revenue: total.revenue == null ? DASH : money(total.revenue) } }));
  host.append(el('p', 'cap', 'This is where each fare starts out, not what is still owed.'));
  const p = el('p', 'cap');
  p.innerHTML = `What is still owed today: <a class="lnk" href="${href('where')}">Where the money is</a>.`;
  host.append(p);
}
