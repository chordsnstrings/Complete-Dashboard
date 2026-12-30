/* BLOCK UBER CASH TRIPS: who holds more cash than the limit, who is blocked, who
   may take cash again. Read by the page (api/cash_stop_routes.js) and by the To
   do list (todoItems below), so the two say one number.
   ─────────────────────────────────────────────────────────────────────────
   CASHSTOP (FIX-STATUS), 2026-12-29. The operator: "1000 aed total cash trip, it
   should stop but we don't have access, so let's put a todo list for blocking
   uber cash trip to the operations when it goes above 1000". Uber documents a
   cash block for one driver (docs/COVERAGE.md) and has not opened it to us, so a
   person sets it in Uber's portal and says so here.

   WHAT COUNTS is the cash fares part of the Cash held page's own figure
   (`fares_held`, api/cash_held.js): every cash fare of the driver, whichever
   platform it was on, less card-machine payments and hand-ins. A cash advance is
   not a fare ("total cash trip"): with it in, a driver given AED 1,500 in advance
   was to be blocked after one fare of 20, for as long as the advance ran. The block only stops Uber's cash trips; `also` names the other
   platforms a driver takes cash on, because 74 of the 101 drivers with Uber cash did in
   the 30 days to 2026-12-29.

   THE FOUR LISTS, one driver on one of them:
     block    above the limit, and nobody said that Uber cash is blocked;
     look     blocked, still above the limit, and a cash trip on Uber more than
              half an hour after it: the block may not be on;
     allow    blocked, and back at the limit or under it;
     waits    blocked and still above the limit: the cash has to come in.
   Only a driver who took cash on Uber in these 30 days is asked about, and not one
   who has left, unless they took cash on Uber after their last working day.

   WHICH FLEET: where the latest cash trip on Uber was. Each fleet has its own Uber
   portal; a driver with cash in both is named under the later one, and `other` says
   where else.

   A BLOCKED DRIVER IS NOT FORGIVEN BY TIME. The 30 days of everybody else would
   let the cash of the block grow old and drop out, and the driver would be "back
   under the limit" having handed in nothing. Theirs is counted from the 30 days
   before the block until a hand-in or a count is recorded.

   CASH OPERATIONS TOOK AND ACCOUNTS HAS NOT ACCEPTED (api/cash_taken.js) changes no
   list. It is not received until it is accepted: a driver above the limit stays to
   be blocked, and a blocked one is not offered to be allowed again, on the word of
   one person about notes nobody else has counted. The row says that it was taken
   and waits (`taken`), so nobody asks the driver a second time. Accepted, it is an
   ordinary hand-in, the figure falls, and the driver is on "allow again" by itself.

   THE APP CANNOT READ THE BLOCK BACK. What it knows is what a person pressed and
   which trips came after. A trip booked before the block may still be driven, so
   the first half hour after it is not held against anybody. */
import { cashHeld, heldSince } from './cash_held.js';
import { CURRENT_CTE } from '../src/driver_category.js';
import { takenWaiting } from './cash_taken.js';
import { get } from '../src/settings.js';
import { dubaiIso } from '../src/util.js';

export const LIMIT_KEY = 'UBER_CASH_STOP_AED';
export const LIMIT = 1000;
/** Whole dirhams, "1,000" too. parseInt would read that as 1 and put everybody on
    the list; anything that is no amount leaves the operator's own limit standing. */
export function limitOf(v = get(LIMIT_KEY, '')) {
  const s = String(v ?? '').replace(/^\s*AED/i, '').replace(/[\s,]/g, '');
  return /^\d{1,7}(\.\d{1,2})?$/.test(s) && Number(s) >= 1 ? Number(s) : LIMIT;
}
export const GRACE_MIN = 30;
const DAYS = 30;
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const at = (c) => `to_char(${c} AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD HH24:MI')`;
const OPEN = 'allowed_at IS NULL AND undone_at IS NULL';

/** The first day of the present run above the limit. */
export function aboveSince(byDay, limit, opening = null) {
  let on = null; let i = byDay.length - 1;
  for (; i >= 0 && byDay[i].held > limit; i -= 1) on = byDay[i].day;
  /* above it by the count itself: since the day somebody counted the cash */
  return i < 0 && opening && opening.amount > limit ? opening.on : on;
}

