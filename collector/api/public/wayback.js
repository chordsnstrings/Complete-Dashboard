/* THE WAY BACK (docs/AUDIT.md "2026-12-29: finding your way on the desktop").
   ─────────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG, measured on production's own pages: every page was drawn from
   its top, the browser's Back included, so somebody working down a list of 150
   drivers lost the row after each one opened. A driver's page said "Drivers / name"
   whichever page it was opened from, and the menu lit Drivers over a driver
   opened from Cash held by drivers. The browser cannot put the place back by
   itself: at the moment it tries, the page is still a skeleton.

   WHAT THIS DOES.
   1. Every entry of the browser's history carries a number and, on a page reached
      from a link, the page it was opened FROM (history.state.fm). Moving between
      the tabs of one driver keeps it: the way back is still the list.
   2. Leaving a page writes down which link or row was pressed, how far down the
      window it stood, and how far the page was scrolled (sessionStorage: this
      tab, this visit).
   3. Coming back to an entry finds that same link again, opens the folded rows if
      it is among them, and holds it at the same height while the page fills in
      above it. It lets go the moment the reader scrolls, presses or types.
      A page drawn again with fresher figures is held the same way (wayKeep).
   4. A page reached from a link says "Back to <the page>", and the menu keeps that
      page lit (sidemenu.js). Opened from an address, it names its usual page, as
      before.

   history.replaceState(null, …) anywhere in the app would wipe the number off the
   entry: it is written with history.state (test/way_back.test.mjs reads for it). */
import { $, el, esc } from './ui.js';
import { icon } from './icons.js';
import { placeAt, placeOf } from './menu.js';

const KEEP = 40;                 // pages remembered in one tab
const KEY = 'fleet.way';
const PRESSED_MS = 4000;         // a press this old did not cause the move
const SETTLE_MS = 1200;          // after the page has drawn: late panels
const CAP_MS = 12000;            // a page that never settles is let go
let cur = null;                  // this entry: { id, i, from }
let pressed = null;              // the last link or row pressed in the page
let due = null;                  // what was written down for the entry just come back to
let hold = null;                 // the hold in progress

