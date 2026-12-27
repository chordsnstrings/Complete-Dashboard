/* THE AUDIT TRAIL FOOTS, AND NO KIND OF MONEY IS ADDED TO ANOTHER (2026-12-25).
   ─────────────────────────────────────────────────────────────────────
   "Provider statements" printed AED 4,860,358.90 as "credited": fares, payouts,
   the lines inside those payouts and Yango's ledger in one sum. "Where each
   figure came from" could trace 13% of its own headline. This file holds the
   arithmetic of both pages on small answers, and the names they share.

   TAKEN OUT, AND WATCHED FAIL (2026-12-25):
     · receipts.js kindSum without its `has(kind)` test: check 3;
     · receipts.js countedOf returning the whole amount of a part-replaced
       statement: check 2;
     · provenance.js trail() without Uber's VAT line: check 6;
     · provenance.js feedRows giving a sum to a feed that repeats its days:
       check 9;
     · where_money_routes.js counting a fleet and a day as a day: check 12;
     · a feed taken out of statement_feeds.js: check 10. */
import { readFileSync } from 'node:fs';
import { byFeed, kindSum, replacedBy } from '../api/public/receipts.js';
import { trail, feedRows, termOf } from '../api/public/provenance.js';
import { feedOf, KIND, ledgerName } from '../api/public/statement_feeds.js';
import { T } from '../api/public/terms.js';
import { assembleWhere } from '../api/where_money_routes.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const num = (t) => (t == null ? null : Number(String(t).replace('−', '-').replace(/[^\d.-]/g, '')));
const near = (a, b) => Math.abs(a - b) < 0.011;

console.log('\nthe list of statements');
const R = (o) => ({ platform: 'uber', fleet_id: 'ecosine', days: 1, is_daily: true, rows_seen: 5, superseded: false, superseded_amount: null, ...o });
const week = R({ source: 'uber_graphql_breakdown', kind: 'payout', period_start: '2026-12-14', period_end: '2026-12-20', days: 7, is_daily: false, amount: '700.00', counted_amount: '700.00' });
const day = R({ source: 'uber_graphql_breakdown', kind: 'payout', period_start: '2026-12-16', period_end: '2026-12-16', amount: '100.00', superseded: true, superseded_amount: '100.00', counted_amount: null });
const part = R({ source: 'uber_graphql_breakdown', kind: 'payout', period_start: '2026-12-21', period_end: '2026-12-21', amount: '90.00', superseded_amount: '15.00', counted_amount: '75.00' });
const lines = R({ source: 'uber_components', kind: 'component', period_start: '2026-12-14', period_end: '2026-12-20', days: 7, is_daily: false, amount: '2400.00', counted_amount: '2400.00' });
const fareU = R({ source: 'uber_trips', kind: 'fare', period_start: '2026-12-16', period_end: '2026-12-16', amount: '1000.00', counted_amount: '1000.00' });
const fareH = R({ source: 'hotel_trip_report', platform: 'hotel', kind: 'fare', period_start: '2026-12-16', period_end: '2026-12-16', amount: '50.00', counted_amount: '50.00' });
const all = [week, day, part, lines, fareU, fareH];
{
  const f = byFeed(all), pay = f.find((x) => x.kind === 'payout');
  check('1. one row a feed, the fares first', f.map((x) => x.source).join() === 'uber_trips,hotel_trip_report,uber_graphql_breakdown,uber_components', f.map((x) => x.source).join());
  check('2. a replaced statement is not counted, and one replaced in part counts for the rest', pay.amount === 775 && pay.replaced === 115 && pay.replaced_n === 1, JSON.stringify([pay.amount, pay.replaced, pay.replaced_n]));
  check('3. the fares have a sum; the lines inside a payout have none, whoever asks', kindSum(all, 'fare') === 1050 && kindSum(all, 'component') === null && f.find((x) => x.kind === 'component').amount === null);
  check('…and a kind nobody sent is absent, not zero', kindSum(all, 'ledger') === null);
  check('4. a replaced day names the week that replaced it', replacedBy(day, all) === week && replacedBy(week, all) === null);
  check('5. the length of every period is said', pay.periods === '1 for one week, 2 for one day', pay.periods);
}

console.log('\nthe trail to Net Revenue');
const inc = { net_revenue: 1000.5, by_day: [{ day: '2026-12-25', uber_awaiting: 40 }], by_platform: [
  { platform: 'bolt', gross_revenue: 100, platform_commission: -30, commission_parts: null, tips: 2, tolls: 3.5, refunds: null, net_revenue: 75.5, basis: 'Bolt’s own orders' },
  { platform: 'uber', gross_revenue: 1100, platform_commission: -270, commission_parts: { service_fee: -255, vat_on_fee: -15 }, tips: 5, tolls: null, refunds: 40, net_revenue: 875, basis: 'Uber’s fee per trip' },
  { platform: 'hotel', gross_revenue: 50, platform_commission: 0, commission_parts: null, tips: null, tolls: null, refunds: null, net_revenue: 50, basis: 'the hotel’s fares' }] };
{
  const t = trail(inc), subs = t.filter((l) => l.kind === 'sub');
  const parts = (i) => { const from = t.indexOf(subs[i]) + 1; const to = i + 1 < subs.length ? t.indexOf(subs[i + 1]) : t.length - 1; return t.slice(from, to).reduce((a, l) => a + (num(l.value) || 0), 0); };
  check('6. every platform’s lines add up to its Net Revenue', subs.length === 3 && subs.every((s, i) => near(parts(i), num(s.value))), JSON.stringify(t.map((l) => [l.kind, l.label, l.value])));
  check('7. and the platforms to the page’s, which is the Income Statement’s own', near(subs.reduce((a, s) => a + num(s.value), 0), 1000.5) && num(t.at(-1).value) === 1000.5 && t.at(-1).label === T.NET_REVENUE, JSON.stringify(t.at(-1)));
  check('8. the estimate is on Uber’s line, with its day', /Of it AED 40\.00 is an estimate: Uber has not filed 25 Dec/.test(subs[0].note), subs[0].note);
  check('…and no line is a feed’s code name', !/_/.test(JSON.stringify(t.map((l) => [l.label, l.note]))));
  const gone = trail({ ...inc, net_revenue: null, net_revenue_absent_reason: 'Bolt is not measured', by_platform: [{ ...inc.by_platform[0], platform_commission: null, net_revenue: null, absent_reason: 'no Bolt fee yet' }] });
  check('…and what is not measured is its reason, never AED 0.00', gone[0].na === 'no Bolt fee yet' && gone.at(-1).na && !/AED 0\.00/.test(JSON.stringify(gone)), JSON.stringify(gone));
}