/** The cash fares a driver still held at the end of each day: the day's figure
    less the cash advanced up to it, as `fares_held` is for the last of them. */
export function faresByDay(x) {
  let given = 0; return x.by_day.map((d) => { given += d.advanced; return { day: d.day, held: Math.round(Math.max(0, d.with_driver - Math.max(0, given)) * 100) / 100 }; });
}

/** Which list a driver is on, or null. */
export const stateOf = ({ held, limit, stop, after }) => (stop ? (held <= limit ? 'allow' : after ? 'look' : 'waits') : held > limit ? 'block' : null);

export async function cashStops(q, { today = dubaiIso(), limit = limitOf(), cash = null } = {}) {
  const [{ held, answer }, stops, gone] = await Promise.all([
    cash ? cash() : cashHeld(q, { from: plus(today, 1 - DAYS), to: today, today }),
    q(`SELECT s.id::int AS id, s.person_id::int AS person_id, d.full_name AS name, s.fleet_id, s.limit_aed::float AS limit_aed, s.held_aed::float AS held_aed, s.blocked_by, ${at('s.blocked_at')} AS blocked_at, s.checked_by, ${at('s.checked_at')} AS checked_at,
          coalesce(s.checked_at, s.blocked_at) AS from_at FROM cash_stop s LEFT JOIN driver d ON d.id = s.person_id WHERE s.allowed_at IS NULL AND s.undone_at IS NULL`),
    q(`WITH t(today) AS (SELECT $1::date), ${CURRENT_CTE} SELECT person_id::int AS id, to_char(coalesce(last_working_day, effective_from), 'YYYY-MM-DD') AS last FROM cur WHERE category = 'cancelled' AND coalesce(last_working_day, effective_from) < $1::date`, [today]),
  ]);
  /* A block of an earlier day: the cash is counted from the 30 days before it, or
     it would leave the figure by growing old (heldSince says why). */
  const since = await heldSince(q, new Map(stops.filter((s) => s.blocked_at.slice(0, 10) < today).map((s) => [s.person_id, plus(s.blocked_at.slice(0, 10), 1 - DAYS)])), { to: today });
  /* Uber's cash trips after each block, asked only where there is one. */
  const after = new Map();
  if (stops.length) {
    const from = stops.map((s) => new Date(s.from_at)).sort((a, b) => a - b)[0].toISOString();
    for (const r of await q(`SELECT s.person_id::int AS person_id, count(*)::int AS trips, ${at('max(c.requested_at)')} AS last_at
          FROM trip_cash c JOIN driver_platform_id i ON i.platform = c.platform AND i.external_id = c.driver_ext_id AND i.detached_at IS NULL
          JOIN cash_stop s ON s.person_id = i.driver_id AND s.${OPEN.replace(' AND ', ' AND s.')}
         WHERE c.platform = 'uber' AND c.requested_at > $1::timestamptz AND c.requested_at > coalesce(s.checked_at, s.blocked_at) + interval '${GRACE_MIN} minutes' GROUP BY 1`, [from])) after.set(r.person_id, { trips: r.trips, last_at: r.last_at });
  }
  const stopOf = new Map(stops.map((s) => [s.person_id, s])); const left = new Map(gone.map((g) => [g.id, g.last]));
  const rows = []; const seen = new Set(); let leftOver = 0;
  const from = plus(today, 1 - DAYS); const uberOf = (id) => held.uber.get(id) || [];
  const hasLeft = (id) => left.has(id) && !((uberOf(id)[0]?.last || '') > left.get(id));
  const row = (p, stop) => ({ person_id: p.person_id, name: p.name, fleet_id: p.fleet_id, other: p.other, held: p.held, since: p.since, last_cash_day: p.last, also: p.also, last_hand_in: p.hand,
    state: stateOf({ held: p.held, limit, stop, after: after.get(p.person_id) }), after: after.get(p.person_id) || null,
    stop: stop ? { id: stop.id, by: stop.blocked_by, at: stop.blocked_at, limit: stop.limit_aed, held: stop.held_aed, checked_by: stop.checked_by, checked_at: stop.checked_at } : null });
  const people = new Map(held.people.map((x) => [Number(x.person_id), x]));
  for (const [id, x] of since) people.set(id, { ...x, name: x.name || stopOf.get(id).name });
  for (const [id, x] of people) {
    const stop = stopOf.get(id) || null; const above = x.fares_held > limit; const uber = uberOf(id).filter((f) => f.last >= from);
    if (hasLeft(id)) { if (above) leftOver += 1; seen.add(id); continue; }
    if (!stop && (!above || !uber.length)) continue;
    seen.add(id); const took = x.by_day.filter((d) => d.trips > 0);
    rows.push(row({ person_id: id, name: x.name, fleet_id: uber[0]?.fleet_id || stop?.fleet_id || x.fleet_id || null, other: uber[1] || null, held: x.fares_held, since: above ? aboveSince(faresByDay(x), limit, x.opening == null ? null : { on: x.start_on, amount: x.opening }) : null, last: took.at(-1)?.day || null, also: x.platforms.filter((p) => p !== 'uber'), hand: x.last_hand_in }, stop));
  }
  /* Blocked, and no cash of theirs is left on record at all: allow it again. */
  for (const s of stops) if (!seen.has(s.person_id) && !hasLeft(s.person_id)) rows.push(row({ person_id: s.person_id, name: s.name, fleet_id: s.fleet_id, other: null, held: 0, since: null, last: null, also: [], hand: null }, s));
  const taken = rows.length ? await takenWaiting(q) : new Map(); for (const r of rows) r.taken = taken.get(r.person_id) || null;
  const order = { block: 0, look: 1, allow: 2, waits: 3 };
  rows.sort((a, b) => order[a.state] - order[b.state] || String(a.since || '9').localeCompare(String(b.since || '9')) || String(a.name || '').localeCompare(String(b.name || '')));
  /* Cash on an account that is linked to nobody is in no driver's figure: said, not how much. */
  return { today, limit, rows, left_over: leftOver, unlinked: held.unplaced_cash > 0, at_most: answer.at_most, at_most_reasons: answer.at_most_reasons, start_note: answer.start_note };
}

