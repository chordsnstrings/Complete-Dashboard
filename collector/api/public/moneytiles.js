/* THE DRIVER MONEY TILES — Net earnings, Cash in hand, Bank collection, Fares.
   ─────────────────────────────────────────────────────────────────────────
   Moved out of ./ui.js on 2026-12-18 (FIX-STATUS LAZY10), verbatim. ui.js is
   on every page's first screen, which test/lazy_pages caps at 1.3 MB; with
   these tiles in it the first screen had grown to 1,303,461 bytes (it was
   already 1,300,122 on the base, over by 122 — a browser suite, so CI's
   no-browser shards never ran it). Only the driver page (driver.js), its Net
   earnings tile (actualearnings.js) and the phone's screens (m/screens.js)
   call them, so they load with those modules and no other page pays for
   them. The phone imports this file statically, so sw.js precaches it. */
import { sentence, countOf, money, pct, verdict } from './ui.js';
import { fmt } from './charts.js';

/* ── what a driver earned, and which record says so ───────────────────────
   Uber's trip export carries NO fare column — /api/revenue reports
   priced_bookings 0 and fare_coverage_pct 0 for it in every period — so a
   driver's `revenue` is null however much they made, and a tile that reads it
   shows a dash over a working month. The phone did exactly that: FARES — for a
   person with 48 bookings, AED 22,925 paid out and AED 27,761 of fares sitting
   in the same response it had already fetched.

   The desktop had solved this and the phone had not, which is the whole shape
   of that defect, so the choosing lives here now and both shells call it. Three
   answers in order of directness, and the third is a real dash: no fare on any
   trip AND no statement reporting one is genuinely unmeasured, and says so. */
/* A DRIVER'S MONEY, IN THREE FIGURES THAT ADD UP, AND ONE THAT DOES NOT.
   ──────────────────────────────────────────────────────────────────────────
   The operator settled what "money in" means: the day-and-week total across
   every platform — driver_day.money, the statement's net where a channel filed
   one and the fares on the bookings where it did not — and they called it the
   GROSS. They asked for the cash the driver already holds and the bank side
   beside it. The first attempt at those three did not add up, and finding out
   why is what these helpers are built on.

   WHAT THE FEEDS ACTUALLY REPORT, read from src/rollup.js and src/sources/uber.js
   rather than assumed:

     · cash is `-sum(amount) FILTER (category = 'cash_collected')`
       (src/rollup.js:816) and rollup's own comment says what it is:
       "cash_collected arrives NEGATIVE — it is money already in the driver's
       hand." That is exactly the operator's cash on hand, and it is real.

     · there is NO reported bank line. Uber's payouts subtree, fetched whole by
       the GraphQL collector, has exactly one child for this fleet: measured on
       production for 2026-08-01..09-07, `payouts` totals −1,731.19 and
       `cash_collected` totals −1,731.19. driver_statement_day HAS a `bank`
       column, but its only writer is the operator's manual workbook import
       (api/server.js:3338, source='ledger'), and every money read filters
       source='ledger' out on purpose. So the bank side is the REMAINDER, not a
       receipt, and the card has to say so.

     · gross minus fees is NOT net, and rollup says so in writing at :836:
       "The tree carries taxes, surcharges and promotions this fold
       deliberately does not name." Measured here: gross 3,587.64 − fees 896.94
       = 2,690.70 against a net of 2,742.50, 51.80 apart. Neither column is
       wrong; they are different lines of the same statement.

     · driver_payout_day.earnings — which the Money in tile used to show — IS
       a bank figure: for Uber it is netOutstanding, the amount Uber says it
       wires (src/sources/uber.js:1430), so api/public/revenue.js:194's "Paid
       into the bank" is right about it. What it is not is a figure over the
       window a reader picked: sql/schema_v23.sql:59 divides each period's
       earnings across that period's days, so a window that does not line up
       with the reporting periods holds slices of several. Measured for this
       driver over 2026-09-01..09-07: 3,021.96 against a money-in-less-cash of
       2,781.41. Leading a tile called "Money in" with it is what made this
       area confusing; naming it beside the remainder is what fixes it.

   SO THE ONE EXACT IDENTITY IS:

       money in  =  cash the driver kept  +  what the platforms settle by transfer

   with the second term defined as the first subtracted from the total, which
   is why it can be drawn without lying. Measured across the top 40 drivers of
   2026-09-01..09-07: all 40 have both a gross and a cash figure, cash is never
   negative and never exceeds gross, and it is 17.4% of the money (median 17.1%
   per driver, 5.2% to 28.7%). That 17% is the same cash share
   api/income_sql.js:135 predicted in a comment, and it is the whole of the
   20% gap this page used to show between its own two money figures.

   AND THE ONE THAT DOES NOT ADD UP is the fares tile, which is why it read as
   confusing: `revenue` is sum(trip.price) over every channel — 4,359.11 for
   the week against a money in of 3,245.50 — and most of it is the SAME money,
   priced before the platform's commission. Only the part no statement covered
   is money in. The tile says that now instead of inviting the subtraction.

   Both shells call these, so neither can drift (api/public/driver.js,
   api/public/m/screens.js); the Earnings tab's Actual earnings tile reads
   the same parts (api/public/actualearnings.js). */
