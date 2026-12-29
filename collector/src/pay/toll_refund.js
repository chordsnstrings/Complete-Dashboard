/* WHAT UBER PAID BACK OF A DRIVER'S TOLLS, FROM THE TRIPS THEMSELVES.
   ─────────────────────────────────────────────────────────────────────────
   A driver pays the cost of his tolls less what the platforms paid back (the
   operator, 2026-12-25). Uber's refund was read from his own daily statement,
   and that holds about 5% of it: for 7 to 20 December 2026 the whole refund in
   Uber's fleet statement came within 3% of the tolls on Uber bookings, and the
   drivers' own lines named a twentieth of it (docs/COVERAGE.md). A driver would
   have paid for tolls Uber had already paid back.

   The payments report names the refund on each trip. It is read with the fares
   (src/sources/uber.js saveTollRefunds) and used HERE ONLY. Net Revenue, the
   share's base and every statement page keep the figure Uber puts on the
   statements: the base takes tolls out again whole, so it does not move.

   NOT KNOWN IS NOT NOTHING. While the report of one week of the month is not in,
   or came without the column, the driver's tolls are "not known", with the week
   named, and nothing is taken from him. A week is in when its report was read
   after nine in the morning of the day after its last day: Uber prices the late
   trips of a day overnight (test/uber_fares_mode.test.mjs has the measurement).

   A REFUND COUNTS IN THE MONTH THAT CAN STILL PAY IT. It belongs to the month of
   the ride, until Uber names it in a report week that began after that month was
   over: nothing holds a month's pay back for such a week, so the month may be
   approved, and the money would then reach nobody. It counts in the month of the
   report week, which that month does wait for. One about a ride of before the
   first month paid by the rules is nobody's here: its toll was never charged.
   A DRIVER WHO LEFT has no later month: with `last`, a refund of a ride up to the
   month's end counts in it whenever Uber named it. Without this he paid AED 12.60
   for two tolls Uber had paid back in the week after. His last money pays two
   months at once: the first takes every late refund of its rides, and `skip`
   tells the second which rides are not its own. With `last` on the second
   month alone a December toll of AED 100 was still charged whole over a refund
   of 60, whenever January's statement was not in, nothing was due for January,
   or the rules paid their first month in January (all found 2026-12-29).
     skip 'before'        the first month took the refunds of every ride up to
                          its end.
     skip 'month_before'  no toll of the first month was charged, its statement
                          not being in: what came back of one is not his. What
                          came back of a month before BOTH has no other month to
                          go to, and is counted here: AED 60 of October was lost
                          without a word (2026-12-29).
   AND ONE WHO CAME BACK IS NOT PAID IT TWICE: a ride his last money covered is
   settled there, for every month after it. The months it covers read as they
   did. What Uber names after it was approved is put on his account by hand, as
   for a driver who stays away. */

/** Whose tolls of which month are out: taken by an approved pay run, or by a
    last money. Only a driver on the company plan is charged for them by either.
    { person_id, month, name, by_what, took }. For a FROM. The last money was
    missing: a crossing it had taken off a driver could still be left with the
    company, and "no driver is charged for them" was said (2026-12-29).
    `took` is false where a last money was paid without the tolls of that month,
    because the statement was not in. No later pay takes them from him, so a
    person gives them to the company; that was refused, with the untrue sentence
    that his last money covered them (2026-12-29). A run always took them: it
    pays nobody while his tolls are not known (KNOWN_ENOUGH in engine.js). */
export const TOLLS_OUT = `(SELECT rp.person_id, r.month, rp.name, 'pay_run' AS by_what, true AS took FROM pay_run_person rp JOIN pay_run r ON r.id = rp.run_id JOIN driver_ledger_standing s ON s.id = rp.salary_entry_id WHERE rp.plan = 'company'
    UNION ALL SELECT m.person_id, (x->>'month')::date, d.full_name, 'last_money', coalesce((x->>'took')::boolean, true) FROM last_money m JOIN driver d ON d.id = m.person_id CROSS JOIN LATERAL jsonb_array_elements(m.worked_out->'months') x
     WHERE m.approved_by IS NOT NULL AND m.undone_by IS NULL AND x->>'state' IN ('worked_out', 'typed') AND coalesce(x->>'plan', 'company') = 'company')`;
