/* CARD-MACHINE PAYMENTS — Network International (FIX-STATUS CARD-1).
   ─────────────────────────────────────────────────────────────────────────
   Two drawings of api/card_routes.js:

     cardMachineDriver  the driver money tab: every card payment on record
                        for this person, each with its terminal (the
                        operator: "in driver's history, the terminal ID should
                        be there so that we can trace back"), and each terminal
                        they used with its first and last day;
     cardMachineFleet   the Deposits page: the fleet by month, the payments
                        with no driver named (by machine), and the Emirates
                        IDs not placed on anybody yet: card_review.js, a panel of its own.

   Both say, every time, that these payments are NOT yet taken off the cash a
   driver holds: that is phase 3 (FIX-STATUS CARD-3), after the operator has
   seen a before-and-after per driver. A negative amount is a chargeback and
   is labelled as one; the operator: the fare "usually comes back". */
import { el, esc, note, tableFrom, kpiRow, dtStr, dateStr, dayStr, countOf, fmt, entity } from './ui.js';
import { api } from './data.js';
import { aed } from './deposit_core.js';
import { dubaiDay } from './tz.js';

const dayBefore = () => dubaiDay(Date.now() - 864e5);

const span = (a, b) => (a && b && a !== b ? `${dateStr(a)} to ${dateStr(b)}` : (a || b ? dateStr(a || b) : '—'));
/* A refund is stored as a negative payment. Under a heading that already says
   refunded, the minus sign said it twice (audit of 2026-12-24). */
const refunded = (v) => (v == null ? v : Math.abs(Number(v)));
const monthOf = (ym) => (/^\d{4}-\d{2}$/.test(ym || '') ? dateStr(`${ym}-01`).replace(/^\d+ /, '') : (ym || '—'));
const money = (v) => (v == null ? '<span class="ent-off" title="Not shown to your role">—</span>' : esc(aed(v)));
const amountCell = (r) => (r.amount == null ? money(null)
  : r.amount < 0 ? `${esc(aed(r.amount))} <span class="dim">· refunded to cardholder</span>` : esc(aed(r.amount)));

function readNotes(host, c) {
  if (c.failed) {
    host.append(note(`The last read of the card-payments sheet, at ${dtStr(c.failed.at)} Dubai, was ${c.failed.status === 'held' ? 'held back' : 'refused'}: `
      + `${c.failed.why || c.failed.status}. ${c.read_at ? `What is shown is from the last good read, ${dtStr(c.read_at)}.` : ''}`, 'warn'));
  }
}
/* CARD-2: a day against that day's cash trips, in words. */
const STATUS = {
  covered: () => 'covered by the fares collected',
  covered_with_day_before: () => 'covered with the day before (a fare before midnight, paid after)',
  over: (r) => `over the fares collected by ${aed(r.over_by)}`,
  no_cash_trips: () => 'no cash or card-machine fare that day or the day before',
};
const statusCell = (r) => {
  const t = (STATUS[r.status] || (() => '—'))(r);
  return r.status === 'over' || r.status === 'no_cash_trips' ? `<strong>${esc(t)}</strong>` : `<span class="dim">${esc(t)}</span>`;
};
/* Cash trips, and the hotel's pos-driver fares (paid on the driver's own
   card machine) where there are any. */
const cashCell = (r) => (r.cash == null ? money(null)
  : `${esc(aed(r.cash))} <span class="dim">· ${fmt(r.cash_trips)} cash</span>`
    /* CARD-3 review: a cash trip with no fare on record is counted, never
       valued as AED 0 — the cash shown is then a floor. */
    + (r.cash_unvalued ? ` <span class="dim">(${fmt(r.cash_unvalued)} with no fare on record yet)</span>` : '')
    + (r.pos_trips ? `<br>${esc(aed(r.pos))} <span class="dim">· ${fmt(r.pos_trips)} on the card machine (hotel)</span>` : ''));
/* Driver cells go through entity() inline (test/interlinking.test.mjs rule 3):
   a driver with no id degrades to plain text, never to a broken link; a
   person opens at p<id>. */

const sourceLine = (c) => `From the Network International card-payments sheet, last read ${c.read_at ? dtStr(c.read_at) : '—'}`
  + `${c.covers_to ? `; it runs to ${c.covers_to}` : ''}. From 1 Aug 2026 these payments are taken off the cash he holds.`;

