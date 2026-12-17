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
   (measured 2026-12-17), so a person's fleet is the fleet his accounts' most
   recent driver_day says, and failing that his platform accounts'. A person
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

const LIST_SQL = `
  WITH t AS (SELECT $1::date AS today), ${CURRENT_CTE},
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
      FROM acct a JOIN driver_day dd ON dd.driver_ext_id = a.external_id CROSS JOIN t
     GROUP BY a.person_id),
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
      JOIN driver_day dd ON dd.driver_ext_id = a.external_id CROSS JOIN t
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
      FROM canc k LEFT JOIN driver_ledger l ON l.person_id = k.person_id AND l.entry_source <> 'verification'
     GROUP BY k.person_id)
  SELECT d.id AS person_id, d.full_name AS name,
         coalesce(act.fleet_id, stfleet.fleet_id) AS fleet_id,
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
         owes.amount AS owes_amount, owes.n AS owes_rows
    FROM driver d CROSS JOIN t
    LEFT JOIN cur ON cur.person_id = d.id
    LEFT JOIN nxt ON nxt.person_id = d.id
    LEFT JOIN plat ON plat.person_id = d.id
    LEFT JOIN act ON act.person_id = d.id
    LEFT JOIN stfleet ON stfleet.person_id = d.id
    LEFT JOIN hr ON hr.person_id = d.id
    LEFT JOIN canc ON canc.person_id = d.id
    LEFT JOIN after ON after.person_id = d.id
    LEFT JOIN live ON live.person_id = d.id
    LEFT JOIN car ON car.person_id = d.id
    LEFT JOIN owes ON owes.person_id = d.id
   ORDER BY lower(coalesce(d.full_name, '')), d.id`;

const num = (v) => (v == null ? null : Number(v));

/** One SQL row → the row the page reads, flags gathered under `flags`. */
export function shapeRow(r) {
  const cancelled = r.has_cancellation === true;
  const liveAccounts = Array.isArray(r.live_accounts) && r.live_accounts.length ? r.live_accounts : null;
  const daysTo91 = num(r.days_to_91);
  const owes = !cancelled ? null
    : Number(r.owes_rows) > 0
      ? { state: Number(r.owes_amount) > 0 ? 'owes' : Number(r.owes_amount) < 0 ? 'credit' : 'settled',
          amount: Number(r.owes_amount), entries: Number(r.owes_rows) }
      : { state: 'nothing_recorded', amount: null, entries: 0,
          reason: 'No advance or deduction has been recorded on his driver account, so what he owes is not known — not nought.' };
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
  return { by: String(fm.user?.email || fm.user?.name || fm.user?.id || '').toLowerCase() || null };
}

const RULES = Object.freeze({
  categories: CATEGORIES, subcategories: SUBCATEGORIES, cancel_reasons: CANCEL_REASONS,
  new_days: NEW_DAYS, nearing_days: NEARING_DAYS, not_set_days: NOT_SET_DAYS,
});

export function driverCategoryRoutes(app, { q, wrap }) {
  app.get('/api/driver-category', wrap(async (req, res) => {
    const today = dubaiToday();
    const rows = (await q(LIST_SQL, [today])).map(shapeRow);
    res.json({
      today, rules: RULES, rows,
      notes: {
        owes: 'Advances and deductions outstanding on the driver account. Cash he may still be holding is not in it — that is the Cash page.',
        still_live: 'An Uber, Bolt or Yango account still active, or a car on one of his accounts after his last working day. The hotel channel reports no account state, so it is not judged.',
        fleet: 'A person\'s fleet is the one his most recent day of work says.',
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
    res.json({
      person_id: id, name: p.full_name || null, today,
      current: out.find((r) => r.is_current) || null,
      next: out.find((r) => r.is_next) || null,
      new_since: cur?.new_since || null, day91: cur?.day91 || null,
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
    res.json({ ok: true, written: written.length, unchanged: personIds.filter((id) => !wrote.has(id)),
      shadowed, will_move: willMove, change: { ...row, set_by: who.by } });
  }));
}
