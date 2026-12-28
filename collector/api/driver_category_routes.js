/* DRIVER CATEGORY — the list with its flags, one person's history, and the set.
   ─────────────────────────────────────────────────────────────────────────
   docs/DRIVER-CATEGORY-PLAN.md §3, phase 1; FIX-STATUS DCT. The rules and the
   "category on a date" SQL are src/driver_category.js, shared with the
   collector's daily 90-day move.

   ── WHO IS ON THE LIST ─────────────────────────────────────────────────
   Every person record (driver), all 323 of them on 2026-12-17: few enough to
   send whole, and HR must be able to categorise somebody who last drove in
   March. The page narrows by default to the people anyone would act on (a
   booking in the last 180 days, or a category on file) and can show everyone.

   ── THE FLEET IS READ FROM THE DAYS, NOT THE PERSON ROW ─────────────────
   driver.fleet_id is NULL on every one of the 323 rows on production
   (measured 2026-12-17), so a person's fleet is the one HR set for the day
   (driver_fleet, sql/schema_v181.sql, 2026-12-28; the Contracts page reads the
   same), then the fleet his accounts' most recent driver_day says, and failing
   that his platform accounts'. A person
   with neither has no fleet and the page says so; a one-fleet reader never
   receives him (the gate filters rows by fleet_id), because nothing shows he
   is theirs.

   ── THE FLAGS, AND WHAT EACH ONE CANNOT SEE ─────────────────────────────
   1. drove_after — a cancellation on record (current, or dated ahead) and a
      completed booking on any of his accounts after his last working day.
   2. still_live — the same cancellation and an Uber, Bolt or Yango account
      still 'active' in driver_platform_state AS OF THAT PLATFORM'S LATEST
      ROSTER READ, or a car on one of his accounts (vehicle_driver_day) after
      his last working day. The table is only ever upserted: a driver who
      leaves a roster keeps his last row for ever, and on 2026-12-17 eleven
      Uber rows read 'active' last seen as long ago as 1 October (the
      review). So a row counts only if it was seen within two days of the
      newest row of its platform — Bolt and Yango rewrite every row each pass,
      Uber's roster pass touches only who is still on it. The hotel channel
      is left out: it reports no account state, and every one of its 193
      accounts reads 'active' (measured 2026-12-17).
   3. owes — for a cancellation: advances and deductions outstanding on his
      driver account (driver_ledger, as /api/ledger/exposure sums them).
      NOTHING RECORDED IS NOT A BALANCE OF NOUGHT: a person with no advance or
      deduction rows answers state 'nothing_recorded', never 0. The ledger
      was empty on production on 2026-12-17, so every cancellation answers
      that today — truly. Cash he may still hold is NOT in this figure (its
      position is the Cash page's, built from the accountant's stated figure
      plus collections), and the page says so beside the flag.
   4. not_set — no category today and a completed booking in the last
      NOT_SET_DAYS days.
   5. nearing_90 — Company · New Driver whose day 91 (new_since + 90) is
      within NEARING_DAYS, or already past if the job has not yet run.

   ── WHO MAY SET ────────────────────────────────────────────────────────
   A SIGNED-IN person holding drivers.categorise (the HR officer, the
   Operations manager, the Owner). Never a visitor, even while sign-in is
   optional on production: every row records who set it, and a typed name is
   not a who — the same rule as the watch lists (api/lowperf_routes.js
   editorOf). This departs from the plan's "open-mode caveat" on purpose. */
import {
  CATEGORIES, SUBCATEGORIES, CANCEL_REASONS, NEW_DAYS, NEARING_DAYS, NOT_SET_DAYS,
  CURRENT_CTE, validateChange, dubaiToday,
} from '../src/driver_category.js';
import {
  TIERS, REASON_TEXT, SETS_IN_FORCE_SQL, computeTiers, lastMonthOf, monthStart, finalFrom, parseMonth, addMonths,
  REJUDGE_MONTHS, SAME_PLATFORM,
} from '../src/driver_tiers.js';
import { personNames } from './person_names.js';
import { signedInActor } from './access/actor.js';
import { companyRecords } from './company_records.js';

/* LAST MONTH'S TIER, for the list, the history and every badge: the computed
   row and the latest override (FIX-STATUS TIER). An override with no tier
   clears an earlier one. */
const TIER_CTE = `
  tm AS (SELECT * FROM driver_tier_month WHERE month = $2::date),
  ov AS (
    SELECT DISTINCT ON (person_id) person_id, tier, reason, set_by, set_at
      FROM driver_tier_override WHERE month = $2::date
     ORDER BY person_id, set_at DESC, id DESC)`;
const TIER_COLS = `
  tm.month IS NOT NULL AS tier_known, tm.tier AS tier_computed, tm.status AS tier_status,
  tm.absent_reason AS tier_reason, ov.tier AS ov_tier, ov.reason AS ov_reason, ov.set_by AS ov_by,
  (ov.person_id IS NOT NULL) AS ov_any`;
/* THE MONTH'S COMMISSION BASIS, for the sentence under the month's tiers
   (FIX-STATUS TIERNET). Every row of one computation carries the same
   measured shares; a final row keeps the ones it was judged on, so a month
   whose undecided rows were judged again later can hold two. The basis said
   is the one the TIERED rows carry (that is what a tier was given on), else
   the latest computation's. Shares and booking counts only: the price total
   behind a share is one fleet's money (Bolt sends orders for Egari alone),
   so it stays in the table. EARN in the access manifest, as the figure it
   explains. Null for a month worked out before the base was netted (no row
   carries one). */
