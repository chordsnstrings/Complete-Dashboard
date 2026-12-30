/* WHERE THE MONEY IS — one statement, for the fleet and for one driver.
   ═══════════════════════════════════════════════════════════════════════
   The operator, 2026-12-24: "we need an easy option for the operations to
   understand where the money is". docs/WHERE-THE-MONEY-PLAN.md, Phase 1.

   Two figures measured INDEPENDENTLY, meeting at one check line:

     TOP     Riders paid − the platforms' fees + tips, tolls and refunds
             = Earned                         (what the work brought in)
     BOTTOM  In the bank + With the office + With drivers
             + Owed by platforms + Owed by hotels
             = where that money is now        (what each place holds)

   and the difference between them is Unexplained, itemised by the reasons
   we can name. Neither side is derived from the other, so the check is a
   check: on 1–23 Dec 2026 Uber's half closed to AED 174 of AED 699,688
   (measured before this was written, from the production answers of
   /api/revenue, /api/finance/payouts and /api/settlement/mix).

   ── WHAT EACH PLACE IS, AND WHY THAT SOURCE ─────────────────────────────
   Uber, fleet-wide. Uber's own DAILY FLEET STATEMENT (platform_account_day,
     basis 'statement'). Uber wires the fleet on Mondays for the Mon–Sun week
     before (every December wire was a Monday; COVERAGE trap "UBER PAYS
     WEEKLY"), and its statement's opening balances telescope to the wire to
     the fils: for a day d,
         credited(d) = opening(d+1) − opening(d) − bank_transferred(d)
     (bank_transferred is negative on a wire day), and the seven days of a
     week sum to the next Monday's opening, which IS the wire
     (balance_delta 0 on every December wire). So a window day is "in the
     bank" exactly when the wire for its week has arrived, and "owed by
     Uber" until then, landing on the Monday after its week. The daily
     closing balance does NOT chain into the next opening (ecosine drifted
     AED 10,486 over Nov 30 → Dec 23), which is why the opening is used and
     the closing only for the last stored day.
     Uber's fee is its per-trip service fee (rollup_day.uber_fees, from the
     payments report), VAT on it and Uber's tips and refunds are the
     statement's own taxes / tips / refunds_expenses columns. A day Uber has
     not stated yet (today, a gap) is valued from its trips — fare + fee −
     cash — and said to be.
   Uber, one driver. Uber's per-driver DAILY PAYOUT (driver_payout_day, the
     earner's netOutstanding, already net of the cash they hold; daily rows
     only — CAL-M7), which agrees with the wires within ±0.8% a week where
     the per-driver statement is 4–6% under them (it barely carries refunds).
     The driver's share of a fleet wire is a share, not a receipt, and the
     page says so.
   Bolt and Yango. Earned AFTER their commission, by the tier computation's
     own CTEs (src/driver_tiers.js COMMISSION_CTES, the operator's ruling of
     2026-12-18, FIX-STATUS TIERNET): Bolt's own order where it sent one,
     Yango's ledger fee where it carries one, otherwise the share each
     platform kept over these dates. Due to the fleet = earned − the cash the
     driver took (Bolt books its commission on cash rides against the fleet
     balance; derivation in api/earnings_breakdown_routes.js). Bolt pays on
     Mondays too (205 of 205 Bolt payments on record) but states no period,
     so the Monday rule is APPLIED to Bolt, said in the note, not observed.
     Yango sends no payout record at all (api/payout_routes.js
     PAYOUT_PROVIDERS), so what Yango owes is shown as due and NOT TRACKED.
   The hotel. Its fares, split by how the guest paid: cash to the driver
     (in trip cash), cash taken by a supervisor (cash-supervisor — staff,
     not the driver), card on the car's machine (pos-driver/pos-supervisor →
     Network International → the bank), charged to the room or to a salary
     (on account — nothing records one being settled: Owed by hotels).
   Cash. trip_cash (sql/schema_v136.sql): completed trips the driver held
     cash for, at the platform's own cash figure where it filed one — the
     figure /api/settlement/mix calls Cash in hand. Less the card payments
     that paid cash fares (src/card_notes.js cardNet: from 1 Aug 2026, placed
     on a person, so a fleet- or platform-filtered answer cannot split it and
     says so), less hand-ins (driver_ledger cash_deposit — none recorded on
     production on 2026-12-24, which is why With the office is absent).

   ── WHAT THIS FILE DOES NOT DO ──────────────────────────────────────────
   It does not replace Money in and out's Net earnings (kpis.accounted):
   that leaves Bolt and Yango before commission on days no statement covers
   and counts Uber's statement net without tips or refunds. The two differ
   by design and the page names the difference rather than hiding it.
   It does not write. It never mints a person. */
import { HAS_FARE_SQL, UBER_FEE_SQL } from './income_sql.js';
import { ALL_PAYOUTS } from './payout_routes.js';
import { COMMISSION_CTES } from '../src/driver_tiers.js';
import { cardNet, dubaiToday } from '../src/card_notes.js';
import { readCashHeld, cashHeldAnswer, cashHeld, withTaken, unplacedCard, STANDING, DMY } from './cash_held.js';
import { takenWaiting } from './cash_taken.js';
import { SUPERVISORS } from './ledger_routes.js';
import { signedInActor } from './access/actor.js';
import { makeNetSplit, makePersonLines } from './net_split.js';
import { investorBlock } from './investor.js';
import { closedMonthOf } from './month_close.js';
import { payInvoice, otherPrice } from './hotel_invoices.js';
import { netByDay } from './net_days.js';
import { costStatement } from './cost_statement.js';
import { closedMonthRefusal } from './period_lock.js';
import { EBITDA_WHY } from './public/terms.js';
import { filedStatement, runningWeekSql, runningWeekOf } from './statement_fill_sql.js';
import { recoveredReceived, recoveredToCome } from './unbooked_sql.js';

/* "1 day", "2 days": the sentences below said "2 day(s)" on the page. */
const cnt = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
/* What the sentences below print in place of 'ecosine' and '2026-12-28'
   (audit of 2026-12-24): the fleet's name, and the date as every page writes
   it. */
const fleetName = (f) => ({ ecosine: 'Ecosine', egari: 'Egari' })[String(f || '').toLowerCase()] || String(f || '');
const onDay = (d) => (/^\d{4}-\d{2}-\d{2}/.test(String(d)) ? DMY(d) : String(d));

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
/** '2026-12-07' as the pages write a day: 7 Dec 2026. */
const f2 = (n) => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const N = (v) => (v == null || v === '' ? null : Number(v));
const sum = (xs, f = (x) => x) => r2(xs.reduce((a, x) => a + (Number(f(x)) || 0), 0));
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
export const addDays = (day, n) => {
  const t = Date.parse(`${iso(day)}T12:00:00Z`);
  return new Date(t + n * 864e5).toISOString().slice(0, 10);
};
/* The Monday that pays a day's money: the Monday after the day's own
   Mon–Sun week — the inverse of settlesWeek (src/sources/uber_payout.js),
   which test/where_money.test.mjs holds the two to. */
export const payMonday = (day) => {
  const t = Date.parse(`${iso(day)}T12:00:00Z`);
  const dow = new Date(t).getUTCDay() || 7;               // Mon 1 … Sun 7
  return addDays(day, 8 - dow);
};

/* What became of one platform-fleet-day's money that the platform pays
   weekly: in the bank if the wire for its week has arrived, owed — landing
   on that Monday — if not. A Bolt balance-ledger row and its later register
   row can sit up to two days apart (ALL_PAYOUTS), so a wire is looked for
   on the Monday and the two days after. `today` decides overdue. */
export function settleOf(wireDays, platform, fleet, day, today) {
  const monday = payMonday(day);
  for (let k = 0; k <= 2; k++) {
    const w = wireDays.get(`${platform}|${fleet}|${addDays(monday, k)}`);
    if (w) return { paid: true, on: addDays(monday, k), wire: w };
  }
  /* Overdue only once the last day a wire is looked for (Monday + 2) has
     passed: on the Tuesday a Bolt payment is still on time (review of
     2026-12-24 found it flagged as late). */
  return { paid: false, on: monday, overdue: addDays(monday, 2) < today };
}

/* ══ THE FLEET STATEMENT, AS ARITHMETIC ═════════════════════════════════
   Pure: every number the route read goes in, the statement comes out, so
   the identity can be tested without a database. `parts`:
     from, to, today, fleet, platform
     uberDays[]   {fleet, day, fares, fee, cash, st: {opening, closing, bank,
                   tips, taxes, refunds} | null, nextOpening}
     others[]     {platform, fleet, day, fares, off, cash}  (bolt/yango/hotel)
     commission   {bolt: {measured, kept, n}, yango: {...}}
     cashBasis    {bolt_price, fare_only, unvalued}     amounts / trips
     hotel        {cash_supervisor, card, on_account, salary}
     card         {on_cash, on_pos, unmatched, absent, card_to} | null
     handins      {ever, amount}
     wireDays     Map 'platform|fleet|day' → amount
     wireChecks[] {fleet, paid_on, amount, opening}     Uber's own check
     collect[]    the per-person rows (passed through, already worked out) */
/* Bolt's and Yango's tips and tolls into the platform totals: the fleet is
   owed them like the fare (Bolt credits them to its balance and pays them
   with the Monday wire; Yango sends no record of paying, so they stay owed).
   `byFleet` keys Bolt's landings by fleet, as the fleet page does. */
function addTipsTolls(P, tt, wireDays, today, lands, byFleet) {
  for (const r of tt?.rows || []) {
    const x = P[r.platform];
    if (!x) continue;
    const v = (N(r.tips) || 0) + (N(r.tolls) || 0);
    x.tips += N(r.tips) || 0; x.tolls += N(r.tolls) || 0;
    if (!v) continue;
    if (r.platform === 'yango') { x.owed += v; continue; }
    const s = settleOf(wireDays, 'bolt', r.fleet, r.day, today);
    if (s.paid) x.paid += v;
    else {
      x.owed += v;
      const k = byFleet ? `bolt|${r.fleet}|${s.on}` : `bolt|${s.on}`;
      lands.set(k, { platform: 'bolt', ...(byFleet ? { fleet: r.fleet } : {}), on: s.on, overdue: s.overdue, amount: (lands.get(k)?.amount || 0) + v });
    }
  }
}

