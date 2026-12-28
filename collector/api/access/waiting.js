/* A ROLE THAT WAITS OR STARTS LATER, TOLD TO THE PERSON IT IS FOR.
   ─────────────────────────────────────────────────────────────────────────
   A clerk who had chosen a password and signed in read "Your account has no
   access to anything yet. Ask the Owner or an Access admin to give you a role",
   while the Cash desk role was already given and started the next morning, or lay
   with the other Owner to approve (the audit of 2026-12-28). So the clerk asked
   for what they already had. This is the one place that reads what a person is
   still waiting for; /api/auth/me carries it and the gate's refusal says it.

   The rights themselves are not touched here: a waiting role opens nothing. */
import { ROLE } from '../public/access_model.js';
import { waitingWords } from '../public/golive_words.js';
import * as svc from './service.js';

/** [{ role, name, status: 'pending' | 'later', startsAt, waitsFor: [names] }] */
export async function waitingRoles(db, userId) {
  const { rows } = await db.query(
    `SELECT DISTINCT g.id, g.role_code, g.status, g.effective_at, g.granted_by FROM access_grant g
      WHERE (g.status = 'pending' OR (g.status = 'active' AND g.effective_at > now()))
        AND (g.expires_at IS NULL OR g.expires_at > now())
        AND (g.user_id = $1 OR g.team_id IN (
              SELECT m.team_id FROM access_team_member m JOIN access_team t ON t.id = m.team_id
               WHERE m.user_id = $1 AND t.archived_at IS NULL))
      ORDER BY g.id`, [userId]);
  if (!rows.length) return [];
  const own = rows.some((r) => !ROLE[r.role_code]) ? await svc.customRoles(db) : {};
  const owners = rows.some((r) => r.status === 'pending') ? await svc.activeOwners(db) : [];
  return rows.map((r) => ({ role: r.role_code, name: ROLE[r.role_code]?.name || own[r.role_code]?.name || r.role_code,
    status: r.status === 'pending' ? 'pending' : 'later', startsAt: r.status === 'pending' ? null : new Date(r.effective_at).toISOString(),
    waitsFor: r.status === 'pending' ? owners.filter((o) => o.id !== Number(r.granted_by) && o.id !== Number(userId)).map((o) => o.name || o.email) : [] }));
}

/** The sentence for a person who can open nothing yet, or null when nothing waits. */
export async function waitingSentence(db, userId) {
  const list = await waitingRoles(db, userId);
  return list.length ? { list, detail: waitingWords(list) } : null;
}
