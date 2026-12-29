/* THE MENU ON THE LEFT (docs/AUDIT.md "2026-12-29: finding your way on the desktop").
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-29: "The UI with the nested links on desktop became too
   complicated for the users. How can we make it easier whilst keeping the
   terminologies same?", and then: "Let's complete the menu but remember the menu
   should be retractable and with micro animations and preferably with icons that
   over the time will be easier to understand".

   WHAT WAS HERE. Eight section links beside the wordmark, up to three rows of
   page links under them, a switch between two "twin" pages under those, and on
   four pages of five a second row of tabs inside the page. Up to 56 choices stood
   above the first figure.

   WHAT IS HERE NOW, all of it from one list (menu.js):
     · the menu: My pages, then the eight sections, one open at a time, each with
       its lines. It folds to its icons (the button, or the [ key), and the choice
       is remembered in this browser. Folded, a section shows its lines beside its
       icon under the hand, the keyboard or a press;
     · ONE row of tabs under the title: the pages of the line you are on. A page
       that has tabs of its own shows them as a "Show" list beside its title, so
       there is never a second row (ui.js tabBar asks tabsOnScreen());
     · one box for a page, a driver or a plate (finder.js, loaded when opened);
     · a mark beside the title: the same drawing as in the menu, which is how a
       drawing comes to be known.

   In a window too narrow for the icons (820px and under) the menu is a drawer
   behind the button at the top of the page.

   Nothing here decides what anybody may open: access.js does, and a page a role
   cannot open is on no list. Movement is motion.css's. */
import { $, el, esc, oneRowOfTabs } from './ui.js';
import { state, href } from './data.js';
import { icon } from './icons.js';
import { SECTIONS, LINES, DESKS, VIEWS, placeOf, placeAt, lineOf, DRILL_PAGE, sectionOf } from './menu.js';
import { canOpenView, who } from './access.js';
import { cameFrom } from './wayback.js';

const root = globalThis.document?.documentElement;
const NAV = 'fleet.nav';                  // 'open' | 'mini', only once somebody has chosen
const MINE = 'fleet.mypages';             // { desk, add: [], off: [] }
const WIDE = 1200;                        // from here the menu stands open by itself
const DRAWER = globalThis.matchMedia?.('(max-width: 820px)') || { matches: false };
const keep = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage refused: it lasts for this page */ } };
const kept = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const may = (id) => { const p = placeOf(id); return Boolean(p) && canOpenView(p.view, p.param || '', p.param || ''); };
const to = (p) => href(p.view, p.param);
const mini = () => root.dataset.nav === 'mini' && !DRAWER.matches;

/* ── what is lit ──────────────────────────────────────────────────────────── */
/** The name of the menu the page on screen belongs to: its own, else the page it
    was opened from (wayback.js), else the page its kind usually comes from. */
export function litPage() {
  const own = placeAt(state.view, state.param); if (own) return own;
  const from = cameFrom(); if (from && placeOf(from)) return from;
  if (DRILL_PAGE[state.view]) return DRILL_PAGE[state.view];
  const sec = SECTIONS.find((s) => s.id === sectionOf(state.view, state.param));
  return sec ? sec.to : null;
}
/* The names of a line this reader may open; the first of them names the line. */
const openIds = (ids) => ids.filter(may);

/* ── my pages ─────────────────────────────────────────────────────────────── */
let mine = null;
function readMine() {
  if (mine) return mine;
  let m = {}; try { m = JSON.parse(kept(MINE) || '{}') || {}; } catch { /* written by hand, or not at all */ }
  const list = (x) => (Array.isArray(x) ? x.filter((i) => typeof i === 'string' && placeOf(i)) : []);
  mine = { desk: Object.hasOwn(DESKS, m.desk) ? m.desk : null, add: list(m.add), off: list(m.off) }; return mine;
}
const saveMine = (m) => { mine = m; keep(MINE, JSON.stringify(m)); };
/** The desk: chosen here, else the first role of whoever signed in, else everyone's. */
export const deskNow = () => readMine().desk || (who.signedIn && (who.preview ? [who.preview] : who.roles || []).find((r) => DESKS[r])) || 'ALL';
export function myPages() {
  const m = readMine(); const base = DESKS[deskNow()].pages;
  return [...base.filter((id) => !m.off.includes(id)), ...m.add.filter((id) => !base.includes(id))].filter(may);
}
export const isMine = (id) => myPages().includes(id);
export function togglePin(id) {
  const m = readMine(); const base = DESKS[deskNow()].pages; const on = isMine(id);
  const less = (l) => l.filter((x) => x !== id);
  saveMine(on ? { ...m, add: less(m.add), off: base.includes(id) ? [...less(m.off), id] : less(m.off) }
    : { ...m, off: less(m.off), add: base.includes(id) ? less(m.add) : [...less(m.add), id] });
  return !on;
}

