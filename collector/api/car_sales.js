/* WHAT SELLING A CAR WON OR LOST.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 10; docs/COMPANY-SYSTEM-PLAN.md C8 ("disposal of
   cars"); sql/schema_v177.sql.

   WHAT WAS WRONG. The car file knew the day a car was sold and its price, and
   what it was still worth in the books, and the difference was on no line: the
   form that recorded a sale said so in as many words. The loss of value runs on
   the Income Statement until the day the car leaves, so without this line a car
   bought for 100,000 and sold for 45,000 cost the company the 40,000 it lost by
   the rule and never the other 15,000.

   THE RULE.
       price it sold for, without VAT      typed on the car file, with its proof
     − worth in the books that day         api/car_cost.js worthOn: the same
                                           figure the car's own page shows
     − what it took to sell it             bills in the cost book, kind
                                           car_sale_cost
     = gain or loss on the car

   The first two are this file's; the bills are read with every other bill. So
   the loss of value of all its months, and this, come to exactly what the car
   cost less what it sold for: one dirham, counted once.

   WHICH MONTH. The month of the sale. A closed month keeps its figures, so a
   sale of November typed after November was closed goes into the first month
   still open, as a late bill does (api/cost_routes.js bookDays). November then
   already holds the car's loss of value to its last day, so the worth is taken
   at the end of the last of those closed months, and not on the day of the
   sale: otherwise ten days of loss would be counted twice.

   WHAT IS NOT KNOWN IS SAID. How the car was held is not recorded; its own
   price is not, or waits; there is no rule for how long a car lasts; the sale's
   price waits for a second person. None of them is nought: the line is then
   incomplete, and the month cannot close until it is answered or set aside.

   A car given back (a lease, an investor's) had no worth in our books and wins
   or loses nothing. A car WRITTEN OFF is not sold: what the insurer pays for it
   is recorded nowhere yet, so its worth is shown on the page and on no line. */
import { lossOf, worthOn, holdings, carSettings, closedAt } from './car_cost.js';
import { readCars } from '../src/car_file.js';
import { monthOf, monthEnd, nextMonth, monthName } from './period_lock.js';

/** The two kinds on this line, as the cost book names them. */
export const SALE_GAIN = 'car_sale_gain';
export const SALE_COST = 'car_sale_cost';

const WHY = {
  sale_waits: (c) => `the price ${c.plate} was sold for waits for a second person`,
  not_said: (c) => `how ${c.plate} was held is not recorded, so what it was worth is not known`,
  not_ours: (c, h) => `${c.plate} was ${h.held_as === 'leased' ? 'leased' : 'an investor\u2019s'} and is recorded as sold: one of the two is wrong`,
  no_price: (c) => `what ${c.plate} was bought for is not recorded, so what it was worth is not known`,
  price_waits: (c) => `the price ${c.plate} was bought for waits for a second person`,
  no_rule: (c) => `no rule is set for how long a car is kept and what it sells for, so what ${c.plate} was worth is not known`,
};

/** The month a sale counts in, and the day its worth is taken on. `shut` is
    closedAt's answer: month → the moment it was closed. */
