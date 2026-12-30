/* UNAUTHORIZED TRIPS THAT BECOME MONEY: the figures, each computed once.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md section 5A.7, 5A.8 and 5A.10.

   recoveredReceived() is THE figure for "recovered trips": the Income
   Statement, the Money recovered page, the form that records it and the
   driver's pay (Stage 5) all call it, with a person and a window, so none of
   them can hold a second version. It is:
     · money RECEIVED. Never the estimate, never what was agreed;
     · in the month it ARRIVED (received_on), whatever day the trip was;
     · with the full amount and no commission: no platform took part;
     · less every entry undone (its opposite is a row of its own);
     · without the money of a case that a booking now also claims
       (choose_one), until a person has chosen: the same trip is never in the
       figures twice. That money is given beside it, as `held`. */
import { moneyOf } from './public/unbooked_model.js';

const n = (v) => (v == null ? null : Number(v));
export const DUBAI_DAY = (col) => `(${col} AT TIME ZONE 'Asia/Dubai')::date`;

/** Money received for unauthorized trips.
 *  { amount, trips, held, ever } for a person (or everybody), a window of
 *  Dubai days and a fleet. `amount` is null only when nobody has ever recorded
 *  any, which is not the same as nought. */
export async function recoveredReceived(q, { personId = null, from, to, fleet = null }) {
  const [r] = await q(
    `SELECT sum(m.amount) FILTER (WHERE NOT c.choose_one)::numeric(14,2) AS amount,
            sum(m.amount) FILTER (WHERE c.choose_one)::numeric(14,2) AS held,
            count(DISTINCT c.id) FILTER (WHERE NOT c.choose_one)::int AS trips,
            (SELECT count(*) FROM unbooked_money WHERE kind = 'received')::int AS ever
       FROM unbooked_money m JOIN unbooked_case c ON c.id = m.case_id
      WHERE m.kind = 'received' AND m.received_on BETWEEN $1::date AND $2::date
        AND ($3::bigint IS NULL OR c.person_id = $3::bigint) AND ($4::text IS NULL OR c.fleet_id = $4)`,
    [from, to, personId, fleet]);
  return { amount: r.ever ? Number(r.amount || 0) : null, trips: r.trips, held: Number(r.held || 0), ever: r.ever };
}

/** The same, one row a person: Stage 5's pay run and the by-driver table. */
export async function recoveredByPerson(q, { from, to, fleet = null }) {
  return (await q(
    `SELECT c.person_id, sum(m.amount)::numeric(14,2) AS amount, count(DISTINCT c.id)::int AS trips
       FROM unbooked_money m JOIN unbooked_case c ON c.id = m.case_id
      WHERE m.kind = 'received' AND NOT c.choose_one AND m.received_on BETWEEN $1::date AND $2::date
        AND ($3::text IS NULL OR c.fleet_id = $3)
      GROUP BY 1 ORDER BY 1`, [from, to, fleet]))
    .map((r) => ({ person_id: Number(r.person_id), amount: Number(r.amount), trips: r.trips }));
}

/** Agreed and not yet here: money expected, which is NOT revenue. */
export async function recoveredToCome(q, { fleet = null } = {}) {
  const [r] = await q(
    `SELECT count(*) FILTER (WHERE s.still > 0)::int AS trips, sum(s.still)::numeric(14,2) AS still
       FROM (SELECT c.agreed_aed - coalesce((SELECT sum(m.amount) FROM unbooked_money m WHERE m.case_id = c.id), 0) AS still
               FROM unbooked_case c WHERE c.status = 'confirmed' AND NOT c.choose_one AND ($1::text IS NULL OR c.fleet_id = $1)) s`, [fleet]);
  return { still: Number(r.still || 0), trips: r.trips };
}

/* One case as a list row reads it. The driver's name today, from the person
   spine, over the name frozen when the case opened. */
