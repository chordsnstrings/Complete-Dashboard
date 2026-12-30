/* ONE DRIVER'S MONEY ADDS UP, AND SAYS WHY WHERE IT CANNOT
   (Stage 5; before it, FIX-STATUS WTM1b's Earnings glance).
   ═════════════════════════════════════════════════════════════════════════
   api/public/earnglance.js turns /api/driver/money-statement into the figures
   and the two statements every tab of the driver page draws. What it promises,
   each held here on the route's own arithmetic (assembleDriver,
   api/where_money_routes.js) rather than on hand-typed answers, so a change to
   either side shows:

     1. THE INCOME STATEMENT ADDS UP: Gross Revenue + commission (signed) +
        Tips + Tolls = Net Revenue.
     2. THE CASH POSITION ADDS UP TO THE SAME NET REVENUE: settlements, office,
        cash held by the driver, the two receivables and the Unreconciled
        Difference, less advances and earlier cash. Parts ('of') are inside the
        line above them and are not added again.
     3. NET REVENUE IS THE STATEMENT'S (D6): every platform's commission off,
        not driver_day.money, which leaves Bolt before its commission.
     4. A FIGURE THAT IS NOT MEASURED IS ABSENT WITH ITS TRUE REASON, never
        AED 0.00: no person; a read that failed; no line at all; lines of
        noughts nobody published; bookings that carry no fare; a commission
        not measured; cash over bookings nobody labelled.
     5. CASH HELD IS A BALANCE: a driver who did not work in these dates and
        still holds cash shows it.

   Synthetic data only. Each block names the reversion that proves it. */
import { readFileSync } from 'node:fs';
import { assembleDriver, addDays, payMonday } from '../api/where_money_routes.js';
import { driverMoney, moneyTile, statementState } from '../api/public/earnglance.js';
import { money } from '../api/public/ui.js';
import { T } from '../api/public/terms.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x).slice(0, 400);
const num = (s) => Number(String(s).replace(/[^\d.\u2212-]/g, '').replace('\u2212', '-'));
const at = (lines, label) => (lines || []).find((l) => l.label === label) || {};
const cents = (xs) => xs.reduce((a, x) => a + x, 0);

const TODAY = '2026-12-24', FROM = '2026-12-01', TO = '2026-12-23';
const DAYS = []; for (let d = FROM; d <= TO; d = addDays(d, 1)) DAYS.push(d);
const WIRES = new Map();
for (const d of DAYS) if (payMonday(d) < TODAY) { WIRES.set(`uber|ecosine|${payMonday(d)}`, 1); WIRES.set(`bolt|egari|${payMonday(d)}`, 1); }
/* An Uber, Bolt and hotel driver: fares, Uber's fee, tips and Salik, a daily
   payout, Bolt at 29.4% commission, hotel cash, a supervisor's cash, a
   card machine, a room charge — every term of the check line. */
const parts = (over = {}) => ({
  from: FROM, to: TO, today: TODAY, wireDays: WIRES,
  uberDays: DAYS.map((day, i) => ({ fleet: 'ecosine', day, fares: 560 + 20 * (i % 4), fee: -140, cash: 120, tips: 6, salik: 4,
    payout: 330 + 20 * (i % 4), payout_rows: 1 })),
  others: DAYS.filter((_, i) => i % 3 === 0).flatMap((day) => [
    { platform: 'bolt', fleet: 'egari', day, fares: 160, off: 47, cash: 60 },
    { platform: 'hotel', fleet: 'ecosine', day, fares: 300, off: 0, cash: 90 }]),
  commission: { bolt: { measured: true }, yango: { measured: true } },
  hotel: { cash_supervisor: 120, card_driver: 210, on_account: 330, salary: 0 },
  card: { on_cash: 25 * DAYS.length, on_pos: 180, days: DAYS.map((day) => ({ day, on_cash: 25 })) },
  handins: { ever: 0, amount: 0, byDay: new Map() },
  cashDays: DAYS.map((day, i) => ({ day, trips: 3, cash: 120 + (i % 3 === 0 ? 150 : 0) })),
  ...over,
});
const PROF = { person_id: 401 };
const K = { trips: 300, bookings: 300, priced_trips: 290, days_worked: 23, day_money: 99999 };
const CTX = { k: K, worked: true, bookingsN: 300, labelledTrips: 300, lastWorked: null };