export function bookedIn(end, shut) {
  let m = monthOf(end.on);
  while (shut.has(m) && shut.get(m) < end.entered) m = nextMonth(m);
  const late = m !== monthOf(end.on);
  return { month: m, late, day: late ? m : end.on, worth_day: late ? monthEnd(monthOf(prev(m))) : end.on };
}
const prev = (d) => new Date(Date.parse(`${d}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);

/** What a car was worth in our books at the end of a day: { worth (fils),
    bought_for, bought_on } or { missing }. A car that was never ours has none
    to lose: { none: true }. */
export function bookWorth(c, list, rules, day, last = null) {
  const h = (list || []).filter((x) => x.from <= day).at(-1) || null;
  if (!h) return { missing: 'not_said', h };
  const x = lossOf(h, rules, last);
  if (x == null) return { none: true, h };
  if (x.missing) return { missing: x.missing, h };
  return { worth: worthOn(x, day), h, bought_for: h.price, bought_on: h.from };
}

/** Every sale that counts between two days, each with its worth and what it won
    or lost before the bills, in fils. `known`: what a caller has already read. */
export async function soldIn(q, { from, to, fleet = null, known = null }) {
  const cars = known?.cars || (await readCars(q)).cars;
  const sold = cars.filter((c) => c.end?.kind === 'sold' && (!fleet || c.fleet_id === fleet));
  if (!sold.length) return [];
  const [held, rules, shut] = known ? [known.held, known.rules, known.shut] : await Promise.all([holdings(q), carSettings(q), closedAt(q)]);
  /* A closed month reads the car file as it stood when it was closed, as the
     loss of value does: a price corrected in December must not move November. */
  const stood = new Map(); const at = (m) => { const t = shut.get(m) ?? null; if (!stood.has(t)) stood.set(t, t == null ? { held, rules } : { held: held.asOf(t), rules: rules.asOf(t) }); return stood.get(t); };
  const out = [];
  for (const c of sold) {
    const e = c.end; const b = bookedIn(e, shut);
    if (b.day < from || b.day > to) continue;
    const F = at(b.month); const w = bookWorth(c, F.held.get(c.id), F.rules, b.worth_day, b.late ? null : e.on);
    /* Why the WORTH is not known, whatever the sale itself waits for: while a
       sale waited for its second person the form said "record how it was held
       and what it cost" over a car whose price was there and whose rule was not. */
    const worthWhy = w.none ? 'not_ours' : w.missing || null;
    const missing = e.waiting ? 'sale_waits' : w.none ? 'not_ours' : w.missing || null;
    const price = Math.round(Number(e.price) * 100);
    out.push({ id: e.id, car_id: c.id, plate: c.plate, plates: c.plates.map((p) => p.plate), fleet_id: c.fleet_id, name: c.name, on: e.on, month: b.month, late: b.late, worth_day: b.worth_day, price, buyer: e.to_whom, note: e.why, by: e.by, entered_on: e.entered_on,
      receipt_sha: e.receipt_sha, no_proof_why: e.no_proof_why, waiting: !!e.waiting, second_why: e.second_why, approved_by: e.approved_by, corrects_id: e.corrects_id, bought_for: w.bought_for ?? null, bought_on: w.bought_on ?? null, worth: w.worth ?? null,
      gain: missing ? null : price - w.worth, missing, missing_text: missing ? WHY[missing](c, w.h) : null,
      worth_why: worthWhy ? WHY[worthWhy](c, w.h) : null, closed: shut.has(b.month) });
  }
  return out.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : a.plate < b.plate ? -1 : 1));
}

/** Why a sale cannot be taken back or corrected now, or null: the month it
    counts in is closed and keeps its figures. */
export async function saleLocked(q, end) {
  const shut = await closedAt(q); const m = bookedIn(end, shut).month;
  return shut.has(m) ? `${monthName(m)} is closed and the gain or loss of this sale is in it. Reopen the month first, on Month close.` : null;
}

/** Why a month cannot be opened again now, or null. A sale typed after its month
    closed counts in the next open month. Opened again, its own month takes it
    back, and when the month that held it is closed too, that month's kept
    figures would hold a loss its own statement no longer has, and the two
    closed months would count it twice (the review, 2026-12-27). So the later
    month is opened first. */
export async function saleInLater(q, month) {
  const shut = await closedAt(q); const open = new Map([...shut].filter(([m]) => m !== month)); const { cars } = await readCars(q);
  for (const c of cars) {
    if (c.end?.kind !== 'sold') continue;
    const m = bookedIn(c.end, shut).month;
    if (shut.has(m) && bookedIn(c.end, open).month !== m) return `The sale of ${c.plate} on ${c.end.on} was typed after ${monthName(monthOf(c.end.on))} closed, so it counts in ${monthName(m)}, and that month is closed too. Reopen ${monthName(m)} first: the sale then comes back to ${monthName(monthOf(c.end.on))}.`;
  }
  return null;
}
