/* THE EARNINGS TAB'S AT A GLANCE ADDS UP, AND SAYS WHY WHERE IT CANNOT
   (FIX-STATUS WTM1b).
   ═══════════════════════════════════════════════════════════════════════════
   api/public/earnglance.js turns /api/driver/money-statement into the tab's
   two money rows and its check line. What it promises, each held here on
   the route's own arithmetic (assembleDriver, api/where_money_routes.js)
   rather than on hand-typed answers, so a change to either side shows:

     1. THE ROWS ADD UP. Riders paid + platform fees (signed) + tips, tolls
        and adjustments = Earned, and the check line's terms — bank by the
        platforms, cash collected, not paid yet, and the hotel's lines and
        Unexplained where not nought — sum to the same Earned.
     2. EARNED IS THE STATEMENT'S (D6): every platform's fee off, the figure
        the Money tab prints — not driver_day.money, which leaves Bolt before
        its commission on a day no statement was filed.
     3. A FIGURE THAT IS NOT MEASURED IS ABSENT WITH ITS TRUE REASON, never
        AED 0.00: no person; a read that failed; no line at all; lines of
        noughts nobody published; bookings that carry no fare; a commission
        not measured; cash over bookings nobody labelled.

   Synthetic data only. Each block names the reversion that proves it. */
import { readFileSync } from 'node:fs';
import { assembleDriver, addDays, payMonday } from '../api/where_money_routes.js';
import { earnGlance, statementState } from '../api/public/earnglance.js';
import { money } from '../api/public/ui.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const j = (x) => JSON.stringify(x).slice(0, 400);
const num = (s) => Number(String(s).replace(/[^\d.\u2212-]/g, '').replace('\u2212', '-'));
const tile = (list, label) => list.find((t) => t.label === label);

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
const CTX = { k: K, worked: true, bookingsN: 300, labelledTrips: 300, lastWorked: null, moneyHref: '#driver/p401/money' };

console.log('\n1 · the rows add up, on the route\u2019s own arithmetic');
{
  const S = assembleDriver(parts());
  const G = earnGlance(S, PROF, CTX);
  const v = (l) => num(tile(G.earned, l).value);
  check('Riders paid + Platform fees + Tips + Tolls = Earned',
    Math.abs(v('Gross Revenue') + v('Platform Commission') + v('Tips') + v('Tolls (Salik)') - v('Net Revenue')) < 0.015,
    j(G.earned.map((t) => [t.label, t.value])));
  check('…Earned is the statement\u2019s earned, to the fils', tile(G.earned, 'Net Revenue').value === money(S.earned), tile(G.earned, 'Net Revenue').value);
  check('…and Earned is the one hero', G.earned.filter((t) => t.hero).map((t) => t.label).join() === 'Net Revenue');
  /* REVERSION: drop any one of the four `extra` terms from the check line
     (card_on_pos, supervisor, owed_hotels, unexplained) and the sum fails. */
  const figs = [...G.check.matchAll(/<b class="num">([^<]+)<\/b>/g)].map((m) => num(m[1]));
  const total = figs.pop();
  check('the check line\u2019s terms sum to the Earned it closes on', Math.abs(figs.reduce((a, b) => a + b, 0) - total) < 0.015
    && total === num(money(S.earned)), j([figs, total]));
  check('…naming the hotel\u2019s card-machine fares, the supervisor\u2019s cash and the room charges where not nought',
    /hotel fares paid on the driver\u2019s card machine/.test(G.check) && /cash a supervisor took at the hotel/.test(G.check)
    && /owed by hotels/.test(G.check), G.check);
  check('…every figure in it marked as a figure, so the Arkiv prose fold keeps it on the face',
    (G.check.match(/<b class="num">/g) || []).length >= 4);
  const bank = num(tile(G.reached, 'Paid to the bank by platforms').value);
  check('Paid to the bank by platforms is Uber\u2019s and Bolt\u2019s transfers only, not the card machine',
    Math.abs(bank - (S.places.bank.parts.uber + S.places.bank.parts.bolt)) < 0.005 && bank < S.places.bank.value, j([bank, S.places.bank]));
  check('Cash collected by the driver is what they collected, before card and hand-ins',
    tile(G.reached, 'Cash collected by the driver').value === money(S.places.driver.collected));
  check('Not paid yet is what the platforms still owe', tile(G.reached, 'Not paid yet by platforms').value === money(S.places.owed_platforms.value));
  const link = tile(G.reached, 'Where it is now');
  check('the fourth tile opens the Money tab', link.to === '#driver/p401/money' && link.who === false, j(link));
}

