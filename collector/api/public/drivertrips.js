/* A DRIVER'S TRIPS TAB (#driver/<id>/trips): the bookings behind the totals.
   ══════════════════════════════════════════════════════════════════════════
   The audit of 2026-12-24 (driver-trips, six issues) called it "a database
   export": the codes as filed ("pick_and_drop", "cash-driver", "COMPLETED"),
   addresses of 80 characters that made rows three lines tall, no total, a
   "Minutes" column that ran from the request and did not say so, "Pay" for the
   payment method and "Fare" for the revenue, and the rides the seat sensor saw
   mixed in with the bookings, under a provider's name.

   What stands now, and why:

   1. THE TOTALS ARE THE OTHER TABS' OWN. Bookings, Trips Completed, Gross
      Revenue and distance come from /api/driver/kpis, the reading Overview,
      Activity and Earnings use, and not from adding up the rows drawn here:
      only the newest rows are loaded, and a sum of a page is not a total.
   2. THE WORDS ARE THE FLEET LIST'S (trips.js, bookingwords.js, cartypes.js):
      one outcome, one way of paying and one reason for a missing fare has one
      name on both lists. The code itself is on hover.
   3. AN AREA, NOT AN ADDRESS. The server's placed area where it has one, or the
      community in the address; the whole address is on hover.
   4. UNAUTHORIZED TRIPS ARE NOT BOOKINGS. No booking says who drove, so they
      are counted in one line that leads to their own tab, where each is
      argued. Their rows, their distance and their estimate live there. */
import { el, esc, panel, loading, tableFrom, tripTime, entity, sourceLabel, money, fmt, countOf, plural,
  glance, glanceBand, pageFoot, dateStr, UBER_FARE } from './ui.js';
import { qAll, href, windowLabel, currentGen, alive } from './data.js';
import { say, splitAbsent, notMeasured } from './drivermoney.js';
import { fareCell, area } from './trips.js';
import { outcomeWord, paidBy, payLineOf } from './bookingwords.js';
import { carType } from './cartypes.js';
import { T } from './terms.js';
import { unlessWithheld } from './access.js';

const PAGE = 200;
const DASH = '\u2014';
const dim = (words, why) => `<span class="dim"${why ? ` title="${esc(why)}"` : ''}>${esc(words)}</span>`;
const codeOf = (r, code) => `${sourceLabel(r.platform)} files this as \u201c${code}\u201d`;

/* Minutes from the request to the drop-off. duration_s first, because it is the
   provider's own figure where one exists. Null and not nought when the trip has
   no drop-off time: "we do not know how long" is not "no time". */
function minutesOf(r) {
  if (r.duration_s) return Math.round(r.duration_s / 60);
  const ms = Date.parse(r.ended_at) - Date.parse(r.requested_at);
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 60000) : null;
}

/* A FARE THAT HAS NOT COME YET. Uber sends the fare apart from the trip, but it
   does say what the DAY paid. The cell says which money the ride is part of and
   never divides it: the trips of a day are not equal, and Uber has never stated
   a figure per trip (sql/schema_v58.sql says what inventing one cost). */
function revenueCell(r, dayMoney) {
  if (r.has_fare || r.outcome !== 'completed' || r.platform !== 'uber') return fareCell(r);
  const d = dayMoney.get(`${r.platform}|${r.local_day}`);
  if (d && d.grain_reason) return dim('awaiting Uber', `Uber sends the fare apart from the trip. Of this day\u2019s money: ${d.grain_reason}`);
  if (!d || d.earnings == null) return dim('awaiting Uber', 'Uber sends the fare apart from the trip, and no statement covers this day yet');
  const n = d.trips || 1;
  return dim(`part of ${money(d.earnings, 'AED', 2)} paid that day`, `Uber has not sent this trip\u2019s fare yet. It paid ${money(d.earnings, 'AED', 2)} for the ${countOf(n, 'trip')} of ${
    dateStr(r.local_day)}, after its commission. That is not split between the trips: they are not equal, and Uber states no figure per trip.`);
}

