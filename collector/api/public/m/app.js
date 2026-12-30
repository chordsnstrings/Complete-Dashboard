/* The phone application: shell, router, and the plumbing a PWA needs.
   ─────────────────────────────────────────────────────────────────────────
   index.html decides whether this file or /app.js is loaded; they never run
   together. This one owns everything above and below the content — a header
   that always offers a way back, a deck that scrolls, a tab bar a thumb can
   reach — and hands the middle to a screen from ./screens.js.

   Three things here exist only because this is a phone:

     the sheet     a <select> on a phone is an OS picker with no room for the
                   sentence explaining what the choice does. The window,
                   channel and fleet controls are one sheet with real labels.
     pull-to-refresh   the desktop has a ⟳ in the corner and the room to put
                   it there. Here the gesture IS the control, and the header
                   button stays as well for anyone who does not know that.
     the worker    registered from here rather than from the desktop build,
                   because a service worker that caches the phone shell for a
                   desktop reader would be caching an app they never see.
*/
import { state, parseHash, href, q, qAll, hidesRange, hidesChannel, oneRecord,
  applyWindow, setFilter, newRender, formOpen } from '../data.js';
import { rangePanel } from '../daterange.js';
/* timeStr, not a formatter of this file's own: it is the same function the
   desktop shell renders every clock through, and it names timeZone: TZ. */
import { el, esc, sourceLine, timeStr, pageFoot } from '../ui.js';
import { TABS, tabOf, titleFor, screenFor, jobList } from './screens.js';
import { VIEWS } from '../menu.js';
import { icon } from '../icons.js';
import { framed } from './frame.js';
/* Sign-in and access, the same library the desktop uses (../access.js): the
   server decides, the phone draws what it decided. */
import { mountAssistant } from '../agentchat.js';
import { resetRetention, retentionBanner } from '../retention_note.js';
import { who, loadWho, gated, canOpenView, subjectOf, closedBlock, withheldBanner, resetWithheld,
  WithheldError, mayDraw, typedHere, installFetchGuard, previewBand, opensForRole, firstPage, fleetList, fleetNames, allFleetsLabel, roleHome, VIEW_CAP_WHY } from '../access.js';
/* The desktop shell's two sentences about the window, imported rather than
   re-worded: what the masthead calls the window and why a control does not
   apply on a page. A phone that described either differently from the
   desktop beside it would be another pair of pages disagreeing. shell.js
   builds nothing on import — its moves run only when the desktop calls
   buildShell() — so the phone takes the words and not the shell. */
import { NO_DATES, windowWords, appliesSentence } from '../shell.js';
/* FOCUS and MOTION, the Arkiv skin's two desktop layers, on the phone's own
   shell (m/focus-m.js, m/motion-m.js): both inert under the old skin, motion
   inert unless index.html stamped data-motion. Static imports, because the
   folds must be on the first screen before it paints — a fold that arrives
   after the screen is a screen that jumps — and the two files are fetched in
   the same wave as ./screens.js, so the first paint waits for nothing more. */
import { startFocusM } from './focus-m.js';
import { startMotionM, motionScreen } from './motion-m.js';

const root = document.getElementById('m');
/* ── which phone app ──────────────────────────────────────────────────────
   The operator's ruling of 2026-09-24 (docs/UI-REDESIGN-PLAN.md, "Phone PWA
   — redesign"). Read once, here: the shell is built once, and index.html has
   the PARSER write m/arkiv-m.css, so by the time this deferred module runs
   the sheet that declares --pg-phone:1 is in. Under the old skin every line
   below that is not behind AK draws exactly what it drew before
   (test/phone_classic.test.mjs). */

/* ── shell ──────────────────────────────────────────────────────────────── */
const head = el('div', 'm-head');
const backBtn = el('button', 'm-ico');
backBtn.type = 'button'; backBtn.innerHTML = '‹'; backBtn.title = 'Back';
backBtn.style.display = 'none';
/* Back, and never out of the app: opened from a link, the page before this one
   is somebody's message, so the arrow goes to the page's own tab instead. */
