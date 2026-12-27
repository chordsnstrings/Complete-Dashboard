/* THE CAR COST NO BILL EVER SAYS: the value a car lost.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 7; docs/COMPANY-SYSTEM-PLAN.md 2.2 (V2, V3);
   sql/schema_v167.sql. The one place this is worked out: the Income
   Statement's Vehicle costs (api/cost_statement.js) and every car's own
   statement (api/car_statement.js) call it, so the cars add up to the company.

   THE RULE, in one line for the page: the price less what the car will sell
   for, in equal parts over the days of its life, from the day we had it.

     · The price is on the car file (car_holding.price).
     · The years and the resale value are the car's own when somebody typed
       them; otherwise the company's rule (car_setting), as it stood on the day
       we got the car, or the first rule there was for a car older than that.
       So a rule changed in March changes nothing about February, and nothing
       about the cars that were already here.
     · Nothing after the car's last day (car_end), nor after its life.
     · Spread to the fils like every cost in the book: the running total to a
       day, less the running total to the day before the window. A year cut
       into twelve months adds up to the year.

   HOW THE FOUR WAYS OF HOLDING A CAR COST
     owned      loses value. That is the cost.
     financed   the same car, the same loss. The instalments pay back the
                loan; they are not a second cost of the car. The finance charge
                belongs below Operating Profit, which FleetMirror does not
                reach yet, and is shown beside the contract.
     leased     the lease payments are the cost, from the cost book
                (car_lease). It is not ours, so it loses no value for us.
     investor   his car. No loss of value for the company.

   A CLOSED MONTH READS THE CAR FILE AS IT STOOD WHEN IT WAS CLOSED. The list
   of all cars will be loaded long after some months are closed, with cars
   bought in 2023. Read as it stands today it would put a loss into every one of
   those months; refused, it could never be loaded. So for a closed month a row
   counts when it was entered before the closing and not yet taken back then.
   Reopening a month and closing it again is what brings the new rows in.

   WHAT IS MISSING IS NAMED, car by car: nobody has said how the car is held;
   it is ours and has no price; its price waits for a second person; there is no rule for how long a car lasts; a
   lease payment fell due and is not in the cost book. None of them is nought. */
import { carOnSql, carsInMonthsSql, readCars } from '../src/car_file.js';
import { outsideFleetScope } from '../src/fleet_scope.js';
import { monthOf } from './period_lock.js';

const ymd = (c) => `to_char(${c}, 'YYYY-MM-DD')`;
const N = (v) => (v == null ? null : Number(v));
const span = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1;
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const plusYears = (d, y) => plus(d, Math.round(Number(y) * 365.25) - 1);
const fils = (v) => Math.round(Number(v) * 100);
export const HELD = Object.freeze({ owned: 'Owned', financed: 'Financed', leased: 'Leased', investor: 'An investor\u2019s' });

/* A row as it stood at a moment: entered by then, and not yet taken back.
   `at` empty is now. Both are milliseconds, so nothing is parsed twice. */
const stood = (r, at) => (at == null ? r.undone == null : r.entered <= at && (r.undone == null || r.undone > at));
const MS = (c) => `(extract(epoch FROM ${c}) * 1000)::float8`;

/** Every value a setting ever had, oldest first. Read outside a one-fleet
    reader's scope: a rule of the company carries no fleet. */
export async function carSettings(q) {
  const rows = await outsideFleetScope(() => q(`SELECT id::int AS id, key, value::float AS value, ${ymd('effective_from')} AS since, set_by, why, ${MS('set_at')} AS entered FROM car_setting ORDER BY effective_from, id`));
  return settingsAt(rows, null);
}
function settingsAt(rows, at) {
  const mine = rows.filter((r) => at == null || r.entered <= at);
  const of = (key) => mine.filter((r) => r.key === key);
  /** The rule on a day, or the first one there was when `first`. */
  const on = (key, day, { first = false } = {}) => { const l = of(key); return l.filter((r) => r.since <= day).at(-1) || (first ? l[0] : null) || null; };
  return { of, on, rows, asOf: (t) => settingsAt(rows, t) };
}

/** How each car is held, over time: car id → rows, oldest first. `asOf(ms)`
    answers for a moment in the past. */
