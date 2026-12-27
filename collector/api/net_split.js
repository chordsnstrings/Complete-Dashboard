/* NET REVENUE PER DRIVER AND PER CAR — the fleet's own figure, split.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md stage 2; docs/REVAMP-PLAN.md R2 and its last section.

   WHAT WAS WRONG. The fleet had one Net Revenue (whereStatement in
   api/where_money_routes.js: Where the money is and the Income Statement both
   read it) and every per-driver and per-car page had another idea of money:
   Revenue per car and driver added Uber's weekly payout to the hotel's gross
   fares, the car list added Uber's statement net to Bolt's gross fares, and
   neither column added up to anything the finance pages show. A page that
   says a car earned AED 9,000 and a fleet page that says AED 400,000 could
   not be checked against each other at all.

   WHAT THIS DOES. It takes the fleet's figure as given and places every
   dirham of it on the trip, the driver-day or the fleet-day it came from:

     Gross Revenue        the trip's own fare.
     Platform Commission  Uber: the fee on the trip. Bolt and Yango: the
                          trip's own commission, or the share the platform kept
                          over these dates where it sent none — the SAME SQL
                          the fleet figure uses (COMMISSION_CTES).
     VAT on it (Uber)     filed per fleet per day; shared over that day's trips
                          by the fee each one carried, which is what it is VAT on.
     Tips, tolls          Uber: each driver's daily statement. Bolt: the order.
                          Yango: the ledger line, on its order's trip.
     Refunds (Uber)       filed for the whole fleet. The tolls the drivers'
                          statements name are placed; the rest is not, because
                          nothing says whose it is.

   A driver's own line (a tip, a toll) goes on the cars he drove that day on
   that platform, by the fares each car took.

   WHAT CANNOT BE PLACED IS SAID, NEVER SPREAD. "Not placed on any driver" and
   "Not placed on any car" carry it, line by line with its true reason: a trip
   that names no driver, a refund Uber files for the fleet. So

       every driver + Not placed on any driver = the fleet's Net Revenue
       every car    + Not placed on any car    = the fleet's Net Revenue

   to the fils, on every window and under every filter. The arithmetic is in
   whole fils: each line is rounded by largest remainder so that its parts add
   up to it, and a fils of rounding is a line of its own rather than a
   difference nobody can explain. test/net_split.test.mjs holds it.

   ONE PERSON IS ONE ROW, by the rule the product already has: the person spine
   (driver_platform_id), then the merge register's stored person_key, then the
   account. personKeyer below is that rule, moved out of
   api/economics_routes.js so both read one copy.

   AGAINST ONE DRIVER'S STATEMENT (/api/driver/money-statement). The two are the
   same figure to the fils. Until 2026-12-25 the statement took no VAT off
   Uber's fee, because Uber files that VAT per fleet, so a driver had one Net
   Revenue on the Drivers page and a larger one on his own Earnings and Money
   tabs, apart by his share of it. The statement now reads his share, and the
   fils each line was rounded to, from here (makePersonLines below).

   HOW TO READ IT. makeNetSplit({ q, F, W }) gives netSplit(p), p = range(req).
   split.drivers and split.cars are { rows, not_placed, by }. The API serves them
   at /api/money/split/drivers and /api/money/split/cars (?daily=1 adds each
   row's days), and /api/economics/drivers and /api/economics/assets
   puts the same money on the richer rows of those two ledgers
   (api/net_ledgers.js). */
import { HAS_FARE_SQL, UBER_FEE_SQL, COMPLETED_SQL } from './income_sql.js';
import { COMMISSION_CTES } from '../src/driver_tiers.js';
import { dubaiToday } from '../src/card_notes.js';
import { makeWhereStatement } from './where_money_routes.js';
import { personNames } from './person_names.js';
import { currentFleetScope } from '../src/fleet_scope.js';

/* ── fils ───────────────────────────────────────────────────────────────── */
export const fils = (aed) => Math.round((Number(aed) || 0) * 100);
export const aedOf = (f) => (f == null ? null : Math.round(f) / 100);

/** AED amounts → whole fils that add up to `total` fils (their own rounded sum
    when none is given): floor each, then one fils to the largest remainders. */
