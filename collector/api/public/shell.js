/* ══ THE ARKIV SHELL ════════════════════════════════════════════════
   Reskin STEP 4 (docs/UI-REDESIGN-PLAN.md §3), and the menu of 2026-12-29
   (docs/AUDIT.md "finding your way on the desktop"). index.html holds the parts;
   this puts them in place once. Two columns:

       the menu (sidemenu.js)   the wordmark, the search box, My pages, the eight
                                sections and their lines, who is signed in. Folds
                                to its icons; a drawer in a narrow window
       the page, top to bottom:
         #authBanner    the credential banner
         title block    #crumb ("Back to ..."), the page's mark, #viewTitle, its
                        pin, its Show list, #viewSub
         #sectabs       the one row of tabs: the pages of this line of the menu
         control bar    the six controls, sticky, and a sentence naming the
                        controls that do not apply here and why
         today strip    #todayNow, laid out as the livebar
         #view          the page
         #pageFoot      the principle line (STEP 3)

   NOTHING IS REBUILT: every node with an id is MOVED, never re-created, so
   the listeners app.js bound to #fRange, #fGrain, #fPlatform, #fFleet,
   #refreshBtn, #zenBtn and #themeBtn at boot, the menu's #nav, the tabs'
   #sectabs, setHeader()'s title block and the three
   hosts filled on every render (#authBanner, #todayNow, #freshness) all keep
   working, and every id a test or the phone relies on is still in the
   document exactly once. New are the menu's own frame, the masthead of a narrow
   window, the title's line and the .applies sentence inside the control bar.

   WHICH SHELL IS A TOKEN, NEVER THE ATTRIBUTE. The charts ask --mk-* for
   their form (STEP 2) and the pages ask --pg-contract for their order
   (STEP 3); the shell asks --pg-shell, which app.css declares 0 and arkiv.css
   declares 1. test/arkiv_skin.test.mjs holds every module to it. The old
   skin never reaches buildShell()'s moves, so production's DOM is the DOM
   index.html writes, byte for byte.

   AND THE TOKEN IS ONLY READ ONCE THE STYLESHEETS HAVE ARRIVED. index.html
   appends app.js as a module from a script, and a script-inserted module
   runs when its import graph has arrived — nothing orders it after the
   stylesheets the parser meets below that script. Measured with arkiv.css
   held back 1.5s (test/arkiv_shell.test.mjs, with the wait taken out): the
   first render read --pg-shell and --pg-contract as the old skin's 0, drew
   the old shell and STEP 3's classic #overview under the new stylesheet, and
   nothing re-rendered when the sheet landed. whenStyled() waits for every
   stylesheet <link> the document asked for; when they are already in, which
   is the common case, it costs a microtask. */
import { $, el, esc } from './ui.js';
import { fleetNames } from './access.js';
import { icon } from './icons.js';
import { state, windowLabel, windowDates, hidesRange, hidesChannel, oneRecord, MONTH_SHORT } from './data.js';

export function shellContract() {
  try {
    return String(getComputedStyle(document.documentElement).getPropertyValue('--pg-shell')).trim() === '1';
  } catch { return false; }
}

/* Every stylesheet <link> in the document, loaded or failed. A link whose
   sheet is already there is done; one still in flight is waited for, on load
   OR error, and never for longer than `cap` — a stylesheet that neither loads
   nor fails must not hold the page for ever.

   `late` is for the sheet slower than the cap. The page renders without it,
   in whatever shell the tokens then name; when the sheet does land, and it
   turns out to ask for this shell, `late` runs (app.js passes render) so the
   shell is built then rather than on the reader's next click. It matters
   more than a late restyle would: arkiv.css keeps #app invisible until the
   shell is built, so a shell that is never built is a blank page. Called
   ONLY when the cap fired first — in the ordinary case the one render the
   caller makes after this promise is the render that builds it.

   SINCE THE BOOT-ORDER FIX THE BROWSER DOES THIS FIRST, and this is the
   second line. index.html now has the PARSER write app.js in, so it is a
   deferred module, and a deferred script does not run while a stylesheet the
   parser inserted is still loading — arkiv.css included, since
   document.write is the parser's. The measurement above was taken with
   app.js appended from script, as it was until then. What this still covers
   is any stylesheet a script appends (which never holds a script back), and
   a page served by an index.html that appends its module again; on today's
   index.html every sheet is in by the time it runs, and it costs a
   microtask. */