export function commissionBasis(rows) {
  const pick = rows.filter((r) => r.commission_basis && r.tier_computed).at(0)
    || [...rows].filter((r) => r.commission_basis)
      .sort((a, b) => new Date(b.computed_at) - new Date(a.computed_at)).at(0);
  const b = pick?.commission_basis;
  if (!b) return null;
  const one = (x) => (x ? { kept: x.kept == null ? null : Number(x.kept), bookings: Number(x.bookings) || 0 } : null);
  return { bolt: one(b.bolt), yango: one(b.yango) };
}

/** The tier object a row carries: null when last month has not been worked out. */
export function tierOf(r, month) {
  if (!r.tier_known) return null;
  const overridden = r.ov_any === true && r.ov_tier != null;
  return {
    month: String(month).slice(0, 7),
    tier: overridden ? r.ov_tier : (r.tier_computed || null),
    computed: r.tier_computed || null,
    status: r.tier_status,
    final_from: finalFrom(month),
    reason: r.tier_computed ? null : r.tier_reason,
    reason_text: r.tier_computed ? null : (REASON_TEXT[r.tier_reason] || r.tier_reason),
    overridden,
    override_reason: overridden ? r.ov_reason : null,
    override_by: overridden ? r.ov_by : null,
  };
}

const LIST_SQL = `
  WITH t AS (SELECT $1::date AS today), ${CURRENT_CTE}, ${TIER_CTE},
  acct AS (
    SELECT driver_id AS person_id, platform, external_id
      FROM driver_platform_id WHERE detached_at IS NULL),
  plat AS (
    SELECT person_id, array_agg(DISTINCT platform ORDER BY platform) AS platforms FROM acct GROUP BY person_id),
  act AS (
    SELECT a.person_id,
           max(dd.day) FILTER (WHERE dd.completed > 0 AND dd.day <= t.today) AS last_trip,
           coalesce(sum(dd.completed) FILTER (WHERE dd.day > t.today - ${NOT_SET_DAYS} AND dd.day <= t.today), 0)::int AS trips_recent,
           (array_agg(dd.fleet_id ORDER BY dd.day DESC) FILTER (WHERE dd.fleet_id IS NOT NULL AND dd.day <= t.today))[1] AS fleet_id
      FROM acct a JOIN driver_day dd ON dd.driver_ext_id = a.external_id AND ${SAME_PLATFORM('dd', 'a')} CROSS JOIN t
     GROUP BY a.person_id),
  setfleet AS (
    SELECT DISTINCT ON (f.person_id) f.person_id, f.fleet_id
      FROM driver_fleet f CROSS JOIN t WHERE f.undone_at IS NULL AND f.from_day <= t.today
     ORDER BY f.person_id, f.from_day DESC, f.id DESC),
  stfleet AS (
    SELECT DISTINCT ON (a.person_id) a.person_id, s.fleet_id
      FROM acct a JOIN driver_platform_state s ON s.platform = a.platform AND s.driver_ext_id = a.external_id
     WHERE s.fleet_id IS NOT NULL
     ORDER BY a.person_id, s.observed_at DESC NULLS LAST),
  hr AS (
    SELECT a.person_id, array_agg(DISTINCT h.employee_id ORDER BY h.employee_id) AS ids
      FROM acct a JOIN hr_employee_account h ON h.platform = a.platform AND h.ext_id = a.external_id
     GROUP BY a.person_id),
  after AS (
    SELECT k.person_id, count(DISTINCT dd.day)::int AS days, sum(dd.completed)::int AS trips,
           to_char(min(dd.day), 'YYYY-MM-DD') AS first_day, to_char(max(dd.day), 'YYYY-MM-DD') AS last_day
      FROM canc k JOIN acct a ON a.person_id = k.person_id
      JOIN driver_day dd ON dd.driver_ext_id = a.external_id AND ${SAME_PLATFORM('dd', 'a')} CROSS JOIN t
     WHERE dd.day > k.last_working_day AND dd.day <= t.today AND dd.completed > 0
     GROUP BY k.person_id),
  latest AS (
    SELECT platform, max(observed_at) AS at FROM driver_platform_state
     WHERE platform IN ('uber', 'bolt', 'yango') GROUP BY platform),
  live AS (
    SELECT k.person_id,
           jsonb_agg(jsonb_build_object('platform', s.platform, 'state', s.state,
             'seen', to_char(s.observed_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD')) ORDER BY s.platform) AS accounts
      FROM canc k JOIN acct a ON a.person_id = k.person_id
      JOIN driver_platform_state s ON s.platform = a.platform AND s.driver_ext_id = a.external_id
      JOIN latest lt ON lt.platform = s.platform
     WHERE s.state = 'active' AND s.observed_at > lt.at - interval '2 days'
     GROUP BY k.person_id),
  car AS (
    SELECT DISTINCT ON (k.person_id) k.person_id, v.plate, to_char(v.day, 'YYYY-MM-DD') AS day
      FROM canc k JOIN acct a ON a.person_id = k.person_id
      JOIN vehicle_driver_day v ON v.driver_ext_id = a.external_id AND v.platform = a.platform CROSS JOIN t
     WHERE v.day > k.last_working_day AND v.day <= t.today
     ORDER BY k.person_id, v.day DESC, v.is_primary DESC, v.trips DESC),
  owes AS (
    SELECT k.person_id,
           sum(l.amount) FILTER (WHERE l.book IN ('advance', 'deduction')) AS amount,
           count(l.id) FILTER (WHERE l.book IN ('advance', 'deduction'))::int AS n
      FROM canc k LEFT JOIN driver_ledger_standing l ON l.person_id = k.person_id
     GROUP BY k.person_id)
  SELECT d.id AS person_id, d.full_name AS name,
         coalesce(setfleet.fleet_id, act.fleet_id, stfleet.fleet_id) AS fleet_id,
         coalesce(plat.platforms, '{}') AS platforms, hr.ids AS hr_employee_ids,
         to_char(act.last_trip, 'YYYY-MM-DD') AS last_trip, coalesce(act.trips_recent, 0) AS trips_recent,
         cur.id AS change_id, cur.category, cur.subcategory, to_char(cur.effective_from, 'YYYY-MM-DD') AS since,
         cur.set_by, cur.set_at, cur.source, to_char(cur.last_working_day, 'YYYY-MM-DD') AS last_working_day,
         to_char(cur.cancelled_on, 'YYYY-MM-DD') AS cancelled_on, cur.cancel_reason, cur.note,
         CASE WHEN nxt.id IS NOT NULL THEN jsonb_build_object('category', nxt.category, 'subcategory', nxt.subcategory,
           'effective_from', to_char(nxt.effective_from, 'YYYY-MM-DD'), 'cancel_reason', nxt.cancel_reason,
           'last_working_day', to_char(nxt.last_working_day, 'YYYY-MM-DD')) END AS next,
         to_char(cur.new_since, 'YYYY-MM-DD') AS new_since,
         CASE WHEN cur.new_since IS NOT NULL THEN to_char(cur.new_since + ${NEW_DAYS}, 'YYYY-MM-DD') END AS day91,
         CASE WHEN cur.new_since IS NOT NULL THEN (cur.new_since + ${NEW_DAYS}) - t.today END AS days_to_91,
         (canc.person_id IS NOT NULL) AS has_cancellation,
         to_char(canc.last_working_day, 'YYYY-MM-DD') AS judged_last_day,
         CASE WHEN after.person_id IS NOT NULL THEN jsonb_build_object('days', after.days, 'trips', after.trips,
           'first_day', after.first_day, 'last_day', after.last_day) END AS drove_after,
         live.accounts AS live_accounts,
         CASE WHEN car.person_id IS NOT NULL THEN jsonb_build_object('plate', car.plate, 'day', car.day) END AS live_car,
         owes.amount AS owes_amount, owes.n AS owes_rows, ${TIER_COLS}
    FROM driver d CROSS JOIN t
    LEFT JOIN cur ON cur.person_id = d.id
    LEFT JOIN nxt ON nxt.person_id = d.id
    LEFT JOIN plat ON plat.person_id = d.id
    LEFT JOIN act ON act.person_id = d.id
    LEFT JOIN stfleet ON stfleet.person_id = d.id
    LEFT JOIN setfleet ON setfleet.person_id = d.id
    LEFT JOIN hr ON hr.person_id = d.id
    LEFT JOIN canc ON canc.person_id = d.id
    LEFT JOIN after ON after.person_id = d.id
    LEFT JOIN live ON live.person_id = d.id
    LEFT JOIN car ON car.person_id = d.id
    LEFT JOIN owes ON owes.person_id = d.id
    LEFT JOIN tm ON tm.person_id = d.id
    LEFT JOIN ov ON ov.person_id = d.id
   ORDER BY lower(coalesce(d.full_name, '')), d.id`;

