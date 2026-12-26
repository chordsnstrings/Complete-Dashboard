/* SHOW PAY BY DRIVER: one switch for every address and page that names a
   driver beside his pay.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md 9.3: pay by driver is not shown to staff until signing in
   is required, because until then anybody with the address could read every
   driver's salary. Open when one of these is true:

     1  signing in is required for everybody (the access layer's own mode)
     2  an Owner turned it on, signed in, with a reason (pay_switch; the last
        row stands, and no row is off)
     3  a test or a local server says so with PAY_BY_DRIVER=practice. The server
        is started with nothing of the kind, and says so in its log if it is

   Closed, a read answers 200 with `shown: false`, the reason in a sentence and
   no name and no amount, so the page can explain itself; a write is refused.
   The rules themselves name nobody and are always shown.

   This changes nothing about signing in and nothing that was open before. */
import { outsideFleetScope } from '../src/fleet_scope.js';

export const CLOSED_WHY = 'Pay by driver is not shown yet: signing in is not required, so anybody with this address could read it.';
export const OPENS_WHEN = 'It opens when signing in is required for everybody, or when an Owner turns it on in Pay rules.';
export const practice = () => process.env.PAY_BY_DRIVER === 'practice';

export async function payGate(q, req) {
  if (req?.fm?.mode === 'enforced' && !req.fm.broken) return { shown: true, by: 'sign-in' };
  if (practice()) return { shown: true, by: 'practice' };
  const [r] = await outsideFleetScope(() => q(`SELECT shown, why, set_by, to_char(set_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS on FROM pay_switch ORDER BY id DESC LIMIT 1`));
  if (r?.shown) return { shown: true, by: 'owner', set_by: r.set_by, on: r.on, reason: r.why };
  return { shown: false, why: CLOSED_WHY, opens_when: OPENS_WHEN };
}

/* ACCOUNTS AND WORKER NUMBERS WAIT FOR MORE. docs/MASTER-PLAN.md 9.3: real bank
   details stay switched off until signing in is required for everybody. So the
   Owner's switch, which shows pay, does not open these: with it on and no
   sign-in, anybody with the address could take the salary file and every
   driver's account in it. */
export const BANK_WHY = 'Bank details and the salary bank file are not open: signing in is not required, so anybody with this address could read every driver\u2019s account.';
export const BANK_WHEN = 'They open when signing in is required for everybody. Turning pay on in Pay rules does not open them.';
export async function bankGate(q, req) {
  if (req?.fm?.mode === 'enforced' && !req.fm.broken) return { shown: true, by: 'sign-in' };
  return practice() ? { shown: true, by: 'practice' } : { shown: false, why: BANK_WHY, opens_when: BANK_WHEN };
}
