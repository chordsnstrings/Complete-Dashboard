/* DRIVER TIERS A / B / C — last month's money in against the admin's thresholds.
   ─────────────────────────────────────────────────────────────────────────
   docs/DRIVER-CATEGORY-PLAN.md §1–2, phase 2; FIX-STATUS TIER;
   sql/schema_v134.sql. The operator, 2026-12-17: "Tier A, Tier B, Tier C,
   based on revenue earned last month as set by admin", "There should be
   several thresholds", "Final on 5th".

   ── THE FIGURE ─────────────────────────────────────────────────────────
   Revenue is driver_day.money summed over the month across every account the
   person RECORD holds (driver_platform_id) — the money in the leaderboard
   and the public API show, summed per person record as the category is kept.
   NOT net throughout (CAL-K5, 2026-12-17): Uber is its statement's net, but
   Bolt and Yango are their trip prices BEFORE their commission and the hotel
   its fares (2.9% of November's base; 18% of one driver's). The Tiers tab
   says so beside the figure and on the threshold form.
   The two differ only for a human still split across two records that each
   carry money (refreshPersons' needs_merge): each record is tiered on its
   own half until the merge. The month is over, so the running week's
   statement spread over days still ahead (COVERAGE, 2026-12-16) cannot be in
   it. Measured on production for November 2026: 242 people with money, none
   with a driving day short of money; the middle driver AED 10,790.

   ── WHO IS TIERED, AND WHY NOT ─────────────────────────────────────────
   Company (all three subcategories, Fixed Salary included) and Investor. A
   person gets no tier, with the reason kept, when on the month's last day he
   is NOT YET SET or CANCELLED; when his tiered category did not cover the
   whole month (NOT WHOLE MONTH: no category in force on the 1st, or a change
   of category inside the month — "no tier until a driver's first full
   month"); when no money is on file (NO MONEY); when he drove on a day with
   no money on file (MONEY INCOMPLETE — a tier on part of his money could
   finalise him a tier too low, the review of 2026-12-17); or when no
   threshold set matches his group (NO THRESHOLD). A change saved and then
   corrected on the SAME effective date never counts as a change: only the
   last row saved for a date was ever in force (the review again). A change of SUBCATEGORY inside the month
   (the 90-day move from New to Commissioned) does not break the month: he
   was Company all month, and he is judged by the group he ends it in.

   ── WHICH THRESHOLDS ───────────────────────────────────────────────────
   A set names a group by fleet, category and subcategory, each optional. For
   each group the latest set effective by the month counts ("past months keep
   the set they were judged by"), and a retired one takes its group out. Of
   the sets left that match the driver, the MOST SPECIFIC wins, scored
   subcategory 4, category 2, fleet 1 — so fleet + category + subcategory,
   then category + subcategory, fleet + category, category, fleet, everyone.
   Category outranks fleet: a set for Investors applies to investors in every
   fleet over a fleet-wide set.

   ── PROVISIONAL, FINAL ─────────────────────────────────────────────────
   A tier is provisional on days 1–4 of the next month and recomputed every
   run, because the month's last Uber statement can arrive then; from the 5th
   it is FINAL and never changes (the table's trigger refuses it). A row with
   NO tier is never finalised: it stays provisional and is judged again on
   every run, because the thing it lacks is something a person supplies later
   — HR categorising a driver with a date that covers the month, or the admin
   adding the first threshold set. Finalising those on deploy day would have
   frozen every November row at "not yet set" before HR had set anyone. */
import { dubaiToday } from './driver_category.js';

/* An account's day, on the same platform. Account ids are unique only within
   a provider (COVERAGE), so a day is matched to an account by id AND, where
   the day names its platforms, by platform. 41% of account-days on
   production name none (53,859 of 131,418, measured 2026-12-17) and where
   they do, they always agree — so the platform is required only when it is
   there; requiring it always would drop four days in ten of money. */
export const SAME_PLATFORM = (dd, a) =>
  `(${dd}.platforms IS NULL OR cardinality(${dd}.platforms) = 0 OR ${a}.platform = ANY(${dd}.platforms))`;

export const TIERS = Object.freeze(['A', 'B', 'C']);
export const FINAL_DAY = 5;
export const REASON_TEXT = Object.freeze({
  not_set: 'no category on the month\u2019s last day',
  cancelled: 'cancelled on the month\u2019s last day',
  not_whole_month: 'not in a tiered category for the whole month \u2014 no tier before his first full month',
  no_threshold: 'no threshold set matches his group yet',
  no_money: 'no money on file for the month',
  money_incomplete: 'he drove on days with no money on file yet, so the month\u2019s figure is not complete',
});
/* The pass re-judges undecided rows this many months back, and no further. */
export const REJUDGE_MONTHS = 12;

