/* SENDING SIGN-IN LINKS, AND PUTTING THEM ON PAPER — one box, wherever links leave.
   ─────────────────────────────────────────────────────────────────────────
   Until 2026-12-28 every link was shown to whoever made it, to be copied into a
   message by hand: forty people were forty copies, and an Access admin could open an
   account with a link meant for somebody else. The server sends them now
   (api/access/golive_routes.js), and this box says before it is pressed how many
   e-mails and how many texts that is, because a text costs money and cannot be taken
   back. The people come from four places — a list just saved, "Not signed in yet",
   the row on Ready to switch on, the week after — and all four use this one.

   PAPER is for somebody with neither an e-mail address nor a mobile on file, and is an
   Owner's: a slip opens the account of the person it names. It is drawn on the page
   first, so nobody prints forty and finds the squares missing. */

import { post } from './access.js';
import { h, msgLine, explain, copyButton, uid } from './account.js';
import { count, listOf, whenOf } from './golive_words.js';

/** A sentence that must stay on the page: the notes layer (focus.js) folds long ones away. */
export const line = (text, cls = 'acx-p') => h('p', { class: cls, 'data-fx': 'keep' }, text);
const hasMail = (p) => String(p.email || p.signin || '').includes('@');
const parts = (list, size) => list.reduce((a, x, i) => { if (i % size) a[a.length - 1].push(x); else a.push([x]); return a; }, []);

/** The sentence a send answers with, for one person. */
export const sentWords = (r) => {
  const went = [r?.email === 'sent' ? 'by e-mail' : null, r?.text === 'sent' ? 'by text' : null].filter(Boolean);
  const not = [r?.email === 'failed' ? 'The e-mail did not leave.' : null, r?.text === 'failed' ? 'The text did not leave.' : null].filter(Boolean);
  return [went.length ? `Sent ${listOf(went)}.` : null, ...not, r?.why || null].filter(Boolean).join(' ');
};

/** The box. `people`: [{ id, name, signin, email?, mobile }]; `ways`: { email, text }. */
export function sendBox(people, { owner = false, ways = {}, textParts = 1, onDone = null, onClose = null, fresh = false } = {}) {
  const mail = people.filter(hasMail); const text = people.filter((p) => p.mobile);
  const box = h('div', { class: 'acx-confirm gl-send', 'data-acx': 'send-box' });
  const title = h('h4', { class: 'acx-h4 gl-h' }, people.length === 1 ? `Send ${people[0].name} a sign-in link` : `Send ${people.length} people a sign-in link`);
  const pick = (label, on, off) => { const i = h('input', { type: 'checkbox', id: uid(), checked: on && !off, disabled: Boolean(off) }); return { i, node: h('label', { class: 'acx-check gl-check', for: i.id }, i, h('span', null, label, off ? h('span', { class: 'dim' }, ` ${off}`) : null)) }; };
  const m = pick(`By e-mail, to ${people.length === 1 ? (mail.length ? mail[0].email || mail[0].signin : 'nobody') : `${mail.length} of ${people.length}`}`, true, !mail.length ? 'No e-mail address is on file.' : !ways.email ? 'E-mail is not set up in this app.' : null);
  /* A text is chosen for you only when it is the one way to reach somebody. */
  const t = pick(`By text, to ${people.length === 1 ? (text.length ? text[0].mobile : 'nobody') : `${text.length} of ${people.length}`}`, text.some((p) => !hasMail(p)), !text.length ? 'No mobile is on file that they confirmed or were invited with.' : !ways.text ? 'Texting is not set up in this app.' : null);
  const says = line('', 'acx-p gl-says'); const msg = msgLine();
  const go = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'send-go' }, 'Send');
  const paper = owner ? h('button', { type: 'button', class: 'btn', 'data-acx': 'send-print' }, people.length === 1 ? 'Print a slip' : `Print ${people.length} slips`) : null;
  const close = h('button', { type: 'button', class: 'btn' }, 'Not now');
  const out = h('div', { 'data-acx': 'send-result' });
  const chosen = () => people.filter((p) => (m.i.checked && hasMail(p)) || (t.i.checked && p.mobile));
  const draw = () => {
    const e = m.i.checked ? mail.length : 0; const x = t.i.checked ? text.length : 0;
    const left = people.filter((p) => !chosen().includes(p));
    go.disabled = !e && !x;
    go.textContent = `Send ${listOf([e ? count(e, 'e-mail', 'e-mails') : null, x ? count(x, 'text', 'texts') : null]) || 'nothing yet'}`;
    says.textContent = [x && textParts > 1 ? `Each text is long enough to be charged as ${textParts}, so ${x * textParts} in all.` : null,
      left.length && (e || x) ? `This does not reach ${listOf(left.map((p) => p.name), 6)}${owner ? '. Print a slip for them' : ', so an Owner must print a slip for them'}.` : null,
      !e && !x ? (owner ? 'Choose how to send, or print.' : 'Choose how to send.') : null,
      fresh ? null : 'A new link ends the one they were sent before.'].filter(Boolean).join(' ');
  };
  [m.i, t.i].forEach((i) => i.addEventListener('change', draw)); draw();
  const run = async (list, body, each) => {
    [go, paper, close, m.i, t.i].forEach((b) => { if (b) b.disabled = true; });
    const done = []; let stop = null;
    for (const some of parts(list, 5)) {
      try { done.push(...(await post('/api/access/links', { ids: some.map((p) => p.id), ...body })).people); } catch (e) { stop = explain(e); break; }
      msg.set(`${done.length} of ${list.length} ${each}.`);
    }
    return { done, stop };
  };
  const finish = () => { title.textContent = people.length === 1 ? `Link for ${people[0].name}` : `Links for ${people.length} people`; go.remove(); paper?.remove(); m.node.remove(); t.node.remove(); says.remove(); close.disabled = false; close.textContent = 'Close'; };
  go.addEventListener('click', async () => {
    const list = chosen(); const via = [m.i.checked ? 'email' : null, t.i.checked ? 'text' : null].filter(Boolean);
    const { done, stop } = await run(list, { via }, 'sent');
    const bad = done.filter((r) => !r.ok || [r.email, r.text].includes('failed')); const good = done.filter((r) => r.ok);
    finish(); msg.set('');
    out.replaceChildren(line(`${good.length ? `${count(good.length, 'person has', 'people have')} a link on its way.` : 'No link left.'}${stop ? ` Then it stopped: ${stop} ${count(list.length - done.length, 'person was', 'people were')} not tried.` : ''}`));
    if (bad.length) out.append(h('ul', { class: 'acx-list' }, bad.map((r) => h('li', null, h('b', null, r.name || 'Somebody'), ': ', sentWords(r)))));
    onDone?.({ done, bad, stop });
  });
  paper?.addEventListener('click', async () => {
    const { done, stop } = await run(people, { print: true }, 'ready');
    finish(); msg.set(stop || '', stop ? 'bad' : '');
    const good = done.filter((r) => r.link);
    out.replaceChildren(...done.filter((r) => !r.link).map((r) => line(`${r.name || 'Somebody'}: ${r.why}`)));
    if (good.length) out.append(paperBox(await Promise.all(good.map(slip)), good.length === 1 ? 'The slip' : `${good.length} slips`,
      'Each slip opens the account of the person it names. Give it to them yourself. They are shown only this once.'));
    onDone?.({ done, bad: [], stop });
  });
  close.addEventListener('click', () => { box.remove(); onClose?.(); });
  box.append(...[title,
    m.node, t.node, says, h('div', { class: 'acx-actions' }, go, paper, close, msg), out].filter(Boolean));
  return box;
}