export function toFils(values, total = null) {
  const raw = values.map((v) => (Number(v) || 0) * 100);
  const want = total == null ? Math.round(raw.reduce((a, v) => a + v, 0)) : total;
  /* A value that is whole fils already (almost all are) is left alone: 1e-6
     takes off the float noise of 12.34 * 100. */
  const out = raw.map((v) => (Math.abs(v - Math.round(v)) < 1e-6 ? Math.round(v) : Math.floor(v)));
  let left = want - out.reduce((a, v) => a + v, 0);
  if (!left) return out;
  const order = raw.map((v, i) => [v - out[i], i]).sort((a, b) => (left > 0 ? b[0] - a[0] : a[0] - b[0]) || a[1] - b[1]);
  const step = Math.sign(left);
  for (let k = 0; left && order.length; k = (k + 1) % order.length) { out[order[k][1]] += step; left -= step; }
  return out;
}

/** `total` fils over weights, exactly. No weight at all: null (nothing to share by). */
export function shareFils(total, weights) {
  const w = weights.map((x) => Math.abs(Number(x) || 0));
  const all = w.reduce((a, x) => a + x, 0);
  if (!all) return null;
  return toFils(w.map((x) => (total * x) / all / 100), total);
}

/* ── who is one person ──────────────────────────────────────────────────── */
/** The people key of an account: the person spine, then the stored merge
    register, then the account itself — never a spelling of a name (CAL-R2,
    CAL-K3; the reasoning is in api/economics_routes.js). An account filed
    against two persons is held by neither. */
export function personKeyer(spine) {
  const of = new Map();
  for (const x of spine) {
    if (!x.external_id) continue;
    of.set(x.external_id, of.has(x.external_id) && of.get(x.external_id) !== x.person ? null : x.person);
  }
  const keyOf = (id, personKey) => {
    const sp = id ? of.get(id) : null;
    if (sp) return `p:${sp}`;
    const pk = String(personKey || '').trim();
    if (pk) return `k:${pk}`;
    return id ? `id:${id}` : null;
  };
  return keyOf;
}

/* ── the arithmetic ─────────────────────────────────────────────────────── */
export const LINES = Object.freeze(['gross', 'fee', 'vat', 'tips', 'tolls', 'refunds']);
const blank = () => ({ gross: 0, fee: 0, vat: 0, tips: 0, tolls: 0, refunds: 0 });
export const netOf = (c) => LINES.reduce((a, k) => a + c[k], 0);

/* Why a line of the fleet's figure is on no driver and no car. */
const REST_WHY = {
  uber: {
    gross: 'fares in the fleet total that are on no trip read here',
    fee: 'Uber’s commission in the fleet’s daily totals that is on no trip read here yet',
    vat: 'VAT on Uber’s commission for days that have no trip with a commission on it',
    tips: 'tips on Uber’s fleet statement that no driver’s statement names',
    refunds: 'refunds and expenses Uber files for the whole fleet, after the tolls each driver’s statement names',
  },
  other: {
    gross: 'fares in the fleet total that are on no trip read here',
    fee: 'commission in the fleet total that is on no trip read here',
    tips: 'tips in the fleet total that name no driver', tolls: 'tolls in the fleet total that name no driver',
  },
};

/** The split, from what was read. Pure.
    top      whereStatement().top — the fleet figure, by platform
    cells    [{platform, fleet, day, acct, person_key, name, plate, bookings,
              trips, no_fare, no_fee (priced by Uber, its commission not filed),
              km, fares, fee, off}] one per account, car and day
    lines    [{platform, fleet, day, acct, plate?, tips, tolls}] a driver's own
    vatDays  [{fleet, day, taxes}] Uber's, for the days its statement covers
    keyOf    personKeyer(spine) */