backBtn.onclick = () => { if (moved) history.back(); else location.hash = href(tabOf(parseHash().view, parseHash().param)?.route || 'today'); };
let moved = false;
addEventListener('hashchange', () => { moved = true; });
const titleWrap = el('div');
titleWrap.style.cssText = 'flex:1 1 auto;min-width:0';
const titleEl = el('h1', null, 'Today');
const subEl = el('span', 'm-sub', '');
titleWrap.append(titleEl, subEl);
const filterBtn = el('button', 'm-ico');
filterBtn.type = 'button'; filterBtn.innerHTML = '⋮'; filterBtn.title = 'Dates, platform and fleet';
const refreshBtn = el('button', 'm-ico');
refreshBtn.type = 'button'; refreshBtn.innerHTML = '⟳'; refreshBtn.title = 'Refresh';
/* Where the assistant's button stands (agentchat.js `dock`): in the header,
   over nothing. */
const chatDock = el('div', 'm-chat');
head.append(backBtn, titleWrap, filterBtn, chatDock, refreshBtn);

const deck = el('div', 'm-deck');
const tabs = el('nav', 'm-tabs');
root.append(head, deck, tabs);

/* ── the Arkiv shell: the same pieces, and a control bar ───────────────────
   Three changes, each only under the token:

     the wordmark  "Fleet", in Fraunces (the one serif left in the product),
                   stands where the back arrow would be at a tab's root, and
                   takes the reader to Today. Deeper, the arrow comes back.
     the ⋮         becomes the CONTROL BAR, a full-width row under the header
                   that NAMES the window, the channel and the fleet the
                   screen is read over — one tap to the same sheet. A reader
                   of the old phone had to open the sheet to learn what window
                   a figure was over; the desktop masthead now says it on
                   every page, and so does this.
     the rules     the header and the bar are ruled rather than blurred, and
                   every control is a 44px square (m/arkiv-m.css). */
let word = null, ctl = null, ctlParts = null;
/* The mark alone in the phone's header, the name for a screen reader.
   "FleetMirror" is more than twice "Fleet", and the header's job on a phone
   is the SCREEN's title: with the whole word beside it, "Cash handed in"
   and "Unauthorized" were cut at 360px and every subtitle below 390px
   (measured at 320/360/375/390; with "Fleet" only one subtitle was cut,
   below 390). The mark is narrower than "Fleet" was, so every title has
   more room than before. The name is on the More screen's masthead, the
   tab's title and the installed app's name. */
word = el('a', 'ak-word', '<span class="logo" aria-hidden="true"></span><span class="sr">FleetMirror</span>');
word.setAttribute('aria-label', 'Fleet — go to Today');
filterBtn.remove();
head.insertBefore(word, titleWrap);
/* One line of mono capitals — the window, the channel, the fleet — that
   wraps part by part rather than cutting one off: "All channels · Both
   flee…" was the first draft at 390px, a default that could not be read. */
ctl = el('button', 'ak-ctl');
ctl.type = 'button';
ctl.title = 'Dates, platform and fleet';
ctl.setAttribute('aria-haspopup', 'dialog');
ctlParts = el('span', 'ak-ctl-parts');
ctl.append(ctlParts, el('span', 'ak-ctl-caret', '▾'));
ctl.lastChild.setAttribute('aria-hidden', 'true');
root.insertBefore(ctl, deck);
/* Before the first screen, so the first screen is marked as it is drawn
   and the first arrival is an arrival. */
startFocusM(deck);
startMotionM(deck);
/* The boot sheet (m/motion-m.css §1) says what the wait is: the code is in and
   running and the shell is up, so from here it is the server's answer to who
   is signed in. Stamped only while the layer is on (index.html). */
if (document.documentElement.dataset.boot === 'code') document.documentElement.dataset.boot = 'who';

TABS.forEach((t) => {
  const b = el('button', 'm-tab');
  b.type = 'button';
  b.append(el('i', null, icon(t.ic)), el('span', null, t.label));
  b.onclick = () => {
    /* Tapping the tab you are already on returns to its root and scrolls up —
       the behaviour every phone app has, and the only way back out of a
       drill-down without hunting for the header. */
    if (currentTab() === t.id && parseHash().view === t.route) deck.scrollTo({ top: 0 });
    location.hash = href(t.route);
  };
  b.dataset.tab = t.id;
  tabs.append(b);
});

const currentTab = () => {
  const r = parseHash();
  return tabOf(r.view || 'today', r.param)?.id || null;
};

