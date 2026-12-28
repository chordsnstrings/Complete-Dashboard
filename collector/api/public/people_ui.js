/* WHAT THE PAGES ABOUT PEOPLE SHARE: a renewed paper, a note about a driver, and
   the words for where a person's paper stands.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md), 2026-12-28. Papers due, HR documents, a driver's own
   page, Office staff and Warnings and notes all draw from here, so a licence
   that runs out reads the same on each, and the form for a renewed one is one
   form. The words are the ones a car's paper has (car_ui.js dueWords).

   Every form checks first and saves after (cost_ui.js checkLine). Pictures go
   through the door of a person: only HR reads that one. The paper and the
   signature of a note open at the address of notes, for a supervisor too. */
import { el, esc, note, panel, tableFrom, entity, countOf } from './ui.js';
import { href } from './data.js';
import { canDo, levelOf, canOpenView } from './access.js';
import { whoField, input, select, choice, area, today, addDays, recorder } from './garage_ui.js';
import { sendCost, proofField, checkLine, checksList, reasonForm, personField, whoName, mustRead, plainDays, heading, cap1 } from './cost_ui.js';
import { openUnder } from './recordcost.js';
import { signField } from './handover.js';
import { dueHtml, dayY } from './car_ui.js';

export { openUnder, dayY, whoName, mustRead, plainDays, countOf, checksList, reasonForm, personField, sendCost, checkLine, whoField, input, select, choice, area, today, addDays, recorder };

export const PAPERS = Object.freeze([['licence', 'Driving licence'], ['emirates_id', 'Emirates ID'], ['visa', 'Visa'], ['passport', 'Passport'], ['rta_permit', 'RTA driver permit']]);
export const PAPER_NAME = Object.freeze(Object.fromEntries(PAPERS));
const readsHr = () => ['M', 'F'].includes(levelOf('HR'));
/* HR and the Owner. Operations holds the same right for categories, and no HR
   record, so a renewed card is not theirs to type. */
export const mayKeepPapers = () => canDo('drivers.categorise') && readsHr();
export const mayNote = () => canOpenView('driver-notes') && (canDo('drivers.categorise') || canDo('finding.own'));
export const mayAnswerLeave = () => canDo('cost.approve') && readsHr();
/* The dates of a paper are kept from a role that reads HR and not documents:
   it is told so, never "not recorded". */
export const seesPapers = () => readsHr() && levelOf('DOC') === 'F';
export const NOT_SHOWN = 'not shown to your role';

/* ── a paper, in the words a car's paper has ─────────────────────────────
   `d` is one document as api/papers_of_people.js answers it. */
const asDue = (d) => ({ state: !d?.expires ? 'none' : d.days_left < 0 ? 'expired' : d.days_left <= 45 ? 'soon' : 'ok', to: d?.expires || null, days_left: d?.days_left ?? null, by: 'HR' });
export const personPaper = (d) => (d?.expires && d.days_left > 45 ? `<span class="dim">Until ${esc(dayY(d.expires))}</span>` : dueHtml(asDue(d)));
/** Whose date it is, and what HR's list says when it says something else. */
export const paperFrom = (d) => (!d?.expires ? '' : d.source !== 'typed' ? 'HR\u2019s list' : `typed here by ${whoName(d.typed.by)} on ${dayY(d.typed.on)}`);
export const hrSays = (d) => (d?.source !== 'typed' || !d.hr_expires ? '' : d.hr_disagrees ? `HR\u2019s list still says ${dayY(d.hr_expires)}` : `before: ${dayY(d.hr_expires)}`);
export const renewButton = (attrs = '', { label = 'Renewed', prime = false } = {}) => `<button type="button" class="btn g-act${prime ? ' primary' : ''}" data-do="renewed" ${attrs}>${esc(label)}</button>`;

/** The new last day of a paper. `who` is { person_id }, { fleet_id, employee_id }
    or { staff_id }, sent as it is. */
