/* THE SECOND STEP, checked in one place: at sign-in, after the company's single
   sign-on, and in "confirm it is you".
   ─────────────────────────────────────────────────────────────────────────
   Three copies of the same twenty lines each called every refusal "that code is
   not right". Three different things are behind that sentence, and a person can
   act on each of them only when told which one it was:

     used    the code is right and has been spent. A code opens one thing once.
             The Owner signed in with a code, pressed Required, was asked for a
             code, typed the one still on the phone and was told it was wrong
             (the audit of 2026-12-28).
     wrong   it is not the code.
     key     the app cannot check it at all: SETTINGS_KEY was changed or lost
             (rescue.js keyState). Nobody types their way out of that one.

   A used code is not a guess, so it is not counted as a wrong one. */
import { verifyTotp, whyNotTotp, unseal, tokenHash } from './crypto.js';
import { KEY_SENTENCE } from './rescue.js';

export const USED = 'You have used that code already. Each code works once: wait up to 30 seconds for the next one.';
export const WRONG = 'That code is not right. Use the code your authenticator app shows now for FleetMirror. If you see FleetMirror there more than once, use the newest, and check that the phone sets its clock by itself.';
export const recoveryShape = (s) => /^[0-9a-f]{5}-[0-9a-f]{5}$/i.test(s);

/** `u`: svc.getUserSecrets. → { ok: true, by: 'code' | 'recovery', left? } or
 *  { ok: false, why, detail }. The code is spent in the same statement that
 *  accepts it, so two requests with one code open one thing. */
export async function secondStep(db, u, raw, { now = Date.now(), recovery = true } = {}) {
  const code = String(raw ?? '').trim();
  if (recovery && recoveryShape(code)) {
    const { rows } = await db.query(
      `UPDATE access_user SET recovery_codes = array_remove(recovery_codes, $2) WHERE id = $1 AND $2 = ANY(recovery_codes)
        RETURNING cardinality(recovery_codes) AS left_over`, [u.id, tokenHash(code.toLowerCase())]);
    return rows.length ? { ok: true, by: 'recovery', left: Number(rows[0].left_over) }
      : { ok: false, why: 'wrong', detail: 'That recovery code is not right, or it was used before. Each one works once.' };
  }
  const secret = unseal(u.totp_secret);
  if (!secret) return { ok: false, why: 'key', detail: KEY_SENTENCE };
  const step = verifyTotp(secret, code, { now, lastStep: u.totp_last_step });
  if (step != null) {
    const { rowCount } = await db.query('UPDATE access_user SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)', [u.id, step]);
    return rowCount === 1 ? { ok: true, by: 'code' } : { ok: false, why: 'used', detail: USED };
  }
  const { why } = whyNotTotp(secret, code, { now, lastStep: u.totp_last_step });
  return { ok: false, why, detail: why === 'used' ? USED : WRONG };
}
