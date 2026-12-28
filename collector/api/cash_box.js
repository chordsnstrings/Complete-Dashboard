/* WHAT SHOULD BE IN THE OFFICE CASH BOX.
   ─────────────────────────────────────────────────────────────────────────
   THE DEFECT (RUN, M6 and the month close). Drivers hand cash in, advances and
   small bills are paid out of the same box, and nothing in the app said how
   much should be in it. The month close printed "the app keeps no count of the
   office cash box" and closed the month over it.

   THE RULE, one sentence: the box holds what was COUNTED LAST, plus the cash
   recorded into it since, less the cash recorded out of it since.

     · In by themselves: a driver's hand-in and an advance repaid in cash
       (driver_ledger), and a recovered trip paid in cash (unbooked_money).
     · Out by themselves: a cash advance, and any other advance, refund or pay
       written as handed over in cash; a supplier paid in cash on Suppliers.
     · Typed on the box: money put in, a purchase or a bill paid from it, money
       taken to the bank (cash_box_move, sql/schema_v184.sql).

   WHAT A COUNT SETTLES. A count is the notes themselves, so everything from
   before it is settled by it. A line typed after the count for a day before it
   is therefore not added: the notes were in the box when it was counted (or
   never were, and the difference said so). Nor does taking back a line from
   before the count change the box. Both are listed, so nobody looks for them.

   A box with no count has no figure. It is not nought.

   ONE BOX, OR ONE FOR EACH FLEET: cash_box_setting, one to begin with. A
   change starts afresh, because the notes are put in other boxes: only a count
   made after it counts. For a box of a fleet a driver's cash belongs to the
   fleet most of the driver's accounts are in. */
import { STANDING } from './cash_held.js';
import { PAID } from './supplier_book.js';
import { fleetNames } from './cost_statement.js';

export const MOVE_KINDS = Object.freeze({ put_in: 'Money put in', paid: 'Paid out', to_bank: 'Taken to the bank' });
/** A line of the box that counts: approved where it needs it, and not taken back. */
export const MOVED = (m) => `(${m}.undone_by IS NULL AND ${m}.refused_by IS NULL AND (NOT ${m}.needs_second OR ${m}.approved_by IS NOT NULL))`;
export const MOVE_WAITS = (m) => `(${m}.undone_by IS NULL AND ${m}.refused_by IS NULL AND ${m}.needs_second AND ${m}.approved_by IS NULL)`;
const dubaiDay = (t) => `(${t} AT TIME ZONE 'Asia/Dubai')::date`;
const FLEET_OF = (p) => `(SELECT s.fleet_id FROM driver_platform_id i JOIN driver_platform_state s ON s.platform = i.platform AND s.driver_ext_id = i.external_id
     WHERE i.driver_id = ${p} AND s.fleet_id IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1)`;
/* Every line recorded since $1 that moves cash in or out of a box. `day` is the
   day the money moved: for a line that waited for a second person that is the
   day it was approved, because the money may not leave before. */
