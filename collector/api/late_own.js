/* LATE AGAINST ONE'S OWN START, AND NOT SEEN.
   ─────────────────────────────────────────────────────────────────────────
   FIX-STATUS OPSDAY, step 2, 2026-12-30. The late starts page judged everybody
   against one time the reader sets, so an operations person read the whole list
   (3 min 20 s, twice a shift) to find the few who should be rung. The operator's
   ruling the same day: the planned shift counts; with no plan, the driver's own
   usual start, and the list says which of the two it is; with neither, "no start
   time known", and nobody is called late on that.

   ONE READING FOR EVERY PAGE: GET /api/online-time puts it on its rows, My shift
   asks lateNow(). Both count the same people, because there is one place that
   counts.

   ── THE USUAL START, AND WHERE ITS NUMBERS COME FROM ─────────────────────
   Measured on the live app over 42 days to 29 December 2026 (104 Uber accounts,
   3,552 starts), from the hours Uber says each account was online
   (driver_online_hour, sql/schema_v106.sql).

     A START is coming online after four whole hours or more without being
       online (BREAK_H). The pauses between two online hours fall into two heaps
       with a valley between them: 438 of one hour, 154, 81, 58 of four hours,
       then 123, 251, 344, 392 of eight. Below the valley is a meal, above it is
       a night's sleep. So a driver who was online over midnight has not started
       at 00:00, and one who paused at 01:00 has not started at 01:20.
     THE LAST 14 DAYS (WINDOW). The middle start of 14 days misses the real one
       by 58 minutes in the middle; 28 days miss by as much and mark 48 starts in
       100 more than 15 minutes late, not 43, because a driver who changed shift
       is still measured by the old one. Seven days leave one start in twelve
       with too few days to say.
     AT LEAST 5 DAYS WITH A START (LEAST). 98 of 100 starts have that many
       behind them.
     WORKED IN THE LAST 3 DAYS (RECENT). Who was online yesterday is online today
       on 94 days in 100; after two days 57, after three 39, after four 20. From
       there a usual start says nothing about today: such a driver has stopped
       coming, and is counted, with the reason, among those with no start time.
     THE MIDDLE, ON A CLOCK. Starts either side of midnight have their middle at
       midnight, not at noon.
   No weekly day off is guessed: the fleet has none. A driver who worked the same
   weekday four weeks running worked it again on 96 of 100, and even the few who
   had missed it four times came on two in three.

   A DRIVER WHO IS ALWAYS LATE LOOKS ON TIME against a usual start. That is the
   price of the ruling, so the start is given beside the name on every row, and
   `varies` says where fewer than half of the starts lie within 90 minutes of it.

   ── LATE ────────────────────────────────────────────────────────────────
   GRACE_MIN minutes past the start, and not seen. With 15 minutes the list of a
   morning at 08:00 has 5 names, with 30 it has 3: the difference is people who
   come online by themselves while the phone is in somebody's hand (75 in 14
   days). The same 30 minutes the cash stop waits.
   Replayed with this code over 24 to 29 December, some 86 drivers with a start
   known: 0 to 7 names at 08:00, 4 to 12 at 10:00 and 6 to 12 at noon, and 22 and
   19 on the Sunday. On 30 December at 10:39 it was 7, none of them seen by Uber's
   live list of the same minute.

   SEEN is any sign of work: online or on a trip in Uber's timeline or its live
   list, or a booking on any channel. A booking only ever clears a driver: none
   is not a sign of anything. What counts is a sign at the start or after it, or
   a block of work that began up to 6 hours before it (99 of 100 starts are not
   earlier than that). The end of last night's shift is neither.

   NOT SEEN IS ONLY SAID WHERE SOMEBODY LOOKED. An account is looked at by
   Uber's timeline up to the last complete check of its fleet (every three
   hours), and by Uber's live list up to its last answer (every two minutes) if
   that list gives the account a status at all. Before one of them has passed the
   start and the 30 minutes, the row is `waiting`: the feed is behind, and that
   says nothing about the driver. The four honest states of api/online_routes.js
   are untouched by all of this.

   NEVER LATE: no start known, away on agreed leave, left us, an account Uber does
   not let work, a driver who works only where nobody says when they came online,
   and a driver who told somebody on the phone today that they are sick or have
   the day off.

   A LIST IS OF ONE DUBAI DAY, like the page. Whoever was due before midnight and
   never came is on the list of the day before (5 starts in 100 are after 18:00,
   and those have been due for hours by then). */
