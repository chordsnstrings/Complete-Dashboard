/* INVOICES TO HOTELS, AND WHO HAS NOT PAID.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10, docs/COMPANY-SYSTEM-PLAN.md phase C8 (O4) and
   3.3; sql/schema_v176.sql.

   WHAT WAS WRONG. A ride charged to a room was "owed" from the day it ended
   (api/receivables.js), and nothing said if anybody had asked for the money.
   The invoice was made outside the app: a ride could be on two of them or on
   none, and the hotels that had not paid could not be named, because the feed
   stopped sending the hotel's name in July 2026.

   ONE BALANCE. What the hotels owe is receivables(), to the fils, and this file
   never adds up another. It takes the same unpaid rides, one by one, and says
   where each stands: on an invoice, on a draft, or on nothing yet. The three
   parts add up to that balance (`agrees`, and test/hotel_invoices.test.mjs).

   THE INVOICE DOES NOT MOVE. Its amounts are fixed on the day it gets its
   number. A ride the platform corrects afterwards changes the balance, as it
   always did, and is NAMED beside the invoice with both figures: the hotel was
   asked for one and the records now say the other. A person decides if the
   invoice is cancelled for it.

   PAID MEANS ITS RIDES ARE PAID (hotel_payment_booking). A payment recorded by
   its dates on the old form pays an invoice's rides as well as one recorded
   against the invoice, and there is no second list of payments.

   WHICH HOTEL. The feed names it on the rides before July 2026 and on none
   since. So a person ticks the rides of the hotel, helped by where they were
   picked up, and the tick is what is kept.

   VAT HAS NO STARTING VALUE. Carrying passengers inside the country can be
   exempt in the UAE, and nobody has said which rule these rides follow. Until a
   person types the rate, with the day it starts, no invoice gets a number. The
   price of a ride is taken as the whole amount, VAT inside it: an invoice never
   asks for more than the ride costs, so what is owed is one figure.

   NOTHING IS SENT. The app makes the document; a person sends it and says so.
   The electronic invoicing rule of 2027 is NOT covered: those invoices go
   through an accredited provider (COMPANY-SYSTEM-PLAN 3.3). */
import { Workbook } from '../src/xlsx_write.js';
import { receivables, UNPAID_SQL } from './receivables.js';
import { sayWho, fleetNames } from './cost_statement.js';
import { monthName, monthEnd } from './period_lock.js';
import { exportStamp, stampWorkbook } from './access/watermark.js';

