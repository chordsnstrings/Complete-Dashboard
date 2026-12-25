/* THE FINANCE STATEMENTS ADD UP, AND NO REPORT PAGE HOLDS A FORM (2026-12-25).
   ─────────────────────────────────────────────────────────────────────
   api/public/finlines.js draws the statements of #finance and #where. This
   file runs it on small answers and holds three promises of MASTER-PLAN
   Stage 3: every column of a statement adds up to its last line; a figure
   nobody filed is named and never printed as AED 0.00; and no report page
   carries a form or claims a bank check (the app reads no bank statement).

   TAKEN OUT, AND WATCHED FAIL (2026-12-25):
     · uberLines: `rows.filter((c) => c.amount != null)` → `rows`: check 3;
     · uberLines: a parent AND its parts added (tree.total → the sum of every
       line): check 1;
     · cashLines: the places printed without their sign: check 5b (check 5
       passed: its places are all above nothing, so 5b was added);
     · a <form> put back on where.js, and "paid into the bank" on
       payouts.js: the last two checks;
     · "incl. VAT" put in place of FARE_VAT's sentence: check 9. */
import { readFileSync } from 'node:fs';
import { uberLines, cashLines, incomeLines, weekOnWeek, bounded, FARE_VAT } from '../api/public/finlines.js';
import { assembleWhere } from '../api/where_money_routes.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const num = (t) => (t == null ? null : Number(String(t).replace('−', '-').replace(/[^\d.-]/g, '')));
const close = (a, b) => Math.abs(a - b) < 0.011;

console.log('\nUber’s weekly lines');
const c = (category, amount, parent = null) => ({ platform: 'uber', category, amount, parent, drivers: 3 });
const comp = [c('your_earnings', 800), c('fare', 1000, 'your_earnings'), c('service_fee', -200, 'your_earnings'),
  c('cash_collected', -300), c('refunds_expenses', 40), c('toll', 40, 'refunds_expenses'), c('airport_fee', null, 'refunds_expenses')];
{
  const { lines, unvalued } = uberLines(comp);
  const total = lines.at(-1);
  const top = lines.slice(0, -1).filter((l) => l.kind === 'sub' || !l.kind);
  check('1. a line and the parts inside it are never both added', close(num(total.value), 540), JSON.stringify(lines));
  check('2. the last line is a total and says so', total.kind === 'total' && /added up/.test(total.note));
  check('3. a line Uber filed with no amount is named, and is not AED 0.00', unvalued.length === 1 && !lines.some((l) => /AED 0\.00/.test(l.value || '')), JSON.stringify([unvalued, lines]));
  check('…and no code name reaches the reader', !JSON.stringify([lines.map((l) => [l.label, l.note]), unvalued]).includes('_') && top.length > 0, JSON.stringify([lines, unvalued]));
}
check('4. no line at all draws nothing', uberLines([]).lines.length === 0 && uberLines(null).lines.length === 0);

console.log('\nthe cash position');
const uberDays = ['2026-12-07', '2026-12-08'].map((day) => ({ fleet: 'ecosine', day, fares: 1000, fee: -250, cash: 120,
  st: { opening: 0, closing: 600, bank: 0, tips: 10, taxes: -12, refunds: 20 }, nextOpening: 600 }));
const w = assembleWhere({ from: '2026-12-07', to: '2026-12-08', today: '2026-12-25', uberDays,
  others: [{ platform: 'bolt', fleet: 'egari', day: '2026-12-08', fares: 200, off: 60, cash: 80 }], hotel: null, card: null });
{
  const lines = cashLines(w, { causes: 'below' });
  const subs = lines.filter((l) => l.kind === 'sub');
  const total = lines.find((l) => l.kind === 'total');
  check('5. the places in bold add up to Net Revenue, and to the answer’s own', close(subs.reduce((a, l) => a + (num(l.value) || 0), 0), num(total.value)) && close(num(total.value), w.top.earned),
    JSON.stringify(lines.map((l) => [l.kind, l.label, l.value, l.na])));
  const minus = cashLines({ places: [{ key: 'bank', label: 'Settled', value: 100 }, { key: 'unexplained', label: 'Not explained', value: -7 }], check: { cash_advanced: 3 }, top: { earned: 90 } });
  check('5b. a place below nothing, and what is taken off, keep their minus', close(minus.filter((l) => l.kind !== 'total').reduce((a, l) => a + (num(l.value) || 0), 0), 90), JSON.stringify(minus.map((l) => l.value)));
  check('6. a part not measured prints its reason and no figure', lines.filter((l) => l.na).every((l) => l.value == null && l.na.length > 10));
  check('7. it says no bank statement is read', lines.some((l) => l.label === 'Bank statement' && /not read by FleetMirror/.test(l.na)));
  check('8. AT MOST and AT LEAST are on the figure', bounded({ value: 5, at_most: true }) === 'at most AED 5.00' && bounded({ value: 5, at_least: true }) === 'at least AED 5.00');
}

check('9. nothing says a fare includes VAT: no platform states it', /No platform states a VAT part inside a fare/.test(FARE_VAT) && !/incl/i.test(FARE_VAT), FARE_VAT);

console.log('\nthe Income Statement');
{
  const inc = { gross_revenue: 100, platform_commission: -25, tips: 3, tolls: null, tolls_absent_reason: 'not filed', refunds: 2, net_revenue: 80, by_platform: [], by_day: [],
    charging: { value: 10 }, driver_pay: { value: null, absent_reason: 'no salary has been recorded' }, salik_paid: { value: null, absent_reason: 'no feed' },
    gross_profit: { value: null, absent_reason: 'driver pay is not measured, so Gross Profit is not either' } };
  const all = incomeLines(inc), from = incomeLines(inc, { fromNet: true });
  check('9. from Net Revenue down, the statement starts at Net Revenue', from[0].label === 'Net Revenue' && all.length > from.length && from.at(-1).label === 'Gross Profit', JSON.stringify(from.map((l) => l.label)));
  check('10. Gross Profit has its reason and no figure while a cost is not measured', from.at(-1).value == null && /driver pay is not measured/.test(from.at(-1).na), JSON.stringify(from.at(-1)));
}
check('11. a week is not compared with a week the dates do not hold', !weekOnWeek([{ day: '2026-12-01', net_revenue: 5 }], 'net_revenue', '2026-12-25')?.value);

console.log('\nthe seven report pages');
const SEVEN = ['finance.js', 'where.js', 'provenance.js', 'receipts.js', 'reconcile.js', 'payouts.js', 'charging.js'];
const src = (f) => readFileSync(new URL(`../api/public/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
for (const f of SEVEN) {
  const t = src(f);
  check(`${f}: no form on the page, and nothing is posted from it`, !/el\('(form|textarea)'|<form|entryForm|depositForm|drawReview|apiPost|method:\s*'POST'/.test(t));
  check(`${f}: no claim that a bank was checked`, !/(reached|into|in|to) the (fleet’s |fleet's )?bank\b(?! statement)/i.test(t), (t.match(/.{40}(reached|into|in|to) the (fleet’s |fleet's )?bank\b(?! statement).{20}/i) || [])[0]);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