/* ── the frame: made once, by shell.js buildShell() ───────────────────────── */
export function buildMenu(app, main) {
  const rail = el('aside', 'rail'); rail.id = 'rail'; rail.setAttribute('aria-label', 'Menu');
  rail.innerHTML = '<div class="rail-top"><a class="rail-word" href="#target"><span class="logo" aria-hidden="true"></span><span class="lb">FleetMirror</span></a></div>'
    + `<button type="button" id="findBtn" class="rail-find" aria-haspopup="dialog" title="Find a page, a driver or a car ( / )">${icon('search')}<span class="lb">Page, driver or plate</span><kbd class="lb" aria-hidden="true">/</kbd></button>`;
  const list = el('div', 'rail-list'); const nav = $('#nav'); nav.setAttribute('aria-label', 'Pages'); list.append(nav);
  const foot = el('div', 'rail-foot'); foot.id = 'railFoot';
  foot.innerHTML = `<button type="button" id="navFold" class="rail-fold" aria-controls="rail">${icon('panel-left')}<span class="lb"></span><kbd class="lb" aria-hidden="true">[</kbd></button>`;
  rail.append(list, foot);
  app.prepend(rail);
  $('#navFold').onclick = () => (DRAWER.matches ? drawer(false) : fold(root.dataset.nav === 'open'));
  $('#findBtn').onclick = () => find();
  const scrim = el('div', 'rail-scrim'); scrim.id = 'railScrim'; scrim.onclick = () => drawer(false); app.append(scrim);
  const fly = el('div', 'nv-fly'); fly.id = 'navFly'; fly.hidden = true; app.append(fly);
  flyHands(nav, fly);
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) { shutFly(); if (DRAWER.matches) drawer(false); } });
  fly.addEventListener('click', (e) => { if (e.target.closest('a')) shutFly(); });

  /* The title's own line: its mark, its name, and what can be done with it. */
  const h1 = $('#viewTitle'); const line = el('div', 't-line'); h1.before(line);
  const ic = el('span', 't-ic'); ic.id = 'viewIc';
  const show = el('div', 't-show'); show.id = 'viewShow';
  const pin = el('button', 't-pin'); pin.id = 'pinBtn'; pin.type = 'button'; pin.hidden = true;
  pin.onclick = () => { const id = placeAt(state.view, state.param); if (!id) return; const on = togglePin(id); drawMenu(); drawTitle(); nudge(on ? id : null); };
  line.append(ic, h1, pin, show);

  setFold(root.dataset.nav || (innerWidth >= WIDE ? 'open' : 'mini'));
  let was = innerWidth >= WIDE;
  addEventListener('resize', () => { const wide = innerWidth >= WIDE; if (wide !== was && !kept(NAV)) setFold(wide ? 'open' : 'mini'); else setFold(root.dataset.nav); was = wide; if (!DRAWER.matches) drawer(false); shutFly(); });
  document.addEventListener('keydown', keys);
  oneRowOfTabs(tabsOnScreen, placeShow);
  document.addEventListener('click', (e) => { for (const s of document.querySelectorAll('.tabs-show.open')) if (!s.contains(e.target)) s.shut?.(); if (deskBox && !deskBox.contains(e.target) && !e.target.closest('.nv-desk')) shutDesk(); });
  return main;
}

/* ── folding ──────────────────────────────────────────────────────────────── */
function setFold(how) {
  root.dataset.nav = how; window.roomNow?.(); const open = how === 'open'; const b = $('#navFold'); if (!b) return;
  const says = DRAWER.matches ? 'Close the menu' : open ? 'Fold the menu' : 'Open the menu';
  b.setAttribute('aria-expanded', String(open || DRAWER.matches)); b.title = `${says} ( [ )`; b.querySelector('.lb').textContent = says;
  shutFly(); if (nav()) for (const x of nav().querySelectorAll('.nv-b')) wordsOf(x);
}
const nav = () => $('#nav');
/* The page moves ONCE to its new width and then slides into place: drawing every
   chart and table again at each step of a widening column would stutter. */
