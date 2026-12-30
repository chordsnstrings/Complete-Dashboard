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
   30 days before the last day, or at the window's first day when that is
   earlier, and the answer says from when: what they held before it is not
   known, so it is not in the figure.

   Until the review of 2026-12-25 he started at the window's first day, always.
   Cash held is a position on a DAY, so on one evening it read "at most AED
   0.00" for Today, a few hundred on the first days of a month ("This month",
   the dates every page opens on) and the thirty days' figure on Cash hand-in:
   three figures for one evening, and "at most" untrue of the first two. Every
   window of up to 30 days that ends on one day now gives one figure.

   ── WHY "AT MOST" ──────────────────────────────────────────────────────
   Until hand-ins are recorded, cash already given to the office is still in
   here. Until every card payment is placed on a driver, some of what a rider
   paid by card is still in here as cash. Both push one way, so the figure is
   a ceiling and says which of the two is the reason.

   ── DAY BY DAY, AND NEVER BELOW NOUGHT ─────────────────────────────────
   A driver nobody has counted who hands in AED 900 against AED 600 taken in
   these dates is not holding minus 300: he handed in cash from before them.
   His own figure stops at nought and the 300 is carried in `before_window`,
   so the fleet's total is never pulled down by it.

   The days are walked in order, because a hand-in can only be cash he already
   had. Added up in one sum, AED 500 handed in on the 1st (last month's cash)
   paid for the AED 200 he took on the 3rd, and a driver with 200 in his pocket
   read as holding nothing, under a figure that says "at most" (review of
   2026-12-25, proved in test/cash_held_days.test.mjs).

   ── A REPAYMENT ────────────────────────────────────────────────────────
   Every advance is paid back with the one ledger type, and only a CASH
   advance is in this figure. So a repayment takes back cash advances still
   out and no more: a salary advance of 500, given and repaid, used to lower
   the fares a driver holds by 500.

   ── ONE FLEET OR ONE PLATFORM ──────────────────────────────────────────
   A hand-in, an advance, a count and a card payment are each recorded
   against a PERSON. A filtered answer cannot split them, so it takes none of
   them off, and says so — the rule the statement's own places follow. It
   used to subtract the whole person's hand-ins from one platform's cash. */
import { cardNet, dubaiToday, daysBack } from '../src/card_notes.js';
import { ON_PERSON } from '../src/card_holder.js';
import { takenWaiting } from './cash_taken.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const sum = (xs, f = (x) => x) => r2(xs.reduce((a, x) => a + (Number(f(x)) || 0), 0));
const nextDay = (d) => daysBack(d, -1);
const FILTERED = 'a hand-in, a cash advance and a card payment are each recorded against a person, not a fleet or a platform, so none is taken off here';

/* An entry that still counts: not written to test a form, and neither half of
   a correction (an entry that names another in reverses_id undoes it). */
export const STANDING = (a) => `${a}.entry_source <> 'verification' AND ${a}.reverses_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM driver_ledger undo WHERE undo.reverses_id = ${a}.id)`;

/* HOW AN ADVANCE WAS PAID DECIDES WHAT IT DOES TO THE CASH (review of 2026-12-28).
   This file never read it, so an advance "Kept from the cash the driver holds"
   raised the advance and left the cash alone: a driver holding 300 who kept 100
   was asked for 400. And an advance by bank transfer raised the cash he holds
   although no cash moved.
     cash (or not said)   the office's cash is with him now: + advance
     cash_in_hand         cash he held is his advance now:   − kept
     any other way        no cash moved: nothing here, the advance book has it
   The operator's rule (docs/WHERE-THE-MONEY-PLAN.md, 2026-09-22) is cash fares
   + cash advanced − cash handed back, and it is about cash; no line of it makes
   a bank transfer a float to hand back. Read once here, by the entry's own
   `settles_via`, so undoing the entry undoes both halves of it. */
export const ADVANCE_AS = (a) => `(CASE WHEN ${a}.type_code <> 'cash_advance' OR coalesce(${a}.settles_via, 'cash') = 'cash' THEN ${a}.type_code
   WHEN ${a}.settles_via = 'cash_in_hand' THEN 'advance_kept' ELSE 'advance_elsewhere' END)`;

/* The arithmetic, with no database: `people` is a Map person_id →
   { name, fleet_id, platforms:Set, days:[{day, cash, trips}] }, `entries` the
   ledger rows [{person_id, name, day, type_code, amount}], `counts` a Map
   person_id → {on, amount}, `cardDays` a Map person_id → Map(day → on_cash)
   or null when card cannot be taken off. */
export function holdings({ from, to, datesFrom = from, asOf = to, people, entries, counts, cardDays, filtered = false }) {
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
    const at = (day) => { if (!by.has(day)) by.set(day, { day, cash: 0, trips: 0, given: 0, back: 0, card: 0, hand: 0, kept: 0 }); return by.get(day); };
    for (const d of x.days) if (inScope(d.day)) { const r = at(d.day); r.cash += Number(d.cash) || 0; r.trips += Number(d.trips) || 0; }
    for (const [day, v] of card || []) if (inScope(day)) at(day).card += Number(v) || 0;
    let lastHand = null; let handedIn = 0; const inDates = (day) => day >= datesFrom && day <= to;
    for (const e of byPerson.get(id) || []) {
      const v = Number(e.amount) || 0;
      if (e.type_code === 'cash_deposit') {
        /* stored negative: it lowers what the driver owes */
        if (!lastHand || e.day > lastHand.on) lastHand = { on: e.day, amount: 0 };
        if (e.day === lastHand.on) lastHand.amount += -v;
        if (inDates(e.day)) handedIn += -v;
        if (inScope(e.day)) at(e.day).hand += -v;
      } else if (e.type_code === 'advance_kept') { if (inScope(e.day)) at(e.day).kept += v;
      } else if (inScope(e.day)) { if (v > 0) at(e.day).given += v; else at(e.day).back += -v; }
    }
    const opening = count ? r2(count.amount) : null;
    /* What he holds, the oldest first: hand-ins name no day, so the first
       cash they can have paid is the first taken. The count is the oldest. */
    const queue = count && count.amount > 0 ? [{ day: count.on, left: Number(count.amount) }] : [];
    let advOut = 0; let short = 0;
    const days = [...by.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    for (const d of days) {
      advOut += d.given;
      const back = Math.min(d.back, advOut); advOut -= back;
      d.adv = d.given - back;
      const net = d.cash + d.adv - d.card;
      let pay = d.hand + d.kept + Math.max(0, -net);
      if (net > 0.005) queue.push({ day: d.day, left: net });
      while (pay > 0.005 && queue.length) {
        const take = Math.min(pay, queue[0].left); pay -= take; queue[0].left -= take;
        if (queue[0].left <= 0.005) queue.shift();
      }
      if (pay > 0.005) short += pay;
      d.with_driver = sum(queue, (y) => y.left);
    }
    const collected = sum(days, (d) => d.cash);
    const advanced = sum(days, (d) => d.adv);
    const byCard = cardDays ? sum(days, (d) => d.card) : null;
    const held = sum(queue, (y) => y.left);
    const oldest = queue[0]?.day || null;
    out.push({ person_id: id, name: x.name, fleet_id: x.fleet_id, platforms: [...x.platforms].sort(),
      start_on: count ? count.on : from, start_basis: count ? 'count' : 'window', opening,
      collected, advanced, kept: sum(days, (d) => d.kept), paid_by_card: byCard, handed_in: sum(days, (d) => d.hand), with_driver: held,
      before_window: count ? 0 : r2(short), over_handed: count ? r2(short) : 0,
      oldest_open_day: held > 0.005 ? oldest : null,
      days_held: held > 0.005 && oldest ? Math.max(0, Math.round((Date.parse(asOf) - Date.parse(oldest)) / 864e5)) : null,
      last_hand_in: lastHand ? { on: lastHand.on, amount: r2(lastHand.amount) } : null,
      cash_trips: days.reduce((a, d) => a + d.trips, 0),
      /* the part that is not a cash advance: an advance is in Net owed too,
         and the exposure ratio counts it once (api/driver_accounts.js) */
      fares_held: r2(Math.max(0, held - Math.max(0, advanced))),
      in_dates: { handed_in: r2(handedIn), advanced: sum(days.filter((d) => inDates(d.day)), (d) => d.adv), kept: sum(days.filter((d) => inDates(d.day)), (d) => d.kept) },
      by_day: days.map((d) => ({ day: d.day, trips: d.trips, collected: r2(d.cash), advanced: r2(d.adv), kept: r2(d.kept), paid_by_card: r2(d.card), handed_in: r2(d.hand), with_driver: d.with_driver })) });
  }
  out.sort((a, b) => ((a.oldest_open_day || '9') < (b.oldest_open_day || '9') ? -1
    : (a.oldest_open_day || '9') > (b.oldest_open_day || '9') ? 1 : b.with_driver - a.with_driver));
  return out;
}

const TAKEN = (lo, hi, extra) => `
    SELECT dp.driver_id::text AS person_id, max(coalesce(d.full_name, dp.display_name, c.driver_name)) AS name,
           max(c.fleet_id) AS fleet_id, array_agg(DISTINCT c.platform) AS platforms,
           to_char((c.requested_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
           sum(c.cash_amount) AS cash, count(*)::int AS trips, count(*) FILTER (WHERE c.cash_amount IS NULL)::int AS unvalued,
           array_agg(c.fleet_id ORDER BY c.requested_at DESC) FILTER (WHERE c.platform = 'uber') AS uber_fleets
      FROM trip_cash c
      LEFT JOIN driver_platform_id dp ON dp.platform = c.platform AND dp.external_id = c.driver_ext_id AND dp.detached_at IS NULL
      LEFT JOIN driver d ON d.id = dp.driver_id
     WHERE c.requested_at >= (${lo}::date::timestamp AT TIME ZONE 'Asia/Dubai')
       AND c.requested_at <  ((${hi}::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai') ${extra}
     GROUP BY dp.driver_id, 5`;

/* readCashHeld(q, { from, to, platform, fleet, card, person }) — card is a
   cardNet answer read withDays from heldFromDay() to `to`, or { absent } with
   the reason. Read over fewer days than that it is read again here (`cardFrom`
   is the first day the caller's covers): a one-day window ending after the card
   sheet's last day has no card answer at all, and the same evening asked of
   thirty days has;
   person narrows it to one driver, for the pages about one (the same rule, so
   his own page and the fleet's list cannot hold two figures for him).
   Two counts of one driver on one day: the one entered last is the count. They
   were added together, so correcting AED 300 to 250 made him hold 550. */
export const HELD_DAYS = 30;
/* In which fleet a driver takes cash on Uber: the fleet of the latest such trip
   first, with the day of the last one in each. A person's own `fleet_id` above is
   the fleet of the oldest day read, on any platform, and sent whoever blocks a
   driver in Uber (api/cash_stop.js) to the other fleet's portal. */
const uberFleets = (rows) => { const out = []; for (const r of [...rows].sort((a, b) => (a.day < b.day ? 1 : -1))) for (const f of r.uber_fleets || []) if (!out.some((x) => x.fleet_id === f)) out.push({ fleet_id: f, last: r.day }); return out; };
export const heldFromDay = (from, to) => [from, daysBack(to, HELD_DAYS - 1)].sort()[0];
export async function readCashHeld(q, { from: datesFrom, to, platform = null, fleet = null, card: given = null, cardFrom = datesFrom, person = null }) {
  const filtered = Boolean(platform || fleet);
  const from = heldFromDay(datesFrom, to);
  const card = filtered || !given || cardFrom <= from ? given
    : await cardNet(q, person ? [Number(person)] : null, { from, to, withDays: true })
      .catch((e) => ({ absent: `the card payments could not be read (${String(e.message || e).slice(0, 120)})`, by: new Map() }));
  const [rows, all, [ever]] = await Promise.all([
    q(TAKEN('$1', '$2', 'AND ($3::text IS NULL OR c.platform = $3) AND ($4::text IS NULL OR c.fleet_id = $4) AND ($5::bigint IS NULL OR dp.driver_id = $5)'), [from, to, platform, fleet, person]),
    q(`SELECT l.person_id::text AS person_id, max(coalesce(d.full_name, l.person_name)) AS name, ${ADVANCE_AS('l')} AS type_code,
              to_char(l.effective_on, 'YYYY-MM-DD') AS day,
              (CASE WHEN min(l.type_code) = 'cash_opening' THEN (array_agg(l.amount ORDER BY l.id DESC))[1] ELSE sum(l.amount) END)::float AS amount
         FROM driver_ledger l LEFT JOIN driver d ON d.id = l.person_id
        WHERE l.type_code IN ('cash_deposit', 'cash_advance', 'repayment', 'cash_opening') AND ${STANDING('l')}
          AND l.effective_on <= $1::date AND ($2::bigint IS NULL OR l.person_id = $2) GROUP BY 1, 3, 4`, [to, person]),
    q(`SELECT bool_or(l.type_code = 'cash_deposit') AS handins, bool_or(l.type_code = 'cash_advance') AS advances FROM driver_ledger l
        WHERE l.type_code IN ('cash_deposit', 'cash_advance') AND ${STANDING('l')} AND ($1::bigint IS NULL OR l.person_id = $1)`, [person]),
  ]);
  const entries = all.filter((e) => e.type_code !== 'advance_elsewhere');
  const counts = new Map();
  for (const e of entries) {
    if (e.type_code !== 'cash_opening') continue;
    const c = counts.get(e.person_id);
    if (!c || e.day > c.on) counts.set(e.person_id, { on: e.day, amount: Number(e.amount) || 0, name: e.name });
  }
  const people = new Map();
  let unplaced = 0; let unvalued = 0; const uberRows = new Map();
  const take = (rs) => {
    for (const r of rs) {
      unvalued += Number(r.unvalued) || 0;
      if (!r.person_id) { unplaced += Number(r.cash) || 0; continue; }
      const x = people.get(r.person_id) || { name: r.name, fleet_id: r.fleet_id, platforms: new Set(), days: [] };
      for (const pl of r.platforms || []) x.platforms.add(pl);
      x.days.push({ day: r.day, cash: Number(r.cash) || 0, trips: Number(r.trips) || 0 });
      people.set(r.person_id, x); if (r.uber_fleets) uberRows.set(r.person_id, [...(uberRows.get(r.person_id) || []), r]);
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
  const list = holdings({ from, to, datesFrom, asOf: to < today ? to : today, people, entries, counts, cardDays, filtered });
  const counted = list.filter((x) => x.start_basis === 'count');
  return {
    from, to, filtered, card, people: list, uber: new Map([...uberRows].map(([id, rs]) => [Number(id), uberFleets(rs)])), unplaced_cash: r2(unplaced), unvalued_trips: unvalued,
    counted: counted.length, earliest_count: counted.map((x) => x.start_on).sort()[0] || null,
    /* recorded up to the last day, and recorded at all: "never" is said only
       when it is never */
    handins_by: entries.some((e) => e.type_code === 'cash_deposit'), handins_ever: Boolean(ever?.handins),
    advances_by: all.some((e) => /advance/.test(e.type_code)), advances_ever: Boolean(ever?.advances),
    in_dates: { handed_in: sum(list, (x) => x.in_dates.handed_in), advanced: sum(list, (x) => x.in_dates.advanced), kept: sum(list, (x) => x.in_dates.kept) },
    value: r2(sum(list, (x) => x.with_driver) + unplaced),
    build: { opening: counted.length ? sum(counted, (x) => x.opening) : null,
      collected: r2(sum(list, (x) => x.collected) + unplaced), advanced: sum(list, (x) => x.advanced), kept: sum(list, (x) => x.kept),
      paid_by_card: cardOk ? sum(list, (x) => x.paid_by_card) : null, handed_in: sum(list, (x) => x.handed_in),
      before_window: r2(sum(list, (x) => x.before_window) + sum(list, (x) => x.over_handed)) },
    filtered_reason: filtered ? FILTERED : null,
  };
}

/* The answer a page draws: the build line by line, each line a value or
   absent with its true reason, and the figure they add up to. */
/* 2026-12-01 → 1 Dec 2026: these sentences are printed as they stand. */
export const DMY = (iso) => `${Number(String(iso).slice(8, 10))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(String(iso).slice(5, 7)) - 1]} ${String(iso).slice(0, 4)}`;
export function cashHeldAnswer(held, { card, unmatched = null, staleDays = 3 } = {}) {
  const f2 = (n) => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const b = held.build;
  const by = (known, ever, what) => (known ? null : ever ? `no ${what} is recorded up to ${DMY(held.to)}` : `no ${what} has ever been recorded`);
  const noHandIn = by(held.handins_by ?? held.handins_ever, held.handins_ever, 'hand-in');
  const noHand = held.filtered ? held.filtered_reason : noHandIn && `${noHandIn}, so cash already given to the office is still in this figure`;
  const noAdv = held.filtered ? held.filtered_reason : by(held.advances_by ?? held.advances_ever, held.advances_ever, 'cash advance');
  const cardWhy = b.paid_by_card != null ? null : held.filtered ? held.filtered_reason : (card?.absent || 'the card payments could not be read');
  const lines = [
    held.counted ? { key: 'opening', label: 'Opening counts', value: b.opening, absent_reason: null,
      note: `${held.counted} driver${held.counted === 1 ? '' : 's'} counted, the first on ${DMY(held.earliest_count)}` } : null,
    { key: 'collected', label: 'Cash fares collected', value: b.collected, absent_reason: null },
    { key: 'advanced', label: 'Cash advances', value: noAdv ? null : b.advanced, absent_reason: noAdv },
    { key: 'card', label: 'Card-machine payments', value: b.paid_by_card == null ? null : r2(-b.paid_by_card), absent_reason: cardWhy },
    { key: 'handins', label: 'Hand-ins', value: noHand ? null : r2(-b.handed_in), absent_reason: noHand },
    b.kept ? { key: 'kept', label: 'Kept by drivers as an advance', value: r2(-b.kept), absent_reason: null } : null,
    /* cash he had from before the first day here, or, for a counted driver, more than his count */
    b.before_window ? { key: 'before', label: 'Hand-ins and card payments above the cash on record', value: b.before_window, absent_reason: null } : null,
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
      ? `Counted from each driver's opening count where there is one (${held.counted}), otherwise from ${DMY(held.from)}`
      : `Counted from ${DMY(held.from)}: no driver has an opening count yet, so cash held before that day is not in it`,
    oldest: oldest ? { on: oldest.oldest_open_day, days: oldest.days_held, person_id: oldest.person_id, name: oldest.name } : null,
    stale: { days: staleDays, drivers: stale.length, amount: sum(stale, (x) => x.with_driver) },
    unplaced_cash: held.unplaced_cash, unvalued_trips: held.unvalued_trips,
  };
}

/* BESIDE THE FIGURE, NEVER IN IT: cash Operations took from the driver that
   Accounts has not accepted (api/cash_taken.js). `with_driver` stays what it is
   until then, and every page that prints it can say what waits. */
export async function withTaken(q, people, person = null) {
  const t = people.length ? await takenWaiting(q, { person }) : new Map();
  for (const x of people) x.taken = t.get(Number(x.person_id)) || null;
  return people;
}

/* The whole read for a caller that has no statement in hand. */
export async function cashHeld(q, { from: datesFrom, to, platform = null, fleet = null, staleDays = 3, today = dubaiToday(), person = null }) {
  const end = to < today ? to : today;
  const from = heldFromDay(datesFrom, end);
  let card; let unmatched = null;
  if (platform || fleet) card = { absent: FILTERED, by: new Map() };
  else {
    card = await cardNet(q, person ? [person] : null, { from, to: end, today, withDays: true })
      .catch((e) => ({ absent: `the card payments could not be read (${String(e.message || e).slice(0, 120)})`, by: new Map() }));
    if (!card.absent) unmatched = person ? r2(card.by.get(String(person))?.unexplained) : await unplacedCard(q, card);
  }
  const held = await readCashHeld(q, { from: datesFrom, to: end, platform, fleet, card, cardFrom: from, person });
  await withTaken(q, held.people, person);
  return { held, card, answer: cashHeldAnswer(held, { card, unmatched, staleDays }) };
}

/* EACH OF A FEW DRIVERS FROM A DAY OF THEIR OWN (`starts`, person to day), for the
   drivers whose Uber cash is blocked (api/cash_stop.js). Everybody else's figure
   starts 30 days before today, so a driver who hands nothing in holds less every
   day as the old fares leave the window: AED 1,800 on the day of the block read
   as nothing a month later, and "allow cash again" for cash that never came. A
   blocked driver is counted from the 30 days before the block until the cash is
   in. A driver somebody has counted starts at that count, as everywhere. */
export async function heldSince(q, starts, { to = dubaiToday() } = {}) {
  const ids = [...starts.keys()].map(Number); if (!ids.length) return new Map();
  const entries = await q(`SELECT l.person_id::text AS person_id, max(l.person_name) AS name, ${ADVANCE_AS('l')} AS type_code, to_char(l.effective_on, 'YYYY-MM-DD') AS day,
        (CASE WHEN min(l.type_code) = 'cash_opening' THEN (array_agg(l.amount ORDER BY l.id DESC))[1] ELSE sum(l.amount) END)::float AS amount
      FROM driver_ledger l WHERE l.type_code IN ('cash_deposit', 'cash_advance', 'repayment', 'cash_opening') AND ${STANDING('l')} AND l.effective_on <= $1::date AND l.person_id = ANY($2::bigint[]) GROUP BY 1, 3, 4`, [to, ids]);
  const counts = new Map();
  for (const e of entries) if (e.type_code === 'cash_opening' && e.day > (counts.get(e.person_id)?.on || '')) counts.set(e.person_id, { on: e.day, amount: Number(e.amount) || 0, name: e.name });
  const own = new Map(ids.map((id) => [String(id), counts.has(String(id)) ? nextDay(counts.get(String(id)).on) : starts.get(id) ?? starts.get(String(id))]));
  const lo = [...own.values()].sort()[0];
  const [rows, card] = await Promise.all([q(TAKEN('$1', '$2', 'AND dp.driver_id = ANY($3::bigint[])'), [lo, to, ids]), cardNet(q, ids, { from: lo, to, withDays: true }).catch(() => null)]);
  const out = new Map();
  for (const [id, from] of own) {
    const mine = rows.filter((r) => r.person_id === id); const x = { name: mine[0]?.name || null, fleet_id: mine[0]?.fleet_id || null, platforms: new Set(mine.flatMap((r) => r.platforms || [])), days: mine.map((r) => ({ day: r.day, cash: Number(r.cash) || 0, trips: Number(r.trips) || 0 })) };
    const paid = card && !card.absent ? new Map([[id, new Map(([...card.by].find(([k]) => String(k) === id)?.[1].days || []).map((d) => [d.day, Number(d.on_cash) || 0]))]]) : null;
    const [h] = holdings({ from, to, people: new Map([[id, x]]), entries: entries.filter((e) => e.person_id === id && e.type_code !== 'advance_elsewhere'), counts: new Map(counts.has(id) ? [[id, counts.get(id)]] : []), cardDays: paid });
    out.set(Number(id), h);
  }
  return out;
}

/* Card money that reached the bank without paying a fare we hold: on no
   driver, or more than that driver's fares. Never taken off anybody's cash. */
export async function unplacedCard(q, net) {
  const [u] = await q(`SELECT coalesce(sum(p.amount) FILTER (WHERE p.amount > 0), 0)::float AS amount
      FROM card_payment p LEFT JOIN card_id_person m ON m.emirates_id = p.emirates_id
     WHERE p.txn_day BETWEEN $1::date AND $2::date AND ${ON_PERSON('p')} IS NULL`, [net.from, net.card_to]);
  return r2(sum([...net.by.values()], (v) => v.unexplained) + (Number(u?.amount) || 0));
}