export const CASE_COLS = `c.id, c.plate, c.fleet_id, c.started_at, c.ended_at, c.grade, c.status, c.opened_at, c.reviewed_at, c.reviewed_by,
  c.asked_at, c.asked_by, c.asked_how, c.answered_at, c.answer, c.answer_note, c.blocked, c.decided_at, c.decided_by, c.agreed_aed, c.agreed_way,
  c.refused_why, c.booking_platform, c.booking_id, c.booking_found_at, c.choose_one, c.chosen_at, c.chosen_by, c.est_low, c.est_high, c.est_basis, c.est_bookings,
  c.person_id, coalesce(d.full_name, c.person_name) AS person_name, c.person_how, c.evidence,
  coalesce((SELECT sum(m.amount) FROM unbooked_money m WHERE m.case_id = c.id AND m.kind = 'received'), 0)::numeric(12,2) AS received,
  coalesce((SELECT sum(m.amount) FROM unbooked_money m WHERE m.case_id = c.id AND m.kind = 'written_off'), 0)::numeric(12,2) AS written_off`;
export const CASE_FROM = `unbooked_case c LEFT JOIN driver d ON d.id = c.person_id`;

const days = (from, now) => Math.floor((now - new Date(from).getTime()) / 864e5);
/* What a case waits for, for how long, and whether that is past its limit. */
export function waitOf(r, rules, now = Date.now()) {
  const at = { found: r.opened_at, reviewed: r.reviewed_at || r.opened_at, asked: r.asked_at, answered: r.answered_at }[r.status];
  if (!at) return null;
  const limit = { found: rules.review_days, reviewed: rules.review_days, asked: rules.answer_days }[r.status] ?? rules.decide_days;
  /* An answer has been given: what is left is to agree or close, which is
     counted from the day the case opened. */
  const since = r.status === 'answered' ? r.opened_at : at;
  const d = days(since, now);
  return { since, days: d, limit, late: d >= limit };
}
export function caseRow(r, rules, now = Date.now()) {
  const e = r.evidence || {};
  const m = moneyOf(r.agreed_aed, [{ kind: 'received', amount: r.received }, { kind: 'written_off', amount: r.written_off }]);
  return {
    id: Number(r.id), plate: r.plate, fleet_id: r.fleet_id, started_at: r.started_at, ended_at: r.ended_at,
    grade: r.grade, status: r.status, opened_at: r.opened_at, km: n(e.km), minutes: n(e.minutes),
    from: e.start?.area || null, to: e.end?.area || null, sources: e.sources || [],
    /* What the list decides on, beside where and how far: the booking nearest in
       time on the car, the test that failed, and whether the name is a person's. */
    nearest: e.nearest?.minutes == null ? null : { platform: e.nearest.platform, minutes: n(e.nearest.minutes) }, failed: e.failed || [], person_how: r.person_how,
    driver: r.person_name, driver_id: n(r.person_id), named_by: e.driver?.tier || null, blocked: r.blocked, choose_one: r.choose_one,
    est_low: n(r.est_low), est_high: n(r.est_high), est_basis: r.est_basis, est_bookings: n(r.est_bookings),
    asked_at: r.asked_at, asked_how: r.asked_how, answer: r.answer, refused_why: r.refused_why, decided_at: r.decided_at,
    booking: r.booking_id ? { platform: r.booking_platform, id: r.booking_id, found_at: r.booking_found_at } : null,
    agreed: m.agreed, received: m.received, written_off: m.written_off, still: m.still, wait: waitOf(r, rules, now),
  };
}

/* ── one month, and it adds up ────────────────────────────────────────────
   The month is the month the journeys happened, so every line is about the
   same set. Money that arrived in the month is a different question (a trip in
   December can be paid in January) and is given on its own line, from
   recoveredReceived(). */