const eventsSql = (perFleet) => `SELECT 'l' || l.id AS key, 'ledger' AS source, l.id, l.entered_at AS at, greatest(l.effective_on, ${dubaiDay('a.approved_at')}) AS day, t.label AS what, l.type_code AS kind, l.person_id, l.person_name AS name,
       CASE WHEN l.type_code IN ('cash_deposit', 'repayment') THEN abs(l.amount) ELSE -abs(l.amount) END AS amount, ${perFleet ? FLEET_OF('l.person_id') : `'office'`} AS box, l.entered_by, r.no AS receipt_no, NULL::text AS state
     FROM driver_ledger l JOIN ledger_type t ON t.code = l.type_code LEFT JOIN cash_receipt r ON r.entry_id = l.id LEFT JOIN ledger_ask a ON a.entry_id = l.id
    WHERE l.entered_at >= $1::timestamptz AND l.amount <> 0 AND ${STANDING('l')}
      AND ((l.type_code IN ('cash_deposit', 'repayment', 'cash_advance') AND coalesce(l.settles_via, 'cash') = 'cash')
        OR (l.type_code IN ('salary_advance', 'charging_advance', 'refund', 'reimbursement', 'pay_out') AND l.settles_via = 'cash'))
  UNION ALL SELECT 'm' || m.id, 'move', m.id, coalesce(m.approved_at, m.entered_at), greatest(m.on_day, ${dubaiDay('m.approved_at')}), m.what, m.kind, NULL, m.paid_to,
       CASE WHEN m.kind = 'put_in' THEN m.amount ELSE -m.amount END, m.box, m.entered_by, NULL, NULL
     FROM cash_box_move m WHERE ${MOVED('m')} AND coalesce(m.approved_at, m.entered_at) >= $1::timestamptz
  UNION ALL SELECT 's' || p.id, 'supplier', p.id, coalesce(p.approved_at, p.entered_at), greatest(p.paid_on, ${dubaiDay('p.approved_at')}), 'Paid to a supplier', 'supplier', NULL, NULL,
       -p.amount, ${perFleet ? 'NULL' : `'office'`}, p.entered_by, NULL, NULL
     FROM supplier_payment p WHERE p.way = 'cash' AND ${PAID('p')} AND coalesce(p.approved_at, p.entered_at) >= $1::timestamptz AND NOT EXISTS (SELECT 1 FROM cash_box_cost c WHERE c.payment_id = p.id)
  UNION ALL SELECT 'u' || u.id, 'recovered', u.id, u.at, u.received_on, 'Recovered trip', 'recovered', NULL, 'case ' || u.case_id, u.amount, ${perFleet ? 'k.fleet_id' : `'office'`}, u.by_whom, NULL, NULL
     FROM unbooked_money u LEFT JOIN unbooked_case k ON k.id = u.case_id WHERE u.kind = 'received' AND u.way = 'cash' AND u.reverses_id IS NULL AND u.at >= $1::timestamptz AND NOT EXISTS (SELECT 1 FROM unbooked_money x WHERE x.reverses_id = u.id)`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export async function boxSetting(q) {
  const [s] = await q(`SELECT per_fleet, why, set_by, set_at, to_char(set_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS set_on FROM cash_box_setting ORDER BY id DESC LIMIT 1`);
  return s || { per_fleet: false, why: null, set_by: null, set_at: null, set_on: null };
}
/** The boxes there are now: [{box, name}]. */
export async function boxesOf(q, setting) {
  if (!setting.per_fleet) return [{ box: 'office', name: 'Office cash box' }];
  const nameOf = await fleetNames(q);
  return (await q(`SELECT DISTINCT fleet_id AS id FROM vehicle WHERE fleet_id IS NOT NULL ORDER BY 1`)).map((f) => ({ box: f.id, name: `Cash box of ${nameOf(f.id)}` }));
}
const countSql = `SELECT c.id, c.box, to_char(c.counted_on, 'YYYY-MM-DD') AS counted_on, c.pieces, c.total::float AS total, c.expected::float AS expected, c.came_in::float AS came_in, c.went_out::float AS went_out, c.difference::float AS difference, c.why, c.counted_by, c.recent, c.entered_by, c.entered_at,
     to_char(c.entered_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS entered_on, c.undone_by, c.undone_why FROM cash_box_count c`;
/** The standing counts, newest first, of the boxes as they are set up now. */
export const countsOf = async (q, setting, { limit = 40 } = {}) => (await q(`${countSql} WHERE c.undone_at IS NULL AND ($1::timestamptz IS NULL OR c.entered_at >= $1) ORDER BY c.id DESC LIMIT ${Number(limit)}`, [setting.set_at])).map((c) => ({ ...c, id: Number(c.id) }));

/** Every box with what should be in it, line by line since its last count.
    A line for a day before the count was in the box already. One for the DAY OF
    the count may have been or not: 600 handed in at four, counted at five with
    it inside and typed at six made the box "should hold" 600 too much (review of
    2026-12-28). It counts as after, and Office cash box asks (cash_box_seen). */