export async function holdings(q) {
  const rows = await q(`SELECT id::int AS id, car_id::int AS car_id, held_as, owner, ${ymd('from_day')} AS from, price::float AS price, life_years::float AS life_years, resale::float AS resale,
        receipt_sha, no_proof_why, note, sheet_id::int AS sheet_id, needs_second, second_why, approved_by, ${MS('approved_at')} AS approved, entered_by, ${ymd(`entered_at AT TIME ZONE 'Asia/Dubai'`)} AS entered_on, ${MS('entered_at')} AS entered, ${MS('undone_at')} AS undone FROM car_holding ORDER BY car_id, from_day, id`);
  const at = (t) => {
    const out = new Map();
    for (const r of rows) {
      if (!stood(r, t)) continue;
      const l = out.get(r.car_id) || [];
      /* Two rows from the same day: the later one is the correction. */
      if (l.length && l.at(-1).from === r.from) l.pop();
      l.push({ ...r, name: HELD[r.held_as], waiting: r.needs_second && (r.approved == null || (t != null && r.approved > t)) }); out.set(r.car_id, l);
    }
    for (const l of out.values()) l.forEach((h, i) => { h.to = l[i + 1] ? plus(l[i + 1].from, -1) : null; });
    return out;
  };
  const now = at(null); now.asOf = at;
  return now;
}
/* The day each car left us, as it stood at a moment. */
async function endsOf(q) {
  const rows = await q(`SELECT car_id::int AS car_id, ${ymd('on_day')} AS on, ${MS('entered_at')} AS entered, ${MS('undone_at')} AS undone FROM car_end ORDER BY id`);
  return (t) => new Map(rows.filter((r) => stood(r, t)).map((r) => [r.car_id, r.on]));
}

/** What one stretch of owning a car loses: { base, resale, years, from, to,
    days, rule } or { missing }. */
export function lossOf(h, rules, end = null) {
  if (!['owned', 'financed'].includes(h.held_as)) return null;
  if (h.price == null) return { missing: 'no_price' };
  if (h.waiting) return { missing: 'price_waits' };
  const years = h.life_years ?? rules.on('depreciation_years', h.from, { first: true })?.value ?? null;
  const pct = h.resale == null ? rules.on('depreciation_resale_pct', h.from, { first: true })?.value ?? null : null;
  if (years == null || (h.resale == null && pct == null)) return { missing: 'no_rule' };
  const resale = h.resale ?? fils(h.price * pct / 100) / 100;
  const lifeEnd = plusYears(h.from, years);
  const last = [lifeEnd, h.to, end].filter(Boolean).sort()[0];
  return { price: h.price, resale, years, from: h.from, to: last, life_to: lifeEnd, days: span(h.from, lifeEnd), base: fils(h.price - resale), own_rule: h.life_years != null || h.resale != null };
}
/** Fils lost from `from` to `to`, by the running total. */
export function lostIn(x, from, to) {
  const upto = Math.min(span(x.from, x.to), Math.max(0, span(x.from, to))); const before = Math.max(0, span(x.from, from) - 1);
  if (upto <= before) return 0;
  return Math.round(x.base * upto / x.days) - Math.round(x.base * before / x.days);
}
/** What the car is still worth in the books at the end of a day, in fils. */
export const worthOn = (x, day) => fils(x.price) - lostIn(x, x.from, day < x.from ? plus(x.from, -1) : day);

/* The cars that are ours in each month, a row a car (src/car_file.js). */
const inMonthSql = `SELECT to_char(o.month, 'YYYY-MM-DD') AS month, o.car_id::int AS car_id, o.plate, o.fleet_id FROM (${carsInMonthsSql}) o ORDER BY o.month, o.plate`;

/** When each closed month was closed: month → ms. */
export const closedAt = async (q) => new Map((await q(`SELECT to_char(month, 'YYYY-MM-DD') AS month, ${MS('at')} AS at FROM (SELECT DISTINCT ON (month) month, action, at FROM period_lock_event ORDER BY month, id DESC) x WHERE action = 'closed'`)).map((r) => [r.month, r.at]));