export const moneyParts = (k) => {
  /* `!= null` before Number(), because Number(null) is 0 and 0 is finite —
     the trap that already put "the day-by-day record holds AED 0" one edit
     away from production. */
  const n = (v) => (v == null ? NaN : Number(v));
  const gross = n(k && k.day_money);
  const cash = n(k && k.day_cash);
  const net = n(k && k.day_stmt_net);
  const periodDays = n(k && k.day_money_period_days);
  const windowDays = n(k && k.window_days);
  const r2 = (v) => Math.round(v * 100) / 100;
  return {
    gross,
    cash,
    net,
    /* The part of the gross that came from prices on the bookings rather than
       from a statement. Derived, because driver_day stores the total and the
       statement half and not this one — and derived rather than read from
       `fares`, which is sum(trip.price) over EVERY channel including the ones
       that filed a statement, and so is not the remainder at all. */
    priced: Number.isFinite(gross) && Number.isFinite(net) ? r2(gross - net) : NaN,
    bank: Number.isFinite(gross) && Number.isFinite(cash) ? r2(gross - cash) : NaN,
    periodDays,
    windowDays,
    /* The statement and the cash inside it are filed weekly and shared evenly
       across the week's days (src/rollup.js spreads them the same way it
       spreads a payout). Measured on production over three drivers for
       2026-09-01..09-07: seven daily cash values with one or two distinct
       amounts among them, which is the signature.

       TWO different qualifications, because a window shorter than the filing
       period is not the only way to get an apportioned figure.

       `shared` — the window is finer than the period, so the figure is
       plainly a slice of one: a single day against a weekly statement.

       `spread` — the window is long enough but NOT ALIGNED to the filing
       weeks, so both ends are apportioned even though the middle is exact.
       This one was nearly missed. The window the operator has been reading,
       2026-09-01..09-07, is seven days against a seven-day statement, so the
       first clause stays silent — but Uber files Monday to Sunday and that
       week is 08-31..09-06. Measured: the cash over the ALIGNED week is AED
       529.05, which equals that week's cash_collected component to the fils,
       while the same seven days offset by one come to AED 464.09. Both are
       right about what they measure and only one of them is a week's cash.

       Alignment cannot be detected from what the endpoint returns — driver_day
       stores the grain but not the period bounds — so the honest move is to
       qualify whenever the grain is coarser than a day at all, and let the
       first clause take over when it is plainly a slice. */
    shared: Number.isFinite(periodDays) && Number.isFinite(windowDays)
      && periodDays > windowDays,
    spread: Number.isFinite(periodDays) && periodDays > 1,
  };
};

/* THE SLICE CLAUSE GOES ON EVERY CARD; THE ALIGNMENT ONE GOES ON THE FIRST.
   ─────────────────────────────────────────────────────────────────────────
   The two qualifications are not the same weight. `shared` changes what the
   number in front of you IS — a seventh of a week rather than a day — so each
   card owes it separately, whichever one the reader is looking at. `spread` is
   a property of the statement basis all three share, and printing the same
   thirty words under three cards in a row is how a caption stops being read.
   It is stated once, on the card the group leads with. */