console.log('\n1 · the income statement adds up, on the route’s own arithmetic');
{
  const S = assembleDriver(parts());
  const M = driverMoney(S, PROF, CTX);
  const f = M.figs;
  check('Gross Revenue + commission + Tips + Tolls = Net Revenue',
    Math.abs(f.gross.v + f.commission.v + f.tips.v + f.tolls.v - f.net.v) < 0.015, j(Object.values(f).map((x) => [x.label, x.text])));
  check('…and the statement’s own lines print the same five', M.income.length === 5
    && cents(M.income.slice(0, 4).map((l) => num(l.value))) - num(M.income[4].value) < 0.015 && M.income[4].kind === 'total', j(M.income));
  check('Net Revenue is the statement’s, to the fils', f.net.text === money(S.earned), f.net.text);

  console.log('\n2 · the cash position adds up to the same Net Revenue');
  /* REVERSION: drop any line from `where` (the supervisor's cash in the
     office, the hotels, the Unreconciled Difference) and the sum fails. */
  const lines = M.where.filter((l) => l.kind !== 'of' && l.kind !== 'total');
  const total = M.where.find((l) => l.kind === 'total');
  check('the places sum to the Net Revenue the statement closes on', Math.abs(cents(lines.filter((l) => !l.na).map((l) => num(l.value))) - num(total.value)) < 0.015
    && num(total.value) === num(money(S.earned)), j(lines.map((l) => [l.label, l.value || l.na])));
  check('…in the finance names, one line each', [T.SETTLEMENTS_FOR_TRIPS, T.CASH_OFFICE, T.CASH_DRIVER, T.AR_PLATFORMS, T.AR_HOTELS, T.UNRECONCILED].every((l) => at(lines, l).label), j(lines.map((l) => l.label)));
  check('…the parts of the settlements sum to them', Math.abs(cents(['Uber', 'Bolt', 'Cash fares paid by card', 'Hotel fares paid by card'].map((l) => num(at(M.where, l).value || '0')))
    - num(at(M.where, T.SETTLEMENTS_FOR_TRIPS).value)) < 0.015, j(M.where.filter((l) => l.kind === 'of').map((l) => [l.label, l.value])));
  check('…what is unreconciled is itemised, and its items sum to it', S.places.unexplained.reasons.length > 0
    && Math.abs(cents(S.places.unexplained.reasons.map((r) => r.amount)) - S.places.unexplained.value) < 0.015
    && S.places.unexplained.reasons.every((r) => M.where.some((l) => l.kind === 'of' && l.note === r.why)), j(S.places.unexplained));
  check('…and the bank statement is said not to be read, never counted', at(M.where, T.BANK_STATEMENT).na && at(M.where, T.BANK_STATEMENT).kind === 'of');

  console.log('\n3 · how the cash held is made up');
  const c = M.cashLines;
  check('cash fares + advances − card − hand-ins + earlier cash = Cash held by driver', c.at(-1).label === T.CASH_DRIVER
    && Math.abs(cents(c.slice(0, -1).filter((l) => !l.na).map((l) => num(l.value))) - S.places.driver.value) < 0.015, j(c));
  check('…and it is the cash position’s own line', c.at(-1).value === at(M.where, T.CASH_DRIVER).value && f.cash.v === S.places.driver.value);
  check('…"at most" while no hand-in is recorded, with that reason', /^at most /.test(f.cash.text) && /no hand-in is recorded/.test(f.cash.note), j(f.cash));
  /* A balance, counted from before these dates. REVERSION: return none()
     whenever statementState is not ok and this driver's cash disappears. */
  const held = { with_driver: 845, start_on: '2026-11-24', start_basis: 'window', opening: null, oldest_open_day: '2026-11-26', by_day: [], in_dates: {} };
  const Q = assembleDriver(parts({ uberDays: [], others: [], cashDays: [], hotel: null, card: { on_cash: 0, on_pos: 0, days: [] }, held }));
  const q = driverMoney(Q, PROF, { ...CTX, k: { trips: 0, bookings: 0 }, worked: false, bookingsN: 0, labelledTrips: 0 });
  check('no work in these dates, AED 845.00 still held: Net Revenue absent, the cash shown with its first day',
    q.figs.net.na && q.figs.cash.text === 'at most AED 845.00' && /cash since 24 Nov/.test(q.figs.cash.note), j([q.figs.net, q.figs.cash]));
  /* Taken by Operations, not accepted yet (OPS, 2026-12-30): the figure stays and
     the words come first. REVERSION: `withTaken` out of earnglance.js. */
  const w = driverMoney({ ...Q, taken: { count: 1, amount: 300, since: '2026-12-29', by: ['Ahsan'] } }, PROF, { ...CTX, k: { trips: 0, bookings: 0 }, worked: false, bookingsN: 0, labelledTrips: 0 });
  check('AED 300.00 of it was taken by Operations: said beside the same figure', w.figs.cash.text === 'at most AED 845.00' && /^AED 300\.00 taken by Operations, waits for Accounts/.test(w.figs.cash.note), j(w.figs.cash));
}

