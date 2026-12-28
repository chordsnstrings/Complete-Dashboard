/* WHAT THE PLATFORMS' OWN STATEMENTS SAY about one driver (FIX-STATUS EBD;
   rebuilt in Stage 5).
   ─────────────────────────────────────────────────────────────────────────
   api/earnings_breakdown_routes.js answers per platform on each platform's own
   terms. This panel used to open with a total of its own ("The driver's work
   earned AED ..."), beside the tab's Net Revenue and not equal to it: the
   weekly statement leaves tips and tolls out, and files whole weeks. One
   driver, two totals, one tab (the UI audit, driver-earnings 3). The total is
   gone. What stays is what no other panel has: Uber's weeks, with the cash the
   driver kept and what was settled, and Bolt's own order arithmetic.

   A platform the driver took no trip on is not drawn. The page says "No Bolt
   trips with a fare in these dates" once, under the income statement. The old
   Bolt line read "0 finished rides at —: some completed Bolt rides ..." */
import { el, esc, note, tableFrom, statement, money, fmt, countOf, dateStr } from './ui.js';
import { T } from './terms.js';
import { hides, NOT_SHOWN } from './access.js';

const day = (iso) => dateStr(`${iso}T12:00:00`).replace(/,? \d{4}$/, '');
const shortWeek = (a, b) => `${day(a)} \u2013 ${day(b)}`;
const some = (...xs) => xs.some((x) => Number(x));

/* Is there anything of theirs to draw: the caller leaves the panel out
   otherwise, instead of an empty one. */
export const hasPlatformStatements = (b) => Boolean(b && ((b.uber?.weeks || []).some((w) => some(w.gross, w.net, w.paid, w.cash))
  || some(b.uber?.unfiled?.valued) || some(b.bolt?.rides, b.bolt?.price, b.bolt?.fees?.n, b.bolt?.quoted_not_run?.amount)));

