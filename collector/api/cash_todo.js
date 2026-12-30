/* What the cash desk's part puts on the To do page (docs/RUN-PLAN.md): the
   count of the office box, cash that waits for Finance or a second person, cash
   the bank has not shown, card payments with nobody's name. Each item is one
   plain sentence with no name and no amount of one person, and only what there
   is to do. The office cash and the bank are kept for the whole company, so a
   reader of one fleet has none of these. */
import { boxesOf, boxSetting, MOVED, MOVE_WAITS } from './cash_box.js';
import { NO_COST_YET } from './cashbox_routes.js';
import { OPEN_ASK } from './ledger_ask.js';
import { TAKEN } from './cash_taken.js';
import { ON_PERSON } from '../src/card_holder.js';

const some = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`;
/* The bank shows cash that was paid in within a week. */
export const BANK_DAYS = 7;

export async function todoItems(q, { today, fleet = null }) {
  if (fleet) return [];
  const out = []; const add = (key, kind, count, text, owners, href, oldest = null, due = null) => { if (count > 0) out.push({ key, kind, text, count, owners, href, due, oldest }); };
  const setting = await boxSetting(q); const boxes = await boxesOf(q, setting);
  const counts = await q(`SELECT box, to_char(max(counted_on), 'YYYY-MM-DD') AS on FROM cash_box_count WHERE undone_at IS NULL AND ($1::timestamptz IS NULL OR entered_at >= $1) GROUP BY 1`, [setting.set_at]); const last = new Map(counts.map((c) => [c.box, c.on]));
  const never = boxes.filter((b) => !last.has(b.box)); const old = boxes.filter((b) => last.has(b.box) && last.get(b.box) < today);
  add('cash:box-first', 'waiting', never.length, `${never.length === 1 ? 'The office cash box was' : `${never.length} cash boxes were`} never counted. Count ${never.length === 1 ? 'it' : 'them'} once, and the app says from then on what should be in ${never.length === 1 ? 'it' : 'them'}.`, ['CLK'], ['cash-box']);
  add('cash:box-today', 'today', old.length, `${old.length === 1 ? 'The office cash box is' : `${old.length} cash boxes are`} not counted today.`, ['CLK'], ['cash-box'], old.map((b) => last.get(b.box)).sort()[0] || null, today);
  const [m] = await q(`SELECT count(*) FILTER (WHERE ${NO_COST_YET('m')})::int AS cost, to_char(min(m.on_day) FILTER (WHERE ${NO_COST_YET('m')}), 'YYYY-MM-DD') AS cost_on, count(*) FILTER (WHERE ${MOVE_WAITS('m')})::int AS waits, to_char(min(m.on_day) FILTER (WHERE ${MOVE_WAITS('m')}), 'YYYY-MM-DD') AS waits_on FROM cash_box_move m WHERE m.kind = 'paid'`);
  add('cash:cost', 'waiting', m.cost, `${some(m.cost, 'purchase')} paid from the office cash ${m.cost === 1 ? 'is' : 'are'} not in the cost book yet.`, ['FIN'], ['cash-box'], m.cost_on);
  add('cash:box-second', 'waiting', m.waits, `${some(m.waits, 'payment')} out of the office cash ${m.waits === 1 ? 'waits' : 'wait'} for a second person.`, ['FIN', 'MGT'], ['cash-box'], m.waits_on);
  const [a] = await q(`SELECT count(*)::int AS n, to_char(min(a.effective_on), 'YYYY-MM-DD') AS on FROM ledger_ask a WHERE ${OPEN_ASK('a')} AND NOT ${TAKEN('a')}`);
  add('cash:ask', 'waiting', a.n, `${some(a.n, 'advance or payment', 'advances or payments')} to drivers ${a.n === 1 ? 'waits' : 'wait'} for a second person.`, ['FIN', 'MGT'], ['advance'], a.on);
  /* Only where a statement already covers the days in which it would show. */
  const [b] = await q(`SELECT count(*)::int AS n, to_char(min(m.on_day), 'YYYY-MM-DD') AS on FROM cash_box_move m WHERE m.kind = 'to_bank' AND ${MOVED('m')} AND EXISTS (SELECT 1 FROM bank_statement s WHERE s.status = 'ok' AND s.covers_from <= m.on_day AND s.covers_to >= m.on_day + ${BANK_DAYS})
      AND NOT EXISTS (SELECT 1 FROM bank_match x WHERE x.kind = 'cash' AND x.target = 'b' || m.id AND x.undone_at IS NULL)`);
  add('cash:bank', 'late', b.n, `Cash taken to the bank ${some(b.n, 'time')} is not matched to a bank line, more than a week later.`, ['FIN'], ['bank-match', b.on ? b.on.slice(0, 7) : undefined], b.on);
  const [c] = await q(`SELECT count(*) FILTER (WHERE p.emirates_id IS NOT NULL)::int AS ids, count(*) FILTER (WHERE p.emirates_id IS NULL)::int AS bare, to_char(min(p.txn_day), 'YYYY-MM-DD') AS on
      FROM card_payment p LEFT JOIN card_id_person m ON m.emirates_id = p.emirates_id WHERE ${ON_PERSON('p')} IS NULL AND p.amount > 0`);
  const card = `${some(c.ids + c.bare, 'card payment')} ${c.ids + c.bare === 1 ? 'is' : 'are'} on no driver. Say whose ${c.ids + c.bare === 1 ? 'it is' : 'they are'}, or who had the machine.`;
  /* One line for the three who can settle it; HR's way to it is Possible duplicates (Cash hand-in is closed to HR). */
  if (c.ids + c.bare) out.push({ key: 'cash:card', kind: 'waiting', text: card, count: c.ids + c.bare, owners: ['CLK', 'FIN', 'HRO'], href: ['deposits'], href_for: { HRO: ['same-person'] }, due: null, oldest: c.on });
  return out;
}
