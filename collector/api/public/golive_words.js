/* THE WORDS OF GOING TO REQUIRED SIGN-IN, WRITTEN ONCE.
   ─────────────────────────────────────────────────────────────────────────
   The server refuses the switch, writes the e-mail that says why the day did not
   happen, and tells a person their role starts tomorrow; the page says the same
   things before a button is pressed. Written twice, the two would drift, and an
   Owner would read one reason on the form and another in the answer. So each
   sentence that both need is here, and this file imports nothing: the server
   loads it, the desktop, the phone and the page a visitor sees.

   Every day and hour is Dubai's, which is where the company runs, whatever clock
   the computer has. */
const HOURS = 3600_000;
const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dubai = (v) => new Date(new Date(v).getTime() + 4 * HOURS);
const two = (n) => String(n).padStart(2, '0');

/** How many recovery codes an Owner must still have before the switch. */
export const MIN_CODES = 5;
/** How many people one list may hold. */
export const MAX_ROWS = 100;

export const dayOf = (v) => { const d = dubai(v); return `${D[d.getUTCDay()]} ${d.getUTCDate()} ${M[d.getUTCMonth()]}`; };
export const clockOf = (v) => { const d = dubai(v); return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
export const whenOf = (v) => `${dayOf(v)} at ${clockOf(v)}`;
export const isoDay = (v) => { const d = dubai(v); return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`; };
/** "today at 14:10", "tomorrow at 09:10", "on Tue 5 Jan at 09:10". */
export function soonOf(v, now = Date.now()) {
  const gap = Math.round((Date.parse(isoDay(v)) - Date.parse(isoDay(now))) / (24 * HOURS));
  return gap === 0 ? `today at ${clockOf(v)}` : gap === 1 ? `tomorrow at ${clockOf(v)}` : `on ${whenOf(v)}`;
}
/** "A", "A and B", "A, B and 4 more". */
export function listOf(names, max = 6) {
  const n = names.filter(Boolean);
  if (n.length <= 1) return n[0] || '';
  if (n.length <= max) return `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
  return `${n.slice(0, max - 1).join(', ')} and ${n.length - max + 1} more`;
}
export const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** What to think about before choosing this day. Warnings, never a refusal. */
export function dayWarnings(v, now = Date.now()) {
  const d = dubai(v); const out = [];
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  if (d.getUTCDate() > last - 3) out.push(`${dayOf(v)} is one of the last three days of the month, when pay and the month are being closed. Choose another day.`);
  if (new Date(v).getTime() - new Date(now).getTime() < 7 * 24 * HOURS) out.push('That is less than a week from now. Everybody must have signed in once by then.');
  if ([0, 5, 6].includes(d.getUTCDay())) out.push(`${D[d.getUTCDay()] === 'Fri' ? 'Friday' : D[d.getUTCDay()] === 'Sat' ? 'Saturday' : 'Sunday'} is a day when few people are there to help. A Tuesday or Wednesday morning is best.`);
  return out;
}

/** What every page says to a visitor until that day, unless the Owner writes something else. */
export const usualMessage = (v) => `From ${whenOf(v)} everybody needs an account to open FleetMirror. Sign in once before then, so that it works on the day.`;

/** When a role starts, for whoever is about to give it: "starts at once". */
export function startWords(s, now = Date.now()) {
  if (!s) return '';
  if (s.refuse) return s.refuse;
  if (s.status === 'pending') return `waits for ${listOf(s.waitsFor || [], 3) || 'an Owner'}`;
  const at = s.hours > 0 ? new Date(new Date(now).getTime() + s.hours * HOURS) : s.effectiveAt;
  return at && new Date(at).getTime() > new Date(now).getTime() ? `starts ${soonOf(at, now)}` : 'starts at once';
}

/** The same, for the person it is for: "Your Cash desk role starts tomorrow at 09:10." */
export function waitingWords(list, now = Date.now()) {
  return (list || []).map((w) => (w.starts_at
    ? `Your ${w.name} role starts ${soonOf(w.starts_at, now)}.`
    : `Your ${w.name} role waits for ${w.waits_for?.length ? listOf(w.waits_for, 3) : 'an Owner'} to approve it.`)).join(' ');
}

/** A UAE mobile as people write it: 971501234567 → 050 123 4567. */
export const mobileWords = (p) => { const m = /^\+?971(\d{2})(\d{3})(\d{4})$/.exec(String(p || '')); return m ? `0${m[1]} ${m[2]} ${m[3]}` : String(p || ''); };
/** A sign-in name is an e-mail address or a UAE mobile. */
export const nameOfSignin = (s) => (/^\+?971\d{9}$/.test(String(s || '')) ? mobileWords(s) : String(s || ''));

/** Roles that are always given over every fleet (docs/ULM-DESIGN.md §17.2 point 12). */
const WHOLE = ['CLK', 'FIN', 'HRO'];
export const wholeCompany = (role) => Boolean(role) && (WHOLE.includes(role.code) || WHOLE.includes(role.basedOn));
