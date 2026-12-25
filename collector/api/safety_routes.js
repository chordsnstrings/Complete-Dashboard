/* THE FLEET'S DRIVING ALERTS, WEEK BY WEEK (UI audit S7B, 2026-12-25).
   ─────────────────────────────────────────────────────────────────────────
   The Driving safety page gave one rate for the chosen dates and nothing to
   put it against, so a reader could not tell whether the driving is getting
   better. This is the same rate, week by week.

   It is the SAME rate, not one more like it: driving alerts (a tracker that
   loses power is not driving), over the booked kilometres of the cars the
   alert feed watched, on the days the feed covered. The three rules are in
   api/alert_coverage_sql.js and /api/kpis uses them for the fleet's figure.
   Each week is judged on its own: a car counts in a week only when the feed
   saw it in that week, and a week the feed was dark for has no rate and says
   so. The last week is not finished; it carries `partial` and the page says
   how many of its days are in it.

   GET /api/alerts/weekly?weeks=12&fleet=   weeks 4 to 26, ending this week,
   and `limits`: the least km a rate is given over, and the rate above which a
   driver is on the list to coach. */
import { alertCoverage, alertRate, alertRateReason, drivingCount, deviceCount,
  DRIVING_EVENT_SQL } from './alert_coverage_sql.js';
import { first, dubaiDay } from './window.js';

const DAY = 864e5;
const at = (iso) => Date.parse(`${iso}T00:00:00Z`);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The Mondays of the last `n` weeks, oldest first, the week of `today` last. */
export function weekStarts(today, n) {
  const mon = at(today) - ((new Date(at(today)).getUTCDay() + 6) % 7) * DAY;
  return Array.from({ length: n }, (_, i) => iso(mon - (n - 1 - i) * 7 * DAY));
}

/* The two limits the page works by (sql/schema_v170.sql safety_setting): the
   last row whose day has come. `starting` says nobody has confirmed it yet. */
export async function safetyLimits(q, day) {
  const rows = await q(
    `SELECT DISTINCT ON (key) key, value::float8 AS value, to_char(effective_from, 'YYYY-MM-DD') AS from_day, set_by = 'starting value' AS starting
       FROM safety_setting WHERE effective_from <= $1::date ORDER BY key, effective_from DESC, id DESC`, [day]);
  const of = (k) => rows.find((r) => r.key === k);
  return { rate_floor_km: of('rate_floor_km')?.value ?? null, coach_above: of('coach_above')?.value ?? null,
    from: rows.map((r) => r.from_day).sort().pop() || null, starting: rows.some((r) => r.starting) };
}

export function safetyRoutes(app, { q, wrap }) {
  app.get('/api/alerts/weekly', wrap(async (req, res) => {
    const asked = Math.round(Number(first(req.query.weeks)));
    const n = Number.isFinite(asked) ? Math.min(26, Math.max(4, asked)) : 12;
    const fleet = first(req.query.fleet) || null;
    const today = dubaiDay(new Date());
    const starts = weekStarts(today, n);
    const from = starts[0];
    const cov = await alertCoverage(q, from, today, { fleet });
    const rows = await q(
      `WITH ev AS MATERIALIZED (
         SELECT plate, alert_type, (occurred_at AT TIME ZONE 'Asia/Dubai')::date AS day
           FROM alert
          WHERE occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
            AND occurred_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
            AND ($3::text IS NULL OR fleet_id = $3)),
       a AS (
         SELECT date_trunc('week', day)::date AS week, ${drivingCount()} AS alerts, ${deviceCount()} AS device
           FROM ev GROUP BY 1),
       trips AS MATERIALIZED (
         SELECT plate, local_day, platform, is_booking, has_distance, distance_km, fleet_id
           FROM trip_norm
          WHERE local_day BETWEEN $1::date AND $2::date AND local_day = ANY($4::date[]) AND plate IS NOT NULL),
       watched AS (
         SELECT plate, date_trunc('week', day)::date AS week FROM ev
          WHERE plate IS NOT NULL AND ${DRIVING_EVENT_SQL('alert_type')}
         UNION SELECT plate, date_trunc('week', local_day)::date FROM trips WHERE platform = 'fms'),
       km AS (
         SELECT date_trunc('week', t.local_day)::date AS week, sum(t.distance_km) AS km, count(DISTINCT t.plate)::int AS cars
           FROM trips t JOIN watched w ON w.plate = t.plate AND w.week = date_trunc('week', t.local_day)::date
          WHERE t.is_booking AND t.has_distance AND ($3::text IS NULL OR t.fleet_id = $3)
          GROUP BY 1)
       SELECT to_char(coalesce(a.week, km.week), 'YYYY-MM-DD') AS week, a.alerts, a.device,
              round(km.km::numeric, 0)::float8 AS alert_km, km.cars
         FROM a FULL JOIN km ON km.week = a.week`, [from, today, fleet, cov.days]);
    const by = new Map(rows.map((r) => [r.week, r]));
    const weeks = starts.map((w) => {
      const last = iso(at(w) + 6 * DAY);
      const to = last > today ? today : last;
      const days = cov.days.filter((d) => d >= w && d <= to).length;
      const r = by.get(w) || {};
      const one = { measured: days > 0 };
      return { from: w, to, partial: last > today, covered_days: days,
        days: Math.round((at(to) - at(w)) / DAY) + 1,
        alerts: days ? r.alerts ?? 0 : null, device_alerts: days ? r.device ?? 0 : null,
        alert_km: r.alert_km ?? null, cars: r.cars ?? 0,
        per_100km: alertRate(r.alerts ?? 0, r.alert_km, one, 1, { device: r.device ?? 0 }),
        per_100km_absent: alertRateReason(r.alert_km, one, { alerts: r.alerts ?? 0, device: r.device ?? 0 }) };
    });
    res.json({ fleet, weeks, from, to: today, limits: await safetyLimits(q, today),
      basis: 'driving alerts per 100 booked km, in the cars the alert feed watched that week' });
  }));
}