/* ── the window / channel sheet ─────────────────────────────────────────── */
/* Calendar periods first, because the business thinks in them and because a
   rolling window moves under the reader: two screens opened four minutes apart
   answer about two different spans, and the operator has no way to tell that
   from the pages disagreeing. A period is stable — only its last day moves.

   Prefixed `p:` so a period and a day-count cannot be confused for one
   another, matching the desktop's control. */
const PLATFORMS = [['', 'All platforms'], ['uber', 'Uber'], ['yango', 'Yango'],
  ['bolt', 'Bolt'], ['hotel', 'Hotel'], ['fms', 'FMS telematics']];
/* The fleets by the names the platforms give them (access.js fleetList). */
const FLEETS = () => [['', allFleetsLabel()], ...fleetList().map((f) => [f.id, f.name])];

function openSheet() {
  const scrim = el('div', 'm-scrim');
  const sheet = el('div', 'm-sheet');
  sheet.append(el('div', 'm-grab'));
  /* Under the new shell the sheet says, before any choice, which of its
     choices this screen ignores and why — the desktop's .applies sentence.
     The old sheet offered every control on every screen in silence, so an
     Egari chosen on #live read as an Egari #live. */
  {
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', 'Dates, platform and fleet');
    sheet.append(el('h2', 'ak-sheet-h', 'Dates, platform and fleet'));
    const why = appliesSentence(state.view);
    if (why) sheet.append(el('p', 'ak-applies', esc(why)));
  }
  const close = () => {
    scrim.classList.remove('in'); sheet.classList.remove('in');
    setTimeout(() => { scrim.remove(); sheet.remove(); }, 280);
  };
  const group = (title, options, current, set) => {
    sheet.append(el('h3', null, title));
    options.forEach(([v, label]) => {
      const b = el('button', `m-opt${String(current) === String(v) ? ' on' : ''}`);
      b.type = 'button';
      b.append(el('span', null, esc(label)));
      if (String(current) === String(v)) b.append(el('span', null, '✓'));
      b.onclick = () => { set(v); close(); render(); };
      sheet.append(b);
    });
  };
  /* The desktop's calendar, in the sheet.
     ─────────────────────────────────────────────────────────────────────
     The phone listed twelve fixed windows, which is the control the desktop
     used to have and has the same two holes: it cannot name a month with its
     year on it, and it cannot name two dates. The panel is the same module,
     because where a control appears is a placement decision and not a
     different control — and a phone that answers "how did August go"
     differently from the desktop is another pair of pages disagreeing. */
  sheet.append(el('h3', null, 'Dates'));
  sheet.append(rangePanel({
    onPick: (pick) => {
      /* Exactly one kind survives a pick. A screen headed "August 2026" while
         showing a rolling thirty days is the class of bug this product spends
         its life removing. */
      /* Through the ADDRESS, not straight into state. render() reads the hash
         now, so a pick written only to state would be overwritten by the very
         re-render it triggers — and a filter that changes what a page says has
         to be part of the page's address anyway, or the URL describes a screen
         nobody is looking at and the back button undoes nothing. */
      setFilter({
        period: pick.period || '',
        days: pick.days || state.days,
        from: pick.from || '',
        to: pick.to || '',
      });
    },
    close: () => { close(); render(); },
  }));
  group('Platform', PLATFORMS, state.platform, (v) => setFilter({ platform: v }));
  group('Fleet', FLEETS(), state.fleet, (v) => setFilter({ fleet: v }));
  scrim.onclick = close;
  document.body.append(scrim, sheet);
  requestAnimationFrame(() => { scrim.classList.add('in'); sheet.classList.add('in'); });
}
filterBtn.onclick = openSheet;
if (ctl) ctl.onclick = openSheet;

/* ── pull to refresh ────────────────────────────────────────────────────
   Only from a deck that is already at the top, and only downwards, so it never
   competes with a scroll the reader meant. */