export const grainClause = (p, what, { alignment = false } = {}) => (p.shared
  ? ` — a ${fmt(p.periodDays)}-day statement shared evenly across its days, `
    + `not ${what} ${p.windowDays === 1 ? 'on this one' : 'over these ' + fmt(p.windowDays)}`
  : alignment && p.spread
    ? ` — filed every ${fmt(p.periodDays)} days and shared evenly across them, so this is exact `
      + 'over a whole filing week and apportioned at either end of a window that does not line '
      + 'up with one'
    : '');

export function moneyInTile(k, { label = 'Net earnings' } = {}) {
  const p = moneyParts(k);
  if (!Number.isFinite(p.gross)) {
    return { label, value: '—',
      sub: 'no platform statement and no priced booking covers this window' };
  }
  /* The two halves it is made of, named — a reader who sees one number wants
     to know which feed answered. Only the halves that exist are printed: a
     driver whose every channel filed a statement has no priced part, and
     "AED 0 priced on the bookings" would be a measurement of nothing. */
  /* NOT "gross", however the operator says it, because the two halves sit on
     opposite sides of the commission and a single word for both would be
     false about one of them. The statement half is Uber's net — measured over
     the aligned week 2026-08-31..09-06, the Uber term is AED 3,139.11, which
     is a gross of 4,185.56 less its fees — while the priced half is what the
     rider was charged on channels that file no statement, before any
     commission of theirs. So each half carries which side of the commission
     it is on, and the tile never claims a single one for the total. */
  const parts = [
    Number.isFinite(p.net) && p.net
      ? `${money(p.net)} from the platform statements, after their commission` : null,
    /* An Uber trip no statement covers counts at its fare LESS Uber's own fee
       on it, from Uber's payments report (FIX-STATUS UNS, src/rollup.js), so
       "before any commission" is said of the other channels only. */
    Number.isFinite(p.priced) && p.priced > 0
      ? `${money(p.priced)} priced on the bookings themselves \u2014 an Uber trip after Uber\u2019s own fee on it, any other channel before any commission` : null,
  ].filter(Boolean);
  /* HOW MUCH OF THE WORK THIS FIGURE ACTUALLY COVERS, which the tile did not
     say and which can be most of it.
     ────────────────────────────────────────────────────────────────────────
     Measured on production 2026-09-10, one driver, one day: 17 bookings, and
     the tile read AED 183. Of those bookings NINE were Uber and carried no
     fare at all — 109 of his 131 km, 83% of the driving — because Uber files
     fares in a weekly payments report that had not landed. AED 94 of the
     remaining 138 was a single Bolt trip. At that driver's own measured Uber
     rate over the previous thirty days (3.97 AED/km across 134 priced trips)
     the missing nine were worth roughly AED 433, so the day was nearer 570
     than 183 and the tile was showing about a quarter of it.

     The sub-line named the halves honestly and still left the reader with a
     bold number that reads as the answer. A figure that covers eight of
     seventeen bookings is a FLOOR, and the house rule is that a figure which
     cannot be measured says so rather than presenting the measurable part as
     the whole. So the count comes first — it is the thing that decides how to
     read everything after it — and the word "at least" goes on the value.

     Only when bookings are genuinely missing a fare: a driver whose channels
     all filed statements has no unpriced remainder, and saying "17 of 17
     priced" on every other tile would be noise. */
  /* WHICH BOOKINGS MAKE IT A FLOOR (the operator, 2026-11-16: "fix the Money
     in 'at least' bug"). This was `trips - priced_trips`, and that counted
     two kinds of booking whose money is not missing: a ride nobody took,
     which has no fare and never will, and an Uber booking on a day Uber's
     statement covers — no fare on the trip row because Uber's export has no
     fare column, its money already INSIDE the statement's net. Measured on
     production for October: 30 unpriced of 502, 43 never completed, the
     statement on 31 of 31 days, nothing actually missing — and the tile said
     "at least … a floor rather than the total", a reason that was not true.

     /api/driver/kpis now counts the bookings whose money genuinely is not in
     this figure (`unpriced_unstated`: completed, no fare, and — for Uber — on
     a day no statement reaches), and says how many of them wait on Uber's
     weekly report. The case this floor was written for, nine Uber bookings
     before the week's report landed, is exactly that count. A response from
     before the field existed falls back to dark_bookings, the bookings on a
     channel that reports no money for them, which is a floor by construction
     and never a false one. */
  const unstated = k && k.unpriced_unstated != null ? Number(k.unpriced_unstated) : NaN;
  const unpriced = Number.isFinite(unstated) ? unstated : (Number(k && k.dark_bookings) || 0);
  const waitUber = Number.isFinite(unstated) ? Math.min(unpriced, Number(k && k.unpriced_unstated_uber) || 0) : 0;
  const elsewhere = unpriced - waitUber;
  const floorClause = unpriced
    ? `${countOf(unpriced, 'completed booking')} here ${unpriced === 1 ? 'carries' : 'carry'} no fare `
      + 'that any statement or booking reports, so this is a floor rather than the total — '
      + [waitUber ? `${fmt(waitUber)} on Uber, whose weekly payments report has not reached ${waitUber === 1 ? 'its day' : 'their days'} yet` : null,
        elsewhere ? `${fmt(elsewhere)} on a channel that sent no fare for ${elsewhere === 1 ? 'it' : 'them'}` : null]
        .filter(Boolean).join(', ')
      + '. '
    : '';
  /* A NOUGHT THE PLATFORMS PUBLISHED, SAID AS ONE.
     ─────────────────────────────────────────────────────────────────────────
     MEASURED on production for e3cd308b2b5f48e19877b924b48bbb9d over
     2026-09-01..09-16: day_money 0, day_money_days 13, day_stmt_net 0,
     day_money_period_days 7, window_days 16. So this tile rendered a bold
     AED 0 beside four money tiles correctly reading an em dash, on the tab the
     page opens on, directly under a banner saying no trip of this driver's
     falls in the window.

     The FIGURE is right and stays a number: day_money is null when nothing
     reached these dates — the branch above catches that — so a zero here means
     rows existed and summed to nought, which is Uber having filed statements
     for 13 of these 16 days with every line reading 0.00. By the house rule
     that is a report about the window and must not become an absence.

     The REASON beside it was the fault. Both halves of `parts` test their
     value for truth, so a net of nought and a priced remainder of nought both
     dropped out and the tile fell through to "what the platforms report this
     driver earned, across every channel" — a description of the tile, not a
     statement about these dates. A reader met a bold nought under a generic
     line and had no way to tell a fleet that earned nothing from a fleet
     nobody measured. The count of days the figure was taken over is the thing
     that separates them, and the endpoint has always returned it. */
  if (p.gross === 0) {
    const days = Number(k && k.day_money_days);
    const win = Number(k && k.window_days);
    return { label, value: money(0), long: true,
      sub: (Number.isFinite(days) && days > 0
        ? `every one of the ${fmt(days)} day${days === 1 ? '' : 's'} in this window that a platform `
          + 'statement or a priced booking reached reports nought'
          + (Number.isFinite(win) && win > days
            ? `, and the other ${fmt(win - days)} of the window's ${fmt(win)} were not reached at all`
            : '')
        : 'what reached these dates reports nought')
        + '. That is a figure the platforms published about this window — not one nobody took, and '
        + 'not a driver whose earnings are missing'
        + grainClause(p, 'what was earned', { alignment: true }) };
  }
  return { label, value: (unpriced ? 'at least ' : '') + money(p.gross), long: true,
    sub: floorClause
      + (parts.join(' · ')
      || 'what the platforms report this driver earned, across every channel')
      + grainClause(p, 'what was earned', { alignment: true }) };
}

