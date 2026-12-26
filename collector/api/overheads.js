/* WHAT THE COMPANY EXPECTS EVERY MONTH, AND WHETHER IT CAME.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 9, COMPANY-SYSTEM-PLAN 4.7 and 4.8.

   THE DEFECT. The cost book asked for one office rent a month, whatever the
   company rents. With two offices, the first bill answered for both and the
   second could stay away for a year without anybody being told. A trade
   licence, a subscription and a lease were asked for by nobody at all.

   So a person writes down what is expected: a name, its type, the supplier, the
   month it starts and, when there is one, the last month. Each line is asked
   for every month it runs, and stands on What is missing until a cost answers
   it. It is a question and never a cost: nothing here is added to a total.

   WHAT ANSWERS A LINE, for one month:
     1. a cost a person tied to it;
     2. else a cost of the same type from the same supplier for that month;
     3. else, for a line with no supplier, a cost of the same type that no other
        line has taken.
   One cost answers one line. A cost that covers a year answers it for each of
   the twelve months, by the days it is for (service_from to service_to) and not
   by the day it was billed. A cost that still waits for a second person is
   "waiting", which is not in. */
/* cost_statement.js reads this file and this file reads its three rules. They
   are used inside functions only, so the circle does no harm. */
import { COUNTED, UNDONE, WAITING } from './cost_statement.js';
import { monthEnd, monthName, nextMonth } from './period_lock.js';

/** Every expected line in every month of `months` ('YYYY-MM-01'), with what
    answered it: [{ overhead, month, state: 'in'|'waiting'|'set_aside'|'missing',
    entry, skip }]. */
export async function overheadMonths(q, months) {
  if (!months.length) return [];
  const sorted = [...months].sort(); const a = sorted[0]; const b = sorted[sorted.length - 1];
  const items = await q(`SELECT o.id, o.category, c.label AS type, c.line, c.owner, c.due_day, o.label, o.supplier_id, s.name AS supplier, o.amount::float AS amount,
        to_char(o.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(o.ends_on, 'YYYY-MM-DD') AS ends_on, o.note, o.entered_by, to_char(o.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS entered_on,
        o.ended_by, o.ended_why
      FROM overhead o JOIN cost_category c ON c.code = o.category LEFT JOIN supplier s ON s.id = o.supplier_id
     WHERE o.starts_on <= $2::date AND (o.ends_on IS NULL OR o.ends_on >= $1::date) ORDER BY o.id`, [a, b]);
  if (!items.length) return [];
  const [entries, links, skips] = await Promise.all([
    q(`SELECT e.id, e.category, e.supplier_id, to_char(e.service_from, 'YYYY-MM-DD') AS a, to_char(e.service_to, 'YYYY-MM-DD') AS b, to_char(e.bill_date, 'YYYY-MM-DD') AS bill_date,
          e.gross::float AS gross, e.invoice_number, ${WAITING('e')} AS waiting
        FROM cost_entry e WHERE e.category = ANY($3::text[]) AND e.reverses_id IS NULL AND (${COUNTED('e')} OR ${WAITING('e')}) AND NOT ${UNDONE('e')}
         AND e.service_from <= $2::date AND e.service_to >= $1::date ORDER BY e.id`, [a, monthEnd(b), [...new Set(items.map((i) => i.category))]]),
    q(`SELECT overhead_id, entry_id FROM overhead_bill WHERE undone_at IS NULL`),
    q(`SELECT id, overhead_id, to_char(month, 'YYYY-MM-DD') AS month, why, set_by, to_char(set_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS set_on FROM overhead_skip WHERE undone_at IS NULL AND month BETWEEN $1::date AND $2::date`, [a, b]),
  ]);
  const tied = new Map(links.map((l) => [String(l.entry_id), Number(l.overhead_id)]));
  const out = [];
  for (const month of sorted) {
    const last = monthEnd(month);
    const here = items.filter((o) => o.starts_on <= month && (!o.ends_on || o.ends_on >= month));
    /* A bill that counts before one that still waits: with two of them the line
       said "waits for a second person" beside a bill that was in. */
    const covers = entries.filter((e) => e.a <= last && e.b >= month).sort((x, y) => Number(x.waiting) - Number(y.waiting));
    const used = new Set(); const found = new Map();
    const take = (o, e) => { if (!e) return; used.add(e.id); found.set(o.id, e); };
    for (const o of here) take(o, covers.find((e) => tied.get(String(e.id)) === Number(o.id) && !used.has(e.id)));
    const free = (e) => !used.has(e.id) && !tied.has(String(e.id));
    for (const o of here) if (!found.has(o.id) && o.supplier_id) take(o, covers.find((e) => free(e) && e.category === o.category && String(e.supplier_id) === String(o.supplier_id)));
    for (const o of here) if (!found.has(o.id) && !o.supplier_id) take(o, covers.find((e) => free(e) && e.category === o.category));
    for (const o of here) {
      const e = found.get(o.id) || null; const skip = skips.find((s) => String(s.overhead_id) === String(o.id) && s.month === month) || null;
      out.push({ overhead: { ...o, id: Number(o.id), supplier_id: o.supplier_id ? Number(o.supplier_id) : null }, month,
        state: e ? (e.waiting ? 'waiting' : 'in') : skip ? 'set_aside' : 'missing', entry: e ? { ...e, id: Number(e.id), tied: tied.has(String(e.id)) } : null, skip });
    }
  }
  return out;
}

