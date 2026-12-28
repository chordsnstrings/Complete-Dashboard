/* THE MONTHLY PACKS: what goes to the accountant and to the tax adviser.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; docs/COMPANY-SYSTEM-PLAN.md C8 and O7 ("a
   clean list for your tax adviser, not a filing"). Stage 9 made one Excel file
   a month (api/accountant_file.js). It stays the only one: this file reads what
   goes on its sheets, and the tax adviser's is the same file with one sheet
   more.

   WHAT WAS WRONG WITH IT. Read against the Income Statement it was made from:
     · it had no hotel, no car and no bank in it, though two of the three are
       balances the books need;
     · its cost list did not add up to the statement. Charging, the card
       machine's fees, the salaries on Monthly payroll and a Salik statement
       that was loaded are on the statement and were on no sheet, and nothing
       said so;
     · each driver's pay stood on a line of its own. No name was on it, but a
       salary beside the day it was paid is a person to anybody who knows him.
       It is one total now;
     · what was not complete was on the last sheet.

   EVERY SHEET'S TOTAL EQUALS ITS PAGE, and the file proves it itself: each
   sheet is added up from its own rows here, the page's total is asked from the
   page's own function, and both are printed with the difference. A difference
   is never hidden and never expected (`sheetList`, `costsTie`). Month close
   shows the same list, so a person sees it before he sends the file.

   THE LAST DAY OF THE MONTH is the day of every balance. Suppliers and Hotel
   invoices show today's, so the list gives today's beside it when they differ. */
import { COUNTED, WAITING, OWN_PART, UNDONE, companyLine, monthSlices } from './cost_statement.js';
import { hotelBook, NOT_COVERED } from './hotel_invoices.js';
import { receivables } from './receivables.js';
import { LINE_COUNTS } from './garage_sql.js';
import { carOwnCosts, lossOf, lostIn, worthOn, HELD } from './car_cost.js';
import { LOST } from './upkeep_parts.js';
import { SALE_GAIN, SALE_COST, soldIn } from './car_sales.js';
import { payeesOf } from './supplier_book.js';
import { T } from './public/terms.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fils = (v) => Math.round((Number(v) || 0) * 100);
const sumOf = (l, f) => l.reduce((a, r) => a + fils(f(r)), 0) / 100;
/* Is anything known in a column? */
const known = (l, k) => l.some((r) => r[k] != null);
const some = (n, w, many = `${w}s`) => `${Number(n).toLocaleString('en-AE')} ${n === 1 ? w : many}`;
const f2 = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;

/* ── the costs ───────────────────────────────────────────────────────────
   Every entry that touches the month, those that wait and those that were
   undone too, each with its state. Then the four the cost book does not hold,
   one line each, so the counted lines and the garage's and the cars' add up to
   the statement. */
