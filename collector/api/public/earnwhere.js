/* WHERE THE MONEY WENT — the Earnings tab's per-platform account (FIX-STATUS EBD).
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-17, on a driver whose tiles did not add up: "build
   the breakdown and fix the labels". api/earnings_breakdown_routes.js answers
   per platform on each platform's own terms; this draws it, and leads each
   tile's sub-line with what that tile actually covers — the facts were in
   the sentences already, at the end, where the tile cuts them off.

   The tiles' FIGURES are not changed here. Net earnings still adds Bolt at
   its trip prices, before Bolt's commission — a rule every Bolt figure in the
   product shares. The tile says so in its first words, and the panel below
   it gives the total after commission beside it. (The quotes on Bolt
   bookings that never ran were counted too until FIX-STATUS BQP, 2026-12-17,
   which took them out of trip.price at the source.) */
import { el, esc, note, tableFrom, money, fmt, countOf, dateStr } from './ui.js';

const PLAT = { uber: 'Uber', bolt: 'Bolt', hotel: 'Hotel', yango: 'Yango' };
const shortWeek = (a, b) => `${dateStr(`${a}T12:00:00`).replace(/,? \d{4}$/, '')} – ${dateStr(`${b}T12:00:00`).replace(/,? \d{4}$/, '')}`;

/** Lead each tile's sub-line with what it covers. Mutates and returns tiles. */
export function relabelEarnTiles(tiles, b, k = {}) {
  if (!b || !b.total) return tiles;
  /* Only a tile that HAS a figure is led: on an absent one ('—') the sub-line
     is the reason it is absent, and a figure glued on front of it ("…by
     platform it is AED 9,034.43 — no platform statement covers this window")
     reads as a contradiction (test/arkiv_people, 2026-12-17). */
  const lead = (t, text) => {
    if (!t || !text || t.value == null || t.value === '\u2014' || t.value === '—') return;
    t.sub = `${text} \u2014 ${t.sub || ''}`.replace(/ \u2014 $/, '');
  };
  const net = tiles.find((t) => t.key === 'actual-earnings');
  if (net) {
    const parts = (b.total.parts || []).map((p) => (p.platform === 'uber' ? 'Uber after its fee'
      : p.platform === 'bolt' ? 'Bolt at its trip prices, before its commission'
        : p.platform === 'yango' ? 'Yango at its trip prices, before its commission'
          : `${PLAT[p.platform] || p.platform} at its fares`));
    lead(net, `${parts.join(' + ')}; `
      + `by platform it is ${money(b.total.earned)} (Where the money went)`);
  }
  const bank = tiles.find((t) => t.label === 'Bank collection');
  const payers = (k.reported_payout_platforms || []).map((p) => PLAT[p] || p);
  if (bank && payers.length) {
    const u = b.uber;
    lead(bank, `${payers.join(' and ')}\u2019s payouts only${u && payers.includes('Uber')
      ? `, dated in this window (${countOf(u.whole_weeks, 'whole week')}${u.cut_weeks ? `, ${u.cut_weeks} cut by it` : ''})` : ''}`
      + `${b.bolt ? '; Bolt pays the fleet weekly in one sum' : ''}${b.hotel ? '; the hotel channel files no payout' : ''}`);
  }
  const cash = tiles.find((t) => t.label === 'Cash in hand');
  if (cash && (b.cash_trips || []).length > 1) {
    lead(cash, b.cash_trips.map((c) => `${PLAT[c.platform] || c.platform} ${money(c.cash)}`).join(' + ')
      + (b.uber?.cash != null ? `, priced from the trips (Uber\u2019s own statement says ${money(b.uber.cash)})` : ''));
  }
  return tiles;
}