export function renewedForm(host, { title, who, kind = null, done, cancel = null }) {
  const f = el('div', 'depform g-form g-grid'); host.append(f); if (title) f.append(el('p', 'g-formhead g-wide', esc(title)));
  const k = select(f, 'Which paper', [{ code: '', label: 'Choose' }, ...PAPERS.map(([code, label]) => ({ code, label }))], { key: 'kind', value: kind || '' });
  const to = input(f, 'New last day', { type: 'date', min: today(), key: 'expires' });
  const number = input(f, 'Number on it', { key: 'number', hint: 'Leave it empty if it did not change.' });
  const pic = proofField(f, { label: 'Picture of the new paper', door: 'person' }); whoField(f);
  const sync = () => { number.closest('.depfield').hidden = k.value === 'visa'; }; k.addEventListener('change', sync); sync();
  checkLine(f, { check: 'See what it will do', save: 'Save the paper', cancel,
    missing: () => [k.value ? null : 'Choose which paper it is.', to.value ? null : 'Type the new last day.', pic.has() ? null : 'Add a picture of the paper, or say why there is none.'].filter(Boolean),
    ask: async (m) => { const x = await pic.send(); return x.error ? { ok: false, error: x.error } : sendCost('/api/hr/paper', { ...m, ...who, kind: k.value, expires: to.value, number: k.value === 'visa' ? '' : number.value.trim(), ...x }); },
    show: (box, o) => box.append(heading('What saving this will do'), mustRead(esc(plainDays(o.sentence)), 'c-says'), heading('Checked for you'), checksList(o.checks || [])), done });
  return f;
}
export const takeBackForm = (host, { title, path, body, hint = 'The line stays on the list, with the reason.', done, cancel }) => {
  const r = reasonForm(host, { title, hint, save: 'Take it back', send: (x) => sendCost(path, { ...x, ...body }), done, cancel }); whoField(r.who); return r; };

/** The five papers of one person, with "Renewed" beside each. `lines` are the
    typed ones (GET /api/hr/papers?person=), which can be taken back. */
export function papersTable(documents, { who, name, lines = [], done }) {
  const rows = PAPERS.map(([kind, label]) => ({ kind, label, d: documents?.[kind] || null, line: lines.find((l) => l.kind === kind && l.counts && !l.undone_by) || null }));
  const t = tableFrom(rows, [
    { label: 'Paper', key: 'label' },
    { label: 'Last day', key: 'to', render: (r) => personPaper(r.d) },
    { label: 'Date from', key: 'from', render: (r) => (r.d?.expires ? `${esc(paperFrom(r.d))}${hrSays(r.d) ? `<div class="dim" data-fx="keep">${esc(hrSays(r.d))}</div>` : ''}` : '<span class="g-none">nobody has recorded one</span>') },
    { label: 'Action', render: (r) => { const out = [mayKeepPapers() ? renewButton(`data-kind="${r.kind}"`, { label: r.d?.expires ? 'Renewed' : 'Add the date' }) : '', r.line?.receipt_sha ? `<a class="btn g-act" href="/api/picture/person/${esc(r.line.receipt_sha)}" target="_blank" rel="noopener">Picture</a>` : '', mayKeepPapers() && r.line ? `<button type="button" class="btn g-act" data-do="back" data-id="${r.line.id}" data-kind="${r.kind}">Take back</button>` : ''].join(''); return out ? `<div class="g-acts">${out}</div>` : '<span class="g-none">HR records it</span>'; } },
  ], { cards: true, cardLead: 'label' });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const label = PAPER_NAME[b.dataset.kind];
    openUnder(t, b, (host, cancel) => (b.dataset.do === 'renewed' ? renewedForm(host, { title: `${label} of ${name}`, who, kind: b.dataset.kind, done, cancel })
      : takeBackForm(host, { title: `Take back the ${label} date of ${name}`, path: '/api/hr/paper', body: { undo: Number(b.dataset.id) }, hint: 'The date before it counts again.', done, cancel }))); });
  return t;
}

/* ── a note about a driver ─────────────────────────────────────────────── */
export const NOTE_KINDS = Object.freeze([['talk', 'A talk'], ['written_warning', 'Written warning'], ['final_warning', 'Final warning'], ['praise', 'Praise']]);
export const NOTE_CAUSES = Object.freeze([['unauthorized_trip', 'Unauthorized trip'], ['accident', 'Accident'], ['fine', 'Traffic fine'], ['complaint', 'Complaint']]);
/* An accident and a case of an unauthorized trip have a page of their own; a
   fine and a complaint are found by the number on their lists. */
