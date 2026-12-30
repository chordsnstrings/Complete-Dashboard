/* ONE FORM FOR EVERY KIND OF ENTRY.
   ─────────────────────────────────────────────────────────────────────────
   A cash advance, a repayment, a deposit, a fine and a write-off are the same
   five questions — who, what kind, how much, when, and what proves it — and
   they differ only in which types the picker offers and what the consequence
   sentence says. The FIRST version of this product had that form written out
   inside api/public/deposits.js, and building the advances page was about to
   copy it: at which point a rule tightened on one screen would have been
   loose on the other, and the person recording money on the looser one would
   never know.

   So the form is here, parameterised by the types it offers, and the three
   screens that use it are layout around it. Everything it decides comes from
   ./deposit_core.js, which the phone bundle imports too — the browser rules
   live in one place the same way the server's sentence does.

   ── WHAT THE FORM REFUSES TO DECIDE ──────────────────────────────────────
   It never picks a sign: the caller sends a positive magnitude and the server
   applies the type's direction, which is what makes a wrong-way-round row
   impossible rather than merely unlikely. It never composes the confirming
   sentence: api/ledger_routes.js assembles that server-side so two shells
   cannot describe one entry differently. And it never saves without a dry run
   first — the button is disabled until the server has said what would happen. */
import { el, esc, note, loading, dateStr, dayField } from './ui.js';
import { dubaiDay } from './tz.js';
import { compress, putReceipt, keepOne, submitEntry, recorders, defaultRecorder, recorderLabel, aed, parseAmount,
  personRef } from './deposit_core.js';
import { receiptHref } from './cash_receipt.js';

/* The supervisor sticks for the session, across every screen that uses this
   form. Somebody working through a pile should name themselves once — and
   re-picking per entry is how an audit column fills with whoever was last in
   the list. */
let SUP = null;
export const currentSupervisor = () => SUP;

/**
 * @param host      where to render
 * @param types     [{ code, label, needs_proof, hint }] — what this screen offers
 * @param onSaved   called after a successful commit
 * @param people    [{ person_id, name, accounts, platform, ext_id, on_the_ledger }]
 *                  person_id is null for somebody on a platform roster who has no
 *                  ledger record yet — see loadPeople() in ./deposit_core.js.
 * @param preset    { person_id, amount } — the form opens on this driver and this
 *                  amount (Money › Where the money is "Received", the driver Money
 *                  tab's "Record a hand-in"). Only fills the fields: the dry run,
 *                  the proof and the save are the same as anywhere else.
 * @param about     (person) => one line about the chosen driver, printed under his
 *                  name: what he holds, what he already owes.
 *
 * A type may carry `ways`: [[code, label], …], how the money moved. The office
 * cash box (api/cash_box.js) knows by itself that an advance paid in cash left
 * it, and a transfer did not, so the form asks; until 2026-12-28 it did not,
 * and the entry said nothing. `way` is the one that is chosen to begin with.
 *
 * A type may carry `grp`: the kinds are then listed under those headings. On
 * 2026-12-25 the nine kinds stood in one row, and the four that take money OFF
 * a driver's balance looked the same as the five that add to it.
 */