import { planned, shiftTimes, timesOn } from './shift_plan.js';
import { awayBetween } from './away.js';
import { CURRENT_CTE } from '../src/driver_category.js';
import { inFleetSql } from '../src/person_fleet.js';
import { ALIAS_KEY, MERGES } from './identity_map.js';
import { RESULTS } from './public/reach_model.js';
import { dayMonth } from './public/tz.js';
import { dubaiIso } from '../src/util.js';

export const GRACE_MIN = 30;
export const WINDOW = 14;
export const LEAST = 5;
export const RECENT = 3;
export const BREAK_H = 4;
export const LEAD_H = 6;
const H = 36e5; const DAY = 24 * H;
const OFF = new Set(['sick', 'day_off']);

const hhmm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const ms = (t) => (t == null ? null : new Date(t).getTime());
const iso = (t) => (t == null ? null : new Date(t).toISOString());
const apart = (a, b) => { const d = (((a - b) % 1440) + 1440) % 1440; return d > 720 ? d - 1440 : d; };

/** The middle of some minutes of the day, on a clock and to five minutes, and
    whether they are too far apart to be called usual. */
export function usualOf(minutes) {
  let best = 0; let least = Infinity;
  for (const c of minutes) { const s = minutes.reduce((t, x) => t + Math.abs(apart(x, c)), 0); if (s < least) { least = s; best = c; } }
  const off = minutes.map((x) => apart(x, best)).sort((a, b) => a - b); const n = off.length;
  const mid = n % 2 ? off[(n - 1) / 2] : (off[n / 2 - 1] + off[n / 2]) / 2;
  const start = (((Math.round((best + mid) / 5) * 5) % 1440) + 1440) % 1440;
  return { start, varies: minutes.filter((x) => Math.abs(apart(x, start)) <= 90).length * 2 < n };
}

/* Stretches of work from pieces of it, a pause of BREAK_H or more between two. */
function blocksOf(pieces) {
  const out = [];
  for (const p of pieces.filter((x) => x.to >= x.from).sort((a, b) => a.from - b.from)) { const b = out.at(-1); if (b && p.from - b.to < BREAK_H * H) b.to = Math.max(b.to, p.to); else out.push({ from: p.from, to: p.to }); }
  return out;
}
/** The moment a driver was seen for a start, or null. */
export function seenFor(pieces, due) {
  for (const b of blocksOf(pieces)) { if (b.from >= due - LEAD_H * H && b.from < due + DAY - LEAD_H * H) return b.from; if (b.from < due && b.to >= due) return due; }
  return null;
}

/* WHO IS ONE DRIVER: the person record, and two records the reviewed register
   (api/identity_map.js) says are one. Never a name. */
const REGISTER = new Map([...ALIAS_KEY, ...MERGES.map((m) => [m.keep.id, m.key])]);
function groupsOf(accounts, states) {
  const up = new Map(); const top = (x) => { let r = x; while (up.has(r)) r = up.get(r); return r; }; const join = (a, b) => { const x = top(a); const y = top(b); if (x !== y) up.set(x, y); };
  const at = (platform, ext) => `a${platform}|${ext}`;
  for (const a of accounts) join(at(a.platform, a.ext), `p${a.person_id}`);
  for (const a of [...accounts, ...states.map((s) => ({ platform: 'uber', ext: s.ext }))]) { const k = REGISTER.get(a.ext); if (k) join(at(a.platform, a.ext), `r${k}`); }
  const by = new Map(); const get = (platform, ext) => { const k = top(at(platform, ext)); if (!by.has(k)) by.set(k, { persons: new Map(), accounts: [], uber: [], name: null }); return by.get(k); };
  const of = new Map(); const put = (g, platform, ext) => { if (!of.has(`${platform}|${ext}`)) { of.set(`${platform}|${ext}`, g); g.accounts.push(ext); } };
  for (const a of accounts) { const g = get(a.platform, a.ext); put(g, a.platform, a.ext); const p = g.persons.get(a.person_id) || { id: a.person_id, name: a.name, uber: false }; p.uber ||= a.platform === 'uber'; g.persons.set(a.person_id, p); }
  for (const s of states) { const g = get('uber', s.ext); put(g, 'uber', s.ext); g.uber.push(s); g.name ||= s.name; }
  return { groups: [...by.values()], of: (platform, ext) => of.get(`${platform}|${ext}`) };
}

