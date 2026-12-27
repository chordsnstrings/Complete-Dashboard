/* WHAT THE THREE COMPANY MONEY PAGES SHARE (docs/MASTER-PLAN.md Stage 9).
   ─────────────────────────────────────────────────────────────────────────
   Suppliers (suppliers.js), Bank match (bankmatch.js) and Month close
   (monthclose.js) are built from the cost forms' own pieces (cost_ui.js,
   garage_ui.js): the same check before a save, the same reasons, the same
   "recorded by". What only these three need is here: a month to choose, the
   band that holds what a save said, and a button that asks for a name. */
import { el, esc, note } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { select, today } from './garage_ui.js';
import { monthName, plainDays } from './cost_ui.js';
import { nameForm, openUnder } from './recordcost.js';

export { nameForm, openUnder };
export const mayLoadBank = () => canDo('finance.import');
export const mayMatch = () => canDo('finance.verify');
export const isMonth = (m) => /^\d{4}-\d{2}(-01)?$/.test(String(m || ''));
export const asMonth = (m) => (isMonth(m) ? `${String(m).slice(0, 7)}-01` : null);
export const monthBefore = (m) => new Date(Date.parse(`${m}T12:00:00Z`) - 864e5).toISOString().slice(0, 7).concat('-01');
export const monthAfter = (m) => { const y = Number(m.slice(0, 4)); const k = Number(m.slice(5, 7)); return k === 12 ? `${y + 1}-01-01` : `${y}-${String(k + 1).padStart(2, '0')}-01`; };
/** The last twelve months and the two that come, newest first. */
export function monthList({ ahead = 0, back = 13 } = {}) {
  let m = `${today().slice(0, 7)}-01`; for (let i = 0; i < ahead; i += 1) m = monthAfter(m);
  const out = []; for (let i = 0; i < back + ahead; i += 1) { out.push({ code: m, label: monthName(m) }); m = monthBefore(m); } return out;
}
/** A month to choose, above what it changes. `to(month)` is the address. */
export function monthPick(host, months, value, to) {
  const f = el('div', 'depform g-form'); host.append(f); const s = select(f, 'Month', months, { value, key: 'month' });
  s.onchange = () => { location.hash = to(s.value); }; return s;
}
/** Draw the page again and say what was saved above its first panel. */
export const redrawer = (root, render) => async (out) => {
  await render(root); if (!out?.sentence) return;
  const n = note(plainDays(out.sentence), 'ok'); n.dataset.fx = 'keep'; root.querySelector('.panel')?.before(n); n.scrollIntoView({ block: 'center' });
};
/** A row's buttons: [[what, label, first?]], or a word when there is none. */
/** `link` is a link that stands first among them: linkBtn(). */
export const linkBtn = (to, words, first = false) => `<a class="btn g-act${first ? ' primary' : ''}" href="${esc(to)}">${esc(words)}</a>`;
export const acts = (id, list, none = 'nothing to do', link = '') => `<div class="g-acts">${link}${list.filter(Boolean).map(([d, l, first]) => `<button type="button" class="btn g-act${first ? ' primary' : ''}" data-do="${esc(d)}" data-id="${esc(id)}">${esc(l)}</button>`).join('') || (link ? '' : `<span class="g-none">${esc(none)}</span>`)}</div>`;
/** Open a form under the row whose button was pressed. */
export function onAct(table, rows, idOf, draw) {
  table.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-do]'); if (!b || b.closest('.g-formrow')) return; const r = rows.find((x) => String(idOf(x)) === b.dataset.id); if (!r) return;
    openUnder(table, b, (host, cancel) => draw(b.dataset.do, r, host, cancel));
  });
  return table;
}
export const lnk = (view, param, words, q = null) => `<a class="lnk" href="${esc(href(view, param, null, q))}">${esc(words)}</a>`;
export const small = (html) => (html ? `<div class="dim" data-fx="keep">${html}</div>` : '');