export function whenStyled(cap = 4000, late = null) {
  const pending = [...document.querySelectorAll('link[rel="stylesheet"]')].filter((l) => !l.sheet);
  if (!pending.length) return Promise.resolve();
  let capped = false;
  const all = Promise.all(pending.map((l) => new Promise((ok) => {
    l.addEventListener('load', ok, { once: true });
    l.addEventListener('error', ok, { once: true });
  })));
  all.then(() => { if (capped && late && !built && shellContract()) late(); });
  return Promise.race([all, new Promise((ok) => setTimeout(() => { capped = true; ok(); }, cap))]);
}

/* ── the moves ───────────────────────────────────────────────────────────── */
let built = false;

export function buildShell(menu) {
  if (built) return true;
  if (!shellContract()) return false;
  const app = $('#app');
  const main = app?.querySelector('.main');
  const filters = $('#filters');
  const topbar = main?.querySelector('.topbar');
  if (!main || !filters || !topbar) return false;

  /* THE MENU ON THE LEFT (sidemenu.js): the wordmark, the search box, #nav and
     whoever is signed in. It took the place of the eight sections beside the
     wordmark and the rows of pages under them (2026-12-29). Handed in by app.js
     rather than imported: the phone reads this file for its sentences, and would
     have carried the desktop's whole menu with them. */
  menu.buildMenu(app, main);
  $('#settingsLink')?.remove();

  /* The masthead is the top line of a NARROW window, where the menu is a drawer
     behind its button, and of a printed page, where it is the only place the
     window is named (#mastWin). On a wide window the menu carries the wordmark
     and this is not shown. */
  const mast = el('header', 'mast');
  mast.id = 'mast';
  mast.innerHTML = `<button type="button" id="navOpen" class="mast-menu" aria-label="Open the menu" aria-expanded="false" aria-controls="rail">${icon('menu')}</button>`
    + '<div class="mast-l"><span class="mast-word"><span class="logo" aria-hidden="true"></span>FleetMirror</span>'
    + `<span class="mast-org">${esc(fleetNames())} · Dubai</span></div>`
    + '<div class="mast-r"><div id="mastWin" class="mast-win"></div>'
    + '<div id="mastWinSub" class="mast-win-sub"></div></div>'
    + `<button type="button" id="mastFind" class="mast-menu" aria-label="Find a page, a driver or a car">${icon('search')}</button>`;
  mast.querySelector('#navOpen').onclick = () => menu.drawer(true);
  mast.querySelector('#mastFind').onclick = () => menu.find();

  /* The six controls leave the topbar and become the sticky control bar,
     with the theme cycle joining them (plan §3 CONTROL BAR). #filters keeps
     its id and its class; .ctl is added for the new form. The sentence goes
     before #tzNote so "Dubai time" stays the last thing on the row. */
  filters.classList.add('ctl');
  const applies = el('span', 'applies');
  applies.id = 'fApplies';
  const tz = $('#tzNote');
  const theme = $('#themeBtn');
  if (theme) filters.insertBefore(theme, tz || null);
  filters.insertBefore(applies, tz || null);
  const fresh = $('#freshness');
  if (fresh) filters.append(fresh);

  /* The order, top to bottom: what is wrong, where you are, the pages beside it,
     then the controls and the page. The title stood UNDER the rows, the controls
     and the strip, so the page's own name came fifth. prepend() MOVES nodes that
     are already in the document, so #view and #pageFoot, which are not named
     here, stay where they are: after all of these. */
  main.prepend(mast, $('#authBanner'), topbar, $('#sectabs'), filters, $('#todayNow'));

  /* Last, because arkiv.css keeps #app invisible until this class is on it:
     the stylesheet can arrive a frame before this module does, and the old
     rail restyled for one frame and then torn down is a flash, not a page. */
  app.classList.add('ak-shell');
  built = true;
  return true;
}