/** The payments of every lease that cover some of these days, and whether the
    cost book holds one for the same days. A cost entry answers a payment when
    it is a car_lease on the plate that car had on its first day, that counts and
    whose days take in the payment's own. */
export const leaseSql = `SELECT i.id::int AS id, c.id::int AS contract_id, c.car_id::int AS car_id, i.n, ${ymd('i.due_on')} AS due_on, ${ymd('i.covers_from')} AS a, ${ymd('i.covers_to')} AS b, i.amount::float AS amount,
        e.id::int AS cost_id, e.waiting, e.gross AS cost_gross, e.whole AS cost_whole
     FROM car_instalment i JOIN car_contract c ON c.id = i.contract_id AND c.undone_at IS NULL AND c.kind = 'lease'
     LEFT JOIN LATERAL (SELECT e.id, (e.needs_second AND e.approved_by IS NULL) AS waiting, e.gross::float AS gross, (e.service_from = i.covers_from AND e.service_to = i.covers_to) AS whole FROM cost_entry e
           WHERE e.category = 'car_lease' AND ${carOnSql('e.plate', 'e.service_from')} = c.car_id AND e.reverses_id IS NULL AND e.refused_by IS NULL
             AND NOT EXISTS (SELECT 1 FROM cost_entry rv WHERE rv.reverses_id = e.id AND rv.refused_by IS NULL AND (NOT rv.needs_second OR rv.approved_by IS NOT NULL))
             AND e.service_from <= i.covers_from AND e.service_to >= i.covers_to
             /* What was paid at signing covers the whole contract, so its days take in every month's: it answers itself only. */
             AND (i.n = 0) = EXISTS (SELECT 1 FROM car_instalment d WHERE d.contract_id = i.contract_id AND d.n = 0 AND d.covers_from = e.service_from AND d.covers_to = e.service_to) ORDER BY 2, e.id LIMIT 1) e ON true
    WHERE i.covers_from <= $2::date AND i.covers_to >= $1::date
      AND NOT EXISTS (SELECT 1 FROM car_end x WHERE x.car_id = c.car_id AND x.undone_at IS NULL AND x.on_day < i.covers_from)`;

/** The loss of value over a window, car by car, and what is missing.
    slices: monthSlices(from, to). Returns { value (fils), byPlate: Map(plate →
    fils), unknown: Map(car id → closed months whose books never knew it),
    missing: [{ kind, month, plates, fleets, text(n, of) }], cars }. */