const pick = (rows, k) => rows.map((r) => ({ why: r[k], n: r.n }));
export async function monthScore(q, { from, to, fleet = null, rules, now = Date.now() }) {
  const P = [from, to, fleet];
  const IN = (a) => `${DUBAI_DAY(`${a}.started_at`)} BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR ${a}.fleet_id = $3)`;
  const [[c], refused, [w], weakWhy, people, [watch], bySource, unwatched, received] = await Promise.all([
    q(`SELECT count(*)::int AS opened, count(*) FILTER (WHERE c.status = 'explained')::int AS explained,
              count(*) FILTER (WHERE c.status = 'refused')::int AS refused, count(*) FILTER (WHERE c.status = 'confirmed')::int AS confirmed,
              count(*) FILTER (WHERE c.status IN ('found','reviewed','asked','answered'))::int AS open,
              count(*) FILTER (WHERE c.choose_one)::int AS choose_one, count(*) FILTER (WHERE c.grade = 'strong')::int AS strong,
              min(c.opened_at) FILTER (WHERE c.status IN ('found','reviewed','asked','answered')) AS oldest_open,
              sum(c.agreed_aed) FILTER (WHERE NOT c.choose_one)::numeric(14,2) AS agreed, sum(c.agreed_aed) FILTER (WHERE c.choose_one)::numeric(14,2) AS held_agreed,
              sum(c.est_low) FILTER (WHERE c.status = 'confirmed' AND NOT c.choose_one)::numeric(14,2) AS est_low, sum(c.est_high) FILTER (WHERE c.status = 'confirmed' AND NOT c.choose_one)::numeric(14,2) AS est_high,
              count(*) FILTER (WHERE c.status = 'confirmed' AND NOT c.choose_one AND c.est_low IS NULL)::int AS no_est,
              coalesce(sum((SELECT sum(m.amount) FROM unbooked_money m WHERE m.case_id = c.id AND m.kind = 'received')) FILTER (WHERE c.status = 'confirmed' AND NOT c.choose_one), 0)::numeric(14,2) AS received,
              coalesce(sum((SELECT sum(m.amount) FROM unbooked_money m WHERE m.case_id = c.id AND m.kind = 'written_off')) FILTER (WHERE c.status = 'confirmed' AND NOT c.choose_one), 0)::numeric(14,2) AS written_off,
              count(*) FILTER (WHERE c.status = 'confirmed' AND NOT c.choose_one AND (SELECT sum(m.amount) FROM unbooked_money m WHERE m.case_id = c.id AND m.kind = 'written_off') > 0)::int AS written_off_cases
         FROM unbooked_case c WHERE ${IN('c')}`, P),
    q(`SELECT c.refused_why AS why, count(*)::int AS n FROM unbooked_case c WHERE c.status = 'refused' AND ${IN('c')} GROUP BY 1 ORDER BY 2 DESC, 1`, P),
    q(`SELECT count(*)::int AS n, count(*) FILTER (WHERE w.explained_at IS NOT NULL)::int AS explained FROM unbooked_set_aside w WHERE ${IN('w')}`, P),
    q(`SELECT r AS why, count(*)::int AS n FROM unbooked_set_aside w, unnest(w.reasons) r WHERE w.explained_at IS NULL AND ${IN('w')} GROUP BY 1 ORDER BY 2 DESC, 1`, P),
    q(`SELECT c.person_id, max(coalesce(d.full_name, c.person_name)) AS name, count(*)::int AS confirmed, sum(c.agreed_aed)::numeric(14,2) AS agreed,
              coalesce(sum((SELECT sum(m.amount) FROM unbooked_money m WHERE m.case_id = c.id AND m.kind = 'received')), 0)::numeric(14,2) AS received,
              coalesce(sum((SELECT sum(m.amount) FROM unbooked_money m WHERE m.case_id = c.id AND m.kind = 'written_off')), 0)::numeric(14,2) AS written_off
         FROM ${CASE_FROM} WHERE c.status = 'confirmed' AND NOT c.choose_one AND ${IN('c')} GROUP BY 1 ORDER BY 4 DESC, 2`, P),
    /* The car-days that journeys were sorted on: seat readings are counted from
       the first pass, cases only from the start day. December 2026 read "0.0
       journeys with no booking for every 100 days a car was watched" while the
       Unauthorized page counted them by the hundred (review, 2026-12-25). */
    q(`SELECT count(DISTINCT plate)::int AS cars, count(*)::int AS car_days, count(DISTINCT day)::int AS days,
              count(*) FILTER (WHERE day >= $4::date)::int AS sorted_days, (SELECT min(day)::text FROM unbooked_watch) AS counted_from,
              /* The journeys of the same days: one before the first counted reading is over no watched day. */
              (SELECT count(*)::int FROM unbooked_case c WHERE ${IN('c')} AND ${DUBAI_DAY('c.started_at')} >= (SELECT min(day) FROM unbooked_watch))
                + (SELECT count(*)::int FROM unbooked_set_aside w WHERE ${IN('w')} AND ${DUBAI_DAY('w.started_at')} >= (SELECT min(day) FROM unbooked_watch)) AS found
         FROM unbooked_watch WHERE day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR fleet_id = $3)`, [...P, rules.start_day]),
    q(`SELECT s AS source, count(DISTINCT plate)::int AS cars, max(day)::text AS last_day FROM unbooked_watch, unnest(sources) s
        WHERE day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR fleet_id = $3) GROUP BY 1 ORDER BY 1`, P),
    q(`SELECT t.plate, max(t.fleet_id) AS fleet_id, count(*)::int AS bookings FROM trip_norm t
        /* From the first day a reading was counted: a car whose last booking was
           before it may have sent readings nobody counted. */
        WHERE t.is_booking AND t.local_day BETWEEN greatest($1::date, (SELECT min(day) FROM unbooked_watch)) AND $2::date AND t.plate IS NOT NULL AND t.plate <> '' AND ($3::text IS NULL OR t.fleet_id = $3)
          AND NOT EXISTS (SELECT 1 FROM unbooked_watch w WHERE w.plate = t.plate AND w.day BETWEEN $1::date AND $2::date)
        GROUP BY 1 ORDER BY 3 DESC, 1`, P),
    recoveredReceived(q, { from, to, fleet }),
  ]);
  const money = moneyOf(c.agreed ?? 0, [{ kind: 'received', amount: c.received }, { kind: 'written_off', amount: c.written_off }]);
  const found = c.opened + w.n;
  const answered = c.refused + c.confirmed;
  return {
    from, to, fleet,
    journeys: { found, explained: c.explained + w.explained, set_aside: w.n - w.explained, refused: c.refused, confirmed: c.confirmed, open: c.open,
      adds_up: found === c.explained + w.explained + (w.n - w.explained) + c.refused + c.confirmed + c.open },
    cases: { opened: c.opened, strong: c.strong, choose_one: c.choose_one, oldest_open_at: c.oldest_open,
      oldest_open_days: c.oldest_open ? days(c.oldest_open, now) : null },
    refused_by: pick(refused, 'why'), set_aside_by: pick(weakWhy, 'why'),
    false_alarms: { refused: c.refused, answered, pct: answered ? Math.round(1000 * c.refused / answered) / 10 : null, limit_pct: rules.false_alarm_pct },
    /* A trip that also has a booking is in no total here either, until
       somebody has chosen: the same rule as the Income Statement's line. */
    money: { ...money, trips: c.confirmed - c.choose_one, waiting_for_a_choice: { trips: c.choose_one, agreed: Number(c.held_agreed ?? 0) }, written_off_cases: c.written_off_cases, est_low: n(c.est_low), est_high: n(c.est_high), no_estimate: c.no_est,
      received_pct: money.agreed > 0 ? Math.round(100 * money.received / money.agreed) : null },
    /* What the Income Statement of this month carries. */
    arrived: { amount: received.amount, trips: received.trips, held: received.held, ever: received.ever },
    by_driver: people.map((r) => {
      const m = moneyOf(r.agreed, [{ kind: 'received', amount: r.received }, { kind: 'written_off', amount: r.written_off }]);
      return { driver_id: n(r.person_id), driver: r.name, confirmed: r.confirmed, agreed: m.agreed, received: m.received, written_off: m.written_off, still: m.still };
    }),
    watched: { cars: watch.cars, car_days: watch.car_days, days: watch.days,
      per_100_car_days: watch.sorted_days ? Math.round(10000 * watch.found / watch.sorted_days) / 100 : null,
      counted_from: watch.counted_from && watch.counted_from > from && watch.counted_from <= to ? watch.counted_from : null,
      by_source: bySource, not_watched: unwatched },
  };
}

