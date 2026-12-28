/* FROM A DRIVER'S QUESTION TO THE LINE IT IS ABOUT.
   ═════════════════════════════════════════════════════════════════════
   WHAT WAS WRONG (RUN, finding P19). A driver says that a charge is not theirs,
   Finance agrees and answers. The answer corrected nothing: somebody then went
   to the driver's account, looked for a line by its date and its amount, and
   undid it there. Nothing said which line it was, and nothing told the question
   that it had been put right, so "will be corrected" and "is corrected" looked
   the same for ever.

   WHAT THIS DOES. A question keeps the key of the line the driver pressed
   (api/me_routes.js PARTS). For a line of the account, a deduction inside the
   pay, a fine or a salary typed by hand, that key names one entry of the
   driver's account, exactly. This reads it, says whether it still stands, and
   where it is undone: here, or on the page that made it, for a line that must
   not be undone on its own. A question is CORRECTED when its line is, by
   whichever way that was done.

   A trip, a charge, a toll and a paper are no line of the account: the reader
   gets the page where that record is kept. */
const D = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const DXB = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')`;

/* A LINE THAT IS UNDONE WHERE IT WAS MADE, never on its own.
   The lines of one payslip stand or fall together (api/pay_run_routes.js): the
   salary corrected alone would leave the tolls charged twice. A driver's part
   of a cost is the same since 2026-12-28: undoing the cost gives the part back
   (api/cost_routes.js giveBack), so a part corrected on the account first was
   given back twice, and the cost book went on saying that the driver paid it.
   Said once, for the refusal in api/ledger_routes.js and for the link here. */
export const undoneElsewhere = (ref) => { const s = String(ref || '');
  if (s.startsWith('pay_run:')) return { page: 'pay-run', label: 'Pay run', why: 'is part of a pay run. Undo their line on Pay run, which undoes all of it.' };
  if (s.startsWith('last_money:')) return { page: 'leavers', label: 'Leaving drivers', why: 'is part of a leaving driver\u2019s last money. Take that back on Leaving drivers, which takes back all of it.' };
  if (s.startsWith('service_payment:')) return { page: 'end-of-service', label: 'End of service', why: 'was kept back from an end of service. Undo that payment on End of service, which undoes both.' };
  if (s.startsWith('cost:')) return { page: 'record-cost', label: 'Cost or supplier bill', why: `is the driver\u2019s part of cost ${s.slice(5)}. Undo that cost on Cost or supplier bill, and the driver gets the part back.` };
  if (s.startsWith('accident:')) return { page: 'accidents', param: s.slice(9), label: 'the accident', why: `is the driver\u2019s part of accident ${s.slice(9)}. Undo the cost of that accident on Cost or supplier bill, and the driver gets the part back.` };
  return null; };

/* Where a record that is no line of the account is kept. */
const KEPT = { trip: ['driver', 'trips', 'Their trips'], charging: ['driver', 'charging', 'Their charging'], toll: ['salik', null, 'Salik'], paper: ['hr-roster', null, 'HR documents'], fine: ['fine', null, 'Fine'], pay: ['driver-pay', null, 'Driver pay'], payslip: ['pay-run', null, 'Pay run'], account: ['driver', 'money', 'Their account'] };

/** The account entry each question is about: Map(question id → entry id). */
async function entriesOf(q, rows) {
  const out = new Map(); const fines = [];
  for (const r of rows) {
    const m = r.about === 'account' ? /^(\d+)$/.exec(r.line_key) : r.about === 'pay' ? /^[a-z_]+:(\d+)$/.exec(r.line_key) : r.about === 'payslip' ? /^typed:(\d+)$/.exec(r.line_key) : null;
    if (m) out.set(r.id, Number(m[1])); else if (r.about === 'fine' && /^\d+$/.test(r.line_key)) fines.push(r);
  }
  if (fines.length) {
    const got = new Map((await q(`SELECT f.id::text AS fine, s.ledger_entry_id::int AS entry FROM fine_notice f JOIN cost_share s ON s.entry_id = f.cost_entry_id AND s.bearer = 'driver' WHERE f.id = ANY($1::bigint[]) AND s.ledger_entry_id IS NOT NULL`, [fines.map((r) => r.line_key)])).map((x) => [x.fine, x.entry]));
    for (const r of fines) if (got.has(r.line_key)) out.set(r.id, got.get(r.line_key));
  }
  return out;
}