let pullY = 0, pulling = false;
deck.addEventListener('touchstart', (e) => {
  pulling = deck.scrollTop <= 0 && e.touches.length === 1;
  pullY = pulling ? e.touches[0].clientY : 0;
}, { passive: true });
deck.addEventListener('touchmove', (e) => {
  if (!pulling) return;
  const dy = e.touches[0].clientY - pullY;
  if (dy > 0) deck.style.transform = `translateY(${Math.min(dy * 0.35, 54)}px)`;
}, { passive: true });
deck.addEventListener('touchend', (e) => {
  if (!pulling) return;
  const dy = (e.changedTouches[0]?.clientY || pullY) - pullY;
  deck.style.transition = 'transform .3s var(--ease-out)';
  deck.style.transform = '';
  setTimeout(() => { deck.style.transition = ''; }, 320);
  if (dy > 96 && !typed() && !document.querySelector('[data-hold]')) refresh();
  pulling = false;
}, { passive: true });

/* ── freshness: what the reader is looking at ───────────────────────────── */
let staleBar = null;
async function freshness() {
  try {
    const r = await fetch('/api/status');
    const cached = r.headers.get('x-sw-cache') === 'hit';
    const at = r.headers.get('x-sw-cached-at');
    if (staleBar) { staleBar.remove(); staleBar = null; }
    if (!cached) return;
    staleBar = el('div', 'm-stale');
    /* The fleet's clock, not the phone's. sw.js stamps x-sw-cached-at as an
       ISO instant, and `new Date(at).toLocaleTimeString()` rendered it wherever
       the reader happens to be: the cache written at 13:00:01Z on 2026-09-02
       (production /api/status, measured) read "17:00" in Dubai and "09:00" on a
       New York phone — the offline bar disagreeing with every hour label on the
       screen it sits above. */
    staleBar.textContent = at
      ? `Offline — showing what was last collected at ${timeStr(at)}`
      : 'Offline — showing the last numbers this phone saw';
    deck.prepend(staleBar);
  } catch { /* the screen's own error state already says it */ }
}

/* ── render ─────────────────────────────────────────────────────────────── */
let gen = 0;
let lastDepth = 0;
/* THE FIRST SCREEN of this reader: the page of their role (access.js roleHome),
   else the first tab they open. The jobs done on the move stand on top of it
   whichever it is; Today draws them itself, under the day. Until 2026-12-28
   only Today had them, so nobody without revenue was ever offered one. */
/* A role with pages but no tab starts on the menu; a person with no page at all on Your account, which says what waits (access.js). */
const homeOf = () => (gated() ? roleHome() || TABS.find((t) => opensForRole(t.route, { phone: true }))?.route || (firstPage(VIEWS) === 'account' ? 'account' : 'more') : 'today');
const isHome = (id, param, sub) => !param && !sub && id === homeOf();
async function render() {
  const g = ++gen;
  /* The window and the channel filters come out of the address too, not just
     the route. Without this the phone dropped every `?days=`, `?period=`,
     `?from=`, `?platform=` and `?fleet=` a link carried and rendered the
     defaults — so the same URL showed one window on a desktop and another on
     a phone. */
  const { view, param, sub } = applyWindow(parseHash());
  const id = view || 'today';
  state.view = id; state.param = param; state.sub = sub;

  const depth = [view, param, sub].filter(Boolean).length;
  /* MOTION (m/motion-m.js): a new address is a screen arriving and takes the
     skin's entrance; the same address is a redraw and keeps still. Under the
     layer the slide below gives way to it (m/motion-m.css §3); with the layer
     off this returns undefined and the slide is what it always was. And the
     first screen ends the boot sheet's wait. */
  motionScreen();
  if (document.documentElement.dataset.boot) document.documentElement.dataset.boot = 'up';
  deck.classList.remove('push', 'pop');
  void deck.offsetWidth;                      // restart the animation
  deck.classList.add(depth < lastDepth ? 'pop' : 'push');
  lastDepth = depth;

  /* The phone's own screen, or the page's own module in the one frame
     (./frame.js). A new render ends the one before it for the desktop modules
     too: they ask data.js alive(), and until 2026-12-25 nothing on the phone
     ever moved that on, so a page the reader had left kept its minute timer. */
  newRender();
  const screen = screenFor(id, sub, param);
  const t = titleFor(id, param, sub);
  titleEl.textContent = t.title;
  subEl.textContent = t.sub || '';
  /* A way back from everything but a tab's own first screen. A page opened from
     More had none: one segment deep, it read as a root. */
  backBtn.style.display = isHome(id, param, sub) || TABS.some((x) => x.route === id && !param) ? 'none' : '';
  document.title = `${t.title} · FleetMirror`;
  [...tabs.children].forEach((b) => b.classList.toggle('on', b.dataset.tab === currentTab()));
  akFrame(id, backBtn.style.display !== 'none');

  deck.scrollTop = 0;
  deck.innerHTML = '';
  resetWithheld();
  resetRetention();
  /* A screen this role does not open says so, with the reason and a way to
     ask — the same rule as the desktop (ULM-DESIGN §7). A framed page is the
     desktop's page and is asked about as the desktop asks. */
  const how = { phone: Boolean(screen) };
  if (gated() && !['account', 'access', 'fleet-names', 'more'].includes(id)
    && !canOpenView(id, sub || '', param || '', how)) {
    deck.append(closedBlock({ cls: subjectOf(id, sub || '', param || '', how), view: location.hash.slice(1), detail: VIEW_CAP_WHY[id] || null,
      title: `${t.title} is not open to your role` }));
    if (g === gen) freshness();
    return;
  }
  try {
    /* A detail screen only learns whose page it is after it has fetched, so it
       is given a way to name the header. The desktop does the same thing with
       setHeader(detail); here it matters more, because the header IS the only
       place the name can go. */
    const setTitle = (title, sub2) => {
      if (g !== gen) return;
      if (title) { titleEl.textContent = title; document.title = `${title} · FleetMirror`; }
      if (sub2 != null) subEl.textContent = sub2;
    };
    if (id !== 'today' && isHome(id, param, sub)) jobList(deck, { but: id });
    await (screen || framed)(deck,
      { view: id, param, sub, alive: () => g === gen, setTitle });
    akApplies(g, id);
    await (akFoot(g, id));
    if (g === gen) {
      const wb = withheldBanner();
      if (wb) deck.prepend(wb);
      const rb = retentionBanner();
      if (rb) deck.prepend(rb);
    }
  } catch (e) {
    if (g !== gen) return;
    deck.innerHTML = '';
    if (e instanceof WithheldError || e?.name === 'WithheldError') {
      deck.append(closedBlock({ cls: e.withheld?.class || null, view: location.hash.slice(1),
        title: 'This is not shown to your role', detail: e.message }));
      return;
    }
    const d = el('div', 'm-card m-err');
    d.innerHTML = `<div class="m-empty"><b>Could not load this screen</b>${esc(e.message || String(e))}</div>`;
    deck.append(d);
  }
  if (g === gen) freshness();
}

