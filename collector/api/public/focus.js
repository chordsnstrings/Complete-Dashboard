/* FOCUS — the page leads with its figures; the explanation folds under ⓘ.
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-10-22: "It feels the site is extremely verbose. People
   have to read through everything to understand what is being shown and what
   the action points are … the same information that they are getting should
   be the same however, the actual page looks daunting due to
   over-explanation. It's not a dashboard, it's a manuscript." Then, having
   gone through a demo of every page built from a production snapshot with
   the rules below applied: "change in production, go live".

   WHAT WAS MEASURED (docs/AUDIT.md, "Verbosity", 2026-10-22). 141 pages on
   production through bin/prod-mirror.mjs, every visible text node classed as
   prose, table, figure, label, heading, control or chart: the median page
   carried 620 words of visible prose against the redesign plan's budget of
   120, its first screen 110 words of prose against 5 figures, and 53% of the
   long blocks were explanation, 17% method, 3% anything a reader could act
   on. The demo's rules — these rules — took the median page of 106 to 194
   visible words and its longest visible block from 74 words to 15, and a
   script confirmed that every number on each page was still on it.

   WHAT THIS DOES, AND WHAT IT NEVER DOES.
   · It removes nothing and moves nothing. A long explanation is MARKED
     (data-fx="fold") and arkiv.css hides it until the reader opens its
     panel's "ⓘ notes", where it reappears in its own place. Every figure,
     table, chart and absence reason stays in the page, one click away.
   · The house principle stands: a figure that cannot be measured is shown
     absent with the true reason. The absence stays on the face of the page
     (its label is short, or it is a tile value, which this never touches);
     only the long reason folds, and it folds into the panel it explains.
   · What stays visible as it is: a block of 15 words or fewer; a block that
     is mostly figures (a figure cell that happens to be styled as prose); an
     error. What stays visible cut to ONE line: the first caption under a
     panel's heading — the line that says how to read the chart — every
     warning, with a red dot, and every statement that a figure is absent,
     refused or not compared (data-fx="lead" / "flag" / "absent"). A tile's sub-line
     over 8 words is cut to one line too, and keeps the whole line as its
     title (data-fx="clamp"). Opening the panel's notes uncuts all of them.
   · A container that holds both prose and figures is left whole: hiding it
     would hide figures, and wrapping its text would rewrite a renderer's
     DOM under it.
   · Only under the Arkiv skin. The Classic skin is held byte-frozen
     (HANDOFF §6.5, arkiv_classic_frozen), so this never marks its DOM.
   · A reader who wants every word turns it off with the control bar's
     "ⓘ notes" button, remembered per browser (fleet.focus), and the
     pre-paint script in index.html stamps the choice before first paint.

   WHY MARKS AND NOT MOVES. Panels fill late (each fetches its own data) and
   some re-render on a clock (Target, every minute). A pass that moved nodes
   into a fold would fight those renderers: the moved node would keep being
   updated in the wrong place, and a re-render would leave the fold holding
   stale copies. A mark rides with its node, a re-render that drops the node
   drops the mark, and the observer below marks whatever arrives. */

import { shellContract } from './shell.js';