export function entryForm(host, { types, people, onSaved, settlesVia = null, preset = null, about = null }) {
  const form = el('div', 'depform');
  host.append(form);

  const field = (label) => {
    const w = el('div', 'depfield');
    w.append(el('label', 'deplabel', label));
    form.append(w);
    return w;
  };

  /* ── who is recording ─────────────────────────────────────────────────── */
  const whoW = field('Recorded by');
  const who = el('div', 'depchips');
  if (defaultRecorder()) SUP = defaultRecorder();
  recorders().forEach((s) => {
    const b = el('button', `depchip${SUP === s ? ' on' : ''}`, esc(recorderLabel(s)));
    b.type = 'button';
    b.onclick = () => { SUP = s; [...who.children].forEach((c) => c.classList.toggle('on', c === b)); reset(); };
    who.append(b);
  });
  whoW.append(who);

  /* ── which kind ──────────────────────────────────────────────────────────
     Offered as chips rather than a <select>, because the choice IS the entry —
     a cash advance and a repayment move a balance in opposite directions and a
     collapsed dropdown is the control most easily left on its default. */
  const kindW = field('Kind of entry');
  const kinds = el('div', 'depkinds');
  let kind = types[0];
  const rows = new Map();
  const rowOf = (g) => {
    if (!rows.has(g)) {
      const row = el('div', 'depchips');
      if (g) kinds.append(el('div', 'depnote depgrp', esc(g)));
      kinds.append(row); rows.set(g, row);
    }
    return rows.get(g);
  };
  types.forEach((t) => {
    const b = el('button', `depchip${t === kind ? ' on' : ''}`, esc(t.label));
    b.type = 'button';
    b.onclick = () => {
      kind = t;
      kinds.querySelectorAll('.depchip').forEach((c) => c.classList.toggle('on', c === b));
      kindHint.textContent = t.hint || '';
      syncWays();
      reset();
    };
    rowOf(t.grp || '').append(b);
  });
  const kindHint = el('div', 'depnote', esc(kind.hint || ''));
  kindW.append(kinds, kindHint);
  /* One kind is no choice, so it is words and not a button. `titled` says the
     panel's own title already names it (Record a hand-in). */
  if (types.length === 1) {
    kinds.replaceWith(el('div', 'depkind', esc(kind.label)));
    if (kind.titled) { kindW.querySelector('.depkind').remove(); kindW.querySelector('.deplabel').remove(); if (!kind.hint) kindW.remove(); }
  }

  /* ── who it is against ───────────────────────────────────────────────────
     Picked, never typed. api/identity_map.js is a hand-reviewed list precisely
     because a name cannot settle who somebody is; a free-text field here would
     put that decision back at the moment money is recorded. */
  const whoseW = field('Driver');
  const pick = el('input', 'depinput');
  pick.type = 'search'; pick.placeholder = 'Type a driver’s name…';
  pick.setAttribute('list', 'entry-people');
  const dl = el('datalist'); dl.id = 'entry-people';

  /* A DATALIST IS MATCHED ON ITS VALUE, so two people sharing a name would be
     one indistinguishable option and whichever came first in the array would
     silently take the money. The roster half of this list makes that likely
     rather than theoretical: api/identity_map.js exists because the same human
     appears under several accounts, and two different humans sharing a name is
     the case it deliberately refuses to fold. So a name that is not unique
     carries the account that tells the two apart, and the option VALUE is what
     is matched — never the bare name. */
  const seen = new Map();
  people.forEach((p) => seen.set(p.name, (seen.get(p.name) || 0) + 1));
  const labelOf = (p) => {
    let t = p.name;
    if (seen.get(p.name) > 1) {
      t += p.ext_id ? ` (${p.platform || 'account'} ${p.ext_id})` : ` (person ${p.person_id})`;
    }
    if (!p.on_the_ledger) t += ' (first entry)';
    return t;
  };
  const byLabel = new Map(people.map((p) => [labelOf(p), p]));
  dl.innerHTML = [...byLabel.keys()].map((t) => `<option value="${esc(t)}"></option>`).join('');
  const whoseNote = el('div', 'depnote');
  const whoseAbout = el('div', 'depnote depabout');
  whoseW.append(pick, dl, whoseNote, whoseAbout);
  const chosen = () => byLabel.get(pick.value) || null;

  /* ── how much ────────────────────────────────────────────────────────── */
  const amtW = field('Amount, AED');
  const amt = el('input', 'depinput depamount');
  amt.type = 'text'; amt.inputMode = 'decimal'; amt.placeholder = 'Type the amount';
  const amtEcho = el('div', 'depnote');
  amtW.append(amt, amtEcho);

  /* ── when ─────────────────────────────────────────────────────────────── */
  const dayW = field('Date');
  const day = el('input', 'depinput');
  day.type = 'date'; day.value = dubaiDay();
  dayW.append(dayField(day));

  /* ── how the money moved ─────────────────────────────────────────────── */
  const wayW = field('How it was paid'); wayW.dataset.field = 'way';
  const wayBox = el('div', 'depchips'); wayW.append(wayBox);
  let way = null;
  const syncWays = () => {
    wayW.style.display = kind.ways ? '' : 'none'; way = kind.ways ? kind.way || null : null; wayBox.innerHTML = '';
    for (const [code, label] of kind.ways || []) {
      const b = el('button', `depchip${way === code ? ' on' : ''}`, esc(label)); b.type = 'button'; b.dataset.way = code; b.setAttribute('aria-pressed', String(way === code));
      b.onclick = () => { way = code; for (const c of wayBox.children) { c.classList.toggle('on', c === b); c.setAttribute('aria-pressed', String(c === b)); } reset(); };
      wayBox.append(b);
    }
  };
  syncWays();

  /* ── the proof, shown only when the type needs one ───────────────────── */
  const picW = field('Receipt photo');
  const pic = el('input', 'depinput depfile');
  pic.type = 'file'; pic.accept = 'image/*'; pic.setAttribute('capture', 'environment');
  const picNote = el('div', 'depnote');
  const prev = el('img', 'deppreview'); prev.style.display = 'none';
  picW.append(pic, picNote, prev);

  const noteW = field('Note');
  const noteIn = el('input', 'depinput');
  noteIn.type = 'text';
  noteIn.placeholder = 'What it was for';
  noteW.append(noteIn);

  /* Two people recording one hand-in is the commonest mistake here, so the
     server refuses the same amount for the same driver on the same day until
     somebody says it is a second one. The refusal told the reader to "send
     allow_duplicate: true", which no screen could do: a second, real hand-in
     could not be recorded at all (2026-12-25). This box is the answer. */
  let second = null;
  const verdict = el('div', 'depverdict');
  const actions = el('div', 'depactions');
  const checkBtn = el('button', 'btn', 'Preview');
  const saveBtn = el('button', 'btn primary', 'Save');
  checkBtn.type = 'button'; saveBtn.type = 'button'; saveBtn.disabled = true;
  actions.append(checkBtn, saveBtn);
  form.append(verdict, actions);

  /* `turn`: an answer to what the form held before is dropped, and does not open Save. */
  let shot = null; let turn = 0; const kept = keepOne((b) => putReceipt(b, SUP));

  const needsProof = () => kind.needs_proof !== false;
  const syncProof = () => { picW.style.display = needsProof() ? '' : 'none'; };
  const reset = () => { turn += 1; verdict.innerHTML = ''; second = null; saveBtn.disabled = true; syncProof(); };
  syncProof();

  amt.oninput = () => {
    const v = parseAmount(amt.value);
    amtEcho.textContent = v == null
      ? (amt.value.trim() ? 'Digits, and at most two decimals.' : '')
      : aed(v);
    amtEcho.className = `depnote${v == null && amt.value.trim() ? ' bad' : ''}`;
    reset();
  };
  pick.oninput = () => {
    const p = chosen();
    let msg = '';
    if (p && p.on_the_ledger) {
      /* accounts is null for a person a money page added to the list itself
         (Where the money is, the phone's Collect today): known, not counted. */
      msg = !p.accounts || p.accounts === 1 ? '' : `He has ${p.accounts} platform accounts. One entry covers them all.`;
    } else if (p) {
      /* SAID BEFORE THE MONEY MOVES, not discovered afterwards. */
      msg = 'This is the first entry for this driver.';
    } else if (pick.value.trim()) {
      msg = 'Pick a name from the list.';
    }
    whoseAbout.textContent = p && about ? (about(p) || '') : '';
    whoseNote.textContent = msg;
    whoseNote.className = `depnote${p || !pick.value.trim() ? '' : ' bad'}`;
    whoseNote.style.display = msg ? '' : 'none';
    reset();
  };
  noteIn.oninput = reset;
  pic.onchange = async () => {
    shot = null; kept.touch(); prev.style.display = 'none'; reset();
    const f = pic.files && pic.files[0];
    if (!f) { picNote.textContent = ''; return; }
    picNote.textContent = 'Compressing…'; picNote.className = 'depnote';
    const out = await compress(f); if (f !== pic.files?.[0]) return;
    if (out.error) { picNote.textContent = out.error; picNote.className = 'depnote bad'; return; }
    shot = out;
    const kb = (v) => `${Math.round(v / 1024)}KB`;
    picNote.textContent = `${kb(out.from)} → ${kb(out.bytes)} at ${out.width}×${out.height}, `
      + 'compressed on this device.';
    prev.src = URL.createObjectURL(out.blob); prev.style.display = '';
  };

  const missing = () => {
    const out = [];
    if (!SUP) out.push('Say who is recording this.');
    if (!chosen()) out.push('Pick the driver.');
    if (parseAmount(amt.value) == null) out.push('Enter the amount.');
    if (kind.ways && !way) out.push('Say how it was paid.');
    if (needsProof() && !shot) out.push('Attach a photograph of the proof.');
    if (noteIn.value.trim().length < 3) out.push('Write a note.');
    return out;
  };
  const payload = () => {
    const p = chosen();
    return {
      /* A MINTED PERSON BY ID, AN UNCLAIMED ROSTER ROW BY ACCOUNT — never a
         fabricated id and never a name. api/ledger_person.js resolves the
         account inside the same transaction as the entry, so the identity
         decision is taken once, by the resolver, with the merge register in
         hand rather than by this form. */
      ...personRef(p),
      person_name: p.name, type_code: kind.code,
      amount: parseAmount(amt.value), settles_via: kind.ways ? way : settlesVia,
      effective_on: day.value, entered_by: SUP,
      note: noteIn.value.trim(), receipt_sha: kept.sha,
      ...(second?.checked ? { allow_duplicate: true } : {}),
    };
  };

  const refused = (out) => {
    if (!out.duplicate) { verdict.append(note(out.error, 'bad')); return; }
    const d = out.duplicate;
    /* Not on the account: Operations took it and Accounts has not answered
       (api/ledger_ask.js). It is accepted above, not typed a second time. */
    if (d.waits) verdict.append(note(out.error, 'warn'));
    else verdict.append(note(`${chosen()?.name || 'This driver'} already has this entry: ${kind.label}, ${aed(d.amount)}, on ${dateStr(d.on)}. `
      + `${recorderLabel(d.entered_by)} saved it on ${dateStr(d.at)}.`, 'warn'));
    const w = el('label', 'depcheck');
    second = el('input', ''); second.type = 'checkbox';
    second.onchange = () => { saveBtn.disabled = true; };
    w.append(second, document.createTextNode(' This is a second, separate one. Then preview again.'));
    verdict.append(w);
  };

  checkBtn.onclick = async () => {
    const keep = second;
    verdict.innerHTML = '';
    second = keep?.checked ? keep : null;
    const bad = missing();
    if (bad.length) { verdict.append(note(bad.join(' '), 'warn')); return; }
    loading(verdict); const mine = turn;
    if (needsProof() && !kept.sha) {
      try { await kept.send(() => shot?.blob); } catch (e) { if (mine !== turn) return; verdict.innerHTML = ''; verdict.append(note(e.message, 'bad')); return; }
      if (mine !== turn) return;
      const up = kept.last;
      if (up.already_held && up.used_by_entries > 0) {
        verdict.innerHTML = ''; verdict.append(note(up.note, 'warn'));
      }
    }
    const out = await submitEntry(payload()); if (mine !== turn) return;
    const held = verdict.querySelector('.note');
    verdict.innerHTML = '';
    if (held) verdict.append(held);
    if (out.error) { refused(out); return; }
    verdict.append(el('div', 'depsentence', esc(out.sentence)));
    /* Above the cost book's limit a second person says yes first
       (api/ledger_ask.js), and the button says what it does. */
    saveBtn.textContent = out.waits ? 'Save and ask a second person' : 'Save';
    verdict.append(note(out.waits ? `Nothing is saved yet. Above ${aed(out.waits.limit)} a second person must say yes before it is on the driver\u2019s account.` : 'Nothing is saved yet. Press Save to record it.', out.waits ? 'warn' : 'ok'));
    saveBtn.disabled = false;
  };

  saveBtn.onclick = async () => {
    saveBtn.disabled = true;
    const out = await submitEntry(payload(), { commit: true });
    verdict.innerHTML = '';
    if (out.error) { refused(out); saveBtn.disabled = !!out.duplicate; return; }
    second = null;
    saveBtn.textContent = 'Save';
    if (out.waits) { const w = note('It waits for a second person now, and is not on the driver\u2019s account yet. The list below says when somebody answers.', 'warn'); w.dataset.fx = 'keep'; verdict.append(w); } else verdict.append(note(`Saved. ${out.sentence}`, 'ok'));
    if (out.entry?.receipt_no != null) { const p = el('p'); p.innerHTML = `<a class="btn" href="${esc(receiptHref(out.entry.id))}">Print receipt ${esc(out.entry.receipt_no)}</a>`; verdict.append(p); }
    amt.value = ''; amtEcho.textContent = ''; noteIn.value = '';
    pic.value = ''; picNote.textContent = ''; prev.style.display = 'none';
    shot = null; kept.touch();
    if (onSaved) await onSaved(out);
  };

  /* Fill the fields as a person would, then let the same handlers run, so a
     preset driver is checked exactly like a typed one. */
  const set = ({ person_id = null, amount = null } = {}) => {
    const p = person_id == null ? null : people.find((x) => String(x.person_id) === String(person_id));
    if (p) { pick.value = labelOf(p); pick.oninput?.(); }
    if (amount != null && Number(amount) > 0) { amt.value = Number(amount).toFixed(2); amt.oninput?.(); }
  };
  if (preset) set(preset);
  return { form, reset, set };
}
