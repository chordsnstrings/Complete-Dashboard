/* WARNINGS AND NOTES — what was said to a driver, when, and about what.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md) P13, 2026-12-28; api/hr_routes.js. A talk, a warning
   and a word of praise lived in chat messages and on paper, so whoever
   gives a second warning had no way to know of the first. One line each, by name,
   with the day, what happened and what it was about.

   #driver-notes is everybody, #driver-notes/<person> is one driver. An address
   with ?person=, ?cause= and ?ref= opens the form filled in, for the pages that
   lead here. Nothing is edited: a wrong one is taken back with a reason and
   counts no more. HR, Operations, Management and the Owner read it; the driver
   does not see it. */
import { el, esc, panel, note, foldRows, glance, pageFoot, fmt } from './ui.js';
import { href } from './data.js';
import { asked } from './cost_ui.js';
import { again, begin, lead } from './pay_ui.js';
import { countOf, dayY, mayNote, mustRead, noteForm, notesTable, NOTE_CAUSES } from './people_ui.js';

const SHOWN = [['all', 'All'], ['warnings', 'Warnings'], ['talk', 'Talks'], ['praise', 'Praise']];
const fits = (k) => (r) => k === 'all' || (k === 'warnings' ? /warning$/.test(r.kind) : r.kind === k);

export async function renderDriverNotes(root, param = null) {
  const one = /^\d+$/.test(String(param || '')) ? String(param) : null;
  const d0 = await begin(root, `/api/driver-notes${one ? `?person=${one}` : ''}`, 'The notes'); if (!d0) return null; const { vHost, tilesHost, d } = d0;
  const redraw = again(() => renderDriverNotes(root, param), root); const C = d.counts; const live = d.rows.filter((r) => !r.undone_by);
  const name = one ? d.rows[0]?.name || null : null;
  const says = one ? (live.length ? `${name} has ${countOf(live.length, 'note')} on record.` : 'Nothing is written about this driver.')
    : C.warned ? `${countOf(C.warned, 'driver')} had a warning in the last twelve months${C.final ? `, ${C.final === 1 ? 'one of them' : `${fmt(C.final)} of them`} a final one` : ''}.` : live.length ? 'No driver had a warning in the last twelve months.' : 'No note is written yet.';
  lead(vHost, { claim: says, sub: one ? null : 'Written by a person here. The driver does not see it.' });
  glance(tilesHost, [
    { key: 'dn-final', label: 'Final warnings', value: fmt(C.final_warning), sub: 'in the last twelve months' },
    { key: 'dn-warn', label: 'Written warnings', value: fmt(C.written_warning), sub: 'in the last twelve months' },
    { key: 'dn-talk', label: 'Talks', value: fmt(C.talk), sub: 'in the last twelve months' },
    { key: 'dn-praise', label: 'Praise', value: fmt(C.praise), sub: 'in the last twelve months' }]);
  if (one) root.append(mustRead(`<a class="lnk" href="${href('driver-notes')}">Show every driver</a>`));

  if (mayNote()) {
    const A = asked(); const start = { person: A.get('person'), cause: NOTE_CAUSES.some(([k]) => k === A.get('cause')) ? A.get('cause') : null, ref: A.get('ref') };
    const w = panel('A new note', 'A talk, a warning or praise, on the day it happened', 'note-form'); root.append(w.panel);
    const open = () => { w.body.innerHTML = ''; noteForm(w.body, { person: one, start, done: redraw, cancel: shut }); };
    const shut = () => { w.body.innerHTML = ''; const row = el('div', 'btnrow'); const b = el('button', 'btn g-act primary', one && name ? `Write about ${esc(name)}` : 'Write a note'); b.type = 'button'; b.onclick = open; row.append(b); w.body.append(row); };
    if (start.person || start.cause) open(); else shut();
  }

  const l = panel(one ? 'Every note about this driver' : 'Every note', d.rows.length >= 500 ? 'The newest 500' : null, 'note-list'); root.append(l.panel);
  if (!d.rows.length) l.body.append(note(mayNote() ? 'Write the first one above.' : 'Nothing is written yet.'));
  else {
    const chips = el('div', 'depchips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Which notes'); const host = el('div'); l.body.append(chips, host);
    const draw = (k) => {
      for (const c of chips.children) { c.classList.toggle('on', c.dataset.k === k); c.setAttribute('aria-pressed', String(c.dataset.k === k)); }
      host.innerHTML = ''; const rows = d.rows.filter(fits(k)); if (!rows.length) { host.append(note('None of these.')); return; }
      const t = notesTable(rows, { named: !one, done: redraw }); foldRows(host, t, { shown: 20, total: rows.length, noun: 'note', key: 'driver-notes' });
    };
    for (const [k, label] of SHOWN) { const n = d.rows.filter(fits(k)).length; const b = el('button', 'depchip', `${esc(label)} (${fmt(n)})`); b.type = 'button'; b.dataset.k = k; b.onclick = () => draw(k); chips.append(b); }
    draw('all');
  }
  pageFoot({ basis: 'Each line was written by the person named on it. A line taken back stays and is not counted.', colophon: [`${dayY(C.year_from)} to ${dayY(d.today)}`, countOf(live.length, 'note'), 'Dubai time'] }, root);
  return name ? { title: name } : null;
}
