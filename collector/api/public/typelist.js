/* A LIST YOU CAN TYPE IN: three letters of a name or of a plate instead of
   scrolling through 270 lines.
   ─────────────────────────────────────────────────────────────────────────
   FIX-STATUS OPSDAY, 2026-12-30. Every form that asks for a driver or a car had a
   plain list. The audit of the same week timed it: about 11 seconds to find one
   name among 268 on a phone, and the shift plan asks twice a car.

   THE LIST ITSELF STAYS WHAT IT WAS. A <select> is still there, still holds the
   value, and still says `change`: the 40 forms that read it did not change by a
   letter, and neither does a test that chooses in it. It lies under a box to type
   in, out of the way of the Tab key and of a screen reader, and the two say the
   same thing at any moment: choosing in either, or a program setting the value,
   shows in both.

   WHAT IS TYPED IS NOT AN ANSWER UNTIL A LINE IS CHOSEN. Left with half a name in
   it, the box goes back to what was chosen, so nobody saves "Moh" as nobody. */
import { el, esc } from './ui.js';

const PROTO = typeof HTMLSelectElement === 'undefined' ? null : Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
const flat = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\u2019']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const SHOWN = 7; let seq = 0;
/** The lines that answer what was typed: every word begins a word of the line, or
    what was typed without spaces is a part of a plate. Pure, for the test. */
export function matches(lines, typed) {
  const t = flat(typed); if (!t) return lines; const words = t.split(' '); const tight = t.replace(/ /g, '');
  const hit = lines.filter((x) => { const l = flat(x.label); const w = l.split(' '); return words.every((a) => w.some((b) => b.startsWith(a))) || (tight.length >= 2 && /\d/.test(tight) && l.replace(/ /g, '').includes(tight)); });
  return hit.map((x, i) => [x, flat(x.label).startsWith(t) ? 0 : 1, i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((x) => x[0]);
}

/** Put a box to type in over a list. `few`: a list this short stays a list. */
export function typeable(s, { few = 9, hint = 'Type a name' } = {}) {
  if (s.dataset.typed) return s; s.dataset.typed = '1'; seq += 1; const id = `tl-${seq}`;
  const w = el('div', 'tl'); const i = el('input', 'depinput tl-i'); i.type = 'text'; i.autocomplete = 'off'; i.spellcheck = false; i.id = `${id}-i`;
  i.setAttribute('role', 'combobox'); i.setAttribute('aria-autocomplete', 'list'); i.setAttribute('aria-expanded', 'false'); i.setAttribute('aria-controls', id);
  const l = el('div', 'tl-l'); l.id = id; l.setAttribute('role', 'listbox'); l.hidden = true;
  const at = s.parentNode; if (at) at.insertBefore(w, s); w.append(s, i, l); s.classList.add('tl-s'); s.tabIndex = -1; s.setAttribute('aria-hidden', 'true');
  let on = -1; let open = false; let rows = []; let typing = false;
  const lines = () => [...s.options].filter((o) => o.value !== '' && !o.disabled && !o.hidden).map((o) => ({ value: o.value, label: o.textContent }));
  const chosen = () => { const o = s.selectedOptions[0]; return o && o.value !== '' ? o.textContent : ''; };
  const plain = () => lines().length <= few;
  const sync = () => {
    w.hidden = s.hidden; w.classList.toggle('plain', plain()); s.tabIndex = plain() ? 0 : -1; if (plain()) s.removeAttribute('aria-hidden'); else s.setAttribute('aria-hidden', 'true');
    const none = [...s.options].find((o) => o.value === ''); i.placeholder = lines().length ? (none && !/^choose/i.test(none.textContent) ? none.textContent : hint) : (none?.textContent || hint);
    i.disabled = s.disabled; if (!typing) i.value = chosen();
    const lab = w.closest('.depfield')?.querySelector('.deplabel'); if (lab) lab.htmlFor = plain() ? s.id : i.id; if (!i.getAttribute('aria-label') && !lab) i.setAttribute('aria-label', s.getAttribute('aria-label') || hint);
  };
  const shut = () => { open = false; typing = false; on = -1; l.hidden = true; l.innerHTML = ''; i.setAttribute('aria-expanded', 'false'); i.removeAttribute('aria-activedescendant'); };
  const mark = (n) => { on = rows.length ? (n + rows.length) % rows.length : -1; [...l.querySelectorAll('[role="option"]')].forEach((o, k) => { o.classList.toggle('on', k === on); o.setAttribute('aria-selected', String(k === on)); }); if (on >= 0) { const o = l.querySelectorAll('[role="option"]')[on]; i.setAttribute('aria-activedescendant', o.id); o.scrollIntoView({ block: 'nearest' }); } else i.removeAttribute('aria-activedescendant'); };
  const draw = (typed) => {
    const all = matches(lines(), typed); rows = all.slice(0, SHOWN); l.innerHTML = rows.map((x, k) => `<div role="option" id="${id}-${k}" data-k="${k}" aria-selected="false">${esc(x.label)}</div>`).join('')
      + (all.length > SHOWN ? `<p>${all.length - SHOWN} more. Type a little more.</p>` : all.length ? '' : `<p>${lines().length ? 'Nothing here has that name.' : 'The list is empty.'}</p>`);
    open = true; l.hidden = false; i.setAttribute('aria-expanded', 'true'); mark(typed && rows.length ? 0 : -1);
  };
  const say = () => { s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); };
  const take = (v) => { const was = PROTO.get.call(s); PROTO.set.call(s, v); i.value = chosen(); shut(); if (was !== v) say(); };
  i.addEventListener('focus', () => { i.select(); draw(''); });
  /* What is typed here is this box's own business: the form hears of a choice. */
  i.addEventListener('input', (e) => { e.stopPropagation(); typing = true; draw(i.value); }); i.addEventListener('change', (e) => e.stopPropagation());
  i.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) draw(i.value); else mark(on + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); mark(on - 1); }
    else if (e.key === 'Enter') { if (open && on >= 0) { e.preventDefault(); take(rows[on].value); } } else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); shut(); i.value = chosen(); }
  });
  i.addEventListener('blur', () => { if (open || i.value !== chosen()) { const emptied = typing && !i.value.trim(); shut(); if (emptied && chosen() && [...s.options].some((o) => o.value === '')) take(''); else i.value = chosen(); } });
  /* Pressed, not clicked: the box would lose the focus first and close the list. */
  l.addEventListener('pointerdown', (e) => { const o = e.target.closest('[data-k]'); if (e.button) return; e.preventDefault(); if (o) o.dataset.down = '1'; });
  l.addEventListener('click', (e) => { const o = e.target.closest('[data-k]'); if (o) take(rows[Number(o.dataset.k)].value); });
  s.addEventListener('change', () => { typing = false; sync(); });
  Object.defineProperty(s, 'value', { configurable: true, get: () => PROTO.get.call(s), set: (v) => { PROTO.set.call(s, v); sync(); } });
  new MutationObserver(sync).observe(s, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'aria-label'] });
  sync(); return s;
}