/* ── where to look first ──────────────────────────────────────────────────
   Section 5A.8. Confirmed cases only, so a tracker's mistake never sits
   against anybody: a refused case leaves no mark. A driver is put beside the
   hours he was online, because a man who works twice the hours is found twice
   as often. A car with many cases and several drivers points at its sensor,
   not at the drivers. */
export async function lookFirst(q, { to, fleet = null, rules }) {
  const P = [to, rules.repeat_days, fleet];
  const IN = `c.status = 'confirmed' AND ${DUBAI_DAY('c.started_at')} > $1::date - $2::int AND ${DUBAI_DAY('c.started_at')} <= $1::date AND ($3::text IS NULL OR c.fleet_id = $3)`;
  const [drivers, cars, places] = await Promise.all([
    q(`WITH k AS (SELECT c.person_id, max(coalesce(d.full_name, c.person_name)) AS name, count(*)::int AS trips FROM ${CASE_FROM} WHERE ${IN} GROUP BY 1 HAVING count(*) >= 2)
       SELECT k.*, (SELECT sum(dd.online_min) FROM driver_day dd JOIN driver_platform_id a ON a.external_id = dd.driver_ext_id AND a.detached_at IS NULL
                     WHERE a.driver_id = k.person_id AND dd.day > $1::date - $2::int AND dd.day <= $1::date) AS online_min
         FROM k ORDER BY trips DESC, name LIMIT 5`, P),
    q(`SELECT c.plate, count(*)::int AS cases, count(DISTINCT c.person_id)::int AS drivers FROM unbooked_case c
        WHERE c.status <> 'explained' AND ${DUBAI_DAY('c.started_at')} > $1::date - $2::int AND ${DUBAI_DAY('c.started_at')} <= $1::date AND ($3::text IS NULL OR c.fleet_id = $3)
        GROUP BY 1 HAVING count(*) >= 3 AND count(DISTINCT c.person_id) >= 2 ORDER BY 2 DESC, 1 LIMIT 5`, P),
    q(`SELECT c.evidence->'start'->>'area' AS area, extract(isodow FROM c.started_at AT TIME ZONE 'Asia/Dubai')::int AS weekday,
              extract(hour FROM c.started_at AT TIME ZONE 'Asia/Dubai')::int AS hour, count(DISTINCT date_trunc('week', c.started_at AT TIME ZONE 'Asia/Dubai'))::int AS weeks
         FROM unbooked_case c WHERE ${IN} AND c.evidence->'start'->>'area' IS NOT NULL
        GROUP BY 1, 2, 3 HAVING count(DISTINCT date_trunc('week', c.started_at AT TIME ZONE 'Asia/Dubai')) >= 3 ORDER BY 4 DESC, 1 LIMIT 5`, P),
  ]);
  return {
    days: rules.repeat_days,
    drivers: drivers.map((r) => { const h = r.online_min == null ? null : Number(r.online_min) / 60;
      return { driver_id: n(r.person_id), driver: r.name, trips: r.trips, hours: h == null ? null : Math.round(h), per_100_hours: h ? Math.round(1000 * r.trips / h) / 10 : null }; }),
    cars, places,
  };
}