/** 'YYYY-MM-01' of the month a day is in. */
export const monthStart = (day) => `${String(day).slice(0, 7)}-01`;
/** 'YYYY-MM-01' n months after a month start. */
export const addMonths = (m, n) => {
  const [y, mo] = String(m).slice(0, 7).split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return d.toISOString().slice(0, 10);
};
/** The month a run on `today` judges: the one before today's. */
export const lastMonthOf = (today = dubaiToday()) => addMonths(monthStart(today), -1);
/** The day a month's tiers become final: the 5th of the month after. */
export const finalFrom = (month) => `${addMonths(month, 1).slice(0, 8)}0${FINAL_DAY}`;
/** 'YYYY-MM' or 'YYYY-MM-01' → 'YYYY-MM-01', or null. */
export const parseMonth = (v) => {
  const m = /^(\d{4})-(\d{2})(?:-01)?$/.exec(String(v ?? ''));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return `${m[1]}-${m[2]}-01`;
};

/** The threshold sets in force for a month: one per group, retired groups out. */
export const SETS_IN_FORCE_SQL = `
  SELECT * FROM (
    SELECT DISTINCT ON (fleet_id, category, subcategory) *
      FROM tier_threshold_set
     WHERE effective_month <= $1::date
     ORDER BY fleet_id, category, subcategory, effective_month DESC, set_at DESC, id DESC) s
   WHERE NOT retired`;

/** Compute (or recompute) one finished month's tiers for every person. A
    final row is left exactly as it is. Returns { month, status, rows }. */
