/* WHOSE LICENCE HAS RUN OUT BY A DAY, and nothing else about the paper.
   ─────────────────────────────────────────────────────────────────────────
   The rule is the Compliance page's own (GET /api/compliance/drivers,
   api/server.js): HR's date first; without one, the soonest date a platform
   filed; and a date that one platform filed for half of its drivers or more is
   that platform's default, not a date. The licence itself is a document
   Operations and the Dispatcher do not read, so what leaves here is a yes and
   the day somebody allowed it until (paper_exception), never the date or number. */
import { hrForCompliance } from './hr_roster.js';
import { licenceExceptions } from './papers.js';

/** Map person_id → { excused: 'YYYY-MM-DD' | null } of those out of licence on `day`. */
export async function licencesOut(q, { day }) {
  const [hr, filed, allowed] = await Promise.all([
    hrForCompliance(q),
    q(`WITH dated AS (SELECT platform, licence_expires, count(*) AS n, sum(count(*)) OVER (PARTITION BY platform) AS total FROM driver_compliance WHERE licence_expires IS NOT NULL GROUP BY 1, 2)
      SELECT i.driver_id::int AS person_id, to_char(min(c.licence_expires), 'YYYY-MM-DD') AS to FROM driver_compliance c JOIN dated x ON x.platform = c.platform AND x.licence_expires = c.licence_expires
        JOIN driver_platform_id i ON i.platform = c.platform AND i.external_id = c.driver_ext_id AND i.detached_at IS NULL
       WHERE NOT (x.n >= 5 AND x.n::numeric / x.total >= 0.5) GROUP BY 1`),
    licenceExceptions(q, { today: day }),
  ]);
  const to = new Map(filed.map((r) => [r.person_id, r.to]));
  /* Two HR rows for one person: the sooner date, as Compliance takes it. */
  const byHr = new Map();
  for (const p of hr.people) { const d = p.documents?.licence?.expires; if (d) for (const id of p.person_ids || []) if (!byHr.has(Number(id)) || d < byHr.get(Number(id))) byHr.set(Number(id), d); }
  for (const [id, d] of byHr) to.set(id, d);
  const until = new Map(allowed.map((a) => [Number(a.person_id), a.until]));
  return new Map([...to].filter(([, d]) => d < day).map(([id]) => [id, { excused: until.get(id) || null }]));
}