export function assembleWhere(parts) {
  const { from, to, today, uberDays = [], others = [], commission = {}, hotel = null,
    card = null, handins = { ever: 0, amount: 0 }, advances = { ever: 0, amount: 0 }, wireDays = new Map(), wireChecks = [],
    cashBasis = {}, cashHeld: held = null, kept = 0, platform = null, fleet = null, tipsTolls = { rows: [], bolt: { priced: 0, in_feed: 0 }, yango: { held: false } } } = parts;
  const reasons = [];          // unexplained, itemised
  const notes = [];

  /* ── Uber ─────────────────────────────────────────────────────────── */
  const U = { riders: 0, fee: 0, vat: 0, tips: 0, refunds: 0, paid: 0, owed: 0, unstated: 0, cash: 0,
    unstatedDays: 0, unstatedPaidDays: 0, statedDays: 0, closingDays: 0, feeMissing: 0 };
  /* The DATES behind those counts. The counts are of a fleet and a day, so one
     open day of both fleets read "2 days not on it" beside a page naming one
     date (2026-12-25). The words use the dates. */
  const openOn = new Set(), openOwedOn = new Set();
  const lands = new Map();
  for (const d of uberDays) {
    U.riders += N(d.fares) || 0;
    U.fee += N(d.fee) || 0;
    U.cash += N(d.cash) || 0;
    U.feeMissing += Number(d.fee_missing) || 0;
    if (d.st) {
      U.statedDays++;
      if (d.nextOpening == null) U.closingDays++;
      U.vat += N(d.st.taxes) || 0;
      U.tips += N(d.st.tips) || 0;
      U.refunds += N(d.st.refunds) || 0;
      const next = d.nextOpening != null ? N(d.nextOpening) : N(d.st.closing);
      const credited = (next ?? 0) - (N(d.st.opening) || 0) - (N(d.st.bank) || 0);
      const s = settleOf(wireDays, 'uber', d.fleet, d.day, today);
      if (s.paid) U.paid += credited;
      else {
        U.owed += credited;
        const k = `uber|${d.fleet}|${s.on}`;
        lands.set(k, { platform: 'uber', fleet: d.fleet, on: s.on, overdue: s.overdue, amount: (lands.get(k)?.amount || 0) + credited });
      }
    } else if (N(d.fares) || N(d.cash)) {
      /* Not on Uber's statement: valued from the trips (fare + Uber's
         per-trip fee − the cash the driver took). Paid if its week's wire
         has arrived — a gap in the statement is not money still owed —
         otherwise owed, landing on that Monday. */
      U.unstatedDays++;
      openOn.add(d.day);
      const v = (N(d.fares) || 0) + (N(d.fee) || 0) - (N(d.cash) || 0);
      const s = settleOf(wireDays, 'uber', d.fleet, d.day, today);
      if (s.paid) { U.paid += v; U.unstatedPaidDays++; }
      else {
        openOwedOn.add(d.day);
        U.unstated += v;
        const k = `uber|${d.fleet}|${s.on}`;
        lands.set(k, { platform: 'uber', fleet: d.fleet, on: s.on, overdue: s.overdue, amount: (lands.get(k)?.amount || 0) + v });
      }
    }
  }
  const uberOn = platform == null || platform === 'uber';
  const uberEarned = U.riders + U.fee + U.vat + U.tips + U.refunds;
  const uberResidual = uberEarned - (U.paid + U.owed + U.unstated + U.cash);
  if (uberOn && uberDays.length && Math.abs(uberResidual) >= 0.01) {
    reasons.push({ key: 'uber_statement', amount: r2(uberResidual),
      why: 'Uber’s daily statement and Uber’s trips do not give the same total. This is the difference.'
        + (U.closingDays ? ` For ${cnt(U.closingDays, 'day')} the next statement is not in yet, so the closing balance is used.` : '')
        + (U.feeMissing ? ` ${cnt(U.feeMissing, 'Uber trip')} with a fare ${U.feeMissing === 1 ? 'has' : 'have'} no commission yet, so Net Revenue is too high by ${U.feeMissing === 1 ? 'it' : 'that much'}.` : '') });
  }
  /* Uber's own check on its wires. In the bank counts what Uber CREDITED
     for these days, so a wire that differs from Uber's balance that morning
     is not a difference between the two sides of this statement; it is said
     here, not folded into Unexplained. */
  for (const w of wireChecks) {
    const delta = r2((N(w.amount) || 0) - (N(w.opening) || 0));
    if (Math.abs(delta) >= 0.01) {
      notes.push(`Uber’s settlement of ${onDay(w.paid_on)} to ${fleetName(w.fleet)} differed from its own balance that morning by AED ${f2(delta)}. Settlements for these trips counts what Uber credited for these days, not the transfer`);
    }
  }

  /* ── Bolt, Yango, the hotel ───────────────────────────────────────── */
  const P = {};
  for (const p of ['bolt', 'yango', 'hotel']) P[p] = { riders: 0, off: 0, cash: 0, paid: 0, owed: 0, tips: 0, tolls: 0 };
  addTipsTolls(P, tipsTolls, wireDays, today, lands, true);
  for (const d of others) {
    const x = P[d.platform];
    if (!x) continue;
    x.riders += N(d.fares) || 0;
    x.off += N(d.off) || 0;
    x.cash += N(d.cash) || 0;
    if (d.platform === 'hotel') continue;
    const due = (N(d.fares) || 0) - (N(d.off) || 0) - (N(d.cash) || 0);
    if (d.platform === 'yango') { x.owed += due; continue; }
    const s = settleOf(wireDays, 'bolt', d.fleet, d.day, today);
    if (s.paid) x.paid += due;
    else {
      x.owed += due;
      const k = `bolt|${d.fleet}|${s.on}`;
      lands.set(k, { platform: 'bolt', fleet: d.fleet, on: s.on, overdue: s.overdue, amount: (lands.get(k)?.amount || 0) + due });
    }
  }
  const unmeasured = (p) => commission[p] && commission[p].measured === false && P[p].riders > 0;

  /* ── The top line ─────────────────────────────────────────────────── */
  const byPlatform = [];
  const want = (p) => platform == null || platform === p;
  if (want('uber') && (U.riders || U.statedDays)) {
    byPlatform.push({ platform: 'uber', riders_paid: r2(U.riders), fee: r2(U.fee + U.vat),
      fee_parts: { service_fee: r2(U.fee), vat_on_fee: r2(U.vat) },
      adjustments: r2(U.tips + U.refunds), adjustment_parts: { tips: r2(U.tips), refunds_expenses: r2(U.refunds) },
      tips: r2(U.tips), tolls: null, refunds: r2(U.refunds),
      tips_tolls_absent_reason: null, tips_tolls_at_least_reason: null,
      tolls_absent_reason: 'Uber’s fleet statement files tolls inside its refunds and expenses line, so they are not apart here',
      earned: r2(uberEarned), unstated_days: U.unstatedDays, unstated_on: [...openOn].sort(),
      basis: 'Uber’s fee per trip; VAT, tips and refunds from Uber’s daily fleet statement'
        + (openOn.size ? ` — ${cnt(openOn.size, 'day')} not on it ${openOn.size === 1 ? 'is' : 'are'} valued from the trips alone` : '')
        + (U.feeMissing ? `; ${cnt(U.feeMissing, 'priced trip')} ${U.feeMissing === 1 ? 'carries' : 'carry'} no fee yet` : '') });
  }
  for (const p of ['bolt', 'yango']) {
    if (!want(p) || !P[p].riders) continue;
    const c = commission[p] || {};
    const tt = tipsTollsFields(p, P[p], tipsTolls);
    byPlatform.push({ platform: p, riders_paid: r2(P[p].riders), fee: unmeasured(p) ? null : r2(-P[p].off),
      ...tt, adjustments: r2((tt.tips || 0) + (tt.tolls || 0)),
      earned: unmeasured(p) ? null : r2(P[p].riders - P[p].off + (tt.tips || 0) + (tt.tolls || 0)),
      absent_reason: unmeasured(p)
        ? `no ${p === 'bolt' ? 'Bolt order' : 'Yango fee'} was received for any of these dates, so what ${p === 'bolt' ? 'Bolt' : 'Yango'} kept cannot be measured` : null,
      basis: c.kept != null
        ? `${p === 'bolt' ? 'Bolt’s own orders' : 'Yango’s ledger fee'} where there is one; otherwise ${(c.kept * 100).toFixed(1)}% of the price, the share it kept over these dates`
          + (p === 'bolt' ? ' (Ecosine sends no Bolt orders, so its Bolt is always valued at that share)' : '')
        : `${p === 'bolt' ? 'Bolt’s own orders' : 'Yango’s ledger fee'}` });
  }
  if (want('hotel') && P.hotel.riders) {
    byPlatform.push({ platform: 'hotel', riders_paid: r2(P.hotel.riders), fee: 0, ...tipsTollsFields('hotel', P.hotel), adjustments: 0,
      earned: r2(P.hotel.riders), basis: 'the hotel’s fares; these are the fleet’s own bookings, so no platform keeps a fee' });
  }
  const anyEarnedNull = byPlatform.some((b) => b.earned == null);
  const top = {
    riders_paid: sum(byPlatform, (b) => b.riders_paid),
    fees: anyEarnedNull ? null : sum(byPlatform, (b) => b.fee),
    adjustments: sum(byPlatform, (b) => b.adjustments),
    earned: anyEarnedNull ? null : sum(byPlatform, (b) => b.earned),
    earned_absent_reason: anyEarnedNull ? byPlatform.find((b) => b.earned == null).absent_reason : null,
    by_platform: byPlatform,
  };

  /* ── The places ───────────────────────────────────────────────────── */
  const cardOk = card && !card.absent;
  const onCash = cardOk ? N(card.on_cash) || 0 : null;
  const onPos = cardOk ? N(card.on_pos) || 0 : null;
  const handinsKnown = Number(handins.ever) > 0 && !handins.absent;
  const handed = handinsKnown ? N(handins.amount) || 0 : 0;
  const handinsWhy = handins.absent || 'no hand-in has ever been recorded, so any cash a driver handed in is still counted under Cash held by drivers';
  /* A CASH ADVANCE is the company's money handed to a driver: not earned, but
     with the driver all the same (the operator, 2026-09-22: cash taken is
     "cash trip amount + cash advance − cash deposited"). So it adds to With
     drivers, and the check line adds it to what was earned. */
  const advancesKnown = Number(advances.ever) > 0 && !advances.absent;
  const advanced = advancesKnown ? N(advances.amount) || 0 : 0;
  const tripCash = (uberOn ? U.cash : 0) + P.bolt.cash + P.yango.cash + P.hotel.cash;

  const bankParts = [];
  if (uberOn && uberDays.length) bankParts.push({ key: 'uber', label: 'Uber settlements for these trips', value: r2(U.paid),
    note: U.unstatedPaidDays ? `${cnt(U.unstatedPaidDays, 'day')} Uber did not state ${U.unstatedPaidDays === 1 ? 'is' : 'are'} valued from the trips; the settlement for that week is on record` : undefined });
  if (want('bolt') && P.bolt.riders) {
    bankParts.push({ key: 'bolt', label: 'Bolt settlements for these trips', value: r2(P.bolt.paid),
      estimated: true,
      note: 'Estimated period: Bolt does not say which week a payment covers, so each is taken to cover the Monday to Sunday before it' });
  }
  const hotelPaid = r2((hotel?.on_account_paid || 0) + (hotel?.salary_paid || 0));
  if (want('hotel') && hotelPaid) bankParts.push({ key: 'hotels', label: 'Hotel payments', value: hotelPaid,
    note: 'bookings charged to a room, a hotel or a salary that a recorded hotel payment settled' });
  bankParts.push(cardOk
    ? { key: 'card', label: 'Card-machine settlements (Network International)', value: r2(onCash + onPos),
      note: `matched to cash fares AED ${f2(onCash)} and to hotel fares paid by card in the car AED ${f2(onPos)}${card.from ? `, ${onDay(card.from)} to ${onDay(card.card_to)}` : ''}` }
    : { key: 'card', label: 'Card-machine settlements (Network International)', value: null,
      absent_reason: card?.absent || 'the card payments could not be read' });
  /* A part that cannot be read is never a part worth nothing: all of them
     absent is an absent place, some of them absent makes it AT LEAST. */
  const known = bankParts.filter((b) => b.value != null);
  const bank = { key: 'bank', label: 'Settlements for these trips', value: known.length ? sum(known, (b) => b.value) : null, parts: bankParts };
  if (!known.length) bank.absent_reason = bankParts.find((b) => b.value == null)?.absent_reason || 'no settlement is measured for this choice';
  else if (known.length < bankParts.length) { bank.at_least = true; bank.at_least_reason = bankParts.find((b) => b.value == null).absent_reason; }

  const supervisor = r2(hotel?.cash_supervisor || 0);
  const office = { key: 'office', label: 'Cash on Hand (office)', parts: [] };
  if (handinsKnown) office.parts.push({ key: 'handins', label: 'Cash drivers handed in', value: r2(handed) });
  else office.parts.push({ key: 'handins', label: 'Cash drivers handed in', value: null, absent_reason: handinsWhy });
  if (supervisor) office.parts.push({ key: 'supervisor', label: 'Cash a supervisor took at the hotel', value: supervisor,
    note: 'taken by staff at the hotel rather than by the driver; nothing records it being banked' });
  if (handinsKnown) office.value = r2(handed + supervisor);
  else if (supervisor) { office.value = supervisor; office.at_least = true; }
  else { office.value = null; office.absent_reason = office.parts[0].absent_reason; }

  /* THE PLACE IS THE ONE ANSWER (api/cash_held.js), and it can differ from
     this window's own cash for two reasons only: a driver counted before the
     window brings his count and what followed it, and a hand-in bigger than
     the window's cash paid for cash taken before it. Both are money from
     outside these dates, so they are carried on the check line rather than
     read as unexplained. Neither exists until somebody records one. */
  const windowCash = r2(tripCash - (onCash || 0) - handed + advanced - kept);
  const carried = held == null ? 0 : r2(held - windowCash);
  const drivers = { key: 'drivers', label: 'Cash held by drivers',
    value: r2(windowCash + carried),
    parts: [{ key: 'collected', label: 'Cash fares', value: r2(tripCash) },
      { key: 'advanced', label: 'plus cash advanced to them', value: advancesKnown ? r2(advanced) : null,
        absent_reason: advancesKnown ? null : (advances.absent || 'no cash advance has ever been recorded') },
      { key: 'card', label: 'less paid by card', value: onCash == null ? null : r2(-onCash), absent_reason: onCash == null ? (card?.absent || 'the card payments could not be read') : null },
      { key: 'handins', label: 'less handed in', value: handinsKnown ? r2(-handed) : null, absent_reason: handinsKnown ? null : office.parts[0].absent_reason },
      ...(kept ? [{ key: 'kept', label: 'less kept as an advance', value: r2(-kept), note: 'cash fares the drivers kept as an advance; it is owed on the advance now' }] : []),
      ...(Math.abs(carried) >= 0.05 ? [{ key: 'carried', label: 'from before these dates', value: carried,
        note: 'cash he was counted with or took before these dates and has not handed in, less hand-ins that paid for cash from before them' }] : [])],
    at_most_reasons: [] };
  if (!handinsKnown) drivers.at_most_reasons.push(handins.absent || 'no hand-in is recorded, so cash already handed in is still counted here');
  if (onCash == null) drivers.at_most_reasons.push(card?.absent || 'the card payments could not be read');
  if (cardOk && N(card.unmatched) > 0) drivers.at_most_reasons.push(`AED ${f2(card.unmatched)} of card payments matched no fare; some may have paid this cash`);
  if (N(cashBasis.bolt_price) > 0) drivers.at_most_reasons.push(`AED ${f2(cashBasis.bolt_price)} of Bolt cash fares may be too high: Bolt sometimes gives the rider a discount, and it did not send us these orders`);
  drivers.at_most = drivers.at_most_reasons.length > 0;
  if (N(cashBasis.unvalued) > 0) {
    notes.push(`${cnt(cashBasis.unvalued, 'cash trip')} ${Number(cashBasis.unvalued) === 1 ? 'has' : 'have'} no fare to value, so Cash held by drivers leaves ${Number(cashBasis.unvalued) === 1 ? 'it' : 'them'} out`);
  }
  if (N(cashBasis.fare_only) > 0) {
    notes.push(`AED ${f2(cashBasis.fare_only)} of cash is at the fare alone; a rider who paid tolls on top paid more`);
  }

  const owedParts = [];
  if (uberOn && uberDays.length) {
    owedParts.push({ key: 'uber', label: 'Uber, not paid out yet', value: r2(U.owed) });
    if (U.unstatedDays > U.unstatedPaidDays) owedParts.push({ key: 'uber_unstated', label: 'Uber, not on its statement yet (estimate)', value: r2(U.unstated),
      note: `estimate: ${cnt(openOwedOn.size, 'day')} valued from the trips, the fare less Uber’s commission less the cash the driver took`
        + (U.feeMissing ? `; ${cnt(U.feeMissing, 'priced trip')} ${U.feeMissing === 1 ? 'carries' : 'carry'} no fee yet, so this is at most` : '') });
  }
  if (want('bolt') && P.bolt.riders) owedParts.push({ key: 'bolt', label: 'Bolt, not paid out yet', value: unmeasured('bolt') ? null : r2(P.bolt.owed),
    absent_reason: unmeasured('bolt') ? top.by_platform.find((b) => b.platform === 'bolt')?.absent_reason : null });
  if (want('yango') && P.yango.riders) owedParts.push({ key: 'yango', label: 'Yango, due', value: unmeasured('yango') ? null : r2(P.yango.owed),
    absent_reason: unmeasured('yango') ? top.by_platform.find((b) => b.platform === 'yango')?.absent_reason : null,
    note: 'Yango sends no record of paying the fleet, so whether this has been paid is not measured' });
  const owedPlatforms = { key: 'owed_platforms', label: 'Accounts Receivable: Platforms',
    value: owedParts.some((x) => x.value == null) ? null : sum(owedParts, (x) => x.value), parts: owedParts,
    lands: [...lands.values()].filter((l) => Math.abs(l.amount) >= 0.01).map((l) => ({ ...l, amount: r2(l.amount) }))
      .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : a.platform < b.platform ? -1 : 1)) };
  if (owedPlatforms.value == null) owedPlatforms.absent_reason = owedParts.find((x) => x.value == null)?.absent_reason;

  const hotelOwed = r2((hotel?.on_account || 0) + (hotel?.salary || 0));
  const owedHotels = { key: 'owed_hotels', label: 'Accounts Receivable: Hotels & Corporate', value: want('hotel') ? hotelOwed : 0,
    parts: [{ key: 'on_account', label: 'Charged to a room or a hotel account', value: r2(hotel?.on_account || 0) },
      { key: 'salary', label: 'Taken from a staff salary', value: r2(hotel?.salary || 0) }],
    note: hotelPaid ? 'charged to an account and not settled by any recorded hotel payment'
      : 'no hotel payment covers these bookings, so every booking charged to an account is still owed' };

  /* Card at the car: the guest paid on the machine, so the money went to
     the bank through Network International. The part matched to a payment
     is In the bank above; the rest is not yet matched to one. */
  const hotelCardDriver = r2(hotel?.card_driver ?? hotel?.card ?? 0);
  const hotelCardSup = r2(hotel?.card_supervisor || 0);
  const hotelCard = r2(hotelCardDriver + hotelCardSup);
  if (want('hotel') && hotelCardSup) {
    reasons.push({ key: 'hotel_card_supervisor', amount: hotelCardSup,
      why: 'hotel fares paid on a supervisor’s card machine: card payments are matched to drivers’ fares only, so these are placed on no fare' });
  }
  if (want('hotel') && hotelCard) {
    const unmatchedCard = r2(hotelCardDriver - (onPos || 0));
    if (Math.abs(unmatchedCard) >= 0.01) {
      reasons.push({ key: 'hotel_card', amount: unmatchedCard,
        why: onPos == null
          ? `the hotel’s fares paid on the driver’s card machine (AED ${f2(hotelCardDriver)}): ${card?.absent || 'card payments could not be read'}`
          : 'hotel fares paid on the car’s card machine that are not yet matched to a card payment' });
    }
    const hotelResidual = r2(P.hotel.riders - (P.hotel.cash + supervisor + hotelCard + hotelOwed + hotelPaid));
    if (Math.abs(hotelResidual) >= 0.01) {
      reasons.push({ key: 'hotel_other', amount: hotelResidual,
        why: 'hotel fares paid some other way, or on a booking that did not complete' });
    }
  }

  const placed = [bank, office, drivers, owedPlatforms, owedHotels];
  const placedSum = r2(placed.reduce((a, p) => a + (p.value || 0), 0));
  const unexplainedValue = top.earned == null ? null : r2(top.earned + advanced - kept + carried - placedSum);
  top.cash_advanced = advancesKnown ? r2(advanced) : null;
  top.cash_advanced_absent_reason = advancesKnown ? null : (advances.absent || 'no cash advance has ever been recorded');
  const traced = sum(reasons, (x) => x.amount);
  if (unexplainedValue != null && Math.abs(unexplainedValue - traced) >= 0.01) {
    reasons.push({ key: 'untraced', amount: r2(unexplainedValue - traced), why: 'not traced to a reason' });
  }
  const unexplained = { key: 'unexplained', label: 'Unreconciled Difference', value: unexplainedValue,
    absent_reason: top.earned == null ? top.earned_absent_reason : null, reasons };

  const notInSum = [];
  if (cardOk && N(card.unmatched) > 0) {
    notInSum.push({ key: 'card_unmatched', amount: r2(card.unmatched),
      why: 'card payments that match no fare: no driver on the card machine, an Emirates ID nobody holds, or more than the day’s fares. Matching them would lower Cash held by Drivers or the hotel card fares above' });
  }
  /* One shape for every place, whatever this window held: a key that only
     appears when it applies makes the answer's shape depend on the data, and
     a reader (or the mock, test/mockapi.test.mjs) cannot rely on it. */
  const PLACE_KEYS = { parts: [], absent_reason: null, at_least: false, at_least_reason: null, at_most: false,
    at_most_reasons: [], note: null, lands: [], reasons: [] };
  const places = [bank, office, drivers, owedPlatforms, owedHotels, unexplained]
    .map((pl) => ({ ...PLACE_KEYS, ...Object.fromEntries(Object.entries(pl).filter(([, v]) => v !== undefined)) }));
  /* WHAT BECAME OF EACH PLATFORM'S NET REVENUE (Revenue by platform,
     2026-12-25). The places above are the fleet's; that page said, for the
     same dates, that Bolt reports no payment and no commission, because it
     read another table. This is the same arithmetic cut the other way, so
     for every platform:
       settled + cash with drivers + still owed + other = its Net Revenue.
     `settled` is null with its reason where nobody files the payment; what
     that leaves out is in `owed`, as it is in the places. */
  const PLACED = {
    uber: () => ({ settled: r2(U.paid), cash: r2(U.cash), owed: r2(U.owed + U.unstated) }),
    bolt: () => ({ settled: r2(P.bolt.paid), cash: r2(P.bolt.cash), owed: r2(P.bolt.owed) }),
    yango: () => ({ settled: null, settled_absent_reason: 'Yango sends no record of paying the fleet', cash: r2(P.yango.cash), owed: r2(P.yango.owed) }),
    hotel: () => ({ settled: hotelPaid || null, settled_absent_reason: hotelPaid ? null : 'no hotel payment is recorded for these bookings', cash: r2(P.hotel.cash), owed: hotelOwed }),
  };
  const platformPlaces = byPlatform.map((b) => {
    const x = { settled_absent_reason: null, ...PLACED[b.platform]() };
    if (b.earned == null) Object.assign(x, { settled: null, settled_absent_reason: b.absent_reason, owed: null });
    return { platform: b.platform, ...x, owed_absent_reason: b.earned == null ? b.absent_reason : null,
      other: b.earned == null ? null : r2(b.earned - (x.settled || 0) - x.cash - x.owed) };
  });
  return {
    from, to, fleet, platform, today,
    top,
    places,
    platform_places: platformPlaces,
    check: { earned: top.earned, cash_advanced: top.cash_advanced, kept_as_advance: kept || null, carried_in: carried, placed: placedSum, unexplained: unexplainedValue,
      balanced: unexplainedValue != null },
    not_in_sum: notInSum,
    notes,
  };
}