/** Everything the list and the page's rows are made from, for one Dubai day. */
export async function ownStarts(q, { day = null, fleet = null, now = new Date() } = {}) {
  const nowMs = now.getTime(); const today = dubaiIso(now); const on = day || today;
  const D0 = Date.parse(`${on}T00:00:00+04:00`); const lo = iso(D0 - 12 * H); const hi = Math.min(nowMs, D0 + 2 * DAY - LEAD_H * H);
  const [accounts, states, keep] = await Promise.all([
    q(`SELECT i.external_id AS ext, i.platform, i.driver_id::int AS person_id, d.full_name AS name FROM driver_platform_id i JOIN driver d ON d.id = i.driver_id WHERE i.detached_at IS NULL AND i.platform <> 'fms' AND btrim(i.external_id) <> ''`),
    q(`SELECT driver_ext_id AS ext, fleet_id, can_earn, plate, nullif(btrim(full_name), '') AS name FROM driver_platform_state WHERE platform = 'uber' AND coalesce(btrim(driver_ext_id), '') <> ''`),
    fleet ? q(`SELECT d.id::int AS id FROM driver d WHERE ${inFleetSql('d.id', '$2', '$1')}`, [fleet, on]) : null,
  ]);
  const { groups, of } = groupsOf(accounts, states);
  /* Uber's accounts with the driver each belongs to, for the reads by account. */
  const ext = []; const no = []; groups.forEach((g, i) => { for (const a of g.accounts) if (of('uber', a) === g) { ext.push(a); no.push(i); } });
  const [plan, times, hours, worked, left, away, calls, line, checks, live, moves, trips] = await Promise.all([
    planned(q, on, on), shiftTimes(q),
    /* Each driver's starts and the last hour they were online. Two accounts of
       one driver are one clock. One day more than the window is read, so a
       stretch that began the evening before is not cut into a start at midnight. */
    q(`WITH h AS (SELECT w.g, o.hour_start, max(o.online_min) AS m FROM unnest($2::text[], $3::int[]) AS w(ext, g) JOIN driver_online_hour o ON o.platform = 'uber' AND o.driver_ext_id = w.ext
                   WHERE o.day >= $1::date - ${WINDOW + 1} AND o.day < $1::date GROUP BY 1, 2),
            s AS (SELECT g, hour_start, m, coalesce(hour_start - lag(hour_start) OVER (PARTITION BY g ORDER BY hour_start) > interval '${BREAK_H} hours', true) AS begins FROM h)
       SELECT g, max(hour_start + m * interval '1 minute') AS last, array_agg(hour_start + (60 - m) * interval '1 minute' ORDER BY hour_start) FILTER (WHERE begins) AS starts FROM s GROUP BY g`, [on, ext, no]),
    q(`SELECT driver_ext_id AS ext, to_char(max(day), 'YYYY-MM-DD') AS last FROM driver_day WHERE day >= $1::date - ${WINDOW} AND day < $1::date AND trips > 0 AND driver_ext_id IS NOT NULL GROUP BY 1`, [on]),
    q(`WITH t AS (SELECT $1::date AS today), ${CURRENT_CTE} SELECT cur.person_id::int AS id FROM cur LEFT JOIN canc ON canc.person_id = cur.person_id WHERE cur.category = 'cancelled' AND (canc.last_working_day IS NULL OR canc.last_working_day < $1::date)`, [on]),
    awayBetween(q, { from: on }),
    q(`SELECT id::int AS id, person_id::int AS person_id, result, about, words, called_by AS by, called_at, to_char(called_at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI') AS at FROM driver_call WHERE on_day = $1::date AND undone_at IS NULL ORDER BY id`, [on]),
    /* Uber's timeline in half hours: online runs to the next event, a step of a
       trip is a moment. The last word of an account has no next one (`open`). */
    q(`WITH ev AS (SELECT driver_ext_id AS ext, at, kind, status, lead(at) OVER (PARTITION BY driver_ext_id ORDER BY at) AS nx FROM driver_timeline_event
                    WHERE driver_ext_id = ANY($1::text[]) AND at >= $2::timestamptz AND at < $3::timestamptz AND (kind = 'job' OR (kind = 'status' AND status <> '')))
       SELECT ext, min(at) AS a, max(CASE WHEN kind = 'status' THEN coalesce(nx, at) ELSE at END) AS b, bool_or(kind = 'status' AND nx IS NULL) AS open
         FROM ev WHERE kind = 'job' OR status = 'ONLINE' GROUP BY ext, floor(extract(epoch FROM at) / 1800)`, [ext, lo, iso(hi)]),
    q(`SELECT fleet_id, max(finished_at) AS at FROM collection_run WHERE source = 'uber_timeline' AND mode = 'roster' AND status = 'ok' AND window_start <= $1::date AND window_end >= $1::date GROUP BY 1`, [on]),
    q(`SELECT driver_ext_id AS ext, status, status_at, observed_at, plate FROM driver_status_now WHERE platform = 'uber'`),
    q(`SELECT ext, at AS a, nx AS b FROM (SELECT driver_ext_id AS ext, at, status, lead(at) OVER (PARTITION BY driver_ext_id ORDER BY at) AS nx FROM driver_status_event
         WHERE platform = 'uber' AND local_day BETWEEN $1::date - 1 AND $1::date + 1 AND at >= $2::timestamptz AND at < $3::timestamptz) e WHERE status IN ('online', 'ontrip')`, [on, lo, iso(hi)]),
    q(`SELECT driver_ext_id AS ext, platform, requested_at AS a, ended_at AS b FROM trip WHERE platform <> 'fms' AND requested_at >= $1::timestamptz AND requested_at < $2::timestamptz AND coalesce(driver_ext_id, '') <> ''`, [lo, iso(hi)]),
  ]);

  const byPerson = new Map(); for (const g of groups) for (const p of g.persons.keys()) byPerson.set(p, g);
  /* The shift of the day, the earlier one for a driver on both. */
  const shifts = new Map((timesOn(times, on)?.shifts || []).map((s) => [s.code, Number(s.starts.slice(0, 2)) * 60 + Number(s.starts.slice(3, 5))]));
  for (const r of plan) { const at = shifts.get(r.shift); if (at == null) continue; let g = byPerson.get(r.person_id);
    if (!g) { g = { persons: new Map([[r.person_id, { id: r.person_id, name: r.name, uber: false }]]), accounts: [], uber: [], name: r.name }; byPerson.set(r.person_id, g); groups.push(g); }
    if (g.plan == null || at < g.plan) { g.plan = at; g.planPerson = r.person_id; g.planCar = r.plate || null; } }
  for (const h of hours) groups[h.g].hours = h;
  const anyOf = new Map(); for (const g of groups) for (const a of g.accounts) if (!anyOf.has(a)) anyOf.set(a, g);
  for (const w of worked) { const g = anyOf.get(w.ext); if (g && !(g.worked > w.last)) g.worked = w.last; }

  /* EVERY SIGN OF WORK, as pieces of time. */
  const read = new Map(checks.map((c) => [c.fleet_id, ms(c.at)])); const liveOf = new Map(live.map((l) => [l.ext, l])); const fleetOf = new Map(states.map((s) => [s.ext, s.fleet_id]));
  const working = (l) => l?.status === 'online' || l?.status === 'ontrip';
  const push = (platform, r, key, piece) => { const g = of(platform, r.ext); if (g) (g[key] ||= []).push(piece); };
  /* The last word said "online" and nothing came after it: online until the last
     check, or until the live list says the account went offline. */
  const until = (r) => { const l = liveOf.get(r.ext); const t = Math.min(hi, read.get(fleetOf.get(r.ext)) ?? 0); return Math.max(ms(r.b), l?.status === 'offline' && ms(l.status_at) >= ms(r.a) ? Math.min(t, ms(l.status_at)) : t); };
  for (const r of line) push('uber', r, 'online', { from: ms(r.a), to: r.open ? until(r) : ms(r.b) });
  for (const r of moves) push('uber', r, 'online', { from: ms(r.a), to: ms(r.b) ?? Math.max(ms(r.a), working(liveOf.get(r.ext)) ? Math.min(hi, ms(liveOf.get(r.ext).observed_at)) : 0) });
  for (const l of live) if (working(l) && l.status_at && ms(l.status_at) < hi) push('uber', l, 'online', { from: Math.max(ms(l.status_at), ms(lo)), to: Math.min(hi, ms(l.observed_at)) });
  for (const r of trips) push(r.platform, r, 'booked', { from: ms(r.a), to: Math.min(hi, Math.max(ms(r.a), ms(r.b) ?? 0)) });
  const gone = new Set(left.map((r) => r.id)); const awayOf = new Map(away.map((a) => [a.person_id, a])); const callsOf = new Map(); for (const c of calls) callsOf.set(c.person_id, [...(callsOf.get(c.person_id) || []), c]);
  const mine = keep ? new Set(keep.map((r) => r.id)) : null;

  const out = [];
  for (const g of groups) {
    const persons = [...g.persons.values()].sort((a, b) => (b.id === g.planPerson) - (a.id === g.planPerson) || b.uber - a.uber || a.id - b.id); const ids = persons.map((p) => p.id);
    if (mine && !(ids.length ? ids.some((i) => mine.has(i)) : g.uber.some((u) => u.fleet_id === fleet))) continue;
    if (!g.uber.length && !g.hours && g.plan == null) continue; // no Uber account and no plan: not a driver of this page
    const p = { person_id: ids[0] ?? null, account: g.uber[0]?.ext || g.accounts[0] || null, name: persons[0]?.name || g.name, persons: ids };

    const starts = (g.hours?.starts || []).map(ms).filter((t) => t >= D0 - WINDOW * DAY); const lastOn = ms(g.hours?.last);
    p.days = new Set(starts.map((t) => Math.floor((t + 4 * H) / DAY))).size;
    const lastDay = [lastOn == null ? null : dubaiIso(new Date(lastOn - 1)), g.worked || null].filter(Boolean).sort().at(-1) || null; p.last_day = lastDay;
    const fresh = lastDay != null && Date.parse(`${lastDay}T00:00:00+04:00`) >= D0 - RECENT * DAY;
    if (g.plan != null) { p.start = g.plan; p.basis = 'plan'; } else if (p.days >= LEAST && fresh) { const u = usualOf(starts.map((t) => Math.floor((t / 6e4 + 240) % 1440))); p.start = u.start; p.basis = 'usual'; p.varies = u.varies; } else { p.start = null; p.basis = null; p.no_start = lastOn == null ? 'none' : fresh ? 'few' : 'stopped'; }

    /* What was last known of them, whatever the day. */
    const lastOnline = Math.max(0, ...(g.online || []).map((x) => x.to), ...g.uber.map((u) => liveOf.get(u.ext)).filter((l) => l?.status === 'offline' && l.status_at && ms(l.status_at) <= hi).map((l) => ms(l.status_at)), lastOn ?? 0) || null;
    const lastBooked = Math.max(0, ...(g.booked || []).map((x) => x.from)) || null;
    p.last_online_at = iso(lastOnline && Math.min(lastOnline, hi)); p.last_booking_at = iso(lastBooked);

    const canWork = g.uber.filter((u) => u.can_earn !== false);
    /* How far each account that can work was looked at; the least of them counts. */
    const looked = canWork.map((u) => { const l = liveOf.get(u.ext); return Math.max(read.get(u.fleet_id) ?? 0, l?.status ? ms(l.observed_at) ?? 0 : 0); });
    const checked = looked.length ? Math.min(hi, ...looked) : null; p.checked_at = checked ? iso(checked) : null;
    const due = p.start == null ? null : D0 + p.start * 6e4;
    const seen = due == null ? null : seenFor([...(g.online || []), ...(g.booked || [])], due); p.seen_at = iso(seen);
    const said = ids.flatMap((i) => callsOf.get(i) || []).filter((c) => c.about === 'late' || OFF.has(c.result) || (due != null && ms(c.called_at) >= due)).sort((a, b) => a.id - b.id).at(-1) || null;
    p.called = said ? { id: said.id, result: said.result, label: RESULTS.find((r) => r.code === said.result)?.label || said.result, words: said.words, by: said.by, at: said.at } : null;
    const off = ids.map((i) => awayOf.get(i)).find(Boolean);
    p.away_until = off?.to || null;
    p.minutes_late = null;
    if (ids.some((i) => gone.has(i))) p.state = 'left';
    else if (seen != null) p.state = 'seen';
    else if (off) p.state = 'away';
    else if (!canWork.length) p.state = g.uber.length ? 'cannot_work' : 'cannot_see';
    else if (due == null) p.state = 'no_start';
    else if (said && OFF.has(said.result)) p.state = 'not_coming';
    /* On the plan, and in two weeks never online on Uber while driving for
       another channel: nobody would tell us that they came. */
    else if (p.basis === 'plan' && lastOn == null && !g.online && (g.worked || g.booked)) p.state = 'cannot_see';
    else if (nowMs < due + GRACE_MIN * 6e4) p.state = 'to_come';
    else if (!checked || checked < due + GRACE_MIN * 6e4) p.state = 'waiting';
    else { p.state = 'late'; if (on === today) p.minutes_late = Math.floor((nowMs - due) / 6e4); }
    p.start_at = p.start == null ? null : hhmm(p.start);
    /* The car of the plan, or the one Uber lists beside this driver now: not a
       car anybody saw them in. */
    p.plate = g.planCar || g.uber.map((u) => liveOf.get(u.ext)?.plate || u.plate).find(Boolean) || null; p.plate_from = p.plate ? (g.planCar ? 'plan' : 'uber') : null;
    out.push({ ...p, accounts: g.accounts });
  }
  /* A record of past hours that holds nobody at all is a record that is not
     there yet, and that is not something to say of a driver. */
  return { day: on, today, now: iso(nowMs), people: out, planned: plan.length > 0, no_record: !hours.length };
}

