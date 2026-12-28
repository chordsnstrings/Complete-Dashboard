/* WHAT THE RECORD PAGES SHARE — the pages under Record in the menu, where a
   person types money in (docs/MASTER-PLAN.md section 4: one form per act, and
   no form on a report).
   ─────────────────────────────────────────────────────────────────────
   Every form here works the same way: the server is asked first what the entry
   would do (the real save, rolled back), and Save stays off until it has
   answered. What is shared: who is recording, a field, the two buttons, and
   the table of what has been recorded. */
import { el, esc, money, signedMoney, tableFrom, entity, dateStr, note, glance, notRepeated, secHead, dayField } from './ui.js';
import { recorders, defaultRecorder, recorderLabel } from './deposit_core.js';
import { correctionMark } from './correct_entry.js';
import { receiptLink } from './cash_receipt.js';

/** The band a page opens with: heading, then the tiles without the verdict's own figure. */
export const pageBand = (host, when) => {
  const b = el('section', 'cband');
  b.append(secHead('00', 'At a glance', when));
  host.append(b);
  return b;
};
export const pageTiles = (b, list, figure = null) => {
  const h = el('div'); b.append(h);
  glance(h, notRepeated(list.filter(Boolean), figure).tiles);
};

export const field = (form, label, input, hint = null) => {
  const w = el('div', 'depfield');
  w.append(el('label', 'deplabel', esc(label)), input.type === 'date' ? dayField(input) : input);
  if (hint) w.append(el('div', 'depnote', esc(hint)));
  form.append(w);
  return input;
};
export const inputOf = (type, value = '', placeholder = '') => {
  const i = el('input', 'depinput');
  i.type = type; i.value = value; if (placeholder) i.placeholder = placeholder;
  return i;
};

/* The person recording is remembered for the session, on every Record page. */
let WHO = null;
export function recorderField(form, { label = 'Recorded by', onChange = () => {} } = {}) {
  if (defaultRecorder()) WHO = defaultRecorder();
  const chips = el('div', 'depchips');
  recorders().forEach((s) => {
    const b = el('button', `depchip${WHO === s ? ' on' : ''}`, esc(recorderLabel(s)));
    b.type = 'button'; b.setAttribute('aria-pressed', String(WHO === s));
    b.onclick = () => {
      WHO = s;
      [...chips.children].forEach((c) => { c.classList.toggle('on', c === b); c.setAttribute('aria-pressed', String(c === b)); });
      onChange();
    };
    chips.append(b);
  });
  field(form, label, chips);
  return () => WHO;
}

/** Preview and Save, with the place the answer is written. */
export function twoButtons(form, { preview = 'Preview', save = 'Save' } = {}) {
  const verdict = el('div', 'depverdict');
  const actions = el('div', 'depactions');
  const check = el('button', 'btn', preview);
  const commit = el('button', 'btn primary', save);
  check.type = 'button'; commit.type = 'button'; commit.disabled = true;
  actions.append(check, commit);
  form.append(verdict, actions);
  const clear = () => { verdict.innerHTML = ''; commit.disabled = true; };
  const say = (text, tone = 'warn') => verdict.append(note(text, tone));
  const sentence = (text) => verdict.append(el('div', 'depsentence', esc(text)));
  return { verdict, check, commit, clear, say, sentence };
}

const proofCell = (e) => (e.receipt?.held
  ? `<a class="lnk" href="/api/ledger/receipt/${esc(e.receipt.sha256)}" target="_blank" rel="noopener">photo</a>`
  : `<span class="dash" title="${esc(e.receipt?.absent_reason || 'no photo was asked for')}">—</span>`);

/** The entries a total counts: no test entry, and none that was corrected. */
export const counted = (e) => e.entry_source !== 'verification' && e.corrected_by == null && e.reverses_id == null;

/** What has been recorded, newest first. `kinds` adds the column that says what each one is. */
export function entriesTable(entries, { kinds = true, day = 'Date', signed = true, foot = null, sortId = 'entries' } = {}) {
  return tableFrom(entries, [
    { label: day, key: 'effective_on', render: (e) => esc(dateStr(e.effective_on)) },
    { label: 'Driver', key: 'person_name', render: (e) => entity('driver', e.ext_id, e.person_name) },
    kinds ? { label: 'Kind', key: 'label', render: (e) => esc(e.label || e.type_code)
      + (e.entry_source === 'verification' ? ' <span class="pill warn" title="A test entry. No total counts it.">test entry</span>' : '') } : null,
    { label: 'Amount', key: 'amount', num: true, sortValue: (e) => Number(e.amount) || 0,
      render: (e) => (signed ? esc(signedMoney(e.amount)) : esc(money(Math.abs(Number(e.amount) || 0)))) },
    /* A hand-in has a number of its own, and its paper prints from here. */
    { label: 'Receipt', key: 'receipt', render: (e) => [receiptLink(e), proofCell(e)].filter(Boolean).join('<br>') },
    { label: 'Recorded by', key: 'entered_by', render: (e) => `${esc(recorderLabel(String(e.entered_by || '?')))}${e.approved_by ? `<div class="dim" data-fx="keep">approved by ${esc(recorderLabel(String(e.approved_by)))}</div>` : ''}` },
    /* An entry that was corrected stays in the list and says so; no total
       counts it (sql/schema_v151.sql). */
    { label: 'Note', key: 'note', render: (e) => esc(e.note) + correctionMark(e) },
  ].filter(Boolean), { cards: true, cardLead: 'person_name', sortable: true, sortId, foot });
}
