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

/* Dubai is UTC+4 all year. A hand-in recorded between 22:00 and 07:00 Dubai
   waits for 07:00, like the trip request (src/driver_sms.js). */
const dubaiHour = (d) => (d.getUTCHours() + 4) % 24;
export function quietUntil(now = new Date()) {
  const h = dubaiHour(now);
  if (h >= 7 && h < 22) return null;
  const t = new Date(now.getTime() + 4 * 3600e3);
  if (h >= 22) t.setUTCDate(t.getUTCDate() + 1);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 3, 0, 0)).toISOString();
}
const dayBefore = (now, n) => new Date(now.getTime() + 4 * 3600e3 - n * 864e5).toISOString().slice(0, 10);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dm = (iso) => { const [, m, d] = String(iso).split('-').map(Number); return `${d} ${MONTHS[m - 1]}`; };

export const receiptText = (amount, day) =>
  `FleetMirror: we received AED ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} `
  + `of cash from you on ${dm(day)}. Thank you.`;

/** Queue the receipt for one committed entry. Returns what it did, never
 *  throws into the caller: a receipt that could not be queued must not make
 *  a recorded hand-in look unrecorded. */
export async function queueCashReceipt({ q, cfg, entry, book = null, now = new Date() }) {
  try {
    if (cfg?.sms_receipt !== 'on') return { off: true };
    if (!entry?.id || entry.type !== 'cash_deposit' || entry.person_id == null) return { skipped: true };
    /* A verification entry proves the form on production; nobody handed
       anything in (review of 2026-12-24). A back-entry of an old hand-in is
       bookkeeping, not a receipt the driver is waiting for. */
    if (entry.entry_source === 'verification') return { skipped: true, why: 'verification' };
    if (entry.effective_on && entry.effective_on < dayBefore(now, 2)) return { skipped: true, why: 'back_entry' };
    const b = book || await loadPhoneBook(q);
    const ph = phoneFor(b, entry.person_id);
    const [row] = await q(
      `INSERT INTO sms_outbox (kind, dedupe_key, person_id, destination, message_text, status, hold_reason, not_before)
       VALUES ('cash_receipt', $1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (dedupe_key) DO NOTHING RETURNING id, status`,
      [`cash_receipt:${entry.id}`, Number(entry.person_id), ph.phone || null, receiptText(entry.magnitude, entry.effective_on),
        ph.phone ? 'queued' : 'held', ph.phone ? null : ph.hold, quietUntil(now)]);
    return row ? { id: Number(row.id), status: row.status, hold: ph.hold || null } : { duplicate: true };
  } catch (e) {
    return { error: String(e.message || e).slice(0, 200) };
  }
}