export function cashOnHandTile(k) {
  const p = moneyParts(k);
  /* THE TRIP FEED KNOWS WHO HANDLED CASH EVEN WHERE NO STATEMENT SAYS HOW
     MUCH, and the difference between those two facts is the difference between
     an honest dash and a false one. Measured over 2026-09-01..09-07: 62 of 112
     people took cash on a channel that publishes no cash figure, worth at
     least AED 5,001, and 14 of them would have been shown a dash reading "no
     channel this driver works reports the cash a rider paid in hand" while the
     trip feed marked the very bookings they were paid for. */
  const cashN = Number(k && k.cash_bookings);
  const cashSeen = Number.isFinite(cashN) && cashN > 0;
  const cashVal = k && k.cash_booking_value != null ? Number(k.cash_booking_value) : NaN;
  if (!Number.isFinite(p.cash)) {
    /* Three different absences, and they are three different sentences. */
    if (!Number.isFinite(p.gross)) {
      return { label: 'Cash on hand', value: '—',
        sub: 'no platform statement and no priced booking covers this window' };
    }
    return { label: 'Cash on hand', value: '—',
      sub: cashSeen
        ? `${countOf(cashN, 'booking')} here ${cashN === 1 ? 'was' : 'were'} paid in cash`
          + (Number.isFinite(cashVal) && cashVal > 0
            ? `, ${money(cashVal)} of them priced` : '')
          + ' — but no channel this driver works files a cash figure, so how much '
          + 'they hold is not reported'
        : 'no booking here was paid in cash, and no channel this driver works '
          + 'files a cash figure either way' };
  }
  const share = Number.isFinite(p.gross) && p.gross > 0
    ? ` — ${pct((p.cash / p.gross) * 100, 1)} of net earnings` : '';
  /* Cash is a line ON A STATEMENT. Where part of the money came from prices on
     the bookings instead, no feed says whether the rider paid that in cash, and
     a card that stays silent about it is quietly claiming they did not. */
  /* AND THE PART IT CANNOT SEE. Uber files a cash line; Bolt, the hotel channel
     and Yango's trips never do — so where a driver's money also came from
     those, this figure is a floor and not a total. Said with the trip feed's
     own count where there is one, because "nothing reports the cash on AED 503"
     is weaker than "and 21 bookings elsewhere were paid in cash". */
  const blind = Number.isFinite(p.priced) && p.priced > 0
    ? `; the ${money(p.priced)} priced from the bookings files no cash figure`
      + (cashSeen ? `, though ${countOf(cashN, 'booking')} here ${cashN === 1 ? 'was' : 'were'} paid in cash` : '')
    : '';
  /* A SECOND CASH FIGURE EXISTS AND THIS CARD DOES NOT SHOW IT. day_cash is
     the statement's line and the statement is Uber's alone; Yango files its
     cash on the PAYOUT surface instead, as cash_earnings — AED 24.00 for this
     driver's week against the statement's 464.09. They are disjoint records of
     different channels and summing them would be a fifth number nobody can
     check, so the card names it rather than absorbing it. */
  const other = k && k.cash_earnings != null ? Number(k.cash_earnings) : NaN;
  const alsoCash = Number.isFinite(other) && other > 0
    ? `; a further ${money(other)} of cash is reported on the payout surface rather than a statement`
    : '';
  return { label: 'Cash on hand', value: money(p.cash), long: true,
    sub: `already in the driver's hand, out of what the platform owed them${share}${blind}${alsoCash}`
      + grainClause(p, 'what was collected') };
}

