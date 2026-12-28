/* A TARGET SET FOR ONE DRIVER, in place of the one the app works out
   (sql/schema_v190.sql driver_target).
   ═══════════════════════════════════════════════════════════════════
   WHAT WAS MISSING (RUN, finding P16). A target could be set for a month and a
   class of car. A new driver, one who works part time and one just back from
   leave were asked the same share of the day as everybody else, stood at the
   top of Below target for weeks, and nobody could change it.

   HOW IT IS READ. The amount is Gross Revenue for a whole month. It is spread
   over the month the way the fleet's own target is: a day asks the same part of
   it as the day's plan is of the month's target, so a Friday weighs what a
   Friday weighs for everybody. The rule for which days count is not touched: a
   day counts when it has settled and the driver was active on it.

   WHAT IT DOES NOT MOVE. Nobody else's target. The others keep the share the
   app works out, so with a target of one's own on the list the drivers' targets
   no longer add up to the fleet's plan, and the Month target page says so.

   WHOSE ROW IT IS. A target is kept on the person; both pages count under the
   key a trip carries (person_key). The person's key is the one most of the
   trips on their accounts carry in the days read. A second spelling that nobody
   merged keeps the worked-out target: giving both rows the whole amount would
   ask for it twice. */
import { monthOf } from './revenue_target.js';

const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);

/** Every target that stands, under the key of the person's trips from `from` to `to`:
    Map(pk → [{ from: 'YYYY-MM', amount|null, why, by }], oldest first). */
export async function loadOwnTargets(q, from, to) {
  const rows = await q(`WITH x AS (SELECT * FROM driver_target WHERE undone_at IS NULL),
      k AS (SELECT DISTINCT ON (a.driver_id) a.driver_id, coalesce(nullif(t.person_key, ''), t.driver_ext_id) AS pk
              FROM driver_platform_id a JOIN trip t ON t.driver_ext_id = a.external_id
             WHERE a.detached_at IS NULL AND a.driver_id IN (SELECT person_id FROM x)
               AND t.requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND t.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
             GROUP BY 1, 2 ORDER BY 1, count(*) DESC, 2)
    SELECT k.pk, to_char(x.from_month, 'YYYY-MM') AS from, x.amount::float AS amount, x.why, x.set_by AS by
      FROM x JOIN k ON k.driver_id = x.person_id ORDER BY x.from_month`, [from, to]);
  const out = new Map();
  for (const { pk, ...r } of rows) out.set(pk, [...(out.get(pk) || []), r]);
  return out;
}

/** What stands for this person in that month, or null where the app's own applies. */
export function ownIn(own, pk, month) {
  const x = (own?.get(pk) || []).filter((r) => r.from <= month).pop();
  return x && x.amount != null ? x : null;
}

/** Pure. `shares` (Map pk → AED, or null) with each own target in place of the
    share worked out for `day`. `target` is the month's, `plan` the day's. */
export function withOwn(shares, own, { day, plan, target }) {
  if (!shares || !own?.size || !(target > 0) || plan == null) return shares;
  const out = new Map(shares); const month = monthOf(day);
  for (const pk of own.keys()) {
    const x = out.has(pk) ? ownIn(own, pk, month) : null;
    if (x) out.set(pk, (x.amount * plan) / target);
  }
  return out;
}

/** What a row says about it: null, or the last one that stood in the months read. */
export function ownWords(own, pk, months) {
  const x = months.map((m) => ownIn(own, pk, m)).filter(Boolean).pop();
  return x ? { amount: r2(x.amount), from: x.from, why: x.why, by: x.by } : null;
}