console.log('\nthe feeds');
{
  const S = (o) => ({ fleet_id: 'ecosine', rows_seen: 10, reported_days: 10, period_rows: 0, restated_rows: 0, max_period_days: 1, drivers: 2, ...o });
  const rows = feedRows({ rows: [S({ source: 'uber_trips', platform: 'uber', kind: 'fare', amount: '700' }), S({ source: 'uber_trips', platform: 'uber', fleet_id: 'egari', kind: 'fare', amount: '400' }),
    S({ source: 'uber_graphql_breakdown', platform: 'uber', kind: 'payout', amount: '900', restated_rows: 4, max_period_days: 7 }), S({ source: 'uber_components', platform: 'uber', kind: 'component', amount: '2400', max_period_days: 7 }),
    S({ source: 'yango_park_ledger', platform: 'yango', kind: 'ledger', amount: '20' })] }, inc);
  const by = Object.fromEntries(rows.map((r) => [r.source, r]));
  check('9. a feed that repeats its days, or lists totals beside parts, has no sum, and says what it sent', by.uber_graphql_breakdown.amount === null && /it sent AED 900\.00, but 4 of its 10 figures/.test(by.uber_graphql_breakdown.why)
    && by.uber_components.amount === null && /no sum/.test(by.uber_components.why), JSON.stringify([by.uber_graphql_breakdown, by.uber_components]));
  check('…both fleets are one row, and Uber’s fleet statement is a row too', by.uber_trips.amount === 1100 && rows.length === 5 && by.uber_fleet_statement.amount === 30, JSON.stringify(rows.map((r) => [r.source, r.amount])));
  check('…used first, in words', rows.map((r) => r.used).join() === 'Yes,Yes,In part,No,No', rows.map((r) => r.used).join());
  /* Every feed and kind the rollup writes has its name here. */
  const src = readFileSync(new URL('../src/rollup.js', import.meta.url), 'utf8');
  const wrote = [...new Set([...src.slice(src.indexOf('INSERT INTO money_event')).matchAll(/'((?:uber|bolt|yango|hotel|statement)_[a-z_]+)'/g)].map((m) => m[1]))].filter((x) => /trips|orders|report|history|breakdown|summary|payments|ledger|import/.test(x));
  check('10. every feed the store writes has a plain name and an answer to "used?"', wrote.length >= 7 && [...wrote, 'uber_trips', 'uber_components'].every((x) => feedOf(x).used !== 'Not known'), JSON.stringify([wrote, wrote.filter((x) => feedOf(x).used === 'Not known')]));
  check('…a new one is said to be new', feedOf('careem_statement').used === 'Not known' && feedOf('careem_statement').name === 'Careem statement');
  check('…and every kind', ['fare', 'payout', 'component', 'ledger', 'statement'].every((k) => KIND[k]?.holds));
}

console.log('\nthe platforms’ own names');
{
  const u = (category) => termOf({ source: 'uber_components', category }), y = (category) => termOf({ source: 'yango_park_ledger', category });
  check('11. each name goes to the line of the statement it belongs to', u('little_fare') === T.GROSS_REVENUE && u('tax_on_service_fee') === T.PLATFORM_COMMISSION && u('toll') === T.REFUNDS && u('cash_collected') === T.CASH_FARES
    && y('cash_collected') === T.GROSS_REVENUE && y('card_toll_road') === T.TOLLS && y('platform_ride_fee') === T.PLATFORM_COMMISSION && /subtotal/.test(u('your_earnings')) && u('something_new') === 'Other');
  check('…and Yango’s fixed fee is nobody’s revenue: the rider pays it on top', /rider pays it/.test(y('platform_mandatory_fee')) && ledgerName('platform_mandatory_fee') === 'Yango’s fixed fee a trip');
}

console.log('\nthe days not on Uber’s statement');
{
  const open = ['ecosine', 'egari'].map((fleet) => ({ fleet, day: '2026-12-08', fares: 100, fee: -25, cash: 10, st: null, nextOpening: null }));
  const w = assembleWhere({ from: '2026-12-08', to: '2026-12-08', today: '2026-12-08', uberDays: open, wireDays: new Map() });
  const said = JSON.stringify([w.top.by_platform.find((b) => b.platform === 'uber').basis, w.places]);
  check('12. one open day of both fleets is 1 day, not 2', /1 day not on it is valued/.test(said) && /estimate: 1 day valued/.test(said) && !/2 days/.test(said), said.slice(0, 400));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
