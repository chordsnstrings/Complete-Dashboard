/* A ROLE THAT WAITS OR STARTS LATER, TOLD TO THE PERSON IT IS FOR.
   ─────────────────────────────────────────────────────────────────────────
   A clerk who had chosen a password and signed in read "Your account has no
   access to anything yet. Ask the Owner or an Access admin to give you a role",
   while the Cash desk role was already given and started the next morning, or lay
   with the other Owner to approve (the audit of 2026-12-28). So the clerk asked
   for what they already had.

   The list comes from one place, waitingFor() in ./team_joins.js, which also knows
   the roles that come with a team the person is not in yet. This turns it into the
   sentence: /api/auth/me carries both, and the gate's refusal says it.

   The rights themselves are not touched here: a waiting role opens nothing. */
import { waitingWords } from '../public/golive_words.js';
import { waitingFor } from './team_joins.js';

/** { list, detail } for a person something waits for, or null when nothing does. */
export async function waitingSentence(db, userId, opts = {}) {
  const list = await waitingFor(db, userId, opts);
  return list.length ? { list, detail: waitingWords(list) } : null;
}
