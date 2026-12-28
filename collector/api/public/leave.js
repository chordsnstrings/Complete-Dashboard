/* DRIVERS › LEAVE — a dated record of who is away, and why.
   ─────────────────────────────────────────────────────────────────────────
   docs/COMPANY-SYSTEM-PLAN.md 5.6 step 1 and decision "leave"; Stage 5. One
   line a driver and span of days. It does two things to pay: the estimate of the
   month counts no work on these days (src/pay/project.js), and a day of paid
   leave on a share, or without pay on a salary, is priced by a rule on Pay
   rules. Until the owner answers that rule the driver waits in the pay run.

   THREE TABS. Who is away; the days each driver has earned, taken and left,
   which is the same record counted and never a second one (Stage 10); and the
   leave somebody asked for (RUN P12, 2026-12-28). It used to be typed here once
   it was agreed somewhere else, so nothing said who had agreed, or how many were
   away already. Now the office asks for a driver, or he does on
   his own page, and a second person answers: Management or the Owner. Until
   then it is a wish. Pay, the days left and the list of who is away read none
   of it. Leave that IS agreed, a sick day and an absence are typed at once on
   the first tab, as before.
   Nothing is edited: a wrong line is undone with a reason and stays, crossed
   out in words. It names people, so it waits for the same switch as pay. */
import { el, esc, panel, note, tableFrom, statement, glance, tabBar, pageFoot, countOf, dayStr, entity, fmt } from './ui.js';
import { href } from './data.js';
import { canDo } from './access.js';
import { whoField, input, choice, select, today } from './garage_ui.js';
import { sendCost, checkLine, reasonForm, personField, whoName, checksList, spanWords, mustRead, plainDays, asked } from './cost_ui.js';
import { openUnder } from './recordcost.js';
import { mayAnswerLeave, takeBackForm } from './people_ui.js';
import { again, askedMonth, begin, closedPage, lead, monthPick, none } from './pay_ui.js';

