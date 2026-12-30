/* CASH OPERATIONS TAKES FROM A DRIVER, ACCEPTED BY ACCOUNTS (#cash-taken, and the
   first panel of Cash hand-in).
   ─────────────────────────────────────────────────────────────────────────
   OPS (FIX-STATUS), 2026-12-30; api/cash_taken_routes.js. The operator: "Operations
   Manager can record cash, Accounts will have to accept that".

   THREE PIECES, each drawn in one place only:
     takeForm    the short form: driver, amount, when, a picture. On this page, and
                 under a driver's own row on Block Uber cash trips (cashstop.js),
                 where the driver is not chosen again;
     takenList   what somebody took and what became of it. Signed in, their own
                 rows only: Operations reads no cash of drivers, so the server sends
                 the amounts they typed themselves and nobody else's;
     takenPanel  for Accounts, on top of Cash hand-in, on the desk and on the phone:
                 accept one, or tick several and accept them with one press.

   THE TOTAL STANDS ON THE BUTTON. "Accept 3 hand-ins, AED 1,240.50" is what is
   pressed, and that total goes with the press: the server accepts nothing when the
   rows make another sum, because somebody took one back meanwhile. So the page
   needs no second "are you sure", and nobody accepts an amount they did not read.

   A ROW THAT LOOKS WRONG IS ASKED ABOUT, once: more than the driver is known to
   hold, or a second hand-in of that day. The answer is a tick beside the reason,
   as on Cash of one day; the other way is to send it back. No box changes an
   amount here: what is in the envelope is what is accepted. */
import { el, esc, panel, note, tableFrom, foldRows, countOf, dayStr, verdict, glance, glanceBand, loading, pageFoot } from './ui.js';
import { href, personIdOf } from './data.js';
import { canDo } from './access.js';
import { read, recorder, whoField, input, digits, localBox } from './garage_ui.js';
import { sendCost, proofField, personField, checkLine, reasonForm, mustRead, whoName, aed, plainDays } from './cost_ui.js';
import { redrawer, onAct, acts, small } from './company_ui.js';
import { driverLink } from './money_parts.js';
import { pictureHref } from './deposit_core.js';
import { receiptLink } from './cash_receipt.js';

export const mayTake = () => canDo('cash.take');
const mayAccept = () => canDo('cash.record');
const at = (t) => (t ? `${dayStr(t)} ${t.slice(11, 16)}` : '');
const me = (by) => { const r = recorder(); return Boolean(r) && String(by || '').toLowerCase() === String(r).toLowerCase(); };
const proof = (r, door) => (r.receipt_sha ? `<a class="lnk" href="${esc(pictureHref(r.receipt_sha, door))}" target="_blank" rel="noopener">Open</a>` : `<span class="g-none">none</span>${small(esc(r.no_proof_why || ''))}`);
const sum = (l) => Math.round(l.reduce((a, r) => a + r.amount * 100, 0)) / 100;

/** The short form. `person` ({ id, name }) is a driver already chosen: their row
    was pressed. Answers { set } for "Record it again". */
export function takeForm(host, { person = null, done, cancel = null }) {
  const f = el('div', 'depform g-form ct-form'); host.append(f); let who = null;
  if (person) f.append(el('p', 'g-formhead', `Cash taken from ${esc(person.name)}`));
  else { who = personField(f, 'Driver', { key: 'person_id' }); who.fill(); }
  const amount = input(f, 'Amount, AED', { mode: 'decimal', key: 'amount' }); amount.autocomplete = 'off';
  const when = input(f, 'When you took it', { type: 'datetime-local', value: localBox(), max: localBox(), key: 'taken_at' });
  const pic = proofField(f, { label: 'Picture of the receipt or of the signed paper', door: 'taken' }); const say = input(f, 'A few words, if there are any', { key: 'note' });
  whoField(f, 'Taken by');
  checkLine(f, { cancel, save: (o) => `Save ${aed(o.amount)} from ${o.name}`, asks: { duplicate: ['Yes, it is other cash', { allow_duplicate: true }] },
    missing: () => [person || who.value ? null : 'Choose the driver.', digits(amount.value) > 0 ? null : 'Type the amount, with at most two decimals.', when.value ? null : 'Say when you took it.', pic.has() ? null : 'Add the picture, or say why there is none.'].filter(Boolean),
    ask: async (more) => { const x = await pic.send(); if (x.error) return { ok: false, error: x.error }; return sendCost('/api/cash/taken', { ...more, ...x, person_id: person ? person.id : Number(who.value), amount: amount.value.trim().replace(/,/g, ''), taken_at: when.value, note: say.value.trim() || null }); },
    show: (box, o) => box.append(mustRead(esc(plainDays(o.sentence)))), done });
  return { set: async (r) => { if (who) await who.fill(r.person_id); if (r.amount) amount.value = Number(r.amount).toFixed(2); if (r.taken_at) when.value = r.taken_at.replace(' ', 'T'); f.dispatchEvent(new Event('input')); f.scrollIntoView({ block: 'center' }); amount.focus({ preventScroll: true }); amount.select(); } };
}

