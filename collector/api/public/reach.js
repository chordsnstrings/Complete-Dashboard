/* REACHING A DRIVER FROM THE ROW THE DRIVER IS ON: Call, what the call gave, and
   one ready text.
   ─────────────────────────────────────────────────────────────────────────
   FIX-STATUS OPSDAY, 2026-12-30. The audit of the operations team's day found that
   every second job ends in a phone call, and that the lists which say whom to ring
   (late starts, below target, the live list, the shift plan, a trip to ask about)
   carried no number: the name was opened, the number read, the way back found.
   20 to 60 calls a day, about 35 seconds each, and what the driver said was kept
   in nobody's list, so the next shift rang the same people again.

   ONE ELEMENT, ANYWHERE: <reach-call person="12"> or, where a row knows only the
   platform's id, <reach-call account="…">. A page writes the tag into its row (the
   function reach() does it) and this file does the rest, on the desktop and in the
   phone shell, inside a table, a card or a sheet. The numbers and the calls of the
   day are fetched once for the page and shared by every tag on it.

   WHO SEES IT. Only a role that sees phone numbers today (class CT): for anybody
   else the tag stays empty and asks the server for nothing. The operator ruled
   out WhatsApp (2026-12-30): Call is a tel: link and nothing else.

   NOTHING IS KEPT BY PRESSING CALL. A phone that rings is not an answer. The four
   answers under it are what is written down, with who pressed them. */
import { el, esc, note, dialable, countOf } from './ui.js';
import { icon } from './icons.js';
import { href } from './data.js';
import { levelOf, canDo, gated } from './access.js';
import { read, recorder, whoField, field, input, area } from './garage_ui.js';
import { sendCost, checkLine, reasonForm, mustRead } from './cost_ui.js';
import { defaultRecorder } from './deposit_core.js';
import { smsLength, plainLetters } from './sms_length.js';
import { RESULTS, READY } from './reach_model.js';

export const mayRing = () => levelOf('CT') === 'F';
/** Who writes down what a call gave, and who may text (the server asks the same). */
export const mayNote = () => mayRing() && ['desk.record', 'drivers.categorise', 'finding.own'].some(canDo);
export const mayTextOne = () => mayRing() && ['texts.send', 'drivers.categorise', 'finding.own'].some(canDo);

const FRESH_MS = 6e5; let book = null; let calls = null;
const fetchBook = async () => { const d = await read('/api/contacts'); const people = new Map(); const accounts = new Map();
  for (const p of d.people) { people.set(p.person_id, p); for (const a of p.accounts) accounts.set(a, p); }
  for (const x of d.loose) if (!accounts.has(x.account)) accounts.set(x.account, { person_id: null, phone: x.phone, doubt: null }); return { people, accounts }; };
const once = (kept, make, ms) => (kept && Date.now() - kept.at < ms ? kept : { at: Date.now(), p: make() });
/** Every number, once for the page. A failure is asked again, not kept. */
export const contacts = () => { book = once(book, fetchBook, FRESH_MS); const b = book; b.p.catch(() => { if (book === b) book = null; }); return b.p; };
/** The calls of today, by driver, the newest first. */
export const callsToday = () => { calls = once(calls, async () => { const d = await read('/api/calls'); const m = new Map(); for (const c of d.rows) { if (!m.has(c.person_id)) m.set(c.person_id, []); m.get(c.person_id).push(c); } return m; }, 6e4); const c = calls; c.p.catch(() => { if (calls === c) calls = null; }); return c.p; };
export const forgetCalls = () => { calls = null; };
/** One call in a line: "09:12 Ahsan: No answer, he said tomorrow". */
export const callLine = (c) => `${c.at.slice(11, 16)} ${c.by.includes('@') ? c.by.split('@')[0] : c.by.replace(/^./, (x) => x.toUpperCase())}: ${c.result_label}${c.words ? `, ${c.words}` : ''}`;

/** The tag, as a string for any row. `about`: late, target, live, shift, trip, car, cash. */
export const reach = ({ person = null, account = null, name = '', about = 'other', text = true, last = true, wide = false } = {}) => (!mayRing() || (person == null && !account) || !known() ? ''
  : `<reach-call${person == null ? '' : ` person="${esc(person)}"`}${account ? ` account="${esc(account)}"` : ''} name="${esc(name || '')}" about="${esc(about)}"${text ? '' : ' notext'}${last ? '' : ' nolast'}${wide ? ' wide' : ''}></reach-call>`);

