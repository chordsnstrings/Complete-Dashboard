/* THE EARNINGS TAB'S AT A GLANCE, AS ONE STATEMENT THAT ADDS UP (FIX-STATUS WTM1b).
   ─────────────────────────────────────────────────────────────────────────
   THE DEFECT. The tab's nine tiles were nine figures from four records that
   did not add up to one another, and the reader was left to do the sums:
   Gross revenue (the fares on priced bookings), Bank collection (the payout
   report, plus the card machine), Net earnings (driver_day.money), Cash trips
   (including POS), POS payments and Cash in hand. Net earnings took a
   commission off only where the platform FILED a statement, so on a day
   without a Bolt or Yango statement those trips counted at their prices,
   before the commission — and the Money tab, which since WTM1 states Earned
   after EVERY platform's fee, then read a different "earned" for the same
   person over the same dates. Two answers to one question, one tab apart.

   THE OPERATOR'S DECISION D6 (docs/WHERE-THE-MONEY-PLAN.md): Earned takes
   every platform's fee off. So the money rows here are not a second reading:
   they are /api/driver/money-statement (api/where_money_routes.js
   assembleDriver), the very answer the Money tab draws, laid out as

       Riders paid − platform fees + tips, tolls and adjustments = Earned
       paid to the bank by platforms + cash collected by the driver
         + not paid yet by platforms (+ the hotel's lines, + unexplained) = Earned

   and the second line is printed as a check, with its figures, so a reader
   can see it close instead of being told that it does.

   WHERE A FIGURE IS NOT MEASURED, IT SAYS WHY — and the statement has three
   shapes that LOOK like a figure and are not one, each of which this module
   refuses to print as AED 0.00:

     1. no person. A statement is over every account a person holds; an
        account nobody has placed on one has none. The route says so (200,
        with the reason); the tab does not even ask, and says the same.
     2. no line. by_platform empty: nothing in the window carried a fare, a
        cash amount or a payout. assembleDriver then answers earned 0 — the
        sum of an empty list — and a driver who did not work would read
        "Earned AED 0.00". That is the empty-window defect
        (test/driver_empty_window_page.test.mjs) in a new tile, so it is
        absent, with the wider fact when there is one.
     3. lines that are all nought. assembleDriver pushes an Uber line for
        any Uber day it holds a key for, and a booking with no fare is such
        a key (fareRows groups it with fares NULL, read as 0). So a driver
        whose Uber bookings carry no fare got a line of noughts. Where the
        platforms PUBLISHED a nought (driver_day.money is 0, as Uber files
        0.00 statements for a quiet week) the nought stands, said as
        published; otherwise it is absent.

   And one more that is a figure for some lines and not for others: riders
   paid is built from the fares on the bookings, so where not one of the
   person's bookings reports a fare (an Uber window no payments report has
   reached), riders paid, the fees on it, Earned and what is still owed are
   not measured — even though the tips, the bank transfers and the cash are.

   Pure: tile objects and one HTML line in, nothing fetched, nothing drawn,
   so the arithmetic and every absent reason are held by a node test
   (test/earn_glance.test.mjs) and the page (api/public/driver.js
   tabEarnings) only lays the rows out. */
import { money, countOf, esc, dateStr, UBER_FARE_WHY } from './ui.js';
import { fmt } from './charts.js';
import { T } from './terms.js';

const PL = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
const N = (v) => (v == null || v === '' ? null : Number(v));
const sum = (xs) => xs.reduce((a, x) => a + (Number(x) || 0), 0);
const r2 = (v) => Math.round(v * 100) / 100;
const nonZero = (v) => v != null && Math.abs(Number(v)) >= 0.005;
const short = (iso) => dateStr(`${iso}T12:00:00`).replace(/,? \d{4}$/, '');
const NOT_PLACED = 'this account is not placed on a person yet, so it has no money statement: '
  + 'a statement is over every account a person holds';

/* The fare line the platform's own weekly statement files
   (driver_earnings_component 'fare', /api/driver/kpis statement_fares): the
   gross the riders were charged, which the money statement — built booking
   by booking — cannot place on a day. */