/* A trip, tip or toll's own place: platform, fleet, day, account and car. */
const seatKey = (x) => [x.platform, x.fleet, x.day, x.acct || '', x.plate || ''].join('|');
const into = (map, k, v) => { const l = map.get(k); if (l) l.push(v); else map.set(k, [v]); };
export function assembleSplit({ top, cells = [], lines = [], vatDays = [], keyOf = personKeyer([]), names = new Map() }) {
  const atoms = [];
  const at = new Map();
  const atom = (c) => {
    const k = c.k || seatKey(c);
    let a = at.get(k);
    if (!a) {
      a = { platform: c.platform, fleet: c.fleet, day: c.day, acct: c.acct || null, plate: c.plate || null,
        person_key: acctKey.get(c.acct) || null, name: c.name || null, bookings: 0, trips: 0, no_fare: 0, no_fee: 0, km: 0, ...blank() };
      at.set(k, a); atoms.push(a);
    }
    if (!a.name && c.name) a.name = c.name;
    return a;
  };
  /* ONE ACCOUNT IS ONE PERSON OVER THE WHOLE READ. person_key is the folded
     name on each row, and an account the person spine does not hold is keyed
     on it: the review of 2026-12-25 gave one such account two spellings of his
     name on two days and got two rows here, while /api/economics/drivers,
     which reads one key per account, had one. So the account's key is settled
     once (the largest, as that ledger's max()), its trips before its tips. */
  const acctKey = new Map();
  for (const list of [cells, lines]) {
    const here = new Map();
    for (const c of list) if (c.acct && c.person_key && !acctKey.has(c.acct) && c.person_key > (here.get(c.acct) || '')) here.set(c.acct, c.person_key);
    for (const [k, v] of here) acctKey.set(k, v);
  }
  const own = cells.map(atom);
  for (let i = 0; i < cells.length; i++) { const c = cells[i]; const a = own[i]; a.bookings += c.bookings || 0; a.trips += c.trips || 0; a.no_fare += c.no_fare || 0; a.no_fee += c.no_fee || 0; a.km += Number(c.km) || 0; }
  /* fares, Uber's fee, Bolt's and Yango's commission: each a column rounded
     as a whole per platform, so the column adds up to its own total. */
  const platforms = [...new Set([...cells.map((c) => c.platform), ...(top.by_platform || []).map((b) => b.platform)])];
  for (const p of platforms) {
    const mine = []; for (let i = 0; i < cells.length; i++) if (cells[i].platform === p) mine.push(i);
    toFils(mine.map((i) => cells[i].fares)).forEach((v, j) => { own[mine[j]].gross += v; });
    toFils(mine.map((i) => (p === 'uber' ? cells[i].fee : -(Number(cells[i].off) || 0)))).forEach((v, j) => { own[mine[j]].fee += v; });
  }
  /* Uber's VAT, fleet-day by fleet-day, by the fee on each trip. */
  const uberFD = new Map();
  for (const a of atoms) if (a.platform === 'uber') into(uberFD, `${a.fleet}|${a.day}`, a);
  const vat = toFils(vatDays.map((v) => v.taxes));
  vatDays.forEach((v, i) => {
    const mine = uberFD.get(`${v.fleet}|${v.day}`) || [];
    const parts = mine.length ? shareFils(vat[i], mine.map((a) => a.fee)) : null;
    if (parts) parts.forEach((x, j) => { mine[j].vat += x; });
  });
  /* A driver's own tips and tolls, onto the cars he drove that day. */
  const byDriverDay = new Map();
  for (const a of atoms) {
    if (!a.acct) continue;
    into(byDriverDay, `${a.platform}|${a.fleet}|${a.day}|${a.acct}`, a);
  }
  for (const p of platforms) {
    /* Tips and tolls the fleet's figure does not hold are not in it, so there
       is nothing of them to place (Bolt with no order at all). */
    const held = (top.by_platform || []).find((b) => b.platform === p);
    if (!held || held.tips == null) continue;
    const mine = lines.filter((l) => l.platform === p);
    for (const what of ['tips', 'tolls']) {
      const v = toFils(mine.map((l) => l[what]));
      mine.forEach((l, i) => {
        if (!v[i]) return;
        if (l.plate) { atom(l)[what] += v[i]; return; }
        const cars = byDriverDay.get(`${l.platform}|${l.fleet}|${l.day}|${l.acct}`) || [];
        const parts = cars.length ? (shareFils(v[i], cars.map((a) => a.gross)) || shareFils(v[i], cars.map((a) => a.bookings))) : null;
        if (parts) parts.forEach((x, j) => { cars[j][what] += x; });
        else atom({ ...l, plate: null })[what] += v[i];
      });
    }
  }

  /* What of the fleet's own lines is on none of those trips and drivers. */
  const rest = [];
  const unmeasured = new Map();
  for (const b of top.by_platform || []) {
    const p = b.platform;
    if (b.earned == null) { unmeasured.set(p, b.absent_reason || 'not measured for these dates'); continue; }
    const mine = atoms.filter((a) => a.platform === p);
    const placed = (k) => mine.reduce((s, a) => s + a[k], 0);
    const want = p === 'uber'
      ? { gross: fils(b.riders_paid), fee: fils(b.fee_parts?.service_fee), vat: fils(b.fee_parts?.vat_on_fee), tips: fils(b.tips), refunds: fils(b.refunds) }
      : { gross: fils(b.riders_paid), fee: fils(b.fee), tips: fils(b.tips), tolls: fils(b.tolls) };
    let stated = 0;
    for (const [k, v] of Object.entries(want)) {
      stated += v;
      const short = v - placed(k) - (p === 'uber' && k === 'refunds' ? placed('tolls') : 0);
      if (short) rest.push({ platform: p, line: k, fils: short, why: (REST_WHY[p] || REST_WHY.other)[k] });
    }
    const round = fils(b.earned) - stated;
    if (round) rest.push({ platform: p, line: 'rounding', fils: round, why: 'rounding each line to the fils' });
  }
  const restFils = rest.reduce((a, r) => a + r.fils, 0);

  const fold = (keyFor, label) => {
    const out = new Map();
    const loose = { ...blank(), bookings: 0, trips: 0, no_fare: 0, tipsOnly: 0 };
    const placedOn = new Map();
    for (const a of atoms) {
      const key = keyFor(a);
      if (key != null) {
        const x = placedOn.get(a.platform) || { ...blank(), bookings: 0, trips: 0, km: 0 };
        for (const k of [...LINES, 'bookings', 'trips', 'km']) x[k] += a[k];
        placedOn.set(a.platform, x);
      }
      if (key == null) {
        for (const k of LINES) if (!unmeasured.has(a.platform)) loose[k] += a[k];
        loose.bookings += a.bookings; loose.trips += a.trips; loose.no_fare += a.no_fare;
        if (!a.bookings && !unmeasured.has(a.platform)) loose.tipsOnly += netOf(a);
        continue;
      }
      let r = out.get(key);
      if (!r) { r = { key, ...blank(), bookings: 0, trips: 0, no_fare: 0, km: 0, days: new Map(), accts: new Map(), plates: new Map(), platforms: new Map(), absent: null }; out.set(key, r); }
      r.bookings += a.bookings; r.trips += a.trips; r.no_fare += a.no_fare; r.km += a.km;
      if (a.acct) r.accts.set(a.acct, (r.accts.get(a.acct) || 0) + a.bookings);
      if (a.plate) r.plates.set(a.plate, (r.plates.get(a.plate) || 0) + a.bookings);
      if (a.name && String(a.name).length > String(r.name || '').length) r.name = a.name;
      const d = r.days.get(a.day) || { net: 0, bookings: 0, gross: 0 };
      d.bookings += a.bookings; d.gross += a.gross;
      if (unmeasured.has(a.platform)) { if (a.gross) r.absent = unmeasured.get(a.platform); } else {
        for (const k of LINES) r[k] += a[k];
        d.net += netOf(a);
        r.platforms.set(a.platform, (r.platforms.get(a.platform) || 0) + netOf(a));
      }
      if (!r.platforms.has(a.platform)) r.platforms.set(a.platform, null);
      r.days.set(a.day, d);
    }
    const looseNet = LINES.reduce((s, k) => s + loose[k], 0);
    const what = label === 'driver'
      ? [{ platform: null, line: 'no_driver', fils: looseNet - loose.tipsOnly, why: `${loose.bookings} booking${loose.bookings === 1 ? '' : 's'} that name no driver` }]
      : [{ platform: null, line: 'no_car', fils: looseNet - loose.tipsOnly, why: `${loose.bookings} booking${loose.bookings === 1 ? '' : 's'} that name no car` },
        { platform: null, line: 'no_car_that_day', fils: loose.tipsOnly, why: 'tips and tolls of drivers with no trip on that platform that day, so no car to place them on' }];
    if (label === 'driver' && loose.tipsOnly) what.push({ platform: null, line: 'no_driver_line', fils: loose.tipsOnly, why: 'tips and tolls that name no driver' });
    const parts = [...what.filter((x) => x.fils), ...rest];
    return { by: label, placedOn,
      rows: [...out.values()].sort((a, b) => netOf(b) - netOf(a) || (a.key < b.key ? -1 : 1)),
      not_placed: { fils: looseNet + restFils, bookings: loose.bookings, trips: loose.trips, no_fare: loose.no_fare, parts } };
  };
  const drivers = fold((a) => (a.acct ? keyOf(a.acct, a.person_key) : null), 'driver');
  const cars = fold((a) => a.plate || null, 'car');
  for (const r of drivers.rows) {
    const pid = r.key.startsWith('p:') ? r.key.slice(2) : null;
    /* One name per person, on every page (api/person_names.js). */
    if (pid && names.get(pid)) r.name = names.get(pid);
  }
  return { fleet: { fils: top.earned == null ? null : fils(top.earned), absent_reason: top.earned == null ? (top.earned_absent_reason || 'not measured for these dates') : null, top },
    drivers, cars, atoms, unmeasured, keyOf };
}