export function bankDepositTile(k) {
  const p = moneyParts(k);
  if (!Number.isFinite(p.bank)) {
    return { label: 'Bank deposit', value: '—',
      sub: Number.isFinite(p.gross)
        ? 'no channel reports the cash taken, so what is left to transfer cannot be worked out'
        : 'no platform statement and no priced booking covers this window' };
  }
  /* THE REMAINDER, AND IT SAYS SO. No feed this fleet reads reports a bank
     transfer per driver: Uber's payouts subtree carries cash_collected and
     nothing else, and driver_statement_day.bank is NULL on every one of the
     212 statement days and 234 statement drivers held over 2025-01-01..
     2026-09-08 — its only writer is the operator's own workbook import, which
     every money read excludes. Printing this as "paid" would be the exact
     defect the Money in tile carried for a year under a field called
     accounted_payouts.

     "Deposit" IS a new word in this product, deliberately. A sweep of
     api/public found four existing names for banked money — "Paid into the
     bank", "Bank payout", "Paid", "Platform payouts" — and every one of them
     labels driver_payout_day, which is the platform's reported earnings for a
     period divided across its days and NOT a transfer. Reusing one of those
     names here would hand this figure a meaning it does not have, and would
     make two different quantities share a label, which is the defect this
     whole area has been about. It is the operator's own word, and it is the
     only one in the product that means exactly this. */
  /* AND THE MEASURED FIGURE BESIDE IT, because one exists and this is not it.
     ─────────────────────────────────────────────────────────────────────────
     driver_payout_day.earnings is Uber's netOutstanding — read at
     src/sources/uber.js:1430 and described by Uber as the amount wired to the
     bank — so it IS a bank figure, not the "reported earnings" this comment
     first called it. It is still not this card's value, for two reasons that
     are both measurements rather than opinions:

       · it covers its OWN reporting periods, which do not line up with the
         window a reader picks. Measured for this driver, week 09-01..09-07:
         payout 3,021.96 against a remainder of 2,781.41, 240.55 apart;
       · the identity sql/schema_v25.sql states — payout = net − cash + tips
         + tolls — does not close even over a whole aligned week. Measured
         08-31..09-06: 3,139.11 − 529.05 + 13.00 + 8.40 = 2,631.46 against a
         measured payout of 2,806.65, 175.19 apart (6.2%).

     So the value is the remainder, which closes with the two cards beside it
     by construction, and the payout is NAMED rather than silently disagreed
     with. A reader who wants the platform's own transfer figure can see it and
     see why it differs; a reader who wants the three cards to add up can add
     them. Hiding either would be picking one of two true things. */
  /* accounted_payouts, NOT day_payout — and this is the correction that matters
     most on this page. driver_day.payout sums the per-day allocations of every
     payout row landing on any of the person's accounts, and it over-counts:
     measured across the fleet it is wrong for 2 of 91 people in the week and 5
     of 94 in August, and THE DRIVER THIS CAME IN ABOUT IS THE SINGLE WORST
     CASE IN BOTH — 3,021.96 against 2,635.62, +386.34 (14.7%), and +1,524.44
     (13.3%) in August. fleetIncome's accounted_payouts resolves the same rows
     one basis per channel and does not.

     Guarded on > 0 as well as on presence: three driver-weeks and two
     driver-months report a payout of exactly 0 rather than null, and "the
     payout report for this window says AED 0" beside a driver who earned
     thousands is an absence rendered as a figure. */
  /* reported_payouts, not accounted_payouts. api/income_sql.js now prefers a
     channel's statement net, so Uber leaves the payout-basis set entirely and
     accounted_payouts goes null for 86% of this fleet's money — a bank
     disclosure that vanishes exactly where there is most to disclose.
     reported_payouts sums the payout on EVERY row that has one, whatever basis
     that row was counted on, which is what "what reached the bank" has always
     meant. Falls back so an older response still says something. */
  const paidRaw = k && k.reported_payouts != null ? k.reported_payouts : k && k.accounted_payouts;
  const paid = paidRaw != null ? Number(paidRaw) : NaN;
  const alsoPaid = Number.isFinite(paid) && paid > 0 && Math.abs(paid - p.bank) >= 1
    ? ` The payout report for this window says ${money(paid)}, over its own reporting periods.`
    : '';
  return { label: 'Bank deposit', value: money(p.bank), long: true,
    sub: `${money(p.gross)} less the ${money(p.cash)} taken in cash — what the platforms `
      + `settle by transfer.${alsoPaid} No feed reports the transfer itself, so this is the `
      + 'remainder rather than a receipt' + grainClause(p, 'what was transferred') };
}