/* ══ ONE DRIVER'S STATEMENT, AS ARITHMETIC ══════════════════════════════
   The same identity over one person's accounts. Uber's part comes from
   the per-driver daily payout instead of the fleet statement (above).
   `parts`: from, to, today, uberDays[] {fleet, day, fares, fee, cash, tips,
   salik, payout, payout_rows}, others[] as for the fleet, hotel, card
   {on_cash, on_pos, days[]} | {absent}, handins {ever, amount, byDay}, held his
   row of the one cash answer (api/cash_held.js) | null,
   wireDays, cashDays[] {day, trips, cash}. */
export function assembleDriver(parts) {
  const { from, to, today, uberDays = [], others = [], commission = {}, hotel = null, card = null,
    handins = { ever: 0, amount: 0, byDay: new Map() }, advances = { ever: 0, amount: 0, byDay: new Map() }, held = null,
    wireDays = new Map(), cashDays = [], tipsTolls = { rows: [], bolt: { priced: 0, in_feed: 0 }, yango: { held: false } }, split = null, tipsWaiting = null } = parts;
  const reasons = [];
  /* HIS LINES OF THE FLEET'S OWN FIGURE (`split`, api/net_split.js
     makePersonLines). Two things come from it and nothing else does: his share
     of the VAT Uber files for the whole fleet, and the fils each line was
     rounded to. What is read here stands where the two differ by more than
     rounding: a trip that landed since the split was kept is in this read and
     not yet in that one. */
  const vat = r2(split?.uber?.vat || 0);
  const same = (p, k, own) => { const f = split?.[p]?.[k]; return f != null && Math.abs(f - own) < 0.05 ? r2(f) : r2(own); };
  const U = { riders: 0, fee: 0, tips: 0, salik: 0, paid: 0, owed: 0, unstated: 0, cash: 0, unstatedDays: 0, unstatedPaidDays: 0 };
  const lands = new Map();
  for (const d of uberDays) {
    U.riders += N(d.fares) || 0; U.fee += N(d.fee) || 0; U.cash += N(d.cash) || 0;
    U.tips += N(d.tips) || 0; U.salik += N(d.salik) || 0;
    if (Number(d.payout_rows) > 0) {
      const s = settleOf(wireDays, 'uber', d.fleet, d.day, today);
      if (s.paid) U.paid += N(d.payout) || 0;
      else {
        U.owed += N(d.payout) || 0;
        const k = `uber|${s.on}`;
        lands.set(k, { platform: 'uber', on: s.on, overdue: s.overdue, amount: (lands.get(k)?.amount || 0) + (N(d.payout) || 0) });
      }
    } else if (N(d.fares) || N(d.cash)) {
      /* No daily payout row (every Uber day before the per-driver rows began
         on 2026-02-06, or a week filed only whole): valued from the trips,
         and paid if its week's wire has arrived. */
      U.unstatedDays++;
      const v = (N(d.fares) || 0) + (N(d.fee) || 0) - (N(d.cash) || 0);
      const s = settleOf(wireDays, 'uber', d.fleet, d.day, today);
      if (s.paid) { U.paid += v; U.unstatedPaidDays++; }
      else {
        U.unstated += v;
        const k = `uber|${s.on}`;
        lands.set(k, { platform: 'uber', on: s.on, overdue: s.overdue, amount: (lands.get(k)?.amount || 0) + v });
      }
    }
  }
  const P = {};
  for (const p of ['bolt', 'yango', 'hotel']) P[p] = { riders: 0, off: 0, cash: 0, paid: 0, owed: 0, tips: 0, tolls: 0 };
  addTipsTolls(P, tipsTolls, wireDays, today, lands, false);
  for (const d of others) {
    const x = P[d.platform];
    if (!x) continue;
    x.riders += N(d.fares) || 0; x.off += N(d.off) || 0; x.cash += N(d.cash) || 0;
    if (d.platform === 'hotel') continue;
    const due = (N(d.fares) || 0) - (N(d.off) || 0) - (N(d.cash) || 0);
    if (d.platform === 'yango') { x.owed += due; continue; }
    const s = settleOf(wireDays, 'bolt', d.fleet, d.day, today);
    if (s.paid) x.paid += due;
    else {
      x.owed += due;
      const k = `bolt|${s.on}`;
      lands.set(k, { platform: 'bolt', on: s.on, overdue: s.overdue, amount: (lands.get(k)?.amount || 0) + due });
    }
  }
  const unmeasured = (p) => commission[p] && commission[p].measured === false && P[p].riders > 0;

  const rows = [];
  if (U.riders || uberDays.length) {
    /* Tips and tolls apart (the operator, 2026-12-24). Uber files both per
       driver only on its daily statement: a day without one is valued from
       the trips, which carry neither, so the two are then "at least". */
    const g = same('uber', 'gross', U.riders), f = same('uber', 'fee', U.fee), t = same('uber', 'tips', U.tips), s = same('uber', 'tolls', U.salik);
    const why = [U.unstatedDays ? `${cnt(U.unstatedDays, 'Uber day')} ${U.unstatedDays === 1 ? 'has' : 'have'} no daily statement for this driver yet, and only the statement files tips and tolls` : null,
      /* The fleet's figure takes tips and tolls from the FLEET's statement, so
         a day it does not cover has none in any page's Net Revenue yet. */
      tipsWaiting?.amount ? `AED ${f2(tipsWaiting.amount)} of tips and tolls is on the driver’s own statement for ${cnt(tipsWaiting.days, 'day')} Uber has not filed the fleet’s statement for, and is not in Net Revenue until it does` : null].filter(Boolean);
    rows.push({ platform: 'uber', riders_paid: g, fee: r2(f + vat), fee_parts: { service_fee: f, vat_on_fee: vat }, adjustments: r2(t + s),
      tips: t, tolls: s, tips_tolls_absent_reason: null,
      tips_tolls_at_least_reason: why.length ? why.join('; ') : null,
      earned: r2(g + f + vat + t + s),
      bank: r2(U.paid), cash: r2(U.cash), owed: r2(U.owed + U.unstated) });
  }
  for (const p of ['bolt', 'yango']) {
    if (!P[p].riders) continue;
    const um = unmeasured(p);
    const tt = tipsTollsFields(p, P[p], tipsTolls);
    for (const k of ['tips', 'tolls']) if (tt[k] != null) tt[k] = same(p, k, tt[k]);
    const extra = (tt.tips || 0) + (tt.tolls || 0);
    const g = same(p, 'gross', P[p].riders), f = same(p, 'fee', -P[p].off);
    rows.push({ platform: p, riders_paid: g, fee: um ? null : f, adjustments: r2(extra), ...tt,
      earned: um ? null : r2(g + f + extra), bank: p === 'bolt' ? (um ? null : r2(P[p].paid)) : null,
      bank_absent_reason: p === 'yango' ? 'Yango sends no record of paying the fleet' : null,
      cash: r2(P[p].cash), owed: um ? null : r2(P[p].owed),
      absent_reason: um ? `what ${p === 'bolt' ? 'Bolt' : 'Yango'} kept is not measured for these dates` : null });
  }
  if (P.hotel.riders) {
    rows.push({ platform: 'hotel', riders_paid: r2(P.hotel.riders), fee: 0, adjustments: 0, ...tipsTollsFields('hotel', P.hotel), earned: r2(P.hotel.riders),
      bank: null, cash: r2(P.hotel.cash), owed: null });
  }
  const earnedNull = rows.some((x) => x.earned == null);
  const earned = earnedNull ? null : sum(rows, (x) => x.earned);

  const cardOk = card && !card.absent;
  const onCash = cardOk ? N(card.on_cash) || 0 : null;
  const onPos = cardOk ? N(card.on_pos) || 0 : null;
  const handinsKnown = Number(handins.ever) > 0;
  const handed = handinsKnown ? N(handins.amount) || 0 : 0;
  const advancesKnown = Number(advances.ever) > 0;
  const advanced = advancesKnown ? N(advances.amount) || 0 : 0;
  const tripCash = U.cash + P.bolt.cash + P.yango.cash + P.hotel.cash;
  const supervisor = r2(hotel?.cash_supervisor || 0);
  const hotelCardDriver = r2(hotel?.card_driver ?? hotel?.card ?? 0);
  const hotelCardSup = r2(hotel?.card_supervisor || 0);
  const hotelCard = r2(hotelCardDriver + hotelCardSup);
  const hotelOwed = r2((hotel?.on_account || 0) + (hotel?.salary || 0));
  const hotelPaid = r2((hotel?.on_account_paid || 0) + (hotel?.salary_paid || 0));

  const bank = r2(U.paid + P.bolt.paid + (onCash || 0) + (onPos || 0) + hotelPaid);
  /* THE SAME FIGURE THE FLEET'S LISTS HOLD FOR HIM (api/cash_held.js). Worked
     out here from these dates alone it was AED 200.00 for a driver counted at
     300 before them, whom Cash held by drivers put at 380, and minus 300 for
     one who handed in more than he took (review of 2026-12-25). What comes
     from before these dates is carried on the check line, as it is for the
     fleet. */
  const kept = r2(held?.in_dates?.kept || 0); const keptOn = new Map((held?.by_day || []).map((d) => [d.day, d.kept || 0]));
  const windowCash = r2(tripCash - (onCash || 0) - handed + advanced - kept);
  const withDriver = held ? held.with_driver : windowCash;
  const carried = r2(withDriver - windowCash);
  const owed = earnedNull ? null : r2(U.owed + U.unstated + P.bolt.owed + P.yango.owed);
  const officeVal = handinsKnown ? r2(handed + supervisor) : (supervisor || null);

  const uberResidual = r2((U.riders + U.fee + vat + U.tips + U.salik) - (U.paid + U.owed + U.unstated + U.cash));
  if (uberDays.length && Math.abs(uberResidual) >= 0.01) {
    reasons.push({ key: 'uber_payout', amount: uberResidual,
      why: 'Uber’s daily payout for this driver against their fares, Uber’s commission with the VAT on it, and their statement’s tips and tolls: the payout also carries refunds and expenses Uber passes on' });
  }
  if (hotelCardSup) reasons.push({ key: 'hotel_card_supervisor', amount: hotelCardSup,
    why: 'hotel fares paid on a supervisor’s card machine: card payments are matched to drivers’ fares only, so these are placed on no fare' });
  if (hotelCardDriver) {
    const um = r2(hotelCardDriver - (onPos || 0));
    if (Math.abs(um) >= 0.01) reasons.push({ key: 'hotel_card', amount: um,
      why: onPos == null ? `card-at-the-car fares: ${card?.absent || 'card payments could not be read'}` : 'card-at-the-car fares not yet matched to a card payment' });
  }
  if (P.hotel.riders) {
    const hr = r2(P.hotel.riders - (P.hotel.cash + supervisor + hotelCard + hotelOwed + hotelPaid));
    if (Math.abs(hr) >= 0.01) reasons.push({ key: 'hotel_other', amount: hr, why: 'hotel fares paid some other way, or on a booking that did not complete' });
  }
  const placed = r2(bank + (officeVal || 0) + withDriver + (owed || 0) + hotelOwed);
  const unexplained = earned == null ? null : r2(earned + advanced - kept + carried - placed);
  const traced = sum(reasons, (x) => x.amount);
  const left = unexplained == null ? 0 : r2(unexplained - traced);
  if (Math.abs(left) >= 0.01) {
    reasons.push(Math.abs(left) < 0.1 ? { key: 'rounding', amount: left, why: 'rounding each platform’s lines to the fils' }
      : { key: 'untraced', amount: left, why: 'not traced to a reason' });
  }

  /* Cash, day by day: what came in, what card paid, what was handed in,
     and what the driver was still holding at the end of each day — from his
     opening count where there is one, otherwise from the first day of these
     dates. Before his count inside these dates it is not known. */
  const heldOn = held ? new Map(held.by_day.map((d) => [d.day, d.with_driver])) : null;
  const cardByDay = new Map((cardOk ? card.days || [] : []).map((x) => [x.day, N(x.on_cash) || 0]));
  const dayKeys = new Set([...cashDays.map((x) => x.day), ...cardByDay.keys(), ...(handins.byDay ? handins.byDay.keys() : []),
    ...(advances.byDay ? advances.byDay.keys() : []), ...[...keptOn].filter(([, v]) => v).map(([d]) => d)]);
  let run = 0;
  const days = [...dayKeys].filter((d) => d >= from && d <= to).sort().map((day) => {
    const c = cashDays.find((x) => x.day === day);
    const cashIn = N(c?.cash) || 0;
    const byCard = cardOk ? (cardByDay.get(day) || 0) : null;
    const hand = handins.byDay?.get(day) || 0;
    const adv = advances.byDay?.get(day) || 0;
    const keep = keptOn.get(day) || 0;
    run = r2(run + cashIn + adv - (byCard || 0) - hand - keep);
    return { day, cash_trips: c?.trips || 0, collected: r2(cashIn), advanced: advancesKnown ? r2(adv) : null, kept: keep,
      paid_by_card: byCard == null ? null : r2(byCard), handed_in: handinsKnown ? r2(hand) : null,
      with_driver: heldOn ? heldOn.get(day) ?? null : run };
  });
  /* The oldest day whose cash is not yet covered. Card is booked on its
     fare's own day, so each day is first netted of its own card; hand-ins,
     which name no day, then cover the oldest first. */
  let handLeft = handed;
  let oldest = null;
  for (const d of days) {
    const net = d.collected + (d.advanced || 0) - (d.paid_by_card || 0);
    if (net <= 0.005) continue;
    if (handLeft >= net - 0.005) { handLeft -= net; continue; }
    oldest = d.day; break;
  }
  if (held) oldest = held.oldest_open_day;

  return {
    from, to, today,
    by_platform: rows,
    earned, earned_absent_reason: earnedNull ? rows.find((x) => x.earned == null).absent_reason : null,
    places: {
      bank: { value: bank, at_least: !cardOk, at_least_reason: cardOk ? null : (card?.absent || 'the card payments could not be read'),
        parts: { uber: r2(U.paid), bolt: r2(P.bolt.paid), card_on_cash: onCash == null ? null : r2(onCash), card_on_pos: onPos == null ? null : r2(onPos),
          hotels: hotelPaid },
        unstated_paid_days: U.unstatedPaidDays,
        uber_share_note: U.paid ? 'Uber wires the fleet, not the driver: this is the driver’s share of the fleet’s Monday transfers, from Uber’s daily payout for them' : null,
        card_absent_reason: cardOk ? null : (card?.absent || 'the card payments could not be read') },
      office: { value: officeVal, at_least: !handinsKnown && supervisor > 0, handed_in: handinsKnown ? r2(handed) : null,
        supervisor: supervisor || 0,
        absent_reason: handinsKnown ? null : `no hand-in ${handins.later ? `is recorded for this driver up to ${DMY(handins.later)}` : 'has ever been recorded for this driver'}, so any cash they handed in is still counted under With the driver` },
      driver: { value: withDriver, collected: r2(tripCash), advanced: advancesKnown ? r2(advanced) : null, kept,
        advanced_absent_reason: advancesKnown ? null : 'no cash advance has ever been recorded for this driver', oldest_open_day: oldest,
        carried: Math.abs(carried) >= 0.05 ? carried : null, start_on: held?.start_on || from, start_basis: held?.start_basis || 'window', opening: held?.opening ?? null,
        at_most: !handinsKnown || !cardOk,
        at_most_reasons: [...(!handinsKnown ? ['no hand-in is recorded'] : []), ...(!cardOk ? [card?.absent || 'the card payments could not be read'] : [])] },
      owed_platforms: { value: owed, absent_reason: owed == null ? (rows.find((x) => x.earned == null)?.absent_reason || null) : null,
        uber_unstated: r2(U.unstated), uber_unstated_days: U.unstatedDays - U.unstatedPaidDays,
        lands: [...lands.values()].filter((l) => Math.abs(l.amount) >= 0.01).map((l) => ({ ...l, amount: r2(l.amount) })).sort((a, b) => (a.on < b.on ? -1 : 1)) },
      owed_hotels: { value: hotelOwed },
      unexplained: { value: unexplained, absent_reason: unexplained == null ? (rows.find((x) => x.earned == null)?.absent_reason || null) : null, reasons },
    },
    cash_advanced: advancesKnown ? r2(advanced) : null,
    check: { earned, cash_advanced: advancesKnown ? r2(advanced) : null, kept_as_advance: kept || null, carried_in: carried, placed, unexplained },
    days,
  };
}