/** The cash of a few drivers now, for the row that says somebody blocked them. */
export async function heldNow(q, today) {
  const { held } = await cashHeld(q, { from: plus(today, 1 - DAYS), to: today, today });
  return new Map(held.people.map((x) => { const f = held.uber.get(Number(x.person_id)) || []; return [Number(x.person_id), { held: x.fares_held, fleet_id: f[0]?.fleet_id || x.fleet_id }]; }));
}

/* ── the To do list ─────────────────────────────────────────────────────── */
export async function todoItems(q, { today, fleet = null, cash = null } = {}) {
  const d = await cashStops(q, { today, cash }); const mine = d.rows.filter((r) => !fleet || r.fleet_id === fleet);
  const of = (s) => mine.filter((r) => r.state === s); const n = (k, one, many) => `${k.toLocaleString('en-US')} ${k === 1 ? one : many}`;
  const block = of('block'); const look = of('look'); const allow = of('allow'); const first = block.map((r) => r.since).filter(Boolean).sort()[0] || null;
  const owners = ['OPS', 'DSP']; const limit = `AED ${d.limit.toLocaleString('en-US')}`;
  return [
    block.length && { key: 'cash-stop:block', kind: first && first < today ? 'late' : 'today', count: block.length, owners, href: ['cash-stop'], due: null, oldest: first,
      text: `${n(block.length, 'driver holds', 'drivers hold')} more than ${limit} in cash. Block Uber cash trips for ${block.length === 1 ? 'them' : 'each of them'} in Uber.` },
    look.length && { key: 'cash-stop:look', kind: 'late', count: look.length, owners, href: ['cash-stop'], due: null, oldest: look.map((r) => r.stop.at.slice(0, 10)).sort()[0],
      text: `${n(look.length, 'driver', 'drivers')} took cash on Uber after ${look.length === 1 ? 'the' : 'their'} block. Look in Uber whether ${look.length === 1 ? 'it is' : 'each block is'} on.` },
    allow.length && { key: 'cash-stop:allow', kind: 'waiting', count: allow.length, owners, href: ['cash-stop'], due: null, oldest: null,
      text: `${n(allow.length, 'blocked driver is', 'blocked drivers are')} back at ${limit} or less. Allow Uber cash trips again.` },
  ].filter(Boolean);
}