function fold(shut) {
  const main = $('#app .main'); const before = main.getBoundingClientRect().left; const y = scrollY;
  setFold(shut ? 'mini' : 'open'); keep(NAV, shut ? 'mini' : 'open');
  const by = before - main.getBoundingClientRect().left;
  if (by && root.dataset.motion === 'on' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    main.style.setProperty('--nv-by', `${by}px`); main.classList.add('nv-slide'); clearTimeout(fold.t);
    fold.t = setTimeout(() => main.classList.remove('nv-slide'), 320);
  }
  scrollTo(0, y);
  setTimeout(() => window.__fleetMap?.invalidateSize?.(), 60);
}
export function drawer(open) {
  const was = root.dataset.drawer === '1'; if (was === open) return;
  if (open) { root.dataset.drawer = '1'; setFold(root.dataset.nav); } else delete root.dataset.drawer;
  const main = $('#app .main'); if (main) main.inert = open;
  $('#navOpen')?.setAttribute('aria-expanded', String(open));
  if (open) $('#navFold')?.focus(); else $('#navOpen')?.focus({ preventScroll: true });
}
function keys(e) {
  if (e.key === 'Escape') {
    if (deskBox) { shutDesk(true); return; }
    const s = document.querySelector('.tabs-show.open'); if (s) { s.shut?.(true); return; }
    if (!$('#navFly').hidden) { const b = flyFor; shutFly(); if (b && nav().contains(document.activeElement) === false) backTo(b); return; }
    if (root.dataset.drawer === '1') drawer(false);
    return;
  }
  if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) { e.preventDefault(); find(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey || /^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable) return;
  if (document.querySelector('dialog[open], .modal-back')) return;
  if (e.key === '[') { e.preventDefault(); if (DRAWER.matches) drawer(root.dataset.drawer !== '1'); else fold(root.dataset.nav === 'open'); }
  else if (e.key === '/') { e.preventDefault(); find(); }
}
/** The box that finds a page, a driver or a plate.
    WHAT IS TYPED WHILE IT IS FETCHED IS KEPT. The first time in a visit finder.js is
    asked for over the network; measured on production on 2026-12-29, "fuel" typed
    straight after "/" arrived as "uel", and after a click as "el". The keys are held
    from the moment it is asked for: Enter opens the first result, Escape calls it off. */
let held = null;
export function find() {
  shutFly(); drawer(false); if (held) return;
  const h = held = { typed: '', go: false, off: false };
  const on = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') h.off = true; else if (e.key === 'Enter') h.go = Boolean(h.typed);
    else if (e.key === 'Backspace') h.typed = h.typed.slice(0, -1); else if (e.key.length === 1) h.typed += e.key; else return;
    e.preventDefault(); e.stopImmediatePropagation();
  };
  addEventListener('keydown', on, true);
  const done = () => { held = null; removeEventListener('keydown', on, true); };
  import('./finder.js').then((m) => { done(); if (!h.off) m.openFinder({ mini: mini(), typed: h.typed, go: h.go }); }).catch(() => { done(); location.reload(); });
}

/* ── drawing it ───────────────────────────────────────────────────────────── */
let drawn = '';
let openSec = null;                 // the section standing open
let last = null;                    // the name lit the last time, for the marker's glide
const row = (id, label, more = '') => { const p = placeOf(id); const a = el('a', 'nv-a', `<span class="ic">${icon(p.ic)}</span><span class="lb">${esc(label || p.label)}</span>${more}`); a.dataset.page = id; a.dataset.name = label || p.label; return a; };

