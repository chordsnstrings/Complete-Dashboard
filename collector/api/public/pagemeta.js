/* WHAT THE SHELL KNOWS ABOUT A PAGE BEFORE THE PAGE HAS LOADED.
   ─────────────────────────────────────────────────────────────────────────
   Pages load when they are opened (app.js PAGE_OF, 2026-10-27, FIX-STATUS
   LAZY). The header is drawn before the page is: it names the tab a detail
   page is on (#driver/<id>/earnings → "Earnings"), checks that a week in the
   address is a Monday, and points the Excel button at the month's workbook.
   Those few facts lived in the page modules, which kept driver.js (300 KB),
   vehicle.js, corporate.js, economics.js, performers.js and targetmonth.js
   in every first screen just so the header could read a list of tab names.
   They live here now, moved verbatim with their reasons; the page modules
   import them from here too, so there is still one copy of each. Nothing in
   this file may import a page module. */

/* `day` is deliberately NOT in this list. It is a destination reached by
   clicking a bar on Activity, not a seventh tab somebody picks cold — a tab
   labelled "Day" with no day chosen has nothing to show. */
export const DRIVER_TABS = [
  { id: 'overview', label: 'Overview', ic: '◱' },
  { id: 'activity', label: 'Activity', ic: '◷' },
  { id: 'territory', label: 'Territory', ic: '◍' },
  { id: 'earnings', label: 'Earnings', ic: '◈' },
  { id: 'quality', label: 'Quality', ic: '△' },
  /* Between Quality and Trips deliberately. Record is a reading of the same
     person over time rather than a new subject, so it sits after the panels
     that describe them and before the raw rows that evidence them. */
  { id: 'record', label: 'Record', ic: '◲' },
  /* AFTER RECORD AND BEFORE TRIPS. Money is a reading of this person, like
     Record, rather than a new subject — and it is read against what the tabs
     before it say they earned. It sits ahead of Trips for the same reason
     Record does: the raw rows evidence the readings, they are not one. */
  { id: 'money', label: 'Money', ic: '⊛' },
  /* What the driver himself earns of it: the pay engine's sum for one month,
     line by line, behind the same switch as Finance, Driver pay
     (api/pay_gate.js). After Money, because the base starts from Net Revenue. */
  { id: 'pay', label: 'Pay', ic: '◐' },
  { id: 'trips', label: 'Trips', ic: '▤' },
  /* LAST, and after Trips deliberately. Every tab before this one is built
     from records that NAME this person — a booking carries a driver id and the
     row is a fact. This one is built from journeys no booking explains, so
     every name on it is an inference drawn from the time and the custody
     record. It sits at the end because it is read after the record, against
     the record.

     Labelled "Unauthorized trips", the operator's own name for them and the
     one name on every page (the audit of 2026-12-24 found "Unexplained trips"
     here, "Unauthorized trips" in the menu and "who drove" on the phone). The
     name is about the journeys and never about the person, so the page says in
     its first line that a link is a rule and not proof. */
  { id: 'unauthorized', label: 'Unauthorized trips', ic: '◌' },
];

/* Fleet right now's own tabs (rightnow.js). */
export const RIGHT_NOW_TABS = [
  { id: 'list', label: 'List', ic: '▤' },
  { id: 'map', label: 'Map', ic: '◍' },
  { id: 'day', label: 'One car\u2019s day', ic: '◷' },
];

/* The Garage page's own tabs (garage.js). */
export const GARAGE_TABS = [
  { id: 'visits', label: 'Visits', ic: '⚒' },
  { id: 'repeats', label: 'Done twice', ic: '↻' },
  { id: 'costs', label: 'Costs', ic: '◈' },
  { id: 'garages', label: 'Garages', ic: '⌂' },
  { id: 'people', label: 'Who is responsible', ic: '◧' },
  { id: 'history', label: 'Old records', ic: '▤' },
];

