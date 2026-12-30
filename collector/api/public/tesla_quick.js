/* LOCK, FIND AND COOL ON A TESLA'S OWN ROW of Fleet right now.
   ─────────────────────────────────────────────────────────────────────────
   FIX-STATUS OPSDAY, 2026-12-30. A driver rings: "I left it open", "I cannot find
   it", "it is an oven". The shift was looking at the live list, opened Tesla
   control, looked for the same car once more, opened it, and pressed. The three
   presses people make about somebody else's car are now where the car is.

   ONE ELEMENT, like Call (./reach.js): teslaQuick(plate) writes the tag into a
   row and this file does the rest, on the desktop and in the phone shell.

   NOTHING HERE IS A SECOND WAY IN. It sends to POST /api/tesla/commands as Tesla
   control does: the same questions (the horn asks first, because it is loud), the
   same right (tesla.control), the same month's limit, the same row with the name
   of the person who sent it. Unlocking and starting are not here: they stay on
   the car's own control page, where they ask who is pressing.

   WHERE NOTHING CAN BE SENT THE ROW SAYS WHY, and there is no dead button: control
   is off, our key is not on the car, nobody is signed in. A role without the right
   sees nothing, as on every other page. */
import { el, esc, note } from './ui.js';
import { href } from './data.js';
import { canDo, toSignIn, who } from './access.js';
import { read, send } from './garage_ui.js';
import { ACTION } from './tesla_actions.js';
import { endHtml, follow, oldAnswer } from './tesla_send.js';

export const maySend = () => canDo('tesla.control');
/* The switch, the limit and which cars take a command: once for the page. It is
   our own record (api/tesla_control_routes.js) and reaches no car. */
let kept = null;
export const teslaControl = () => {
  if (!kept || Date.now() - kept.at > 6e4) { const k = { at: Date.now(), p: read('/api/tesla/control') }; kept = k; k.p.catch(() => { if (kept === k) kept = null; }); }
  return kept.p;
};
/** Is this plate a Tesla on our account? `c` is what teslaControl() answered. */
export const isTesla = (c, plate) => !!c?.cars?.some((x) => x.plate === plate);

/** Why nothing can be sent to any car from here, or null. These four are the same
    for the whole fleet: written on every row they were 72 times one sentence, in a
    column nobody could press (OPSDAY, 2026-12-30). So a list says it once, above
    itself (teslaLine), and draws no column. The person comes last: signing in to
    a control that is switched off is a wasted walk. */
export function stoppedForAll(c, person = who) {
  if (!c.on) return { code: 'off', html: `Control is turned off. <a class="lnk" href="${href('tesla-control')}">Tesla control</a>` };
  if (!c.key.ok) return { code: 'key', html: esc(c.key.why) };
  if (c.spent.usd >= c.limit_usd) return { code: 'limit', html: `This month\u2019s limit is reached. <a class="lnk" href="${href('tesla-control')}">Tesla control</a>` };
  if (!person.signedIn) return { code: 'signin', html: 'to lock, find or cool a Tesla.' };
  return null;
}
/** The same for one car: what holds for all, or what is wrong with this one. */
export const whyStopped = (c, car, person = who) => stoppedForAll(c, person) || (car.can ? null : { code: car.code || 'car', html: esc(car.why) });
const sayWhy = (stop) => { const s = el('span', 'tq-why', stop.html); s.dataset.why = stop.code; if (stop.code === 'signin') { const b = el('button', 'tq-in', 'Sign in'); b.type = 'button'; b.onclick = () => toSignIn(); s.prepend(b, ' '); } return s; };
/** The one line above a list with Teslas in it, or null when they can be used. */
export function teslaLine(c, plates) {
  const stop = c && plates.some((p) => isTesla(c, p)) ? stoppedForAll(c) : null; if (!stop) return null;
  const p = el('p', 'cap tq-all'); if (stop.code !== 'signin') p.append('Lock, Find and Cool on a Tesla: '); p.append(sayWhy(stop)); return p;
}
const BUTTONS = [['lock', 'Lock'], ['flash', 'Find'], ['cool_on', 'Cool']];

/* Named the first time a row asks for one: a module behind a page does nothing at
   load (test/lazy_pages.test.mjs), as ./reach.js. */
const known = () => { if (typeof customElements !== 'undefined' && !customElements.get('tesla-quick')) customElements.define('tesla-quick', TeslaQuick); };
export const teslaQuick = (plate) => { known(); return `<tesla-quick plate="${esc(plate)}"></tesla-quick>`; };
const Base = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;
class TeslaQuick extends Base {
  connectedCallback() {
    if (this.drawn) return; this.drawn = true; if (!maySend()) { this.hidden = true; return; }
    this.addEventListener('click', (e) => e.stopPropagation()); this.addEventListener('keydown', (e) => e.stopPropagation()); this.load();
  }

