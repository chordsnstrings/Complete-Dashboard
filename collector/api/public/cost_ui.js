/* WHAT THE FOUR COST FORMS SHARE: check first, then save.
   ─────────────────────────────────────────────────────────────────────────
   docs/MASTER-PLAN.md Stage 3. Cost or supplier bill (recordcost.js), the two
   monthly totals (monthlytotals.js), the Salik statement (salikstatement.js)
   and What is missing (missing.js) record money, so each asks the server what
   saving would do and shows the answer before there is a Save button at all.
   The check IS the save, undone at the end (api/cost_routes.js), so what is
   shown cannot differ from what is kept. A changed box takes the button away
   again: a person can only save what they have just read.

   The fields are the garage's (garage_ui.js), which are the deposit form's. */
import { el, esc, note, dayStr, statement } from './ui.js';
import { href, sendOnce, saidBy } from './data.js';
import { canDo, post, csrfHeaders } from './access.js';
import { compress, putReceipt, keepOne, cameraButton } from './deposit_core.js';
import { read, recorder, field, input } from './garage_ui.js';
import { typeable } from './typelist.js';

export { read, recorder };
export const mayRecordCost = () => canDo('cost.record');
export const mayApprove = () => canDo('cost.approve');
export const mayCharge = () => canDo('driver.charge');
export const aed = (v) => (v == null ? '\u2014' : `${Number(v) < 0 ? '\u2212' : ''}AED ${Math.abs(Number(v)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m) => (m ? `${NAMES[Number(String(m).slice(5, 7)) - 1]} ${String(m).slice(0, 4)}` : '');
/* A month's last day, from noon so no midnight is crossed. */
export const lastDay = (m) => { const y = Number(m.slice(0, 4)); const k = Number(m.slice(5, 7)); const next = k === 12 ? `${y + 1}-01-01` : `${y}-${String(k + 1).padStart(2, '0')}-01`; return new Date(Date.parse(`${next}T12:00:00Z`) - 864e5).toISOString().slice(0, 10); };
/* The server writes a day as 2026-11-10; a reader is shown 10 Nov. */
export const plainDays = (t) => String(t || '').replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => dayStr(d));
/* A sentence the server began in the middle of another, on its own. */
export const cap1 = (t) => (t ? `${t[0].toUpperCase()}${t.slice(1)}` : '');
/* Who did it, as a name: a recorder signs with a short code. */
export const whoName = (w) => (w && !/[@ ]/.test(w) ? cap1(w) : w || 'somebody');
/* The kind of cost in a list that is all totals: "Driver pay", not "Driver pay, one total". */
export const shortLabel = (l) => String(l || '').replace(/, one total$/, '');
/** A line under a control that must be read, so the notes layer leaves it. */
export const mustRead = (html, cls = 'cap') => { const p = el('p', cls, html); p.dataset.fx = 'keep'; return p; };
export const spanWords = (a, b) => (a === b ? dayStr(a) : `${dayStr(a)} to ${dayStr(b)}`);
/* What the address asks the form to start with (What is missing sends it). */
export const asked = () => new URLSearchParams(location.hash.split('?')[1] || '');

/* Every caller names the whole address, so test/endpoint_coverage.test.mjs can
   see which screen reaches which. */
/** Send one change. { ok, … } or { error, … } with everything the server said. */
export async function sendCost(path, body) {
  try { return { ok: true, ...(await post(path, body)) }; } catch (e) {
    const b = e.body || {};
    return { ...b, ok: false, lost: !!e.lost, error: b.detail || e.message || 'It was not saved. Try again.' };
  }
}
/** The same for a file, which is sent as it is with its answers beside it. */
export async function sendFile(path, bytes, about) {
  try {
    const r = await sendOnce(`${path}?${new URLSearchParams({ about: JSON.stringify(about) })}`, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'content-type': 'application/octet-stream', ...csrfHeaders() }, body: bytes });
    const j = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, ...j } : { ...j, ok: false, error: r.status === 413 && !j.detail ? 'The file is over 4 MB. Load a shorter period.' : saidBy(j, r.status) };
  } catch (e) { return { ok: false, lost: !!e.lost, error: e.lost ? e.message : 'The server did not answer. Try again.' }; }
}

/* ── the picture of the bill ───────────────────────────────────────────────
   Made smaller here and kept in the store cash hand-ins use. Pictures only:
   that store takes no PDF. When there is none, one sentence says why. */
export function proofField(form, { need = true, hint = null, label = 'Picture of the bill', door = 'cash' } = {}) {
  /* The doors of a car and of a person take a PDF as it is (api/picture_routes.js). */
  const pdf = door !== 'cash';
  const pick = input(form, need ? label : 'Picture, if there is one', { type: 'file', value: null, key: 'proof', hint: hint || (pdf ? 'A photo, a screenshot or a PDF.' : 'A photo or a screenshot. PDF files are not accepted.') });
  pick.accept = pdf ? 'image/*,application/pdf' : 'image/*'; pick.classList.add('depfile');
  const says = el('div', 'depnote'); says.setAttribute('role', 'status'); pick.after(says); cameraButton(pick);
  const why = input(form, need ? 'No picture? Say why' : 'Note about the proof', { key: 'no-proof' });
  let ready = null; let work = null; const kept = keepOne((b) => putReceipt(b, recorder(), door));
  /* `work` is the picture being made smaller. An old phone takes seconds over a
     photo of 12 megapixels, and a form sent in that time went without it and
     said nothing: send() waits for it. */
  pick.onchange = () => { const w = reading(); work = w; w.finally(() => { if (work === w) work = null; }); };
  const reading = async () => {
    ready = null; kept.touch(); const f = pick.files?.[0]; says.className = 'depnote'; says.textContent = f ? 'Reading the picture' : ''; if (!f) return;
    if (pdf && f.type === 'application/pdf') {
      if (f.size > 4e6) { says.className = 'depnote bad'; says.textContent = 'This PDF is larger than 4 MB. Send a photo of the page instead.'; return; }
      ready = f; says.textContent = 'Ready.'; return;
    }
    const out = await compress(f); if (!form.isConnected || f !== pick.files?.[0]) return;
    if (out.error) { says.className = 'depnote bad'; says.textContent = `${out.error[0].toUpperCase()}${out.error.slice(1)}.`; return; }
    ready = out.blob; says.textContent = 'Ready.';
  };
  return { pick, why,
    has: () => Boolean(work || ready || why.value.trim()),
    /* Sent once, when the form is checked; the store keeps one copy of the
       same bytes however often it arrives. */
    async send() {
      try { return { receipt_sha: await kept.send(async () => { await work; return ready; }), no_proof_why: why.value.trim() || null }; } catch (e) { return { error: e.message }; }
    } };
}

/* ── check, read, save ─────────────────────────────────────────────────────
   `ask` sends the change ({ dry_run } decides which) and answers { ok, … };
   `show` draws what the check said; `done` runs after a save. A question the
   server asks (a likely duplicate, a closed month) becomes a button whose
   answer goes with the next check; a form with questions of its own names them:
   in `asks`, { a flag the server sends: [the button, what goes back] }, or in
   `answers`, { what the server says it `needs`: the button that answers yes }.

   THE CHECK RUNS BY ITSELF (OPS, 2026-12-30). "Check it" and then "Save" were two
   presses on every one of ninety forms, and the first of them decided nothing. A
   form that has all it needs is checked a moment after the last box was touched,
   and the button that is there to press is the one that saves. What is kept of the
   two presses is what they were for:
     · Save is never there before the answer to exactly what the form holds now. An
       answer to an older form is dropped, not shown.
     · Where the check found something to look at ("Look: …"), Save stays closed
       until somebody presses that they have read it.
     · A question the server asks stays a question, with its own button.
   `self: false` leaves a form as it was: where checking changes the form itself
   (the kilometers of many cars), or where reading who gets it is the point (a text
   to many drivers). `closed` says why an answer that is good cannot be saved yet. */
const SETTLE_MS = 650;
export function checkLine(form, { missing = null, ask, show, done, check = 'Check it', save = 'Save', cancel = null, asks = {}, answers = {}, self = true, closed = () => null }) {
  const box = el('div', 'g-wide c-check'); box.setAttribute('role', 'status');
  const row = el('div', 'depactions');
  const b1 = el('button', 'btn primary', esc(check)); b1.type = 'button'; const b2 = el('button', 'btn primary', esc(typeof save === 'function' ? 'Save' : save)); b2.type = 'button'; b2.hidden = true;
  row.append(b1, b2);
  if (cancel) { const c = el('button', 'btn', 'Cancel'); c.type = 'button'; c.onclick = cancel; row.append(c); }
  form.append(box, row);
  let extra = {}; let saving = false; let turn = 0; let timer = null; let wanted = false; let read = null;
  const need = () => [...(missing ? missing() : []), ...(recorder() ? [] : ['Say who is recording this.'])];
  const ready = (label = check) => { b2.hidden = true; b1.hidden = false; b1.disabled = false; b1.textContent = label; read = null; };
  /* Only where somebody can see it, and only for a form that says what it lacks. */
  const later = () => { clearTimeout(timer); if (!self || !missing) return; timer = setTimeout(() => { if (!saving && form.isConnected && !document.hidden && !need().length) run(true, { quiet: true }); }, SETTLE_MS); };
  const clear = () => { if (saving) return; turn += 1; wanted = false; box.innerHTML = ''; ready(); later(); };
  const open = (out) => { b1.hidden = true; b2.hidden = false; b2.textContent = typeof save === 'function' ? save(out) : save; };
  const run = async (dry, { quiet = false } = {}) => {
    clearTimeout(timer); const miss = need();
    if (miss.length) { if (!quiet) { box.innerHTML = ''; box.append(note(miss.join(' '), 'warn')); } return; }
    turn += 1; const mine = turn; saving = !dry; wanted = !quiet; if (!quiet) b1.disabled = true; else b1.textContent = 'Checking'; b2.disabled = true;
    const out = await ask({ dry_run: dry, by: recorder(), ...extra });
    if (!form.isConnected) return;
    if (dry && mine !== turn) return; // the form holds something else by now: its own check is on the way
    saving = false; b1.disabled = false; b2.disabled = false; box.innerHTML = '';
    /* A SAVE WHOSE ANSWER WAS LOST KEEPS ITS SAVE BUTTON. "Press the button
       again" is what the words under it say, and the button was gone: Check it
       stood there instead, and pressed after a fine that HAD been written it
       answered "already recorded, by Ahsan", which reads like somebody else's
       (measured on the practice server, 2026-12-26). The same save sent again
       carries the same key and is answered with what the first one did. */
    if (!out.ok && out.lost && !dry) { box.append(note(out.error, 'err')); return; }
    if (!out.ok) {
      ready();
      box.append(note(plainDays(out.error), out.ask_duplicate || out.late_offer || answers[out.needs] || Object.keys(asks).some((k) => out[k]) ? 'warn' : 'err'));
      const answer = (label, more) => { const b = el('button', 'btn', esc(label)); b.type = 'button'; b.onclick = () => { extra = { ...extra, ...more }; run(true); }; box.append(b); };
      for (const [flag, [label, more]] of Object.entries({ ask_duplicate: ['Yes, it is a second bill', { allow_duplicate: true }], ...asks })) if (out[flag]) answer(label, more);
      if (out.late_offer) answer(`Put it into ${monthName(out.open_month)}`, { late: true });
      if (answers[out.needs]) answer(answers[out.needs], { [out.needs]: true });
      if (out.see) box.append(el('p', null, `<a class="lnk" href="${esc(out.see[0])}">${esc(out.see[1])}</a>`));
      if (out.record_at) box.append(el('p', null, `<a class="lnk" href="${href(out.record_at)}">Open the right page</a>`));
      return;
    }
    /* What saving will do is what the button beside it is pressed on, so the
       notes layer may not fold it behind "1 note" (it did, on every form). */
    if (dry) {
      show(box, out); for (const n of box.querySelectorAll('.note')) n.dataset.fx = 'keep';
      const shut = closed(out); if (shut) { ready(); b1.hidden = true; box.append(note(shut, 'warn')); return; }
      /* Pressed for: read already. By itself: what is to be looked at is read first. */
      if (!wanted && box.querySelector('.c-checks li.look, .note.warn, .note.err')) { ready('I have read it'); read = out; return; }
      open(out); if (wanted) b2.focus({ preventScroll: true }); return;
    }
    b1.hidden = true; b2.hidden = true;
    await done(out);
  };
  b1.onclick = () => {
    if (read) { const o = read; read = null; open(o); b2.focus({ preventScroll: true }); return; }
    /* Pressed while it checks by itself: that check is the one asked for. */
    if (b1.textContent === 'Checking') { wanted = true; b1.disabled = true; return; }
    run(true);
  };
  b2.onclick = () => run(false);
  /* LEAVING A BOX IS NOT CHANGING IT. A text box says "input" for every letter and
     then "change" once more when the cursor leaves it, and the cursor leaves it on
     the way to Save: the button went under the finger, the form checked itself a
     second time and the press was lost, whenever typing was the last thing done
     (2026-12-30). What "input" has said already is not said again. */
  let typed = null; const words = (t) => t?.tagName === 'TEXTAREA' || (t?.tagName === 'INPUT' && !['checkbox', 'radio', 'file'].includes(t.type));
  form.addEventListener('input', (e) => { typed = e.target; clear(); });
  form.addEventListener('change', (e) => { const said = e.target === typed && words(e.target); typed = null; if (!said) clear(); });
  form.addEventListener('click', (e) => { if (e.target.closest('.depchip')) { extra = {}; clear(); } });
  form.addEventListener('input', () => { extra = {}; });
  return { box, check: () => run(true), clear };
}
/** "Checked for you": each check is a sentence, the ones to read first. */
export function checksList(checks) {
  const ul = el('ul', 'c-checks'); ul.dataset.fx = 'keep';
  ul.innerHTML = [...checks].sort((a, b) => Number(a.ok) - Number(b.ok)).map((c) => `<li class="${c.ok ? 'ok' : 'look'}" data-fx="keep">${c.ok ? '' : '<b>Look: </b>'}${esc(plainDays(c.text))}</li>`).join('');
  return ul;
}
export const heading = (t) => el('h4', 'c-head', esc(t));
export const sums = (lines) => statement(lines);

/* A small form opened under a row: one reason, one button. */
export function reasonForm(host, { title, label = 'Why', send, save, done, cancel, hint = null, danger = false }) {
  const f = el('div', 'depform g-form'); host.append(f);
  f.append(el('p', 'g-formhead', esc(title)));
  const why = input(f, label, { key: 'why', hint });
  const says = el('div', 'depverdict'); says.setAttribute('role', 'status'); const row = el('div', 'depactions');
  const b = el('button', `btn ${danger ? '' : 'primary'}`, esc(save)); b.type = 'button'; const c = el('button', 'btn', 'Cancel'); c.type = 'button'; c.onclick = cancel; row.append(b, c);
  const wf = el('div'); f.append(wf); f.append(says, row);
  b.onclick = async () => {
    says.innerHTML = '';
    const miss = [why.value.trim().length < 3 ? 'Say why, in a few words.' : null, recorder() ? null : 'Say who is recording this.'].filter(Boolean);
    if (miss.length) { says.append(note(miss.join(' '), 'warn')); return; }
    b.disabled = true; const out = await send({ why: why.value.trim(), by: recorder(), dry_run: false }); if (!f.isConnected) return; b.disabled = false;
    if (!out.ok) { says.append(note(plainDays(out.error), 'err')); return; }
    await done(out);
  };
  return { f, who: wf, why };
}

/* One driver, chosen by name, from the names anybody who may name a driver may
   read (api/people_routes.js). It was the cash pages' list, and was empty for
   the HR officer, Operations, the Technician and Safety, who hold no cash. */
let PEOPLE = null;
export async function peopleList() {
  PEOPLE = PEOPLE || read('/api/people/names').then((d) => (d.people || []).filter((p) => p.person_id != null && p.name).sort((a, b) => a.name.localeCompare(b.name)));
  try { return await PEOPLE; } catch { PEOPLE = null; return []; }
}
export function personField(form, label, o = {}) {
  const w = field(form, label, o); const s = el('select', 'depinput'); s.innerHTML = '<option value="">Choose a driver</option>'; w.bind(s); typeable(s, { hint: 'Type a part of the name' });
  s.fill = async (chosen = null) => {
    const list = await peopleList();
    const two = new Map(); for (const p of list) two.set(p.name, (two.get(p.name) || 0) + 1);
    s.innerHTML = `<option value="">${list.length ? 'Choose a driver' : 'The list of drivers could not be read'}</option>${list.map((p) => `<option value="${esc(p.person_id)}">${esc(p.name)}${two.get(p.name) > 1 ? ` (record ${esc(p.person_id)})` : ''}</option>`).join('')}`;
    if (chosen != null) s.value = String(chosen);
  };
  return s;
}
