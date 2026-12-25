/* The collector's pass over pay: who had the car at each Salik crossing, then
   everybody's estimate (src/pay/estimate.js). After a roll-up, at most once in
   55 minutes: it reads nine weeks of trips, and nobody's month moves faster
   than that matters. */
import { makeNetSplit } from '../../api/net_split.js';
import { matchTolls } from '../toll_match.js';
import { log } from '../log.js';
import { F, W, addDays } from './facts.js';
import { payPass, payBacktest } from './estimate.js';

export const PAY_EVERY_MS = 55 * 60e3;
export const dubaiDay = (now = Date.now()) => new Date(now + 4 * 3600e3).toISOString().slice(0, 10);
let last = 0; let busy = false;
export async function payTick(q, { now = Date.now(), force = false } = {}) {
  if (busy || (!force && now - last < PAY_EVERY_MS)) return null;
  busy = true;
  try {
    const today = dubaiDay(now);
    const tolls = await matchTolls(q, { since: addDays(today, -62) });
    const done = await payPass({ q, netSplit: makeNetSplit({ q, F, W }), today });
    last = now;
    log.info('pay', 'estimates written', { months: done.map((d) => `${d.month.slice(0, 7)}:${d.people}`).join(' ') || 'none', crossings: tolls.looked });
    return done;
  } finally { busy = false; }
}
/** `node src/index.js pay-backtest [months]`: how often the range was right,
    on finished months. Long reads, so by hand and at night. */
export const payBacktestRun = (q, months = 6) => payBacktest({ q, netSplit: makeNetSplit({ q, F, W }), today: dubaiDay(), months });