/* ── the read ───────────────────────────────────────────────────────────── */
const ACCT = (a = 't') => `coalesce(nullif(btrim(${a}.driver_ext_id), ''), CASE WHEN coalesce(btrim(${a}.driver_name), '') <> '' THEN 'name:' || ${a}.person_key END)`;
const PLATE = (a = 't') => `nullif(${a}.plate, '')`;
const DAY = (a = 't') => `to_char((${a}.requested_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD')`;
const SPAN = (col, f = '$1', t = '$2') => `${col} >= (${f}::date::timestamp AT TIME ZONE 'Asia/Dubai') AND ${col} < ((${t}::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')`;
const PRICE_OF = (k) => `(CASE WHEN o.raw->'order_price'->>'${k}' ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (o.raw->'order_price'->>'${k}')::numeric END)`;
const num = (v) => (v == null ? 0 : Number(v));

/* One person's own completed trips in [from, to], newest first: the trips the
   split above counts for him, by the same account rule, so the list on his own
   page (api/me_routes.js) has as many lines as his pay has trips. Accounts of
   his only: an account filed under two people is nobody's here, as in
   personKeyer, and a name is never enough. */
export async function tripsOf(q, { person, from, to }) {
  return q(`WITH mine AS (SELECT p.external_id AS acct FROM driver_platform_id p WHERE p.driver_id = $1::bigint AND p.detached_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM driver_platform_id o WHERE o.external_id = p.external_id AND o.detached_at IS NULL AND o.driver_id <> p.driver_id))
    SELECT t.platform, t.external_id, t.plate, to_char((t.requested_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day, to_char(t.requested_at AT TIME ZONE 'Asia/Dubai', 'HH24:MI') AS time,
           t.distance_km::float AS km, CASE WHEN ${HAS_FARE_SQL('t.')} THEN t.price::float END AS fare, t.price IS NULL AS waits, lower(t.payment_type) AS paid_by
      FROM trip t WHERE t.platform <> 'fms' AND ${SPAN('t.requested_at', '$2', '$3')} AND ${COMPLETED_SQL('t.status')} AND ${ACCT()} IN (SELECT acct FROM mine)
     ORDER BY t.requested_at DESC, t.external_id`, [person, from, to]);
}