const CAUSE_AT = { accident: (n) => href('accident', n), unauthorized_trip: (n) => href('to-review', n), fine: () => href('fine'), complaint: () => href('complaints') };
export function causeHtml(r) {
  if (!r.cause_type) return '<span class="g-none">nothing else</span>';
  const words = `${r.cause_label}${r.cause_ref ? ` ${r.cause_ref}` : ''}`; const own = ['accident', 'unauthorized_trip'].includes(r.cause_type);
  const view = { accident: 'accident', unauthorized_trip: 'to-review', fine: 'fine', complaint: 'complaints' }[r.cause_type];
  return r.cause_ref && canOpenView(view) && (!own || /^\d+$/.test(r.cause_ref)) ? `<a class="lnk" href="${esc(CAUSE_AT[r.cause_type](r.cause_ref))}">${esc(words)}</a>` : esc(words);
}

/** Write one note. `person` fixes the driver; `start` fills what a page that led
    here already knows ({ cause, ref }). */
export function noteForm(host, { title = null, person = null, start = {}, done, cancel = null }) {
  const f = el('div', 'depform g-form'); host.append(f); if (title) f.append(el('p', 'g-formhead', esc(title)));
  const p = person ? { value: String(person) } : personField(f, 'Driver', { key: 'person' }); if (!person) p.fill(start.person || null);
  const kind = choice(f, 'What it is', NOTE_KINDS.map(([code, label]) => ({ code, label })), { key: 'kind' });
  const g = el('div', 'g-grid'); f.append(g);
  const on = input(g, 'When it was', { type: 'date', max: today(), value: today(), key: 'on_day' });
  const cause = select(g, 'What it was about', [{ code: '', label: 'Nothing else in the app' }, ...NOTE_CAUSES.map(([code, label]) => ({ code, label }))], { key: 'cause', value: start.cause || '' });
  const ref = input(g, 'Its number', { key: 'ref', value: start.ref || '', hint: 'The number on its page, if you have it.' });
  const what = area(f, 'What happened, and what was said', { key: 'what' }); what.maxLength = 1500;
  const pic = proofField(f, { need: false, door: 'person' }); pic.why.closest('.depfield').remove();
  const sign = signField(f, 'The driver\u2019s signature, if they sign', 'sign', 'person'); whoField(f);
  const sync = () => { ref.closest('.depfield').hidden = !cause.value; }; cause.addEventListener('change', sync); sync();
  checkLine(f, { check: 'Check it', save: 'Save the note', cancel,
    missing: () => [p.value ? null : 'Choose the driver.', kind.value ? null : 'Say what it is: a talk, a warning or praise.', on.value ? null : 'Type the day.', what.value.trim().length >= 3 ? null : 'Say what happened, in a few words.'].filter(Boolean),
    ask: async (m) => { try { const x = await pic.send(); if (x.error) return { ok: false, error: x.error }; const signed = await sign.send();
      return await sendCost('/api/driver-notes', { ...m, person_id: Number(p.value), kind: kind.value, on_day: on.value, what: what.value.trim(), cause_type: cause.value || null, cause_ref: cause.value ? ref.value.trim() : null, receipt_sha: x.receipt_sha || null, signed_sha: signed }); } catch (e) { return { ok: false, error: e.message }; } },
    show: (box, o) => box.append(mustRead(esc(plainDays(o.sentence)), 'c-says'), heading('Checked for you'), checksList(o.checks || [])), done });
  return f;
}
const TONE = { final_warning: 'var(--sem-neg)', written_warning: 'var(--sem-neg)' };
const at = (sha) => `/api/driver-notes/picture/${encodeURIComponent(sha)}`;
/** Notes as a table; `named` adds the driver's name (the fleet's list). */
export function notesTable(rows, { named = true, done, sortId = 'driver-notes' }) {
  const t = tableFrom(rows, [
    { label: 'Date', key: 'on_day', render: (r) => esc(dayY(r.on_day)) },
    ...(named ? [{ label: 'Driver', key: 'name', render: (r) => entity('driver', r.ext_id || `p${r.person_id}`, r.name) }] : []),
    { label: 'What it was', key: 'label', render: (r) => (r.undone_by ? `<span class="g-none">${esc(r.label)}, taken back</span>` : TONE[r.kind] ? `<b style="color:${TONE[r.kind]}">${esc(r.label)}</b>` : esc(r.label)) },
    { label: 'What happened', key: 'what', render: (r) => `<span data-fx="keep">${esc(r.what)}</span>${r.undone_by ? `<div class="dim" data-fx="keep">Taken back by ${esc(whoName(r.undone_by))}: ${esc(r.undone_why)}</div>` : ''}` },
    { label: 'About', key: 'cause_label', render: causeHtml },
    { label: 'Written by', key: 'entered_by', render: (r) => esc(whoName(r.entered_by)) },
    { label: 'Paper and action', render: (r) => { const out = [r.receipt_sha ? `<a class="btn g-act" href="${esc(at(r.receipt_sha))}" target="_blank" rel="noopener">Paper</a>` : '', r.signed_sha ? `<a class="btn g-act" href="${esc(at(r.signed_sha))}" target="_blank" rel="noopener">Signature</a>` : '', mayNote() && !r.undone_by ? `<button type="button" class="btn g-act" data-do="back" data-id="${r.id}">Take back</button>` : ''].join(''); return out ? `<div class="g-acts">${out}</div>` : '<span class="g-none">no paper</span>'; } },
  ], { cards: true, cardLead: named ? 'name' : 'on_day', sortable: true, sortId });
  t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do="back"]'); if (!b) return; const r = rows.find((x) => String(x.id) === b.dataset.id);
    openUnder(t, b, (host, cancel) => takeBackForm(host, { title: `Take back: ${r.label.toLowerCase()} of ${r.name}, ${dayY(r.on_day)}`, path: '/api/driver-notes', body: { undo: r.id }, done, cancel })); });
  return t;
}

