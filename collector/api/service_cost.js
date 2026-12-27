/* END OF SERVICE IN THE COST BOOK: which months stand, and what they lack.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; sql/schema_v179.sql service_month. The month's
   total is an ordinary line of the cost book, so the Income Statement adds it
   up as it adds every other (api/cost_statement.js bookSql). This says only what
   is missing from it, and names nobody.

   ASKED FOR FROM THE FIRST MONTH SOMEBODY RECORDS, and not before. The app has
   never been told a joining date or a contract's basic wage, so on the day this
   was built it could not be recorded for any month: asked for at once, it would
   have held every open month open for a reason nobody can act on. Until then the
   Income Statement says that it is not counted, and why. */
import { COUNTED, UNDONE } from './cost_statement.js';
import { monthName } from './period_lock.js';

export const SERVICE = 'end_of_service';
/** The recorded months that stand, oldest first. A month whose cost was turned
    down or undone does not; one that waits for a second person does, and says
    so. A month that came to nothing has no cost to undo and stands. */
export const standingMonths = async (q) => (await q(`SELECT s.id::int AS id, to_char(s.month, 'YYYY-MM-DD') AS month, s.people, s.without, s.opening::float AS opening, s.found::float AS found, s.settled::float AS settled, s.closing::float AS closing, s.cost::float AS cost,
      s.cost_entry_id::int AS cost_entry_id, s.recorded_by, to_char(s.recorded_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS recorded_on, (e.id IS NULL OR ${COUNTED('e')}) AS counted, e.second_why, e.approved_by
    FROM service_month s LEFT JOIN cost_entry e ON e.id = s.cost_entry_id WHERE s.undone_by IS NULL AND (e.id IS NULL OR (e.refused_by IS NULL AND NOT ${UNDONE('e')})) ORDER BY s.month, s.id`));

/** What the employment line of a statement is told: { missing, aside, say }. */
export async function serviceGaps(ctx) {
  const rows = await standingMonths(ctx.q); const first = rows[0]?.month || null; const by = new Map(rows.map((r) => [r.month, r]));
  const out = { missing: [], aside: 0, say: null };
  if (!first) { out.say = 'End of service is not counted in it: no month of it has been recorded yet'; return out; }
  /* A window before the first month recorded was told "no month of it has been
     recorded yet" while the page of End of service listed them (2026-12-27). */
  if (ctx.slices.some((s) => s.month < first)) out.say = `End of service is recorded from ${monthName(first)}, so it is not counted before that`;
  if (ctx.slices.every((s) => s.month < first)) return out;
  if (ctx.fleet) { out.say = 'End of service is one total for the whole company, so it is not in one fleet\u2019s figure'; return out; }
  for (const s of ctx.slices) {
    if (s.month < first) continue;
    const r = by.get(s.month);
    if (r) {
      if (r.without && ctx.setAside(SERVICE, s.month)) out.aside += 1;
      else if (r.without && !ctx.closed.has(s.month)) out.missing.push({ kind: 'service', category: SERVICE, month: s.month, count: r.without, of: r.people + r.without, text: `end of service for ${monthName(s.month)} is without ${r.without} ${r.without === 1 ? 'driver' : 'drivers'} whose joining date or basic wage is not on file` });
      continue;
    }
    if (ctx.setAside(SERVICE, s.month)) { out.aside += 1; continue; }
    if (!ctx.closed.has(s.month)) out.missing.push({ kind: 'none', category: SERVICE, month: s.month, text: `End of service for ${monthName(s.month)} is not in` });
  }
  return out;
}