export function drawPlatformStatements(host, b) {
  host.innerHTML = '';
  if (b.uber && ((b.uber.weeks || []).some((w) => some(w.gross, w.net, w.paid, w.cash)) || some(b.uber.unfiled?.valued))) {
    const u = b.uber;
    host.append(el('h4', null, 'Uber, week by week'));
    const rows = (u.weeks || []).filter((w) => some(w.gross, w.net, w.paid, w.cash)).map((w) => ({ ...w, _wk: shortWeek(w.week_start, w.week_end) }));
    const n = (v) => (v == null ? '\u2014' : esc(money(v)));
    const total = (k) => (rows.every((w) => w[k] == null) ? '\u2014' : n(Math.round(rows.reduce((a, w) => a + (Number(w[k]) || 0), 0) * 100) / 100));
    if (rows.length) {
      host.append(tableFrom(rows, [
        { label: 'Week', key: 'week_start', render: (w) => `${esc(w._wk)}${w.whole ? '' : ` <small class="dim">${fmt(w.days_in)} of 7 days</small>`}` },
        { label: T.GROSS_REVENUE, key: 'gross', num: true, render: (w) => n(w.gross) },
        { label: T.PLATFORM_COMMISSION, key: 'fees', num: true, render: (w) => (w.fees == null ? '\u2014' : n(-w.fees)) },
        { label: 'After commission', key: 'net', num: true, render: (w) => n(w.net) },
        { label: 'Cash kept', key: 'cash', num: true, render: (w) => n(w.cash) },
        /* A week with no payout row: a whole week has none filed; a cut week's
           is dated in the window that holds the rest of it, and nobody may
           read that as a payout Uber never filed. */
        { label: 'Settled', key: 'paid', num: true, render: (w) => (w.paid == null
          ? `<span class="ent-off">${w.whole ? 'none filed' : 'none dated here'}</span>`
          : n(w.paid) + (w.paid_basis === 'weekly' ? ' <small class="dim">one 7-day report</small>' : '')) },
        { label: 'Left over', key: 'residual', num: true, render: (w) => (w.residual == null ? '\u2014' : n(w.residual)) },
        { label: 'Why', key: 'why', render: (w) => `<small>${esc(w.why || '')}</small>` },
      ], { cards: true, cardLead: 'week_start', foot: rows.length > 1 ? { week_start: 'Total', gross: total('gross'),
        fees: rows.every((w) => w.fees == null) ? '\u2014' : n(-rows.reduce((a, w) => a + (Number(w.fees) || 0), 0)), net: total('net'), cash: total('cash'), paid: total('paid'), residual: total('residual'), why: '' } : null }));
    } else host.append(el('p', 'cap', 'No Uber statement and no Uber payout is filed for these dates.'));
    const noItem = u.unitemised_weeks || [];
    if (noItem.length) {
      host.append(el('p', 'cap', `Uber has filed only the driver\u2019s net so far for ${noItem.length === 1 ? 'the week' : 'the weeks'} of `
        + `${esc(noItem.map((w) => shortWeek(w.week_start, w.week_end)).join(', '))}: its fares and its commission come later.`));
    }
    host.append(el('p', 'cap', 'These are Uber\u2019s own weekly statements. The income statement above is worked out trip by trip and adds tips and tolls, so the two are not the same total. '
      + 'Settled more than net less cash means Uber paid tips, Salik or corrections on top; less means the row says why.'));
    /* Days no filed statement covers, taken from the trips. */
    const nf = u.unfiled;
    if (nf && nf.days) {
      host.append(el('p', 'cap', `${esc(countOf(nf.days, 'day'))} with no statement yet: ${esc(money(nf.fares))} of fares`
        + `${nf.fees != null ? `, less ${esc(money(-nf.fees))} of commission on the trips themselves` : ''}, <b class="num">${esc(money(nf.valued))}</b>.`
        + (nf.unreported ? ` ${esc(countOf(nf.unreported, 'trip'))} not in Uber\u2019s payments report yet ${nf.unreported === 1 ? 'counts at its' : 'count at their'} fare.` : '')
        + ((u.weeks || []).some((w) => w.open) ? ' The running week\u2019s statement is filed when the week closes.' : '')));
    }
  }

  if (b.bolt && some(b.bolt.rides, b.bolt.price, b.bolt.fees?.n, b.bolt.quoted_not_run?.amount)) {
    const o = b.bolt;
    host.append(el('h4', null, o.source === 'bolt_orders' ? 'Bolt, from its own orders' : 'Bolt, from the trips\u2019 prices'));
    if (o.source === 'bolt_orders') {
      const fees = o.fees?.n ? { label: `Plus no-show and cancellation fees (${fmt(o.fees.n)})`, value: money(o.fees.net), note: 'after Bolt\u2019s part' } : null;
      host.append(statement([
        { label: `${T.GROSS_REVENUE}, ${countOf(o.rides, 'ride')}`, value: money(o.price), note: 'the ride prices, before Bolt\u2019s booking fee' },
        { label: `Less ${T.PLATFORM_COMMISSION}`, value: money(-o.commission), note: o.commission_pct != null ? `${fmt(o.commission_pct, 1)}% of the prices` : '' },
        fees,
        { label: 'After commission', value: money(o.earned), kind: 'sub' },
        /* Operations reads what a driver earned and not the cash he held: the
           whole Earnings tab stopped on this line for them (2026-12-28). */
        ...(!o.cash ? [{ label: 'Kept by the driver on cash rides', na: hides('CASH') ? NOT_SHOWN : 'Bolt\u2019s orders do not say', kind: 'of' }] : [{ label: `Kept by the driver on ${countOf(o.cash.rides, 'cash ride')}`, value: money(o.cash.kept), kind: 'of', note: `the whole fare and the booking fee${o.cash.cash_discount ? ', less the rider\u2019s cash discount' : ''}` },
        { label: 'Bolt\u2019s commission on them', value: money(-o.cash.commission_owed), kind: 'of', note: 'taken from the fleet\u2019s balance at Bolt' }]),
        { label: `Held by Bolt for ${countOf(o.in_app.rides, 'ride')} paid in the app`, value: money(o.in_app.net), kind: 'of', note: 'after its commission' },
        { label: 'Bolt owes the fleet for this work', value: money(o.owed_to_fleet), kind: 'total', note: 'paid weekly, in one sum for every driver' },
      ]));
    } else {
      host.append(note(`${countOf(o.rides, 'finished ride')} at ${money(o.price)}`
        + (o.fees?.charged ? ` and ${countOf(o.fees.n, 'cancellation or no-show fee')} Bolt charged, ${money(o.fees.charged)}: ${money(o.earned)} in all` : '')
        + `. ${o.why ? `${o.why.charAt(0).toUpperCase()}${o.why.slice(1)}.` : ''}`, 'warn'));
    }
    if (o.quoted_not_run?.amount > 0) {
      host.append(note(`${countOf(o.quoted_not_run.bookings, 'Bolt booking')} that never ran carried a price quoted to the rider, `
        + `${money(o.quoted_not_run.amount)} in all. Bolt charged nothing on them, so no figure here counts it.`));
    }
  }
}