/** Two panels on a driver's own page: the papers and the notes. Each reads its
    own address, so one that fails leaves the other. A save draws these two again
    and says what was saved; `changed` lets the page follow with what it shows of
    the same papers higher up. */
export function personPanels(host, { person, name, read, changed = null }) {
  if (person == null) return;
  host.innerHTML = '';
  const redraw = (o) => { personPanels(host, { person, name, read, changed }); if (o?.sentence) { const n = note(plainDays(o.sentence), 'ok'); n.dataset.fx = 'keep'; host.prepend(n); n.scrollIntoView({ block: 'center' }); } changed?.(); };
  if (seesPapers()) {
    const P = panel('Papers', 'The last day of each. The later of HR\u2019s date and one typed here counts', 'driver-papers'); host.append(P.panel); P.body.append(note('Reading the papers.'));
    read(`/api/hr/papers?person=${encodeURIComponent(person)}`).then((d) => { if (!P.body.isConnected) return; P.body.innerHTML = '';
      P.body.append(papersTable(d.documents, { who: { person_id: Number(person) }, name, lines: d.rows, done: redraw }));
      if (!d.on_hr_list) P.body.append(mustRead(d.hr_export ? `This driver is not on HR\u2019s list of ${esc(dayY(d.hr_export))}, so only dates typed here are known.` : 'No HR list has been loaded, so only dates typed here are known.', 'cap'));
    }).catch((e) => { if (P.body.isConnected) { P.body.innerHTML = ''; P.body.append(note(`The papers could not be read: ${e.message}`, 'err')); } });
  }
  if (canOpenView('driver-notes')) {
    const N = panel('Warnings and notes', null, 'driver-notes'); host.append(N.panel); N.body.append(note('Reading the notes.'));
    read(`/api/driver-notes?person=${encodeURIComponent(person)}`).then((d) => { if (!N.body.isConnected) return; N.body.innerHTML = '';
      if (d.rows.length) N.body.append(notesTable(d.rows, { named: false, done: redraw, sortId: 'driver-notes-one' })); else N.body.append(mustRead('Nothing is written about this driver.', 'cap'));
      if (mayNote()) { const b = el('button', 'btn g-act', 'Write a note'); b.type = 'button'; const box = el('div'); b.onclick = () => { if (box.firstChild) { box.innerHTML = ''; return; } noteForm(box, { title: `A note about ${name}`, person, done: redraw, cancel: () => { box.innerHTML = ''; } }); box.querySelector('button')?.focus({ preventScroll: true }); }; const row = el('div', 'btnrow'); row.append(b); N.body.append(row, box); }
    }).catch((e) => { if (N.body.isConnected) { N.body.innerHTML = ''; N.body.append(note(`The notes could not be read: ${e.message}`, 'err')); } });
  }
}
export { cap1 };
