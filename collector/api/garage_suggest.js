/* WHAT THE GARAGE ASKS A PERSON, and never decides for them.
   ─────────────────────────────────────────────────────────────────────────
   Ruling 1 (docs/GARAGE-PLAN.md): staff enter; the trackers, the bookings and
   Tesla only suggest. So nothing here writes. Each suggestion says what was
   seen, where it came from, and offers one action with the form prefilled; the
   record is made by the person who presses it.

   ── A SUGGESTION HAS A KEY, AND THE KEY NAMES A FACT ────────────────────
   kind:plate:the fact it stands on. Answered once, it stays answered
   (garage_suggestion_answer), and a NEW fact makes a new key and asks again:

     tesla_in_service    the day we first saw Tesla's in-service flag
     tesla_service_visit Tesla's own visit number
     tesla_tyre_hard     which tyres, and when this run of warnings began
     tesla_service_alert Tesla's alert name, and when this run of it began
     at_garage           when the car got there (never which garage: a key is
                         read by people who may not see where a car is)
     visit_but_working   the visit, and the latest day the car worked in it
     overdue_back        the visit, and the date it was promised for
     no_reason           the first day without a booking
     done_twice          the kind of work, and the visit that repeated it

   ONE CARD PER CAR for Tesla's warnings (onePerCar): on the first real reading
   27 warnings that asked for a garage sat on far fewer cars, because one belt
   fault warns once for each seat. The newest is the card, the others are named
   in it, and their keys travel in `also`, so an answer to the card answers each
   of them and none is asked again on its own.

   A key must not move while the fact stands still: a "since" is therefore the
   start of the present run, never the time of the newest reading, which moves
   every five minutes and would ask the same question all day.

   An answer that opened a visit which was later voided counts for nothing:
   the visit was a mistake, so the question is open again.

   ── WHAT IS LEFT OUT ────────────────────────────────────────────────────
   A Tesla reading over a day old raises no tyre suggestion (the contract; at
   the median a reading was 3.1 hours old on 2026-12-25 and 27 of 79 were over
   a day). Soft tyre warnings are a count on Tesla health, never a question per
   car: 41 of 52 cars had one. A car with a visit open is asked nothing that
   the visit already answers. A Tesla visit a garage visit already covers in
   time is not offered: one car cannot be in two garages at once, so it is the
   same stay entered by hand. */
import { WORK_TYPES, labelOf } from './public/garage_model.js';
import { PLATE_BY_VIN } from './tesla_range.js';
import { alertText, alertAsksService } from './tesla_fleet_routes.js';
import { garageDay, garageStandingSql, garageRepeatRows, GARAGE_STOOD_MIN, GARAGE_LOOK_DAYS, garageAddDays } from './garage_sql.js';

export const TESLA_FRESH_H = 24;
export const TESLA_VISIT_DAYS = 90;
export const TESLA_ALERT_DAYS = 7;
/* An alert quiet for this long and then back is a new fact. */
export const TESLA_ALERT_GAP_DAYS = 14;
/* Work done twice is asked about while it can still be taken up. */
export const TWICE_ASK_DAYS = 30;
export const SUGGESTION_KINDS = Object.freeze(['visit_but_working', 'overdue_back', 'tesla_in_service', 'tesla_tyre_hard',
  'at_garage', 'tesla_service_visit', 'done_twice', 'tesla_service_alert', 'no_reason']);

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dubai = (t) => new Date(new Date(t).getTime() + 4 * 3600e3).toISOString();
export const dubaiDayOf = (t) => (t == null ? null : dubai(t).slice(0, 10));
const dayText = (d) => (d ? `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}` : null);
const timeText = (t) => `${dayText(dubaiDayOf(t))} ${dubai(t).slice(11, 16)}`;
const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
const cut = (s, k) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > k ? `${t.slice(0, k - 1).trimEnd()}…` : t; };
const iso = (t) => (t == null ? null : new Date(t).toISOString());