const num = (v) => (v == null ? null : Number(v));
/** The person's one name (api/person_names.js), and the list in its order. */
const named = (rows, names) => rows.map((r) => ({ ...r, name: names.of(r.person_id) || r.name }))
  .sort((a, b) => String(a.name || '').toLowerCase().localeCompare(String(b.name || '').toLowerCase()) || a.person_id - b.person_id);

/** One SQL row → the row the page reads, flags gathered under `flags`. */
export function shapeRow(r, month = null) {
  const cancelled = r.has_cancellation === true;
  const liveAccounts = Array.isArray(r.live_accounts) && r.live_accounts.length ? r.live_accounts : null;
  const daysTo91 = num(r.days_to_91);
  const owes = !cancelled ? null
    : Number(r.owes_rows) > 0
      ? { state: Number(r.owes_amount) > 0 ? 'owes' : Number(r.owes_amount) < 0 ? 'credit' : 'settled',
          amount: Number(r.owes_amount), entries: Number(r.owes_rows) }
      : { state: 'nothing_recorded', amount: null, entries: 0,
          reason: 'No advance or deduction has been recorded on their driver account, so what they owe is not known — not nought.' };
  return {
    person_id: Number(r.person_id),
    name: r.name || null,
    fleet_id: r.fleet_id || null,
    platforms: r.platforms || [],
    hr_employee_ids: r.hr_employee_ids || [],
    last_trip: r.last_trip || null,
    trips_recent: Number(r.trips_recent || 0),
    category: r.category || null,
    subcategory: r.subcategory || null,
    since: r.since || null,
    set_by: r.set_by || null,
    set_at: r.set_at ? new Date(r.set_at).toISOString() : null,
    source: r.source || null,
    last_working_day: r.last_working_day || null,
    cancelled_on: r.cancelled_on || null,
    cancel_reason: r.cancel_reason || null,
    note: r.note || null,
    change_id: r.change_id == null ? null : Number(r.change_id),
    next: r.next || null,
    new_since: r.new_since || null,
    day91: r.day91 || null,
    tier: month ? tierOf(r, month) : null,
    flags: {
      drove_after: cancelled && r.drove_after ? { ...r.drove_after, last_working_day: r.judged_last_day } : null,
      still_live: cancelled && (liveAccounts || r.live_car)
        ? { accounts: liveAccounts || [], car: r.live_car || null, last_working_day: r.judged_last_day } : null,
      owes,
      not_set: !r.category && Number(r.trips_recent || 0) > 0,
      nearing_90: r.day91 && daysTo91 != null && daysTo91 <= NEARING_DAYS
        ? { day91: r.day91, days_left: daysTo91 } : null,
    },
  };
}