const Base = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;
class ReachCall extends Base {
  connectedCallback() {
    if (this.drawn) return; this.drawn = true; if (!mayRing()) { this.hidden = true; return; }
    /* The row under it has a press of its own; this one is not that. */
    this.addEventListener('click', (e) => e.stopPropagation()); this.addEventListener('keydown', (e) => e.stopPropagation());
    this.load();
  }

  async load() {
    let b; try { b = await contacts(); } catch { this.innerHTML = ''; return; } if (!this.isConnected) return;
    const id = this.getAttribute('person'); this.who = (id && b.people.get(Number(id))) || b.accounts.get(this.getAttribute('account')) || (id ? { person_id: Number(id), phone: null, doubt: null } : null);
    if (!this.who) { this.innerHTML = ''; this.append(el('span', 'rc-none', 'no phone on file')); return; }
    this.draw(); if (this.who.person_id && !this.hasAttribute('nolast')) this.told();
  }

  get name() { return this.getAttribute('name') || 'the driver'; }

  draw() {
    this.innerHTML = ''; const n = dialable(this.who.phone); const row = el('span', 'rc-b');
    if (n) { const a = el('a', 'rc-call', `${icon('phone')}<span>Call</span>`); a.href = `tel:${n}`; a.setAttribute('aria-label', `Call ${this.name}, ${n}`); a.onclick = () => this.open('call'); row.append(a); } else row.append(el('span', 'rc-none', 'no phone on file'));
    if (n && this.who.person_id && !this.hasAttribute('notext') && mayTextOne()) { const m = el('button', 'rc-msg', `${icon('message-square-text')}<span>Message</span>`); m.type = 'button'; m.setAttribute('aria-label', `Send ${this.name} a text`); m.onclick = () => this.open('text'); row.append(m); }
    this.append(row); this.says = el('span', 'rc-last'); this.append(this.says);
  }

  async told() {
    let m; try { m = await callsToday(); } catch { return; } if (!this.isConnected) return; const l = m.get(this.who.person_id) || []; this.today = l; this.says.innerHTML = '';
    if (!l.length) return; const b = el(mayNote() ? 'button' : 'span', 'rc-told', esc(callLine(l[0]))); if (mayNote()) { b.type = 'button'; b.setAttribute('aria-label', `Calls to ${this.name} today: ${callLine(l[0])}`); b.onclick = () => this.open('call'); } this.says.append(b);
    this.closest('tr,li,.row,.card')?.classList.add('rc-done');
  }

  /* Under the row it belongs to in a table, under itself anywhere else. */
  open(what) {
    if (what === 'call' && !mayNote()) return; const was = this.pane; this.shut(); if (was && was.what === what && !was.gone) return;
    const tr = this.closest('tr'); let host; let gone;
    if (tr) { const table = tr.closest('table'); table.querySelectorAll('.g-formrow.rc-row').forEach((x) => x.remove()); const r = el('tr', 'g-formrow rc-row'); const td = el('td'); td.colSpan = [...tr.children].reduce((a, c) => a + (c.colSpan || 1), 0); r.append(td); tr.after(r); host = td; gone = () => r.remove(); } else { const d = el('div', 'rc-pane'); this.append(d); host = d; gone = () => d.remove(); }
    host.addEventListener('click', (e) => e.stopPropagation()); this.pane = { what, gone }; const f = el('div', 'depform g-form rc-form'); host.append(f); if (what === 'call') this.call(f); else this.text(f);
  }

  shut() { if (this.pane) { this.pane.gone(); this.pane = null; } }