/** Tesla's words for a job, to one of our work types: a prefill a person
    checks, so an unsure match is left empty rather than guessed. Only when
    everything it names points one way. */
const TESLA_WORK = [
  ['alignment', /\balign|balanc/i], ['tyres', /\bt[iy]re|puncture|tpms/i], ['wheels', /\bwheel|\brim\b/i],
  ['brakes', /\bbrake/i], ['ac', /\ba\/?c\b|air ?con|hvac|cabin filter|coolant|heat pump|compressor/i],
  ['suspension', /suspension|control arm|steering|\blink\b|damper|shock/i],
  ['glass', /windshield|windscreen|\bglass\b|window|mirror/i], ['srs', /airbag|seat ?belt|restraint/i],
  ['electrical', /battery|12v|low voltage|charg|wiring|harness/i], ['body', /\bpaint|\bbody\b|bumper|collision/i],
  ['engine', /drive unit|motor|gearbox/i], ['diagnostics', /software|firmware|diagnos|calibrat|camera|computer/i],
  ['service', /\bservice\b|inspection|wiper|multi-?point/i],
];
export function teslaWorkType(work) {
  const found = new Set();
  for (const w of Array.isArray(work) ? work : []) {
    const hit = TESLA_WORK.find(([, re]) => re.test(String(w?.description || '')));
    if (hit) found.add(hit[0]);
  }
  if (found.size > 1) { found.delete('diagnostics'); found.delete('service'); }
  return found.size === 1 ? [...found][0] : null;
}
const workText = (work) => cut((Array.isArray(work) ? work : []).map((w) => w?.description).filter(Boolean).join(', '), 140) || null;

/* ── the facts ───────────────────────────────────────────────────────── */

const HARD = (a) => `'hard' IN (coalesce(${a}.tyre_fl_warn, ''), coalesce(${a}.tyre_fr_warn, ''), coalesce(${a}.tyre_rl_warn, ''), coalesce(${a}.tyre_rr_warn, ''))`;
const MEASURED = (a) => `coalesce(${a}.tyre_fl_bar, ${a}.tyre_fr_bar, ${a}.tyre_rl_bar, ${a}.tyre_rr_bar) IS NOT NULL`;

/** Each car's newest Tesla reading, and when its present run of hard tyre
    warnings began (null when there is none), under the ONE plate a VIN answers
    to: a car given a new plate is on the register twice and must be asked
    about once. $1 VINs. */
export const TESLA_NOW_SQL = `SELECT p.plate, tv.vin, tv.state, coalesce(tv.in_service, false) AS in_service, tv.in_service_since,
         r.read_at, r.battery_level, r.tyre_fl_bar, r.tyre_fr_bar, r.tyre_rl_bar, r.tyre_rr_bar,
         r.tyre_fl_warn, r.tyre_fr_warn, r.tyre_rl_warn, r.tyre_rr_warn, h.since AS hard_since
    FROM tesla_vehicle tv
    JOIN (${PLATE_BY_VIN}) p ON p.vin = upper(btrim(tv.vin))
    LEFT JOIN LATERAL (SELECT * FROM tesla_reading x WHERE x.vin = tv.vin ORDER BY x.read_at DESC LIMIT 1) r ON true
    LEFT JOIN LATERAL (
      SELECT min(y.read_at) AS since FROM tesla_reading y
       WHERE ${HARD('r')} AND y.vin = tv.vin AND ${HARD('y')}
         AND y.read_at > coalesce((SELECT max(z.read_at) FROM tesla_reading z
                WHERE z.vin = tv.vin AND NOT ${HARD('z')} AND ${MEASURED('z')}), '-infinity'::timestamptz)) h ON true
   WHERE tv.vin = ANY($1::text[]) AND tv.listed`;

/** Tesla's service visits that no garage visit carries, by number or by being
    in the garage at the same time. $1 VINs, $2 their plates. */