export async function costRows(q, { month, last, statement }) {
  const lines = [...(statement.cost_of_revenue?.lines || []), ...(statement.operating_costs?.lines || [])];
  /* A typed total is used only when nothing better answers its month
     (totalsLine in api/cost_statement.js); one that is not used is not in the
     statement, and calling it "Counted" here would say that it is. */
  const used = new Set(lines.flatMap((l) => (l.parts || []).map((p) => p.entry_id)).filter((x) => x != null).map(Number));
  const rows = (await q(`SELECT e.id::int AS id, e.category, c.label AS type, coalesce(c.line, 'stock') AS line, e.belongs_to, e.fleet_id, e.plate, s.name AS supplier, s.trn, e.invoice_number, ${ymd('e.bill_date')} AS bill_date, ${ymd('e.service_from')} AS a, ${ymd('e.service_to')} AS b,
        to_char(e.late_for, 'YYYY-MM') AS late_for, e.net::float AS net, e.vat::float AS vat, e.gross::float AS gross, e.reverses_id::int AS reverses_id, (e.receipt_sha IS NOT NULL) AS proof, e.entered_by, e.approved_by, ${WAITING('e')} AS waiting, (e.refused_by IS NOT NULL) AS refused, ${UNDONE('e')} AS undone,
        CASE WHEN ${COUNTED('e')} THEN (round(o.own * (least(e.book_to, $2::date) - e.book_from + 1) / (e.book_to - e.book_from + 1), 2) - round(o.own * greatest(0, $1::date - e.book_from) / (e.book_to - e.book_from + 1), 2))::float END AS here
      FROM cost_entry e JOIN cost_category c ON c.code = e.category LEFT JOIN supplier s ON s.id = e.supplier_id CROSS JOIN LATERAL (SELECT ${OWN_PART('e')} AS own) o
     WHERE e.book_from <= $2::date AND e.book_to >= $1::date AND c.line IS DISTINCT FROM 'driver_pay' ORDER BY c.sort, e.bill_date, e.id`, [month, last]))
    .map((r) => (r.here != null && !r.reverses_id && !r.undone && r.category === 'salik_total' && !used.has(r.id) ? { ...r, here: null, not_used: true } : r))
    /* On no line of the statement: a part is a cost on the day it is used
       (api/upkeep_parts.js), and then it is on the garage visit. */
    .map((r) => (r.line === 'stock' && r.here != null ? { ...r, here: null, stock: true } : r));
  return [...rows, ...appRows(statement, rows)];
}
/** The costs on the statement that no entry of the cost book holds, one line each. */
export function appRows(statement, rows) {
  const lines = [...(statement.cost_of_revenue?.lines || []), ...(statement.operating_costs?.lines || [])]; const lineOf = (k) => lines.find((l) => l.key === k) || null;
  const app = []; const read = (type, line, amount, extra = {}) => { if (amount) app.push({ id: null, type, line, belongs_to: 'app', fleet_id: null, net: null, vat: null, gross: amount, here: amount, by_app: true, ...extra }); };
  const pay = lineOf('driver_pay'); if (pay?.value) read('Driver pay, one total', 'driver_pay', r2(-pay.value), { net: r2(-pay.value), vat: 0, pay: true });
  read('Charging cost', 'charging', r2(-(lineOf('charging')?.value || 0)));
  for (const p of (lineOf('salik_paid')?.parts || []).filter((x) => x.basis === 'statement')) read('Salik, from the statement', 'salik_paid', r2(-p.value), { fleet_id: p.fleet_id });
  const card = (lineOf('fees')?.parts || []).find((p) => p.category === 'card_fees'); if (card) read('Card machine fees', 'fees', r2(-card.value - sumOf(rows.filter((r) => r.category === 'card_fees'), (r) => r.here)));
  const lost = (lineOf('vehicle')?.parts || []).find((p) => p.category === LOST); if (lost) read('Spare parts missing or broken', 'vehicle', r2(-lost.value), { category: LOST });
  return app;
}

/** The garage's lines of the month: an invoice of the insurer's counts nothing
    but its excess, so the company's own part has a column of its own. */
export const garageRows = (q, { month, last }) => q(`SELECT i.id::int AS id, g.name AS garage, i.number, ${ymd('i.invoice_date')} AS day, v.plate, coalesce(v.who_pays, 'company') AS who, sum(l.parts + l.labour)::float AS net, sum(l.vat)::float AS vat, sum(l.parts + l.labour + l.vat)::float AS gross,
        (coalesce(sum(l.parts + l.labour + l.vat) FILTER (WHERE ${companyLine()}), 0))::float AS here, (coalesce(sum(l.vat) FILTER (WHERE ${companyLine()}), 0))::float AS vat_here, i.total_incl::float AS printed,
        (coalesce(sum(l.parts + l.labour + l.vat) FILTER (WHERE l.from_shelf AND ${companyLine()}), 0))::float AS shelf, (coalesce(sum(l.vat) FILTER (WHERE l.from_shelf AND ${companyLine()}), 0))::float AS shelf_vat
      FROM garage_line l JOIN garage_visit v ON v.id = l.visit_id LEFT JOIN garage_invoice i ON i.id = l.invoice_id LEFT JOIN garage g ON g.id = coalesce(i.garage_id, v.garage_id)
     WHERE ${LINE_COUNTS()} AND v.voided_at IS NULL AND coalesce(i.invoice_date, (v.in_at AT TIME ZONE 'Asia/Dubai')::date) BETWEEN $1::date AND $2::date GROUP BY v.id, i.id, g.name ORDER BY 4 NULLS FIRST, 1`, [month, last]);