/** May this caller set categories? A signed-in person holding
    drivers.categorise; never a visitor, a screen or the system. */
export function categoriserOf(req) {
  const fm = req.fm;
  if (fm?.kind !== 'user') {
    return { status: 401, error: 'signin',
      detail: 'Sign in to set a driver\'s category — every change records who made it. The HR officer, the Operations manager and the Owner set them.' };
  }
  if (!(fm.access?.caps || []).includes('drivers.categorise')) {
    return { status: 403, error: 'not_allowed', detail: 'Only the HR officer, the Operations manager and the Owner set driver categories.' };
  }
  return { by: signedInActor(req) || String(fm.user?.name || fm.user?.id || '').toLowerCase() || null };
}

/** May this caller set tier thresholds or override a tier? A signed-in
    holder of tiers.configure (the Owner, the Access admin). */
export function configurerOf(req) {
  const fm = req.fm;
  if (fm?.kind !== 'user') {
    return { status: 401, error: 'signin', detail: 'Sign in to set tier thresholds or override a tier — every change records who made it.' };
  }
  if (!(fm.access?.caps || []).includes('tiers.configure')) {
    return { status: 403, error: 'not_allowed',
      detail: 'Only the Owner and the Access admin set tier thresholds; only the Owner overrides a tier (the Access admin sees no driver).' };
  }
  return { by: signedInActor(req) || String(fm.user?.name || fm.user?.id || '').toLowerCase() || null };
}

/** A threshold set from a POST body, or { error } in a sentence. */
export function validateSet(body, today = dubaiToday()) {
  const b = body || {};
  const m = parseMonth(b.effective_month);
  if (!m) return { error: 'The month the set applies from is written YYYY-MM.' };
  if (m < '2025-01-01') return { error: 'The month is before 2025.' };
  if (m > addMonths(monthStart(today), 12)) return { error: 'The month is more than a year ahead.' };
  const opt = (v) => (v == null || v === '' || v === 'all' ? null : String(v));
  const fleet = opt(b.fleet_id);
  const category = opt(b.category);
  const sub = opt(b.subcategory);
  if (category != null && !['company', 'investor'].includes(category)) {
    return { error: 'A set is for Company or Investor drivers, or for every tiered driver: a cancelled driver, or one with no category, is never tiered.' };
  }
  if (sub != null && !SUBCATEGORIES.includes(sub)) return { error: `The subcategory must be one of: ${SUBCATEGORIES.join(', ')}.` };
  if (sub != null && category !== 'company') return { error: 'A subcategory needs the Company category.' };
  const note = b.note == null ? null : String(b.note).trim() || null;
  if (note && note.length > 500) return { error: 'The note is longer than 500 characters.' };
  if (b.retire === true) {
    return { set: { effective_month: m, fleet_id: fleet, category, subcategory: sub, a_from: null, b_from: null, retired: true, note } };
  }
  const num = (v) => (v === '' || v == null ? NaN : Number(v));
  const a = num(b.a_from);
  const bb = num(b.b_from);
  if (!Number.isFinite(a) || !Number.isFinite(bb)) return { error: 'Both figures are needed: A from and B from, in AED.' };
  if (bb < 0) return { error: 'B from cannot be below zero.' };
  if (a <= bb) return { error: 'A from must be more than B from.' };
  if (a > 10000000) return { error: 'A from is more than AED 10,000,000.' };
  return { set: { effective_month: m, fleet_id: fleet, category, subcategory: sub,
    a_from: Math.round(a * 100) / 100, b_from: Math.round(bb * 100) / 100, retired: false, note } };
}

const RULES = Object.freeze({
  categories: CATEGORIES, subcategories: SUBCATEGORIES, cancel_reasons: CANCEL_REASONS,
  new_days: NEW_DAYS, nearing_days: NEARING_DAYS, not_set_days: NOT_SET_DAYS,
});