const KEY = 'fleet.focus';
const WORDS = /[A-Za-z0-9][A-Za-z0-9'’.,%+−\-/:]*/g;
const NUMS = /\d[\d,]*(?:\.\d+)?/g;
const words = (s) => (s.match(WORDS) || []).length;
const nums = (s) => (s.match(NUMS) || []).length;
const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

/* Where prose lives, nearest first, and what is never prose to this pass. */
const BLOCK = 'p, li, .note, .cap, dd, blockquote, .vdct-sub, .vdct-rec, .sp-ev, .sp-hint, .sub, .lede, .why';
/* .dday-pt and .dday-facts are a day list's places and figures — a pick-up,
   a drop-off, "83.11 km", "AED 374.00 fares forgone" — data, not prose. A
   long address with its label passed 15 words and was folded out of sight
   ("Downtown - برج خليفة - وسط مدينة دبي - دبي - United Arab Emirates"
   under "pick-up"; found by the review of 2026-11-11). */
/* .legend and .hp-key are a chart's key: which mark is which. Over 15 words
   they were folded as prose, so the hour chart and the month chart stood with
   no key on the page while the source had one (audit, month-target #9). */
const NOT_PROSE = '.legend, .hp-key, svg, td, th, button, select, option, input, label, textarea, .kpi, h1, h2, h3, h4, summary, '
  + '.num, .hb, .hbars, .track, .sechd, .pill, .chip, .fx-more, details:not([open]), .dday-pt, .dday-facts';
const HOLDS_DATA = 'table, svg, canvas, .kpi, .kpis, .panel, .cband, .chartscroll, .hbars, button, select, input, details';
const HOST = '.panel, section.cband, section, form, fieldset';
/* What makes an element a LAYOUT rather than a paragraph: it holds blocks.
   See blocksIn() — "A ROW IS NOT A PARAGRAPH". */
const LAYOUT = 'div, section, article, ul, ol, dl, table, figure, header, footer, nav, aside, form, fieldset';

/* A statement that a figure is ABSENT, refused or not compared stays on the
   face of the page, cut to one line: the house principle is that a figure
   that cannot be measured is shown absent WITH its reason, and a fold would
   leave the reader a blank where the page used to say why. The first line
   says that it is absent; the rest opens with the panel's notes. The words
   are the audit's own (docs/AUDIT.md "Verbosity": 13% of the long blocks). */
const ABSENT = new RegExp([
  'not a (?:difference|figure|value) of zero', '\\bnot (?:a )?zero\\b', '\\babsent\\b',
  '\\bnot (?:yet )?(?:collected|measured|stated|compared|known|reported|recorded|priced|held|published|sent|filed|served)\\b',
  '\\bno (?:[A-Za-z-]+ ){0,2}(?:data|reading|figure|statement|period|record|report|fare|position|price|row)s?\\b',
  '\\bnothing (?:was|is|has been) (?:measured|compared|collected|recorded)\\b', '\\bcannot (?:be|say|tell)\\b',
  '\\bnever (?:as|shown as) zero\\b', '\\bunknown\\b', '\\brefus(?:e|ed|es)\\b', '\\bwithheld\\b',
  '\\bpredates?\\b', '\\bnot on record\\b', '\\bhas not been\\b', '\\bis missing\\b',
  '\\b(?:shown|open) to your role\\b'].join('|'), 'i');

const LEAD_WORDS = 15;     // a block this short is a line, not an explanation
const SUB_WORDS = 8;       // a tile's sub-line past this is cut to one line
const DENSE = 0.25;        // numbers per word above which a block is a figure cell

export const focusOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
/* Which skin is a TOKEN, as for the shell (shell.js shellContract: --pg-shell is
   0 in app.css and 1 in arkiv.css). No module reads the skin attribute
   (arkiv_skin §4), so the Classic skin's DOM is never marked. */
const arkiv = () => shellContract();

/** The verdict for one prose block: keep, fold, lead (one line), or flag (one line, red dot). */
export function decide(b, view, foot) {
  const t = clean(b.textContent);
  const w = words(t);
  if (!w) return 'keep';
  if (foot && foot.contains(b)) return b.closest('.pf-basis, .pf-principle') ? 'fold' : 'keep';
  /* Never folded: an error; what a role may not see (access.js says so in
     its own words, and a fold would read as "no data"); an empty state
     (charts.js empty(): "Nothing to show", with the reason); the person's identity
     card at the head of a driver page; and a line that only exists at the
     width where it is true (.phone-only, e.g. "scroll the chart"); and the
     card of a pair somebody is asked to judge (.sp-pair, #same-person), with
     what their answer did (.sp-said): the sentences there ARE the evidence.
     The merge HR's list contradicts stood folded behind "1 note" in a panel
     that looked empty, on the day it was the only pair to settle (2026-12-25);
     and the answer to a button a person just pressed (.depverdict). Check the
     month on Monthly payroll folded "2 of 2 rows would be recorded, totalling
     AED 7,700.00. Nothing has been written": the page looked as if nothing
     had happened (2026-12-25, test/ledger_ui.test.mjs).
     And the account pages: a role, what a role is not shown, how to send an
     invitation and "saved" were folded, so "Your roles" and "Not shown" were
     headings with nothing under them (found 2026-12-25 by
     test/access_pages.test.mjs). A <dd> is the answer to its <dt>, so none
     is folded on any page.
     Since 2026-12-28 every block of the Access and Account pages (.acx-page)
     stays whole. The list above named the pieces one by one, and the next
     piece was cut again: "Nobody is obliged to sign in to attest, and
     unattested access would end. Open one here; once sign-in is required they
     open on the 1st …", and the question before "End these" itself. The
     sentences there say what is about to happen to somebody's access. They are
     written in one or two sentences instead (test/access_pages.test.mjs). */
  if (b.closest('.acx-page, dd, .acx-list, .acx-link, .acx-msg, .acx-flash, .err, .error, .failbox, .empty, .access-closed, .access-withheld, .idcard, .phone-only, .sp-pair, .sp-said, .depverdict, .depsentence, [role="alert"]')) return 'keep';
  const warn = b.matches('.note.warn, .note.err, .warn') || !!b.closest('.note.warn, .note.err');
  if (w <= LEAD_WORDS) return 'keep';
  if (warn) return 'flag';
  /* The absence band's reason line (ui.js absenceBand(), "† what this page
     does not know — the true reason for each") is BY CONSTRUCTION why a
     figure is absent, whatever words it uses. The phrase list above missed
     the ones that name their own gap — "The channel filed these bookings with
     no distance on them…" under "Bookings carrying no distance 47" — and the
     band folded the reason away, leaving a count of what is missing over no
     reason at all (found by the phone pass, 2026-11-12; the desktop's band is
     the same markup). It stays on the face, cut to its first line, like every
     other absence. */
  if (ABSENT.test(t) || b.matches('.absb-why')) return 'absent';
  if (nums(t) / w > DENSE || b.querySelector('.n, .num, b.big, .tg-v')) return 'keep';
  if (b.matches('p.cap') && b.previousElementSibling?.matches('h3') && b.parentElement?.matches('.panel')) return 'lead';
  // A block that links somewhere is where a reader goes next: one line, not a fold.
  if (b.querySelector('a[href]')) return 'lead';
  return 'fold';
}

/* Every prose block under root that this pass has not judged yet. */
function blocksIn(root, view) {
  const out = new Set();
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (!n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const el = n.parentElement;
      return !el || el.closest(NOT_PROSE) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n; (n = w.nextNode());) {
    const el = n.parentElement;
    let b = el.closest(BLOCK);
    if (!b || !root.contains(b)) {
      b = el.closest('div, section, span') || el;
      /* A ROW IS NOT A PARAGRAPH.
         ─────────────────────────────────────────────────────────────────
         A text node with no prose block around it is judged by the nearest
         div, section or span, and for most text that is the element that
         holds it. For a LINK's text it is not: "open ↗" sits in an <a>, and
         the nearest div above it is the whole row the link belongs to. So
         the row was judged as one paragraph: over 15 words, sparse in
         numbers, and holding a link, it was marked "lead", and arkiv.css cut
         every lead to one line (-webkit-line-clamp:1, overflow:hidden).

         Found on production 2026-11-11, from the operator's screenshot of a
         driver's day ("unbooked journey in the drivers page are not
         properly formatted and doesn't show actionable data"). The day list
         of 10 Nov for the driver on L59841 had all seven of its rows marked
         — five jobs and two unbooked journeys — each cut from 105 px to 50:
         the start time ellipsised ("16:40…"), the end time printed over the
         row's label, and every address, distance, fare, place, kilometre
         figure and link below the first line clipped away. The sweep of all
         141 pages (docs/AUDIT.md, "Rows cut to one line") found the same
         fault in the attribution panel of all seven Unauthorized-trips
         pages; every other marked element was a real prose block.

         An element that holds blocks is a layout — a row, a card, a panel
         body — and its own stray text (a link, a label) is not prose. The
         design already says a container of prose and figures is left whole
         (the header of this file); this is that rule, applied where the
         fallback climbed into one. Only the fallback: a BLOCK the selector
         named (.cap, .note, p…) is still judged as it always was. */
      if ([...b.children].some((c) => c.matches(LAYOUT))) continue;
    }
    if (!root.contains(b) || b === root || b === view || b.dataset.fx) continue;
    if (b.querySelector(HOLDS_DATA)) continue;
    out.add(b);
  }
  return out;
}

const hostOf = (b, view, foot) => {
  if (foot && foot.contains(b)) return foot;
  const h = b.parentElement?.closest(HOST);
  return h && view.contains(h) && h !== view ? h : view;
};

/* Exported for the phone (m/focus-m.js), whose sections take the same toggle
   with the same words; on the phone it is a 44px target (m/arkiv-m.css §22). */
export function toggleFor(host, view) {
  let btn = [...host.children].find((c) => c.classList?.contains('fx-more'));
  const hidden = host.querySelectorAll('[data-fx="fold"]').length;
  const cut = host.querySelectorAll('[data-fx="lead"], [data-fx="flag"], [data-fx="absent"], [data-fx="clamp"]').length;
  if (!hidden && !cut) { btn?.remove(); return; }
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'fx-more';
    btn.addEventListener('click', () => { host.classList.toggle('fx-open'); label(btn, host); });
    host.append(btn);
  } else if (btn !== host.lastElementChild && host !== view) host.append(btn);
  btn.dataset.n = String(hidden);
  label(btn, host);
}
function label(btn, host) {
  const n = +btn.dataset.n || 0;
  const open = host.classList.contains('fx-open');
  /* The page footer says "sources": the desktop's #pageFoot, and the footer
     ui.js pageFoot() draws INSIDE a container that is not #view — the
     phone's deck, and a desktop tab inside the phone's fallback. Only the
     phone draws that inline form, so the desktop's own labels do not move. */
  const foot = host.id === 'pageFoot' || host.classList.contains('pf-inline');
  const what = foot ? 'sources' : n ? `${n} note${n === 1 ? '' : 's'}` : 'more';
  const text = open ? `Hide ${foot ? 'sources' : 'notes'}` : `ⓘ ${what}`;
  /* WRITTEN ONLY WHEN IT CHANGES. Assigning textContent replaces the button's
     text node even when the words are the same, and that replacement is a
     childList mutation inside #view — the subtree startFocus() observes. So
     every pass that relabelled its toggles scheduled the next pass 120ms
     later, for as long as the page stayed open: measured 2026-11-12 on
     #target at rest, 144 rewrites of its 6 toggles in 3 s — focusView's walk
     over the whole page eight times a second, on every page with a toggle,
     since FOCUS went live. On the phone, whose pass runs inside the observer's
     own callback (m/focus-m.js), the same write hung the page outright. */
  if (btn.textContent !== text) btn.textContent = text;
  if (btn.getAttribute('aria-expanded') !== String(open)) btn.setAttribute('aria-expanded', String(open));
}

