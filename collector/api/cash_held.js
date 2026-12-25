/* CASH HELD BY DRIVERS — the one answer.
   ═══════════════════════════════════════════════════════════════════════
   "How much cash do drivers hold?" was asked of this product on 2026-12-24
   and answered six times over the same 30 days: AED 186,807.00 on the action
   list (gross cash fares), 168,782.23 on Money in and out, 168,984.94 on
   Where the money is, "at most 153,341.32" on Fleet activity, 200,962.10 as
   "Cash in hand" (which is cash collected) and 4,073,079.44 on the three
   record pages (every cash fare since 19 Dec 2024). One driver read AED
   13,291.99 on one page and 52,402.55 on another. None of them was a
   mis-sum: each page had its own rule. This file is the one rule, and every
   page that shows the figure reads it from here (GET /api/money/cash-held,
   and GET /api/money/where, which calls the same function).

     Cash held = opening count + cash fares collected + cash advances
                 − card-machine payments − hand-ins

   ── FROM WHEN ──────────────────────────────────────────────────────────
   A driver somebody has COUNTED (ledger type cash_opening) starts at that
   count: the counted amount, and everything after the end of that day,
   however long before the window it was. A driver nobody has counted starts
   at the first day of the window, and the answer says so: what they held
   before it is not known, so it is not in the figure.

   ── WHY "AT MOST" ──────────────────────────────────────────────────────
   Until hand-ins are recorded, cash already given to the office is still in
   here. Until every card payment is placed on a driver, some of what a rider
   paid by card is still in here as cash. Both push one way, so the figure is
   a ceiling and says which of the two is the reason.

   ── A HAND-IN BIGGER THAN THE WINDOW'S CASH ────────────────────────────
   A driver nobody has counted who hands in AED 900 against AED 600 taken in
   these dates is not holding minus 300: he handed in cash from before them.
   His own figure stops at nought and the 300 is carried in `before_window`,
   so the fleet's total is never pulled down by it.

   ── ONE FLEET OR ONE PLATFORM ──────────────────────────────────────────
   A hand-in, an advance, a count and a card payment are each recorded
   against a PERSON. A filtered answer cannot split them, so it takes none of
   them off, and says so — the rule the statement's own places follow. It
   used to subtract the whole person's hand-ins from one platform's cash. */
import { cardNet, dubaiToday, daysBack } from '../src/card_notes.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const sum = (xs, f = (x) => x) => r2(xs.reduce((a, x) => a + (Number(f(x)) || 0), 0));
const nextDay = (d) => daysBack(d, -1);
const FILTERED = 'a hand-in, a cash advance and a card payment are each recorded against a person, not a fleet or a platform, so none is taken off here';

/* An entry that still counts: not written to test a form, and neither half of
   a correction (an entry that names another in reverses_id undoes it). */
export const STANDING = (a) => `${a}.entry_source <> 'verification' AND ${a}.reverses_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM driver_ledger undo WHERE undo.reverses_id = ${a}.id)`;

/* The arithmetic, with no database: `people` is a Map person_id →
   { name, fleet_id, platforms:Set, days:[{day, cash, trips}] }, `entries` the
   ledger rows [{person_id, name, day, type_code, amount}], `counts` a Map
   person_id → {on, amount}, `cardDays` a Map person_id → Map(day → on_cash)
   or null when card cannot be taken off. */