const stateHtml = (r) => (r.state === 'waiting' ? 'Waits for Accounts'
  : r.state === 'accepted' ? `Accepted${small(esc(`by ${whoName(r.answered_by)}, ${at(r.answered_at)}${r.receipt_no ? `. Receipt ${r.receipt_no}` : ''}`))}${r.corrected ? small('Accounts corrected it since') : ''}`
    : r.state === 'sent_back' ? `<span class="${r.to_do ? 'g-bad' : ''}">Sent back</span>${small(esc(`${whoName(r.answered_by)}, ${at(r.answered_at)}: ${r.why}`))}`
      : `Taken back${small(esc(`${at(r.answered_at)}: ${r.why}`))}`);
const ORDER = (r) => (r.to_do ? 0 : r.state === 'waiting' ? 1 : 2);

function takenList(host, rows, { signed, redraw, form }) {
  if (!rows.length) { host.append(note(signed ? 'You have taken no cash in the last 30 days.' : 'Operations took no cash in the last 30 days.')); return; }
  const list = [...rows].sort((a, b) => ORDER(a) - ORDER(b) || b.id - a.id);
  foldRows(host, onAct(tableFrom(list, [
    { label: 'Driver', key: 'name', render: (r) => `<b>${driverLink(r.person_id, r.name)}</b>${small(esc(r.words || ''))}` },
    { label: 'Amount', key: 'amount', num: true, render: (r) => `<b>${esc(aed(r.amount))}</b>` },
    { label: 'Taken', key: 'taken_at', render: (r) => `<span class="g-nw">${esc(at(r.taken_at))}</span>${signed ? '' : small(esc(`by ${whoName(r.by)}`))}` },
    { label: 'What became of it', key: 'state', render: stateHtml }, { label: 'Picture', key: 'receipt_sha', render: (r) => proof(r, 'taken') },
    { label: 'Action', render: (r) => acts(r.id, [mayTake() && r.to_do && ['again', 'Record it again', true], mayTake() && r.state === 'waiting' && (signed || !recorder() || me(r.by)) && ['undo', 'Take it back']]) },
  ], { cards: true, cardLead: 'name' }), list, (r) => r.id, (act, r, h, cancel) => {
    if (act === 'again') { cancel(); form.set(r); return; }
    const R = reasonForm(h, { title: `Take back ${aed(r.amount)} of ${r.name}?`, hint: 'For example: the wrong driver, or another amount. Accounts sees it no more.', save: 'Take it back', done: redraw, cancel, send: (x) => sendCost('/api/cash/taken/undo', { ...x, id: r.id }) }); whoField(R.who);
  }), { shown: 25, total: list.length, noun: 'hand-in', key: 'cash-taken-list' });
}

