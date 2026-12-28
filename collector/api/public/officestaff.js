/* OFFICE STAFF — the people of the office: who, since when, their papers, their
   leave.
   ─────────────────────────────────────────────────────────────────────────
   RUN (docs/RUN-PLAN.md) P14, 2026-12-28; api/hr_routes.js. HR kept them in a
   sheet beside the app, and nothing here reminded anybody of their papers. Their
   papers and their leave use the same forms and the same rules as a driver's
   (people_ui.js, api/leave_book.js) and are kept apart from them: nobody here is
   counted as a driver anywhere.

   #office-staff is the list, #office-staff/<number> one person. No wage is asked
   for or shown. A change writes a new line with a reason and the line before
   stays. Leave says why somebody was away, so it waits behind the switch of the
   Leave page; the rest of the page does not. */
import { el, esc, panel, note, tableFrom, foldRows, glance, pageFoot, statement, fmt } from './ui.js';
import { href } from './data.js';
import { spanWords } from './cost_ui.js';
import { again, begin, lead, none } from './pay_ui.js';
import { area, checkLine, checksList, choice, countOf, dayY, input, mayKeepPapers, mustRead, openUnder, NOT_SHOWN, papersTable, PAPERS, personPaper, plainDays, renewButton, renewedForm, seesPapers, sendCost, takeBackForm, today, whoField, whoName } from './people_ui.js';

const named = (p) => PAPERS.map(([k, label]) => ({ k, label, d: p.documents?.[k] })).filter((x) => x.d?.expires);
const worst = (p) => named(p).sort((a, b) => a.d.days_left - b.d.days_left)[0] || null;
const dated = (n, sub) => (seesPapers() ? { value: fmt(n), sub } : { value: null, na: NOT_SHOWN });
const link = (p) => `<a class="lnk" href="${href('office-staff', p.id)}">${esc(p.name)}</a>`;
const leftWords = (p) => (!p.balance ? none('not known') : p.balance.missing ? `<span class="g-none">not known</span><div class="dim" data-fx="keep">missing: ${esc(p.balance.missing)}</div>` : `${fmt(p.balance.left, 1)}${p.balance.booked ? `<div class="dim" data-fx="keep">${esc(countOf(p.balance.booked, 'day'))} booked</div>` : ''}`);