export async function renderDriverTrips(root, id) {
  const gen = currentGen();
  const wait = el('div'); root.append(wait); loading(wait);
  const nope = (e) => { if (e?.name === 'WithheldError') throw e; return { _err: e }; };
  const [k, first, mix, un] = await Promise.all([
    qAll('/api/driver/kpis', { id }).catch(nope), qAll('/api/driver/trips', { id, limit: PAGE }),
    qAll('/api/driver/mix', { id }).catch(nope),
    unlessWithheld(qAll('/api/driver/unauthorized', { id }), (e) => ({ withheld: e.message })).catch(() => null)]);
  if (!alive(gen)) return;
  wait.remove();
  const rows = [...(first.rows || [])];
  let total = first.total ?? rows.length;
  const dayMoney = new Map();
  const addDays = (r) => (r.days || []).forEach((d) => dayMoney.set(`${d.platform}|${d.day}`, d));
  addDays(first);

  /* ── the totals ────────────────────────────────────────────────────────── */
  const known = k && !k._err, n = known ? Number(k.bookings ?? k.trips) || 0 : total;
  const cash = mix && !mix._err ? (mix.payment || []).filter((p) => payLineOf(p.label) === 'cash').reduce((a, p) => a + (+p.n || 0), 0) : null;
  const said = mix && !mix._err ? (mix.payment || []).filter((p) => !/^unknown$/i.test(String(p.label || ''))).reduce((a, p) => a + (+p.n || 0), 0) : 0;
  const gone = 'the totals could not be read just now';
  let missing = [];
  if (n) {
    const band = glanceBand(root, windowLabel());
    const { shown, absent } = splitAbsent([
      known && !k.outcome_n ? { label: 'Trips Completed', na: 'no platform here says how a booking ended' } : known ? { label: 'Trips Completed', hero: true, who: false, value: fmt(k.completed), sub: `of ${countOf(n, 'booking')}` } : { label: 'Trips Completed', na: gone },
      known && k.revenue != null && Number(k.priced_trips) > 0 ? { label: T.GROSS_REVENUE, value: money(k.revenue), sub: `${fmt(k.priced_trips)} of ${countOf(n, 'booking')} with a fare` }
        : { label: T.GROSS_REVENUE, na: known ? (k.revenue == null && Number(k.priced_trips) > 0 ? 'amounts are not shown to your role' : 'no booking in these dates carries a fare yet') : gone },
      known && Number(k.trips_with_distance) > 0 ? { label: 'Distance', value: `${fmt(k.km)} km`, sub: Number(k.trips_with_distance) < n ? `${fmt(k.trips_with_distance)} of ${countOf(n, 'booking')} measured` : 'every booking measured' }
        : { label: 'Distance', na: known ? 'no booking in these dates carries a distance' : gone },
      cash == null ? { label: 'Paid in cash', na: gone } : said ? { label: 'Paid in cash', value: countOf(cash, 'booking'), sub: 'to the driver' }
        : { label: 'Paid in cash', na: 'no booking in these dates says how it was paid' },
    ]);
    band.vHost.remove();
    glance(band.tilesHost, shown);
    missing = absent;
  }

  /* ── the list ──────────────────────────────────────────────────────────── */
  const p = panel('Bookings, newest first', null, 'driver-trips'); root.append(p.panel);
  if (!rows.length) p.body.append(say('No booking in these dates. Choose wider dates to see the work.'));
  else list(p.body, { id, rows, dayMoney, addDays, k: known ? k : null, n, total: () => total, setTotal: (t) => { total = t; } });

  /* ── and the rides nobody booked ───────────────────────────────────────── */
  const u = panel('Unauthorized trips', null, 'driver-trips-unauth'); root.append(u.panel);
  const att = un?.attributed, cov = un?.coverage, shared = Number(un?.also_a_candidate?.total) || 0;
  const go = `<a class="lnk" href="${href('driver', id, 'unauthorized')}">Unauthorized trips tab</a>`;
  const line = (html) => { const c = say(''); c.innerHTML = html; u.body.append(c); };
  if (un?.withheld) line(`${esc(un.withheld)}`);
  else if (!att || !att.rows) line(`The list could not be loaded just now. That says nothing about this driver: the request failed. Try the ${go}.`);
  else if (cov && cov.days_with_data === 0) line('No seat sensor watched this driver\u2019s cars in these dates, so nothing was looked at. This is not a clean record.');
  else if (!att.total && !shared) line('None is linked to this driver, on the days the seat sensor watched.');
  else line(`${att.total ? `<b>${esc(countOf(att.total, 'ride'))}</b> with a passenger and no booking ${plural(att.total, 'is', 'are')} linked to this driver` : 'No ride is linked to this driver alone'}${
    shared ? `, and ${esc(countOf(shared, 'more', 'more'))} to this driver or somebody else` : ''}. No booking says who drove, so they are not in the list above. See the ${go}.`);

  notMeasured(root, missing);
  pageFoot({ colophon: [windowLabel(), countOf(n, 'booking')] }, root);
}

