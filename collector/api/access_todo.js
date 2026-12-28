/* What the access pages put on the To do page (docs/RUN-PLAN.md, the shape of api/todo_routes.js).
   ─────────────────────────────────────────────────────────────────────────
   Four things waited where only somebody who happened to open Access could see
   them (2026-12-28): roles nobody confirmed, a sensitive role that waits for the
   other Owner (given to a person, or through a team), and a person who asked for access. Each is one plain sentence with
   its count, for the roles that can answer it. No names: a list on a first page
   is read over a shoulder. Read by the To do page like the other *_todo.js. */
import { reviewsWaiting } from './access/reviews.js';

const n = (x, one, many) => `${x} ${x === 1 ? one : many}`;
export async function todoItems(q) {
  const db = { query: async (t, p) => ({ rows: await q(t, p) }) };
  const w = await reviewsWaiting(db);
  const [a] = await q(
    `SELECT (SELECT count(*)::int FROM access_grant WHERE status = 'pending') AS grants,
            (SELECT to_char(min(created_at) AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') FROM access_grant WHERE status = 'pending') AS grants_since,
            (SELECT count(*)::int FROM access_team_join j JOIN access_team t ON t.id = j.team_id JOIN access_user u ON u.id = j.user_id
              WHERE j.status = 'pending' AND t.archived_at IS NULL AND u.status <> 'offboarded') AS joins,
            (SELECT count(*)::int FROM access_request WHERE status = 'open') AS requests,
            (SELECT to_char(min(created_at) AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') FROM access_request WHERE status = 'open') AS requests_since`);
  const day = (t) => new Date(new Date(t).getTime() + 4 * 3600_000).toISOString().slice(0, 10);
  const out = [];
  if (w.late) out.push({ key: 'access-review-late', kind: 'late', count: w.late, owners: ['OWN', 'ACC'], href: ['access', 'reviews'], due: null, oldest: null,
    text: `${n(w.late, 'role was', 'roles were')} not confirmed in time. ${w.late === 1 ? 'It still works' : 'They still work'}.` });
  if (w.open) out.push({ key: 'access-review-open', kind: 'waiting', count: w.open, owners: ['OWN', 'ACC'], href: ['access', 'reviews'], due: day(w.due), oldest: null,
    text: `${n(w.open, 'role waits', 'roles wait')} to be kept or ended.` });
  if (a.grants) out.push({ key: 'access-approve', kind: 'waiting', count: a.grants, owners: ['OWN'], href: ['access', 'approvals'], due: null, oldest: a.grants_since,
    text: `${n(a.grants, 'sensitive role waits', 'sensitive roles wait')} for an Owner’s yes.` });
  if (a.joins) out.push({ key: 'access-join', kind: 'waiting', count: a.joins, owners: ['OWN'], href: ['access', 'approvals'], due: null, oldest: null,
    text: `${n(a.joins, 'person waits', 'people wait')} to join a team with a sensitive role.` });
  if (a.requests) out.push({ key: 'access-requests', kind: 'waiting', count: a.requests, owners: ['OWN', 'ACC'], href: ['access', 'requests'], due: null, oldest: a.requests_since,
    text: `${n(a.requests, 'person asks', 'people ask')} for access.` });
  return out;
}