/** The sentence What is missing and the Income Statement print. */
export const overheadMissing = (x) => `${x.overhead.label} for ${monthName(x.month)} is not in`;

const inWords = { in: 'In', waiting: 'Entered, waits for a second person', set_aside: 'Does not apply', missing: 'Not in' };

export function overheadBook(app, kit) {
  const { q, read, write, no, missing, clash, text, reason, aMonth, id, money, blank, aed, today, typeOf, supplierOf, oneAtATime, closedMonthRefusal, monthOf } = kit;

  /* GET /api/costs/overheads?month=: every line, what answered it that month,
     and what it cost beside what was expected. */
  app.get('/api/costs/overheads', read(async (req) => {
    const now = monthOf(today()); const month = blank(req.query.month) ? now : aMonth(req.query.month);
    const rows = await overheadMonths(q, [month]);
    const types = await q(`SELECT code, label, line, note, has_vat, cadence FROM cost_category WHERE active AND source = 'manual' AND line IN ('office', 'fees') ORDER BY sort`);
    const all = await q(`SELECT o.id, o.label, to_char(o.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(o.ends_on, 'YYYY-MM-DD') AS ends_on, o.ended_by, o.ended_why FROM overhead o
        WHERE o.starts_on > $1::date OR o.ends_on < $1::date ORDER BY o.id`, [month]);
    const shut = Boolean(await q(`SELECT action FROM period_lock_event WHERE month = $1::date ORDER BY id DESC LIMIT 1`, [month]).then((r) => r[0]?.action === 'closed'));
    const lines = rows.map((x) => ({ id: x.overhead.id, category: x.overhead.category, type: x.overhead.type, label: x.overhead.label, supplier_id: x.overhead.supplier_id, supplier: x.overhead.supplier,
      expected: x.overhead.amount, starts_on: x.overhead.starts_on, ends_on: x.overhead.ends_on, note: x.overhead.note, owner: x.overhead.owner, entered_by: x.overhead.entered_by, entered_on: x.overhead.entered_on,
      state: x.state, state_text: inWords[x.state], entry_id: x.entry?.id ?? null, tied: Boolean(x.entry?.tied), invoice_number: x.entry?.invoice_number ?? null, billed: x.entry?.gross ?? null, covers_from: x.entry?.a ?? null, covers_to: x.entry?.b ?? null,
      /* A bill for a year is not twelve times too dear: only a bill for this
         one month is set beside the month's figure. */
      difference: x.entry && x.overhead.amount != null && x.entry.a >= month && x.entry.b <= monthEnd(month) ? kit.r2(x.entry.gross - x.overhead.amount) : null,
      skip_id: x.skip ? `o${x.skip.id}` : null, skip_why: x.skip?.why ?? null, skip_by: x.skip?.set_by ?? null }));
    const n = (s) => lines.filter((l) => l.state === s).length;
    return { month, month_name: monthName(month), closed: shut, started: month <= now, lines, expected: lines.length, in: n('in'), waiting: n('waiting'), set_aside: n('set_aside'), missing: n('missing'),
      others: all.map((o) => ({ ...o, id: Number(o.id) })), types: types.map(({ code, label, note, has_vat }) => ({ code, label, note, has_vat })) };
  }));

  app.post('/api/costs/overhead', write(async (tq, b, by) => {
    await oneAtATime(tq);
    const type = await typeOf(tq, b.category);
    if (type.source !== 'manual' || !['office', 'fees'].includes(type.line)) no(`${type.label} is not an office cost or a bank charge. A lease, insurance and the other car costs are asked for by the car already.`);
    const label = text(b.label, 'The name', 120); if (!label) no('Give it a name, like "Office rent, first floor".');
    const supplier = await supplierOf(tq, b, by);
    const amount = blank(b.amount) ? null : money(b.amount, 'The amount expected');
    const from = aMonth(b.starts_on); const to = blank(b.ends_on) ? null : aMonth(b.ends_on);
    if (to && to < from) no('The last month is before the first.');
    const [same] = await tq(`SELECT id FROM overhead WHERE lower(label) = lower($1) AND category = $2 AND (ends_on IS NULL OR ends_on >= $3::date) AND ($4::date IS NULL OR starts_on <= $4::date)`, [label, type.code, from, to]);
    if (same) clash(`"${label}" is already expected in those months. End that one first, or give this one another name.`);
    const shut = await closedMonthRefusal(tq, [from]); if (shut) clash(`${shut} Start it in an open month.`);
    const [row] = await tq(`INSERT INTO overhead (category, label, supplier_id, amount, starts_on, ends_on, note, entered_by) VALUES ($1,$2,$3,$4::numeric,$5::date,$6::date,$7,$8) RETURNING id`,
      [type.code, label, supplier?.id ?? null, amount, from, to, text(b.note, 'The note'), by]);
    return { id: Number(row.id), sentence: `${label} is expected every month from ${monthName(from)}${to ? ` to ${monthName(to)}` : ''}${amount ? `, about ${aed(amount)} with VAT` : ''}. It is asked for on What is missing until a bill answers it. This is not a cost, and nothing is added to a total.` };
  }));

  app.post('/api/costs/overhead/end', write(async (tq, b, by) => {
    await oneAtATime(tq);
    const [o] = await tq(`SELECT id, label, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on FROM overhead WHERE id = $1::bigint FOR UPDATE`, [id(b.id, 'That line')]);
    if (!o) missing('There is no such line.');
    const last = aMonth(b.last_month); const why = reason(b.why, 'Say why it ends, in a few words.');
    if (last < o.starts_on) no(`${o.label} starts in ${monthName(o.starts_on)}. The last month cannot be before that.`);
    if (o.ends_on && o.ends_on <= last) clash(`${o.label} already ends after ${monthName(o.ends_on)}.`);
    /* Ending it in a month before a closed one would take away the question the
       closed month answered. */
    const shut = await closedMonthRefusal(tq, [nextMonth(last)]); if (shut) clash(`${shut} Choose a later last month.`);
    await tq(`UPDATE overhead SET ends_on = $2::date, ended_by = $3, ended_at = now(), ended_why = $4 WHERE id = $1`, [o.id, last, by, why]);
    return { id: Number(o.id), sentence: `${o.label} is expected up to ${monthName(last)} and not after it.` };
  }));

  /* Tying one cost to one line, for the cases the rules above cannot see: a
     bill from another name, two subscriptions from one supplier. */
  app.post('/api/costs/overhead/bill', write(async (tq, b, by) => {
    await oneAtATime(tq);
    if (!blank(b.undo)) {
      /* The closed month was closed on this answer: without it the month says
         that a bill is missing, and nobody could enter one. */
      const [e] = await tq(`SELECT to_char(e.service_from, 'YYYY-MM-DD') AS a, to_char(e.service_to, 'YYYY-MM-DD') AS z FROM overhead_bill l JOIN cost_entry e ON e.id = l.entry_id WHERE l.entry_id = $1::bigint AND l.undone_at IS NULL AND e.late_for IS NULL`, [id(b.undo, 'That cost')]);
      const shut = e ? await closedMonthRefusal(tq, [[e.a, e.z]]) : null; if (shut) clash(shut);
      const [l] = await tq(`UPDATE overhead_bill SET undone_by = $2, undone_at = now(), undone_why = $3 WHERE entry_id = $1::bigint AND undone_at IS NULL RETURNING id`, [id(b.undo, 'That cost'), by, reason(b.why)]);
      if (!l) missing('That cost is not tied to a line.');
      return { sentence: 'That cost is no longer tied to the line.' };
    }
    const out = await tieOverhead(kit, tq, { overhead_id: b.id, entry_id: b.entry_id, by });
    return { sentence: `Cost ${out.entry} is the bill for ${out.label}.` };
  }));
}

