/* ONE DRIVER'S MONEY, READ ONCE FOR EVERY TAB (Stage 5; before it, the
   Earnings tab's At a glance, FIX-STATUS WTM1b).
   ─────────────────────────────────────────────────────────────────────────
   THE DEFECT. The same driver over the same dates had one amount under five
   names (Riders paid, Fares, Net earnings, Gross revenue, Revenue booked) and
   two amounts under one: the Overview's Net earnings came from the platforms'
   statements, the Earnings and Money tabs' from /api/driver/money-statement,
   and a 40-word sentence on each tab explained why they differed. Cash had two
   figures as well: "Cash on hand" on the Overview and "With the driver" on
   Money (the UI audit, driver-overview 2-3, driver-earnings 1-4, driver-money
   1-3).

   Every tab now reads /api/driver/money-statement (api/where_money_routes.js
   assembleDriver) through this one file. That answer takes its lines from the
   fleet's own split (api/net_split.js), so the figure here is also the figure
   on the Drivers page for the same dates. Two statements come out of it:

       Gross Revenue − Platform Commission + Tips + Tolls = Net Revenue
       Settled + Cash in the office + Cash held by driver + owed by platforms
         + owed by hotels + Unreconciled − advances − earlier cash = Net Revenue

   WHERE A FIGURE IS NOT MEASURED, IT SAYS WHY. The statement has shapes that
   LOOK like a figure and are not one, and none of them is printed as AED 0.00:

     1. no person. A statement is over every account a person holds; an account
        nobody has placed on one has none.
     2. no line. by_platform empty: the route answers earned 0, the sum of an
        empty list, and a driver who did not work would read "AED 0.00"
        (test/driver_empty_window_page.test.mjs).
     3. lines that are all nought. A booking with no fare still makes an Uber
        line, of noughts. Where the platforms PUBLISHED a nought (driver_day
        .money is 0, as Uber files 0.00 statements for a quiet week) it stands,
        said as published; otherwise it is absent.
     4. bookings with no fare. Gross Revenue, the commission on it, Net Revenue
        and what is still owed are then not measured, although the tips, the
        transfers and the cash are.

   The hotel is the company's own channel: it takes no commission, so AED 0.00
   there is a fact. It files no tips and no tolls, and those are "—" with that
   reason.

   Pure: figures and statement lines come out, nothing is fetched or drawn, so
   the arithmetic and every reason are held by a node test
   (test/earn_glance.test.mjs). */
import { money, countOf, dateStr, dayStr } from './ui.js';
import { fmt } from './charts.js';
import { T, NO_BANK_FEED } from './terms.js';
import { hides, NOT_SHOWN } from './access.js';
import { takenWords } from './money_parts.js';

const PL = { uber: 'Uber', bolt: 'Bolt', yango: 'Yango', hotel: 'Hotel' };
const N = (v) => (v == null || v === '' ? null : Number(v));
const sum = (xs) => xs.reduce((a, x) => a + (Number(x) || 0), 0);
const r2 = (v) => Math.round(v * 100) / 100;
const nonZero = (v) => v != null && Math.abs(Number(v)) >= 0.005;
const short = (iso) => dayStr(`${iso}T12:00:00`);
/** Why an Uber booking can have no fare yet, in plain words. */
export const FARES_LATER = 'Uber sends its fares apart from its trips, in a payments report for one week at a time';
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
    return { ok: false, why: `the money statement could not be read (${m}), so no money is shown here`,
      short: 'the money statement could not be read' };
  }
  if (S.absent_reason) return { ok: false, why: S.absent_reason, short: 'no money statement for this person' };
  const rows = S.by_platform || [];
  const carries = rows.some((r) => [r.riders_paid, r.fee, r.adjustments, r.cash, r.bank, r.owed].some(nonZero));
  const published = rows.length > 0 && !carries && k.day_money != null && Number(k.day_money) === 0;
  if (carries || published) return { ok: true, published, rows };
  const last = lastWorked ? `. The last trip was on ${dateStr(lastWorked)}` : '';
  return worked
    ? { ok: false,
      why: `not one of the ${countOf(bookingsN, 'booking')} in these dates carries an amount: no fare, `
        + 'no cash figure and no payout. So what this driver earned is not measured',
      short: 'no booking in these dates carries an amount' }
    : { ok: false,
      why: `no booking in these dates and no payout for them, so there is nothing to measure${last}`,
      short: `no booking in these dates${last}` };
}