/* ══ READING ════════════════════════════════════════════════════════════ */
const ACCOUNT_DAY_COLS = `opening_balance AS opening, closing_balance AS closing, bank_transferred AS bank,
  cash_collected, tips, taxes, refunds_expenses AS refunds`;

async function readWires(q, fleet) {
  const rows = await q(`WITH ${ALL_PAYOUTS}
    SELECT platform, fleet_id, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, amount
      FROM allp WHERE platform IN ('uber', 'bolt') AND amount > 0
       AND ($1::text IS NULL OR fleet_id = $1)`, [fleet]);
  const wireDays = new Map();
  for (const w of rows) wireDays.set(`${w.platform}|${w.fleet_id}|${w.paid_on}`, Number(w.amount));
  return { rows, wireDays };
}

/* Bolt's and Yango's commission, by the tier computation's own CTEs, per
   (platform, fleet, day) of the BOLT OR YANGO TRIP — not of the account the
   person-day's money lands on (`own`/`cmo`), which is their busiest account
   across every platform and so, for most people, their Uber account in the
   other fleet (the review of WTM1). Plus the share each platform kept over
   the dates. `accounts` narrows to the persons who hold them — never the
   CTEs themselves, which would change `kept`. */
async function readCommission(q, from, to, accounts = null) {
  const [row] = await q(`WITH mm AS (SELECT $1::date AS m0, $2::date AS m1),
    ${COMMISSION_CTES},
    mine AS (SELECT DISTINCT person FROM jc WHERE $3::text[] IS NOT NULL AND driver_ext_id = ANY($3::text[]))
    SELECT (SELECT json_agg(x) FROM (
              SELECT c.platform, coalesce(c.fleet_id, '') AS fleet_id, to_char(c.day, 'YYYY-MM-DD') AS day,
                     sum(coalesce(c.price - c.after, c.price * k.kept)) AS off,
                     bool_or(c.after IS NULL AND k.kept IS NULL AND c.price <> 0) AS unmeasured
                FROM cpt c JOIN kept k ON k.platform = c.platform
               WHERE $3::text[] IS NULL OR c.person IN (SELECT person FROM mine)
               GROUP BY 1, 2, 3) x) AS rows,
           (SELECT json_agg(k) FROM kept k) AS kept`, [from, to, accounts]);
  const kept = {};
  for (const k of row?.kept || []) kept[k.platform] = { kept: k.kept == null ? null : Number(k.kept), n: Number(k.n) || 0 };
  return { rows: row?.rows || [], kept };
}

const keyFD = (f, d) => `${f}|${d}`;

/* TIPS AND TOLLS, EACH ITS OWN LINE, ON EVERY PLATFORM THAT FILES THEM
   ───────────────────────────────────────────────────────────────────
   The operator, 2026-12-24, over a driver whose month was all hotel trips:
   "how come there's no tips or tolls? and each should be separated. And also
   update driver api for others". The statement read tips and Salik from
   Uber's daily statements only, as one "tips, tolls and adjustments" figure,
   and printed AED 0.00 for every other platform — a nought nobody measured.
   What each platform actually files, measured on production's own API probe
   (/api/probe/results, 2026-12-24):
     Uber   per driver per day in its daily statements: driver_statement_day
            .tips and .salik. (The fleet statement files tips apart and tolls
            inside "refunds and expenses".)
     Bolt   per ORDER: order_price.tip and order_price.toll_fee (filled on the
            finished orders), outside the portal's price (ride_price +
            booking_fee) and credited to the fleet's Bolt balance, so paid
            with the weekly wire. Kept whole in bolt_fi_order.raw. Only orders
            carry them, and this client may read Egari's orders only (Ecosine
            answers COMPANIES_NOT_ALLOWED): a Bolt trip not in the order feed
            has no tip or toll to read, and the line says how many.
     Yango  per TRANSACTION, with driver_profile_id: category tip and
            card_toll_road ("Toll road payment by card"), outside the card
            fare. Every transaction is kept in ledger_entry.
     Hotel  the trip report has no tip or toll field at all. */
const ORDER_PRICE = (k) => `(CASE WHEN o.raw->'order_price'->>'${k}' ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (o.raw->'order_price'->>'${k}')::numeric END)`;
export async function readTipsTolls(q, { from, to, fleet = null, platform = null, boltIds = null, yangoIds = null }) {
  const want = (x) => platform == null || platform === x;
  const none = Promise.resolve([]);
  const [boltRows, boltCover, yangoRows, yangoHeld] = await Promise.all([
    /* On the TRIP's day and fleet, the ones its fare is counted on. */
    want('bolt') && boltIds !== false ? q(`SELECT 'bolt' AS platform, t.fleet_id, to_char((t.requested_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
           round(coalesce(sum(${ORDER_PRICE('tip')}), 0), 2)::float AS tips, round(coalesce(sum(${ORDER_PRICE('toll_fee')}), 0), 2)::float AS tolls
      FROM bolt_fi_order o JOIN trip t ON t.platform = 'bolt' AND t.external_id = o.trip_external_id
     WHERE o.status = 'finished' AND o.disposition IN ('enriched', 'inserted')
       AND t.requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND t.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
       AND ($3::text IS NULL OR t.fleet_id = $3) AND ($4::text[] IS NULL OR t.driver_ext_id = ANY($4::text[]))
     GROUP BY 1, 2, 3`, [from, to, fleet, boltIds]) : none,
    want('bolt') && boltIds !== false ? q(`SELECT count(*) FILTER (WHERE n.has_fare)::int AS priced,
           count(*) FILTER (WHERE n.has_fare AND t.raw ? 'fleet_integration')::int AS in_feed
      FROM trip_norm n JOIN trip t ON t.platform = n.platform AND t.external_id = n.external_id
     WHERE n.platform = 'bolt' AND n.is_booking AND n.local_day BETWEEN $1::date AND $2::date
       AND ($3::text IS NULL OR n.fleet_id = $3) AND ($4::text[] IS NULL OR t.driver_ext_id = ANY($4::text[]))`, [from, to, fleet, boltIds]) : none,
    want('yango') && yangoIds !== false ? q(`SELECT 'yango' AS platform, fleet_id, to_char((event_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
           round(coalesce(sum(amount) FILTER (WHERE category = 'tip'), 0), 2)::float AS tips,
           round(coalesce(sum(amount) FILTER (WHERE category = 'card_toll_road'), 0), 2)::float AS tolls
      FROM ledger_entry WHERE platform = 'yango' AND category IN ('tip', 'card_toll_road')
       AND event_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND event_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
       AND ($3::text IS NULL OR fleet_id = $3) AND ($4::text[] IS NULL OR driver_ext_id = ANY($4::text[]))
     GROUP BY 1, 2, 3`, [from, to, fleet, yangoIds]) : none,
    /* Whether Yango's ledger was collected over the window at all: any row of
       any driver. An empty answer for THIS driver is then a real nought. */
    want('yango') && yangoIds !== false ? q(`SELECT EXISTS (SELECT 1 FROM ledger_entry WHERE platform = 'yango'
       AND event_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND event_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')) AS held`, [from, to]) : none,
  ]);
  return { rows: [...boltRows, ...yangoRows].map((r) => ({ platform: r.platform, fleet: r.fleet_id, day: r.day, tips: Number(r.tips) || 0, tolls: Number(r.tolls) || 0 })),
    bolt: { priced: Number(boltCover[0]?.priced) || 0, in_feed: Number(boltCover[0]?.in_feed) || 0 },
    yango: { held: Boolean(yangoHeld[0]?.held) } };
}

/* The tips and tolls fields of one platform's line: a value, or null with
   the true reason, and "at least" where part of the platform is not read. */
export function tipsTollsFields(platform, x, tt = {}) {
  const out = { tips: r2(x.tips || 0), tolls: r2(x.tolls || 0), tips_tolls_absent_reason: null, tips_tolls_at_least_reason: null };
  if (platform === 'hotel') {
    return { tips: null, tolls: null, tips_tolls_absent_reason: 'the hotel trip report has no tip or toll field, so none can be shown', tips_tolls_at_least_reason: null };
  }
  if (platform === 'bolt') {
    const b = tt.bolt || { priced: 0, in_feed: 0 };
    if (b.priced > 0 && b.in_feed === 0) {
      return { tips: null, tolls: null, tips_tolls_at_least_reason: null,
        tips_tolls_absent_reason: `none of these ${cnt(b.priced, 'Bolt trip')} is among the orders Bolt sends us, and only an order carries its tip and toll (Bolt sends Egari’s orders, not Ecosine’s)` };
    }
    if (b.priced > b.in_feed) {
      out.tips_tolls_at_least_reason = `${b.priced - b.in_feed} of ${b.priced} Bolt trips are not among the orders Bolt sends us (it sends Egari’s, not Ecosine’s), so their tips and tolls are not counted`;
    }
  }
  if (platform === 'yango' && !(tt.yango || {}).held) {
    return { tips: null, tolls: null, tips_tolls_at_least_reason: null,
      tips_tolls_absent_reason: 'Yango’s ledger, which files tips and card tolls, was not collected for these dates' };
  }
  return out;
}