export const VEHICLE_TABS = [
  { id: 'overview', label: 'Overview', ic: '◱' },
  { id: 'drivers', label: 'Drivers', ic: '◧' },
  { id: 'movement', label: 'Movement', ic: '◍' },
  { id: 'whereabouts', label: 'Where it was', ic: '◷' },
  { id: 'safety', label: 'Safety', ic: '△' },
  { id: 'garage', label: 'Garage', ic: '⚒' },
  { id: 'accidents', label: 'Accidents', ic: '⚠' },
  { id: 'compliance', label: 'Papers', ic: '❑' },
  { id: 'trips', label: 'Trips', ic: '▤' },
];

export const PROPERTY_TABS = [
  { id: 'overview', label: 'Overview', ic: '◱' },
  { id: 'guests', label: 'Passengers', ic: '◧' },
  { id: 'drivers', label: 'Drivers', ic: '◨' },
];

export const UNIT_TABS = [
  { id: 'overview', label: 'Revenue', ic: '◆' },
  { id: 'assets', label: 'Every car', ic: '▤' },
  { id: 'drivers', label: 'Every driver', ic: '◧' },
];

/* The week rides in the address — `#top-performers/<monday>` and
   `#performer/<id>/<monday>` — so a ranking of March can be linked, opened in
   a tab, and drilled into without snapping back to the current week. Only a
   MONDAY is honoured: the server treats whatever it is given as a week start,
   so a hand-typed Wednesday would rank a seven-day window aligned to nothing
   while every caption on the page still said "Monday to Sunday". */
export const isWeek = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '')
  && new Date(`${v}T12:00:00Z`).getUTCDay() === 1;

/* ONE NAME FOR A WEEK. Three pages named the same seven days three ways: "Dec
   14, 2026 - Dec 20, 2026", "Thu 17 - Wed 23 Dec" and "last week". A week here
   is Monday to Sunday, numbered as calendars number it (ISO 8601: week 1 holds
   the year's first Thursday), and written "Week 51: 14–20 Dec 2026". */
/** { n, monday, span, text } for the week starting on this Monday, or null. */
export function weekName(monday) {
  if (!isWeek(monday)) return null;
  const a = new Date(`${monday}T12:00:00Z`);
  const at = (days) => new Date(a.getTime() + days * 864e5);
  const thu = at(3), sun = at(6);
  const jan1 = new Date(Date.UTC(thu.getUTCFullYear(), 0, 1, 12));
  const n = 1 + Math.floor((thu - jan1) / (7 * 864e5));
  const f = (d, o) => d.toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  const mon = (d) => f(d, { month: 'short' }).replace('Sept', 'Sep');
  const left = a.getUTCFullYear() !== sun.getUTCFullYear() ? `${a.getUTCDate()} ${mon(a)} ${a.getUTCFullYear()} – `
    : a.getUTCMonth() !== sun.getUTCMonth() ? `${a.getUTCDate()} ${mon(a)} – ` : `${a.getUTCDate()}–`;
  const span = `${left}${sun.getUTCDate()} ${mon(sun)} ${sun.getUTCFullYear()}`;
  return { n, monday, span, text: `Week ${n}: ${span}` };
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = (m) => MONTH_RE.test(String(m || ''));

/** The workbook of the month on screen. */
export const workbookUrl = (month = null) => `/api/export/target-month.xlsx${isMonth(month) ? `?month=${month}` : ''}`;

/* The page contract's switch lived here: contract() read --pg-contract off the
   page's stylesheet and answered whether to draw the redesign or the Classic
   page. The operator removed Classic on 2026-12-25 and every branch on it was
   folded away the same day (docs/MASTER-PLAN.md stage 1), so a page is simply
   drawn. shell.js shellContract() stays: it is how the masthead and focus.js
   know the stylesheet has ARRIVED, not which look is on. */

/* The house principle, verbatim. index.html prints it in the shell footer;
   ui.js pageFoot() and the sign-in page's footer print this constant. */
export const PRINCIPLE = 'A figure that cannot be measured is shown absent, with the reason — never as zero.';