/** Tie one cost to one expected line. Used by the route above and by the cost
    form, when it was opened from the line itself. */
export async function tieOverhead(kit, tq, { overhead_id: oid, entry_id: eid, by }) {
  const { missing, clash, id } = kit;
  const [o] = await tq(`SELECT id, label, category, to_char(starts_on, 'YYYY-MM-DD') AS a, to_char(ends_on, 'YYYY-MM-DD') AS b FROM overhead WHERE id = $1::bigint`, [id(oid, 'That line')]);
  if (!o) missing('There is no such line.');
  const [e] = await tq(`SELECT id, category, to_char(service_from, 'YYYY-MM-DD') AS a, to_char(service_to, 'YYYY-MM-DD') AS b, reverses_id, refused_by, ${UNDONE('cost_entry')} AS undone FROM cost_entry WHERE id = $1::bigint`, [id(eid, 'That cost')]);
  if (!e || e.reverses_id) missing('There is no such cost.');
  if (e.refused_by || e.undone) clash('That cost was turned down or undone, so it answers nothing.');
  if (e.category !== o.category) clash(`That cost is of another type than ${o.label}.`);
  if (e.b < o.a || (o.b && e.a > monthEnd(o.b))) clash(`That cost is not for a month in which ${o.label} is expected.`);
  await tq(`INSERT INTO overhead_bill (overhead_id, entry_id, linked_by) VALUES ($1, $2, $3)`, [o.id, e.id, by]);
  return { entry: Number(e.id), label: o.label };
}