export function drawMenu() {
  const n = nav(); if (!n) return;
  const pages = myPages(); const secs = SECTIONS.map((s) => ({ ...s, lines: LINES[s.id].map(openIds).filter((l) => l.length) })).filter((s) => s.lines.length);
  const lit = litPage(); const here = lit ? lineOf(lit)?.sec : null; const inMine = pages.includes(lit);
  const sig = JSON.stringify([pages, deskNow(), secs.map((s) => s.lines)]);
  if (sig !== drawn) { build(n, pages, secs); drawn = sig; }
  /* The section of the page on screen stands open, unless the page is one of My
     pages: a list that opened by itself under every daily page would move the
     menu under the hand. */
  if (here && lit !== last && !inMine) openSec = here;
  if (openSec == null && !inMine) openSec = here;
  for (const s of n.querySelectorAll('.nv-sec')) opened(s, s.dataset.sec === openSec);
  light(n, lit, here, inMine); last = lit;
  for (const a of n.querySelectorAll('.nv-a')) a.href = to(placeOf(a.dataset.page));
  const word = $('.rail-word'); if (word) word.href = href(may('target') ? 'target' : (pages[0] ? placeOf(pages[0]).view : 'account'));
}
function build(n, pages, secs) {
  n.innerHTML = '';
  const my = el('div', 'nv-my'); my.setAttribute('role', 'group'); my.setAttribute('aria-label', 'My pages');
  const head = el('div', 'nv-h', '<span class="nv-ht lb">My pages</span>');
  const desk = el('button', 'nv-desk lb', `<span>${esc(DESKS[deskNow()].name)}</span>${icon('chevron-down')}`); desk.type = 'button';
  desk.title = 'Whose daily pages stand here'; desk.setAttribute('aria-haspopup', 'true'); desk.setAttribute('aria-expanded', 'false'); desk.onclick = () => (deskBox ? shutDesk(true) : showDesks(desk));
  head.append(desk); my.append(head);
  pages.forEach((id, i) => {
    const w = el('div', 'nv-w'); w.style.setProperty('--i', i); const a = row(id); w.append(a);
    const off = el('button', 'nv-x lb', icon('pin-off')); off.type = 'button'; off.title = 'Take off My pages'; off.setAttribute('aria-label', `Take ${placeOf(id).label} off My pages`);
    off.onclick = () => { togglePin(id); drawMenu(); drawTitle(); }; w.append(off); my.append(w);
  });
  if (!pages.length) my.append(el('p', 'nv-none lb', 'Open a page and press its pin to keep it here.'));
  n.append(my);
  secs.forEach((s) => {
    const box = el('div', 'nv-sec'); box.dataset.sec = s.id; const id = `nv-${s.id.toLowerCase().replace(/[^a-z]+/g, '-')}`;
    const b = el('button', 'nv-b', `<span class="ic">${icon(s.ic)}</span><span class="lb">${esc(s.id)}</span><span class="nv-c lb">${icon('chevron-right')}</span>`);
    b.type = 'button'; b.dataset.name = s.id; b.setAttribute('aria-controls', id);
    b.onclick = () => { if (mini()) { if (flyFor === b && !$('#navFly').hidden && pinned) shutFly(); else { openFly(b); pinned = true; $('#navFly a')?.focus({ preventScroll: true }); } return; } openSec = openSec === s.id ? '' : s.id; for (const x of nav().querySelectorAll('.nv-sec')) opened(x, x.dataset.sec === openSec); };
    const sub = el('div', 'nv-sub'); sub.id = id; const inner = el('div', 'nv-in'); inner.setAttribute('role', 'group'); inner.setAttribute('aria-label', s.id);
    s.lines.forEach((ids, i) => { const a = row(ids[0]); a.dataset.ids = ids.join(' '); a.title = ids.length > 1 ? ids.map((x) => placeOf(x).label).join(' · ') : placeOf(ids[0]).sub; a.style.setProperty('--i', i); inner.append(a); });
    sub.append(inner); box.append(b, sub); n.append(box);
  });
}
function opened(box, open) { box.classList.toggle('open', open); const b = box.firstElementChild; b.setAttribute('aria-expanded', String(open)); box.lastElementChild.inert = !open; wordsOf(b); }
/* Folded, the button's name is not on screen: its title says it, and what is in it. */
function wordsOf(b) { if (mini()) b.setAttribute('aria-label', b.dataset.name); else b.removeAttribute('aria-label'); }
function light(n, lit, here, inMine) {
  const was = n.querySelector('.nv-a.on'); let now = null;
  for (const a of n.querySelectorAll('.nv-a')) {
    const my = !a.dataset.ids; const on = my ? a.dataset.page === lit : !inMine && a.dataset.ids.split(' ').includes(lit);
    const near = !my && inMine && a.dataset.ids.split(' ').includes(lit);
    a.classList.toggle('on', on); a.classList.toggle('near', near);
    if (on || near) a.setAttribute('aria-current', a.dataset.page === placeAt(state.view, state.param) ? 'page' : 'true'); else a.removeAttribute('aria-current');
    if (on) now = a;
  }
  for (const s of n.querySelectorAll('.nv-sec')) s.classList.toggle('here', s.dataset.sec === here);
  /* The black bar glides from the line it was on to the line it is on, within one list. */
  if (now && was && now !== was) {
    const list = now.closest('.nv-in,.nv-my'); const by = list && list === was.closest('.nv-in,.nv-my') ? was.getBoundingClientRect().top - now.getBoundingClientRect().top : 0;
    now.style.setProperty('--from', `${Math.round(by)}px`); now.classList.toggle('nv-glide', Boolean(by)); now.classList.toggle('nv-wipe', !by);
  }
  if (now && !mini()) { const box = $('.rail-list'); const b = box.getBoundingClientRect(), r = now.getBoundingClientRect(); if (r.height && (r.top < b.top || r.bottom > b.bottom)) box.scrollTop += r.top - b.top - b.height / 3; }
}
/* A page just pinned: its row says so. */
function nudge(id) { const a = id && nav().querySelector(`.nv-my [data-page="${id}"]`); if (!a) return; a.classList.add('nv-new'); setTimeout(() => a.classList.remove('nv-new'), 700); }