const statementFares = (k) => (N(k?.statement_fares) != null
  ? `the platform\u2019s own statement reports ${money(k.statement_fares)} of fares over ${countOf(k.statement_fare_periods || 1, 'period')}`
  : '');

/** Which of the shapes above the statement answer is in, with the reasons. */
export function statementState(S, prof, { k = {}, worked = false, bookingsN = 0, lastWorked = null } = {}) {
  if (prof?.person_id == null) {
    return { ok: false, why: NOT_PLACED, short: 'no money statement: this account is not placed on a person yet' };
  }
  /* A role that may not read the statement is told so in the server's own
     words (access.js WithheldError) — "could not be read" would blame the
     network for a decision. */
  if (S?._err && (S._err.name === 'WithheldError' || S._err.withheld)) {
    const m = String(S._err.message || '').trim();
    return { ok: false, why: m && !/^not shown to your role\.?$/i.test(m) ? `the money statement is not shown to your role: ${m}`
      : 'the money statement is not shown to your role', short: 'not shown to your role' };
  }
  if (!S || S._err) {
    const m = String(S?._err?.message || 'no answer').slice(0, 160);
    return { ok: false, why: `the money statement could not be read (${m}), so nothing on it can be shown`,
      short: 'the money statement could not be read' };
  }
  if (S.absent_reason) return { ok: false, why: S.absent_reason, short: 'no money statement for this person' };
  const rows = S.by_platform || [];
  const carries = rows.some((r) => [r.riders_paid, r.fee, r.adjustments, r.cash, r.bank, r.owed].some(nonZero));
  const published = rows.length > 0 && !carries && k.day_money != null && Number(k.day_money) === 0;
  if (carries || published) return { ok: true, published, rows };
  const last = lastWorked ? ` \u2014 this person\u2019s last trip was ${dateStr(lastWorked)}` : '';
  return worked
    ? { ok: false,
      why: `not one of their ${countOf(bookingsN, 'booking')} in this window carries an amount \u2014 no fare, `
        + 'no cash figure, no payout \u2014 so what they earned is not measured',
      short: 'nothing in this window carries an amount, so it is not measured' }
    : { ok: false,
      why: `no booking of any kind in this window and no payout covering it, so there are no earnings to measure${last}`,
      short: `no booking of any kind in this window, so nothing was measured${last}` };
}

/** Whether the statement puts any money figure on the tab (for the tab's
 *  "none of it carries a money figure" banner, which must count every
 *  figure the tab prints). */
export const statementCarriesMoney = (S, prof, ctx) => statementState(S, prof, ctx).ok;

/* The three rows' money tiles, and the check line. `ctx`: k (/api/driver/kpis),
   worked, bookingsN, labelledTrips (bookings whose payment method is
   recorded), cashLabels (the cash-like payment labels from /api/driver/mix,
   {label, n}), lastWorked, moneyHref (the driver's Money tab). */
