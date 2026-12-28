/* A LINK IS SENT TO THE PERSON IT IS FOR.
   ─────────────────────────────────────────────────────────────────────────
   Until 2026-12-28 an invitation or a reset link was shown once on the screen of
   whoever made it: "Nothing is emailed from here: you send the link to them
   yourself". For thirty people that is thirty links copied by hand, and whoever
   made the link held it. The app already sends mail (Resend, src/daily_report.js)
   and texts (src/smsala.js); this is the one place that sends a sign-in link by
   either, says whether it left, and keeps that it did (access_link_send, v191).

   The link travels after the '#', so a preview robot that opens it sends no token.
   A test passes `mailHttp` and `smsSend`; without a key nothing is sent and the
   answer says so. Nothing here ever returns or stores the token. */
import { resendSend } from '../../src/daily_report.js';
import { http as realHttp } from '../../src/http.js';
import { sendSms, uaeMobile } from '../../src/smsala.js';
import { get } from '../../src/settings.js';

export const linkPath = (purpose, token) => `/signin#${purpose === 'invite' ? 'invite' : 'reset'}=${token}`;
const base = () => String(get('PUBLIC_URL', '') || '').replace(/\/+$/, '');
/* A person whose sign-in name is a mobile is reached there when no other mobile is given. */
const mobileOf = (user, phone) => uaeMobile(phone) || (String(user?.email || '').startsWith('+') ? uaeMobile(user.email) : null);
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || ''));

/* Which ways can work for this person, before anything is made. */
export function waysToSend({ email = null, phone = null } = {}) {
  const site = Boolean(base());
  return {
    email: site && isEmail(email) && Boolean(get('RESEND_API_KEY', '')),
    text: site && Boolean(mobileOf({ email }, phone)) && Boolean(get('SMSALA_API_TOKEN', '')),
    why: site ? null : 'The address of the app (PUBLIC_URL) is not set, so no link can be written.',
  };
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const WORDS = {
  invite: { subject: 'Your FleetMirror account', first: (by) => `${by || 'The Owner'} made you an account for FleetMirror.`,
    act: 'Choose your password', text: 'FleetMirror: your account is ready. Choose your password here:' },
  reset: { subject: 'Choose a new FleetMirror password', first: () => 'Here is the link to choose a new password.',
    act: 'Choose a new password', text: 'FleetMirror: choose a new password here:' },
  rescue: { subject: 'Get back into FleetMirror', first: () => 'Here is the link to get back into your Owner account. Two-step sign-in is off until you set it up again.',
    act: 'Choose a new password', text: 'FleetMirror: get back into your account here:' },
};

/** Send one link by the ways asked for. → { email, text } each 'sent' | 'failed' | null (not asked or not possible), and `why`. */
export async function sendLink(db, { user, phone = null, purpose, token, hours = 168, byId = null, byName = null, via = ['email'], mailHttp, smsSend = sendSms }) {
  const can = waysToSend({ email: user.email, phone });
  const url = `${base()}${linkPath(purpose, token)}`;
  const w = WORDS[purpose];
  const ends = hours >= 48 ? `${Math.round(hours / 24)} days` : hours === 1 ? 'one hour' : `${hours} hours`;
  const out = { email: null, text: null, why: can.why };
  const keep = (way, ok, detail) => db.query(
    'INSERT INTO access_link_send (user_id, purpose, via, status, detail, sent_by) VALUES ($1, $2, $3, $4, $5, $6)',
    [user.id, purpose, way, ok ? 'sent' : 'failed', detail ? String(detail).slice(0, 200) : null, byId]);
  if (via.includes('email') && (can.email || (mailHttp && isEmail(user.email)))) {
    const lines = [`Hello${user.name ? ` ${user.name}` : ''},`, w.first(byName), `The link works for ${ends} and only once. Do not pass it on.`];
    const r = await resendSend({ http: mailHttp || realHttp, key: get('RESEND_API_KEY', ''), from: get('REPORT_FROM', 'Ecosine Fleet <reports@ecosine.ae>'),
      to: user.email, subject: w.subject, text: `${lines.join('\n\n')}\n\n${w.act}: ${url}\n`,
      html: `${lines.map((l) => `<p>${esc(l)}</p>`).join('')}<p><a href="${esc(url)}">${esc(w.act)}</a></p><p>If the button does not open, copy this address: ${esc(url)}</p>`,
      idem: `link-${purpose}-${user.id}-${Date.now()}` }).catch((e) => ({ ok: false, error: String(e?.message || e) }));
    out.email = r.ok ? 'sent' : 'failed';
    await keep('email', r.ok, r.ok ? null : r.error);
  }
  const to = mobileOf(user, phone);
  if (via.includes('text') && to && (can.text || smsSend !== sendSms)) {
    const r = await smsSend({ to, text: `${w.text} ${url}`, type: 'transactional' }).catch((e) => ({ ok: false, error: String(e?.message || e) }));
    out.text = r?.ok === false ? 'failed' : 'sent';
    await keep('text', out.text === 'sent', out.text === 'sent' ? null : r?.error);
  }
  return out;
}