const mayLeave = () => canDo('drivers.categorise');
/* The months to look at: six back and three ahead, because leave is planned. */
const around = (now) => { const [y, m] = now.split('-').map(Number); const N = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return Array.from({ length: 10 }, (_, i) => { const d = new Date(`${y}-${String(m).padStart(2, '0')}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 3 - i); return { month: d.toISOString().slice(0, 10), name: `${N[d.getUTCMonth()]} ${d.getUTCFullYear()}` }; }); };

const TABS = [['away', 'Who is away'], ['requests', 'Requests'], ['days', 'Days earned and left']];
const tabsOf = (tab) => tabBar(TABS.map(([id, label]) => ({ id, label })), tab, (id) => href('leave', id === 'away' ? null : id));
export async function renderLeave(root, param = null) {
  if (param === 'days') { await renderDays(root); return; } if (param === 'requests') { await renderRequests(root); return; }
  const m = askedMonth(); const at = await begin(root, `/api/pay/leave${m ? `?month=${m}` : ''}`, 'The leave list'); if (!at) return;
  const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'Leave', shows: ['Who is away today, who goes next, and every day away of a month', 'The form to record leave or absence', 'What each line does to the month-end range of his pay'] }); return; }
  root.append(tabsOf('away'));
  const redraw = again(() => renderLeave(root), root); const live = d.rows.filter((r) => !r.undone_by);
  const now = live.filter((r) => r.from_day <= d.today && r.to_day >= d.today); const soon = live.filter((r) => r.from_day > d.today).sort((a, b) => a.from_day.localeCompare(b.from_day));
  lead(vHost, { claim: d.month === `${d.today.slice(0, 7)}-01` ? (d.away_today ? `${countOf(d.away_today, 'driver')} ${d.away_today === 1 ? 'is' : 'are'} away today.` : 'No driver is recorded as away today.') : live.length ? `${countOf(d.people, 'driver')} ${d.people === 1 ? 'has' : 'have'} days away in ${d.month_name}.` : `No leave is recorded for ${d.month_name}.`,
    sub: 'Only what somebody recorded here. A driver who simply did not drive is not on this list.' });
  glance(tilesHost, [
    { key: 'lv-now', label: 'Away today', value: d.away_today, sub: now.length ? now.slice(0, 2).map((r) => `${r.name}, until ${dayStr(r.to_day)}`).join('; ') : 'nobody on record' },
    { key: 'lv-next', label: 'Next to go', value: soon[0] ? dayStr(soon[0].from_day) : null, na: soon[0] ? null : 'nobody is recorded ahead', sub: soon[0]?.name || null },
    { key: 'lv-month', label: `Days away in ${d.month_name}`, value: live.reduce((a, r) => a + daysIn(r, d), 0), sub: countOf(d.people, 'driver') },
  ]);
  if (d.waiting) root.append(mustRead(`${countOf(d.waiting, 'request')} for leave ${d.waiting === 1 ? 'waits' : 'wait'} for an answer. <a class="lnk" href="${href('leave', 'requests')}">Open ${d.waiting === 1 ? 'it' : 'them'}</a>`, 'depnote'));
  const p = panel('Record leave or absence', 'Leave that is agreed, a sick day, an absence', 'leave-form'); root.append(p.panel);
  if (!mayLeave()) p.body.append(note('You can read the list. Recording leave needs another permission.'));
  else {
    const f = el('div', 'depform g-form'); p.body.append(f); const who = personField(f, 'Driver', { key: 'person' }); who.fill(); const kind = choice(f, 'What it is', d.kinds, { key: 'kind' });
    const g = el('div', 'g-grid'); f.append(g); const a = input(g, 'First day away', { type: 'date', value: today(), key: 'from' }); const b = input(g, 'Last day away', { type: 'date', value: today(), key: 'to' }); const n = input(f, 'Note, if there is one', { key: 'note', hint: 'Not the illness itself. Where the paper is kept is enough.' }); whoField(f);
    checkLine(f, { check: 'See what it will do', save: 'Save it', missing: () => [who.value ? null : 'Choose the driver.', kind.value ? null : 'Say what it is.', a.value && b.value ? (b.value < a.value ? 'The last day is before the first.' : null) : 'Choose both days.'].filter(Boolean),
      ask: (x) => sendCost('/api/pay/leave', { ...x, person_id: Number(who.value), kind: kind.value, from_day: a.value, to_day: b.value, note: n.value.trim() || null }), show: (box, o) => box.append(note(plainDays(o.sentence)), checksList(o.checks)), done: redraw });
  }
  monthPick(root, { ...d, months: around(d.today) }, 'leave');
  const l = panel(`Leave and absence in ${d.month_name}`, null, 'leave-list'); root.append(l.panel);
  if (!d.rows.length) l.body.append(note('Nothing is recorded for this month.'));
  else {
    const t = tableFrom(d.rows, [
      { label: 'Driver', key: 'name', render: (r) => entity('driver', r.ext_id, r.name) }, { label: 'What', key: 'label', render: (r) => esc(r.label) }, { label: 'Days', key: 'from_day', render: (r) => `${esc(spanWords(r.from_day, r.to_day))}<div class="dim" data-fx="keep">${esc(countOf(r.days, 'day'))}</div>` },
      { label: 'Note', key: 'note', render: (r) => (r.note ? esc(r.note) : none('none')) }, { label: 'Recorded by', key: 'entered_by', render: (r) => `${esc(whoName(r.entered_by))}<div class="dim" data-fx="keep">${esc(r.undone_by ? `undone by ${whoName(r.undone_by)}: ${r.undone_why}` : dayStr(r.entered_on))}</div>` },
      { label: 'Action', render: (r) => (r.undone_by ? none('undone') : mayLeave() ? `<div class="g-acts"><button type="button" class="btn g-act" data-do="undo" data-id="${r.id}">Undo</button></div>` : none('nothing to do')) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'leave' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = d.rows.find((x) => String(x.id) === b.dataset.id);
      openUnder(t, b, (host, cancel) => whoField(reasonForm(host, { title: `Undo ${r.label.toLowerCase()} of ${r.name}, ${spanWords(r.from_day, r.to_day)}`, hint: 'The line stays on the list as undone. The estimate counts these days as working days again.', save: 'Undo it', send: (x) => sendCost('/api/pay/leave', { ...x, undo: r.id }), done: redraw, cancel }).who)); });
    l.body.append(t);
  }
  root.append(mustRead(`His expected pay for the month counts no work on these days. Two rules on <a class="lnk" href="${href('pay-rules')}">Pay rules</a> decide the money: what a day of paid leave pays a driver on a share, and what a day without pay takes off a salary. Until they are decided, a driver with such a day cannot be paid in the pay run.`, 'depnote'));
  pageFoot({ basis: 'Typed by a person. The platforms do not tell us who is on leave.', colophon: [d.month_name, countOf(d.rows.length, 'line'), 'Dubai time'] }, root);
}
/* The days of a line that fall in the month shown. */
const daysIn = (r, d) => { const a = r.from_day > d.from ? r.from_day : d.from; const b = r.to_day < d.to ? r.to_day : d.to; return b < a ? 0 : Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1; };

/* ── leave that is asked for ────────────────────────────────────────────── */
const STATE = { waiting: 'waits for an answer', approved: 'approved', refused: 'refused', taken_back: 'taken back', undone: 'undone later' };
const forWhom = (r) => (r.staff_id != null ? `<a class="lnk" href="${href('office-staff', r.staff_id)}">${esc(r.name)}</a><div class="dim" data-fx="keep">office staff</div>` : entity('driver', r.ext_id, r.name));
const askedBy = (r) => `${r.asked_from === 'driver' ? 'The driver' : esc(whoName(r.asked_by))}<div class="dim" data-fx="keep">${r.asked_from === 'driver' ? 'on their own page, ' : ''}${esc(dayStr(r.asked_on))}</div>`;
async function renderRequests(root) {
  const at = await begin(root, '/api/pay/leave/requests', 'The requests for leave'); if (!at) return; const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'Requests for leave', steps: false, shows: ['Leave a driver or the office asked for, with the days left and who else is away', 'Approve and Refuse, for a second person', 'Every answer, with who gave it and why'] }); return; }
  root.append(tabsOf('requests')); const redraw = again(() => renderRequests(root), root); const wait = d.rows.filter((r) => r.state === 'waiting'); const done = d.rows.filter((r) => r.state !== 'waiting'); const past = wait.filter((r) => r.from_day <= d.today);
  lead(vHost, { claim: wait.length ? `${countOf(wait.length, 'request')} ${wait.length === 1 ? 'waits' : 'wait'} for an answer${past.length ? `, and the first day of ${past.length === 1 ? 'one' : fmt(past.length)} has passed` : ''}.` : 'No request for leave waits for an answer.', sub: 'Until it is approved nobody is counted as away, and no pay changes.' });
  glance(tilesHost, [
    { key: 'lr-wait', label: 'Waiting', value: wait.length, sub: wait.length ? `the first is for ${dayStr(wait[0].from_day)}` : 'nothing to answer' },
    { key: 'lr-most', label: 'Away at once, before a warning', value: d.limit.most, sub: d.limit.set_by ? `drivers, set by ${whoName(d.limit.set_by)}` : 'drivers, a starting value nobody confirmed' },
  ]);
  const L = panel('Waiting for an answer', mayAnswerLeave() ? 'The nearest first day on top' : 'Management or the Owner answers. The nearest first day on top', 'leave-waiting'); root.append(L.panel);
  if (!wait.length) L.body.append(note('Nothing waits.', 'ok'));
  else {
    const acts = (r) => [mayAnswerLeave() ? `<button type="button" class="btn g-act primary" data-do="approve" data-id="${r.id}">Approve</button><button type="button" class="btn g-act" data-do="refuse" data-id="${r.id}">Refuse</button>` : '', mayLeave() || mayAnswerLeave() ? `<button type="button" class="btn g-act" data-do="back" data-id="${r.id}">Take back</button>` : ''].join('');
    const t = tableFrom(wait, [
      { label: 'Who', key: 'name', render: forWhom }, { label: 'What', key: 'label', render: (r) => `${esc(r.label)}${r.note ? `<div class="dim" data-fx="keep">${esc(r.note)}</div>` : ''}` },
      { label: 'Days', key: 'from_day', render: (r) => `${r.from_day <= d.today ? '<b>' : ''}${esc(spanWords(r.from_day, r.to_day))}${r.from_day <= d.today ? '</b>' : ''}<div class="dim" data-fx="keep">${esc(countOf(r.days, 'day'))}</div>` }, { label: 'Asked by', key: 'asked_on', render: askedBy },
      { label: 'Action', render: (r) => `<div class="g-acts">${acts(r) || none('Management answers')}</div>` }], { cards: true, cardLead: 'name' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = wait.find((x) => String(x.id) === b.dataset.id); const about = `${r.label.toLowerCase()} of ${r.name}, ${spanWords(r.from_day, r.to_day)}`;
      openUnder(t, b, (host, cancel) => { if (b.dataset.do === 'approve') answerForm(host, { r, about, done: redraw, cancel });
        else if (b.dataset.do === 'refuse') whoField(reasonForm(host, { title: `Refuse: ${about}`, label: 'Why. The person who asked reads it', save: 'Refuse it', send: (x) => sendCost('/api/pay/leave/answer', { ...x, id: r.id, answer: 'refuse' }), done: redraw, cancel }).who);
        else takeBackForm(host, { title: `Take back: ${about}`, path: '/api/pay/leave/take-back', body: { id: r.id }, done: redraw, cancel }); }); });
    L.body.append(t);
  }
  if (mayLeave()) askForm(root, d, redraw);
  const H = panel('Answered', done.length ? 'The newest first' : null, 'leave-answered'); root.append(H.panel);
  if (!done.length) H.body.append(note('No request has been answered yet.'));
  else {
    const canUndo = (r) => r.state === 'approved' && (mayLeave() || mayAnswerLeave());
    const t = tableFrom(done, [{ label: 'Who', key: 'name', render: forWhom }, { label: 'What', key: 'label' }, { label: 'Days', key: 'from_day', render: (r) => `${esc(spanWords(r.from_day, r.to_day))}<div class="dim" data-fx="keep">${esc(countOf(r.days, 'day'))}</div>` }, { label: 'Asked by', key: 'asked_on', render: askedBy },
      { label: 'Answer', key: 'state', render: (r) => `<b>${esc(STATE[r.state])}</b><div class="dim" data-fx="keep">${esc(r.state === 'taken_back' ? `by ${whoName(r.taken_by)} on ${dayStr(r.taken_on)}: ${r.taken_why}` : r.state === 'undone' ? `by ${whoName(r.undone_by)}: ${r.undone_why}` : `by ${whoName(r.answered_by)} on ${dayStr(r.answered_on)}${r.answer_why ? `: ${r.answer_why}` : ''}`)}</div>` },
      { label: 'Action', render: (r) => (canUndo(r) ? `<button type="button" class="btn g-act" data-do="back" data-id="${r.id}">Take back</button>` : none('nothing to do')) }], { cards: true, cardLead: 'name', sortable: true, sortId: 'leave-answered' });
    t.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-do]'); if (!b) return; const r = done.find((x) => String(x.id) === b.dataset.id);
      openUnder(t, b, (host, cancel) => takeBackForm(host, { title: `Take back: ${r.label.toLowerCase()} of ${r.name}, ${spanWords(r.from_day, r.to_day)}`, path: '/api/pay/leave/take-back', body: { id: r.id }, hint: 'The days count as working days again.', done: redraw, cancel })); });
    H.body.append(t);
  }
  if (mayAnswerLeave()) limitForm(root, d, redraw);
  pageFoot({ basis: 'Asked for by a driver on their own page, or typed by the office. Whoever asked cannot approve it.', colophon: [dayStr(d.today), countOf(d.rows.length, 'request'), 'Dubai time'] }, root);
}
function answerForm(host, { r, about, done, cancel }) {
  const f = el('div', 'depform g-form'); host.append(f); f.append(el('p', 'g-formhead', esc(`Approve: ${about}`))); const why = input(f, 'A word to the person who asked, if you want', { key: 'why' }); whoField(f);
  const go = checkLine(f, { check: 'Check it', save: 'Approve it', cancel, ask: (x) => sendCost('/api/pay/leave/answer', { ...x, id: r.id, answer: 'approve', why: why.value.trim() || null }), show: (box, o) => box.append(mustRead(esc(plainDays(o.sentence)), 'c-says'), checksList(o.checks)), done });
  return go;
}
function askForm(root, d, redraw) {
  const A = asked(); const p = panel('Ask for leave', 'For a driver or somebody of the office. A second person answers', 'leave-ask'); root.append(p.panel); const f = el('div', 'depform g-form'); p.body.append(f);
  const whose = choice(f, 'For whom', [{ code: 'driver', label: 'A driver' }, { code: 'staff', label: 'Office staff' }], { key: 'whose', value: A.get('staff') ? 'staff' : 'driver', onPick: () => sync() });
  const who = personField(f, 'Driver', { key: 'person' }); who.fill(A.get('person')); const staff = select(f, 'Office person', [{ code: '', label: d.staff.length ? 'Choose a person' : 'Nobody is on Office staff yet' }, ...d.staff.map((s) => ({ code: s.id, label: s.name }))], { key: 'staff', value: A.get('staff') || '' });
  const kind = choice(f, 'What it is', d.kinds, { key: 'kind' }); const g = el('div', 'g-grid'); f.append(g); const a = input(g, 'First day away', { type: 'date', key: 'from' }); const b = input(g, 'Last day away', { type: 'date', key: 'to' });
  const n = input(f, 'Note, if there is one', { key: 'note' }); whoField(f); function sync() { who.closest('.depfield').hidden = whose.value !== 'driver'; staff.closest('.depfield').hidden = whose.value !== 'staff'; } sync();
  const chosen = () => (whose.value === 'staff' ? staff.value : who.value);
  checkLine(f, { check: 'Check it', save: 'Send it for an answer', missing: () => [chosen() ? null : 'Choose who it is for.', kind.value ? null : 'Say what it is.', a.value && b.value ? (b.value < a.value ? 'The last day is before the first.' : null) : 'Choose both days.'].filter(Boolean),
    ask: (x) => sendCost('/api/pay/leave/request', { ...x, ...(whose.value === 'staff' ? { staff_id: Number(staff.value) } : { person_id: Number(who.value) }), kind: kind.value, from_day: a.value, to_day: b.value, note: n.value.trim() || null }), show: (box, o) => box.append(mustRead(esc(plainDays(o.sentence)), 'c-says'), checksList(o.checks)), done: redraw });
}
function limitForm(root, d, redraw) {
  const p = panel('How many drivers may be away on one day', d.limit.set_by ? `Set by ${whoName(d.limit.set_by)} on ${dayStr(d.limit.set_on)}` : 'A starting value nobody has confirmed yet', 'leave-limit'); root.append(p.panel);
  p.body.append(mustRead('Above this number the page warns whoever asks and whoever answers. It never stops anybody.', 'cap')); const f = el('div', 'depform g-form g-grid'); p.body.append(f);
  const most = input(f, 'Drivers', { mode: 'numeric', key: 'most', value: d.limit.most }); const why = input(f, 'Why this number', { key: 'why' }); whoField(f);
  checkLine(f, { check: 'Check it', save: 'Set it', missing: () => [/^\d+$/.test(most.value.trim()) ? null : 'Type a number.', why.value.trim().length >= 3 ? null : 'Say why this number.'].filter(Boolean), ask: (x) => sendCost('/api/pay/leave/limit', { ...x, most: most.value.trim(), why: why.value.trim() }), show: (box, o) => box.append(mustRead(esc(o.sentence), 'c-says')), done: redraw });
}

/* ── the days each driver has earned, taken and left ────────────────────── */
const d1 = (v) => fmt(v, 1);
async function renderDays(root) {
  const at = await begin(root, '/api/pay/leave/days', 'The leave days'); if (!at) return; const { vHost, tilesHost, d } = at;
  if (d.shown === false) { await closedPage(root, at, d, { title: 'Days earned and left', shows: ['The days of leave each driver has earned since he joined, taken, booked and left', 'Who has too little on file to be counted, and what is missing', 'The rule of the law it is counted by, with where it was read'] }); return; }
  root.append(tabsOf('days')); const t = d.totals; const R = d.rules; const lack = d.rows.filter((r) => r.missing.length); const over = d.rows.filter((r) => r.over_carry).length;
  lead(vHost, { claim: !t.people ? 'No driver is on the company\u2019s plans yet.' : t.known ? `${countOf(t.known, 'driver')} ${t.known === 1 ? 'has' : 'have'} ${d1(t.left)} days of leave left between them.` : `Nobody\u2019s leave can be counted yet: something is missing for all ${countOf(t.people, 'driver')}.`,
    sub: lack.length ? `${countOf(lack.length, 'driver')} ${lack.length === 1 ? 'is' : 'are'} not in that number. Each is named below with what is missing.` : null });
  glance(tilesHost, [
    { key: 'ld-left', label: 'Days left', value: t.known ? d1(t.left) : null, na: t.known ? null : 'nobody can be counted yet', sub: countOf(t.known, 'driver') },
    { key: 'ld-took', label: 'Days taken', value: t.known ? t.taken : null, na: t.known ? null : 'nobody can be counted yet', sub: `since ${dayStr(d.record_from)}, or since he joined` },
    { key: 'ld-none', label: 'Days without pay', value: t.known ? t.unpaid : null, na: t.known ? null : 'nobody can be counted yet', sub: 'they earn no leave' },
    { key: 'ld-miss', label: 'Drivers not counted', value: lack.length, sub: lack.length ? 'something is not on file' : t.people ? 'everybody is counted' : 'there is nobody to count', href: href('contracts') },
  ]);
  const p = panel('Each driver', `Days earned from the day he joined to today, ${dayStr(d.today)}.`, 'leave-days'); root.append(p.panel);
  const miss = () => none('missing');
  if (!d.rows.length) p.body.append(note('A driver comes on this list when HR sets his category.'));
  else p.body.append(tableFrom(d.rows, [
    { label: 'Driver', key: 'name', render: (r) => `${entity('driver', r.ext_id, r.name)}<div class="dim" data-fx="keep">${esc(r.joined ? `joined ${dayStr(r.joined)}` : '')}</div>${r.missing_words ? `<div class="dim" data-fx="keep">missing: ${esc(r.missing_words)}</div>` : ''}` },
    { label: 'Left today', key: 'left', num: true, render: (r) => (r.left == null ? miss(r) : `<b>${d1(r.left)}</b>${r.first_on ? `<div class="dim" data-fx="keep">earns from ${esc(dayStr(r.first_on))}</div>` : r.over_carry ? '<div class="dim" data-fx="keep">more than may be carried over</div>' : ''}`) },
    { label: 'Had left before', key: 'opening', num: true, sortValue: (r) => r.opening?.days ?? -1, render: (r) => (r.opening ? `${d1(r.opening.days)}<div class="dim" data-fx="keep">${esc(dayStr(r.opening.day))}</div>` : none(r.missing.length ? 'missing' : 'none')) },
    { label: 'Earned', key: 'earned', num: true, render: (r) => (r.earned == null ? none('missing') : d1(r.earned)) }, { label: 'Taken', key: 'taken', num: true, render: (r) => (r.taken == null ? none('missing') : fmt(r.taken)) },
    { label: 'Booked ahead', key: 'booked', num: true, render: (r) => (r.booked == null ? none('missing') : fmt(r.booked)) }, { label: 'Without pay', key: 'unpaid', num: true, render: (r) => (r.unpaid == null ? none('missing') : fmt(r.unpaid)) }, { label: 'Sick', key: 'sick', num: true, render: (r) => (r.sick == null ? none('missing') : fmt(r.sick)) },
  ], { cards: true, cardLead: 'name', sortable: true, sortId: 'leave-days' }));
  if (over) p.body.append(note(`${countOf(over, 'driver')} ${over === 1 ? 'has' : 'have'} more than ${fmt(R.year_days + R.carry)} days left. The law lets at most ${fmt(R.carry)} go into the next year.`, 'warn'));
  const o = panel('How it is counted', null, 'leave-rule'); root.append(o.panel);
  o.body.append(statement([{ label: 'After a year', value: `${fmt(R.year_days)} days a year`, note: 'By the day. Days without pay do not count' }, { label: 'In his first year', value: `${fmt(R.month_days)} days a month`, note: `Only after ${fmt(R.first_months)} months` }, { label: 'Into the next year', value: `at most ${fmt(R.carry)} days`, note: 'The app says when a driver is over. It takes no day away by itself' },
    { label: 'A day of leave, on a share', value: d.pay.decided ? 'decided' : 'not decided', note: d.pay.decided ? `It ${d.pay.now}` : `Open question for the owner: ${d.pay.ask} The law pays leave at the full wage` }, { label: 'A day without pay, on a salary', value: d.unpaid.decided ? 'decided' : 'not decided', note: d.unpaid.decided ? `It ${d.unpaid.now}` : `Open question for the owner: ${d.unpaid.ask}` }]));
  o.body.append(mustRead(`${d.confirmed?.whole ? `Confirmed by ${esc(d.confirmed.adviser)} on ${esc(dayStr(d.confirmed.confirmed_on))}.` : '<b>To be confirmed by the company\u2019s adviser.</b>'} Where each number was read is on <a class="lnk" href="${href('end-of-service', 'rules')}">the rules of leave and end of service</a>.`, 'depnote'));
  pageFoot({ basis: 'Counted from the day he joined and the leave recorded here. A line undone on the other tab counts for nothing.', colophon: [dayStr(d.today), countOf(t.people, 'driver'), 'Dubai time'] }, root);
}