/* ── the hotels ──────────────────────────────────────────────────────────
   What each owed at the end of the month, from the one balance there is
   (api/receivables.js), and the invoices of the month. Rides taken off a
   salary are one line: the name on such a ride is an employee's. */
export async function hotelsOn(q, { month, last }) {
  const owed = await receivables(q, { today: last }); return hotelsFrom(owed, await hotelBook(q, last, owed), { month, last });
}
/** The same from its parts. The mock server hands it made-up ones. */
export function hotelsFrom(owed, book, { month, last }) {
  const hotels = [...owed.rows, ...owed.nothing_owed].filter((r) => r.settlement_class === 'on_account' && ((r.amount || 0) > 0 || r.received || r.trips > r.priced_trips));
  const staff = owed.groups.find((g) => g.key === 'salary');
  return {
    rows: [...hotels.map((r) => ({ name: r.counterparty, named: r.named, bookings: r.owing_trips, billed: r.billed, received: r.received, owed: r.amount || 0, oldest_on: r.oldest_on, no_price: r.trips - r.priced_trips })),
      ...(staff && (staff.balance || staff.received || staff.no_fare_bookings) ? [{ name: 'Employees, from their salaries', named: true, staff: true, bookings: staff.bookings, billed: r2(staff.balance + staff.received), received: staff.received, owed: staff.balance, oldest_on: staff.oldest_on, no_price: staff.no_fare_bookings }] : [])],
    owed: owed.total, owed_why: owed.total_absent_reason, hotels: book.owed.hotels, split: book.split, no_price: owed.no_fare_trips,
    invoices: book.invoices.filter((i) => i.numbered && (i.open || (i.invoice_day >= month && i.invoice_day <= last) || (i.credited && i.credited_on >= month && i.credited_on <= last)))
      .map((i) => ({ id: i.id, no: i.no, day: i.invoice_day, fleet_name: i.fleet_name, account: i.account, month: i.month, bookings: i.bookings, net: i.net, vat_pct: i.vat_pct, vat: i.vat, gross: i.gross, credit_no: i.credited ? i.credit_no : null, credited_on: i.credited ? i.credited_on : null, credit: i.credited ? i.credit : 0, credit_net: i.credited ? i.credit_net : 0, credit_vat: i.credited ? i.credit_vat : 0, settled: i.settled, left: i.left, state: i.state_label, of_month: i.invoice_day >= month, credit_of_month: Boolean(i.credited && i.credited_on >= month) }))
      .sort((a, b) => a.day.localeCompare(b.day) || a.no.localeCompare(b.no)),
  };
}

/* ── the cars ────────────────────────────────────────────────────────────
   One row a car that was ours in the month: what it lost in value, what it is
   worth at the end of it, and the lease and loan payments that fell due. A
   closed month reads the car file as it stood when it closed, as the statement
   does. Lease payments cost what is in the cost book, so they are on the Costs
   sheet; a loan's pay back the loan and are no cost at all. */
