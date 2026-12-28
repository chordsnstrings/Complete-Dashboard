/* WHAT THE COMPANY OWES, TO WHOM, AND WHAT WAS PAID.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 9, COMPANY-SYSTEM-PLAN 4.7 and 6.2.

   THE DEFECT. The cost book held every bill and nothing about paying it. A
   bill could be paid twice, or be a month late, and no page could say either.

   ONE LIST OF BILLS, NOT TWO. A bill is a cost with a supplier (cost_entry) or
   an invoice on a garage visit (garage_invoice). They are read here and copied
   nowhere, so a bill undone in the cost book is gone from here in the same
   moment. What this file adds is its due date and the payments against it.

   THE ARITHMETIC, which every figure on the page comes from:
       left on a bill   = the bill, with VAT, less the payments against it
       paid ahead       = payments less what they were put against
       balance          = bills less payments = left on every bill less paid ahead
   and it is worked out in one place, payeesOf().

   WHAT COUNTS. A bill that waits for a second person is on the list and in no
   total: nobody has accepted it yet. A payment that waits for one has not paid
   anything. Both are said beside the total, in words.

   A PAYMENT IS NOT A COST. The cost is in the month of the work, from the bill.
   Paying in December what was done in November changes the bank and changes
   what is owed, and leaves both months' profit as it was.

   A GARAGE'S INVOICE is owed as printed. Where an insurer, a warranty or the
   driver pays the garage (garage_visit.who_pays), only the excess lines are the
   company's, exactly as the Income Statement counts them (garageSql in
   api/cost_statement.js). */
import { garageCarsSql, LINE_WAITS } from './garage_sql.js';
import { WAITING, UNDONE, sayWho } from './cost_statement.js';
import { refuseOwn } from './access/actor.js';

const daysTo = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const WAYS = Object.freeze([['bank', 'Bank transfer'], ['card', 'Company card'], ['cheque', 'Check'], ['cash', 'Cash']]);
/* A payment that has paid: nobody turned it down or undid it, and where a
   second person is needed one has approved it. */
export const PAID = (p) => `(${p}.refused_by IS NULL AND ${p}.undone_by IS NULL AND (NOT ${p}.needs_second OR ${p}.approved_by IS NOT NULL))`;
export const PAY_WAITS = (p) => `(${p}.refused_by IS NULL AND ${p}.undone_by IS NULL AND ${p}.needs_second AND ${p}.approved_by IS NULL)`;

/* Every bill, as it stood at the end of `asOf` ($1). Built when it is asked for:
   this file and cost_statement.js read each other. */