console.log('\n4 · every platform’s commission is off (D6)');
{
  /* REVERSION: read Net Revenue from k.day_money (the old Net earnings) and
     this reads AED 99,999.00. */
  const S = assembleDriver(parts());
  const M = driverMoney(S, PROF, CTX);
  const bolt = S.by_platform.find((r) => r.platform === 'bolt');
  check('Bolt is in it after its commission', bolt.earned === bolt.riders_paid + bolt.fee && bolt.fee < 0, j(bolt));
  check('…and it is not driver_day.money', M.figs.net.text !== money(K.day_money));
}

console.log('\n5 · absent, with the true reason, never nought');
const allAbsent = (M) => ['gross', 'commission', 'tips', 'tolls', 'net', 'cash'].every((k) => M.figs[k].na && M.figs[k].text === '—' && M.figs[k].v === null) && M.income === null && M.where === null;
{
  /* REVERSION: drop the person_id test at the top of statementState. */
  const M = driverMoney(null, { person_id: null }, CTX);
  check('no person: every figure is absent, and no statement is drawn', allAbsent(M), j(M.figs));
  check('…Net Revenue says why in full', /^this account is not placed on a person yet, so it has no money statement/.test(M.figs.net.na), M.figs.net.na);
  check('…the others say so in short, never a bare dash', Object.values(M.figs).every((x) => /not placed on a person yet/.test(x.na)));
  const t = moneyTile(M.figs.net);
  check('…and a tile of it is an absent tile', t.na === M.figs.net.na && t.value === undefined, j(t));
}
{
  const M = driverMoney({ _err: new Error('503 Service Unavailable') }, PROF, CTX);
  check('a failed read: absent, saying the read failed and how', allAbsent(M) && /could not be read \(503 Service Unavailable\)/.test(M.figs.net.na));
  /* REVERSION: drop the WithheldError branch and a role's refusal reads as
     a read that failed. */
  const w = new Error('Not shown to your role.'); w.name = 'WithheldError';
  const R = driverMoney({ _err: w }, PROF, CTX);
  check('a role refused the statement: absent, saying so, not "could not be read"', allAbsent(R)
    && R.figs.net.na === 'the money statement is not shown to your role', R.figs.net.na);
  /* REVERSION: drop revHeld and the nulled fields sum to Gross Revenue AED
     0.00 and "what Uber kept is not measured". */
  const S = assembleDriver(parts());
  const H = driverMoney({ ...S, _withheld: { REV: '' }, by_platform: S.by_platform.map((r) => ({ ...r, riders_paid: null, fee: null })) }, PROF, CTX);
  check('revenue withheld from the role: gross and commission absent with THAT reason, the rest stands',
    /not shown to your role/.test(H.figs.gross.na) && /not shown to your role/.test(H.figs.commission.na)
    && H.figs.net.text === money(S.earned) && !!H.where, j(H.figs));
}
{
  const M = driverMoney({ person_id: 401, absent_reason: 'no account is held by this person, so there is nothing to state' }, PROF, CTX);
  check('the route’s own reason is the reason', allAbsent(M) && M.figs.net.na === 'no account is held by this person, so there is nothing to state');
}
{
  /* NO LINE AT ALL. assembleDriver over nothing answers earned 0. REVERSION:
     let statementState return ok for an empty by_platform and Net Revenue
     reads AED 0.00 for a driver who did not work. */
  const S = assembleDriver(parts({ uberDays: [], others: [], cashDays: [], hotel: null, card: { on_cash: 0, on_pos: 0, days: [] } }));
  check('(the route does answer earned 0 over nothing)', S.earned === 0 && S.by_platform.length === 0, j(S));
  const quiet = driverMoney(S, PROF, { ...CTX, k: { trips: 0, bookings: 0 }, worked: false, bookingsN: 0, labelledTrips: 0, lastWorked: '2026-03-29T16:02:28Z' });
  check('did not work: absent, the wider fact, and when they last worked', allAbsent(quiet)
    && /^no booking in these dates/.test(quiet.figs.net.na) && /last trip was on 29 Mar 2026/.test(quiet.figs.net.na), quiet.figs.net.na);
  const busy = driverMoney(S, PROF, { ...CTX, k: { trips: 84, bookings: 84, priced_trips: 0 }, bookingsN: 84, labelledTrips: 0 });
  check('worked, nothing carries an amount: absent, saying so', allAbsent(busy) && /not one of the 84 bookings in these dates carries an amount/.test(busy.figs.net.na), j(busy.figs));
}
{
  /* LINES OF NOUGHTS. A booking with no fare is a key, so the route pushes an
     Uber line of 0s. REVERSION: treat any line as a measurement and this
     prints AED 0.00 for work nobody priced. */
  const zeros = assembleDriver(parts({ uberDays: DAYS.map((day) => ({ fleet: 'ecosine', day, fares: 0, fee: 0, cash: 0, tips: 0, salik: 0, payout: 0, payout_rows: 0 })),
    others: [], cashDays: [], hotel: null, card: { on_cash: 0, on_pos: 0, days: [] } }));
  check('(the route does answer a line of noughts)', zeros.by_platform.length === 1 && zeros.earned === 0, j(zeros.by_platform));
  const M = driverMoney(zeros, PROF, { ...CTX, k: { trips: 0, bookings: 0, day_money: null }, worked: false, bookingsN: 0, labelledTrips: 0 });
  check('noughts nobody published: absent', allAbsent(M), j(M.figs));
  const P = driverMoney(zeros, PROF, { ...CTX, k: { trips: 0, bookings: 0, day_money: 0 }, worked: false, bookingsN: 0, labelledTrips: 0 });
  check('noughts the platforms PUBLISHED (driver_day.money 0): AED 0.00, said as published',
    P.figs.net.text === 'AED 0.00' && /filed for these dates, at nought/.test(P.figs.gross.note), j(P.figs));
  check('…but cash over no booking is still not measured', /^no booking in these dates and no cash on record/.test(P.figs.cash.na || ''), j(P.figs.cash));
}
{
  /* NO FARE ON ANY BOOKING, money elsewhere: Uber filed tips and paid out,
     the bookings carry no fare. REVERSION: drop `noFare` and Gross Revenue
     reads AED 0.00 beside an Uber statement that reports AED 1,200.00. */
  const S = assembleDriver(parts({ uberDays: DAYS.slice(0, 5).map((day) => ({ fleet: 'ecosine', day, fares: 0, fee: 0, cash: 0, tips: 6, salik: 0, payout: 172, payout_rows: 1 })),
    others: [], cashDays: [], hotel: null, card: { on_cash: 0, on_pos: 0, days: [] } }));
  const M = driverMoney(S, PROF, { ...CTX, k: { trips: 40, bookings: 40, priced_trips: 0, statement_fares: 1200, statement_fare_periods: 1 }, bookingsN: 40, labelledTrips: 40 });
  check('no fare: gross, commission, Net Revenue and what is owed are absent', M.figs.gross.na && M.figs.commission.na && M.figs.net.na
    && at(M.where, T.AR_PLATFORMS).na && at(M.where, T.UNRECONCILED).na && M.income.at(-1).na, j(M.where));
  check('…gross names the Uber statement’s own fare line', /reports AED 1,200\.00 of fares over 1 period/.test(M.figs.gross.na), M.figs.gross.na);
  check('…while the tips and the transfers, measured, stand', M.figs.tips.text === 'AED 30.00' && at(M.where, 'Uber').value === money(S.places.bank.parts.uber), j(M.where));
}
{
  /* A COMMISSION NOT MEASURED: the route nulls Bolt's fee and Net Revenue. */
  const S = assembleDriver(parts({ commission: { bolt: { measured: false }, yango: { measured: true } } }));
  const M = driverMoney(S, PROF, CTX);
  check('Bolt’s commission not measured: commission and Net Revenue absent with the route’s reason',
    /what Bolt kept is not measured/.test(M.figs.commission.na) && /what Bolt kept is not measured/.test(M.figs.net.na) && M.where.find((l) => l.kind === 'total').na, j(M.figs));
  check('…Gross Revenue still stands', M.figs.gross.text === money(S.by_platform.reduce((a, r) => a + r.riders_paid, 0)));
}
{
  /* THE HOTEL IS OUR OWN CHANNEL: no commission is a fact, no tips and no
     tolls is not. REVERSION: print the parts of a platform that files none as
     0 and the audit's "TIPS AED 0.00" is back (driver-earnings 1). */
  const S = assembleDriver(parts({ uberDays: [], others: DAYS.slice(0, 4).map((day) => ({ platform: 'hotel', fleet: 'ecosine', day, fares: 200, off: 0, cash: 200 })),
    hotel: { cash_supervisor: 0, card_driver: 0, on_account: 0, salary: 0 }, card: { on_cash: 0, on_pos: 0, days: [] }, cashDays: DAYS.slice(0, 4).map((day) => ({ day, trips: 1, cash: 200 })) }));
  const M = driverMoney(S, PROF, CTX);
  check('hotel only: commission AED 0.00 because it is the company’s own channel', M.figs.commission.text === 'AED 0.00' && /own and takes no commission/.test(M.figs.commission.note), j(M.figs.commission));
  check('…tips and tolls are not reported, never nought', M.figs.tips.na && M.figs.tolls.na && /Hotel: /.test(M.figs.tips.na), j([M.figs.tips, M.figs.tolls]));
  check('…and it closes: "fully reconciled"', at(M.where, T.UNRECONCILED).value === 'AED 0.00' && at(M.where, T.UNRECONCILED).note === 'fully reconciled', j(M.where));
}
{
  /* CASH: a nought over bookings nobody labelled is not a measurement; over
     labelled bookings none of which was cash it is. */
  const S = assembleDriver(parts({ others: [], cashDays: [], hotel: null, uberDays: DAYS.map((day) => ({ fleet: 'ecosine', day, fares: 500, fee: -125, cash: 0, tips: 0, salik: 0, payout: 375, payout_rows: 1 })),
    card: { on_cash: 0, on_pos: 0, days: [] } }));
  const un = driverMoney(S, PROF, { ...CTX, labelledTrips: 0, bookingsN: 84 });
  check('no booking records how it was paid: cash absent, saying so', /records how it was paid/.test(un.figs.cash.na || ''), j(un.figs.cash));
  const card = driverMoney(S, PROF, { ...CTX, labelledTrips: 80, bookingsN: 84 });
  check('labelled, none of it cash: AED 0.00, over the bookings it was measured over',
    card.figs.cash.text === 'AED 0.00' && /none of the 80 bookings with a payment method was paid in cash; 4 more record none/.test(card.figs.cash.note), card.figs.cash.note);
  /* REVERSION: drop the cashLabels branch and a supervisor's cash fares are
     described as "not paid in cash". */
  const sup = driverMoney(S, PROF, { ...CTX, labelledTrips: 38, bookingsN: 38, cashLabels: [{ label: 'Card on the driver’s machine', n: 29 }, { label: 'Cash to a supervisor', n: 9 }] });
  check('cash-like labels that are not cash in hand: AED 0.00, naming them, never "not paid in cash"',
    sup.figs.cash.text === 'AED 0.00' && /29 Card on the driver’s machine, 9 Cash to a supervisor: none of it stayed with the driver/.test(sup.figs.cash.note), sup.figs.cash.note);
}
{
  const st = statementState(assembleDriver(parts()), PROF, CTX);
  check('statementState: a statement with money is a statement', st.ok && !st.published);
}

console.log('\n6 · every tab that shows this driver’s money reads it here');
{
  /* The browser half is test/driver_tabs_agree.test.mjs. This holds the
     wiring, so a tab that quietly went back to its own tiles fails here
     first. */
  const src = readFileSync(new URL('../api/public/driver.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const led = readFileSync(new URL('../api/public/driverledger.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const bodyOf = (n) => { const a = src.indexOf(`async function ${n}(`); return src.slice(a, src.indexOf('\nasync function ', a + 10)); };
  for (const n of ['tabOverview', 'tabEarnings']) check(`${n} draws driverMoney’s figures`, /readDriverMoney\(/.test(bodyOf(n)), n);
  check('the Money tab draws them too', /readDriverMoney\(/.test(led));
  check('no tab builds a money tile of its own', !/moneytiles\.js|actualearnings\.js/.test(src));
  check('the "no money figure" banner counts the statement too', /statementCarriesMoney\(/.test(src));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