export async function carRows(q, { month, last, today }) {
  const day = last < today ? last : today;
  const own = await carOwnCosts(q, { from: month, to: last, slices: monthSlices(month, last), today });
  const at = own.shut.get(month) ?? null; const held = at == null ? own.held : own.held.asOf(at); const rules = at == null ? own.rules : own.rules.asOf(at);
  const deals = await q(`SELECT c.car_id::int AS car_id, c.kind, coalesce(sum(i.amount) FILTER (WHERE i.due_on BETWEEN $1::date AND $2::date), 0)::float AS due, coalesce(sum(i.amount) FILTER (WHERE i.due_on > $2::date), 0)::float AS to_come
      FROM car_contract c JOIN car_instalment i ON i.contract_id = c.id WHERE c.undone_at IS NULL AND c.signed_on <= $2::date
        AND NOT (c.kind = 'lease' AND EXISTS (SELECT 1 FROM car_end x WHERE x.car_id = c.car_id AND x.undone_at IS NULL AND x.on_day < i.covers_from)) GROUP BY 1, 2`, [month, last]);
  const deal = (id, kind) => deals.find((d) => d.car_id === id && d.kind === kind) || null; const gaps = new Map();
  for (const m of own.missing) for (const p of m.plates) gaps.set(p, [...(gaps.get(p) || []), m.text]);
  const out = [];
  for (const c of own.cars) {
    if (c.id == null || (c.end && c.end.on < month && !own.byCar.get(c.id))) continue;
    const h = (held.get(c.id) || []).filter((x) => x.from <= last && (!x.to || x.to >= month)).at(-1) || null; const lease = deal(c.id, 'lease'); const loan = deal(c.id, 'loan'); const lost = own.byCar.get(c.id) || 0; const why = gaps.get(c.plate) || [];
    if (!h && !lease && !loan && !lost && !why.length) continue;
    const gone = c.end && c.end.on <= last ? c.end.on : null; const x = h ? lossOf(h, rules, c.end?.on || null) : null; const ok = x && !x.missing;
    out.push({ plate: c.plate, fleet_id: c.fleet_id, held: h ? HELD[h.held_as] : null, from: h?.from || null, left_on: gone, price: h?.price ?? null, lost: ok || lost ? lost / 100 : null, so_far: ok ? lostIn(x, x.from, day) / 100 : null, worth: ok ? (gone ? 0 : worthOn(x, day) / 100) : null,
      lease_due: lease?.due ?? null, lease_left: lease?.to_come ?? null, loan_due: loan?.due ?? null, loan_left: loan?.to_come ?? null, missing: why, none: h && !x ? (h.held_as === 'leased' ? 'Leased: it is not ours, so it loses no value for us.' : 'An investor\u2019s car: it loses no value for us.') : null });
  }
  return { rows: out.sort((a, b) => (a.plate < b.plate ? -1 : 1)), lost: own.value / 100, missing: own.missing.map((m) => ({ text: m.text, count: m.count, of: m.of })) };
}

/* ── the bank ────────────────────────────────────────────────────────────
   How far the statements are read and matched, account by account. The words on
   a line are not in the file: a transfer's words are where a name is. */
export const bankRows = (q, { month, last }) => q(`SELECT a.id::int AS id, a.name, min(${ymd('s.covers_from')}) AS covers_from, max(${ymd('s.covers_to')}) AS covers_to, count(l.id)::int AS lines, count(m.id)::int AS matched,
        coalesce(sum(l.amount) FILTER (WHERE l.amount > 0), 0)::float AS money_in, coalesce(-sum(l.amount) FILTER (WHERE l.amount < 0), 0)::float AS money_out, coalesce(sum(abs(l.amount)) FILTER (WHERE m.id IS NULL), 0)::float AS open
      FROM bank_account a LEFT JOIN bank_statement s ON s.account_id = a.id AND s.status = 'ok' AND s.covers_from <= $2::date AND s.covers_to >= $1::date
      LEFT JOIN bank_line l ON l.statement_id = s.id AND l.booked_on BETWEEN $1::date AND $2::date LEFT JOIN LATERAL (SELECT x.id FROM bank_match x WHERE x.line_id = l.id AND x.undone_at IS NULL LIMIT 1) m ON true -- a line can be several rows of ours
     WHERE a.starts_on <= $2::date AND (a.retired_on IS NULL OR a.retired_on >= $1::date) GROUP BY a.id, a.name ORDER BY a.id`, [month, last]);

/* ── VAT, for the tax adviser ────────────────────────────────────────────
   A list and not a return. A bill is here in the month of its own date, once:
   on the Costs sheet a year's insurance is in twelve months, and its VAT is
   on one bill. The line that undoes a bill takes its VAT back. A bill that came
   after its month closed is in the month that counts it, so the list of a
   closed month never changes. */