/* ── the desks ────────────────────────────────────────────────────────────── */
let deskBox = null;
function shutDesk(focus) { const b = deskBox; deskBox = null; b?.remove(); const d = nav().querySelector('.nv-desk'); d?.setAttribute('aria-expanded', 'false'); if (focus === true) d?.focus(); }
function showDesks(btn) {
  shutDesk(); const now = deskNow(); const box = el('div', 'nv-desks'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Whose daily pages');
  box.append(el('p', null, 'Start with the daily pages of'));
  for (const [code, d] of Object.entries(DESKS)) {
    const b = el('button', code === now ? 'on' : '', `${code === now ? icon('check') : '<i></i>'}<span>${esc(d.name)}</span>`); b.type = 'button'; b.setAttribute('aria-pressed', String(code === now));
    b.onclick = () => { saveMine({ desk: code, add: readMine().add, off: [] }); shutDesk(); drawMenu(); drawTitle(); nav().querySelector('.nv-desk')?.focus(); }; box.append(b);
  }
  btn.after(box); deskBox = box; btn.setAttribute('aria-expanded', 'true'); box.querySelector('.on')?.focus();
}

/* ── folded: the names beside the icons ───────────────────────────────────── */
let flyFor = null, pinned = false, wait = 0, quiet = false;
/* The focus back on the icon: the list it has just left must not open again. */
const backTo = (b) => { quiet = true; b?.focus(); quiet = false; };
function shutFly() { clearTimeout(wait); const f = $('#navFly'); if (!f || f.hidden) return; f.hidden = true; pinned = false; flyFor?.setAttribute('aria-expanded', flyFor.matches('.nv-b') ? 'false' : ''); if (flyFor && !flyFor.matches('.nv-b')) flyFor.removeAttribute('aria-expanded'); flyFor = null; }
function openFly(b) {
  const f = $('#navFly'); clearTimeout(wait); if (flyFor === b && !f.hidden) return;
  if (flyFor?.matches('.nv-b')) flyFor.setAttribute('aria-expanded', 'false');
  flyFor = b; pinned = false; f.innerHTML = ''; const sec = b.closest('.nv-sec');
  f.append(el('b', 'nv-ft', esc(b.dataset.name || b.getAttribute('aria-label') || ''))); f.classList.toggle('tip', !sec);
  if (sec) { b.setAttribute('aria-expanded', 'true'); for (const a of sec.querySelectorAll('.nv-a')) { const c = a.cloneNode(true); c.classList.remove('nv-glide', 'nv-wipe', 'near'); if (a.classList.contains('near')) c.classList.add('on'); f.append(c); } }
  f.hidden = false; const r = b.getBoundingClientRect();
  f.style.left = `${Math.round(r.right + 6)}px`; f.style.top = '0'; const h = f.offsetHeight;
  f.style.top = `${Math.round(Math.max(8, Math.min(sec ? r.top - 4 : r.top + (r.height - h) / 2, innerHeight - h - 8)))}px`;
}
function flyHands(n, f) {
  const over = (e) => { if (!mini()) return; const b = e.target.closest?.('.nv-b,.nv-my .nv-a'); if (!b) return; clearTimeout(wait); if (pinned && flyFor !== b) pinned = false; wait = setTimeout(() => openFly(b), flyFor ? 40 : 90); };
  const out = () => { clearTimeout(wait); if (!pinned) wait = setTimeout(shutFly, 220); };
  n.addEventListener('pointerover', over); n.addEventListener('pointerleave', out);
  f.addEventListener('pointerenter', () => clearTimeout(wait)); f.addEventListener('pointerleave', out);
  n.addEventListener('focusin', (e) => { const b = mini() && !quiet && e.target.closest('.nv-b,.nv-my .nv-a'); if (b && b.matches(':focus-visible')) openFly(b); });
  f.addEventListener('focusout', (e) => { if (!f.contains(e.relatedTarget) && e.relatedTarget !== flyFor) shutFly(); });
  /* Down from a section goes into its list, and up and down move within it. */
  document.addEventListener('keydown', (e) => {
    const inFly = f.contains(document.activeElement); if (f.hidden || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const links = [...f.querySelectorAll('a')]; if (!links.length) return;
    if (!inFly && document.activeElement === flyFor && e.key === 'ArrowRight') { e.preventDefault(); links[0].focus(); return; }
    if (!inFly) return; e.preventDefault();
    if (e.key === 'ArrowLeft') { const b = flyFor; shutFly(); backTo(b); return; }
    const i = links.indexOf(document.activeElement); links[(i + (e.key === 'ArrowUp' ? links.length - 1 : 1)) % links.length].focus();
  });
}

/* ── one row of tabs ──────────────────────────────────────────────────────── */
/** The pages of the line this page is on, under the title; nothing on a page
    reached from a link, or on a line of one page. */
export function drawTabs() {
  const host = $('#sectabs'); if (!host) return;
  const here = placeAt(state.view, state.param); const line = here && lineOf(here); const ids = line ? openIds(line.ids) : [];
  if (ids.length < 2) { host.innerHTML = ''; host.hidden = true; return; }
  host.hidden = false;
  host.innerHTML = `<nav class="tabs" aria-label="${esc(placeOf(ids[0]).label)}">${ids.map((id) => { const p = placeOf(id); const on = id === here; return `<a class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''} href="${esc(to(p))}" title="${esc(p.sub || p.label)}">${esc(p.label)}</a>`; }).join('')}</nav>`;
}
/* What a page's own tabs become: 'row' where no other row stands, 'none' where
   the row on screen already names every one of them, else a list. */
function tabsOnScreen(hrefs) {
  const host = $('#sectabs'); if (!host || host.hidden) return 'row';
  const bare = (h) => String(h).split('?')[0]; const there = [...host.querySelectorAll('a')].map((a) => bare(a.getAttribute('href')));
  return hrefs.every((h) => there.includes(bare(h))) ? 'none' : 'list';
}
/* Beside the title, once the page has put it somewhere: the first list a page
   makes is the page's own, and any other stays where the page wants it. */
function placeShow(box) {
  let tries = 0;
  const go = () => {
    const host = $('#viewShow'), view = $('#view'); if (!host) return;
    if (view?.contains(box)) { if (!host.firstChild) host.append(box); return; }
    if (!box.isConnected && tries++ < 20) requestAnimationFrame(go);
  };
  queueMicrotask(go);
}

/* ── the title's line ─────────────────────────────────────────────────────── */
/** A new page: the list of the page before goes with it. */
export function clearShow() { const h = $('#viewShow'); if (h) h.innerHTML = ''; }
export function drawTitle() {
  const lit = litPage(); const p = lit && placeOf(lit); const i = $('#viewIc'); const want = p ? p.ic : '';
  if (i && i.dataset.ic !== want) { i.dataset.ic = want; i.innerHTML = icon(want); }
  const b = $('#pinBtn'); if (!b) return; const id = placeAt(state.view, state.param); b.hidden = !id || !may(id); if (b.hidden) return;
  const on = isMine(id); b.setAttribute('aria-pressed', String(on)); b.title = on ? 'On My pages. Press to take it off' : 'Keep this page in My pages'; b.setAttribute('aria-label', 'Keep in My pages');
  if (b.dataset.on !== String(on)) { b.dataset.on = String(on); b.innerHTML = icon('pin'); }
}
/** The first page of the menu this reader may open is not a section's any more:
    kept for whoever asks which sections are open (tests, the tools). */
export const openSections = () => SECTIONS.filter((s) => VIEWS.some((v) => v.sec === s.id && canOpenView(v.id))).map((s) => s.id);