export function earnGlance(S, prof, ctx = {}) {
  const { k = {}, worked = false, bookingsN = 0, labelledTrips = 0, moneyHref = null } = ctx;
  const st = statementState(S, prof, ctx);
  const link = { label: 'Where it is now', value: 'Money tab \u2192', to: moneyHref, who: false, key: 'earn-where-now',
    sub: 'in the bank, with the office, still with the driver or still owed \u2014 and every entry that made it so' };
  if (!st.ok) {
    const na = (label, key, why = st.short) => ({ label, key, value: '\u2014', sub: why });
    /* The fare line a platform's own statement files is a fact this tab has
       printed since 2026-09 (test/driver_fares.test.mjs): an absent Riders
       paid keeps it, beside the reason it is not the figure. */
    return {
      state: st,
      earned: [na(T.GROSS_REVENUE, 'earn-riders', statementFares(k) ? `${st.short} \u2014 ${statementFares(k)}` : st.short), na(T.PLATFORM_COMMISSION, 'earn-fees'),
        na(T.TIPS, 'earn-tips'), na(T.TOLLS, 'earn-tolls'), { ...na(T.NET_REVENUE, 'earn-earned', st.why), hero: true }],
      reached: [na('Paid to the bank by platforms', 'earn-bank'), na('Cash collected by the driver', 'earn-cash'),
        na('Not paid yet by platforms', 'earn-owed'), link],
      check: null,
    };
  }
  const rows = st.rows;
  const P = S.places || {};
  /* REV WITHHELD (api/access/shape.js): a role without revenue gets
     by_platform[].riders_paid and .fee as null, the class named in
     _withheld. Summed, those nulls are a nought, and "Platform fees: what
     Uber kept is not measured" would be a reason that is not the true one. */
  const revHeld = !!(S._withheld && Object.prototype.hasOwnProperty.call(S._withheld, 'REV'));
  const each = (f, sign = '') => rows.filter((r) => nonZero(f(r))).map((r) => `${PL[r.platform] || r.platform} ${sign}${money(f(r))}`).join(' \u00b7 ');
  const riders = r2(sum(rows.map((r) => r.riders_paid)));
  const feeNull = rows.find((r) => r.fee == null);
  const fees = feeNull ? null : r2(sum(rows.map((r) => r.fee)));
  /* TIPS AND TOLLS, EACH ITS OWN FIGURE (the operator, 2026-12-24: "how
     come there's no tips or tolls? and each should be separated"). Every
     platform line carries both, or null with the true reason — the hotel's
     trip report has no such field; a Bolt trip outside Bolt's order feed has
     none to read — so a nought here is a measured nought, and a platform not
     read is named, never summed in as zero. */
  const partTile = (f, label, key, what) => {
    const read = rows.filter((r) => r[f] != null);
    const notRead = rows.filter((r) => r[f] === null);
    const atLeast = rows.map((r) => r.tips_tolls_at_least_reason).filter(Boolean);
    const why = notRead.map((r) => `${PL[r.platform] || r.platform}: ${r.tips_tolls_absent_reason || 'not read for these dates'}`);
    if (!read.length) return { label, key, value: '\u2014', sub: why.join(' \u00b7 ') || 'no platform files it for these dates' };
    const v = r2(sum(read.map((r) => r[f])));
    const split = each((r) => r[f]);
    const partial = notRead.length || atLeast.length;
    return { label, key, value: `${partial ? 'at least ' : ''}${money(v)}`,
      sub: [`${what}${split ? `: ${split}` : ''}`, ...atLeast, ...(notRead.length ? [`not counted \u2014 ${why.join(' \u00b7 ')}`] : [])].join(' \u2014 ') };
  };
  /* RIDERS PAID IS BUILT FROM THE FARES ON THE BOOKINGS. Where none of the
     person's bookings reports one, its nought is not a measurement — and
     neither is anything computed from it. The statement's own lines with
     money of their own (tips, transfers, cash) stand. */
  const noFare = !revHeld && !nonZero(riders) && worked && !(Number(k.priced_trips) > 0);
  const fareWhy = noFare
    ? `not one of their ${countOf(bookingsN, 'booking')} in this window reports a fare \u2014 ${UBER_FARE_WHY}`
      + (statementFares(k) ? `; ${statementFares(k)}, but the money statement is built from the bookings themselves` : '')
    : null;
  const pop = N(k.priced_trips) != null && bookingsN && Number(k.priced_trips) < bookingsN
    ? ` \u2014 over the ${fmt(k.priced_trips)} of their ${countOf(bookingsN, 'booking')} that report a fare` : '';
  const pub = st.published ? ' \u2014 what the platforms filed for these dates, at nought' : '';

  const earned = [
    revHeld ? { label: T.GROSS_REVENUE, key: 'earn-riders', value: '\u2014', sub: 'what riders paid is not shown to your role' }
      : noFare ? { label: T.GROSS_REVENUE, key: 'earn-riders', value: '\u2014', sub: fareWhy }
      : { label: T.GROSS_REVENUE, key: 'earn-riders', value: money(riders),
        sub: `what the riders were charged${each((r) => r.riders_paid) ? `: ${each((r) => r.riders_paid)}` : ''}${pop}${pub}` },
    revHeld ? { label: T.PLATFORM_COMMISSION, key: 'earn-fees', value: '\u2014', sub: 'the platforms\u2019 fees are not shown to your role' }
      : noFare ? { label: T.PLATFORM_COMMISSION, key: 'earn-fees', value: '\u2014',
      sub: 'each platform\u2019s fee is taken off the fares, and no booking of theirs in this window reports one' }
      : fees == null ? { label: T.PLATFORM_COMMISSION, key: 'earn-fees', value: '\u2014', sub: feeNull.absent_reason || `what ${PL[feeNull.platform] || feeNull.platform} kept is not measured for these dates` }
        : { label: T.PLATFORM_COMMISSION, key: 'earn-fees', value: money(fees),
          sub: `Uber\u2019s service fee on each trip, Bolt\u2019s and Yango\u2019s commission${each((r) => r.fee) ? `: ${each((r) => r.fee)}` : ''}`
            + ' \u2014 the VAT on Uber\u2019s fee is not itemised for one driver, so it sits in the payout difference on the Money tab' },
    partTile('tips', T.TIPS, 'earn-tips', 'what riders added for the driver, as each platform files it'),
    partTile('tolls', T.TOLLS, 'earn-tolls', 'Salik and toll roads the riders paid back, as each platform files them'),
    noFare ? { label: T.NET_REVENUE, key: 'earn-earned', hero: true, value: '\u2014',
      sub: 'what riders paid is not measured for these dates (no booking of theirs reports a fare), so neither is what they earned' }
      : S.earned == null ? { label: T.NET_REVENUE, key: 'earn-earned', hero: true, value: '\u2014',
        sub: S.earned_absent_reason || 'not measured for these dates' }
        : { label: T.NET_REVENUE, key: 'earn-earned', hero: true, value: money(S.earned),
          sub: `${T.GROSS_REVENUE}, less every platform\u2019s ${T.PLATFORM_COMMISSION}, plus tips and tolls \u2014 the Money tab\u2019s ${T.NET_REVENUE}. `
            + 'The money tile on this driver\u2019s Overview tab leaves Bolt and Yango before their commission where no statement was filed, '
            + 'so the two differ by that commission' },
  ];

  /* ── how the earnings reached the fleet ─────────────────────────────── */
  const bankParts = P.bank?.parts || {};
  const bank = r2((Number(bankParts.uber) || 0) + (Number(bankParts.bolt) || 0));
  const collected = N(P.driver?.collected);
  const cashTrips = sum((S.days || []).map((d) => d.cash_trips));
  const owed = N(P.owed_platforms?.value);
  const next = (P.owed_platforms?.lands || [])[0];
  /* AED 0 AND — ARE TWO ANSWERS, and the Cash trips tile this replaces
     learned to tell them apart over three defects (2026-09, kept here):
     a nought of cash is a measurement only over bookings that EXIST and
     whose payment method was RECORDED. trip_cash counts the bookings marked
     cash; a window with no booking, or with bookings nobody labelled, has
     none marked for a reason that is not "none was cash". */
  const cashLabels = (ctx.cashLabels || []).filter((p) => Number(p.n) > 0);
  const openCash = Math.max(0, (Number(k.cash_bookings) || 0) - (Number(k.cash_trips) || 0));
  const cashWhy = collected == null ? 'this statement carries no cash figure'
    : nonZero(collected) || cashTrips ? null
      : !worked ? `no booking of any kind in this window, so no cash was measured either way${ctx.lastWorked ? ` \u2014 this person\u2019s last trip was ${dateStr(ctx.lastWorked)}` : ''}`
        : !labelledTrips ? `not one of their ${countOf(bookingsN, 'booking')} in this window records how it was paid, `
          + 'so whether any of it was cash is not something anybody measured'
          : null;
  const reached = [
    { label: 'Paid to the bank by platforms', key: 'earn-bank', value: money(bank),
      sub: nonZero(bank)
        ? [nonZero(bankParts.uber) ? `Uber ${money(bankParts.uber)}, their share of the fleet\u2019s Monday transfers` : null,
          nonZero(bankParts.bolt) ? `Bolt ${money(bankParts.bolt)}` : null].filter(Boolean).join(' \u00b7 ')
        : 'no platform\u2019s transfer for these dates has arrived yet' },
    cashWhy
      ? { label: 'Cash collected by the driver', key: 'earn-cash', value: '\u2014', sub: cashWhy }
      : { label: 'Cash collected by the driver', key: 'earn-cash', value: money(collected),
        sub: cashTrips
          ? `${countOf(cashTrips, 'completed cash trip')}, at the platform\u2019s own cash figure where it filed one, the fare otherwise`
            + (Number(k.cash_unvalued) ? ` \u00b7 ${countOf(+k.cash_unvalued, 'not valued yet', 'not valued yet')}` : '')
            + (openCash ? ` \u00b7 ${countOf(openCash, 'cash booking')} not completed, not counted` : '')
            + ' \u2014 how much is still with them is on the Money tab'
          /* Cash-LIKE labels that are not cash in hand (independent review,
             2026-10-20): trip_cash counts neither, and saying "none was paid
             in cash" over a supervisor's cash fares would be false. */
          : cashLabels.length
            ? `none of these bookings was cash in the driver\u2019s hand: ${cashLabels.map((p) => `${fmt(+p.n)} ${p.label}`).join(', ')}`
              + ' \u2014 cash-supervisor is collected by a supervisor and pos-driver is paid by card at the driver\u2019s terminal'
            : `none of the ${countOf(labelledTrips, 'booking')} in this window whose payment method was recorded was paid in cash`
              + (bookingsN > labelledTrips ? ` \u2014 the other ${fmt(bookingsN - labelledTrips)} record no method at all and are left out rather than counted as not-cash` : '') },
    noFare ? { label: 'Not paid yet by platforms', key: 'earn-owed', value: '\u2014',
      sub: 'what is still owed is worked out from the fares, and no booking of theirs in this window reports one' }
      : owed == null ? { label: 'Not paid yet by platforms', key: 'earn-owed', value: '\u2014',
        sub: P.owed_platforms?.absent_reason || 'not measured for these dates' }
        : { label: 'Not paid yet by platforms', key: 'earn-owed', value: money(owed),
          sub: next ? `${money(next.amount)} ${next.platform ? `from ${PL[next.platform] || next.platform} ` : ''}lands ${short(next.on)}`
            + `${next.overdue ? ', overdue' : ''}` : 'nothing is waiting on a platform' },
    link,
  ];

  /* ── the check: the same Earned, from where it went ─────────────────────
     placed = bank (the platforms' transfers + the card machine) + office
     (hand-ins + the supervisor's hotel cash) + with the driver (cash − card
     on cash − hand-ins) + owed + the hotels' lines, and Unexplained is
     Earned less that (assembleDriver). The card on cash fares and the
     hand-ins are both inside the cash the driver collected, so they cancel:
     what is left to name is the cash collected, the platforms' transfers,
     what is owed, and — where they are not nought — the hotel fares paid
     on the driver's card machine, the cash a supervisor took at the hotel,
     the hotels' room and salary charges, and Unexplained. */
  let check = null;
  if (!noFare && !cashWhy && S.earned != null && P.unexplained?.value != null && owed != null) {
    const b = (v) => `<b class="num">${esc(money(v))}</b>`;
    const extra = [
      [bankParts.card_on_pos, 'hotel fares paid on the driver\u2019s card machine'],
      [P.office?.supervisor, 'cash a supervisor took at the hotel'],
      [P.owed_hotels?.value, 'owed by hotels'],
      [P.unexplained.value, 'unexplained'],
    ].filter(([v]) => nonZero(v));
    check = `Check: paid to the bank by platforms ${b(bank)} + cash collected by the driver ${b(collected)}`
      + ` + not paid yet ${b(owed)}${extra.map(([v, l]) => ` + ${esc(l)} ${b(v)}`).join('')}`
      + ` = ${b(S.earned)} ${T.NET_REVENUE}.`
      + (nonZero(P.unexplained.value) ? ' The Money tab itemises what is unexplained.' : '');
  }
  return { state: st, earned, reached, check };
}