export async function cardMachineDriver(host, prof) {
  host.innerHTML = '';
  if (prof?.person_id == null) {
    host.append(note('No card payments can be shown: this account has not been placed on a person, and a card payment is '
      + 'placed on a person by their Emirates ID.', 'warn'));
    return;
  }
  let c;
  try { c = await api(`/api/card/driver?person=${encodeURIComponent(prof.person_id)}`); }
  catch (e) { host.append(note(`The card payments could not be read: ${e.message}`, 'bad')); return; }
  readNotes(host, c);
  if (c?.why) { host.append(note(c.why, 'warn')); return; }
  const t = c.totals || {};
  host.append(kpiRow([
    { label: 'Card payments', value: t.net == null ? '—' : aed(t.net), sub: `${fmt(t.payments)} payments, ${span(t.first_day, t.last_day)}` },
    { label: 'Refunded to cardholders', value: t.chargebacks == null ? '—' : aed(refunded(t.chargebacks)),
      sub: t.chargeback_n ? `${countOf(t.chargeback_n, 'payment')} taken back` : 'none on record' },
    { label: 'Terminals used', value: fmt((c.terminals || []).length), sub: (c.terminals || []).slice(0, 3).map((x) => x.terminal_id).join(', ') || '—' },
  ]));
  if ((c.terminals || []).length) {
    host.append(el('h4', 'subhead', 'Terminals — when each was in this driver’s hands'));
    host.append(tableFrom(c.terminals, [
      { label: 'Terminal', key: 'terminal_id' },
      { label: 'Payments', key: 'payments', num: true },
      { label: 'Amount', key: 'net', num: true, render: (r) => money(r.net) },
      { label: 'First day', key: 'first_day', render: (r) => esc(dayStr(r.first_day)) },
      { label: 'Last day', key: 'last_day', render: (r) => esc(dayStr(r.last_day)) },
    ], { cards: true, cardLead: 'terminal_id' }));
  }
  if ((c.payments || []).length) {
    /* CARD-2: each day against the cash trips — a card payment settles a cash
       trip, so a day's card total should not run past them. */
    if ((c.days || []).some((d) => d.status)) {
      host.append(el('h4', 'subhead', 'By day — against the fares collected'));
      host.append(tableFrom(c.days, [
        { label: 'Day', key: 'day', render: (r) => esc(dayStr(r.day)) },
        { label: 'Card', key: 'net', num: true, render: (r) => money(r.net) },
        { label: 'Fares collected', key: 'cash', num: true, render: cashCell },
        { label: 'Check', key: 'status', render: statusCell },
        /* CARD-3: the part of the day's cash fares paid by card, and what is
           left in notes (a preview: no other figure uses it yet). */
        /* Booked on the fare's day (the review of 2026-11-24): fares − paid
           by card = in notes on every row; card that paid the day before's
           fares is said as such, never as paying this day's. */
        { label: 'Paid in cash', key: 'notes', num: true, render: (r) => (r.notes == null ? money(null)
          : `${esc(aed(r.notes))}${r.on_cash ? ` <span class="dim">· ${esc(aed(r.on_cash))} paid by card`
            + `${r.paid_next_day ? ` (${esc(aed(r.paid_next_day))} of it the next day)` : ''}</span>` : ''}`
            + (r.paid_prev_day ? `<br><span class="dim">${esc(aed(r.paid_prev_day))} of this day's card paid the day before's fares</span>` : '')) },
      ], { cards: true, cardLead: 'day' }));
    }
    host.append(el('h4', 'subhead', 'Payments'));
    host.append(tableFrom(c.payments, [
      { label: 'Day', key: 'day', render: (r) => esc(dayStr(r.day)) },
      { label: 'Terminal', key: 'terminal_id' },
      { label: 'Amount', key: 'amount', num: true, render: amountCell },
    ], { cards: true, cardLead: 'day' }));
  }
  host.append(el('p', 'cap', esc(`${sourceLine(c)} `
    + `${(c.payments || []).length < (t.payments || 0) ? `The ${fmt(c.payments.length)} most recent of ${fmt(t.payments)} payments. ` : ''}`
    + `Matched to this driver by ${c.placed_by?.linked ? 'a person’s link of their Emirates ID' : c.placed_by?.machine && !c.placed_by?.hr_export ? 'the machine: the office wrote down who had it' : 'the Emirates ID on the HR export'}.`)));
}

