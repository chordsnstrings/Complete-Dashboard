/* A MONTH WITH DAYS IN IT, whatever day this runs (2027-01-01).
   ─────────────────────────────────────────────────────────────
   Some files check what a page says about a month under way: pay so far, who is
   behind the target. On a month's first days there is nothing of it to say, and
   they failed on 1 January with nothing wrong in the app. Importing this FIRST
   moves the clock back into the month before for this process (the practice
   server and PGlite included) and, through browser.mjs, for the browser's pages,
   on days 1 to 4 only; any other day it does nothing. Timers are not touched.
   What a page says ON the first day has its own checks: forecast_page,
   forecast_yoy, own_target. */
const day = new Date(Date.now() + 4 * 3600e3).getUTCDate();
export const shift = day <= 4 ? -(day + 4) * 864e5 : 0;
export const moveClock = (ms) => {
  const Real = globalThis.Date;
  globalThis.Date = class extends Real {
    constructor(...a) { a.length ? super(...a) : super(Real.now() + ms); }
    static now() { return Real.now() + ms; }
  };
};
if (shift) { moveClock(shift); globalThis.testClockShift = shift; }