export async function readSplit(q, p, fleetTop, today = dubaiToday()) {
  const [from, to, platform, fleet] = p;
  const tripTo = to < today ? to : today;
  const want = (x) => platform == null || platform === x;
  const none = Promise.resolve([]);
  const [top, trips, off, vat, uberLines, boltLines, yangoLines, spine, people] = await Promise.all([
    fleetTop,
    /* One row per account, car and day. Uber's fee is read off each trip's
       raw, as the roll-up reads it, in a subquery held apart by OFFSET 0 so
       the grouping sorts a number and not raw (src/rollup.js uberFeeSql: the
       other way took 10-16 s over a year). */
    q(`SELECT x.platform, x.fleet_id, to_char(x.day, 'YYYY-MM-DD') AS day, x.acct /* driver_ext_id */, x.plate,
              max(max(x.person_key)) OVER (PARTITION BY x.acct) AS person_key, max(x.driver_name) AS name,
              count(*)::int AS bookings, count(*) FILTER (WHERE x.done)::int AS trips,
              count(*) FILTER (WHERE x.done AND x.price IS NULL)::int AS no_fare,
              count(*) FILTER (WHERE x.platform = 'uber' AND x.has_fare AND x.price <> 0 AND x.fee IS NULL)::int AS no_fee,
              round(coalesce(sum(x.distance_km) FILTER (WHERE x.distance_km > 0 AND x.distance_km < 500), 0)::numeric, 3)::float AS km,
              sum(x.price) FILTER (WHERE x.has_fare) AS fares, sum(x.fee) FILTER (WHERE x.has_fare) AS fee
         FROM (SELECT t.platform, t.fleet_id, (t.requested_at AT TIME ZONE 'Asia/Dubai')::date AS day, ${ACCT()} AS acct, ${PLATE()} AS plate,
                      t.person_key, t.driver_name, ${COMPLETED_SQL('t.status')} AS done, t.distance_km, t.price,
                      ${HAS_FARE_SQL('t.')} AS has_fare, CASE WHEN t.platform = 'uber' THEN ${UBER_FEE_SQL('t.')} END AS fee
                 FROM trip t
                WHERE t.platform <> 'fms' AND ${SPAN('t.requested_at')}
                  AND ($3::text IS NULL OR t.platform = $3) AND ($4::text IS NULL OR t.fleet_id = $4)
               OFFSET 0) x
        GROUP BY 1, 2, 3, 4, 5`, [from, to, platform, fleet]),
    /* Bolt's and Yango's commission by trip: the fleet figure's own CTEs. */
    want('bolt') || want('yango') ? q(`WITH mm AS (SELECT $1::date AS m0, $2::date AS m1), ${COMMISSION_CTES}
      SELECT c.platform, t.fleet_id, to_char(c.day, 'YYYY-MM-DD') AS day, ${ACCT()} AS acct, ${PLATE()} AS plate,
             sum(coalesce(c.price - c.after, c.price * k.kept)) AS off
        FROM cpt c JOIN kept k ON k.platform = c.platform
        JOIN trip t ON t.platform = c.platform AND t.external_id = c.external_id
       WHERE ($3::text IS NULL OR c.platform = $3) AND ($4::text IS NULL OR t.fleet_id = $4)
       GROUP BY 1, 2, 3, 4, 5`, [from, tripTo, platform, fleet]) : none,
    want('uber') ? q(`SELECT fleet_id, to_char(day, 'YYYY-MM-DD') AS day, taxes FROM platform_account_day
        WHERE platform = 'uber' AND basis = 'statement' AND day BETWEEN $1::date AND $2::date
          AND ($3::text IS NULL OR fleet_id = $3)`, [from, to, fleet]) : none,
    /* Each driver's own statement, on the days the FLEET statement covers:
       the fleet figure takes its tips and tolls from that statement, so on a
       day it does not cover there is nothing here to split. */
    want('uber') ? q(`SELECT s.fleet_id, to_char(s.day, 'YYYY-MM-DD') AS day,
              coalesce(nullif(btrim(s.driver_ext_id), ''), 'name:' || s.person_key) AS acct,
              max(s.person_key) AS person_key, max(s.driver_name) AS name, sum(s.tips) AS tips, sum(s.salik) AS tolls
         FROM driver_statement_day s
         JOIN platform_account_day a ON a.platform = 'uber' AND a.basis = 'statement' AND a.fleet_id = s.fleet_id AND a.day = s.day
        WHERE s.platform = 'uber' AND s.source <> 'ledger' AND s.root_priced IS NOT FALSE AND NOT s.pseudo
          AND s.day BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR s.fleet_id = $3)
        GROUP BY 1, 2, 3 HAVING coalesce(sum(s.tips), 0) <> 0 OR coalesce(sum(s.salik), 0) <> 0`, [from, to, fleet]) : none,
    want('bolt') ? q(`SELECT t.fleet_id, ${DAY()} AS day, ${ACCT()} AS acct /* driver_ext_id */, ${PLATE()} AS plate, max(t.person_key) AS person_key, max(t.driver_name) AS name,
              sum(${PRICE_OF('tip')}) AS tips, sum(${PRICE_OF('toll_fee')}) AS tolls
         FROM bolt_fi_order o JOIN trip t ON t.platform = 'bolt' AND t.external_id = o.trip_external_id
        WHERE o.status = 'finished' AND o.disposition IN ('enriched', 'inserted') AND ${SPAN('t.requested_at')}
          AND ($3::text IS NULL OR t.fleet_id = $3)
        GROUP BY 1, 2, 3, 4`, [from, tripTo, fleet]) : none,
    /* A Yango line names its driver, and the order it is about: the order's
       trip says which car. */
    want('yango') ? q(`SELECT l.fleet_id, to_char((l.event_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
              nullif(btrim(l.driver_ext_id), '') AS acct, ${PLATE()} AS plate, max(t.person_key) AS person_key, max(t.driver_name) AS name,
              sum(l.amount) FILTER (WHERE l.category = 'tip') AS tips, sum(l.amount) FILTER (WHERE l.category = 'card_toll_road') AS tolls
         FROM ledger_entry l LEFT JOIN trip t ON t.platform = 'yango' AND t.external_id = l.raw->>'order_id'
        WHERE l.platform = 'yango' AND l.category IN ('tip', 'card_toll_road') AND ${SPAN('l.event_at')}
          AND ($3::text IS NULL OR l.fleet_id = $3)
        GROUP BY 1, 2, 3, 4`, [from, tripTo, fleet]) : none,
    q(`SELECT external_id, driver_id::text AS person FROM driver_platform_id WHERE detached_at IS NULL`),
    personNames(q),
  ]);
  /* A YEAR IS HELD ONCE. The API may use 512 MB and a year of this is some
     50,000 rows. Each was kept as the database's row, a second object, a pair
     for the sort, a pair for the sum and three copies of its key, with its
     day, account and plate as new text every time; and a fleet-day's list was
     copied whole for every row added to it. One reading of a year took 121 MB
     and a run through the year's pages 499 MB, against 333 for the code before
     it (2026-12-27, a made-up database at production's size). Now a row is
     replaced where it stands, equal texts are one text, and the key is made
     once and kept: 97 MB, and the same answer to the fils (docs/FIX-STATUS.md AUTO-E). */
  const texts = new Map();
  const one = (t) => { if (t == null || t === '') return t; const had = texts.get(t); if (had !== undefined) return had; texts.set(t, t); return t; };
  const offKey = (x) => [x.platform, x.fleet_id, x.day, x.acct || '', x.plate || ''].join('|');
  const offBy = new Map(off.map((x) => [offKey(x), num(x.off)]));
  const cells = trips;
  for (let i = 0; i < trips.length; i++) {
    const t = trips[i]; const k = offKey(t);
    cells[i] = { k, platform: one(t.platform), fleet: one(t.fleet_id), day: one(t.day), acct: one(t.acct), plate: one(t.plate),
      person_key: one(t.person_key), name: one(t.name), bookings: t.bookings, trips: t.trips, no_fare: t.no_fare, no_fee: t.no_fee, km: num(t.km), fares: num(t.fares), fee: num(t.fee), off: offBy.get(k) || 0 };
  }
  const line = (pl) => (x) => ({ platform: pl, fleet: one(x.fleet_id), day: one(x.day), acct: one(x.acct), plate: one(x.plate) || null,
    person_key: one(x.person_key), name: one(x.name), tips: num(x.tips), tolls: num(x.tolls) });
  /* IN ONE ORDER, WHATEVER ORDER POSTGRES SENT THEM IN. A line's spare fils go
     to the rows with the largest remainder and, on a tie, to the first of
     them; none of these statements has an ORDER BY, so which row came first
     was the plan's choice. On a year of made-up bookings at production's size
     two readings of the same table put 3 fils on an investor's trip or on the
     company's: the same page printed Net Revenue as 7,796,423.25 and then
     7,796,423.28 (2026-12-25, test/reads_at_size.test.mjs). Sorted here
     and not in SQL, so the database's own alphabet has no say either. */
  const seat = (list) => { for (const x of list) x.k ||= seatKey(x); return list.sort((x, y) => (x.k < y.k ? -1 : x.k > y.k ? 1 : 0)); };
  return assembleSplit({ top, cells: seat(cells), keyOf: personKeyer(spine), names: people.byId,
    lines: seat([...uberLines.map(line('uber')), ...boltLines.map(line('bolt')), ...yangoLines.map(line('yango'))]),
    vatDays: seat(vat.map((v) => ({ fleet: v.fleet_id, day: v.day, taxes: num(v.taxes) }))) });
}