/* ── the phone says what it was built from too ────────────────────────────
   The desktop grew this first, and the phone is the surface an operator
   actually opens — the screenshots that started this audit were phone
   screenshots. Same rule, same helper, so the two applications cannot
   describe the fleet's sources differently.

   Set apart from the desktop only in where it sits: the phone has no page
   footer, so it goes at the end of the scrolling deck as its own quiet block. */
const NO_SOURCE = new Set(['more', 'sources', 'credentials', 'settings']);

/* ── the Arkiv shell, on every render ─────────────────────────────────────
   The control bar names what the screen is read over, in the desktop
   masthead's words (shell.js windowWords): a rolling window's two Dubai
   days, a calendar period by its name alone (the server's calendar resolves
   it, so dates worked out here could disagree with the ones the screen was
   built over), and "The dates do not change this page" where none does. A channel or
   fleet the screen ignores is said to be ignored — never claimed as covered:
   #online-time ignores the platform chip because only Uber reports time
   online, so "every channel" there would be false. */
const PLATFORM_WORD = Object.fromEntries(PLATFORMS);
const fleetWord = (k) => Object.fromEntries(FLEETS())[k];
/* Two phone screens the desktop has no page for, and which read no window
   and no channel: More is a list of places to go, and the credential paste
   is a form. data.js's lists do not name them (they are not desktop views),
   so the bar is told here rather than naming a window neither is read over. */
const PHONE_ONLY_UNWINDOWED = new Set(['more', 'credentials']);
/* One answer for the bar AND the footer's colophon. The first draft asked
   windowWords() in the footer, so More named no window in the
   bar and "This month · Dubai time" at its foot — two claims about one
   screen. */
/* A phone screen that reads a FIXED window of its own, whatever the bar is
   set to: #charging on the phone is yesterday and today (CCD, 2026-12-14),
   so the bar and the footer name that — never "This month" over a screen
   that is not reading the month. */