  async load() {
    this.plate = this.getAttribute('plate'); let c; try { c = await teslaControl(); } catch { this.innerHTML = '<span class="tq-why">Whether it can be controlled could not be read.</span>'; return; }
    if (!this.isConnected) return; const car = c.cars.find((x) => x.plate === this.plate); this.innerHTML = ''; if (!car) { this.hidden = true; return; }
    const stop = whyStopped(c, car);
    if (stop) { this.append(sayWhy(stop)); return; }
    const row = el('span', 'tq-b'); this.btns = [];
    for (const [code, label] of BUTTONS) { const b = el('button', 'tq-do', label); b.type = 'button'; b.dataset.act = code; b.title = `${ACTION[code].label}. A car that sleeps is woken first.`; b.setAttribute('aria-label', `${ACTION[code].label}: ${this.plate}`); b.onclick = () => this.fire(ACTION[code]); this.btns.push(b); row.append(b); }
    this.append(row);
  }

  /* Under the row in a table, under itself anywhere else. The page draws itself
     again every minute; data-hold keeps this one until the car has answered and
     somebody has had time to read it (app.js, m/app.js). */
  pane() {
    if (this.box?.isConnected) return this.box; const tr = this.closest('tr'); const f = el('div', 'tq-pane'); f.setAttribute('role', 'status'); let gone;
    if (tr) { const r = el('tr', 'g-formrow tq-row'); const td = el('td'); td.colSpan = [...tr.children].reduce((a, c) => a + (c.colSpan || 1), 0); td.append(f); r.append(td); tr.after(r); gone = () => r.remove(); } else { this.append(f); gone = () => f.remove(); }
    f.addEventListener('click', (e) => e.stopPropagation()); f.shut = gone; this.box = f; return f;
  }

  async fire(a, agreed = false) {
    if (this.busy) return; this.busy = true; clearTimeout(this.read); for (const b of this.btns) b.disabled = true;
    const f = this.pane(); f.dataset.hold = ''; const says = el('div', 'tc-says'); says.innerHTML = `<p class="tc-line" data-fx="keep"><b>${esc(this.plate)}: ${esc(a.label)}.</b> <span class="tc-going">Sending it</span></p>`; f.replaceChildren(says);
    const r = await send('/api/tesla/commands', { action: a.code, plates: [this.plate], args: {}, wake: true, agreed });
    if (r.error) says.replaceChildren(note(r.error, 'err'));
    else {
      const show = (rows) => { says.innerHTML = oldAnswer(r) + rows.map((x) => `<p class="tc-line" data-fx="keep"><b>${esc(this.plate)}: ${esc(x.words)}.</b> ${endHtml(x)}</p>`).join(''); };
      show(r.commands); const ended = await follow(r.batch, () => f.isConnected, show);
      if (!ended && f.isConnected) says.append(note('It is taking longer than it should. Its end will be on Tesla control.', 'warn'));
    }
    this.busy = false; for (const b of this.btns) b.disabled = false; if (!f.isConnected) return;
    const acts = el('div', 'tc-row'); if (a.code === 'flash' && !r.error) { const h = el('button', 'btn', ACTION.horn.label); h.type = 'button'; h.dataset.act = 'horn'; h.onclick = () => this.ask(ACTION.horn, acts); acts.append(h); }
    const x = el('button', 'btn', 'Close'); x.type = 'button'; x.dataset.do = 'close'; x.onclick = () => f.shut(); acts.append(x); f.append(acts, el('p', 'cap', `A car that sleeps is woken first, about US$0.02. <a class="lnk" href="${href('tesla-control', this.plate)}">Everything else for this car</a>`));
    this.read = setTimeout(() => { if (!f.querySelector('.tc-ask')) delete f.dataset.hold; }, 3e4);
  }

  ask(a, after) {
    const f = el('div', 'gr-ask tc-ask'); f.dataset.act = a.code; f.append(el('p', 'tc-line', `<b>${esc(a.label)}: ${esc(this.plate)}.</b> ${esc(a.ask)}`)); const row = el('div', 'tc-row');
    const go = el('button', 'btn primary', esc(a.label)); go.type = 'button'; go.dataset.go = a.code; go.onclick = () => this.fire(a, true); const no = el('button', 'btn', 'Cancel'); no.type = 'button'; no.onclick = () => { f.replaceWith(after); delete this.box.dataset.hold; };
    row.append(go, no); f.append(row); after.replaceWith(f); this.box.dataset.hold = ''; go.focus();
  }
}