export async function cardMachineFleet(host) {
  host.innerHTML = '';
  let s;
  try { s = await api('/api/card/summary'); }
  catch (e) { host.append(note(`The card payments could not be read: ${e.message}`, 'bad')); return; }
  readNotes(host, s);
  if (s.why) { host.append(note(s.why, 'warn')); return; }
  const t = s.totals || {};
  host.append(kpiRow([
    { label: 'Card payments on record', value: t.net == null ? '—' : aed(t.net), sub: `${fmt(t.payments)} payments, ${span(s.covers_from, s.covers_to)}` },
    { label: 'Matched to a driver', value: t.placed == null ? '—' : aed(t.placed), sub: `${countOf(t.people, 'driver')}, by Emirates ID` },
    t.by_machine_payments ? { label: 'Matched by the machine', value: t.by_machine == null ? '—' : aed(t.by_machine), sub: `${countOf(t.by_machine_payments, 'payment')}, from who had the machine` } : null,
    { label: 'Unmatched: no driver on the terminal', value: t.no_driver == null ? '—' : aed(t.no_driver),
      sub: `${countOf(t.no_driver_payments, 'payment')}, ${countOf(s.no_driver_terminals_total, 'terminal')}` },
    { label: 'Emirates ID not linked to a driver', value: t.unplaced == null ? '—' : aed(t.unplaced), sub: `${fmt(t.unplaced_ids)} IDs, ${fmt(t.unplaced_payments)} payments` },
  ].filter(Boolean)));
  if ((s.months || []).length) {
    host.append(el('h4', 'subhead', 'By month'));
    host.append(tableFrom(s.months, [
      { label: 'Month', key: 'month', render: (r) => esc(monthOf(r.month)) },
      { label: 'Fleet', key: 'fleet_id', render: (r) => esc(r.fleet_id ? r.fleet_id[0].toUpperCase() + r.fleet_id.slice(1) : '—') },
      { label: 'Payments', key: 'payments', num: true },
      { label: 'Amount', key: 'net', num: true, render: (r) => money(r.net) },
      { label: 'Refunded to cardholders', key: 'chargebacks', num: true, render: (r) => money(refunded(r.chargebacks)) },
      { label: 'Terminals', key: 'terminals', num: true },
    ], { cards: true, cardLead: 'month' }));
  }
  const nx = el('div'); host.append(nx);
  await notesPreview(nx);
  const cx = el('div'); host.append(cx);
  await crossCheck(cx, s.covers_to);
  host.append(el('p', 'cap', esc(`From the Network International card-payments sheet, last read ${s.read_at ? dtStr(s.read_at) : '—'}. `
    + 'From 1 Aug 2026 the card payments are taken off the cash each driver holds.')));
}

/* THE FLEET'S CROSS-CHECK (CARD-2): every placed driver-day with card
   payments against that driver's cash trips, and the drivers with the most
   card money the cash trips do not explain. */
/* The last 90 days of card data by default: the whole year is a 4–7 s read
   (measured on production, 2026-11-23), 90 days about 1.6 s. */
async function crossCheck(host, coversTo) {
  host.innerHTML = '';
  /* Anchored at T12:00:00Z (the codebase's rule, test/timezone.test.mjs): far from both midnights, so subtracting days cannot cross one in any viewer's zone. */
  const from = coversTo ? new Date(Date.parse(`${coversTo}T12:00:00Z`) - 89 * 864e5).toISOString().slice(0, 10) : null;
  let x;
  try { x = await api(`/api/card/crosscheck${from ? `?from=${from}` : ''}`); }
  catch (e) { host.append(note(`The cross-check with cash trips could not be read: ${e.message}`, 'bad')); return; }
  host.append(el('h4', 'subhead', `Card payments against the fares collected${from ? `, the last 90 days (from ${dateStr(from)})` : ''}`));
  if (x.why) { host.append(note(x.why, 'warn')); return; }
  const t = x.totals || {};
  host.append(kpiRow([
    { label: 'Days checked', value: fmt(t.driver_days), sub: `one driver on one day; ${aed(t.card)} on card` },
    { label: 'Covered by the fares', value: fmt((t.covered || 0) + (t.covered_with_day_before || 0)),
      sub: `${fmt(t.covered_with_day_before)} only with the day before (after midnight)` },
    { label: 'Over the fares', value: t.over_aed == null ? '—' : aed(t.over_aed), sub: countOf(t.over, 'day') },
    { label: 'No fare collected at all', value: t.no_cash_aed == null ? '—' : aed(t.no_cash_aed), sub: countOf(t.no_cash_trips, 'day') },
  ]));
  if ((x.drivers || []).length) {
    host.append(tableFrom(x.drivers, [
      { label: 'Driver', key: 'name', render: (r) => entity('driver', r.person_id != null ? `p${r.person_id}` : null, r.name || `person ${r.person_id}`) },
      { label: 'Card days', key: 'card_days', num: true },
      { label: 'Days over', key: 'over_days', num: true },
      { label: 'Over by', key: 'over_aed', num: true, render: (r) => money(r.over_aed) },
      { label: 'Days with no fare', key: 'no_cash_days', num: true },
      { label: 'Card on those days', key: 'no_cash_aed', num: true, render: (r) => money(r.no_cash_aed) },
      { label: 'Not explained', key: 'unexplained_aed', num: true, render: (r) => money(r.unexplained_aed) },
    ], { cards: true, cardLead: 'name' }));
    if (x.drivers_flagged > x.drivers.length) host.append(el('p', 'cap', esc(`The ${fmt(x.drivers.length)} with the most, of ${fmt(x.drivers_flagged)} drivers flagged.`)));
  }
  /* What "over" means: a driver's card total for a day should not run past the
     fares he collects (cash trips, and hotel fares paid on his own card
     machine), allowing for tips and rounding and for the day before's leftover.
     Past them, the sheet put the payment on the wrong driver, or a ride on no
     platform was paid by card. */
  host.append(el('p', 'cap', esc(`Over: a driver’s card payments passed the fares he collected that day by more than ${money(x.allowance_aed)}.`)),
    el('p', 'cap', 'The payment is on the wrong driver, or the ride was on no platform.'));
}