const billsSql = () => `WITH car AS (${garageCarsSql}), paid AS (
    SELECT t.entry_id, t.garage_invoice_id, coalesce(sum(t.amount) FILTER (WHERE ${PAID('p')}), 0) AS paid, coalesce(sum(t.amount) FILTER (WHERE ${PAY_WAITS('p')}), 0) AS paying
      FROM supplier_payment_part t JOIN supplier_payment p ON p.id = t.payment_id WHERE p.paid_on <= $1::date GROUP BY 1, 2),
  due AS (SELECT DISTINCT ON (coalesce(entry_id, 0), coalesce(garage_invoice_id, 0)) entry_id, garage_invoice_id, due_on, why, set_by FROM bill_due ORDER BY coalesce(entry_id, 0), coalesce(garage_invoice_id, 0), id DESC),
  term AS (SELECT DISTINCT ON (coalesce(supplier_id, 0), coalesce(garage_id, 0)) supplier_id, garage_id, days FROM supplier_terms ORDER BY coalesce(supplier_id, 0), coalesce(garage_id, 0), id DESC)
  SELECT 'c' || e.id AS key, 's' || e.supplier_id AS payee, e.invoice_number AS number, to_char(e.bill_date, 'YYYY-MM-DD') AS bill_date, c.label AS what, e.plate, e.gross::float AS amount,
         ${WAITING('e')} AS waiting, coalesce(paid.paid, 0)::float AS paid, coalesce(paid.paying, 0)::float AS paying, to_char(coalesce(due.due_on, e.bill_date + term.days), 'YYYY-MM-DD') AS due_on,
         CASE WHEN due.due_on IS NOT NULL THEN 'bill' WHEN term.days IS NOT NULL THEN 'terms' END AS due_from, e.entered_by, (e.receipt_sha IS NOT NULL) AS has_proof, NULL::bigint AS visit_id, NULL::text AS who_pays
    FROM cost_entry e JOIN cost_category c ON c.code = e.category LEFT JOIN paid ON paid.entry_id = e.id LEFT JOIN due ON due.entry_id = e.id LEFT JOIN term ON term.supplier_id = e.supplier_id
   WHERE e.supplier_id IS NOT NULL AND e.reverses_id IS NULL AND e.refused_by IS NULL AND NOT ${UNDONE('e')} AND e.bill_date <= $1::date
  UNION ALL
  SELECT 'g' || i.id, 'g' || i.garage_id, i.number, to_char(coalesce(i.invoice_date, (i.added_at AT TIME ZONE 'Asia/Dubai')::date), 'YYYY-MM-DD'), 'Garage visit', v.plate,
         (CASE WHEN coalesce(v.who_pays, 'company') = 'company' THEN coalesce(i.total_incl, l.whole) WHEN v.who_pays = 'driver' THEN 0 ELSE coalesce(l.excess, 0) END)::float,
         coalesce(l.waits, false), coalesce(paid.paid, 0)::float, coalesce(paid.paying, 0)::float, to_char(coalesce(due.due_on, coalesce(i.invoice_date, (i.added_at AT TIME ZONE 'Asia/Dubai')::date) + term.days), 'YYYY-MM-DD'),
         CASE WHEN due.due_on IS NOT NULL THEN 'bill' WHEN term.days IS NOT NULL THEN 'terms' END, i.added_by, false, v.id, nullif(coalesce(v.who_pays, 'company'), 'company')
    FROM garage_invoice i JOIN garage_visit v ON v.id = i.visit_id LEFT JOIN car ON car.plate = v.plate
    LEFT JOIN LATERAL (SELECT sum(x.parts + x.labour + x.vat) AS whole, sum(x.parts + x.labour + x.vat) FILTER (WHERE x.work_type = 'excess') AS excess, bool_or(${LINE_WAITS('x')}) AS waits FROM garage_line x WHERE x.invoice_id = i.id AND x.voided_at IS NULL) l ON true
    LEFT JOIN paid ON paid.garage_invoice_id = i.id LEFT JOIN due ON due.garage_invoice_id = i.id LEFT JOIN term ON term.garage_id = i.garage_id
   WHERE i.voided_at IS NULL AND v.voided_at IS NULL AND coalesce(i.invoice_date, (i.added_at AT TIME ZONE 'Asia/Dubai')::date) <= $1::date`;

/** Why a supplier's own balance is not ours. Each way has two causes and the
    app cannot tell which, so both are said: "a bill of theirs may not be here"
    stood beside a difference that was exactly a payment we had made. */
export const whyOff = (d) => (!d ? null : d > 0 ? 'a bill of theirs is not here, or a payment of ours is not on their statement' : 'a payment they have is not here, or a bill we have is not on their statement');
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const KINDS = { garage: 'Garage', insurer: 'Insurance company', government: 'Government', landlord: 'Landlord', telecom: 'Telephone or internet', software: 'Software', lease: 'Car lease or rental', bank: 'Bank', other: 'Other' };

/** Every bill and every supplier, as they stood at the end of `asOf`. The one
    place a balance is worked out. */
