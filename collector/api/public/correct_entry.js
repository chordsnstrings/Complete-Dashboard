/* CORRECT A WRONG ENTRY in a driver's account (docs/MASTER-PLAN.md stage 2).
   ─────────────────────────────────────────────────────────────────────────
   Nothing in the driver's account is ever edited or deleted. A wrong entry is
   undone by a second entry that names it, on the wrong entry's own date, so
   the balance is right on every day (api/ledger_routes.js correctEntry,
   sql/schema_v151.sql). This is the form that writes that second entry: who is
   recording, and what was wrong. The amount and the date are the entry's own
   and are not typed.

   The same two steps as every money form: Check first, which writes nothing
   and says what would happen, then Record. */
import { el, esc, note, loading, dateStr } from './ui.js';
import { submitEntry, recorders, defaultRecorder, recorderLabel, aed } from './deposit_core.js';

/** May this register line be corrected? An entry that counts, that nobody has
    corrected, and that is not itself a correction. */
export const canCorrect = (l) => Boolean(l && l.ledger && l.entry_id && !l.verification
  && l.reverses_id == null && l.corrected_by == null && l.book !== 'unbooked');

/** What a corrected entry, or the entry that corrects one, says beside itself. */
export const correctionMark = (l) => (l?.corrected_by != null
  ? ` <span class="pill warn">corrected by entry ${esc(String(l.corrected_by))}</span>`
  : l?.reverses_id != null ? ` <span class="pill">corrects entry ${esc(String(l.reverses_id))}</span>` : '');

/** The form for one entry. `onSaved` runs after the correction is recorded. */
export function correctForm(host, line, { onSaved, onClose } = {}) {
  host.innerHTML = '';
  const form = el('div', 'depform');
  form.id = 'correct-entry';
  host.append(form);
  const field = (label) => {
    const w = el('div', 'depfield');
    w.append(el('label', 'deplabel', esc(label)));
    form.append(w);
    return w;
  };
  form.append(el('p', 'cap', `Entry ${esc(String(line.entry_id))}: ${esc(line.detail || 'entry')} of `
    + `${esc(aed(Math.abs(Number(line.amount))) || '')} on ${esc(dateStr(line.on))}. `
    + 'Both entries stay on record.'));
  let by = defaultRecorder();
  const whoW = field('Recorded by');
  const chips = el('div', 'depchips');
  recorders().forEach((s) => {
    const b = el('button', `depchip${by === s ? ' on' : ''}`, esc(recorderLabel(s)));
    b.type = 'button';
    b.onclick = () => { by = s; [...chips.children].forEach((c) => c.classList.toggle('on', c === b)); reset(); };
    chips.append(b);
  });
  whoW.append(chips);
  const why = el('input', 'depinput');
  why.type = 'text';
  why.placeholder = 'For example: entered twice, or against the wrong driver';
  why.setAttribute('aria-label', 'What was wrong with this entry');
  field('What was wrong').append(why);
  const verdict = el('div', 'depverdict');
  const actions = el('div', 'depactions');
  const check = el('button', 'btn', 'Check it');
  const save = el('button', 'btn primary', 'Record the correction');
  const close = el('button', 'btn', 'Cancel');
  [check, save, close].forEach((b) => { b.type = 'button'; });
  save.disabled = true;
  actions.append(check, save, close);
  form.append(verdict, actions);
  function reset() { verdict.innerHTML = ''; save.disabled = true; }
  why.oninput = reset;
  close.onclick = () => { host.innerHTML = ''; if (onClose) onClose(); };
  const body = () => ({ reverses_id: line.entry_id, amount: Math.abs(Number(line.amount)), note: why.value.trim(), entered_by: by });
  check.onclick = async () => {
    reset();
    if (!by) { verdict.append(note('Say who is recording this.', 'warn')); return; }
    if (why.value.trim().length < 3) { verdict.append(note('Say what was wrong with the entry.', 'warn')); return; }
    loading(verdict);
    const out = await submitEntry(body());
    verdict.innerHTML = '';
    if (out.error) { verdict.append(note(out.error, 'bad')); return; }
    verdict.append(el('div', 'depsentence', esc(out.sentence)), note('Nothing has been recorded yet.', 'ok'));
    save.disabled = false;
  };
  save.onclick = async () => {
    save.disabled = true;
    const out = await submitEntry(body(), { commit: true });
    verdict.innerHTML = '';
    if (out.error) { verdict.append(note(out.error, 'bad')); return; }
    verdict.append(note(`Recorded as entry ${out.entry?.id}. ${out.sentence}`, 'ok'));
    if (onSaved) onSaved(out);
  };
  why.focus();
}
