/* For a test whose people left, or whose bills are dated, "a few days ago" IN THIS
   MONTH: on the first days of one that is the month before, and the test is about
   something else. On those days its process lives on the 20th. Date alone is moved,
   the test's own database and its browser pages (browser.mjs) included; timers are not. First import of the file
   (docs/COVERAGE.md "A clock-shaped fault shows on two days a month"). */
const Real = Date; const HERE = 4 * 3600e3;
const day = new Real(Real.now() + HERE).getUTCDate();
if (day <= 5) {
  const off = (20 - day) * 864e5; globalThis.testClockShift = off;
  globalThis.Date = class extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + off); }
    static now() { return Real.now() + off; }
  };
}