const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
const write = (id, rec) => {
  const all = read(); all[id] = rec;
  const ids = Object.keys(all); for (const x of ids.slice(0, Math.max(0, ids.length - KEEP))) delete all[x];
  try { sessionStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage refused: the page opens at its top, as it did */ }
};
const mark = (fm) => { try { history.replaceState({ ...(history.state || {}), fm }, ''); } catch { /* a sandboxed frame */ } };
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const parts = (hash) => { const [view = '', param = ''] = String(hash || '').replace(/^#/, '').split('?')[0].split('/'); return { view, param }; };

/* The link or the row pressed: a link by its address and which of the links with
   that address it is; a row that opens a page by its own words. */
const ROW = 'button,tr,li,[data-href]';
function describe(t) {
  const page = t.closest?.('#view,#viewShow'); if (!page) return null;
  const a = t.closest('a[href^="#"]');
  const what = a || t.closest(ROW); if (!what || !page.contains(what)) return { at: Date.now() };
  const rec = { at: Date.now(), ...stands(what) };
  if (a) { rec.href = a.getAttribute('href'); rec.nth = same(page, rec.href).indexOf(a); } else { rec.tag = what.tagName; rec.words = words(what); }
  return rec;
}
/* Where a row stands: on the screen, and inside the frame a long table scrolls in
   (Every booking: a hundred rows in a frame of eleven; without its own place the
   page came back to the frame's first rows). */
const frameOf = (n) => { for (let p = n?.parentElement; p && p.id !== 'view'; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return null; };
const stands = (n) => { const f = frameOf(n); return { top: n.getBoundingClientRect().top, ...(f ? { inY: f.scrollTop, inX: f.scrollLeft } : {}) }; };
const same = (root, h) => [...root.querySelectorAll('a[href^="#"]')].filter((x) => x.getAttribute('href') === h);
const words = (n) => n.textContent.replace(/\s+/g, ' ').trim().slice(0, 90);
function find(root, rec) {
  if (!rec.href && !rec.tag) return null;
  if (rec.href) { const all = same(root, rec.href); return all[rec.nth] || all[0] || null; }
  return [...root.querySelectorAll(rec.tag.toLowerCase())].find((x) => words(x) === rec.words) || null;
}

/** Once, before the first page. `lit()` names the menu's page for the one on
    screen, so a page opened from it can keep it lit. */
let litNow = () => null;
export function startWay({ lit }) {
  litNow = lit;
  try { history.scrollRestoration = 'manual'; } catch { /* the page opens at its top */ }
  cur = history.state?.fm || { id: newId(), i: 0, from: null };
  if (!history.state?.fm) mark(cur); else due = read()[cur.id] || null;   // a reload comes back to its place too
  document.addEventListener('click', (e) => { pressed = describe(e.target) || null; }, true);
  addEventListener('pagehide', () => leave());
}
/* Left without a press (the browser's Forward, a reload): the row the reader last
   came back to is still the place, while it is on the screen. */
let last = null;
function lastSeen() {
  if (last?.id !== cur.id) return null;
  const v = $('#view'), n = v && find(v, last.at), r = n?.getBoundingClientRect();
  return r?.height && r.bottom > 0 && r.top < innerHeight ? { ...last.at, ...stands(n), inHand: n.contains(document.activeElement) } : null;
}
/* A page left while it is being drawn again has no row on it yet and stands where a
   half-empty page can be scrolled to. That was written down as the reader's place
   (2026-12-30: Cars left during a refresh, come back to at 521 px and not at the row,
   4,789 px down; 7 test runs of 14 with the machine busy). Until the hold has found
   its place, the place left is the one still owed. */
function leave(owed = hold?.owed?.()) {
  if (!cur) return;
  const by = pressed && Date.now() - pressed.at < PRESSED_MS ? pressed : null;
  if (!by && owed) { write(cur.id, { y: owed.y, at: owed.at }); return; }
  write(cur.id, { y: Math.round(scrollY), at: by || lastSeen() });
}
/** The same page is about to be drawn again, because the server's answer differed
    (app.js data:refreshed): the reader is held where they are. Two answers close
    together draw it twice, the second while the first is still a skeleton, and
    the place asked for then was the page's top (2026-12-29: a list come back to,
    and lost a second later). A place still being held stays the one owed. */
export function wayKeep() {
  if (hold || due || !cur) return;
  const at = lastSeen(); due = scrollY || at ? { y: Math.round(scrollY), at, still: true } : null;
}

/** The address changed. Called while the page that is being left is still drawn. */
export function wayMoved(oldUrl) {
  if (!cur) return;
  const owed = hold?.owed?.(); hold?.();
  /* Pressed in the page, not in the menu or the search box: only then is this page the way there. */
  const byLink = Boolean(pressed && Date.now() - pressed.at < PRESSED_MS);
  leave(owed); pressed = null;
  const was = cur; const st = history.state?.fm;
  if (st) { cur = st; due = read()[st.id] || null; return; }
  const old = `#${String(oldUrl || '').split('#')[1] || ''}`; const a = parts(old), b = parts(location.hash);
  const one = a.view === b.view && a.param === b.param;
  /* The next tab of the same driver, or the same page over other dates, was
     opened from wherever this one was. A page of the menu was opened from nowhere. */
  const from = one ? was.from : placeOf(b.param ? `${b.view}/${b.param}` : b.view) ? null
    : { hash: old === '#' ? '#target' : old, label: title(), line: byLink ? litNow() : null, i: was.i };
  cur = { id: newId(), i: was.i + 1, from }; due = null;
  mark(cur);
}
const title = () => $('#viewTitle')?.textContent.trim() || 'the last page';

/** The menu page a detail page was opened from, or null. */
export const cameFrom = () => cur?.from?.line || null;

/** The page has been emptied and is about to fill: hold the place come back to. */
export function wayHold(root) {
  /* Drawn again before it had settled: the same place is still owed. */
  const rec = due || hold?.rec || null; due = null; hold?.();
  if (!rec || (!rec.y && !rec.at)) return;
  if (rec.at) last = { id: cur.id, at: rec.at };
  let until = performance.now() + CAP_MS, got = null, there = false, drawnAll = false, over = false, opened = false, mine = null, tall = 0;
  const align = () => {
    if (over) return;
    if (!root.isConnected || performance.now() > until) { stop(); return; }
    /* Moved with the window's own scroll bar, which no page is told of: the page is
       as tall as it was, and not where it was put. */
    if (mine !== null && tall === document.documentElement.scrollHeight && Math.abs(scrollY - mine) > 2) { stop(); return; }
    const row = rec.at ? find(root, rec.at) : null;
    const shut = row?.closest('tr[hidden],[hidden] tr');
    if (shut && !opened) { opened = true; const b = root.querySelectorAll('.foldbtn'); [...b].filter((x) => x.getAttribute('aria-expanded') !== 'true' && holds(x, row)).slice(0, 1).forEach((x) => x.click()); }
    if (row && row.getClientRects().length) {
      if (row !== got && rec.at.inY != null) { const f = frameOf(row); if (f) { f.scrollTop = rec.at.inY; f.scrollLeft = rec.at.inX; } }
      const d = row.getBoundingClientRect().top - rec.at.top;
      if (Math.abs(d) > 1) scrollBy(0, d);
      /* The row, or the one drawn in its place when the page was drawn again. */
      if (row !== got) { got = row; if (!rec.still) (row.closest('tr,li') || row).classList.add('came-back'); if (rec.at.href && (!rec.still || rec.at.inHand) && (!document.activeElement || document.activeElement === document.body)) row.focus?.({ preventScroll: true }); }
      there = true;
    } else if (!got) { scrollTo(0, rec.y); if (!rec.at && Math.abs(scrollY - rec.y) <= 2) there = true; }
    if (there && drawnAll) { drawnAll = false; until = Math.min(until, performance.now() + SETTLE_MS); }
    mine = scrollY; tall = document.documentElement.scrollHeight;
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(align) : null; ro?.observe(root);
  const poll = setInterval(align, 120);
  const HANDS = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  const stop = () => {
    if (over) return; over = true; clearInterval(poll); ro?.disconnect(); hold = null;
    HANDS.forEach((h) => removeEventListener(h, stop, true));
    setTimeout(() => root.querySelectorAll('.came-back').forEach((x) => x.classList.remove('came-back')), 1800);
  };
  HANDS.forEach((h) => addEventListener(h, stop, { capture: true, passive: true }));
  hold = stop; hold.rec = rec; hold.owed = () => (there ? null : rec); hold.settle = () => { drawnAll = true; align(); };
  align();
}
/* The button that opens this table's folded rows: the nearest one around both. */
const holds = (btn, row) => { for (let n = btn.parentElement; n && n.id !== 'view'; n = n.parentElement) if (n.contains(row)) return true; return false; };
/** The page has drawn: once the place is found, a little longer for what still
    arrives, then let go. A list that comes later than the page is waited for. */
export const waySettled = () => hold?.settle();

/** "Back to <the page>" in place of the path's first name, on a page reached from
    a link. Called after the path has been written; a page with no path has none. */
export function wayCrumb(crumb) {
  if (!crumb || crumb.style.display === 'none') return;
  const first = crumb.querySelector('a'); const from = cur?.from;
  if (!from) { if (first && !first.querySelector('.ico')) { first.classList.add('bk'); first.insertAdjacentHTML('afterbegin', icon('arrow-left')); } return; }
  const a = el('a', 'bk', `${icon('arrow-left')}Back to ${esc(from.label)}`); a.href = from.hash;
  a.addEventListener('click', (e) => {
    const n = from.i - cur.i; if (e.metaKey || e.ctrlKey || e.shiftKey || e.button || n >= 0) return;
    /* The entry itself, so the row is there; its address, if the history has moved under us. */
    e.preventDefault(); const want = from.hash;
    addEventListener('hashchange', () => { if (location.hash !== want) location.hash = want; }, { once: true });
    history.go(n);
  });
  if (first) first.replaceWith(a); else crumb.prepend(a);
}