/* Not rung yet first, then the longest late; who said they will not come is a
   list of its own. */
const order = (a, b) => Boolean(a.called) - Boolean(b.called) || (b.minutes_late ?? 0) - (a.minutes_late ?? 0) || a.start.localeCompare(b.start) || String(a.name).localeCompare(String(b.name));
const rowOf = (p) => ({ person_id: p.person_id, account: p.account, name: p.name, start: p.start_at, basis: p.basis, varies: Boolean(p.varies), days: p.basis === 'usual' ? p.days : null, minutes_late: p.minutes_late,
  last_online_at: p.last_online_at, last_booking_at: p.last_booking_at, checked_at: p.checked_at, plate: p.plate, plate_from: p.plate_from, called: p.called });
/** The late list and its counts, from ownStarts(). */
export function lateOf(d) {
  const of = (s) => d.people.filter((p) => p.state === s); const rows = of('late').map(rowOf).sort(order);
  const none = of('no_start'); const why = (k) => none.filter((p) => p.no_start === k).length;
  return { day: d.day, now: d.now, grace_min: GRACE_MIN, count: rows.length, to_call: rows.filter((r) => !r.called).length,
    /* Everybody whose start is known and who is not off today; the people with
       none, and why. */
    known: d.people.filter((p) => p.basis && ['seen', 'late', 'to_come', 'waiting', 'not_coming'].includes(p.state)).length, unknown: none.length,
    unknown_why: { few: why('few'), stopped: why('stopped'), none: why('none') }, no_record: d.no_record, planned: d.planned,
    seen: d.people.filter((p) => p.basis && p.state === 'seen').length, to_come: of('to_come').length, waiting: of('waiting').length, away: of('away').length, cannot_see: of('cannot_see').length,
    not_coming: of('not_coming').map(rowOf).sort((a, b) => a.start.localeCompare(b.start)), rows };
}