export async function vatRows(q, { month, last, hotels, garage }) {
  const bills = await q(`SELECT c.label AS name, count(*) FILTER (WHERE e.reverses_id IS NULL)::int AS bills, sum(e.net) FILTER (WHERE e.vat IS NOT NULL)::float AS net, sum(e.vat)::float AS vat, sum(e.gross)::float AS gross,
        coalesce(sum(e.gross) FILTER (WHERE e.vat IS NULL), 0)::float AS not_said, coalesce(sum(e.vat) FILTER (WHERE nullif(btrim(s.trn), '') IS NULL), 0)::float AS no_trn
      FROM cost_entry e JOIN cost_category c ON c.code = e.category LEFT JOIN supplier s ON s.id = e.supplier_id
     WHERE CASE WHEN e.late_for IS NULL THEN e.bill_date ELSE e.book_from END BETWEEN $1::date AND $2::date AND ${COUNTED('e')} AND c.line IS DISTINCT FROM 'driver_pay' GROUP BY c.label, c.sort ORDER BY c.sort`, [month, last]);
  return vatFrom(bills, { hotels, garage });
}
export function vatFrom(bills, { hotels, garage }) {
  /* VAT of a part from our own shelf was on the bill it was bought with, which is
     a cost in the book already (api/upkeep_parts.js): not a second time here. */
  const g = garage.map((r) => ({ here: r2(r.here - (r.shelf || 0)), vat_here: r2(r.vat_here - (r.shelf_vat || 0)) })).filter((r) => r.here || r.vat_here); const list = bills.map((b) => ({ side: 'paid', ...b }));
  if (g.length) list.push({ side: 'paid', name: 'Garage work, the company\u2019s part', bills: g.length, net: r2(sumOf(g, (r) => r.here) - sumOf(g, (r) => r.vat_here)), vat: sumOf(g, (r) => r.vat_here), gross: sumOf(g, (r) => r.here), not_said: 0, no_trn: sumOf(g, (r) => r.vat_here) });
  const inv = hotels.invoices.filter((i) => i.of_month); const back = hotels.invoices.filter((i) => i.credit_of_month);
  if (inv.length) list.push({ side: 'charged', name: 'Hotel invoices of the month', bills: inv.length, net: sumOf(inv, (i) => i.net), vat: sumOf(inv, (i) => i.vat), gross: sumOf(inv, (i) => i.gross), not_said: 0, no_trn: 0 });
  if (back.length) list.push({ side: 'charged', name: 'Credit notes of the month', bills: back.length, net: -sumOf(back, (i) => i.credit_net), vat: -sumOf(back, (i) => i.credit_vat), gross: -sumOf(back, (i) => i.credit), not_said: 0, no_trn: 0 });
  const of = (side, k) => sumOf(list.filter((l) => l.side === side), (l) => l[k]);
  /* A bill entered as one total has no VAT said: a list of only such bills has
     no VAT to show, and AED 0.00 would say that they carried none. */
  const paid = list.filter((l) => l.side === 'paid');
  return { rows: list, paid: known(paid, 'vat') ? of('paid', 'vat') : null, paid_why: known(paid, 'vat') ? null : paid.length ? 'Not known: no bill of the month says how much of it is VAT' : 'No bill is dated in the month', charged: of('charged', 'vat'), not_said: of('paid', 'not_said'), no_trn: of('paid', 'no_trn') };
}
/* A function, because hotel_invoices.js and this file read each other: loaded
   from that side first, NOT_COVERED has no value yet when this line runs, and
   the whole server (or a test) stops at the import. Asked for when a file is
   made, it is there. */
export const vatNotes = () => [
  ['What this is', 'A list of the VAT on the bills and the hotel invoices dated in the month. It is not a VAT return, and nothing here says that a VAT amount can be claimed back.'],
  ['Not said', 'Bills entered as one total: nobody said how much of it is VAT.'],
  ['No tax number', 'VAT on bills of a supplier whose tax number (TRN) is not on our list. The app keeps no tax number for a garage.'],
  ['Not in it', 'VAT in the price of charging and of Salik, which come as one amount; VAT the platforms counted on a fare or on their fee; and the sale of a car, whose price was typed without VAT.'],
  ['The fares', 'Nobody has told the app if a hotel ride is free of VAT. The percentage on an invoice is the setting the company typed on Hotel invoice.'],
  ['Electronic invoicing', NOT_COVERED],
  ['Corporate tax', 'The app works out none. What the cars lost in value follows the company\u2019s own rule, not a tax rule.'],
];