/** netSplit(p): the split for [from, to, platform, fleet]. Requests for the
    same window that arrive together share one read (the car table, the driver
    table and the reconciliation panel of one page).

    ONE READ FOR THE WHOLE API, NOT ONE FOR EACH FILE OF ROUTES. Five modules
    make their own netSplit, and each kept its own list of reads in flight: a
    page that asks for the Income Statement, Where the money is and the cars'
    ledger at once read the year three times beside each other, 1.2 s of the
    database and some 60 MB of rows each, in a process that may hold 512. The
    list belongs to the database handle now, and says whose fleets it was read
    under (src/fleet_scope.js), so nobody is handed an answer read under
    another reader's scope.

    `top` is a fleet statement the caller is already reading, and `reads` that
    caller's own map (api/where_money_routes.js whereStatement), so a page that
    prints both never reads the fleet twice. The statement and the split's own
    rows are read beside each other, not one after the other: neither needs the
    other until the parts are put together. */
const inFlight = new WeakMap();
export function makeNetSplit({ q, F, W, whereStatement = makeWhereStatement({ q, F, W }) }) {
  const open = inFlight.get(q) || inFlight.set(q, new Map()).get(q);
  return function netSplit(p, { reads, top } = {}) {
    const k = JSON.stringify([p, currentFleetScope()?.fleets ?? null]);
    if (open.has(k)) return open.get(k);
    const run = readSplit(q, p, (top || whereStatement(p, { topOnly: true, reads })).then((w) => w.top));
    open.set(k, run);
    run.finally(() => open.delete(k)).catch(() => {});
    return run;
  };
}