console.log('\n2 · Earned takes every platform\u2019s fee off (D6)');
{
  /* REVERSION: read Earned from k.day_money (the old Net earnings) and this
     reads AED 99,999.00. */
  const S = assembleDriver(parts());
  const G = earnGlance(S, PROF, CTX);
  const bolt = S.by_platform.find((r) => r.platform === 'bolt');
  check('Bolt is in Earned after its commission', bolt.earned === bolt.riders_paid + bolt.fee && bolt.fee < 0, j(bolt));
  check('…and Earned is not driver_day.money', tile(G.earned, 'Net Revenue').value !== money(K.day_money));
  check('…and its sub-line says how it differs from the money tile on the Overview tab',
    /every platform\u2019s Platform Commission/.test(tile(G.earned, 'Net Revenue').sub) && /Overview tab leaves Bolt and Yango before their commission/.test(tile(G.earned, 'Net Revenue').sub));
}

console.log('\n3 · absent, with the true reason, never nought');
const MONEY = ['Gross Revenue', 'Platform Commission', 'Tips', 'Tolls (Salik)', 'Net Revenue',
  'Paid to the bank by platforms', 'Cash collected by the driver', 'Not paid yet by platforms'];
const allAbsent = (G) => MONEY.every((l) => (tile([...G.earned, ...G.reached], l) || {}).value === '\u2014');
{
  /* REVERSION: drop the person_id test at the top of statementState and the
     tab reads the (absent) statement as figures. */
  const G = earnGlance(null, { person_id: null }, CTX);
  check('no person: every money tile is absent', allAbsent(G), j([...G.earned, ...G.reached].map((t) => [t.label, t.value])));
  check('…Earned says why in full: the account is not placed on a person yet',
    /^this account is not placed on a person yet, so it has no money statement/.test(tile(G.earned, 'Net Revenue').sub), tile(G.earned, 'Net Revenue').sub);
  check('…the others say so in short, never a bare dash', MONEY.every((l) => /not placed on a person yet/.test(tile([...G.earned, ...G.reached], l).sub)));
  check('…no check line, and the Money tab link stays', G.check === null && !!tile(G.reached, 'Where it is now').to);
}
{
  const G = earnGlance({ _err: new Error('503 Service Unavailable') }, PROF, CTX);
  check('a failed read: absent, saying the read failed and how', allAbsent(G) && /could not be read \(503 Service Unavailable\)/.test(tile(G.earned, 'Net Revenue').sub));
  /* REVERSION: drop the WithheldError branch and a role's refusal reads as
     a read that failed. */
  const w = new Error('Not shown to your role.'); w.name = 'WithheldError';
  const R = earnGlance({ _err: w }, PROF, CTX);
  check('a role refused the statement: absent, saying so — not "could not be read"', allAbsent(R)
    && tile(R.earned, 'Net Revenue').sub === 'the money statement is not shown to your role' && !/could not be read/.test(tile(R.earned, 'Net Revenue').sub), tile(R.earned, 'Net Revenue').sub);
  /* REVERSION: drop revHeld and the nulled fields sum to Riders paid AED
     0.00 and "what Uber kept is not measured". */
  const S = assembleDriver(parts());
  const shaped = { ...S, _withheld: { REV: '' }, by_platform: S.by_platform.map((r) => ({ ...r, riders_paid: null, fee: null })) };
  const H = earnGlance(shaped, PROF, CTX);
  check('revenue withheld from the role: riders paid and fees absent with THAT reason, Earned and the rest stand',
    tile(H.earned, 'Gross Revenue').value === '\u2014' && /not shown to your role/.test(tile(H.earned, 'Gross Revenue').sub)
    && tile(H.earned, 'Platform Commission').value === '\u2014' && /not shown to your role/.test(tile(H.earned, 'Platform Commission').sub)
    && tile(H.earned, 'Net Revenue').value === money(S.earned) && !!H.check, j(H.earned.map((t) => [t.value, t.sub.slice(0, 40)])));
}
{
  const G = earnGlance({ person_id: 401, absent_reason: 'no account is held by this person, so there is nothing to state' }, PROF, CTX);
  check('the route\u2019s own reason is the reason', allAbsent(G) && tile(G.earned, 'Net Revenue').sub === 'no account is held by this person, so there is nothing to state');
}
{
  /* NO LINE AT ALL. assembleDriver over nothing answers earned 0 (the sum
     of an empty list). REVERSION: let statementState return ok for an empty
     by_platform and Earned reads AED 0.00 for a driver who did not work. */
  const S = assembleDriver(parts({ uberDays: [], others: [], cashDays: [], hotel: null, card: { on_cash: 0, on_pos: 0, days: [] } }));
  check('(the route does answer earned 0 over nothing)', S.earned === 0 && S.by_platform.length === 0, j(S));
  const quiet = earnGlance(S, PROF, { ...CTX, k: { trips: 0, bookings: 0 }, worked: false, bookingsN: 0, labelledTrips: 0, lastWorked: '2026-03-29T16:02:28Z' });
  check('did not work: absent, the wider fact, and when they last worked', allAbsent(quiet)
    && /^no booking of any kind in this window/.test(tile(quiet.earned, 'Net Revenue').sub) && /last trip was/.test(tile(quiet.earned, 'Net Revenue').sub), tile(quiet.earned, 'Net Revenue').sub);
  const busy = earnGlance(S, PROF, { ...CTX, k: { trips: 84, bookings: 84, priced_trips: 0 }, bookingsN: 84 });
  check('worked, nothing carries an amount: absent, saying so', allAbsent(busy) && /not one of their 84 bookings in this window carries an amount/.test(tile(busy.earned, 'Net Revenue').sub));
}
{
  /* LINES OF NOUGHTS. A booking with no fare is a key, so the route pushes
     an Uber line of 0s. REVERSION: treat any line as a measurement and this
     prints AED 0.00 for work nobody priced. */
  const zeros = assembleDriver(parts({ uberDays: DAYS.map((day) => ({ fleet: 'ecosine', day, fares: 0, fee: 0, cash: 0, tips: 0, salik: 0, payout: 0, payout_rows: 0 })),
    others: [], cashDays: [], hotel: null, card: { on_cash: 0, on_pos: 0, days: [] } }));
  check('(the route does answer a line of noughts)', zeros.by_platform.length === 1 && zeros.earned === 0, j(zeros.by_platform));
  const G = earnGlance(zeros, PROF, { ...CTX, k: { trips: 0, bookings: 0, day_money: null }, worked: false, bookingsN: 0, labelledTrips: 0 });
  check('noughts nobody published: absent', allAbsent(G), j(G.earned.map((t) => t.value)));
  const P = earnGlance(zeros, PROF, { ...CTX, k: { trips: 0, bookings: 0, day_money: 0 }, worked: false, bookingsN: 0, labelledTrips: 0 });
  check('noughts the platforms PUBLISHED (driver_day.money 0): Earned AED 0.00, said as published',
    tile(P.earned, 'Net Revenue').value === 'AED 0.00' && /filed for these dates, at nought/.test(tile(P.earned, 'Gross Revenue').sub), j(P.earned));
  check('…but cash over no booking is still not measured', tile(P.reached, 'Cash collected by the driver').value === '\u2014'
    && /no booking of any kind/.test(tile(P.reached, 'Cash collected by the driver').sub));
}
{
  /* NO FARE ON ANY BOOKING, money elsewhere: Uber filed tips and paid out,
     the bookings carry no fare. REVERSION: drop `noFare` and Riders paid
     reads AED 0.00 beside an Uber statement that reports AED 1,200.00. */
  const S = assembleDriver(parts({ uberDays: DAYS.slice(0, 5).map((day) => ({ fleet: 'ecosine', day, fares: 0, fee: 0, cash: 0, tips: 6, salik: 0, payout: 172, payout_rows: 1 })),
    others: [], cashDays: [], hotel: null, card: { on_cash: 0, on_pos: 0, days: [] } }));
  const G = earnGlance(S, PROF, { ...CTX, k: { trips: 40, bookings: 40, priced_trips: 0, statement_fares: 1200, statement_fare_periods: 1 }, bookingsN: 40, labelledTrips: 40 });
  check('no fare: riders paid, the fees, Earned and what is owed are absent', ['Gross Revenue', 'Platform Commission', 'Net Revenue'].every((l) => tile(G.earned, l).value === '\u2014')
    && tile(G.reached, 'Not paid yet by platforms').value === '\u2014', j(G.earned.map((t) => t.value)));
  check('…riders paid names the Uber statement\u2019s own fare line', /reports AED 1,200\.00 of fares over 1 period/.test(tile(G.earned, 'Gross Revenue').sub), tile(G.earned, 'Gross Revenue').sub);
  check('…while the tips and the transfers, measured, stand', tile(G.earned, 'Tips').value === 'AED 30.00'
    && tile(G.reached, 'Paid to the bank by platforms').value === money(S.places.bank.parts.uber) && G.check === null);
}
{
  /* A COMMISSION NOT MEASURED: the route nulls Bolt's fee and Earned. */
  const S = assembleDriver(parts({ commission: { bolt: { measured: false }, yango: { measured: true } } }));
  const G = earnGlance(S, PROF, CTX);
  check('Bolt\u2019s commission not measured: Platform fees and Earned absent with the route\u2019s reason, no check line',
    tile(G.earned, 'Platform Commission').value === '\u2014' && /what Bolt kept is not measured/.test(tile(G.earned, 'Platform Commission').sub)
    && tile(G.earned, 'Net Revenue').value === '\u2014' && /what Bolt kept is not measured/.test(tile(G.earned, 'Net Revenue').sub) && G.check === null, j(G.earned));
  check('…riders paid still stands', tile(G.earned, 'Gross Revenue').value === money(S.by_platform.reduce((a, r) => a + r.riders_paid, 0)));
}
{
  /* CASH: a nought over bookings nobody labelled is not a measurement; over
     labelled bookings none of which was cash it is. */
  const S = assembleDriver(parts({ others: [], cashDays: [], hotel: null, uberDays: DAYS.map((day) => ({ fleet: 'ecosine', day, fares: 500, fee: -125, cash: 0, tips: 0, salik: 0, payout: 375, payout_rows: 1 })),
    card: { on_cash: 0, on_pos: 0, days: [] } }));
  const un = earnGlance(S, PROF, { ...CTX, labelledTrips: 0, bookingsN: 84 });
  check('no booking records how it was paid: cash absent, and no check line printing a nought for it',
    tile(un.reached, 'Cash collected by the driver').value === '\u2014' && /records how it was paid/.test(tile(un.reached, 'Cash collected by the driver').sub) && un.check === null);
  const card = earnGlance(S, PROF, { ...CTX, labelledTrips: 80, bookingsN: 84 });
  check('labelled, none of it cash: AED 0.00, over the bookings it was measured over',
    tile(card.reached, 'Cash collected by the driver').value === 'AED 0.00'
    && /none of the 80 bookings in this window whose payment method was recorded was paid in cash — the other 4 record no method/.test(tile(card.reached, 'Cash collected by the driver').sub), tile(card.reached, 'Cash collected by the driver').sub);
  /* REVERSION: drop the cashLabels branch and a supervisor's cash fares are
     described as "not paid in cash". */
  const sup = earnGlance(S, PROF, { ...CTX, labelledTrips: 38, bookingsN: 38, cashLabels: [{ label: 'pos-driver', n: 29 }, { label: 'cash-supervisor', n: 9 }] });
  check('cash-like labels that are not cash in hand: AED 0.00, naming them, never "not paid in cash"',
    tile(sup.reached, 'Cash collected by the driver').value === 'AED 0.00'
    && /none of these bookings was cash in the driver’s hand: 29 pos-driver, 9 cash-supervisor/.test(tile(sup.reached, 'Cash collected by the driver').sub)
    && !/was paid in cash/.test(tile(sup.reached, 'Cash collected by the driver').sub), tile(sup.reached, 'Cash collected by the driver').sub);
}
{
  const st = statementState(assembleDriver(parts()), PROF, CTX);
  check('statementState: a statement with money is a statement', st.ok && !st.published);
}