export async function boxState(q) {
  const setting = await boxSetting(q); const boxes = await boxesOf(q, setting);
  const last = await q(`SELECT DISTINCT ON (box) * FROM (${countSql} WHERE c.undone_at IS NULL AND ($1::timestamptz IS NULL OR c.entered_at >= $1)) c ORDER BY box, id DESC`, [setting.set_at]);
  const by = new Map(last.map((c) => [c.box, { ...c, id: Number(c.id) }]));
  /* Read from a little before the oldest count: a line saved at the same moment
     as the count carries an earlier time than the count and is not in it. The
     count kept the names of the lines it had seen (`recent`). */
  const oldest = [...boxes.map((b) => by.get(b.box)?.entered_at), setting.per_fleet ? setting.set_at : null].filter(Boolean).map((t) => new Date(t).getTime());
  const rows = await q(`SELECT e.*, to_char(e.day, 'YYYY-MM-DD') AS on, to_char(e.at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS typed, c.id AS count_id,
        c.id IS NOT NULL AND e.at > c.entered_at - interval '10 minutes' AND NOT (e.key = ANY(c.recent)) AS after,
        e.day < c.counted_on OR coalesce((SELECT s.was_in FROM cash_box_seen s WHERE s.count_id = c.id AND s.key = e.key ORDER BY s.id DESC LIMIT 1), false) AS older
      FROM (${eventsSql(setting.per_fleet)}) e LEFT JOIN LATERAL (SELECT c.id, c.entered_at, c.recent, c.counted_on FROM cash_box_count c WHERE c.box = e.box AND c.undone_at IS NULL AND ($2::timestamptz IS NULL OR c.entered_at >= $2) ORDER BY c.id DESC LIMIT 1) c ON true
     ORDER BY e.at DESC, e.key DESC`, [new Date((oldest.length ? Math.min(...oldest) : Date.now()) - 20 * 60e3).toISOString(), setting.set_at]);
  const line = (e) => ({ key: e.key, source: e.source, id: Number(e.id), on: e.on, typed: e.typed, what: e.what, kind: e.kind, person_id: e.person_id == null ? null : Number(e.person_id), name: e.name, amount: r2(e.amount), entered_by: e.entered_by, receipt_no: e.receipt_no == null ? null : Number(e.receipt_no) });
  const known = new Set(boxes.map((b) => b.box));
  return { setting, boxes: boxes.map((b) => {
    const c = by.get(b.box) || null; const mine = rows.filter((e) => e.box === b.box && e.after); const lines = mine.filter((e) => !e.older).map(line);
    const came = r2(lines.filter((l) => l.amount > 0).reduce((a, l) => a + l.amount, 0)); const went = r2(lines.filter((l) => l.amount < 0).reduce((a, l) => a - l.amount, 0));
    return { ...b, count: c, came_in: came, went_out: went, lines, settled: mine.filter((e) => e.older).map(line), should_hold: c ? r2(c.total + came - went) : null, recent: rows.filter((e) => Date.parse(e.at) > Date.now() - 20 * 60e3).map((e) => e.key) };
  }), no_box: setting.per_fleet ? rows.filter((e) => !known.has(e.box)).map(line) : [] };
}

/** The month close's check: every box counted on or after the last day of the
    month. A difference cannot be saved without its reason, so a count here has
    one (cash_box_count, sql/schema_v184.sql). */
export async function boxCounted(q, last) {
  const setting = await boxSetting(q); const boxes = await boxesOf(q, setting); const out = [];
  for (const b of boxes) {
    const [c] = await q(`${countSql} WHERE c.undone_at IS NULL AND c.box = $1 AND c.counted_on >= $2::date AND ($3::timestamptz IS NULL OR c.entered_at >= $3) ORDER BY c.counted_on, c.id DESC LIMIT 1`, [b.box, last, setting.set_at]);
    const [before] = c ? [] : await q(`SELECT to_char(max(counted_on), 'YYYY-MM-DD') AS on FROM cash_box_count WHERE undone_at IS NULL AND box = $1 AND ($2::timestamptz IS NULL OR entered_at >= $2)`, [b.box, setting.set_at]);
    out.push({ ...b, count: c || null, before: before?.on || null });
  }
  return out;
}