async function readFleet(q, p, F, W, today) {
  const [from, to, platform, fleet] = p;
  const tripTo = to < today ? to : today;
  const want = (x) => platform == null || platform === x;
  const [fareRows, feeRows, cashRows, stRows, commission, hotelRows, handRow, wires] = await Promise.all([
    q(`SELECT platform, fleet_id, to_char(local_day, 'YYYY-MM-DD') AS day,
              round(sum(price) FILTER (WHERE has_fare)::numeric, 2) AS fares
         FROM trip_norm WHERE ${F} AND is_booking GROUP BY 1, 2, 3`, p),
    want('uber') ? q(`SELECT fleet_id, to_char(day, 'YYYY-MM-DD') AS day, sum(uber_fees) AS fee,
              greatest(sum(priced_trips) - sum(uber_fee_bookings), 0)::int AS fee_missing
         FROM rollup_day WHERE day BETWEEN $1::date AND $2::date AND platform = 'uber' AND fleet_id <> '*'
          AND ($3::text IS NULL OR fleet_id = $3) GROUP BY 1, 2`, [from, to, fleet]) : [],
    q(`SELECT platform, fleet_id, to_char((requested_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
              cash_basis, sum(cash_amount) AS cash, count(*)::int AS trips
         FROM trip_cash
        WHERE requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
          AND requested_at <  (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
          AND ($3::text IS NULL OR platform = $3) AND ($4::text IS NULL OR fleet_id = $4)
        GROUP BY 1, 2, 3, 4`, p),
    want('uber') ? q(`SELECT fleet_id, to_char(day, 'YYYY-MM-DD') AS day, ${ACCOUNT_DAY_COLS}
         FROM platform_account_day
        WHERE platform = 'uber' AND basis = 'statement' AND day BETWEEN $1::date AND $2::date + 1
          AND ($3::text IS NULL OR fleet_id = $3)`, [from, to, fleet]) : [],
    (want('bolt') || want('yango')) ? readCommission(q, from, tripTo) : { rows: [], kept: {} },
    want('hotel') ? q(`SELECT lower(coalesce(t.payment_type, '')) AS pt, (hb.payment_id IS NOT NULL) AS paid,
              round(sum(t.price) FILTER (WHERE t.has_fare)::numeric, 2) AS fares
         FROM trip_ext t LEFT JOIN hotel_payment_booking hb ON hb.platform = t.platform AND hb.external_id = t.external_id
        WHERE ${W('t')} AND t.is_booking AND t.platform = 'hotel'
        GROUP BY 1, 2`, p) : [],
    /* Whether any stands at all; how much is api/cash_held.js's to say, so an
       entry that was corrected is out of both or of neither. */
    q(`SELECT count(*) FILTER (WHERE l.type_code = 'cash_deposit')::int AS ever, count(*) FILTER (WHERE l.type_code = 'cash_advance')::int AS adv_ever
         FROM driver_ledger l WHERE l.type_code IN ('cash_deposit', 'cash_advance') AND ${STANDING('l')}`),
    readWires(q, fleet),
  ]);
  return { fareRows, feeRows, cashRows, stRows, commission, hotelRows, handRow: handRow[0], wires };
}

/* Hotel fares by how the guest paid, in the classes the statement uses. */
export function hotelSplit(rows) {
  const h = { cash: 0, cash_supervisor: 0, card: 0, card_driver: 0, card_supervisor: 0, on_account: 0, salary: 0,
    on_account_paid: 0, salary_paid: 0, other: 0 };
  for (const r of rows || []) {
    const v = Number(r.fares) || 0;
    if (['cash', 'cash-driver'].includes(r.pt)) h.cash += v;
    else if (r.pt === 'cash-supervisor') h.cash_supervisor += v;
    else if (r.pt === 'pos-driver') { h.card += v; h.card_driver += v; }
    else if (r.pt === 'pos-supervisor') { h.card += v; h.card_supervisor += v; }
    else if (['room-charge', 'hotel-charge'].includes(r.pt)) { if (r.paid) h.on_account_paid += v; else h.on_account += v; }
    else if (['posted-for-salary', 'salary'].includes(r.pt)) { if (r.paid) h.salary_paid += v; else h.salary += v; }
    else h.other += v;
  }
  for (const k of Object.keys(h)) h[k] = r2(h[k]);
  return h;
}

/* Who is holding cash, and how much in all: api/cash_held.js, the one rule
   every page that shows the figure reads (six pages had six before it). */

/* THE DAILY CHECK (docs/WHERE-THE-MONEY-PLAN.md, Phase 3): what needs
   someone today, from the statement itself — never a second computation that
   could disagree with it. Unexplained money; drivers holding cash longer than
   N days (3 by default — the operator's to change, ?stale_days=); a platform
   payment whose Monday has passed without it; and, until the desk records
   one, that no hand-in has ever been recorded. */
const FLAG_KEYS = ['key', 'text', 'amount', 'count', 'days', 'platform', 'fleet', 'on'];
export function flagsOf(out, { today, staleDays = 3, handinsEver = 0 } = {}) {
  const raw = [];
  const flags = { push: (f) => raw.push(Object.fromEntries(FLAG_KEYS.map((k) => [k, f[k] ?? null]))) };
  const n = staleDays3(staleDays);
  const u = out.check?.unexplained;
  if (u != null && Math.abs(u) >= 1) {
    flags.push({ key: 'unexplained', amount: r2(u), text: `AED ${f2(Math.abs(u))} of Net Revenue is not found in any place below: see the causes` });
  }
  const cutoff = addDays(today, -n);
  const stale = (out.collect?.people || []).filter((x) => x.oldest_open_day && x.oldest_open_day < cutoff && x.with_driver > 0);
  if (stale.length) {
    const amt = r2(stale.reduce((a, x) => a + x.with_driver, 0));
    flags.push({ key: 'stale_cash', count: stale.length, amount: amt, days: n,
      text: `${stale.length} driver${stale.length === 1 ? ' has' : 's have'} held cash for more than ${n} days (AED ${f2(amt)})` });
  }
  /* A late payment of a few fils, or a negative "due" (a cash-heavy Bolt
     week, which no positive wire can ever settle), is not a payment anybody
     is waiting for (review of 2026-12-24). */
  for (const l of (out.places || []).find((p) => p.key === 'owed_platforms')?.lands || []) {
    if (l.overdue && Number(l.amount) >= 1) flags.push({ key: 'overdue', platform: l.platform, fleet: l.fleet || null, on: l.on, amount: l.amount,
      text: `${l.platform === 'uber' ? 'Uber' : l.platform === 'bolt' ? 'Bolt' : l.platform}${l.fleet ? ` (${fleetName(l.fleet)})` : ''} was due to pay AED ${f2(l.amount)} on ${onDay(l.on)} and no payment is on record` });
  }
  if (!Number(handinsEver)) {
    flags.push({ key: 'no_handins', text: 'No cash hand-in has ever been recorded, so Cash on Hand (office) is not fully known and Cash held by drivers is an upper limit' });
  }
  return raw;
}
const staleDays3 = (v) => Math.max(1, Math.min(60, Number(v) || 3));
/* What the flags cannot see: a payment whose Monday + 2 has passed needs days
   that old INSIDE the window. Over "yesterday" none can ever be found (review
   of 2026-12-24), so the window says so rather than reading as "nothing late".
   Cash held too long needs no such note since 2026-12-25: cash held is counted
   over at least 30 days whatever dates are chosen (api/cash_held.js). */
export function flagsNote(from, today) {
  return from >= addDays(today, -4)
    ? `Late platform payments are found only on days inside these dates, and these start on ${onDay(from)}. Choose the last 4 weeks to check them.`
    : null;
}

/* The statement itself, from the fleet statement's top and the costs. A
   line that cannot be measured is null with its reason; Gross Profit is
   absent while any cost line is, and "at least" while charging is "at most".
   `cogs` is the three Cost of Revenue lines by name, `ops` the lines below
   Gross Profit in order, both from costStatement (api/cost_statement.js). The
   same rule holds twice: Gross Profit needs every line above it complete, and
   Operating Profit needs Gross Profit and every line below it complete. */
/* What the cars lost in value in these costs, a sale's part of it too. */
const lostValue = (ops) => (Number((ops.find((l) => l.key === 'vehicle')?.parts || []).find((p) => p.category === 'car_depreciation')?.value) || 0) + (Number(ops.find((l) => l.key === 'car_sales')?.value) || 0);
const NOT_IN = (l) => (l.state ? l.state !== 'complete' : l.value == null || l.incomplete);
const COST_NAME = { charging: 'charging cost', driver_pay: 'driver pay', salik_paid: 'the Salik the fleet pays',
  vehicle: 'vehicle costs', employment: 'driver employment costs', fees: 'card and bank fees', office: 'office costs', car_sales: 'the gain or loss on cars sold' };
const andList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const notMeasured = (missing, what) => `${andList(missing.map((l) => COST_NAME[l.key]))} ${missing.length === 1 && !/costs|fees/.test(COST_NAME[missing[0].key]) ? 'is' : 'are'} not ${
  missing.some((l) => l.incomplete) ? 'fully ' : ''}measured, so ${what} is not either`;
/** `investors` is api/investor.js investorBlock: null while nobody is marked
    Investor, and then this answer is, key for key, what it was before
    investors existed. */
/* A MONTH WITH A DAY UBER NEVER STATED (RUN, finding M20). One such day kept
   Gross Profit and Operating Profit away for good: the check on Month close
   could be left open with a reason, the month closed, and it had no profit in it
   (November 2026 on a practice copy, 2026-12-28). A named person who leaves the
   check open has said that the month stands on what is known. From then on the
   profits are given, on the same valuing of such a day as everywhere else: its
   trips, less Uber's own fee. `estimate` and its reason go with them wherever
   they are read, and nothing is given while any one month of the dates still
   waits for somebody to say so. */
export async function estimateAccepted(q, top) {
  const days = (top?.by_platform || []).flatMap((b) => b.unstated_on || []); if (!days.length) return null;
  const months = [...new Set(days.map((d) => `${d.slice(0, 7)}-01`))];
  const said = await q(`SELECT DISTINCT to_char(month, 'YYYY-MM-DD') AS month FROM period_check_exception WHERE check_key = 'statements' AND undone_at IS NULL AND month = ANY($1::date[])`, [months]);
  return said.length === months.length ? { days: days.length, months } : null;
}
const ESTIMATE = (n) => `an estimate: ${cnt(n, 'day')} ${n === 1 ? 'is' : 'are'} not on Uber\u2019s statement, so ${n === 1 ? 'it is' : 'they are'} counted from the trips less Uber\u2019s own fee, without tips, refunds and tax`;
export function incomeStatement(top, cogs, { from, to, platform = null, fleet = null, ops = [], investors = null, recovered = null, whole = true, accepted = null }) {
  const by = (top.by_platform || []).map((b) => ({
    platform: b.platform,
    gross_revenue: b.riders_paid ?? null,
    platform_commission: b.fee ?? null,
    commission_parts: b.fee_parts || null,
    tips: b.tips ?? null,
    tolls: b.tolls ?? null,
    refunds: b.refunds ?? null,
    net_revenue: b.earned ?? null,
    absent_reason: b.absent_reason || null,
    tips_tolls_absent_reason: b.tips_tolls_absent_reason || null,
    tips_tolls_at_least_reason: b.tips_tolls_at_least_reason || null,
    tolls_absent_reason: b.tolls_absent_reason || null,
    basis: b.basis || null,
  }));
  /* A line no platform reports is not a line at nothing: with Uber alone the
     total of tolls read AED 0.00 beside "in refunds" (the review of
     2026-12-25). Null, and the page has the reason. */
  const sumOf = (f) => (!by.length ? 0 : by.every((b) => b[f] == null) ? null : r2(by.reduce((a, b) => a + (Number(b[f]) || 0), 0)));
  const all = top.earned ?? null;
  /* The company's Net Revenue: every driver's, less what investors keep. */
  const net = !investors || all == null ? all : investors.net_revenue == null ? null : r2(all - investors.net_revenue);
  const why = all != null && net == null ? investors.net_revenue_absent_reason : top.earned_absent_reason;
  const fees = Number(investors?.fees?.value) || 0;
  /* Money received for unauthorized trips is revenue the platforms never saw:
     beside Net Revenue, in Gross Profit, and in no platform's column. */
  const income = net == null ? null : r2(net + fees + (Number(recovered?.value) || 0));
  const lines = ['charging', 'driver_pay', 'salik_paid'].map((k) => ({ key: k, ...(cogs[k] || { value: null, absent_reason: 'not read' }) }));
  /* A line that is only part of its cost is no more a basis for a profit than
     one that is absent, and is named as such. */
  const missing = lines.filter(NOT_IN);
  /* A DAY UBER HAS NOT STATED is valued from its trips alone, with no tips,
     refunds or VAT in it: a fair figure for Net Revenue, said on the line, and
     not a finished one. Gross Profit waits for the statement. On 2026-12-25
     November 2026 had none, so a finished month is not held up by this. */
  const unstated = (top.by_platform || []).reduce((a, b) => a + (Number(b.unstated_days) || 0), 0);
  const netOpen = unstated ? `${cnt(unstated, 'day')} ${unstated === 1 ? 'is' : 'are'} not on Uber’s statement yet` : null;
  const cost = lines.every((l) => l.value == null) ? null : r2(lines.reduce((a, l) => a + (Number(l.value) || 0), 0));
  const gp = net == null ? { value: null, absent_reason: why || 'Net Revenue is not measured for these dates' }
    : missing.length ? { value: null, absent_reason: notMeasured(missing, 'Gross Profit') }
      : netOpen && !accepted ? { value: null, absent_reason: `${netOpen}, so Net Revenue is not final and Gross Profit is not measured` }
      : { value: r2(income + cost), ...(netOpen ? { estimate: true, estimate_reason: ESTIMATE(unstated) } : {}), at_least: lines.some((l) => l.at_most) || Boolean(investors && (investors.fees.value == null || investors.fees.at_least)) };
  /* BELOW GROSS PROFIT (Stage 3, COMPANY-SYSTEM-PLAN 7.1). The same rule once
     more: one line short and there is no Operating Profit. */
  const opsMissing = ops.filter(NOT_IN);
  const opsCost = ops.every((l) => l.value == null) ? null : r2(ops.reduce((a, l) => a + (Number(l.value) || 0), 0));
  const op = gp.value == null ? { value: null, absent_reason: 'Gross Profit is not measured for these dates, so Operating Profit is not either' }
    /* A PROFIT IS FOR WHOLE MONTHS (Stage 9). A month is closed, or it is not:
       ten days of a closed month passed every line above and printed a profit
       on a third of a rent. */
    : !whole ? { value: null, absent_reason: 'Operating Profit is measured for whole months only, and these dates are not whole months' }
    : opsMissing.length || !ops.length ? { value: null, absent_reason: ops.length ? notMeasured(opsMissing, 'Operating Profit') : 'the costs below Gross Profit were not read' }
      : { value: r2(gp.value + opsCost), ...(gp.estimate ? { estimate: true, estimate_reason: gp.estimate_reason } : {}), at_least: Boolean(gp.at_least) };
  return {
    from, to, platform, fleet,
    by_platform: by,
    gross_revenue: top.riders_paid ?? sumOf('gross_revenue'),
    platform_commission: top.fees ?? null,
    tips: sumOf('tips'), tolls: sumOf('tolls'), refunds: sumOf('refunds'),
    net_revenue: net, net_revenue_absent_reason: net == null ? (why || 'not measured for these dates') : null,
    net_revenue_open: net == null ? null : netOpen,
    ...(investors ? { investors: { people: investors.people, net_revenue_all_drivers: all, net_revenue: investors.net_revenue,
      by_platform: investors.by_platform, fees: investors.fees, net_revenue_and_fees: net == null ? null : r2(net + fees) } } : {}),
    recovered_trips: recovered,
    cost_of_revenue: { lines, total: cost, partial: cost != null && missing.length > 0 },
    /* What CAN be measured below Net Revenue while Salik and driver pay are
       not in: Net Revenue less the charging cost, named for what it is. */
    after_charging: net != null && cogs.charging?.value != null
      ? { value: r2(income + cogs.charging.value), at_least: Boolean(cogs.charging.at_most) } : null,
    gross_profit: gp,
    gross_margin_pct: gp.value != null && income ? r2((100 * gp.value) / income) : null,
    operating_costs: { lines: ops, total: opsCost, partial: opsCost != null && opsMissing.length > 0 },
    operating_profit: op,
    operating_margin_pct: op.value != null && income ? r2((100 * op.value) / income) : null,
    /* The figure a bank or a buyer asks for: Operating Profit with the value
       the cars lost put back, and the gain or loss on a car sold, which is the
       last of that loss. Loan interest and tax were never taken off. */
    ebitda: op.value == null ? { value: null, absent_reason: EBITDA_WHY } : { value: r2(op.value - lostValue(ops)), ...(op.estimate ? { estimate: true, estimate_reason: op.estimate_reason } : {}), at_least: op.at_least },
    /* The bridge to Where the money is: the same Net Revenue, placed. */
    bridge: { where_href: '#where', note: 'Net Revenue here is the Net Revenue on Where the money is, for the same dates and filter: there it is placed: settled, with drivers, owed or unreconciled.'
      /* The places hold everybody's money, an investor's too, so while somebody
         is one they add up to the line above this figure, not to this figure. */
      + (investors ? ' The places there hold investor drivers’ money as well, so they add up to Net Revenue, all drivers.' : '') },
  };
}