/** Draw the panel's body from the breakdown answer. */
export function drawWhereMoneyWent(host, b) {
  host.innerHTML = '';
  const t = b.total || {};
  /* The figures marked as figures (b.num): the focus pass (focus.js decide)
     keeps a block that carries one on the face, and this sentence IS the
     answer the panel exists to give — folded under ⓘ it would leave a table
     with no conclusion above it. */
  const parts = (t.parts || []).map((p) => `${PLAT[p.platform] || p.platform} <b class="num">${esc(money(p.earned))}</b> ${esc(p.basis)}`);
  host.append(el('p', 'where-lede', `The driver\u2019s work earned <b class="num">${esc(money(t.earned))}</b> in this window: ${parts.join('; ')}.`
    + (t.tile_net_earnings != null && Math.abs(t.difference || 0) >= 0.01
      ? ` The Net earnings tile reads ${esc(money(t.tile_net_earnings))}, ${esc(money(Math.abs(t.difference)))} ${t.difference > 0 ? 'more' : 'less'}: ${esc(t.why_different || '')}`
      : '')));

  if (b.uber) {
    const u = b.uber;
    host.append(el('h4', null, 'Uber \u2014 week by week, from its statements and its payouts'));
    const rows = u.weeks.map((w) => ({ ...w, _wk: shortWeek(w.week_start, w.week_end) }));
    host.append(tableFrom(rows, [
      { label: 'Week', key: 'week_start', render: (w) => `${esc(w._wk)}${w.whole ? '' : ` <small class="dim">${fmt(w.days_in)} of 7 days</small>`}` },
      { label: 'Riders paid', key: 'gross', num: true, render: (w) => (w.gross == null ? '\u2014' : esc(money(w.gross))) },
      { label: 'Uber\u2019s fee', key: 'fees', num: true, render: (w) => (w.fees == null ? '\u2014' : esc(money(-w.fees))) },
      { label: 'Driver\u2019s net', key: 'net', num: true, render: (w) => (w.net == null ? '\u2014' : esc(money(w.net))) },
      { label: 'Cash kept', key: 'cash', num: true, render: (w) => (w.cash == null ? '\u2014' : esc(money(w.cash))) },
      /* A whole week with no payout says none was FILED, and a week whose pay
         Uber reported as one 7-day figure says so beside it (CAL-M7): "none
         dated here" is the cut week's answer, and was printed for both. */
      { label: 'Paid to the bank', key: 'paid', num: true, render: (w) => (w.paid == null
        ? `<span class="ent-off">${w.whole ? 'none filed' : 'none dated here'}</span>`
        : esc(money(w.paid)) + (w.paid_basis === 'weekly' ? ' <small class="dim">one 7-day report</small>' : '')) },
      { label: 'Left over', key: 'residual', num: true, render: (w) => (w.residual == null ? '\u2014' : esc(money(w.residual))) },
      { label: 'Why', key: 'why', render: (w) => `<small>${esc(w.why || '')}</small>` },
    ]));
    /* NEVER A MEASURED ZERO FOR A LINE NOBODY FILED (CAL-M7). The running
       week is filed as the driver's net alone, so its riders' fares and
       Uber's fee are not in "riders paid" and "Uber kept": the sentence says
       which weeks it covers, and names the ones it does not, instead of
       printing AED 0.00 or a part of the window as the whole of it. */
    const noItem = u.unitemised_weeks || [];
    const noItemWords = noItem.map((w) => shortWeek(w.week_start, w.week_end)).join(', ');
    const grossLine = u.gross != null
      ? `riders paid ${esc(money(u.gross))}, Uber kept ${esc(money(u.fees))}${u.fee_pct != null ? ` (${esc(fmt(u.fee_pct, 1))}%)` : ''}`
        + (noItem.length ? ` over the weeks Uber has itemised (not ${esc(noItemWords)}, filed as the driver\u2019s net only so far)` : '') + ', '
      : noItem.length
        ? `Uber has not itemised the riders\u2019 fares and its fee for ${noItem.length === 1 ? 'the week' : 'the weeks'} of ${esc(noItemWords)} `
          + '\u2014 only the driver\u2019s net is filed so far; '
        : '';
    host.append(el('p', 'cap', !(u.weeks || []).length
      ? 'No Uber statement and no Uber payout is filed for the days in this window.'
      : `In all: ${grossLine}the driver\u2019s net ${u.net == null ? 'is not filed' : esc(money(u.net))}; `
        + `${u.cash == null ? 'no cash figure is filed' : `${esc(money(u.cash))} was kept in cash`} `
        + `and ${u.paid == null ? 'no Uber payout is filed for the days in this window' : `Uber paid ${esc(money(u.paid))} into the bank for the days in this window`}. `
        /* True of every whole week, whichever way its Left over goes
           (SIB2): tips, Salik and adjustments only ever ADD to a payout, so
           they are named for the weeks Uber paid more, and a week it paid
           less, or one whose cash exceeded its net, says so in its own row. */
        + 'A whole week closes on net less cash. Where Uber paid more, the rest is the tips, Salik and adjustments '
        + 'it pays on top; where it paid less, or the cash kept was more than the net, the week\u2019s row says so. '
        + 'A week the window cuts is paid in the window that holds the rest of it.'));
    /* The days no filed Uber statement covers — the running week's, and every
       day before Uber's statements begin on 9 February 2026 — are in the
       total from the trips themselves (EBD-OPEN, 2026-12-18): say so, with
       the three figures, so the Uber part above is not read as the weeks'
       statements alone. */
    const nf = u.unfiled;
    if (nf && nf.days) {
      host.append(el('p', 'cap', `On ${esc(countOf(nf.days, 'day'))} no filed Uber statement covers, the total takes Uber from the trips themselves: `
        + `riders paid ${esc(money(nf.fares))}${nf.fees != null ? `, less Uber\u2019s own fee on each trip from its payments report, ${esc(money(-nf.fees))}` : ''}`
        + ` \u2014 <b class="num">${esc(money(nf.valued))}</b> to the driver`
        + (nf.unreported ? `; ${esc(countOf(nf.unreported, 'trip'))} not in that report yet ${nf.unreported === 1 ? 'counts' : 'count'} at ${nf.unreported === 1 ? 'its' : 'their'} fare` : '')
        + ((u.weeks || []).some((w) => w.open) ? '. The running week\u2019s statement is filed when the week closes.' : '.')));
    }
  }

  if (b.bolt) {
    const o = b.bolt;
    host.append(el('h4', null, o.source === 'bolt_orders' ? 'Bolt \u2014 from Bolt\u2019s own orders' : 'Bolt \u2014 from the trips\u2019 prices'));
    if (o.source === 'bolt_orders') {
      const lines = [
        ['Rides finished', fmt(o.rides)],
        ['Ride prices, before Bolt\u2019s booking fee', money(o.price)],
        [`Bolt\u2019s commission${o.commission_pct != null ? ` (${fmt(o.commission_pct, 1)}%)` : ''}`, money(-o.commission)],
        ['Driver\u2019s share of the rides', money(o.net)],
        ...(o.fees?.n ? [[`No-show and cancellation fees (${fmt(o.fees.n)})`, money(o.fees.net)]] : []),
        ['Driver\u2019s Bolt earnings', money(o.earned)],
        [`\u2026 cash rides (${fmt(o.cash.rides)}): the driver kept the whole fare and the booking fee${o.cash.cash_discount ? ', less the rider\u2019s cash discount' : ''}`, money(o.cash.kept)],
        ['\u2026 Bolt takes its commission on those from the fleet\u2019s balance', money(-o.cash.commission_owed)],
        [`\u2026 in-app rides (${fmt(o.in_app.rides)}): the driver\u2019s share, held by Bolt`, money(o.in_app.net)],
        ['Bolt owes the fleet for this work (in-app share less the cash rides\u2019 commission)', money(o.owed_to_fleet)],
      ];
      host.append(tableFrom(lines.map(([a, v]) => ({ a, v })), [
        { label: 'Line', key: 'a', render: (x) => esc(x.a) }, { label: 'AED', key: 'v', num: true, render: (x) => esc(x.v) },
      ]));
      host.append(el('p', 'cap', 'Bolt states the price, its commission and the driver\u2019s share on every order. On a cash ride the driver '
        + 'keeps the whole fare and Bolt books its commission against the fleet\u2019s balance; on an in-app ride Bolt keeps the commission and '
        + 'owes the rest. Bolt pays the FLEET weekly, in one sum for every driver \u2014 there is no Bolt payout per driver to show.'));
    } else {
      /* The fees Bolt charged count with the rides here (FIX-STATUS BQP), so
         the sentence names them, and the sum the lede shows. */
      host.append(note(`${fmt(o.rides)} finished rides at ${money(o.price)}`
        + (o.fees?.charged ? ` and ${countOf(o.fees.n, 'cancellation or no-show fee')} Bolt charged, ${money(o.fees.charged)} \u2014 ${money(o.earned)} in all` : '')
        + `: ${o.why}.`, 'warn'));
    }
    /* Since FIX-STATUS BQP no figure counts a quote; this only says what
       was left out, so it is a plain note, not a warning. */
    if (o.quoted_not_run?.amount > 0) {
      host.append(note(`${countOf(o.quoted_not_run.bookings, 'Bolt booking')} that never ran carried a price quoted to the rider, `
        + `${money(o.quoted_not_run.amount)} in all. Bolt charged nothing on them, so no figure here counts it.`));
    }
  }

  /* Yango, on the basis the Net earnings tile adds it on (CAL-M4): the
     bookings' prices, before Yango's commission. */
  if (b.yango) {
    const y = b.yango;
    host.append(el('h4', null, 'Yango'));
    host.append(el('p', 'cap', `${countOf(y.rides, 'completed booking')} at ${esc(money(y.fares))}`
      + (y.fees_n ? ` and ${countOf(y.fees_n, 'cancellation fee')}, ${esc(money(y.fees))} \u2014 ${esc(money(y.earned))} in all` : '')
      + ', the bookings\u2019 prices, before Yango\u2019s commission: the same basis the Net earnings tile adds them on.'));
  }

  if (b.hotel) {
    host.append(el('h4', null, 'Hotel'));
    host.append(el('p', 'cap', `${countOf(b.hotel.rides, 'booking')} at ${esc(money(b.hotel.fares))}, the bookings\u2019 prices. `
      + 'The hotel channel files no statement and no payout, and reports no commission.'));
  }
}
