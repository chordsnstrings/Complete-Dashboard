/* What a person was given and cannot use yet, and who can change that.
   ─────────────────────────────────────────────────────────────────────────
   Two holes in the same place (2026-12-28, tried on a practice copy).

   THE PERSON WAS TOLD THE WRONG THING. An Access admin gave a new bookkeeper
   the Finance manager role. It waits for an Owner, so nothing opened, and
   their account page said "You hold no role. Ask the Owner or an Access admin"
   — who had already given it. waitingFor() says which role waits, for whom, or
   from when it works.

   A TEAM WAS A WAY ROUND THE SECOND OWNER. A sensitive role given to a person
   waits for another Owner (routes.js grantDecision). The same role held by a
   team was conferred by one press of "Add to the team". A place in such a team
   now waits by the very same decision: pending until another Owner says yes,
   or, with one Owner, until the delay is over (access_team_join, v193). Until
   then the person is not in the team, so nothing else has to know about it. */
import * as svc from './service.js';
import { ROLE } from '../public/access_model.js';

const num = (v) => (v == null ? null : Number(v));
const iso = (v) => (v == null ? null : new Date(v).toISOString());

export async function openJoins(db, { userId = null } = {}) {
  const { rows } = await db.query(
    `SELECT j.*, t.name AS team, u.name, u.email FROM access_team_join j
       JOIN access_team t ON t.id = j.team_id JOIN access_user u ON u.id = j.user_id
      WHERE j.status IN ('pending', 'waiting') AND t.archived_at IS NULL AND u.status <> 'offboarded'
        AND ($1::bigint IS NULL OR j.user_id = $1) ORDER BY j.asked_at`, [userId]);
  return rows.map((r) => ({ id: num(r.id), team_id: num(r.team_id), team: r.team, user_id: num(r.user_id), name: r.name || r.email,
    asked_by: num(r.asked_by), asked_at: iso(r.asked_at), effective_at: iso(r.effective_at), status: r.status }));
}

/* The decision for a team is the strictest of its roles': `decide(role,
   fleets)` is grantDecision for this manager and this person. */
export async function decideJoin(db, { teamId, decide }) {
  let out = { status: 'active' };
  for (const g of await svc.listGrants(db, { teamId, statuses: ['active', 'pending'] })) {
    const d = await decide(await svc.roleByCode(db, g.role_code), g.fleets);
    if (d.refuse) return d;
    if (d.status === 'pending') out = d;
    else if (d.effectiveAt && out.status !== 'pending') out = d;
  }
  return out;
}
export async function askJoin(db, { teamId, userId, by, effectiveAt = null }) {
  const { rows } = await db.query(
    `INSERT INTO access_team_join (team_id, user_id, asked_by, effective_at, status) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (team_id, user_id) WHERE status IN ('pending', 'waiting') DO NOTHING RETURNING id`,
    [teamId, userId, by, effectiveAt, effectiveAt ? 'waiting' : 'pending']);
  svc.bumpAccess();
  return rows[0] ? num(rows[0].id) : null;
}
const settle = async (db, id, status, by) => (await db.query(
  `UPDATE access_team_join SET status = $2, decided_by = $3, decided_at = now()
    WHERE id = $1 AND status IN ('pending', 'waiting') RETURNING team_id, user_id`, [id, status, by])).rows[0] || null;

export async function approveJoin(db, id, by) {
  const j = await settle(db, id, 'done', by);
  if (j) await svc.setMember(db, num(j.team_id), num(j.user_id), true, by);
  return j;
}
export async function declineJoin(db, id, by) {
  const j = await settle(db, id, 'declined', by);
  svc.bumpAccess();
  return j;
}
/* Taking somebody out of a team, or off the staff, takes back what waits. */
export const dropJoins = (db, { userId, teamId = null, by = null }) => db.query(
  `UPDATE access_team_join SET status = 'declined', decided_by = $3, decided_at = now()
    WHERE user_id = $1 AND ($2::bigint IS NULL OR team_id = $2) AND status IN ('pending', 'waiting')`, [userId, teamId, by]);
/* The only Owner's delay is over (hourly housekeeping). */
export async function dueJoins(db, { now = new Date() } = {}) {
  const due = (await openJoins(db)).filter((j) => j.status === 'waiting' && new Date(j.effective_at) <= new Date(now));
  const out = [];
  for (const j of due) if (await approveJoin(db, j.id, j.asked_by)) out.push(j);
  return out;
}

/** What this person was given and does not have yet: one entry a role, with
    `starts_at` (it works by itself from then) or `waits_for` (the names of the
    Owners who can say yes: never the one who asked, never the person). */
export async function waitingFor(db, userId, { owners = null } = {}) {
  const all = owners || await svc.activeOwners(db);
  const custom = await svc.customRoles(db);
  const nameOf = (code) => ROLE[code]?.name || custom[code]?.name || 'a role your company made';
  const may = (asker) => all.filter((o) => o.id !== asker && o.id !== Number(userId)).map((o) => o.name || o.email);
  const joins = await openJoins(db, { userId });
  const teams = new Set(joins.map((j) => j.team_id));
  const out = [];
  for (const g of await svc.heldOrWaiting(db, userId)) {
    if (g.team_id != null && teams.has(Number(g.team_id))) continue;
    if (g.status === 'pending') out.push({ role: g.role_code, name: nameOf(g.role_code), fleets: g.fleets || null, waits_for: may(num(g.granted_by)) });
    else if (g.effective_at && new Date(g.effective_at) > new Date()) out.push({ role: g.role_code, name: nameOf(g.role_code), fleets: g.fleets || null, starts_at: iso(g.effective_at) });
  }
  for (const j of joins) {
    for (const g of await svc.listGrants(db, { teamId: j.team_id, statuses: ['active'] })) {
      out.push({ role: g.role_code, name: nameOf(g.role_code), fleets: g.fleets || null, team: j.team,
        ...(j.status === 'waiting' ? { starts_at: j.effective_at } : { waits_for: may(j.asked_by) }) });
    }
  }
  return out;
}