/* ── does it add up ──────────────────────────────────────────────────────
   Each cost line of the statement, and the sheets it is on. */
export function costsTie({ statement, costs, garage, cars, sales }) {
  const lines = [...(statement.cost_of_revenue?.lines || []), ...(statement.operating_costs?.lines || [])];
  return lines.filter((l) => l.value != null).map((l) => {
    const book = -sumOf(costs.filter((r) => r.line === l.key), (r) => r.here); const own = l.key === 'vehicle' ? -sumOf(garage, (r) => r.here) : 0; const lost = l.key === 'vehicle' ? -sumOf(cars.rows, (r) => r.lost) : 0; const won = l.key === 'car_sales' ? sumOf(sales, (s) => s.gain) : 0;
    return { key: l.key, costs: r2(book), garage: r2(own), cars: r2(lost), sold: r2(won), statement: r2(l.value), apart: r2(l.value - book - own - lost - won) };
  });
}

/** What is not complete, the first thing on the first sheet. */
export function openPoints({ month_name: name, closed, lines, checks, items, not_checked: never = [], hotels, sheets, late }) {
  const out = []; const add = (what, says, href = null) => out.push({ what, says, href });
  if (!closed) add('The month', `${name} is not closed. Every figure here can still change.`, 'month-close');
  else if (!closed.kept) add('The month', 'No figures were kept on the day it closed, so the figures are as they stand today.', 'month-close');
  for (const k of ['net_revenue', 'gross_profit', 'operating_profit']) { const l = lines.find((x) => x.key === k); if (l && l.value == null) add(l.label, `Not measured: ${l.why || 'a part is missing'}.`, 'income'); else if (l?.estimate && k !== 'net_revenue') add(l.label, `It is ${l.why}.`, 'income'); }
  for (const c of checks.filter((x) => x.state !== 'done')) add(c.label, `${c.says}${c.left ? ` Left open for ${c.left.who}: ${c.left.why}` : ''}`, c.href);
  if (!closed && items) add('What is missing', `${some(items, 'thing')} still ${items === 1 ? 'has' : 'have'} to be recorded or set aside. The last sheet names each one.`, 'missing');
  const loose = hotels.split.none; if (loose.bookings) add('Hotel rides on no invoice', `${some(loose.bookings, 'booking')}, AED ${f2(loose.amount)}: nobody has asked a hotel for ${loose.bookings === 1 ? 'it' : 'them'} on a numbered invoice.`, 'hotel-invoices');
  if (hotels.no_price) add('Hotel rides with no price', `${some(hotels.no_price, 'booking')} billed after the ride ${hotels.no_price === 1 ? 'has' : 'have'} no price, so what is owed for ${hotels.no_price === 1 ? 'it' : 'them'} is not known and not in the balance.`, 'receivables');
  if (late?.bills) add('Late bills', `${some(late.bills, 'bill')} for ${name}, AED ${f2(late.amount)}, came after it closed and ${late.bills === 1 ? 'counts' : 'count'} in a later month.`, 'month-close');
  for (const s of sheets.filter((x) => x.apart)) add(`Sheet ${s.name}`, `It comes to ${s.total == null ? 'nothing' : `AED ${f2(s.total)}`} and its page says AED ${f2(s.page_total)}: AED ${f2(Math.abs(s.apart))} apart. ${closed ? 'Something was changed after the month closed.' : 'Do not use this sheet, and tell the people who look after this app.'}`, s.href);
  for (const n of never) add(n.label, n.says);
  return out;
}

/** Everything both files and the page read, once. `d`: { month, last, today,
    closed, statement, lines, checks, items, payees, hotels (kept at the close
    or null), late }. */