/* RECOVERED TRIPS, the line under Net Revenue (docs/COMPANY-SYSTEM-PLAN.md
   section 5A.7, MASTER-PLAN section 2). Money received for unauthorized trips,
   in the month it arrived, with no commission — api/unbooked_sql.js is the one
   place it is added up. It is its own line and in no platform's column, so
   Gross Revenue and Net Revenue stay what they are on every other page. Money
   agreed and not yet here is said in words and is in no total. */
export async function recoveredLine(q, { from, to, platform = null, fleet = null }) {
  if (platform) return { value: null, absent_reason: 'a recovered trip was booked on no platform, so it is in no platform’s figures' };
  const [r, due] = await Promise.all([recoveredReceived(q, { from, to, fleet }), recoveredToCome(q, { fleet })]);
  const held = r.held ? ` AED ${r.held.toLocaleString('en-US', { minimumFractionDigits: 2 })} more is left out: a booking was found for the same trip and nobody has chosen one yet.` : '';
  if (r.amount == null) return { value: null, absent_reason: 'no money has been recorded for an unauthorized trip yet', to_come: due.still, to_come_trips: due.trips };
  return { value: r.amount, trips: r.trips, held: r.held, to_come: due.still, to_come_trips: due.trips,
    note: `${cnt(r.trips, 'trip')} paid for in these dates, with no commission.${due.still > 0 ? ` Agreed and not received yet, on any date: AED ${due.still.toLocaleString('en-US', { minimumFractionDigits: 2 })}, which is not revenue.` : ''}${held}` };
}

/* Who a driver-route request is about: a person id, or an account that
   resolves to one. */
async function personOf(q, req) {
  const raw = req.query.person;
  if (raw != null && raw !== '') {
    const n = Number(raw);
    return Number.isInteger(n) && n > 0 ? { pid: n } : { bad: true };
  }
  const id = String(req.query.id || '').trim();
  if (!id) return { bad: true };
  const m = /^p(\d+)$/.exec(id);
  if (m) return { pid: Number(m[1]) };
  /* A name address (name:<fold>) is a driver known only by the name on their
     trips: real, and on no person, so no statement — unless no trip carries
     the name at all. */
  if (id.startsWith('name:')) {
    const [byName] = await q(`SELECT 1 AS x FROM trip WHERE person_key = $1 LIMIT 1`, [id.slice(5)]);
    return byName ? { unplaced: id } : { unknown: id };
  }
  const [row] = await q(`SELECT driver_id FROM driver_platform_id
      WHERE external_id = $1 AND detached_at IS NULL AND driver_id IS NOT NULL
      ORDER BY (platform = $2) DESC LIMIT 1`, [id, String(req.query.platform || '')]);
  if (row?.driver_id) return { pid: Number(row.driver_id) };
  const [seen] = await q(`SELECT 1 AS x FROM trip WHERE driver_ext_id = $1 LIMIT 1`, [id]);
  return seen ? { unplaced: id } : { unknown: id };
}

/* The fleet statement as a function other route files can call: the split of
   Net Revenue over drivers and cars (api/net_split.js) starts from this very
   figure, so the parts cannot be parts of a different whole. */
export function makeWhereStatement({ q, F, W }) {
  /* THE FLEET STATEMENT, as one function (REV1, docs/REVAMP-PLAN.md §4): Where
     the money is and the Income Statement both call it, so the two cannot
     disagree — the only way "Net Revenue" can be one number on every page is
     for every page to read it from here. `topOnly` skips the cash places
     (the card sheet, the collect list), which the income statement does not
     show and which cost most of the time.

     `reads` is one request's own map. Where the money is asks for the whole
     statement and for its top (the drivers' parts, api/net_split.js), and
     both read the same bookings, fees and cash with the same eight queries.
     Given the same map they read them once. Never kept between requests: an
     entry saved a moment ago must be in the next answer. */
  async function whereStatement(p, { staleDays = null, topOnly = false, reads = new Map() } = {}) {
    const [from, to, platform, fleet] = p;
    const today = dubaiToday();
    const once = (k, run) => reads.get(k) || reads.set(k, run()).get(k);
    const r = await once('fleet', () => readFleet(q, p, F, W, today));

    /* Card payments are placed on a person, never on a fleet or a
       platform, so a filtered answer cannot take them off (the same rule
       as /api/settlement/mix). */
    let card = null;
    if (topOnly) {
      card = { absent: 'not read for the income statement', by: new Map() };
    } else if (fleet || platform) {
      card = { absent: 'card payments are placed on a person, not on a fleet or a platform, so they are not split here' };
    } else {
      const net = await cardNet(q, null, { from, to: [to, today].sort()[0], today, withDays: true })
        .catch((e) => ({ absent: `the card payments could not be read (${String(e.message || e).slice(0, 120)})`, by: new Map() }));
      if (net.absent) card = { absent: net.absent, by: new Map() };
      else {
        const vals = [...net.by.values()];
        card = { on_cash: sum(vals, (v) => v.on_cash), on_pos: sum(vals, (v) => v.on_pos),
          unmatched: await unplacedCard(q, net),
          card_to: net.card_to, from: net.from, by: net.by };
      }
    }

    /* Uber, per fleet and day. */
    const st = new Map(r.stRows.map((s) => [keyFD(s.fleet_id, s.day), s]));
    const fee = new Map(r.feeRows.filter((x) => x.fee != null).map((x) => [keyFD(x.fleet_id, x.day), Number(x.fee) || 0]));
    const feeMissing = new Map(r.feeRows.filter((x) => x.fee != null).map((x) => [keyFD(x.fleet_id, x.day), Number(x.fee_missing) || 0]));
    /* A day the roll-up has not reached yet (today, usually) carries no fee
       row: read Uber's fee off those days' own trips rather than value the
       day at its gross fares. */
    const feeless = [...new Set(r.fareRows.filter((x) => x.platform === 'uber' && Number(x.fares) > 0
      && !fee.has(keyFD(x.fleet_id, x.day))).map((x) => x.day))];
    if (feeless.length) {
      for (const x of await q(`SELECT t.fleet_id, to_char((t.requested_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
              sum(${UBER_FEE_SQL('t.')}) FILTER (WHERE ${HAS_FARE_SQL('t.')}) AS fee,
              count(*) FILTER (WHERE ${HAS_FARE_SQL('t.')} AND ${UBER_FEE_SQL('t.')} IS NULL)::int AS fee_missing
            FROM trip t WHERE t.platform = 'uber' AND (t.requested_at AT TIME ZONE 'Asia/Dubai')::date = ANY($1::date[])
             AND ($2::text IS NULL OR t.fleet_id = $2) GROUP BY 1, 2`, [feeless, fleet])) {
        fee.set(keyFD(x.fleet_id, x.day), Number(x.fee) || 0);
        feeMissing.set(keyFD(x.fleet_id, x.day), Number(x.fee_missing) || 0);
      }
    }
    const cashBasis = { bolt_price: 0, fare_only: 0, unvalued: 0 };
    const cash = new Map();
    for (const c of r.cashRows) {
      const k = `${c.platform}|${c.fleet_id}|${c.day}`;
      cash.set(k, (cash.get(k) || 0) + (Number(c.cash) || 0));
      if (c.cash_basis === 'bolt_price') cashBasis.bolt_price += Number(c.cash) || 0;
      if (c.cash_basis === 'fare_only' && c.platform !== 'hotel') cashBasis.fare_only += Number(c.cash) || 0;
      if (c.cash_basis === 'unvalued') cashBasis.unvalued += Number(c.trips) || 0;
    }
    const uberKeys = new Set();
    for (const x of r.fareRows) if (x.platform === 'uber') uberKeys.add(keyFD(x.fleet_id, x.day));
    for (const s of r.stRows) if (s.day <= to) uberKeys.add(keyFD(s.fleet_id, s.day));
    for (const k of cash.keys()) if (k.startsWith('uber|')) uberKeys.add(k.slice(5));
    const fares = new Map(r.fareRows.map((x) => [`${x.platform}|${x.fleet_id}|${x.day}`, Number(x.fares) || 0]));
    const uberDays = [...uberKeys].map((k) => {
      const [f, d] = k.split('|');
      const s = st.get(k);
      const next = st.get(keyFD(f, addDays(d, 1)));
      return { fleet: f, day: d, fares: fares.get(`uber|${k}`) || 0, fee: fee.get(k) || 0, fee_missing: feeMissing.get(k) || 0,
        cash: cash.get(`uber|${k}`) || 0,
        st: s && d <= to ? { opening: s.opening, closing: s.closing, bank: s.bank, tips: s.tips, taxes: s.taxes, refunds: s.refunds } : null,
        nextOpening: next ? next.opening : null };
    }).filter((d) => d.day >= from && d.day <= to);

    /* Uber's own check on each wire that paid a window day: the transfer
       against the balance that morning. */
    const wireChecks = [];
    if (uberDays.length) {
      const mondays = [...new Set(uberDays.map((d) => `${d.fleet}|${payMonday(d.day)}`))];
      const ws = r.wires.rows.filter((w) => w.platform === 'uber' && mondays.includes(`${w.fleet_id}|${w.paid_on}`));
      if (ws.length) {
        const ops = await q(`SELECT fleet_id, to_char(day, 'YYYY-MM-DD') AS day, opening_balance AS opening
            FROM platform_account_day WHERE platform = 'uber' AND basis = 'statement'
             AND (fleet_id || '|' || to_char(day, 'YYYY-MM-DD')) = ANY($1::text[])`, [ws.map((w) => `${w.fleet_id}|${w.paid_on}`)]);
        const opBy = new Map(ops.map((o) => [keyFD(o.fleet_id, o.day), o.opening]));
        for (const w of ws) {
          const o = opBy.get(keyFD(w.fleet_id, w.paid_on));
          if (o != null) wireChecks.push({ fleet: w.fleet_id, paid_on: w.paid_on, amount: w.amount, opening: o });
        }
      }
    }

    /* Bolt, Yango and the hotel, per fleet and day, with the commission
       on the day it came off. */
    /* Unmeasured exactly when the platform's kept share is: no order (Bolt)
       or ledger fee (Yango) arrived for any booking of these dates, so a
       booking without its own figure has nothing to be valued at. */
    const off = new Map();
    for (const c of r.commission.rows) {
      const k = `${c.platform}|${c.fleet_id}|${c.day}`;
      off.set(k, (off.get(k) || 0) + (Number(c.off) || 0));
    }
    const kept = r.commission.kept || {};
    const boltUnmeasured = Boolean(kept.bolt && kept.bolt.kept == null);
    const yangoUnmeasured = Boolean(kept.yango && kept.yango.kept == null);
    const otherKeys = new Set();
    for (const x of r.fareRows) if (x.platform !== 'uber') otherKeys.add(`${x.platform}|${x.fleet_id}|${x.day}`);
    for (const k of cash.keys()) if (!k.startsWith('uber|')) otherKeys.add(k);
    const others = [...otherKeys].map((k) => {
      const [pl, f, d] = k.split('|');
      return { platform: pl, fleet: f, day: d, fares: fares.get(k) || 0,
        off: off.get(k) || 0, cash: cash.get(k) || 0 };
    }).filter((d) => d.day >= from && d.day <= to && (fleet == null || d.fleet === fleet));
    const held = topOnly ? null : await readCashHeld(q, { from, to, platform, fleet, card });
    const tipsTolls = await once('tips', () => readTipsTolls(q, { from, to: [to, today].sort()[0], fleet, platform }));
    const out = assembleWhere({
      from, to, today, fleet, platform, uberDays, others, tipsTolls,
      commission: { bolt: { measured: !boltUnmeasured, ...(kept.bolt || {}) }, yango: { measured: !yangoUnmeasured, ...(kept.yango || {}) } },
      cashBasis, hotel: hotelSplit(r.hotelRows), card,
      handins: { ever: r.handRow?.ever || 0, amount: held?.in_dates.handed_in || 0,
        absent: !(r.handRow?.ever > 0) ? null
          : fleet || platform ? 'a hand-in is recorded against a person, not a fleet or a platform, so it is not split here'
            /* recorded since, so "ever" would be wrong and AED 0.00 would say the office was handed nothing */
            : held && !held.handins_by ? `no hand-in is recorded up to ${DMY(held.to)}, so any cash a driver handed in by then is still counted under With drivers` : null },
      advances: { ever: r.handRow?.adv_ever || 0, amount: held?.in_dates.advanced || 0,
        absent: (fleet || platform) && (r.handRow?.adv_ever || 0) > 0 ? 'a cash advance is recorded against a person, not a fleet or a platform, so it is not split here' : null },
      wireDays: r.wires.wireDays, wireChecks, cashHeld: held?.value ?? null, kept: held?.in_dates.kept || 0,
    });
    out.collect = { people: topOnly ? [] : await withTaken(q, (held?.people || []).filter((x) => x.with_driver > 0)), unplaced_cash: held?.unplaced_cash || 0,
      from, to, note: held?.counted
        ? `each driver from his own opening count where there is one (${cnt(held.counted, 'driver')}), otherwise cash collected on ${DMY(held.from)} to ${DMY(to)} only`
        : `cash collected on ${DMY(held?.from || from)} to ${DMY(to)} only: nothing earlier is counted, because no starting count of what each driver held is recorded` };
    /* The same answer every page draws, with its build and its start date. */
    /* Its card part is the held days' own, which a short window reads again. */
    const heldUnplaced = !held?.card || held.card.absent ? null : held.card === card ? card.unmatched ?? null : await unplacedCard(q, held.card);
    out.cash_held = held ? cashHeldAnswer(held, { card: held.card, unmatched: heldUnplaced, staleDays: staleDays3(staleDays) }) : null;
    out.flags = flagsOf(out, { today, staleDays, handinsEver: r.handRow?.ever || 0 });
    /* The Income Statement's days (api/net_days.js): the same rows, by day. */
    if (topOnly) out.by_day = netByDay({ uberDays, others, tipsTolls, measured: { bolt: !boltUnmeasured, yango: !yangoUnmeasured } });
    out.flags_note = flagsNote(from, today);
    return out;
  }
  return whereStatement;
}