const FILS = (v) => Math.round(Number(v || 0) * 100);

/** → { rows: [{ acct, person_key, fils }], missing: Map(fleet → sentence) } for
    the month [from, end]. `end` is the month's last day. */
export async function uberTollRefunds(q, { from, end, first = null, last = false, skip = null, words = (d) => d }) {
  const RIDE = `(t.requested_at AT TIME ZONE 'Asia/Dubai')::date`;
  const COUNTS = `(CASE WHEN r.week >= date_trunc('month', ${RIDE}) + interval '1 month' THEN r.week ELSE coalesce(${RIDE}, r.week) END)`;
  const FROM = `(CASE WHEN $5::text = 'month_before' THEN ($1::date - interval '1 month')::date ELSE $1::date END)`;
  const rows = await q(`SELECT coalesce(nullif(btrim(t.driver_ext_id), ''), CASE WHEN t.external_id IS NOT NULL THEN 'name:' || t.person_key END, r.driver_ext_id) AS acct, max(t.person_key) AS person_key, sum(r.amount)::text AS amount
        FROM uber_toll_refund r LEFT JOIN trip t ON t.platform = 'uber' AND t.external_id = r.trip_external_id
       WHERE r.week >= ${FROM} - 13 AND ($4::boolean OR r.week <= $2::date)
         AND (${COUNTS} BETWEEN ${FROM} AND $2::date OR $4::boolean AND ${COUNTS} > $2::date AND ${RIDE} <= $2::date)
         AND ($3::date IS NULL OR coalesce(${RIDE}, r.week) >= least($1::date, $3::date))
         AND ($5::text IS NULL OR coalesce(${RIDE}, r.week) >= $1::date OR $5::text = 'month_before' AND coalesce(${RIDE}, r.week) < ${FROM})
         AND (${RIDE} IS NULL OR ${RIDE} >= $1::date OR NOT EXISTS (SELECT 1 FROM last_money m JOIN driver_platform_id p ON p.driver_id = m.person_id AND p.platform = 'uber' AND p.detached_at IS NULL
               WHERE p.external_id = t.driver_ext_id AND m.approved_by IS NOT NULL AND m.undone_by IS NULL AND m.last_day < $1::date AND ${RIDE} < date_trunc('month', m.last_day) + interval '1 month'))
       GROUP BY 1`, [from, end, first, last, skip]);
  const holes = await q(`SELECT f.id AS fleet, to_char(min(w.d), 'YYYY-MM-DD') AS week, bool_or(p.week IS NOT NULL AND NOT p.has_tolls) AS no_column
        FROM fleet f CROSS JOIN generate_series(date_trunc('week', $1::date), $2::date, interval '7 days') AS w(d)
        CROSS JOIN LATERAL (SELECT least(w.d::date + 6, $2::date) AS day) AS last
        LEFT JOIN uber_payments_week p ON p.fleet_id = f.id AND p.week = w.d::date
       WHERE p.week IS NULL OR NOT p.has_tolls OR p.through < last.day OR p.read_at < (last.day + 1 + time '09:00')::timestamp AT TIME ZONE 'Asia/Dubai' GROUP BY 1`, [from, end]);
  return { rows: rows.filter((r) => r.acct).map((r) => ({ acct: r.acct, person_key: r.person_key, fils: FILS(r.amount) })),
    missing: new Map(holes.map((h) => [h.fleet, h.no_column ? `Uber’s payments report for the week of ${words(h.week)} does not name the toll refunds` : `What Uber paid back of the tolls in the week of ${words(h.week)} is not in yet`])) };
}