export async function payeesOf(q, asOf, today = asOf) {
  const [bills, pays, people, terms, says] = await Promise.all([
    q(billsSql(), [asOf]),
    q(`SELECT coalesce('s' || p.supplier_id, 'g' || p.garage_id) AS payee, coalesce(sum(p.amount) FILTER (WHERE ${PAID('p')}), 0)::float AS paid, coalesce(sum(p.amount) FILTER (WHERE ${PAY_WAITS('p')}), 0)::float AS paying,
          count(*) FILTER (WHERE ${PAY_WAITS('p')})::int AS waits, to_char(max(p.paid_on) FILTER (WHERE ${PAID('p')}), 'YYYY-MM-DD') AS last FROM supplier_payment p WHERE p.paid_on <= $1::date GROUP BY 1`, [asOf]),
    q(`SELECT 's' || id AS payee, name, kind, trn, (retired_at IS NOT NULL) AS retired FROM supplier UNION ALL SELECT 'g' || id, name, 'garage', NULL, (retired_at IS NOT NULL) FROM garage`),
    q(`SELECT DISTINCT ON (payee) payee, days FROM (SELECT id, coalesce('s' || supplier_id, 'g' || garage_id) AS payee, days FROM supplier_terms) t ORDER BY payee, id DESC`),
    q(`SELECT DISTINCT ON (payee) payee, as_of, balance, entered_by FROM (SELECT id, coalesce('s' || supplier_id, 'g' || garage_id) AS payee, to_char(as_of, 'YYYY-MM-DD') AS as_of, balance::float AS balance, entered_by FROM supplier_statement WHERE as_of <= $1::date) t ORDER BY payee, as_of DESC, id DESC`, [asOf]),
  ]);
  const by = new Map(people.map((p) => [p.payee, p])); const payOf = new Map(pays.map((p) => [p.payee, p])); const termOf = new Map(terms.map((t) => [t.payee, t.days])); const sayOf = new Map(says.map((s) => [s.payee, s]));
  const out = bills.map((b) => {
    const who = by.get(b.payee) || { name: 'A supplier', kind: 'other' };
    const left = b.waiting || b.amount == null ? null : r2(b.amount - b.paid);
    const late = left > 0 && b.due_on && b.due_on < today ? daysTo(b.due_on, today) : 0;
    const state = b.amount == null ? 'no_amount' : b.waiting ? 'waiting' : b.amount === 0 ? 'not_ours' : left <= 0 ? 'paid' : late ? 'late' : b.due_on ? 'due' : 'no_date';
    return { ...b, visit_id: b.visit_id == null ? null : Number(b.visit_id), amount: b.amount == null ? null : r2(b.amount), supplier: who.name, kind: who.kind, left, late_days: late, due_in: b.due_on && !late ? daysTo(today, b.due_on) : null, state, part_paid: left > 0 && b.paid > 0 };
  });
  const keys = [...new Set([...out.map((b) => b.payee), ...payOf.keys()])];
  const payees = keys.map((k) => {
    const who = by.get(k) || { name: 'A supplier', kind: 'other' }; const mine = out.filter((b) => b.payee === k && b.left != null); const p = payOf.get(k);
    const billed = r2(mine.reduce((a, b) => a + b.amount, 0)); const paid = r2(p?.paid); const put = r2(mine.reduce((a, b) => a + b.paid, 0));
    const left = r2(billed - put); const ahead = r2(paid - put); const waiting = out.filter((b) => b.payee === k && b.state === 'waiting');
    const lateB = mine.filter((b) => b.state === 'late');
    return { payee: k, name: who.name, kind: who.kind, kind_label: KINDS[who.kind] || 'Other', trn: who.trn || null, retired: Boolean(who.retired), bills: mine.filter((b) => b.amount > 0).length, billed, paid, left, ahead, balance: r2(left - ahead),
      open_bills: mine.filter((b) => b.left > 0).length, late: r2(lateB.reduce((a, b) => a + b.left, 0)), late_bills: lateB.length, waiting_bills: waiting.length, waiting: r2(waiting.reduce((a, b) => a + b.amount, 0)),
      paying: r2(p?.paying), waiting_payments: p?.waits || 0, last_paid: p?.last || null, terms_days: termOf.has(k) ? Number(termOf.get(k)) : null, says: sayOf.get(k) || null };
  }).sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
  return { bills: out, payees };
}