const TESLA_VISITS_SQL = `SELECT n.plate, s.visit_id, s.status, s.checked_in_at, s.completed_at, s.place, s.work
    FROM unnest($1::text[], $2::text[]) AS n(vin, plate) JOIN tesla_service_visit s ON s.vin = n.vin
   WHERE coalesce(s.checked_in_at, s.completed_at) IS NOT NULL
     AND coalesce(s.completed_at, s.checked_in_at) >= now() - interval '${TESLA_VISIT_DAYS} days'
     AND coalesce(s.status, '') !~* 'cancel'
     AND NOT EXISTS (SELECT 1 FROM garage_visit g WHERE g.voided_at IS NULL AND g.import_id IS NULL
           AND (g.tesla_visit_id = s.visit_id
             OR (g.plate = n.plate AND g.in_at < coalesce(s.completed_at, now())
                 AND coalesce(g.back_at, 'infinity'::timestamptz) > coalesce(s.checked_in_at, s.completed_at))))
   ORDER BY coalesce(s.checked_in_at, s.completed_at) DESC`;

/** Every warning of the last week that no service since has answered, with the
    start of its present run. Tesla's service visits and ours both answer one:
    a warning from before the car came back is history, and the same warning
    after it is a new fact. alertAsksService() picks from these. $1 VINs, $2
    their plates. */
const TESLA_ALERTS_SQL = `WITH n AS (
    SELECT u.vin, u.plate, greatest('-infinity'::timestamptz,
             (SELECT max(s.completed_at) FROM tesla_service_visit s WHERE s.vin = u.vin),
             (SELECT max(g.back_at) FROM garage_visit g WHERE g.plate = u.plate AND g.voided_at IS NULL AND g.import_id IS NULL)) AS fixed
      FROM unnest($1::text[], $2::text[]) AS u(vin, plate)),
  a AS (
    SELECT n.vin, n.plate, n.fixed, t.name, max(t.at) AS last_at, count(*)::int AS times,
           (array_agg(t.text ORDER BY t.at DESC))[1] AS text, (array_agg(array_to_json(t.audiences) ORDER BY t.at DESC))[1] AS audiences
      FROM n JOIN tesla_alert t ON t.vin = n.vin
     WHERE t.at > n.fixed AND t.at >= now() - interval '${TESLA_ALERT_DAYS} days' AND t.at <= now() AND nullif(btrim(t.text), '') IS NOT NULL
     GROUP BY 1, 2, 3, 4)
  SELECT a.*, (SELECT max(g.at) FROM (
             SELECT x.at, lag(x.at) OVER (ORDER BY x.at) AS prev FROM tesla_alert x WHERE x.vin = a.vin AND x.name = a.name AND x.at > a.fixed) g
           WHERE g.prev IS NULL OR g.at - g.prev > interval '${TESLA_ALERT_GAP_DAYS} days') AS since
    FROM a`;
/** For open visits: the first and the latest ride the car finished after it
    went in. A cancelled booking is not a car at work. $1 visit ids. */
const WORKED_SQL = `SELECT v.id, a.requested_at AS first_at, z.requested_at AS last_at, ${garageDay('z.requested_at')}::text AS last_day
    FROM garage_visit v
    CROSS JOIN LATERAL (SELECT t.requested_at FROM trip_norm t WHERE t.plate = v.plate AND t.is_booking
       AND t.outcome = 'completed' AND t.requested_at > v.in_at ORDER BY t.requested_at LIMIT 1) a
    CROSS JOIN LATERAL (SELECT t.requested_at FROM trip_norm t WHERE t.plate = v.plate AND t.is_booking
       AND t.outcome = 'completed' AND t.requested_at > v.in_at AND t.requested_at <= now() ORDER BY t.requested_at DESC LIMIT 1) z
   WHERE v.id = ANY($1::bigint[])`;

