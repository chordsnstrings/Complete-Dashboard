/* A GARAGE BILL ABOVE THE COST BOOK'S LIMIT WAITS FOR A SECOND PERSON.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars; sql/schema_v187.sql garage_second. The audit typed a
   garage bill of AED 6,300 as the technician and it stood in the car's cost and
   on the Income Statement at once, while a taxi receipt of AED 1,100 typed on
   the cost page waits for a second person.

   A BILL is the work lines of one invoice, or the lines of a visit that has no
   invoice yet; or all the bills above the limit in one load of old invoices.
   After every change of a visit's lines settle() adds each bill up. Above the
   limit, every line of it that nobody approved yet waits: also the ones typed
   before it passed the limit, or a bill of 6,300 would go in as seven lines.
   The invoice's printed total counts as the bill's size when it is the larger.
   Parts taken from our own shelf are no bill (api/upkeep_parts.js) and a line
   from before this rule stays counted (garage_line.before_second).

   WAITING IS SAID ONCE, in LINE_COUNTS (api/garage_sql.js): every sum of
   garage work reads that, so a bill cannot wait on one page and count on
   another. It stands in the cost book's own list of what waits and is answered
   there (POST /api/costs/approve with garage_second_id), by somebody who may
   approve a cost and typed none of it. */
import { costSetting, sayWho } from './cost_statement.js';
import { closedMonthRefusal } from './period_lock.js';
import { LINE_WAITS, SECOND_OPEN as OPEN, garageWaiting } from './garage_sql.js';
import { no, missing, clash, reason, id, aed } from './cost_routes.js';
import { refuseOwn } from './access/actor.js';

const sum = 'sum(l.parts + l.labour + l.vat)';

/** The limit on a day, from the cost book's own settings. */
export const limitOn = async (tq, on) => Number((await costSetting(tq, 'second_person_above', on))?.value) || 0;

/** Every bill of one visit, held against the limit again. `by` typed or took out
    the last line. → a sentence when something now waits, or null. */
export async function settle(tq, visitId, by, today) {
  const bills = await tq(`SELECT l.invoice_id, ${sum}::float AS lines, max(i.total_incl)::float AS printed, array_agg(l.id) FILTER (WHERE NOT l.before_second AND (l.second_id IS NULL OR ${LINE_WAITS('l')})) AS open
      FROM garage_line l LEFT JOIN garage_invoice i ON i.id = l.invoice_id WHERE l.visit_id = $1 AND l.voided_at IS NULL AND NOT l.from_shelf GROUP BY l.invoice_id`, [visitId]);
  const held = await tq(`SELECT g.id, g.invoice_id FROM garage_second g WHERE g.visit_id = $1 AND ${OPEN()}`, [visitId]); const limit = await limitOn(tq, today); const kept = new Set(); const says = [];
  for (const b of bills) {
    const size = Math.max(b.lines, b.printed || 0); if (!b.open?.length) continue;
    if (size <= limit) { await tq(`UPDATE garage_line SET second_id = NULL WHERE id = ANY($1::bigint[]) AND second_id IS NOT NULL`, [b.open]); continue; }
    const why = `The bill is ${aed(size)}, above ${aed(limit)}.`;
    let g = held.find((x) => String(x.invoice_id) === String(b.invoice_id));
    if (g) await tq(`UPDATE garage_second SET why = $2, asked_by = $3 WHERE id = $1`, [g.id, why, by]); else [g] = await tq(`INSERT INTO garage_second (visit_id, invoice_id, why, asked_by) VALUES ($1, $2, $3, $4) RETURNING id`, [visitId, b.invoice_id, why, by]);
    kept.add(String(g.id)); await tq(`UPDATE garage_line SET second_id = $2 WHERE id = ANY($1::bigint[]) AND second_id IS DISTINCT FROM $2`, [b.open, g.id]);
    says.push(`${why} It waits for a second person and is not in the car\u2019s cost until then.`);
  }
  for (const g of held) if (!kept.has(String(g.id))) await tq(`UPDATE garage_second SET dropped_at = now() WHERE id = $1`, [g.id]);
  return says[0] || null;
}