/* THE INCOME STATEMENT AS ONE FUNCTION. The page, the month close and the
   accountant's file all ask this, so a month cannot be closed on one figure
   and shown on another. */
export function makeIncomeStatement({ q, F, W }) {
  const whereStatement = makeWhereStatement({ q, F, W });
  const netSplit = makeNetSplit({ q, F, W, whereStatement });
  return async ({ from, to, platform = null, fleet = null, by = null }) => {
    const p = [from, to, platform, fleet];
    /* One statement for the page and for the investors' part of it, and all
       of it at once: read one after the other and twice over, the year took
       twice as long as the drivers' own page (2026-12-25). */
    const top = whereStatement(p, { topOnly: true });
    const [w, investors, costs, recovered] = await Promise.all([top, investorBlock(q, (x) => netSplit(x, { top }), p),
      costStatement(q, { from, to, platform, fleet, by }), recoveredLine(q, { from, to, platform, fleet })]);
    /* What is missing is named here by type, fleet and month. The cars and the
       entries behind it are on What is missing, which has its own class. */
    const plain = (l) => ({ ...l, missing: l.missing.map(({ kind, category, month, fleet_id, count, of, text }) => ({ kind, category, month, fleet_id: fleet_id ?? null, count: count ?? 1, of: of ?? null, text })) });
    const named = (ls) => Object.fromEntries(ls.map((l) => [l.key, plain(l)]));
    const each = (x) => ({ ...x, cost_of_revenue: x.cost_of_revenue.map(plain), operating_costs: x.operating_costs.map(plain) });
    return { ...incomeStatement(w.top, named(costs.cost_of_revenue), { from, to, platform, fleet, ops: costs.operating_costs.map(plain), investors, recovered, whole: costs.whole_months, accepted: await estimateAccepted(q, w.top) }),
      by_day: w.by_day, whole_months: costs.whole_months, months: costs.months,
      ...(costs.by_month ? { by_month: costs.by_month.map(each) } : {}), ...(costs.by_fleet ? { by_fleet: costs.by_fleet.map(each) } : {}) };
  };
}