const ANSWERED_SQL = `SELECT a.key FROM garage_suggestion_answer a LEFT JOIN garage_visit v ON v.id = a.visit_id
   WHERE a.key = ANY($1::text[]) AND v.voided_at IS NULL`;

/** Everything the suggestions stand on. `cars` are the board's rows (each with
    `standing`), `visits` the open ones as VISITs, `tesla` TESLA_NOW_SQL's rows
    by plate, `free` a query that reads positions and bookings for the whole
    company (api/garage_routes.js says why). */
export async function gatherSuggestions({ q, free, cars, visits, tesla, pairs }) {
  const vins = cars.filter((c) => tesla.has(c.plate));
  const open = new Set(visits.map((v) => v.plate));
  const placed = cars.filter((c) => c.fix_fresh && !open.has(c.plate));
  const [teslaVisits, alerts, standing, worked, garages] = await Promise.all([
    vins.length ? q(TESLA_VISITS_SQL, [vins.map((c) => c.vin), vins.map((c) => c.plate)]) : [],
    vins.length ? q(TESLA_ALERTS_SQL, [vins.map((c) => c.vin), vins.map((c) => c.plate)]) : [],
    placed.length ? free(garageStandingSql, [placed.map((c) => c.plate), placed.map((c) => c.lat), placed.map((c) => c.lng)]) : [],
    visits.length ? free(WORKED_SQL, [visits.map((v) => v.id)]) : [],
    vins.length ? q(`SELECT id FROM garage WHERE retired_at IS NULL AND name ILIKE '%tesla%' ORDER BY id LIMIT 2`) : [],
  ]);
  return { teslaVisits, alerts: alerts.filter(alertAsksService), standing, worked, pairs, teslaGarage: garages.length === 1 ? Number(garages[0].id) : null };
}

/* ── the questions ───────────────────────────────────────────────────── */

const TYRE = { fl: 'Front left', fr: 'Front right', rl: 'Rear left', rr: 'Rear right' };

/** The suggestions, from the facts, unanswered or not. Pure: every time in it
    comes from `now` and `today`. */