/* ── the window, named ───────────────────────────────────────────────────── */
/* "1 – 23 Sep 2026", "25 Aug – 23 Sep 2026", "28 Dec 2025 – 3 Jan 2026". */
export function spanLabel(from, to) {
  const p = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
    return m ? { y: m[1], m: MONTH_SHORT[Number(m[2]) - 1], d: Number(m[3]) } : null; };
  const a = p(from), b = p(to);
  if (!a || !b) return '';
  if (from === to) return `${b.d} ${b.m} ${b.y}`;
  if (a.y === b.y && a.m === b.m) return `${a.d} – ${b.d} ${b.m} ${b.y}`;
  if (a.y === b.y) return `${a.d} ${a.m} – ${b.d} ${b.m} ${b.y}`;
  return `${a.d} ${a.m} ${a.y} – ${b.d} ${b.m} ${b.y}`;
}

/* What the masthead says. Three kinds of window, and each says only what the
   client can vouch for:
     · a rolling window ("Last 30 days") is computed HERE (windowDates), so
       its two Dubai days are printed under it;
     · two dates off the calendar are the label already;
     · a calendar period ("This month") is resolved by the SERVER's calendar
       (data.js windowParams), so only its name is printed — dates worked out
       here could disagree with the ones the page was actually built over.
   A page that takes no window says so rather than naming the one the
   controls happen to hold. */
export const NO_DATES = 'The dates do not change this page';
/* Pages that choose their own days or week: "do not change" is true of them too,
   but the reader is looking at two date boxes. */
const OWN_DATES = new Set(['compare', 'payouts', 'online-time', 'online-hours', 'top-performers', 'performer', 'performance', 'low-performers', 'watchlist']);
export function windowWords(view = state.view) {
  if (view === 'notfound' || hidesRange(view) || oneRecord(view)) return { main: OWN_DATES.has(view) ? 'This page has its own dates' : NO_DATES, sub: '' };
  if (state.from && state.to) return { main: windowLabel(), sub: '' };
  if (state.period) return { main: windowLabel(), sub: '' };
  const [from, to] = windowDates();
  return { main: windowLabel(), sub: spanLabel(from, to) };
}

/* ── which controls do not apply here, and why ─────────────────────────────
   Today a hidden control just vanishes, and a reader who had "Egari" set on
   the last page is left to guess whether this one is Egari's. The three
   lists in data.js say WHICH controls a page hides; this says why, in the
   words data.js's own comments give for putting each page on its list. A
   page with no reason of its own gets the reason every list shares, which is
   true of all of them by construction: none of those controls changes what
   the page shows. test/arkiv_shell.test.mjs holds every listed page to having
   a sentence, and every sentence to naming exactly the controls hidden. */
const EVERY = 'none of them changes what it shows';
/* A NO_FILTER page hides the platform and the fleet as well as the window, so
   its reason has to answer for all four. Where data.js (or the page) says why
   the channel controls come off too, the reason says it: #live's feed takes no
   parameter at all, /api/day takes a day and nothing else, #online-time's call
   list was asked for as every driver, a deposit is written against a person,
   and the pay book is /api/ledger/entries, which takes no platform or fleet
   (data.js's #charging comment). A reason that answered only for the window
   read as though the chips had simply been forgotten. */