/** A driver's own start in words, for a list and for a file, and why there is
    none. Never a reason that is not the true one. */
export const BASIS = { plan: 'planned', usual: 'usually' };
export function noStartWords(p, noRecord = false) {
  if (p.no_start === 'few') return `Online on ${p.days} of the last ${WINDOW} days. A usual start needs ${LEAST}.`;
  if (p.no_start === 'stopped') return `Last worked on ${dayMonth(p.last_day)}, more than ${RECENT} days before.`;
  if (p.no_start === 'none') return noRecord ? 'The record of past hours is not in yet.' : `Not online on Uber in the ${WINDOW} days before.`;
  return null;
}
/** What each row of GET /api/online-time says of its driver, by Uber account. */
export function ownRows(d) {
  const by = new Map(); for (const p of d.people) for (const a of p.accounts) if (!by.has(a)) by.set(a, p);
  return (accounts) => { const p = accounts.map((a) => by.get(a)).find(Boolean);
    return { person_id: p?.person_id ?? null, own_start: p?.start_at ?? null, own_basis: p?.basis ?? null, own_varies: Boolean(p?.varies), own_state: p?.state ?? 'no_start', own_minutes_late: p?.minutes_late ?? null,
      own_start_why: p?.basis ? null : p ? noStartWords(p, d.no_record) : 'We do not know this driver\u2019s starts.' }; };
}

/** Who is late now: { day, count, known, unknown, rows }. My shift asks this. */
export async function lateNow(q, { fleet = null, now = new Date() } = {}) {
  return lateOf(await ownStarts(q, { fleet, now }));
}