console.log('\n4 · the tab draws these, and only these, as its money');
{
  /* The browser half is test/arkiv_people.test.mjs and
     test/earnings_breakdown_ui.test.mjs. This holds the wiring, so a page
     that quietly went back to its own tiles fails here first. REVERSION:
     restore the old EARN_TILES block (git show HEAD~:collector/api/public/driver.js). */
  const src = readFileSync(new URL('../api/public/driver.js', import.meta.url), 'utf8');
  const a = src.indexOf('async function tabEarnings(');
  const body = src.slice(a, src.indexOf('\nasync function ', a + 10)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check('tabEarnings reads the money statement, by person', /qAll\('\/api\/driver\/money-statement', \{ person: prof\.person_id \}\)/.test(body));
  check('…and lays out earnGlance\u2019s rows', /earnGlance\(S, prof,/.test(body) && /'What they earned', G\.earned/.test(body) && /'How the earnings reached the fleet', G\.reached/.test(body));
  check('…the old money tiles are gone from it', !/label: '(Gross revenue|Bank collection|Cash trips \(including POS\)|POS payments|Cash in hand)'/.test(body)
    && !/actualEarningsTile\(/.test(body), (body.match(/label: '(Gross revenue|Bank collection|Cash trips[^']*|POS payments|Cash in hand)'/) || [''])[0]);
  check('…and the "no money figure" banner counts the statement too', /moneyMeasured = [^;]*statementCarriesMoney\(S, prof/.test(body));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