export const APPLIES_WHY = {
  /* NO_FILTER: the window, the grouping, the platform and the fleet */
  settings: 'it sets credentials and the collection schedule, and counts nothing over a window',
  /* Sign-in and access (collector/docs/ULM-DESIGN.md): about people, grants
     and settings, never figures over a window. */
  account: 'it is your own account: your password, two-step sign-in, sessions and access',
  access: 'it manages people and what each may see, which no window or channel narrows',
  approvals: 'each change waiting here is one stored proposal, whatever window it was prepared in',
  'fleet-names': 'it is how the platforms name each fleet, which no window or channel changes',
  live: 'it shows every car where it is now',
  'to-do': 'it is what waits today, over every fleet and platform',
  sources: 'it is the state of every collector now, whatever window a page is read over',
  day: 'the day it shows is in its address, and every source that saw that day is on it',
  providers: 'it is the inventory of what each provider sends',
  action: 'it is one finding and the evidence it was raised on',
  'online-time': 'it has its own day picker, only Uber\u2019s online times are collected, and the call list covers '
    + 'every driver we hold data for',
  'online-hours': 'it has its own day picker and fleet choice, and only Uber\u2019s online times are collected',
  airport: 'it has its own day, airport and window, and the landings are the same whatever the fleet or channel',
  'same-person': 'a pair is a pair whenever either record drove',
  identity: 'two joined records are one driver whenever either of them drove',
  performance: 'it is one whole week or month, chosen on the page, over both fleets and every platform',
  'driver-category': 'a category is a fact about a person on a date, set by HR, not a figure over a window',
  'off-road': 'it is every car as it stands today, whichever platform it works on',
  garage: 'a visit belongs to a car, not to a platform, and Costs chooses its own months',
  'garage-visit': 'it is one visit',
  accidents: 'an accident belongs to a car, not to a platform, and an open claim counts until it is paid',
  'shift-plan': 'it is one day or one week, chosen on the page, and a plan is for a car, not for a platform',
  'send-text': 'a text goes to people, and it lists what was written in the last 90 days',
  complaints: 'an open case counts until it is closed, whenever it was reported',
  'cash-stop': 'it is the cash each driver holds today, from every platform together',
  'cash-day': 'it is the cash of one day, chosen on the page, and cash is handed in by a driver, not by a platform',
  'cash-box': 'it is what is in the box now, counted from its last count',
  'cash-taken': 'it is what Operations took from drivers and what became of it, not a figure over a window',
  'driver-sheet': 'it loads one file about drivers',
  'add-car': 'it is about cars, as they stand today',
  leavers: 'a driver who leaves stays on it until everything is settled',
  'service-due': 'it is what each car needs by the kilometers it has now',
  parts: 'it is what is on the shelf now',
  accident: 'it is one accident',
  'to-review': 'it is what waits for a decision now, and a trip with no booking has no platform',
  'money-recovered': 'it chooses its own month, and a trip with no booking has no platform',
  'recovered-trip': 'it is what is still to be received now',
  'car-health': 'it is what each Tesla last reported of itself',
  'tesla-control': 'it is each Tesla as it is now',
  deposits: 'a cash position is a position against a person, not a window or a channel',
  advances: 'what a driver owes is as of today, not over a window',
  advance: 'it records one entry for one driver',
  'hotel-payment': 'it records one payment, and what is owed is as of today',
  salary: 'the month is chosen on the page itself, and the pay book takes no platform or fleet',
  opening: 'the position is stated as of a date chosen on the page',
  'monthly-totals': 'the month is chosen on the page, and it shows both fleets side by side',
  'salik-statement': 'a statement says its own days and its own fleet',
  'driver-pay': 'pay is worked out for one whole month, chosen on the page, over every platform',
  'pay-run': 'a run is one finished month, chosen on the page, for both fleets together',
  'pay-rules': 'a rule is in force from its own month, for every fleet and platform',
  leave: 'the month is chosen on the page, and leave belongs to a driver, not to a platform',
  'driver-questions': 'it lists every question a driver has asked, open ones first',
  contracts: 'a contract is a driver\u2019s own, as it stands today',
  'driver-notes': 'it lists every note, and a note is about a person, not a platform',
  'office-staff': 'it is the people of the office as they are today',
  'end-of-service': 'it is counted from the day each driver joined, for both fleets together',
  salik: 'the month is chosen on the page, because a Salik statement and a pay run are whole months',
  fine: 'it lists every fine, and a fine belongs to a car and a driver, not to a platform',
  'profit-driver': 'pay is a whole month, so the month is chosen on the page, over every platform',
  'record-cost': 'a cost says its own day, and the month listed is chosen on the page',
  'record-car': 'it is each car\u2019s file as it stands today',
  missing: 'the month is chosen on the page, and a month closes for both fleets together',
  suppliers: 'what is owed is as of today, for both fleets together',
  'cost-types': 'it is one list for the whole company, as it stands today',
  'hotel-invoices': 'what hotels owe is as of today, for both fleets together',
  'hotel-invoice': 'it is one invoice',
  'make-invoice': 'the hotel and the month are chosen on the page',
  'bank-match': 'the month is chosen on the page, and a bank account can hold both fleets’ money',
  'month-close': 'the month is chosen on the page, and a month closes for both fleets together',
  'import-sheet': 'it is a file and a review queue',
  policy: 'each figure is in force from its own date, not over a window',
  forecast: 'it uses whole months since the last sharp change',
  capacity: 'it shares next month\u2019s forecast over the hours of its own last 84 days, on every platform',
  segment: 'it is one occupancy segment, addressed by plate and time',
  analyst: 'each nightly check covers the whole fleet and every channel, over its own last 30 days',
  trip: 'it is one booking, addressed by the provider’s own id',
  feeds: 'it is every car Uber lists as active now, judged on the last day — and under it every car on CABMAN\u2019s list, over the last 7 days',
  'hr-roster': 'it is HR’s latest export, counted against today, and it has its own fleet choice',
  messages: 'it lists texts by the day they were decided, and it has its own choice of days',
  /* The first page (./targetpage.js): the month's target is set for the
     calendar month and both fleets together, and the hours are today's. */
  target: 'it is this month and today against the target set for both fleets on every channel',
  /* The Month target page (./targetmonth.js): a calendar month, chosen by
     its own address and the links either side of it. */
  'month-target': 'it is one calendar month against the target set for both fleets on every channel, chosen on the page',
  /* NO_RANGE: the window and the grouping */
  reconcile: 'its rows are whole months',
  compare: 'it carries its own two days in its address',
  causes: 'it is the whole record’s monthly trend',
  'top-performers': 'it is a fixed Monday-to-Sunday week, chosen on the page',
  'low-performers': 'it carries its own period, hotel drivers and fleet, chosen on the page',
  watchlist: 'it follows a saved list over its own two spans, chosen on the page',
  performer: 'it is a fixed Monday-to-Sunday week, chosen on the page',
  payouts: 'it leads with the last 30 days and lists every settlement on record',
  /* NO_PLATFORM_FLEET: the platform and the fleet */
  driver: 'it answers for this person on every channel',
  vehicle: 'it answers for this car on every channel',
  property: 'it answers for this property on every channel',
  coverage: 'what it reads is not split by channel or fleet yet',
  charging: 'a charging session belongs to a car and a wallet, not to a booking platform',
};

