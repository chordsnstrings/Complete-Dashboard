/* CASH OPERATIONS TOOK FROM A DRIVER, WHICH ACCOUNTS HAS NOT ACCEPTED YET: what is
   read about it everywhere. The page and the saves are api/cash_taken_routes.js.
   ─────────────────────────────────────────────────────────────────────────
   OPS (docs/FIX-STATUS.md), 2026-12-30. The operator: "Operations Manager can
   record cash, Accounts will have to accept that". Until then only who holds
   cash.record could write a hand-in, so cash Operations took on the road was in
   a chat or in nobody's list until the notes reached the office.

   WHERE IT IS KEPT: ledger_ask (sql/schema_v184.sql), as a cash_deposit. That
   table is already "typed by one person, on the account when a second person
   says so": it is answered once and never edited, the database itself refuses
   the person who typed it as the one who accepts, one row can point at one entry
   only, the amount is numeric(12,2), it follows a driver whose two records become
   one (src/pay/fold.js), and the office cash box reads the day it was answered
   from it (api/cash_box.js). A table of its own would have been the same table a
   second time. No money for a driver of this kind can be mistaken for it: a
   hand-in is not one of the kinds that wait there for a second person (ASK_TYPES),
   so `type_code` tells the two apart, and every reader of that table says which of
   the two it means:
     api/ledger_ask.js      the list and the answer of advances: without these
     api/cash_todo.js       the line about advances: without these
     api/month_close.js     both hold a month open, each in its own words
     golive_routes.js       both wait under a typed name, each with its own page
     api/ledger_routes.js   the register names who accepted: right for both
     api/cash_box.js        the day it was answered: right for both (below)

   IT IS NOT MONEY RECEIVED UNTIL IT IS ACCEPTED. Nothing that counts reads this
   table: what the driver holds, income, pay and the cash box stay as they were,
   and the driver's row says beside the figure what waits.

   WHICH DAY IT COUNTS FROM, two answers and both true. On the driver's account:
   the day Operations took it, because from that day the driver did not have it.
   In the office cash box: the day Accounts accepted it, because until then the
   notes were in Operations' hands and not in the box (cash_box.js eventsSql:
   the later of the two days). So a box that was counted between the two stays
   right: the count did not have the notes, and they come in after it. Dated in
   the box on the day it was taken, a counted box would have been short by that
   amount for ever, with the line filed under "settled by the count". */
import { sayWho } from './cost_statement.js';

export const TAKEN_KIND = 'cash_deposit';
export const TAKEN = (a) => `${a}.type_code = '${TAKEN_KIND}'`;
/** Taken, and nobody accepted it, sent it back or took it back. */
export const TAKEN_OPEN = (a) => `(${TAKEN(a)} AND ${a}.approved_by IS NULL AND ${a}.refused_by IS NULL)`;
/** Accounts sent it back: refused by somebody other than the one who took it. */
export const SENT_BACK = (a) => `(${TAKEN(a)} AND ${a}.refused_by IS NOT NULL AND lower(${a}.refused_by) <> lower(${a}.entered_by))`;
/** Sent back, and nothing of that driver was taken or handed in since. After two
    weeks it leaves the list: the driver's own figure still has the cash, so it is
    asked for there. */
export const BACK_DAYS = 14;
export const BACK_OPEN = (a) => `(${SENT_BACK(a)} AND ${a}.refused_at > now() - interval '${BACK_DAYS} days'
    AND NOT EXISTS (SELECT 1 FROM ledger_ask n WHERE ${TAKEN('n')} AND n.person_id = ${a}.person_id AND n.entered_at > ${a}.refused_at AND (n.refused_by IS NULL OR lower(n.refused_by) <> lower(n.entered_by)))
    AND NOT EXISTS (SELECT 1 FROM driver_ledger_standing s WHERE s.type_code = '${TAKEN_KIND}' AND s.person_id = ${a}.person_id AND s.entered_at > ${a}.refused_at))`;

const aed = (n) => `AED ${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What waits, by driver: Map(person_id → { count, amount, since, by: [names] }).
    `person` asks about one. */
export async function takenWaiting(q, { person = null } = {}) {
  const rows = await q(`SELECT a.person_id::int AS person_id, count(*)::int AS count, sum(a.amount)::float AS amount, to_char(min(a.effective_on), 'YYYY-MM-DD') AS since, string_agg(DISTINCT a.entered_by, '|' ORDER BY a.entered_by) AS by
      FROM ledger_ask a WHERE ${TAKEN_OPEN('a')} AND a.person_id IS NOT NULL AND ($1::bigint IS NULL OR a.person_id = $1::bigint) GROUP BY 1`, [person]);
  return new Map(rows.map((r) => [r.person_id, { count: r.count, amount: r.amount, since: r.since, by: r.by.split('|').map(sayWho) }]));
}
/** "AED 500.00 taken by Ahsan on 2026-12-30 waits for Accounts" */
export const takenSentence = (t) => `${aed(t.amount)} taken by ${t.by.join(' and ')}${t.count === 1 ? ` on ${t.since}` : `, ${t.count} times since ${t.since}`}, waits for Accounts`;