export function whereMoneyRoutes(app, { q, wrap, range, F, W, tx }) {
  const incomeFor = makeIncomeStatement({ q, F, W });
  const whereStatement = makeWhereStatement({ q, F, W });
  const netSplit = makeNetSplit({ q, F, W, whereStatement });
  const personLines = makePersonLines(netSplit);
  /* GET /api/money/where?from&to[&fleet][&platform] — the fleet statement. */
  app.get('/api/money/where', wrap(async (req, res) => {
    const p = range(req);
    const [from, to, platform, fleet] = p;
    const reads = new Map();
    const [w, investors, recovered] = await Promise.all([whereStatement(p, { staleDays: req.query.stale_days, reads }), investorBlock(q, (x) => netSplit(x, { reads }), p),
      recoveredLine(q, { from, to, platform, fleet })]);
    /* Beside the statement and in none of its sums: money for unauthorized
       trips is its own line on the Income Statement (recoveredLine). */
    w.recovered_trips = recovered;
    /* Investors' money is in every place below — with drivers, owed by a
       platform, in the bank — so the check stays on every driver's Net
       Revenue, and the company's part is named beside it. */
    if (investors) {
      w.top.investors = { people: investors.people, net_revenue: investors.net_revenue,
        company_net_revenue: w.top.earned == null || investors.net_revenue == null ? null : r2(w.top.earned - investors.net_revenue),
        absent_reason: w.top.earned == null ? w.top.earned_absent_reason : investors.net_revenue_absent_reason };
    }
    res.json(w);
  }));

  /* GET /api/money/cash-held?from&to[&fleet][&platform][&stale_days] — cash
     held by drivers and nothing else: the build, the start date, and one row
     per driver with the day he has held cash since (api/cash_held.js). The
     same function Where the money is calls, so the two cannot differ. The
     record pages have no dates of their own and ask for the last 30 days, the
     window every page opens on. */
  app.get('/api/money/cash-held', wrap(async (req, res) => {
    const today = dubaiToday();
    const asked = req.query.from || req.query.to || req.query.days || req.query.period;
    const [from, to, platform, fleet] = asked ? range(req) : [addDays(today, -29), today, req.query.platform || null, req.query.fleet || null];
    const { held, answer } = await cashHeld(q, { from, to, platform, fleet, staleDays: staleDays3(req.query.stale_days), today });
    /* Cash the hotel's guests gave to a supervisor never reached a driver: it
       is staff cash, named beside the drivers' so nobody looks for it there. */
    const [sup] = platform && platform !== 'hotel' ? [{ amount: 0, trips: 0 }] : await q(`SELECT coalesce(sum(price) FILTER (WHERE has_fare), 0)::float AS amount, count(*)::int AS trips
        FROM trip_ext WHERE local_day BETWEEN $1::date AND $2::date AND platform = 'hotel' AND is_booking
         AND lower(coalesce(payment_type, '')) = 'cash-supervisor' AND ($3::text IS NULL OR fleet_id = $3)`, [from, to, fleet]);
    /* What each platform's own statement says the driver kept: a check beside
       the figure, never added to it. Matched on the account, and on the name
       only for a statement line that carries no account. */
    const ids = held.people.map((x) => Number(x.person_id));
    const st = ids.length ? await q(`WITH acct AS (SELECT driver_id, platform, external_id FROM driver_platform_id
          WHERE detached_at IS NULL AND driver_id = ANY($5::bigint[])),
        nm AS (SELECT id, lower(regexp_replace(full_name, '\\s+', ' ', 'g')) AS nk FROM driver WHERE id = ANY($5::bigint[])),
        hit AS (SELECT d.platform, d.fleet_id, d.name_key, d.day, d.source, d.cash,
                       coalesce(a.driver_id, CASE WHEN d.driver_ext_id IS NULL THEN n.id END) AS person_id
                  FROM driver_statement_day d
                  LEFT JOIN acct a ON a.platform = d.platform AND a.external_id = d.driver_ext_id
                  LEFT JOIN nm n ON n.nk = d.name_key
                 WHERE d.source <> 'ledger' AND NOT d.pseudo AND d.cash IS NOT NULL AND ${filedStatement('d')}
                   AND d.day BETWEEN $1::date AND $2::date
                   AND ($3::text IS NULL OR d.platform = $3) AND ($4::text IS NULL OR d.fleet_id = $4))
        SELECT person_id::text AS person_id, round(sum(cash)::numeric, 2)::float AS cash FROM hit
         WHERE person_id IS NOT NULL GROUP BY 1`, [held.from, to, platform, fleet, ids]) : [];
    const stBy = new Map(st.map((x) => [x.person_id, x.cash]));
    /* The cars and the last cash trip behind each driver's cash, how many of
       the trips have no amount yet and on which platform, and the Uber week
       whose statement has not come (its cash is in no filed statement). */
    const [seen, noAmount, running] = await Promise.all([
      ids.length ? q(`SELECT dp.driver_id::text AS person_id, array_remove(array_agg(DISTINCT c.plate), NULL) AS plates, max(c.requested_at) AS last_cash_trip,
                             count(*) FILTER (WHERE c.cash_amount IS NULL)::int AS no_amount
                        FROM trip_cash c JOIN driver_platform_id dp ON dp.platform = c.platform AND dp.external_id = c.driver_ext_id AND dp.detached_at IS NULL
                       WHERE c.requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND c.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
                         AND ($3::text IS NULL OR c.platform = $3) AND ($4::text IS NULL OR c.fleet_id = $4)
                       GROUP BY 1`, [held.from, to, platform, fleet]) : [],
      q(`SELECT platform, count(*)::int AS trips, count(*) FILTER (WHERE cash_amount IS NULL)::int AS no_amount FROM trip_cash
          WHERE requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai') AND requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai')
            AND ($3::text IS NULL OR platform = $3) AND ($4::text IS NULL OR fleet_id = $4) GROUP BY 1 ORDER BY 1`, [held.from, to, platform, fleet]),
      q(runningWeekSql(), [from, to, platform, fleet]),
    ]);
    const seenBy = new Map(seen.map((x) => [x.person_id, x]));
    res.json({ ...answer, note: held.filtered_reason,
      trips: { total: noAmount.reduce((a, x) => a + x.trips, 0), no_amount: noAmount.reduce((a, x) => a + x.no_amount, 0),
        no_amount_by: Object.fromEntries(noAmount.filter((x) => x.no_amount).map((x) => [x.platform, x.no_amount])) },
      statement_cash: st.length ? r2(st.reduce((a, x) => a + (Number(x.cash) || 0), 0)) : null, statement_drivers: st.length,
      running_week: runningWeekOf(running),
      with_supervisors: { amount: r2(sup?.amount || 0), trips: Number(sup?.trips) || 0 },
      people: held.people.map((x) => ({ ...x, statement_cash: stBy.get(x.person_id) ?? null,
        plates: seenBy.get(x.person_id)?.plates || [], last_cash_trip: seenBy.get(x.person_id)?.last_cash_trip || null,
        no_amount: seenBy.get(x.person_id)?.no_amount || 0 })) });
  }));

  /* GET /api/finance/income-statement — THE INCOME STATEMENT (REV1).
     Gross Revenue → Platform Commission → Tips, Tolls (Salik), Refunds &
     Adjustments → Net Revenue → Cost of Revenue → Gross Profit, by platform
     and in total. The top is whereStatement's own `top` (so it IS Where the
     money is's figure, to the fils); every cost is costStatement's
     (api/cost_statement.js). `by=month` or `by=fleet` adds the same costs for
     each month or fleet. */
  app.get('/api/finance/income-statement', wrap(async (req, res) => {
    const [from, to, platform, fleet] = range(req);
    const by = ['month', 'fleet'].includes(String(req.query.by)) ? String(req.query.by) : null;
    const out = await incomeFor({ from, to, platform, fleet, by });
    /* One whole closed month says what it was on the day it closed, and what has
       moved since (api/month_close.js). */
    const closed = platform || fleet ? null : await closedMonthOf(q, from, to, out);
    res.json(closed ? { ...out, closed_month: closed } : out);
  }));

  /* POST /api/money/hotel-payment — a hotel paid; the bookings it settles.
     Phase 2 (docs/WHERE-THE-MONEY-PLAN.md, D7). Dry run unless dry_run is
     false: the same transaction runs and is rolled back, so what the dry run
     says is what the save does. The amount, when given, must equal the
     unpaid bookings' own total to the fils — a payment that does not match
     its bookings is refused with both figures, never fitted to them. */
  app.post('/api/money/hotel-payment', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const dryRun = b.dry_run !== false;
    const refused = [];
    const signed = signedInActor(req);
    const by = signed || String(b.entered_by || '').trim().toLowerCase();
    if (!signed && !SUPERVISORS.includes(by)) {
      refused.push(`"${b.entered_by || '(none)'}" is not one of the people who may record money. They are ${SUPERVISORS.join(', ')}, or anyone signed in.`);
    }
    const cls = String(b.settlement_class || '');
    if (!['on_account', 'salary'].includes(cls)) {
      refused.push('settlement_class must be on_account (charged to a room or a hotel) or salary (posted for a salary deduction)');
    }
    /* A real calendar day, not only its shape: 2026-02-30 matched the
       pattern and reached Postgres as a 500 (review of 2026-12-24). */
    const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))
      && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === String(v);
    const day = { test: isDay };
    /* AGAINST AN INVOICE (Stage 10): its bookings are the ones paid, so no dates
       are asked for (api/hotel_invoices.js payInvoice). */
    const invoiceId = b.invoice_id == null || b.invoice_id === '' ? null : /^\d{1,15}$/.test(String(b.invoice_id)) ? String(b.invoice_id) : NaN;
    if (Number.isNaN(invoiceId)) refused.push('That invoice is not one we know.');
    if (invoiceId && cls === 'salary') refused.push('An invoice is to a hotel, so its payment is not a salary deduction.');
    for (const k of invoiceId ? ['paid_on'] : ['covers_from', 'covers_to', 'paid_on']) if (!isDay(b[k])) refused.push(`${k} must be a real YYYY-MM-DD date`);
    /* Not even tomorrow: the receivables are as of today, so a payment dated
       tomorrow took the debt off today's balance and was on no list of money
       received (review of 2026-12-25). */
    if (isDay(b.paid_on) && b.paid_on > dubaiToday()) refused.push('The day it was paid is in the future. Record the payment on the day the money arrives.');
    if (!invoiceId && isDay(b.covers_to) && b.covers_to > dubaiToday()) refused.push('The last ride date is in the future. A ride that has not happened is not owed yet.');
    if (!invoiceId && day.test(String(b.covers_from || '')) && day.test(String(b.covers_to || '')) && b.covers_to < b.covers_from) {
      refused.push('The last ride date is before the first one.');
    }
    const amount = b.amount == null || b.amount === '' ? null : Number(b.amount);
    if (amount != null && !(Number.isFinite(amount) && amount > 0)) refused.push('amount must be a positive number, or left out to take the bookings’ own total');
    /* Saving names the amount the check showed, so the large-amount
       re-confirmation (api/access/middleware.js, cash_stepup_aed) can see
       what is being recorded — an omitted amount slipped past it. */
    if (!dryRun && amount == null) refused.push('saving needs the amount the check showed; run the check first');
    if (refused.length) return res.status(422).json({ ok: false, refused });
    const types = cls === 'on_account' ? ['room-charge', 'hotel-charge'] : ['posted-for-salary', 'salary'];
    const settle = async (tq, rows, total, [first, last], invoice = null) => {
      const [pay] = await tq(`INSERT INTO hotel_payment (settlement_class, covers_from, covers_to, paid_on, amount, bookings, reference, note, entered_by, entered_ip, invoice_id)
           VALUES ($1, $2::date, $3::date, $4::date, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [cls, first, last, b.paid_on, total, rows.length, b.reference ? String(b.reference).slice(0, 200) : null,
        b.note ? String(b.note).slice(0, 500) : null, by, req.ip || null, invoice]);
      await tq(`INSERT INTO hotel_payment_booking (platform, external_id, payment_id, amount)
           SELECT x.p, x.e, $1, x.a FROM unnest($2::text[], $3::text[], $4::numeric[]) AS x(p, e, a)`,
      [pay.id, rows.map((x) => x.platform), rows.map((x) => x.external_id), rows.map((x) => x.price)]);
      return { id: pay.id, total, bookings: rows.length };
    };
    const out = await tx(async (tq) => {
      /* One save at a time: two people settling overlapping dates would
         otherwise both pass NOT EXISTS and the second meet the primary key
         as a 500 (review of 2026-12-24). The lock is the transaction's. */
      await tq(`SELECT pg_advisory_xact_lock(hashtext('hotel_payment'))`);
      /* A closed month takes no more entries (api/period_lock.js). */
      const shut = await closedMonthRefusal(tq, [b.paid_on]);
      if (shut) return { refused: [shut] };
      if (invoiceId) return payInvoice(tq, { id: invoiceId, leave_out: b.leave_out, paid_on: b.paid_on, amount }, settle);
      const rows = await tq(`SELECT t.platform, t.external_id, round(t.price::numeric, 2)::float AS price
          FROM trip_ext t
         WHERE t.platform = 'hotel' AND t.is_booking AND t.has_fare
           AND t.local_day BETWEEN $1::date AND $2::date
           AND lower(coalesce(t.payment_type, '')) = ANY($3::text[])
           AND NOT EXISTS (SELECT 1 FROM hotel_payment_booking hb WHERE hb.platform = t.platform AND hb.external_id = t.external_id)`,
      [b.covers_from, b.covers_to, types]);
      if (!rows.length) return { refused: ['No unpaid booking of that kind falls in those dates, so there is nothing for this payment to settle.'] };
      const other = await otherPrice(tq, rows); if (other) return { refused: [other] };
      const total = r2(rows.reduce((a, x) => a + (Number(x.price) || 0), 0));
      if (amount != null && Math.abs(amount - total) >= 0.01) {
        return { refused: [`The unpaid bookings in those dates (${rows.length}) come to AED ${f2(total)}, and the payment says AED ${f2(amount)}. `
          + 'Narrow the dates to the invoice’s, or leave the amount empty to take the bookings’ own total.'], total, bookings: rows.length };
      }
      return settle(tq, rows, total, [b.covers_from, b.covers_to]);
    }, { rollback: dryRun });
    if (out.refused) return res.status(422).json({ ok: false, ...out });
    const what = cls === 'on_account' ? 'charged to a room or a hotel' : 'posted for a salary deduction';
    if (out.invoice) {
      return res.json({ ok: true, dry_run: dryRun, id: dryRun ? null : out.id, total: out.total, bookings: out.bookings, invoice: out.invoice,
        sentence: `${dryRun ? 'Would record' : 'Recorded'} a hotel payment of AED ${f2(out.total)} on ${onDay(b.paid_on)} for invoice ${out.invoice.no} to ${out.invoice.account}, ${cnt(out.bookings, 'booking')}`
          + `${b.reference ? `, reference ${String(b.reference).slice(0, 200)}` : ''}. ${out.invoice.left > 0 ? `AED ${f2(out.invoice.left)} is left on it, for ${cnt(out.invoice.left_bookings, 'booking')}.` : 'The invoice is paid in full.'}${out.invoice.note ? ` ${out.invoice.note}` : ''}` });
    }
    res.json({ ok: true, dry_run: dryRun, id: dryRun ? null : out.id, total: out.total, bookings: out.bookings,
      sentence: `${dryRun ? 'Would record' : 'Recorded'} a hotel payment of AED ${f2(out.total)} on ${onDay(b.paid_on)}, settling `
        + `${cnt(out.bookings, 'booking')} ${what} from ${onDay(b.covers_from)} to ${onDay(b.covers_to)}`
        + `${b.reference ? `, reference ${String(b.reference).slice(0, 200)}` : ''}. They leave Accounts Receivable and count as settled.` });
  }));

  /* GET /api/driver/money-statement?person=<id>&from&to — one person's. */
  app.get('/api/driver/money-statement', wrap(async (req, res) => {
    const p = range(req);
    const [from, to] = p;
    const today = dubaiToday();
    /* Addressed like every driver route: ?person=<id>, or ?id= an account
       or a person address (p412). An account nobody placed on a person is a
       real driver with no statement yet (200, with the reason); an id nothing
       has ever seen is refused (404), never answered with zeros. */
    const who = await personOf(q, req);
    if (who.bad) return res.status(400).json({ error: 'person must be a person id, or id an account or person address' });
    if (who.unknown) return res.status(404).json({ error: 'driver not found' });
    if (who.unplaced) {
      return res.json({ person_id: null, from, to, absent_reason: 'this account is not placed on a person yet, so it has no money statement: a statement is over every account a person holds' });
    }
    const pid = who.pid;
    const accts = await q(`SELECT platform, external_id FROM driver_platform_id WHERE driver_id = $1 AND detached_at IS NULL`, [pid]);
    if (!accts.length) {
      return res.json({ person_id: pid, from, to, absent_reason: 'no account is held by this person, so there is nothing to state' });
    }
    const keys = accts.map((a) => `${a.platform}|${a.external_id}`);
    const ids = accts.map((a) => a.external_id);
    const uberIds = accts.filter((a) => a.platform === 'uber').map((a) => a.external_id);
    const tripTo = to < today ? to : today;
    const [fareRows, uberFee, stAll, payRows, cashRows, hotelRows, commission, hand, wires, lines] = await Promise.all([
      q(`SELECT platform, fleet_id, to_char(local_day, 'YYYY-MM-DD') AS day,
                round(sum(price) FILTER (WHERE has_fare)::numeric, 2) AS fares
           FROM trip_norm WHERE local_day BETWEEN $1::date AND $2::date AND is_booking
            AND (platform || '|' || driver_ext_id) = ANY($3::text[]) GROUP BY 1, 2, 3`, [from, to, keys]),
      uberIds.length ? q(`SELECT t.fleet_id, to_char((t.requested_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
                sum(${UBER_FEE_SQL('t.')}) FILTER (WHERE ${HAS_FARE_SQL('t.')}) AS fee
           FROM trip t WHERE t.platform = 'uber' AND t.driver_ext_id = ANY($3::text[])
            AND t.requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
            AND t.requested_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai') GROUP BY 1, 2`, [from, to, uberIds]) : [],
      /* On the days the FLEET's statement covers, as the split reads them. */
      uberIds.length ? q(`SELECT s.fleet_id, to_char(s.day, 'YYYY-MM-DD') AS day, (a.day IS NOT NULL) AS covered, sum(s.tips) AS tips, sum(s.salik) AS salik
           FROM driver_statement_day s
           LEFT JOIN platform_account_day a ON a.platform = 'uber' AND a.basis = 'statement' AND a.fleet_id = s.fleet_id AND a.day = s.day
          WHERE s.platform = 'uber' AND s.source <> 'ledger' AND s.root_priced IS NOT FALSE AND NOT s.pseudo
            AND s.day BETWEEN $1::date AND $2::date AND s.driver_ext_id = ANY($3::text[]) GROUP BY 1, 2, 3`, [from, to, uberIds]) : [],
      uberIds.length ? q(`SELECT fleet_id, to_char(day, 'YYYY-MM-DD') AS day, sum(earnings) AS payout, count(*)::int AS n
           FROM driver_payout_day WHERE platform = 'uber' AND period_start = period_end
            AND day BETWEEN $1::date AND $2::date AND driver_ext_id = ANY($3::text[]) GROUP BY 1, 2`, [from, to, uberIds]) : [],
      q(`SELECT platform, fleet_id, to_char((requested_at AT TIME ZONE 'Asia/Dubai')::date, 'YYYY-MM-DD') AS day,
                sum(cash_amount) AS cash, count(*)::int AS trips
           FROM trip_cash WHERE (platform || '|' || driver_ext_id) = ANY($3::text[])
            AND requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
            AND requested_at <  (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dubai') GROUP BY 1, 2, 3`, [from, to, keys]),
      q(`SELECT lower(coalesce(t.payment_type, '')) AS pt, (hb.payment_id IS NOT NULL) AS paid,
                round(sum(t.price) FILTER (WHERE t.has_fare)::numeric, 2) AS fares
           FROM trip_ext t LEFT JOIN hotel_payment_booking hb ON hb.platform = t.platform AND hb.external_id = t.external_id
          WHERE t.local_day BETWEEN $1::date AND $2::date AND t.is_booking AND t.platform = 'hotel'
            AND t.driver_ext_id = ANY($3::text[]) GROUP BY 1, 2`, [from, to, accts.filter((a) => a.platform === 'hotel').map((a) => a.external_id)]),
      accts.some((a) => ['bolt', 'yango'].includes(a.platform)) ? readCommission(q, from, tripTo, ids) : { rows: [], kept: {} },
      q(`SELECT to_char(l.effective_on, 'YYYY-MM-DD') AS day, -sum(l.amount)::float AS amount FROM driver_ledger l
          WHERE l.person_id = $1 AND l.type_code = 'cash_deposit' AND ${STANDING('l')} AND l.effective_on BETWEEN $2::date AND $3::date GROUP BY 1`, [pid, from, to]),
      readWires(q, null),
      personLines({ from, to }),
    ]);
    const stRows = stAll.filter((x) => x.covered);
    const waiting = stAll.filter((x) => !x.covered && (Number(x.tips) || Number(x.salik)));
    const card = await cardNet(q, [pid], { from, to: [to, today].sort()[0], today, withDays: true })
      .then((n) => (n.absent ? { absent: n.absent } : n.noId.has(String(pid))
        ? { absent: 'no Emirates ID is known for this driver, so no card payment can be placed on them' }
        : { ...(n.by.get(String(pid)) || { on_cash: 0, on_pos: 0, days: [] }), card_to: n.card_to }))
      .catch((e) => ({ absent: `the card payments could not be read (${String(e.message || e).slice(0, 120)})` }));
    const his = await readCashHeld(q, { from, to, person: pid, card: card.absent ? card : { by: new Map([[String(pid), card]]) } });
    const held = his.people[0] || null;

    /* Everything keyed by (platform, fleet, day): a person can hold an
       account in each fleet, and Uber wires each fleet separately. */
    const K = (pl, f, d) => `${pl}|${f || ''}|${d}`;
    const fee = new Map(uberFee.map((x) => [K('uber', x.fleet_id, x.day), Number(x.fee) || 0]));
    const stBy = new Map(stRows.map((x) => [K('uber', x.fleet_id, x.day), x]));
    const payBy = new Map(payRows.map((x) => [K('uber', x.fleet_id, x.day), x]));
    const fares = new Map();
    for (const x of fareRows) fares.set(K(x.platform, x.fleet_id, x.day), (fares.get(K(x.platform, x.fleet_id, x.day)) || 0) + (Number(x.fares) || 0));
    const cash = new Map();
    const cashDayMap = new Map();
    for (const c of cashRows) {
      const k = K(c.platform, c.fleet_id, c.day);
      cash.set(k, (cash.get(k) || 0) + (Number(c.cash) || 0));
      const cd = cashDayMap.get(c.day) || { day: c.day, trips: 0, cash: 0 };
      cd.trips += c.trips; cd.cash += Number(c.cash) || 0;
      cashDayMap.set(c.day, cd);
    }
    const off = new Map();
    for (const c of commission.rows) {
      const k = K(c.platform, c.fleet_id, c.day);
      off.set(k, (off.get(k) || 0) + (Number(c.off) || 0));
    }
    const unm = { bolt: Boolean(commission.kept?.bolt && commission.kept.bolt.kept == null),
      yango: Boolean(commission.kept?.yango && commission.kept.yango.kept == null) };
    /* A day whose statement carries a tip or a toll counts even when the
       driver took no Uber trip on it: the tip of a late-night trip lands on the
       next day. It is in the fleet's Net Revenue and in this driver's row of
       it (api/net_split.js), and this statement left it out (review of
       2026-12-25: a tip of 7.77 and a toll of 4.00 on such a day were on the
       Drivers page and not here). */
    const tipDays = [...stBy].filter(([, x]) => Number(x.tips) || Number(x.salik)).map(([k]) => k);
    const keysOf = (pred) => new Set([...fares.keys(), ...cash.keys(), ...payBy.keys(), ...off.keys(), ...tipDays].filter(pred));
    const uberDays = [...keysOf((k) => k.startsWith('uber|'))].map((k) => {
      const [, f, day] = k.split('|');
      return { fleet: f || null, day, fares: fares.get(k) || 0, fee: fee.get(k) || 0, cash: cash.get(k) || 0,
        tips: Number(stBy.get(k)?.tips) || 0, salik: Number(stBy.get(k)?.salik) || 0,
        payout: Number(payBy.get(k)?.payout) || 0, payout_rows: payBy.get(k)?.n || 0 };
    });
    const others = [...keysOf((k) => !k.startsWith('uber|'))].map((k) => {
      const [pl, f, day] = k.split('|');
      return { platform: pl, fleet: f || null, day, fares: fares.get(k) || 0, off: off.get(k) || 0, cash: cash.get(k) || 0 };
    }).filter((o) => o.day >= from && o.day <= to);

    /* Tips and tolls of THIS person's Bolt and Yango accounts; a platform
       they hold no account on is not asked (false). */
    const idsOf = (pl) => { const xs = accts.filter((a) => a.platform === pl).map((a) => a.external_id); return xs.length ? xs : false; };
    const tipsTolls = await readTipsTolls(q, { from, to: tripTo, boltIds: idsOf('bolt'), yangoIds: idsOf('yango') });
    const out = assembleDriver({
      from, to, today, uberDays, others, tipsTolls, split: lines.get(String(pid)) || null,
      tipsWaiting: { days: waiting.length, amount: r2(sum(waiting, (x) => (Number(x.tips) || 0) + (Number(x.salik) || 0))) },
      commission: { bolt: { measured: !unm.bolt }, yango: { measured: !unm.yango } },
      hotel: hotelSplit(hotelRows), card,
      handins: { ever: his.handins_by ? 1 : 0, later: his.handins_ever && !his.handins_by ? his.to : null, amount: sum(hand, (h) => h.amount), byDay: new Map(hand.map((h) => [h.day, Number(h.amount) || 0])) },
      advances: { ever: his.advances_ever ? 1 : 0, amount: held?.in_dates.advanced || 0, byDay: new Map((held?.by_day || []).filter((d) => d.advanced).map((d) => [d.day, d.advanced])) },
      held,
      wireDays: wires.wireDays, cashDays: [...cashDayMap.values()],
    });
    /* Said beside the cash held, on every tab that prints it (api/cash_taken.js). */
    const taken = (await takenWaiting(q, { person: pid })).get(Number(pid)) || null;
    res.json({ person_id: pid, accounts: accts.map((a) => ({ platform: a.platform, ext_id: a.external_id })), ...out, taken });
  }));
}