export async function carOwnCosts(q, { from, to, slices, fleet = null, today }) {
  const months = [slices.map((s) => s.month), slices.map((s) => s.from), slices.map((s) => s.to)];
  const [{ cars, carNamed }, held, rules, endAt, inMonth, leases, shut] = await Promise.all([readCars(q), holdings(q), carSettings(q), endsOf(q),
    slices.length ? q(inMonthSql, [...months, fleet]) : [], slices.length ? q(leaseSql, [from, to]) : [], closedAt(q)]);
  const byCar = new Map(); const byPlate = new Map(); const unknown = new Map(); let value = 0;
  /* The open days are one stretch; a closed month is its own, read as it stood. */
  const spans = [];
  for (const s of slices) {
    const at = shut.get(s.month) ?? null; const b = s.to < today ? s.to : today;
    if (b < s.from) continue;
    const l = spans.at(-1);
    if (l && l.at == null && at == null) l.to = b; else spans.push({ from: s.from, to: b, at });
  }
  for (const s of spans) Object.assign(s, { ends: endAt(s.at), rules: s.at == null ? rules : rules.asOf(s.at), held: s.at == null ? held : held.asOf(s.at) });
  for (const c of cars) {
    if (c.id == null || (fleet && c.fleet_id !== fleet)) continue;
    let sum = 0;
    for (const s of spans) {
      for (const h of s.held.get(c.id) || []) {
        const x = lossOf(h, s.rules, s.ends.get(c.id) || null);
        if (x && !x.missing && x.to >= x.from) sum += lostIn(x, s.from, s.to);
      }
    }
    if (sum) { value += sum; byPlate.set(c.plate, sum); }
    byCar.set(c.id, sum);
    /* A closed month whose books never knew what this car lost: how it is held
       or its price came in after the closing. The company's figure stands, and
       the car's own is NOT nought: it is not in that month's books, and says
       so. It printed AED 0.00 "complete" beside a price of AED 120,000
       (review, 2026-12-25; test/car_file_moves.test.mjs, "a closed month that never
       knew the car"). */
    const blind = spans.filter((s) => s.at != null).filter((s) => {
      const l = (s.held.get(c.id) || []).filter((h) => h.from <= s.to && (!h.to || h.to >= s.from)); const x = s.ends.get(c.id);
      const later = (held.get(c.id) || []).filter((h) => h.from <= s.to && (!h.to || h.to >= s.from));
      if (x && x < s.from) return false;
      return !l.length ? !later.length || later.some((h) => lossOf(h, rules)) : l.some((h) => lossOf(h, s.rules)?.missing);
    }).map((s) => monthOf(s.from));
    if (blind.length) unknown.set(c.id, blind);
  }
  /* What is not known, a month at a time, in the order a person would fix it. */
  const missing = []; const byId = new Map(cars.map((c) => [c.id, c]));
  const group = (kind, category, say) => {
    for (const s of slices) {
      const mine = inMonth.filter((x) => x.month === s.month); const gone = [];
      for (const x of mine) { const c = x.car_id == null ? carNamed(x.plate) : byId.get(x.car_id); if (c && say.test(c, s)) gone.push(x); }
      if (gone.length) missing.push({ kind, category, month: s.month, count: gone.length, of: mine.length, plates: gone.map((x) => x.plate), fleets: gone.map((x) => x.fleet_id), car_ids: gone.map((x) => x.car_id), text: say.words });
    }
  };
  const heldIn = (c, s) => (c.id == null ? [] : (held.get(c.id) || []).filter((h) => h.from <= s.to && (!h.to || h.to >= s.from)));
  group('not_said', 'car_depreciation', { test: (c, s) => !heldIn(c, s).length, words: 'no word on how the car is held (owned, leased, financed or an investor\u2019s)' });
  group('no_price', 'car_depreciation', { test: (c, s) => heldIn(c, s).some((h) => lossOf(h, rules)?.missing === 'no_price'), words: 'no price, so the value it lost cannot be worked out' });
  group('price_waits', 'car_depreciation', { test: (c, s) => heldIn(c, s).some((h) => lossOf(h, rules)?.missing === 'price_waits'), words: 'a price that waits for a second person' });
  group('no_rule', 'car_depreciation', { test: (c, s) => heldIn(c, s).some((h) => lossOf(h, rules)?.missing === 'no_rule'), words: 'no rule for how long a car lasts and what it sells for' });
  const due = (c, s) => leases.filter((l) => l.car_id === c.id && l.a <= s.to && l.b >= s.from);
  /* EVERY DAY it was leased, not "some day of the month". A contract that ends
     on the 15th covers half of the month; asked only whether one covers any of
     it, the other half cost nothing, the line said "complete" and Car Profit
     could be shown out of half a rent (review, 2026-12-25;
     test/car_file_moves.test.mjs, "a contract that ends in the middle of a month"). */
  const bare = (c, s) => heldIn(c, s).filter((h) => h.held_as === 'leased').some((h) => {
    const last = [s.to, h.to, endAt(null).get(c.id)].filter(Boolean).sort()[0]; let d = h.from > s.from ? h.from : s.from;
    for (const l of due(c, s).filter((x) => x.b >= d).sort((x, y) => (x.a < y.a ? -1 : 1))) { if (l.a > d) break; if (l.b >= d) d = plus(l.b, 1); }
    return d <= last;
  });
  group('no_contract', 'car_lease', { test: bare, words: 'no lease contract that covers every day' });
  group('lease_due', 'car_lease', { test: (c, s) => due(c, s).some((l) => l.cost_id == null), words: 'a lease payment that is not in the cost book yet' });
  return { value, byPlate, byCar, unknown, missing, cars, held, rules, leases, shut };
}
/** The two kinds of car cost this file answers for in What is missing. */
export const OWN_KINDS = Object.freeze(['car_depreciation', 'car_lease']);
export const num = N;