const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const fils = (v) => Math.round(Number(v) * 100);
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const f2 = (n) => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const aed = (n) => `AED ${f2(n)}`;
const some = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${Number(n) === 1 ? one : many}`;
const gap = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const total = (l, f) => l.reduce((a, x) => a + fils(f(x)), 0) / 100;

export const NOT_COVERED = 'The electronic invoicing rule of 2027 is not covered here. From then on invoices between companies go through an accredited provider, and this app is not one.';
export const NOT_SENT = 'The app does not send an invoice to anybody. Print it or save it as a PDF or an Excel file, send it yourself, and record the day you did.';
export const STATE = Object.freeze({ draft: 'Draft', to_send: 'Not sent yet', sent: 'Sent, not paid', part_paid: 'Part paid', paid: 'Paid', cancelled: 'Cancelled by a credit note', part_credited: 'Paid, the rest cancelled', dropped: 'Draft dropped' });
export const AGES = Object.freeze([['0–30 days', 0, 30], ['31–60 days', 31, 60], ['61–90 days', 61, 90], ['Over 90 days', 91, null]]);
const short = (fleet) => String(fleet || 'x').replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase();
export const invoiceNo = (fleet, n) => (n == null ? null : `${short(fleet)}-${String(n).padStart(4, '0')}`);
export const creditNo = (fleet, n) => (n == null ? null : `${short(fleet)}-CN-${String(n).padStart(4, '0')}`);

/** The VAT inside each amount, by the running total, so the lines add up to the
    VAT inside the whole. pct is a percentage of the amount before VAT. */
export function vatInside(amounts, pct) {
  const P = Math.round(Number(pct) * 100); let g = 0; let v = 0;
  return amounts.map((a) => { g += fils(a); const upto = Math.round((g * P) / (10000 + P)); const vat = upto - v; v = upto; return { gross: r2(a), vat: vat / 100, net: (fils(a) - vat) / 100 }; });
}

/* The unpaid rides a hotel owes for on a day: receivables()' own set, its own
   words, one row a ride. */
const OWED = `SELECT platform, external_id, fleet_id, ${ymd('local_day')} AS day, requested_at AS at, price::float AS price, nullif(btrim(partner_name), '') AS hotel, nullif(btrim(partner_id), '') AS hotel_id, pickup_addr AS pickup, dropoff_addr AS dropoff
     FROM trip_ext WHERE local_day <= $1::date AND is_booking AND is_receivable AND settlement_class = 'on_account' AND has_fare AND ${UNPAID_SQL}`;
const key = (x) => `${x.platform}|${x.external_id}`;

const INVOICES = `SELECT i.id::int AS id, i.account_id::int AS account_id, a.name AS account, i.fleet_id, ${ymd('i.month')} AS month, i.note, i.drafted_by, ${ymd(`i.drafted_at AT TIME ZONE 'Asia/Dubai'`)} AS drafted_on,
       i.dropped_by, i.dropped_why, ${ymd(`i.dropped_at AT TIME ZONE 'Asia/Dubai'`)} AS dropped_on, i.number, ${ymd('i.invoice_day')} AS invoice_day, ${ymd('i.due_on')} AS due_on, i.seller, i.buyer, i.vat_pct::float AS vat_pct, i.vat_why,
       i.bookings, i.net::float AS net, i.vat::float AS vat, i.gross::float AS gross, i.numbered_by, ${ymd('i.sent_on')} AS sent_on, i.sent_how, i.sent_by,
       c.number AS credit_number, c.gross::float AS credit_gross, c.net::float AS credit_net, c.vat::float AS credit_vat, ${ymd('c.noted_on')} AS credited_on, c.why AS credit_why, c.by_whom AS credited_by
  FROM hotel_invoice i JOIN hotel_account a ON a.id = i.account_id LEFT JOIN hotel_credit_note c ON c.invoice_id = i.id`;
/* Every line with what the records say about its ride today, and its payment. */
const LINES = `SELECT l.id::int AS id, l.invoice_id::int AS invoice_id, l.platform, l.external_id, ${ymd('l.ride_day')} AS day, l.ride_at AS at, l.pickup, l.dropoff, l.gross::float AS gross, l.net::float AS net, l.vat::float AS vat, l.live,
       (t.external_id IS NOT NULL) AS found, t.price::float AS price_now, coalesce(t.is_booking AND t.is_receivable AND t.settlement_class = 'on_account', false) AS billed_now, coalesce(t.has_fare, false) AS priced_now, t.outcome,
       p.id::int AS payment_id, ${ymd('p.paid_on')} AS paid_on, p.reference AS paid_ref
  FROM hotel_invoice_line l LEFT JOIN trip_ext t ON t.platform = l.platform AND t.external_id = l.external_id
  LEFT JOIN hotel_payment_booking b ON b.platform = l.platform AND b.external_id = l.external_id LEFT JOIN hotel_payment p ON p.id = b.payment_id AND p.paid_on <= $1::date`;

/** What a ride says now that its invoice did not say, in words; null when they
    agree. */
export function changeOf(l) {
  if (!l.found) return { now: null, why: 'the booking is not in our records any more' };
  if (!l.billed_now) return { now: 0, why: l.outcome && l.outcome !== 'completed' ? `the booking is now marked as ${l.outcome.replace(/_/g, ' ')}` : 'the booking is no longer charged to a hotel' };
  if (!l.priced_now || l.price_now == null) return { now: null, why: 'the booking has no price now' };
  return Math.abs(l.price_now - l.gross) >= 0.005 ? { now: r2(l.price_now), why: `its price is now ${aed(l.price_now)}` } : null;
}

/** One invoice as it stood on a day, from its row and its lines.

    A ride a credit note took back is not paid HERE when the hotel pays for it on
    the next invoice. Until 2026-12-27 it was: ECO-0002 cancelled whole and its
    two rides paid on ECO-0003 made both say "paid AED 53.50", and the hotel's own
    row said it had paid AED 107.00 of one payment. The lines the note took back
    are not live, and only the live ones can be paid. */
export function standOf(i, mine, day) {
  const credited = i.credited_on != null && i.credited_on <= day; const numbered = i.number != null && i.invoice_day <= day;
  const paid = mine.filter((l) => l.payment_id != null && (!credited || l.live)); const settled = !numbered ? 0 : total(paid, (l) => l.gross);
  const gross = i.number != null ? i.gross : total(mine, (l) => l.gross);
  const left = credited || !numbered ? 0 : r2(gross - settled); const credit = credited ? i.credit_gross : 0;
  const state = i.dropped_by ? 'dropped' : !numbered ? 'draft' : credited ? (settled > 0 ? 'part_credited' : 'cancelled') : left <= 0 ? 'paid' : settled > 0 ? 'part_paid' : i.sent_on && i.sent_on <= day ? 'sent' : 'to_send';
  const open = ['to_send', 'sent', 'part_paid'].includes(state);
  const changed = credited || !numbered ? [] : mine.map((l) => ({ l, c: changeOf(l) })).filter((x) => x.c).map(({ l, c }) => ({ ride: l.external_id, day: l.day, was: l.gross, now: c.now, why: c.why, paid: l.payment_id != null }));
  return { ...i, no: invoiceNo(i.fleet_id, i.number), credit_no: creditNo(i.fleet_id, i.credit_number), credited, numbered, state, state_label: STATE[state], open, lines: mine, bookings: i.bookings ?? mine.length, gross, settled, left, credit,
    days: numbered ? gap(i.invoice_day, day) : null, late_days: open && i.due_on && i.due_on < day ? gap(i.due_on, day) : 0, changed,
    payments: [...new Map(paid.map((l) => [l.payment_id, { id: l.payment_id, paid_on: l.paid_on, reference: l.paid_ref }])).values()].map((p) => ({ ...p, bookings: paid.filter((l) => l.payment_id === p.id).length, amount: total(paid.filter((l) => l.payment_id === p.id), (l) => l.gross) })) };
}
/** Every invoice as it stood on a day, with its lines. */
export async function invoicesOn(q, day, { id = null } = {}) {
  const rows = await q(`${INVOICES} WHERE ($1::bigint IS NULL OR i.id = $1) ORDER BY i.id DESC`, [id]);
  const lines = await q(`${LINES} WHERE ($2::bigint IS NULL OR l.invoice_id = $2) ORDER BY l.ride_at, l.id`, [day, id]);
  const by = new Map(); for (const l of lines) by.set(l.invoice_id, [...(by.get(l.invoice_id) || []), l]);
  return rows.filter((i) => id != null || i.drafted_on <= day || (i.invoice_day && i.invoice_day <= day)).map((i) => standOf(i, by.get(i.id) || [], day));
}

/** The whole book on a day: the one balance, where each of its rides stands,
    every invoice, and who has not paid. */
export async function hotelBook(q, day, known = null) {
  const [owed, rides, invoices, nameOf] = await Promise.all([known || receivables(q, { today: day }), q(`${OWED} ORDER BY requested_at`, [day]), invoicesOn(q, day), fleetNames(q)]);
  return assembleBook({ owed, rides, invoices, nameOf }, day);
}
/** The same from its parts. The mock server hands it made-up ones. */
export function assembleBook({ owed, rides, invoices, nameOf }, day) {
  const of = (k) => owed.groups.find((g) => g.key === k)?.balance ?? 0;
  /* Which invoice each ride is on that day. A draft holds its rides only while
     its lines are live; a numbered invoice until its credit note. */
  const on = new Map(); for (const i of invoices) if (i.open || i.state === 'paid' || i.state === 'draft') for (const l of i.lines) if (i.state !== 'draft' || l.live) on.set(key(l), i);
  const part = { invoiced: { fils: 0, rides: 0 }, draft: { fils: 0, rides: 0 }, none: { fils: 0, rides: 0 } }; const now = new Map(); const loose = [];
  for (const r of rides) {
    const i = on.get(key(r)); const w = !i ? 'none' : i.state === 'draft' ? 'draft' : 'invoiced'; part[w].fils += fils(r.price); part[w].rides += r.price > 0 ? 1 : 0;
    if (i) now.set(i.id, (now.get(i.id) || 0) + fils(r.price)); else if (r.price > 0) loose.push(r);
  }
  const say = (p) => ({ amount: p.fils / 100, bookings: p.rides });
  const inv = invoices.map((i) => ({ ...i, fleet_name: nameOf(i.fleet_id), owed_now: i.open ? (now.get(i.id) || 0) / 100 : 0 }));
  const open = inv.filter((i) => i.open); const hotels = of('on_account');
  const waits = new Map();
  for (const r of loose) { const k = `${r.fleet_id}|${r.day.slice(0, 7)}|${r.hotel || r.hotel_id || ''}`; const w = waits.get(k) || { fleet_id: r.fleet_id, fleet_name: nameOf(r.fleet_id), month: `${r.day.slice(0, 7)}-01`, hotel: r.hotel || r.hotel_id || null, bookings: 0, fils: 0 }; w.bookings += 1; w.fils += fils(r.price); waits.set(k, w); }
  return { as_of: day, owed: { total: owed.total, hotels, staff: of('salary'), bookings: owed.groups.find((g) => g.key === 'on_account')?.bookings ?? 0, no_fare: owed.groups.find((g) => g.key === 'on_account')?.no_fare_bookings ?? 0 },
    split: { invoiced: say(part.invoiced), draft: say(part.draft), none: say(part.none) }, agrees: part.invoiced.fils + part.draft.fils + part.none.fils === fils(hotels),
    ageing: AGES.map(([label, from, to]) => { const l = open.filter((i) => i.days >= from && (to == null || i.days <= to)); return { label, from_days: from, to_days: to, invoices: l.length, amount: total(l, (i) => i.owed_now), asked: total(l, (i) => i.left) }; }),
    invoices: inv, asked: total(open, (i) => i.left), late: { invoices: open.filter((i) => i.late_days > 0).length, amount: total(open.filter((i) => i.late_days > 0), (i) => i.left) },
    changed: inv.filter((i) => i.open).flatMap((i) => i.changed.map((c) => ({ ...c, invoice_id: i.id, no: i.no, account: i.account }))),
    to_make: [...waits.values()].map(({ fils: f, ...w }) => ({ ...w, month_name: monthName(w.month), amount: f / 100, over: w.month < `${day.slice(0, 7)}-01` })).sort((a, b) => b.month.localeCompare(a.month) || b.amount - a.amount) };
}

/** A payment of an invoice, inside the hotel payment's own transaction
    (POST /api/money/hotel-payment). It pays the bookings of the invoice, each at
    the amount the invoice asked for. A hotel that refuses some of them pays the
    rest, and those are left out by name; the amount is always the sum of the
    bookings it pays, so an invoice is never "part paid" by a sum nobody can
    place. */
export async function payInvoice(tq, { id, leave_out: out = [], paid_on: on, amount }, settle) {
  const [i] = await invoicesOn(tq, on, { id });
  if (!i) return { refused: ['There is no such invoice.'] };
  if (i.number == null) return { refused: ['That is a draft. It has no number, so no hotel can have paid it.'] };
  if (i.credit_number != null) return { refused: [`${i.no} is cancelled by ${i.credit_no}, so nobody pays it.`] };
  if (on < i.invoice_day) return { refused: [`${i.no} is dated ${i.invoice_day}, so it was not paid before that.`] };
  /* Every payment there is, not only those up to that day. */
  const free = await tq(`SELECT l.platform, l.external_id, l.gross::float AS price, ${ymd('l.ride_day')} AS day, coalesce((SELECT t.price::float FROM trip_ext t WHERE t.platform = l.platform AND t.external_id = l.external_id AND t.is_booking AND t.is_receivable AND t.settlement_class = 'on_account' AND t.has_fare), 0) AS owed FROM hotel_invoice_line l WHERE l.invoice_id = $1::bigint AND NOT EXISTS (SELECT 1 FROM hotel_payment_booking b WHERE b.platform = l.platform AND b.external_id = l.external_id) ORDER BY l.ride_at, l.id`, [id]);
  if (!free.length) return { refused: [`${i.no} is already paid in full.`] };
  const not = new Set((Array.isArray(out) ? out : []).map(String)); const odd = [...not].filter((x) => !free.some((r) => r.external_id === x)); if (odd.length) return { refused: [`${list(odd.slice(0, 3))} ${odd.length === 1 ? 'is' : 'are'} not among the unpaid bookings of ${i.no}.`] };
  const pays = free.filter((r) => !not.has(r.external_id)); if (!pays.length) return { refused: ['Every booking is left out, so there is nothing to pay.'] };
  const sum = total(pays, (r) => r.price); const left = total(free, (r) => r.price);
  if (amount != null && Math.abs(amount - sum) >= 0.005) return { refused: [`The bookings this pays on ${i.no} (${pays.length}) come to ${aed(sum)}, and the payment says ${aed(amount)}. Leave out the bookings the hotel did not pay for, so that the two agree.`], total: sum, bookings: pays.length };
  const r = await settle(tq, pays, sum, [pays.map((x) => x.day).sort()[0], pays.map((x) => x.day).sort().at(-1)], id);
  /* The bookings leave the balance at today's price, and the money is what the
     invoice asked. Where the two differ the balance moves by another sum than
     the payment, and nobody was told (the review, 2026-12-27). */
  const owed = total(pays, (x) => x.owed);
  return { ...r, invoice: { id: i.id, no: i.no, account: i.account, left: r2(left - sum), left_bookings: free.length - pays.length, note: Math.abs(owed - sum) < 0.005 ? null : `Our records say ${aed(owed)} is owed for ${pays.length === 1 ? 'that booking' : 'those bookings'} today, not ${aed(sum)}: a booking changed after the invoice was made. The payment settles ${pays.length === 1 ? 'it' : 'them all'}.` } };
}

/** A payment recorded by its dates pays each booking at today's price. One that
    stands on an invoice at another price is paid on that invoice: otherwise the
    invoice would say it is paid in full by a sum nobody paid. The refusal, or
    null. */
export async function otherPrice(tq, rows) {
  const [l] = await tq(`SELECT l.external_id, l.gross::float AS gross, x.a::float AS now, i.fleet_id, i.number FROM unnest($1::text[], $2::text[], $3::numeric[]) AS x(p, e, a) JOIN hotel_invoice_line l ON l.platform = x.p AND l.external_id = x.e AND l.live JOIN hotel_invoice i ON i.id = l.invoice_id AND i.number IS NOT NULL WHERE round(x.a, 2) <> l.gross ORDER BY l.ride_at, l.id LIMIT 1`, [rows.map((r) => r.platform), rows.map((r) => r.external_id), rows.map((r) => r.price)]);
  return l ? `${l.external_id} is on ${invoiceNo(l.fleet_id, l.number)} for ${aed(l.gross)}, and its price is ${aed(l.now)} now. Record the payment against that invoice, and not by its dates.` : null;
}

const DETAIL = `SELECT a.id::int AS id, a.fleet_id, a.name, a.feed_id, ${ymd(`a.added_at AT TIME ZONE 'Asia/Dubai'`)} AS added_on, a.added_by, d.legal_name, d.trn, d.address, d.send_to, d.days_to_pay, d.set_by, ${ymd(`d.set_at AT TIME ZONE 'Asia/Dubai'`)} AS set_on, (a.ended_at IS NOT NULL) AS ended
  FROM hotel_account a LEFT JOIN LATERAL (SELECT * FROM hotel_account_detail x WHERE x.account_id = a.id ORDER BY x.id DESC LIMIT 1) d ON true`;
const SELLERS = `SELECT id::int AS id, fleet_id, legal_name, trn, address, pay_to, ${ymd('effective_from')} AS since, why, set_by, ${ymd(`set_at AT TIME ZONE 'Asia/Dubai'`)} AS set_on FROM hotel_invoice_seller ORDER BY fleet_id, effective_from, id`;
const VATS = `SELECT id::int AS id, pct::float AS pct, ${ymd('effective_from')} AS since, why, set_by, ${ymd(`set_at AT TIME ZONE 'Asia/Dubai'`)} AS set_on FROM hotel_invoice_vat ORDER BY effective_from, id`;
const inForce = (rows, day) => rows.filter((r) => r.since <= day).at(-1) || null;

/** The rows an account of hotels stands on in a file: one a hotel, and what is
    on no invoice. Their sum is the balance. */
export function byHotel(book) {
  const m = new Map();
  for (const i of book.invoices) {
    if (!i.numbered) continue;
    const a = m.get(i.account_id) || { account_id: i.account_id, name: i.account, fleet_id: i.fleet_id, fleet_name: i.fleet_name, invoices: 0, open: 0, invoiced: 0, credit: 0, settled: 0, left: 0, owed_now: 0, oldest_days: null, late: 0, changed: 0 };
    a.invoices += 1; a.open += i.open ? 1 : 0; a.changed += i.open ? i.changed.length : 0; for (const [k, v] of [['invoiced', i.gross], ['credit', i.credit], ['settled', i.settled], ['left', i.left], ['owed_now', i.owed_now], ['late', i.late_days > 0 ? i.left : 0]]) a[k] = r2(a[k] + v);
    if (i.open) a.oldest_days = Math.max(a.oldest_days ?? 0, i.days);
    m.set(i.account_id, a);
  }
  return [...m.values()].sort((a, b) => b.left - a.left || a.name.localeCompare(b.name));
}

/* The invoice as an Excel file: what the print page shows, and nothing else. */
function invoiceSheet(i, nameOf) {
  const wb = new Workbook(); const vat = i.vat_pct > 0; const s = wb.sheet(i.no || 'Draft', { widths: [22, 14, 46, 46, 14, 12, 14] }); const B = i.buyer || {}; const S = i.seller || {};
  s.push([[i.number == null ? 'DRAFT, not an invoice yet' : `${vat ? 'Tax invoice' : 'Invoice'} ${i.no}`, 'title']]).blank();
  if (i.credited) s.pair(i.state === 'cancelled' ? 'CANCELLED' : 'PARTLY CANCELLED', `By credit note ${i.credit_no} of ${i.credited_on}, ${aed(i.credit)}: ${i.credit_why}`);
  s.pair('From', S.legal_name || nameOf(i.fleet_id)); if (S.trn) s.pair('Our TRN', S.trn); if (S.address) s.pair('Our address', S.address);
  s.pair('To', B.legal_name || i.account); if (B.trn) s.pair('Your TRN', B.trn); if (B.address) s.pair('Your address', B.address);
  if (i.invoice_day) s.pair('Date', i.invoice_day); s.pair('For bookings of', monthName(i.month)); if (i.due_on) s.pair('Please pay by', i.due_on); if (S.pay_to) s.pair('Pay to', S.pay_to);
  s.blank().header(['Ride', 'Day', 'From', 'To', 'Before VAT', 'VAT', 'Amount, AED'], ['text', 'text', 'text', 'text', 'money', 'money', 'money']);
  for (const l of i.lines) s.row([l.external_id, l.day, l.pickup || '', l.dropoff || '', l.net, l.vat, l.gross]);
  s.push([['Total', 'bold'], ['', 'text'], ['', 'text'], ['', 'text'], [i.net, 'money'], [i.vat, 'money'], [i.gross, 'money']]);
  if (i.vat_pct != null) s.blank().pair('VAT', vat ? `${i.vat_pct}%, inside the price of each booking.` : `None. ${i.vat_why}`);
  return wb;
}

export function hotelInvoices(app, kit) {
  const { q, wrap, read, write, answer, no, missing, clash, text, reason, day, aMonth, id, blank, addDays, today, closedMonthRefusal } = kit;
  /* One at a time, and never while a hotel payment is being saved: both ask
     "is this ride free", and both would hear yes. */
  const alone = (tq) => tq(`SELECT pg_advisory_xact_lock(hashtext('hotel_payment'))`);
  const trnOf = (v) => { if (blank(v)) return null; const s = String(v).replace(/[\s-]/g, ''); if (!/^\d{15}$/.test(s)) no('A TRN has 15 digits. Leave it empty if there is none.'); return s; };
  const asOf = (v) => { if (blank(v)) return today(); const d = day(v, 'The day'); if (d > today()) no('That day has not come yet.'); return d; };
  const openMonth = async (tq, d) => { const shut = await closedMonthRefusal(tq, [d]); if (shut) clash(shut); };
  const invoice = async (tq, v, d = today()) => { const n = id(v, 'That invoice'); await tq(`SELECT id FROM hotel_invoice WHERE id = $1::bigint FOR UPDATE`, [n]); const [i] = await invoicesOn(tq, d, { id: n }); if (!i) missing('There is no such invoice.'); return i; };
  const accountOf = async (rq, v) => { const [a] = await rq(`${DETAIL} WHERE a.id = $1::bigint`, [id(v, 'That hotel')]); if (!a) missing('That hotel is not on the list.'); return a; };

  /* GET /api/hotel-invoices?day= : the page. */
  app.get('/api/hotel-invoices', read(async (req) => {
    const d = asOf(req.query.day); const [book, accounts, sellers, vats, nameOf, fleets] = await Promise.all([hotelBook(q, d), q(`${DETAIL} ORDER BY a.name`), q(SELLERS), q(VATS), fleetNames(q), q(`SELECT DISTINCT fleet_id AS id FROM trip WHERE platform = 'hotel' AND fleet_id IS NOT NULL ORDER BY 1`)]);
    const names = [...new Set([...fleets.map((f) => f.id), ...accounts.map((a) => a.fleet_id)])].sort();
    return { ...book, today: today(), invoices: book.invoices.map(({ lines: _l, seller: _s, buyer: _b, ...i }) => i), hotels: byHotel(book), accounts: accounts.map((a) => ({ ...a, fleet_name: nameOf(a.fleet_id) })),
      fleets: names.map((f) => ({ id: f, name: nameOf(f), seller: inForce(sellers.filter((s) => s.fleet_id === f), today()) })), sellers, vat: inForce(vats, today()), vats, notes: { not_sent: NOT_SENT, not_covered: NOT_COVERED } };
  }));

  /* The rides that can go on an invoice for one hotel and one month: its
     fleet's, unpaid, priced, on no invoice yet. */
  const freeRides = async (rq, a, month) => {
    const last = monthEnd(month);
    const rides = await rq(`SELECT o.* FROM (${OWED}) o WHERE o.fleet_id = $2 AND o.day BETWEEN $3 AND $4 AND o.price > 0 AND NOT EXISTS (SELECT 1 FROM hotel_invoice_line l WHERE l.live AND l.platform = o.platform AND l.external_id = o.external_id) ORDER BY o.at, o.external_id`, [today(), a.fleet_id, month, last]);
    const [x] = await rq(`SELECT count(*) FILTER (WHERE NOT has_fare)::int AS no_price, count(*) FILTER (WHERE has_fare AND price > 0 AND NOT ${UNPAID_SQL})::int AS paid, count(*) FILTER (WHERE has_fare AND ${UNPAID_SQL} AND EXISTS (SELECT 1 FROM hotel_invoice_line l WHERE l.live AND l.platform = trip_ext.platform AND l.external_id = trip_ext.external_id))::int AS on_invoice
        FROM trip_ext WHERE local_day BETWEEN $2::date AND $3::date AND fleet_id = $4 AND is_booking AND is_receivable AND settlement_class = 'on_account'`, [today(), month, last, a.fleet_id]);
    /* A ride that names this hotel is offered ticked; one that names another is
       shown and is not. */
    const named = (r) => (r.hotel || r.hotel_id ? (a.feed_id && r.hotel_id === a.feed_id) || (r.hotel || '').toLowerCase() === a.name.trim().toLowerCase() : null);
    return { rides: rides.map((r) => ({ ...r, mine: named(r) })), left_out: x };
  };
  app.get('/api/hotel-invoices/rides', read(async (req) => {
    const a = await accountOf(q, req.query.account); const month = aMonth(req.query.month); const over = monthEnd(month) < today(); const { rides, left_out: out } = await freeRides(q, a, month);
    const before = (await invoicesOn(q, today())).filter((i) => i.account_id === a.id && i.month === month && !i.credited && !i.dropped_by).map((i) => ({ id: i.id, no: i.no, state: i.state, state_label: i.state_label, bookings: i.bookings, gross: i.gross }));
    return { account: a, month, month_name: monthName(month), over, rides, left_out: out, before };
  }));

  app.get('/api/hotel-invoices/one', read(async (req) => {
    const [i] = await invoicesOn(q, today(), { id: id(req.query.id, 'That invoice') }); if (!i) missing('There is no such invoice.');
    const nameOf = await fleetNames(q); const a = await accountOf(q, i.account_id); const sellers = (await q(SELLERS)).filter((s) => s.fleet_id === i.fleet_id); const vats = await q(VATS);
    return { ...i, fleet_name: nameOf(i.fleet_id), month_name: monthName(i.month), today: today(), account_now: a, ready: i.state !== 'draft' ? null : { seller: inForce(sellers, today()), vat: inForce(vats, i.lines.at(-1)?.day || today()) }, notes: { not_sent: NOT_SENT, not_covered: NOT_COVERED } };
  }));

  app.get('/api/export/hotel-invoice.xlsx', wrap(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const [i] = await invoicesOn(q, today(), { id: id(req.query.id, 'That invoice') }); if (!i) missing('There is no such invoice.'); if (i.dropped_by) clash('That draft was dropped, so there is nothing to send.');
      const wb = invoiceSheet(i, await fleetNames(q)); stampWorkbook(wb, exportStamp(req), { what: i.no ? `Invoice ${i.no}` : 'A draft invoice', asked: req.query }); const buf = wb.toBuffer();
      res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('content-disposition', `attachment; filename="invoice-${(i.no || `draft-${i.id}`).toLowerCase()}.xlsx"`); res.setHeader('content-length', String(buf.length));
      return res.end(buf);
    } catch (e) { return answer(res, e); }
  }));

  /* A hotel, or what is printed about it from now on. */
  app.post('/api/hotel-invoices/account', write(async (tq, b, by) => {
    await alone(tq); let a = blank(b.id) ? null : await accountOf(tq, b.id);
    if (a?.ended) clash(`${a.name} is no longer used.`);
    if (a && b.end) {
      const open = (await invoicesOn(tq, today())).filter((i) => i.account_id === a.id && (i.open || i.state === 'draft')); if (open.length) clash(`${a.name} has ${some(open.length, 'invoice')} that ${open.length === 1 ? 'is' : 'are'} not finished. Finish ${open.length === 1 ? 'it' : 'them'} first.`);
      await tq(`UPDATE hotel_account SET ended_by = $2, ended_at = clock_timestamp(), ended_why = $3 WHERE id = $1`, [a.id, by, reason(b.why)]); return { id: a.id, sentence: `${a.name} is off the list. Its invoices stay.` };
    }
    const legal = text(b.legal_name, 'The name on the invoice', 200); const trn = trnOf(b.trn); const address = text(b.address, 'The address', 500); const send = text(b.send_to, 'Who gets it', 200);
    const days = blank(b.days_to_pay) ? null : Number(b.days_to_pay); if (days != null && !(Number.isInteger(days) && days >= 0 && days <= 180)) no('The days to pay are a whole number from 0 to 180.');
    const fresh = !a;
    if (fresh) {
      const name = text(b.name, 'The name', 120); if (!name) no('Type the hotel\u2019s name.'); const fleet = String(b.fleet_id || ''); const [f] = await tq(`SELECT 1 AS x FROM trip WHERE platform = 'hotel' AND fleet_id = $1 LIMIT 1`, [fleet]); if (!f) no('Choose the fleet whose hotel portal the bookings come from.');
      const [row] = await tq(`INSERT INTO hotel_account (fleet_id, name, feed_id, added_by) VALUES ($1, $2, $3, $4) RETURNING id::int AS id`, [fleet, name, text(b.feed_id, 'The id in the feed', 80), by]); a = { id: row.id, name, fleet_id: fleet };
    }
    await tq(`INSERT INTO hotel_account_detail (account_id, legal_name, trn, address, send_to, days_to_pay, set_by) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [a.id, legal || a.legal_name || a.name, trn, address, send, days, by]);
    return { id: a.id, name: a.name, checks: [{ ok: trn != null, text: trn ? 'It has a TRN.' : 'No TRN. The hotel may ask for it on the invoice.' }, { ok: address != null, text: address ? 'It has an address.' : 'No address. A tax invoice needs the hotel\u2019s address.' }, { ok: days != null, text: days == null ? 'No days to pay, so its invoices are never late.' : `It has ${some(days, 'day')} to pay.` }],
      sentence: fresh ? `${a.name} is on the list. Its bookings can be put on an invoice.` : `The next invoices to ${a.name} are printed with this. The ones that have a number keep what they say.` };
  }));

  /* Who the invoice is from, and the VAT inside a ride's price. */
  app.post('/api/hotel-invoices/setting', write(async (tq, b, by) => {
    await alone(tq); const from = blank(b.effective_from) ? today() : day(b.effective_from, 'The day it starts');
    if (b.what === 'seller') {
      const fleet = String(b.fleet_id || ''); const [f] = await tq(`SELECT 1 AS x FROM trip WHERE platform = 'hotel' AND fleet_id = $1 LIMIT 1`, [fleet]); if (!f) no('Choose the fleet.');
      const name = text(b.legal_name, 'The company\u2019s name', 200); if (!name) no('Type the company\u2019s legal name, as on its trade license.'); const trn = trnOf(b.trn); const nameOf = await fleetNames(tq);
      await tq(`INSERT INTO hotel_invoice_seller (fleet_id, legal_name, trn, address, pay_to, effective_from, why, set_by) VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8)`, [fleet, name, trn, text(b.address, 'The address', 500), text(b.pay_to, 'How to pay', 500), from, text(b.why, 'The reason'), by]);
      return { sentence: `Invoices for the hotel bookings of ${nameOf(fleet)} are from ${name} from ${from}.${trn ? '' : ' There is no TRN, so they cannot carry VAT.'}` };
    }
    if (b.what !== 'vat') no('Say what is set.');
    const s = String(b.pct ?? '').trim(); if (!/^\d{1,2}(\.\d{1,2})?$/.test(s) || Number(s) > 30) no('Type the VAT as a percentage from 0 to 30.');
    const why = reason(b.why, Number(s) === 0 ? 'Say why there is no VAT. It is printed on the invoice.' : 'Say who decided it, in a few words.'); const pct = Number(s);
    await tq(`INSERT INTO hotel_invoice_vat (pct, effective_from, why, set_by) VALUES ($1::numeric, $2::date, $3, $4)`, [pct, from, why, by]);
    return { pct, sentence: `Hotel bookings from ${from} carry ${pct ? `${pct}% VAT, inside their price` : 'no VAT'}. No invoice that has a number changes.` };
  }));

  /* The rides a person ticked, put together. */
  app.post('/api/hotel-invoices/draft', write(async (tq, b, by) => {
    await alone(tq); const a = await accountOf(tq, b.account_id); if (a.ended) clash(`${a.name} is no longer used.`); const month = aMonth(b.month); if (monthEnd(month) >= today()) no(`${monthName(month)} is not over yet. An invoice is for a whole month.`);
    const want = [...new Set((Array.isArray(b.rides) ? b.rides : []).map((x) => String(x)))]; if (!want.length) no('Tick the bookings of this hotel first.');
    const { rides } = await freeRides(tq, a, month); const by1 = new Map(rides.map((r) => [r.external_id, r])); const bad = want.filter((x) => !by1.has(x));
    if (bad.length) clash(`${some(bad.length, 'booking is', 'bookings are')} not free any more: ${list(bad.slice(0, 3))}${bad.length > 3 ? ' and more' : ''}. ${bad.length === 1 ? 'It is' : 'They are'} paid, on another invoice, without a price, or not of ${monthName(month)}. Open the list again.`, { not_free: bad });
    const before = (await invoicesOn(tq, today())).filter((i) => i.account_id === a.id && i.month === month && !i.credited && !i.dropped_by);
    if (before.length && !b.second_ok) clash(`${a.name} already has ${before[0].no ? `invoice ${before[0].no}` : 'a draft'} for ${monthName(month)}, ${some(before[0].bookings, 'booking')}, ${aed(before[0].gross)}. Is this a second one?`, { ask_second: true });
    const mine = want.map((x) => by1.get(x)).sort((x, y) => (new Date(x.at) - new Date(y.at)) || x.external_id.localeCompare(y.external_id));
    const [row] = await tq(`INSERT INTO hotel_invoice (account_id, fleet_id, month, note, drafted_by) VALUES ($1, $2, $3::date, $4, $5) RETURNING id::int AS id`, [a.id, a.fleet_id, month, text(b.note, 'The note'), by]);
    await tq(`INSERT INTO hotel_invoice_line (invoice_id, platform, external_id, ride_at, ride_day, pickup, dropoff, gross) SELECT $1, x.* FROM unnest($2::text[], $3::text[], $4::timestamptz[], $5::date[], $6::text[], $7::text[], $8::numeric[]) AS x`,
      [row.id, mine.map((r) => r.platform), mine.map((r) => r.external_id), mine.map((r) => new Date(r.at).toISOString()), mine.map((r) => r.day), mine.map((r) => r.pickup), mine.map((r) => r.dropoff), mine.map((r) => r.price)]);
    const sum = total(mine, (r) => r.price); const other = mine.filter((r) => r.mine === false); const left = rides.filter((r) => r.mine === true && !want.includes(r.external_id));
    return { id: row.id, gross: sum, bookings: mine.length, checks: [
      other.length ? { ok: false, text: `${some(other.length, 'booking names', 'bookings name')} another hotel: ${list([...new Set(other.map((r) => r.hotel || r.hotel_id))].slice(0, 3))}.` } : { ok: true, text: 'No booking on it names another hotel.' },
      left.length ? { ok: false, text: `${some(left.length, 'booking of this hotel is', 'bookings of this hotel are')} not ticked, ${aed(total(left, (r) => r.price))}.` } : { ok: true, text: 'No booking that names this hotel is left out.' },
      { ok: true, text: 'None of these bookings is on another invoice, and none is paid.' }],
    sentence: `A draft for ${a.name}, ${monthName(month)}: ${some(mine.length, 'booking')}, ${aed(sum)}. It has no number yet, and what the hotel owes does not change.` };
  }));

  /* The steps of one invoice. */
  app.post('/api/hotel-invoices/step', write(async (tq, b, by) => {
    await alone(tq); const i = await invoice(tq, b.id); const now = today(); const name = i.no || 'The draft';
    if (b.step === 'drop') {
      if (i.state !== 'draft') clash(i.dropped_by ? 'That draft was already dropped.' : `${name} has a number, so it is cancelled by a credit note and not dropped.`);
      await tq(`UPDATE hotel_invoice SET dropped_by = $2, dropped_at = clock_timestamp(), dropped_why = $3 WHERE id = $1`, [i.id, by, reason(b.why)]); await tq(`UPDATE hotel_invoice_line SET live = false WHERE invoice_id = $1 AND live`, [i.id]);
      return { id: i.id, sentence: `The draft for ${i.account} is dropped. Its ${some(i.lines.length, 'booking')} can go on another invoice.` };
    }
    if (b.step === 'number') {
      if (i.state !== 'draft') clash(i.dropped_by ? 'That draft was dropped.' : `${name} already has its number.`);
      const on = blank(b.invoice_day) ? now : day(b.invoice_day, 'The date of the invoice'); if (on > now) no('The date of the invoice is in the future.'); await openMonth(tq, on);
      const last = i.lines.at(-1).day; if (on < last) no(`The last booking on it is of ${last}, so it cannot be dated earlier.`);
      const [prev] = await tq(`SELECT number, ${ymd('invoice_day')} AS on FROM hotel_invoice WHERE fleet_id = $1 AND number IS NOT NULL ORDER BY number DESC LIMIT 1`, [i.fleet_id]); if (prev && on < prev.on) no(`${invoiceNo(i.fleet_id, prev.number)} is dated ${prev.on}. The next one cannot be dated before it.`);
      const [credit] = await tq(`SELECT ${ymd('max(c.noted_on)')} AS on FROM hotel_credit_note c JOIN hotel_invoice_line l ON l.invoice_id = c.invoice_id JOIN hotel_invoice_line m ON m.platform = l.platform AND m.external_id = l.external_id WHERE m.invoice_id = $1`, [i.id]); if (credit?.on && on < credit.on) no(`Some of these bookings were on an invoice that was cancelled on ${credit.on}. Date this one that day or later.`);
      const gone = i.lines.filter((l) => l.payment_id != null || !l.billed_now || !l.priced_now || !(l.price_now > 0));
      if (gone.length) clash(`${some(gone.length, 'booking on this draft is', 'bookings on this draft are')} no longer owed: ${list(gone.slice(0, 3).map((l) => `${l.external_id} of ${l.day} (${l.payment_id != null ? 'paid' : changeOf(l)?.why || 'not billed'})`))}. Drop the draft and make a new one.`, { gone: gone.map((l) => l.external_id) });
      const nameOf = await fleetNames(tq); const seller = inForce((await tq(SELLERS)).filter((s) => s.fleet_id === i.fleet_id), on); if (!seller) clash(`Nobody has typed who the invoices of ${nameOf(i.fleet_id)} are from. Set it once, under Set-up.`, { set: 'seller' });
      /* The rate of every booking, and not of the first and the last alone: 5%,
         then 0% for a week, then 5% again put VAT on the bookings of that week. */
      const vats = await tq(VATS); const v = inForce(vats, last); const turn = i.lines.map((l) => inForce(vats, l.day)).find((x, k, all) => k > 0 && (x?.pct ?? null) !== (all[k - 1]?.pct ?? null)); if (!v) clash(`Nobody has said if a hotel booking of ${monthName(i.month)} carries VAT. Set the rate once, under Set-up: 0 is an answer too.`, { set: 'vat' });
      if (turn) clash(`The VAT changed on ${turn.since}, inside these bookings. Make two invoices: one for the bookings before that day and one from it.`);
      if (v.pct > 0 && !seller.trn) clash(`${seller.legal_name} has no TRN on record, and an invoice with VAT must show it. Type it under Set-up.`, { set: 'seller' });
      const buyer = await accountOf(tq, i.account_id); const parts = vatInside(i.lines.map((l) => l.price_now), v.pct); const moved = i.lines.filter((l) => Math.abs(l.price_now - l.gross) >= 0.005);
      await tq(`UPDATE hotel_invoice_line l SET gross = x.g, net = x.n, vat = x.v FROM unnest($1::bigint[], $2::numeric[], $3::numeric[], $4::numeric[]) AS x(id, g, n, v) WHERE l.id = x.id`, [i.lines.map((l) => l.id), parts.map((p) => p.gross), parts.map((p) => p.net), parts.map((p) => p.vat)]);
      const gross = total(parts, (p) => p.gross); const vat = total(parts, (p) => p.vat); const n = (prev?.number || 0) + 1; const due = buyer.days_to_pay == null ? null : addDays(on, buyer.days_to_pay); const no1 = invoiceNo(i.fleet_id, n);
      await tq(`UPDATE hotel_invoice SET number = $2, invoice_day = $3::date, due_on = $4::date, seller = $5::jsonb, buyer = $6::jsonb, vat_pct = $7::numeric, vat_why = $8, bookings = $9, gross = $10::numeric, vat = $11::numeric, net = $10::numeric - $11::numeric, numbered_by = $12, numbered_at = clock_timestamp() WHERE id = $1`,
        [i.id, n, on, due, JSON.stringify({ legal_name: seller.legal_name, trn: seller.trn, address: seller.address, pay_to: seller.pay_to }), JSON.stringify({ legal_name: buyer.legal_name, trn: buyer.trn, address: buyer.address, send_to: buyer.send_to }), v.pct, v.pct ? null : v.why, i.lines.length, gross, vat, by]);
      return { id: i.id, no: no1, gross, vat, net: r2(gross - vat), due_on: due, checks: [{ ok: true, text: prev ? `It follows ${invoiceNo(i.fleet_id, prev.number)}, with no gap.` : 'It is the first number.' }, { ok: true, text: v.pct ? `VAT ${v.pct}% is inside the price: ${aed(vat)} of ${aed(gross)}.` : `It carries no VAT: ${v.why}.` },
        ...(moved.length ? [{ ok: false, text: `The price of ${some(moved.length, 'booking')} changed since the draft was made. The invoice has the price of today.` }] : []), ...(buyer.address ? [] : [{ ok: false, text: 'The hotel\u2019s address is not on record.' }]), ...(due ? [] : [{ ok: false, text: 'The hotel has no days to pay on record, so the invoice has no due date.' }])],
      sentence: `Invoice ${no1} to ${buyer.legal_name}, ${on}: ${some(i.lines.length, 'booking')}, ${aed(gross)}. Nothing on it changes after this. It is not sent: that is yours to do.` };
    }
    if (b.step === 'sent') {
      if (!i.numbered) clash('A draft is not sent. Give it its number first.'); if (i.credited) clash(`${name} is cancelled.`); if (i.sent_on) clash(`${name} was already recorded as sent on ${i.sent_on}.`);
      const on = blank(b.sent_on) ? now : day(b.sent_on, 'The day it was sent'); if (on > now) no('The day it was sent is in the future.'); if (on < i.invoice_day) no(`It is dated ${i.invoice_day}, so it was not sent before that.`);
      await tq(`UPDATE hotel_invoice SET sent_on = $2::date, sent_how = $3, sent_by = $4, sent_at = clock_timestamp() WHERE id = $1`, [i.id, on, text(b.sent_how, 'How it was sent', 200), by]); return { id: i.id, sentence: `${name} was sent on ${on}, on the word of ${sayWho(by)}.` };
    }
    if (b.step === 'credit') {
      if (!i.numbered) clash('A draft has no number, so it is dropped and not credited.'); if (i.credited) clash(`${name} already has its credit note, ${i.credit_no}.`);
      if (i.left <= 0) clash(`${name} is paid in full, so there is nothing to cancel.`);
      /* What the hotel paid stays paid: the note takes back the bookings it did
         not pay for, which is the whole invoice when it paid for none. */
      const rest = i.lines.filter((l) => l.payment_id == null); const all = rest.length === i.lines.length; const sum = (f) => total(rest, (l) => l[f]);
      const on = blank(b.noted_on) ? now : day(b.noted_on, 'The date of the credit note'); if (on > now) no('The date of the credit note is in the future.'); if (on < i.invoice_day) no(`${name} is dated ${i.invoice_day}. Its credit note cannot be earlier.`); const paidOn = i.payments.map((p) => p.paid_on).sort().at(-1); if (paidOn && on < paidOn) no(`The hotel paid for a part of it on ${paidOn}. The credit note takes back the rest, so it cannot be earlier than that.`); await openMonth(tq, on); const why = reason(b.why, 'Say why it is cancelled. It is printed on the credit note.');
      const [prev] = await tq(`SELECT number, ${ymd('noted_on')} AS on FROM hotel_credit_note WHERE fleet_id = $1 ORDER BY number DESC LIMIT 1`, [i.fleet_id]); if (prev && on < prev.on) no(`${creditNo(i.fleet_id, prev.number)} is dated ${prev.on}. The next one cannot be dated before it.`);
      const n = (prev?.number || 0) + 1;
      await tq(`INSERT INTO hotel_credit_note (invoice_id, fleet_id, number, noted_on, net, vat, gross, why, by_whom) VALUES ($1, $2, $3, $4::date, $5::numeric, $6::numeric, $7::numeric, $8, $9)`, [i.id, i.fleet_id, n, on, sum('net'), sum('vat'), sum('gross'), why, by]); await tq(`UPDATE hotel_invoice_line SET live = false WHERE id = ANY($1::bigint[]) AND live`, [rest.map((l) => l.id)]);
      return { id: i.id, no: creditNo(i.fleet_id, n), gross: sum('gross'), sentence: `Credit note ${creditNo(i.fleet_id, n)} takes back ${all ? `the whole of ${name}` : `the ${some(rest.length, 'unpaid booking')} of ${name}`}, ${aed(sum('gross'))}. ${rest.length === 1 ? 'That booking is' : 'Those bookings are'} still owed and can go on a new invoice. ${name} keeps its number and stays on the list.` };
    }
    return no('Say what is done with the invoice.');
  }));
}