/** One pass over the page: judge what is new, then give each panel its toggle. Idempotent. */
export function focusView() {
  const view = document.getElementById('view');
  const foot = document.getElementById('pageFoot');
  if (!view || !arkiv()) return;
  focusIn(view, foot);
  // The control bar's sentence ("the date range does not apply here") is the
  // control's own business: it becomes the bar's tooltip, said where it applies.
  const a = document.getElementById('fApplies'), bar = document.getElementById('filters');
  if (a && bar) bar.title = clean(a.textContent);
}

/** The same pass over any container and its footer: #view on the desktop
    (focusView above), and on the phone the desktop module its fallback draws
    for a driver's or a car's tab (m/focus-m.js).

    `looseHost: false` is the phone's one difference, and only for that
    container. A block whose nearest host is the container ITSELF — no panel,
    no section around it — gets its toggle appended to the end of the whole
    container on the desktop, which on a 390px screen is a screenful or more
    below the line it opens. There it is left whole instead: a fold whose way
    back in is out of sight is a fold the reader never finds, which is the
    "nothing removed" promise kept in letter and broken in fact.

    The footer may sit INSIDE the container (the phone's inline footer), so
    every host is looked up with the footer known — on the desktop #pageFoot
    is outside #view and nothing changes. */
export function focusIn(view, foot, { looseHost = true, pays = 0 } = {}) {
  const hosts = new Set();
  const loose = (b) => !looseHost && hostOf(b, view, foot) === view;
  for (const root of [view, foot].filter(Boolean)) {
    for (const b of blocksIn(root, view)) {
      const v = decide(b, view, foot);
      b.dataset.fx = v !== 'keep' && loose(b) ? 'keep' : v;
      if (b.dataset.fx !== 'keep') hosts.add(hostOf(b, view, foot));
    }
  }
  for (const s of view.querySelectorAll('.kpi .s, .kpi .t-sub, .kpi .sub')) {
    if (s.dataset.fx) continue;
    const t = clean(s.textContent);
    if (words(t) > SUB_WORDS && !loose(s)) {
      s.dataset.fx = 'clamp';
      if (!s.title) s.title = t;
      hosts.add(hostOf(s, view, null));
    } else s.dataset.fx = 'keep';
  }
  /* A panel that holds no figure at all (a status message, a policy, a form's
     explanation) keeps its first line on the face of it: folding all of it
     would leave a heading over nothing. */
  for (const h of hosts) {
    if (h === view || h === foot || h.querySelector('table, svg, canvas, .kpi, .hbars')) continue;
    const said = [...h.querySelectorAll('[data-fx]')].some((m) => m.dataset.fx !== 'fold' && words(clean(m.textContent)) >= 4);
    const first = h.querySelector('[data-fx="fold"]');
    if (!said && first) first.dataset.fx = 'lead';
  }
  /* `pays` (the phone only): the words a panel's marks must hide before a 44px
     toggle is shorter than the words. The phone's own screens had this rule
     (m/focus-m.js PAYS) and the desktop tabs shown on the phone did not, so a
     driver's Earnings tab grew 5664 -> 5704px for one line cut under "ⓘ more"
     (Stage 5, 2026-12-25; test/phone_focus_motion.test.mjs section 3). */
  if (pays) {
    for (const h of hosts) {
      const marks = [...h.querySelectorAll('[data-fx]:not([data-fx="keep"])')].filter((m) => hostOf(m, view, foot) === h);
      const hidden = marks.reduce((n, m) => n + Math.max(0, words(clean(m.textContent)) - (m.dataset.fx === 'fold' ? 0 : SUB_WORDS)), 0);
      if (hidden < pays) for (const m of marks) m.dataset.fx = 'keep';
    }
  }
  // Re-count every host that holds a mark, not only the new ones: a panel
  // whose body re-rendered may have lost marks and must say so. The footer is
  // named, so a footer INSIDE the container (the phone's) counts as itself.
  for (const m of view.querySelectorAll('[data-fx]:not([data-fx="keep"])')) hosts.add(hostOf(m, view, foot));
  if (foot?.querySelector('[data-fx="fold"]')) hosts.add(foot);
  /* And every panel that still HOLDS A TOGGLE but no longer any mark: a body
     redrawn inside the same panel with nothing left to fold (the phone's
     fallback tab, and any desktop panel that keeps its element and refills
     its body) is named by neither loop above, so its "ⓘ 1 note" stayed on,
     opening nothing (the review of 2026-11-12; m/focus-m.js says where it
     was found). toggleFor() takes it off. The container's own toggle — a
     loose block's, counted over the whole container — is left as it was. */
  for (const b of view.querySelectorAll('.fx-more')) if (b.parentElement && b.parentElement !== view) hosts.add(b.parentElement);
  for (const h of hosts) toggleFor(h, view);
}