export function faresTile(k) {
  /* WHAT THE TRIP FEED PRICED, AND ITS RELATION TO THE MONEY BESIDE IT.
     ─────────────────────────────────────────────────────────────────────────
     This tile had three branches and three separate repairs, all of them about
     a caption describing a different measurement from the value above it. The
     operator's verdict on the result was that the fares calculation is
     confusing, and they were right for a reason none of those repairs touched:
     the tile shows AED 4,359 beside a Money in of AED 3,245 and says nothing
     that stops a reader adding them. Most of that 4,359 IS the 3,245, priced
     before the platform took its commission.

     Measured for the week 2026-09-01..09-07 on the driver this came in about:
     revenue 4,359.11 over 86 priced bookings; money in 3,245.50, of which
     2,742.50 is statement net and 503.00 is priced from bookings no statement
     covered. So 503.00 of the fares is money in and the rest is the same money
     seen from the trip side.

     The tile says that. It no longer says "not added to Money in, which counts
     each channel once and takes its payout where it has one" — a sentence
     about a basis rule that stopped being what Money in does. */
  const priced = k && k.revenue != null ? Number(k.revenue) : NaN;
  const p = moneyParts(k);
  /* THE PRE-COMMISSION CLAIM IS ONLY TRUE WHERE THE TWO FIGURES ARE ON THE
     SAME FOOTING, and on a short window they are not.
     ─────────────────────────────────────────────────────────────────────────
     "The rest is the same money, before the platform took its commission" says
     the fares are the larger, earlier version of Money in. That holds over a
     whole filing week. It is FALSE on a single day, because Money in's
     statement half is a weekly figure divided by seven — flat across the week,
     including the quiet days — while the fares are that day's actual rides.
     Measured on production for 2026-09-06: fares 415.23 against a Money in of
     448.44, the fares SMALLER than the figure they are supposed to precede, on
     36 of the 83 drivers who could show both. A caption that cannot be true of
     the numbers printed beside it is the defect this tile has already been
     fixed for three times.

     So the clause is gated on the same `shared` flag the money cards use, and
     where the two are not comparable the tile says why instead of asserting a
     relationship the arithmetic contradicts. */
  const bigger = !Number.isFinite(p.gross) || !Number.isFinite(priced) || priced >= p.gross;
  const alsoIn = p.shared
    ? ` — Net earnings beside it is a weekly statement shared across its days, so on a window `
      + 'this short the two do not line up'
    : !bigger
      ? ' — the same rides as Net earnings, measured on the trip feed instead of the statement'
      /* "of it" was true while the part no statement covered was taken at its
         fares. Since FIX-STATUS UNS an Uber trip there counts at its fare less
         Uber's own fee, so the figure is what Net earnings holds for those
         fares, not a slice of them, and the sentence says which. */
      : Number.isFinite(p.priced) && p.priced > 0
        ? ` — ${money(p.priced)} of Net earnings is money no statement covered, from these fares `
          + '(an Uber trip\u2019s less Uber\u2019s fee on it); '
          + 'the rest is the same money, before the platform took its commission'
        : ' — the same money as Net earnings, before the platform took its commission';
  if (Number.isFinite(priced) && priced > 0) {
    const on = (k.priced_trips != null && k.trips != null
      && Number(k.priced_trips) !== Number(k.trips))
      ? `priced on ${fmt(k.priced_trips)} of ${countOf(k.trips, 'booking')}`
      : 'priced on every booking here';
    return { label: 'Fares', value: money(priced), long: true, sub: on + alsoIn };
  }
  /* Uber's trip export carries no fare column, so `revenue` is null for most of
     this fleet however much they billed — and the statement's own fare line is
     the figure that exists instead. Kept, because the alternative was a dash
     over six figures of billing. */
  if (k && k.statement_fares) {
    return { label: 'Fares', value: money(k.statement_fares), long: true,
      sub: `the platform's own fare line, over ${countOf(k.statement_fare_periods, 'weekly statement')}`
        + ' — the gross the riders were charged, before the commission that '
        + 'makes it the Net earnings beside it' };
  }
  return { label: 'Fares', value: '—',
    sub: 'no trip carries a fare and no statement reports a fare line' };
}