/** Whether the statement puts any money figure on the tab (for the tab's
 *  "none of it carries a money figure" banner, which must count every
 *  figure the tab prints). */
export const statementCarriesMoney = (S, prof, ctx) => statementState(S, prof, ctx).ok;

/* One figure: the number, how it is printed, and why it is not there. */
const fig = (key, label, v, note, bound = '') => ({ key, label, v: r2(v), text: `${bound}${money(v)}`, note: note || '', na: null });
const none = (key, label, why) => ({ key, label, v: null, text: '\u2014', note: '', na: why || 'not measured for these dates' });

/* CASH HELD BY THE DRIVER, on every tab. A balance, not a flow: the server
   counts it from his opening count, or over at least the last 30 days
   (api/cash_held.js), so a driver who did not work in these dates can still
   hold cash and the figure stays. A nought nobody measured does not. */
function cashHeldOf(S, st, { worked, bookingsN, labelledTrips, cashLabels, lastWorked, k }) {
  const key = 'cash-held', label = T.CASH_DRIVER;
  if (!S || S._err || S.absent_reason || !S.places?.driver) return none(key, label, st.why || st.short);
  const D = S.places.driver;
  const v = N(D.value);
  if (v == null) return none(key, label, 'this statement carries no cash figure');
  const trips = sum((S.days || []).map((d) => d.cash_trips));
  const from = D.start_basis === 'count' ? `counted from ${money(D.opening)} on ${short(D.start_on)}`
    : D.start_on && S.from && D.start_on < S.from ? `cash since ${short(D.start_on)}` : null;
  const oldest = D.oldest_open_day && nonZero(v) ? `oldest from ${short(D.oldest_open_day)}` : null;
  const most = D.at_most && nonZero(v) ? 'at most ' : '';
  const why = most ? (D.at_most_reasons || [])[0] : null;
  if (nonZero(v) || trips || D.start_basis === 'count') {
    return { ...fig(key, label, v, [from, oldest, why].filter(Boolean).join(' \u00b7 '), most), oldest: D.oldest_open_day || null };
  }
  /* Nothing held and no cash trip: a measured nought only where the bookings
     say how they were paid. */
  if (!worked) return none(key, label, `no booking in these dates and no cash on record from before them${lastWorked ? `. The last trip was on ${dateStr(lastWorked)}` : ''}`);
  if (!labelledTrips) return none(key, label, `not one of the ${countOf(bookingsN, 'booking')} in these dates records how it was paid, so it is not known if any was cash`);
  if (cashLabels.length) return fig(key, label, 0, `${cashLabels.map((p) => `${fmt(+p.n)} ${p.label}`).join(', ')}: none of it stayed with the driver`);
  return fig(key, label, 0, `none of the ${countOf(labelledTrips, 'booking')} with a payment method was paid in cash`
    + (bookingsN > labelledTrips ? `; ${fmt(bookingsN - labelledTrips)} more record none` : '')
    + (Number(k.cash_unvalued) ? `; ${countOf(+k.cash_unvalued, 'cash booking')} not valued yet` : ''));
}

/* What Operations took and Accounts has not accepted is in the figure still, and
   is said first beside it: whoever reads "at most AED 1,400" and stands in front
   of the driver would ask for the same notes again (OPS, 2026-12-30). */
const withTaken = (f, t) => (!t ? f : f.na ? { ...f, na: `${f.na}. ${takenWords(t)}` } : { ...f, note: [takenWords(t), f.note].filter(Boolean).join(' \u00b7 ') });

/** The figures and the two statements. `S` is /api/driver/money-statement,
    or { _err } when the read failed, or null when no person was asked. `ctx`:
    k (kpis), worked, bookingsN, labelledTrips (bookings whose payment method
    was recorded), cashLabels ([{n, label}] of those that look like cash). */