export function holdings({ from, to, asOf = to, people, entries, counts, cardDays, filtered = false }) {
  const empty = (e) => ({ name: e.name, fleet_id: null, platforms: new Set(), days: [] });
  const all = new Map(people);
  if (!filtered) {
    for (const [id, c] of counts) if (!all.has(id)) all.set(id, empty(c));
    for (const e of entries) if (!all.has(e.person_id) && e.type_code !== 'cash_opening') all.set(e.person_id, empty(e));
  }
  const byPerson = new Map();
  if (!filtered) {
    for (const e of entries) {
      if (e.type_code === 'cash_opening') continue;
      if (!byPerson.has(e.person_id)) byPerson.set(e.person_id, []);
      byPerson.get(e.person_id).push(e);
    }
  }
  const out = [];
  for (const [id, x] of all) {
    const count = filtered ? null : counts.get(id) || null;
    const inScope = (day) => day <= to && (count ? day > count.on : day >= from);
    const card = cardDays?.get(id);
    const by = new Map();
    const at = (day) => { if (!by.has(day)) by.set(day, { day, cash: 0, trips: 0, adv: 0, card: 0 }); return by.get(day); };
    for (const d of x.days) if (inScope(d.day)) { const r = at(d.day); r.cash += Number(d.cash) || 0; r.trips += Number(d.trips) || 0; }
    for (const [day, v] of card || []) if (inScope(day)) at(day).card += Number(v) || 0;
    let handed = 0; let lastHand = null;
    for (const e of byPerson.get(id) || []) {
      if (e.type_code === 'cash_deposit') {
        /* stored negative: it lowers what the driver owes */
        if (!lastHand || e.day > lastHand.on) lastHand = { on: e.day, amount: 0 };
        if (e.day === lastHand.on) lastHand.amount += -Number(e.amount);
        if (inScope(e.day)) handed += -Number(e.amount);
      } else if (inScope(e.day)) at(e.day).adv += Number(e.amount) || 0;
    }
    const days = [...by.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    const collected = sum(days, (d) => d.cash);
    const advanced = sum(days, (d) => d.adv);
    const byCard = cardDays ? sum(days, (d) => d.card) : null;
    const opening = count ? r2(count.amount) : null;
    const net = r2((opening || 0) + collected + advanced - (byCard || 0) - handed);
    /* The oldest cash not covered: hand-ins name no day, so the first they
       can have paid is the first taken. The count itself is the oldest. */
    let left = handed; let oldest = null;
    const queue = [...(count && count.amount > 0 ? [{ day: count.on, net: Number(count.amount) }] : []),
      ...days.map((d) => ({ day: d.day, net: d.cash + d.adv - d.card }))];
    for (const d of queue) {
      if (d.net <= 0.005) continue;
      if (left >= d.net - 0.005) { left -= d.net; continue; }
      oldest = d.day; break;
    }
    const held = Math.max(0, net);
    out.push({ person_id: id, name: x.name, fleet_id: x.fleet_id, platforms: [...x.platforms].sort(),
      start_on: count ? count.on : from, start_basis: count ? 'count' : 'window', opening,
      collected, advanced, paid_by_card: byCard, handed_in: r2(handed), with_driver: held,
      before_window: count ? 0 : r2(Math.max(0, -net)), over_handed: count ? r2(Math.max(0, -net)) : 0,
      oldest_open_day: held > 0.005 ? oldest : null,
      days_held: held > 0.005 && oldest ? Math.max(0, Math.round((Date.parse(asOf) - Date.parse(oldest)) / 864e5)) : null,
      last_hand_in: lastHand ? { on: lastHand.on, amount: r2(lastHand.amount) } : null,
      cash_trips: days.reduce((a, d) => a + d.trips, 0) });
  }
  out.sort((a, b) => ((a.oldest_open_day || '9') < (b.oldest_open_day || '9') ? -1
    : (a.oldest_open_day || '9') > (b.oldest_open_day || '9') ? 1 : b.with_driver - a.with_driver));
  return out;
}

const TAKEN = (lo, hi, extra) => `
    SELECT dp.driver_id::text AS person_id, max(coalesce(d.full_name, dp.display_name, c.driver_name)) AS name,
           max(c.fleet_id) AS fleet_id, array_agg(DISTINCT c.platform) AS platforms,
           to_char((c.requested_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
           sum(c.cash_amount) AS cash, count(*)::int AS trips, count(*) FILTER (WHERE c.cash_amount IS NULL)::int AS unvalued
      FROM trip_cash c
      LEFT JOIN driver_platform_id dp ON dp.platform = c.platform AND dp.external_id = c.driver_ext_id AND dp.detached_at IS NULL
      LEFT JOIN driver d ON d.id = dp.driver_id
     WHERE c.requested_at >= (${lo}::date::timestamp AT TIME ZONE 'Asia/Dubai')
       AND c.requested_at <  ((${hi}::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai') ${extra}
     GROUP BY dp.driver_id, 5`;

/* readCashHeld(q, { from, to, platform, fleet, card }) — card is a cardNet
   answer read withDays over [from, to], or { absent } with the reason. */
export async function readCashHeld(q, { from, to, platform = null, fleet = null, card = null }) {
  const filtered = Boolean(platform || fleet);
  const [rows, entries] = await Promise.all([
    q(TAKEN('$1', '$2', 'AND ($3::text IS NULL OR c.platform = $3) AND ($4::text IS NULL OR c.fleet_id = $4)'), [from, to, platform, fleet]),
    q(`SELECT l.person_id::text AS person_id, max(coalesce(d.full_name, l.person_name)) AS name, l.type_code,
              to_char(l.effective_on, 'YYYY-MM-DD') AS day, sum(l.amount)::float AS amount
         FROM driver_ledger l LEFT JOIN driver d ON d.id = l.person_id
        WHERE l.type_code IN ('cash_deposit', 'cash_advance', 'repayment', 'cash_opening') AND ${STANDING('l')}
          AND l.effective_on <= $1::date GROUP BY 1, 3, 4`, [to]),
  ]);
  const counts = new Map();
  for (const e of entries) {
    if (e.type_code !== 'cash_opening') continue;
    const c = counts.get(e.person_id);
    if (!c || e.day > c.on) counts.set(e.person_id, { on: e.day, amount: Number(e.amount) || 0, name: e.name });
  }
  const people = new Map();
  let unplaced = 0; let unvalued = 0;
  const take = (rs) => {
    for (const r of rs) {
      unvalued += Number(r.unvalued) || 0;
      if (!r.person_id) { unplaced += Number(r.cash) || 0; continue; }
      const x = people.get(r.person_id) || { name: r.name, fleet_id: r.fleet_id, platforms: new Set(), days: [] };
      for (const pl of r.platforms || []) x.platforms.add(pl);
      x.days.push({ day: r.day, cash: Number(r.cash) || 0, trips: Number(r.trips) || 0 });
      people.set(r.person_id, x);
    }
  };
  take(rows);
  const cardOk = Boolean(card && !card.absent);
  const cardDays = cardOk ? new Map([...card.by].map(([id, v]) => [String(id), new Map((v.days || []).map((d) => [d.day, Number(d.on_cash) || 0]))])) : null;
  /* A driver counted before the window needs what he took between the count
     and the window's first day too. Nobody counted: no second read. */
  const early = filtered ? [] : [...counts].filter(([, c]) => nextDay(c.on) < from);
  if (early.length) {
    const ids = early.map(([id]) => Number(id));
    const lo = nextDay(early.map(([, c]) => c.on).sort()[0]);
    const hi = daysBack(from, 1);
    take(await q(TAKEN('$1', '$2', 'AND dp.driver_id = ANY($3::bigint[])'), [lo, hi, ids]));
    if (cardOk) {
      const net = await cardNet(q, ids, { from: lo, to: hi, withDays: true });
      for (const [id, v] of net.by) {
        const m = cardDays.get(String(id)) || new Map();
        for (const d of v.days || []) m.set(d.day, (m.get(d.day) || 0) + (Number(d.on_cash) || 0));
        cardDays.set(String(id), m);
      }
    }
  }
  const today = dubaiToday();
  const list = holdings({ from, to, asOf: to < today ? to : today, people, entries, counts, cardDays, filtered });
  const counted = list.filter((x) => x.start_basis === 'count');
  return {
    from, to, filtered, people: list, unplaced_cash: r2(unplaced), unvalued_trips: unvalued,
    counted: counted.length, earliest_count: counted.map((x) => x.start_on).sort()[0] || null,
    handins_ever: entries.some((e) => e.type_code === 'cash_deposit'),
    advances_ever: entries.some((e) => e.type_code === 'cash_advance'),
    value: r2(sum(list, (x) => x.with_driver) + unplaced),
    build: { opening: counted.length ? sum(counted, (x) => x.opening) : null,
      collected: r2(sum(list, (x) => x.collected) + unplaced), advanced: sum(list, (x) => x.advanced),
      paid_by_card: cardOk ? sum(list, (x) => x.paid_by_card) : null, handed_in: sum(list, (x) => x.handed_in),
      before_window: r2(sum(list, (x) => x.before_window) + sum(list, (x) => x.over_handed)) },
    filtered_reason: filtered ? FILTERED : null,
  };
}

/* The answer a page draws: the build line by line, each line a value or
   absent with its true reason, and the figure they add up to. */
export function cashHeldAnswer(held, { card, unmatched = null, staleDays = 3 } = {}) {
  const f2 = (n) => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const b = held.build;
  const noHand = held.filtered ? held.filtered_reason : held.handins_ever ? null
    : 'no hand-in has ever been recorded, so cash already given to the office is still in this figure';
  const noAdv = held.filtered ? held.filtered_reason : held.advances_ever ? null : 'no cash advance has ever been recorded';
  const cardWhy = b.paid_by_card != null ? null : held.filtered ? held.filtered_reason : (card?.absent || 'the card payments could not be read');
  const lines = [
    held.counted ? { key: 'opening', label: 'Opening counts', value: b.opening, absent_reason: null,
      note: `${held.counted} driver${held.counted === 1 ? '' : 's'} counted, the first on ${held.earliest_count}` } : null,
    { key: 'collected', label: 'Cash fares collected', value: b.collected, absent_reason: null },
    { key: 'advanced', label: 'Cash advances', value: noAdv ? null : b.advanced, absent_reason: noAdv },
    { key: 'card', label: 'Card-machine payments', value: b.paid_by_card == null ? null : r2(-b.paid_by_card), absent_reason: cardWhy },
    { key: 'handins', label: 'Hand-ins', value: noHand ? null : r2(-b.handed_in), absent_reason: noHand },
    b.before_window ? { key: 'before', label: 'Handed in from cash taken before these dates', value: b.before_window, absent_reason: null } : null,
  ].filter(Boolean);
  const atMost = [noHand, cardWhy, !cardWhy && unmatched > 0
    ? `AED ${f2(unmatched)} of card payments are not placed on a driver yet, and some may have paid this cash` : null]
    .filter(Boolean).filter((x, i, a) => a.indexOf(x) === i);
  const holders = held.people.filter((x) => x.with_driver > 0);
  const dated = holders.filter((x) => x.days_held != null);
  const oldest = dated.reduce((m, x) => (!m || x.oldest_open_day < m.oldest_open_day ? x : m), null);
  const stale = dated.filter((x) => x.days_held > staleDays);
  return {
    value: held.value, at_most: atMost.length > 0, at_most_reasons: atMost, lines,
    from: held.from, to: held.to, counted: held.counted, holders: holders.length,
    start_note: held.counted
      ? `Counted from each driver's opening count where there is one (${held.counted}), otherwise from ${held.from}`
      : `Counted from ${held.from}: no driver has an opening count yet, so cash held before that day is not in it`,
    oldest: oldest ? { on: oldest.oldest_open_day, days: oldest.days_held, person_id: oldest.person_id, name: oldest.name } : null,
    stale: { days: staleDays, drivers: stale.length, amount: sum(stale, (x) => x.with_driver) },
    unplaced_cash: held.unplaced_cash, unvalued_trips: held.unvalued_trips,
  };
}

/* The whole read for a caller that has no statement in hand. */
export async function cashHeld(q, { from, to, platform = null, fleet = null, staleDays = 3, today = dubaiToday() }) {
  const end = to < today ? to : today;
  let card; let unmatched = null;
  if (platform || fleet) card = { absent: FILTERED, by: new Map() };
  else {
    card = await cardNet(q, null, { from, to: end, today, withDays: true })
      .catch((e) => ({ absent: `the card payments could not be read (${String(e.message || e).slice(0, 120)})`, by: new Map() }));
    if (!card.absent) unmatched = await unplacedCard(q, card);
  }
  const held = await readCashHeld(q, { from, to: end, platform, fleet, card });
  return { held, card, answer: cashHeldAnswer(held, { card, unmatched, staleDays }) };
}

/* Card money that reached the bank without paying a fare we hold: on no
   driver, or more than that driver's fares. Never taken off anybody's cash. */
export async function unplacedCard(q, net) {
  const [u] = await q(`SELECT coalesce(sum(p.amount) FILTER (WHERE p.amount > 0), 0)::float AS amount
      FROM card_payment p LEFT JOIN card_id_person m ON m.emirates_id = p.emirates_id
     WHERE p.txn_day BETWEEN $1::date AND $2::date AND m.person_id IS NULL`, [net.from, net.card_to]);
  return r2(sum([...net.by.values()], (v) => v.unexplained) + (Number(u?.amount) || 0));
}
