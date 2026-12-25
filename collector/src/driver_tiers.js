/* DRIVER TIERS A / B / C — last month's money in against the admin's thresholds.
   ─────────────────────────────────────────────────────────────────────────
   docs/DRIVER-CATEGORY-PLAN.md §1–2, phase 2; FIX-STATUS TIER;
   sql/schema_v134.sql. The operator, 2026-12-17: "Tier A, Tier B, Tier C,
   based on revenue earned last month as set by admin", "There should be
   several thresholds", "Final on 5th".

   ── THE FIGURE: MONEY IN AFTER EACH PLATFORM'S COMMISSION ─────────────
   The operator, 2026-12-18, on whether Bolt and Yango should count after
   their commission in the tier calculation: "yes it should" (FIX-STATUS
   TIERNET). The base starts from driver_day.money summed over the month
   across every account the person RECORD holds (driver_platform_id) — the
   money the leaderboard and the public API show — and kept on the row as
   money_gross. In it Uber is its statement's net (after Uber's fee), the
   hotel its fares, and Bolt and Yango their trip PRICES before the platform
   kept anything (CAL-K5: November 2026, Bolt 29,315.70 + Yango 7,373.00 of
   1,253,287.96). From that, per Bolt or Yango booking whose price is in the
   money (a priced booking on a day the platform filed no statement — the
   term driver_day's money CTE takes, src/rollup.js):

     Bolt   where Bolt sent the order (bolt_fi_order, matched on fleet +
            trip_external_id, not superseded): the price less Bolt's own
            net_earnings. Bolt's net is ride price + cancellation fee −
            commission (raw, exact on 3,880 of 3,899 orders; the 19 others
            Bolt adjusted — a refund, a flat 11.50 no-show credit) and it leaves
            out the AED 5 booking fee the portal price carries — the rider's
            fee, booked back to Bolt: Egari's November fleet balance
            (platform_balance_day) books commissions 897.462 cash + 1,553.003
            in-app and booking fees 710.00, the orders' own sums to the fil.
            ride_price − commission was NOT used: on a fee-only order
            (ride_price 0) it gives −4.10 where Bolt paid 11.51.
            A tipped order's trip price is ride + booking fee − TIP (all
            64 tipped orders held, the review of TIERNET), so price − net
            there is commission + booking fee − tip: bolt_off is what came
            off, not exactly what Bolt kept (November 2026: 7 orders, AED
            82). The figure after is Bolt's own net either way.
     Yango  where Yango's payment ledger carries the booking's fee
            (ledger_entry, raw.order_id = the trip's external_id, the groups
            YANGO_FEE_GROUPS — its ride fee and the 5% VAT on it): the fee.
            The summary's price_platform_commission stopped with the week of
            5 Oct 2026 (CAL-M2), but it was built from these same ledger rows
            (src/yango_rebuild.js: fees agreed on 102 of 112 driver-weeks) and
            the ledger still arrives: November, 103 of 103 completed Yango
            bookings carry their fee (with 3 priced cancellations, AED
            1,628.41 on 7,373.00, 22.1%). The
            mandatory fee is not in it: the rider pays it in cash on top of
            the fare and Yango takes the same amount back (+5 / −5 per cash
            order, outside the trip price).
     else   the price × the share the platform kept, over the same month, of
            the price of every booking (all fleets, all people) it DID send an
            order for — measured, never assumed. Per month, because Bolt's
            moved: it kept 25.8–28.4% of the trip price Jul–Sep 2025 and
            30.3–32.6% every month since (commission 20% → 25% of the ride
            price). Ecosine has no Bolt order feed (BFO7), so its Bolt is
            valued at Egari's share — November 30.34% on 144 bookings, where
            Ecosine's own fleet balance books 30.94% (commissions 4,429.06 +
            booking fees 1,420.00 on 18,906.00 of trips): 1.9% of the take
            under, not over. A month with no order at all for a platform has
            no share: a person with money on that platform's order-less
            bookings gets no tier, reason commission_unmeasured.

   bolt_off and yango_off are what came off, revenue = money_gross − both,
   and commission_basis the month's measured shares, so the Tiers tab says
   what was taken off at what share — frozen with the row once it is final.
   The hotel stays at its fares: it is the fleet's own channel. NOTE, for the
   operator: its bookings carry raw.platformFees (20% on 183 of November's
   1,188, AED 5,269.60; price − platformFees = raw.netEarnings on every one)
   — not taken off here, because the decision was about Bolt and Yango; the
   Tiers tab says so.

   The commission is put on the SAME driver_day row as the money it comes
   off. driver_day lands a person-day's money on ONE of his accounts, the
   busiest that day (src/rollup.js owner), not on the account the Bolt trip
   was on; the own CTE below picks that account the same way, so a person
   record holds the commission exactly when it holds the money — also for a
   human split across two records (refreshPersons' needs_merge), where
   taking it off the trip's account would charge one record for the other's
   money. test/tier_net_commission.test.mjs builds driver_day with the real
   refreshDriverDays and holds the two to each other.

   Record and register can still differ for a human split across two records
   that each carry money: each record is tiered on its own half until the
   merge. The month is over, so the running week's statement spread over
   days still ahead (COVERAGE, 2026-12-16) cannot be in it.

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
  not_whole_month: 'not in a tiered category for the whole month \u2014 no tier before their first full month',
  no_threshold: 'no threshold set covers their category yet',
  no_money: 'no money on file for the month',
  money_incomplete: 'they drove on days with no money on file yet, so the month\u2019s figure is not complete',
  commission_unmeasured: 'part of their money is on Bolt or Yango bookings the platform gave no commission figure for (no Bolt order, no fee in Yango\u2019s payment ledger), and it gave none for any priced booking that month to measure its share on, so their money after commission is not known',
});
/* The platforms whose trip prices are in driver_day.money BEFORE the
   platform's commission, and so come off in the tier base (header). */