  call(f) {
    const n = dialable(this.who.phone); f.append(mustRead(`<b>${esc(this.name)}</b> <a class="lnk num" href="tel:${esc(n || '')}">${esc(n || '')}</a>${this.who.doubt ? ` <span class="cap">${esc(this.who.doubt)}</span>` : ''}`, 'rc-head'));
    const say = el('div', 'depverdict'); say.setAttribute('role', 'status'); let busy = false; let picked = null;
    const w = field(f, 'What came of it?'); const chips = el('div', 'depchips'); w.append(chips);
    const words = input(f, 'A few words, if you like', { key: 'call_words' }); words.maxLength = 300;
    const save = async () => { if (busy || !picked) return; if (!recorder()) { say.innerHTML = ''; say.append(note('Press your name, and it is written down.', 'warn')); return; }
      busy = true; const o = await sendCost('/api/calls', { person_id: this.who.person_id, result: picked, about: this.getAttribute('about') || 'other', words: words.value.trim(), by: recorder(), dry_run: false }); busy = false; if (!f.isConnected) return; say.innerHTML = '';
      if (!o.ok) { say.append(note(o.error, 'err')); return; } forgetCalls(); this.shut(); this.told(); this.dispatchEvent(new CustomEvent('called', { bubbles: true, detail: o.call })); };
    for (const r of RESULTS) { const b = el('button', 'depchip', esc(r.label)); b.type = 'button'; b.dataset.result = r.code; b.setAttribute('aria-pressed', 'false'); b.onclick = () => { picked = r.code; for (const c of chips.children) { c.classList.toggle('on', c === b); c.setAttribute('aria-pressed', String(c === b)); } save(); }; chips.append(b); }
    whoField(f, 'Who called?'); f.addEventListener('input', (e) => { if (e.target === f) save(); }); f.append(say);
    if (this.who.person_id == null) { f.replaceChildren(note('This account is not joined to a driver yet, so a call cannot be written down.', 'info')); return; }
    if (this.today?.length) { const l = el('ul', 'rc-list'); for (const c of this.today) { const li = el('li', null, `<span>${esc(callLine(c))}</span>`); const u = el('button', 'btn', 'Take back'); u.type = 'button'; u.onclick = () => reasonForm(li, { title: null, hint: 'Say why, in a few words.', save: 'Take it back', cancel: () => { li.querySelector('.depform')?.remove(); }, send: (x) => sendCost('/api/calls/undo', { ...x, id: c.id }), done: () => { forgetCalls(); this.today = []; this.shut(); this.told(); this.dispatchEvent(new CustomEvent('call-undone', { bubbles: true, detail: { person_id: this.who.person_id } })); } }); li.append(u); l.append(li); } f.append(el('p', 'cap', 'Today'), l); }
  }

  text(f) {
    f.append(mustRead(`A text to <b>${esc(this.name)}</b>`, 'rc-head')); const about = this.getAttribute('about'); const ready = [...READY].sort((a, b) => (b.about === about) - (a.about === about));
    const w = field(f, 'Ready texts'); const chips = el('div', 'depchips'); w.append(chips); const box = area(f, 'The text', { key: 'words' }); box.rows = 3; const count = el('div', 'depnote'); box.after(count);
    const tell = () => { const n = smsLength(plainLetters(box.value.trim())); count.textContent = n.chars ? `${countOf(n.chars, 'letter')}, ${n.parts === 1 ? 'one text' : `billed as ${n.parts} texts`}` : 'Press a ready text or write your own.'; for (const c of chips.children) { const on = c.dataset.words === box.value; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); } };
    for (const r of ready) { const b = el('button', 'depchip', esc(r.label)); b.type = 'button'; b.dataset.words = r.words; b.onclick = () => { box.value = r.words; tell(); box.dispatchEvent(new Event('input', { bubbles: true })); }; chips.append(b); }
    box.addEventListener('input', tell); tell(); whoField(f);
    checkLine(f, { check: 'Check it', save: `Send it to ${this.name}`, cancel: () => this.shut(), asks: { same_text: ['Yes, send it once more', { again: true }] }, missing: () => (box.value.trim().length < 3 ? ['Write the text.'] : []),
      /* Checked for everybody, sent only by a person who signed in: it goes to a
         private phone in the company's name (api/text_routes.js refuses it too). */
      closed: (o) => (o.can_send ? (o.gets ? null : 'This driver has no number a text can reach.') : 'To send it, sign in first. Your words are not kept until then.'),
      ask: (x) => sendCost('/api/texts/send', { ...x, to: 'one', person_id: this.who.person_id, words: box.value }),
      show: (b, o) => { const none = o.no_number?.[0]; b.append(mustRead(esc(none ? `No text can reach ${none.name}. ${none.why}` : `${o.when} ${o.cost.each == null ? '' : `About ${Math.round(o.cost.each * o.parts_in_all * 100) / 100} in all.`}`), 'c-says')); },
      done: (o) => { f.replaceChildren(note(o.sentence || 'The text is on its way.', 'ok')); this.pane = { ...this.pane, gone: this.pane.gone, what: 'sent' }; } });
    if (!defaultRecorder() && !gated()) f.append(el('p', 'cap', `<a class="lnk" href="${href('send-text')}">Write to many drivers</a>`));
  }
}
/* Known to the browser when the first row asks for it, not at load: a module
   behind a page does nothing by being read (test/lazy_pages.test.mjs, 3). */
const known = () => { if (typeof customElements !== 'undefined' && !customElements.get('reach-call')) customElements.define('reach-call', ReachCall); return true; };