export async function packOf(q, d) {
  const w = { month: d.month, last: d.last, today: d.today, statement: d.statement };
  const costs = await costRows(q, w); const garage = await garageRows(q, w); const hotels = d.hotels || await hotelsOn(q, w); const cars = await carRows(q, w); const bank = await bankRows(q, w); const sold = await soldIn(q, { from: d.month, to: d.last }); const { payees } = await payeesOf(q, d.today); const owed = await receivables(q, { today: d.today });
  const sales = sold.map((s) => ({ plate: s.plate, fleet_id: s.fleet_id, on: s.on, month: s.month, price: s.price / 100, worth: s.worth == null ? null : s.worth / 100, gain: s.gain == null ? null : s.gain / 100, why: s.missing_text, plates: s.plates, worth_day: s.worth_day }));
  return assemblePack(d, { costs, garage, hotels, cars, bank, sales, vat: await vatRows(q, { ...w, hotels, garage }), now: { suppliers: r2(sumOf(payees, (p) => p.balance)), hotels: owed.total } });
}
/** The two files from their parts, with nothing read. */
export function assemblePack(d, { costs, garage, hotels, cars, bank, sales, vat, now }) {
  const tie = costsTie({ statement: d.statement, costs, garage, cars, sales });
  const line = (k) => d.lines.find((l) => l.key === k) || null; const parts = (d.statement.operating_costs?.lines || []).flatMap((l) => l.parts || []);
  /* What the statement itself says came from the garage, from the cars and from
     the sales, by its own parts and not by these sheets. */
  const of = (test) => sumOf(parts.filter(test), (p) => p.value); const typed = new Set(parts.filter((p) => p.source === 'garage').map((p) => p.category));
  const said = { garage: r2(-of((p) => p.source === 'garage') - sumOf(costs.filter((r) => typed.has(r.category)), (r) => r.here)), cars: -of((p) => p.category === 'car_depreciation'), sold: of((p) => p.category === SALE_GAIN) };
  said.costs = r2(-sumOf(tie, (t) => t.statement) - said.garage - said.cars + said.sold);
  const op = line('operating_profit'); const owed = r2(sumOf(d.payees, (p) => p.balance)); const inv = hotels.invoices.filter((i) => i.of_month);
  const on = d.last < d.today ? d.last : d.today; const sheets = []; const month = { month: d.month }; const span = { from: d.month, to: d.last };
  /* `total` is added up from the rows of the sheet; `page_total` is the page's
     own answer. No total: the reason. A sheet with no row has no total either:
     nothing recorded is not AED 0.00. */
  /* CARS SOLD, ON THE FILE AS ON ITS PAGE: each sale after the bills it took.
     The sheet stopped before those bills and said "the same as its page" over
     AED 4,185.65 while the page said AED 4,710.65 (the review, 2026-12-27).
     The bills are on the Costs sheet too, so `costsTie` goes on taking the part
     before them, and nothing is counted twice. */
  const bills = costs.filter((r) => r.category === SALE_COST && r.here); const sold = sales.map((s) => { const mine = bills.filter((r) => (s.plates || [s.plate]).includes(r.plate)); const c = sumOf(mine, (r) => r.here); return { ...s, costs: c, after: s.gain == null ? null : r2(s.gain - c), bills: mine }; });
  const sold_rest = r2(sumOf(bills, (r) => r.here) - sumOf(sold, (s) => s.costs)); const sold_all = known(sales, 'gain') || bills.length ? r2(sumOf(sales, (s) => s.gain) - sumOf(bills, (r) => r.here)) : null;
  const sheet = (key, name, what, total, page_total, o) => { const x = { key, name, what, total: total == null ? null : r2(total), page_total: page_total == null ? null : r2(page_total), rows: 0, absent: null, note: '', only: null, on_page: null, page: null, href: null, ...o }; if (!x.rows) Object.assign(x, { total: null, absent: x.absent || 'Nothing is recorded for the month' });
    x.apart = x.page_total == null || (x.total == null && !x.page_total) ? null : r2((x.total || 0) - x.page_total); sheets.push(x); };
  sheet('income', 'Income Statement', T.OPERATING_PROFIT, op?.value ?? null, op?.value ?? null, { rows: d.lines.length, page: d.closed?.kept ? 'Month close' : 'Income Statement', href: d.closed?.kept ? 'month-close' : 'income', ask: d.closed?.kept ? month : span, absent: op?.value == null ? `Not measured: ${op?.why || 'a part is missing'}` : null });
  sheet('costs', 'Costs', 'Counted in the month', sumOf(costs, (r) => r.here), said.costs, { rows: costs.length, page: 'Income Statement', href: 'income', ask: span, note: 'With the garage\u2019s work and the cars\u2019 loss of value it is every cost on the statement.' });
  sheet('garage', 'Garage work', 'The company\u2019s part', sumOf(garage, (r) => r.here), said.garage, { rows: garage.length, page: 'Income Statement', href: 'income', ask: span, note: 'A line counts on the day of its invoice. The Garage page counts a visit on the day the car went in.' });
  sheet('suppliers', 'Suppliers', `Owed on ${on}`, owed, null, { rows: d.payees.length, page: 'Suppliers', href: 'suppliers', on_page: now.suppliers });
  sheet('hotels', 'Hotels', `Owed on ${on}`, hotels.owed == null ? null : sumOf(hotels.rows, (r) => r.owed), hotels.owed, { rows: hotels.rows.length, page: 'Hotels owed', href: 'receivables', on_page: now.hotels, absent: hotels.owed_why });
  sheet('invoices', 'Hotel invoices', 'Invoiced in the month', sumOf(inv, (i) => i.gross), null, { rows: hotels.invoices.length, page: 'Hotel invoices', href: 'hotel-invoices' });
  sheet('cars', 'Cars', 'Value lost in the month', known(cars.rows, 'lost') ? sumOf(cars.rows, (r) => r.lost) : null, said.cars, { rows: cars.rows.length, absent: (cars.rows.length || cars.missing.length) && !known(cars.rows, 'lost') ? 'Not known: no car of ours has a price and a rule yet' : null, page: 'Profit per car', href: 'profit-car', ask: span, note: cars.missing.length ? cars.missing.map((m) => `${m.count} of ${some(m.of, 'car')}: ${m.text}`).join('; ') : '' });
  if (sales.length) sheet('sold', 'Cars sold', 'Gain or loss', sold_all, line('car_sales')?.value ?? null, { rows: sales.length, absent: sold_all == null ? 'Not known: the last column says why' : null, page: 'Cars sold', href: 'cars-sold', ask: span, note: 'After the bills it took to sell them, which are on the Costs sheet too.' });
  sheet('bank', 'Bank', 'Lines with no match', null, null, { rows: bank.length, page: 'Bank match', href: 'bank-match', param: d.month, count: bank.reduce((a, b) => a + b.lines - b.matched, 0), of: bank.reduce((a, b) => a + b.lines, 0), absent: bank.length ? null : 'No bank account is on the list for this month' });
  sheet('vat', 'VAT', 'VAT on bills of the month', vat.paid, null, { rows: vat.rows.length, absent: vat.paid_why, only: 'tax', page: null, href: null, note: `${vat.rows.some((r) => r.side === 'charged') ? `VAT on hotel invoices less credit notes: AED ${f2(vat.charged)}.` : 'No hotel invoice is dated in the month.'}${vat.not_said ? ` Bills of AED ${f2(vat.not_said)} do not say how much of it is VAT.` : ''}` });
  sheet('checks', 'Checks and what is missing', 'Not met', null, null, { rows: d.checks.length + (d.closed ? 0 : d.items.length), page: 'Month close', href: 'month-close', ask: month, count: d.checks.filter((c) => c.state !== 'done').length, of: d.checks.length });
  const pack = { month: d.month, month_name: d.month_name, last: d.last, closed: d.closed, costs, garage, payees: d.payees, hotels, cars, sales: sold, sold_rest, sold_all, bank, vat, tie, sheets, driver_pay: line('driver_pay') };
  pack.open = openPoints({ ...d, items: d.items.length, hotels, sheets, late: d.late });
  pack.apart = [...sheets.filter((s) => s.apart).map((s) => s.name), ...tie.filter((t) => t.apart).map((t) => t.key)];
  return pack;
}
