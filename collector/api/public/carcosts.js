/* WHAT A CAR COSTS, AND WHY A LINE IS EMPTY — read by Revenue per car and
   driver and by Vehicles, so the two pages give one reason for one gap.
   ──────────────────────────────────────────────────────────────────────────
   Both pages used to say that no cost feed reaches the product. That was
   false: PowerDrive charging is held per car (AED 99,298.73 on 88 cars in the
   thirty days the audit of 2026-12-19 read), and garage work is held per
   visit. What is still not recorded says so, in the Income Statement's own
   words (cost_of_revenue lines: driver_pay, salik_paid). Lease, insurance and
   garage work are recorded since Stage 3 and joined car by car on Vehicle
   costs and Profit per car: these two pages point there. */
import { money, countOf } from './ui.js';
import { unread } from './access.js';
import { T } from './terms.js';
import { state, href } from './data.js';

/** PowerDrive charging on the given plates: { spent, cars } or { na }. */
export function chargingOn(ch, plates, { platform = state.platform } = {}) {
  if (platform) return { na: 'charging is a cost of the car, not of one platform, so it is not split by platform' };
  if (!ch) return { na: 'the charging record did not load' };
  const cars = (ch.vehicles || []).filter((v) => plates.has(v.plate) && v.cost != null);
  if (!cars.length) return { na: ch.why || 'no PowerDrive charge was put on a car in these dates' };
  return { spent: cars.reduce((a, v) => a + Number(v.cost), 0), cars: cars.length };
}

/** The statement lines after charging, over `days` car-days (1 = the whole amount). */
export function otherCostLines(inc, days = 1) {
  const line = (label, key) => {
    const l = (inc?.cost_of_revenue?.lines || []).find((x) => x.key === key);
    return l?.value != null && days > 0
      ? { label, value: money(-Math.abs(Number(l.value)) / days), note: `for the whole fleet${l.note ? `: ${l.note}` : ''}` }
      : { label, na: l?.absent_reason || (inc ? 'not recorded for these dates' : unread('/api/finance/income-statement', 'the Income Statement did not load, so its reason is not here')) };
  };
  return [
    line(`Less ${T.DRIVER_PAY.toLowerCase()}`, 'driver_pay'),
    line('Less Salik the fleet pays', 'salik_paid'),
    { label: 'Less lease, insurance and garage work', na: 'on Vehicle costs and Profit per car, car by car. Not taken off here' },
  ];
}
/** Where the rest of a car's costs are: one sentence with its links, for an absence band (html). */
export const carCostsElsewhere = () => `Lease, insurance and garage work are on <a href="${href('vehicle-costs')}">Vehicle costs</a>; <a href="${href('profit-car')}">Profit per car</a> takes every cost off, car by car.`;
export const chargingNote = (c) => `${money(c.spent)} of PowerDrive charging on ${countOf(c.cars, 'car')}, VAT included`;
