/* WHAT A CAR COSTS, AND WHY A LINE IS EMPTY — read by Revenue per car and
   driver and by Vehicles, so the two pages give one reason for one gap.
   ──────────────────────────────────────────────────────────────────────────
   Both pages used to say that no cost feed reaches the product. That was
   false: PowerDrive charging is held per car (AED 99,298.73 on 88 cars in the
   thirty days the audit of 2026-12-19 read), and garage work is held per
   visit. What is still not recorded says so, in the Income Statement's own
   words (cost_of_revenue lines: driver_pay, salik_paid). */
import { money, countOf } from './ui.js';
import { T } from './terms.js';
import { state } from './data.js';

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
      : { label, na: l?.absent_reason || (inc ? 'not recorded for these dates' : 'the Income Statement did not load, so its reason is not here') };
  };
  return [
    line(`Less ${T.DRIVER_PAY.toLowerCase()}`, 'driver_pay'),
    line('Less Salik the fleet pays', 'salik_paid'),
    { label: 'Less garage work', na: 'held per visit on Garage, not joined to this page yet' },
    { label: 'Less lease and insurance', na: 'not recorded in FleetMirror' },
  ];
}
export const chargingNote = (c) => `${money(c.spent)} of PowerDrive charging on ${countOf(c.cars, 'car')}, VAT included`;