/* CASH IN NOTES — THE PREVIEW (CARD-3). The operator chose "net card off
   cash fares" on 2026-11-24 and asked to see it per driver before any figure
   changes: each driver's cash fares, the part card payments paid, and what
   that leaves in notes. Nothing else on the page uses it yet. */
async function notesPreview(host) {
  host.innerHTML = '';
  let n;
  try { n = await api('/api/card/notes'); }
  catch (e) { host.append(note(`The cash-in-notes preview could not be read: ${e.message}`, 'bad')); return; }
  host.append(el('h4', 'subhead', `Cash fares paid in cash, ${span(n.from, n.to)}`));
  if (n.why) { host.append(note(n.why, 'warn')); return; }
  const t = n.totals || {};
  host.append(kpiRow([
    { label: 'Cash fares', value: t.cash == null ? '—' : aed(t.cash), sub: `${fmt(t.drivers)} drivers with card payments` },
    { label: 'Paid by card', value: t.on_cash == null ? '—' : aed(t.on_cash), sub: 'that day or the next' },
    { label: 'Cash fares paid in cash', value: t.notes == null ? '—' : aed(t.notes), sub: 'cash fares less those paid by card' },
    { label: 'Card payments above that driver’s cash fares (not applied)', value: t.unexplained == null ? '—' : aed(t.unexplained),
      sub: 'it lowers nobody’s cash held' },
  ]));
  /* The true reasons a figure is not the whole of it (the review of
     2026-11-24): trips with no fare on record are counted, not valued; card
     on the first day that paid the day before's fares is in neither column. */
  if (t.cash_unvalued) {
    host.append(note(`${countOf(t.cash_unvalued, 'cash trip')} ${t.cash_unvalued === 1 ? 'has' : 'have'} no fare yet, so the real cash is higher.`, 'warn'));
  }
  if (t.paid_before_window) {
    host.append(note(`${aed(t.paid_before_window)} of card on ${dateStr(n.from)} paid the day before’s fares, so it is not in this table.`));
  }
  if ((n.drivers || []).length) {
    host.append(tableFrom(n.drivers, [
      { label: 'Driver', key: 'name', render: (r) => entity('driver', r.person_id != null ? `p${r.person_id}` : null, r.name || `person ${r.person_id}`) },
      { label: 'Cash fares', key: 'cash', num: true, render: (r) => `${money(r.cash)}${r.cash_unvalued
        ? ` <span class="dim">+ ${fmt(r.cash_unvalued)} trips with no fare</span>` : ''}` },
      { label: 'Paid by card', key: 'on_cash', num: true, render: (r) => money(r.on_cash) },
      { label: 'Paid in cash', key: 'notes', num: true, render: (r) => money(r.notes) },
      { label: 'Share by card', key: 'cash', num: true, render: (r) => (r.cash ? esc(`${Math.round((100 * r.on_cash) / r.cash)}%`) : '<span class="dim">—</span>') },
      { label: n.latest_day ? (n.latest_day === dayBefore() ? 'Yesterday' : dateStr(n.latest_day)) : 'The latest day', key: 'latest', num: true, render: (r) => (r.latest?.cash
        ? `${esc(aed(r.latest.notes))} <span class="dim">in cash of ${esc(aed(r.latest.cash))} fares</span>`
        : r.latest?.cash_unvalued ? `<span class="dim">${fmt(r.latest.cash_unvalued)} cash trips with no fare on record yet</span>`
          : '<span class="dim">no cash fares</span>') },
      { label: 'Card above his cash fares (not applied)', key: 'unexplained', num: true, render: (r) => money(r.unexplained) },
    ], { cards: true, cardLead: 'name' }));
  }
  /* The order the card money is used in, and what it never does (approved
     24 Nov 2026): hotel card-machine fares first, which were never cash, then
     that day's cash fares, then the day before's; the rest is applied to
     nothing, and a refund does not put cash back. */
  host.append(el('p', 'cap', 'A card payment settles that day’s fares first, then the day before’s.'),
    t.on_pos ? el('p', 'cap', `${esc(aed(t.on_pos))} of it paid hotel card-machine fares, which were never cash.`) : '');
}