export function driverCategoryRoutes(app, { q, wrap }) {
  app.get('/api/driver-category', wrap(async (req, res) => {
    const today = dubaiToday();
    const last = lastMonthOf(today);
    const company = await companyRecords(q);
    const rows = named((await q(LIST_SQL, [today, last])).map((r) => ({ ...shapeRow(r, last), company_account: company.has(Number(r.person_id)) })), await personNames(q));
    /* WHAT THIS READER SEES HERE, lifts included. The HR officer holds no
       bookings and no cash anywhere else, but sees both on this route (the
       manifest's liftForRoles), and the page cannot work that out from the
       role's levels — it would draw "not shown" over figures it was sent. The
       gate leaves the reader's levels on the request (req.fmLevels); a reader
       the gate did not judge (a visitor while sign-in is optional) sees all. */
    const L = req.fmLevels || null;
    const sees = Object.fromEntries(['BK', 'CASH', 'HR', 'COND', 'VEH'].map((c) => [c, L ? L[c] === 'F' : true]));
    res.json({
      today, rules: RULES, rows, sees,
      notes: {
        owes: 'Advances and deductions outstanding on the driver account. Cash they may still be holding is not in it: see Cash held by drivers.',
        still_live: 'An Uber, Bolt or Yango account still active, or a car on one of their accounts after their last working day. The hotel channel reports no account state, so it is not judged.',
        fleet: 'A person\'s fleet is the one their most recent day of work says.',
      },
    });
  }));

  app.get('/api/driver-category/:person/history', wrap(async (req, res) => {
    const id = Number(String(req.params.person || '').replace(/^p/i, ''));
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'person must be a person number' });
    const today = dubaiToday();
    const [p] = await q(`SELECT id, full_name FROM driver WHERE id = $1`, [id]);
    if (!p) return res.status(404).json({ error: 'no such person', person_id: id });
    const [cur] = await q(`
      WITH t AS (SELECT $2::date AS today), ${CURRENT_CTE}
      SELECT cur.id, to_char(cur.new_since, 'YYYY-MM-DD') AS new_since,
             CASE WHEN cur.new_since IS NOT NULL THEN to_char(cur.new_since + ${NEW_DAYS}, 'YYYY-MM-DD') END AS day91,
             nxt.id AS next_id
        FROM (SELECT $1::bigint AS person_id) me
        LEFT JOIN cur ON cur.person_id = me.person_id
        LEFT JOIN nxt ON nxt.person_id = me.person_id`, [id, today]);
    const rows = await q(`
      SELECT id, category, subcategory, to_char(effective_from, 'YYYY-MM-DD') AS effective_from,
             to_char(last_working_day, 'YYYY-MM-DD') AS last_working_day,
             to_char(cancelled_on, 'YYYY-MM-DD') AS cancelled_on, cancel_reason,
             to_char(new_since, 'YYYY-MM-DD') AS new_since, note, source, set_by, set_at
        FROM driver_category_change WHERE person_id = $1
       ORDER BY set_at DESC, id DESC`, [id]);
    const curId = cur?.id == null ? null : Number(cur.id);
    const nextId = cur?.next_id == null ? null : Number(cur.next_id);
    const out = rows.map((r) => ({ ...r, id: Number(r.id), set_at: new Date(r.set_at).toISOString(),
      is_current: Number(r.id) === curId, is_next: Number(r.id) === nextId }));
    const last = lastMonthOf(today);
    const [tr] = await q(`WITH ${TIER_CTE}
      SELECT ${TIER_COLS} FROM (SELECT $1::bigint AS person_id) me
        LEFT JOIN tm ON tm.person_id = me.person_id
        LEFT JOIN ov ON ov.person_id = me.person_id`, [id, last]);
    res.json({
      person_id: id, name: (await personNames(q)).of(id) || p.full_name || null, today,
      current: out.find((r) => r.is_current) || null,
      next: out.find((r) => r.is_next) || null,
      new_since: cur?.new_since || null, day91: cur?.day91 || null,
      tier: tr ? tierOf(tr, last) : null,
      rows: out, rules: RULES,
    });
  }));

  app.post('/api/driver-category', wrap(async (req, res) => {
    const who = categoriserOf(req);
    if (who.status) return res.status(who.status).json({ error: who.error, detail: who.detail });
    const v = validateChange(req.body, dubaiToday());
    if (v.error) return res.status(400).json({ error: 'invalid', detail: v.error });
    const { personIds, row } = v;
    const known = await q(`SELECT id FROM driver WHERE id = ANY($1::bigint[])`, [personIds]);
    const knownSet = new Set(known.map((r) => Number(r.id)));
    const missing = personIds.filter((id) => !knownSet.has(id));
    if (missing.length) return res.status(404).json({ error: 'no such person', detail: `No person record ${missing.slice(0, 5).map((m) => `p${m}`).join(', ')}.`, missing });
    const today = dubaiToday();
    const was = await q(`WITH t AS (SELECT $2::date AS today), ${CURRENT_CTE}
      SELECT d.id, d.full_name AS name, cur.category, cur.subcategory FROM driver d LEFT JOIN cur ON cur.person_id = d.id WHERE d.id = ANY($1::bigint[]) ORDER BY d.id`, [personIds, today]);
    /* A double click, or the same bulk sent twice, writes nothing the second
       time: a person whose LATEST row already says exactly this is left.
       NEW SINCE, when the form gives none, is each person's own: his current
       start if he is a New Driver today, so a re-save does not restart his 90
       days; otherwise the effective date. */
    const written = await q(`
      WITH t AS (SELECT $11::date AS today), ${CURRENT_CTE},
      latest AS (
        SELECT DISTINCT ON (person_id) * FROM driver_category_change
         WHERE person_id = ANY($1::bigint[])
         ORDER BY person_id, set_at DESC, id DESC),
      want AS (
        SELECT p, CASE WHEN $3 = 'new'
                       THEN coalesce($10::date,
                              (SELECT cur.new_since FROM cur WHERE cur.person_id = p AND cur.subcategory = 'new'),
                              $4::date) END AS ns
          FROM unnest($1::bigint[]) AS p)
      INSERT INTO driver_category_change
        (person_id, category, subcategory, effective_from, last_working_day, cancelled_on, cancel_reason,
         new_since, note, source, set_by)
      SELECT w.p, $2, $3, $4::date, $5::date, $6::date, $7, w.ns, $8, 'manual', $9
        FROM want w
       WHERE NOT EXISTS (
         SELECT 1 FROM latest l WHERE l.person_id = w.p
            AND l.category = $2 AND l.subcategory IS NOT DISTINCT FROM $3 AND l.effective_from = $4::date
            AND l.last_working_day IS NOT DISTINCT FROM $5::date AND l.cancelled_on IS NOT DISTINCT FROM $6::date
            AND l.cancel_reason IS NOT DISTINCT FROM $7 AND l.new_since IS NOT DISTINCT FROM w.ns
            AND l.note IS NOT DISTINCT FROM $8)
      RETURNING id, person_id, to_char(new_since, 'YYYY-MM-DD') AS new_since`,
    [personIds, row.category, row.subcategory, row.effective_from, row.last_working_day, row.cancelled_on,
      row.cancel_reason, row.note, who.by, row.new_since, today]);
    const wrote = new Set(written.map((r) => Number(r.person_id)));
    /* SAVED IS NOT THE SAME AS IN FORCE. A change dated before a later one —
       HR putting a driver back to New "from March" after the 90-day move made
       him Commissioned from June — is kept, but on the timeline it sits behind
       the June row, and today he is still Commissioned. The page must say so,
       or the save looks as if it did nothing and gets made again. */
    const ids = written.map((r) => Number(r.id));
    const shadowed = !ids.length ? [] : (await q(`
      WITH t AS (SELECT $2::date AS today), ${CURRENT_CTE}
      SELECT w.person_id, cur.category, cur.subcategory, to_char(cur.effective_from, 'YYYY-MM-DD') AS since
        FROM driver_category_change w CROSS JOIN t
        JOIN cur ON cur.person_id = w.person_id
       WHERE w.id = ANY($1::bigint[]) AND w.effective_from <= t.today AND cur.id <> w.id`, [ids, today]))
      .map((r) => ({ person_id: Number(r.person_id), current: { category: r.category, subcategory: r.subcategory, since: r.since } }));
    /* A New Driver whose start is already 90 days gone is moved at the next
       daily pass: said now, before it happens, not discovered tomorrow. */
    const addDay = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
    const willMove = written.filter((r) => r.new_since && addDay(r.new_since, NEW_DAYS) <= today)
      .map((r) => ({ person_id: Number(r.person_id), new_since: r.new_since, day91: addDay(r.new_since, NEW_DAYS) }));
    /* One driver by name; of a list, how many and which (audit.js changeNote). */
    const state = (c, s) => [c, s].filter(Boolean).join(', ') || 'no category';
    res.locals.audit = { about: was.length === 1 ? { type: 'driver', id: Number(was[0].id), name: was[0].name } : { type: 'drivers', name: `${was.length} drivers`, ids: was.map((r) => Number(r.id)).slice(0, 50) },
      before: { category: [...new Set(was.map((r) => state(r.category, r.subcategory)))].join('; ') }, after: { category: state(row.category, row.subcategory), from: row.effective_from, ...(row.note ? { note: row.note } : {}) } };
    res.json({ ok: true, written: written.length, unchanged: personIds.filter((id) => !wrote.has(id)),
      shadowed, will_move: willMove, change: { ...row, set_by: who.by } });
  }));

  /* ── TIERS (FIX-STATUS TIER) ──────────────────────────────────────────
     The threshold sets, a month's tiers, and the override. Writes need a
     signed-in holder of tiers.configure (the Owner, the Access admin). */
  const setRow = (r) => ({
    id: Number(r.id), effective_month: String(r.effective_month).slice(0, 7),
    fleet_id: r.fleet_id || null, category: r.category || null, subcategory: r.subcategory || null,
    a_from: r.a_from == null ? null : Number(r.a_from), b_from: r.b_from == null ? null : Number(r.b_from),
    retired: r.retired === true, note: r.note || null, set_by: r.set_by || null,
    set_at: r.set_at ? new Date(r.set_at).toISOString() : null,
  });
  const MONTH_SQL = `to_char(effective_month, 'YYYY-MM-DD') AS effective_month`;

  app.get('/api/driver-category/thresholds', wrap(async (req, res) => {
    const today = dubaiToday();
    const last = lastMonthOf(today);
    const thisMonth = monthStart(today);
    const inForce = async (m) => (await q(`SELECT s.*, ${MONTH_SQL} FROM (${SETS_IN_FORCE_SQL}) s
      ORDER BY ((s.subcategory IS NOT NULL)::int * 4 + (s.category IS NOT NULL)::int * 2 + (s.fleet_id IS NOT NULL)::int), s.fleet_id NULLS FIRST, s.category NULLS FIRST, s.subcategory NULLS FIRST`, [m])).map(setRow);
    const all = (await q(`SELECT *, ${MONTH_SQL} FROM tier_threshold_set ORDER BY set_at DESC, id DESC`)).map(setRow);
    const fleets = (await q(`SELECT id FROM fleet ORDER BY id`).catch(() => [])).map((r) => r.id);
    /* And any month the page is showing (?month=YYYY-MM). */
    const asked = req.query.month ? parseMonth(req.query.month) : null;
    if (req.query.month && !asked) return res.status(400).json({ error: 'month must be YYYY-MM' });
    const months = [...new Set([last, thisMonth, ...(asked ? [asked] : [])])];
    const inForceBy = {};
    for (const m of months) inForceBy[m.slice(0, 7)] = await inForce(m);
    res.json({
      today, last_month: last.slice(0, 7), this_month: thisMonth.slice(0, 7), final_from: finalFrom(last),
      in_force: inForceBy,
      all, fleets, tiers: TIERS,
      rule: 'For each group the latest set effective by the month counts; of those that match a driver, the most '
        + 'specific wins (subcategory, then category, then fleet). A is at least "A from", B at least "B from", '
        + 'otherwise C.',
    });
  }));

  app.post('/api/driver-category/thresholds', wrap(async (req, res) => {
    const who = configurerOf(req);
    if (who.status) return res.status(who.status).json({ error: who.error, detail: who.detail });
    const v = validateSet(req.body, dubaiToday());
    if (v.error) return res.status(400).json({ error: 'invalid', detail: v.error });
    const s0 = v.set;
    if (s0.fleet_id) {
      const [f] = await q(`SELECT id FROM fleet WHERE id = $1`, [s0.fleet_id]).catch(() => [null]);
      if (!f) return res.status(400).json({ error: 'invalid', detail: `No fleet is called ${s0.fleet_id}.` });
    }
    if (s0.retired) {
      const live = await q(`SELECT 1 FROM (${SETS_IN_FORCE_SQL}) s
         WHERE s.fleet_id IS NOT DISTINCT FROM $2 AND s.category IS NOT DISTINCT FROM $3 AND s.subcategory IS NOT DISTINCT FROM $4`,
      [s0.effective_month, s0.fleet_id, s0.category, s0.subcategory]);
      if (!live.length) return res.status(400).json({ error: 'invalid', detail: 'That group has no set of its own in force for that month, so there is nothing to stop.' });
    }
    const [row] = await q(`
      INSERT INTO tier_threshold_set (effective_month, fleet_id, category, subcategory, a_from, b_from, retired, note, set_by)
      VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *, ${MONTH_SQL}`,
    [s0.effective_month, s0.fleet_id, s0.category, s0.subcategory, s0.a_from, s0.b_from, s0.retired, s0.note, who.by]);
    /* Every finished month the set reaches that still has a person not judged
       finally — and last month whatever — is worked out again now, so the
       admin sees the effect at once rather than at the next daily run. */
    const today = dubaiToday();
    const last = lastMonthOf(today);
    const open = (await q(`SELECT DISTINCT to_char(month, 'YYYY-MM-DD') AS m FROM driver_tier_month
                            WHERE status = 'provisional' AND month >= $1::date AND month < $2::date AND month >= $3::date ORDER BY 1`,
    [s0.effective_month, last, addMonths(last, -REJUDGE_MONTHS)])).map((r) => r.m);
    const months = s0.effective_month <= last ? [...open, last] : [];
    const recomputed = [];
    for (const m of months) {
      const r = await computeTiers(q, { today, month: m });
      recomputed.push({ month: m.slice(0, 7), rows: r.rows.length, status: r.status });
    }
    const said = setRow(row);
    res.locals.audit = { about: { type: 'tier limits', name: [said.fleet_id || 'every fleet', said.category, said.subcategory].filter(Boolean).join(', ') },
      after: said.retired ? { state: 'stopped', from: said.effective_month } : { 'A from': said.a_from, 'B from': said.b_from, from: said.effective_month } };
    res.json({ ok: true, set: said, recomputed });
  }));

  app.get('/api/driver-category/tiers', wrap(async (req, res) => {
    const today = dubaiToday();
    const m = req.query.month ? parseMonth(req.query.month) : lastMonthOf(today);
    if (!m) return res.status(400).json({ error: 'month must be YYYY-MM' });
    const rows = await q(`
      WITH ${TIER_CTE.replaceAll('$2', '$1')}
      SELECT d.id AS person_id, d.full_name AS name, tm.category, tm.subcategory, tm.fleet_id,
             tm.revenue::float AS revenue, tm.money_gross::float AS money_gross, tm.bolt_off::float AS bolt_off,
             tm.yango_off::float AS yango_off, tm.commission_basis, tm.days_driven, tm.days_no_money, tm.threshold_set_id,
             tm.a_from::float AS a_from, tm.b_from::float AS b_from, tm.computed_at, ${TIER_COLS}
        FROM driver_tier_month tm JOIN driver d ON d.id = tm.person_id
        LEFT JOIN ov ON ov.person_id = tm.person_id
       WHERE tm.month = $1::date
       ORDER BY lower(coalesce(d.full_name, '')), d.id`, [m]);
    const company = await companyRecords(q);
    const out = named(rows.map((r) => ({
      person_id: Number(r.person_id), name: r.name || null, fleet_id: r.fleet_id || null,
      company_account: company.has(Number(r.person_id)),
      category: r.category || null, subcategory: r.subcategory || null,
      revenue: r.revenue == null ? null : Number(r.revenue),
      /* What the figure was built from (FIX-STATUS TIERNET): driver_day's
         money before commission, and what Bolt and Yango kept of it. */
      money_gross: r.money_gross == null ? null : Number(r.money_gross),
      bolt_off: r.bolt_off == null ? null : Number(r.bolt_off),
      yango_off: r.yango_off == null ? null : Number(r.yango_off),
      days_driven: r.days_driven == null ? null : Number(r.days_driven),
      days_no_money: r.days_no_money == null ? null : Number(r.days_no_money),
      threshold: r.threshold_set_id == null ? null : { id: Number(r.threshold_set_id), a_from: r.a_from, b_from: r.b_from },
      ...tierOf(r, m),
      computed_at: r.computed_at ? new Date(r.computed_at).toISOString() : null,
    })), await personNames(q));
    /* No counts here: a one-fleet reader's rows are narrowed by the gate, and
       counts made over every fleet would sit beside rows that do not add up to
       them (the review of 2026-12-17). The page counts what it was given. */
    const [first] = await q(`SELECT to_char(min(month), 'YYYY-MM') AS m FROM driver_tier_month`);
    const firstMonth = first?.m || null;
    res.json({
      month: m.slice(0, 7), today, final_from: finalFrom(m), worked_out: out.length > 0, first_month: firstMonth,
      rows: out, reasons: REASON_TEXT, commission: commissionBasis(rows),
      not_worked_out: out.length ? null
        : m >= monthStart(today) ? 'A month is tiered only once it is over.'
          : !firstMonth ? 'No month has been worked out yet. The first pass runs at 00:20 or 12:20 Dubai; adding a threshold set works out last month at once.'
            : m.slice(0, 7) < firstMonth ? `Tiers begin with ${firstMonth}: months before it were never worked out.`
              : 'This month has not been worked out yet: the daily pass does last month at 00:20 and 12:20 Dubai.',
    });
  }));

  app.post('/api/driver-category/tier-override', wrap(async (req, res) => {
    const who = configurerOf(req);
    if (who.status) return res.status(who.status).json({ error: who.error, detail: who.detail });
    const b = req.body || {};
    const id = typeof b.person_id === 'number' || /^\d+$/.test(String(b.person_id ?? '')) ? Number(b.person_id) : NaN;
    const m = parseMonth(b.month);
    const tier = b.tier == null || b.tier === '' ? null : String(b.tier).toUpperCase();
    const reason = String(b.reason ?? '').trim();
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'invalid', detail: 'person_id is required.' });
    if (!m) return res.status(400).json({ error: 'invalid', detail: 'month is written YYYY-MM.' });
    if (m >= monthStart(dubaiToday())) return res.status(400).json({ error: 'invalid', detail: 'Only a finished month has a tier to override.' });
    if (tier != null && !TIERS.includes(tier)) return res.status(400).json({ error: 'invalid', detail: 'tier must be A, B or C, or empty to clear an override.' });
    if (!reason) return res.status(400).json({ error: 'invalid', detail: 'An override needs a reason.' });
    if (reason.length > 500) return res.status(400).json({ error: 'invalid', detail: 'The reason is longer than 500 characters.' });
    const [p] = await q(`SELECT id, full_name AS name FROM driver WHERE id = $1`, [id]);
    if (!p) return res.status(404).json({ error: 'no such person', detail: `No person record p${id}.` });
    /* An override is of a month that was worked out: one for a month with no
       row would be shown nowhere (the review of 2026-12-17). */
    const [judged] = await q(`SELECT 1 FROM driver_tier_month WHERE person_id = $1 AND month = $2::date`, [id, m]);
    if (!judged) return res.status(400).json({ error: 'invalid', detail: 'That month has not been worked out for this person, so there is no tier to override.' });
    const TIER_SQL = `WITH ${TIER_CTE}
      SELECT ${TIER_COLS} FROM (SELECT $1::bigint AS person_id) me
        LEFT JOIN tm ON tm.person_id = me.person_id LEFT JOIN ov ON ov.person_id = me.person_id`;
    const [wasTier] = await q(TIER_SQL, [id, m]);
    const [row] = await q(`INSERT INTO driver_tier_override (person_id, month, tier, reason, set_by)
      VALUES ($1, $2::date, $3, $4, $5) RETURNING id`, [id, m, tier, reason, who.by]);
    const [tr] = await q(TIER_SQL, [id, m]);
    const letter = (r) => (r ? tierOf(r, m)?.tier : null) ?? 'none';
    res.locals.audit = { about: { type: 'driver', id, name: p.name }, before: { tier: letter(wasTier), month: m.slice(0, 7) }, after: { tier: letter(tr), month: m.slice(0, 7), why: reason.slice(0, 200) } };
    res.json({ ok: true, id: Number(row.id), person_id: id, month: m.slice(0, 7), tier: tr ? tierOf(tr, m) : null });
  }));
}