/** For each question: its line on the account and what became of it, or the page
    where the record is kept. Map(question id → { line, place }). `rows` carry
    id, person_id, about and line_key. */
export async function linesOfQuestions(q, rows) {
  const at = await entriesOf(q, rows); const ids = [...new Set(at.values())];
  const E = new Map((ids.length ? await q(`SELECT e.id::int AS id, e.person_id::int AS person_id, coalesce(t.label, e.type_code) AS label, ${D('e.effective_on')} AS on, abs(e.amount)::float AS amount, e.book, e.source_ref, e.reverses_id IS NOT NULL AS correction,
        c.id::int AS corrected_by, ${DXB('c.entered_at')} AS corrected_on, c.entered_by AS corrected_who, w.id::int AS waived_by, ${DXB('w.entered_at')} AS waived_on, w.entered_by AS waived_who
      FROM driver_ledger e LEFT JOIN ledger_type t ON t.code = e.type_code LEFT JOIN driver_ledger c ON c.reverses_id = e.id
      /* a cost undone gives the part back as a line of its own */
      LEFT JOIN LATERAL (SELECT g.id, g.entered_at, g.entered_by FROM cost_share s JOIN cost_entry r ON r.reverses_id = s.entry_id JOIN cost_share b ON b.entry_id = r.id AND b.ledger_entry_id IS NOT NULL JOIN driver_ledger g ON g.id = b.ledger_entry_id
                          WHERE s.ledger_entry_id = e.id ORDER BY g.id LIMIT 1) w ON true
     WHERE e.id = ANY($1::bigint[]) AND e.entry_source <> 'verification'`, [ids]) : []).map((e) => [e.id, e]));
  const out = new Map();
  for (const r of rows) {
    const e = E.get(at.get(r.id)); const [page, sub, label] = KEPT[r.about] || KEPT.account; const place = { page, sub, label };
    if (!e || e.person_id !== Number(r.person_id)) { out.set(r.id, { line: null, place }); continue; }
    const by = e.corrected_by ?? e.waived_by; const there = by ? null : undoneElsewhere(e.source_ref);
    out.set(r.id, { place: there ? { page: there.page, sub: null, param: there.param || null, label: there.label } : null,
      line: { entry_id: e.id, label: e.label, on: e.on, amount: e.amount, corrected_by: by, corrected_on: e.corrected_on || e.waived_on || null, corrected_who: e.corrected_who || e.waived_who || null,
        undo: !by && !there && !e.correction && e.book !== 'unbooked', why_not: there ? `It ${there.why}` : e.correction ? 'It is itself a correction.' : e.book === 'unbooked' ? 'It is money for an unauthorized trip. It is undone on the trip\u2019s own page.' : null } });
  }
  return out;
}

/** The question an undo came from, held; or why it cannot be named here. */
export async function questionOf(tq, v, entry) {
  if (!/^\d{1,15}$/.test(String(v))) return { refused: 'That question is not one we know.' };
  const [x] = await tq(`SELECT id::int AS id, person_id::int AS person_id, about, line_key FROM driver_question WHERE id = $1::bigint FOR UPDATE`, [v]);
  if (!x) return { refused: 'That question is not one we know.' };
  const { line } = (await linesOfQuestions(tq, [x])).get(x.id);
  return line?.entry_id === Number(entry) ? x : { refused: 'That question is about another line. Open it again and undo the line it names.' };
}
