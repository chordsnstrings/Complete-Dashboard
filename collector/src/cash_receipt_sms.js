/* THE SMS RECEIPT FOR A CASH HAND-IN (docs/WHERE-THE-MONEY-PLAN.md, Phase 2;
   the operator's decision D5).
   ─────────────────────────────────────────────────────────────────────
   When the desk or a supervisor records a driver handing cash in
   (driver_ledger, type cash_deposit), the driver can be texted a receipt:
   what was received and on which day. OFF until the operator turns it on —
   access config `sms_receipt` defaults to 'off' (api/access/service.js),
   because every message costs money and D5 is unanswered.

   The message is QUEUED in sms_outbox like the 05:00 cash text and the trip
   request, and sent by the same five-minute flush (src/driver_sms.js
   flushQueued), which also re-checks the switch before sending — a receipt
   queued a minute before the switch went off is held, not sent. The number is
   the one the other driver texts use (loadPhoneBook / phoneFor): a person with
   no number, or a number two people share, is HELD with that reason rather
   than guessed. One receipt per entry: the dedupe key is the entry's id. */
import { loadPhoneBook, phoneFor } from './driver_sms.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dm = (iso) => { const [, m, d] = String(iso).split('-').map(Number); return `${d} ${MONTHS[m - 1]}`; };

export const receiptText = (amount, day) =>
  `FleetMirror: we received AED ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} `
  + `of cash from you on ${dm(day)}. Thank you.`;

/** Queue the receipt for one committed entry. Returns what it did, never
 *  throws into the caller: a receipt that could not be queued must not make
 *  a recorded hand-in look unrecorded. */
export async function queueCashReceipt({ q, cfg, entry, book = null }) {
  try {
    if (cfg?.sms_receipt !== 'on') return { off: true };
    if (!entry?.id || entry.type !== 'cash_deposit' || entry.person_id == null) return { skipped: true };
    const b = book || await loadPhoneBook(q);
    const ph = phoneFor(b, entry.person_id);
    const [row] = await q(
      `INSERT INTO sms_outbox (kind, dedupe_key, person_id, destination, message_text, status, hold_reason)
       VALUES ('cash_receipt', $1, $2, $3, $4, $5, $6)
       ON CONFLICT (dedupe_key) DO NOTHING RETURNING id, status`,
      [`cash_receipt:${entry.id}`, Number(entry.person_id), ph.phone || null, receiptText(entry.magnitude, entry.effective_on),
        ph.phone ? 'queued' : 'held', ph.phone ? null : ph.hold]);
    return row ? { id: Number(row.id), status: row.status, hold: ph.hold || null } : { duplicate: true };
  } catch (e) {
    return { error: String(e.message || e).slice(0, 200) };
  }
}