export const COMMISSION_PLATFORMS = Object.freeze(['bolt', 'yango']);
/* Yango's payment-ledger groups that are its commission: the 'commission'
   head of src/sources/yango.js LEDGER_GROUPS — the groups the weekly
   summary's price_platform_commission was the sum of (src/yango_rebuild.js
   ledgerCommission). Written out rather than imported: that module brings
   the collector's HTTP client and pool into the API process.
   test/tier_net_commission.test.mjs asserts the two lists agree. */
export const YANGO_FEE_GROUPS = Object.freeze(['platform_fees', 'partner_fees']);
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

/* THE COMMISSION, as CTEs of the month statement (they read mm: m0, m1).
   See the header for every rule and the measurements behind it.
     jb    the month's bookings, as driver_day reads them (trip_norm is_booking,
           an account id, the Dubai day), with the person's stored key — the
           same fold the money is matched on (src/rollup.js jobs)
     jc    the same rows, of the two platforms that take a commission. Its own
           read, not a filter over jb: jb is named by two CTEs, so Postgres
           built it whole first, 225,046 bookings of a year of which 10,925
           are Bolt's or Yango's, and the whole statement took 1.5 s where
           this takes 0.2 (a database at production's size, 2026-12-25). The
           Income Statement and the drivers' and cars' Net Revenue read it
           four times a page. A statement that does not name `own` or `cmo`
           now never builds jb (test/reads_at_size.test.mjs)
           (MATERIALIZED, because only `own` names it now: folded into `own`
           the tier pass went from 0.4 to 1.5 s)
     filed the person-days one of the two platforms filed a statement for. Read
           once and matched as a set: asked for each booking, it looked at 133
           statement rows of that day 10,925 times (0.75 s of the year)
     yf    Yango's fee per order from its payment ledger, a window around the
           month (a fee is booked at the ride's end, which can be the next day)
     cpt   each Bolt or Yango booking whose price is in the money — priced
           (has_fare), on a day the platform filed no statement for the person
           (the statement would be the money then, src/rollup.js stmt_pf) — and
           what reached the driver where the platform sent the booking's order
     kept  per platform, the share it kept of the price of the month's
           bookings it sent an order for (all fleets, all people); NULL when
           none had a price, never a default
     own   the account each person-day's money lands on: src/rollup.js owner,
           the busiest account that day, ties to the lowest id
     cmo   what came off, per (that account, day) — the driver_day row */
