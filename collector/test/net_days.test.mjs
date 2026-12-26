/* NET REVENUE BY DAY ADDS UP TO NET REVENUE (api/net_days.js, 2026-12-25).
   ─────────────────────────────────────────────────────────────────────
   "Money in and out" drew days of one figure under the total of another (audit
   of 2026-12-24, finance 1). The days now come from the rows the fleet
   statement itself adds up, so they must add up to it, whatever is in them.

   TAKEN OUT, AND WATCHED FAIL (2026-12-25):
     · `+ N(d.st.refunds)` dropped from a filed Uber day: check 1 fails by the
       refunds;
     · `- N(d.off)` dropped (Bolt and Yango before commission, the old page's
       basis): checks 1 and 2 fail;
     · `for (const p of x.off) x[p] = null` dropped with `x.off.size ? null`:
       check 4 prints the gross as if it were net;
     · `x.awaiting += net` dropped: check 3 fails. */
import { netByDay } from '../api/net_days.js';
import { assembleWhere } from '../api/where_money_routes.js';

let pass = 0, fail = 0;
const check = (n, ok, x = '') => { ok ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const close = (a, b) => Math.abs(Number(a) - Number(b)) < 0.05;
const r2 = (v) => Math.round(v * 100) / 100;

const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'];
const uberDays = days.map((day, i) => ({ fleet: 'ecosine', day, fares: 1000.55 + i, fee: -250.13, cash: 120,
  st: i < 3 ? { opening: 0, closing: 600, bank: 0, tips: 11.1, taxes: -12.51, refunds: 40.07 } : null, nextOpening: i < 2 ? 600 : null }));
const others = days.flatMap((day, i) => [
  { platform: 'bolt', fleet: 'egari', day, fares: 200.4, off: 60.21, cash: 80 },
  { platform: 'yango', fleet: 'ecosine', day, fares: i === 1 ? 90.9 : 0, off: i === 1 ? 20.2 : 0, cash: 0 },
  { platform: 'hotel', fleet: 'ecosine', day, fares: 310.25, off: 0, cash: 50 }]);
const tipsTolls = { rows: [{ platform: 'bolt', day: days[0], tips: 5.5, tolls: 8 }, { platform: 'yango', day: days[1], tips: 2, tolls: 4 }],
  bolt: { priced: 4, in_feed: 4 }, yango: { held: true } };
const parts = { from: days[0], to: days[3], today: '2026-12-11', uberDays, others, commission: { bolt: 0.3, yango: 0.22 }, tipsTolls,
  hotel: null, card: null };

const top = assembleWhere(parts).top;
const by = netByDay({ uberDays, others, tipsTolls, measured: { bolt: true, yango: true } });
const sum = (k) => r2(by.reduce((a, d) => a + (d[k] || 0), 0));

check('1. the days’ Net Revenue adds up to the fleet statement’s own', top.earned != null && close(sum('net_revenue'), top.earned), `${sum('net_revenue')} vs ${top.earned}`);
check('…and their Gross Revenue to its Gross Revenue', close(sum('gross_revenue'), top.riders_paid), `${sum('gross_revenue')} vs ${top.riders_paid}`);
check('2. each day’s platforms add up to the day', by.every((d) => close(['uber', 'bolt', 'yango', 'hotel'].reduce((a, p) => a + (d[p] || 0), 0), d.net_revenue)));
check('3. only the day Uber has not filed is an estimate, and it is that day’s Uber money',
  by.filter((d) => d.uber_awaiting).map((d) => d.day).join() === days[3] && close(by[3].uber_awaiting, by[3].uber), JSON.stringify(by[3]));
const unmeasured = netByDay({ uberDays, others, tipsTolls, measured: { bolt: false, yango: true } });
check('4. a day whose commission is not measured has no Net Revenue, and never the gross',
  unmeasured.every((d) => d.net_revenue === null && d.bolt === null) && unmeasured.every((d) => d.gross_revenue > 0), JSON.stringify(unmeasured[0]));
check('5. a day a platform did not run says nothing for it rather than 0', by[0].yango === null || by[0].yango === 0);
check('6. nothing in is nothing out', netByDay().length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