export function driverMoney(S, prof, ctx = {}) {
  const c = { k: {}, worked: false, bookingsN: 0, labelledTrips: 0, lastWorked: null, ...ctx,
    cashLabels: (ctx.cashLabels || []).filter((p) => Number(p.n) > 0) };
  const { k, worked, bookingsN } = c;
  const st = statementState(S, prof, c);
  const cash = withTaken(cashHeldOf(S, st, c), S?.taken);
  if (!st.ok) {
    const f = { gross: none('gross', T.GROSS_REVENUE, statementFares(k) ? `${st.short}; ${statementFares(k)}` : st.short),
      commission: none('commission', T.PLATFORM_COMMISSION, st.short), tips: none('tips', T.TIPS, st.short), tolls: none('tolls', T.TOLLS, st.short),
      net: none('net', T.NET_REVENUE, st.why) };
    /* An account placed on no person has no statement, and its bookings can
       still carry fares: they are its Gross Revenue, said as what they are. The
       comparison on the same tab printed them while the tile said "not
       measured". Only there: a statement that could not be READ is another
       figure than the bookings' fares, and one must not stand in for it. */
    if (prof?.person_id == null && Number(k.priced_trips) && k.revenue != null) {
      f.gross = fig('gross', T.GROSS_REVENUE, k.revenue, `the fares of ${fmt(k.priced_trips)} of ${countOf(bookingsN, 'booking')} on this account`);
    }
    return { state: st, rows: [], figs: { ...f, cash }, income: null, where: null, cashLines: null, unlabelled: null };
  }
  const rows = st.rows;
  const P = S.places || {};
  /* Revenue columns withheld from this role (the REV class): the answer
     carries the names of what was withheld, never the values
     (api/access/enforce.js stamp), and a missing figure must say that
     rather than add up as nought. */
  const revHeld = !!(S._withheld && Object.prototype.hasOwnProperty.call(S._withheld, 'REV'));
  const each = (f) => rows.filter((r) => nonZero(f(r))).map((r) => `${PL[r.platform] || r.platform} ${money(f(r))}`).join(' \u00b7 ');
  const gross = r2(sum(rows.map((r) => r.riders_paid)));
  const feeNull = rows.find((r) => r.fee == null);
  const fees = feeNull ? null : r2(sum(rows.map((r) => r.fee)));
  const noFare = !revHeld && !nonZero(gross) && worked && !(Number(k.priced_trips) > 0);
  const fareWhy = noFare
    ? `not one of the ${countOf(bookingsN, 'booking')} in these dates reports a fare: ${FARES_LATER}`
      + (statementFares(k) ? `; ${statementFares(k)}, but Net Revenue is built from the bookings themselves` : '')
    : null;
  const pub = st.published ? 'what the platforms filed for these dates, at nought' : '';
  const own = rows.length && rows.every((r) => r.platform === 'hotel');
  const part = (f, key, label) => {
    const read = rows.filter((r) => r[f] != null);
    const notRead = rows.filter((r) => r[f] == null);
    const why = notRead.map((r) => `${PL[r.platform] || r.platform}: ${r.tips_tolls_absent_reason || 'not read for these dates'}`);
    if (!read.length) return none(key, label, why.join(' \u00b7 ') || 'no platform files it for these dates');
    const low = rows.map((r) => r.tips_tolls_at_least_reason).filter(Boolean);
    const split = each((r) => r[f]);
    return fig(key, label, sum(read.map((r) => r[f])), [split, ...low, ...(notRead.length ? [`not counted: ${why.join(' \u00b7 ')}`] : [])].filter(Boolean).join(' \u00b7 '),
      notRead.length || low.length ? 'at least ' : '');
  };
  const figs = {
    gross: revHeld ? none('gross', T.GROSS_REVENUE, 'what riders paid is not shown to your role')
      : noFare ? none('gross', T.GROSS_REVENUE, fareWhy)
        : fig('gross', T.GROSS_REVENUE, gross, [each((r) => r.riders_paid), N(k.priced_trips) != null && bookingsN && Number(k.priced_trips) < bookingsN
          ? `${fmt(k.priced_trips)} of ${countOf(bookingsN, 'booking')} carry a fare` : '', pub].filter(Boolean).join(' \u00b7 ')),
    commission: revHeld ? none('commission', T.PLATFORM_COMMISSION, 'the platforms\u2019 fees are not shown to your role')
      : noFare ? none('commission', T.PLATFORM_COMMISSION, 'commission is taken off the fares, and no booking in these dates reports one')
        : fees == null ? none('commission', T.PLATFORM_COMMISSION, feeNull.absent_reason || `what ${PL[feeNull.platform] || feeNull.platform} kept is not measured for these dates`)
          : fig('commission', T.PLATFORM_COMMISSION, fees, own ? 'the hotel channel is the company\u2019s own and takes no commission'
            : [each((r) => r.fee), rows.some((r) => r.fee_parts?.vat_on_fee) ? 'Uber\u2019s with the VAT on it' : ''].filter(Boolean).join(' \u00b7 ')),
    tips: part('tips', 'tips', T.TIPS),
    tolls: part('tolls', 'tolls', T.TOLLS),
    net: noFare ? none('net', T.NET_REVENUE, 'no booking in these dates reports a fare, so what this driver brought in is not measured')
      : S.earned == null ? none('net', T.NET_REVENUE, S.earned_absent_reason || (hides('EARN') ? NOT_SHOWN : 'not measured for these dates'))
        : fig('net', T.NET_REVENUE, S.earned, 'the same figure on every tab of this driver and on the Drivers page'),
    cash,
  };
  const line = (f, label, more = {}) => ({ label, ...(f.na ? { na: f.na } : { value: f.text, note: f.note }), ...more });
  const income = [
    line(figs.gross, T.GROSS_REVENUE),
    line(figs.commission, `Less ${T.PLATFORM_COMMISSION}`),
    line(figs.tips, `Plus ${T.TIPS}`),
    line(figs.tolls, `Plus ${T.TOLLS}`),
    line(figs.net, T.NET_REVENUE, { kind: 'total' }),
  ];

  /* ── where that Net Revenue is now ────────────────────────────────────
     The fleet's own list of places (finlines.js cashLines) for one driver.
     Every line is a place; what is taken off at the end was never revenue. */
  const B = P.bank?.parts || {};
  const O = P.owed_platforms || {};
  const next = (O.lands || [])[0];
  const U = P.unexplained || {};
  const of = (label, v, note) => (nonZero(v) ? { label, value: money(v), note: note || '', kind: 'of' } : null);
  const none0 = (label, why) => ({ label, na: why });
  const at = (x) => `${x?.at_least ? 'at least ' : ''}${money(x?.value)}`;
  const where = [
    { label: T.SETTLEMENTS_FOR_TRIPS, value: at(P.bank), note: P.bank?.at_least ? `card payments are not in it: ${P.bank.at_least_reason}` : nonZero(P.bank?.value) ? '' : 'nothing has been paid for these trips yet' },
    of('Uber', B.uber, 'this driver\u2019s share of what Uber pays the fleet every Monday'),
    of('Bolt', B.bolt, ''),
    of('Cash fares paid by card', B.card_on_cash, 'on the driver\u2019s card machine'),
    of('Hotel fares paid by card', B.card_on_pos, 'on the driver\u2019s card machine'),
    of('Hotels and salaries', B.hotels, 'recorded as paid'),
    P.office?.value == null ? none0(T.CASH_OFFICE, (P.office?.absent_reason || 'no hand-in is recorded for this driver').replace('under With the driver', `under ${T.CASH_DRIVER}`))
      : { label: T.CASH_OFFICE, value: at(P.office), note: P.office.at_least ? 'cash a supervisor took at the hotel; no hand-in is recorded yet' : 'handed in, as recorded' },
    line(cash, T.CASH_DRIVER),
    noFare || O.value == null ? none0(T.AR_PLATFORMS, noFare ? 'worked out from the fares, and no booking in these dates reports one' : O.absent_reason)
      : { label: T.AR_PLATFORMS, value: money(O.value), note: next ? `${money(next.amount)} from ${PL[next.platform] || 'the platform'} is due ${short(next.on)}${next.overdue ? ' and is overdue' : ''}` : 'nothing is waiting on a platform' },
    { label: T.AR_HOTELS, value: money(P.owed_hotels?.value || 0), note: nonZero(P.owed_hotels?.value) ? 'charged to a room, a company or a salary, not recorded as paid' : 'no ride of these dates is waiting' },
    noFare || U.value == null ? none0(T.UNRECONCILED, noFare ? 'nothing to compare: Net Revenue is not measured' : U.absent_reason)
      : { label: T.UNRECONCILED, value: money(U.value), note: nonZero(U.value) ? '' : 'fully reconciled' },
    ...(noFare ? [] : (U.reasons || []).map((r) => of(r.key === 'rounding' ? 'Rounding' : r.key === 'uber_payout' ? 'Uber\u2019s payout against its fares'
      : /^hotel/.test(r.key) ? 'Hotel fares' : 'Not traced', r.amount, r.why))),
    of('Less cash advanced to the driver', S.cash_advanced ? -S.cash_advanced : null, 'it is with the driver, and it was never revenue'),
    of('Plus cash fares kept as an advance', P.driver?.kept || null, 'earned, and owed on the advance now'),
    of('Less cash from before these dates', P.driver?.carried ? -P.driver.carried : null, 'earlier fares, counts and hand-ins'),
    line(figs.net, T.NET_REVENUE, { kind: 'total', ...(figs.net.na ? {} : { note: 'the lines above, added up' }) }),
    { label: T.BANK_STATEMENT, na: NO_BANK_FEED, kind: 'of' },
  ].filter(Boolean).map((l) => (/^(Less|Plus) cash/.test(l.label) ? { ...l, kind: 'line' } : l));

  /* ── how the cash held is made up ─────────────────────────────────── */
  const D = P.driver || {};
  const cashTrips = sum((S.days || []).map((d) => d.cash_trips));
  const open = Math.max(0, (Number(k.cash_bookings) || 0) - (Number(k.cash_trips) || 0));
  const cashLines = cash.na ? null : [
    { label: T.CASH_FARES, value: money(D.collected || 0), note: `${countOf(cashTrips, 'completed cash trip')} in these dates`
      + (open ? `; ${countOf(open, 'cash booking')} not completed, not counted` : '') + (Number(k.cash_unvalued) ? `; ${fmt(+k.cash_unvalued)} not valued yet` : '') },
    D.advanced == null ? { label: 'Plus cash advanced', na: D.advanced_absent_reason || 'none is recorded' }
      : { label: 'Plus cash advanced', value: money(D.advanced), note: 'the company\u2019s money, given to the driver' },
    D.kept ? { label: 'Less kept as an advance', value: money(-D.kept), note: 'cash fares the driver kept; owed on the advance now' } : null,
    B.card_on_cash == null ? { label: 'Less paid by card', na: P.bank?.card_absent_reason || 'the card payments could not be read' }
      : { label: 'Less paid by card', value: money(-B.card_on_cash || 0), note: 'cash fares the rider paid on the card machine' },
    P.office?.handed_in == null ? { label: 'Less handed in', na: 'no hand-in is recorded' }
      : { label: 'Less handed in', value: money(-P.office.handed_in || 0), note: 'as recorded on Cash hand-in' },
    D.carried ? { label: 'Plus cash from before these dates', value: money(D.carried), note: D.start_basis === 'count' ? `counted on ${short(D.start_on)}` : `cash since ${short(D.start_on)}` } : null,
    line(cash, T.CASH_DRIVER, { kind: 'total' }),
  ].filter(Boolean);
  return { state: st, rows, figs, income, where, cashLines };
}

/** The same figure as an At a glance tile. */
export const moneyTile = (f, more = {}) => (f.na ? { label: f.label, key: f.key, na: f.na, ...more } : { label: f.label, key: f.key, value: f.text, sub: f.note, who: false, ...more });