export async function renderCashTaken(root, param) {
  root.innerHTML = ''; const { band, vHost, tilesHost } = glanceBand(root); loading(tilesHost); let d;
  try { d = await read('/api/cash/taken'); } catch (e) { if (e?.name === 'WithheldError') throw e; tilesHost.innerHTML = ''; band.append(note(`What was taken could not be read: ${e.message}`, 'err')); return; }
  if (!root.isConnected) return; tilesHost.innerHTML = '';
  /* Nobody signed in: everybody's, as every page is until signing in starts. */
  const rows = d.signed_in ? d.mine : [...(d.waiting || []), ...(d.answered || [])]; const open = rows.filter((r) => r.state === 'waiting'); const back = rows.filter((r) => r.to_do); const drivers = new Set(open.map((r) => r.person_id)).size;
  verdict(vHost, { claim: back.length ? `Accounts sent back ${countOf(back.length, 'hand-in')}. Read why, and record ${back.length === 1 ? 'it' : 'them'} again.` : open.length ? `${aed(sum(open))} from ${countOf(drivers, 'driver')} waits for Accounts.` : 'Nothing waits for Accounts.' });
  glance(tilesHost, [{ key: 'ct-waits', label: 'Waits for Accounts', value: aed(sum(open)), sub: countOf(open.length, 'hand-in'), hero: true }, { key: 'ct-back', label: 'Sent back', value: String(back.length), sub: 'to record again' }]);
  const redraw = redrawer(root, (r) => renderCashTaken(r, null)); let form = null;
  if (mayTake()) {
    const p = panel('Take cash from a driver', 'It counts for the driver when Accounts accepts it.', 'cash-taken'); root.append(p.panel); form = takeForm(p.body, { done: redraw });
    const id = personIdOf(param); if (id != null) form.set({ person_id: id });
  }
  const l = panel(d.signed_in ? 'What you took' : 'What Operations took', 'The last 30 days, and everything that still waits', 'cash-taken-list'); root.append(l.panel); takenList(l.body, rows, { signed: d.signed_in, redraw, form });
  pageFoot({ basis: 'Until Accounts accepts it, cash taken by Operations changes nothing: the driver still holds it in every figure. Then it counts from the day it was taken.' }, root);
}

/* ── for Accounts ─────────────────────────────────────────────────────────── */
/** The panel on top of Cash hand-in. Draws nothing while nothing waits. `done`
    runs after an answer, so that the page under it counts again. */
