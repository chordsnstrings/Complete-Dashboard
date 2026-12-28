/* WHAT IS LEFT FROM A MONTH THAT WAS PAID ON WHAT WAS KNOWN.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), finding M16; sql/schema_v190.sql.

   A driver could wait for ever: one trip without a fare, or one day Uber never
   put on its statement, kept him out of the run, and nobody in the company can
   clear either (21 of 126 drivers of November on a practice copy, 2026-12-28). Now a named person may pay him on what is known, Uber's own fee
   standing in for the one it has not filed, with a reason and a second person
   (api/pay_run_routes.js). This is the other half: once nothing of that month is
   missing, the month is worked out again and the difference is a line of its own
   in the next run, or in the last money of a driver who left.

   A LAST MONEY PAID ON WHAT WAS KNOWN IS FINAL, and is not in here: there is no
   next run to carry a difference, and nobody asks a man who left for AED 12. The
   form and the line say so (api/public/leavers.js).

   WORKED OUT AGAIN BY THE SAME ENGINE from the same facts, so the difference is
   what Uber filed and nothing else a person decided. SETTLED ONCE: a run or a
   last money that carries the line closes it. What could not be taken in one go
   (the pay would have gone below nothing) is left for the one after.

   Costs nothing while nobody was paid this way: one small read and out. */
import { readFacts } from './facts.js';
import { workOut, KNOWN_ENOUGH } from './engine.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const words = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const f2 = (f) => (f / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Every line that was paid on what was known and still stands, for months
    before `before`: Map of person -> [{ row, month, label, ready, amount, note,
    was, now, why, by, on, settled }]. `amount` is in fils and only means
    something once `ready`. `all` keeps the settled ones, for the page. */
export async function fromBefore({ q, netSplit, before, today, person = null, only = null, all = false }) {
  const out = new Map();
  const rows = await q(`SELECT p.id::int AS row, p.person_id::int AS person_id, p.name, to_char(r.month, 'YYYY-MM-DD') AS month, p.result FROM pay_run_person p JOIN pay_run r ON r.id = p.run_id JOIN driver_ledger_standing s ON s.id = p.salary_entry_id
      WHERE p.result ? 'known' AND r.month < $1::date AND ($2::bigint IS NULL OR p.person_id = $2) AND ($3::date IS NULL OR r.month = $3) ORDER BY r.month, p.id`, [before, person, only]);
  if (!rows.length) return out;
  const done = await q(`SELECT (x->>'row')::int AS row, (x->>'amount')::numeric::float AS amount, coalesce((x->>'left')::numeric, 0)::float AS left, 'pay_run' AS by, to_char(r.month, 'YYYY-MM-DD') AS month, p.id AS n FROM pay_run_person p JOIN pay_run r ON r.id = p.run_id JOIN driver_ledger_standing s ON s.id = p.salary_entry_id CROSS JOIN LATERAL jsonb_array_elements(p.result->'from_before') x WHERE jsonb_typeof(p.result->'from_before') = 'array'
      UNION ALL SELECT (x->>'row')::int, (x->>'amount')::numeric::float, coalesce((x->>'left')::numeric, 0)::float, 'last_money', NULL, m.id FROM last_money m CROSS JOIN LATERAL jsonb_array_elements(m.worked_out->'settle') x WHERE m.approved_by IS NOT NULL AND m.undone_by IS NULL AND jsonb_typeof(m.worked_out->'settle') = 'array' ORDER BY 5 NULLS LAST, 6`);
  const seen = new Map(); for (const d of done) seen.set(d.row, d);
  const facts = new Map();
  for (const r of rows) {
    const s = seen.get(r.row) || null; const closed = !!s && !s.left; if (closed && !all) continue;
    const one = { row: r.row, person_id: r.person_id, name: r.name, month: r.month, label: words(r.month), why: r.result.known.why, by: r.result.known.by, on: r.result.known.on, text: r.result.known.text || null, was: r.result.pay - (r.result.from_before || []).reduce((a, b) => a + b.amount, 0), settled: closed ? { by: s.by, month: s.month, amount: s.amount } : null };
    if (closed) Object.assign(one, { ready: true, amount: 0, now: one.was + s.amount, note: null });
    else if (s) Object.assign(one, { ready: true, amount: s.left, now: null, note: 'What could not be taken from the pay before' });
    else {
      if (!facts.has(r.month)) facts.set(r.month, await readFacts({ q, netSplit, month: r.month, today }));
      const f = facts.get(r.month); const p = f.people.find((x) => x.person_id === r.person_id);
      const now = p ? workOut({ rules: f.rules, facts: p, month: r.month }) : null;
      const waits = (now?.waits || []).filter((w) => [...KNOWN_ENOUGH, 'no_fee'].includes(w.code));
      const tolls = (r.result.tolls?.charged || 0) - (now?.tolls?.charged ?? r.result.tolls?.charged ?? 0);
      const ready = !!now && now.pay != null && !waits.length;
      Object.assign(one, { ready, now: now?.pay ?? null, amount: ready ? now.pay - one.was + tolls : 0, waits_for: waits[0]?.text || (ready ? null : 'The month cannot be worked out again'),
        note: ready ? `${one.label} comes to ${f2(now.pay)} now that Uber has filed it. It was paid as ${f2(one.was)}${tolls ? `, and tolls of ${f2(tolls)} were refunded since` : ''}` : null });
    }
    out.set(r.person_id, [...(out.get(r.person_id) || []), one]);
  }
  return out;
}