/* ONE PERSON'S LINES, PER PLATFORM, OUT OF THE SAME SPLIT: person_id (text) →
   { uber: {gross, fee, vat, tips, tolls, net}, … } in AED. The whole fleet is
   split to answer for one driver, because his part of the VAT is a share of
   what every driver carried that day; so the answer is kept two minutes a
   window and opening ten drivers costs one read. Kept folded, never the split
   itself: a year of it is tens of thousands of cells. */
const LINES_KEPT_MS = 120e3;
export function makePersonLines(netSplit, keep = LINES_KEPT_MS) {
  const kept = new Map();
  return function personLines({ from, to }) {
    const k = `${from}|${to}`;
    for (const [old, v] of kept) if (Date.now() - v.at >= keep) kept.delete(old);
    if (kept.has(k)) return kept.get(k).run;
    const run = netSplit([from, to, null, null]).then((s) => {
      const out = new Map();
      for (const a of s.atoms) {
        const key = a.acct ? s.keyOf(a.acct, a.person_key) : null;
        if (!key || !key.startsWith('p:')) continue;
        const mine = out.get(key.slice(2)) || out.set(key.slice(2), new Map()).get(key.slice(2));
        const x = mine.get(a.platform) || mine.set(a.platform, blank()).get(a.platform);
        for (const l of LINES) x[l] += a[l];
      }
      return new Map([...out].map(([id, mine]) => [id, Object.fromEntries([...mine].map(([p, x]) => [p,
        { ...Object.fromEntries(['gross', 'fee', 'vat', 'tips', 'tolls'].map((l) => [l, aedOf(x[l])])), net: s.unmeasured.has(p) ? null : aedOf(netOf(x)) }]))]));
    });
    kept.set(k, { at: Date.now(), run });
    run.catch(() => kept.delete(k));
    return run;
  };
}