const PHONE_FIXED_WINDOW = { charging: { main: 'Yesterday and today', sub: '' } };
/* A menu and the forms that record one thing have no dates to speak of, so their
   foot says only which clock the product keeps. */
const NO_DATE_WORDS = new Set(['more', 'credentials', 'deposits', 'advance']);
const windowOf = (id) => (PHONE_ONLY_UNWINDOWED.has(id)
  ? { main: NO_DATES, sub: '' } : PHONE_FIXED_WINDOW[id] || windowWords(id));
function akFrame(id, deep) {
  const none = PHONE_ONLY_UNWINDOWED.has(id) || oneRecord(id);
  const w = windowOf(id);
  const part = (text, cls = '') => el('span', `ak-ctl-p${cls}`, esc(text));
  ctlParts.replaceChildren(
    /* The first screen opens with the day and then gives the bar's dates
       (phone-today 8): "This month" alone read as the date of the day's own
       figures standing above it. */
    part(id === 'today' ? `Today, then ${w.main.replace(/^(This|Last)/, (x) => x.toLowerCase())}` : w.sub ? `${w.main} · ${w.sub}` : w.main, ' ak-ctl-win'),
    ...(none || hidesChannel(id)
      ? [part('Platform and fleet not applied', ' ak-ctl-off')]
      : [part(PLATFORM_WORD[state.platform || ''] || state.platform),
        part(fleetWord(state.fleet || '') || state.fleet)]));
  /* A bar that only says it does not apply is a line of noise above a form
     (phone-deposits 30, phone-more 48): where no window and no filter is read,
     there is no bar. */
  ctl.hidden = (none || hidesRange(id) || Boolean(PHONE_FIXED_WINDOW[id])) && (none || hidesChannel(id));
  word.style.display = deep ? 'none' : '';
  word.href = href('today');
}

/* The sentence naming the controls this screen ignores, and why — first in
   the deck, where a reader looking at an unchanged screen after moving a
   chip looks for the reason. Prepended once the screen has drawn, because
   most screens empty the deck after their fetch. */
function akApplies(g, id) {
  if (g !== gen) return;
  const why = appliesSentence(id);
  if (why && !deck.querySelector(':scope > .ak-applies')) deck.prepend(el('p', 'ak-applies', esc(why)));
}

/* THE FOOTER, on every screen: the basis (the same source line the old phone
   closed its deck with — sourceLine(), shared with the desktop), the house
   principle, and a colophon naming the window and the clock. ui.js
   pageFoot() builds it: given a host outside #view it appends its own inline
   footer, the one the desktop's fallback tabs already draw on the phone.
   The screens that describe no feed (More, Sources, the credential paste)
   still carry the principle; they have no basis line, as before. */
async function akFoot(g, id) {
  if (g !== gen) return;
  if (deck.querySelector('.pf-inline, .pagefoot')) return;
  const w = windowOf(id);
  const colophon = [NO_DATE_WORDS.has(id) ? 'Dubai time' : `${w.main} · Dubai time`, fleetNames()];
  let line = null;
  if (!NO_SOURCE.has(id) && !deck.querySelector('.srcline')
    && deck.querySelector('.m-card, .m-stat, .m-row, .m-lede')) {
    try {
      const plats = hidesChannel(id) ? await qAll('/api/platforms') : await q('/api/platforms');
      if (g !== gen) return;
      line = sourceLine(plats, {
        whole: hidesRange(id),
        only: !hidesChannel(id) && state.platform ? [state.platform] : null,
        fleet: !hidesChannel(id) && state.fleet ? state.fleet : null,
      });
    } catch { /* provenance never breaks a screen */ }
  }
  if (g !== gen) return;
  pageFoot({ basis: line, colophon }, deck);
}

/* The browser's own chrome in the paper the screen is drawn on. The two
   theme-color metas in index.html carry production's linen and near-black,
   and on an installed Android app they colour the status bar — a linen
   strip over Arkiv's white. They are rewritten here, only under the token,
   from the resolved --paper (no colour is written down twice; SPEC L5.1),
   and again when the phone's theme follows the OS across a change. The
   manifest's colours are one static file for every reader, so they wait for
   the flip (plan STEP 5). */
function akChrome() {
  const paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  if (!paper) return;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', paper));
}
akChrome();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', akChrome);