export function buildSuggestions({ cars, visits, tesla, facts, today, now = Date.now() }) {
  const out = [];
  const byPlate = new Map(cars.map((c) => [c.plate, c]));
  const visitOf = new Map(visits.map((v) => [v.plate, v]));
  const add = (kind, plate, fact, s) => out.push({ key: `${kind}:${plate}:${fact}`, kind, plate, title: s.title, detail: s.detail,
    source: s.source, at: iso(s.at), place: s.place ?? null,
    action: { do: s.do, prefill: { plate, kind: 'maintenance', work_type: null, reason: null, in_at: null, back_at: null,
      garage_id: null, tesla_visit_id: null, visit_id: null, ...s.prefill } } });

  /* Tesla's in-service visit, if its own visit record is here too, is asked
     about once: the record knows the work and the place. */
  const teslaStay = new Set(facts.teslaVisits.filter((s) => !s.completed_at).map((s) => s.plate));
  for (const c of cars) {
    const t = tesla.get(c.plate);
    if (!t || visitOf.has(c.plate)) continue;
    if (t.in_service && !teslaStay.has(c.plate)) {
      const since = dubaiDayOf(t.in_service_since);
      add('tesla_in_service', c.plate, since || 'unknown', { source: 'Tesla', at: t.in_service_since || t.read_at,
        title: 'Tesla says this car is in service', do: 'open_visit',
        detail: `${since ? `We first saw it on ${dayText(since)}. ` : ''}No garage visit is open.`,
        prefill: { reason: 'In service at Tesla', in_at: iso(t.in_service_since), garage_id: facts.teslaGarage } });
    }
    const fresh = t.read_at && now - new Date(t.read_at).getTime() <= TESLA_FRESH_H * 3600e3;
    const hard = Object.keys(TYRE).filter((k) => t[`tyre_${k}_warn`] === 'hard');
    if (fresh && hard.length) {
      const say = hard.map((k) => `${TYRE[k]}${t[`tyre_${k}_bar`] == null ? '' : ` ${Number(t[`tyre_${k}_bar`]).toFixed(1)} bar`}`).join(', ');
      add('tesla_tyre_hard', c.plate, `${hard.join('+')}:${iso(t.hard_since || t.read_at)}`, { source: 'Tesla', at: t.read_at,
        title: `Tesla warns: ${hard.length === 1 ? 'tyre' : 'tyres'} far too low`, do: 'open_visit',
        detail: `${say}, read ${timeText(t.read_at)}.`,
        prefill: { work_type: 'tyres', reason: `Tyre pressure: ${say}` } });
    }
  }
  for (const s of facts.teslaVisits) {
    const done = s.completed_at ? dubaiDayOf(s.completed_at) : null;
    /* A finished visit on a car that has another one open cannot be added
       from here without a clash; it can be, once that one is closed. */
    if (visitOf.has(s.plate) && !done) continue;
    const work = workText(s.work);
    const cameIn = s.checked_in_at || s.completed_at;
    add('tesla_service_visit', s.plate, s.visit_id, { source: 'Tesla', at: cameIn,
      title: 'Tesla serviced this car; no visit here', do: 'open_visit',
      detail: [`${dayText(dubaiDayOf(cameIn))}${done ? ` to ${dayText(done)}` : ', not finished yet'}`, s.place, work || 'work not read yet'].filter(Boolean).join(' · '),
      prefill: { work_type: teslaWorkType(s.work), reason: [work, s.place].filter(Boolean).join(' · ') || null,
        in_at: iso(cameIn), back_at: iso(s.completed_at), garage_id: facts.teslaGarage, tesla_visit_id: s.visit_id } });
  }
  for (const a of facts.alerts) {
    if (visitOf.has(a.plate)) continue;
    const said = cut(alertText(a.text), 160);
    add('tesla_service_alert', a.plate, `${a.name}:${dubaiDayOf(a.since)}`, { source: 'Tesla', at: a.last_at,
      title: 'Tesla asks for this car to be serviced', do: 'open_visit',
      detail: `${said}${a.times > 1 ? ` (${a.times} times this week)` : ''}`,
      prefill: { work_type: 'diagnostics', reason: said } });
  }
  for (const s of facts.standing) {
    if (visitOf.has(s.plate) || !s.since || now - new Date(s.since).getTime() < GARAGE_STOOD_MIN * 60e3) continue;
    /* WHICH garage is where the car is, so it travels in its own field and in
       the prefill, both of which the access manifest holds as positions; the
       sentence says nothing a reader without positions may not see. Nor may
       the key: it carried the garage's number until 2026-12-25, and the two
       roles that see no positions read it there. A car is at one garage at a
       time, so when it got there names the fact by itself. */
    add('at_garage', s.plate, s.seen_elsewhere ? iso(s.since) : 'always', { source: 'Tracker', at: s.since,
      title: 'Standing at a garage, no visit open', do: 'open_visit',
      detail: s.seen_elsewhere ? `There since ${timeText(s.since)}.` : `There on every position of the last ${GARAGE_LOOK_DAYS} days.`,
      place: { garage_id: Number(s.garage_id), garage: s.garage, label: s.label },
      prefill: { in_at: s.seen_elsewhere ? iso(s.since) : null, garage_id: Number(s.garage_id) } });
  }
  const worked = new Map(facts.worked.map((w) => [String(w.id), w]));
  for (const v of visits) {
    const w = worked.get(String(v.id));
    if (w) {
      add('visit_but_working', v.plate, `v${v.id}:${w.last_day}`, { source: 'Bookings', at: w.last_at,
        title: 'Visit open, but the car is working', do: 'close_visit',
        detail: `First ride after going in: ${timeText(w.first_at)}. Latest: ${timeText(w.last_at)}.`,
        prefill: { visit_id: v.id, kind: v.kind, work_type: v.work_type, back_at: iso(w.first_at) } });
    } else if (v.days_late > 0) {
      add('overdue_back', v.plate, `v${v.id}:${v.expected_back}`, { source: 'Garage', at: `${v.expected_back}T20:00:00Z`,
        title: `Expected back ${dayText(v.expected_back)}, still out`, do: 'look',
        detail: `${plural(v.days_late, 'day')} late. Set a new date, or mark it back.`,
        prefill: { visit_id: v.id, kind: v.kind, work_type: v.work_type } });
    }
  }
  for (const c of cars) {
    const s = c.standing;
    if (s?.state !== 'no_reason' || (s.days != null && s.days < 1)) continue;
    add('no_reason', c.plate, s.since_at_least || !s.since ? 'never' : s.since, { source: 'Bookings', at: c.last_booking_at,
      title: s.days == null || s.since_at_least ? 'No booking on record, no reason given' : `No booking for ${plural(s.days, 'day')}, no reason given`,
      do: 'give_reason', detail: c.last_booking_at ? `Last booking ${timeText(c.last_booking_at)}.` : 'We hold no booking for this car.' });
  }
  for (const r of garageRepeatRows(facts.pairs || [])) {
    if (dubaiDayOf(r.again.at) < garageAddDays(today, -TWICE_ASK_DAYS) || !byPlate.has(r.plate)) continue;
    add('done_twice', r.plate, `${r.work_type}:v${r.again.visit_id}`, { source: 'Garage', at: r.again.at,
      title: `${labelOf(WORK_TYPES, r.work_type)} again within ${plural(r.days_between, 'day')}`, do: 'look',
      detail: `${r.first.garage || 'Garage not set'}, then ${r.again.garage || 'garage not set'}.${r.under_warranty === true
        ? ' The first work is still under warranty.' : r.under_warranty === false ? ' The first warranty has ended.' : ''}`,
      prefill: { visit_id: r.again.visit_id, work_type: r.work_type } });
  }
  const order = new Map(SUGGESTION_KINDS.map((k, i) => [k, i]));
  return out.sort((a, b) => order.get(a.kind) - order.get(b.kind) || String(b.at || '').localeCompare(String(a.at || '')) || a.key.localeCompare(b.key));
}

