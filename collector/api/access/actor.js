/* Who did this — the signed-in person, when there is one.
   ─────────────────────────────────────────────────────────────────────────
   Before sign-in existed, money and identity writes were ATTRIBUTED: the form
   named one of four supervisors, or took a free-text `by`, and the name, an
   address and a timestamp were what made an entry traceable. Signed in, the
   person recording is the person whose session made the request — whatever
   the form sends (ULM-DESIGN §5.3). The typed name is still honoured for a
   visitor while signing in is optional, exactly as before. */
import { isMobileName, recordName } from './service.js';

/* An e-mail account writes its address in small letters. An account that signs in
   with a mobile writes its name and account number, never the number of the phone
   (service.js recordName, and why the name in it does not change). */
export const signedInActor = (req) => (req?.fm?.kind === 'user' && req.fm.user?.email
  ? noteOwner(isMobileName(req.fm.user.email) ? recordName(req.fm.user) : String(req.fm.user.email).toLowerCase(), (req.fm.grants || []).some((g) => g.role_code === 'OWN')) : null);

/* A SECOND PERSON, ACROSS THE DAY SIGN-IN STARTS.
   ─────────────────────────────────────────────────────────────
   Every second-person check compared two texts. Before sign-in a record carries
   a typed first name, after it an account: somebody who typed a cost of AED
   7,777 as a first name signed in and approved it as themselves (tried on the
   practice copy, 2026-12-28). The app cannot know whose name that was, so while
   the one who approves is signed in and the one who entered it is only a typed
   name, an Owner approves it. "Ready for sign-in" lists what still waits so.

   signedInActor has just run for the reader (every form asks it who is
   recording), so whether they are an Owner is known here without asking twice. */
const owners = new Set();
const isAccount = (name) => /@/.test(name) || /\baccount \d+\)?$/.test(name);
export function noteOwner(name, isOwner) { if (name) { if (isOwner) owners.add(name.toLowerCase()); else owners.delete(name.toLowerCase()); } return name; }
/** Why this reader is not the second person for what `entered` recorded, or null. `own` is what to say when it was them. */
export function notSecond(by, entered, own) {
  const a = String(by || '').trim().toLowerCase(); const b = String(entered || '').trim().toLowerCase();
  if (a === b) return own;
  if (isAccount(a) && b && !isAccount(b) && !owners.has(a)) {
    return `This was entered under the typed name “${String(entered).trim()}”, before people signed in, so the app cannot tell whether that was you. An Owner answers it.`;
  }
  /* And the other way round, while signing in is optional: entered under an
     account, approved under a typed name, would be one person in two coats. */
  if (b && isAccount(b) && !isAccount(a)) return 'This was entered by somebody who had signed in. Sign in to approve it, so the app can tell that you are another person.';
  return null;
}
export const refuseOwn = (no, by, entered, own) => { const why = notSecond(by, entered, own); if (why) no(why); };