/** The bills above the limit in one load of old invoices, as one thing to answer. */
export async function settleImport(tq, importId, by, today) {
  const limit = await limitOn(tq, today);
  const big = await tq(`SELECT l.invoice_id::text AS id, ${sum}::float AS size FROM garage_line l JOIN garage_visit v ON v.id = l.visit_id WHERE v.import_id = $1 AND l.voided_at IS NULL GROUP BY l.invoice_id HAVING ${sum} > $2::numeric`, [importId, limit]);
  if (!big.length) return null; const total = Math.round(big.reduce((a, b) => a + b.size, 0) * 100) / 100;
  const [g] = await tq(`INSERT INTO garage_second (import_id, why, asked_by) VALUES ($1, $2, $3) RETURNING id`, [importId, `${big.length} of its bills ${big.length === 1 ? 'is' : 'are'} above ${aed(limit)}.`, by]);
  await tq(`UPDATE garage_line SET second_id = $2 WHERE invoice_id = ANY($1::bigint[]) AND voided_at IS NULL`, [big.map((b) => b.id), g.id]);
  return { bills: big.length, total };
}
export const dropImport = (tq, importId) => tq(`UPDATE garage_second g SET dropped_at = now() WHERE g.import_id = $1 AND ${OPEN()}`, [importId]);

/** The second person's answer. */
export async function answerGarage(tq, b, by, { fleet }) {
  const key = id(b.garage_second_id, 'That garage bill'); const [g] = await tq(`SELECT * FROM garage_second WHERE id = $1::bigint FOR UPDATE`, [key]);
  if (!g) missing('There is no such garage bill.'); if (g.approved_at || g.refused_at || g.dropped_at) clash('That garage bill was already answered, or no longer waits.');
  const [w] = await garageWaiting(tq, { fleet, one: key }); if (!w) missing('There is no such garage bill for your fleet.');
  const shut = await closedMonthRefusal(tq, [[w.a, w.b]]); if (shut) clash(shut);
  const name = w.import_id ? `${w.bills} old garage bills, ${aed(w.gross)}` : `the garage bill of ${aed(w.gross)} for ${w.plate || 'a car that is not named'}`;
  const event = (say) => (g.visit_id ? tq(`INSERT INTO garage_visit_event (visit_id, by_whom, what, note) VALUES ($1, $2, 'note', $3)`, [g.visit_id, by, say]) : null);
  if (b.answer !== 'approve') {
    const why = reason(b.why, 'Say why it is turned down.'); const said = `Turned down by ${sayWho(by)}: ${why}`;
    await tq(`UPDATE garage_second SET refused_by = $2, refused_at = now(), refused_why = $3 WHERE id = $1`, [g.id, by, why]);
    const gone = await tq(`UPDATE garage_line SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE second_id = $1 AND voided_at IS NULL RETURNING invoice_id`, [g.id, by, said]);
    /* A bill that was turned down is owed to nobody, and its number is free. */
    await tq(`UPDATE garage_invoice i SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE i.id = ANY($1::bigint[]) AND i.voided_at IS NULL AND NOT EXISTS (SELECT 1 FROM garage_line l WHERE l.invoice_id = i.id AND l.voided_at IS NULL)`, [gone.map((x) => x.invoice_id).filter(Boolean), by, said]);
    await event(`The bill was turned down: ${why}`);
    return { garage_second_id: Number(g.id), sentence: `${name[0].toUpperCase()}${name.slice(1)} ${w.import_id ? 'are' : 'is'} turned down and ${w.import_id ? 'are' : 'is'} in no total. The lines stay on the visit, crossed out.` };
  }
  for (const x of [g.asked_by, ...(w.typed_by || [])]) refuseOwn(no, by, x, 'A second person must approve it: you typed it, or a part of it, yourself.');
  await tq(`UPDATE garage_second SET approved_by = $2, approved_at = now() WHERE id = $1`, [g.id, by]); await event('A second person approved the bill.');
  return { garage_second_id: Number(g.id), sentence: `Approved: ${name}, typed by ${sayWho(g.asked_by)}. ${w.who_pays === 'company' ? 'It is in the car\u2019s cost now.' : 'It counts by who pays for the visit.'}` };
}
