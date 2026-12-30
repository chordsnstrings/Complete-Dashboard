/* SERVICE DUE: the kilometers of a car, the rules, and how late each work is.
   ─────────────────────────────────────────────────────────────────────────
   docs/RUN-PLAN.md, cars and upkeep; sql/schema_v188.sql; the page is
   api/public/servicedue.js. Audit C9, 2026-12-28: nothing said when a car needs
   its next service. Garage visits kept kilometers and no rule read them.

   THE KILOMETERS OF A CAR. No provider sends what a dashboard shows. The two
   trackers each keep a counter of their own and the two disagree by thousands
   (api/garage_sql.js garageOdometerSql), Tesla's free data has none, and Uber's
   is always nought (measured 2026-12-28). So the anchor is the newest number a
   PERSON read: typed on this page, on a handover, or on a garage visit. A
   tracker's counter written on a garage visit is used only for a car nobody
   ever read, and is named as that.

   From the day of the anchor, what the car drove is added: per finished day the
   tracker's kilometers (car_day_state) or, where the bookings of that day come
   to more, theirs (vehicle_driver_day). Bookings hold no empty driving, so a
   day known by them alone is "at least". The sum is an ESTIMATE and is said as
   one, with the day somebody last read the car.

   HOW LATE. A rule is every so many kilometers, months, or both; whichever
   comes first counts, as in a maker's book. How late is said as a share of the
   interval, so a tyre at 1.2 of its life stands above a service at 1.05.

   THE LAST TIME is the newest finished garage visit with that kind of work, as
   its own work or on one of its lines, or what a person said on this page. So a
   visit that is finished resets its line by itself. Distance since then is one
   reading less another where both were read, else the kilometers driven since
   that day. A car never serviced whose dashboard is still under the interval is
   due when it reaches it; any other car with no last time says so. */
import { readCars } from '../src/car_file.js';
import { WORK_TYPES, WORK_TYPE } from './public/garage_model.js';