/* A FORM HALF FILLED IS NOT REDRAWN UNDER THE PERSON FILLING IT.
   This screen draws itself again when the phone comes back online, and when it
   is pulled down. Both emptied a hand-in that was typed and photographed at the
   car, the first one at the very moment the signal returned and he could have
   sent it. While something typed in a form is still there, neither happens; the
   refresh button asks first. A list's search box is not a form. What counts as
   typed is one rule for both builds (access.js typedHere), which the signed-out
   bar asks too. */
const typed = typedHere;
function refresh() {
  navigator.serviceWorker?.controller?.postMessage('skip-waiting');
  /* And ASK whether there is a new one, rather than only telling the current
     worker not to wait. skip-waiting is a message to the worker already
     installed; if the browser has not yet re-fetched /sw.js there is nothing
     waiting to skip, and a pull-to-refresh checks for new data while the code
     drawing it stays whatever this phone first downloaded. */
  navigator.serviceWorker?.getRegistration?.().then((r) => r?.update()).catch(() => {});
  render();
}
refreshBtn.onclick = () => { if (typed() && !confirm('What you typed is not saved yet. Draw the page again and lose it?')) return; refreshBtn.classList.add('on'); refresh(); setTimeout(() => refreshBtn.classList.remove('on'), 600); };

addEventListener('hashchange', render);
addEventListener('online', () => { if (!typed() && !formOpen()) render(); });
/* Who is signed in, before the first screen: which tabs show, which screen is
   home, and whether sign-in is required at all depend on it. */
installFetchGuard();
loadWho().then(() => {
  if (!mayDraw()) return;                       // the sign-in page, or nothing at all (access.js)
  /* The day everybody must sign in, while one is set (golive_notice.js). */
  if (who.notice) import('../golive_notice.js').then((m) => m.noticeBand(who.notice, { host: root })).catch(() => {});
  /* Tabs whose screen this role does not open are not offered. */
  for (const b of tabs.children) {
    const t = TABS.find((x) => x.id === b.dataset.tab);
    b.hidden = Boolean(t) && !canOpenView(t.route, '', '', { phone: true });
  }
  const band = previewBand();
  if (band) head.after(band);
  if (!location.hash || (gated() && homeOf() === 'account' && parseHash().view === 'today')) location.hash = href(homeOf());
  render();
  /* The chat assistant: the whole screen when open, a button in the header
     when not (agentchat.js). */
  mountAssistant({ dock: chatDock });
});

/* ── the worker ─────────────────────────────────────────────────────────
   Registered after first paint: a phone on a bad connection should spend its
   first second on the screen the reader asked for, not on priming a cache. */
if ('serviceWorker' in navigator) {
  /* A NEW worker taking over means the shell in the cache is new too, and the
     modules this page is running are the old ones — a worker swap does not
     re-evaluate scripts that have already loaded. So the page reloads once.
     ─────────────────────────────────────────────────────────────────────
     Without this, a deploy reaches the cache and stops there: the reader keeps
     looking at the previous build until they happen to cold-start the app.
     Measured on a real phone on 2026-09-03, though the version string never
     changing (api/public/sw.js) meant nothing ever got this far.

     Guarded, because controllerchange fires again for the worker that the
     reload itself brings up, and an unguarded reload here is a boot loop on
     the one screen a reader cannot escape.

     NOT ON THE FIRST CLAIM (2026-12-30). A phone that has never opened the
     app has no worker; the first one claims the page a few seconds after it
     drew, and that fired the same reload with nothing stale to replace: every
     module had just come from the network. On production every first visit
     asked for its document again, 6.7 and 8.7 s in, and drew the page twice:
     Overview went back to nothing at 11 s and was whole at 23. The desktop
     has skipped it since 2026-11-12 (swreg.js, 1); this shell kept the old
     behaviour, written down there as known and never timed. What the reload
     also did, putting the first screen in the worker's cache for an offline
     open, warmShell() does without throwing the page away. */
  let controlled = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!controlled) {
      controlled = true;
      import('../swreg.js').then((m) => m.warmShell(window)).catch(() => { /* kept on the next visit instead */ });
      return;
    }
    if (reloading) return;
    reloading = true;
    /* The same rule: the new version waits until the form is saved or left. */
    const go = () => { if (typed()) setTimeout(go, 5000); else location.reload(); };
    go();
  });
  addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* http, or blocked */ });
  });
}
