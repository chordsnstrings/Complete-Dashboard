/* ONE FRAME FOR EVERY DESKTOP PAGE ON THE PHONE.
   ─────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG (2026-12-25). A page with no phone screen of its own opened a
   card that said "Built for a bigger screen" and sent the reader to another
   app. It was true of 38 of the menu's pages, and it was never true of the
   page: every one of them already draws itself at 390 px on the desktop build.

   WHAT THIS IS. The page's own module, drawn inside the phone's shell. There
   is no copy of any page here: menu.js names the module and the function, this
   file calls them, and one block of m/arkiv-m.css (section 24) holds what a
   thumb and a 360 px screen need of all of them: nothing wider than the
   screen but a table, which scrolls inside its own box; no text under 12 px;
   nothing to tap under 44 px. test/phone_menu.test.mjs measures all three on
   every entry of the menu.

   Everything is fetched when the page is opened, so none of it is on the
   phone's first screen or on the service worker's list. */
import { el, esc, skeleton, row, rows } from './ui.js';
import { href, state, currentGen, alive } from '../data.js';
import { VIEWS, drawnBy, rowOf } from '../menu.js';
import { canOpenView } from '../access.js';

/* The few pages whose function takes more than (root, param, sub): the same
   arguments app.js gives them, and nothing else. */
const own = (list, v, first) => (list.some((t) => t.id === v) ? v : first);
const CALL = {
  driver: (m, f, box, p, s) => m[f](box, p, s || 'overview'),
  vehicle: (m, f, box, p, s) => m[f](box, p, s || 'overview'),
  corporate: (m, f, box, p) => m[f](box, own(m.CORP_TABS, p, 'overview')),
  settlement: (m, f, box, p) => m[f](box, own(m.SETTLE_TABS, p, 'mix')),
  property: async (m, f, box, p, s) => {
    const { PROPERTY_TABS } = await import('../pagemeta.js');
    let d = null; await m[f](box, p, own(PROPERTY_TABS, s, 'overview'), (x) => { d = x; }); return d;
  },
  day: async (m, f, box, p) => { let d = null; await m[f](box, p, (x) => { d = x; }); return d; },
  slot: (m, f, box, p, s) => m[f](box, Number(p), Number(s)),
  segments: (m, f, box, p, s) => { const kind = ['verdict', 'plate', 'day', 'driver'].includes(p) ? p : null; return m[f](box, kind, kind ? s : null); },
  providers: (m, f, box, p, s) => {
    const [, surface, ...key] = location.hash.slice(1).split('?')[0].split('/').slice(1).map(decodeURIComponent);
    return p && s && surface && key.length ? m.renderProviderField(box, p, surface, key.join('/')) : m[f](box);
  },
  settings: (m, f, box) => m[f](box, { render: () => dispatchEvent(new Event('hashchange')), authBanner: async () => {} }),
};

/** Draw the page `ctx.view` names into the deck. */
export async function framed(deck, ctx) {
  const { view, param, sub } = ctx;
  const at = drawnBy(view);
  if (!at) { notFound(deck, view); return; }
  /* What the page is for, in the menu's own sentence: the line the desktop
     prints under the title, which the phone's header has no room for. */
  const say = !param ? rowOf(view)?.sub : null;
  if (say) deck.append(el('p', 'm-pagesub', esc(say)));
  const box = el('div', 'm-fallback m-page');
  box.dataset.page = view;
  deck.append(box);
  const wait = el('div'); deck.append(wait); skeleton(wait, 3);
  const gen = currentGen();
  try {
    const m = await import(`../${at[0]}`);
    if (!ctx.alive()) return;
    /* The module draws its own skeletons from here. */
    wait.remove();
    const d = await (CALL[view] ? CALL[view](m, at[1], box, param, sub) : m[at[1]](box, param, sub));
    if (!ctx.alive() || !alive(gen)) return;
    const name = d?.title || d?.name;
    if (name) ctx.setTitle(name, d?.sub);
  } finally { wait.remove(); }
}

/** An address that names nothing: it says so and offers the nearest pages. */
export function notFound(deck, view) {
  const typed = String(view || '');
  const needle = typed.toLowerCase().replace(/(..)s$/, '$1');
  const near = needle.length < 3 ? [] : VIEWS.filter((v) => canOpenView(v.id)
    && (v.id.includes(needle) || needle.includes(v.id) || v.label.toLowerCase().includes(needle))).slice(0, 4);
  const box = el('div', 'm-card');
  box.append(el('h2', null, 'There is no such page'));
  box.append(el('p', 'm-cap', `${esc(typed)} is not a page here, so there is nothing to read below. No figure was hidden from you.`));
  deck.append(box);
  if (near.length) deck.append(el('p', 'm-sec', near.length === 1 ? 'The closest page' : 'The closest pages'));
  rows(deck, [...near.map((v) => row({ title: v.label, sub: v.sub, value: '›', to: href(v.id) })),
    row({ title: 'Every page', sub: 'the whole menu', value: '›', to: href('more') })]);
  state.missing = typed;
}