export async function takenPanel(host, { done = null, said = null } = {}) {
  let d; try { d = await read('/api/cash/taken'); } catch (e) { host.innerHTML = ''; if (e?.name !== 'WithheldError') host.append(note(`Cash taken by Operations could not be read: ${e.message}`, 'err')); return; }
  if (!host.isConnected) return; host.innerHTML = ''; const rows = d.waiting || []; if (!rows.length && !said) return;
  const may = mayAccept(); const p = panel(`Cash taken by Operations, waits for ${may ? 'you' : 'Accounts'}`, rows.length ? 'Count it, then accept it. Until then the driver still holds it in every figure.' : null, 'cash-taken-waits'); host.append(p.panel);
  if (said) { const n = note(plainDays(said.sentence), 'ok'); n.dataset.fx = 'keep'; const got = (said.entries || []).filter((x) => x.receipt_no); if (got.length) n.insertAdjacentHTML('beforeend', ` ${got.map((x) => receiptLink({ receipt_no: x.receipt_no, id: x.entry_id })).join(', ')}`); p.body.append(n); }
  if (!rows.length) { p.body.append(note('Nothing waits now.', 'ok')); return; }
  const picked = new Set(); const sure = new Set(); const says = el('div', 'ct-says'); says.setAttribute('role', 'status');
  const words = (l) => `Accept ${l.length > 1 ? `${countOf(l.length, 'hand-in')}, ` : ''}${aed(sum(l))}`;
  const accept = async (b, l) => {
    says.innerHTML = ''; if (!recorder()) { says.append(note('Say first who accepts it.', 'warn')); says.scrollIntoView({ block: 'center' }); return; }
    b.disabled = true; const o = await sendCost('/api/cash/taken/answer', { answer: 'accept', ids: l.map((r) => r.id), total: sum(l), sure: [...sure], by: recorder(), dry_run: false }); if (!host.isConnected) return; b.disabled = false;
    if (o.ok) { await takenPanel(host, { done, said: o }); if (done) await done(o); return; }
    says.append(note(plainDays(o.error), o.doubts ? 'warn' : 'err'));
    if (o.doubts) {
      const u = el('ul', 'cx-doubts'); u.dataset.fx = 'keep'; const go = el('button', 'btn primary', esc(words(l))); go.type = 'button'; const draw = () => { go.disabled = o.doubts.some((x) => !sure.has(x.id)); };
      for (const x of o.doubts) { const li = el('li'); const t = el('label', 'hi-tick'); const c = el('input'); c.type = 'checkbox'; c.checked = sure.has(x.id); c.onchange = () => { if (c.checked) sure.add(x.id); else sure.delete(x.id); draw(); }; t.append(c, el('span', null, `${esc(aed(x.amount))} is right`)); li.append(mustRead(`<b>${esc(x.name)}</b>: ${esc(plainDays(x.why))}`, 'cx-why'), t); u.append(li); }
      go.onclick = () => accept(go, l); draw(); const row = el('div', 'depactions'); row.append(go); says.append(u, row);
    }
    says.scrollIntoView({ block: 'center' });
  };
  if (may) { const w = el('div', 'depform g-form cs-who'); whoField(w, 'Accepted by'); if (w.childElementCount) p.body.append(w); }
  const mine = (r) => me(r.by); const free = rows.filter((r) => !mine(r)); const tick = may && free.length > 1;
  const table = onAct(tableFrom(rows, [
    ...(tick ? [{ label: 'Tick', render: (r) => (mine(r) ? '' : `<label class="pay-tick"><input type="checkbox" data-tick="${r.id}" aria-label="Tick ${esc(`${aed(r.amount)} of ${r.name}`)}"${picked.has(r.id) ? ' checked' : ''}></label>`) }] : []),
    { label: 'Driver', key: 'name', render: (r) => `<b>${driverLink(r.person_id, r.name, 'money')}</b>${small(esc(r.words || ''))}` },
    { label: 'Amount', key: 'amount', num: true, render: (r) => `<b>${esc(aed(r.amount))}</b>` },
    { label: 'Taken by', key: 'taken_at', render: (r) => `${esc(whoName(r.by))}${small(esc(at(r.taken_at)))}` },
    { label: 'Picture', key: 'receipt_sha', render: (r) => proof(r, 'cash') },
    ...(may ? [{ label: 'Action', render: (r) => acts(r.id, mine(r) ? [] : [['accept', 'Accept', true], ['back', 'Send back']], 'you took it, so somebody else accepts it') }] : []),
  ], { cards: true, cardLead: 'name' }), rows, (r) => r.id, (act, r, h, cancel) => {
    if (act === 'accept') { cancel(); accept(table.querySelector(`button[data-do="accept"][data-id="${r.id}"]`), [r]); return; }
    const R = reasonForm(h, { title: `Send back ${aed(r.amount)} of ${r.name}`, label: 'Why', hint: 'For example: 480 in the envelope. They record it again with the right amount.', save: 'Send it back', cancel, send: (x) => sendCost('/api/cash/taken/answer', { ...x, answer: 'back', ids: [r.id] }), done: async (o) => { await takenPanel(host, { done, said: o }); if (done) await done(o); } }); whoField(R.who);
  });
  if (tick) {
    const bar = el('div', 'depactions cs-bar'); const all = el('button', 'btn'); all.type = 'button'; const go = el('button', 'btn primary'); go.type = 'button'; bar.append(all, go); const chosen = () => rows.filter((r) => picked.has(r.id));
    const draw = () => { const l = chosen(); go.disabled = !l.length; go.textContent = l.length ? words(l) : 'Accept the ticked ones'; all.textContent = l.length === free.length ? 'Untick all' : `Tick all ${free.length}`; };
    table.addEventListener('change', (e) => { const c = e.target.closest('[data-tick]'); if (!c) return; if (c.checked) picked.add(Number(c.dataset.tick)); else picked.delete(Number(c.dataset.tick)); draw(); });
    all.onclick = () => { const on = picked.size !== free.length; picked.clear(); if (on) for (const r of free) picked.add(r.id); for (const c of table.querySelectorAll('[data-tick]')) c.checked = on; draw(); };
    go.onclick = () => accept(go, chosen()); p.body.append(bar); draw();
  }
  p.body.append(says, table);
}