export async function computeTiers(q, { today = dubaiToday(), month = null } = {}) {
  const m = month ? parseMonth(month) : lastMonthOf(today);
  if (!m) throw new Error('month must be YYYY-MM');
  if (m >= monthStart(today)) throw new Error('A month is tiered only once it is over.');
  const final = today >= finalFrom(m);
  const rows = await q(`
    WITH mm AS (SELECT $1::date AS m0, ($1::date + interval '1 month' - interval '1 day')::date AS m1),
    acct AS (
      SELECT driver_id AS person_id, platform, external_id FROM driver_platform_id WHERE detached_at IS NULL),
    ce AS (
      SELECT DISTINCT ON (c.person_id) c.* FROM driver_category_change c, mm
       WHERE c.effective_from <= mm.m1
       ORDER BY c.person_id, c.effective_from DESC, c.set_at DESC, c.id DESC),
    cs AS (
      SELECT DISTINCT ON (c.person_id) c.* FROM driver_category_change c, mm
       WHERE c.effective_from <= mm.m0
       ORDER BY c.person_id, c.effective_from DESC, c.set_at DESC, c.id DESC),
    lastofday AS (
      SELECT DISTINCT ON (person_id, effective_from) * FROM driver_category_change
       ORDER BY person_id, effective_from, set_at DESC, id DESC),
    switched AS (
      SELECT DISTINCT c.person_id FROM lastofday c JOIN ce ON ce.person_id = c.person_id, mm
       WHERE c.effective_from > mm.m0 AND c.effective_from <= mm.m1 AND c.category <> ce.category),
    pd AS (
      SELECT a.person_id, dd.day, sum(dd.completed) AS c, sum(dd.money) AS money, bool_or(dd.money IS NOT NULL) AS has_money
        FROM acct a JOIN driver_day dd ON dd.driver_ext_id = a.external_id AND ${SAME_PLATFORM('dd', 'a')}, mm
       WHERE dd.day BETWEEN mm.m0 AND mm.m1
       GROUP BY 1, 2),
    mon AS (
      SELECT person_id, sum(money) AS revenue,
             count(*) FILTER (WHERE c > 0)::int AS days_driven,
             count(*) FILTER (WHERE c > 0 AND NOT has_money)::int AS days_no_money
        FROM pd GROUP BY 1),
    fl AS (
      SELECT DISTINCT ON (a.person_id) a.person_id, dd.fleet_id
        FROM acct a JOIN driver_day dd ON dd.driver_ext_id = a.external_id AND ${SAME_PLATFORM('dd', 'a')}, mm
       WHERE dd.day <= mm.m1 AND dd.day > mm.m0 - 400 AND dd.fleet_id IS NOT NULL
       ORDER BY a.person_id, dd.day DESC),
    sfl AS (
      SELECT DISTINCT ON (a.person_id) a.person_id, s.fleet_id
        FROM acct a JOIN driver_platform_state s ON s.platform = a.platform AND s.driver_ext_id = a.external_id
       WHERE s.fleet_id IS NOT NULL
       ORDER BY a.person_id, s.observed_at DESC NULLS LAST),
    base AS (
      SELECT d.id AS person_id, ce.category, ce.subcategory, coalesce(fl.fleet_id, sfl.fleet_id) AS fleet_id,
             mon.revenue, mon.days_driven, mon.days_no_money,
             (cs.person_id IS NOT NULL AND cs.category = ce.category AND sw.person_id IS NULL) AS whole_month
        FROM driver d
        LEFT JOIN ce ON ce.person_id = d.id
        LEFT JOIN cs ON cs.person_id = d.id
        LEFT JOIN switched sw ON sw.person_id = d.id
        LEFT JOIN mon ON mon.person_id = d.id
        LEFT JOIN fl ON fl.person_id = d.id
        LEFT JOIN sfl ON sfl.person_id = d.id),
    sets AS (${SETS_IN_FORCE_SQL}),
    pick AS (
      SELECT DISTINCT ON (b.person_id) b.person_id, s.id AS set_id, s.a_from, s.b_from
        FROM base b JOIN sets s
          ON (s.fleet_id IS NULL OR s.fleet_id = b.fleet_id)
         AND (s.category IS NULL OR s.category = b.category)
         AND (s.subcategory IS NULL OR s.subcategory = b.subcategory)
       WHERE b.category IN ('company', 'investor')
       ORDER BY b.person_id,
                ((s.subcategory IS NOT NULL)::int * 4 + (s.category IS NOT NULL)::int * 2 + (s.fleet_id IS NOT NULL)::int) DESC),
    judged AS (
      SELECT b.*, p.set_id, p.a_from, p.b_from,
             CASE WHEN b.category IS NULL THEN 'not_set'
                  WHEN b.category = 'cancelled' THEN 'cancelled'
                  WHEN NOT b.whole_month THEN 'not_whole_month'
                  WHEN b.revenue IS NULL THEN 'no_money'
                  WHEN coalesce(b.days_no_money, 0) > 0 THEN 'money_incomplete'
                  WHEN p.set_id IS NULL THEN 'no_threshold' END AS reason
        FROM base b LEFT JOIN pick p ON p.person_id = b.person_id),
    graded AS (
      SELECT j.*, CASE WHEN j.reason IS NULL THEN
                    CASE WHEN j.revenue >= j.a_from THEN 'A' WHEN j.revenue >= j.b_from THEN 'B' ELSE 'C' END END AS tier
        FROM judged j)
    INSERT INTO driver_tier_month AS t
      (person_id, month, category, subcategory, fleet_id, revenue, days_driven, days_no_money, tier, absent_reason,
       threshold_set_id, a_from, b_from, status, computed_at, finalised_at)
    SELECT g.person_id, $1::date, g.category, g.subcategory, g.fleet_id, round(g.revenue::numeric, 2),
           g.days_driven, g.days_no_money, g.tier, g.reason,
           CASE WHEN g.reason IS NULL THEN g.set_id END,
           CASE WHEN g.reason IS NULL THEN g.a_from END, CASE WHEN g.reason IS NULL THEN g.b_from END,
           CASE WHEN g.tier IS NOT NULL AND $2 THEN 'final' ELSE 'provisional' END, now(),
           CASE WHEN g.tier IS NOT NULL AND $2 THEN now() END
      FROM graded g
    ON CONFLICT (person_id, month) DO UPDATE SET
      category = EXCLUDED.category, subcategory = EXCLUDED.subcategory, fleet_id = EXCLUDED.fleet_id,
      revenue = EXCLUDED.revenue, days_driven = EXCLUDED.days_driven, days_no_money = EXCLUDED.days_no_money,
      tier = EXCLUDED.tier, absent_reason = EXCLUDED.absent_reason, threshold_set_id = EXCLUDED.threshold_set_id,
      a_from = EXCLUDED.a_from, b_from = EXCLUDED.b_from, status = EXCLUDED.status,
      computed_at = EXCLUDED.computed_at, finalised_at = EXCLUDED.finalised_at
     WHERE t.status <> 'final'
    RETURNING person_id, tier, status`, [m, final]);
  return { month: m, status: final ? 'final' : 'provisional', rows };
}

/** The daily pass: last month, and every earlier month still holding a
    provisional row (a person not yet judged — see the header), back to
    REJUDGE_MONTHS. Each month is one statement of about a second on
    production (2026-12-17); unbounded, the pass would grow by one every
    month for ever (the review). */
export async function tierPass(q, { today = dubaiToday() } = {}) {
  const last = lastMonthOf(today);
  const older = (await q(`SELECT DISTINCT to_char(month, 'YYYY-MM-DD') AS m FROM driver_tier_month
                           WHERE status = 'provisional' AND month < $1::date AND month >= $2::date ORDER BY 1`,
  [last, addMonths(last, -REJUDGE_MONTHS)])).map((r) => r.m);
  const out = [];
  for (const m of [...older, last]) out.push(await computeTiers(q, { today, month: m }));
  return out;
}