export async function renderOfficeStaff(root, param = null) {
  const at = await begin(root, '/api/hr/staff', 'The office staff'); if (!at) return null; const { vHost, tilesHost, d } = at;
  const redraw = again(() => renderOfficeStaff(root, param), root);
  if (/^\d+$/.test(String(param || ''))) { const p = d.rows.find((x) => String(x.id) === String(param)); if (p) return one(root, at, d, p, redraw); root.append(mustRead(`That person is not on the list. <a class="lnk" href="${href('office-staff')}">Show everybody</a>`)); return null; }
  const here = d.rows.filter((p) => !p.left); const gone = d.rows.filter((p) => p.left);
  const papers = here.flatMap((p) => named(p).map((x) => x.d)); const late = papers.filter((x) => x.days_left < 0); const soon = papers.filter((x) => x.days_left >= 0 && x.days_left <= 45); const away = here.filter((p) => p.away);
  const bare = here.filter((p) => !named(p).length);
  lead(vHost, { claim: !here.length ? 'Nobody of the office is on the list yet.' : `${countOf(here.length, 'person', 'people')} ${here.length === 1 ? 'works' : 'work'} in the office. ${!seesPapers() ? `The dates of their papers are ${NOT_SHOWN}.` : late.length ? `${countOf(late.length, 'paper')} ${late.length === 1 ? 'is' : 'are'} past the last day.` : papers.length ? 'No paper is past its last day.' : 'No date of a paper is recorded yet.'}`,
    sub: 'They are in no count of drivers, and no wage is kept here.' });
  glance(tilesHost, [
    { key: 'os-late', label: 'Papers past the last day', ...dated(late.length, late.length ? 'renew them first' : 'none we know of') },
    { key: 'os-soon', label: 'Runs out in 45 days', ...dated(soon.length, soon.length ? 'start the renewal' : 'none') },
    { key: 'os-bare', label: 'No paper recorded', ...dated(bare.length, `of ${countOf(here.length, 'person', 'people')}`) },
    { key: 'os-away', label: 'Away today', value: d.leave.shown ? fmt(away.length) : null, na: d.leave.shown ? null : 'not shown yet', sub: d.leave.shown ? (away.length ? away.slice(0, 2).map((p) => `${p.name}, until ${dayY(p.away.to)}`).join('; ') : 'nobody on record') : null }]);
  const l = panel('Who works in the office', null, 'staff-list'); root.append(l.panel);
  if (!here.length) l.body.append(note(mayKeepPapers() ? 'Add the first one below.' : 'HR adds them.'));
  else {
    const t = tableFrom(here, [
      { label: 'Name', key: 'name', render: (p) => `${link(p)}<div class="dim" data-fx="keep">${esc(p.job)}</div>` },
      { label: 'Joined', key: 'joined', render: (p) => esc(dayY(p.joined)) }, { label: 'Phone', key: 'phone', render: (p) => (p.phone ? `<span class="plate">${esc(p.phone)}</span>` : none('none recorded')) },
      { label: 'Next paper', key: 'paper', sortValue: (p) => worst(p)?.d.days_left ?? 1e9, render: (p) => { const w = worst(p); return w ? `${esc(w.label)}<div data-fx="keep">${personPaper(w.d)}</div>` : none(seesPapers() ? 'none recorded' : NOT_SHOWN); } },
      ...(d.leave.shown ? [{ label: 'Away', key: 'away', render: (p) => (p.away ? `<b>until ${esc(dayY(p.away.to))}</b>` : none('at work')) }, { label: 'Leave left', key: 'left_days', sortValue: (p) => p.balance?.left ?? -1, render: leftWords }] : []),
      ...(mayKeepPapers() ? [{ label: 'Action', render: (p) => `<div class="g-acts">${renewButton(`data-id="${p.id}"`)}<a class="btn g-act" href="${href('office-staff', p.id)}">Open</a></div>` }] : []),
    ], { cards: true, cardLead: 'name', sortable: true, sortId: 'staff' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do="renewed"]'); if (!b) return; const p = here.find((x) => String(x.id) === b.dataset.id); openUnder(t, b, (host, cancel) => renewedForm(host, { title: `A renewed paper of ${p.name}`, who: { staff_id: p.id }, done: redraw, cancel })); });
    foldRows(l.body, t, { shown: 20, total: here.length, noun: 'person', key: 'staff-list' });
  }
  if (!d.leave.shown) root.append(mustRead(esc(`${d.leave.why} ${d.leave.opens_when}`), 'depnote'));
  if (mayKeepPapers()) { const a = panel('Add somebody of the office', null, 'staff-new'); root.append(a.panel); staffForm(a.body, { done: redraw }); }
  if (gone.length) { const g = panel('Who left', null, 'staff-gone'); root.append(g.panel); g.body.append(tableFrom(gone, [{ label: 'Name', key: 'name', render: (p) => `${link(p)}<div class="dim" data-fx="keep">${esc(p.job)}</div>` }, { label: 'Joined', key: 'joined', render: (p) => esc(dayY(p.joined)) }, { label: 'Last day', key: 'last_day', render: (p) => esc(dayY(p.last_day)) }], { cards: true, cardLead: 'name' })); }
  pageFoot({ basis: 'Every line was typed by a person here. No platform and no HR list gives it.', colophon: [dayY(d.today), countOf(here.length, 'person', 'people'), 'Dubai time'] }, root);
  return null;
}

/* Adds somebody, or writes a new line about one who is on the list. */
function staffForm(host, { p = null, done, cancel = null }) {
  const f = el('div', 'depform g-form g-grid'); host.append(f);
  const name = input(f, 'Name', { key: 'name', value: p?.name || '' }); const job = input(f, 'Job', { key: 'job', value: p?.job || '', placeholder: 'Accountant, cleaner' });
  const joined = input(f, 'Joined on', { type: 'date', key: 'joined', value: p?.joined || '' }); const last = input(f, 'Last day', { type: 'date', key: 'last_day', value: p?.last_day || '', hint: 'Only when somebody leaves.' });
  const phone = input(f, 'Phone', { mode: 'tel', key: 'phone', value: p?.phone || '' });
  const left = input(f, 'Days of leave left', { mode: 'decimal', key: 'leave_left', value: p?.leave_left ?? '', hint: 'For somebody who worked here before the app counted leave.' }); const on = input(f, 'Counted on', { type: 'date', max: today(), key: 'leave_left_on', value: p?.leave_left_on || '' });
  const why = p ? input(f, 'What changed, and why', { key: 'why', wide: true }) : null; whoField(f);
  checkLine(f, { check: 'Check it', save: p ? 'Save the change' : 'Add them', cancel, asks: { allow_same: ['Yes, another person', { allow_same: true }] },
    missing: () => [name.value.trim() ? null : 'Type the name.', job.value.trim() ? null : 'Type the job.', joined.value ? null : 'Type the day they joined.', left.value.trim() && !on.value ? 'Type the day the leave was counted.' : null, p && why.value.trim().length < 3 ? 'Say what changed and why.' : null].filter(Boolean),
    ask: (m) => sendCost('/api/hr/staff', { ...m, ...(p ? { id: p.id, why: why.value.trim() } : {}), name: name.value.trim(), job: job.value.trim(), joined: joined.value, last_day: last.value || null, phone: phone.value.trim(), leave_left: left.value.trim(), leave_left_on: left.value.trim() ? on.value : null }),
    show: (box, o) => box.append(mustRead(esc(plainDays(o.sentence)), 'c-says'), checksList(o.checks || [])), done });
}

/* ── one person ─────────────────────────────────────────────────────────── */
function one(root, { vHost, tilesHost }, d, p, redraw) {
  const w = worst(p); const may = mayKeepPapers();
  lead(vHost, { claim: p.left ? `${p.name} left on ${dayY(p.last_day)}.` : `${p.name}, ${p.job}, works here since ${dayY(p.joined)}.`, sub: w || !seesPapers() ? null : 'No date of a paper is recorded yet.' });
  glance(tilesHost, [
    { key: 'os1-paper', label: 'Next paper to run out', value: w ? dayY(w.d.expires) : null, na: w ? null : seesPapers() ? 'none is recorded' : NOT_SHOWN, sub: w ? `${w.label}${w.d.days_left < 0 ? ', past its last day' : ''}` : null },
    { key: 'os1-left', label: 'Days of leave left', value: d.leave.shown && p.balance && !p.balance.missing ? fmt(p.balance.left, 1) : null, na: !d.leave.shown ? 'not shown yet' : p.left ? 'they left' : p.balance?.missing ? `missing: ${p.balance.missing}` : null, sub: p.balance?.booked ? `${countOf(p.balance.booked, 'day')} booked` : null },
    { key: 'os1-away', label: 'Away', value: d.leave.shown ? (p.away ? spanWords(p.away.from, p.away.to) : 'At work today') : null, na: d.leave.shown ? null : 'not shown yet' }]);
  root.append(mustRead(`<a class="lnk" href="${href('office-staff')}">Show everybody</a>`));
  const a = panel('Who it is', null, 'staff-one'); root.append(a.panel);
  a.body.append(statement([{ label: 'Job', value: p.job }, { label: 'Joined on', value: dayY(p.joined) }, { label: 'Last day', ...(p.last_day ? { value: dayY(p.last_day) } : { na: 'they work here' }) }, { label: 'Phone', ...(p.phone ? { value: p.phone } : { na: 'none recorded' }) },
    ...(p.changes.length > 1 ? [{ label: 'Last change', value: dayY(p.entered_on), note: `By ${whoName(p.entered_by)}: ${p.why || 'added'}` }] : [])]));
  if (may) { const row = el('div', 'btnrow'); const b = el('button', 'btn g-act', 'Change this'); b.type = 'button'; const box = el('div'); b.onclick = () => { if (box.firstChild) { box.innerHTML = ''; return; } staffForm(box, { p, done: redraw, cancel: () => { box.innerHTML = ''; } }); }; row.append(b); a.body.append(row, box); }
  if (p.changes.length > 1) { const h = panel('What was on record before', null, 'staff-before'); root.append(h.panel); h.body.append(tableFrom(p.changes.slice(1), [{ label: 'Name', key: 'name' }, { label: 'Job', key: 'job' }, { label: 'Joined', key: 'joined', render: (x) => esc(dayY(x.joined)) }, { label: 'Written', key: 'entered_on', render: (x) => `${esc(dayY(x.entered_on))} by ${esc(whoName(x.entered_by))}` }], { cards: true, cardLead: 'job' })); }
  const q = panel('Papers', 'The last day of each', 'staff-papers'); root.append(q.panel); if (!seesPapers()) q.body.append(mustRead(`The dates of papers are ${NOT_SHOWN}.`, 'cap')); else q.body.append(papersTable(p.documents, { who: { staff_id: p.id }, name: p.name, lines: Object.entries(p.documents).filter(([, x]) => x.typed).map(([kind, x]) => ({ kind, id: x.typed.id, counts: true, undone_by: null, receipt_sha: p.pictures?.[kind] || null })), done: redraw }));
  leave(root, d, p, may && !p.left, redraw);
  pageFoot({ basis: 'Typed by a person here. No wage is kept.', colophon: [dayY(d.today), 'Dubai time'] }, root);
  return { title: p.name };
}
function leave(root, d, p, may, redraw) {
  const l = panel('Leave and absence', null, 'staff-leave'); root.append(l.panel);
  if (!d.leave.shown) { l.body.append(mustRead(esc(`${d.leave.why} ${d.leave.opens_when}`), 'depnote')); return; }
  if (!p.lines.length) l.body.append(note('No day away is recorded.'));
  else {
    const t = tableFrom(p.lines, [{ label: 'Days', key: 'from_day', render: (r) => `${esc(spanWords(r.from_day, r.to_day))}<div class="dim" data-fx="keep">${esc(countOf(r.days, 'day'))}</div>` }, { label: 'What', key: 'label' }, { label: 'Note', key: 'note', render: (r) => (r.note ? esc(r.note) : none('none')) },
      { label: 'Recorded by', key: 'entered_by', render: (r) => `${esc(whoName(r.entered_by))}<div class="dim" data-fx="keep">${esc(r.undone_by ? `undone by ${whoName(r.undone_by)}: ${r.undone_why}` : dayY(r.entered_on))}</div>` },
      ...(may ? [{ label: 'Action', render: (r) => (r.undone_by ? none('undone') : `<button type="button" class="btn g-act" data-do="undo" data-id="${r.id}">Undo</button>`) }] : [])], { cards: true, cardLead: 'from_day' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = p.lines.find((x) => String(x.id) === b.dataset.id); openUnder(t, b, (host, cancel) => takeBackForm(host, { title: `Undo ${r.label.toLowerCase()}, ${spanWords(r.from_day, r.to_day)}`, path: '/api/hr/staff/leave', body: { undo: r.id }, done: redraw, cancel })); });
    l.body.append(t);
  }
  if (!may) return;
  l.body.append(mustRead(`Leave that is agreed, a sick day and an absence are recorded here. Leave that somebody still has to agree is asked for on <a class="lnk" href="${href('leave', 'requests', null, { staff: p.id })}">Leave, Requests</a>.`, 'cap'));
  const f = el('div', 'depform g-form'); l.body.append(f); const kind = choice(f, 'What it is', d.kinds, { key: 'kind' }); const g = el('div', 'g-grid'); f.append(g);
  const a = input(g, 'First day away', { type: 'date', value: today(), key: 'from' }); const b = input(g, 'Last day away', { type: 'date', value: today(), key: 'to' }); const n = area(f, 'Note, if there is one', { key: 'note' }); n.maxLength = 300; whoField(f);
  checkLine(f, { check: 'Check it', save: 'Save it', missing: () => [kind.value ? null : 'Say what it is.', a.value && b.value ? (b.value < a.value ? 'The last day is before the first.' : null) : 'Choose both days.'].filter(Boolean),
    ask: (m) => sendCost('/api/hr/staff/leave', { ...m, staff_id: p.id, kind: kind.value, from_day: a.value, to_day: b.value, note: n.value.trim() || null }), show: (box, o) => box.append(mustRead(esc(plainDays(o.sentence)), 'c-says'), checksList(o.checks || [])), done: redraw });
}