/* ── paper ────────────────────────────────────────────────────────────── */

/** The square a phone's camera reads: black on white whatever the theme. */
export async function square(url, alt) {
  const box = h('div', { class: 'gl-qr' });
  try {
    const { qrcode } = await import('/vendor/qrcode.js');
    const q = qrcode(0, 'M'); q.addData(url); q.make();
    box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true, alt });
  } catch { box.append(h('p', null, 'The square could not be drawn. Copy the link instead.')); }
  return box;
}
const KEEP = { 'data-fx': 'keep' };
async function slip(r) {
  const url = `${location.origin}${r.link}`; const until = new Date(Date.now() + (r.hours || 24) * 3600_000);
  return h('div', { class: 'gl-slip', 'data-acx': 'slip', 'data-link': url },
    await square(url, `Sign-in link for ${r.name}`),
    h('div', null, h('p', { class: 'gl-slip-n' }, r.name), h('p', KEEP, 'Point the camera of your phone at the square and open the link. Choose a password.'),
      h('p', KEEP, 'You sign in with ', h('b', null, r.signin), ' and that password, on any phone or computer, at ', h('b', null, `${location.host}/signin`), '.'),
      h('p', KEEP, `The square works once, until ${whenOf(until)}. Tear this up afterwards.`)));
}

/** Slips on the page, with a button that prints them and nothing else. */
export function paperBox(nodes, title, says) {
  const sheet = h('div', { class: 'gl-sheet' }, nodes);
  const go = h('button', { type: 'button', class: 'btn primary', 'data-acx': 'print' }, 'Print');
  go.addEventListener('click', () => {
    const p = h('div', { class: 'gl-paper' }); p.append(sheet.cloneNode(true)); document.body.append(p); document.body.classList.add('gl-printing');
    const end = () => { document.body.classList.remove('gl-printing'); p.remove(); removeEventListener('afterprint', end); };
    addEventListener('afterprint', end); window.print();
  });
  return h('div', { class: 'gl-print', 'data-acx': 'paper' }, h('h4', { class: 'acx-h4 gl-h' }, title), line(says), h('div', { class: 'acx-actions' }, go), sheet);
}

/** The emergency code, once, on paper. */
export function codeSlip(code) {
  const box = paperBox([h('div', { class: 'gl-slip gl-code' }, h('div', null, h('p', { class: 'gl-slip-n' }, 'FleetMirror emergency code'),
    h('p', { class: 'gl-code-v', 'data-acx': 'emergency-code' }, code),
    h('p', KEEP, `Printed ${whenOf(new Date())}. It lets an Owner back in when every phone and recovery code is lost. It works once.`),
    h('p', KEEP, `On ${location.host}/signin choose "I am an Owner and cannot get in".`),
    h('p', KEEP, 'Keep it in a safe, not in a phone or on a computer. Whoever reads it can open everything.')))], 'Your emergency code',
  'It is shown only this once, and an older one stops working. Print it or write it down now, then keep the paper in a safe place.');
  box.querySelector('.acx-actions').append(copyButton(code, 'Copy the code'));
  return box;
}