export function appliesSentence(view = state.view) {
  if (view === 'notfound') return 'No control applies: this address names no page.';
  const one = oneRecord(view); const range = one || hidesRange(view), chan = one || hidesChannel(view);
  if (!range && !chan) return '';
  const names = [...(range ? ['date range', 'grouping'] : []), ...(chan ? ['platform', 'fleet'] : [])];
  const list = names.length === 2 ? names.join(' and ')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const lead = range ? `The ${list}` : `${list[0].toUpperCase()}${list.slice(1)}`;
  return `${lead} do not apply here — ${APPLIES_WHY[view] || EVERY}.`;
}

/* ── on every render ─────────────────────────────────────────────────────────
   Called from render() beside drawMenu() and setHeader(). A no-op until the
   shell has been built. */
export function shellFrame() {
  if (!built) return;
  const w = windowWords();
  const win = $('#mastWin'), sub = $('#mastWinSub');
  if (win) win.textContent = `${w.main} · Dubai time`;
  if (sub) { sub.textContent = w.sub; sub.hidden = !w.sub; }
  const a = $('#fApplies');
  if (a) { a.textContent = appliesSentence(); a.hidden = !a.textContent; }
  /* In a window too narrow for the row, the lit tab can sit past the edge of
     its scroller, so the row would name no place at all. It is scrolled
     (sideways only; the page does not move) so the lit tab is in view. */
  reveal($('#sectabs .tabs'), $('#sectabs .tabs a.on'));
}

function reveal(scroller, item) {
  if (!scroller || !item || scroller.scrollWidth <= scroller.clientWidth) return;
  const s = scroller.getBoundingClientRect(), r = item.getBoundingClientRect();
  if (r.left >= s.left && r.right <= s.right - 22) return;     // 22px: the edge fade
  scroller.scrollLeft += (r.left - s.left) - (s.width - r.width) / 2;
}