/** The payment that stands against one cost, if there is one. */
export async function paidOn(tq, entryId) {
  const [p] = await tq(`SELECT p.id, t.amount::float AS amount, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on FROM supplier_payment_part t JOIN supplier_payment p ON p.id = t.payment_id
      WHERE t.entry_id = $1 AND p.refused_by IS NULL AND p.undone_by IS NULL ORDER BY p.id LIMIT 1`, [entryId]);
  return p ? { ...p, id: Number(p.id) } : null;
}
/** The due date typed with a bill. Nothing typed is nothing guessed: the
    supplier's usual days answer then, or the page says there is no due date. */
export async function bookDue(kit, tq, { entry_id: entry, billed, due_on: v, supplier, by }) {
  if (kit.blank(v)) return null;
  const due = kit.day(v, 'The day it is due');
  if (!supplier) kit.no('Only a bill from a supplier has a due date. Choose the supplier.');
  if (due < billed) kit.no('The day it is due is before the date of the bill.');
  await tq(`INSERT INTO bill_due (entry_id, due_on, set_by) VALUES ($1, $2::date, $3)`, [entry, due, by]);
  return due;
}

export function supplierBook(app, kit) {
  const { q, read, write, no, missing, clash, text, reason, day, id, money, blank, aed, r2: round, addDays, today, second, proof, oneAtATime, closedMonthRefusal } = kit;
  const payeeKey = (v) => { const s = String(v ?? '').trim(); if (!/^[sg]\d{1,15}$/.test(s)) no('Choose the supplier from the list.'); return s; };
  const payeeOf = async (tq, v) => {
    const k = payeeKey(v); const [row] = await tq(k[0] === 's' ? `SELECT id, name, (retired_at IS NOT NULL) AS retired FROM supplier WHERE id = $1::bigint` : `SELECT id, name, (retired_at IS NOT NULL) AS retired FROM garage WHERE id = $1::bigint`, [k.slice(1)]);
    if (!row) missing('That supplier is not on the list.');
    return { key: k, supplier_id: k[0] === 's' ? row.id : null, garage_id: k[0] === 'g' ? row.id : null, name: row.name };
  };
  /* Every one of them: a list cut at 500 had a total and a running balance
     that left the rest out and did not say so. */
  const paymentsOf = (rq, { payee = null, from = null } = {}) => rq(`SELECT p.id, coalesce('s' || p.supplier_id, 'g' || p.garage_id) AS payee, coalesce(s.name, g.name) AS supplier, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on, p.amount::float AS amount, p.way, p.reference, p.note,
        p.entered_by, to_char(p.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on, p.approved_by, p.refused_by, p.refused_why, p.undone_by, p.undone_why, (p.receipt_sha IS NOT NULL) AS has_proof,
        CASE WHEN p.undone_by IS NOT NULL THEN 'undone' WHEN p.refused_by IS NOT NULL THEN 'refused' WHEN ${PAY_WAITS('p')} THEN 'waiting' ELSE 'paid' END AS state,
        (SELECT coalesce(json_agg(json_build_object('bill', coalesce('c' || t.entry_id, 'g' || t.garage_invoice_id), 'number', coalesce(e.invoice_number, i.number), 'amount', t.amount::float) ORDER BY t.id), '[]') FROM supplier_payment_part t
           LEFT JOIN cost_entry e ON e.id = t.entry_id LEFT JOIN garage_invoice i ON i.id = t.garage_invoice_id WHERE t.payment_id = p.id) AS parts,
        (SELECT json_build_object('line_id', m.line_id, 'on', to_char(l.booked_on, 'YYYY-MM-DD')) FROM bank_match m JOIN bank_line l ON l.id = m.line_id WHERE m.kind = 'supplier' AND m.target = p.id::text AND m.undone_at IS NULL) AS bank
      FROM supplier_payment p LEFT JOIN supplier s ON s.id = p.supplier_id LEFT JOIN garage g ON g.id = p.garage_id
     WHERE ($1::text IS NULL OR coalesce('s' || p.supplier_id, 'g' || p.garage_id) = $1) AND ($2::date IS NULL OR p.paid_on >= $2::date OR ${PAY_WAITS('p')}) ORDER BY p.paid_on DESC, p.id DESC`, [payee, from])
    .then((rows) => rows.map((p) => ({ ...p, id: Number(p.id), way_label: WAYS.find(([w]) => w === p.way)?.[1] || p.way })));

  /* GET /api/costs/suppliers: the page. Every bill with something left on it,
     every bill that waits, every supplier with his balance, and the payments
     of the last ninety days. */
  app.get('/api/costs/suppliers', read(async () => {
    const now = today(); const { bills, payees } = await payeesOf(q, now); const week = addDays(now, 7);
    /* What each supplier's own statement said, against what we had that day. */
    /* Statements come at a month's end, so many share one day: each day is
       worked out once, not once for every supplier. */
    const checked = []; const byDay = new Map([[now, payees]]); const onDay = async (d) => { if (!byDay.has(d)) byDay.set(d, (await payeesOf(q, d)).payees); return byDay.get(d); };
    for (const p of payees.filter((x) => x.says)) {
      const then = (await onDay(p.says.as_of)).find((x) => x.payee === p.payee);
      const ours = then ? then.balance : 0;
      checked.push({ payee: p.payee, name: p.name, as_of: p.says.as_of, theirs: p.says.balance, ours, difference: round(p.says.balance - ours), why: whyOff(round(p.says.balance - ours)), entered_by: p.says.entered_by });
    }
    const known = await q(`SELECT 's' || s.id AS payee, s.name, s.kind, s.trn, s.added_by, to_char(s.added_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS added_on FROM supplier s WHERE s.retired_at IS NULL UNION ALL SELECT 'g' || g.id, g.name, 'garage', NULL, g.created_by, to_char(g.created_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') FROM garage g WHERE g.retired_at IS NULL ORDER BY 2`);
    const open = bills.filter((b) => b.left > 0); const sum = (list, f = 'left') => round(list.reduce((a, b) => a + (b[f] || 0), 0));
    const waiting = bills.filter((b) => b.state === 'waiting'); const group = (list) => ({ amount: sum(list), bills: list.length });
    const order = { late: 0, due: 1, no_date: 2, waiting: 3, no_amount: 4 };
    return { today: now, week_end: week, owed: sum(payees, 'balance'), left: sum(open), ahead: sum(payees, 'ahead'), open_bills: open.length,
      late: group(open.filter((b) => b.state === 'late')), week: group(open.filter((b) => b.state === 'due' && b.due_on <= week)), later: group(open.filter((b) => b.state === 'due' && b.due_on > week)), no_date: group(open.filter((b) => b.state === 'no_date')),
      waiting: { amount: sum(waiting, 'amount'), bills: waiting.length }, paying: { amount: sum(payees, 'paying'), payments: payees.reduce((a, p) => a + p.waiting_payments, 0) },
      borne_by_others: bills.filter((b) => b.state === 'not_ours').length,
      bills: bills.filter((b) => b.state in order).sort((a, b) => order[a.state] - order[b.state] || String(a.due_on || '9').localeCompare(String(b.due_on || '9')) || a.supplier.localeCompare(b.supplier)),
      payees: payees.filter((p) => p.billed || p.paid || p.waiting_bills || p.waiting_payments), checked, payments: await paymentsOf(q, { from: addDays(now, -90) }), payments_from: addDays(now, -90),
      suppliers: known.map((k) => ({ ...k, kind_label: KINDS[k.kind] || 'Other', terms_days: payees.find((p) => p.payee === k.payee)?.terms_days ?? null })), ways: WAYS.map(([code, label]) => ({ code, label })) };
  }));

  /* One supplier's account: bills up, payments down, and the balance after
     each line, so the last line is the balance on the list. */
  app.get('/api/costs/supplier', read(async (req) => {
    const p = await payeeOf(q, req.query.payee); const now = today(); const { bills, payees } = await payeesOf(q, now);
    const me = payees.find((x) => x.payee === p.key) || null; const mine = bills.filter((b) => b.payee === p.key); const pays = await paymentsOf(q, { payee: p.key });
    const rows = [...mine.filter((b) => b.left != null && b.amount > 0).map((b) => ({ on: b.bill_date, what: 'bill', words: `Bill${b.number ? ` ${b.number}` : ''}`, bill: b.key, up: b.amount, down: null })),
      ...pays.filter((x) => x.state === 'paid').map((x) => ({ on: x.paid_on, what: 'payment', words: `${x.way_label}${x.reference ? `, ${x.reference}` : ''}`, payment: x.id, up: null, down: x.amount }))]
      .sort((a, b) => a.on.localeCompare(b.on) || (a.what === 'bill' ? -1 : 1));
    let run = 0; for (const r of rows) { run = round(run + (r.up || 0) - (r.down || 0)); r.balance = run; }
    return { today: now, payee: p.key, name: p.name, account: me, lines: rows, bills: mine, payments: pays, balance: me ? me.balance : 0 };
  }));

  /* ── paying ────────────────────────────────────────────────────────── */
  app.post('/api/costs/payment', write(async (tq, b, by, { dry, ip }) => {
    await oneAtATime(tq);
    const p = await payeeOf(tq, b.payee); const now = today();
    const on = day(b.paid_on, 'The day it was paid'); if (on > now) no('The day it was paid is in the future. Record a payment once the money has left.');
    const amount = money(b.amount, 'The amount paid'); const way = String(b.way || ''); if (!WAYS.some(([w]) => w === way)) no('Say how it was paid.');
    const reference = text(b.reference, 'The reference', 120); const note = text(b.note, 'The note');
    const shut = await closedMonthRefusal(tq, [on]); if (shut) clash(shut);
    const { bills, payees } = await payeesOf(tq, now); const mine = bills.filter((x) => x.payee === p.key);
    const parts = []; const seen = new Set();
    for (const x of Array.isArray(b.parts) ? b.parts.filter((y) => y && !blank(y.amount) && Number(String(y.amount).replace(/,/g, '')) !== 0) : []) {
      const k = String(x.bill || ''); const bill = mine.find((y) => y.key === k);
      if (!bill) no(`That bill is not one of ${p.name}\u2019s.`);
      if (seen.has(k)) no(`Bill ${bill.number || k} is there twice.`); seen.add(k);
      if (bill.state === 'waiting') clash(`Bill ${bill.number || k} still waits for a second person. Approve it before it is paid.`);
      const part = money(x.amount, `The part for bill ${bill.number || k}`);
      const free = round(bill.left - bill.paying);
      if (part > free) clash(`Bill ${bill.number || k} has ${aed(Math.max(free, 0))} left to pay${bill.paying ? `, with ${aed(bill.paying)} in a payment that waits for a second person` : ''}. ${aed(part)} is more than that.`, { left: free });
      parts.push({ k, part, bill });
    }
    const put = round(parts.reduce((a, x) => a + x.part, 0)); const over = round(amount - put);
    if (over < 0) no(`The bills come to ${aed(put)} and the payment is ${aed(amount)}. Pay more, or put less on a bill.`);
    if (over > 0 && b.ahead_ok !== true) clash(`${aed(over)} of it is for no bill. Put it on a bill, or say it is paid ahead: it then waits in ${p.name}\u2019s account.`, { ask_ahead: true, ahead: over });
    /* The same money to the same supplier on one day is asked about once. */
    const [twin] = await tq(`SELECT id, entered_by, reference FROM supplier_payment WHERE coalesce(supplier_id, 0) = coalesce($1::bigint, 0) AND coalesce(garage_id, 0) = coalesce($2::bigint, 0) AND paid_on = $3::date AND amount = $4::numeric AND refused_by IS NULL AND undone_by IS NULL LIMIT 1`, [p.supplier_id, p.garage_id, on, amount]);
    if (twin && b.allow_duplicate !== true) clash(`${aed(amount)} to ${p.name} on ${on} is already recorded once, by ${sayWho(twin.entered_by)}${twin.reference ? `, reference ${twin.reference}` : ''} (payment ${twin.id}). Is this a second, real payment?`, { duplicate_of: Number(twin.id), ask_duplicate: true });
    const type = { label: 'A payment', second_person: 'above_limit', needs_proof: false }; const need = await second(tq, type, amount, on); const pic = await proof(tq, type, b, dry);
    const [row] = await tq(`INSERT INTO supplier_payment (supplier_id, garage_id, paid_on, amount, way, reference, note, receipt_sha, needs_second, second_why, entered_by, entered_ip) VALUES ($1,$2,$3::date,$4::numeric,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [p.supplier_id, p.garage_id, on, amount, way, reference, note, pic.sha, need.needs, need.why, by, ip]);
    for (const x of parts) await tq(`INSERT INTO supplier_payment_part (payment_id, entry_id, garage_invoice_id, amount) VALUES ($1, $2, $3, $4::numeric)`, [row.id, x.k[0] === 'c' ? x.k.slice(1) : null, x.k[0] === 'g' ? x.k.slice(1) : null, x.part]);
    const was = payees.find((x) => x.payee === p.key)?.balance || 0;
    return { id: dry ? null : Number(row.id), payee: p.key, supplier: p.name, amount, ahead: over, needs_second: need.needs, effect: { before: was, after: round(was - amount) },
      checks: [...parts.map((x) => ({ ok: true, text: `Bill ${x.bill.number || x.k}: ${aed(x.part)} of the ${aed(x.bill.left)} left${round(x.bill.left - x.part) > 0 ? `, and ${aed(x.bill.left - x.part)} stays open` : ', so it is paid in full'}.` })),
        ...(over ? [{ ok: false, text: `${aed(over)} is paid ahead and is for no bill yet.` }] : []), { ok: true, text: need.why }],
      sentence: `${aed(amount)} to ${p.name} on ${on}. What the company owes ${p.name} goes from ${aed(was)} to ${aed(was - amount)}${need.needs ? ', once a second person approves it' : ''}. No cost changes: the bills are already in it.` };
  }));

  const paymentFor = async (tq, v) => {
    const [p] = await tq(`SELECT p.id, p.amount::float AS amount, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on, p.needs_second, p.entered_by, p.approved_by, p.refused_by, p.undone_by, coalesce(s.name, g.name) AS supplier FROM supplier_payment p LEFT JOIN supplier s ON s.id = p.supplier_id LEFT JOIN garage g ON g.id = p.garage_id WHERE p.id = $1::bigint FOR UPDATE OF p`, [id(v, 'That payment')]);
    if (!p) missing('There is no such payment.');
    if (p.undone_by) clash('That payment was undone.'); if (p.refused_by) clash('That payment was turned down.');
    const shut = await closedMonthRefusal(tq, [p.paid_on]); if (shut) clash(shut);
    return p;
  };
  app.post('/api/costs/payment/approve', write(async (tq, b, by) => {
    await oneAtATime(tq);
    const p = await paymentFor(tq, b.id); const yes = b.answer === 'approve';
    if (!yes && b.answer !== 'refuse') no('Say whether you approve it or not.');
    if (!p.needs_second || p.approved_by) clash('That payment does not wait for anybody.');
    refuseOwn(clash, by, p.entered_by, 'You entered this payment. A second person must approve it.');
    if (yes) await tq(`UPDATE supplier_payment SET approved_by = $2, approved_at = now() WHERE id = $1`, [p.id, by]);
    else await tq(`UPDATE supplier_payment SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [p.id, by, reason(b.why, 'Say why it is turned down.')]);
    return { id: Number(p.id), sentence: yes ? `${aed(p.amount)} to ${p.supplier} is approved and comes off what the company owes.` : `${aed(p.amount)} to ${p.supplier} is turned down. It paid nothing.` };
  }));
  app.post('/api/costs/payment/undo', write(async (tq, b, by) => {
    await oneAtATime(tq);
    const p = await paymentFor(tq, b.id); const why = reason(b.why, 'Say why it is undone.');
    const [m] = await tq(`SELECT to_char(l.booked_on, 'YYYY-MM-DD') AS on FROM bank_match m JOIN bank_line l ON l.id = m.line_id WHERE m.kind = 'supplier' AND m.target = $1::text AND m.undone_at IS NULL`, [String(p.id)]);
    if (m) clash(`The bank shows this payment on ${m.on}. Undo that match on Bank match first.`);
    await tq(`UPDATE supplier_payment SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE id = $1`, [p.id, by, why]);
    return { id: Number(p.id), sentence: `The payment of ${aed(p.amount)} to ${p.supplier} is undone. Its bills are open again, and the payment stays on the list.` };
  }));

  /* ── what is known about a bill and a supplier ─────────────────────── */
  app.post('/api/costs/bill/due', write(async (tq, b, by) => {
    const { bills } = await payeesOf(tq, today()); const x = bills.find((y) => y.key === String(b.bill || '')); if (!x) missing('There is no such bill.');
    const due = day(b.due_on, 'The day it is due'); if (due < x.bill_date) no('The day it is due is before the date of the bill.');
    if (x.due_from === 'bill' && x.due_on === due) clash(`It is already due on ${due}.`);
    const why = x.due_from === 'bill' ? reason(b.why, 'Say why the day moves, in a few words.') : text(b.why, 'The reason');
    await tq(`INSERT INTO bill_due (entry_id, garage_invoice_id, due_on, why, set_by) VALUES ($1, $2, $3::date, $4, $5)`, [x.key[0] === 'c' ? x.key.slice(1) : null, x.key[0] === 'g' ? x.key.slice(1) : null, due, why, by]);
    return { sentence: `Bill ${x.number || x.key} from ${x.supplier} is due on ${due}${x.due_on ? `. It was ${x.due_on}` : ''}.` };
  }));
  app.post('/api/costs/supplier/terms', write(async (tq, b, by) => {
    const p = await payeeOf(tq, b.payee); const s = String(b.days ?? '').trim(); if (!/^\d{1,3}$/.test(s) || Number(s) > 365) no('Type the number of days, from 0 to 365.');
    await tq(`INSERT INTO supplier_terms (supplier_id, garage_id, days, set_by) VALUES ($1, $2, $3, $4)`, [p.supplier_id, p.garage_id, Number(s), by]);
    return { sentence: `A bill from ${p.name} with no due date of its own is due ${Number(s)} days after its date.` };
  }));
  app.post('/api/costs/supplier/statement', write(async (tq, b, by) => {
    const p = await payeeOf(tq, b.payee); const on = day(b.as_of, 'The date on the statement'); if (on > today()) no('The date on the statement is in the future.');
    const raw = String(b.balance ?? '').trim().replace(/,/g, ''); if (!/^-?\d{1,9}(\.\d{1,2})?$/.test(raw)) no('Type the balance the statement shows, like 1250.50.');
    const ours = (await payeesOf(tq, on)).payees.find((x) => x.payee === p.key)?.balance || 0; const diff = round(Number(raw) - ours);
    await tq(`INSERT INTO supplier_statement (supplier_id, garage_id, as_of, balance, note, entered_by) VALUES ($1, $2, $3::date, $4::numeric, $5, $6)`, [p.supplier_id, p.garage_id, on, raw, text(b.note, 'The note'), by]);
    return { ours, difference: diff, sentence: diff === 0 ? `${p.name} says ${aed(raw)} on ${on}, and so do we.`
      : `${p.name} says ${aed(raw)} on ${on} and we have ${aed(ours)}: ${aed(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than we have. ${whyOff(diff).replace(/^a/, 'A')}.` };
  }));
}