/** One card for one car's warnings: the newest, with the others counted in it
    and their keys in `also`. Folded AFTER the answered ones are taken out, so a
    warning that comes later is a new card and an old answer still holds. */
export function onePerCar(list) {
  const lead = new Map(); const out = [];
  for (const s of list) {
    if (s.kind !== 'tesla_service_alert') { out.push(s); continue; }
    const l = lead.get(s.plate);
    if (!l) { const c = { ...s, also: [], said: [s.detail] }; lead.set(s.plate, c); out.push(c); continue; }
    l.also.push(s.key); if (!l.said.includes(s.detail)) l.said.push(s.detail);
  }
  return out.map(({ said, ...s }) => {
    if (!said) return s;
    const more = said.length - 1;
    return more ? { ...s, detail: `${said[0]} And ${more} more: ${said.slice(1).join(' ')}` } : s;
  });
}

/** The ones nobody has answered. */
export async function openSuggestions(q, list) {
  if (!list.length) return [];
  const done = new Set((await q(ANSWERED_SQL, [list.map((s) => s.key)])).map((r) => r.key));
  return onePerCar(list.filter((s) => !done.has(s.key)));
}

/** kind and plate out of a key, or null when it is not one of ours. */
export function readKey(key) {
  const m = /^([a-z_]{3,30}):([A-Z0-9]{1,15}):(.{1,300})$/.exec(String(key || ''));
  return m && SUGGESTION_KINDS.includes(m[1]) ? { kind: m[1], plate: m[2] } : null;
}
