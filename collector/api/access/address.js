/* THE ADDRESS A REQUEST CAME FROM, for everything about signing in: the limits,
   the audit log and the list of sessions.
   ─────────────────────────────────────────────────────────────────────────
   req.ip is the nearest proxy but one. Production stands behind Cloudflare and
   the platform's own router (measured 2026-11-12, api/ops.js), so req.ip can be
   an address thousands of strangers share: the sign-in throttle then counted
   them together, and "signed in from" on the account page named a proxy. The
   request budget already read the address the platform passes on; this is the
   same function, so the two can never disagree. */
import { clientKey } from '../ops.js';

export const addressOf = (req) => { const k = clientKey(req).key; return k === 'unknown' ? null : k; };

/* Which device, decided here and not by the page alone. The page says it is the
   phone screen or the app on the home screen (`on`); the browser must also say
   it is a phone. An office computer that asks for a phone's thirty days keeps
   its twelve hours. */
export const onPhone = (req) => {
  const says = String(req.body?.on ?? req.query?.on ?? '');
  if (says !== 'phone' && says !== 'app') return false;
  return req.get?.('sec-ch-ua-mobile') === '?1' || /\b(iPhone|iPod|Android)\b/.test(String(req.get?.('user-agent') || ''));
};