/* Exported for the phone's switch (m/focus-m.js focusSwitch): the same key,
   the same mark on <html>, so the two builds cannot disagree about it. */
export function applyFocus(on) {
  const r = document.documentElement;
  r.dataset.focus = on ? 'on' : 'off';
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private window */ }
  const b = document.getElementById('focusBtn');
  if (b) {
    b.setAttribute('aria-pressed', String(!on));
    b.textContent = on ? 'ⓘ notes' : 'ⓘ all text';
    b.title = on ? 'Explanations are folded under each panel. Click to show every word on every page.'
      : 'Every word is shown. Click to fold the explanations under each panel again.';
  }
}

let started = false;
/** Once, at boot: the control-bar button, the mark on <html>, and an observer that
    marks whatever the renderers add later. `section` is read on every pass so the
    Today strip knows whether it is on a Today page. */
export function startFocus({ section = () => null } = {}) {
  if (started || !arkiv()) return;      // the Classic skin is held byte-frozen: no mark, no button
  started = true;
  applyFocus(focusOn());
  const theme = document.getElementById('themeBtn');
  if (theme && !document.getElementById('focusBtn')) {
    const b = document.createElement('button');
    b.id = 'focusBtn'; b.type = 'button';
    b.addEventListener('click', () => applyFocus(document.documentElement.dataset.focus !== 'on'));
    theme.before(b);
    applyFocus(focusOn());
  }
  let timer = 0;
  const run = () => {
    timer = 0;
    document.documentElement.dataset.fxSec = section() || '';
    focusView();
  };
  const host = document.querySelector('main') || document.body;
  new MutationObserver((list) => {
    if (timer) return;
    if (!list.some((m) => m.target.closest?.('#view, #pageFoot') || [...m.addedNodes].some((n) => n.id === 'view'))) return;
    timer = setTimeout(run, 120);
  }).observe(host, { childList: true, subtree: true });
  run();
}