/** Work a rule can be about: whatever a person may choose for a visit. */
export const DUE_WORK = Object.freeze(WORK_TYPES.filter((w) => !w.accidentOnly && !w.historyOnly && w.code !== 'recovery'));
export const SOON = 0.9;
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const daysFrom = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const plusMonths = (d, n) => { const [y, m, k] = d.split('-').map(Number); const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + n, Math.min(k, last))).toISOString().slice(0, 10); };
const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`; const dday = (c) => ymd(`(${c} AT TIME ZONE 'Asia/Dubai')`);
const key = (make, model) => `${make || ''}|${model || ''}`.toLowerCase();

/** Every reading of a dashboard, newest first. `how`: typed, handover, garage,
    said (with the last service), accepted (a tracker's counter that a person took
    as the reading, once ten cars had shown that it agrees, api/km_trackers.js), or
    tracker (its own counter, written on a visit or filled into a handover by the
    app: nobody looked at the dashboard). `at` is the minute where one is known,
    `source` whose counter it was. */
export const readings = (q) => q(`SELECT CASE WHEN k.source IS NULL THEN 'typed' ELSE 'accepted' END AS how, k.id::int AS id, k.car_id::int AS car_id, k.plate, ${ymd('k.on_day')} AS day, k.km::float AS km, k.entered_by AS by, k.why, k.source, NULL::timestamptz AS at, k.entered_at FROM car_km k WHERE k.undone_at IS NULL
   UNION ALL SELECT CASE WHEN h.km_from IS NULL THEN 'handover' ELSE 'tracker' END, h.id::int, h.car_id::int, h.plate, ${dday('h.at')}, h.km::float, h.entered_by, NULL, h.km_from, h.at, h.entered_at FROM car_handover h WHERE h.km > 0 AND h.undone_at IS NULL
   UNION ALL SELECT 'said', s.id::int, s.car_id::int, s.plate, ${ymd('s.on_day')}, s.km::float, s.entered_by, NULL, NULL, NULL, NULL FROM service_done s WHERE s.km > 0 AND s.undone_at IS NULL
   UNION ALL SELECT CASE WHEN x.src = 'typed' THEN 'garage' ELSE 'tracker' END, v.id::int, NULL, v.plate, ${dday('x.at')}, x.km::float, v.opened_by, NULL, NULL, x.at, NULL
     FROM garage_visit v CROSS JOIN LATERAL (VALUES (v.km_in, v.km_in_from, v.in_at), (v.km_out, v.km_out_from, v.back_at)) x(km, src, at)
    WHERE v.voided_at IS NULL AND NOT v.history_undated AND x.km > 0 AND x.at IS NOT NULL
   ORDER BY 5 DESC, 2 DESC`);

/** What was driven between two days, a row a key: { km, days, booked }. */
const SINCE_SQL = `WITH a AS (SELECT * FROM unnest($1::text[], $2::text[], $3::date[], $4::date[]) AS a(key, plate, a, z)),
  d AS (SELECT a.key, x.plate, x.day, x.km::float AS km FROM a JOIN car_day_state x ON x.plate = a.plate AND x.day BETWEEN a.a AND a.z WHERE x.km IS NOT NULL),
  b AS (SELECT a.key, v.plate, v.day, sum(v.km)::float AS km FROM a JOIN vehicle_driver_day v ON v.plate = a.plate AND v.day BETWEEN a.a AND a.z WHERE v.km > 0 GROUP BY 1, 2, 3)
  SELECT key, sum(greatest(d.km, b.km))::float AS km, count(*)::int AS days, count(*) FILTER (WHERE d.km IS NULL OR b.km > d.km)::int AS booked FROM d FULL JOIN b USING (key, plate, day) GROUP BY key`;
export async function drivenSince(q, spans) {
  const rows = spans.filter((s) => s.a <= s.z); if (!rows.length) return new Map();
  return new Map((await q(SINCE_SQL, ['key', 'plate', 'a', 'z'].map((k) => rows.map((r) => r[k])))).map((r) => [r.key, r]));
}

/** The rule that stands for a car: its model's own, else the one for all. */
export function ruleFor(rules, work, car) {
  const mine = car.make && car.model ? rules.find((r) => r.work_type === work && r.model != null && key(r.make, r.model) === key(car.make, car.model)) : null;
  const all = rules.find((r) => r.work_type === work && r.model == null); const live = (r) => (r && !r.retired ? r : null);
  return live(mine) || live(all);
}

/** One car and one work. Pure, so a test can hold it to a calendar.
    `least`: on some day since then the tracker gave nothing, or less than the
    bookings, and what a booking drives is not all a car drives. The figure of
    the car said "at least" for that and the line it decides did not: "1,450 km
    late" of a car that is later than that (review, 2026-12-28). */
export function dueOf({ rule, last, now, since, rate, today, least = false }) {
  const out = { due_km: null, left_km: null, due_on: null, left_days: null, share: null, state: 'unknown', driven: null, at_least: false, why: null };
  if (rule.not_needed) return { ...out, state: 'not_needed' };
  const parts = []; let asked = null;
  if (rule.every_km) {
    const driven = last?.km != null && now != null ? now - last.km : last && since != null ? since : !last && now != null && now < rule.every_km ? now : null;
    if (driven != null) {
      const d = Math.max(0, driven); out.driven = Math.round(d); out.at_least = Boolean(least); out.left_km = Math.round(rule.every_km - d); if (last?.km != null) out.due_km = last.km + rule.every_km; else if (!last) out.due_km = rule.every_km;
      parts.push({ share: d / rule.every_km, days: rate > 0 ? Math.round((rule.every_km - d) / rate) : null });
    } else asked = last || now != null ? 'last' : 'km';
  }
  if (rule.every_months) {
    if (last) { const due = plusMonths(last.day, rule.every_months); const whole = daysFrom(last.day, due); const left = daysFrom(today, due); out.due_by_months = due; parts.push({ share: 1 - left / whole, days: left, on: due }); }
    else if (!parts.length) asked = asked || 'last';
  }
  if (!parts.length) return { ...out, why: !last && now == null && rule.every_km ? 'Nobody has read its kilometers, or said when it was last done' : !last ? 'Nobody has said when it was last done' : 'Its kilometers are not known since then', ask: asked };
  const worst = parts.reduce((a, b) => (b.share > a.share ? b : a)); out.share = Math.round(worst.share * 1000) / 1000; out.left_days = worst.days; out.due_on = worst.on || (worst.days == null ? null : plus(today, worst.days)); out.about = !worst.on;
  out.state = out.share >= 1 ? 'late' : out.share >= SOON || (out.left_days != null && out.left_days <= 14) ? 'soon' : 'ok';
  return out;
}

export async function serviceState(q, { today, fleet = null }) {
  const [{ cars, carOn, carNamed }, read, rules, visits, said, open, late] = await Promise.all([readCars(q, { fleet }), readings(q),
    q(`SELECT DISTINCT ON (work_type, lower(make), lower(model)) id::int AS id, work_type, make, model, every_km, every_months, retired, not_needed, why, set_by, ${dday('set_at')} AS set_on FROM service_rule ORDER BY work_type, lower(make), lower(model), id DESC`),
    q(`SELECT v.id::int AS id, v.plate, ${dday('coalesce(v.back_at, v.in_at)')} AS day, CASE WHEN v.km_out_from = 'typed' THEN v.km_out WHEN v.km_in_from = 'typed' THEN v.km_in END::float AS km, g.name AS garage,
          array(SELECT DISTINCT w FROM unnest(array_append(array(SELECT l.work_type FROM garage_line l WHERE l.visit_id = v.id AND l.voided_at IS NULL), v.work_type)) w WHERE w IS NOT NULL) AS works
         FROM garage_visit v LEFT JOIN garage g ON g.id = v.garage_id WHERE v.voided_at IS NULL AND NOT v.history_undated AND v.back_at IS NOT NULL`),
    q(`SELECT id::int AS id, car_id::int AS car_id, plate, work_type, ${ymd('on_day')} AS day, km::float AS km, why, entered_by AS by FROM service_done WHERE undone_at IS NULL`),
    q(`SELECT v.id::int AS id, v.plate, v.work_type, array(SELECT DISTINCT l.work_type FROM garage_line l WHERE l.visit_id = v.id AND l.voided_at IS NULL) AS works FROM garage_visit v WHERE v.voided_at IS NULL AND v.back_at IS NULL AND v.state <> 'written_off' ORDER BY v.in_at DESC`),
    q(`SELECT ${ymd('max(day)')} AS day FROM car_day_state`)]);
  const mine = cars.filter((c) => !c.end); const live = rules.filter((r) => !r.retired); const month = today.slice(0, 7);
  const carOf = (r) => (r.car_id != null ? mine.find((c) => c.id === r.car_id) : null) || carOn(r.plate, r.day) || carNamed(r.plate);
  const byCar = new Map(mine.map((c) => [c, { reads: [], done: new Map(), open: null }]));
  for (const r of read) { const b = byCar.get(carOf(r)); if (b && r.day <= today) b.reads.push(r); }
  const last = (b, w, x) => { const had = b.done.get(w); if (!had || x.day > had.day) b.done.set(w, x); };
  for (const v of visits) { const b = byCar.get(carOf(v)); if (b) for (const w of v.works) last(b, w, { day: v.day, km: v.km, visit_id: v.id, garage: v.garage }); }
  for (const s of said) { const b = byCar.get(carOf(s)); if (b) last(b, s.work_type, { day: s.day, km: s.km, said_id: s.id, by: s.by, why: s.why }); }
  for (const v of open) { const b = byCar.get(carNamed(v.plate)); if (b && !b.open) b.open = { id: v.id, works: [...new Set([v.work_type, ...v.works])] }; }
  const spans = []; const span = (k, c, a) => { if (a <= today) for (const p of c.plates) { const x = { key: k, plate: p.plate, a: p.from && p.from > a ? p.from : a, z: p.to && p.to < today ? p.to : today }; if (x.a <= x.z) spans.push(x); } };
  const work = [...new Set(live.map((r) => r.work_type))];
  for (const [c, b] of byCar) {
    b.at = b.reads.find((r) => r.how !== 'tracker') || b.reads[0] || null;
    if (b.at) span(`${c.plate}|now`, c, plus(b.at.day, 1)); span(`${c.plate}|month`, c, plus(today, -30));
    for (const w of work) { const l = b.done.get(w); if (l && (l.km == null || !b.at)) span(`${c.plate}|${w}`, c, plus(l.day, 1)); }
  }
  const drove = await drivenSince(q, spans); const due = [];
  const out = [...byCar].map(([c, b]) => {
    const d = drove.get(`${c.plate}|now`); const rate = (drove.get(`${c.plate}|month`)?.km || 0) / 30; const now = b.at ? Math.round(b.at.km + (d?.km || 0)) : null;
    const car = { plate: c.plate, name: c.name, fleet_id: c.fleet_id, make: c.make, model: c.model, km: b.at ? { now, read: b.at.km, day: b.at.day, how: b.at.how, by: b.at.by, source: b.at.source || null, added: Math.round(d?.km || 0), at_least: Boolean(d?.booked), old_days: daysFrom(b.at.day, today) } : null,
      read_this_month: Boolean(b.at && b.at.how !== 'tracker' && b.at.day.slice(0, 7) === month), typed_id: ['typed', 'accepted'].includes(b.at?.how) ? b.at.id : null, a_day: Math.round(rate), visit_id: b.open?.id ?? null, has_rule: work.some((w) => ruleFor(live, w, c)) };
    for (const w of work) {
      const rule = ruleFor(live, w, c); if (!rule || rule.not_needed) continue; const l = b.done.get(w) || null; const s = drove.get(`${c.plate}|${w}`);
      const x = dueOf({ rule, last: l, now, since: l && l.km == null ? s?.km ?? (l.day === today ? 0 : null) : l && !b.at ? s?.km ?? null : null, rate, today, least: Boolean((l && (l.km == null || !b.at) ? s : d)?.booked) });
      const there = b.open?.works.includes(w) ? b.open.id : null;
      due.push({ plate: c.plate, name: c.name, fleet_id: c.fleet_id, work_type: w, work: WORK_TYPE[w]?.label || w, rule_id: rule.id, every_km: rule.every_km, every_months: rule.every_months, last: l ? { day: l.day, km: l.km ?? null, visit_id: l.visit_id ?? null, garage: l.garage ?? null, said_id: l.said_id ?? null } : null,
        ...x, due_by_months: x.due_by_months ?? null, about: x.about ?? null, ask: x.ask ?? null, visit_id: there, state: there && x.state !== 'ok' ? 'in_garage' : x.state });
    }
    return car;
  });
  const rank = { late: 0, soon: 1, in_garage: 2, unknown: 3, ok: 4 };
  due.sort((a, b) => rank[a.state] - rank[b.state] || (b.share ?? 0) - (a.share ?? 0) || a.plate.localeCompare(b.plate) || a.work.localeCompare(b.work));
  const n = (s) => new Set(due.filter((x) => x.state === s).map((x) => x.plate)).size;
  return { today, month, tracked_to: late[0]?.day || null, rules, cars: out, due, totals: { cars: out.length, late: n('late'), soon: n('soon'), unknown: n('unknown'), in_garage: n('in_garage'), no_km: out.filter((c) => !c.km).length, not_read: out.filter((c) => !c.read_this_month).length, no_rule: out.filter((c) => !c.has_rule).length } };
}