const COMMISSION_IN = COMMISSION_PLATFORMS.map((x) => `'${x}'`).join(', ');
const BOOKED = (more = '') => `
      SELECT n.platform, n.fleet_id, n.external_id, n.driver_ext_id, n.price, n.has_fare, n.local_day AS day,
             coalesce(nullif(tk.person_key, ''), tk.driver_ext_id) AS person
        FROM trip_norm n JOIN trip tk ON tk.platform = n.platform AND tk.external_id = n.external_id, mm
       WHERE n.is_booking AND coalesce(btrim(n.driver_ext_id), '') <> ''${more}
         AND n.requested_at >= (mm.m0::timestamp AT TIME ZONE 'Asia/Dubai')
         AND n.requested_at < ((mm.m1 + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`;
export const COMMISSION_CTES = `
    jb AS MATERIALIZED (${BOOKED()}),
    jc AS (${BOOKED(`
         AND n.platform IN (${COMMISSION_IN})`)}),
    filed AS MATERIALIZED (
      SELECT DISTINCT s.platform, s.day, coalesce(nullif(s.person_key, ''), s.driver_ext_id) AS person
        FROM driver_statement_day s, mm
       WHERE s.platform IN (${COMMISSION_IN}) AND s.day BETWEEN mm.m0 AND mm.m1
         AND s.source <> 'ledger' AND s.root_priced IS NOT FALSE),
    yf AS (
      SELECT l.raw->>'order_id' AS order_id, sum(l.amount) AS fee
        FROM ledger_entry l, mm
       WHERE l.platform = 'yango' AND l.raw->>'group_id' IN (${YANGO_FEE_GROUPS.map((g) => `'${g}'`).join(', ')})
         AND l.raw->>'order_id' IS NOT NULL
         AND l.event_at >= ((mm.m0 - 7)::timestamp AT TIME ZONE 'Asia/Dubai')
         AND l.event_at < ((mm.m1 + 32)::timestamp AT TIME ZONE 'Asia/Dubai')
       GROUP BY 1),
    cpt AS (
      SELECT j.person, j.day, j.platform, j.price, j.external_id, j.fleet_id,
             CASE j.platform WHEN 'bolt' THEN bo.net_earnings WHEN 'yango' THEN j.price + yf.fee END AS after
        FROM jc j
        LEFT JOIN LATERAL (
          SELECT o.net_earnings FROM bolt_fi_order o
           WHERE j.platform = 'bolt' AND o.fleet_id = j.fleet_id AND o.trip_external_id = j.external_id
             AND o.disposition <> 'superseded' AND o.net_earnings IS NOT NULL
           ORDER BY o.first_seen DESC LIMIT 1) bo ON TRUE
        LEFT JOIN yf ON j.platform = 'yango' AND yf.order_id = j.external_id
       WHERE j.has_fare
         AND NOT EXISTS (SELECT 1 FROM filed s WHERE s.platform = j.platform AND s.day = j.day AND s.person = j.person)),
    kept AS (
      SELECT p.platform, count(c.after)::int AS n, sum(c.price) FILTER (WHERE c.after IS NOT NULL) AS price,
             1 - sum(c.after) FILTER (WHERE c.after IS NOT NULL)
                 / nullif(sum(c.price) FILTER (WHERE c.after IS NOT NULL), 0) AS kept
        FROM unnest(ARRAY[${COMMISSION_PLATFORMS.map((x) => `'${x}'`).join(', ')}]::text[]) p(platform)
        LEFT JOIN cpt c ON c.platform = p.platform AND c.price > 0
       GROUP BY p.platform),
    own AS (
      SELECT DISTINCT ON (person, day) person, day, driver_ext_id
        FROM jb WHERE (person, day) IN (SELECT person, day FROM cpt)
       GROUP BY person, day, driver_ext_id
       ORDER BY person, day, count(*) DESC, driver_ext_id),
    cmo AS (
      SELECT o.driver_ext_id, c.day,
             sum(coalesce(c.price - c.after, c.price * k.kept)) FILTER (WHERE c.platform = 'bolt') AS bolt_off,
             sum(coalesce(c.price - c.after, c.price * k.kept)) FILTER (WHERE c.platform = 'yango') AS yango_off,
             bool_or(c.after IS NULL AND k.kept IS NULL AND c.price <> 0) AS unmeasured
        FROM cpt c JOIN kept k ON k.platform = c.platform
        JOIN own o ON o.person = c.person AND o.day = c.day
       GROUP BY 1, 2)`;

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
    ${COMMISSION_CTES},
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
      SELECT a.person_id, dd.day, sum(dd.completed) AS c, sum(dd.money) AS money, bool_or(dd.money IS NOT NULL) AS has_money,
             sum(cm.bolt_off) AS bolt_off, sum(cm.yango_off) AS yango_off, bool_or(cm.unmeasured) AS unmeasured
        FROM acct a JOIN driver_day dd ON dd.driver_ext_id = a.external_id AND ${SAME_PLATFORM('dd', 'a')}
        /* The commission on the row its money landed on (header). */
        LEFT JOIN cmo cm ON cm.driver_ext_id = dd.driver_ext_id AND cm.day = dd.day, mm
       WHERE dd.day BETWEEN mm.m0 AND mm.m1
       GROUP BY 1, 2),
    mon AS (
      SELECT person_id, sum(money) AS revenue, sum(bolt_off) AS bolt_off, sum(yango_off) AS yango_off,
             coalesce(bool_or(unmeasured), false) AS unmeasured,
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
             mon.revenue, mon.bolt_off, mon.yango_off, coalesce(mon.unmeasured, false) AS unmeasured,
             mon.revenue - coalesce(mon.bolt_off, 0) - coalesce(mon.yango_off, 0) AS net,
             mon.days_driven, mon.days_no_money,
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
                  WHEN b.unmeasured THEN 'commission_unmeasured'
                  WHEN p.set_id IS NULL THEN 'no_threshold' END AS reason
        FROM base b LEFT JOIN pick p ON p.person_id = b.person_id),
    graded AS (
      SELECT j.*, CASE WHEN j.reason IS NULL THEN
                    CASE WHEN j.net >= j.a_from THEN 'A' WHEN j.net >= j.b_from THEN 'B' ELSE 'C' END END AS tier
        FROM judged j),
    basis AS (
      SELECT jsonb_object_agg(platform, jsonb_build_object('kept', round(kept::numeric, 4), 'bookings', n,
                                                           'price', round(price::numeric, 2))) AS b
        FROM kept)
    INSERT INTO driver_tier_month AS t
      (person_id, month, category, subcategory, fleet_id, revenue, money_gross, bolt_off, yango_off, commission_basis,
       days_driven, days_no_money, tier, absent_reason,
       threshold_set_id, a_from, b_from, status, computed_at, finalised_at)
    SELECT g.person_id, $1::date, g.category, g.subcategory, g.fleet_id,
           /* NULL, not the gross, where the commission could not be measured. */
           CASE WHEN NOT g.unmeasured THEN round(g.net::numeric, 2) END,
           round(g.revenue::numeric, 2), round(g.bolt_off::numeric, 2), round(g.yango_off::numeric, 2), basis.b,
           g.days_driven, g.days_no_money, g.tier, g.reason,
           CASE WHEN g.reason IS NULL THEN g.set_id END,
           CASE WHEN g.reason IS NULL THEN g.a_from END, CASE WHEN g.reason IS NULL THEN g.b_from END,
           CASE WHEN g.tier IS NOT NULL AND $2 THEN 'final' ELSE 'provisional' END, now(),
           CASE WHEN g.tier IS NOT NULL AND $2 THEN now() END
      FROM graded g, basis
    ON CONFLICT (person_id, month) DO UPDATE SET
      category = EXCLUDED.category, subcategory = EXCLUDED.subcategory, fleet_id = EXCLUDED.fleet_id,
      revenue = EXCLUDED.revenue, money_gross = EXCLUDED.money_gross, bolt_off = EXCLUDED.bolt_off,
      yango_off = EXCLUDED.yango_off, commission_basis = EXCLUDED.commission_basis,
      days_driven = EXCLUDED.days_driven, days_no_money = EXCLUDED.days_no_money,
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