function list(host, S) {
  const { id, rows, dayMoney, k } = S;
  const bar = el('div', 'toolbar');
  bar.innerHTML = `<input type="search" aria-label="Find a booking" placeholder="Find by place, car, outcome or payment\u2026"><span class="cap" role="status"></span>`;
  const [box, count] = bar.children;
  const table = el('div'); host.append(bar, table);
  const words = (r) => [r.pickup_area, r.pickup_addr, r.dropoff_area, r.dropoff_addr, r.plate, sourceLabel(r.platform), outcomeWord(r.status, r.outcome), paidBy(r.platform, r.payment_type),
    carType(r.platform, r.product), r.local_day, r.external_id].filter(Boolean).join(' ').toLowerCase();
  const place = (a, addr) => `<span title="${esc(addr || 'no address on the booking')}">${esc(a || area(addr))}</span>`;
  const more = async (limit) => {
    const next = await qAll('/api/driver/trips', { id, limit, offset: rows.length });
    rows.push(...(next.rows || [])); S.addDays(next); if (next.total != null) S.setTotal(next.total);
    return (next.rows || []).length;
  };
  const draw = () => {
    const term = box.value.trim().toLowerCase();
    const shown = term ? rows.filter((r) => words(r).includes(term)) : rows;
    const total = S.total(), part = rows.length < total;
    count.textContent = term ? `${countOf(shown.length, 'booking')} found` : part ? `${fmt(rows.length)} newest of ${countOf(total, 'booking')}` : countOf(total, 'booking');
    table.innerHTML = '';
    if (!shown.length) { table.append(say(`No booking of these dates matches \u201c${term}\u201d.`)); return; }
    const any = shown.some((r) => r.price != null || dayMoney.get(`${r.platform}|${r.local_day}`)?.earnings != null);
    const add = (f) => shown.reduce((a, r) => a + (Number(f(r)) || 0), 0);
    /* The total row is the whole of the dates and says so. Under a search it
       is the rows found, which are then all loaded. */
    const foot = term ? { requested_at: 'This search', platform: countOf(shown.length, 'booking'), distance_km: fmt(add((r) => r.distance_km)), outcome: `${fmt(shown.filter((r) => r.outcome === 'completed').length)} completed`,
      price: shown.some((r) => r.price != null) ? money(add((r) => (r.has_fare ? r.price : 0))) : DASH }
      : k ? { requested_at: 'All these dates', platform: countOf(S.n, 'booking'), distance_km: k.km == null ? DASH : fmt(k.km), outcome: k.outcome_n ? `${fmt(k.completed)} completed` : DASH, price: k.revenue == null ? DASH : money(k.revenue) } : null;
    table.append(tableFrom(shown.map((r) => ({ ...r, minutes: minutesOf(r) })), [
      { label: 'Requested', key: 'requested_at', render: (r) => tripTime(r.plate, r.requested_at) },
      { label: 'Platform', key: 'platform', render: (r) => esc(sourceLabel(r.platform)) },
      { label: 'Car', key: 'plate', render: (r) => (r.plate ? entity('vehicle', r.plate, r.plate) : dim(DASH, 'the booking names no car')) },
      { label: 'From', key: 'pickup_area', render: (r) => place(r.pickup_area, r.pickup_addr) },
      { label: 'To', key: 'dropoff_area', render: (r) => place(r.dropoff_area, r.dropoff_addr) },
      { label: 'Distance (km)', key: 'distance_km', num: true, render: (r) => (r.distance_km == null ? dim(DASH, 'no distance on the booking') : Number(r.distance_km).toFixed(1)) },
      /* From the request, not from the pick-up: Uber and the hotels file no
         pick-up time, so the drive to the rider is inside it. */
      { label: 'Request to drop-off (min)', key: 'minutes', num: true, absent: 'no booking here carries a drop-off time',
        render: (r) => (r.minutes == null ? dim(DASH, 'no drop-off time on the booking') : fmt(r.minutes)) },
      { label: 'Service', key: 'product', absent: 'no booking here names a service', render: (r) => (r.product ? esc(carType(r.platform, r.product)) : dim(DASH, 'not filed')) },
      { label: 'Paid by', key: 'payment_type', absent: 'no booking here says how it was paid',
        render: (r) => (r.payment_type ? `<span title="${esc(codeOf(r, r.payment_type))}">${esc(paidBy(r.platform, r.payment_type))}</span>` : dim(DASH, 'the booking says nothing about payment')) },
      { label: 'Outcome', key: 'outcome', sortValue: (r) => outcomeWord(r.status, r.outcome), render: (r) => {
        const w = outcomeWord(r.status, r.outcome);
        if (!w) return dim(DASH, 'no outcome filed');
        const text = `${r.outcome === 'not_completed' ? '<span class="dlt dlt-negative" aria-hidden="true">\u25bc</span> ' : ''}<span title="${esc(r.status ? codeOf(r, r.status) : '')}">${esc(w)}</span>`;
        return r.external_id ? `<a class="lnk" href="${href('trip', r.platform, r.external_id)}">${text}</a>` : text;
      } },
      /* tableFrom drops a column that is blank in every row; with a day's money
         held, the cells are not blank and the column stays. */
      { label: T.GROSS_REVENUE, key: 'price', num: true, absent: any ? null : UBER_FARE, render: (r) => revenueCell(r, dayMoney) },
    ], { compact: true, sortable: true, sortId: 'dtrips', defaultSort: { key: 'requested_at', dir: 'desc' }, rowMark: (r) => r.platform, foot,
      onRow: (r) => { if (r.external_id) location.hash = href('trip', r.platform, r.external_id); } }));
    if (part && !term) {
      const b = el('button', 'btn', `Show ${fmt(Math.min(PAGE, total - rows.length))} more`);
      b.onclick = async () => { b.disabled = true; b.textContent = 'Loading\u2026'; try { await more(PAGE); draw(); } catch { b.disabled = false; b.textContent = 'Could not load more. Try again'; } };
      table.append(b);
    }
  };
  /* A search is over ALL the bookings of these dates, so the rows not loaded
     yet are fetched first: "nothing found" over a part of them would be a
     false answer. */
  let timer = null, busy = false;
  box.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (busy) return;
      if (box.value.trim() && rows.length < S.total()) {
        busy = true; count.textContent = 'Reading every booking of these dates\u2026';
        try { while (rows.length < S.total() && (await more(1000))); } catch { count.textContent = 'Not every booking could be read. Try again'; busy = false; return; }
        busy = false;
      }
      draw();
    }, 180);
  };
  draw();
}