/** One row of the split as the API answers it, AED. */
export function splitRow(r, { by, daily = false } = {}) {
  const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const id = by === 'driver' ? (top(r.accts).find(([a]) => !a.startsWith('name:')) || top(r.accts)[0])?.[0] ?? null : null;
  const net = r.absent ? null : netOf(r);
  const out = {
    ...(by === 'driver' ? { key: r.key, person_id: r.key.startsWith('p:') ? Number(r.key.slice(2)) : null, driver_ext_id: id, ids: [...r.accts.keys()].filter((a) => !a.startsWith('name:')), driver_name: r.name || null }
      : { plate: r.key }),
    gross_revenue: aedOf(r.gross), platform_commission: aedOf(r.fee + r.vat), vat_on_commission: aedOf(r.vat),
    tips: aedOf(r.tips), tolls: aedOf(r.tolls), net_revenue: aedOf(net), net_revenue_absent_reason: r.absent || null,
    bookings: r.bookings, trips: r.trips, no_fare_trips: r.no_fare, days: [...r.days.values()].filter((d) => d.bookings).length,
    /* A day it earned: a day with a fare on it. */
    days_earning: [...r.days.values()].filter((d) => d.gross > 0).length, km: Math.round(r.km),
    platforms: top(new Map([...r.platforms].map(([k, v]) => [k, v ?? 0]))).map(([k]) => ({ platform: k, net_revenue: aedOf(r.platforms.get(k)) })),
  };
  if (daily) out.by_day = [...r.days.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, d]) => ({ day, net_revenue: r.absent ? null : aedOf(d.net), bookings: d.bookings }));
  return out;
}

/** The "Not placed" line, AED, itemised. `why` is why the fleet's own figure
    is absent. With one platform's commission not measured, the money of the
    trips that name nobody is known for the other platforms only: it read as
    the whole of them, "65 bookings that name no driver" beside the money of
    40. So the line is absent with that reason, and of its parts only those
    of a named platform stay. */
export const notPlaced = (s, why = null) => ({ net_revenue: why ? null : aedOf(s.not_placed.fils), ...(why ? { net_revenue_absent_reason: why } : {}), bookings: s.not_placed.bookings, trips: s.not_placed.trips,
  parts: s.not_placed.parts.filter((x) => !why || x.platform).map((x) => ({ platform: x.platform, line: x.line, amount: aedOf(x.fils), why: x.why })) });

/** What is placed, by platform, AED: the rows' own lines added up. */
export const placedByPlatform = (s, side) => [...side.placedOn.entries()].map(([platform, x]) => ({ platform,
  gross_revenue: aedOf(x.gross), platform_commission: s.unmeasured.has(platform) ? null : aedOf(x.fee + x.vat), tips: aedOf(x.tips), tolls: aedOf(x.tolls),
  net_revenue: s.unmeasured.has(platform) ? null : aedOf(netOf(x)), absent_reason: s.unmeasured.get(platform) || null,
  bookings: x.bookings, trips: x.trips, km: Math.round(x.km) }))
  .sort((a, b) => (b.gross_revenue || 0) - (a.gross_revenue || 0));
